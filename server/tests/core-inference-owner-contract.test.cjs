"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {createAiCoreAdapter}=require("../adapters/ai-core.js");
const {PERSONAL_MODEL_IDS,PERSONAL_MODEL_PORTS}=require("../roles.js");
const gates=Object.fromEntries(Object.entries(PERSONAL_MODEL_IDS).map(([k,model_id])=>[k,{model_id,origin:"http://127.0.0.1:"+PERSONAL_MODEL_PORTS[k],runtime_context_tokens:8192,max_output_tokens:2048}]));
function setup({alter=x=>x,alterCove=x=>x,config={mimo9b:{answer_reserve_tokens:256}},headers=true,workItem=false}={}){
 const bodies=[];
 const fetchImpl=async(url,o)=>{
  const k=Object.keys(gates).find(k=>url.startsWith(gates[k].origin)),model=gates[k].model_id;
  if(o.method==="GET")return Response.json({object:"list",data:[{object:"model",id:model}]});
  const b=JSON.parse(o.body);bodies.push(b);
  const opts=b.ai_core_inference,receipt=opts&&alter({schema:opts.schema,gate_model:k,model,purpose:opts.purpose,budget_mode:opts.budget_mode,input_tokens:800,context_tokens:8192,requested_max_tokens:b.max_tokens,effective_max_tokens:b.max_tokens,answer_reserve_tokens:opts.answer_reserve_tokens,requested_answer_reserve_tokens:opts.answer_reserve_tokens,profile_id:"personal/"+k+"/explicit-request/v1",sampling_requested:Object.fromEntries(["temperature","top_p","min_p","top_k","seed","presence_penalty","frequency_penalty","repeat_penalty"].map(k=>[k,b[k]??null])),thinking_requested:opts.budget_mode==="auto"?true:b.chat_template_kwargs?.enable_thinking??null,settings_application_status:"UNCONFIRMED",settings_source:Object.fromEntries([...["temperature","top_p","min_p","top_k","seed","presence_penalty","frequency_penalty","repeat_penalty"].map(k=>[k,Object.hasOwn(b,k)?"CALLER":"UNSPECIFIED"]),["enable_thinking",opts.budget_mode==="auto"?"AUTO_PLAN":b.chat_template_kwargs?.enable_thinking!==undefined?"CALLER":"UNSPECIFIED"]]),reasoning_budget_tokens:opts.budget_mode==="auto"?128:b.reasoning_budget_tokens??null,reasoning_budget_status:opts.budget_mode==="auto"||b.reasoning_budget_tokens!==undefined?"UNCONFIRMED":"NOT_REQUESTED",difficulty_tier:opts.budget_mode==="auto"?"moderate":null,cache_prompt_requested:b.cache_prompt??null,weight_identity_status:"NOT_VERIFIED"});
  const h=headers&&receipt?{"X-AI-Core-Inference-Support":JSON.stringify(receipt),"X-AI-Core-Inference-Audit":JSON.stringify({schema:"ai-core.mimo-reasoning-support-audit/v1",audit_status:"NO_CANDIDATE_ISSUES_NOT_VERIFIED",semantic_verified:false,independent_review_performed:false,model_self_correction_verified:false,formal_acceptance_claimed:false,cove_dispatch_status:"NOT_EXECUTED"}),"X-AI-Core-Local-Token-Budget":JSON.stringify({context_tokens:8192,effective_max_tokens:b.max_tokens})}:{};
  if(b.ai_core_cove&&headers){
   h["X-AI-Core-Inference-Cove"]=JSON.stringify(alterCove({schema:"ai-core.mimo-reasoning-support-cove-observation/v1",phase_schema:"gace.ai-core.independent-cove/v1",physical_context_isolation_status:"UNCONFIRMED",cache_prompt_requested:false,question_sha256:b.ai_core_cove.question_sha256,draft_sha256:b.ai_core_cove.draft_sha256,gate_single_dispatch_observed:true,independent_dispatch_verified:true,semantic_verified:false,formal_acceptance_claimed:false,model_self_correction_verified:false,analysis_status:"ANALYZED",comparison_status:"DISAGREEMENT_SIGNAL",model_reported_status:"PASS"}));
  }
  if(b.ai_core_reflection&&headers){
   const f=b.ai_core_reflection;
   h["X-AI-Core-Inference-Reflection"]=JSON.stringify({schema:"gace.ai-core.reflection-observation/v1",phase_schema:"gace.ai-core.reflection/v1",phase:f.phase,question_sha256:f.question_sha256,draft_sha256:f.draft_sha256,critique_sha256:f.critique_sha256??null,deterministic_issue_count:1,critique_issue_count:0,gate_single_dispatch_observed:true,cache_prompt_requested:false,physical_context_isolation_status:"UNCONFIRMED",semantic_verified:false,formal_acceptance_claimed:false,model_self_correction_verified:false,analysis_status:"ANALYZED",model_reported_verdict:f.phase==="self_check"?"CONTRADICTION_FOUND":null,candidate_issue_count:f.phase==="self_check"?1:0,...(f.phase==="revision"?{candidate_audit_status:"NO_CANDIDATE_ISSUES_NOT_VERIFIED"}:{})});
  }
  return Response.json({model,choices:[{finish_reason:"stop",message:{content:JSON.stringify(workItem?{status:"BLOCKED",reason:"bounded fixture"}:{relevant_files:[],call_path:[],excluded_files:[],unknowns:[],contract_mismatch:null})}}],usage:{prompt_tokens:800,completion_tokens:10,total_tokens:810}},{headers:h});
 };
 const ai=createAiCoreAdapter({baseUrl:"http://127.0.0.1:18187",apiKey:"test",dispatchMode:"model_gates",commandModelGates:gates,personalDevelopment:true,runtimeContextTokens:8192,dispatcher:{},fetchImpl,coreInferenceSupport:config});
 return {ai,bodies};
}
const roleArgs=()=>({system:"Inspect the requested source",user:"Inspect src/index.cjs",maxTokens:512,deadlineAt:Date.now()+10000});
test("Core owner opt-in sends one request and requires exact admission receipt without claiming actual thinking",async()=>{
 const {ai,bodies}=setup(),out=await ai.callRoleModel("code_scout","mimo9b",roleArgs());
 assert.equal(bodies.length,1);assert.deepEqual(bodies[0].ai_core_inference,{schema:"gace.ai-core.inference-support/v1",purpose:"code_scout",budget_mode:"auto",answer_reserve_tokens:256});
 assert.equal(bodies[0].reasoning_budget_tokens,undefined);assert.equal(out.telemetry.ai_core_inference_support.reasoning_budget_status,"UNCONFIRMED");
 assert.equal(out.telemetry.ai_core_inference_support.input_tokens,800);
 const old=setup({config:{}});await old.ai.callRoleModel("code_scout","mimo9b",roleArgs());
 assert.equal(old.bodies[0].ai_core_inference,undefined);assert.notEqual(ai.local_role_route_binding,old.ai.local_role_route_binding);
});
test("missing, altered, over-capacity, falsely-confirmed or explicit mismatched receipt fails without replay",async()=>{
 for(const variant of [{headers:false},{alter:x=>({...x,model:"other"})},{alter:x=>({...x,input_tokens:8192})},{alter:x=>({...x,reasoning_budget_status:"CONFIRMED"})},{alter:x=>({...x,cache_prompt_requested:false})}]){
  const {ai,bodies}=setup(variant);await assert.rejects(ai.callRoleModel("code_scout","mimo9b",roleArgs()),{code:"AI_CORE_INFERENCE_SUPPORT_RECEIPT_INVALID"});assert.equal(bodies.length,1);
 }
 const {ai,bodies}=setup({alter:x=>({...x,reasoning_budget_tokens:99})});
 await assert.rejects(ai.callRoleModel("code_scout","mimo9b",{...roleArgs(),reasoningBudgetTokens:128}),{code:"AI_CORE_INFERENCE_SUPPORT_RECEIPT_INVALID"});assert.equal(bodies.length,1);
});
test("explicit opt-in config is role-independent, caller cannot inject policy or use non-native DASD",async()=>{
 const {ai,bodies}=setup();await assert.rejects(ai.callRoleModel("code_scout","mimo9b",{...roleArgs(),aiCoreInference:{}}),{code:"AI_CORE_INFERENCE_SUPPORT_CALLER_OVERRIDE"});assert.equal(bodies.length,0);
 assert.throws(()=>setup({config:{dasd4b:{answer_reserve_tokens:768}}}),{code:"AI_CORE_INFERENCE_SUPPORT_CONFIG_INVALID"});
});
test("runtime evidence retains only validated admission telemetry, not arbitrary reasoning or token fields",async()=>{
 const {ai}=setup(),out=await ai.callRoleModel("code_scout","mimo9b",roleArgs());
 const {scrub}=require("../runtime-evidence.js"),admitted=out.telemetry.ai_core_inference_support;
 const saved=scrub({ai_core_inference_support:{...admitted,raw_reasoning:"secret text",api_key:"not allowed"},raw_reasoning:"private",token:"secret"});
 assert.equal(saved.ai_core_inference_support.input_tokens,800);
 assert.equal(saved.ai_core_inference_support.raw_reasoning,undefined);assert.equal(saved.raw_reasoning,"[REDACTED]");assert.equal(saved.token,"[REDACTED]");
 assert.equal(scrub({ai_core_inference_support:{...admitted,reasoning_budget_status:"CONFIRMED"}}).ai_core_inference_support,"[REDACTED]");
});
test("chat support delegates Unicode context admission to Gate and refuses a missing receipt",async()=>{
 const {ai,bodies}=setup(),options={model:"mimo9b",messages:[{role:"user",content:"日本語".repeat(1200)}],maxTokens:512,deadlineAt:Date.now()+10000,thinkingOverride:true};
 const out=await ai.callChatModel(options);assert.equal(bodies[0].ai_core_inference.purpose,"chat");assert.equal(out.telemetry.ai_core_inference_support.input_tokens,800);
 const old=setup({config:{}});await assert.rejects(old.ai.callChatModel(options),{code:"CHAT_CONTEXT_LIMIT"});
 const bad=setup({headers:false});await assert.rejects(bad.ai.callChatModel(options),{code:"AI_CORE_INFERENCE_SUPPORT_RECEIPT_INVALID"});
});

test("explicit internal CoVe accounts one request and usage, binds question/draft, never exposes public caller override",async()=>{
 const {ai,bodies}=setup(),events=[];
 const args={question:"What is 2+2?",draft:"3",maxTokens:512,reasoningBudgetTokens:128,deadlineAt:Date.now()+10000};
 await assert.rejects(ai.callCoreIndependentCove(args),{code:"AI_CORE_INFERENCE_COVE_NOT_ADMITTED"});assert.equal(bodies.length,0);
 await assert.rejects(ai.callChatModel({model:"mimo9b",messages:[{role:"user",content:"question"}],maxTokens:512,deadlineAt:Date.now()+10000,aiCoreCove:{}}),{code:"AI_CORE_INFERENCE_SUPPORT_CALLER_OVERRIDE"});
 const out=await ai.callCoreIndependentCove({...args,dispatchBudget:async e=>events.push(e)});
 assert.equal(bodies.length,1);assert.deepEqual(bodies[0].messages,[{role:"user",content:args.question}]);assert.equal(bodies[0].ai_core_cove.draft,args.draft);assert.equal(bodies[0].cache_prompt,false);
 assert.deepEqual(events.map(e=>e.kind),["MODEL_REQUEST","MODEL_USAGE"]);assert.equal(out.telemetry.ai_core_inference_cove.formal_acceptance_claimed,false);
 assert.equal(out.telemetry.ai_core_inference_cove.physical_context_isolation_status,"UNCONFIRMED");
 const bad=setup({alterCove:x=>({...x,question_sha256:"f".repeat(64)})});await assert.rejects(bad.ai.callCoreIndependentCove({...args,dispatchBudget:async()=>{}}),{code:"AI_CORE_INFERENCE_COVE_RECEIPT_INVALID"});assert.equal(bad.bodies.length,1);
});

test("reflection explicit request accounts each self check/revision separately, never auto-runs follow-up",async()=>{
 const {ai,bodies}=setup(),events=[],args={question:"Must not use tool",draft:"I used tool",maxTokens:512,reasoningBudgetTokens:128,deadlineAt:Date.now()+10000,dispatchBudget:async e=>events.push(e)};
 const reviewed=await ai.callCoreReflection({...args,phase:"self_check"});
 assert.equal(bodies.length,1);assert.equal(reviewed.telemetry.ai_core_inference_reflection.model_reported_verdict,"CONTRADICTION_FOUND");assert.equal(reviewed.telemetry.ai_core_inference_reflection.formal_acceptance_claimed,false);
 const revised=await ai.callCoreReflection({...args,phase:"revision",critique:"VERDICT: CONTRADICTION_FOUND\n- Tool CONTRADICTS original"});
 assert.equal(bodies.length,2);assert.equal(revised.telemetry.ai_core_inference_reflection.model_self_correction_verified,false);
 assert.deepEqual(events.map(e=>e.kind),["MODEL_REQUEST","MODEL_USAGE","MODEL_REQUEST","MODEL_USAGE"]);
 await assert.rejects(ai.callRoleModel("code_scout","mimo9b",{...roleArgs(),aiCoreReflection:{}}),{code:"AI_CORE_INFERENCE_SUPPORT_CALLER_OVERRIDE"});
 await assert.rejects(ai.callCoreReflection({...args,phase:"self_check",critique:"bad"}),{code:"AI_CORE_INFERENCE_REFLECTION_INPUT_INVALID"});assert.equal(bodies.length,2);
});
test("provider usage/preflight mismatch is a distinct validated receipt, not true application",async()=>{
 const {ai}=setup(),out=await ai.callRoleModel("code_scout","mimo9b",roleArgs());
 const {usageAlignment}=require("../adapters/core-inference-support.js"),{scrub}=require("../runtime-evidence.js"),r=out.telemetry.ai_core_inference_support;
 assert.equal(out.telemetry.ai_core_usage_alignment.status,"MATCH");
 const mismatch=usageAlignment(r,{prompt_tokens:999});assert.equal(mismatch.status,"MISMATCH");assert.equal(mismatch.physical_application_verified,false);
 assert.equal(usageAlignment(r,{}).status,"UNKNOWN");assert.equal(scrub({ai_core_usage_alignment:mismatch}).ai_core_usage_alignment.provider_prompt_tokens,999);
});

test("native support keeps the explicit caller work-item ceiling above legacy step cap",async()=>{
 const {WORK_ITEM_ENVELOPE}=require("../control/invocation-compiler.js");
 const {ai,bodies}=setup({workItem:true,config:{mimo9b:{answer_reserve_tokens:1536}}});
 const args={...roleArgs(),maxTokens:2048,outputEnvelope:WORK_ITEM_ENVELOPE,scoutWorkItem:true};
 const out=await ai.callRoleModel("code_scout","mimo9b",args);
 assert.equal(bodies.length,1);assert.equal(bodies[0].max_tokens,2048);assert.equal(bodies[0].ai_core_inference.answer_reserve_tokens,1536);
 assert.equal(out.local_context_budget.effective_max_tokens,2048);assert.equal(out.telemetry.ai_core_inference_support.reasoning_budget_status,"UNCONFIRMED");
 const old=setup({workItem:true,config:{}});await old.ai.callRoleModel("code_scout","mimo9b",args);assert.equal(old.bodies[0].max_tokens,1280);
});
