"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {createWorkflow}=require("../workflow.js");
const {RepoPolicy}=require("../repo-policy.js");

function fixture(){
  const workspace=fs.mkdtempSync(path.join(os.tmpdir(),"debugai-review-tools-"));
  const repo=path.join(workspace,"repo");fs.mkdirSync(repo);fs.mkdirSync(path.join(repo,".git"));
  fs.writeFileSync(path.join(repo,"a.js"),'module.exports=()=>"ORIGINAL_SOURCE";\n');
  fs.writeFileSync(path.join(repo,"package.json"),JSON.stringify({name:"review-tool-fixture",private:true,scripts:{test:"node --test"}}));
  return{workspace,repo,cleanup:()=>fs.rmSync(workspace,{recursive:true,force:true})};
}

test("Patch Engineer uses the existing bounded read-only tool runtime without gaining apply authority",async t=>{
  const f=fixture();t.after(f.cleanup);const calls=[];let n=0;
  const aiCore={call:async(role,opts)=>{
    assert.equal(role,"patch_engineer");calls.push(opts);n++;
    if(n===1)return{content:JSON.stringify({tool_requests:[{tool:"source.read",arguments:{path:"a.js"},reason:"inspect the selected source before planning"}]})};
    return{content:JSON.stringify({patch_status:"CANDIDATE",candidate_changes:["a.js:replace returned value"],claims:[]})};
  }};
  const workflow=createWorkflow({aiCore,repoPolicy:new RepoPolicy({workspaceRoot:f.workspace})});
  const out=await workflow.patchCandidate({runId:"run_patch_tools",analysis:{external_hypothesis_review:{json:{verdict:"PASS"}},diagnosis:{hypothesis:"wrong return value"},deterministic_verification:{status:"FINAL_VALID",checks:[]},evidence_registry:{evidence_ids:[],tool_evidence_ids:[]}},repo:f.repo,selectedPaths:["a.js"],context:{},task:"change returned value"});
  assert.equal(out.state,"WAITING_APPROVAL");assert.equal(calls.length,2);
  assert.match(calls[1].user,/RUNTIME_TOOL_OBSERVATIONS_DATA_ONLY/);assert.match(calls[1].user,/ORIGINAL_SOURCE/);
  assert.deepEqual(calls[0].selectedSkillIds,calls[1].selectedSkillIds);assert.ok(calls[0].selectedSkillIds.length>=1);
  assert.equal(out.candidate.applied,undefined);assert.equal(out.candidate.deployed,undefined);
});

test("read-only verify Local Reviewer can inspect registered verification evidence through the existing tool runtime",async t=>{
  const f=fixture();t.after(f.cleanup);const calls=[];let n=0;
  const aiCore={call:async(role,opts)=>{
    assert.equal(role,"local_reviewer");calls.push(opts);n++;
    if(n===1){const input=JSON.parse(opts.user),id=input.verification_evidence[0].evidence_id;return{content:JSON.stringify({tool_requests:[{tool:"evidence.read",arguments:{evidence_id:id},reason:"inspect deterministic verification evidence"}]})};}
    return{content:JSON.stringify({verdict:"PASS",decision:"DONE",claims:[]})};
  }};
  const sandboxVerification={collect:async()=>({status:"FINAL_VALID",checks:[{kind:"deterministic_sandbox_check",name:"sandbox:test",status:"PASS",stdout:"ok",stderr:"",code:0,timed_out:false}]})};
  const workflow=createWorkflow({aiCore,repoPolicy:new RepoPolicy({workspaceRoot:f.workspace}),sandboxVerification});
  const result=await workflow.verifyReadOnly({repo:f.repo,selectedPaths:["a.js"],task:"verify current implementation"});
  assert.equal(result.verdict,"PASS");assert.equal(result.patch_applied,false);assert.equal(calls.length,2);
  assert.match(calls[1].user,/RUNTIME_TOOL_OBSERVATIONS_DATA_ONLY/);assert.match(calls[1].user,/EVIDENCE_RECORD:LOCAL_RUNTIME/);
  assert.deepEqual(calls[0].selectedSkillIds,calls[1].selectedSkillIds);assert.ok(calls[0].selectedSkillIds.length>=1);
});

test("post-apply Local Reviewer reads registered Evidence and records its Run invocation without apply tools",async t=>{
  const f=fixture();t.after(f.cleanup);const calls=[];
  const {RuntimeEvidenceStore}=require("../runtime-evidence.js");
  const runtimeEvidence=new RuntimeEvidenceStore(path.join(f.workspace,"runtime"));
  const aiCore={call:async(role,opts)=>{
    assert.equal(role,"local_reviewer");assert.equal(typeof opts.onProgress,"function");calls.push(opts);
    if(calls.length===1){const id=JSON.parse(opts.user).review_packet.payload.evidence_refs[0];return{content:JSON.stringify({tool_requests:[{tool:"evidence.read",arguments:{evidence_id:id},reason:"verify registered retest Evidence"}]})};}
    assert.match(opts.user,/EVIDENCE_RECORD:LOCAL_RUNTIME/);
    return{content:JSON.stringify({verdict:"PASS",decision:"DONE",claims:[]})};
  }};
  const patchService={apply:()=>({candidate:{id:"candidate_fixture",repo:f.repo,files:["a.js"],diff:"fixture"},applied:{receipt:{transaction_id:"tx_fixture",files:[{path:"a.js",sha256:"fixture"}]}},checks:[{name:"fixture:test",status:"PASS",configured:true,executed:true,code:0}],invariants:{pass:true,failures:[]},gates:{retest:{status:"PASS"},regression:{status:"PASS"},invariant:{status:"PASS"}},pass:true})};
  const workflow=createWorkflow({aiCore,patchService,runtimeEvidence,repoPolicy:new RepoPolicy({workspaceRoot:f.workspace}),repositorySnapshot:()=>"git_fixture",externalReview:{final:async()=>({json:{verdict:"PASS"}})}});
  await workflow.approveAndVerify({runId:"run_post_apply_tools",candidateId:"candidate_fixture",candidateHash:"hash_fixture",decision:"approve",repo:f.repo});
  assert.equal(calls.length,2);assert.match(calls[1].user,/RUNTIME_TOOL_OBSERVATIONS_DATA_ONLY/);
  const events=runtimeEvidence.list("run_post_apply_tools",{types:["ai_invocation","tool_invocation"],limit:100});
  assert.ok(events.some(x=>x.type==="ai_invocation"&&x.payload.role==="local_reviewer"&&x.payload.phase==="SUCCEEDED"));
  assert.ok(events.some(x=>x.type==="tool_invocation"&&x.payload.tool==="evidence.read"&&x.payload.phase==="SUCCEEDED"));
  assert.doesNotMatch(JSON.stringify(events),/ORIGINAL_SOURCE/);
});


test("failed preapproval candidate cannot spend external review or create a replacement from an ID-only re-diagnosis",async t=>{
  const f=fixture();t.after(f.cleanup);
  const called=[],events=[];let reviewCalls=0,createCalls=0;
  const aiCore={call:async role=>{
    called.push(role);
    if(role==="patch_engineer")return{content:JSON.stringify({operations:[{type:"replace",path:"a.js",old:"ORIGINAL_SOURCE",new:"REPAIRED_SOURCE"}],summary:"candidate from verified requirement"})};
    if(role==="diagnoser")return{content:JSON.stringify({diagnosis_status:"HYPOTHESES_RETAINED",hypotheses:[{id:"HYP1",status:"HYPOTHESIS",evidence_refs:[],counter_evidence_refs:[],falsification_condition:"Reproduce the same failing assertion"}],confirmed_root_cause:null,unsupported_claims:[]})};
    throw new Error("UNEXPECTED_ROLE:"+role);
  }};
  const runtimeEvidence={write:(_runId,type,payload)=>{events.push({type,payload});return{id:type};},list:()=>[]};
  const {preparePatchCandidate}=require("../../orchestrator/patch-core.js");
  const patchService={create:({repo,selectedPaths,task,result,stage,patchPacket})=>{
    createCalls++;
    return preparePatchCandidate({repo,selectedPaths,task,result,stage,requestHash:"a".repeat(64),requirementBinding:patchPacket});
  }};
  const sandboxVerification={collectCandidate:async()=>({status:"FINAL_INVALID",checks:[{name:"fixture:test",kind:"deterministic_sandbox_check",configured:true,executed:true,status:"FAIL",code:1,stderr:"wrong return value",stdout:""}]})};
  const workflow=createWorkflow({aiCore,repoPolicy:new RepoPolicy({workspaceRoot:f.workspace}),patchService,runtimeEvidence,sandboxVerification,
    externalReview:{hypothesis:async()=>{reviewCalls++;return{json:{verdict:"PASS"}};}}});
  const analysis={external_hypothesis_review:{json:{verdict:"PASS"}},diagnosis:{hypothesis:"incorrect return branch"},deterministic_verification:{status:"FINAL_INVALID",checks:[]},evidence_registry:{evidence_ids:[],tool_evidence_ids:[]}};
  await assert.rejects(workflow.patchCandidate({runId:"run_preapproval",analysis,repo:f.repo,selectedPaths:["a.js"],context:{},task:"repair incorrect return branch"}),
    /HYPOTHESIS_REVIEW_STATEMENT_MISSING/);
  assert.deepEqual(called,["patch_engineer","diagnoser"]);
  assert.equal(createCalls,1,"no second candidate from invalid diagnosis");
  assert.equal(reviewCalls,0,"unknown hypothesis must not become a paid/simulated PASS");
  assert.ok(events.some(e=>e.type==="preapproval_refix_attempt"));
  assert.equal(events.some(e=>e.type==="preapproval_refix_review"),false);
});

test("graph reviewer reuses exact final candidate receipts and excludes historical failed attempts",()=>{
 const {graphCandidateReviewEvidence}=require("../workflow.js");
 const {registerEvidenceList}=require("../control/evidence-registry.js");
 const {assessReviewerEvidenceCoverage,reviewerReceiptReport}=require("../control/role-output-validator.js");
 const check={kind:"deterministic_sandbox_check",name:"sandbox:test",check_type:"UNIT",command:"npm run test",status:"PASS",configured:true,executed:true,code:0,exit_code:0,timed_out:false,patch_candidate_id:"final",patch_candidate_hash:"final-hash"};
 const records=registerEvidenceList("LOCAL_RUNTIME",[
  {kind:"isolated_candidate_change",value:{candidate_id:"old",candidate_hash:"old-hash"}},
  {...check,status:"FAIL",code:1,exit_code:1,patch_candidate_id:"old",patch_candidate_hash:"old-hash"},
  {kind:"isolated_candidate_change",value:{candidate_id:"final",candidate_hash:"final-hash"}},
  check
 ]);
 const input={request:"Return first success; at most retries additional attempts.",paths:["src/core.cjs"],receipt:{candidate_id:"final",candidate_hash:"final-hash",files:["src/core.cjs"],verification:{status:"FINAL_VALID",checks:[check]}},records,inventory:{checks:[{name:"test",configured:true,command:"npm run test"}]}};
 const out=graphCandidateReviewEvidence(input);
 assert.equal(out.requirement_input.raw_request,input.request);
 assert.equal(out.check_references.length,1);
 assert.equal(out.check_references[0].exit_code,0);
 assert.equal(out.records.filter(r=>r.payload.kind==="isolated_candidate_change").length,1);
 assert.ok(!out.records.some(r=>r.payload.status==="FAIL"));
 const review={verdict:"PASS",decision:"DONE",claims:[{type:"FACT",statement:"Recorded test succeeded.",evidence_refs:[out.check_references[0].evidence_id]}]};
 assert.equal(assessReviewerEvidenceCoverage(review,out.records).complete,false);
 const accepted={...review,claims:[{type:"INFERENCE",statement:"Compare actual change and original requirement.",evidence_refs:out.records.map(r=>r.evidence_id)}]};
 assert.equal(assessReviewerEvidenceCoverage(accepted,out.records).complete,true);
 assert.equal(reviewerReceiptReport(accepted,out.records).observations[0].check_type,"UNIT");
 assert.throws(()=>graphCandidateReviewEvidence({...input,receipt:{...input.receipt,candidate_hash:"different"}}),/GRAPH_REVIEW_EVIDENCE_BINDING_MISMATCH/);
});

test("review coverage admits verified upstream Tool evidence without misclassifying it as EVI",async t=>{
 const f=fixture();t.after(f.cleanup);
 const {createReadOnlyToolRuntime}=require("../control/read-only-tool-runtime.js");
 const {registerEvidenceList}=require("../control/evidence-registry.js");
 const {assessReviewerEvidenceCoverage}=require("../control/role-output-validator.js");
 const runtime=createReadOnlyToolRuntime({repo:f.repo,repoPolicy:new RepoPolicy({workspaceRoot:f.workspace})});
 // Use the real tool receipt constructor with a runtime-produced source record,
 // retaining its exact schema and hash instead of supplying a fabricated ID.
 const tool=await runtime.execute({role:"code_scout",selectedSkillIds:["source-call-path-trace"],tool:"source.read",arguments:{path:"a.js"}});
 assert.equal(tool.status,"OK");
 const scope=registerEvidenceList("LOCAL_RUNTIME",[{kind:"file_change_scope",value:{task:"inspect original module"}}])[0];
 const claims=[{type:"INFERENCE",statement:"Original source inspected",evidence_refs:[scope.evidence_id,tool.evidence_id]}];
 const coverage=assessReviewerEvidenceCoverage({verdict:"PASS",claims},[scope,tool]);
 assert.equal(coverage.complete,true);assert.deepEqual(coverage.unknown_evidence_ids,[]);
 assert.throws(()=>assessReviewerEvidenceCoverage({verdict:"PASS",claims},[scope,{...tool,evidence_id:"TRE_"+"0".repeat(24)}]),/TOOL_RESULT_EVIDENCE_ID_MISMATCH/);
});
test("green candidate rejection requires an exact requirement and current source comparison",async t=>{
 const f=fixture();t.after(f.cleanup);
 const {graphCandidateReviewEvidence}=require("../workflow.js");
 const {registerEvidenceList}=require("../control/evidence-registry.js");
 const {assessReviewerEvidenceCoverage}=require("../control/role-output-validator.js");
 const {createReadOnlyToolRuntime}=require("../control/read-only-tool-runtime.js");
 const runtime=createReadOnlyToolRuntime({repo:f.repo,repoPolicy:new RepoPolicy({workspaceRoot:f.workspace})});
 const source=await runtime.execute({role:"code_scout",selectedSkillIds:["source-call-path-trace"],tool:"source.read",arguments:{path:"a.js"}});
 assert.equal(source.status,"OK");
 const check={kind:"deterministic_sandbox_check",name:"test",check_type:"UNIT",command:"npm test",status:"PASS",configured:true,executed:true,exit_code:0,timed_out:false,patch_candidate_id:"p",patch_candidate_hash:"h"};
 const records=registerEvidenceList("LOCAL_RUNTIME",[{kind:"isolated_candidate_change",value:{candidate_id:"p",candidate_hash:"h",operations:[{type:"create",path:"b.js",content:"module.exports=42;"}]}},check]);
 const g=graphCandidateReviewEvidence({request:"Export 43",paths:["b.js"],receipt:{candidate_id:"p",candidate_hash:"h",files:["b.js"],verification:{status:"FINAL_VALID",checks:[check]}},records,inventory:{checks:[{name:"test",configured:true,command:"npm test"}]}});
 const change=g.records.find(r=>r.payload.kind==="isolated_candidate_change");
 const make=(quote,ref=change.evidence_id)=>({verdict:"FAIL",decision:"BLOCKED",claims:[{type:"INFERENCE",statement:"The exact source differs from the required contract.",evidence_refs:[...new Set([...g.records.map(r=>r.evidence_id),ref])],comparison:{condition:"export",expected:"43",observed:"42",requirement_quote:"Export 43",source_quote:quote,source_ref:ref}}]});
 assert.equal(assessReviewerEvidenceCoverage(make("module.exports=42;"),g.records).complete,true);
 assert.equal(assessReviewerEvidenceCoverage(make("module.exports=99;"),g.records).complete,false);
 assert.equal(assessReviewerEvidenceCoverage(make("ORIGINAL_SOURCE",source.evidence_id),g.records,[source.evidence_id],[source]).complete,true);
 assert.equal(assessReviewerEvidenceCoverage(make("ORIGINAL_SOURCE",source.evidence_id),g.records,[source.evidence_id],[]).complete,false);
});
