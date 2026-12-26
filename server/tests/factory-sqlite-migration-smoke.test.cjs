"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),cp=require("node:child_process");
const {createSandboxVerificationLane}=require("../control/sandbox-verification.js"),{runPreparedSandboxJob}=require("../control/sandbox-runtime.js"),{preparePatchCandidate}=require("../../orchestrator/patch-core.js"),{qualifiedCandidateFailures}=require("../control/sandbox-patch-candidate.js");
const manifest={name:"sqlite-migrations",scripts:{"test:db":"node --test tests/db/contract.test.cjs","test:api":"node --test tests/api/contract.test.cjs"}};
const first="CREATE TABLE item(id INTEGER PRIMARY KEY);\n",second="ALTER TABLE missing ADD COLUMN title TEXT;\n",behavior="require('node:test')('original DB behavioral oracle',()=>{const {DatabaseSync}=require('node:sqlite');const d=new DatabaseSync(':memory:');d.exec('CREATE TABLE independent(n INTEGER); INSERT INTO independent VALUES(2)');require('node:assert/strict').equal(d.prepare('SELECT n FROM independent').get().n,2);d.close();});";
function fixture(t){const root=fs.mkdtempSync(path.join(os.tmpdir(),"sqlite-migrations-")),repo=path.join(root,"repo");t.after(()=>fs.rmSync(root,{recursive:true,force:true}));const original={"package.json":JSON.stringify(manifest),"migrations/sqlite/001_init.sql":first,"migrations/sqlite/002_title.sql":second,"tests/db/contract.test.cjs":behavior,"tests/api/contract.test.cjs":"require('node:test')('unrelated API passes',()=>require('node:assert/strict').equal(new Response('ok').status,200));"};for(const [rel,body] of Object.entries(original)){const file=path.join(repo,rel);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,body);}return{root,repo,original,jobRoot:path.join(root,"jobs")};}
// Actual native Node subprocess on candidate snapshots, test-only synthetic
// OS helper because this local environment lacks native Landlock negotiation.
function lane(f,calls=[],mutate=r=>r){return createSandboxVerificationLane({jobRoot:f.jobRoot,wait:async({jobId})=>{const jobDir=path.join(f.jobRoot,"jobs",jobId);return mutate(runPreparedSandboxJob({jobDir,sandboxCommand:"TEST_ONLY_SYNTHETIC_OS_TRANSPORT",spawnSyncImpl:(_,argv,opts)=>{if(argv[0]==="--probe")return{status:0,stdout:"LANDLOCK_ABI=4"};const i=argv.indexOf("--");assert.equal(argv[i+1],process.execPath);assert.equal(argv.includes("--allow-loopback-tcp"),false);assert.equal(argv.includes("--node-modules"),false);assert.equal(opts.shell,false);const r=cp.spawnSync(argv[i+1],argv.slice(i+2),{...opts,cwd:path.join(jobDir,"repo"),timeout:10000});assert.ok(Number.isInteger(r.status),String(r.error||r.stderr));if(argv[i+2]==="-e")assert.equal(fs.existsSync(path.join(jobDir,"repo","leak.db")),false);calls.push([argv[i+2],r.status]);return r;}}));}});}
function candidate(f,sql){return preparePatchCandidate({repo:f.repo,selectedPaths:["migrations/sqlite/002_title.sql"],task:"correct existing SQLite migration",requestHash:"4".repeat(64),stage:"debug",result:{operations:[{type:"replace",path:"migrations/sqlite/002_title.sql",old:second,new:sql}]}});}
test("actual ordered SQLite migration smoke cannot hide behind unrelated DB/API behavioral pass",async t=>{
 const f=fixture(t),calls=[],l=lane(f,calls),before=await l.collect(f.repo);assert.equal(before.status,"FINAL_INVALID");const failed=before.checks.find(x=>x.domain==="db");assert.equal(failed.node_domain_test_receipt.status,"COMPLETED");assert.equal(failed.sqlite_migration_receipt.status,"FAIL");
 const fixed=await l.collectCandidate(candidate(f,"ALTER TABLE item ADD COLUMN title TEXT;\n"));assert.equal(fixed.status,"FINAL_VALID");const row=fixed.checks.find(x=>x.domain==="db");assert.equal(row.node_domain_test_receipt.status,"COMPLETED");assert.equal(row.sqlite_migration_receipt.status,"COMPLETED");assert.equal(row.sqlite_migration_receipt.executed_paths,2);assert.equal(row.sqlite_migration_postflight,"MATCH");assert.equal(row.domain_original_oracle_integrity,"MATCH");assert.equal(row.semantic_verification,"UNKNOWN");assert.deepEqual(calls,[["--test",0],["-e",1],["--test",0],["--test",0],["-e",0],["--test",0]]);
 for(const [rel,body] of Object.entries(f.original))assert.equal(fs.readFileSync(path.join(f.repo,rel),"utf8"),body);
});
test("actual owner internal SQLite authorizer denies attachment, file functions, pragma and virtual tables",async t=>{
 const f=fixture(t),l=lane(f);
 for(const sql of ["ATTACH DATABASE 'leak.db' AS leak;","VACUUM INTO 'leak.db';","PRAGMA user_version=7;","SELECT load_extension('none');","CREATE VIRTUAL TABLE v USING fts5(x);","SELECT writefile('leak.db','x');","SELECT readfile('package.json');"]){
  const r=await l.collectCandidate(candidate(f,sql));assert.notEqual(r.status,"FINAL_VALID");const row=r.checks.find(x=>x.domain==="db");assert.equal(row.node_domain_test_receipt.status,"COMPLETED");assert.ok(["NOT_CONFIGURED","FAIL"].includes(row.sqlite_migration_receipt.status));if(sql.startsWith("PRAGMA")||sql.startsWith("CREATE VIRTUAL")||sql.startsWith("ATTACH"))assert.equal(row.sqlite_migration_receipt.reason,"SQLITE_MIGRATION_OPERATION_NOT_QUALIFIED");assert.deepEqual(qualifiedCandidateFailures(candidate(f,sql),r),[]);assert.equal(fs.existsSync(path.join(f.repo,"leak.db")),false);
 }
});
test("SQL-only or API-only selected migrations and ambiguous scope never dispatch smoke",async t=>{
 const f=fixture(t),calls=[],l=lane(f,calls);
 fs.writeFileSync(path.join(f.repo,"package.json"),JSON.stringify({...manifest,scripts:{"test:api":manifest.scripts["test:api"]}}));const r=await l.collectCandidate(candidate(f,"ALTER TABLE item ADD COLUMN title TEXT;"));assert.equal(r.status,"NOT_CONFIGURED");assert.equal(r.reason,"CANDIDATE_SQLITE_MIGRATION_SCOPE_NOT_QUALIFIED");assert.deepEqual(calls,[]);
 const original=await l.collect(f.repo);assert.equal(original.status,"NOT_CONFIGURED");assert.deepEqual(calls,[["--test",0]]);assert.ok(original.pending_checks.some(x=>x.reason==="SQLITE_ORIGINAL_DB_ORACLE_NOT_CONFIGURED"));
 fs.writeFileSync(path.join(f.repo,"package.json"),JSON.stringify(manifest));fs.writeFileSync(path.join(f.repo,"migrations/sqlite/004_gap.sql"),"SELECT 1;");const bad=await l.collect(f.repo);assert.equal(bad.status,"NOT_CONFIGURED");assert.equal(bad.checks.find(x=>x.domain==="db").sqlite_migration_receipt.reason,"SQLITE_MIGRATION_SCOPE_NOT_QUALIFIED");assert.ok(calls.every(x=>x[0]!=="-e"));fs.unlinkSync(path.join(f.repo,"migrations/sqlite/004_gap.sql"));fs.symlinkSync("002_title.sql",path.join(f.repo,"migrations/sqlite/003_link.sql"));const linked=await l.collectCandidate(candidate(f,"ALTER TABLE item ADD COLUMN title TEXT;"));assert.equal(linked.status,"NOT_CONFIGURED");assert.ok(calls.every(x=>x[0]!=="-e"));
});
test("actual original DB test mutation after successful smoke cannot pass migration postflight",async t=>{
 const f=fixture(t);fs.writeFileSync(path.join(f.repo,"tests/db/contract.test.cjs"),behavior+"\nrequire('node:test')('candidate migration changed after smoke',()=>require('node:fs').appendFileSync('migrations/sqlite/002_title.sql','\\n'));");
 const r=await lane(f).collectCandidate(candidate(f,"ALTER TABLE item ADD COLUMN title TEXT;")),row=r.checks.find(x=>x.domain==="db");assert.equal(r.status,"FINAL_INVALID");assert.equal(row.node_domain_test_receipt.status,"COMPLETED");assert.equal(row.sqlite_migration_postflight,"MISMATCH");assert.equal(row.sqlite_migration_receipt.status,"NOT_VERIFIED");assert.equal(row.domain_original_oracle_integrity,"MATCH");assert.deepEqual(qualifiedCandidateFailures(candidate(f,"ALTER TABLE item ADD COLUMN title TEXT;"),r),[]);assert.equal(fs.readFileSync(path.join(f.repo,"migrations/sqlite/002_title.sql"),"utf8"),second);
});
test("unqualified SQLite smoke and genuine original DB assertion failure cannot qualify a repair",async t=>{
 const f=fixture(t);fs.writeFileSync(path.join(f.repo,"tests/db/contract.test.cjs"),"require('node:test')('original DB fails',()=>require('node:assert/strict').equal(1,2));");const c=candidate(f,"PRAGMA user_version=7;");
 const r=await lane(f).collectCandidate(c),row=r.checks.find(x=>x.domain==="db");assert.equal(r.status,"FINAL_INVALID");assert.equal(row.domain_behavior_status,"FAIL");assert.equal(row.sqlite_migration_receipt.status,"NOT_CONFIGURED");assert.equal(row.node_domain_test_receipt.fail,1);assert.deepEqual(qualifiedCandidateFailures(c,r),[]);
 const goodSmoke=candidate(f,"ALTER TABLE item ADD COLUMN title TEXT;"),good=await lane(f).collectCandidate(goodSmoke);assert.equal(good.status,"FINAL_INVALID");assert.equal(good.checks.find(x=>x.domain==="db").sqlite_migration_receipt.status,"COMPLETED");assert.equal(qualifiedCandidateFailures(goodSmoke,good).length,1);
 const stale=structuredClone(good);delete stale.checks.find(x=>x.domain==="db").sqlite_migration_receipt;assert.deepEqual(qualifiedCandidateFailures(goodSmoke,stale),[]);
});
test("missing or forged migration receipt, mode, hash or postflight cannot pass independent original DB green",async t=>{
 const f=fixture(t);fs.chmodSync(path.join(f.repo,"migrations/sqlite/001_init.sql"),0o755);
 const c=candidate(f,"ALTER TABLE item ADD COLUMN title TEXT;"),ok=await lane(f).collectCandidate(c);assert.equal(ok.status,"FINAL_VALID");assert.equal(ok.checks.find(x=>x.domain==="db").sqlite_migration_receipt.files[0].executable_mode,0o111);
 for(const tamper of [r=>delete r.sqlite_migration_receipt,r=>delete r.sqlite_migration_postflight,r=>r.sqlite_migration_receipt.script_sha256="0".repeat(64),r=>r.sqlite_migration_receipt.files[0].sha256="0".repeat(64),r=>r.sqlite_migration_receipt.files[0].executable_mode=0]){
  const r=await lane(f,[],x=>{if(x.action==="package.test.db")tamper(x);return x;}).collectCandidate(c);assert.equal(r.status,"FINAL_INVALID");assert.equal(r.checks.find(x=>x.domain==="db").sqlite_migration_receipt.status,"NOT_VERIFIED");
 }
});
test("generic SQL, missing SQLite chain, empty chain and broken symlink parent remain pending without smoke",async t=>{
 const f=fixture(t),calls=[],l=lane(f,calls);fs.rmSync(path.join(f.repo,"migrations/sqlite"),{recursive:true});fs.writeFileSync(path.join(f.repo,"migrations/plain.sql"),"SELECT 1;");
 const c=preparePatchCandidate({repo:f.repo,selectedPaths:["migrations/plain.sql"],task:"generic SQL not explicitly SQLite",requestHash:"7".repeat(64),stage:"debug",result:{operations:[{type:"replace",path:"migrations/plain.sql",old:"SELECT 1;",new:"SELECT 2;"}]}});assert.equal((await l.collectCandidate(c)).status,"NOT_CONFIGURED");assert.deepEqual(calls,[]);
 fs.mkdirSync(path.join(f.repo,"migrations/sqlite"));assert.equal((await l.collect(f.repo)).status,"NOT_CONFIGURED");assert.ok(calls.every(x=>x[0]!=="-e"));
 fs.rmSync(path.join(f.repo,"migrations"),{recursive:true});fs.symlinkSync("missing-migrations",path.join(f.repo,"migrations"));assert.equal((await l.collect(f.repo)).status,"NOT_CONFIGURED");assert.ok(calls.every(x=>x[0]!=="-e"));
});
test("typed exact selected SQL execution failure qualifies only same-file candidate repair, no behavior exit conflation",async t=>{
 const f=fixture(t),calls=[],l=lane(f,calls),rel="migrations/sqlite/002_title.sql",hash=require("node:crypto").createHash("sha256").update(second).digest("hex");
 const packet=require("../control/runtime-packets.js").makePatchPacket({runId:"sqlite-refix-fixture",diagnosisRef:"diag",repositoryRevision:"fixture-revision",paths:[rel],preconditionHashes:{[rel]:hash}});
 const make=sql=>preparePatchCandidate({repo:f.repo,selectedPaths:[rel],task:"correct existing SQLite migration",requestHash:"4".repeat(64),stage:"debug",requirementBinding:packet,result:{operations:[{type:"replace",path:rel,old:second,new:sql}]}});
 const bad=make("ALTER TABLE wrong ADD COLUMN title TEXT;\n"),failed=await l.collectCandidate(bad);assert.equal(failed.status,"FINAL_INVALID");const row=failed.checks.find(x=>x.domain==="db");assert.equal(row.exit_code,0);assert.equal(row.sqlite_migration_receipt.process_exit_code,1);
 const q=qualifiedCandidateFailures(bad,failed);assert.equal(q.length,1);assert.equal(q[0].sqlite_migration_refix.failed_path,rel);assert.equal(q[0].exit_code,0);assert.equal(q[0].sqlite_migration_receipt.process_exit_code,1);
 const beforeCalls=calls.length;assert.deepEqual(qualifiedCandidateFailures(bad,failed),q);assert.equal(calls.length,beforeCalls);
 const fixed=make("ALTER TABLE item ADD COLUMN title TEXT;\n");assert.deepEqual(qualifiedCandidateFailures(fixed,failed),[]);assert.equal((await l.collectCandidate(fixed)).status,"FINAL_VALID");
 assert.equal(fs.readFileSync(path.join(f.repo,rel),"utf8"),second);
});
function sqlPacketCandidate(f,sql,{paths=["migrations/sqlite/002_title.sql"],packet=true}={}){
 const rel="migrations/sqlite/002_title.sql",hash=require("node:crypto").createHash("sha256").update(second).digest("hex"),binding=packet?require("../control/runtime-packets.js").makePatchPacket({runId:"sqlite-refix-control",diagnosisRef:"diag",repositoryRevision:"fixture-revision",paths,preconditionHashes:{[rel]:hash}}):undefined;
 return preparePatchCandidate({repo:f.repo,selectedPaths:paths,task:"correct one existing SQLite migration",requestHash:"6".repeat(64),stage:"debug",requirementBinding:binding,result:{operations:[{type:"replace",path:rel,old:second,new:sql}]}});
}
test("typed smoke refix rejects nonselected earlier failure, wider/missing packet, unknown/denied/transaction and original DB failure",async t=>{
 const f=fixture(t),l=lane(f),goodSql="ALTER TABLE item ADD COLUMN title TEXT;\n",badSql="ALTER TABLE wrong ADD COLUMN title TEXT;\n";
 fs.writeFileSync(path.join(f.repo,"migrations/sqlite/001_init.sql"),"CREATE TABL item(id INTEGER);");const early=sqlPacketCandidate(f,goodSql),earlyResult=await l.collectCandidate(early);assert.equal(earlyResult.checks.find(x=>x.domain==="db").sqlite_migration_receipt.failure.path,"migrations/sqlite/001_init.sql");assert.deepEqual(qualifiedCandidateFailures(early,earlyResult),[]);fs.writeFileSync(path.join(f.repo,"migrations/sqlite/001_init.sql"),first);
 for(const options of [{paths:["migrations/sqlite/001_init.sql","migrations/sqlite/002_title.sql"]},{packet:false}]){const c=sqlPacketCandidate(f,badSql,options),r=await l.collectCandidate(c);assert.deepEqual(qualifiedCandidateFailures(c,r),[]);}
 for(const sql of ["SELECT writefile('leak.db','x');","ATTACH DATABASE 'leak.db' AS leak;","BEGIN;","CREATE TABLE child(id INTEGER REFERENCES item); INSERT INTO child VALUES(999);"]){const c=sqlPacketCandidate(f,sql),r=await l.collectCandidate(c);assert.notEqual(r.status,"FINAL_VALID");assert.deepEqual(qualifiedCandidateFailures(c,r),[]);}
 fs.writeFileSync(path.join(f.repo,"tests/db/contract.test.cjs"),"require('node:test')('original DB fails',()=>require('node:assert/strict').equal(1,2));");const c=sqlPacketCandidate(f,badSql),r=await l.collectCandidate(c);assert.equal(r.checks.find(x=>x.domain==="db").domain_behavior_status,"FAIL");assert.deepEqual(qualifiedCandidateFailures(c,r),[]);
});
test("typed smoke repair full snapshot postflight denies actual side effect even if migration and original DB oracle unchanged",async t=>{
 const f=fixture(t);fs.writeFileSync(path.join(f.repo,"tests/db/contract.test.cjs"),behavior+"\nrequire('node:test')('writes unrelated file',()=>require('node:fs').writeFileSync('side-effect.txt','x'));");
 const c=sqlPacketCandidate(f,"ALTER TABLE wrong ADD COLUMN title TEXT;"),r=await lane(f).collectCandidate(c),row=r.checks.find(x=>x.domain==="db");assert.equal(row.status,"FAIL");assert.equal(row.sqlite_migration_receipt.failure.kind,"SQLITE_MISSING_TABLE");assert.equal(row.sqlite_migration_postflight,"MATCH");assert.equal(row.domain_original_oracle_integrity,"MATCH");assert.equal(row.sqlite_migration_repair_snapshot_postflight,"MISMATCH");assert.deepEqual(qualifiedCandidateFailures(c,r),[]);assert.equal(fs.existsSync(path.join(f.repo,"side-effect.txt")),false);
});
test("typed smoke raw report, path/count, snapshot mode/hash and packet-selected scope cannot be forged",async t=>{
 const f=fixture(t),c=sqlPacketCandidate(f,"CREATE TABL x(n INTEGER);"),r=await lane(f).collectCandidate(c),q=qualifiedCandidateFailures(c,r),gate=require("../control/sandbox-patch-candidate.js").sqliteRefixScopeAllowed,rel=c.files[0];
 assert.equal(q.length,1);assert.equal(q[0].sqlite_migration_refix.kind,"SQLITE_SYNTAX_ERROR");assert.equal(gate(q,[rel],c.requirement_binding),true);assert.equal(gate(q,[rel,"other.sql"],c.requirement_binding),false);assert.equal(gate(q,["other.sql"],c.requirement_binding),false);assert.equal(gate(q,[rel],{payload:{paths:[rel,"other.sql"]}}),false);
 for(const mutate of [
  x=>delete x.sqlite_migration_receipt.failure_report,
  x=>x.sqlite_migration_receipt.failure_report_sha256="0".repeat(64),
  x=>x.sqlite_migration_receipt.failure.path="migrations/sqlite/001_init.sql",
  x=>x.sqlite_migration_receipt.executed_paths=2,
  x=>x.sqlite_migration_receipt.process_exit_code=78,
  x=>x.sqlite_migration_receipt.reason="SQLITE_MIGRATION_INTEGRITY_FAILED",
  x=>x.sqlite_migration_receipt.files[0].executable_mode=0o111,
  x=>x.sqlite_migration_receipt.files[1].sha256="0".repeat(64),
  x=>x.sqlite_migration_receipt.script_sha256="0".repeat(64),
  x=>x.sqlite_migration_repair_snapshot_postflight="MISMATCH",
  x=>delete x.sqlite_migration_postflight,
  x=>x.candidate_manifest_digest="0".repeat(64),
  x=>x.sqlite_migration_snapshot_binding.binding_digest="0".repeat(64),
  x=>x.sqlite_migration_snapshot_binding.changed_paths[0].after_sha256="0".repeat(64),
  x=>x.sqlite_migration_snapshot_binding.required_paths=[],
  x=>x.stdout="TAP truncated"
 ]){const copy=structuredClone(r);mutate(copy.checks.find(x=>x.domain==="db"));assert.deepEqual(qualifiedCandidateFailures(c,copy),[]);}
 const copy=structuredClone(r);copy.pending_checks=[{name:"not_run",status:"NOT_RUN"}];assert.deepEqual(qualifiedCandidateFailures(c,copy),[]);
 fs.chmodSync(path.join(f.repo,"migrations/sqlite/001_init.sql"),0o755);assert.deepEqual(qualifiedCandidateFailures(c,r),[]);
});
