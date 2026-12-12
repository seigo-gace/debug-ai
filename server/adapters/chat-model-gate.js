"use strict";
const {performance}=require("node:perf_hooks");
const {createHash}=require("node:crypto");
function chatDispatchDigests(body,serialized){const hash=v=>createHash("sha256").update(v).digest("hex");const messages=body.messages||[];return {request_body_sha256:hash(serialized),system_prompt_sha256:hash(messages[0]?.content||""),user_prompt_sha256:hash(messages.length===2&&messages[1]?.role==="user"?messages[1].content:JSON.stringify(messages.filter(m=>m.role==="user")))};}
// Only previously verified AI Core Gate error identifiers are retained. Unknown or
// untrusted response bodies stay redacted; this is reported provenance, not RCA.
const KNOWN_CORE_GATE_ERROR_CODES=new Set([
  "UNAUTHORIZED","BAD_REQUEST","OBSERVE_ONLY_NO_INFERENCE","GLOBAL_CONCURRENCY_LIMIT",
  "MODEL_CONCURRENCY_LIMIT","MODEL_TRANSITION_BUSY","ADMISSION_QUEUE_BUSY",
  "ADMISSION_QUEUE_FULL","ADMISSION_DEADLINE_EXPIRED","MODEL_START_TIMEOUT",
  // Shared training-writer exclusion and pending dispatch, diagnostic only.
  "MODEL_RESOURCE_LEASE_BUSY","TRAINING_DISPATCH_PENDING",
  "MODEL_START_ROLLBACK_FAILED","ORPHANED_LEASE_RECOVERY_PENDING",
  "UPSTREAM_UNAVAILABLE","UPSTREAM_RESPONSE_HEADER_TIMEOUT","UPSTREAM_HTTP_FRAMING_INVALID","UPSTREAM_JSON_CONTRACT_INVALID",
  "UPSTREAM_COMPLETION_CONTRACT_INVALID","UPSTREAM_RESPONSE_TOO_LARGE",
  "UPSTREAM_STREAM_CONTRACT_INVALID","UPSTREAM_STREAM_INTERRUPTED","UPSTREAM_STREAM_TOO_LARGE",
  "UPSTREAM_STREAM_AFTER_DONE","UPSTREAM_STREAM_INCOMPLETE",
  "WRONG_MODEL_FOR_ENDPOINT","UNKNOWN_MODEL","ALL_RESIDENT_MODELS_LEASED",
  "HANDOFF_MODEL_LEASED","LEASE_JOURNAL_CORRUPT","LEASE_JOURNAL_WRITE_FAILED",
  // Exact AI Core PR #3 Unix-backend migration admission/stop diagnostics (HTTP provenance only).
  "BACKEND_UNIX_LISTENER_MISMATCH","BACKEND_UNIX_TCP_EXPOSED",
  "BACKEND_UNIX_VOLUME_NOT_SHARED","BACKEND_SLOTS_BUSY_OR_UNVERIFIED",
  // Confirmed AI Core Coordinator model lease/physical recovery failure codes.
  "HANDOFF_IN_PROGRESS","EVICTION_NOT_CONFIRMED","EXISTING_RESIDENCY_EXCEEDS_POLICY",
  "ROLLBACK_RESIDENT_NOT_RUNNING","BACKEND_MODEL_ID_MISMATCH",
  "BACKEND_MEMORY_LIMIT_MISMATCH","BACKEND_CPU_LIMIT_MISMATCH",
  // AI Core private-socket start() fail-closed provenance, reachable by model lease.
  "BACKEND_UNIX_SOCKET_PATH_INVALID","BACKEND_UNIX_SOCKET_STAT_FAILED",
  "BACKEND_UNIX_SOCKET_TYPE_UNSAFE","BACKEND_UNIX_SOCKET_PROBE_FAILED",
  "BACKEND_UNIX_SOCKET_NOT_STALE","BACKEND_UNIX_CONTAINER_RESTARTED",
  "BACKEND_UNIX_SOCKET_CHANGED","BACKEND_UNIX_SOCKET_REMOVE_FAILED",
  "SOURCE_FINGERPRINT_UNAVAILABLE","RESOURCE_READBACK_UNAVAILABLE",
  // Exact local inference budget and upstream rejection codes from AI Core.
  // None is an admission-retry authorization.
  "LOCAL_CHAT_TOKEN_BUDGET_INVALID","LOCAL_CHAT_TOKEN_BUDGET_UNAVAILABLE",
  "LOCAL_CHAT_CONTEXT_UNVERIFIED","LOCAL_CHAT_TEMPLATE_INVALID",
  "LOCAL_CHAT_TOKEN_COUNT_INVALID","LOCAL_CHAT_CONTEXT_INSUFFICIENT",
  "LOCAL_CHAT_TOKEN_USAGE_MISMATCH","LOCAL_CHAT_UPSTREAM_REJECTED",
  // Exact model_gate.py rejection codes; diagnostic only, never retry permission.
  "INVALID_REQUEST_SIZE","INVALID_STREAM_FLAG","INVALID_WAIT_DEADLINE",
  "ADAPTER_OVERRIDE_NOT_AUTHORIZED","INVALID_EXPECTED_WEIGHT_BINDING",
  "INFERENCE_WEIGHT_BINDING_MISMATCH"
]);
function reportedGateErrorCode(body){
  if(typeof body!=="string"||Buffer.byteLength(body,"utf8")>1024)return null;
  try{const value=JSON.parse(body)?.error?.code;
    return typeof value==="string"&&KNOWN_CORE_GATE_ERROR_CODES.has(value)?value:null;
  }catch{return null;}
}
function validateReportedTokenBudget(value,code){
  if(!["LOCAL_CHAT_CONTEXT_INSUFFICIENT","LOCAL_CHAT_UPSTREAM_REJECTED"].includes(code)||!value||
     Object.keys(value).sort().join(",")!=="context_tokens,effective_max_tokens,input_tokens,requested_max_tokens")return null;
  const {context_tokens:c,input_tokens:i,requested_max_tokens:r,effective_max_tokens:e}=value;
  if(![c,i,r,e].every(Number.isSafeInteger)||c<1||i<1||r<1||e<0)return null;
  const available=c-i-32,enough=available>=Math.min(256,r);
  if(code==="LOCAL_CHAT_CONTEXT_INSUFFICIENT"?enough||e!==0:!enough||e!==Math.min(r,available))return null;
  return {context_tokens:c,input_tokens:i,requested_max_tokens:r,effective_max_tokens:e};
}
function reportedGateTokenBudget(body,code){
  if(typeof body!=="string"||Buffer.byteLength(body,"utf8")>1024||reportedGateErrorCode(body)!==code)return null;
  try{return validateReportedTokenBudget(JSON.parse(body)?.token_budget,code);}catch{return null;}
}
async function readGateErrorDiagnostics(response){
  // Read at most the existing diagnostic envelope; never retain an upstream message.
  const empty={code:null,token_budget:null,confirmed_admission:false};
  try{
    const declared=response?.headers?.get?.("content-length");
    if(declared!=null&&Number(declared)>1024){await response.body?.cancel?.();return empty;}
    let raw;
    if(response?.body&&typeof response.body[Symbol.asyncIterator]==="function"){
      const chunks=[];let bytes=0;
      for await(const part of response.body){const buf=Buffer.from(part);bytes+=buf.length;if(bytes>1024)return empty;chunks.push(buf);}
      raw=Buffer.concat(chunks).toString("utf8");
    }else raw=await response?.text?.();
    const code=reportedGateErrorCode(raw);
    const parsed=JSON.parse(raw);
    const confirmed_admission=code==="ADMISSION_DEADLINE_EXPIRED"&&parsed&&typeof parsed==="object"&&Object.keys(parsed).length===1&&parsed.error&&typeof parsed.error==="object"&&Object.keys(parsed.error).length===1&&parsed.error.code===code;
    return {code,token_budget:reportedGateTokenBudget(raw,code),confirmed_admission:Boolean(confirmed_admission)};
  }catch{return empty;}
}
async function readGateErrorCode(response){return (await readGateErrorDiagnostics(response)).code;}
function fail(code,meta){const e=new Error(code);e.code=code;if(meta)e.meta=meta;throw e;}
function validateChat(spec,options){
  if(!spec)fail("CHAT_MODEL_NOT_CONFIGURED");
  const {messages,maxTokens,deadlineAt,signal,thinkingOverride}=options;
  if(thinkingOverride!==undefined&&typeof thinkingOverride!=="boolean")fail("CHAT_THINKING_OPTION_INVALID");
  if(!Array.isArray(messages)||messages.length<1||messages.length>101||messages.length%2!==1)fail("CHAT_MESSAGES_INVALID");
  let bytes=0;
  for(let i=0;i<messages.length;i++){
    const m=messages[i];
    if(!m||Object.keys(m).sort().join(",")!=="content,role"||m.role!==(i%2?"assistant":"user")||typeof m.content!=="string"||!m.content.trim()||/[\u0000]/.test(m.content))fail("CHAT_MESSAGES_INVALID");
    bytes+=Buffer.byteLength(m.content);
  }
  if(!Number.isSafeInteger(maxTokens)||maxTokens<1||maxTokens>spec.max_output_tokens||bytes+512+maxTokens>spec.runtime_context_tokens)fail("CHAT_CONTEXT_LIMIT");
  if(!Number.isSafeInteger(deadlineAt)||deadlineAt<=Date.now())fail("CHAT_DEADLINE_EXPIRED");
  if(signal?.aborted)fail("CHAT_CANCELLED");
}
// Missing headers from older gates are explicitly unverified.
function readInferenceWeightIdentity(response,model,modelId,expectedBinding=null){
  const raw=response?.headers?.get?.("x-ai-core-weight-identity");
  if(!raw){if(expectedBinding!==null)fail("INFERENCE_WEIGHT_BINDING_UNVERIFIED");return null;}
  if(raw.length>2048)fail("INFERENCE_WEIGHT_IDENTITY_INVALID");
  let v;try{v=JSON.parse(raw);}catch{fail("INFERENCE_WEIGHT_IDENTITY_INVALID");}
  return validateInferenceWeightIdentity(v,model,modelId,expectedBinding);
}
function validateInferenceWeightIdentity(v,model,modelId,expectedBinding=null){
  if(!v||typeof v!=="object"||Array.isArray(v)||v.schema!=="gace.ai-core.inference-weight/v1"||v.gate_model!==model||v.model_id!==modelId||typeof modelId!=="string"||!modelId.trim()||modelId.length>256)fail("INFERENCE_WEIGHT_IDENTITY_INVALID");
  const fields=["binding_digest","gguf_sha256","base_gguf_sha256","promotion_receipt_digest","backend_instance_sha256"];
  const base=["schema","gate_model","model_id","status"];
  const promoted=v.status==="PROMOTED_VERIFIED";
  if((!promoted&&v.status!=="NOT_VERIFIED")||Object.keys(v).sort().join(",")!==[...base,...(promoted?fields:[])].sort().join(",")||
      (promoted&&fields.some(k=>typeof v[k]!=="string"||!/^[a-f0-9]{64}$/.test(v[k]))))fail("INFERENCE_WEIGHT_IDENTITY_INVALID");
  if(expectedBinding!==null&&(!promoted||v.binding_digest!==expectedBinding))fail("INFERENCE_WEIGHT_BINDING_MISMATCH");
  return Object.freeze(v);
}
function bindExpectedWeight(headers,expectedBinding){
  if(expectedBinding===undefined||expectedBinding===null)return null;
  if(typeof expectedBinding!=="string"||!/^[a-f0-9]{64}$/.test(expectedBinding))fail("INFERENCE_WEIGHT_BINDING_INVALID");
  headers["X-AI-Core-Expected-Weight-Binding"]=expectedBinding;return expectedBinding;
}
async function readJson(r,limit){
  if(!r?.ok||r.status!==200){await r?.body?.cancel?.();fail("CHAT_GATE_HTTP");}
  const chunks=[];let n=0;
  if(!r.body)fail("CHAT_GATE_RESPONSE_INVALID");
  for await(const part of r.body){const b=Buffer.from(part);n+=b.length;if(n>limit)fail("CHAT_GATE_RESPONSE_TOO_LARGE");chunks.push(b);}
  try{return JSON.parse(Buffer.concat(chunks).toString("utf8"));}catch{fail("CHAT_GATE_RESPONSE_INVALID");}
}
async function readStream(r,modelId,onDelta,{onChunk=null,includeMetrics=false}={}){
  if(!r?.ok||r.status!==200||!r.headers.get("content-type")?.toLowerCase().startsWith("text/event-stream")){await r?.body?.cancel?.();fail("CHAT_STREAM_HTTP");}
  if(!r.body)fail("CHAT_STREAM_INCOMPLETE");
  const decoder=new TextDecoder("utf-8",{fatal:true});
  let pending="",content="",finish=null,done=false,bytes=0,usage=null,timings=null;
  // Only measured numeric provider fields; never retain arbitrary SSE metadata.
  const numbers=(value,keys)=>Object.fromEntries(keys.filter(k=>typeof value?.[k]==="number"&&Number.isFinite(value[k])&&value[k]>=0).map(k=>[k,value[k]]));
  function event(raw){
    const lines=raw.replace(/\r\n/g,"\n").split("\n");
    const data=lines.filter(x=>x.startsWith("data:")).map(x=>x.slice(5).trimStart()).join("\n");
    if(!data){if(lines.some(x=>x.startsWith("event:")&&!x.includes("message")))fail("CHAT_STREAM_EVENT_INVALID");return;}
    if(done)fail("CHAT_STREAM_AFTER_DONE");
    if(data==="[DONE]"){done=true;return;}
    let v;try{v=JSON.parse(data);}catch{fail("CHAT_STREAM_JSON_INVALID");}
    if(v?.error)fail("CHAT_STREAM_UPSTREAM_FAILED");
    if(v.model!==modelId||!Array.isArray(v.choices)||v.choices.length>1)fail("CHAT_STREAM_IDENTITY_INVALID");
    if(includeMetrics){
      if(v.usage)usage=numbers(v.usage,["prompt_tokens","completion_tokens","total_tokens"]);
      if(v.timings)timings=numbers(v.timings,["prompt_ms","prompt_eval_ms","predicted_ms","decode_ms","cache_hit_tokens","cached_tokens","cache_n","cache_miss_tokens","prompt_n"]);
    }
    if(!v.choices.length)return;
    const choice=v.choices[0],d=choice?.delta;
    if(!d||typeof d!=="object"||d.tool_calls?.length||d.function_call)fail("CHAT_STREAM_DELTA_INVALID");
    if(d.content!==undefined&&d.content!==null&&typeof d.content!=="string")fail("CHAT_STREAM_DELTA_INVALID");
    if(typeof d.content==="string"&&d.content){
      if(finish!==null)fail("CHAT_STREAM_AFTER_FINISH");
      content+=d.content;onDelta(d.content);
    }
    if(choice.finish_reason!==null&&choice.finish_reason!==undefined){
      if(finish!==null||!["stop","length"].includes(choice.finish_reason))fail("CHAT_STREAM_FINISH_INVALID");
      finish=choice.finish_reason;
    }
  }
  function drain(){
    while(true){const m=/\r?\n\r?\n/.exec(pending);if(!m)break;event(pending.slice(0,m.index));pending=pending.slice(m.index+m[0].length);}
  }
  for await(const chunk of r.body){bytes+=chunk.length;if(onChunk)onChunk(chunk.length);if(bytes>2*1024*1024)fail("CHAT_STREAM_TOO_LARGE");pending+=decoder.decode(chunk,{stream:true});drain();}
  pending+=decoder.decode();drain();
  if(pending.trim()||!done||!finish||!content.trim())fail("CHAT_STREAM_INCOMPLETE");
  return {content,finish_reason:finish,...(includeMetrics?{usage,timings}:{})};
}
const CHAT_SYSTEM_PROMPTS=Object.freeze({
  converse:"日本語で自然に回答する開発支援AIです。未実行の作業を実行済みと報告しないでください。通常会話モードではサーバー操作は行いません。開発作業が必要なときはUIで開発作業モードを選んでください。",
  develop:"日本語で回答するContabo開発AIです。同じTurnでサーバーが収集した観測データと計画候補のみを事実として扱ってください。未実行の変更・デプロイ・ファイル書き込みを実行済みと言わないでください。読み取り調査はサーバー側で実行済みです。"
});
function readLocalTokenBudget(response,requested){
  const raw=response.headers?.get?.("X-AI-Core-Local-Token-Budget");
  if(raw==null)return null;
  try{
    const v=JSON.parse(raw);
    if(!v||Object.keys(v).sort().join(",")!=="context_tokens,effective_max_tokens"||!Number.isSafeInteger(v.context_tokens)||!Number.isSafeInteger(v.effective_max_tokens)||v.effective_max_tokens<1||v.effective_max_tokens>requested||v.effective_max_tokens>v.context_tokens)throw Error("invalid budget");
    return Object.freeze(v);
  }catch{fail("AI_CORE_LOCAL_BUDGET_INVALID");}
}
async function executeChat({spec,model="qwen35",options,fetchImpl,apiKey,transport,timeoutMs,queueWaitMs=0}){
  if(!["qwen35","coder"].includes(model)&&!require("../roles.js").isPersonalModel(model))fail("CHAT_MODEL_NOT_CONFIGURED");
  validateChat(spec,options);
  if(model==="dasd4b"){
    const mode=options.chatMode==="develop"?"develop":"converse";
    const {executeBoundedReasoningForChat}=require("./bounded-reasoning.js");
    return executeBoundedReasoningForChat({spec,model,options,fetchImpl,apiKey,transport,timeoutMs,queueWaitMs,systemPrompt:require("../roles.js").isPersonalModel(model)?require("../control/invocation-compiler.js").personalMasterSystem(CHAT_SYSTEM_PROMPTS[mode]):CHAT_SYSTEM_PROMPTS[mode]});
  }
  const remaining=Math.min(timeoutMs,options.deadlineAt-Date.now());if(remaining<=0)fail("CHAT_DEADLINE_EXPIRED");
  const deadline=AbortSignal.timeout(Math.max(1,Math.floor(remaining))), signal=options.signal?AbortSignal.any([options.signal,deadline]):deadline;
  const headers={authorization:"Bearer "+apiKey,"content-type":"application/json","X-AI-Core-Client":"debug-ai"};
  const req={headers,dispatcher:transport,signal,redirect:"error"};
  const identity=await readJson(await fetchImpl(spec.origin+"/v1/models",{...req,method:"GET"}),16384);
  if(identity.object!=="list"||identity.data?.length!==1||identity.data[0]?.id!==spec.model_id)fail("CHAT_MODEL_IDENTITY_MISMATCH");
  if(signal.aborted)fail("CHAT_CANCELLED");
  const started=performance.now();
  const mode=options.chatMode==="develop"?"develop":"converse";
  const system=require("../roles.js").isPersonalModel(model)?require("../control/invocation-compiler.js").personalMasterSystem(CHAT_SYSTEM_PROMPTS[mode]):CHAT_SYSTEM_PROMPTS[mode];
  const body={model:spec.model_id,messages:[{role:"system",content:system},...options.messages],max_tokens:options.maxTokens,temperature:0.2,stream:typeof options.onDelta==="function",...((model==="qwen35"||require("../roles.js").isPersonalModel(model))?{chat_template_kwargs:{enable_thinking:options.thinkingOverride===true}}:{})};
  const expectedBinding=bindExpectedWeight(headers,options.expectedWeightBinding);
  const serialized=JSON.stringify(body),dispatch=chatDispatchDigests(body,serialized);
  const response=await fetchImpl(spec.origin+"/v1/chat/completions",{...req,method:"POST",body:serialized});
  if(!response?.ok||response.status!==200)fail(body.stream?"CHAT_STREAM_HTTP":"CHAT_GATE_HTTP",{status:response?.status??null,upstream_reported_code:await readGateErrorCode(response)});
  let weightIdentity=null,localBudget=null;
  if(response?.ok){try{weightIdentity=readInferenceWeightIdentity(response,model,spec.model_id,expectedBinding);localBudget=readLocalTokenBudget(response,body.max_tokens);}catch(e){await response.body?.cancel?.();throw e;}}
  if(body.stream){
    const result=await readStream(response,spec.model_id,options.onDelta);
    if(signal.aborted)fail("CHAT_CANCELLED");
    return {...result,model_id:spec.model_id,telemetry:{...dispatch,prompt_tokens:null,completion_tokens:null,total_tokens:null},...(weightIdentity?{weight_identity:weightIdentity}:{}),...(localBudget?{local_context_budget:localBudget}:{}),queue_wait_ms:queueWaitMs,elapsed_ms:Math.round(performance.now()-started)};
  }
  const result=await readJson(response,2*1024*1024);
  const choice=result.choices?.[0];
  if(result.model!==spec.model_id||result.choices?.length!==1||typeof choice?.message?.content!=="string"||!choice.message.content.trim()||choice.message.tool_calls?.length||!["stop","length"].includes(choice.finish_reason))fail("CHAT_GATE_RESPONSE_INVALID");
  if(signal.aborted)fail("CHAT_CANCELLED");
  return {content:choice.message.content,model_id:result.model,telemetry:{...dispatch,...Object.fromEntries(["prompt_tokens","completion_tokens","total_tokens"].map(k=>[k,Number.isFinite(result.usage?.[k])&&result.usage[k]>=0?result.usage[k]:null]))},...(weightIdentity?{weight_identity:weightIdentity}:{}),...(localBudget?{local_context_budget:localBudget}:{}),finish_reason:choice.finish_reason,queue_wait_ms:queueWaitMs,elapsed_ms:Math.round(performance.now()-started)};
}
function validatedDispatchPhaseReceipts(value){
  if(!Array.isArray(value)||value.length<1||value.length>2)return null;
  const hashes=["request_body_sha256","system_prompt_sha256","user_prompt_sha256"],tokens=["prompt_tokens","completion_tokens","total_tokens"];
  if(value.some((row,i)=>!row||row.phase!==i+1||hashes.some(k=>typeof row[k]!=="string"||! /^[a-f0-9]{64}$/.test(row[k]))||tokens.some(k=>row[k]!=null&&(!Number.isSafeInteger(row[k])||row[k]<0))))return null;
  return value.map(row=>({phase:row.phase,...Object.fromEntries(hashes.map(k=>[k,row[k]])),...Object.fromEntries(tokens.map(k=>[k,row[k]??null]))}));
}
module.exports={validatedDispatchPhaseReceipts,chatDispatchDigests,validateChat,executeChat,readStream,CHAT_SYSTEM_PROMPTS,readInferenceWeightIdentity,validateInferenceWeightIdentity,bindExpectedWeight,readLocalTokenBudget,reportedGateErrorCode,readGateErrorCode,readGateErrorDiagnostics,reportedGateTokenBudget,validateReportedTokenBudget};
