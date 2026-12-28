"use strict";
const {PERSONAL_MODEL_IDS}=require("../roles.js");
// A typed refusal of one exact SDK request. This is not model usage, a
// whole-worker terminal receipt, source completion or permission to retry.
function validateNativeScoutCapacityRefusal(value){
 if(!value||typeof value!=="object"||Array.isArray(value)||
    Object.keys(value).filter(k=>k!=="prior_refusals"&&k!=="wire_bytes").sort().join("|")!=="authority|completed_model_usages|completed_tool_observations|context_refusal|model_request|schema|stream|token_budget|wire_sha256"||
    value.schema!=="debugai.native-scout-capacity-refusal/v1"||value.authority!=="NEXT_REQUEST_PRE_GENERATION_ONLY"||
    typeof value.stream!=="boolean"||typeof value.wire_sha256!=="string"||!/^[a-f0-9]{64}$/.test(value.wire_sha256)||Object.hasOwn(value,"wire_bytes")&&(!Number.isSafeInteger(value.wire_bytes)||value.wire_bytes<1)||
    !Number.isSafeInteger(value.model_request)||value.model_request<1||
    (Object.hasOwn(value,"prior_refusals")&&value.prior_refusals!==1)||value.completed_model_usages!==(value.model_request-1-(value.prior_refusals??0))||value.completed_model_usages<0||
    !Number.isSafeInteger(value.completed_tool_observations)||value.completed_tool_observations<0)return null;
 const budget=require("../adapters/chat-model-gate.js").validateReportedTokenBudget(value.token_budget,"LOCAL_CHAT_CONTEXT_INSUFFICIENT");
 const refusal=require("../adapters/core-inference-support.js").validateContextRefusal(value.context_refusal,budget,"LOCAL_CHAT_CONTEXT_INSUFFICIENT",422);
 if(!budget||!refusal||refusal.gate_model!=="mimo9b"||refusal.model!==PERSONAL_MODEL_IDS.mimo9b||refusal.purpose!=="code_scout")return null;
 return {...value,token_budget:budget,context_refusal:refusal};
}
// The one SDK retry remains bounded to the first refusal. A later request
// after intervening successful generation(s) may itself be rejected before
// generation. Preserve its authenticated proof instead of losing the exact
// terminal diagnostic merely because the refusal request ordinals differ by
// more than one. Both records have already passed the complete validator.
function isNativeScoutCapacityRefusalSuccessor(previous,next){
 return Boolean(previous&&next&&(previous.prior_refusals??0)===0&&next.prior_refusals===1&&
   next.model_request>previous.model_request&&
   next.completed_model_usages===previous.completed_model_usages+next.model_request-previous.model_request-1&&
   next.completed_tool_observations>=previous.completed_tool_observations);
}
module.exports={validateNativeScoutCapacityRefusal,isNativeScoutCapacityRefusalSuccessor};
