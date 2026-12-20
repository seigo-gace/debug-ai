"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {LEVELS,selectMimoReasoningBudget}=require("../control/reasoning-budget-policy.js");

test("MiMo policy chooses a small initial budget for a compact task",()=>{
  assert.equal(selectMimoReasoningBudget({model:"mimo9b",role:"code_scout",user:"Inspect src/index.cjs"}),LEVELS.low);
});

test("MiMo policy increases initial budget from structural task signals",()=>{
  const task=[
    "Implement and verify the requested change across src/a.cjs, src/b.cjs and test/a.test.cjs.",
    "Preserve the existing contract; if the test fails, identify the cause, correct only the affected path, and rerun the relevant checks.",
    "Compare the dependency edge, failure evidence, unknowns, and final behavior before returning the result.",
    "{\"acceptance\":[\"source\",\"test\",\"regression\"]}"
  ].join("\n");
  assert.equal(selectMimoReasoningBudget({model:"mimo9b",role:"patch_engineer",user:task}),LEVELS.medium);
});

test("non-MiMo roles stay unchanged and explicit budgets pass through",()=>{
  assert.equal(selectMimoReasoningBudget({model:"qwen38",role:"researcher",user:"many constraints"}),null);
  assert.equal(selectMimoReasoningBudget({model:"mimo9b",role:"code_scout",user:"short",requested:448}),448);
  assert.throws(()=>selectMimoReasoningBudget({model:"mimo9b",role:"code_scout",user:"short",requested:0}),/REASONING_BUDGET_REQUEST_INVALID/);
});

test("MiMo role execution forwards the selected budget to the existing Gate",async()=>{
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
  await ai.callRoleModel("code_scout",executionModelForRole("code_scout","PERSONAL_DEVELOPMENT"),{system:"Inspect the requested source",user:"Inspect src/index.cjs",maxTokens:512,deadlineAt:Date.now()+10000});
  assert.equal(sent.at(-1).reasoning_budget_tokens,LEVELS.low);
  assert.equal(sent.at(-1).chat_template_kwargs.enable_thinking,true);
  await ai.callRoleModel("code_scout",executionModelForRole("code_scout","PERSONAL_DEVELOPMENT"),{system:"Inspect the requested source",user:["Implement and verify across src/a.cjs, src/b.cjs, test/a.test.cjs.","Preserve dependencies and test failures; identify the cause and rerun checks.","{acceptance:[source,test,regression]}","Compare unknowns and final behavior before returning."].join("\n"),maxTokens:512,deadlineAt:Date.now()+10000});
  assert.equal(sent.at(-1).reasoning_budget_tokens,LEVELS.medium);
  assert.equal(sent.at(-1).chat_template_kwargs.enable_thinking,true);
  await ai.callRoleModel("code_scout",executionModelForRole("code_scout","PERSONAL_DEVELOPMENT"),{system:"Inspect",user:"Inspect src/index.cjs",maxTokens:512,thinkingOverride:false,deadlineAt:Date.now()+10000});
  assert.equal(sent.at(-1).chat_template_kwargs.enable_thinking,false);
  assert.equal(Object.hasOwn(sent.at(-1),"reasoning_budget_tokens"),false);
});
