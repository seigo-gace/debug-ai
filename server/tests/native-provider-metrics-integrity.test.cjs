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

test("numeric contradictory total is sticky across the real terminal SSE suffix; a fresh generation is independent",async()=>{
  const {providerUsageTelemetry}=require("../adapters/provider-telemetry.js"),{readReasoningPhaseOneStream}=require("../adapters/bounded-reasoning.js");
  const good={usage:{prompt_tokens:120,completion_tokens:70,total_tokens:190,thinking_tokens:10,prompt_tokens_details:{cached_tokens:50}},timings:{prompt_ms:2,predicted_ms:3,cache_n:50,prompt_n:70}};
  const bad={...good,usage:{...good.usage,total_tokens:1}};
  const e=(choices,other={})=>"data: "+JSON.stringify({model,choices,...other})+"\n\n";
  const stream=rows=>new Response(e([{delta:{content:"answer"},finish_reason:"stop"}],rows[0])+rows.slice(1).map(x=>e([],x)).join("")+"data: [DONE]\n\n",{headers:{"content-type":"text/event-stream"}});
  for(const read of [r=>readStream(r,model,()=>{},{includeMetrics:true,commandEnvelope:true}),r=>readReasoningPhaseOneStream(r,model,()=>{},{includeMetrics:true})]){
    for(const rows of [[bad,good],[good,bad,good]]){
      const result=await read(stream(rows));
      assert.deepEqual(providerUsageTelemetry(result.usage),{prompt_tokens:null,completion_tokens:null,total_tokens:null});
      assert.equal(result.usage.thinking_tokens,null);
      assert.equal(providerTimingTelemetry(result).cache_hit_tokens,null);
      assert.equal(providerTimingTelemetry(result).cache_miss_tokens,null);
      assert.equal(providerTimingTelemetry(result).prompt_eval_ms,2);
    }
    const fresh=await read(stream([good]));assert.deepEqual(providerUsageTelemetry(fresh.usage),{prompt_tokens:120,completion_tokens:70,total_tokens:190});assert.equal(providerTimingTelemetry(fresh).cache_hit_tokens,50);
    // A missing earlier total does not assert contradiction or make a later
    // coherent, observed complete tuple unusable.
    const partial={usage:{prompt_tokens:120,completion_tokens:70}};
    assert.deepEqual(providerUsageTelemetry((await read(stream([partial,good]))).usage),{prompt_tokens:120,completion_tokens:70,total_tokens:190});
  }
});

test("SDK parsed provider observation cannot rehabilitate a contradictory terminal total into a partition match",()=>{
  const {nativeCoderObservation,validateNativeCoderObservation}=require("../adapters/provider-telemetry.js");
  const support={cache_prompt_requested:true,input_tokens:120};
  const good={usage:{prompt_tokens:120,completion_tokens:70,total_tokens:190,thinking_tokens:10,prompt_tokens_details:{cached_tokens:50}},timings:{prompt_ms:2,predicted_ms:3,cache_n:50,prompt_n:70}};
  const bad={...good,usage:{...good.usage,total_tokens:1}};
  for(const events of [[bad,good],[good,bad,good]]){
    const result=nativeCoderObservation(events,support);
    assert.equal(result.prompt_tokens,null);assert.equal(result.completion_tokens,null);assert.equal(result.reasoning_tokens,null);
    assert.equal(result.cache_observation_status,"INCOMPLETE");assert.equal(result.cache.matched_cached_tokens,null);assert.equal(result.cache.prompt_alignment_status,"UNKNOWN");
    assert.equal(result.physical_cache_verified,false);assert.deepEqual(validateNativeCoderObservation(result,support),result);
  }
  const fresh=nativeCoderObservation([good],support);assert.equal(fresh.cache_observation_status,"PREFILL_PARTITION_MATCH_REPORTED");assert.equal(fresh.cache.matched_cached_tokens,50);assert.deepEqual(validateNativeCoderObservation(fresh,support),fresh);
  for(const events of [[{usage:{prompt_tokens:120,completion_tokens:70}}],[{usage:{...good.usage,total_tokens:null}}]])assert.equal(nativeCoderObservation(events,support).cache_observation_status,"INCOMPLETE");
});

test("actual loopback command SSE only debits trustworthy terminal tuple, later separate dispatch may report own valid metrics",async t=>{
  const http=require("node:http"),{fetch,Agent}=require("undici"),{executeCommandModel}=require("../adapters/command-model-gate.js");
  const agent=new Agent(),budget=[],errors=[];let posts=0;
  const good={usage:{prompt_tokens:120,completion_tokens:70,total_tokens:190,thinking_tokens:10,prompt_tokens_details:{cached_tokens:50}},timings:{prompt_ms:2,predicted_ms:3,cache_n:50,prompt_n:70}},bad={...good,usage:{...good.usage,total_tokens:1}};
  const e=(choices,other={})=>"data: "+JSON.stringify({model,choices,...other})+"\n\n";
  const server=http.createServer(async(req,res)=>{try{
    assert.equal(req.headers.authorization,"Bearer fixture-local-only");
    if(req.method==="GET"){assert.equal(req.url,"/v1/models");res.setHeader("content-type","application/json");return res.end(JSON.stringify({object:"list",data:[{object:"model",id:model}]}));}
    assert.equal(req.url,"/v1/chat/completions");let raw="";for await(const c of req)raw+=c;const body=JSON.parse(raw);assert.equal(body.model,model);assert.equal(body.stream,true);posts++;
    res.setHeader("content-type","text/event-stream");res.setHeader("X-AI-Core-Local-Token-Budget",JSON.stringify({context_tokens:8192,effective_max_tokens:body.max_tokens}));
    res.end(e([{delta:{content:'{"answer":"ok"}'},finish_reason:null}])+e([{delta:{},finish_reason:"stop"}],posts===1?bad:good)+e([],good)+"data: [DONE]\n\n");
  }catch(err){errors.push(err);res.writeHead(500).end();}});
  await new Promise(r=>server.listen(0,"127.0.0.1",r));t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));await agent.close();});
  const spec={origin:"http://127.0.0.1:"+server.address().port,model_id:model,runtime_context_tokens:8192,max_output_tokens:2048};
  const invoke=()=>executeCommandModel({model:"mimo9b",spec,options:{system:"Fixture only",user:"Fixture only",maxTokens:512,deadlineAt:Date.now()+10000,dataClass:"LOCAL_ONLY",mimoRoleStreaming:true,dispatchBudget:v=>budget.push(v)},fetchImpl:fetch,apiKey:"fixture-local-only",transport:agent,timeoutMs:10000,externalQualification:false});
  const first=await invoke();assert.deepEqual(JSON.parse(first.content),{answer:"ok"});assert.equal(first.telemetry.total_tokens,null);assert.equal(first.telemetry.prompt_tokens,null);assert.equal(first.telemetry.cache_hit_tokens,null);
  const next=await invoke();assert.equal(next.telemetry.total_tokens,190);assert.equal(next.telemetry.cache_hit_tokens,50);assert.equal(posts,2);assert.deepEqual(errors,[]);assert.deepEqual(budget,[{kind:"MODEL_REQUEST"},{kind:"MODEL_USAGE",total_tokens:null},{kind:"MODEL_REQUEST"},{kind:"MODEL_USAGE",total_tokens:190}]);
});
