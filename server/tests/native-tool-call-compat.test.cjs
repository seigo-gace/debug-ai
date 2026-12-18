"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {normalizeNativeToolCalls,nativeResearchToolDefinitions}=require("../adapters/native-tool-call-compat.js");
const {researcherAcquisitionResponseFormat,executeCommandModel}=require("../adapters/command-model-gate.js");
const {SCOUT_ACQUIRE_ENVELOPE}=require("../control/invocation-compiler.js");
const {PERSONAL_MODEL_IDS}=require("../roles.js");

test("Qwen-Agent/OpenAI native function calls normalize into the existing Tool Loop envelope",()=>{
  const content=normalizeNativeToolCalls({tool_calls:[{id:"1",type:"function",function:{name:"knowledge.search",arguments:'{"query":"ast-grep"}'}}]},{allowedNames:["knowledge.search"]});
  assert.deepEqual(JSON.parse(content),{tool_requests:[{tool:"knowledge.search",arguments:{query:"ast-grep"},reason:"Provider-native function call selected an admitted read-only Tool."}]});
});

test("Qwen-Agent internal function_call records are accepted only for admitted tools",()=>{
  const content=normalizeNativeToolCalls({function_call:{name:"knowledge.search",arguments:{query:"pinned source"}}},{allowedNames:["knowledge.search"]});
  assert.equal(JSON.parse(content).tool_requests[0].tool,"knowledge.search");
  assert.throws(()=>normalizeNativeToolCalls({function_call:{name:"source.write",arguments:"{}"}},{allowedNames:["knowledge.search"]}),error=>error.code==="NATIVE_TOOL_CALL_NOT_ADMITTED");
  assert.throws(()=>normalizeNativeToolCalls({function_call:{name:"knowledge.search",arguments:"[]"}},{allowedNames:["knowledge.search"]}),error=>error.code==="NATIVE_TOOL_CALL_ARGUMENTS_INVALID");
});

test("duplicate provider representations of one native call are collapsed before the count bound",()=>{
  const content=normalizeNativeToolCalls({
    tool_calls:[{id:"call-1",type:"function",function:{name:"knowledge.search",arguments:'{"query":"asset"}'}}],
    content:[{type:"function_call",function:{name:"knowledge.search",arguments:'{"query":"asset"}'}}]
  },{allowedNames:["knowledge.search"],maxCalls:1});
  assert.deepEqual(JSON.parse(content).tool_requests,[{tool:"knowledge.search",arguments:{query:"asset"},reason:"Provider-native function call selected an admitted read-only Tool."}]);
});

test("distinct native calls still obey the bounded count",()=>{
  assert.throws(()=>normalizeNativeToolCalls({tool_calls:[
    {function:{name:"knowledge.search",arguments:'{"query":"a"}'}},
    {function:{name:"knowledge.search",arguments:'{"query":"b"}'}},
  ]},{allowedNames:["knowledge.search"],maxCalls:1}),error=>error.code==="NATIVE_TOOL_CALL_COUNT_INVALID");
});

test("native function definitions are projected from the existing typed acquisition contract",()=>{
  const defs=nativeResearchToolDefinitions(researcherAcquisitionResponseFormat(),["knowledge.search"]);
  assert.equal(defs.length,1);
  assert.equal(defs[0].type,"function");
  assert.equal(defs[0].function.name,"knowledge.search");
  assert.equal(defs[0].function.parameters.required.includes("query"),true);
});


test("the Gate accepts a native Qwen tool call and hands it to the existing envelope",async()=>{
  const model="qwen38",id=PERSONAL_MODEL_IDS[model],spec={origin:"http://127.0.0.1:18188",model_id:id,runtime_context_tokens:8192,max_output_tokens:2048};
  let request=null;
  const response=value=>({ok:true,status:200,body:null,text:async()=>JSON.stringify(value)});
  const out=await executeCommandModel({model,spec,options:{system:"acquire",user:"find one asset",maxTokens:512,deadlineAt:Date.now()+10000,dataClass:"LOCAL_ONLY",outputEnvelope:SCOUT_ACQUIRE_ENVELOPE,researchAcquisition:true,nativeToolCalls:true,nativeToolNames:["knowledge.search"]},fetchImpl:async(_,options)=>{
    if(options.method==="GET")return response({object:"list",data:[{object:"model",id}]});
    request=JSON.parse(options.body);
    return response({model:id,choices:[{finish_reason:"tool_calls",message:{content:"",tool_calls:[{id:"call-1",type:"function",function:{name:"knowledge.search",arguments:"{\"query\":\"asset\"}"}}]}}],usage:{prompt_tokens:11,completion_tokens:4,total_tokens:15}});
  },apiKey:"fixture",timeoutMs:10000,externalQualification:false});
  assert.equal(out.content,JSON.stringify({tool_requests:[{tool:"knowledge.search",arguments:{query:"asset"},reason:"Provider-native function call selected an admitted read-only Tool."}]}));
  assert.equal(request.response_format,undefined);
  assert.equal(request.tool_choice,"auto");
  assert.equal(request.tools[0].function.name,"knowledge.search");
});
