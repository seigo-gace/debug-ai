"use strict";
// Optional visible, model-authored repair assessment, never a test verdict,
// independent reviewer qualification, tool permission or chain-of-thought.
const {contentHash}=require("../../orchestrator/durable-contracts.js");
const {scrub}=require("../runtime-evidence.js");
const SCHEMA="debugai.native-repair-assessment/v1",AUTHORITY="MODEL_ASSESSMENT_ONLY";
function scopeFor(binding,task){
 if(!/^repair:patch_[a-f0-9]{24}$/.test(binding?.work_id??"")||typeof task!=="string"||!task.startsWith("CANDIDATE_PHASE=ISOLATED_REFIX\n")||!Array.isArray(binding.selected_paths))return null;
 try{
  const input=JSON.parse(task.slice(task.lastIndexOf("\n")+1)),rows=input.failed_checks;
  if(!Array.isArray(rows)||!rows.length||rows.length>128)return null;
  const ids=rows.map(row=>row?.payload?.kind==="deterministic_sandbox_check"&&row.payload.status==="FAIL"&&row.payload.patch_candidate_id===binding.work_id.slice(7)&&/^EVI_[a-f0-9]{24}$/.test(row.evidence_id??"")?row.evidence_id:null);
  if(ids.some(id=>!id)||new Set(ids).size!==ids.length)return null;
  return {failure_evidence_ids:ids,source_paths:binding.selected_paths};
 }catch{return null;}
}
function reportFields(scope,value){
 if(!value||typeof value!=="object"||Array.isArray(value)||Object.keys(value).sort().join(",")!=="cause_summary,failure_evidence_ids,source_paths")return null;
 const {cause_summary:summary,failure_evidence_ids:ids,source_paths:paths}=value;
 if(typeof summary!=="string"||summary!==summary.trim()||!summary.length||summary.length>320||/[\x00-\x1f\x7f]/.test(summary)||scrub(summary)!==summary)return null;
 if(!Array.isArray(ids)||!ids.length||new Set(ids).size!==ids.length||ids.some(x=>!scope.failure_evidence_ids.includes(x))||!Array.isArray(paths)||!paths.length||new Set(paths).size!==paths.length||paths.some(x=>!scope.source_paths.includes(x)))return null;
 return {cause_summary:summary,failure_evidence_ids:ids,source_paths:paths};
}
function fromVisibleOutput(binding,task,output){
 const scope=scopeFor(binding,task);if(!scope)return null;
 const fixed={schema:SCHEMA,authority:AUTHORITY,scope_digest:contentHash(scope),semantic_verified:false};
 let report=null;
 if(typeof output==="string"&&Buffer.byteLength(output,"utf8")<=2048){try{report=reportFields(scope,JSON.parse(output));}catch{}}
 return report?{...fixed,status:"REPORTED",...report}:{...fixed,status:"NOT_OBSERVED"};
}
function validateAssessment(binding,task,receipt){
 const scope=scopeFor(binding,task);
 if(!scope||!receipt||receipt.schema!==SCHEMA||receipt.authority!==AUTHORITY||receipt.scope_digest!==contentHash(scope)||receipt.semantic_verified!==false)return null;
 const fixed={schema:SCHEMA,authority:AUTHORITY,scope_digest:contentHash(scope),semantic_verified:false};
 if(receipt.status==="NOT_OBSERVED"&&Object.keys(receipt).sort().join(",")==="authority,schema,scope_digest,semantic_verified,status")return {...fixed,status:"NOT_OBSERVED"};
 if(receipt.status!=="REPORTED"||Object.keys(receipt).sort().join(",")!=="authority,cause_summary,failure_evidence_ids,schema,scope_digest,semantic_verified,source_paths,status")return null;
 const report=reportFields(scope,{cause_summary:receipt.cause_summary,failure_evidence_ids:receipt.failure_evidence_ids,source_paths:receipt.source_paths});
 return report?{...fixed,status:"REPORTED",...report}:null;
}
module.exports={scopeFor,fromVisibleOutput,validateAssessment};

