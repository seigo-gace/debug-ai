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
// Terminal-only SSE metrics: each explicit family report replaces its
// current projection, but a contradictory observed field stays unknown for
// the whole terminal suffix. Interim cumulative updates are not passed here.
function createTerminalProviderMetrics(){
  const first=new Map(),ambiguous=new Set();
  let usage=null,timings=null;
  function observe(key,value,invalid=false){
    if(invalid)ambiguous.add(key);
    if(value===null||value===undefined)return;
    if(first.has(key)&&first.get(key)!==value)ambiguous.add(key);
    else if(!first.has(key))first.set(key,value);
  }
  function ingest(payload){
    if(Object.hasOwn(payload,"usage")){
      const raw=payload.usage;usage=normalizeProviderUsage(raw);
      if(object(raw)){
        for(const key of [...COUNT_FIELDS,"thinking_tokens"])if(Object.hasOwn(raw,key))observe(key,usage?.[key],count(raw[key])===null);
        if(Object.hasOwn(raw,"claimed_applied"))observe("claimed_applied",usage?.claimed_applied,typeof raw.claimed_applied!=="boolean");
        if(Object.hasOwn(raw,"prompt_tokens_details")&&raw.prompt_tokens_details!==null){
          const details=raw.prompt_tokens_details;
          if(object(details)&&Object.hasOwn(details,"cached_tokens"))observe("cache_hit_tokens",usage?.prompt_tokens_details?.cached_tokens,count(details.cached_tokens)===null);
          else if(!object(details))ambiguous.add("cache_hit_tokens");
        }
      }
    }
    if(Object.hasOwn(payload,"timings")){
      const raw=payload.timings;timings=null;
      if(object(raw)){
        timings={};
        for(const [key,keys,parse] of [["prompt_eval_ms",["prompt_ms","prompt_eval_ms"],finite],["decode_ms",["predicted_ms","decode_ms"],finite],["cache_hit_tokens",["cache_hit_tokens","cached_tokens","cache_n"],count],["cache_miss_tokens",["cache_miss_tokens","prompt_n"],count]]){
          if(!keys.some(k=>Object.hasOwn(raw,k)))continue;
          const measured=alias(keys.map(k=>[raw,k]),parse);
          observe(key,measured,measured===null);timings[key]=measured;
        }
      }
    }
  }
  function snapshot(){
    const u=usage===null?null:{...usage},t=timings===null?null:{...timings};
    if(u){
      for(const key of ["prompt_tokens","completion_tokens","thinking_tokens","claimed_applied"])if(ambiguous.has(key))u[key]=null;
      if(ambiguous.has("completion_tokens"))u.thinking_tokens=null;
      // Without a trustworthy complete tuple there is no observed total.
      // Omit an unusable conflicting total internally so the ordinary
      // normalizer can keep independently measured non-conflicting counts.
      if(ambiguous.has("prompt_tokens")||ambiguous.has("completion_tokens")||ambiguous.has("total_tokens"))delete u.total_tokens;
      if(ambiguous.has("cache_hit_tokens")||ambiguous.has("cache_miss_tokens")||ambiguous.has("prompt_tokens"))u.prompt_tokens_details={cached_tokens:null};
    }
    if(t){
      for(const key of ["prompt_eval_ms","decode_ms"])if(ambiguous.has(key))t[key]=null;
      if(ambiguous.has("cache_hit_tokens")||ambiguous.has("cache_miss_tokens")||ambiguous.has("prompt_tokens")){t.cache_hit_tokens=null;t.cache_miss_tokens=null;}
    }
    return {usage:u,timings:t};
  }
  return {ingest,snapshot};
}
module.exports={providerTimingTelemetry,normalizeProviderUsage,providerUsageTelemetry,createTerminalProviderMetrics};
