"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {parseAndValidateRoleOutput}=require("../control/role-output-validator.js");
const {analysisReviewBlockReason,reviewableHypothesisStatement,graphDiagnosisQualified}=require("../control/work-graph-execution.js");

const active=(id,statement,evidence_refs=["failed"],counter_evidence_refs=[])=>({id,...(statement===undefined?{}:{statement}),status:"HYPOTHESIS",evidence_refs,counter_evidence_refs,falsification_condition:"Observe the exact unchanged scenario without this alleged cause."});
const result=(hypotheses,confirmed_root_cause=null)=>({diagnosis_status:"HYPOTHESES_RETAINED",hypotheses,confirmed_root_cause,unsupported_claims:[]});
const options={roleSemantics:"enforce",strictEvidenceRefs:true,availableEvidenceIds:["failed","counter","other"]};

test("DeepSeek confirmed cause must cite the same concrete active hypothesis, not transplant its evidence to another claim",()=>{
 const first=active("H1","Timeout occurs before the request reaches its handler.");
 const second=active("H2","Parsing fails in the handler.",["other"]);
 for(const invalid of [
   result([first],{statement:"The database corrupts records.",evidence_refs:["failed"]}),
   result([first,second],{statement:second.statement,evidence_refs:["failed"]}),
   result([active("H1",undefined)],{statement:first.statement,evidence_refs:["failed"]}),
   result([active("H1",first.statement,["failed"],["failed"])],{statement:first.statement,evidence_refs:["failed"]})
 ])assert.throws(()=>parseAndValidateRoleOutput("diagnoser",invalid,options),/ROOT_CAUSE_SUPPORT_REQUIRED/);
 const valid=result([first,second],{statement:first.statement,evidence_refs:["failed"]});
 assert.deepEqual(parseAndValidateRoleOutput("diagnoser",valid,options),valid);
 assert.equal(parseAndValidateRoleOutput("diagnoser",result([first,second]),options).confirmed_root_cause,null);
});

test("all retained competing active hypotheses must be concrete before independent review or graph handoff",()=>{
 const first=active("H1","The branch excludes the expected boundary.");
 for(const second of [active("H2",undefined),active("H2","   "),active("H2","H2"),active("H2",{claim:"unknown"})]){
  const diagnosis=result([first,second]);
  assert.equal(analysisReviewBlockReason(diagnosis),"HYPOTHESIS_REVIEW_STATEMENT_MISSING");
  assert.throws(()=>reviewableHypothesisStatement(diagnosis),{code:"HYPOTHESIS_REVIEW_STATEMENT_MISSING"});
  assert.equal(graphDiagnosisQualified({result:diagnosis,diagnosis_performed:true,failure_evidence_ids:["failed"]}),false);
 }
 const valid=result([first,active("H2","The input is converted before the branching check."),{...active("H3",undefined),status:"REJECTED",counter_evidence_refs:["counter"]}]);
 assert.equal(reviewableHypothesisStatement(valid),first.statement);
 assert.equal(analysisReviewBlockReason(valid),null);
 assert.equal(graphDiagnosisQualified({result:valid,diagnosis_performed:true,failure_evidence_ids:["failed"]}),true);
});
