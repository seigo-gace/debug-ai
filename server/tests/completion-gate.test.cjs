"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {REQUIRED_TRUE,evaluateCompletionGate,assertCompletionGate,developmentGraphCandidateObserved}=require("../control/completion-gate.js");

function allPass(){return Object.fromEntries(REQUIRED_TRUE.map(key=>[key,true]));}

test("completion gate requires every deterministic completion condition",()=>{
  const result=evaluateCompletionGate(allPass());
  assert.equal(result.complete,true);
  assert.deepEqual(result.failed_requirements,[]);
});

test("external final PASS alone can never complete a run",()=>{
  const result=evaluateCompletionGate({required_external_final_pass:true});
  assert.equal(result.complete,false);
  assert.ok(result.failed_requirements.includes("candidate_identity_valid"));
  assert.ok(result.failed_requirements.includes("required_verification_executed"));
  assert.ok(result.failed_requirements.includes("local_review_pass"));
});

test("mandatory UNKNOWN blocks completion even when all boolean gates pass",()=>{
  const result=evaluateCompletionGate({...allPass(),mandatory_unknowns:["repository_revision"]});
  assert.equal(result.complete,false);
  assert.deepEqual(result.mandatory_unknowns,["repository_revision"]);
  assert.ok(result.failed_requirements.includes("mandatory_unknowns_clear"));
  assert.throws(()=>assertCompletionGate({...allPass(),mandatory_unknowns:["evidence_gap"]}),/RUN_COMPLETION_GATE_BLOCKED/);
});

test("general development candidate observation cannot hide a failed required research branch",()=>{
  const ok={candidate:{candidate_id:"c"},evidenceGap:false,checks:[{status:"FINAL_VALID",checks:[{executed:true,status:"PASS",timed_out:false}]}],reviews:[{verdict:"PASS",decision:"DONE",claims:[{type:"FACT"}]}]};
  assert.equal(developmentGraphCandidateObserved(ok),true);
  for(const evidenceGap of [true,undefined])assert.equal(developmentGraphCandidateObserved({...ok,evidenceGap}),false);
  assert.equal(developmentGraphCandidateObserved({...ok,checks:[{status:"FINAL_VALID",checks:[{executed:false,status:"PASS"}]}]}),false);
  assert.equal(developmentGraphCandidateObserved({...ok,reviews:[{verdict:"PASS",decision:"DONE",claims:[]}]}),false);
  assert.equal(developmentGraphCandidateObserved({...ok,candidate:null}),false);
});
