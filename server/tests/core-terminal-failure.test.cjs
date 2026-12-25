"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),http=require("node:http"),{once}=require("node:events");
const {createAiCoreAdapter}=require("../adapters/ai-core.js");
const {PERSONAL_MODEL_IDS,PERSONAL_MODEL_PORTS}=require("../roles.js");
const model=PERSONAL_MODEL_IDS.mimo9b;
const gates=Object.fromEntries(Object.entries(PERSONAL_MODEL_IDS).map(([k,model_id])=>[k,{model_id,origin:"http://127.0.0.1:"+PERSONAL_MODEL_PORTS[k],runtime_context_tokens:8192,max_output_tokens:2048}]));
const expected=()=>({schema:"debugai.ai-core-generation-terminal-failure/v1",server_reported:true,generation_outcome:"FAILED",gate_lease_status:"RELEASED"});
const payload=code=>({error:{code},generation_outcome:"FAILED",gate_lease_status:"RELEASED"});
const frame=v=>"event: error\ndata: "+(typeof v==="string"?v:JSON.stringify(v))+"\n\n";
const answer=JSON.stringify({relevant_files:[],call_path:[],excluded_files:[],unknowns:[],contract_mismatch:null});
const chunk=(content,finish_reason=null)=>"data: "+JSON.stringify({model,choices:[{index:0,delta:{content},finish_reason}]})+"\n\n";
const normal=chunk(answer,"stop")+"data: [DONE]\n\n";
function receipt(b){
 const opts=b.ai_core_inference,keys=["temperature","top_p","min_p","top_k","seed","presence_penalty","frequency_penalty","repeat_penalty"];
 return {schema:opts.schema,gate_model:"mimo9b",model,purpose:opts.purpose,budget_mode:opts.budget_mode,input_tokens:800,context_tokens:8192,requested_max_tokens:b.max_tokens,effective_max_tokens:b.max_tokens,answer_reserve_tokens:opts.answer_reserve_tokens,requested_answer_reserve_tokens:opts.answer_reserve_tokens,profile_id:"personal/mimo9b/explicit-request/v1",sampling_requested:Object.fromEntries(keys.map(k=>[k,b[k]??null])),thinking_requested:opts.budget_mode==="auto"?true:b.chat_template_kwargs?.enable_thinking??null,settings_application_status:"UNCONFIRMED",settings_source:Object.fromEntries([...keys.map(k=>[k,Object.hasOwn(b,k)?"CALLER":"UNSPECIFIED"]),["enable_thinking",opts.budget_mode==="auto"?"AUTO_PLAN":b.chat_template_kwargs?.enable_thinking!==undefined?"CALLER":"UNSPECIFIED"]]),reasoning_budget_tokens:opts.budget_mode==="auto"?128:b.reasoning_budget_tokens??null,reasoning_budget_status:opts.budget_mode==="auto"||b.reasoning_budget_tokens!==undefined?"UNCONFIRMED":"NOT_REQUESTED",difficulty_tier:opts.budget_mode==="auto"?"moderate":null,cache_prompt_requested:b.cache_prompt??(opts.budget_mode==="auto"?true:null),weight_identity_status:"NOT_VERIFIED"};
}
async function fixture(t,{wire,support=true,header="valid",truncate=false}){
 let posts=0;const errors=[],budget=[];
 const server=http.createServer(async(req,res)=>{try{
  if(req.method==="GET"){res.writeHead(200,{"content-type":"application/json"});res.end(JSON.stringify({object:"list",data:[{object:"model",id:model}]}));return;}
  assert.equal(req.url,"/v1/chat/completions");posts++;let raw="";for await(const c of req)raw+=c;const b=JSON.parse(raw);assert.equal(b.stream,true);
  const h={"content-type":"text/event-stream","X-AI-Core-Local-Token-Budget":JSON.stringify({context_tokens:8192,effective_max_tokens:b.max_tokens})};
  if(b.ai_core_inference&&header!=="missing"){
   h["X-AI-Core-Inference-Support"]=JSON.stringify({...receipt(b),...(header==="forged"?{model:"other"}:{})});
   h["X-AI-Core-Inference-Audit"]=JSON.stringify({schema:"ai-core.mimo-reasoning-support-audit/v1",audit_status:"NOT_EVALUATED_STREAM",semantic_verified:false,independent_review_performed:false,model_self_correction_verified:false,formal_acceptance_claimed:false,cove_dispatch_status:"NOT_EXECUTED"});
  }
  if(truncate)h["content-length"]=Buffer.byteLength(wire)+100;
  res.writeHead(200,h);const cut=Math.floor(wire.length/2);res.write(wire.slice(0,cut));res.write(wire.slice(cut));
  if(truncate)setTimeout(()=>res.socket?.destroy(),20);else res.end();
 }catch(e){errors.push(String(e));res.destroy();}});
 server.listen(0,"127.0.0.1");await once(server,"listening");t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));assert.deepEqual(errors,[]);});
 const ai=createAiCoreAdapter({baseUrl:"http://127.0.0.1:18187",apiKey:"fixture",dispatchMode:"model_gates",commandModelGates:gates,personalDevelopment:true,mimoRoleStreaming:true,runtimeContextTokens:8192,dispatcher:{},coreInferenceSupport:support?{mimo9b:{answer_reserve_tokens:128}}:{},fetchImpl:(u,o)=>{const url=new URL(u);assert.equal(url.origin,gates.mimo9b.origin);return fetch("http://127.0.0.1:"+server.address().port+url.pathname,{...o,dispatcher:undefined});}});
 const invoke=mode=>mode==="chat"?ai.callChatModel({model:"mimo9b",messages:[{role:"user",content:"inspect"}],maxTokens:512,deadlineAt:Date.now()+5000,onDelta:()=>{}}):ai.callRoleModel("code_scout","mimo9b",{system:"inspect",user:"inspect src/x.js",maxTokens:512,deadlineAt:Date.now()+5000,dispatchBudget:e=>budget.push(e)});
 return {invoke,posts:()=>posts,budget};
}
test("admitted complete terminal failure is not an unknown generation and never retried",async t=>{
 for(const mode of ["role","chat"])for(const code of ["UPSTREAM_STREAM_PROVIDER_ERROR","UPSTREAM_STREAM_EVENT_INVALID"])await t.test(mode+" "+code,async t=>{
  const f=await fixture(t,{wire:chunk("partial")+frame(payload(code))});
  await assert.rejects(f.invoke(mode),e=>{assert.equal(e.code,mode==="role"?"COMMAND_GATE_STREAM_INVALID":"CHAT_STREAM_UPSTREAM_FAILED");assert.notEqual(e.outcome_unknown,true);assert.equal(e.meta.outcome_unknown,undefined);assert.deepEqual(e.meta.upstream_terminal_failure,expected());assert.ok(Object.isFrozen(e.meta.upstream_terminal_failure));assert.equal(e.meta.upstream_reported_code,code);assert.equal(e.meta.dispatch_mode,"model_gates");assert.equal(e.meta.dispatch_started,true);assert.equal(e.meta.retryable,false);return true;});
  assert.equal(f.posts(),1);if(mode==="role")assert.deepEqual(f.budget,[{kind:"MODEL_REQUEST"}]);
 });
});
test("untrusted, malformed, trailing or transport-incomplete terminal events remain UNKNOWN",async t=>{
 const code="UPSTREAM_STREAM_PROVIDER_ERROR",p=payload(code),event=frame(p);
 const cases=[["no support",{wire:event,support:false}],["missing receipt",{wire:event,header:"missing"}],["forged receipt",{wire:event,header:"forged"}],["extra field",{wire:frame({...p,slot_cleared:true})}],["extra error field",{wire:frame({...p,error:{code,message:"private"}})}],["wrong code",{wire:frame(payload("UPSTREAM_UNAVAILABLE"))}],["duplicate",{wire:frame(JSON.stringify(p).replace('"generation_outcome":"FAILED"','"generation_outcome":"UNKNOWN","generation_outcome":"FAILED"'))}],["after terminal",{wire:event+normal}],["trailing partial",{wire:event+"data: " }],["after done",{wire:normal+event}],["not framed",{wire:event.slice(0,-1)}],["truncated transport",{wire:event,truncate:true}]];
 for(const mode of ["role","chat"])for(const [name,variant] of cases)await t.test(mode+" "+name,async t=>{
  const f=await fixture(t,variant);await assert.rejects(f.invoke(mode),e=>{assert.equal(e.outcome_unknown,true);assert.equal(e.meta?.retryable,false);assert.equal(e.meta?.upstream_terminal_failure,undefined);return true;});assert.equal(f.posts(),1);
 });
});
test("normal native SSE stays successful and single dispatch",async t=>{
 for(const mode of ["role","chat"])await t.test(mode,async t=>{const f=await fixture(t,{wire:normal});const out=await f.invoke(mode);assert.equal(out.content,answer);assert.equal(f.posts(),1);});
});
