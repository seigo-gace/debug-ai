"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),cp=require("node:child_process");
const {RepoPolicy}=require("../repo-policy.js");
const {createReadOnlyToolRuntime,assertToolResultIntegrity}=require("../control/read-only-tool-runtime-base.js");
const {configuredChecks,createSandboxVerificationLane}=require("../control/sandbox-verification.js");
const {resolveAction,runPreparedSandboxJob,prepareSandboxJob}=require("../control/sandbox-runtime.js");
const {preparePatchCandidate}=require("../../orchestrator/patch-core.js");
const {domainTestReceipt}=require("../../orchestrator/node-domain-verification.js");
const {operationKind}=require("../../orchestrator/effect-ledger.js");
const manifest={name:"domain-fixture",scripts:{"test:api":"node --test tests/api/handler.test.cjs","test:db":"node --test tests/db/transaction.test.cjs"}};
const source=`const {DatabaseSync}=require('node:sqlite');
function open(){const db=new DatabaseSync(':memory:');db.exec('CREATE TABLE items(name TEXT)');return db;}
function create(db,name){db.exec('BEGIN');try{db.prepare('INSERT INTO items VALUES (?)').run(name);if(name==='reject')throw Error('rejected');db.exec('COMMIT');}catch(e){db.exec('COMMIT');throw e;}}
async function handle(req,db){const {name}=await req.json();try{create(db,name);return new Response(JSON.stringify({name}),{status:200,headers:{'content-type':'application/json'}});}catch(e){return new Response(JSON.stringify({error:e.message}),{status:400});}}
module.exports={open,create,handle};`;
function fixture(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"factory-domain-")),repo=path.join(root,"repo");t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 for(const dir of ["src","tests/api","tests/db",".git"])fs.mkdirSync(path.join(repo,dir),{recursive:true});
 fs.writeFileSync(path.join(repo,"package.json"),JSON.stringify(manifest));fs.writeFileSync(path.join(repo,"src/service.cjs"),source);
 fs.writeFileSync(path.join(repo,"tests/api/handler.test.cjs"),`const test=require('node:test'),assert=require('node:assert/strict'),{open,handle}=require('../../src/service.cjs');
 test('in-process HTTP contract create status and JSON',async()=>{const db=open();try{const result=await handle(new Request('http://fixture.invalid/items',{method:'POST',body:JSON.stringify({name:'example'})}),db);assert.equal(result.status,201);assert.equal(result.headers.get('content-type'),'application/json');assert.deepEqual(await result.json(),{name:'example'});}finally{db.close()}});`);
 fs.writeFileSync(path.join(repo,"tests/db/transaction.test.cjs"),`const test=require('node:test'),assert=require('node:assert/strict'),{open,create}=require('../../src/service.cjs');
 test('local in-memory SQLite transaction rollback',()=>{const db=open();try{create(db,'valid');assert.throws(()=>create(db,'reject'),/rejected/);assert.deepEqual(db.prepare('SELECT name FROM items ORDER BY name').all().map(x=>x.name),['valid']);}finally{db.close()}});`);
 return{root,repo,jobRoot:path.join(root,"jobs")};
}
// Actual pinned Node tests on copied/staged snapshots through actual sidecar
// job preparation/result bindings. This replaces ONLY the OS helper for the
// fixture, so these are synthetic isolation receipts, not real Landlock proof.
function fixtureLane(f,actions){return createSandboxVerificationLane({jobRoot:f.jobRoot,wait:async({jobId})=>{
 const jobDir=path.join(f.jobRoot,"jobs",jobId),request=JSON.parse(fs.readFileSync(path.join(jobDir,"request.json"))),snapshot=path.join(jobDir,"repo");
 const result=runPreparedSandboxJob({jobDir,sandboxCommand:"TEST_ONLY_SYNTHETIC_OS_TRANSPORT",spawnSyncImpl:(_,argv,opts)=>{
  if(argv[0]==="--probe")return {status:0,stdout:"LANDLOCK_ABI=4"};
  const index=argv.indexOf("--");assert.ok(index>=0);assert.equal(argv.includes("--allow-loopback-tcp"),false);assert.equal(argv.includes("--node-modules"),false);
  assert.equal(argv[index+1],process.execPath);assert.equal(opts.shell,false);
  const r=cp.spawnSync(argv[index+1],argv.slice(index+2),{cwd:snapshot,encoding:"utf8",timeout:10000,shell:false,env:opts.env});
  assert.ok(Number.isInteger(r.status),String(r.error||r.stderr));actions.push({action:request.action,code:r.status,command:argv.slice(index+1)});return r;
 }});
 return result;
}});}

test("authorized existing Tool discovers API/DB tests; actual red/green snapshot verification uses fixed actions",async t=>{
 const f=fixture(t),runtime=createReadOnlyToolRuntime({repo:f.repo,repoPolicy:new RepoPolicy({workspaceRoot:f.root})});
 const inv=await runtime.execute({role:"code_scout",selectedSkillIds:["evidence-pack-builder"],tool:"test.inventory"});
 assertToolResultIntegrity(inv);assert.deepEqual(inv.data.checks.filter(x=>x.configured).map(x=>x.name),["test:api","test:db"]);
 assert.equal(inv.data.checks.find(x=>x.name==="test:api").execution,"NOT_EXECUTED");
 await assert.rejects(()=>runtime.execute({role:"code_scout",selectedSkillIds:["failure-scope-reduction"],tool:"test.inventory"}),/TOOL_NOT_IN_SELECTED_SKILLS/);
 const actions=[],lane=fixtureLane(f,actions),baseline=await lane.collect(f.repo);
 assert.equal(baseline.status,"FINAL_INVALID");assert.deepEqual(baseline.checks.map(x=>x.status),["FAIL","FAIL"]);
 const patch=preparePatchCandidate({repo:f.repo,selectedPaths:["src/service.cjs"],task:"correct create response and txn rollback",requestHash:"8".repeat(64),stage:"debug",result:{operations:[{type:"replace",path:"src/service.cjs",old:"catch(e){db.exec('COMMIT');throw e;}",new:"catch(e){db.exec('ROLLBACK');throw e;}"},{type:"replace",path:"src/service.cjs",old:"status:200,headers",new:"status:201,headers"}]}});
 const corrected=await lane.collectCandidate(patch);assert.equal(corrected.status,"FINAL_VALID");
 assert.deepEqual(corrected.checks.map(c=>c.status),["PASS","PASS","PASS"]);
 assert.deepEqual(actions.map(x=>x.action),["package.test.api","package.test.db","node.check","package.test.api","package.test.db"]);
 for(const row of corrected.checks.filter(x=>x.node_domain_test_receipt)){
  assert.equal(row.node_domain_test_receipt.status,"COMPLETED");assert.equal(row.node_domain_test_receipt.pass,1);assert.equal(row.semantic_verification,"UNKNOWN");
  assert.equal(row.sandbox.network,"LANDLOCK_TCP_DENY+SECCOMP_SOCKET_DENY");assert.equal(row.candidate_manifest_digest,corrected.checks[0].candidate_manifest_digest);
 }
 assert.equal(fs.readFileSync(path.join(f.repo,"src/service.cjs"),"utf8"),source);
 assert.equal(operationKind("package.test.api"),"SANDBOX_EXECUTION");assert.equal(operationKind("package.test.db"),"SANDBOX_EXECUTION");
});
test("fixed domain declaration refuses shell, unknown args, traversal, dependencies and symlinks",async t=>{
 const f=fixture(t);assert.throws(()=>resolveAction(f.repo,"package.test.api",{command:"node forbidden"}),/SANDBOX_DOMAIN_ACTION_ARGS_INVALID/);
 for(const value of ["node --test tests/api/handler.test.cjs && echo yes","node --test tests/api/../db/transaction.test.cjs","node --test tests/api/*.test.cjs","node --test tests/api/handler.test.cjs --test-only","node --test /tmp/x.test.cjs"]){
  fs.writeFileSync(path.join(f.repo,"package.json"),JSON.stringify({...manifest,scripts:{"test:api":value}}));assert.deepEqual(configuredChecks(f.repo),[]);
  assert.throws(()=>resolveAction(f.repo,"package.test.api",{}),/SANDBOX_DOMAIN_TEST_NOT_QUALIFIED/);
  const result=await createSandboxVerificationLane({prepare:()=>assert.fail("unqualified must not dispatch")}).collect(f.repo);
  assert.equal(result.status,"NOT_CONFIGURED");assert.equal(result.pending_checks[0].status,"NOT_RUN");
 }
 fs.writeFileSync(path.join(f.repo,"package.json"),JSON.stringify({...manifest,dependencies:{unsafe:"1.0.0"}}));assert.deepEqual(configuredChecks(f.repo),[]);
 fs.writeFileSync(path.join(f.repo,"package.json"),JSON.stringify(manifest));
 fs.unlinkSync(path.join(f.repo,"tests/api/handler.test.cjs"));fs.symlinkSync("../db/transaction.test.cjs",path.join(f.repo,"tests/api/handler.test.cjs"));
 assert.deepEqual(configuredChecks(f.repo).map(x=>x.action),["package.test.db"]);
 assert.throws(()=>prepareSandboxJob({sourceRepo:f.repo,jobRoot:f.jobRoot,action:"package.test.api"}),/SANDBOX_DOMAIN_TEST_NOT_QUALIFIED/);
});
test("empty-file process exit, all-skipped and truncated output never count as actual domain test pass",t=>{
 const f=fixture(t),file=path.join(f.repo,"tests/api/handler.test.cjs");
 for(const content of ["process.exit(0);","const test=require('node:test');test.skip('skipped',()=>{});","// no tests\n"]){
  fs.writeFileSync(file,content);const action=resolveAction(f.repo,"package.test.api",{}),r=cp.spawnSync(action.command,action.args,{cwd:f.repo,encoding:"utf8",shell:false});
  assert.equal(r.status,0);assert.notEqual(domainTestReceipt(r.stdout,["tests/api/handler.test.cjs"]).status,"COMPLETED");
 }
 assert.notEqual(domainTestReceipt("# tests 1\n# pass 1\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0",["tests/api/handler.test.cjs"]).status,"COMPLETED");
});
test("domain test oracle edits never execute; mismatch command/network receipts rejected",async t=>{
 const f=fixture(t);const old=fs.readFileSync(path.join(f.repo,"tests/db/transaction.test.cjs"),"utf8");
 const patch=preparePatchCandidate({repo:f.repo,selectedPaths:["tests/db/transaction.test.cjs"],task:"alter oracle",requestHash:"7".repeat(64),stage:"debug",result:{operations:[{type:"replace",path:"tests/db/transaction.test.cjs",old,new:"process.exit(0);"}]}});
 const lane=createSandboxVerificationLane({jobRoot:f.jobRoot,wait:()=>assert.fail("oracle change may not run")});
 assert.equal((await lane.collectCandidate(patch)).reason,"CANDIDATE_ORACLE_CHANGE_NOT_QUALIFIED");
 for(const drift of ["command","network"]){
  const other=createSandboxVerificationLane({jobRoot:f.jobRoot,wait:async({jobId})=>{
   const r=JSON.parse(fs.readFileSync(path.join(f.jobRoot,"jobs",jobId,"request.json")));return {schema:"debugai.sandbox-result/v1",job_id:jobId,action:r.action,code:0,pass:true,timed_out:false,snapshot:r.source_snapshot,snapshot_qualification:"MATERIALIZED_ENTRIES_MATCH",command:drift==="command"?"wrong":"node --test --test-reporter=tap tests/api/handler.test.cjs",isolation:{backend:"sidecar+landlock+seccomp",network:drift==="network"?"BAD":"LANDLOCK_TCP_DENY+SECCOMP_SOCKET_DENY"}};
  }});await assert.rejects(()=>other.collect(f.repo),/SANDBOX_READ_ONLY_RESULT_BINDING_INVALID/);
 }
});
