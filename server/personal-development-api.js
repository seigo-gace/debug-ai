"use strict";
// Thin local API transport; the existing command module and RunAuthority own
// all planning, execution and accepted-run state. No additional worker/store.
const crypto=require("node:crypto");
const {runDevelopTurn}=require("./chat/develop-lane.js");
const {PERSONAL_MODEL_IDS,PERSONAL_PLANNER,PERSONAL_DIRECT_ROLES,ROLE_EXECUTION_PROFILES}=require("./roles.js");
const {validateCandidate,localTaskPacket}=require("./command-module/index.js");
const {supportsDevelopmentGraph,planningCapability}=require("./command-module/work-graph.js");
const {qualifyDevelopmentGraphDelivery}=require("./control/completion-gate.js");
const {parseDirectReviewRequest}=require("./control/sandbox-patch-candidate.js");
const hash=v=>crypto.createHash("sha256").update(JSON.stringify(v)).digest("hex");
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
function fail(code){throw Object.assign(Error(code),{code});}
// Direct candidate generation uses the existing isolated graph. The caller
// specifies the exact task and repository-relative edit scope within the
// original request string, so the current immutable UUID binding is sufficient.
// Historical A1 plans remain readable, but no new admission may use one.
function directCatalog(plan,raw,catalog,assignmentGraph=null){
  if(!Array.isArray(catalog)||!catalog.length)fail("PERSONAL_DIRECT_ACCEPTANCE_CATALOG_REQUIRED");
  const acceptance_ids=catalog.map(row=>row?.acceptance_id);
  if(!acceptance_ids.every(id=>typeof id==="string"&&id.length>0)||new Set(acceptance_ids).size!==acceptance_ids.length)
    fail("PERSONAL_WORK_GRAPH_ACCEPTANCE_CATALOG_INVALID");
  const selected=plan.model_selection;
  const allIds=[...acceptance_ids];
  const semanticAssignments=new Map();
  if(Array.isArray(assignmentGraph)){
    for(const task of assignmentGraph){
      if(!task||typeof task.kind!=="string"||!Array.isArray(task.acceptance_ids))continue;
      const current=semanticAssignments.get(task.kind)??[];
      for(const id of task.acceptance_ids)if(acceptance_ids.includes(id)&&!current.includes(id))current.push(id);
      semanticAssignments.set(task.kind,current);
    }
  }
  const assignedFor=t=>{
    // Candidate, deterministic verification and final review are whole-result
    // obligations. Intermediate research/diagnosis consumes only the semantic
    // assignment selected by the existing planner when one is available.
    if(["candidate","verification","review"].includes(t.kind))return allIds;
    const assigned=semanticAssignments.get(t.kind);
    return assigned?.length?assigned:allIds;
  };
  const candidate={...plan,model_selection:{...selected,acceptance_catalog:catalog,
    work_graph:selected.work_graph.map(t=>({...t,acceptance_ids:assignedFor(t)}))}};
  validateCandidate(JSON.stringify(candidate),{evidence:[],instruction:raw},{personal:true});
  return candidate;
}
function directPatchPlan(raw){
  let input;try{input=JSON.parse(raw);}catch{fail("PERSONAL_PATCH_SCOPE_REQUIRED");}
  if(!input||typeof input!=="object"||Array.isArray(input)||!["paths|task","acceptance_catalog|paths|task"].includes(Object.keys(input).sort().join("|"))||typeof input.task!=="string"||!input.task.trim()||!Array.isArray(input.paths)||!input.paths.length)fail("PERSONAL_PATCH_SCOPE_REQUIRED");
  const task=(task_id,kind,role,depends_on,deliverable,verification)=>({task_id,kind,role,depends_on,paths:input.paths,deliverable,verification,acceptance_ids:["A1"]});
  const candidate={disposition:"PLAN",expected_decision:"Explicit caller-selected isolated candidate, deterministic tests and independent review",action_plan:["Generate scoped candidate","Run existing isolated checks","Review actual candidate and test evidence independently"],model_selection:{roles:["patch_engineer","local_reviewer"],policy:"Explicit caller selection; existing verification and independent reviewer; no planner inference",work_graph:[
    task("candidate","candidate","patch_engineer",[],input.task,"Original requirement and selected paths"),
    task("verify","verification","tool",["candidate"],"Execute existing configured checks on the candidate in Sandbox","Actual exit status and test receipts"),
    task("review","review","local_reviewer",["verify"],"Independently review candidate and executed checks against original requirement","Evidence-backed verdict")
  ]},tool_selection:"Existing candidate service and isolated Sandbox",correction:"Candidate only; never apply",verification:"Actual configured checks and independent Local Reviewer",completion_criteria:input.task,evidence_refs:[],unknowns:[]};
  validateCandidate(JSON.stringify(candidate),{evidence:[],instruction:raw},{personal:true});
  if(!supportsDevelopmentGraph(candidate))fail("PERSONAL_PATCH_SCOPE_REQUIRED");
  return Object.hasOwn(input,"acceptance_catalog")?directCatalog(candidate,raw,input.acceptance_catalog):candidate;
}
// Explicit repair is distinct from diagnosis-only. Reuse the admitted diagnosis
// workflow and its existing candidate continuation; paths grant no apply authority.
function directDebugPlan(raw){
  let input;try{input=JSON.parse(raw);}catch{return null;}
  if(input?.capability!=="debug")return null;
  if(!["capability|paths|task","acceptance_catalog|capability|paths|task"].includes(Object.keys(input).sort().join("|"))||typeof input.task!=="string"||!input.task.trim()||!Array.isArray(input.paths)||!input.paths.length)fail("PERSONAL_PATCH_SCOPE_REQUIRED");
  const task=(task_id,kind,role,depends_on,deliverable,verification)=>({task_id,kind,role,depends_on,paths:input.paths,deliverable,verification,acceptance_ids:["A1"]});
  const candidate={disposition:"PLAN",expected_decision:"Reproduce, diagnose and repair the reported defect",action_plan:["Reproduce and inspect source","Evaluate cause and counter-evidence","Generate scoped correction","Run existing candidate checks","Independently review candidate and evidence; await existing apply approval"],model_selection:{roles:["code_scout","diagnoser","local_reviewer","patch_engineer"],policy:"Existing diagnosis and patch continuation; no planner inference",work_graph:[
    task("research","research","code_scout",[],"Reproduction and exact source evidence","Actual observations"),
    task("diagnose","diagnosis","diagnoser",["research"],"Supported cause and counter-evidence","Falsification"),
    task("candidate","candidate","patch_engineer",["diagnose"],input.task,"Original request and selected paths"),
    task("verify","verification","tool",["candidate"],"Existing Sandbox checks","Actual check receipts"),
    task("review","review","local_reviewer",["verify"],"Independent review of correction","Evidence-backed verdict")
  ]},tool_selection:"Existing reproduction, source, Sandbox and patch continuation",correction:"Isolated candidate only until existing approval",verification:"Reproduction, cause, executed checks and independent review",completion_criteria:input.task,evidence_refs:[],unknowns:[]};
  validateCandidate(JSON.stringify(candidate),{evidence:[],instruction:raw},{personal:true});
  return Object.hasOwn(input,"acceptance_catalog")?directCatalog(candidate,raw,input.acceptance_catalog):candidate;
}
function createPersonalDevelopmentApi({aiCore,workflow,repoPolicy,authority,develop=runDevelopTurn}={}){
  if(aiCore?.active_role_profile!=="PERSONAL_DEVELOPMENT")return null;
  if(!workflow||typeof workflow.findChatAnalysis!=="function"||!repoPolicy||["bindPersonalDevelopmentRequest","personalDevelopmentRequests","personalDevelopmentOutcome","assertPersonalDevelopmentRevision","personalDevelopmentAdmissionIntent"].some(key=>typeof authority?.[key]!=="function"))fail("PERSONAL_DEVELOPMENT_API_CONFIG_INVALID");
  const pending=new Map();
  // Only pre-admission transport receipts. Accepted runs remain exclusively
  // owned by the existing durable RunAuthority. Bound inactive receipts.
  const outcomes=new Map();
  function remember(key,value){if(value.run_id===null)authority.personalDevelopmentOutcome(value.request_id,value);outcomes.set(key,value);while(outcomes.size>128)outcomes.delete(outcomes.keys().next().value);}
  function normalize(input){
    if(!input||typeof input!=="object"||Array.isArray(input)||Object.keys(input).some(k=>!["request_id","request","repo","role"].includes(k))||
      (input.role!==undefined&&!PERSONAL_DIRECT_ROLES.includes(input.role))||typeof input.request_id!=="string"||!UUID.test(input.request_id)||typeof input.request!=="string"||!input.request.trim()||typeof input.repo!=="string"||!input.repo.trim())fail("PERSONAL_DEVELOPMENT_REQUEST_INVALID");
    const repo=repoPolicy.assertRepo(input.repo),request=input.request.trim();
    const role=input.role??null;
    const patchPlan=role==="patch_engineer"?directPatchPlan(input.request):null;
    const debugPlan=role==="diagnoser"?directDebugPlan(input.request):null;
    const reviewRequest=role==="local_reviewer"?parseDirectReviewRequest(input.request):null;
    const origin={chat_id:input.request_id,turn_id:hash(role?[repo,request,role]:[repo,request]).slice(0,36)};
    return {repo,request,rawRequest:input.request,role,patchPlan,debugPlan,reviewRequest,origin,id:input.request_id,key:hash(origin)};
  }
  // Extract only when no explicit catalogue was supplied. Reuse the current
  // command module; its proposed role/graph/path choices do not replace the
  // caller-selected direct lane. Failure is a concrete admission insufficiency.
  async function admitDirectPlan(task,plan){
    if(Array.isArray(plan.model_selection.acceptance_catalog))return plan;
    if(typeof workflow.evaluateCommandModule!=="function")fail("PERSONAL_DIRECT_ACCEPTANCE_CATALOG_REQUIRED");
    // Both direct request forms have already been validated. Project explicit
    // debug into the existing scoped selector without rewriting the bound
    // original request; the direct lane still owns its original graph.
    const original=JSON.parse(task.rawRequest);
    const instruction=task.role==="diagnoser"?JSON.stringify({task:original.task,paths:original.paths}):task.rawRequest;
    const packet=localTaskPacket({case_id:"chat_dev_"+hash(task.origin).slice(0,16),instruction,
      context:"Extract all distinct mandatory requirements verbatim with concrete verification conditions into the existing acceptance_catalog. The caller already selected the direct "+task.role+" lane and exact paths; do not expand scope. Only the catalog and semantic intermediate research/diagnosis requirement assignments are consumed from the proposed selection. The caller's existing direct workflow owns execution, deterministic verification and independent review. Do not omit constraints or claim evidence or execution.",evidence:[],data_class:"LOCAL_ONLY"});
    const result=await workflow.evaluateCommandModule({packet,mode:"QWEN_ONLY",developmentSelection:true,maxTokensByModel:{[PERSONAL_PLANNER]:Number.isSafeInteger(aiCore.local_thinking_max_tokens)&&aiCore.local_thinking_max_tokens>0?aiCore.local_thinking_max_tokens:1024},deadlineAt:Date.now()+600000});
    const chosen=result?.selected_candidate;
    if(chosen?.disposition!=="PLAN"||chosen.unknowns?.length!==0||!Array.isArray(chosen.model_selection?.acceptance_catalog))fail("PERSONAL_DIRECT_ACCEPTANCE_CATALOG_REQUIRED");
    validateCandidate(JSON.stringify(chosen),packet,{personal:true});
    return directCatalog(plan,task.rawRequest,chosen.model_selection.acceptance_catalog,chosen.model_selection.work_graph);
  }
  function bind(task,claim=false){return authority.bindPersonalDevelopmentRequest({requestId:task.id,repo:task.repo,rawRequest:task.rawRequest,role:task.role,claim});}
  // The admitted immutable graph, not a task-count heuristic or a model's
  // self-report, determines which candidate, checks and reviews belong together.
  // A delivered candidate never grants apply authority or mission completion.
  function graphHasUnsettledEvidence(graph){
    if(!graph)return false;
    // A previously accepted review may predate a newly admitted auxiliary
    // contradiction or revision. The public receipt must not upgrade it.
    const followup=graph.graph_reasoning_followup_required;
    return graph.evidence_gap===true||graph.pending_reconciliation===true||
      (Object.hasOwn(graph,"graph_reasoning_followup_required")&&(!Array.isArray(followup)||followup.length>0));
  }
  function candidateDelivery(task,graph,settled,execution,found){
    const admitted=execution?.admitted_work_graph;
    const plan=admitted===undefined?null:{disposition:"PLAN",unknowns:[],model_selection:{roles:execution.selected_roles,work_graph:admitted,...(Array.isArray(execution.admitted_acceptance_catalog)?{acceptance_catalog:execution.admitted_acceptance_catalog}:{})}};
    const delivery=qualifyDevelopmentGraphDelivery({plan,graph,settled:settled&&!graphHasUnsettledEvidence(graph),directPaths:task.patchPlan?.model_selection.work_graph[0].paths??null,strictPlanning:true});
    if(delivery?.status==="VERIFIED_CANDIDATE_AVAILABLE"&&typeof workflow.candidateReferenceStatus==="function"){
      return {...delivery,candidate_reference_status:workflow.candidateReferenceStatus(found.run_id,delivery,found.durable?.generation)};
    }
    return delivery;
  }
  function receipt(task,found){
    // A completed read-only stage is not necessarily an accepted mission.
    // Preserve the authoritative state, expose the actual terminal result to
    // clients and do not treat a stopped investigation as an active run.
    // Cancellation is terminal in RunAuthority and CLI wait. It may retain
    // an older legacy RESOLVING projection; do not give it success or replay.
    if(found.durable?.job_status==="CANCELLED"&&found.durable?.active_in_process===false)
      return {schema:"debugai.personal-development/v1",request_id:task.id,state:"CANCELLED",run_id:found.run_id,run_status:found,execution_profile:"PERSONAL_DEVELOPMENT",complete:false,requested_result_complete:false,execution_finished:true,followup_required:true};
    const complete=found.state==="COMPLETE"&&found.durable?.active_in_process!==true&&!["BLOCKED","FAILED","CANCELLED"].includes(found.durable?.job_status)&&found.chat_execution?.patch_continuation?.mission_complete===true&&
      !graphHasUnsettledEvidence(found.development_graph)&&!graphHasUnsettledEvidence(found.read_only_research);
    const settled=found.durable?.job_status==="DONE"&&found.durable?.active_in_process===false;
    const research=found.read_only_research,verification=found.read_only_verification?.verification;
    let readOnlyOutcome=null;
    const graph=found.development_graph;
    if(graph&&complete&&settled)return {schema:"debugai.personal-development/v1",request_id:task.id,state:"COMPLETE",run_id:found.run_id,run_status:found,execution_profile:"PERSONAL_DEVELOPMENT",complete:true,requested_result_complete:true,execution_finished:true,followup_required:false};
    if(graph?.schema==="debugai.development-graph/v1"&&graph.run_id===found.run_id&&found.durable?.active_in_process===false&&(settled||found.durable?.job_status==="BLOCKED")){const delivery=candidateDelivery(task,graph,settled,found.chat_execution,found);const intent=found.chat_execution?.admitted_delivery_intent,catalog=found.chat_execution?.admitted_acceptance_catalog??[],criterion=catalog.find(c=>c.acceptance_id===intent?.acceptance_id);const candidateOnly=intent?.mode==="CANDIDATE_ONLY"&&typeof criterion?.requirement==="string"&&criterion.requirement.trim().length>0&&(task.rawRequest.includes(criterion.requirement)||require("./command-module/work-graph.js").scopedDevelopmentRequest(task.rawRequest)?.task.includes(criterion.requirement))&&graph.acceptance_review?.complete===true&&graph.acceptance_review?.covered?.includes(intent.acceptance_id)&&delivery?.status==="VERIFIED_CANDIDATE_AVAILABLE";const requestedCandidateComplete=Boolean(candidateOnly||task.patchPlan&&delivery?.status==="VERIFIED_CANDIDATE_AVAILABLE");return {schema:"debugai.personal-development/v1",request_id:task.id,state:graph.pending_reconciliation?"DEVELOPMENT_GRAPH_RECONCILIATION_REQUIRED":graph.state,run_id:found.run_id,run_status:found,execution_profile:"PERSONAL_DEVELOPMENT",complete:false,requested_result_complete:requestedCandidateComplete,execution_finished:settled,followup_required:!requestedCandidateComplete,...(delivery?{candidate_delivery:delivery}:{})};}
    if(found.durable?.job_status==="BLOCKED"&&found.durable?.active_in_process===false&&research?.schema==="debugai.read-only-research/v1"&&research.run_id===found.run_id&&research.pending_reconciliation===true){
      return {schema:"debugai.personal-development/v1",request_id:task.id,state:"READ_ONLY_GRAPH_RECONCILIATION_REQUIRED",run_id:found.run_id,run_status:found,execution_profile:"PERSONAL_DEVELOPMENT",complete:false,execution_finished:false,followup_required:true};
    }
    if(task.role==="diagnoser"&&!task.debugPlan&&settled&&found.diagnosis_result?.run_id===found.run_id){
      const d=found.diagnosis_result,checks=d.deterministic_verification?.checks??[];
      const reproduced=checks.some(c=>c.status==="FAIL"&&c.executed===true&&!c.timed_out&&c.sandbox?.backend==="sidecar+landlock+seccomp");
      const reviewed=reproduced&&d.state==="HYPOTHESIS_APPROVED"&&d.local_hypothesis_review?.json?.verdict==="PASS";
      return {schema:"debugai.personal-development/v1",request_id:task.id,state:reviewed?"DIAGNOSIS_REVIEWED":"DIAGNOSIS_UNVERIFIED",run_id:found.run_id,run_status:found,execution_profile:"PERSONAL_DEVELOPMENT",complete:false,requested_result_complete:reviewed,execution_finished:true,followup_required:!reviewed};
    }
    const capability=task.role===null?planningCapability(task.rawRequest):null;
    if(capability&&(settled||found.durable?.job_status==="BLOCKED"&&found.durable?.active_in_process===false)&&research?.schema==="debugai.read-only-research/v1"&&research.run_id===found.run_id&&research.planning_capability===capability){
      const g=research.planning_completion,done=settled&&!graphHasUnsettledEvidence(research)&&research.mission_complete===true&&research.patch_applied===false&&g?.schema==="debugai.planning-completion/v1"&&g.capability===capability&&g.complete===true;
      return {schema:"debugai.personal-development/v1",request_id:task.id,state:done?"PLANNING_DELIVERABLE_COMPLETE":"PLANNING_DELIVERABLE_UNVERIFIED",run_id:found.run_id,run_status:found,execution_profile:"PERSONAL_DEVELOPMENT",planning_capability:capability,complete:done,requested_result_complete:done,execution_finished:settled,followup_required:!done};
    }
    if(settled&&research?.schema==="debugai.read-only-research/v1"&&research.run_id===found.run_id){
      if(!graphHasUnsettledEvidence(research)&&research.requested_result_complete===true&&research.acceptance_review?.complete===true&&research.evidence_gap===false&&research.patch_applied===false&&research.pending_reconciliation===false)return {schema:"debugai.personal-development/v1",request_id:task.id,state:"READ_ONLY_RESULT_REVIEWED",run_id:found.run_id,run_status:found,execution_profile:"PERSONAL_DEVELOPMENT",complete:false,requested_result_complete:true,execution_finished:true,followup_required:false};
      readOnlyOutcome=research.evidence_gap===true||research.source_result_status==="INSUFFICIENT_EVIDENCE"||research.research?.research_status==="INSUFFICIENT_EVIDENCE"||research.local_review?.verdict==="INSUFFICIENT_EVIDENCE"?"READ_ONLY_INSUFFICIENT_EVIDENCE":"READ_ONLY_RESULT_UNVERIFIED";
    }else if(settled&&found.read_only_verification?.schema==="debugai.chat-read-only-verification/v1"&&found.read_only_verification.run_id===found.run_id&&verification?.schema==="debugai.verify-result/v1"){
      if(verification.review_mode==="SOURCE_ONLY")readOnlyOutcome=verification.source_review_verdict==="FAIL"?"READ_ONLY_SOURCE_REVIEW_FAILED":verification.source_review_verdict==="PASS"?"READ_ONLY_SOURCE_REVIEW_PASSED":"READ_ONLY_INSUFFICIENT_EVIDENCE";
      else readOnlyOutcome=verification.verdict==="FAIL"?"READ_ONLY_VERIFICATION_FAILED":verification.verdict==="PASS"?"READ_ONLY_VERIFICATION_PASSED":"READ_ONLY_INSUFFICIENT_EVIDENCE";
    }
    // An idle durable terminal state may have no specialised result (for
    // example a failed model/Tool call before final aggregation). Expose the
    // actual processing boundary without declaring a mission complete.
    const qualifiedReview=task.role==="local_reviewer"&&settled&&found.read_only_verification?.run_id===found.run_id&&verification?.schema==="debugai.verify-result/v1"&&verification.read_only===true&&verification.patch_applied===false&&verification.review_evidence?.coverage?.complete===true&&!verification.local_review_error&&verification.local_review?.decision==="DONE"&&["PASS","FAIL"].includes(verification.local_review.verdict)&&verification.local_review.verdict===(verification.review_mode==="SOURCE_ONLY"?verification.source_review_verdict:verification.verdict);
    const idle=found.durable?.active_in_process===false;
    const terminal=idle&&["DONE","FAILED"].includes(found.durable?.job_status);
    const blocked=idle&&found.durable?.job_status==="BLOCKED";
    return {schema:"debugai.personal-development/v1",request_id:task.id,state:readOnlyOutcome??(blocked?"BLOCKED":idle&&found.durable?.job_status==="FAILED"?"FAILED":found.state??"ACCEPTED"),run_id:found.run_id,run_status:found,execution_profile:"PERSONAL_DEVELOPMENT",complete,...(readOnlyOutcome||terminal||blocked?{requested_result_complete:Boolean(complete||qualifiedReview),execution_finished:Boolean(readOnlyOutcome||terminal),followup_required:!complete&&!qualifiedReview}:{})};
  }
  function capabilities(){return {schema:"debugai.personal-development-capabilities/v1",product_name:"Lord",profile:"PERSONAL_DEVELOPMENT",planner:PERSONAL_PLANNER,models:Object.keys(PERSONAL_MODEL_IDS),roles:ROLE_EXECUTION_PROFILES.PERSONAL_DEVELOPMENT,transport:"local_api",direct_roles:[...PERSONAL_DIRECT_ROLES],capability_contracts:{
    design:{responsibility:"planning",route:"planner",request:{capability:"design",task:"string"},deliverable:"requirements, architecture, contracts, technology and reuse choices"},
    planning:{responsibility:"planning",route:"planner",request:{capability:"planning",task:"string"},deliverable:"work, dependencies, acceptance and verification plan"},
    internal_research:{responsibility:"research",role:"code_scout"},
    external_research:{responsibility:"research",role:"researcher"},
    code_generation:{responsibility:"development",role:"patch_engineer",request:{task:"string",paths:"repository-relative edit scope",acceptance_catalog:"optional existing acceptance catalog; required before admission"}},
    debug:{responsibility:"development",role:"diagnoser",supporting_roles:["causal_scout","code_scout","patch_engineer"],diagnosis_only:"plain task",repair_request:{capability:"debug",task:"string",paths:"repository-relative edit scope",acceptance_catalog:"optional existing acceptance catalog; required before admission"},apply:"existing_approval_required"},
    independent_review:{responsibility:"review",role:"local_reviewer"}
  },combined_route:"existing planner and work graph; necessary dependencies only",direct_review_request:{plain_text:true,structured:{task:"string",paths:"optional repository-relative paths",candidate_id:"optional existing candidate ID",candidate_hash:"required with candidate_id",review_mode:"optional TEST_REQUIRED (default) or SOURCE_ONLY"},candidate_effect:"isolated verification only"},external_teacher:false,continuation:"existing_run_authority",patch_apply:"existing_approval_required"};}
  function admissionUnknown(task){return {schema:"debugai.personal-development/v1",request_id:task.id,state:"PLANNING_FAILED_OR_UNCERTAIN",run_id:null,error_code:"PERSONAL_DEVELOPMENT_PLANNING_DISPATCH_OUTCOME_UNKNOWN",execution_profile:"PERSONAL_DEVELOPMENT",complete:false,requested_result_complete:false,execution_finished:false,followup_required:true};}
  async function lookup(input){
    const task=normalize(input),binding=bind(task),found=await workflow.findChatAnalysis(task.origin);
    if(found)return receipt(task,found);
    const previous=outcomes.get(task.key)??authority.personalDevelopmentOutcome(task.id);
    if(previous)return previous;
    if(pending.has(task.key))return {schema:"debugai.personal-development/v1",request_id:task.id,state:"PLANNING",run_id:null,complete:false};
    if(binding&&authority.personalDevelopmentAdmissionIntent(binding)!=="NOT_STARTED")return admissionUnknown(task);
    return {schema:"debugai.personal-development/v1",request_id:task.id,state:"NO_ACCEPTED_RUN",run_id:null,complete:false};
  }
  async function start(input){
    const task=normalize(input);bind(task);
    const planning={schema:"debugai.personal-development/v1",request_id:task.id,state:"PLANNING",run_id:null,complete:false};
    // Accepted RunAuthority state takes precedence over transport receipts.
    const accepted=await workflow.findChatAnalysis(task.origin);
    if(accepted)return receipt(task,accepted);
    if(pending.has(task.key))return planning;
    if(outcomes.has(task.key))return outcomes.get(task.key);
    const previous=authority.personalDevelopmentOutcome(task.id);
    if(previous)return previous;
    if(pending.size>=16)fail("PERSONAL_DEVELOPMENT_PLANNING_BUSY");
    const binding=bind(task,true);
    if(authority.personalDevelopmentAdmissionIntent(binding)!=="NOT_STARTED"){
      const unresolved=admissionUnknown(task);remember(task.key,unresolved);return unresolved;
    }
    const operation=async()=>{
      try{
        const found=await workflow.findChatAnalysis(task.origin);
        if(found){remember(task.key,receipt(task,found));return;}
        const expectedRepositorySnapshotId=authority.assertPersonalDevelopmentRevision(binding);
        // Seal before any pre-Run inference or admission. An exception after
        // this point never entitles startup to repeat the same UUID.
        if(authority.personalDevelopmentAdmissionIntent(binding,{claim:true})!=="CLAIMED"){remember(task.key,admissionUnknown(task));return;}
        if(task.patchPlan){
          const candidate=await admitDirectPlan(task,task.patchPlan);
          authority.assertPersonalDevelopmentRevision(binding);
          const accepted=await workflow.startAnalysis({repo:task.repo,rawRequest:task.rawRequest,executionProfile:"PERSONAL_DEVELOPMENT"},{chatOrigin:task.origin,commandMode:"QWEN_ONLY",commandPlan:{case_id:"chat_dev_"+hash(task.origin).slice(0,16),planning_deadline_at:null,candidate,graph_execution:"DEVELOPMENT_V1"},expectedRepositorySnapshotId});
          remember(task.key,{schema:"debugai.personal-development/v1",request_id:task.id,state:accepted.state,run_id:accepted.run_id,execution_profile:"PERSONAL_DEVELOPMENT",complete:false});
          return;
        }
        if(task.role==="diagnoser"){
          // The existing diagnosis lane owns real reproduction, source
          // investigation and independent R7 review. No patch role or apply.
          const candidate=task.debugPlan?await admitDirectPlan(task,task.debugPlan):{disposition:"PLAN",expected_decision:"Reproduce the reported failure and identify the supported cause",action_plan:["Run existing configured reproduction checks","Inspect source facts","Evaluate causal hypotheses and counter-evidence","Independently review the diagnosis"],model_selection:{roles:["code_scout","diagnoser","local_reviewer"],policy:"Explicit caller-selected diagnosis with existing dependencies; no planner inference"},tool_selection:"Existing Sandbox, source tools and diagnosis evidence tools",correction:"Explain a supported correction direction without generating or applying a patch",verification:"Actual reproduction evidence, falsification and independent review",completion_criteria:"Evidence-backed diagnosis or explicit insufficiency; original source unchanged",evidence_refs:[],unknowns:[]};
          authority.assertPersonalDevelopmentRevision(binding);
          const accepted=await workflow.startAnalysis({repo:task.repo,rawRequest:task.rawRequest,failure:{message:task.rawRequest},executionProfile:"PERSONAL_DEVELOPMENT"},{chatOrigin:task.origin,commandMode:"QWEN_ONLY",commandPlan:{case_id:"chat_dev_"+hash(task.origin).slice(0,16),planning_deadline_at:null,candidate},expectedRepositorySnapshotId});
          remember(task.key,{schema:"debugai.personal-development/v1",request_id:task.id,state:accepted.state,run_id:accepted.run_id,execution_profile:"PERSONAL_DEVELOPMENT",complete:false});
          return;
        }
        if(PERSONAL_DIRECT_ROLES.includes(task.role)){
          // Explicit parent-selected read-only role, not a generated planner decision.
          // The same admitted analysis workflow owns execution and recovery.
          const review=task.role==="local_reviewer";
          const rolePlan=review&&task.reviewRequest?.reviewMode==="SOURCE_ONLY"?["Independent source-only review",["Inspect exact source or isolated candidate change","Review the source against the original request without executing tests"],"Existing read-only evidence tools","Source evidence and actual limits of inspection; no runtime verification","Return source-only findings without claiming test success or applying changes"]:review?["Independent read-only verification",["Execute configured checks in the existing sandbox","Review actual results against the original request"],"Existing sandbox verification and read-only evidence tools","Actual configured checks and independent evidence review","Return evidence-backed reviewer verdict without applying changes"]:task.role==="researcher"?["Authority and source evidence research",["Retrieve relevant primary sources and specifications with existing research tools","Compare evidence and identify gaps"],"Existing source, knowledge and authority research tools","Actual retrieved sources and their authority, version and evidence","Return supported evidence selection and unresolved gaps without mutation"]:task.role==="causal_scout"?["Competing causal chains",["Inspect admitted observations and chronology","Compare causal hypotheses, counter-evidence and unresolved links"],"Existing causal evidence, history and runtime observation tools","Actual admitted evidence and counter-evidence","Return falsifiable causal candidates without claiming a confirmed root cause"]:["Source impact investigation",["Inspect actual repository source, symbols and dependencies","Return evidence-backed change impact and remaining unknowns"],"Existing read-only source tools","Actual source and dependency evidence on the pinned repository","Return source facts and their evidence without diagnosis or mutation"];
          const candidate={disposition:"PLAN",expected_decision:"Explicit parent-selected "+rolePlan[0],action_plan:rolePlan[1],model_selection:{roles:[task.role],policy:"Explicit caller selection; no planner inference"},tool_selection:rolePlan[2],correction:"No mutation",verification:rolePlan[3],completion_criteria:rolePlan[4],evidence_refs:[],unknowns:[]};
          const accepted=await workflow.startAnalysis({repo:task.repo,rawRequest:task.rawRequest,executionProfile:"PERSONAL_DEVELOPMENT"},{chatOrigin:task.origin,commandMode:"QWEN_ONLY",researchRoles:[task.role],commandPlan:{case_id:"chat_dev_"+hash(task.origin).slice(0,16),planning_deadline_at:null,candidate},expectedRepositorySnapshotId});
          remember(task.key,{schema:"debugai.personal-development/v1",request_id:task.id,state:accepted.state,run_id:accepted.run_id,execution_profile:"PERSONAL_DEVELOPMENT",complete:false});
          return;
        }
        const result=await develop({aiCore,workflow,instruction:task.rawRequest,targetRepo:task.repo,chatOrigin:task.origin,commandMode:"QWEN_ONLY",deadlineAt:Date.now()+600000,collectHostEvidence:false,expectedRepositorySnapshotId,compactScopedDevelopment:true});
        remember(task.key,{schema:"debugai.personal-development/v1",request_id:task.id,state:result.develop?.workflow_state??(result.develop?.state==="BLOCKED"?"PLANNING_FAILED_OR_UNCERTAIN":"PLAN_ONLY"),run_id:result.develop?.run_id??null,...(result.develop?.state==="BLOCKED"?{error_code:result.develop.reason||"PERSONAL_DEVELOPMENT_PLANNING_FAILED"}:{}),...(result.develop?.planning_capability?{planning_capability:result.develop.planning_capability,...(!result.develop.run_id?{execution_finished:true,followup_required:true}:{})}:{}),plan:result.content,development:result.develop,execution_profile:"PERSONAL_DEVELOPMENT",complete:false});
      }catch(error){
        const code=typeof error?.code==="string"&&/^[A-Z0-9_]{1,120}$/.test(error.code)?error.code:"PERSONAL_DEVELOPMENT_PLANNING_FAILED";
        remember(task.key,{schema:"debugai.personal-development/v1",request_id:task.id,state:"PLANNING_FAILED_OR_UNCERTAIN",run_id:null,error_code:code,complete:false});
      }
    };
    // Return promptly to MCP/HTTP; the existing workflow runs autonomously
    // after plan admission. Never start a duplicate on transport timeout.
    const promise=operation();pending.set(task.key,promise);
    void promise.finally(()=>{if(pending.get(task.key)===promise)pending.delete(task.key);}).catch(()=>{});
    return planning;
  }
  // Invoked once by the existing server lifecycle after accepted-run recovery.
  // Only versioned reservations that prove no prior admission intent may
  // start. A prior intent without a known outcome remains UNKNOWN.
  async function recoverPending(){
    // An unavailable original repository is a request-local refusal, not a
    // reason to strand unrelated reservations. The shared durable writer,
    // corrupt request/intent, and other unexpected failures still fail closed.
    const skipped=[],repositoryRefusals=new Set(["REPO_NOT_FOUND","REPO_NOT_DIRECTORY","REPO_OUTSIDE_WORKSPACE","REPO_NOT_ALLOWLISTED","WORKSPACE_ROOT_NOT_REPO"]);
    for(const input of authority.personalDevelopmentRequests()){
      try{
        const task=normalize(input);
        if(task.repo!==input.repo){
          // The stored path was canonical when the UUID was reserved. Never
          // look up or dispatch this reservation on a newly resolved alias.
          skipped.push({request_id:input.request_id,code:"PERSONAL_DEVELOPMENT_REQUEST_CONFLICT"});
          continue;
        }
        if(await workflow.findChatAnalysis(task.origin)||authority.personalDevelopmentOutcome(task.id))continue;
        while(pending.size>=16)await Promise.race([...pending.values()].map(p=>p.catch(()=>{})));
        await start(input);
      }catch(error){
        if(!repositoryRefusals.has(error?.code))throw error;
        skipped.push({request_id:input.request_id,code:error.code});
      }
    }
    if(skipped.length)console.warn("Personal development intake unavailable repositories",JSON.stringify(skipped));
    return {skipped};
  }
  return {capabilities,start,lookup,recoverPending};
}
module.exports={createPersonalDevelopmentApi};
