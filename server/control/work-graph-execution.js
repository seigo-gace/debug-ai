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
async function executeWorkGraph({graph,load,save,dispatch,bindingFor,concurrency=2,reconcile=null,resourceFor=null,resourceAvailable=null,restore=null,recover=null,canDispatch=null}){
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
        await persist(task,{status:"RESULT",binding:old.binding,observation});changed=true;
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
    return typeof recover==="function"&&restored.has(task.task_id)&&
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
        throw error;
      }
      if(observation!==null&&observation!==undefined)
        await persist(task,{status:"RESULT",binding:old.binding,observation});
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
      await persist(task,{status:"RESULT",binding,observation});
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
function graphJobStatus({pending,general,verified,planningCompletion}){
 if(pending||general&&verified!==true||planningCompletion!=null&&planningCompletion.complete!==true)return "BLOCKED";
 return "DONE";
}
module.exports={executeWorkGraph,prepareGraphCandidate,graphJobStatus};
