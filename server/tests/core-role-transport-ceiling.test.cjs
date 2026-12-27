"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),http=require("node:http"),{once}=require("node:events");
const {createAiCoreAdapter}=require("../adapters/ai-core.js");
const {PERSONAL_MODEL_IDS,PERSONAL_MODEL_PORTS}=require("../roles.js");
const {WORK_ITEM_ENVELOPE}=require("../control/invocation-compiler.js");
const gates=Object.fromEntries(Object.entries(PERSONAL_MODEL_IDS).map(([k,model_id])=>[k,{model_id,origin:"http://127.0.0.1:"+PERSONAL_MODEL_PORTS[k],runtime_context_tokens:8192,max_output_tokens:2048}]));
function receipt(b,k){
 const model=PERSONAL_MODEL_IDS[k],opts=b.ai_core_inference,keys=["temperature","top_p","min_p","top_k","seed","presence_penalty","frequency_penalty","repeat_penalty"];
 return {schema:opts.schema,gate_model:k,model,purpose:opts.purpose,budget_mode:opts.budget_mode,input_tokens:800,context_tokens:8192,requested_max_tokens:b.max_tokens,effective_max_tokens:b.max_tokens,answer_reserve_tokens:opts.answer_reserve_tokens,requested_answer_reserve_tokens:opts.answer_reserve_tokens,profile_id:"personal/"+k+"/explicit-request/v1",sampling_requested:Object.fromEntries(keys.map(k=>[k,b[k]??null])),thinking_requested:opts.budget_mode==="auto"?true:b.chat_template_kwargs?.enable_thinking??null,settings_application_status:"UNCONFIRMED",settings_source:Object.fromEntries([...keys.map(k=>[k,Object.hasOwn(b,k)?"CALLER":"UNSPECIFIED"]),["enable_thinking",opts.budget_mode==="auto"?"AUTO_PLAN":b.chat_template_kwargs?.enable_thinking!==undefined?"CALLER":"UNSPECIFIED"]]),reasoning_budget_tokens:opts.budget_mode==="auto"?128:b.reasoning_budget_tokens??null,reasoning_budget_status:opts.budget_mode==="auto"||b.reasoning_budget_tokens!==undefined?"UNCONFIRMED":"NOT_REQUESTED",difficulty_tier:opts.budget_mode==="auto"?"moderate":null,cache_prompt_requested:b.cache_prompt??(opts.budget_mode==="auto"?true:null),weight_identity_status:"NOT_VERIFIED"};
}

async function fixture(t,{k,role,requested=262144,support=true,reasoningBudgetTokens,alter=x=>x}={}){
 const model=PERSONAL_MODEL_IDS[k],errors=[],requests=[],events=[];
 const server=http.createServer(async(req,res)=>{try{
  requests.push({method:req.method,url:req.url});
  if(req.method==="GET"){assert.equal(req.url,"/v1/models");res.writeHead(200,{"content-type":"application/json"});res.end(JSON.stringify({object:"list",data:[{object:"model",id:model}]}));return;}
  assert.equal(req.url,"/v1/chat/completions");let raw="";for await(const c of req)raw+=c;const b=JSON.parse(raw);requests.at(-1).body=b;assert.equal(b.model,model);
  const h={"content-type":"application/json","X-AI-Core-Local-Token-Budget":JSON.stringify({context_tokens:8192,effective_max_tokens:b.max_tokens})};
  if(support){assert.ok(b.ai_core_inference);h["X-AI-Core-Inference-Support"]=JSON.stringify(alter(receipt(b,k)));
   if(k==="mimo9b")h["X-AI-Core-Inference-Audit"]=JSON.stringify({schema:"ai-core.mimo-reasoning-support-audit/v1",audit_status:"NO_CANDIDATE_ISSUES_NOT_VERIFIED",semantic_verified:false,independent_review_performed:false,model_self_correction_verified:false,formal_acceptance_claimed:false,cove_dispatch_status:"NOT_EXECUTED"});
  }else assert.equal(b.ai_core_inference,undefined);
  res.writeHead(200,h);res.end(JSON.stringify({model,choices:[{finish_reason:"stop",message:{content:JSON.stringify({status:"BLOCKED",reason:"bounded fixture"})}}],usage:{prompt_tokens:800,completion_tokens:20,total_tokens:820}}));
 }catch(e){errors.push(String(e));res.destroy();}});
 server.listen(0,"127.0.0.1");await once(server,"listening");t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));assert.deepEqual(errors,[]);});
 const ai=createAiCoreAdapter({baseUrl:"http://127.0.0.1:18187",apiKey:"fixture",dispatchMode:"model_gates",commandModelGates:gates,personalDevelopment:true,runtimeContextTokens:8192,dispatcher:{},dasdNativeAdvisory:true,coreInferenceSupport:support?{[k]:{answer_reserve_tokens:k==="dasd4b"?768:128}}:{},fetchImpl:(u,o)=>{const url=new URL(u);assert.equal(url.origin,gates[k].origin);return fetch("http://127.0.0.1:"+server.address().port+url.pathname,{...o,dispatcher:undefined});}});
 const args={system:"inspect",user:"inspect src/x.js",maxTokens:requested,deadlineAt:Date.now()+5000,dispatchBudget:e=>events.push(e),outputEnvelope:WORK_ITEM_ENVELOPE,...(reasoningBudgetTokens===undefined?{}:{reasoningBudgetTokens})};
 return {ai,args,invoke:()=>ai.callRoleModel(role,k,args),requests,events};
}
test("actual owner-qualified personal role HTTP binds legacy large role ceiling only to physical Gate maximum",async t=>{
 for(const [k,role] of [["qwen38","local_reviewer"],["qwen38","researcher"],["deepseek4b","diagnoser"],["mimo9b","code_scout"]])await t.test(k+"/"+role,async t=>{
  const f=await fixture(t,{k,role});const out=await f.invoke();
  assert.deepEqual(f.requests.map(x=>x.method),["GET","POST"]);
  const b=f.requests[1].body;assert.equal(b.max_tokens,2048);assert.equal(b.ai_core_inference.purpose,role);assert.equal(b.temperature,undefined);assert.equal(b.reasoning_budget_tokens,undefined);
  assert.equal(out.control_plane.requested_max_tokens,262144);assert.equal(out.control_plane.transport_max_tokens,2048);assert.equal(out.control_plane.max_tokens,2048);assert.equal(out.local_context_budget.effective_max_tokens,2048);assert.equal(out.telemetry.ai_core_inference_support.requested_max_tokens,2048);assert.equal(out.telemetry.ai_core_inference_support.settings_application_status,"UNCONFIRMED");
  assert.deepEqual(f.events,[{kind:"MODEL_REQUEST"},{kind:"MODEL_USAGE",total_tokens:820}]);
 });
});
test("physical cap does not change explicit lower request or thinking reserve and cannot launder invalid options",async t=>{
 const f=await fixture(t,{k:"qwen38",role:"researcher",requested:512,reasoningBudgetTokens:128});const out=await f.invoke();
 assert.equal(f.requests[1].body.max_tokens,512);assert.equal(f.requests[1].body.reasoning_budget_tokens,128);assert.equal(f.requests[1].body.ai_core_inference.answer_reserve_tokens,128);assert.equal(out.control_plane.requested_max_tokens,512);assert.equal(out.control_plane.transport_max_tokens,512);assert.equal(out.telemetry.ai_core_inference_support.reasoning_budget_tokens,128);
 for(const requested of [Infinity,1.5,0,-1]){const bad=await fixture(t,{k:"qwen38",role:"researcher",requested});await assert.rejects(bad.invoke(),{code:"COMMAND_GATE_BUDGET_INVALID"});assert.equal(bad.requests.length,0);assert.equal(bad.events.length,0);}
 const bad=await fixture(t,{k:"qwen38",role:"researcher",reasoningBudgetTokens:2000});await assert.rejects(bad.invoke(),{code:"COMMAND_REASONING_BUDGET_INVALID"});assert.equal(bad.requests.length,0);assert.equal(bad.events.length,0);
});
test("legacy step ceiling and strict command/DASD roles remain untouched; owner receipt mismatch cannot settle",async t=>{
 const old=await fixture(t,{k:"mimo9b",role:"code_scout",support:false,requested:2048});await old.invoke();assert.equal(old.requests[1].body.max_tokens,1280);
 const strict=await fixture(t,{k:"deepseek4b",role:"diagnoser"});await assert.rejects(strict.ai.callCommandModel("deepseek4b",{...strict.args,dataClass:"LOCAL_ONLY"}),{code:"COMMAND_GATE_BUDGET_INVALID"});assert.equal(strict.requests.length,0);
 const dasd=await fixture(t,{k:"dasd4b",role:"diagnoser"});await assert.rejects(dasd.invoke(),{code:"ROLE_MODEL_NOT_ADMITTED"});assert.equal(dasd.requests.length,0);
 const bad=await fixture(t,{k:"qwen38",role:"researcher",alter:x=>({...x,requested_max_tokens:262144})});await assert.rejects(bad.invoke(),{code:"AI_CORE_INFERENCE_SUPPORT_RECEIPT_INVALID"});assert.equal(bad.requests.filter(r=>r.method==="POST").length,1);assert.deepEqual(bad.events,[{kind:"MODEL_REQUEST"}]);
});
