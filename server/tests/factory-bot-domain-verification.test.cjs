"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),cp=require("node:child_process");
const {RepoPolicy}=require("../repo-policy.js");
const {createReadOnlyToolRuntime,assertToolResultIntegrity}=require("../control/read-only-tool-runtime-base.js");
const {configuredChecks,createSandboxVerificationLane}=require("../control/sandbox-verification.js");
const {resolveAction,runPreparedSandboxJob,prepareSandboxJob}=require("../control/sandbox-runtime.js");
const {preparePatchCandidate}=require("../../orchestrator/patch-core.js");
const {operationKind,makeIntentRecord,makeDispatchAuthorizedRecord,decideInterruptedEffect}=require("../../orchestrator/effect-ledger.js");
const {contentHash}=require("../../orchestrator/durable-contracts.js");

const manifest={name:"bot-fixture",scripts:{"test:bot":"node --test tests/bot/update.test.cjs"}};
const source=`function createHandler({authorized,seen,reply}) {
 return async function handle(update) {
  if(!authorized.has(update.userId))return "FORBIDDEN";
  if(seen.has(update.id))return "DUPLICATE";
  if(update.text!=="/status")return "UNKNOWN";
  await reply({chatId:update.chatId,text:"Ready"});
  return "REPLIED";
 };
}
module.exports={createHandler};`;
const oracle=`const test=require('node:test'),assert=require('node:assert/strict'),{createHandler}=require('../../src/bot.cjs');
test('authorized status update and retry produce exactly one local reply',async()=>{
 const replies=[],seen=new Set(),handle=createHandler({authorized:new Set([7]),seen,reply:async r=>replies.push(r)});
 const u={id:19,userId:7,chatId:8,text:'/status'};
 assert.equal(await handle(u),'REPLIED');assert.equal(await handle(u),'DUPLICATE');
 assert.deepEqual(replies,[{chatId:8,text:'Ready'}]);
});
test('unauthorized and unknown updates never reply',async()=>{
 const replies=[],handle=createHandler({authorized:new Set([7]),seen:new Set(),reply:async r=>replies.push(r)});
 assert.equal(await handle({id:17,userId:99,chatId:8,text:'/status'}),'FORBIDDEN');
 assert.equal(await handle({id:18,userId:7,chatId:8,text:'/other'}),'UNKNOWN');
 assert.deepEqual(replies,[]);
});`;
function fixture(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"factory-bot-")),repo=path.join(root,"repo");t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 for(const dir of ["src","tests/bot",".git"])fs.mkdirSync(path.join(repo,dir),{recursive:true});
 fs.writeFileSync(path.join(repo,"package.json"),JSON.stringify(manifest));fs.writeFileSync(path.join(repo,"src/bot.cjs"),source);fs.writeFileSync(path.join(repo,"tests/bot/update.test.cjs"),oracle);
 return{root,repo,jobRoot:path.join(root,"jobs")};
}
// Run real pinned Node against snapshot through existing Sidecar job preparation
// and result binding. Replace OS helper only; network isolation identity fixture,
// not actual Landlock/host or external Bot access.
function laneFor(f,actions){return createSandboxVerificationLane({jobRoot:f.jobRoot,wait:async({jobId})=>{
 const jobDir=path.join(f.jobRoot,"jobs",jobId),request=JSON.parse(fs.readFileSync(path.join(jobDir,"request.json"))),snapshot=path.join(jobDir,"repo");
 return runPreparedSandboxJob({jobDir,sandboxCommand:"TEST_ONLY_SYNTHETIC_OS_TRANSPORT",spawnSyncImpl:(_,argv,opts)=>{
  if(argv[0]==="--probe")return {status:0,stdout:"LANDLOCK_ABI=4"};
  const i=argv.indexOf("--");assert.ok(i>=0);assert.equal(argv.includes("--allow-loopback-tcp"),false);assert.equal(argv.includes("--node-modules"),false);
  assert.equal(argv[i+1],process.execPath);assert.equal(opts.shell,false);
  const r=cp.spawnSync(argv[i+1],argv.slice(i+2),{cwd:snapshot,encoding:"utf8",timeout:10000,shell:false,env:opts.env});
  assert.ok(Number.isInteger(r.status),String(r.error||r.stderr));actions.push({action:request.action,code:r.status,command:argv.slice(i+1)});return r;
 }});
}});}
test("Bot equipment inventory selects existing authorized test; actual negative baseline and corrected isolated candidate verify",async t=>{
 const f=fixture(t),runtime=createReadOnlyToolRuntime({repo:f.repo,repoPolicy:new RepoPolicy({workspaceRoot:f.root})});
 const inv=await runtime.execute({role:"code_scout",selectedSkillIds:["evidence-pack-builder"],tool:"test.inventory"});
 assertToolResultIntegrity(inv);const item=inv.data.checks.find(c=>c.name==="test:bot");assert.ok(item,"Bot test must be discoverable from its declared exact spec");assert.equal(item.configured,true);assert.equal(item.execution,"NOT_EXECUTED");
 await assert.rejects(()=>runtime.execute({role:"code_scout",selectedSkillIds:["failure-scope-reduction"],tool:"test.inventory"}),/TOOL_NOT_IN_SELECTED_SKILLS/);
 assert.equal(operationKind("package.test.bot"),"SANDBOX_EXECUTION");
 const intent=makeIntentRecord({run_id:"run_bot_fixture",role_execution_id:"roleexec_bot",work_unit_id:"verify.bot",operation_name:"package.test.bot",tool_contract_version:"node-domain/v1",arguments:{},input_binding_digest:contentHash({task:"verify bot"}),repo_snapshot_id:"fixture_snapshot",verification_environment_digest:"fixture_env",producing_attempt_id:"attempt_bot"});
 const authorized=makeDispatchAuthorizedRecord({intentRecord:intent,producing_attempt_id:"attempt_bot"});
 assert.deepEqual(decideInterruptedEffect(authorized),{action:"RECONCILE_OR_REDISPATCH"});
 const actions=[],lane=laneFor(f,actions),baseline=await lane.collect(f.repo);
 assert.equal(baseline.status,"FINAL_INVALID");assert.equal(baseline.checks[0].node_domain_test_receipt.fail,1);assert.equal(baseline.checks[0].node_domain_test_receipt.pass,1);
 const candidate=preparePatchCandidate({repo:f.repo,selectedPaths:["src/bot.cjs"],task:"prevent duplicate Bot reply on retried update",requestHash:"8".repeat(64),stage:"debug",result:{operations:[{type:"replace",path:"src/bot.cjs",old:'await reply({chatId:update.chatId,text:"Ready"});',new:'await reply({chatId:update.chatId,text:"Ready"});\n  seen.add(update.id);'}]}});
 const result=await lane.collectCandidate(candidate);
 assert.equal(result.status,"FINAL_VALID");assert.equal(result.patch_candidate_id,candidate.id);assert.equal(result.patch_candidate_hash,candidate.candidate_hash);
 assert.deepEqual(actions.map(c=>[c.action,c.code]),[["package.test.bot",1],["node.check",0],["package.test.bot",0]]);
 const check=result.checks.find(c=>c.domain==="bot");assert.equal(check.node_domain_test_receipt.status,"COMPLETED");assert.equal(check.node_domain_test_receipt.pass,2);assert.equal(check.semantic_verification,"UNKNOWN");
 assert.equal(check.candidate_manifest_digest,result.checks[0].candidate_manifest_digest);assert.equal(check.sandbox.network,"LANDLOCK_TCP_DENY+SECCOMP_SOCKET_DENY");
 assert.equal(fs.readFileSync(path.join(f.repo,"src/bot.cjs"),"utf8"),source);assert.equal(fs.readFileSync(path.join(f.repo,"tests/bot/update.test.cjs"),"utf8"),oracle);
});
test("Bot declarations are exact fixed domain only; edits and non-admitted network or shell are rejected",async t=>{
 const f=fixture(t);assert.throws(()=>resolveAction(f.repo,"package.test.bot",{command:"node forbidden"}),/SANDBOX_DOMAIN_ACTION_ARGS_INVALID/);
 for(const declaration of ["node --test tests/bot/update.test.cjs && echo yes","node --test tests/bot/../bot/update.test.cjs","node --test tests/bot/*.test.cjs","node --test tests/bot/update.test.cjs --test-only","node --test tests/api/update.test.cjs"]){
  fs.writeFileSync(path.join(f.repo,"package.json"),JSON.stringify({...manifest,scripts:{"test:bot":declaration}}));assert.deepEqual(configuredChecks(f.repo),[]);
  assert.throws(()=>resolveAction(f.repo,"package.test.bot",{}),/SANDBOX_DOMAIN_TEST_NOT_QUALIFIED/);
  const result=await createSandboxVerificationLane({prepare:()=>assert.fail("unsafe declaration must not dispatch")}).collect(f.repo);assert.equal(result.status,"NOT_CONFIGURED");assert.equal(result.pending_checks[0].status,"NOT_RUN");
 }
 fs.writeFileSync(path.join(f.repo,"package.json"),JSON.stringify({...manifest,dependencies:{unqualified:"1.0.0"}}));assert.deepEqual(configuredChecks(f.repo),[]);
 fs.writeFileSync(path.join(f.repo,"package.json"),JSON.stringify(manifest));
 const oracleEdit=preparePatchCandidate({repo:f.repo,selectedPaths:["tests/bot/update.test.cjs"],task:"weaken tests",requestHash:"7".repeat(64),stage:"debug",result:{operations:[{type:"replace",path:"tests/bot/update.test.cjs",old:oracle,new:"process.exit(0);"}]}});
 assert.equal((await createSandboxVerificationLane({prepare:()=>assert.fail("oracle must not dispatch")}).collectCandidate(oracleEdit)).reason,"CANDIDATE_ORACLE_CHANGE_NOT_QUALIFIED");
 const wrongNetwork=createSandboxVerificationLane({jobRoot:f.jobRoot,wait:async({jobId})=>{
  const req=JSON.parse(fs.readFileSync(path.join(f.jobRoot,"jobs",jobId,"request.json")));
  return {schema:"debugai.sandbox-result/v1",job_id:jobId,action:req.action,code:0,pass:true,timed_out:false,snapshot:req.source_snapshot,snapshot_qualification:"MATERIALIZED_ENTRIES_MATCH",command:"node --test --test-reporter=tap tests/bot/update.test.cjs",isolation:{backend:"sidecar+landlock+seccomp",network:"UNQUALIFIED"}};
 }});
 await assert.rejects(()=>wrongNetwork.collect(f.repo),/SANDBOX_READ_ONLY_RESULT_BINDING_INVALID/);
 fs.unlinkSync(path.join(f.repo,"tests/bot/update.test.cjs"));fs.symlinkSync("../../src/bot.cjs",path.join(f.repo,"tests/bot/update.test.cjs"));assert.deepEqual(configuredChecks(f.repo),[]);
 assert.throws(()=>prepareSandboxJob({sourceRepo:f.repo,jobRoot:f.jobRoot,action:"package.test.bot"}),/SANDBOX_DOMAIN_TEST_NOT_QUALIFIED/);
});
