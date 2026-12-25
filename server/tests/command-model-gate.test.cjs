"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {createAiCoreAdapter}=require("../adapters/ai-core.js");
const {QWEN_MODEL}=require("../adapters/command-model-gate.js");
const existing={granite:"http://127.0.0.1:18181",qwen3:"http://127.0.0.1:18182",ministral:"http://127.0.0.1:18183",coder:"http://127.0.0.1:18184"};
const candidate={qwen35:{origin:"http://127.0.0.1:18185",model_id:QWEN_MODEL,runtime_context_tokens:8192,max_output_tokens:2048}};
const options={system:"Qualification only",user:"Synthetic prompt",maxTokens:512,dataClass:"SYNTHETIC_QUALIFICATION"};
const opts=()=>({...options,deadlineAt:Date.now()+10000});
function json(data,status=200){return {ok:status===200,status,text:async()=>JSON.stringify(data)};}
function identity(id){return json({object:"list",data:[{object:"model",id}]});}
function answer(id,finish="stop"){return json({model:id,choices:[{finish_reason:finish,message:{content:'{"candidate":true}'}}],usage:{prompt_tokens:10,completion_tokens:5,total_tokens:15}});}
function adapter(fetchImpl,overrides={}){
  return createAiCoreAdapter({baseUrl:"http://127.0.0.1:18080",apiKey:"synthetic-auth-example",dispatchMode:"model_gates",modelGateBaseUrls:existing,commandModelGates:candidate,fetchImpl,...overrides});
}
test("same Gate credential and private origin, authenticated identity check then one candidate POST",async()=>{
  const calls=[],ai=adapter(async(url,o)=>{calls.push({url,o});return o.method==="GET"?identity(QWEN_MODEL):answer(QWEN_MODEL);});
  const out=await ai.callCommandModel("qwen35",opts());
  assert.equal(out.model_id,QWEN_MODEL);assert.equal(out.telemetry.total_tokens,15);assert.equal(out.telemetry.cost,null);
  assert.deepEqual(calls.map(c=>c.url),[candidate.qwen35.origin+"/v1/models",candidate.qwen35.origin+"/v1/chat/completions"]);
  assert.ok(calls.every(c=>c.o.redirect==="error"&&c.o.headers.authorization==="Bearer synthetic-auth-example"));
  assert.equal(JSON.parse(calls[1].o.body).chat_template_kwargs.enable_thinking,false);
  const {createHash}=require("node:crypto");
  assert.equal(out.telemetry.request_body_sha256,createHash("sha256").update(calls[1].o.body).digest("hex"));
  assert.equal(out.telemetry.prefix_hash,createHash("sha256").update(JSON.parse(calls[1].o.body).messages[0].content).digest("hex"));
  assert.equal(ai.endpointForRole("researcher"),existing.granite+"/v1/chat/completions");
});
test("wrong identity never dispatches inference",async()=>{
  let count=0;const ai=adapter(async()=>{count++;return identity("/models/wrong.gguf");});
  await assert.rejects(()=>ai.callCommandModel("qwen35",opts()),e=>e.code==="COMMAND_GATE_IDENTITY_MISMATCH");assert.equal(count,1);
});
test("incomplete response and transport error do not retry or leak response",async()=>{
  for(const failure of ["length","transport"]){
    let count=0;const ai=adapter(async(_,o)=>{count++;if(o.method==="GET")return identity(QWEN_MODEL);if(failure==="transport")throw Error("upstream-secret-body");return answer(QWEN_MODEL,"length");});
    await assert.rejects(()=>ai.callCommandModel("qwen35",opts()),e=>(failure==="length"?e.code==="COMMAND_GATE_INCOMPLETE_RESPONSE"&&e.meta.completion_kind==="OUTPUT_LIMIT":e.code==="COMMAND_GATE_TRANSPORT_FAILED")&&!JSON.stringify(e.meta??{}).includes("upstream-secret-body")&&!e.message.includes("upstream-secret-body"));assert.equal(count,2);
  }
});
test("candidate uses the same existing dispatch queue as a specialist",async()=>{
  let release,entered;const held=new Promise(r=>release=r),start=new Promise(r=>entered=r),calls=[];
  const ai=adapter(async(url,o)=>{
    calls.push(url);
    if(url.startsWith(existing.coder)){entered();await held;return json({choices:[{finish_reason:"stop",message:{content:'{"ok":true}'}}]});}
    return o.method==="GET"?identity(QWEN_MODEL):answer(QWEN_MODEL);
  });
  const role=ai.call("code_scout",{user:"task"});await start;
  const command=ai.callCommandModel("qwen35",opts());
  await new Promise(r=>setImmediate(r));assert.equal(calls.length,1);
  release();await role;await command;assert.equal(calls.length,3);
});
test("queued candidate expires without dispatch and does not break existing queue",async()=>{
  let release,entered;const hold=new Promise(r=>release=r),start=new Promise(r=>entered=r);let qwenCalls=0;
  const ai=adapter(async(url,o)=>{if(url.startsWith(existing.coder)){entered();await hold;return json({choices:[{finish_reason:"stop",message:{content:'{"ok":true}'}}]});}qwenCalls++;return o.method==="GET"?identity(QWEN_MODEL):answer(QWEN_MODEL);});
  const role=ai.call("code_scout",{user:"task"});await start;
  await assert.rejects(()=>ai.callCommandModel("qwen35",{...opts(),deadlineAt:Date.now()+30}),e=>e.code==="AI_CORE_QUEUE_TIMEOUT");
  assert.equal(qwenCalls,0);release();await role;await ai.callCommandModel("qwen35",opts());assert.equal(qwenCalls,2);
});
test("external candidate accepts only explicit synthetic qualification, never a direct remote URL",async()=>{
  const deepseek={origin:"http://127.0.0.1:18186",model_id:"deepseek/qualification-fixture",runtime_context_tokens:8192,max_output_tokens:2048};
  let calls=0;const ai=adapter(async(_,o)=>{calls++;return o.method==="GET"?identity(deepseek.model_id):answer(deepseek.model_id);},{commandModelGates:{deepseek}});
  await assert.rejects(()=>ai.callCommandModel("deepseek",opts()),e=>e.code==="COMMAND_EXTERNAL_DATA_NOT_ADMITTED");assert.equal(calls,0);
  const enabled=adapter(async(_,o)=>{calls++;if(o.method==="POST"){assert.equal(o.headers["X-AI-Core-Data-Class"],"SYNTHETIC_QUALIFICATION");assert.equal(JSON.parse(o.body).chat_template_kwargs,undefined);}return o.method==="GET"?identity(deepseek.model_id):answer(deepseek.model_id);},{commandModelGates:{deepseek},commandExternalQualification:true});
  await assert.rejects(()=>enabled.callCommandModel("deepseek",{...opts(),dataClass:"LOCAL_ONLY"}),e=>e.code==="COMMAND_EXTERNAL_DATA_NOT_ADMITTED");assert.equal(calls,0);
  await enabled.callCommandModel("deepseek",opts());assert.equal(calls,2);
  assert.throws(()=>adapter(()=>{},{commandModelGates:{deepseek:{...deepseek,origin:"https://example.com"}}}),/COMMAND_GATE_ORIGIN_INVALID/);
  assert.throws(()=>adapter(()=>{},{commandModelGates:{qwen35:{...candidate.qwen35,origin:existing.granite}}}),/COMMAND_GATE_ORIGIN_INVALID/);
});
test("unconfigured and over-budget candidate requests do not dispatch",async()=>{
  let n=0;const ai=adapter(async()=>{n++;});
  await assert.rejects(()=>ai.callCommandModel("deepseek",opts()),e=>e.code==="COMMAND_MODEL_NOT_CONFIGURED");
  await assert.rejects(()=>ai.callCommandModel("qwen35",{...opts(),maxTokens:3000}),e=>e.code==="COMMAND_GATE_BUDGET_INVALID");
  assert.equal(n,0);
});

test("standalone command mode needs no legacy URL or four specialist Gates",async()=>{
  const calls=[];
  const deepseek={origin:"http://127.0.0.1:18186",model_id:"deepseek/deepseek-v4.1-flash-1017",runtime_context_tokens:8192,max_output_tokens:4096};
  const ai=createAiCoreAdapter({baseUrl:null,apiKey:"synthetic-auth-example",dispatchMode:"command_only",
    commandModelGates:{...candidate,deepseek},commandExternalQualification:true,
    fetchImpl:async(url,o)=>{calls.push(url);const id=url.startsWith(deepseek.origin)?deepseek.model_id:QWEN_MODEL;return o.method==="GET"?identity(id):answer(id);}});
  assert.deepEqual(ai.commandModelStatus().configured_models,["qwen35","deepseek"]);
  assert.equal(ai.endpoint,null);
  assert.throws(()=>ai.endpointForRole("researcher"),/Standalone command mode/);
  await assert.rejects(()=>ai.call("code_scout",{user:"task"}),e=>e.code==="COMMAND_ONLY_ROLE_NOT_ADMITTED");
  await assert.rejects(()=>ai.callPrepared("researcher",{system:"task"}),e=>e.code==="COMMAND_ONLY_ROLE_NOT_ADMITTED");
  await assert.rejects(()=>ai.preflightConfiguredGates(),e=>e.code==="AI_CORE_GATE_PREFLIGHT_MODE_INVALID");
  assert.equal(calls.length,0);
  await ai.callCommandModel("qwen35",opts());
  await ai.callCommandModel("deepseek",opts());
  assert.deepEqual(calls,[candidate.qwen35.origin+"/v1/models",candidate.qwen35.origin+"/v1/chat/completions",deepseek.origin+"/v1/models",deepseek.origin+"/v1/chat/completions"]);
});
test("standalone rejects specialist settings and empty candidate set",()=>{
  for(const override of [{modelGateBaseUrls:existing},{commandModelGates:{}},{scoutPairDispatch:true},{adaptiveLocalDiagnosis:true},{inputTokenShadow:true}]){
    assert.throws(()=>createAiCoreAdapter({baseUrl:null,apiKey:"synthetic-auth-example",dispatchMode:"command_only",commandModelGates:candidate,fetchImpl:()=>{},...override}),e=>e.code==="COMMAND_ONLY_CONFIG_INVALID");
  }
});

test("standalone teaching lanes overlap different models and serialize the same model",async()=>{
  const deepseek={origin:"http://127.0.0.1:18186",model_id:"deepseek/qualification-fixture",runtime_context_tokens:8192,max_output_tokens:2048};
  let release,entered;const hold=new Promise(r=>release=r),start=new Promise(r=>entered=r);let qwenPosts=0,deepPosts=0;
  const ai=createAiCoreAdapter({baseUrl:null,apiKey:"synthetic-auth-example",dispatchMode:"command_only",parallelTeaching:true,
    commandModelGates:{...candidate,deepseek},commandExternalQualification:true,fetchImpl:async(url,o)=>{
      const remote=url.startsWith(deepseek.origin),id=remote?deepseek.model_id:QWEN_MODEL;
      if(o.method==="GET")return identity(id);
      if(remote){deepPosts++;return answer(id);}
      if(++qwenPosts===1){entered();await hold;}return answer(id);
    }});
  const first=ai.callCommandModel("qwen35",opts());await start;
  const second=ai.callCommandModel("qwen35",opts());
  await ai.callCommandModel("deepseek",opts());
  assert.equal(deepPosts,1);assert.equal(qwenPosts,1);
  release();await Promise.all([first,second]);assert.equal(qwenPosts,2);
});
test("parallel teaching cannot alter specialist dispatch defaults",()=>{
  assert.throws(()=>adapter(()=>{},{parallelTeaching:true}),e=>e.code==="TEACHING_PARALLEL_MODE_INVALID");
});

test("all six canonical role prompts reach selected local model while retaining role identity",async()=>{
  const {ROLES}=require("../roles.js");
  const calls=[],ai=adapter(async(url,o)=>{
    calls.push({url,o});
    if(o.method==="GET")return identity(QWEN_MODEL);
    return url.startsWith(existing.coder)?json({choices:[{finish_reason:"stop",message:{content:'{"ok":true}'}}]}):answer(QWEN_MODEL);
  });
  for(const role of Object.keys(ROLES)){
    for(const model of ["qwen35","coder"]){
      const start=calls.length;
      const out=await ai.callRoleModel(role,model,{system:"role test",user:"synthetic task",maxTokens:512,deadlineAt:Date.now()+10000});
      assert.equal(out.role,role);
      const sent=calls.slice(start),post=sent.at(-1);
      assert.equal(post.url,(model==="coder"?existing.coder:candidate.qwen35.origin)+"/v1/chat/completions");
      assert.match(JSON.stringify(JSON.parse(post.o.body).messages),new RegExp("ROLE="+role));
      assert.equal(sent.length,model==="coder"?1:2);
    }
  }
});
test("explicit role switching does not admit remote or unknown model",async()=>{
  let calls=0;const ai=adapter(async()=>{calls++;});
  for(const model of ["deepseek","unknown"]){
    await assert.rejects(()=>ai.callRoleModel("code_scout",model,opts()));
  }
  assert.equal(calls,0);
});

test("switched Qwen roles retain their own effective deadline",async()=>{
  for(const role of ["researcher","diagnoser"]){
    const calls=[];
    const ai=adapter(async(url,o)=>{
      calls.push(o.method);
      if(o.method==="GET")return identity(QWEN_MODEL);
      await new Promise((resolve,reject)=>{
        const timer=setTimeout(resolve,100);
        const abort=()=>{clearTimeout(timer);reject(o.signal.reason);};
        o.signal.addEventListener("abort",abort,{once:true});
        if(o.signal.aborted)abort();
      });
      return answer(QWEN_MODEL);
    },{timeoutMs:20});
    const result=await ai.callRoleModel(role,"qwen35",{system:"role deadline regression",user:"synthetic deadline fixture",maxTokens:128,timeoutMsOverride:2000,deadlineAt:Date.now()+3000});
    assert.equal(result.role,role);
    assert.equal(result.model,QWEN_MODEL);
    assert.deepEqual(calls,["GET","POST"]);
  }
});
test("switched Qwen role never exceeds explicit role deadline",async()=>{
  const ai=adapter(async(url,o)=>{
    if(o.method==="GET")return identity(QWEN_MODEL);
    await new Promise((resolve,reject)=>{
      const timer=setTimeout(resolve,200);
      const abort=()=>{clearTimeout(timer);reject(o.signal.reason);};
      o.signal.addEventListener("abort",abort,{once:true});
      if(o.signal.aborted)abort();
    });
    return answer(QWEN_MODEL);
  },{timeoutMs:600000});
  await assert.rejects(()=>ai.callRoleModel("researcher","qwen35",{system:"deadline",user:"synthetic deadline fixture",maxTokens:128,timeoutMsOverride:30,deadlineAt:Date.now()+3000}),e=>e.code==="COMMAND_DEADLINE_EXPIRED");
});

test("configured Qwen/Coder role route has a stable independent binding",()=>{
  const fetchImpl=()=>{throw Error("binding must not dispatch");};
  const base=adapter(fetchImpl), binding=base.local_role_route_binding;
  assert.match(binding,/^[a-f0-9]{64}$/);
  const spec=candidate.qwen35;
  const reordered={qwen35:{max_output_tokens:spec.max_output_tokens,runtime_context_tokens:spec.runtime_context_tokens,model_id:spec.model_id,origin:spec.origin}};
  assert.equal(adapter(fetchImpl,{commandModelGates:reordered}).local_role_route_binding,binding);
  for(const changed of [{origin:"http://127.0.0.1:19185"},{max_output_tokens:1024},{runtime_context_tokens:4096}]){
    const next=adapter(fetchImpl,{commandModelGates:{qwen35:{...spec,...changed}}});
    assert.notEqual(next.local_role_route_binding,binding);
    assert.equal(next.runtime_route_binding,base.runtime_route_binding);
  }
  assert.notEqual(adapter(fetchImpl,{modelGateBaseUrls:{...existing,coder:"http://127.0.0.1:19184"}}).local_role_route_binding,binding);
  assert.equal(adapter(fetchImpl,{commandModelGates:{}}).local_role_route_binding,null);
});

test("lost paid teacher response recovers the exact settled answer without a second inference",async()=>{
  const deepseek={origin:"http://127.0.0.1:18186",model_id:"deepseek/qualification-fixture",runtime_context_tokens:8192,max_output_tokens:2048};
  const effectId="test-effect-recover",calls=[];
  const response={model:deepseek.model_id,id:"gen-1",choices:[{finish_reason:"stop",message:{content:'{"lesson":"actual fixture"}'}}],
    usage:{prompt_tokens:10,completion_tokens:5,total_tokens:15},
    teacher_receipt:{schema:"gace.ai-core.teacher-receipt/v1",effect_id:effectId,execution_id:"exec-1",origin:"coordinator",state:"SETTLED",generation:"gen-1",maximum_units:10000000000,charge_units:1000000000,receipt_digest:"a".repeat(64)}};
  for(const recovered of [true,false]){
    calls.length=0;
    const ai=adapter(async(url,o)=>{
      calls.push({url,body:o.body,headers:o.headers});
      if(o.method==="GET")return identity(deepseek.model_id);
      if(url.endsWith("/v1/chat/completions"))throw Error("lost original response");
      assert.ok(url.endsWith("/internal/teacher/result"));
      return recovered?json(response):json({error:{code:"TEACHER_COMPLETION_NOT_RECORDED"}},409);
    },{commandModelGates:{deepseek},commandExternalQualification:true});
    if(recovered){
      const out=await ai.callCommandModel("deepseek",{...opts(),effectId});
      assert.equal(out.content,response.choices[0].message.content);assert.equal(out.telemetry.cost,0.001);assert.equal(out.teacher_receipt.effect_id,effectId);
    }else await assert.rejects(()=>ai.callCommandModel("deepseek",{...opts(),effectId}),e=>e.code==="COMMAND_GATE_TRANSPORT_FAILED");
    assert.deepEqual(calls.map(c=>c.url),[deepseek.origin+"/v1/models",deepseek.origin+"/v1/chat/completions",deepseek.origin+"/internal/teacher/result"]);
    assert.equal(calls[1].body,calls[2].body);
    assert.equal(calls[2].headers["X-AI-Core-Effect-Id"],effectId);
  }
});

// Explicit local A/B option; legacy production default remains off until qualified.
test("Qwen candidate thinking is explicitly switchable with unchanged request contract",async()=>{
  const calls=[],ai=adapter(async(_,o)=>{if(o.method==="GET")return identity(QWEN_MODEL);calls.push(JSON.parse(o.body));return answer(QWEN_MODEL);});
  await ai.callCommandModel("qwen35",{...opts(),thinkingOverride:false});
  await ai.callCommandModel("qwen35",{...opts(),thinkingOverride:true});
  assert.equal(calls[0].chat_template_kwargs.enable_thinking,false);
  assert.equal(calls[1].chat_template_kwargs.enable_thinking,true);
  assert.deepEqual({...calls[0],chat_template_kwargs:calls[1].chat_template_kwargs},calls[1]);
  const role=await ai.callRoleModel("diagnoser","qwen35",{...opts(),thinkingOverride:true});
  assert.equal(role.thinking,true);assert.equal(calls.at(-1).chat_template_kwargs.enable_thinking,true);
  await assert.rejects(()=>ai.callCommandModel("qwen35",{...opts(),thinkingOverride:"true"}),e=>e.code==="COMMAND_THINKING_OPTION_INVALID");
});

test("Qwen command and role return exact local budget without changing requested inference",async()=>{
  const receipt={context_tokens:8192,effective_max_tokens:128};
  const calls=[];
  const ai=adapter(async(_,o)=>{if(o.method==="GET")return identity(QWEN_MODEL);calls.push(JSON.parse(o.body));return {...answer(QWEN_MODEL),headers:{get:n=>n.toLowerCase()==="x-ai-core-local-token-budget"?JSON.stringify(receipt):null}};});
  const cmd=await ai.callCommandModel("qwen35",opts());
  assert.deepEqual(cmd.local_context_budget,receipt);
  const role=await ai.callRoleModel("code_scout","qwen35",{...opts()});
  assert.equal(role.control_plane.max_tokens,128);
  assert.equal(role.control_plane.context_limited,true);
  assert.deepEqual(role.control_plane.local_context_budget,receipt);
  assert.equal(calls[0].max_tokens,512);
  assert.equal(calls[1].max_tokens,512);
});
test("Qwen rejects invalid local budget evidence but accepts absent legacy evidence",async()=>{
  for(const value of [null,JSON.stringify({context_tokens:8192,effective_max_tokens:513}),JSON.stringify({context_tokens:64,effective_max_tokens:128})]){
    const ai=adapter(async(_,o)=>o.method==="GET"?identity(QWEN_MODEL):{...answer(QWEN_MODEL),headers:{get:n=>n.toLowerCase()==="x-ai-core-local-token-budget"?value:null}});
    if(value===null){const result=await ai.callCommandModel("qwen35",opts());assert.equal(result.local_context_budget,undefined);}
    else await assert.rejects(()=>ai.callCommandModel("qwen35",opts()),e=>e.code==="AI_CORE_LOCAL_BUDGET_INVALID");
  }
});

test("shared local gate diagnostic codes survive command and chat errors without replay or raw messages",async()=>{
  const {executeChat}=require("../adapters/chat-model-gate.js");
  const cases=[
    [{error:{code:"LOCAL_CHAT_UPSTREAM_REJECTED",message:"private text"}},"LOCAL_CHAT_UPSTREAM_REJECTED"],
    [{error:{code:"LOCAL_CHAT_CONTEXT_INSUFFICIENT"}},"LOCAL_CHAT_CONTEXT_INSUFFICIENT"],
    ...["INVALID_REQUEST_SIZE","INVALID_STREAM_FLAG","INVALID_WAIT_DEADLINE","ADAPTER_OVERRIDE_NOT_AUTHORIZED","INVALID_EXPECTED_WEIGHT_BINDING","INFERENCE_WEIGHT_BINDING_MISMATCH"].map(code=>[{error:{code,message:"private text"}},code]),
    [{error:{code:"untrusted_code"}},null],
    [{error:{code:"LOCAL_CHAT_UPSTREAM_REJECTED",message:"x".repeat(1024)}},null]
  ];
  for(const [payload,expected] of cases){
    for(const mode of ["command","chat","stream","coder"]){
      let posts=0;
      const fetchImpl=async(url,req)=>{
        if(url.endsWith("/v1/models"))return new Response(JSON.stringify({object:"list",data:[{object:"model",id:QWEN_MODEL}]}));
        posts++;return new Response(JSON.stringify(payload),{status:400});
      };
      const operation=mode==="command"?adapter(fetchImpl).callCommandModel("qwen35",opts()):
        mode==="coder"?adapter(fetchImpl).callRoleModel("code_scout","coder",{user:"task"}):
        executeChat({spec:candidate.qwen35,options:{messages:[{role:"user",content:"task"}],maxTokens:512,deadlineAt:Date.now()+10000,...(mode==="stream"?{onDelta:()=>{}}:{})},fetchImpl,apiKey:"synthetic-auth-example",timeoutMs:10000});
      await assert.rejects(operation,e=>e.code===(mode==="command"?"COMMAND_GATE_INFERENCE_HTTP":mode==="coder"?"AI_CORE_HTTP":mode==="stream"?"CHAT_STREAM_HTTP":"CHAT_GATE_HTTP")&&e.meta?.status===400&&e.meta?.upstream_reported_code===expected&&!JSON.stringify(e).includes("private text"));
      assert.equal(posts,1);
    }
  }
});

test("existing Qwen work-item protocol reuses native JSON Schema, without restricting role result fields",async()=>{
  const {WORK_ITEM_ENVELOPE,workItemResponseFormat}=require("../control/invocation-compiler.js");
  const calls=[],a=adapter(async(url,o)=>{if(o.method==="GET")return identity(QWEN_MODEL);calls.push(JSON.parse(o.body));return answer(QWEN_MODEL);},{runtimeContextTokens:8192});
  await a.callRoleModel("researcher","qwen35",{user:"synthetic task",maxTokens:128,deadlineAt:Date.now()+10000,outputEnvelope:WORK_ITEM_ENVELOPE});
  const schema=calls[0].response_format;
  assert.deepEqual(schema,workItemResponseFormat());
  assert.deepEqual(schema.schema.oneOf.map(x=>x.properties.status.enum[0]),["CONTINUE","COMPLETE","BLOCKED"]);
  assert.equal(schema.schema.oneOf[1].properties.result.additionalProperties,true);
  assert.equal(schema.schema.oneOf[0].properties.progress.additionalProperties,true);
  await a.callCommandModel("qwen35",opts());
  assert.deepEqual(calls[1].response_format,{type:"json_object"});
  await assert.rejects(()=>a.callCommandModel("qwen35",{...opts(),outputEnvelope:"untrusted"}),e=>e.code==="COMMAND_GATE_OUTPUT_ENVELOPE_INVALID");
});

test("two-model specialist profile uses both physical cores independently; same model and aliases serialize",async()=>{
 const events=[],held=new Map(),tick=()=>new Promise(r=>setImmediate(r));
 const ai=createAiCoreAdapter({baseUrl:"http://127.0.0.1:18080",apiKey:"synthetic-auth-example",dispatchMode:"model_gates",
  modelGateBaseUrls:{coder:existing.coder},commandModelGates:candidate,runtimeContextTokens:8192,
  fetchImpl:async(url,o)=>{
   if(o.method==="GET")return identity(QWEN_MODEL);
   const msg=JSON.parse(o.body).messages[1].content;events.push("start:"+msg);
   await new Promise(r=>held.set(msg,r));
   return url.startsWith(existing.coder)?json({choices:[{finish_reason:"stop",message:{content:'{"ok":true}'}}]}):answer(QWEN_MODEL);
  }});
 assert.equal(ai.active_role_profile,"QWEN_CODER");
 const coder=ai.call("code_scout",{user:"coder-one"});
 const qwen=ai.call("causal_scout",{user:"qwen-one"});
 const coderNext=ai.call("patch_engineer",{user:"coder-two"});
 const qwenNext=ai.call("diagnoser",{user:"qwen-two"});
 for(let i=0;i<10&&events.length<2;i++)await tick();
 assert.deepEqual(new Set(events),new Set(["start:coder-one","start:qwen-one"]));
 held.get("coder-one")();await coder;
 for(let i=0;i<10&&!held.has("coder-two");i++)await tick();
 assert.ok(held.has("coder-two"));assert.equal(held.has("qwen-two"),false);
 held.get("coder-two")();await coderNext;
 held.get("qwen-one")();await qwen;
 for(let i=0;i<10&&!held.has("qwen-two");i++)await tick();
 assert.ok(held.has("qwen-two"));held.get("qwen-two")();await qwenNext;
});

 test("local Qwen requests opt into bounded existing admission queue without replay",async()=>{
  const calls=[];
  const ai=adapter(async(url,o)=>{calls.push(o);if(o.method==="GET")return identity(QWEN_MODEL);return new Response(JSON.stringify({error:{code:"MODEL_RESOURCE_LEASE_BUSY"}}),{status:429});});
  await assert.rejects(()=>ai.callRoleModel("causal_scout","qwen35",{user:"synthetic contention",maxTokens:128,deadlineAt:Date.now()+10000}),e=>e.code==="COMMAND_GATE_INFERENCE_HTTP"&&e.meta.status===429&&e.meta.upstream_reported_code==="MODEL_RESOURCE_LEASE_BUSY");
  assert.equal(calls.length,2);
  assert.equal(calls[0].headers["X-AI-Core-Wait-Ms"],undefined);
  assert.ok(Number(calls[1].headers["X-AI-Core-Wait-Ms"])>0&&Number(calls[1].headers["X-AI-Core-Wait-Ms"])<=30000);
});

 test("Qwen admission deadline before backend dispatch can rejoin the same bounded role request",async()=>{
  const calls=[];let post=0;const ai=adapter(async(url,o)=>{
    calls.push({method:o.method,body:o.body,headers:{...o.headers}});
    if(o.method==="GET")return identity(QWEN_MODEL);
    if(++post===1)return new Response(JSON.stringify({error:{code:"ADMISSION_DEADLINE_EXPIRED"}}),{status:429});
    return answer(QWEN_MODEL);
  });
  const out=await ai.callRoleModel("local_reviewer","qwen35",{...opts(),user:"synthetic reviewer fixture",maxTokens:128});
  assert.equal(out.role,"local_reviewer");assert.equal(post,2);
  assert.deepEqual(calls.map(x=>x.method),["GET","POST","POST"]);
  assert.equal(calls[1].body,calls[2].body);
  assert.ok(Number(calls[2].headers["X-AI-Core-Wait-Ms"])<Number(calls[1].headers["X-AI-Core-Wait-Ms"]));
 });
 test("local upstream 429 and unverified denial never replay; expired original deadline does not renew",async()=>{
  for(const code of ["LOCAL_CHAT_UPSTREAM_REJECTED","UNKNOWN_DENIAL","MODEL_RESOURCE_LEASE_BUSY","ADMISSION_DEADLINE_EXPIRED"]){
    let posts=0;const ai=adapter(async(_,o)=>{if(o.method==="GET")return identity(QWEN_MODEL);posts++;return new Response(JSON.stringify({error:{code}}),{status:429});});
    await assert.rejects(()=>ai.callCommandModel("qwen35",{...opts(),deadlineAt:Date.now()+500}),e=>e.code==="COMMAND_GATE_INFERENCE_HTTP");
    assert.equal(posts,1);
  }
 });

test("personal Code Scout final grammar excludes further tool requests without dropping canonical fields",()=>{
 const {personalFinalCodeScoutResponseFormat}=require("../adapters/command-model-gate.js");const schema=personalFinalCodeScoutResponseFormat().schema;
 assert.equal(schema.additionalProperties,false);assert.equal(Object.hasOwn(schema.properties,"tool_requests"),false);
 assert.deepEqual(schema.required,["relevant_files","call_path","excluded_files","unknowns","contract_mismatch"]);assert.ok(schema.properties.claims);assert.equal(schema.properties.contract_mismatch.anyOf[0].type,"null");
});

test("personal reviewer grammar permits evidence requests but final output retains all canonical claims",()=>{
 const {personalReviewerResponseFormat}=require("../adapters/command-model-gate.js");
 const normal=personalReviewerResponseFormat().schema,final=personalReviewerResponseFormat(true).schema;
 assert.equal(normal.anyOf.length,3);assert.deepEqual(normal.anyOf.slice(0,2),final.anyOf);
 for(const variant of final.anyOf){
  assert.deepEqual(variant.required,["verdict","decision","claims"]);assert.equal(variant.additionalProperties,false);
  assert.equal(Object.hasOwn(variant.properties,"tool_requests"),false);
  assert.ok(variant.properties.claims.items.properties.evidence_refs);
  assert.ok(variant.properties.claims.items.properties.counter_evidence_refs);
  assert.ok(variant.properties.claims.items.properties.falsification_condition);
  assert.equal(Object.hasOwn(variant.properties.claims,"maxItems"),false);
 }
 assert.deepEqual(normal.anyOf[2].required,["tool_requests"]);
 assert.equal(normal.anyOf[2].properties.tool_requests.items.properties.arguments.additionalProperties,true);
 const {validateRequiredRoleShape}=require("../control/role-output-validator.js");
 for(const verdict of ["PASS","FAIL","UNKNOWN","INSUFFICIENT_EVIDENCE","BLOCKED","APPROVED","REJECTED","ACCEPTED"]){
  for(const decision of ["CONTINUE","HANDOFF","INSUFFICIENT_EVIDENCE","BLOCKED","DONE"]){
   const allowed=final.anyOf.some(v=>v.properties.verdict.enum.includes(verdict)&&v.properties.decision.enum.includes(decision));
   let valid=true;try{validateRequiredRoleShape("local_reviewer",{verdict,decision,claims:[]});}catch{valid=false;}
   assert.equal(allowed,valid,verdict+"/"+decision);
  }
 }
});

test("local command context refusal preserves only validated matching capacity for Reviewer continuation without transport replay",async()=>{
  const {isReviewContextLimit}=require("../control/tool-loop.js");
  const budget={context_tokens:8192,input_tokens:8100,requested_max_tokens:512,effective_max_tokens:0};
  for(const [status,token_budget,valid] of [[422,budget,true],[422,{...budget,requested_max_tokens:256},false],[422,{...budget,effective_max_tokens:1},false],[422,{...budget,input_tokens:100},false],[400,budget,false],[422,null,false]]){
    let posts=0;
    const ai=adapter(async(_,o)=>{if(o.method==="GET")return identity(QWEN_MODEL);posts++;return new Response(JSON.stringify({error:{code:"LOCAL_CHAT_CONTEXT_INSUFFICIENT",message:"private diagnostic text"},token_budget}),{status});});
    await assert.rejects(()=>ai.callCommandModel("qwen35",opts()),error=>{
      assert.equal(error.code,"COMMAND_GATE_INFERENCE_HTTP");
      assert.equal(error.meta.dispatch_mode,"model_gates");
      assert.deepEqual(error.meta.upstream_token_budget,valid?budget:null);
      assert.equal(isReviewContextLimit(error),valid);
      assert.ok(!JSON.stringify(error).includes("private diagnostic text"));return true;
    });
    assert.equal(posts,1);
  }
  assert.equal(isReviewContextLimit({code:"COMMAND_GATE_TRANSPORT_FAILED",meta:{status:422,dispatch_mode:"model_gates",upstream_reported_code:"LOCAL_CHAT_CONTEXT_INSUFFICIENT",upstream_token_budget:budget}}),false);
});


test("personal role admission uses the existing separate queue allowance without changing legacy deadlines",async()=>{
 const {executeCommandModel}=require("../adapters/command-model-gate.js"),{PERSONAL_MODEL_IDS}=require("../roles.js");
 const model="mimo9b",id=PERSONAL_MODEL_IDS[model],spec={origin:"http://127.0.0.1:18189",model_id:id,max_output_tokens:2048,runtime_context_tokens:8192};
 let posts=0;const bodies=[];
 const result=await executeCommandModel({model,spec,options:{...options,dataClass:"LOCAL_ONLY",deadlineAt:Date.now()+1300},apiKey:"fixture",timeoutMs:1300,externalQualification:false,gateAdmissionBudgetMs:1800,fetchImpl:async(_,o)=>{
 if(o.method==="GET")return identity(id);bodies.push(o.body);if(++posts===1){await new Promise(r=>setTimeout(r,350));return json({error:{code:"ADMISSION_DEADLINE_EXPIRED"}},429);}return answer(id);}});
 assert.equal(posts,2);assert.equal(bodies[0],bodies[1]);assert.ok(result.telemetry.queue_wait_ms>=350);assert.equal(result.model_id,id);
 for(const body of [{error:{code:"ADMISSION_DEADLINE_EXPIRED",message:"unverified"}},{error:{code:"LOCAL_CHAT_UPSTREAM_REJECTED"}}]){
 let n=0;await assert.rejects(()=>executeCommandModel({model,spec,options:{...options,dataClass:"LOCAL_ONLY",deadlineAt:Date.now()+1300},apiKey:"fixture",timeoutMs:1300,externalQualification:false,gateAdmissionBudgetMs:1800,fetchImpl:async(_,o)=>{if(o.method==="GET")return identity(id);n++;return json(body,429);}}),e=>e.code==="COMMAND_GATE_INFERENCE_HTTP");assert.equal(n,1);
 }
});


test("personal Reviewer schema removes only unsupported positive verdicts and preserves tool acquisition",()=>{
 const {personalReviewerResponseFormat}=require("../adapters/command-model-gate.js");
 const normal=personalReviewerResponseFormat(false,false).schema,final=personalReviewerResponseFormat(true,false).schema,unrestricted=personalReviewerResponseFormat(true).schema;
 assert.deepEqual(normal.anyOf[0],final);assert.deepEqual(normal.anyOf[1],personalReviewerResponseFormat().schema.anyOf[2]);
 assert.deepEqual(final.properties.verdict.enum,["FAIL","UNKNOWN","INSUFFICIENT_EVIDENCE","BLOCKED","REJECTED"]);
 assert.ok(unrestricted.anyOf[1].properties.verdict.enum.includes("PASS"));
 assert.deepEqual(final,unrestricted.anyOf[0]);
 const {reviewerWorkItemResponseFormat}=require("../adapters/command-model-gate.js");
 const unrestrictedWork=reviewerWorkItemResponseFormat([]).schema.oneOf,restrictedWork=reviewerWorkItemResponseFormat([],false).schema.oneOf;
 assert.deepEqual(restrictedWork[0],unrestrictedWork[0]);assert.deepEqual(restrictedWork[2],unrestrictedWork[2]);
 assert.deepEqual(restrictedWork[1].properties.result.anyOf,[unrestrictedWork[1].properties.result.anyOf[0]]);
});

test("personal reviewer grammar binds only admitted evidence in direct and continued reviews",()=>{
 const {personalReviewerResponseFormat,reviewerWorkItemResponseFormat}=require("../adapters/command-model-gate.js");
 const ids=["EVI_"+"a".repeat(24),"TRE_"+"b".repeat(24)];
 const final=personalReviewerResponseFormat(true,true,ids).schema;
 for(const variant of final.anyOf){
  const claim=variant.properties.claims.items.properties;
  assert.deepEqual(claim.evidence_refs.items.enum,ids);assert.deepEqual(claim.counter_evidence_refs.items.enum,ids);
 }
 const variants=reviewerWorkItemResponseFormat(ids).schema.oneOf;
 const continued=variants[0].properties.progress.properties.completed_claims;
 assert.deepEqual(variants[0].properties.progress.properties.evidence_refs.items.enum,ids);
 for(const claim of continued.items.anyOf){
  assert.deepEqual(claim.properties.evidence_refs.items.enum,ids);
  assert.deepEqual(claim.properties.counter_evidence_refs.items.enum,ids);
 }
 for(const variant of variants[1].properties.result.anyOf){
  assert.deepEqual(variant.properties.claims.items,continued.items);
  assert.equal(variant.properties.claims.maxItems,32);
  const original=final.anyOf.find(v=>v.properties.verdict.enum.includes(variant.properties.verdict.enum[0]));
  assert.deepEqual(variant,{...original,additionalProperties:true,properties:{...original.properties,claims:{...continued,maxItems:32}}});
 }
 for(const variant of personalReviewerResponseFormat(true,true,[]).schema.anyOf)assert.equal(variant.properties.claims.items.properties.evidence_refs.maxItems,0);
 for(const variant of personalReviewerResponseFormat(true).schema.anyOf)assert.equal(variant.properties.claims.items.properties.evidence_refs.items.enum,undefined);
});

test("local command gate retains actual provider timing and cache metrics even at output limit",async()=>{
 for(const finish of ["stop","length"]){
  const ai=adapter(async(_,o)=>o.method==="GET"?identity(QWEN_MODEL):json({model:QWEN_MODEL,choices:[{finish_reason:finish,message:{content:'{"candidate":true}'}}],usage:{prompt_tokens:100,completion_tokens:5,total_tokens:105},timings:{prompt_ms:50,predicted_ms:70,cache_n:80,prompt_n:20}}));
  const check=t=>{assert.equal(t.prompt_eval_ms,50);assert.equal(t.decode_ms,70);assert.equal(t.cache_hit_tokens,80);assert.equal(t.cache_miss_tokens,20);};
  if(finish==="stop")check((await ai.callCommandModel("qwen35",opts())).telemetry);else await assert.rejects(()=>ai.callCommandModel("qwen35",opts()),e=>{check(e.meta.telemetry);return e.code==="COMMAND_GATE_INCOMPLETE_RESPONSE";});
 }
 const ai=adapter(async(_,o)=>o.method==="GET"?identity(QWEN_MODEL):answer(QWEN_MODEL));
 const t=(await ai.callCommandModel("qwen35",opts())).telemetry;for(const k of ["prompt_eval_ms","decode_ms","cache_hit_tokens","cache_miss_tokens"])assert.equal(t[k],null);
});

test("personal Scout post-acquisition grammar retains canonical result and admitted additional tool acquisition",()=>{
 const {personalCodeScoutResponseFormat,personalFinalCodeScoutResponseFormat}=require("../adapters/command-model-gate.js");
 const normal=personalCodeScoutResponseFormat().schema;
 assert.deepEqual(normal.anyOf[0],personalFinalCodeScoutResponseFormat().schema);
 assert.deepEqual(normal.anyOf[1].required,["tool_requests"]);
 assert.equal(normal.anyOf[1].properties.tool_requests.items.properties.arguments.additionalProperties,true);
 assert.equal(Object.hasOwn(normal.anyOf[0].properties.call_path,"maxItems"),false);
});


test("negative recheck schema excludes unsupported FAIL but retains actual uncertainty and normal defect review",()=>{
 const {personalReviewerResponseFormat,reviewerWorkItemResponseFormat}=require("../adapters/command-model-gate.js");
 const ids=["EVI_"+"a".repeat(24)];
 const restricted=personalReviewerResponseFormat(true,false,ids,false).schema;
 assert.deepEqual(restricted.properties.verdict.enum,["INSUFFICIENT_EVIDENCE","UNKNOWN","BLOCKED"]);
 assert.ok(restricted.properties.claims.items.properties.comparison);
 assert.ok(personalReviewerResponseFormat(true,false,ids).schema.properties.verdict.enum.includes("FAIL"));
 assert.deepEqual(reviewerWorkItemResponseFormat(ids,false,false).schema.oneOf[1].properties.result.anyOf[0].properties.verdict.enum,restricted.properties.verdict.enum);
});

test("focused citation grammar requires the actual missing and distinct admitted evidence without forcing the prior verdict",()=>{
 const {personalReviewerResponseFormat}=require("../adapters/command-model-gate.js");
 const target="EVI_"+"a".repeat(24),source="EVI_"+"b".repeat(24),check="EVI_"+"c".repeat(24);
 const variants=personalReviewerResponseFormat(true,true,[target,source,check],true,{evidence_id:target,verdict:"PASS"}).schema.anyOf;
 const focused=variants.find(x=>JSON.stringify(x.properties.verdict.enum)==='["PASS"]'),claims=focused.properties.claims;
 assert.equal(claims.minItems,1);assert.ok(claims.items.required.includes("evidence_refs"));
 assert.deepEqual(claims.items.properties.evidence_refs.items,[{type:"string",enum:[target]},{type:"string",enum:[source,check]}]);
 assert.ok(variants.some(x=>x.properties.verdict.enum.includes("INSUFFICIENT_EVIDENCE")&&x.properties.verdict.enum.includes("FAIL")));
 assert.throws(()=>personalReviewerResponseFormat(true,true,[source,check],true,{evidence_id:target,verdict:"PASS"}),/COMMAND_GATE_REVIEW_CITATION_TARGET_INVALID/);
});

test("Scout recovery page completes only its assigned evidence window and keeps a real blocked outcome",()=>{
 const {scoutWorkItemResponseFormat}=require("../adapters/command-model-gate.js");
 const {compileInvocation,WORK_ITEM_ENVELOPE}=require("../control/invocation-compiler.js");
 const regular=scoutWorkItemResponseFormat().schema.oneOf,focused=scoutWorkItemResponseFormat(true).schema.oneOf;
 assert.deepEqual(regular.map(x=>x.properties.status.enum[0]),["CONTINUE","COMPLETE","BLOCKED"]);
 assert.deepEqual(focused.map(x=>x.properties.status.enum[0]),["COMPLETE","BLOCKED"]);
 assert.deepEqual(focused,regular.slice(1));
 const invocation=compileInvocation("code_scout",{outputEnvelope:WORK_ITEM_ENVELOPE,scoutPageFinal:true});
 assert.match(invocation.system,/COMPLETE is page-local, not whole-task acceptance/);
 assert.doesNotMatch(invocation.system,/COMPLETE requires the entire canonical role output/);
 assert.throws(()=>compileInvocation("researcher",{outputEnvelope:WORK_ITEM_ENVELOPE,scoutPageFinal:true}),/SCOUT_PAGE_PROTOCOL_INVALID/);
});

test("personal candidate grammar retains create, replace, delete, tools and explicit insufficient evidence",()=>{
 const {personalPatchEngineerResponseFormat,PERSONAL_PATCH_ENGINEER,PERSONAL_FINAL_PATCH_ENGINEER,validateRequest}=require("../adapters/command-model-gate.js");
 const regular=personalPatchEngineerResponseFormat().schema.anyOf,final=personalPatchEngineerResponseFormat(true).schema.anyOf;
 assert.deepEqual(final,regular.slice(0,2));
 assert.deepEqual(regular[2].required,["tool_requests"]);
 const variants=final[0].properties.operations.items.anyOf;
 assert.deepEqual(variants.map(v=>v.required),[["type","path","content"],["type","path","old","new"],["type","path"]]);
 assert.deepEqual(variants.map(v=>v.properties.type.enum[0]),["create","replace","delete"]);
 assert.equal(final[0].properties.operations.minItems,1);
 assert.equal(final[0].properties.operations.maxItems,undefined);
 assert.deepEqual(final[1].properties.patch_status.enum,["INSUFFICIENT_EVIDENCE","BLOCKED"]);
 assert.notEqual(PERSONAL_PATCH_ENGINEER,PERSONAL_FINAL_PATCH_ENGINEER);
});

test("R7 existing source-only grammar leaves semantic decisions to the model and excludes observed FACT narration",()=>{
 const {reviewerWorkItemResponseFormat}=require("../adapters/command-model-gate.js");
 const id="EVI_"+"a".repeat(24),full=reviewerWorkItemResponseFormat([id]).schema.oneOf,source=reviewerWorkItemResponseFormat([id],true,true,true).schema.oneOf;
 const types=claims=>claims.items.anyOf.flatMap(v=>v.properties.type.enum);
 assert.ok(types(full[0].properties.progress.properties.completed_claims).includes("FACT"));
 for(const result of source[1].properties.result.anyOf){assert.ok(types(result.properties.claims).includes("INFERENCE"));assert.ok(!types(result.properties.claims).includes("FACT"));}
 assert.ok(!types(source[0].properties.progress.properties.completed_claims).includes("FACT"));
 assert.deepEqual(source[1].properties.result.anyOf.map(x=>x.properties.verdict),full[1].properties.result.anyOf.map(x=>x.properties.verdict));
});


test("R7 synthesis grammar preserves multi-evidence verdict choices and excludes new FACT claims",()=>{
 const {reviewerWorkItemResponseFormat}=require("../adapters/command-model-gate.js");
 const ids=["EVI_"+"a".repeat(24),"EVI_"+"b".repeat(24)];
 const full=reviewerWorkItemResponseFormat(ids).schema.oneOf, synthesis=reviewerWorkItemResponseFormat(ids,true,true,true).schema.oneOf;
 for(const v of synthesis[1].properties.result.anyOf){const types=v.properties.claims.items.anyOf.flatMap(c=>c.properties.type.enum);assert.ok(!types.includes("FACT"));assert.ok(types.includes("UNKNOWN"));}
 assert.deepEqual(synthesis[1].properties.result.anyOf.map(x=>x.properties.verdict),full[1].properties.result.anyOf.map(x=>x.properties.verdict));
});

test("Researcher acquisition uses typed existing tool arguments without admitting evidence",()=>{
 const {researcherAcquisitionResponseFormat,validateRequest}=require("../adapters/command-model-gate.js"),{SCOUT_ACQUIRE_ENVELOPE}=require("../control/invocation-compiler.js"),{PERSONAL_MODEL_IDS}=require("../roles.js");
 const root=researcherAcquisitionResponseFormat().schema,variants=root.properties.tool_requests.items.anyOf;
 assert.deepEqual(variants.map(v=>v.properties.tool.enum[0]),["authority.search","authority.github.read","knowledge.search","source.read","evidence.read"]);
 const github=variants[1].properties.arguments;
 assert.equal(github.additionalProperties,false);
 assert.deepEqual(github.required,["repository","ref","path"]);
 assert.deepEqual(Object.keys(github.properties),["repository","ref","path","offset_chars","max_chars","anchor","prior_evidence_id"]);
 assert.equal(github.properties.anchor.type,"string");
 assert.equal(github.properties.prior_evidence_id.type,"string");
 assert.ok(!github.required.includes("prior_evidence_id"));
 const authority=variants[0].properties.arguments;
 assert.equal(authority.additionalProperties,false);
 assert.deepEqual(authority.required,["query"]);
 assert.deepEqual(authority.properties.conditions.items.properties.class.enum,["CORE","REQUIRED_CONTEXT","OPTIONAL"]);
 assert.ok(authority.properties.preplanned_queries.items.properties.role.enum.includes("COUNTER"));
 assert.ok(authority.properties.preplanned_queries.items.properties.normalized_query_text);
 const model="qwen38",spec={model_id:PERSONAL_MODEL_IDS[model],max_output_tokens:4096},input={system:"acquire",user:"original request",maxTokens:1024,deadlineAt:Date.now()+10000,dataClass:"LOCAL_ONLY",outputEnvelope:SCOUT_ACQUIRE_ENVELOPE,researchAcquisition:true};
 assert.doesNotThrow(()=>validateRequest(model,spec,input,false));
 assert.throws(()=>validateRequest(model,spec,{...input,outputEnvelope:undefined},false),/COMMAND_GATE_RESEARCH_ACQUISITION_INVALID/);
 const prompt=require("../control/invocation-compiler.js").compileInvocation("researcher",{task:"Original versioned research",extraSystem:"Return final role JSON",outputEnvelope:SCOUT_ACQUIRE_ENVELOPE}).system;
 assert.ok(prompt.endsWith("Runtime will execute and validate them and retain the original task."));
});

test("R4 focused source grammar requires an explicit disposition without forcing semantic support",()=>{
 const {researcherSourceWorkItemResponseFormat,validateRequest}=require("../adapters/command-model-gate.js"),{WORK_ITEM_ENVELOPE}=require("../control/invocation-compiler.js"),{PERSONAL_MODEL_IDS}=require("../roles.js");
 const id="TRE_"+"a".repeat(24),variants=researcherSourceWorkItemResponseFormat(id).schema.oneOf,results=variants.find(v=>v.properties.result).properties.result.anyOf;
 assert.ok(results.some(v=>v.properties.research_status.enum.includes("INSUFFICIENT_EVIDENCE")));assert.ok(variants.some(v=>v.properties.reason));
 for(const v of results.filter(v=>v.properties.research_status.enum.includes("SUPPORTED"))){const {evidence_refs:e,rejected_source_refs:r}=v.properties;assert.equal(e.minItems+r.minItems,1);assert.equal(e.maxItems+r.maxItems,1);assert.deepEqual(e.items.enum,[id]);assert.deepEqual(r.items.enum,[id]);}
 const model="qwen38",spec={model_id:PERSONAL_MODEL_IDS[model],max_output_tokens:4096},input={system:"repair",user:"original request",maxTokens:1024,deadlineAt:Date.now()+10000,dataClass:"LOCAL_ONLY",outputEnvelope:WORK_ITEM_ENVELOPE,researchSourceTarget:id};
 assert.doesNotThrow(()=>validateRequest(model,spec,input,false));assert.throws(()=>validateRequest(model,spec,{...input,researchSourceTarget:"invented"},false),/COMMAND_GATE_RESEARCH_SOURCE_TARGET_INVALID/);
 assert.throws(()=>validateRequest(model,spec,{...input,scoutWorkItem:true},false),/COMMAND_GATE_RESEARCH_SOURCE_TARGET_INVALID/);
});

test("R4 structured quote grammar restricts selection to actual offered lines",()=>{
 const {researcherSourceWorkItemResponseFormat,validateRequest}=require("../adapters/command-model-gate.js"),{WORK_ITEM_ENVELOPE}=require("../control/invocation-compiler.js"),{PERSONAL_MODEL_IDS}=require("../roles.js");
 const id="TRE_"+"a".repeat(24),variants=researcherSourceWorkItemResponseFormat(id,[2,4]).schema.oneOf,results=variants.find(v=>v.properties.result).properties.result.anyOf;
 const positive=results.find(v=>v.properties.research_status.enum.includes("SUPPORTED")&&v.properties.evidence_refs.minItems===1);
 assert.ok(positive.required.includes("source_quote_lines"));assert.deepEqual(positive.properties.source_quote_lines.items.enum,["L2","L4"]);assert.equal(positive.properties.source_quote_lines.minItems,1);
 assert.equal(results.filter(v=>v!==positive).every(v=>v.properties.source_quote_lines.maxItems===0),true);
 const empty=researcherSourceWorkItemResponseFormat(id,[]).schema.oneOf.find(v=>v.properties.result).properties.result.anyOf;
 assert.equal(empty.some(v=>v.properties.research_status.enum.includes("SUPPORTED")&&v.properties.evidence_refs.minItems===1),false);
 const spec={model_id:PERSONAL_MODEL_IDS.qwen38,max_output_tokens:4096},input={system:"repair",user:"original request",maxTokens:1024,deadlineAt:Date.now()+10000,dataClass:"LOCAL_ONLY",outputEnvelope:WORK_ITEM_ENVELOPE,researchSourceTarget:id,researchQuoteLineIndices:[2,4]};
 assert.doesNotThrow(()=>validateRequest("qwen38",spec,input,false));
 assert.throws(()=>validateRequest("qwen38",spec,{...input,researchQuoteLineIndices:[2,2]},false),/COMMAND_GATE_RESEARCH_QUOTE_LINES_INVALID/);
});

test("continued reviewer grammar requires actual admitted citations for facts and inferences in progress and completion",()=>{
 const {reviewerWorkItemResponseFormat}=require("../adapters/command-model-gate.js");
 const ids=["EVI_"+"a".repeat(24),"TRE_"+"b".repeat(24)];
 for(const admitted of [ids,[]]){
  const work=reviewerWorkItemResponseFormat(admitted).schema.oneOf;
  const progress=work[0].properties.progress.properties.completed_claims;
  for(const claims of [progress,...work[1].properties.result.anyOf.map(x=>x.properties.claims)]){
   const byType=type=>claims.items.anyOf.find(v=>v.properties.type.enum.includes(type));
   for(const type of ["FACT","INFERENCE","REJECTED"]){
    const schema=byType(type);
    if(!admitted.length){assert.equal(schema,undefined);continue;}
    const field=type==="REJECTED"?"counter_evidence_refs":"evidence_refs";
    assert.ok(schema.required.includes(field));assert.equal(schema.properties[field].minItems,1);
    assert.deepEqual(schema.properties[field].items.enum,ids);
   }
   assert.ok(byType("HYPOTHESIS").required.includes("falsification_condition"));
   assert.ok(!byType("UNKNOWN").required.includes("evidence_refs"));
  }
 }
});


test("bound manifest accounting occurs before the actual model POST and after measured usage",async()=>{
 const events=[],ai=adapter(async(_,o)=>{if(o.method==="GET")return identity(QWEN_MODEL);events.push("POST");return answer(QWEN_MODEL);});
 const out=await ai.callCommandModel("qwen35",{...opts(),dispatchBudget:async e=>events.push(e)});assert.equal(out.telemetry.total_tokens,15);
 assert.deepEqual(events,[{kind:"MODEL_REQUEST"},"POST",{kind:"MODEL_USAGE",total_tokens:15}]);
 events.length=0;await assert.rejects(()=>ai.callCommandModel("qwen35",{...opts(),dispatchBudget:async()=>{throw Object.assign(Error("RUN_BUDGET_DISPATCH_EXHAUSTED"),{code:"RUN_BUDGET_DISPATCH_EXHAUSTED"});}}),e=>e.code==="RUN_BUDGET_DISPATCH_EXHAUSTED");assert.deepEqual(events,[]);
});

test("Researcher source quote schema cannot exceed receiver quote count limit",()=>{
 const {researcherSourceWorkItemResponseFormat,WORK_ITEM_RESPONSE_BOUNDS}=require("../adapters/command-model-gate.js");
 const id="TRE_"+"a".repeat(24),indices=Array.from({length:20},(_,i)=>i+1);
 const format=researcherSourceWorkItemResponseFormat(id,indices);
 const result=format.schema.oneOf.find(v=>v.properties.result).properties.result.anyOf[0];
 assert.equal(result.properties.source_quote_lines.maxItems,WORK_ITEM_RESPONSE_BOUNDS.researcher_contradictions);
 assert.equal(result.properties.source_quote_lines.items.enum.length,20);
});
test("R4 failure receipt exposes only allowlisted bounds, never model text",()=>{
 const {safeMeasurementError}=require("../../scripts/review-saved-r4.cjs");
 const error={code:"COMMAND_GATE_WORK_ITEM_RESPONSE_OVERSIZE",meta:{field:"researcher.answer",actual:2401,maxLength:2400,raw:"SECRET",response:"PRIVATE"}};
 const result=safeMeasurementError(error);
 assert.equal(result.field,"researcher.answer");assert.equal(result.actual,2401);assert.equal(result.maxLength,2400);
 assert.doesNotMatch(JSON.stringify(result),/SECRET|PRIVATE/);
 assert.equal(safeMeasurementError({...error,meta:{...error.meta,field:"secret token"}}).field,undefined);
});

test("Scout focused proof grammar constrains the actual open field and preserves blocked",()=>{
 const {scoutWorkItemResponseFormat}=require("../adapters/command-model-gate.js");
 for(const scope of ["call_path","quote"]){
  const variants=scoutWorkItemResponseFormat(true,scope).schema.oneOf;
  assert.deepEqual(variants.map(x=>x.properties.status.enum[0]),["COMPLETE","BLOCKED"]);
  const result=variants[0].properties.result;
  for(const key of ["relevant_files","excluded_files","unknowns",scope==="quote"?"call_path":"claims"])assert.equal(result.properties[key].maxItems,0);
  assert.equal(result.properties[scope==="quote"?"claims":"call_path"].minItems,1);
  assert.deepEqual(result.properties.contract_mismatch,{type:"null"});assert.ok(result.required.includes("claims"));
 }
 assert.throws(()=>scoutWorkItemResponseFormat(false,"call_path"),/SCOUT_REPAIR_SCOPE_INVALID/);
 assert.throws(()=>scoutWorkItemResponseFormat(true,"other"),/SCOUT_REPAIR_SCOPE_INVALID/);
});

test("scoped researcher comparison wire admits one coverage row and rejects duplicate rows without changing other phases",()=>{
 const {scopedComparisonRowLimit,researcherRecoveryWorkItemResponseFormat,validateWorkItemEnvelopeBounds}=require("../adapters/command-model-gate.js");
 const ids=["req-0"],options={workItemRole:"researcher",workItemStepKind:"synthesis",researchRequirementItemIds:ids,user:JSON.stringify({consistency_scope:{item_id:"req-0",group:0,part:0,window:0},requirement_items:[{id:"req-0",text:"Bound actual result"}]})};
 assert.equal(scopedComparisonRowLimit(options),1);
 const schemas=researcherRecoveryWorkItemResponseFormat(ids,scopedComparisonRowLimit(options)).schema;
 const limits=[];function walk(x){if(!x||typeof x!=="object")return;if(x.requirement_item_coverage?.type==="array")limits.push(x.requirement_item_coverage.maxItems);Object.values(x).forEach(walk);}walk(schemas);
 assert.ok(limits.length>0);assert.ok(limits.every(x=>x===1));
 const row={item_id:"req-0",disposition:"unresolved",evidence_refs:[],reason:"Uncertain"};
 const result={research_status:"INSUFFICIENT_EVIDENCE",answer:"Uncertain",evidence_refs:[],rejected_source_refs:[],contradictions:[],bound_version:null,requirement_item_coverage:[row]};
 for(const make of [x=>({status:"COMPLETE",result:x}),x=>({status:"CONTINUE",progress:{completed_result:x,evidence_refs:[],remaining_work:"Compare"}})]){
  assert.doesNotThrow(()=>validateWorkItemEnvelopeBounds(make(result),options));
  const duplicate={...result,requirement_item_coverage:[row,row]};
  assert.throws(()=>validateWorkItemEnvelopeBounds(make(duplicate),options),e=>e.code==="COMMAND_GATE_WORK_ITEM_RESPONSE_OVERSIZE"&&e.meta.field==="requirement_item_coverage"&&e.meta.maxItems===1);
  assert.doesNotThrow(()=>validateWorkItemEnvelopeBounds(make(duplicate),{...options,user:"{}"}));
 }
 assert.equal(scopedComparisonRowLimit({...options,workItemStepKind:undefined}),null);
 assert.equal(scopedComparisonRowLimit({...options,researchRequirementItemIds:["req-1"]}),null);
});
