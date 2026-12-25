"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {boundedHypothesisFeedback}=require("../workflow.js");
const ids=["EVI_1","EVI_2"];
function diagnosis(statement,refs=["EVI_1"]){return {diagnosis_status:"HYPOTHESES_RETAINED",hypotheses:[{id:"H1",status:"HYPOTHESIS",statement,evidence_refs:refs,counter_evidence_refs:[],falsification_condition:"Observe a counterexample to "+statement}],confirmed_root_cause:null,unsupported_claims:[]};}
function harness({revised=diagnosis("different cause",ids),verdict="PASS",initialVerdict="FAIL",initialReason="Conflicting evidence",failure=null}={}){
 const store=new Map(),calls={diagnose:0,review:0};
 const args={binding:"bound",initialDiagnosis:diagnosis("first cause"),initialReview:{external:{provider:"review",json:{verdict:initialVerdict,reason:initialReason}}},availableEvidenceIds:ids,load:key=>store.get(key),save:async(key,v)=>store.set(key,v),diagnose:async feedback=>{calls.diagnose++;assert.equal(feedback.authority,"REVIEW_FEEDBACK_NOT_EVIDENCE");if(failure)throw failure;return{diagnosis:revised};},review:async()=>{calls.review++;return{external:{provider:"review",json:{verdict}}};}};
 return {args,calls,store};
}
test("one revised independent PASS only, original rejection is not changed, repeat returns same receipt",async()=>{
 const h=harness();const first=await boundedHypothesisFeedback(h.args);
 assert.equal(first.accepted,true);assert.equal(first.state,"REVISED_HYPOTHESIS_APPROVED");assert.equal(h.args.initialReview.external.json.verdict,"FAIL");assert.deepEqual(await boundedHypothesisFeedback(h.args),first);assert.deepEqual(h.calls,{diagnose:1,review:1});
});
test("unchanged diagnosis, rejected revision, and absent concrete feedback are not approvals",async()=>{
 for(const [options,state] of [[{revised:diagnosis("first cause")},"NO_MATERIAL_DIAGNOSIS_CHANGE"],[{verdict:"FAIL"},"REVISED_HYPOTHESIS_NOT_APPROVED"]]){
  const h=harness(options),r=await boundedHypothesisFeedback(h.args);assert.equal(r.accepted,false);assert.equal(r.state,state);if(state.startsWith("NO_MATERIAL"))assert.equal(h.calls.review,0);
 }
 for(const options of [{initialVerdict:"PASS"},{initialReason:""}]){const h=harness(options);assert.equal(await boundedHypothesisFeedback(h.args),null);assert.deepEqual(h.calls,{diagnose:0,review:0});}
});
test("lost or invalid result cannot replay the same inference or fabricate evidence",async()=>{
 const h=harness({failure:new Error("timeout")});await assert.rejects(boundedHypothesisFeedback(h.args),/timeout/);
 const r=await boundedHypothesisFeedback(h.args);assert.equal(r.accepted,false);assert.equal(r.state,"OUTCOME_UNCERTAIN");assert.deepEqual(h.calls,{diagnose:1,review:0});
 const bad=harness({revised:diagnosis("forged",["EVI_FAKE"])});await assert.rejects(boundedHypothesisFeedback(bad.args),/ROLE_CLAIM_BINDING_INVALID/);assert.equal(bad.calls.review,0);
});


test("only grounded material disagreement invokes advisory consultation and fresh review still owns approval",async()=>{
 const h=harness({verdict:"FAIL"});let consults=0;
 h.args.initialReview.external.json.claims=[{type:"INFERENCE",statement:"The observed value contradicts the first cause",evidence_refs:["EVI_1"],counter_evidence_refs:["EVI_2"]}];
 h.args.consult=async()=>{consults++;return {state:"ARBITRATED",authority:"ADVISORY_ONLY",arbitration:{expected_decision:"Investigate the contradiction"}};};
 const original=h.args.diagnose;h.args.diagnose=async(feedback,consultation)=>{assert.equal(consultation.authority,"ADVISORY_ONLY");return original(feedback);};
 const out=await boundedHypothesisFeedback(h.args);assert.equal(consults,1);assert.equal(out.consultation.state,"ARBITRATED");assert.equal(out.accepted,false);assert.equal(h.calls.review,1);await boundedHypothesisFeedback(h.args);assert.equal(consults,1);
 const ordinary=harness();ordinary.args.consult=async()=>{assert.fail("ungrounded review must not start consultation");};await boundedHypothesisFeedback(ordinary.args);
});
test("consultation selects only existing authorized read-only graph tasks and preserves dependencies",()=>{
 const {consultationResearchGraph}=require("../command-module/work-graph.js");
 const node=(task_id,role,depends_on=[])=>({task_id,kind:"research",role,depends_on,paths:[],deliverable:"Resolve cited disagreement",verification:"Actual evidence only",acceptance_ids:["original"]});
 const graph=[node("source","code_scout"),node("cause","causal_scout"),node("counter","code_scout",["cause"])];
 const candidate={disposition:"PLAN",unknowns:[],evidence_refs:["EVI_1"],model_selection:{roles:["code_scout","causal_scout"],work_graph:graph}};
 assert.deepEqual(consultationResearchGraph(candidate,["code_scout","causal_scout"],["EVI_1"]),graph);
 assert.equal(consultationResearchGraph(candidate,["code_scout"],["EVI_1"]),null);assert.equal(consultationResearchGraph(candidate,["code_scout","causal_scout"],["EVI_2"]),null);
 assert.equal(consultationResearchGraph({...candidate,model_selection:{...candidate.model_selection,work_graph:[{...graph[0],kind:"tool"}]}},["code_scout","causal_scout"],["EVI_1"]),null);
});


test("feedback recovery reuses saved diagnosis and does not replay an unobserved review",async()=>{
 const h=harness();h.args.review=async()=>{h.calls.review++;throw Error("review effect unknown");};
 await assert.rejects(boundedHypothesisFeedback(h.args),/review effect unknown/);
 assert.equal(h.store.get("hypothesis_feedback_diagnosis_result").state,"RESULT");
 const resumed=await boundedHypothesisFeedback(h.args);assert.equal(resumed.state,"OUTCOME_UNCERTAIN");assert.equal(resumed.unknown_stage,"review");assert.deepEqual(h.calls,{diagnose:1,review:1});
});
test("feedback recovery continues a genuinely not-started review after a saved diagnosis",async()=>{
 const h=harness();const save=h.args.save;h.args.save=async(key,v)=>{if(key==="hypothesis_feedback_review_intent")throw Error("before review intent");return save(key,v);};
 await assert.rejects(boundedHypothesisFeedback(h.args),/before review intent/);assert.equal(h.calls.review,0);h.args.save=save;
 const r=await boundedHypothesisFeedback(h.args);assert.equal(r.accepted,true);assert.deepEqual(h.calls,{diagnose:1,review:1});
});

test("insufficient external review does not hide grounded local rejection",async()=>{
 const h=harness();
 h.args.initialReview={
  external:{provider:"external",json:{verdict:"INSUFFICIENT_EVIDENCE",reason:"External reviewer unavailable"}},
  local:{provider:"local",json:{verdict:"FAIL",reason:"Registered source contradicts the hypothesis",claims:[{statement:"Actual source refutes the claim",evidence_refs:["EVI_1"],counter_evidence_refs:["EVI_2"]}]}}
 };
 let consulted=0;
 h.args.consult=async()=>{consulted++;return {state:"ADVISORY_ONLY",authority:"ADVISORY_ONLY"};};
 const result=await boundedHypothesisFeedback(h.args);
 assert.equal(result.feedback.provider,"local");
 assert.equal(result.feedback.verdict,"FAIL");
 assert.equal(result.accepted,true);
 assert.equal(consulted,1);
 assert.deepEqual(h.calls,{diagnose:1,review:1});
});
test("external PASS retains priority over a conflicting local FAIL",async()=>{
 const h=harness();
 h.args.initialReview={external:{provider:"external",json:{verdict:"PASS",reason:"Evidence sufficient"}},local:{provider:"local",json:{verdict:"FAIL",reason:"Local concern"}}};
 assert.equal(await boundedHypothesisFeedback(h.args),null);
 assert.deepEqual(h.calls,{diagnose:0,review:0});
});

test("nondecisive local and external reviews cannot trigger a diagnosis rewrite",async()=>{
 for(const initialReview of [
  {external:{provider:"external",json:{verdict:"INSUFFICIENT_EVIDENCE",reason:"Evidence not available"}},local:{provider:"local",json:{verdict:"INSUFFICIENT_EVIDENCE",reason:"Local review lacks proof"}}},
  {local:{provider:"local",json:{verdict:"INSUFFICIENT_EVIDENCE",reason:"Local review lacks proof"}}},
  {external:{provider:"external",json:{verdict:"UNKNOWN",reason:"No decision"}},local:{provider:"local",json:{verdict:"UNKNOWN",reason:"No decision"}}}
 ]){
  const h=harness();h.args.initialReview=initialReview;
  assert.equal(await boundedHypothesisFeedback(h.args),null);
  assert.deepEqual(h.calls,{diagnose:0,review:0});
  assert.equal(h.store.size,0);
 }
});

test("consultation rebuttal inherits all prerequisite receipts and rejects conflicting or missing observations",()=>{
 const {consultationDependencyEvidence}=require("../workflow.js");
 const graph=[{task_id:"root",depends_on:[]},{task_id:"middle",depends_on:["root"]},{task_id:"sibling",depends_on:["root"]},{task_id:"final",depends_on:["middle","sibling"]}];
 const receipt=(evidence_id,value)=>({evidence_id,value});
 const root=receipt("EVI_ROOT","actual source"),mid=receipt("EVI_MID","actual dependency"),side=receipt("EVI_SIDE","independent source");
 const record=(...tool_evidence)=>({status:"RESULT",observation:{tool_evidence}});
 const records=new Map([["root",record(root)],["middle",record(mid)],["sibling",record(root,side)]]);
 const load=node=>records.get(node.task_id);
 assert.deepEqual(consultationDependencyEvidence(graph,graph[3],load),[root,mid,side]);
 assert.deepEqual(consultationDependencyEvidence(graph,graph[0],load),[]);
 records.set("sibling",record(receipt("EVI_ROOT","different source")));
 assert.throws(()=>consultationDependencyEvidence(graph,graph[3],load),/HYPOTHESIS_CONSULT_EVIDENCE_CONFLICT/);
 records.delete("sibling");
 assert.throws(()=>consultationDependencyEvidence(graph,graph[3],load),/HYPOTHESIS_CONSULT_DEPENDENCY_RESULT_MISSING/);
});
test("interrupted consultation can settle from an existing bound arbitration without replay or bypass of independent review",async()=>{
 const h=harness({verdict:"FAIL"});let invokes=0,key,saved;
 h.args.initialReview.external.json.claims=[{statement:"Source contradicts cause",evidence_refs:["EVI_1"],counter_evidence_refs:["EVI_2"]}];
 h.args.consult=async(_feedback,binding)=>{invokes++;key=binding;saved={state:"ARBITRATED",authority:"ADVISORY_ONLY",tool_evidence:[]};throw Error("interrupted after arbitration commit");};
 await assert.rejects(boundedHypothesisFeedback(h.args),/interrupted after arbitration commit/);
 h.args.reconcileConsult=async binding=>{assert.equal(binding,key);return saved;};
 const result=await boundedHypothesisFeedback(h.args);
 assert.deepEqual(result.consultation,saved);assert.equal(result.accepted,false);assert.equal(invokes,1);assert.deepEqual(h.calls,{diagnose:1,review:1});
 assert.equal(h.store.get("hypothesis_feedback_consult_result").binding,key);
});
test("consultation without an observed arbitration receipt remains unknown without replay",async()=>{
 const h=harness();let invokes=0;
 h.args.initialReview.external.json.claims=[{statement:"Source contradicts cause",evidence_refs:["EVI_1"],counter_evidence_refs:["EVI_2"]}];
 h.args.consult=async()=>{invokes++;throw Error("unknown consultation effect");};
 await assert.rejects(boundedHypothesisFeedback(h.args),/unknown consultation effect/);
 h.args.reconcileConsult=async()=>null;
 const r=await boundedHypothesisFeedback(h.args);assert.equal(r.state,"OUTCOME_UNCERTAIN");assert.equal(r.unknown_stage,"consult");assert.equal(invokes,1);assert.deepEqual(h.calls,{diagnose:0,review:0});
});

test("receipt-only feedback recovery does not start a missing step and later resumes it",async()=>{
 const h=harness();const probe=await boundedHypothesisFeedback({...h.args,receiptOnly:true,deferUncertain:true});assert.equal(probe.state,"OUTCOME_UNCERTAIN");assert.equal(h.store.size,0);
 h.args.diagnose=async()=>{h.calls.diagnose++;throw Error("lost diagnosis response");};await assert.rejects(boundedHypothesisFeedback(h.args),/lost diagnosis response/);
 const reconcileDiagnosis=async()=>({diagnosis:diagnosis("different cause",ids)});
 const partial=await boundedHypothesisFeedback({...h.args,receiptOnly:true,deferUncertain:true,reconcileDiagnosis});assert.equal(partial.unknown_stage,"review");assert.equal(h.store.has("hypothesis_feedback_outcome"),false);assert.deepEqual(h.calls,{diagnose:1,review:0});
 const done=await boundedHypothesisFeedback({...h.args,deferUncertain:true,reconcileDiagnosis});assert.equal(done.accepted,true);assert.deepEqual(h.calls,{diagnose:1,review:1});
});
test("a lost review can settle from its exact child observation rather than re-inference",async()=>{
 const h=harness();h.args.review=async()=>{h.calls.review++;throw Error("lost review response");};await assert.rejects(boundedHypothesisFeedback(h.args),/lost review response/);
 const done=await boundedHypothesisFeedback({...h.args,receiptOnly:true,deferUncertain:true,reconcileReview:async()=>({local:{provider:"local",json:{verdict:"PASS"}}})});assert.equal(done.accepted,true);assert.deepEqual(h.calls,{diagnose:1,review:1});
});

test("advisory evidence projects only admitted intact records and detects duplicate/conflicting material",()=>{
 const {admittedAdvisoryEvidence,mergeAdvisoryToolEvidence,groundedAdvisoryClaim}=require("../control/advisory-evidence.js");
 const {makeEvidenceRecord}=require("../control/evidence-registry.js"),{makeToolResult}=require("../control/read-only-tool-runtime.js");
 const allowed=makeEvidenceRecord("LOCAL_RUNTIME",{observation:"first exact observation"}),privateRecord=makeEvidenceRecord("LOCAL_RUNTIME",{observation:"not admitted material"});
 const tool=makeToolResult("source.read",{path:"a.js",content:"observed export"});
 assert.deepEqual(admittedAdvisoryEvidence([allowed,privateRecord,tool,allowed],[allowed.evidence_id,tool.evidence_id]),[allowed,tool]);
 const changed=structuredClone(allowed);changed.payload.observation="forged";
 assert.throws(()=>admittedAdvisoryEvidence([allowed,changed],[allowed.evidence_id]),/HASH_MISMATCH/);
 const receipt=({schema,status,...rest})=>rest;
 assert.deepEqual(mergeAdvisoryToolEvidence([receipt(tool),receipt(tool)]),[receipt(tool)]);
 const changedTool=structuredClone(receipt(tool));changedTool.data.content="forged";
 assert.throws(()=>mergeAdvisoryToolEvidence([receipt(tool),changedTool]),/HASH_MISMATCH/);
 const ids=new Set([allowed.evidence_id,tool.evidence_id]);
 assert.equal(groundedAdvisoryClaim({evidence_refs:[allowed.evidence_id],counter_evidence_refs:[tool.evidence_id]},ids),true);
 assert.equal(groundedAdvisoryClaim({evidence_refs:[allowed.evidence_id],counter_evidence_refs:[tool.evidence_id,privateRecord.evidence_id]},ids),false);
});
test("arbitration accepts only an exact single intended model receipt and admitted output references",()=>{
 const {exactAdvisoryCandidate,advisoryModelReceipt}=require("../control/advisory-evidence.js"),{contentHash}=require("../../orchestrator/durable-contracts.js"),{PERSONAL_MODEL_IDS}=require("../roles.js");
 const model="dasd4b",ref="EVI_"+"a".repeat(24);
 const task={task_id:"one",kind:"diagnosis",role:"diagnoser",depends_on:[],paths:[],deliverable:"Reassess",verification:"Independent check",acceptance_ids:["A"]};
 const candidate={disposition:"PLAN",unknowns:[],evidence_refs:[ref],model_selection:{roles:["diagnoser"],work_graph:[task],policy:"advisory"}};
 const evaluation={state:"CANDIDATE_ONLY",execution_authority:"NONE",quality_status:"NOT_VERIFIED",selected_candidate:candidate,calls:[{model,model_id:PERSONAL_MODEL_IDS[model],status:"CANDIDATE_VALID",invocation_phase:"ARBITRATION",output:candidate,output_digest:contentHash(candidate)}]};
 assert.deepEqual(exactAdvisoryCandidate(evaluation,model,[ref]),candidate);
 assert.equal(advisoryModelReceipt(evaluation,model).physical_qualification,"NOT_VERIFIED");
 assert.equal(exactAdvisoryCandidate(evaluation,model,[]),null);
 for(const failure of ["wrong_model","two_calls","digest","phase"]){
  const bad=structuredClone(evaluation);
  if(failure==="wrong_model")bad.calls[0].model="deepseek4b";
  if(failure==="two_calls")bad.calls.push({...bad.calls[0]});
  if(failure==="digest")bad.calls[0].output_digest="a".repeat(64);
  if(failure==="phase")bad.calls[0].invocation_phase="COMMAND_PLAN";
  assert.equal(exactAdvisoryCandidate(bad,model,[ref]),null,failure);
 }
});

test("saved arbitration receipt recovery revalidates exact bound model/evidence before reuse without any dispatch",()=>{
 const {assertSavedAdvisoryOutcome,advisoryModelReceipt}=require("../control/advisory-evidence.js"),{contentHash}=require("../../orchestrator/durable-contracts.js"),{PERSONAL_MODEL_IDS}=require("../roles.js");
 const model="dasd4b",ref="EVI_"+"a".repeat(24);
 const task={task_id:"one",kind:"diagnosis",role:"diagnoser",depends_on:[],paths:[],deliverable:"Reassess",verification:"Independent check",acceptance_ids:["A"]};
 const candidate={disposition:"PLAN",unknowns:[],evidence_refs:[ref],model_selection:{roles:["diagnoser"],work_graph:[task],policy:"advisory"}};
 const decision={state:"CANDIDATE_ONLY",execution_authority:"NONE",quality_status:"NOT_VERIFIED",selected_candidate:candidate,calls:[{model,model_id:PERSONAL_MODEL_IDS[model],status:"CANDIDATE_VALID",invocation_phase:"ARBITRATION",output:candidate,output_digest:contentHash(candidate)}]};
 const outcome={state:"ARBITRATED",authority:"ADVISORY_ONLY",tasks:[],arbitration:candidate,tool_evidence:[],advisory_model_receipt:advisoryModelReceipt(decision,model)};
 const saved={binding:"bound",decision,outcome,arbitrator_model:model};
 assert.equal(assertSavedAdvisoryOutcome(saved,"bound",[ref]),outcome);
 const old=structuredClone(saved);delete old.outcome.advisory_model_receipt;
 assert.equal(assertSavedAdvisoryOutcome(old,"bound",[ref]),old.outcome);
 assert.throws(()=>assertSavedAdvisoryOutcome(saved,"wrong",[ref]),/RECEIPT_INVALID/);
 assert.throws(()=>assertSavedAdvisoryOutcome(saved,"bound",[]),/RECEIPT_MISMATCH/);
 for(const changed of ["model","advice","receipt","tools"]){
  const bad=structuredClone(saved);
  if(changed==="model")bad.decision.calls[0].model="deepseek4b";
  if(changed==="advice")bad.outcome.arbitration.expected_decision="forged";
  if(changed==="receipt")bad.outcome.advisory_model_receipt.selected_model="deepseek4b";
  if(changed==="tools")bad.outcome.tool_evidence.push({evidence_id:"TRE_forged",tool:"source.read",data:{content:"forged"}});
  assert.throws(()=>assertSavedAdvisoryOutcome(bad,"bound",[ref]),/RECEIPT_|TOOL_RESULT_/);
 }
});
