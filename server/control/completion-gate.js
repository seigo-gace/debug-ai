"use strict";

const {supportsDevelopmentGraph,developmentPlanningReviewTarget,developmentDiagnosisReviewTarget,developmentAcceptanceCoverage}=require("../command-module/work-graph.js");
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
  analysisEvidenceRecord=null,
  graphEvidenceRecord=null,
  graphFinalReviewRequired=false,
  graphFinalReviewEvidenceIds=null,
  directAcceptanceReviewRequired=false,
  directAcceptanceReview=null
}={}){
  const candidate=patchResult?.candidate||null,receipt=patchResult?.applied?.receipt||null;
  const candidateIdentityValid=Boolean(candidate&&nonEmptyString(candidateId)&&nonEmptyString(candidateHash)&&candidate.id===candidateId&&candidate.candidate_hash===candidateHash);
  const approvalReceiptValid=decision==="approve"&&candidateIdentityValid;
  const applyReceiptValid=Boolean(receipt&&receipt.schema==="patch-application/v2"&&receipt.candidate_id===candidateId&&receipt.candidate_hash===candidateHash);
  const revisionKnown=nonEmptyString(postApplyRepositoryRevision)&&nonEmptyString(currentRepositoryRevision);
  const requiredVerificationExecuted=Array.isArray(patchResult?.checks)&&patchResult.checks.length>0&&patchResult.checks.every(check=>check?.executed===true);
  const deterministicVerificationPass=requiredVerificationExecuted&&completionChecksPass(patchResult.checks)&&completionGatesPass(patchResult?.gates)&&patchResult?.pass===true;
  const analysisPayload=analysisEvidenceRecord?.type==="analysis"&&analysisEvidenceRecord?.payload&&typeof analysisEvidenceRecord.payload==="object"?analysisEvidenceRecord.payload:null;
  const graphPayload=graphEvidenceRecord?.type==="development_graph_result"?graphEvidenceRecord.payload:null;
  const graphEvidenceBound=graphPayload?.schema==="debugai.development-graph/v1"&&graphPayload.run_id===runId&&graphPayload.state==="CANDIDATE_TESTS_AND_REVIEW_OBSERVED"&&graphPayload.candidate?.candidate_id===candidateId&&graphPayload.candidate?.candidate_hash===candidateHash&&graphPayload.acceptance_linkage?.complete===true&&graphPayload.pending_reconciliation===false&&graphPayload.patch_applied===false&&graphPayload.mission_complete===false&&graphPayload.evidence_gap===false;
  const evidenceGapKnown=graphEvidenceBound||typeof analysisPayload?.evidence_gap==="boolean";
  const reviewedIds=new Set((Array.isArray(localReview?.claims)?localReview.claims:[]).filter(c=>["FACT","INFERENCE"].includes(c?.type)&&nonEmptyString(c.statement?.trim())&&Array.isArray(c.evidence_refs)).flatMap(c=>c.evidence_refs));
  const graphFinalReviewBound=!graphFinalReviewRequired||Boolean(graphEvidenceBound&&Array.isArray(graphFinalReviewEvidenceIds)&&graphFinalReviewEvidenceIds.length>0&&localReview?.decision==="DONE"&&Array.isArray(localReview.claims)&&localReview.claims.every(c=>c.type!=="UNKNOWN")&&graphFinalReviewEvidenceIds.every(id=>reviewedIds.has(id)));
  const mandatoryUnknowns=[];
  if(graphFinalReviewRequired&&!graphFinalReviewBound)mandatoryUnknowns.push("graph_final_review_coverage");
  if(directAcceptanceReviewRequired&&directAcceptanceReview?.complete!==true)mandatoryUnknowns.push("direct_acceptance_review_coverage");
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
    local_review_pass:reviewVerdict(localReview)==="PASS"&&graphFinalReviewBound,
    required_external_final_pass:reviewVerdict(externalFinal)==="PASS",
    required_final_review_pass:reviewVerdict(externalFinal)==="PASS"||(!externalFinal&&localFinalFallback?.provider==="local_reviewer"&&localFinalFallback?.review_kind==="final"&&localFinalFallback?.external_status==="UNAVAILABLE"&&nonEmptyString(localFinalFallback?.unavailable_code)&&reviewVerdict(localFinalFallback)==="PASS"&&reviewVerdict(localReview)==="PASS"),
    no_blocking_evidence_gap:graphFinalReviewRequired?graphEvidenceBound:graphEvidenceBound||evidenceGapKnown&&analysisPayload?.evidence_gap===false,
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

// Both candidate delivery and the explicit approval boundary consume the
// same admitted graph proof. This function never grants mutation authority.
// Criterion assessment must cite the actual requirement and artifact.
// Citation coverage is necessary, not semantic proof by itself.
function evaluateAcceptanceReview({requirements,review,anchorIds,availableEvidenceIds,requiredSourceGroups=[]}={}){
  if(requirements==null)return null;
  const available=new Set(availableEvidenceIds||[]),anchors=[...new Set(anchorIds||[])],ids=requirements.map(r=>r.acceptance_id),claims=Array.isArray(review?.claims)?review.claims:[];
  const criterionPrefix=id=>"ACCEPTANCE "+id+":";
  const groupsValid=Array.isArray(requiredSourceGroups)&&requiredSourceGroups.every(g=>g&&ids.includes(g.acceptance_id)&&typeof g.task_id==="string"&&g.task_id.trim()&&Array.isArray(g.evidence_ids)&&g.evidence_ids.length>0&&g.evidence_ids.every(ref=>available.has(ref)));
  const citesPrimary=(id,refs)=>groupsValid&&requiredSourceGroups.filter(g=>g.acceptance_id===id).every(g=>g.evidence_ids.some(ref=>refs.includes(ref)));
  // A cited positive claim cannot erase an explicitly unresolved assessment
  // of that same criterion. Return the affected ID to the existing repair path.
  const unresolved=ids.filter(id=>claims.some(c=>["UNKNOWN","HYPOTHESIS","REJECTED"].includes(c?.type)&&typeof c.statement==="string"&&c.statement.startsWith(criterionPrefix(id))));
  const covered=ids.filter(id=>!unresolved.includes(id)&&claims.some(c=>{
    const prefix=criterionPrefix(id);
    return ["FACT","INFERENCE"].includes(c?.type)&&typeof c.statement==="string"&&c.statement.startsWith(prefix)&&c.statement.slice(prefix.length).trim().length>0&&Array.isArray(c.evidence_refs)&&anchors.length>=2&&anchors.every(ref=>available.has(ref)&&c.evidence_refs.includes(ref))&&c.evidence_refs.every(ref=>available.has(ref))&&citesPrimary(id,c.evidence_refs);
  }));
  const missing=ids.filter(id=>!covered.includes(id));
  return {complete:groupsValid&&ids.length>0&&new Set(ids).size===ids.length&&ids.every(id=>typeof id==="string"&&id.trim().length>0)&&missing.length===0&&review?.verdict==="PASS"&&review?.decision==="DONE"&&!claims.some(c=>c.type==="UNKNOWN"),covered,missing,anchor_ids:anchors,...(Array.isArray(requiredSourceGroups)&&requiredSourceGroups.length?{required_source_groups:requiredSourceGroups}:{})};
}
function mergeAcceptanceReviewCorrection(prior,next){
  if(!prior||!next||!Array.isArray(prior.claims)||!Array.isArray(next.claims))throw Error("ACCEPTANCE_REVIEW_CORRECTION_INVALID");
  const {stableStringify}=require("./evidence-registry.js");
  const claims=[...new Map([...prior.claims,...next.claims].map(c=>[stableStringify(c),c])).values()];
  const priorPositive=prior.verdict==="PASS"&&prior.decision==="DONE";
  // Never erase a negative or unresolved result merely by adding a positive claim.
  const settled=priorPositive?next:prior;
  return {...settled,claims};
}
function developmentAcceptanceReviewCoverage(plan,rows){
  const catalog=plan?.model_selection?.acceptance_catalog;
  if(!Array.isArray(catalog))return null;
  const reviews=(plan.model_selection.work_graph||[]).filter(t=>t.kind==="review"),byId=new Map((rows||[]).map(r=>[r.task_id,r])),covered=new Set(),unqualified=[];
  if(byId.size!==(rows||[]).length||new Set(catalog.map(c=>c.acceptance_id)).size!==catalog.length)return {complete:false,covered:[],missing:catalog.map(c=>c.acceptance_id),unqualified_reviews:reviews.map(t=>t.task_id)};
  for(const t of reviews){
    const row=byId.get(t.task_id),proof=row?.acceptance_review,requirements=catalog.filter(c=>t.acceptance_ids.includes(c.acceptance_id)),assigned=requirements.map(c=>c.acceptance_id);
    const recomputed=Array.isArray(row?.evidence_refs)?evaluateAcceptanceReview({requirements,review:row.result,anchorIds:proof?.anchor_ids,availableEvidenceIds:row.evidence_refs,requiredSourceGroups:proof?.required_source_groups}):null;
    if(row?.status!=="RESULT"||proof?.complete!==true||recomputed?.complete!==true||row.result?.verdict!=="PASS"||row.result?.decision!=="DONE"||!assigned.length||assigned.some(id=>!proof.covered?.includes(id))||
      (!Array.isArray(row.result.claims)||row.result.claims.some(c=>c?.type==="UNKNOWN"||["HYPOTHESIS","REJECTED"].includes(c?.type)&&typeof c.statement==="string"&&assigned.some(id=>c.statement.startsWith("ACCEPTANCE "+id+":"))))){unqualified.push(t.task_id);continue;}
    for(const id of assigned)covered.add(id);
  }
  const missing=catalog.map(c=>c.acceptance_id).filter(id=>!covered.has(id));
  return {complete:catalog.length>0&&missing.length===0&&unqualified.length===0,covered:[...covered],missing,unqualified_reviews:unqualified};
}
function qualifyDevelopmentGraphDelivery({plan,graph,settled,directPaths=null,strictPlanning=false}={}){
  if(!plan)return null;
  const incomplete={status:"CANDIDATE_UNVERIFIED",patch_applied:false,apply_authority:"NONE"};
  if(!supportsDevelopmentGraph(plan)||!developmentAcceptanceCoverage(plan.model_selection.work_graph).complete||!settled||graph.pending_reconciliation||graph.evidence_gap===true||graph.state!=="CANDIDATE_TESTS_AND_REVIEW_OBSERVED"||graph.patch_applied!==false||graph.mission_complete!==false)return incomplete;
  const tasks=plan.model_selection.work_graph,candidateTask=tasks.find(t=>t.kind==="candidate"),candidate=graph.candidate,rows=graph.graph_results;
  if(!candidate||candidate.patch_applied!==false||!Array.isArray(rows)||rows.length!==tasks.length||rows.some(r=>r.status!=="RESULT"))return incomplete;
  const byId=new Map(rows.map(r=>[r.task_id,r]));
  if(byId.size!==tasks.length||tasks.some(t=>!byId.has(t.task_id)))return incomplete;
  const semantic=developmentAcceptanceReviewCoverage(plan,rows);
  if(semantic&&(!semantic.complete||graph.acceptance_review?.complete!==true))return incomplete;
  const initial=byId.get(candidateTask.task_id)?.result,verifications=tasks.filter(t=>t.kind==="verification").map(t=>byId.get(t.task_id)?.result);
  const reviews=tasks.filter(t=>t.kind==="review"),finalReviews=reviews.filter(t=>developmentPlanningReviewTarget(tasks,t)===null&&developmentDiagnosisReviewTarget(tasks,t)===null).map(t=>byId.get(t.task_id));
  const diagnosisReviews=reviews.filter(t=>developmentDiagnosisReviewTarget(tasks,t)!==null);
  const planningReviews=reviews.filter(t=>developmentPlanningReviewTarget(tasks,t)!==null);
  if(!initial||verifications.some(v=>!v||v.initial_candidate_id!==initial.candidate_id||v.initial_candidate_hash!==initial.candidate_hash||
    v.candidate_id!==candidate.candidate_id||v.candidate_hash!==candidate.candidate_hash||!Array.isArray(v.verification?.checks)||!v.verification.checks.every(c=>c.patch_candidate_id===candidate.candidate_id&&c.patch_candidate_hash===candidate.candidate_hash))||
    finalReviews.some(r=>r.review_coverage?.complete!==true||r.result?.claims?.some(c=>c.type==="UNKNOWN"))||
    diagnosisReviews.some(t=>{const target=developmentDiagnosisReviewTarget(tasks,t),row=byId.get(t.task_id),source=byId.get(target);return row.diagnosis_review_target!==target||source?.diagnosis_performed!==true||!source.diagnosis_ref||!source.failure_evidence_ids?.length||!require("./work-graph-execution.js").graphSavedDiagnosisReviewSupported(source,row);})||
    planningReviews.some(t=>{const target=developmentPlanningReviewTarget(tasks,t),row=byId.get(t.task_id);return row.planning_review_target!==target||(strictPlanning&&(!nonEmptyString(byId.get(target)?.result?.deliverable_ref)||row.planning_deliverable_ref!==byId.get(target)?.result?.deliverable_ref))||row.planning_completion?.complete!==true||row.result?.verdict!=="PASS";})||
    !Array.isArray(candidate.files)||!candidate.files.length||candidate.files.some(f=>!candidateTask.paths.includes(f))||
    directPaths&&candidate.files.some(f=>!directPaths.includes(f))||
    !developmentGraphCandidateObserved({candidate,evidenceGap:false,checks:verifications.map(v=>v.verification),reviews:finalReviews.map(r=>r.result)}))return incomplete;
  const matched=(graph.result_evidence||[]).filter(r=>r.payload?.kind==="isolated_candidate_change"&&r.payload.value?.candidate_id===candidate.candidate_id&&r.payload.value?.candidate_hash===candidate.candidate_hash);
  if(matched.length!==1)return incomplete;
  const record=matched[0],v=record.payload.value;
  if(finalReviews.some(r=>!r.result.claims.some(c=>Array.isArray(c.evidence_refs)&&c.evidence_refs.includes(record.evidence_id))))return incomplete;
  try{require("./evidence-registry.js").assertEvidenceRecord(record);}catch{return incomplete;}
  if(!Array.isArray(v.files)||JSON.stringify([...v.files].sort())!==JSON.stringify([...candidate.files].sort())||!Array.isArray(v.operations)||!v.operations.length||
    v.operations.some(op=>!v.files.includes(op.path)))return incomplete;
  return {status:"VERIFIED_CANDIDATE_AVAILABLE",candidate_id:candidate.candidate_id,candidate_hash:candidate.candidate_hash,files:candidate.files,candidate_evidence:record,patch_applied:false,apply_authority:"NONE"};
}

function evaluatePlanningCompletion({capability,deliverable,reviews,allTasksObserved,evidenceGap,unresolvedResearch=[],repositoryRevision,patchApplied}={}){
  const candidate=deliverable?.candidate,artifact=deliverable?.deliverable_ref,request=deliverable?.request_ref;
  const fields=require("../command-module/index.js").PLANNING_DELIVERABLE_FIELDS[capability];
  const cited=r=>new Set((r.claims||[]).filter(c=>["FACT","INFERENCE"].includes(c.type)).flatMap(c=>c.evidence_refs||[]));
  // Section coverage is an independent assessment binding, not a substitute
  // for semantic review. The exact section key must have a substantive
  // comparison claim citing both immutable artifacts, rather than a single
  // blanket PASS. Use the existing canonical reviewer claims schema.
  const coverage=Object.fromEntries((fields||[]).map(field=>[field,Array.isArray(reviews)&&!reviews.some(r=>Array.isArray(r.claims)&&r.claims.some(c=>["UNKNOWN","HYPOTHESIS","REJECTED"].includes(c.type)&&typeof c.statement==="string"&&c.statement.startsWith("SECTION "+field+":")))&&reviews.some(r=>Array.isArray(r.claims)&&r.claims.some(c=>{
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
module.exports={mergeAcceptanceReviewCorrection,evaluateAcceptanceReview,developmentAcceptanceReviewCoverage,qualifyDevelopmentGraphDelivery,evaluatePlanningCompletion,REQUIRED_TRUE,reviewVerdict,completionChecksPass,completionGatesPass,buildCompletionGateInput,evaluateCompletionGate,assertCompletionGate,developmentGraphCandidateObserved};
