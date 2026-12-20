"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {createAiCoreAdapter}=require("../adapters/ai-core.js");
const {QWEN_MODEL}=require("../adapters/command-model-gate.js");
const gate={origin:"http://127.0.0.1:18185",model_id:QWEN_MODEL,runtime_context_tokens:8192,max_output_tokens:2048};
const identity=()=>({ok:true,status:200,text:async()=>JSON.stringify({object:"list",data:[{object:"model",id:QWEN_MODEL}]})});
test("Command Gate preserves truthful local thinking telemetry and explicit budget",async()=>{
  const sent=[];
  const ai=createAiCoreAdapter({
    baseUrl:"http://127.0.0.1:18080",
    apiKey:"synthetic-auth-example",
    dispatchMode:"model_gates",
    modelGateBaseUrls:{granite:"http://127.0.0.1:18181",qwen3:"http://127.0.0.1:18182",ministral:"http://127.0.0.1:18183",coder:"http://127.0.0.1:18184"},
    commandModelGates:{qwen35:gate},
    fetchImpl:async(_,options)=>{
      if(options.method==="GET")return identity();
      sent.push(JSON.parse(options.body));
      return {ok:true,status:200,text:async()=>JSON.stringify({
        model:QWEN_MODEL,
        choices:[{finish_reason:"stop",message:{content:'{"candidate":true}'}}],
        usage:{prompt_tokens:10,completion_tokens:5,total_tokens:15,thinking_tokens:37,claimed_applied:true}
      })};
    }
  });
  const result=await ai.callCommandModel("qwen35",{
    system:"Qualification only",
    user:"Synthetic prompt",
    maxTokens:512,
    reasoningBudgetTokens:256,
    thinkingOverride:true,
    dataClass:"LOCAL_ONLY",
    deadlineAt:Date.now()+10000
  });
  assert.equal(result.telemetry.thinking_tokens,37);
  assert.equal(result.telemetry.claimed_applied,true);
  assert.equal(sent[0].reasoning_budget_tokens,256);
  const missingThinking=ai.callCommandModel("qwen35",{system:"x",user:"y",maxTokens:512,reasoningBudgetTokens:256,dataClass:"LOCAL_ONLY",deadlineAt:Date.now()+10000});
  await assert.rejects(missingThinking,error=>error.code==="COMMAND_REASONING_BUDGET_REQUIRES_THINKING");
  const invalid=ai.callCommandModel("qwen35",{system:"x",user:"y",maxTokens:512,reasoningBudgetTokens:0,thinkingOverride:true,dataClass:"LOCAL_ONLY",deadlineAt:Date.now()+10000});
  await assert.rejects(invalid,error=>error.code==="COMMAND_REASONING_BUDGET_INVALID");
});
