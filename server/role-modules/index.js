"use strict";

// The six logical role modules share the existing Tool Loop, AI Core Adapter,
// Role contracts and RunAuthority. No per-role process, model or scheduler.
const {ROLES,isPersonalModel,executionModelForRole,PERSONAL_SPECIALIST_MODELS}=require("../roles.js");
const {ROLE_CONTRACTS}=require("../control/role-contracts.js");
const {ROLE_SEMANTIC_RULES}=require("../control/role-output-validator.js");
const {getRoleRuntimeBudget}=require("../control/role-runtime-budgets.js");
const {runRoleWithReadOnlyTools}=require("../control/tool-loop.js");
const {WORK_ITEM_ENVELOPE}=require("../control/invocation-compiler.js");

const {validateInferenceWeightIdentity}=require("../adapters/chat-model-gate.js");

function bindModel(aiCore,role,model="legacy",expectedWeightIdentity=null,expectedCoderBinding=undefined,personalModelOverride=null){
  const coderPinned=expectedCoderBinding!==undefined;
  if(coderPinned){
    if(model!=="coder"||expectedWeightIdentity!==null)throw new Error("ROLE_WEIGHT_BINDING_INVALID");
    expectedCoderBinding=require("../command-module/teaching-weight-registry.js").normalizeCoderWeightBinding(expectedCoderBinding);
  }
  if(expectedWeightIdentity!==null){
    if(model!=="qwen35"||!["PROMOTED_VERIFIED","NOT_VERIFIED"].includes(expectedWeightIdentity.status))throw new Error("ROLE_WEIGHT_BINDING_INVALID");
    validateInferenceWeightIdentity(expectedWeightIdentity,model,expectedWeightIdentity.model_id,expectedWeightIdentity.binding_digest);
  }
  if(model==="legacy")return aiCore;
  const personal=aiCore?.active_role_profile==="PERSONAL_DEVELOPMENT";
  if(personal&&role==="local_reviewer"&&model!==executionModelForRole(role,"PERSONAL_DEVELOPMENT"))throw new Error("ROLE_MODEL_NOT_ADMITTED");
  if(personalModelOverride!==null&&(!personal||personalModelOverride!==model||!PERSONAL_SPECIALIST_MODELS.includes(model)))throw new Error("ROLE_MODEL_NOT_ADMITTED");
  const admitted=personal?isPersonalModel(model)&&model===(personalModelOverride??executionModelForRole(role,"PERSONAL_DEVELOPMENT")):["coder","qwen35","qwen35_teaching"].includes(model);
  if(!admitted||typeof aiCore?.callRoleModel!=="function")throw new Error("ROLE_MODEL_NOT_ADMITTED");
  return Object.freeze({...aiCore,call:(id,options)=>{
    if(id!==role)throw new Error("ROLE_MODEL_BINDING_MISMATCH");
    if(coderPinned){
      const digest=expectedCoderBinding?.binding_digest??null;
      if(options?.expectedWeightBinding!=null&&options.expectedWeightBinding!==digest)throw new Error("ROLE_WEIGHT_BINDING_MISMATCH");
      return Promise.resolve(aiCore.callRoleModel(id,model,{...options,expectedWeightBinding:digest})).then(result=>{
        const identity=result?.weight_identity;
        validateInferenceWeightIdentity(identity,"coder",expectedCoderBinding?.model_id??identity?.model_id,digest);
        if(expectedCoderBinding===null?identity.status!=="NOT_VERIFIED":identity.promotion_receipt_digest!==expectedCoderBinding.promotion_receipt_digest)throw new Error("ROLE_CODER_PROMOTION_MISMATCH");
        return result;
      });
    }
    if(expectedWeightIdentity===null)return aiCore.callRoleModel(id,model,options);
    const digest=expectedWeightIdentity.binding_digest??null;
    if(options?.expectedWeightBinding!=null&&options.expectedWeightBinding!==digest)throw new Error("ROLE_WEIGHT_BINDING_MISMATCH");
    return Promise.resolve(aiCore.callRoleModel(id,model,{...options,expectedWeightBinding:digest})).then(result=>{
      const identity=validateInferenceWeightIdentity(result?.weight_identity,model,expectedWeightIdentity.model_id,digest);
      if(identity.status!==expectedWeightIdentity.status)throw new Error("ROLE_QWEN_WEIGHT_STATE_MISMATCH");
      return result;
    });
  }});
}
function roleModule(role){
  const profile=ROLES[role],contract=ROLE_CONTRACTS[role],semantic=ROLE_SEMANTIC_RULES[role];
  if(!profile||!contract||!semantic||contract.role_id!==role)throw new Error(`ROLE_MODULE_CONTRACT_MISMATCH:${role}`);
  const budget=getRoleRuntimeBudget(role);
  const execution=Object.freeze({
    // Keep the current verified Tool, Evidence, Skill, progress and budget owner.
    invokeReadOnly:options=>runRoleWithReadOnlyTools({...options,aiCore:bindModel(options.aiCore,role,options.executionModel,options.expectedWeightIdentity,options.expectedCoderBinding,options.personalModelOverride),role}),
    // Existing adapter owns the single slot. Queue time must not consume the
    // separately qualified turn allowance; their sum is bounded by the existing
    // role wall budget. No additional dispatch slot or output allowance.
    invokeDirect:({aiCore,system,user,selectedSkillIds=null,skillTask=null,signal=null,reviewEvidenceIds=undefined,reviewPositiveAllowed=undefined,reviewNegativeAllowed=undefined,reviewSourceScope=false,reviewSynthesis=false,reasoningBudgetTokens=null,promptCache=null,scoutWorkItem=false,scoutPageFinal=false,scoutRepairScope=undefined,researchSourceTarget=undefined,researchQuoteLineIndices=undefined,researchRequirementItemIds=undefined,workItemStepKind=undefined,workItemEvidenceTools=undefined,executionModel="legacy",expectedWeightIdentity=null,expectedCoderBinding=undefined,personalModelOverride=null})=>bindModel(aiCore,role,executionModel,expectedWeightIdentity,expectedCoderBinding,personalModelOverride).call(role,{
      system,user,availableTools:[],...(selectedSkillIds===null?{}:{selectedSkillIds}),...(skillTask===null?{}:{skillTask}),maxTokens:budget.max_tokens,timeoutMsOverride:budget.turn_timeout_ms,
      outputEnvelope:WORK_ITEM_ENVELOPE,...(workItemEvidenceTools===undefined?{}:{workItemEvidenceTools}),...(role==="researcher"&&researchSourceTarget!==undefined?{researchSourceTarget,...(researchQuoteLineIndices===undefined?{}:{researchQuoteLineIndices})}:{}),...(role==="researcher"&&Array.isArray(researchRequirementItemIds)&&researchRequirementItemIds.length?{researchRequirementItemIds}:{}),...(role==="researcher"&&workItemStepKind==="synthesis"?{workItemStepKind:"synthesis"}:{}),...(scoutWorkItem?{scoutWorkItem:true,...(scoutPageFinal?{scoutPageFinal:true,...(scoutRepairScope===undefined?{}:{scoutRepairScope})}:{})}:{}),...(reviewEvidenceIds===undefined?{}:{reviewEvidenceIds}),...(reviewPositiveAllowed===false?{reviewPositiveAllowed:false}:{}),...(reviewNegativeAllowed===false?{reviewNegativeAllowed:false}:{}),...(reviewSourceScope?{reviewSourceScope:true}:{}),...(reviewSynthesis?{reviewSynthesis:true}:{}),
      queueTimeoutMs:Math.max(1,budget.tool_loop_wall_ms-budget.turn_timeout_ms),
      excludeQueueFromDeadline:true,deadlineAt:Date.now()+budget.turn_timeout_ms,...(signal?{signal}:{}),...(Number.isSafeInteger(reasoningBudgetTokens)?{reasoningBudgetTokens}:{}),...(typeof promptCache==="boolean"?{promptCache}:{})
    }),
  });
  return Object.freeze({role_id:role,profile,contract,semantic,budget,execution});
}

const MODULES=Object.freeze(Object.fromEntries(Object.keys(ROLES).map(role=>[role,roleModule(role)])));
function getRoleModule(role){
  const module=Object.prototype.hasOwnProperty.call(MODULES,role)?MODULES[role]:null;
  if(!module)throw new Error(`ROLE_MODULE_NOT_FOUND:${role}`);
  return module;
}
module.exports={MODULES,getRoleModule};
