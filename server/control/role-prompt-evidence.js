"use strict";
const {contentHash}=require("../../orchestrator/durable-contracts.js");
const GROUPS=Object.freeze(["evidence","localEvidence","scout_tool_evidence","research_tool_evidence","tool_evidence","knownKnowledge","official","verification_evidence"]);
// Correction evidence can be projected only within the structured Work Item
// envelope, where its complete records are explicitly supplied alongside it.
// Preserve the direct Tool Loop correction fields as full evidence arrays.
const STRUCTURED_GROUPS=Object.freeze([...GROUPS,"caller_evidence","upstream_evidence","failed_checks"]);
function projectRolePrompt({task,step,previousProgress,evidence,views,structuredTask=false,criteria=null}){
  // Only known internally assembled tasks use an evidence reference projection.
  // User-authored strings remain verbatim. The original task, records and
  // durable binding are unchanged. No summarization or truncation is performed.
  const out={task,registered_evidence_ids:evidence,registered_evidence:views,...(criteria===null?{}:{criteria}),step,previous_progress:previousProgress};
  if(!structuredTask)return out;
  const obj=JSON.parse(task);
  if(!obj||typeof obj!=="object"||Array.isArray(obj))throw Error("ROLE_STRUCTURED_TASK_INVALID");
  const admitted=new Set(evidence),known=new Map(),ambiguous=new Set();
  for(const v of views){if(!v||typeof v.evidence_id!=="string"||!admitted.has(v.evidence_id))continue;const digest=contentHash(v),id=v.evidence_id;if(known.has(id)&&known.get(id)!==digest)ambiguous.add(id);known.set(id,digest);}
  const refs=[];
  const project=(target,prefix="")=>{for(const key of STRUCTURED_GROUPS){
    const group=target[key];if(!Array.isArray(group)||!group.length)continue;
    const ids=[];let exact=true;
    for(const v of group){if(!v||typeof v.evidence_id!=="string"||ambiguous.has(v.evidence_id)||known.get(v.evidence_id)!==contentHash(v)){exact=false;break;}ids.push(v.evidence_id);}
    if(!exact)continue;
    const pointer={registered_evidence_refs:ids};
    if(Buffer.byteLength(JSON.stringify(pointer))>=Buffer.byteLength(JSON.stringify(group)))continue;
    target[key]=pointer;refs.push(prefix+key);
  }};
  project(obj);
  // Scout recovery may carry exact unresolved proof diagnostics. They do not
  // alter the internal wrapper's original evidence identity or permit truncation.
  const wrapperKeys=Object.keys(obj).sort().join("|");
  const baseWrapper="completed_tool_observations|continuation_instruction|original_system|original_user|registered_tool_evidence";
  const allowedOptional=["rejected_artifact_data_only","unresolved_source_proof_issues"];
  const required=baseWrapper.split("|");
  const actual=wrapperKeys.split("|");
  const rejected=obj.rejected_artifact_data_only;
  const rejectedValid=!Object.hasOwn(obj,"rejected_artifact_data_only")||(
    rejected&&typeof rejected==="object"&&!Array.isArray(rejected)&&
    typeof rejected.digest==="string"&&/^[a-f0-9]{64}$/.test(rejected.digest)&&
    typeof rejected.category==="string"&&Array.isArray(rejected.violations)&&
    ["PARSED_JSON","UNPARSEABLE","SIZE_LIMIT"].includes(rejected.format)&&
    typeof rejected.artifact_omitted==="boolean");
  const knownWrapper=required.every(k=>actual.includes(k))&&actual.every(k=>required.includes(k)||allowedOptional.includes(k))&&
    (!Object.hasOwn(obj,"unresolved_source_proof_issues")||Array.isArray(obj.unresolved_source_proof_issues))&&rejectedValid;
  if(knownWrapper&&typeof obj.original_user==="string"){
    // Full observations and registered tool records can contain the same
    // authenticated result. Preserve the observation ordering, provenance and
    // original registry order; replace only byte-equivalent canonical records.
    const byId=new Map(),conflicts=new Set();
    for(const observation of Array.isArray(obj.completed_tool_observations)?obj.completed_tool_observations:[]){
      for(const item of Array.isArray(observation?.results)?observation.results:[]){
        const result=item?.result,id=result?.evidence_id;
        if(result?.schema!=="debugai.tool-result/v1"||result.status!=="OK"||typeof id!=="string"||!evidence.includes(id))continue;
        const digest=contentHash(result);
        if(byId.has(id)&&byId.get(id)!==digest)conflicts.add(id);
        byId.set(id,digest);
      }
    }
    if(Array.isArray(obj.registered_tool_evidence)){
      obj.registered_tool_evidence=obj.registered_tool_evidence.map(record=>{
        const id=record?.evidence_id;
        if(!byId.has(id)||conflicts.has(id)||byId.get(id)!==contentHash(record))return record;
        const pointer={completed_observation_evidence_ref:id};
        if(Buffer.byteLength(JSON.stringify(pointer))>=Buffer.byteLength(JSON.stringify(record)))return record;
        refs.push("registered_tool_evidence");return pointer;
      });
    }
    let nested;try{nested=JSON.parse(obj.original_user);}catch{}
    if(nested&&typeof nested==="object"&&!Array.isArray(nested)){
      // Evidence views omit transport integrity metadata; project only exact matching full views.
      // Keep the original durable input unchanged. Nonmatching or unknown user fields remain literal.
      const before=refs.length;project(nested,"original_user.");if(refs.length>before)obj.original_user=nested;
    }
  }
  out.task=obj;
  if(refs.includes("registered_tool_evidence"))out.completed_observation_reference_policy="A completed_observation_evidence_ref denotes the identical complete result in completed_tool_observations, by evidence_id. Its full source, provenance and result remain available; do not treat the pointer itself as an additional observation.";
  if(refs.length)out.evidence_reference_policy="Each task field containing registered_evidence_refs denotes exactly those complete records in registered_evidence, in the listed order. The records are supplied once; use their full contents and IDs. This is lossless deduplication, not missing evidence.";
  return out;
}
const PLANNING_REVIEW_ARTIFACT_REFERENCE_POLICY="Resolve planning_deliverable.deliverable_ref and request_ref to the exact registered planning_deliverable_model_output and planning_original_requirement evidence records. The artifact is model-authored; its factual claims need actual source evidence. No text or requirement was omitted.";
function projectPlanningRequestLiteral(obj,allowed,known,ambiguous,{role,registeredEvidence}={}){
  // Only the established independently reviewed planning artifact has a
  // full, canonical registered original request in this same model input.
  // This operates on the wire copy, never the original durable role binding.
  const d=obj.planning_deliverable;
  if(role!=="local_reviewer"||obj.artifact_reference_policy!==PLANNING_REVIEW_ARTIFACT_REFERENCE_POLICY||
     typeof obj.raw_request!=="string"||!d||typeof d!=="object"||Array.isArray(d)||
     Object.keys(d).sort().join("|")!=="capability|deliverable_ref|repository_revision|request_ref"||
     !["design","planning"].includes(d.capability)||typeof d.repository_revision!=="string"||
     !Array.isArray(obj.evidence)||!Array.isArray(registeredEvidence))return false;
  const {assertEvidenceRecord}=require("./evidence-registry.js");
  const exactRecord=id=>{
    if(!allowed.has(id)||ambiguous.has(id))return null;
    const records=registeredEvidence.filter(r=>r?.evidence_id===id),views=obj.evidence.filter(r=>r?.evidence_id===id);
    if(!records.length||views.length!==1)return null;
    try{for(const r of records)assertEvidenceRecord(r);}catch{return null;}
    if(records.some(r=>contentHash(r)!==contentHash(records[0])))return null;
    const {integrity,...exact}=records[0];
    if(known.get(id)!==contentHash(exact)||contentHash(views[0])!==contentHash(exact))return null;
    return records[0];
  };
  const req=exactRecord(d.request_ref),artifact=exactRecord(d.deliverable_ref);
  if(req?.source_type!=="LOCAL_RUNTIME"||artifact?.source_type!=="LOCAL_RUNTIME"||
     req.payload?.kind!=="planning_original_requirement"||req.payload.value?.raw_request!==obj.raw_request||
     req.payload.value?.repository_revision!==d.repository_revision||
     artifact.payload?.kind!=="planning_deliverable_model_output"||artifact.payload.value?.request_ref!==d.request_ref||
     artifact.payload.value?.capability!==d.capability||artifact.payload.value?.repository_revision!==d.repository_revision)return false;
  const pointer={registered_evidence_ref:d.request_ref};
  const policy=PLANNING_REVIEW_ARTIFACT_REFERENCE_POLICY+" raw_request.registered_evidence_ref identifies payload.value.raw_request in that full record; use its verbatim text.";
  if(Buffer.byteLength(JSON.stringify(pointer)+JSON.stringify(policy))>=Buffer.byteLength(JSON.stringify(obj.raw_request)+JSON.stringify(obj.artifact_reference_policy)))return false;
  obj.raw_request=pointer;obj.artifact_reference_policy=policy;return true;
}
// Candidate review already carries its original requirement in the exact
// admitted file_change_scope evidence. Factor only that identical literal;
// leave the owner task, records, candidate proof and all checks untouched.
function projectDevelopmentReviewRequirement(obj,allowed,known,ambiguous,{role,registeredEvidence}={}){
  const input=obj.requirement_input,id=input?.evidence_id;
  if(role!=="local_reviewer"||Object.hasOwn(obj,"requirement_reference_policy")||
     !input||typeof input!=="object"||Array.isArray(input)||
     Object.keys(input).sort().join("|")!=="evidence_id|raw_request"||
     typeof input.raw_request!=="string"||!input.raw_request.trim()||typeof id!=="string"||
     !allowed.has(id)||ambiguous.has(id)||!Array.isArray(obj.verification_evidence)||!Array.isArray(registeredEvidence))return false;
  const views=obj.verification_evidence.filter(r=>r?.evidence_id===id);
  // Leave the full record here, not a second pointer created by the existing
  // group deduplication. An ambiguous or repeated view remains literal.
  if(views.length!==1||GROUPS.some(k=>k!=="verification_evidence"&&Array.isArray(obj[k])&&obj[k].some(r=>r?.evidence_id===id)))return false;
  const records=registeredEvidence.filter(r=>r?.evidence_id===id);
  if(!records.length)return false;
  const {assertEvidenceRecord}=require("./evidence-registry.js");
  try{for(const r of records)assertEvidenceRecord(r);}catch{return false;}
  if(records.some(r=>contentHash(r)!==contentHash(records[0])))return false;
  const {integrity,...exact}=records[0],scope=exact.payload?.value;
  if(exact.source_type!=="LOCAL_RUNTIME"||exact.payload?.kind!=="file_change_scope"||scope?.review_mode!=="TEST_REQUIRED"||
     scope.task!==input.raw_request||!Array.isArray(scope.selected_paths)||!Array.isArray(scope.change_scope)||
     known.get(id)!==contentHash(exact)||contentHash(views[0])!==contentHash(exact)||
     !obj.verification_evidence.some(r=>r?.payload?.kind==="isolated_candidate_change")||
     !obj.verification_evidence.some(r=>r?.payload?.kind==="deterministic_sandbox_check"))return false;
  const pointer={registered_evidence_ref:id};
  const policy="Resolve requirement_input.raw_request.registered_evidence_ref to the exact full verification_evidence record's payload.value.task. Use that verbatim requirement; no evidence or instruction was omitted.";
  const before=Buffer.byteLength(JSON.stringify(obj),"utf8");
  const candidate={...obj,requirement_input:{...input,raw_request:pointer},requirement_reference_policy:policy};
  const saved=before-Buffer.byteLength(JSON.stringify(candidate),"utf8"),duplicated=Buffer.byteLength(JSON.stringify(input.raw_request),"utf8")-2;
  // A small model should not resolve an alias for a tiny reduction. The
  // net serialized byte savings must cover the reference overhead itself.
  if(saved<=0||saved<duplicated-saved)return false;
  obj.requirement_input=candidate.requirement_input;obj.requirement_reference_policy=policy;return true;
}
// Preserve every field and its ordering. A repeated record may become a pointer
// only when its identical, admitted full view remains in this same prompt.
function deduplicateRoleEvidence(user,baseEvidenceIds,wireContext){
  const unchanged={user,baseline_bytes:Buffer.byteLength(user,"utf8"),candidate_bytes:Buffer.byteLength(user,"utf8"),deduplicated_records:0};
  let obj;try{obj=JSON.parse(user);}catch{return unchanged;}
  if(!obj||typeof obj!=="object"||Array.isArray(obj)||Object.hasOwn(obj,"evidence_reference_policy"))return unchanged;
  const allowed=new Set(baseEvidenceIds),known=new Map(),ambiguous=new Set();
  for(const key of GROUPS)for(const v of Array.isArray(obj[key])?obj[key]:[]){
    if(!v||typeof v!=="object"||!allowed.has(v.evidence_id)||!(v.schema==="debugai.evidence-record/v1"||(v.evidence_id.startsWith("TRE_")&&typeof v.tool==="string"&&Object.hasOwn(v,"data"))))continue;
    const hash=contentHash(v),id=v.evidence_id;
    if(known.has(id)&&known.get(id)!==hash)ambiguous.add(id);
    known.set(id,hash);
  }
  const requestProjected=projectPlanningRequestLiteral(obj,allowed,known,ambiguous,wireContext)||projectDevelopmentReviewRequirement(obj,allowed,known,ambiguous,wireContext);
  const seen=new Set();let count=0;
  for(const key of GROUPS){
    if(!Array.isArray(obj[key]))continue;
    obj[key]=obj[key].map(v=>{
      const id=v?.evidence_id;
      if(!known.has(id)||ambiguous.has(id)||known.get(id)!==contentHash(v))return v;
      if(!seen.has(id)){seen.add(id);return v;}
      count++;return {registered_evidence_ref:id};
    });
  }
  if(!count&&!requestProjected)return unchanged;
  if(count)obj.evidence_reference_policy="A registered_evidence_ref points to the identical complete record supplied elsewhere in this input. Resolve it using that record; this is lossless deduplication, not absent evidence.";
  const compact=JSON.stringify(obj),bytes=Buffer.byteLength(compact,"utf8");
  return bytes<unchanged.baseline_bytes?{...unchanged,user:compact,candidate_bytes:bytes,deduplicated_records:count,...(requestProjected?{deduplicated_request_literals:1}:{})}:unchanged;
}
// Exact local observations, not another source of facts or a diagnosis.
function diagnosticObservationAnchors(records,allowedIds){
  const {assertEvidenceRecord}=require("./evidence-registry.js");
  const allowed=new Set(allowedIds),local=(records||[]).filter(r=>r?.schema==="debugai.evidence-record/v1"&&r.source_type==="LOCAL_RUNTIME"&&allowed.has(r.evidence_id));
  for(const r of local)assertEvidenceRecord(r);
  const frames=local.filter(r=>r.payload?.kind==="initial_stack_location");
  const sources=local.filter(r=>["initial_source","initial_dependency_candidate"].includes(r.payload?.kind));
  const out=[];
  for(const record of local){
    const c=record.payload;
    if(c?.kind!=="deterministic_sandbox_check"||c.status!=="FAIL"||c.executed!==true||c.timed_out===true||!c.observed_assertion)continue;
    const a=c.observed_assertion;
    if(a.kind!=="ASSERTION_ERROR"||a.authority!=="PARSED_LOG_NOT_CAUSAL_PROOF"||typeof a.actual_text!=="string"||typeof a.expected_text!=="string")continue;
    const loc=[];
    if(typeof c.sandbox?.job_id==="string"&&c.sandbox.job_id){
      for(const f of frames){
        const v=f.payload.value;
        if(v?.job_id!==c.sandbox.job_id||!Number.isSafeInteger(v.line)||v.line<1)continue;
        const matching=sources.filter(s=>s.payload.value?.path===v.path&&s.payload.value?.sha256===v.sha256&&s.payload.value?.truncated===false&&typeof s.payload.value?.content==="string");
        if(matching.length!==1)continue;
        const s=matching[0],line=s.payload.value.content.split(/\r?\n/)[v.line-1];
        if(typeof line!=="string"||!line.trim())continue;
        loc.push({stack_evidence_id:f.evidence_id,source_evidence_id:s.evidence_id,path:v.path,line:v.line,source_sha256:v.sha256,source_line:line});
      }
    }
    out.push({check_evidence_id:record.evidence_id,check:c.name??null,exit_code:c.exit_code??c.code??null,
      actual_text:a.actual_text,expected_text:a.expected_text,operator_text:a.operator_text??null,
      executed_source_locations:loc,authority:"OBSERVED_ASSERTION_AND_SOURCE_LOCATION_NOT_CAUSAL_PROOF"});
  }
  return out;
}
function attachDiagnosticObservationAnchors(user,records,allowedIds){
  const anchors=diagnosticObservationAnchors(records,allowedIds);
  if(!anchors.length)return user;
  let obj;try{obj=JSON.parse(user);}catch{return user;}
  if(!obj||typeof obj!=="object"||Array.isArray(obj)||Object.hasOwn(obj,"runtime_diagnostic_observations"))return user;
  return JSON.stringify({...obj,runtime_diagnostic_observations:anchors});
}
// The planning deliverable and original request are already registered
// immutable artifacts. Keep their full contents exactly once in evidence;
// use IDs rather than repeating the entire model output in dependencies and
// planning_deliverable. No generated text is promoted into source authority.
function planningReviewPromptView({deliverable,rawRequest,records,dependencies=[]}){
  const fail=()=>{throw Error("GRAPH_PLANNING_REVIEW_BINDING_MISMATCH");};
  if(!deliverable||!["design","planning"].includes(deliverable.capability)||!Array.isArray(records)||!Array.isArray(dependencies))fail();
  const {assertEvidenceRecord}=require("./evidence-registry.js");
  const {deliverable_ref:artifactId,...actual}=deliverable;
  const byId=new Map();
  for(const record of records){
    assertEvidenceRecord(record);
    if(byId.has(record.evidence_id)&&contentHash(byId.get(record.evidence_id))!==contentHash(record))fail();
    byId.set(record.evidence_id,record);
  }
  const artifact=byId.get(artifactId),request=byId.get(deliverable.request_ref);
  if(artifact?.payload?.kind!=="planning_deliverable_model_output"||request?.payload?.kind!=="planning_original_requirement"||
     contentHash(artifact.payload.value)!==contentHash(actual)||
     request.payload.value.raw_request!==rawRequest||request.payload.value.repository_revision!==deliverable.repository_revision)fail();
  const remaining=dependencies.filter(value=>{
    if(value?.deliverable_ref!==artifactId)return true;
    if(contentHash(value)!==contentHash(deliverable))fail();
    return false;
  });
  const {evidencePromptView}=require("./role-work-item/evidence.js");
  return {raw_request:rawRequest,planning_deliverable:{capability:deliverable.capability,deliverable_ref:artifactId,request_ref:deliverable.request_ref,repository_revision:deliverable.repository_revision},dependencies:remaining,evidence:evidencePromptView([...byId.values()]),artifact_reference_policy:PLANNING_REVIEW_ARTIFACT_REFERENCE_POLICY};
}
module.exports={GROUPS,projectRolePrompt,deduplicateRoleEvidence,diagnosticObservationAnchors,attachDiagnosticObservationAnchors,planningReviewPromptView};
