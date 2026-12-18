"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {isPersonalModel}=require("../roles.js");
const {classifyWorkUnit,makeCapabilityEnvelope,assertCapabilityEnvelope}=require("../control/capability-envelope.js");

test("capability envelope classifies work without making a model-quality claim",()=>{
  assert.equal(classifyWorkUnit({pathCount:1,evidenceCount:4,dependencyHops:1,toolCalls:2,outputFields:5}).mode,"MICRO");
  assert.equal(classifyWorkUnit({pathCount:3,evidenceCount:10,dependencyHops:2,toolCalls:4,outputFields:8}).mode,"BOUNDED");
  assert.equal(classifyWorkUnit({pathCount:4,evidenceCount:11,dependencyHops:3,toolCalls:5,outputFields:9}).mode,"COMPOSITE");
  assert.throws(()=>classifyWorkUnit({evidenceCount:-1}),/CAPABILITY_EVIDENCE_COUNT_INVALID/);
});

test("9B bounded packing reserves output capacity while preserving the provider ceiling",()=>{
  const envelope=makeCapabilityEnvelope({
    model:"mimo9b",
    role:"code_scout",
    runtimeContextTokens:8192,
    effectiveOutputTokens:8192,
    stats:{pathCount:5,evidenceCount:12,dependencyHops:3,toolCalls:0,outputFields:5}
  });
  assert.equal(envelope.work_unit_mode,"COMPOSITE");
  assert.equal(Object.hasOwn(envelope,"decomposition_required"),false);
  assert.equal(envelope.packing_output_tokens,2048);
  assert.equal(envelope.effective_output_tokens,8192);
  assert.equal(envelope.semantic_quality_status,"UNKNOWN_UNTIL_FIXED_SOURCE_MEASUREMENT");
  assert.equal(envelope.personal_model,true);
  assert.equal(isPersonalModel(envelope.model),true);
  assert.equal(assertCapabilityEnvelope(envelope),true);
});

test("envelope validation rejects unsubstantiated quality and control claims",()=>{
  const envelope=makeCapabilityEnvelope({model:"coder",role:"researcher"});
  assert.throws(()=>assertCapabilityEnvelope({...envelope,semantic_quality_status:"QUALIFIED"}),/CAPABILITY_QUALITY_CLAIM_INVALID/);
  assert.throws(()=>assertCapabilityEnvelope({...envelope,projection_limits:[32]}),/CAPABILITY_PROJECTION_LIMITS_INVALID/);
  assert.throws(()=>assertCapabilityEnvelope({...envelope,packing_output_tokens:999}),/CAPABILITY_PACKING_MISMATCH/);
  assert.throws(()=>assertCapabilityEnvelope({...envelope,personal_model:true}),/CAPABILITY_MODEL_CLASS_INVALID/);
});
