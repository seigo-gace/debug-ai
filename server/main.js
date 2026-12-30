"use strict";
const path=require("node:path");
const {createAiCoreAdapter}=require("./adapters/ai-core.js");
const {ownerCommandGateConfig}=require("./adapters/core-inference-support.js");
const {createEvidenceSearchAdapter}=require("./adapters/evidence-search.js");
const {createTgserverAdapter}=require("./adapters/tgserver.js");
const {selectKnowledgeOwner}=require("./control/knowledge-owner-port.js");
const {createExternalReviewAdapter}=require("./adapters/external-review.js");
const {PatchService}=require("./patch-service.js");
const {RuntimeEvidenceStore}=require("./runtime-evidence.js");
const {RunAuthority}=require("./run-authority.js");
const {RepoPolicy}=require("./repo-policy.js");
const {createWorkflow}=require("./workflow-observed.js");
const {createServer}=require("./http.js");
const {createChatHandler}=require("./chat/index.js");
const {createAccessVerifier}=require("./chat/access.js");
const http=require("node:http");
const {sourceGate}=require("./gates.js");
const {createSandboxVerificationLane}=require("./control/sandbox-verification.js");
const {horizontalRoleHooksForMode}=require("./control/role-work-item/adapter.js");
const {createDapEvidenceLane}=require("./control/dap-evidence-runtime.js");
const {GitOpsRequestService}=require("./control/gitops-request.js");
const {ServerCommandRequestService}=require("./control/server-command-request.js");
const {archiveTerminalRuns,gcArchivedTerminalRuns}=require("./control/storage-retention.js");
const {summarizeRetentionErrorClasses,formatRetentionErrorHistogram}=require("./control/retention-error-classification.js");
const {sweepPatchRetention}=require("./control/patch-retention-gc.js");
const {DurableWriterLock}=require("../orchestrator/durable-writer-lock.js");
const {DurableFileIO}=require("../orchestrator/durable-file-io.js");

// Build/CI smoke: load exactly the normal top-level dependency graph, and
// check its directly consumed callable exports before acquiring any runtime
// lock, reading configuration, opening listeners or creating clients.
if(process.argv.length===3&&process.argv[2]==="--check-imports"){
  for(const [name,value] of Object.entries({createAiCoreAdapter,ownerCommandGateConfig,createEvidenceSearchAdapter,createTgserverAdapter,selectKnowledgeOwner,createExternalReviewAdapter,PatchService,RuntimeEvidenceStore,RunAuthority,RepoPolicy,createWorkflow,createServer,createChatHandler,createAccessVerifier,sourceGate,createSandboxVerificationLane,horizontalRoleHooksForMode,createDapEvidenceLane,GitOpsRequestService,ServerCommandRequestService,archiveTerminalRuns,gcArchivedTerminalRuns,summarizeRetentionErrorClasses,formatRetentionErrorHistogram,sweepPatchRetention,DurableWriterLock,DurableFileIO})){
    if(typeof value!=="function")throw Error("STARTUP_IMPORT_INVALID:"+name);
  }
  if(typeof DurableWriterLock.acquire!=="function")throw Error("STARTUP_IMPORT_INVALID:DurableWriterLock.acquire");
  console.log("STARTUP_IMPORTS_LOADED");
  return;
}

function envInt(name,fallback,{min=1,max=Number.MAX_SAFE_INTEGER}={}){const raw=process.env[name];if(raw===undefined||raw==="")return fallback;const value=Number(raw);if(!Number.isSafeInteger(value)||value<min||value>max)throw new Error(`${name}_INVALID`);return value;}
function requiredEnvInt(name,{min=1,max=Number.MAX_SAFE_INTEGER}={}){const raw=process.env[name];if(raw===undefined||raw==="")throw new Error(`${name}_REQUIRED`);const value=Number(raw);if(!Number.isSafeInteger(value)||value<min||value>max)throw new Error(`${name}_INVALID`);return value;}

const root=process.cwd(),runtimeRoot=process.env.DEBUG_AI_RUNTIME_ROOT||path.join(root,"runtime");
const gate=sourceGate(root);if(!gate.pass)throw new Error(`SOURCE_GATE_FAILED:${gate.failures.join(",")}`);
const repoPolicy=new RepoPolicy();
const writerLock=DurableWriterLock.acquire({root:path.join(runtimeRoot,"durable")});
const durableIo=new DurableFileIO({writerLock});
const authority=new RunAuthority({runtimeRoot,repoPolicy,durableIo});
const aiCoreContextTokens=requiredEnvInt("DEBUG_AI_CORE_CONTEXT_TOKENS",{min:1001,max:1048576});
// Counter-only diagnostics are strictly opt-in. Normal startup must remain
// byte-for-byte equivalent for model dispatch when no flag is configured.
const inputTokenShadowFlag=process.env.DEBUG_AI_CORE_INPUT_TOKEN_SHADOW||"false";
if(inputTokenShadowFlag!=="true"&&inputTokenShadowFlag!=="false")throw new Error("DEBUG_AI_CORE_INPUT_TOKEN_SHADOW_INVALID");
// Explicit opt-in after AI Core's exclusive Stage B traffic ownership is verified.
// Absence preserves the current 18080 route. These URLs are not credentials or
// a second model lifecycle owner; Gate POST still requires AI Core admission.
const coreGateDispatchMode=process.env.DEBUG_AI_CORE_GATE_DISPATCH_MODE||"legacy";
// Horizontal continuation is opt-in; the legacy workflow remains default.
const recoveryHooks=horizontalRoleHooksForMode(process.env.DEBUG_AI_ROLE_EXECUTION_MODE||"legacy");
if(recoveryHooks&&coreGateDispatchMode!=="model_gates")throw new Error("DEBUG_AI_HORIZONTAL_MODEL_GATES_REQUIRED");
const personalFlag=process.env.DEBUG_AI_PERSONAL_DEVELOPMENT||"false";
if(!["true","false"].includes(personalFlag))throw new Error("PERSONAL_PROFILE_INVALID");
const personalDevelopment=personalFlag==="true";
const mimoRoleStreamingFlag=process.env.DEBUG_AI_MIMO_ROLE_STREAMING||"false";
if(!["true","false"].includes(mimoRoleStreamingFlag))throw new Error("COMMAND_MIMO_ROLE_STREAM_INVALID");
const dasdNativeAdvisoryFlag=process.env.DEBUG_AI_DASD_NATIVE_ADVISORY||"false";
if(!["true","false"].includes(dasdNativeAdvisoryFlag))throw new Error("COMMAND_DASD_NATIVE_ADVISORY_INVALID");
const dasdAdvisoryTimeoutMs=process.env.DEBUG_AI_DASD_ADVISORY_TIMEOUT_MS?requiredEnvInt("DEBUG_AI_DASD_ADVISORY_TIMEOUT_MS",{min:1000,max:3600000}):600000;
const chatGateConfig=ownerCommandGateConfig(process.env.DEBUG_AI_COMMAND_MODEL_GATES,{personalDevelopment,chatEnabled:process.env.DEBUG_AI_CHAT_ENABLED==="true"});
// Independent Qwen/Coder runtime only needs its two active models. Legacy
// standalone DebugAI keeps its historical route until its own migration.
const coreGateUrls=personalDevelopment?null:coreGateDispatchMode==="model_gates"?(chatGateConfig?.qwen35?{coder:process.env.DEBUG_AI_CORE_GATE_CODER_URL}:{
  coder:process.env.DEBUG_AI_CORE_GATE_CODER_URL,
  qwen3:process.env.DEBUG_AI_CORE_GATE_QWEN3_URL,
  granite:process.env.DEBUG_AI_CORE_GATE_GRANITE_URL,
  ministral:process.env.DEBUG_AI_CORE_GATE_MINISTRAL_URL
}):null;
const adaptiveFlag=process.env.DEBUG_AI_ADAPTIVE_LOCAL_DIAGNOSIS||"false",scoutPairFlag=process.env.DEBUG_AI_SCOUT_PAIR_COMPARISON||"false";
if(![adaptiveFlag,scoutPairFlag].every(v=>["true","false"].includes(v)))throw new Error("DEBUG_AI_PERFORMANCE_MODE_INVALID");
const adaptiveLocalDiagnosis=adaptiveFlag==="true";
let coreInferenceSupport={};
try{coreInferenceSupport=JSON.parse(process.env.DEBUG_AI_CORE_INFERENCE_SUPPORT||"{}");}
catch{throw new Error("AI_CORE_INFERENCE_SUPPORT_CONFIG_INVALID");}

const externalTeachingFlag=process.env.DEBUG_AI_COMMAND_EXTERNAL_QUALIFICATION||"false";
if(!["true","false"].includes(externalTeachingFlag))throw new Error("COMMAND_EXTERNAL_FLAG_INVALID");
// Preserve the prior chat-only teaching authority even when Personal
// Development now consumes local gates through a headless API.
const externalTeachingEnabled=externalTeachingFlag==="true"&&process.env.DEBUG_AI_CHAT_ENABLED==="true";
const studentGate=chatGateConfig?.qwen35_teaching?"qwen35_teaching":"qwen35";
const teachingBudgets=externalTeachingEnabled&&chatGateConfig?.[studentGate]&&chatGateConfig?.deepseek?{qwen35:Math.min(1024,chatGateConfig.qwen35?.max_output_tokens||chatGateConfig.qwen35_teaching.max_output_tokens),qwen35_teaching:Math.min(1024,chatGateConfig.qwen35_teaching?.max_output_tokens||1024),deepseek:Math.min(1024,chatGateConfig.deepseek.max_output_tokens)}:null;
const aiCore=createAiCoreAdapter({
  adaptiveLocalDiagnosis,scoutPairDispatch:scoutPairFlag==="true",
  runtimeContextTokens:aiCoreContextTokens,requireRuntimeContextQualification:true,
  dispatchMode:coreGateDispatchMode,modelGateBaseUrls:coreGateUrls,
  commandModelGates:chatGateConfig,commandExternalQualification:externalTeachingEnabled,personalDevelopment,mimoRoleStreaming:mimoRoleStreamingFlag==="true",dasdNativeAdvisory:dasdNativeAdvisoryFlag==="true",dasdAdvisoryTimeoutMs,coreInferenceSupport,
  inputTokenShadow:inputTokenShadowFlag==="true",
  inputTokenShadowRoute:process.env.DEBUG_AI_CORE_INPUT_TOKEN_SHADOW_ROUTE||"router"
});
if(!personalDevelopment&&!process.env.DEBUG_AI_EVIDENCE_SEARCH_URL)throw new Error("EVIDENCE_SEARCH_URL_REQUIRED");
// Lord can use its independent admitted source tools when Astera is not configured.
// A configured but invalid URL/credential still fails through the existing adapter.
const evidenceSearch=process.env.DEBUG_AI_EVIDENCE_SEARCH_URL?createEvidenceSearchAdapter():null;
if(!process.env.DEBUG_AI_TGSERVER_URL)throw new Error("TGSERVER_URL_REQUIRED");
if(!process.env.DEBUG_AI_TGSERVER_LOG_PROJECT_ID)throw new Error("TGSERVER_LOG_PROJECT_ID_REQUIRED");
if(!process.env.DEBUG_AI_TGSERVER_KB_PROJECT_ID)throw new Error("TGSERVER_KB_PROJECT_ID_REQUIRED");
const tgserver=createTgserverAdapter();
// The G-ACE KB owner is a separate authorized boundary, not the TGserver log
// adapter. Personal Development fails closed until an existing owner is
// injected; normal legacy workflows retain their historical TGserver route.
const knowledgeOwner=selectKnowledgeOwner({personalDevelopment,tgserver});
const runtimeEvidenceRetentionMs=envInt("DEBUG_AI_RUNTIME_EVIDENCE_RETENTION_MS",12*3600e3,{min:5*60e3,max:7*24*3600e3});
const runtimeEvidenceMaxBytes=envInt("DEBUG_AI_RUNTIME_EVIDENCE_MAX_BYTES",32*1024**2,{min:4*1024**2,max:1024**3});
const runtimeEvidenceRotateMs=envInt("DEBUG_AI_RUNTIME_EVIDENCE_ROTATE_MS",15*60e3,{min:60e3,max:24*3600e3});
const archiveSweepMs=envInt("DEBUG_AI_ARCHIVE_SWEEP_MS",30*60e3,{min:5*60e3,max:24*3600e3});
const archiveInitialDelayMs=envInt("DEBUG_AI_ARCHIVE_INITIAL_DELAY_MS",60e3,{min:10e3,max:60*60e3});
const archiveMaxRuns=envInt("DEBUG_AI_ARCHIVE_MAX_RUNS",4,{min:1,max:64});
const runtimeEvidence=new RuntimeEvidenceStore(runtimeRoot,{retentionMs:runtimeEvidenceRetentionMs,maxBytes:runtimeEvidenceMaxBytes});
const sandboxVerification=createSandboxVerificationLane();
const dapEvidence=createDapEvidenceLane();
if(!personalDevelopment&&!process.env.GROQ_API_KEY&&!process.env.GEMINI_API_KEY)throw new Error("EXTERNAL_REVIEW_PROVIDER_REQUIRED");
const externalReview=personalDevelopment?null:createExternalReviewAdapter();
const patchService=new PatchService({runtimeRoot,repoPolicy});
const gitOps=new GitOpsRequestService({repoPolicy});
const serverCommand=new ServerCommandRequestService({repoPolicy,defaultRepo:path.join(repoPolicy.workspaceRoot,"debug-ai")});
const autoTeachingProcessor=process.env.DEBUG_AI_CHAT_ENABLED==="true"?require("./command-module/teaching-coordinator.js").createAutoTeachingProcessor({aiCore,runtimeRoot,teachingBudgets,tgserver,localOnly:personalDevelopment}):null;
const nativeCoderFlag=process.env.DEBUG_AI_NATIVE_PYDANTIC_CODER||"false";
if(!["true","false"].includes(nativeCoderFlag))throw Error("PYDANTIC_OWNER_FLAG_INVALID");
let nativeMiMoCandidatePort=null;
if(nativeCoderFlag==="true"){
  if(!personalDevelopment||coreGateDispatchMode!=="model_gates")throw Error("PYDANTIC_OWNER_PROFILE_NOT_ADMITTED");
  const gate=require("./adapters/command-model-gate.js").normalizeCommandModelGates(chatGateConfig,{})?.mimo9b;
  const supportAPI=require("./adapters/core-inference-support.js");
  const supportConfig=supportAPI.normalizeSupportConfig(coreInferenceSupport,{personalDevelopment,gates:chatGateConfig,dasdNativeAdvisory:dasdNativeAdvisoryFlag==="true"});
  const inferenceSupport=supportAPI.supportFor(supportConfig,"mimo9b","patch_engineer",{thinkingOverride:true});
  if(!gate||!inferenceSupport)throw Error("PYDANTIC_OWNER_CORE_SUPPORT_REQUIRED");
  nativeMiMoCandidatePort=require("./control/pydantic-candidate-port.js").createPydanticCandidatePort({repoPolicy,runtimeEvidence,gate,apiKey:process.env.AI_CORE_API_KEY,inferenceSupport,scoutStreaming:mimoRoleStreamingFlag==="true"});
}
const workflow=createWorkflow({autoTeachingProcessor,aiCore,externalReview,evidenceSearch,runtimeEvidence,tgserver,knowledgeOwner,patchService,authority,repoPolicy,sandboxVerification,dapEvidence,adaptiveLocalDiagnosis,nativeMiMoCandidatePort,serverCommand,recoveryHooks});
const host=process.env.DEBUG_AI_HOST||"127.0.0.1",port=Number(process.env.DEBUG_AI_PORT||8787);
const chatEnabled=process.env.DEBUG_AI_CHAT_ENABLED==="true",chatAccess=chatEnabled&&process.env.DEBUG_AI_CHAT_AUTH_MODE==="cloudflare_access";
const chatOrigin=process.env.DEBUG_AI_CHAT_ORIGIN;
const chat=chatEnabled?createChatHandler({aiCore,runtimeRoot,workflow,repoPolicy,teachingBudgets,token:process.env.DEBUG_AI_CHAT_ACCESS_TOKEN,access:chatAccess?{origin:chatOrigin,verify:createAccessVerifier({team:process.env.DEBUG_AI_CHAT_ACCESS_TEAM,audience:process.env.DEBUG_AI_CHAT_ACCESS_AUD,ownerEmail:process.env.DEBUG_AI_CHAT_OWNER_EMAIL})}:null,serverCommand}):null;
// Only the chat handler is reachable through the public-facing origin listener;
// the main DebugAI HTTP APIs are not mounted on it. Same process/model queue.
const chatPort=chatAccess?envInt("DEBUG_AI_CHAT_PORT",18788,{min:1024,max:65535}):null;
if(chatAccess&&chatPort===port)throw new Error("CHAT_PORT_CONFLICT");
const chatServer=chatAccess?http.createServer(async(req,res)=>{try{const url=new URL(req.url,"http://chat.local");if(!await chat(req,res,url)){res.writeHead(404);res.end();}}catch{if(!res.headersSent)res.writeHead(500);res.end();}}):null;
const personalDevelopmentApi=require("./personal-development-api.js").createPersonalDevelopmentApi({aiCore,workflow,repoPolicy,authority});
if(personalDevelopmentApi&&host!=="127.0.0.1")throw Error("PERSONAL_DEVELOPMENT_LOOPBACK_REQUIRED");
const server=createServer({workflow,gitOps,githubCommand:serverCommand,serverCommand,host,port,chat:chatAccess?null:chat,personalDevelopmentApi});
let shuttingDown=false,rotationTimer=null,archiveTimer=null,archiveSweepRunning=false,autoTeachingTimer=null,autoTeachingSweepRunning=false;
function rotateRuntimeEvidence(){try{const result=runtimeEvidence.rotate();if(result.orphans_removed>0)console.warn(`DebugAI runtime cache cleanup: files=${result.files} bytes=${result.bytes} orphans_removed=${result.orphans_removed}`);}catch(error){console.error(`DebugAI runtime cache cleanup failed: ${String(error?.message||error)}`);}}
async function runArchiveSweep(){if(shuttingDown||archiveSweepRunning)return;archiveSweepRunning=true;try{const archive=await archiveTerminalRuns({authority,tgserver,maxRuns:archiveMaxRuns}),gc=gcArchivedTerminalRuns({authority,maxRuns:archiveMaxRuns}),patchGc=sweepPatchRetention({runtimeRoot,maxDeletes:archiveMaxRuns});if(archive.archived.length||archive.errors.length||gc.deleted.length||gc.resumed.length||gc.errors.length||patchGc.backup_deleted.length||patchGc.candidate_deleted.length||patchGc.errors.length){const archiveHist=archive.errors.length?formatRetentionErrorHistogram("archive_error",summarizeRetentionErrorClasses(archive.errors)):"",gcHist=gc.errors.length?formatRetentionErrorHistogram("durable_gc_error",summarizeRetentionErrorClasses(gc.errors)):"",histSuffix=[archiveHist,gcHist].filter(Boolean).join(" ");console.warn(`DebugAI retention sweep: archived=${archive.archived.length} already=${archive.already_archived.length} archive_errors=${archive.errors.length} durable_gc_deleted=${gc.deleted.length} durable_gc_resumed=${gc.resumed.length} durable_gc_errors=${gc.errors.length} patch_backup_deleted=${patchGc.backup_deleted.length} patch_candidate_deleted=${patchGc.candidate_deleted.length} patch_gc_errors=${patchGc.errors.length}${histSuffix?` ${histSuffix}`:""}`);}}catch(error){console.error(`DebugAI retention sweep failed: code=${String(error?.code||error?.name||"ERROR")}`);}finally{archiveSweepRunning=false;}}
async function runAutoTeachingSweep(){
  if(shuttingDown||autoTeachingSweepRunning||!autoTeachingProcessor||!workflow.pendingAutoTeachingCount())return;
  if(require("./command-module/teaching-coordinator.js").hasActiveUserWork({runtimeRoot}))return;
  autoTeachingSweepRunning=true;
  try{await workflow.processPendingAutoTeaching();}catch(error){console.error("AUTO teaching sweep failed: "+String(error?.code||error?.name||"ERROR"));}finally{autoTeachingSweepRunning=false;}
}
function scheduleArchiveSweep(delayMs){if(shuttingDown)return;archiveTimer=setTimeout(async()=>{await runArchiveSweep();scheduleArchiveSweep(archiveSweepMs);},delayMs);archiveTimer.unref();}
async function finishShutdown(exitCode){try{await tgserver.shutdownLogSink(1000);}catch(error){console.error(`DebugAI TGserver log flush failed during shutdown: code=${String(error?.code||error?.name||"ERROR")}`);}try{writerLock.close();}finally{process.exit(exitCode);}}
function shutdown(signal){if(shuttingDown)return;shuttingDown=true;if(rotationTimer)clearInterval(rotationTimer);if(archiveTimer)clearTimeout(archiveTimer);if(autoTeachingTimer)clearInterval(autoTeachingTimer);if(chatServer)chatServer.close();server.close(()=>{void finishShutdown(0);});setTimeout(()=>{try{writerLock.close();}finally{process.exit(1);}},5000).unref();if(signal)console.error(`DebugAI shutdown: ${signal}`);}
process.once("SIGTERM",()=>shutdown("SIGTERM"));
process.once("SIGINT",()=>shutdown("SIGINT"));
async function start(){
  // Before serving opt-in Stage B traffic, fail closed if one of the four
  // authenticated Gate model identities is missing or mismatched. This GET
  // check is not a live resident/lease/Stage B qualification.
  if(aiCore.dispatch_mode==="model_gates")await aiCore.preflightConfiguredGates();
  rotateRuntimeEvidence();tgserver.prewarmLogSink();rotationTimer=setInterval(rotateRuntimeEvidence,runtimeEvidenceRotateMs);rotationTimer.unref();const recovery=await workflow.recoverStartup();if(recovery.claimed.length||recovery.incompatible.length){const incompatibleHist=recovery.incompatible.length?formatRetentionErrorHistogram("startup_incompatible",summarizeRetentionErrorClasses(recovery.incompatible)):"";console.log(`DebugAI startup recovery: claimed=${recovery.claimed.length} incompatible=${recovery.incompatible.length}${incompatibleHist?` ${incompatibleHist}`:""}`);}if(personalDevelopmentApi)void personalDevelopmentApi.recoverPending().catch(error=>console.error("Personal development intake recovery failed",error?.code||"RECOVERY_FAILED"));if(chatServer)await new Promise((resolve,reject)=>{chatServer.once("error",reject);chatServer.listen(chatPort,"127.0.0.1",resolve);});server.listen(port,host,()=>console.log(`DebugAI listening on http://${host}:${port}; ai_core_context_tokens=${aiCoreContextTokens}; runtime-cache retention_ms=${runtimeEvidenceRetentionMs} max_bytes=${runtimeEvidenceMaxBytes} rotate_ms=${runtimeEvidenceRotateMs}; retention_sweep_ms=${archiveSweepMs} retention_max_items=${archiveMaxRuns}`));scheduleArchiveSweep(archiveInitialDelayMs);if(autoTeachingProcessor){autoTeachingTimer=setInterval(()=>void runAutoTeachingSweep(),30000);autoTeachingTimer.unref();}}
void start().catch(error=>{console.error(`DebugAI startup failed: ${String(error?.message||error)}`);try{writerLock.close();}finally{process.exitCode=1;}});
