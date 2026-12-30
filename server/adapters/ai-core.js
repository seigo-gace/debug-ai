"use strict";
const crypto=require("node:crypto");
const {performance}=require("node:perf_hooks");
const {validateChat,executeChat,readStream,readInferenceWeightIdentity,bindExpectedWeight,readLocalTokenBudget,reportedGateErrorCode,reportedGateTokenBudget}=require("./chat-model-gate.js");
const {Agent,fetch:undiciFetch}=require("undici");
const {ROLES,PERSONAL_MODEL_IDS,PERSONAL_PLANNER,isPersonalModel,executionModelForRole}=require("../roles.js");
const {PERSONAL_CODE_SCOUT,PERSONAL_FINAL_CODE_SCOUT,PERSONAL_REVIEWER,PERSONAL_FINAL_REVIEWER,PERSONAL_PATCH_ENGINEER,PERSONAL_FINAL_PATCH_ENGINEER,normalizeCommandModelGates,validateRequest:validateCommandModelRequest,executeCommandModel,readTeacherReceipt:readCoreTeacherReceipt,readTeacherCoverage:readCoreTeacherCoverage}=require("./command-model-gate.js");
const {compileInvocation,personalMasterSystem,PERSONAL_MASTER_PROMPT_VERSION,PERSONAL_MASTER_PROMPT_HASH}=require("../control/invocation-compiler.js");
const {assessInputReservation,resolveCounterTarget}=require("../control/input-token-shadow.js");
const {OUTPUT_HEADROOM_TOKENS,getModelOutputHardCeilingForRole}=require("../control/model-profiles.js");
const {normalizeSupportConfig,supportFor,coveEnvelope,reflectionEnvelope}=require("./core-inference-support.js");
const {buildPromptComposition}=require("../control/prompt-composition.js");
const {composeMiMoInferenceSupport}=require("../control/inference-support.js");
const ROLE_ALIASES=Object.freeze(Object.fromEntries(Object.entries(ROLES).map(([k,v])=>[k,v.alias])));
const TIMEOUT_CLASS=Object.freeze({QUEUE_TIMEOUT:"QUEUE_TIMEOUT",DEADLINE_ABORT:"DEADLINE_ABORT",TRANSPORT_TIMEOUT:"TRANSPORT_TIMEOUT",EXTERNAL_ABORT:"EXTERNAL_ABORT"});
class AiCoreError extends Error{constructor(code,msg,meta={}){super(msg);this.name="AiCoreError";this.code=code;this.meta=meta;}}
function resolveRoleTimeoutMs(role,defaultTimeoutMs){const cfg=ROLES[role];if(!cfg)throw new AiCoreError("ROLE_INVALID",`Unknown DebugAI role: ${role}`);return Number.isFinite(cfg.timeout_ms)&&cfg.timeout_ms>0?cfg.timeout_ms:defaultTimeoutMs;}
function resolveEffectiveTimeoutMs(role,defaultTimeoutMs,{timeoutMsOverride=null,deadlineAt=null,now=Date.now()}={}){
  let effective=resolveRoleTimeoutMs(role,defaultTimeoutMs);
  if(Number.isFinite(timeoutMsOverride)&&timeoutMsOverride>0)effective=Math.min(effective,Math.floor(timeoutMsOverride));
  if(Number.isFinite(deadlineAt)){
    const remaining=Math.floor(deadlineAt-now);
    if(remaining<=0)throw new AiCoreError("AI_CORE_BUDGET_EXHAUSTED",`AI Core role wall-time budget exhausted before ${role} execution`,{role,deadline_at:deadlineAt,now});
    effective=Math.min(effective,remaining);
  }
  return Math.max(1,effective);
}
function normalizeRuntimeContextTokens(value){
  if(value===null||value===undefined||value==="")return null;
  const tokens=Number(value);
  if(!Number.isSafeInteger(tokens)||tokens<=OUTPUT_HEADROOM_TOKENS)throw new AiCoreError("AI_CORE_RUNTIME_CONTEXT_INVALID","Qualified AI Core context must be an integer larger than reserved output headroom",{runtime_context_tokens:value,output_headroom_tokens:OUTPUT_HEADROOM_TOKENS});
  return tokens;
}
function resolveEffectiveMaxTokens(role,requestedMaxTokens,{runtimeContextTokens=null,requireRuntimeContextQualification=false,physicalModelSpec=null}={}){
  if(!ROLES[role])throw new AiCoreError("ROLE_INVALID",`Unknown DebugAI role: ${role}`);
  if(!Number.isInteger(requestedMaxTokens)||requestedMaxTokens<1)throw new AiCoreError("AI_CORE_MAX_TOKENS_INVALID",`Invalid maxTokens for ${role}`,{role,max_tokens:requestedMaxTokens});
  // For a qualified personal Gate, the configured physical model is the
  // authority. Legacy role-labelled model ceilings must not reject its budget.
  if(physicalModelSpec!==null&&(!Number.isSafeInteger(physicalModelSpec.max_output_tokens)||physicalModelSpec.max_output_tokens<1||!Number.isSafeInteger(physicalModelSpec.runtime_context_tokens)||physicalModelSpec.max_output_tokens>=physicalModelSpec.runtime_context_tokens||physicalModelSpec.runtime_context_tokens!==runtimeContextTokens))
    throw new AiCoreError("AI_CORE_PHYSICAL_MODEL_BUDGET_INVALID","Invalid physical model Gate budget",{role});
  const modelCeiling=physicalModelSpec===null?getModelOutputHardCeilingForRole(role):physicalModelSpec.max_output_tokens;
  if(physicalModelSpec===null&&requestedMaxTokens>modelCeiling)throw new AiCoreError("AI_CORE_MAX_TOKENS_EXCEEDS_MODEL_CEILING",`Requested output exceeds model-native safety ceiling for ${role}`,{role,requested_max_tokens:requestedMaxTokens,model_output_hard_ceiling_tokens:modelCeiling});
  const runtimeContext=normalizeRuntimeContextTokens(runtimeContextTokens);
  if(requireRuntimeContextQualification&&runtimeContext===null)throw new AiCoreError("AI_CORE_RUNTIME_CONTEXT_UNQUALIFIED",`AI Core runtime context is not qualified for ${role}`,{role,requested_max_tokens:requestedMaxTokens,model_output_hard_ceiling_tokens:modelCeiling});
  if(runtimeContext===null)return Object.freeze({requested_max_tokens:requestedMaxTokens,effective_max_tokens:requestedMaxTokens,model_output_hard_ceiling_tokens:modelCeiling,runtime_context_tokens:null,runtime_output_ceiling_tokens:null,runtime_context_qualified:false,context_limited:false});
  const runtimeCeiling=runtimeContext-OUTPUT_HEADROOM_TOKENS;
  const effective=Math.min(requestedMaxTokens,modelCeiling,runtimeCeiling);
  if(effective<1)throw new AiCoreError("AI_CORE_RUNTIME_CONTEXT_EXHAUSTED",`AI Core runtime context leaves no safe output room for ${role}`,{role,runtime_context_tokens:runtimeContext,output_headroom_tokens:OUTPUT_HEADROOM_TOKENS});
  return Object.freeze({requested_max_tokens:requestedMaxTokens,effective_max_tokens:effective,model_output_hard_ceiling_tokens:modelCeiling,runtime_context_tokens:runtimeContext,runtime_output_ceiling_tokens:runtimeCeiling,runtime_context_qualified:true,context_limited:effective<requestedMaxTokens});
}
function classifyTimeoutError(error,{deadlineTriggered=false}={}){
  if(deadlineTriggered)return TIMEOUT_CLASS.DEADLINE_ABORT;
  for(let current=error,depth=0;current&&depth<4;current=current.cause,depth++){
    if(current.code==="UND_ERR_HEADERS_TIMEOUT"||current.code==="UND_ERR_BODY_TIMEOUT")return TIMEOUT_CLASS.TRANSPORT_TIMEOUT;
    if(current.name==="AbortError")return TIMEOUT_CLASS.EXTERNAL_ABORT;
  }
  return null;
}
function isTimeoutError(error,options={}){return classifyTimeoutError(error,options)!==null;}
function finiteUsage(value){return typeof value==="number"&&Number.isFinite(value)?value:null;}
function reasoningBudgetApplicationStatus(requested,telemetry){
  if(!Number.isSafeInteger(requested)||requested<=0)return null;
  if(telemetry?.claimed_applied===true)return "CONFIRMED";
  if(telemetry?.claimed_applied===false)return "REJECTED";
  return "UNCONFIRMED";
}
function usageTelemetry(envelope){
  const usage=envelope&&typeof envelope==="object"&&!Array.isArray(envelope)?envelope.usage:null;
  return {prompt_tokens:finiteUsage(usage?.prompt_tokens),completion_tokens:finiteUsage(usage?.completion_tokens),total_tokens:finiteUsage(usage?.total_tokens)};
}
const {providerTimingTelemetry}=require("./provider-telemetry.js");
function prefixHash(system){return crypto.createHash("sha256").update(String(system||""),"utf8").digest("hex");}
function makeTelemetry({queueWaitMs=0,prepareMs=0,upstreamMs=0,parseValidateMs=0,roleStartedAt=Date.now(),requestBytes=0,responseBytes=0,attempts=0,envelope=null,finishReason=null,prefix=null,promptComposition=null}={}){
  return Object.freeze({queue_wait_ms:Math.max(0,Math.floor(queueWaitMs)),prepare_ms:Math.max(0,Math.floor(prepareMs)),upstream_request_wall_ms:Math.max(0,Math.floor(upstreamMs)),parse_validate_ms:Math.max(0,Math.floor(parseValidateMs)),role_wall_ms:Math.max(0,Date.now()-roleStartedAt),request_bytes:Math.max(0,Math.floor(requestBytes)),response_bytes:Math.max(0,Math.floor(responseBytes)),attempts:Math.max(0,Math.floor(attempts)),...usageTelemetry(envelope),...providerTimingTelemetry(envelope),prefix_hash:typeof prefix==="string"&&prefix?prefix:null,...(promptComposition?{prompt_composition:promptComposition}:{}),finish_reason:typeof finishReason==="string"&&finishReason?finishReason:null});
}
function attachTelemetry(error,telemetry){if(error instanceof AiCoreError)error.meta={...error.meta,telemetry};return error;}
function truncationError(role,cfg,{maxTokens,finishReason,content,envelope,telemetry}){
  const usage=usageTelemetry(envelope);
  return new AiCoreError("AI_CORE_OUTPUT_TRUNCATED",`AI Core output truncated for ${role}`,{role,model:cfg.backend_model,max_tokens:maxTokens,finish_reason:finishReason,completion_tokens:usage.completion_tokens,content_chars:typeof content==="string"?content.length:0,telemetry});
}
function runtimeControlWireUser(user,toolBudgetFinalRound){
  if(toolBudgetFinalRound===null||toolBudgetFinalRound===undefined)return String(user||"");
  if(typeof toolBudgetFinalRound!=="boolean")throw new AiCoreError("AI_CORE_TOOL_BUDGET_CONTROL_INVALID","toolBudgetFinalRound must be boolean or null");
  return `${String(user||"")}\n\nRUNTIME_CONTROL_DATA_ONLY=${JSON.stringify({tool_budget_final_round:toolBudgetFinalRound})}`;
}
// Source fields may be independently unavailable under sandbox seccomp/cgroup restrictions.
// Observation remains non-authoritative and must never affect role execution.
function sampleNodeProcessResources(){
  let cpu=null,memory=null,loop=null;
  try{cpu=process.cpuUsage();}catch{}
  try{memory=process.memoryUsage();}catch{}
  try{loop=performance.eventLoopUtilization();}catch{}
  return {cpu_user_us:cpu?.user??null,cpu_system_us:cpu?.system??null,
    rss_bytes:memory?.rss??null,heap_used_bytes:memory?.heapUsed??null,
    external_bytes:memory?.external??null,array_buffers_bytes:memory?.arrayBuffers??null,
    loop_active_ms:loop?.active??null,loop_idle_ms:loop?.idle??null};
}
function nodeProcessResourceObservation(start,end){
  // Counted CPU/RSS snapshots are for the shared Node process, never exclusive to a role.
  try{
    const count=(n)=>Number.isSafeInteger(n)&&n>=0?n:null;
    const delta=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&b>=a?b-a:null;
    const active=delta(start?.loop_active_ms,end?.loop_active_ms);
    const idle=delta(start?.loop_idle_ms,end?.loop_idle_ms);
    const total=active===null||idle===null?null:active+idle;
    const cpuUser=count(delta(start?.cpu_user_us,end?.cpu_user_us));
    const cpuSystem=count(delta(start?.cpu_system_us,end?.cpu_system_us));
    const rssStart=count(start?.rss_bytes),rssEnd=count(end?.rss_bytes);
    const heapStart=count(start?.heap_used_bytes),heapEnd=count(end?.heap_used_bytes);
    const extStart=count(start?.external_bytes),extEnd=count(end?.external_bytes);
    const bufStart=count(start?.array_buffers_bytes),bufEnd=count(end?.array_buffers_bytes);
    const utilization=total>0?Math.max(0,Math.min(1,active/total)):null;
    const present=[cpuUser,cpuSystem,rssStart,rssEnd,heapStart,heapEnd,extStart,extEnd,bufStart,bufEnd,utilization].some(v=>v!==null);
    return Object.freeze({scope:"SHARED_NODE_PROCESS",attribution:"NOT_ROLE_EXCLUSIVE",
      measurement_status:present?"PARTIAL_OR_COMPLETE":"UNAVAILABLE",
      process_cpu_user_us:cpuUser,process_cpu_system_us:cpuSystem,
      rss_start_bytes:rssStart,rss_end_bytes:rssEnd,
      rss_delta_bytes:rssStart!==null&&rssEnd!==null?rssEnd-rssStart:null,
      heap_used_start_bytes:heapStart,heap_used_end_bytes:heapEnd,
      external_start_bytes:extStart,external_end_bytes:extEnd,
      array_buffers_start_bytes:bufStart,array_buffers_end_bytes:bufEnd,
      event_loop_utilization:utilization,
      peak_rss_bytes:null}); // Two endpoint samples never establish a peak.
  }catch{return null;} // Never convert a measurement failure into a role failure.
}
// Model identity is verified against the AI Core per-model gate's authenticated
// GET /v1/models. A successful GET does NOT authorize inference or prove residency.
function expectedGateForRole(role){
  const backend=ROLES[role]?.backend_model;
  if(typeof backend!=="string")throw new AiCoreError("ROLE_INVALID","Unknown DebugAI role");
  const split=backend.indexOf("/");
  const model=split>0?backend.slice(0,split):null;
  const expected=split>0?backend.slice(split+1):null;
  if(!["coder","qwen3","granite","ministral"].includes(model)||!expected?.startsWith("/models/"))
    throw new AiCoreError("AI_CORE_GATE_ROLE_MAPPING_INVALID","Role model mapping is incompatible with AI Core Gate");
  return Object.freeze({role,model,expected_model_id:expected});
}
function normalizeGateUrls(value,{twoModel=false}={}){
  if(value===null||value===undefined)return null;
  if(!value||typeof value!=="object"||Array.isArray(value))throw new AiCoreError("AI_CORE_GATE_CONFIG_INVALID","modelGateBaseUrls requires the four-model map");
  const keys=Object.keys(value).sort();
  if(keys.join(",")!==(twoModel?"coder":"coder,granite,ministral,qwen3"))throw new AiCoreError("AI_CORE_GATE_CONFIG_INVALID","Model Gate origins must match the selected model profile");
  const safe={};
  for(const key of keys){
    let url;
    try{url=new URL(value[key]);}catch{throw new AiCoreError("AI_CORE_GATE_CONFIG_INVALID","Invalid model Gate URL");}
    if(url.protocol!=="http:"||url.hostname!=="127.0.0.1"||url.username||url.password||url.search||url.hash||url.pathname!=="/")
      throw new AiCoreError("AI_CORE_GATE_CONFIG_INVALID","Gate base URL must be an approved origin without credentials or path");
    safe[key]=url.origin;
  }
  return Object.freeze(safe);
}
// Measurement-only Skill clients must select the same Gate as production.
function resolveSkillBenchmarkEndpoint(role,{baseUrl=process.env.DEBUG_AI_CORE_URL,dispatchMode=process.env.DEBUG_AI_CORE_GATE_DISPATCH_MODE||"legacy",modelGateBaseUrls=null}={}){
  if(dispatchMode==="legacy"){
    if(!baseUrl)throw new Error("AI_CORE_URL_REQUIRED");
    return new URL("/v1/chat/completions",baseUrl).toString();
  }
  if(dispatchMode!=="model_gates")throw new Error("SKILL_BENCHMARK_DISPATCH_MODE_INVALID");
  const origins=normalizeGateUrls(modelGateBaseUrls??{
    coder:process.env.DEBUG_AI_CORE_GATE_CODER_URL,
    qwen3:process.env.DEBUG_AI_CORE_GATE_QWEN3_URL,
    granite:process.env.DEBUG_AI_CORE_GATE_GRANITE_URL,
    ministral:process.env.DEBUG_AI_CORE_GATE_MINISTRAL_URL
  });
  return new URL("/v1/chat/completions",origins[expectedGateForRole(role).model]).toString();
}
// Only coordinator admission rejections; never retry arbitrary HTTP errors or unknown outcomes.
const RETRYABLE_GATE_ADMISSION_CODES=new Set(["MODEL_CONCURRENCY_LIMIT","GLOBAL_CONCURRENCY_LIMIT","MODEL_TRANSITION_BUSY","ADMISSION_QUEUE_BUSY"]);
// Diagnostic identity alone is not authorization to retry. The Gate's own
// admission rejection is exactly {error:{code}}; arbitrary upstream metadata
// or a malformed envelope cannot establish that inference never started.
function confirmedGateAdmissionRejection(body,code){
  if(!RETRYABLE_GATE_ADMISSION_CODES.has(code))return false;
  try{const value=JSON.parse(body);
    return value&&typeof value==="object"&&!Array.isArray(value)&&Object.keys(value).length===1&&
      value.error&&typeof value.error==="object"&&!Array.isArray(value.error)&&Object.keys(value.error).length===1&&value.error.code===code;
  }catch{return false;}
}
function createAiCoreAdapter({baseUrl=process.env.DEBUG_AI_CORE_URL,apiKey=process.env.AI_CORE_API_KEY,fetchImpl=undiciFetch,timeoutMs=600000,maxTransportTimeoutAttempts=2,maxTimeoutRetries,dispatcher,runtimeContextTokens=process.env.DEBUG_AI_CORE_CONTEXT_TOKENS??null,requireRuntimeContextQualification=false,promptCache=true,inputTokenShadow=false,inputTokenShadowRoute="router",observationIntervalMs=60000,modelGateBaseUrls=null,dispatchMode="legacy",scoutPairDispatch=false,adaptiveLocalDiagnosis=false,commandModelGates=null,commandExternalQualification=false,parallelTeaching=false,coderRoleStreaming=false,personalDevelopment=false,mimoRoleStreaming=false,dasdNativeAdvisory=false,dasdAdvisoryTimeoutMs=timeoutMs,coreInferenceSupport={}}={}){
  const commandOnly=dispatchMode==="command_only";
  if(typeof parallelTeaching!=="boolean"||(parallelTeaching&&!commandOnly))throw new AiCoreError("TEACHING_PARALLEL_MODE_INVALID","Parallel teaching is limited to standalone command mode");
  if(!baseUrl&&!commandOnly)throw new AiCoreError("AI_CORE_URL_REQUIRED","DEBUG_AI_CORE_URL is required");
  if(!apiKey)throw new AiCoreError("AI_CORE_API_KEY_REQUIRED","AI_CORE_API_KEY is required");
  if(typeof fetchImpl!=="function")throw new AiCoreError("FETCH_REQUIRED","fetch implementation is required");
  if(!Number.isSafeInteger(observationIntervalMs)||observationIntervalMs<1||observationIntervalMs>60000)throw new AiCoreError("AI_CORE_OBSERVATION_INTERVAL_INVALID","Observation interval must be 1..60000ms");
  if(typeof promptCache!=="boolean")throw new AiCoreError("AI_CORE_PROMPT_CACHE_INVALID","promptCache must be boolean");
  if(typeof inputTokenShadow!=="boolean")throw new AiCoreError("AI_CORE_INPUT_SHADOW_INVALID","inputTokenShadow must be boolean");
  if(inputTokenShadowRoute!=="router"&&inputTokenShadowRoute!=="g0_loopback")throw new AiCoreError("AI_CORE_INPUT_SHADOW_ROUTE_INVALID","unsupported counter route");
  const twoModel=dispatchMode==="model_gates"&&modelGateBaseUrls!=null&&Object.keys(modelGateBaseUrls).join(",")==="coder"&&Boolean(commandModelGates?.qwen35);
  if(typeof coderRoleStreaming!=="boolean"||(coderRoleStreaming&&!twoModel))throw new AiCoreError("CODER_ROLE_STREAM_MODE_INVALID","Streaming qualification requires the existing two-model Gate profile");
  if(typeof personalDevelopment!=="boolean"||(personalDevelopment&&(dispatchMode!=="model_gates"||modelGateBaseUrls!==null||commandExternalQualification||parallelTeaching||coderRoleStreaming||inputTokenShadow)))throw new AiCoreError("PERSONAL_PROFILE_INVALID","Personal development requires local-only explicit physical model gates");
  if(typeof mimoRoleStreaming!=="boolean"||(mimoRoleStreaming&&!personalDevelopment))throw new AiCoreError("COMMAND_MIMO_ROLE_STREAM_INVALID","MiMo role streaming requires the existing personal local profile");
  if(typeof dasdNativeAdvisory!=="boolean"||(dasdNativeAdvisory&&!personalDevelopment)||(dasdNativeAdvisory&&(!Number.isSafeInteger(dasdAdvisoryTimeoutMs)||dasdAdvisoryTimeoutMs<1000||dasdAdvisoryTimeoutMs>3600000)))throw new AiCoreError("COMMAND_DASD_NATIVE_ADVISORY_INVALID","DASD native advisory requires the personal local profile and a bounded deadline");
  const qualifiedGateUrls=personalDevelopment?Object.freeze({}):normalizeGateUrls(modelGateBaseUrls,{twoModel});
  const candidateGates=normalizeCommandModelGates(commandModelGates,qualifiedGateUrls);
  const supportConfig=normalizeSupportConfig(coreInferenceSupport,{personalDevelopment,dasdNativeAdvisory,gates:candidateGates});
  if(dasdNativeAdvisory&&candidateGates.dasd4b?.max_output_tokens<=768)throw new AiCoreError("COMMAND_DASD_NATIVE_ADVISORY_INVALID","DASD Gate budget must leave room for native thinking and answer reserve");
  if(personalDevelopment&&Object.keys(candidateGates).sort().join(",")!==Object.keys(PERSONAL_MODEL_IDS).sort().join(","))throw new AiCoreError("PERSONAL_MODELS_REQUIRED","Configure all four independently verified local models");
  if(typeof commandExternalQualification!=="boolean"||(Object.keys(candidateGates).length&&dispatchMode!=="model_gates"&&!commandOnly))throw new AiCoreError("COMMAND_GATE_MODE_INVALID","Candidate models require explicit model Gate dispatch");
  if(!["legacy","model_gates","command_only"].includes(dispatchMode))
    throw new AiCoreError("AI_CORE_DISPATCH_MODE_INVALID","Unknown AI Core dispatch mode");
  if(commandOnly&&(qualifiedGateUrls||inputTokenShadow||scoutPairDispatch||adaptiveLocalDiagnosis||Object.keys(candidateGates).length===0))
    throw new AiCoreError("COMMAND_ONLY_CONFIG_INVALID","Standalone command mode requires only candidate Gates and no specialist settings");
  if(dispatchMode==="model_gates"&&!qualifiedGateUrls)
    throw new AiCoreError("AI_CORE_GATE_UNCONFIGURED","Verified Gate origins must be explicitly configured before routing");
  if(dispatchMode==="model_gates"&&inputTokenShadow)
    throw new AiCoreError("AI_CORE_GATE_SHADOW_UNQUALIFIED","Legacy input token counter cannot certify model Gate traffic");
  if(typeof scoutPairDispatch!=="boolean"||(scoutPairDispatch&&dispatchMode!=="model_gates"))throw new AiCoreError("AI_CORE_SCOUT_PAIR_MODE_INVALID","Scout pair comparison requires authenticated per-model Gates");
  if(typeof adaptiveLocalDiagnosis!=="boolean")throw new AiCoreError("AI_CORE_ADAPTIVE_LOCAL_MODE_INVALID","Adaptive diagnosis requires explicit boolean configuration");
  // Candidate B is explicit opt-in for isolated comparison; keep existing
  // baseline binding and serial default unchanged.
  const runtimeRouteBinding=dispatchMode==="model_gates"?crypto.createHash("sha256").update(JSON.stringify(scoutPairDispatch?{gates:qualifiedGateUrls,dispatch:"SCOUT_PAIR_COMPARISON"}:qualifiedGateUrls)).digest("hex"):null;
  function endpointForRole(role){
    if(commandOnly)throw new AiCoreError("COMMAND_ONLY_ROLE_NOT_ADMITTED","Standalone command mode does not call specialist models");
    if(dispatchMode==="legacy"){
      if(!ROLES[role])throw new AiCoreError("ROLE_INVALID","Unknown DebugAI role");
      return endpoint;
    }
    if(personalDevelopment)return new URL("/v1/chat/completions",candidateGates[executionModelForRole(role,"PERSONAL_DEVELOPMENT")].origin).toString();
    if(twoModel){const model=require("../roles.js").executionModelForRole(role,"QWEN_CODER");return new URL("/v1/chat/completions",model==="coder"?qualifiedGateUrls.coder:candidateGates.qwen35.origin).toString();}
    const model=expectedGateForRole(role).model;
    return new URL("/v1/chat/completions",qualifiedGateUrls[model]).toString();
  }

  const qualifiedRuntimeContext=normalizeRuntimeContextTokens(runtimeContextTokens);
  // Independent configured-route pin: do not change legacy transport identities.
  // This binds configuration, not a claim of a live model weight digest.
  const qwenRoleGate=candidateGates.qwen35;
  const localRoleRouteBinding=personalDevelopment?crypto.createHash("sha256").update(JSON.stringify({schema:"debugai.personal-role-route/v1",...(mimoRoleStreaming?{mimo_role_streaming:true}:{}),...(dasdNativeAdvisory?{dasd_native_advisory:true,dasd_advisory_timeout_ms:dasdAdvisoryTimeoutMs}:{}),...(Object.keys(supportConfig).length?{ai_core_inference_support:supportConfig}:{}),models:Object.fromEntries(Object.keys(PERSONAL_MODEL_IDS).map(k=>[k,candidateGates[k]]))})).digest("hex"):dispatchMode==="model_gates"&&qwenRoleGate?crypto.createHash("sha256").update(JSON.stringify({
    schema:"debugai.local-role-route/v1",
    ...(coderRoleStreaming?{coder_role_streaming:true}:{}),
    profile:require("../roles.js").ROLE_EXECUTION_PROFILES.QWEN_CODER,
    coder:{origin:qualifiedGateUrls.coder,model_id:ROLES.code_scout.backend_model,runtime_context_tokens:qualifiedRuntimeContext},
    qwen35:{origin:qwenRoleGate.origin,model_id:qwenRoleGate.model_id,runtime_context_tokens:qwenRoleGate.runtime_context_tokens,max_output_tokens:qwenRoleGate.max_output_tokens}
  })).digest("hex"):null;
  if(requireRuntimeContextQualification&&qualifiedRuntimeContext===null)throw new AiCoreError("AI_CORE_RUNTIME_CONTEXT_UNQUALIFIED","DEBUG_AI_CORE_CONTEXT_TOKENS is required for qualified production execution");
  if(maxTimeoutRetries!==undefined)maxTransportTimeoutAttempts=maxTimeoutRetries;
  if(!Number.isInteger(maxTransportTimeoutAttempts)||maxTransportTimeoutAttempts<1||maxTransportTimeoutAttempts>2)throw new AiCoreError("AI_CORE_RETRY_INVALID","transport timeout attempts must be an integer between 1 and 2");
  const endpoint=commandOnly?null:new URL("/v1/chat/completions",baseUrl).toString();
  const transport=dispatcher||new Agent({headersTimeout:Math.max(timeoutMs,dasdNativeAdvisory?dasdAdvisoryTimeoutMs:timeoutMs)+5000,bodyTimeout:Math.max(timeoutMs,dasdNativeAdvisory?dasdAdvisoryTimeoutMs:timeoutMs)+5000});
  let queueTail=Promise.resolve(),queueTailRole=null,queueDepth=0,openScoutPair=null;
  const modelLanes=new Map();
  function reserveDispatch(role,options,internalMeta){
    if(parallelTeaching||twoModel||personalDevelopment){
      const model=(twoModel||personalDevelopment)?internalMeta.dispatchModel:role.startsWith("command:")||role.startsWith("chat:")?role.split(":")[1]:null;
      // Physical model, not role label, owns the queue. The teaching alias
      // shares Qwen's actual resource. Existing Gate admission still owns
      // capacity and process lifecycle; no second model worker is created.
      const lane=model==="qwen35_teaching"?"qwen35":model;
      if((personalDevelopment?!isPersonalModel(lane):!["qwen35","coder","deepseek"].includes(lane))||parallelTeaching&&!["qwen35","deepseek"].includes(lane))
        throw new AiCoreError("AI_CORE_MODEL_DISPATCH_LANE_INVALID","Unknown physical model lane");
      const prior=modelLanes.get(lane);let resolve;
      const entry={role,tail:new Promise(r=>{resolve=r;})};modelLanes.set(lane,entry);
      let released=false;return {previous:prior?.tail||Promise.resolve(),predecessorRole:prior?.role||null,release(){if(released)return;released=true;if(modelLanes.get(lane)===entry)modelLanes.delete(lane);resolve();}};
    }
    const batch=typeof options.scoutBatchId==="string"&&options.scoutBatchId.length>0&&options.scoutBatchId.length<=128?options.scoutBatchId:null;
    const eligible=scoutPairDispatch&&batch!==null&&["code_scout","causal_scout"].includes(role);
    const peer=eligible&&openScoutPair?.batch===batch&&openScoutPair.role!==role?openScoutPair:null;
    let resolveTurn;const turn=new Promise(resolve=>{resolveTurn=resolve;});
    const previous=peer?peer.previous:queueTail,predecessorRole=peer?peer.predecessorRole:queueDepth>0?queueTailRole:null;
    // The next work item still waits for BOTH Scouts to settle. A new batch,
    // same physical model, or other role cannot join a pair.
    const pair=eligible&&!peer?{batch,role,previous,predecessorRole}:null;
    queueTail=peer?Promise.all([queueTail,turn]).then(()=>undefined):turn;
    openScoutPair=pair;queueTailRole=role;queueDepth++;
    let released=false;
    function release(){
      if(released)return;released=true;
      if(openScoutPair===pair)openScoutPair=null;
      queueDepth--;if(queueDepth===0)queueTailRole=null;
      resolveTurn();
    }
    return {previous,predecessorRole,release};
  }
  async function execute(role,{system="",user="",maxTokens=1024,responseFormat="json_object",temperature=0,topP=null,topK=null,selectedSkillIds=null,skillTask=null,timeoutMsOverride=null,deadlineAt=null,toolBudgetFinalRound=null,signal=null,outputEnvelope=null,thinkingOverride=null,expectedWeightBinding=null,inferenceSupport=true}={},runtimeMeta={}){
    const roleStartedAt=Date.now(),prepareStartedAt=Date.now();
    if(signal?.aborted)throw new AiCoreError("AI_CORE_ABORTED","DebugAI role invocation cancelled before dispatch",{role,timeout_class:TIMEOUT_CLASS.EXTERNAL_ABORT,attempts:0});
    const original=ROLES[role];if(!original)throw new AiCoreError("ROLE_INVALID",`Unknown DebugAI role: ${role}`);
    const cfg=runtimeMeta.roleBackend==="coder"?{...original,backend_model:ROLES.code_scout.backend_model,thinking:ROLES.code_scout.thinking}:original;
    runtimeMeta.observe?.({phase:"PREPARE",queue_wait_ms:runtimeMeta.queueWaitMs??0});
    const originalBudget=resolveEffectiveMaxTokens(role,maxTokens,{runtimeContextTokens:qualifiedRuntimeContext,requireRuntimeContextQualification});
    const coderCeiling=getModelOutputHardCeilingForRole("code_scout");
    const tokenBudget=runtimeMeta.roleBackend==="coder"?{...originalBudget,effective_max_tokens:Math.min(originalBudget.effective_max_tokens,coderCeiling),model_output_hard_ceiling_tokens:Math.min(originalBudget.model_output_hard_ceiling_tokens,coderCeiling),context_limited:originalBudget.context_limited||maxTokens>coderCeiling}:originalBudget;
    const effectiveMaxTokens=tokenBudget.effective_max_tokens;
    let effectiveTimeoutMs=resolveEffectiveTimeoutMs(role,timeoutMs,{timeoutMsOverride,deadlineAt,now:Date.now()});
    const preparedSystem=typeof runtimeMeta.preparedSystem==="string"&&runtimeMeta.preparedSystem?runtimeMeta.preparedSystem:null;
    const invocation=preparedSystem?null:compileInvocation(role,{task:user,skillTask,extraSystem:system,selectedSkillIds,outputEnvelope});
    const aGroupSupport=!preparedSystem&&cfg.backend_model==="mimo9b"&&inferenceSupport!==false
      ?composeMiMoInferenceSupport([{role:"user",content:String(user??"")}])
      :null;
    const effectiveSystem=preparedSystem||(!aGroupSupport?invocation.system:invocation.system+"\n\n"+aGroupSupport.system);
    const compiledPrefixHash=prefixHash(effectiveSystem);
    const wireUser=runtimeControlWireUser(user,toolBudgetFinalRound);
    const streamRole=coderRoleStreaming&&runtimeMeta.roleBackend==="coder";
    const body={model:cfg.backend_model,messages:[{role:"system",content:effectiveSystem},{role:"user",content:wireUser}],max_tokens:effectiveMaxTokens,temperature,stream:streamRole,...(streamRole?{stream_options:{include_usage:true}}:{}),cache_prompt:promptCache,response_format:responseFormat?{type:responseFormat}:undefined};if(topP!==null&&topP!==undefined){if(!Number.isFinite(topP)||topP<0||topP>1)throw new AiCoreError("AI_CORE_TOP_P_INVALID","topP must be between 0 and 1",{role,top_p:topP});body.top_p=topP;}if(topK!==null&&topK!==undefined){if(!Number.isInteger(topK)||topK<0)throw new AiCoreError("AI_CORE_TOP_K_INVALID","topK must be a nonnegative integer",{role,top_k:topK});body.top_k=topK;}
    if(thinkingOverride!==null&&!(adaptiveLocalDiagnosis&&role==="diagnoser"&&thinkingOverride===false))throw new AiCoreError("AI_CORE_THINKING_OVERRIDE_NOT_ADMITTED","Only the explicit local diagnosis candidate may request non-thinking");
    const requestedThinking=thinkingOverride??cfg.thinking;
    if(typeof requestedThinking==="boolean")body.chat_template_kwargs={enable_thinking:requestedThinking};
    const requestBody=JSON.stringify(body),requestBytesPerAttempt=Buffer.byteLength(requestBody,"utf8"),prepareMs=Date.now()-prepareStartedAt;
    const promptComposition=buildPromptComposition({system:effectiveSystem,user:wireUser,requestBody,body,metadata:{source:"ai-core-role",role,model:cfg.backend_model,selected_skill_count:Array.isArray(invocation?.selected_skill_ids)?invocation.selected_skill_ids.length:Array.isArray(selectedSkillIds)?selectedSkillIds.length:null,admitted_tool_count:Array.isArray(invocation?.admitted_tool_ids)?invocation.admitted_tool_ids.length:null,output_schema:invocation?.output_schema??null,role_contract_version:invocation?.role_contract_version??null,runtime_context_tokens:tokenBudget.runtime_context_tokens,effective_output_tokens:effectiveMaxTokens}});
    // Optional observational exact-chat-count endpoint; never modify dispatch.
    let inputShadow=null;
    if(inputTokenShadow){
      let counted=null,counterStatus=null;
      const target=resolveCounterTarget({routerUrl:baseUrl,model:cfg.backend_model,route:inputTokenShadowRoute});
      try{
        if(target){
        const headers=target.include_router_auth?{authorization:"Bearer "+apiKey,"content-type":"application/json"}:{"content-type":"application/json"};
        const counter=await fetchImpl(target.url,{
          method:"POST",headers,body:requestBody,dispatcher:transport,
          redirect:"error",signal:AbortSignal.timeout(2000)
        });
        counterStatus=Number.isInteger(counter?.status)?counter.status:null;
        if(counter?.ok===true){
          const payload=await counter.text();
          if(typeof payload==="string"&&Buffer.byteLength(payload,"utf8")<=4096){
            const count=JSON.parse(payload)?.input_tokens;
            if(Number.isSafeInteger(count)&&count>0)counted=count;
          }
        }
        }
      }catch{ /* unavailable counter remains UNKNOWN; original call still runs */ }
      inputShadow=Object.freeze({...assessInputReservation({inputTokens:counted,contextTokens:qualifiedRuntimeContext,outputTokens:effectiveMaxTokens}),counter_route:target?.route||"ROUTE_NOT_ADMITTED",counter_http_status:counterStatus});
      runtimeMeta.observe?.({phase:"INPUT_TOKEN_SHADOW",input_token_shadow:inputShadow});
    }
    let upstreamMs=0,responseBytes=0,parseValidateMs=0,admissionRetryDeadlineAt=null,admissionWaitRequestedMs=0;
    for(let attempt=1;attempt<=maxTransportTimeoutAttempts;attempt++){
      const ctl=new AbortController();let deadlineTriggered=false;
      let timer=null,externalAbortListener=null;
      let envelope=null,finishReason=null,requestDispatched=false,streamAccepted=false,firstContentMs=null,contentBytes=0;
      try{
        // A transport retry must not restart the absolute role deadline.
        // Recompute the remaining time after the previous attempt and fail
        // before making another request if the shared budget is exhausted.
        const attemptNow=Date.now();
        const attemptDeadline=admissionRetryDeadlineAt===null?deadlineAt:Math.min(Number.isFinite(deadlineAt)?deadlineAt:Infinity,admissionRetryDeadlineAt);
        effectiveTimeoutMs=resolveEffectiveTimeoutMs(role,timeoutMs,{timeoutMsOverride,deadlineAt:attemptDeadline,now:attemptNow});
        // Only a positively identified pre-inference rejection may use the existing
        // Gate's bounded admission queue. Preserve the original attempt deadline.
        admissionWaitRequestedMs=admissionRetryDeadlineAt===null?0:Math.min(30000,Math.max(0,Math.floor(effectiveTimeoutMs)-1000));
        timer=setTimeout(()=>{deadlineTriggered=true;ctl.abort();},effectiveTimeoutMs);
        if(signal){
          externalAbortListener=()=>ctl.abort();
          signal.addEventListener("abort",externalAbortListener,{once:true});
          if(signal.aborted)ctl.abort();
        }
        if(signal?.aborted)throw new AiCoreError("AI_CORE_ABORTED","DebugAI role invocation cancelled before dispatch",{role,timeout_class:TIMEOUT_CLASS.EXTERNAL_ABORT,attempts:attempt-1});
        const gateRole=runtimeMeta.roleBackend==="coder"?"code_scout":role;
        const gateIdentity=dispatchMode==="model_gates"?expectedGateForRole(gateRole):null;
        const weightHeaders={};
        if(expectedWeightBinding!==null){
          if(gateIdentity?.model!=="coder")throw new AiCoreError("INFERENCE_WEIGHT_BINDING_INVALID","Weight binding requires authenticated Coder Gate",{role});
          bindExpectedWeight(weightHeaders,expectedWeightBinding);
        }
        requestDispatched=true;
        runtimeMeta.observe?.({phase:"UPSTREAM_WAIT",dispatch_attempt:attempt,prepare_ms:prepareMs});
        const upstreamStartedAt=Date.now();let r,text;
        try{r=await fetchImpl(endpointForRole(gateRole),{method:"POST",headers:{...weightHeaders,authorization:`Bearer ${apiKey}`,"content-type":"application/json",...(dispatchMode==="model_gates"?{"X-AI-Core-Client":"debug-ai"}:{}),...(admissionWaitRequestedMs>0?{"X-AI-Core-Wait-Ms":String(admissionWaitRequestedMs)}:{})},body:requestBody,signal:ctl.signal,dispatcher:transport,...(dispatchMode==="model_gates"?{redirect:"error"}:{})});
          if(streamRole&&r.ok){
            streamAccepted=true;
            // Verify the same weight and context receipts before accepting any response bytes.
            readInferenceWeightIdentity(r,"coder",gateIdentity.expected_model_id,expectedWeightBinding);
            readLocalTokenBudget(r,effectiveMaxTokens);
            const result=await readStream(r,gateIdentity.expected_model_id,delta=>{
              if(firstContentMs===null)firstContentMs=Math.max(0,Date.now()-upstreamStartedAt);
              contentBytes+=Buffer.byteLength(delta,"utf8");
            },{includeMetrics:true,onChunk:n=>{responseBytes+=n;}});
            envelope={model:gateIdentity.expected_model_id,choices:[{message:{content:result.content},finish_reason:result.finish_reason}],usage:result.usage,timings:result.timings};
          }else text=await r.text();
        }finally{upstreamMs+=Date.now()-upstreamStartedAt;}
        if(typeof text==="string")responseBytes+=Buffer.byteLength(text,"utf8");
        if(signal?.aborted)throw new AiCoreError("AI_CORE_ABORTED","DebugAI role invocation cancelled during inference",{role,timeout_class:TIMEOUT_CLASS.EXTERNAL_ABORT,attempts:attempt});
        runtimeMeta.observe?.({phase:"RESPONSE",dispatch_attempt:attempt});
        if(!r.ok){
          const gateCode=dispatchMode==="model_gates"?reportedGateErrorCode(text):null;
          if(r.status===429&&confirmedGateAdmissionRejection(text,gateCode)&&admissionRetryDeadlineAt===null&&attempt<maxTransportTimeoutAttempts&&attemptNow+effectiveTimeoutMs-Date.now()>1000){
            admissionRetryDeadlineAt=attemptNow+effectiveTimeoutMs;
            continue;
          }
          const measured=dispatchMode==="model_gates"?reportedGateTokenBudget(text,gateCode):null;
          const upstreamTokenBudget=measured?.requested_max_tokens===effectiveMaxTokens?measured:null;
          throw new AiCoreError("AI_CORE_HTTP",`AI Core HTTP ${r.status}`,{status:r.status,dispatch_mode:dispatchMode,upstream_reported_code:gateCode,upstream_token_budget:upstreamTokenBudget,admission_wait_requested_ms:admissionWaitRequestedMs});
        }
        let weightIdentity=null;
        if(gateIdentity?.model==="coder"){
          try{weightIdentity=readInferenceWeightIdentity(r,"coder",gateIdentity.expected_model_id,expectedWeightBinding);}
          catch(error){throw new AiCoreError(error.code||"INFERENCE_WEIGHT_IDENTITY_INVALID","Invalid Coder inference identity",{role});}
        }
        const parseStartedAt=Date.now();
        try{if(!streamAccepted)envelope=JSON.parse(text);}catch{parseValidateMs+=Date.now()-parseStartedAt;throw new AiCoreError("AI_CORE_ENVELOPE","AI Core returned non-JSON envelope");}
        let localBudget=null;
        try{localBudget=readLocalTokenBudget(r,effectiveMaxTokens);}catch{throw new AiCoreError("AI_CORE_LOCAL_BUDGET_INVALID","Invalid exact local token budget receipt",{role});}
        const actualMaxTokens=localBudget?.effective_max_tokens??effectiveMaxTokens;
        const content=envelope?.choices?.[0]?.message?.content;finishReason=envelope?.choices?.[0]?.finish_reason??null;parseValidateMs+=Date.now()-parseStartedAt;
        const telemetry=Object.freeze({...makeTelemetry({queueWaitMs:runtimeMeta.queueWaitMs,prepareMs,upstreamMs,parseValidateMs,roleStartedAt,requestBytes:requestBytesPerAttempt*attempt,responseBytes,attempts:attempt,envelope,finishReason,prefix:compiledPrefixHash,promptComposition}),...(streamRole?{first_content_ms:firstContentMs,generated_content_bytes:contentBytes}: {})});
        if(String(finishReason||"").toLowerCase()==="length")throw truncationError(role,cfg,{maxTokens:actualMaxTokens,finishReason,content,envelope,telemetry});
        if(typeof content!=="string"||!content.trim()){const reasoningOnly=typeof envelope?.choices?.[0]?.message?.reasoning_content==="string"&&envelope.choices[0].message.reasoning_content.trim().length>0;throw new AiCoreError(reasoningOnly?"AI_CORE_REASONING_ONLY":"AI_CORE_EMPTY",reasoningOnly?"AI Core returned reasoning without final content":"AI Core returned empty content",{role,model:cfg.backend_model,finish_reason:finishReason,reasoning_content_present:reasoningOnly,telemetry});}
        return {provider:"llama-swap",role,alias:cfg.alias,model:cfg.backend_model,thinking:requestedThinking,content,raw:envelope,attempts:attempt,telemetry,...(weightIdentity?{weight_identity:weightIdentity}:{}),control_plane:{selected_skill_ids:invocation?[...invocation.selected_skill_ids]:[...(selectedSkillIds||[])],skill_selection_mode:invocation?invocation.skill_selection_mode:"PRECOMPILED_MEASUREMENT",role_contract_version:invocation?invocation.role_contract_version:null,output_schema:invocation?invocation.output_schema:null,guardrail_profile:invocation?invocation.guardrail_profile:null,...(aGroupSupport?{a_group_reasoning_support:{version:aGroupSupport.version,mode:aGroupSupport.mode,public_components:[...aGroupSupport.public_components]}}:{}),effective_timeout_ms:effectiveTimeoutMs,admission_wait_requested_ms:admissionWaitRequestedMs,max_tokens:actualMaxTokens,...(localBudget?{local_context_budget:localBudget}:{}),requested_max_tokens:tokenBudget.requested_max_tokens,model_output_hard_ceiling_tokens:tokenBudget.model_output_hard_ceiling_tokens,runtime_context_tokens:tokenBudget.runtime_context_tokens,runtime_output_ceiling_tokens:tokenBudget.runtime_output_ceiling_tokens,runtime_context_qualified:tokenBudget.runtime_context_qualified,context_limited:tokenBudget.context_limited||actualMaxTokens<effectiveMaxTokens,prompt_cache_requested:promptCache,...(inputTokenShadow?{input_token_shadow:inputShadow}:{}),tool_budget_final_round:toolBudgetFinalRound===true,prefix_hash:compiledPrefixHash}};
      }catch(e){
        const timeoutClass=signal?.aborted?TIMEOUT_CLASS.EXTERNAL_ABORT:classifyTimeoutError(e,{deadlineTriggered});
        const attemptsStarted=requestDispatched?attempt:attempt-1;
        const telemetry=e?.meta?.telemetry||Object.freeze({...makeTelemetry({queueWaitMs:runtimeMeta.queueWaitMs,prepareMs,upstreamMs,parseValidateMs,roleStartedAt,requestBytes:requestBytesPerAttempt*attemptsStarted,responseBytes,attempts:attemptsStarted,envelope,finishReason,prefix:compiledPrefixHash,promptComposition}),...(streamRole?{first_content_ms:firstContentMs,generated_content_bytes:contentBytes}: {})});
        if(!requestDispatched&&e instanceof AiCoreError&&e.code==="AI_CORE_BUDGET_EXHAUSTED"){
          e.meta={...e.meta,attempts:attemptsStarted,telemetry};
          throw e;
        }
        if(timeoutClass===TIMEOUT_CLASS.DEADLINE_ABORT)throw new AiCoreError("AI_CORE_TIMEOUT",`AI Core role deadline reached after ${effectiveTimeoutMs}ms`,{role,model:cfg.backend_model,timeout_ms:effectiveTimeoutMs,attempts:attempt,timeout_class:timeoutClass,retryable:false,telemetry});
        if(timeoutClass===TIMEOUT_CLASS.TRANSPORT_TIMEOUT){if(streamAccepted||attempt===maxTransportTimeoutAttempts)throw new AiCoreError("AI_CORE_TIMEOUT",`AI Core transport timeout after ${attempt} attempt(s)`,{role,model:cfg.backend_model,timeout_ms:effectiveTimeoutMs,attempts:attempt,timeout_class:timeoutClass,retryable:false,telemetry});continue;}
        if(timeoutClass===TIMEOUT_CLASS.EXTERNAL_ABORT)throw new AiCoreError("AI_CORE_ABORTED","AI Core request aborted outside the role deadline",{role,model:cfg.backend_model,attempts:attempt,timeout_class:timeoutClass,retryable:false,telemetry});
        if(streamAccepted&&!(e instanceof AiCoreError))throw new AiCoreError("AI_CORE_ROLE_STREAM_INVALID","Coder stream did not complete with verified framing and identity",{role,retryable:false,telemetry});
        throw attachTelemetry(e,telemetry);
      }finally{clearTimeout(timer);if(externalAbortListener)signal?.removeEventListener("abort",externalAbortListener);}
    }
    throw new AiCoreError("AI_CORE_TIMEOUT","AI Core transport timeout retry loop exhausted",{role,model:cfg.backend_model,timeout_ms:effectiveTimeoutMs,attempts:maxTransportTimeoutAttempts,timeout_class:TIMEOUT_CLASS.TRANSPORT_TIMEOUT,retryable:false});
  }
  async function queuedCall(role,options={},internalMeta={}){
    const invocationId=`inv_${crypto.randomBytes(12).toString("hex")}`;
    const invocationStartedAt=Date.now();let progress={phase:"QUEUE",dispatch_attempt:0},lastProgressAt=invocationStartedAt;
    const resourceStart=typeof options.onProgress==="function"?sampleNodeProcessResources():null;
    const observe=(change={})=>{
      if(change.phase&&change.phase!==progress.phase)lastProgressAt=Date.now();
      progress={...progress,...change};
      const now=Date.now();
      if(typeof options.onProgress==="function")options.onProgress({schema:"debugai.ai-invocation/v1",invocation_id:invocationId,role,model:internalMeta.selectedModel||ROLES[role]?.backend_model||null,...progress,queue_wait_ms:progress.phase==="QUEUE"?now-invocationStartedAt:progress.queue_wait_ms??null,event_kind:change.event_kind||"PROGRESS",started_at:invocationStartedAt,last_progress_at:lastProgressAt,last_observed_at:now,elapsed_ms:now-invocationStartedAt,phase_elapsed_ms:now-lastProgressAt,upstream_wait_ms:progress.phase==="UPSTREAM_WAIT"?now-lastProgressAt:null,backend_phase:null,continuation_assessment:["SUCCEEDED","FAILED"].includes(progress.phase)?"TERMINAL":now-lastProgressAt>=120000?"REVIEW_CONTINUATION":now-lastProgressAt>=60000?"OBSERVE_WAIT":"CONTINUE",backend_progress:"UNKNOWN"});
    };
    // Observation is not a new deadline or proof that generation made progress.
    // Keep the existing queue/model deadlines and dispatch serialization intact.
    observe();
    const heartbeat=typeof options.onProgress==="function"?setInterval(()=>{
      try{observe({event_kind:"HEARTBEAT"});}catch{console.error("DebugAI AI observation write failed");}
    },observationIntervalMs):null;
    heartbeat?.unref?.();
    try{
      const out=await queuedExecution(role,options,{...internalMeta,observe});
      observe({phase:"SUCCEEDED",telemetry:out.telemetry,dispatch_attempt:out.attempts,node_process_resources:resourceStart?nodeProcessResourceObservation(resourceStart,sampleNodeProcessResources()):null});
      return out;
    }catch(error){
      observe({phase:"FAILED",failure_code:String(error?.code||"AI_CORE_ERROR"),timeout_class:error?.meta?.timeout_class||null,completion_kind:typeof error?.meta?.completion_kind==="string"?error.meta.completion_kind:null,upstream_http_status:Number.isInteger(error?.meta?.status)?error.meta.status:null,upstream_reported_code:error?.meta?.upstream_reported_code||null,upstream_token_budget:error?.meta?.upstream_token_budget||null,...(error?.meta?.upstream_context_refusal?{upstream_context_refusal:error.meta.upstream_context_refusal}:{}),upstream_generation_recovery:error?.meta?.upstream_generation_recovery||null,upstream_terminal_failure:error?.meta?.upstream_terminal_failure||null,dispatch_started:error?.meta?.dispatch_started,retryable:error?.meta?.retryable,outcome_unknown:error?.outcome_unknown===true||error?.meta?.outcome_unknown===true,dispatch_mode:error?.meta?.dispatch_mode||dispatchMode,telemetry:error?.meta?.telemetry||null,dispatch_attempt:error?.meta?.attempts??progress.dispatch_attempt,node_process_resources:resourceStart?nodeProcessResourceObservation(resourceStart,sampleNodeProcessResources()):null});
      throw error;
    }finally{if(heartbeat)clearInterval(heartbeat);}
  }
  async function queuedExecution(role,options={},internalMeta={}){
    if(options.signal!=null&&(typeof options.signal.aborted!=="boolean"||typeof options.signal.addEventListener!=="function"||typeof options.signal.removeEventListener!=="function"))
      throw new AiCoreError("AI_CORE_SIGNAL_INVALID","signal must be an AbortSignal",{role});
    const queuedAt=Date.now(),{previous,predecessorRole,release}=reserveDispatch(role,options,internalMeta);
    internalMeta.observe?.({phase:"QUEUE",queue_predecessor_role:predecessorRole});
    const queueTimeoutMs=options.queueTimeoutMs===null||options.queueTimeoutMs===undefined?null:Number(options.queueTimeoutMs);
    if(queueTimeoutMs!==null&&(!Number.isFinite(queueTimeoutMs)||queueTimeoutMs<=0)){previous.finally(release);throw new AiCoreError("AI_CORE_QUEUE_TIMEOUT_INVALID","queueTimeoutMs must be a positive finite number",{role,queue_timeout_ms:options.queueTimeoutMs});}
    let queueTimer=null,queueAbortListener=null;
    const cancelled=()=>new AiCoreError("AI_CORE_ABORTED","DebugAI role invocation cancelled while queued",{role,timeout_class:TIMEOUT_CLASS.EXTERNAL_ABORT,attempts:0});
    const queueReady=options.signal?Promise.race([previous,new Promise((_,reject)=>{
      queueAbortListener=()=>reject(cancelled());
      options.signal.addEventListener("abort",queueAbortListener,{once:true});
      if(options.signal.aborted)queueAbortListener();
    })]):previous;
    try{
      if(queueTimeoutMs===null)await queueReady;
      else await Promise.race([queueReady,new Promise((_,reject)=>{queueTimer=setTimeout(()=>reject(new AiCoreError("AI_CORE_QUEUE_TIMEOUT",`AI Core queue wait exceeded ${Math.floor(queueTimeoutMs)}ms for ${role}`,{role,timeout_ms:Math.floor(queueTimeoutMs),timeout_class:TIMEOUT_CLASS.QUEUE_TIMEOUT,retryable:false,telemetry:makeTelemetry({queueWaitMs:Date.now()-queuedAt})})),Math.floor(queueTimeoutMs));})]);
    }catch(error){
      if(queueTimer)clearTimeout(queueTimer);
      if(queueAbortListener)options.signal?.removeEventListener("abort",queueAbortListener);
      previous.finally(release);
      throw error;
    }
    if(queueTimer)clearTimeout(queueTimer);
    if(queueAbortListener)options.signal?.removeEventListener("abort",queueAbortListener);
    if(options.signal?.aborted){previous.finally(release);throw cancelled();}
    const queueWaitMs=Date.now()-queuedAt;
    const executeOptions=options.excludeQueueFromDeadline===true&&Number.isFinite(options.deadlineAt)?{...options,deadlineAt:Number(options.deadlineAt)+queueWaitMs}:options;
    try{return await (internalMeta.executeCandidate||execute)(role,executeOptions,{queueWaitMs,...internalMeta});}finally{release();}
  }
  async function preflightRoleGate(role,{probeTimeoutMs=3000,physicalModel=null}={}){
    const selected=twoModel?require("../roles.js").executionModelForRole(role,"QWEN_CODER"):null;
    const physical=personalDevelopment?(physicalModel??executionModelForRole(role,"PERSONAL_DEVELOPMENT")):null;
    if(personalDevelopment&&!isPersonalModel(physical))throw new AiCoreError("PERSONAL_MODEL_NOT_CONFIGURED","Unknown personal model");
    const expected=personalDevelopment?{model:physical,expected_model_id:candidateGates[physical].model_id}:selected==="qwen35"?{model:"qwen35",expected_model_id:candidateGates.qwen35.model_id}:selected==="coder"?expectedGateForRole("code_scout"):expectedGateForRole(role);
    if(!qualifiedGateUrls)throw new AiCoreError("AI_CORE_GATE_UNCONFIGURED","Per-model Gate preflight is not configured");
    if(!Number.isSafeInteger(probeTimeoutMs)||probeTimeoutMs<100||probeTimeoutMs>10000)
      throw new AiCoreError("AI_CORE_GATE_TIMEOUT_INVALID","Gate preflight timeout must be 100..10000ms");
    const url=new URL("/v1/models",personalDevelopment?candidateGates[physical].origin:expected.model==="qwen35"?candidateGates.qwen35.origin:qualifiedGateUrls[expected.model]).toString();
    const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),probeTimeoutMs);
    timer.unref?.();
    let response;
    try{
      response=await fetchImpl(url,{method:"GET",headers:{Authorization:`Bearer ${apiKey}`,Accept:"application/json"},signal:ctl.signal,dispatcher:transport,redirect:"error"});
      if(!response||response.ok!==true||response.status!==200)
        throw new AiCoreError("AI_CORE_GATE_HTTP","Authenticated Gate model inspection failed",{status:response?.status??null,role});
      const declaredLength=Number(response.headers?.get?.("content-length"));
      if(Number.isFinite(declaredLength)&&declaredLength>16384)
        throw new AiCoreError("AI_CORE_GATE_BODY_INVALID","Gate identity reply exceeds bounded size",{role});
      const text=await response.text();
      if(typeof text!=="string"||text.length>16384)
        throw new AiCoreError("AI_CORE_GATE_BODY_INVALID","Gate identity reply invalid",{role});
      let data;
      try{data=JSON.parse(text);}catch{throw new AiCoreError("AI_CORE_GATE_BODY_INVALID","Gate identity reply not valid JSON",{role});}
      const advertised=data?.data;
      if(data?.object!=="list"||!Array.isArray(advertised)||advertised.length!==1||
         advertised[0]?.object!=="model"||typeof advertised[0]?.id!=="string")
        throw new AiCoreError("AI_CORE_GATE_BODY_INVALID","Expected exactly one model from the model-specific Gate",{role});
      if(advertised[0].id!==expected.expected_model_id)
        throw new AiCoreError("AI_CORE_GATE_MODEL_MISMATCH","Authenticated Gate advertises a different model",{role,model:expected.model});
      return Object.freeze({schema:"debugai.ai-core-gate-preflight/v1",role,model:expected.model,
        identity:"MATCH",inference_qualified:false,lifecycle_qualified:false});
    }catch(error){
      if(error instanceof AiCoreError)throw error;
      if(ctl.signal.aborted)throw new AiCoreError("AI_CORE_GATE_PREFLIGHT_TIMEOUT","Model Gate identity preflight timed out",{role});
      throw new AiCoreError("AI_CORE_GATE_UNREACHABLE","Model Gate preflight transport failed",{role});
    }finally{clearTimeout(timer);}
  }
  // Model Gate deployment uses four physical models, not six resident roles.
  // This is authenticated identity checking only; it does not prove Stage B is live.
  async function preflightConfiguredGates({probeTimeoutMs=3000}={}){
    if(dispatchMode!=="model_gates")
      throw new AiCoreError("AI_CORE_GATE_PREFLIGHT_MODE_INVALID","Model Gate startup verification is opt-in only");
    const roles=twoModel?["code_scout","diagnoser"]:["code_scout","causal_scout","researcher","local_reviewer"];
    const checks=[];
    if(personalDevelopment){for(const physicalModel of Object.keys(PERSONAL_MODEL_IDS))checks.push(await preflightRoleGate(null,{probeTimeoutMs,physicalModel}));}
    else for(const role of roles)checks.push(await preflightRoleGate(role,{probeTimeoutMs}));
    return Object.freeze({schema:"debugai.ai-core-gates-preflight/v1",
      models:Object.freeze(checks.map(({model})=>model)),identity:"MATCH",
      inference_qualified:false,lifecycle_qualified:false});
  }
  async function readWeightStatus(model="qwen35",{signal,timeout=15000}={}){
    const spec=model==="qwen35"?candidateGates.qwen35:model==="coder"&&qualifiedGateUrls?.coder?{origin:qualifiedGateUrls.coder,model_id:expectedGateForRole("code_scout").expected_model_id}:null;
    if(!spec||!["qwen35","coder"].includes(model))throw new AiCoreError("CORE_WEIGHT_GATE_UNCONFIGURED","Existing model Gate is not configured");
    if(!Number.isSafeInteger(timeout)||timeout<1||timeout>30000)throw new AiCoreError("CORE_WEIGHT_TIMEOUT_INVALID","Invalid weight readback timeout");
    const deadline=AbortSignal.timeout(timeout),abort=signal?AbortSignal.any([signal,deadline]):deadline;
    const response=await fetchImpl(spec.origin+"/internal/adapter/status",{method:"GET",headers:{authorization:"Bearer "+apiKey},dispatcher:transport,signal:abort,redirect:"error"});
    if(!response?.ok||response.status!==200){await response?.body?.cancel?.();throw new AiCoreError("CORE_WEIGHT_READBACK_UNAVAILABLE","AI Core weight receipt readback unavailable",{status:response?.status??null});}
    const chunks=[];let size=0;
    if(!response.body)throw new AiCoreError("CORE_WEIGHT_READBACK_INVALID","Missing receipt response");
    for await(const part of response.body){const b=Buffer.from(part);size+=b.length;if(size>32768)throw new AiCoreError("CORE_WEIGHT_READBACK_INVALID","Receipt response too large");chunks.push(b);}
    const value=JSON.parse(Buffer.concat(chunks).toString("utf8"));
    return require("../command-module/teaching-weight-registry.js").interpretCoreWeightStatus(value,model,spec.model_id);
  }
  async function readTeacherCoverage(needDigest,options={}){
    return readCoreTeacherCoverage({spec:candidateGates.deepseek,needDigest,fetchImpl,apiKey,transport,signal:options.signal,timeoutMs:options.timeoutMs??15000});
  }
  async function readTeacherReceipt(effectId,options={}){
    return readCoreTeacherReceipt({spec:candidateGates.deepseek,effectId,fetchImpl,apiKey,transport,signal:options.signal,timeoutMs:options.timeoutMs??15000});
  }
  function commandModelStatus(){return Object.freeze({configured_models:Object.freeze(Object.keys(candidateGates)),inference_qualified:false,external_qualification_enabled:commandExternalQualification});}
  async function callCommandModel(model,options={}){
    if(options.aiCoreInference!==undefined||options.aiCoreCove!==undefined||options.aiCoreReflection!==undefined||options.aiCoreContinuation!==undefined)throw new AiCoreError("AI_CORE_INFERENCE_SUPPORT_CALLER_OVERRIDE","Inference support is owner configuration bound");
    if(options.mimoRoleStreaming!==undefined)throw new AiCoreError("COMMAND_MIMO_ROLE_STREAM_INVALID","MiMo role streaming is configuration-bound, not a command option");
    if(options.dasdNativeAdvisory!==undefined)throw new AiCoreError("COMMAND_DASD_NATIVE_ADVISORY_INVALID","DASD native advisory is configuration-bound, not a command option");
    const useNativeDasd=dasdNativeAdvisory&&model==="dasd4b"&&options.outputEnvelope===require("../command-module/index.js").PERSONAL_ADVISORY_ENVELOPE;
    if(personalDevelopment&&model==="dasd4b"&&options.outputEnvelope!==require("../command-module/index.js").PERSONAL_ADVISORY_ENVELOPE)throw new AiCoreError("COMMAND_DASD_NATIVE_ADVISORY_INVALID","DASD command admission is advisory only");
    if(useNativeDasd)options={...options,dasdNativeAdvisory:true};
    if(Object.hasOwn(supportConfig,model)){if(options.dataClass!=="LOCAL_ONLY")throw new AiCoreError("AI_CORE_INFERENCE_SUPPORT_CONFIG_INVALID","Only local inference is admitted");options={...options,aiCoreInference:supportFor(supportConfig,model,useNativeDasd?"advisory":"command",{thinkingOverride:options.thinkingOverride,reasoningBudgetTokens:options.reasoningBudgetTokens})};}
    const spec=Object.prototype.hasOwnProperty.call(candidateGates,model)?candidateGates[model]:null;
    let requestOptions=options;
    if(Object.hasOwn(supportConfig,model))requestOptions={...requestOptions,aiCoreInference:supportFor(supportConfig,model,"command",{thinkingOverride:options.thinkingOverride,reasoningBudgetTokens:options.reasoningBudgetTokens})};
    validateCommandModelRequest(model,spec,requestOptions,commandExternalQualification);
    if(personalDevelopment&&isPersonalModel(model)&&requestOptions.dataClass==="LOCAL_ONLY")requestOptions={...requestOptions,system:personalMasterSystem(requestOptions.system)};
    const remaining=requestOptions.deadlineAt-Date.now();
    if(remaining<=0)throw new AiCoreError("COMMAND_DEADLINE_EXPIRED","Candidate deadline expired before queue");
    // The existing queue and same Core admission own all model calls. A
    // candidate never joins the Scout pair or receives a fresh turn deadline.
    return queuedExecution("command:"+model,{...options,queueTimeoutMs:remaining,excludeQueueFromDeadline:false,scoutBatchId:null},{
      dispatchModel:model,executeCandidate:(_role,opts,meta)=>executeCommandModel({model,spec,options:personalDevelopment?{...opts,promptCache:typeof opts.promptCache==="boolean"?opts.promptCache:promptCache}:opts,fetchImpl,apiKey,transport,timeoutMs:useNativeDasd?dasdAdvisoryTimeoutMs:timeoutMs,externalQualification:commandExternalQualification,queueWaitMs:meta.queueWaitMs})
    });
  }
  function chatModelSpec(model){
    if(personalDevelopment)return isPersonalModel(model)&&model!=="dasd4b"?candidateGates[model]:null;
    if(model==="qwen35")return candidateGates.qwen35;
    if(model==="coder"&&twoModel&&qualifiedRuntimeContext!==null)return {origin:qualifiedGateUrls.coder,model_id:ROLES.code_scout.backend_model,runtime_context_tokens:qualifiedRuntimeContext,max_output_tokens:Math.min(getModelOutputHardCeilingForRole("code_scout"),qualifiedRuntimeContext-OUTPUT_HEADROOM_TOKENS)};
    return null;
  }
  function chatModelStatus(){return {configured_models:(personalDevelopment?Object.keys(PERSONAL_MODEL_IDS):["qwen35","coder"]).filter(model=>Boolean(chatModelSpec(model)))};}
  async function callChatModel(options={}){
    if(options.aiCoreInference!==undefined||options.aiCoreCove!==undefined||options.aiCoreReflection!==undefined||options.aiCoreContinuation!==undefined)throw new AiCoreError("AI_CORE_INFERENCE_SUPPORT_CALLER_OVERRIDE","Inference support is owner configuration bound");
    const model=options.model??(personalDevelopment?PERSONAL_PLANNER:"qwen35"),spec=chatModelSpec(model);
    if(personalDevelopment&&model==="dasd4b")throw new AiCoreError("CHAT_DASD_ADVISORY_ONLY","Use the existing advisory Work route");
    if(Object.hasOwn(supportConfig,model)){
      // Explicit caller intent must travel with the owner reserve. Never
      // reinterpret an explicitly requested ceiling as Core's automatic plan.
      const thinkingOverride=Number.isSafeInteger(options.reasoningBudgetTokens)&&options.reasoningBudgetTokens>0&&options.thinkingOverride===undefined?true:options.thinkingOverride;
      options={...options,thinkingOverride,promptCache,aiCoreInference:supportFor(supportConfig,model,"chat",{thinkingOverride,reasoningBudgetTokens:options.reasoningBudgetTokens})};
    }
    validateChat(spec,options,model);
    return queuedExecution("chat:"+model,{...options,queueTimeoutMs:options.deadlineAt-Date.now(),excludeQueueFromDeadline:false,scoutBatchId:null},{dispatchModel:model,executeCandidate:(_role,opts,meta)=>executeChat({spec,model,options:opts,fetchImpl,apiKey,transport,timeoutMs,queueWaitMs:meta.queueWaitMs})});
  }
  // Internal caller only: the existing authenticated Work owner must provide
  // its dispatchBudget callback. No public chat option, automatic extra call,
  // new role, new state owner, or verification-as-approval.
  async function callCoreReasoningPhase({question,draft,maxTokens,reasoningBudgetTokens,deadlineAt,signal,dispatchBudget,budgetMode="explicit",phase,critique}={}){
    const model="mimo9b",spec=chatModelSpec(model);
    if(!Object.hasOwn(supportConfig,model)||typeof dispatchBudget!=="function")throw new AiCoreError("AI_CORE_INFERENCE_COVE_NOT_ADMITTED","Existing qualified Core and Run budget owner required");
    if(!["explicit","auto"].includes(budgetMode)||(phase==="independent_cove"&&budgetMode!=="explicit")||(budgetMode==="auto"&&reasoningBudgetTokens!==undefined)||
      (reasoningBudgetTokens!==undefined&&(!Number.isSafeInteger(reasoningBudgetTokens)||reasoningBudgetTokens<0)))throw new AiCoreError("AI_CORE_INFERENCE_COVE_INPUT_INVALID","Invalid explicit inference request");
    const aiCoreInference=Object.freeze({schema:require("./core-inference-support.js").SCHEMA,purpose:phase,budget_mode:budgetMode,answer_reserve_tokens:supportConfig[model].answer_reserve_tokens});
    const envelope=phase==="independent_cove"?{aiCoreCove:coveEnvelope(question,draft)}:{aiCoreReflection:reflectionEnvelope(question,draft,phase,critique)};
    const options={messages:[{role:"user",content:question}],maxTokens,deadlineAt,signal,thinkingOverride:true,reasoningBudgetTokens,aiCoreInference,...envelope,promptCache:false,dispatchBudget};
    validateChat(spec,options,model);require("./core-inference-support.js").validateSupportRequest(aiCoreInference,model,maxTokens);
    return queuedExecution("chat:"+model,{...options,queueTimeoutMs:deadlineAt-Date.now(),excludeQueueFromDeadline:false,scoutBatchId:null},{dispatchModel:model,executeCandidate:(_role,opts,meta)=>executeChat({spec,model,options:opts,fetchImpl,apiKey,transport,timeoutMs,queueWaitMs:meta.queueWaitMs})});
  }
  function coreReasoningOwnerLimits(){
    const spec=chatModelSpec("mimo9b"),support=supportConfig.mimo9b;
    if(!personalDevelopment||!spec||!support||!Number.isSafeInteger(spec.max_output_tokens)||
       !Number.isSafeInteger(support.answer_reserve_tokens)||support.answer_reserve_tokens>=spec.max_output_tokens)return null;
    return Object.freeze({max_output_tokens:spec.max_output_tokens,answer_reserve_tokens:support.answer_reserve_tokens});
  }
  async function callCoreIndependentCove(options={}){return callCoreReasoningPhase({...options,phase:"independent_cove"});}
  async function callCoreReflection(options={}){if(!["self_check","revision"].includes(options.phase))throw new AiCoreError("AI_CORE_INFERENCE_REFLECTION_INPUT_INVALID","Explicit reflection phase required");return callCoreReasoningPhase(options);}
  // Explicit continuation is available only to the existing internal Run
  // owner. This port does not choose compaction, replay or a new budget.
  async function callCoreContinuation({messages,continuationUser,replacements=[],maxTokens,reasoningBudgetTokens,thinkingOverride,deadlineAt,signal,dispatchBudget}={}){
    const model="mimo9b",spec=chatModelSpec(model);
    if(!Object.hasOwn(supportConfig,model)||typeof dispatchBudget!=="function")throw new AiCoreError("AI_CORE_CONTINUATION_NOT_ADMITTED","Existing qualified Core and Run budget owner required");
    if(reasoningBudgetTokens!==undefined&&(!Number.isSafeInteger(reasoningBudgetTokens)||reasoningBudgetTokens<0))throw new AiCoreError("AI_CORE_CONTINUATION_INPUT_INVALID","Invalid explicit inference budget");
    const bound=require("./core-continuation.js").continuationEnvelope(messages,continuationUser,replacements);
    const aiCoreInference=Object.freeze({schema:require("./core-inference-support.js").SCHEMA,purpose:"model_local_continuation",budget_mode:"explicit",answer_reserve_tokens:supportConfig[model].answer_reserve_tokens});
    const options={messages:bound.messages,aiCoreContinuation:bound.envelope,maxTokens,deadlineAt,signal,thinkingOverride,reasoningBudgetTokens,aiCoreInference,promptCache:false,dispatchBudget};
    validateChat(spec,options,model);require("./core-inference-support.js").validateSupportRequest(aiCoreInference,model,maxTokens);
    return queuedExecution("chat:"+model,{...options,queueTimeoutMs:deadlineAt-Date.now(),excludeQueueFromDeadline:false,scoutBatchId:null},{dispatchModel:model,executeCandidate:(_role,opts,meta)=>executeChat({spec,model,options:opts,fetchImpl,apiKey,transport,timeoutMs,queueWaitMs:meta.queueWaitMs})});
  }
  async function call(role,options={}){if(commandOnly)throw new AiCoreError("COMMAND_ONLY_ROLE_NOT_ADMITTED","Standalone command mode does not call specialist models");if(personalDevelopment)return callRoleModel(role,executionModelForRole(role,"PERSONAL_DEVELOPMENT"),options);if(twoModel)return callRoleModel(role,require("../roles.js").executionModelForRole(role,"QWEN_CODER"),options);return queuedCall(role,options);}
  // Opt-in role routing: same role compiler, shared queue and evidence contracts.
  async function callRoleModel(role,model,options={}){
    if(options.aiCoreInference!==undefined||options.aiCoreCove!==undefined||options.aiCoreReflection!==undefined||options.aiCoreContinuation!==undefined)throw new AiCoreError("AI_CORE_INFERENCE_SUPPORT_CALLER_OVERRIDE","Inference support is owner configuration bound");
    if(options.mimoRoleStreaming!==undefined)throw new AiCoreError("COMMAND_MIMO_ROLE_STREAM_INVALID","MiMo role streaming is configuration-bound, not a role option");
    if(!Object.hasOwn(ROLES,role))throw new AiCoreError("ROLE_INVALID","Unknown role");
    if(personalDevelopment&&(model==="dasd4b"||(role==="local_reviewer"&&model!=="qwen38")))throw new AiCoreError("ROLE_MODEL_NOT_ADMITTED","DASD is advisory only; independent personal review requires Qwen");
    if(model==="legacy"){if(twoModel||personalDevelopment)throw new AiCoreError("LEGACY_ROLE_PROFILE_RETIRED","Use a new QWEN_CODER run; do not alter historical execution binding");return call(role,options);}
    if(dispatchMode!=="model_gates")throw new AiCoreError("ROLE_MODEL_ROUTE_NOT_ADMITTED","Role switching requires existing model Gates");
    if(personalDevelopment&&!isPersonalModel(model))throw new AiCoreError("ROLE_MODEL_NOT_ADMITTED","Only configured personal models are admitted");
    if(model==="coder"){
      return queuedCall(role,{...options,scoutBatchId:null},{dispatchModel:"coder",roleBackend:"coder",selectedModel:ROLES.code_scout.backend_model});
    }
    if((personalDevelopment?!isPersonalModel(model):!["qwen35","qwen35_teaching"].includes(model))||!candidateGates[model])
      throw new AiCoreError("ROLE_MODEL_NOT_ADMITTED","Only configured local role models are admitted");
    const spec=candidateGates[model];
    if(isPersonalModel(model)&&options.reasoningBudgetTokens!==undefined&&!Object.hasOwn(supportConfig,model))
      throw new AiCoreError("COMMAND_REASONING_BUDGET_INVALID","An explicit personal reasoning budget requires the Core owner reserve");
    return queuedCall(role,{...options,scoutBatchId:null},{
      dispatchModel:model,selectedModel:spec.model_id,
      executeCandidate:async(id,opts,meta)=>{
        const ownerSupport=Object.hasOwn(supportConfig,model),requestedMaxTokens=opts.maxTokens??1024;

        // Internal role callers may carry the historical role ceiling. The
        // physical Gate declaration is the only transport cap here; Core
        // still owns actual context, thinking, reserve and native settings.
        if(ownerSupport&&(!Number.isSafeInteger(requestedMaxTokens)||requestedMaxTokens<1))throw new AiCoreError("COMMAND_GATE_BUDGET_INVALID","Invalid role output ceiling");
        const budget=ownerSupport?{requested_max_tokens:requestedMaxTokens,effective_max_tokens:Math.min(requestedMaxTokens,spec.max_output_tokens)}:resolveEffectiveMaxTokens(id,requestedMaxTokens,{runtimeContextTokens:spec.runtime_context_tokens,requireRuntimeContextQualification:true,...(personalDevelopment?{physicalModelSpec:spec}:{})});
        if((opts.responseFormat!==undefined&&opts.responseFormat!=="json_object")||(opts.temperature!==undefined&&opts.temperature!==0)||opts.topP!=null||opts.topK!=null||(opts.thinkingOverride!==undefined&&typeof opts.thinkingOverride!=="boolean"))throw new AiCoreError("ROLE_MODEL_OPTIONS_NOT_QUALIFIED","Candidate Gate does not support requested role options");
        const invocation=compileInvocation(id,{task:opts.user??"",skillTask:opts.skillTask??null,extraSystem:opts.system??"",selectedSkillIds:opts.selectedSkillIds??null,availableTools:opts.availableTools??null,outputEnvelope:opts.outputEnvelope??null,scoutPageFinal:personalDevelopment&&id==="code_scout"&&opts.scoutPageFinal===true,personalDevelopment,workItemEvidenceTools:opts.workItemEvidenceTools,schemaBoundWorkItem:personalDevelopment&&opts.outputEnvelope===require("../control/invocation-compiler.js").WORK_ITEM_ENVELOPE,schemaBoundRoleOutput:personalDevelopment&&((opts.outputEnvelope==null&&["code_scout","local_reviewer"].includes(id))||(opts.outputEnvelope===require("../control/invocation-compiler.js").WORK_ITEM_ENVELOPE&&(id==="code_scout"&&opts.scoutWorkItem===true||id==="local_reviewer"&&opts.reviewEvidenceIds!==undefined)))});
        const researchKnowledgeExact=opts.researchKnowledgeExact===true&&personalDevelopment&&id==="researcher"&&opts.outputEnvelope===require("../control/invocation-compiler.js").SCOUT_ACQUIRE_ENVELOPE&&invocation.admitted_tool_ids?.includes("knowledge.search");
        if(opts.researchKnowledgeExact!==undefined&&!researchKnowledgeExact)throw new AiCoreError("RESEARCH_KB_EXACT_NOT_ADMITTED","Exact KB schema requires the admitted Researcher tool and acquisition contract");
        const aGroupSupport=!ownerSupport&&model==="mimo9b"?composeMiMoInferenceSupport([{role:"user",content:String(opts.user??"")}]):null;
        const roleSystem=aGroupSupport?`${invocation.system}\n\n${aGroupSupport.system}`:invocation.system;
        const maxTokens=Math.min(budget.effective_max_tokens,spec.max_output_tokens);
        // Do not silently shrink a caller's explicit thinking allocation to
        // make a previously invalid above-Gate request admissible.
        if(ownerSupport&&requestedMaxTokens>maxTokens&&Number.isSafeInteger(opts.reasoningBudgetTokens)&&opts.reasoningBudgetTokens>maxTokens-supportConfig[model].answer_reserve_tokens)throw new AiCoreError("COMMAND_REASONING_BUDGET_INVALID","Explicit reasoning plus answer reserve exceeds physical Gate transport ceiling");
        const effectivePromptCache=typeof opts.promptCache==="boolean"?opts.promptCache:promptCache;
        const effectiveThinkingOverride=Object.hasOwn(supportConfig,model)?(opts.thinkingOverride===undefined&&Number.isSafeInteger(opts.reasoningBudgetTokens)&&opts.reasoningBudgetTokens>0?true:opts.thinkingOverride):model==="mimo9b"&&opts.thinkingOverride===undefined?true:opts.thinkingOverride;
        const now=Date.now(),roleTimeoutMs=resolveEffectiveTimeoutMs(id,timeoutMs,{...opts,now});
        const deadlineAt=now+roleTimeoutMs;
        // Use only the already allocated role wall/queue budget. Cross-process
        // Gate waiting must not consume a second model's inference allowance.
        const gateAdmissionBudgetMs=personalDevelopment?Math.max(0,Math.floor(opts.excludeQueueFromDeadline===true?
          (Number.isFinite(opts.queueTimeoutMs)?opts.queueTimeoutMs-meta.queueWaitMs:0):
          (Number.isFinite(opts.deadlineAt)?opts.deadlineAt-deadlineAt:0))):0;
        meta.observe?.({phase:"UPSTREAM_WAIT",dispatch_attempt:1});
        const out=await executeCommandModel({model,spec,options:{system:roleSystem,user:runtimeControlWireUser(opts.user??"",opts.toolBudgetFinalRound),maxTokens,deadlineAt,signal:opts.signal,dispatchBudget:opts.dispatchBudget,dataClass:"LOCAL_ONLY",...(Object.hasOwn(supportConfig,model)?{aiCoreInference:supportFor(supportConfig,model,id,{thinkingOverride:effectiveThinkingOverride,reasoningBudgetTokens:opts.reasoningBudgetTokens})}:{}),...(mimoRoleStreaming&&model==="mimo9b"?{mimoRoleStreaming:true}:{}),...(opts.reasoningBudgetTokens===undefined?{}:{reasoningBudgetTokens:opts.reasoningBudgetTokens}),...(personalDevelopment?{promptCache:effectivePromptCache}:{}),thinkingOverride:effectiveThinkingOverride,expectedWeightBinding:opts.expectedWeightBinding,...(personalDevelopment&&id==="researcher"&&opts.outputEnvelope===require("../control/invocation-compiler.js").SCOUT_ACQUIRE_ENVELOPE?{researchAcquisition:true,...(researchKnowledgeExact?{researchKnowledgeExact:true}:{})}:{}),...(personalDevelopment&&id==="researcher"&&opts.researchSourceTarget!==undefined?{researchSourceTarget:opts.researchSourceTarget,...(opts.researchQuoteLineIndices===undefined?{}:{researchQuoteLineIndices:opts.researchQuoteLineIndices})}:{}),
...(personalDevelopment&&id==="researcher"&&Array.isArray(opts.researchRequirementItemIds)&&opts.researchRequirementItemIds.length?{researchRequirementItemIds:opts.researchRequirementItemIds}:{}),...(personalDevelopment&&id==="code_scout"&&opts.scoutWorkItem===true?{scoutWorkItem:true,...(opts.scoutPageFinal===true?{scoutPageFinal:true,...(opts.scoutRepairScope===undefined?{}:{scoutRepairScope:opts.scoutRepairScope})}:{})}:{}),...(personalDevelopment&&id==="local_reviewer"&&opts.reviewPositiveAllowed===false?{reviewPositiveAllowed:false}:{}),...(personalDevelopment&&id==="local_reviewer"&&opts.reviewNegativeAllowed===false?{reviewNegativeAllowed:false}:{}),...(personalDevelopment&&id==="local_reviewer"&&opts.reviewEvidenceIds!==undefined?{reviewEvidenceIds:opts.reviewEvidenceIds}:{}),...(personalDevelopment&&id==="local_reviewer"&&opts.reviewSourceScope===true?{reviewSourceScope:true}:{}),...(personalDevelopment&&id==="local_reviewer"&&opts.reviewSynthesis===true?{reviewSynthesis:true}:{}),...(personalDevelopment&&id==="local_reviewer"&&opts.reviewCitationTarget!==undefined?{reviewCitationTarget:opts.reviewCitationTarget}:{}),...(personalDevelopment&&opts.outputEnvelope===require("../control/invocation-compiler.js").WORK_ITEM_ENVELOPE?{workItemRole:id,...(opts.workItemEvidenceTools===undefined?{}:{workItemEvidenceTools:opts.workItemEvidenceTools}),...(opts.workItemStepKind==="synthesis"?{workItemStepKind:"synthesis"}:{})}:{}),...((model==="qwen35"||personalDevelopment)&&opts.outputEnvelope!=null?{outputEnvelope:opts.outputEnvelope}:personalDevelopment&&id==="code_scout"?{outputEnvelope:opts.toolBudgetFinalRound===true?PERSONAL_FINAL_CODE_SCOUT:PERSONAL_CODE_SCOUT}:personalDevelopment&&id==="local_reviewer"?{outputEnvelope:opts.toolBudgetFinalRound===true?PERSONAL_FINAL_REVIEWER:PERSONAL_REVIEWER}:personalDevelopment&&id==="patch_engineer"?{outputEnvelope:opts.toolBudgetFinalRound===true?PERSONAL_FINAL_PATCH_ENGINEER:PERSONAL_PATCH_ENGINEER}:{})},fetchImpl,apiKey,transport,timeoutMs:roleTimeoutMs,externalQualification:false,queueWaitMs:meta.queueWaitMs,gateAdmissionBudgetMs});
        const actualMaxTokens=out.local_context_budget?.effective_max_tokens??maxTokens;
        return {...out,role:id,alias:ROLES[id].alias,model:spec.model_id,thinking:out.telemetry?.ai_core_inference_support?out.telemetry.ai_core_inference_support.thinking_requested===true:effectiveThinkingOverride===true,provider:"ai-core-command-gate",attempts:1,control_plane:{selected_skill_ids:[...invocation.selected_skill_ids],skill_selection_mode:invocation.skill_selection_mode,...(invocation.admitted_tool_ids===undefined?{}:{admitted_tool_ids:[...invocation.admitted_tool_ids]}),role_contract_version:invocation.role_contract_version,output_schema:invocation.output_schema,guardrail_profile:invocation.guardrail_profile,invocation_phase:invocation.invocation_phase,...(aGroupSupport?{a_group_reasoning_support:{version:aGroupSupport.version,mode:aGroupSupport.mode,public_components:[...aGroupSupport.public_components]}}:{}),max_tokens:actualMaxTokens,...(out.local_context_budget?{local_context_budget:out.local_context_budget}:{}),requested_max_tokens:budget.requested_max_tokens,...(ownerSupport?{transport_max_tokens:maxTokens}:{}),context_limited:actualMaxTokens<budget.requested_max_tokens,...(Number.isSafeInteger(opts.reasoningBudgetTokens)&&opts.reasoningBudgetTokens>0?{reasoning_budget_application:reasoningBudgetApplicationStatus(opts.reasoningBudgetTokens,out.telemetry)}:{}),...(personalDevelopment?{master_policy_version:PERSONAL_MASTER_PROMPT_VERSION,master_policy_hash:PERSONAL_MASTER_PROMPT_HASH,prompt_cache_requested:effectivePromptCache,prefix_hash:out.telemetry?.prefix_hash??null}:{}),tool_budget_final_round:opts.toolBudgetFinalRound===true}};
      }
    });
  }
  async function callPrepared(role,{system,user="",...options}={}){if(twoModel||personalDevelopment)throw new AiCoreError("LEGACY_MEASUREMENT_PROFILE_RETIRED","Use the local Qwen measurement path");if(commandOnly)throw new AiCoreError("COMMAND_ONLY_ROLE_NOT_ADMITTED","Standalone command mode does not call specialist models");if(typeof system!=="string"||!system.trim())throw new AiCoreError("AI_CORE_PREPARED_SYSTEM_REQUIRED","Prepared benchmark system prompt is required",{role});return queuedCall(role,{...options,user},{preparedSystem:system});}
  return{endpoint,dispatch_mode:dispatchMode,active_role_profile:personalDevelopment?"PERSONAL_DEVELOPMENT":twoModel?"QWEN_CODER":null,planning_model:personalDevelopment?PERSONAL_PLANNER:"qwen35",local_thinking_max_tokens:candidateGates[personalDevelopment?PERSONAL_PLANNER:"qwen35"]?.max_output_tokens??null,...(dasdNativeAdvisory?{dasd_advisory_max_tokens:candidateGates.dasd4b.max_output_tokens,dasd_advisory_timeout_ms:dasdAdvisoryTimeoutMs}:{}),scout_pair_dispatch:scoutPairDispatch,runtime_route_binding:runtimeRouteBinding,local_role_route_binding:localRoleRouteBinding,endpointForRole,runtime_context_tokens:qualifiedRuntimeContext,runtime_context_qualified:qualifiedRuntimeContext!==null,prompt_cache_requested:promptCache,preflightRoleGate,preflightConfiguredGates,call,callRoleModel,callPrepared,commandModelStatus,callCommandModel,callChatModel,coreReasoningOwnerLimits,callCoreIndependentCove,callCoreReflection,callCoreContinuation,chatModelStatus,readWeightStatus,readTeacherReceipt,readTeacherCoverage};
}
module.exports={ROLE_ALIASES,TIMEOUT_CLASS,AiCoreError,classifyTimeoutError,isTimeoutError,resolveRoleTimeoutMs,resolveEffectiveTimeoutMs,normalizeRuntimeContextTokens,resolveEffectiveMaxTokens,finiteUsage,reasoningBudgetApplicationStatus,usageTelemetry,providerTimingTelemetry,prefixHash,truncationError,runtimeControlWireUser,sampleNodeProcessResources,nodeProcessResourceObservation,expectedGateForRole,normalizeGateUrls,resolveSkillBenchmarkEndpoint,createAiCoreAdapter};
