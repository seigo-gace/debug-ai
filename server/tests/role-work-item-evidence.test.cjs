"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {makeEvidenceRecord}=require("../control/evidence-registry.js");
const {validateEvidenceRecords,mergeBaseEvidenceWithRecords,evidencePromptView}=require("../control/role-work-item-evidence.js");

test("role-work-item evidence helper validates and merges ids",()=>{
  const a=makeEvidenceRecord("LOCAL_RUNTIME",{observation:"x"});
  const b=makeEvidenceRecord("LOCAL_RUNTIME",{observation:"y"});
  const validated=validateEvidenceRecords([a,b]);
  assert.equal(validated.length,2);
  const merged=mergeBaseEvidenceWithRecords([a.evidence_id],validated);
  assert.deepEqual(merged,[a.evidence_id,b.evidence_id]);
  const view=evidencePromptView(validated);
  assert.equal(view[0].integrity,undefined);
  assert.equal(view[0].evidence_id,a.evidence_id);
});

test("personal reviewer preserves the constrained claim grammar with mixed historical and actual evidence IDs",()=>{
 const {personalReviewerModelEvidenceIds}=require("../control/role-work-item-evidence.js");
 const a="EVI_"+"a".repeat(24),b="TRE_"+"b".repeat(24),unknown="TRE_"+"c".repeat(24),admitted=["legacy_label",a,b,a];
 assert.deepEqual(personalReviewerModelEvidenceIds(admitted,undefined),[a,b]);
 assert.deepEqual(personalReviewerModelEvidenceIds(admitted,["legacy_label",b]),[b]);
 assert.deepEqual(personalReviewerModelEvidenceIds(admitted,[unknown]),[a,b]);
 assert.deepEqual(personalReviewerModelEvidenceIds(["legacy_label"],["legacy_label"]),[]);
});

test("planning review retains both immutable artifacts and all source records while eliminating duplicated model output",()=>{
 const {planningReviewPromptView}=require("../control/role-prompt-evidence.js");
 const {registerEvidenceList}=require("../control/evidence-registry.js");
 const raw=JSON.stringify({capability:"design",task:"Read-only TypeScript dependency inventory"});
 const req=registerEvidenceList("LOCAL_RUNTIME",[{kind:"planning_original_requirement",value:{raw_request:raw,repository_revision:"tree1"}}])[0];
 const src=registerEvidenceList("LOCAL_RUNTIME",[{kind:"initial_source",value:{path:"src/index.js",content:"export const inventory = () => [];"} }])[0];
 const actual={capability:"design",candidate:{disposition:"PLAN",sections:{requirements:"Retain the original requirement exactly",interfaces_contracts:"Use the existing inventory port"},evidence_refs:[src.evidence_id]},model:"deepseek4b",request_ref:req.evidence_id,repository_revision:"tree1"};
 const artifact=registerEvidenceList("LOCAL_RUNTIME",[{kind:"planning_deliverable_model_output",value:actual}])[0];
 const deliverable={...actual,deliverable_ref:artifact.evidence_id},records=[req,src,artifact];
 const priorDependency={research_status:"SUPPORTED",answer:"Existing export identified"};
 const view=planningReviewPromptView({deliverable,rawRequest:raw,records,dependencies:[deliverable,priorDependency]});
 assert.deepEqual(view.planning_deliverable,{capability:"design",deliverable_ref:artifact.evidence_id,request_ref:req.evidence_id,repository_revision:"tree1"});
 assert.deepEqual(view.dependencies,[priorDependency]);
 assert.deepEqual(view.evidence.map(r=>r.evidence_id),records.map(r=>r.evidence_id));
 assert.deepEqual(view.evidence.find(r=>r.evidence_id===artifact.evidence_id).payload.value,actual);
 assert.equal(JSON.stringify(view).split("Retain the original requirement exactly").length-1,1);
 assert.throws(()=>planningReviewPromptView({deliverable:{...deliverable,candidate:{...actual.candidate,sections:{requirements:"unbound"}}},rawRequest:raw,records}),/GRAPH_PLANNING_REVIEW_BINDING_MISMATCH/);
 assert.throws(()=>planningReviewPromptView({deliverable,rawRequest:"different request",records}),/GRAPH_PLANNING_REVIEW_BINDING_MISMATCH/);
});

test("Work Item evidence requests are bounded, unique and admitted only by the caller's existing tool policy",()=>{
 const {workItemEvidenceRequests}=require("../control/role-work-item/evidence.js"),row={tool:"source.read",arguments:{path:"a.js",max_chars:1200},reason:"Read the exact omitted source"};
 assert.deepEqual(workItemEvidenceRequests({remaining_work:"Inspect",missing_evidence_requests:[row]},["source.read"]),[row]);
 assert.deepEqual(workItemEvidenceRequests({remaining_work:"Inspect"},[]),[]);
 for(const rows of [[row,row],[{...row,tool:"patch.apply"}],[{...row,arguments:[]}],[{...row,result:{status:"OK"}}],[{...row,reason:"x".repeat(301)}],[]])assert.throws(()=>workItemEvidenceRequests({missing_evidence_requests:rows},["source.read"]),/WORK_ITEM_EVIDENCE_REQUEST_INVALID/);
 assert.throws(()=>workItemEvidenceRequests({missing_evidence_requests:[row]},[]),/WORK_ITEM_EVIDENCE_REQUEST_INVALID/);
});
