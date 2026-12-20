"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {runRoleWithReadOnlyTools}=require("../control/tool-loop.js");

test("read-only role loop forwards explicit planner budget on the no-tool path",async()=>{
  const captured=[];
  const answer={relevant_files:[],call_path:[],excluded_files:[],unknowns:[],contract_mismatch:null};
  const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",call:async(_role,opts)=>{captured.push(opts);return {content:JSON.stringify(answer)};}};
  await runRoleWithReadOnlyTools({aiCore,role:"code_scout",system:"Inspect the requested source",user:"Inspect src/index.cjs",reasoningBudgetTokens:256,thinkingOverride:true,promptCache:false,toolRuntime:null});
  assert.equal(captured.length,1);
  assert.equal(captured[0].reasoningBudgetTokens,256);
  assert.equal(captured[0].thinkingOverride,true);
  assert.equal(captured[0].promptCache,false);
});


test("direct role module forwards the same explicit planner budget",async()=>{
  const {getRoleModule}=require("../role-modules/index.js");
  const captured=[];
  const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",callRoleModel:async(_role,_model,opts)=>{captured.push(opts);return {content:"{}"};}};
  await getRoleModule("code_scout").execution.invokeDirect({aiCore,executionModel:"mimo9b",system:"Inspect",user:"Inspect src/index.cjs",reasoningBudgetTokens:320,promptCache:false});
  assert.equal(captured.length,1);
  assert.equal(captured[0].reasoningBudgetTokens,320);
  assert.equal(captured[0].promptCache,false);
});
