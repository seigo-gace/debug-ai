"use strict";

const {createHash}=require("node:crypto");
const {performance}=require("node:perf_hooks");
const {resolveBoundedReasoningBudgets}=require("../control/model-profiles.js");
const {
  readInferenceWeightIdentity,
  bindExpectedWeight,
  readLocalTokenBudget,
  readGateErrorDiagnostics,chatDispatchDigests,reportedGateErrorCode,reportedGateRecovery
}=require("./chat-model-gate.js");

async function readJson(r,limit){
  if(!r?.ok||r.status!==200){await r?.body?.cancel?.();fail("CHAT_GATE_HTTP");}
  const chunks=[];let n=0;
  if(!r.body)fail("CHAT_GATE_RESPONSE_INVALID");
  for await(const part of r.body){const b=Buffer.from(part);n+=b.length;if(n>limit)fail("CHAT_GATE_RESPONSE_TOO_LARGE");chunks.push(b);}
  try{return JSON.parse(Buffer.concat(chunks).toString("utf8"));}catch{fail("CHAT_GATE_RESPONSE_INVALID");}
}

const THINK_OPEN="<think>\n";
const THINK_CLOSE="</think>";

function fail(code,meta){const e=new Error(code);e.code=code;if(meta)e.meta=meta;if(meta?.upstream_generation_recovery||meta?.outcome_unknown===true)e.outcome_unknown=true;throw e;}
function usageTokens(usage){const n=usage?.completion_tokens;return Number.isInteger(n)&&n>=0?n:null;}
function reasoningDigest(text){return createHash("sha256").update(text).digest("hex");}
function extractAnswerAfterLastThink(content){
  if(typeof content!=="string"||!content.trim())return "";
  const marker=THINK_CLOSE;
  let idx=content.lastIndexOf(marker);
  if(idx===-1)return /<think(?:\s|>)/i.test(content)?"":content.trim();
  return content.slice(idx+marker.length).replace(/^\s+/,"");
}
function buildThinkPrefill(reasoning){
  const body=typeof reasoning==="string"?reasoning.trim():"";
  return `${THINK_OPEN}${body}\n${THINK_CLOSE}\n\n`;
}
function truncateReasoningForPrefill(reasoning,maxChars){
  if(typeof reasoning!=="string"||!reasoning.trim())return "";
  if(reasoning.length<=maxChars)return reasoning;
  return reasoning.slice(reasoning.length-maxChars);
}

async function readReasoningPhaseOneStream(response,modelId,onDelta,{onChunk=null,includeMetrics=false}={}){
  if(!response?.ok||response.status!==200||!response.headers.get("content-type")?.toLowerCase().startsWith("text/event-stream")){await response?.body?.cancel?.();fail("CHAT_STREAM_HTTP");}
  if(!response.body)fail("CHAT_STREAM_INCOMPLETE");
  const decoder=new TextDecoder("utf-8",{fatal:true});
  let pending="",content="",reasoning="",finish=null,done=false,bytes=0,usage=null,timings=null;
  const numbers=(value,keys)=>Object.fromEntries(keys.filter(k=>typeof value?.[k]==="number"&&Number.isFinite(value[k])&&value[k]>=0).map(k=>[k,value[k]]));
  function event(raw){
    const lines=raw.replace(/\r\n/g,"\n").split("\n");
    const data=lines.filter(x=>x.startsWith("data:")).map(x=>x.slice(5).trimStart()).join("\n");
    if(!done&&lines.filter(x=>/^event(?::|$)/.test(x)).length===1&&lines.some(x=>/^event: ?error$/.test(x))){
      const code=reportedGateErrorCode(data),recovery=reportedGateRecovery(data,code);
      if(recovery)fail("CHAT_STREAM_UPSTREAM_FAILED",{dispatch_mode:"model_gates",upstream_reported_code:code,upstream_generation_recovery:recovery,dispatch_started:true,retryable:false});
    }
    if(lines.some(line=>/^event(?::|$)/.test(line)&&line.slice(6).replace(/^ /,"")!=="message"))fail("CHAT_STREAM_EVENT_INVALID");
    if(!data){if(lines.some(x=>x.startsWith("event:")&&!x.includes("message")))fail("CHAT_STREAM_EVENT_INVALID");return;}
    if(done)fail("CHAT_STREAM_AFTER_DONE");
    if(data==="[DONE]"){done=true;return;}
    let v;try{v=JSON.parse(data);}catch{fail("CHAT_STREAM_JSON_INVALID");}
    if(v?.error)fail("CHAT_STREAM_UPSTREAM_FAILED");
    if(v.model!==modelId||!Array.isArray(v.choices)||v.choices.length>1)fail("CHAT_STREAM_IDENTITY_INVALID");
    if(includeMetrics&&(finish!==null||v.choices[0]?.finish_reason!=null)){
      if(Object.hasOwn(v,"usage"))usage=require("./provider-telemetry.js").normalizeProviderUsage(v.usage);
      if(Object.hasOwn(v,"timings"))timings=v.timings&&typeof v.timings==="object"&&!Array.isArray(v.timings)?numbers(v.timings,["prompt_ms","prompt_eval_ms","predicted_ms","decode_ms","cache_hit_tokens","cached_tokens","cache_n","cache_miss_tokens","prompt_n"]):null;
    }
    if(!v.choices.length)return;
    const choice=v.choices[0],d=choice?.delta;
    if(!d||typeof d!=="object"||d.tool_calls?.length||d.function_call)fail("CHAT_STREAM_DELTA_INVALID");
    if(d.content!==undefined&&d.content!==null&&typeof d.content!=="string")fail("CHAT_STREAM_DELTA_INVALID");
    if(d.reasoning_content!==undefined&&d.reasoning_content!==null&&typeof d.reasoning_content!=="string")fail("CHAT_STREAM_DELTA_INVALID");
    if(typeof d.reasoning_content==="string"&&d.reasoning_content){if(finish!==null)fail("CHAT_STREAM_AFTER_FINISH");reasoning+=d.reasoning_content;}
    if(typeof d.content==="string"&&d.content){
      if(finish!==null)fail("CHAT_STREAM_AFTER_FINISH");
      content+=d.content;
      // Fallback stream content can contain raw <think> blocks. Only the
      // extracted answer is emitted after the stream is verified.
    }
    if(choice.finish_reason!==null&&choice.finish_reason!==undefined){
      if(finish!==null||!["stop","length"].includes(choice.finish_reason))fail("CHAT_STREAM_FINISH_INVALID");
      finish=choice.finish_reason;
    }
  }
  function drain(){while(true){const m=/\r?\n\r?\n/.exec(pending);if(!m)break;event(pending.slice(0,m.index));pending=pending.slice(m.index+m[0].length);}}
  for await(const chunk of response.body){bytes+=chunk.length;if(onChunk)onChunk(chunk.length);if(bytes>2*1024*1024)fail("CHAT_STREAM_TOO_LARGE");pending+=decoder.decode(chunk,{stream:true});drain();}
  pending+=decoder.decode();drain();
  if(pending.trim()||!done||!finish)fail("CHAT_STREAM_INCOMPLETE");
  return {content,reasoning,finish_reason:finish,usage,timings};
}

async function dispatchCompletion({fetchImpl,url,req,headers,body,expectStream,phase}){
  let response;try{response=await fetchImpl(url,{...req,method:"POST",headers,body:JSON.stringify(body)});}catch{fail("CHAT_GATE_TRANSPORT_FAILED",{phase,dispatch_mode:"model_gates",dispatch_started:true,retryable:false,outcome_unknown:true});}
  if(!response?.ok||response.status!==200){
    const diagnostic=await readGateErrorDiagnostics(response);
    fail(expectStream?"CHAT_STREAM_HTTP":"CHAT_GATE_HTTP",{phase,status:response?.status??null,upstream_reported_code:diagnostic.code,confirmed_admission:diagnostic.confirmed_admission,...(diagnostic.recovery?{dispatch_mode:"model_gates",upstream_generation_recovery:diagnostic.recovery,dispatch_started:true,retryable:false}:{})});
  }
  return response;
}

async function runBoundedReasoningCompletion({
  model,
  spec,
  messages,
  budgets,
  fetchImpl,
  req,
  headers,
  modelId,
  expectedBinding,
  onDelta=null,
  streamPhaseOne=true,
  responseFormat=null,
  temperature=0.2,
  dispatchBudget=null
}){
  const started=performance.now();
  const telemetry={phases:[],reasoning_char_length:0,reasoning_digest:null};
  let weightIdentity=null,localBudget=null,usageReasoning=null,usageAnswer=null;
  const phaseOneBody={
    model:modelId,
    messages,
    max_tokens:budgets.reasoning_budget_tokens,
    temperature,
    stream:streamPhaseOne,
    ...(streamPhaseOne?{stream_options:{include_usage:true}}:{}),
    chat_template_kwargs:{enable_thinking:false},
    ...(responseFormat?{response_format:responseFormat}:{})
  };
  await dispatchBudget?.({kind:"MODEL_REQUEST"});
  const phaseOneResponse=await dispatchCompletion({fetchImpl,url:spec.origin+"/v1/chat/completions",req,headers,body:phaseOneBody,expectStream:streamPhaseOne,phase:1});
  try{
    weightIdentity=readInferenceWeightIdentity(phaseOneResponse,model,modelId,expectedBinding);
    localBudget=readLocalTokenBudget(phaseOneResponse,budgets.reasoning_budget_tokens);
  }catch(e){await phaseOneResponse.body?.cancel?.();throw e;}
  const phaseOneStarted=performance.now();
  let phaseOne;
  if(streamPhaseOne){
    phaseOne=await readReasoningPhaseOneStream(phaseOneResponse,modelId,onDelta,{includeMetrics:true});
  }else{
    const envelope=await readJson(phaseOneResponse,2*1024*1024);
    const choice=envelope.choices?.[0];
    if(envelope.model!==modelId||!choice)fail("CHAT_GATE_RESPONSE_INVALID");
    phaseOne={
      content:typeof choice.message?.content==="string"?choice.message.content:"",
      reasoning:typeof choice.message?.reasoning_content==="string"?choice.message.reasoning_content:"",
      finish_reason:choice.finish_reason,
      usage:require("./provider-telemetry.js").normalizeProviderUsage(envelope.usage)
    };
  }
  const phaseOneMs=Math.max(0,Math.round(performance.now()-phaseOneStarted));
  usageReasoning=Number.isSafeInteger(phaseOne.usage?.thinking_tokens)&&phaseOne.usage.thinking_tokens>=0?phaseOne.usage.thinking_tokens:null;
  const phaseOneAnswer=extractAnswerAfterLastThink(phaseOne.content);
  telemetry.reasoning_char_length=phaseOne.reasoning.length;
  telemetry.reasoning_digest=phaseOne.reasoning?reasoningDigest(phaseOne.reasoning):null;
  telemetry.phases.push(Object.freeze({
    phase:1,
    ...chatDispatchDigests(phaseOneBody,JSON.stringify(phaseOneBody)),
    prompt_tokens:Number.isFinite(phaseOne.usage?.prompt_tokens)?phaseOne.usage.prompt_tokens:null,
    completion_tokens:usageTokens(phaseOne.usage),total_tokens:Number.isFinite(phaseOne.usage?.total_tokens)?phaseOne.usage.total_tokens:null,
    elapsed_ms:phaseOneMs,
    finish_reason:phaseOne.finish_reason,
    reasoning_tokens:usageReasoning,
    answer_tokens:phaseOneAnswer?(usageReasoning===null||usageTokens(phaseOne.usage)===null||usageReasoning>usageTokens(phaseOne.usage)?null:usageTokens(phaseOne.usage)-usageReasoning):0,
    content_chars:phaseOne.content.length,
    reasoning_chars:phaseOne.reasoning.length
  }));
  await dispatchBudget?.({kind:"MODEL_USAGE",total_tokens:Number.isSafeInteger(phaseOne.usage?.total_tokens)?phaseOne.usage.total_tokens:null});
  if(phaseOneAnswer){
    if(onDelta)onDelta(phaseOneAnswer);
    return Object.freeze({
      content:phaseOneAnswer,
      finish_reason:phaseOne.finish_reason,
      elapsed_ms:Math.round(performance.now()-started),
      weight_identity:weightIdentity??undefined,
      local_context_budget:localBudget??undefined,
      bounded_reasoning:Object.freeze({...telemetry,phases:Object.freeze([...telemetry.phases])})
    });
  }
  if(!phaseOne.reasoning.trim())fail("DASD_REASONING_BUDGET_EXHAUSTED_NO_ANSWER",{bounded_reasoning:telemetry});
  const reserveChars=Math.max(512,(budgets.answer_budget_tokens+budgets.reasoning_budget_tokens)*2);
  const prefill=buildThinkPrefill(truncateReasoningForPrefill(phaseOne.reasoning,Math.max(256,spec.runtime_context_tokens*4-reserveChars)));
  const phaseTwoMessages=[...messages,{role:"assistant",content:prefill}];
  const phaseTwoBody={
    model:modelId,
    messages:phaseTwoMessages,
    max_tokens:budgets.answer_budget_tokens,
    temperature,
    stream:false,
    chat_template_kwargs:{enable_thinking:false},
    ...(responseFormat?{response_format:responseFormat}:{})
  };
  const phaseTwoStarted=performance.now();
  await dispatchBudget?.({kind:"MODEL_REQUEST"});
  const phaseTwoResponse=await dispatchCompletion({fetchImpl,url:spec.origin+"/v1/chat/completions",req,headers,body:phaseTwoBody,expectStream:false,phase:2});
  let phaseTwoWeight=null,phaseTwoBudget=null;
  try{
    phaseTwoWeight=readInferenceWeightIdentity(phaseTwoResponse,model,modelId,expectedBinding);
    phaseTwoBudget=readLocalTokenBudget(phaseTwoResponse,budgets.answer_budget_tokens);
  }catch(e){await phaseTwoResponse.body?.cancel?.();throw e;}
  const envelope=await readJson(phaseTwoResponse,2*1024*1024);
  const choice=envelope.choices?.[0];
  if(envelope.model!==modelId||envelope.choices?.length!==1||typeof choice?.message?.content!=="string"||choice.message.tool_calls?.length||!["stop","length"].includes(choice.finish_reason))fail("CHAT_GATE_RESPONSE_INVALID");
  const finalUsage=require("./provider-telemetry.js").normalizeProviderUsage(envelope.usage);
  usageAnswer=usageTokens(finalUsage);
  const answer=extractAnswerAfterLastThink(choice.message.content);
  const phaseTwoMs=Math.max(0,Math.round(performance.now()-phaseTwoStarted));
  telemetry.phases.push(Object.freeze({
    phase:2,
    ...chatDispatchDigests(phaseTwoBody,JSON.stringify(phaseTwoBody)),
    prompt_tokens:Number.isFinite(finalUsage?.prompt_tokens)?finalUsage.prompt_tokens:null,
    completion_tokens:usageAnswer,total_tokens:Number.isFinite(finalUsage?.total_tokens)?finalUsage.total_tokens:null,
    elapsed_ms:phaseTwoMs,
    finish_reason:choice.finish_reason,
    reasoning_tokens:Number.isSafeInteger(finalUsage?.thinking_tokens)&&finalUsage.thinking_tokens>=0?finalUsage.thinking_tokens:null,
    answer_tokens:Number.isSafeInteger(finalUsage?.thinking_tokens)&&finalUsage.thinking_tokens>=0&&usageAnswer!==null&&finalUsage.thinking_tokens<=usageAnswer?usageAnswer-finalUsage.thinking_tokens:null,
    content_chars:choice.message.content.length,
    reasoning_chars:0
  }));
  await dispatchBudget?.({kind:"MODEL_USAGE",total_tokens:Number.isSafeInteger(finalUsage?.total_tokens)?finalUsage.total_tokens:null});
  if(!answer.trim())fail("DASD_REASONING_BUDGET_EXHAUSTED_NO_ANSWER",{bounded_reasoning:telemetry});
  if(onDelta)onDelta(answer);
  if(phaseTwoWeight)weightIdentity=phaseTwoWeight;
  if(phaseTwoBudget)localBudget=phaseTwoBudget;
  return Object.freeze({
    content:answer,
    finish_reason:choice.finish_reason,
    elapsed_ms:Math.round(performance.now()-started),
    weight_identity:weightIdentity??undefined,
    local_context_budget:localBudget??undefined,
    bounded_reasoning:Object.freeze({...telemetry,phases:Object.freeze([...telemetry.phases])})
  });
}

async function executeBoundedReasoningForChat({spec,model,options,fetchImpl,apiKey,transport,timeoutMs,queueWaitMs=0,systemPrompt}){
  const budgets=resolveBoundedReasoningBudgets(model,options.boundedReasoning??{});
  const remaining=Math.min(timeoutMs,options.deadlineAt-Date.now());
  if(remaining<=0)fail("CHAT_DEADLINE_EXPIRED");
  const deadline=AbortSignal.timeout(Math.max(1,Math.floor(remaining)));
  const signal=options.signal?AbortSignal.any([options.signal,deadline]):deadline;
  const headers={authorization:"Bearer "+apiKey,"content-type":"application/json","X-AI-Core-Client":"debug-ai"};
  const req={headers,dispatcher:transport,signal,redirect:"error"};
  const identity=await readJson(await fetchImpl(spec.origin+"/v1/models",{...req,method:"GET"}),16384);
  if(identity.object!=="list"||identity.data?.length!==1||identity.data[0]?.id!==spec.model_id)fail("CHAT_MODEL_IDENTITY_MISMATCH");
  if(signal.aborted)fail("CHAT_CANCELLED");
  const expectedBinding=bindExpectedWeight(headers,options.expectedWeightBinding);
  const messages=[{role:"system",content:systemPrompt},...options.messages];
  const result=await runBoundedReasoningCompletion({
    model,
    spec,
    messages,
    budgets,
    fetchImpl,
    req,
    headers,
    modelId:spec.model_id,
    expectedBinding,
    onDelta:options.onDelta??null,
    streamPhaseOne:true
  });
  if(signal.aborted)fail("CHAT_CANCELLED");
  return {...result,model_id:spec.model_id,queue_wait_ms:queueWaitMs};
}

async function executeBoundedReasoningForCommand({model,spec,options,fetchImpl,apiKey,transport,signal,headersBase,responseFormat=null,budgetOverrides=null}){
  const budgets=resolveBoundedReasoningBudgets(model,budgetOverrides??{});
  const headers={...headersBase};
  const req={dispatcher:transport,signal,redirect:"error"};
  const messages=[{role:"system",content:options.system},{role:"user",content:options.user}];
  return runBoundedReasoningCompletion({
    model,
    spec,
    messages,
    budgets,
    fetchImpl,
    req,
    headers,
    modelId:spec.model_id,
    expectedBinding:options.expectedWeightBinding??null,
    onDelta:null,
    streamPhaseOne:true,
    responseFormat,
    temperature:0,
    dispatchBudget:options.dispatchBudget??null
  });
}

module.exports={
  THINK_OPEN,
  THINK_CLOSE,
  extractAnswerAfterLastThink,
  buildThinkPrefill,
  truncateReasoningForPrefill,
  readReasoningPhaseOneStream,
  runBoundedReasoningCompletion,
  executeBoundedReasoningForChat,
  executeBoundedReasoningForCommand
};