"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {makeResearcherContinuationInvoke}=require("../control/role-work-item/adapters/researcher-work-item-adapter.js");
const {makeToolResult}=require("../control/read-only-tool-runtime.js");
test("Researcher refuses tampered admitted top-level tool receipt before model inference",async()=>{
  const r=makeToolResult("source.read",{path:"src/a.js",content:"hello",sha256:"a".repeat(64),truncated:false});
  const tampered=structuredClone(r);tampered.data.content="forged";
  const prompt={system:"Research",user:JSON.stringify({task:{original_system:"Research",original_user:JSON.stringify({task:"Review source"}),completed_tool_observations:[],registered_tool_evidence:[]},registered_evidence:[tampered]})};
  let calls=0;const invoke=makeResearcherContinuationInvoke(async()=>{calls++;throw Error("must not infer");},[r.evidence_id]);
  await assert.rejects(invoke(prompt,{previousProgress:{}}),/TOOL_RESULT_HASH_MISMATCH/);
  assert.equal(calls,0);
});
