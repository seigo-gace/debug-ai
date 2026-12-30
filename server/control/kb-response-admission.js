"use strict";
// G-ACE KB client-side admission boundary. No filesystem, cache or transport:
// call readBoundedKbJson only on an existing authorized owner's response stream.
const DEFAULTS=Object.freeze({maxResponseBytes:64*1024,maxHits:10,maxHitBytes:8*1024,maxRunBytes:256*1024,timeoutMs:15000});
const HARD=Object.freeze({maxResponseBytes:256*1024,maxHits:20,maxHitBytes:32*1024,maxRunBytes:1024*1024,timeoutMs:30000});
class KbAdmissionError extends Error{constructor(code){super(code);this.name="KbAdmissionError";this.code=code;}}
function fail(code){throw new KbAdmissionError(code);}
function limits(overrides={}){
  if(!overrides||typeof overrides!=="object"||Array.isArray(overrides)||Object.keys(overrides).some(k=>!Object.hasOwn(DEFAULTS,k)))fail("KB_LIMIT_CONFIG_INVALID");
  const cfg={...DEFAULTS,...overrides};
  for(const k of Object.keys(DEFAULTS))if(!Number.isSafeInteger(cfg[k])||cfg[k]<1||cfg[k]>HARD[k])fail("KB_LIMIT_CONFIG_INVALID");
  if(cfg.maxHitBytes>cfg.maxResponseBytes||cfg.maxResponseBytes>cfg.maxRunBytes)fail("KB_LIMIT_CONFIG_INVALID");
  return Object.freeze(cfg);
}
function assertPlainJson(value){
  const ancestors=new Set();
  function visit(v,depth){
    if(depth>64)fail("KB_RESULT_JSON_INVALID");
    if(v===null||typeof v==="string"||typeof v==="boolean")return;
    if(typeof v==="number"){if(!Number.isFinite(v))fail("KB_RESULT_JSON_INVALID");return;}
    if(!v||typeof v!=="object"||ancestors.has(v))fail("KB_RESULT_JSON_INVALID");
    ancestors.add(v);
    try{
      if(Array.isArray(v)){
        const keys=Reflect.ownKeys(v);
        if(keys.length!==v.length+1||!keys.includes("length"))fail("KB_RESULT_JSON_INVALID");
        for(let i=0;i<v.length;i++){const d=Object.getOwnPropertyDescriptor(v,String(i));if(!d||!Object.hasOwn(d,"value")||!d.enumerable)fail("KB_RESULT_JSON_INVALID");visit(d.value,depth+1);}
      }else{
        if(![Object.prototype,null].includes(Object.getPrototypeOf(v)))fail("KB_RESULT_JSON_INVALID");
        for(const k of Reflect.ownKeys(v)){const d=Object.getOwnPropertyDescriptor(v,k);if(typeof k!=="string"||k==="__proto__"||!d||!Object.hasOwn(d,"value")||!d.enumerable)fail("KB_RESULT_JSON_INVALID");visit(d.value,depth+1);}
      }
    }finally{ancestors.delete(v);}
  }
  visit(value,0);
}
function jsonBytes(value){
  assertPlainJson(value);
  let serialized;try{serialized=JSON.stringify(value);}catch{fail("KB_RESULT_JSON_INVALID");}
  if(typeof serialized!=="string")fail("KB_RESULT_JSON_INVALID");
  return Buffer.byteLength(serialized,"utf8");
}
function admitKbHits(hits,{policy=limits(),priorBytes=0}={}){
  policy=limits(policy);
  if(!Number.isSafeInteger(priorBytes)||priorBytes<0||priorBytes>policy.maxRunBytes)fail("KB_RUN_USAGE_INVALID");
  if(!Array.isArray(hits))fail("KB_SEARCH_HITS_INVALID");
  if(hits.length>policy.maxHits)fail("KB_SEARCH_HITS_LIMIT");
  for(const hit of hits){
    if(!hit||typeof hit!=="object"||Array.isArray(hit))fail("KB_SEARCH_HIT_INVALID");
    if(jsonBytes(hit)>policy.maxHitBytes)fail("KB_SEARCH_HIT_TOO_LARGE");
  }
  return admitKbValue(hits,{policy,priorBytes});
}
function admitKbValue(value,{policy=limits(),priorBytes=0}={}){
  policy=limits(policy);
  if(!Number.isSafeInteger(priorBytes)||priorBytes<0||priorBytes>policy.maxRunBytes)fail("KB_RUN_USAGE_INVALID");
  if(!value||typeof value!=="object")fail("KB_RESULT_OBJECT_REQUIRED");
  const responseBytes=jsonBytes(value);
  if(responseBytes>policy.maxResponseBytes)fail("KB_RESPONSE_TOO_LARGE");
  if(responseBytes>policy.maxRunBytes-priorBytes)fail("KB_RUN_RESPONSE_BUDGET_EXHAUSTED");
  return Object.freeze({response_bytes:responseBytes,accepted_run_bytes:priorBytes+responseBytes});
}
async function readBoundedKbJson(response,{policy=limits(),remainingBytes=policy.maxRunBytes,includeWireDigest=false}={}){
  policy=limits(policy);
  if(typeof includeWireDigest!=="boolean")fail("KB_LIMIT_CONFIG_INVALID");
  if(!Number.isSafeInteger(remainingBytes)||remainingBytes<1||remainingBytes>policy.maxRunBytes)fail("KB_RUN_RESPONSE_BUDGET_EXHAUSTED");
  const limit=Math.min(policy.maxResponseBytes,remainingBytes);
  const reader=response?.body?.getReader?.();if(!reader)fail("KB_RESPONSE_STREAM_REQUIRED");
  let closed=false,timer;const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>reject(new KbAdmissionError("KB_RESPONSE_TIMEOUT")),policy.timeoutMs);});
  const chunks=[];let total=0;
  try{
    const n=response.headers?.get?.("content-length");if(n!==null&&n!==undefined){
      if(!/^\d+$/.test(n)||!Number.isSafeInteger(Number(n)))fail("KB_RESPONSE_LENGTH_INVALID");
      if(Number(n)>limit)fail("KB_RESPONSE_TOO_LARGE");
    }
    while(true){
      const {done,value}=await Promise.race([reader.read(),deadline]);
      if(done){closed=true;break;}
      if(!(value instanceof Uint8Array))fail("KB_RESPONSE_CHUNK_INVALID");
      if(value.byteLength>limit-total)fail("KB_RESPONSE_TOO_LARGE");
      total+=value.byteLength;chunks.push(Buffer.from(value));
    }
    const wire=Buffer.concat(chunks,total);
    let parsed;try{const decoded=new TextDecoder("utf-8",{fatal:true}).decode(wire);parsed=JSON.parse(decoded);}catch{fail("KB_RESULT_JSON_INVALID");}
    if(!parsed||typeof parsed!=="object")fail("KB_RESULT_OBJECT_REQUIRED");
    assertPlainJson(parsed);
    return Object.freeze({value:parsed,wire_bytes:total,...(includeWireDigest?{wire_sha256:require("node:crypto").createHash("sha256").update(wire).digest("hex")}:{})});
  }finally{
    clearTimeout(timer);
    if(!closed){try{Promise.resolve(reader.cancel()).catch(()=>{});}catch{}}
    try{reader.releaseLock?.();}catch{}
  }
}
module.exports={KbAdmissionError,DEFAULTS,HARD,limits,admitKbHits,admitKbValue,readBoundedKbJson};
