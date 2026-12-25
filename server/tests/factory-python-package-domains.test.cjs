"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),cp=require("node:child_process");
const {createSandboxVerificationLane}=require("../control/sandbox-verification.js"),{runPreparedSandboxJob,resolveAction}=require("../control/sandbox-runtime.js"),{qualifiedCandidateFailures}=require("../control/sandbox-patch-candidate.js"),{preparePatchCandidate}=require("../../orchestrator/patch-core.js"),{testInventory}=require("../control/read-only-tool-runtime-base.js");
const source="def value():\n    return 1\n";
const api="import unittest\nfrom urllib.parse import parse_qs\nfrom value import value\nclass Api(unittest.TestCase):\n def test_query(self): self.assertEqual(parse_qs('answer='+str(value()))['answer'],['2'])\n";
const db="import sqlite3,unittest\nfrom value import value\nclass Db(unittest.TestCase):\n def test_value(self):\n  with sqlite3.connect(':memory:') as con:\n   con.execute('create table t(n integer)')\n   con.execute('insert into t values(?)',(value(),))\n   self.assertEqual(con.execute('select n from t').fetchone()[0],2)\n";
const common="import unittest\nclass Common(unittest.TestCase):\n def test_common(self): self.assertEqual(1,1)\n";
function fixture(t){const root=fs.mkdtempSync(path.join(os.tmpdir(),"python-package-domain-")),repo=path.join(root,"repo");t.after(()=>fs.rmSync(root,{recursive:true,force:true}));const original={"value.py":source,"tests/__init__.py":"","tests/api/__init__.py":"","tests/db/__init__.py":"","tests/api/test_value.py":api,"tests/db/test_value.py":db,"tests/test_value.py":common};for(const [rel,text] of Object.entries(original)){const file=path.join(repo,rel);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,text);}return{root,repo,original,jobRoot:path.join(root,"jobs")};}
// Actual Python process on materialized candidate copies, explicit test-only
// substitute for unavailable local OS helper. No physical qualification.
function lane(f,seen=[]){return createSandboxVerificationLane({jobRoot:f.jobRoot,wait:async({jobId})=>{const jobDir=path.join(f.jobRoot,"jobs",jobId);return runPreparedSandboxJob({jobDir,sandboxCommand:"TEST_ONLY_SYNTHETIC_OS_TRANSPORT",spawnSyncImpl:(_,argv,opts)=>{if(argv[0]==="--probe")return{status:0,stdout:"LANDLOCK_ABI=4"};const i=argv.indexOf("--");assert.equal(argv[i+1],"python3");assert.equal(argv.includes("--allow-loopback-tcp"),false);assert.equal(argv.includes("--node-modules"),false);assert.equal(opts.shell,false);const r=cp.spawnSync(argv[i+1],argv.slice(i+2),{...opts,cwd:path.join(jobDir,"repo"),timeout:10000});assert.ok(Number.isInteger(r.status),String(r.error||r.stderr));seen.push(r.status);return r;}});}});}
function candidate(f,newText){return preparePatchCandidate({repo:f.repo,selectedPaths:["value.py"],task:"correct original API and DB requirement",requestHash:"4".repeat(64),stage:"debug",result:{operations:[{type:"replace",path:"value.py",old:"return 1",new:newText}]}});}
test("actual package API and DB tests with same basename and root test retain separate per-file coverage",async t=>{
 const f=fixture(t),seen=[],l=lane(f,seen),expected=["tests/api/test_value.py","tests/db/test_value.py","tests/test_value.py"],inv=testInventory(f.repo);
 assert.deepEqual(inv.python.required_paths,expected);assert.equal(inv.python.package_scope,"BOUNDED_ONE_LEVEL_EMPTY_INIT_PACKAGES");
 const before=await l.collect(f.repo);assert.equal(before.status,"FINAL_INVALID");const rows=before.checks[0].python_test_receipt.file_coverage.files;assert.deepEqual(rows.map(r=>[r.path,r.executed,r.failures]),[[expected[0],1,1],[expected[1],1,1],[expected[2],1,0]]);
 const bad=candidate(f,"return 3"),failed=await l.collectCandidate(bad);assert.equal(failed.status,"FINAL_INVALID");assert.equal(qualifiedCandidateFailures(bad,failed).length,1);
 const good=candidate(f,"return 2"),fixed=await l.collectCandidate(good);assert.equal(fixed.status,"FINAL_VALID");const row=fixed.checks.find(x=>x.python_test_receipt);assert.equal(row.python_test_receipt.file_coverage.successfully_executed,3);assert.equal(row.python_oracle_postflight,"MATCH");assert.equal(row.python_original_oracle_integrity,"MATCH");assert.equal(row.semantic_verification,"UNKNOWN");assert.deepEqual(seen,[1,0,1,0,0]);
 for(const [rel,text] of Object.entries(f.original))assert.equal(fs.readFileSync(path.join(f.repo,rel),"utf8"),text);
});
test("static pyproject config with exact empty package initializers passes only real suites",async t=>{
 const f=fixture(t);const config="[project]\nname='fixture'\nversion='1.0.0'\ndependencies=[]\nrequires-python='>=3.11'\n";fs.writeFileSync(path.join(f.repo,"pyproject.toml"),config);
 const c=candidate(f,"return 2"),r=await lane(f).collectCandidate(c);assert.equal(r.status,"FINAL_VALID");const row=r.checks.find(x=>x.python_test_receipt);assert.equal(row.python_test_receipt.configuration.status,"ADMITTED");assert.equal(row.python_test_receipt.file_coverage.successfully_executed,3);assert.equal(row.python_package_scope,"BOUNDED_ONE_LEVEL_EMPTY_INIT_PACKAGES");assert.equal(row.python_original_oracle_integrity,"MATCH");assert.equal(fs.readFileSync(path.join(f.repo,"pyproject.toml"),"utf8"),config);
});
test("empty package test, load_tests hook and foreign TestCase do not qualify coverage or refix",async t=>{
 const f=fixture(t),l=lane(f);
 for(const body of ["# empty\n","import unittest\nclass T(unittest.TestCase):\n def test_assert(self): self.fail('must not be hidden')\ndef load_tests(loader, tests, pattern): return unittest.TestSuite()\n","from tests.test_value import Common\n"]){
  fs.writeFileSync(path.join(f.repo,"tests/api/test_value.py"),body);const c=candidate(f,"return 2"),r=await l.collectCandidate(c);assert.equal(r.status,"FINAL_INVALID");const row=r.checks.find(x=>x.python_test_receipt);assert.equal(row.python_test_receipt.file_coverage.nonempty,2);assert.equal(row.python_test_receipt.file_coverage.files.find(x=>x.path==="tests/api/test_value.py").executed,0);assert.deepEqual(qualifiedCandidateFailures(c,r),[]);
 }
});
test("unsupported deeper, linked, unknown package dirs, nonempty init and deps never dispatch",async t=>{
 const f=fixture(t),calls=[],l=lane(f,calls);
 for(const [rel,body] of [["tests/api/nested/test_more.py",""],["tests/other/test_other.py",""],["tests/api/__init__.py","raise RuntimeError('must not execute')\n"],["requirements.txt","pytest==9\n"],["tests/api/requirements.txt","pytest==9\n"]]){
  const p=path.join(f.repo,rel);fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,body);const r=await l.collect(f.repo);assert.equal(r.status,"NOT_CONFIGURED");assert.equal(calls.length,0);assert.throws(()=>resolveAction(f.repo,"python.unittest",{}),/SANDBOX_PYTHON_TEST_SCOPE_NOT_QUALIFIED/);
  if(rel==="tests/api/__init__.py")fs.writeFileSync(p,"");else if(rel.endsWith("requirements.txt"))fs.unlinkSync(p);else fs.rmSync(path.dirname(p),{recursive:true});
 }
 fs.unlinkSync(path.join(f.repo,"tests/db/test_value.py"));fs.symlinkSync("../api/test_value.py",path.join(f.repo,"tests/db/test_value.py"));assert.equal((await l.collect(f.repo)).status,"NOT_CONFIGURED");assert.equal(calls.length,0);
});
test("actual zero-exit package initializer mutation invalidates original/staged oracle",async t=>{
 const f=fixture(t),c=candidate(f,"with open('tests/db/__init__.py','a') as out: out.write('\\n')\n    return 2"),r=await lane(f).collectCandidate(c);
 assert.equal(r.status,"FINAL_INVALID");const row=r.checks.find(x=>x.python_test_receipt);assert.equal(row.process_exit_code,0);assert.equal(row.python_test_receipt.status,"COMPLETED");assert.equal(row.python_oracle_postflight,"MISMATCH");assert.equal(row.python_original_oracle_integrity,"MISMATCH");assert.deepEqual(qualifiedCandidateFailures(c,r),[]);assert.equal(fs.readFileSync(path.join(f.repo,"tests/db/__init__.py"),"utf8"),"");
});
test("package-only project inventory and existing approved check route execute explicit modules, flat mode unchanged",t=>{
 const f=fixture(t),{runChecks,passed}=require("../../orchestrator/verify-core.js");
 fs.unlinkSync(path.join(f.repo,"tests/test_value.py"));fs.writeFileSync(path.join(f.repo,"value.py"),source.replace("1","2"));const checks=runChecks(f.repo);
 assert.equal(passed(checks),true);assert.equal(checks[0].python_package_scope,"BOUNDED_ONE_LEVEL_EMPTY_INIT_PACKAGES");assert.deepEqual(checks[0].python_test_receipt.file_coverage.files.map(x=>x.path),["tests/api/test_value.py","tests/db/test_value.py"]);
 fs.rmSync(path.join(f.repo,"tests/api"),{recursive:true});fs.rmSync(path.join(f.repo,"tests/db"),{recursive:true});fs.writeFileSync(path.join(f.repo,"tests/test_value.py"),common);
 const flat=runChecks(f.repo);assert.equal(passed(flat),true);assert.equal(flat[0].python_package_scope,undefined);assert.equal(flat[0].command,require("../../orchestrator/python-verification.js").TEST_LABEL);
});
