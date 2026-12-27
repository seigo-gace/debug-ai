"use strict";
// Interpretation of received provider metrics only; does not estimate tokens,
// change inference settings or claim that cache counters prove actual KV use.
const object=v=>v!==null&&typeof v==="object"&&!Array.isArray(v);
const finite=v=>typeof v==="number"&&Number.isFinite(v)&&v>=0?v:null;
const count=v=>Number.isSafeInteger(v)&&v>=0?v:null;
const COUNT_FIELDS=["prompt_tokens","completion_tokens","total_tokens"];
function hasReasoningCount(raw){
  return object(raw)&&(Object.hasOwn(raw,"thinking_tokens")||object(raw.completion_tokens_details)&&Object.hasOwn(raw.completion_tokens_details,"reasoning_tokens"));
}
function normalizeProviderUsage(raw){
  if(!object(raw))return null;
  const out={};
  for(const k of COUNT_FIELDS)if(Object.hasOwn(raw,k))out[k]=count(raw[k]);
  // An explicit total must equal both observed components. Missing total is
  // still a partial provider observation, never an inferred total.
  if(Object.hasOwn(raw,"total_tokens")&&(out.total_tokens===null||!Number.isSafeInteger(out.prompt_tokens)||!Number.isSafeInteger(out.completion_tokens)||!Number.isSafeInteger(out.prompt_tokens+out.completion_tokens)||out.total_tokens!==out.prompt_tokens+out.completion_tokens)){
    for(const k of COUNT_FIELDS)out[k]=null;
  }
  // Native completion details and the historical flat provider field are
  // two observations of the same counter. Only explicit, consistent counts
  // bounded by the normalized completion can be measured; never infer.
  if(hasReasoningCount(raw)){
    const n=alias([[raw,"thinking_tokens"],[raw.completion_tokens_details,"reasoning_tokens"]],count);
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
        // A complete, individually valid tuple with a contradictory total
        // invalidates its component observations for this terminal suffix.
        // Normalization returns nulls, so observe() alone cannot retain the
        // contradiction when a later chunk reports a coherent tuple.
        if(COUNT_FIELDS.every(key=>Object.hasOwn(raw,key)&&count(raw[key])!==null)&&
           (!Number.isSafeInteger(raw.prompt_tokens+raw.completion_tokens)||raw.total_tokens!==raw.prompt_tokens+raw.completion_tokens)){
          for(const key of COUNT_FIELDS)ambiguous.add(key);
        }
        for(const key of COUNT_FIELDS)if(Object.hasOwn(raw,key))observe(key,usage?.[key],count(raw[key])===null);
        // Observe the canonical alias across terminal chunks as one field.
        // Explicit malformed, out-of-bound or conflicting aliases must not
        // be rehabilitated by a later valid-looking report.
        if(hasReasoningCount(raw))observe("thinking_tokens",usage?.thinking_tokens,usage?.thinking_tokens===null);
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
      if(ambiguous.has("prompt_tokens")||ambiguous.has("completion_tokens")||ambiguous.has("total_tokens")){
        // Preserve the explicit all-null invalid tuple used by the bounded
        // parser; otherwise omit the conflicting total to retain any
        // independently valid components rather than poisoning them again.
        if(!(u.prompt_tokens===null&&u.completion_tokens===null&&u.total_tokens===null))delete u.total_tokens;
      }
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
// Existing SDK-native Coder receipt projection. Observed terminal provider
// numbers only; no native cache or reasoning application/quality assertion.
const boundedCount=v=>Number.isSafeInteger(v)&&v>=0&&v<=86400000?v:null;
const boundedDuration=v=>typeof v==="number"&&Number.isFinite(v)&&v>=0&&v<=86400000?v:null;
const exactKeys=(v,keys)=>object(v)&&Object.keys(v).sort().join(",")===keys.slice().sort().join(",");
const fieldsOnly=(v,keys,parse)=>object(v)&&Object.keys(v).every(k=>keys.includes(k)&&(v[k]===null||parse(v[k])!==null));
function validNativeMetricEvent(event){
  if(!object(event)||Object.keys(event).some(k=>!["usage","timings"].includes(k)))return false;
  if(Object.hasOwn(event,"usage")&&event.usage!==null){
    const u=event.usage;
    if(!object(u)||Object.keys(u).some(k=>![...COUNT_FIELDS,"thinking_tokens","prompt_tokens_details"].includes(k)))return false;
    if(!fieldsOnly(Object.fromEntries(Object.entries(u).filter(([k])=>k!=="prompt_tokens_details")),[...COUNT_FIELDS,"thinking_tokens"],boundedCount))return false;
    if(Object.hasOwn(u,"prompt_tokens_details")&&u.prompt_tokens_details!==null&&
       !fieldsOnly(u.prompt_tokens_details,["cached_tokens"],boundedCount))return false;
  }
  if(Object.hasOwn(event,"timings")&&event.timings!==null){
    const t=event.timings;
    if(!object(t)||Object.keys(t).some(k=>!["prompt_ms","predicted_ms","cache_n","prompt_n","predicted_n"].includes(k)))return false;
    if(!fieldsOnly(Object.fromEntries(Object.entries(t).filter(([k])=>k==="prompt_ms"||k==="predicted_ms")),["prompt_ms","predicted_ms"],boundedDuration)||
       !fieldsOnly(Object.fromEntries(Object.entries(t).filter(([k])=>k!=="prompt_ms"&&k!=="predicted_ms")),["cache_n","prompt_n","predicted_n"],boundedCount))return false;
  }
  return true;
}
function nativeCoderObservation(events,support){
  const collector=createTerminalProviderMetrics();
  const valid=Array.isArray(events)&&events.length<=128&&events.every(validNativeMetricEvent);
  if(valid)for(const event of events)collector.ingest(event);
  const snapshot=collector.snapshot(),u=providerUsageTelemetry(snapshot.usage),t=providerTimingTelemetry(snapshot);
  const timingCached=boundedCount(snapshot.timings?.cache_hit_tokens),usageCached=boundedCount(snapshot.usage?.prompt_tokens_details?.cached_tokens);
  const measured={prompt_tokens:boundedCount(u.prompt_tokens),completion_tokens:boundedCount(u.completion_tokens),
    reasoning_tokens:boundedCount(snapshot.usage?.thinking_tokens),backend_prefill_ms:boundedDuration(t.prompt_eval_ms),backend_decode_ms:boundedDuration(t.decode_ms),
    provider_usage_cached_tokens:usageCached,provider_timing_cached_tokens:timingCached,
    provider_prefill_processed_tokens:boundedCount(snapshot.timings?.cache_miss_tokens)};
  return nativeCoderProjection(measured,support);
}
function nativeCoderProjection(m,support){
  const {prompt_tokens:pt,completion_tokens:ct,reasoning_tokens:rt,backend_prefill_ms:pref,backend_decode_ms:dec,
    provider_usage_cached_tokens:uc,provider_timing_cached_tokens:tc,provider_prefill_processed_tokens:pn}=m;
  const requested=support.cache_prompt_requested,input=support.input_tokens;
  const alignment=pt===null?"UNKNOWN":pt===input?"MATCH":"MISMATCH";
  const match=uc!==null&&uc===tc&&pt!==null&&uc<pt;
  const conflict=alignment==="MISMATCH"||uc!==null&&tc!==null&&uc!==tc||
    pt!==null&&(uc!==null&&uc>=pt||tc!==null&&tc>=pt)||requested===false&&(uc>0||tc>0)||
    match&&pn!==null&&(pn<=0||pn+uc!==pt);
  const matched=!conflict&&match&&pn!==null&&alignment==="MATCH"&&ct!==null&&ct>0&&requested!==null;
  return {source:"SDK_PARSED_PROVIDER_OBSERVATION_ONLY",backend_prefill_ms:pref,backend_decode_ms:dec,prompt_tokens:pt,completion_tokens:ct,
    reasoning_tokens:rt!==null&&ct!==null&&rt<=ct?rt:null,cache_observation_status:conflict?"CONTRADICTORY":matched?"PREFILL_PARTITION_MATCH_REPORTED":"INCOMPLETE",
    cache:{provider_usage_cached_tokens:uc,provider_timing_cached_tokens:tc,provider_prefill_processed_tokens:pn,
      matched_cached_tokens:matched?uc:null,prompt_alignment_status:alignment},
    preflight_input_tokens:input,cache_prompt_requested:requested,physical_cache_verified:false};
}
function validateNativeCoderObservation(v,support){
  if(!exactKeys(v,["source","backend_prefill_ms","backend_decode_ms","prompt_tokens","completion_tokens","reasoning_tokens","cache_observation_status","cache","preflight_input_tokens","cache_prompt_requested","physical_cache_verified"])||
     !exactKeys(v.cache,["provider_usage_cached_tokens","provider_timing_cached_tokens","provider_prefill_processed_tokens","matched_cached_tokens","prompt_alignment_status"]))return null;
  const measured={prompt_tokens:v.prompt_tokens,completion_tokens:v.completion_tokens,reasoning_tokens:v.reasoning_tokens,backend_prefill_ms:v.backend_prefill_ms,backend_decode_ms:v.backend_decode_ms,
    provider_usage_cached_tokens:v.cache.provider_usage_cached_tokens,provider_timing_cached_tokens:v.cache.provider_timing_cached_tokens,provider_prefill_processed_tokens:v.cache.provider_prefill_processed_tokens};
  for(const [k,n] of Object.entries(measured))if(n!==null&&(k.endsWith("_ms")?boundedDuration(n):boundedCount(n))===null)return null;
  const expected=nativeCoderProjection(measured,support);
  if(Object.entries(expected).some(([k,n])=>k==="cache"?Object.entries(n).some(([key,val])=>v.cache[key]!==val):v[k]!==n))return null;
  return expected;
}
module.exports={providerTimingTelemetry,normalizeProviderUsage,providerUsageTelemetry,createTerminalProviderMetrics,nativeCoderObservation,validateNativeCoderObservation};
