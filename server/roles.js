"use strict";
const ROLES=Object.freeze({
  code_scout:Object.freeze({name:"Code Scout",alias:"debugai/code-scout",authority_model:"Qwen2.5-Coder 7B",backend_model:"coder//models/qwen2.5-coder-7b-instruct-q4_k_m.gguf",thinking:null,phase:"scout",external:false}),
  causal_scout:Object.freeze({name:"Causal Scout",alias:"debugai/causal-scout",authority_model:"Qwen3 8B non-thinking",backend_model:"qwen3//models/Qwen3-8B-Q4_K_M.gguf",thinking:false,phase:"scout",external:false}),
  researcher:Object.freeze({name:"Researcher",alias:"debugai/researcher",authority_model:"Granite 4.2 8B non-thinking",backend_model:"granite//models/granite-4.2-8b-Q4_K_M.gguf",thinking:false,timeout_ms:600000,phase:"research",external:false}),
  diagnoser:Object.freeze({name:"Diagnoser",alias:"debugai/diagnoser",authority_model:"Qwen3 8B thinking",backend_model:"qwen3//models/Qwen3-8B-Q4_K_M.gguf",thinking:true,timeout_ms:600000,phase:"diagnosis",external:false}),
  patch_engineer:Object.freeze({name:"Patch Engineer",alias:"debugai/patch-engineer",authority_model:"Qwen2.5-Coder 7B",backend_model:"coder//models/qwen2.5-coder-7b-instruct-q4_k_m.gguf",thinking:null,phase:"patch",external:false}),
  local_reviewer:Object.freeze({name:"Local Reviewer",alias:"debugai/local-reviewer",authority_model:"Ministral 3 8B Reasoning",backend_model:"ministral//models/Ministral-3-8B-Reasoning-2512-Q4_K_M.gguf",thinking:null,phase:"review",external:false}),
});
// Explicit new route; the original role identities and legacy models are unchanged.
const PERSONAL_MODEL_IDS=Object.freeze({
  deepseek4b:"/models/DeepSeek-V4-Pro-Qwen3.5-4B.Q4_K_M.gguf",
  qwen38:"/models/Qwen3.8-4B-Q4_K_M.gguf",
  mimo9b:"/models/MiMo-V2.6-Distill-Qwen-9B-Q4_K_M.gguf",
  dasd4b:"/models/DASD-4B-Thinking.Q4_K_M.gguf"
});
const PERSONAL_MODEL_PORTS=Object.freeze({deepseek4b:18187,qwen38:18188,mimo9b:18189,dasd4b:18190});
const PERSONAL_PLANNER="deepseek4b";
// Explicit caller-selected roles connected to the existing workflow.
const PERSONAL_DIRECT_ROLES=Object.freeze(["local_reviewer","code_scout","patch_engineer","diagnoser","researcher","causal_scout"]);
const isPersonalModel=model=>Object.hasOwn(PERSONAL_MODEL_IDS,model);
// Graph-local admission mirrors the approved physical profile, without
// acquiring or reserving a global model slot. AI Core remains authoritative.
function personalGraphResourceAvailable(model,active){
  if(model===null)return true;
  if(!isPersonalModel(model)||!Array.isArray(active)||active.some(m=>!isPersonalModel(m)))throw Error("PERSONAL_GRAPH_RESOURCE_INVALID");
  if(active.includes(model))return false;
  return model==="mimo9b"?active.length===0:!active.includes("mimo9b")&&active.length<2;
}
const ROLE_EXECUTION_PROFILES=Object.freeze({PERSONAL_DEVELOPMENT:Object.freeze({
  code_scout:"mimo9b",causal_scout:"deepseek4b",researcher:"qwen38",
  diagnoser:"deepseek4b",patch_engineer:"mimo9b",local_reviewer:"qwen38"
}),QWEN_CODER:Object.freeze({
  code_scout:"coder",causal_scout:"qwen35",researcher:"qwen35",
  diagnoser:"qwen35",patch_engineer:"coder",local_reviewer:"qwen35"
}),CODER_DEVELOPMENT:Object.freeze({
  code_scout:"coder",causal_scout:"coder",researcher:"qwen35",
  diagnoser:"coder",patch_engineer:"coder",local_reviewer:"qwen35"
}),CODER_ROLE_QUALIFICATION:Object.freeze({
  // Explicit qualification only. Do not change the active production profile,
  // role identities, physical Gate, queue, tool or approval contracts.
  code_scout:"coder",causal_scout:"coder",researcher:"coder",
  diagnoser:"coder",patch_engineer:"coder",local_reviewer:"coder"
})});
function normalizeExecutionProfile(value=null){
  if(value===null||value===undefined)return null;
  if(typeof value!=="string"||!Object.hasOwn(ROLE_EXECUTION_PROFILES,value))throw new Error("ROLE_EXECUTION_PROFILE_INVALID");
  return value;
}
function executionModelForRole(role,profile=null){
  if(!Object.hasOwn(ROLES,role))throw new Error("ROLE_NOT_ALLOWED");
  const selected=normalizeExecutionProfile(profile);
  return selected?ROLE_EXECUTION_PROFILES[selected][role]:"legacy";
}
// The fourth (cold) model is reserved for difficult planner decisions in
// PERSONAL_DEVELOPMENT. Specialist alternatives must be explicit and resident.
const PERSONAL_SPECIALIST_MODELS=Object.freeze(["deepseek4b","qwen38","mimo9b"]);
// An explicit model choice is not an independent-review qualification.
// The current Source has no authoritative alternate reviewer admission;
// retain the existing Qwen reviewer route and prevent a candidate generator
// or causal-hypothesis producer from sharing that physical model. Future alternatives require an actual
// trusted qualification contract, not a field in model-generated plans.
function assertPersonalIndependentReviewPlan(plan){
  const selection=plan?.model_selection;
  if(!selection)return true;
  const entries=selection.role_models??[];
  if(!Array.isArray(entries))throw Error("PERSONAL_ROLE_MODEL_SELECTION_INVALID");
  const models=ROLE_EXECUTION_PROFILES.PERSONAL_DEVELOPMENT;
  const reviewer=entries.find(item=>item?.role==="local_reviewer")?.model??models.local_reviewer;
  const roles=selection.roles??[];
  const independentProducers=["patch_engineer","causal_scout","diagnoser"];
  const sharedProducer=independentProducers.some(role=>roles.includes(role)&&(entries.find(item=>item?.role===role)?.model??models[role])===reviewer);
  if(reviewer!==models.local_reviewer||sharedProducer)
    throw Object.assign(Error("PERSONAL_INDEPENDENT_REVIEW_MODEL_NOT_ADMITTED"),{code:"PERSONAL_INDEPENDENT_REVIEW_MODEL_NOT_ADMITTED"});
  return true;
}
function personalRoleModelForPlan(role,profile,plan){
  const preferred=executionModelForRole(role,profile);
  if(profile!=="PERSONAL_DEVELOPMENT")return preferred;
  assertPersonalIndependentReviewPlan(plan);
  const selection=plan?.model_selection?.role_models?.find(item=>item.role===role);
  if(!selection)return preferred;
  if(!PERSONAL_SPECIALIST_MODELS.includes(selection.model)||!plan.model_selection.roles.includes(role))throw new Error("PERSONAL_ROLE_MODEL_SELECTION_INVALID");
  return selection.model;
}
const EXTERNAL_REVIEW_POINTS=Object.freeze(["hypothesis","final"]);
function assertRoleContract(){
  const keys=Object.keys(ROLES);
  if(keys.length!==6) throw new Error("ROLE_COUNT_INVALID");
  if(new Set(Object.values(ROLES).map(x=>x.alias)).size!==6) throw new Error("ROLE_ALIAS_DUPLICATE");
  for(const role of Object.values(ROLES)){if(!role.backend_model)throw new Error("ROLE_BACKEND_MODEL_REQUIRED");}
  if(EXTERNAL_REVIEW_POINTS.join(",")!=="hypothesis,final") throw new Error("EXTERNAL_REVIEW_BOUNDARY_INVALID");
  return true;
}
module.exports={ROLES,PERSONAL_MODEL_IDS,PERSONAL_MODEL_PORTS,PERSONAL_PLANNER,PERSONAL_DIRECT_ROLES,PERSONAL_SPECIALIST_MODELS,assertPersonalIndependentReviewPlan,personalRoleModelForPlan,isPersonalModel,personalGraphResourceAvailable,ROLE_EXECUTION_PROFILES,normalizeExecutionProfile,executionModelForRole,EXTERNAL_REVIEW_POINTS,assertRoleContract};
