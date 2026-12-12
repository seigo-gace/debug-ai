"use strict";
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto");
const {contentHash}=require("../../orchestrator/durable-contracts.js");
const {DurableWriterLock}=require("../../orchestrator/durable-writer-lock.js");
const {readWeightManifest,writeRuntimeStatus}=require("./teaching-weight-registry.js");
const SCHEMA="debugai.interactive-teaching-kb-candidate/v1";
const {QWEN_MODEL}=require("../adapters/command-model-gate.js");
const {TEACHER_MODEL_ID}=require("./index.js");
const {teachingSandboxContract,studentIdentity,studentModelId,validExecutionUnit,validBaselineSandbox,selectTopic,createExecutionUnit,testSyntheticCode}=require("./teaching.js");
function canonicalReceipt(e){const c=teachingSandboxContract();return e?.action==="package.test"&&e.receipt_contract===c.receipt_contract&&hex(e.candidate_snapshot_digest)&&e.test_sha256===c.test_sha256&&e.assertion_count===c.assertion_count&&e.verified_assertion_count===c.verified_assertion_count&&Array.isArray(e.cases)&&contentHash(e.cases)===contentHash(c.cases);}
const sha=x=>crypto.createHash("sha256").update(x,"utf8").digest("hex");
const hex=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
// Existing teaching stages are ordered; only a receipt between the exact
// final answer and final teacher review may qualify that revision.
function bindFinalEvidence(stages,topic){
  const studentIndex=stages.findLastIndex(s=>s.state==="complete"&&/^student_(attempt|revision)(?:_format_repair)?$/.test(s.phase||""));
  const reviewIndex=stages.findLastIndex(s=>s.model==="deepseek"&&s.state==="complete"&&/^teacher_review_[1-4](?:_format_repair)?$/.test(s.phase||""));
  const student=stages[studentIndex],review=stages[reviewIndex];
  const receipts=stages.slice(studentIndex+1,reviewIndex).filter(s=>s.model==="sandbox"&&s.state==="complete");
  const receipt=receipts.length===1?receipts[0]:null;
  const evidence=receipt?.output;
  const unit=student?.execution_unit;
  const unitDigest=unit?contentHash(unit):null;
  const unitValid=validExecutionUnit(unit,{topic,answer:student?.output,model:student?.model,modelId:student?.model_id})&&
    unit.revision===stages.slice(0,studentIndex+1).filter(studentIdentity).length&&
    evidence?.execution_unit_digest===unitDigest&&review?.execution_unit_digest===unitDigest&&
    review?.review_input_digest===contentHash({answer:student?.output,evidence});
  const valid=unitValid&&studentIndex>=0&&reviewIndex>studentIndex&&studentIdentity(student)&&review?.model_id===TEACHER_MODEL_ID&&review.output?.verdict==="PASS"&&
    receipt?.phase==="sandbox_"+review.phase.match(/^teacher_review_([1-4])/)[1]&&
    typeof student.output?.code==="string"&&typeof evidence?.job_id==="string"&&evidence.job_id.length>0&&
    evidence.pass===true&&evidence.code===0&&evidence.timed_out===false&&
    evidence.candidate_sha256===sha(student.output.code)&&canonicalReceipt(evidence)&&
    Number.isSafeInteger(evidence.assertion_count)&&evidence.assertion_count>0&&Array.isArray(evidence.cases)&&
    evidence.cases.length===evidence.assertion_count&&evidence.cases.every((c,i)=>c.id===i+1&&c.assertion==="PASS");
  return {student:studentIdentity(student)?student:null,review:review||null,sandbox:receipt,binding:valid?{
    execution_unit:unit,execution_unit_digest:unitDigest,review_input_digest:review.review_input_digest,
    student_index:studentIndex,review_index:reviewIndex,student_model:student.model,student_model_id:student.model_id,
    student_phase:student.phase,review_phase:review.phase,review_model_id:review.model_id,receipt_phase:receipt.phase,
    job_id:evidence.job_id,candidate_sha256:evidence.candidate_sha256,test_sha256:evidence.test_sha256,
    answer_digest:contentHash(student.output),review_digest:contentHash(review.output),receipt_digest:contentHash(evidence)
  }:null};
}
// The RED candidate must be distinct from the Sandbox base snapshot; a
// byte-identical replacement is correctly rejected before tests execute.
const historicalRedCode="module.exports=function clamp(n,min,max){return n;}; // intentional negative control\n";
const uuid=x=>typeof x==="string"&&/^[a-f0-9-]{36}$/.test(x);
const knownCost=x=>typeof x==="number"&&Number.isFinite(x)&&x>=0;
function historicalStagesValid(stages){
  if(!Array.isArray(stages)||stages.length!==4)return false;
  const [l,a,s,r]=stages;
  return l?.phase==="teacher_lesson"&&l.state==="complete"&&l.model==="deepseek"&&l.model_id===TEACHER_MODEL_ID&&knownCost(l.cost)&&
    l.output&&Object.keys(l.output).sort().join(",")==="criteria,exercise,lesson"&&Object.values(l.output).every(x=>typeof x==="string"&&x.trim()&&Buffer.byteLength(x)<=6000)&&
    studentIdentity(a)&&a.phase==="student_attempt"&&typeof a.output?.code==="string"&&a.output.code.trim()&&Buffer.byteLength(a.output.code)<=6000&&
    s?.phase==="sandbox_1"&&s.state==="complete"&&s.model==="sandbox"&&s.output?.pass===true&&s.output.code===0&&s.output.timed_out===false&&
    s.output.candidate_sha256===sha(a.output.code)&&hex(s.output.test_sha256)&&
    r?.phase==="teacher_review_1"&&r.state==="complete"&&r.model==="deepseek"&&r.model_id===TEACHER_MODEL_ID&&knownCost(r.cost)&&
    r.output?.verdict==="PASS"&&Object.keys(r.output).sort().join(",")==="correction,feedback,verdict"&&
    Object.values(r.output).every(x=>typeof x==="string"&&Buffer.byteLength(x)<=6000);
}
function legacyDigest(stages){
  const [l,a,s,r]=stages;
  return contentHash({topic:"javascript",verdict:"TEACHER_PASS",verification:"SANDBOX_PASS",review:r.output,student:a.output,sandbox:s.output});
}
function historicalSourceValid(source){
  return source&&Object.keys(source).sort().join(",")==="batch_id,batch_sha256,batch_turn_id,chat_id,chat_sha256,legacy_record_digest,record_id,record_sha256,status_sha256"&&
    uuid(source.record_id)&&uuid(source.chat_id)&&uuid(source.batch_turn_id)&&typeof source.batch_id==="string"&&/^[A-Za-z0-9_-]{1,100}$/.test(source.batch_id)&&
    ["batch_sha256","chat_sha256","legacy_record_digest","record_sha256","status_sha256"].every(k=>hex(source[k]));
}
function historicalRedValid(e){
  const c=teachingSandboxContract();
  return e?.pass===false&&Number.isInteger(e.code)&&e.code!==0&&e.timed_out===false&&e.action==="package.test"&&
    e.candidate_sha256===sha(historicalRedCode)&&e.test_sha256===c.test_sha256&&e.receipt_contract===c.receipt_contract&&
    hex(e.candidate_snapshot_digest)&&e.assertion_count===c.assertion_count&&e.verified_assertion_count===0&&
    contentHash(e.cases)===contentHash(c.cases.map(({id,n,min,max,expected})=>({id,n,min,max,expected,assertion:"NOT_INDIVIDUALLY_VERIFIED"})));
}
function hasHistoricalTrainingEvidence(record){
  const h=record.historical_requalification,b=record.evidence_binding,e=record.sandbox_evidence;
  if(record.topic!=="javascript"||h?.schema!=="debugai.historical-teaching-requalification/v1"||!historicalSourceValid(h.source)||!historicalStagesValid(h.stages)||
     h.source.legacy_record_digest!==legacyDigest(h.stages)||h.historical_stage_digest!==contentHash(h.stages)||
     h.teacher_free_baseline_status!=="NOT_AVAILABLE"||!historicalRedValid(h.red_receipt)||h.red_receipt_digest!==contentHash(h.red_receipt))return false;
  const [lesson,student,oldSandbox,review]=h.stages;
  return contentHash(record.teacher_lesson)===contentHash(lesson.output)&&contentHash(record.student_answer)===contentHash(student.output)&&
    contentHash(record.teacher_review)===contentHash(review.output)&&b?.kind==="HISTORICAL_REQUALIFICATION"&&
    b.historical_stage_digest===h.historical_stage_digest&&b.source_digest===contentHash(h.source)&&
    validExecutionUnit(b.execution_unit,{topic:record.topic,answer:record.student_answer,model:student.model,modelId:student.model_id})&&
    b.execution_unit_digest===contentHash(b.execution_unit)&&e?.execution_unit_digest===b.execution_unit_digest&&
    b.answer_digest===contentHash(student.output)&&b.review_digest===contentHash(review.output)&&b.receipt_digest===contentHash(e)&&
    b.candidate_sha256===sha(student.output.code)&&e.candidate_sha256===b.candidate_sha256&&e.test_sha256===b.test_sha256&&
    e.test_sha256===h.red_receipt.test_sha256&&e.job_id!==h.red_receipt.job_id&&e.pass===true&&e.code===0&&e.timed_out===false&&canonicalReceipt(e);
}
function hasBoundTrainingEvidence(record){
  if(record?.historical_requalification)return hasHistoricalTrainingEvidence(record);
  const b=record?.evidence_binding,e=record?.sandbox_evidence,a=record?.student_answer,r=record?.teacher_review;
  if(!b||!e||!a||!r||typeof a.code!=="string")return false;
  return validExecutionUnit(b.execution_unit,{topic:record.topic,answer:a,model:b.student_model,modelId:b.student_model_id})&&
    b.execution_unit_digest===contentHash(b.execution_unit)&&e.execution_unit_digest===b.execution_unit_digest&&
    b.review_input_digest===contentHash({answer:a,evidence:e})&&
    studentIdentity({state:"complete",phase:b.student_phase,model:b.student_model,model_id:b.student_model_id})&&
    b.review_model_id===TEACHER_MODEL_ID&&/^teacher_review_[1-4](?:_format_repair)?$/.test(b.review_phase||"")&&
    b.receipt_phase==="sandbox_"+b.review_phase.match(/^teacher_review_([1-4])/)[1]&&
    Number.isSafeInteger(b.student_index)&&Number.isSafeInteger(b.review_index)&&b.student_index>=0&&b.review_index>b.student_index&&
    r.verdict==="PASS"&&e.pass===true&&e.code===0&&e.timed_out===false&&typeof e.job_id==="string"&&e.job_id.length>0&&
    b.job_id===e.job_id&&b.candidate_sha256===e.candidate_sha256&&e.candidate_sha256===sha(a.code)&&canonicalReceipt(e)&&
    b.test_sha256===e.test_sha256&&Number.isSafeInteger(e.assertion_count)&&e.assertion_count>0&&
    Array.isArray(e.cases)&&e.cases.length===e.assertion_count&&e.cases.every((c,i)=>c.id===i+1&&c.assertion==="PASS")&&
    b.answer_digest===contentHash(a)&&b.review_digest===contentHash(r)&&b.receipt_digest===contentHash(e);
}
function fail(code){const e=new Error(code);e.code=code;throw e;}
function storeRoot(runtimeRoot){
  if(!runtimeRoot||!path.isAbsolute(runtimeRoot))fail("TEACHING_KB_RUNTIME_INVALID");
  const root=path.join(runtimeRoot,"teaching-kb");
  for(const sub of ["","candidates","export"]){
    const p=path.join(root,sub);fs.mkdirSync(p,{recursive:true,mode:0o700});
    const st=fs.lstatSync(p);if(!st.isDirectory()||st.isSymbolicLink()||(st.mode&0o077))fail("TEACHING_KB_STORE_INVALID");
  }
  return root;
}
function writeAtomicText(file,value){
  const tmp=file+"."+crypto.randomUUID()+".tmp";let fd;
  try{
    fd=fs.openSync(tmp,"wx",0o600);fs.writeFileSync(fd,value);fs.fsyncSync(fd);fs.closeSync(fd);fd=undefined;
    fs.renameSync(tmp,file);const d=fs.openSync(path.dirname(file),fs.constants.O_RDONLY|fs.constants.O_DIRECTORY|fs.constants.O_NOFOLLOW);
    try{fs.fsyncSync(d);}finally{fs.closeSync(d);}
  }finally{if(fd!==undefined)fs.closeSync(fd);if(fs.existsSync(tmp))fs.unlinkSync(tmp);}
}
function writeAtomic(file,value){writeAtomicText(file,JSON.stringify(value)+"\n");}
function readRecord(file){
  const st=fs.lstatSync(file);if(!st.isFile()||st.isSymbolicLink())fail("TEACHING_KB_RECORD_INVALID");
  try{return JSON.parse(fs.readFileSync(file,"utf8"));}catch{fail("TEACHING_KB_RECORD_INVALID");}
}
function stableId(digest){return digest.slice(0,8)+"-"+digest.slice(8,12)+"-5"+digest.slice(13,16)+"-8"+digest.slice(17,20)+"-"+digest.slice(20,32);}
// Preserve the actual teacher-free attempt in the same immutable evidence
// record as the instructed answer. Legacy candidates without this field
// retain their existing digest and are never relabelled as baseline evidence.
function validBaselineEvidence(value,topic){
  const s=value?.stage,o=s?.output,fields=selectTopic(topic).code?["answer","code","verification"]:["answer","verification"];
  return !!s&&!!o&&typeof o==="object"&&!Array.isArray(o)&&
    ["stage,stage_digest","sandbox,stage,stage_digest"].includes(Object.keys(value).sort().join(","))&&
    /^student_baseline(?:_format_repair)?$/.test(s.phase||"")&&s.state==="complete"&&
    studentModelId(s.model)!==null&&s.model_id===studentModelId(s.model)&&
    Object.keys(o).sort().join(",")===fields.join(",")&&
    Object.values(o).every(v=>typeof v==="string"&&v.trim()&&Buffer.byteLength(v)<=6000)&&
    value.stage_digest===contentHash(s)&&(!Object.hasOwn(value,"sandbox")||validBaselineSandbox(value.sandbox,{topic,stage:s}));
}
function baselineEvidence(result,topic){
  const stages=result.stages||[],matches=stages.map((s,i)=>({s,i})).filter(({s})=>s.state==="complete"&&/^student_baseline(?:_format_repair)?$/.test(s.phase||""));
  const reused=(result.reused_stages||[]).filter(s=>!s.evidence_only&&/^student_baseline(?:_format_repair)?$/.test(s?.phase||""));
  if(result.baseline_status!=="RECORDED_NOT_INDEPENDENTLY_VERIFIED"){
    if(matches.length||reused.length)fail("TEACHING_KB_BASELINE_BINDING_INVALID");
    return null;
  }
  if(matches.length+reused.length!==1)fail("TEACHING_KB_BASELINE_BINDING_INVALID");
  let evidence;
  if(matches.length){
    const {s,i}=matches[0];
    if(stages.slice(0,i).some(x=>x.model==="deepseek"))fail("TEACHING_KB_BASELINE_BINDING_INVALID");
    evidence={stage:s,stage_digest:contentHash(s)};
  }else{
    const item=reused[0];
    if(!item.source||item.phase!==item.stage?.phase)fail("TEACHING_KB_BASELINE_BINDING_INVALID");
    evidence={stage:item.stage,stage_digest:item.stage_digest};
  }
  if(result.baseline_sandbox){
    if(matches.length){
      const {i}=matches[0],lessonIndex=stages.findIndex(s=>s.model==="deepseek");
      const receipts=stages.slice(i+1,lessonIndex<0?undefined:lessonIndex).filter(s=>s.phase==="sandbox_baseline"&&s.model==="sandbox"&&s.state==="complete");
      if(receipts.length!==1||contentHash(receipts[0].output)!==contentHash(result.baseline_sandbox))fail("TEACHING_KB_BASELINE_BINDING_INVALID");
    }
    evidence.sandbox=result.baseline_sandbox;
  }
  if(!validBaselineEvidence(evidence,topic))fail("TEACHING_KB_BASELINE_BINDING_INVALID");
  return evidence;
}
function assertRecordIntegrity(record){
  const evidence={topic:record.topic,verdict:record.verdict,verification:record.verification,
    teacher_lesson:record.teacher_lesson,student_answer:record.student_answer,
    teacher_review:record.teacher_review,sandbox_evidence:record.sandbox_evidence,
    evidence_binding:record.evidence_binding,
    ...(Object.hasOwn(record,"baseline_evidence")?{baseline_evidence:record.baseline_evidence}:{}),
    ...(Object.hasOwn(record,"historical_requalification")?{historical_requalification:record.historical_requalification}:{})};
  if(Object.hasOwn(record,"baseline_evidence")&&!validBaselineEvidence(record.baseline_evidence,record.topic))
    fail("TEACHING_KB_BASELINE_BINDING_INVALID");
  if(record.schema!==SCHEMA||!hex(record.digest)||record.id!==stableId(record.digest)||
    contentHash(evidence)!==record.digest||record.training_eligible!==
    (record.verdict==="TEACHER_PASS"&&record.verification==="SANDBOX_PASS"&&hasBoundTrainingEvidence(record)))
    fail("TEACHING_KB_RECORD_INTEGRITY_INVALID");
}
function appendOnce(file,line){
  let raw="";if(fs.existsSync(file)){const st=fs.lstatSync(file);if(!st.isFile()||st.isSymbolicLink())fail("TEACHING_KB_EXPORT_INVALID");raw=fs.readFileSync(file,"utf8");}
  const rows=raw.split("\n").filter(Boolean).map(s=>{try{return JSON.parse(s);}catch{fail("TEACHING_KB_EXPORT_INVALID");}});
  const matches=rows.filter(x=>x&&x.source_id===line.source_id);
  if(matches.length){
    if(matches.length!==1||contentHash(matches[0])!==contentHash(line))fail("TEACHING_KB_EXPORT_CONFLICT");
    return;
  }
  writeAtomicText(file,(raw&&!raw.endsWith("\n")?raw+"\n":raw)+JSON.stringify(line)+"\n");
}
async function verifyRegistration(record,tgserver){
  if(typeof tgserver?.search!=="function")return false;
  try{
    const hits=await tgserver.search(record.id);
    return Array.isArray(hits)&&hits.some(hit=>{
      let payload=hit?.message??hit;
      if(typeof payload==="string"){try{payload=JSON.parse(payload);}catch{return false;}}
      return payload?.teaching_record_id===record.id&&payload.digest===record.digest&&payload.topic===record.topic&&payload.confirmed===record.training_eligible;
    });
  }catch{return false;}
}
function lastReview(stages){return (stages||[]).filter(s=>s.model==="deepseek"&&s.state==="complete"&&/^teacher_review_[1-4](?:_format_repair)?$/.test(s.phase)).at(-1)?.output||null;}
function buildRecord({runtimeRoot,batchId,chatId,topic,result}){
  if(!result||result.schema!=="debugai.interactive-teaching/v1")fail("TEACHING_KB_RESULT_INVALID");
  // Earlier completed code stages stay separate from current provider spend.
  // Recover their exact chronology for the existing evidence binder.
  const resumed=(result.reused_stages||[]).filter(x=>Object.hasOwn(x,"checkpoint_index")).sort((a,b)=>a.checkpoint_index-b.checkpoint_index);
  if(resumed.some((x,i)=>x.checkpoint_index!==i||!x.source||!x.stage||!["complete","failed"].includes(x.stage.state)||x.phase!==x.stage.phase||x.stage_digest!==contentHash(x.stage)))fail("TEACHING_KB_RESUMED_EVIDENCE_INVALID");
  const evidenceStages=[...resumed.map(x=>x.stage),...(result.stages||[])];
  const bound=bindFinalEvidence(evidenceStages,topic);
  const review=bound.review?.output||lastReview(evidenceStages);
  const sandbox=bound.sandbox;
  const student=bound.student;
  const lesson=(result.stages||[]).findLast(s=>/^teacher_lesson(?:_format_repair)?$/.test(s.phase||"")&&s.model==="deepseek"&&s.state==="complete");
  // A resumed teacher lesson belongs to its original execution. It must
  // survive the current result without duplicating provider spend or stages.
  let reusedLesson=null;
  if(!lesson){
    const entries=(result.reused_stages||[]).filter(x=>!x.evidence_only&&/^teacher_lesson(?:_format_repair)?$/.test(x?.phase||"")&&x.stage);
    if(entries.length===1){
      const r=entries[0],s=r.stage,o=s.output;
      if(r.source&&typeof r.source==="object"&&!Array.isArray(r.source)&&
        Object.keys(s).sort().join(",")==="model,model_id,output,phase,state"&&
        s.phase===r.phase&&s.state==="complete"&&s.model==="deepseek"&&s.model_id===TEACHER_MODEL_ID&&
        r.stage_digest===contentHash(s)&&o&&typeof o==="object"&&!Array.isArray(o)&&
        Object.keys(o).sort().join(",")==="criteria,exercise,lesson"&&
        Object.values(o).every(x=>typeof x==="string"&&x.trim()&&Buffer.byteLength(x)<=6000)){
        reusedLesson=o;
      }
    }
  }
  const baseline=baselineEvidence(result,topic);
  const evidence={topic,verdict:result.verdict,verification:result.verification,teacher_lesson:lesson?.output||reusedLesson||null,student_answer:student?.output||null,teacher_review:review,sandbox_evidence:sandbox?.output||null,evidence_binding:bound.binding,...(baseline?{baseline_evidence:baseline}:{})};
  const digest=contentHash(evidence);
  return {schema:SCHEMA,id:stableId(digest),batch_id:batchId||null,chat_id:chatId||null,sources:[{batch_id:batchId||null,chat_id:chatId||null}],...evidence,digest,training_eligible:result.verdict==="TEACHER_PASS"&&result.verification==="SANDBOX_PASS"&&!!bound.binding,kb_promoted:false,promotion_error:null,registration:{status:"PENDING"},created_at:new Date().toISOString()};
}
// Existing owner supplies exact bytes read from the archived local runtime.
// Source records are never overwritten and the fresh verification is not
// inserted into the historical teacher's chronology.
function historicalSource(raw){
  const fields=["record","chat","batch","status"];
  if(!raw||Object.keys(raw).sort().join(",")!=="batch,chat,record,status"||
     fields.some(k=>!Buffer.isBuffer(raw[k])||raw[k].length<1||raw[k].length>2*1024*1024))fail("TEACHING_HISTORICAL_SOURCE_INVALID");
  let old,chat,batch,status;
  try{[old,chat,batch,status]=fields.map(k=>JSON.parse(raw[k].toString("utf8")));}catch{fail("TEACHING_HISTORICAL_SOURCE_INVALID");}
  if(old?.schema!==SCHEMA||!uuid(old.id)||old.topic!=="javascript"||old.verdict!=="TEACHER_PASS"||old.verification!=="SANDBOX_PASS"||
    !uuid(old.chat_id)||typeof old.batch_id!=="string"||!/^[A-Za-z0-9_-]{1,100}$/.test(old.batch_id)||
    status?.id!==old.batch_id||!Array.isArray(status.lessons))fail("TEACHING_HISTORICAL_SOURCE_INVALID");
  const lessons=status.lessons.filter(x=>x.topic==="javascript"&&uuid(x.id));
  if(lessons.length!==1||chat?.id!==old.chat_id||batch?.id!==lessons[0].id||
     !Array.isArray(chat.turns)||chat.turns.length!==1||!Array.isArray(batch.turns)||batch.turns.length!==1)fail("TEACHING_HISTORICAL_SOURCE_INVALID");
  const stages=chat.turns[0]?.teaching?.stages,other=batch.turns[0]?.teaching?.stages;
  if(!historicalStagesValid(stages)||!historicalStagesValid(other)||contentHash(stages)!==contentHash(other)||
    old.digest!==legacyDigest(stages)||contentHash(old.teacher_lesson)!==contentHash(stages[0].output)||
    contentHash(old.student_answer)!==contentHash(stages[1].output)||contentHash(old.sandbox_evidence)!==contentHash(stages[2].output)||
    contentHash(old.teacher_review)!==contentHash(stages[3].output))fail("TEACHING_HISTORICAL_BINDING_INVALID");
  const source={record_id:old.id,chat_id:old.chat_id,batch_id:old.batch_id,batch_turn_id:lessons[0].id,legacy_record_digest:old.digest,
    record_sha256:sha(raw.record),chat_sha256:sha(raw.chat),batch_sha256:sha(raw.batch),status_sha256:sha(raw.status)};
  if(!historicalSourceValid(source))fail("TEACHING_HISTORICAL_SOURCE_INVALID");
  return {source,stages};
}
async function requalifyHistoricalTeachingCandidate({runtimeRoot,tgserver,sourceBytes,sandbox}){
  const {source,stages}=historicalSource(sourceBytes);
  const root=storeRoot(runtimeRoot),sourceDigest=contentHash(source),topic="javascript";
  // Exact archived source has already been verified: reuse the existing
  // immutable result rather than running the same independent job again.
  for(const name of fs.readdirSync(path.join(root,"candidates")).filter(n=>n.endsWith(".json"))){
    const prior=readRecord(path.join(root,"candidates",name));
    if(prior.historical_requalification&&contentHash(prior.historical_requalification.source)===sourceDigest){
      assertRecordIntegrity(prior);
      return persistBuiltRecord({runtimeRoot,tgserver,topic,result:{verdict:prior.verdict,verification:prior.verification},record:prior});
    }
  }
  const run=sandbox||((code,opts)=>testSyntheticCode(code,{runtimeRoot,...opts}));
  const red=await run(historicalRedCode,{});
  if(!historicalRedValid(red))fail("TEACHING_HISTORICAL_RED_NOT_VERIFIED");
  const student=stages[1],answer=student.output;
  const unit=createExecutionUnit({topic,revision:1,model:student.model,modelId:student.model_id,answer,weight:null});
  const receipt=await run(answer.code,{executionUnit:unit});
  const h={schema:"debugai.historical-teaching-requalification/v1",source,stages,historical_stage_digest:contentHash(stages),
    teacher_free_baseline_status:"NOT_AVAILABLE",red_receipt:red,red_receipt_digest:contentHash(red)};
  const b={kind:"HISTORICAL_REQUALIFICATION",execution_unit:unit,execution_unit_digest:contentHash(unit),
    source_digest:sourceDigest,historical_stage_digest:h.historical_stage_digest,candidate_sha256:sha(answer.code),
    test_sha256:teachingSandboxContract().test_sha256,answer_digest:contentHash(answer),review_digest:contentHash(stages[3].output),receipt_digest:contentHash(receipt)};
  const evidence={topic,verdict:"TEACHER_PASS",verification:"SANDBOX_PASS",teacher_lesson:stages[0].output,student_answer:answer,
    teacher_review:stages[3].output,sandbox_evidence:receipt,evidence_binding:b,historical_requalification:h};
  if(!hasHistoricalTrainingEvidence(evidence))fail("TEACHING_HISTORICAL_GREEN_NOT_VERIFIED");
  const digest=contentHash(evidence),record={schema:SCHEMA,id:stableId(digest),batch_id:source.batch_id,chat_id:source.chat_id,
    sources:[{batch_id:source.batch_id,chat_id:source.chat_id}],...evidence,digest,training_eligible:true,kb_promoted:false,promotion_error:null,
    registration:{status:"PENDING"},created_at:new Date().toISOString()};
  return persistBuiltRecord({runtimeRoot,tgserver,topic,result:{verdict:record.verdict,verification:record.verification},record});
}
async function persistTeachingCandidate({runtimeRoot,tgserver,batchId,chatId,topic,result}){
  return persistBuiltRecord({runtimeRoot,tgserver,topic,result,record:buildRecord({runtimeRoot,batchId,chatId,topic,result})});
}
async function persistBuiltRecord({runtimeRoot,tgserver,topic,result,record}){

  const root=storeRoot(runtimeRoot),writer=DurableWriterLock.acquire({root:path.join(root,".writer")});
  try{
  const candidateFile=path.join(root,"candidates",record.id+".json");
  if(fs.existsSync(candidateFile)){
    const existing=readRecord(candidateFile);
    assertRecordIntegrity(existing);
    if(existing.schema!==SCHEMA||existing.id!==record.id||existing.digest!==record.digest||existing.training_eligible!==record.training_eligible)fail("TEACHING_KB_RECORD_CONFLICT");
    const sources=existing.sources||[{batch_id:existing.batch_id||null,chat_id:existing.chat_id||null}];
    for(const source of record.sources)if(!sources.some(s=>s.batch_id===source.batch_id&&s.chat_id===source.chat_id))sources.push(source);
    record={...existing,sources};
  }
  assertRecordIntegrity(record);
  writer.assertWritable();writeAtomic(candidateFile,record);
  const exportLine={schema:"debugai.teacher-training-candidate/v1",source_schema:SCHEMA,source_id:record.id,topic,verdict:record.verdict,verification:record.verification,digest:record.digest,training_eligible:record.training_eligible,dataset_split:record.training_eligible?"sft":"heldout",messages:null};
  if(record.training_eligible&&studentMessages(record)){
    exportLine.messages=studentMessages(record);
    appendOnce(path.join(root,"export","sft-candidates.jsonl"),exportLine);
  }else{
    appendOnce(path.join(root,"export","review-candidates.jsonl"),exportLine);
  }
  let kb_status="STORED_LOCAL";
  const weight=readWeightManifest();
  writeRuntimeStatus(runtimeRoot,weight);
  let weight_update=!!weight.weight_update;
  if(tgserver&&typeof tgserver.promote==="function"){
    const state=record.registration?.status||"PENDING";
    if(state==="PENDING"){
      // Persist dispatch intent before sending. An ambiguous acknowledgement
      // may only be reconciled by readback, never a blind duplicate promote.
      record.registration={status:"DISPATCHING",started_at:new Date().toISOString()};
      writer.assertWritable();writeAtomic(candidateFile,record);
      try{
        const summary="teaching:"+topic+":"+result.verdict+":"+result.verification;
        const receipt=await tgserver.promote({kind:record.training_eligible?"validation":"failed_fix_worth_avoiding",confirmed:record.training_eligible,summary,teaching_record_id:record.id,topic,verdict:result.verdict,verification:result.verification,digest:record.digest});
        if(!["accepted","duplicate"].includes(receipt?.status))fail("TEACHING_KB_INGEST_RECEIPT_INVALID");
        record.registration={status:"ACCEPTED_UNVERIFIED",receipt_status:receipt.status,accepted_at:new Date().toISOString()};
        record.kb_promoted=true;record.promotion_error=null;
      }catch(error){
        record.registration={status:"AMBIGUOUS",error:/^[A-Z0-9_]{1,100}$/.test(error?.code||"")?error.code:"TEACHING_KB_INGEST_UNCONFIRMED"};
        record.promotion_error=record.registration.error;
      }
      writer.assertWritable();writeAtomic(candidateFile,record);
    }
    if(record.registration.status!=="VERIFIED"&&await verifyRegistration(record,tgserver)){
      record.registration={...record.registration,status:"VERIFIED",readback_at:new Date().toISOString()};
      record.kb_promoted=true;record.promotion_error=null;
      writer.assertWritable();writeAtomic(candidateFile,record);
    }
    kb_status=["ACCEPTED_UNVERIFIED","VERIFIED"].includes(record.registration.status)?"TGSERVER_KB_INGESTED":record.training_eligible?"TGSERVER_PROMOTION_FAILED":"STORED_LOCAL_ONLY";
  }
  return {...result,kb_status,weight_update,weight_status:weight.weight_status||null,kb_record_id:record.id,kb_registration_status:record.registration?.status||"PENDING",kb_training_eligible:record.training_eligible,kb_evidence_binding_digest:record.evidence_binding?contentHash(record.evidence_binding):null};
  }finally{writer.close();}
}
function studentMessages(record){
  if(!hasBoundTrainingEvidence(record))return null;
  const user=JSON.stringify({topic:record.topic,task:selectTopic(record.topic).task});
  return [{role:"system",content:"Synthetic code exercise. Return the complete candidate code; no execution or training authority."},{role:"user",content:user},{role:"assistant",content:record.student_answer.code}];
}
// Exact case and rubric are immutable. Use the existing teaching store and
// its native writer lock; no new database, public endpoint or external call.
async function evaluateAndPersistCaseTeacherCandidate({runtimeRoot,packet,rubric,aiCore,readRubric,readOnly=false,readFailure=false,admitEvaluation=null}={}){
  const {caseEvaluationInput,evaluateCaseTeacherCandidate}=require("./teaching-distill-adapter.js");
  caseEvaluationInput(packet,rubric);
  const root=storeRoot(runtimeRoot);
  const identity=contentHash([packet.candidate_digest,rubric.rubric_digest]);
  // Keep independent evaluation evidence out of the legacy candidate scan.
  const evidenceDir=path.join(root,"case-evaluations");
  fs.mkdirSync(evidenceDir,{mode:0o700,recursive:true});
  const dirStat=fs.lstatSync(evidenceDir);
  if(!dirStat.isDirectory()||dirStat.isSymbolicLink()||dirStat.uid!==process.geteuid()||(dirStat.mode&0o077))fail("CASE_EVAL_STORE_INVALID");
  const file=path.join(evidenceDir,identity+".json");
  // Published evaluation records are immutable and atomically renamed.
  // A receipt-only lookup must not occupy the writer during another case.
  const writer=readOnly?null:DurableWriterLock.acquire({root:path.join(root,".writer")});
  try{
    const readEvidence=async()=>{
      if(writer)writer.assertHeld();
      let st;try{st=fs.lstatSync(file);}catch(e){if(e.code==="ENOENT")return null;throw e;}
      if(!st.isFile()||st.isSymbolicLink()||st.nlink!==1||st.uid!==process.geteuid()||(st.mode&0o077)||st.size>2*1024*1024)fail("CASE_EVAL_STORE_INVALID");
      return readRecord(file);
    };
    const recordEvidence=async(evidence,evidence_sha256)=>{
      if(!writer)fail("CASE_EVAL_READ_ONLY");
      writer.assertWritable();
      const previous=await readEvidence();
      if(previous!==null){
        if(previous.evidence_sha256!==evidence_sha256||contentHash(previous.evidence)!==evidence_sha256)fail("CASE_EVAL_STORE_CONFLICT");
        return previous;
      }
      const saved={evidence,evidence_sha256};
      if(Buffer.byteLength(JSON.stringify(saved))>2*1024*1024)fail("CASE_EVAL_STORE_INVALID");
      writeAtomic(file,saved);
      return readEvidence();
    };
    return await evaluateCaseTeacherCandidate({packet,rubric,aiCore,readRubric,readEvidence,recordEvidence,readOnly,readFailure,admitEvaluation});
  }finally{if(writer)writer.close();}
}
function kbStatusForResult(result){if(result?.kb_record_id)return result.kb_status||"STORED_LOCAL";return "NOT_CONNECTED";}
module.exports={SCHEMA,buildRecord,persistTeachingCandidate,requalifyHistoricalTeachingCandidate,kbStatusForResult,studentMessages,hasBoundTrainingEvidence,assertRecordIntegrity,evaluateAndPersistCaseTeacherCandidate};