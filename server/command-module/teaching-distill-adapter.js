"use strict";
const {contentHash}=require("../../orchestrator/durable-contracts.js");
const {STANDALONE_SYSTEM,makePacket,validateCandidate}=require("./index.js");
const {selectTopic}=require("./teaching.js");
const {hasBoundTrainingEvidence,assertRecordIntegrity}=require("./teaching-kb-store.js");
const KB_SCHEMA="debugai.interactive-teaching-kb-candidate/v1";
const OUT_SCHEMA="debugai.teacher-training-candidate/v1";
const TEACHER="deepseek/deepseek-v4.1-flash-1017";
const STUDENT="Qwen/Qwen3.5-4B";
const fail=code=>{const e=new Error(code);e.code=code;throw e;};
const clip=(text,max)=>{if(typeof text!=="string")return"";const t=text.trim();return t.length<=max?t:t.slice(0,max-1)+"…";};
function str(v,code){if(typeof v!=="string"||!v.trim())fail(code);return v.trim();}
function lines(text,max=6){return text.split(/[。\n]/).map(s=>s.trim()).filter(Boolean).slice(0,max);}
function requireRecord(record){
  if(!record||record.schema!==KB_SCHEMA||typeof record.id!=="string"||!record.id.trim()||typeof record.topic!=="string")fail("TEACHING_DISTILL_RECORD_INVALID");
  if(!record.teacher_lesson||typeof record.teacher_lesson!=="object")fail("TEACHING_DISTILL_LESSON_MISSING");
  return record;
}
function taskPacket(record,{recovery=false}={}){
  requireRecord(record);
  const case_id=recovery?`itc-rec-${record.topic}-${record.id}`:`itc-${record.topic}-${record.id}`;
  let instruction=str(selectTopic(record.topic).task,"TEACHING_DISTILL_INSTRUCTION_MISSING");
  let context="Fixed synthetic exercise; source record:"+record.id+"; exact candidate and test receipt required.";
  const evidence=[];
  if(record.sandbox_evidence?.pass===true){
    const s=record.sandbox_evidence;
    evidence.push({evidence_id:case_id+"_obs_1",observation:`sandbox package.test pass=${s.pass} exit_code=${s.code} assertion_count=${s.assertion_count} candidate_sha256=${s.candidate_sha256} test_sha256=${s.test_sha256}`});
  }else if(record.verdict==="TEACHER_PASS"){
    evidence.push({evidence_id:case_id+"_obs_1",observation:"teacher_review verdict PASS; independent sandbox execution not attached."});
  }else if(record.teacher_review?.verdict==="REVISE"){
    evidence.push({evidence_id:case_id+"_obs_1",observation:"teacher_review verdict REVISE; prior student attempt did not meet criteria."});
  }else{
    fail("TEACHING_DISTILL_EVIDENCE_MISSING");
  }
  if(recovery){
    context=clip(context+"\nprior_student_answer_digest:"+contentHash(record.student_answer||{}),1600);
    if(record.teacher_review?.feedback)context=clip(context+"\nteacher_feedback:"+clip(record.teacher_review.feedback,500),1900);
  }
  const packet=makePacket({case_id,instruction,context,evidence,data_class:"SYNTHETIC_QUALIFICATION"});
  return {case_id,packet};
}
function assistantSft(record,{case_id,packet}){
  requireRecord(record);
  if(!(record.verdict==="TEACHER_PASS"&&record.verification==="SANDBOX_PASS"&&record.training_eligible===true&&hasBoundTrainingEvidence(record)))fail("TEACHING_DISTILL_SFT_INELIGIBLE");
  const student=record.student_answer;
  if(!student||typeof student.answer!=="string")fail("TEACHING_DISTILL_STUDENT_MISSING");
  // The independent receipt covers the exact code, not arbitrary prose from
  // either model. Preserve that code without clipping or rewriting the target.
  if(typeof student.code!=="string"||!student.code.trim()||Buffer.byteLength(student.code)>6000)fail("TEACHING_DISTILL_CODE_INVALID");
  const s=record.sandbox_evidence;
  const plan={disposition:"PLAN",
    expected_decision:"固定の合成課題に対し、検証済みのclamp.jsを使用する。",
    action_plan:["correction のコードをclamp.jsの候補として使用する。","同一の固定テストで再検証し、実測結果を確認する。"],
    model_selection:{roles:[],policy:"Synthetic code candidate; independent Sandbox evidence, no execution authority."},
    tool_selection:"独立Sandboxの固定テスト",
    correction:student.code,
    verification:`記録されたSandbox結果: pass=${s.pass}, exit_code=${s.code}, assertion_count=${s.assertion_count}。この固定テスト以外の成功は未確認。`,
    completion_criteria:"候補コードとテストのSHA-256が対応し、全固定テストに合格すること。",
    evidence_refs:[case_id+"_obs_1"],
    unknowns:[]};
  validateCandidate(JSON.stringify(plan),packet);
  return plan;
}
function assistantRecovery(){fail("TEACHING_DISTILL_RECOVERY_UNVERIFIED");}
function buildTeacherRow(record,{split}={}){
  requireRecord(record);
  const recovery=split==="recovery";
  if(split==="sft")assertRecordIntegrity(record);
  // A teacher correction alone is not independently verified supervision.
  if(recovery)fail("TEACHING_DISTILL_RECOVERY_UNVERIFIED");
  const {case_id,packet}=taskPacket(record,{recovery});
  const assistant=recovery?assistantRecovery(record,{case_id,packet}):assistantSft(record,{case_id,packet});
  const messages=[{role:"system",content:STANDALONE_SYSTEM},{role:"user",content:JSON.stringify({task:packet})},{role:"assistant",content:JSON.stringify(assistant)}];
  return {schema:OUT_SCHEMA,case_id,scenario_group:case_id,scenario_family:"interactive:"+record.topic,dataset_split:recovery?"recovery":"sft",
    teacher_model:TEACHER,student_model:STUDENT,
    source_schema:KB_SCHEMA,source_id:record.id,source_digest:record.digest||null,
    execution_unit_digest:record.evidence_binding.execution_unit_digest,student_execution_unit:record.evidence_binding.execution_unit,
    ...(record.historical_requalification?{historical_requalification_digest:contentHash(record.historical_requalification)}:{}),
    evidence_digest:contentHash(record.evidence_binding),semantic_digest:contentHash({topic:record.topic,code:record.student_answer.code,test_sha256:record.sandbox_evidence.test_sha256}),
    interactive_topic:record.topic,interactive_verdict:record.verdict,interactive_verification:record.verification,
    input_digest:contentHash(packet),prompt_digest:contentHash({system:messages[0].content,user:messages[1].content}),
    output_digest:contentHash(assistant),messages,example_digest:contentHash(messages),
    telemetry:{queue_wait_ms:null,upstream_request_wall_ms:null,role_wall_ms:null,prompt_tokens:null,completion_tokens:null,total_tokens:null,cost:null},
    verification_status:recovery?"interactive_teaching_recovery":"interactive_teaching_sandbox_pass",
    training_execution_allowed:false,execution_authority:"NONE",
    provenance:"interactive_teaching_kb",normalized_string_fields:["tool_selection","verification","completion_criteria"],
    independent_check:recovery?"TEACHER_CORRECTION_BOUND":"SANDBOX_BOUND"};
}
function classifyRecord(record,{includeRow=false}={}){
  try{requireRecord(record);}catch(e){return {eligible:false,split:null,reason:e.code||"TEACHING_DISTILL_RECORD_INVALID"};}
  if(record.training_eligible===true&&record.verdict==="TEACHER_PASS"&&record.verification==="SANDBOX_PASS"){
    try{const row=buildTeacherRow(record,{split:"sft"});return {eligible:true,split:"sft",reason:null,...(includeRow?{row}:{})};}catch(e){return {eligible:false,split:"sft",reason:e.code||String(e.message)};}
  }
  if(record.verdict==="REVISE_REQUIRED"&&record.teacher_review?.verdict==="REVISE"&&record.teacher_review?.correction){
    return {eligible:false,split:"review",reason:"TEACHING_DISTILL_RECOVERY_UNVERIFIED"};
  }
  return {eligible:false,split:"heldout",reason:"TEACHING_DISTILL_NOT_ADMITTED"};
}
module.exports={KB_SCHEMA,OUT_SCHEMA,taskPacket,assistantSft,assistantRecovery,buildTeacherRow,classifyRecord};