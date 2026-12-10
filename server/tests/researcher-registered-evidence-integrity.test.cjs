"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {makeResearcherContinuationInvoke}=require("../control/role-work-item/adapters/researcher-work-item-adapter.js");
const {makeToolResult}=require("../control/read-only-tool-runtime.js");
test("Researcher refuses tampered admitted top-level tool receipt before model inference",async()=>{
  const r=makeToolResult("source.read",{path:"src/a.js",content:"hello",sha256:"a".repeat(64),truncated:false});
  const tampered=structuredClone(r);tampered.data.content="forged";
  const prompt={system:"Research",user:JSON.stringify({task:{original_system:"Research",original_user:JSON.stringify({task:"Review source"}),completed_tool_observations:[],registered_tool_evidence:[]},registered_evidence:[tampered]})};
  let calls=0;const invoke=makeResearcherContinuationInvoke(async()=>{calls++;throw Error("must not infer");},[r.evidence_id]);
  await assert.rejects(invoke(prompt,{previousProgress:{}}),/TOOL_RESULT_HASH_MISMATCH/);
  assert.equal(calls,0);
});

const {makeEvidenceRecord}=require("../control/evidence-registry.js");
const {collectionPrimarySource,beginResearcherSourceCoverageRepair}=require("../control/role-work-item/adapters/researcher-work-item-adapter.js");
function collectedRecord(authority="REGISTERED_PUBLIC_KB"){
 const id="candidate-1";
 return makeEvidenceRecord("OFFICIAL_EXTERNAL",{title:"Official document",url:"https://example.org/releases/v1.2.3/LICENSE",authority,excerpt:"Permission is hereby granted, free of charge",source_ref:id,canonical_record_id:"original-1",content_hash:"a".repeat(64),version:"v1.2.3",revision_id:"rev1",source_assessment:{policy:"REGISTERED_KB_OR_INDEPENDENT_GENERAL_V1",candidate_id:id,request_id:"debugai_12345678-1234-1234-1234-123456789abc",result_hash:"b".repeat(64),reasons:authority==="REGISTERED_PUBLIC_KB"?["REGISTERED_PUBLIC_KB"]:["INDEPENDENT_GENERAL_AGREEMENT:c1"],registered_kb_source:authority==="REGISTERED_PUBLIC_KB"?{target_id:"official-1",official_url:"https://example.org/releases/v1.2.3/LICENSE"}:null}});
}
test("collected KB originals retain actual URL and edition and enter the existing omitted-source repair",()=>{
 const r=collectedRecord(),{integrity,...view}=r;
 const p=collectionPrimarySource(view);
 assert.equal(p.evidence_id,r.evidence_id);assert.equal(p.source_ref,r.payload.url);assert.equal(p.version,"v1.2.3");assert.equal(p.excerpt,r.payload.excerpt);
 // An excerpt is not proof of a complete license text.
 assert.equal(p.excerpt_truncated,true);
 const prompt={system:"Research",user:JSON.stringify({task:{original_system:"Research",original_user:JSON.stringify({task:"Compare license and version"}),completed_tool_observations:[],registered_tool_evidence:[]},registered_evidence:[view]})};
 const prior={research_status:"INSUFFICIENT_EVIDENCE",answer:"Need license",evidence_refs:[],rejected_source_refs:[],contradictions:[],bound_version:null};
 const repair=beginResearcherSourceCoverageRepair(prompt,[r.evidence_id],prior);
 assert.equal(repair.research_recovery.source_repair.target,r.evidence_id);
});
test("collected source identity cannot be forged by changing a projected record; general sources stay nonprimary",()=>{
 const r=collectedRecord(),{integrity,...view}=r;
 const changed=structuredClone(view);changed.payload.excerpt="fabricated";
 assert.throws(()=>collectionPrimarySource(changed),/RESEARCH_RECOVERY_COLLECTION_EVIDENCE_BINDING_INVALID/);
 assert.equal(collectionPrimarySource(collectedRecord("INDEPENDENT_GENERAL_AGREEMENT")),null);
});
