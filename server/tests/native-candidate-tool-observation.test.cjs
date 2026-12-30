"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {validateToolObservationRows,validateNativeCandidateOwnerFailure}=require("../control/native-scout-owner-failure.js");

const binding="a".repeat(64),event="sdk-3-tool-load_capability-aaaaaaaaaaaaaaaaaaaaaaaa";
const lifecycle={schema:"debugai.native-candidate-owner-lifecycle/v1",authority:"OWNER_SUBPROCESS_OBSERVATION_ONLY",binding_digest:binding,exit_kind:"EXIT_NONZERO",exit_code:1,signal:null,model_requests:1,completed_model_usages:0,tool_requests:1,support_receipts:0,skill_observations:1};

test("capability failure diagnostics retain only bounded identity and classification",()=>{
  const rows=validateToolObservationRows([{event_id:event,tool:"load_capability",status:"RAISED",result_sha256:null,argument_sha256:"b".repeat(64),requested_capability_id:"reproduce-before-fix",error_class:"CAPABILITY_NOT_FOUND"}]);
  assert.ok(rows);
  const proof=validateNativeCandidateOwnerFailure({schema:"debugai.native-candidate-owner-failure/v1",authority:"LOCAL_OWNER_ERROR_ONLY",binding_digest:binding,owner_error_code:"PYDANTIC_OWNER_OUTCOME_UNKNOWN",lifecycle,worker:null,tool_observations:rows});
  assert.ok(proof);
  assert.equal(proof.tool_observations[0].requested_capability_id,"reproduce-before-fix");
  assert.equal(validateToolObservationRows([{...rows[0],message:"private raw error"}]),null);
  assert.equal(validateToolObservationRows([{...rows[0],error_class:"PRIVATE_EXCEPTION"}]),null);
  assert.equal(validateToolObservationRows([{...rows[0],requested_capability_id:"not valid/id"}]),null);
});

test("diagnostics reject a capability ID attached to another tool",()=>{
  assert.equal(validateToolObservationRows([{event_id:"sdk-2-tool-edit_file-bbbbbbbbbbbbbbbbbbbbbbbb",tool:"edit_file",status:"RETURNED",result_sha256:"c".repeat(64),requested_capability_id:"reproduce-before-fix"}]),null);
  assert.equal(validateToolObservationRows([{event_id:"sdk-2-tool-edit_file-bbbbbbbbbbbbbbbbbbbbbbbb",tool:"edit_file",status:"RETURNED",result_sha256:"c".repeat(64)}]),null);
  assert.equal(validateToolObservationRows([{event_id:"sdk-2-tool-edit_file-bbbbbbbbbbbbbbbbbbbbbbbb",tool:"edit_file",status:"NO_RETURN_OBSERVED",result_sha256:null}]).length,1);
});

test("RAISED requires the preceding request argument hash",()=>{
  assert.equal(validateToolObservationRows([{event_id:"sdk-2-tool-load_capability-bbbbbbbbbbbbbbbbbbbbbbbb",tool:"load_capability",status:"RAISED",result_sha256:null,error_class:"CAPABILITY_NOT_FOUND"}]),null);
});
