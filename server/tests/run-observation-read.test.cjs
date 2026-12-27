"use strict";

const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {RepoPolicy}=require("../repo-policy.js");
const {RunAuthority}=require("../run-authority.js");
const {RuntimeEvidenceStore}=require("../runtime-evidence.js");
const {createReadOnlyToolRuntime}=require("../control/read-only-tool-runtime.js");
const {wrapAuthorityForRunObservation,observeAiCalls}=require("../control/run-observation-context.js");
const {createRunObservationProvider}=require("../control/run-observation-provider.js");
const {createWorkflow}=require("../workflow-observed.js");

function workspace(){const root=fs.mkdtempSync(path.join(os.tmpdir(),"debugai-run-observe-"));assert.equal(fs.statSync(root).mode & 0o777,0o700);const repo=path.join(root,"repo");fs.mkdirSync(repo);fs.writeFileSync(path.join(repo,"a.js"),"module.exports=1;\n");fs.writeFileSync(path.join(repo,"package.json"),JSON.stringify({scripts:{test:"node --test"}}));return{root,repo,cleanup:()=>fs.rmSync(root,{recursive:true,force:true})};}
function sleep(ms){return new Promise(resolve=>setTimeout(resolve,ms));}

test("current-run provider exposes bounded state and forbids caller-selected run ids",()=>{
  const authority={load:id=>({run_id:id,state:"RESOLVING",revision_id:"rev_1",loop_count:2,current_error_fp:"abc"}),durableEnabled:()=>false};
  const provider=createRunObservationProvider({runId:"run_A",authority});
  const state=provider.readState({});
  assert.equal(state.run_id,"run_A");assert.deepEqual(state.legacy,{state:"RESOLVING",revision_id:"rev_1",loop_count:2,current_error_present:true});assert.equal(state.durable,null);
  assert.throws(()=>provider.readState({run_id:"run_B"}),/RUN_OBSERVATION_RUN_ID_ARGUMENT_FORBIDDEN/);
});

test("runtime trace reads only allowlisted current-run records with bounded payload excerpts",()=>{
  const seen=[];const runtimeEvidence={list:(runId,{types,limit})=>{seen.push({runId,types,limit});return[{schema:"runtime-evidence/v1",id:"r1",run_id:runId,type:"failure",created_at:"2026-10-01T00:00:00.000Z",payload:{message:"x".repeat(5000),secret:"[REDACTED]"}}];}};
  const provider=createRunObservationProvider({runId:"run_A",authority:{load:()=>({state:"X",revision_id:"r",loop_count:0}),durableEnabled:()=>false},runtimeEvidence});
  const trace=provider.readTrace({types:["failure"],limit:99,max_chars_per_record:300});
  assert.equal(seen[0].runId,"run_A");assert.equal(seen[0].limit,24);assert.deepEqual(trace.requested_types,["failure"]);assert.equal(trace.records[0].excerpt.length,300);assert.equal(trace.records[0].truncated,true);assert.match(trace.records[0].payload_sha256,/^[a-f0-9]{64}$/);
  assert.throws(()=>provider.readTrace({types:["patch_candidate"]}),/RUNTIME_TRACE_TYPE_NOT_ALLOWED/);
  assert.throws(()=>provider.readTrace({run_id:"run_B"}),/RUN_OBSERVATION_RUN_ID_ARGUMENT_FORBIDDEN/);
});

test("read-only runtime admits state.read and runtime.trace.read only through the bound current run",async()=>{
  const f=workspace();try{
    const authority={load:id=>({run_id:id,state:"RESOLVING",revision_id:`rev_${id}`,loop_count:1,current_error_fp:null}),durableEnabled:()=>false};
    const runtimeEvidence={list:runId=>[{schema:"runtime-evidence/v1",id:`ev_${runId}`,run_id:runId,type:"failure",created_at:"2026-10-01T00:00:00.000Z",payload:{run:runId}}]};
    const observed=wrapAuthorityForRunObservation(authority,runtimeEvidence);observed.load("run_A");
    const runtime=createReadOnlyToolRuntime({repo:f.repo,repoPolicy:new RepoPolicy({workspaceRoot:f.root})});
    const state=await runtime.execute({role:"causal_scout",selectedSkillIds:["source-runtime-correlation"],tool:"state.read",arguments:{}});
    const trace=await runtime.execute({role:"causal_scout",selectedSkillIds:["source-runtime-correlation"],tool:"runtime.trace.read",arguments:{types:["failure"]}});
    assert.equal(state.data.run_id,"run_A");assert.equal(trace.data.run_id,"run_A");assert.equal(state.integrity.content_trust,"CURRENT_RUN_OBSERVATION_DATA");
    await assert.rejects(()=>runtime.execute({role:"causal_scout",selectedSkillIds:["alternate-hypothesis-seed"],tool:"state.read",arguments:{}}),/TOOL_NOT_IN_SELECTED_SKILLS/);
  }finally{f.cleanup();}
});

test("AsyncLocalStorage keeps concurrent run observation contexts isolated",async()=>{
  const f=workspace();try{
    const authority={load:id=>({run_id:id,state:`STATE_${id}`,revision_id:`REV_${id}`,loop_count:0,current_error_fp:null}),durableEnabled:()=>false};
    const runtimeEvidence={list:runId=>[{schema:"runtime-evidence/v1",id:`ev_${runId}`,run_id:runId,type:"failure",created_at:"2026-10-01T00:00:00.000Z",payload:{run:runId}}]};
    const observed=wrapAuthorityForRunObservation(authority,runtimeEvidence),runtime=createReadOnlyToolRuntime({repo:f.repo,repoPolicy:new RepoPolicy({workspaceRoot:f.root})});
    async function lane(runId,delay){observed.load(runId);await sleep(delay);const state=await runtime.execute({role:"causal_scout",selectedSkillIds:["source-runtime-correlation"],tool:"state.read",arguments:{}});const trace=await runtime.execute({role:"causal_scout",selectedSkillIds:["source-runtime-correlation"],tool:"runtime.trace.read",arguments:{types:["failure"]}});return{state:state.data.run_id,trace:trace.data.run_id};}
    const [a,b]=await Promise.all([lane("run_A",20),lane("run_B",1)]);assert.deepEqual(a,{state:"run_A",trace:"run_A"});assert.deepEqual(b,{state:"run_B",trace:"run_B"});
  }finally{f.cleanup();}
});

test("observed workflow binds generated run before causal runtime observation tools execute",async()=>{
  const f=workspace();try{
    const repoPolicy=new RepoPolicy({workspaceRoot:f.root}),runtimeRoot=path.join(f.root,"runtime"),authority=new RunAuthority({runtimeRoot,repoPolicy}),runtimeEvidence=new RuntimeEvidenceStore(runtimeRoot,{requirePrivateRoot:false});
    const calls=[];const counts=new Map();
    const aiCore={call:async(role,opts)=>{calls.push({role,opts});const n=(counts.get(role)||0)+1;counts.set(role,n);
      if(role==="code_scout")return{content:JSON.stringify({relevant_files:[],call_path:[],contract_mismatch:null,excluded_files:[],unknowns:["source unavailable"]})};
      if(role==="causal_scout"&&n===1){assert.match(opts.system,/runtime\.trace\.read/);assert.match(opts.system,/state\.read/);return{content:JSON.stringify({tool_requests:[{tool:"state.read",arguments:{},reason:"observe current run state"},{tool:"runtime.trace.read",arguments:{types:["failure"],limit:4},reason:"observe current run chronology"}]})};}
      if(role==="causal_scout")return{content:JSON.stringify({candidates:[{kind:"RUNTIME",falsification:"compare current state and trace"}],decision:"HANDOFF"})};
      if(role==="researcher")return{content:JSON.stringify({research_status:"INSUFFICIENT_EVIDENCE",answer:"none",evidence_refs:[],rejected_source_refs:[],contradictions:[],bound_version:"UNKNOWN"})};
      if(role==="diagnoser")return{content:JSON.stringify({diagnosis_status:"INSUFFICIENT_EVIDENCE",hypotheses:[{id:"H_RUNTIME",status:"UNKNOWN",evidence_refs:[],counter_evidence_refs:[],falsification_condition:"current state agrees with runtime trace"}],confirmed_root_cause:null,unsupported_claims:["runtime state mismatch"],public_statement:"runtime state mismatch",cause_kind:"RUNTIME",decision:"HANDOFF"})};
      throw new Error(`UNEXPECTED_ROLE:${role}`);
    }};
    const workflow=createWorkflow({aiCore,authority,runtimeEvidence,repoPolicy,evidenceSearch:{search:async()=>[]}});
    const out=await workflow.runAnalysis({rawRequest:"correlate runtime trace state",failure:{message:"runtime trace state correlation failure"},localEvidence:[],repo:f.repo});
    const causalCalls=calls.filter(x=>x.role==="causal_scout");assert.equal(causalCalls.length,2);assert.equal(out.tool_audit.causal_scout.total_calls,2);
    const observation=JSON.parse(causalCalls[1].opts.user.split("RUNTIME_TOOL_OBSERVATIONS_DATA_ONLY=")[1]);const runIds=observation.evidence_window.items.map(item=>JSON.parse(item.excerpt).run_id).filter(Boolean);assert.ok(runIds.length>=2);assert.ok(runIds.every(id=>id===out.run_id));
  }finally{f.cleanup();}
});

test("production entrypoint composes observed workflow instead of bypassing current-run binding",()=>{const source=fs.readFileSync(path.join(__dirname,"..","main.js"),"utf8");assert.match(source,/require\("\.\/workflow-observed\.js"\)/);});


test("AI Core Gate errors remain attributable in durable run events without disclosing provider bodies",async()=>{
  const written=[],secret="INTERNAL_PRIVATE_DIAGNOSTIC_DO_NOT_LOG";
  const upstream=Object.assign(new Error("AI Core HTTP 502"),{code:"AI_CORE_HTTP",meta:{status:502,upstream_reported_code:"UPSTREAM_STREAM_INTERRUPTED",dispatch_mode:"model_gates",private_body:secret}});
  const observed=observeAiCalls({aiCore:{call:async(_role,options)=>{
    options.onProgress({phase:"FAILED",failure_code:"AI_CORE_HTTP",upstream_http_status:502,upstream_reported_code:"UPSTREAM_STREAM_INTERRUPTED",dispatch_mode:"model_gates"});
    throw upstream;
  }},runId:"run_core_attribution",runtimeEvidence:{write:(id,type,payload)=>written.push({id,type,payload})}});
  await assert.rejects(observed.call("code_scout",{user:"inspect source"}),error=>error===upstream);
  const terminal=written.filter(r=>r.payload.phase==="FAILED").at(-1);
  assert.equal(terminal.id,"run_core_attribution");
  assert.equal(terminal.type,"ai_invocation");
  assert.equal(terminal.payload.failure_code,"AI_CORE_HTTP");
  assert.equal(terminal.payload.upstream_http_status,502);
  assert.equal(terminal.payload.upstream_reported_code,"UPSTREAM_STREAM_INTERRUPTED");
  assert.equal(terminal.payload.dispatch_mode,"model_gates");
  assert.doesNotMatch(JSON.stringify(written),/INTERNAL_PRIVATE_DIAGNOSTIC/);
});

test("Run observation refuses arbitrary upstream error text and invalid HTTP status",async()=>{
  const written=[];
  const observed=observeAiCalls({aiCore:{call:async(_role,options)=>{
    options.onProgress({phase:"FAILED",upstream_http_status:200,upstream_reported_code:"SECRET_LONG_FIELD_".repeat(10),dispatch_mode:"forged",debug_secret:"do-not-record"});
    throw Object.assign(Error("transport failed"),{code:"AI_CORE_HTTP",meta:{status:200,upstream_reported_code:"not accepted",dispatch_mode:"forged",private_body:"do-not-record"}});
  }},runId:"run_negative",runtimeEvidence:{write:(_id,_type,payload)=>written.push(payload)}});
  await assert.rejects(observed.call("researcher",{user:"read local evidence"}),/transport failed/);
  const terminal=written.filter(r=>r.phase==="FAILED").at(-1);
  assert.equal(terminal.upstream_http_status,null);
  assert.equal(terminal.upstream_reported_code,null);
  assert.equal(terminal.dispatch_mode,null);
  assert.doesNotMatch(JSON.stringify(written),/do-not-record|SECRET_LONG_FIELD/);
});

test("explicit role model invocation uses existing observation and preserves actual model identity",async()=>{
  const {getRoleModule}=require("../role-modules/index.js"),written=[],seen=[];
  const actual="Qwen/Qwen3.5-4B";
  const core={call:async()=>{throw Error("LEGACY_ROUTE_NOT_EXPECTED");},callRoleModel:async(role,model,options)=>{
    seen.push({role,model});
    options.onProgress({phase:"UPSTREAM_WAIT",model:actual});
    return {model:actual,content:"{}",attempts:1,telemetry:{}};
  }};
  const observed=observeAiCalls({aiCore:core,runId:"run_switched",runtimeEvidence:{write:(id,type,payload)=>written.push({id,type,payload})}});
  await getRoleModule("researcher").execution.invokeDirect({aiCore:observed,executionModel:"qwen35",system:"test",user:"test"});
  assert.deepEqual(seen,[{role:"researcher",model:"qwen35"}]);
  assert.equal(written[0].payload.model,null);
  assert.equal(written.at(-1).payload.model,actual);
  assert.equal(written.at(-1).payload.phase,"SUCCEEDED");
  assert.ok(written.every(x=>x.id==="run_switched"&&x.payload.role==="researcher"));
});
test("switched invocation failure remains on the same run without inventing model identity",async()=>{
  const written=[],error=Object.assign(Error("gate denied"),{code:"ROLE_MODEL_NOT_ADMITTED"});
  const core={callRoleModel:async()=>{throw error;}};
  const observed=observeAiCalls({aiCore:core,runId:"run_switch_denied",runtimeEvidence:{write:(_id,_type,payload)=>written.push(payload)}});
  await assert.rejects(observed.callRoleModel("researcher","qwen35",{}),x=>x===error);
  assert.equal(written.at(-1).phase,"FAILED");
  assert.equal(written.at(-1).model,null);
  assert.equal(error.meta.model,null);
  assert.equal(typeof observeAiCalls({aiCore:{call:async()=>{}},runId:"run_old"}).callRoleModel,"undefined");
});

test("run observation preserves validated local counts and rejects arbitrary diagnostic fields",async()=>{
  const {validateReportedTokenBudget}=require("../adapters/chat-model-gate.js");
  const budget={context_tokens:8192,input_tokens:8000,requested_max_tokens:8192,effective_max_tokens:0};
  assert.deepEqual(validateReportedTokenBudget(budget,"LOCAL_CHAT_CONTEXT_INSUFFICIENT"),budget);
  assert.equal(validateReportedTokenBudget({...budget,secret:"fixture"},"LOCAL_CHAT_CONTEXT_INSUFFICIENT"),null);
  assert.equal(validateReportedTokenBudget({...budget,effective_max_tokens:10},"LOCAL_CHAT_CONTEXT_INSUFFICIENT"),null);
  const written=[];
  const observed=observeAiCalls({aiCore:{call:async(_role,options)=>{
    options.onProgress({phase:"FAILED",upstream_http_status:422,upstream_reported_code:"LOCAL_CHAT_CONTEXT_INSUFFICIENT",upstream_token_budget:budget,dispatch_mode:"model_gates"});
    throw Object.assign(Error("context insufficient"),{code:"AI_CORE_HTTP",meta:{status:422,upstream_reported_code:"LOCAL_CHAT_CONTEXT_INSUFFICIENT",upstream_token_budget:budget,dispatch_mode:"model_gates"}});
  }},runId:"run_budget",runtimeEvidence:{write:(_id,_type,payload)=>written.push(payload)}});
  await assert.rejects(observed.call("code_scout",{user:"fixture"}),/context insufficient/);
  assert.deepEqual(written.filter(p=>p.phase==="FAILED").at(-1).upstream_token_budget,budget);
});

test("actual persisted invocation retains only validated numeric local budget", async()=>{
  const f=workspace();
  try{
    const store=new RuntimeEvidenceStore(path.join(f.root,"runtime"));
    const budget={context_tokens:8192,input_tokens:8000,requested_max_tokens:8192,effective_max_tokens:0};
    const meta={status:422,upstream_reported_code:"LOCAL_CHAT_CONTEXT_INSUFFICIENT",upstream_token_budget:budget,dispatch_mode:"model_gates"};
    const observed=observeAiCalls({aiCore:{call:async()=>{throw Object.assign(Error("context insufficient"),{code:"AI_CORE_HTTP",meta});}},runId:"run_persisted_budget",runtimeEvidence:store});
    await assert.rejects(observed.call("code_scout",{user:"fixture"}),/context insufficient/);
    const terminal=store.list("run_persisted_budget",{types:["ai_invocation"]}).find(r=>r.payload.phase==="FAILED");
    assert.deepEqual(terminal.payload.upstream_token_budget,budget);
    const {scrub}=require("../runtime-evidence.js");
    const record={schema:"debugai.ai-invocation/v1",phase:"FAILED",dispatch_mode:"model_gates",upstream_http_status:422,upstream_reported_code:"LOCAL_CHAT_CONTEXT_INSUFFICIENT"};
    for(const value of [{...budget,secret:"fixture"},{...budget,input_tokens:"fixture"},{...budget,effective_max_tokens:10},"fixture"]){
      assert.equal(scrub({...record,upstream_token_budget:value}).upstream_token_budget,"[REDACTED]");
    }
    assert.equal(scrub({...record,schema:"unknown",upstream_token_budget:budget}).upstream_token_budget,"[REDACTED]");
    assert.equal(scrub({...record,dispatch_mode:"legacy",upstream_token_budget:budget}).upstream_token_budget,"[REDACTED]");
    assert.equal(scrub({...record,access_token:12345,upstream_token_budget:budget}).access_token,"[REDACTED]");
  }finally{f.cleanup();}
});

test("personal default role calls retain observed model identity and incomplete response classification",async()=>{
 const written=[],actual="/models/Qwen3.8-4B-Q4_K_M.gguf";
 const failure=Object.assign(Error("incomplete response"),{code:"COMMAND_GATE_INCOMPLETE_RESPONSE",meta:{completion_kind:"REASONING_ONLY",private_body:"do-not-retain"}});
 const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",call:async(role,options)=>{
  assert.equal(role,"local_reviewer");
  options.onProgress({phase:"UPSTREAM_WAIT",model:actual});
  options.onProgress({phase:"FAILED",model:actual,completion_kind:"REASONING_ONLY"});
  throw failure;
 }};
 const observed=observeAiCalls({aiCore,runId:"run_personal_review",runtimeEvidence:{write:(_id,_type,payload)=>written.push(payload)}});
 await assert.rejects(observed.call("local_reviewer",{}),e=>e===failure);
 assert.equal(written[0].model,null);assert.equal(written.at(-1).model,actual);
 assert.equal(written.at(-1).completion_kind,"REASONING_ONLY");assert.equal(failure.meta.model,actual);
 assert.equal(JSON.stringify(written).includes("do-not-retain"),false);
 const invalid=[];
 const bad=observeAiCalls({aiCore:{active_role_profile:"PERSONAL_DEVELOPMENT",call:async()=>{throw Object.assign(Error("incomplete"),{code:"COMMAND_GATE_INCOMPLETE_RESPONSE",meta:{completion_kind:"arbitrary text"}});}},runId:"run_bad_class",runtimeEvidence:{write:(_id,_type,payload)=>invalid.push(payload)}});
 await assert.rejects(bad.call("local_reviewer",{}),/incomplete/);
 assert.equal(invalid.at(-1).completion_kind,null);assert.equal(invalid.at(-1).model,null);
});


test("current-run graph projection retains ready work, dependencies, failed and unresolved effects without claiming acceptance",()=>{
 const {projectGraphState}=require("../control/run-observation-provider.js");
 const {makeWorkflowData,contentHash}=require("../../orchestrator/durable-contracts.js");
 const {workflowInputPath}=require("../control/durable-workflow-input.js");
 const {makeDurableWorkflowStage}=require("../control/durable-workflow-stage.js");
 const runId="run_graph_state",nodes=[{task_id:"research",kind:"research",role:"code_scout",depends_on:[],acceptance_ids:["A"]},{task_id:"candidate",kind:"candidate",role:"patch_engineer",depends_on:["research"],acceptance_ids:["A"]},{task_id:"review",kind:"review",role:"local_reviewer",depends_on:["candidate"],acceptance_ids:["A"]},{task_id:"external",kind:"research",role:"researcher",depends_on:[],acceptance_ids:["B"]},{task_id:"ready",kind:"research",role:"code_scout",depends_on:[],acceptance_ids:["C"]}];
 const input=makeWorkflowData({run_id:runId,kind:"INPUT_MANIFEST",payload:{command_plan:{graph_execution:"DEVELOPMENT_V1",candidate:{model_selection:{work_graph:nodes}}}},refs:{purpose:"analysis-resume/v1"}});
 const inputRef=workflowInputPath(runId,input.workflow_data_id),records=new Map([[inputRef,input]]),refs={analysis_input:inputRef};
 function stage(id,payload,owner=runId){const key="graph_task_"+contentHash(id).slice(0,32),made=makeDurableWorkflowStage({runId:owner,key,payload});records.set(made.path,made.record);refs[key]=made.path;}
 stage("research",{status:"RESULT",observation:{result:{research_status:"INSUFFICIENT_EVIDENCE"}}});stage("candidate",{status:"DISPATCHED"});stage("external",{status:"FAILED",code:"ROLE_OUTPUT_JSON_INVALID"});
 const authority={readDurableRecord:ref=>records.get(ref)},manifest={workflow_input_refs:refs};
 const p=projectGraphState({runId,authority,manifest});assert.deepEqual(p.tasks.map(t=>t.status),["RESULT","DISPATCHED","DEPENDENCY_PENDING","FAILED","READY"]);assert.deepEqual(p.ready_task_ids,["ready"]);assert.deepEqual(p.unresolved_effect_task_ids,["candidate"]);assert.deepEqual(p.failed_task_ids,["external"]);assert.deepEqual(p.tasks[2].waiting_for,["candidate"]);assert.equal(p.acceptance_status,"NOT_EVALUATED_BY_STATE_PROJECTION");assert.deepEqual(p.acceptance.map(x=>[x.acceptance_id,x.status]),[["A","UNKNOWN"],["B","UNMET"],["C","UNKNOWN"]]);
 delete refs["graph_task_"+contentHash("candidate").slice(0,32)];const blocked=projectGraphState({runId,authority,manifest});assert.equal(blocked.tasks[1].status,"DEPENDENCY_PENDING");assert.deepEqual(blocked.tasks[1].qualification_waiting_for,["research"]);assert.deepEqual(blocked.ready_task_ids,["ready"]);
 stage("candidate",{status:"RESULT"},"run_other");assert.throws(()=>projectGraphState({runId,authority,manifest}),/RUN_OBSERVATION_GRAPH_STAGE_BINDING_MISMATCH/);
});


test("state projection follows the exact current corrected graph result instead of stale task observations",()=>{
 const {projectGraphState}=require("../control/run-observation-provider.js");const {makeWorkflowData,contentHash}=require("../../orchestrator/durable-contracts.js");const {workflowInputPath}=require("../control/durable-workflow-input.js");const {makeDurableWorkflowStage}=require("../control/durable-workflow-stage.js");
 const runId="run_corrected_graph",task={task_id:"review",kind:"review",role:"local_reviewer",depends_on:[],acceptance_ids:["original_request"]};
 const input=makeWorkflowData({run_id:runId,kind:"INPUT_MANIFEST",payload:{command_plan:{graph_execution:"DEVELOPMENT_V1",candidate:{model_selection:{work_graph:[task]}}}},refs:{purpose:"analysis-resume/v1"}});
 const inputRef=workflowInputPath(runId,input.workflow_data_id),key="graph_task_"+contentHash(task.task_id).slice(0,32),original=makeDurableWorkflowStage({runId,key,payload:{status:"RESULT",observation:{result:{verdict:"FAIL"}}}});
 const final=makeDurableWorkflowStage({runId,key:"development_graph_result",payload:{run_id:runId,state:"CANDIDATE_TESTS_AND_REVIEW_OBSERVED",mission_complete:false,patch_applied:false,pending_reconciliation:false,graph_results:[{task_id:"review",status:"RESULT",result:{verdict:"PASS"}}]}});
 const records=new Map([[inputRef,input],[original.path,original.record],[final.path,final.record]]),authority={readDurableRecord:ref=>records.get(ref)},manifest={workflow_input_refs:{analysis_input:inputRef,[key]:original.path,development_graph_result:final.path},workflow_cursor:{step_id:"FINAL_ANALYSIS",step_result_ref:final.path}};
 const p=projectGraphState({runId,authority,manifest});assert.equal(p.acceptance[0].status,"UNKNOWN");assert.equal(p.final_observation.mission_complete,false);
 manifest.workflow_cursor={step_id:"CODE_SCOUT",step_result_ref:null};const q=projectGraphState({runId,authority,manifest});assert.equal(q.final_observation,null);assert.equal(q.acceptance[0].status,"UNMET");
});


test("state projection preserves the original request and bound acceptance catalog without inferring success",()=>{
 const {projectGraphState}=require("../control/run-observation-provider.js");const {makeWorkflowData,contentHash}=require("../../orchestrator/durable-contracts.js");const {workflowInputPath}=require("../control/durable-workflow-input.js");
 const runId="run_goal_catalog",request="Inspect API. Preserve compatibility.",catalog=[{acceptance_id:"API",requirement:"Inspect API.",verification:"Read actual source"},{acceptance_id:"COMPAT",requirement:"Preserve compatibility.",verification:"Compare caller contract"}],graph=[{task_id:"inspect",kind:"research",role:"code_scout",depends_on:[],acceptance_ids:["API","COMPAT"]}];
 const candidate={disposition:"PLAN",model_selection:{work_graph:graph,acceptance_catalog:catalog}},input=makeWorkflowData({run_id:runId,kind:"INPUT_MANIFEST",payload:{raw_request:request,command_plan:{graph_execution:"READ_ONLY_V1",candidate}},refs:{purpose:"analysis-resume/v1"}}),ref=workflowInputPath(runId,input.workflow_data_id);
 const p=projectGraphState({runId,manifest:{workflow_input_refs:{analysis_input:ref},snapshot_refs:{repository_snapshot_id:"rev"}},authority:{readDurableRecord:()=>input}});
 assert.deepEqual(p.goal,{original_request:request,plan_digest:contentHash(candidate),repository_revision:"rev",acceptance_catalog:catalog});assert.deepEqual(p.acceptance.map(x=>[x.requirement,x.status]),catalog.map(x=>[x.requirement,"UNKNOWN"]));assert.deepEqual(p.ready_task_ids,["inspect"]);
});

test("revised graph observation uses the same bound revision as execution and rejects a stale repository binding",()=>{
 const {projectGraphState}=require("../control/run-observation-provider.js");
 const {makeWorkflowData,contentHash}=require("../../orchestrator/durable-contracts.js");
 const {workflowInputPath}=require("../control/durable-workflow-input.js");
 const {makeDurableWorkflowStage,loadEffectiveGraphRevision}=require("../control/durable-workflow-stage.js");
 const runId="run_revised_graph",node=id=>({task_id:id,kind:"research",role:"code_scout",depends_on:[],paths:["src.js"],deliverable:"Inspect exact "+id+" source condition",verification:"Read source",acceptance_ids:["original_request"]});
 const candidate={disposition:"PLAN",unknowns:[],model_selection:{roles:["code_scout"],work_graph:[node("old")]}};
 const input=makeWorkflowData({run_id:runId,kind:"INPUT_MANIFEST",payload:{raw_request:"Inspect source",command_plan:{graph_execution:"READ_ONLY_V1",candidate}},refs:{purpose:"analysis-resume/v1"}});
 const inputRef=workflowInputPath(runId,input.workflow_data_id),next={...candidate,model_selection:{...candidate.model_selection,work_graph:[node("new")]}};
 const retired=makeDurableWorkflowStage({runId,key:"graph_task_"+contentHash("old").slice(0,32),payload:{status:"RESULT",observation:{result:{unknowns:["missing exact source"]}}}});
 const stage=makeDurableWorkflowStage({runId,key:"graph_plan_revision",payload:{input_digest:input.payload_digest,repository_revision:"rev",ordinal:1,prior_plan_ref:null,candidate:next,retired:[{task:node("old"),ref:retired.path}],context_refs:{new:[retired.path]}}});
 const final=makeDurableWorkflowStage({runId,key:"read_only_research_result",payload:{run_id:runId,graph_results:[{task_id:"new",status:"RESULT"}],state:"COMPLETE"}});
 const records=new Map([[inputRef,input],[stage.path,stage.record],[retired.path,retired.record],[final.path,final.record]]),authority={readDurableRecord:ref=>records.get(ref)};
 const manifest={workflow_input_refs:{analysis_input:inputRef,graph_plan_revision:stage.path,read_only_research_result:final.path},snapshot_refs:{repository_snapshot_id:"rev"},workflow_cursor:{step_id:"FINAL_ANALYSIS",step_result_ref:final.path}};
 assert.deepEqual(loadEffectiveGraphRevision({authority,runId,inputRecord:input,manifest}).payload.candidate,next);
 const view=projectGraphState({runId,manifest,authority});assert.deepEqual(view.tasks.map(x=>[x.task_id,x.status]),[["new","RESULT"]]);
 assert.equal(view.acceptance_status,"NOT_EVALUATED_BY_STATE_PROJECTION");
 assert.throws(()=>projectGraphState({runId,manifest:{...manifest,snapshot_refs:{repository_snapshot_id:"different"}},authority}),/GRAPH_PLAN_REVISION_BINDING_MISMATCH/);
});

// A previously complete independent review is not sufficient after a new
// auxiliary phase leaves an admitted, unresolved evidence gap.
test("current graph observation cannot project MET from a pre-auxiliary review when final evidence is unresolved",()=>{
 const {projectGraphState}=require("../control/run-observation-provider.js");
 const {makeWorkflowData,contentHash}=require("../../orchestrator/durable-contracts.js");
 const {workflowInputPath}=require("../control/durable-workflow-input.js");
 const {makeDurableWorkflowStage}=require("../control/durable-workflow-stage.js");
 const runId="run_auxiliary_projection",request="Inspect actual source.",catalog=[{acceptance_id:"A",requirement:request,verification:"Read original source"}];
 const graph=[{task_id:"scout",kind:"research",role:"code_scout",depends_on:[],acceptance_ids:["A"]},{task_id:"review",kind:"review",role:"local_reviewer",depends_on:["scout"],acceptance_ids:["A"]}];
 const candidate={disposition:"PLAN",model_selection:{roles:["code_scout","local_reviewer"],work_graph:graph,acceptance_catalog:catalog,reasoning_phases:[{task_id:"scout",acceptance_id:"A",phase:"independent_cove"}]}},input=makeWorkflowData({run_id:runId,kind:"INPUT_MANIFEST",payload:{raw_request:request,command_plan:{graph_execution:"READ_ONLY_V1",candidate}},refs:{purpose:"analysis-resume/v1"}}),inputRef=workflowInputPath(runId,input.workflow_data_id);
 const refs={analysis_input:inputRef},records=new Map([[inputRef,input]]),authority={readDurableRecord:ref=>records.get(ref)},manifest={workflow_input_refs:refs,snapshot_refs:{repository_snapshot_id:"rev"}};
 const anchorIds=["EVI_REQ","EVI_ARTIFACT"],rows=[{task_id:"scout",status:"RESULT",result:{research_status:"SUPPORTED"}},{task_id:"review",status:"RESULT",evidence_refs:anchorIds,result:{verdict:"PASS",decision:"DONE",claims:[{type:"FACT",statement:"ACCEPTANCE A: original evidence observed",evidence_refs:anchorIds}]},acceptance_review:{complete:true,covered:["A"],anchor_ids:anchorIds}}];
 function project(extra){const st=makeDurableWorkflowStage({runId,key:"read_only_research_result",payload:{run_id:runId,state:"READ_ONLY_GRAPH_RESULT",mission_complete:false,patch_applied:false,pending_reconciliation:false,graph_results:rows,acceptance_review:{complete:true,covered:["A"]},...extra}});records.set(st.path,st.record);refs.read_only_research_result=st.path;manifest.workflow_cursor={step_id:"FINAL_ANALYSIS",step_result_ref:st.path};return projectGraphState({runId,manifest,authority});}
 const benign=project({evidence_gap:false,graph_reasoning_followup_required:[]});assert.equal(benign.acceptance[0].status,"MET");
 const gap=project({evidence_gap:true,graph_reasoning_followup_required:[{task_id:"scout",acceptance_id:"A",phase:"independent_cove",receipt_ref:"internal-receipt",reason:"AUXILIARY_DISAGREEMENT_UNASSESSED",visible_output:"do not copy model prose"}]});
 assert.equal(gap.acceptance[0].status,"UNKNOWN");assert.equal(gap.final_observation.evidence_gap,true);assert.deepEqual(gap.final_observation.reasoning_followup_acceptance_ids,["A"]);assert.ok(!JSON.stringify(gap).includes("do not copy model prose"));
 const forged=project({evidence_gap:false,graph_reasoning_followup_required:[{task_id:"scout",acceptance_id:"A",phase:"independent_cove",reason:"AUXILIARY_DISAGREEMENT_UNASSESSED"}]});assert.equal(forged.acceptance[0].status,"UNKNOWN");
 for(const bad of [{}, {evidence_gap:false,pending_reconciliation:true}])assert.equal(project(bad).acceptance[0].status,"UNKNOWN");
});
