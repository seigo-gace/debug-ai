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

test("read-only design or planning completion requires exact deliverable, source evidence and independent review; never alters apply gate",()=>{
 const {evaluatePlanningCompletion}=require("../control/completion-gate.js");
 const candidate={disposition:"PLAN",capability:"design",unknowns:[],sections:Object.fromEntries(require("../command-module/index.js").PLANNING_DELIVERABLE_FIELDS.design.map(k=>[k,"actual "+k])),evidence_refs:["EVI_source"]};
 const d={capability:"design",model:"deepseek4b",candidate,deliverable_ref:"EVI_artifact",request_ref:"EVI_request",repository_revision:"rev"};
 const review={verdict:"PASS",decision:"DONE",claims:[{type:"INFERENCE",evidence_refs:["EVI_artifact","EVI_request","EVI_source"]}]};
 const ok={capability:"design",deliverable:d,reviews:[review],allTasksObserved:true,evidenceGap:false,repositoryRevision:"rev",patchApplied:false};
 assert.equal(evaluatePlanningCompletion(ok).complete,true);
 assert.equal(evaluatePlanningCompletion({...ok,deliverable:{...d,candidate:{...candidate,sections:{requirements:"only requirements"}}}}).complete,false);
 assert.equal(evaluatePlanningCompletion({...ok,deliverable:{...d,candidate:{disposition:"PLAN",unknowns:[],action_plan:["old generic plan"],expected_decision:"design",tool_selection:"existing",correction:"none",verification:"check",completion_criteria:"requirement",evidence_refs:["EVI_source"]}}}).complete,false);
 for(const change of [{patchApplied:true},{evidenceGap:true},{allTasksObserved:false},{repositoryRevision:"other"},{reviews:[{...review,claims:[]}]},{reviews:[{...review,claims:[{type:"UNKNOWN"}]}]},{deliverable:{...d,candidate:{...candidate,unknowns:["missing"]}}},{deliverable:{...d,candidate:{...candidate,evidence_refs:["EVI_request"]}}}])assert.equal(evaluatePlanningCompletion({...ok,...change}).complete,false);
 assert.equal(evaluateCompletionGate({}).complete,false);
});
