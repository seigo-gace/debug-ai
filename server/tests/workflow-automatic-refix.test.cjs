"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {createWorkflow}=require("../workflow.js");

function repoFixture(){
  const repo=fs.mkdtempSync(path.join(os.tmpdir(),"debugai-refix-"));
  fs.mkdirSync(path.join(repo,"src"),{recursive:true});
  fs.writeFileSync(path.join(repo,"src","a.js"),"bad\n","utf8");
  return repo;
}
function authorityFixture(){
  const run={run_id:"run_1",state:"WAITING_APPROVAL"},transitions=[];
  return{run,transitions,load(id){assert.equal(id,"run_1");return run;},transition(current,next){transitions.push(next);current.state=next;return current;}};
}
function evidenceFixture(seed=0){
  const writes=[];
  for(let i=0;i<seed;i++)writes.push({run_id:"run_1",type:"refix_attempt",payload:{attempt:i+1}});
  return{
    writes,
    write(runId,type,payload){writes.unshift({run_id:runId,type,payload});return{id:type+"_"+writes.length};},
    list(runId,{types=null,limit=32}={}){return writes.filter(x=>x.run_id===runId&&(!types||types.includes(x.type))).slice(0,limit).map((x,index)=>({schema:"runtime-evidence/v1",id:"fixture_"+index,run_id:runId,type:x.type,created_at:new Date().toISOString(),payload:x.payload}));}
  };
}
function patchFixture(repo){
  let creates=0,applies=0;
  return{
    get creates(){return creates;},
    get applies(){return applies;},
    apply(){applies++;return{
      candidate:{id:"patch_initial",candidate_hash:"hash_initial",repo,files:["src/a.js"],diff_hash:"diff_initial",summary:"initial repair"},
      applied:{receipt:{transaction_id:"tx_initial",candidate_id:"patch_initial"}},
      checks:[{name:"fixture-test",status:"FAIL",configured:true,executed:true,code:1,stdout:"",stderr:"still bad"}],
      invariants:{pass:false,failures:["fixture failure"]},
      gates:{retest:{status:"FAIL"},regression:{status:"PASS"},invariant:{status:"FAIL"}},
      pass:false
    };},
    create({selectedPaths,result,stage}){creates++;assert.deepEqual(selectedPaths,["src/a.js"]);assert.equal(stage,"debug-refix");assert.equal(result.operations.length,1);return{id:"patch_refix_"+creates,candidate_hash:"hash_refix_"+creates,diff_hash:"diff_refix_"+creates,summary:"refined repair",files:["src/a.js"]};}
  };
}
function aiFixture(){
  const calls=[];
  return{calls,call:async role=>{calls.push(role);if(role==="diagnoser")return{content:JSON.stringify({hypothesis:"initial patch missed the failing branch",claims:[]})};if(role==="patch_engineer")return{content:JSON.stringify({operations:[{type:"replace",path:"src/a.js",old:"bad",new:"good"}],summary:"refined repair",claims:[]})};throw new Error("UNEXPECTED_ROLE:"+role);}};
}

test("failed deterministic retest automatically produces a bounded new candidate but still waits for controlling-orchestrator approval",async()=>{
  const repo=repoFixture(),authority=authorityFixture(),runtimeEvidence=evidenceFixture(),patchService=patchFixture(repo),aiCore=aiFixture();
  const workflow=createWorkflow({aiCore,externalReview:{hypothesis:async()=>({json:{verdict:"PASS"}})},runtimeEvidence,patchService,authority,repositorySnapshot:()=>"git_fixture"});
  const result=await workflow.approveAndVerify({runId:"run_1",candidateId:"patch_initial",candidateHash:"hash_initial",decision:"approve",repo});
  assert.equal(result.state,"WAITING_APPROVAL");
  assert.equal(result.refix_attempt,1);
  assert.equal(result.candidate.id,"patch_refix_1");
  assert.equal(result.failed_candidate.id,"patch_initial");
  assert.equal(authority.run.state,"WAITING_APPROVAL");
  assert.deepEqual(authority.transitions,["APPLYING","RETESTING","FAILED","RESOLVING","PATCH_READY","WAITING_APPROVAL"]);
  assert.deepEqual(aiCore.calls,["diagnoser","patch_engineer"]);
  assert.equal(patchService.applies,1);
  assert.equal(patchService.creates,1);
  assert.ok(runtimeEvidence.writes.some(x=>x.type==="analysis"&&x.payload.refix_attempt===1&&x.payload.state==="HYPOTHESIS_APPROVED"));
  assert.ok(runtimeEvidence.writes.some(x=>x.type==="refix_attempt"&&x.payload.attempt===1));
});

test("automatic refix fails closed when fresh external hypothesis review does not pass",async()=>{
  const repo=repoFixture(),authority=authorityFixture(),runtimeEvidence=evidenceFixture(),patchService=patchFixture(repo),aiCore=aiFixture();
  const workflow=createWorkflow({aiCore,externalReview:{hypothesis:async()=>({json:{verdict:"FAIL"}})},runtimeEvidence,patchService,authority,repositorySnapshot:()=>"git_fixture"});
  const result=await workflow.approveAndVerify({runId:"run_1",candidateId:"patch_initial",candidateHash:"hash_initial",decision:"approve",repo});
  assert.equal(result.state,"REFIX_HYPOTHESIS_NOT_APPROVED");
  assert.equal(authority.run.state,"ESCALATION_REQUIRED");
  assert.deepEqual(aiCore.calls,["diagnoser"]);
  assert.equal(patchService.creates,0);
});

test("automatic refix escalates after the bounded retry budget is exhausted",async()=>{
  const repo=repoFixture(),authority=authorityFixture(),runtimeEvidence=evidenceFixture(2),patchService=patchFixture(repo),aiCore=aiFixture();
  const workflow=createWorkflow({aiCore,externalReview:{hypothesis:async()=>({json:{verdict:"PASS"}})},runtimeEvidence,patchService,authority,repositorySnapshot:()=>"git_fixture"});
  const result=await workflow.approveAndVerify({runId:"run_1",candidateId:"patch_initial",candidateHash:"hash_initial",decision:"approve",repo});
  assert.equal(result.state,"REFIX_ATTEMPT_BUDGET_EXHAUSTED");
  assert.equal(result.refix_attempts,2);
  assert.equal(authority.run.state,"ESCALATION_REQUIRED");
  assert.deepEqual(aiCore.calls,[]);
  assert.equal(patchService.creates,0);
});

test("automatic refix closes the same run after the replacement candidate is explicitly approved and passes retest",async()=>{
  const repo=repoFixture(),authority=authorityFixture(),runtimeEvidence=evidenceFixture();
  let applies=0,creates=0;
  const patchService={
    get applies(){return applies;},
    get creates(){return creates;},
    apply({candidateId,candidateHash}){
      applies++;
      if(applies===1){
        assert.equal(candidateId,"patch_initial");
        assert.equal(candidateHash,"hash_initial");
        return{
          candidate:{id:"patch_initial",candidate_hash:"hash_initial",repo,files:["src/a.js"],diff_hash:"diff_initial",summary:"initial repair"},
          applied:{receipt:{transaction_id:"tx_initial",candidate_id:"patch_initial"}},
          checks:[{name:"fixture-test",status:"FAIL",configured:true,executed:true,code:1,stdout:"",stderr:"still bad"}],
          invariants:{pass:false,failures:["fixture failure"]},
          gates:{retest:{status:"FAIL"},regression:{status:"PASS"},invariant:{status:"FAIL"}},
          pass:false
        };
      }
      assert.equal(candidateId,"patch_refix_1");
      assert.equal(candidateHash,"hash_refix_1");
      return{
        candidate:{id:"patch_refix_1",candidate_hash:"hash_refix_1",repo,files:["src/a.js"],diff:"--- a/src/a.js\n+++ b/src/a.js\n+good",preconditions:[{path:"src/a.js",sha256:"before"}],diff_hash:"diff_refix_1",summary:"refined repair"},
        applied:{receipt:{schema:"patch-application/v2",transaction_id:"tx_refix_1",candidate_id:"patch_refix_1",candidate_hash:"hash_refix_1",files:[{path:"src/a.js",sha256:"after"}]}},
        checks:[{name:"fixture-test",status:"PASS",configured:true,executed:true,code:0,stdout:"ok",stderr:""}],
        invariants:{pass:true,failures:[]},
        gates:[
          {name:"deterministic-retest",status:"PASS"},
          {name:"deterministic-regression",status:"PASS"},
          {name:"deterministic-invariant",status:"PASS"}
        ],
        pass:true
      };
    },
    create({selectedPaths,result,stage}){
      creates++;
      assert.deepEqual(selectedPaths,["src/a.js"]);
      assert.equal(stage,"debug-refix");
      assert.equal(result.operations.length,1);
      return{id:"patch_refix_1",candidate_hash:"hash_refix_1",diff_hash:"diff_refix_1",summary:"refined repair",files:["src/a.js"]};
    }
  };
  const calls=[];
  const aiCore={call:async role=>{
    calls.push(role);
    if(role==="diagnoser")return{content:JSON.stringify({hypothesis:"initial patch missed the failing branch",claims:[]})};
    if(role==="patch_engineer")return{content:JSON.stringify({operations:[{type:"replace",path:"src/a.js",old:"bad",new:"good"}],summary:"refined repair",claims:[]})};
    if(role==="local_reviewer")return{content:JSON.stringify({verdict:"PASS",decision:"DONE",claims:[]})};
    throw new Error("UNEXPECTED_ROLE:"+role);
  }};
  const externalReview={
    hypothesis:async()=>({provider:"fixture",json:{verdict:"PASS"}}),
    final:async()=>({provider:"fixture",json:{verdict:"PASS"}})
  };
  const workflow=createWorkflow({aiCore,externalReview,runtimeEvidence,patchService,authority,repositorySnapshot:()=>"git_after"});
  const first=await workflow.approveAndVerify({runId:"run_1",candidateId:"patch_initial",candidateHash:"hash_initial",decision:"approve",repo});
  assert.equal(first.state,"WAITING_APPROVAL");
  assert.equal(first.candidate.id,"patch_refix_1");
  assert.equal(authority.run.state,"WAITING_APPROVAL");

  const second=await workflow.approveAndVerify({runId:"run_1",candidateId:first.candidate.id,candidateHash:first.candidate.candidate_hash,decision:"approve",repo});
  assert.equal(second.state,"COMPLETE");
  assert.equal(second.completion_gate.complete,true);
  assert.equal(authority.run.state,"COMPLETE");
  assert.equal(applies,2);
  assert.equal(creates,1);
  assert.deepEqual(calls,["diagnoser","patch_engineer","local_reviewer"]);
  assert.deepEqual(authority.transitions,["APPLYING","RETESTING","FAILED","RESOLVING","PATCH_READY","WAITING_APPROVAL","APPLYING","RETESTING","COMPLETE"]);
  assert.ok(runtimeEvidence.writes.some(x=>x.type==="completion_gate"&&x.payload.complete===true));
});



test("duplicate failed candidate and identical registered failure evidence escalates without a second model retry",async()=>{
  const repo=repoFixture(),authority=authorityFixture(),runtimeEvidence=evidenceFixture(),patchService=patchFixture(repo),aiCore=aiFixture();
  try{
    const workflow=createWorkflow({aiCore,externalReview:{hypothesis:async()=>({json:{verdict:"PASS"}})},runtimeEvidence,patchService,authority,repositorySnapshot:()=>"git_fixture"});
    const first=await workflow.approveAndVerify({runId:"run_1",candidateId:"patch_initial",candidateHash:"hash_initial",decision:"approve",repo});
    assert.equal(first.state,"WAITING_APPROVAL");
    const callsBefore=aiCore.calls.length;
    const second=await workflow.approveAndVerify({runId:"run_1",candidateId:"patch_refix_1",candidateHash:"hash_refix_1",decision:"approve",repo});
    assert.equal(second.state,"REFIX_NO_NEW_FAILURE_EVIDENCE");
    assert.equal(second.reason,"NO_NEW_FAILURE_EVIDENCE");
    assert.equal(authority.run.state,"ESCALATION_REQUIRED");
    assert.equal(aiCore.calls.length,callsBefore);
    assert.equal(patchService.creates,1);
    assert.equal(runtimeEvidence.writes.filter(x=>x.type==="refix_attempt").length,1);
    assert.ok(runtimeEvidence.writes.some(x=>x.type==="refix_escalation"&&x.payload.reason==="NO_NEW_FAILURE_EVIDENCE"));
  }finally{fs.rmSync(repo,{recursive:true,force:true});}
});

for(const qualified of [true,false])test("durable independent chat "+(qualified?"replaces only the exact failed candidate and closes the same run after new approval":"does not offer an unqualified replacement for approval"),async t=>{
  const crypto=require("node:crypto");
  const {RunAuthority}=require("../run-authority.js");
  const {DurableWriterLock}=require("../../orchestrator/durable-writer-lock.js");
  const {DurableFileIO}=require("../../orchestrator/durable-file-io.js");
  const {makeDurableWorkflowStage}=require("../control/durable-workflow-stage.js");
  const {makeDurableAnalysisInput}=require("../control/durable-workflow-input.js");
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"dq-refix-durable-")),repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");
  fs.mkdirSync(repo);fs.mkdirSync(path.join(repo,"src"));fs.writeFileSync(path.join(repo,"src","a.js"),"bad\n");fs.mkdirSync(runtimeRoot,{mode:0o700});
  const lock=DurableWriterLock.acquire({root:path.join(runtimeRoot,"durable")});
  t.after(()=>{lock.close();fs.rmSync(root,{recursive:true,force:true});});
  const authority=new RunAuthority({runtimeRoot,durableIo:new DurableFileIO({writerLock:lock})});
  const run=authority.start({rawRequest:"repair",repo,projectId:"fixture"}),runId=run.run_id;
  const origin={chat_id:crypto.randomUUID(),turn_id:crypto.randomUUID()};
  await authority.initializeDurable(run,{initialAnalysisInput:makeDurableAnalysisInput({runId,rawRequest:"repair",chatOrigin:origin})});
  for(const state of ["PARSED","CONTEXT_READY","VERIFYING","FAILED","RESOLVING","PATCH_READY","WAITING_APPROVAL"])authority.transition(run,state);
  const first={id:"patch_initial",candidate_hash:"a".repeat(64),repo,files:["src/a.js"],diff_hash:"diff_initial",summary:"initial repair",requirement_binding:{payload:{run_id:runId}}};
  // An existing patch packet is not required by this legacy-compatible test
  // fixture; the real replacement is created with the new bound packet.
  const firstApplied={...first};delete firstApplied.requirement_binding;
  const runtimeEvidence=evidenceFixture(),calls=[];
  let replacement,applies=0,creates=0,sandboxChecks=0;
  const candidates=new Map([[first.id,first]]);
  const patchService={
    load(id){assert.ok(candidates.has(id));return candidates.get(id);},
    apply({candidateId,candidateHash}){
      applies++;
      const candidate=candidateId===first.id?firstApplied:replacement;
      assert.equal(candidateId,candidate.id);assert.equal(candidateHash,candidate.candidate_hash);
      const pass=candidateId!==first.id;
      return {candidate,applied:{receipt:{schema:"patch-application/v2",transaction_id:"tx_"+candidateId,candidate_id:candidateId,candidate_hash:candidateHash,files:[{path:"src/a.js",sha256:"after"}]}},
        checks:[{name:"fixture-test",status:pass?"PASS":"FAIL",configured:true,executed:true,code:pass?0:1,stderr:pass?"":"still bad"}],invariants:{pass},gates:[{name:"deterministic-retest",status:pass?"PASS":"FAIL"}],pass};
    },
    create({selectedPaths,result,stage,patchPacket}){
      creates++;assert.deepEqual(selectedPaths,["src/a.js"]);assert.equal(stage,"debug-refix");
      replacement={id:"patch_refix_1",schema:"patch-candidate/v1",candidate_hash:"b".repeat(64),repo,files:selectedPaths,diff:"--- a/src/a.js\n+++ b/src/a.js\n+good",preconditions:[{path:"src/a.js",sha256:"before"}],diff_hash:"diff_refix",summary:result.summary,requirement_binding:patchPacket};
      candidates.set(replacement.id,replacement);return replacement;
    }
  };
  const aiCore={call:async role=>{
    calls.push(role);
    if(role==="diagnoser")return{content:JSON.stringify({hypothesis:"initial patch missed the failing branch",claims:[]})};
    if(role==="patch_engineer")return{content:JSON.stringify({operations:[{type:"replace",path:"src/a.js",old:"bad",new:"good"}],summary:"refined repair",claims:[]})};
    if(role==="local_reviewer")return{content:JSON.stringify({verdict:"PASS",decision:"DONE",claims:[]})};
    throw new Error("UNEXPECTED_ROLE:"+role);
  }};
  const intentPayload={repository_revision:"git_fixture"};
  const intentDigest=makeDurableWorkflowStage({runId,key:"chat_patch_intent",payload:intentPayload}).record.payload_digest;
  for(const [key,payload] of [["chat_patch_intent",intentPayload],["chat_patch_result",{intent_digest:intentDigest,status:"WAITING_APPROVAL",candidate_id:first.id,candidate_hash:first.candidate_hash,verification_status:"FINAL_VALID"}]]){
    const made=makeDurableWorkflowStage({runId,key,payload});
    await authority.commitDurable({runId,manifestPatch:{workflow_input_refs:{[key]:made.path}},immutableRecords:[{path:made.path,record:made.record}]});
  }
  const originalRef=authority.loadDurable(runId).manifest.workflow_input_refs.chat_patch_result;
  const options={authority,patchService,runtimeEvidence,aiCore,repositorySnapshot:()=>"git_fixture",
    externalReview:{hypothesis:async()=>({provider:"fixture",json:{verdict:"PASS"}}),final:async()=>({provider:"fixture",json:{verdict:"PASS"}})},
    sandboxVerification:{collectCandidate:async c=>{sandboxChecks++;return{status:qualified?"FINAL_VALID":"FINAL_INVALID",checks:[{name:"isolated-test",status:qualified?"PASS":"FAIL",executed:true}],patch_candidate_id:c.id,patch_candidate_hash:c.candidate_hash};}}};
  const workflow=createWorkflow(options);
  const firstApproval=await workflow.approveChatPatch({runId,chatOrigin:origin,candidateId:first.id,candidateHash:first.candidate_hash});
  if(!qualified){
    assert.equal(firstApproval.state,"ESCALATION_REQUIRED");
    assert.equal(firstApproval.mission_complete,false);
    assert.equal(authority.load(runId).state,"ESCALATION_REQUIRED");
    assert.equal(workflow.chatPatchPreview({runId,chatOrigin:origin}),null);
    const current=authority.loadDurable(runId).manifest.workflow_input_refs.chat_patch_result;
    assert.equal(authority.readDurableRecord(current,{expectedSchema:"workflow-data/v1"}).payload.status,"CANDIDATE_NOT_QUALIFIED");
    await assert.rejects(()=>workflow.approveChatPatch({runId,chatOrigin:origin,candidateId:replacement.id,candidateHash:replacement.candidate_hash}),/CHAT_PATCH_APPROVAL_BINDING_MISMATCH/);
    assert.equal(applies,1);assert.equal(creates,1);assert.equal(sandboxChecks,1);
    return;
  }
  assert.equal(firstApproval.state,"WAITING_APPROVAL",JSON.stringify(runtimeEvidence.writes.filter(x=>x.type==="refix_failure")));
  assert.equal(firstApproval.next_candidate_id,replacement.id);
  assert.notEqual(authority.loadDurable(runId).manifest.workflow_input_refs.chat_patch_result,originalRef);
  assert.equal(authority.load(runId).state,"WAITING_APPROVAL");
  assert.equal(applies,1);assert.equal(creates,1);assert.equal(sandboxChecks,1);
  const restarted=createWorkflow(options);
  assert.equal(restarted.chatPatchPreview({runId,chatOrigin:origin}).candidate_hash,replacement.candidate_hash);
  assert.deepEqual(await restarted.approveChatPatch({runId,chatOrigin:origin,candidateId:first.id,candidateHash:first.candidate_hash}),firstApproval);
  await assert.rejects(()=>restarted.approveChatPatch({runId,chatOrigin:origin,candidateId:replacement.id,candidateHash:"c".repeat(64)}),/CHAT_PATCH_APPROVAL_BINDING_MISMATCH/);
  assert.equal(applies,1);
  const second=await restarted.approveChatPatch({runId,chatOrigin:origin,candidateId:replacement.id,candidateHash:replacement.candidate_hash});
  assert.equal(second.mission_complete,true);assert.equal(authority.load(runId).state,"COMPLETE");
  assert.equal(applies,2);assert.equal(creates,1);assert.equal(sandboxChecks,1);
  assert.deepEqual(calls,["diagnoser","patch_engineer","local_reviewer"]);
});
