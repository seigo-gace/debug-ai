"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {developmentExistingFileCorrection,graphDevelopmentInsufficientEvidenceCorrection,admittedSandboxFailureEvidenceIds,reviewableVerificationCheck,createWorkflow}=require("../workflow.js");
const {makePatchPacket,assertPatchPacket}=require("../control/runtime-packets.js");
const {registerEvidenceList}=require("../control/evidence-registry.js");
const {RepoPolicy}=require("../repo-policy.js");
const {PatchService}=require("../patch-service.js");
const {RunAuthority}=require("../run-authority.js");
const {DurableWriterLock}=require("../../orchestrator/durable-writer-lock.js");
const {DurableFileIO}=require("../../orchestrator/durable-file-io.js");
const {RuntimeEvidenceStore}=require("../runtime-evidence.js");
const {randomUUID}=require("node:crypto");

function initializeRepo(repo){
  fs.mkdirSync(repo,{recursive:true});fs.mkdirSync(path.join(repo,".git"));
  fs.writeFileSync(path.join(repo,"a.js"),"module.exports=42;\n");
  try{require("node:child_process").execFileSync("git",["-C",repo,"init"],{stdio:"ignore"});}catch{}
}

test("developmentExistingFileCorrection distinguishes existing targets from absent new files",()=>{
  const excerpts=[{path:"src/a.cjs",sha256:"a",excerpt:"x"},{path:"src/new.cjs",exists:false,excerpt:""}];
  assert.equal(developmentExistingFileCorrection({sourceExcerpts:excerpts,paths:["src/a.cjs"],configuredChecks:[{name:"test"}]}),true);
  assert.equal(developmentExistingFileCorrection({sourceExcerpts:excerpts,paths:["src/new.cjs"],configuredChecks:[{name:"test"}]}),false);
  assert.equal(developmentExistingFileCorrection({sourceExcerpts:excerpts,paths:["src/a.cjs"],configuredChecks:[]}),false);
});

test("graphDevelopmentInsufficientEvidenceCorrection branches on existing files and baseline evidence ids",()=>{
  const packet=makePatchPacket({runId:"run",developmentRef:"dev",repositoryRevision:"rev",paths:["src/existing.cjs"],sourceExcerpts:[{path:"src/existing.cjs",sha256:"abc",excerpt:"old"}],requirementInput:{verbatim_request:"fix",verbatim_task:"fix whitespace"}});
  const missing=makePatchPacket({runId:"run",developmentRef:"dev",repositoryRevision:"rev",paths:["src/new.cjs"],sourceExcerpts:[{path:"src/new.cjs",exists:false,excerpt:""}],requirementInput:{verbatim_request:"create",verbatim_task:"create module"}});
  const existing=graphDevelopmentInsufficientEvidenceCorrection("PATCH_CANDIDATE_INSUFFICIENT_EVIDENCE",packet,["src/existing.cjs"],["EVI_aaaaaaaaaaaaaaaaaaaaaaaa"]);
  assert.match(existing,/already exist/);assert.match(existing,/EVI_aaaaaaaaaaaaaaaaaaaaaaaa/);assert.match(existing,/edit the existing file/);
  const newFile=graphDevelopmentInsufficientEvidenceCorrection("PATCH_CANDIDATE_INSUFFICIENT_EVIDENCE",missing,["src/new.cjs"],[]);
  assert.match(newFile,/new-file task/);assert.match(newFile,/intentionally absent/);
  assert.equal(graphDevelopmentInsufficientEvidenceCorrection("PATCH_REPLACE_MATCH_COUNT",packet,["src/existing.cjs"],["EVI_x"]),null);
});

test("existing-file development graph forwards baseline failing checks into patch_packet and Patch Engineer caller evidence",async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"dev-baseline-graph-")),repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");
  initializeRepo(repo);
  fs.mkdirSync(path.join(repo,"src"));
  fs.writeFileSync(path.join(repo,"src","normalize.cjs"),'module.exports=(value)=>String(value).replace(/\\s+/g,"");\n');
  fs.writeFileSync(path.join(repo,"package.json"),JSON.stringify({name:"fixture",scripts:{test:"node --test test/boundary.cjs"}}));
  fs.mkdirSync(path.join(repo,"test"));
  fs.writeFileSync(path.join(repo,"test","boundary.cjs"),'const assert=require("node:assert/strict"); const n=require("../src/normalize.cjs"); assert.equal(n("Alpha  Beta\\tGamma"),"Alpha  Beta\\tGamma");\n');
  fs.mkdirSync(runtimeRoot,{mode:0o700});
  const lock=DurableWriterLock.acquire({root:path.join(runtimeRoot,"durable")});
  t.after(()=>{lock.close();fs.rmSync(root,{recursive:true,force:true});});
  const policy=new RepoPolicy({workspaceRoot:root}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:new DurableFileIO({writerLock:lock})}),patchService=new PatchService({runtimeRoot,repoPolicy:policy});
  let collectCalls=0;const failingCheck={kind:"deterministic_sandbox_check",check_type:"UNIT",name:"sandbox:test",status:"FAIL",executed:true,configured:true,timed_out:false,exit_code:1,stdout:"",stderr:"AssertionError",sandbox:{backend:"sidecar+landlock+seccomp",job_id:"baseline"}};
  const sandboxVerification={collect:async()=>{collectCalls++;return{status:"FINAL_INVALID",checks:[failingCheck]};},collectCandidate:async candidate=>({status:"FINAL_VALID",checks:[{...failingCheck,status:"PASS",patch_candidate_id:candidate.id,patch_candidate_hash:candidate.candidate_hash}]})};
  const patchPayloads=[],systems=[];
  const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",planning_model:"deepseek4b",local_role_route_binding:"a".repeat(64),commandModelStatus:()=>({configured_models:["deepseek4b","mimo9b"]}),callRoleModel:async(role,_model,opts)=>{
   if(role==="code_scout")return{content:JSON.stringify({relevant_files:["src/normalize.cjs"],call_path:[],contract_mismatch:null,excluded_files:[],unknowns:[]})};
   if(role==="patch_engineer"){patchPayloads.push(JSON.parse(opts.user));systems.push(opts.system);return{content:JSON.stringify({operations:[{type:"replace",path:"src/normalize.cjs",old:'replace(/\\s+/g,"")',new:'replace(/[ \\t]+/g," ")'}]})};}
   return{content:JSON.stringify({verdict:"PASS",decision:"DONE",claims:[{type:"FACT",statement:"observed",evidence_refs:[]}]})};
  }};
  const w=createWorkflow({aiCore,authority,repoPolicy:policy,patchService,sandboxVerification,runtimeEvidence:new RuntimeEvidenceStore(runtimeRoot)});
  const graph=[{task_id:"read",kind:"research",role:"code_scout",paths:["src/normalize.cjs"],depends_on:[],deliverable:"Read source",verification:"source",acceptance_ids:["A"]},{task_id:"build",kind:"candidate",role:"patch_engineer",paths:["src/normalize.cjs"],depends_on:["read"],deliverable:"Fix normalize whitespace handling",verification:"configured test passes",acceptance_ids:["A"]},{task_id:"verify",kind:"verification",role:"tool",paths:[],depends_on:["build"],deliverable:"Run checks",verification:"pass",acceptance_ids:["A"]},{task_id:"review",kind:"review",role:"local_reviewer",paths:[],depends_on:["verify"],deliverable:"Review",verification:"review",acceptance_ids:["A"]}];
  const plan={disposition:"PLAN",expected_decision:"Fix existing module",action_plan:["Read","Build","Test","Review"],model_selection:{roles:["code_scout","patch_engineer","local_reviewer"],policy:"candidate only",work_graph:graph},tool_selection:"sandbox",correction:"edit existing",verification:"actual test",completion_criteria:"whitespace preserved",evidence_refs:[],unknowns:[]};
  const accepted=await w.startAnalysis({repo,rawRequest:"Fix src/normalize.cjs so configured tests pass without broad refactors.",executionProfile:"PERSONAL_DEVELOPMENT"},{chatOrigin:{chat_id:randomUUID(),turn_id:randomUUID()},commandMode:"QWEN_ONLY",commandPlan:{case_id:"chat_dev_0123456789abcdef",planning_deadline_at:null,candidate:plan,graph_execution:"DEVELOPMENT_V1"}});
  for(let i=0;i<400;i++){const st=w.status(accepted.run_id);if(["DONE","BLOCKED"].includes(st.durable.job_status)&&!st.durable.active_in_process)break;await new Promise(r=>setTimeout(r,10));}
  assert.equal(collectCalls,1);
  const pe=patchPayloads[0],packet=pe.patch_packet;
  assert.equal(packet.payload.basis_kind,"DEVELOPMENT_PLAN");
  assert.equal(packet.payload.reproduction_summary.status,"FINAL_INVALID");
  assert.equal(packet.payload.reproduction_summary.checks.length,1);
  assert.equal(packet.payload.reproduction_summary.checks[0].status,"FAIL");
  const proof=registerEvidenceList("LOCAL_RUNTIME",[reviewableVerificationCheck(failingCheck)]);
  const failIds=admittedSandboxFailureEvidenceIds(proof);
  assert.ok(failIds.length);
  for(const id of failIds)assert.ok(packet.payload.evidence_refs.includes(id));
  const caller=pe.caller_evidence.filter(x=>x.payload?.kind==="deterministic_sandbox_check");
  assert.equal(caller.length,1);assert.equal(caller[0].payload.status,"FAIL");
});

test("new-file development graph keeps NOT_REQUESTED_NEW_DEVELOPMENT and skips baseline collect",async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"dev-baseline-skip-")),repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");
  initializeRepo(repo);fs.writeFileSync(path.join(repo,"package.json"),JSON.stringify({name:"fixture",scripts:{test:"node a.js"}}));
  fs.mkdirSync(runtimeRoot,{mode:0o700});
  const lock=DurableWriterLock.acquire({root:path.join(runtimeRoot,"durable")});t.after(()=>{lock.close();fs.rmSync(root,{recursive:true,force:true});});
  const policy=new RepoPolicy({workspaceRoot:root}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:new DurableFileIO({writerLock:lock})}),patchService=new PatchService({runtimeRoot,repoPolicy:policy});
  let collectCalls=0;
  const sandboxVerification={collect:async()=>{collectCalls++;return{status:"FINAL_INVALID",checks:[]};},collectCandidate:async candidate=>({status:"FINAL_VALID",checks:[{kind:"deterministic_sandbox_check",status:"PASS",executed:true,patch_candidate_id:candidate.id,patch_candidate_hash:candidate.candidate_hash}]})};
  const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",planning_model:"deepseek4b",local_role_route_binding:"a".repeat(64),commandModelStatus:()=>({configured_models:["deepseek4b","mimo9b"]}),callRoleModel:async(role)=>{if(role==="code_scout")return{content:JSON.stringify({relevant_files:["a.js"],call_path:[],contract_mismatch:null,excluded_files:[],unknowns:[]})};if(role==="patch_engineer")return{content:JSON.stringify({operations:[{type:"create",path:"b.js",content:"module.exports=43;\n"}]})};return{content:JSON.stringify({verdict:"PASS",decision:"DONE",claims:[]})};}};
  const w=createWorkflow({aiCore,authority,repoPolicy:policy,patchService,sandboxVerification,runtimeEvidence:new RuntimeEvidenceStore(runtimeRoot)});
  const graph=[{task_id:"read",kind:"research",role:"code_scout",paths:["a.js"],depends_on:[],deliverable:"Read",verification:"source",acceptance_ids:["A"]},{task_id:"build",kind:"candidate",role:"patch_engineer",paths:["b.js"],depends_on:["read"],deliverable:"Create module",verification:"export",acceptance_ids:["A"]},{task_id:"verify",kind:"verification",role:"tool",paths:[],depends_on:["build"],deliverable:"Verify",verification:"pass",acceptance_ids:["A"]},{task_id:"review",kind:"review",role:"local_reviewer",paths:[],depends_on:["verify"],deliverable:"Review",verification:"review",acceptance_ids:["A"]}];
  const plan={disposition:"PLAN",expected_decision:"Create module",action_plan:["Read","Build","Verify","Review"],model_selection:{roles:["code_scout","patch_engineer","local_reviewer"],policy:"candidate only",work_graph:graph},tool_selection:"sandbox",correction:"create",verification:"export 43",completion_criteria:"export 43",evidence_refs:[],unknowns:[]};
  const accepted=await w.startAnalysis({repo,rawRequest:"Create b.js exporting 43; verify candidate; do not apply.",executionProfile:"PERSONAL_DEVELOPMENT"},{chatOrigin:{chat_id:randomUUID(),turn_id:randomUUID()},commandMode:"QWEN_ONLY",commandPlan:{case_id:"chat_dev_1234567890abcdef",planning_deadline_at:null,candidate:plan,graph_execution:"DEVELOPMENT_V1"}});
  for(let i=0;i<400;i++){const st=w.status(accepted.run_id);if(["DONE","BLOCKED"].includes(st.durable.job_status)&&!st.durable.active_in_process)break;await new Promise(r=>setTimeout(r,10));}
  assert.equal(collectCalls,0);
  const evidenceStore=new RuntimeEvidenceStore(runtimeRoot),packets=evidenceStore.list(accepted.run_id,{types:["patch_packet"],limit:8});
  assert.equal(packets.length,1);
  assert.equal(packets[0].payload.payload.reproduction_summary.status,"NOT_REQUESTED_NEW_DEVELOPMENT");
  assertPatchPacket(packets[0].payload);
});
