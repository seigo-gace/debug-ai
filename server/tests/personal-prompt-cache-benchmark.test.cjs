"use strict";

const test=require("node:test");
const assert=require("node:assert/strict");
const {runPersonalPromptCachePair}=require("../control/personal-prompt-cache-benchmark.js");

test("personal prompt-cache benchmark changes only cache_prompt and preserves the same task",async()=>{
  const calls=[];
  const adapter={callRoleModel:async(role,model,options)=>{
    calls.push({role,model,options});
    return {content:`${role}:${model}:${options.promptCache}`,finish_reason:"stop",telemetry:{
      prompt_tokens:100,completion_tokens:20,total_tokens:120,prompt_eval_ms:50,
      decode_ms:80,cache_hit_tokens:options.promptCache?90:0,cache_miss_tokens:options.promptCache?10:100,
    },control_plane:{prompt_cache_requested:options.promptCache}};
  }};
  const result=await runPersonalPromptCachePair({adapter,system:"stable system",user:"same task",maxTokens:512,reasoningBudgetTokens:320,deadlineMs:600000});
  assert.equal(result.completed,true);
  assert.equal(result.promotion_authorized,false);
  assert.deepEqual(result.invariant,{same_model:true,same_role:true,same_input:true,same_sampling:true,same_max_tokens:true,same_reasoning_budget:true,exactly_one_axis_changed:true,changed_axis:"prompt_cache"});
  assert.deepEqual(calls.map(x=>[x.role,x.model,x.options.promptCache,x.options.maxTokens,x.options.reasoningBudgetTokens]),[["code_scout","mimo9b",true,512,320],["code_scout","mimo9b",false,512,320]]);
  assert.equal(calls[0].options.system,calls[1].options.system);
  assert.equal(calls[0].options.user,calls[1].options.user);
  assert.equal(result.cases.cache_on.telemetry.cache_hit_tokens,90);
  assert.equal(result.cases.cache_off.telemetry.cache_hit_tokens,0);
  assert.equal(result.quality.available,false);
});

test("personal prompt-cache benchmark keeps quality UNKNOWN without an independent scorer",async()=>{
  const adapter={callRoleModel:async()=>({content:"{}",finish_reason:"stop",telemetry:{}})};
  const result=await runPersonalPromptCachePair({adapter,system:"s",user:"u",maxTokens:128});
  assert.equal(result.quality.available,false);
  assert.equal(result.quality.delta,null);
  assert.equal(result.cases.cache_on.telemetry.prompt_tokens,null);
});

test("personal prompt-cache benchmark can attach bounded external quality scores",async()=>{
  const adapter={callRoleModel:async(_role,_model,options)=>({content:options.promptCache?"good":"bad",finish_reason:"stop",telemetry:{}})};
  const result=await runPersonalPromptCachePair({adapter,system:"s",user:"u",maxTokens:128,score:async(reply)=>reply.content==="good"?3:2});
  assert.deepEqual(result.quality,{available:true,cache_on:3,cache_off:2,delta:1});
});


test("cache request evidence never invents receipt, preserves observed command telemetry and disagreement",async()=>{
 const variants=[
  [{telemetry:{}},null,"MISSING"],
  [{telemetry:{prompt_cache_requested:true}},true,"MATCH"],
  [{telemetry:{prompt_cache_requested:false}},false,"MISMATCH"],
  [{telemetry:{prompt_cache_requested:true},control_plane:{prompt_cache_requested:false}},null,"CONTRADICTORY"],
  [{telemetry:{prompt_cache_requested:"true"},control_plane:{prompt_cache_requested:true}},null,"INVALID"],
  [{telemetry:{prompt_cache_requested:true,ai_core_inference_support:{cache_prompt_requested:false}}},null,"CONTRADICTORY"],
 ];
 for(const [reply,observed,status] of variants){
  const result=await runPersonalPromptCachePair({adapter:{callRoleModel:async()=>({content:"{}",...reply})},system:"s",user:"u",maxTokens:128});
  const t=result.cases.cache_on.telemetry;
  assert.equal(t.prompt_cache_requested_input,true);
  assert.equal(t.prompt_cache_requested,observed);
  assert.equal(t.prompt_cache_request_observation_status,status);
  assert.equal(result.comparison.physical_cache_application_status,"UNKNOWN");
 }
});

test("only valid nonnegative measured counters are retained with missing effect unknown",async()=>{
 const adapter={callRoleModel:async()=>({content:"{}",telemetry:{prompt_cache_requested:true,prompt_tokens:100,total_tokens:100,completion_tokens:30,cache_hit_tokens:90,cache_miss_tokens:20,prompt_eval_ms:-1,decode_ms:0}})};
 const result=await runPersonalPromptCachePair({adapter,system:"s",user:"u",maxTokens:128});
 const t=result.cases.cache_on.telemetry;
 assert.equal(t.prompt_eval_ms,null);assert.equal(t.decode_ms,0);
 assert.equal(t.prompt_tokens,null);assert.equal(t.total_tokens,null);assert.equal(t.completion_tokens,null);
 assert.equal(t.cache_hit_tokens,null);assert.equal(t.cache_miss_tokens,null);
 assert.equal(result.comparison.provider_cache_counters_status,"INCOMPLETE_OR_INVALID");
 assert.equal(result.comparison.physical_cache_application_status,"UNKNOWN");
});

test("explicit order must be exact on/off permutation, rejected before dispatch",async()=>{
 let calls=0;const adapter={callRoleModel:async()=>{calls++;return{content:"{}"};}};
 for(const order of [[],["cache_on","cache_on"],["cache_off"],["cache_on","cache_off","extra"],[, "cache_off"],"cache_off",null]){
  await assert.rejects(runPersonalPromptCachePair({adapter,system:"s",user:"u",maxTokens:128,order}),/PROMPT_CACHE_ORDER_INVALID/);
 }
 assert.equal(calls,0);
});

test("existing personal adapter over actual loopback HTTP honors reverse order and command telemetry",async t=>{
 const http=require("node:http"),{once}=require("node:events"),{createAiCoreAdapter}=require("../adapters/ai-core.js"),{PERSONAL_MODEL_IDS,PERSONAL_MODEL_PORTS}=require("../roles.js"),model=PERSONAL_MODEL_IDS.mimo9b;
 const gates=Object.fromEntries(Object.entries(PERSONAL_MODEL_IDS).map(([k,model_id])=>[k,{model_id,origin:"http://127.0.0.1:"+PERSONAL_MODEL_PORTS[k],runtime_context_tokens:8192,max_output_tokens:2048}]));
 const bodies=[],errors=[];
 const server=http.createServer(async(req,res)=>{try{
  if(req.url==="/v1/models"){res.writeHead(200,{"content-type":"application/json"});res.end(JSON.stringify({object:"list",data:[{object:"model",id:model}]}));return;}
  assert.equal(req.url,"/v1/chat/completions");let raw="";for await(const c of req)raw+=c;const b=JSON.parse(raw);bodies.push(b);
  const on=b.cache_prompt;res.writeHead(200,{"content-type":"application/json","X-AI-Core-Local-Token-Budget":JSON.stringify({context_tokens:8192,effective_max_tokens:b.max_tokens})});
  res.end(JSON.stringify({model,choices:[{finish_reason:"stop",message:{content:JSON.stringify({relevant_files:[],call_path:[],excluded_files:[],unknowns:[],contract_mismatch:null})}}],usage:{prompt_tokens:100,completion_tokens:20,total_tokens:120},timings:{cache_n:on?90:0,prompt_n:on?10:100,prompt_ms:50,predicted_ms:80}}));
 }catch(e){errors.push(String(e));res.destroy();}});
 server.listen(0,"127.0.0.1");await once(server,"listening");t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));assert.deepEqual(errors,[]);});
 const ai=createAiCoreAdapter({baseUrl:"http://127.0.0.1:18187",apiKey:"fixture",dispatchMode:"model_gates",commandModelGates:gates,personalDevelopment:true,runtimeContextTokens:8192,dispatcher:{},fetchImpl:(u,o)=>{const url=new URL(u);assert.equal(url.origin,gates.mimo9b.origin);return fetch("http://127.0.0.1:"+server.address().port+url.pathname,{...o,dispatcher:undefined});}});
 const order=["cache_off","cache_on"],result=await runPersonalPromptCachePair({adapter:ai,system:"stable system",user:"same task",maxTokens:512,reasoningBudgetTokens:256,order});
 assert.deepEqual(bodies.map(b=>b.cache_prompt),[false,true]);const strip=({cache_prompt,...rest})=>rest;assert.deepEqual(strip(bodies[0]),strip(bodies[1]));
 assert.deepEqual(result.execution_order,order);assert.equal(result.invariant_scope,"CALLER_REQUEST_ONLY");
 assert.equal(result.cases.cache_on.telemetry.prompt_cache_request_observation_status,"MATCH");
 assert.equal(result.cases.cache_off.telemetry.prompt_cache_request_observation_status,"MATCH");
 assert.equal(result.cases.cache_on.telemetry.cache_hit_tokens,90);assert.equal(result.cases.cache_off.telemetry.cache_hit_tokens,0);
 assert.equal(result.comparison.provider_cache_counters_status,"OBSERVED_BOTH_CASES");
 assert.equal(result.comparison.order_bias_status,"UNCONTROLLED_SINGLE_PAIR");
 assert.equal(result.comparison.physical_cache_application_status,"UNKNOWN");
 assert.equal(result.promotion_authorized,false);
});
