"use strict";

const crypto=require("node:crypto");
const {performance}=require("node:perf_hooks");

const SCHEMA="debugai.personal-prompt-cache-benchmark/v1";
const MODES=Object.freeze(["cache_on","cache_off"]);

function assertTask({adapter,role,model,system,user,maxTokens,reasoningBudgetTokens,deadlineMs}){
  if(!adapter||typeof adapter.callRoleModel!=="function")throw new Error("PROMPT_CACHE_ADAPTER_REQUIRED");
  if(typeof role!=="string"||!role.trim())throw new Error("PROMPT_CACHE_ROLE_REQUIRED");
  if(typeof model!=="string"||!model.trim())throw new Error("PROMPT_CACHE_MODEL_REQUIRED");
  if(typeof system!=="string"||!system.trim()||typeof user!=="string"||!user.trim())throw new Error("PROMPT_CACHE_INPUT_REQUIRED");
  if(!Number.isSafeInteger(maxTokens)||maxTokens<64)throw new Error("PROMPT_CACHE_MAX_TOKENS_INVALID");
  if(reasoningBudgetTokens!==undefined&&(!Number.isSafeInteger(reasoningBudgetTokens)||reasoningBudgetTokens<1))throw new Error("PROMPT_CACHE_REASONING_BUDGET_INVALID");
  if(!Number.isSafeInteger(deadlineMs)||deadlineMs<1000)throw new Error("PROMPT_CACHE_DEADLINE_INVALID");
}

function contentDigest(value){
  return typeof value==="string"?crypto.createHash("sha256").update(value).digest("hex"):null;
}

// Adapter/Gate request receipts are observations of the requested option,
// not proof that KV cache reuse occurred. Never replace missing evidence with
// a caller input, or choose one of contradictory echoes.
function cacheRequestObservation(telemetry,control,requested){
  const sources=[["TELEMETRY",telemetry.prompt_cache_requested],["CONTROL_PLANE",control.prompt_cache_requested],["NATIVE_SUPPORT_RECEIPT",telemetry.ai_core_inference_support?.cache_prompt_requested]].filter(([,v])=>v!==undefined&&v!==null);
  const sourceNames=Object.freeze(sources.map(([name])=>name));
  const status=sources.some(([,v])=>typeof v!=="boolean")?"INVALID":!sources.length?"MISSING":new Set(sources.map(([,v])=>v)).size!==1?"CONTRADICTORY":sources[0][1]===requested?"MATCH":"MISMATCH";
  return {prompt_cache_requested_input:requested,prompt_cache_requested:["MATCH","MISMATCH"].includes(status)?sources[0][1]:null,prompt_cache_request_observation_status:status,prompt_cache_request_observation_sources:sourceNames};
}
function publicTelemetry(reply,requested){
  const telemetry=reply?.telemetry??{};
  const control=reply?.control_plane??{};
  const {providerUsageTelemetry,providerTimingTelemetry}=require("../adapters/provider-telemetry.js");
  // A null canonical adapter field is absent, not a contradictory zero.
  const usage=Object.fromEntries(["prompt_tokens","completion_tokens","total_tokens"].filter(k=>telemetry[k]!==null&&telemetry[k]!==undefined).map(k=>[k,telemetry[k]]));
  const timings=Object.fromEntries(["prompt_eval_ms","decode_ms","cache_hit_tokens","cache_miss_tokens"].filter(k=>telemetry[k]!==null&&telemetry[k]!==undefined).map(k=>[k,telemetry[k]]));
  return Object.freeze({
    ...cacheRequestObservation(telemetry,control,requested),
    ...providerUsageTelemetry(usage),
    ...providerTimingTelemetry({usage,timings}),
    finish_reason:typeof reply?.finish_reason==="string"?reply.finish_reason:null,
  });
}

function qualityResult(score,mode){
  if(score===undefined||score===null)return null;
  if(!Number.isInteger(score)||score<0)throw new Error(`PROMPT_CACHE_SCORE_INVALID:${mode}`);
  return Object.freeze({score});
}

async function runPersonalPromptCachePair({
  adapter,role="code_scout",model="mimo9b",system,user,maxTokens=1024,
  reasoningBudgetTokens,deadlineMs=600000,score=null,clock=performance,order=MODES,
}={}){
  assertTask({adapter,role,model,system,user,maxTokens,reasoningBudgetTokens,deadlineMs});
  if(score!==null&&typeof score!=="function")throw new Error("PROMPT_CACHE_SCORER_INVALID");
  if(!Array.isArray(order)||order.length!==2||!(order[0]===MODES[0]&&order[1]===MODES[1]||order[0]===MODES[1]&&order[1]===MODES[0]))throw new Error("PROMPT_CACHE_ORDER_INVALID");
  const executionOrder=Object.freeze([...order]); // Explicit, immutable, no hidden repeat.
  const started=clock.now();
  const results={};
  for(const mode of executionOrder){
    const promptCache=mode==="cache_on";
    const t0=clock.now();
    const options={
      system,user,maxTokens,dataClass:"LOCAL_ONLY",promptCache,
      deadlineAt:Date.now()+deadlineMs,
      ...(reasoningBudgetTokens===undefined?{}:{reasoningBudgetTokens}),
    };
    const reply=await adapter.callRoleModel(role,model,options);
    const elapsed=Math.max(0,Math.round(clock.now()-t0));
    results[mode]=Object.freeze({
      elapsed_ms:elapsed,
      content_sha256:contentDigest(reply?.content),
      content_chars:typeof reply?.content==="string"?reply.content.length:null,
      quality:qualityResult(score?await score(reply,{mode,role,model}):null,mode),
      telemetry:publicTelemetry(reply,promptCache),
    });
  }
  const on=results.cache_on,off=results.cache_off;
  return Object.freeze({
    schema:SCHEMA,
    authority:"MEASUREMENT_ONLY",
    completed:true,
    promotion_authorized:false,
    role,model,
    execution_order:executionOrder,
    invariant_scope:"CALLER_REQUEST_ONLY",
    invariant:Object.freeze({
      same_model:true,same_role:true,same_input:true,same_sampling:true,
      same_max_tokens:true,same_reasoning_budget:true,exactly_one_axis_changed:true,
      changed_axis:"prompt_cache",
    }),
    requested:Object.freeze({max_tokens:maxTokens,reasoning_budget_tokens:reasoningBudgetTokens??null,deadline_ms:deadlineMs}),
    cases:Object.freeze({cache_on:on,cache_off:off}),
    comparison:Object.freeze({
      cache_request_observations_match:on.telemetry.prompt_cache_request_observation_status==="MATCH"&&off.telemetry.prompt_cache_request_observation_status==="MATCH",
      provider_cache_counters_status:[on,off].every(c=>c.telemetry.cache_hit_tokens!==null&&c.telemetry.cache_miss_tokens!==null)?"OBSERVED_BOTH_CASES":"INCOMPLETE_OR_INVALID",
      order_bias_status:"UNCONTROLLED_SINGLE_PAIR",
      physical_cache_application_status:"UNKNOWN",
    }),
    quality:Object.freeze({
      available:on.quality!==null&&off.quality!==null,
      cache_on:on.quality?.score??null,
      cache_off:off.quality?.score??null,
      delta:on.quality!==null&&off.quality!==null?on.quality.score-off.quality.score:null,
    }),
    elapsed_ms:Math.max(0,Math.round(clock.now()-started)),
    qualification:"MEASUREMENT_ONLY_REQUIRES_REAL_MODEL_AND_INDEPENDENT_QUALITY_REVIEW",
  });
}

module.exports={SCHEMA,MODES,assertTask,contentDigest,publicTelemetry,runPersonalPromptCachePair};
