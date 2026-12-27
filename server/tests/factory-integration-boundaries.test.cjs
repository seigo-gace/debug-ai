"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {createPersonalDevelopmentApi}=require("../personal-development-api.js");
const {executionModelForRole,PERSONAL_MODEL_IDS,personalGraphResourceAvailable}=require("../roles.js");
const {executeWorkGraph}=require("../control/work-graph-execution.js");
const {buildCompletionGateInput,evaluateCompletionGate}=require("../control/completion-gate.js");
const profile="PERSONAL_DEVELOPMENT",roleModel=role=>role==="tool"?null:executionModelForRole(role,profile);
test("Factory capability entrance preserves four responsibilities, seven capabilities and physical-model resource contract",()=>{
 const noop=()=>{},api=createPersonalDevelopmentApi({aiCore:{active_role_profile:profile},workflow:{findChatAnalysis:noop},repoPolicy:{},authority:{bindPersonalDevelopmentRequest:noop,personalDevelopmentRequests:noop,personalDevelopmentOutcome:noop,assertPersonalDevelopmentRevision:noop,personalDevelopmentAdmissionIntent:()=>assert.fail("capabilities must not claim")}});
 const c=api.capabilities(),cap=c.capability_contracts;
 assert.equal(Object.keys(cap).length,7);assert.equal(new Set(Object.values(cap).map(x=>x.responsibility)).size,4);
 assert.deepEqual(new Set(c.models),new Set(Object.keys(PERSONAL_MODEL_IDS)));assert.equal(c.models.length,4);
 assert.equal(c.roles[cap.internal_research.role],"mimo9b");assert.equal(c.roles[cap.code_generation.role],"mimo9b");
 assert.equal(c.roles[cap.external_research.role],"qwen38");assert.equal(c.roles[cap.independent_review.role],"qwen38");
 assert.equal(c.roles[cap.debug.role],"deepseek4b");assert.equal(c.planner,"deepseek4b");assert.equal(c.patch_apply,"existing_approval_required");
 assert.equal(personalGraphResourceAvailable("mimo9b",["qwen38"]),false);
 assert.equal(personalGraphResourceAvailable("qwen38",["deepseek4b"]),true);
 assert.equal(personalGraphResourceAvailable("dasd4b",["deepseek4b","qwen38"]),false);
});
test("Factory unknown candidate receipt resumes existing graph once, independent work continues and candidate cannot imply completion",async()=>{
 const graph=[
  {task_id:"candidate",role:"patch_engineer",depends_on:[]},
  {task_id:"research",role:"researcher",depends_on:[]},
  {task_id:"diagnosis",role:"diagnoser",depends_on:[]},
  {task_id:"verify",role:"tool",depends_on:["candidate"]},
  {task_id:"review",role:"local_reviewer",depends_on:["verify"]},
 ],calls=[],records=new Map();
 let receipt=null;
 const f={graph,concurrency:2,load:async t=>records.get(t.task_id)||null,save:async(t,r)=>{records.set(t.task_id,r);return r;},
 bindingFor:(t,ds)=>JSON.stringify([t,ds]),resourceFor:t=>roleModel(t.role),resourceAvailable:personalGraphResourceAvailable,
 dispatch:async t=>{calls.push(t.task_id);if(t.task_id==="candidate")throw Object.assign(Error("unknown delivery"),{outcome_unknown:true});return {observed:t.task_id};},
 reconcile:async t=>t.task_id==="candidate"?receipt:null};
 let out=await executeWorkGraph(f);
 assert.deepEqual(out.map(x=>x.status),["DISPATCHED","RESULT","RESULT","DEPENDENCY_PENDING","DEPENDENCY_PENDING"]);
 out=await executeWorkGraph(f);assert.equal(calls.filter(x=>x==="candidate").length,1);
 receipt={candidate_id:"candidate-original",candidate_hash:"exact-original-digest",patch_applied:false};
 out=await executeWorkGraph(f);assert.ok(out.every(x=>x.status==="RESULT"));assert.deepEqual(out[0].observation,receipt);
 assert.equal(calls.filter(x=>x==="candidate").length,1);
 const gate=evaluateCompletionGate(buildCompletionGateInput({runId:"fixture",runState:"RETESTING",candidateId:receipt.candidate_id,candidateHash:receipt.candidate_hash,patchResult:{candidate:{id:receipt.candidate_id,candidate_hash:receipt.candidate_hash},checks:[{name:"test",executed:true,status:"PASS"}],invariants:{pass:true},gates:{test:{status:"PASS"}},pass:true},localReview:{verdict:"PASS"},externalFinal:{json:{verdict:"PASS"}},analysisEvidenceRecord:{type:"analysis",payload:{evidence_gap:false}}}));
 assert.equal(gate.complete,false);assert.ok(gate.failed_requirements.includes("approval_receipt_valid"));assert.ok(gate.failed_requirements.includes("apply_receipt_valid"));
});
