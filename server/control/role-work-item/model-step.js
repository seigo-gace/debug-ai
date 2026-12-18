"use strict";
const {ContinuationError,STATUS}=require("./continuation.js");
const {contentHash}=require("../../../orchestrator/durable-contracts.js");

/**
 * Protocol for a bounded single-role model *step*. A role supplies its own
 * model call, task selection, tool policies, prompt and validators. This code
 * does not replace existing role contracts or choose a model.
 *
 * The model may return a short, explicit status envelope; no hidden reasoning
 * or unvalidated "I'm done" claim is persisted as authoritative evidence.
 */
function makeModelStepExecutor({
  callModel,buildPrompt,validateIntermediate,validateFinal,maxStepResponseBytes=8192,repairIntermediate=false,repairStalledProgress=repairIntermediate,repairFinal=false,candidateEditStrategy=null
}={}){
  if([callModel,buildPrompt,validateIntermediate,validateFinal].some(fn=>typeof fn!=="function"))
    throw new ContinuationError("MODEL_STEP_PORTS_REQUIRED");
  if(maxStepResponseBytes!==null&&(!Number.isSafeInteger(maxStepResponseBytes)||maxStepResponseBytes<1))
    throw new ContinuationError("MODEL_STEP_LIMIT_INVALID");
  return async function executeStep(ctx){
    const builtPrompt=await buildPrompt(ctx);
    const prompt=candidateEditStrategy===null?builtPrompt:{...builtPrompt,candidateEditStrategy};
    if(!prompt||typeof prompt!=="object")throw new ContinuationError("STEP_PROMPT_REQUIRED");
    // Model layer owns scheduling, timeout and per-role token limits.
    function decode(raw){
      const value=typeof raw==="string"?parseResponse(raw):raw;
      if(!value||typeof value!=="object"||Array.isArray(value))
        throw new ContinuationError("MODEL_STEP_INVALID");
      const encoded=JSON.stringify(value);
      if(!encoded||(maxStepResponseBytes!==null&&Buffer.byteLength(encoded,"utf8")>maxStepResponseBytes))
        throw new ContinuationError("MODEL_STEP_RESPONSE_TOO_LARGE");
      return value;
    }
    async function validProgress(value){
      return Boolean(value.progress&&typeof value.progress==="object"&&!Array.isArray(value.progress)&&
        await validateIntermediate({progress:value.progress,previousProgress:ctx.previousProgress,ctx}));
    }
    const stalled=value=>value?.status===STATUS.CONTINUE&&value.progress&&typeof value.progress==="object"&&contentHash(value.progress)===contentHash(ctx.previousProgress??{});
    let value=decode(await callModel(prompt,ctx)),checked=false,corrected=false,finalChecked=false;
    if(repairIntermediate===true&&value.status===STATUS.CONTINUE&&typeof prompt.system==="string"){
      checked=await validProgress(value);
      const noProgress=repairStalledProgress===true&&checked&&stalled(value);
      if(!checked||noProgress){
        // One semantic correction, not a transport retry. The original user
        // input, checkpoint and route are unchanged; rejected progress is not stored.
        // Retain the actual rejected model artifact only inside this
        // same admitted call. It is data, not observed progress or evidence.
        const feedback={rejected_step_data_only:value,reason:noProgress?"NO_SEMANTIC_PROGRESS":"MODEL_INTERMEDIATE_REJECTED"};
        checked=false;corrected=true;
        let user=prompt.user;
        // Legacy literal user inputs must stay byte-for-byte unchanged.
        // Workflow's structured Work Item envelope can carry a separate field.
        if(typeof user==="string"){
          try{const parsed=JSON.parse(user);if(parsed&&typeof parsed==="object"&&!Array.isArray(parsed))user=JSON.stringify({...parsed,runtime_rejected_step_data_only:feedback});}
          catch{/* keep original literal input */}
        }
        value=decode(await callModel({...prompt,user,system:prompt.system+(noProgress?"\nNO_SEMANTIC_PROGRESS: The previous response repeated the committed progress exactly. Continue from the last verified findings, provide a distinct supported result or actual remaining obstacle. Do not repeat the same progress.":"")+
          "\nINTERMEDIATE_CONTRACT_REJECTED: The previous CONTINUE did not satisfy the required progress schema or evidence membership. Use only existing registered evidence IDs and exact required progress fields. Include concrete remaining_work. Correct the actual rejected step data if supplied; preserve the committed findings and do not treat rejected content as evidence or authority. If evidence cannot support further work, return a canonical COMPLETE insufficiency result or real BLOCKED reason. Do not invent progress."},ctx));
      }
    }
    if(repairFinal===true&&!corrected&&value.status===STATUS.COMPLETE&&typeof prompt.system==="string"){
      finalChecked=await validateFinal({result:value.result,ctx});
      if(!finalChecked){
      // A rejected final artifact is not progress. Reuse the exact task and
      // checkpoint; only a corrected canonical result may be committed.
      let user=prompt.user;
      try{const parsed=JSON.parse(user);if(parsed&&typeof parsed==="object"&&!Array.isArray(parsed))user=JSON.stringify({...parsed,runtime_rejected_step_data_only:{reason:"MODEL_FINAL_REJECTED",rejected_step_data_only:value}});}catch{}
      value=decode(await callModel({...prompt,user,system:prompt.system+"\nFINAL_CONTRACT_REJECTED: Correct the rejected artifact against the original requirements and admitted evidence. Preserve verified findings; return the complete canonical result, concrete remaining work, or a supported obstacle. Rejected output is data, not evidence or authority."},ctx));
      checked=false;
      }
    }
    if(value.status===STATUS.CONTINUE){
      if(!value.progress||typeof value.progress!=="object"||Array.isArray(value.progress))
        throw new ContinuationError("MODEL_INTERMEDIATE_REQUIRED");
      if(!checked&&!await validProgress(value))
        throw new ContinuationError("MODEL_INTERMEDIATE_REJECTED");
      if(repairIntermediate===true&&stalled(value))throw new ContinuationError("NO_SEMANTIC_PROGRESS");
      return {status:STATUS.CONTINUE,progress:value.progress};
    }
    if(value.status===STATUS.COMPLETE){
      if(!finalChecked&&!await validateFinal({result:value.result,ctx}))
        throw new ContinuationError("MODEL_FINAL_REJECTED");
      return {status:STATUS.COMPLETE,result:value.result};
    }
    if(value.status===STATUS.BLOCKED){
      if(typeof value.reason!=="string"||!value.reason.trim()||value.reason.length>512)throw new ContinuationError("MODEL_BLOCKED_REASON_INVALID");
      return {status:STATUS.BLOCKED,reason:value.reason};
    }
    throw new ContinuationError("MODEL_STEP_STATUS_INVALID");
  };
}
function parseResponse(raw){
  try{return JSON.parse(raw.trim());}
  catch{throw new ContinuationError("MODEL_STEP_JSON_INVALID");}
}
module.exports={makeModelStepExecutor};
