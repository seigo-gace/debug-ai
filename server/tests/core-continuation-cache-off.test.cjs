"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),http=require("node:http"),{once}=require("node:events"),{createHash}=require("node:crypto");
const {createAiCoreAdapter}=require("../adapters/ai-core.js");
const {bindingFromRequest}=require("../adapters/core-continuation.js");
const {PERSONAL_MODEL_IDS,PERSONAL_MODEL_PORTS}=require("../roles.js"),model=PERSONAL_MODEL_IDS.mimo9b;
const gates=Object.fromEntries(Object.entries(PERSONAL_MODEL_IDS).map(([k,model_id])=>[k,{model_id,origin:"http://127.0.0.1:"+PERSONAL_MODEL_PORTS[k],runtime_context_tokens:8192,max_output_tokens:2048}]));
const transcript=[{role:"system",content:"retain"},{role:"user",content:"original requirement"},{role:"assistant",content:"previous draft"}];
const answer="fixture visible continuation",hash=s=>createHash("sha256").update(s).digest("hex");
const baseUsage={prompt_tokens:800,completion_tokens:20,total_tokens:820};
function support(b){
 const opts=b.ai_core_inference,keys=["temperature","top_p","min_p","top_k","seed","presence_penalty","frequency_penalty","repeat_penalty"];
 return {schema:opts.schema,gate_model:"mimo9b",model,purpose:opts.purpose,budget_mode:opts.budget_mode,input_tokens:800,context_tokens:8192,requested_max_tokens:b.max_tokens,effective_max_tokens:b.max_tokens,answer_reserve_tokens:opts.answer_reserve_tokens,requested_answer_reserve_tokens:opts.answer_reserve_tokens,profile_id:"personal/mimo9b/explicit-request/v1",sampling_requested:Object.fromEntries(keys.map(k=>[k,b[k]??null])),thinking_requested:b.chat_template_kwargs?.enable_thinking??null,settings_application_status:"UNCONFIRMED",settings_source:Object.fromEntries([...keys.map(k=>[k,Object.hasOwn(b,k)?"CALLER":"UNSPECIFIED"]),["enable_thinking",b.chat_template_kwargs?.enable_thinking!==undefined?"CALLER":"UNSPECIFIED"]]),reasoning_budget_tokens:b.reasoning_budget_tokens??null,reasoning_budget_status:b.reasoning_budget_tokens!==undefined?"UNCONFIRMED":"NOT_REQUESTED",difficulty_tier:null,cache_prompt_requested:false,weight_identity_status:"NOT_VERIFIED"};
}
function contReceipt(b,usage){
 const {envelope,expected}=bindingFromRequest(b.messages,b.ai_core_continuation);
 return {schema:envelope.schema,mode:envelope.mode,transcript_sha256:envelope.transcript_sha256,continuation_sha256:envelope.continuation_sha256,...expected,replacement_count:0,protected_turns_exact:true,cache_prompt_requested:false,physical_resume_verified:false,semantic_verified:false,formal_acceptance_claimed:false,context_tokens:8192,input_tokens_before_projection:800,input_tokens:800,input_tokens_reduced:0,requested_max_tokens:b.max_tokens,effective_max_tokens:b.max_tokens,full_request_fits:true,dispatch_status:"GENERATION_RESPONSE_OBSERVED",output_status:"VISIBLE_STOP",gate_single_dispatch_observed:true,provider_prompt_tokens_alignment:!Number.isSafeInteger(usage?.prompt_tokens)||usage.prompt_tokens<0?"UNKNOWN":usage.prompt_tokens===800?"MATCH":"MISMATCH",visible_output_sha256:hash(answer)};
}
async function fixture(t,{usage=baseUsage,timings,status=200}={}){
 let posts=0;const errors=[],budget=[];
 const server=http.createServer(async(req,res)=>{try{
  if(req.method==="GET"){res.writeHead(200,{"content-type":"application/json"});res.end(JSON.stringify({object:"list",data:[{object:"model",id:model}]}));return;}
  assert.equal(req.url,"/v1/chat/completions");posts++;let raw="";for await(const c of req)raw+=c;const b=JSON.parse(raw);assert.equal(b.stream,false);assert.equal(b.cache_prompt,false);assert.equal(b.ai_core_inference.purpose,"model_local_continuation");assert.deepEqual(b.messages,transcript);
  const h={"content-type":"application/json"};
  if(status===200){h["X-AI-Core-Local-Token-Budget"]=JSON.stringify({context_tokens:8192,effective_max_tokens:b.max_tokens});h["X-AI-Core-Inference-Support"]=JSON.stringify(support(b));h["X-AI-Core-Inference-Continuation"]=JSON.stringify(contReceipt(b,usage));}
  res.writeHead(status,h);res.end(JSON.stringify(status===502?{error:{code:"MODEL_LOCAL_CONTINUATION_CACHE_OFF_CONTRADICTION"}}:{model,choices:[{finish_reason:"stop",message:{content:answer}}],...(usage===null?{}:{usage}),...(timings===undefined?{}:{timings})}));
 }catch(e){errors.push(String(e));res.destroy();}});
 server.listen(0,"127.0.0.1");await once(server,"listening");t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));assert.deepEqual(errors,[]);});
 const ai=createAiCoreAdapter({baseUrl:"http://127.0.0.1:18187",apiKey:"fixture",dispatchMode:"model_gates",commandModelGates:gates,personalDevelopment:true,runtimeContextTokens:8192,dispatcher:{},coreInferenceSupport:{mimo9b:{answer_reserve_tokens:128}},fetchImpl:(u,o)=>{const url=new URL(u);assert.equal(url.origin,gates.mimo9b.origin);return fetch("http://127.0.0.1:"+server.address().port+url.pathname,{...o,dispatcher:undefined});}});
 const invoke=()=>ai.callCoreContinuation({messages:transcript,continuationUser:"continue",maxTokens:512,deadlineAt:Date.now()+5000,dispatchBudget:e=>budget.push(e)});
 return {invoke,posts:()=>posts,budget};
}
test("actual owner continuation refuses any explicit positive provider cache-off contradiction before usage/result",async t=>{
 const cases=[["usage",{usage:{...baseUsage,prompt_tokens_details:{cached_tokens:1}}}],["timing",{timings:{cache_n:8}}],["conflicting",{usage:{...baseUsage,prompt_tokens_details:{cached_tokens:0}},timings:{cache_n:8}}],["malformed tuple with positive explicit raw count",{usage:{...baseUsage,total_tokens:100,prompt_tokens_details:{cached_tokens:2000}}}],["positive boundary",{timings:{cache_n:86400000}}]];
 for(const [name,v] of cases)await t.test(name,async t=>{
  const f=await fixture(t,v);await assert.rejects(f.invoke(),e=>{assert.equal(e.code,"AI_CORE_CONTINUATION_CACHE_OFF_CONTRADICTION");assert.equal(e.outcome_unknown,true);assert.equal(e.meta.dispatch_mode,"model_gates");assert.equal(e.meta.dispatch_started,true);assert.equal(e.meta.retryable,false);assert.equal(e.meta.upstream_terminal_failure,undefined);assert.equal(e.meta.upstream_generation_recovery,undefined);assert.equal(e.meta.upstream_reported_code,undefined);assert.doesNotMatch(JSON.stringify(e),/fixture visible continuation/);return true;});assert.equal(f.posts(),1);assert.deepEqual(f.budget,[{kind:"MODEL_REQUEST"}]);
 });
});
test("missing, zero, malformed or nonnative cache counters remain non-proof, visible continuation compatible",async t=>{
 const cases=[["absent usage",{usage:null}],["absent counters",{}],["zero",{usage:{...baseUsage,prompt_tokens_details:{cached_tokens:0}},timings:{cache_n:0}}],["malformed strings",{usage:{...baseUsage,prompt_tokens_details:{cached_tokens:"9"}},timings:{cache_n:"9"}}],["boolean and float",{usage:{...baseUsage,prompt_tokens_details:{cached_tokens:true}},timings:{cache_n:0.5}}],["over bound",{timings:{cache_n:86400001}}],["only miss/prompt work",{timings:{prompt_n:800}}]];
 for(const [name,v] of cases)await t.test(name,async t=>{const f=await fixture(t,v),out=await f.invoke();assert.equal(out.content,answer);assert.equal(out.telemetry.ai_core_inference_continuation.physical_resume_verified,false);assert.equal(out.telemetry.ai_core_inference_continuation.formal_acceptance_claimed,false);assert.equal(f.posts(),1);assert.deepEqual(f.budget,[{kind:"MODEL_REQUEST"},{kind:"MODEL_USAGE",total_tokens:v.usage===null?null:820}]);});
});
test("actual sanitized Core 502 continuation contradiction remains UNKNOWN/no retry/no release claim",async t=>{
 const f=await fixture(t,{status:502});await assert.rejects(f.invoke(),e=>{assert.equal(e.code,"CHAT_GATE_HTTP");assert.equal(e.meta.status,502);assert.equal(e.meta.upstream_reported_code,"MODEL_LOCAL_CONTINUATION_CACHE_OFF_CONTRADICTION");assert.equal(e.outcome_unknown,true);assert.equal(e.meta.dispatch_mode,"model_gates");assert.equal(e.meta.dispatch_started,true);assert.equal(e.meta.retryable,false);assert.equal(e.meta.upstream_terminal_failure,undefined);assert.equal(e.meta.upstream_generation_recovery,undefined);return true;});assert.equal(f.posts(),1);assert.deepEqual(f.budget,[{kind:"MODEL_REQUEST"}]);
});
