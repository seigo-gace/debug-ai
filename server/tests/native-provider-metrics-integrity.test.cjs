"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {providerTimingTelemetry}=require("../adapters/provider-telemetry.js");
const {readStream}=require("../adapters/chat-model-gate.js");
const {createAiCoreAdapter}=require("../adapters/ai-core.js"),{PERSONAL_MODEL_IDS,PERSONAL_MODEL_PORTS}=require("../roles.js");
const model=PERSONAL_MODEL_IDS.mimo9b;
test("conflicting native cache aliases cannot claim a known hit",()=>{
  assert.equal(providerTimingTelemetry({usage:{prompt_tokens:120,prompt_tokens_details:{cached_tokens:60}},timings:{cache_n:65}}).cache_hit_tokens,null);
  assert.equal(providerTimingTelemetry({usage:{prompt_tokens:120},timings:{cache_n:60,cached_tokens:65}}).cache_hit_tokens,null);
});
test("explicit invalid terminal usage revokes earlier valid completed metrics",async()=>{
  const e=(choices,other={})=>"data: "+JSON.stringify({model,choices,...other})+"\n\n";
  const raw=e([{delta:{content:"ok"},finish_reason:null}])+e([{delta:{},finish_reason:"stop"}],{usage:{prompt_tokens:9,completion_tokens:1,total_tokens:10},timings:{cache_n:5}})+e([],{usage:null,timings:null})+"data: [DONE]\n\n";
  const r=await readStream(new Response(raw,{headers:{"content-type":"text/event-stream"}}),model,()=>{},{includeMetrics:true,commandEnvelope:true});
  assert.equal(r.usage,null);assert.equal(r.timings,null);
});
test("actual native command gate adapter cannot debit contradictory total or report validated counts",async()=>{
  const gates=Object.fromEntries(Object.entries(PERSONAL_MODEL_IDS).map(([k,model_id])=>[k,{model_id,origin:"http://127.0.0.1:"+PERSONAL_MODEL_PORTS[k],runtime_context_tokens:8192,max_output_tokens:2048}]));
  let posts=0;const budget=[];
  const ai=createAiCoreAdapter({baseUrl:"http://127.0.0.1:18187",apiKey:"LOCAL_FIXTURE_KEY",dispatchMode:"model_gates",commandModelGates:gates,personalDevelopment:true,runtimeContextTokens:8192,fetchImpl:async(_,o)=>{
    if(o.method==="GET")return Response.json({object:"list",data:[{object:"model",id:model}]});
    posts++;
    return Response.json({model,choices:[{finish_reason:"stop",message:{content:JSON.stringify({relevant_files:[],call_path:[],excluded_files:[],unknowns:[],contract_mismatch:null})}}],usage:{prompt_tokens:120,completion_tokens:70,total_tokens:1,thinking_tokens:90,prompt_tokens_details:{cached_tokens:50}},timings:{cache_n:60}});
  }});
  const out=await ai.callRoleModel("code_scout","mimo9b",{system:"test",user:"test",maxTokens:512,deadlineAt:Date.now()+10000,dispatchBudget:async v=>budget.push(v)});
  assert.equal(posts,1);
  for(const field of ["prompt_tokens","completion_tokens","total_tokens","thinking_tokens","cache_hit_tokens"])assert.equal(out.telemetry[field],null,field);
  assert.deepEqual(budget,[{kind:"MODEL_REQUEST"},{kind:"MODEL_USAGE",total_tokens:null}]);
});
test("bounded fallback terminal usage cannot keep provisional or contradictory counts",async()=>{
  const {readReasoningPhaseOneStream}=require("../adapters/bounded-reasoning.js");
  const e=(choices,other={})=>"data: "+JSON.stringify({model,choices,...other})+"\n\n";
  const raw=e([{delta:{content:"ok"},finish_reason:"stop"}],{usage:{prompt_tokens:9,completion_tokens:1,total_tokens:10}})+e([],{usage:{prompt_tokens:9,completion_tokens:1,total_tokens:-1}})+"data: [DONE]\n\n";
  const r=await readReasoningPhaseOneStream(new Response(raw,{headers:{"content-type":"text/event-stream"}}),model,()=>{},{includeMetrics:true});
  assert.deepEqual(r.usage,{prompt_tokens:null,completion_tokens:null,total_tokens:null});
});
