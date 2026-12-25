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

test("independent public review targets the actual confirmed retained hypothesis and its exact evidence, not first alternative",()=>{
 const {makePublicHypothesisReviewPayload,publicHypothesisReviewEvidence}=require("../workflow.js"),{makeEvidenceRecord}=require("../control/evidence-registry.js");
 const records=["independent timing observation","observed conversion failure","distinct counterexample","extra observed diagnostic context"].map(value=>makeEvidenceRecord("LOCAL_RUNTIME",{kind:"fixture_execution_observed",value}));
 const [timing,conversion,counter,extra]=records.map(r=>r.evidence_id);
 const first=active("H1","A timing delay causes the missing response.",[timing]);
 const second=active("H2","The conversion returns an invalid value.",[conversion,extra],[counter]);
 const diagnosis=result([first,second],{statement:second.statement,evidence_refs:[conversion]});
 assert.deepEqual(parseAndValidateRoleOutput("diagnoser",diagnosis,{...options,availableEvidenceIds:records.map(r=>r.evidence_id)}),diagnosis);
 assert.equal(reviewableHypothesisStatement(diagnosis),second.statement);
 const payload=makePublicHypothesisReviewPayload({diagnosisJson:diagnosis,localRecords:records});
 assert.equal(payload.statement,second.statement);assert.deepEqual(payload.registered_evidence.hypothesis_support_refs,[conversion]);assert.deepEqual(payload.registered_evidence.hypothesis_counter_refs,[counter]);
 assert.deepEqual(publicHypothesisReviewEvidence({diagnosisJson:diagnosis,localRecords:records}).registered_evidence,payload.registered_evidence);
 const forged={...diagnosis,confirmed_root_cause:{statement:second.statement,evidence_refs:[timing]}};
 assert.equal(graphDiagnosisQualified({result:forged,diagnosis_performed:true,failure_evidence_ids:[timing,conversion]}),false);
 assert.throws(()=>makePublicHypothesisReviewPayload({diagnosisJson:forged,localRecords:records}),/ROOT_CAUSE_SUPPORT_REQUIRED/);
 const uncertain=result([first,second]);assert.equal(makePublicHypothesisReviewPayload({diagnosisJson:uncertain,localRecords:records}).statement,first.statement);
});

if(process.env.DEEPSEEK_CONFIRMED_REVIEW_GATE_FIXTURE==="1")test("actual AI Core direct DeepSeek role selects second causal proposition in independent review, rejects first-proposition evidence transplant",async()=>{
 const {executeCommandModel}=require("../adapters/command-model-gate.js"),{PERSONAL_MODEL_IDS}=require("../roles.js"),{fetch,Agent}=require("undici"),{execFileSync}=require("node:child_process");
 const {makeEvidenceRecord}=require("../control/evidence-registry.js"),{makePublicHypothesisReviewPayload}=require("../workflow.js"),{assertPublicOpaque}=require("../adapters/external-review.js");
 const run=input=>JSON.parse(execFileSync(process.execPath,["-e",`const x=process.argv[1];process.stdout.write(JSON.stringify({input:x,output:String(Number(x)),direct:true}))`,input],{encoding:"utf8"}));
 const records=[run(" "),run("invalid"),run("42")].map(value=>makeEvidenceRecord("LOCAL_RUNTIME",{kind:"fixture_execution_observed",value}));
 const [first,second,counter]=records.map(r=>r.evidence_id),transport=new Agent(),budget=[];
 const spec={origin:new URL(process.env.FACTORY_GATE_URL).origin,model_id:PERSONAL_MODEL_IDS.deepseek4b,runtime_context_tokens:16384,max_output_tokens:1024};
 try{
  for(const bad of [false,true]){
   const out=await executeCommandModel({model:"deepseek4b",spec,options:{system:"Diagnose exact executed conversion observations. Keep competing explanations with falsification conditions and canonically cite only registered evidence. Independently reviewed proposal only.",user:JSON.stringify({role:"diagnoser",first,second,counter,evidence:records}),maxTokens:1024,deadlineAt:Date.now()+20000,dataClass:"LOCAL_ONLY",dispatchBudget:event=>{budget.push(event);},aiCoreInference:{schema:"gace.ai-core.inference-support/v1",purpose:"diagnoser",budget_mode:"explicit",answer_reserve_tokens:256}},fetchImpl:fetch,apiKey:process.env.FACTORY_GATE_KEY,transport,timeoutMs:20000,externalQualification:false});
   if(bad)assert.throws(()=>parseAndValidateRoleOutput("diagnoser",out.content,{roleSemantics:"enforce",strictEvidenceRefs:true,availableEvidenceIds:records.map(r=>r.evidence_id)}),/ROOT_CAUSE_SUPPORT_REQUIRED/);
   else{
    const value=parseAndValidateRoleOutput("diagnoser",out.content,{roleSemantics:"enforce",strictEvidenceRefs:true,availableEvidenceIds:records.map(r=>r.evidence_id)});
    assert.equal(value.hypotheses.length,2);assert.equal(value.hypotheses[1].status,"HYPOTHESIS");
    assert.equal(graphDiagnosisQualified({result:value,diagnosis_performed:true,failure_evidence_ids:[first,second]}),true);
    const payload=makePublicHypothesisReviewPayload({diagnosisJson:value,localRecords:records});assert.equal(payload.statement,value.hypotheses[1].statement);assert.deepEqual(payload.registered_evidence.hypothesis_support_refs,[second]);assert.deepEqual(payload.registered_evidence.hypothesis_counter_refs,[counter]);assert.equal(assertPublicOpaque({privacy:{privacy_class:"PUBLIC",sanitized:true,opaque_evidence:true},hypothesis:payload}),true);
   }
  }
  assert.equal(budget.filter(e=>e.kind==="MODEL_REQUEST").length,2);assert.equal(budget.filter(e=>e.kind==="MODEL_USAGE").length,2);
 }finally{await transport.close();}
});


test("graph causal review requires the current confirmed hypothesis, its exact support and related failure in one positive comparison",()=>{
 const {graphDiagnosisReviewSupported}=require("../control/work-graph-execution.js"),{evaluateAcceptanceReview}=require("../control/completion-gate.js");
 const h1=active("H1","Transport discarded input.",["failure1"]),h2=active("H2","Conversion validity was not checked.",["failure2","source2"]);
 const diagnosis=result([h1,h2],{statement:h2.statement,evidence_refs:["source2"]}),observation={result:diagnosis,diagnosis_performed:true,failure_evidence_ids:["failure1","failure2","unrelated"]};
 const claim=(refs,statement="Causal comparison of actual source and reproduction.")=>({type:"INFERENCE",statement,evidence_refs:refs});
 const check=claims=>graphDiagnosisReviewSupported({observation,review:{verdict:"PASS",decision:"DONE",claims},artifactRef:"artifact"});
 const split=[claim(["failure1"],"Alternate failure."),claim(["req","artifact"],"ACCEPTANCE A: Lists both hypotheses.")];
 assert.equal(evaluateAcceptanceReview({requirements:[{acceptance_id:"A"}],review:{verdict:"PASS",decision:"DONE",claims:split},anchorIds:["req","artifact"],availableEvidenceIds:["req","artifact","failure1"]}).complete,true);
 for(const claims of [split,[claim(["artifact","failure1","source2"])],[claim(["artifact","failure2"])],[claim(["old-artifact","failure2","source2"])],[claim(["artifact","source2","unrelated"])],[claim(["artifact","source2"]),claim(["failure2"])],[claim(["artifact","source2","failure2"]),{type:"UNKNOWN",statement:"Unresolved"}]])assert.equal(check(claims),false);
 assert.equal(check([claim(["artifact","source2","failure2"])]),true);
 const unsure={...observation,result:result([h1,h2])};
 assert.equal(graphDiagnosisReviewSupported({observation:unsure,review:{verdict:"PASS",decision:"DONE",claims:[claim(["failure2"])]},artifactRef:"artifact"}),true);
 assert.equal(graphDiagnosisReviewSupported({observation:unsure,review:{verdict:"PASS",decision:"DONE",claims:[claim(["unrelated"])]},artifactRef:"artifact"}),false);
});
