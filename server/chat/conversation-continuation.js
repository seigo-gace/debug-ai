"use strict";
const {createHash}=require("node:crypto");
const {continueWorkItem,STATUS}=require("../control/role-work-item/continuation.js");
const hash=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const fail=code=>{const e=new Error(code);e.code=code;throw e;};
function mergeAnswer(prefix,chunk){
  if(typeof chunk!=="string"||!chunk.trim())fail("CHAT_CONTINUATION_EMPTY");
  if(!prefix)return chunk;
  if(prefix.includes(chunk))fail("CHAT_CONTINUATION_NO_PROGRESS");
  if(chunk.startsWith(prefix))return chunk;
  for(let n=Math.min(prefix.length,chunk.length);n>=8;n--)if(prefix.endsWith(chunk.slice(0,n)))return prefix+chunk.slice(n);
  return prefix+chunk;
}
const instruction="元の要求に対する回答の続きだけを直前の末尾から生成してください。既出部分を繰り返さず、未回答条件を満たし、途中の文・コード・箇条書きの構造を維持してください。回答が完成した場合だけ終了してください。";
function continuationMessages(messages,answer){return [...messages,{role:"assistant",content:answer},{role:"user",content:instruction}];}
async function runConversation({aiCore,turn,chatId,messages,maxTokens,deadlineAt,signal,save,preview}){
  const binding=hash({messages,maxTokens,mode:"converse",model:"qwen35"});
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
  return continueWorkItem({runId:chatId,role:"chat:qwen35",workItemId:turn.id,inputBinding:binding,store,signal,maxStepsPerCall:17,maxTotalSteps:16,
    executeStep:async()=>{
      const prefix=turn.answer||"";let stream="";
      if(Date.now()>=deadlineAt)fail("CHAT_DEADLINE_EXPIRED");
      const options={maxTokens,deadlineAt,signal,chatMode:"converse",...(turn.weight_identity?.status==="PROMOTED_VERIFIED"?{expectedWeightBinding:turn.weight_identity.binding_digest}:{}),onDelta:delta=>{stream+=delta;preview(prefix+stream);}};
      const r=await aiCore.callChatModel({...options,messages:prefix?continuationMessages(messages,prefix):messages});
      if(!["stop","length"].includes(r.finish_reason)||typeof r.model_id!=="string"||!r.model_id)fail("CHAT_CONTINUATION_RESULT_INVALID");
      if(prefix&&(r.model_id!==turn.model_id||hash(r.weight_identity??null)!==hash(turn.weight_identity??null)))fail("CHAT_CONTINUATION_MODEL_CHANGED");
      const answer=mergeAnswer(prefix,r.content);
      if(answer.length<=prefix.length)fail("CHAT_CONTINUATION_NO_PROGRESS");
      pending={answer,model_id:r.model_id,weight_identity:r.weight_identity??null,queue_wait_ms:(turn.queue_wait_ms??0)+(r.queue_wait_ms??0),elapsed_ms:(turn.elapsed_ms??0)+(r.elapsed_ms??0)};
      const p={answer_digest:hash(answer),length:answer.length,model_id:r.model_id,weight_identity:r.weight_identity??null};
      return r.finish_reason==="stop"?{status:STATUS.COMPLETE,result:p}:{status:STATUS.CONTINUE,progress:p};
    },
    validateProgress:({previousProgress,progress:p})=>!!pending&&p.answer_digest===hash(pending.answer)&&p.length>(previousProgress.length??0),
    validateCompletion:({result,restored})=>restored?matches(result):!!pending&&result.answer_digest===hash(pending.answer)&&result.length>(turn.answer||"").length
  });
}
module.exports={runConversation,mergeAnswer};
