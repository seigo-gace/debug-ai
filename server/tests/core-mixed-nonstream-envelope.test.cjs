"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),http=require("node:http"),{once}=require("node:events");
const {createAiCoreAdapter}=require("../adapters/ai-core.js");
const {PERSONAL_MODEL_IDS,PERSONAL_MODEL_PORTS}=require("../roles.js");
const gates=Object.fromEntries(Object.entries(PERSONAL_MODEL_IDS).map(([k,model_id])=>[k,{model_id,origin:"http://127.0.0.1:"+PERSONAL_MODEL_PORTS[k],runtime_context_tokens:8192,max_output_tokens:2048}]));
const answer=JSON.stringify({relevant_files:[],call_path:[],excluded_files:[],unknowns:[],contract_mismatch:null});
function receipt(b,k){
 const model=PERSONAL_MODEL_IDS[k],opts=b.ai_core_inference,keys=["temperature","top_p","min_p","top_k","seed","presence_penalty","frequency_penalty","repeat_penalty"];
 return {schema:opts.schema,gate_model:k,model,purpose:opts.purpose,budget_mode:opts.budget_mode,input_tokens:800,context_tokens:8192,requested_max_tokens:b.max_tokens,effective_max_tokens:b.max_tokens,answer_reserve_tokens:opts.answer_reserve_tokens,requested_answer_reserve_tokens:opts.answer_reserve_tokens,profile_id:"personal/"+k+"/explicit-request/v1",sampling_requested:Object.fromEntries(keys.map(k=>[k,b[k]??null])),thinking_requested:opts.budget_mode==="auto"?true:b.chat_template_kwargs?.enable_thinking??null,settings_application_status:"UNCONFIRMED",settings_source:Object.fromEntries([...keys.map(k=>[k,Object.hasOwn(b,k)?"CALLER":"UNSPECIFIED"]),["enable_thinking",opts.budget_mode==="auto"?"AUTO_PLAN":b.chat_template_kwargs?.enable_thinking!==undefined?"CALLER":"UNSPECIFIED"]]),reasoning_budget_tokens:opts.budget_mode==="auto"?128:b.reasoning_budget_tokens??null,reasoning_budget_status:opts.budget_mode==="auto"||b.reasoning_budget_tokens!==undefined?"UNCONFIRMED":"NOT_REQUESTED",difficulty_tier:opts.budget_mode==="auto"?"moderate":null,cache_prompt_requested:b.cache_prompt??(opts.budget_mode==="auto"?true:null),weight_identity_status:"NOT_VERIFIED"};
}
async function fixture(t,{mode,addError=false,reportedError=null,support=true,status=200,onlyError=false}){
 const k=mode==="role"?"mimo9b":mode==="command"?"deepseek4b":"qwen38",model=PERSONAL_MODEL_IDS[k];
 const errors=[],budget=[];let posts=0;
 const server=http.createServer(async(req,res)=>{try{
  if(req.method==="GET"){res.writeHead(200,{"content-type":"application/json"});res.end(JSON.stringify({object:"list",data:[{object:"model",id:model}]}));return;}
  assert.equal(req.url,"/v1/chat/completions");posts++;let raw="";for await(const c of req)raw+=c;const b=JSON.parse(raw);assert.equal(b.stream,false);assert.equal(b.model,model);
  const h={"content-type":"application/json","X-AI-Core-Local-Token-Budget":JSON.stringify({context_tokens:8192,effective_max_tokens:b.max_tokens})};
  if(support){
   assert.ok(b.ai_core_inference);if(status===200){h["X-AI-Core-Inference-Support"]=JSON.stringify(receipt(b,k));
   if(k==="mimo9b")h["X-AI-Core-Inference-Audit"]=JSON.stringify({schema:"ai-core.mimo-reasoning-support-audit/v1",audit_status:"NO_CANDIDATE_ISSUES_NOT_VERIFIED",semantic_verified:false,independent_review_performed:false,model_self_correction_verified:false,formal_acceptance_claimed:false,cove_dispatch_status:"NOT_EXECUTED"});}
  }else assert.equal(b.ai_core_inference,undefined);
  const envelope={...(onlyError?{}:{model,choices:[{finish_reason:"stop",message:{content:answer}}],usage:{prompt_tokens:800,completion_tokens:20,total_tokens:820}}),...(addError?{error:reportedError}:{})};
  res.writeHead(status,h);res.end(JSON.stringify(envelope));
 }catch(e){errors.push(String(e));res.destroy();}});
 server.listen(0,"127.0.0.1");await once(server,"listening");t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));assert.deepEqual(errors,[]);});
 const ai=createAiCoreAdapter({baseUrl:"http://127.0.0.1:18187",apiKey:"fixture",dispatchMode:"model_gates",commandModelGates:gates,personalDevelopment:true,runtimeContextTokens:8192,dispatcher:{},coreInferenceSupport:support?{[k]:{answer_reserve_tokens:128}}:{},fetchImpl:(u,o)=>{const url=new URL(u);assert.equal(url.origin,gates[k].origin);return fetch("http://127.0.0.1:"+server.address().port+url.pathname,{...o,dispatcher:undefined});}});
 const common={system:"inspect",user:"inspect src/x.js",maxTokens:512,deadlineAt:Date.now()+5000,dispatchBudget:e=>budget.push(e)};
 const invoke=()=>mode==="chat"?ai.callChatModel({model:k,messages:[{role:"user",content:"inspect"}],maxTokens:512,deadlineAt:Date.now()+5000}):mode==="role"?ai.callRoleModel("code_scout",k,common):ai.callCommandModel(k,{...common,dataClass:"LOCAL_ONLY"});
 return {invoke,posts:()=>posts,budget};
}
test("nonstream personal HTTP200 error+valid choices cannot return a result or settle usage",async t=>{
 for(const support of [true,false])for(const mode of ["role","command","chat"])for(const [kind,value] of [["provider error",{code:"UPSTREAM_UNAVAILABLE",message:"private fixture error message"}],["empty",{}],["false",false]])await t.test(mode+" "+kind+" support="+support,async t=>{
  const f=await fixture(t,{mode,addError:true,reportedError:value,support});await assert.rejects(f.invoke(),e=>{assert.equal(e.code,mode==="chat"?"CHAT_GATE_RESPONSE_INVALID":"COMMAND_GATE_RESPONSE_INVALID");assert.equal(e.outcome_unknown,true);assert.equal(e.meta.dispatch_mode,"model_gates");assert.equal(e.meta.dispatch_started,true);assert.equal(e.meta.retryable,false);assert.equal(e.meta.upstream_terminal_failure,undefined);assert.equal(e.meta.upstream_generation_recovery,undefined);assert.doesNotMatch(JSON.stringify(e),/private fixture error message|relevant_files/);return true;});assert.equal(f.posts(),1);if(mode!=="chat")assert.deepEqual(f.budget,[{kind:"MODEL_REQUEST"}]);
 });
});
test("clean admitted native JSON remains success single dispatch, actual observed usage",async t=>{
 for(const addError of [false,true])for(const support of [true,false])for(const mode of ["role","command","chat"])await t.test(mode+" support="+support+" error:null="+addError,async t=>{const f=await fixture(t,{mode,support,addError,reportedError:null});const out=await f.invoke();assert.equal(out.content,answer);assert.equal(out.telemetry.total_tokens,820);assert.equal(f.posts(),1);if(mode!=="chat")assert.deepEqual(f.budget,[{kind:"MODEL_REQUEST"},{kind:"MODEL_USAGE",total_tokens:820}]);});
});

test("sanitized Core completion-contract HTTP502 is unknown without claiming released lease, never replayed",async t=>{
 for(const mode of ["role","command","chat"])await t.test(mode,async t=>{
  const f=await fixture(t,{mode,status:502,onlyError:true,addError:true,reportedError:{code:"UPSTREAM_COMPLETION_CONTRACT_INVALID"}});
  await assert.rejects(f.invoke(),e=>{assert.equal(e.code,mode==="chat"?"CHAT_GATE_HTTP":"COMMAND_GATE_INFERENCE_HTTP");assert.equal(e.outcome_unknown,true);assert.equal(e.meta.upstream_reported_code,"UPSTREAM_COMPLETION_CONTRACT_INVALID");assert.equal(e.meta.dispatch_mode,"model_gates");assert.equal(e.meta.dispatch_started,true);assert.equal(e.meta.retryable,false);assert.equal(e.meta.upstream_terminal_failure,undefined);assert.equal(e.meta.upstream_generation_recovery,undefined);return true;});assert.equal(f.posts(),1);if(mode!=="chat")assert.deepEqual(f.budget,[{kind:"MODEL_REQUEST"}]);
 });
});
