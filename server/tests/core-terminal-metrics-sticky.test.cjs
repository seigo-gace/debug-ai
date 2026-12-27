"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),http=require("node:http"),{once}=require("node:events");
const {createAiCoreAdapter}=require("../adapters/ai-core.js");
const {PERSONAL_MODEL_IDS,PERSONAL_MODEL_PORTS}=require("../roles.js");
const model=PERSONAL_MODEL_IDS.mimo9b;
const gates=Object.fromEntries(Object.entries(PERSONAL_MODEL_IDS).map(([k,model_id])=>[k,{model_id,origin:"http://127.0.0.1:"+PERSONAL_MODEL_PORTS[k],runtime_context_tokens:8192,max_output_tokens:2048}]));
const answer=JSON.stringify({relevant_files:[],call_path:[],excluded_files:[],unknowns:[],contract_mismatch:null});
const chunk=(content,finish_reason=null,meta={})=>"data: "+JSON.stringify({model,choices:[{index:0,delta:{content},finish_reason}],...meta})+"\n\n";
const terminal=meta=>"data: "+JSON.stringify({model,choices:[],...meta})+"\n\n";
const done="data: [DONE]\n\n";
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
test("terminal metric disagreements stay unknown over actual personal Role and Chat HTTP; valid separate fields survive",async t=>{
 const initial={usage:{prompt_tokens:800,completion_tokens:20,total_tokens:820,thinking_tokens:8,claimed_applied:true,prompt_tokens_details:{cached_tokens:500}},timings:{prompt_ms:10,predicted_ms:40,cache_n:500,prompt_n:300}};
 const different={usage:{prompt_tokens:800,completion_tokens:25,total_tokens:825,thinking_tokens:10,claimed_applied:false,prompt_tokens_details:{cached_tokens:600}},timings:{prompt_ms:11,cache_n:600}};
 const wire=chunk(answer,"stop",initial)+terminal(different)+terminal(initial)+done;
 for(const mode of ["role","chat"])await t.test(mode,async t=>{
  const f=await fixture(t,{wire});const out=await f.invoke(mode);assert.equal(out.content,answer);assert.equal(f.posts(),1);
  const m=out.telemetry;assert.equal(m.prompt_tokens,800);assert.equal(m.completion_tokens,null);assert.equal(m.total_tokens,null);
  assert.equal(m.prompt_eval_ms,null);assert.equal(m.cache_hit_tokens,null);assert.equal(m.decode_ms,40);assert.equal(m.cache_miss_tokens,null);
  if(mode==="role"){assert.equal(m.thinking_tokens,null);assert.equal(m.claimed_applied,null);assert.deepEqual(f.budget,[{kind:"MODEL_REQUEST"},{kind:"MODEL_USAGE",total_tokens:null}]);}
 });
});
test("partial preterminal cumulative ignored, equal/split terminal fields retained, no false contradiction",async t=>{
 const usage={prompt_tokens:800,completion_tokens:20,total_tokens:820,thinking_tokens:8,claimed_applied:true,prompt_tokens_details:{cached_tokens:500}},timings={prompt_eval_ms:10,predicted_ms:40,cache_n:500,prompt_n:300};
 const wire=chunk(answer,null,{usage:{prompt_tokens:100,completion_tokens:1,total_tokens:101},timings:{prompt_ms:1,cache_n:100}})+chunk("","stop",{usage})+terminal({timings})+terminal({usage})+done;
 for(const mode of ["role","chat"])await t.test(mode,async t=>{
  const f=await fixture(t,{wire});const out=await f.invoke(mode);assert.equal(out.content,answer);assert.equal(f.posts(),1);
  const m=out.telemetry;assert.equal(m.prompt_tokens,800);assert.equal(m.completion_tokens,20);assert.equal(m.total_tokens,820);assert.equal(m.prompt_eval_ms,10);assert.equal(m.decode_ms,40);assert.equal(m.cache_hit_tokens,500);assert.equal(m.cache_miss_tokens,300);
  if(mode==="role"){assert.equal(m.thinking_tokens,8);assert.equal(m.claimed_applied,true);assert.deepEqual(f.budget,[{kind:"MODEL_REQUEST"},{kind:"MODEL_USAGE",total_tokens:820}]);}
 });
});
test("independent conflicting aliases and invalid explicit fields remain unknown, not healed by later repeats",async t=>{
 const wire=chunk(answer,"stop",{usage:{prompt_tokens:800,completion_tokens:20,total_tokens:820,prompt_tokens_details:{cached_tokens:500},claimed_applied:true},timings:{prompt_ms:10,predicted_ms:40,cache_n:500,prompt_n:300}})+terminal({usage:{prompt_tokens_details:{cached_tokens:null},claimed_applied:"false"},timings:{prompt_eval_ms:11,predicted_ms:-1,cache_hit_tokens:501}})+terminal({usage:{prompt_tokens:800,completion_tokens:20,total_tokens:820,prompt_tokens_details:{cached_tokens:500},claimed_applied:true},timings:{prompt_ms:10,predicted_ms:40,cache_n:500,prompt_n:300}})+done;
 for(const mode of ["role","chat"])await t.test(mode,async t=>{
  const f=await fixture(t,{wire});const out=await f.invoke(mode);assert.equal(out.content,answer);assert.equal(f.posts(),1);
  const m=out.telemetry;assert.equal(m.prompt_tokens,800);assert.equal(m.completion_tokens,20);assert.equal(m.total_tokens,820);assert.equal(m.prompt_eval_ms,null);assert.equal(m.decode_ms,null);assert.equal(m.cache_hit_tokens,null);assert.equal(m.cache_miss_tokens,null);
  if(mode==="role")assert.equal(m.claimed_applied,null);
 });
});

test("actual admitted native Role and Chat SSE preserve standardized thinking counts",async t=>{
 const totals={prompt_tokens:800,completion_tokens:20,total_tokens:820};
 const a={usage:{...totals,completion_tokens_details:{reasoning_tokens:8}}};
 const b={usage:{...totals,thinking_tokens:8}};
 const bad={usage:{...totals,thinking_tokens:8,completion_tokens_details:{reasoning_tokens:9}}};
 for(const mode of ["role","chat"])for(const [rows,wanted] of [[[a,b],8],[[a,bad,a],null]])await t.test(mode+" "+wanted,async t=>{
   const f=await fixture(t,{wire:chunk(answer,"stop",rows[0])+rows.slice(1).map(terminal).join("")+done});const result=await f.invoke(mode);
   assert.equal(result.content,answer);assert.equal(result.telemetry.thinking_tokens,wanted);assert.equal(result.telemetry.total_tokens,820);assert.equal(f.posts(),1);
 });
});
