"use strict";

const {contentHash,makeWorkflowData}=require("../../orchestrator/durable-contracts.js");
const {scrub}=require("../runtime-evidence.js");
const {normalizeExecutionProfile,executionModelForRole,ROLE_EXECUTION_PROFILES}=require("../roles.js");
const {normalizeCoderWeightBinding}=require("../command-module/teaching-weight-registry.js");
const {validateInferenceWeightIdentity}=require("../adapters/chat-model-gate.js");
const {validateCandidate,admitsDiagnosis,resolveDiagnosisRoles,selectResearchRoles,READ_ONLY_RESEARCH_ROLES}=require("../command-module/index.js");
const {supportsReadOnlyGraph,supportsDevelopmentGraph,planningCapability,supportsPlanningGraph}=require("../command-module/work-graph.js");

function safeId(value,label){const v=String(value||"");if(!/^[A-Za-z0-9_-]{1,200}$/.test(v))throw new Error(`${label}_INVALID`);return v;}
function workflowInputPath(runId,workflowDataId){return `durable/workflow-data/${safeId(runId,"RUN_ID")}/${safeId(workflowDataId,"WORKFLOW_DATA_ID")}.json`;}
function normalizeChatOrigin(value=null){
  if(value==null)return null;
  const id=/^[a-f0-9-]{36}$/;
  if(typeof value!=="object"||Array.isArray(value)||Object.keys(value).sort().join("|")!=="chat_id|turn_id"||typeof value.chat_id!=="string"||typeof value.turn_id!=="string"||!id.test(value.chat_id)||!id.test(value.turn_id))throw new Error("DURABLE_CHAT_ORIGIN_INVALID");
  return {chat_id:value.chat_id,turn_id:value.turn_id};
}
function normalizeResearchRoles(value=null,profile=null){
  if(value===null||value===undefined)return null;
  if(Array.isArray(value)&&value.length===1&&value[0]==="local_reviewer")return ["local_reviewer"];
  const allowed=profile==="PERSONAL_DEVELOPMENT"?[...READ_ONLY_RESEARCH_ROLES,"local_reviewer"]:READ_ONLY_RESEARCH_ROLES;
  if(!Array.isArray(value)||!value.length||value.length>allowed.length||new Set(value).size!==value.length||value.some(x=>!allowed.includes(x)))throw new Error("READ_ONLY_ROLE_SELECTION_INVALID");
  return allowed.filter(role=>value.includes(role));
}
function normalizeCommandPlan(value,{rawRequest,localEvidence,selected,profile,origin,routeBinding,commandMode}){
  if(value===null)return null;
  if(!profile||!origin||!routeBinding||!commandMode||!value||typeof value!=="object"||Array.isArray(value)||!["candidate|case_id|planning_deadline_at","candidate|case_id|planning_deadline_at|planning_weight_identity","candidate|case_id|coder_weight_binding|planning_deadline_at|planning_weight_identity"].includes(Object.keys(value).filter(k=>k!=="resolved_roles"&&k!=="graph_execution").sort().join("|"))||typeof value.case_id!=="string"||!/^chat_dev_[a-f0-9]{16}$/.test(value.case_id)||!(value.planning_deadline_at===null||Number.isSafeInteger(value.planning_deadline_at)&&value.planning_deadline_at>0))throw new Error("DURABLE_COMMAND_PLAN_INVALID");
  const evidence=localEvidence.filter(item=>item?.kind==="chat_host_observation").map(item=>item.value);
  if(evidence.some(item=>!item||typeof item.evidence_id!=="string"||typeof item.observation!=="string")||new Set(evidence.map(item=>item.evidence_id)).size!==evidence.length)throw new Error("DURABLE_COMMAND_EVIDENCE_INVALID");
  const candidate=validateCandidate(JSON.stringify(value.candidate),{evidence,instruction:rawRequest},{personal:profile==="PERSONAL_DEVELOPMENT"});
  if(candidate.model_selection.reasoning_phases!==undefined&&(!["READ_ONLY_V1","DEVELOPMENT_V1"].includes(value.graph_execution)||profile!=="PERSONAL_DEVELOPMENT"))throw new Error("GRAPH_REASONING_SELECTION_NOT_ADMITTED");
  const explicit=profile==="PERSONAL_DEVELOPMENT"&&planningCapability(rawRequest);
  const planning=Boolean(explicit&&value.graph_execution==="READ_ONLY_V1"&&supportsPlanningGraph(candidate));
  const research=planning?candidate.model_selection.roles:selectResearchRoles(candidate,{executionProfile:profile});
  const resolved=Object.hasOwn(value,"resolved_roles")?resolveDiagnosisRoles(candidate):null;
  if(Object.hasOwn(value,"resolved_roles")&&
     (selected||!resolved||JSON.stringify(value.resolved_roles)!==JSON.stringify(resolved)||
      JSON.stringify(resolved)===JSON.stringify(candidate.model_selection.roles)))throw new Error("DURABLE_COMMAND_ROLE_PLAN_MISMATCH");
  const general=value.graph_execution==="DEVELOPMENT_V1"&&profile==="PERSONAL_DEVELOPMENT"&&!selected&&!resolved&&supportsDevelopmentGraph(candidate);
  if(explicit&&!planning)throw new Error("DURABLE_PLANNING_GRAPH_NOT_ADMITTED");
  if(!general&&(selected?(!research||JSON.stringify(normalizeResearchRoles(research,profile))!==JSON.stringify(selected)):!(resolved||admitsDiagnosis(candidate))))throw new Error("DURABLE_COMMAND_ROLE_PLAN_MISMATCH");
  // Legacy plans retain their original bytes. New plans explicitly bind the
  // authenticated Qwen inference observation, including an unverified null.
  const bound={case_id:value.case_id,planning_deadline_at:value.planning_deadline_at,candidate,...(resolved?{resolved_roles:resolved}:{})};
  if(Object.hasOwn(value,"graph_execution")){
    if(!general&&(value.graph_execution!=="READ_ONLY_V1"||profile!=="PERSONAL_DEVELOPMENT"||!selected||!(planning||supportsReadOnlyGraph(candidate))||resolved))throw new Error("DURABLE_GRAPH_EXECUTION_NOT_ADMITTED");
    bound.graph_execution=value.graph_execution;
  }
  if(Object.hasOwn(value,"planning_weight_identity")){
    const weight=value.planning_weight_identity;
    if(weight!==null){
      try{bound.planning_weight_identity=validateInferenceWeightIdentity(weight,profile==="PERSONAL_DEVELOPMENT"?"deepseek4b":"qwen35",profile==="PERSONAL_DEVELOPMENT"?require("../roles.js").PERSONAL_MODEL_IDS.deepseek4b:weight?.model_id);}
      catch{throw new Error("DURABLE_COMMAND_WEIGHT_IDENTITY_INVALID");}
    }else bound.planning_weight_identity=null;
  }
  if(Object.hasOwn(value,"coder_weight_binding")){
    if(!(resolved||candidate.model_selection.roles).some(role=>executionModelForRole(role,profile)==="coder"))throw new Error("CODER_WEIGHT_ROLE_NOT_ADMITTED");
    bound.coder_weight_binding=normalizeCoderWeightBinding(value.coder_weight_binding);
  }
  return bound;
}
function normalizeAnalysisInput({rawRequest="",failure=null,localEvidence=[],executionProfile=null,executionRouteBinding=null,researchRoles=null,chatOrigin=null,commandMode=null,commandPlan=null}={}){
  const profile=normalizeExecutionProfile(executionProfile),origin=normalizeChatOrigin(chatOrigin),selected=normalizeResearchRoles(researchRoles,profile);
  if(selected?.includes("local_reviewer")&&commandPlan===null)throw new Error("READ_ONLY_VERIFICATION_PLAN_REQUIRED");
  if(selected&&(!profile||!origin||!executionRouteBinding||failure!==null))throw new Error("READ_ONLY_ROLE_SELECTION_NOT_ADMITTED");
  if(executionRouteBinding!==null&&(!profile||typeof executionRouteBinding!=="string"||!/^[a-f0-9]{64}$/.test(executionRouteBinding)))throw new Error("ROLE_EXECUTION_ROUTE_BINDING_INVALID");
  if(commandMode!==null&&(!origin||!["AUTO","QWEN_ONLY"].includes(commandMode)))throw new Error("DURABLE_CHAT_COMMAND_MODE_INVALID");
  const payload=scrub({raw_request:String(rawRequest||""),failure:failure??null,local_evidence:Array.isArray(localEvidence)?localEvidence:[],...(profile?{execution_profile:profile}:{}),...(executionRouteBinding?{execution_route_binding:executionRouteBinding}:{}),...(selected?{research_roles:selected}:{}),...(origin?{chat_origin:origin}:{}),...(commandMode?{command_mode:commandMode}:{}),...(commandPlan!==null?{command_plan:commandPlan}:{})});
  if(!payload||typeof payload!=="object"||Array.isArray(payload))throw new Error("DURABLE_ANALYSIS_INPUT_INVALID");
  if(typeof payload.raw_request!=="string")throw new Error("DURABLE_ANALYSIS_REQUEST_INVALID");
  if(payload.failure!==null&&(typeof payload.failure!=="object"||Array.isArray(payload.failure)))throw new Error("DURABLE_ANALYSIS_FAILURE_INVALID");
  if(!Array.isArray(payload.local_evidence))throw new Error("DURABLE_ANALYSIS_LOCAL_EVIDENCE_INVALID");
  if(commandPlan!==null)payload.command_plan=normalizeCommandPlan(payload.command_plan,{rawRequest:payload.raw_request,localEvidence:payload.local_evidence,selected,profile,origin,routeBinding:executionRouteBinding,commandMode});
  return payload;
}
function makeDurableAnalysisInput({runId,rawRequest="",failure=null,localEvidence=[],executionProfile=null,executionRouteBinding=null,researchRoles=null,chatOrigin=null,commandMode=null,commandPlan=null}={}){
  const payload=normalizeAnalysisInput({rawRequest,failure,localEvidence,executionProfile,executionRouteBinding,researchRoles,chatOrigin,commandMode,commandPlan});
  const record=makeWorkflowData({run_id:safeId(runId,"RUN_ID"),kind:"INPUT_MANIFEST",payload,refs:{purpose:"analysis-resume/v1"}});
  return{record,path:workflowInputPath(runId,record.workflow_data_id),payload};
}
function loadDurableAnalysisInput({authority,recordPath}={}){
  if(!authority||typeof authority.readDurableRecord!=="function")throw new Error("DURABLE_RUN_AUTHORITY_REQUIRED");
  if(typeof recordPath!=="string"||!recordPath)throw new Error("DURABLE_ANALYSIS_INPUT_REF_REQUIRED");
  const record=authority.readDurableRecord(recordPath,{expectedSchema:"workflow-data/v1"});
  if(record.kind!=="INPUT_MANIFEST")throw new Error("DURABLE_ANALYSIS_INPUT_KIND_INVALID");
  const payload=normalizeAnalysisInput({rawRequest:record.payload?.raw_request,failure:record.payload?.failure,localEvidence:record.payload?.local_evidence,executionProfile:record.payload?.execution_profile,executionRouteBinding:record.payload?.execution_route_binding,researchRoles:record.payload?.research_roles,chatOrigin:record.payload?.chat_origin,commandMode:record.payload?.command_mode,commandPlan:record.payload?.command_plan});
  if(contentHash(record.payload)!==record.payload_digest)throw new Error("DURABLE_ANALYSIS_INPUT_DIGEST_MISMATCH");
  return{record,payload};
}
// Keep historical QWEN_CODER binding byte-for-byte. New run profiles bind their
// exact role mapping to the same independently configured physical Gates.
function executionRouteBindingForProfile(profile,baseBinding){
  profile=normalizeExecutionProfile(profile);
  if(!profile||!baseBinding)return null;
  if(profile==="QWEN_CODER")return baseBinding;
  if(typeof baseBinding!=="string"||!/^[a-f0-9]{64}$/.test(baseBinding))throw new Error("ROLE_EXECUTION_ROUTE_BINDING_INVALID");
  return contentHash({schema:"debugai.local-role-route-profile/v1",base_binding:baseBinding,profile,roles:ROLE_EXECUTION_PROFILES[profile]});
}
function assertExecutionRouteBinding(payload,currentBinding){
  if(!payload.execution_profile)return null;
  const pinned=payload.execution_route_binding;
  if(!pinned)throw new Error("ROLE_EXECUTION_ROUTE_UNPINNED");
  if(pinned!==executionRouteBindingForProfile(payload.execution_profile,currentBinding))throw new Error("ROLE_EXECUTION_ROUTE_MISMATCH");
  return pinned;
}
module.exports={normalizeResearchRoles,executionRouteBindingForProfile,assertExecutionRouteBinding,normalizeChatOrigin,workflowInputPath,normalizeAnalysisInput,makeDurableAnalysisInput,loadDurableAnalysisInput};
