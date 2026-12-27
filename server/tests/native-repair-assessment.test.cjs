"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {scopeFor,fromVisibleOutput,validateAssessment}=require("../control/native-repair-assessment.js");
const id="patch_"+"a".repeat(24),evi="EVI_"+"b".repeat(24),binding={work_id:"repair:"+id,selected_paths:["src/a.js"]};
const rows=[{evidence_id:evi,payload:{kind:"deterministic_sandbox_check",status:"FAIL",patch_candidate_id:id}}];
const task="CANDIDATE_PHASE=ISOLATED_REFIX\nExisting repair prompt\n"+JSON.stringify({failed_checks:rows});
const view={cause_summary:"The imported function returns an incorrect value.",failure_evidence_ids:[evi],source_paths:["src/a.js"]};
test("visible repair assessment binds exact failed candidate EVI and selected file without semantic authority",()=>{
 assert.deepEqual(scopeFor(binding,task),{failure_evidence_ids:[evi],source_paths:["src/a.js"]});
 const report=fromVisibleOutput(binding,task,JSON.stringify(view));assert.equal(report.status,"REPORTED");assert.equal(report.semantic_verified,false);assert.equal(report.authority,"MODEL_ASSESSMENT_ONLY");assert.deepEqual(validateAssessment(binding,task,report),report);
 for(const changed of [{...report,semantic_verified:true},{...report,scope_digest:"0".repeat(64)},{...report,authority:"TEST_PASS"},{...report,failure_evidence_ids:["EVI_"+"c".repeat(24)]},{...report,source_paths:["src/b.js"]},{...report,thinking:"hidden"}])assert.equal(validateAssessment(binding,task,changed),null);
});
test("invalid or missing visible output remains not observed; ordinary candidate and arbitrary embedded repair markers excluded",()=>{
 for(const output of [undefined,null,"DONE","{}",JSON.stringify({...view,cause_summary:"a\nb"}),JSON.stringify({...view,cause_summary:"x".repeat(321)}),JSON.stringify({...view,failure_evidence_ids:[evi,evi]}),JSON.stringify({...view,failure_evidence_ids:["EVI_"+"c".repeat(24)]}),JSON.stringify({...view,source_paths:["other.js"]}),JSON.stringify({...view,raw_reasoning:"discard me"})]){
  const r=fromVisibleOutput(binding,task,output);assert.equal(r.status,"NOT_OBSERVED");assert.equal(r.cause_summary,undefined);assert.deepEqual(validateAssessment(binding,task,r),r);
 }
 const ordinary={...binding,work_id:"candidate"};assert.equal(fromVisibleOutput(ordinary,task,JSON.stringify(view)),null);
 assert.equal(fromVisibleOutput(binding,"Caller text\n"+task,JSON.stringify(view)),null);
 const changed=task.replace('"status":"FAIL"','"status":"PASS"');assert.equal(scopeFor(binding,changed),null);
 assert.equal(scopeFor(binding,task.replace(id,"patch_"+"c".repeat(24))),null);
 assert.equal(scopeFor(binding,task.replace("ISOLATED_REFIX","ISOLATED_REVIEW_REFIX")),null);
});
