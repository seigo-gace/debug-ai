"use strict";

const crypto=require("node:crypto");

const TRACE_TYPES=Object.freeze([
  "failure",
  "deterministic_verification",
  "dap_hint",
  "analysis",
  "verification",
  "completion_gate",
  "workflow_progress",
  "ai_invocation","tool_invocation",
  "execution_failure",
  "stage_reuse",
]);
const TRACE_TYPE_SET=new Set(TRACE_TYPES);

function stable(value){
  if(value===undefined)return '"__DEBUGAI_UNDEFINED__"';
  if(value===null||typeof value!=="object")return JSON.stringify(value);
  if(Array.isArray(value))return`[${value.map(stable).join(",")}]`;
  return`{${Object.keys(value).sort().map(key=>`${JSON.stringify(key)}:${stable(value[key])}`).join(",")}}`;
}
function digest(value){return crypto.createHash("sha256").update(stable(value),"utf8").digest("hex");}
function boundedNumber(value,{min,max,fallback}){const n=Number(value);if(!Number.isFinite(n))return fallback;return Math.max(min,Math.min(max,Math.floor(n)));}
function assertBoundCurrentRunArgs(args={}){
  if(args&&Object.prototype.hasOwnProperty.call(args,"run_id"))throw new Error("RUN_OBSERVATION_RUN_ID_ARGUMENT_FORBIDDEN");
}
function boundedPayload(payload,maxChars){
  const text=stable(payload),truncated=text.length>maxChars;
  return{payload_sha256:digest(payload),excerpt:text.slice(0,maxChars),truncated,original_chars:text.length};
}
function normalizeTraceTypes(value){
  if(value===undefined||value===null)return[...TRACE_TYPES];
  if(!Array.isArray(value))throw new Error("RUNTIME_TRACE_TYPES_ARRAY_REQUIRED");
  const out=[];
  for(const item of value){const type=String(item||"");if(!TRACE_TYPE_SET.has(type))throw new Error(`RUNTIME_TRACE_TYPE_NOT_ALLOWED:${type}`);if(!out.includes(type))out.push(type);}
  if(!out.length)throw new Error("RUNTIME_TRACE_TYPES_REQUIRED");
  return out;
}
function projectCursor(cursor){
  if(!cursor||typeof cursor!=="object")return null;
  return{
    step_id:cursor.step_id??null,
    step_phase:cursor.step_phase??null,
    active_role_execution_id:cursor.active_role_execution_id??null,
  };
}
function projectRoleExecutions(refs){
  const out={};
  for(const [id,ref] of Object.entries(refs||{})){
    out[id]={role:ref?.role??null,status:ref?.status??null,attempt_no:Number.isInteger(ref?.attempt_no)&&ref.attempt_no>=0?ref.attempt_no:null};
  }
  return out;
}
// Project the existing command plan and committed graph receipts; this is
// observation only. RESULT means a task returned an observation, not that its
// acceptance criteria passed. DISPATCHED retains an unknown outcome.
function projectGraphState({runId,manifest,authority}){
  const inputRef=manifest.workflow_input_refs?.analysis_input;
  if(!inputRef||typeof authority.readDurableRecord!=="function")return null;
  const {contentHash}=require("../../orchestrator/durable-contracts.js");
  const {workflowInputPath}=require("./durable-workflow-input.js");
  const {loadDurableWorkflowStage,workflowStagePath,effectiveGraphView,loadBoundFieldDirective}=require("./durable-workflow-stage.js");
  const input=authority.readDurableRecord(inputRef,{expectedSchema:"workflow-data/v1"});
  if(input.run_id!==runId||input.kind!=="INPUT_MANIFEST"||inputRef!==workflowInputPath(runId,input.workflow_data_id)||contentHash(input.payload)!==input.payload_digest)throw Error("RUN_OBSERVATION_GRAPH_INPUT_BINDING_MISMATCH");
  const {plan,goal,revision}=effectiveGraphView({authority,runId,inputRecord:input,manifest}),graph=plan?.candidate?.model_selection?.work_graph;
  if(!plan?.graph_execution||!Array.isArray(graph))return null;
  const byId=new Map(graph.map(t=>[t.task_id,t])),receipts=new Map();
  if(byId.size!==graph.length||graph.some(t=>typeof t.task_id!=="string"||!Array.isArray(t.depends_on)||t.depends_on.some(id=>!byId.has(id))))throw Error("RUN_OBSERVATION_GRAPH_INVALID");
  for(const task of graph){
    const key="graph_task_"+contentHash(task.task_id).slice(0,32),ref=manifest.workflow_input_refs?.[key];
    if(!ref)continue;
    const stage=loadDurableWorkflowStage({authority,recordPath:ref,expectedKey:key});
    if(stage.record.run_id!==runId||ref!==workflowStagePath(runId,stage.record.workflow_data_id)||!["DISPATCHED","RESULT","FAILED"].includes(stage.payload.status))throw Error("RUN_OBSERVATION_GRAPH_STAGE_BINDING_MISMATCH");
    receipts.set(task.task_id,stage.payload);
  }
  // A corrected graph may supersede its original per-task observations.
  // Use the existing final stage only when the current cursor names it.
  // A previous final stage is not authority for a new in-progress recovery.
  const resultKey=plan.graph_execution==="DEVELOPMENT_V1"?"development_graph_result":"read_only_research_result";
  const finalRef=manifest.workflow_input_refs?.[resultKey];
  let final=null;
  if(finalRef&&manifest.workflow_cursor?.step_id==="FINAL_ANALYSIS"&&manifest.workflow_cursor?.step_result_ref===finalRef){
    const stage=loadDurableWorkflowStage({authority,recordPath:finalRef,expectedKey:resultKey});
    if(stage.record.run_id!==runId||stage.payload.run_id!==runId||finalRef!==workflowStagePath(runId,stage.record.workflow_data_id)||!Array.isArray(stage.payload.graph_results))throw Error("RUN_OBSERVATION_GRAPH_FINAL_BINDING_MISMATCH");
    const rows=new Map(stage.payload.graph_results.map(row=>[row.task_id,row]));
    if(rows.size!==graph.length||graph.some(t=>!rows.has(t.task_id))||[...rows.values()].some(row=>!["DISPATCHED","RESULT","FAILED","DEPENDENCY_PENDING"].includes(row.status)))throw Error("RUN_OBSERVATION_GRAPH_FINAL_BINDING_MISMATCH");
    final=stage.payload;
    for(const [id,row] of rows)receipts.set(id,row);
  }
  const {blockers}=require("./work-graph-execution.js").graphDispatchPolicy(plan,input.payload.raw_request);
  const observed=new Map([...receipts].map(([id,row])=>[id,{status:row.status,observation:row.observation??row}]));
  const tasks=graph.map(t=>{
    const receipt=receipts.get(t.task_id),waiting=t.depends_on.filter(id=>receipts.get(id)?.status!=="RESULT");
    const directive=loadBoundFieldDirective({authority,runId,manifest,task:t,inputDigest:input.payload_digest,revision:manifest.snapshot_refs?.repository_snapshot_id??null})?.payload;
    const qualificationWaiting=(!receipt||receipt.status==="DEPENDENCY_PENDING")?blockers(t,observed):[];
    return {task_id:t.task_id,kind:t.kind,role:t.role,acceptance_ids:Array.isArray(t.acceptance_ids)?[...t.acceptance_ids]:[],depends_on:[...t.depends_on],waiting_for:waiting,...(qualificationWaiting.length?{qualification_waiting_for:qualificationWaiting}:{}),
      ...(directive?{field_directive:{directive_id:directive.directive.directive_id,directive_hash:directive.directive_hash,accepted_generation:directive.accepted_generation}}:{}),...(Array.isArray(t.paths)?{paths:[...t.paths]}:{}),...(typeof t.deliverable==="string"?{deliverable:t.deliverable}:{}),...(typeof t.verification==="string"?{verification:t.verification}:{}),status:receipt?.status??(waiting.length||qualificationWaiting.length?"DEPENDENCY_PENDING":"READY"),...(receipt?.status==="FAILED"&&typeof receipt.code==="string"&&/^[A-Z][A-Z0-9_]{0,79}$/.test(receipt.code)?{failure_code:receipt.code}:{})};
  });
  // Acceptance IDs come from the admitted plan. Link them to actual work
  // observations but do not infer semantic acceptance from receipt count.
  const catalog=plan.candidate.model_selection.acceptance_catalog??null;
  if(catalog!==null)require("../command-module/work-graph.js").validateAcceptanceCatalog(catalog,graph,input.payload.raw_request,plan.candidate.disposition);
  const acceptanceIds=catalog===null?[...new Set(tasks.flatMap(t=>t.acceptance_ids))]:catalog.map(row=>row.acceptance_id);
  // Existing completion gates require explicit absence of evidence gaps. A
  // previously good independent review can precede a newly admitted auxiliary
  // contradiction or revision; the read-only projection must not mark MET.
  const followups=final?.graph_reasoning_followup_required;
  const reasoningFollowup=followups!==undefined&&(!Array.isArray(followups)||followups.length>0);
  const followupIds=Array.isArray(followups)?[...new Set(followups.filter(row=>{
    const task=byId.get(row?.task_id);
    return task&&task.acceptance_ids?.includes(row.acceptance_id)&&acceptanceIds.includes(row.acceptance_id);
  }).map(row=>row.acceptance_id))]:[];
  const settledEvidence=final?.evidence_gap===false&&final?.pending_reconciliation===false&&!reasoningFollowup;
  const acceptance=acceptanceIds.map(id=>{
    const assigned=tasks.filter(t=>t.acceptance_ids.includes(id));
    const failed=assigned.filter(t=>{
      const row=receipts.get(t.task_id),value=row?.observation?.result??row?.result;
      return t.status==="FAILED"||(t.kind==="review"&&value?.verdict==="FAIL")||(t.kind==="verification"&&value?.verification?.status==="FINAL_INVALID");
    }).map(t=>t.task_id);
    const pending=assigned.filter(t=>t.status!=="RESULT").map(t=>t.task_id);
    const planningMet=acceptanceIds.length===1&&id==="original_request"&&final?.mission_complete===true&&final?.planning_completion?.complete===true&&final?.patch_applied===false;
    const proof=final&&catalog!==null?require("./completion-gate.js").developmentAcceptanceReviewCoverage(plan.candidate,final.graph_results):null;
    const reviewed=proof?.complete===true&&final?.acceptance_review?.complete===true&&proof.covered.includes(id)&&final.acceptance_review.covered?.includes(id)&&final.pending_reconciliation===false;
    const met=settledEvidence&&(planningMet||reviewed)&&!failed.length&&!pending.length;
    const requirement=catalog?.find(row=>row.acceptance_id===id);
    return {acceptance_id:id,...(requirement?{requirement:requirement.requirement,verification:requirement.verification}:{}),task_ids:assigned.map(t=>t.task_id),failed_task_ids:failed,pending_task_ids:pending,status:met?"MET":failed.length?"UNMET":"UNKNOWN"};
  });
  return {execution:plan.graph_execution,original_request_digest:input.payload_digest,...(revision?{graph_revision:revision.payload.ordinal}:{}),...(catalog===null?{}:{goal}),tasks,acceptance,
    final_observation:final?{state:final.state,mission_complete:final.mission_complete===true,pending_reconciliation:final.pending_reconciliation===true,evidence_gap:final.evidence_gap===true?true:final.evidence_gap===false?false:null,...(reasoningFollowup?{reasoning_followup_required:true,reasoning_followup_acceptance_ids:followupIds}:{})}:null,
    ready_task_ids:tasks.filter(t=>t.status==="READY").map(t=>t.task_id),
    unresolved_effect_task_ids:tasks.filter(t=>t.status==="DISPATCHED").map(t=>t.task_id),
    failed_task_ids:tasks.filter(t=>t.status==="FAILED").map(t=>t.task_id),
    acceptance_status:"NOT_EVALUATED_BY_STATE_PROJECTION"};
}
function createRunObservationProvider({runId,authority=null,runtimeEvidence=null}={}){
  const boundRunId=String(runId||"");if(!boundRunId)throw new Error("RUN_OBSERVATION_RUN_ID_REQUIRED");
  function readState(args={}){
    assertBoundCurrentRunArgs(args);
    if(!authority||typeof authority.load!=="function")throw new Error("RUN_STATE_AUTHORITY_NOT_CONFIGURED");
    const legacy=authority.load(boundRunId);
    let durable=null;
    if(typeof authority.durableEnabled==="function"&&authority.durableEnabled()){
      const loaded=authority.loadDurable(boundRunId);
      durable={
        generation:loaded.state.generation,
        execution_epoch:loaded.state.execution_epoch,
        job_status:loaded.state.job_status,
        workflow_cursor:projectCursor(loaded.manifest.workflow_cursor),
        role_executions:projectRoleExecutions(loaded.manifest.role_execution_refs),
        work_graph:projectGraphState({runId:boundRunId,manifest:loaded.manifest,authority}),
      };
    }
    return{
      schema:"debugai.current-run-state/v1",
      run_id:boundRunId,
      legacy:{state:legacy.state,revision_id:legacy.revision_id,loop_count:Number(legacy.loop_count||0),current_error_present:Boolean(legacy.current_error_fp)},
      durable,
    };
  }
  function readTrace(args={}){
    assertBoundCurrentRunArgs(args);
    if(!runtimeEvidence||typeof runtimeEvidence.list!=="function")throw new Error("RUNTIME_TRACE_STORE_NOT_CONFIGURED");
    const types=normalizeTraceTypes(args.types),limit=boundedNumber(args.limit,{min:1,max:24,fallback:12}),maxChars=boundedNumber(args.max_chars_per_record,{min:200,max:2000,fallback:800});
    const records=runtimeEvidence.list(boundRunId,{types,limit});
    const items=[];
    for(const record of records){
      if(!record||record.schema!=="runtime-evidence/v1"||record.run_id!==boundRunId||!TRACE_TYPE_SET.has(record.type))throw new Error("RUNTIME_TRACE_RECORD_INVALID");
      const projected=boundedPayload(record.payload,maxChars);
      items.push({id:record.id,type:record.type,created_at:record.created_at,...projected});
    }
    return{
      schema:"debugai.current-run-trace/v1",
      run_id:boundRunId,
      requested_types:types,
      count:items.length,
      records:items,
    };
  }
  return Object.freeze({run_id:boundRunId,readState,readTrace});
}

module.exports={TRACE_TYPES,stable,digest,boundedPayload,normalizeTraceTypes,projectCursor,projectRoleExecutions,projectGraphState,createRunObservationProvider};
