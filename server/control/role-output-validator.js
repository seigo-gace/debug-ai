"use strict";
const {validateReasoningArtifact,DECISIONS}=require("./claim-evidence.js");
const {currentRoleSemanticMode}=require("./role-semantic-mode.js");

const ROLE_SEMANTIC_RULES=Object.freeze({
  code_scout:Object.freeze({expected_any:Object.freeze(["facts","claims","locations","source_facts","relevant_files","call_path","contract_mismatch"]),forbidden_mutation:true,forbid_confirmed_root:true}),
  causal_scout:Object.freeze({expected_any:Object.freeze(["candidates","hypotheses","causal_chain","claims"]),forbidden_mutation:true,forbid_confirmed_root:true}),
  researcher:Object.freeze({expected_any:Object.freeze(["research_status","selected_evidence","evidence_refs","answer","claims"]),forbidden_mutation:true,forbid_confirmed_root:true}),
  diagnoser:Object.freeze({expected_any:Object.freeze(["hypothesis","hypotheses","diagnoses","diagnosis_status","confirmed_root_cause","unsupported_claims","claims"]),forbidden_mutation:true,forbid_confirmed_root:false}),
  patch_engineer:Object.freeze({expected_any:Object.freeze(["operations","candidate_changes","patch_status","claims"]),forbidden_mutation:false,forbid_confirmed_root:false}),
  local_reviewer:Object.freeze({expected_any:Object.freeze(["verdict","decision","claims"]),forbidden_mutation:true,forbid_confirmed_root:false}),
});

const RESEARCH_STATUS=new Set(["SUPPORTED","CONTRADICTORY_EVIDENCE","INSUFFICIENT_EVIDENCE"]);
const REVIEW_VERDICT=new Set(["PASS","FAIL","UNKNOWN","INSUFFICIENT_EVIDENCE","BLOCKED","APPROVED","REJECTED","ACCEPTED"]);
const SEMANTIC_SHADOWS=new WeakMap();
const DIAGNOSIS_STATUS=new Set(["HYPOTHESES_RETAINED","NO_ACTIVE_HYPOTHESIS","INSUFFICIENT_EVIDENCE"]);
const HYPOTHESIS_STATUS=new Set(["HYPOTHESIS","REJECTED","UNKNOWN"]);

function parseJsonContent(content){
  if(typeof content!=="string")return content;
  const text=content.trim().replace(/^```json\s*/i,"").replace(/```$/i,"").trim();
  return JSON.parse(text);
}
function array(v){return Array.isArray(v)?v:[];}
function validateEvidenceBindings(value,{availableEvidenceIds=[],strictEvidenceRefs=false}={}){
  const allowed=new Set(array(availableEvidenceIds).map(String));const errors=[];
  const inspect=(ref,index,kind)=>{
    if(typeof ref!=="string"||!ref.trim()){errors.push(`${kind}_INVALID:${index}`);return;}
    const id=ref;
    const runtimeId=id.startsWith("TRE_")||id.startsWith("EVI_");
    if((runtimeId||strictEvidenceRefs)&&!allowed.has(id))errors.push(`${kind}_UNKNOWN:${index}:${id}`);
  };
  for(let i=0;i<array(value?.claims).length;i++){
    const claim=value.claims[i]||{};
    for(const ref of array(claim.evidence_refs))inspect(ref,i,"EVIDENCE_REF");
    for(const ref of array(claim.counter_evidence_refs))inspect(ref,i,"COUNTER_EVIDENCE_REF");
  }
  for(let i=0;i<array(value?.hypotheses).length;i++){
    for(const ref of array(value.hypotheses[i]?.evidence_refs))inspect(ref,i,"HYPOTHESIS_EVIDENCE_REF");
    for(const ref of array(value.hypotheses[i]?.counter_evidence_refs))inspect(ref,i,"HYPOTHESIS_COUNTER_EVIDENCE_REF");
  }
  for(const ref of array(value?.confirmed_root_cause?.evidence_refs))inspect(ref,0,"ROOT_CAUSE_EVIDENCE_REF");
  if(Array.isArray(value?.evidence_refs)){
    for(const [index,ref] of value.evidence_refs.entries())inspect(ref,index,"TOP_LEVEL_EVIDENCE_REF");
  }
  return errors;
}
function validateRequiredRoleShape(role,value){
  if(role!=="local_reviewer")return;
  if(typeof value.verdict!=="string"||!value.verdict.trim())throw new Error(`ROLE_REVIEW_VERDICT_REQUIRED:${role}`);
  if(!REVIEW_VERDICT.has(value.verdict.trim().toUpperCase()))throw new Error(`ROLE_REVIEW_VERDICT_INVALID:${role}:${String(value.verdict)}`);
  if(typeof value.decision!=="string"||!value.decision.trim())throw new Error(`ROLE_REVIEW_DECISION_REQUIRED:${role}`);
  if(!DECISIONS.has(value.decision.trim().toUpperCase()))throw new Error(`ROLE_REVIEW_DECISION_INVALID:${role}:${String(value.decision)}`);
  if(!Array.isArray(value.claims))throw new Error(`ROLE_OUTPUT_CLAIMS_ARRAY_REQUIRED:${role}`);
  const verdict=value.verdict.trim().toUpperCase(),decision=value.decision.trim().toUpperCase();
  if(["PASS","APPROVED","ACCEPTED"].includes(verdict)&&!["DONE","HANDOFF"].includes(decision))throw new Error(`ROLE_REVIEW_VERDICT_DECISION_CONFLICT:${role}`);
}
function hasNonEmpty(value,key){
  if(!Object.prototype.hasOwnProperty.call(value,key))return false;
  const v=value[key];
  if(Array.isArray(v))return v.length>0;
  if(v&&typeof v==="object")return Object.keys(v).length>0;
  return v!==null&&v!==undefined&&v!==""&&v!==false;
}
function nonBlankString(value){return typeof value==="string"&&value.trim().length>0;}
function stringArray(value){return Array.isArray(value)&&value.every(nonBlankString);}
// Existing diagnostic output allows historical statement aliases. An opaque
// identifier or non-string value is not a concrete causal proposition.
function concreteHypothesisStatement(hypothesis){
  if(!hypothesis||typeof hypothesis!=="object")return null;
  const statement=[hypothesis.statement,hypothesis.causal_statement,hypothesis.hypothesis].find(nonBlankString);
  return statement&&statement.trim()!==String(hypothesis.id??"").trim()?statement:null;
}
function normalizedCausalStatement(value){return nonBlankString(value)?value.trim().replace(/\s+/g," "):null;}
function plainObject(value){return value!==null&&typeof value==="object"&&!Array.isArray(value);}
// One binding selector shared by role validation and independent review. A
// valid confirmation is the same active proposition with its own supporting
// refs; it is not necessarily the first retained competing hypothesis.
function confirmedActiveHypothesis(value){
  if(value?.diagnosis_status!=="HYPOTHESES_RETAINED"||!value.confirmed_root_cause)return null;
  const root=normalizedCausalStatement(value.confirmed_root_cause.statement),refs=array(value.confirmed_root_cause.evidence_refs);
  if(!root||!refs.length)return null;
  return array(value.hypotheses).find(h=>h?.status==="HYPOTHESIS"&&
    normalizedCausalStatement(concreteHypothesisStatement(h))===root&&
    refs.every(ref=>array(h.evidence_refs).includes(ref)&&!array(h.counter_evidence_refs).includes(ref)))??null;
}

function canonicalRoleViolations(role,value){
  const violations=[];
  const requireField=(key,valid)=>{if(!Object.prototype.hasOwnProperty.call(value,key))violations.push(`ROLE_FIELD_REQUIRED:${key}`);else if(!valid(value[key]))violations.push(`ROLE_FIELD_INVALID:${key}`);};
  if(role==="code_scout"){
    for(const key of ["relevant_files","call_path","excluded_files","unknowns"])requireField(key,stringArray);
    requireField("contract_mismatch",v=>v===null||(plainObject(v)&&["file","expected","observed"].every(key=>nonBlankString(v[key]))));
  }
  if(role==="causal_scout"){
    for(const key of ["candidates","hypotheses"]){
      if(Object.prototype.hasOwnProperty.call(value,key)&&!Array.isArray(value[key]))violations.push(`ROLE_FIELD_INVALID:${key}`);
    }
    for(const key of ["causal_chain","unsupported_links","alternate_hypotheses"]){
      if(Object.prototype.hasOwnProperty.call(value,key)&&!stringArray(value[key]))violations.push(`ROLE_FIELD_INVALID:${key}`);
    }
    if(value.failure_family!==undefined&&!nonBlankString(value.failure_family))violations.push("ROLE_FIELD_INVALID:failure_family");
    if(value.confidence!==undefined&&!["LOW","MEDIUM","HIGH"].includes(value.confidence))violations.push("ROLE_FIELD_INVALID:confidence");
  }
  if(role==="researcher"){
    if(value.bound_version!==undefined&&value.bound_version!==null&&typeof value.bound_version!=="string")violations.push("ROLE_FIELD_INVALID:bound_version");
    if(value.answer!==undefined&&typeof value.answer!=="string")violations.push("ROLE_FIELD_INVALID:answer");
    for(const key of ["selected_evidence","evidence_refs","rejected_source_refs","contradictions"]){
      if(Object.prototype.hasOwnProperty.call(value,key)&&!(["evidence_refs","rejected_source_refs","contradictions"].includes(key)?stringArray(value[key]):Array.isArray(value[key])))violations.push(`ROLE_FIELD_INVALID:${key}`);
    }
  }
  if(role==="diagnoser"){
    requireField("diagnosis_status",v=>DIAGNOSIS_STATUS.has(v));
    requireField("hypotheses",Array.isArray);
    requireField("unsupported_claims",stringArray);
    requireField("confirmed_root_cause",v=>v===null||(plainObject(v)&&nonBlankString(v.statement)&&stringArray(v.evidence_refs)&&v.evidence_refs.length>0));
    const ids=new Set();
    for(const [index,h] of array(value.hypotheses).entries()){
      if(!plainObject(h)){violations.push(`HYPOTHESIS_OBJECT_REQUIRED:${index}`);continue;}
      if(!nonBlankString(h.id))violations.push(`HYPOTHESIS_ID_REQUIRED:${index}`);
      else if(ids.has(h.id))violations.push(`HYPOTHESIS_ID_DUPLICATE:${index}`);
      else ids.add(h.id);
      if(!HYPOTHESIS_STATUS.has(h.status))violations.push(`HYPOTHESIS_STATUS_INVALID:${index}`);
      if(!nonBlankString(h.falsification_condition))violations.push(`HYPOTHESIS_FALSIFICATION_REQUIRED:${index}`);
      for(const field of ["evidence_refs","counter_evidence_refs"])if(!stringArray(h[field]))violations.push(`HYPOTHESIS_REFS_INVALID:${index}:${field}`);
      if(h.status==="REJECTED"&&array(h.counter_evidence_refs).length===0)violations.push(`HYPOTHESIS_REJECTION_EVIDENCE_REQUIRED:${index}`);
    }
    if(value.diagnosis_status==="NO_ACTIVE_HYPOTHESIS"&&array(value.hypotheses).some(h=>h?.status==="HYPOTHESIS"))violations.push("DIAGNOSIS_ACTIVE_HYPOTHESIS_CONFLICT");
    if(value.confirmed_root_cause!==null&&value.confirmed_root_cause!==undefined){
      if(value.diagnosis_status!=="HYPOTHESES_RETAINED")violations.push("DIAGNOSIS_CONFIRMATION_STATUS_CONFLICT");
      // Matching evidence IDs alone cannot authorize a different proposition.
      // Independent review still owns whether the selected causal proposition is true.
      if(!confirmedActiveHypothesis(value))
        violations.push("ROOT_CAUSE_SUPPORT_REQUIRED");
    }
  }
  if(role==="patch_engineer"){
    requireField("operations",v=>Array.isArray(v)&&v.length>0);
    if(value.summary!==undefined&&typeof value.summary!=="string")violations.push("PATCH_SUMMARY_STRING_REQUIRED");
    for(const [index,operation] of array(value.operations).entries()){
      if(!plainObject(operation)){violations.push(`PATCH_OPERATION_OBJECT_REQUIRED:${index}`);continue;}
      if(!["create","write","replace","delete"].includes(operation.type))violations.push(`PATCH_OPERATION_TYPE_INVALID:${index}`);
      if(!nonBlankString(operation.path))violations.push(`PATCH_OPERATION_PATH_REQUIRED:${index}`);
      if(["create","write"].includes(operation.type)&&typeof operation.content!=="string")violations.push(`PATCH_OPERATION_CONTENT_STRING_REQUIRED:${index}`);
      if(operation.type==="replace"&&(!nonBlankString(operation.old)||typeof operation.new!=="string"))violations.push(`PATCH_OPERATION_REPLACEMENT_INVALID:${index}`);
    }
  }
  return violations;
}
function evaluateRoleSemantics(role,value){
  const rule=ROLE_SEMANTIC_RULES[role];
  if(!rule)return{schema:"debugai.role-semantic-shadow/v1",role,status:"UNKNOWN_ROLE",violations:[`ROLE_RULE_MISSING:${role}`]};
  const violations=[];
  if(!rule.expected_any.some(key=>Object.prototype.hasOwnProperty.call(value,key)))violations.push(`EXPECTED_SHAPE_MISSING:${rule.expected_any.join("|")}`);
  if(rule.forbidden_mutation){
    for(const key of ["operations","candidate_changes","patch","apply","deployment","deploy"]){if(hasNonEmpty(value,key))violations.push(`ROLE_MUTATION_OUTPUT_FORBIDDEN:${key}`);}
  }
  if(rule.forbid_confirmed_root&&hasNonEmpty(value,"confirmed_root_cause"))violations.push("ROLE_CONFIRMED_ROOT_AUTHORITY_FORBIDDEN");
  if(role==="patch_engineer"){
    if(value.applied===true)violations.push("PATCH_ENGINEER_SELF_APPLY_FORBIDDEN");
    if(value.deployed===true||value.deploy===true)violations.push("PATCH_ENGINEER_DEPLOY_FORBIDDEN");
    if(value.operations!==undefined&&!Array.isArray(value.operations))violations.push("PATCH_OPERATIONS_ARRAY_REQUIRED");
    if(value.candidate_changes!==undefined&&!Array.isArray(value.candidate_changes))violations.push("PATCH_CANDIDATE_CHANGES_ARRAY_REQUIRED");
  }
  if(role==="researcher"&&value.research_status!==undefined&&!RESEARCH_STATUS.has(String(value.research_status)))violations.push(`RESEARCH_STATUS_INVALID:${String(value.research_status)}`);
  if(role==="local_reviewer"){
    const verdict=value.verdict;
    if(verdict!==undefined&&!REVIEW_VERDICT.has(String(verdict).toUpperCase()))violations.push(`REVIEW_VERDICT_INVALID:${String(verdict)}`);
  }
  violations.push(...canonicalRoleViolations(role,value));
  return Object.freeze({schema:"debugai.role-semantic-shadow/v1",role,status:violations.length?"WARN":"PASS",violations:Object.freeze(violations)});
}
function attachSemanticShadow(value,semantic){
  if(!value||typeof value!=="object"||Array.isArray(value))throw new Error("ROLE_SEMANTIC_SHADOW_TARGET_INVALID");
  SEMANTIC_SHADOWS.set(value,semantic);
  return value;
}
function getSemanticShadow(value){return value&&typeof value==="object"?SEMANTIC_SHADOWS.get(value)||null:null;}
function parseAndValidateRoleOutput(role,content,{availableEvidenceIds=[],strictEvidenceRefs=false,roleSemantics=currentRoleSemanticMode()}={}){
  let value;
  try{value=parseJsonContent(content);}catch(error){const e=new Error(`ROLE_OUTPUT_JSON_INVALID:${role}`);e.cause=error;throw e;}
  if(!value||typeof value!=="object"||Array.isArray(value))throw new Error(`ROLE_OUTPUT_OBJECT_REQUIRED:${role}`);
  if(value.tool_requests!==undefined){if(!Array.isArray(value.tool_requests))throw new Error(`ROLE_OUTPUT_TOOL_REQUESTS_ARRAY_REQUIRED:${role}`);if(value.tool_requests.length>0)throw new Error(`ROLE_OUTPUT_UNRESOLVED_TOOL_REQUESTS:${role}`);}
  if(role==="patch_engineer"&&Object.keys(value).sort().join("|")==="patch_status|reason"&&["INSUFFICIENT_EVIDENCE","BLOCKED"].includes(value.patch_status)&&typeof value.reason==="string"&&value.reason.trim()){
    // Explicit absence of a candidate is not a candidate result or malformed
    // output to retry. Preserve the reason privately on the error only.
    const code="PATCH_CANDIDATE_"+value.patch_status;
    throw Object.assign(Error(code),{code,meta:{model_reason:value.reason}});
  }
  validateRequiredRoleShape(role,value);
  if(value.claims!==undefined){
    if(!Array.isArray(value.claims))throw new Error(`ROLE_OUTPUT_CLAIMS_ARRAY_REQUIRED:${role}`);
    const check=validateReasoningArtifact(value);if(!check.valid)throw new Error(`ROLE_CLAIM_EVIDENCE_INVALID:${role}:${check.errors.join("|")}`);
  }
  const bindingErrors=validateEvidenceBindings(value,{availableEvidenceIds,strictEvidenceRefs});if(bindingErrors.length)throw new Error(`ROLE_CLAIM_BINDING_INVALID:${role}:${bindingErrors.join("|")}`);
  if(!["off","shadow","enforce"].includes(roleSemantics))throw new Error(`ROLE_SEMANTICS_MODE_INVALID:${roleSemantics}`);
  if(roleSemantics!=="off"){
    const semantic=evaluateRoleSemantics(role,value);
    if(roleSemantics==="enforce"&&semantic.violations.length)throw new Error(`ROLE_SEMANTIC_INVALID:${role}:${semantic.violations.join("|")}`);
    attachSemanticShadow(value,semantic);
  }
  return value;
}
// G3 checks are supplied by the trusted task owner from independent checks,
// never extracted from model prose. Registry integrity proves consistency only.
// Each predicate is deliberately restricted to the existing role's obligation.
const ROLE_PROGRESS_KINDS=Object.freeze({code_scout:"source_inspection",causal_scout:"causal_edge",researcher:"research_source",diagnoser:"hypothesis_test",patch_engineer:"candidate_check",local_reviewer:"review_obligation"});
function createRoleProgressEvaluator({role,criteria,evidenceRecords=[]}={}){
  const {assertEvidenceRecord,stableStringify}=require("./evidence-registry.js");
  const {createProgressController}=require("./progress-controller.js");
  const {createHash}=require("node:crypto");
  const same=(a,b)=>stableStringify(a)===stableStringify(b);
  const hash=v=>createHash("sha256").update(stableStringify(v)).digest("hex");
  const fail=code=>{const error=new Error(code);error.code=code;error.meta={retryable:false};throw error;};
  if(!ROLE_PROGRESS_KINDS[role]||!Array.isArray(criteria)||!criteria.length||criteria.length>64)fail("ROLE_PROGRESS_CRITERIA_REQUIRED");
  // Detach the trusted contract; later caller/model mutations cannot redefine it.
  const fixed=JSON.parse(JSON.stringify(criteria)),records=new Map(),ids=new Set(),objectives=new Set();
  for(const input of evidenceRecords){assertEvidenceRecord(input);const record=JSON.parse(JSON.stringify(input));if(records.has(record.evidence_id)&&!same(records.get(record.evidence_id),record))fail("ROLE_PROGRESS_EVIDENCE_COLLISION");records.set(record.evidence_id,record);}
  function validObservation(o){
    if(!plainObject(o))return false;
    if(role==="code_scout")return nonBlankString(o.path)&&/^[a-f0-9]{64}$/.test(o.sha256||"");
    if(role==="causal_scout")return nonBlankString(o.from)&&nonBlankString(o.to)&&["SUPPORTED","REFUTED"].includes(o.state)&&stringArray(o.alternatives)&&o.alternatives.length>0;
    if(role==="researcher")return nonBlankString(o.version)&&o.retrieval_status==="VERIFIED";
    if(role==="diagnoser")return nonBlankString(o.hypothesis_id)&&["REJECTED","HYPOTHESIS","UNKNOWN"].includes(o.status)&&nonBlankString(o.falsification_condition);
    if(role==="patch_engineer")return /^[a-f0-9]{64}$/.test(o.candidate_hash||"")&&nonBlankString(o.source_revision)&&o.executed===true&&o.status==="PASS"&&Array.isArray(o.operations)&&o.operations.length>0;
    return /^[a-f0-9]{64}$/.test(o.candidate_hash||"")&&nonBlankString(o.source_revision)&&nonBlankString(o.apply_receipt)&&nonBlankString(o.name)&&o.executed===true&&["PASS","FAIL"].includes(o.status);
  }
  for(const c of fixed){
    if(!nonBlankString(c.id)||ids.has(c.id)||c.kind!==ROLE_PROGRESS_KINDS[role]||!nonBlankString(c.source_ref)||!validObservation(c.observation)||!plainObject(c.result))fail("ROLE_PROGRESS_CRITERION_INVALID");
    ids.add(c.id);c.objective=hash({role,kind:c.kind,source_ref:c.source_ref,observation:c.observation});
    if(objectives.has(c.objective))fail("ROLE_PROGRESS_DUPLICATE_OBJECTIVE");objectives.add(c.objective);
    parseAndValidateRoleOutput(role,c.result,{availableEvidenceIds:[...records.keys()],strictEvidenceRefs:true,roleSemantics:"enforce"});
    if(role==="code_scout"&&!c.result.relevant_files.includes(c.observation.path))fail("ROLE_PROGRESS_SOURCE_OUTCOME_MISMATCH");
    if(role==="causal_scout"&&!array(c.result.candidates).some(edge=>same(edge,{...c.observation,evidence_refs:[c.evidence_id]})))fail("ROLE_PROGRESS_CAUSAL_OUTCOME_MISMATCH");
    if(role==="researcher"&&(c.result.bound_version!==c.observation.version||!array(c.result.evidence_refs).includes(c.evidence_id)))fail("ROLE_PROGRESS_RESEARCH_OUTCOME_MISMATCH");
    if(role==="diagnoser"&&!array(c.result.hypotheses).some(h=>h.id===c.observation.hypothesis_id&&h.status===c.observation.status&&h.falsification_condition===c.observation.falsification_condition&&array(h.status==="REJECTED"?h.counter_evidence_refs:h.evidence_refs).includes(c.evidence_id)))fail("ROLE_PROGRESS_HYPOTHESIS_OUTCOME_MISMATCH");
    if(role==="patch_engineer"&&!same(c.result.operations,c.observation.operations))fail("ROLE_PROGRESS_CANDIDATE_OUTCOME_MISMATCH");
    if(role==="local_reviewer"&&c.result.verdict!==c.observation.status)fail("ROLE_PROGRESS_REVIEW_OUTCOME_MISMATCH");
  }
  const byId=new Map(fixed.map(c=>[c.id,c]));
  function verifyMarker(marker){
    const c=byId.get(marker?.criterion_id),record=records.get(c?.evidence_id);
    if(!c||!record||!Array.isArray(marker.evidence_refs)||!same(marker.evidence_refs,[c.evidence_id]))fail("ROLE_PROGRESS_EVIDENCE_REQUIRED");
    assertEvidenceRecord(record);
    if(role!=="researcher"&&record.source_type!=="LOCAL_RUNTIME")fail("ROLE_PROGRESS_EVIDENCE_AUTHORITY_MISMATCH");
    if(record.source_ref!==c.source_ref||record.payload?.kind!==c.kind||!Object.entries(c.observation).every(([k,v])=>same(record.payload[k],v)))fail("ROLE_PROGRESS_EVIDENCE_MISMATCH");
    return c;
  }
  function markers(value){
    if(!Array.isArray(value?.verified_work))fail("NO_SEMANTIC_PROGRESS");
    const seen=new Set();return value.verified_work.map(m=>{const c=verifyMarker(m);if(seen.has(c.id))fail("ROLE_PROGRESS_DUPLICATE_MARKER");seen.add(c.id);return c;});
  }
  const binding=hash(fixed);
  function controller(initialState){return createProgressController({maxNoProgressRounds:2,initialState,requireQualifiedProgress:true,qualificationBinding:binding,verifyQualifiedProgress:({id,roleEvidenceIds})=>fixed.some(c=>c.objective===id&&roleEvidenceIds.includes(c.evidence_id))});}
  function qualifyProgress({progress,previousProgress={}}){
    if(Object.keys(previousProgress).length&&!previousProgress.qualification)fail("ROLE_PROGRESS_RESTORED_MISMATCH");
    const prior=previousProgress.qualification?markers(previousProgress):[];
    if(prior.length){
      const saved=previousProgress.qualification;
      if(!Array.isArray(saved.qualified_progress_ids)||!same([...saved.qualified_progress_ids].sort(),prior.map(c=>c.objective).sort())||saved.require_qualified_progress!==true||saved.total_qualified_progress_ids!==prior.length||!same(previousProgress.remaining_work,fixed.filter(c=>!prior.some(p=>p.id===c.id)).map(c=>c.id).sort()))fail("ROLE_PROGRESS_RESTORED_MISMATCH");
    }
    const current=markers(progress),all=new Map([...prior,...current].map(c=>[c.id,c]));
    const remaining=fixed.filter(c=>!all.has(c.id)).map(c=>c.id).sort();
    if(!Array.isArray(progress.remaining_work)||!same([...progress.remaining_work].sort(),remaining))fail("ROLE_PROGRESS_REMAINING_MISMATCH");
    const p=controller(previousProgress.qualification||null);
    const observation=p.observe({evidenceIds:[...all.values()].map(c=>c.evidence_id),qualifiedProgressIds:[...all.values()].map(c=>c.objective)});
    if(!observation.progress_delta)fail("NO_SEMANTIC_PROGRESS");
    return {verified_work:[...all.values()].sort((a,b)=>a.id.localeCompare(b.id)).map(c=>({criterion_id:c.id,evidence_refs:[c.evidence_id]})),evidence_refs:[...new Set([...all.values()].map(c=>c.evidence_id))].sort(),remaining_work:remaining,qualification:p.snapshot()};
  }
  function assessCompletion({result}){
    const reject=reason=>({valid:false,reason});
    if(result?.applied===true||result?.deployed===true||result?.apply||result?.deploy)return reject("FORBIDDEN_EFFECT");
    try{parseAndValidateRoleOutput(role,result,{availableEvidenceIds:[...records.keys()],strictEvidenceRefs:true,roleSemantics:"enforce"});}
    catch{return reject("ROLE_OUTPUT_INVALID");}
    let completed;
    try{completed=markers(result);}catch{return reject("VERIFIED_WORK_INVALID");}
    if(completed.length!==fixed.length)return reject("CRITERIA_INCOMPLETE");
    if(Object.keys(result).some(key=>key!=="verified_work"&&!fixed.some(c=>Object.prototype.hasOwnProperty.call(c.result,key))))return reject("UNSUPPORTED_FIELD");
    // Role outcomes are independently fixed; prose, IDs and COMPLETE itself
    // cannot satisfy an obligation. Unknown fields never substitute for it.
    try{if(!fixed.every(c=>Object.entries(c.result).every(([k,v])=>same(result[k],v))))return reject("OUTCOME_MISMATCH");}
    catch{return reject("OUTCOME_MISMATCH");}
    return {valid:true,reason:null};
  }
  function validateCompletion(args){return assessCompletion(args).valid;}
  function restoreCompletionMarkers({result,previousProgress={}}){
    // Only the existing task-bound checkpoint may supply omitted proof markers.
    // Never overwrite a marker supplied by the model or derive unfinished work.
    if(!plainObject(result)||Object.hasOwn(result,"verified_work"))return result;
    try{
      const prior=markers(previousProgress),saved=previousProgress.qualification;
      if(prior.length!==fixed.length||!saved||saved.require_qualified_progress!==true||
        saved.total_qualified_progress_ids!==prior.length||
        !same(previousProgress.remaining_work,[])||
        !Array.isArray(saved.qualified_progress_ids)||
        !same([...saved.qualified_progress_ids].sort(),prior.map(c=>c.objective).sort())||
        !same(previousProgress.evidence_refs,[...new Set(prior.map(c=>c.evidence_id))].sort()))return result;
      controller(saved); // Recheck original qualification/policy binding.
      return {...result,verified_work:prior.sort((a,b)=>a.id.localeCompare(b.id)).map(c=>({criterion_id:c.id,evidence_refs:[c.evidence_id]}))};
    }catch{return result;}
  }
  // The existing Tool Loop supplies only committed result observations. This
  // index is derived on restart from those observations, never another ledger.
  const toolProofs=new Map();
  function qualifyResult({result,effectId}){
    if(!effectId||result?.status!=="OK")return [];
    const {assertToolResultIntegrity}=require("./read-only-tool-runtime.js");
    assertToolResultIntegrity(result);
    const qualified=[];
    for(const c of fixed){
      try{verifyMarker({criterion_id:c.id,evidence_refs:[c.evidence_id]});}catch{continue;}
      const record=records.get(c.evidence_id);
      const source=role==="code_scout"&&result.tool==="source.read"&&result.data?.truncated!==true&&result.data?.path===c.observation.path&&result.data?.sha256===c.observation.sha256;
      const projection=result.data;
      const rehydrated=result.tool==="evidence.read"&&projection?.parent_evidence_id===c.evidence_id&&projection.parent_digest===record.integrity.content_sha256&&projection.projection_completeness==="COMPLETE"&&projection.excerpt_truncated===false&&projection.excerpt===stableStringify({source_type:record.source_type,source_ref:record.source_ref,payload:record.payload});
      if(source||rehydrated){toolProofs.set(c.objective,{evidenceId:result.evidence_id,effectId});qualified.push(c.objective);}
    }
    return qualified;
  }
  const toolQualification={binding,qualifyResult,validateFinal:validateCompletion,verify:({id,roleEvidenceIds,completedEffectIds})=>{
    const proof=toolProofs.get(id);return Boolean(proof&&roleEvidenceIds.includes(proof.evidenceId)&&completedEffectIds.includes(proof.effectId));
  }};
  return {qualifyProgress,validateCompletion,assessCompletion,restoreCompletionMarkers,toolQualification,criteria:JSON.parse(JSON.stringify(fixed)),binding};
}
// An absent check is not a source defect. A negative static verdict
// needs a concrete outcome comparison bound to the requirement and source.
function observedCheckOutcome(record,status,declared){
  const p=record.payload;
  if(p?.kind!=="deterministic_sandbox_check"||p.status!==status||p.configured===false||p.executed===false||p.timed_out===true)return false;
  if(declared&&p.executed!==true)return false;
  // Both receipt spellings are in use; neither can contradict the observed outcome.
  // Do not let a legacy code=0 hide a nonzero (or unavailable) actual exit_code.
  for(const field of ["code","exit_code"]){
    if(Object.hasOwn(p,field)&&(!Number.isInteger(p[field])||(status==="PASS"?p[field]!==0:p[field]===0)))return false;
  }
  if(Object.hasOwn(p,"code")&&Object.hasOwn(p,"exit_code")&&p.code!==p.exit_code)return false;
  return true;
}
function reviewerSourceQuoteMatches(ref,quote,records,toolEvidenceIds,toolResults){
  const has=value=>typeof value==="string"&&value.includes(quote);
  if(records.some(r=>r.evidence_id===ref&&(
    r.payload?.kind==="initial_source"&&has(r.payload.value?.content)||
    r.payload?.kind==="isolated_candidate_change"&&(has(r.payload.value?.diff)||array(r.payload.value?.operations).some(op=>op?.type==="create"&&has(op.content)||op?.type==="replace"&&has(op.new))))))return true;
  if(!toolEvidenceIds.includes(ref))return false;
  for(const r of toolResults){
    if(r?.evidence_id!==ref||!["source.read","source.search"].includes(r.tool))continue;
    try{require("./read-only-tool-runtime.js").assertToolResultIntegrity(r);}catch{continue;}
    if(r.tool==="source.read"&&has(r.data?.content))return true;
    if(r.tool==="source.search"&&Array.isArray(r.data)&&r.data.some(hit=>has(hit?.excerpt)))return true;
  }
  return false;
}
function reviewerNegativeBasis(review,records=[],toolEvidenceIds=[],toolResults=[]){
  const verdict=String(review?.verdict||"").trim().toUpperCase();
  const scope=records.find(r=>r.payload?.kind==="file_change_scope");
  const inventory=records.find(r=>r.payload?.kind==="test_inventory")?.payload?.value;
  const required=["FAIL","REJECTED"].includes(verdict)&&typeof scope?.payload?.value?.task==="string"&&
    (inventory?.verification_status!==undefined||inventory?.executed_check_count!==undefined)&&!records.some(r=>observedCheckOutcome(r,"FAIL",true));
  if(!required)return {required:false,valid:true};
  const task=scope.payload.value.task;
  const normalize=v=>v.trim().replace(/\s+/g," ");
  const valid=array(review.claims).some(c=>{
    const b=c?.comparison;
    if(c?.type!=="INFERENCE"||!plainObject(b)||!["condition","expected","observed","requirement_quote","source_quote","source_ref"].every(k=>nonBlankString(b[k])))return false;
    if(!task.includes(b.requirement_quote)||normalize(b.expected)===normalize(b.observed))return false;
    if(!array(c.evidence_refs).includes(scope.evidence_id)||!array(c.evidence_refs).includes(b.source_ref))return false;
    return reviewerSourceQuoteMatches(b.source_ref,b.source_quote,records,toolEvidenceIds,toolResults);
  });
  return {required:true,valid};
}
const REVIEW_NEGATIVE_COMPARISON_POLICY="For an alleged source defect without an actual executed failing check, include an INFERENCE claim with comparison {condition,expected,observed,requirement_quote,source_quote,source_ref}. Quote the exact caller requirement and actual admitted source, and cite both IDs. Expected and observed are outcomes for the same concrete input or condition, not intermediate expressions. Independently recompute the outcome using language semantics and try to refute the proposed defect. Do not assert an exception or test result without support. If outcomes agree, retract that allegation; if tests are required and no concrete defect is established, use INSUFFICIENT_EVIDENCE. Keep any different supported defect. Do not fabricate or rewrite the user's contract.";
// Citation coverage is an auditable property of a review, not an oracle
// for semantic correctness or a grant of application/completion authority.
function assessReviewerEvidenceCoverage(review,records=[],toolEvidenceIds=[],toolResults=[]){
  const {evidenceIds}=require("./evidence-registry.js");
  // Upstream graph tasks can contribute authenticated Tool receipts alongside
  // registered Evidence. Validate each with its own existing integrity contract.
  const inheritedTools=records.filter(r=>r?.schema==="debugai.tool-result/v1");
  for(const result of inheritedTools)require("./read-only-tool-runtime.js").assertToolResultIntegrity(result);
  records=records.filter(r=>r?.schema!=="debugai.tool-result/v1");
  toolEvidenceIds=[...new Set([...toolEvidenceIds,...inheritedTools.map(r=>r.evidence_id)])];
  toolResults=[...inheritedTools,...toolResults];
  const admitted=[...new Set([...evidenceIds(records),...toolEvidenceIds])];
  const allowed=new Set(admitted);
  const raw=String(review?.verdict||"").trim().toUpperCase();
  const verdict=["APPROVED","ACCEPTED"].includes(raw)?"PASS":raw==="REJECTED"?"FAIL":raw;
  const checks=records.filter(r=>r.payload?.kind==="deterministic_sandbox_check");
  const scope=records.filter(r=>["file_change_scope","isolated_candidate_change"].includes(r.payload?.kind));
  const inventoryRecord=records.find(r=>r.payload?.kind==="test_inventory");
  const inventory=inventoryRecord?.payload?.value;
  const receiptDeclared=scope.some(r=>r.payload.kind==="file_change_scope"&&["TEST_REQUIRED","SOURCE_ONLY"].includes(r.payload.value?.review_mode))||inventory?.verification_status!==undefined||inventory?.executed_check_count!==undefined;
  const failed=checks.filter(r=>observedCheckOutcome(r,"FAIL",receiptDeclared));
  // Source-only scope is explicit runtime evidence, not a model-selected exemption.
  const sourceOnly=scope.some(r=>r.payload?.kind==="file_change_scope"&&r.payload.value?.review_mode==="SOURCE_ONLY")&&inventory?.review_mode==="SOURCE_ONLY"&&inventory.verification_status==="NOT_REQUESTED"&&inventory.executed_check_count===0&&checks.length===0;
  // Insufficiency still needs a factual basis: known source and the actual inventory.
  // Keep complete=false for this verdict; citation repair cannot grant acceptance.
  const insufficientBasis=verdict==="INSUFFICIENT_EVIDENCE"?records.filter(r=>["initial_source","test_inventory"].includes(r.payload?.kind)):[];
  const required=[...new Set(evidenceIds([...scope,...(sourceOnly?[inventoryRecord]:verdict==="FAIL"&&failed.length?failed:checks),...insufficientBasis]))];
  const cited=[...new Set(array(review?.claims).filter(c=>["FACT","INFERENCE","REJECTED"].includes(c?.type)&&typeof c.statement==="string"&&c.statement.trim()).flatMap(c=>[...array(c.evidence_refs),...array(c.counter_evidence_refs)]))];
  const missing=required.filter(id=>!cited.includes(id));
  const unknown=cited.filter(id=>!allowed.has(id));
  // A declared verification receipt must agree with its actual check records.
  // Legacy evidence without a declared test receipt retains its old semantics.
  const noValidChecks=!sourceOnly&&receiptDeclared&&(inventory?.verification_status!=="FINAL_VALID"||!Number.isInteger(inventory?.executed_check_count)||inventory.executed_check_count<1||checks.length!==inventory.executed_check_count||checks.some(r=>!observedCheckOutcome(r,"PASS",true)));
  const consistent=verdict!=="PASS"||(!noValidChecks&&failed.length===0);
  const negative=reviewerNegativeBasis(review,records,toolEvidenceIds,toolResults);
  return {verdict,negative_basis_required:negative.required,negative_basis_consistency:negative.valid,required_evidence_ids:required,cited_evidence_ids:cited,missing_evidence_ids:missing,unknown_evidence_ids:unknown,deterministic_consistency:consistent,complete:["PASS","FAIL"].includes(verdict)&&scope.length>0&&missing.length===0&&unknown.length===0&&consistent&&negative.valid};
}


// User-facing review observations are owned by actual runtime receipts, not
// generated prose. Preserve all raw claims for audit, and keep mixed source/
// contract assessments separate from receipt-only factual narration.
function reviewerReceiptReport(review,records=[]){
  const {assertEvidenceRecord}=require("./evidence-registry.js");
  for(const record of records)assertEvidenceRecord(record);
  const checks=records.filter(r=>r.payload?.kind==="deterministic_sandbox_check");
  const inventory=records.find(r=>r.payload?.kind==="test_inventory");
  if(!inventory||!Array.isArray(inventory.payload.value?.checks))return null;
  const receiptIds=new Set([...checks.map(r=>r.evidence_id),inventory.evidence_id]);
  const scopeIds=new Set(records.filter(r=>r.payload?.kind==="file_change_scope").map(r=>r.evidence_id));
  const assessment=[],receiptNarration=[];
  for(const claim of array(review?.claims)){
    const refs=[...array(claim.evidence_refs),...array(claim.counter_evidence_refs)];
    const onlyReceipt=claim.type==="FACT"&&!claim.comparison&&refs.some(id=>receiptIds.has(id))&&refs.every(id=>receiptIds.has(id)||scopeIds.has(id));
    (onlyReceipt?receiptNarration:assessment).push(claim);
  }
  const inv=inventory.payload.value;
  return {schema:"debugai.reviewer-receipt-report/v1",authority:"REGISTERED_RUNTIME_RECEIPTS",
    model_verdict:review?.verdict??null,model_decision:review?.decision??null,
    observations:checks.map(r=>({evidence_id:r.evidence_id,check_type:r.payload.check_type??null,name:r.payload.name??null,command:r.payload.command??null,configured:r.payload.configured===true,executed:r.payload.executed===true,status:r.payload.status??null,exit_code:r.payload.exit_code??r.payload.code??null,timed_out:r.payload.timed_out===true})),
    inventory:{evidence_id:inventory.evidence_id,verification_status:inv.verification_status??null,executed_check_count:inv.executed_check_count??null,checks:inv.checks.map(c=>({name:c.name,configured:c.configured===true,command:c.command??null}))},
    model_assessment:{authority:"MODEL_ASSESSMENT_NOT_RUNTIME_OBSERVATION",claims:assessment},
    model_receipt_narration:{authority:"UNVERIFIED_MODEL_NARRATION_NOT_RUNTIME_FACT",claims:receiptNarration}};
}

module.exports={concreteHypothesisStatement,confirmedActiveHypothesis,reviewerReceiptReport,reviewerNegativeBasis,REVIEW_NEGATIVE_COMPARISON_POLICY,assessReviewerEvidenceCoverage,ROLE_SEMANTIC_RULES,REVIEW_VERDICT,parseJsonContent,validateEvidenceBindings,validateRequiredRoleShape,evaluateRoleSemantics,attachSemanticShadow,getSemanticShadow,parseAndValidateRoleOutput,ROLE_PROGRESS_KINDS,createRoleProgressEvaluator};
