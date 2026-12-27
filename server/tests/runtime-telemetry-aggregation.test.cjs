"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {summarizeAiTelemetry,runRoleWithReadOnlyTools}=require("../control/tool-loop.js");

test("role telemetry preserves partial provider usage without inventing missing token values",()=>{
  const summary=summarizeAiTelemetry([
    {queue_wait_ms:2,prepare_ms:1,upstream_request_wall_ms:5,parse_validate_ms:1,role_wall_ms:9,request_bytes:100,response_bytes:40,prompt_tokens:10,completion_tokens:3,total_tokens:13,prompt_eval_ms:4,decode_ms:3,cache_hit_tokens:6,cache_miss_tokens:4,prefix_hash:"abc"},
    {queue_wait_ms:1,prepare_ms:1,upstream_request_wall_ms:4,parse_validate_ms:1,role_wall_ms:7,request_bytes:120,response_bytes:30,prompt_tokens:null,completion_tokens:null,total_tokens:null,prefix_hash:"abc"}
  ],{toolWallMs:6,toolCallsExecutedCurrent:1,toolCallsReusedCurrent:1});
  assert.equal(summary.schema,"debugai.role-runtime-telemetry/v2");
  assert.equal(summary.scope,"CURRENT_INVOCATION");
  assert.equal(summary.llm_calls,2);
  assert.equal(summary.llm_calls_with_telemetry,2);
  assert.equal(summary.queue_wait_ms_known_sum,3);
  assert.equal(summary.upstream_request_wall_ms_known_sum,9);
  assert.equal(summary.request_bytes_known_sum,220);
  assert.equal(summary.response_bytes_known_sum,70);
  assert.equal(summary.prompt_tokens_known_sum,10);
  assert.equal(summary.prompt_tokens_measured_calls,1);
  assert.equal(summary.prompt_tokens_complete,false);
  assert.equal(summary.prompt_eval_ms_known_sum,4);
  assert.equal(summary.decode_ms_known_sum,3);
  assert.equal(summary.cache_hit_tokens_known_sum,6);
  assert.equal(summary.cache_miss_tokens_known_sum,4);
  assert.deepEqual(summary.prefix_hashes,["abc"]);
  assert.equal(summary.tool_wall_ms_current,6);
  assert.equal(summary.tool_calls_executed_current,1);
  assert.equal(summary.tool_calls_reused_current,1);
});

test("single-shot role exposes telemetry through existing workflow-visible progress audit",async()=>{
  const aiCore={call:async()=>({content:JSON.stringify({verdict:"UNKNOWN",decision:"CONTINUE",claims:[]}),telemetry:{queue_wait_ms:0,prepare_ms:0,upstream_request_wall_ms:2,parse_validate_ms:0,role_wall_ms:2,request_bytes:50,response_bytes:20,prompt_tokens:7,completion_tokens:2,total_tokens:9},control_plane:{selected_skill_ids:["fresh-context-review"]}})};
  const out=await runRoleWithReadOnlyTools({aiCore,role:"local_reviewer",user:"review",toolRuntime:null});
  assert.equal(out.tool_loop.telemetry.schema,"debugai.role-runtime-telemetry/v2");
  assert.equal(out.tool_loop.telemetry.llm_calls,1);
  assert.equal(out.tool_loop.telemetry.prompt_tokens_complete,true);
  assert.equal(out.tool_loop.telemetry.prompt_tokens_known_sum,7);
  assert.deepEqual(out.tool_loop.progress.runtime_telemetry,out.tool_loop.telemetry);
  assert.equal(out.tool_loop.telemetry.tool_calls_executed_current,0);
});
test("role aggregate retains only observed thinking counts across complete, partial and invalid calls",()=>{
  for (const [calls,sum,measured,complete] of [
    [[{thinking_tokens:0,completion_tokens:4},{thinking_tokens:3,completion_tokens:7}],3,2,true],
    [[{thinking_tokens:3,completion_tokens:7},{thinking_tokens:null,completion_tokens:7},{}],3,1,false],
    [[{thinking_tokens:8,completion_tokens:7},{thinking_tokens:-1,completion_tokens:7},{thinking_tokens:1.5,completion_tokens:7},{thinking_tokens:2}],null,0,false],
    [[],null,0,false],
  ]) {
    const r=summarizeAiTelemetry(calls);
    assert.equal(r.thinking_tokens_known_sum,sum);
    assert.equal(r.thinking_tokens_measured_calls,measured);
    assert.equal(r.thinking_tokens_complete,complete);
  }
});
