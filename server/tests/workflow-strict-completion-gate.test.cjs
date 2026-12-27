"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {createWorkflow}=require("../workflow.js");

function authorityFixture(){
  const run={run_id:"run_1",state:"WAITING_APPROVAL"};
  return {
    run,
    load(id){assert.equal(id,"run_1");return run;},
    transition(current,next){current.state=next;return current;}
  };
}
function patchFixture(repo="/repo"){
  return {
    apply(){return {
      candidate:{id:"cand_1",candidate_hash:"hash_1",repo,files:["src/a.js"],diff:"--- a/src/a.js\n+++ b/src/a.js\n+x",preconditions:[{path:"src/a.js",sha256:"before"}]},
      applied:{receipt:{schema:"patch-application/v2",transaction_id:"tx_1",candidate_id:"cand_1",candidate_hash:"hash_1",files:[{path:"src/a.js",sha256:"after"}]}},
      checks:[{name:"test",status:"PASS",configured:true,executed:true}],
      invariants:{pass:true},
      gates:[
        {name:"deterministic-retest",status:"PASS"},
        {name:"deterministic-regression",status:"PASS"},
        {name:"deterministic-invariant",status:"PASS"}
      ],
      pass:true
    };}
  };
}
function evidenceFixture(evidenceGap=false){
  const writes=[];
  return {
    writes,
    write(runId,type,payload){writes.push({runId,type,payload});return {id:`${type}_1`};},
    list(runId,{types}={}){assert.equal(runId,"run_1");return types?.includes("analysis")?[{type:"analysis",payload:{evidence_gap:evidenceGap}}]:[];}
  };
}
function aiFixture(verdict="PASS"){
  const decision=verdict==="PASS"?"DONE":verdict==="BLOCKED"?"BLOCKED":"CONTINUE";
  return {call:async role=>({content:JSON.stringify(role==="local_reviewer"?{verdict,decision,claims:[]}:{verdict:"UNKNOWN"})})};
}
function externalFixture(verdict="PASS"){
  return {final:async()=>({provider:"fixture",json:{verdict}})};
}

test("approveAndVerify reaches COMPLETE only when all strict completion runtime evidence passes",async()=>{
  const authority=authorityFixture(),runtimeEvidence=evidenceFixture(false);
  const workflow=createWorkflow({
    aiCore:aiFixture("PASS"),
    externalReview:externalFixture("PASS"),
    runtimeEvidence,
    patchService:patchFixture(),
    authority,
    repositorySnapshot:()=>"git_after"
  });
  const result=await workflow.approveAndVerify({runId:"run_1",candidateId:"cand_1",candidateHash:"hash_1",decision:"approve",repo:"/repo"});
  assert.equal(result.state,"COMPLETE");
  assert.equal(result.completion_gate.complete,true);
  assert.deepEqual(result.completion_gate.failed_requirements,[]);
  assert.equal(authority.run.state,"COMPLETE");
  assert.ok(runtimeEvidence.writes.some(x=>x.type==="completion_gate"&&x.payload.complete===true));
});

test("external final PASS cannot complete when analysis evidence has a blocking gap",async()=>{
  const authority=authorityFixture(),runtimeEvidence=evidenceFixture(true);
  const workflow=createWorkflow({
    aiCore:aiFixture("PASS"),
    externalReview:externalFixture("PASS"),
    runtimeEvidence,
    patchService:patchFixture(),
    authority,
    repositorySnapshot:()=>"git_after"
  });
  const result=await workflow.approveAndVerify({runId:"run_1",candidateId:"cand_1",candidateHash:"hash_1",decision:"approve",repo:"/repo"});
  assert.equal(result.state,"BLOCKED_COMPLETION_GATE");
  assert.equal(result.completion_gate.complete,false);
  assert.ok(result.completion_gate.failed_requirements.includes("no_blocking_evidence_gap"));
  assert.equal(authority.run.state,"BLOCKED");
});

test("repository revision drift after apply blocks COMPLETE even with both reviewers PASS",async()=>{
  const authority=authorityFixture(),runtimeEvidence=evidenceFixture(false);let snapshots=0;
  const workflow=createWorkflow({
    aiCore:aiFixture("PASS"),
    externalReview:externalFixture("PASS"),
    runtimeEvidence,
    patchService:patchFixture(),
    authority,
    repositorySnapshot:()=>++snapshots===1?"git_after":"git_changed"
  });
  const result=await workflow.approveAndVerify({runId:"run_1",candidateId:"cand_1",candidateHash:"hash_1",decision:"approve",repo:"/repo"});
  assert.equal(result.state,"BLOCKED_COMPLETION_GATE");
  assert.equal(result.completion_gate.checks.current_revision_bound,false);
  assert.ok(result.completion_gate.failed_requirements.includes("current_revision_bound"));
  assert.equal(authority.run.state,"BLOCKED");
});

for(const reason of ['LIVE_BLOCKED_FREE_TIER_UNVERIFIED','EXTERNAL_REVIEW_QUOTA_MONTH_EXHAUSTED','EXTERNAL_FREE_PROVIDERS_UNAVAILABLE','GROQ_NETWORK',null])test(`existing Local Reviewer takes over final unavailable: ${reason}`,async()=>{
  const authority=authorityFixture(),runtimeEvidence=evidenceFixture(false);
  const workflow=createWorkflow({aiCore:aiFixture('PASS'),externalReview:reason?{final:async()=>{throw Object.assign(new Error(reason),{code:reason});}}:null,runtimeEvidence,patchService:patchFixture(),authority,repositorySnapshot:()=> 'git_after'});
  const result=await workflow.approveAndVerify({runId:'run_1',candidateId:'cand_1',candidateHash:'hash_1',decision:'approve',repo:'/repo'});
  assert.equal(result.state,'COMPLETE');assert.equal(result.external_final_review,null);
  assert.equal(result.local_final_review.provider,'local_reviewer');
  assert.equal(result.local_final_review.unavailable_code,reason||'EXTERNAL_REVIEW_NOT_CONFIGURED');
  assert.ok(runtimeEvidence.writes.some(x=>x.type==='final_review_route'&&x.payload.external===null));
});
for(const error of ['EXTERNAL_PRIVACY_BLOCK','EXTERNAL_REVIEW_ENDPOINT_INVALID','unexpected-programming-error'])test(`local fallback does not swallow ${error}`,async()=>{
  const authority=authorityFixture();
  const workflow=createWorkflow({aiCore:aiFixture('PASS'),externalReview:{final:async()=>{throw Object.assign(new Error(error),{code:error});}},runtimeEvidence:evidenceFixture(false),patchService:patchFixture(),authority,repositorySnapshot:()=> 'git_after'});
  await assert.rejects(workflow.approveAndVerify({runId:'run_1',candidateId:'cand_1',candidateHash:'hash_1',decision:'approve',repo:'/repo'}),new RegExp(error));assert.notEqual(authority.run.state,'COMPLETE');
});
test('local fallback cannot bypass missing analysis evidence or revision binding',async()=>{
  const authority=authorityFixture();let n=0;
  const workflow=createWorkflow({aiCore:aiFixture('PASS'),externalReview:null,runtimeEvidence:evidenceFixture(true),patchService:patchFixture(),authority,repositorySnapshot:()=> ++n===1?'before':'after'});
  const result=await workflow.approveAndVerify({runId:'run_1',candidateId:'cand_1',candidateHash:'hash_1',decision:'approve',repo:'/repo'});
  assert.equal(result.state,'BLOCKED_COMPLETION_GATE');assert.equal(result.completion_gate.checks.no_blocking_evidence_gap,false);assert.equal(result.completion_gate.checks.current_revision_bound,false);
});

test("independent chat final proof survives a failed terminal state write without repeating apply or review",async t=>{
  const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
  const {RunAuthority}=require("../run-authority.js");
  const {DurableWriterLock}=require("../../orchestrator/durable-writer-lock.js");
  const {DurableFileIO}=require("../../orchestrator/durable-file-io.js");
  const {makeDurableWorkflowStage}=require("../control/durable-workflow-stage.js");
  const {makeDurableAnalysisInput}=require("../control/durable-workflow-input.js");
  const {contentHash}=require("../../orchestrator/durable-contracts.js");
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"dq-final-proof-")),repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");
  fs.mkdirSync(repo);fs.mkdirSync(runtimeRoot,{mode:0o700});
  const lock=DurableWriterLock.acquire({root:path.join(runtimeRoot,"durable")});
  t.after(()=>{lock.close();fs.rmSync(root,{recursive:true,force:true});});
  const authority=new RunAuthority({runtimeRoot,durableIo:new DurableFileIO({writerLock:lock})});
  const run=authority.start({rawRequest:"repair",repo,projectId:"fixture"}),runId=run.run_id;
  const request={request_id:crypto.randomUUID(),repo,request:"repair"};
  const origin={chat_id:request.request_id,turn_id:crypto.createHash("sha256").update(JSON.stringify([repo,request.request])).digest("hex").slice(0,36)};
  const input=makeDurableAnalysisInput({runId,rawRequest:"repair",chatOrigin:origin});
  await authority.initializeDurable(run,{initialAnalysisInput:input});
  for(const state of ["PARSED","CONTEXT_READY","VERIFYING","FAILED","RESOLVING","PATCH_READY","WAITING_APPROVAL"])authority.transition(run,state);
  const candidateId="cand_1",candidateHash="a".repeat(64),key=contentHash({candidateId,candidateHash}).slice(0,32);
  for(const [name,payload] of [
    ["chat_patch_intent",{repository_revision:"git_before"}],
    ["chat_patch_result",{status:"WAITING_APPROVAL",candidate_id:candidateId,candidate_hash:candidateHash,verification_status:"FINAL_VALID"}],
    ["chat_approval_"+key,{candidate_id:candidateId,candidate_hash:candidateHash,origin,repository_revision:"git_before"}]
  ]){
    const made=makeDurableWorkflowStage({runId,key:name,payload});
    await authority.commitDurable({runId,manifestPatch:{workflow_input_refs:{[name]:made.path}},immutableRecords:[{path:made.path,record:made.record}]});
  }
  let applies=0,reviews=0,external=0;
  const patchService={apply(){applies++;const out=patchFixture(repo).apply();out.candidate.candidate_hash=candidateHash;out.applied.receipt.candidate_hash=candidateHash;return out;}};
  const runtimeEvidence={write(){},list(_id,{types}={}){return types?.includes("analysis")?[{type:"analysis",payload:{evidence_gap:false}}]:[];}};
  const aiCore={call:async role=>{reviews++;return aiFixture("PASS").call(role);}};
  const options={authority,patchService,runtimeEvidence,aiCore,externalReview:{final:async()=>{external++;return{provider:"fixture",json:{verdict:"PASS"}};}},repositorySnapshot:()=>"git_after"};
  const transition=authority.transition.bind(authority);
  authority.transition=(value,next)=>{if(next==="COMPLETE")throw new Error("TERMINAL_PERSISTENCE_REFUSED");return transition(value,next);};
  const workflow=createWorkflow(options);
  await assert.rejects(()=>workflow.approveAndVerify({runId,candidateId,candidateHash,decision:"approve",repo}),/TERMINAL_PERSISTENCE_REFUSED/);
  assert.equal(authority.load(runId).state,"RETESTING");
  const pending=authority.loadDurable(runId);
  assert.ok(pending.manifest.workflow_input_refs.approved_verification);
  assert.ok(pending.manifest.workflow_input_refs.approved_review_result);
  assert.equal(applies,1);assert.equal(reviews,1);assert.equal(external,1);
  authority.transition=transition;
  // Recreate workflow to discard all in-process state; recovery must use the
  // saved final proof and exact chat approval, not repeat external effects.
  const restarted=createWorkflow(options);
  // The durable final proof is terminal before the existing approval owner
  // persists its distinct final receipt. The status route must not claim idle
  // at that boundary, including after restart.
  const commit=authority.commitDurable.bind(authority);let unblock,entered;
  const gate=new Promise(resolve=>unblock=resolve),called=new Promise(resolve=>entered=resolve);
  authority.commitDurable=async args=>{if(args.manifestPatch?.workflow_input_refs?.["chat_approved_"+key]){entered();await gate;}return commit(args);};
  const {createServer}=require("../http.js"),{once}=require("node:events");
  const {RepoPolicy}=require("../repo-policy.js"),{createPersonalDevelopmentApi}=require("../personal-development-api.js");
  const personalDevelopmentApi=createPersonalDevelopmentApi({authority,workflow:restarted,repoPolicy:new RepoPolicy({workspaceRoot:root}),aiCore:{active_role_profile:"PERSONAL_DEVELOPMENT"}});
  const server=createServer({workflow:restarted,personalDevelopmentApi});server.listen(0,"127.0.0.1");await once(server,"listening");
  const read=async()=>{const response=await fetch("http://127.0.0.1:"+server.address().port+"/v1/status/"+runId);assert.equal(response.status,200);return response.json();};
  const lookup=async()=>{const response=await fetch("http://127.0.0.1:"+server.address().port+"/v1/develop/lookup",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(request)});assert.equal(response.status,200);return response.json();};
  const operation=restarted.approveChatPatch({runId,chatOrigin:origin,candidateId,candidateHash});
  let observed,settled,personalActive;
  try{
    await Promise.race([called,new Promise((_,reject)=>setTimeout(()=>reject(Error("FIXTURE_APPROVAL_RECEIPT_TIMEOUT")),3000))]);
    observed=await read();assert.equal(observed.run_id,runId);
    assert.equal(observed.durable.job_status,"DONE");assert.equal(observed.state,"COMPLETE");
    assert.equal(observed.chat_execution.patch_continuation.approval_status,"RUNNING");
    personalActive=await lookup();assert.equal(personalActive.run_id,runId);
    const duplicate=restarted.approveChatPatch({runId,chatOrigin:origin,candidateId,candidateHash});
    unblock();settled=await operation;assert.deepEqual(await duplicate,settled);
    const idle=await read();assert.equal(idle.durable.job_status,"DONE");assert.equal(idle.durable.active_in_process,false);
    assert.equal(idle.chat_execution.patch_continuation.approval_status,"RESULT_RECORDED");
    const finished=await lookup();assert.equal(finished.run_id,runId);assert.equal(finished.complete,true);assert.equal(finished.execution_finished,true);
  }finally{unblock();await operation.catch(()=>{});authority.commitDurable=commit;await new Promise(resolve=>server.close(resolve));}
  assert.equal(observed.durable.active_in_process,true);
  console.log("same Run Personal completion while explicit active:",personalActive.complete);assert.equal(personalActive.complete,false);assert.notEqual(personalActive.execution_finished,true);assert.equal(personalActive.run_status.durable.active_in_process,true);
  assert.equal(settled.mission_complete,true);
  assert.equal(authority.load(runId).state,"COMPLETE");
  assert.equal(authority.loadDurable(runId).state.job_status,"DONE");
  assert.equal(applies,1);assert.equal(reviews,1);assert.equal(external,1);
  const duplicate=await restarted.approveChatPatch({runId,chatOrigin:origin,candidateId,candidateHash});
  assert.deepEqual(duplicate,settled);
  assert.equal(applies,1);assert.equal(reviews,1);assert.equal(external,1);
});


test("startup does not leave an idle RUNNING approval whose final review outcome is unknown",async t=>{
  const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
  const {RunAuthority}=require("../run-authority.js");
  const {DurableWriterLock}=require("../../orchestrator/durable-writer-lock.js");
  const {DurableFileIO}=require("../../orchestrator/durable-file-io.js");
  const {makeDurableWorkflowStage}=require("../control/durable-workflow-stage.js");
  const {makeDurableAnalysisInput}=require("../control/durable-workflow-input.js");
  const {contentHash}=require("../../orchestrator/durable-contracts.js");
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"dq-final-proof-")),repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");
  fs.mkdirSync(repo);fs.mkdirSync(runtimeRoot,{mode:0o700});
  const lock=DurableWriterLock.acquire({root:path.join(runtimeRoot,"durable")});
  t.after(()=>{lock.close();fs.rmSync(root,{recursive:true,force:true});});
  const authority=new RunAuthority({runtimeRoot,durableIo:new DurableFileIO({writerLock:lock})});
  const run=authority.start({rawRequest:"repair",repo,projectId:"fixture"}),runId=run.run_id;
  const request={request_id:crypto.randomUUID(),repo,request:"repair"};
  const origin={chat_id:request.request_id,turn_id:crypto.createHash("sha256").update(JSON.stringify([repo,request.request])).digest("hex").slice(0,36)};
  const input=makeDurableAnalysisInput({runId,rawRequest:"repair",chatOrigin:origin});
  await authority.initializeDurable(run,{initialAnalysisInput:input});
  for(const state of ["PARSED","CONTEXT_READY","VERIFYING","FAILED","RESOLVING","PATCH_READY","WAITING_APPROVAL"])authority.transition(run,state);
  const candidateId="cand_1",candidateHash="a".repeat(64),key=contentHash({candidateId,candidateHash}).slice(0,32);
  for(const [name,payload] of [
    ["chat_patch_intent",{repository_revision:"git_before"}],
    ["chat_patch_result",{status:"WAITING_APPROVAL",candidate_id:candidateId,candidate_hash:candidateHash,verification_status:"FINAL_VALID"}],
    ["chat_approval_"+key,{candidate_id:candidateId,candidate_hash:candidateHash,origin,repository_revision:"git_before"}]
  ]){
    const made=makeDurableWorkflowStage({runId,key:name,payload});
    await authority.commitDurable({runId,manifestPatch:{workflow_input_refs:{[name]:made.path}},immutableRecords:[{path:made.path,record:made.record}]});
  }
  let applies=0,reviews=0,external=0;
  const patchService={apply(){applies++;const out=patchFixture(repo).apply();out.candidate.candidate_hash=candidateHash;out.applied.receipt.candidate_hash=candidateHash;return out;}};
  const runtimeEvidence={write(){},list(_id,{types}={}){return types?.includes("analysis")?[{type:"analysis",payload:{evidence_gap:false}}]:[];}};
  const aiCore={call:async role=>{reviews++;throw Object.assign(Error("FIXTURE_FINAL_REVIEW_OUTCOME_LOST"),{outcome_unknown:true});}};
  const options={authority,patchService,runtimeEvidence,aiCore,externalReview:{final:async()=>{external++;return{provider:"fixture",json:{verdict:"PASS"}};}},repositorySnapshot:()=>"git_after"};
  const workflow=createWorkflow(options);
  await assert.rejects(()=>workflow.approveAndVerify({runId,candidateId,candidateHash,decision:"approve",repo}),/FIXTURE_FINAL_REVIEW_OUTCOME_LOST/);
  assert.equal(authority.load(runId).state,"RETESTING");
  const pending=authority.loadDurable(runId),refs=pending.manifest.workflow_input_refs;
  assert.equal(pending.state.job_status,"RUNNING");
  assert.ok(refs.approved_verification);assert.equal(refs.approved_review_result,undefined);
  assert.ok(refs["chat_approval_"+key]);assert.equal(refs["chat_approved_"+key],undefined);
  const priorRecords=Object.fromEntries(Object.entries(refs).map(([index,ref])=>[index,authority.readDurableRecord(ref)]));
  assert.equal(applies,1);assert.equal(reviews,1);assert.equal(external,0);
  const restarted=createWorkflow(options),first=await restarted.recoverStartup({awaitCompletion:true});
  assert.deepEqual(first.claimed,[runId]);assert.deepEqual(first.completed,[{run_id:runId,status:"fulfilled",error:null}]);
  const {createServer}=require("../http.js"),{once}=require("node:events"),server=createServer({workflow:restarted});
  server.listen(0,"127.0.0.1");await once(server,"listening");
  let observed;
  try{
    const response=await fetch("http://127.0.0.1:"+server.address().port+"/v1/status/"+runId);assert.equal(response.status,200);
    observed=await response.json();
    if(observed.durable.job_status==="BLOCKED"){
      const waited=await require("../../bin/debugai.js").execute(["wait",runId,"--interval-ms","10","--timeout-ms","1000"],{env:{DEBUGAI_URL:"http://127.0.0.1:"+server.address().port,DEBUGAI_STATE_FILE:path.join(root,"cli.json")}});
      assert.equal(waited.exitCode,0);assert.equal(waited.result.run_id,runId);assert.equal(waited.result.durable.job_status,"BLOCKED");
    }
  }finally{await new Promise(resolve=>server.close(resolve));}
  assert.equal(observed.run_id,runId);assert.equal(observed.state,"RETESTING");assert.equal(observed.durable.active_in_process,false);
  assert.equal(observed.chat_execution.patch_continuation.approval_status,"OUTCOME_UNCERTAIN");
  assert.equal(observed.chat_execution.patch_continuation.mission_complete,false);
  const saved=authority.loadDurable(runId);
  assert.deepEqual(saved.manifest.workflow_input_refs,refs);
  for(const [index,ref] of Object.entries(refs))assert.deepEqual(authority.readDurableRecord(ref),priorRecords[index]);
  console.log("unknown approval after startup:",JSON.stringify({state:observed.state,job:observed.durable.job_status,active:observed.durable.active_in_process,approval:observed.chat_execution.patch_continuation.approval_status}));
  assert.equal(observed.durable.job_status,"BLOCKED");
  assert.equal(saved.manifest.workflow_cursor.step_phase,"BLOCKED");
  const second=createWorkflow(options),again=await second.recoverStartup({awaitCompletion:true});
  assert.deepEqual(again.claimed,[]);assert.deepEqual(again.terminal,[{run_id:runId,reason:"BLOCKED"}]);
  await assert.rejects(()=>second.resumeAnalysis({runId}),/RUN_NOT_RECOVERABLE:BLOCKED/);
  const duplicate=await second.approveChatPatch({runId,chatOrigin:origin,candidateId,candidateHash});
  assert.deepEqual(duplicate,{state:"APPROVAL_OUTCOME_UNCERTAIN",mission_complete:false});
  assert.deepEqual(authority.loadDurable(runId),saved);
  assert.equal(applies,1);assert.equal(reviews,1);assert.equal(external,0);
});
