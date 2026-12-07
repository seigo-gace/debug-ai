"use strict";
// Thin local API transport; the existing command module and RunAuthority own
// all planning, execution and accepted-run state. No additional worker/store.
const crypto=require("node:crypto");
const {runDevelopTurn}=require("./chat/develop-lane.js");
const {PERSONAL_MODEL_IDS,PERSONAL_PLANNER,PERSONAL_DIRECT_ROLES,ROLE_EXECUTION_PROFILES}=require("./roles.js");
const {validateCandidate}=require("./command-module/index.js");
const {supportsDevelopmentGraph}=require("./command-module/work-graph.js");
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
    const origin={chat_id:input.request_id,turn_id:hash(role?[repo,request,role]:[repo,request]).slice(0,36)};
    return {repo,request,rawRequest:input.request,role,patchPlan,origin,id:input.request_id,key:hash(origin)};
  }
  function bind(task,claim=false){return authority.bindPersonalDevelopmentRequest({requestId:task.id,repo:task.repo,rawRequest:task.rawRequest,role:task.role,claim});}
  function receipt(task,found){
    // A completed read-only stage is not necessarily an accepted mission.
    // Preserve the authoritative state, expose the actual terminal result to
    // clients and do not treat a stopped investigation as an active run.
    const complete=found.state==="COMPLETE"&&found.chat_execution?.patch_continuation?.mission_complete===true;
    const settled=found.durable?.job_status==="DONE"&&found.durable?.active_in_process===false;
    const research=found.read_only_research,verification=found.read_only_verification?.verification;
    let readOnlyOutcome=null;
    const graph=found.development_graph;
    if(graph?.schema==="debugai.development-graph/v1"&&graph.run_id===found.run_id&&found.durable?.active_in_process===false&&(settled||found.durable?.job_status==="BLOCKED"))return {schema:"debugai.personal-development/v1",request_id:task.id,state:graph.pending_reconciliation?"DEVELOPMENT_GRAPH_RECONCILIATION_REQUIRED":graph.state,run_id:found.run_id,run_status:found,execution_profile:"PERSONAL_DEVELOPMENT",complete:false,execution_finished:settled,followup_required:true};
    if(found.durable?.job_status==="BLOCKED"&&found.durable?.active_in_process===false&&research?.schema==="debugai.read-only-research/v1"&&research.run_id===found.run_id&&research.pending_reconciliation===true){
      return {schema:"debugai.personal-development/v1",request_id:task.id,state:"READ_ONLY_GRAPH_RECONCILIATION_REQUIRED",run_id:found.run_id,run_status:found,execution_profile:"PERSONAL_DEVELOPMENT",complete:false,execution_finished:false,followup_required:true};
    }
    if(settled&&research?.schema==="debugai.read-only-research/v1"&&research.run_id===found.run_id){
      readOnlyOutcome=research.evidence_gap===true||research.research?.research_status==="INSUFFICIENT_EVIDENCE"||research.local_review?.verdict==="INSUFFICIENT_EVIDENCE"?"READ_ONLY_INSUFFICIENT_EVIDENCE":"READ_ONLY_RESULT_UNVERIFIED";
    }else if(settled&&found.read_only_verification?.schema==="debugai.chat-read-only-verification/v1"&&found.read_only_verification.run_id===found.run_id&&verification?.schema==="debugai.verify-result/v1"){
      readOnlyOutcome=verification.verdict==="FAIL"?"READ_ONLY_VERIFICATION_FAILED":verification.verdict==="PASS"?"READ_ONLY_VERIFICATION_PASSED":"READ_ONLY_INSUFFICIENT_EVIDENCE";
    }
    return {schema:"debugai.personal-development/v1",request_id:task.id,state:readOnlyOutcome??found.state??"ACCEPTED",run_id:found.run_id,run_status:found,execution_profile:"PERSONAL_DEVELOPMENT",complete,...(readOnlyOutcome?{execution_finished:true,followup_required:!complete}:{})};
  }
  function capabilities(){return {schema:"debugai.personal-development-capabilities/v1",profile:"PERSONAL_DEVELOPMENT",planner:PERSONAL_PLANNER,models:Object.keys(PERSONAL_MODEL_IDS),roles:ROLE_EXECUTION_PROFILES.PERSONAL_DEVELOPMENT,transport:"local_api",direct_roles:[...PERSONAL_DIRECT_ROLES],external_teacher:false,continuation:"existing_run_authority",patch_apply:"existing_approval_required"};}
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
        if(PERSONAL_DIRECT_ROLES.includes(task.role)){
          // Explicit parent-selected read-only role, not a generated planner decision.
          // The same admitted analysis workflow owns execution and recovery.
          const review=task.role==="local_reviewer";
          const candidate={disposition:"PLAN",expected_decision:review?"Explicit parent-selected independent read-only verification":"Explicit parent-selected source impact investigation",action_plan:review?["Execute configured checks in the existing sandbox","Review actual results against the original request"]:["Inspect actual repository source, symbols and dependencies","Return evidence-backed change impact and remaining unknowns"],model_selection:{roles:[task.role],policy:"Explicit caller selection; no planner inference"},tool_selection:review?"Existing sandbox verification and read-only evidence tools":"Existing read-only source tools",correction:"No mutation",verification:review?"Actual configured checks and independent evidence review":"Actual source and dependency evidence on the pinned repository",completion_criteria:review?"Return evidence-backed reviewer verdict without applying changes":"Return source facts and their evidence without diagnosis or mutation",evidence_refs:[],unknowns:[]};
          const accepted=await workflow.startAnalysis({repo:task.repo,rawRequest:task.rawRequest,executionProfile:"PERSONAL_DEVELOPMENT"},{chatOrigin:task.origin,commandMode:"QWEN_ONLY",researchRoles:[task.role],commandPlan:{case_id:"chat_dev_"+hash(task.origin).slice(0,16),planning_deadline_at:null,candidate},expectedRepositorySnapshotId});
          remember(task.key,{schema:"debugai.personal-development/v1",request_id:task.id,state:accepted.state,run_id:accepted.run_id,execution_profile:"PERSONAL_DEVELOPMENT",complete:false});
          return;
        }
        const result=await develop({aiCore,workflow,instruction:task.rawRequest,targetRepo:task.repo,chatOrigin:task.origin,commandMode:"QWEN_ONLY",deadlineAt:Date.now()+600000,collectHostEvidence:false,expectedRepositorySnapshotId});
        remember(task.key,{schema:"debugai.personal-development/v1",request_id:task.id,state:result.develop?.workflow_state??(result.develop?.state==="BLOCKED"?"PLANNING_FAILED_OR_UNCERTAIN":"PLAN_ONLY"),run_id:result.develop?.run_id??null,...(result.develop?.state==="BLOCKED"?{error_code:result.develop.reason||"PERSONAL_DEVELOPMENT_PLANNING_FAILED"}:{}),plan:result.content,development:result.develop,execution_profile:"PERSONAL_DEVELOPMENT",complete:false});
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
