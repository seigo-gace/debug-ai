"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),http=require("node:http");
const {Agent,fetch}=require("undici");
const {createAiCoreAdapter}=require("../adapters/ai-core.js");
const {PERSONAL_MODEL_IDS,PERSONAL_MODEL_PORTS}=require("../roles.js");
const {scrub}=require("../runtime-evidence.js");
const CORE_SCHEMA="gace.ai-core.context-refusal/v1",CODE="LOCAL_CHAT_CONTEXT_INSUFFICIENT";
const gates=Object.fromEntries(Object.entries(PERSONAL_MODEL_IDS).map(([k,model_id])=>[k,{model_id,origin:"http://127.0.0.1:"+PERSONAL_MODEL_PORTS[k],runtime_context_tokens:8192,max_output_tokens:4096}]));
async function setup(t){
 let mode="valid",posts=0,last=null;const transport=new Agent();
 const server=http.createServer(async(req,res)=>{
  assert.equal(req.headers.authorization,"Bearer a32-fixture");
  if(req.method==="GET"){res.setHeader("content-type","application/json");res.end(JSON.stringify({object:"list",data:[{object:"model",id:PERSONAL_MODEL_IDS.mimo9b}]}));return;}
  assert.equal(req.url,"/v1/chat/completions");let wire="";for await(const c of req)wire+=c;
  const b=JSON.parse(wire),r=b.ai_core_inference;posts++;
  const effective=b.max_tokens-256,budget={context_tokens:8192,input_tokens:8192-32-effective,requested_max_tokens:b.max_tokens,effective_max_tokens:effective};
  const v={schema:CORE_SCHEMA,gate_model:"mimo9b",model:b.model,purpose:r.purpose,budget_mode:r.budget_mode,requested_answer_reserve_tokens:r.answer_reserve_tokens,answer_reserve_tokens:r.answer_reserve_tokens,reasoning_budget_tokens:Math.min(512,b.max_tokens-r.answer_reserve_tokens),reasoning_budget_status:"UNCONFIRMED",prepared_request_sha256:"a".repeat(64),input_count_method:"NATIVE_CHAT_INPUT_TOKENS",requested_max_tokens:b.max_tokens,effective_max_tokens:effective,generation_dispatch_status:"NOT_EXECUTED",generation_authorized:false,semantic_verified:false};
  let header=JSON.stringify(v),status=422,code=CODE;
  if(mode==="foreign")header=JSON.stringify({...v,purpose:"other"});
  if(mode==="bad_budget")header=JSON.stringify({...v,effective_max_tokens:effective+1});
  if(mode==="unknown")header=JSON.stringify({...v,generation_dispatch_status:"UNKNOWN"});
  if(mode==="raw")header=JSON.stringify({...v,raw_reasoning:"secret payload"});
  if(mode==="duplicate")header=header.slice(0,-1)+',"semantic_verified":false}';
  if(mode==="provider")code="LOCAL_CHAT_UPSTREAM_REJECTED";
  if(mode==="old")header=null;
  last={v,budget,b};res.writeHead(status,{"content-type":"application/json",...(header===null?{}:{"X-AI-Core-Context-Refusal":header})});
  res.end(JSON.stringify({error:{code},token_budget:budget}));
 });
 await new Promise(r=>server.listen(0,"127.0.0.1",r));
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));await transport.close();});
 const local="http://127.0.0.1:"+server.address().port;
 const ai=createAiCoreAdapter({baseUrl:gates.mimo9b.origin,apiKey:"a32-fixture",dispatchMode:"model_gates",personalDevelopment:true,commandModelGates:gates,runtimeContextTokens:8192,dispatcher:transport,coreInferenceSupport:{mimo9b:{answer_reserve_tokens:256}},fetchImpl:(url,opts)=>{const u=new URL(url);assert.equal(u.origin,gates.mimo9b.origin);return fetch(local+u.pathname,opts);}});
 return {ai,set:m=>mode=m,get:()=>({posts,last})};
}
test("actual HTTP private Gate context refusal opt-in binds typed reported diagnostic to the original model request without new dispatch",async t=>{
 const f=await setup(t),events=[];
 const args={system:"Investigate original requirement",user:"Inspect actual src/a.js",maxTokens:4096,deadlineAt:Date.now()+10000,onProgress:e=>events.push(e)};
 let e;try{await f.ai.callRoleModel("code_scout","mimo9b",args);assert.fail("expected context refusal");}catch(x){e=x;}
 const {last,posts}=f.get();assert.equal(posts,1);assert.equal(e.code,"COMMAND_GATE_INFERENCE_HTTP");assert.deepEqual(e.meta.upstream_token_budget,last.budget);
 assert.deepEqual(e.meta.upstream_context_refusal,last.v);
 const saved=events.findLast(x=>x.phase==="FAILED");assert.deepEqual(saved.upstream_context_refusal,last.v);
 assert.deepEqual(scrub(saved).upstream_context_refusal,last.v);
 console.log("A32_REFUSAL",JSON.stringify({posts,budget:last.budget,status:last.v.generation_dispatch_status,prepared_request_sha256:last.v.prepared_request_sha256,stored:true}));
 for(const mode of ["foreign","bad_budget","unknown","raw","duplicate","provider","old"]){
  f.set(mode);let err;try{await f.ai.callRoleModel("code_scout","mimo9b",{...args,deadlineAt:Date.now()+10000});assert.fail("expected refusal");}catch(x){err=x;}
  assert.equal(err.code,"COMMAND_GATE_INFERENCE_HTTP",mode);assert.equal(err.meta.upstream_context_refusal,undefined,mode);assert.deepEqual(err.meta.upstream_token_budget,f.get().last.budget,mode);
 }
 assert.equal(f.get().posts,8);
 assert.equal(scrub({...saved,upstream_context_refusal:{...last.v,raw_reasoning:"secret"}}).upstream_context_refusal,"[REDACTED]");
});
test("chat common direct refusal keeps the same typed receipt and scrubs unrelated or unknown-dispatch claims",async t=>{
 const f=await setup(t);
 let err;try{await f.ai.callChatModel({model:"mimo9b",messages:[{role:"user",content:"Preserve original work"}],maxTokens:4096,deadlineAt:Date.now()+10000});assert.fail("expected exact refusal");}catch(e){err=e;}
 const {last,posts}=f.get();assert.equal(posts,1);assert.ok(["CHAT_GATE_HTTP","CHAT_STREAM_HTTP"].includes(err.code));assert.deepEqual(err.meta.upstream_token_budget,last.budget);assert.deepEqual(err.meta.upstream_context_refusal,last.v);assert.equal(last.v.purpose,"chat");
 const failure={schema:"debugai.execution-failure/v1",code:"COMMAND_GATE_INFERENCE_HTTP",dispatch_mode:"model_gates",upstream_http_status:422,upstream_reported_code:CODE,upstream_token_budget:last.budget,failure_class:"LOCAL_CONTEXT_ADMISSION",upstream_context_refusal:last.v};
 assert.deepEqual(scrub(failure).upstream_context_refusal,last.v);
 for(const wrong of [{...failure,outcome_unknown:true},{...failure,upstream_http_status:502},{...failure,upstream_reported_code:"LOCAL_CHAT_UPSTREAM_REJECTED"},{...failure,upstream_context_refusal:{...last.v,prepared_request_sha256:"private"}},{...failure,upstream_context_refusal:{...last.v,answer_reserve_tokens:9000}},{upstream_context_refusal:last.v}])assert.equal(scrub(wrong).upstream_context_refusal,"[REDACTED]");
});
