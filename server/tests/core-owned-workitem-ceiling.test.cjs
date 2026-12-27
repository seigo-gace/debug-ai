"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {createAiCoreAdapter}=require("../adapters/ai-core.js");
const {PERSONAL_MODEL_IDS,PERSONAL_MODEL_PORTS}=require("../roles.js");
const {WORK_ITEM_ENVELOPE}=require("../control/invocation-compiler.js");
const gates=Object.fromEntries(Object.entries(PERSONAL_MODEL_IDS).map(([k,model_id])=>[k,{model_id,origin:"http://127.0.0.1:"+PERSONAL_MODEL_PORTS[k],runtime_context_tokens:16384,max_output_tokens:4096}]));
test("existing personal native work-item sends original owner ceiling to actual Core; legacy still capped",{skip:!process.env.C16_GATE_ORIGIN?"optional exact current Core HTTP fixture":false},async()=>{
 const bodies=[];
 function adapter(config){return createAiCoreAdapter({baseUrl:gates.deepseek4b.origin,apiKey:process.env.C16_GATE_KEY,dispatchMode:"model_gates",commandModelGates:gates,personalDevelopment:true,runtimeContextTokens:16384,dispatcher:{},coreInferenceSupport:config,fetchImpl:async(url,opts)=>{
  const u=new URL(url);assert.equal(u.origin,gates.mimo9b.origin);if(opts.method==="POST")bodies.push(JSON.parse(opts.body));
  return fetch(process.env.C16_GATE_ORIGIN+u.pathname,{...opts,dispatcher:undefined});
 }});}
 const args=maxTokens=>({system:"Read only source facts; return a structurally bounded work-item observation.",user:"Inspect src/a.js without editing. Report uncertainty.",maxTokens,deadlineAt:Date.now()+15000,outputEnvelope:WORK_ITEM_ENVELOPE,scoutWorkItem:true});
 const native=adapter({mimo9b:{answer_reserve_tokens:1536}});
 const high=await native.callRoleModel("code_scout","mimo9b",args(4096));
 assert.equal(bodies[0].max_tokens,4096);assert.equal(bodies[0].ai_core_inference.answer_reserve_tokens,1536);assert.equal(bodies[0].reasoning_budget_tokens,undefined);
 assert.equal(high.telemetry.ai_core_inference_support.requested_max_tokens,4096);assert.equal(high.telemetry.ai_core_inference_support.effective_max_tokens,4096);assert.equal(high.telemetry.ai_core_inference_support.reasoning_budget_status,"UNCONFIRMED");assert.equal(high.local_context_budget.effective_max_tokens,4096);
 const lower=await native.callRoleModel("code_scout","mimo9b",args(2048));assert.equal(bodies[1].max_tokens,2048);assert.equal(lower.local_context_budget.effective_max_tokens,2048);
 const old=adapter({});await old.callRoleModel("code_scout","mimo9b",args(4096));assert.equal(bodies[2].max_tokens,1280);assert.equal(bodies[2].ai_core_inference,undefined);
 assert.equal(bodies.length,3);
 console.log("C16_NATIVE_WORK_ITEM_CEILING",JSON.stringify({high:high.telemetry.ai_core_inference_support,lower:lower.telemetry.ai_core_inference_support,legacy_wire_ceiling:bodies[2].max_tokens,provider_application_claimed:false}));
});
