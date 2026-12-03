"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {contentHash}=require("../../orchestrator/durable-contracts.js");
const {evaluateCaseTeacherCandidate}=require("../command-module/teaching-distill-adapter.js");
const {ROLES}=require("../roles.js");
const hashed=(x,k)=>({...x,[k]:contentHash(x)});
function fixture(){
  const source=hashed({schema:"gace.kb.original-candidate-review-input.v1",asset_id:"asset",case_id:"case",
    authority:"CANDIDATE_REVIEW_ONLY",execution_authorized:false,kind:"sft",review_input:{instruction:"Explain duplicate work",context:"Two identical reads."}},"review_sha256");
  const binding={asset_id:source.asset_id,case_id:source.case_id,review_sha256:source.review_sha256,target_model:"Qwen/Qwen3.5-4B"};
  const common={data_class:"LOCAL_ONLY",teacher_called:false,training_execution_authorized:false,quality_status:"NOT_INDEPENDENTLY_VERIFIED",finish_reason:"stop"};
  const initial=hashed({...common,schema:"gace.ai-core.student-practice-result/v1",binding,answer:"Repeat both reads."},"result_digest");
  const guidance={feedback:"Avoid repeated reads",correction:"Reuse the result",verification_criteria:"Compare outputs"};
  const effect="case-teacher-"+contentHash(["case-guidance-v1",initial.result_digest]);
  const receipt={schema:"gace.ai-core.teacher-receipt/v1",effect_id:effect,state:"SETTLED",generation:"gen-1",maximum_units:1000,charge_units:100,receipt_digest:"a".repeat(64),execution_id:"run-1",origin:"teacher"};
  const revision=hashed({...common,schema:"gace.ai-core.guided-student-practice/v1",case_specific_teacher_review:true,
    binding:{...binding,baseline_result_digest:initial.result_digest,case_teacher_effect_id:effect,case_teacher_guidance_digest:contentHash(guidance),teacher_receipt_digest:contentHash(receipt)},
    answer:"Reuse the first read when the inputs and state match."},"result_digest");
  const packet=hashed({schema:"gace.dq.teacher-candidate-return/v2",source,initial,teacher_guidance:guidance,revision,
    data_class:"LOCAL_ONLY",training_execution_authorized:false,external_transmission_authorized:false},"candidate_digest");
  const rubric=hashed({schema:"gace.kb.case-evaluation-rubric/v1",source_review_sha256:source.review_sha256,
    owner_id:"kb-independent-owner",method:"INDEPENDENT_EVALUATION",scope:"TEXT_ONLY",criteria:[{id:"reuse",requirement:"Reuse only when state and inputs match."}]},"rubric_digest");
  const saved=[];
  const aiCore={dispatch_mode:"model_gates",preflightRoleGate:async role=>{assert.equal(role,"local_reviewer");return {role,model:"ministral",identity:"MATCH"};},
    readTeacherReceipt:async()=>receipt,call:async(role,opts)=>{
      const records=JSON.parse(opts.user).verification_evidence;
      assert.equal(records.length,3);
      assert.equal(JSON.stringify(records).includes(guidance.feedback),false);
      assert.equal(JSON.stringify(records).includes(initial.answer),false);
      return {role,model:ROLES[role].backend_model,telemetry:{finish_reason:"stop"},content:JSON.stringify({
        verdict:"PASS",decision:"DONE",claims:[{type:"INFERENCE",statement:"The answer preserves the inputs and state condition.",evidence_refs:[records[1].evidence_id,records[2].evidence_id]}],
        criterion_results:[{id:"reuse",status:"PASS",quote:"when the inputs and state match"}]})};
    }};
  return {packet,rubric,aiCore,readRubric:async()=>rubric,recordEvidence:async(evidence,evidence_sha256)=>{saved.push(evidence);return {evidence,evidence_sha256};},saved};
}
test("general case independent reviewer binds settled teacher and original rubric",async()=>{
  const f=fixture(),proof=await evaluateCaseTeacherCandidate(f);
  assert.equal(proof.decision,"PASS");assert.equal(proof.candidate_digest,f.packet.candidate_digest);
  assert.equal(proof.test_digest,f.rubric.rubric_digest);assert.equal(f.saved.length,1);
  assert.equal(proof.evidence_sha256,contentHash(f.saved[0]));
  const {receipt_sha256,...body}=proof;assert.equal(receipt_sha256,contentHash(body));
});
test("missing owner or unsettled teacher cannot invoke reviewer",async()=>{
  const f=fixture();let calls=0;f.aiCore.call=async()=>{calls++;};
  await assert.rejects(()=>evaluateCaseTeacherCandidate({...f,readRubric:null}),/OWNER_NOT_CONNECTED/);
  f.aiCore.readTeacherReceipt=async()=>({state:"UNKNOWN"});
  await assert.rejects(()=>evaluateCaseTeacherCandidate(f),/TEACHER_RECEIPT_INVALID/);
  assert.equal(calls,0);
});
test("wrong model, fabricated quote, missing evidence readback cannot qualify",async()=>{
  const f=fixture(),call=f.aiCore.call;
  f.aiCore.call=async(...args)=>({...await call(...args),model:"Qwen/Qwen3.5-4B"});
  await assert.rejects(()=>evaluateCaseTeacherCandidate(f),/REVIEW_INCOMPLETE/);
  f.aiCore.call=async(...args)=>{const x=await call(...args);const v=JSON.parse(x.content);v.criterion_results[0].quote="Not present";return {...x,content:JSON.stringify(v)};};
  assert.equal((await evaluateCaseTeacherCandidate(f)).decision,"FAIL");
  f.aiCore.call=call;f.recordEvidence=async()=>({evidence_sha256:"a".repeat(64)});
  await assert.rejects(()=>evaluateCaseTeacherCandidate(f),/EVIDENCE_NOT_RECORDED/);
});

test("stored independent result is reused, not re-evaluated",async()=>{
  const f=fixture(),first=await evaluateCaseTeacherCandidate(f);
  f.aiCore.call=async()=>{throw Error("unexpected inference");};
  const cached={evidence:f.saved[0],evidence_sha256:contentHash(f.saved[0])};
  const second=await evaluateCaseTeacherCandidate({...f,readEvidence:async()=>cached});
  assert.deepEqual(second,first);assert.equal(f.saved.length,1);
  const modified={...cached,evidence:{...cached.evidence,decision:"FAIL"}};
  await assert.rejects(()=>evaluateCaseTeacherCandidate({...f,readEvidence:async()=>modified}),/CACHED_EVIDENCE_INVALID/);
});
test("execution-required rubrics cannot use text-only review",async()=>{
  const f=fixture();const {rubric_digest,...body}=f.rubric;
  await assert.rejects(()=>evaluateCaseTeacherCandidate({...f,rubric:hashed({...body,scope:"EXECUTION_REQUIRED"},"rubric_digest")}),/RUBRIC_INVALID/);
});

test("actual teaching store persists independent proof and reads without inference",async t=>{
  const fs=require("node:fs"),path=require("node:path"),os=require("node:os");
  const {evaluateAndPersistCaseTeacherCandidate}=require("../command-module/teaching-kb-store.js");
  const runtimeRoot=fs.mkdtempSync(path.join(os.tmpdir(),"case-eval-"));
  t.after(()=>fs.rmSync(runtimeRoot,{recursive:true,force:true}));
  const f=fixture(),options={...f,runtimeRoot};
  await assert.rejects(()=>evaluateAndPersistCaseTeacherCandidate({...options,readOnly:true}),/RESULT_NOT_AVAILABLE/);
  const first=await evaluateAndPersistCaseTeacherCandidate(options);
  f.aiCore.call=async()=>{throw Error("unexpected inference");};
  const {DurableWriterLock}=require("../../orchestrator/durable-writer-lock.js");
  const writer=DurableWriterLock.acquire({root:path.join(runtimeRoot,"teaching-kb",".writer")});
  try{
    const second=await evaluateAndPersistCaseTeacherCandidate({...options,readOnly:true});
    assert.deepEqual(second,first);
  }finally{writer.close();}
  assert.deepEqual(fs.readdirSync(path.join(runtimeRoot,"teaching-kb","candidates")),[]);
  assert.equal(fs.readdirSync(path.join(runtimeRoot,"teaching-kb","case-evaluations")).length,1);
});


test("read-only rejection feedback binds saved proof and never re-runs the reviewer",async t=>{
  const fs=require("node:fs"),path=require("node:path"),os=require("node:os");
  const {evaluateAndPersistCaseTeacherCandidate}=require("../command-module/teaching-kb-store.js");
  const runtimeRoot=fs.mkdtempSync(path.join(os.tmpdir(),"case-feedback-"));
  t.after(()=>fs.rmSync(runtimeRoot,{recursive:true,force:true}));
  const f=fixture(),options={...f,runtimeRoot};
  const read=()=>evaluateAndPersistCaseTeacherCandidate({...options,readOnly:true,readFailure:true});
  await assert.rejects(read,/RESULT_NOT_AVAILABLE/);
  await assert.rejects(()=>evaluateAndPersistCaseTeacherCandidate({...options,readFailure:true}),/OWNER_NOT_CONNECTED/);
  const call=f.aiCore.call;
  f.aiCore.call=async(...args)=>{const x=await call(...args);const v=JSON.parse(x.content);v.criterion_results[0].quote="Not present";return {...x,content:JSON.stringify(v)};};
  const proof=await evaluateAndPersistCaseTeacherCandidate(options);
  assert.equal(proof.decision,"FAIL");
  f.aiCore.call=async()=>{throw Error("unexpected inference");};
  const feedback=await read();
  assert.deepEqual(feedback.proof,proof);
  assert.deepEqual(feedback.criteria,[{id:"reuse",requirement:f.rubric.criteria[0].requirement,status:"UNKNOWN"}]);
  assert.equal(feedback.external_transmission_authorized,false);
  assert.equal(feedback.training_execution_authorized,false);
  assert.equal(feedback.paid_execution_authorized,false);
  const {feedback_digest,...body}=feedback;
  assert.equal(feedback_digest,contentHash(body));
  assert.deepEqual(await read(),feedback);
  const file=path.join(runtimeRoot,"teaching-kb","case-evaluations",fs.readdirSync(path.join(runtimeRoot,"teaching-kb","case-evaluations"))[0]);
  const raw=JSON.parse(fs.readFileSync(file,"utf8"));raw.evidence.decision="PASS";fs.writeFileSync(file,JSON.stringify(raw));
  await assert.rejects(read,/CACHED_EVIDENCE_INVALID/);
});
test("passing review cannot be used for failure-triggered re-coaching",async()=>{
  const f=fixture();
  await evaluateCaseTeacherCandidate(f);
  const cached={evidence:f.saved[0],evidence_sha256:contentHash(f.saved[0])};
  f.aiCore.call=async()=>{throw Error("unexpected inference");};
  await assert.rejects(()=>evaluateCaseTeacherCandidate({...f,readEvidence:async()=>cached,readOnly:true,readFailure:true}),/FAILURE_REQUIRED/);
});


test("re-coached candidate verifies its distinct settled round and parent accounting",async()=>{
  const f=fixture(),previous=f.packet;
  const parent=await f.aiCore.readTeacherReceipt(previous.revision.binding.case_teacher_effect_id);
  const lineage={parent_effect_id:parent.effect_id,parent_receipt_digest:contentHash(parent),
    parent_candidate_digest:previous.candidate_digest,parent_revision_result_digest:previous.revision.result_digest,
    feedback_digest:"f".repeat(64)};
  const effect="case-teacher-"+contentHash(["case-guidance-v2",previous.initial.result_digest,lineage]);
  const receipt={...parent,effect_id:effect,generation:"gen-2",execution_id:"run-2",receipt_digest:"b".repeat(64)};
  const {result_digest,...old}=previous.revision;
  const revised=hashed({...old,binding:{...old.binding,case_teacher_effect_id:effect,
    teacher_receipt_digest:contentHash(receipt),recoach:lineage}},"result_digest");
  const {candidate_digest,...base}=previous;
  const packet=hashed({...base,revision:revised},"candidate_digest");
  const calls=[];
  f.aiCore.readTeacherReceipt=async id=>{calls.push(id);return id===effect?receipt:parent;};
  const proof=await evaluateCaseTeacherCandidate({...f,packet});
  assert.equal(proof.decision,"PASS");assert.equal(proof.candidate_digest,packet.candidate_digest);
  assert.deepEqual(calls,[effect,parent.effect_id]);
  f.aiCore.readTeacherReceipt=async id=>id===effect?receipt:{...parent,state:"UNKNOWN"};
  await assert.rejects(()=>evaluateCaseTeacherCandidate({...f,packet}),/RECOACH_PARENT_RECEIPT_INVALID/);
  const badRevision=hashed({...old,binding:{...revised.binding,recoach:{...lineage,feedback_digest:"0".repeat(64)}}},"result_digest");
  await assert.rejects(()=>evaluateCaseTeacherCandidate({...f,packet:hashed({...base,revision:badRevision},"candidate_digest")}),/TEACHER_BINDING/);
});


test("new automatic evaluation yields to existing user work but cached result remains readable",async()=>{
  const f=fixture();
  await assert.rejects(()=>evaluateCaseTeacherCandidate({...f,admitEvaluation:async()=>false}),/USER_WORK_ACTIVE/);
  assert.equal(f.saved.length,0);
  const first=await evaluateCaseTeacherCandidate({...f,admitEvaluation:async()=>true});
  const cached={evidence:f.saved[0],evidence_sha256:contentHash(f.saved[0])};
  f.aiCore.call=async()=>{throw Error("unexpected inference");};
  assert.deepEqual(await evaluateCaseTeacherCandidate({...f,readEvidence:async()=>cached,admitEvaluation:async()=>false}),first);
});


test("two-model profile reuses independent proof without invoking student evaluator",async()=>{
  const f=fixture(),first=await evaluateCaseTeacherCandidate(f);
  const cached={evidence:f.saved[0],evidence_sha256:contentHash(f.saved[0])};
  f.aiCore.active_role_profile="QWEN_CODER";
  f.aiCore.preflightRoleGate=async()=>{throw Error("unexpected preflight");};
  f.aiCore.call=async()=>{throw Error("unexpected inference");};
  assert.deepEqual(await evaluateCaseTeacherCandidate({...f,readEvidence:async()=>cached}),first);
  await assert.rejects(()=>evaluateCaseTeacherCandidate(f),/CASE_EVAL_INDEPENDENT_REVIEWER_UNAVAILABLE/);
  assert.equal(f.saved.length,1);
});

test("pinned exact reference evaluates and persists without invoking either student or retired model",async()=>{
  const f=fixture(),{rubric_digest,...base}=f.rubric;
  const rubric=hashed({...base,criteria:[{id:"exact_answer_sha256",
    requirement:"canonical-json-sha256:"+contentHash(f.packet.revision.answer)}]},"rubric_digest");
  f.aiCore.active_role_profile="QWEN_CODER";
  f.aiCore.preflightRoleGate=async()=>{throw Error("unexpected preflight");};
  f.aiCore.call=async()=>{throw Error("unexpected inference");};
  const options={...f,rubric,readRubric:async()=>rubric};
  const proof=await evaluateCaseTeacherCandidate(options);
  assert.equal(proof.decision,"PASS");
  assert.equal(proof.test_digest,rubric.rubric_digest);
  assert.equal(f.saved[0].schema,"debugai.case-exact-reference-evidence/v1");
  const cached={evidence:f.saved[0],evidence_sha256:contentHash(f.saved[0])};
  assert.deepEqual(await evaluateCaseTeacherCandidate({...options,readOnly:true,readEvidence:async()=>cached}),proof);
  const changed={...cached,evidence:{...cached.evidence,actual_answer_sha256:"0".repeat(64)}};
  await assert.rejects(()=>evaluateCaseTeacherCandidate({...options,readOnly:true,readEvidence:async()=>changed}),/CACHED_EVIDENCE_INVALID/);
  const wrong=hashed({...base,criteria:[{...rubric.criteria[0],requirement:"canonical-json-sha256:"+"0".repeat(64)}]},"rubric_digest");
  assert.equal((await evaluateCaseTeacherCandidate({...f,rubric:wrong,readRubric:async()=>wrong})).decision,"FAIL");
  for(const criteria of [[...rubric.criteria,...base.criteria],[{id:"exact_answer_sha256",requirement:"not a digest"}]]){
    const bad=hashed({...base,criteria},"rubric_digest");
    await assert.rejects(()=>evaluateCaseTeacherCandidate({...f,rubric:bad,readRubric:async()=>bad}),/EXACT_REFERENCE_INVALID/);
  }
  f.aiCore.readTeacherReceipt=async()=>({state:"UNKNOWN"});
  await assert.rejects(()=>evaluateCaseTeacherCandidate(options),/TEACHER_RECEIPT_INVALID/);
});

test("native original education uses independent reference and exact trained weight lineage",async()=>{
  const f=fixture(),old=f.packet;
  const version="direct-native-fixture",caseId="native-"+"a".repeat(64);
  const {review_sha256,...sourceBody}=old.source;
  const source=hashed({...sourceBody,schema:"gace.direct-native-review/v1",authority:"DIRECT_ORIGINAL_READ_ONLY",
    dataset_version:version,asset_id:caseId,case_id:caseId},"review_sha256");
  const weight={schema:"gace.ai-core.inference-weight/v1",gate_model:"qwen35",model_id:"Qwen/Qwen3.5-4B",
    status:"NOT_VERIFIED",training_run_id:"native-education-previous",trained_binding_digest:"b".repeat(64),artifact_sha256:"c".repeat(64)};
  const {result_digest,...initialBody}=old.initial;
  const binding={...initialBody.binding,run_id:version,dataset_version:version,asset_id:caseId,case_id:caseId,review_sha256:source.review_sha256};
  const initial=hashed({...initialBody,binding,weight_identity:weight},"result_digest");
  const effect="case-teacher-"+contentHash(["case-guidance-v1",initial.result_digest]);
  const oldReceipt=await f.aiCore.readTeacherReceipt();
  const receipt={...oldReceipt,effect_id:effect};
  f.aiCore.readTeacherReceipt=async()=>receipt;
  const {result_digest:unused,...revisionBody}=old.revision;
  const revision=hashed({...revisionBody,weight_identity:weight,binding:{...revisionBody.binding,...binding,
    baseline_result_digest:initial.result_digest,case_teacher_effect_id:effect,teacher_receipt_digest:contentHash(receipt)}},"result_digest");
  const {candidate_digest,...body}=old;
  const packet=hashed({...body,source,initial,revision},"candidate_digest");
  const {rubric_digest,...rb}=f.rubric;
  const rubric=hashed({...rb,source_review_sha256:source.review_sha256,criteria:[{id:"exact_answer_sha256",
    requirement:"canonical-json-sha256:"+contentHash(revision.answer)}]},"rubric_digest");
  f.aiCore.active_role_profile="QWEN_CODER";
  f.aiCore.call=async()=>{throw Error("unexpected student review");};
  const options={...f,packet,rubric,readRubric:async()=>rubric};
  assert.equal((await evaluateCaseTeacherCandidate(options)).decision,"PASS");
  const {result_digest:ignored,...revBody}=revision;
  const bad=hashed({...revBody,weight_identity:{...weight,artifact_sha256:"0".repeat(64)}},"result_digest");
  await assert.rejects(()=>evaluateCaseTeacherCandidate({...options,packet:hashed({...body,source,initial,revision:bad},"candidate_digest")}),/NATIVE_WEIGHT_BINDING/);
});
