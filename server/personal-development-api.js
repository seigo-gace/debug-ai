"use strict";
// Thin local API transport; the existing command module and RunAuthority own
// all planning, execution and accepted-run state. No additional worker/store.
const crypto=require("node:crypto");
const {runDevelopTurn}=require("./chat/develop-lane.js");
const {PERSONAL_MODEL_IDS,PERSONAL_PLANNER,PERSONAL_DIRECT_ROLES,ROLE_EXECUTION_PROFILES}=require("./roles.js");
const {validateCandidate}=require("./command-module/index.js");
const {supportsDevelopmentGraph,developmentPlanningReviewTarget,planningCapability,developmentAcceptanceCoverage}=require("./command-module/work-graph.js");
const {parseDirectReviewRequest}=require("./control/sandbox-patch-candidate.js");
const hash=v=>crypto.createHash("sha256").update(JSON.stringify(v)).digest("hex");
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
function fail(code){throw Object.assign(Error(code),{code});}
// Direct candidate generation uses the existing isolated graph. The caller
// specifies the exact task and repository-relative edit scope within the
// original request string, so the current immutable UUID binding is sufficient.
function directPatchPlan(raw){
  let input;try{input=JSON.parse(raw);}catch{fail("PERSONAL_PATCH_SCOPE_REQUIRED");}
  if(!input||typeof input!=="object"||Array.isArray(input)||Object.keys(input).sort().join("|")!=="paths|task"||typeof input.task!=="string"||!input.task.trim()||!Array.isArray(input.paths)||!input.paths.length)fail("PERSONAL_PATCH_SCOPE_REQUIRED");
  const task=(task_id,kind,role,depends_on,deliverable,verification)=>({task_id,kind,role,depends_on,paths:input.paths,deliverable,verification,acceptance_ids:["A1"]});
  const candidate={disposition:"PLAN",expected_decision:"Explicit caller-selected isolated candidate, deterministic tests and independent review",action_plan:["Generate scoped candidate","Run existing isolated checks","Review actual candidate and test evidence independently"],model_selection:{roles:["patch_engineer","local_reviewer"],policy:"Explicit caller selection; existing verification and independent reviewer; no planner inference",work_graph:[
    task("candidate","candidate","patch_engineer",[],input.task,"Original requirement and selected paths"),
    task("verify","verification","tool",["candidate"],"Execute existing configured checks on the candidate in Sandbox","Actual exit status and test receipts"),
    task("review","review","local_reviewer",["verify"],"Independently review candidate and executed checks against original requirement","Evidence-backed verdict")
  ]},tool_selection:"Existing candidate service and isolated Sandbox",correction:"Candidate only; never apply",verification:"Actual configured checks and independent Local Reviewer",completion_criteria:input.task,evidence_refs:[],unknowns:[]};
  validateCandidate(JSON.stringify(candidate),{evidence:[]},{personal:true});
  if(!supportsDevelopmentGraph(candidate))fail("PERSONAL_PATCH_SCOPE_REQUIRED");
  return candidate;
}
// Explicit repair is distinct from diagnosis-only. Reuse the admitted diagnosis
// workflow and its existing candidate continuation; paths grant no apply authority.
function directDebugPlan(raw){
  let input;try{input=JSON.parse(raw);}catch{return null;}
  if(input?.capability!=="debug")return null;
  if(Object.keys(input).sort().join("|")!=="capability|paths|task"||typeof input.task!=="string"||!input.task.trim()||!Array.isArray(input.paths)||!input.paths.length)fail("PERSONAL_PATCH_SCOPE_REQUIRED");
  const task=(task_id,kind,role,depends_on,deliverable,verification)=>({task_id,kind,role,depends_on,paths:input.paths,deliverable,verification,acceptance_ids:["A1"]});
  const candidate={disposition:"PLAN",expected_decision:"Reproduce, diagnose and repair the reported defect",action_plan:["Reproduce and inspect source","Evaluate cause and counter-evidence","Generate scoped correction","Run existing candidate checks","Independently review candidate and evidence; await existing apply approval"],model_selection:{roles:["code_scout","diagnoser","local_reviewer","patch_engineer"],policy:"Existing diagnosis and patch continuation; no planner inference",work_graph:[
    task("research","research","code_scout",[],"Reproduction and exact source evidence","Actual observations"),
    task("diagnose","diagnosis","diagnoser",["research"],"Supported cause and counter-evidence","Falsification"),
    task("candidate","candidate","patch_engineer",["diagnose"],input.task,"Original request and selected paths"),
    task("verify","verification","tool",["candidate"],"Existing Sandbox checks","Actual check receipts"),
    task("review","review","local_reviewer",["verify"],"Independent review of correction","Evidence-backed verdict")
  ]},tool_selection:"Existing reproduction, source, Sandbox and patch continuation",correction:"Isolated candidate only until existing approval",verification:"Reproduction, cause, executed checks and independent review",completion_criteria:input.task,evidence_refs:[],unknowns:[]};
  validateCandidate(JSON.stringify(candidate),{evidence:[]},{personal:true});
  return candidate;
}
function createPersonalDevelopmentApi({aiCore,workflow,repoPolicy,authority,develop=runDevelopTurn}={}){
  if(aiCore?.active_role_profile!=="PERSONAL_DEVELOPMENT")return null;
  if(!workflow||typeof workflow.findChatAnalysis!=="function"||!repoPolicy||["bindPersonalDevelopmentRequest","personalDevelopmentRequests","personalDevelopmentOutcome","assertPersonalDevelopmentRevision"].some(key=>typeof authority?.[key]!=="function"))fail("PERSONAL_DEVELOPMENT_API_CONFIG_INVALID");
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
  function bind(task,claim=false){return authority.bindPersonalDevelopmentRequest({requestId:task.id,repo:task.repo,rawRequest:task.rawRequest,role:task.role,claim});}
  // The admitted immutable graph, not a task-count heuristic or a model's
  // self-report, determines which candidate, checks and reviews belong together.
  // A delivered candidate never grants apply authority or mission completion.
  function candidateDelivery(task,graph,settled,execution){
    const admitted=execution?.admitted_work_graph;
    const plan=admitted===undefined?task.patchPlan:{disposition:"PLAN",unknowns:[],model_selection:{roles:execution.selected_roles,work_graph:admitted}};
    if(!plan)return null;
    const incomplete={status:"CANDIDATE_UNVERIFIED",patch_applied:false,apply_authority:"NONE"};
    if(!supportsDevelopmentGraph(plan)||!developmentAcceptanceCoverage(plan.model_selection.work_graph).complete||!settled||graph.pending_reconciliation||graph.state!=="CANDIDATE_TESTS_AND_REVIEW_OBSERVED"||graph.patch_applied!==false||graph.mission_complete!==false)return incomplete;
    const tasks=plan.model_selection.work_graph,candidateTask=tasks.find(t=>t.kind==="candidate"),candidate=graph.candidate,rows=graph.graph_results;
    if(!candidate||candidate.patch_applied!==false||!Array.isArray(rows)||rows.length!==tasks.length||rows.some(r=>r.status!=="RESULT"))return incomplete;
    const byId=new Map(rows.map(r=>[r.task_id,r]));
    if(byId.size!==tasks.length||tasks.some(t=>!byId.has(t.task_id)))return incomplete;
    const initial=byId.get(candidateTask.task_id)?.result,verifications=tasks.filter(t=>t.kind==="verification").map(t=>byId.get(t.task_id)?.result);
    const reviews=tasks.filter(t=>t.kind==="review"),finalReviews=reviews.filter(t=>developmentPlanningReviewTarget(tasks,t)===null).map(t=>byId.get(t.task_id));
    const planningReviews=reviews.filter(t=>developmentPlanningReviewTarget(tasks,t)!==null);
    if(!initial||verifications.some(v=>!v||v.initial_candidate_id!==initial.candidate_id||v.initial_candidate_hash!==initial.candidate_hash||
      v.candidate_id!==candidate.candidate_id||v.candidate_hash!==candidate.candidate_hash||!Array.isArray(v.verification?.checks)||!v.verification.checks.every(c=>c.patch_candidate_id===candidate.candidate_id&&c.patch_candidate_hash===candidate.candidate_hash))||
      finalReviews.some(r=>r.review_coverage?.complete!==true)||
      planningReviews.some(t=>{const target=developmentPlanningReviewTarget(tasks,t),row=byId.get(t.task_id);return row.planning_review_target!==target||row.planning_completion?.complete!==true||row.result?.verdict!=="PASS";})||
      !Array.isArray(candidate.files)||!candidate.files.length||candidate.files.some(f=>!candidateTask.paths.includes(f))||
      task.patchPlan&&candidate.files.some(f=>!task.patchPlan.model_selection.work_graph[0].paths.includes(f))||
      !require("./control/completion-gate.js").developmentGraphCandidateObserved({candidate,evidenceGap:false,checks:verifications.map(v=>v.verification),reviews:finalReviews.map(r=>r.result)}))return incomplete;
    const matched=(graph.result_evidence||[]).filter(r=>r.payload?.kind==="isolated_candidate_change"&&r.payload.value?.candidate_id===candidate.candidate_id&&r.payload.value?.candidate_hash===candidate.candidate_hash);
    if(matched.length!==1)return incomplete;
    const record=matched[0],v=record.payload.value;
    if(finalReviews.some(r=>!r.result.claims.some(c=>Array.isArray(c.evidence_refs)&&c.evidence_refs.includes(record.evidence_id))))return incomplete;
    try{require("./control/evidence-registry.js").assertEvidenceRecord(record);}catch{return incomplete;}
    if(!Array.isArray(v.files)||JSON.stringify([...v.files].sort())!==JSON.stringify([...candidate.files].sort())||!Array.isArray(v.operations)||!v.operations.length||
      v.operations.some(op=>!v.files.includes(op.path)))return incomplete;
    return {status:"VERIFIED_CANDIDATE_AVAILABLE",candidate_id:candidate.candidate_id,candidate_hash:candidate.candidate_hash,files:candidate.files,candidate_evidence:record,patch_applied:false,apply_authority:"NONE"};
  }
  function receipt(task,found){
    // A completed read-only stage is not necessarily an accepted mission.
    // Preserve the authoritative state, expose the actual terminal result to
    // clients and do not treat a stopped investigation as an active run.
    const complete=found.state==="COMPLETE"&&found.chat_execution?.patch_continuation?.mission_complete===true;
    const settled=found.durable?.job_status==="DONE"&&found.durable?.active_in_process===false;
    const research=found.read_only_research,verification=found.read_only_verification?.verification;
    let readOnlyOutcome=null;
    const graph=found.development_graph;
    if(graph?.schema==="debugai.development-graph/v1"&&graph.run_id===found.run_id&&found.durable?.active_in_process===false&&(settled||found.durable?.job_status==="BLOCKED")){const delivery=candidateDelivery(task,graph,settled,found.chat_execution);return {schema:"debugai.personal-development/v1",request_id:task.id,state:graph.pending_reconciliation?"DEVELOPMENT_GRAPH_RECONCILIATION_REQUIRED":graph.state,run_id:found.run_id,run_status:found,execution_profile:"PERSONAL_DEVELOPMENT",complete:false,execution_finished:settled,followup_required:true,...(delivery?{candidate_delivery:delivery}:{})};}
    if(found.durable?.job_status==="BLOCKED"&&found.durable?.active_in_process===false&&research?.schema==="debugai.read-only-research/v1"&&research.run_id===found.run_id&&research.pending_reconciliation===true){
      return {schema:"debugai.personal-development/v1",request_id:task.id,state:"READ_ONLY_GRAPH_RECONCILIATION_REQUIRED",run_id:found.run_id,run_status:found,execution_profile:"PERSONAL_DEVELOPMENT",complete:false,execution_finished:false,followup_required:true};
    }
    if(task.role==="diagnoser"&&!task.debugPlan&&settled&&found.diagnosis_result?.run_id===found.run_id){
      const d=found.diagnosis_result,checks=d.deterministic_verification?.checks??[];
      const reproduced=checks.some(c=>c.status==="FAIL"&&c.executed===true&&!c.timed_out&&c.sandbox?.backend==="sidecar+landlock+seccomp");
      const reviewed=reproduced&&d.state==="HYPOTHESIS_APPROVED"&&d.local_hypothesis_review?.json?.verdict==="PASS";
      return {schema:"debugai.personal-development/v1",request_id:task.id,state:reviewed?"DIAGNOSIS_REVIEWED":"DIAGNOSIS_UNVERIFIED",run_id:found.run_id,run_status:found,execution_profile:"PERSONAL_DEVELOPMENT",complete:false,execution_finished:true,followup_required:true};
    }
    const capability=task.role===null?planningCapability(task.rawRequest):null;
    if(capability&&(settled||found.durable?.job_status==="BLOCKED"&&found.durable?.active_in_process===false)&&research?.schema==="debugai.read-only-research/v1"&&research.run_id===found.run_id&&research.planning_capability===capability){
      const g=research.planning_completion,done=settled&&research.mission_complete===true&&research.patch_applied===false&&g?.schema==="debugai.planning-completion/v1"&&g.capability===capability&&g.complete===true;
      return {schema:"debugai.personal-development/v1",request_id:task.id,state:done?"PLANNING_DELIVERABLE_COMPLETE":"PLANNING_DELIVERABLE_UNVERIFIED",run_id:found.run_id,run_status:found,execution_profile:"PERSONAL_DEVELOPMENT",planning_capability:capability,complete:done,execution_finished:settled,followup_required:!done};
    }
    if(settled&&research?.schema==="debugai.read-only-research/v1"&&research.run_id===found.run_id){
      readOnlyOutcome=research.evidence_gap===true||research.source_result_status==="INSUFFICIENT_EVIDENCE"||research.research?.research_status==="INSUFFICIENT_EVIDENCE"||research.local_review?.verdict==="INSUFFICIENT_EVIDENCE"?"READ_ONLY_INSUFFICIENT_EVIDENCE":"READ_ONLY_RESULT_UNVERIFIED";
    }else if(settled&&found.read_only_verification?.schema==="debugai.chat-read-only-verification/v1"&&found.read_only_verification.run_id===found.run_id&&verification?.schema==="debugai.verify-result/v1"){
      if(verification.review_mode==="SOURCE_ONLY")readOnlyOutcome=verification.source_review_verdict==="FAIL"?"READ_ONLY_SOURCE_REVIEW_FAILED":verification.source_review_verdict==="PASS"?"READ_ONLY_SOURCE_REVIEW_PASSED":"READ_ONLY_INSUFFICIENT_EVIDENCE";
      else readOnlyOutcome=verification.verdict==="FAIL"?"READ_ONLY_VERIFICATION_FAILED":verification.verdict==="PASS"?"READ_ONLY_VERIFICATION_PASSED":"READ_ONLY_INSUFFICIENT_EVIDENCE";
    }
    // An idle durable terminal state may have no specialised result (for
    // example a failed model/Tool call before final aggregation). Expose the
    // actual processing boundary without declaring a mission complete.
    const idle=found.durable?.active_in_process===false;
    const terminal=idle&&["DONE","FAILED"].includes(found.durable?.job_status);
    const blocked=idle&&found.durable?.job_status==="BLOCKED";
    return {schema:"debugai.personal-development/v1",request_id:task.id,state:readOnlyOutcome??found.state??"ACCEPTED",run_id:found.run_id,run_status:found,execution_profile:"PERSONAL_DEVELOPMENT",complete,...(readOnlyOutcome||terminal||blocked?{execution_finished:Boolean(readOnlyOutcome||terminal),followup_required:!complete}:{})};
  }
  function capabilities(){return {schema:"debugai.personal-development-capabilities/v1",product_name:"Lord",profile:"PERSONAL_DEVELOPMENT",planner:PERSONAL_PLANNER,models:Object.keys(PERSONAL_MODEL_IDS),roles:ROLE_EXECUTION_PROFILES.PERSONAL_DEVELOPMENT,transport:"local_api",direct_roles:[...PERSONAL_DIRECT_ROLES],capability_contracts:{
    design:{responsibility:"planning",route:"planner",request:{capability:"design",task:"string"},deliverable:"requirements, architecture, contracts, technology and reuse choices"},
    planning:{responsibility:"planning",route:"planner",request:{capability:"planning",task:"string"},deliverable:"work, dependencies, acceptance and verification plan"},
    internal_research:{responsibility:"research",role:"code_scout"},
    external_research:{responsibility:"research",role:"researcher"},
    code_generation:{responsibility:"development",role:"patch_engineer"},
    debug:{responsibility:"development",role:"diagnoser",supporting_roles:["causal_scout","code_scout","patch_engineer"],diagnosis_only:"plain task",repair_request:{capability:"debug",task:"string",paths:"repository-relative edit scope"},apply:"existing_approval_required"},
    independent_review:{responsibility:"review",role:"local_reviewer"}
  },combined_route:"existing planner and work graph; necessary dependencies only",direct_review_request:{plain_text:true,structured:{task:"string",paths:"optional repository-relative paths",candidate_id:"optional existing candidate ID",candidate_hash:"required with candidate_id",review_mode:"optional TEST_REQUIRED (default) or SOURCE_ONLY"},candidate_effect:"isolated verification only"},external_teacher:false,continuation:"existing_run_authority",patch_apply:"existing_approval_required"};}
  async function lookup(input){
    const task=normalize(input);bind(task);const found=await workflow.findChatAnalysis(task.origin);
    return found?receipt(task,found):outcomes.get(task.key)??authority.personalDevelopmentOutcome(task.id)??{schema:"debugai.personal-development/v1",request_id:task.id,state:pending.has(task.key)?"PLANNING":"NO_ACCEPTED_RUN",run_id:null,complete:false};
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
    const operation=async()=>{
      try{
        const found=await workflow.findChatAnalysis(task.origin);
        if(found){remember(task.key,receipt(task,found));return;}
        const expectedRepositorySnapshotId=authority.assertPersonalDevelopmentRevision(binding);
        if(task.patchPlan){
          const accepted=await workflow.startAnalysis({repo:task.repo,rawRequest:task.rawRequest,executionProfile:"PERSONAL_DEVELOPMENT"},{chatOrigin:task.origin,commandMode:"QWEN_ONLY",commandPlan:{case_id:"chat_dev_"+hash(task.origin).slice(0,16),planning_deadline_at:null,candidate:task.patchPlan,graph_execution:"DEVELOPMENT_V1"},expectedRepositorySnapshotId});
          remember(task.key,{schema:"debugai.personal-development/v1",request_id:task.id,state:accepted.state,run_id:accepted.run_id,execution_profile:"PERSONAL_DEVELOPMENT",complete:false});
          return;
        }
        if(task.role==="diagnoser"){
          // The existing diagnosis lane owns real reproduction, source
          // investigation and independent R7 review. No patch role or apply.
          const candidate=task.debugPlan??{disposition:"PLAN",expected_decision:"Reproduce the reported failure and identify the supported cause",action_plan:["Run existing configured reproduction checks","Inspect source facts","Evaluate causal hypotheses and counter-evidence","Independently review the diagnosis"],model_selection:{roles:["code_scout","diagnoser","local_reviewer"],policy:"Explicit caller-selected diagnosis with existing dependencies; no planner inference"},tool_selection:"Existing Sandbox, source tools and diagnosis evidence tools",correction:"Explain a supported correction direction without generating or applying a patch",verification:"Actual reproduction evidence, falsification and independent review",completion_criteria:"Evidence-backed diagnosis or explicit insufficiency; original source unchanged",evidence_refs:[],unknowns:[]};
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
        const result=await develop({aiCore,workflow,instruction:task.rawRequest,targetRepo:task.repo,chatOrigin:task.origin,commandMode:"QWEN_ONLY",deadlineAt:Date.now()+600000,collectHostEvidence:false,expectedRepositorySnapshotId});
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
  // Only unadmitted requests without an outcome are replanned; no new worker
  // or duplicate accepted run is created.
  async function recoverPending(){
    for(const input of authority.personalDevelopmentRequests()){
      const task=normalize(input);
      if(await workflow.findChatAnalysis(task.origin)||authority.personalDevelopmentOutcome(task.id))continue;
      while(pending.size>=16)await Promise.race([...pending.values()].map(p=>p.catch(()=>{})));
      await start(input);
    }
  }
  return {capabilities,start,lookup,recoverPending};
}
module.exports={createPersonalDevelopmentApi};
