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

test("collected KB omission repair reaches the existing local model gate with exact admitted EVI and quote scope",async()=>{
 const {validateRequest,researcherSourceWorkItemResponseFormat}=require("../adapters/command-model-gate.js");
 const {WORK_ITEM_ENVELOPE}=require("../control/invocation-compiler.js");
 const {PERSONAL_MODEL_IDS}=require("../roles.js");
 const r=collectedRecord(),{integrity,...view}=r;
 const prompt={system:"Research",user:JSON.stringify({task:{original_system:"Research",original_user:JSON.stringify({task:"Compare license and version"}),completed_tool_observations:[],registered_tool_evidence:[]},registered_evidence:[view]})};
 const prior={research_status:"INSUFFICIENT_EVIDENCE",answer:"Need license",evidence_refs:[],rejected_source_refs:[],contradictions:[],bound_version:null};
 const repair=beginResearcherSourceCoverageRepair(prompt,[r.evidence_id],prior);
 let calls=0;
 const invoke=makeResearcherContinuationInvoke(async p=>{
  calls++;assert.equal(p.researchSourceTarget,r.evidence_id);assert.deepEqual(p.researchQuoteLineIndices,[1]);
  const spec={model_id:PERSONAL_MODEL_IDS.qwen38,max_output_tokens:4096};
  const input={system:p.system,user:p.user,maxTokens:1024,deadlineAt:Date.now()+10000,dataClass:"LOCAL_ONLY",outputEnvelope:WORK_ITEM_ENVELOPE,workItemRole:"researcher",researchSourceTarget:p.researchSourceTarget,researchQuoteLineIndices:p.researchQuoteLineIndices,researchRequirementItemIds:p.researchRequirementItemIds};
  assert.doesNotThrow(()=>validateRequest("qwen38",spec,input,false));
  assert.throws(()=>validateRequest("qwen38",spec,{...input,researchSourceTarget:"EVI_forged"},false),/COMMAND_GATE_RESEARCH_SOURCE_TARGET_INVALID/);
  const variants=researcherSourceWorkItemResponseFormat(p.researchSourceTarget,p.researchQuoteLineIndices,p.researchRequirementItemIds).schema.oneOf;
  const results=variants.find(v=>v.properties.result).properties.result.anyOf;
  const positive=results.find(v=>v.properties.research_status.enum.includes("SUPPORTED")&&v.properties.evidence_refs.minItems===1);
  assert.deepEqual(positive.properties.evidence_refs.items.enum,[r.evidence_id]);
  assert.deepEqual(positive.properties.source_quote_lines.items.enum,["L1"]);
  return {status:"BLOCKED",reason:"model fixture deliberately unavailable"};
 },[r.evidence_id]);
 const out=await invoke(prompt,{previousProgress:repair});assert.equal(calls,1);assert.equal(out.status,"BLOCKED");
});

test("assigned Researcher graph uses existing primary-source repair and assigned requirement ledger",async()=>{
 const r=collectedRecord(),{integrity,...view}=r;
 const original={raw_request:"Design a dependency inventory with external evidence",assigned_task:{task_id:"license-research",role:"researcher",kind:"research",deliverable:"Verify version and publication terms"},dependencies:[{answer:"Unverified dependency context"}],initial_scope:{path:"package.json"},official:[view],tool_evidence:[]};
 const prompt={system:"Research",user:JSON.stringify({task:{original_system:"Research",original_user:JSON.stringify(original),completed_tool_observations:[],registered_tool_evidence:[]},registered_evidence:[view]})};
 const prior={research_status:"INSUFFICIENT_EVIDENCE",answer:"Need primary evidence",evidence_refs:[],rejected_source_refs:[],contradictions:[],bound_version:null};
 const repair=beginResearcherSourceCoverageRepair(prompt,[r.evidence_id],prior);
 assert.equal(repair.research_recovery.source_repair.target,r.evidence_id);
 let called=0;
 const invoke=makeResearcherContinuationInvoke(async p=>{called++;assert.equal(p.researchSourceTarget,r.evidence_id);assert.ok(p.user.includes("Verify version and publication terms"));return {status:"BLOCKED",reason:"fixture deliberately unavailable"};},[r.evidence_id]);
 const out=await invoke(prompt,{previousProgress:repair});assert.equal(called,1);assert.equal(out.status,"BLOCKED");
});
