"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {publicHypothesisReviewEvidence,makePublicHypothesisReviewPayload}=require("../workflow.js");
const {registerEvidenceList}=require("../control/evidence-registry.js");
const {assertPublicOpaque}=require("../adapters/external-review.js");
const {makeToolResult}=require("../control/read-only-tool-runtime.js");

test("external hypothesis review receives registered evidence IDs and real deterministic counts, never private source",()=>{
  const rawPath="/home/admin1/private-secret-file.js";
  const localRecords=registerEvidenceList("LOCAL_RUNTIME",[
    {kind:"deterministic_sandbox_check",status:"FAIL",executed:true,name:rawPath,stderr:"private failure detail"},
    {kind:"deterministic_sandbox_check",status:"PASS",executed:true,name:"control"},
  ]);
  const knowledgeRecords=registerEvidenceList("INTERNAL_KB",[{claim:"historical only"}]);
  const chosen=localRecords[0].evidence_id;
  const payload=publicHypothesisReviewEvidence({
    diagnosisJson:{diagnosis_status:"HYPOTHESES_RETAINED",hypotheses:[{
      id:"H1",status:"HYPOTHESIS",evidence_refs:[chosen,"EVI_FAKE"],
      counter_evidence_refs:[knowledgeRecords[0].evidence_id]
    }]},
    localRecords,knowledgeRecords,officialRecords:[],
    deterministicVerification:{status:"FINAL_INVALID",checks:[
      {name:rawPath,status:"FAIL",executed:true,stderr:"private failure detail"},
      {name:"control",status:"PASS",executed:true},
      {name:"skipped",status:"FAIL",executed:false,timed_out:true}
    ]}
  });
  assert.deepEqual(payload.registered_evidence.local_refs,localRecords.map(x=>x.evidence_id));
  assert.deepEqual(payload.registered_evidence.knowledge_refs,[knowledgeRecords[0].evidence_id]);
  assert.deepEqual(payload.registered_evidence.hypothesis_support_refs,[chosen]);
  assert.deepEqual(payload.registered_evidence.hypothesis_counter_refs,[knowledgeRecords[0].evidence_id]);
  assert.deepEqual(payload.deterministic_reproduction,{
    status:"FINAL_INVALID",check_count:3,executed_count:2,passed_count:1,failed_count:1,timed_out_count:1
  });
  const external={privacy:{privacy_class:"PUBLIC",sanitized:true,opaque_evidence:true},
    hypothesis:{statement:"A hypothetical cause",...payload}};
  assert.equal(assertPublicOpaque(external),true);
  assert.doesNotMatch(JSON.stringify(external),/admin1|private|failure detail|EVI_FAKE/);
});

test("review evidence preserves no-data status rather than fabricating a passing check",()=>{
  const payload=publicHypothesisReviewEvidence({
    diagnosisJson:{diagnosis_status:"INSUFFICIENT_EVIDENCE",hypotheses:[]}
  });
  assert.deepEqual(payload.registered_evidence,{
    local_refs:[],knowledge_refs:[],official_refs:[],tool_refs:[],
    hypothesis_support_refs:[],hypothesis_counter_refs:[]
  });
  assert.deepEqual(payload.deterministic_reproduction,{
    status:"NOT_CONFIGURED",check_count:0,executed_count:0,passed_count:0,failed_count:0,timed_out_count:0
  });
});

test("verified role tool evidence remains reviewable without leaking tool output",()=>{
  const tool=makeToolResult("source.read",{path:"/home/admin1/hidden.js",content:"private source text"});
  const payload=publicHypothesisReviewEvidence({
    diagnosisJson:{diagnosis_status:"HYPOTHESES_RETAINED",hypotheses:[{
      id:"H1",status:"HYPOTHESIS",statement:"offset mismatch",evidence_refs:[tool.evidence_id],
      counter_evidence_refs:["TRE_UNVERIFIED"]
    }]},
    scoutToolEvidence:[tool],researchToolEvidence:[tool],diagnosisToolEvidence:[]
  });
  assert.deepEqual(payload.registered_evidence.tool_refs,[tool.evidence_id]);
  assert.deepEqual(payload.registered_evidence.hypothesis_support_refs,[tool.evidence_id]);
  assert.deepEqual(payload.registered_evidence.hypothesis_counter_refs,[]);
  const reviewed={privacy:{privacy_class:"PUBLIC",sanitized:true,opaque_evidence:true},
    hypothesis:{statement:"offset mismatch",...payload}};
  assert.equal(assertPublicOpaque(reviewed),true);
  assert.doesNotMatch(JSON.stringify(reviewed),/hidden|private source|home/);
});

test("forged role tool evidence cannot be promoted to an external review reference",()=>{
  const tool=makeToolResult("source.read",{path:"original.js",content:"safe"});
  const forged={...tool,evidence_id:"TRE_FORGED"};
  assert.throws(()=>publicHypothesisReviewEvidence({
    diagnosisJson:{hypotheses:[{status:"HYPOTHESIS",evidence_refs:["TRE_FORGED"]}]},
    diagnosisToolEvidence:[forged]
  }),/TOOL_RESULT_EVIDENCE_ID_MISMATCH/);
});

test("real workflow reviewer payload counts exactly registered local and role tool evidence",()=>{
  const local=registerEvidenceList("LOCAL_RUNTIME",[{kind:"initial_source",value:{path:"src/a.js",sha256:"fixture"}}]);
  const tool=makeToolResult("source.read",{path:"src/a.js",content:"secret local content"});
  const payload=makePublicHypothesisReviewPayload({
    diagnosisJson:{diagnosis_status:"HYPOTHESES_RETAINED",hypotheses:[{id:"H1",status:"HYPOTHESIS",
      statement:"Mismatch in offset mapping",evidence_refs:[local[0].evidence_id,tool.evidence_id]}]},
    rawLocalEvidence:[],localRecords:local,scoutToolEvidence:[tool],
    deterministicVerification:{status:"FINAL_INVALID",checks:[{executed:true,status:"FAIL"}]},
    evidenceGap:true,evidenceStatus:"REJECTED"
  });
  assert.equal(payload.local_evidence_count,1,"caller empty does not erase runtime-registered local evidence");
  assert.equal(payload.caller_local_evidence_count,0);
  assert.equal(payload.evidence_count,2,"a repeated result must not inflate counts");
  assert.deepEqual(payload.registered_evidence.tool_refs,[tool.evidence_id]);
  assert.deepEqual(payload.registered_evidence.hypothesis_support_refs,[local[0].evidence_id,tool.evidence_id]);
  assert.equal(payload.evidence_gap_scope,"official_evidence_search");
  assert.equal(payload.deterministic_reproduction.failed_count,1);
  assert.equal(assertPublicOpaque({privacy:{privacy_class:"PUBLIC",sanitized:true,opaque_evidence:true},hypothesis:payload}),true);
  assert.doesNotMatch(JSON.stringify(payload),/secret local content|src\/a.js/);
});

test("review not applicable never exports fabricated diagnosis statement",()=>{
  const payload=makePublicHypothesisReviewPayload({
    diagnosisJson:{diagnosis_status:"INSUFFICIENT_EVIDENCE",hypotheses:[]},notApplicable:true
  });
  assert.equal(payload.statement,null);
  assert.equal(payload.evidence_count,0);
  assert.equal(payload.local_evidence_count,0);
});


test("observed causal_statement diagnosis is handed to hypothesis review rather than skipped",()=>{
  const local=registerEvidenceList("LOCAL_RUNTIME",[{kind:"initial_source",value:{path:"src/index.cjs",sha256:"fixture"}}]);
  const output=makePublicHypothesisReviewPayload({
    diagnosisJson:{diagnosis_status:"HYPOTHESES_RETAINED",hypotheses:[{
      id:"HYP_001",status:"HYPOTHESIS",causal_statement:"The function incorrectly accesses the array one index past its end.",
      evidence_refs:[local[0].evidence_id],counter_evidence_refs:[],falsification_condition:"Observe the current implementation returning the final element for a nonempty array."
    }]},localRecords:local
  });
  assert.equal(output.statement,"The function incorrectly accesses the array one index past its end.");
  assert.deepEqual(output.registered_evidence.hypothesis_support_refs,[local[0].evidence_id]);
  assert.doesNotMatch(JSON.stringify(output),/src\/index.cjs/);
});

test("downstream role can reread full authenticated upstream tool evidence after bounded projection",()=>{
  const {canonicalToolEvidence,downstreamToolEvidenceView}=require("../workflow.js");
  const {createEvidenceContext,addEvidenceToContext,contextEvidenceRecord}=require("../control/read-only-tool-runtime.js");
  const source=makeToolResult("source.read",{path:"src/index.cjs",content:"x".repeat(3200)+"TAIL_EVIDENCE"});
  const raw={evidence_id:source.evidence_id,tool:source.tool,data:source.data,integrity:source.integrity};
  const view=downstreamToolEvidenceView([raw],true);
  assert.doesNotMatch(JSON.stringify(view),/TAIL_EVIDENCE/);
  assert.match(JSON.stringify(view),new RegExp(source.evidence_id));
  assert.match(JSON.stringify(downstreamToolEvidenceView([raw],false)),/TAIL_EVIDENCE/);
  const context=createEvidenceContext({user:JSON.stringify({evidence:view}),baseEvidenceIds:[source.evidence_id]});
  addEvidenceToContext(context,canonicalToolEvidence([raw]),{allowedEvidenceIds:[source.evidence_id]});
  assert.match(contextEvidenceRecord(context,source.evidence_id).payload.content,/TAIL_EVIDENCE/);
  assert.throws(()=>canonicalToolEvidence([{...raw,data:{...raw.data,content:"changed"}}]),/HASH_MISMATCH/);
});

test("graph reviewer receives only current candidate and checks after a failed candidate was repaired",()=>{
  const {graphCandidateReviewEvidence}=require("../workflow.js");
  const failed={kind:"failed_candidate_change",value:{candidate_id:"old",candidate_hash:"oldhash",operations:[{path:"src/a.js",content:"wrong"}]}};
  const original={kind:"isolated_candidate_change",value:{candidate_id:"old",candidate_hash:"oldhash"}};
  const current={kind:"isolated_candidate_change",value:{candidate_id:"new",candidate_hash:"newhash",operations:[{path:"src/a.js",content:"correct"}]}};
  const oldCheck={kind:"deterministic_sandbox_check",status:"FAIL",executed:true,patch_candidate_id:"old",patch_candidate_hash:"oldhash"};
  const newCheck={kind:"deterministic_sandbox_check",status:"PASS",executed:true,patch_candidate_id:"new",patch_candidate_hash:"newhash"};
  const source={kind:"initial_source",value:{path:"src/a.js",content:"original"}};
  const records=registerEvidenceList("LOCAL_RUNTIME",[failed,original,current,oldCheck,newCheck,source]);
  const snapshot=JSON.stringify(records);
  const review=graphCandidateReviewEvidence({request:"Correct src/a.js",paths:["src/a.js"],receipt:{candidate_id:"new",candidate_hash:"newhash",files:[{path:"src/a.js"}],verification:{status:"FINAL_VALID",checks:[newCheck]}},records,inventory:{checks:[]}});
  assert.equal(JSON.stringify(records),snapshot);
  for(const index of [0,1,3])assert.ok(!review.records.some(r=>r.evidence_id===records[index].evidence_id));
  for(const index of [2,4,5])assert.ok(review.records.some(r=>r.evidence_id===records[index].evidence_id));
  assert.deepEqual(review.check_references.map(r=>r.evidence_id),[records[4].evidence_id]);
});
