"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {persistTeachingCandidate,buildRecord}=require("../command-module/teaching-kb-store.js");
const {QWEN_MODEL}=require("../adapters/command-model-gate.js");
const {TEACHER_MODEL_ID}=require("../command-module/index.js");
const {good,bad,run}=require("./teaching-sandbox-fixture.cjs");
const crypto=require("node:crypto");
const code="module.exports=(n,a,b)=>Math.max(a,Math.min(n,b));";
const evidence={job_id:"fixture-job",pass:true,code:0,timed_out:false,assertion_count:9,candidate_sha256:crypto.createHash("sha256").update(code).digest("hex"),action:"package.test",candidate_snapshot_digest:"a".repeat(64),...require("../command-module/teaching.js").teachingSandboxContract()};
test("REVISE_REQUIRED teaching is stored locally without claiming weight update",async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"teaching-kb-"));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const result={schema:"debugai.interactive-teaching/v1",topic:"debugging",verdict:"REVISE_REQUIRED",verification:"TEACHER_ONLY_NOT_INDEPENDENTLY_VERIFIED",stages:[{phase:"teacher_lesson",state:"complete",model:"deepseek",model_id:TEACHER_MODEL_ID,output:{lesson:"l",exercise:"e",criteria:"c"}},{phase:"student_attempt",state:"complete",model:"qwen35",model_id:QWEN_MODEL,output:{answer:"a",verification:"v"}},{phase:"teacher_review_1",state:"complete",model:"deepseek",model_id:TEACHER_MODEL_ID,output:{verdict:"REVISE",feedback:"f",correction:"c"}}]};
  const out=await persistTeachingCandidate({runtimeRoot:root,tgserver:null,batchId:"batch",chatId:"chat",topic:"debugging",result});
  assert.equal(out.kb_status,"STORED_LOCAL");assert.equal(out.weight_update,false);assert.ok(fs.existsSync(path.join(root,"teaching-kb","candidates",out.kb_record_id+".json")));
  assert.ok(fs.readFileSync(path.join(root,"teaching-kb","export","review-candidates.jsonl"),"utf8").includes("debugging"));
});
test("SANDBOX_PASS builds sft export line without automatic weight update",async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"teaching-kb-"));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const result=await run(t,[good],["PASS"]);
  const out=await persistTeachingCandidate({runtimeRoot:root,tgserver:null,batchId:"batch",chatId:null,topic:"javascript",result});
  assert.equal(out.weight_update,false);assert.ok(fs.existsSync(path.join(root,"teaching-kb","export","sft-candidates.jsonl")));
  const rec=buildRecord({runtimeRoot:root,batchId:"b",chatId:"c",topic:"javascript",result});
  assert.equal(rec.training_eligible,true);
});
test("final revision binds only its own actual passing Sandbox receipt",async t=>{
 const rec=buildRecord({topic:"javascript",result:await run(t,[bad,good],["REVISE","PASS"])});
 assert.equal(rec.student_answer.code,good);assert.equal(rec.evidence_binding.receipt_phase,"sandbox_2");assert.equal(rec.evidence_binding.execution_unit.revision,2);assert.equal(rec.training_eligible,true);
 assert.equal(require("../command-module/teaching-kb-store.js").hasBoundTrainingEvidence({...rec,sandbox_evidence:{...rec.sandbox_evidence,candidate_sha256:"c".repeat(64)}}),false);
});
test("final failing revision cannot borrow a prior successful receipt",async t=>{
 const result=await run(t,[good,bad],["REVISE","PASS"]);
 assert.equal(result.verification,"SANDBOX_FAIL");
 const rec=buildRecord({topic:"javascript",result:{...result,verdict:"TEACHER_PASS",verification:"SANDBOX_PASS"}});
 assert.equal(rec.training_eligible,false);
});

test("stable KB candidate identity, idempotent local export and verified remote registration",async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"teaching-kb-idempotent-"));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const result={schema:"debugai.interactive-teaching/v1",topic:"debugging",verdict:"REVISE_REQUIRED",verification:"TEACHER_ONLY_NOT_INDEPENDENTLY_VERIFIED",stages:[{phase:"teacher_lesson",state:"complete",model:"deepseek",model_id:TEACHER_MODEL_ID,output:{lesson:"l",exercise:"e",criteria:"c"}},{phase:"student_attempt",state:"complete",model:"qwen35",model_id:QWEN_MODEL,output:{answer:"a",verification:"v"}},{phase:"teacher_review_1",state:"complete",model:"deepseek",model_id:TEACHER_MODEL_ID,output:{verdict:"REVISE",feedback:"f",correction:"c"}}]};
  let promotes=0,payload;const tgserver={promote:async p=>{promotes++;payload=p;return {status:"accepted"};},search:async()=>payload?[{message:JSON.stringify(payload)}]:[]};
  const a=await persistTeachingCandidate({runtimeRoot:root,tgserver,batchId:"one",topic:"debugging",result});
  const b=await persistTeachingCandidate({runtimeRoot:root,tgserver,batchId:"two",topic:"debugging",result});
  assert.equal(a.kb_record_id,b.kb_record_id);assert.equal(promotes,1);assert.equal(b.kb_registration_status,"VERIFIED");
  const file=path.join(root,"teaching-kb","candidates",b.kb_record_id+".json"),record=JSON.parse(fs.readFileSync(file,"utf8"));
  assert.equal(record.sources.length,2);assert.equal(record.registration.status,"VERIFIED");
  assert.equal(fs.readFileSync(path.join(root,"teaching-kb","export","review-candidates.jsonl"),"utf8").trim().split("\n").length,1);
});
test("lost KB registration reply is reconciled without duplicate remote promote",async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"teaching-kb-ambiguous-"));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const result={schema:"debugai.interactive-teaching/v1",topic:"debugging",verdict:"REVISE_REQUIRED",verification:"TEACHER_ONLY_NOT_INDEPENDENTLY_VERIFIED",stages:[]};
  let promotes=0,payload,visible=false;
  const tgserver={promote:async p=>{promotes++;payload=p;throw Object.assign(new Error("lost"),{code:"TGSERVER_TIMEOUT"});},search:async()=>visible?[{message:JSON.stringify(payload)}]:[]};
  const a=await persistTeachingCandidate({runtimeRoot:root,tgserver,topic:"debugging",result});
  assert.equal(a.kb_registration_status,"AMBIGUOUS");
  const b=await persistTeachingCandidate({runtimeRoot:root,tgserver,topic:"debugging",result});
  assert.equal(b.kb_registration_status,"AMBIGUOUS");assert.equal(promotes,1);
  visible=true;const c=await persistTeachingCandidate({runtimeRoot:root,tgserver,topic:"debugging",result});
  assert.equal(c.kb_registration_status,"VERIFIED");assert.equal(promotes,1);
});

test("candidate tampering is rejected before registration and overwrite",async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"kb-tamper-"));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const result={schema:"debugai.interactive-teaching/v1",topic:"debugging",verdict:"REVISE_REQUIRED",verification:"TEACHER_ONLY_NOT_INDEPENDENTLY_VERIFIED",stages:[]};
 const first=await persistTeachingCandidate({runtimeRoot:root,topic:"debugging",result});
 const file=path.join(root,"teaching-kb","candidates",first.kb_record_id+".json");
 const record=JSON.parse(fs.readFileSync(file,"utf8"));record.teacher_lesson={lesson:"altered"};
 const tampered=JSON.stringify(record);fs.writeFileSync(file,tampered);
 let calls=0;
 await assert.rejects(persistTeachingCandidate({runtimeRoot:root,topic:"debugging",result,tgserver:{promote:async()=>{calls++;}}}),{code:"TEACHING_KB_RECORD_INTEGRITY_INVALID"});
 assert.equal(calls,0);assert.equal(fs.readFileSync(file,"utf8"),tampered);
});
test("JSONL replay rejects changed content with unchanged digest and duplicate rows",async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"kb-export-tamper-"));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const result={schema:"debugai.interactive-teaching/v1",topic:"debugging",verdict:"REVISE_REQUIRED",verification:"TEACHER_ONLY_NOT_INDEPENDENTLY_VERIFIED",stages:[]};
 await persistTeachingCandidate({runtimeRoot:root,topic:"debugging",result});
 const file=path.join(root,"teaching-kb","export","review-candidates.jsonl"),original=fs.readFileSync(file,"utf8");
 const row=JSON.parse(original);row.training_eligible=true;
 for(const raw of [JSON.stringify(row)+"\n",original+original]){
  fs.writeFileSync(file,raw);
  await assert.rejects(persistTeachingCandidate({runtimeRoot:root,topic:"debugging",result}),{code:"TEACHING_KB_EXPORT_CONFLICT"});
  assert.equal(fs.readFileSync(file,"utf8"),raw);
 }
});


test("teacher-free baseline is bound to the stored candidate and survives resumed teaching",async t=>{
  const {runTeaching}=require("../command-module/teaching.js");
  const {core,lesson,answer,review,sandbox}=require("./teaching-sandbox-fixture.cjs");
  const {assertRecordIntegrity}=require("../command-module/teaching-kb-store.js");
  const {contentHash}=require("../../orchestrator/durable-contracts.js");
  const result=await runTeaching({aiCore:core([answer(bad),lesson,answer(good),review("PASS")]),
    topic:"javascript",studentFirst:true,evidenceBound:true,maxReviews:1,
    deadlineAt:Date.now()+90000,maxTokensByModel:{qwen35:512,deepseek:1024},sandbox:sandbox(t)});
  const record=buildRecord({topic:"javascript",result});
  assert.equal(record.baseline_evidence.stage.output.code,bad);
  assert.equal(record.student_answer.code,good);
  assert.equal(record.baseline_evidence.stage_digest,contentHash(record.baseline_evidence.stage));
  assert.equal(record.training_eligible,true);
  assertRecordIntegrity(record);
  const baseline=result.stages.find(s=>s.phase==="student_baseline");
  const resumed={...result,stages:result.stages.filter(s=>s!==baseline),
    reused_stages:[{phase:baseline.phase,source:{coordinator:true,work_item_id:"prior"},stage:baseline,stage_digest:contentHash(baseline)}]};
  const resumedRecord=buildRecord({topic:"javascript",result:resumed});
  assert.deepEqual(resumedRecord.baseline_evidence,record.baseline_evidence);
  assert.equal(resumedRecord.evidence_binding.execution_unit_digest,record.evidence_binding.execution_unit_digest);
  assert.equal(resumedRecord.evidence_binding.receipt_digest,record.evidence_binding.receipt_digest);
  assert.equal(resumedRecord.evidence_binding.student_index,record.evidence_binding.student_index-1);
  assertRecordIntegrity(resumedRecord);
  // Stage positions are part of the exact result's provenance. An unchanged
  // result must be idempotent; a different trace cannot claim the old digest.
  assert.equal(buildRecord({topic:"javascript",result}).id,record.id);
  assert.equal(buildRecord({topic:"javascript",result:resumed}).id,resumedRecord.id);
  assert.throws(()=>assertRecordIntegrity({...record,baseline_evidence:{...record.baseline_evidence,stage:{...baseline,output:answer(good)}}}),
    {code:"TEACHING_KB_BASELINE_BINDING_INVALID"});
  assert.throws(()=>buildRecord({topic:"javascript",result:{...resumed,reused_stages:[{...resumed.reused_stages[0],stage_digest:"0".repeat(64)}]}}),
    {code:"TEACHING_KB_BASELINE_BINDING_INVALID"});
  assert.throws(()=>buildRecord({topic:"javascript",result:{...result,stages:result.stages.filter(s=>s!==baseline)}}),
    {code:"TEACHING_KB_BASELINE_BINDING_INVALID"});
});


test("historical teacher and student trace remains unchanged while fresh independent RED/GREEN qualifies exact code",async t=>{
 const {requalifyHistoricalTeachingCandidate,assertRecordIntegrity}=require("../command-module/teaching-kb-store.js");
 const {contentHash}=require("../../orchestrator/durable-contracts.js");
 const {classifyRecord}=require("../command-module/teaching-distill-adapter.js");
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"historical-teaching-"));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const original=await run(t,[good],["PASS"]);
 const stages=original.stages.map(s=>{const x={...s};delete x.execution_unit;delete x.execution_unit_digest;delete x.review_input_digest;return x;});
 const [lesson,student,oldSandbox,review]=stages;
 const cid="11111111-1111-1111-1111-111111111111",bid="22222222-2222-2222-2222-222222222222";
 const old={schema:"debugai.interactive-teaching-kb-candidate/v1",id:"33333333-3333-3333-3333-333333333333",batch_id:"teaching-batch-fixture",chat_id:cid,
  topic:"javascript",verdict:"TEACHER_PASS",verification:"SANDBOX_PASS",teacher_lesson:lesson.output,student_answer:student.output,
  sandbox_evidence:oldSandbox.output,teacher_review:review.output,digest:contentHash({topic:"javascript",verdict:"TEACHER_PASS",verification:"SANDBOX_PASS",review:review.output,student:student.output,sandbox:oldSandbox.output})};
 const pack=v=>Buffer.from(JSON.stringify(v));
 const raw={record:pack(old),chat:pack({id:cid,turns:[{teaching:{stages}}]}),batch:pack({id:bid,turns:[{teaching:{stages}}]}),status:pack({id:old.batch_id,lessons:[{topic:"javascript",id:bid}]})};
 const before=Object.fromEntries(Object.entries(raw).map(([k,v])=>[k,v.toString()]));
 const {testSyntheticCode}=require("../command-module/teaching.js");
 const {prepareSandboxJob}=require("../control/sandbox-runtime.js");
 const cp=require("node:child_process");
 const jobRoot=fs.mkdtempSync(path.join(os.tmpdir(),"historical-staging-"));t.after(()=>fs.rmSync(jobRoot,{recursive:true,force:true}));
 let runs=0;
 const input={runtimeRoot:root,sourceBytes:raw,sandbox:async(code,opts)=>{
  runs++;
  let job;
  return testSyntheticCode(code,{...opts,runtimeRoot:root,jobRoot,prepare:args=>{job=prepareSandboxJob(args);return job;},
    wait:async()=>{const r=cp.spawnSync(process.execPath,["test.cjs"],{cwd:path.join(job.job_dir,"repo"),encoding:"utf8",timeout:15000});
      assert.equal(r.error,undefined);
      return {schema:"debugai.sandbox-result/v1",job_id:job.job_id,action:"package.test",candidate_construction:"MATERIALIZED_VERIFIED",
        candidate_snapshot:{digest:job.request.candidate_snapshot.digest},pass:r.status===0,code:r.status,timed_out:false,stdout:r.stdout};}});
 }};
 const out=await requalifyHistoricalTeachingCandidate(input);
 assert.equal(out.kb_training_eligible,true);assert.equal(runs,2);
 const record=JSON.parse(fs.readFileSync(path.join(root,"teaching-kb","candidates",out.kb_record_id+".json")));
 assertRecordIntegrity(record);
 assert.equal(record.historical_requalification.teacher_free_baseline_status,"NOT_AVAILABLE");
 assert.equal(record.historical_requalification.red_receipt.pass,false);
 assert.deepEqual(record.historical_requalification.stages,stages);
 assert.equal(record.sandbox_evidence.pass,true);
 assert.equal(record.evidence_binding.kind,"HISTORICAL_REQUALIFICATION");
 assert.equal(classifyRecord(record,{includeRow:true}).eligible,true);
 assert.equal((await requalifyHistoricalTeachingCandidate(input)).kb_record_id,out.kb_record_id);
 assert.equal(runs,2);
 assert.deepEqual(Object.fromEntries(Object.entries(raw).map(([k,v])=>[k,v.toString()])),before);
 await assert.rejects(requalifyHistoricalTeachingCandidate({...input,sourceBytes:{...raw,record:pack({...old,student_answer:{...old.student_answer,code:bad}})}}),{code:"TEACHING_HISTORICAL_BINDING_INVALID"});
 assert.throws(()=>assertRecordIntegrity({...record,historical_requalification:{...record.historical_requalification,red_receipt:{...record.historical_requalification.red_receipt,pass:true}}}),{code:"TEACHING_KB_RECORD_INTEGRITY_INVALID"});
});
