"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),http=require("node:http");
const {createAiCoreAdapter}=require("../adapters/ai-core.js");
const {createCommandModule,validateCandidate,localTaskPacket}=require("../command-module/index.js");
const {createWorkflow}=require("../workflow.js"),{PYDANTIC_ASSET}=require("../control/native-mimo-candidate.js");
const {PERSONAL_MODEL_IDS,PERSONAL_MODEL_PORTS}=require("../roles.js");
const gates=Object.fromEntries(Object.entries(PERSONAL_MODEL_IDS).map(([k,model_id])=>[k,{model_id,origin:"http://127.0.0.1:"+PERSONAL_MODEL_PORTS[k],runtime_context_tokens:8192,max_output_tokens:2048}]));
const base={disposition:"PLAN",expected_decision:"inspect exact source",action_plan:["inspect"],model_selection:{roles:["code_scout","causal_scout"],policy:"local",role_models:[{role:"code_scout",model:"mimo9b"},{role:"causal_scout",model:"deepseek4b",reasoning_budget_tokens:320}]},tool_selection:"read",correction:"no changes",verification:"actual source",completion_criteria:"evidence",evidence_refs:[],unknowns:[]};
const explicit={...base,model_selection:{...base.model_selection,role_models:[{role:"code_scout",model:"mimo9b",reasoning_budget_tokens:512},base.model_selection.role_models[1]]}};
const port={public_asset:PYDANTIC_ASSET,route_binding:"a".repeat(64),dispatch:()=>assert.fail("planning may not dispatch candidate"),reconcile:()=>assert.fail("planning may not reconcile candidate"),dispatchScout:()=>assert.fail("planning may not dispatch scout")};
async function setup(t,outputs){
 const bodies=[],server=http.createServer(async(req,res)=>{
  const k=req.headers["x-fixture-model"],model=PERSONAL_MODEL_IDS[k];
  assert.ok(model);
  if(req.method==="GET"){res.setHeader("content-type","application/json");res.end(JSON.stringify({object:"list",data:[{object:"model",id:model}]}));return;}
  let raw="";for await(const c of req)raw+=c;
  const b=JSON.parse(raw);bodies.push(b);
  const opts=b.ai_core_inference,auto=opts.budget_mode==="auto",keys=["temperature","top_p","min_p","top_k","seed","presence_penalty","frequency_penalty","repeat_penalty"];
  const receipt={schema:opts.schema,gate_model:k,model,purpose:opts.purpose,budget_mode:opts.budget_mode,input_tokens:800,context_tokens:8192,requested_max_tokens:b.max_tokens,effective_max_tokens:b.max_tokens,answer_reserve_tokens:opts.answer_reserve_tokens,requested_answer_reserve_tokens:opts.answer_reserve_tokens,profile_id:"personal/"+k+"/explicit-request/v1",sampling_requested:Object.fromEntries(keys.map(key=>[key,b[key]??null])),thinking_requested:auto?true:b.chat_template_kwargs?.enable_thinking??null,settings_application_status:"UNCONFIRMED",settings_source:Object.fromEntries([...keys.map(key=>[key,Object.hasOwn(b,key)?"CALLER":"UNSPECIFIED"]),["enable_thinking",auto?"AUTO_PLAN":b.chat_template_kwargs?.enable_thinking!==undefined?"CALLER":"UNSPECIFIED"]]),reasoning_budget_tokens:auto?128:b.reasoning_budget_tokens??null,reasoning_budget_status:auto||b.reasoning_budget_tokens!==undefined?"UNCONFIRMED":"NOT_REQUESTED",difficulty_tier:auto?"moderate":null,cache_prompt_requested:b.cache_prompt??null,weight_identity_status:"NOT_VERIFIED"};
  const audit={schema:"ai-core.mimo-reasoning-support-audit/v1",audit_status:"NO_CANDIDATE_ISSUES_NOT_VERIFIED",semantic_verified:false,independent_review_performed:false,model_self_correction_verified:false,formal_acceptance_claimed:false,cove_dispatch_status:"NOT_EXECUTED"};
  res.writeHead(200,{"content-type":"application/json","X-AI-Core-Inference-Support":JSON.stringify(receipt),"X-AI-Core-Inference-Audit":JSON.stringify(audit),"X-AI-Core-Local-Token-Budget":JSON.stringify({context_tokens:8192,effective_max_tokens:b.max_tokens})});
  const content=k==="deepseek4b"?outputs.shift():{relevant_files:[],call_path:[],excluded_files:[],unknowns:[],contract_mismatch:null};
  assert.ok(content);res.end(JSON.stringify({model,choices:[{finish_reason:"stop",message:{content:JSON.stringify(content)}}],usage:{prompt_tokens:800,completion_tokens:10,total_tokens:810}}));
 });
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));});
 const origin="http://127.0.0.1:"+server.address().port;
 const fetchImpl=(url,options)=>{const k=Object.keys(gates).find(k=>url.startsWith(gates[k].origin)),{dispatcher,...o}=options;return fetch(origin+new URL(url).pathname,{...o,headers:{...o.headers,"x-fixture-model":k}});};
 const ai=createAiCoreAdapter({baseUrl:gates.deepseek4b.origin,apiKey:"fixture",dispatchMode:"model_gates",commandModelGates:gates,personalDevelopment:true,runtimeContextTokens:8192,dispatcher:{},fetchImpl,coreInferenceSupport:{mimo9b:{answer_reserve_tokens:256},deepseek4b:{answer_reserve_tokens:256}}});
 const workflow=createWorkflow({aiCore:ai,authority:{durableEnabled:()=>true},repoPolicy:{},nativeMiMoCandidatePort:port});
 return {ai,workflow,bodies};
}
const args=(instruction="Inspect source; no changes",evidence=[])=>({packet:localTaskPacket({case_id:"native_owner_plan",instruction,context:"",evidence,data_class:"LOCAL_ONLY"}),mode:"QWEN_ONLY",deadlineAt:Date.now()+10000,maxTokensByModel:{deepseek4b:1024}});
test("fresh native planner preserves 4B explicit policy and delegates MiMo auto to existing Core receipt",async t=>{
 const {ai,workflow,bodies}=await setup(t,[base]);
 const out=await workflow.evaluateCommandModule(args());
 assert.equal(out.state,"CANDIDATE_ONLY");assert.deepEqual(out.selected_candidate,base);
 assert.match(bodies[0].messages[0].content,/NATIVE_MIMO_CORE_OWNED_EFFORT/);
 assert.equal(bodies[0].ai_core_inference.budget_mode,"explicit");
 const role=await ai.callRoleModel("code_scout","mimo9b",{system:"read source",user:"actual file",maxTokens:512,deadlineAt:Date.now()+10000});
 assert.equal(bodies[1].ai_core_inference.budget_mode,"auto");assert.equal(bodies[1].reasoning_budget_tokens,undefined);
 assert.equal(role.telemetry.ai_core_inference_support.reasoning_budget_tokens,128);assert.equal(bodies.length,2);
});
test("fresh native planner cannot silently discard or dispatch a Master fixed unsupported policy",async t=>{
 const {workflow,bodies}=await setup(t,[explicit]);const out=await workflow.evaluateCommandModule(args("Use exactly 512 MiMo reasoning tokens to inspect source"));
 assert.equal(out.state,"BLOCKED");assert.equal(out.reason,"CORE_OWNED_NATIVE_MIMO_PLAN_POLICY_UNSUPPORTED");assert.equal(out.calls.length,1);assert.equal(out.selected_candidate,null);assert.equal(bodies.length,1);
 assert.match(bodies[0].messages[0].content,/Do not drop or rewrite explicit user requirements/);
});
test("historical candidate validated unchanged; legacy authorized explicit adapter call remains explicit",async t=>{
 const {ai,bodies}=await setup(t,[explicit]);const packet=args().packet;
 assert.deepEqual(validateCandidate(JSON.stringify(explicit),packet,{personal:true}),explicit);
 const {makeDurableAnalysisInput,loadDurableAnalysisInput,assertExecutionRouteBinding,executionRouteBindingForProfile}=require("../control/durable-workflow-input.js"),{randomUUID}=require("node:crypto");
 const recorded=makeDurableAnalysisInput({runId:"historical-explicit-model",rawRequest:packet.instruction,executionProfile:"PERSONAL_DEVELOPMENT",executionRouteBinding:executionRouteBindingForProfile("PERSONAL_DEVELOPMENT",ai.local_role_route_binding),chatOrigin:{chat_id:randomUUID(),turn_id:randomUUID()},commandMode:"QWEN_ONLY",researchRoles:["code_scout","causal_scout"],commandPlan:{case_id:"chat_dev_0123456789abcdef",planning_deadline_at:null,candidate:explicit}});
 const oldRecord=JSON.stringify(recorded.record),authority={readDurableRecord:()=>recorded.record};
 for(let i=0;i<2;i++){
  const loaded=loadDurableAnalysisInput({authority,recordPath:recorded.path}).payload;
  assertExecutionRouteBinding(loaded,ai.local_role_route_binding);
  assert.deepEqual(loaded.command_plan.candidate,explicit);
 }
 assert.equal(JSON.stringify(recorded.record),oldRecord);
 const old=await createCommandModule({aiCore:ai}).evaluate(args());
 assert.equal(old.state,"CANDIDATE_ONLY");assert.deepEqual(old.selected_candidate,explicit);
 assert.doesNotMatch(bodies[0].messages[0].content,/NATIVE_MIMO_CORE_OWNED_EFFORT/);
 const role=await ai.callRoleModel("code_scout","mimo9b",{system:"read",user:"source",maxTokens:1024,reasoningBudgetTokens:512,deadlineAt:Date.now()+10000});
 assert.equal(bodies[1].ai_core_inference.budget_mode,"explicit");assert.equal(bodies[1].reasoning_budget_tokens,512);assert.equal(role.telemetry.ai_core_inference_support.reasoning_budget_tokens,512);
});
test("native fixed-policy prerequisite stays unresolved, despite obtainable repository context",async t=>{
 const unknown="CORE_OWNED_NATIVE_MIMO_PLAN_POLICY_UNSUPPORTED: Use exactly 512 MiMo reasoning tokens";
 const blocked={...base,disposition:"NEEDS_EVIDENCE",action_plan:[],model_selection:{roles:[],policy:"unsupported fixed native policy",work_graph:[]},unknowns:[unknown]};
 const {workflow,bodies}=await setup(t,[blocked]);
 const out=await workflow.evaluateCommandModule(args("Use exactly 512 MiMo reasoning tokens",[{evidence_id:"repo_planning_scope",observation:"Existing source can be inspected"}]));
 assert.equal(out.state,"CANDIDATE_ONLY");assert.equal(out.selected_candidate.disposition,"NEEDS_EVIDENCE");assert.deepEqual(out.selected_candidate.unknowns,[unknown]);assert.equal(bodies.length,1);
});
test("explicit native cache-disabled plan is not silently converted to cache-enabled",async t=>{
 const cache={...base,model_selection:{...base.model_selection,role_models:[{role:"code_scout",model:"mimo9b",prompt_cache:false},base.model_selection.role_models[1]]}};
 const {workflow,bodies}=await setup(t,[cache]);const out=await workflow.evaluateCommandModule(args("Disable cache for MiMo scout"));
 assert.equal(out.state,"BLOCKED");assert.equal(out.reason,"CORE_OWNED_NATIVE_MIMO_PLAN_POLICY_UNSUPPORTED");assert.equal(bodies.length,1);
});
