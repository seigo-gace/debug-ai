"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const {createWorkflow} = require("../workflow.js");
function workflow(authority,routeBinding=null) {
  return createWorkflow({aiCore:{local_role_route_binding:routeBinding,call:async()=>{throw new Error("MODEL_DISPATCH_UNEXPECTED");}},authority});
}
test("blocked recovery is explicit, rejects arbitrary or malformed authorization without any dispatch",async()=>{
  const w=workflow({durableEnabled:()=>true,loadDurable:()=>{throw new Error("STATE_READ_UNEXPECTED");}});
  await assert.rejects(w.resumeAnalysis({runId:"run_fixture",recovery:{}}),/BLOCKED_RECOVERY_CONTRACT_INVALID/);
  await assert.rejects(w.resumeAnalysis({runId:"run_fixture",recovery:{expected_generation:1,expected_step:"CAUSAL_SCOUT",failure_code:"AI_CORE_TIMEOUT",extra:true}}),/BLOCKED_RECOVERY_CONTRACT_INVALID/);
});
test("recovery never bypasses a cancellation tombstone",async()=>{
  const authority={durableEnabled:()=>true,loadDurable:()=>({state:{job_status:"BLOCKED",generation:3},manifest:{cancellation:{reason:"cancelled"},workflow_cursor:{step_id:"CAUSAL_SCOUT",step_phase:"BLOCKED"}}})};
  await assert.rejects(workflow(authority).resumeAnalysis({runId:"run_fixture",recovery:{expected_generation:3,expected_step:"CAUSAL_SCOUT",failure_code:"AI_CORE_TIMEOUT"}}),/RUN_CANCELLED/);
});
test("generation/step mismatch rejects recovery before durable mutation",async()=>{
  let mutations=0;
  const authority={durableEnabled:()=>true,loadDurable:()=>({state:{job_status:"BLOCKED",generation:3},manifest:{cancellation:null,workflow_cursor:{step_id:"CAUSAL_SCOUT",step_phase:"BLOCKED"}}}),bumpDurableEpoch:async()=>{mutations++;}};
  await assert.rejects(workflow(authority).resumeAnalysis({runId:"run_fixture",recovery:{expected_generation:2,expected_step:"CAUSAL_SCOUT",failure_code:"AI_CORE_TIMEOUT"}}),/BLOCKED_RECOVERY_STATE_MISMATCH/);
  assert.equal(mutations,0);
});

test("qualified timeout proposes one epoch-fenced causal-only rearm while retaining failure evidence",async()=>{
  const {makeDurableWorkflowStage}=require("../control/durable-workflow-stage.js");
  const record=makeDurableWorkflowStage({runId:"run_fixture",key:"last_execution_failure",payload:{code:"AI_CORE_TIMEOUT",role:"causal_scout",failed_at:123}});
  const {makeDurableAnalysisInput}=require("../control/durable-workflow-input.js");
  const input=makeDurableAnalysisInput({runId:"run_fixture",rawRequest:"diagnose the recorded timeout"});
  let proposed=null;
  const authority={
    durableEnabled:()=>true,
    loadDurable:()=>({state:{job_status:"BLOCKED",generation:3},manifest:{
      cancellation:null,policy_refs:{},
      workflow_cursor:{step_id:"CAUSAL_SCOUT",step_phase:"BLOCKED"},
      workflow_input_refs:{last_execution_failure:record.path,analysis_input:input.path}
    }}),
    readDurableRecord:(ref)=>{if(ref===record.path)return record.record;if(ref===input.path)return input.record;throw new Error("UNEXPECTED_RECORD_READ");},
    bumpDurableEpoch:async p=>{proposed=p;throw new Error("TEST_STOP_BEFORE_MUTATION");}
  };
  await assert.rejects(workflow(authority).resumeAnalysis({runId:"run_fixture",recovery:{
    expected_generation:3,expected_step:"CAUSAL_SCOUT",failure_code:"AI_CORE_TIMEOUT"
  }}),/TEST_STOP_BEFORE_MUTATION/);
  assert.equal(proposed.runId,"run_fixture");
  assert.equal(proposed.manifestPatch.job.status,"RUNNING");
  assert.equal(proposed.manifestPatch.workflow_cursor.step_phase,"PENDING");
  assert.equal(proposed.manifestPatch.policy_refs.g3_causal_manual_recovery_used,true);
  assert.equal(proposed.runStatePatch.job_status,"RUNNING");
  assert.equal(Object.hasOwn(proposed.manifestPatch,"workflow_input_refs"),false);
});
test("recovery denies replay marker even when original failure is authentic",async()=>{
  const {makeDurableWorkflowStage}=require("../control/durable-workflow-stage.js");
  const record=makeDurableWorkflowStage({runId:"run_fixture",key:"last_execution_failure",payload:{code:"AI_CORE_TIMEOUT"}});
  const authority={durableEnabled:()=>true,loadDurable:()=>({state:{job_status:"BLOCKED",generation:3},manifest:{
    cancellation:null,policy_refs:{g3_causal_manual_recovery_used:true},
    workflow_cursor:{step_id:"CAUSAL_SCOUT",step_phase:"BLOCKED"},
    workflow_input_refs:{last_execution_failure:record.path}
  }}),readDurableRecord:()=>record.record,bumpDurableEpoch:()=>{throw new Error("MUTATION_MUST_NOT_HAPPEN");}};
  await assert.rejects(workflow(authority).resumeAnalysis({runId:"run_fixture",recovery:{
    expected_generation:3,expected_step:"CAUSAL_SCOUT",failure_code:"AI_CORE_TIMEOUT"
  }}),/BLOCKED_RECOVERY_EVIDENCE_DENIED/);
});

function codeScoutRecoveryFixture({failure={},policy={},profile="QWEN_CODER",routeBinding="a".repeat(64)}={}) {
  const {makeDurableWorkflowStage}=require("../control/durable-workflow-stage.js");
  const {makeDurableAnalysisInput}=require("../control/durable-workflow-input.js");
  const record=makeDurableWorkflowStage({runId:"run_fixture",key:"last_execution_failure",payload:{
    code:"AI_CORE_HTTP",role:"code_scout",upstream_http_status:400,dispatch_mode:"model_gates",upstream_reported_code:null,...failure
  }});
  const input=makeDurableAnalysisInput({runId:"run_fixture",rawRequest:"repair the original defect",executionProfile:profile,executionRouteBinding:profile?routeBinding:null});
  let proposed=null;
  const authority={
    durableEnabled:()=>true,
    loadDurable:()=>({state:{job_status:"BLOCKED",generation:3},manifest:{
      cancellation:null,policy_refs:policy,workflow_cursor:{step_id:"CODE_SCOUT",step_phase:"BLOCKED"},
      workflow_input_refs:{last_execution_failure:record.path,analysis_input:input.path}
    }}),
    readDurableRecord:ref=>{if(ref===record.path)return record.record;if(ref===input.path)return input.record;throw new Error("UNEXPECTED_RECORD_READ");},
    bumpDurableEpoch:async p=>{proposed=p;throw new Error("TEST_STOP_BEFORE_MUTATION");}
  };
  return {authority,recovery:{expected_generation:3,expected_step:"CODE_SCOUT",failure_code:"AI_CORE_HTTP"},proposed:()=>proposed,routeBinding};
}
test("blocked status identifies HTTP400 recovery evidence without dispatch or mutation",()=>{
  for(const [variant,binding,reason] of [
    [{policy:{g3_code_scout_manual_recovery_used:true}},null,"RECOVERY_ALREADY_USED"],
    [{profile:null},null,"EXECUTION_PROFILE_NOT_ELIGIBLE"],
    [{failure:{upstream_reported_code:"AUTH_REQUIRED"}},null,"FAILURE_EVIDENCE_NOT_ELIGIBLE"],
    [{},"b".repeat(64),"EXECUTION_ROUTE_NOT_ELIGIBLE"],
    [{},null,"EVIDENCE_ELIGIBLE_REMAINING_GUARDS_REQUIRED"]
  ]){
    const f=codeScoutRecoveryFixture(variant);
    f.authority.load=()=>({run_id:"run_fixture",state:"BLOCKED"});
    const evidence=workflow(f.authority,binding||f.routeBinding).status("run_fixture").durable.blocked_recovery_evidence;
    assert.deepEqual(evidence,{generation:3,reason,scope:"EVIDENCE_ONLY_NOT_RESUME_AUTHORIZATION"});
    assert.equal(f.proposed(),null);
  }
});
test("Code Scout HTTP 400 after input repair permits one explicit fenced same-run recovery retaining evidence",async()=>{
  const f=codeScoutRecoveryFixture();
  await assert.rejects(workflow(f.authority,f.routeBinding).resumeAnalysis({runId:"run_fixture",recovery:f.recovery}),/TEST_STOP_BEFORE_MUTATION/);
  const p=f.proposed();
  assert.equal(p.runId,"run_fixture");
  assert.equal(p.expectedGeneration,3);
  assert.deepEqual(p.manifestPatch.workflow_cursor,{step_phase:"PENDING"});
  assert.equal(p.manifestPatch.policy_refs.g3_code_scout_manual_recovery_used,true);
  assert.equal(p.manifestPatch.policy_refs.g3_code_scout_manual_recovery_from_generation,3);
  assert.equal(Object.hasOwn(p.manifestPatch,"workflow_input_refs"),false);
});
test("Code Scout recovery does not retry gate denial, other status, role, legacy route, or previous recovery",async()=>{
  for(const variant of [
    {failure:{upstream_http_status:403}}, {failure:{upstream_http_status:429}},
    {failure:{upstream_http_status:500}}, {failure:{upstream_reported_code:"AUTH_REQUIRED"}},
    {failure:{role:"causal_scout"}}, {failure:{dispatch_mode:"legacy"}},
    {policy:{g3_code_scout_manual_recovery_used:true}}, {profile:null}
  ]){
    const f=codeScoutRecoveryFixture(variant);
    await assert.rejects(workflow(f.authority,f.routeBinding).resumeAnalysis({runId:"run_fixture",recovery:f.recovery}),/BLOCKED_RECOVERY_EVIDENCE_DENIED/);
    assert.equal(f.proposed(),null);
  }
  const f=codeScoutRecoveryFixture();
  await assert.rejects(workflow(f.authority,"b".repeat(64)).resumeAnalysis({runId:"run_fixture",recovery:f.recovery}),/ROLE_EXECUTION_ROUTE_MISMATCH/);
  assert.equal(f.proposed(),null);
});

test("native pre-scout recovery retains invalidated context and failure and denies downstream or changed-source rebind",async()=>{
  const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
  const {makeDurableWorkflowStage}=require("../control/durable-workflow-stage.js");
  const {makeDurableAnalysisInput}=require("../control/durable-workflow-input.js");
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"scout-refresh-"));
  try{
    fs.writeFileSync(path.join(root,"case.js"),"module.exports=1;\n");
    const route="a".repeat(64),revision="git_"+"b".repeat(64);
    const input=makeDurableAnalysisInput({runId:"run_fixture",rawRequest:"repair original defect",
      executionProfile:"QWEN_CODER",executionRouteBinding:route});
    const frozen=makeDurableWorkflowStage({runId:"run_fixture",key:"scout_input_context",
      payload:{reuse_binding:"c".repeat(64),initial_scope:{repository_revision:revision}}});
    const failure=makeDurableWorkflowStage({runId:"run_fixture",key:"last_execution_failure",
      payload:{code:"SCOUT_INPUT_CONTEXT_BINDING_MISMATCH"}});
    const refs={analysis_input:input.path,scout_input_context:frozen.path,last_execution_failure:failure.path};
    const manifest={cancellation:null,policy_refs:{g3_code_scout_manual_recovery_used:true,g3_code_scout_manual_recovery_from_generation:3},
      workflow_cursor:{step_id:"DETERMINISTIC_VERIFY",step_phase:"BLOCKED"},workflow_input_refs:refs,
      snapshot_refs:{repository_snapshot_id:revision},role_execution_refs:{}};
    let proposed=null,currentRevision=revision;
    const authority={durableEnabled:()=>true,loadDurable:()=>({state:{job_status:"BLOCKED",generation:6,project_dir:root},manifest}),
      readDurableRecord:ref=>{for(const item of [input,frozen,failure])if(item.path===ref)return item.record;throw new Error("UNEXPECTED_RECORD");},
      bumpDurableEpoch:async p=>{proposed=p;throw new Error("TEST_STOP_BEFORE_MUTATION");}};
    const w=createWorkflow({authority,aiCore:{local_role_route_binding:route,call:async()=>{throw new Error("UNEXPECTED_MODEL");}},
      repoPolicy:{assertRepo:p=>p},repositorySnapshot:()=>currentRevision,sandboxVerification:{collect:async()=>{throw new Error("UNEXPECTED_VERIFICATION");}}});
    const request={runId:"run_fixture",recovery:{expected_generation:6,expected_step:"DETERMINISTIC_VERIFY",failure_code:"SCOUT_INPUT_CONTEXT_BINDING_MISMATCH"}};
    await assert.rejects(w.resumeAnalysis(request),/TEST_STOP_BEFORE_MUTATION/);
    assert.equal(proposed.expectedGeneration,6);
    assert.deepEqual(proposed.manifestPatch.workflow_input_refs,{scout_input_context_before_recovery:frozen.path,scout_context_recovery_failure:failure.path});
    assert.equal(proposed.manifestPatch.policy_refs.g3_code_scout_context_refresh.prior_context_ref,frozen.path);
    assert.equal(proposed.manifestPatch.policy_refs.g3_code_scout_context_refresh.input_digest,input.record.payload_digest);
    proposed=null;
    refs.research_context="already-decided";
    await assert.rejects(w.resumeAnalysis(request),/BLOCKED_SCOUT_CONTEXT_REFRESH_DENIED/);
    delete refs.research_context;
    manifest.role_execution_refs={active:{role:"code_scout"}};
    await assert.rejects(w.resumeAnalysis(request),/BLOCKED_SCOUT_CONTEXT_REFRESH_DENIED/);
    manifest.role_execution_refs={};
    currentRevision="git_"+"d".repeat(64);
    await assert.rejects(w.resumeAnalysis(request),/BLOCKED_SCOUT_CONTEXT_REFRESH_DENIED/);
    currentRevision=revision;
    manifest.policy_refs.g3_code_scout_context_refresh={prior_context_ref:frozen.path};
    await assert.rejects(w.resumeAnalysis(request),/BLOCKED_RECOVERY_EVIDENCE_DENIED/);
    assert.equal(proposed,null);
  }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test("Code Scout local deadline recovery preserves prior repair evidence and requires exact native pre-scout scope",async()=>{
  const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
  const {makeDurableWorkflowStage}=require("../control/durable-workflow-stage.js");
  const {makeDurableAnalysisInput}=require("../control/durable-workflow-input.js");
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"scout-deadline-recovery-"));
  try{
    fs.writeFileSync(path.join(root,"case.js"),"module.exports=1;\n");
    const route="a".repeat(64),revision="git_"+"b".repeat(64);
    const input=makeDurableAnalysisInput({runId:"run_fixture",rawRequest:"repair original defect",
      executionProfile:"QWEN_CODER",executionRouteBinding:route});
    const frozen=makeDurableWorkflowStage({runId:"run_fixture",key:"scout_input_context",
      payload:{reuse_binding:"c".repeat(64),initial_scope:{repository_revision:revision}}});
    const failurePayload={code:"AI_CORE_TIMEOUT",role:"code_scout",timeout_class:"DEADLINE_ABORT",attempts:1,retryable:false,upstream_http_status:null,upstream_reported_code:null};
    let failure=makeDurableWorkflowStage({runId:"run_fixture",key:"last_execution_failure",payload:failurePayload});
    const refs={analysis_input:input.path,scout_input_context:frozen.path,last_execution_failure:failure.path,
      scout_input_context_before_recovery:"historical-context",scout_context_recovery_failure:"historical-failure"};
    const manifest={cancellation:null,policy_refs:{g3_code_scout_manual_recovery_used:true,
      g3_code_scout_context_refresh:{prior_context_ref:"historical-context"}},
      workflow_cursor:{step_id:"CODE_SCOUT",step_phase:"BLOCKED"},workflow_input_refs:refs,
      snapshot_refs:{repository_snapshot_id:revision},role_execution_refs:{}};
    let proposed=null,currentRevision=revision;
    const authority={durableEnabled:()=>true,loadDurable:()=>({state:{job_status:"BLOCKED",generation:27,project_dir:root},manifest}),
      readDurableRecord:ref=>{for(const item of [input,frozen,failure])if(item.path===ref)return item.record;throw new Error("UNEXPECTED_RECORD");},
      bumpDurableEpoch:async p=>{proposed=p;throw new Error("TEST_STOP_BEFORE_MUTATION");}};
    const w=createWorkflow({authority,aiCore:{local_role_route_binding:route,call:async()=>{throw new Error("UNEXPECTED_MODEL");}},
      repoPolicy:{assertRepo:p=>p},repositorySnapshot:()=>currentRevision,sandboxVerification:{collect:async()=>{throw new Error("UNEXPECTED_VERIFICATION");}}});
    const request={runId:"run_fixture",recovery:{expected_generation:27,expected_step:"CODE_SCOUT",failure_code:"AI_CORE_TIMEOUT"}};
    await assert.rejects(w.resumeAnalysis(request),/TEST_STOP_BEFORE_MUTATION/);
    assert.equal(proposed.expectedGeneration,27);
    assert.deepEqual(proposed.manifestPatch.workflow_input_refs,{scout_input_context_before_deadline_recovery:frozen.path,scout_deadline_recovery_failure:failure.path});
    assert.equal(proposed.manifestPatch.policy_refs.g3_code_scout_deadline_recovery_used,true);
    assert.equal(proposed.manifestPatch.policy_refs.g3_code_scout_deadline_context_refresh.prior_context_ref,frozen.path);
    assert.equal(Object.hasOwn(proposed.manifestPatch.policy_refs,"g3_code_scout_context_refresh"),false);
    proposed=null;
    for(const change of [{timeout_class:"TRANSPORT_TIMEOUT"},{timeout_class:"EXTERNAL_ABORT"},{role:"causal_scout"},{attempts:2},{retryable:true},{dispatch_mode:"legacy"},{upstream_http_status:403}]){
      failure=makeDurableWorkflowStage({runId:"run_fixture",key:"last_execution_failure",payload:{...failurePayload,...change}});
      refs.last_execution_failure=failure.path;
      await assert.rejects(w.resumeAnalysis(request),/BLOCKED_RECOVERY_EVIDENCE_DENIED/);
    }
    failure=makeDurableWorkflowStage({runId:"run_fixture",key:"last_execution_failure",payload:failurePayload});
    refs.last_execution_failure=failure.path;
    refs.research_context="already-decided";
    await assert.rejects(w.resumeAnalysis(request),/BLOCKED_SCOUT_CONTEXT_REFRESH_DENIED/);
    delete refs.research_context;
    currentRevision="git_"+"d".repeat(64);
    await assert.rejects(w.resumeAnalysis(request),/BLOCKED_SCOUT_CONTEXT_REFRESH_DENIED/);
    currentRevision=revision;
    manifest.policy_refs.g3_code_scout_deadline_recovery_used=true;
    await assert.rejects(w.resumeAnalysis(request),/BLOCKED_RECOVERY_EVIDENCE_DENIED/);
    assert.equal(proposed,null);
  }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test("Code Scout local truncation recovery preserves prior repair evidence and requires exact native pre-scout scope",async()=>{
  const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
  const {makeDurableWorkflowStage}=require("../control/durable-workflow-stage.js");
  const {makeDurableAnalysisInput}=require("../control/durable-workflow-input.js");
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"scout-truncation-recovery-"));
  try{
    fs.writeFileSync(path.join(root,"case.js"),"module.exports=1;\n");
    const route="a".repeat(64),revision="git_"+"b".repeat(64);
    const input=makeDurableAnalysisInput({runId:"run_fixture",rawRequest:"repair original defect",
      executionProfile:"QWEN_CODER",executionRouteBinding:route});
    const frozen=makeDurableWorkflowStage({runId:"run_fixture",key:"scout_input_context",
      payload:{reuse_binding:"c".repeat(64),initial_scope:{repository_revision:revision}}});
    const failurePayload={code:"AI_CORE_OUTPUT_TRUNCATED",role:"code_scout",timeout_class:null,attempts:null,retryable:null,upstream_http_status:null,upstream_reported_code:null};
    let failure=makeDurableWorkflowStage({runId:"run_fixture",key:"last_execution_failure",payload:failurePayload});
    const refs={analysis_input:input.path,scout_input_context:frozen.path,last_execution_failure:failure.path,
      scout_input_context_before_recovery:"historical-context",scout_context_recovery_failure:"historical-failure",scout_input_context_before_deadline_recovery:"historical-deadline-context",scout_deadline_recovery_failure:"historical-deadline-failure"};
    const manifest={cancellation:null,policy_refs:{g3_code_scout_manual_recovery_used:true,
      g3_code_scout_context_refresh:{prior_context_ref:"historical-context"},g3_code_scout_deadline_recovery_used:true,g3_code_scout_deadline_context_refresh:{prior_context_ref:"historical-deadline-context"}},
      workflow_cursor:{step_id:"CODE_SCOUT",step_phase:"BLOCKED"},workflow_input_refs:refs,
      snapshot_refs:{repository_snapshot_id:revision},role_execution_refs:{}};
    let proposed=null,currentRevision=revision;
    const authority={durableEnabled:()=>true,loadDurable:()=>({state:{job_status:"BLOCKED",generation:27,project_dir:root},manifest}),
      readDurableRecord:ref=>{for(const item of [input,frozen,failure])if(item.path===ref)return item.record;throw new Error("UNEXPECTED_RECORD");},
      bumpDurableEpoch:async p=>{proposed=p;throw new Error("TEST_STOP_BEFORE_MUTATION");}};
    const w=createWorkflow({authority,aiCore:{local_role_route_binding:route,call:async()=>{throw new Error("UNEXPECTED_MODEL");}},
      repoPolicy:{assertRepo:p=>p},repositorySnapshot:()=>currentRevision,sandboxVerification:{collect:async()=>{throw new Error("UNEXPECTED_VERIFICATION");}}});
    const request={runId:"run_fixture",recovery:{expected_generation:27,expected_step:"CODE_SCOUT",failure_code:"AI_CORE_OUTPUT_TRUNCATED"}};
    await assert.rejects(w.resumeAnalysis(request),/TEST_STOP_BEFORE_MUTATION/);
    assert.equal(proposed.expectedGeneration,27);
    assert.deepEqual(proposed.manifestPatch.workflow_input_refs,{scout_input_context_before_truncation_recovery:frozen.path,scout_truncation_recovery_failure:failure.path});
    assert.equal(proposed.manifestPatch.policy_refs.g3_code_scout_truncation_recovery_used,true);
    assert.equal(proposed.manifestPatch.policy_refs.g3_code_scout_truncation_context_refresh.prior_context_ref,frozen.path);
    assert.equal(Object.hasOwn(proposed.manifestPatch.policy_refs,"g3_code_scout_context_refresh"),false);
    proposed=null;
    for(const change of [{timeout_class:"TRANSPORT_TIMEOUT"},{timeout_class:"EXTERNAL_ABORT"},{role:"causal_scout"},{upstream_reported_code:"DENIED"},{dispatch_mode:"legacy"},{upstream_http_status:403}]){
      failure=makeDurableWorkflowStage({runId:"run_fixture",key:"last_execution_failure",payload:{...failurePayload,...change}});
      refs.last_execution_failure=failure.path;
      await assert.rejects(w.resumeAnalysis(request),/BLOCKED_RECOVERY_EVIDENCE_DENIED/);
    }
    failure=makeDurableWorkflowStage({runId:"run_fixture",key:"last_execution_failure",payload:failurePayload});
    refs.last_execution_failure=failure.path;
    refs.research_context="already-decided";
    await assert.rejects(w.resumeAnalysis(request),/BLOCKED_SCOUT_CONTEXT_REFRESH_DENIED/);
    delete refs.research_context;
    currentRevision="git_"+"d".repeat(64);
    await assert.rejects(w.resumeAnalysis(request),/BLOCKED_SCOUT_CONTEXT_REFRESH_DENIED/);
    currentRevision=revision;
    manifest.policy_refs.g3_code_scout_truncation_recovery_used=true;
    await assert.rejects(w.resumeAnalysis(request),/BLOCKED_RECOVERY_EVIDENCE_DENIED/);
    assert.equal(proposed,null);
  }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test("scout context refresh uses exact current input rather than older recovery mode priority",()=>{
  const {matchingScoutRefreshPin}=require("../workflow.js");
  const old={prior_context_ref:"old-context",input_digest:"a",repository_revision:"r"};
  const current={prior_context_ref:"current-context",input_digest:"b",repository_revision:"r"};
  const policy={g3_code_scout_truncation_context_refresh:old,g3_code_scout_truncation_recovery_used:true,
    g3_code_scout_deadline_context_refresh:old,g3_code_scout_deadline_recovery_used:true,
    g3_code_scout_context_refresh:current,g3_code_scout_manual_recovery_used:true};
  const refs={scout_input_context_before_truncation_recovery:"old-context",scout_truncation_recovery_failure:"old-failure",
    scout_input_context_before_deadline_recovery:"old-context",scout_deadline_recovery_failure:"old-failure",
    scout_input_context_before_recovery:"current-context",scout_context_recovery_failure:"current-failure"};
  assert.equal(matchingScoutRefreshPin(policy,refs,"current-context"),current);
  assert.equal(matchingScoutRefreshPin(policy,refs,"old-context"),null);
  assert.equal(matchingScoutRefreshPin({...policy,g3_code_scout_manual_recovery_used:false},refs,"current-context"),null);
  assert.equal(matchingScoutRefreshPin(policy,{...refs,scout_context_recovery_failure:null},"current-context"),null);
  assert.equal(matchingScoutRefreshPin(policy,{...refs,scout_input_context_before_recovery:"other"},"current-context"),null);
  assert.equal(matchingScoutRefreshPin(policy,refs,"unknown"),null);
});


test("personal direct Scout recovery is generation-fenced and retains the exact unfinished work item",async()=>{
  const crypto=require("node:crypto");
  const {makeDurableWorkflowStage}=require("../control/durable-workflow-stage.js");
  const {makeDurableAnalysisInput,executionRouteBindingForProfile}=require("../control/durable-workflow-input.js");
  const route="a".repeat(64),revision="git_"+"b".repeat(64),runId="run_fixture";
  const input=makeDurableAnalysisInput({runId,rawRequest:"trace existing source",executionProfile:"PERSONAL_DEVELOPMENT",
    executionRouteBinding:executionRouteBindingForProfile("PERSONAL_DEVELOPMENT",route),researchRoles:["code_scout"],
    chatOrigin:{chat_id:"00000000-0000-4000-8000-000000000001",turn_id:"00000000-0000-4000-8000-000000000002"},commandMode:"QWEN_ONLY"});
  const failure=makeDurableWorkflowStage({runId,key:"last_execution_failure",payload:{code:"NO_SEMANTIC_PROGRESS",role:"code_scout"}});
  const transportFailure=makeDurableWorkflowStage({runId,key:"last_execution_failure",payload:{code:"COMMAND_GATE_INFERENCE_HTTP",role:"code_scout",model:"mimo9b",dispatch_mode:"model_gates",upstream_http_status:503,upstream_reported_code:"UPSTREAM_UNAVAILABLE"}});
  const headerTimeout=makeDurableWorkflowStage({runId,key:"last_execution_failure",payload:{code:"COMMAND_GATE_INFERENCE_HTTP",role:"code_scout",model:"mimo9b",dispatch_mode:"model_gates",upstream_http_status:503,upstream_reported_code:"UPSTREAM_RESPONSE_HEADER_TIMEOUT"}});
  const gateDenial=makeDurableWorkflowStage({runId,key:"last_execution_failure",payload:{code:"COMMAND_GATE_INFERENCE_HTTP",role:"code_scout",model:"mimo9b",dispatch_mode:"model_gates",upstream_http_status:403,upstream_reported_code:"FORBIDDEN"}});
  const binding="c".repeat(64),workKey="role_limit_"+binding.slice(0,40);
  const stage=makeDurableWorkflowStage({runId,key:workKey,payload:{binding,reason:"OUTPUT_LIMIT",state:{observations:[]},tool_recovery_exhausted:true}});
  const itemKey=JSON.stringify([runId,"code_scout",workKey]);
  const hash=crypto.createHash("sha256").update(itemKey).digest("hex");
  const ref="durable/work-item/"+runId+"/"+hash+"/000004.json";
  const item={schema:"role-work-item-continuation/v1",key:itemKey,input_binding:"d".repeat(64),revision:4,steps:4,status:"CONTINUE",
    progress:{scout_recovery:{binding:"e".repeat(64),cursor:0,offset:0,page_budget:9000,findings:[],pending:[{}],synthesis:[]}}};
  const refs={analysis_input:input.path,last_execution_failure:failure.path,[workKey]:stage.path,["role_work_item_"+hash]:ref};
  const manifest={cancellation:null,policy_refs:{},workflow_cursor:{step_id:"CODE_SCOUT",step_phase:"BLOCKED"},
    workflow_input_refs:refs,snapshot_refs:{repository_snapshot_id:revision},role_execution_refs:{}};
  let proposed=null,currentRevision=revision;
  const authority={durableEnabled:()=>true,loadDurable:()=>({state:{job_status:"BLOCKED",generation:24,project_dir:"/repo"},manifest}),
    readDurableRecord:p=>{if(p===ref)return item;for(const x of [input,failure,transportFailure,headerTimeout,gateDenial,stage])if(x.path===p)return x.record;throw Error("UNEXPECTED_RECORD");},
    bumpDurableEpoch:async p=>{proposed=p;throw Error("TEST_STOP_BEFORE_MUTATION");}};
  const w=createWorkflow({authority,repoPolicy:{assertRepo:p=>p},repositorySnapshot:()=>currentRevision,
    aiCore:{active_role_profile:"PERSONAL_DEVELOPMENT",local_role_route_binding:route,call:async()=>{throw Error("UNEXPECTED_MODEL");}}});
  const request={runId,recovery:{expected_generation:24,expected_step:"CODE_SCOUT",failure_code:"NO_SEMANTIC_PROGRESS"}};
  await assert.rejects(w.resumeAnalysis(request),/TEST_STOP_BEFORE_MUTATION/);
  assert.equal(proposed.expectedGeneration,24);
  assert.equal(proposed.manifestPatch.policy_refs.personal_scout_checkpoint_recovery.work_item_ref,ref);
  assert.equal(proposed.manifestPatch.policy_refs.personal_scout_checkpoint_recovery.failure_ref,failure.path);
  assert.equal(Object.hasOwn(proposed.manifestPatch,"workflow_input_refs"),false);
  const firstPin=proposed.manifestPatch.policy_refs.personal_scout_checkpoint_recovery;
  assert.equal(firstPin.method,"SCOUT_PAGE_FINAL_V2");
  const {method,...legacy}=firstPin;
  manifest.policy_refs.personal_scout_checkpoint_recovery={...legacy,from_generation:20};
  proposed=null;
  await assert.rejects(w.resumeAnalysis(request),/TEST_STOP_BEFORE_MUTATION/);
  assert.equal(proposed.manifestPatch.policy_refs.personal_scout_checkpoint_recovery.legacy_from_generation,20);
  assert.equal(proposed.manifestPatch.policy_refs.personal_scout_checkpoint_recovery.work_item_ref,ref);
  manifest.policy_refs.personal_scout_checkpoint_recovery={...firstPin,from_generation:20};
  proposed=null;
  await assert.rejects(w.resumeAnalysis(request),/BLOCKED_RECOVERY_EVIDENCE_DENIED/);
  assert.equal(proposed,null);
  // Exact prior local inference failure may recover only the same incomplete
  // work item, preserving the old authorization and every saved finding.
  const transportRequest={runId,recovery:{...request.recovery,failure_code:"COMMAND_GATE_INFERENCE_HTTP"}};
  const savedPin=manifest.policy_refs.personal_scout_checkpoint_recovery;
  refs.last_execution_failure=transportFailure.path;
  await assert.rejects(w.resumeAnalysis(transportRequest),/TEST_STOP_BEFORE_MUTATION/);
  const transportPin=proposed.manifestPatch.policy_refs.personal_scout_transport_recovery;
  assert.equal(transportPin.work_item_ref,ref);assert.equal(transportPin.failure_ref,transportFailure.path);
  assert.equal(transportPin.model,"mimo9b");assert.equal(transportPin.from_generation,24);
  assert.equal(Object.hasOwn(proposed.manifestPatch,"workflow_input_refs"),false);
  assert.equal(Object.hasOwn(proposed.manifestPatch.policy_refs,"personal_scout_checkpoint_recovery"),false);
  assert.equal(manifest.policy_refs.personal_scout_checkpoint_recovery,savedPin);
  proposed=null;
  manifest.policy_refs.personal_scout_transport_recovery=transportPin;
  await assert.rejects(w.resumeAnalysis(transportRequest),/BLOCKED_RECOVERY_EVIDENCE_DENIED/);
  refs.last_execution_failure=headerTimeout.path;
  await assert.rejects(w.resumeAnalysis(transportRequest),/BLOCKED_RECOVERY_EVIDENCE_DENIED/);
  delete manifest.policy_refs.personal_scout_transport_recovery;
  await assert.rejects(w.resumeAnalysis(transportRequest),/TEST_STOP_BEFORE_MUTATION/);
  assert.equal(proposed.manifestPatch.policy_refs.personal_scout_transport_recovery.failure_ref,headerTimeout.path);
  assert.equal(proposed.manifestPatch.policy_refs.personal_scout_transport_recovery.work_item_ref,ref);
  proposed=null;
  refs.last_execution_failure=gateDenial.path;
  await assert.rejects(w.resumeAnalysis(transportRequest),/BLOCKED_RECOVERY_EVIDENCE_DENIED/);
  refs.last_execution_failure=transportFailure.path;
  delete manifest.policy_refs.personal_scout_checkpoint_recovery;
  await assert.rejects(w.resumeAnalysis(transportRequest),/BLOCKED_RECOVERY_EVIDENCE_DENIED/);
  // Initial recovery is explicit and still denies absent authenticated
  // source observations and frozen repository scope.
  await assert.rejects(w.resumeAnalysis({runId,recovery:{...request.recovery,failure_code:"PERSONAL_SCOUT_INITIAL_TRANSPORT_RECOVERY"}}),/BLOCKED_RECOVERY_EVIDENCE_DENIED/);
  assert.equal(proposed,null);
  manifest.policy_refs.personal_scout_checkpoint_recovery=savedPin;
  refs.chat_patch_intent="existing";
  await assert.rejects(w.resumeAnalysis(transportRequest),/BLOCKED_RECOVERY_EVIDENCE_DENIED/);
  delete refs.chat_patch_intent;
  assert.equal(proposed,null);
  refs.last_execution_failure=failure.path;
  delete manifest.policy_refs.personal_scout_checkpoint_recovery;
  currentRevision="git_"+"f".repeat(64);
  await assert.rejects(w.resumeAnalysis(request),/BLOCKED_RECOVERY_EVIDENCE_DENIED/);
  currentRevision=revision;
  manifest.policy_refs.personal_scout_checkpoint_recovery={};
  await assert.rejects(w.resumeAnalysis(request),/BLOCKED_RECOVERY_EVIDENCE_DENIED/);
  delete manifest.policy_refs.personal_scout_checkpoint_recovery;
  refs.chat_patch_intent="existing";
  await assert.rejects(w.resumeAnalysis(request),/BLOCKED_RECOVERY_EVIDENCE_DENIED/);
  delete refs.chat_patch_intent;
  item.status="COMPLETE";
  await assert.rejects(w.resumeAnalysis(request),/BLOCKED_RECOVERY_EVIDENCE_DENIED/);
  assert.equal(proposed,null);
});

test("initial Scout source checkpoint recovery admits exact pre-work-item evidence without a fake work item",async()=>{
  const {makeDurableWorkflowStage}=require("../control/durable-workflow-stage.js");
  const {makeDurableAnalysisInput,executionRouteBindingForProfile}=require("../control/durable-workflow-input.js");
  const {makeToolResult}=require("../control/read-only-tool-runtime.js");
  const runId="run_initial_scout",route="a".repeat(64),revision="git_"+"b".repeat(64),binding="c".repeat(64),key="role_limit_"+binding.slice(0,40);
  const input=makeDurableAnalysisInput({runId,rawRequest:"trace source",executionProfile:"PERSONAL_DEVELOPMENT",
    executionRouteBinding:executionRouteBindingForProfile("PERSONAL_DEVELOPMENT",route),researchRoles:["code_scout"],
    chatOrigin:{chat_id:"00000000-0000-4000-8000-000000000001",turn_id:"00000000-0000-4000-8000-000000000002"},commandMode:"QWEN_ONLY"});
  const fail=makeDurableWorkflowStage({runId,key:"last_execution_failure",payload:{code:"COMMAND_GATE_INFERENCE_HTTP",role:"code_scout",model:"mimo9b",dispatch_mode:"model_gates",upstream_http_status:503,upstream_reported_code:"UPSTREAM_UNAVAILABLE"}});
  const result=makeToolResult("source.read",{path:"src/index.js",content:"module.exports=1;",sha256:"d".repeat(64),truncated:false});
  const makeStage=r=>makeDurableWorkflowStage({runId,key,payload:{binding,reason:"CONTEXT_LIMIT",state:{observations:[{results:[{request:{tool:"source.read"},result:r}]}]},tool_recovery_exhausted:false}});
  let stage=makeStage(result),proposal=null,actualRevision=revision;
  const refs={analysis_input:input.path,last_execution_failure:fail.path,[key]:stage.path};
  const manifest={cancellation:null,policy_refs:{},workflow_cursor:{step_id:"CODE_SCOUT",step_phase:"BLOCKED"},workflow_input_refs:refs,snapshot_refs:{repository_snapshot_id:revision},role_execution_refs:{}};
  const authority={durableEnabled:()=>true,loadDurable:()=>({state:{job_status:"BLOCKED",generation:22,project_dir:"/repo"},manifest}),
    readDurableRecord:p=>{for(const s of [input,fail,stage])if(s.path===p)return s.record;throw Error("UNEXPECTED_RECORD");},
    bumpDurableEpoch:async p=>{proposal=p;throw Error("TEST_STOP_BEFORE_MUTATION");}};
  const w=createWorkflow({authority,repoPolicy:{assertRepo:p=>p},repositorySnapshot:()=>actualRevision,
    aiCore:{active_role_profile:"PERSONAL_DEVELOPMENT",local_role_route_binding:route,call:async()=>{throw Error("UNEXPECTED_MODEL");}}});
  const request={runId,recovery:{expected_generation:22,expected_step:"CODE_SCOUT",failure_code:"PERSONAL_SCOUT_INITIAL_TRANSPORT_RECOVERY"}};
  await assert.rejects(w.resumeAnalysis(request),/TEST_STOP_BEFORE_MUTATION/);
  const pin=proposal.manifestPatch.policy_refs.personal_scout_checkpoint_recovery;
  assert.equal(pin.method,"SCOUT_INITIAL_SOURCE_CHECKPOINT_V1");
  assert.equal(pin.checkpoint_ref,stage.path);assert.equal(pin.work_item_ref,null);assert.equal(pin.work_item_revision,0);
  assert.equal(pin.failure_ref,fail.path);assert.equal(proposal.expectedGeneration,22);
  assert.deepEqual(proposal.manifestPatch.policy_refs.personal_scout_transport_recovery,pin);
  assert.equal(Object.hasOwn(proposal.manifestPatch,"workflow_input_refs"),false);
  proposal=null;manifest.policy_refs.personal_scout_transport_recovery=pin;
  await assert.rejects(w.resumeAnalysis(request),/BLOCKED_RECOVERY_EVIDENCE_DENIED/);
  delete manifest.policy_refs.personal_scout_transport_recovery;
  actualRevision="git_"+"f".repeat(64);
  await assert.rejects(w.resumeAnalysis(request),/BLOCKED_RECOVERY_EVIDENCE_DENIED/);
  actualRevision=revision;
  stage=makeStage({...result,data:{...result.data,content:"tampered"}});refs[key]=stage.path;
  await assert.rejects(w.resumeAnalysis(request),/TOOL_RESULT_HASH_MISMATCH/);
  assert.equal(proposal,null);
});
