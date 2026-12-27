"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {RunAuthority}=require("../run-authority.js");
const {RepoPolicy}=require("../repo-policy.js");
const {createWorkflow}=require("../workflow.js");
const {PatchService}=require("../patch-service.js");

class FakeDurableIo{
  constructor(){this.records=new Map();}
  readRecord(key,{expectedSchema=null,allowMissing=false}={}){if(!this.records.has(key)){if(allowMissing)return null;throw new Error(`MISSING:${key}`);}const value=structuredClone(this.records.get(key));if(expectedSchema&&value.schema!==expectedSchema)throw new Error(`SCHEMA:${key}:${value.schema}`);return value;}
  writeImmutableRecord(key,record){if(this.records.has(key)){const prior=JSON.stringify(this.records.get(key)),next=JSON.stringify(record);if(prior!==next)throw new Error(`IMMUTABLE_CONFLICT:${key}`);return;}this.records.set(key,structuredClone(record));}
  replaceRecord(key,record){this.records.set(key,structuredClone(record));}
}

function initializeRepo(repo){fs.mkdirSync(repo);fs.writeFileSync(path.join(repo,"a.js"),"module.exports=42;\n");}
// Planning-review wire may contain the lossless registered-request pointer
// after A24. Assert the unchanged verbatim requirement through its exact
// registered record on both paths; do not relax the original equality.
function assertPlanningReviewOriginal(p,rawRequest){
  const ref=p.planning_deliverable.request_ref;
  const records=p.evidence.filter(e=>e.evidence_id===ref);
  assert.equal(records.length,1);assert.equal(records[0].payload.kind,"planning_original_requirement");
  assert.equal(records[0].payload.value.raw_request,rawRequest);
  if(typeof p.raw_request==="string")assert.equal(p.raw_request,rawRequest);
  else{assert.deepEqual(p.raw_request,{registered_evidence_ref:ref});assert.match(p.artifact_reference_policy,/raw_request\.registered_evidence_ref identifies payload\.value\.raw_request/);}
}
function fakeAi(calls,diagnoserInputs){return{call:async(role,payload)=>{calls[role]=(calls[role]||0)+1;if(role==="researcher")return{content:JSON.stringify({research_status:"INSUFFICIENT_EVIDENCE",answer:"fixture evidence is insufficient",evidence_refs:[],rejected_source_refs:[],contradictions:[],bound_version:"test/v1"})};if(role==="diagnoser"){diagnoserInputs.push(JSON.parse(payload.user));return{content:JSON.stringify({diagnoses:[{hypothesis:"fixture",status:"unknown"}],public_statement:"fixture diagnosis"})};}return{content:JSON.stringify({authority:"HINT_ONLY"})};}};}

test("startup recovery restores input/cursor and resumes C with same role execution and a new attempt",async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"debugai-workflow-restart-")),repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");t.after(()=>fs.rmSync(root,{recursive:true,force:true}));initializeRepo(repo);
  const io=new FakeDurableIo(),policy=new RepoPolicy({workspaceRoot:root}),calls={},diagnoserInputs=[],workEvents=[];
  const authority1=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:io});let interrupt=true;
  const workflow1=createWorkflow({aiCore:fakeAi(calls,diagnoserInputs),authority:authority1,repoPolicy:policy,repositorySnapshot:()=>"git_fixture",recoveryHooks:{beforeResearcherWorkUnit:async({unit,roleExecutionId,attemptNo})=>{workEvents.push({phase:"before",unit:unit.work_unit_id,roleExecutionId,attemptNo});if(interrupt&&unit.work_unit_id==="researcher.C"){interrupt=false;throw new Error("TIMEOUT:forced C interruption");}}}});
  const requirements={preserved_behavior:["retain empty input behavior"],forbidden_paths:["keep.js"],required_tests:["empty-regression"]};
  let interrupted;try{await workflow1.runAnalysis({repo,projectId:"P",rawRequest:"investigate restart",failure:{message:"fixture failure",requirements},localEvidence:[]});assert.fail("expected interruption");}catch(error){interrupted=error;}
  assert.match(interrupted.message,/TIMEOUT/);const runId=interrupted.durable.run_id,roleExecutionId=interrupted.durable.role_execution_id;
  assert.deepEqual(interrupted.durable.completed_work_ids,["researcher.A","researcher.B"]);
  assert.equal(authority1.loadDurable(runId).state.job_status,"RETRY_WAIT");
  assert.equal(calls.code_scout,1);assert.equal(calls.causal_scout,1);assert.equal(calls.researcher||0,0);assert.equal(calls.diagnoser||0,0);

  const authority2=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:io});
  const workflow2=createWorkflow({aiCore:fakeAi(calls,diagnoserInputs),authority:authority2,repoPolicy:policy,repositorySnapshot:()=>"git_fixture",externalReview:{hypothesis:async()=>({provider:"fixture",json:{verdict:"PASS"}})},recoveryHooks:{beforeResearcherWorkUnit:async({unit,roleExecutionId:actual,attemptNo})=>workEvents.push({phase:"before",unit:unit.work_unit_id,roleExecutionId:actual,attemptNo})}});
  const recovery=await workflow2.recoverStartup({awaitCompletion:true});
  assert.deepEqual(recovery.claimed,[runId]);assert.equal(recovery.completed[0].status,"fulfilled");
  const loaded=authority2.loadDurable(runId),researchRef=Object.values(loaded.manifest.role_execution_refs).find(ref=>ref.role==="researcher");
  assert.equal(loaded.state.execution_epoch,1);assert.equal(loaded.state.job_status,"DONE");assert.equal(loaded.manifest.workflow_cursor.step_id,"FINAL_ANALYSIS");assert.equal(loaded.manifest.workflow_cursor.step_phase,"DONE");
  assert.equal(researchRef.role_execution_id,roleExecutionId);assert.equal(researchRef.attempt_no,2);assert.equal(researchRef.status,"ROLE_DONE");
  assert.equal(workEvents.filter(x=>x.unit==="researcher.A").length,1);assert.equal(workEvents.filter(x=>x.unit==="researcher.B").length,1);assert.equal(workEvents.filter(x=>x.unit==="researcher.C").length,2);
  assert.equal(workEvents.filter(x=>x.attemptNo===2).every(x=>x.roleExecutionId===roleExecutionId),true);
  assert.equal(calls.code_scout,1);assert.equal(calls.causal_scout,1);assert.equal(calls.researcher,1);assert.equal(calls.diagnoser,1);
  assert.equal(diagnoserInputs[0].researcher_role_result.source_role_execution_id,roleExecutionId);assert.equal(diagnoserInputs[0].researcher_role_result.source_role_result_id,researchRef.final_role_result_ref.split("/").pop().replace(/\.json$/,""));
  const patchService=new PatchService({runtimeRoot,repoPolicy:policy}),packetPrompts=[];
  const patchWorkflow=createWorkflow({authority:authority2,repoPolicy:policy,patchService,aiCore:{call:async(_role,input)=>{packetPrompts.push(JSON.parse(input.user));return{content:JSON.stringify({operations:[{type:"write",path:"a.js",content:"module.exports=43;\n"}]})};}}});
  const request={runId,repo,selectedPaths:["a.js"],task:"later candidate request",analysis:{diagnosis:{},external_hypothesis_review:{json:{verdict:"PASS"}},evidence_registry:{evidence_ids:[]}}};
  await assert.rejects(()=>patchWorkflow.patchCandidate({...request,context:{requirements:{...requirements,preserved_behavior:[]}}}),/REQUIREMENT_INPUT_CONFLICT/);
  assert.equal(packetPrompts.length,0);
  const candidate=await patchWorkflow.patchCandidate(request),contract=patchService.load(candidate.candidate.id).requirement_binding.payload.requirement_contract;
  assert.equal(contract.input.verbatim_request,"investigate restart");assert.deepEqual(contract.fields.preserved_behavior,requirements.preserved_behavior);
  assert.deepEqual(contract.fields.required_tests,requirements.required_tests);
});

test("duplicate async resume shares one active execution",async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"debugai-duplicate-resume-")),repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");t.after(()=>fs.rmSync(root,{recursive:true,force:true}));initializeRepo(repo);
  const io=new FakeDurableIo(),policy=new RepoPolicy({workspaceRoot:root}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:io}),calls={},diagnoserInputs=[];let release;const gate=new Promise(resolve=>{release=resolve;});
  const workflow=createWorkflow({aiCore:fakeAi(calls,diagnoserInputs),authority,repoPolicy:policy,repositorySnapshot:()=>"git_fixture",recoveryHooks:{beforeResearcherWorkUnit:async({unit})=>{if(unit.work_unit_id==="researcher.A")await gate;}}});
  const accepted=await workflow.startAnalysis({repo,rawRequest:"duplicate guard",failure:{message:"fixture"}});await new Promise(resolve=>setImmediate(resolve));
  const duplicate=await workflow.resumeAnalysis({runId:accepted.run_id});assert.equal(duplicate.state,"ALREADY_RUNNING");assert.equal(duplicate.duplicate_resume_suppressed,true);release();
  for(let i=0;i<100;i++){if(workflow.status(accepted.run_id).durable.job_status==="DONE")break;await new Promise(resolve=>setTimeout(resolve,10));}
  const status=workflow.status(accepted.run_id);assert.equal(status.durable.job_status,"DONE",status.durable.last_execution_error);const ref=Object.values(status.durable.role_executions)[0];assert.equal(ref.attempt_no,1);
});

test("diagnoser timeout resume preserves redacted evidence identity and completes instead of EVIDENCE_VIEW_ID_MISMATCH",async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"debugai-evidence-resume-")),repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");t.after(()=>fs.rmSync(root,{recursive:true,force:true}));initializeRepo(repo);
  const io=new FakeDurableIo(),policy=new RepoPolicy({workspaceRoot:root}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:io});let diagnoserCalls=0,timeoutDiagnoser=true;const diagnoserInputs=[];
  const aiCore={call:async(role,payload)=>{
    if(role==="researcher")return{content:JSON.stringify({research_status:"INSUFFICIENT_EVIDENCE",answer:"fixture evidence is insufficient",evidence_refs:[],rejected_source_refs:[],contradictions:[],bound_version:"test/v1"})};
    if(role==="diagnoser"){
      diagnoserCalls++;diagnoserInputs.push(JSON.parse(payload.user));
      if(timeoutDiagnoser){const error=new Error("AI_CORE_TIMEOUT");error.code="AI_CORE_TIMEOUT";throw error;}
      return{content:JSON.stringify({diagnoses:[{hypothesis:"fixture",status:"unknown"}],public_statement:"fixture diagnosis"})};
    }
    return{content:JSON.stringify({authority:"HINT_ONLY"})};
  }};
  const workflow=createWorkflow({aiCore,authority,repoPolicy:policy,repositorySnapshot:()=>"git_fixture",externalReview:{hypothesis:async()=>({provider:"fixture",json:{verdict:"PASS"}})}});
  const accepted=await workflow.startAnalysis({repo,projectId:"P",rawRequest:"investigate auth timeout",failure:{message:"fixture failure"},localEvidence:[{id:"L1",observation:"token=should-never-persist"}]});const runId=accepted.run_id;
  for(let i=0;i<200;i++){if(workflow.status(runId).durable.job_status==="RETRY_WAIT")break;await new Promise(resolve=>setTimeout(resolve,10));}
  const interruptedStatus=workflow.status(runId);assert.equal(interruptedStatus.durable.job_status,"RETRY_WAIT");assert.match(String(interruptedStatus.durable.last_execution_error||""),/AI_CORE_TIMEOUT/);const callsBeforeResume=diagnoserCalls;assert.ok(callsBeforeResume>=1);timeoutDiagnoser=false;
  const resumed=await workflow.resumeAnalysis({runId});assert.equal(resumed.run_id,runId);
  for(let i=0;i<200;i++){const job=workflow.status(runId).durable.job_status;if(["DONE","BLOCKED","FAILED"].includes(job))break;await new Promise(resolve=>setTimeout(resolve,10));}
  const status=workflow.status(runId);assert.equal(status.durable.job_status,"DONE",status.durable.last_execution_error);assert.doesNotMatch(String(status.durable.last_execution_error||""),/EVIDENCE_VIEW_ID_MISMATCH/);assert.ok(diagnoserCalls>callsBeforeResume);
  for(const input of diagnoserInputs)assert.equal(input.localEvidence[0].payload.observation,"[REDACTED]");
});

test('durable hypothesis fallback restores existing Local Reviewer result without repeating it',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'debugai-local-review-resume-')),repo=path.join(root,'repo'),runtimeRoot=path.join(root,'runtime');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));initializeRepo(repo);
  const io=new FakeDurableIo(),policy=new RepoPolicy({workspaceRoot:root}),calls={},inputs=[];let localCalls=0,externalCalls=0;
  const base=fakeAi(calls,inputs),aiCore={call:async(role,payload)=>role==='local_reviewer'?(localCalls++,{content:JSON.stringify({verdict:'PASS',decision:'DONE',claims:[]})}):base.call(role,payload)};
  const externalReview={hypothesis:async()=>{externalCalls++;throw Object.assign(new Error('LIVE_BLOCKED_FREE_TIER_UNVERIFIED'),{code:'LIVE_BLOCKED_FREE_TIER_UNVERIFIED'});}};
  const authority1=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:io}),workflow1=createWorkflow({aiCore,externalReview,authority:authority1,repoPolicy:policy,repositorySnapshot:()=> 'git_fixture',tgserver:{search:async()=>[],log:async event=>{if(event.step==='EXTERNAL_REVIEW'&&event.phase==='DONE')throw new Error('TIMEOUT:after saved local review');}}});
  await assert.rejects(workflow1.runAnalysis({repo,rawRequest:'review diagnosed hypothesis without paid API',failure:{message:'fixture'}}),/TIMEOUT/);
  const runId=authority1.inspectDurableRuns().recoverable[0].run_id;
  const authority2=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:io}),workflow2=createWorkflow({aiCore,externalReview,authority:authority2,repoPolicy:policy,repositorySnapshot:()=> 'git_fixture'});
  const resumed=await workflow2.runAnalysis({runId});
  assert.equal(resumed.state,'HYPOTHESIS_APPROVED');assert.equal(resumed.external_hypothesis_review,null);
  assert.equal(resumed.local_hypothesis_review.provider,'local_reviewer');assert.equal(resumed.local_hypothesis_review.json.verdict,'PASS');assert.equal(localCalls,1);assert.equal(externalCalls,1);
});

test("G3 explicit blocked Causal Scout recovery preserves completed Code Scout after real workflow failure",async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"debugai-g3-blocked-resume-")),repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));initializeRepo(repo);
  const io=new FakeDurableIo(),policy=new RepoPolicy({workspaceRoot:root}),calls={},diagnoserInputs=[];
  const normal=fakeAi(calls,diagnoserInputs);
  let failCausal=true;
  const aiCore={call:async(role,input)=>{
    if(role==="causal_scout"&&failCausal){
      failCausal=false;
      const error=new Error("AI_CORE_TIMEOUT");
      error.code="AI_CORE_TIMEOUT";
      error.meta={role:"causal_scout",retryable:false,timeout_class:"DEADLINE_ABORT"};
      throw error;
    }
    return normal.call(role,input);
  }};
  const authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:io});
  const w=createWorkflow({aiCore,authority,repoPolicy:policy,repositorySnapshot:()=>"git_fixture",externalReview:{hypothesis:async()=>({provider:"fixture",json:{verdict:"PASS"}})}});
  const accepted=await w.startAnalysis({repo,projectId:"P",rawRequest:"G3 fixture investigation",failure:{message:"fixture failure",requirements:{preserved_behavior:["existing"],forbidden_paths:["keep.js"],required_tests:["fixture"]}},localEvidence:[]});
  const runId=accepted.run_id;
  let terminal;
  for(let i=0;i<200;i++){
    terminal=authority.loadDurable(runId);
    if(["BLOCKED","DONE"].includes(terminal.state.job_status))break;
    await new Promise(resolve=>setTimeout(resolve,10));
  }
  assert.equal(terminal.state.job_status,"BLOCKED");
  assert.equal(terminal.manifest.workflow_cursor.step_id,"CAUSAL_SCOUT");
  assert.equal(calls.code_scout,1);
  const generation=terminal.state.generation;
  await assert.rejects(w.resumeAnalysis({runId}),/RUN_NOT_RECOVERABLE:BLOCKED/);
  const resumed=await w.resumeAnalysis({runId,recovery:{expected_generation:generation,expected_step:"CAUSAL_SCOUT",failure_code:"AI_CORE_TIMEOUT"}});
  assert.equal(resumed.run_id,runId);
  assert.equal(resumed.resumed,true);
  let progressed;
  for(let i=0;i<250;i++){
    progressed=authority.loadDurable(runId);
    if(["DONE","BLOCKED","FAILED"].includes(progressed.state.job_status))break;
    await new Promise(resolve=>setTimeout(resolve,10));
  }
  assert.equal(calls.code_scout,1,"completed Code Scout must not rerun");
  assert.equal(calls.causal_scout,1,"one successful Causal dispatch must follow the initial thrown timeout");
  assert.equal(progressed.manifest.policy_refs.g3_causal_manual_recovery_used,true);
  assert.ok(progressed.state.execution_epoch>=1);
});

test("blocked AI Core Unix startup error retains safe upstream identity across durable restart",async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"debugai-core-error-durable-")),repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));initializeRepo(repo);
  const io=new FakeDurableIo(),policy=new RepoPolicy({workspaceRoot:root}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:io}),events=[],secret="NEVER_PERSIST_PRIVATE_GATE_BODY";
  const aiCore={call:async role=>{
    if(role==="causal_scout"){
      const e=Object.assign(Error("AI Core HTTP 503"),{code:"AI_CORE_HTTP",meta:{role,retryable:false,status:503,dispatch_mode:"model_gates",upstream_reported_code:"BACKEND_UNIX_SOCKET_PROBE_FAILED",private_body:secret}});
      throw e;
    }
    return{content:JSON.stringify({relevant_files:[],call_path:[],contract_mismatch:null,excluded_files:[],unknowns:[]})};
  }};
  const wf=createWorkflow({aiCore,authority,repoPolicy:policy,repositorySnapshot:()=>"git_fixture",runtimeEvidence:{write:(runId,type,payload)=>events.push({runId,type,payload})}});
  const accepted=await wf.startAnalysis({repo,projectId:"P",rawRequest:"diagnose Unix socket failure",failure:{message:"Gate start failed"}});
  let durable;
  for(let i=0;i<100;i++){durable=authority.loadDurable(accepted.run_id);if(durable.state.job_status==="BLOCKED")break;await new Promise(r=>setTimeout(r,10));}
  assert.equal(durable.state.job_status,"BLOCKED");
  const recordPath=durable.manifest.workflow_input_refs.last_execution_failure;
  const original=io.readRecord(recordPath).payload;
  const restartAuthority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:io});
  const restored=restartAuthority.readDurableRecord(recordPath,{expectedSchema:"workflow-data/v1"}).payload;
  assert.deepEqual(restored,original);
  assert.equal(restored.code,"AI_CORE_HTTP");
  assert.equal(restored.role,"causal_scout");
  assert.equal(restored.upstream_http_status,503);
  assert.equal(restored.upstream_reported_code,"BACKEND_UNIX_SOCKET_PROBE_FAILED");
  assert.equal(restored.dispatch_mode,"model_gates");
  assert.equal(events.find(e=>e.type==="execution_failure")?.payload.upstream_reported_code,restored.upstream_reported_code);
  assert.doesNotMatch(JSON.stringify({restored,events}),/NEVER_PERSIST_PRIVATE_GATE_BODY/);
  await assert.rejects(wf.resumeAnalysis({runId:accepted.run_id}),/RUN_NOT_RECOVERABLE:BLOCKED/);
});

test("adaptive route executes isolated candidate before reviewer, keeps it unreleased, and reuses exact candidate on release",async t=>{
  const {RuntimeEvidenceStore}=require("../runtime-evidence.js");
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"debugai-adaptive-release-")),repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  fs.mkdirSync(repo);fs.writeFileSync(path.join(repo,"value.cjs"),"module.exports=x=>x>10;\n");
  fs.writeFileSync(path.join(repo,"check.cjs"),"const assert=require('node:assert/strict');const f=require('./value.cjs');assert.equal(f(10),true);\n");
  fs.writeFileSync(path.join(repo,"package.json"),JSON.stringify({scripts:{test:"node check.cjs"}}));
  fs.mkdirSync(runtimeRoot,{mode:0o700});
  const policy=new RepoPolicy({workspaceRoot:root}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:new FakeDurableIo()});
  const patchService=new PatchService({runtimeRoot,repoPolicy:policy}),runtimeEvidence=new RuntimeEvidenceStore(runtimeRoot),events=[];
  const rawRequest="Correct inclusive numeric boundary",requirements={requested_behavior:["At threshold 10 return true."],forbidden_paths:["check.cjs","package.json"],required_tests:["npm test"]};
  const failure={message:"Assertion mismatch",source_paths:["value.cjs"],test_paths:["check.cjs"],requirements};
  const red={kind:"deterministic_sandbox_check",check_type:"UNIT",name:"sandbox:test",status:"FAIL",executed:true,configured:true,timed_out:false,exit_code:1,stdout:"",stderr:"AssertionError [ERR_ASSERTION]: mismatch\n actual: false,\n expected: true,\n operator: 'strictEqual'",sandbox:{backend:"sidecar+landlock+seccomp",network:"CONTAINER_NETWORK_NONE",job_id:"red"}};
  const green={...red,status:"PASS",exit_code:0,stderr:"",sandbox:{...red.sandbox,job_id:"green"}};
  let isolated;
  const aiCore={call:async(role,opts)=>{
    events.push(role);const p=JSON.parse(opts.user);
    if(role==="diagnoser"){
      assert.equal(opts.thinkingOverride,false);
      const ids=p.localEvidence.filter(r=>r.payload.kind==="deterministic_sandbox_check"||r.payload.value?.path==="value.cjs").map(r=>r.evidence_id);
      return {content:JSON.stringify({diagnosis_status:"HYPOTHESES_RETAINED",hypotheses:[{id:"H1",status:"HYPOTHESIS",statement:"Boundary comparison excludes equality",evidence_refs:ids,counter_evidence_refs:[],falsification_condition:"Observe equal value returning true before repair"}],confirmed_root_cause:null,unsupported_claims:[]})};
    }
    if(role==="patch_engineer")return {content:JSON.stringify({operations:[{type:"replace",path:"value.cjs",old:"x>10",new:"x>=10"}],summary:"Include boundary"})};
    if(role==="local_reviewer"){
      assert.ok(isolated);assert.equal(p.candidate.id,isolated.id);
      assert.equal(fs.existsSync(path.join(patchService.candidates,isolated.id+".json")),false);
      const ids=p.evidence.filter(r=>r.payload?.kind==="deterministic_sandbox_check"||r.payload?.value?.path==="value.cjs").map(r=>r.evidence_id);
      return {content:JSON.stringify({verdict:"PASS",decision:"DONE",claims:[{type:"FACT",statement:"Source and failing reproduction agree with isolated candidate check",evidence_refs:ids}]})};
    }
    throw Error("UNEXPECTED_ROLE:"+role);
  }};
  const wf=createWorkflow({adaptiveLocalDiagnosis:true,aiCore,authority,repoPolicy:policy,patchService,runtimeEvidence,sandboxVerification:{
    collect:async()=>({status:"FINAL_INVALID",checks:[red]}),
    collectCandidate:async candidate=>{events.push("isolated");isolated=candidate;assert.equal(fs.existsSync(path.join(patchService.candidates,candidate.id+".json")),false);return{status:"FINAL_VALID",checks:[green],patch_candidate_id:candidate.id,patch_candidate_hash:candidate.candidate_hash};}
  }});
  const analysis=await wf.runAnalysis({repo,projectId:"local",rawRequest,failure});
  assert.equal(analysis.state,"HYPOTHESIS_APPROVED");
  assert.deepEqual(events,["diagnoser","patch_engineer","isolated","local_reviewer"]);
  assert.ok(analysis.adaptive_local.dispositions.every(d=>d.decision==="SATISFIED_BY_EVIDENCE"));
  assert.equal(fs.readFileSync(path.join(repo,"value.cjs"),"utf8"),"module.exports=x=>x>10;\n");
  const request={runId:analysis.run_id,analysis,repo,selectedPaths:["value.cjs"],context:{requirements},task:rawRequest};
  await assert.rejects(wf.patchCandidate({...request,task:"different change"}),/ADAPTIVE_CANDIDATE_RELEASE_INPUT_MISMATCH/);
  const out=await wf.patchCandidate(request);assert.equal(out.candidate.id,isolated.id);assert.equal(out.candidate_verification.status,"FINAL_VALID");
  assert.equal(patchService.load(isolated.id).candidate_hash,isolated.candidate_hash);
  assert.deepEqual(events,["diagnoser","patch_engineer","isolated","local_reviewer"]);
});

test("chat-origin single writer admission and archive retention",async t=>{
 const {DurableWriterLock}=require("../.."+"/orchestrator/durable-writer-lock.js");
 const {DurableFileIO}=require("../.."+"/orchestrator/durable-file-io.js");
 const {archiveTerminalRun}=require("../control/durable-run-archive.js");
 const {gcArchivedTerminalRuns}=require("../control/storage-retention.js");
 const crypto=require("node:crypto");
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"debugai-chat-origin-"));
 const repo=path.join(root,"repo"),other=path.join(root,"other"),runtimeRoot=path.join(root,"runtime");
 initializeRepo(repo);initializeRepo(other);fs.mkdirSync(runtimeRoot,{mode:0o700});
 const policy=new RepoPolicy({workspaceRoot:root}),calls={},inputs=[];
 let lock,authority,io,w,release;
 const gate=new Promise(r=>{release=r;});
 t.after(()=>{release();lock?.close();fs.rmSync(root,{recursive:true,force:true});});
 function open(hold=false){
   lock=DurableWriterLock.acquire({root:path.join(runtimeRoot,"durable")});io=new DurableFileIO({writerLock:lock});
   authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:io});
   w=createWorkflow({authority,repoPolicy:policy,aiCore:fakeAi(calls,inputs),repositorySnapshot:()=>"git_chat_origin_fixture",externalReview:{hypothesis:async()=>({provider:"fixture",json:{verdict:"PASS"}})},recoveryHooks:hold?{beforeResearcherWorkUnit:async({unit})=>{if(unit.work_unit_id==="researcher.A")await gate;}}:null});
 }
 open(true);
 const origin={chat_id:crypto.randomUUID(),turn_id:crypto.randomUUID()},internal={chatOrigin:origin,commandMode:"AUTO"};
 const input={repo,rawRequest:"inspect once",failure:{message:"fixture failure"},localEvidence:[]};
 const [first,duplicate]=await Promise.all([w.startAnalysis(input,internal),w.startAnalysis(input,internal)]);
 assert.equal(first.state,"RUNNING");assert.equal(duplicate.state,"ALREADY_RUNNING");assert.equal(first.run_id,duplicate.run_id);
 assert.equal(authority.listRunIds().length,1);
 assert.equal(w.status(first.run_id).auto_assessment.decision,"LOCAL_CONTINUE");
 assert.equal(w.findChatAnalysis(origin).run_id,first.run_id);
 assert.equal(authority.findChatOrigin(origin).receipt.accepted_run_id,first.run_id);
 await assert.rejects(w.startAnalysis({...input,repo:other},internal),/CHAT_ORIGIN_REQUEST_CONFLICT/);
 await assert.rejects(w.startAnalysis(input,{chatOrigin:origin,commandMode:"QWEN_ONLY"}),/CHAT_ORIGIN_REQUEST_CONFLICT/);
 await assert.rejects(w.startAnalysis({...input,rawRequest:"different intent"},internal),/CHAT_ORIGIN_REQUEST_CONFLICT/);
 await assert.rejects(w.startAnalysis({...input,localEvidence:[{observation:"different evidence"}]},internal),/CHAT_ORIGIN_REQUEST_CONFLICT/);
 release();
 for(let i=0;i<400;i++){if(authority.loadDurable(first.run_id).state.job_status==="DONE")break;await new Promise(r=>setTimeout(r,10));}
 assert.equal(authority.loadDurable(first.run_id).state.job_status,"DONE");
 const finalRef=authority.loadDurable(first.run_id).manifest.workflow_input_refs.chat_final_analysis;
 const final=authority.readDurableRecord(finalRef,{expectedSchema:"workflow-data/v1"});
 assert.equal(final.run_id,first.run_id);
 assert.equal(final.payload.input_digest,authority.findChatOrigin(origin).receipt.input_digest);
 assert.equal(final.payload.analysis.run_id,first.run_id);
 assert.equal(authority.loadDurable(first.run_id).manifest.workflow_cursor.step_result_ref,finalRef);
 await assert.rejects(w.patchCandidate({runId:first.run_id,repo,selectedPaths:["a.js"],analysis:{external_hypothesis_review:{json:{verdict:"PASS"}}}}),/CHAT_PATCH_ROLE_NOT_ADMITTED/);
 const observed=w.status(first.run_id).auto_assessment;assert.equal(observed.reason,"HYPOTHESIS_APPROVED");assert.equal(observed.task_completion,"NOT_ESTABLISHED");assert.equal(observed.external_dispatch,"NOT_REQUESTED");
 const measured=JSON.stringify(calls);
 lock.close();open(false);
 const after=await w.startAnalysis(input,internal);
 assert.equal(after.state,"ALREADY_ACCEPTED");assert.equal(after.job_status,"DONE");assert.equal(after.run_id,first.run_id);
 assert.equal(JSON.stringify(calls),measured);
 const ref=authority.findChatOrigin(origin).receipt.input_ref;
 const original=io.readRecord(ref);
 io.replaceRecord(ref,{...original,payload:{...original.payload,raw_request:"tampered"}});
 await assert.rejects(w.startAnalysis(input,internal),/DURABLE_ANALYSIS_INPUT_DIGEST_MISMATCH/);
 io.replaceRecord(ref,original);
 // Use a deterministic receiving fixture; the local archive/GC/IO paths are real.
 const received=[];
 const archived=await archiveTerminalRun({authority,runId:first.run_id,now:1,tgserver:{log:async event=>{received.push(event);return{status:"accepted"};}}});
 assert.ok(received.length>1);assert.equal(archived.receipt.record_count,received.length-1);
 const gc=gcArchivedTerminalRuns({authority,now:archived.receipt.eligible_for_local_gc_at});
 assert.deepEqual(gc.errors,[]);assert.equal(gc.deleted.length,1);
 assert.equal(authority.listRunIds().length,0);
 lock.close();open(false);
 const replay=await w.startAnalysis(input,internal);
 assert.equal(replay.state,"ALREADY_ACCEPTED");assert.equal(replay.run_id,first.run_id);assert.equal(replay.job_status,null);
 assert.equal(w.findChatAnalysis(origin).state,"ACCEPTED_STATUS_UNAVAILABLE");
 assert.equal(authority.listRunIds().length,0);
 assert.equal(JSON.stringify(calls),measured);
});
test("chat-origin initial commit outcome unknown recovers the same admitted run",async t=>{
 const {DurableWriterLock}=require("../../orchestrator/durable-writer-lock.js");
 const {DurableFileIO}=require("../../orchestrator/durable-file-io.js");
 const crypto=require("node:crypto"),root=fs.mkdtempSync(path.join(os.tmpdir(),"debugai-chat-fault-"));
 const repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");initializeRepo(repo);fs.mkdirSync(runtimeRoot,{mode:0o700});
 const policy=new RepoPolicy({workspaceRoot:root}),calls={},inputs=[],origin={chat_id:crypto.randomUUID(),turn_id:crypto.randomUUID()};
 let lock,authority,w,fault=true;
 t.after(()=>{lock?.close();fs.rmSync(root,{recursive:true,force:true});});
 function open(inject){
  lock=DurableWriterLock.acquire({root:path.join(runtimeRoot,"durable")});
  const io=new DurableFileIO({writerLock:lock,faultInjector:inject?({stage,relativePath})=>{if(fault&&stage==="AFTER_DIRECTORY_FSYNC"&&relativePath.startsWith("durable/run-state-v2/")){fault=false;throw new Error("fixture power interruption");}}:null});
  authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:io});
  w=createWorkflow({authority,repoPolicy:policy,aiCore:fakeAi(calls,inputs),repositorySnapshot:()=>"git_chat_origin_fault",externalReview:{hypothesis:async()=>({provider:"fixture",json:{verdict:"PASS"}})}});
 }
 const input={repo,rawRequest:"recover accepted chat",failure:{message:"fixture failure"}};
 open(true);
 const find=authority.findChatOrigin.bind(authority);let reconciliationCalls=0;
 authority.findChatOrigin=value=>{if(++reconciliationCalls===2)throw Object.assign(new Error("DURABLE_WRITE_OUTCOME_UNKNOWN"),{code:"DURABLE_WRITE_OUTCOME_UNKNOWN"});return find(value);};
 await assert.rejects(w.startAnalysis(input,{chatOrigin:origin}),/DURABLE_WRITE_OUTCOME_UNKNOWN/);
 authority.findChatOrigin=find;
 assert.equal(Object.keys(calls).length,0);
 const sameProcess=authority.findChatOrigin(origin);assert.ok(sameProcess);
 lock.close();open(false);
 const recovered=authority.findChatOrigin(origin);
 assert.equal(recovered.receipt.accepted_run_id,sameProcess.receipt.accepted_run_id);assert.ok(recovered);
 const replay=await w.startAnalysis(input,{chatOrigin:origin});
 assert.equal(replay.state,"ALREADY_ACCEPTED");assert.equal(replay.run_id,recovered.receipt.accepted_run_id);
 assert.equal(authority.listRunIds().length,1);assert.equal(Object.keys(calls).length,0);
 const startup=await w.recoverStartup({awaitCompletion:true});
 assert.deepEqual(startup.claimed,[replay.run_id]);assert.equal(startup.completed[0].status,"fulfilled");
 assert.equal(authority.loadDurable(replay.run_id).state.job_status,"DONE");
 assert.equal(authority.listRunIds().length,1);
});

test("AUTO distinguishes infrastructure failure from verified local no-progress",async t=>{
 const {DurableWriterLock}=require("../../orchestrator/durable-writer-lock.js");
 const {DurableFileIO}=require("../../orchestrator/durable-file-io.js");
 const crypto=require("node:crypto"),root=fs.mkdtempSync(path.join(os.tmpdir(),"debugai-auto-observed-"));
 const repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");initializeRepo(repo);fs.mkdirSync(runtimeRoot,{mode:0o700});
 const lock=DurableWriterLock.acquire({root:path.join(runtimeRoot,"durable")});
 t.after(()=>{lock.close();fs.rmSync(root,{recursive:true,force:true});});
 const policy=new RepoPolicy({workspaceRoot:root}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:new DurableFileIO({writerLock:lock})});
 let failureCode="AI_CORE_HTTP",teacherCalls=0;
 const aiCore={call:async role=>{throw Object.assign(new Error(failureCode),{code:failureCode,meta:{role,retryable:false,status:503}});},
   commandModelStatus:()=>({configured_models:["qwen35","deepseek"]}),
   callCommandModel:async()=>{teacherCalls++;throw new Error("fixture must never dispatch external");}};
 const w=createWorkflow({authority,repoPolicy:policy,aiCore,repositorySnapshot:()=>"git_auto_fixture"});
 async function run(code){
  failureCode=code;
  const origin={chat_id:crypto.randomUUID(),turn_id:crypto.randomUUID()};
  const result=await w.startAnalysis({repo,rawRequest:"inspect "+code,failure:{message:"fixture"}},{chatOrigin:origin,commandMode:"AUTO"});
  for(let i=0;i<400;i++){if(authority.loadDurable(result.run_id).state.job_status==="BLOCKED")break;await new Promise(r=>setTimeout(r,10));}
  assert.equal(authority.loadDurable(result.run_id).state.job_status,"BLOCKED");
  const assessment=w.status(result.run_id).auto_assessment;
  assert.ok(assessment.evidence_refs.last_execution_failure);
  assert.equal(assessment.run_id,result.run_id);
  assert.equal(assessment.external_dispatch,"NOT_REQUESTED");
  assert.equal(assessment.task_completion,"NOT_ESTABLISHED");
  return assessment;
 }
 const infrastructure=await run("AI_CORE_HTTP");
 assert.equal(infrastructure.decision,"LOCAL_RECOVERY_REQUIRED");assert.equal(infrastructure.teacher_candidate,false);
 const noProgress=await run("ROLE_TOOL_REPEAT_NO_PROGRESS");
 assert.equal(noProgress.decision,"TEACHER_ASSISTANCE_CANDIDATE");assert.equal(noProgress.teacher_candidate,true);
 assert.equal(noProgress.external_admission_required,true);assert.equal(teacherCalls,0);
});

test("chat origin legacy reconciliation is one startup scan, not one scan per request",()=>{
 const crypto=require("node:crypto");
 for(const count of [1,10,100]){
  const authority=Object.create(RunAuthority.prototype);
  authority.chatOriginIndex=null;authority.pendingChatOrigins=new Set();
  const ids=Array.from({length:count},(_,i)=>"fixture_"+i);
  let scans=0,reads=0,bytes=0;
  const states=new Map(ids.map(id=>[id,{manifest:{policy_refs:{}},state:{run_id:id}}]));
  authority.listRunIds=()=>{scans++;return ids;};
  authority.readDurableRecord=()=>null;
  authority.loadDurable=id=>{reads++;const live=states.get(id)||null;bytes+=Buffer.byteLength(JSON.stringify(live));return live;};
  authority._chatOriginRecord=()=>null;
  const times=[];
  for(let i=0;i<30;i++){
   const start=process.hrtime.bigint();
   assert.equal(authority.findChatOrigin({chat_id:crypto.randomUUID(),turn_id:crypto.randomUUID()}),null);
   times.push(Number(process.hrtime.bigint()-start)/1e6);
  }
  assert.equal(scans,1);assert.equal(reads,count);
  const steady=times.slice(1).sort((a,b)=>a-b);
  console.log(JSON.stringify({history_runs:count,requests:30,initial_reads:reads,initial_bytes:bytes,steady_reads:0,steady_p95_ms:steady[Math.ceil(steady.length*.95)-1]}));
 }
});

test("chat initial commit lost receipt reports durable admission and a healthy writer resumes without GPT",async t=>{
 const {DurableWriterLock}=require("../../orchestrator/durable-writer-lock.js");
 const {DurableFileIO}=require("../../orchestrator/durable-file-io.js");
 const crypto=require("node:crypto"),root=fs.mkdtempSync(path.join(os.tmpdir(),"dq-accept-reconcile-"));
 const repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");initializeRepo(repo);fs.mkdirSync(runtimeRoot,{mode:0o700});
 let lock,authority,w,fault=true;
 const policy=new RepoPolicy({workspaceRoot:root}),calls={};
 t.after(()=>{lock?.close();fs.rmSync(root,{recursive:true,force:true});});
 function open(inject){
  lock=DurableWriterLock.acquire({root:path.join(runtimeRoot,"durable")});
  const io=new DurableFileIO({writerLock:lock,faultInjector:inject?({stage,relativePath})=>{if(fault&&stage==="AFTER_DIRECTORY_FSYNC"&&relativePath.startsWith("durable/run-state-v2/")){fault=false;throw Error("fixture lost initial receipt");}}:null});
  authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:io});
  w=createWorkflow({authority,repoPolicy:policy,aiCore:fakeAi(calls,[]),repositorySnapshot:()=>"git_chat_origin_live_fault",externalReview:{hypothesis:async()=>({provider:"fixture",json:{verdict:"PASS"}})}});
 }
 open(true);
 const origin={chat_id:crypto.randomUUID(),turn_id:crypto.randomUUID()},input={repo,rawRequest:"recover admitted task",failure:{message:"fixture failure"}};
 const accepted=await w.startAnalysis(input,{chatOrigin:origin});
 assert.equal(fault,false);assert.equal(accepted.state,"ALREADY_ACCEPTED");assert.equal(accepted.resumed,false);
 assert.equal(accepted.recovery_required,true);assert.equal(lock.faultCode,"DURABLE_STORAGE_WRITE_FAILED");
 assert.equal(authority.listRunIds().length,1);assert.equal(Object.keys(calls).length,0);
 assert.equal(authority.findChatOrigin(origin).receipt.accepted_run_id,accepted.run_id);
 assert.throws(()=>lock.assertWritable(),/DURABLE_WRITER_FAULTED/);
 lock.close();open(false);
 const startup=await w.recoverStartup({awaitCompletion:true});
 assert.deepEqual(startup.claimed,[accepted.run_id]);assert.equal(startup.completed[0].status,"fulfilled");
 const duplicate=await w.startAnalysis(input,{chatOrigin:origin});assert.equal(duplicate.run_id,accepted.run_id);
 assert.equal(authority.loadDurable(accepted.run_id).state.job_status,"DONE");
 assert.equal(authority.listRunIds().length,1);assert.equal(calls.diagnoser,1);
});

test("selected Local Reviewer executes the existing read-only verification on the accepted run",async t=>{
 const {DurableWriterLock}=require("../../orchestrator/durable-writer-lock.js");
 const {DurableFileIO}=require("../../orchestrator/durable-file-io.js");
 const crypto=require("node:crypto"),root=fs.mkdtempSync(path.join(os.tmpdir(),"dq-review-only-"));
 const repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");initializeRepo(repo);fs.mkdirSync(runtimeRoot,{mode:0o700});
 const lock=DurableWriterLock.acquire({root:path.join(runtimeRoot,"durable")});
 t.after(()=>{lock.close();fs.rmSync(root,{recursive:true,force:true});});
 const policy=new RepoPolicy({workspaceRoot:root}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:new DurableFileIO({writerLock:lock})});
 let checks=0;const roles=[];
 const route="a".repeat(64),aiCore={local_role_route_binding:route,commandModelStatus:()=>({configured_models:["qwen35","coder"]}),call:async()=>{throw new Error("LEGACY_ROLE_ROUTE_FORBIDDEN");},callRoleModel:async(role,options)=>{roles.push(role);return {content:JSON.stringify({verdict:"PASS",decision:"DONE",claims:[]})};}};
 const w=createWorkflow({authority,repoPolicy:policy,aiCore,repositorySnapshot:()=>"git_review_only",sandboxVerification:{collect:async actual=>{assert.equal(actual,repo);checks++;return {status:"FINAL_VALID",checks:[{status:"PASS",action:"package.test",pass:true}]};}}});
 const origin={chat_id:crypto.randomUUID(),turn_id:crypto.randomUUID()};
 const candidate={disposition:"PLAN",expected_decision:"verify",action_plan:["test","review"],model_selection:{roles:["local_reviewer"],policy:"necessary"},tool_selection:"existing",correction:"none",verification:"tests",completion_criteria:"verified",evidence_refs:[],unknowns:[]};
 const internal={chatOrigin:origin,commandMode:"QWEN_ONLY",researchRoles:["local_reviewer"],commandPlan:{case_id:"chat_dev_0123456789abcdef",planning_deadline_at:Date.now()+60000,candidate}};
 const input={repo,rawRequest:"verify",executionProfile:"QWEN_CODER"};
 // The authoritative admission checks happen after the asynchronous origin queue.
 const emptyBefore=authority.listRunIds().length;
 const cancelled=new AbortController();
 const pending=w.startAnalysis(input,{...internal,admissionSignal:cancelled.signal});cancelled.abort();
 await assert.rejects(pending,{code:"CHAT_CANCELLED"});
 assert.equal(authority.listRunIds().length,emptyBefore);
 const expired={...internal,commandPlan:{...internal.commandPlan,planning_deadline_at:Date.now()-1}};
 await assert.rejects(w.startAnalysis(input,expired),{code:"CHAT_DEADLINE_EXPIRED"});
 assert.equal(authority.listRunIds().length,emptyBefore);assert.equal(checks,0);
 const accepted=await w.startAnalysis(input,internal);
 for(let i=0;i<400;i++){if(authority.loadDurable(accepted.run_id).state.job_status==="DONE")break;await new Promise(r=>setTimeout(r,10));}
 const state=w.status(accepted.run_id);
 assert.equal(state.durable.job_status,"DONE",JSON.stringify(state.durable));
 assert.equal(state.chat_execution.execution_stage,"READ_ONLY_VERIFICATION");
 assert.equal(state.read_only_verification.verification.verification_id,accepted.run_id);
 assert.equal(state.read_only_verification.mission_complete,false);
 assert.equal(state.read_only_verification.verification.verdict,"PASS");
 assert.equal(state.read_only_verification.verification.local_review_error,null);
 assert.equal(checks,1);assert.deepEqual(roles,["local_reviewer"]);
 await assert.rejects(w.patchCandidate({runId:accepted.run_id,repo,selectedPaths:["a.js"]}),/READ_ONLY/);
 const replay=await w.startAnalysis(input,{...internal,admissionSignal:cancelled.signal});assert.equal(replay.run_id,accepted.run_id);assert.equal(checks,1);
});

test("AUTO pending readback failure preserves its run without starving independent entries",async()=>{
  const runIds=["run_auto_unreadable","run_auto_cancelled"],readbacks=[];
  let recoveryPhase=true,unreadable=true;
  const authority={
    durableEnabled:()=>true,
    inspectDurableRuns:()=>({recoverable:[],incompatible:[],terminal:runIds.map(run_id=>({
      run_id,reason:"BLOCKED",manifest:{workflow_input_refs:{auto_teacher_need:"fixture-ref"},policy_refs:{}}
    }))}),
    loadDurable(runId){
      if(recoveryPhase)throw Object.assign(new Error("fixture startup readback"),{code:"FIXTURE_STARTUP_READBACK"});
      readbacks.push(runId);
      if(runId===runIds[0]&&unreadable)throw Object.assign(new Error("fixture damaged record"),{code:"FIXTURE_DURABLE_READBACK"});
      if(runId===runIds[0])return null;
      return {manifest:{cancellation:{reason:"fixture"},policy_refs:{},workflow_input_refs:{}},state:{job_status:"CANCELLED"}};
    }
  };
  const workflow=createWorkflow({aiCore:{call:async()=>assert.fail("unexpected model call")},authority,
    autoTeachingProcessor:async()=>assert.fail("unexpected teacher call")});
  await workflow.recoverStartup();
  assert.equal(workflow.pendingAutoTeachingCount(),2);
  recoveryPhase=false;
  assert.deepEqual(await workflow.processPendingAutoTeaching(),[{run_id:runIds[0],error:"FIXTURE_DURABLE_READBACK"}]);
  assert.deepEqual(readbacks,runIds);
  assert.equal(workflow.pendingAutoTeachingCount(),1);
  unreadable=false;
  assert.deepEqual(await workflow.processPendingAutoTeaching(),[]);
  assert.equal(workflow.pendingAutoTeachingCount(),0);
});


test("independent research dispatches only the selected Causal Scout combinations",async t=>{
 const {DurableWriterLock}=require("../../orchestrator/durable-writer-lock.js");
 const {DurableFileIO}=require("../../orchestrator/durable-file-io.js");
 const crypto=require("node:crypto"),root=fs.mkdtempSync(path.join(os.tmpdir(),"dq-causal-research-"));
 const repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");initializeRepo(repo);fs.mkdirSync(runtimeRoot,{mode:0o700});
 const lock=DurableWriterLock.acquire({root:path.join(runtimeRoot,"durable")});
 t.after(()=>{lock.close();fs.rmSync(root,{recursive:true,force:true});});
 const policy=new RepoPolicy({workspaceRoot:root}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:new DurableFileIO({writerLock:lock})});
 const calls=[];
 const aiCore={local_role_route_binding:"a".repeat(64),commandModelStatus:()=>({configured_models:["qwen35","coder"]}),call:async()=>assert.fail("legacy route"),callRoleModel:async(role,opts)=>{
  calls.push(role);
  const content=role==="code_scout"?{facts:[]}:role==="causal_scout"?{claims:[{type:"UNKNOWN",statement:"Insufficient causal evidence"}]}:role==="researcher"?{research_status:"INSUFFICIENT_EVIDENCE",answer:"Insufficient evidence",evidence_refs:[],rejected_source_refs:[],contradictions:[],bound_version:"test/v1"}:assert.fail("unselected role "+role);
  return {content:JSON.stringify(content)};
 }};
 const workflow=createWorkflow({authority,repoPolicy:policy,aiCore,repositorySnapshot:()=>"git_causal_research"});
 for(const roles of [["causal_scout"],["code_scout","causal_scout"],["causal_scout","researcher"],["code_scout","causal_scout","researcher"]]){
  calls.length=0;
  const origin={chat_id:crypto.randomUUID(),turn_id:crypto.randomUUID()};
  const candidate={disposition:"PLAN",expected_decision:"inspect causes",action_plan:["inspect"],model_selection:{roles,policy:"necessary"},tool_selection:"existing",correction:"none",verification:"read-only",completion_criteria:"evidence",evidence_refs:[],unknowns:[]};
  const internal={chatOrigin:origin,commandMode:"QWEN_ONLY",researchRoles:roles,commandPlan:{case_id:"chat_dev_0123456789abcdef",planning_deadline_at:Date.now()+60000,candidate}};
  const input={repo,rawRequest:"inspect causes",executionProfile:"QWEN_CODER"};
  const accepted=await workflow.startAnalysis(input,internal);
  for(let i=0;i<400;i++){if(authority.loadDurable(accepted.run_id).state.job_status==="DONE")break;await new Promise(r=>setTimeout(r,10));}
  const result=workflow.status(accepted.run_id);
  assert.equal(result.durable.job_status,"DONE",JSON.stringify(result.durable));
  assert.deepEqual(result.read_only_research.selected_roles,roles);
  assert.deepEqual([...new Set(calls)].sort(),[...roles].sort());
  assert.equal(result.read_only_research.scouts.length,roles.filter(r=>r.endsWith("_scout")).length);
  assert.equal(result.read_only_research.mission_complete,false);
  assert.equal(result.read_only_research.patch_applied,false);
  await assert.rejects(workflow.patchCandidate({runId:accepted.run_id,repo,selectedPaths:["a.js"]}),/READ_ONLY/);
  const n=calls.length;assert.equal((await workflow.startAnalysis(input,internal)).run_id,accepted.run_id);assert.equal(calls.length,n);
 }
});


test("independent mutation recovers one explicitly named, diagnosed source without a Scout path; ambiguous or unsupported scope stays blocked",async t=>{
 const {DurableWriterLock}=require("../../orchestrator/durable-writer-lock.js");
 const {DurableFileIO}=require("../../orchestrator/durable-file-io.js");
 const {RuntimeEvidenceStore}=require("../runtime-evidence.js");
 const crypto=require("node:crypto"),root=fs.mkdtempSync(path.join(os.tmpdir(),"dq-explicit-patch-scope-"));
 const repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");initializeRepo(repo);fs.mkdirSync(runtimeRoot,{mode:0o700});
 fs.writeFileSync(path.join(repo,"b.js"),"module.exports=0;\n");
 const lock=DurableWriterLock.acquire({root:path.join(runtimeRoot,"durable")});
 t.after(()=>{lock.close();fs.rmSync(root,{recursive:true,force:true});});
 const policy=new RepoPolicy({workspaceRoot:root}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:new DurableFileIO({writerLock:lock})});
 const patchService=new PatchService({runtimeRoot,repoPolicy:policy}),runtimeEvidence=new RuntimeEvidenceStore(runtimeRoot);
 const calls=[],checked=[];
 let mode="supported";
 const aiCore={local_role_route_binding:"a".repeat(64),commandModelStatus:()=>({configured_models:["qwen35","coder"]}),call:async()=>assert.fail("legacy route"),callRoleModel:async(role,model,opts)=>{
  calls.push(role);
  assert.equal(model,["code_scout","patch_engineer"].includes(role)?"coder":"qwen35");
  const p=JSON.parse(opts.user);
  let content;
  if(role==="code_scout")content={relevant_files:[],call_path:[],contract_mismatch:null,excluded_files:mode==="excluded"?["a.js"]:[],unknowns:[]};
  else if(role==="causal_scout")content={claims:[{type:"UNKNOWN",statement:"No extra causal observation"}]};
  else if(role==="researcher")content={research_status:"INSUFFICIENT_EVIDENCE",answer:"No additional evidence",evidence_refs:[],rejected_source_refs:[],contradictions:[],bound_version:"test/v1"};
  else if(role==="diagnoser"){
   const source=p.localEvidence.find(r=>r.payload?.kind==="initial_source"&&r.payload.value?.path==="a.js");
   assert.ok(source);
   const refs=mode==="unsupported"?[p.localEvidence.find(r=>r.payload?.kind==="fixture_observation").evidence_id]:[source.evidence_id];
   content={diagnosis_status:"HYPOTHESES_RETAINED",hypotheses:[{id:"H1",status:"HYPOTHESIS",statement:"The module exports the wrong value",evidence_refs:refs,counter_evidence_refs:[],falsification_condition:"Observe the requested value in the original source"}],confirmed_root_cause:null,unsupported_claims:[]};
  }else if(role==="patch_engineer")content={operations:[{type:"replace",path:"a.js",old:"42",new:"43"}],summary:"Correct exported value"};
  else assert.fail("unexpected role "+role);
  return {content:JSON.stringify(content)};
 }};
 const w=createWorkflow({authority,repoPolicy:policy,aiCore,patchService,runtimeEvidence,
   externalReview:{hypothesis:async()=>({provider:"fixture",json:{verdict:"PASS"}})},
   sandboxVerification:{collect:async()=>({status:"FINAL_INVALID",checks:[]}),collectCandidate:async candidate=>{
    checked.push(candidate.id);
    return {status:"FINAL_VALID",checks:[],patch_candidate_id:candidate.id,patch_candidate_hash:candidate.candidate_hash};
   }}});
 const fullRoles=["code_scout","causal_scout","researcher","diagnoser","local_reviewer","patch_engineer"];
 for(const [scenario,rawRequest,roles=fullRoles] of [["supported","Correct a.js to export 43"],["supported","Correct a.js to export 43",["code_scout","diagnoser","local_reviewer","patch_engineer"]],["ambiguous","Correct a.js or b.js to export 43"],["unsupported","Correct a.js to export 43"],["excluded","Correct a.js to export 43"]]){
  mode=scenario;const callStart=calls.length,checkStart=checked.length;
  const origin={chat_id:crypto.randomUUID(),turn_id:crypto.randomUUID()};
  const candidate={disposition:"PLAN",expected_decision:"repair",action_plan:["inspect","repair","verify"],model_selection:{roles,policy:"necessary"},tool_selection:"existing",correction:"candidate only",verification:"Sandbox",completion_criteria:"verified and approved",evidence_refs:[],unknowns:[]};
  const internal={chatOrigin:origin,commandMode:"QWEN_ONLY",commandPlan:{case_id:"chat_dev_0123456789abcdef",planning_deadline_at:Date.now()+60000,candidate}};
  const input={repo,rawRequest,localEvidence:[{kind:"fixture_observation",value:"A user reports a wrong value"}],executionProfile:"QWEN_CODER"};
  const accepted=await w.startAnalysis(input,internal);
  for(let i=0;i<400;i++){
   const status=w.status(accepted.run_id);
   if(status.durable.job_status==="DONE"&&!status.durable.active_in_process)break;
   await new Promise(r=>setTimeout(r,10));
  }
  const status=w.status(accepted.run_id);
  assert.equal(status.durable.job_status,"DONE",JSON.stringify(status.durable));
  const result=await w.continueChatPatch(accepted.run_id);
  assert.ok(result,JSON.stringify(status));
  if(scenario==="supported"){
   assert.equal(result.status,"WAITING_APPROVAL",JSON.stringify(runtimeEvidence.list(accepted.run_id,{types:["chat_patch_continuation_failure"],limit:8})));
   assert.equal(result.patch_applied,false);
   assert.deepEqual(patchService.load(result.candidate_id).files,["a.js"]);
   assert.equal(w.chatPatchPreview({runId:accepted.run_id,chatOrigin:origin}).candidate_hash,result.candidate_hash);
   assert.equal(checked.length,checkStart+1);
   assert.ok(calls.slice(callStart).includes("diagnoser"));
   assert.ok(calls.slice(callStart).includes("patch_engineer"));
   assert.ok(calls.slice(callStart).every(role=>roles.includes(role)));
   if(!roles.includes("researcher"))assert.ok(!calls.slice(callStart).includes("researcher"));
  }else assert.equal(result.status,"CHAT_PATCH_SOURCE_SCOPE_UNRESOLVED");
  assert.equal(fs.readFileSync(path.join(repo,"a.js"),"utf8"),"module.exports=42;\n");
  assert.equal(fs.readFileSync(path.join(repo,"b.js"),"utf8"),"module.exports=0;\n");
 }
 assert.equal(calls.filter(x=>x==="patch_engineer").length,2);
 assert.equal(checked.length,2);
});


test("claim validation retains only fixed codes and indexes",()=>{
  const {claimValidationFailure}=require("../workflow.js");
  assert.deepEqual(claimValidationFailure(Error("ROLE_CLAIM_EVIDENCE_INVALID:diagnoser:FACT_EVIDENCE_REQUIRED:2|HYPOTHESIS_FALSIFICATION_REQUIRED:3|FACT_EVIDENCE_REQUIRED:2")),
    {role:"diagnoser",reasons:["FACT_EVIDENCE_REQUIRED:2","HYPOTHESIS_FALSIFICATION_REQUIRED:3"]});
  for(const value of ["ROLE_CLAIM_EVIDENCE_INVALID:diagnoser:PRIVATE_BODY", "ROLE_CLAIM_EVIDENCE_INVALID:unregistered:DECISION_INVALID","ROLE_CLAIM_EVIDENCE_INVALID:diagnoser:FACT_EVIDENCE_REQUIRED:2|PRIVATE_BODY","AI_CORE_HTTP:diagnoser:DECISION_INVALID"])
    assert.equal(claimValidationFailure(Error(value)),null);
});

test("durable claim failure keeps safe validator subtype and blocks unsupported facts",async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"debugai-claim-error-")),repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));initializeRepo(repo);
  const io=new FakeDurableIo(),policy=new RepoPolicy({workspaceRoot:root}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:io}),events=[];
  const aiCore={call:async role=>{
    if(role==="causal_scout")throw Object.assign(Error("ROLE_CLAIM_EVIDENCE_INVALID:causal_scout:FACT_EVIDENCE_REQUIRED:0"),{meta:{role,retryable:false}});
    return {content:JSON.stringify({relevant_files:[],call_path:[],contract_mismatch:null,excluded_files:[],unknowns:[]})};
  }};
  const wf=createWorkflow({aiCore,authority,repoPolicy:policy,repositorySnapshot:()=>"git_fixture",runtimeEvidence:{write:(runId,type,payload)=>events.push({runId,type,payload})}});
  const accepted=await wf.startAnalysis({repo,projectId:"P",rawRequest:"diagnose missing evidence",failure:{message:"failure"}});
  let durable;
  for(let i=0;i<100;i++){durable=authority.loadDurable(accepted.run_id);if(durable.state.job_status==="BLOCKED")break;await new Promise(r=>setTimeout(r,10));}
  assert.equal(durable.state.job_status,"BLOCKED");
  const saved=io.readRecord(durable.manifest.workflow_input_refs.last_execution_failure).payload;
  assert.equal(saved.code,"ROLE_CLAIM_EVIDENCE_INVALID");assert.deepEqual(saved.claim_validation,{role:"causal_scout",reasons:["FACT_EVIDENCE_REQUIRED:0"]});
  assert.deepEqual(events.find(e=>e.type==="execution_failure").payload.claim_validation,saved.claim_validation);
});

for(const externalConfigured of [false,true])test("personal hypothesis review uses local physical reviewer, external configured="+externalConfigured,async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"debugai-personal-review-")),repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");t.after(()=>fs.rmSync(root,{recursive:true,force:true}));initializeRepo(repo);
  const io=new FakeDurableIo(),policy=new RepoPolicy({workspaceRoot:root}),calls={},inputs=[],base=fakeAi(calls,inputs);let externalCalls=0;const localModels=[];
  const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",planning_model:"deepseek4b",local_role_route_binding:"a".repeat(64),commandModelStatus:()=>({configured_models:["deepseek4b","qwen38","mimo9b","dasd4b"]}),callRoleModel:async(role,model,payload)=>{if(role==="local_reviewer"){localModels.push(model);return{content:JSON.stringify({verdict:"PASS",decision:"DONE",claims:[]})};}return base.call(role,payload);}};
  const externalReview=externalConfigured?{hypothesis:async()=>{externalCalls++;throw Error("EXTERNAL_CALL_FORBIDDEN");}}:undefined;
  const authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:io}),workflow=createWorkflow({aiCore,authority,repoPolicy:policy,repositorySnapshot:()=>"git_fixture",externalReview});
  const result=await workflow.runAnalysis({repo,rawRequest:"diagnose fixture",failure:{message:"fixture failure"}});
  assert.equal(result.state,"HYPOTHESIS_APPROVED");assert.equal(result.external_hypothesis_review,null);assert.equal(result.local_hypothesis_review.json.verdict,"PASS");assert.deepEqual(localModels,["qwen38"]);assert.equal(externalCalls,0);
});

test("explicit personal missing-review recovery reuses same run and prior evidence; denies stale or duplicate recovery",async t=>{
 const {DurableWriterLock}=require("../../orchestrator/durable-writer-lock.js"),{DurableFileIO}=require("../../orchestrator/durable-file-io.js"),{makeDurableWorkflowStage}=require("../control/durable-workflow-stage.js");
 const crypto=require("node:crypto"),root=fs.mkdtempSync(path.join(os.tmpdir(),"personal-review-recover-")),repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");initializeRepo(repo);fs.mkdirSync(runtimeRoot,{mode:0o700});
 const lock=DurableWriterLock.acquire({root:path.join(runtimeRoot,"durable")});t.after(()=>{lock.close();fs.rmSync(root,{recursive:true,force:true});});
 const policy=new RepoPolicy({workspaceRoot:root}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:new DurableFileIO({writerLock:lock})});
 const calls=[],base=fakeAi({},[]);let revision="git_fixture";
 const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",planning_model:"deepseek4b",local_role_route_binding:"a".repeat(64),commandModelStatus:()=>({configured_models:["deepseek4b","qwen38","mimo9b","dasd4b"]}),callRoleModel:async(role,model,payload)=>{calls.push([role,model]);if(role==="local_reviewer")return{content:JSON.stringify({verdict:"PASS",decision:"DONE",claims:[]})};return base.call(role,payload);}};
 const w=createWorkflow({authority,repoPolicy:policy,aiCore,repositorySnapshot:()=>revision});
 const candidate={disposition:"PLAN",expected_decision:"diagnose",action_plan:["inspect","diagnose","review"],model_selection:{roles:["code_scout","diagnoser","local_reviewer"],policy:"necessary"},tool_selection:"existing",correction:"none",verification:"review",completion_criteria:"evidence",evidence_refs:[],unknowns:[]};
 const accepted=await w.startAnalysis({repo,rawRequest:"diagnose fixture",executionProfile:"PERSONAL_DEVELOPMENT"},{chatOrigin:{chat_id:crypto.randomUUID(),turn_id:crypto.randomUUID()},commandMode:"QWEN_ONLY",commandPlan:{case_id:"chat_dev_0123456789abcdef",planning_deadline_at:Date.now()+60000,candidate}});
 const runId=accepted.run_id;
 async function done(){for(let i=0;i<400;i++){const live=authority.loadDurable(runId);if(live.state.job_status==="DONE"&&!w.status(runId).durable.active_in_process)return live;await new Promise(r=>setTimeout(r,10));}assert.fail(JSON.stringify(w.status(runId)));}
 let live=await done();const refs=live.manifest.workflow_input_refs;
 // Reconstruct the older durable terminal outcome with the real stage writer.
 // All immutable diagnosis and context records remain unchanged.
 const final=authority.readDurableRecord(refs.chat_final_analysis),prior=final.payload;
 const empty=makeDurableWorkflowStage({runId,key:"external_review",payload:{external:null,local_hypothesis_review:null}});
 const old=makeDurableWorkflowStage({runId,key:"chat_final_analysis",payload:{...prior,analysis:{...prior.analysis,state:"AWAITING_EXTERNAL_HYPOTHESIS_REVIEW",external_hypothesis_review:null,local_hypothesis_review:null}}});
 await authority.commitDurable({runId,manifestPatch:{workflow_input_refs:{external_review:empty.path,chat_final_analysis:old.path},workflow_cursor:{step_result_ref:old.path}},immutableRecords:[{path:empty.path,record:empty.record},{path:old.path,record:old.record}]});
 live=authority.loadDurable(runId);const recovery={failure_code:"PERSONAL_LOCAL_REVIEW_NOT_DISPATCHED",expected_step:"FINAL_ANALYSIS",expected_generation:live.state.generation};
 await assert.rejects(w.resumeAnalysis({runId,recovery:{...recovery,expected_generation:recovery.expected_generation-1}}),/PERSONAL_REVIEW_RECOVERY_STATE_MISMATCH/);
 revision="git_other";await assert.rejects(w.resumeAnalysis({runId,recovery}),/PERSONAL_REVIEW_CONTEXT_BINDING_MISMATCH/);revision="git_fixture";
 const before=calls.length;assert.equal((await w.resumeAnalysis({runId,recovery})).run_id,runId);live=await done();
 assert.deepEqual(calls.slice(before),[["local_reviewer","qwen38"]]);assert.equal(live.manifest.workflow_input_refs.diagnosis,refs.diagnosis);assert.equal(live.manifest.workflow_input_refs.research_context,refs.research_context);
 assert.equal(live.manifest.policy_refs.personal_missing_review_recovery.previous_final_ref,old.path);assert.equal(authority.listRunIds().length,1);
 await assert.rejects(w.resumeAnalysis({runId,recovery:{...recovery,expected_generation:live.state.generation}}),/PERSONAL_REVIEW_RECOVERY_STATE_MISMATCH/);
});

test("chat candidate receipt cannot promote a rejected or unsettled candidate merely because sandbox checks are green",()=>{
 const {chatCandidateReceiptStatus}=require("../workflow.js");
 assert.equal(chatCandidateReceiptStatus("WAITING_APPROVAL","FINAL_VALID"),"WAITING_APPROVAL");
 for(const state of ["ESCALATION_REQUIRED","RESOLVING","FAILED",null])assert.equal(chatCandidateReceiptStatus(state,"FINAL_VALID"),"CANDIDATE_NOT_QUALIFIED");
 assert.equal(chatCandidateReceiptStatus("WAITING_APPROVAL","FINAL_INVALID"),"CANDIDATE_NOT_QUALIFIED");
});

for(const reviewed of [false,true,"replan"])test("new personal read-only graph dispatches distinct real repository tasks through existing durable role adapters; reviewed="+reviewed,async t=>{
 const {DurableWriterLock}=require("../../orchestrator/durable-writer-lock.js"),{DurableFileIO}=require("../../orchestrator/durable-file-io.js");
 const {RuntimeEvidenceStore}=require("../runtime-evidence.js"),{randomUUID}=require("node:crypto");
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"personal-live-graph-fixture-")),repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");
 initializeRepo(repo);fs.writeFileSync(path.join(repo,"b.js"),"module.exports=7;\n");fs.mkdirSync(runtimeRoot,{mode:0o700});
 const lock=DurableWriterLock.acquire({root:path.join(runtimeRoot,"durable")});t.after(()=>{lock.close();fs.rmSync(root,{recursive:true,force:true});});
 const policy=new RepoPolicy({workspaceRoot:root}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:new DurableFileIO({writerLock:lock})});
 const calls=[],seen=[];
 const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",planning_model:"deepseek4b",local_role_route_binding:"a".repeat(64),commandModelStatus:()=>({configured_models:["deepseek4b","qwen38","mimo9b","dasd4b"]}),callCommandModel:async(_model,opts)=>{assert.equal(reviewed,"replan");const p=JSON.parse(opts.user).task;assert.ok(p.case_id.startsWith("replan_"));const revised=structuredClone(plan);revised.model_selection.work_graph=revised.model_selection.work_graph.map(t=>t.task_id==="a"?{...t,task_id:"a_more",deliverable:"Inspect exact a.js export for the missing condition"}:{...t,depends_on:t.depends_on.map(id=>id==="a"?"a_more":id)});calls.push("replan");return {content:JSON.stringify(revised)};},callRoleModel:async(role,model,opts)=>{
  const p=JSON.parse(opts.user),task=p.assigned_task;
  calls.push(task.task_id);seen.push({task:task.task_id,model,dependencies:p.dependencies});
  if(role==="code_scout")return {content:JSON.stringify({relevant_files:task.paths,call_path:[],contract_mismatch:null,excluded_files:[],unknowns:reviewed==="replan"&&task.task_id==="a"?["Missing exact source condition"]:[]})};
  assert.equal(role,"local_reviewer");assert.equal(p.dependencies.length,2);
  const evidence=p.evidence.filter(e=>["research_original_requirement","research_deliverable_model_output"].includes(e.payload?.kind));
  if(reviewed)assert.equal(evidence.length,3);
  return {content:JSON.stringify({verdict:"PASS",decision:"DONE",claims:reviewed?[{type:"INFERENCE",statement:"ACCEPTANCE source: Both requested module source paths were inspected and the returned findings match the original task.",evidence_refs:[...evidence.map(e=>e.evidence_id),...p.evidence.filter(e=>e.payload?.kind==="initial_source").map(e=>e.evidence_id)]}]:[]})};
 }};
 const w=createWorkflow({aiCore,authority,repoPolicy:policy,runtimeEvidence:new RuntimeEvidenceStore(runtimeRoot)});
 const task=(task_id,kind,role,paths,depends_on=[])=>({task_id,kind,role,paths,depends_on,deliverable:"Inspect "+paths.join(" "),verification:"actual source",acceptance_ids:["source"]});
 const graph=[task("a","research","code_scout",["a.js"]),task("b","research","code_scout",["b.js"]),task("review","review","local_reviewer",[],["a","b"])];
 const plan={disposition:"PLAN",expected_decision:"Read two modules",action_plan:["Inspect independently","Review both"],model_selection:{roles:["code_scout","local_reviewer"],policy:"read only",work_graph:graph,...(reviewed?{acceptance_catalog:[{acceptance_id:"source",requirement:"Read a.js and b.js",verification:"Read and independently assess both original sources"}]}:{})},tool_selection:"source.read",correction:"none",verification:"evidence",completion_criteria:"source facts",evidence_refs:[],unknowns:[]};
 const input={repo,rawRequest:"Read a.js and b.js and review evidence; no changes.",executionProfile:"PERSONAL_DEVELOPMENT"};
 const opts={chatOrigin:{chat_id:randomUUID(),turn_id:randomUUID()},commandMode:"QWEN_ONLY",researchRoles:["code_scout","local_reviewer"],commandPlan:{case_id:"chat_dev_0123456789abcdef",planning_deadline_at:null,candidate:plan,graph_execution:"READ_ONLY_V1"}};
 const accepted=await w.startAnalysis(input,opts);
 for(let i=0;i<400;i++){const status=w.status(accepted.run_id);if(["DONE","BLOCKED"].includes(status.durable.job_status)&&!status.durable.active_in_process)break;await new Promise(r=>setTimeout(r,10));}
 const status=w.status(accepted.run_id);
 assert.equal(status.durable.job_status,"DONE",JSON.stringify(status.durable));
 assert.equal(status.chat_execution.execution_stage,"READ_ONLY_GRAPH");
 assert.deepEqual(calls.slice(0,2).sort(),["a","b"]);assert.equal(calls.at(-1),"review");
 if(reviewed==="replan"){assert.ok(calls.includes("replan"));assert.ok(calls.includes("a_more"));assert.equal(status.chat_execution.plan_revision,1);}
 assert.equal(seen.at(-1).model,"qwen38");assert.deepEqual(seen.at(-1).dependencies.map(x=>x.relevant_files[0]),["a.js","b.js"]);
 assert.deepEqual(status.read_only_research.graph_results.map(x=>x.status),["RESULT","RESULT","RESULT"]);
 assert.equal(status.read_only_research.mission_complete,false);
 if(reviewed){assert.equal(status.read_only_research.requested_result_complete,true,JSON.stringify(status.read_only_research));assert.equal(status.read_only_research.acceptance_review.complete,true);}else assert.notEqual(status.read_only_research.requested_result_complete,true);
 assert.equal(status.read_only_research.patch_applied,false);
 assert.equal(Object.keys(authority.loadDurable(accepted.run_id).manifest.workflow_input_refs).filter(k=>k.startsWith("graph_task_")).length,reviewed==="replan"?4:3);
 const priorCallCount=calls.length;assert.equal((await w.startAnalysis(input,opts)).run_id,accepted.run_id);assert.equal(calls.length,priorCallCount);
 assert.equal(fs.readFileSync(path.join(repo,"a.js"),"utf8"),"module.exports=42;\n");
 assert.equal(fs.readFileSync(path.join(repo,"b.js"),"utf8"),"module.exports=7;\n");
});

test("general development graph creates a real isolated candidate and invokes verification without fake diagnosis or checkout writes",async t=>{
 const {DurableWriterLock}=require("../../orchestrator/durable-writer-lock.js"),{DurableFileIO}=require("../../orchestrator/durable-file-io.js"),{RuntimeEvidenceStore}=require("../runtime-evidence.js"),{randomUUID}=require("node:crypto");
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"personal-general-graph-")),repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");
 initializeRepo(repo);fs.writeFileSync(path.join(repo,"package.json"),JSON.stringify({name:"fixture",scripts:{test:"node a.js"}}));fs.mkdirSync(runtimeRoot,{mode:0o700});
 const lock=DurableWriterLock.acquire({root:path.join(runtimeRoot,"durable")});t.after(()=>{lock.close();fs.rmSync(root,{recursive:true,force:true});});
 const policy=new RepoPolicy({workspaceRoot:root}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:new DurableFileIO({writerLock:lock})}),patchService=new PatchService({runtimeRoot,repoPolicy:policy});
 const calls=[],checks=[];let failCandidate=false,releaseRead,enteredRead,readGate,readStarted,fieldReceipt=null;
 const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",planning_model:"deepseek4b",local_role_route_binding:"a".repeat(64),commandModelStatus:()=>({configured_models:["deepseek4b","qwen38","mimo9b","dasd4b"]}),callRoleModel:async(role,model,opts)=>{
  calls.push(role);const p=JSON.parse(opts.user);
  if(role==="code_scout"){if(!failCandidate){enteredRead();await readGate;}return{content:JSON.stringify({relevant_files:["a.js"],call_path:[],contract_mismatch:null,excluded_files:[],unknowns:[]})};}
  if(role==="patch_engineer"){
   assert.equal(p.patch_packet.payload.basis_kind,"DEVELOPMENT_PLAN");assert.equal(p.patch_packet.payload.diagnosis_ref,undefined);
   assert.equal(p.patch_packet.payload.requirement_contract.input.verbatim_request,"Create b.js exporting 43; verify candidate; do not apply.");
   const field=p.patch_packet.payload.requirement_contract.input.verbatim_context.field_directive;
   if(failCandidate)assert.equal(field,undefined);else{assert.equal(field.directive_hash,fieldReceipt.directive_hash);assert.equal(field.instruction,"Use the existing CommonJS convention.");assert.deepEqual(p.patch_packet.payload.paths,["b.js"]);}
   return{content:JSON.stringify({operations:[{type:"create",path:"b.js",content:"module.exports="+(failCandidate?44:43)+";\n"}],summary:"New module"})};
  }
  assert.equal(role,"local_reviewer");const ids=p.verification_evidence.filter(e=>["file_change_scope","isolated_candidate_change","deterministic_sandbox_check"].includes(e.payload?.kind)).map(e=>e.evidence_id);assert.ok(ids.length>=3);assert.ok(ids.includes(p.requirement_input.evidence_id));assert.equal(p.requirement_input.raw_request,"Create b.js exporting 43; verify candidate; do not apply.");assert.deepEqual(Object.keys(p).sort(),failCandidate?["requirement_input","verification_evidence"]:["inherited_field_directives","requirement_input","verification_evidence"]);if(!failCandidate){assert.equal(p.inherited_field_directives[0].directive_hash,fieldReceipt.directive_hash);assert.equal(p.inherited_field_directives[0].task_id,"build");assert.match(opts.system,/not accept a directive as a factual observation/);}assert.deepEqual(p.verification_evidence.find(e=>e.payload?.kind==="file_change_scope").payload.value.selected_paths,["b.js"]);const checked=p.verification_evidence.filter(e=>e.payload?.kind==="deterministic_sandbox_check");assert.equal(checked.length,1);assert.equal(checked[0].payload.patch_candidate_id,checks.at(-1));
  return{content:JSON.stringify({verdict:failCandidate?"FAIL":"PASS",decision:failCandidate?"BLOCKED":"DONE",claims:[{type:"FACT",statement:"Candidate and actual verification receipt inspected",evidence_refs:ids}]})};
 }};
 // The fixture substitutes the worker transport, not candidate materialization
 // or the durable workflow. Execute exact candidate bytes in a temporary
 // fixture checkout; this is not qualification of the live Sandbox sidecar.
 const sandboxVerification={collect:async()=>assert.fail("general development must not require a failing baseline"),collectCandidate:async candidate=>{
   checks.push(candidate.id);assert.equal(candidate.operations[0].type,"create");assert.equal(candidate.operations[0].path,"b.js");assert.equal(fs.existsSync(path.join(repo,"b.js")),false);
   const isolated=fs.mkdtempSync(path.join(root,"candidate-"));fs.writeFileSync(path.join(isolated,"b.js"),candidate.operations[0].content);
   const testRun=require("node:child_process").spawnSync(process.execPath,["-e","require('node:assert/strict').equal(require('./b.js'),43)"],{cwd:isolated,encoding:"utf8"});
   return{status:testRun.status===0?"FINAL_VALID":"FINAL_INVALID",checks:[{kind:"deterministic_sandbox_check",check_type:"UNIT",name:"fixture:required-export",status:testRun.status===0?"PASS":"FAIL",executed:true,timed_out:false,exit_code:testRun.status,stdout:testRun.stdout,stderr:testRun.stderr,patch_candidate_id:candidate.id,patch_candidate_hash:candidate.candidate_hash}]};
 }};
 const w=createWorkflow({aiCore,authority,repoPolicy:policy,patchService,sandboxVerification,runtimeEvidence:new RuntimeEvidenceStore(runtimeRoot)});
 const task=(task_id,kind,role,paths,depends_on=[])=>({task_id,kind,role,paths,depends_on,deliverable:"New module "+task_id,verification:"export 43",acceptance_ids:["export"]});
 const graph=[task("read","research","code_scout",["a.js"]),task("build","candidate","patch_engineer",["b.js"],["read"]),task("verify","verification","tool",[],["build"]),task("review","review","local_reviewer",[],["verify"])];
 const plan={disposition:"PLAN",expected_decision:"Create module",action_plan:["Read","Build","Test","Review"],model_selection:{roles:["code_scout","patch_engineer","local_reviewer"],policy:"candidate only",work_graph:graph},tool_selection:"existing sandbox",correction:"create candidate",verification:"actual test",completion_criteria:"export 43",evidence_refs:[],unknowns:[]};
 for(const failure of [false,true]){
  failCandidate=failure;if(!failure){readGate=new Promise(r=>releaseRead=r);readStarted=new Promise(r=>enteredRead=r);}const input={repo,rawRequest:"Create b.js exporting 43; verify candidate; do not apply.",executionProfile:"PERSONAL_DEVELOPMENT"};
  const opts={chatOrigin:{chat_id:randomUUID(),turn_id:randomUUID()},commandMode:"QWEN_ONLY",commandPlan:{case_id:"chat_dev_0123456789abcdef",planning_deadline_at:null,candidate:plan,graph_execution:"DEVELOPMENT_V1"}};
  const accepted=await w.startAnalysis(input,opts);
  if(!failure){try{await Promise.race([readStarted,new Promise((_,reject)=>{const timer=setTimeout(()=>reject(Error("READ_NOT_STARTED")),5000);timer.unref();})]);const initial=authority.loadDurable(accepted.run_id);fieldReceipt=await w.resumeAnalysis({runId:accepted.run_id,field_directive:{directive_id:"build_choice",expected_generation:initial.state.generation,task_id:"build",instruction:"Use the existing CommonJS convention."}},{fieldDirectiveSource:"PERSONAL_LOOPBACK"});assert.equal(fieldReceipt.state,"ACCEPTED_PENDING");}finally{releaseRead();}}
  for(let i=0;i<400;i++){const st=w.status(accepted.run_id);if(["DONE","BLOCKED"].includes(st.durable.job_status)&&!st.durable.active_in_process)break;await new Promise(r=>setTimeout(r,10));}
  const st=w.status(accepted.run_id);
  assert.equal(st.durable.job_status,failure?"BLOCKED":"DONE",JSON.stringify(st.durable));
  assert.equal(st.durable.workflow_cursor.step_phase,failure?"BLOCKED":"DONE");
  assert.equal(st.development_graph.pending_reconciliation,false);
  assert.equal(st.chat_execution.execution_stage,"DEVELOPMENT_GRAPH");assert.equal(st.development_graph.state,failure?"DEVELOPMENT_GRAPH_INCOMPLETE":"CANDIDATE_TESTS_AND_REVIEW_OBSERVED",JSON.stringify(st.development_graph));
  assert.equal(st.development_graph.mission_complete,false);assert.equal(st.development_graph.patch_applied,false);
  assert.equal(st.development_graph.graph_results.find(x=>x.task_id==="verify").result.verification.status,failure?"FINAL_INVALID":"FINAL_VALID");
  assert.equal(fs.existsSync(path.join(repo,"b.js")),false);assert.equal(w.chatPatchPreview({runId:accepted.run_id,chatOrigin:opts.chatOrigin}),null);
  assert.equal((await w.startAnalysis(input,opts)).run_id,accepted.run_id);
 }
 assert.deepEqual(calls,["code_scout","patch_engineer","local_reviewer","code_scout","patch_engineer","local_reviewer"]);assert.equal(checks.length,2);
});

test("personal reviewer output boundary continues the same durable work item rather than replaying the original model call",async t=>{
 const {DurableWriterLock}=require("../../orchestrator/durable-writer-lock.js"),{DurableFileIO}=require("../../orchestrator/durable-file-io.js"),{RuntimeEvidenceStore}=require("../runtime-evidence.js"),{randomUUID}=require("node:crypto");
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"personal-output-continue-")),repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");
 initializeRepo(repo);fs.mkdirSync(runtimeRoot,{mode:0o700});
 const lock=DurableWriterLock.acquire({root:path.join(runtimeRoot,"durable")});t.after(()=>{lock.close();fs.rmSync(root,{recursive:true,force:true});});
 const policy=new RepoPolicy({workspaceRoot:root}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:new DurableFileIO({writerLock:lock})});
 const calls=[];
 const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",planning_model:"deepseek4b",local_role_route_binding:"a".repeat(64),commandModelStatus:()=>({configured_models:["deepseek4b","qwen38","mimo9b","dasd4b"]}),callRoleModel:async(role,model,opts)=>{
   if(role==="code_scout"){calls.push("scout");return{content:JSON.stringify({relevant_files:["a.js"],call_path:[],contract_mismatch:null,excluded_files:[],unknowns:[]})};}
   assert.equal(role,"local_reviewer");assert.equal(model,"qwen38");
   if(opts.outputEnvelope!=="ROLE_WORK_ITEM_V1"){calls.push("limit");throw Object.assign(Error("COMMAND_GATE_INCOMPLETE_RESPONSE"),{code:"COMMAND_GATE_INCOMPLETE_RESPONSE",meta:{completion_kind:"OUTPUT_LIMIT"}});}
   const input=JSON.parse(opts.user);
   assert.match(JSON.stringify(input),/original_user/);
   if(!calls.includes("continue")){calls.push("continue");return{content:JSON.stringify({status:"CONTINUE",progress:{evidence_refs:[],remaining_work:"Finish review",completed_claims:[{type:"UNKNOWN",statement:"Inspected source report lacks sufficient evidence"}]}})};}
   calls.push("complete");assert.match(JSON.stringify(input),/Inspected source/);
   return{content:JSON.stringify({status:"COMPLETE",result:{verdict:"INSUFFICIENT_EVIDENCE",decision:"INSUFFICIENT_EVIDENCE",claims:[]}})};
 }};
 const w=createWorkflow({aiCore,authority,repoPolicy:policy,runtimeEvidence:new RuntimeEvidenceStore(runtimeRoot)});
 const graph=[{task_id:"read",kind:"research",role:"code_scout",paths:["a.js"],depends_on:[],deliverable:"Read a.js",verification:"source",acceptance_ids:["source"]},{task_id:"review",kind:"review",role:"local_reviewer",paths:[],depends_on:["read"],deliverable:"Review source",verification:"evidence",acceptance_ids:["source"]}];
 const plan={disposition:"PLAN",expected_decision:"Read source",action_plan:["Inspect","Review"],model_selection:{roles:["code_scout","local_reviewer"],policy:"read only",work_graph:graph},tool_selection:"source.read",correction:"none",verification:"evidence",completion_criteria:"source facts",evidence_refs:[],unknowns:[]};
 const input={repo,rawRequest:"Read a.js and review source; no changes.",executionProfile:"PERSONAL_DEVELOPMENT"};
 const opts={chatOrigin:{chat_id:randomUUID(),turn_id:randomUUID()},commandMode:"QWEN_ONLY",researchRoles:["code_scout","local_reviewer"],commandPlan:{case_id:"chat_dev_0123456789abcdef",planning_deadline_at:null,candidate:plan,graph_execution:"READ_ONLY_V1"}};
 const accepted=await w.startAnalysis(input,opts);
 for(let i=0;i<400;i++){const st=w.status(accepted.run_id);if(["DONE","BLOCKED"].includes(st.durable.job_status)&&!st.durable.active_in_process)break;await new Promise(r=>setTimeout(r,10));}
 const st=w.status(accepted.run_id);assert.equal(st.durable.job_status,"DONE",JSON.stringify(st.durable));
 assert.deepEqual(calls,["scout","limit","continue","complete"]);
 assert.equal(st.read_only_research.local_review.verdict,"INSUFFICIENT_EVIDENCE");
 assert.equal(st.read_only_research.mission_complete,false);
 const refs=authority.loadDurable(accepted.run_id).manifest.workflow_input_refs;
 assert.equal(Object.keys(refs).filter(k=>k.startsWith("role_limit_")).length,1);
 const work=Object.entries(refs).find(([k])=>k.startsWith("role_work_item_"));assert.ok(work);
 const saved=authority.readDurableRecord(work[1]);assert.equal(saved.steps,2);assert.equal(saved.status,"COMPLETE");assert.deepEqual(saved.result.claims,[{type:"UNKNOWN",statement:"Inspected source report lacks sufficient evidence"}]);
});

test("actual rejected reviewer artifact is carried to the same Work Item without granting evidence membership",async t=>{
 const {DurableWriterLock}=require("../../orchestrator/durable-writer-lock.js"),{DurableFileIO}=require("../../orchestrator/durable-file-io.js"),{RuntimeEvidenceStore}=require("../runtime-evidence.js"),{randomUUID}=require("node:crypto");
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"personal-output-continue-")),repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");
 initializeRepo(repo);fs.mkdirSync(runtimeRoot,{mode:0o700});
 const lock=DurableWriterLock.acquire({root:path.join(runtimeRoot,"durable")});t.after(()=>{lock.close();fs.rmSync(root,{recursive:true,force:true});});
 const policy=new RepoPolicy({workspaceRoot:root}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:new DurableFileIO({writerLock:lock})});
 const calls=[];
 const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",planning_model:"deepseek4b",local_role_route_binding:"a".repeat(64),commandModelStatus:()=>({configured_models:["deepseek4b","qwen38","mimo9b","dasd4b"]}),callRoleModel:async(role,model,opts)=>{
   if(role==="code_scout"){calls.push("scout");return{content:JSON.stringify({relevant_files:["a.js"],call_path:[],contract_mismatch:null,excluded_files:[],unknowns:[]})};}
   assert.equal(role,"local_reviewer");assert.equal(model,"qwen38");
   if(opts.outputEnvelope!=="ROLE_WORK_ITEM_V1"){calls.push("rejected");return {content:JSON.stringify({verdict:"FAIL",decision:"DONE",claims:"incorrect claim array",password:"fixture-private-credential"})};}
   const input=JSON.parse(opts.user);
   assert.match(JSON.stringify(input),/original_user/);
   assert.match(JSON.stringify(input),/rejected_artifact_data_only/);assert.match(JSON.stringify(input),/incorrect claim array/);assert.doesNotMatch(JSON.stringify(input),/fixture-private-credential/);
   if(!calls.includes("continue")){calls.push("continue");return{content:JSON.stringify({status:"CONTINUE",progress:{evidence_refs:[],remaining_work:"Finish review",completed_claims:[{type:"UNKNOWN",statement:"Inspected source report lacks sufficient evidence"}]}})};}
   calls.push("complete");assert.match(JSON.stringify(input),/Inspected source/);
   return{content:JSON.stringify({status:"COMPLETE",result:{verdict:"INSUFFICIENT_EVIDENCE",decision:"INSUFFICIENT_EVIDENCE",claims:[]}})};
 }};
 const w=createWorkflow({aiCore,authority,repoPolicy:policy,runtimeEvidence:new RuntimeEvidenceStore(runtimeRoot)});
 const graph=[{task_id:"read",kind:"research",role:"code_scout",paths:["a.js"],depends_on:[],deliverable:"Read a.js",verification:"source",acceptance_ids:["source"]},{task_id:"review",kind:"review",role:"local_reviewer",paths:[],depends_on:["read"],deliverable:"Review source",verification:"evidence",acceptance_ids:["source"]}];
 const plan={disposition:"PLAN",expected_decision:"Read source",action_plan:["Inspect","Review"],model_selection:{roles:["code_scout","local_reviewer"],policy:"read only",work_graph:graph},tool_selection:"source.read",correction:"none",verification:"evidence",completion_criteria:"source facts",evidence_refs:[],unknowns:[]};
 const input={repo,rawRequest:"Read a.js and review source; no changes.",executionProfile:"PERSONAL_DEVELOPMENT"};
 const opts={chatOrigin:{chat_id:randomUUID(),turn_id:randomUUID()},commandMode:"QWEN_ONLY",researchRoles:["code_scout","local_reviewer"],commandPlan:{case_id:"chat_dev_0123456789abcdef",planning_deadline_at:null,candidate:plan,graph_execution:"READ_ONLY_V1"}};
 const accepted=await w.startAnalysis(input,opts);
 for(let i=0;i<400;i++){const st=w.status(accepted.run_id);if(["DONE","BLOCKED"].includes(st.durable.job_status)&&!st.durable.active_in_process)break;await new Promise(r=>setTimeout(r,10));}
 const st=w.status(accepted.run_id);assert.equal(st.durable.job_status,"DONE",JSON.stringify(st.durable));
 assert.deepEqual(calls,["scout","rejected","continue","complete"]);
 assert.equal(st.read_only_research.local_review.verdict,"INSUFFICIENT_EVIDENCE");
 assert.equal(st.read_only_research.mission_complete,false);
 const refs=authority.loadDurable(accepted.run_id).manifest.workflow_input_refs;
 assert.equal(Object.keys(refs).filter(k=>k.startsWith("role_limit_")).length,1);
 const rejectionRef=Object.entries(refs).find(([k])=>k.startsWith("role_limit_"));const rejection=authority.readDurableRecord(rejectionRef[1]).payload;assert.equal(rejection.reason,"RESULT_VALIDATION");assert.equal(rejection.rejected_artifact_data_only.result.claims,"incorrect claim array");assert.equal(rejection.rejected_artifact_data_only.result.password,"[REDACTED]");
 const work=Object.entries(refs).find(([k])=>k.startsWith("role_work_item_"));assert.ok(work);
 const saved=authority.readDurableRecord(work[1]);assert.equal(saved.steps,2);assert.equal(saved.status,"COMPLETE");assert.deepEqual(saved.result.claims,[{type:"UNKNOWN",statement:"Inspected source report lacks sufficient evidence"}]);
});

test("lost research child completion response is reconciled by the same graph without model replay",async t=>{
 const {DurableWriterLock}=require("../../orchestrator/durable-writer-lock.js"),{DurableFileIO}=require("../../orchestrator/durable-file-io.js"),{RuntimeEvidenceStore}=require("../runtime-evidence.js"),{randomUUID}=require("node:crypto");
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"personal-output-continue-")),repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");
 initializeRepo(repo);fs.mkdirSync(runtimeRoot,{mode:0o700});
 const lock=DurableWriterLock.acquire({root:path.join(runtimeRoot,"durable")});t.after(()=>{lock.close();fs.rmSync(root,{recursive:true,force:true});});
 const policy=new RepoPolicy({workspaceRoot:root}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:new DurableFileIO({writerLock:lock})});
 const calls=[];let interrupted=false;
 const commit=authority.commitDurable.bind(authority);
 authority.commitDurable=async input=>{const result=await commit(input);if(!interrupted&&input.immutableRecords?.some(x=>x.record?.schema==="role-work-item-continuation/v1"&&x.record.status==="COMPLETE")){interrupted=true;throw Object.assign(Error("AI_CORE_TIMEOUT"),{code:"AI_CORE_TIMEOUT"});}return result;};
 const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",planning_model:"deepseek4b",local_role_route_binding:"a".repeat(64),commandModelStatus:()=>({configured_models:["deepseek4b","qwen38","mimo9b","dasd4b"]}),callRoleModel:async(role,model,opts)=>{
   if(role==="local_reviewer"){calls.push("review");return {content:JSON.stringify({verdict:"INSUFFICIENT_EVIDENCE",decision:"INSUFFICIENT_EVIDENCE",claims:[]})};}
   assert.equal(role,"code_scout");
   if(opts.outputEnvelope!=="ROLE_WORK_ITEM_V1"){calls.push("limit");throw Object.assign(Error("COMMAND_GATE_INCOMPLETE_RESPONSE"),{code:"COMMAND_GATE_INCOMPLETE_RESPONSE",meta:{completion_kind:"OUTPUT_LIMIT"}});}
   calls.push("complete");
   return {content:JSON.stringify({status:"COMPLETE",result:{relevant_files:["a.js"],call_path:[],contract_mismatch:null,excluded_files:[],unknowns:[]}})};
 }};
 const w=createWorkflow({aiCore,authority,repoPolicy:policy,runtimeEvidence:new RuntimeEvidenceStore(runtimeRoot)});
 const graph=[{task_id:"read",kind:"research",role:"code_scout",paths:["a.js"],depends_on:[],deliverable:"Read a.js",verification:"source",acceptance_ids:["source"]},{task_id:"review",kind:"review",role:"local_reviewer",paths:[],depends_on:["read"],deliverable:"Review source",verification:"evidence",acceptance_ids:["source"]}];
 const plan={disposition:"PLAN",expected_decision:"Read source",action_plan:["Inspect","Review"],model_selection:{roles:["code_scout","local_reviewer"],policy:"read only",work_graph:graph},tool_selection:"source.read",correction:"none",verification:"evidence",completion_criteria:"source facts",evidence_refs:[],unknowns:[]};
 const input={repo,rawRequest:"Read a.js and review source; no changes.",executionProfile:"PERSONAL_DEVELOPMENT"};
 const opts={chatOrigin:{chat_id:randomUUID(),turn_id:randomUUID()},commandMode:"QWEN_ONLY",researchRoles:["code_scout","local_reviewer"],commandPlan:{case_id:"chat_dev_0123456789abcdef",planning_deadline_at:null,candidate:plan,graph_execution:"READ_ONLY_V1"}};
 const accepted=await w.startAnalysis(input,opts);
 for(let i=0;i<400;i++){const st=w.status(accepted.run_id);if(["DONE","BLOCKED"].includes(st.durable.job_status)&&!st.durable.active_in_process)break;await new Promise(r=>setTimeout(r,10));}
 const st=w.status(accepted.run_id);assert.equal(st.durable.job_status,"DONE",JSON.stringify(st.durable));
 assert.equal(interrupted,true);assert.deepEqual(calls,["limit","complete","review"]);
 assert.equal(st.read_only_research.local_review.verdict,"INSUFFICIENT_EVIDENCE");
 assert.equal(st.read_only_research.mission_complete,false);
 const refs=authority.loadDurable(accepted.run_id).manifest.workflow_input_refs;
 assert.equal(Object.keys(refs).filter(k=>k.startsWith("role_limit_")).length,1);
 const work=Object.entries(refs).find(([k])=>k.startsWith("role_work_item_"));assert.ok(work);
 const saved=authority.readDurableRecord(work[1]);assert.equal(saved.steps,1);assert.equal(saved.status,"COMPLETE");assert.deepEqual(saved.result.relevant_files,["a.js"]);assert.equal(st.read_only_research.graph_results[0].status,"RESULT");assert.equal(st.read_only_research.pending_reconciliation,false);
});

test("lost committed CONTINUE is recovered by advancing to the next step, not replaying the first",async t=>{
 const {DurableWriterLock}=require("../../orchestrator/durable-writer-lock.js"),{DurableFileIO}=require("../../orchestrator/durable-file-io.js"),{RuntimeEvidenceStore}=require("../runtime-evidence.js"),{randomUUID}=require("node:crypto");
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"personal-output-continue-")),repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");
 initializeRepo(repo);fs.mkdirSync(runtimeRoot,{mode:0o700});
 const lock=DurableWriterLock.acquire({root:path.join(runtimeRoot,"durable")});t.after(()=>{lock.close();fs.rmSync(root,{recursive:true,force:true});});
 const policy=new RepoPolicy({workspaceRoot:root}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:new DurableFileIO({writerLock:lock})});
 const calls=[];let interrupted=false;
 const commit=authority.commitDurable.bind(authority);
 authority.commitDurable=async input=>{const result=await commit(input);if(!interrupted&&input.immutableRecords?.some(x=>x.record?.schema==="role-work-item-continuation/v1"&&x.record.status==="CONTINUE")){interrupted=true;throw Object.assign(Error("AI_CORE_TIMEOUT"),{code:"AI_CORE_TIMEOUT"});}return result;};
 const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",planning_model:"deepseek4b",local_role_route_binding:"a".repeat(64),commandModelStatus:()=>({configured_models:["deepseek4b","qwen38","mimo9b","dasd4b"]}),callRoleModel:async(role,model,opts)=>{
   if(role==="local_reviewer"){calls.push("review");return {content:JSON.stringify({verdict:"INSUFFICIENT_EVIDENCE",decision:"INSUFFICIENT_EVIDENCE",claims:[]})};}
   assert.equal(role,"code_scout");
   if(opts.outputEnvelope!=="ROLE_WORK_ITEM_V1"){calls.push("limit");throw Object.assign(Error("COMMAND_GATE_INCOMPLETE_RESPONSE"),{code:"COMMAND_GATE_INCOMPLETE_RESPONSE",meta:{completion_kind:"OUTPUT_LIMIT"}});}
   if(!calls.includes("progress")){calls.push("progress");return {content:JSON.stringify({status:"CONTINUE",progress:{remaining_work:"Complete the assigned source report",evidence_refs:[],completed_result:{relevant_files:["a.js"],call_path:[],contract_mismatch:null,excluded_files:[],unknowns:[]}}})};}
   assert.match(opts.user,/Complete the assigned source report/);calls.push("complete");
   return {content:JSON.stringify({status:"COMPLETE",result:{relevant_files:["a.js"],call_path:[],contract_mismatch:null,excluded_files:[],unknowns:[]}})};
 }};
 const w=createWorkflow({aiCore,authority,repoPolicy:policy,runtimeEvidence:new RuntimeEvidenceStore(runtimeRoot)});
 const graph=[{task_id:"read",kind:"research",role:"code_scout",paths:["a.js"],depends_on:[],deliverable:"Read a.js",verification:"source",acceptance_ids:["source"]},{task_id:"review",kind:"review",role:"local_reviewer",paths:[],depends_on:["read"],deliverable:"Review source",verification:"evidence",acceptance_ids:["source"]}];
 const plan={disposition:"PLAN",expected_decision:"Read source",action_plan:["Inspect","Review"],model_selection:{roles:["code_scout","local_reviewer"],policy:"read only",work_graph:graph},tool_selection:"source.read",correction:"none",verification:"evidence",completion_criteria:"source facts",evidence_refs:[],unknowns:[]};
 const input={repo,rawRequest:"Read a.js and review source; no changes.",executionProfile:"PERSONAL_DEVELOPMENT"};
 const opts={chatOrigin:{chat_id:randomUUID(),turn_id:randomUUID()},commandMode:"QWEN_ONLY",researchRoles:["code_scout","local_reviewer"],commandPlan:{case_id:"chat_dev_0123456789abcdef",planning_deadline_at:null,candidate:plan,graph_execution:"READ_ONLY_V1"}};
 const accepted=await w.startAnalysis(input,opts);
 for(let i=0;i<400;i++){const st=w.status(accepted.run_id);if(["DONE","BLOCKED"].includes(st.durable.job_status)&&!st.durable.active_in_process)break;await new Promise(r=>setTimeout(r,10));}
 const st=w.status(accepted.run_id);assert.equal(st.durable.job_status,"DONE",JSON.stringify(st.durable));
 assert.equal(interrupted,true);assert.deepEqual(calls,["limit","progress","complete","review"]);
 assert.equal(st.read_only_research.local_review.verdict,"INSUFFICIENT_EVIDENCE");
 assert.equal(st.read_only_research.mission_complete,false);
 const refs=authority.loadDurable(accepted.run_id).manifest.workflow_input_refs;
 assert.equal(Object.keys(refs).filter(k=>k.startsWith("role_limit_")).length,1);
 const work=Object.entries(refs).find(([k])=>k.startsWith("role_work_item_"));assert.ok(work);
 const saved=authority.readDurableRecord(work[1]);assert.equal(saved.steps,2);assert.equal(saved.status,"COMPLETE");assert.deepEqual(saved.result.relevant_files,["a.js"]);assert.equal(st.read_only_research.graph_results[0].status,"RESULT");assert.equal(st.read_only_research.pending_reconciliation,false);
});

test("generic Causal Scout Work Item acquires an admitted missing record through its parent and returns the actual evidence",async t=>{
 const {DurableWriterLock}=require("../../orchestrator/durable-writer-lock.js"),{DurableFileIO}=require("../../orchestrator/durable-file-io.js"),{RuntimeEvidenceStore}=require("../runtime-evidence.js"),{randomUUID}=require("node:crypto");
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"personal-output-continue-")),repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");
 initializeRepo(repo);fs.mkdirSync(runtimeRoot,{mode:0o700});
 const lock=DurableWriterLock.acquire({root:path.join(runtimeRoot,"durable")});t.after(()=>{lock.close();fs.rmSync(root,{recursive:true,force:true});});
 const policy=new RepoPolicy({workspaceRoot:root}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:new DurableFileIO({writerLock:lock})});
 const calls=[];let interrupted=false;
 const commit=authority.commitDurable.bind(authority);
 authority.commitDurable=async input=>{const result=await commit(input);if(!interrupted&&input.immutableRecords?.some(x=>x.record?.schema==="role-work-item-continuation/v1"&&x.record.status==="CONTINUE")){interrupted=true;throw Object.assign(Error("AI_CORE_TIMEOUT"),{code:"AI_CORE_TIMEOUT"});}return result;};
 const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",planning_model:"deepseek4b",local_role_route_binding:"a".repeat(64),commandModelStatus:()=>({configured_models:["deepseek4b","qwen38","mimo9b","dasd4b"]}),callRoleModel:async(role,model,opts)=>{
   if(role==="local_reviewer"){calls.push("review");return {content:JSON.stringify({verdict:"INSUFFICIENT_EVIDENCE",decision:"INSUFFICIENT_EVIDENCE",claims:[]})};}
   assert.equal(role,"causal_scout");
   if(opts.outputEnvelope!=="ROLE_WORK_ITEM_V1"){calls.push("limit");throw Object.assign(Error("COMMAND_GATE_INCOMPLETE_RESPONSE"),{code:"COMMAND_GATE_INCOMPLETE_RESPONSE",meta:{completion_kind:"OUTPUT_LIMIT"}});}
   if(!calls.includes("progress")){calls.push("progress");assert.match(opts.system,/missing_evidence_requests/);const p=JSON.parse(opts.user),id=p.registered_evidence_ids.find(id=>id.startsWith("EVI_"));assert.ok(id);return {content:JSON.stringify({status:"CONTINUE",progress:{remaining_work:"Inspect the causal evidence record",evidence_refs:[],missing_evidence_requests:[{tool:"evidence.read",arguments:{evidence_id:id,max_chars:1200},reason:"Inspect the registered original record"}]}})};}
   assert.match(opts.user,/Inspect the causal evidence record/);const p=JSON.parse(opts.user),id=p.registered_evidence_ids.find(id=>id.startsWith("TRE_"));assert.ok(id);assert.match(opts.user,/runtime_supplemental_tool_evidence_data_only/);calls.push("complete");
   return {content:JSON.stringify({status:"COMPLETE",result:{claims:[{type:"INFERENCE",statement:"The registered observation supports bounded causal investigation",evidence_refs:[id]}]}})};
 }};
 const w=createWorkflow({aiCore,authority,repoPolicy:policy,runtimeEvidence:new RuntimeEvidenceStore(runtimeRoot)});
 const graph=[{task_id:"read",kind:"research",role:"causal_scout",paths:["a.js"],depends_on:[],deliverable:"Read a.js",verification:"source",acceptance_ids:["source"]},{task_id:"review",kind:"review",role:"local_reviewer",paths:[],depends_on:["read"],deliverable:"Review source",verification:"evidence",acceptance_ids:["source"]}];
 const plan={disposition:"PLAN",expected_decision:"Read source",action_plan:["Inspect","Review"],model_selection:{roles:["causal_scout","local_reviewer"],policy:"read only",work_graph:graph},tool_selection:"source.read",correction:"none",verification:"evidence",completion_criteria:"source facts",evidence_refs:[],unknowns:[]};
 const input={repo,rawRequest:"Read a.js and review source; no changes.",executionProfile:"PERSONAL_DEVELOPMENT"};
 const opts={chatOrigin:{chat_id:randomUUID(),turn_id:randomUUID()},commandMode:"QWEN_ONLY",researchRoles:["causal_scout","local_reviewer"],commandPlan:{case_id:"chat_dev_0123456789abcdef",planning_deadline_at:null,candidate:plan,graph_execution:"READ_ONLY_V1"}};
 const accepted=await w.startAnalysis(input,opts);
 for(let i=0;i<400;i++){const st=w.status(accepted.run_id);if(["DONE","BLOCKED"].includes(st.durable.job_status)&&!st.durable.active_in_process)break;await new Promise(r=>setTimeout(r,10));}
 const st=w.status(accepted.run_id);assert.equal(st.durable.job_status,"DONE",JSON.stringify(st.durable));
 assert.equal(interrupted,true);assert.deepEqual(calls,["limit","progress","complete","review"]);
 assert.equal(st.read_only_research.local_review.verdict,"INSUFFICIENT_EVIDENCE");
 assert.equal(st.read_only_research.mission_complete,false);
 const refs=authority.loadDurable(accepted.run_id).manifest.workflow_input_refs;
 assert.equal(Object.keys(refs).filter(k=>k.startsWith("role_limit_")).length,1);
 const work=Object.entries(refs).find(([k])=>k.startsWith("role_work_item_"));assert.ok(work);
 const saved=authority.readDurableRecord(work[1]);assert.equal(saved.steps,2);assert.equal(saved.status,"COMPLETE");assert.equal(saved.result.claims[0].type,"INFERENCE");const supplemental=Object.entries(refs).find(([k])=>k.startsWith("role_supplement_"));assert.ok(supplemental);const observed=authority.readDurableRecord(supplemental[1]).payload;assert.equal(observed.status,"OBSERVED");assert.equal(observed.state.observations.flatMap(o=>o.results).filter(r=>r.result.tool==="evidence.read"&&r.result.status==="OK").length,1);assert.ok(observed.state.observations.flatMap(o=>o.results).some(r=>r.result.evidence_id===saved.result.claims[0].evidence_refs[0]));assert.equal(st.read_only_research.graph_results[0].status,"RESULT");assert.equal(st.read_only_research.pending_reconciliation,false);
});

test("direct personal reviewer admission uses actual durable identity and never calls the planner",async t=>{
 const {DurableWriterLock}=require("../../orchestrator/durable-writer-lock.js"),{DurableFileIO}=require("../../orchestrator/durable-file-io.js"),{createPersonalDevelopmentApi}=require("../personal-development-api.js"),{randomUUID}=require("node:crypto");
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"personal-direct-review-")),repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");initializeRepo(repo);fs.mkdirSync(runtimeRoot,{mode:0o700});
 const lock=DurableWriterLock.acquire({root:path.join(runtimeRoot,"durable")});t.after(()=>{lock.close();fs.rmSync(root,{recursive:true,force:true});});
 const policy=new RepoPolicy({workspaceRoot:root}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:new DurableFileIO({writerLock:lock})});let checks=0,calls=[];
 const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",planning_model:"deepseek4b",local_role_route_binding:"a".repeat(64),commandModelStatus:()=>({configured_models:["deepseek4b","qwen38","mimo9b","dasd4b"]}),callRoleModel:async(role,model,opts)=>{calls.push([role,model]);assert.equal(role,"local_reviewer");assert.equal(model,"qwen38");assert.match(opts.user,/original contract/);const records=JSON.parse(opts.user).verification_evidence;const refs=records.filter(r=>["file_change_scope","deterministic_sandbox_check"].includes(r.payload?.kind)).map(r=>r.evidence_id);assert.ok(refs.length>=2);return {content:JSON.stringify({verdict:"FAIL",decision:"DONE",claims:[{type:"FACT",statement:"The recorded check failed against the requested review scope.",evidence_refs:refs}]})};}};
 const workflow=createWorkflow({aiCore,authority,repoPolicy:policy,sandboxVerification:{collect:async()=>{checks++;return{status:"FINAL_INVALID",checks:[{kind:"deterministic_sandbox_check",check_type:"UNIT",status:"FAIL",action:"package.test",pass:false,configured:true,executed:true,timed_out:false,exit_code:1,sandbox:{backend:"sidecar+landlock+seccomp"}}]};}}});
 const api=createPersonalDevelopmentApi({aiCore,authority,repoPolicy:policy,workflow,develop:async()=>assert.fail("planner must not run")});
 const req={request_id:randomUUID(),repo,request:"Review the original contract without mutation",role:"local_reviewer"};
 await api.start(req);let out;for(let i=0;i<400;i++){out=await api.lookup(req);if(out.execution_finished===true)break;await new Promise(r=>setTimeout(r,10));}
 assert.equal(out.state,"READ_ONLY_VERIFICATION_FAILED");assert.equal(out.run_status.read_only_verification.verification.local_review.verdict,"FAIL");assert.equal(out.complete,false);assert.equal(checks,1);assert.deepEqual(calls,[["local_reviewer","qwen38"]]);
 const restored=createPersonalDevelopmentApi({aiCore,authority,repoPolicy:policy,workflow,develop:async()=>assert.fail("planner must not run")});await restored.recoverPending();assert.equal((await restored.lookup(req)).run_id,out.run_id);assert.equal(checks,1);await assert.rejects(restored.lookup({request_id:req.request_id,repo,request:req.request}),{code:"PERSONAL_DEVELOPMENT_REQUEST_CONFLICT"});
});

test("direct reviewer resumes admitted evidence tools after output exhaustion without rerunning sandbox checks",async t=>{
 const {DurableWriterLock}=require("../../orchestrator/durable-writer-lock.js"),{DurableFileIO}=require("../../orchestrator/durable-file-io.js"),{createPersonalDevelopmentApi}=require("../personal-development-api.js"),{randomUUID}=require("node:crypto");
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"personal-review-tool-resume-")),repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");initializeRepo(repo);fs.mkdirSync(runtimeRoot,{mode:0o700});
 const lock=DurableWriterLock.acquire({root:path.join(runtimeRoot,"durable")});t.after(()=>{lock.close();fs.rmSync(root,{recursive:true,force:true});});
 const policy=new RepoPolicy({workspaceRoot:root}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:new DurableFileIO({writerLock:lock})});
 let checks=0,turns=0,ids=[];
 const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",planning_model:"deepseek4b",local_role_route_binding:"a".repeat(64),commandModelStatus:()=>({configured_models:["deepseek4b","qwen38","mimo9b","dasd4b"]}),callRoleModel:async(role,model,opts)=>{
  assert.equal(role,"local_reviewer");assert.equal(model,"qwen38");turns++;
  if(turns===1){ids=JSON.parse(opts.user).verification_evidence.map(x=>x.evidence_id);return{content:JSON.stringify({tool_requests:[{tool:"evidence.read",arguments:{evidence_id:ids[0]},reason:"inspect failure"}]})};}
  if(turns===2)throw Object.assign(Error("COMMAND_GATE_INCOMPLETE_RESPONSE"),{code:"COMMAND_GATE_INCOMPLETE_RESPONSE",meta:{completion_kind:"OUTPUT_LIMIT"}});
  if(turns===3){assert.match(opts.system,/REVIEW_TOOL_RECOVERY/);assert.match(opts.user,/RUNTIME_TOOL_OBSERVATIONS_DATA_ONLY/);return{content:JSON.stringify({tool_requests:[{tool:"evidence.read",arguments:{evidence_id:ids[1]},reason:"inspect inventory"}]})};}
  assert.equal(turns,4);assert.match(opts.user,/RUNTIME_TOOL_OBSERVATIONS_DATA_ONLY/);
  return{content:JSON.stringify({verdict:"FAIL",decision:"DONE",claims:[{type:"FACT",statement:"Recorded failure and original review scope",evidence_refs:ids}]})};
 }};
 const workflow=createWorkflow({aiCore,authority,repoPolicy:policy,sandboxVerification:{collect:async()=>{checks++;return{status:"FINAL_INVALID",checks:[{kind:"deterministic_sandbox_check",check_type:"UNIT",status:"FAIL",action:"package.test",pass:false,configured:true,executed:true,timed_out:false,exit_code:1,sandbox:{backend:"sidecar+landlock+seccomp"}}]};}}});
 const api=createPersonalDevelopmentApi({aiCore,authority,repoPolicy:policy,workflow,develop:async()=>assert.fail("planner must not run")});
 const req={request_id:randomUUID(),repo,request:"Review recorded failure without mutation",role:"local_reviewer"};
 await api.start(req);let out;for(let i=0;i<400;i++){out=await api.lookup(req);if(out.execution_finished===true)break;await new Promise(r=>setTimeout(r,10));}
 assert.equal(out.state,"READ_ONLY_VERIFICATION_FAILED");assert.equal(out.run_status.read_only_verification.verification.local_review.verdict,"FAIL");assert.equal(out.run_status.read_only_verification.verification.local_review_error,null);assert.equal(checks,1);assert.equal(turns,4);
 const refs=authority.loadDurable(out.run_id).manifest.workflow_input_refs;const ref=Object.entries(refs).find(([k])=>k.startsWith("role_limit_"));assert.ok(ref);const saved=authority.readDurableRecord(ref[1]);assert.equal(saved.payload.state.total_calls,2);assert.equal(saved.payload.state.observations.length,2);
});

test("direct reviewer repairs rejected evidence binding using additional admitted evidence without rerunning sandbox checks",async t=>{
 const {DurableWriterLock}=require("../../orchestrator/durable-writer-lock.js"),{DurableFileIO}=require("../../orchestrator/durable-file-io.js"),{createPersonalDevelopmentApi}=require("../personal-development-api.js"),{randomUUID}=require("node:crypto");
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"personal-review-tool-resume-")),repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");initializeRepo(repo);fs.mkdirSync(runtimeRoot,{mode:0o700});
 const lock=DurableWriterLock.acquire({root:path.join(runtimeRoot,"durable")});t.after(()=>{lock.close();fs.rmSync(root,{recursive:true,force:true});});
 const policy=new RepoPolicy({workspaceRoot:root}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:new DurableFileIO({writerLock:lock})});
 let checks=0,turns=0,ids=[];
 const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",planning_model:"deepseek4b",local_role_route_binding:"a".repeat(64),commandModelStatus:()=>({configured_models:["deepseek4b","qwen38","mimo9b","dasd4b"]}),callRoleModel:async(role,model,opts)=>{
  assert.equal(role,"local_reviewer");assert.equal(model,"qwen38");turns++;
  if(turns===1){ids=JSON.parse(opts.user).verification_evidence.map(x=>x.evidence_id);return{content:JSON.stringify({tool_requests:[{tool:"evidence.read",arguments:{evidence_id:ids[0]},reason:"inspect failure"}]})};}
  if(turns===2||turns===3)return {content:JSON.stringify({verdict:"FAIL",decision:"DONE",claims:[{type:"FACT",statement:"Unverified binding",evidence_refs:["EVI_"+"f".repeat(24)]}]})};
  if(turns===4){assert.match(opts.system,/VALIDATION_RECOVERY/);assert.match(opts.user,/runtime_rejected_artifact_data_only/);assert.match(opts.user,/RUNTIME_TOOL_OBSERVATIONS_DATA_ONLY/);return{content:JSON.stringify({tool_requests:[{tool:"evidence.read",arguments:{evidence_id:ids[1]},reason:"inspect inventory"}]})};}
  assert.equal(turns,5);assert.match(opts.user,/RUNTIME_TOOL_OBSERVATIONS_DATA_ONLY/);
  return{content:JSON.stringify({verdict:"FAIL",decision:"DONE",claims:[{type:"FACT",statement:"Recorded failure and original review scope",evidence_refs:ids}]})};
 }};
 const workflow=createWorkflow({aiCore,authority,repoPolicy:policy,sandboxVerification:{collect:async()=>{checks++;return{status:"FINAL_INVALID",checks:[{kind:"deterministic_sandbox_check",check_type:"UNIT",status:"FAIL",action:"package.test",pass:false,configured:true,executed:true,timed_out:false,exit_code:1,sandbox:{backend:"sidecar+landlock+seccomp"}}]};}}});
 const api=createPersonalDevelopmentApi({aiCore,authority,repoPolicy:policy,workflow,develop:async()=>assert.fail("planner must not run")});
 const req={request_id:randomUUID(),repo,request:"Review recorded failure without mutation",role:"local_reviewer"};
 await api.start(req);let out;for(let i=0;i<400;i++){out=await api.lookup(req);if(out.execution_finished===true)break;await new Promise(r=>setTimeout(r,10));}
 assert.equal(out.state,"READ_ONLY_VERIFICATION_FAILED");assert.equal(out.run_status.read_only_verification.verification.local_review.verdict,"FAIL");assert.equal(out.run_status.read_only_verification.verification.local_review_error,null);assert.equal(checks,1);assert.equal(turns,5);
 const refs=authority.loadDurable(out.run_id).manifest.workflow_input_refs;const ref=Object.entries(refs).find(([k])=>k.startsWith("role_limit_"));assert.ok(ref);const saved=authority.readDurableRecord(ref[1]);assert.equal(saved.payload.state.total_calls,2);assert.equal(saved.payload.state.observations.length,2);
});


test("direct reviewer traverses successive bounded tool windows and preserves durable evidence without replay",async t=>{
 const {DurableWriterLock}=require("../../orchestrator/durable-writer-lock.js"),{DurableFileIO}=require("../../orchestrator/durable-file-io.js"),{createPersonalDevelopmentApi}=require("../personal-development-api.js"),{randomUUID}=require("node:crypto");
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"personal-review-tool-windows-")),repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");initializeRepo(repo);fs.mkdirSync(runtimeRoot,{mode:0o700});
 const lock=DurableWriterLock.acquire({root:path.join(runtimeRoot,"durable")});t.after(()=>{lock.close();fs.rmSync(root,{recursive:true,force:true});});
 const policy=new RepoPolicy({workspaceRoot:root}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:new DurableFileIO({writerLock:lock})});
 let checks=0,turns=0,ids=[];
 const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",planning_model:"deepseek4b",local_role_route_binding:"a".repeat(64),commandModelStatus:()=>({configured_models:["deepseek4b","qwen38","mimo9b","dasd4b"]}),callRoleModel:async(role,model,opts)=>{
  assert.equal(role,"local_reviewer");assert.equal(model,"qwen38");turns++;
  if(turns===1){ids=JSON.parse(opts.user).verification_evidence.map(x=>x.evidence_id);assert.ok(ids.length>=11);}
  else assert.match(opts.user,/RUNTIME_TOOL_OBSERVATIONS_DATA_ONLY/);
  if(turns===4)assert.match(opts.system,/REVIEW_TOOL_RECOVERY/);
  const ranges=[[0,3],[3,6],[6,8],[8,11]];
  if(turns<=4){const [from,to]=ranges[turns-1];return{content:JSON.stringify({tool_requests:ids.slice(from,to).map(evidence_id=>({tool:"evidence.read",arguments:{evidence_id},reason:"inspect distinct verification evidence"}))})};}
  assert.equal(turns,5);
  return{content:JSON.stringify({verdict:"FAIL",decision:"DONE",claims:[{type:"FACT",statement:"Recorded failure and original review scope",evidence_refs:ids}]})};
 }};
 const workflow=createWorkflow({aiCore,authority,repoPolicy:policy,sandboxVerification:{collect:async()=>{checks++;return{status:"FINAL_INVALID",checks:Array.from({length:11},(_,i)=>({kind:"deterministic_sandbox_check",check_type:"UNIT",status:"FAIL",action:"test."+i,pass:false,configured:true,executed:true,timed_out:false,exit_code:1,sandbox:{backend:"sidecar+landlock+seccomp"}}))};}}});
 const api=createPersonalDevelopmentApi({aiCore,authority,repoPolicy:policy,workflow,develop:async()=>assert.fail("planner must not run")});
 const req={request_id:randomUUID(),repo,request:"Review recorded failure without mutation",role:"local_reviewer"};
 await api.start(req);let out;for(let i=0;i<400;i++){out=await api.lookup(req);if(out.execution_finished===true)break;await new Promise(r=>setTimeout(r,10));}
 assert.equal(out.state,"READ_ONLY_VERIFICATION_FAILED");assert.equal(out.run_status.read_only_verification.verification.local_review.verdict,"FAIL");assert.equal(out.run_status.read_only_verification.verification.local_review_error,null);assert.equal(checks,1);assert.equal(turns,5);
 const refs=authority.loadDurable(out.run_id).manifest.workflow_input_refs;const ref=Object.entries(refs).find(([k])=>k.startsWith("role_limit_"));assert.ok(ref);const saved=authority.readDurableRecord(ref[1]);assert.equal(saved.payload.state.total_calls,11);assert.equal(saved.payload.state.observations.length,4);assert.equal(saved.payload.state.rounds_completed,4);
 assert.equal(saved.payload.state.completed_effect_ids.length,11);
 for(const effectId of saved.payload.state.completed_effect_ids){const effect=authority.readDurableRecord("durable/effect-ledger/"+effectId+".json");assert.equal(effect.status,"SUCCEEDED");assert.equal(effect.run_id,out.run_id);const result=authority.readDurableRecord(effect.result_ref);assert.equal(result.evidence_id,effect.tool_result_identity);}
});

test("direct Code Scout uses pinned repository evidence, MiMo and actual read-only tool path without planner or tests",async t=>{
 const {DurableWriterLock}=require("../../orchestrator/durable-writer-lock.js"),{DurableFileIO}=require("../../orchestrator/durable-file-io.js"),{createPersonalDevelopmentApi}=require("../personal-development-api.js"),{randomUUID}=require("node:crypto");
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"personal-direct-scout-")),repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");initializeRepo(repo);fs.mkdirSync(runtimeRoot,{mode:0o700});
 const lock=DurableWriterLock.acquire({root:path.join(runtimeRoot,"durable")});t.after(()=>{lock.close();fs.rmSync(root,{recursive:true,force:true});});
 const policy=new RepoPolicy({workspaceRoot:root}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:new DurableFileIO({writerLock:lock})});let calls=0;
 const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",planning_model:"deepseek4b",local_role_route_binding:"a".repeat(64),commandModelStatus:()=>({configured_models:["deepseek4b","qwen38","mimo9b","dasd4b"]}),callRoleModel:async(role,model,opts)=>{
   assert.equal(role,"code_scout");assert.equal(model,"mimo9b");calls++;
   if(calls===1)return {content:JSON.stringify({tool_requests:[{tool:"source.read",arguments:{path:"a.js"},reason:"Inspect exact source"}]})};
   assert.match(opts.user,/module.exports=42/);
   return {content:JSON.stringify({relevant_files:["a.js"],call_path:[],contract_mismatch:null,excluded_files:[],unknowns:[]})};
 }};
 const workflow=createWorkflow({aiCore,authority,repoPolicy:policy,sandboxVerification:{collect:async()=>assert.fail("source-only investigation must not execute tests")}});
 const api=createPersonalDevelopmentApi({aiCore,authority,repoPolicy:policy,workflow,develop:async()=>assert.fail("planner must not run")});
 const req={request_id:randomUUID(),repo,request:"Inspect a.js and identify its exported value and change scope without mutation",role:"code_scout"};
 await api.start(req);let out;for(let i=0;i<400;i++){out=await api.lookup(req);if(out.execution_finished===true||out.run_status?.durable?.job_status==="BLOCKED")break;await new Promise(r=>setTimeout(r,10));}
 assert.equal(out.state,"READ_ONLY_RESULT_UNVERIFIED",JSON.stringify(out));assert.equal(out.complete,false);assert.equal(calls,2);assert.deepEqual(out.run_status.read_only_research.selected_roles,["code_scout"]);assert.deepEqual(out.run_status.read_only_research.scouts[0].relevant_files,["a.js"]);assert.equal(fs.readFileSync(path.join(repo,"a.js"),"utf8"),"module.exports=42;\n");
 const restored=createPersonalDevelopmentApi({aiCore,authority,repoPolicy:policy,workflow,develop:async()=>assert.fail("planner must not run")});await restored.recoverPending();assert.equal((await restored.lookup(req)).run_id,out.run_id);assert.equal(calls,2);
});


test("personal direct Code Scout preserves the full contract without legacy 400-token or three-item prompt limits",async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"debugai-direct-scout-contract-")),repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));initializeRepo(repo);
  const io=new FakeDurableIo(),policy=new RepoPolicy({workspaceRoot:root}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:io});
  const contract="Return 43; preserve the original public API; retain empty-input behavior; retain errors; preserve every applicable requirement.";
  const rawRequest=JSON.stringify({task:"Inspect the actual implementation and trace its contract mismatch without mutation.",contract}),calls=[];
  const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",planning_model:"deepseek4b",local_role_route_binding:"a".repeat(64),commandModelStatus:()=>({configured_models:["deepseek4b","mimo9b","qwen38","dasd4b"]}),call:async()=>{throw Error("UNEXPECTED_LEGACY_CALL");},callRoleModel:async(role,model,opts)=>{
    assert.equal(role,"code_scout");assert.equal(model,"mimo9b");calls.push(opts);
    assert.doesNotMatch(opts.system,/under 400 tokens|at most 3 items per array/);
    assert.match(opts.system,/Preserve every material implementation path/);
    assert.match(opts.system,/entire contract verbatim/);
    assert.match(opts.system,/existing entry file, read that file and trace its outgoing calls/);
    if(calls.length===1){assert.deepEqual(JSON.parse(opts.user).task,JSON.parse(rawRequest));return {content:JSON.stringify({tool_requests:[{tool:"source.read",arguments:{path:"a.js"}}]})};}
    assert.match(opts.user,/module\.exports=42/);
    return {content:JSON.stringify({relevant_files:["a.js"],call_path:["a.js:module.exports"],contract_mismatch:{file:"a.js",expected:contract,observed:"module.exports=42;"},excluded_files:[],unknowns:[]})};
  }};
  const workflow=createWorkflow({aiCore,authority,repoPolicy:policy,repositorySnapshot:()=>"git_fixture"});
  const crypto=require("node:crypto"),accepted=await workflow.startAnalysis({repo,rawRequest,executionProfile:"PERSONAL_DEVELOPMENT"},{chatOrigin:{chat_id:crypto.randomUUID(),turn_id:crypto.randomUUID()},commandMode:"QWEN_ONLY",researchRoles:["code_scout"]});
  let status;for(let i=0;i<200;i++){status=workflow.status(accepted.run_id);if(["DONE","BLOCKED","FAILED","RETRY_WAIT"].includes(status.durable.job_status))break;await new Promise(resolve=>setTimeout(resolve,10));}
  assert.equal(status.durable.job_status,"DONE",status.durable.last_execution_error);
  assert.deepEqual(status.read_only_research.selected_roles,["code_scout"]);assert.equal(status.read_only_research.scouts[0].contract_mismatch.expected,contract);
  assert.equal(status.read_only_research.patch_applied,false);assert.equal(calls.length,2);assert.equal(fs.readFileSync(path.join(repo,"a.js"),"utf8"),"module.exports=42;\n");
});

test("R2 direct source acquisition survives output exhaustion and returns both real files on the same run",async t=>{
 const {DurableWriterLock}=require("../../orchestrator/durable-writer-lock.js"),{DurableFileIO}=require("../../orchestrator/durable-file-io.js"),{createPersonalDevelopmentApi}=require("../personal-development-api.js"),{randomUUID}=require("node:crypto");
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"personal-scout-resume-")),repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");initializeRepo(repo);fs.writeFileSync(path.join(repo,"b.js"),"module.exports=require('./a.js');\n");fs.mkdirSync(runtimeRoot,{mode:0o700});
 const lock=DurableWriterLock.acquire({root:path.join(runtimeRoot,"durable")});t.after(()=>{lock.close();fs.rmSync(root,{recursive:true,force:true});});
 const policy=new RepoPolicy({workspaceRoot:root}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:new DurableFileIO({writerLock:lock})});let calls=0;
 const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",planning_model:"deepseek4b",local_role_route_binding:"a".repeat(64),commandModelStatus:()=>({configured_models:["deepseek4b","qwen38","mimo9b","dasd4b"]}),callRoleModel:async(role,model,opts)=>{
   assert.equal(role,"code_scout");assert.equal(model,"mimo9b");calls++;
   if(calls===1)return {content:JSON.stringify({tool_requests:[{tool:"source.read",arguments:{path:"b.js"}}]})};
   if(calls===2)throw Object.assign(Error("COMMAND_GATE_INCOMPLETE_RESPONSE"),{code:"COMMAND_GATE_INCOMPLETE_RESPONSE",meta:{completion_kind:"OUTPUT_LIMIT"}});
   assert.match(opts.system,/SCOUT_TOOL_RECOVERY/);
   assert.match(opts.user,/require\('\.\/a\.js'\)/);
   if(calls===3)return {content:JSON.stringify({tool_requests:[{tool:"source.read",arguments:{path:"a.js"}}]})};
   assert.equal(calls,4);assert.match(opts.user,/module.exports=42/);
   return {content:JSON.stringify({relevant_files:["b.js","a.js"],call_path:["b.js:module.exports","a.js:module.exports"],contract_mismatch:null,excluded_files:[],unknowns:[]})};
 }};
 const workflow=createWorkflow({aiCore,authority,repoPolicy:policy,sandboxVerification:{collect:async()=>assert.fail("R2 must not execute tests")}});
 const api=createPersonalDevelopmentApi({aiCore,authority,repoPolicy:policy,workflow,develop:async()=>assert.fail("planner must not run")});
 const req={request_id:randomUUID(),repo,request:"Trace b.js to a.js without mutation",role:"code_scout"};
 await api.start(req);let out;for(let i=0;i<400;i++){out=await api.lookup(req);if(out.execution_finished===true||out.run_status?.durable?.job_status==="BLOCKED")break;await new Promise(r=>setTimeout(r,10));}
 assert.equal(out.state,"READ_ONLY_RESULT_UNVERIFIED",JSON.stringify(out));assert.equal(calls,4);
 const result=out.run_status.read_only_research;
 assert.equal(result.source_result_status,"SOURCE_OBSERVATIONS_RETURNED");
 assert.deepEqual(result.source_evidence.filter(x=>x.tool==="source.read").map(x=>x.data.path),["b.js","a.js"]);
 assert.equal(result.tool_audit.code_scout.total_calls,2);assert.equal(result.patch_applied,false);
 const restored=createPersonalDevelopmentApi({aiCore,authority,repoPolicy:policy,workflow,develop:async()=>assert.fail("planner must not run")});
 await restored.recoverPending();assert.equal((await restored.lookup(req)).run_id,out.run_id);assert.equal(calls,4);
});

test("R2 direct long named source uses hash-bound initial projection and obtains exact omitted code",async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"personal-direct-scout-long-")),repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");initializeRepo(repo);t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const padding="// retained original source\n".repeat(360),tail="\nmodule.exports=function finalValue(){return 42;};\n";
 const original=padding+tail;fs.writeFileSync(path.join(repo,"long.js"),original);
 const io=new FakeDurableIo(),policy=new RepoPolicy({workspaceRoot:root}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:io});
 const contract="The exported finalValue must return 43.",rawRequest=JSON.stringify({task:"Inspect long.js and locate the exact contract mismatch.",contract});
 const calls=[];
 const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",planning_model:"deepseek4b",local_role_route_binding:"a".repeat(64),commandModelStatus:()=>({configured_models:["deepseek4b","mimo9b","qwen38","dasd4b"]}),callRoleModel:async(role,model,opts)=>{
  assert.equal(role,"code_scout");assert.equal(model,"mimo9b");calls.push(opts);
  if(calls.length===1){
   const packet=JSON.parse(opts.user),projection=packet.evidence.find(x=>x.source==="long.js"&&x.omission_reason==="BOUNDED_SOURCE_READ");
   assert.ok(projection);assert.equal(projection.version,require("node:crypto").createHash("sha256").update(original).digest("hex"));
   assert.equal(projection.projection_completeness,"PARTIAL");assert.deepEqual(packet.task,JSON.parse(rawRequest));assert.ok(opts.user.length<original.length);assert.doesNotMatch(opts.user,/function finalValue/);
   return {content:JSON.stringify({tool_requests:[{tool:"source.read",arguments:{path:"long.js",offset_chars:padding.length,max_chars:500}}]})};
  }
  assert.match(opts.user,/function finalValue/);
  return {content:JSON.stringify({relevant_files:["long.js"],call_path:["long.js:finalValue"],contract_mismatch:{file:"long.js",expected:contract,observed:"module.exports=function finalValue(){return 42;};"},excluded_files:[],unknowns:[]})};
 }};
 const workflow=createWorkflow({aiCore,authority,repoPolicy:policy,repositorySnapshot:()=>"git_fixture",sandboxVerification:{collect:async()=>assert.fail("R2 source-only investigation must not run tests")}});
 const crypto=require("node:crypto"),accepted=await workflow.startAnalysis({repo,rawRequest,executionProfile:"PERSONAL_DEVELOPMENT"},{chatOrigin:{chat_id:crypto.randomUUID(),turn_id:crypto.randomUUID()},commandMode:"QWEN_ONLY",researchRoles:["code_scout"]});
 let status;for(let i=0;i<400;i++){status=workflow.status(accepted.run_id);if(["DONE","BLOCKED","FAILED","RETRY_WAIT"].includes(status.durable.job_status))break;await new Promise(resolve=>setTimeout(resolve,10));}
 assert.equal(status.durable.job_status,"DONE",status.durable.last_execution_error);assert.equal(calls.length,2);
 const result=status.read_only_research;
 assert.equal(result.scouts[0].contract_mismatch.expected,contract);
 const proof=result.source_evidence.find(r=>r.tool==="source.read"&&r.data.path==="long.js");
 assert.equal(proof.data.content,tail);assert.equal(proof.data.offset_chars,padding.length);assert.equal(fs.readFileSync(path.join(repo,"long.js"),"utf8"),original);
});


test("R2 restores exact failed proof checks in the same durable run and obtains missing source",async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"personal-scout-proof-recovery-")),repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");initializeRepo(repo);t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 fs.writeFileSync(path.join(repo,"b.js"),"module.exports=require('./a.js');\n");
 const io=new FakeDurableIo(),policy=new RepoPolicy({workspaceRoot:root}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:io});
 const value={relevant_files:["b.js","a.js"],call_path:["b.js:module.exports","a.js:module.exports"],contract_mismatch:null,excluded_files:[],unknowns:[]};let recovered=0,calls=0;
 const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",planning_model:"deepseek4b",local_role_route_binding:"a".repeat(64),commandModelStatus:()=>({configured_models:["deepseek4b","mimo9b","qwen38","dasd4b"]}),callRoleModel:async(role,model,opts)=>{
  assert.equal(role,"code_scout");assert.equal(model,"mimo9b");calls++;
  if(calls===1)return {content:JSON.stringify(value)};
  assert.match(opts.system,/MISSING_SOURCE_READ/);assert.match(opts.system,/a\.js/);recovered++;
  assert.match(opts.user,/module.exports=42/);assert.match(opts.user,/require\('\.\/a\.js'\)/);return {content:JSON.stringify(value)};
 }};
 const workflow=createWorkflow({aiCore,authority,repoPolicy:policy,repositorySnapshot:()=>"git_fixture",sandboxVerification:{collect:async()=>assert.fail("Scout does not run tests")}});
 const crypto=require("node:crypto"),accepted=await workflow.startAnalysis({repo,rawRequest:"Trace b.js and a.js.",executionProfile:"PERSONAL_DEVELOPMENT"},{chatOrigin:{chat_id:crypto.randomUUID(),turn_id:crypto.randomUUID()},commandMode:"QWEN_ONLY",researchRoles:["code_scout"]});
 let status;for(let i=0;i<400;i++){status=workflow.status(accepted.run_id);if(["DONE","BLOCKED","FAILED","RETRY_WAIT"].includes(status.durable.job_status))break;await new Promise(resolve=>setTimeout(resolve,10));}
 assert.equal(status.durable.job_status,"DONE",status.durable.last_execution_error);assert.equal(recovered,1);assert.equal(calls,2);
 assert.deepEqual(status.read_only_research.source_evidence.filter(x=>x.tool==="source.read").map(x=>x.data.path),["b.js","a.js"]);
 assert.equal(status.read_only_research.tool_audit.code_scout.total_calls,2);assert.equal(status.read_only_research.patch_applied,false);
});

test("R2 retains unresolved proof diagnostics across committed tool progress and same-run timeout recovery",async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"personal-scout-proof-interrupt-")),repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");initializeRepo(repo);t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 fs.writeFileSync(path.join(repo,"b.js"),"module.exports=require('./a.js');\n");
 const io=new FakeDurableIo(),policy=new RepoPolicy({workspaceRoot:root}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:io});
 const value={relevant_files:["b.js","a.js"],call_path:["b.js:module.exports","a.js:module.exports"],contract_mismatch:null,excluded_files:[],unknowns:[]};let calls=0,recovered=0,interrupted=false;
 const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",planning_model:"deepseek4b",local_role_route_binding:"a".repeat(64),commandModelStatus:()=>({configured_models:["deepseek4b","mimo9b","qwen38","dasd4b"]}),callRoleModel:async(role,model,opts)=>{
  assert.equal(role,"code_scout");assert.equal(model,"mimo9b");calls++;
  if(calls===1)return {content:JSON.stringify(value)};
  if(interrupted)assert.match(opts.system,/SCOUT_PROOF_RECOVERY_DATA_ONLY=/);
  recovered++;
  assert.match(opts.system,/MISSING_SOURCE_READ/);assert.match(opts.user,/module.exports=42/);
  if(!interrupted){interrupted=true;throw Object.assign(Error("AI_CORE_TIMEOUT"),{code:"AI_CORE_TIMEOUT"});}
  return {content:JSON.stringify(value)};
 }};
 const workflow=createWorkflow({aiCore,authority,repoPolicy:policy,repositorySnapshot:()=>"git_fixture",sandboxVerification:{collect:async()=>assert.fail("Scout does not run tests")}});
 const crypto=require("node:crypto"),accepted=await workflow.startAnalysis({repo,rawRequest:"Trace b.js and a.js.",executionProfile:"PERSONAL_DEVELOPMENT"},{chatOrigin:{chat_id:crypto.randomUUID(),turn_id:crypto.randomUUID()},commandMode:"QWEN_ONLY",researchRoles:["code_scout"]});
 let status;for(let i=0;i<400;i++){status=workflow.status(accepted.run_id);if(["DONE","BLOCKED","FAILED","RETRY_WAIT"].includes(status.durable.job_status))break;await new Promise(resolve=>setTimeout(resolve,10));}
 assert.equal(status.durable.job_status,"RETRY_WAIT",status.durable.last_execution_error);
 const ref=Object.entries(authority.loadDurable(accepted.run_id).manifest.workflow_input_refs).find(([k])=>k.startsWith("role_limit_"));assert.ok(ref);
 const saved=authority.readDurableRecord(ref[1]).payload;assert.equal(saved.reason,"TOOL_PROGRESS");assert.equal(saved.state.total_calls,2);assert.ok(saved.source_proof_issues.some(x=>JSON.stringify(x).includes("MISSING_SOURCE_READ")));
 const resumed=await workflow.resumeAnalysis({runId:accepted.run_id});assert.equal(resumed.run_id,accepted.run_id);
 for(let i=0;i<400;i++){status=workflow.status(accepted.run_id);if(["DONE","BLOCKED","FAILED"].includes(status.durable.job_status))break;await new Promise(resolve=>setTimeout(resolve,10));}
 assert.equal(status.durable.job_status,"DONE",status.durable.last_execution_error);assert.equal(calls,3);assert.equal(recovered,2);
 assert.deepEqual(status.read_only_research.source_evidence.filter(x=>x.tool==="source.read").map(x=>x.data.path),["b.js","a.js"]);assert.equal(status.read_only_research.tool_audit.code_scout.total_calls,2);assert.equal(status.read_only_research.patch_applied,false);
});

test("R2 resumes the first rejected source proof after interruption before any tool round",async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"personal-scout-early-proof-")),repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");initializeRepo(repo);t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const io=new FakeDurableIo(),policy=new RepoPolicy({workspaceRoot:root}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:io});
 const value={relevant_files:["a.js"],call_path:["a.js:module.exports"],contract_mismatch:null,excluded_files:[],unknowns:[]};let calls=0,interrupted=false;
 // Interrupt after the exact rejected-proof checkpoint is persisted and before
 // the deterministic read is dispatched, rather than timing out an obsolete model request.
 const commit=authority.commitDurable.bind(authority);
 authority.commitDurable=async input=>{
  const result=await commit(input);
  if(!interrupted&&input.immutableRecords?.some(x=>x.record?.payload?.reason==="SOURCE_PROOF")){
   interrupted=true;throw Object.assign(Error("AI_CORE_TIMEOUT"),{code:"AI_CORE_TIMEOUT"});
  }
  return result;
 };
 const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",planning_model:"deepseek4b",local_role_route_binding:"a".repeat(64),commandModelStatus:()=>({configured_models:["deepseek4b","mimo9b","qwen38","dasd4b"]}),callRoleModel:async(role,model,opts)=>{
  assert.equal(role,"code_scout");assert.equal(model,"mimo9b");calls++;
  if(calls===1)return {content:JSON.stringify(value)};
  assert.equal(calls,2);assert.match(opts.system,/SCOUT_PROOF_RECOVERY_DATA_ONLY=/);assert.match(opts.system,/MISSING_SOURCE_READ/);
  assert.match(opts.user,/module.exports=42/);return {content:JSON.stringify(value)};
 }};
 const workflow=createWorkflow({aiCore,authority,repoPolicy:policy,repositorySnapshot:()=>"git_fixture",sandboxVerification:{collect:async()=>assert.fail("Scout does not run tests")}});
 const crypto=require("node:crypto"),accepted=await workflow.startAnalysis({repo,rawRequest:"Inspect a.js",executionProfile:"PERSONAL_DEVELOPMENT"},{chatOrigin:{chat_id:crypto.randomUUID(),turn_id:crypto.randomUUID()},commandMode:"QWEN_ONLY",researchRoles:["code_scout"]});
 let status;for(let i=0;i<400;i++){status=workflow.status(accepted.run_id);if(["DONE","BLOCKED","FAILED","RETRY_WAIT"].includes(status.durable.job_status))break;await new Promise(resolve=>setTimeout(resolve,10));}
 assert.equal(status.durable.job_status,"RETRY_WAIT",status.durable.last_execution_error);assert.equal(calls,1);assert.equal(interrupted,true);
 const ref=Object.entries(authority.loadDurable(accepted.run_id).manifest.workflow_input_refs).find(([k])=>k.startsWith("role_limit_"));assert.ok(ref);
 const saved=authority.readDurableRecord(ref[1]).payload;assert.equal(saved.reason,"SOURCE_PROOF");assert.equal(saved.state.total_calls,0);assert.ok(saved.source_proof_issues.some(x=>x.reason==="MISSING_SOURCE_READ"&&x.path==="a.js"));
 assert.equal((await workflow.resumeAnalysis({runId:accepted.run_id})).run_id,accepted.run_id);
 for(let i=0;i<400;i++){status=workflow.status(accepted.run_id);if(["DONE","BLOCKED","FAILED"].includes(status.durable.job_status))break;await new Promise(resolve=>setTimeout(resolve,10));}
 assert.equal(status.durable.job_status,"DONE",status.durable.last_execution_error);assert.equal(calls,2);assert.equal(status.read_only_research.tool_audit.code_scout.total_calls,1);assert.equal(status.read_only_research.patch_applied,false);
});

for(const valid of [true,false])test("durable context refusal preserves only verified numerical budget, valid="+valid,async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"debugai-context-budget-")),repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");t.after(()=>fs.rmSync(root,{recursive:true,force:true}));initializeRepo(repo);
 const io=new FakeDurableIo(),policy=new RepoPolicy({workspaceRoot:root}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:io}),events=[];
 const budget={context_tokens:4096,input_tokens:3900,requested_max_tokens:1024,effective_max_tokens:0,...(valid?{}:{unverified:"ignore"})};
 const aiCore={call:async role=>{if(role==="causal_scout")throw Object.assign(Error("COMMAND_GATE_INFERENCE_HTTP"),{code:"COMMAND_GATE_INFERENCE_HTTP",meta:{role,retryable:false,status:422,dispatch_mode:"model_gates",upstream_reported_code:"LOCAL_CHAT_CONTEXT_INSUFFICIENT",upstream_token_budget:budget}});return{content:JSON.stringify({relevant_files:[],call_path:[],contract_mismatch:null,excluded_files:[],unknowns:[]})};}};
 const wf=createWorkflow({aiCore,authority,repoPolicy:policy,repositorySnapshot:()=>"git_fixture",runtimeEvidence:{write:(runId,type,payload)=>events.push({runId,type,payload})}});
 const accepted=await wf.startAnalysis({repo,projectId:"P",rawRequest:"diagnose fixture",failure:{message:"failure"}});
 let durable;for(let i=0;i<100;i++){durable=authority.loadDurable(accepted.run_id);if(durable.state.job_status==="BLOCKED")break;await new Promise(r=>setTimeout(r,10));}
 assert.equal(durable.state.job_status,"BLOCKED");const saved=io.readRecord(durable.manifest.workflow_input_refs.last_execution_failure).payload;
 assert.equal(saved.upstream_reported_code,"LOCAL_CHAT_CONTEXT_INSUFFICIENT");assert.deepEqual(saved.upstream_token_budget,valid?budget:undefined);assert.deepEqual(events.find(e=>e.type==="execution_failure").payload.upstream_token_budget,saved.upstream_token_budget);
});

for(const valid of [true,false])test("terminal local context admission is blocked without repeating the immutable prompt, valid="+valid,async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"debugai-context-budget-")),repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");t.after(()=>fs.rmSync(root,{recursive:true,force:true}));initializeRepo(repo);
 const io=new FakeDurableIo(),policy=new RepoPolicy({workspaceRoot:root}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:io}),events=[];
 const budget={context_tokens:4096,input_tokens:3900,requested_max_tokens:1024,effective_max_tokens:0,...(valid?{}:{unverified:"ignore"})};
 let failedCalls=0;
 const aiCore={call:async role=>{if(role==="causal_scout"){failedCalls++;throw Object.assign(Error("COMMAND_GATE_INFERENCE_HTTP"),{code:"COMMAND_GATE_INFERENCE_HTTP",meta:{role,status:422,dispatch_mode:"model_gates",upstream_reported_code:"LOCAL_CHAT_CONTEXT_INSUFFICIENT",upstream_token_budget:budget}});}return{content:JSON.stringify({relevant_files:[],call_path:[],contract_mismatch:null,excluded_files:[],unknowns:[]})};}};
 const wf=createWorkflow({aiCore,authority,repoPolicy:policy,repositorySnapshot:()=>"git_fixture",runtimeEvidence:{write:(runId,type,payload)=>events.push({runId,type,payload})}});
 const accepted=await wf.startAnalysis({repo,projectId:"P",rawRequest:"diagnose fixture",failure:{message:"failure"}});
 let durable;for(let i=0;i<100;i++){durable=authority.loadDurable(accepted.run_id);if(["BLOCKED","RETRY_WAIT"].includes(durable.state.job_status))break;await new Promise(r=>setTimeout(r,10));}
 assert.equal(durable.state.job_status,"BLOCKED");const saved=io.readRecord(durable.manifest.workflow_input_refs.last_execution_failure).payload;
 assert.equal(failedCalls,1);assert.equal(saved.failure_class,"LOCAL_CONTEXT_ADMISSION");assert.equal(saved.retryable,false);assert.equal(saved.autonomous_retry_attempt,1);
 assert.equal(saved.upstream_reported_code,"LOCAL_CHAT_CONTEXT_INSUFFICIENT");assert.deepEqual(saved.upstream_token_budget,valid?budget:undefined);assert.deepEqual(events.find(e=>e.type==="execution_failure").payload.upstream_token_budget,saved.upstream_token_budget);
});

test("R2 missing named source uses actual package entry evidence before its first model call",async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"personal-scout-entry-prefetch-")),repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");initializeRepo(repo);t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 fs.writeFileSync(path.join(repo,"package.json"),JSON.stringify({main:"entry.js",scripts:{test:"node --test"}}));
 fs.writeFileSync(path.join(repo,"entry.js"),"module.exports=require('./a.js');\n");
 const io=new FakeDurableIo(),policy=new RepoPolicy({workspaceRoot:root}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:io});
 const contract="The public entry delegates to a.js.",rawRequest=JSON.stringify({task:"Trace the missing old.js and the current a.js implementation through the public entry.",contract});
 const calls=[];
 const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",planning_model:"deepseek4b",local_role_route_binding:"a".repeat(64),commandModelStatus:()=>({configured_models:["deepseek4b","mimo9b","qwen38","dasd4b"]}),callRoleModel:async(role,model,opts)=>{
  assert.equal(role,"code_scout");assert.equal(model,"mimo9b");calls.push(opts);assert.match(opts.user,/RUNTIME_TOOL_OBSERVATIONS_DATA_ONLY=/);assert.match(opts.user,/module.exports=42/);assert.match(opts.user,/require\('\.\/a\.js'\)/);
  return {content:JSON.stringify({relevant_files:["entry.js","a.js"],call_path:["entry.js:module.exports","a.js:module.exports"],contract_mismatch:null,excluded_files:[],unknowns:[]})};
 }};
 const workflow=createWorkflow({aiCore,authority,repoPolicy:policy,repositorySnapshot:()=>"git_fixture",sandboxVerification:{collect:async()=>assert.fail("read-only Scout must not run tests")}});
 const crypto=require("node:crypto"),accepted=await workflow.startAnalysis({repo,rawRequest,executionProfile:"PERSONAL_DEVELOPMENT"},{chatOrigin:{chat_id:crypto.randomUUID(),turn_id:crypto.randomUUID()},commandMode:"QWEN_ONLY",researchRoles:["code_scout"]});
 let status;for(let i=0;i<400;i++){status=workflow.status(accepted.run_id);if(["DONE","BLOCKED","FAILED","RETRY_WAIT"].includes(status.durable.job_status))break;await new Promise(resolve=>setTimeout(resolve,10));}
 assert.equal(status.durable.job_status,"DONE",status.durable.last_execution_error);assert.equal(calls.length,1);
 const result=status.read_only_research;
 assert.deepEqual(result.source_evidence.filter(x=>x.tool==="source.read").map(x=>x.data.path),["a.js","entry.js"]);
 assert.equal(result.tool_audit.code_scout.total_calls,3);assert.equal(result.patch_applied,false);
});


for(const replacement of [false,true])test("direct reviewer recovers missing requirement citation on the same run without repeating actual checks; replacement="+replacement,async t=>{
 const {DurableWriterLock}=require("../../orchestrator/durable-writer-lock.js"),{DurableFileIO}=require("../../orchestrator/durable-file-io.js"),{createPersonalDevelopmentApi}=require("../personal-development-api.js"),{randomUUID}=require("node:crypto");
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"personal-review-citation-recovery-")),repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");
 initializeRepo(repo);fs.mkdirSync(runtimeRoot,{mode:0o700});
 const lock=DurableWriterLock.acquire({root:path.join(runtimeRoot,"durable")});t.after(()=>{lock.close();fs.rmSync(root,{recursive:true,force:true});});
 const policy=new RepoPolicy({workspaceRoot:root}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:new DurableFileIO({writerLock:lock})});
 let checks=0,repairs=0,normalCalls=0;
 const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",planning_model:"deepseek4b",local_role_route_binding:"a".repeat(64),commandModelStatus:()=>({configured_models:["deepseek4b","qwen38","mimo9b","dasd4b"]}),callRoleModel:async(role,model,opts)=>{
  assert.equal(role,"local_reviewer");assert.equal(model,"qwen38");
  const input=JSON.parse(opts.user.split("\n\nRUNTIME_")[0]);
  const rec=input.verification_evidence;
  const req=rec.find(r=>r.payload.kind==="file_change_scope"),src=rec.find(r=>r.payload.kind==="initial_source"),check=rec.find(r=>r.payload.kind==="deterministic_sandbox_check");
  assert.ok(req&&src&&check);
  if(input.review_citation_recovery){
   repairs++;assert.deepEqual(input.review_citation_recovery.missing_evidence_ids,[req.evidence_id]);
   assert.deepEqual(opts.reviewCitationTarget,{evidence_id:req.evidence_id,verdict:"PASS"});assert.ok(opts.reviewEvidenceIds.includes(req.evidence_id)&&opts.reviewEvidenceIds.includes(src.evidence_id));
   assert.equal(input.review_citation_recovery.prior_verdict,"PASS");
   return{content:JSON.stringify({verdict:"PASS",decision:"DONE",claims:[{type:"INFERENCE",statement:"The requested export of 42 agrees with module.exports=42.",evidence_refs:[req.evidence_id,src.evidence_id]},...(replacement?[{type:"FACT",statement:"The actual UNIT check passed, not lint.",evidence_refs:[req.evidence_id,check.evidence_id]}]:[])]})};
  }
  normalCalls++;
  return{content:JSON.stringify({verdict:"PASS",decision:"DONE",claims:[{type:"FACT",statement:"Recorded check completed.",evidence_refs:[check.evidence_id]},{type:"INFERENCE",statement:"The inspected source exports 42.",evidence_refs:[src.evidence_id]}]})};
 }};
 const workflow=createWorkflow({aiCore,authority,repoPolicy:policy,sandboxVerification:{collect:async()=>{checks++;return{status:"FINAL_VALID",checks:[{kind:"deterministic_sandbox_check",check_type:"UNIT",status:"PASS",action:"package.test",pass:true,configured:true,executed:true,timed_out:false,exit_code:0,sandbox:{backend:"sidecar+landlock+seccomp"}}]};}}});
 const api=createPersonalDevelopmentApi({aiCore,authority,repoPolicy:policy,workflow,develop:async()=>assert.fail("planner must not run")});
 const req={request_id:randomUUID(),repo,request:JSON.stringify({task:"Verify that the module exports 42",paths:["a.js"]}),role:"local_reviewer"};
 async function settled(){let out;for(let i=0;i<400;i++){out=await api.lookup(req);if(out.execution_finished===true)return out;await new Promise(r=>setTimeout(r,10));}assert.fail("review did not settle: "+JSON.stringify(out));}
 await api.start(req);const before=await settled();const runId=before.run_id;
 assert.equal(before.state,"READ_ONLY_INSUFFICIENT_EVIDENCE");assert.equal(checks,1);assert.equal(repairs,0);
 const old=authority.loadDurable(runId),oldRef=old.manifest.workflow_input_refs.read_only_verification_result,oldResult=authority.readDurableRecord(oldRef);
 const recovery={expected_generation:old.state.generation,expected_step:"FINAL_ANALYSIS",failure_code:"PERSONAL_REVIEW_COVERAGE_INCOMPLETE"};
 await assert.rejects(workflow.resumeAnalysis({runId,recovery:{...recovery,expected_generation:old.state.generation-1}}),/PERSONAL_REVIEW_COVERAGE_STATE_MISMATCH/);
 const accepted=await workflow.resumeAnalysis({runId,recovery});assert.equal(accepted.run_id,runId);
 const after=await settled();assert.equal(after.run_id,runId);assert.equal(after.state,"READ_ONLY_VERIFICATION_PASSED");
 assert.equal(after.run_status.read_only_verification.verification.review_evidence.coverage.complete,true);
 assert.equal(after.run_status.read_only_verification.verification.local_review.claims.length,replacement?2:3);
  if(replacement)assert.ok(after.run_status.read_only_verification.verification.local_review.claims.some(c=>c.statement==="The actual UNIT check passed, not lint."));
 assert.equal(checks,1);assert.equal(repairs,1);assert.ok(normalCalls>=1);
 assert.deepEqual(authority.readDurableRecord(oldRef),oldResult);
 const live=authority.loadDurable(runId);assert.equal(live.manifest.workflow_input_refs.read_only_verification_before_coverage_recovery,oldRef);
 assert.notEqual(live.manifest.workflow_input_refs.read_only_verification_result,oldRef);
 await assert.rejects(workflow.resumeAnalysis({runId,recovery:{...recovery,expected_generation:live.state.generation}}),/PERSONAL_REVIEW_COVERAGE_STATE_MISMATCH/);
 assert.equal(fs.readFileSync(path.join(repo,"a.js"),"utf8"),"module.exports=42;\n");
});

test("deterministic invocation envelope failure is blocked at the first failure, without replay",async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"debugai-contract-failure-")),repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");t.after(()=>fs.rmSync(root,{recursive:true,force:true}));initializeRepo(repo);
 const io=new FakeDurableIo(),policy=new RepoPolicy({workspaceRoot:root}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:io}),events=[];
 let failures=0;
 const aiCore={call:async role=>{if(role==="causal_scout"){failures++;throw Error("INVOCATION_OUTPUT_ENVELOPE_INVALID");}return{content:JSON.stringify({relevant_files:[],call_path:[],contract_mismatch:null,excluded_files:[],unknowns:[]})};}};
 const wf=createWorkflow({aiCore,authority,repoPolicy:policy,repositorySnapshot:()=>"git_fixture",runtimeEvidence:{write:(runId,type,payload)=>events.push({runId,type,payload})}});
 const accepted=await wf.startAnalysis({repo,projectId:"P",rawRequest:"diagnose contract failure",failure:{message:"fixture"}});
 let state;for(let i=0;i<100;i++){state=authority.loadDurable(accepted.run_id);if(["BLOCKED","RETRY_WAIT"].includes(state.state.job_status))break;await new Promise(r=>setTimeout(r,10));}
 assert.equal(state.state.job_status,"BLOCKED");
 assert.equal(failures,1);
 const saved=io.readRecord(state.manifest.workflow_input_refs.last_execution_failure).payload;
 assert.equal(saved.code,"INVOCATION_OUTPUT_ENVELOPE_INVALID");
 assert.equal(saved.failure_class,"LOCAL_INVOCATION_CONTRACT");
 assert.equal(saved.retryable,false);
 assert.equal(saved.autonomous_retry_attempt,1);
 await assert.rejects(wf.resumeAnalysis({runId:accepted.run_id}),/RUN_NOT_RECOVERABLE:BLOCKED/);
});

for(const {redFirst,dispute,reviewFirst=false,candidateConflict=false,candidateAdvisoryLoss=null,candidateRetention=false,viaApi=false,simple=false,planningRed=null,applyGraph=false,researchRed=null,acceptanceRetry=false,explicitDiagnosis=null,lostCommandReceipt=false,lostCandidateReceipt=false,lostGraphResult=null,repairEvidence=false,nativeCandidate=false,pydanticCandidate=false,lostNativeReply=false,unknownNativeReply=false,lostRepairReply=false,unknownRepairReply=false,lostVerifyProgress=null,repairConfirmed=null,sandboxLoss=null,primarySecond=false} of [{redFirst:false,dispute:false,reviewFirst:true,nativeCandidate:true,pydanticCandidate:true,sandboxLoss:"review-ready"},{redFirst:false,dispute:false,reviewFirst:true,nativeCandidate:true,pydanticCandidate:true,sandboxLoss:"review-secondary-ready"},{redFirst:false,dispute:false,reviewFirst:true,nativeCandidate:true,pydanticCandidate:true,sandboxLoss:"review-secondary-ready2"},{redFirst:false,dispute:false,reviewFirst:true,nativeCandidate:true,pydanticCandidate:true,sandboxLoss:"review-secondary-ready2-fail"},{redFirst:false,dispute:false,reviewFirst:true,nativeCandidate:true,pydanticCandidate:true,sandboxLoss:"review-secondary-ready2-tampered"},{redFirst:true,dispute:false,nativeCandidate:true,pydanticCandidate:true,primarySecond:true},{redFirst:false,dispute:false,reviewFirst:true,simple:true,viaApi:true,candidateRetention:true},{redFirst:false,dispute:false,reviewFirst:true,nativeCandidate:true,pydanticCandidate:true,sandboxLoss:"review-secondary-retained2"},{redFirst:false,dispute:false,reviewFirst:true,nativeCandidate:true,pydanticCandidate:true,sandboxLoss:"review-secondary-missing2"},{redFirst:false,dispute:false,reviewFirst:true,nativeCandidate:true,pydanticCandidate:true,sandboxLoss:"review-secondary-cut"},{redFirst:false,dispute:false,reviewFirst:true,nativeCandidate:true,pydanticCandidate:true,sandboxLoss:"review-secondary-missing"},{redFirst:false,dispute:false,reviewFirst:true,nativeCandidate:true,pydanticCandidate:true,sandboxLoss:"review-secondary"},{redFirst:false,dispute:false,reviewFirst:true,nativeCandidate:true,pydanticCandidate:true,sandboxLoss:"review-unbound"},{redFirst:false,dispute:false,reviewFirst:true,nativeCandidate:true,pydanticCandidate:true,sandboxLoss:"review-missing"},{redFirst:false,dispute:false,reviewFirst:true,nativeCandidate:true,pydanticCandidate:true,sandboxLoss:"review-retained"},{redFirst:true,dispute:false,nativeCandidate:true,pydanticCandidate:true,sandboxLoss:"repair-unbound"},{redFirst:true,dispute:false,nativeCandidate:true,pydanticCandidate:true,sandboxLoss:"repair-missing"},{redFirst:true,dispute:false,nativeCandidate:true,pydanticCandidate:true,sandboxLoss:"repair-retained"},{redFirst:false,dispute:false,simple:false,sandboxLoss:"retained"},{redFirst:false,dispute:false,simple:false,sandboxLoss:"unbound"},{redFirst:false,dispute:false,simple:false,sandboxLoss:"missing"},{redFirst:true,dispute:false,repairConfirmed:"BAD"},{redFirst:true,dispute:false,repairConfirmed:"GOOD"},{redFirst:true,dispute:false,repairConfirmed:"WRONG_ARTIFACT"},{redFirst:false,dispute:false,reviewFirst:true,candidateConflict:true,viaApi:true,simple:true},{redFirst:false,dispute:false,reviewFirst:true,candidateConflict:true,viaApi:true,simple:true,candidateAdvisoryLoss:"none"},{redFirst:false,dispute:false,reviewFirst:true,candidateConflict:true,viaApi:true,simple:true,candidateAdvisoryLoss:"stored-result"},{redFirst:false,dispute:false,reviewFirst:true,candidateConflict:true,viaApi:true,simple:true,candidateAdvisoryLoss:"unknown-result"},{redFirst:false,dispute:false,reviewFirst:true,candidateConflict:true,viaApi:true,simple:true,candidateAdvisoryLoss:"downstream-unknown"},{redFirst:false,dispute:false,reviewFirst:true,candidateConflict:true,viaApi:true,simple:true,candidateAdvisoryLoss:"legacy"},{redFirst:true,dispute:false,nativeCandidate:true,pydanticCandidate:true,lostVerifyProgress:"before_retest"},{redFirst:true,dispute:false,nativeCandidate:true,pydanticCandidate:true,lostVerifyProgress:"unknown_retest"},{redFirst:true,dispute:false,nativeCandidate:true,pydanticCandidate:true,lostRepairReply:true},{redFirst:true,dispute:false,nativeCandidate:true,pydanticCandidate:true,unknownRepairReply:true},{redFirst:false,dispute:false,reviewFirst:true,nativeCandidate:true,pydanticCandidate:true},{redFirst:false,dispute:false,nativeCandidate:true,pydanticCandidate:true,unknownNativeReply:true},{redFirst:true,dispute:false,nativeCandidate:true,pydanticCandidate:true,lostVerifyProgress:"after_repair"},{redFirst:false,dispute:false,nativeCandidate:true,pydanticCandidate:true,lostNativeReply:true},{redFirst:true,dispute:false,nativeCandidate:true,lostVerifyProgress:"unknown_base"},{redFirst:true,dispute:false,nativeCandidate:true,lostVerifyProgress:"before_repair"},{redFirst:true,dispute:false,nativeCandidate:true,lostVerifyProgress:"after_repair"},{redFirst:true,dispute:false,nativeCandidate:true,lostVerifyProgress:"unknown_repair"},{redFirst:true,dispute:false,nativeCandidate:true},{redFirst:false,dispute:false,nativeCandidate:true,lostNativeReply:true},{redFirst:false,dispute:false},{redFirst:false,dispute:false,lostCandidateReceipt:true}, {redFirst:false,dispute:false,nativeCandidate:true,pydanticCandidate:true,lostCandidateReceipt:"before_persist"},{redFirst:false,dispute:false,nativeCandidate:true,lostCandidateReceipt:"before_persist"},{redFirst:false,dispute:false,lostGraphResult:"source"},{redFirst:false,dispute:false,lostGraphResult:"verification"},{redFirst:false,dispute:false,reviewFirst:true,lostGraphResult:"repair"},{redFirst:true,dispute:false},{redFirst:true,dispute:false,repairEvidence:true},{redFirst:true,dispute:true},{redFirst:false,dispute:false,reviewFirst:true},{redFirst:true,dispute:true,viaApi:true},{redFirst:false,dispute:false,reviewFirst:true,viaApi:true,simple:true},{redFirst:false,dispute:false,planningRed:"design"},{redFirst:false,dispute:false,planningRed:"design",lostCommandReceipt:true},{redFirst:false,dispute:false,planningRed:"planning"},{redFirst:false,dispute:false,researchRed:"external-replan",lostCommandReceipt:true},{redFirst:false,dispute:false,planningRed:"design",applyGraph:true},{redFirst:false,dispute:false,researchRed:"external"},{redFirst:false,dispute:false,researchRed:"source"},{redFirst:false,dispute:false,researchRed:"external-stalled"},{redFirst:false,dispute:false,researchRed:"external-replan",applyGraph:true},{redFirst:false,dispute:false,researchRed:"external-field-recovery"},{redFirst:false,dispute:false,acceptanceRetry:true},{redFirst:false,dispute:false,acceptanceRetry:true,viaApi:true},{redFirst:false,dispute:false,explicitDiagnosis:"FAIL"},{redFirst:false,dispute:false,explicitDiagnosis:"PASS"},{redFirst:false,dispute:false,explicitDiagnosis:"CONFIRMED_BAD"},{redFirst:false,dispute:false,explicitDiagnosis:"CONFIRMED_GOOD"},{redFirst:false,dispute:false,explicitDiagnosis:"CONFIRMED_WRONG_ARTIFACT"}])test("compound graph connects source and external research, reviewed design, reviewed plan, candidate and shared Sandbox receipts; repair="+redFirst+"; dispute="+dispute+"; final review repair="+reviewFirst+(candidateConflict?"; DASD candidate conflict=true":"")+(candidateAdvisoryLoss?"; DASD candidate retained="+candidateAdvisoryLoss:"")+"; HTTP ingress="+viaApi+"; direct candidate="+simple+"; prerequisite rejection="+planningRed+"; explicit apply="+applyGraph+"; research gap="+researchRed+"; acceptance retry="+acceptanceRetry+"; explicit diagnosis="+explicitDiagnosis+"; lost command receipt="+lostCommandReceipt+"; lost candidate receipt="+lostCandidateReceipt+"; lost graph result="+lostGraphResult+"; repair evidence="+repairEvidence+"; native candidate="+nativeCandidate+"; pydantic candidate="+pydanticCandidate+"; lost repair reply="+lostRepairReply+"; unknown repair reply="+unknownRepairReply+"; unknown native reply="+unknownNativeReply+"; lost native reply="+lostNativeReply+"; lost verification progress="+lostVerifyProgress+"; repair confirmed="+repairConfirmed+"; Sandbox loss="+sandboxLoss+(candidateRetention?"; candidate retention=true":"")+(primarySecond?"; primary refix ordinal under expired telemetry":""),async t=>{
 const {DurableWriterLock}=require("../../orchestrator/durable-writer-lock.js"),{DurableFileIO}=require("../../orchestrator/durable-file-io.js"),{RuntimeEvidenceStore}=require("../runtime-evidence.js"),{randomUUID}=require("node:crypto");
 const {PLANNING_DELIVERABLE_FIELDS}=require("../command-module/index.js");
 const processRestart=process.env.E07_RESTART_PHASE||null;
 if(sandboxLoss&&!processRestart){
  const shared=fs.mkdtempSync(path.join(os.tmpdir(),"sandbox-bound-restart-"));
  try{
   const {NODE_TEST_CONTEXT,...env}=process.env,cp=require("node:child_process");
   const child=(phase,cut=false)=>cp.spawnSync(process.execPath,["--test","--test-name-pattern","Sandbox loss="+sandboxLoss+"$",__filename],{cwd:process.cwd(),env:{...env,E07_RESTART_PHASE:phase,E07_RESTART_ROOT:shared,C33_SECONDARY_CUT:cut?"1":"0"},encoding:"utf8",timeout:30000,maxBuffer:8*1024*1024});
   const first=child("initial");assert.equal(first.status,1,first.stdout+first.stderr);
   assert.ok(fs.existsSync(path.join(shared,"restart.json")),first.stdout+first.stderr);const previous=JSON.parse(fs.readFileSync(path.join(shared,"restart.json"),"utf8"));assert.equal(previous.mode,sandboxLoss);
   if(sandboxLoss==="review-secondary-cut"){const cut=child("recover",true);console.log(cut.stdout);assert.equal(cut.status,1,cut.stdout+cut.stderr);assert.ok(fs.existsSync(path.join(shared,"secondary-cut.json")),cut.stdout+cut.stderr);}
   if(sandboxLoss?.startsWith("review-secondary-ready2")){const cut=child("recover",true);console.log(cut.stdout);assert.equal(cut.status,1,cut.stdout+cut.stderr);assert.ok(fs.existsSync(path.join(shared,"secondary-ready2.json")),cut.stdout+cut.stderr);}
   if(["review-secondary-retained2","review-secondary-missing2"].includes(sandboxLoss)){const cut=child("recover",true);console.log(cut.stdout);assert.equal(cut.status,1,cut.stdout+cut.stderr);assert.ok(fs.existsSync(path.join(shared,"secondary-retained2.json")),cut.stdout+cut.stderr);}
   const second=child("recover");console.log(second.stdout);assert.equal(second.status,0,second.stdout+second.stderr);
  }finally{fs.rmSync(shared,{recursive:true,force:true});}
  return;
 }
 const root=processRestart?process.env.E07_RESTART_ROOT:fs.mkdtempSync(path.join(os.tmpdir(),"personal-compound-graph-")),repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");
 if(processRestart!=="recover"){initializeRepo(repo);fs.writeFileSync(path.join(repo,"package.json"),JSON.stringify({name:"fixture",scripts:{test:sandboxLoss?"node --test --test-reporter=tap tests/b.test.cjs":"node a.js"}}));if(sandboxLoss){fs.mkdirSync(path.join(repo,"tests"));fs.writeFileSync(path.join(repo,"tests/b.test.cjs"),"require('node:test')('original export',()=>require('node:assert/strict').equal(require('../b.js'),43));\n");}fs.mkdirSync(runtimeRoot,{mode:0o700});}
 const lock=DurableWriterLock.acquire({root:path.join(runtimeRoot,"durable")});t.after(()=>{lock.close();if(!processRestart)fs.rmSync(root,{recursive:true,force:true});});
 const policy=new RepoPolicy({workspaceRoot:root}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:new DurableFileIO({writerLock:lock})}),patchService=new PatchService({runtimeRoot,repoPolicy:policy});
 let injectedLoss=0;
 let advisoryLost=0,normalLost=0,legacyStrip=0,advisoryRef=null,advisoryResult=null,normalIntentRef=null,nativePosts=0,nativeResult=null,nativeAdapter=null;const nativeErrors=[];
 if(candidateAdvisoryLoss){
  const commit=authority.commitDurable.bind(authority);authority.commitDurable=async args=>{
   const rows=args.immutableRecords||[];
   if(candidateAdvisoryLoss==="legacy"){
    const row=rows.find(r=>r.record.refs?.stage?.startsWith("graph_review_cycle_")&&r.record.payload?.candidate_advisory_handoff_v1===true&&r.record.payload.status==="DISPATCHED");
    if(row){legacyStrip++;const {makeDurableWorkflowStage}=require("../control/durable-workflow-stage.js"),p={...row.record.payload};delete p.candidate_advisory_handoff_v1;const old=makeDurableWorkflowStage({runId:args.runId,key:row.record.refs.stage,payload:p});return commit({...args,manifestPatch:{...args.manifestPatch,workflow_input_refs:{...args.manifestPatch.workflow_input_refs,[old.key]:old.path}},immutableRecords:rows.map(r=>r===row?{path:old.path,record:old.record}:r)});}
   }
   const row=rows.find(r=>r.record.refs?.stage?.startsWith("graph_command_")&&r.record.payload?.status==="RESULT"&&r.record.payload.evaluation?.calls?.some(c=>c.model==="dasd4b"));
   if(row&&candidateAdvisoryLoss!=="none"&&!advisoryLost){
    advisoryLost++;if(candidateAdvisoryLoss!=="unknown-result"){await commit(args);advisoryRef=row.path;advisoryResult=authority.readDurableRecord(advisoryRef);}
    throw Object.assign(Error("AI_CORE_TIMEOUT"),{code:"AI_CORE_TIMEOUT",outcome_unknown:true});
   }
   const intent=rows.find(r=>r.record.refs?.stage?.startsWith("graph_candidate_advice_handoff_"));
   if(intent){
    await commit(args);assert.equal(normalIntentRef,null);normalIntentRef=intent.path;
    const p=authority.readDurableRecord(intent.path).payload,cycle=authority.readDurableRecord(p.admission_ref).payload,advice=authority.readDurableRecord(p.advisory_ref).payload;
    const {contentHash}=require("../../orchestrator/durable-contracts.js");
    assert.equal(p.status,"DISPATCHED");assert.equal(cycle.status,"DISPATCHED");assert.equal(cycle.candidate_advisory_handoff_v1,true);assert.ok(p.task_id);assert.ok(p.candidate_id);assert.ok(p.candidate_hash);
    assert.equal(advice.outcome.state,"ARBITRATED");assert.equal(advice.outcome.advisory_model_receipt.reported_model_id,require("../roles.js").PERSONAL_MODEL_IDS.dasd4b);
    const {tool_evidence,...dataOnly}=advice.outcome;assert.equal(p.advice_digest,contentHash(dataOnly));assert.deepEqual(advice.outcome.arbitration,nativeResult);
    const prior=patchService.load(p.candidate_id);assert.equal(prior.candidate_hash,p.candidate_hash);assert.equal(prior.requirement_binding.payload.run_id,args.runId);
    return;
   }
   return commit(args);
  };
  const http=require("node:http"),{createAiCoreAdapter}=require("../adapters/ai-core.js"),{PERSONAL_MODEL_IDS,PERSONAL_MODEL_PORTS}=require("../roles.js"),id=PERSONAL_MODEL_IDS.dasd4b;
  const server=http.createServer(async(req,res)=>{try{
   if(req.method==="GET"){assert.equal(req.url,"/v1/models");res.setHeader("content-type","application/json");res.end(JSON.stringify({object:"list",data:[{object:"model",id}]}));return;}
   assert.equal(req.url,"/v1/chat/completions");nativePosts++;let raw="";for await(const c of req)raw+=c;
   const b=JSON.parse(raw);assert.equal(b.model,id);assert.equal(b.stream,true);assert.equal(b.max_tokens,4096);assert.equal(b.reasoning_budget_tokens,3328);assert.ok(!Object.hasOwn(b,"tools"));assert.ok(nativeResult);
   res.writeHead(200,{"content-type":"text/event-stream","X-AI-Core-Local-Token-Budget":JSON.stringify({context_tokens:8192,effective_max_tokens:4096})});
   const rows=[{model:id,choices:[{delta:{reasoning_content:"fixture private reasoning must not escape"},finish_reason:null}]},{model:id,choices:[{delta:{content:JSON.stringify(nativeResult)},finish_reason:"stop"}]},{model:id,choices:[],usage:{prompt_tokens:100,completion_tokens:1200,total_tokens:1300,thinking_tokens:1030}}];res.end(rows.map(r=>"data: "+JSON.stringify(r)+"\n\n").join("")+"data: [DONE]\n\n");
  }catch(e){nativeErrors.push(e);res.writeHead(500).end();}});
  await new Promise((r,j)=>{server.once("error",j);server.listen(0,"127.0.0.1",r);});t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));});
  const origin="http://127.0.0.1:"+server.address().port,gates=Object.fromEntries(Object.entries(PERSONAL_MODEL_IDS).map(([k,model_id])=>[k,{model_id,origin:"http://127.0.0.1:"+PERSONAL_MODEL_PORTS[k],runtime_context_tokens:8192,max_output_tokens:k==="dasd4b"?4096:2048}]));
  nativeAdapter=createAiCoreAdapter({baseUrl:"http://127.0.0.1:18187",apiKey:"fixture",dispatcher:{},fetchImpl:(url,o)=>{assert.equal(new URL(url).origin,gates.dasd4b.origin);const {dispatcher,...req}=o;return fetch(origin+new URL(url).pathname,req);},dispatchMode:"model_gates",commandModelGates:gates,personalDevelopment:true,runtimeContextTokens:8192,dasdNativeAdvisory:true});
 }
 if(lostCommandReceipt){
  const commit=authority.commitDurable.bind(authority);
  authority.commitDurable=async args=>{
    const result=await commit(args);
    const saved=args.immutableRecords?.find(r=>r.record?.refs?.stage?.startsWith("graph_command_")&&r.record?.payload?.status==="RESULT");
    const candidate=saved?.record?.payload?.evaluation?.selected_candidate;
    if(injectedLoss===0&&candidate&&(researchRed==="external-replan"?candidate.model_selection?.work_graph?.some(t=>t.task_id==="external_more"):candidate.capability==="design"&&candidate.sections?.requirements?.includes("Revised explicit contract"))){
      injectedLoss++;throw Object.assign(Error("AI_CORE_TIMEOUT"),{code:"AI_CORE_TIMEOUT"});
    }
    return result;
  };
 }
 let lostGraph=0;
 if(lostGraphResult){const commit=authority.commitDurable.bind(authority),{contentHash}=require("../../orchestrator/durable-contracts.js");authority.commitDurable=async args=>{const target=args.immutableRecords?.find(r=>r.record?.payload?.status==="RESULT"&&(lostGraphResult==="source"?r.record?.refs?.stage==="graph_task_"+contentHash("source").slice(0,32):lostGraphResult==="verification"?r.record?.refs?.stage==="graph_task_"+contentHash("verify_a").slice(0,32):r.record?.refs?.stage?.startsWith("graph_review_cycle_")&&r.record?.payload?.observation?.result?.verification));if(target&&!lostGraph){lostGraph++;throw Object.assign(Error("NETWORK_TIMEOUT"),{outcome_unknown:true});}return commit(args);};}
 let progressLoss=0;
 if(lostVerifyProgress){
  const commit=authority.commitDurable.bind(authority);
  authority.commitDurable=async args=>{
   const target=args.immutableRecords?.find(r=>lostVerifyProgress==="after_repair"?r.record?.refs?.stage?.startsWith("graph_verified_"):r.record?.refs?.stage?.startsWith("graph_verify_progress_")&&r.record?.payload?.state===(lostVerifyProgress==="unknown_base"?"BASE_READY":["before_retest","unknown_retest"].includes(lostVerifyProgress)?"REPAIR_RETEST_PENDING":"REPAIR_PENDING"));
   if(target&&!progressLoss&&processRestart!=="recover"){progressLoss++;
    if(processRestart==="initial"){assert.equal(lostVerifyProgress,"before_retest");const snapshot=authority.loadDurable(args.runId);const ref=Object.entries(snapshot.manifest.workflow_input_refs).find(([k])=>k.startsWith("graph_verify_progress_"))[1];const ready=authority.readDurableRecord(ref).payload;assert.equal(ready.state,"REPAIR_CANDIDATE_READY");assert.equal(ready.snapshot.candidateVerification,null);fs.writeFileSync(path.join(root,"restart.json"),JSON.stringify({run_id:args.runId,candidate:ready.snapshot.candidate_id,original:ready.initial_candidate_id,model_dispatches:snapshot.manifest.job.model_dispatches,epoch:snapshot.state.execution_epoch}));process.exit(73);}
    if(["unknown_repair","unknown_retest"].includes(lostVerifyProgress)){await commit(args);throw Object.assign(Error("EPOCH_FENCED"),{code:"EPOCH_FENCED",outcome_unknown:true});}throw Object.assign(Error("NETWORK_TIMEOUT"),{outcome_unknown:true});}
   return commit(args);
  };
 }
 let lostCandidate=0,priorPrepared=null,priorPreparedRef=null;
 if(lostCandidateReceipt){const persist=patchService.persistCandidate.bind(patchService);patchService.persistCandidate=candidate=>{
  if(lostCandidateReceipt==="before_persist"){
    const run=candidate.requirement_binding.payload.run_id,refs=authority.loadDurable(run).manifest.workflow_input_refs;
    const prepared=Object.entries(refs).find(([k])=>k.startsWith("graph_prepared_"));
    assert.ok(prepared);assert.equal(fs.existsSync(path.join(patchService.candidates,candidate.id+".json")),false);
    if(lostCandidate++===0){priorPreparedRef=prepared[1];priorPrepared=authority.readDurableRecord(priorPreparedRef);assert.equal(priorPrepared.payload.observation.result.candidate_id,candidate.id);assert.equal(priorPrepared.payload.observation.result.candidate_hash,candidate.candidate_hash);throw Object.assign(Error("CANDIDATE_PERSIST_OUTCOME_UNKNOWN"),{outcome_unknown:true});}
    assert.equal(prepared[1],priorPreparedRef);assert.deepEqual(authority.readDurableRecord(prepared[1]),priorPrepared);assert.equal(candidate.id,priorPrepared.payload.observation.result.candidate_id);assert.equal(candidate.candidate_hash,priorPrepared.payload.observation.result.candidate_hash);
  }
  const actual=persist(candidate);if(lostCandidateReceipt!=="before_persist"&&lostCandidate++===0)throw Object.assign(Error("CANDIDATE_PERSIST_OUTCOME_UNKNOWN"),{outcome_unknown:true});return actual;
 };}
 const directTask="Create b.js exporting 43, test without applying. Use exactly one export assignment.";
 if(applyGraph)fs.writeFileSync(path.join(repo,"package.json"),JSON.stringify({name:"fixture",scripts:{test:"node -e \"require('node:assert/strict').equal(require('./b.js'),43)\""}}));
 if(explicitDiagnosis){fs.writeFileSync(path.join(repo,"a.js"),"module.exports="+(explicitDiagnosis==="PASS"?"43":"42")+";\n");fs.writeFileSync(path.join(repo,"package.json"),JSON.stringify({name:"fixture",scripts:{test:"node -e \"require('node:assert/strict').equal(require('./a.js'),43)\""}}));}
 const repairQuoteCase=process.env.C_REPAIR_QUOTE==="1",exactScoutQuote=repairQuoteCase?"const originalExportContract = 42;":"module.exports=42;";
 if(repairQuoteCase&&processRestart!=="recover")fs.writeFileSync(path.join(repo,"a.js"),"module.exports=42;\n//"+"x".repeat(13400)+"\n"+exactScoutQuote+"\n");
 if(nativeCandidate&&processRestart!=="recover"){const git=(...args)=>require("node:child_process").execFileSync("git",["-C",repo,...args],{stdio:"pipe"});git("init","-q");git("add",".");git("-c","user.email=fixture@example.invalid","-c","user.name=Fixture","commit","-qm","fixture");}
 const rawRequest=explicitDiagnosis?"Diagnose the reproduced wrong export in a.js, independently review the diagnosis, design and plan the correction with independent reviews, then create and test a candidate without applying. a.js must export 43.":simple?JSON.stringify({task:directTask,paths:["b.js"],acceptance_catalog:[{acceptance_id:"export",requirement:"Create b.js exporting 43",verification:"Executed export assertion"},{acceptance_id:"isolated",requirement:"test without applying",verification:"Isolated Sandbox and unchanged repository"},{acceptance_id:"single",requirement:"Use exactly one export assignment.",verification:"Compare actual candidate source"}]}):"Read a.js, research CommonJS export contract, produce design and development plan for b.js exporting 43, independently review each, create and test candidate "+(applyGraph?"and apply after explicit parent approval":"without applying")+". Use exactly one export assignment.";
 const calls=[],candidateChecks=[],fixtureErrors=[],planningAttempts=new Map();let reads=0,searches=0,plannerCalls=0,baselineChecks=0;const repairWorkCalls=new Map();
 const external={title:"CommonJS modules",url:"https://nodejs.org/api/modules.html",authority:"REGISTERED_PUBLIC_KB",excerpt:"module.exports defines the exported value.",source_ref:"fixture-node-modules",version:"v22",canonical_record_id:"fixture-node-v22"};
 // Exercise the real existing COLLECT_ONLY adapter against a scripted
 // provider, rather than bypassing its immutable raw witness contract.
 const {createEvidenceSearchAdapter,stableStringify:collectionStringify}=require("../adapters/evidence-search.js");
 const collectionHash=value=>require("node:crypto").createHash("sha256").update(collectionStringify(value)).digest("hex");
 const evidenceSearch=createEvidenceSearchAdapter({baseUrl:"https://fixture.invalid",internalCredential:"x".repeat(32),fetchImpl:async(_url,opts)=>{
   searches++;const req=JSON.parse(opts.body);assert.equal(req.result_mode,"COLLECT_ONLY");assert.equal(req.paid_search.enabled,false);assert.ok(opts.headers["x-astera-signature"]);
   const id=external.source_ref,item={schema_version:"astera.evidence-candidate.v1",candidate_id:id,title:external.title,excerpt:external.excerpt,canonical_record_id:external.canonical_record_id,canonical_locator:{url:external.url,replayable:true},content_hash:collectionHash(external.excerpt),version:external.version,cost:{class:"FREE"},source_class:"FREE_GENERAL_WEB",retrieval_trace:{fetched_actual_page:true},registered_kb_source:{target_id:id,official_url:external.url}};
   const conditionRows=(req.conditions?.length?req.conditions:[{condition_id:"c1"}]).map((x,i)=>({condition_id:x.condition_id||"condition_"+(i+1),status:"KB_SUPPORTED",supporting_candidate_ids:[id],contradicting_candidate_ids:[],registered_kb_candidate_ids:[id],general_agreement_candidate_ids:[],independent_pairs:[]}));
   const collection={decision_authority:"CALLER_AI",adoption_status:"ASSESSED",status:"COLLECTED",candidate_count:1,candidates:[item],maximum_results:req.maximum_results,result_limit_reached:false,assessment:{policy:"REGISTERED_KB_OR_INDEPENDENT_GENERAL_V1",decision_authority:"CALLER_AI",semantic_truth_confirmed:false,conditions:conditionRows,accepted_candidate_ids:[id],candidate_decisions:[{candidate_id:id,status:"ACCEPTED_AS_SOURCE",reasons:["REGISTERED_PUBLIC_KB"]}]}};
   const envelope={schema_version:"astera.evidence-search.result.v1",request_id:req.request_id,caller_id:req.caller_id,status:"COLLECTION_COMPLETE",result_mode:"COLLECT_ONLY",ai_used:false,payment_executed:false,evidence:[],quality:{final:{status:"SOURCE_ASSESSED",score_bp:null}},coverage:null,collection};
   return {ok:true,text:async()=>JSON.stringify({...envelope,result_hash:collectionHash(envelope)})};
 }});
 // Model transport is a fixture; all workflow, evidence records, dependency
 // execution, patch creation, actual test process, and durable state are real.
 const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",planning_model:"deepseek4b",local_role_route_binding:"a".repeat(64),commandModelStatus:()=>({configured_models:["deepseek4b","qwen38","mimo9b","dasd4b"]}),...(candidateConflict?{dasd_advisory_max_tokens:4096,dasd_advisory_timeout_ms:900000}:{}),
  callCommandModel:async(model,opts)=>{
   const p=JSON.parse(opts.user).task;
   if(viaApi&&/^chat_dev_[a-f0-9]{16}$/.test(p.case_id)){assert.equal(model,"deepseek4b");assert.equal(p.instruction,rawRequest);assert.ok(p.evidence.some(e=>e.evidence_id==="repo_planning_scope"));plannerCalls++;return {content:JSON.stringify(plan)};}
   if(p.case_id.startsWith("replan_")){
    assert.equal(p.instruction,rawRequest);
    const context=JSON.parse(p.context);assert.ok(context.retiring_task_ids.includes("external"));
    assert.ok(context.bound_task_ids.includes("source"));
    if(researchRed==="external-stalled"||researchRed==="external-field-recovery"&&!context.authorized_field_directives.length)return {content:JSON.stringify({...plan,disposition:"NEEDS_EVIDENCE",unknowns:["No alternate authoritative source is available"]})};
    assert.ok(["external-replan","external-field-recovery"].includes(researchRed));if(researchRed==="external-field-recovery")assert.equal(context.authorized_field_directives[0].instruction,"Use the authoritative Node export contract as the design basis.");calls.push("replan");
    const revised=structuredClone(plan);
    revised.model_selection.work_graph=revised.model_selection.work_graph.map(t=>t.task_id==="external"?{...t,task_id:"external_more",deliverable:"Resolve missing exact CommonJS export conditions from the existing authoritative Node evidence"}:{...t,depends_on:t.depends_on.map(id=>id==="external"?"external_more":id)});
    return {content:JSON.stringify(revised)};
   }
   if(candidateConflict&&p.case_id.endsWith("_work_arbitrate")){assert.equal(model,"dasd4b");const ctx=JSON.parse(p.context);assert.equal(ctx.assigned_work.role,"patch_engineer");calls.push("candidate_arbitrate");assert.match(p.instruction,/Independently solve/);const result={disposition:"PLAN",expected_decision:"DASD_ADVICE_SENTINEL",action_plan:["Compare actual duplicate assignment"],model_selection:{roles:["patch_engineer"],policy:"advisory",work_graph:[{...ctx.assigned_work,depends_on:[]}]},tool_selection:"none",correction:"normal work only",verification:"independent Qwen",completion_criteria:"advisory only",evidence_refs:p.evidence.map(e=>e.evidence_id),unknowns:[]};if(nativeAdapter){nativeResult=result;return nativeAdapter.callCommandModel(model,opts);}return {content:JSON.stringify(result)};}
   if(p.case_id.startsWith("consult_")){const arbitration=p.case_id.endsWith("_arbitrate");assert.equal(model,arbitration?"dasd4b":"deepseek4b");calls.push(arbitration?"arbitrate":"consult_select");const role=arbitration?"diagnoser":"researcher";return {content:JSON.stringify({disposition:"PLAN",expected_decision:"Bound advisory result",action_plan:["Check actual failed export"],model_selection:{roles:[role],policy:"read only",work_graph:[{task_id:"consult",kind:arbitration?"diagnosis":"research",role,paths:[],depends_on:[],deliverable:"Check failing export evidence",verification:"Actual failed check",acceptance_ids:["export"]}]},tool_selection:"existing evidence",correction:"preserve original",verification:"registered evidence",completion_criteria:"advisory result",evidence_refs:[p.evidence[0].evidence_id],unknowns:[]})};}
   assert.equal(model,"deepseek4b");const cap=JSON.parse(p.instruction).capability;
   calls.push(cap);
   const attempt=(planningAttempts.get(cap)||0)+1;planningAttempts.set(cap,attempt);
   if(attempt>1){assert.equal(cap,planningRed);const feedback=JSON.parse(opts.user).planning_revision_data_only;assert.ok(feedback?.prior_deliverable?.candidate);assert.ok(feedback.independent_reviews.some(r=>r.verdict==="FAIL"&&r.claims.some(c=>c.statement.includes("Missing requirement"))));assert.doesNotMatch(p.context,/PLANNING_REVISION_DATA_ONLY|Missing requirement/);}
   assert.match(p.context,/Original compound request/);
   if(researchRed==="external-field-recovery"&&cap==="design")assert.match(p.context,/Use the authoritative Node export contract as the design basis/);
   const admitted=p.evidence.map(e=>({id:e.evidence_id,record:JSON.parse(e.observation)}));
   assert.ok(admitted.some(e=>e.record.source_type==="OFFICIAL_EXTERNAL"));
   if(cap==="planning")assert.ok(admitted.some(e=>e.record.payload?.kind==="planning_deliverable_model_output"&&e.record.payload.value.capability==="design"));
   return {content:JSON.stringify({disposition:"PLAN",capability:cap,sections:Object.fromEntries(PLANNING_DELIVERABLE_FIELDS[cap].map(k=>[k,"Fixture "+k+": b.js exports 43, preserve a.js and independently test the isolated candidate."+(attempt>1?" Revised explicit contract.":"")])),evidence_refs:admitted.map(e=>e.id),unknowns:[]})};
  },
  callRoleModel:async(role,model,opts)=>{
   // Source tool continuation appends actual runtime observations to the
   // original user JSON. Do not parse that combined prompt as bare JSON.
   if(role==="code_scout"){
    assert.equal(model,"mimo9b");reads++;
    if(reads===1){calls.push("source");return {content:JSON.stringify({tool_requests:[{tool:"source.read",arguments:{path:"a.js",...(repairQuoteCase?{offset_chars:12000,max_chars:2400}:{})},reason:"Inspect original export"}]})};}
    assert.match(opts.user,explicitDiagnosis==="PASS"?/module.exports=43/:/module.exports=42/);
    if(researchRed==="source"&&reads===2)return {content:JSON.stringify({relevant_files:["a.js"],call_path:[],contract_mismatch:null,excluded_files:[],unknowns:["Need explicit export comparison"]})};
    if(researchRed==="source"){assert.match(opts.user,/research_revision_data_only/);calls.push("source_revision");}
    if(process.env.C_FACTORY_QUOTE==="1"||repairQuoteCase){
      const m=require("../control/tool-loop.js").TOOL_OBSERVATION_MARKER,offset=opts.user.indexOf(m);assert.ok(offset>=0);
      const observed=JSON.parse(opts.user.slice(offset+m.length).split("\n\nRUNTIME_")[0]).evidence_window.items.find(r=>r.range?.path==="a.js"&&(!repairQuoteCase||r.range.offset_chars===12000));
      assert.ok(observed);scoutQuoteRef=observed.parent_evidence_id;
      return {content:JSON.stringify({relevant_files:["a.js"],call_path:[],contract_mismatch:null,excluded_files:[],unknowns:[],claims:[{type:"FACT",statement:"a.js exports the original value",evidence_refs:[scoutQuoteRef],comparison:{source_ref:scoutQuoteRef,source_quote:exactScoutQuote}}]})};
    }
    return {content:JSON.stringify({relevant_files:["a.js"],call_path:[],contract_mismatch:null,excluded_files:[],unknowns:[]})};
   }
   const p=JSON.parse(opts.user.split(/\n\nRUNTIME_[A-Z_]+=/)[0]);
   if(repairEvidence&&["diagnoser","patch_engineer"].includes(role)){
    const count=repairWorkCalls.get(role)||0;
    if(opts.outputEnvelope==="ROLE_WORK_ITEM_V1"){
      assert.match(opts.system,/missing_evidence_requests/);repairWorkCalls.set(role,count+1);
      if(count===1){const tool=role==="diagnoser"?"evidence.read":"source.read";const args=role==="diagnoser"?{evidence_id:p.registered_evidence_ids.find(id=>id.startsWith("EVI_")),max_chars:1200} :{path:"package.json",max_chars:1200};return {content:JSON.stringify({status:"CONTINUE",progress:{evidence_refs:[],remaining_work:"Inspect exact repair evidence",missing_evidence_requests:[{tool,arguments:args,reason:"Inspect omitted repair evidence"}]}})};}
      assert.equal(count,2);assert.match(opts.user,/runtime_supplemental_tool_evidence_data_only/);assert.ok(p.registered_evidence_ids.some(id=>id.startsWith("TRE_")));
      const failure=p.registered_evidence.find(e=>e.payload?.kind==="deterministic_sandbox_check"&&e.payload.status==="FAIL");
      if(role==="diagnoser"){assert.ok(failure);calls.push("diagnosis");return {content:JSON.stringify({status:"COMPLETE",result:{diagnosis_status:"HYPOTHESES_RETAINED",hypotheses:[{id:"H1",status:"HYPOTHESIS",statement:"The isolated candidate exports 42 instead of the required 43.",evidence_refs:[failure.evidence_id],counter_evidence_refs:[],falsification_condition:"The exact candidate returns 43."}],confirmed_root_cause:null,unsupported_claims:[]}})};}
      calls.push("repair");return {content:JSON.stringify({status:"COMPLETE",result:{operations:[{type:"create",path:"b.js",content:"module.exports=43;\n"}],summary:"Repair isolated export"}})};
    }
    if((role==="diagnoser"&&p.failed_checks||role==="patch_engineer"&&p.previous_candidate)&&count===0){repairWorkCalls.set(role,1);throw Object.assign(Error("COMMAND_GATE_INCOMPLETE_RESPONSE"),{code:"COMMAND_GATE_INCOMPLETE_RESPONSE",meta:{completion_kind:"OUTPUT_LIMIT"}});}
   }
   if(role==="researcher"){
    assert.equal(model,"qwen38");if(p.review_feedback){calls.push("consult_research");return {content:JSON.stringify({research_status:"SUPPORTED",answer:external.excerpt,evidence_refs:[p.evidence[0].evidence_id],rejected_source_refs:[],contradictions:[],bound_version:"v22"})};}const revision=!!p.research_revision_data_only,replanned=p.assigned_task?.task_id==="external_more";calls.push(replanned?"external_replanned":revision?"external_revision":"external");assert.ok(p.official.some(e=>e.payload?.source_ref===external.source_ref));
    const insufficient=researchRed==="external-stalled"||["external-replan","external-field-recovery"].includes(researchRed)&&!replanned||researchRed==="external"&&!revision;
    return {content:JSON.stringify({research_status:insufficient?"INSUFFICIENT_EVIDENCE":"SUPPORTED",answer:insufficient?"Need exact export contract":external.excerpt,evidence_refs:p.official.map(e=>e.evidence_id),rejected_source_refs:[],contradictions:[],bound_version:"v22"})};
   }
   if(role==="diagnoser"){
    if(explicitDiagnosis){calls.push("initial_diagnosis");const failed=p.evidence.find(e=>e.payload?.kind==="deterministic_sandbox_check"&&e.payload.status==="FAIL"&&e.payload.name==="fixture:required-export");assert.ok(failed);const main={id:"H2",status:"HYPOTHESIS",statement:"The actual export of 42 violates the required value 43.",evidence_refs:[failed.evidence_id],counter_evidence_refs:[],falsification_condition:"The unchanged source returns 43."};if(explicitDiagnosis.startsWith("CONFIRMED_")){const alt=p.evidence.find(e=>e.payload?.kind==="deterministic_sandbox_check"&&e.payload.name==="fixture:alternate-export");assert.ok(alt);return {content:JSON.stringify({diagnosis_status:"HYPOTHESES_RETAINED",hypotheses:[{id:"H1",status:"HYPOTHESIS",statement:"The separate alternate expectation of 44 is not met.",evidence_refs:[alt.evidence_id],counter_evidence_refs:[],falsification_condition:"The alternate control assertion passes."},main],confirmed_root_cause:{statement:main.statement,evidence_refs:main.evidence_refs},unsupported_claims:[]})};}return {content:JSON.stringify({diagnosis_status:"HYPOTHESES_RETAINED",hypotheses:[{...main,id:"H1"}],confirmed_root_cause:null,unsupported_claims:[]})};}

    assert.equal(model,"deepseek4b");calls.push(p.prior_diagnosis?"revised_diagnosis":"diagnosis");if(p.prior_diagnosis){assert.equal(p.consultation_advice.state,"ARBITRATED");assert.equal(p.consultation_advice.authority,"ADVISORY_ONLY");}
    if(!simple){assert.ok(p.upstream_evidence.some(e=>e.payload?.kind==="planning_deliverable_model_output"&&e.payload.value.capability==="planning"));
    assert.ok(p.upstream_evidence.some(e=>e.source_type==="OFFICIAL_EXTERNAL"));}else assert.ok(p.upstream_evidence.some(e=>e.payload?.kind==="file_change_scope"));
    const reviewDiagnosis=reviewFirst&&!(sandboxLoss?.startsWith("review-secondary")&&processRestart==="recover");const failed=reviewDiagnosis?p.observed_candidate:p.failed_checks.find(e=>e.payload?.kind==="deterministic_sandbox_check");if(candidateConflict){assert.doesNotMatch(JSON.stringify(p.review_rejections),/DASD_ADVICE_SENTINEL/);assert.equal(p.consultation_advice_data_only?.state,"ARBITRATED");assert.equal(p.consultation_advice_data_only?.arbitration?.expected_decision,"DASD_ADVICE_SENTINEL");assert.equal(p.consultation_advice_data_only.authority,"ADVISORY_ONLY");assert.equal(p.consultation_advice_data_only.advisory_model_receipt.execution_authority,"NONE");if(candidateAdvisoryLoss&&candidateAdvisoryLoss!=="legacy"){assert.ok(normalIntentRef);if(candidateAdvisoryLoss==="downstream-unknown"&&!normalLost){normalLost++;throw Object.assign(Error("AI_CORE_TIMEOUT"),{code:"AI_CORE_TIMEOUT",outcome_unknown:true});}}}
    if(reviewDiagnosis){assert.equal(p.failed_checks.length,0);assert.equal(p.observed_checks[0].status,"PASS");assert.equal(p.review_rejections[0].review.verdict,"FAIL");}else assert.equal(failed.payload.status,"FAIL");
    if(repairConfirmed){const alternate=p.failed_checks.find(e=>e.payload?.kind==="deterministic_sandbox_check"&&e.payload.name==="fixture:alternate-candidate-source");assert.ok(alternate);const selected={id:"H2",status:"HYPOTHESIS",statement:"The actual executable export is 42 rather than 43.",evidence_refs:[failed.evidence_id],counter_evidence_refs:[],falsification_condition:"The actual callable export test succeeds."};return {content:JSON.stringify({diagnosis_status:"HYPOTHESES_RETAINED",hypotheses:[{id:"H1",status:"HYPOTHESIS",statement:"The separate literal-source contract rejects the stale literal 42.",evidence_refs:[alternate.evidence_id],counter_evidence_refs:[],falsification_condition:"The exact candidate source no longer contains stale literal 42."},selected],confirmed_root_cause:{statement:selected.statement,evidence_refs:selected.evidence_refs},unsupported_claims:[]})};}
    return {content:JSON.stringify({diagnosis_status:"HYPOTHESES_RETAINED",hypotheses:[{id:"H1",status:"HYPOTHESIS",statement:reviewDiagnosis?"The exact candidate assigns module.exports twice, contrary to the single assignment requirement.":p.prior_diagnosis?"The executed assertion confirms the candidate exports 42; its literal export violates the required value 43.":"The isolated candidate exports 42 instead of the required 43.",evidence_refs:[failed.evidence_id,...(reviewDiagnosis?p.upstream_evidence.filter(e=>e.payload?.kind==="file_change_scope").map(e=>e.evidence_id):[])],counter_evidence_refs:[],falsification_condition:reviewDiagnosis?"The exact candidate contains a single export assignment.":"The exact candidate returns 43."}],confirmed_root_cause:null,unsupported_claims:[]})};
   }
   if(role==="patch_engineer"){
    if(candidateConflict)assert.doesNotMatch(opts.user,/DASD_ADVICE_SENTINEL/);
    assert.equal(model,"mimo9b");if(nativeCandidate)assert.ok(p.previous_candidate,"native initial candidate must not use legacy JSON");calls.push(p.previous_candidate?"repair":"candidate");
    if(p.previous_candidate){assert.equal(p.diagnosis.hypotheses[0].id,"H1");assert.equal(p.diagnosis_review.verdict,"PASS");if(!simple){assert.ok(p.upstream_evidence.some(e=>e.source_type==="OFFICIAL_EXTERNAL"));assert.ok(p.upstream_tool_evidence.some(e=>e.tool==="source.read"||e.evidence_id?.startsWith("TRE_")));}}
    const context=p.patch_packet.payload.requirement_contract.input.verbatim_context;
    if(!simple)assert.deepEqual(context.planning_deliverables.map(a=>a.capability).sort(),["design","planning"]);else assert.equal(context.planning_deliverables,undefined);
    assert.equal(p.patch_packet.payload.requirement_contract.input.verbatim_request,rawRequest);
    if(explicitDiagnosis){assert.ok(p.diagnosis);assert.ok(p.patch_packet.payload.requirement_contract.input.verbatim_context.independent_hypothesis_review);return {content:JSON.stringify({operations:[{type:"replace",path:"a.js",old:"42",new:"43"}],summary:"Correct actual wrong export"})};}
    return {content:JSON.stringify({operations:[{type:"create",path:"b.js",content:"module.exports="+(redFirst&&!p.previous_candidate?"42":"43")+";\n"+(reviewFirst&&!p.previous_candidate?"module.exports=43; /* redundant */\n":"")}],summary:"Create isolated module"})};
   }
   assert.equal(role,"local_reviewer");assert.equal(model,"qwen38");if(candidateConflict)assert.doesNotMatch(opts.user,/DASD_ADVICE_SENTINEL/);
   if(p.diagnosis){if(sandboxLoss==="review-secondary"&&processRestart==="recover"){const correction=calls.includes("diagnosis_review");assert.equal(opts.system.includes("VALIDATION_FEEDBACK_NOT_EVIDENCE=REVIEW_DETERMINISTIC_CONTRADICTION"),correction);console.log("C33_HYPOTHESIS_CALL",JSON.stringify({validation_correction:correction,refs:p.diagnosis.hypotheses[0].evidence_refs}));}calls.push("diagnosis_review");if(repairConfirmed){const selected=repairConfirmed==="BAD"?p.diagnosis.hypotheses[0]:p.diagnosis.hypotheses[1];const ref=p.diagnosis_artifact?.evidence_id;return {content:JSON.stringify({verdict:"PASS",decision:"DONE",claims:[{type:"INFERENCE",statement:repairConfirmed==="BAD"?"The alternate stale literal check failed.":"The confirmed executable export mismatch is supported by the actual failure.",evidence_refs:[...selected.evidence_refs,...(repairConfirmed!=="WRONG_ARTIFACT"&&ref?[ref]:[])]}]})};}if(explicitDiagnosis?.startsWith("CONFIRMED_")){const artifact=p.diagnosis_artifact?.evidence_id;assert.ok(artifact);const chosen=explicitDiagnosis==="CONFIRMED_BAD"?p.diagnosis.hypotheses[0]:p.diagnosis.hypotheses[1];const refs=[...chosen.evidence_refs,...(explicitDiagnosis==="CONFIRMED_WRONG_ARTIFACT"?[]:[artifact])];return {content:JSON.stringify({verdict:"PASS",decision:"DONE",claims:[{type:"INFERENCE",statement:explicitDiagnosis==="CONFIRMED_BAD"?"The alternate expectation failed.":"The exact wrong export explains the required assertion failure.",evidence_refs:refs}]})};}if(dispute&&!calls.includes("revised_diagnosis"))return {content:JSON.stringify({verdict:"FAIL",decision:"BLOCKED",claims:[{type:"INFERENCE",statement:"The causal explanation needs comparison with the exact assertion.",evidence_refs:p.diagnosis.hypotheses[0].evidence_refs,counter_evidence_refs:p.diagnosis.hypotheses[0].evidence_refs}]})};return {content:JSON.stringify({verdict:"PASS",decision:"DONE",claims:[{type:"INFERENCE",statement:reviewFirst&&!(sandboxLoss?.startsWith("review-secondary")&&processRestart==="recover")?"Actual candidate source establishes duplicate assignment.":"Actual failure supports wrong export hypothesis.",evidence_refs:[...new Set([...p.diagnosis.hypotheses[0].evidence_refs,...(reviewFirst&&!(sandboxLoss?.startsWith("review-secondary")&&processRestart==="recover")?p.evidence.filter(e=>["file_change_scope","isolated_candidate_change","deterministic_sandbox_check"].includes(e.payload?.kind)).map(e=>e.evidence_id):[])])]}]})};}
   if(p.review_packet){calls.push("final_review");if(applyGraph){assert.ok(p.verification_evidence.some(e=>e.payload?.kind==="applied_original_requirement"&&e.payload.value.raw_request===rawRequest));assert.ok(p.verification_evidence.some(e=>e.payload?.kind==="applied_candidate_identity"));assert.match(p.review_instruction,/original request/);}return{content:JSON.stringify({verdict:"PASS",decision:"DONE",claims:[{type:"FACT",statement:"Actual post-apply checks reviewed",evidence_refs:p.verification_evidence.map(e=>e.evidence_id)}]})};}
   if(p.planning_deliverable){
    const a=p.planning_deliverable;calls.push(a.capability+"_review");
    assertPlanningReviewOriginal(p,rawRequest);
    assert.ok(p.evidence.some(e=>e.evidence_id===a.deliverable_ref));
    const reject=a.capability===planningRed&&planningAttempts.get(a.capability)===1;
    return {content:JSON.stringify({verdict:reject?"FAIL":"PASS",decision:reject?"BLOCKED":"DONE",claims:PLANNING_DELIVERABLE_FIELDS[a.capability].map(k=>({type:"INFERENCE",statement:"SECTION "+k+": "+(reject?"Missing requirement for explicit error handling.":"fixture comparison of the complete export and isolated testing contract."),evidence_refs:[a.deliverable_ref,a.request_ref]})).concat(acceptanceRetry?[{type:"INFERENCE",statement:"ACCEPTANCE export: artifact specifies required export and explicit verification",evidence_refs:[a.deliverable_ref,a.request_ref]}]:[])})};
   }
   if(!opts.system.includes("REVIEW_NEGATIVE_RECHECK:"))calls.push("candidate_review");
   if(!simple)assert.ok(p.tool_evidence?.some(e=>e.evidence_id?.startsWith("TRE_")||repairQuoteCase&&e.parent_evidence_id===scoutQuoteRef),"actual inherited source Tool evidence or exact bounded projection is visible to compound reviewer");
   const scope=p.verification_evidence.filter(e=>["file_change_scope","isolated_candidate_change","deterministic_sandbox_check"].includes(e.payload?.kind));
   assert.equal(p.requirement_input.raw_request,rawRequest);
   assert.equal(scope.filter(e=>e.payload.kind==="deterministic_sandbox_check").length,repairConfirmed||sandboxLoss?2:1);
   if(!simple)assert.ok(p.verification_evidence.some(e=>e.payload?.kind==="planning_deliverable_model_output"&&e.payload.value.capability==="planning"));
   if(reviewFirst&&!calls.includes("repair")&&!(sandboxLoss?.startsWith("review-")&&processRestart==="recover")){const c=scope.find(e=>e.payload.kind==="isolated_candidate_change");return {content:JSON.stringify({verdict:"FAIL",decision:"BLOCKED",claims:[{type:"INFERENCE",statement:"The candidate contains two assignments, violating the requested single assignment.",evidence_refs:scope.map(e=>e.evidence_id),comparison:{condition:"export assignment count",expected:"one assignment",observed:"two assignments",requirement_quote:"Use exactly one export assignment.",source_quote:"module.exports=43; /* redundant */",source_ref:c.evidence_id},...(candidateConflict?{counter_evidence_refs:[c.evidence_id]}:{})}]})};}
   if(sandboxLoss==="review-secondary-ready2-fail"&&processRestart==="recover"&&process.env.C33_SECONDARY_CUT!=="1"){
    assert.ok(scope.some(e=>e.payload.kind==="deterministic_sandbox_check"&&e.payload.status==="FAIL"));
    return {content:JSON.stringify({verdict:"INSUFFICIENT_EVIDENCE",decision:"INSUFFICIENT_EVIDENCE",claims:[{type:"UNKNOWN",statement:"The actual original export assertion failed.",evidence_refs:scope.map(e=>e.evidence_id)}]})};
   }
   if(simple){assert.deepEqual(p.assigned_acceptance_requirements.map(r=>r.acceptance_id),["export","isolated","single"]);return {content:JSON.stringify({verdict:"PASS",decision:"DONE",claims:[{type:"INFERENCE",statement:"ACCEPTANCE export: actual candidate exports 43 and the executed assertion verifies it",evidence_refs:scope.map(e=>e.evidence_id)},{type:"INFERENCE",statement:"ACCEPTANCE isolated: actual Sandbox receipt is isolated and repository unchanged",evidence_refs:scope.map(e=>e.evidence_id)},{type:"INFERENCE",statement:"ACCEPTANCE single: repaired candidate contains exactly one export assignment",evidence_refs:scope.map(e=>e.evidence_id)}]})};}
   return {content:JSON.stringify({verdict:"PASS",decision:"DONE",claims:[{type:"FACT",statement:acceptanceRetry&&p.acceptance_review_feedback_data_only?"ACCEPTANCE export: actual candidate exports 43 and the executed assertion verifies it":"Fixture candidate and actual Sandbox receipt observed",evidence_refs:scope.map(e=>e.evidence_id)}]})};
  }};
 const originalRoleModel=aiCore.callRoleModel;
 aiCore.callRoleModel=async(...args)=>{try{return await originalRoleModel(...args);}catch(error){fixtureErrors.push({role:args[0],message:error.message,stack:error.stack});throw error;}};
 let sandboxVerification={collect:async()=>{assert.ok(explicitDiagnosis);baselineChecks++;const runCheck=(expected,name)=>{const run=require("node:child_process").spawnSync(process.execPath,["-e",`require('node:assert/strict').equal(require('./a.js'),${expected})`],{cwd:repo,encoding:"utf8"});return {kind:"deterministic_sandbox_check",check_type:"UNIT",name,status:run.status===0?"PASS":"FAIL",executed:true,timed_out:false,exit_code:run.status,stdout:run.stdout,stderr:run.stderr,sandbox:{backend:"sidecar+landlock+seccomp"}};};const checks=[runCheck(43,"fixture:required-export"),...(explicitDiagnosis.startsWith("CONFIRMED_")?[runCheck(44,"fixture:alternate-export")]:[])];return {status:checks.some(c=>c.status==="FAIL")?"FINAL_INVALID":"FINAL_VALID",checks};},collectCandidate:async candidate=>{
   candidateChecks.push(candidate.id);assert.equal(fs.existsSync(path.join(repo,"b.js")),false);
   const isolated=fs.mkdtempSync(path.join(root,"candidate-"));if(explicitDiagnosis){const op=candidate.operations[0],original=fs.readFileSync(path.join(repo,op.path),"utf8");assert.equal(op.type,"replace");assert.ok(original.includes(op.old));fs.writeFileSync(path.join(isolated,op.path),original.replace(op.old,op.new));}else fs.writeFileSync(path.join(isolated,"b.js"),candidate.operations[0].content);
   const run=require("node:child_process").spawnSync(process.execPath,["-e",explicitDiagnosis?"require('node:assert/strict').equal(require('./a.js'),43)":"require('node:assert/strict').equal(require('./b.js'),43)"],{cwd:isolated,encoding:"utf8"});
   const extraRun=repairConfirmed?require("node:child_process").spawnSync(process.execPath,["-e","require('node:assert/strict').doesNotMatch(require('node:fs').readFileSync('b.js','utf8'),/42/)"],{cwd:isolated,encoding:"utf8"}):null;
   const receipt=(actual,name)=>({kind:"deterministic_sandbox_check",check_type:"UNIT",name,status:actual.status===0?"PASS":"FAIL",executed:true,timed_out:false,exit_code:actual.status,stdout:actual.stdout,stderr:actual.stderr,patch_candidate_id:candidate.id,patch_candidate_hash:candidate.candidate_hash,sandbox:{backend:"sidecar+landlock+seccomp"},candidate_construction:"MATERIALIZED_VERIFIED"});
   return {status:run.status===0&&(!extraRun||extraRun.status===0)?"FINAL_VALID":"FINAL_INVALID",checks:[receipt(run,"fixture:required-export"),...(extraRun?[receipt(extraRun,"fixture:alternate-candidate-source")]:[])]};
 }};
 const sandboxExecuted=[],sandboxRoot=path.join(root,"sandbox");
 if(["review-ready","review-secondary-ready"].includes(sandboxLoss)&&processRestart==="initial"){
  const commit=authority.commitDurable.bind(authority);
  authority.commitDurable=async args=>{
   const ready=args.immutableRecords?.find(r=>r.record?.refs?.stage?.startsWith("graph_review_retest_")&&r.record.payload.state==="REPAIR_CANDIDATE_READY"&&r.record.payload.ordinal===1);
   const result=await commit(args);
   if(ready){const {contentHash}=require("../../orchestrator/durable-contracts.js"),live=authority.loadDurable(args.runId),refs=live.manifest.workflow_input_refs;
    assert.equal(sandboxExecuted.length,2);assert.ok(!Object.keys(refs).some(k=>k.startsWith("graph_retest_sandbox_")));
    assert.equal(nativeDispatches,2);assert.equal(ready.record.payload.snapshot.graph_refix_history.at(-1).result_status,"RETEST_NOT_STARTED");
    fs.writeFileSync(path.join(root,"restart.json"),JSON.stringify({mode:sandboxLoss,run_id:args.runId,epoch:live.state.execution_epoch,progress_ref:ready.path,progress:ready.record.payload,original_review_ref:refs["graph_task_"+contentHash("candidate_review").slice(0,32)],original_jobs:fs.readdirSync(path.join(sandboxRoot,"jobs")),executed:sandboxExecuted}));
    process.exit(73);
   }return result;
  };
 }
 if(sandboxLoss?.startsWith("review-secondary-ready2")&&processRestart==="recover"&&process.env.C33_SECONDARY_CUT==="1"){
  const commit=authority.commitDurable.bind(authority);
  authority.commitDurable=async args=>{
   const ready=args.immutableRecords?.find(r=>r.record?.refs?.stage?.startsWith("graph_review_retest_")&&r.record.payload.state==="REPAIR_CANDIDATE_READY"&&r.record.payload.ordinal===2);
   const result=await commit(args);
   if(ready){
    const live=authority.loadDurable(args.runId),previous=JSON.parse(fs.readFileSync(path.join(root,"restart.json"),"utf8")),progress=ready.record.payload;
    assert.equal(nativeDispatches,1);assert.equal(sandboxExecuted.length,0);
    assert.deepEqual(fs.readdirSync(path.join(sandboxRoot,"jobs")),previous.original_jobs);
    assert.equal(progress.snapshot.candidateVerification,null);assert.equal(progress.snapshot.graph_refix_history.at(-1).result_status,"RETEST_NOT_STARTED");
    assert.ok(progress.secondary_origin_ref);assert.ok(progress.repair_origin_ref);
    if(sandboxLoss==="review-secondary-ready2-tampered"){
     // Test-only authenticated record with a contradictory candidate hash.
     // The original committed READY bytes remain available; the selected
     // replacement pointer must not authorize a retest under this Run.
     const {makeDurableWorkflowStage}=require("../control/durable-workflow-stage.js"),made=makeDurableWorkflowStage({runId:args.runId,key:ready.record.refs.stage,payload:{...progress,snapshot:{...progress.snapshot,candidate_hash:"0".repeat(64)}}});
     await commit({runId:args.runId,expectedInputRef:{index:made.key,ref:ready.path},manifestPatch:{workflow_input_refs:{[made.key]:made.path}},immutableRecords:[{path:made.path,record:made.record}]});
    }
    fs.writeFileSync(path.join(root,"secondary-ready2.json"),JSON.stringify({run_id:args.runId,epoch:live.state.execution_epoch,progress_ref:ready.path,progress,original_jobs:previous.original_jobs,original_review_ref:previous.original_review_ref}));
    process.exit(73);
   }return result;
  };
 }
 if(sandboxLoss==="review-secondary-cut"&&processRestart==="recover"&&process.env.C33_SECONDARY_CUT==="1"){
  const commit=authority.commitDurable.bind(authority);
  authority.commitDurable=async args=>{const pending=args.immutableRecords?.find(r=>r.record?.refs?.stage?.startsWith("graph_review_retest_")&&r.record?.payload?.state==="REPAIR_PENDING"&&r.record.payload.ordinal===2);const result=await commit(args);if(pending){assert.deepEqual(calls,[]);fs.writeFileSync(path.join(root,"secondary-cut.json"),JSON.stringify({state:pending.record.payload.state,ordinal:pending.record.payload.ordinal,epoch:authority.loadDurable(args.runId).state.execution_epoch}));process.exit(73);}return result;};
 }
 if(sandboxLoss){
  const {createSandboxVerificationLane}=require("../control/sandbox-verification.js"),{runPreparedSandboxJob}=require("../control/sandbox-runtime.js"),{contentHash}=require("../../orchestrator/durable-contracts.js");
  const writeMarker=(jobId,mode)=>{
   const ids=authority.listRunIds();assert.equal(ids.length,1);const run_id=ids[0],live=authority.loadDurable(run_id),refs=live.manifest.workflow_input_refs;
   const jobDir=path.join(sandboxRoot,"jobs",jobId),request=JSON.parse(fs.readFileSync(path.join(jobDir,"request.json")));
   const resultPath=path.join(jobDir,"result.json"),result=fs.existsSync(resultPath)?JSON.parse(fs.readFileSync(resultPath)):null;
   fs.writeFileSync(path.join(root,"restart.json"),JSON.stringify({mode,run_id,epoch:live.state.execution_epoch,job_id:jobId,request_digest:contentHash(request),result_digest:result?contentHash(result):null,candidate_id:request.candidate_snapshot.patch_candidate_ref.id,candidate_hash:request.candidate_snapshot.patch_candidate_ref.candidate_hash,original_jobs:fs.readdirSync(path.join(sandboxRoot,"jobs")),bound_refs:Object.fromEntries(Object.entries(refs).filter(([k])=>(k.startsWith("graph_base_sandbox_")||k.startsWith("graph_retest_sandbox_")))),executed:sandboxExecuted,...(mode.startsWith("review-")?{original_review_ref:refs["graph_task_"+contentHash("candidate_review").slice(0,32)],review_progress_ref:Object.entries(refs).find(([k])=>k.startsWith("graph_review_retest_"))?.[1]}:{})}));
  };
  if(["unbound","missing","repair-unbound","repair-missing","review-unbound","review-missing"].includes(sandboxLoss)&&processRestart==="initial"){
   const commit=authority.commitDurable.bind(authority);
   authority.commitDurable=async args=>{const prepared=args.immutableRecords?.find(r=>r.record?.refs?.stage?.startsWith(/^(repair|review)-/.test(sandboxLoss)?"graph_retest_sandbox_":"graph_base_sandbox_")&&r.record?.payload?.status==="PREPARED");if(prepared){if(sandboxLoss.endsWith("missing"))await commit(args);writeMarker(prepared.record.payload.job_id,sandboxLoss);process.exit(73);}return commit(args);};
  }
  sandboxVerification=createSandboxVerificationLane({jobRoot:sandboxRoot,wait:async({jobId})=>{
   const jobDir=path.join(sandboxRoot,"jobs",jobId);
   const request=JSON.parse(fs.readFileSync(path.join(jobDir,"request.json")));
   const result=runPreparedSandboxJob({jobDir,sandboxCommand:"TEST_ONLY_SYNTHETIC_OS_TRANSPORT",spawnSyncImpl:(_,argv,opts)=>{
    if(argv[0]==="--probe")return {status:0,stdout:"LANDLOCK_ABI=4"};
    const at=argv.indexOf("--");assert.ok(at>=0);assert.equal(argv[at+1],process.execPath);assert.equal(opts.shell,false);
    const run=require("node:child_process").spawnSync(argv[at+1],argv.slice(at+2),{cwd:path.join(jobDir,"repo"),env:opts.env,encoding:"utf8",shell:false,timeout:10000});
    if(!sandboxLoss.startsWith("repair-")&&!sandboxLoss.startsWith("review-secondary"))assert.equal(run.status,0,run.stdout+run.stderr);sandboxExecuted.push({job_id:jobId,action:request.action,code:run.status});return run;
   }});
   if(processRestart==="recover"&&["review-secondary-retained2","review-secondary-missing2"].includes(sandboxLoss)&&process.env.C33_SECONDARY_CUT==="1"&&sandboxExecuted.length===1){
     assert.equal(result.action,"node.check");assert.equal(sandboxExecuted[0].code,0);assert.equal(nativeDispatches,1);
     writeMarker(jobId,sandboxLoss);if(sandboxLoss==="review-secondary-missing2")fs.unlinkSync(path.join(jobDir,"result.json"));fs.writeFileSync(path.join(root,"secondary-retained2.json"),"retained");process.exit(73);
   }
   if(processRestart==="initial"&&sandboxLoss.startsWith("review-secondary")&&sandboxExecuted.length===4){assert.equal(result.action,"package.test");assert.equal(sandboxExecuted.at(-1).code,1);writeMarker(jobId,sandboxLoss);if(sandboxLoss==="review-secondary-missing")fs.unlinkSync(path.join(jobDir,"result.json"));process.exit(73);}
   if(processRestart==="initial"&&(sandboxLoss==="retained"||["repair-retained","review-retained"].includes(sandboxLoss)&&sandboxExecuted.length===3)){assert.equal(result.action,"node.check");writeMarker(jobId,sandboxLoss);process.exit(73);}
   return result;
  }});
 }
 let scoutQuoteRef;const dispatchedAttempts=[];let nativeDispatches=0,nativeReconciles=0,nativeEnvelope=null,nativeBinding=null;const ownerReceipts=new Map();
 const candidateAsset=require("../control/native-mimo-candidate.js").PYDANTIC_ASSET;
 const productionPort=pydanticCandidate&&process.env.PRODUCTION_PY_PARENT_FIXTURE==="1"?require("../control/pydantic-candidate-port.js").createPydanticCandidatePort({repoPolicy:policy,runtimeEvidence:new RuntimeEvidenceStore(runtimeRoot),gate:{origin:new URL(process.env.FACTORY_GATE_URL).origin,model_id:require("../roles.js").PERSONAL_MODEL_IDS.mimo9b,max_output_tokens:512},apiKey:process.env.FACTORY_GATE_KEY,python:process.env.FIXTURE_PYTHON,workerEnv:{PYTHONPATH:process.env.PYTHONPATH},requestLimit:10,inferenceSupport:{schema:"gace.ai-core.inference-support/v1",purpose:"patch_engineer",budget_mode:"auto",answer_reserve_tokens:128}}):null;
 const nativeMiMoCandidatePort=nativeCandidate?{route_binding:productionPort?.route_binding??"c".repeat(64),...(pydanticCandidate?{public_asset:candidateAsset}:{}),dispatch:async({binding,repo:target,task,packet,accountDispatch,loadEnvelope,settleEnvelope})=>{
   nativeDispatches++;dispatchedAttempts.push(binding.attempt);const repair=Boolean(pydanticCandidate&&binding.attempt>1);if(!repair)nativeBinding=binding;assert.equal(target,repo);
   if(process.env.C_FACTORY_QUOTE==="1"&&!repair||repairQuoteCase){
     assert.ok(scoutQuoteRef);assert.ok(packet.payload.evidence_refs.includes(scoutQuoteRef));const p=JSON.parse(task.slice(task.indexOf("\n{")+1));
     console.log("TRANSITIVE_QUOTE_AT_NATIVE_BOUNDARY",JSON.stringify({ref:scoutQuoteRef,available:packet.payload.evidence_refs.includes(scoutQuoteRef),present:p.scout_source_quotes_data_only??null,rawQuoteClaim:task.includes(JSON.stringify("source_quote")),rawRef:task.includes(scoutQuoteRef),rawQuote:task.includes(exactScoutQuote),repair}));assert.ok(p.scout_source_quotes_data_only?.some(q=>q.evidence_id===scoutQuoteRef&&q.path==="a.js"&&q.source_quote===exactScoutQuote),"Exact transitive Scout quote missing in native candidate prompt");
   }calls.push(repair?"repair":"candidate");
   if(productionPort){const artifact=await productionPort.dispatch({binding,repo:target,task,packet,accountDispatch,loadEnvelope,settleEnvelope});if(repair&&lostRepairReply||!repair&&lostNativeReply){new RuntimeEvidenceStore(runtimeRoot,{retentionMs:0}).rotate(Date.now()+1000);throw Error("fixture production owner lost reply");}return artifact;}
   const dir=path.join(root,repair?"native-fixture-repair-"+(primarySecond?nativeDispatches:binding.attempt):"native-fixture"),exec=require("node:child_process").execFileSync,sha=x=>require("node:crypto").createHash("sha256").update(x).digest("hex");
   exec("git",["clone","--quiet","--local",repo,dir],{stdio:"pipe"});
   let sdkCalls=1,sdkSteps=1;
   if(pydanticCandidate&&process.env.PYDANTIC_PARENT_FIXTURE_RUNNER){
     const taskFile=path.join(root,repair?"repair-task.txt":"task.txt");fs.writeFileSync(taskFile,task);
     const child=require("node:child_process").spawn("python",[process.env.PYDANTIC_PARENT_FIXTURE_RUNNER,dir,taskFile],{stdio:["pipe","pipe","inherit"],env:process.env});
     const done=new Promise((resolve,reject)=>{child.on("error",reject);child.on("exit",code=>code===0?resolve():reject(Error("SDK_EXIT_"+code)));});
     let final=null;
     try{
       for await(const line of require("node:readline").createInterface({input:child.stdout})){
         const event=JSON.parse(line);
         if(event.kind==="account"){
           const decision=await accountDispatch(event.event_id,event.event);
           assert.equal(decision.authorized,true);
           child.stdin.write(JSON.stringify(decision)+"\n");
         }else if(event.kind==="complete"){assert.ok(!final);final=event;child.stdin.end();}
         else throw Error("UNEXPECTED_SDK_EVENT");
       }
       await done;assert.ok(final&&final.restored&&final.model_calls>=1);sdkCalls=final.model_calls;sdkSteps=final.events;
       assert.equal(fs.existsSync(path.join(dir,"protected.txt")),false);
       assert.equal(fs.readFileSync(path.join(dir,"b.js"),"utf8"),"module.exports="+(redFirst&&!repair?"42":"43")+";\n"+(reviewFirst&&!repair?"module.exports=43; /* redundant */\n":""));
     }finally{if(child.exitCode===null)child.kill();}
   }else{
     assert.equal((await accountDispatch("native-request-1",{kind:"MODEL_REQUEST"})).authorized,true);
     assert.equal((await accountDispatch("native-request-1",{kind:"MODEL_REQUEST"})).authorized,false);
     assert.equal((await accountDispatch("native-tool-1",{kind:"TOOL_REQUEST"})).authorized,true);
     assert.equal((await accountDispatch("native-usage-1",{kind:"MODEL_USAGE",total_tokens:13})).authorized,true);
     fs.writeFileSync(path.join(dir,"b.js"),"module.exports="+(redFirst&&!repair||sandboxLoss?.startsWith("review-secondary")&&binding.attempt===2?"42":sandboxLoss==="review-secondary-ready2-fail"&&binding.attempt===3?"44":primarySecond&&nativeDispatches===2?"44":"43")+";\n"+(reviewFirst&&!repair?"module.exports=43; /* redundant */\n":""));
   }
   exec("git",["-C",dir,"add","--intent-to-add","."],{stdio:"pipe"});
   const patch=exec("git",["-C",dir,"diff","--binary",binding.source_revision],{stdio:"pipe"});
   const receipt=Buffer.from(JSON.stringify({schema:pydanticCandidate?"ai-core.pydantic-coder-candidate-receipt/v1":"ai-core.mimo-harness-receipt/v1",public_asset:pydanticCandidate?candidateAsset:{name:"mimoagent",revision:"c3df8469f250b15e7906487a6d52be4c1827a509"},source_revision:binding.source_revision,model:binding.model,task,status:"Idle",steps:sdkSteps,model_calls:sdkCalls,execution_identity:{model:binding.model,source_revision:binding.source_revision},candidate:{revision:binding.source_revision,bytes:patch.length,patch_sha256:sha(patch)},messages:[{content:"fixture private raw native transcript"}]}));
   nativeEnvelope={binding_digest:binding.binding_digest,receipt_sha256:sha(receipt),patch_sha256:sha(patch),receipt_bytes:receipt,patch_bytes:patch};
   if(unknownNativeReply||repair&&unknownRepairReply){nativeEnvelope=null;throw Error("fixture unknown native completion");}
   if(pydanticCandidate){await settleEnvelope(nativeEnvelope);assert.deepEqual(loadEnvelope(),nativeEnvelope);new RuntimeEvidenceStore(runtimeRoot,{retentionMs:0}).rotate(Date.now()+1000);}
   else ownerReceipts.set(binding.binding_digest,nativeEnvelope);
   if(repair&&lostRepairReply)throw Error("fixture repair disconnect after receipt persisted");
   if(lostNativeReply)throw Error("fixture disconnect after receipt persisted");
   return nativeEnvelope;
 },reconcile:async({binding,loadEnvelope})=>{nativeReconciles++;return productionPort?productionPort.reconcile({binding,loadEnvelope}):pydanticCandidate?loadEnvelope():ownerReceipts.get(binding.binding_digest)??null;}}:null;
 const w=createWorkflow({aiCore,authority,repoPolicy:policy,patchService,sandboxVerification,evidenceSearch,nativeMiMoCandidatePort,runtimeEvidence:new RuntimeEvidenceStore(runtimeRoot)});
 const node=(task_id,kind,role,paths=[],depends_on=[])=>({task_id,kind,role,paths,depends_on,deliverable:task_id==="source"?"Inspect a.js":task_id==="external"?"Research Node CommonJS export contract":task_id,verification:"Preserve original export and exact test evidence",acceptance_ids:["export"]});
 const graph=[node("source","research","code_scout",["a.js"]),node("external","research","researcher"),node("design","design","researcher",[],["source","external"]),node("design_review","review","local_reviewer",[],["design"]),node("planning","planning","researcher",[],["design_review"]),node("planning_review","review","local_reviewer",[],["planning"]),node("candidate","candidate","patch_engineer",["b.js"],["planning_review"]),node("verify_a","verification","tool",[],["candidate"]),node("verify_b","verification","tool",[],["candidate"]),node("candidate_review","review","local_reviewer",[],["verify_a","verify_b"])];
 if(lostGraphResult==="verification"){graph.splice(graph.findIndex(t=>t.task_id==="verify_b"),1);graph.find(t=>t.task_id==="candidate_review").depends_on=["verify_a"];}
 if(explicitDiagnosis){graph.splice(2,0,node("initial_diagnosis","diagnosis","diagnoser",["a.js"],["source","external"]),node("initial_review","review","local_reviewer",[],["initial_diagnosis"]));graph.find(t=>t.task_id==="design").depends_on=["initial_review"];graph.find(t=>t.task_id==="candidate").paths=["a.js"];}
 const plan={disposition:"PLAN",expected_decision:"Reviewed compound development",action_plan:graph.map(t=>t.deliverable),model_selection:{roles:["code_scout","researcher","patch_engineer","local_reviewer",...(explicitDiagnosis?["diagnoser"]:[])],policy:"candidate only",work_graph:graph,...(acceptanceRetry?{acceptance_catalog:[{acceptance_id:"export",requirement:viaApi?"without applying":"b.js exporting 43",verification:"Read actual candidate, check requested delivery boundary and run export assertion"}],...(viaApi?{delivery_intent:{mode:"CANDIDATE_ONLY",acceptance_id:"export"}}:{})}:{})},tool_selection:"existing source, evidence and Sandbox",correction:"candidate only",verification:"actual checks and independent reviews",completion_criteria:rawRequest,evidence_refs:[],unknowns:[]};
 const input={repo,rawRequest,executionProfile:"PERSONAL_DEVELOPMENT"},opts={chatOrigin:{chat_id:randomUUID(),turn_id:randomUUID()},commandMode:"QWEN_ONLY",commandPlan:{case_id:"chat_dev_0123456789abcdef",planning_deadline_at:null,candidate:plan,graph_execution:"DEVELOPMENT_V1"}};
 let accepted,apiLookup=null,apiStart=null,retentionClient=null,retentionPayload=null;
 if(processRestart==="recover"){
   const previous=JSON.parse(fs.readFileSync(path.join(root,"restart.json"),"utf8"));
   new RuntimeEvidenceStore(runtimeRoot,{retentionMs:0}).rotate(Date.now()+1000);
   const result=await w.recoverStartup({awaitCompletion:true});
   assert.deepEqual(result.claimed,[previous.run_id]);if(sandboxLoss==="review-secondary-ready2-tampered"){assert.equal(result.completed[0]?.status,"rejected");assert.equal(result.completed[0]?.error,"GRAPH_VERIFICATION_PROGRESS_MISMATCH");}else assert.equal(result.completed[0]?.status,"fulfilled",JSON.stringify(result));
   const st=w.status(previous.run_id),observed=st.development_graph,live=authority.loadDurable(previous.run_id);
   if(sandboxLoss?.startsWith("review-secondary-ready2")&&process.env.C33_SECONDARY_CUT!=="1"){
    const marker=JSON.parse(fs.readFileSync(path.join(root,"secondary-ready2.json"),"utf8")),{contentHash}=require("../../orchestrator/durable-contracts.js");
    console.log("E07_SECONDARY_READY2_RESTART",JSON.stringify({status:st.durable.job_status,pending:observed?.pending_reconciliation,after:sandboxExecuted,calls,nativeDispatches,nativeReconciles}));
    assert.equal(live.state.execution_epoch,marker.epoch+1);assert.equal(authority.listRunIds().length,1);assert.equal(marker.run_id,previous.run_id);assert.equal(fs.existsSync(path.join(repo,"b.js")),false);
    assert.deepEqual(authority.readDurableRecord(marker.progress_ref).payload,marker.progress);
    assert.equal(live.manifest.workflow_input_refs["graph_task_"+contentHash("candidate_review").slice(0,32)],marker.original_review_ref);
    if(sandboxLoss==="review-secondary-ready2-tampered"){
     assert.notEqual(st.durable.job_status,"DONE");assert.notEqual(observed?.mission_complete,true);
     assert.equal(nativeReconciles,0);assert.equal(nativeDispatches,0);assert.deepEqual(calls,[]);assert.deepEqual(sandboxExecuted,[]);assert.deepEqual(fs.readdirSync(path.join(sandboxRoot,"jobs")),marker.original_jobs);return;
    }
    const failing=sandboxLoss==="review-secondary-ready2-fail";
    assert.equal(st.durable.job_status,failing?"BLOCKED":"DONE");assert.equal(observed.pending_reconciliation,false);assert.equal(nativeReconciles,0);assert.equal(nativeDispatches,0);
    assert.deepEqual(calls,failing?["candidate_review","candidate_review"]:["candidate_review"]);
    assert.deepEqual(sandboxExecuted.map(r=>[r.action,r.code]),[["node.check",0],["package.test",failing?1:0]]);assert.ok(sandboxExecuted.every(r=>!marker.original_jobs.includes(r.job_id)));
    const verified=observed.graph_results.find(r=>r.task_id==="verify_a").result;
    assert.equal(verified.candidate_id,marker.progress.snapshot.candidate_id);assert.equal(verified.candidate_hash,marker.progress.snapshot.candidate_hash);
    assert.deepEqual(verified.refix_history.map(h=>h.result_status),["FINAL_INVALID",failing?"FINAL_INVALID":"FINAL_VALID"]);assert.equal(verified.refix_history[0].candidate_id,previous.candidate_id);
    assert.equal(verified.verification.status,failing?"FINAL_INVALID":"FINAL_VALID");assert.equal(observed.patch_applied,false);assert.equal(observed.mission_complete,false);return;
   }
   if(["review-ready","review-secondary-ready"].includes(sandboxLoss)){
    const {contentHash}=require("../../orchestrator/durable-contracts.js");
    console.log("E07_REVIEW_READY_RESTART",JSON.stringify({status:st.durable.job_status,pending:observed?.pending_reconciliation,after:sandboxExecuted,calls,nativeDispatches,nativeReconciles}));
    assert.equal(live.state.execution_epoch,previous.epoch+1);assert.equal(authority.listRunIds().length,1);assert.equal(fs.existsSync(path.join(repo,"b.js")),false);
    assert.deepEqual(authority.readDurableRecord(previous.progress_ref).payload,previous.progress);
    assert.equal(live.manifest.workflow_input_refs["graph_task_"+contentHash("candidate_review").slice(0,32)],previous.original_review_ref);
    assert.equal(st.durable.job_status,"DONE");assert.equal(observed.pending_reconciliation,false);assert.equal(nativeReconciles,0);
    const secondary=sandboxLoss==="review-secondary-ready";
    assert.equal(nativeDispatches,secondary?1:0);assert.deepEqual(calls,secondary?["diagnosis","diagnosis_review","diagnosis_review","repair","candidate_review"]:["candidate_review"]);
    assert.deepEqual(sandboxExecuted.map(r=>[r.action,r.code]),secondary?[["node.check",0],["package.test",1],["node.check",0],["package.test",0]]:[["node.check",0],["package.test",0]]);
    assert.ok(sandboxExecuted.every(r=>!previous.original_jobs.includes(r.job_id)));
    const verified=observed.graph_results.find(r=>r.task_id==="verify_a").result;
    if(secondary){assert.notEqual(verified.candidate_id,previous.progress.snapshot.candidate_id);assert.deepEqual(verified.refix_history.map(h=>h.result_status),["FINAL_INVALID","FINAL_VALID"]);assert.equal(verified.refix_history[0].candidate_id,previous.progress.snapshot.candidate_id);}
    else{assert.equal(verified.candidate_id,previous.progress.snapshot.candidate_id);assert.equal(verified.candidate_hash,previous.progress.snapshot.candidate_hash);}
    assert.equal(verified.verification.status,"FINAL_VALID");assert.equal(observed.patch_applied,false);assert.equal(observed.mission_complete,false);return;
   }
   if(sandboxLoss){
    const {contentHash}=require("../../orchestrator/durable-contracts.js"),dir=path.join(sandboxRoot,"jobs",previous.job_id);
    assert.equal(live.state.execution_epoch,previous.epoch+(sandboxLoss==="review-secondary-cut"?2:1));assert.equal(authority.listRunIds().length,1);assert.equal(fs.existsSync(path.join(repo,"b.js")),false);
    assert.equal(contentHash(JSON.parse(fs.readFileSync(path.join(dir,"request.json")))),previous.request_digest);
    assert.deepEqual(Object.fromEntries(Object.keys(previous.bound_refs).map(k=>[k,live.manifest.workflow_input_refs[k]])),previous.bound_refs);
    if(sandboxLoss.startsWith("review-")){assert.equal(live.manifest.workflow_input_refs["graph_task_"+contentHash("candidate_review").slice(0,32)],previous.original_review_ref);const originalReview=authority.readDurableRecord(previous.original_review_ref).payload;assert.equal(originalReview.observation.result.verdict,"FAIL");assert.ok(previous.review_progress_ref);if(!["review-secondary-retained2","review-secondary-missing2"].includes(sandboxLoss))assert.equal(authority.readDurableRecord(previous.review_progress_ref).payload.state,"REPAIR_RETEST_PENDING");}
    console.log("C33_RESTART",JSON.stringify({mode:sandboxLoss,job:st.durable.job_status,pending:observed?.pending_reconciliation,prior:previous.executed,after:sandboxExecuted,calls,fixtureErrors}));
    if(["review-secondary-retained2","review-secondary-missing2"].includes(sandboxLoss)){
      const progress=authority.readDurableRecord(previous.review_progress_ref).payload;
      assert.equal(progress.state,"REPAIR_RETEST_PENDING");assert.equal(progress.ordinal,2);assert.equal(progress.snapshot.candidate_id,previous.candidate_id);assert.equal(progress.snapshot.candidate_hash,previous.candidate_hash);
      assert.ok(progress.secondary_origin_ref);const first=authority.readDurableRecord(progress.secondary_origin_ref).payload;
      assert.equal(first.ordinal,1);assert.equal(first.state,"REPAIR_READY");assert.equal(first.snapshot.candidateVerification.status,"FINAL_INVALID");
      if(sandboxLoss==="review-secondary-missing2"){
        assert.equal(st.durable.job_status,"BLOCKED");assert.equal(observed.pending_reconciliation,true);assert.equal(nativeDispatches,0);assert.equal(nativeReconciles,0);
        assert.deepEqual(sandboxExecuted,[]);assert.deepEqual(calls,[]);assert.deepEqual(fs.readdirSync(path.join(sandboxRoot,"jobs")),previous.original_jobs);return;
      }
      assert.equal(st.durable.job_status,"DONE");assert.equal(observed.pending_reconciliation,false);
      assert.equal(nativeDispatches,0);assert.equal(nativeReconciles,0);assert.deepEqual(calls,["candidate_review"]);
      assert.equal(contentHash(JSON.parse(fs.readFileSync(path.join(dir,"result.json")))),previous.result_digest);
      assert.deepEqual(sandboxExecuted.map(c=>[c.action,c.code]),[["package.test",0]]);assert.notEqual(sandboxExecuted[0].job_id,previous.job_id);
      const verified=observed.graph_results.find(r=>r.task_id==="verify_a").result;
      assert.equal(verified.candidate_id,previous.candidate_id);assert.equal(verified.candidate_hash,previous.candidate_hash);assert.equal(verified.verification.status,"FINAL_VALID");
      assert.deepEqual(verified.refix_history.map(h=>h.result_status),["FINAL_INVALID","FINAL_VALID"]);
      assert.deepEqual(verified.verification.checks.map(c=>c.sandbox.job_id),[previous.job_id,sandboxExecuted[0].job_id]);assert.equal(observed.patch_applied,false);assert.equal(observed.mission_complete,false);
      return;
    }
    if(["unbound","missing","repair-unbound","repair-missing","review-unbound","review-missing","review-secondary-cut","review-secondary-missing"].includes(sandboxLoss)){
     assert.equal(st.durable.job_status,"BLOCKED");assert.equal(observed.pending_reconciliation,true);assert.deepEqual(sandboxExecuted,[]);assert.deepEqual(calls,[]);assert.deepEqual(fs.readdirSync(path.join(sandboxRoot,"jobs")),previous.original_jobs);return;
    }
    assert.equal(st.durable.job_status,"DONE",JSON.stringify(st.durable));assert.equal(observed.pending_reconciliation,false);
    if(sandboxLoss==="review-secondary"){
      assert.equal(previous.executed.length,4);assert.deepEqual(previous.executed.map(x=>x.code),[0,0,0,1]);
      assert.deepEqual(sandboxExecuted.map(x=>[x.action,x.code]),[["node.check",0],["package.test",0]]);
      assert.equal(nativeDispatches,1);assert.equal(nativeReconciles,0);assert.deepEqual(calls,["diagnosis","diagnosis_review","diagnosis_review","repair","candidate_review"]);
      const verified=observed.graph_results.find(r=>r.task_id==="verify_a").result;assert.notEqual(verified.candidate_id,previous.candidate_id);assert.equal(verified.verification.status,"FINAL_VALID");assert.equal(verified.refix_history.length,2);assert.equal(verified.refix_history[0].candidate_id,previous.candidate_id);assert.equal(verified.refix_history[0].result_status,"FINAL_INVALID");assert.equal(verified.refix_history[1].previous_candidate_id,previous.candidate_id);assert.equal(verified.refix_history[1].result_status,"FINAL_VALID");assert.deepEqual(verified.verification.checks.map(c=>c.sandbox.job_id),sandboxExecuted.map(c=>c.job_id));assert.equal(observed.patch_applied,false);assert.equal(observed.mission_complete,false);return;
    }
    assert.equal(contentHash(JSON.parse(fs.readFileSync(path.join(dir,"result.json")))),previous.result_digest);
    assert.equal(previous.executed.length,["repair-retained","review-retained"].includes(sandboxLoss)?3:1);assert.equal(sandboxExecuted.length,1);assert.equal(sandboxExecuted[0].action,"package.test");assert.notEqual(sandboxExecuted[0].job_id,previous.job_id);
    assert.deepEqual(calls,["candidate_review"]);assert.equal(reads,0);assert.equal(searches,0);assert.equal(nativeDispatches,0);
    const verified=observed.graph_results.find(r=>r.task_id==="verify_a").result;assert.equal(verified.candidate_id,previous.candidate_id);assert.equal(verified.candidate_hash,previous.candidate_hash);assert.equal(verified.verification.status,"FINAL_VALID");assert.deepEqual(verified.verification.checks.map(c=>c.sandbox.job_id),[previous.job_id,sandboxExecuted[0].job_id]);
    if(sandboxLoss==="review-retained"){assert.equal(observed.review_correction_history.length,1);assert.equal(observed.review_correction_history[0].rejections[0].review.verdict,"FAIL");assert.equal(observed.review_correction_history[0].corrected_candidate_id,previous.candidate_id);assert.equal(observed.review_correction_history[0].reviews[0].verdict,"PASS");}
    assert.equal(observed.patch_applied,false);assert.equal(observed.mission_complete,false);return;
   }
   assert.equal(st.durable.job_status,"DONE",JSON.stringify(st));assert.equal(live.state.execution_epoch,previous.epoch+1);
   assert.equal(nativeDispatches,0);assert.equal(nativeReconciles,0);assert.deepEqual(candidateChecks,[previous.candidate]);
   assert.deepEqual(calls,["candidate_review"]);assert.equal(reads,0);assert.equal(searches,0);assert.equal(fs.existsSync(path.join(repo,"b.js")),false);
   const verified=observed.graph_results.find(r=>r.task_id==="verify_a").result;assert.equal(verified.initial_candidate_id,previous.original);assert.equal(verified.candidate_id,previous.candidate);assert.equal(verified.verification.status,"FINAL_VALID");
   assert.equal(observed.patch_applied,false);return;
 }
 if(viaApi){
  const {createPersonalDevelopmentApi}=require("../personal-development-api.js"),{createServer}=require("../http.js"),{once}=require("node:events");
  const api=createPersonalDevelopmentApi({aiCore,workflow:w,repoPolicy:policy,authority});
  const server=createServer({workflow:w,personalDevelopmentApi:api});server.listen(0,"127.0.0.1");await once(server,"listening");t.after(()=>new Promise(resolve=>server.close(resolve)));
  const payload={request_id:opts.chatOrigin.chat_id,repo,request:rawRequest,...(simple?{role:"patch_engineer"}:{})},url="http://127.0.0.1:"+server.address().port;
  if(candidateRetention){
   const {Client}=await import("@modelcontextprotocol/client"),{StdioClientTransport}=await import("@modelcontextprotocol/client/stdio");
   retentionClient=new Client({name:"candidate-retention",version:"1.0.0"});await retentionClient.connect(new StdioClientTransport({command:process.execPath,args:["bin/debugai-mcp.mjs"],cwd:process.cwd(),env:{DEBUGAI_URL:url,DEBUGAI_STATE_FILE:path.join(root,"cli-retention.json"),DEBUGAI_SERVER_WORKSPACE_ROOT:root}}));
   retentionPayload=payload;t.after(()=>retentionClient.close());
  }
  const post=async(route,body=payload)=>{const response=await fetch(url+"/v1/develop/"+route,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});return {http:response.status,receipt:await response.json()};};
  apiLookup=async()=>{const out=await post("lookup");assert.equal(out.http,200);return out.receipt;};
  apiStart=async()=>{const out=await post("start");assert.equal(out.http,202);return out.receipt;};
  const first=await apiStart();assert.equal(first.state,"PLANNING");await apiStart();
  for(let i=0;i<600;i++){accepted=await apiLookup();if(accepted.run_id||accepted.state==="PLANNING_FAILED_OR_UNCERTAIN")break;await new Promise(r=>setTimeout(r,10));}
  assert.ok(accepted?.run_id,JSON.stringify(accepted));
  const conflict=await post("start",{...payload,request:simple?JSON.stringify({task:directTask+" changed",paths:["b.js"]}):rawRequest+" changed"});assert.equal(conflict.http,409);
 }else accepted=await w.startAnalysis(input,opts);
 for(let i=0;i<600;i++){const st=w.status(accepted.run_id);if(["DONE","BLOCKED","FAILED"].includes(st.durable.job_status)&&!st.durable.active_in_process)break;await new Promise(r=>setTimeout(r,10));}
 let st=w.status(accepted.run_id),result=st.development_graph;
 if(candidateAdvisoryLoss){
  assert.deepEqual(nativeErrors,[]);assert.equal(nativePosts,1);assert.equal(advisoryLost,candidateAdvisoryLoss==="none"?0:1);if(advisoryRef)assert.deepEqual(authority.readDurableRecord(advisoryRef),advisoryResult);
  if(["unknown-result","legacy","downstream-unknown"].includes(candidateAdvisoryLoss)){
   assert.equal(st.durable.job_status,"BLOCKED");assert.equal(result.pending_reconciliation,true);assert.equal(candidateChecks.length,1);assert.deepEqual(calls,["candidate","candidate_review","candidate_arbitrate",...(candidateAdvisoryLoss==="downstream-unknown"?["diagnosis"]:[])]);assert.equal(legacyStrip,candidateAdvisoryLoss==="legacy"?1:0);assert.equal(normalLost,candidateAdvisoryLoss==="downstream-unknown"?1:0);assert.equal(Boolean(normalIntentRef),candidateAdvisoryLoss==="downstream-unknown");
   const before=calls.length;assert.equal((await apiStart()).run_id,accepted.run_id);await w.recoverStartup({awaitCompletion:true});assert.equal(calls.length,before);assert.equal(nativePosts,1);assert.equal(fs.existsSync(path.join(repo,"b.js")),false);
   console.log("C36_CANDIDATE_ADVICE_PENDING",JSON.stringify({mode:candidateAdvisoryLoss,nativePosts,calls,checks:candidateChecks.length}));return;
  }
  assert.ok(normalIntentRef);assert.equal(authority.readDurableRecord(normalIntentRef).payload.status,"DISPATCHED");
  console.log("C36_CANDIDATE_ADVICE_RETURN",JSON.stringify({mode:candidateAdvisoryLoss,nativePosts,calls,checks:candidateChecks.length,pending:result?.pending_reconciliation,job:st.durable.job_status}));
 }
 if(researchRed==="external-field-recovery"){
  assert.equal(st.durable.job_status,"BLOCKED");assert.equal(result.pending_reconciliation,false);
  const directive={directive_id:"design_after_block",task_id:"design",expected_generation:st.durable.generation,instruction:"Use the authoritative Node export contract as the design basis."};
  const receipt=await w.resumeAnalysis({runId:accepted.run_id,field_directive:directive},{fieldDirectiveSource:"PERSONAL_LOOPBACK"});assert.equal(receipt.state,"ACCEPTED_PENDING");
  const bound=w.status(accepted.run_id);const resumed=await w.resumeAnalysis({runId:accepted.run_id,recovery:{expected_generation:bound.durable.generation,expected_step:bound.durable.workflow_cursor.step_id,failure_code:"DEVELOPMENT_GRAPH_INCOMPLETE"}});assert.equal(resumed.run_id,accepted.run_id);
  for(let i=0;i<600;i++){st=w.status(accepted.run_id);if(["DONE","BLOCKED","FAILED"].includes(st.durable.job_status)&&!st.durable.active_in_process)break;await new Promise(r=>setTimeout(r,10));}
  result=st.development_graph;assert.equal(st.durable.field_directives[0].directive_hash,receipt.directive_hash);assert.equal(st.durable.field_directives[0].state,"RESULT");
 }
 if(["BAD","WRONG_ARTIFACT"].includes(repairConfirmed)){assert.equal(candidateChecks.length,1,JSON.stringify({calls,state:st.durable.job_status,fixtureErrors}));assert.ok(!calls.includes("repair"));assert.equal(st.durable.job_status,"BLOCKED",JSON.stringify({status:st.durable.job_status,calls,fixtureErrors}));const verified=result.graph_results.find(r=>r.task_id==="verify_a").result;assert.equal(verified.verification.status,"FINAL_INVALID");assert.equal(verified.diagnosis_outcome.accepted,false);assert.equal(verified.candidate_id,verified.initial_candidate_id);assert.equal(verified.verification.checks.filter(c=>c.status==="FAIL").length,2);assert.equal(fs.existsSync(path.join(repo,"b.js")),false);assert.equal((await w.startAnalysis(input,opts)).run_id,accepted.run_id);assert.equal(candidateChecks.length,1);return;}
 if(["CONFIRMED_BAD","CONFIRMED_WRONG_ARTIFACT"].includes(explicitDiagnosis)){assert.equal(st.durable.job_status,"BLOCKED",JSON.stringify({status:st.durable.job_status,calls,fixtureErrors}));assert.equal(baselineChecks,1);assert.equal(candidateChecks.length,0);assert.equal(result.graph_results.find(t=>t.task_id==="initial_review").diagnosis_review_complete,false);assert.ok(calls.includes("diagnosis_review"));assert.ok(!calls.includes("candidate"));assert.equal(fs.readFileSync(path.join(repo,"a.js"),"utf8"),"module.exports=42;\n");return;}
 if(explicitDiagnosis==="PASS"){assert.equal(st.durable.job_status,"BLOCKED",JSON.stringify({st,calls,fixtureErrors}));assert.equal(baselineChecks,1);assert.equal(candidateChecks.length,0);assert.ok(!calls.includes("initial_diagnosis"));return;}
 if(researchRed==="external-stalled"){assert.equal(st.durable.job_status,"BLOCKED");assert.equal(result.state,"DEVELOPMENT_GRAPH_INCOMPLETE");assert.equal(result.pending_reconciliation,false);assert.deepEqual(calls.slice(0,2).sort(),["external","source"]);assert.deepEqual(calls.slice(2),["external","external_revision","external_revision"]);assert.equal(searches,1);assert.equal(candidateChecks.length,0);assert.equal(result.graph_results.find(r=>r.task_id==="candidate").status,"DEPENDENCY_PENDING");assert.equal(result.research_correction_history.length,1);return;}
 if(unknownRepairReply){
  assert.equal(st.durable.job_status,"BLOCKED",JSON.stringify({st,calls}));assert.equal(st.development_graph.pending_reconciliation,true);assert.equal(nativeDispatches,2);assert.equal(nativeReconciles,1);assert.equal(candidateChecks.length,1);assert.equal(fs.existsSync(path.join(repo,"b.js")),false);assert.equal(fs.readFileSync(path.join(root,"native-fixture-repair-2","b.js"),"utf8"),"module.exports=43;\n");assert.equal((await w.startAnalysis(input,opts)).run_id,accepted.run_id);assert.equal(nativeDispatches,2);return;
 }
 if(unknownNativeReply){
  assert.equal(st.durable.job_status,"BLOCKED",JSON.stringify({st,calls}));
  assert.equal(st.development_graph.pending_reconciliation,true);
  assert.equal(nativeDispatches,1);assert.equal(nativeReconciles,3);assert.equal(candidateChecks.length,0);
  assert.equal(fs.readFileSync(path.join(root,"native-fixture","b.js"),"utf8"),"module.exports=43;\n");
  assert.equal(fs.existsSync(path.join(repo,"b.js")),false);
  assert.equal((await w.startAnalysis(input,opts)).run_id,accepted.run_id);
  assert.equal(nativeDispatches,1);
  return;
 }
 if(lostVerifyProgress){
  assert.equal(progressLoss,1);
  const refs=authority.loadDurable(accepted.run_id).manifest.workflow_input_refs,progressRefs=Object.entries(refs).filter(([k])=>k.startsWith("graph_verify_progress_"));
  if(lostVerifyProgress==="unknown_base")assert.equal(progressRefs.length,0);
  else{
   assert.equal(progressRefs.length,1);
   const p=authority.readDurableRecord(progressRefs[0][1]).payload;
   assert.equal(p.state,lostVerifyProgress==="unknown_repair"?"REPAIR_PENDING":lostVerifyProgress==="unknown_retest"?"REPAIR_RETEST_PENDING":"REPAIR_READY");
   if(lostVerifyProgress==="unknown_retest"){assert.equal(p.snapshot.candidateVerification,null);assert.equal(p.snapshot.graph_refix_history.at(-1).result_status,"RETEST_NOT_STARTED");assert.equal(p.snapshot.graph_refix_history.at(-1).previous_candidate_id,candidateChecks[0]);assert.equal(nativeDispatches,2);assert.equal(nativeReconciles,0);}
   else{
   assert.equal(p.snapshot.candidateVerification.patch_candidate_id,p.snapshot.candidate_id);
   assert.equal(p.snapshot.candidateVerification.patch_candidate_hash,p.snapshot.candidate_hash);
   assert.equal(p.initial_candidate_id,candidateChecks[0]);
   assert.equal(p.snapshot.candidate_id,candidateChecks.at(-1));
   assert.equal(p.snapshot.candidateVerification.status,lostVerifyProgress==="unknown_repair"?"FINAL_INVALID":"FINAL_VALID");
   }
  }
  if(["unknown_base","unknown_repair","unknown_retest"].includes(lostVerifyProgress)){
   assert.ok(st.development_graph?.pending_reconciliation===true,JSON.stringify({st,calls}));
   assert.equal(candidateChecks.length,1);assert.equal(calls.includes("repair"),lostVerifyProgress==="unknown_retest");return;
  }
 }

 if(lostCommandReceipt)assert.equal(injectedLoss,1);
 if(lostGraphResult)assert.equal(lostGraph,1);
 if(lostGraphResult==="verification")assert.ok(Object.keys(authority.loadDurable(accepted.run_id).manifest.workflow_input_refs).some(k=>k.startsWith("graph_verified_")));
 if(lostCandidateReceipt==="before_persist"){
  const refs=authority.loadDurable(accepted.run_id).manifest.workflow_input_refs;
  const prepared=Object.entries(refs).filter(([k])=>k.startsWith("graph_prepared_"));
  const envelopes=Object.entries(refs).filter(([k])=>k.startsWith("native_coder_envelope_"));
  assert.equal(prepared.length,1);assert.equal(prepared[0][1],priorPreparedRef);assert.deepEqual(authority.readDurableRecord(priorPreparedRef),priorPrepared);
  if(!pydanticCandidate){
   assert.equal(envelopes.length,0);assert.equal(st.durable.job_status,"BLOCKED");assert.equal(result.pending_reconciliation,true);assert.equal(nativeDispatches,1);assert.equal(nativeReconciles,0);assert.equal(lostCandidate,1);assert.equal(candidateChecks.length,0);assert.equal(fs.existsSync(path.join(repo,"b.js")),false);return;
  }
  assert.equal(envelopes.length,1);
  console.log("known Pydantic envelope before local candidate persist", JSON.stringify({job:st.durable.job_status,pending:result?.pending_reconciliation,dispatches:nativeDispatches,reconciles:nativeReconciles,persistAttempts:lostCandidate,checks:candidateChecks.length}));
  assert.equal(st.durable.job_status,"DONE",JSON.stringify({last:st.durable.last_execution_error,cursor:st.durable.workflow_cursor?.step_id,rows:result?.graph_results?.map(r=>({task_id:r.task_id,status:r.status,code:r.code}))}));
 }
 if(primarySecond){
  console.log("E07_PRIMARY_REFIX_ORDINAL",JSON.stringify({attempts:dispatchedAttempts,checks:candidateChecks.length,status:st.durable.job_status,calls,errors:fixtureErrors}));
  assert.deepEqual(dispatchedAttempts,[1,2,3]);assert.equal(candidateChecks.length,3);assert.equal(st.durable.job_status,"DONE");assert.equal(result.mission_complete,false);assert.equal(result.patch_applied,false);
  const verified=result.graph_results.find(r=>r.task_id==="verify_a").result;assert.deepEqual(verified.refix_history.map(h=>h.result_status),["FINAL_INVALID","FINAL_VALID"]);assert.deepEqual(verified.refix_history.map(h=>h.attempt),[1,2]);assert.equal(verified.verification.status,"FINAL_VALID");assert.equal(fs.existsSync(path.join(repo,"b.js")),false);
  const before=calls.slice();await w.recoverStartup({awaitCompletion:true});assert.deepEqual(calls,before);assert.equal((await w.startAnalysis(input,opts)).run_id,accepted.run_id);assert.equal(authority.listRunIds().length,1);return;
 }
 if(nativeCandidate){
  assert.equal(nativeDispatches,pydanticCandidate&&(redFirst||reviewFirst)?2:1);assert.equal(nativeReconciles,lostNativeReply||lostRepairReply||lostCandidateReceipt==="before_persist"?1:0);
  const refs=authority.loadDurable(accepted.run_id).manifest.workflow_input_refs;
  assert.equal(Object.keys(refs).filter(k=>k.startsWith("graph_native_mimo_")).length,pydanticCandidate&&(redFirst||reviewFirst)?2:1);
  if(pydanticCandidate&&(process.env.PYDANTIC_PARENT_FIXTURE_RUNNER||productionPort))assert.ok(Object.keys(refs).filter(k=>k.startsWith("native_mimo_budget_")).length>3);else assert.equal(Object.keys(refs).filter(k=>k.startsWith("native_mimo_budget_")).length,pydanticCandidate&&(redFirst||reviewFirst)?6:3);
  const native=result.graph_results.find(r=>r.task_id==="candidate").result.native_mimo_receipt;
  assert.equal(native.binding_digest,nativeBinding.binding_digest);if(pydanticCandidate)assert.deepEqual(native.public_asset,candidateAsset);assert.equal(native.authority,"CANDIDATE_ONLY_NOT_ACCEPTANCE");if(productionPort&&process.env.NATIVE_SKILL_SELECTION_FIXTURE==="1"){assert.ok(native.skill_observation.activated.includes("rollback-plan-builder"));assert.ok(!native.skill_observation.activated.includes("version-specific-research"));assert.equal(native.skill_observation.semantic_verified,false);}
  assert.doesNotMatch(JSON.stringify(result),/fixture private raw native transcript/);
 }
 if(lostCandidateReceipt){assert.equal(lostCandidate,lostCandidateReceipt==="before_persist"?2:1);assert.equal(calls.filter(x=>x==="candidate").length,1);assert.equal(candidateChecks.length,1);}
 assert.equal(st.durable.job_status,"DONE",JSON.stringify({durable:st.durable,graph:result?.graph_results?.map(r=>({task_id:r.task_id,status:r.status,code:r.code,diagnosis_performed:r.diagnosis_performed,diagnosis_review_complete:r.diagnosis_review_complete,result:r.result})),calls,fixtureErrors}));
 assert.equal(result.state,"CANDIDATE_TESTS_AND_REVIEW_OBSERVED",JSON.stringify({graph:result.graph_results,calls,fixtureErrors}));
 assert.equal(result.mission_complete,false);assert.equal(result.patch_applied,false);
 if(repairQuoteCase){assert.equal(fs.readFileSync(path.join(repo,"a.js"),"utf8"),"module.exports=42;\n//"+"x".repeat(13400)+"\n"+exactScoutQuote+"\n");assert.equal(calls.filter(x=>x==="source").length,1);}
 assert.equal(result.graph_results.length,simple?3:graph.length);
 if(["external-replan","external-field-recovery"].includes(researchRed)){assert.equal(st.chat_execution.plan_revision,1);assert.ok(st.chat_execution.admitted_work_graph.some(t=>t.task_id==="external_more"));assert.ok(!st.chat_execution.admitted_work_graph.some(t=>t.task_id==="external"));assert.ok(authority.loadDurable(accepted.run_id).manifest.workflow_input_refs.graph_plan_revision);assert.equal(result.graph_results.find(t=>t.task_id==="external_more").result.research_status,"SUPPORTED");assert.equal(calls.filter(x=>x==="source").length,1);}
 assert.ok(result.graph_results.every(r=>r.status==="RESULT"));
 if(!simple){assert.equal(result.graph_results.find(r=>r.task_id==="design_review").planning_completion.complete,true);
 assert.equal(result.graph_results.find(r=>r.task_id==="planning_review").planning_completion.complete,true);
 assert.deepEqual(calls.slice(0,2).sort(),["external","source"]);
 assert.deepEqual(calls.slice(2),[...(explicitDiagnosis?["initial_diagnosis","diagnosis_review"]:[]),...(["external-replan","external-field-recovery"].includes(researchRed)?["external","external_revision","external_revision","replan","external_replanned"]:researchRed==="external"?["external","external_revision"]:researchRed?[researchRed+"_revision"]:[]),"design","design_review",...(planningRed==="design"?["design","design_review"]:[]),"planning","planning_review",...(planningRed==="planning"?["planning","planning_review"]:[]),"candidate",...(redFirst?["diagnosis","diagnosis_review",...(dispute?["consult_select","consult_research","arbitrate","revised_diagnosis","diagnosis_review"]:[]),"repair"]:[]),"candidate_review",...(reviewFirst?["diagnosis","diagnosis_review","repair","candidate_review"]:[]),...(acceptanceRetry?["candidate_review"]:[])]);}else assert.deepEqual(calls,["candidate","candidate_review",...(candidateConflict?["candidate_arbitrate"]:[]),"diagnosis","diagnosis_review","repair","candidate_review"]);
 if(simple){assert.equal(result.acceptance_review.complete,true);assert.deepEqual(result.acceptance_review.covered,["export","isolated","single"]);}
 if(repairConfirmed==="GOOD"){
   const ref=authority.loadDurable(accepted.run_id).manifest.workflow_input_refs;
   const stored=Object.entries(ref).filter(([key])=>key.startsWith("graph_verified_")).map(([,path])=>authority.readDurableRecord(path).payload.observation);
   assert.equal(stored.length,1);const outcome=stored[0].result.diagnosis_outcome,artifact=stored[0].records.find(r=>r.evidence_id===outcome.reviewed_diagnosis_ref);
   assert.ok(artifact);assert.equal(artifact.payload.kind,"graph_diagnosis_model_output");assert.equal(artifact.payload.value.authority,"MODEL_ASSESSMENT_NOT_RUNTIME_OBSERVATION");assert.deepEqual(artifact.payload.value.diagnosis,outcome.diagnosis);assert.ok(stored[0].evidence_refs.includes(artifact.evidence_id));assert.ok(outcome.review.claims[0].evidence_refs.includes(artifact.evidence_id));
 }
 if(acceptanceRetry){assert.equal(result.acceptance_review.complete,true);assert.deepEqual(result.acceptance_review.covered,["export"]);assert.equal(result.graph_results.find(r=>r.task_id==="candidate_review").acceptance_review_history.length,1);assert.equal(candidateChecks.length,1);}
 if(researchRed&&!["external-replan","external-field-recovery"].includes(researchRed)){assert.equal(result.research_correction_history.length,1);assert.equal(result.research_correction_history[0].qualified,true);assert.ok(result.research_correction_history[0].prior_refs);assert.equal(searches,1);if(researchRed==="source")assert.equal(reads,3);}
 if(planningRed){assert.equal(result.planning_correction_history.length,1);const c=result.planning_correction_history[0];assert.equal(c.task_id,planningRed);assert.notEqual(c.prior_deliverable_ref,c.corrected_deliverable_ref);assert.equal(c.reviews[0].verdict,"PASS");assert.ok(Object.keys(c.prior_refs).length>=2);assert.equal(result.graph_results.find(r=>r.task_id===planningRed).result.deliverable_ref,c.corrected_deliverable_ref);}
 if(reviewFirst){assert.ok(Object.keys(authority.loadDurable(accepted.run_id).manifest.workflow_input_refs).some(k=>k.startsWith("graph_repair_")));assert.equal(result.review_correction_history.length,1);const h=result.review_correction_history[0];assert.equal(h.repair_status,"RESULT");assert.notEqual(h.original_candidate_id,h.corrected_candidate_id);assert.equal(h.rejections[0].review.verdict,"FAIL");assert.equal(h.reviews[0].verdict,"PASS");}
 if(candidateConflict){
  const refs=authority.loadDurable(accepted.run_id).manifest.workflow_input_refs;
  const records=Object.entries(refs).filter(([k])=>k.startsWith("graph_work_consult_")).map(([,ref])=>authority.readDurableRecord(ref).payload);
  const arbitration=records.filter(r=>r.outcome?.state==="ARBITRATED");assert.equal(arbitration.length,1);assert.equal(arbitration[0].outcome.arbitration.expected_decision,"DASD_ADVICE_SENTINEL");assert.equal(arbitration[0].arbitrator_model,"dasd4b");
  const repair=Object.entries(refs).filter(([k])=>k.startsWith("graph_repair_")).map(([,ref])=>authority.readDurableRecord(ref).payload);
  assert.equal(repair.length,1);assert.ok(repair[0].observation.records.some(r=>r.payload?.kind==="candidate_review_rejection"));assert.doesNotMatch(JSON.stringify(repair),/DASD_ADVICE_SENTINEL/);
 }
 if(repairEvidence){assert.deepEqual([...repairWorkCalls.entries()].sort(),[["diagnoser",3],["patch_engineer",3]]);const refs=authority.loadDurable(accepted.run_id).manifest.workflow_input_refs;const supplemental=Object.entries(refs).filter(([k])=>k.startsWith("role_supplement_")).map(([,v])=>authority.readDurableRecord(v).payload);assert.equal(supplemental.length,2);assert.ok(supplemental.every(v=>v.status==="OBSERVED"&&v.state.observations.some(o=>o.results.some(r=>r.result.status==="OK"))));}
 if(redFirst||reviewFirst){const v=result.graph_results.find(r=>r.task_id===(simple?"verify":"verify_a")).result;assert.equal(v.diagnosis_outcome.state,"REVIEWED_CANDIDATE_DIAGNOSIS");if(dispute){assert.equal(v.diagnosis_outcome.feedback.consultation.state,"ARBITRATED");assert.equal(v.diagnosis_outcome.feedback.accepted,true);}assert.equal(v.refix_history.length,1);assert.notEqual(v.candidate_id,v.initial_candidate_id);if(pydanticCandidate){const repair=v.refix_history[0].native_repair_receipt;assert.deepEqual(repair.public_asset,candidateAsset);assert.equal(repair.authority,"CANDIDATE_ONLY_NOT_ACCEPTANCE");assert.notEqual(repair.binding_digest,nativeBinding.binding_digest);}}
 assert.equal(searches,simple?0:["external-replan","external-field-recovery"].includes(researchRed)?2:1);assert.equal(candidateChecks.length,redFirst||reviewFirst?2:1);
 assert.equal(fs.existsSync(path.join(repo,"b.js")),false);
 if(explicitDiagnosis){assert.equal(baselineChecks,1);assert.equal(fs.readFileSync(path.join(repo,"a.js"),"utf8"),"module.exports=42;\n");assert.equal(result.graph_results.find(t=>t.task_id==="initial_review").diagnosis_review_complete,true);}
 if(explicitDiagnosis==="CONFIRMED_GOOD"){
   const {qualifyDevelopmentGraphDelivery}=require("../control/completion-gate.js");const verify=graph=>qualifyDevelopmentGraphDelivery({plan,graph,settled:true,strictPlanning:true});
   assert.equal(verify(result).status,"VERIFIED_CANDIDATE_AVAILABLE");
   const altered=structuredClone(result),row=altered.graph_results.find(t=>t.task_id==="initial_review");row.result.claims=[{type:"INFERENCE",statement:"Only the alternate check failed.",evidence_refs:[...row.reviewed_diagnosis.hypotheses[0].evidence_refs,row.reviewed_diagnosis_ref]}];assert.equal(row.diagnosis_review_complete,true);assert.equal(verify(altered).status,"CANDIDATE_UNVERIFIED");
 }

 if(viaApi){
  const receipt=await apiLookup();assert.equal(receipt.run_id,accepted.run_id);assert.equal(receipt.execution_finished,true);assert.equal(receipt.complete,false);assert.equal(receipt.followup_required,!(simple||acceptanceRetry));if(simple||acceptanceRetry)assert.equal(receipt.requested_result_complete,true);assert.equal(receipt.state,"CANDIDATE_TESTS_AND_REVIEW_OBSERVED");assert.deepEqual(receipt.run_status.development_graph,result);assert.equal((await apiStart()).run_id,accepted.run_id);assert.equal(plannerCalls,simple?0:1);assert.equal(receipt.candidate_delivery.status,"VERIFIED_CANDIDATE_AVAILABLE");assert.equal(receipt.candidate_delivery.candidate_id,result.candidate.candidate_id);assert.equal(receipt.candidate_delivery.candidate_hash,result.candidate.candidate_hash);assert.equal(receipt.candidate_delivery.apply_authority,"NONE");assert.equal(receipt.candidate_delivery.patch_applied,false);assert.equal(receipt.run_status.chat_execution.admitted_work_graph.length,simple?3:graph.length);
  if(candidateRetention){
   const runId=accepted.run_id,c=result.candidate,ownerBefore=authority.loadDurable(runId),callsBefore=calls.slice(),checksBefore=candidateChecks.slice();
   const call=async(name,args)=>{const reply=await retentionClient.callTool({name,arguments:args});return reply;};
   const lookup=async operation=>{const reply=await call("debugai_develop",{...retentionPayload,operation});assert.notEqual(reply.isError,true,reply.content[0].text);return JSON.parse(reply.content[0].text).result;};
   const before=await lookup("lookup"),saved=patchService.load(c.candidate_id),file=path.join(patchService.candidates,c.candidate_id+".json"),exact=fs.readFileSync(file);
   fs.writeFileSync(file,"{bad-json");
   const corrupt=await lookup("lookup");fs.writeFileSync(file,exact);
   fs.writeFileSync(file,Buffer.concat([Buffer.from("\ufeff"),exact]));const bom=await lookup("lookup");fs.writeFileSync(file,exact);
   const alternate=path.join(root,"fixture-candidate-copy.json");fs.writeFileSync(alternate,exact);fs.unlinkSync(file);fs.symlinkSync(alternate,file);const symlink=await lookup("lookup");fs.unlinkSync(file);fs.writeFileSync(file,exact,{mode:0o600});
   fs.writeFileSync(file,Buffer.alloc(2*1024*1024+1,32));const oversized=await lookup("lookup");fs.writeFileSync(file,exact);
   const {sweepPatchRetention}=require("../control/patch-retention-gc");
   const gc=sweepPatchRetention({runtimeRoot,now:saved.retain_until+1});assert.ok(gc.candidate_deleted.includes(c.candidate_id),JSON.stringify(gc));assert.equal(fs.existsSync(file),false);
   const after=await lookup("lookup");
   const verify=await call("debugai_verify",{repo,candidate_ref:{id:c.candidate_id,candidate_hash:c.candidate_hash},task:rawRequest});
   assert.equal(verify.isError,true);assert.equal(JSON.parse(verify.content[0].text).error,"PATCH_CANDIDATE_NOT_FOUND");
   assert.equal(after.run_id,runId);assert.equal(after.requested_result_complete,true);assert.equal(after.candidate_delivery.status,"VERIFIED_CANDIDATE_AVAILABLE");assert.deepEqual(after.candidate_delivery.candidate_evidence,before.candidate_delivery.candidate_evidence);
   console.log("CANDIDATE_RETENTION",JSON.stringify({before:before.candidate_delivery.candidate_reference_status,after:after.candidate_delivery.candidate_reference_status,corrupt:corrupt.candidate_delivery.candidate_reference_status,bom:bom.candidate_delivery.candidate_reference_status,symlink:symlink.candidate_delivery.candidate_reference_status,oversized:oversized.candidate_delivery.candidate_reference_status,verify:JSON.parse(verify.content[0].text).error,deleted:gc.candidate_deleted.includes(c.candidate_id)}));
   assert.equal(after.candidate_delivery.candidate_reference_status,"EXPIRED_OR_MISSING");assert.equal(before.candidate_delivery.candidate_reference_status,"RETAINED");assert.equal(corrupt.candidate_delivery.candidate_reference_status,"UNAVAILABLE");for(const negative of [bom,symlink,oversized])assert.equal(negative.candidate_delivery.candidate_reference_status,"UNAVAILABLE");
   assert.deepEqual(await lookup("start"),after);assert.deepEqual(authority.loadDurable(runId),ownerBefore);assert.deepEqual(calls,callsBefore);assert.deepEqual(candidateChecks,checksBefore);assert.equal(fs.existsSync(path.join(repo,"b.js")),false);assert.equal(authority.listRunIds().length,1);
  }
  if(!simple){const {qualifyDevelopmentGraphDelivery}=require("../control/completion-gate.js");const altered=structuredClone(result);altered.graph_results.find(x=>x.task_id==="design_review").planning_deliverable_ref="EVI_unrelated";const admitted=structuredClone(plan);admitted.model_selection.work_graph=receipt.run_status.chat_execution.admitted_work_graph;assert.equal(qualifyDevelopmentGraphDelivery({plan:admitted,graph:altered,settled:true,strictPlanning:true}).status,"CANDIDATE_UNVERIFIED");}
 }else assert.equal((await w.startAnalysis(input,opts)).run_id,accepted.run_id);
 assert.equal(candidateChecks.length,redFirst||reviewFirst?2:1);assert.equal(searches,simple?0:["external-replan","external-field-recovery"].includes(researchRed)?2:1);
 if(applyGraph){
  const c=result.candidate,approval={runId:accepted.run_id,candidateId:c.candidate_id,candidateHash:c.candidate_hash,decision:"approve",repo};
  assert.equal(fs.existsSync(path.join(repo,"b.js")),false);
  await assert.rejects(w.approveAndVerify({...approval,candidateHash:"f".repeat(64)}),/GRAPH_APPROVAL_BINDING_MISMATCH/);
  assert.equal(fs.existsSync(path.join(repo,"b.js")),false);
  const applied=await w.approveAndVerify(approval);
  assert.equal(applied.state,"COMPLETE",JSON.stringify(applied));assert.equal(applied.mission_complete,true);assert.equal(applied.effect_receipt_observed,true);
  assert.equal(require(path.join(repo,"b.js")),43);
  const terminal=w.status(accepted.run_id);assert.equal(terminal.state,"COMPLETE");assert.equal(terminal.chat_execution.patch_continuation.mission_complete,true);
  assert.deepEqual(await w.approveAndVerify(approval),applied);assert.equal(calls.filter(x=>x==="final_review").length,1);
 }
});

test("same-run field directive reaches a pending graph task through the existing HTTP boundary and survives receipt readback",async t=>{
 const {DurableWriterLock}=require("../../orchestrator/durable-writer-lock.js"),{DurableFileIO}=require("../../orchestrator/durable-file-io.js");
 const {RuntimeEvidenceStore}=require("../runtime-evidence.js"),{randomUUID}=require("node:crypto"),{createServer}=require("../http.js");
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"personal-field-directive-")),repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");
 initializeRepo(repo);fs.writeFileSync(path.join(repo,"b.js"),"module.exports=7;\n");fs.mkdirSync(runtimeRoot,{mode:0o700});
 const lock=DurableWriterLock.acquire({root:path.join(runtimeRoot,"durable")});t.after(()=>{lock.close();fs.rmSync(root,{recursive:true,force:true});});
 const policy=new RepoPolicy({workspaceRoot:root}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:new DurableFileIO({writerLock:lock})});
 let release,entered;const gate=new Promise(r=>release=r),started=new Promise(r=>entered=r),calls=[];
 const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",planning_model:"deepseek4b",local_role_route_binding:"a".repeat(64),commandModelStatus:()=>({configured_models:["deepseek4b","qwen38","mimo9b","dasd4b"]}),callRoleModel:async(role,model,opts)=>{
  const p=JSON.parse(opts.user),task=p.assigned_task;calls.push({id:task.task_id,p});
  if(task.task_id==="a"){entered();await gate;}
  if(role==="code_scout")return {content:JSON.stringify({relevant_files:task.paths,call_path:[],contract_mismatch:null,excluded_files:[],unknowns:[]})};
  return {content:JSON.stringify({verdict:"PASS",decision:"DONE",claims:[]})};
 }};
 const w=createWorkflow({aiCore,authority,repoPolicy:policy,runtimeEvidence:new RuntimeEvidenceStore(runtimeRoot)});
 const task=(task_id,kind,role,paths,depends_on=[])=>({task_id,kind,role,paths,depends_on,deliverable:"Inspect "+paths.join(" "),verification:"actual source",acceptance_ids:["source"]});
 const graph=[task("a","research","code_scout",["a.js"]),task("b","research","code_scout",["b.js"],["a"]),task("review","review","local_reviewer",[],["a","b"])];
 const plan={disposition:"PLAN",expected_decision:"Read two modules",action_plan:["Inspect dependencies","Review both"],model_selection:{roles:["code_scout","local_reviewer"],policy:"read only",work_graph:graph},tool_selection:"source.read",correction:"none",verification:"evidence",completion_criteria:"source facts",evidence_refs:[],unknowns:[]};
 const input={repo,rawRequest:"Read a.js and b.js and review evidence; no changes.",executionProfile:"PERSONAL_DEVELOPMENT"};
 const opts={chatOrigin:{chat_id:randomUUID(),turn_id:randomUUID()},commandMode:"QWEN_ONLY",researchRoles:["code_scout","local_reviewer"],commandPlan:{case_id:"chat_dev_0123456789abcdef",planning_deadline_at:null,candidate:plan,graph_execution:"READ_ONLY_V1"}};
 const accepted=await w.startAnalysis(input,opts),runId=accepted.run_id;
 const server=createServer({workflow:w,personalDevelopmentApi:{}});server.listen(0,"127.0.0.1");await require("node:events").once(server,"listening");
 const send=async field_directive=>{const r=await fetch("http://127.0.0.1:"+server.address().port+"/v1/runs/resume",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({runId,field_directive})});return {status:r.status,body:await r.json()};};
 let directive,receipt,original;
 try{
  await Promise.race([started,new Promise((_,rej)=>{const timer=setTimeout(()=>rej(Error("FIRST_GRAPH_TASK_NOT_STARTED")),5000);timer.unref();})]);
  const initial=authority.loadDurable(runId);original=initial.manifest.workflow_input_refs.analysis_input;
  directive={directive_id:"decision_1",expected_generation:initial.state.generation,task_id:"b",instruction:"Inspect the exported value in b.js; preserve the original scope."};
  await assert.rejects(w.resumeAnalysis({runId,field_directive:directive}),{code:"FIELD_DIRECTIVE_NOT_AUTHORIZED"});
  assert.equal((await send({...directive,task_id:"a"})).body.code,"FIELD_DIRECTIVE_TASK_ALREADY_BOUND");
  assert.equal((await send({...directive,task_id:"review"})).body.code,"FIELD_DIRECTIVE_TASK_NOT_ADMITTED");
  const result=await send(directive);assert.equal(result.status,202,JSON.stringify(result.body));receipt=result.body;
  assert.equal(receipt.state,"ACCEPTED_PENDING");assert.equal(receipt.run_id,runId);
  assert.deepEqual((await send(directive)).body,receipt);
  assert.equal((await send({...directive,instruction:"Changed"})).body.code,"FIELD_DIRECTIVE_ID_CONFLICT");
  assert.equal((await send({...directive,directive_id:"stale"})).body.code,"DURABLE_GENERATION_CONFLICT");
  assert.equal(authority.loadDurable(runId).manifest.workflow_input_refs.analysis_input,original);
 }finally{release();await new Promise(r=>server.close(r));}
 for(let i=0;i<400;i++){const status=w.status(runId);if(["DONE","BLOCKED"].includes(status.durable.job_status)&&!status.durable.active_in_process)break;await new Promise(r=>setTimeout(r,10));}
 const status=w.status(runId);assert.equal(status.durable.job_status,"DONE",JSON.stringify(status.durable));
 assert.deepEqual(calls.map(x=>x.id),["a","b","review"]);assert.equal(calls[0].p.field_directive,undefined);
 assert.equal(calls[1].p.field_directive.instruction,directive.instruction);
 assert.equal(calls[1].p.raw_request,input.rawRequest);assert.equal(calls[1].p.field_directive.directive_hash,receipt.directive_hash);
 assert.equal(calls[2].p.field_directive,undefined);
 assert.deepEqual(calls[2].p.inherited_field_directives.map(d=>[d.task_id,d.directive_id,d.directive_hash,d.instruction]),[["b",directive.directive_id,receipt.directive_hash,directive.instruction]]);
 assert.equal(calls[0].p.inherited_field_directives,undefined);
 assert.equal(status.durable.field_directives[0].state,"RESULT");
 assert.ok(status.durable.field_directives[0].step_binding);
 assert.equal(authority.loadDurable(runId).manifest.workflow_input_refs.analysis_input,original);
 const restarted=createWorkflow({aiCore,authority:new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:new DurableFileIO({writerLock:lock})}),repoPolicy:policy});
 assert.equal((await restarted.resumeAnalysis({runId,field_directive:directive},{fieldDirectiveSource:"PERSONAL_LOOPBACK"})).state,"RESULT");
 await assert.rejects(restarted.resumeAnalysis({runId,field_directive:{...directive,directive_id:"after_done"}},{fieldDirectiveSource:"PERSONAL_LOOPBACK"}),{code:"FIELD_DIRECTIVE_RUN_STATE_NOT_ADMITTED"});
 assert.equal(calls.length,3);
});

for(const {unchanged=false,researchRecovery=null,conflict=false,direct=false,nativeUnresolved=false,nativePositive=false,advisoryLoss=null} of [{},{unchanged:true},{researchRecovery:"automatic"},{researchRecovery:"field"},{conflict:true},{conflict:true,direct:true},{conflict:true,direct:true,nativeUnresolved:true},{conflict:true,direct:true,nativePositive:true},{conflict:true,direct:true,nativeUnresolved:true,advisoryLoss:"stored-result"},{conflict:true,direct:true,nativeUnresolved:true,advisoryLoss:"unknown-result"},{conflict:true,direct:true,nativeUnresolved:true,advisoryLoss:"stored-result-planning-unknown"}])test("standalone planning durable correction and research recovery; unchanged="+unchanged+"; research="+researchRecovery+"; conflict="+conflict+"; direct="+direct+(nativeUnresolved?"; native unresolved advice":"")+(nativePositive?"; native positive advice":"")+(advisoryLoss?"; advisory loss="+advisoryLoss:""),async t=>{
 const {DurableWriterLock}=require("../../orchestrator/durable-writer-lock.js"),{DurableFileIO}=require("../../orchestrator/durable-file-io.js"),{RuntimeEvidenceStore}=require("../runtime-evidence.js"),{randomUUID}=require("node:crypto"),{PLANNING_DELIVERABLE_FIELDS}=require("../command-module/index.js");
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"planning-revision-")),repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");
 initializeRepo(repo);fs.mkdirSync(runtimeRoot,{mode:0o700});const lock=DurableWriterLock.acquire({root:path.join(runtimeRoot,"durable")});t.after(()=>{lock.close();fs.rmSync(root,{recursive:true,force:true});});
 const policy=new RepoPolicy({workspaceRoot:root}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:new DurableFileIO({writerLock:lock})});
 const rawRequest=JSON.stringify({capability:"design",task:"Design an inventory for a.js with explicit verification and error handling."});
 const calls=[],artifactRefs=[];let sourceCalls=0,generations=0,replans=0,replannedReads=0,consultations=0,arbitrations=0,consultReads=0;
 const missingObservation="DASD_MISSING_OBSERVATION: compare the exact source-backed error handling condition.",positiveAdvice="DASD_POSITIVE_ADVISORY: preserve the source condition and independently verify the corrected error handling.",nativeErrors=[];let nativePosts=0,nativeResult=null,nativeAdapter=null,adviceSeen=null,advisoryAssignedTask=null;
 let advisoryLossInjected=0,planningLossInjected=0,advisoryResultRef=null,advisoryResult=null,originalInputRef=null,originalEpoch=null;
 if(advisoryLoss){const commit=authority.commitDurable.bind(authority);authority.commitDurable=async args=>{
  const row=args.immutableRecords?.find(r=>r.record?.refs?.stage?.startsWith("graph_command_")&&r.record?.payload?.status==="RESULT"&&r.record?.payload?.evaluation?.calls?.some(c=>c.model==="dasd4b"));
  if(row&&!advisoryLossInjected){
   advisoryLossInjected++;
   const original=authority.loadDurable(args.runId);originalInputRef=original.manifest.workflow_input_refs.analysis_input;originalEpoch=original.state.execution_epoch;
   if(advisoryLoss!=="unknown-result"){await commit(args);advisoryResultRef=row.path;advisoryResult=authority.readDurableRecord(advisoryResultRef);assert.equal(advisoryResult.payload.status,"RESULT");}
   throw Object.assign(Error("AI_CORE_TIMEOUT"),{code:"AI_CORE_TIMEOUT",outcome_unknown:true});
  }
  if(advisoryLoss==="stored-result-planning-unknown"&&advisoryLossInjected&&generations===2&&!planningLossInjected&&args.immutableRecords?.some(r=>r.record?.refs?.stage?.startsWith("graph_command_")&&r.record?.payload?.status==="RESULT"&&r.record?.payload?.evaluation?.calls?.some(c=>c.model==="deepseek4b"))){
   planningLossInjected++;throw Object.assign(Error("AI_CORE_TIMEOUT"),{code:"AI_CORE_TIMEOUT",outcome_unknown:true});
  }
  return commit(args);
 };}

 if(nativeUnresolved||nativePositive){
  const http=require("node:http"),{createAiCoreAdapter}=require("../adapters/ai-core.js"),{PERSONAL_MODEL_IDS,PERSONAL_MODEL_PORTS}=require("../roles.js"),id=PERSONAL_MODEL_IDS.dasd4b;
  const server=http.createServer(async(req,res)=>{try{
   if(req.method==="GET"){assert.equal(req.url,"/v1/models");res.setHeader("content-type","application/json");res.end(JSON.stringify({object:"list",data:[{object:"model",id}]}));return;}
   assert.equal(req.url,"/v1/chat/completions");nativePosts++;let raw="";for await(const c of req)raw+=c;
   const b=JSON.parse(raw);assert.equal(b.model,id);assert.equal(b.stream,true);assert.equal(b.max_tokens,4096);assert.equal(b.reasoning_budget_tokens,3328);assert.equal(b.temperature,1);assert.ok(!Object.hasOwn(b,"tools"));
   assert.ok(nativeResult);
   res.writeHead(200,{"content-type":"text/event-stream","X-AI-Core-Local-Token-Budget":JSON.stringify({context_tokens:8192,effective_max_tokens:4096})});
   const rows=[{model:id,choices:[{delta:{reasoning_content:"fixture private reasoning must not escape"},finish_reason:null}]},{model:id,choices:[{delta:{content:JSON.stringify(nativeResult)},finish_reason:"stop"}]},{model:id,choices:[],usage:{prompt_tokens:100,completion_tokens:1200,total_tokens:1300,thinking_tokens:1030}}];
   res.end(rows.map(r=>"data: "+JSON.stringify(r)+"\n\n").join("")+"data: [DONE]\n\n");
  }catch(e){nativeErrors.push(e);res.writeHead(500).end();}});
  await new Promise((r,j)=>{server.once("error",j);server.listen(0,"127.0.0.1",r);});t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));});
  const origin="http://127.0.0.1:"+server.address().port,gates=Object.fromEntries(Object.entries(PERSONAL_MODEL_IDS).map(([k,model_id])=>[k,{model_id,origin:"http://127.0.0.1:"+PERSONAL_MODEL_PORTS[k],runtime_context_tokens:8192,max_output_tokens:k==="dasd4b"?4096:2048}]));
  nativeAdapter=createAiCoreAdapter({baseUrl:"http://127.0.0.1:18187",apiKey:"fixture",dispatcher:{},fetchImpl:(url,o)=>{assert.equal(new URL(url).origin,gates.dasd4b.origin);const {dispatcher,...req}=o;return fetch(origin+new URL(url).pathname,req);},dispatchMode:"model_gates",commandModelGates:gates,personalDevelopment:true,runtimeContextTokens:8192,dasdNativeAdvisory:true});
 }

 const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",planning_model:"deepseek4b",local_role_route_binding:"a".repeat(64),commandModelStatus:()=>({configured_models:["deepseek4b","qwen38","mimo9b","dasd4b"]}),...(direct?{dasd_advisory_max_tokens:4096,dasd_advisory_timeout_ms:900000}:{}),
 callCommandModel:async(model,opts)=>{
  const p=JSON.parse(opts.user).task;
  if(p.case_id.startsWith("consult_")){
   assert.equal(conflict,true);const ctx=JSON.parse(p.context);
   assert.equal(ctx.assigned_work.task_id,"design");
   const result=structuredClone(plan);result.evidence_refs=p.evidence.map(e=>e.evidence_id);delete result.model_selection.role_models;
   if(p.case_id.endsWith("_select")){assert.equal(direct,false);assert.equal(model,"deepseek4b");consultations++;result.model_selection.roles=["code_scout"];result.model_selection.work_graph=[node("independent_source","research","code_scout",["a.js"])];}
   else{assert.equal(model,"dasd4b");if(direct){assert.equal(opts.maxTokens,4096);assert.ok(opts.deadlineAt-Date.now()>800000);assert.match(p.instruction,/Independently solve/);}arbitrations++;assert.ok(p.case_id.endsWith("_work_arbitrate"));result.model_selection.roles=["researcher"];result.model_selection.work_graph=[{...ctx.assigned_work,depends_on:[]}];}
   if(nativeUnresolved||nativePositive){
    advisoryAssignedTask=ctx.assigned_work;
    nativeResult=nativeUnresolved?{...result,disposition:"NEEDS_EVIDENCE",expected_decision:"Cannot settle the disputed condition from the presently observed material.",model_selection:{roles:[],policy:"advisory only",work_graph:[]},unknowns:[missingObservation]}:{...result,correction:positiveAdvice,expected_decision:"Grounded advisory resolution only; original Work retains review."};
    return nativeAdapter.callCommandModel(model,opts);
   }
   return {content:JSON.stringify(result)};
  }
  assert.equal(model,"deepseek4b");assert.equal(p.instruction,rawRequest);
  if(p.case_id.startsWith("replan_")){
   assert.ok(researchRecovery);replans++;const ctx=JSON.parse(p.context);
   assert.ok(ctx.retiring_task_ids.includes("source"));
   if(researchRecovery==="field"&&!ctx.authorized_field_directives.length)return {content:JSON.stringify({...plan,disposition:"NEEDS_EVIDENCE",unknowns:["Alternative source method must be clarified"]})};
   if(researchRecovery==="field")assert.equal(ctx.authorized_field_directives[0].instruction,"Use the alternate source inspection for the same inventory design.");
   const next=structuredClone(plan);next.model_selection.work_graph[0].task_id="source_more";next.model_selection.work_graph[0].deliverable="Inspect a.js with the alternate export inspection";next.model_selection.work_graph[1].depends_on=["source_more"];next.evidence_refs=p.evidence.map(e=>e.evidence_id);
   return {content:JSON.stringify(next)};
  }
  generations++;calls.push("design");
  if(generations===2){const feedback=JSON.parse(opts.user).planning_revision_data_only;assert.ok(feedback?.prior_deliverable?.candidate);assert.ok(feedback.independent_reviews.some(r=>r.verdict==="FAIL"&&r.claims.some(c=>c.statement.includes("Missing explicit verification"))));assert.doesNotMatch(p.context,/PLANNING_REVISION_DATA_ONLY|Missing explicit verification/);if(conflict){assert.ok(feedback.consultation_advice_data_only);if(nativeUnresolved){const advice=adviceSeen=feedback.consultation_advice_data_only;assert.equal(advice.state,"ARBITRATION_UNRESOLVED");assert.equal(advice.arbitration,null);assert.deepEqual(advice.unresolved_advice?.missing_observations,[missingObservation]);assert.equal(advice.unresolved_advice.execution_authority,"NONE");assert.doesNotMatch(JSON.stringify(advice),/fixture private reasoning must not escape/);}else {assert.match(JSON.stringify(feedback.consultation_advice_data_only),/ARBITRATED/);if(nativePositive){const advice=adviceSeen=feedback.consultation_advice_data_only;assert.equal(advice.state,"ARBITRATED");assert.deepEqual(advice.arbitration,nativeResult);assert.equal(advice.authority,"ADVISORY_ONLY");assert.doesNotMatch(JSON.stringify(advice),/fixture private reasoning must not escape/);}}const r=feedback.consultation_advice_data_only.advisory_model_receipt;assert.equal(r.selected_model,"dasd4b");assert.equal(r.observed_model,"dasd4b");assert.equal(r.physical_qualification,"NOT_VERIFIED");assert.equal(r.execution_authority,"NONE");}assert.ok(p.evidence.some(e=>JSON.parse(e.observation).payload?.kind==="planning_deliverable_model_output"));}
  return {content:JSON.stringify({disposition:"PLAN",capability:"design",sections:Object.fromEntries(PLANNING_DELIVERABLE_FIELDS.design.map(k=>[k,"Inventory a.js "+(generations===2&&!unchanged?"with explicit verification and error handling":"initial design")+" "+k])),evidence_refs:p.evidence.filter(e=>JSON.parse(e.observation).payload?.kind!=="planning_deliverable_model_output").map(e=>e.evidence_id),unknowns:[]})};
 },
 callRoleModel:async(role,model,opts)=>{
  if(role==="code_scout"){
   if(conflict&&opts.user.includes('"prior_work"')){consultReads++;if(consultReads===1)return {content:JSON.stringify({tool_requests:[{tool:"source.read",arguments:{path:"a.js"},reason:"Independently inspect the disputed export"}]})};return{content:JSON.stringify({relevant_files:["a.js"],call_path:[],contract_mismatch:null,excluded_files:[],unknowns:[]})};}
   sourceCalls++;const alternate=opts.user.includes("with the alternate export inspection");
   if(sourceCalls===1||alternate&&replannedReads++===0){calls.push(alternate?"source_more":"source");return{content:JSON.stringify({tool_requests:[{tool:"source.read",arguments:{path:"a.js"},reason:"Inspect original file"}]})};}
   return{content:JSON.stringify({relevant_files:["a.js"],call_path:[],contract_mismatch:null,excluded_files:[],unknowns:researchRecovery&&!alternate?["Need alternate source inspection"]:[]})};
  }
  assert.equal(role,"local_reviewer");if(nativeUnresolved||nativePositive)assert.doesNotMatch(opts.user,/DASD_MISSING_OBSERVATION|DASD_POSITIVE_ADVISORY|fixture private reasoning must not escape/);const p=JSON.parse(opts.user.split(/\n\nRUNTIME_[A-Z_]+=/)[0]),a=p.planning_deliverable;calls.push("review");artifactRefs.push(a.deliverable_ref);assertPlanningReviewOriginal(p,rawRequest);
  const first=conflict?generations===1&&p.assigned_task?.task_id==="review":artifactRefs.length===1&&!researchRecovery;
  return{content:JSON.stringify({verdict:first?"FAIL":"PASS",decision:first?"BLOCKED":"DONE",claims:PLANNING_DELIVERABLE_FIELDS.design.map(k=>({type:"INFERENCE",statement:"SECTION "+k+": "+(first?"Missing explicit verification and error handling.":"Revised section specifies verification and error handling."),evidence_refs:[a.deliverable_ref,a.request_ref]}))})};
 }};
 const w=createWorkflow({aiCore,authority,repoPolicy:policy,runtimeEvidence:new RuntimeEvidenceStore(runtimeRoot)});
 const node=(task_id,kind,role,paths=[],depends_on=[])=>({task_id,kind,role,paths,depends_on,deliverable:task_id==="source"?"Inspect a.js":task_id,verification:"Inventory and verification",acceptance_ids:["inventory"]});
 const graph=[...(direct?[]:[node("source","research","code_scout",["a.js"])]),node("design","design","researcher",[],direct?[]:["source"]),node("review","review","local_reviewer",[],["design"]),...(conflict?[node("other_review","review","local_reviewer",[],["design"])]:[])];
 const plan={disposition:"PLAN",expected_decision:"Design inventory",action_plan:["Read","Design","Review"],model_selection:{roles:direct?["researcher","local_reviewer"]:["code_scout","researcher","local_reviewer"],policy:"read-only",work_graph:graph},tool_selection:"source",correction:"revise from review",verification:"independent review",completion_criteria:"complete design",evidence_refs:[],unknowns:[]};
 const opts={chatOrigin:{chat_id:randomUUID(),turn_id:randomUUID()},commandMode:"QWEN_ONLY",researchRoles:plan.model_selection.roles,commandPlan:{case_id:"chat_dev_0123456789abcdef",planning_deadline_at:null,candidate:plan,graph_execution:"READ_ONLY_V1"}};
 const accepted=await w.startAnalysis({repo,rawRequest,executionProfile:"PERSONAL_DEVELOPMENT"},opts);
 for(let i=0;i<500;i++){const st=w.status(accepted.run_id);if(["DONE","BLOCKED"].includes(st.durable.job_status)&&!st.durable.active_in_process)break;await new Promise(r=>setTimeout(r,10));}
 if(researchRecovery==="field"){
  const blocked=w.status(accepted.run_id);assert.equal(blocked.durable.job_status,"BLOCKED",JSON.stringify(blocked.durable));assert.equal(generations,0);assert.equal(replans,1);
  const state=authority.loadDurable(accepted.run_id).state;
  const recovery={expected_generation:state.generation,expected_step:"FINAL_ANALYSIS",failure_code:"PLANNING_DELIVERABLE_UNVERIFIED"};
  await assert.rejects(w.resumeAnalysis({runId:accepted.run_id,recovery}),/BLOCKED_RECOVERY_EVIDENCE_DENIED/);
  const field={directive_id:"planning_clarify",expected_generation:state.generation,task_id:"design",instruction:"Use the alternate source inspection for the same inventory design."};
  await assert.rejects(w.resumeAnalysis({runId:accepted.run_id,field_directive:field}),/FIELD_DIRECTIVE_NOT_AUTHORIZED/);
  await w.resumeAnalysis({runId:accepted.run_id,field_directive:field},{fieldDirectiveSource:"PERSONAL_LOOPBACK"});
  const current=authority.loadDurable(accepted.run_id);
  await w.resumeAnalysis({runId:accepted.run_id,recovery:{...recovery,expected_step:current.manifest.workflow_cursor.step_id,expected_generation:current.state.generation}});
  for(let i=0;i<500;i++){const st=w.status(accepted.run_id);if(["DONE","BLOCKED"].includes(st.durable.job_status)&&!st.durable.active_in_process)break;await new Promise(r=>setTimeout(r,10));}
 }
 const st=w.status(accepted.run_id),r=st.read_only_research;
 if(advisoryLoss){
  console.log("C22_ADVISORY_LOSS",JSON.stringify({mode:advisoryLoss,run:st.run_id,job:st.durable.job_status,nativePosts,generations,arbitrations,loss:advisoryLossInjected,lowerResult:advisoryResultRef!==null,pending:r?.pending_reconciliation,planningComplete:r?.planning_completion?.complete}));
  assert.equal(advisoryLossInjected,1);assert.deepEqual(nativeErrors,[]);assert.equal(nativePosts,1);assert.equal(arbitrations,1);
  const current=authority.loadDurable(accepted.run_id);assert.equal(current.manifest.workflow_input_refs.analysis_input,originalInputRef);assert.equal(current.state.execution_epoch,originalEpoch);
  if(advisoryLoss==="unknown-result"){assert.equal(generations,1);assert.notEqual(r?.planning_completion?.complete,true);assert.equal(adviceSeen,null);const refs=current.manifest.workflow_input_refs;assert.equal(Object.entries(refs).filter(([k,ref])=>k.startsWith("graph_command_")&&authority.readDurableRecord(ref).payload.status==="DISPATCHED").length,1);assert.equal(calls.filter(x=>x==="review").length,2);assert.equal((await w.startAnalysis({repo,rawRequest,executionProfile:"PERSONAL_DEVELOPMENT"},opts)).run_id,accepted.run_id);assert.equal(nativePosts,1);return;}
  assert.deepEqual(authority.readDurableRecord(advisoryResultRef),advisoryResult);
  if(advisoryLoss==="stored-result-planning-unknown"){
   assert.equal(planningLossInjected,1);assert.equal(generations,2);assert.equal(calls.filter(x=>x==="review").length,2);assert.notEqual(r?.planning_completion?.complete,true);
   assert.equal(adviceSeen?.state,"ARBITRATION_UNRESOLVED");
   assert.equal((await w.startAnalysis({repo,rawRequest,executionProfile:"PERSONAL_DEVELOPMENT"},opts)).run_id,accepted.run_id);assert.equal(nativePosts,1);assert.equal(generations,2);return;
  }
  assert.equal(calls.filter(x=>x==="review").length,4);assert.equal(artifactRefs.length,4);assert.equal(artifactRefs[0],artifactRefs[1]);assert.equal(artifactRefs[2],artifactRefs[3]);assert.notEqual(artifactRefs[0],artifactRefs[2]);
 }
 if(nativeUnresolved){assert.deepEqual(nativeErrors,[]);assert.equal(nativePosts,1);assert.equal(adviceSeen?.state,"ARBITRATION_UNRESOLVED");assert.deepEqual(adviceSeen?.unresolved_advice?.missing_observations,[missingObservation]);}
 if(researchRecovery){
  assert.equal(st.durable.job_status,"DONE",JSON.stringify(st.durable));assert.equal(r?.planning_completion?.complete,true,JSON.stringify(r));
  assert.equal(replans,researchRecovery==="field"?2:1);assert.equal(generations,1);assert.equal(r.patch_applied,false);assert.equal(r.pending_reconciliation,false);
  assert.equal(r.graph_results.some(x=>x.task_id==="source"),false);assert.equal(r.graph_results.find(x=>x.task_id==="source_more").status,"RESULT");
  assert.equal((await w.startAnalysis({repo,rawRequest,executionProfile:"PERSONAL_DEVELOPMENT"},opts)).run_id,accepted.run_id);assert.equal(generations,1);return;
 }
 assert.equal(st.durable.job_status,unchanged?"BLOCKED":"DONE",JSON.stringify(st.durable));assert.equal(r?.planning_completion?.complete,!unchanged,JSON.stringify(r));
 if(unchanged||nativePositive){
  const measured={calls:[...calls],nativePosts,generations,arbitrations};
  const artifact=await require("./fixtures/retained-graph-mcp.cjs").assertRetainedGraphMcp({workflow:w,authority,runId:accepted.run_id,root,runtimeRoot,expectedComplete:!unchanged,expectedCapability:"design"});
  if(nativePositive){assert.equal(artifact.payload.planning_deliverable.deliverable_ref,r.planning_deliverable.deliverable_ref);assert.deepEqual(artifact.payload.planning_correction_history,r.planning_correction_history);}
  assert.deepEqual({calls,nativePosts,generations,arbitrations},measured);
 }
 if(nativeUnresolved){
  assert.deepEqual(nativeErrors,[]);assert.equal(nativePosts,1);
  const refs=authority.loadDurable(accepted.run_id).manifest.workflow_input_refs;
  const outcomes=Object.entries(refs).filter(([key])=>key.startsWith("graph_work_consult_")).map(([,ref])=>authority.readDurableRecord(ref).payload).filter(x=>x.outcome?.state==="ARBITRATION_UNRESOLVED");
  assert.equal(outcomes.length,1);assert.deepEqual(outcomes[0].outcome.unresolved_advice.missing_observations,[missingObservation]);assert.equal(outcomes[0].outcome.unresolved_advice.execution_authority,"NONE");
  const {assertSavedAdvisoryOutcome}=require("../control/advisory-evidence.js");const stored=outcomes[0],ids=nativeResult.evidence_refs;
  assert.deepEqual(assertSavedAdvisoryOutcome(stored,stored.binding,ids),stored.outcome);
  const bad=structuredClone(stored);bad.outcome.unresolved_advice.missing_observations=["unregistered replacement"];
  assert.throws(()=>assertSavedAdvisoryOutcome(bad,stored.binding,ids),/HYPOTHESIS_CONSULT_ARBITRATION_RECEIPT_MISMATCH/);
  assert.equal((await w.startAnalysis({repo,rawRequest,executionProfile:"PERSONAL_DEVELOPMENT"},opts)).run_id,accepted.run_id);assert.equal(nativePosts,1);
 }
 if(nativePositive){
  assert.deepEqual(nativeErrors,[]);assert.equal(nativePosts,1);assert.equal(adviceSeen?.state,"ARBITRATED");
  assert.equal(adviceSeen.advisory_model_receipt.reported_model_id,require("../roles.js").PERSONAL_MODEL_IDS.dasd4b);
  assert.equal(calls.filter(x=>x==="review").length,4);assert.equal(artifactRefs[0],artifactRefs[1]);assert.equal(artifactRefs[2],artifactRefs[3]);assert.notEqual(artifactRefs[0],artifactRefs[2]);
  const refs=authority.loadDurable(accepted.run_id).manifest.workflow_input_refs;
  const outcomes=Object.entries(refs).filter(([key])=>key.startsWith("graph_work_consult_")).map(([,ref])=>authority.readDurableRecord(ref).payload).filter(x=>x.outcome?.state==="ARBITRATED");
  assert.equal(outcomes.length,1);assert.deepEqual(outcomes[0].outcome.arbitration,nativeResult);
  const {assertSavedAdvisoryOutcome}=require("../control/advisory-evidence.js");
  assert.deepEqual(assertSavedAdvisoryOutcome(outcomes[0],outcomes[0].binding,nativeResult.evidence_refs,advisoryAssignedTask),outcomes[0].outcome);
  assert.equal((await w.startAnalysis({repo,rawRequest,executionProfile:"PERSONAL_DEVELOPMENT"},opts)).run_id,accepted.run_id);assert.equal(nativePosts,1);assert.equal(generations,2);
  console.log("B30_DASD_POSITIVE",JSON.stringify({run:accepted.run_id,nativePosts,arbitrations,generations,reviews:calls.filter(x=>x==="review").length,planningComplete:r.planning_completion.complete,physical_qualification:adviceSeen.advisory_model_receipt.physical_qualification,patch_applied:r.patch_applied}));
 }
 if(conflict){assert.equal(consultations,direct?0:1);assert.equal(arbitrations,1);if(direct)assert.equal(consultReads,0);else assert.ok(consultReads>=1);assert.equal(generations,2);assert.equal(r.planning_correction_history.length,1);assert.equal(r.patch_applied,false);return;}
 assert.equal(r.planning_correction_history.length,1);assert.equal(r.patch_applied,false);assert.equal(r.pending_reconciliation,false);assert.equal(generations,2);assert.equal(sourceCalls,2);
 assert.deepEqual(calls,unchanged?["source","design","review","design"]:["source","design","review","design","review"]);
 if(!unchanged){assert.notEqual(artifactRefs[0],artifactRefs[1]);assert.equal(r.planning_deliverable.deliverable_ref,artifactRefs[1]);}
 assert.equal((await w.startAnalysis({repo,rawRequest,executionProfile:"PERSONAL_DEVELOPMENT"},opts)).run_id,accepted.run_id);assert.equal(generations,2);
});


test("restarted independent chat candidate continuation is active on the same durable DONE run",async t=>{
 const {DurableWriterLock}=require("../../orchestrator/durable-writer-lock.js");
 const {DurableFileIO}=require("../../orchestrator/durable-file-io.js");
 const {RuntimeEvidenceStore}=require("../runtime-evidence.js");
 const crypto=require("node:crypto"),root=fs.mkdtempSync(path.join(os.tmpdir(),"dq-explicit-patch-scope-"));
 const repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");initializeRepo(repo);fs.mkdirSync(runtimeRoot,{mode:0o700});
 fs.writeFileSync(path.join(repo,"b.js"),"module.exports=0;\n");
 const lock=DurableWriterLock.acquire({root:path.join(runtimeRoot,"durable")});
 t.after(()=>{lock.close();fs.rmSync(root,{recursive:true,force:true});});
 const policy=new RepoPolicy({workspaceRoot:root}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:new DurableFileIO({writerLock:lock})});
 const patchService=new PatchService({runtimeRoot,repoPolicy:policy}),runtimeEvidence=new RuntimeEvidenceStore(runtimeRoot);
 const calls=[],checked=[];
 let mode="supported";
 let unblock,entered;const gate=new Promise(r=>unblock=r),called=new Promise(r=>entered=r);
 const aiCore={local_role_route_binding:"a".repeat(64),commandModelStatus:()=>({configured_models:["qwen35","coder"]}),call:async()=>assert.fail("legacy route"),callRoleModel:async(role,model,opts)=>{
  calls.push(role);
  assert.equal(model,["code_scout","patch_engineer"].includes(role)?"coder":"qwen35");
  const p=JSON.parse(opts.user);
  let content;
  if(role==="code_scout")content={relevant_files:[],call_path:[],contract_mismatch:null,excluded_files:mode==="excluded"?["a.js"]:[],unknowns:[]};
  else if(role==="causal_scout")content={claims:[{type:"UNKNOWN",statement:"No extra causal observation"}]};
  else if(role==="researcher")content={research_status:"INSUFFICIENT_EVIDENCE",answer:"No additional evidence",evidence_refs:[],rejected_source_refs:[],contradictions:[],bound_version:"test/v1"};
  else if(role==="diagnoser"){
   const source=p.localEvidence.find(r=>r.payload?.kind==="initial_source"&&r.payload.value?.path==="a.js");
   assert.ok(source);
   const refs=mode==="unsupported"?[p.localEvidence.find(r=>r.payload?.kind==="fixture_observation").evidence_id]:[source.evidence_id];
   content={diagnosis_status:"HYPOTHESES_RETAINED",hypotheses:[{id:"H1",status:"HYPOTHESIS",statement:"The module exports the wrong value",evidence_refs:refs,counter_evidence_refs:[],falsification_condition:"Observe the requested value in the original source"}],confirmed_root_cause:null,unsupported_claims:[]};
  }else if(role==="patch_engineer"){entered();await gate;content={operations:[{type:"replace",path:"a.js",old:"42",new:"43"}],summary:"Correct exported value"};}
  else assert.fail("unexpected role "+role);
  return {content:JSON.stringify(content)};
 }};
 const options={authority,repoPolicy:policy,aiCore,patchService,runtimeEvidence,
   externalReview:{hypothesis:async()=>({provider:"fixture",json:{verdict:"PASS"}})},
   sandboxVerification:{collect:async()=>({status:"FINAL_INVALID",checks:[]}),collectCandidate:async candidate=>{
    checked.push(candidate.id);
    return {status:"FINAL_VALID",checks:[],patch_candidate_id:candidate.id,patch_candidate_hash:candidate.candidate_hash};
   }}};
 const w=createWorkflow(options);
 const commit=authority.commitDurable.bind(authority);let cut=false;
 authority.commitDurable=async arg=>{if(arg.manifestPatch?.workflow_input_refs?.chat_patch_intent&&!cut){cut=true;throw Error("FIXTURE_PRE_DISPATCH_STOP");}return commit(arg);};
 const fullRoles=["code_scout","causal_scout","researcher","diagnoser","local_reviewer","patch_engineer"];
 const rawRequest="Correct a.js to export 43",origin={chat_id:crypto.randomUUID(),turn_id:crypto.randomUUID()};
 const candidate={disposition:"PLAN",expected_decision:"repair",action_plan:["inspect","repair","verify"],model_selection:{roles:fullRoles,policy:"necessary"},tool_selection:"existing",correction:"candidate only",verification:"Sandbox",completion_criteria:"verified and approved",evidence_refs:[],unknowns:[]};
 const internal={chatOrigin:origin,commandMode:"QWEN_ONLY",commandPlan:{case_id:"chat_dev_0123456789abcdef",planning_deadline_at:Date.now()+60000,candidate}};
 const input={repo,rawRequest,localEvidence:[{kind:"fixture_observation",value:"A user reports a wrong value"}],executionProfile:"QWEN_CODER"};
 const accepted=await w.startAnalysis(input,internal),runId=accepted.run_id;
 for(let i=0;i<400;i++){const st=w.status(runId);if(st.durable.job_status==="DONE"&&!st.durable.active_in_process)break;await new Promise(r=>setTimeout(r,10));}
 assert.equal(cut,true);assert.equal(w.status(runId).durable.job_status,"DONE");assert.equal(w.status(runId).state,"RESOLVING");assert.equal(calls.filter(x=>x==="patch_engineer").length,0);
 assert.equal(authority.loadDurable(runId).manifest.workflow_input_refs.chat_patch_intent,undefined);
 authority.commitDurable=commit;
 const restarted=createWorkflow(options),{createServer}=require("../http.js"),{once}=require("node:events");
 const server=createServer({workflow:restarted});server.listen(0,"127.0.0.1");await once(server,"listening");
 const read=async()=>{const response=await fetch("http://127.0.0.1:"+server.address().port+"/v1/status/"+runId);assert.equal(response.status,200);return response.json();};
 let observed;
 try{
   const recovery=await restarted.recoverStartup({awaitCompletion:false});
   assert.deepEqual(recovery.chat_patch_continuations,[runId]);
   await Promise.race([called,new Promise((_,reject)=>setTimeout(()=>reject(Error("FIXTURE_PATCH_CALLBACK_TIMEOUT")),3000))]);
   observed=await read();
   assert.equal(observed.run_id,runId);assert.equal(observed.durable.job_status,"DONE");assert.equal(observed.state,"RESOLVING");
   assert.equal(observed.chat_execution.patch_continuation.status,"CANDIDATE_GENERATING");
   const duplicate=restarted.continueChatPatch(runId);unblock();const result=await duplicate;
   assert.equal(result.status,"WAITING_APPROVAL");assert.equal(result.patch_applied,false);
   const settled=await read();assert.equal(settled.run_id,runId);assert.equal(settled.state,"WAITING_APPROVAL");assert.equal(settled.durable.job_status,"DONE");assert.equal(settled.durable.active_in_process,false);
   assert.deepEqual(await restarted.continueChatPatch(runId),result);
   assert.equal(calls.filter(x=>x==="patch_engineer").length,1);assert.equal(checked.length,1);
   assert.equal(fs.readFileSync(path.join(repo,"a.js"),"utf8"),"module.exports=42;\n");
 }finally{unblock();await restarted.continueChatPatch(runId).catch(()=>{});await new Promise(r=>server.close(r));}
 console.log("observed same Run durable DONE while candidate owner active:",observed.durable.active_in_process);
 assert.equal(observed.durable.active_in_process,true);
});

for(const phase of ["BEFORE_REVIEW","AFTER_REVIEW","STABLE"])test("read-only research revision refusal records only exact snapshot and phase "+phase,async t=>{
 const {DurableWriterLock}=require("../../orchestrator/durable-writer-lock.js"),{DurableFileIO}=require("../../orchestrator/durable-file-io.js");
 const {repositorySnapshotId}=require("../control/repository-snapshot.js"),{execFileSync}=require("node:child_process"),{randomUUID}=require("node:crypto");
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"research-revision-check-")),repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");
 initializeRepo(repo);fs.mkdirSync(runtimeRoot,{mode:0o700});
 const git=(...args)=>execFileSync("git",["-C",repo,...args],{stdio:["ignore","pipe","pipe"]});
 git("init","-q");git("add","a.js");git("-c","user.name=Fixture","-c","user.email=fixture@example.invalid","commit","-qm","initial");
 const expected=repositorySnapshotId(repo),lock=DurableWriterLock.acquire({root:path.join(runtimeRoot,"durable")});
 t.after(()=>{lock.close();fs.rmSync(root,{recursive:true,force:true});});
 const policy=new RepoPolicy({workspaceRoot:root}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:new DurableFileIO({writerLock:lock})});
 const calls=[],events=[],mutate=()=>fs.writeFileSync(path.join(repo,"a.js"),"module.exports=43;\n");
 const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",planning_model:"deepseek4b",local_role_route_binding:"a".repeat(64),commandModelStatus:()=>({configured_models:["deepseek4b","qwen38","mimo9b","dasd4b"]}),call:async()=>assert.fail("legacy route"),callRoleModel:async(role,model)=>{
   calls.push(role);assert.equal(model,"qwen38");
   if(role==="researcher")return{content:JSON.stringify({research_status:"INSUFFICIENT_EVIDENCE",answer:"Source evidence insufficient",evidence_refs:[],rejected_source_refs:[],contradictions:[],bound_version:"test/v1"})};
   assert.equal(role,"local_reviewer");if(phase==="AFTER_REVIEW")mutate();return{content:JSON.stringify({verdict:"INSUFFICIENT_EVIDENCE",decision:"INSUFFICIENT_EVIDENCE",claims:[]})};
 }};
 const workflow=createWorkflow({aiCore,authority,repoPolicy:policy,runtimeEvidence:{write:(runId,type,payload)=>events.push({runId,type,payload})},recoveryHooks:{afterResearcherWorkUnit:async({unit})=>{if(unit.work_unit_id==="researcher.E"&&phase==="BEFORE_REVIEW")mutate();}}});
 const roles=["researcher","local_reviewer"],plan={disposition:"PLAN",expected_decision:"Read source",action_plan:["Research","Review"],model_selection:{roles,policy:"read only"},tool_selection:"source.read",correction:"none",verification:"evidence",completion_criteria:"source facts",evidence_refs:[],unknowns:[]};
 const input={repo,rawRequest:"Read a.js and independently review; no changes.",executionProfile:"PERSONAL_DEVELOPMENT"};
 const opts={chatOrigin:{chat_id:randomUUID(),turn_id:randomUUID()},commandMode:"QWEN_ONLY",researchRoles:roles,commandPlan:{case_id:"chat_dev_0123456789abcdef",planning_deadline_at:null,candidate:plan}};
 const accepted=await workflow.startAnalysis(input,opts);
 for(let i=0;i<400;i++){const st=workflow.status(accepted.run_id);if(["DONE","BLOCKED"].includes(st.durable.job_status)&&!st.durable.active_in_process)break;await new Promise(r=>setTimeout(r,10));}
 const st=workflow.status(accepted.run_id);
 if(phase==="STABLE"){
   assert.equal(st.durable.job_status,"DONE",JSON.stringify(st.durable));assert.ok(st.read_only_research);assert.deepEqual(calls,["researcher",...roles]);assert.equal(repositorySnapshotId(repo),expected);return;
 }
 assert.equal(st.durable.job_status,"BLOCKED",JSON.stringify(st.durable));assert.equal(st.read_only_research,undefined);
 assert.deepEqual(calls,phase==="BEFORE_REVIEW"?["researcher","researcher"]:["researcher",...roles]);
 const observed=repositorySnapshotId(repo);assert.notEqual(observed,expected);
 const failure=st.durable.last_execution_failure;assert.equal(failure.code,"READ_ONLY_RESEARCH_REPO_MISMATCH");
 assert.equal(failure.research_repository_revision_phase,phase);
 assert.deepEqual(failure.repository_revision_gate,{schema:"debugai.repository-revision-gate/v1",status:"BLOCKED",reason:"REPOSITORY_REVISION_MISMATCH",expected_snapshot_id:expected,current_snapshot_id:observed});
 assert.deepEqual(events.find(e=>e.type==="execution_failure").payload.repository_revision_gate,failure.repository_revision_gate);
 const prior=[...calls];assert.equal((await workflow.startAnalysis(input,opts)).run_id,accepted.run_id);await workflow.recoverStartup({awaitCompletion:true});assert.deepEqual(calls,prior);
});
