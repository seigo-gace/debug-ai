"use strict";

const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");

const {createServer}=require("../http.js");
const {createWorkflow}=require("../workflow.js");
const {RepoPolicy}=require("../repo-policy.js");
const {RunAuthority}=require("../run-authority.js");
const {RuntimeEvidenceStore}=require("../runtime-evidence.js");
const {createSandboxVerificationLane}=require("../control/sandbox-verification.js");
const {snapshotInventory}=require("../control/sandbox-runtime.js");

function fixture(scripts={lint:"node --check value.js",test:"node --test value.test.cjs",build:"node --check value.js"}){
  const workspace=fs.mkdtempSync(path.join(os.tmpdir(),"debugai-verify-workspace-")),repo=path.join(workspace,"repo"),runtimeRoot=path.join(workspace,"runtime");
  fs.mkdirSync(repo);fs.writeFileSync(path.join(repo,"value.js"),"module.exports=2;\n");fs.writeFileSync(path.join(repo,"value.test.cjs"),'const test=require("node:test"),assert=require("node:assert/strict");test("value",()=>assert.equal(require("./value.js"),2));\n');fs.writeFileSync(path.join(repo,"package.json"),JSON.stringify({name:"verify-fixture",private:true,scripts}));
  return{workspace,repo,runtimeRoot,cleanup:()=>fs.rmSync(workspace,{recursive:true,force:true})};
}

function workflowFor(f,{failedAction=null,timedOutAction=null,stdoutByAction={},aiCall=null,onSandboxWait=null,personal=false}={}){
  const prepared=[];
  const sandboxVerification=createSandboxVerificationLane({
    jobRoot:"/sandbox-jobs",
    prepare(input){const job={job_id:`JOB_${prepared.length+1}`,request:{source_snapshot:{manifest:snapshotInventory(input.sourceRepo,{requiredPaths:input.requiredPaths})}}};prepared.push({...input,job});return job;},
    async wait({jobId}){const action=prepared[Number(jobId.slice(4))-1].action,pass=action!==failedAction&&action!==timedOutAction;if(onSandboxWait)await onSandboxWait(action);return{schema:"debugai.sandbox-result/v1",job_id:jobId,action,snapshot:prepared[Number(jobId.slice(4))-1].job.request.source_snapshot,snapshot_qualification:"MATERIALIZED_ENTRIES_MATCH",command:`fixture:${action}`,code:pass?0:1,pass,timed_out:action===timedOutAction,duration_ms:4,stdout:stdoutByAction[action]??(pass?"ok":""),stderr:pass?"":"failed",isolation:{backend:"sidecar+landlock+seccomp",network:"DENY",workspace_mount:"ABSENT",secret_mounts:"ABSENT",docker_socket:"ABSENT"}};}
  });
  const repoPolicy=new RepoPolicy({workspaceRoot:f.workspace,allowlist:"repo"}),authority=new RunAuthority({runtimeRoot:f.runtimeRoot,repoPolicy}),runtimeEvidence=new RuntimeEvidenceStore(path.join(f.runtimeRoot,"evidence"));let patchCalls=0;
  const workflow=createWorkflow({aiCore:{...(personal?{active_role_profile:"PERSONAL_DEVELOPMENT"}:{}),call:async(role,options)=>{assert.equal(role,"local_reviewer");if(aiCall)return aiCall(role,options);return{content:JSON.stringify({verdict:"PASS",decision:"DONE",claims:[]})};}},sandboxVerification,repoPolicy,authority,runtimeEvidence,patchService:{create(){patchCalls++;throw new Error("PATCH_CREATE_FORBIDDEN");},apply(){patchCalls++;throw new Error("PATCH_APPLY_FORBIDDEN");}}});
  return{workflow,authority,runtimeEvidence,prepared,getPatchCalls:()=>patchCalls};
}

test("POST /v1/verify runs sandbox checks and Local Reviewer without mutating or applying",async t=>{
  const f=fixture();t.after(f.cleanup);const h=workflowFor(f),before=fs.readFileSync(path.join(f.repo,"value.js"));const server=createServer({workflow:h.workflow});await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
  const response=await fetch(`http://127.0.0.1:${server.address().port}/v1/verify`,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({repo:f.repo,selectedPaths:["value.js"],changeScope:["verify current implementation"],task:"check value behavior"})});
  assert.equal(response.status,200);const result=await response.json();assert.equal(result.schema,"debugai.verify-result/v1");assert.equal(result.read_only,true);assert.equal(result.patch_applied,false);assert.equal(result.verdict,"PASS");assert.deepEqual(result.deterministic_verification.checks.map(x=>x.name),["sandbox:lint","sandbox:test","sandbox:build"]);assert.equal(result.test_inventory.checks.find(x=>x.name==="test").configured,true);assert.deepEqual(result.scope.files.map(x=>x.path),["value.js"]);assert.equal(result.invariants.pass,true);assert.equal(result.local_review.verdict,"PASS");assert.equal(h.getPatchCalls(),0);assert.deepEqual(fs.readFileSync(path.join(f.repo,"value.js")),before);
});

test("read-only verify returns FAIL for deterministic failure and INSUFFICIENT_EVIDENCE without checks",async t=>{
  const failed=fixture();t.after(failed.cleanup);const failHarness=workflowFor(failed,{failedAction:"package.test"});const fail=await failHarness.workflow.verifyReadOnly({repo:failed.repo,selectedPaths:["value.js"]});assert.equal(fail.verdict,"FAIL");assert.equal(fail.patch_applied,false);
  const empty=fixture({start:"node value.js"});t.after(empty.cleanup);const emptyHarness=workflowFor(empty);const insufficient=await emptyHarness.workflow.verifyReadOnly({repo:empty.repo});assert.equal(insufficient.verdict,"INSUFFICIENT_EVIDENCE");assert.equal(insufficient.patch_applied,false);assert.equal(emptyHarness.getPatchCalls(),0);
});

test("read-only verify compacts successful command output only for Local Reviewer input",async t=>{
  const f=fixture();t.after(f.cleanup);const fullOutput="PASS_CASE_OUTPUT\n".repeat(4000);let invocation=null;
  const h=workflowFor(f,{stdoutByAction:{"package.test":fullOutput},aiCall:async(_role,options)=>{invocation=options;return{content:JSON.stringify({verdict:"PASS",decision:"DONE",claims:[]})};}});
  const result=await h.workflow.verifyReadOnly({repo:f.repo});assert.equal(result.verdict,"PASS");assert.equal(result.deterministic_verification.checks.find(x=>x.name==="sandbox:test").stdout,fullOutput);
  assert.ok(invocation);assert.ok(Buffer.byteLength(invocation.user,"utf8")<12000);assert.equal(invocation.user.includes(fullOutput),false);
  const evidence=JSON.parse(invocation.user).verification_evidence;const testCheck=evidence.find(x=>x.payload?.name==="sandbox:test").payload;
  assert.equal(testCheck.stdout.bytes,Buffer.byteLength(fullOutput));assert.match(testCheck.stdout.sha256,/^[a-f0-9]{64}$/);assert.equal(testCheck.stdout.excerpt,null);
});

test("read-only verification rejects selected and unselected source mutations even with passing checks",async t=>{
  for(const selectedPaths of [[],["value.js"]]){
    const f=fixture();t.after(f.cleanup);let reviews=0;
    const h=workflowFor(f,{onSandboxWait:async action=>{if(action==="package.test")fs.writeFileSync(path.join(f.repo,"added-source.js"),"module.exports=3;");},
      aiCall:async()=>{reviews++;return{content:JSON.stringify({verdict:"PASS",decision:"DONE",claims:[]})};}});
    const result=await h.workflow.verifyReadOnly({repo:f.repo,selectedPaths});
    assert.equal(result.verdict,"FAIL");assert.equal(result.invariants.pass,false);
    assert.ok(result.invariants.failures.includes("SOURCE_TREE_MUTATED"));assert.equal(reviews,0);
    assert.equal(result.patch_applied,false);assert.equal(h.getPatchCalls(),0);
  }
});
test("read-only verification checks source again after reviewer and retains deterministic failure",async t=>{
  const f=fixture();t.after(f.cleanup);
  const h=workflowFor(f,{aiCall:async()=>{fs.unlinkSync(path.join(f.repo,"value.js"));return{content:JSON.stringify({verdict:"PASS",decision:"DONE",claims:[]})};}});
  const result=await h.workflow.verifyReadOnly({repo:f.repo,selectedPaths:["value.js"]});
  assert.equal(result.local_review.verdict,"PASS");assert.equal(result.verdict,"FAIL");
  assert.equal(result.invariants.pass,false);assert.ok(result.invariants.failures.includes("SOURCE_TREE_MUTATED"));
  assert.ok(result.invariants.failures.includes("SOURCE_READBACK_UNAVAILABLE:value.js"));assert.equal(h.getPatchCalls(),0);
});
test("status and inspect expose only the existing authority checkpoint and scrubbed runtime artifacts",async t=>{
  const f=fixture();t.after(f.cleanup);const h=workflowFor(f);const run=h.authority.start({rawRequest:"inspect fixture",repo:f.repo,projectId:"fixture"});h.runtimeEvidence.write(run.run_id,"analysis",{state:"HYPOTHESIS_APPROVED",api_key:"must-not-leak"});
  h.runtimeEvidence.write(run.run_id,"candidate_verification",{status:"FINAL_INVALID",patch_candidate_id:"fixture"});
  const status=h.workflow.status(run.run_id);assert.equal(status.run_id,run.run_id);assert.equal(status.state,"RECEIVED");
  const inspection=h.workflow.inspect(run.run_id);assert.equal(inspection.run.run_id,run.run_id);assert.equal(inspection.artifacts.analysis.payload.state,"HYPOTHESIS_APPROVED");assert.equal(inspection.artifacts.analysis.payload.api_key,"[REDACTED]");assert.equal(inspection.artifacts.candidate_verification.payload.status,"FINAL_INVALID");assert.throws(()=>h.workflow.inspect("../escape"),/RUN_ID_INVALID|RUN_NOT_FOUND/);
});

test("independent review cannot fall back to an unbound legacy route",async t=>{
  const f=fixture();t.after(f.cleanup);const h=workflowFor(f);const run=h.authority.start({rawRequest:"inspect fixture",repo:f.repo,projectId:"fixture"});
  await assert.rejects(h.workflow.verifyReadOnly({repo:f.repo},{reviewRunId:run.run_id}),/VERIFICATION_REVIEW_ROUTE_UNBOUND/);
  assert.equal(h.prepared.length,0);
  await assert.rejects(h.workflow.verifyReadOnly({repo:f.repo},{boundRunId:run.run_id,reviewRunId:run.run_id}),/VERIFICATION_REVIEW_BINDING_CONFLICT/);
});

test("R7 evidence coverage distinguishes actual cited checks, unsupported self-assessment and contradictory green claims",()=>{
 const {registerEvidenceList}=require("../control/evidence-registry.js"),{assessReviewerEvidenceCoverage}=require("../control/role-output-validator.js");
 const records=registerEvidenceList("LOCAL_RUNTIME",[{kind:"deterministic_sandbox_check",status:"PASS",name:"lint"},{kind:"deterministic_sandbox_check",status:"FAIL",name:"test"},{kind:"file_change_scope",value:{task:"preserve behavior"}},{kind:"isolated_candidate_change",value:{candidate_id:"patch_fixture"}}]);
 const ids=records.map(x=>x.evidence_id),review=(verdict,refs)=>({verdict,decision:"DONE",claims:refs.length?[{type:"FACT",statement:"actual evidence",evidence_refs:refs}]:[]});
 assert.equal(assessReviewerEvidenceCoverage(review("PASS",[]),records).complete,false);
 const falseGreen=assessReviewerEvidenceCoverage(review("PASS",ids),records);assert.equal(falseGreen.complete,false);assert.equal(falseGreen.deterministic_consistency,false);
 assert.equal(assessReviewerEvidenceCoverage(review("FAIL",[ids[1],ids[2],ids[3]]),records).complete,true);
 assert.equal(assessReviewerEvidenceCoverage(review("FAIL",[ids[1],ids[2]]),records).complete,false);
 assert.equal(assessReviewerEvidenceCoverage(review("FAIL",[ids[1],ids[2],ids[3],"EVI_fake"]),records).complete,false);
});
test("read-only R7 reviews existing hash-bound candidate and never applies it to baseline",async t=>{
 const f=fixture();t.after(f.cleanup);
 const {PatchService}=require("../patch-service.js"),{spawnSync}=require("node:child_process"),{prepareSandboxJob}=require("../control/sandbox-runtime.js");
 const repoPolicy=new RepoPolicy({workspaceRoot:f.workspace,allowlist:"repo"}),patchService=new PatchService({runtimeRoot:f.runtimeRoot,repoPolicy});
 const candidate=patchService.create({repo:f.repo,selectedPaths:["value.js"],task:"change return value",result:{operations:[{type:"replace",path:"value.js",old:"module.exports=2;",new:"module.exports=3;"}]}});
 const jobRoot=path.join(f.workspace,"jobs");let commands=0,reviewed=false;
 const lane=createSandboxVerificationLane({jobRoot,wait:async({jobId})=>{
  const jobDir=path.join(jobRoot,"jobs",jobId),req=JSON.parse(fs.readFileSync(path.join(jobDir,"request.json"))),cwd=path.join(jobDir,"repo");
  const args=req.action==="package.test"?["--test","value.test.cjs"]:["--check","value.js"];
  // A nested node --test must not inherit the parent runner marker: Node otherwise exits 0 without executing any tests.
   const {NODE_TEST_CONTEXT,...env}=process.env;
   const actual=spawnSync(process.execPath,args,{cwd,encoding:"utf8",env});commands++;
   assert.ifError(actual.error);assert.equal(actual.signal,null);assert.ok(Number.isInteger(actual.status));
   if(req.action==="package.test"){assert.equal(actual.status,1);assert.match(actual.stdout,/ERR_ASSERTION|AssertionError/);}
  // Real Node subprocess; mocked Sidecar transport identity for this regression.
  return {schema:"debugai.sandbox-result/v1",job_id:jobId,action:req.action,code:actual.status,pass:actual.status===0,timed_out:false,stdout:actual.stdout,stderr:actual.stderr,snapshot:req.source_snapshot,candidate_snapshot:req.candidate_snapshot,candidate_construction:"MATERIALIZED_VERIFIED",snapshot_qualification:"MATERIALIZED_ENTRIES_MATCH",isolation:{backend:"sidecar+landlock+seccomp"}};
 }});
 const workflow=createWorkflow({repoPolicy,patchService,sandboxVerification:lane,aiCore:{call:async(_role,options)=>{
  const packet=JSON.parse(options.user),evidence=packet.verification_evidence,change=evidence.find(x=>x.payload?.kind==="isolated_candidate_change"),scope=evidence.find(x=>x.payload?.kind==="file_change_scope"),failed=evidence.find(x=>x.payload?.status==="FAIL");
  assert.deepEqual(packet.requirement_input,{raw_request:scope.payload.value.task,evidence_id:scope.evidence_id});assert.equal(packet.review_reference_index[0].evidence_id,scope.evidence_id);assert.match(options.system,/historical candidate requirement_contract may be null/);
  assert.equal(change.payload.value.candidate_id,candidate.id);assert.equal(change.payload.value.candidate_hash,candidate.candidate_hash);assert.match(change.payload.value.diff,/module.exports=3/);assert.ok(failed);reviewed=true;
  return {content:JSON.stringify({verdict:"FAIL",decision:"DONE",claims:[{type:"FACT",statement:"The actual candidate fails the existing unit test.",evidence_refs:[change.evidence_id,scope.evidence_id,failed.evidence_id]}]})};
 }}});
 // A correct candidate hash is insufficient if the execution receipt is not from admitted isolation or its claimed delta is altered.
 for(const mutate of [
  r=>({...r,isolation:{backend:"unbound"}}),
  r=>({...r,snapshot_qualification:"NOT_VERIFIED"}),
  r=>({...r,pass:false}),
  r=>({...r,candidate_snapshot:{...r.candidate_snapshot,changed_paths:[]}})
 ]){
  const invalidLane=createSandboxVerificationLane({jobRoot,wait:async({jobId})=>{
   const req=JSON.parse(fs.readFileSync(path.join(jobRoot,"jobs",jobId,"request.json")));
   return mutate({schema:"debugai.sandbox-result/v1",job_id:jobId,action:req.action,code:0,pass:true,timed_out:false,snapshot:req.source_snapshot,candidate_snapshot:req.candidate_snapshot,candidate_construction:"MATERIALIZED_VERIFIED",snapshot_qualification:"MATERIALIZED_ENTRIES_MATCH",isolation:{backend:"sidecar+landlock+seccomp"}});
  }});
  await assert.rejects(()=>invalidLane.collectCandidate(candidate),/SANDBOX_CANDIDATE_RESULT_BINDING_INVALID/);
 }
 const ref={id:candidate.id,candidate_hash:candidate.candidate_hash};
 await assert.rejects(()=>workflow.verifyReadOnly({repo:f.repo,task:"review candidate",candidateRef:{...ref,candidate_hash:"0".repeat(64)}}),/REVIEW_CANDIDATE_BINDING_MISMATCH/);
 assert.equal(commands,0);
 // Exercise the public MCP -> actual existing CLI -> actual HTTP workflow
 // route. Same staged candidate, actual Node subprocess and no baseline edit.
 const {invokeDebugAITool}=await import("../../mcp/server.mjs"),server=createServer({workflow});
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const env={...process.env,DEBUGAI_URL:"http://127.0.0.1:"+server.address().port,DEBUGAI_SERVER_WORKSPACE_ROOT:f.workspace,DEBUGAI_STATE_FILE:path.join(f.workspace,"unused-session.json")};
 const request={repo:f.repo,task:"review candidate",candidate_ref:ref};
 const invalid=await invokeDebugAITool("debugai_verify",{...request,candidate_ref:{...ref,candidate_hash:"0".repeat(64)}},{env});
 assert.equal(invalid.isError,true);assert.match(JSON.parse(invalid.content[0].text).error,/REVIEW_CANDIDATE_BINDING_MISMATCH/);assert.equal(commands,0);
 const receipt=await invokeDebugAITool("debugai_verify",request,{env});
 assert.notEqual(receipt.isError,true);const envelope=JSON.parse(receipt.content[0].text);assert.equal(envelope.exit_code,2);const out=envelope.result;
 assert.ok(reviewed,`review invocation failed: ${out.local_review_error??"no reviewer receipt"}`);assert.equal(out.verdict,"FAIL");assert.equal(out.local_review.verdict,"FAIL");assert.equal(out.review_evidence.coverage.complete,true);assert.equal(out.candidate_ref.id,candidate.id);assert.ok(commands>=2);assert.equal(out.patch_applied,false);assert.equal(fs.readFileSync(path.join(f.repo,"value.js"),"utf8"),"module.exports=2;\n");
});

test("R7 selected source must be inspected and cited, not just a matching file scope",async t=>{
 const f=fixture();t.after(f.cleanup);
 const {TOOL_OBSERVATION_MARKER}=require("../control/tool-loop.js");
 const request={repo:f.repo,selectedPaths:["value.js"],task:"review value.js behavior"};
 function response(evidence,refs=[]){return {content:JSON.stringify({verdict:"PASS",decision:"DONE",claims:[{type:"FACT",statement:"The selected source and recorded checks support the review.",evidence_refs:[...evidence.filter(x=>x.payload?.kind==="file_change_scope"||x.payload?.kind==="deterministic_sandbox_check").map(x=>x.evidence_id),...refs]}]})};}
 const skipped=workflowFor(f,{aiCall:async(_role,o)=>response(JSON.parse(o.user).verification_evidence)});
 const unsupported=await skipped.workflow.verifyReadOnly(request);
 assert.equal(unsupported.review_evidence.coverage.complete,false);assert.deepEqual(unsupported.review_evidence.coverage.missing_source_paths,["value.js"]);
 const inspected=workflowFor(f,{aiCall:async(_role,o)=>{
  const [base,observations]=o.user.split(TOOL_OBSERVATION_MARKER);
  if(!observations)return {content:JSON.stringify({tool_requests:[{tool:"source.read",arguments:{path:"value.js",max_chars:1200},reason:"Inspect selected source"}]})};
  const data=JSON.parse(observations);assert.match(observations,/module.exports=2/);
  return response(JSON.parse(base).verification_evidence,data.registered_tool_evidence_ids);
 }});
 const result=await inspected.workflow.verifyReadOnly(request);
 assert.equal(result.local_review_error,null);assert.equal(result.review_evidence.coverage.complete,true);assert.deepEqual(result.review_evidence.coverage.missing_source_paths,[]);
 assert.equal(result.review_evidence.tool_records.find(x=>x.tool==="source.read").data.content,"module.exports=2;\n");
 assert.equal(result.patch_applied,false);
});
test("R7 cannot pass from a truncated selected source but accepts cited contiguous pages",async t=>{
 const f=fixture();t.after(f.cleanup);
 fs.appendFileSync(path.join(f.repo,"value.js"),"// "+"x".repeat(800)+"\n");
 const {TOOL_OBSERVATION_MARKER}=require("../control/tool-loop.js");
 const request={repo:f.repo,selectedPaths:["value.js"],task:"review value.js behavior"};
 async function run(paged){
  const w=workflowFor(f,{personal:true,aiCall:async(_role,o)=>{
   const [base,observations]=o.user.split(TOOL_OBSERVATION_MARKER);
   if(!observations)return {content:JSON.stringify({tool_requests:[{tool:"source.read",arguments:{path:"value.js",max_chars:500,offset_chars:0},reason:"Inspect source"},...(paged?[{tool:"source.read",arguments:{path:"value.js",max_chars:500,offset_chars:500},reason:"Inspect remaining source"}]:[])]})};
   const data=JSON.parse(observations),evidence=JSON.parse(base).verification_evidence;
   return {content:JSON.stringify({verdict:"PASS",decision:"DONE",claims:[{type:"FACT",statement:"Review the source and checks.",evidence_refs:[...evidence.filter(x=>["file_change_scope","deterministic_sandbox_check"].includes(x.payload?.kind)).map(x=>x.evidence_id),...data.registered_tool_evidence_ids]}]})};
  }});
  return w.workflow.verifyReadOnly(request);
 }
 const partial=await run(false);assert.equal(partial.verdict,"INSUFFICIENT_EVIDENCE");assert.equal(partial.review_evidence.coverage.complete,false);assert.deepEqual(partial.review_evidence.coverage.missing_source_paths,["value.js"]);
 const full=await run(true);assert.equal(full.local_review_error,null);assert.equal(full.verdict,"PASS");assert.equal(full.review_evidence.coverage.complete,true);assert.deepEqual(full.review_evidence.coverage.missing_source_paths,[]);
});
test("R7 plain source review resolves named files and reports missing source instead of false green",async t=>{
 const f=fixture();t.after(f.cleanup);
 const {TOOL_OBSERVATION_MARKER}=require("../control/tool-loop.js");
 function result(base,refs=[]){return {content:JSON.stringify({verdict:"PASS",decision:"DONE",claims:[{type:"FACT",statement:"Review findings",evidence_refs:[...base.verification_evidence.filter(x=>["file_change_scope","deterministic_sandbox_check"].includes(x.payload?.kind)).map(x=>x.evidence_id),...refs]}]})};}
 const skip=workflowFor(f,{personal:true,aiCall:async(_role,o)=>result(JSON.parse(o.user))});
 const unseen=await skip.workflow.verifyReadOnly({repo:f.repo,task:"Review value.js."});
 assert.equal(unseen.verdict,"INSUFFICIENT_EVIDENCE");assert.deepEqual(unseen.review_evidence.coverage.missing_source_paths,["value.js"]);
 const miss=await skip.workflow.verifyReadOnly({repo:f.repo,task:"Review missing.js"});
 assert.equal(miss.verdict,"INSUFFICIENT_EVIDENCE");assert.deepEqual(miss.scope.unavailable_paths,[{path:"missing.js",reason:"READ_FILE_NOT_FOUND"}]);
 const inspected=workflowFor(f,{personal:true,aiCall:async(_role,o)=>{
  const [base,observations]=o.user.split(TOOL_OBSERVATION_MARKER);
  if(!observations)return {content:JSON.stringify({tool_requests:[{tool:"source.read",arguments:{path:"value.js",max_chars:1200},reason:"Inspect named source"}]})};
  return result(JSON.parse(base),JSON.parse(observations).registered_tool_evidence_ids);
 }});
 const reviewed=await inspected.workflow.verifyReadOnly({repo:f.repo,task:"Review value.js."});
 assert.equal(reviewed.verdict,"PASS");assert.deepEqual(reviewed.scope.files.map(x=>x.path),["value.js"]);assert.equal(reviewed.review_evidence.coverage.complete,true);
});
test("R7 structured review reports explicitly missing files without treating the whole repository as its scope",async t=>{
 const f=fixture();t.after(f.cleanup);
 const h=workflowFor(f,{personal:true,aiCall:async(_role,o)=>{
  const records=JSON.parse(o.user).verification_evidence;
  return {content:JSON.stringify({verdict:"PASS",decision:"DONE",claims:[{type:"FACT",statement:"Recorded checks and available source inspected.",evidence_refs:records.filter(r=>["file_change_scope","deterministic_sandbox_check","initial_source"].includes(r.payload?.kind)).map(r=>r.evidence_id)}]})};
 }});
 for(const selectedPaths of [["missing.js"],["value.js","missing.js"]]){
  const out=await h.workflow.verifyReadOnly({repo:f.repo,selectedPaths,task:"Review the specified files"});
  assert.equal(out.verdict,"INSUFFICIENT_EVIDENCE");
  assert.equal(out.scope.mode,"FILES");
  assert.deepEqual(out.scope.unavailable_paths,[{path:"missing.js",reason:"READ_FILE_NOT_FOUND"}]);
  assert.deepEqual(out.scope.files.map(f=>f.path),selectedPaths.filter(p=>p!=="missing.js"));
  assert.ok(out.review_evidence.coverage.missing_source_paths.includes("missing.js"));
  assert.equal(out.patch_applied,false);
 }
 assert.equal(h.getPatchCalls(),0);
});

test("R7 timeout is not evidence of a defective implementation",async t=>{
 const f=fixture();t.after(f.cleanup);const h=workflowFor(f,{timedOutAction:"package.test"});
 const out=await h.workflow.verifyReadOnly({repo:f.repo});assert.equal(out.deterministic_verification.status,"FINAL_INVALID");
 assert.equal(out.deterministic_verification.checks.find(x=>x.check_type==="UNIT").timed_out,true);
 assert.equal(out.verdict,"INSUFFICIENT_EVIDENCE");assert.equal(out.patch_applied,false);
});

test("R7 directly supplies hash-bound complete source and repairs PASS without actual checks",async t=>{
 const f=fixture({start:"node value.js"});t.after(f.cleanup);let calls=0;
 const h=workflowFor(f,{personal:true,aiCall:async(_role,o)=>{
   calls++;
   const packet=JSON.parse(o.user.split("\n\nRUNTIME_PRIOR_REVIEW_DATA_ONLY=")[0]),records=packet.verification_evidence;
   const source=records.find(r=>r.payload?.kind==="initial_source"),inventory=records.find(r=>r.payload?.kind==="test_inventory");
   assert.equal(source.payload.value.content,"module.exports=2;\n");assert.equal(source.payload.value.truncated,false);
   assert.match(o.system,/REVIEW_SCOPE=TEST_REQUIRED; recorded verification status=NOT_CONFIGURED; executed checks=0;/);
   assert.match(o.system,/Overall PASS is unsupported/);
   assert.equal(inventory.payload.value.verification_status,"NOT_CONFIGURED");assert.equal(inventory.payload.value.executed_check_count,0);
   if(calls===2)assert.match(o.system,/REVIEW_DETERMINISTIC_CONTRADICTION/);
   return {content:JSON.stringify({verdict:calls===1?"PASS":"INSUFFICIENT_EVIDENCE",decision:"DONE",claims:[{type:"FACT",statement:"Source and test inventory inspected.",evidence_refs:[source.evidence_id,inventory.evidence_id,packet.requirement_input.evidence_id]}]})};
 }});
 const out=await h.workflow.verifyReadOnly({repo:f.repo,task:"Review value.js."});
 assert.equal(calls,2);assert.equal(h.prepared.length,0);assert.equal(out.local_review_error,null);
 assert.equal(out.local_review.verdict,"INSUFFICIENT_EVIDENCE");assert.equal(out.verdict,"INSUFFICIENT_EVIDENCE");
 assert.equal(out.review_evidence.tool_records.length,0);assert.deepEqual(out.review_evidence.coverage.missing_source_paths,[]);
 assert.equal(out.review_evidence.records.find(r=>r.payload.kind==="initial_source").payload.value.sha256,out.scope.files[0].sha256);
});


test("R7 explicit source-only review reports separate verdict without running or qualifying tests",async t=>{
 const f=fixture();t.after(f.cleanup);
 const h=workflowFor(f,{personal:true,aiCall:async(_role,o)=>{
   const packet=JSON.parse(o.user),records=packet.verification_evidence;
   assert.match(o.system,/explicitly requested SOURCE_ONLY/);
   assert.deepEqual(packet.review_target,{kind:"BASELINE_SOURCE"});
   const inventory=records.find(r=>r.payload?.kind==="test_inventory");
   assert.equal(inventory.payload.value.verification_status,"NOT_REQUESTED");
   assert.equal(inventory.payload.value.executed_check_count,0);
   const source=records.find(r=>r.payload?.kind==="initial_source");
   assert.equal(source.payload.value.content,"module.exports=2;\n");
   return {content:JSON.stringify({verdict:"PASS",decision:"DONE",claims:[{type:"FACT",statement:"The selected source exports 2. No tests were requested.",evidence_refs:[source.evidence_id,inventory.evidence_id,packet.requirement_input.evidence_id]}]})};
 }});
 const out=await h.workflow.verifyReadOnly({repo:f.repo,task:"Inspect value.js without tests",selectedPaths:["value.js"],reviewMode:"SOURCE_ONLY"});
 assert.equal(out.local_review_error,null);assert.equal(out.review_mode,"SOURCE_ONLY");assert.equal(out.source_review_verdict,"PASS");assert.deepEqual(out.review_target,{kind:"BASELINE_SOURCE"});
 assert.equal(out.verdict,"INSUFFICIENT_EVIDENCE");
 assert.deepEqual(out.deterministic_verification,{status:"NOT_REQUESTED",reason:"SOURCE_ONLY_REVIEW",checks:[]});
 assert.equal(h.prepared.length,0);assert.equal(h.getPatchCalls(),0);assert.equal(out.patch_applied,false);
});

test("R7 source-only review cannot pass from scope or inventory without actual cited source",async t=>{
 const f=fixture();t.after(f.cleanup);
 const h=workflowFor(f,{personal:true,aiCall:async(_role,o)=>{
   const records=JSON.parse(o.user).verification_evidence;
   return {content:JSON.stringify({verdict:"PASS",decision:"DONE",claims:[{type:"FACT",statement:"Review requested.",evidence_refs:records.filter(r=>["file_change_scope","test_inventory"].includes(r.payload?.kind)).map(r=>r.evidence_id)}]})};
 }});
 for(const selectedPaths of [[],["value.js"],["missing.js"]]){
   const out=await h.workflow.verifyReadOnly({repo:f.repo,task:"Review source only",selectedPaths,reviewMode:"SOURCE_ONLY"});
   assert.equal(out.source_review_verdict,"INSUFFICIENT_EVIDENCE");assert.notEqual(out.verdict,"PASS");
   assert.equal(out.review_evidence.coverage.complete,false);
 }
 assert.equal(h.prepared.length,0);assert.equal(h.getPatchCalls(),0);
});


test("R7 a raw read larger than the visible source is not complete review evidence",async t=>{
 const f=fixture();t.after(f.cleanup);fs.appendFileSync(path.join(f.repo,"value.js"),"// "+"x".repeat(3200)+"\n");
 const {TOOL_OBSERVATION_MARKER}=require("../control/tool-loop.js");
 async function run(complete){
  const h=workflowFor(f,{personal:true,aiCall:async(_role,o)=>{
   const [base,observations]=o.user.split(TOOL_OBSERVATION_MARKER);
   if(!observations)return {content:JSON.stringify({tool_requests:[{tool:"source.read",arguments:{path:"value.js",max_chars:8000}},...(complete?[{tool:"source.read",arguments:{path:"value.js",offset_chars:2400,max_chars:2400}}]:[])]})};
   const evidence=JSON.parse(base).verification_evidence,view=JSON.parse(observations);
   return {content:JSON.stringify({verdict:"PASS",decision:"DONE",claims:[{type:"FACT",statement:"Source and checks reviewed.",evidence_refs:[...evidence.filter(r=>["file_change_scope","deterministic_sandbox_check"].includes(r.payload.kind)).map(r=>r.evidence_id),...view.registered_tool_evidence_ids]}]})};
  }});return h.workflow.verifyReadOnly({repo:f.repo,selectedPaths:["value.js"],task:"Review value.js"});
 }
 assert.equal((await run(false)).verdict,"INSUFFICIENT_EVIDENCE");const full=await run(true);assert.equal(full.verdict,"PASS");assert.deepEqual(full.review_evidence.coverage.missing_source_paths,[]);
});


test("R7 personal baseline review binds the real target and preserves failed checks without inventing a candidate",async t=>{
 const f=fixture();t.after(f.cleanup);let seen=0;
 const h=workflowFor(f,{personal:true,failedAction:"package.test",aiCall:async(_role,o)=>{
  seen++;const packet=JSON.parse(o.user),records=packet.verification_evidence;
  assert.deepEqual(packet.review_target,{kind:"BASELINE_SOURCE"});
  assert.match(o.system,/REVIEW_TARGET=BASELINE_SOURCE/);
  assert.match(o.system,/No candidate patch was supplied or generated/);
  assert.match(o.system,/Compare the exact existing implementation with the requirement/);
  assert.doesNotMatch(o.system,/Compare the exact before and after expressions/);
  assert.ok(!records.some(r=>r.payload?.kind==="isolated_candidate_change"));
  const failed=records.find(r=>r.payload?.status==="FAIL"),scope=records.find(r=>r.payload?.kind==="file_change_scope");
  const initial=records.find(r=>r.payload?.kind==="initial_source");
  return {content:JSON.stringify({verdict:"FAIL",decision:"DONE",claims:[{type:"FACT",statement:"The baseline unit test failed.",evidence_refs:[failed.evidence_id,scope.evidence_id,initial.evidence_id]}]})};
 }});
 const out=await h.workflow.verifyReadOnly({repo:f.repo,selectedPaths:["value.js"],task:"Review the baseline value.js behavior"});
 assert.equal(seen,1);assert.equal(out.local_review_error,null);assert.deepEqual(out.review_target,{kind:"BASELINE_SOURCE"});
 assert.equal(out.verdict,"FAIL");assert.equal(out.patch_applied,false);assert.equal(out.candidate_ref,undefined);
 assert.equal(out.review_report.observations.find(r=>r.check_type==="UNIT").status,"FAIL");
 assert.equal(h.getPatchCalls(),0);assert.equal(fs.readFileSync(path.join(f.repo,"value.js"),"utf8"),"module.exports=2;\n");
});
