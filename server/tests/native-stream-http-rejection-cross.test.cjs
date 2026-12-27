"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {createAiCoreAdapter}=require("../adapters/ai-core.js");
const {PERSONAL_MODEL_IDS,PERSONAL_MODEL_PORTS}=require("../roles.js");
test("actual Core native stream pre-SSE failure preserves unknown consumer outcome without replay",{skip:!process.env.A_STREAM_REJECTION_GATE_URL},async()=>{
 const k="mimo9b",gates=Object.fromEntries(Object.entries(PERSONAL_MODEL_IDS).map(([name,model_id])=>[name,{model_id,origin:"http://127.0.0.1:"+PERSONAL_MODEL_PORTS[name],runtime_context_tokens:8192,max_output_tokens:2048}]));
 const mode=process.env.A_STREAM_REJECTION_KIND,expectedPending=process.env.A_STREAM_REJECTION_MODE!=="complete";
 assert.ok(["role","chat"].includes(mode));
 const budget=[],calls=[],delta=[];
 const ai=createAiCoreAdapter({baseUrl:gates.deepseek4b.origin,apiKey:"fixture-only",dispatchMode:"model_gates",commandModelGates:gates,personalDevelopment:true,mimoRoleStreaming:true,runtimeContextTokens:8192,dispatcher:{},coreInferenceSupport:{mimo9b:{answer_reserve_tokens:128}},
   fetchImpl:(url,opts)=>{const u=new URL(url);assert.equal(u.origin,gates[k].origin);calls.push(opts.method);
     if(opts.method==="POST"){const sent=JSON.parse(opts.body);assert.equal(sent.model,PERSONAL_MODEL_IDS[k]);assert.equal(sent.stream,true);assert.ok(sent.ai_core_inference);}
     return fetch(process.env.A_STREAM_REJECTION_GATE_URL+u.pathname,{...opts,dispatcher:undefined});}});
 const invoke=()=>mode==="role"?ai.call("code_scout",{system:"Inspect",user:"Inspect source only.",maxTokens:1024,deadlineAt:Date.now()+10000,dispatchBudget:e=>budget.push(e)}):
   ai.callChatModel({model:k,messages:[{role:"user",content:"Inspect source only."}],maxTokens:512,deadlineAt:Date.now()+10000,onDelta:d=>delta.push(d)});
 await assert.rejects(invoke(),e=>{
   assert.equal(e.code,mode==="role"?"COMMAND_GATE_INFERENCE_HTTP":"CHAT_STREAM_HTTP");
   assert.equal(e.meta.upstream_reported_code,"UPSTREAM_STREAM_CONTRACT_INVALID");
   assert.equal(e.meta.dispatch_mode,"model_gates");assert.equal(e.meta.dispatch_started,true);
   assert.equal(e.outcome_unknown,true);assert.equal(e.meta.retryable,false);
   assert.equal(e.meta.upstream_terminal_failure,undefined);
   assert.equal(Boolean(e.meta.upstream_generation_recovery),expectedPending);
   assert.doesNotMatch(JSON.stringify(e),/PRIVATE_REJECTION/);return true;
 });
 assert.deepEqual(calls,["GET","POST"]);assert.deepEqual(delta,[]);
 if(mode==="role")assert.deepEqual(budget,[{kind:"MODEL_REQUEST"}]);
});
