"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {REVIEW_EXCLUDED_FIELDS,makePatchPacket,makeReviewPacket,publicReviewPacketSummary,assertPatchRequirements,graphPatchRepairPromptView}=require("../control/runtime-packets.js");
const {contentHash}=require("../../orchestrator/durable-contracts.js");

function patchInput(){return{runId:"r",diagnosisRef:"diag",repositoryRevision:"git_baseline",paths:["src/a.js"],reproductionSummary:{status:"FAILED_RETEST",checks:[{status:"FAIL",evidence_refs:["E_FAILED"]}]},invariants:[{name:"requirements",preserved_behavior:["input unchanged"],acceptance_conditions:[{test:"boundary",expected:{status:"PASS"}}],unknowns:["external dependency"]}],testInventory:[{name:"unit",args:["--boundary"]}]};}

test("patch packet retains nested requirements and failed evidence after caller mutation",()=>{
  const input=patchInput(),packet=makePatchPacket(input),before=JSON.stringify(packet);
  input.reproductionSummary.checks[0].status="PASS";
  input.reproductionSummary.checks[0].evidence_refs[0]="E_NOT_EXECUTED";
  input.invariants[0].preserved_behavior.length=0;
  input.invariants[0].acceptance_conditions[0].expected.status="SKIP";
  input.testInventory[0].args.push("--skip");
  assert.equal(JSON.stringify(packet),before);
  assert.equal(packet.packet_digest,contentHash({schema:packet.schema,payload:packet.payload}));
  assert.equal(Object.isFrozen(input.reproductionSummary.checks),false);
});

test("patch packet rejects direct nested requirement and evidence mutation",()=>{
  const packet=makePatchPacket(patchInput());
  assert.throws(()=>{packet.payload.reproduction_summary.checks[0].status="PASS";},TypeError);
  assert.throws(()=>packet.payload.invariants[0].unknowns.push("fabricated"),TypeError);
  assert.throws(()=>{packet.payload.invariants[0].acceptance_conditions[0].expected.status="SKIP";},TypeError);
  assert.equal(packet.payload.reproduction_summary.checks[0].status,"FAIL");
});

test("review packet holdout cannot change nested acceptance verdict through input alias",()=>{
  const condition={status:"FAIL",evidence_refs:["E_TEST_FAILURE"]};
  const input={candidateRef:"candidate",applyReceiptRef:"receipt",repositoryRevision:"git_after",changedPaths:["src/a.js"],diff:"diff",executedTests:[{name:"unit",details:condition}],testResults:[{name:"unit",details:condition}],invariants:[{name:"acceptance",status:"FAIL",details:condition}],prePostHashes:{"src/a.js":{before:"before",after:"after"}}};
  const packet=makeReviewPacket(input),before=JSON.stringify(packet);
  assert.equal(packet.packet_digest,"9db700dc219fc28034cd54348b6a5ec6ee9fa5e92da7efc1dbb6bba55f31d268");
  condition.status="PASS";condition.evidence_refs.length=0;input.prePostHashes["src/a.js"].after="different";
  assert.equal(JSON.stringify(packet),before);
  assert.throws(()=>{packet.payload.test_results[0].details.status="PASS";},TypeError);
  assert.equal(publicReviewPacketSummary(packet).invariants_pass,false);
  assert.equal(packet.packet_digest,contentHash({schema:packet.schema,payload:packet.payload}));
});

test("patch packet binds diagnosis, revision, scope and evidence without model-side mutation authority",()=>{
  const packet=makePatchPacket({runId:"r1",diagnosisRef:"diag_1",repositoryRevision:"git_abc",paths:["src/a.js","src/a.js"],sourceExcerpts:[{path:"src/a.js",excerpt:"const x=1"}],preconditionHashes:{"src/a.js":"a".repeat(64)},reproductionSummary:{status:"REPRODUCED"},testInventory:[{name:"test",configured:true}],invariants:[{name:"scope",status:"PASS"}],prohibitedPaths:[".env"],evidenceRefs:["EVI_1","EVI_1"]});
  assert.equal(packet.schema,"debugai.patch-packet/v1");
  assert.deepEqual(packet.payload.paths,["src/a.js"]);
  assert.deepEqual(packet.payload.evidence_refs,["EVI_1"]);
  assert.match(packet.packet_digest,/^[a-f0-9]{64}$/);
  assert.throws(()=>makePatchPacket({runId:"r1",diagnosisRef:"d",repositoryRevision:"git_x",paths:[".env"],prohibitedPaths:[".env"]}),/PATCH_PACKET_PROHIBITED_PATH/);
});

test("review packet requires actual applied diff and executed tests from fresh deterministic context",()=>{
  const packet=makeReviewPacket({candidateRef:"cand_1",applyReceiptRef:"apply_1",repositoryRevision:"git_after",changedPaths:["src/a.js"],diff:"--- a/src/a.js\n+++ b/src/a.js",prePostHashes:{"src/a.js":{before:"a",after:"b"}},executedTests:[{name:"unit",status:"PASS"}],testResults:[{name:"unit",status:"PASS"}],invariants:[{name:"scope",status:"PASS"}],evidenceRefs:["EVI_TEST"]});
  assert.equal(packet.schema,"debugai.review-packet/v1");
  assert.deepEqual(packet.payload.excluded_fields,REVIEW_EXCLUDED_FIELDS);
  assert.equal(packet.payload.excluded_fields.includes("patch_engineer_raw_reasoning"),true);
  assert.match(packet.packet_digest,/^[a-f0-9]{64}$/);
  assert.throws(()=>makeReviewPacket({candidateRef:"c",applyReceiptRef:"a",repositoryRevision:"git",changedPaths:["x"],diff:"d"}),/REVIEW_PACKET_EXECUTED_TESTS_REQUIRED/);
});

test("public review summary exposes only opaque review metadata and never diff content",()=>{
  const secretDiff="--- a/src/private.js\n+++ b/src/private.js\n+const secret='do-not-export';";
  const packet=makeReviewPacket({candidateRef:"cand_1",applyReceiptRef:"apply_1",repositoryRevision:"git_after",changedPaths:["src/private.js"],diff:secretDiff,prePostHashes:{"src/private.js":{before:"a",after:"b"}},executedTests:[{name:"unit",status:"PASS"}],testResults:[{name:"unit",status:"PASS"}],invariants:[{name:"scope",status:"PASS"}],evidenceRefs:["EVI_TEST"]});
  const summary=publicReviewPacketSummary(packet,{localVerdict:"pass"});
  assert.equal(summary.schema,"debugai.review-packet-public-summary/v1");
  assert.equal(summary.packet_digest,packet.packet_digest);
  assert.equal(summary.changed_path_count,1);
  assert.equal(summary.executed_test_count,1);
  assert.equal(summary.test_result_count,1);
  assert.equal(summary.invariants_pass,true);
  assert.equal(summary.local_verdict,"PASS");
  const serialized=JSON.stringify(summary);
  assert.equal(serialized.includes("private.js"),false);
  assert.equal(serialized.includes("do-not-export"),false);
  assert.equal(serialized.includes(secretDiff),false);
});


test("P1-A packet denies nested paths under protected directories without overblocking siblings",()=>{
  const input={runId:"r_scoped",diagnosisRef:"diag",repositoryRevision:"git_before",prohibitedPaths:["secrets","src/private"],paths:["secrets/token.json"]};
  assert.throws(()=>makePatchPacket(input),/PATCH_PACKET_PROHIBITED_PATH:secrets\/token.json/);
  assert.throws(()=>makePatchPacket({...input,paths:["src/private/nested/config.json"]}),/PATCH_PACKET_PROHIBITED_PATH:src\/private\/nested\/config.json/);
  assert.throws(()=>makePatchPacket({...input,paths:["src/../secrets/token.json"]}),/PATCH_PACKET_PROHIBITED_PATH:secrets\/token.json/);
  const allowed=makePatchPacket({...input,paths:["src/private-utils/index.js"]});
  assert.deepEqual(allowed.payload.paths,["src/private-utils/index.js"]);
});


test("P1-A candidate operations cannot bypass packet-level directory exclusions",()=>{
  const packet=makePatchPacket({runId:"r_denied",diagnosisRef:"diag",repositoryRevision:"git_before",paths:["src/a.js"],prohibitedPaths:["secrets","src/private"]});
  assert.throws(()=>assertPatchRequirements(packet,{operations:[{type:"write",path:"secrets/nested/token.txt",content:"x"}]}),/REQUIREMENT_FORBIDDEN_PATH:secrets\/nested\/token.txt/);
  assert.throws(()=>assertPatchRequirements(packet,{operations:[{type:"replace",path:"src/private/../private/key.js",old:"x",new:"y"}]}),/REQUIREMENT_FORBIDDEN_PATH:src\/private\/key.js/);
  assert.doesNotThrow(()=>assertPatchRequirements(packet,{operations:[{type:"write",path:"src/private-tools/a.js",content:"x"}]}));
});

 test("candidate prompt supplies the full immutable packet once without duplicate task and context",()=>{
 const {patchCandidatePrompt,assertPatchPacket}=require("../control/runtime-packets.js");
 const task="repair exact boundary "+"x".repeat(1000),context="observed failure "+"y".repeat(1000);
 const packet=makePatchPacket({...patchInput(),requirementInput:{verbatim_request:"repair",verbatim_task:task,verbatim_context:context,specification:null}});
 const diagnosis={statement:"bound source defect"};
 const before=JSON.stringify(packet),view=patchCandidatePrompt(packet,diagnosis);
 assert.strictEqual(view.patch_packet,packet);
 assert.deepEqual(view.diagnosis,diagnosis);
 assert.equal(view.patch_packet.payload.requirement_contract.input.verbatim_task,task);
 assert.equal(view.patch_packet.payload.requirement_contract.input.verbatim_context,context);
 assert.equal(JSON.stringify(packet),before);
 assert.equal(assertPatchPacket(packet),true);
 assert.ok(Buffer.byteLength(JSON.stringify(view))<Buffer.byteLength(JSON.stringify({patch_packet:packet,diagnosis,context,task})));
 assert.throws(()=>patchCandidatePrompt({...packet,packet_digest:"0".repeat(64)},diagnosis),/PATCH_PACKET_DIGEST_MISMATCH/);
});

test("development candidate prompt reuses the lossless graph projection",()=>{
 const {patchCandidatePrompt}=require("../control/runtime-packets.js");
 const task="Create the requested candidate "+"x".repeat(800);
 const raw=JSON.stringify({paths:["scripts/new.cjs"],task});
 const context={graph_task:{task_id:"candidate",deliverable:task,verification:"check"}};
 const base=patchInput();delete base.diagnosisRef;
 const packet=makePatchPacket({...base,developmentRef:"development_projection",requirementInput:{verbatim_request:raw,verbatim_task:task,verbatim_context:context,specification:null}});
 const view=patchCandidatePrompt(packet,{});
 assert.notStrictEqual(view.patch_packet,packet);
 assert.equal(view.patch_packet.packet_digest,packet.packet_digest);
 assert.deepEqual(view.patch_packet.payload.requirement_contract.input.verbatim_request.fields.task,{same_text_as:"verbatim_task"});
 assert.deepEqual(view.patch_packet.payload.requirement_contract.input.verbatim_context.graph_task.deliverable,{same_text_as:"verbatim_task"});
});

test("graph patch prompt removes only exactly reconstructable repeated caller text",()=>{
 const {graphPatchPromptView,assertPatchPacket}=require("../control/runtime-packets.js");
 const task="Preserve the exact caller and behavior. Prior failed candidate and evidence: "+"failure details ".repeat(300);
 const raw=JSON.stringify({paths:["src/index.cjs"],task});
 const context={graph_task:{task_id:"candidate",deliverable:task,verification:"independent test"},dependency_results:[{result:"observed"}]};
 const opts=patchInput();delete opts.diagnosisRef;
 const packet=makePatchPacket({...opts,developmentRef:"development_existing",requirementInput:{verbatim_request:raw,verbatim_task:task,verbatim_context:context,specification:null}});
 const before=JSON.stringify(packet),view=graphPatchPromptView(packet),input=view.payload.requirement_contract.input;
 assert.ok(view.prompt_projection);assert.equal(view.packet_digest,packet.packet_digest);assert.equal(input.verbatim_task,task);
 assert.deepEqual(input.verbatim_request.fields.task,{same_text_as:"verbatim_task"});
 assert.deepEqual(input.verbatim_context.graph_task.deliverable,{same_text_as:"verbatim_task"});
 const restored=structuredClone(view);delete restored.prompt_projection;
 const actual=restored.payload.requirement_contract.input;
 actual.verbatim_request=JSON.stringify({...actual.verbatim_request.fields,task:actual.verbatim_task});
 actual.verbatim_context.graph_task.deliverable=actual.verbatim_task;
 assert.deepEqual(restored,packet);assertPatchPacket(restored);assert.equal(JSON.stringify(packet),before);
 assert.ok(Buffer.byteLength(JSON.stringify(view))<Buffer.byteLength(before)*0.6);
 const different=makePatchPacket({...opts,developmentRef:"development_other",requirementInput:{verbatim_request:raw+" ",verbatim_task:task,verbatim_context:{graph_task:{deliverable:task+" different"}},specification:null}});
 assert.strictEqual(graphPatchPromptView(different),different);
});


test("graph development prompt supplies mechanical create/replace target boundaries",()=>{
  const {graphPatchPromptView}=require("../control/runtime-packets.js");
  const task="Create the missing source and preserve the existing caller";
  const base=patchInput();delete base.diagnosisRef;delete base.reproductionSummary;
  const packet=makePatchPacket({...base,developmentRef:"development_new_file_boundary",paths:["src/new.cjs","src/existing.cjs"],sourceExcerpts:[{path:"src/new.cjs",exists:false,excerpt:""},{path:"src/existing.cjs",excerpt:"module.exports=1"}],requirementInput:{verbatim_request:JSON.stringify({task}),verbatim_task:task,verbatim_context:{graph_task:{deliverable:task}},specification:null}});
  const view=graphPatchPromptView(packet),target=view.prompt_projection.target_contract;
  assert.deepEqual(target.selected_paths,["src/new.cjs","src/existing.cjs"]);
  assert.deepEqual(target.create_paths,["src/new.cjs"]);
  assert.deepEqual(target.replace_paths,["src/existing.cjs"]);
  assert.deepEqual(target.unknown_paths,[]);
  assert.equal(target.operation_rule.delete,"forbidden unless explicitly authorized");
  const restored=structuredClone(view);delete restored.prompt_projection;
  const actual=restored.payload.requirement_contract.input;actual.verbatim_request=JSON.stringify({...actual.verbatim_request.fields,task:actual.verbatim_task});actual.verbatim_context.graph_task.deliverable=actual.verbatim_task;
  assert.deepEqual(restored,packet);
});

test("graph repair prompt omits duplicate catalogs while retaining packet binding",()=>{const task="Create the requested file and its test";const base=patchInput();delete base.diagnosisRef;const packet=makePatchPacket({...base,developmentRef:"development_repair_projection",sourceExcerpts:[{path:"src/a.js",content:"x".repeat(5000)}],testInventory:[{name:"unit",command:"node --test",details:"y".repeat(2000)}],requirementInput:{verbatim_request:JSON.stringify({task}),verbatim_task:task,verbatim_context:{graph_task:{deliverable:task}},specification:null}});const view=graphPatchRepairPromptView(packet);assert.equal(view.packet_digest,packet.packet_digest);assert.equal(view.payload.source_excerpts,undefined);assert.equal(view.payload.precondition_hashes,undefined);assert.equal(view.payload.test_inventory,undefined);assert.equal(view.payload.invariants,undefined);assert.equal(view.payload.evidence_refs,undefined);assert.deepEqual(view.payload.paths,packet.payload.paths);assert.equal(view.payload.requirement_contract.input.verbatim_request,packet.payload.requirement_contract.input.verbatim_request);assert.equal(view.payload.requirement_contract.input.verbatim_task,packet.payload.requirement_contract.input.verbatim_task);assert.deepEqual(view.payload.requirement_contract.input.verbatim_context,packet.payload.requirement_contract.input.verbatim_context);assert.deepEqual(view.payload.requirement_contract.fields,packet.payload.requirement_contract.fields);assert.equal(view.payload.requirement_contract.schema,packet.payload.requirement_contract.schema);assert.ok(Buffer.byteLength(JSON.stringify(view))<Buffer.byteLength(JSON.stringify(packet)));});
