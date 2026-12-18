"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const patch=require("../../orchestrator/patch-core.js");
const {createSandboxVerificationLane}=require("../control/sandbox-verification.js");
const {isolatedOperations}=require("../control/sandbox-patch-candidate.js");
function fixture(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"candidate-verify-")),repo=path.join(root,"repo");fs.mkdirSync(repo);fs.mkdirSync(path.join(repo,".git"));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 fs.writeFileSync(path.join(repo,"value.js"),"module.exports=1;\n");
 fs.writeFileSync(path.join(repo,"package.json"),JSON.stringify({scripts:{lint:"node --check value.js",test:"node --test value.test.cjs",build:"node --check value.js"}}));
 fs.writeFileSync(path.join(repo,"value.test.cjs"),"const assert=require('node:assert/strict');assert.equal(require('./value.js'),1);\n");
 const candidate=patch.preparePatchCandidate({repo,selectedPaths:["value.js"],task:"change value",requestHash:"1".repeat(64),stage:"debug",result:{operations:[{type:"replace",path:"value.js",old:"module.exports=1;",new:"module.exports=2;"}]}});
 return{repo,root,candidate};
}
test("candidate preflight rejects direct Node script launch and accepts process.execPath",t=>{
 const f=fixture(t);
 const target="scripts/lord-e01-target.cjs";
 const testPath="server/tests/lord-e01-cli.test.cjs";
 const direct=patch.preparePatchCandidate({repo:f.repo,selectedPaths:[target,testPath],task:"create Node CLI and test",requestHash:"2".repeat(64),stage:"debug",result:{operations:[
  {type:"create",path:target,content:"module.exports=1;"},
  {type:"create",path:testPath,content:"const {execFileSync}=require('node:child_process');const {join}=require('node:path');const script=join(__dirname,'../../scripts/lord-e01-target.cjs');execFileSync(script,[]);"}
 ]}});
 assert.throws(()=>isolatedOperations(direct),/PATCH_CANDIDATE_NODE_EXECUTION_BOUNDARY/);
 const allowed=patch.preparePatchCandidate({repo:f.repo,selectedPaths:[target,testPath],task:"create Node CLI and test",requestHash:"3".repeat(64),stage:"debug",result:{operations:[
  {type:"create",path:target,content:"module.exports=1;"},
  {type:"create",path:testPath,content:"const {execFileSync}=require('node:child_process');const {join}=require('node:path');const script=join(__dirname,'../../scripts/lord-e01-target.cjs');execFileSync(process.execPath,[script]);"}
 ]}});
 assert.doesNotThrow(()=>isolatedOperations(allowed));
});
test("PatchService applies only the bounded new-file Node launcher normalization",t=>{
 const {PatchService}=require("../patch-service.js");
 const f=fixture(t),target="scripts/lord-e01-target.cjs",testPath="server/tests/lord-e01-cli.test.cjs";
 const service=new PatchService({runtimeRoot:path.join(f.root,"runtime")});
 const candidate=service.create({repo:f.repo,selectedPaths:[target,testPath],task:"create Node CLI and test",result:{operations:[
  {type:"create",path:target,content:"module.exports=1;"},
  {type:"create",path:testPath,content:"const {execFileSync}=require('node:child_process');const {join}=require('node:path');const script=join(__dirname,'../../scripts/lord-e01-target.cjs');const args=[];execFileSync(script,args);"}
 ]}});
 const testOperation=candidate.operations.find(x=>x.path===testPath);
 assert.match(testOperation.content,/execFileSync\(process\.execPath, \[script, \.\.\.args\]\)/);
 assert.doesNotThrow(()=>isolatedOperations(candidate));
});
test("candidate verification stages actual edited code; baseline success cannot qualify candidate failure",async t=>{
 const f=fixture(t),requests=[];
 const lane=createSandboxVerificationLane({jobRoot:path.join(f.root,"jobs"),wait:async({jobId})=>{
  const dir=path.join(f.root,"jobs","jobs",jobId),request=JSON.parse(fs.readFileSync(path.join(dir,"request.json")));requests.push(request);
  assert.equal(fs.readFileSync(path.join(dir,"repo/value.js"),"utf8"),"module.exports=2;\n");
  return{schema:"debugai.sandbox-result/v1",job_id:jobId,action:request.action,pass:request.action!=="package.test",code:request.action==="package.test"?1:0,snapshot:request.source_snapshot,candidate_snapshot:request.candidate_snapshot,candidate_post_execution_snapshot:{status:"PASS",manifest_digest:request.candidate_snapshot?.manifest?.digest},candidate_construction:"MATERIALIZED_VERIFIED",snapshot_qualification:"MATERIALIZED_ENTRIES_MATCH",timed_out:false,isolation:{backend:"sidecar+landlock+seccomp"}};
 }});
 const result=await lane.collectCandidate(f.candidate);
 assert.equal(result.status,"FINAL_INVALID");assert.equal(result.checks.length,3);assert.equal(result.checks[2].status,"FAIL");
 assert.ok(result.checks.every(x=>x.patch_candidate_hash===f.candidate.candidate_hash));assert.equal(requests.length,3);
 assert.equal(fs.readFileSync(path.join(f.repo,"value.js"),"utf8"),"module.exports=1;\n");
});
test("stale and tampered candidate fail before checks; unqualified dependencies remain NOT_CONFIGURED",async t=>{
 const f=fixture(t);let calls=0;const lane=createSandboxVerificationLane({jobRoot:path.join(f.root,"jobs"),wait:async()=>{calls++;}});
 const forged=structuredClone(f.candidate);forged.summary="forged";await assert.rejects(()=>lane.collectCandidate(forged),/TAMPERED/);
 fs.writeFileSync(path.join(f.repo,"value.js"),"module.exports=3;\n");await assert.rejects(()=>lane.collectCandidate(f.candidate),/PRECONDITION/);assert.equal(calls,0);
 const other=fixture(t);fs.writeFileSync(path.join(other.repo,"package.json"),JSON.stringify({scripts:{test:"node --test"},devDependencies:{typescript:"7.0.2"}}));
 const blocked=await lane.collectCandidate(other.candidate);assert.equal(blocked.status,"NOT_CONFIGURED");assert.equal(blocked.reason,"CANDIDATE_DEPENDENCIES_NOT_QUALIFIED");assert.equal(calls,0);
});
test("holdout rejects unrelated Sidecar result instead of accepting its PASS",async t=>{
 const f=fixture(t),lane=createSandboxVerificationLane({jobRoot:path.join(f.root,"jobs"),wait:async({jobId})=>({schema:"debugai.sandbox-result/v1",job_id:jobId,action:"package.lint",pass:true,code:0})});
 await assert.rejects(()=>lane.collectCandidate(f.candidate),/CANDIDATE_RESULT_BINDING/);
});
test("real workflow owns candidate verification before approval and persists identity-bound Evidence",async t=>{
 const f=fixture(t),{createWorkflow}=require("../workflow.js"),{PatchService}=require("../patch-service.js"),records=[];let calls=0;
 const service=new PatchService({runtimeRoot:path.join(f.root,"runtime")});
 const workflow=createWorkflow({patchService:service,runtimeEvidence:{write(run,type,payload){records.push({type,payload});}},sandboxVerification:{async collectCandidate(candidate){calls++;return{status:"FINAL_INVALID",dependency_qualification:"NOT_REQUIRED",checks:[{kind:"deterministic_sandbox_check",name:"sandbox:test",status:"FAIL",executed:true,configured:true,patch_candidate_id:candidate.id,patch_candidate_hash:candidate.candidate_hash}]};}},aiCore:{async call(){return{content:JSON.stringify({operations:[{type:"replace",path:"value.js",old:"module.exports=1;",new:"module.exports=2;"}]})};}}});
 const out=await workflow.patchCandidate({runId:"run_candidate",analysis:{diagnosis:{public_statement:"value"},external_hypothesis_review:{json:{verdict:"PASS"}},evidence_registry:{evidence_ids:[]}},repo:f.repo,selectedPaths:["value.js"],task:"fix value"});
 assert.equal(calls,1);assert.equal(out.state,"WAITING_APPROVAL");assert.equal(out.candidate_verification.status,"FINAL_INVALID");assert.equal(out.candidate_verification.patch_applied,false);
 assert.equal(out.candidate_verification.patch_candidate_hash,out.candidate.candidate_hash);assert.equal(out.candidate_verification.evidence_ids.length,1);assert.ok(records.some(x=>x.type==="candidate_verification"));
 assert.equal(fs.readFileSync(path.join(f.repo,"value.js"),"utf8"),"module.exports=1;\n");
});
test("oracle weakening and dependency declarations are not qualified as successful candidate checks",async t=>{
 const f=fixture(t),changed=patch.preparePatchCandidate({repo:f.repo,selectedPaths:["value.test.cjs"],task:"weaken test",requestHash:"1".repeat(64),stage:"debug",result:{operations:[{type:"replace",path:"value.test.cjs",old:"1);",new:"2);"}]}});
 const lane=createSandboxVerificationLane({jobRoot:path.join(f.root,"jobs"),wait:async()=>{throw Error("MUST_NOT_EXECUTE");}});
 const out=await lane.collectCandidate(changed);assert.equal(out.status,"NOT_CONFIGURED");assert.equal(out.reason,"CANDIDATE_ORACLE_CHANGE_NOT_QUALIFIED");
});
test("verification configuration changes cannot qualify candidate command success",async t=>{
 for(const file of ["tsconfig.json","client/tsconfig.strict.json","eslint.config.cjs",".eslintrc.json","jest.config.js","vitest.config.ts"]){
  const f=fixture(t);fs.mkdirSync(path.dirname(path.join(f.repo,file)),{recursive:true});fs.writeFileSync(path.join(f.repo,file),"baseline\n");
  const candidate=patch.preparePatchCandidate({repo:f.repo,selectedPaths:[file],task:"disable checks",requestHash:"1".repeat(64),stage:"debug",result:{operations:[{type:"replace",path:file,old:"baseline",new:"weakened"}]}});
  let calls=0;const lane=createSandboxVerificationLane({jobRoot:path.join(f.root,"jobs"),wait:async()=>{calls++;throw Error("MUST_NOT_EXECUTE");}});
  const result=await lane.collectCandidate(candidate);
  assert.equal(result.status,"NOT_CONFIGURED",file);assert.equal(result.reason,"CANDIDATE_ORACLE_CHANGE_NOT_QUALIFIED",file);assert.equal(calls,0);assert.equal(fs.existsSync(path.join(f.root,"jobs")),false);
 }
});
test("holdout preserves source edits beside unchanged configs and ordinary configuration modules",async t=>{
 const f=fixture(t);fs.writeFileSync(path.join(f.repo,"tsconfig.json"),"{\"compilerOptions\":{\"strict\":true}}\n");
 fs.writeFileSync(path.join(f.repo,"configuration.js"),"module.exports=1;\n");
 const candidate=patch.preparePatchCandidate({repo:f.repo,selectedPaths:["configuration.js"],task:"ordinary source edit",requestHash:"1".repeat(64),stage:"debug",result:{operations:[{type:"replace",path:"configuration.js",old:"module.exports=1;",new:"module.exports=2;"}]}});
 const lane=createSandboxVerificationLane({jobRoot:path.join(f.root,"jobs"),wait:async({jobId})=>{
  const request=JSON.parse(fs.readFileSync(path.join(f.root,"jobs","jobs",jobId,"request.json")));
  return{schema:"debugai.sandbox-result/v1",job_id:jobId,action:request.action,pass:true,code:0,snapshot:request.source_snapshot,candidate_snapshot:request.candidate_snapshot,candidate_post_execution_snapshot:{status:"PASS",manifest_digest:request.candidate_snapshot?.manifest?.digest},candidate_construction:"MATERIALIZED_VERIFIED",snapshot_qualification:"MATERIALIZED_ENTRIES_MATCH",timed_out:false,isolation:{backend:"sidecar+landlock+seccomp"}};
 }});
 const result=await lane.collectCandidate(candidate);assert.equal(result.status,"FINAL_VALID");assert.equal(result.checks.length,4);assert.equal(result.semantic_verification,"UNKNOWN");
});
test("package-manager locks and dependency execution configs cannot bypass candidate oracle admission",async t=>{
 const protectedPaths=[
  "pnpm-lock.yaml","client/pnpm-lock.yaml","yarn.lock","client/yarn.lock",
  "bun.lock","bun.lockb","client/bun.lock","client/bun.lockb",
  ".npmrc","client/.npmrc",".yarnrc",".yarnrc.yml",
  ".pnp.cjs",".pnp.loader.mjs",".pnpmfile.cjs","pnpm-workspace.yaml",
  "bunfig.toml",".yarn/plugins/third-party.cjs"
 ];
 for(const file of protectedPaths){
  const f=fixture(t);fs.mkdirSync(path.dirname(path.join(f.repo,file)),{recursive:true});
  fs.writeFileSync(path.join(f.repo,file),"original\\n");
  const candidate=patch.preparePatchCandidate({repo:f.repo,selectedPaths:[file],task:"alter verification execution authority",requestHash:"1".repeat(64),stage:"debug",result:{operations:[{type:"replace",path:file,old:"original",new:"modified"}]}});
  let waits=0;const root=path.join(f.root,"jobs");
  const lane=createSandboxVerificationLane({jobRoot:root,wait:async()=>{waits++;throw Error("UNQUALIFIED_CHECK_DISPATCHED");}});
  const result=await lane.collectCandidate(candidate);
  assert.equal(result.status,"NOT_CONFIGURED",file);
  assert.equal(result.reason,"CANDIDATE_ORACLE_CHANGE_NOT_QUALIFIED",file);
  assert.equal(result.checks.length,0,file);assert.equal(waits,0,file);
  assert.equal(fs.existsSync(root),false,file);
  assert.equal(fs.readFileSync(path.join(f.repo,file),"utf8"),"original\\n",file);
 }
});
test("ordinary application edits beside unchanged package-manager locks are still verifiable",async t=>{
 const f=fixture(t);
 for(const file of ["pnpm-lock.yaml",".npmrc","bunfig.toml"])fs.writeFileSync(path.join(f.repo,file),"untouched\\n");
 const lane=createSandboxVerificationLane({jobRoot:path.join(f.root,"jobs"),wait:async({jobId})=>{
  const request=JSON.parse(fs.readFileSync(path.join(f.root,"jobs","jobs",jobId,"request.json")));
  return{schema:"debugai.sandbox-result/v1",job_id:jobId,action:request.action,pass:true,code:0,snapshot:request.source_snapshot,candidate_snapshot:request.candidate_snapshot,candidate_post_execution_snapshot:{status:"PASS",manifest_digest:request.candidate_snapshot?.manifest?.digest},candidate_construction:"MATERIALIZED_VERIFIED",snapshot_qualification:"MATERIALIZED_ENTRIES_MATCH",timed_out:false,isolation:{backend:"sidecar+landlock+seccomp"}};
 }});
 const result=await lane.collectCandidate(f.candidate);
 assert.equal(result.status,"FINAL_VALID");assert.equal(result.checks.length,4);
 assert.equal(result.semantic_verification,"UNKNOWN");
 for(const file of ["pnpm-lock.yaml",".npmrc","bunfig.toml"])assert.equal(fs.readFileSync(path.join(f.repo,file),"utf8"),"untouched\\n");
});
test("independent unedited source drift during check invalidates otherwise bound PASS",async t=>{
 const f=fixture(t),lane=createSandboxVerificationLane({jobRoot:path.join(f.root,"jobs"),wait:async({jobId})=>{
  const request=JSON.parse(fs.readFileSync(path.join(f.root,"jobs","jobs",jobId,"request.json")));
  fs.writeFileSync(path.join(f.repo,"unrelated.js"),"module.exports=7;\n");
  return{schema:"debugai.sandbox-result/v1",job_id:jobId,action:request.action,pass:true,code:0,snapshot:request.source_snapshot,candidate_snapshot:request.candidate_snapshot,candidate_post_execution_snapshot:{status:"PASS",manifest_digest:request.candidate_snapshot?.manifest?.digest},candidate_construction:"MATERIALIZED_VERIFIED",snapshot_qualification:"MATERIALIZED_ENTRIES_MATCH",timed_out:false,isolation:{backend:"sidecar+landlock+seccomp"}};
 }});
 await assert.rejects(()=>lane.collectCandidate(f.candidate),/SOURCE_CHANGED_DURING_CHECK/);
});
test("candidate package execution never borrows Sidecar-global dependencies",t=>{
 const f=fixture(t),{preparePatchCandidateSandboxJob}=require("../control/sandbox-patch-candidate.js"),{runPreparedSandboxJob}=require("../control/sandbox-runtime.js");
 const {job}=preparePatchCandidateSandboxJob({patchCandidate:f.candidate,jobRoot:path.join(f.root,"jobs"),action:"package.test"});let observed;
 const old=process.env.DEBUG_AI_SANDBOX_NODE_MODULES;process.env.DEBUG_AI_SANDBOX_NODE_MODULES="/unqualified/dependencies";t.after(()=>{if(old===undefined)delete process.env.DEBUG_AI_SANDBOX_NODE_MODULES;else process.env.DEBUG_AI_SANDBOX_NODE_MODULES=old;});
 runPreparedSandboxJob({jobDir:job.job_dir,sandboxCommand:"fixture-only",spawnSyncImpl:(_command,args,options)=>{
  if(args[0]==="--probe")return{status:0,stdout:"LANDLOCK_ABI=6"};
  observed={args,env:options.env};return{status:0,stdout:"fixture-only"};
 }});
 assert.ok(observed);assert.equal(observed.args.includes("--node-modules"),false);assert.equal(observed.env.NODE_PATH,undefined);
});

test("preapproval failed candidate receives one evidence-bound retry without touching repository",async t=>{
 const f=fixture(t),{createWorkflow}=require("../workflow.js"),{PatchService}=require("../patch-service.js"),records=[];
 const service=new PatchService({runtimeRoot:path.join(f.root,"runtime")});
 let verifies=0;const roles=[];
 const runtimeEvidence={write(run,type,payload){records.push({type,payload});},list(_run,{types}={}){return records.filter(x=>!types||types.includes(x.type)).map(x=>({payload:x.payload,type:x.type}));}};
 const workflow=createWorkflow({patchService:service,runtimeEvidence,externalReview:{hypothesis:async()=>({provider:"fixture",json:{verdict:"PASS"}})},sandboxVerification:{async collectCandidate(c){verifies++;return{status:verifies===1?"FINAL_INVALID":"FINAL_VALID",dependency_qualification:"NOT_REQUIRED",checks:[{kind:"deterministic_sandbox_check",name:"sandbox:test",status:verifies===1?"FAIL":"PASS",executed:true,configured:true,patch_candidate_id:c.id,patch_candidate_hash:c.candidate_hash,candidate_manifest_digest:"fixture",candidate_post_execution_snapshot:{status:"PASS",manifest_digest:"fixture"}}]};}},aiCore:{async call(role){roles.push(role);if(role==="diagnoser")return{content:JSON.stringify({hypothesis:"incorrect increment branch",claims:[]})};return{content:JSON.stringify({operations:[{type:"replace",path:"value.js",old:"module.exports=1;",new:roles.length===1?"module.exports=2;":"module.exports=1; // repaired"}]})};}}});
 const result=await workflow.patchCandidate({runId:"run_preapproval",analysis:{diagnosis:{public_statement:"value"},external_hypothesis_review:{json:{verdict:"PASS"}},evidence_registry:{evidence_ids:[]}},repo:f.repo,selectedPaths:["value.js"],task:"fix value"});
 assert.equal(result.state,"WAITING_APPROVAL");assert.equal(verifies,2);
 assert.deepEqual(roles,["patch_engineer","diagnoser","patch_engineer"]);
 assert.equal(result.preapproval_refix.attempt,1);
 const compact=records.find(x=>x.type==="preapproval_refix_attempt");assert.ok(compact);
 assert.equal(result.candidate_verification.status,"FINAL_VALID");
 assert.notEqual(result.candidate.id,result.preapproval_refix.previous_candidate_id);
 assert.ok(records.some(x=>x.type==="preapproval_refix_attempt"));
 assert.ok(records.some(x=>x.type==="preapproval_refix_result"));
 const packets=records.filter(x=>x.type==="patch_packet").map(x=>x.payload);
 assert.equal(packets.length,2);
 assert.notEqual(packets[0].packet_digest,packets[1].packet_digest);
 assert.notEqual(packets[0].payload.diagnosis_ref,packets[1].payload.diagnosis_ref);
 assert.deepEqual(packets[0].payload.requirement_contract,packets[1].payload.requirement_contract);
 assert.equal(packets[1].payload.reproduction_summary.status,"FAILED_PREAPPROVAL");
 assert.equal(packets[1].payload.reproduction_summary.previous_candidate_id,result.preapproval_refix.previous_candidate_id);
 assert.ok(compact.payload.evidence_ids.every(id=>packets[1].payload.evidence_refs.includes(id)));
 assert.equal(result.candidate.requirement_binding.packet_digest,packets[1].packet_digest);
 assert.equal(result.patch_packet.packet_digest,packets[1].packet_digest);
 assert.equal(fs.readFileSync(path.join(f.repo,"value.js"),"utf8"),"module.exports=1;\n");
});

test("preapproval bounded retry with another failed check never reports verified candidate",async t=>{
 const f=fixture(t),{createWorkflow}=require("../workflow.js"),{PatchService}=require("../patch-service.js"),written=[];
 const service=new PatchService({runtimeRoot:path.join(f.root,"runtime")});let checks=0,roleCalls=[];
 const evidence={write(_r,type,payload){written.push({type,payload});},list(_r,{types}={}){return written.filter(x=>!types||types.includes(x.type)).map(x=>({type:x.type,payload:x.payload}));}};
 const workflow=createWorkflow({patchService:service,runtimeEvidence:evidence,externalReview:{hypothesis:async()=>({provider:"fixture",json:{verdict:"PASS"}})},sandboxVerification:{async collectCandidate(c){checks++;return{status:"FINAL_INVALID",checks:[{kind:"deterministic_sandbox_check",name:"sandbox:test",status:"FAIL",executed:true,configured:true,patch_candidate_id:c.id,patch_candidate_hash:c.candidate_hash,candidate_manifest_digest:"fixture",candidate_post_execution_snapshot:{status:"PASS",manifest_digest:"fixture"}}]};}},aiCore:{async call(role){roleCalls.push(role);if(role==="diagnoser")return{content:JSON.stringify({hypothesis:"another test failure",claims:[]})};return{content:JSON.stringify({operations:[{type:"replace",path:"value.js",old:"module.exports=1;",new:roleCalls.length===1?"module.exports=2;":"module.exports=3;"}]})};}}});
 const out=await workflow.patchCandidate({runId:"run_no_false_pass",analysis:{diagnosis:{public_statement:"value"},external_hypothesis_review:{json:{verdict:"PASS"}},evidence_registry:{evidence_ids:[]}},repo:f.repo,selectedPaths:["value.js"],task:"fix value"});
 assert.equal(checks,2);assert.deepEqual(roleCalls,["patch_engineer","diagnoser","patch_engineer"]);
 assert.equal(out.candidate_verification.status,"FINAL_INVALID");
 assert.equal(out.preapproval_refix.result_status,"FINAL_INVALID");
 assert.ok(written.some(x=>x.type==="preapproval_refix_attempt"));
 assert.equal(written.filter(x=>x.type==="preapproval_refix_attempt").length,1);
 assert.equal(fs.readFileSync(path.join(f.repo,"value.js"),"utf8"),"module.exports=1;\n");
});

test("preapproval retry rejects fresh failed hypothesis review without generating another candidate",async t=>{
 const f=fixture(t),{createWorkflow}=require("../workflow.js"),{PatchService}=require("../patch-service.js"),entries=[];
 const service=new PatchService({runtimeRoot:path.join(f.root,"runtime")});let sandboxCalls=0,roleCalls=[];
 const store={write(_run,type,payload){entries.push({type,payload});},list(_run,{types}={}){return entries.filter(e=>!types||types.includes(e.type)).map(e=>({type:e.type,payload:e.payload}));}};
 const workflow=createWorkflow({patchService:service,runtimeEvidence:store,externalReview:{hypothesis:async()=>({provider:"fixture",json:{verdict:"FAIL"}})},sandboxVerification:{async collectCandidate(candidate){sandboxCalls++;return{status:"FINAL_INVALID",checks:[{kind:"deterministic_sandbox_check",name:"sandbox:test",status:"FAIL",executed:true,configured:true,patch_candidate_id:candidate.id,patch_candidate_hash:candidate.candidate_hash}]};}},aiCore:{async call(role){roleCalls.push(role);if(role==="diagnoser")return{content:JSON.stringify({hypothesis:"unconfirmed",claims:[]})};return{content:JSON.stringify({operations:[{type:"replace",path:"value.js",old:"module.exports=1;",new:"module.exports=2;"}]})};}}});
 await assert.rejects(()=>workflow.patchCandidate({runId:"run_review_fail",analysis:{diagnosis:{public_statement:"value"},external_hypothesis_review:{json:{verdict:"PASS"}},evidence_registry:{evidence_ids:[]}},repo:f.repo,selectedPaths:["value.js"],task:"fix value"}),/PREAPPROVAL_REFIX_HYPOTHESIS_NOT_APPROVED/);
 assert.deepEqual(roleCalls,["patch_engineer","diagnoser"]);
 assert.equal(sandboxCalls,1);
 assert.ok(entries.some(e=>e.type==="preapproval_refix_review"&&e.payload.verdict==="FAIL"));
 assert.equal(fs.readFileSync(path.join(f.repo,"value.js"),"utf8"),"module.exports=1;\n");
});


test("real last-element defect candidate remains failing until a repaired candidate passes isolated tests",async t=>{
 const cp=require("node:child_process");
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"debugai-last-element-")),repo=path.join(root,"repo"),jobs=path.join(root,"jobs");
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 fs.mkdirSync(repo);fs.mkdirSync(path.join(repo,".git"));
 const broken="function countActive(items){let count=0;for(let i=0;i<items.length-1;i++){if(items[i]===true)count++;}return count;}module.exports={countActive};\n";
 const fixed=broken.replace("i<items.length-1","i<items.length");
 fs.writeFileSync(path.join(repo,"count.js"),broken);
 fs.writeFileSync(path.join(repo,"count.test.cjs"),"const t=require('node:test'),a=require('node:assert/strict'),{countActive}=require('./count.js');t('empty',()=>a.equal(countActive([]),0));t('single active',()=>a.equal(countActive([true]),1));t('last active',()=>a.equal(countActive([false,true]),1));t('all active',()=>a.equal(countActive([true,true]),2));t('strict bool',()=>a.equal(countActive([1,true]),1));\n");
 fs.writeFileSync(path.join(repo,"package.json"),JSON.stringify({scripts:{lint:"node --check count.js",test:"node --test count.test.cjs",build:"node --check count.js"}}));
 const make=content=>patch.preparePatchCandidate({repo,selectedPaths:["count.js"],task:"Fix last-element count regression without changing boolean semantics",requestHash:"a".repeat(64),stage:"debug",result:{operations:[{type:"replace",path:"count.js",old:broken,new:content}]}});
 const lane=createSandboxVerificationLane({jobRoot:jobs,wait:async({jobId})=>{
   const dir=path.join(jobs,"jobs",jobId),request=JSON.parse(fs.readFileSync(path.join(dir,"request.json"))),staged=path.join(dir,"repo");
   const args=request.action==="package.test"?["-e","const a=require(\"node:assert/strict\"),f=require(\"./count.js\").countActive;a.equal(f([]),0);a.equal(f([true]),1);a.equal(f([false,true]),1);a.equal(f([true,true]),2);a.equal(f([1,true]),1);"]:["--check","count.js"];
   const proc=cp.spawnSync(process.execPath,args,{cwd:staged,encoding:"utf8",timeout:15000});
   if(request.action==="package.test"){
     const required=fs.readFileSync(path.join(staged,"count.js"),"utf8");
     assert.match(required,/items\.length-1|items\.length/);
     assert.equal(fs.existsSync(path.join(staged,"count.test.cjs")),true);
   }
   return{schema:"debugai.sandbox-result/v1",job_id:jobId,action:request.action,pass:proc.status===0,code:proc.status??1,stdout:proc.stdout||"",stderr:proc.stderr||"",snapshot:request.source_snapshot,candidate_snapshot:request.candidate_snapshot,candidate_post_execution_snapshot:{status:"PASS",manifest_digest:request.candidate_snapshot?.manifest?.digest},candidate_construction:"MATERIALIZED_VERIFIED",snapshot_qualification:"MATERIALIZED_ENTRIES_MATCH",timed_out:false,isolation:{backend:"sidecar+landlock+seccomp"}};
 }});
 const brokenCandidate=make(broken.replace("count=0","count=0 "));
 const failed=await lane.collectCandidate(brokenCandidate);
 assert.equal(failed.status,"FINAL_INVALID");
 assert.equal(failed.checks.find(x=>x.check_type==="UNIT").status,"FAIL");
 const repaired=await lane.collectCandidate(make(fixed));
 assert.equal(repaired.status,"FINAL_VALID");
 assert.equal(repaired.semantic_verification,"UNKNOWN");
 assert.equal(fs.readFileSync(path.join(repo,"count.js"),"utf8"),broken);
});


test("real last-element defect refix crosses PatchService and staged Sandbox with review gate",async t=>{
 const cp=require("node:child_process"),{createWorkflow}=require("../workflow.js"),{PatchService}=require("../patch-service.js");
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"debugai-real-refix-")),repo=path.join(root,"repo"),jobs=path.join(root,"jobs"),records=[],roles=[];
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 fs.mkdirSync(repo);fs.mkdirSync(path.join(repo,".git"));
 const broken="function countActive(items){let n=0;for(let i=0;i<items.length-1;i++){if(items[i]===true)n++;}return n;}module.exports={countActive};\n";
 const repaired=broken.replace("i<items.length-1","i<items.length");
 const initial=broken.replace("let n=0;","let n=0; ");
 fs.writeFileSync(path.join(repo,"count.js"),broken);
 fs.writeFileSync(path.join(repo,"count.test.cjs"),"module.exports=true;\n");
 fs.writeFileSync(path.join(repo,"package.json"),JSON.stringify({scripts:{lint:"node --check count.js",test:"node --test count.test.cjs",build:"node --check count.js"}}));
 const sandboxVerification=createSandboxVerificationLane({jobRoot:jobs,wait:async({jobId})=>{
   const request=JSON.parse(fs.readFileSync(path.join(jobs,"jobs",jobId,"request.json"))),staged=path.join(jobs,"jobs",jobId,"repo");
   const args=request.action==="package.test"?["-e","const a=require('node:assert/strict'),f=require('./count.js').countActive;a.equal(f([]),0);a.equal(f([true]),1);a.equal(f([false,true]),1);a.equal(f([true,true]),2);a.equal(f([1,true]),1);"]:["--check","count.js"];
   const proc=cp.spawnSync(process.execPath,args,{cwd:staged,encoding:"utf8",timeout:15000});
   return{schema:"debugai.sandbox-result/v1",job_id:jobId,action:request.action,pass:proc.status===0,code:proc.status??1,stdout:proc.stdout||"",stderr:proc.stderr||"",snapshot:request.source_snapshot,candidate_snapshot:request.candidate_snapshot,candidate_post_execution_snapshot:{status:"PASS",manifest_digest:request.candidate_snapshot?.manifest?.digest},candidate_construction:"MATERIALIZED_VERIFIED",snapshot_qualification:"MATERIALIZED_ENTRIES_MATCH",timed_out:false,isolation:{backend:"sidecar+landlock+seccomp"}};
 }});
 const evidence={write(_run,type,payload){records.push({type,payload});},list(_run,{types}={}){return records.filter(x=>!types||types.includes(x.type)).map(x=>({type:x.type,payload:x.payload}));}};
 const workflow=createWorkflow({patchService:new PatchService({runtimeRoot:path.join(root,"runtime")}),runtimeEvidence:evidence,sandboxVerification,externalReview:{hypothesis:async()=>({provider:"fixture-only",json:{verdict:"PASS"}})},aiCore:{async call(role){
   roles.push(role);
   if(role==="diagnoser")return{content:JSON.stringify({hypothesis:"off by one",claims:[]})};
   return{content:JSON.stringify({operations:[{type:"replace",path:"count.js",old:broken,new:roles.length===1?initial:repaired}]})};
 }}});
 const out=await workflow.patchCandidate({runId:"run_real_refixed",repo,selectedPaths:["count.js"],task:"Repair last-element bug without changing strict boolean semantics",analysis:{diagnosis:{public_statement:"off-by-one"},external_hypothesis_review:{json:{verdict:"PASS"}},evidence_registry:{evidence_ids:[]}}});
 assert.equal(out.state,"WAITING_APPROVAL");
 assert.deepEqual(roles,["patch_engineer","diagnoser","patch_engineer"]);
 assert.equal(out.preapproval_refix.attempt,1);
 assert.equal(out.preapproval_refix.result_status,"FINAL_VALID");
 assert.equal(out.candidate_verification.status,"FINAL_VALID");
 assert.ok(records.some(x=>x.type==="preapproval_refix_review"&&x.payload.verdict==="PASS"));
 assert.equal(fs.readFileSync(path.join(repo,"count.js"),"utf8"),broken);
});

test("approved request cannot apply a preapproval-failed exact candidate identity",async()=>{
 const {createWorkflow}=require("../workflow.js");let applyCalls=0;
 const candidateId="patch_"+"a".repeat(24),candidateHash="b".repeat(64),runId="run_failed_preapply";
 const records=[{type:"candidate_verification",payload:{status:"FINAL_INVALID",patch_candidate_id:candidateId,patch_candidate_hash:candidateHash,checks:[{status:"FAIL",executed:true,name:"sandbox:test"}]}}];
 const writes=[];const workflow=createWorkflow({aiCore:{async call(){throw Error("AI_MUST_NOT_RUN");}},patchService:{apply(){applyCalls++;throw Error("APPLY_MUST_NOT_RUN");}},runtimeEvidence:{list(){return records;},write(run,type,payload){writes.push({run,type,payload});}}});
 await assert.rejects(()=>workflow.approveAndVerify({runId,candidateId,candidateHash,decision:"approve"}),/PREAPPROVAL_FAILED_CANDIDATE_APPLY_DENIED/);
 assert.equal(applyCalls,0);
 assert.deepEqual(writes,[{run:runId,type:"approval_denied",payload:{reason:"PREAPPROVAL_FAILED_CANDIDATE_APPLY_DENIED",candidate_id:candidateId,candidate_hash:candidateHash}}]);
});

test("new focused test creation is verified without borrowing repository dependencies",async t=>{
 const f=fixture(t);
 fs.writeFileSync(path.join(f.repo,"package.json"),JSON.stringify({scripts:{test:"node --test existing.test.cjs"}}));
 const candidate=patch.preparePatchCandidate({repo:f.repo,selectedPaths:["new.test.cjs","new.js"],task:"add focused test",requestHash:"8".repeat(64),stage:"debug",result:{summary:"add test",operations:[{type:"create",path:"new.js",content_utf8:"module.exports=1;\n"},{type:"create",path:"new.test.cjs",content_utf8:"const test=require('node:test');test('ok',()=>{});\n"}]}});
 const requests=[];
 const lane=createSandboxVerificationLane({jobRoot:path.join(f.root,"jobs"),wait:async({jobId})=>{
  const request=JSON.parse(fs.readFileSync(path.join(f.root,"jobs","jobs",jobId,"request.json")));requests.push(request);
  return {schema:"debugai.sandbox-result/v1",job_id:jobId,action:request.action,pass:true,code:0,snapshot:request.source_snapshot,candidate_snapshot:request.candidate_snapshot,candidate_post_execution_snapshot:{status:"PASS",manifest_digest:request.candidate_snapshot?.manifest?.digest},candidate_construction:"MATERIALIZED_VERIFIED",snapshot_qualification:"MATERIALIZED_ENTRIES_MATCH",timed_out:false,isolation:{backend:"sidecar+landlock+seccomp"}};
 }});
 const result=await lane.collectCandidate(candidate);
 assert.equal(result.status,"FINAL_VALID");assert.deepEqual(requests.map(x=>x.action),["node.check","node.check","node.test"]);
 assert.deepEqual(result.checks.map(x=>x.check_type),["SYNTAX","SYNTAX","UNIT"]);

});

test("failed candidate syntax prerequisite records unexecuted checks instead of running expensive checks",async t=>{
 const f=fixture(t),requests=[];
 const lane=createSandboxVerificationLane({jobRoot:path.join(f.root,"jobs"),wait:async({jobId})=>{
  const request=JSON.parse(fs.readFileSync(path.join(f.root,"jobs","jobs",jobId,"request.json")));requests.push(request);
  return {schema:"debugai.sandbox-result/v1",job_id:jobId,action:request.action,pass:false,code:1,snapshot:request.source_snapshot,candidate_snapshot:request.candidate_snapshot,candidate_post_execution_snapshot:{status:"PASS",manifest_digest:request.candidate_snapshot?.manifest?.digest},candidate_construction:"MATERIALIZED_VERIFIED",snapshot_qualification:"MATERIALIZED_ENTRIES_MATCH",timed_out:false,isolation:{backend:"sidecar+landlock+seccomp"}};
 }});
 const result=await lane.collectCandidate(f.candidate);
 assert.equal(result.status,"FINAL_INVALID");assert.deepEqual(requests.map(x=>x.action),["node.check"]);
 assert.equal(result.checks.length,1);assert.equal(result.checks[0].check_type,"SYNTAX");
 assert.equal(result.pending_checks.length,3);assert.ok(result.pending_checks.every(x=>x.status==="NOT_RUN"));
});
test("a concrete isolated syntax failure first invokes only Patch Engineer again",async t=>{
 const f=fixture(t),{createWorkflow}=require("../workflow.js"),{PatchService}=require("../patch-service.js"),records=[],roles=[];
 const service=new PatchService({runtimeRoot:path.join(f.root,"runtime")});
 const evidence={write:(run,type,payload)=>records.push({type,payload}),list:(_run,{types})=>records.filter(x=>types.includes(x.type))};
 let n=0;
 const wf=createWorkflow({patchService:service,runtimeEvidence:evidence,sandboxVerification:{collectCandidate:async c=>{
  n++;return {status:n===1?"FINAL_INVALID":"FINAL_VALID",dependency_qualification:"NOT_REQUIRED",checks:[{kind:"deterministic_sandbox_check",check_type:"SYNTAX",status:n===1?"FAIL":"PASS",executed:true,timed_out:false,stderr:n===1?"SyntaxError: Unexpected end of input":"",sandbox:{backend:"sidecar+landlock+seccomp"},patch_candidate_id:c.id,patch_candidate_hash:c.candidate_hash,candidate_manifest_digest:"fixture",candidate_post_execution_snapshot:{status:"PASS",manifest_digest:"fixture"}}]};
 }},aiCore:{call:async role=>{roles.push(role);return{content:JSON.stringify({operations:[{type:"replace",path:"value.js",old:"module.exports=1;",new:roles.length===1?"module.exports=(":"module.exports=2;"}]})};}}});
 const result=await wf.patchCandidate({runId:"syntax_retry",analysis:{diagnosis:{public_statement:"value"},external_hypothesis_review:{json:{verdict:"PASS"}},evidence_registry:{evidence_ids:[]}},repo:f.repo,selectedPaths:["value.js"],task:"repair value"});
 assert.deepEqual(roles,["patch_engineer","patch_engineer"]);assert.equal(n,2);assert.equal(result.syntax_refix.result_status,"FINAL_VALID");assert.equal(result.candidate_verification.status,"FINAL_VALID");
 assert.equal(fs.readFileSync(path.join(f.repo,"value.js"),"utf8"),"module.exports=1;\n");
});

test("public candidate contract review requires evidence of both contract and actual candidate, not green tests alone",()=>{
 const {candidateContractReviewStatus:status}=require("../workflow.js");
 const ids=["EVI_contract","EVI_candidate"],claim={type:"INFERENCE",statement:"Caller ignores returned value",evidence_refs:ids};
 assert.equal(status({verdict:"FAIL",decision:"BLOCKED",claims:[claim]},ids),"FAIL");
 assert.equal(status({verdict:"FAIL",decision:"BLOCKED",claims:[{...claim,evidence_refs:[ids[0]]}]},ids),"UNKNOWN");
 assert.equal(status({verdict:"PASS",decision:"DONE",claims:[]},ids),"UNKNOWN");
 assert.equal(status({verdict:"PASS",decision:"DONE",claims:[claim]},ids),"REVIEW_PASS_NOT_INDEPENDENT_TEST");
});


test("graph refix admission uses actual candidate-bound syntax and functional failures, never missing or unrelated evidence",()=>{
 const {qualifiedCandidateFailures}=require("../control/sandbox-patch-candidate.js");
 const candidate={id:"patch_1",candidate_hash:"hash_1"};
 const failure={status:"FAIL",check_type:"UNIT",executed:true,timed_out:false,exit_code:1,sandbox:{backend:"sidecar+landlock+seccomp"},candidate_construction:"MATERIALIZED_VERIFIED",patch_candidate_id:candidate.id,patch_candidate_hash:candidate.candidate_hash};
 const verification={status:"FINAL_INVALID",patch_candidate_id:candidate.id,patch_candidate_hash:candidate.candidate_hash,checks:[failure]};
 assert.deepEqual(qualifiedCandidateFailures(candidate,verification),[failure]);
 assert.equal(qualifiedCandidateFailures(candidate,{...verification,checks:[{...failure,check_type:"SYNTAX"}]}).length,1);
 for(const change of [{timed_out:true},{executed:false},{exit_code:0},{patch_candidate_id:"other"},{patch_candidate_hash:"other"},{candidate_construction:"NOT_CONFIGURED"},{sandbox:{backend:"fixture"}},{check_type:"UNKNOWN"}]){
  assert.deepEqual(qualifiedCandidateFailures(candidate,{...verification,checks:[{...failure,...change}]}),[]);
 }
 assert.deepEqual(qualifiedCandidateFailures(candidate,{...verification,status:"NOT_CONFIGURED"}),[]);
 assert.deepEqual(qualifiedCandidateFailures(candidate,{...verification,patch_candidate_hash:"other"}),[]);
});

test("an actual failed isolated candidate can correct a rejected replacement before registering it",async t=>{
 const f=fixture(t),{createWorkflow}=require("../workflow.js"),{PatchService}=require("../patch-service.js"),records=[],roles=[];
 const service=new PatchService({runtimeRoot:path.join(f.root,"runtime")});
 const evidence={write:(run,type,payload)=>records.push({type,payload}),list:(_run,{types})=>records.filter(x=>types.includes(x.type))};
 let checks=0,persists=0;const originalPersist=service.persistCandidate.bind(service);
 service.persistCandidate=c=>{persists++;return originalPersist(c);};
 const wf=createWorkflow({patchService:service,runtimeEvidence:evidence,sandboxVerification:{collectCandidate:async c=>{
  checks++;return {status:checks===1?"FINAL_INVALID":"FINAL_VALID",dependency_qualification:"NOT_REQUIRED",checks:[{kind:"deterministic_sandbox_check",check_type:"SYNTAX",status:checks===1?"FAIL":"PASS",executed:true,timed_out:false,stderr:checks===1?"SyntaxError: Unexpected end of input":"",sandbox:{backend:"sidecar+landlock+seccomp"},patch_candidate_id:c.id,patch_candidate_hash:c.candidate_hash,candidate_manifest_digest:"fixture",candidate_post_execution_snapshot:{status:"PASS",manifest_digest:"fixture"}}]};
 }},aiCore:{call:async role=>{roles.push(role);const n=roles.length;return{content:JSON.stringify({operations:[{type:"replace",path:"value.js",old:n===2?"missing original text":"module.exports=1;",new:n===1?"module.exports=(":"module.exports=2;"}]})};}}});
 const result=await wf.patchCandidate({runId:"syntax_retry_rejected_replacement",analysis:{diagnosis:{public_statement:"value"},external_hypothesis_review:{json:{verdict:"PASS"}},evidence_registry:{evidence_ids:[]}},repo:f.repo,selectedPaths:["value.js"],task:"repair value"});
 assert.deepEqual(roles,["patch_engineer","patch_engineer","patch_engineer"]);
 assert.equal(checks,2);assert.equal(persists,2);
 assert.equal(result.candidate_verification.status,"FINAL_VALID");
 assert.equal(result.syntax_refix.result_status,"FINAL_VALID");
 const rejected=records.filter(x=>x.type==="candidate_preflight_rejected");
 assert.equal(rejected.length,1);assert.equal(rejected[0].payload.code,"PATCH_REPLACE_MATCH_COUNT");
 assert.equal(rejected[0].payload.previous_candidate_id,result.syntax_refix.previous_candidate_id);
 assert.equal(fs.readFileSync(path.join(f.repo,"value.js"),"utf8"),"module.exports=1;\n");
});

test("direct isolated candidate corrects confirmed registration rejection without persisting it",async t=>{
 const f=fixture(t),{createWorkflow}=require("../workflow.js"),{PatchService}=require("../patch-service.js"),records=[],roles=[];
 const service=new PatchService({runtimeRoot:path.join(f.root,"runtime")});
 const evidence={write:(run,type,payload)=>records.push({type,payload}),list:(_run,{types})=>records.filter(x=>types.includes(x.type))};
 let checks=0,persists=0;const originalPersist=service.persistCandidate.bind(service);
 service.persistCandidate=c=>{persists++;return originalPersist(c);};
 const wf=createWorkflow({patchService:service,runtimeEvidence:evidence,sandboxVerification:{collectCandidate:async c=>{
  checks++;return {status:"FINAL_VALID",dependency_qualification:"NOT_REQUIRED",checks:[{kind:"deterministic_sandbox_check",check_type:"SYNTAX",status:"PASS",executed:true,timed_out:false,sandbox:{backend:"sidecar+landlock+seccomp"},patch_candidate_id:c.id,patch_candidate_hash:c.candidate_hash,candidate_manifest_digest:"fixture",candidate_post_execution_snapshot:{status:"PASS",manifest_digest:"fixture"}}]};
 }},aiCore:{call:async role=>{roles.push(role);return{content:JSON.stringify({operations:[{type:"replace",path:"value.js",old:roles.length===1?"missing original text":"module.exports=1;",new:"module.exports=2;"}]})};}}});
 const result=await wf.patchCandidate({runId:"direct_rejected_candidate",analysis:{diagnosis:{public_statement:"value"},external_hypothesis_review:{json:{verdict:"PASS"}},evidence_registry:{evidence_ids:[]}},repo:f.repo,selectedPaths:["value.js"],task:"repair value"});
 assert.deepEqual(roles,["patch_engineer","patch_engineer"]);assert.equal(checks,1);assert.equal(persists,1);
 assert.equal(result.candidate_verification.status,"FINAL_VALID");
 assert.equal(records.filter(x=>x.type==="candidate_preflight_rejected"&&x.payload.code==="PATCH_REPLACE_MATCH_COUNT").length,1);
 assert.equal(fs.readFileSync(path.join(f.repo,"value.js"),"utf8"),"module.exports=1;\n");
});

test("same failed change is rejected before persistence and corrected before actual isolated Node checks",async t=>{
 const cp=require("node:child_process"),{createWorkflow}=require("../workflow.js"),{PatchService}=require("../patch-service.js");
 const f=fixture(t),records=[],roles=[],inputs=[],service=new PatchService({runtimeRoot:path.join(f.root,"runtime")});
 const broken="module.exports=(";
 fs.writeFileSync(path.join(f.repo,"value.test.cjs"),"const assert=require('node:assert/strict');assert.equal(require('./value.js'),2);\n");
 const jobs=path.join(f.root,"jobs"),requests=[];
 const lane=createSandboxVerificationLane({jobRoot:jobs,wait:async({jobId})=>{
  const dir=path.join(jobs,"jobs",jobId),request=JSON.parse(fs.readFileSync(path.join(dir,"request.json")));requests.push(request.action);
  const args=request.action==="package.test"?["--test","value.test.cjs"]:["--check","value.js"];
  const proc=cp.spawnSync(process.execPath,args,{cwd:path.join(dir,"repo"),encoding:"utf8",timeout:15000});
  // This injected sidecar response exercises the admitted evidence contract.
  // The Node subprocess is real; production Landlock/seccomp isolation is tested separately.
  return {schema:"debugai.sandbox-result/v1",job_id:jobId,action:request.action,pass:proc.status===0,code:proc.status??1,timed_out:proc.error?.code==="ETIMEDOUT",stdout:proc.stdout||"",stderr:proc.stderr||"",snapshot:request.source_snapshot,candidate_snapshot:request.candidate_snapshot,candidate_post_execution_snapshot:{status:"PASS",manifest_digest:request.candidate_snapshot?.manifest?.digest},candidate_construction:"MATERIALIZED_VERIFIED",snapshot_qualification:"MATERIALIZED_ENTRIES_MATCH",isolation:{backend:"sidecar+landlock+seccomp"}};
 }});
 const evidence={write:(run,type,payload)=>records.push({type,payload}),list:(_run,{types})=>records.filter(x=>types.includes(x.type))};
 const wf=createWorkflow({patchService:service,runtimeEvidence:evidence,sandboxVerification:lane,aiCore:{call:async(role,input)=>{
  roles.push(role);inputs.push(JSON.parse(input.user));
  return{content:JSON.stringify({operations:[{type:"replace",path:"value.js",old:"module.exports=1;",new:roles.length<=2?broken:"module.exports=2;"}]})};
 }}});
 const result=await wf.patchCandidate({runId:"syntax_retry_same_delta",analysis:{diagnosis:{public_statement:"value"},external_hypothesis_review:{json:{verdict:"PASS"}},evidence_registry:{evidence_ids:[]}},repo:f.repo,selectedPaths:["value.js"],task:"repair value"});
 assert.deepEqual(roles,["patch_engineer","patch_engineer","patch_engineer"]);
 assert.equal(inputs[2].candidate_validation_feedback.code,"PATCH_CANDIDATE_NO_DELTA");
 assert.equal(result.candidate_verification.status,"FINAL_VALID");
 assert.equal(result.candidate_verification.checks.find(x=>x.check_type==="UNIT").status,"PASS");
 assert.equal(fs.readdirSync(service.candidates).length,2);
 assert.equal(requests.filter(x=>x==="node.check").length,2);
 assert.equal(records.filter(x=>x.type==="candidate_preflight_rejected"&&x.payload.code==="PATCH_CANDIDATE_NO_DELTA").length,1);
 assert.equal(fs.readFileSync(path.join(f.repo,"value.js"),"utf8"),"module.exports=1;\n");
 assert.match(fs.readFileSync(path.join(f.repo,"value.test.cjs"),"utf8"),/require\('\.\/value\.js'\),2/);
});
test("exhausted identical repairs do not store or retest failed candidates",async t=>{
 const f=fixture(t),{createWorkflow}=require("../workflow.js"),{PatchService}=require("../patch-service.js"),records=[];
 const service=new PatchService({runtimeRoot:path.join(f.root,"runtime")});
 const evidence={write:(run,type,payload)=>records.push({type,payload}),list:(_run,{types})=>records.filter(x=>types.includes(x.type))};
 let calls=0,checks=0;
 const wf=createWorkflow({patchService:service,runtimeEvidence:evidence,sandboxVerification:{collectCandidate:async c=>{
  checks++;return {status:"FINAL_INVALID",dependency_qualification:"NOT_REQUIRED",checks:[{kind:"deterministic_sandbox_check",check_type:"SYNTAX",status:"FAIL",executed:true,timed_out:false,stderr:"SyntaxError",sandbox:{backend:"sidecar+landlock+seccomp"},patch_candidate_id:c.id,patch_candidate_hash:c.candidate_hash,candidate_manifest_digest:"fixture",candidate_post_execution_snapshot:{status:"PASS",manifest_digest:"fixture"}}]};
 }},aiCore:{call:async()=>{calls++;return{content:JSON.stringify({operations:[{type:"replace",path:"value.js",old:"module.exports=1;",new:"module.exports=("}]})};}}});
 const result=await wf.patchCandidate({runId:"syntax_retry_same_delta_exhausted",analysis:{diagnosis:{public_statement:"value"},external_hypothesis_review:{json:{verdict:"PASS"}},evidence_registry:{evidence_ids:[]}},repo:f.repo,selectedPaths:["value.js"],task:"repair value"});
 assert.equal(calls,4);assert.equal(checks,1);assert.equal(fs.readdirSync(service.candidates).length,1);
 assert.equal(result.candidate_verification.status,"FINAL_INVALID");
 assert.equal(records.filter(x=>x.type==="candidate_preflight_rejected"&&x.payload.code==="PATCH_CANDIDATE_NO_DELTA").length,3);
 assert.ok(records.some(x=>x.type==="syntax_refix_result"&&x.payload.status==="NO_CANDIDATE_DELTA"));
});

test("no-effect replacement is corrected before registration and Sandbox execution",async t=>{
 const f=fixture(t),{createWorkflow}=require("../workflow.js"),{PatchService}=require("../patch-service.js"),records=[],inputs=[];
 const service=new PatchService({runtimeRoot:path.join(f.root,"runtime")});
 const evidence={write:(run,type,payload)=>records.push({type,payload}),list:(_run,{types})=>records.filter(x=>types.includes(x.type))};
 let checks=0;const wf=createWorkflow({patchService:service,runtimeEvidence:evidence,sandboxVerification:{collectCandidate:async c=>{
  checks++;assert.equal(require("../control/sandbox-patch-candidate.js").isolatedOperations(c).operations[0].content_utf8,"module.exports=2;\n");
  return {status:"FINAL_VALID",checks:[{kind:"deterministic_sandbox_check",check_type:"SYNTAX",status:"PASS",executed:true,timed_out:false,sandbox:{backend:"sidecar+landlock+seccomp"},patch_candidate_id:c.id,patch_candidate_hash:c.candidate_hash,candidate_manifest_digest:"fixture",candidate_post_execution_snapshot:{status:"PASS",manifest_digest:"fixture"}}]};
 }},aiCore:{call:async(_role,input)=>{inputs.push(JSON.parse(input.user));return{content:JSON.stringify({operations:[{type:"replace",path:"value.js",old:"module.exports=1;",new:inputs.length===1?"module.exports=1;":"module.exports=2;"}]})};}}});
 const out=await wf.patchCandidate({runId:"no_effect_preflight",analysis:{diagnosis:{public_statement:"value"},external_hypothesis_review:{json:{verdict:"PASS"}},evidence_registry:{evidence_ids:[]}},repo:f.repo,selectedPaths:["value.js"],task:"repair value"});
 assert.equal(inputs.length,2);assert.equal(checks,1);assert.equal(fs.readdirSync(service.candidates).length,1);
 assert.equal(inputs[1].candidate_validation_feedback.code,"SANDBOX_PATCH_NO_EFFECT");
 assert.equal(out.candidate_verification.status,"FINAL_VALID");
 assert.equal(records.filter(x=>x.type==="candidate_preflight_rejected"&&x.payload.code==="SANDBOX_PATCH_NO_EFFECT").length,1);
 assert.equal(fs.readFileSync(path.join(f.repo,"value.js"),"utf8"),"module.exports=1;\n");
});
test("new test-file creation is sandbox-verifiable while existing oracle edits remain blocked",async t=>{
 const f=fixture(t),candidate=patch.preparePatchCandidate({repo:f.repo,selectedPaths:["new.test.cjs"],task:"add a focused regression test",requestHash:"2".repeat(64),stage:"debug",result:{operations:[{type:"create",path:"new.test.cjs",content:"require('node:assert/strict').equal(1,1);\\n"}]}});
 const lane=createSandboxVerificationLane({jobRoot:path.join(f.root,"jobs"),wait:async({jobId})=>{
   const request=JSON.parse(fs.readFileSync(path.join(f.root,"jobs","jobs",jobId,"request.json")));
   return{schema:"debugai.sandbox-result/v1",job_id:jobId,action:request.action,pass:true,code:0,snapshot:request.source_snapshot,candidate_snapshot:request.candidate_snapshot,candidate_post_execution_snapshot:{status:"PASS",manifest_digest:request.candidate_snapshot?.manifest?.digest},candidate_construction:"MATERIALIZED_VERIFIED",snapshot_qualification:"MATERIALIZED_ENTRIES_MATCH",timed_out:false,isolation:{backend:"sidecar+landlock+seccomp"}};
 }});
 const result=await lane.collectCandidate(candidate);
 assert.equal(result.status,"FINAL_VALID");
 assert.ok(result.checks.some(check=>check.check_type==="UNIT"&&check.status==="PASS"));
});
