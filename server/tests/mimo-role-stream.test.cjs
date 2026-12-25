"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {createHash}=require("node:crypto");
const {createAiCoreAdapter}=require("../adapters/ai-core.js");
const {validateRequest}=require("../adapters/command-model-gate.js");
const {PERSONAL_MODEL_IDS,PERSONAL_MODEL_PORTS}=require("../roles.js");
const model=PERSONAL_MODEL_IDS.mimo9b;
const gates=()=>Object.fromEntries(Object.entries(PERSONAL_MODEL_IDS).map(([k,model_id])=>[k,{model_id,origin:"http://127.0.0.1:"+PERSONAL_MODEL_PORTS[k],runtime_context_tokens:8192,max_output_tokens:2048}]));
const answer={relevant_files:["src/日本.js"],call_path:[],excluded_files:[],unknowns:[],contract_mismatch:null};
const content=JSON.stringify(answer);
const event=(delta,finish_reason=null,other={})=>({model,choices:[{index:0,delta,finish_reason}],...other});
const done={model,choices:[],usage:{prompt_tokens:120,completion_tokens:70,total_tokens:190,thinking_tokens:24,claimed_applied:true,prompt_tokens_details:{cached_tokens:65}},timings:{prompt_ms:23,predicted_ms:66,prompt_n:55}};
const headers={"content-type":"text/event-stream","X-AI-Core-Local-Token-Budget":JSON.stringify({context_tokens:8192,effective_max_tokens:512}),"X-AI-Core-Weight-Identity":JSON.stringify({schema:"gace.ai-core.inference-weight/v1",gate_model:"mimo9b",model_id:model,status:"NOT_VERIFIED"})};
function response(events,{withDone=true,customHeaders=headers}={}){
  const bytes=Buffer.from(events.map(e=>"data: "+JSON.stringify(e)+"\r\n\r\n").join("")+(withDone?"data: [DONE]\r\n\r\n":""),"utf8");
  // Split across event separators and multibyte characters.
  let i=0;
  return new Response(new ReadableStream({pull(c){if(i>=bytes.length){c.close();return;}c.enqueue(bytes.subarray(i,i+=7));}}),{status:200,headers:customHeaders});
}
function configured({stream=true,reply=()=>response([event({reasoning_content:"private-diagnostic-only"}),event({content:content.slice(0,19)}),event({content:content.slice(19)}),event({},"stop"),done]),...overrides}={}){
  const calls=[],budget=[];
  const config=gates();
  const ai=createAiCoreAdapter({baseUrl:config.deepseek4b.origin,apiKey:"fixture-only",dispatchMode:"model_gates",commandModelGates:config,personalDevelopment:true,runtimeContextTokens:8192,dispatcher:{},mimoRoleStreaming:stream,
    fetchImpl:async(url,opts)=>{calls.push({url,opts});const gate=Object.values(config).find(g=>url.startsWith(g.origin));assert.ok(gate);
      if(opts.method==="GET")return Response.json({object:"list",data:[{object:"model",id:gate.model_id}]});
      return reply(gate,opts);
    },...overrides});
  const invoke=(role="code_scout",options={})=>ai.call(role,{system:"Inspect the exact fixture only",user:"Inspect src/日本.js",maxTokens:1024,deadlineAt:Date.now()+5000,reasoningBudgetTokens:256,thinkingOverride:true,promptCache:false,dispatchBudget:e=>{budget.push(e);},...options});
  return {ai,calls,budget,invoke};
}
test("MiMo configured SSE uses exact physical role Gate, receipt digests, typed JSON, effective budget and measured usage",async()=>{
  const {ai,calls,budget,invoke}=configured();
  const out=await invoke();
  assert.equal(out.role,"code_scout");assert.equal(out.model_id,model);assert.equal(out.finish_reason,"stop");assert.deepEqual(JSON.parse(out.content),answer);
  assert.equal(out.control_plane.max_tokens,512);assert.deepEqual(out.local_context_budget,{context_tokens:8192,effective_max_tokens:512});
  assert.equal(out.weight_identity.status,"NOT_VERIFIED");
  assert.equal(calls.length,2);assert.equal(calls[0].url,gates().mimo9b.origin+"/v1/models");assert.equal(calls[0].opts.headers.accept,"application/json");
  assert.equal(calls[1].url,gates().mimo9b.origin+"/v1/chat/completions");
  const body=JSON.parse(calls[1].opts.body);
  assert.equal(body.model,model);assert.equal(body.stream,true);assert.deepEqual(body.stream_options,{include_usage:true});assert.equal(body.reasoning_budget_tokens,256);assert.equal(body.cache_prompt,false);assert.equal(body.chat_template_kwargs.enable_thinking,true);
  assert.equal(body.response_format.type,"json_object");assert.ok(body.response_format.schema);assert.equal(body.tools,undefined);
  assert.equal(calls[1].opts.headers.accept,"text/event-stream");
  assert.equal(out.telemetry.request_body_sha256,createHash("sha256").update(calls[1].opts.body).digest("hex"));
  assert.equal(out.telemetry.thinking_tokens,24);assert.equal(out.telemetry.claimed_applied,true);assert.equal(out.telemetry.cache_hit_tokens,65);assert.equal(out.telemetry.cache_miss_tokens,55);assert.equal(out.telemetry.prompt_eval_ms,23);assert.equal(out.telemetry.decode_ms,66);
  assert.deepEqual(budget,[{kind:"MODEL_REQUEST"},{kind:"MODEL_USAGE",total_tokens:190}]);
  assert.doesNotMatch(JSON.stringify(out),/private-diagnostic-only/);
  assert.notEqual(ai.local_role_route_binding,configured({stream:false}).ai.local_role_route_binding);
});
test("default MiMo role and other personal model retain JSON transport and exact schema",async()=>{
  const reply=(gate)=>Response.json({model:gate.model_id,choices:[{finish_reason:"stop",message:{content}}]});
  const def=configured({stream:false,reply});assert.deepEqual(JSON.parse((await def.invoke()).content),answer);
  const defaultBody=JSON.parse(def.calls[1].opts.body);assert.equal(defaultBody.stream,false);assert.equal(defaultBody.stream_options,undefined);
  const other=configured({reply});await other.invoke("causal_scout");
  const otherBody=JSON.parse(other.calls[1].opts.body);assert.equal(otherBody.stream,false);assert.equal(otherBody.model,PERSONAL_MODEL_IDS.deepseek4b);
  const enabled=configured();await enabled.invoke();
  assert.deepEqual(JSON.parse(enabled.calls[1].opts.body).response_format,defaultBody.response_format);
});
test("unbound caller option, non-personal profile and other physical models cannot enable MiMo stream",async()=>{
  const {ai,calls,invoke}=configured({stream:false});
  await assert.rejects(invoke("code_scout",{mimoRoleStreaming:true}),{code:"COMMAND_MIMO_ROLE_STREAM_INVALID"});
  await assert.rejects(ai.callCommandModel("mimo9b",{mimoRoleStreaming:true}),{code:"COMMAND_MIMO_ROLE_STREAM_INVALID"});
  assert.equal(calls.length,0);
  assert.throws(()=>validateRequest("deepseek4b",gates().deepseek4b,{mimoRoleStreaming:true,dataClass:"LOCAL_ONLY"},false),{code:"COMMAND_MIMO_ROLE_STREAM_INVALID"});
  assert.throws(()=>createAiCoreAdapter({baseUrl:"http://127.0.0.1:8080",apiKey:"fixture-only",mimoRoleStreaming:true}),{code:"COMMAND_MIMO_ROLE_STREAM_INVALID"});
});
test("interrupted or inconsistent SSE never falls back or replays model POST",async(t)=>{
  const cases=[
    [()=>response([event({content}),event({},"stop"),done],{withDone:false}),"CHAT_STREAM_INCOMPLETE"],
    [()=>response([{...event({content}),model:"wrong-model"},event({},"stop"),done]),"CHAT_STREAM_IDENTITY_INVALID"],
    [()=>response([event({content}),event({},"stop"),event({content:"extra"}),done]),"CHAT_STREAM_AFTER_FINISH"],
    [()=>Response.json({model,choices:[{finish_reason:"stop",message:{content}}]}),"CHAT_STREAM_HTTP"],
  ];
  for(const [reply,code] of cases)await t.test(code,async()=>{
    const {invoke,calls,budget}=configured({reply});
    await assert.rejects(invoke(),e=>e.code==="COMMAND_GATE_STREAM_INVALID"&&e.meta.stream_error_code===code&&e.meta.retryable===false);
    assert.equal(calls.filter(c=>c.opts.method==="POST").length,1);
    assert.deepEqual(budget,[{kind:"MODEL_REQUEST"}]);
  });
});
test("reasoning-only, native Tool calls and output-limited responses are incomplete with measured usage, never executed",async(t)=>{
  const cases=[
    [[event({reasoning_content:"private-reason-only"}),event({},"stop"),done],"REASONING_ONLY"],
    [[event({content,tool_calls:[{index:0,id:"call_test",function:{name:"write_file",arguments:"private-tool-data"}}]}),event({},"stop"),done],"UNEXPECTED_TOOL_CALL"],
    [[event({tool_calls:[{index:0,id:"call_test",function:{name:"write_file",arguments:"private-tool-data"}}]}),event({},"tool_calls"),done],"UNEXPECTED_TOOL_CALL"],
    [[event({content:content.slice(0,8)}),event({},"length"),done],"OUTPUT_LIMIT"],
  ];
  for(const [events,kind] of cases)await t.test(kind,async()=>{
    const {invoke,calls,budget}=configured({reply:()=>response(events)});
    await assert.rejects(invoke(),e=>{assert.equal(e.code,"COMMAND_GATE_INCOMPLETE_RESPONSE");assert.equal(e.meta.completion_kind,kind);assert.equal(e.meta.telemetry.total_tokens,190);assert.doesNotMatch(JSON.stringify(e.meta),/private-(reason-only|tool-data)/);return true});
    assert.equal(calls.filter(c=>c.opts.method==="POST").length,1);
    assert.deepEqual(budget,[{kind:"MODEL_REQUEST"},{kind:"MODEL_USAGE",total_tokens:190}]);
  });
});
test("absence of provider thinking or KV counters remains null and is not fabricated",async()=>{
  const {invoke}=configured({reply:()=>response([event({content}),event({},"stop"),{model,choices:[],usage:{prompt_tokens:3,completion_tokens:2,total_tokens:5}}])});
  const {telemetry}=await invoke();assert.equal(telemetry.thinking_tokens,null);assert.equal(telemetry.claimed_applied,null);assert.equal(telemetry.cache_hit_tokens,null);assert.equal(telemetry.total_tokens,5);
});
test("intermediate usage is not promoted to final usage when the terminal snapshot omits it",async()=>{
  const {invoke,budget}=configured({reply:()=>response([event({content},null,{usage:{prompt_tokens:9,completion_tokens:1,total_tokens:10,thinking_tokens:1},timings:{prompt_n:8}}),event({},"stop")])});
  const {telemetry}=await invoke();
  assert.equal(telemetry.total_tokens,null);assert.equal(telemetry.thinking_tokens,null);assert.equal(telemetry.cache_miss_tokens,null);
  assert.deepEqual(budget,[{kind:"MODEL_REQUEST"},{kind:"MODEL_USAGE",total_tokens:null}]);
});
test("MiMo rejects explicitly non-message SSE event types before interpreting even valid JSON or DONE",async(t)=>{
  const normalFrames=[event({content}),event({},"stop"),done].map(e=>"data: "+JSON.stringify(e)+"\r\n\r\n");
  const cases=[
    ["error with otherwise valid content","event: error\r\n"+normalFrames.join("")+"data: [DONE]\r\n\r\n"],
    ["non-message type containing message",normalFrames[0]+"event: not-message\r\n"+normalFrames.slice(1).join("")+"data: [DONE]\r\n\r\n"],
    ["error with terminal usage",normalFrames.slice(0,2).join("")+"event: error\r\n"+normalFrames[2]+"data: [DONE]\r\n\r\n"],
    ["error with DONE",normalFrames.join("")+"event: error\r\ndata: [DONE]\r\n\r\n"],
  ];
  for(const [name,body] of cases)await t.test(name,async()=>{
    const {invoke,calls,budget}=configured({reply:()=>new Response(body,{headers})});
    await assert.rejects(invoke(),e=>e.code==="COMMAND_GATE_STREAM_INVALID"&&e.meta.stream_error_code==="CHAT_STREAM_EVENT_INVALID"&&e.meta.retryable===false);
    assert.equal(calls.filter(c=>c.opts.method==="POST").length,1);
    assert.deepEqual(budget,[{kind:"MODEL_REQUEST"}]);
  });
  const {invoke}=configured({reply:()=>new Response(normalFrames.map(frame=>"event: message\r\n"+frame).join("")+"event:message\r\ndata: [DONE]\r\n\r\n",{headers})});
  assert.deepEqual(JSON.parse((await invoke()).content),answer);
});
