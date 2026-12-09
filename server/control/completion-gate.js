"use strict";

const REQUIRED_TRUE=Object.freeze([
  "candidate_identity_valid",
  "approval_receipt_valid",
  "apply_receipt_valid",
  "current_revision_bound",
  "required_verification_executed",
  "deterministic_verification_pass",
  "invariants_pass",
  "local_review_pass",
  "required_final_review_pass",
  "no_blocking_evidence_gap",
  "run_final_contract_valid"
]);

function bool(value){return value===true;}
function upper(value){return String(value||"").toUpperCase();}
function reviewVerdict(value){return upper(value?.verdict??value?.decision??value?.review_status??value?.json?.verdict);}
function nonEmptyString(value){return typeof value==="string"&&value.length>0;}
function completionChecksPass(checks){return Array.isArray(checks)&&checks.length>0&&checks.every(check=>upper(check?.status)==="PASS");}
function completionGatesPass(gates){
  const values=Array.isArray(gates)
    ? gates
    : gates&&typeof gates==="object"
      ? Object.values(gates)
      : [];
  return values.length>0&&values.every(gate=>upper(gate?.status)==="PASS");
}

function buildCompletionGateInput({
  runId=null,
  runState=null,
  candidateId=null,
  candidateHash=null,
  decision=null,
  patchResult=null,
  postApplyRepositoryRevision=null,
  currentRepositoryRevision=null,
  localReview=null,
  externalFinal=null,
  localFinalFallback=null,
  analysisEvidenceRecord=null
}={}){
  const candidate=patchResult?.candidate||null,receipt=patchResult?.applied?.receipt||null;
  const candidateIdentityValid=Boolean(candidate&&nonEmptyString(candidateId)&&nonEmptyString(candidateHash)&&candidate.id===candidateId&&candidate.candidate_hash===candidateHash);
  const approvalReceiptValid=decision==="approve"&&candidateIdentityValid;
  const applyReceiptValid=Boolean(receipt&&receipt.schema==="patch-application/v2"&&receipt.candidate_id===candidateId&&receipt.candidate_hash===candidateHash);
  const revisionKnown=nonEmptyString(postApplyRepositoryRevision)&&nonEmptyString(currentRepositoryRevision);
  const requiredVerificationExecuted=Array.isArray(patchResult?.checks)&&patchResult.checks.length>0&&patchResult.checks.every(check=>check?.executed===true);
  const deterministicVerificationPass=requiredVerificationExecuted&&completionChecksPass(patchResult.checks)&&completionGatesPass(patchResult?.gates)&&patchResult?.pass===true;
  const analysisPayload=analysisEvidenceRecord?.type==="analysis"&&analysisEvidenceRecord?.payload&&typeof analysisEvidenceRecord.payload==="object"?analysisEvidenceRecord.payload:null;
  const evidenceGapKnown=typeof analysisPayload?.evidence_gap==="boolean";
  const mandatoryUnknowns=[];
  if(!revisionKnown)mandatoryUnknowns.push("repository_revision");
  if(!evidenceGapKnown)mandatoryUnknowns.push("analysis_evidence_gap");
  return Object.freeze({
    candidate_identity_valid:candidateIdentityValid,
    approval_receipt_valid:approvalReceiptValid,
    apply_receipt_valid:applyReceiptValid,
    current_revision_bound:revisionKnown&&postApplyRepositoryRevision===currentRepositoryRevision,
    required_verification_executed:requiredVerificationExecuted,
    deterministic_verification_pass:deterministicVerificationPass,
    invariants_pass:patchResult?.invariants?.pass===true,
    local_review_pass:reviewVerdict(localReview)==="PASS",
    required_external_final_pass:reviewVerdict(externalFinal)==="PASS",
    required_final_review_pass:reviewVerdict(externalFinal)==="PASS"||(!externalFinal&&localFinalFallback?.provider==="local_reviewer"&&localFinalFallback?.review_kind==="final"&&localFinalFallback?.external_status==="UNAVAILABLE"&&nonEmptyString(localFinalFallback?.unavailable_code)&&reviewVerdict(localFinalFallback)==="PASS"&&reviewVerdict(localReview)==="PASS"),
    no_blocking_evidence_gap:evidenceGapKnown&&analysisPayload.evidence_gap===false,
    run_final_contract_valid:nonEmptyString(runId)&&runState==="RETESTING",
    mandatory_unknowns:Object.freeze(mandatoryUnknowns)
  });
}

function evaluateCompletionGate(input={}){
  const checks={};
  for(const key of REQUIRED_TRUE)checks[key]=bool(input[key]);
  const unknownMandatory=Array.isArray(input.mandatory_unknowns)?input.mandatory_unknowns.map(String).filter(Boolean):[];
  const failed=Object.entries(checks).filter(([,value])=>!value).map(([key])=>key);
  if(unknownMandatory.length)failed.push("mandatory_unknowns_clear");
  return Object.freeze({
    schema:"debugai.completion-gate/v1",
    complete:failed.length===0,
    checks:Object.freeze(checks),
    mandatory_unknowns:Object.freeze([...unknownMandatory]),
    failed_requirements:Object.freeze([...failed])
  });
}

function assertCompletionGate(input={}){
  const result=evaluateCompletionGate(input);
  if(!result.complete){const error=new Error(`RUN_COMPLETION_GATE_BLOCKED:${result.failed_requirements.join("|")}`);error.completion_gate=result;throw error;}
  return result;
}

// Candidate-only observation; never grants apply or mission completion.
function developmentGraphCandidateObserved({candidate,evidenceGap,checks,reviews}={}){
  return Boolean(candidate&&evidenceGap===false&&Array.isArray(checks)&&checks.length>0&&checks.every(v=>v?.status==="FINAL_VALID"&&Array.isArray(v.checks)&&v.checks.length>0&&v.checks.every(c=>c?.executed===true&&c.status==="PASS"&&!c.timed_out))&&Array.isArray(reviews)&&reviews.length>0&&reviews.every(r=>r?.verdict==="PASS"&&r.decision==="DONE"&&Array.isArray(r.claims)&&r.claims.length>0));
}

function evaluatePlanningCompletion({capability,deliverable,reviews,allTasksObserved,evidenceGap,unresolvedResearch=[],repositoryRevision,patchApplied}={}){
  const candidate=deliverable?.candidate,artifact=deliverable?.deliverable_ref,request=deliverable?.request_ref;
  const fields=require("../command-module/index.js").PLANNING_DELIVERABLE_FIELDS[capability];
  const cited=r=>new Set((r.claims||[]).filter(c=>["FACT","INFERENCE"].includes(c.type)).flatMap(c=>c.evidence_refs||[]));
  // Section coverage is an independent assessment binding, not a substitute
  // for semantic review. The exact section key must have a substantive
  // comparison claim citing both immutable artifacts, rather than a single
  // blanket PASS. Use the existing canonical reviewer claims schema.
  const coverage=Object.fromEntries((fields||[]).map(field=>[field,Array.isArray(reviews)&&reviews.some(r=>Array.isArray(r.claims)&&r.claims.some(c=>{
    const prefix="SECTION "+field+":";
    return c.type==="INFERENCE"&&typeof c.statement==="string"&&c.statement.startsWith(prefix)&&c.statement.slice(prefix.length).trim().length>0&&Array.isArray(c.evidence_refs)&&c.evidence_refs.includes(artifact)&&c.evidence_refs.includes(request);
  }))]));
  const checks={
    capability_bound:["design","planning"].includes(capability)&&deliverable?.capability===capability,
    repository_bound:nonEmptyString(repositoryRevision)&&deliverable?.repository_revision===repositoryRevision,
    deliverable_observed:candidate?.disposition==="PLAN"&&candidate.capability===capability&&Array.isArray(candidate.unknowns)&&candidate.unknowns.length===0&&Array.isArray(fields)&&candidate.sections&&Object.keys(candidate.sections).length===fields.length&&fields.every(k=>nonEmptyString(candidate.sections[k])&&candidate.sections[k].trim())&&nonEmptyString(deliverable?.model),
    original_requirement_bound:nonEmptyString(artifact)&&nonEmptyString(request)&&artifact!==request,
    all_tasks_observed:allTasksObserved===true,
    evidence_sufficient:evidenceGap===false&&Array.isArray(unresolvedResearch)&&unresolvedResearch.length===0&&Array.isArray(candidate?.evidence_refs)&&candidate.evidence_refs.some(id=>id!==request),
    independent_section_coverage:Array.isArray(fields)&&fields.every(field=>coverage[field]===true),
    independent_review_pass:Array.isArray(reviews)&&reviews.length>0&&reviews.every(r=>r?.verdict==="PASS"&&r.decision==="DONE"&&Array.isArray(r.claims)&&r.claims.length>0&&!r.claims.some(c=>c.type==="UNKNOWN")&&cited(r).has(artifact)&&cited(r).has(request)),
    no_mutation:patchApplied===false
  };
  const failed=Object.keys(checks).filter(k=>!checks[k]);
  return Object.freeze({schema:"debugai.planning-completion/v1",capability,complete:failed.length===0,checks:Object.freeze(checks),section_review_coverage:Object.freeze(coverage),unresolved_research:Object.freeze(Array.isArray(unresolvedResearch)?[...unresolvedResearch]:[]),failed_requirements:Object.freeze(failed)});
}
module.exports={evaluatePlanningCompletion,REQUIRED_TRUE,reviewVerdict,completionChecksPass,completionGatesPass,buildCompletionGateInput,evaluateCompletionGate,assertCompletionGate,developmentGraphCandidateObserved};
