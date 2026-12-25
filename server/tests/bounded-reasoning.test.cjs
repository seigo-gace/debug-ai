"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {executeChat}=require("../adapters/chat-model-gate.js");
const {
  extractAnswerAfterLastThink,
  runBoundedReasoningCompletion,
  executeBoundedReasoningForChat
}=require("../adapters/bounded-reasoning.js");
const {resolveBoundedReasoningBudgets,getPersonalModelProfile}=require("../control/model-profiles.js");

const spec={origin:"http://127.0.0.1:18190",model_id:"dasd-model",max_output_tokens:1968,runtime_context_tokens:8192};
const identity=()=>({object:"list",data:[{id:"dasd-model"}]});
const sse=chunks=>chunks.map(x=>"data: "+JSON.stringify(x)+"\n\n").join("")+"data: [DONE]\n\n";
const opts=()=>({messages:[{role:"user",content:"hello"}],maxTokens:768,deadlineAt:Date.now()+60000});

test("dasd profile budgets and ceilings validate",()=>{
  const profile=getPersonalModelProfile("dasd4b");
  assert.equal(profile.bounded_reasoning.mode,"ALWAYS_ON");
  assert.deepEqual(resolveBoundedReasoningBudgets("dasd4b"),{reasoning_budget_tokens:1200,answer_budget_tokens:768,path:null});
  assert.throws(()=>resolveBoundedReasoningBudgets("dasd4b",{reasoning_budget_tokens:1300}),/REASONING_BUDGET_INVALID/);
  assert.throws(()=>resolveBoundedReasoningBudgets("dasd4b",{answer_budget_tokens:900}),/ANSWER_BUDGET_INVALID/);
});

test("answer extraction ignores echoed think prefill",()=>{
  const echoed=extractAnswerAfterLastThink("<think>\nhidden\n</think>\n\n"+'{"verdict":"PASS"}');
  assert.equal(echoed,'{"verdict":"PASS"}');
});

test("single-phase dasd chat answers within reasoning budget",async()=>{
  const stream=sse([
    {model:"dasd-model",choices:[{delta:{reasoning_content:"thought"},finish_reason:null}]},
    {model:"dasd-model",choices:[{delta:{content:"<think>\nthought\n</think>\n\nok"},finish_reason:null}]},
    {model:"dasd-model",choices:[{delta:{},finish_reason:"stop"}]}
  ]);
  let n=0;const calls=[];
  const fetchImpl=async(url,req)=>{if(req.method==="GET")return Response.json(identity());calls.push([url,JSON.parse(req.body)]);return new Response(stream,{headers:{"content-type":"text/event-stream"}});};
  const result=await executeChat({spec,model:"dasd4b",options:opts(),fetchImpl,apiKey:"test",timeoutMs:60000});
  assert.equal(result.content,"ok");
  assert.equal(calls.length,1);
  assert.equal(calls[0][1].stream,true);
  assert.equal(calls[0][1].max_tokens,1200);
});

test("budget exhausted uses phase two with echoed prefill",async()=>{
  const phase1=sse([
    {model:"dasd-model",choices:[{delta:{reasoning_content:"long reasoning"},finish_reason:null}]},
    {model:"dasd-model",choices:[{delta:{},finish_reason:"length"}]}
  ]);
  const phase2Body={model:"dasd-model",choices:[{finish_reason:"stop",message:{content:"<think>\nlong reasoning\n</think>\n\n"+'{"verdict":"DISAGREE"}'}}],usage:{completion_tokens:40}};
  let n=0;const calls=[];
  const fetchImpl=async(url,req)=>{
    if(req.method==="GET")return Response.json(identity());
    const body=JSON.parse(req.body);
    calls.push(body);
    if(body.stream===true)return new Response(phase1,{headers:{"content-type":"text/event-stream"}});
    return Response.json(phase2Body);
  };
  const result=await runBoundedReasoningCompletion({
    model:"dasd4b",spec,messages:[{role:"system",content:"sys"},{role:"user",content:"task"}],
    budgets:resolveBoundedReasoningBudgets("dasd4b"),
    fetchImpl,req:{signal:AbortSignal.timeout(60000),redirect:"error"},headers:{authorization:"Bearer t"},
    modelId:"dasd-model",expectedBinding:null,streamPhaseOne:true
  });
  assert.equal(result.content,'{"verdict":"DISAGREE"}');
  assert.equal(calls.length,2);
  assert.equal(calls[0].stream,true);
  assert.equal(calls[1].stream,false);
  assert.equal(calls[1].messages.at(-1).role,"assistant");
  assert.match(calls[1].messages.at(-1).content,/^<think>\nlong reasoning\n<\/think>\n\n$/);
  assert.equal(result.bounded_reasoning.phases.length,2);
});

test("phase two without answer fails with explicit code",async()=>{
  const phase1=sse([{model:"dasd-model",choices:[{delta:{reasoning_content:"x"},finish_reason:null}]},{model:"dasd-model",choices:[{delta:{},finish_reason:"length"}]}]);
  let n=0;
  const fetchImpl=async(_url,req)=>{
    if(req.method==="GET")return Response.json(identity());
    const body=JSON.parse(req.body);
    if(body.stream===true)return new Response(phase1,{headers:{"content-type":"text/event-stream"}});
    return Response.json({model:"dasd-model",choices:[{finish_reason:"stop",message:{content:"<think>\nx\n</think>\n\n"}}]});
  };
  await assert.rejects(()=>executeBoundedReasoningForChat({spec,model:"dasd4b",options:opts(),fetchImpl,apiKey:"test",timeoutMs:60000,systemPrompt:"sys"}),e=>e.code==="DASD_REASONING_BUDGET_EXHAUSTED_NO_ANSWER"&&typeof e.meta?.bounded_reasoning?.reasoning_digest==="string");
});

test("429 is not retried by bounded chat executor",async()=>{
  let calls=0;
  const fetchImpl=async(_url,req)=>{calls++;if(req.method==="GET")return Response.json(identity());return Response.json({error:{code:"MODEL_CONCURRENCY_LIMIT"}},{status:429});};
  await assert.rejects(()=>executeBoundedReasoningForChat({spec,model:"dasd4b",options:opts(),fetchImpl,apiKey:"test",timeoutMs:60000,systemPrompt:"sys"}),e=>e.code==="CHAT_STREAM_HTTP"&&e.meta?.upstream_reported_code==="MODEL_CONCURRENCY_LIMIT");
  assert.equal(calls,2);
});

test("qwen chat path remains single completion",async()=>{
  const bodies=[];
  const fetchImpl=async(url,req)=>{
    if(req.method==="GET")return Response.json(identity());
    bodies.push(JSON.parse(req.body));
    return Response.json({model:"dasd-model",choices:[{message:{content:"plain"},finish_reason:"stop"}]});
  };
  const qspec={...spec,model_id:"dasd-model"};
  await executeChat({spec:qspec,model:"deepseek4b",options:opts(),fetchImpl,apiKey:"test",timeoutMs:60000});
  assert.equal(bodies.length,1);
  assert.equal(bodies[0].stream,false);
});
test("phase-1 stream requests usage but does not equate completion with reasoning tokens; command path is deterministic",async()=>{
  const {runBoundedReasoningCompletion}=require("../adapters/bounded-reasoning.js");
  const modelId="/models/DASD-4B-Thinking.Q4_K_M.gguf";let body;
  const sse=[{model:modelId,choices:[{delta:{reasoning_content:"think"}}]},{model:modelId,choices:[{delta:{content:"answer"},finish_reason:"stop"}]},{model:modelId,choices:[],usage:{prompt_tokens:5,completion_tokens:7,total_tokens:12}}].map(x=>"data: "+JSON.stringify(x)+"\n\n").join("")+"data: [DONE]\n\n";
  const fetchImpl=async(_u,o)=>{body=JSON.parse(o.body);return new Response(sse,{status:200,headers:{"content-type":"text/event-stream"}});};
  const out=await runBoundedReasoningCompletion({model:"dasd4b",spec:{origin:"http://x"},messages:[{role:"user",content:"q"}],budgets:{reasoning_budget_tokens:100,answer_budget_tokens:50,prefill_reasoning_max_chars:1000},fetchImpl,req:{},headers:{},modelId,expectedBinding:null,temperature:0}).catch(e=>({error:e.code||e.message}));
  assert.deepEqual(body.stream_options,{include_usage:true});
  assert.equal(body.temperature,0);
  assert.equal(out.error,undefined);
  assert.equal(out.bounded_reasoning.phases[0].completion_tokens,7);
  assert.equal(out.bounded_reasoning.phases[0].reasoning_tokens,null);
});

test("legacy DASD fallback does not emit raw reasoning tags or thought deltas to chat",async()=>{
  const deltas=[];
  const stream=sse([{model:"dasd-model",choices:[{delta:{reasoning_content:"private fixture reasoning"},finish_reason:null}]},{model:"dasd-model",choices:[{delta:{content:"<think>private fixture reasoning</think>safe answer"},finish_reason:"stop"}]}]);
  const result=await executeBoundedReasoningForChat({spec,model:"dasd4b",options:{...opts(),onDelta:d=>deltas.push(d)},fetchImpl:async(_url,req)=>req.method==="GET"?Response.json(identity()):new Response(stream,{headers:{"content-type":"text/event-stream"}}),apiKey:"fixture",timeoutMs:60000,systemPrompt:"sys"});
  assert.equal(result.content,"safe answer");assert.deepEqual(deltas,["safe answer"]);
  assert.equal(extractAnswerAfterLastThink("<think>unfinished private fixture"),"");
});
