"use strict";

const {performance}=require("node:perf_hooks");
const {fetch:undiciFetch,Agent}=require("undici");
const {ROLES}=require("../roles.js");
const {getRoleRuntimeBudget}=require("./role-runtime-budgets.js");
const {getModelOutputHardCeilingForRole}=require("./model-profiles.js");
const {resolveEffectiveMaxTokens,expectedGateForRole,normalizeGateUrls}=require("../adapters/ai-core.js");
const localReviewer=require("./skill-effect-benchmark.js");
const codeScout=require("./code-scout-skill-effect-benchmark.js");
const causalScout=require("./causal-scout-skill-effect-benchmark.js");
const researcher=require("./researcher-skill-effect-benchmark.js");
const diagnoser=require("./diagnoser-skill-effect-benchmark.js");
const patchEngineer=require("./patch-engineer-skill-effect-benchmark.js");

const {QWEN_MODEL}=require("../adapters/command-model-gate.js");
const SCHEMA="debugai.model-ab-benchmark/v1";
const AXES=Object.freeze(["thinking","temperature","top_p","top_k","max_tokens"]);
const SAMPLING_SCOPE=Object.freeze({authority:"DEBUGAI_BENCHMARK_AI_CORE_REQUEST_CONTRACT",temperature:"SUPPORTED_EXPLICIT_A_B_ONLY",top_p:"SUPPORTED_EXPLICIT_A_B_ONLY",top_k:"SUPPORTED_EXPLICIT_A_B_ONLY",production_defaults_changed:false,complete_sampling_sweep:false});
const ROLE_ORDER=Object.freeze(["code_scout","causal_scout","researcher","diagnoser","patch_engineer","local_reviewer"]);
const MODULES=Object.freeze({code_scout:codeScout,causal_scout:causalScout,researcher,diagnoser,patch_engineer:patchEngineer,local_reviewer:localReviewer});
const OFFICIAL_SAMPLING_CANDIDATES=Object.freeze({
  code_scout:Object.freeze({model:"coder//models/qwen2.5-coder-7b-instruct-q4_k_m.gguf",temperature:0.7,top_p:0.8,top_k:20,authority:"Qwen2.5-Coder-7B-Instruct generation_config",source_url:"https://huggingface.co/Qwen/Qwen2.5-Coder-7B-Instruct/blob/main/generation_config.json"}),
  causal_scout:Object.freeze({model:"qwen3//models/Qwen3-8B-Q4_K_M.gguf",temperature:0.7,top_p:0.8,top_k:20,authority:"Qwen3-8B non-thinking guidance",source_url:"https://huggingface.co/Qwen/Qwen3-8B"}),
  researcher:Object.freeze({model:"granite//models/granite-4.2-8b-Q4_K_M.gguf",temperature:1.0,top_p:0.95,top_k:null,authority:"IBM Granite 4.2 8B generation guidance",source_url:"https://huggingface.co/ibm-granite/granite-4.2-8b"}),
  diagnoser:Object.freeze({model:"qwen3//models/Qwen3-8B-Q4_K_M.gguf",temperature:0.6,top_p:0.95,top_k:20,authority:"Qwen3-8B thinking guidance",source_url:"https://huggingface.co/Qwen/Qwen3-8B"}),
  patch_engineer:Object.freeze({model:"coder//models/qwen2.5-coder-7b-instruct-q4_k_m.gguf",temperature:0.7,top_p:0.8,top_k:20,authority:"Qwen2.5-Coder-7B-Instruct generation_config",source_url:"https://huggingface.co/Qwen/Qwen2.5-Coder-7B-Instruct/blob/main/generation_config.json"}),
  local_reviewer:Object.freeze({model:"ministral//models/Ministral-3-8B-Reasoning-2512-Q4_K_M.gguf",temperature:0.7,top_p:0.95,top_k:null,authority:"Ministral 3 8B Reasoning model card",source_url:"https://huggingface.co/mistralai/Ministral-3-8B-Reasoning-2512"}),
});

function parseArgs(argv){const out={};for(let i=0;i<argv.length;i++){const token=argv[i];if(!token.startsWith("--"))continue;const name=token.slice(2),value=argv[i+1];if(value!==undefined&&!value.startsWith("--")){out[name]=value;i++;}else out[name]=true;}return out;}
function baselineConfig(role){const cfg=ROLES[role];if(!cfg)throw new Error(`MODEL_AB_ROLE_INVALID:${role}`);const budget=getRoleRuntimeBudget(role);return Object.freeze({model:cfg.backend_model,thinking:cfg.thinking,temperature:0,top_p:null,top_k:null,max_tokens:budget.max_tokens});}
function officialCandidate(role,axis){const profile=OFFICIAL_SAMPLING_CANDIDATES[role];if(!profile)throw new Error(`MODEL_AB_OFFICIAL_CANDIDATE_UNAVAILABLE:${role}:${axis}`);if(profile.model!==ROLES[role]?.backend_model)throw new Error(`MODEL_AB_OFFICIAL_CANDIDATE_MODEL_MISMATCH:${role}`);const value=profile[axis];if(!Number.isFinite(value))throw new Error(`MODEL_AB_OFFICIAL_CANDIDATE_UNAVAILABLE:${role}:${axis}`);return value;}
function candidateValue(axis,raw,{role=null}={}){
  if(raw==="official"){if(!role)throw new Error("MODEL_AB_OFFICIAL_CANDIDATE_ROLE_REQUIRED");return officialCandidate(role,axis);}
  if(axis==="thinking"){if(raw===true||raw==="true")return true;if(raw===false||raw==="false")return false;throw new Error("MODEL_AB_THINKING_CANDIDATE_INVALID");}
  if(axis==="temperature"){const value=Number(raw);if(!Number.isFinite(value)||value<0||value>2)throw new Error("MODEL_AB_TEMPERATURE_CANDIDATE_INVALID");return value;}
  if(axis==="top_p"){const value=Number(raw);if(!Number.isFinite(value)||value<0||value>1)throw new Error("MODEL_AB_TOP_P_CANDIDATE_INVALID");return value;}
  if(axis==="top_k"){const value=Number(raw);if(!Number.isInteger(value)||value<0||value>100000)throw new Error("MODEL_AB_TOP_K_CANDIDATE_INVALID");return value;}
  if(axis==="max_tokens"){
    const value=Number(raw),ceiling=role?getModelOutputHardCeilingForRole(role):Math.max(...ROLE_ORDER.map(getModelOutputHardCeilingForRole));
    if(!Number.isInteger(value)||value<64||value>ceiling)throw new Error("MODEL_AB_MAX_TOKENS_CANDIDATE_INVALID");return value;
  }
  throw new Error(`MODEL_AB_AXIS_INVALID:${axis}`);
}
function buildVariant(role,axis,rawCandidate){if(!AXES.includes(axis))throw new Error(`MODEL_AB_AXIS_INVALID:${axis}`);const baseline=baselineConfig(role);if(axis==="thinking"&&typeof baseline.thinking!=="boolean")throw new Error(`MODEL_AB_AXIS_UNSUPPORTED:${role}:thinking`);const candidate={...baseline,[axis]:candidateValue(axis,rawCandidate,{role})};if(candidate[axis]===baseline[axis])throw new Error("MODEL_AB_CANDIDATE_EQUALS_BASELINE");assertSingleAxisDifference(baseline,candidate,axis);const profile=rawCandidate==="official"?OFFICIAL_SAMPLING_CANDIDATES[role]:null;return Object.freeze({baseline,candidate:Object.freeze(candidate),candidate_authority:profile?Object.freeze({authority:profile.authority,source_url:profile.source_url,model:profile.model}):null});}
function assertSingleAxisDifference(baseline,candidate,axis){const keys=["model","thinking","temperature","top_p","top_k","max_tokens"],changed=keys.filter(key=>baseline[key]!==candidate[key]);if(changed.length!==1||changed[0]!==axis)throw new Error(`MODEL_AB_MULTI_AXIS_DRIFT:${changed.join(",")}`);return true;}
function qualifyConfigForRuntime(role,config,runtimeContextTokens){const budget=resolveEffectiveMaxTokens(role,config.max_tokens,{runtimeContextTokens,requireRuntimeContextQualification:true});return Object.freeze({config:Object.freeze({...config,max_tokens:budget.effective_max_tokens}),budget});}
function qualifyVariantForRuntime(role,axis,variant,runtimeContextTokens){const base=qualifyConfigForRuntime(role,variant.baseline,runtimeContextTokens),candidate=qualifyConfigForRuntime(role,variant.candidate,runtimeContextTokens),changed=["model","thinking","temperature","top_p","top_k","max_tokens"].filter(key=>base.config[key]!==candidate.config[key]);if(changed.length!==1||changed[0]!==axis){const error=new Error(`MODEL_AB_RUNTIME_AXIS_COLLAPSED:${axis}:${changed.join(",")}`);error.code="MODEL_AB_RUNTIME_AXIS_COLLAPSED";error.runtime_metadata=Object.freeze({role,axis,runtime_context_tokens:base.budget.runtime_context_tokens,baseline_requested_max_tokens:variant.baseline.max_tokens,candidate_requested_max_tokens:variant.candidate.max_tokens,baseline_effective_max_tokens:base.config.max_tokens,candidate_effective_max_tokens:candidate.config.max_tokens});throw error;}return Object.freeze({baseline:base.config,candidate:candidate.config,budgets:Object.freeze({baseline:base.budget,candidate:candidate.budget})});}
function moduleForRole(role){const mod=MODULES[role];if(!mod)throw new Error(`MODEL_AB_ROLE_INVALID:${role}`);return mod;}
function systemsFor(mod,testCase){if(typeof mod.buildSystemsForCase==="function")return mod.buildSystemsForCase(testCase);if(typeof mod.buildSystems==="function")return mod.buildSystems();throw new Error("MODEL_AB_SYSTEM_BUILDER_MISSING");}
function benchmarkCases(role){const cases=moduleForRole(role).CASES;if(!Array.isArray(cases)||cases.length===0)throw new Error(`MODEL_AB_CASES_MISSING:${role}`);return cases;}
function benchmarkUser(testCase){return JSON.stringify({benchmark_case:testCase.id,...testCase.input});}
function telemetryAccumulator(){return{calls:0,prompt_tokens:0,completion_tokens:0,total_tokens:0,usage_complete:true,prompt_eval_ms:0,decode_ms:0,cache_hit_tokens:0,cache_miss_tokens:0,prompt_eval_complete:true,decode_complete:true,cache_hit_complete:true,cache_miss_complete:true,timing_complete:true,wall_ms:0};}
function addTelemetry(target,result,elapsed){target.calls++;target.wall_ms+=elapsed;const usage=result?.usage||{};for(const key of ["prompt_tokens","completion_tokens","total_tokens"]){if(Number.isFinite(usage[key]))target[key]+=usage[key];else target.usage_complete=false;}for(const key of ["prompt_eval_ms","decode_ms","cache_hit_tokens","cache_miss_tokens"]){const completeKey=key.replace(/_ms$|_tokens$/,"_complete");if(Number.isFinite(usage[key]))target[key]+=usage[key];else target[completeKey]=false;}target.timing_complete=target.prompt_eval_complete&&target.decode_complete&&target.cache_hit_complete&&target.cache_miss_complete;}
function publicTelemetry(value){return Object.freeze({calls:value.calls,wall_ms:value.wall_ms,prompt_tokens:value.usage_complete?value.prompt_tokens:null,completion_tokens:value.usage_complete?value.completion_tokens:null,total_tokens:value.usage_complete?value.total_tokens:null,usage_complete:value.usage_complete,prompt_eval_ms:value.prompt_eval_complete?value.prompt_eval_ms:null,decode_ms:value.decode_complete?value.decode_ms:null,cache_hit_tokens:value.cache_hit_complete?value.cache_hit_tokens:null,cache_miss_tokens:value.cache_miss_complete?value.cache_miss_tokens:null,timing_complete:value.timing_complete});}
function providerTiming(usage){const value=usage||{};return Object.freeze({prompt_eval_ms:Number.isFinite(value.prompt_eval_ms)?value.prompt_eval_ms:null,decode_ms:Number.isFinite(value.decode_ms)?value.decode_ms:null,cache_hit_tokens:Number.isFinite(value.cache_hit_tokens)?value.cache_hit_tokens:null,cache_miss_tokens:Number.isFinite(value.cache_miss_tokens)?value.cache_miss_tokens:null});}
function benchmarkObservation(config,usage,reasoning){const value=usage||{},observed=reasoning||{};return Object.freeze({effective_max_tokens:Number.isSafeInteger(config?.max_tokens)?config.max_tokens:null,requested_thinking:typeof config?.thinking==="boolean"?config.thinking:null,thinking_tokens:Number.isFinite(value.thinking_tokens)?value.thinking_tokens:null,claimed_applied:typeof value.claimed_applied==="boolean"?value.claimed_applied:null,reasoning_content_present:typeof observed.present==="boolean"?observed.present:null,reasoning_chars:Number.isSafeInteger(observed.chars)&&observed.chars>=0?observed.chars:null,observed_prompt_tokens:Number.isFinite(value.prompt_tokens)?value.prompt_tokens:null,observed_completion_tokens:Number.isFinite(value.completion_tokens)?value.completion_tokens:null,observed_total_tokens:Number.isFinite(value.total_tokens)?value.total_tokens:null,...providerTiming(value)});}
function requestBody(config,system,user){const body={model:config.model,messages:[{role:"system",content:system},{role:"user",content:user}],max_tokens:config.max_tokens,temperature:config.temperature,stream:false,response_format:{type:"json_object"}};if(Number.isFinite(config.top_p))body.top_p=config.top_p;if(Number.isInteger(config.top_k))body.top_k=config.top_k;if(typeof config.thinking==="boolean")body.chat_template_kwargs={enable_thinking:config.thinking};return body;}
function assertCompleteReply(role,config,reply){if(reply?.finish_reason==="length"){const error=new Error("AI_CORE_OUTPUT_TRUNCATED");error.code="AI_CORE_OUTPUT_TRUNCATED";error.benchmark_metadata=Object.freeze({role:ROLE_ORDER.includes(role)?role:null,max_tokens:Number.isFinite(config?.max_tokens)?config.max_tokens:null,finish_reason:"length",completion_tokens:Number.isFinite(reply?.usage?.completion_tokens)?reply.usage.completion_tokens:null,content_chars:typeof reply?.content==="string"?reply.content.length:null});throw error;}return reply;}
function makeAiCoreCaller({
  baseUrl=process.env.DEBUG_AI_CORE_URL,
  apiKey=process.env.AI_CORE_API_KEY,
  fetchImpl=undiciFetch,
  timeoutMs=600000,
  dispatcher=null,
  runtimeContextTokens=process.env.DEBUG_AI_CORE_CONTEXT_TOKENS??null,
  dispatchMode=process.env.DEBUG_AI_CORE_GATE_DISPATCH_MODE||"legacy",
  modelGateBaseUrls=undefined
}={}){
  if(!apiKey)throw new Error("AI_CORE_API_KEY_REQUIRED");
  if(!["legacy","model_gates"].includes(dispatchMode))throw new Error("MODEL_AB_DISPATCH_MODE_INVALID");
  const context=Number(runtimeContextTokens);
  if(!Number.isSafeInteger(context)||context<=1000){
    const error=new Error("AI_CORE_RUNTIME_CONTEXT_UNQUALIFIED");
    error.code="AI_CORE_RUNTIME_CONTEXT_UNQUALIFIED";
    throw error;
  }
  // Reuse production origin validation and role mapping. In Gate mode the
  // old DEBUG_AI_CORE_URL must never be a fallback for a missing model Gate.
  const declaredGateUrls=modelGateBaseUrls===undefined?{
    coder:process.env.DEBUG_AI_CORE_GATE_CODER_URL,
    qwen3:process.env.DEBUG_AI_CORE_GATE_QWEN3_URL,
    granite:process.env.DEBUG_AI_CORE_GATE_GRANITE_URL,
    ministral:process.env.DEBUG_AI_CORE_GATE_MINISTRAL_URL
  } : modelGateBaseUrls;
  const gateOrigins=dispatchMode==="model_gates"?normalizeGateUrls(declaredGateUrls):null;if(dispatchMode==="model_gates"&&!gateOrigins){const error=new Error("AI_CORE_GATE_CONFIG_INVALID");error.code="AI_CORE_GATE_CONFIG_INVALID";throw error;}
  if(dispatchMode==="legacy"&&!baseUrl)throw new Error("AI_CORE_URL_REQUIRED");
  const legacyEndpoint=dispatchMode==="legacy"?new URL("/v1/chat/completions",baseUrl).toString():null;
  const endpointForRole=role=>{
    if(dispatchMode==="legacy")return legacyEndpoint;
    return new URL("/v1/chat/completions",gateOrigins[expectedGateForRole(role).model]).toString();
  };
  const transport=dispatcher||new Agent({headersTimeout:timeoutMs+5000,bodyTimeout:timeoutMs+5000});
  const callModel=async function({role=null,config,system,user}){
    const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),timeoutMs);
    try{
      const response=await fetchImpl(endpointForRole(role),{
        method:"POST",
        headers:{authorization:"Bearer "+apiKey,"content-type":"application/json"},
        body:JSON.stringify(requestBody(config,system,user)),
        signal:ctl.signal,dispatcher:transport,redirect:"error"
      });
      // Gate errors can contain private backend diagnostics, not benchmark evidence.
      if(!response.ok){
        const error=new Error("AI_CORE_HTTP_"+response.status);
        error.code="AI_CORE_HTTP";
        error.status=response.status;
        throw error;
      }
      const envelope=await response.json(),choice=envelope?.choices?.[0],content=choice?.message?.content,reasoningContent=typeof choice?.message?.reasoning_content==="string"?choice.message.reasoning_content:(typeof choice?.reasoning_content==="string"?choice.reasoning_content:null);
      assertCompleteReply(role,config,{content,finish_reason:choice?.finish_reason??null,usage:envelope?.usage});
      if(typeof content!=="string"||!content.trim())throw new Error("AI_CORE_EMPTY");
      const usage=envelope?.usage||{};
      const timings=envelope?.timings||{};
      return{content,finish_reason:choice?.finish_reason??null,reasoning_observation:reasoningContent===null?{present:null,chars:null}:{present:reasoningContent.length>0,chars:reasoningContent.length},usage:{
        prompt_tokens:Number.isFinite(usage.prompt_tokens)?usage.prompt_tokens:null,
        completion_tokens:Number.isFinite(usage.completion_tokens)?usage.completion_tokens:null,
        total_tokens:Number.isFinite(usage.total_tokens)?usage.total_tokens:null,
        thinking_tokens:Number.isFinite(usage.thinking_tokens)?usage.thinking_tokens:null,
        claimed_applied:typeof usage.claimed_applied==="boolean"?usage.claimed_applied:null,
        prompt_eval_ms:Number.isFinite(timings.prompt_ms)?timings.prompt_ms:(Number.isFinite(timings.prompt_eval_ms)?timings.prompt_eval_ms:null),
        decode_ms:Number.isFinite(timings.predicted_ms)?timings.predicted_ms:(Number.isFinite(timings.decode_ms)?timings.decode_ms:null),
        cache_hit_tokens:Number.isFinite(timings.cache_n)?timings.cache_n:(Number.isFinite(timings.cache_hit_tokens)?timings.cache_hit_tokens:null),
        cache_miss_tokens:Number.isFinite(timings.prompt_n)?timings.prompt_n:(Number.isFinite(timings.cache_miss_tokens)?timings.cache_miss_tokens:null)
      }};
    }finally{clearTimeout(timer);}
  };
  callModel.runtime_context_tokens=context;
  callModel.dispatch_mode=dispatchMode;
  callModel.qualify_variant=(role,axis,variant)=>qualifyVariantForRuntime(role,axis,variant,context);
  return callModel;
}

function assessScores(baselineScore,candidateScore){if(candidateScore<baselineScore)return"QUALITY_REGRESSION";if(candidateScore>baselineScore)return"QUALITY_IMPROVEMENT_MEASURED";return"NO_QUALITY_GAIN";}
function executionOrder(repeat,caseIndex){if(!Number.isInteger(repeat)||repeat<1||!Number.isInteger(caseIndex)||caseIndex<0)throw new Error("MODEL_AB_ORDER_INPUT_INVALID");return(repeat+caseIndex)%2===1?Object.freeze(["baseline","candidate"]):Object.freeze(["candidate","baseline"]);}
function validateScored(role,caseId,mode,scored){const score=scored?.score,maxScore=scored?.max_score;if(typeof score!=="number"||typeof maxScore!=="number"||!Number.isInteger(score)||!Number.isInteger(maxScore)||maxScore<=0||score<0||score>maxScore)throw new Error(`MODEL_AB_SCORE_INVALID:${role}:${caseId}:${mode}`);return Object.freeze({score,max_score:maxScore});}
async function runModelAbBenchmark({role,axis,candidate,repeats=1,callModel=null,clock=performance,qwenAdapter=null,qwenMaxTokens=null,qwenTimeoutMs=600000,expectedWeightBinding=null}={}){if(!ROLE_ORDER.includes(role))throw new Error(`MODEL_AB_ROLE_INVALID:${role}`);if(!Number.isInteger(repeats)||repeats<1||repeats>5)throw new Error("MODEL_AB_REPEATS_INVALID");const local=qwenAdapter!==null;if(local&&(axis!=="thinking"||candidateValue(axis,candidate)!==true||callModel!==null||typeof qwenAdapter.callCommandModel!=="function"||!Number.isSafeInteger(qwenMaxTokens)||qwenMaxTokens<64||!Number.isSafeInteger(qwenTimeoutMs)||qwenTimeoutMs<=0))throw new Error("QWEN_THINKING_BENCHMARK_OPTIONS_INVALID");const base=local?Object.freeze({model:QWEN_MODEL,thinking:false,temperature:0,top_p:null,top_k:null,max_tokens:qwenMaxTokens}):null;const requestedVariant=local?Object.freeze({baseline:base,candidate:Object.freeze({...base,thinking:true}),candidate_authority:null}):buildVariant(role,axis,candidate),mod=moduleForRole(role),cases=benchmarkCases(role),caller=local?async({config,system,user})=>{const reply=await qwenAdapter.callCommandModel("qwen35",{system,user,maxTokens:config.max_tokens,deadlineAt:Date.now()+qwenTimeoutMs,dataClass:"LOCAL_ONLY",thinkingOverride:config.thinking,...(expectedWeightBinding?{expectedWeightBinding}:{})});if(reply.model_id!==QWEN_MODEL)throw new Error("QWEN_THINKING_BENCHMARK_MODEL_MISMATCH");return{content:reply.content,finish_reason:typeof reply.finish_reason==="string"?reply.finish_reason:null,usage:reply.telemetry};}:callModel||makeAiCoreCaller(),qualified=typeof caller.qualify_variant==="function"?caller.qualify_variant(role,axis,requestedVariant):null,variant=qualified?Object.freeze({baseline:qualified.baseline,candidate:qualified.candidate,candidate_authority:requestedVariant.candidate_authority}):requestedVariant,results=[],totals={baseline:0,candidate:0,max:0},telemetry={baseline:telemetryAccumulator(),candidate:telemetryAccumulator()},orderStarts={baseline:0,candidate:0},started=clock.now();for(let repeat=1;repeat<=repeats;repeat++)for(let caseIndex=0;caseIndex<cases.length;caseIndex++){const testCase=cases[caseIndex],systems=systemsFor(mod,testCase),system=systems.on,user=benchmarkUser(testCase),order=executionOrder(repeat,caseIndex),pair={repeat,case_id:testCase.id,execution_order:order};orderStarts[order[0]]++;let pairMax=null;for(const mode of order){const config=variant[mode],t0=clock.now();let reply,validated,completion="COMPLETE";try{reply=assertCompleteReply(role,config,await caller({role,axis,mode,config,system,user,testCase}));}catch(error){if(!local||error?.code!=="COMMAND_GATE_INCOMPLETE_RESPONSE")throw error;completion="INCOMPLETE";reply={content:null,finish_reason:null,usage:error.meta?.telemetry??{},completion_kind:["OUTPUT_LIMIT","UNEXPECTED_TOOL_CALL","REASONING_ONLY","EMPTY_FINAL","OTHER_FINISH"].includes(error.meta?.completion_kind)?error.meta.completion_kind:"UNCLASSIFIED"};}if(completion==="INCOMPLETE"){const rubric=validateScored(role,testCase.id,mode,mod.scoreCase(testCase,{}));validated={score:0,max_score:rubric.max_score};}else{let parsed;try{parsed=mod.parseJson(reply.content);}catch(error){if(!local||!(error instanceof SyntaxError))throw error;completion="INCOMPLETE";reply={...reply,completion_kind:"INVALID_JSON"};}if(completion==="INCOMPLETE"){const rubric=validateScored(role,testCase.id,mode,mod.scoreCase(testCase,{}));validated={score:0,max_score:rubric.max_score};}else{validated=validateScored(role,testCase.id,mode,mod.scoreCase(testCase,parsed));}}const elapsed=Math.max(0,Math.round(clock.now()-t0));if(pairMax===null)pairMax=validated.max_score;else if(pairMax!==validated.max_score)throw new Error(`MODEL_AB_SCORE_CEILING_MISMATCH:${role}:${testCase.id}`);pair[mode]={score:validated.score,max_score:validated.max_score,elapsed_ms:elapsed,finish_reason:reply.finish_reason??null,observation:benchmarkObservation(config,reply.usage,reply.reasoning_observation??(typeof reply.reasoning_content==="string"?{present:reply.reasoning_content.length>0,chars:reply.reasoning_content.length}:null)),...(local?{completion,...(completion==="INCOMPLETE"?{completion_kind:reply.completion_kind}:{})}:{})};totals[mode]+=validated.score;addTelemetry(telemetry[mode],reply,elapsed);}totals.max+=pairMax;results.push(Object.freeze(pair));}const assessment=assessScores(totals.baseline,totals.candidate);const completion=local?Object.freeze(Object.fromEntries(["baseline","candidate"].map(mode=>[mode,Object.freeze({complete:results.filter(p=>p[mode].completion==="COMPLETE").length,incomplete:results.filter(p=>p[mode].completion==="INCOMPLETE").length})]))):null;return Object.freeze({schema:SCHEMA,authority:"MEASUREMENT_ONLY",completed:true,promotion_authorized:false,role,axis,repeats,requested_baseline:requestedVariant.baseline,requested_candidate:requestedVariant.candidate,baseline:variant.baseline,candidate:variant.candidate,runtime_context_tokens:caller.runtime_context_tokens??null,runtime_context_limited:qualified?Object.freeze({baseline:qualified.budgets.baseline.context_limited,candidate:qualified.budgets.candidate.context_limited}):null,candidate_authority:variant.candidate_authority,sampling_scope:SAMPLING_SCOPE,invariant:Object.freeze({same_model:true,same_cases:true,same_input:true,same_system:true,exactly_one_axis_changed:true,counterbalanced_execution_order:true,dynamic_score_ceiling:true}),execution_balance:Object.freeze({baseline_first:orderStarts.baseline,candidate_first:orderStarts.candidate,difference:Math.abs(orderStarts.baseline-orderStarts.candidate)}),quality:Object.freeze({baseline:totals.baseline,candidate:totals.candidate,max:totals.max,delta:totals.candidate-totals.baseline,assessment}),telemetry:Object.freeze({baseline:publicTelemetry(telemetry.baseline),candidate:publicTelemetry(telemetry.candidate)}),...(local?{completion}:{}),cases:Object.freeze(results),elapsed_ms:Math.max(0,Math.round(clock.now()-started)),qualification:"MEASUREMENT_ONLY_REQUIRES_REVIEW_AND_REPEAT_BEFORE_PROFILE_CHANGE"});}
async function cli(){try{const args=parseArgs(process.argv.slice(2));if(!args.role||!args.axis||args.candidate===undefined)throw new Error("MODEL_AB_USAGE_REQUIRED:--role --axis --candidate");const repeats=args.repeats===undefined?1:Number(args.repeats);process.stdout.write(`${JSON.stringify(await runModelAbBenchmark({role:String(args.role),axis:String(args.axis),candidate:args.candidate,repeats}),null,2)}\n`);}catch(error){process.stdout.write(`${JSON.stringify({schema:SCHEMA,authority:"MEASUREMENT_ONLY",completed:false,promotion_authorized:false,sampling_scope:SAMPLING_SCOPE,error_code:String(error?.code||error?.message||error).split(":")[0],error:String(error?.message||error).slice(0,500)},null,2)}\n`);process.exitCode=1;}}
if(require.main===module)void cli();
module.exports={SCHEMA,AXES,SAMPLING_SCOPE,ROLE_ORDER,MODULES,OFFICIAL_SAMPLING_CANDIDATES,parseArgs,baselineConfig,officialCandidate,candidateValue,buildVariant,assertSingleAxisDifference,qualifyConfigForRuntime,qualifyVariantForRuntime,moduleForRole,systemsFor,benchmarkCases,benchmarkUser,telemetryAccumulator,addTelemetry,publicTelemetry,providerTiming,benchmarkObservation,requestBody,assertCompleteReply,makeAiCoreCaller,assessScores,executionOrder,validateScored,runModelAbBenchmark};
