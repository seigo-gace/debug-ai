"use strict";
// Interpretation of received provider metrics only; does not estimate tokens,
// change inference settings or claim that cache counters prove actual KV use.
const object=v=>v!==null&&typeof v==="object"&&!Array.isArray(v);
const finite=v=>typeof v==="number"&&Number.isFinite(v)&&v>=0?v:null;
const count=v=>Number.isSafeInteger(v)&&v>=0?v:null;
const COUNT_FIELDS=["prompt_tokens","completion_tokens","total_tokens"];
function normalizeProviderUsage(raw){
  if(!object(raw))return null;
  const out={};
  for(const k of COUNT_FIELDS)if(Object.hasOwn(raw,k))out[k]=count(raw[k]);
  // An explicit total must equal both observed components. Missing total is
  // still a partial provider observation, never an inferred total.
  if(Object.hasOwn(raw,"total_tokens")&&(out.total_tokens===null||!Number.isSafeInteger(out.prompt_tokens)||!Number.isSafeInteger(out.completion_tokens)||!Number.isSafeInteger(out.prompt_tokens+out.completion_tokens)||out.total_tokens!==out.prompt_tokens+out.completion_tokens)){
    for(const k of COUNT_FIELDS)out[k]=null;
  }
  if(Object.hasOwn(raw,"thinking_tokens")){
    const n=count(raw.thinking_tokens);
    out.thinking_tokens=n!==null&&Number.isSafeInteger(out.completion_tokens)&&n<=out.completion_tokens?n:null;
  }
  if(typeof raw.claimed_applied==="boolean")out.claimed_applied=raw.claimed_applied;
  if(Object.hasOwn(raw,"prompt_tokens_details")){
    const details=raw.prompt_tokens_details;
    if(object(details)&&Object.hasOwn(details,"cached_tokens"))out.prompt_tokens_details={cached_tokens:count(details.cached_tokens)};
    else out.prompt_tokens_details=null;
  }
  return out;
}
function providerUsageTelemetry(raw){
  const u=normalizeProviderUsage(raw);
  return Object.fromEntries(COUNT_FIELDS.map(k=>[k,u?.[k]??null]));
}
function alias(values,parse){
  const present=values.filter(([obj,key])=>object(obj)&&Object.hasOwn(obj,key)).map(([obj,key])=>parse(obj[key]));
  return present.length&&present.every(x=>x!==null&&x===present[0])?present[0]:null;
}
function providerTimingTelemetry(envelope){
  const t=envelope?.timings,u=envelope?.usage;
  const promptMs=alias([[t,"prompt_ms"],[t,"prompt_eval_ms"]],finite);
  const decodeMs=alias([[t,"predicted_ms"],[t,"decode_ms"]],finite);
  let hit=alias([[t,"cache_hit_tokens"],[t,"cached_tokens"],[t,"cache_n"],[u?.prompt_tokens_details,"cached_tokens"]],count);
  let miss=alias([[t,"cache_miss_tokens"],[t,"prompt_n"]],count);
  const normalized=normalizeProviderUsage(u),prompt=normalized?.prompt_tokens??null;
  if(object(u)&&Object.hasOwn(u,"total_tokens")&&normalized?.total_tokens===null||
     prompt!==null&&((hit!==null&&hit>prompt)||(miss!==null&&miss>prompt)||(hit!==null&&miss!==null&&hit+miss>prompt))){hit=null;miss=null;}
  return {prompt_eval_ms:promptMs,decode_ms:decodeMs,cache_hit_tokens:hit,cache_miss_tokens:miss};
}
module.exports={providerTimingTelemetry,normalizeProviderUsage,providerUsageTelemetry};
