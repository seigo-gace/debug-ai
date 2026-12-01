"use strict";
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto");
const {contentHash}=require("../../orchestrator/durable-contracts.js");
const {DurableWriterLock}=require("../../orchestrator/durable-writer-lock.js");
const {readWeightManifest,writeRuntimeStatus}=require("./teaching-weight-registry.js");
const SCHEMA="debugai.interactive-teaching-kb-candidate/v1";
const {QWEN_MODEL}=require("../adapters/command-model-gate.js");
const {TEACHER_MODEL_ID}=require("./index.js");
const {teachingSandboxContract,studentIdentity,studentModelId,validExecutionUnit,validBaselineSandbox,selectTopic}=require("./teaching.js");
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
function hasBoundTrainingEvidence(record){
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
  const reused=(result.reused_stages||[]).filter(s=>/^student_baseline(?:_format_repair)?$/.test(s?.phase||""));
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
    ...(Object.hasOwn(record,"baseline_evidence")?{baseline_evidence:record.baseline_evidence}:{})};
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
  const bound=bindFinalEvidence(result.stages||[],topic);
  const review=bound.review?.output||lastReview(result.stages);
  const sandbox=bound.sandbox;
  const student=bound.student;
  const lesson=(result.stages||[]).findLast(s=>/^teacher_lesson(?:_format_repair)?$/.test(s.phase||"")&&s.model==="deepseek"&&s.state==="complete");
  // A resumed teacher lesson belongs to its original execution. It must
  // survive the current result without duplicating provider spend or stages.
  let reusedLesson=null;
  if(!lesson){
    const entries=(result.reused_stages||[]).filter(x=>/^teacher_lesson(?:_format_repair)?$/.test(x?.phase||"")&&x.stage);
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
async function persistTeachingCandidate({runtimeRoot,tgserver,batchId,chatId,topic,result}){
  let record=buildRecord({runtimeRoot,batchId,chatId,topic,result});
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
function kbStatusForResult(result){if(result?.kb_record_id)return result.kb_status||"STORED_LOCAL";return "NOT_CONNECTED";}
module.exports={SCHEMA,buildRecord,persistTeachingCandidate,kbStatusForResult,studentMessages,hasBoundTrainingEvidence,assertRecordIntegrity};