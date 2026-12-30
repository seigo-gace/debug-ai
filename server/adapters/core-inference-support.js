"use strict";
// Thin caller contract. No local difficulty estimator, inference loop,
// tokenizer, model budget calculator, execution authority or provider calls.
const {isPersonalModel,PERSONAL_MODEL_IDS}=require("../roles.js");
const SCHEMA="gace.ai-core.inference-support/v1";
const {createHash}=require("node:crypto");
const COVE_SCHEMA="gace.ai-core.independent-cove/v1",COVE_RECEIPT_SCHEMA="ai-core.mimo-reasoning-support-cove-observation/v1",COVE_HEADER="X-AI-Core-Inference-Cove";
const REFLECTION_SCHEMA="gace.ai-core.reflection/v1",REFLECTION_RECEIPT_SCHEMA="gace.ai-core.reflection-observation/v1",REFLECTION_HEADER="X-AI-Core-Inference-Reflection";
const HEADER="X-AI-Core-Inference-Support",AUDIT_HEADER="X-AI-Core-Inference-Audit",AUDIT_SCHEMA="ai-core.mimo-reasoning-support-audit/v1";
const fail=code=>{throw Object.assign(Error(code),{code});};
const object=v=>Boolean(v&&typeof v==="object"&&!Array.isArray(v));
const positive=n=>Number.isSafeInteger(n)&&n>0;
const nonnegative=n=>Number.isSafeInteger(n)&&n>=0;
const purpose=v=>typeof v==="string"&&/^[a-z][a-z0-9_-]{0,31}$/.test(v);
// A Personal Development owner can use its private CLI/MCP/API without
// starting the optional chat listener.  Configure only explicit existing
// gates; never synthesize a route or relax normalizeSupportConfig.
function ownerCommandGateConfig(raw,{personalDevelopment=false,chatEnabled=false}={}){
  return personalDevelopment===true||chatEnabled===true?JSON.parse(raw||"{}"):null;
}
function normalizeSupportConfig(config,{personalDevelopment=false,dasdNativeAdvisory=false,gates={}}={}){
  if(!object(config))fail("AI_CORE_INFERENCE_SUPPORT_CONFIG_INVALID");
  const out={};
  for(const name of Object.keys(config).sort()){
    const entry=config[name];
    if(!personalDevelopment||!isPersonalModel(name)||!Object.hasOwn(gates,name)||!object(entry)||!(Object.keys(entry).sort().join(",")==="answer_reserve_tokens"||name==="dasd4b"&&Object.keys(entry).sort().join(",")==="answer_reserve_tokens,native_ceiling"&&entry.native_ceiling===true)||
      !positive(entry.answer_reserve_tokens)||entry.answer_reserve_tokens>=gates[name].max_output_tokens||
      (name==="dasd4b"&&(!dasdNativeAdvisory||entry.answer_reserve_tokens!==768)))fail("AI_CORE_INFERENCE_SUPPORT_CONFIG_INVALID");
    out[name]=Object.freeze({answer_reserve_tokens:entry.answer_reserve_tokens,...(Object.hasOwn(entry,"native_ceiling")&&entry.native_ceiling===true?{native_ceiling:true}:{})});
  }
  return Object.freeze(out);
}
function supportFor(config,model,taskPurpose,{thinkingOverride,reasoningBudgetTokens}={}){
  if(!Object.hasOwn(config,model))return undefined;
  if(!purpose(taskPurpose))fail("AI_CORE_INFERENCE_SUPPORT_CONFIG_INVALID");
  // Auto is a request to Core's admitted difficulty policy, not a calculation
  // in Lord. Explicit values (including deliberate non-thinking) stay explicit.
  return Object.freeze({schema:SCHEMA,purpose:taskPurpose,budget_mode:model==="dasd4b"&&taskPurpose==="advisory"&&config[model].native_ceiling===true&&thinkingOverride===undefined&&reasoningBudgetTokens===undefined?"native_ceiling":model==="mimo9b"&&thinkingOverride!==false&&reasoningBudgetTokens===undefined?"auto":"explicit",answer_reserve_tokens:config[model].answer_reserve_tokens});
}
function validateSupportRequest(v,model,maxTokens){
  if(!object(v)||Object.keys(v).sort().join(",")!=="answer_reserve_tokens,budget_mode,purpose,schema"||v.schema!==SCHEMA||!isPersonalModel(model)||!purpose(v.purpose)||
    !["auto","explicit","native_ceiling"].includes(v.budget_mode)||(v.budget_mode==="auto"&&model!=="mimo9b")||(v.budget_mode==="native_ceiling"&&(model!=="dasd4b"||v.purpose!=="advisory"||v.answer_reserve_tokens!==768||maxTokens<=768))||!positive(v.answer_reserve_tokens)||(v.answer_reserve_tokens>maxTokens||(v.budget_mode==="auto"&&v.answer_reserve_tokens===maxTokens)))
    fail("AI_CORE_INFERENCE_SUPPORT_REQUEST_INVALID");
  return v;
}
function validateSupportReceipt(v){
  if(!object(v)||v.schema!==SCHEMA||!isPersonalModel(v.gate_model)||v.model!==PERSONAL_MODEL_IDS[v.gate_model]||!purpose(v.purpose)||
    !["auto","explicit","native_ceiling"].includes(v.budget_mode)||(v.budget_mode==="auto"&&v.gate_model!=="mimo9b")||(v.budget_mode==="native_ceiling"&&(v.gate_model!=="dasd4b"||v.purpose!=="advisory"||v.answer_reserve_tokens!==768||v.requested_answer_reserve_tokens!==768||v.reasoning_budget_tokens!==v.effective_max_tokens-768||v.reasoning_budget_tokens<=0||v.profile_id!=="personal/dasd4b/official-native-request/v1"||v.thinking_requested!==true||v.difficulty_tier!==null))||
    !nonnegative(v.input_tokens)||!positive(v.context_tokens)||!positive(v.requested_max_tokens)||v.effective_max_tokens!==v.requested_max_tokens||
    v.input_tokens+v.effective_max_tokens+32>v.context_tokens||!positive(v.requested_answer_reserve_tokens)||!positive(v.answer_reserve_tokens)||v.answer_reserve_tokens<v.requested_answer_reserve_tokens||v.answer_reserve_tokens>v.effective_max_tokens||
    !(v.reasoning_budget_tokens===null||nonnegative(v.reasoning_budget_tokens))||
    (v.reasoning_budget_tokens!==null&&v.reasoning_budget_tokens+v.answer_reserve_tokens>v.effective_max_tokens)||
    v.reasoning_budget_status!==(v.reasoning_budget_tokens===null?"NOT_REQUESTED":"UNCONFIRMED")||
    !(v.difficulty_tier===null||(typeof v.difficulty_tier==="string"&&/^[a-zA-Z0-9_-]{1,64}$/.test(v.difficulty_tier)))||
    !(v.cache_prompt_requested===null||typeof v.cache_prompt_requested==="boolean")||v.weight_identity_status!=="NOT_VERIFIED"||v.settings_application_status!=="UNCONFIRMED"||typeof v.profile_id!=="string"||!new RegExp("^personal/"+v.gate_model+"/(?:official-native-request|explicit-request|research-request|review-request)/v1$").test(v.profile_id)||!(v.thinking_requested===null||typeof v.thinking_requested==="boolean"))return null;
  const rules={temperature:[0,2],top_p:[0,1],min_p:[0,1],top_k:[0,2147483647,true],seed:[-1,4294967295,true],presence_penalty:[-2,2],frequency_penalty:[-2,2],repeat_penalty:[0,10]};
  if(!object(v.sampling_requested)||Object.keys(v.sampling_requested).sort().join(",")!==Object.keys(rules).sort().join(","))return null;
  const sampling={};for(const [k,[lo,hi,integer]] of Object.entries(rules)){const n=v.sampling_requested[k];if(n!==null&&(typeof n!=="number"||!Number.isFinite(n)||n<lo||n>hi||integer&&!Number.isSafeInteger(n)||(k==="repeat_penalty"&&n===0)))return null;sampling[k]=n;}
  if(v.budget_mode==="native_ceiling"&&(sampling.temperature!==1||sampling.top_p!==1))return null;
  if(v.margin_tokens!==undefined&&(!nonnegative(v.margin_tokens)||v.margin_tokens!==32||v.full_request_fits!==true||v.input_reduction_required_tokens!==0))return null;
  if(v.analysis_status!==undefined){
    if(v.semantic_verified!==false)return null;
    if(v.analysis_status==="ANALYZED"){if(!nonnegative(v.constraint_count)||!nonnegative(v.condition_relation_count)||typeof v.self_check_required_if_no_thinking!=="boolean")return null;}
    else if(v.analysis_status==="NOT_EVALUATED_INPUT_LIMIT"){if(v.constraint_count!==null||v.condition_relation_count!==null||v.self_check_required_if_no_thinking!==null||v.budget_selection_reason!=="conservative_full_caller_ceiling_input_limit"||v.difficulty_tier!==null||v.reasoning_budget_tokens!==v.effective_max_tokens-v.answer_reserve_tokens)return null;}
    else return null;
  }
  if(v.budget_selection_reason!==undefined&&v.budget_selection_reason!=="conservative_full_caller_ceiling_input_limit")return null;
  const sources=v.settings_source;
  const sourceKeys=[...Object.keys(rules),"enable_thinking"].sort();
  if(!object(sources)||Object.keys(sources).sort().join(",")!==sourceKeys.join(",")||Object.values(sources).some(source=>!["CALLER","OWNER_DEFAULT","AUTO_PLAN","UNSPECIFIED"].includes(source)))return null;
  for(const key of sourceKeys){const selected=key==="enable_thinking"?v.thinking_requested:sampling[key];if((sources[key]==="UNSPECIFIED")!==(selected===null)||sources[key]==="AUTO_PLAN"&&(key!=="enable_thinking"||v.budget_mode!=="auto"||selected!==true))return null;}
  if(v.reallocation_reason!==undefined&&(!/^[a-z][a-z0-9_]{1,95}$/.test(v.reallocation_reason)||typeof v.preserve_for_review!=="boolean"||!nonnegative(v.verified_parts)||!nonnegative(v.total_parts)||v.verified_parts>v.total_parts))return null;
  const fields=["schema","gate_model","model","purpose","budget_mode","input_tokens","context_tokens","requested_max_tokens","effective_max_tokens","answer_reserve_tokens","requested_answer_reserve_tokens","reasoning_budget_tokens","reasoning_budget_status","difficulty_tier","cache_prompt_requested","weight_identity_status"];
  // Return only contract fields, do not retain arbitrary new provider metadata.
  return Object.freeze({...Object.fromEntries(fields.map(key=>[key,v[key]])),profile_id:v.profile_id,sampling_requested:Object.freeze(sampling),thinking_requested:v.thinking_requested,settings_application_status:v.settings_application_status,settings_source:Object.freeze(Object.fromEntries(sourceKeys.map(k=>[k,sources[k]]))),...(v.budget_selection_reason===undefined?{}:{budget_selection_reason:v.budget_selection_reason}),
    ...(v.margin_tokens===undefined?{}:{margin_tokens:v.margin_tokens,full_request_fits:true,input_reduction_required_tokens:0}),
    ...(v.analysis_status===undefined?{}:{analysis_status:v.analysis_status,constraint_count:v.constraint_count,condition_relation_count:v.condition_relation_count,self_check_required_if_no_thinking:v.self_check_required_if_no_thinking,semantic_verified:false}),...(v.reallocation_reason===undefined?{}:{reallocation_reason:v.reallocation_reason,preserve_for_review:v.preserve_for_review,verified_parts:v.verified_parts,total_parts:v.total_parts})});
}
function settingsBind(receipt,body,req){
  for(const [key,value] of Object.entries(receipt.sampling_requested)){
    const source=receipt.settings_source[key];
    if(Object.hasOwn(body,key)){if(source!=="CALLER"||value!==body[key])return false;}
    else if(!["OWNER_DEFAULT","UNSPECIFIED"].includes(source))return false;
  }
  const explicit=body.chat_template_kwargs?.enable_thinking,source=receipt.settings_source.enable_thinking;
  if(explicit!==undefined)return receipt.thinking_requested===explicit&&(source==="CALLER"||req.budget_mode==="auto"&&explicit===true&&source==="AUTO_PLAN");
  if(req.budget_mode==="auto")return receipt.thinking_requested===true&&source==="AUTO_PLAN";
  return ["OWNER_DEFAULT","UNSPECIFIED"].includes(source);
}
function readSupportReceipt(response,model,body,localBudget){
  const raw=response.headers?.get?.(HEADER);
  let receipt;try{if(typeof raw!=="string"||Buffer.byteLength(raw)>4096)throw Error();receipt=validateSupportReceipt(JSON.parse(raw));}catch{fail("AI_CORE_INFERENCE_SUPPORT_RECEIPT_INVALID");}
  const req=body.ai_core_inference;
  if(!receipt||receipt.gate_model!==model||receipt.model!==body.model||receipt.purpose!==req.purpose||receipt.budget_mode!==req.budget_mode||
    receipt.requested_max_tokens!==body.max_tokens||receipt.requested_answer_reserve_tokens!==req.answer_reserve_tokens||receipt.answer_reserve_tokens<req.answer_reserve_tokens||
    (req.budget_mode==="explicit"&&(receipt.answer_reserve_tokens!==req.answer_reserve_tokens||receipt.reasoning_budget_tokens!==(body.reasoning_budget_tokens??body.thinking_budget_tokens??null)))||
    (req.budget_mode==="native_ceiling"&&(Object.hasOwn(body,"reasoning_budget_tokens")||Object.hasOwn(body,"thinking_budget_tokens")))||
    receipt.cache_prompt_requested!==(body.cache_prompt??(req.budget_mode==="auto"?true:null))||!settingsBind(receipt,body,req)||!localBudget||localBudget.context_tokens!==receipt.context_tokens||localBudget.effective_max_tokens!==receipt.effective_max_tokens)fail("AI_CORE_INFERENCE_SUPPORT_RECEIPT_INVALID");
  return receipt;
}
// Optional typed evidence for a known full-reserve refusal. The original
// numeric error body remains the compatibility contract. The hash is Gate
// reported for the prepared provider request, not a local reconstruction,
// and is never a dispatch/retry permit.
const CONTEXT_REFUSAL_SCHEMA="gace.ai-core.context-refusal/v1",CONTEXT_REFUSAL_HEADER="X-AI-Core-Context-Refusal";
const CONTEXT_REFUSAL_KEYS=["schema","gate_model","model","purpose","budget_mode","prepared_request_sha256","input_count_method","requested_max_tokens","effective_max_tokens","requested_answer_reserve_tokens","answer_reserve_tokens","reasoning_budget_tokens","reasoning_budget_status","generation_dispatch_status","generation_authorized","semantic_verified"];
function validateContextRefusal(v,budget,code,status){
  if(status!==422||code!=="LOCAL_CHAT_CONTEXT_INSUFFICIENT"||!object(v)||Object.keys(v).sort().join(",")!==[...CONTEXT_REFUSAL_KEYS].sort().join(",")||
    v.schema!==CONTEXT_REFUSAL_SCHEMA||!isPersonalModel(v.gate_model)||v.model!==PERSONAL_MODEL_IDS[v.gate_model]||!purpose(v.purpose)||
    !["auto","explicit","native_ceiling"].includes(v.budget_mode)||(v.budget_mode==="auto"&&v.gate_model!=="mimo9b")||
    !["NATIVE_CHAT_INPUT_TOKENS","APPLY_TEMPLATE_TOKENIZE"].includes(v.input_count_method)||typeof v.prepared_request_sha256!=="string"||!/^[a-f0-9]{64}$/.test(v.prepared_request_sha256)||
    !positive(v.requested_max_tokens)||!nonnegative(v.effective_max_tokens)||v.effective_max_tokens>=v.requested_max_tokens||
    !positive(v.requested_answer_reserve_tokens)||!positive(v.answer_reserve_tokens)||v.answer_reserve_tokens<v.requested_answer_reserve_tokens||v.answer_reserve_tokens>v.requested_max_tokens||
    !(v.reasoning_budget_tokens===null||nonnegative(v.reasoning_budget_tokens))||
    (v.reasoning_budget_tokens!==null&&v.reasoning_budget_tokens>v.requested_max_tokens-v.answer_reserve_tokens)||
    v.reasoning_budget_status!==(v.reasoning_budget_tokens===null?"NOT_REQUESTED":"UNCONFIRMED")||
    (v.budget_mode==="explicit"&&v.answer_reserve_tokens!==v.requested_answer_reserve_tokens)||
    (v.budget_mode==="auto"&&!positive(v.reasoning_budget_tokens))||
    (v.budget_mode==="native_ceiling"&&(v.gate_model!=="dasd4b"||v.purpose!=="advisory"||v.requested_answer_reserve_tokens!==768||v.answer_reserve_tokens!==768||v.reasoning_budget_tokens!==v.requested_max_tokens-768||!positive(v.reasoning_budget_tokens)))||
    v.generation_dispatch_status!=="NOT_EXECUTED"||v.generation_authorized!==false||v.semantic_verified!==false)return null;
  const measured=require("./chat-model-gate.js").validateReportedTokenBudget(budget,code);
  if(!measured||v.requested_max_tokens!==measured.requested_max_tokens||v.effective_max_tokens!==measured.effective_max_tokens)return null;
  return Object.freeze(Object.fromEntries(CONTEXT_REFUSAL_KEYS.map(k=>[k,v[k]])));
}
function readContextRefusal(response,model,body,budget,code){
  const req=body?.ai_core_inference,raw=response?.headers?.get?.(CONTEXT_REFUSAL_HEADER);
  if(!req||typeof raw!=="string"||Buffer.byteLength(raw,"utf8")>1024||raw.includes("\\")||(raw.match(/"[^"]+"\s*:/g)||[]).length!==CONTEXT_REFUSAL_KEYS.length)return null;
  let receipt;try{receipt=validateContextRefusal(JSON.parse(raw),budget,code,response.status);}catch{return null;}
  if(!receipt||receipt.gate_model!==model||receipt.model!==body.model||receipt.purpose!==req.purpose||receipt.budget_mode!==req.budget_mode||
     receipt.requested_max_tokens!==body.max_tokens||receipt.requested_answer_reserve_tokens!==req.answer_reserve_tokens||
     (req.budget_mode==="explicit"&&receipt.reasoning_budget_tokens!==(body.reasoning_budget_tokens??body.thinking_budget_tokens??null)))return null;
  return receipt;
}
function validateAuditReceipt(v){
  const statuses=["NOT_EVALUATED","NOT_EVALUATED_STREAM","NOT_EVALUATED_HELPER_ERROR","NOT_EVALUATED_OUTPUT_INCOMPLETE","CANDIDATE_ISSUES","NO_CANDIDATE_ISSUES_NOT_VERIFIED"];
  if(!object(v)||v.schema!==AUDIT_SCHEMA||!statuses.includes(v.audit_status)||v.semantic_verified!==false||v.independent_review_performed!==false||v.model_self_correction_verified!==false||v.formal_acceptance_claimed!==false||v.cove_dispatch_status!=="NOT_EXECUTED")return null;
  const out={schema:AUDIT_SCHEMA,audit_status:v.audit_status,semantic_verified:false,independent_review_performed:false,model_self_correction_verified:false,formal_acceptance_claimed:false,cove_dispatch_status:"NOT_EXECUTED"};
  if(v.analysis_status!==undefined&&["ANALYZED","NOT_EVALUATED_EMPTY_INPUT","NOT_EVALUATED_INPUT_LIMIT","NOT_EVALUATED_ANSWER_LIMIT"].includes(v.analysis_status))out.analysis_status=v.analysis_status;
  for(const k of ["constraint_count","issue_count","verified_parts_eligible_for_budget_reduction"])if(v[k]!==undefined){if(v[k]!==null&&!nonnegative(v[k]))return null;out[k]=v[k];}
  if(v.issue_codes!==undefined){if(!Array.isArray(v.issue_codes)||v.issue_codes.length>100||v.issue_codes.some(k=>typeof k!=="string"||! /^[a-z][a-z0-9_]{0,63}$/.test(k)))return null;out.issue_codes=[...v.issue_codes];}
  if(v.constraint_status_counts!==undefined){const c=v.constraint_status_counts;if(c!==null&&(!object(c)||Object.keys(c).sort().join(",")!=="CONTRADICTION,UNKNOWN,UNVERIFIED,VERIFIED"||Object.values(c).some(x=>!nonnegative(x))))return null;out.constraint_status_counts=c;}
  if(v.self_check_recommended!==undefined){if(v.self_check_recommended!==null&&typeof v.self_check_recommended!=="boolean")return null;out.self_check_recommended=v.self_check_recommended;}
  if(v.thinking_observation_status!==undefined){if(!["OBSERVED","ZERO_REPORTED","UNKNOWN"].includes(v.thinking_observation_status))return null;out.thinking_observation_status=v.thinking_observation_status;}
  return Object.freeze(out);
}
function readAuditReceipt(response,body,model){
  if(model!=="mimo9b")return null;
  const raw=response?.headers?.get?.(AUDIT_HEADER);
  // The audit header is optional for existing ordinary inference. If present,
  // it is strictly validated; absence preserves the established contract.
  if(raw===null||raw===undefined)return null;
  let receipt;try{if(typeof raw!=="string"||Buffer.byteLength(raw)>4096)throw Error();receipt=validateAuditReceipt(JSON.parse(raw));}catch{fail("AI_CORE_INFERENCE_AUDIT_RECEIPT_INVALID");}
  if(!receipt||(body?.stream===true)!==(receipt.audit_status==="NOT_EVALUATED_STREAM"))fail("AI_CORE_INFERENCE_AUDIT_RECEIPT_INVALID");
  return receipt;
}
function coveEnvelope(question,draft){
  // The existing authorized caller supplies the original verbatim question
  // and visible draft. No hidden context, tools or automatic retries.
  if(typeof question!=="string"||typeof draft!=="string"||!question.trim()||!draft.trim()||question.includes("\0")||draft.includes("\0")||Array.from(question).length>32768||Array.from(draft).length>32768)fail("AI_CORE_INFERENCE_COVE_INPUT_INVALID");
  const hash=text=>createHash("sha256").update(text,"utf8").digest("hex");
  return Object.freeze({schema:COVE_SCHEMA,question_sha256:hash(question),draft_sha256:hash(draft),draft});
}
function validateCoveReceipt(v){
  const digest=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
  if(!object(v)||v.schema!==COVE_RECEIPT_SCHEMA||v.phase_schema!==COVE_SCHEMA||v.physical_context_isolation_status!=="UNCONFIRMED"||v.cache_prompt_requested!==false||!digest(v.question_sha256)||!digest(v.draft_sha256)||
    v.gate_single_dispatch_observed!==true||v.independent_dispatch_verified!==true||v.semantic_verified!==false||v.formal_acceptance_claimed!==false||v.model_self_correction_verified!==false||
    !["ANALYZED","NOT_EVALUATED_EMPTY_INPUT","NOT_EVALUATED_INPUT_LIMIT","NOT_EVALUATED_ANSWER_LIMIT","NOT_EVALUATED_OUTPUT_MISSING","NOT_EVALUATED_HELPER_ERROR"].includes(v.analysis_status)||
    !["DISAGREEMENT_SIGNAL","NO_DISAGREEMENT_SIGNAL_NOT_VERIFIED","NOT_EVALUATED","NOT_EVALUATED_MALFORMED","NOT_EVALUATED_HELPER_ERROR"].includes(v.comparison_status)||
    ![null,"PASS","FAIL","UNKNOWN"].includes(v.model_reported_status))return null;
  return Object.freeze(Object.fromEntries(["schema","phase_schema","physical_context_isolation_status","cache_prompt_requested","question_sha256","draft_sha256","gate_single_dispatch_observed","independent_dispatch_verified","semantic_verified","formal_acceptance_claimed","model_self_correction_verified","analysis_status","comparison_status","model_reported_status"].map(k=>[k,v[k]])));
}
function readCoveReceipt(response,body){
  let receipt;try{const raw=response.headers?.get?.(COVE_HEADER);if(typeof raw!=="string"||Buffer.byteLength(raw)>4096)throw Error();receipt=validateCoveReceipt(JSON.parse(raw));}catch{fail("AI_CORE_INFERENCE_COVE_RECEIPT_INVALID");}
  if(!receipt||receipt.question_sha256!==body.ai_core_cove.question_sha256||receipt.draft_sha256!==body.ai_core_cove.draft_sha256)fail("AI_CORE_INFERENCE_COVE_RECEIPT_INVALID");
  return receipt;
}
function reflectionEnvelope(question,draft,phase,critique){
  if(!["self_check","revision"].includes(phase)||(phase==="self_check"&&critique!==undefined))fail("AI_CORE_INFERENCE_REFLECTION_INPUT_INVALID");
  const base=coveEnvelope(question,draft);
  if(critique!==undefined&&(typeof critique!=="string"||!critique.trim()||critique.includes("\0")||Array.from(critique).length>32768))fail("AI_CORE_INFERENCE_REFLECTION_INPUT_INVALID");
  return Object.freeze({...base,schema:REFLECTION_SCHEMA,phase,...(critique===undefined?{}:{critique,critique_sha256:createHash("sha256").update(critique,"utf8").digest("hex")})});
}
function validateReflectionReceipt(v){
  const digest=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
  if(!object(v)||v.schema!==REFLECTION_RECEIPT_SCHEMA||v.phase_schema!==REFLECTION_SCHEMA||!["self_check","revision"].includes(v.phase)||
    !digest(v.question_sha256)||!digest(v.draft_sha256)||!(v.critique_sha256===null||digest(v.critique_sha256))||(v.phase==="self_check"&&v.critique_sha256!==null)||
    !nonnegative(v.deterministic_issue_count)||!nonnegative(v.critique_issue_count)||(v.phase==="revision"&&v.deterministic_issue_count+v.critique_issue_count<1)||
    v.gate_single_dispatch_observed!==true||v.cache_prompt_requested!==false||v.physical_context_isolation_status!=="UNCONFIRMED"||v.semantic_verified!==false||v.formal_acceptance_claimed!==false||v.model_self_correction_verified!==false||
    !["ANALYZED","NOT_EVALUATED_OUTPUT_MISSING","NOT_EVALUATED_OUTPUT_LIMIT","NOT_EVALUATED_HELPER_ERROR"].includes(v.analysis_status)||
    ![null,"CONTRADICTION_FOUND","NO_CONTRADICTION","UNKNOWN"].includes(v.model_reported_verdict)||
    !(v.candidate_issue_count===null||nonnegative(v.candidate_issue_count)))return null;
  if(v.candidate_audit_status!==undefined&&!["CANDIDATE_ISSUES","NO_CANDIDATE_ISSUES_NOT_VERIFIED","NOT_EVALUATED"].includes(v.candidate_audit_status))return null;
  const fields=["schema","phase_schema","phase","question_sha256","draft_sha256","critique_sha256","deterministic_issue_count","critique_issue_count","gate_single_dispatch_observed","cache_prompt_requested","physical_context_isolation_status","semantic_verified","formal_acceptance_claimed","model_self_correction_verified","analysis_status","model_reported_verdict","candidate_issue_count"];
  return Object.freeze({...Object.fromEntries(fields.map(k=>[k,v[k]])),...(v.candidate_audit_status===undefined?{}:{candidate_audit_status:v.candidate_audit_status})});
}
function readReflectionReceipt(response,body){
  let receipt;try{const raw=response.headers?.get?.(REFLECTION_HEADER);if(typeof raw!=="string"||Buffer.byteLength(raw)>4096)throw Error();receipt=validateReflectionReceipt(JSON.parse(raw));}catch{fail("AI_CORE_INFERENCE_REFLECTION_RECEIPT_INVALID");}
  const expected=body.ai_core_reflection;
  if(!receipt||receipt.phase!==expected.phase||receipt.question_sha256!==expected.question_sha256||receipt.draft_sha256!==expected.draft_sha256||receipt.critique_sha256!==(expected.critique_sha256??null))fail("AI_CORE_INFERENCE_REFLECTION_RECEIPT_INVALID");
  return receipt;
}
function usageAlignment(receipt,usage){
  if(!validateSupportReceipt(receipt))return null;
  const reported=require("./provider-telemetry.js").providerUsageTelemetry(usage).prompt_tokens;
  return Object.freeze({schema:"gace.ai-core.usage-alignment/v1",preflight_input_tokens:receipt.input_tokens,provider_prompt_tokens:reported,
    status:reported===null?"UNKNOWN":reported===receipt.input_tokens?"MATCH":"MISMATCH",physical_application_verified:false});
}
function validateUsageAlignment(v){
  if(!object(v)||v.schema!=="gace.ai-core.usage-alignment/v1"||!nonnegative(v.preflight_input_tokens)||!(v.provider_prompt_tokens===null||nonnegative(v.provider_prompt_tokens))||v.physical_application_verified!==false||
    v.status!==(v.provider_prompt_tokens===null?"UNKNOWN":v.provider_prompt_tokens===v.preflight_input_tokens?"MATCH":"MISMATCH"))return null;
  return Object.freeze({schema:v.schema,preflight_input_tokens:v.preflight_input_tokens,provider_prompt_tokens:v.provider_prompt_tokens,status:v.status,physical_application_verified:false});
}
module.exports={SCHEMA,HEADER,ownerCommandGateConfig,normalizeSupportConfig,supportFor,validateSupportRequest,validateSupportReceipt,readSupportReceipt,validateContextRefusal,readContextRefusal,validateAuditReceipt,readAuditReceipt,coveEnvelope,validateCoveReceipt,readCoveReceipt,reflectionEnvelope,validateReflectionReceipt,readReflectionReceipt,usageAlignment,validateUsageAlignment};

