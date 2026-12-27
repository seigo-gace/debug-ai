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
  "UPSTREAM_UNAVAILABLE","UPSTREAM_RESPONSE_HEADER_TIMEOUT","UPSTREAM_HTTP_FRAMING_INVALID","UPSTREAM_HTTP_FRAMING_INCOMPLETE","UPSTREAM_JSON_CONTRACT_INVALID",
  "UPSTREAM_COMPLETION_CONTRACT_INVALID","UPSTREAM_RESPONSE_TOO_LARGE",
  "UPSTREAM_STREAM_CONTRACT_INVALID","UPSTREAM_STREAM_INTERRUPTED","UPSTREAM_STREAM_TOO_LARGE",
  "UPSTREAM_STREAM_AFTER_DONE","UPSTREAM_STREAM_INCOMPLETE","UPSTREAM_STREAM_PROVIDER_ERROR","UPSTREAM_STREAM_EVENT_INVALID",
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
  "DASD_ON_DEMAND_ADVISORY_REQUIRED","MODEL_LOCAL_CONTINUATION_CACHE_OFF_CONTRADICTION",
  "MODEL_LOCAL_CONTINUATION_COUNT_METHOD_CHANGED",
  "NATIVE_DIRECT_OUTPUT_BUDGET_ALIAS_FORBIDDEN","NATIVE_DIRECT_COMPLETION_COUNT_INVALID",
  "NATIVE_DIRECT_CONTEXT_OVERRIDE_NOT_AUTHORIZED","NATIVE_DIRECT_REASONING_TAG_OVERRIDE_FORBIDDEN",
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
// A private Gate may report that a native generation has an unknown
// terminal outcome and that its EXISTING Lease remains reserved. This is
// diagnostic evidence only, never a permission to retry or clear the Lease.
const GENERATION_RECOVERY_CODES=new Set(["LEASE_JOURNAL_WRITE_FAILED","UPSTREAM_UNAVAILABLE","UPSTREAM_HTTP_FRAMING_INVALID","UPSTREAM_HTTP_FRAMING_INCOMPLETE","UPSTREAM_RESPONSE_TOO_LARGE","UPSTREAM_STREAM_CONTRACT_INVALID","UPSTREAM_STREAM_INTERRUPTED","UPSTREAM_STREAM_TOO_LARGE","UPSTREAM_STREAM_AFTER_DONE","UPSTREAM_STREAM_INCOMPLETE","LOCAL_CHAT_TOKEN_USAGE_MISMATCH"]);
function validateReportedGenerationRecovery(value,code){
  if(!GENERATION_RECOVERY_CODES.has(code)||!value||typeof value!=="object"||Array.isArray(value)||
     Object.keys(value).sort().join(",")!=="backend_slot_status,generation_outcome,schema,server_reported,transport_failure_kind"||
     value.schema!=="debugai.ai-core-generation-recovery/v1"||value.server_reported!==true||
     value.generation_outcome!=="UNKNOWN"||value.backend_slot_status!=="RECOVERY_PENDING"||
     ![null,"UPSTREAM_TIMEOUT"].includes(value.transport_failure_kind))return null;
  return Object.freeze({schema:value.schema,generation_outcome:"UNKNOWN",backend_slot_status:"RECOVERY_PENDING",transport_failure_kind:value.transport_failure_kind,server_reported:true});
}
// Complete native Gate failure is not a generated result or proof of a free
// physical backend slot. It is a reported terminal generation/Lease outcome.
const TERMINAL_FAILURE_CODES=new Set(["UPSTREAM_STREAM_PROVIDER_ERROR","UPSTREAM_STREAM_EVENT_INVALID"]);
function validateReportedTerminalFailure(value,code){
  if(!TERMINAL_FAILURE_CODES.has(code)||!value||typeof value!=="object"||Array.isArray(value)||
     Object.keys(value).sort().join(",")!=="gate_lease_status,generation_outcome,schema,server_reported"||
     value.schema!=="debugai.ai-core-generation-terminal-failure/v1"||value.server_reported!==true||
     value.generation_outcome!=="FAILED"||value.gate_lease_status!=="RELEASED")return null;
  return Object.freeze({schema:value.schema,server_reported:true,generation_outcome:"FAILED",gate_lease_status:"RELEASED"});
}
// Shared projection boundary for an already dispatched native request.
// Even a malformed recovery claim is incompatible with known clearance;
// only a single uncontradicted terminal report may be retained as FAILED.
function validateDispatchedTerminalFailure(meta,outcomeUnknown=false){
  if(!meta||meta.dispatch_mode!=="model_gates"||meta.dispatch_started!==true||meta.retryable!==false||outcomeUnknown===true||meta.outcome_unknown===true||meta.upstream_generation_recovery!=null)return null;
  return validateReportedTerminalFailure(meta.upstream_terminal_failure,meta.upstream_reported_code);
}
function reportedGateTerminalFailure(raw){
  if(typeof raw!=="string"||Buffer.byteLength(raw,"utf8")>1024||raw.includes("\\")||
     (raw.match(/"[^"]*"/g)||[]).length!==7)return null;
  // The fixed, plain-string wire shape has exactly seven JSON strings. Reject
  // duplicated/escaped keys rather than accepting JSON.parse last-key wins.
  try{
    const v=JSON.parse(raw);
    if(!v||Array.isArray(v)||Object.keys(v).sort().join(",")!=="error,gate_lease_status,generation_outcome"||
       !v.error||typeof v.error!=="object"||Array.isArray(v.error)||Object.keys(v.error).join(",")!=="code")return null;
    const code=v.error.code,receipt=validateReportedTerminalFailure({schema:"debugai.ai-core-generation-terminal-failure/v1",server_reported:true,generation_outcome:v.generation_outcome,gate_lease_status:v.gate_lease_status},code);
    return receipt?{code,receipt}:null;
  }catch{return null;}
}
function reportedGateRecovery(body,code){
  if(typeof body!=="string"||Buffer.byteLength(body,"utf8")>1024||!GENERATION_RECOVERY_CODES.has(code)||reportedGateErrorCode(body)!==code)return null;
  try{const v=JSON.parse(body);return validateReportedGenerationRecovery({schema:"debugai.ai-core-generation-recovery/v1",server_reported:true,generation_outcome:v.generation_outcome,backend_slot_status:v.backend_slot_status,transport_failure_kind:v.transport_failure_kind===undefined?null:v.transport_failure_kind},code);}catch{return null;}
}
// Optional transport phase is diagnostic only; the v1 recovery receipt
// remains exactly unchanged for old producers and readers.
function validateReportedTransportFailurePhase(phase,recovery,code){
  if(validateReportedGenerationRecovery(recovery,code)?.transport_failure_kind!=="UPSTREAM_TIMEOUT")return null;
  return (code==="UPSTREAM_UNAVAILABLE"&&["REQUEST_DISPATCH","RESPONSE_HEADERS","RESPONSE_BODY"].includes(phase)||code==="UPSTREAM_STREAM_INTERRUPTED"&&phase==="SSE_BODY")?phase:null;
}
function reportedGateTransportFailurePhase(raw,code,recovery){
  // The new Core wire is a fixed five-field plain-string envelope. Do not
  // infer phase from ambiguous JSON, escaped keys, extra values or old bodies.
  if(typeof raw!=="string"||Buffer.byteLength(raw,"utf8")>1024||raw.includes("\\")||(raw.match(/"[^"]*"/g)||[]).length!==11)return null;
  try{const v=JSON.parse(raw);if(!v||Array.isArray(v)||Object.keys(v).sort().join(",")!=="backend_slot_status,error,generation_outcome,transport_failure_kind,transport_failure_phase"||!v.error||Array.isArray(v.error)||Object.keys(v.error).join(",")!=="code")return null;
    return validateReportedTransportFailurePhase(v.transport_failure_phase,recovery,code);
  }catch{return null;}
}
function validateReportedTokenBudget(value,code){
  if(!["LOCAL_CHAT_CONTEXT_INSUFFICIENT","LOCAL_CHAT_UPSTREAM_REJECTED"].includes(code)||!value||
     Object.keys(value).sort().join(",")!=="context_tokens,effective_max_tokens,input_tokens,requested_max_tokens")return null;
  const {context_tokens:c,input_tokens:i,requested_max_tokens:r,effective_max_tokens:e}=value;
  if(![c,i,r,e].every(Number.isSafeInteger)||c<1||i<1||r<1||e<0)return null;
  const available=c-i-32,enough=available>=Math.min(256,r);
  if(!Number.isSafeInteger(available))return null;
  // Common native requests require the entire requested reserve. Their
  // measured positive partial fit is still a pre-generation refusal, not
  // an authorized smaller dispatch. Preserve exact legacy zero refusals.
  const expected=enough?Math.min(r,available):0;
  if(e!==expected||(code==="LOCAL_CHAT_CONTEXT_INSUFFICIENT"?e>=r:!enough))return null;
  return {context_tokens:c,input_tokens:i,requested_max_tokens:r,effective_max_tokens:e};
}
function reportedGateTokenBudget(body,code){
  if(typeof body!=="string"||Buffer.byteLength(body,"utf8")>1024||reportedGateErrorCode(body)!==code)return null;
  try{return validateReportedTokenBudget(JSON.parse(body)?.token_budget,code);}catch{return null;}
}
async function readGateErrorDiagnostics(response){
  // Read at most the existing diagnostic envelope; never retain an upstream message.
  const empty={code:null,token_budget:null,confirmed_admission:false,recovery:null};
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
    // This one exact fixed response can authorize another POST. Do not
    // use the parsed shape alone: JSON.parse silently discards duplicate
    // keys, including escaped aliases that overwrite a contradictory error.
    const confirmed_admission=code==="ADMISSION_DEADLINE_EXPIRED"&&parsed&&/^[ \t\r\n]*\{[ \t\r\n]*"error"[ \t\r\n]*:[ \t\r\n]*\{[ \t\r\n]*"code"[ \t\r\n]*:[ \t\r\n]*"ADMISSION_DEADLINE_EXPIRED"[ \t\r\n]*\}[ \t\r\n]*\}[ \t\r\n]*$/.test(raw);
    const recovery=reportedGateRecovery(raw,code),transport_failure_phase=reportedGateTransportFailurePhase(raw,code,recovery);
    return {code,token_budget:reportedGateTokenBudget(raw,code),confirmed_admission:Boolean(confirmed_admission),recovery,...(transport_failure_phase?{transport_failure_phase}:{})};
  }catch{return empty;}
}
async function readGateErrorCode(response){return (await readGateErrorDiagnostics(response)).code;}
function fail(code,meta){const e=new Error(code);e.code=code;if(meta)e.meta=meta;if(meta?.upstream_generation_recovery||meta?.outcome_unknown===true)e.outcome_unknown=true;throw e;}
function validateChat(spec,options){
  if(!spec)fail("CHAT_MODEL_NOT_CONFIGURED");
  const {messages,maxTokens,deadlineAt,signal,thinkingOverride,aiCoreInference}=options;
  if(thinkingOverride!==undefined&&typeof thinkingOverride!=="boolean")fail("CHAT_THINKING_OPTION_INVALID");
  let bytes=0;
  if(options.aiCoreContinuation!==undefined){
    if(!aiCoreInference||aiCoreInference.purpose!=="model_local_continuation"||aiCoreInference.budget_mode!=="explicit"||typeof options.dispatchBudget!=="function"||typeof options.onDelta==="function"||options.aiCoreCove!==undefined||options.aiCoreReflection!==undefined)fail("AI_CORE_CONTINUATION_NOT_ADMITTED");
    require("./core-continuation.js").bindingFromRequest(messages,options.aiCoreContinuation);
    bytes=Buffer.byteLength(JSON.stringify(messages))+Buffer.byteLength(JSON.stringify(options.aiCoreContinuation));
  }else{
    if(!Array.isArray(messages)||messages.length<1||messages.length>101||messages.length%2!==1)fail("CHAT_MESSAGES_INVALID");
    for(let i=0;i<messages.length;i++){
      const m=messages[i];
      if(!m||Object.keys(m).sort().join(",")!=="content,role"||m.role!==(i%2?"assistant":"user")||typeof m.content!=="string"||!m.content.trim()||/[\u0000]/.test(m.content))fail("CHAT_MESSAGES_INVALID");
      bytes+=Buffer.byteLength(m.content);
    }
  }
  if(!Number.isSafeInteger(maxTokens)||maxTokens<1||maxTokens>spec.max_output_tokens||(aiCoreInference===undefined?bytes+512+maxTokens>spec.runtime_context_tokens:bytes>1024*1024))fail("CHAT_CONTEXT_LIMIT");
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
async function readStream(r,modelId,onDelta,{onChunk=null,includeMetrics=false,commandEnvelope=false,terminalMetricsOnly=false,trustTerminalFailure=false}={}){
  if(!r?.ok||r.status!==200||!r.headers.get("content-type")?.toLowerCase().startsWith("text/event-stream")){await r?.body?.cancel?.();fail("CHAT_STREAM_HTTP");}
  if(!r.body)fail("CHAT_STREAM_INCOMPLETE");
  const decoder=new TextDecoder("utf-8",{fatal:true});
  let pending="",content="",finish=null,done=false,bytes=0,usage=null,timings=null,reasoningPresent=false,unexpectedToolCall=false,terminalFailure=null;
  const terminalObservation=includeMetrics&&(commandEnvelope||terminalMetricsOnly)?require("./provider-telemetry.js").createTerminalProviderMetrics():null;
  // Only measured numeric provider fields; never retain arbitrary SSE metadata.
  const numbers=(value,keys)=>Object.fromEntries(keys.filter(k=>typeof value?.[k]==="number"&&Number.isFinite(value[k])&&value[k]>=0).map(k=>[k,value[k]]));
  function event(raw){
    if(terminalFailure)fail("CHAT_STREAM_EVENT_INVALID");
    const lines=raw.replace(/\r\n/g,"\n").split("\n");
    // A structured command accepts only default/message SSE events. An
    // explicitly different type is never a completion, usage receipt or DONE,
    // even if its data happens to be a valid completion-shaped JSON object.
    const data=lines.filter(x=>x.startsWith("data:")).map(x=>x.slice(5).trimStart()).join("\n");
    // The admitted Gate's bounded failure event is distinct from an
    // arbitrary non-message SSE event. It is never a completion or retry.
    if(!done&&lines.filter(x=>/^event(?::|$)/.test(x)).length===1&&lines.some(x=>/^event: ?error$/.test(x))){
      // Only owner-admitted personal support can qualify an exact terminal
      // error. Stage pending until transport EOF; later data/abort is UNKNOWN.
      const terminal=trustTerminalFailure&&lines.length===2&&/^event: ?error$/.test(lines[0])&&lines[1].startsWith("data:")?reportedGateTerminalFailure(data):null;
      if(terminal){terminalFailure=terminal;return;}
      const code=reportedGateErrorCode(data),recovery=reportedGateRecovery(data,code);
      if(recovery){const phase=reportedGateTransportFailurePhase(data,code,recovery);fail("CHAT_STREAM_UPSTREAM_FAILED",{dispatch_mode:"model_gates",upstream_reported_code:code,upstream_generation_recovery:recovery,...(phase?{upstream_transport_failure_phase:phase}:{}),dispatch_started:true,retryable:false});}
    }
    if(commandEnvelope&&lines.some(line=>/^event(?::|$)/.test(line)&&line.slice(6).replace(/^ /,"")!=="message"))fail("CHAT_STREAM_EVENT_INVALID");
    if(!data){if(lines.some(x=>x.startsWith("event:")&&!x.includes("message")))fail("CHAT_STREAM_EVENT_INVALID");return;}
    if(done)fail("CHAT_STREAM_AFTER_DONE");
    if(data==="[DONE]"){done=true;return;}
    let v;try{v=JSON.parse(data);}catch{fail("CHAT_STREAM_JSON_INVALID");}
    if(v?.error)fail("CHAT_STREAM_UPSTREAM_FAILED");
    if(v.model!==modelId||!Array.isArray(v.choices)||v.choices.length>1)fail("CHAT_STREAM_IDENTITY_INVALID");
    // A progress chunk may contain cumulative *partial* counters. A command
    // receipt represents final provider reporting, not a guessed total.
    const terminalMetrics=(!commandEnvelope&&!terminalMetricsOnly)||finish!==null||v.choices[0]?.finish_reason!=null;
    if(includeMetrics&&terminalMetrics){
      if(terminalObservation){terminalObservation.ingest(v);({usage,timings}=terminalObservation.snapshot());}
      else {
      if(Object.hasOwn(v,"usage")){
        usage=v.usage?numbers(v.usage,["prompt_tokens","completion_tokens","total_tokens"]):null;
      }
      if(Object.hasOwn(v,"timings")){
        if(!v.timings||typeof v.timings!=="object"||Array.isArray(v.timings))timings=null;
        else{
          const keys=["prompt_ms","prompt_eval_ms","predicted_ms","decode_ms","cache_hit_tokens","cached_tokens","cache_n","cache_miss_tokens","prompt_n"];
          const measured=numbers(v.timings,keys);
          // Preserve invalid explicit alias as null, so a valid competing
          // counter cannot silently turn a contradiction into a cache hit.
          for(const key of keys)if(Object.hasOwn(v.timings,key)&&!Object.hasOwn(measured,key))measured[key]=null;
          timings=measured;
        }
      }
      }
    }
    if(!v.choices.length)return;
    const choice=v.choices[0],d=choice?.delta;
    if(!d||typeof d!=="object"||(commandEnvelope&&Array.isArray(d))||(!commandEnvelope&&(d.tool_calls?.length||d.function_call)))fail("CHAT_STREAM_DELTA_INVALID");
    if(commandEnvelope){
      // This is the existing structured command boundary, not a native Tool
      // executor. Note unexpected Tool calls only; never retain their arguments
      // or raw reasoning, and never dispatch them from the transport.
      if(d.reasoning_content!=null&&typeof d.reasoning_content!=="string"||d.tool_calls!=null&&!Array.isArray(d.tool_calls))fail("CHAT_STREAM_DELTA_INVALID");
      if(finish!==null&&(d.reasoning_content||d.tool_calls?.length||d.function_call))fail("CHAT_STREAM_AFTER_FINISH");
      if(d.reasoning_content?.trim())reasoningPresent=true;
      if(d.tool_calls?.length||d.function_call)unexpectedToolCall=true;
    }
    if(d.content!==undefined&&d.content!==null&&typeof d.content!=="string")fail("CHAT_STREAM_DELTA_INVALID");
    if(typeof d.content==="string"&&d.content){
      if(finish!==null)fail("CHAT_STREAM_AFTER_FINISH");
      content+=d.content;onDelta(d.content);
    }
    if(choice.finish_reason!==null&&choice.finish_reason!==undefined){
      if(finish!==null||!(commandEnvelope?["stop","length","tool_calls","function_call"]:["stop","length"]).includes(choice.finish_reason))fail("CHAT_STREAM_FINISH_INVALID");
      if(commandEnvelope&&["tool_calls","function_call"].includes(choice.finish_reason))unexpectedToolCall=true;
      finish=choice.finish_reason;
    }
  }
  function drain(){
    while(true){const m=/\r?\n\r?\n/.exec(pending);if(!m)break;event(pending.slice(0,m.index));pending=pending.slice(m.index+m[0].length);}
  }
  for await(const chunk of r.body){bytes+=chunk.length;if(onChunk)onChunk(chunk.length);if(bytes>2*1024*1024)fail("CHAT_STREAM_TOO_LARGE");pending+=decoder.decode(chunk,{stream:true});drain();}
  pending+=decoder.decode();drain();
  if(terminalFailure){
    if(pending.length)fail("CHAT_STREAM_INCOMPLETE");
    fail("CHAT_STREAM_UPSTREAM_FAILED",{dispatch_mode:"model_gates",upstream_reported_code:terminalFailure.code,upstream_terminal_failure:terminalFailure.receipt,dispatch_started:true,retryable:false});
  }
  if(pending.trim()||!done||!finish||(!commandEnvelope&&!content.trim()))fail("CHAT_STREAM_INCOMPLETE");
  return {content,finish_reason:finish,...(includeMetrics?{usage,timings}:{}),...(commandEnvelope?{reasoning_present:reasoningPresent,unexpected_tool_call:unexpectedToolCall}:{})};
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
  const body={model:spec.model_id,messages:(options.aiCoreCove||options.aiCoreReflection||options.aiCoreContinuation)?options.messages:[{role:"system",content:system},...options.messages],max_tokens:options.maxTokens,...(options.aiCoreInference===undefined?{temperature:0.2}:{}),stream:typeof options.onDelta==="function",...((model==="qwen35"||require("../roles.js").isPersonalModel(model))&&(options.aiCoreInference===undefined||options.thinkingOverride!==undefined)?{chat_template_kwargs:{enable_thinking:options.thinkingOverride===true}}:{})};
  if(options.aiCoreInference!==undefined){if(body.stream)body.stream_options={include_usage:true};body.ai_core_inference=require("./core-inference-support.js").validateSupportRequest(options.aiCoreInference,model,body.max_tokens);if(typeof options.promptCache==="boolean")body.cache_prompt=options.promptCache;}
  if(options.aiCoreCove||options.aiCoreReflection){if(typeof options.dispatchBudget!=="function"||body.stream||model!=="mimo9b"||body.messages.length!==1)fail("AI_CORE_INFERENCE_COVE_NOT_ADMITTED");if(options.aiCoreCove)body.ai_core_cove=options.aiCoreCove;else body.ai_core_reflection=options.aiCoreReflection;body.cache_prompt=false;if(options.reasoningBudgetTokens!==undefined)body.reasoning_budget_tokens=options.reasoningBudgetTokens;}
  if(options.aiCoreContinuation){if(model!=="mimo9b"||body.stream)fail("AI_CORE_CONTINUATION_NOT_ADMITTED");body.ai_core_continuation=options.aiCoreContinuation;body.cache_prompt=false;if(options.reasoningBudgetTokens!==undefined)body.reasoning_budget_tokens=options.reasoningBudgetTokens;}
  const expectedBinding=bindExpectedWeight(headers,options.expectedWeightBinding);
  const serialized=JSON.stringify(body),dispatch=(options.aiCoreCove||options.aiCoreReflection||options.aiCoreContinuation)?{request_body_sha256:createHash("sha256").update(serialized).digest("hex"),user_prompt_sha256:(body.ai_core_cove||body.ai_core_reflection)?.question_sha256??body.ai_core_continuation?.continuation_sha256}:chatDispatchDigests(body,serialized);
  if(options.aiCoreCove||options.aiCoreReflection||options.aiCoreContinuation)await options.dispatchBudget({kind:"MODEL_REQUEST"});
  let response;try{response=await fetchImpl(spec.origin+"/v1/chat/completions",{...req,method:"POST",body:serialized});}catch{fail("CHAT_GATE_TRANSPORT_FAILED",{dispatch_mode:"model_gates",dispatch_started:true,retryable:false,outcome_unknown:true});}
  if(!response?.ok||response.status!==200){const diagnostic=await readGateErrorDiagnostics(response);const contextRefusal=require("./core-inference-support.js").readContextRefusal(response,model,body,diagnostic.token_budget,diagnostic.code);const ambiguousCompletion=require("../roles.js").isPersonalModel(model)&&response?.status===502&&(!body.stream&&(diagnostic.code==="UPSTREAM_COMPLETION_CONTRACT_INVALID"||Boolean(options.aiCoreContinuation)&&diagnostic.code==="MODEL_LOCAL_CONTINUATION_CACHE_OFF_CONTRADICTION")||body.stream&&diagnostic.code==="UPSTREAM_STREAM_CONTRACT_INVALID");fail(body.stream?"CHAT_STREAM_HTTP":"CHAT_GATE_HTTP",{status:response?.status??null,dispatch_mode:"model_gates",upstream_reported_code:diagnostic.code,...(contextRefusal?{upstream_token_budget:diagnostic.token_budget,upstream_context_refusal:contextRefusal}:{}),...(diagnostic.recovery?{upstream_generation_recovery:diagnostic.recovery,...(diagnostic.transport_failure_phase?{upstream_transport_failure_phase:diagnostic.transport_failure_phase}:{}),dispatch_started:true,retryable:false}:ambiguousCompletion||require("../roles.js").isPersonalModel(model)&&response?.status===429&&diagnostic.code==="ADMISSION_DEADLINE_EXPIRED"&&!diagnostic.confirmed_admission?{dispatch_started:true,retryable:false,outcome_unknown:true}:{})});}
  let weightIdentity=null,localBudget=null,inferenceSupportReceipt=null,inferenceAuditReceipt=null,inferenceCoveReceipt=null,inferenceReflectionReceipt=null,inferenceContinuationReceipt=null;
  if(response?.ok){try{weightIdentity=readInferenceWeightIdentity(response,model,spec.model_id,expectedBinding);localBudget=readLocalTokenBudget(response,body.max_tokens);if(options.aiCoreInference!==undefined){inferenceSupportReceipt=require("./core-inference-support.js").readSupportReceipt(response,model,body,localBudget);if(options.aiCoreCove)inferenceCoveReceipt=require("./core-inference-support.js").readCoveReceipt(response,body);else if(options.aiCoreReflection)inferenceReflectionReceipt=require("./core-inference-support.js").readReflectionReceipt(response,body);else if(options.aiCoreContinuation)inferenceContinuationReceipt=require("./core-continuation.js").readContinuationReceipt(response,body,inferenceSupportReceipt);else inferenceAuditReceipt=require("./core-inference-support.js").readAuditReceipt(response,body,model);}}catch(e){await response.body?.cancel?.();if(body.stream&&require("../roles.js").isPersonalModel(model)&&options.aiCoreInference!==undefined)fail(e.code||"AI_CORE_INFERENCE_SUPPORT_RECEIPT_INVALID",{dispatch_mode:"model_gates",dispatch_started:true,retryable:false,outcome_unknown:true});throw e;}}
  if(body.stream){
    let result;try{result=await readStream(response,spec.model_id,options.onDelta,inferenceSupportReceipt?{includeMetrics:true,terminalMetricsOnly:true,trustTerminalFailure:require("../roles.js").isPersonalModel(model)}:{});}catch(error){if(error?.meta?.upstream_generation_recovery||validateReportedTerminalFailure(error?.meta?.upstream_terminal_failure,error?.meta?.upstream_reported_code))throw error;fail(typeof error?.code==="string"&&/^CHAT_STREAM_[A-Z_]+$/.test(error.code)?error.code:"CHAT_STREAM_TRANSPORT_FAILED",{dispatch_mode:"model_gates",dispatch_started:true,retryable:false,outcome_unknown:true});}
    if(signal.aborted)fail("CHAT_CANCELLED");
    return {...result,model_id:spec.model_id,telemetry:{...dispatch,...(inferenceSupportReceipt?{ai_core_inference_support:inferenceSupportReceipt}:{}),...(inferenceAuditReceipt?{ai_core_inference_audit:inferenceAuditReceipt}:{}),...(inferenceSupportReceipt?{ai_core_usage_alignment:require("./core-inference-support.js").usageAlignment(inferenceSupportReceipt,result.usage),...require("./provider-telemetry.js").providerTimingTelemetry(result)}:{}),...require("./provider-telemetry.js").providerUsageTelemetry(inferenceSupportReceipt?result.usage:null),...(inferenceSupportReceipt&&require("../roles.js").isPersonalModel(model)?{thinking_tokens:require("./provider-telemetry.js").normalizeProviderUsage(result.usage)?.thinking_tokens??null}:{})},...(weightIdentity?{weight_identity:weightIdentity}:{}),...(localBudget?{local_context_budget:localBudget}:{}),queue_wait_ms:queueWaitMs,elapsed_ms:Math.round(performance.now()-started)};
  }
  const result=await readJson(response,2*1024*1024);
  // A provider error and a choice cannot authorize a personal result. A
  // completed HTTP response alone is not an authenticated terminal Lease
  // receipt. Do not expose provider fields or record model usage.
  if(require("../roles.js").isPersonalModel(model)&&result&&Object.hasOwn(result,"error")&&result.error!==null)fail("CHAT_GATE_RESPONSE_INVALID",{dispatch_mode:"model_gates",dispatch_started:true,retryable:false,outcome_unknown:true});
  const choice=result.choices?.[0];
  if(result.model!==spec.model_id||result.choices?.length!==1||typeof choice?.message?.content!=="string"||!choice.message.content.trim()||choice.message.tool_calls?.length||!["stop","length"].includes(choice.finish_reason))fail("CHAT_GATE_RESPONSE_INVALID");
  if(signal.aborted)fail("CHAT_CANCELLED");
  if(inferenceContinuationReceipt)try{require("./core-continuation.js").verifyContinuationOutput(inferenceContinuationReceipt,result);}catch(error){
    // This client observed a contradiction, not an authenticated terminal
    // Gate Lease outcome. Reject before MODEL_USAGE, result or replay.
    if(error?.code==="AI_CORE_CONTINUATION_CACHE_OFF_CONTRADICTION")fail(error.code,{dispatch_mode:"model_gates",dispatch_started:true,retryable:false,outcome_unknown:true});
    throw error;
  }
  if(options.aiCoreCove||options.aiCoreReflection||options.aiCoreContinuation)await options.dispatchBudget({kind:"MODEL_USAGE",total_tokens:require("./provider-telemetry.js").providerUsageTelemetry(result.usage).total_tokens});
  return {content:choice.message.content,model_id:result.model,telemetry:{...dispatch,...(inferenceSupportReceipt?{ai_core_inference_support:inferenceSupportReceipt}:{}),...(inferenceAuditReceipt?{ai_core_inference_audit:inferenceAuditReceipt}:{}),...(inferenceCoveReceipt?{ai_core_inference_cove:inferenceCoveReceipt}:{}),...(inferenceReflectionReceipt?{ai_core_inference_reflection:inferenceReflectionReceipt}:{}),...(inferenceContinuationReceipt?{ai_core_inference_continuation:inferenceContinuationReceipt}:{}),...(inferenceSupportReceipt?{ai_core_usage_alignment:require("./core-inference-support.js").usageAlignment(inferenceSupportReceipt,result.usage),...require("./provider-telemetry.js").providerTimingTelemetry(result)}:{}),...(require("../roles.js").isPersonalModel(model)?{...require("./provider-telemetry.js").providerUsageTelemetry(result.usage),thinking_tokens:require("./provider-telemetry.js").normalizeProviderUsage(result.usage)?.thinking_tokens??null}:Object.fromEntries(["prompt_tokens","completion_tokens","total_tokens"].map(k=>[k,Number.isFinite(result.usage?.[k])&&result.usage[k]>=0?result.usage[k]:null])))},...(weightIdentity?{weight_identity:weightIdentity}:{}),...(localBudget?{local_context_budget:localBudget}:{}),finish_reason:choice.finish_reason,queue_wait_ms:queueWaitMs,elapsed_ms:Math.round(performance.now()-started)};
}
function validatedDispatchPhaseReceipts(value){
  if(!Array.isArray(value)||value.length<1||value.length>2)return null;
  const hashes=["request_body_sha256","system_prompt_sha256","user_prompt_sha256"],tokens=["prompt_tokens","completion_tokens","total_tokens"];
  if(value.some((row,i)=>!row||row.phase!==i+1||hashes.some(k=>typeof row[k]!=="string"||! /^[a-f0-9]{64}$/.test(row[k]))||tokens.some(k=>row[k]!=null&&(!Number.isSafeInteger(row[k])||row[k]<0))))return null;
  return value.map(row=>({phase:row.phase,...Object.fromEntries(hashes.map(k=>[k,row[k]])),...Object.fromEntries(tokens.map(k=>[k,row[k]??null]))}));
}
module.exports={validateReportedTransportFailurePhase,reportedGateTransportFailurePhase,validateReportedTerminalFailure,validateDispatchedTerminalFailure,validatedDispatchPhaseReceipts,chatDispatchDigests,validateChat,executeChat,readStream,CHAT_SYSTEM_PROMPTS,readInferenceWeightIdentity,validateInferenceWeightIdentity,bindExpectedWeight,readLocalTokenBudget,reportedGateErrorCode,readGateErrorCode,readGateErrorDiagnostics,reportedGateTokenBudget,validateReportedTokenBudget,reportedGateRecovery,validateReportedGenerationRecovery};
