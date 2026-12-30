"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto"),cp=require("node:child_process");
const {runTeaching,testSyntheticCode,studentModelId}=require("../command-module/teaching.js");
const {buildRecord,hasBoundTrainingEvidence,studentMessages}=require("../command-module/teaching-kb-store.js");
const {buildTeacherRow,classifyRecord,assistantRecovery}=require("../command-module/teaching-distill-adapter.js");
const {TEACHER_MODEL_ID}=require("../command-module/index.js");
const {contentHash}=require("../../orchestrator/durable-contracts.js");
const {good,bad,lesson,core,sandbox,run}=require("./teaching-sandbox-fixture.cjs");
const record=result=>buildRecord({topic:"javascript",result});
test("FAIL then corrected PASS: exact last execution unit and code target, not teacher instructions",async t=>{
 const result=await run(t,[bad,good],["REVISE","PASS"]);
 const rec=record(result);assert.equal(rec.training_eligible,true);assert.equal(rec.evidence_binding.execution_unit.revision,2);
 assert.equal(rec.student_answer.code,good);assert.ok(hasBoundTrainingEvidence(rec));assert.equal(rec.sandbox_evidence.execution_unit_digest,rec.evidence_binding.execution_unit_digest);
 const row=buildTeacherRow(rec,{split:"sft"});assert.equal(JSON.parse(row.messages[2].content).correction,good);assert.equal(row.training_execution_allowed,false);
 assert.notEqual(JSON.parse(row.messages[1].content).task.instruction,lesson.exercise);assert.equal(studentMessages(rec)[2].content,good);
});
test("PASS then teacher-directed regression FAIL cannot borrow initial PASS",async t=>{
 const result=await run(t,[good,bad],["REVISE","PASS"]);assert.equal(result.verification,"SANDBOX_FAIL");assert.equal(record(result).training_eligible,false);
});
test("same code from a different execution and candidate SHA mixing are rejected",async t=>{
 const a=await run(t,[good],["PASS"]),b=await run(t,[good],["PASS"]);
 const mixed=structuredClone(b);mixed.stages.find(s=>s.model==="sandbox").output=a.stages.find(s=>s.model==="sandbox").output;
 assert.equal(record(mixed).training_eligible,false);
 const altered=structuredClone(b);altered.stages.find(s=>s.model==="sandbox").output.candidate_sha256="a".repeat(64);
 assert.equal(record(altered).training_eligible,false);
 const noUnit=structuredClone(b);delete noUnit.stages.find(s=>s.phase==="student_attempt").execution_unit;
 assert.equal(record(noUnit).training_eligible,false);
});
test("PeFT-only configuration cannot authorize teaching dispatch",async()=>{
 const aiCore=core([],"qwen35_teaching");
 let calls=0;
 aiCore.callCommandModel=async()=>{calls++;throw Error("unexpected dispatch");};
 await assert.rejects(runTeaching({aiCore,topic:"javascript",evidenceBound:true,deadlineAt:Date.now()+10000,maxTokensByModel:{qwen35_teaching:512,deepseek:1024},sandbox:async()=>{throw Error("unexpected sandbox");}}),{code:"TEACHING_DEEPSEEK_NOT_CONFIGURED"});
 assert.equal(calls,0);
});
test("unexecuted teacher correction and post-revision failure cannot become SFT or recovery",async t=>{
 const result=await run(t,[bad],["REVISE"]);const rec=record(result);
 assert.equal(classifyRecord(rec).eligible,false);assert.throws(()=>buildTeacherRow(rec,{split:"recovery"}),/TEACHING_DISTILL_RECOVERY_UNVERIFIED/);
 assert.throws(()=>assistantRecovery(rec),/TEACHING_DISTILL_RECOVERY_UNVERIFIED/);
 const failed=record(await run(t,[bad,bad],["REVISE","PASS"]));assert.equal(failed.training_eligible,false);
});

test("student-first code teaching independently tests the baseline before paid lesson and retains exact comparison evidence",async t=>{
 const {answer,review}=require("./teaching-sandbox-fixture.cjs");
 const {resumePacket}=require("../command-module/teaching-coordinator.js");
 const {assertRecordIntegrity}=require("../command-module/teaching-kb-store.js");
 const ai=core([answer(bad),lesson,answer(good),review("PASS")]),calls=[];
 const original=ai.callCommandModel;
 ai.callCommandModel=async(model,opts)=>{calls.push({model,input:JSON.parse(opts.user)});return original(model,opts);};
 const out=await runTeaching({aiCore:ai,topic:"javascript",studentFirst:true,evidenceBound:true,
  deadlineAt:Date.now()+90000,sandbox:sandbox(t)});
 assert.deepEqual(out.stages.map(s=>s.phase),["student_baseline","sandbox_baseline","teacher_lesson","student_attempt","sandbox_1","teacher_review_1"]);
 const rec=record(out);
 assert.equal(rec.baseline_evidence.sandbox.receipt.pass,false);
 assert.deepEqual(Object.keys(calls[1].input),["task"]);
 assert.deepEqual(calls[2].input.initial_student_verification,{pass:false,exit_code:rec.baseline_evidence.sandbox.receipt.code,timed_out:false,assertion_count:9,verified_assertion_count:0});
 assert.equal(calls[2].input.initial_student_answer.code,bad);
 assert.equal(Object.hasOwn(calls[3].input,"initial_student_verification"),false);
 assert.equal(Object.hasOwn(calls[3].input,"initial_student_answer"),false);
 assert.equal(rec.sandbox_evidence.pass,true);
 assert.equal(rec.training_eligible,true);
 assertRecordIntegrity(rec);
 const resume=resumePacket({id:"fixture",checkpoint:{stages:out.stages.slice(0,2)}});
 let executions=0;const verify=sandbox(t);
 const next=await runTeaching({aiCore:core([lesson,answer(good),review("PASS")]),topic:"javascript",studentFirst:true,evidenceBound:true,resume,
  deadlineAt:Date.now()+90000,sandbox:async(...args)=>{executions++;return verify(...args);}});
 assert.equal(executions,1);
 assert.deepEqual(record(next).baseline_evidence.sandbox,rec.baseline_evidence.sandbox);
 const tampered=structuredClone(out);tampered.baseline_sandbox.receipt.pass=true;
 assert.throws(()=>record(tampered),/TEACHING_KB_BASELINE_BINDING_INVALID/);
 const changed=structuredClone(resume);changed.baselineSandbox.receipt.candidate_sha256="a".repeat(64);
 await assert.rejects(runTeaching({aiCore:core([]),topic:"javascript",studentFirst:true,evidenceBound:true,resume:changed,
  deadlineAt:Date.now()+90000,sandbox:verify}),/TEACHING_BASELINE_SANDBOX_INVALID/);
});

test("code resume reuses exact completed student, Sandbox, and teacher stages without a second paid call",async t=>{
 const {answer,review}=require("./teaching-sandbox-fixture.cjs");
 const {resumePacket}=require("../command-module/teaching-coordinator.js");
 const first=await run(t,[good],["PASS"]);
 const makeResume=stages=>resumePacket({id:"fixture",checkpoint:{stages}});
 const verify=sandbox(t);let checks=0;
 const wrap=async(...args)=>{checks++;return verify(...args);};
 const invoke=(stages,outputs)=>runTeaching({aiCore:core(outputs),topic:"javascript",evidenceBound:true,
   resume:makeResume(stages),deadlineAt:Date.now()+90000,sandbox:wrap,maxReviews:2});
 // Completion before KB return: no new model inference or test.
 const complete=await invoke(first.stages,[]);
 assert.equal(complete.stages.length,0);assert.equal(complete.cost_usd,0);assert.equal(checks,0);
 assert.equal(record(complete).digest,record(first).digest);assert.equal(record(complete).training_eligible,true);
 // Loss after independent testing: only the missing review executes.
 const beforeReview=await invoke(first.stages.slice(0,-1),[review("PASS")]);
 assert.deepEqual(beforeReview.stages.map(s=>s.phase),["teacher_review_1"]);assert.equal(checks,0);
 assert.equal(record(beforeReview).training_eligible,true);
 // Loss after local inference: only the missing test and review execute.
 const beforeSandbox=await invoke(first.stages.slice(0,-2),[review("PASS")]);
 assert.deepEqual(beforeSandbox.stages.map(s=>s.phase),["sandbox_1","teacher_review_1"]);assert.equal(checks,1);
 assert.equal(record(beforeSandbox).training_eligible,true);
 // An old exact REVISE becomes the input to a single fresh revision.
 const failed=await run(t,[bad],["REVISE"]);
 const revised=await invoke(failed.stages,[answer(good),review("PASS")]);
 assert.deepEqual(revised.stages.map(s=>s.phase),["student_revision","sandbox_2","teacher_review_2"]);
 assert.equal(record(revised).training_eligible,true);assert.equal(record(revised).evidence_binding.execution_unit.revision,2);
 assert.equal(checks,2);
 const mixed=structuredClone(first.stages);mixed.at(-1).review_input_digest="a".repeat(64);
 await assert.rejects(invoke(mixed,[]),{code:"TEACHING_CODE_RESUME_INVALID"});
 assert.equal(checks,2);
});
