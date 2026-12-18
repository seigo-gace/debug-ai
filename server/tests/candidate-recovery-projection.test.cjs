"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {compactCandidateRecoveryInput}=require("../control/candidate-recovery-projection.js");

test("candidate recovery preserves immutable requirement and projects machine-only packet fields",()=>{
 const input={
  patch_packet:{
   packet_digest:"a".repeat(64),
   payload:{
    run_id:"run_1",development_ref:"development_1",basis_kind:"DEVELOPMENT_PLAN",
    repository_revision:"tree_1",paths:["scripts/new.cjs"],
    source_excerpts:[{path:"scripts/new.cjs",exists:false,excerpt:""}],
    precondition_hashes:{},test_inventory:[{name:"test"}],invariants:[{name:"x"}],evidence_refs:["EVI_x"],
    requirement_contract:{
     schema:"debugai.requirement-evidence/v1",origin:"CALLER_INPUT",
     input:{verbatim_request:"original",verbatim_task:"Create the file",verbatim_context:{graph_task:{task_id:"work_0"}}},
     fields:{requested_behavior:null},coverage_status:"INSUFFICIENT_EVIDENCE",semantic_verification:"UNKNOWN"
    }
   }
  },
  caller_evidence:[
   {payload:{kind:"initial_source",value:{path:"scripts/new.cjs",exists:false}}},
   {payload:{kind:"unrelated",value:{secret:"omit"}}}
  ]
 };
 const out=compactCandidateRecoveryInput(input);
 assert.equal(out.patch_packet.payload.requirement_contract.input.verbatim_task,"Create the file");
 assert.deepEqual(out.patch_packet.payload.paths,["scripts/new.cjs"]);
 assert.equal(out.patch_packet.payload.test_inventory,undefined);
 assert.equal(out.patch_packet.payload.evidence_refs,undefined);
 assert.equal(out.caller_evidence.length,1);
 assert.equal(out.recovery_contract.mode,"CANDIDATE_ONLY");
});

test("candidate recovery keeps bounded existing source for actual repair",()=>{
 const out=compactCandidateRecoveryInput({
  patch_packet:{payload:{source_excerpts:[{path:"src/a.cjs",exists:true,sha256:"b".repeat(64),excerpt:"const x=1;"}],paths:["src/a.cjs"],requirement_contract:{input:{verbatim_task:"repair"}}}},
  caller_evidence:[]
 });
 assert.equal(out.patch_packet.payload.source_excerpts[0].excerpt,"const x=1;");
 assert.equal(out.patch_packet.payload.source_excerpts[0].sha256,"b".repeat(64));
});
