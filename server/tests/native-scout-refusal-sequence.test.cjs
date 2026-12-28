"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {PERSONAL_MODEL_IDS}=require("../roles.js");
const {validateNativeScoutCapacityRefusal,isNativeScoutCapacityRefusalSuccessor}=require("../control/native-scout-capacity.js");
function proof(request,usages,tools,prior){
 return {schema:"debugai.native-scout-capacity-refusal/v1",authority:"NEXT_REQUEST_PRE_GENERATION_ONLY",
  model_request:request,completed_model_usages:usages,completed_tool_observations:tools,stream:true,wire_sha256:String(request).repeat(64),wire_bytes:20000,
  token_budget:{context_tokens:12288,input_tokens:11603,requested_max_tokens:4096,effective_max_tokens:653},
  context_refusal:{schema:"gace.ai-core.context-refusal/v1",gate_model:"mimo9b",model:PERSONAL_MODEL_IDS.mimo9b,purpose:"code_scout",budget_mode:"auto",prepared_request_sha256:"a".repeat(64),input_count_method:"NATIVE_CHAT_INPUT_TOKENS",requested_max_tokens:4096,effective_max_tokens:653,requested_answer_reserve_tokens:64,answer_reserve_tokens:819,reasoning_budget_tokens:320,reasoning_budget_status:"UNCONFIRMED",generation_dispatch_status:"NOT_EXECUTED",generation_authorized:false,semantic_verified:false},
  ...(prior===undefined?{}:{prior_refusals:prior})};
}
test("authenticated later refusal after a successful model request is retained; no retry permission",()=>{
 const a=validateNativeScoutCapacityRefusal(proof(4,3,8));
 const b=validateNativeScoutCapacityRefusal(proof(6,4,12,1));
 assert.ok(a&&b);assert.equal(isNativeScoutCapacityRefusalSuccessor(a,b),true);
 assert.equal(b.context_refusal.generation_authorized,false);
 assert.equal(b.authority,"NEXT_REQUEST_PRE_GENERATION_ONLY");assert.equal(b.prior_refusals,1);
});
test("contiguous retry refusal remains accepted; invalid chronology and counters rejected",()=>{
 const a=validateNativeScoutCapacityRefusal(proof(4,3,8));
 const b=validateNativeScoutCapacityRefusal(proof(5,3,8,1));
 assert.equal(isNativeScoutCapacityRefusalSuccessor(a,b),true);
 assert.equal(isNativeScoutCapacityRefusalSuccessor(a,validateNativeScoutCapacityRefusal(proof(4,2,8,1))),false);
 assert.equal(isNativeScoutCapacityRefusalSuccessor(a,validateNativeScoutCapacityRefusal(proof(6,4,7,1))),false);
 assert.equal(validateNativeScoutCapacityRefusal(proof(6,3,12,1)),null);
 assert.equal(validateNativeScoutCapacityRefusal(proof(7,4,12,2)),null);
});
