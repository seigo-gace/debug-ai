"use strict";
const {ContinuationError,STATUS}=require("./continuation.js");

/**
 * Protocol for a bounded single-role model *step*. A role supplies its own
 * model call, task selection, tool policies, prompt and validators. This code
 * does not replace existing role contracts or choose a model.
 *
 * The model may return a short, explicit status envelope; no hidden reasoning
 * or unvalidated "I'm done" claim is persisted as authoritative evidence.
 */
function makeModelStepExecutor({
  callModel,buildPrompt,validateIntermediate,validateFinal,maxStepResponseBytes=8192,repairIntermediate=false
}={}){
  if([callModel,buildPrompt,validateIntermediate,validateFinal].some(fn=>typeof fn!=="function"))
    throw new ContinuationError("MODEL_STEP_PORTS_REQUIRED");
  if(maxStepResponseBytes!==null&&(!Number.isSafeInteger(maxStepResponseBytes)||maxStepResponseBytes<1))
    throw new ContinuationError("MODEL_STEP_LIMIT_INVALID");
  return async function executeStep(ctx){
    const prompt=await buildPrompt(ctx);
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
        await validateIntermediate({progress:value.progress,ctx}));
    }
    let value=decode(await callModel(prompt,ctx)),checked=false;
    if(repairIntermediate===true&&value.status===STATUS.CONTINUE&&typeof prompt.system==="string"){
      checked=await validProgress(value);
      if(!checked){
        // One semantic correction, not a transport retry. The original user
        // input, checkpoint and route are unchanged; rejected progress is not stored.
        value=decode(await callModel({...prompt,system:prompt.system+
          "\nINTERMEDIATE_CONTRACT_REJECTED: The previous CONTINUE did not satisfy the required progress schema or evidence membership. Use only existing registered evidence IDs and exact required progress fields. Include concrete remaining_work. If evidence cannot support further work, return a canonical COMPLETE insufficiency result or real BLOCKED reason. Do not invent progress."},ctx));
      }
    }
    if(value.status===STATUS.CONTINUE){
      if(!value.progress||typeof value.progress!=="object"||Array.isArray(value.progress))
        throw new ContinuationError("MODEL_INTERMEDIATE_REQUIRED");
      if(!checked&&!await validProgress(value))
        throw new ContinuationError("MODEL_INTERMEDIATE_REJECTED");
      return {status:STATUS.CONTINUE,progress:value.progress};
    }
    if(value.status===STATUS.COMPLETE){
      if(!await validateFinal({result:value.result,ctx}))
        throw new ContinuationError("MODEL_FINAL_REJECTED");
      return {status:STATUS.COMPLETE,result:value.result};
    }
    if(value.status===STATUS.BLOCKED)
      return {status:STATUS.BLOCKED,reason:String(value.reason||"MODEL_BLOCKED")};
    throw new ContinuationError("MODEL_STEP_STATUS_INVALID");
  };
}
function parseResponse(raw){
  try{return JSON.parse(raw.trim());}
  catch{throw new ContinuationError("MODEL_STEP_JSON_INVALID");}
}
module.exports={makeModelStepExecutor};
