"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {PERSONAL_MODEL_IDS,PERSONAL_MODEL_PORTS,PERSONAL_PLANNER,ROLE_EXECUTION_PROFILES,executionModelForRole}=require("../roles.js");
const {normalizeCommandModelGates}=require("../adapters/command-model-gate.js");
const {createCommandModule,localTaskPacket}=require("../command-module/index.js");
const {createAiCoreAdapter}=require("../adapters/ai-core.js");
const config=()=>Object.fromEntries(Object.entries(PERSONAL_MODEL_IDS).map(([k,model_id])=>[k,{model_id,origin:"http://127.0.0.1:"+PERSONAL_MODEL_PORTS[k],runtime_context_tokens:8192,max_output_tokens:2048}]));
test("personal profile keeps six roles with exact distinct local physical identities",()=>{
  assert.equal(PERSONAL_PLANNER,"deepseek4b");
  assert.equal(Object.keys(ROLE_EXECUTION_PROFILES.PERSONAL_DEVELOPMENT).length,6);
  assert.equal(executionModelForRole("patch_engineer","PERSONAL_DEVELOPMENT"),"mimo9b");
  assert.equal(executionModelForRole("local_reviewer","PERSONAL_DEVELOPMENT"),"qwen38");
  assert.equal(executionModelForRole("patch_engineer","QWEN_CODER"),"coder");
  assert.equal(Object.keys(normalizeCommandModelGates(config())).length,4);
  const wrong=config();wrong.deepseek4b.model_id=PERSONAL_MODEL_IDS.qwen38;
  assert.throws(()=>normalizeCommandModelGates(wrong),{code:"COMMAND_GATE_MODEL_ID_INVALID"});
});
test("personal command uses downloaded local planner and never calls external teacher",async()=>{
  const calls=[];
  const plan={disposition:"PLAN",expected_decision:"inspect source",action_plan:["inspect"],model_selection:{roles:["code_scout"],policy:"local"},tool_selection:"read",correction:"verify",verification:"test",completion_criteria:"evidence",evidence_refs:[],unknowns:[]};
  const module=createCommandModule({aiCore:{planning_model:"deepseek4b",commandModelStatus:()=>({configured_models:["deepseek4b","qwen38","mimo9b","dasd4b"]}),callCommandModel:async model=>{calls.push(model);return {content:JSON.stringify(plan)}}}});
  const packet=localTaskPacket({case_id:"local",instruction:"inspect",context:"",evidence:[],data_class:"LOCAL_ONLY"});
  const input={packet,deadlineAt:Date.now()+5000,maxTokensByModel:{deepseek4b:1024},mode:"AUTO"};
  const result=await module.evaluate(input);
  assert.equal(result.state,"CANDIDATE_ONLY");assert.deepEqual(calls,["deepseek4b"]);assert.equal(result.selected_candidate.disposition,"PLAN");
  await assert.rejects(module.evaluate({...input,mode:"DEEPSEEK_ONLY"}),{code:"COMMAND_MODE_INVALID"});
  assert.deepEqual(calls,["deepseek4b"]);
});
test("existing adapter exposes all four individual models without legacy or teacher endpoints",()=>{
  const opts={baseUrl:"http://127.0.0.1:18187",apiKey:"test",dispatchMode:"model_gates",commandModelGates:config(),personalDevelopment:true,runtimeContextTokens:8192,dispatcher:{}};
  const adapter=createAiCoreAdapter(opts);
  assert.equal(adapter.active_role_profile,"PERSONAL_DEVELOPMENT");
  assert.equal(adapter.planning_model,PERSONAL_PLANNER);
  assert.deepEqual(adapter.chatModelStatus().configured_models,Object.keys(PERSONAL_MODEL_IDS));
  assert.equal(adapter.endpointForRole("patch_engineer"),"http://127.0.0.1:18189/v1/chat/completions");
  assert.equal(adapter.endpointForRole("local_reviewer"),"http://127.0.0.1:18188/v1/chat/completions");
  assert.match(adapter.local_role_route_binding,/^[0-9a-f]{64}$/);
  assert.throws(()=>createAiCoreAdapter({...opts,commandExternalQualification:true}),{code:"PERSONAL_PROFILE_INVALID"});
});

test("personal recovery reuses local guidance without querying teacher coverage",async()=>{
  const {createAutoTeachingProcessor}=require("../command-module/teaching-coordinator.js");
  const process=createAutoTeachingProcessor({localOnly:true,aiCore:{readTeacherCoverage:()=>{throw new Error("external access forbidden")}}});
  const out=await process({reason:"ROLE_TOOL_NO_PROGRESS",evidence_refs:{analysis_input:"existing"}});
  assert.equal(out.status,"LOCAL_REPLAN_AVAILABLE");assert.equal(out.external_dispatch,"NOT_REQUESTED");assert.deepEqual(out.guidance[0].evidence_refs,{analysis_input:"existing"});
});
test("all new physical chat models keep their identity across continuation steps",async()=>{
  const {runConversation}=require("../chat/conversation-continuation.js");
  for(const model of Object.keys(PERSONAL_MODEL_IDS)){
    const calls=[];const turn={id:"turn",chat_model:model};
    await runConversation({aiCore:{callChatModel:async opts=>{calls.push(opts.model);return {content:calls.length===1?"first fragment ":"second fragment",model_id:PERSONAL_MODEL_IDS[model],finish_reason:calls.length===1?"length":"stop"}}},turn,chatId:"chat",messages:[{role:"user",content:"continue"}],maxTokens:64,deadlineAt:Date.now()+5000,save:()=>{},preview:()=>{}});
    assert.deepEqual(calls,[model,model]);assert.equal(turn.state,"complete");assert.equal(turn.model_id,PERSONAL_MODEL_IDS[model]);
  }
});

test("personal profile refuses retired coder route before any upstream dispatch",async()=>{
  const adapter=createAiCoreAdapter({baseUrl:"http://127.0.0.1:18187",apiKey:"test",dispatchMode:"model_gates",commandModelGates:config(),personalDevelopment:true,runtimeContextTokens:8192,dispatcher:{},fetchImpl:async()=>{throw Error("unexpected upstream request");}});
  await assert.rejects(adapter.callRoleModel("code_scout","coder"),{code:"ROLE_MODEL_NOT_ADMITTED"});
});
