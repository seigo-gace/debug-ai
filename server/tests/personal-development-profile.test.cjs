"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {PERSONAL_MODEL_IDS,PERSONAL_MODEL_PORTS,PERSONAL_PLANNER,ROLE_EXECUTION_PROFILES,executionModelForRole}=require("../roles.js");
const {normalizeCommandModelGates}=require("../adapters/command-model-gate.js");
const {createCommandModule,localTaskPacket}=require("../command-module/index.js");
const {createAiCoreAdapter}=require("../adapters/ai-core.js");
const config=()=>Object.fromEntries(Object.entries(PERSONAL_MODEL_IDS).map(([k,model_id])=>[k,{model_id,origin:"http://127.0.0.1:"+PERSONAL_MODEL_PORTS[k],runtime_context_tokens:8192,max_output_tokens:2048}]));
test("personal profile keeps six roles with exact distinct local physical identities",()=>{
  assert.equal(PERSONAL_PLANNER,"deepseek4b");
  assert.equal(Object.keys(ROLE_EXECUTION_PROFILES.PERSONAL_DEVELOPMENT).length,6);
  assert.equal(executionModelForRole("patch_engineer","PERSONAL_DEVELOPMENT"),"mimo9b");
  assert.equal(executionModelForRole("local_reviewer","PERSONAL_DEVELOPMENT"),"qwen38");
  assert.equal(executionModelForRole("patch_engineer","QWEN_CODER"),"coder");
  assert.equal(Object.keys(normalizeCommandModelGates(config())).length,4);
  const wrong=config();wrong.deepseek4b.model_id=PERSONAL_MODEL_IDS.qwen38;
  assert.throws(()=>normalizeCommandModelGates(wrong),{code:"COMMAND_GATE_MODEL_ID_INVALID"});
});
test("personal command uses downloaded local planner and never calls external teacher",async()=>{
  const calls=[];
  const plan={disposition:"PLAN",expected_decision:"inspect source",action_plan:["inspect"],model_selection:{roles:["code_scout"],policy:"local"},tool_selection:"read",correction:"verify",verification:"test",completion_criteria:"evidence",evidence_refs:[],unknowns:[]};
  const module=createCommandModule({aiCore:{planning_model:"deepseek4b",commandModelStatus:()=>({configured_models:["deepseek4b","qwen38","mimo9b","dasd4b"]}),callCommandModel:async model=>{calls.push(model);return {content:JSON.stringify(plan)}}}});
  const packet=localTaskPacket({case_id:"local",instruction:"inspect",context:"",evidence:[],data_class:"LOCAL_ONLY"});
  const input={packet,deadlineAt:Date.now()+5000,maxTokensByModel:{deepseek4b:1024},mode:"AUTO"};
  const result=await module.evaluate(input);
  assert.equal(result.state,"CANDIDATE_ONLY");assert.deepEqual(calls,["deepseek4b"]);assert.equal(result.selected_candidate.disposition,"PLAN");
  await assert.rejects(module.evaluate({...input,mode:"DEEPSEEK_ONLY"}),{code:"COMMAND_MODE_INVALID"});
  assert.deepEqual(calls,["deepseek4b"]);
});
test("existing adapter exposes all four configured direct models but DASD is advisory-only, not ordinary chat",()=>{
  const opts={baseUrl:"http://127.0.0.1:18187",apiKey:"test",dispatchMode:"model_gates",commandModelGates:config(),personalDevelopment:true,runtimeContextTokens:8192,dispatcher:{}};
  const adapter=createAiCoreAdapter(opts);
  assert.equal(adapter.active_role_profile,"PERSONAL_DEVELOPMENT");
  assert.equal(adapter.planning_model,PERSONAL_PLANNER);
  assert.deepEqual(adapter.commandModelStatus().configured_models,Object.keys(PERSONAL_MODEL_IDS));
  assert.deepEqual(adapter.chatModelStatus().configured_models,Object.keys(PERSONAL_MODEL_IDS).filter(model=>model!=="dasd4b"));
  assert.equal(adapter.endpointForRole("patch_engineer"),"http://127.0.0.1:18189/v1/chat/completions");
  assert.equal(adapter.endpointForRole("local_reviewer"),"http://127.0.0.1:18188/v1/chat/completions");
  assert.match(adapter.local_role_route_binding,/^[0-9a-f]{64}$/);
  assert.throws(()=>createAiCoreAdapter({...opts,commandExternalQualification:true}),{code:"PERSONAL_PROFILE_INVALID"});
});

test("personal recovery reuses local guidance without querying teacher coverage",async()=>{
  const {createAutoTeachingProcessor}=require("../command-module/teaching-coordinator.js");
  const process=createAutoTeachingProcessor({localOnly:true,aiCore:{readTeacherCoverage:()=>{throw new Error("external access forbidden")}}});
  const out=await process({reason:"ROLE_TOOL_NO_PROGRESS",evidence_refs:{analysis_input:"existing"}});
  assert.equal(out.status,"LOCAL_REPLAN_AVAILABLE");assert.equal(out.external_dispatch,"NOT_REQUESTED");assert.deepEqual(out.guidance[0].evidence_refs,{analysis_input:"existing"});
});
test("all new physical chat models keep their identity across continuation steps",async()=>{
  const {runConversation}=require("../chat/conversation-continuation.js");
  for(const model of Object.keys(PERSONAL_MODEL_IDS)){
    const calls=[];const turn={id:"turn",chat_model:model};
    await runConversation({aiCore:{callChatModel:async opts=>{calls.push(opts.model);return {content:calls.length===1?"first fragment ":"second fragment",model_id:PERSONAL_MODEL_IDS[model],finish_reason:calls.length===1?"length":"stop"}}},turn,chatId:"chat",messages:[{role:"user",content:"continue"}],maxTokens:64,deadlineAt:Date.now()+5000,save:()=>{},preview:()=>{}});
    assert.deepEqual(calls,[model,model]);assert.equal(turn.state,"complete");assert.equal(turn.model_id,PERSONAL_MODEL_IDS[model]);
  }
});

test("personal profile refuses retired coder route before any upstream dispatch",async()=>{
  const adapter=createAiCoreAdapter({baseUrl:"http://127.0.0.1:18187",apiKey:"test",dispatchMode:"model_gates",commandModelGates:config(),personalDevelopment:true,runtimeContextTokens:8192,dispatcher:{},fetchImpl:async()=>{throw Error("unexpected upstream request");}});
  await assert.rejects(adapter.callRoleModel("code_scout","coder"),{code:"ROLE_MODEL_NOT_ADMITTED"});
});

test("personal planner repairs rejected field with original task and deadline",async()=>{
  const calls=[];const plan={disposition:"PLAN",expected_decision:"inspect source",action_plan:["inspect"],model_selection:{roles:["code_scout"],policy:"local"},tool_selection:"read",correction:"no change",verification:"verify source",completion_criteria:"evidence",evidence_refs:[],unknowns:[]};
  const aiCore={planning_model:"deepseek4b",commandModelStatus:()=>({configured_models:["deepseek4b"]}),callCommandModel:async(model,opts)=>{calls.push({model,...opts});return {content:JSON.stringify(calls.length===1?{...plan,verification:["not a string"]}:plan)};}};
  const packet=localTaskPacket({case_id:"local_repair",instruction:"Inspect the exact original request",context:"repo",evidence:[],data_class:"LOCAL_ONLY"}),deadlineAt=Date.now()+5000;
  const out=await createCommandModule({aiCore}).evaluate({packet,deadlineAt,maxTokensByModel:{deepseek4b:1024},mode:"QWEN_ONLY"});
  assert.equal(out.state,"CANDIDATE_ONLY");assert.equal(out.calls[0].error_code,"COMMAND_CANDIDATE_FIELD_INVALID");assert.equal(out.calls[0].validation_field,"verification");assert.equal(out.calls[0].validation_type,"array");assert.equal(out.calls[0].output,null);assert.equal(out.calls[1].status,"CANDIDATE_VALID");assert.deepEqual(out.selected_candidate,plan);
  assert.equal(calls.length,2);assert.deepEqual(JSON.parse(calls[0].user).task,JSON.parse(calls[1].user).task);assert.equal(calls[0].deadlineAt,calls[1].deadlineAt);assert.equal(calls[1].model,"deepseek4b");assert.equal(calls[0].system,calls[1].system);assert.match(JSON.parse(calls[1].user).graph_revision_control.correction_policy,/verification was array/);assert.ok(!calls[1].system.includes("not a string"));
});
test("personal rejected plan never generates free-text fallback or admits a run",async()=>{
  const {runDevelopTurn}=require("../chat/develop-lane.js");
  const result=await runDevelopTurn({aiCore:{active_role_profile:"PERSONAL_DEVELOPMENT",planning_model:"deepseek4b",callChatModel:async()=>{throw Error("fallback not allowed")}},workflow:{evaluateCommandModule:async()=>({state:"BLOCKED",reason:"COMMAND_CANDIDATE_FIELD_INVALID",calls:[{model:"deepseek4b",error_code:"COMMAND_CANDIDATE_FIELD_INVALID",validation_field:"verification",validation_type:"array"}]}),startAnalysis:async()=>{throw Error("must not admit invalid plan")}},instruction:"Read repository",targetRepo:"/workspace/debug-ai",deadlineAt:Date.now()+5000,collectHostEvidence:false});
  assert.equal(result.develop.state,"BLOCKED");assert.equal(result.develop.reason,"COMMAND_CANDIDATE_FIELD_INVALID");assert.equal(result.develop.run_id,undefined);assert.equal(result.develop.validation_diagnostics[0].field,"verification");
});


test("personal command sends full typed plan grammar on first and repair attempts; null remains invalid",async()=>{
  const {PERSONAL_PLAN_ENVELOPE,personalPlanResponseFormat,validateCandidate}=require("../command-module/index.js");
  const {validateRequest}=require("../adapters/command-model-gate.js");
  const calls=[];const plan={disposition:"PLAN",expected_decision:"inspect source",action_plan:["read"],model_selection:{roles:["code_scout"],policy:"local"},tool_selection:"read only",correction:"no change requested",verification:"source evidence",completion_criteria:"cite actual source",evidence_refs:[],unknowns:[]};
  const packet=localTaskPacket({case_id:"typed_plan",instruction:"Read only; no changes",context:"",evidence:[],data_class:"LOCAL_ONLY"});
  for(const field of ["tool_selection","correction"]){assert.throws(()=>validateCandidate(JSON.stringify({...plan,[field]:null}),packet),e=>e.code==="COMMAND_CANDIDATE_FIELD_INVALID"&&e.validation_field===field);}
  const fetchImpl=async(url,o)=>{if(o.method==="GET")return {ok:true,status:200,text:async()=>JSON.stringify({object:"list",data:[{object:"model",id:PERSONAL_MODEL_IDS.deepseek4b}]})};const body=JSON.parse(o.body);calls.push(body);return {ok:true,status:200,text:async()=>JSON.stringify({model:PERSONAL_MODEL_IDS.deepseek4b,choices:[{finish_reason:"stop",message:{content:JSON.stringify(calls.length===1?{...plan,tool_selection:null}:plan)}}],usage:{prompt_tokens:12,completion_tokens:10,total_tokens:22}})};};
  const adapter=createAiCoreAdapter({baseUrl:"http://127.0.0.1:18187",apiKey:"test",dispatchMode:"model_gates",commandModelGates:config(),personalDevelopment:true,runtimeContextTokens:8192,dispatcher:{},fetchImpl});
  const out=await createCommandModule({aiCore:adapter}).evaluate({packet,deadlineAt:Date.now()+10000,maxTokensByModel:{deepseek4b:1024},mode:"QWEN_ONLY"});
  assert.equal(out.state,"CANDIDATE_ONLY");assert.deepEqual(out.selected_candidate,plan);assert.equal(calls.length,2);
  for(const body of calls){assert.deepEqual(body.response_format,personalPlanResponseFormat());assert.equal(body.response_format.schema.anyOf.length,2);for(const variant of body.response_format.schema.anyOf){assert.deepEqual(Object.keys(variant.properties).sort(),Object.keys(plan).sort());assert.deepEqual(variant.required.slice().sort(),Object.keys(plan).sort());assert.equal(variant.properties.tool_selection.type,"string");assert.equal(variant.properties.correction.type,"string");assert.equal(variant.additionalProperties,false);}assert.match(body.messages[0].content,/DECISION_METHOD/);assert.match(body.messages[0].content,/complexity|uncertainty|failure conditions/i);assert.match(body.messages[0].content,/under the admitted plan schema/);assert.doesNotMatch(body.messages[0].content,/Return JSON only, with exactly disposition/);const prefix=require("../control/invocation-compiler.js").PERSONAL_MASTER_PREFIX;assert.ok(body.messages[0].content.startsWith(prefix+"\n"));assert.equal(body.messages[0].content.split(prefix).length,2);}
  assert.deepEqual(JSON.parse(calls[0].messages[1].content).task,JSON.parse(calls[1].messages[1].content).task);assert.equal(calls[0].messages[0].content,calls[1].messages[0].content);assert.equal(JSON.parse(calls[1].messages[1].content).graph_revision_control.validation_field,"tool_selection");
  const opt={system:"test",user:"test",maxTokens:1024,deadlineAt:Date.now()+10000,dataClass:"LOCAL_ONLY",outputEnvelope:PERSONAL_PLAN_ENVELOPE};
  assert.throws(()=>validateRequest("qwen38",config().qwen38,opt,false),{code:"COMMAND_GATE_OUTPUT_ENVELOPE_INVALID"});assert.throws(()=>validateRequest("deepseek4b",config().deepseek4b,{...opt,dataClass:"SYNTHETIC_QUALIFICATION"},false),{code:"COMMAND_GATE_OUTPUT_ENVELOPE_INVALID"});
});

test("personal planning sees actual repository observation and delegates evidence instead of plan-only",async()=>{
  const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
  const {createWorkflow}=require("../workflow.js"),{runDevelopTurn}=require("../chat/develop-lane.js");
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"personal-planning-")),raw="module.exports={start(){},lookup(){}};\n",request="  Inspect server/entry.js with actual source evidence; no mutations.  ";
  try{
    fs.mkdirSync(path.join(root,"server"));fs.writeFileSync(path.join(root,"server","entry.js"),raw);
    fs.writeFileSync(path.join(root,"package.json"),'{"name":"fixture","version":"1.0.0"}');
    const calls=[],plan={disposition:"PLAN",expected_decision:"Read existing entry",action_plan:["Read source using code_scout"],model_selection:{roles:["code_scout"],policy:"read only",work_graph:[{task_id:"read",kind:"research",role:"code_scout",depends_on:[],paths:["server/entry.js"],deliverable:"Actual source evidence",verification:"Match actual source",acceptance_ids:["source-evidence"]}]},tool_selection:"source.read",correction:"No changes requested",verification:"Read actual source",completion_criteria:"Return source evidence",evidence_refs:["repo_planning_scope"],unknowns:[]};
    const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",planning_model:"deepseek4b",local_thinking_max_tokens:2048,commandModelStatus:()=>({configured_models:["deepseek4b"]}),callCommandModel:async(model,opts)=>{calls.push({model,...opts});return {content:JSON.stringify(calls.length===1?{...plan,disposition:"NEEDS_EVIDENCE",unknowns:["source contents not supplied"]}:plan)}}};
    const workflow=createWorkflow({aiCore,repoPolicy:{assertRepo(p){assert.equal(p,root);return p;}},repositorySnapshot:()=>"fixture-revision"});
    let admitted;
    const result=await runDevelopTurn({aiCore,workflow:{...workflow,startAnalysis:async(input,internal)=>{admitted={input,internal};return {schema:"debugai.run-accepted/v1",run_id:"run_test",state:"RUNNING"};}},instruction:request,targetRepo:root,expectedRepositorySnapshotId:"fixture-revision",deadlineAt:Date.now()+10000,collectHostEvidence:false});
    assert.equal(result.develop.run_id,"run_test");assert.equal(result.develop.execution_stage,"READ_ONLY_GRAPH");assert.equal(admitted.internal.commandPlan.graph_execution,"READ_ONLY_V1");assert.equal(calls.length,2);assert.deepEqual(JSON.parse(calls[0].user).task,JSON.parse(calls[1].user).task);assert.equal(calls[0].system,calls[1].system);assert.match(JSON.parse(calls[1].user).graph_revision_control.correction_policy,/obtained by existing read-only specialists/);assert.equal(calls[0].deadlineAt,calls[1].deadlineAt);
    const packet=JSON.parse(calls[0].user).task,scope=JSON.parse(packet.evidence.find(e=>e.evidence_id==="repo_planning_scope").observation);
    assert.equal(packet.instruction,request);assert.equal(admitted.input.rawRequest,request);assert.deepEqual(admitted.internal.researchRoles,["code_scout"]);assert.equal(admitted.internal.expectedRepositorySnapshotId,"fixture-revision");
    assert.equal(scope.repository_revision,"fixture-revision");assert.equal(scope.coverage,"PARTIAL");assert.ok(scope.source_observations.some(x=>x.path==="server/entry.js"&&x.sha256===crypto.createHash("sha256").update(raw).digest("hex")));assert.ok(!JSON.stringify(scope).includes(raw));
    assert.throws(()=>workflow.collectPlanningEvidence({repo:root,request,expectedRepositorySnapshotId:"different"}),{code:"PERSONAL_DEVELOPMENT_REPOSITORY_REVISION_MISMATCH"});
  }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test("genuine missing prerequisite remains blocked, never fabricated as an admitted plan",async()=>{
  const {runDevelopTurn}=require("../chat/develop-lane.js");
  const plan={disposition:"NEEDS_EVIDENCE",expected_decision:"Need unavailable contract",action_plan:["Request external contract"],model_selection:{roles:[],policy:"No guessing"},tool_selection:"No admitted external contract source",correction:"No mutation",verification:"Verify contract if provided",completion_criteria:"Obtain contract",evidence_refs:[],unknowns:["Unprovided contract"]};
  const result=await runDevelopTurn({aiCore:{active_role_profile:"PERSONAL_DEVELOPMENT",planning_model:"deepseek4b"},workflow:{evaluateCommandModule:async()=>({state:"CANDIDATE_ONLY",selected_candidate:plan,calls:[]}),collectPlanningEvidence:async()=>[{evidence_id:"repo_planning_scope",observation:"actual partial observation"}],startAnalysis:async()=>{throw Error("must not admit genuine blocker")}},instruction:"Inspect repository",targetRepo:"/workspace/debug-ai",deadlineAt:Date.now()+5000,collectHostEvidence:false});
  assert.equal(result.develop.state,"BLOCKED");assert.equal(result.develop.reason,"PERSONAL_DEVELOPMENT_EVIDENCE_PENDING");assert.equal(result.develop.run_id,undefined);
});

test("personal mixed read-only plan is durably admitted without diagnosis or patch privileges",async()=>{
  const {selectResearchRoles}=require("../command-module/index.js"),{normalizeAnalysisInput,makeDurableAnalysisInput,loadDurableAnalysisInput}=require("../control/durable-workflow-input.js"),{runDevelopTurn}=require("../chat/develop-lane.js"),crypto=require("node:crypto");
  const plan={disposition:"PLAN",expected_decision:"Inspect and independently review",action_plan:["Inspect source","Review evidence"],model_selection:{roles:["local_reviewer","code_scout"],policy:"read only"},tool_selection:"source.read",correction:"No mutation",verification:"Review evidence",completion_criteria:"Return grounded findings",evidence_refs:[],unknowns:[]};
  assert.equal(selectResearchRoles(plan),null);
  assert.deepEqual(selectResearchRoles(plan,{executionProfile:"PERSONAL_DEVELOPMENT"}),plan.model_selection.roles);
  let admitted;
  const origin={chat_id:crypto.randomUUID(),turn_id:crypto.randomUUID()};
  const out=await runDevelopTurn({aiCore:{active_role_profile:"PERSONAL_DEVELOPMENT",planning_model:"deepseek4b"},workflow:{evaluateCommandModule:async()=>({state:"CANDIDATE_ONLY",selected_candidate:plan,calls:[]}),startAnalysis:async(input,internal)=>{admitted={input,internal};return{schema:"debugai.run-accepted/v1",run_id:"read-review",state:"RUNNING"};}},instruction:"Inspect repository and review evidence",targetRepo:"/workspace/debug-ai",chatOrigin:origin,deadlineAt:Date.now()+5000,collectHostEvidence:false});
  assert.equal(out.develop.execution_stage,"READ_ONLY_RESEARCH");
  const opts={rawRequest:admitted.input.rawRequest,executionProfile:"PERSONAL_DEVELOPMENT",executionRouteBinding:"a".repeat(64),chatOrigin:origin,commandMode:admitted.internal.commandMode,commandPlan:admitted.internal.commandPlan,researchRoles:admitted.internal.researchRoles};
  const made=makeDurableAnalysisInput({...opts,runId:"read-review"});
  assert.deepEqual(loadDurableAnalysisInput({authority:{readDurableRecord:()=>made.record},recordPath:made.path}).payload.research_roles,["code_scout","local_reviewer"]);
  assert.throws(()=>normalizeAnalysisInput({...opts,executionProfile:"QWEN_CODER"}),/READ_ONLY_ROLE_SELECTION_INVALID/);
  assert.throws(()=>normalizeAnalysisInput({...opts,researchRoles:["code_scout","patch_engineer"]}),/READ_ONLY_ROLE_SELECTION_INVALID/);
  assert.throws(()=>normalizeAnalysisInput({...opts,commandPlan:null}),/READ_ONLY_VERIFICATION_PLAN_REQUIRED/);
});

test("all six personal role modules dispatch through the exact existing physical role mapping",async()=>{
  const {getRoleModule}=require("../role-modules/index.js"),calls=[];
  const core={active_role_profile:"PERSONAL_DEVELOPMENT",callRoleModel:async(role,model,options)=>{calls.push({role,model,options});return {content:"{}"};}};
  for(const [role,model] of Object.entries(ROLE_EXECUTION_PROFILES.PERSONAL_DEVELOPMENT)){
    await getRoleModule(role).execution.invokeDirect({aiCore:core,executionModel:model,system:"existing role",user:"test"});
    assert.equal(calls.at(-1).role,role);assert.equal(calls.at(-1).model,model);
    assert.throws(()=>getRoleModule(role).execution.invokeDirect({aiCore:core,executionModel:"coder",system:"test",user:"test"}),/ROLE_MODEL_NOT_ADMITTED/);
    assert.throws(()=>getRoleModule(role).execution.invokeDirect({aiCore:core,executionModel:"dasd4b",system:"test",user:"test"}),/ROLE_MODEL_NOT_ADMITTED/);
    assert.throws(()=>getRoleModule(role).execution.invokeDirect({aiCore:{...core,active_role_profile:"QWEN_CODER"},executionModel:model,system:"test",user:"test"}),/ROLE_MODEL_NOT_ADMITTED/);
  }
  assert.equal(calls.length,6);
});

test("personal plan pins an explicit resident role-model selection and rejects implicit or retired routes",async()=>{
 const {validateCandidate}=require("../command-module/index.js"),{personalRoleModelForPlan}=require("../roles.js"),{getRoleModule}=require("../role-modules/index.js");
 const {makeDurableAnalysisInput,loadDurableAnalysisInput}=require("../control/durable-workflow-input.js");
 const {randomUUID}=require("node:crypto"),packet={evidence:[]};
 const plan={disposition:"PLAN",expected_decision:"inspect source",action_plan:["read"],model_selection:{roles:["code_scout"],policy:"explicit resident alternate",role_models:[{role:"code_scout",model:"qwen38",reasoning_budget_tokens:320,prompt_cache:false}]},tool_selection:"source.read",correction:"none",verification:"actual source",completion_criteria:"evidence",evidence_refs:[],unknowns:[]};
 assert.deepEqual(validateCandidate(JSON.stringify(plan),packet,{personal:true}),plan);
 assert.throws(()=>validateCandidate(JSON.stringify({...plan,model_selection:{...plan.model_selection,role_models:[{role:"code_scout",model:"qwen38",prompt_cache:"false"}]}}),packet,{personal:true}),/PERSONAL_ROLE_MODEL_SELECTION_INVALID/);
 assert.throws(()=>validateCandidate(JSON.stringify({...plan,model_selection:{...plan.model_selection,role_models:[{role:"code_scout",model:"qwen38",reasoning_budget_tokens:0}]}}),packet,{personal:true}),/PERSONAL_ROLE_MODEL_SELECTION_INVALID/);
 assert.throws(()=>validateCandidate(JSON.stringify(plan),packet),/COMMAND_MODEL_SELECTION_INVALID/);
 for(const entries of [[{role:"code_scout",model:"coder"}],[{role:"code_scout",model:"dasd4b"}],[{role:"researcher",model:"qwen38"}],[{role:"code_scout",model:"qwen38"},{role:"code_scout",model:"deepseek4b"}]])assert.throws(()=>validateCandidate(JSON.stringify({...plan,model_selection:{...plan.model_selection,role_models:entries}}),packet,{personal:true}),/PERSONAL_ROLE_MODEL_SELECTION_INVALID/);
 const made=makeDurableAnalysisInput({runId:"explicit-model",rawRequest:"inspect source",executionProfile:"PERSONAL_DEVELOPMENT",executionRouteBinding:"a".repeat(64),chatOrigin:{chat_id:randomUUID(),turn_id:randomUUID()},commandMode:"QWEN_ONLY",researchRoles:["code_scout"],commandPlan:{case_id:"chat_dev_0123456789abcdef",planning_deadline_at:null,candidate:plan}});
 const loaded=loadDurableAnalysisInput({authority:{readDurableRecord:()=>made.record},recordPath:made.path}).payload;
 const model=personalRoleModelForPlan("code_scout",loaded.execution_profile,loaded.command_plan.candidate);
 assert.equal(model,"qwen38");assert.equal(personalRoleModelForPlan("local_reviewer",loaded.execution_profile,loaded.command_plan.candidate),"qwen38");assert.equal(personalRoleModelForPlan("code_scout","PERSONAL_DEVELOPMENT",null),"mimo9b");
 const calls=[],core={active_role_profile:"PERSONAL_DEVELOPMENT",callRoleModel:async(role,physical)=>{calls.push([role,physical]);return{content:"{}"};}},opts={aiCore:core,system:"inspect",user:"fixture",executionModel:model};
 assert.throws(()=>getRoleModule("code_scout").execution.invokeDirect(opts),/ROLE_MODEL_NOT_ADMITTED/);
 await getRoleModule("code_scout").execution.invokeDirect({...opts,personalModelOverride:model});assert.deepEqual(calls,[["code_scout","qwen38"]]);
 assert.throws(()=>getRoleModule("code_scout").execution.invokeDirect({...opts,executionModel:"dasd4b",personalModelOverride:"dasd4b"}),/ROLE_MODEL_NOT_ADMITTED/);
});

test("personal role accepts a call-scoped prompt cache override without changing the adapter default",async()=>{
 const {createAiCoreAdapter}=require("../adapters/ai-core.js");
 const commandModelGates=Object.fromEntries(Object.entries(PERSONAL_MODEL_IDS).map(([k,model_id])=>[k,{model_id,origin:"http://127.0.0.1:"+PERSONAL_MODEL_PORTS[k],runtime_context_tokens:8192,max_output_tokens:2048}]));
 const sent=[];
 const fetchImpl=async(url,o)=>{const spec=Object.values(commandModelGates).find(s=>url.startsWith(s.origin+"/"));if(o.method==="GET")return new Response(JSON.stringify({object:"list",data:[{object:"model",id:spec.model_id}]}));sent.push(JSON.parse(o.body));return new Response(JSON.stringify({model:spec.model_id,choices:[{message:{content:"{}"},finish_reason:"stop"}]}));};
 const a=createAiCoreAdapter({baseUrl:"http://127.0.0.1:18187",apiKey:"test",dispatchMode:"model_gates",personalDevelopment:true,commandModelGates,fetchImpl,promptCache:true,runtimeContextTokens:8192,dispatcher:{}});
 const out=await a.callRoleModel("researcher","qwen38",{system:"test",user:"test",maxTokens:64,deadlineAt:Date.now()+10000,promptCache:false});
 assert.equal(sent.at(-1).cache_prompt,false);assert.equal(out.control_plane.prompt_cache_requested,false);assert.equal(out.telemetry.prompt_cache_requested,false);
});

test("personal command gate forwards existing cache setting for both planner and specialist",async()=>{
 const {createAiCoreAdapter}=require("../adapters/ai-core.js");
 const {PERSONAL_MODEL_IDS,PERSONAL_MODEL_PORTS}=require("../roles.js");
 const commandModelGates=Object.fromEntries(Object.entries(PERSONAL_MODEL_IDS).map(([k,model_id])=>[k,{model_id,origin:"http://127.0.0.1:"+PERSONAL_MODEL_PORTS[k],runtime_context_tokens:8192,max_output_tokens:2048}]));
 for(const promptCache of [true,false]){
  const sent=[];
  const fetchImpl=async(url,o)=>{
   const spec=Object.values(commandModelGates).find(s=>url.startsWith(s.origin+"/"));
   if(o.method==="GET")return new Response(JSON.stringify({object:"list",data:[{object:"model",id:spec.model_id}]}));
   sent.push(JSON.parse(o.body));return new Response(JSON.stringify({model:spec.model_id,choices:[{message:{content:"{}"},finish_reason:"stop"}]}));
  };
  const a=createAiCoreAdapter({baseUrl:"http://127.0.0.1:18187",apiKey:"test",dispatchMode:"model_gates",personalDevelopment:true,commandModelGates,fetchImpl,promptCache,runtimeContextTokens:8192,dispatcher:{}});
  const command=await a.callCommandModel("deepseek4b",{system:"test",user:"test",maxTokens:64,deadlineAt:Date.now()+10000,dataClass:"LOCAL_ONLY"});
  const specialist=await a.callRoleModel("researcher","qwen38",{system:"test",user:"test",maxTokens:64,deadlineAt:Date.now()+10000});
  assert.equal(command.telemetry.prompt_cache_requested,promptCache);assert.match(command.telemetry.prefix_hash,/^[a-f0-9]{64}$/);
  assert.equal(specialist.control_plane.prompt_cache_requested,promptCache);assert.equal(specialist.control_plane.prefix_hash,specialist.telemetry.prefix_hash);
  assert.deepEqual(sent.map(x=>x.cache_prompt),[promptCache,promptCache]);
 }
});

 test("all six personal role work item wire requests keep the admitted schema, phase and semantic policies without duplicate format check",async()=>{
 const {WORK_ITEM_ENVELOPE,PERSONAL_MASTER_PREFIX}=require("../control/invocation-compiler.js"),{createHash}=require("node:crypto");
 const gates=config(),calls=[];
 const fetchImpl=async(url,o)=>{const model=Object.values(gates).find(g=>url.startsWith(g.origin)).model_id;if(o.method==="GET")return {ok:true,status:200,text:async()=>JSON.stringify({object:"list",data:[{object:"model",id:model}]})};const body=JSON.parse(o.body);calls.push({body,wire:o.body});return {ok:true,status:200,text:async()=>JSON.stringify({model,choices:[{finish_reason:"stop",message:{content:JSON.stringify({status:"BLOCKED",reason:"fixture requires additional evidence"})}}],usage:{prompt_tokens:24,completion_tokens:10,total_tokens:34}})};};
 const ai=createAiCoreAdapter({baseUrl:"http://127.0.0.1:18187",apiKey:"test",dispatchMode:"model_gates",commandModelGates:gates,personalDevelopment:true,runtimeContextTokens:8192,dispatcher:{},fetchImpl});
 for(const role of Object.keys(ROLE_EXECUTION_PROFILES.PERSONAL_DEVELOPMENT)){
 const phase=role==="local_reviewer"?"REVIEW_PHASE=READ_ONLY_DELIVERABLE\n":role==="patch_engineer"?"CANDIDATE_PHASE=DEVELOPMENT_PLAN\n":"";
 const user=JSON.stringify({task:"Keep original requested source and scope"}),out=await ai.callRoleModel(role,executionModelForRole(role,"PERSONAL_DEVELOPMENT"),{system:phase+"Preserve the exact original requirement",user,maxTokens:512,outputEnvelope:WORK_ITEM_ENVELOPE,availableTools:[],deadlineAt:Date.now()+10000});
 const {body,wire}=calls.at(-1),system=body.messages[0].content;
 assert.ok(system.startsWith(PERSONAL_MASTER_PREFIX+"\n"));assert.doesNotMatch(system,/FINAL_FORMAT_CHECK=/);assert.match(system,/TOP_LEVEL_PROTOCOL=/);assert.match(system,/ADMITTED_TOOL_SCOPE=NONE/);assert.match(system,/Preserve the exact original requirement/);assert.equal(body.messages[1].content,user);
 assert.deepEqual(body.response_format.schema.oneOf.map(v=>v.properties.status.enum[0]),["CONTINUE","COMPLETE","BLOCKED"]);assert.ok(body.response_format.schema.oneOf.every(v=>v.additionalProperties===false));
 if(role==="local_reviewer"){assert.match(system,/REVIEW_SCOPE=READ_ONLY_DELIVERABLE/);assert.doesNotMatch(system,/REVIEW_SCOPE=HYPOTHESIS_ONLY/);}
 if(role==="patch_engineer")assert.match(system,/CANDIDATE_SCOPE=ISOLATED_ONLY/);
 assert.equal(out.telemetry.request_body_sha256,createHash("sha256").update(wire).digest("hex"));assert.equal(out.telemetry.system_prompt_sha256,createHash("sha256").update(system).digest("hex"));
 }assert.equal(calls.length,6);
});

test("Planner and DASD advisory wire schema excludes normal plan acceptance and delivery authority",async()=>{const {personalAdvisoryResponseFormat,PERSONAL_ADVISORY_ENVELOPE,personalPlanResponseFormat}=require("../command-module/index.js");const {validateRequest}=require("../adapters/command-model-gate.js");const task={task_id:"inspect",kind:"research",role:"researcher",paths:[],depends_on:[],deliverable:"Inspect actual evidence",verification:"Compare facts",acceptance_ids:["a"]};const plan={disposition:"PLAN",expected_decision:"advice",action_plan:["Inspect evidence"],model_selection:{roles:["researcher"],policy:"advisory",work_graph:[task]},tool_selection:"none",correction:"compare evidence",verification:"independent",completion_criteria:"advice only",evidence_refs:["e1"],unknowns:[]};const bodies=[];const gates=config();const fetchImpl=async(url,o)=>{const model=Object.values(gates).find(g=>url.startsWith(g.origin)).model_id;if(o.method==="GET")return {ok:true,status:200,text:async()=>JSON.stringify({object:"list",data:[{object:"model",id:model}]})};const body=JSON.parse(o.body);bodies.push(body);if(body.stream===true){const events=[{model,choices:[{delta:{reasoning_content:"Compare admitted facts"},finish_reason:null}]},{model,choices:[{delta:{},finish_reason:"length"}],usage:{prompt_tokens:12,completion_tokens:10,total_tokens:22}}];return new Response(events.map(x=>"data: "+JSON.stringify(x)+"\n\n").join("")+"data: [DONE]\n\n",{headers:{"content-type":"text/event-stream"}});}return Response.json({model,choices:[{finish_reason:"stop",message:{content:JSON.stringify(plan)}}],usage:{prompt_tokens:12,completion_tokens:10,total_tokens:22}});};const ai=createAiCoreAdapter({baseUrl:"http://127.0.0.1:18187",apiKey:"test",dispatchMode:"model_gates",commandModelGates:gates,personalDevelopment:true,runtimeContextTokens:8192,dispatcher:{},fetchImpl});const packet=localTaskPacket({case_id:"consult_"+"a".repeat(24)+"_work_arbitrate",instruction:"Inspect actual evidence",context:"Compare competing evidence",evidence:[{evidence_id:"e1",observation:"actual evidence"}],data_class:"LOCAL_ONLY"});for(const model of ["deepseek4b","dasd4b"]){const out=await createCommandModule({aiCore:ai}).evaluate({packet,mode:"QWEN_ONLY",deadlineAt:Date.now()+10000,maxTokensByModel:{[model]:1024},commandModel:model,advisoryTask:task});assert.equal(out.state,"CANDIDATE_ONLY",JSON.stringify(out));const b=bodies.at(-1);assert.equal(b.model,PERSONAL_MODEL_IDS[model]);assert.deepEqual(b.response_format,personalAdvisoryResponseFormat());assert.doesNotMatch(b.messages[0].content,/Return model_selection.acceptance_catalog/);assert.match(b.messages[0].content,/Advisory arbitration only/);assert.equal(out.execution_authority,"NONE");if(model==="dasd4b"){const bounded=bodies.filter(x=>x.model===PERSONAL_MODEL_IDS[model]);assert.equal(bounded.length,2);assert.equal(bounded[0].stream,true);assert.equal(bounded[1].stream,false);assert.deepEqual(bounded[0].response_format,bounded[1].response_format);}}const schema=personalAdvisoryResponseFormat().schema.properties.model_selection;assert.equal(schema.properties.acceptance_catalog,undefined);assert.equal(schema.properties.delivery_intent,undefined);assert.equal(schema.properties.role_models,undefined);assert.ok(personalPlanResponseFormat().schema.anyOf.every(variant=>variant.properties.model_selection.required.includes("acceptance_catalog")));assert.throws(()=>validateRequest("dasd4b",gates.dasd4b,{system:"test",user:"{}",maxTokens:100,deadlineAt:Date.now()+10000,dataClass:"LOCAL_ONLY",outputEnvelope:PERSONAL_ADVISORY_ENVELOPE},false),{code:"COMMAND_GATE_OUTPUT_ENVELOPE_INVALID"});});

test("typed direct role wire removes redundant structural instructions but preserves independent semantic checks",async()=>{const gates=config(),bodies=[];const fetchImpl=async(url,o)=>{const model=Object.values(gates).find(g=>url.startsWith(g.origin)).model_id;if(o.method==="GET")return Response.json({object:"list",data:[{object:"model",id:model}]});const body=JSON.parse(o.body);bodies.push(body);const result=body.messages[0].content.includes("ROLE=code_scout")?{relevant_files:[],call_path:[],excluded_files:[],unknowns:[],contract_mismatch:null}:{verdict:"INSUFFICIENT_EVIDENCE",decision:"BLOCKED",claims:[]};return Response.json({model,choices:[{finish_reason:"stop",message:{content:JSON.stringify(result)}}],usage:{prompt_tokens:20,completion_tokens:10,total_tokens:30}});};const ai=createAiCoreAdapter({baseUrl:"http://127.0.0.1:18187",apiKey:"test",dispatchMode:"model_gates",commandModelGates:gates,personalDevelopment:true,runtimeContextTokens:8192,dispatcher:{},fetchImpl});for(const role of ["code_scout","local_reviewer"]){const phase=role==="local_reviewer"?"REVIEW_PHASE=READ_ONLY_DELIVERABLE\n":"";const out=await ai.callRoleModel(role,executionModelForRole(role,"PERSONAL_DEVELOPMENT"),{system:phase+"Preserve the original evidence",user:"Inspect exact source",maxTokens:512,availableTools:[],deadlineAt:Date.now()+10000,toolBudgetFinalRound:true});const wire=bodies.at(-1),system=wire.messages[0].content;if(role==="code_scout"){assert.doesNotMatch(system,/relevant_files, call_path, excluded_files, and unknowns must be JSON arrays/);assert.match(system,/preserve unresolved edges as unknowns/);assert.ok(wire.response_format.schema.required.includes("contract_mismatch"));}else{assert.doesNotMatch(system,/verdict is required and must be one of/);assert.match(system,/FACT and INFERENCE require one or more evidence_refs/);assert.match(system,/REVIEW_SCOPE=READ_ONLY_DELIVERABLE/);assert.ok(wire.response_format.schema.anyOf.every(v=>v.required.includes("claims")));}assert.equal(out.telemetry.system_prompt_sha256,require("node:crypto").createHash("sha256").update(system).digest("hex"));}});

 test("generic specialist wire admits only parent evidence request scope, not direct tools",async()=>{const {WORK_ITEM_ENVELOPE}=require("../control/invocation-compiler.js"),{getRoleModule}=require("../role-modules/index.js"),{validateRequest}=require("../adapters/command-model-gate.js");const gates=config(),bodies=[];const fetchImpl=async(url,o)=>{const model=Object.values(gates).find(g=>url.startsWith(g.origin)).model_id;if(o.method==="GET")return Response.json({object:"list",data:[{object:"model",id:model}]});bodies.push(JSON.parse(o.body));return Response.json({model,choices:[{finish_reason:"stop",message:{content:JSON.stringify({status:"CONTINUE",progress:{evidence_refs:[],remaining_work:"inspect source",missing_evidence_requests:[{tool:"evidence.read",arguments:{evidence_id:"EVI_"+"a".repeat(24)},reason:"verify source"}]}})}}]});};const ai=createAiCoreAdapter({baseUrl:"http://127.0.0.1:18187",apiKey:"test",dispatchMode:"model_gates",commandModelGates:gates,personalDevelopment:true,runtimeContextTokens:8192,dispatcher:{},fetchImpl});const role="causal_scout",model=executionModelForRole(role,"PERSONAL_DEVELOPMENT"),opts={aiCore:ai,executionModel:model,system:"Continue assigned work",user:"inspect admitted evidence",selectedSkillIds:["failure-taxonomy-router"],workItemEvidenceTools:["evidence.read"]};await getRoleModule(role).execution.invokeDirect(opts);const body=bodies.at(-1),schema=body.response_format.schema.oneOf[0].properties.progress.properties.missing_evidence_requests;assert.deepEqual(schema.items.properties.tool.enum,["evidence.read"]);assert.equal(schema.maxItems,3);assert.match(body.messages[0].content,/ADMITTED_TOOL_SCOPE=NONE/);assert.match(body.messages[0].content,/PARENT_EVIDENCE_REQUEST_SCOPE=evidence.read/);await assert.rejects(getRoleModule(role).execution.invokeDirect({...opts,workItemEvidenceTools:["file.write"]}),/INVOCATION_WORK_ITEM_EVIDENCE_TOOL_INVALID/);assert.equal(bodies.length,1);assert.throws(()=>validateRequest(model,gates[model],{system:"test",user:"test",maxTokens:100,deadlineAt:Date.now()+10000,dataClass:"LOCAL_ONLY",outputEnvelope:WORK_ITEM_ENVELOPE,workItemRole:role,workItemEvidenceTools:["file.write"]},false),{code:"COMMAND_GATE_WORK_ITEM_EVIDENCE_TOOLS_INVALID"});});


test("normal planning retains the actual configured caller, missing named target and unexecuted test inventory without supplying a candidate",()=>{
 const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
 const {createWorkflow}=require("../workflow.js");const root=fs.mkdtempSync(path.join(os.tmpdir(),"personal-caller-planning-"));
 try{const caller='const api=require("./src/index.cjs"); if(typeof api!=="function") throw Error("expected function");\n';fs.writeFileSync(path.join(root,"package.json"),JSON.stringify({scripts:{test:"node reproduce.cjs"}}));fs.writeFileSync(path.join(root,"reproduce.cjs"),caller);
 const workflow=createWorkflow({aiCore:{active_role_profile:"PERSONAL_DEVELOPMENT"},repoPolicy:{assertRepo(p){return p;}},repositorySnapshot:()=>"fixture-revision"});
 const scope=JSON.parse(workflow.collectPlanningEvidence({repo:root,request:"Create src/index.cjs while preserving the existing test",expectedRepositorySnapshotId:"fixture-revision"})[0].observation);
 assert.ok(scope.scope.unavailable.some(x=>x.path==="src/index.cjs"&&x.reason==="READ_FILE_NOT_FOUND"));
 const observed=scope.source_observations.find(x=>x.path==="reproduce.cjs");assert.equal(observed.configured_caller_preview.text,caller);assert.equal(observed.sha256,crypto.createHash("sha256").update(caller).digest("hex"));assert.equal(observed.configured_caller_preview.truncated,false);
 const check=scope.configured_checks.checks.find(x=>x.name==="test");assert.equal(check.command,"node reproduce.cjs");assert.equal(check.configured,true);assert.equal(check.executed,false);assert.equal(fs.existsSync(path.join(root,"src/index.cjs")),false);assert.equal(scope.coverage,"PARTIAL");
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test("personal candidate plan cannot substitute its generator for the independent reviewer",()=>{
 const {validateCandidate}=require("../command-module/index.js"),{personalRoleModelForPlan}=require("../roles.js"),packet={evidence:[]};
 const base={disposition:"PLAN",expected_decision:"candidate with review",action_plan:["generate","review"],model_selection:{roles:["patch_engineer","local_reviewer"],policy:"candidate"},tool_selection:"none",correction:"candidate only",verification:"independent",completion_criteria:"evidence",evidence_refs:[],unknowns:[]};
 const variants=[
  [{role:"patch_engineer",model:"mimo9b"},{role:"local_reviewer",model:"mimo9b"}],
  [{role:"patch_engineer",model:"qwen38"}],
  [{role:"local_reviewer",model:"deepseek4b"}],
 ];
 for(const role_models of variants){
  const plan={...base,model_selection:{...base.model_selection,role_models}};
  assert.throws(()=>validateCandidate(JSON.stringify(plan),packet,{personal:true}),/PERSONAL_INDEPENDENT_REVIEW_MODEL_NOT_ADMITTED/);
  assert.throws(()=>personalRoleModelForPlan("patch_engineer","PERSONAL_DEVELOPMENT",plan),/PERSONAL_INDEPENDENT_REVIEW_MODEL_NOT_ADMITTED/);
 }
 for(const role of ["causal_scout","diagnoser"]){
  const plan={...base,model_selection:{...base.model_selection,roles:[role,"local_reviewer"],role_models:[{role,model:"qwen38"}]}};
  assert.throws(()=>validateCandidate(JSON.stringify(plan),packet,{personal:true}),/PERSONAL_INDEPENDENT_REVIEW_MODEL_NOT_ADMITTED/);
  assert.throws(()=>personalRoleModelForPlan(role,"PERSONAL_DEVELOPMENT",plan),/PERSONAL_INDEPENDENT_REVIEW_MODEL_NOT_ADMITTED/);
 }
 assert.deepEqual(validateCandidate(JSON.stringify(base),packet,{personal:true}),base);
 assert.equal(personalRoleModelForPlan("local_reviewer","PERSONAL_DEVELOPMENT",base),"qwen38");
});

test("personal direct reviewer cannot bypass independent model binding using an override",()=>{
 const {getRoleModule}=require("../role-modules/index.js");
 const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",callRoleModel:()=>assert.fail("unqualified reviewer dispatched")};
 assert.throws(()=>getRoleModule("local_reviewer").execution.invokeDirect({aiCore,executionModel:"mimo9b",personalModelOverride:"mimo9b",system:"review",user:"candidate"}),/ROLE_MODEL_NOT_ADMITTED/);
});
