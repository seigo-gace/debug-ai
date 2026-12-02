"use strict";

const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {TeachingCoordinator}=require("../command-module/teaching-coordinator.js");

function fixtureRoot(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"teaching-coordinator-"));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  return root;
}
function writeJson(file,value){fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,JSON.stringify(value)+"\n");}
function legacy(root,name,{cost=0.01,topic="architecture",lesson={}}={}){
  const directory=path.join(root,name),id=lesson.id||"11111111-1111-4111-8111-111111111111";
  const row={topic,label:topic,id,status:lesson.status||"FAILED",phase:lesson.phase||"student_revision",cost_usd:lesson.cost_usd??0,error:lesson.error||"COMMAND_DEADLINE_EXPIRED",...lesson};
  writeJson(path.join(directory,"status.json"),{schema:"debugai.interactive-teaching-batch/v2",id:name,status:"FINISHED",cost_usd:cost,lessons:[row]});
  if(lesson.stages)writeJson(path.join(directory,id+".json"),{id,turns:[{id,mode:"teaching",topic,teaching:{stages:lesson.stages}}]});
  return directory;
}
function success(topic,{kb=false}={}){
  return {schema:"debugai.interactive-teaching/v1",topic,stages:[],verdict:"TEACHER_PASS",verification:kb?"SANDBOX_PASS":"TEACHER_ONLY_NOT_INDEPENDENTLY_VERIFIED",kb_status:kb?"STORED_LOCAL":"NOT_CONNECTED",kb_record_id:kb?"kb-1":null,kb_training_eligible:kb,kb_evidence_binding_digest:kb?"a".repeat(64):null,weight_update:false,cost_usd:0.001};
}
function create(root,overrides={}){
  return new TeachingCoordinator({root:path.join(root,"coordinator"),legacyRoot:root,authorizedBudgetUsd:0.5,paidCallReserveUsd:0.01,topics:["architecture"],cooldownMs:0,runTopic:async({topic})=>success(topic),...overrides});
}

test("legacy batch status is imported exactly once without future path input",t=>{
  const root=fixtureRoot(t),stages=[{phase:"teacher_lesson",state:"complete",model:"deepseek",model_id:"deepseek/fixture",output:{lesson:"l",exercise:"e",criteria:"c"},cost:0.01}];
  legacy(root,"teaching-old-a",{cost:0.02,lesson:{stages}});
  const first=create(root);const initial=first.initialize();assert.equal(initial.legacy_import.sources.length,1);assert.equal(initial.ledger.spent_usd,0.02);first.release();
  legacy(root,"teaching-old-b",{cost:0.03,lesson:{stages}});
  const second=create(root);const resumed=second.initialize();assert.equal(resumed.legacy_import.sources.length,1);assert.equal(resumed.ledger.spent_usd,0.02);assert.equal(resumed.ledger.cost_status,"UNKNOWN");assert.equal(resumed.ledger.unknown_reason,"LEGACY_INVENTORY_CHANGED");second.release();
});

test("root lease rejects a duplicate writer",t=>{
  const root=fixtureRoot(t),first=create(root),second=create(root);
  first.initialize();assert.throws(()=>second.initialize(),error=>error.code==="TEACHING_COORDINATOR_ALREADY_RUNNING");first.release();
});

test("coordinator runs only one topic at a time",async t=>{
  const root=fixtureRoot(t);let active=0,maximum=0;
  const coordinator=create(root,{topics:["architecture","requirements"],runTopic:async({topic})=>{active++;maximum=Math.max(maximum,active);await new Promise(resolve=>setImmediate(resolve));active--;return success(topic);}});
  coordinator.initialize();await coordinator.runUntilBlocked();assert.equal(maximum,1);assert.equal(coordinator.state.work_items.architecture.status,"TEACHING_COMPLETE");assert.equal(coordinator.state.work_items.requirements.status,"TEACHING_COMPLETE");coordinator.release();
});

test("one blocked topic does not prevent an independent queued topic",async t=>{
  const root=fixtureRoot(t),calls=[];const coordinator=create(root,{topics:["architecture","requirements"],runTopic:async({topic})=>{calls.push(topic);if(topic==="architecture")throw Object.assign(new Error("bad"),{code:"TEACHING_RESPONSE_SCHEMA_INVALID"});return success(topic);}});
  coordinator.initialize();await coordinator.runUntilBlocked();assert.deepEqual(calls,["architecture","requirements"]);assert.equal(coordinator.state.work_items.architecture.status,"BLOCKED");assert.equal(coordinator.state.work_items.requirements.status,"TEACHING_COMPLETE");coordinator.release();
});

test("known-cost deadline resumes from a saved stage with bounded attempts",async t=>{
  const root=fixtureRoot(t);let calls=0,resume;
  const coordinator=create(root,{runTopic:async options=>{
    calls++;resume=options.resume;
    if(calls===1){
      options.onStage({phase:"teacher_lesson",state:"running",model:"deepseek"});options.onStage({phase:"teacher_lesson",state:"complete",model:"deepseek",model_id:"deepseek/fixture",output:{lesson:"l",exercise:"e",criteria:"c"},cost:0.001});
      options.onStage({phase:"student_attempt",state:"running",model:"qwen35"});
      options.onStage({phase:"student_attempt",state:"failed",model:"qwen35",error:"COMMAND_DEADLINE_EXPIRED",cost:null,dispatch_started:false});
      throw Object.assign(new Error("deadline"),{code:"COMMAND_DEADLINE_EXPIRED",meta:{dispatch_started:false}});
    }
    return success(options.topic);
  }});
  coordinator.initialize();await coordinator.step();assert.equal(coordinator.state.work_items.architecture.status,"RETRY_WAIT");
  await coordinator.step();assert.equal(calls,2);assert.equal(resume.teaching.phase,"teacher_lesson");assert.equal(coordinator.state.work_items.architecture.status,"TEACHING_COMPLETE");coordinator.release();
});

test("ambiguous paid teacher dispatch is never replayed",async t=>{
  const root=fixtureRoot(t);let calls=0;
  const coordinator=create(root,{runTopic:async options=>{calls++;options.onStage({phase:"teacher_lesson",state:"running",model:"deepseek"});throw Object.assign(new Error("deadline"),{code:"COMMAND_DEADLINE_EXPIRED"});}});
  coordinator.initialize();await coordinator.step();assert.equal(coordinator.state.work_items.architecture.status,"BLOCKED_PAID_AMBIGUITY");assert.equal(coordinator.state.ledger.cost_status,"UNKNOWN");
  await coordinator.step();assert.equal(calls,1);coordinator.release();
});

test("process restart recovers a safe checkpoint instead of replaying the whole topic",async t=>{
  const root=fixtureRoot(t),first=create(root);first.initialize();const state=first.state,item=state.work_items.architecture;
  state.active_work_item="architecture";state.status="RUNNING";item.status="RUNNING";item.attempts=1;item.phase="student_attempt";
  item.checkpoint.stages=[{phase:"teacher_lesson",state:"complete",model:"deepseek",model_id:"deepseek/fixture",output:{lesson:"l",exercise:"e",criteria:"c"},cost:0.001}];
  item.checkpoint.inflight={phase:"student_attempt",model:"qwen35",paid_dispatch_ambiguous:false};first.save();first.release();
  let received=null;const resumed=create(root,{runTopic:async options=>{received=options.resume;return success(options.topic);}});resumed.initialize();assert.equal(resumed.state.work_items.architecture.status,"RETRY_WAIT");
  await resumed.step();assert.equal(received.teaching.phase,"teacher_lesson");assert.equal(resumed.state.work_items.architecture.status,"TEACHING_COMPLETE");resumed.release();
});

test("cumulative legacy spend closes admission before another paid call",async t=>{
  const root=fixtureRoot(t);legacy(root,"teaching-old",{cost:0.095});let calls=0;
  const coordinator=create(root,{authorizedBudgetUsd:0.1,runTopic:async()=>{calls++;return success("architecture");}});coordinator.initialize();await coordinator.step();assert.equal(coordinator.state.status,"PAUSED_TOTAL_BUDGET");assert.equal(calls,0);coordinator.release();
});

test("unknown historical cost fails closed",async t=>{
  const root=fixtureRoot(t);legacy(root,"teaching-old",{cost:null});let calls=0;
  const coordinator=create(root,{runTopic:async()=>{calls++;return success("architecture");}});coordinator.initialize();await coordinator.step();assert.equal(coordinator.state.status,"PAUSED_COST_UNKNOWN");assert.equal(calls,0);coordinator.release();
});

test("active user chat or DebugAI run pauses teaching admission",async t=>{
  const root=fixtureRoot(t);let calls=0;
  const coordinator=create(root,{activeWork:()=>true,runTopic:async()=>{calls++;return success("architecture");}});coordinator.initialize();await coordinator.step();assert.equal(coordinator.state.status,"PAUSED_EXISTING_CHAT_OR_RUN");assert.equal(calls,0);coordinator.release();
});

test("candidate, KB, dataset, SFT, holdout and promotion remain distinct states",async t=>{
  const root=fixtureRoot(t),coordinator=create(root,{topics:["javascript"],runTopic:async()=>success("javascript",{kb:true})});coordinator.initialize();await coordinator.step();
  const pipeline=coordinator.state.work_items.javascript.pipeline;assert.equal(pipeline.teacher_evaluation.status,"PASS");assert.equal(pipeline.sandbox_evidence.status,"PASS");assert.equal(pipeline.kb_candidate.status,"STORED");assert.equal(pipeline.kb_registration.status,"PENDING");assert.equal(pipeline.distill.status,"CANDIDATE_READY");assert.equal(pipeline.dataset_export.status,"PENDING_DISTILL");assert.equal(pipeline.sft_request.status,"BLOCKED_ADAPTER_NOT_CONFIGURED");assert.equal(pipeline.holdout.status,"PENDING_SFT_RECEIPT");assert.equal(pipeline.promotion.status,"PENDING_HOLDOUT_PASS");coordinator.release();
});

test("malformed durable state is rejected without overwrite",t=>{
  const root=fixtureRoot(t),directory=path.join(root,"coordinator"),file=path.join(directory,"coordinator.json");fs.mkdirSync(directory);fs.writeFileSync(file,"{broken\n");
  const coordinator=create(root);assert.throws(()=>coordinator.initialize(),error=>error.code==="TEACHING_COORDINATOR_STATE_INVALID");assert.equal(fs.readFileSync(file,"utf8"),"{broken\n");
});

test("released writer cannot persist state over the next generation",t=>{
  const root=fixtureRoot(t),first=create(root);first.initialize();const g=first.state.writer_generation;first.release();
  const second=create(root);second.initialize();
  try{
    assert.equal(second.state.writer_generation,g+1);
    assert.throws(()=>first.save(),/TEACHING_COORDINATOR_LEASE_REQUIRED/);
    assert.throws(()=>create(root,{root:path.join(root,"other-coordinator")}).initialize(),/TEACHING_COORDINATOR_ALREADY_RUNNING/);
  }finally{second.release();}
  const alternate=create(root,{root:path.join(root,"other-coordinator")});
  assert.throws(()=>alternate.initialize(),/TEACHING_COORDINATOR_ROOT_MISMATCH/);
});
test("one instance refuses overlapping step calls",async t=>{
  const root=fixtureRoot(t);let unblock,entered;
  const hold=new Promise(r=>unblock=r),start=new Promise(r=>entered=r);
  const c=create(root,{runTopic:async({topic})=>{entered();await hold;return success(topic);}});
  c.initialize();const running=c.step();await start;
  await assert.rejects(c.step(),/TEACHING_COORDINATOR_STEP_ALREADY_RUNNING/);
  unblock();await running;c.release();
});
test("v1 state migrates without resetting cumulative spend",t=>{
  const root=fixtureRoot(t);legacy(root,"teaching-old",{cost:0.04});
  const c=create(root);c.initialize();c.release();
  const p=path.join(root,"coordinator","coordinator.json"),v=JSON.parse(fs.readFileSync(p,"utf8"));
  v.schema="debugai.teaching-coordinator/v1";delete v.writer_generation;delete v.writer_incarnation;writeJson(p,v);
  const next=create(root);next.initialize();assert.equal(next.state.schema,"debugai.teaching-coordinator/v3");assert.equal(next.state.ledger.spent_usd,0.04);assert.equal(next.state.writer_generation,1);next.release();
});


test("AUTO uses exact KB guidance without paid teacher authorization",async()=>{
  const {createAutoTeachingProcessor}=require("../command-module/teaching-coordinator.js");
  const need={schema:"debugai.auto-teacher-need/v1",need_digest:"a".repeat(64),run_id:"fixture-run",execution_epoch:1,input_digest:"b".repeat(64),reason:"OBSERVED_LOCAL_TOOL_NO_PROGRESS"};
  const coverage={schema:"gace.kb.auto-coverage/v1",need_digest:need.need_digest,decision:"COVERED",topic:"architecture",asset_refs:["asset-1"],evidence_sha256:"c".repeat(64),owner_id:"fixture-owner",expires_at:Math.floor(Date.now()/1000)+3600};
  const aiCore={readTeacherCoverage:async digest=>{assert.equal(digest,need.need_digest);return coverage;},callCommandModel:async()=>{assert.fail("unexpected paid call");}};
  const run=createAutoTeachingProcessor({aiCore,authorization:null,tgserver:{search:async()=>[{message:{id:"asset-1",lesson:"fixture"}}]}});
  const result=await run(need);assert.equal(result.status,"KB_GUIDANCE_AVAILABLE");assert.equal(result.external_dispatch,"NOT_REQUESTED");assert.equal(result.guidance[0].asset_ref,"asset-1");
  const missing=createAutoTeachingProcessor({aiCore,authorization:null,tgserver:{search:async()=>[{id:"different"}]}});
  assert.equal((await missing(need)).status,"KB_COVERED_LOCAL_REUSE_REQUIRED");
  coverage.decision="TEACHER_REQUIRED";coverage.asset_refs=[];
  const replanned=await run(need);
  assert.equal(replanned.status,"LOCAL_REPLAN_AVAILABLE");
  assert.equal(replanned.external_dispatch,"NOT_REQUESTED");
  assert.equal(replanned.guidance[0].kind,"LOCAL_REPLAN");
  assert.equal(replanned.guidance[0].reason,need.reason);
  const authorized=createAutoTeachingProcessor({aiCore,authorization:{authorizedBudgetUsd:10,paidCallReserveUsd:0.01},teachingBudgets:{deepseek:512},tgserver:{search:async()=>assert.fail("no covered assets")}});
  const stillLocal=await authorized(need);
  assert.equal(stillLocal.status,"LOCAL_REPLAN_AVAILABLE");
  assert.equal(stillLocal.external_dispatch,"NOT_REQUESTED");
});
