"use strict";
// Existing advisory Work owns no evidence or execution authority. Use only
// the original registered observations and successful read-only receipts.
const {contentHash}=require("../../orchestrator/durable-contracts.js");
const {assertEvidenceRecord}=require("./evidence-registry.js");
const {assertToolResultIntegrity}=require("./read-only-tool-runtime.js");
const {validateWorkGraph}=require("../command-module/work-graph.js");
const {PERSONAL_MODEL_IDS}=require("../roles.js");

function admittedAdvisoryEvidence(records,admitted){
  const allowed=new Set(admitted),seen=new Map();
  for(const record of records){
    if(!allowed.has(record?.evidence_id))continue;
    if(record.schema==="debugai.evidence-record/v1")assertEvidenceRecord(record);
    else if(record.schema==="debugai.tool-result/v1"&&record.status==="OK")assertToolResultIntegrity(record);
    else throw Error("HYPOTHESIS_CONSULT_EVIDENCE_INTEGRITY");
    const old=seen.get(record.evidence_id);
    if(old&&contentHash(old)!==contentHash(record))throw Error("HYPOTHESIS_CONSULT_EVIDENCE_CONFLICT");
    if(!old)seen.set(record.evidence_id,record);
  }
  return [...seen.values()];
}
function mergeAdvisoryToolEvidence(receipts){
  const full=receipts.map(r=>({schema:"debugai.tool-result/v1",status:"OK",...r}));
  return admittedAdvisoryEvidence(full,full.map(r=>r.evidence_id)).map(({schema,status,...r})=>r);
}
function groundedAdvisoryClaim(claim,ids){
  const refs=claim?.evidence_refs,counter=claim?.counter_evidence_refs??[];
  return Array.isArray(refs)&&refs.length>0&&Array.isArray(counter)&&
    [...refs,...counter].every(id=>typeof id==="string"&&ids.has(id));
}
function advisoryModelReceipt(evaluation,model){
  const calls=evaluation?.calls;
  const single=Array.isArray(calls)&&calls.length===1?calls[0]:null;
  const intended=Object.hasOwn(PERSONAL_MODEL_IDS,model)?PERSONAL_MODEL_IDS[model]:null;
  const observed=intended!==null&&single?.model===model&&(single.model_id==null||single.model_id===intended)?single:null;
  const actualModelId=observed?.model_id===intended?intended:null;
  return Object.freeze({schema:"debugai.advisory-model-receipt/v1",selected_model:model,
    observed_model:observed?.model??null,reported_model_id:actualModelId,
    response_status:observed?.status??"NOT_VERIFIED",output_digest:observed?.status==="CANDIDATE_VALID"&&typeof observed.output_digest==="string"?observed.output_digest:null,
    execution_authority:"NONE",physical_qualification:"NOT_VERIFIED",semantic_quality:"NOT_VERIFIED"});
}
function exactAdvisoryCandidate(evaluation,model,evidenceIds,workTarget=null){
  const candidate=evaluation?.selected_candidate,selected=candidate?.model_selection,next=selected?.work_graph;
  try{
    if(evaluation?.state!=="CANDIDATE_ONLY"||evaluation.execution_authority!=="NONE"||evaluation.quality_status!=="NOT_VERIFIED"||
       !Array.isArray(evaluation.calls)||evaluation.calls.length!==1)return null;
    const call=evaluation.calls[0],receipt=advisoryModelReceipt(evaluation,model);
    if(receipt.observed_model!==model||call.status!=="CANDIDATE_VALID"||
       call.invocation_phase!=="ARBITRATION"||call.output_digest!==contentHash(candidate)||contentHash(call.output)!==call.output_digest)return null;
    const ids=new Set(evidenceIds);
    if(candidate?.disposition!=="PLAN"||candidate.unknowns?.length!==0||!Array.isArray(candidate.evidence_refs)||!candidate.evidence_refs.length||
       candidate.evidence_refs.some(id=>!ids.has(id))||
       selected.roles?.length!==1||selected.roles[0]!== (workTarget?.role??"diagnoser")||selected.role_models?.length||selected.acceptance_catalog||selected.delivery_intent||
       next?.length!==1||next[0].depends_on.length!==0||
       !(workTarget?contentHash(next[0])===contentHash({...workTarget,depends_on:[]}):next[0].kind==="diagnosis"&&next[0].role==="diagnoser")||
       validateWorkGraph(next,selected.roles,"PLAN")!==next)return null;
    return candidate;
  }catch{return null;}
}
function assertSavedAdvisoryOutcome(saved,binding,evidenceIds,workTarget=null){
  const outcome=saved?.outcome,decision=saved?.decision,model=saved?.arbitrator_model;
  if(saved?.binding!==binding||!["dasd4b","deepseek4b"].includes(model)||
     outcome?.authority!=="ADVISORY_ONLY"||!["ARBITRATED","ARBITRATION_UNRESOLVED"].includes(outcome.state)||
     !Array.isArray(outcome.tool_evidence)||!decision||!Array.isArray(decision.calls))
    throw Error("HYPOTHESIS_CONSULT_ARBITRATION_RECEIPT_INVALID");
  // A recovered receipt may add only its original successful tool
  // observations to current admitted evidence; never infer a missing effect.
  const tools=mergeAdvisoryToolEvidence(outcome.tool_evidence);
  const candidate=exactAdvisoryCandidate(decision,model,[...evidenceIds,...tools.map(r=>r.evidence_id)],workTarget);
  if((outcome.state==="ARBITRATED"&&(!candidate||contentHash(outcome.arbitration)!==contentHash(candidate)))||
     (outcome.state==="ARBITRATION_UNRESOLVED"&&outcome.arbitration!==null)||
     (Object.hasOwn(outcome,"advisory_model_receipt")&&contentHash(outcome.advisory_model_receipt)!==contentHash(advisoryModelReceipt(decision,model))))
    throw Error("HYPOTHESIS_CONSULT_ARBITRATION_RECEIPT_MISMATCH");
  // Preserve prior committed bytes, including previously valid receipts
  // lacking the new informational model field. Do not promote UNKNOWN.
  return outcome;
}
module.exports={admittedAdvisoryEvidence,mergeAdvisoryToolEvidence,groundedAdvisoryClaim,advisoryModelReceipt,exactAdvisoryCandidate,assertSavedAdvisoryOutcome};
