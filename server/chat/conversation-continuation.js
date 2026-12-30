"use strict";
const {createHash}=require("node:crypto");
const {continueWorkItem,STATUS}=require("../control/role-work-item/continuation.js");
const hash=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const fail=code=>{const e=new Error(code);e.code=code;throw e;};
// Only recognize a JSON fragment whose sole missing syntax is closing
// delimiters. Validation does not insert any text into the committed answer.
function missingClosers(value){
  if(!/^\s*[\[{]/.test(value))return null;
  const stack=[];let quoted=false,escaped=false;
  for(const ch of value){
    if(quoted){
      if(escaped)escaped=false;
      else if(ch==="\\")escaped=true;
      else if(ch==='"')quoted=false;
      continue;
    }
    if(ch==='"')quoted=true;
    else if(ch==="{")stack.push("}");
    else if(ch==="[")stack.push("]");
    else if(ch==="}"||ch==="]"){if(stack.pop()!==ch)return null;}
  }
  if(quoted||!stack.length)return null;
  const missing=stack.reverse().join("");
  try{JSON.parse(value+missing);return missing;}catch{return null;}
}
function mergeAnswer(prefix,chunk){
  if(typeof chunk!=="string"||!chunk.trim())fail("CHAT_CONTINUATION_EMPTY");
  if(!prefix)return chunk;
  if(prefix.includes(chunk)){
    const missing=missingClosers(prefix),suffix=chunk.replace(/\s/g,"");
    if(missing&&/^[}\]]+$/.test(suffix)&&missing.startsWith(suffix))return prefix+chunk;
    fail("CHAT_CONTINUATION_NO_PROGRESS");
  }
  if(chunk.startsWith(prefix))return chunk;
  for(let n=Math.min(prefix.length,chunk.length);n>=8;n--)if(prefix.endsWith(chunk.slice(0,n)))return prefix+chunk.slice(n);
  return prefix+chunk;
}
const instruction="元の要求に対する回答の続きだけを直前の末尾から生成してください。既出部分を繰り返さず、未回答条件を満たし、途中の文・コード・箇条書きの構造を維持してください。回答が完成した場合だけ終了してください。";
function continuationMessages(messages,answer){return [...messages,{role:"assistant",content:answer},{role:"user",content:instruction}];}
// A small model can repeat the original answer when the format instruction
// says to return one complete object. Reframe only a proven no-progress step;
// the original request and the committed prefix remain verbatim in the input.
function repairMessages(messages,answer){
  const original=messages.at(-1).content;
  return [...messages.slice(0,-1),{role:"user",content:original+"\n\nThe original format requirements apply to the combined answer, not this next fragment. The text below is the already committed prefix of that answer. Do not restart it or return a standalone JSON/code block. Output only the missing suffix starting at the very next character, without commentary or a new opening delimiter. Preserve the exact syntax.\n<committed_prefix>\n"+answer+"\n</committed_prefix>\nAppend only the missing suffix."}];
}
async function runConversation({aiCore,turn,chatId,messages,maxTokens,deadlineAt,signal,save,preview}){
  const model=turn.chat_model??"qwen35";
  if(!["qwen35","coder"].includes(model)&&!require("../roles.js").isPersonalModel(model))fail("CHAT_MODEL_INVALID");
  const binding=hash({messages,maxTokens,mode:"converse",model});
  let pending=null;
  const matches=p=>p?.answer_digest===hash(turn.answer||"")&&p.length===(turn.answer||"").length&&p.model_id===(turn.model_id??null)&&hash(p.weight_identity)===hash(turn.weight_identity??null);
  // Answer and shared continuation checkpoint commit in the same existing
  // fsync/rename transaction. The checkpoint contains only compact metadata.
  const store={
    load:async()=>{const state=turn.continuation??null;if(state&&!matches(state.status===STATUS.COMPLETE?state.result:state.progress))fail("CHAT_CONTINUATION_CHECKPOINT_MISMATCH");return state;},
    commit:async(_key,revision,next)=>{
      if((turn.continuation?.revision??0)!==revision)fail("CHAT_CONTINUATION_REVISION_MISMATCH");
      const before={...turn};
      try{
        if(pending){Object.assign(turn,pending);pending=null;}
        turn.continuation=next;
        turn.state=next.status===STATUS.COMPLETE?"complete":next.status===STATUS.BLOCKED?"partial":"running";
        if(next.status===STATUS.BLOCKED)turn.error=next.reason;
        save();preview(turn.answer||"");
      }catch(e){for(const k of Object.keys(turn))delete turn[k];Object.assign(turn,before);throw e;}
    }
  };
  return continueWorkItem({runId:chatId,role:"chat:"+model,workItemId:turn.id,inputBinding:binding,store,signal,maxStepsPerCall:17,maxTotalSteps:16,
    executeStep:async()=>{
      const prefix=turn.answer||"";let r,answer,queueWait=0,elapsed=0;
      for(let attempt=0;attempt<2;attempt++){
        if(signal?.aborted)fail("CHAT_CANCELLED");
        if(Date.now()>=deadlineAt)fail("CHAT_DEADLINE_EXPIRED");
        let stream="";preview(prefix);
        const options={maxTokens,deadlineAt,signal,chatMode:"converse",...(model!=="qwen35"?{model}:{}),...(turn.weight_identity?.status==="PROMOTED_VERIFIED"?{expectedWeightBinding:turn.weight_identity.binding_digest}:{}),onDelta:delta=>{stream+=delta;preview(prefix+stream);}};
        r=await aiCore.callChatModel({...options,messages:prefix?(attempt?repairMessages(messages,prefix):continuationMessages(messages,prefix)):messages});
        if(!["stop","length"].includes(r.finish_reason)||typeof r.model_id!=="string"||!r.model_id)fail("CHAT_CONTINUATION_RESULT_INVALID");
        if(prefix&&(r.model_id!==turn.model_id||hash(r.weight_identity??null)!==hash(turn.weight_identity??null)))fail("CHAT_CONTINUATION_MODEL_CHANGED");
        queueWait+=r.queue_wait_ms??0;elapsed+=r.elapsed_ms??0;
        try{answer=mergeAnswer(prefix,r.content);if(answer.length<=prefix.length)fail("CHAT_CONTINUATION_NO_PROGRESS");break;}
        catch(e){if(e.code!=="CHAT_CONTINUATION_NO_PROGRESS"||!prefix||attempt!==0)throw e;}
      }
      pending={answer,model_id:r.model_id,weight_identity:r.weight_identity??null,queue_wait_ms:(turn.queue_wait_ms??0)+queueWait,elapsed_ms:(turn.elapsed_ms??0)+elapsed};
      const p={answer_digest:hash(answer),length:answer.length,model_id:r.model_id,weight_identity:r.weight_identity??null};
      return r.finish_reason==="stop"&&!missingClosers(answer)?{status:STATUS.COMPLETE,result:p}:{status:STATUS.CONTINUE,progress:p};
    },
    validateProgress:({previousProgress,progress:p})=>!!pending&&p.answer_digest===hash(pending.answer)&&p.length>(previousProgress.length??0),
    validateCompletion:({result,restored})=>restored?matches(result):!!pending&&result.answer_digest===hash(pending.answer)&&result.length>(turn.answer||"").length
  });
}
module.exports={runConversation,mergeAnswer};
