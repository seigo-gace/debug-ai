"use strict";
// Generic action/observation loop. The owning Workflow supplies the graph,
// durable observation port, admitted execution port and effect policy.
// No extra scheduler, provider, state database or completion authority.
// Preserve registered validation failure categories even for ordinary Error
// objects. Do not expose arbitrary exception messages, paths or model output.
const FAILURE_CATEGORY=/^(?:PATCH_(?:OPERATION(?:S)?_[A-Z_]+|REPLACE_[A-Z_]+|CREATE_[A-Z_]+|WRITE_[A-Z_]+|DELETE_[A-Z_]+|PATH_[A-Z_]+|PROTECTED_PATH|SYMLINK_ESCAPE|TARGET_NOT_FILE|BINARY_TARGET|REQUEST_HASH_INVALID|STAGE_REQUIRED|CANDIDATE_[A-Z_]+|PRECONDITION_CHANGED|PACKET_[A-Z_]+)|REQUIREMENT_[A-Z_]+|ROLE_(?:OUTPUT|CLAIM|SEMANTIC|COMPLETION|TOOL)_[A-Z_]+|GRAPH_[A-Z_]+|CODE_SCOUT_[A-Z_]+)$/;
// Known local candidate-construction/plan/snapshot errors are observable
// but never correctable by model retry merely because they are classified.
const CANDIDATE_FAILURE_CODES=new Set(["SANDBOX_PATCH_NO_EFFECT","VERIFICATION_PLAN_INVENTORY_INVALID","VERIFICATION_PLAN_COMMAND_REQUIRED","VERIFICATION_PLAN_SCHEMA_INVALID","VERIFICATION_PLAN_TAMPERED","VERIFICATION_PLAN_RESULTS_INVALID","ROLLBACK_PLAN_INPUT_INVALID","ROLLBACK_PLAN_PRECONDITION_MISSING","ROLLBACK_PLAN_SCHEMA_INVALID","ROLLBACK_PLAN_TAMPERED","PATCH_PLAN_CANDIDATE_INVALID","PATCH_PLAN_BINDING_TAMPERED","REPOSITORY_SNAPSHOT_PATH_TRAVERSAL","REPOSITORY_SNAPSHOT_UNSUPPORTED_FILE","REPOSITORY_SNAPSHOT_ROOT_UNSAFE","REPOSITORY_SNAPSHOT_GIT_MARKER_UNSAFE","REPOSITORY_SNAPSHOT_FILE_LIMIT_EXCEEDED","REPOSITORY_SNAPSHOT_BYTE_LIMIT_EXCEEDED","REPOSITORY_SNAPSHOT_DIRECTORY_TRAVERSAL","REPOSITORY_SNAPSHOT_SYMLINK_TRAVERSAL"]);
function taskFailureCode(error){
  const explicit=typeof error?.code==="string"?error.code.split(":")[0]:"";
  if(/^[A-Z][A-Z0-9_]{0,79}$/.test(explicit))return explicit;
  const category=typeof error?.message==="string"?error.message.split(":")[0]:"";
  return category.length<=80&&(FAILURE_CATEGORY.test(category)||CANDIDATE_FAILURE_CODES.has(category))?category:"TASK_EXECUTION_FAILED";
}
async function executeWorkGraph({graph,load,save,dispatch,bindingFor,concurrency=2,reconcile=null,resourceFor=null,resourceAvailable=null,restore=null,recover=null,canDispatch=null,recoverNewPending=false}){
  if(!Array.isArray(graph)||typeof load!=="function"||typeof save!=="function"||typeof dispatch!=="function"||typeof bindingFor!=="function"||!Number.isSafeInteger(concurrency)||concurrency<1||(resourceFor!==null&&typeof resourceFor!=="function")||(resourceAvailable!==null&&typeof resourceAvailable!=="function")||(restore!==null&&typeof restore!=="function")||(recover!==null&&typeof recover!=="function")||(canDispatch!==null&&typeof canDispatch!=="function"))throw Error("WORK_GRAPH_PORT_INVALID");
  // The runtime also consumes restored/owner-supplied graph records, not just
  // newly validated command plans. Reject malformed/cyclic graphs before effects.
  if(graph.some(t=>!t||typeof t!=="object"||Array.isArray(t)||typeof t.task_id!=="string"||!t.task_id.trim()||
    !Array.isArray(t.depends_on)||t.depends_on.some(d=>typeof d!=="string"||!d.trim())||
    new Set(t.depends_on).size!==t.depends_on.length))throw Error("WORK_GRAPH_INVALID");
  const byId=new Map(graph.map(t=>[t.task_id,t]));
  if(byId.size!==graph.length||graph.some(t=>t.depends_on.some(d=>!byId.has(d))))throw Error("WORK_GRAPH_INVALID");
  const unresolved=new Map(graph.map(t=>[t.task_id,t.depends_on.length]));
  const dependents=new Map(graph.map(t=>[t.task_id,[]]));
  for(const task of graph)for(const dep of task.depends_on)dependents.get(dep).push(task.task_id);
  const roots=graph.filter(t=>unresolved.get(t.task_id)===0).map(t=>t.task_id);
  for(let i=0;i<roots.length;i++)for(const id of dependents.get(roots[i])){
    const remaining=unresolved.get(id)-1;unresolved.set(id,remaining);
    if(remaining===0)roots.push(id);
  }
  if(roots.length!==graph.length)throw Error("WORK_GRAPH_INVALID");
  // For model-labelled graphs, prefer the longest remaining dependency chain.
  // This is a topology-only ordering heuristic, not a duration estimate or
  // completion authority. Preserve the legacy order for unlabelled callers.
  const downstreamDepth=new Map();
  for(const id of [...roots].reverse())downstreamDepth.set(id,1+Math.max(0,...dependents.get(id).map(next=>downstreamDepth.get(next))));
  const records=new Map(),active=new Map(),activeResources=new Map();
  // Resource labels only prioritize independently runnable work. Physical model
  // admission remains with the existing AI Core queue; no new slot or reservation.
  const resources=new Map(graph.map(task=>[task.task_id,resourceFor?.(task)??null]));
  // All immutable result commits use the same owner. Model/tool operations
  // may overlap; record writes are serialized even when two finish together.
  let tail=Promise.resolve();
  const persist=(task,record,dispatchContext)=>{const p=tail.then(async()=>{const saved=await save(task,record,dispatchContext);records.set(task.task_id,saved);return saved;});tail=p.catch(()=>{});return p;};
  async function settleResult(task,binding,observation){
    const proposed={status:"RESULT",binding,observation};
    try{await persist(task,proposed);return true;}
    catch(error){
      const code=String(error?.code||error?.message||"");
      if(/STALE|EPOCH|FENCE|CONFLICT|DENIED|MISMATCH|CORRUPT|FORBIDDEN/i.test(code)||!(error?.outcome_unknown===true||/TIMEOUT|NETWORK|OUTCOME_UNKNOWN|DEADLINE/i.test(code)))throw error;
      const saved=await load(task);
      if(saved?.binding!==binding)throw error;
      if(saved.status==="RESULT"&&stableStringify(saved.observation)===stableStringify(observation)){records.set(task.task_id,saved);return true;}
      // The effect is already observed, but its parent commit is not.
      // Retain DISPATCHED and let the owner reconcile the original receipt.
      // Never dispatch the underlying action again to repair a write failure.
      if(saved.status==="DISPATCHED"&&saved.observation==null){records.set(task.task_id,saved);return false;}
      throw error;
    }
  }
  const depsOf=task=>task.depends_on.map(id=>records.get(id));
  const ready=task=>task.depends_on.every(id=>records.get(id)?.status==="RESULT");
  // Restore only in dependency order; bind the exact upstream observations.
  const checked=new Set(),restored=new Set(),recoveryAttempted=new Set();
  async function restoreReady(){
    let any=false,changed=true;
    while(changed){changed=false;
    for(const task of graph){
      if(records.has(task.task_id)||active.has(task.task_id)||checked.has(task.task_id)||!ready(task))continue;
      let saved=await load(task);
      checked.add(task.task_id);
      if(!saved)continue;
      const binding=bindingFor(task,depsOf(task));
      if(!["DISPATCHED","RESULT","FAILED"].includes(saved.status))throw Error("WORK_GRAPH_RESTORE_BINDING_MISMATCH");
      if(saved.binding!==binding){
        // Only the owner can requalify an immutable prior record. The
        // observation/status must survive verbatim; no inferred success.
        const replacement=typeof restore==="function"?await restore(task,depsOf(task),saved,binding):null;
        if(!replacement||replacement.binding!==binding||replacement.status!==saved.status||
           JSON.stringify(replacement.observation??null)!==JSON.stringify(saved.observation??null)||
           replacement.code!==saved.code)throw Error("WORK_GRAPH_RESTORE_BINDING_MISMATCH");
        saved=await persist(task,replacement);
      }
      records.set(task.task_id,saved);restored.add(task.task_id);changed=true;any=true;
    }
    }
    return any;
  }
  // A previously dispatched effect may be settled ONLY from a positively
  // bound existing receipt. The owning workflow supplies that receipt;
  // an absent result is not permission to dispatch the operation again.
  async function reconcileKnown(){
    if(typeof reconcile!=="function")return;
    let changed=true;
    while(changed){changed=await restoreReady();
      for(const task of graph){
        const old=records.get(task.task_id);
        if(old?.status!=="DISPATCHED"||!ready(task)||active.has(task.task_id))continue;
        const dependencies=depsOf(task);
        if(old.binding!==bindingFor(task,dependencies))throw Error("WORK_GRAPH_RESTORE_BINDING_MISMATCH");
        const observation=await reconcile(task,dependencies,old);
        if(observation===null||observation===undefined)continue;
        if(await settleResult(task,old.binding,observation))changed=true;
      }
    }
  }
  // Restore newly visible records before admitting either a fresh operation
  // or a recovery. A model-backed recovery occupies a normal graph slot; it
  // must not hold the entire scheduler while independent work is runnable.
  async function settleKnown(){
    await restoreReady();
    await reconcileKnown();
    await restoreReady();
  }
  function recoverable(task){
    const old=records.get(task.task_id);
    return typeof recover==="function"&&(restored.has(task.task_id)||recoverNewPending&&old?.status==="DISPATCHED")&&
      !recoveryAttempted.has(task.task_id)&&old&&
      ["FAILED","DISPATCHED"].includes(old.status)&&ready(task);
  }
  let fatal=null;
  function startRecovery(task){
    const old=records.get(task.task_id),dependencies=depsOf(task);
    recoveryAttempted.add(task.task_id);
    const job=(async()=>{
      if(old.binding!==bindingFor(task,dependencies))throw Error("WORK_GRAPH_RESTORE_BINDING_MISMATCH");
      let observation;
      try{observation=await recover(task,dependencies,old);}
      catch(error){
        // The recovery adapter may lose its response after an admitted
        // effect. Keep the exact old receipt pending, but do not stop
        // independent work. Unclassified integrity/write failures stay fatal.
        if(error?.outcome_unknown===true)return;
        if(error?.settled_recovery_failure===true&&error?.code==="GRAPH_PLANNING_DELIVERABLE_UNAVAILABLE"){
          await persist(task,{status:"FAILED",binding:old.binding,code:taskFailureCode(error)});return;
        }
        throw error;
      }
      if(observation!==null&&observation!==undefined)
        await settleResult(task,old.binding,observation);
    })().catch(error=>{fatal??=error;}).finally(()=>{active.delete(task.task_id);activeResources.delete(task.task_id);});
    active.set(task.task_id,job);activeResources.set(task.task_id,resources.get(task.task_id));
  }
  function start(task){
    const dependencies=depsOf(task),proposedBinding=bindingFor(task,dependencies);
    const job=(async()=>{
      const admitted=await persist(task,{status:"DISPATCHED",binding:proposedBinding},{dependencies});
      const binding=admitted?.binding;
      if(admitted?.status!=="DISPATCHED"||typeof binding!=="string"||binding!==bindingFor(task,dependencies))throw Error("WORK_GRAPH_DISPATCH_BINDING_MISMATCH");
      let observation;
      try{observation=await dispatch(task,dependencies,binding);}
      catch(error){
        // Execution with unknown effect is not a confirmed failure. The
        // adapter must reconcile it by the original identity before replay.
        if(error?.outcome_unknown===true)return;
        await persist(task,{status:"FAILED",binding,code:taskFailureCode(error)});return;
      }
      // A returned value is not a receipt if the adapter has no observation.
      // Preserve the original DISPATCHED identity for reconciliation; never
      // unlock dependent work or replay an effect of unknown outcome.
      if(observation===null||observation===undefined)return;
      await settleResult(task,binding,observation);
    })().catch(error=>{fatal??=error;}).finally(()=>{active.delete(task.task_id);activeResources.delete(task.task_id);});
    active.set(task.task_id,job);activeResources.set(task.task_id,resources.get(task.task_id));
  }
  while(true){
    if(!fatal){
      try{
        await settleKnown();
        const eligible=graph.filter(task=>!active.has(task.task_id)&&ready(task)&&(!records.has(task.task_id)||recoverable(task))&&(canDispatch===null||canDispatch(task,new Map(records))===true));
        // Existing pinned recovery admission precedes a fresh dispatch when
        // both are ready. Thereafter resource-aware selection remains shared.
        eligible.sort((a,b)=>Number(Boolean(recoverable(b)))-Number(Boolean(recoverable(a)))||(resourceFor===null?0:downstreamDepth.get(b.task_id)-downstreamDepth.get(a.task_id)));
        while(!fatal&&eligible.length&&active.size<concurrency){
          // Each labelled model already has one physical execution slot.
          // Leave same-lane work undispatched until the active graph task
          // settles: otherwise local queuing consumes the request's timeout.
          // Unlabelled deterministic work remains independently eligible.
          const busy=new Set([...activeResources.values()].filter(v=>v!==null));
          const free=eligible.findIndex(task=>!busy.has(resources.get(task.task_id))&&(!resourceAvailable||resourceAvailable(resources.get(task.task_id),[...busy])));
          if(free<0){
            if(!active.size)throw Error("WORK_GRAPH_RESOURCE_ADMISSION_DEADLOCK");
            break;
          }
          const [task]=eligible.splice(free,1);
          if(recoverable(task))startRecovery(task);else start(task);
        }
      }catch(error){
        // Preserve the first failure, but settle already admitted operations
        // before returning it to the RunAuthority. No new work is dispatched.
        fatal??=error;
      }
    }
    if(!active.size)break;
    await Promise.race(active.values());
  }
  if(fatal)throw fatal;
  return graph.map(task=>({task_id:task.task_id,...(records.get(task.task_id)||{status:"DEPENDENCY_PENDING"})}));
}
// Correct only confirmed model-output or pure candidate-construction rejections.
// Never retry a transport error, authority violation or unknown persistence effect.
const CORRECTABLE_CANDIDATE_CODES=new Set(["PATCH_OPERATIONS_REQUIRED","PATCH_OPERATION_INVALID","PATCH_OPERATION_TYPE_INVALID","PATCH_REPLACE_TARGET_MISSING","PATCH_REPLACE_OLD_EMPTY","PATCH_REPLACE_MATCH_COUNT","PATCH_CREATE_TARGET_EXISTS","PATCH_OPERATION_V1_WRITE_FORBIDDEN","GRAPH_CANDIDATE_SCOPE_INVALID","PATCH_CANDIDATE_NO_DELTA","SANDBOX_PATCH_NO_EFFECT"]);
function candidateCorrectionCode(error,stage){
  if(error?.outcome_unknown===true)return null;
  const m=String(error?.message||"");
  if(stage==="generate"||stage==="prepare"){
    if(/^ROLE_(?:OUTPUT_JSON_INVALID|OUTPUT_OBJECT_REQUIRED|OUTPUT_CLAIMS_ARRAY_REQUIRED|OUTPUT_TOOL_REQUESTS_ARRAY_REQUIRED|CLAIM_BINDING_INVALID|CLAIM_EVIDENCE_INVALID):patch_engineer(?::|$)/.test(m))return m.split(":")[0];
    if(/^ROLE_SEMANTIC_INVALID:patch_engineer:/.test(m)){
      const reasons=m.split(":patch_engineer:")[1].replace("EXPECTED_SHAPE_MISSING:operations|candidate_changes|patch_status|claims","EXPECTED_PATCH_SHAPE_MISSING").split("|");
      if(reasons.length&&reasons.every(r=>/^(?:EXPECTED_PATCH_SHAPE_MISSING|PATCH_OPERATIONS_ARRAY_REQUIRED|ROLE_FIELD_(?:REQUIRED|INVALID):operations|PATCH_OPERATION_(?:OBJECT_REQUIRED|TYPE_INVALID|PATH_REQUIRED|CONTENT_STRING_REQUIRED|REPLACEMENT_INVALID):[0-9]+|PATCH_SUMMARY_STRING_REQUIRED)$/.test(r)))return "ROLE_SEMANTIC_INVALID";
    }
    if(stage==="generate")return null;
  }
  const code=taskFailureCode(error);
  return CORRECTABLE_CANDIDATE_CODES.has(code)?code:null;
}
async function prepareGraphCandidate({generate,prepare,observeRejected,maxCorrections}){
  if(!Number.isSafeInteger(maxCorrections)||maxCorrections<0||[generate,prepare,observeRejected].some(x=>typeof x!=="function"))throw Error("GRAPH_CANDIDATE_CORRECTION_PORT_INVALID");
  const history=[];let feedback=null;
  for(let attempt=0;;attempt++){
    let output,stage="generate";
    try{
      output=await generate(feedback);
      stage="prepare";
      const candidate=await prepare(output);
      return {candidate,output,history};
    }catch(error){
      const code=candidateCorrectionCode(error,stage);
      if(!code)throw error;
      const rejected={attempt:attempt+1,stage,code,accepted:false,...(code==="ROLE_SEMANTIC_INVALID"?{violations:String(error.message).split(":patch_engineer:")[1].replace("EXPECTED_SHAPE_MISSING:operations|candidate_changes|patch_status|claims","EXPECTED_PATCH_SHAPE_MISSING").split("|")}:{})};
      await observeRejected(rejected);
      history.push(rejected);
      if(attempt>=maxCorrections)throw error;
      feedback={...rejected,previous_operations:output?.validated_output?.operations??null,previous_output:output??null};
    }
  }
}
// Operational settlement is not mission acceptance. An observed read-only
// result may be delivered honestly even if evidence is insufficient, but a
// development or planning deliverable must not settle as DONE while unverified.
function graphJobStatus({pending,general,verified,planningCompletion,requestedResultComplete=null}){
 if(pending||general&&verified!==true||planningCompletion!=null&&planningCompletion.complete!==true||requestedResultComplete===false)return "BLOCKED";
 return "DONE";
}
const {stableStringify}=require("../../orchestrator/durable-contracts.js");
const {planningCapability,supportsPlanningGraph,developmentPlanningReviewTarget,developmentDiagnosisReviewTarget}=require("../command-module/work-graph.js");
const {concreteHypothesisStatement,confirmedActiveHypothesis}=require("./role-output-validator.js");
function activeHypothesisMaterial(value){
  return (Array.isArray(value?.hypotheses)?value.hypotheses:[]).filter(h=>h?.status==="HYPOTHESIS").map(h=>({
    statement:(concreteHypothesisStatement(h)||"").trim().replace(/\s+/g," "),
    evidence_refs:[...new Set(h.evidence_refs||[])].sort(),
    counter_evidence_refs:[...new Set(h.counter_evidence_refs||[])].sort(),
    falsification_condition:String(h.falsification_condition||"").trim().replace(/\s+/g," ")
  })).sort((a,b)=>stableStringify(a).localeCompare(stableStringify(b)));
}
// An independently rejected hypothesis is immutable analytical history.
// A revision cannot silently omit it or change its identity/old refutation.
// Reopening the proposition needs an actual newly admitted Tool observation
// plus a fresh independent comparison; a new evidence ID alone proves no cause.
function rejectedHypothesisHistory(initial,revised,availableEvidenceIds=[],toolEvidence=[]){
  const history=(initial?.hypotheses||[]).filter(h=>h?.status==="REJECTED");
  if(!history.length)return [];
  const next=Array.isArray(revised?.hypotheses)?revised.hypotheses:[],known=new Set(availableEvidenceIds),fresh=new Set(),reopened=[];
  const normalized=v=>typeof v==="string"?v.trim().replace(/\s+/g," "):"";
  const statement=h=>normalized(concreteHypothesisStatement(h));
  for(const h of initial.hypotheses||[])for(const id of [...(h.evidence_refs||[]),...(h.counter_evidence_refs||[])])known.add(id);
  for(const receipt of toolEvidence||[]){
    try{
      const full={schema:"debugai.tool-result/v1",status:"OK",...receipt};
      require("./read-only-tool-runtime.js").assertToolResultIntegrity(full);
      // A re-read or verification wrapper of existing evidence is not an
      // independent new witness merely because its Tool ID changed.
      if(!known.has(full.evidence_id)&&!["evidence.read","source.verify","history.read"].includes(full.tool))fresh.add(full.evidence_id);
    }catch{ /* No valid actual new witness. */ }
  }
  const covers=(refs,required)=>Array.isArray(refs)&&required.every(id=>refs.includes(id));
  for(const old of history){
    const original=next.find(h=>h?.id===old.id),priorStatement=statement(old),counters=old.counter_evidence_refs||[];
    if(!original||!counters.length||statement(original)!==priorStatement||normalized(original.falsification_condition)!==normalized(old.falsification_condition)||!covers(original.counter_evidence_refs,counters))return null;
    if(original.status==="REJECTED"&&!covers(original.evidence_refs,old.evidence_refs||[]))return null;
    // An exact renamed duplicate must not evade the same rejected proposition.
    const candidates=next.filter(h=>h?.status!=="REJECTED"&&(h.id===old.id||priorStatement&&statement(h)===priorStatement));
    for(const h of candidates){
      const witnesses=(h.evidence_refs||[]).filter(id=>fresh.has(id)&&!counters.includes(id)&&!(h.counter_evidence_refs||[]).includes(id));
      if(!priorStatement||!covers(h.counter_evidence_refs,counters)||!witnesses.length)return null;
      reopened.push({counter_refs:counters,witnesses});
    }
  }
  return reopened;
}
function reviewedRejectedHypothesisHistory(requirements,review){
  if(requirements===null)return false;
  if(!requirements.length)return true;
  if(review?.verdict!=="PASS"||review.decision!=="DONE"||!Array.isArray(review.claims))return false;
  return requirements.every(row=>review.claims.some(c=>["FACT","INFERENCE"].includes(c?.type)&&typeof c.statement==="string"&&c.statement.trim()&&Array.isArray(c.evidence_refs)&&row.witnesses.some(id=>c.evidence_refs.includes(id))&&row.counter_refs.every(id=>c.evidence_refs.includes(id)||(Array.isArray(c.counter_evidence_refs)&&c.counter_evidence_refs.includes(id)))));
}
function graphDiagnosisQualified(observation){
  const value=observation?.result,failed=new Set(observation?.failure_evidence_ids||[]),active=activeHypothesisMaterial(value);
  return Boolean(observation?.diagnosis_performed&&failed.size&&!analysisReviewBlockReason(value)&&active.length&&active.every(h=>h.statement&&h.falsification_condition&&h.evidence_refs.some(id=>failed.has(id))));
}
// A review of the exact causal claim must not be assembled from an unrelated
// failure narration and a separate generic artifact/acceptance claim.
function graphDiagnosisReviewSupported({observation,review,artifactRef}){
  if(!graphDiagnosisQualified(observation)||review?.verdict!=="PASS"||review.decision!=="DONE"||!Array.isArray(review.claims)||review.claims.some(c=>c?.type==="UNKNOWN"))return false;
  const value=observation.result,failures=new Set(observation.failure_evidence_ids),active=(value.hypotheses||[]).filter(h=>h?.status==="HYPOTHESIS");
  const failedSupport=h=>(Array.isArray(h.evidence_refs)?h.evidence_refs:[]).filter(id=>failures.has(id)&&!(Array.isArray(h.counter_evidence_refs)&&h.counter_evidence_refs.includes(id)));
  const positive=review.claims.filter(c=>["FACT","INFERENCE"].includes(c?.type)&&Array.isArray(c.evidence_refs));
  if(value.confirmed_root_cause!=null){
    const selected=confirmedActiveHypothesis(value),support=value.confirmed_root_cause.evidence_refs;
    return Boolean(selected&&typeof artifactRef==="string"&&artifactRef&&positive.some(c=>c.evidence_refs.includes(artifactRef)&&support.every(id=>c.evidence_refs.includes(id))&&failedSupport(selected).some(id=>c.evidence_refs.includes(id))));
  }
  // Preserve the existing uncertain/multiple-hypothesis review contract;
  // the cited failure must actually support a retained causal proposition.
  return positive.some(c=>active.some(h=>failedSupport(h).some(id=>c.evidence_refs.includes(id))));
}
// A saved positive result is an observation, not immunity from the current
// review gate. Rebuild only its deterministic artifact ID, never modify the
// saved result or repeat the model/reproduction effect.
function graphSavedDiagnosisReviewSupported(source,review){
  if(!source?.diagnosis_ref||review?.diagnosis_ref!==source.diagnosis_ref||review.diagnosis_review_complete!==true||!review.reviewed_diagnosis||!Array.isArray(review.evidence_refs))return false;
  const value=review.reviewed_diagnosis,artifactRef=review.reviewed_diagnosis_ref;
  const history=rejectedHypothesisHistory(source.result,value,source.evidence_refs||[],review.tool_evidence||[]);
  if(!reviewedRejectedHypothesisHistory(history,review.result))return false;
  if(typeof artifactRef!=="string"||!review.evidence_refs.includes(artifactRef))return false;
  const artifact=require("./evidence-registry.js").makeEvidenceRecord("LOCAL_RUNTIME",{kind:"graph_diagnosis_model_output",value:{diagnosis:value,authority:"MODEL_ASSESSMENT_NOT_RUNTIME_OBSERVATION"}});
  return artifact.evidence_id===artifactRef&&graphDiagnosisReviewSupported({observation:{...source,result:value},review:review.result,artifactRef});
}
function pickDiagnosisStatement(diagnosisJson){if(diagnosisJson?.public_statement)return String(diagnosisJson.public_statement);if(diagnosisJson?.hypothesis)return String(diagnosisJson.hypothesis);if(Array.isArray(diagnosisJson?.hypotheses)&&diagnosisJson.hypotheses[0]){const first=diagnosisJson.hypotheses.find(h=>h?.status==="HYPOTHESIS")||diagnosisJson.hypotheses[0];if(first.statement)return String(first.statement);if(first.hypothesis)return String(first.hypothesis);if(first.id)return null;}if(Array.isArray(diagnosisJson?.diagnoses)&&diagnosisJson.diagnoses[0]?.hypothesis)return String(diagnosisJson.diagnoses[0].hypothesis);return "behavioral mismatch";}
function reviewHypothesisTarget(value){
  if(value?.confirmed_root_cause!==null&&value?.confirmed_root_cause!==undefined){
    const selected=confirmedActiveHypothesis(value);
    if(!selected)throw Object.assign(Error("ROOT_CAUSE_SUPPORT_REQUIRED"),{code:"ROOT_CAUSE_SUPPORT_REQUIRED"});
    return selected;
  }
  return (Array.isArray(value?.hypotheses)?value.hypotheses:[]).find(h=>h?.status==="HYPOTHESIS")??null;
}
function reviewableHypothesisStatement(diagnosisJson){
  const status=diagnosisJson?.diagnosis_status,active=Array.isArray(diagnosisJson?.hypotheses)?diagnosisJson.hypotheses.filter(h=>h?.status==="HYPOTHESIS"):[];
  const reject=code=>{const error=new Error(code);error.code=code;throw error;};
  if(status==="INSUFFICIENT_EVIDENCE"||status==="NO_ACTIVE_HYPOTHESIS"||(status==="HYPOTHESES_RETAINED"&&!active.length))
    reject("HYPOTHESIS_REVIEW_NO_ACTIVE_HYPOTHESIS");
  // A well-formed first explanation must not hide another retained opaque or
  // malformed hypothesis from the existing independent review gate.
  if(active.some(h=>!concreteHypothesisStatement(h)))reject("HYPOTHESIS_REVIEW_STATEMENT_MISSING");
  const target=reviewHypothesisTarget(diagnosisJson);
  return target?concreteHypothesisStatement(target):pickDiagnosisStatement(diagnosisJson);
}
function analysisReviewBlockReason(diagnosisJson){if(!diagnosisJson?.diagnosis_status)return null;try{reviewableHypothesisStatement(diagnosisJson);return null;}catch(error){if(error?.code==="HYPOTHESIS_REVIEW_NO_ACTIVE_HYPOTHESIS")return"NO_ACTIVE_REVIEWABLE_HYPOTHESIS";if(error?.code==="HYPOTHESIS_REVIEW_STATEMENT_MISSING")return"HYPOTHESIS_REVIEW_STATEMENT_MISSING";if(error?.code==="ROOT_CAUSE_SUPPORT_REQUIRED")return"ROOT_CAUSE_SUPPORT_REQUIRED";throw error;}}
// One semantic dependency policy for the scheduler and observation projection.
function graphDispatchPolicy(plan,rawRequest){
  const graph=plan.candidate.model_selection.work_graph,general=plan.graph_execution==="DEVELOPMENT_V1",capability=!general&&supportsPlanningGraph(plan.candidate)?planningCapability(rawRequest):null;
  const compoundPlanning=general&&graph.some(t=>["design","planning"].includes(t.kind));
  const planningArtifacts=compoundPlanning?graph.filter(t=>["design","planning"].includes(t.kind)):capability?graph.filter(t=>t.kind==="design"):[];
  const byTask=new Map(graph.map(t=>[t.task_id,t]));
  const ancestorsOf=task=>{const found=new Set();function visit(id){if(found.has(id))return;found.add(id);for(const p of byTask.get(id)?.depends_on||[])visit(p);}for(const d of task.depends_on)visit(d);return found;};
  const reviewersFor=artifact=>graph.filter(t=>compoundPlanning?developmentPlanningReviewTarget(graph,t)===artifact.task_id:t.kind==="review");
  const researchQualified=(t,o)=>t.role==="researcher"?o?.result?.research_status==="SUPPORTED":Array.isArray(o?.result?.unknowns)&&o.result.unknowns.length===0;
  const requiredResearch=general||capability||Array.isArray(plan.candidate.model_selection.acceptance_catalog)?graph.filter(t=>t.kind==="research"&&["code_scout","researcher"].includes(t.role)):[];
  const diagnosisTasks=general?graph.filter(t=>t.kind==="diagnosis"):[];
  const diagnosisReviewers=d=>graph.filter(t=>developmentDiagnosisReviewTarget(graph,t)===d.task_id);
  const blockers=(task,records)=>{
    const ancestors=ancestorsOf(task),blocked=[];
    for(const d of diagnosisTasks){
      if(!ancestors.has(d.task_id))continue;
      const target=records.get(d.task_id)?.observation;
      if(!graphDiagnosisQualified(target)){blocked.push(d.task_id);continue;}
      const reviewers=diagnosisReviewers(d);
      if(!reviewers.includes(task)&&!reviewers.some(r=>ancestors.has(r.task_id)&&records.get(r.task_id)?.status==="RESULT"&&graphSavedDiagnosisReviewSupported(target,records.get(r.task_id).observation)))blocked.push(d.task_id);
    }
    for(const t of requiredResearch)if(ancestors.has(t.task_id)&&!researchQualified(t,records.get(t.task_id)?.observation))blocked.push(t.task_id);
    for(const a of planningArtifacts){
      const reviewers=reviewersFor(a);
      if(!compoundPlanning||!ancestors.has(a.task_id)||reviewers.includes(task))continue;
      const artifact=records.get(a.task_id)?.observation?.result;
      if(!(artifact?.deliverable_ref&&reviewers.length&&reviewers.every(r=>{const row=records.get(r.task_id);return row?.status==="RESULT"&&row.observation?.planning_deliverable_ref===artifact.deliverable_ref&&row.observation?.planning_completion?.complete===true;})))blocked.push(a.task_id);
    }
    return [...new Set(blocked)];
  };
  const canDispatch=(compoundPlanning||requiredResearch.length||diagnosisTasks.length)?(task,records)=>blockers(task,records).length===0:null;
  return {byTask,ancestorsOf,reviewersFor,researchQualified,requiredResearch,planningArtifacts,blockers,canDispatch};
}
module.exports={executeWorkGraph,prepareGraphCandidate,graphJobStatus,graphDispatchPolicy,activeHypothesisMaterial,graphDiagnosisQualified,graphDiagnosisReviewSupported,graphSavedDiagnosisReviewSupported,rejectedHypothesisHistory,reviewedRejectedHypothesisHistory,pickDiagnosisStatement,reviewHypothesisTarget,reviewableHypothesisStatement,analysisReviewBlockReason};
