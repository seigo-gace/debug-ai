"use strict";

// Narrow provider-boundary compatibility with Qwen-Agent's function-call
// message shape. This is intentionally not an agent framework or a second
// executor: the existing Gate, Tool Loop, evidence policy and RunAuthority
// remain authoritative after normalization.
const MAX_NATIVE_TOOL_CALLS=8;
const TOOL_NAME=/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

function nativeToolError(code,meta={}){
  const error=new Error(code);
  error.code=code;
  error.meta=meta;
  return error;
}

function parseArguments(value,index){
  const parsed=typeof value==="string"?(()=>{try{return JSON.parse(value);}catch{throw nativeToolError("NATIVE_TOOL_CALL_ARGUMENTS_INVALID",{index});}})():value;
  if(!parsed||typeof parsed!=="object"||Array.isArray(parsed))throw nativeToolError("NATIVE_TOOL_CALL_ARGUMENTS_INVALID",{index});
  return parsed;
}

function functionCallOf(item){
  if(!item||typeof item!=="object"||Array.isArray(item))return null;
  if(item.function&&typeof item.function==="object")return item.function;
  if(item.function_call&&typeof item.function_call==="object")return item.function_call;
  if(typeof item.name==="string"&&(item.arguments!==undefined||item.parameters!==undefined))return item;
  return null;
}

function normalizeNativeToolCalls(message,{allowedNames=null,maxCalls=MAX_NATIVE_TOOL_CALLS}={}){
  if(!message||typeof message!=="object"||Array.isArray(message))return null;
  const calls=[];
  if(Array.isArray(message.tool_calls))calls.push(...message.tool_calls);
  if(message.function_call!==undefined)calls.push(message.function_call);
  // Qwen-Agent's internal message representation uses function_call records;
  // some compatible transports place those records in content blocks.
  if(Array.isArray(message.content))for(const block of message.content){
    if(block&&typeof block==="object"&&(block.function_call||block.function||block.type==="function_call"||block.type==="tool_call"))calls.push(block);
  }
  if(!calls.length)return null;
  // Providers may expose the same native call both in `tool_calls` and in a
  // content/function_call block. Treat byte-equivalent semantic calls as one
  // request before enforcing the bounded call count; never collapse distinct
  // tools or arguments and never increase the admitted maximum.
  const unique=[];const seen=new Set();
  for(const item of calls){
    const fn=functionCallOf(item);
    const key=JSON.stringify({name:typeof fn?.name==='string'?fn.name.trim():'',arguments:fn?.arguments??fn?.parameters??null});
    if(seen.has(key))continue;seen.add(key);unique.push(item);
  }
  if(!Number.isSafeInteger(maxCalls)||maxCalls<1||unique.length>maxCalls)throw nativeToolError("NATIVE_TOOL_CALL_COUNT_INVALID",{count:unique.length,observed_count:calls.length,maxCalls});
  const allowed=allowedNames==null?null:new Set(allowedNames);
  const tool_requests=unique.map((item,index)=>{
    const fn=functionCallOf(item);
    const name=typeof fn?.name==="string"?fn.name.trim():"";
    if(!TOOL_NAME.test(name))throw nativeToolError("NATIVE_TOOL_CALL_NAME_INVALID",{index});
    if(allowed&&!allowed.has(name))throw nativeToolError("NATIVE_TOOL_CALL_NOT_ADMITTED",{index,tool:name});
    const args=parseArguments(fn.arguments??fn.parameters,index);
    const reason=typeof fn.reason==="string"&&fn.reason.trim()?fn.reason.trim():"Provider-native function call selected an admitted read-only Tool.";
    return {tool:name,arguments:args,reason};
  });
  return JSON.stringify({tool_requests});
}

function nativeResearchToolDefinitions(responseFormat,allowedNames){
  const allowed=new Set(Array.isArray(allowedNames)?allowedNames:[]);
  const variants=responseFormat?.schema?.properties?.tool_requests?.items?.anyOf;
  if(!Array.isArray(variants))return [];
  return variants.flatMap(variant=>{
    const name=variant?.properties?.tool?.enum?.[0];
    const parameters=variant?.properties?.arguments;
    if(typeof name!=="string"||!allowed.has(name)||!parameters)return [];
    return [{type:"function",function:{name,description:"Admitted read-only research Tool. The runtime validates and executes this call.",parameters}}];
  });
}

module.exports={MAX_NATIVE_TOOL_CALLS,normalizeNativeToolCalls,nativeResearchToolDefinitions};
