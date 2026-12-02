"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {buildTeacherRow,classifyRecord}=require("../command-module/teaching-distill-adapter.js");
const {buildRecord}=require("../command-module/teaching-kb-store.js");
const {QWEN_MODEL}=require("../adapters/command-model-gate.js");
const {TEACHER_MODEL_ID}=require("../command-module/index.js");
const {good,run}=require("./teaching-sandbox-fixture.cjs");
let passRecord,secondRecord;
test.before(async t=>{
 passRecord=buildRecord({topic:"javascript",batchId:"b",result:await run(t,[good],["PASS"])});
 secondRecord=buildRecord({topic:"javascript",batchId:"b2",result:await run(t,[good],["PASS"])});
 assert.notEqual(passRecord.id,secondRecord.id);
});
const reviseRecord={schema:"debugai.interactive-teaching-kb-candidate/v1",id:"test-revise-1",batch_id:"b",topic:"debugging",verdict:"REVISE_REQUIRED",verification:"TEACHER_ONLY_NOT_INDEPENDENTLY_VERIFIED",
  teacher_lesson:{lesson:"l",exercise:"境界失敗を分析",criteria:"事実と仮説を分離"},
  student_answer:{answer:"a",verification:"v"},
  teacher_review:{verdict:"REVISE",feedback:"f",correction:"境界3点の表を完成させる。"}};
test("SANDBOX_PASS maps to teacher-batch sft row with command-module validation",()=>{
  assert.equal(classifyRecord(passRecord).eligible,true);
  const row=buildTeacherRow(passRecord,{split:"sft"});
  assert.equal(row.schema,"debugai.teacher-training-candidate/v1");
  assert.equal(row.scenario_group,row.case_id);
  assert.equal(row.scenario_family,"interactive:javascript");
  assert.equal(row.training_execution_allowed,false);
  assert.equal(JSON.parse(row.messages[2].content).correction,passRecord.student_answer.code);
  assert.match(row.evidence_digest,/^[a-f0-9]{64}$/);
  assert.equal(row.dataset_split,"sft");
  assert.equal(row.provenance,"interactive_teaching_kb");
  const task=JSON.parse(row.messages[1].content);
  assert.equal(task.task.data_class,"SYNTHETIC_QUALIFICATION");
  assert.ok(task.task.evidence[0].observation.includes("assertion_count=9"));
});
test("unverified teacher correction is kept out of training",()=>{
  assert.equal(classifyRecord(reviseRecord).eligible,false);
  assert.equal(classifyRecord(reviseRecord).reason,"TEACHING_DISTILL_RECOVERY_UNVERIFIED");
  assert.throws(()=>buildTeacherRow(reviseRecord,{split:"recovery"}),/TEACHING_DISTILL_RECOVERY_UNVERIFIED/);
});
test("legacy unbound and altered receipts cannot enter SFT",()=>{
  assert.equal(classifyRecord({...passRecord,evidence_binding:null}).eligible,false);
  assert.equal(classifyRecord({...passRecord,sandbox_evidence:{...passRecord.sandbox_evidence,test_sha256:"c".repeat(64)}}).eligible,false);
});
test("export CLI adopts rows without losing rejected manifest",async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"distill-"));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  fs.mkdirSync(path.join(root,"teaching-kb","candidates"),{recursive:true});
  fs.writeFileSync(path.join(root,"teaching-kb","candidates",passRecord.id+".json"),JSON.stringify(passRecord));
  const accepted=path.join(root,"accepted.jsonl");
  fs.writeFileSync(accepted,"");
  require("node:child_process").execFileSync("node",[path.join(__dirname,"../command-module/teaching-kb-export-distill.cjs"),root,accepted],{stdio:"pipe"});
  const lines=fs.readFileSync(accepted,"utf8").trim().split("\n");
  assert.equal(lines.length,1);
  assert.equal(JSON.parse(lines[0]).source_id,passRecord.id);
  assert.ok(fs.existsSync(path.join(root,"teaching-kb","export","distill-manifest.json")));
});
test("export snapshot is requalified, semantic duplicates do not multiply training examples, and corrupt history is preserved",t=>{
 const {exportRows}=require("../command-module/teaching-kb-export-distill.cjs"),root=fs.mkdtempSync(path.join(os.tmpdir(),"distill-snapshot-"));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const dir=path.join(root,"teaching-kb","candidates");fs.mkdirSync(dir,{recursive:true});const accepted=path.join(root,"accepted.jsonl");
 fs.writeFileSync(path.join(dir,"a.json"),JSON.stringify(passRecord));fs.writeFileSync(path.join(dir,"b.json"),JSON.stringify(secondRecord));
 const first=exportRows(root,accepted),second=exportRows(root,accepted);
 assert.equal(first.candidate_snapshot.rows,1);assert.equal(second.candidate_snapshot.sha256,first.candidate_snapshot.sha256);assert.equal(second.adopted.sft.length,0);
 assert.equal(fs.readFileSync(accepted,"utf8").trim().split("\n").length,1);
 assert.equal(first.training_execution_authorized,false);
 fs.writeFileSync(accepted,"not-json\n");assert.throws(()=>exportRows(root,accepted),/TEACHING_DISTILL_ACCEPTED_CORRUPT/);assert.equal(fs.readFileSync(accepted,"utf8"),"not-json\n");
});

test("export warm reads are incremental; changed candidates and explicit audit reread originals",t=>{
 const {exportRows}=require("../command-module/teaching-kb-export-distill.cjs"),root=fs.mkdtempSync(path.join(os.tmpdir(),"distill-incremental-"));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const dir=path.join(root,"teaching-kb","candidates");fs.mkdirSync(dir,{recursive:true});
 const accepted=path.join(root,"accepted.jsonl"),one=path.join(dir,"a.json"),two=path.join(dir,"b.json");
 fs.writeFileSync(one,JSON.stringify(passRecord));fs.writeFileSync(two,JSON.stringify(secondRecord));
 exportRows(root,accepted);exportRows(root,accepted);
 const originalOpen=fs.openSync,reads=[];
 fs.openSync=function(file,flags,...rest){
   if([one,two,accepted].includes(file)&&flags===(fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW))reads.push(file);
   return originalOpen.call(this,file,flags,...rest);
 };
 try{
   const warm=exportRows(root,accepted);
   assert.deepEqual(reads,[]);assert.equal(warm.candidate_snapshot.rows,1);
   fs.writeFileSync(two,JSON.stringify({...secondRecord,evidence_binding:null}));
   const changed=exportRows(root,accepted);
   assert.deepEqual(reads,[two]);assert.equal(changed.rejected.length,1);
   assert.equal(changed.candidate_snapshot.sha256,warm.candidate_snapshot.sha256);
   reads.length=0;
   const audit=exportRows(root,accepted,{fullAudit:true});
   assert.ok(reads.includes(one)&&reads.includes(two)&&reads.includes(accepted));
   assert.deepEqual(audit,changed);
   fs.writeFileSync(accepted,"not-json\n");
   assert.throws(()=>exportRows(root,accepted),/TEACHING_DISTILL_ACCEPTED_CORRUPT/);
 }finally{fs.openSync=originalOpen;}
});
test("candidate classification returns the exact qualified row without rebuilding",()=>{
 const expected=buildTeacherRow(passRecord,{split:"sft"});
 assert.deepEqual(classifyRecord(passRecord,{includeRow:true}),{eligible:true,split:"sft",reason:null,row:expected});
 assert.deepEqual(classifyRecord(passRecord),{eligible:true,split:"sft",reason:null});
 assert.equal(classifyRecord({...passRecord,evidence_binding:null},{includeRow:true}).row,undefined);
});

test("malformed candidate entries and atomic replacement do not reuse stale qualification",t=>{
 const {exportRows}=require("../command-module/teaching-kb-export-distill.cjs"),root=fs.mkdtempSync(path.join(os.tmpdir(),"distill-replace-"));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const dir=path.join(root,"teaching-kb","candidates");fs.mkdirSync(dir,{recursive:true});
 const accepted=path.join(root,"accepted.jsonl"),file=path.join(dir,"a.json");
 fs.writeFileSync(file,JSON.stringify(passRecord));const first=exportRows(root,accepted);
 assert.equal(first.candidate_snapshot.rows,1);
 const replacement=path.join(dir,"replacement.tmp");
 fs.writeFileSync(replacement,"null");fs.renameSync(replacement,file);
 const invalid=exportRows(root,accepted);
 assert.equal(invalid.candidate_snapshot.rows,0);assert.equal(invalid.rejected[0].reason,"TEACHING_DISTILL_RECORD_INVALID");
 assert.equal(invalid.training_execution_authorized,false);
 fs.unlinkSync(file);
 const removed=exportRows(root,accepted);
 assert.equal(removed.examined,0);assert.equal(removed.candidate_snapshot.rows,0);
 assert.equal(fs.readFileSync(accepted,"utf8").trim().split("\n").length,1);
});
test("export read volume at 10, 100 and 1000 candidates: forced audit versus warm incremental",t=>{
 const {exportRows}=require("../command-module/teaching-kb-export-distill.cjs");
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"distill-scale-"));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const dir=path.join(root,"teaching-kb","candidates");fs.mkdirSync(dir,{recursive:true});
 const accepted=path.join(root,"accepted.jsonl"),sizes=new Map();
 const originalOpen=fs.openSync;let reads=0,bytes=0;
 const measure=fullAudit=>{
   reads=0;bytes=0;const start=performance.now();const manifest=exportRows(root,accepted,{fullAudit});
   return {reads,bytes,ms:performance.now()-start,manifest};
 };
 const p95=values=>values.sort((a,b)=>a-b)[Math.ceil(values.length*.95)-1];
 try{
   fs.openSync=function(file,flags,...rest){
     if(sizes.has(file)&&flags===(fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW)){reads++;bytes+=sizes.get(file);}
     return originalOpen.call(this,file,flags,...rest);
   };
   for(const count of [10,100,1000]){
     for(let i=sizes.size;i<count;i++){
       const file=path.join(dir,String(i).padStart(4,"0")+".json"),raw=JSON.stringify({...reviseRecord,id:"held-"+i});
       fs.writeFileSync(file,raw);sizes.set(file,Buffer.byteLength(raw));
     }
     const expectedBytes=[...sizes.values()].reduce((a,b)=>a+b,0),auditMs=[],warmMs=[];
     for(let trial=0;trial<5;trial++){
       const audit=measure(true),warm=measure(false);
       assert.equal(audit.reads,count);assert.equal(audit.bytes,expectedBytes);
       assert.equal(warm.reads,0);assert.equal(warm.bytes,0);
       assert.deepEqual(warm.manifest,audit.manifest);
       assert.equal(warm.manifest.rejected.length,count);
       auditMs.push(audit.ms);warmMs.push(warm.ms);
     }
     t.diagnostic(JSON.stringify({candidate_count:count,audit_reads:count,warm_reads:0,audit_bytes:expectedBytes,warm_bytes:0,audit_p95_ms:p95(auditMs),warm_p95_ms:p95(warmMs),trials:5}));
   }
 }finally{fs.openSync=originalOpen;}
});

test("direct teacher answer requires independent ledger binding to exact answer bytes",async()=>{
  const {caseEvaluationInput,evaluateCaseTeacherCandidate}=require("../command-module/teaching-distill-adapter.js");
  const {contentHash}=require("../../orchestrator/durable-contracts.js");
  const d=contentHash;
  const source={schema:"gace.kb.original-candidate-review-input.v1",asset_id:"original:fixture",case_id:"fixture",kind:"sft",
    review_input:{instruction:"Fix cause",context:"fixture"},authority:"CANDIDATE_REVIEW_ONLY",execution_authorized:false};
  source.review_sha256=d(source);
  const b={asset_id:source.asset_id,case_id:source.case_id,review_sha256:source.review_sha256,target_model:"Qwen/Qwen3.5-4B"};
  const req="a".repeat(64),effect="case-teacher-direct-"+d(["direct-teacher-v1",b,req]);
  const receipt={state:"SETTLED",effect_id:effect,charge_units:1,maximum_units:2,request_digest:req,answer_digest:d("different answer")};
  const teacher={schema:"gace.ai-core.direct-teacher-answer/v1",binding:{...b,case_teacher_effect_id:effect,request_digest:req,teacher_receipt_digest:d(receipt)},
    answer:"Exact teacher answer",finish_reason:"stop",data_class:"LOCAL_ONLY",quality_status:"NOT_INDEPENDENTLY_VERIFIED",training_execution_authorized:false};
  teacher.result_digest=d(teacher);
  const packet={schema:"gace.dq.teacher-candidate-return/v3",source,teacher_answer:teacher,data_class:"LOCAL_ONLY",
    training_execution_authorized:false,external_transmission_authorized:false};
  packet.candidate_digest=d(packet);
  const rubric={schema:"gace.kb.case-evaluation-rubric/v1",source_review_sha256:source.review_sha256,method:"INDEPENDENT_EVALUATION",scope:"TEXT_ONLY",
    owner_id:"independent-reviewer",criteria:[{id:"correct",requirement:"Fix cause"}]};
  rubric.rubric_digest=d(rubric);
  assert.equal(caseEvaluationInput(packet,rubric).revision.answer,teacher.answer);
  await assert.rejects(evaluateCaseTeacherCandidate({packet,rubric,readRubric:async()=>rubric,
    recordEvidence:async()=>assert.fail("invalid answer cannot be recorded"),aiCore:{dispatch_mode:"model_gates",
    preflightRoleGate:async()=>assert.fail("invalid answer cannot reach reviewer"),readTeacherReceipt:async()=>receipt}}),/CASE_EVAL_DIRECT_ANSWER_RECEIPT_MISMATCH/);
});
