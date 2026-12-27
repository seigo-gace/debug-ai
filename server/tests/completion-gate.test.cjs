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
 const review={verdict:"PASS",decision:"DONE",claims:Object.keys(candidate.sections).map(key=>({type:"INFERENCE",statement:"SECTION "+key+": independent comparison to requested scope",evidence_refs:["EVI_artifact","EVI_request","EVI_source"]}))};
 const ok={capability:"design",deliverable:d,reviews:[review],allTasksObserved:true,evidenceGap:false,repositoryRevision:"rev",patchApplied:false};
 assert.equal(evaluatePlanningCompletion(ok).complete,true);
 for(const type of ["UNKNOWN","HYPOTHESIS","REJECTED"]){const conflict=evaluatePlanningCompletion({...ok,reviews:[{...review,claims:[...review.claims,{type,statement:"SECTION requirements: material requirement remains unresolved"}]}]});assert.equal(conflict.complete,false);assert.equal(conflict.section_review_coverage.requirements,false);}
 // A deliverable and reviewer cannot erase an unresolved selected research task.
 const unresolved=evaluatePlanningCompletion({...ok,unresolvedResearch:[{task_id:"research_0",unknown:"Actual interface contract remains unread"}]});
 assert.equal(unresolved.complete,false);assert.equal(unresolved.checks.evidence_sufficient,false);
 assert.deepEqual(unresolved.unresolved_research,[{task_id:"research_0",unknown:"Actual interface contract remains unread"}]);
 assert.equal(evaluatePlanningCompletion({...ok,reviews:[{...review,claims:[{type:"INFERENCE",statement:"General approval",evidence_refs:["EVI_artifact","EVI_request","EVI_source"]}]}]}).checks.independent_section_coverage,false);
 const partial=evaluatePlanningCompletion({...ok,reviews:[{...review,claims:review.claims.slice(1)}]});
 assert.equal(partial.complete,false);assert.equal(partial.section_review_coverage.requirements,false);
 const missingBinding=evaluatePlanningCompletion({...ok,reviews:[{...review,claims:[{...review.claims[0],evidence_refs:["EVI_artifact"]},...review.claims.slice(1)]}]});
 assert.equal(missingBinding.complete,false);
 const planning={...candidate,capability:"planning",sections:Object.fromEntries(require("../command-module/index.js").PLANNING_DELIVERABLE_FIELDS.planning.map(k=>[k,"actual "+k]))};
 const planningReview={...review,claims:Object.keys(planning.sections).map(key=>({type:"INFERENCE",statement:"SECTION "+key+": comparison",evidence_refs:["EVI_artifact","EVI_request","EVI_source"]}))};
 assert.equal(evaluatePlanningCompletion({...ok,capability:"planning",deliverable:{...d,capability:"planning",candidate:planning},reviews:[planningReview]}).complete,true);
 assert.equal(evaluatePlanningCompletion({...ok,capability:"planning",deliverable:{...d,capability:"planning",candidate:planning},reviews:[review]}).complete,false);
 assert.equal(evaluatePlanningCompletion({...ok,deliverable:{...d,candidate:{...candidate,sections:{requirements:"only requirements"}}}}).complete,false);
 assert.equal(evaluatePlanningCompletion({...ok,deliverable:{...d,candidate:{disposition:"PLAN",unknowns:[],action_plan:["old generic plan"],expected_decision:"design",tool_selection:"existing",correction:"none",verification:"check",completion_criteria:"requirement",evidence_refs:["EVI_source"]}}}).complete,false);
 for(const change of [{patchApplied:true},{evidenceGap:true},{allTasksObserved:false},{repositoryRevision:"other"},{reviews:[{...review,claims:[]}]},{reviews:[{...review,claims:[{type:"UNKNOWN"}]}]},{deliverable:{...d,candidate:{...candidate,unknowns:["missing"]}}},{deliverable:{...d,candidate:{...candidate,evidence_refs:["EVI_request"]}}}])assert.equal(evaluatePlanningCompletion({...ok,...change}).complete,false);
 assert.equal(evaluateCompletionGate({}).complete,false);
});

test("explicit acceptance requires independent comparison bound to actual requirement and artifact",()=>{
 const {evaluateAcceptanceReview,developmentAcceptanceReviewCoverage}=require("../control/completion-gate.js");
 const requirements=[{acceptance_id:"export",requirement:"Export 43",verification:"Read actual export and execute assertion"}],anchorIds=["request","candidate"],availableEvidenceIds=["request","candidate","check"];
 const review={verdict:"PASS",decision:"DONE",claims:[{type:"INFERENCE",statement:"ACCEPTANCE export: source exports 43; executed check returns 43",evidence_refs:availableEvidenceIds}]},input={requirements,review,anchorIds,availableEvidenceIds};
 assert.equal(evaluateAcceptanceReview(input).complete,true);
 assert.equal(evaluateAcceptanceReview({...input,requirements:[...requirements,...requirements]}).complete,false);
 for(const type of ["UNKNOWN","HYPOTHESIS","REJECTED"]){const conflict=evaluateAcceptanceReview({...input,review:{...review,claims:[...review.claims,{type,statement:"ACCEPTANCE export: original requirement remains unverified"}]}});assert.equal(conflict.complete,false);assert.deepEqual(conflict.missing,["export"]);}
 for(const claims of [[{...review.claims[0],statement:"Generic PASS"}],[{...review.claims[0],evidence_refs:["request","check"]}],[{...review.claims[0],evidence_refs:[...availableEvidenceIds,"unknown"]}],[...review.claims,{type:"UNKNOWN",statement:"Unresolved behavior"}]])assert.equal(evaluateAcceptanceReview({...input,review:{...review,claims}}).complete,false);
 const plan={model_selection:{acceptance_catalog:requirements,work_graph:[{task_id:"review",kind:"review",acceptance_ids:["export"]}]}},row={task_id:"review",status:"RESULT",result:review,acceptance_review:evaluateAcceptanceReview(input)};
 assert.equal(developmentAcceptanceReviewCoverage(plan,[row]).complete,false);
 assert.equal(developmentAcceptanceReviewCoverage(plan,[{...row,evidence_refs:availableEvidenceIds}]).complete,true);
 assert.equal(developmentAcceptanceReviewCoverage(plan,[row,row]).complete,false);
 assert.equal(developmentAcceptanceReviewCoverage({model_selection:{...plan.model_selection,acceptance_catalog:[...requirements,...requirements]}},[{...row,evidence_refs:availableEvidenceIds}]).complete,false);
 assert.equal(developmentAcceptanceReviewCoverage(plan,[{...row,result:{...review,claims:[...review.claims,{type:"UNKNOWN",statement:"Material remaining uncertainty"}]}}]).complete,false);
 assert.equal(developmentAcceptanceReviewCoverage(plan,[{...row,evidence_refs:availableEvidenceIds}]).complete,true);
 assert.equal(developmentAcceptanceReviewCoverage(plan,[{...row,evidence_refs:["request","candidate"]}]).complete,false);
 assert.equal(developmentAcceptanceReviewCoverage(plan,[{...row,acceptance_review:null}]).complete,false);
 for(const type of ["UNKNOWN","HYPOTHESIS","REJECTED"]){const contradictory={...row,result:{...review,claims:[...review.claims,{type,statement:"ACCEPTANCE export: unresolved original requirement"}]}};assert.equal(developmentAcceptanceReviewCoverage(plan,[contradictory]).complete,false);}
});


test("requirement repair preserves earlier claims and refuses unresolved or foreign evidence",()=>{
 const {evaluateAcceptanceReview,mergeAcceptanceReviewCorrection}=require("../control/completion-gate.js");
 const requirements=["A","B","C","D"].map(acceptance_id=>({acceptance_id})),anchorIds=["req","artifact"],availableEvidenceIds=[...anchorIds,"check"];
 const claim=(id,refs=anchorIds)=>({type:"INFERENCE",statement:"ACCEPTANCE "+id+": concrete comparison",evidence_refs:refs});
 const review=claims=>({verdict:"PASS",decision:"DONE",claims});const assess=review=>evaluateAcceptanceReview({requirements,review,anchorIds,availableEvidenceIds});
 const old=review([claim("A"),claim("B")]);assert.deepEqual(assess(old).missing,["C","D"]);
 assert.equal(assess(mergeAcceptanceReviewCorrection(old,review([claim("C"),claim("D",["req","different_candidate"])]))).complete,false);
 const merged=mergeAcceptanceReviewCorrection(old,review([claim("C"),claim("D")]));assert.deepEqual(merged.claims.slice(0,2),old.claims);assert.equal(assess(merged).complete,true);
 const contradicted=mergeAcceptanceReviewCorrection(merged,{verdict:"INSUFFICIENT_EVIDENCE",decision:"INSUFFICIENT_EVIDENCE",claims:[{type:"UNKNOWN",statement:"ACCEPTANCE A: contradiction remains"}]});assert.equal(assess(contradicted).complete,false);
 assert.equal(assess(mergeAcceptanceReviewCorrection(contradicted,review([claim("A")]))).complete,false);
});

test("research acceptance source groups are criterion-local and recomputed from saved proof",()=>{
 const {evaluateAcceptanceReview,developmentAcceptanceReviewCoverage}=require("../control/completion-gate.js");
 const requirements=[{acceptance_id:"compare"},{acceptance_id:"other"}],anchorIds=["request","artifact"],availableEvidenceIds=["request","artifact","a","a2","b"];
 const groups=[{acceptance_id:"compare",task_id:"r0",evidence_ids:["a","a2"]},{acceptance_id:"compare",task_id:"r1",evidence_ids:["b"]}];
 const claim=(id,refs)=>({type:"INFERENCE",statement:"ACCEPTANCE "+id+": concrete assessment",evidence_refs:[...anchorIds,...refs]});
 const review={verdict:"PASS",decision:"DONE",claims:[claim("compare",["a2","b"]),claim("other",[])]};
 const input={requirements,review,anchorIds,availableEvidenceIds,requiredSourceGroups:groups};
 const proof=evaluateAcceptanceReview(input);assert.equal(proof.complete,true);assert.deepEqual(proof.required_source_groups,groups);
 const plan={model_selection:{acceptance_catalog:requirements,work_graph:[{task_id:"review",kind:"review",acceptance_ids:["compare","other"]}]}};
 const row={task_id:"review",status:"RESULT",result:review,acceptance_review:proof,evidence_refs:availableEvidenceIds};
 assert.equal(developmentAcceptanceReviewCoverage(plan,[row]).complete,true);
 const missing={...review,claims:[claim("compare",["a"]),claim("other",["b"])]};
 assert.deepEqual(evaluateAcceptanceReview({...input,review:missing}).missing,["compare"]);
 assert.equal(developmentAcceptanceReviewCoverage(plan,[{...row,result:missing}]).complete,false);
 assert.equal(evaluateAcceptanceReview({...input,review:{...review,claims:[...review.claims,{type:"UNKNOWN",statement:"ACCEPTANCE compare: contradictory evidence remains"}]}}).complete,false);
 assert.equal(evaluateAcceptanceReview({...input,availableEvidenceIds:availableEvidenceIds.filter(x=>x!=="b")}).complete,false);
 assert.equal(evaluateAcceptanceReview({...input,requiredSourceGroups:[]}).complete,true);
});
