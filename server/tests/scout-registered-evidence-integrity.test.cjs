"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {makeScoutContinuationInvoke}=require("../control/role-work-item/adapters/code-scout-work-item-adapter.js");
const {makeToolResult}=require("../control/read-only-tool-runtime.js");

const receipt=()=>makeToolResult("source.read",{path:"src/entry.js",content:"module.exports = 1;",sha256:"a".repeat(64),truncated:false});
const prompt=registered=>({system:"Read saved source",user:JSON.stringify({task:{
  original_system:"Read saved source",original_user:JSON.stringify({task:"Inspect src/entry.js"}),
  completed_tool_observations:[],registered_tool_evidence:registered
},registered_evidence:[]})});

test("Scout refuses unadmitted registered source before model inference",async()=>{
  const r=receipt();let calls=0;
  const invoke=makeScoutContinuationInvoke(async()=>{calls++;throw Error("must not infer");},[]);
  await assert.rejects(invoke(prompt([r]),{previousProgress:{}}),/SCOUT_RECOVERY_EVIDENCE_NOT_ADMITTED/);
  assert.equal(calls,0);
});
test("Scout refuses tampered admitted registered source before model inference",async()=>{
  const r=receipt(),tampered=structuredClone(r);tampered.data.content="different";
  let calls=0;
  const invoke=makeScoutContinuationInvoke(async()=>{calls++;throw Error("must not infer");},[r.evidence_id]);
  await assert.rejects(invoke(prompt([tampered]),{previousProgress:{}}),/TOOL_RESULT_HASH_MISMATCH/);
  assert.equal(calls,0);
});

 test("Scout rejects unadmitted top-level registered evidence before inference",async()=>{
  const r=receipt();let calls=0;
  const p=prompt([]),packet=JSON.parse(p.user);
  packet.registered_evidence=[{evidence_id:r.evidence_id,source_type:"SOURCE",payload:"unadmitted"}];
  const invoke=makeScoutContinuationInvoke(async()=>{calls++;throw Error("must not infer");},[]);
  await assert.rejects(invoke({...p,user:JSON.stringify(packet)},{previousProgress:{}}),/SCOUT_RECOVERY_EVIDENCE_NOT_ADMITTED/);
  assert.equal(calls,0);
});

test("Scout refuses tampered admitted top-level tool receipt before model inference",async()=>{
  const r=receipt(),tampered=structuredClone(r);tampered.data.content="forged";
  let calls=0;const p=prompt([]),packet=JSON.parse(p.user);
  packet.registered_evidence=[tampered];
  const invoke=makeScoutContinuationInvoke(async()=>{calls++;throw Error("must not infer");},[r.evidence_id]);
  await assert.rejects(invoke({...p,user:JSON.stringify(packet)},{previousProgress:{}}),/TOOL_RESULT_HASH_MISMATCH/);
  assert.equal(calls,0);
});
