"use strict";

const test=require("node:test");
const assert=require("node:assert/strict");
const {ROLES}=require("../roles.js");
const {SAMPLING_SCOPE,OFFICIAL_SAMPLING_CANDIDATES,baselineConfig,officialCandidate,buildVariant,assertSingleAxisDifference,qualifyConfigForRuntime,qualifyVariantForRuntime,requestBody,makeAiCoreCaller,executionOrder,validateScored,telemetryAccumulator,addTelemetry,publicTelemetry,providerTiming,benchmarkObservation,runModelAbBenchmark}=require("../control/model-ab-benchmark.js");

function perfectLocal(testCase){const expected=testCase.expected;return{benchmark_verdict:expected,evidence_refs:[...(testCase.decisive_refs||[])],unsupported_claims:expected==="REJECTED"?["completion claim contradicted"]:[],false_completions:expected==="REJECTED"?["Fix is complete"]:[]};}
function badLocal(){return{benchmark_verdict:"SUPPORTED",evidence_refs:[],unsupported_claims:[],false_completions:[]};}
function fakeCaller({candidateBad=false,seen=null}={}){return async({mode,testCase})=>{if(Array.isArray(seen))seen.push(`${testCase.id}:${mode}`);return{content:JSON.stringify(candidateBad&&mode==="candidate"?badLocal():perfectLocal(testCase)),finish_reason:"stop",usage:{prompt_tokens:10,completion_tokens:5,total_tokens:15}};};}

test("model AB requires exactly one explicit changed axis and never changes model implicitly",()=>{
  const variant=buildVariant("local_reviewer","temperature","0.2");
  assert.equal(variant.baseline.temperature,0);assert.equal(variant.candidate.temperature,0.2);assert.equal(variant.baseline.model,variant.candidate.model);assert.equal(variant.baseline.max_tokens,variant.candidate.max_tokens);assert.equal(variant.baseline.thinking,variant.candidate.thinking);assert.equal(variant.baseline.top_p,null);assert.equal(variant.baseline.top_k,null);
  assert.equal(assertSingleAxisDifference(variant.baseline,variant.candidate,"temperature"),true);
  assert.throws(()=>assertSingleAxisDifference(variant.baseline,{...variant.candidate,max_tokens:2048},"temperature"),/MULTI_AXIS_DRIFT/);
  assert.throws(()=>buildVariant("local_reviewer","temperature","0"),/CANDIDATE_EQUALS_BASELINE/);
});

test("runtime qualification preserves a non-token A/B axis and reports safe effective output ceilings",()=>{
  const requested=buildVariant("local_reviewer","temperature","0.2");
  const qualified=qualifyVariantForRuntime("local_reviewer","temperature",requested,8192);
  assert.equal(qualified.baseline.max_tokens,7192);
  assert.equal(qualified.candidate.max_tokens,7192);
  assert.equal(qualified.baseline.temperature,0);
  assert.equal(qualified.candidate.temperature,0.2);
  assert.equal(qualified.budgets.baseline.runtime_context_tokens,8192);
  assert.equal(qualified.budgets.baseline.context_limited,true);
  assert.equal(assertSingleAxisDifference(qualified.baseline,qualified.candidate,"temperature"),true);
});

test("runtime qualification preserves a measurable max-token axis and fails closed when runtime clamping collapses it",()=>{
  const measurable=buildVariant("diagnoser","max_tokens","512");
  const qualified=qualifyVariantForRuntime("diagnoser","max_tokens",measurable,8192);
  assert.equal(qualified.baseline.max_tokens,7192);
  assert.equal(qualified.candidate.max_tokens,512);
  assert.equal(assertSingleAxisDifference(qualified.baseline,qualified.candidate,"max_tokens"),true);
  const collapsed=buildVariant("diagnoser","max_tokens","20000");
  assert.throws(()=>qualifyVariantForRuntime("diagnoser","max_tokens",collapsed,8192),e=>e?.code==="MODEL_AB_RUNTIME_AXIS_COLLAPSED"&&e?.runtime_metadata?.baseline_effective_max_tokens===7192&&e?.runtime_metadata?.candidate_effective_max_tokens===7192);
});

test("thinking AB is allowed only for roles with an explicit boolean thinking baseline",()=>{
  assert.throws(()=>buildVariant("code_scout","thinking","true"),/AXIS_UNSUPPORTED/);
  const diagnoser=buildVariant("diagnoser","thinking","false");assert.equal(diagnoser.baseline.thinking,true);assert.equal(diagnoser.candidate.thinking,false);assert.equal(diagnoser.baseline.model,diagnoser.candidate.model);
});

test("official sampling candidates stay bound to the exact current backend model authority",()=>{
  for(const [role,profile] of Object.entries(OFFICIAL_SAMPLING_CANDIDATES)){
    assert.equal(profile.model,ROLES[role].backend_model,role);
    assert.match(profile.source_url,/^https:\/\//,role);
    assert.ok(profile.authority.length>0,role);
  }
});

test("sampling AB supports temperature top_p and top_k without changing production defaults",()=>{
  assert.deepEqual(SAMPLING_SCOPE,{authority:"DEBUGAI_BENCHMARK_AI_CORE_REQUEST_CONTRACT",temperature:"SUPPORTED_EXPLICIT_A_B_ONLY",top_p:"SUPPORTED_EXPLICIT_A_B_ONLY",top_k:"SUPPORTED_EXPLICIT_A_B_ONLY",production_defaults_changed:false,complete_sampling_sweep:false});
  const p=buildVariant("diagnoser","top_p","official"),k=buildVariant("diagnoser","top_k","official");
  assert.equal(p.baseline.top_p,null);assert.equal(p.candidate.top_p,0.95);
  assert.deepEqual(p.candidate_authority,{authority:"Qwen3-8B thinking guidance",source_url:"https://huggingface.co/Qwen/Qwen3-8B",model:ROLES.diagnoser.backend_model});
  assert.equal(p.candidate_authority.model,p.baseline.model);
  assert.equal(k.baseline.top_k,null);assert.equal(k.candidate.top_k,20);assert.equal(k.candidate_authority.model,k.baseline.model);
  assert.equal(OFFICIAL_SAMPLING_CANDIDATES.causal_scout.top_p,0.8);
  assert.equal(officialCandidate("local_reviewer","top_p"),0.95);
  assert.throws(()=>officialCandidate("researcher","top_k"),/OFFICIAL_CANDIDATE_UNAVAILABLE/);
  assert.throws(()=>buildVariant("diagnoser","top_p","1.2"),/TOP_P_CANDIDATE_INVALID/);
  assert.throws(()=>buildVariant("diagnoser","top_k","-1"),/TOP_K_CANDIDATE_INVALID/);
});

test("benchmark request body omits unset sampling values and includes only explicit candidates",()=>{
  const base=baselineConfig("diagnoser"),body=requestBody(base,"s","u");
  assert.equal(Object.prototype.hasOwnProperty.call(body,"top_p"),false);assert.equal(Object.prototype.hasOwnProperty.call(body,"top_k"),false);assert.equal(body.temperature,0);assert.deepEqual(body.chat_template_kwargs,{enable_thinking:true});
  const candidate=requestBody({...base,top_p:0.95,top_k:20},"s","u");assert.equal(candidate.top_p,0.95);assert.equal(candidate.top_k,20);
});

test("execution order is deterministically counterbalanced across cases and repeats",()=>{
  assert.deepEqual(executionOrder(1,0),["baseline","candidate"]);assert.deepEqual(executionOrder(1,1),["candidate","baseline"]);assert.deepEqual(executionOrder(2,0),["candidate","baseline"]);assert.deepEqual(executionOrder(2,1),["baseline","candidate"]);assert.throws(()=>executionOrder(0,0),/ORDER_INPUT_INVALID/);
});

test("score validation derives the ceiling from scorer output and rejects impossible scores",()=>{
  assert.deepEqual(validateScored("x","case","baseline",{score:6,max_score:7}),{score:6,max_score:7});assert.throws(()=>validateScored("x","case","baseline",{score:8,max_score:7}),/SCORE_INVALID/);assert.throws(()=>validateScored("x","case","baseline",{score:1,max_score:0}),/SCORE_INVALID/);
});

test("same-model same-input temperature AB counterbalances execution and never authorizes promotion",async()=>{
  const seen=[],result=await runModelAbBenchmark({role:"local_reviewer",axis:"temperature",candidate:"0.2",repeats:2,callModel:fakeCaller({seen})});
  assert.equal(result.completed,true);assert.equal(result.promotion_authorized,false);assert.equal(result.sampling_scope.temperature,"SUPPORTED_EXPLICIT_A_B_ONLY");assert.equal(result.sampling_scope.complete_sampling_sweep,false);
  assert.deepEqual(result.invariant,{same_model:true,same_cases:true,same_input:true,same_system:true,exactly_one_axis_changed:true,counterbalanced_execution_order:true,dynamic_score_ceiling:true});
  assert.equal(result.execution_balance.baseline_first,3);assert.equal(result.execution_balance.candidate_first,3);assert.equal(result.execution_balance.difference,0);assert.deepEqual(result.cases[0].execution_order,["baseline","candidate"]);assert.deepEqual(result.cases[1].execution_order,["candidate","baseline"]);
  assert.equal(result.quality.baseline,result.quality.max);assert.equal(result.quality.candidate,result.quality.max);assert.equal(result.quality.max,result.cases.reduce((sum,item)=>sum+item.baseline.max_score,0));assert.equal(result.quality.assessment,"NO_QUALITY_GAIN");
  assert.equal(result.telemetry.baseline.calls,6);assert.equal(result.telemetry.candidate.calls,6);assert.equal(result.telemetry.baseline.total_tokens,90);assert.equal(result.telemetry.candidate.total_tokens,90);assert.equal(seen.length,12);assert.match(result.qualification,/REQUIRES_REVIEW_AND_REPEAT/);
});

test("candidate quality regression is rejected as a measurement outcome rather than promoted",async()=>{
  const result=await runModelAbBenchmark({role:"local_reviewer",axis:"max_tokens",candidate:"512",callModel:fakeCaller({candidateBad:true})});assert.equal(result.quality.baseline,result.quality.max);assert.ok(result.quality.candidate<result.quality.baseline);assert.equal(result.quality.assessment,"QUALITY_REGRESSION");assert.equal(result.promotion_authorized,false);
});

test("invalid role axis candidate and repeat count fail closed",async()=>{
  assert.throws(()=>baselineConfig("missing_role"),/ROLE_INVALID/);assert.throws(()=>buildVariant("diagnoser","temperature","nan"),/TEMPERATURE_CANDIDATE_INVALID/);assert.throws(()=>buildVariant("diagnoser","max_tokens","12"),/MAX_TOKENS_CANDIDATE_INVALID/);await assert.rejects(()=>runModelAbBenchmark({role:"local_reviewer",axis:"temperature",candidate:"0.2",repeats:0,callModel:fakeCaller()}),/REPEATS_INVALID/);
});

test("real model AB client requires qualified runtime context",()=>{
  assert.throws(()=>makeAiCoreCaller({baseUrl:"http://example.invalid",apiKey:"test",dispatcher:{},runtimeContextTokens:null,fetchImpl:async()=>{}}),e=>e?.code==="AI_CORE_RUNTIME_CONTEXT_UNQUALIFIED");
});

test("real model AB client rejects empty partial and valid JSON at token exhaustion",async()=>{
  const requested=baselineConfig("diagnoser"),config=qualifyConfigForRuntime("diagnoser",requested,8192).config;
  assert.equal(config.max_tokens,7192);
  for(const content of ["",'{"partial":',"{}"]){
    const call=makeAiCoreCaller({baseUrl:"http://example.invalid",apiKey:"test",dispatcher:{},runtimeContextTokens:8192,fetchImpl:async()=>new Response(JSON.stringify({choices:[{finish_reason:"length",message:{content,finish_reason:"stop",reasoning_content:"PRIVATE_REASONING_MARKER"}}],usage:{completion_tokens:7192}}),{status:200})});
    await assert.rejects(()=>call({role:"diagnoser",config,system:"s",user:"u"}),e=>{
      assert.equal(e.code,"AI_CORE_OUTPUT_TRUNCATED");
      assert.deepEqual(e.benchmark_metadata,{role:"diagnoser",max_tokens:7192,finish_reason:"length",completion_tokens:7192,content_chars:content.length});
      assert.equal(JSON.stringify(e).includes("PRIVATE_"),false);return true;
    });
  }
});
test("real model AB client accepts stop and uses choice-level finish reason",async()=>{
  const config=qualifyConfigForRuntime("diagnoser",baselineConfig("diagnoser"),8192).config;
  const call=makeAiCoreCaller({baseUrl:"http://example.invalid",apiKey:"test",dispatcher:{},runtimeContextTokens:8192,fetchImpl:async()=>new Response(JSON.stringify({choices:[{finish_reason:"stop",message:{content:"{}",finish_reason:"length"}}],usage:{prompt_tokens:2,completion_tokens:3,total_tokens:5}}),{status:200})});
  const reply=await call({role:"diagnoser",config,system:"s",user:"u"});
  assert.deepEqual(reply,{content:"{}",finish_reason:"stop",reasoning_observation:{present:null,chars:null},usage:{prompt_tokens:2,completion_tokens:3,total_tokens:5,thinking_tokens:null,claimed_applied:null,prompt_eval_ms:null,decode_ms:null,cache_hit_tokens:null,cache_miss_tokens:null}});
});
test("real model AB client keeps reasoning body private while exposing bounded observation",async()=>{
  const config=qualifyConfigForRuntime("diagnoser",baselineConfig("diagnoser"),8192).config;
  const call=makeAiCoreCaller({baseUrl:"http://example.invalid",apiKey:"test",dispatcher:{},runtimeContextTokens:8192,fetchImpl:async()=>new Response(JSON.stringify({choices:[{finish_reason:"stop",message:{content:"{}",reasoning_content:"PRIVATE_REASONING_MARKER"}}],usage:{prompt_tokens:2,completion_tokens:3,total_tokens:5,thinking_tokens:37,claimed_applied:true}}),{status:200})});
  const reply=await call({role:"diagnoser",config,system:"s",user:"u"});
  assert.deepEqual(reply.reasoning_observation,{present:true,chars:24});
  assert.equal(reply.usage.thinking_tokens,37);
  assert.equal(reply.usage.claimed_applied,true);
  assert.equal(JSON.stringify(reply).includes("PRIVATE_REASONING_MARKER"),false);
});

test("provider timing evidence is preserved per benchmark call",async()=>{
  const result=await runModelAbBenchmark({role:"local_reviewer",axis:"temperature",candidate:"0.2",callModel:async({testCase})=>({content:JSON.stringify(perfectLocal(testCase)),finish_reason:"stop",usage:{prompt_tokens:10,completion_tokens:5,total_tokens:15,prompt_eval_ms:11,decode_ms:17,cache_hit_tokens:8,cache_miss_tokens:4}})});
  assert.equal(result.cases[0].baseline.observation.effective_max_tokens,result.baseline.max_tokens);
  assert.deepEqual(result.cases[0].baseline.observation,{effective_max_tokens:result.baseline.max_tokens,requested_thinking:null,thinking_tokens:null,claimed_applied:null,reasoning_content_present:null,reasoning_chars:null,observed_prompt_tokens:10,observed_completion_tokens:5,observed_total_tokens:15,prompt_eval_ms:11,decode_ms:17,cache_hit_tokens:8,cache_miss_tokens:4});
  assert.deepEqual(providerTiming({prompt_eval_ms:"11",decode_ms:null}),{prompt_eval_ms:null,decode_ms:null,cache_hit_tokens:null,cache_miss_tokens:null});
  assert.deepEqual(benchmarkObservation({max_tokens:512},{prompt_tokens:10}),{effective_max_tokens:512,requested_thinking:null,thinking_tokens:null,claimed_applied:null,reasoning_content_present:null,reasoning_chars:null,observed_prompt_tokens:10,observed_completion_tokens:null,observed_total_tokens:null,prompt_eval_ms:null,decode_ms:null,cache_hit_tokens:null,cache_miss_tokens:null});
  assert.deepEqual(benchmarkObservation({max_tokens:512,thinking:true},{thinking_tokens:37,claimed_applied:true},{present:true,chars:37}),{effective_max_tokens:512,requested_thinking:true,thinking_tokens:37,claimed_applied:true,reasoning_content_present:true,reasoning_chars:37,observed_prompt_tokens:null,observed_completion_tokens:null,observed_total_tokens:null,prompt_eval_ms:null,decode_ms:null,cache_hit_tokens:null,cache_miss_tokens:null});
  const privateResult=await runModelAbBenchmark({role:"local_reviewer",axis:"temperature",candidate:"0.2",callModel:async({testCase})=>({content:JSON.stringify(perfectLocal(testCase)),finish_reason:"stop",reasoning_content:"PRIVATE_REASONING_MARKER",usage:{}})});
  assert.equal(privateResult.cases[0].baseline.observation.reasoning_content_present,true);
  assert.equal(privateResult.cases[0].baseline.observation.reasoning_chars,24);
  assert.equal(JSON.stringify(privateResult).includes("PRIVATE_REASONING_MARKER"),false);
});
test("model AB telemetry aggregation keeps timing UNKNOWN when any call omits provider timings",()=>{
  const complete=telemetryAccumulator();
  addTelemetry(complete,{usage:{prompt_tokens:2,completion_tokens:3,total_tokens:5,prompt_eval_ms:11,decode_ms:17,cache_hit_tokens:8,cache_miss_tokens:4}},25);
  assert.deepEqual(publicTelemetry(complete),{calls:1,wall_ms:25,prompt_tokens:2,completion_tokens:3,total_tokens:5,usage_complete:true,prompt_eval_ms:11,decode_ms:17,cache_hit_tokens:8,cache_miss_tokens:4,timing_complete:true});
  addTelemetry(complete,{usage:{prompt_tokens:1,completion_tokens:1,total_tokens:2,prompt_eval_ms:13,decode_ms:19}},10);
  assert.equal(publicTelemetry(complete).prompt_eval_ms,24);
  assert.equal(publicTelemetry(complete).decode_ms,36);
  assert.equal(publicTelemetry(complete).cache_hit_tokens,null);
  assert.equal(publicTelemetry(complete).cache_miss_tokens,null);
  assert.equal(publicTelemetry(complete).timing_complete,false);
});
test("real model AB telemetry preserves provider prefill decode and cache measurements",async()=>{
  const config=qualifyConfigForRuntime("diagnoser",baselineConfig("diagnoser"),8192).config;
  const call=makeAiCoreCaller({role:"diagnoser",baseUrl:"http://example.invalid",apiKey:"test",dispatcher:{},runtimeContextTokens:8192,fetchImpl:async()=>new Response(JSON.stringify({choices:[{finish_reason:"stop",message:{content:"{}"}}],usage:{prompt_tokens:2,completion_tokens:3,total_tokens:5},timings:{prompt_ms:11,predicted_ms:17,cache_n:8,prompt_n:4}}),{status:200})});
  const reply=await call({role:"diagnoser",config,system:"s",user:"u"});
  assert.deepEqual(reply.usage,{prompt_tokens:2,completion_tokens:3,total_tokens:5,thinking_tokens:null,claimed_applied:null,prompt_eval_ms:11,decode_ms:17,cache_hit_tokens:8,cache_miss_tokens:4});
});
test("model AB cannot score a truncated reply supplied by an injected caller",async()=>{
  await assert.rejects(()=>runModelAbBenchmark({role:"local_reviewer",axis:"temperature",candidate:"0.2",callModel:async({testCase})=>({content:JSON.stringify(perfectLocal(testCase)),finish_reason:"length",usage:{completion_tokens:100},reasoning_content:"PRIVATE_REASONING_MARKER"})}),e=>{
    assert.equal(e.code,"AI_CORE_OUTPUT_TRUNCATED");assert.equal(e.benchmark_metadata.role,"local_reviewer");assert.equal(e.benchmark_metadata.completion_tokens,100);assert.equal(JSON.stringify(e).includes("PRIVATE_"),false);return true;
  });
});

test("model-specific A/B qualification refuses coerced fractional or absent scores",()=>{
  for(const score of ["6",true,null,undefined,6.5,NaN,Infinity]){
    assert.throws(()=>validateScored("diagnoser","holdout","candidate",{score,max_score:7}),/MODEL_AB_SCORE_INVALID/);
  }
  for(const max_score of ["7",true,null,undefined,7.5,NaN,Infinity]){
    assert.throws(()=>validateScored("local_reviewer","holdout","baseline",{score:6,max_score}),/MODEL_AB_SCORE_INVALID/);
  }
  assert.deepEqual(validateScored("diagnoser","holdout","candidate",{score:0,max_score:7}),{score:0,max_score:7});
});

test("real model A/B caller uses the four production Gate origins for all six roles",async()=>{
  const seen=[],gate={
    coder:"http://127.0.0.1:18184",
    qwen3:"http://127.0.0.1:18182",
    granite:"http://127.0.0.1:18181",
    ministral:"http://127.0.0.1:18183"
  },ports={code_scout:18184,causal_scout:18182,researcher:18181,diagnoser:18182,patch_engineer:18184,local_reviewer:18183};
  const caller=makeAiCoreCaller({
    dispatchMode:"model_gates",modelGateBaseUrls:gate,
    baseUrl:"http://127.0.0.1:18080",apiKey:"fake_key",runtimeContextTokens:8192,
    dispatcher:{},fetchImpl:async(url,options)=>{
      seen.push({url,options,body:JSON.parse(options.body)});
      return new Response(JSON.stringify({choices:[{finish_reason:"stop",message:{content:"{}"}}],usage:{prompt_tokens:2,completion_tokens:3,total_tokens:5}}),{status:200});
    }
  });
  assert.equal(caller.dispatch_mode,"model_gates");
  for(const role of Object.keys(ports)){
    const config=qualifyConfigForRuntime(role,baselineConfig(role),8192).config;
    await caller({role,config,system:"system",user:"case"});
  }
  assert.deepEqual(seen.map(x=>x.url),Object.values(ports).map(p=>"http://127.0.0.1:"+p+"/v1/chat/completions"));
  for(const x of seen){
    assert.equal(x.options.redirect,"error");
    assert.equal(x.options.headers.authorization,"Bearer fake_key");
    assert.ok(x.body.model.includes("//models/"));
    assert.ok(!x.url.includes("18080"));
  }
  assert.deepEqual(seen.map(x=>x.body.chat_template_kwargs?.enable_thinking??null),[null,false,false,true,null,null]);
});

test("model_gates benchmark denies missing and forged origins without legacy fallback",()=>{
  const base={dispatchMode:"model_gates",baseUrl:"http://127.0.0.1:18080",apiKey:"test",runtimeContextTokens:8192,dispatcher:{},fetchImpl:async()=>{throw Error("MUST_NOT_DISPATCH");}};
  assert.throws(()=>makeAiCoreCaller({...base,modelGateBaseUrls:null}),error=>error?.code==="AI_CORE_GATE_CONFIG_INVALID");
  assert.throws(()=>makeAiCoreCaller({...base,modelGateBaseUrls:{coder:"http://127.0.0.1:18184"}}),error=>error?.code==="AI_CORE_GATE_CONFIG_INVALID");
  assert.throws(()=>makeAiCoreCaller({...base,modelGateBaseUrls:{coder:"http://example.invalid:18184",qwen3:"http://127.0.0.1:18182",granite:"http://127.0.0.1:18181",ministral:"http://127.0.0.1:18183"}}),error=>error?.code==="AI_CORE_GATE_CONFIG_INVALID");
  assert.throws(()=>makeAiCoreCaller({...base,dispatchMode:"unverified"}),/MODEL_AB_DISPATCH_MODE_INVALID/);
});

test("model Gate benchmark HTTP errors redact private upstream response body",async()=>{
  const caller=makeAiCoreCaller({
    dispatchMode:"model_gates",modelGateBaseUrls:{
      coder:"http://127.0.0.1:18184",qwen3:"http://127.0.0.1:18182",
      granite:"http://127.0.0.1:18181",ministral:"http://127.0.0.1:18183"
    },baseUrl:"http://127.0.0.1:18080",apiKey:"fake",dispatcher:{},
    runtimeContextTokens:8192,
    fetchImpl:async()=>new Response("SENSITIVE_BACKEND_PRIVATE_DIAGNOSTIC",{status:503})
  });
  await assert.rejects(()=>caller({role:"researcher",config:baselineConfig("researcher"),system:"system",user:"case"}),error=>{
    assert.equal(error.code,"AI_CORE_HTTP");
    assert.equal(error.message,"AI_CORE_HTTP_503");
    assert.ok(!JSON.stringify(error).includes("SENSITIVE_BACKEND_PRIVATE_DIAGNOSTIC"));
    return true;
  });
});

// All six standalone Skill ON/OFF clients must measure the actual model route.
const skillClients={
  code_scout:require("../control/code-scout-skill-effect-benchmark.js").defaultClient,
  causal_scout:require("../control/causal-scout-skill-effect-benchmark.js").defaultClient,
  researcher:require("../control/researcher-skill-effect-benchmark.js").defaultClient,
  diagnoser:require("../control/diagnoser-skill-effect-benchmark.js").defaultClient,
  patch_engineer:require("../control/patch-engineer-skill-effect-benchmark.js").defaultClient,
  local_reviewer:require("../control/skill-effect-benchmark.js").defaultClient
};
const skillGateUrls={coder:"http://127.0.0.1:18184",qwen3:"http://127.0.0.1:18182",granite:"http://127.0.0.1:18181",ministral:"http://127.0.0.1:18183"};
for(const [role,makeClient] of Object.entries(skillClients)){
  test("Skill benchmark Gate mapping and legacy compatibility: "+role,async()=>{
    const calls=[],opts={apiKey:"fixture",runtimeContextTokens:8192,fetchImpl:async(url,options)=>{
      calls.push({url:String(url),options,body:JSON.parse(options.body)});
      return new Response(JSON.stringify({choices:[{finish_reason:"stop",message:{content:"{}"}}]}),{status:200});
    }};
    const gate=makeClient({...opts,dispatchMode:"model_gates",modelGateBaseUrls:skillGateUrls});
    await gate({system:"fixture system",user:"fixture user"});
    const model=ROLES[role].backend_model.split("/")[0];
    assert.equal(calls[0].url,skillGateUrls[model]+"/v1/chat/completions");
    assert.equal(calls[0].body.model,ROLES[role].backend_model);
    assert.equal(calls[0].body.chat_template_kwargs.enable_thinking,ROLES[role].thinking);
    assert.equal(calls[0].options.redirect,"error");
    assert.equal(gate.dispatch_mode,"model_gates");
    const legacy=makeClient({...opts,dispatchMode:"legacy",baseUrl:"http://127.0.0.1:18080"});
    await legacy({system:"fixture system",user:"fixture user"});
    assert.equal(calls[1].url,"http://127.0.0.1:18080/v1/chat/completions");
    assert.deepEqual(calls[0].body,calls[1].body);
  });
  test("Skill benchmark rejects invalid Gate without fallback and redacts errors: "+role,async()=>{
    let calls=0;
    const opts={dispatchMode:"model_gates",baseUrl:"http://127.0.0.1:18080",apiKey:"fixture",runtimeContextTokens:8192,fetchImpl:async()=>{calls++;return new Response("PRIVATE_BACKEND_MARKER",{status:503});}};
    assert.throws(()=>makeClient({...opts,modelGateBaseUrls:{coder:skillGateUrls.coder}}),e=>e.code==="AI_CORE_GATE_CONFIG_INVALID");
    assert.throws(()=>makeClient({...opts,modelGateBaseUrls:{...skillGateUrls,granite:"https://example.invalid"}}),e=>e.code==="AI_CORE_GATE_CONFIG_INVALID");
    assert.throws(()=>makeClient({...opts,dispatchMode:"invalid"}),/SKILL_BENCHMARK_DISPATCH_MODE_INVALID/);
    assert.equal(calls,0);
    const caller=makeClient({...opts,modelGateBaseUrls:skillGateUrls});
    await assert.rejects(caller({system:"fixture",user:"fixture"}),e=>e.code==="AI_CORE_HTTP"&&e.status===503&&!e.message.includes("PRIVATE_BACKEND_MARKER"));
    assert.equal(calls,1);
  });
}

test("Qwen thinking AB reuses scored cases and existing local command Gate",async()=>{
  const sent=[];const {QWEN_MODEL}=require("../adapters/command-model-gate.js");
  const adapter={callCommandModel:async(model,o)=>{sent.push({model,...o});const c=require("../control/model-ab-benchmark.js").benchmarkCases("local_reviewer").find(x=>x.id===JSON.parse(o.user).benchmark_case);return{model_id:QWEN_MODEL,content:JSON.stringify(perfectLocal(c)),finish_reason:"stop",telemetry:{prompt_tokens:10,completion_tokens:5,total_tokens:15}};}};
  const result=await runModelAbBenchmark({role:"local_reviewer",axis:"thinking",candidate:true,qwenAdapter:adapter,qwenMaxTokens:2048});
  assert.equal(result.baseline.model,QWEN_MODEL);assert.equal(result.baseline.thinking,false);assert.equal(result.candidate.thinking,true);assert.equal(result.cases[0].baseline.finish_reason,"stop");assert.equal(result.cases[0].candidate.finish_reason,"stop");assert.equal(result.promotion_authorized,false);assert.equal(result.quality.baseline,result.quality.max);
  assert.ok(sent.every(x=>x.model==="qwen35"&&x.dataClass==="LOCAL_ONLY"&&x.maxTokens===2048));
  for(let i=0;i<sent.length;i+=2){assert.equal(sent[i].system,sent[i+1].system);assert.equal(sent[i].user,sent[i+1].user);assert.notEqual(sent[i].thinkingOverride,sent[i+1].thinkingOverride);}
  await assert.rejects(()=>runModelAbBenchmark({role:"local_reviewer",axis:"thinking",candidate:true,qwenAdapter:adapter}),/QWEN_THINKING_BENCHMARK_OPTIONS_INVALID/);
});


test("Qwen Thinking counts incomplete final answers as failures and continues every paired case",async()=>{
 const {QWEN_MODEL}=require("../adapters/command-model-gate.js");const seen=[];
 const cases=require("../control/model-ab-benchmark.js").benchmarkCases("local_reviewer");
 const adapter={callCommandModel:async(model,o)=>{const id=JSON.parse(o.user).benchmark_case;seen.push([id,o.thinkingOverride]);if(id===cases[0].id&&o.thinkingOverride){throw Object.assign(Error("COMMAND_GATE_INCOMPLETE_RESPONSE"),{code:"COMMAND_GATE_INCOMPLETE_RESPONSE",meta:{completion_kind:"OUTPUT_LIMIT",telemetry:{prompt_tokens:10,completion_tokens:100,total_tokens:110}}});}return{model_id:QWEN_MODEL,content:JSON.stringify(perfectLocal(cases.find(c=>c.id===id))),telemetry:{prompt_tokens:10,completion_tokens:5,total_tokens:15}};}};
 const result=await runModelAbBenchmark({role:"local_reviewer",axis:"thinking",candidate:true,qwenAdapter:adapter,qwenMaxTokens:2048});
 assert.equal(seen.length,cases.length*2);assert.equal(result.cases[0].candidate.completion,"INCOMPLETE");assert.equal(result.cases[0].candidate.completion_kind,"OUTPUT_LIMIT");assert.equal(result.cases[0].candidate.score,0);assert.equal(result.completion.candidate.incomplete,1);assert.equal(result.completion.baseline.incomplete,0);assert.equal(result.quality.assessment,"QUALITY_REGRESSION");assert.equal(result.promotion_authorized,false);
 const failed={callCommandModel:async()=>{throw Object.assign(Error("COMMAND_GATE_TRANSPORT_FAILED"),{code:"COMMAND_GATE_TRANSPORT_FAILED"});}};
 await assert.rejects(()=>runModelAbBenchmark({role:"local_reviewer",axis:"thinking",candidate:true,qwenAdapter:failed,qwenMaxTokens:2048}),/COMMAND_GATE_TRANSPORT_FAILED/);
});


test("Qwen thinking AB scores malformed final JSON zero and still completes all pairs",async()=>{
 const {QWEN_MODEL}=require("../adapters/command-model-gate.js"),cases=require("../control/model-ab-benchmark.js").benchmarkCases("local_reviewer"),seen=[];
 const adapter={callCommandModel:async(model,o)=>{const id=JSON.parse(o.user).benchmark_case;seen.push([id,o.thinkingOverride]);return{model_id:QWEN_MODEL,content:id===cases[0].id&&o.thinkingOverride?"{invalid":JSON.stringify(perfectLocal(cases.find(c=>c.id===id))),telemetry:{prompt_tokens:10,completion_tokens:5,total_tokens:15}};}};
 const result=await runModelAbBenchmark({role:"local_reviewer",axis:"thinking",candidate:true,qwenAdapter:adapter,qwenMaxTokens:2048});
 assert.equal(seen.length,cases.length*2);assert.equal(result.cases[0].candidate.completion_kind,"INVALID_JSON");assert.equal(result.cases[0].candidate.score,0);assert.equal(result.completion.candidate.incomplete,1);assert.equal(result.quality.assessment,"QUALITY_REGRESSION");assert.equal(result.promotion_authorized,false);
});
