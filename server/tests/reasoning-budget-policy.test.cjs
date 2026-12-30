"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");

test("MiMo role defaults to thinking and preserves an explicit reasoning budget",async()=>{
  const {createAiCoreAdapter}=require("../adapters/ai-core.js");
  const {PERSONAL_MODEL_IDS,PERSONAL_MODEL_PORTS,executionModelForRole}=require("../roles.js");
  const gates=Object.fromEntries(Object.entries(PERSONAL_MODEL_IDS).map(([name,model_id])=>[name,{model_id,origin:`http://127.0.0.1:${PERSONAL_MODEL_PORTS[name]}`,runtime_context_tokens:8192,max_output_tokens:2048}]));
  const sent=[];
  const fetchImpl=async(url,options)=>{
    const gate=Object.values(gates).find(item=>url.startsWith(item.origin));
    if(options.method==="GET")return Response.json({object:"list",data:[{object:"model",id:gate.model_id}]});
    const body=JSON.parse(options.body);sent.push(body);
    return Response.json({model:gate.model_id,choices:[{finish_reason:"stop",message:{content:JSON.stringify({relevant_files:[],call_path:[],excluded_files:[],unknowns:[],contract_mismatch:null})}}],usage:{prompt_tokens:10,completion_tokens:5,total_tokens:15}});
  };
  const ai=createAiCoreAdapter({baseUrl:"http://127.0.0.1:18187",apiKey:"test",dispatchMode:"model_gates",commandModelGates:gates,personalDevelopment:true,runtimeContextTokens:8192,dispatcher:{},fetchImpl});
  await ai.callRoleModel("code_scout",executionModelForRole("code_scout","PERSONAL_DEVELOPMENT"),{system:"Inspect the requested source",user:"Inspect src/index.cjs",maxTokens:512,reasoningBudgetTokens:256,deadlineAt:Date.now()+10000});
  assert.equal(sent.at(-1).chat_template_kwargs.enable_thinking,true);
  assert.equal(sent.at(-1).reasoning_budget_tokens,256);
});

test("MiMo explicit non-thinking remains available and does not invent a budget",async()=>{
  const {createAiCoreAdapter}=require("../adapters/ai-core.js");
  const {PERSONAL_MODEL_IDS,PERSONAL_MODEL_PORTS,executionModelForRole}=require("../roles.js");
  const gates=Object.fromEntries(Object.entries(PERSONAL_MODEL_IDS).map(([name,model_id])=>[name,{model_id,origin:`http://127.0.0.1:${PERSONAL_MODEL_PORTS[name]}`,runtime_context_tokens:8192,max_output_tokens:2048}]));
  const sent=[];
  const fetchImpl=async(url,options)=>{
    const gate=Object.values(gates).find(item=>url.startsWith(item.origin));
    if(options.method==="GET")return Response.json({object:"list",data:[{object:"model",id:gate.model_id}]});
    const body=JSON.parse(options.body);sent.push(body);
    return Response.json({model:gate.model_id,choices:[{finish_reason:"stop",message:{content:JSON.stringify({relevant_files:[],call_path:[],excluded_files:[],unknowns:[],contract_mismatch:null})}}],usage:{prompt_tokens:10,completion_tokens:5,total_tokens:15}});
  };
  const ai=createAiCoreAdapter({baseUrl:"http://127.0.0.1:18187",apiKey:"test",dispatchMode:"model_gates",commandModelGates:gates,personalDevelopment:true,runtimeContextTokens:8192,dispatcher:{},fetchImpl});
  await ai.callRoleModel("code_scout",executionModelForRole("code_scout","PERSONAL_DEVELOPMENT"),{system:"Inspect",user:"Inspect src/index.cjs",maxTokens:512,thinkingOverride:false,deadlineAt:Date.now()+10000});
  assert.equal(sent.at(-1).chat_template_kwargs.enable_thinking,false);
  assert.equal(Object.hasOwn(sent.at(-1),"reasoning_budget_tokens"),false);
});
