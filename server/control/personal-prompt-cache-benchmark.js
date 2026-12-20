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

function publicTelemetry(reply,requested){
  const telemetry=reply?.telemetry??{};
  const control=reply?.control_plane??{};
  return Object.freeze({
    prompt_cache_requested:typeof control.prompt_cache_requested==="boolean"?control.prompt_cache_requested:requested,
    prompt_tokens:Number.isFinite(telemetry.prompt_tokens)?telemetry.prompt_tokens:null,
    completion_tokens:Number.isFinite(telemetry.completion_tokens)?telemetry.completion_tokens:null,
    total_tokens:Number.isFinite(telemetry.total_tokens)?telemetry.total_tokens:null,
    prompt_eval_ms:Number.isFinite(telemetry.prompt_eval_ms)?telemetry.prompt_eval_ms:null,
    decode_ms:Number.isFinite(telemetry.decode_ms)?telemetry.decode_ms:null,
    cache_hit_tokens:Number.isFinite(telemetry.cache_hit_tokens)?telemetry.cache_hit_tokens:null,
    cache_miss_tokens:Number.isFinite(telemetry.cache_miss_tokens)?telemetry.cache_miss_tokens:null,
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
  reasoningBudgetTokens,deadlineMs=600000,score=null,clock=performance,
}={}){
  assertTask({adapter,role,model,system,user,maxTokens,reasoningBudgetTokens,deadlineMs});
  if(score!==null&&typeof score!=="function")throw new Error("PROMPT_CACHE_SCORER_INVALID");
  const started=clock.now();
  const results={};
  for(const mode of MODES){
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
    invariant:Object.freeze({
      same_model:true,same_role:true,same_input:true,same_sampling:true,
      same_max_tokens:true,same_reasoning_budget:true,exactly_one_axis_changed:true,
      changed_axis:"prompt_cache",
    }),
    requested:Object.freeze({max_tokens:maxTokens,reasoning_budget_tokens:reasoningBudgetTokens??null,deadline_ms:deadlineMs}),
    cases:Object.freeze({cache_on:on,cache_off:off}),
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
