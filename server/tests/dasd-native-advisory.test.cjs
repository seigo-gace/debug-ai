"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const http=require("node:http");
const {createAiCoreAdapter}=require("../adapters/ai-core.js");
const {createCommandModule,localTaskPacket,PERSONAL_ADVISORY_ENVELOPE}=require("../command-module/index.js");
const {PERSONAL_MODEL_IDS,PERSONAL_MODEL_PORTS}=require("../roles.js");
const id=PERSONAL_MODEL_IDS.dasd4b;
const evi="EVI_"+"a".repeat(24),other="EVI_"+"b".repeat(24);
const task={task_id:"diagnose",kind:"diagnosis",role:"diagnoser",depends_on:[],paths:[],deliverable:"Resolve contradiction",verification:"Independent test",acceptance_ids:["A1"]};
const answer={disposition:"PLAN",unknowns:[],evidence_refs:[evi,other],model_selection:{roles:["diagnoser"],policy:"advisory",work_graph:[task]},tool_selection:"none",correction:"Perform the correction in normal work only",verification:"independent review",completion_criteria:"advisory",expected_decision:"Resolve observed conflict",action_plan:["compare witnesses"]};
const config=()=>Object.fromEntries(Object.entries(PERSONAL_MODEL_IDS).map(([k,model_id])=>[k,{model_id,origin:"http://127.0.0.1:"+PERSONAL_MODEL_PORTS[k],runtime_context_tokens:8192,max_output_tokens:k==="dasd4b"?4096:2048}]));
const setup=(fetchImpl,overrides={})=>createAiCoreAdapter({baseUrl:"http://127.0.0.1:18187",apiKey:"fixture",dispatcher:{},fetchImpl,dispatchMode:"model_gates",commandModelGates:config(),personalDevelopment:true,runtimeContextTokens:8192,dasdNativeAdvisory:true,...overrides});
const packet=()=>localTaskPacket({case_id:"consult_"+"a".repeat(24)+"_arbitrate",instruction:"Resolve grounded difficulty",context:"observations disagree",data_class:"LOCAL_ONLY",evidence:[{evidence_id:evi,observation:"First independent material observation"},{evidence_id:other,observation:"Second independent material observation"}]});
const opts=()=>({system:"advisory scope",user:JSON.stringify({task:packet()}),maxTokens:4096,deadlineAt:Date.now()+5000,dataClass:"LOCAL_ONLY",outputEnvelope:PERSONAL_ADVISORY_ENVELOPE});
const terminal=(content=JSON.stringify(answer),finish="stop")=>[{model:id,choices:[{delta:{reasoning_content:"fixture thinking must never escape"},finish_reason:null}],usage:{thinking_tokens:1}},{model:id,choices:[{delta:{content},finish_reason:finish}]},{model:id,choices:[],usage:{prompt_tokens:100,completion_tokens:1200,total_tokens:1300,thinking_tokens:1030,claimed_applied:true}}];
const sse=(rows)=>rows.map(r=>typeof r==="string"?r:"data: "+JSON.stringify(r)+"\n\n").join("")+"data: [DONE]\n\n";
function fixture(rows=terminal(),budget=4096){
 const calls=[],dispatch=[];let fetchImpl=async(url,o)=>{
  calls.push({url,o});
  if(o.method==="GET")return Response.json({object:"list",data:[{object:"model",id}]});
  return new Response(sse(rows),{headers:{"content-type":"text/event-stream",...(budget===null?{}:{"X-AI-Core-Local-Token-Budget":JSON.stringify({context_tokens:8192,effective_max_tokens:budget})})}});
 };
 return {calls,dispatch,ai:setup(fetchImpl),budgetEvent:event=>dispatch.push(event)};
}

test("native DASD advisory uses one qualified JSON/SSE wire request and preserves unknown application evidence",async()=>{
 const f=fixture(),result=await f.ai.callCommandModel("dasd4b",{...opts(),dispatchBudget:f.budgetEvent});
 assert.equal(result.content,JSON.stringify(answer));assert.equal(f.calls.length,2);assert.equal(f.calls[1].url,"http://127.0.0.1:18190/v1/chat/completions");
 const req=f.calls[1].o,body=JSON.parse(req.body);
 assert.equal(req.headers["X-AI-Core-Client"],"debug-ai");assert.equal(req.headers["X-AI-Core-Answer-Reserve-Tokens"],"768");
 assert.match(body.messages[0].content,/^You are a helpful assistant\.\n/);assert.match(body.messages[0].content,/advisory scope/);
 assert.equal(body.max_tokens,4096);assert.equal(body.reasoning_budget_tokens,3328);assert.equal(body.temperature,1);assert.equal(body.top_p,1);assert.equal(body.chat_template_kwargs.enable_thinking,true);
 assert.deepEqual(body.stream_options,{include_usage:true});assert.ok(body.response_format.schema);assert.ok(!Object.hasOwn(body,"tools"));
 assert.deepEqual(result.telemetry.dasd_native_advisory,{requested_generation_tokens:4096,requested_reasoning_budget_tokens:3328,answer_reserve_tokens:768,effective_generation_tokens:4096,context_tokens:8192,thinking_tokens:1030,provider_claimed_applied:true,application_status:"UNCONFIRMED"});
 assert.equal(result.telemetry.system_prompt_sha256,require("node:crypto").createHash("sha256").update(body.messages[0].content).digest("hex"));
 assert.deepEqual(f.dispatch,[{kind:"MODEL_REQUEST"},{kind:"MODEL_USAGE",total_tokens:1300}]);
 assert.doesNotMatch(JSON.stringify(result),/fixture thinking must never escape/);
});
test("native advisory is configuration-bound and route change fences existing runs",async()=>{
 const f=fixture(),legacy=setup(()=>{}, {dasdNativeAdvisory:false}),changed=setup(()=>{}, {dasdAdvisoryTimeoutMs:800000});
 assert.notEqual(f.ai.local_role_route_binding,legacy.local_role_route_binding);assert.notEqual(f.ai.local_role_route_binding,changed.local_role_route_binding);assert.equal(f.ai.dasd_advisory_max_tokens,4096);
 assert.throws(()=>setup(()=>{}, {personalDevelopment:false}),/DASD|PROFILE/);
 await assert.rejects(f.ai.callCommandModel("dasd4b",{...opts(),dasdNativeAdvisory:true}),{code:"COMMAND_DASD_NATIVE_ADVISORY_INVALID"});
 await assert.rejects(f.ai.callCommandModel("dasd4b",{...opts(),outputEnvelope:undefined}),{code:"COMMAND_DASD_NATIVE_ADVISORY_INVALID"});
 await assert.rejects(f.ai.callCommandModel("dasd4b",{...opts(),maxTokens:768}),{code:"COMMAND_DASD_NATIVE_ADVISORY_INVALID"});
 await assert.rejects(f.ai.callRoleModel("diagnoser","dasd4b"),{code:"ROLE_MODEL_NOT_ADMITTED"});
 await assert.rejects(f.ai.callRoleModel("local_reviewer","mimo9b"),{code:"ROLE_MODEL_NOT_ADMITTED"});
 assert.equal(f.calls.length,0);
});
test("native advisory rejects missing or reduced actual Core budget without fallback or duplicate POST",async()=>{
 for(const budget of [null,2000]){
  const f=fixture(terminal(),budget);
  await assert.rejects(f.ai.callCommandModel("dasd4b",opts()),e=>e.code==="COMMAND_DASD_NATIVE_CONTEXT_UNCONFIRMED"&&e.meta.retryable===false);
  assert.equal(f.calls.length,2);
 }
});
test("native advisory rejects raw thoughts, tools, explicit SSE errors and length; never replays",async()=>{
 const bad=[
  [terminal("<think>private fixture</think>"+JSON.stringify(answer)),"COMMAND_DASD_NATIVE_REASONING_NOT_SEPARATED"],
  [terminal("not JSON"),"COMMAND_DASD_NATIVE_ADVISORY_RESPONSE_INVALID"],
  [[{model:id,choices:[{delta:{tool_calls:[{function:{name:"inadmissible"}}]},finish_reason:"tool_calls"}]}],"COMMAND_GATE_INCOMPLETE_RESPONSE"],
  [["event: error\ndata: "+JSON.stringify(terminal()[1])+"\n\n"],"COMMAND_GATE_STREAM_INVALID"],
  [terminal(JSON.stringify(answer),"length"),"COMMAND_GATE_INCOMPLETE_RESPONSE"]
 ];
 for(const [rows,code] of bad){
  const f=fixture(rows);
  await assert.rejects(f.ai.callCommandModel("dasd4b",opts()),e=>e.code===code&&!JSON.stringify(e.meta??{}).includes("private fixture"));
  assert.equal(f.calls.length,2);
 }
});
test("native command module carries grounded advisory and independently validates exact requested role, not execution authority",async()=>{
 const f=fixture();
 const input={packet:packet(),mode:"QWEN_ONLY",deadlineAt:Date.now()+5000,maxTokensByModel:{dasd4b:4096},commandModel:"dasd4b",dispatchBudget:f.budgetEvent};
 const result=await createCommandModule({aiCore:f.ai}).evaluate(input);
 assert.equal(result.state,"CANDIDATE_ONLY");assert.equal(result.execution_authority,"NONE");assert.equal(result.quality_status,"NOT_VERIFIED");assert.deepEqual(result.selected_candidate,answer);assert.equal(result.calls[0].model,"dasd4b");assert.equal(result.calls[0].telemetry.dasd_native_advisory.application_status,"UNCONFIRMED");
 const mutation={...answer,model_selection:{roles:["patch_engineer"],policy:"advisory",work_graph:[{...task,kind:"candidate",role:"patch_engineer"}]}};
 const bad=fixture(terminal(JSON.stringify(mutation)));
 assert.equal((await createCommandModule({aiCore:bad.ai}).evaluate(input)).selected_candidate,null);
 const unsupported=fixture(terminal(JSON.stringify({...answer,evidence_refs:["EVI_"+"c".repeat(24)]})));
 assert.equal((await createCommandModule({aiCore:unsupported.ai}).evaluate(input)).selected_candidate,null);
});
test("explicit unavailable DASD never falls back to ordinary planner",async()=>{
 let dispatched=0;
 const aiCore={planning_model:"deepseek4b",commandModelStatus:()=>({configured_models:["deepseek4b"]}),callCommandModel:async()=>{dispatched++;throw Error("unexpected");}};
 const result=await createCommandModule({aiCore}).evaluate({packet:packet(),mode:"QWEN_ONLY",deadlineAt:Date.now()+5000,maxTokensByModel:{dasd4b:4096,deepseek4b:2048},commandModel:"dasd4b"});
 assert.equal(result.state,"BLOCKED");assert.equal(result.reason,"COMMAND_MODEL_NOT_CONFIGURED");assert.equal(dispatched,0);
});
test("actual loopback HTTP SSE exercises shared native transport without an upstream model",async t=>{
 let post=0,seen;
 const server=http.createServer(async(req,res)=>{
  if(req.method==="GET"){res.setHeader("content-type","application/json");res.end(JSON.stringify({object:"list",data:[{object:"model",id}]}));return;}
  post++;let raw="";for await(const c of req)raw+=c;seen=JSON.parse(raw);
  res.writeHead(200,{"content-type":"text/event-stream","X-AI-Core-Local-Token-Budget":JSON.stringify({context_tokens:8192,effective_max_tokens:4096})});
  const bytes=Buffer.from(sse(terminal()));res.write(bytes.subarray(0,103));res.end(bytes.subarray(103));
 });
 await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(0,"127.0.0.1",resolve);});t.after(()=>new Promise(r=>server.close(r)));
 const origin="http://127.0.0.1:"+server.address().port;
 const ai=setup((url,o)=>{const {dispatcher,...req}=o;return fetch(origin+new URL(url).pathname,req);});
 const result=await ai.callCommandModel("dasd4b",opts());
 assert.equal(result.content,JSON.stringify(answer));assert.equal(post,1);assert.equal(seen.reasoning_budget_tokens,3328);
});

test("legacy phase-two admission refusal cannot replay phase one",async()=>{
 const calls=[];
 const ai=setup(async(_url,o)=>{
  calls.push(o);if(o.method==="GET")return Response.json({object:"list",data:[{object:"model",id}]});
  const b=JSON.parse(o.body);
  if(b.stream)return new Response(sse([{model:id,choices:[{delta:{reasoning_content:"fixture local reasoning"},finish_reason:"length"}]}]),{headers:{"content-type":"text/event-stream"}});
  return Response.json({error:{code:"ADMISSION_DEADLINE_EXPIRED"}},{status:429});
 },{dasdNativeAdvisory:false});
 await assert.rejects(ai.callCommandModel("dasd4b",opts()),{code:"COMMAND_GATE_INFERENCE_HTTP"});
 assert.equal(calls.length,3);assert.equal(JSON.parse(calls[1].body).stream,true);assert.equal(JSON.parse(calls[2].body).stream,false);
});

test("personal DASD is never ordinary chat even when native support configuration is not present",async t=>{
 const f=fixture();assert.ok(f.ai.commandModelStatus().configured_models.includes("dasd4b"));assert.equal(f.ai.chatModelStatus().configured_models.includes("dasd4b"),false);
 await assert.rejects(f.ai.callChatModel({model:"dasd4b",messages:[{role:"user",content:"ordinary greeting"}],maxTokens:256,deadlineAt:Date.now()+5000}),{code:"CHAT_DASD_ADVISORY_ONLY"});
 assert.equal(f.calls.length,0);
 const legacy=setup(()=>{assert.fail("chat must not dispatch")},{dasdNativeAdvisory:false});
 assert.equal(legacy.chatModelStatus().configured_models.includes("dasd4b"),false);
 await assert.rejects(legacy.callChatModel({model:"dasd4b",messages:[{role:"user",content:"ordinary greeting"}],maxTokens:256,deadlineAt:Date.now()+5000}),{code:"CHAT_DASD_ADVISORY_ONLY"});
});

test("authenticated actual chat API denies ordinary DASD and keeps admitted three model choices",async t=>{
 const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto"),{createChatHandler}=require("../chat/index.js");
 const f=fixture(),root=fs.mkdtempSync(path.join(os.tmpdir(),"lord-dasd-chat-")),token=crypto.randomBytes(24).toString("hex");
 const handler=createChatHandler({runtimeRoot:root,token,aiCore:f.ai,teachingAuthorization:null});
 const server=http.createServer(async(req,res)=>{if(!await handler(req,res,new URL(req.url,"http://localhost")))res.writeHead(404).end();});
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));t.after(async()=>{await new Promise(resolve=>server.close(resolve));fs.rmSync(root,{recursive:true,force:true});});
 const url="http://127.0.0.1:"+server.address().port+"/chat/api",headers={authorization:"Bearer "+token,"content-type":"application/json"};
 const status=await fetch(url,{headers});assert.equal(status.status,200);assert.deepEqual((await status.json()).chat_models,["deepseek4b","qwen38","mimo9b"]);
 const response=await fetch(url,{method:"POST",headers,body:JSON.stringify({turn_id:crypto.randomUUID(),text:"ordinary greeting",mode:"converse",chat_model:"dasd4b",max_tokens:256})});
 assert.equal(response.status,503);assert.equal((await response.json()).error,"CHAT_MODEL_NOT_CONFIGURED");assert.equal(f.calls.length,0);
});

test("new Gate advisory restriction receipt survives command rejection without re-dispatch",async()=>{
 const calls=[],ai=setup(async(_url,o)=>{calls.push(o);if(o.method==="GET")return Response.json({object:"list",data:[{object:"model",id}]});return Response.json({error:{code:"DASD_ON_DEMAND_ADVISORY_REQUIRED"}},{status:403});});
 await assert.rejects(ai.callCommandModel("dasd4b",opts()),e=>e.code==="COMMAND_GATE_INFERENCE_HTTP"&&e.meta?.status===403&&e.meta?.upstream_reported_code==="DASD_ON_DEMAND_ADVISORY_REQUIRED");
 assert.equal(calls.length,2);
});

test("actual DASD native HTTP preserves candidate content but cannot rehabilitate conflicting terminal measurements",async t=>{
 let posts=0;const dispatch=[];
 const first={model:id,choices:[],usage:{prompt_tokens:100,completion_tokens:1200,total_tokens:1300,thinking_tokens:1030,claimed_applied:true},timings:{prompt_ms:12,predicted_ms:40}};
 const conflicting={model:id,choices:[],usage:{prompt_tokens:100,completion_tokens:1300,total_tokens:1400,thinking_tokens:1100,claimed_applied:false},timings:{prompt_ms:12,predicted_ms:41}};
 const server=http.createServer(async(req,res)=>{
  if(req.method==="GET"){res.setHeader("content-type","application/json");res.end(JSON.stringify({object:"list",data:[{object:"model",id}]}));return;}
  posts++;for await(const _ of req){}res.writeHead(200,{"content-type":"text/event-stream","X-AI-Core-Local-Token-Budget":JSON.stringify({context_tokens:8192,effective_max_tokens:4096})});
  res.end(sse([...terminal().slice(0,2),first,conflicting,first]));
 });
 await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(0,"127.0.0.1",resolve);});t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));});
 const origin="http://127.0.0.1:"+server.address().port,ai=setup((url,o)=>{const {dispatcher,...req}=o;return fetch(origin+new URL(url).pathname,req);});
 const result=await ai.callCommandModel("dasd4b",{...opts(),dispatchBudget:e=>dispatch.push(e)});
 assert.equal(result.content,JSON.stringify(answer));assert.equal(posts,1);
 assert.equal(result.telemetry.prompt_tokens,100);assert.equal(result.telemetry.completion_tokens,null);assert.equal(result.telemetry.total_tokens,null);
 assert.equal(result.telemetry.prompt_eval_ms,12);assert.equal(result.telemetry.decode_ms,null);
 assert.equal(result.telemetry.dasd_native_advisory.thinking_tokens,null);assert.equal(result.telemetry.dasd_native_advisory.provider_claimed_applied,null);assert.equal(result.telemetry.dasd_native_advisory.application_status,"UNCONFIRMED");
 assert.deepEqual(dispatch,[{kind:"MODEL_REQUEST"},{kind:"MODEL_USAGE",total_tokens:null}]);
});

test("actual Core native ceiling opt-in delegates DASD allocation and old owner remains explicit",{skip:process.env.DASD_CEILING_FIXTURE!=="1"},async()=>{
 const origin=process.env.DASD_CORE_GATE_URL,calls=[],events=[];
 const fetchImpl=(url,o)=>{const {dispatcher,...req}=o;if(o.method==="POST")calls.push({body:JSON.parse(o.body),header:o.headers["X-AI-Core-Answer-Reserve-Tokens"]});return fetch(origin+new URL(url).pathname,req);};
 const before=setup(fetchImpl,{coreInferenceSupport:{dasd4b:{answer_reserve_tokens:768}}}),after=setup(fetchImpl,{coreInferenceSupport:{dasd4b:{answer_reserve_tokens:768,native_ceiling:true}}});
 assert.notEqual(before.local_role_route_binding,after.local_role_route_binding);
 const inherited=Object.assign(Object.create({native_ceiling:true}),{answer_reserve_tokens:768});
 assert.equal(setup(fetchImpl,{coreInferenceSupport:{dasd4b:inherited}}).local_role_route_binding,before.local_role_route_binding);
 for(const invalid of [{mimo9b:{answer_reserve_tokens:256,native_ceiling:true}},{dasd4b:{answer_reserve_tokens:768,native_ceiling:false}},{dasd4b:{answer_reserve_tokens:256,native_ceiling:true}}])
   assert.throws(()=>setup(fetchImpl,{coreInferenceSupport:invalid}),{code:"AI_CORE_INFERENCE_SUPPORT_CONFIG_INVALID"});
 const old=await before.callCommandModel("dasd4b",{...opts(),dispatchBudget:e=>events.push(e)});
 const result=await after.callCommandModel("dasd4b",{...opts(),dispatchBudget:e=>events.push(e)});
 assert.equal(calls.length,2);
 assert.equal(calls[0].body.reasoning_budget_tokens,3328);assert.equal(calls[0].header,"768");assert.equal(calls[0].body.ai_core_inference.budget_mode,"explicit");
 assert.equal(calls[1].body.reasoning_budget_tokens,undefined);assert.equal(calls[1].header,undefined);assert.equal(calls[1].body.ai_core_inference.budget_mode,"native_ceiling");
 assert.equal(result.content,old.content);assert.equal(result.content,JSON.stringify(answer));
 assert.deepEqual(result.telemetry.dasd_native_advisory,old.telemetry.dasd_native_advisory);
 const receipt=result.telemetry.ai_core_inference_support;assert.equal(receipt.reasoning_budget_tokens,3328);assert.equal(receipt.answer_reserve_tokens,768);assert.equal(receipt.settings_application_status,"UNCONFIRMED");assert.equal(receipt.input_tokens,2000);assert.equal(receipt.weight_identity_status,"NOT_VERIFIED");
 assert.deepEqual(events.map(e=>e.kind),["MODEL_REQUEST","MODEL_USAGE","MODEL_REQUEST","MODEL_USAGE"]);
 const {readSupportReceipt}=require("../adapters/core-inference-support.js");
 for(const bad of [{...receipt,reasoning_budget_tokens:3000},{...receipt,answer_reserve_tokens:700},{...receipt,budget_mode:"explicit"},{...receipt,settings_application_status:"CONFIRMED"}]){
   assert.throws(()=>readSupportReceipt(new Response("",{headers:{"X-AI-Core-Inference-Support":JSON.stringify(bad)}}),"dasd4b",calls[1].body,{context_tokens:receipt.context_tokens,effective_max_tokens:receipt.effective_max_tokens}),{code:"AI_CORE_INFERENCE_SUPPORT_RECEIPT_INVALID"});
 }
 await assert.rejects(after.callCommandModel("dasd4b",{...opts(),reasoningBudgetTokens:100,thinkingOverride:true}),{code:"COMMAND_DASD_NATIVE_ADVISORY_INVALID"});assert.equal(calls.length,2);
 console.log("DASD_CORE_NATIVE_CEILING",JSON.stringify({old_route_explicit:true,new_route_native_ceiling:true,native_request_budget:receipt.reasoning_budget_tokens,answer_reserve:receipt.answer_reserve_tokens,input:receipt.input_tokens,application_status:receipt.settings_application_status,legacy_same_body:true,dispatches:calls.length}));
});

test("actual native DASD refuses ambiguous duplicate inner advisory keys before candidate acceptance",async t=>{
 const canonical=JSON.stringify(answer);
 const arms=[
  {name:"contradictory-disposition",wire:canonical.replace('"disposition":"PLAN"','"disposition":"NEEDS_EVIDENCE","disposition":"PLAN"'),valid:false},
  {name:"escaped-disposition",wire:canonical.replace('"disposition":"PLAN"','"dispo\\u0073ition":"NEEDS_EVIDENCE","disposition":"PLAN"'),valid:false},
  {name:"nested-role",wire:canonical.replace('"roles":["diagnoser"]','"roles":["patch_engineer"],"roles":["diagnoser"]'),valid:false},
  {name:"identical-key",wire:canonical.replace('"unknowns":[]','"unknowns":[],"unknowns":[]'),valid:false},
  {name:"valid-escaped-key",wire:canonical.replace('"disposition":"PLAN"','"dispo\\u0073ition":"PLAN"'),valid:true},
  {name:"valid-escaped-value",wire:JSON.stringify({...answer,expected_decision:'Literal "disposition": "PLAN" text, evidence only.'}),valid:true}
 ];
 let arm,posts=0;
 const server=http.createServer(async(req,res)=>{
  if(req.method==="GET"){res.setHeader("content-type","application/json");res.end(JSON.stringify({object:"list",data:[{object:"model",id}]}));return;}
  posts++;let raw="";for await(const c of req)raw+=c;const body=JSON.parse(raw);
  assert.equal(body.model,id);assert.equal(body.stream,true);
  res.writeHead(200,{"content-type":"text/event-stream","X-AI-Core-Local-Token-Budget":JSON.stringify({context_tokens:8192,effective_max_tokens:4096})});
  res.end(sse(terminal(arm.wire)));
 });
 await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(0,"127.0.0.1",resolve);});t.after(()=>new Promise(r=>server.close(r)));
 const origin="http://127.0.0.1:"+server.address().port;
 const ai=setup((url,o)=>{const {dispatcher,...req}=o;return fetch(origin+new URL(url).pathname,req);});
 for(const row of arms){
  arm=row;const before=posts,account=[];
  const result=await createCommandModule({aiCore:ai}).evaluate({packet:packet(),mode:"QWEN_ONLY",deadlineAt:Date.now()+5000,maxTokensByModel:{dasd4b:4096},commandModel:"dasd4b",dispatchBudget:event=>account.push(event)});
  console.log("DASD_ADVISORY_INNER_KEYS",JSON.stringify({name:row.name,state:result.state,candidate:!!result.selected_candidate,posts:posts-before,calls:result.calls.length}));
  assert.equal(posts-before,1);assert.equal(result.calls.length,1);assert.deepEqual(account,[{kind:"MODEL_REQUEST"},{kind:"MODEL_USAGE",total_tokens:1300}]);
  assert.equal(result.state,row.valid?"CANDIDATE_ONLY":"BLOCKED");
  assert.equal(!!result.selected_candidate,row.valid);assert.equal(result.execution_authority,"NONE");
  if(!row.valid){assert.equal(result.calls[0].error_code,"COMMAND_DASD_NATIVE_ADVISORY_RESPONSE_INVALID");assert.equal(result.calls[0].output,null);}
 }
});
