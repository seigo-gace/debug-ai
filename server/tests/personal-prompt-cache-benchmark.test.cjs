"use strict";

const test=require("node:test");
const assert=require("node:assert/strict");
const {runPersonalPromptCachePair}=require("../control/personal-prompt-cache-benchmark.js");

test("personal prompt-cache benchmark changes only cache_prompt and preserves the same task",async()=>{
  const calls=[];
  const adapter={callRoleModel:async(role,model,options)=>{
    calls.push({role,model,options});
    return {content:`${role}:${model}:${options.promptCache}`,finish_reason:"stop",telemetry:{
      prompt_tokens:100,completion_tokens:20,total_tokens:120,prompt_eval_ms:50,
      decode_ms:80,cache_hit_tokens:options.promptCache?90:0,cache_miss_tokens:options.promptCache?10:100,
    },control_plane:{prompt_cache_requested:options.promptCache}};
  }};
  const result=await runPersonalPromptCachePair({adapter,system:"stable system",user:"same task",maxTokens:512,reasoningBudgetTokens:320,deadlineMs:600000});
  assert.equal(result.completed,true);
  assert.equal(result.promotion_authorized,false);
  assert.deepEqual(result.invariant,{same_model:true,same_role:true,same_input:true,same_sampling:true,same_max_tokens:true,same_reasoning_budget:true,exactly_one_axis_changed:true,changed_axis:"prompt_cache"});
  assert.deepEqual(calls.map(x=>[x.role,x.model,x.options.promptCache,x.options.maxTokens,x.options.reasoningBudgetTokens]),[["code_scout","mimo9b",true,512,320],["code_scout","mimo9b",false,512,320]]);
  assert.equal(calls[0].options.system,calls[1].options.system);
  assert.equal(calls[0].options.user,calls[1].options.user);
  assert.equal(result.cases.cache_on.telemetry.cache_hit_tokens,90);
  assert.equal(result.cases.cache_off.telemetry.cache_hit_tokens,0);
  assert.equal(result.quality.available,false);
});

test("personal prompt-cache benchmark keeps quality UNKNOWN without an independent scorer",async()=>{
  const adapter={callRoleModel:async()=>({content:"{}",finish_reason:"stop",telemetry:{}})};
  const result=await runPersonalPromptCachePair({adapter,system:"s",user:"u",maxTokens:128});
  assert.equal(result.quality.available,false);
  assert.equal(result.quality.delta,null);
  assert.equal(result.cases.cache_on.telemetry.prompt_tokens,null);
});

test("personal prompt-cache benchmark can attach bounded external quality scores",async()=>{
  const adapter={callRoleModel:async(_role,_model,options)=>({content:options.promptCache?"good":"bad",finish_reason:"stop",telemetry:{}})};
  const result=await runPersonalPromptCachePair({adapter,system:"s",user:"u",maxTokens:128,score:async(reply)=>reply.content==="good"?3:2});
  assert.deepEqual(result.quality,{available:true,cache_on:3,cache_off:2,delta:1});
});

