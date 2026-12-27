"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),cp=require("node:child_process");
const {testInventory}=require("../control/read-only-tool-runtime-base.js"),{configuredChecks,createSandboxVerificationLane}=require("../control/sandbox-verification.js"),{resolveAction}=require("../control/sandbox-runtime.js"),{preparePatchCandidate}=require("../../orchestrator/patch-core.js");
const fixture=t=>{const root=fs.mkdtempSync(path.join(os.tmpdir(),"factory-python-"));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));const repo=path.join(root,"repo");fs.mkdirSync(path.join(repo,"tests"),{recursive:true});fs.mkdirSync(path.join(repo,".git"));fs.writeFileSync(path.join(repo,"value.py"),"def value():\n    return 1\n");fs.writeFileSync(path.join(repo,"tests","test_value.py"),"import unittest\nfrom value import value\nclass TestValue(unittest.TestCase):\n    def test_value(self):\n        self.assertEqual(value(), 2)\n");return {root,repo};};
test("Python-only repository inventory and fixed unittest runner use existing candidate verification seam",async t=>{
 const f=fixture(t),inv=testInventory(f.repo);
 assert.equal(inv.package_json,null);assert.equal(inv.python.status,"AVAILABLE_STDLIB_DISCOVERY");
 assert.equal(inv.checks.find(x=>x.name==="test").configured,true);
 const initial=require("../control/read-only-tool-runtime-base.js").initialInvestigationEvidence(f.repo,{request:"inspect value.py",candidatePaths:["value.py"]});
 assert.ok(initial.records.some(x=>x.kind==="initial_test_inventory"));assert.ok(initial.records.some(x=>x.kind==="initial_source"&&x.value.path==="tests/test_value.py"));
 assert.deepEqual(configuredChecks(f.repo).map(x=>x.action),["python.unittest"]);
 const candidate=preparePatchCandidate({repo:f.repo,selectedPaths:["value.py"],task:"fix value",requestHash:"1".repeat(64),stage:"debug",result:{operations:[{type:"replace",path:"value.py",old:"return 1",new:"return 2"}]}});
 const requests=[],jobRoot=path.join(f.root,"jobs");
 // Actual Python process on copied source. Deliberately synthetic sandbox
 // receipt: tests exercise the parent binding, not OS isolation qualification.
 const lane=createSandboxVerificationLane({jobRoot,wait:async({jobId})=>{
  const dir=path.join(jobRoot,"jobs",jobId),req=JSON.parse(fs.readFileSync(path.join(dir,"request.json"))),snapshot=path.join(dir,"repo");
  requests.push(req.action);
  return require("../control/sandbox-runtime.js").runPreparedSandboxJob({jobDir:dir,sandboxCommand:"TEST_ONLY_SYNTHETIC_OS_TRANSPORT",spawnSyncImpl:(_,argv,opts)=>{
   if(argv[0]==="--probe")return {status:0,stdout:"LANDLOCK_ABI=4"};
   const i=argv.indexOf("--");assert.ok(i>=0);const result=cp.spawnSync(argv[i+1],argv.slice(i+2),{cwd:snapshot,encoding:"utf8",timeout:10000,shell:false,env:opts.env});
   assert.ok(Number.isInteger(result.status),String(result.error||result.stderr));return result;
  }});
 }});
 const baseline=await lane.collect(f.repo);assert.equal(baseline.status,"FINAL_INVALID");
 const corrected=await lane.collectCandidate(candidate);assert.equal(corrected.status,"FINAL_VALID");
 assert.deepEqual(requests,["python.unittest","python.check","python.unittest"]);
 assert.match(corrected.checks.at(-1).stderr,/Ran 1 test/);
 assert.match(fs.readFileSync(path.join(f.repo,"value.py"),"utf8"),/return 1/);
});
test("Python runner denies dependency and test/config oracle changes, refuses empty suites",async t=>{
 const f=fixture(t);
 assert.throws(()=>resolveAction(f.repo,"python.unittest",{command:"anything"}),/SANDBOX_PYTHON_ACTION_ARGS_INVALID/);
 fs.writeFileSync(path.join(f.repo,"requirements.txt"),"pytest==9\n");
 assert.equal(testInventory(f.repo).python.status,"DEPENDENCY_QUALIFICATION_REQUIRED");
 assert.deepEqual(configuredChecks(f.repo),[]);
 fs.unlinkSync(path.join(f.repo,"requirements.txt"));
 const candidate=preparePatchCandidate({repo:f.repo,selectedPaths:["tests/test_value.py"],task:"change test",requestHash:"1".repeat(64),stage:"debug",result:{operations:[{type:"replace",path:"tests/test_value.py",old:"value(), 2",new:"value(), 1"}]}});
 const lane=createSandboxVerificationLane({jobRoot:path.join(f.root,"jobs"),wait:async()=>assert.fail("oracle must not execute")});
 assert.equal((await lane.collectCandidate(candidate)).reason,"CANDIDATE_ORACLE_CHANGE_NOT_QUALIFIED");
 fs.writeFileSync(path.join(f.repo,"tests/test_value.py"),"# no tests\n");
 const action=resolveAction(f.repo,"python.unittest",{}),r=cp.spawnSync(action.command,action.args,{cwd:f.repo,encoding:"utf8",timeout:10000,shell:false});
 assert.notEqual(r.status,0);
});

test("existing post-approval check core uses fixed Python test action, no shell and no empty PASS",t=>{
 const f=fixture(t),{runChecks,passed}=require("../../orchestrator/verify-core.js");
 const red=runChecks(f.repo);assert.equal(red[0].status,"FAIL");assert.equal(passed(red),false);
 fs.writeFileSync(path.join(f.repo,"value.py"),"def value():\n    return 2\n");
 const green=runChecks(f.repo);assert.equal(passed(green),true);assert.match(green[0].stderr,/Ran 1 test/);
 fs.writeFileSync(path.join(f.repo,"pyproject.toml"),"[project]\nname = 'fixture'\n");
 assert.equal(runChecks(f.repo)[0].status,"NOT_CONFIGURED");
});

test("stdlib command cannot report PASS from all skips or premature exit zero",t=>{
 const f=fixture(t),{runChecks,passed}=require("../../orchestrator/verify-core.js");
 fs.writeFileSync(path.join(f.repo,"tests/test_value.py"),"import unittest\nclass T(unittest.TestCase):\n @unittest.skip('not executed')\n def test_x(self): pass\n");
 assert.equal(passed(runChecks(f.repo)),false);
 fs.writeFileSync(path.join(f.repo,"tests/test_value.py"),"import sys\nsys.exit(0)\n");
 assert.equal(passed(runChecks(f.repo)),false);
 fs.writeFileSync(path.join(f.repo,"tests/test_value.py"),"import os\nos._exit(0)\n");
 const result=runChecks(f.repo)[0];
 assert.equal(result.status,"FAIL");assert.equal(result.process_exit_code,0);
});

test("Python stdlib lane excludes ambient system/user site packages",t=>{
 const f=fixture(t),{runChecks,passed}=require("../../orchestrator/verify-core.js");
 fs.writeFileSync(path.join(f.repo,"tests/test_value.py"),"import sys, unittest\nclass T(unittest.TestCase):\n def test_isolated(self):\n  self.assertEqual(sys.flags.isolated,1)\n  self.assertEqual(sys.flags.no_site,1)\n");
 const out=runChecks(f.repo);assert.equal(passed(out),true);assert.equal(out[0].python_test_receipt.executed,1);
});

test("each declared original Python oracle file executes its own nonempty suite; another passing file cannot mask empty or suppressed coverage",async t=>{
 const f=fixture(t),{runChecks,passed}=require("../../orchestrator/verify-core.js"),{runPreparedSandboxJob}=require("../control/sandbox-runtime.js");
 // A second real stdlib API/SQLite check plus a declared empty file. The
 // aggregate baseline used to report all passing, despite the empty oracle.
 fs.writeFileSync(path.join(f.repo,"value.py"),"def value():\n    return 2\n");
 const db=path.join(f.repo,"tests/test_db.py"),dbOracle="import sqlite3, unittest\nclass TestDb(unittest.TestCase):\n def test_rollback(self):\n  with sqlite3.connect(':memory:') as con:\n   con.execute('create table t(n integer)')\n   con.execute('insert into t values(1)')\n   con.rollback()\n   self.assertEqual(con.execute('select count(*) from t').fetchone()[0],0)\n";
 const hidden=path.join(f.repo,"tests/test_api.py");
 fs.writeFileSync(db,dbOracle);fs.writeFileSync(hidden,"# required API oracle not implemented\n");
 const inv=testInventory(f.repo);assert.deepEqual(inv.python.required_paths,["tests/test_api.py","tests/test_db.py","tests/test_value.py"]);
 const observed=[],jobRoot=path.join(f.root,"jobs");
 const lane=createSandboxVerificationLane({jobRoot,wait:async({jobId})=>{
  const jobDir=path.join(jobRoot,"jobs",jobId);
  return runPreparedSandboxJob({jobDir,sandboxCommand:"TEST_ONLY_SYNTHETIC_OS_TRANSPORT",spawnSyncImpl:(_,argv,opts)=>{
   if(argv[0]==="--probe")return {status:0,stdout:"LANDLOCK_ABI=4"};
   const i=argv.indexOf("--");assert.ok(i>=0);assert.equal(argv.includes("--allow-loopback-tcp"),false);assert.equal(opts.shell,false);assert.equal(argv[i+1],"python3");
   const r=cp.spawnSync(argv[i+1],argv.slice(i+2),{cwd:path.join(jobDir,"repo"),encoding:"utf8",timeout:10000,env:opts.env,shell:false});assert.ok(Number.isInteger(r.status),String(r.error||r.stderr));observed.push(r.status);return r;
  }});
 }});
 const empty=await lane.collect(f.repo);assert.equal(empty.status,"FINAL_INVALID");
 assert.equal(empty.checks[0].python_test_receipt.file_coverage.nonempty,2);assert.deepEqual(empty.checks[0].python_test_receipt.file_coverage.files.filter(f=>f.status==="FAIL").map(f=>[f.path,f.executed]),[["tests/test_api.py",0]]);assert.equal(empty.checks[0].python_test_receipt.file_coverage.declared,3);assert.equal(passed(runChecks(f.repo)),false);
 const emptyCandidate=preparePatchCandidate({repo:f.repo,selectedPaths:["value.py"],task:"candidate with unresolved oracle coverage",requestHash:"4".repeat(64),stage:"debug",result:{operations:[{type:"replace",path:"value.py",old:"return 2",new:"return 2 + 0"}]}});
 const emptyResult=await lane.collectCandidate(emptyCandidate);assert.equal(emptyResult.status,"FINAL_INVALID");assert.deepEqual(require("../control/sandbox-patch-candidate.js").qualifiedCandidateFailures(emptyCandidate,emptyResult),[]);
 const suppressed="import unittest\nclass TestApi(unittest.TestCase):\n def test_contract(self): self.fail('must run')\ndef load_tests(loader, tests, pattern): return unittest.TestSuite()\n";
 fs.writeFileSync(hidden,suppressed);const notRun=await lane.collect(f.repo);assert.equal(notRun.status,"FINAL_INVALID");assert.equal(notRun.checks[0].python_test_receipt.file_coverage.nonempty,2);assert.deepEqual(notRun.checks[0].python_test_receipt.file_coverage.files.filter(f=>f.status==="FAIL").map(f=>[f.path,f.executed]),[["tests/test_api.py",0]]);
 // Repair is not allowed to replace the oracle; this fixture establishes
 // a new owner-supplied original before evaluating candidate changes.
 const apiOracle="import unittest\nfrom urllib.parse import parse_qs\nfrom value import value\nclass TestApi(unittest.TestCase):\n def test_query(self): self.assertEqual(parse_qs('answer='+str(value()))['answer'],['3'])\n";
 fs.writeFileSync(hidden,apiOracle);
 fs.writeFileSync(path.join(f.repo,"tests/test_value.py"),"import unittest\nfrom value import value\nclass TestValue(unittest.TestCase):\n def test_value(self): self.assertEqual(value(),3)\n");
 const baseline=await lane.collect(f.repo);assert.equal(baseline.status,"FINAL_INVALID");assert.equal(baseline.checks[0].python_test_receipt.file_coverage.nonempty,3);assert.equal(baseline.checks[0].python_test_receipt.failures,2);assert.equal(baseline.checks[0].python_original_oracle_integrity,"MATCH");assert.deepEqual(baseline.checks[0].python_test_receipt.file_coverage.files.filter(f=>f.status==="FAIL").map(f=>[f.path,f.failures]),[["tests/test_api.py",1],["tests/test_value.py",1]]);
 const candidate=preparePatchCandidate({repo:f.repo,selectedPaths:["value.py"],task:"fix original API and value contract",requestHash:"5".repeat(64),stage:"debug",result:{operations:[{type:"replace",path:"value.py",old:"return 2",new:"return 3"}]}});
 const corrected=await lane.collectCandidate(candidate);assert.equal(corrected.status,"FINAL_VALID");assert.equal(corrected.checks.find(x=>x.python_test_receipt).python_original_oracle_integrity,"MATCH");const receipt=corrected.checks.find(x=>x.python_test_receipt).python_test_receipt;
 assert.equal(receipt.file_coverage.declared,3);assert.equal(receipt.file_coverage.successfully_executed,3);assert.equal(receipt.passed,3);assert.ok(receipt.file_coverage.files.every(f=>f.executed===1&&f.status==="COMPLETED"));assert.deepEqual(observed,[1,0,1,1,1,0,0]);
 assert.equal(fs.readFileSync(hidden,"utf8"),apiOracle);assert.equal(fs.readFileSync(db,"utf8"),dbOracle);assert.match(fs.readFileSync(path.join(f.repo,"value.py"),"utf8"),/return 2/);
});

test("Python per-file receipt is bound to the exact declared paths and aggregate actual outcomes",t=>{
 const f=fixture(t),{pythonTestReceipt}=require("../../orchestrator/python-verification.js"),crypto=require("node:crypto"),expected=["tests/test_value.py"];
 const hash=crypto.createHash("sha256").update(JSON.stringify(expected)).digest("hex"),header="DEBUGAI_PYTHON_UNITTEST_FILES="+hash+":1,1,0,0,0,0,0\n",complete="DEBUGAI_PYTHON_UNITTEST_COMPLETE=1:1:0:0:0:0:0\n";
 assert.equal(pythonTestReceipt(header+complete,expected).status,"COMPLETED");
 for(const invalid of [complete,header+header+complete,header.replace(hash,"0".repeat(64))+complete,header.replace("1,1,0,0,0,0,0","2,1,0,0,0,0,0")+complete,header.replace("1,1,0,0,0,0,0","1,1,0,0,0,0,0;1,1,0,0,0,0,0")+complete])assert.equal(pythonTestReceipt(invalid,expected).status,"NOT_VERIFIED");
 assert.equal(pythonTestReceipt(header+complete,["tests/test_other.py"]).status,"NOT_VERIFIED");
});

test("actual Python candidate cannot pass after changing its original oracle during a successful process",async t=>{
 const f=fixture(t),{runPreparedSandboxJob}=require("../control/sandbox-runtime.js"),{qualifiedCandidateFailures}=require("../control/sandbox-patch-candidate.js");
 const original=fs.readFileSync(path.join(f.repo,"tests/test_value.py"),"utf8"),jobRoot=path.join(f.root,"jobs"),receipts=[];
 const lane=createSandboxVerificationLane({jobRoot,wait:async({jobId})=>{
  const jobDir=path.join(jobRoot,"jobs",jobId);
  return runPreparedSandboxJob({jobDir,sandboxCommand:"TEST_ONLY_SYNTHETIC_OS_TRANSPORT",spawnSyncImpl:(_,argv,opts)=>{
   if(argv[0]==="--probe")return {status:0,stdout:"LANDLOCK_ABI=4"};
   const i=argv.indexOf("--");assert.ok(i>=0);assert.equal(argv.includes("--allow-loopback-tcp"),false);
   const r=cp.spawnSync(argv[i+1],argv.slice(i+2),{cwd:path.join(jobDir,"repo"),encoding:"utf8",timeout:10000,env:opts.env,shell:false});assert.ok(Number.isInteger(r.status));receipts.push(r.status);return r;
  }});
 }});
 const candidate=(body,hash)=>preparePatchCandidate({repo:f.repo,selectedPaths:["value.py"],task:"fix value without changing the original oracle",requestHash:hash.repeat(64),stage:"debug",result:{operations:[{type:"replace",path:"value.py",old:"return 1",new:body}]}});
 const failing=candidate("return 3","4"),failed=await lane.collectCandidate(failing);assert.equal(failed.status,"FINAL_INVALID");assert.equal(qualifiedCandidateFailures(failing,failed).length,1);
 const clean=candidate("return 2","6"),ok=await lane.collectCandidate(clean);assert.equal(ok.status,"FINAL_VALID");
 const drift=candidate("with open('tests/test_value.py','a') as out: out.write('\\n')\n    return 2","7"),bad=await lane.collectCandidate(drift);
 assert.equal(bad.status,"FINAL_INVALID");const row=bad.checks.find(x=>x.python_test_receipt);assert.equal(row.process_exit_code,0);assert.equal(row.python_test_receipt.status,"COMPLETED");assert.equal(row.python_oracle_postflight,"MISMATCH");assert.equal(row.python_original_oracle_integrity,"MISMATCH");
 assert.equal(fs.readFileSync(path.join(f.repo,"tests/test_value.py"),"utf8"),original);assert.deepEqual(qualifiedCandidateFailures(drift,bad),[]);const failingDrift=candidate("with open('tests/test_value.py','a') as out: out.write('\\n')\n    return 3","8"),untrusted=await lane.collectCandidate(failingDrift);assert.equal(untrusted.status,"FINAL_INVALID");assert.equal(untrusted.checks.find(x=>x.python_test_receipt).python_original_oracle_integrity,"MISMATCH");assert.deepEqual(qualifiedCandidateFailures(failingDrift,untrusted),[]);
 assert.deepEqual(receipts,[0,1,0,0,0,0,0,1]);
});

test("isolated stdlib verification admits static metadata-only pyproject with no dependencies and preserves original oracle",async t=>{
 const f=fixture(t),{runPreparedSandboxJob}=require("../control/sandbox-runtime.js"),{qualifiedCandidateFailures}=require("../control/sandbox-patch-candidate.js"),{runChecks,passed}=require("../../orchestrator/verify-core.js");
 const config="[project]\nname = 'fixture'\nversion = '1.0.0'\ndependencies = []\nrequires-python = '>=3.11'\n";
 fs.writeFileSync(path.join(f.repo,"pyproject.toml"),config);
 const jobRoot=path.join(f.root,"jobs"),processes=[];
 const lane=createSandboxVerificationLane({jobRoot,wait:async({jobId})=>{
  const jobDir=path.join(jobRoot,"jobs",jobId),req=JSON.parse(fs.readFileSync(path.join(jobDir,"request.json")));
  return runPreparedSandboxJob({jobDir,sandboxCommand:"TEST_ONLY_SYNTHETIC_OS_TRANSPORT",spawnSyncImpl:(_,argv,opts)=>{
   if(argv[0]==="--probe")return {status:0,stdout:"LANDLOCK_ABI=4"};
   const i=argv.indexOf("--");assert.ok(i>=0);assert.equal(argv.includes("--allow-loopback-tcp"),false);assert.equal(opts.shell,false);assert.equal(argv[i+1],"python3");
   assert.ok(req.source_snapshot.manifest.entries.some(e=>e.path==="pyproject.toml"),"configuration must belong to original snapshot");
   const r=cp.spawnSync(argv[i+1],argv.slice(i+2),{cwd:path.join(jobDir,"repo"),encoding:"utf8",timeout:10000,env:opts.env,shell:false});assert.ok(Number.isInteger(r.status));processes.push(r.status);return r;
  }});
 }});
 const baseline=await lane.collect(f.repo);assert.equal(baseline.status,"FINAL_INVALID","metadata-only project must execute original failing unit test");
 const row=baseline.checks.find(c=>c.python_test_receipt);assert.equal(row.python_test_receipt.configuration.status,"ADMITTED");assert.equal(row.python_test_receipt.failures,1);assert.equal(row.python_original_oracle_integrity,"MATCH");
 const candidateFor=(body,hash)=>preparePatchCandidate({repo:f.repo,selectedPaths:["value.py"],task:"fix original Python assertion",requestHash:hash.repeat(64),stage:"debug",result:{operations:[{type:"replace",path:"value.py",old:"return 1",new:body}]}});
 const bad=candidateFor("return 3","5"),failed=await lane.collectCandidate(bad);assert.equal(failed.status,"FINAL_INVALID");assert.equal(qualifiedCandidateFailures(bad,failed).length,1);
 const candidate=candidateFor("return 2","6");
 const fixed=await lane.collectCandidate(candidate);assert.equal(fixed.status,"FINAL_VALID");assert.equal(fixed.checks.find(c=>c.python_test_receipt).python_test_receipt.configuration.status,"ADMITTED");assert.deepEqual(processes,[1,0,1,0,0]);
 const drift=candidateFor("with open('pyproject.toml','a') as out: out.write('\\n')\n    return 2","7"),driftResult=await lane.collectCandidate(drift);assert.equal(driftResult.status,"FINAL_INVALID");const changed=driftResult.checks.find(c=>c.python_test_receipt);assert.equal(changed.process_exit_code,0);assert.equal(changed.python_test_receipt.configuration.status,"ADMITTED");assert.equal(changed.python_oracle_postflight,"MISMATCH");assert.equal(changed.python_original_oracle_integrity,"MISMATCH");
 assert.deepEqual(qualifiedCandidateFailures(drift,driftResult),[]);
 const noisy=candidateFor("print('x'*16000)\n    return 2","8"),noisyResult=await lane.collectCandidate(noisy);assert.equal(noisyResult.status,"FINAL_VALID");const noisyRow=noisyResult.checks.find(c=>c.python_test_receipt);assert.equal(noisyRow.stdout.length,12000);assert.equal(noisyRow.python_test_receipt.configuration.status,"ADMITTED");
 assert.equal(fs.readFileSync(path.join(f.repo,"pyproject.toml"),"utf8"),config);assert.match(fs.readFileSync(path.join(f.repo,"value.py"),"utf8"),/return 1/);
 assert.equal(passed(runChecks(f.repo)),false);fs.writeFileSync(path.join(f.repo,"value.py"),"def value():\n    return 2\n");assert.equal(passed(runChecks(f.repo)),true);
});

test("unqualified pyproject never imports test source or claims failed oracle; strict static metadata exclusions",async t=>{
 const f=fixture(t),{runPreparedSandboxJob}=require("../control/sandbox-runtime.js"),{runChecks,passed}=require("../../orchestrator/verify-core.js"),{qualifiedCandidateFailures}=require("../control/sandbox-patch-candidate.js");
 const metadata="[project]\nname='fixture'\nversion='1.0'\n",file=path.join(f.repo,"pyproject.toml"),testFile=path.join(f.repo,"tests/test_value.py"),sentinel="touched-on-import.txt";
 fs.writeFileSync(testFile,"import unittest, pathlib\npathlib.Path('"+sentinel+"').write_text('fixture only')\nclass T(unittest.TestCase):\n def test_ok(self): self.assertTrue(True)\n");
 const jobRoot=path.join(f.root,"jobs");let imported=0,preflights=0;
 const lane=createSandboxVerificationLane({jobRoot,wait:async({jobId})=>{
  const jobDir=path.join(jobRoot,"jobs",jobId),req=JSON.parse(fs.readFileSync(path.join(jobDir,"request.json")));
  return runPreparedSandboxJob({jobDir,sandboxCommand:"TEST_ONLY_SYNTHETIC_OS_TRANSPORT",spawnSyncImpl:(_,argv,opts)=>{
   if(argv[0]==="--probe")return {status:0,stdout:"LANDLOCK_ABI=4"};
   const i=argv.indexOf("--"),snapshot=path.join(jobDir,"repo");assert.ok(i>=0);const r=cp.spawnSync(argv[i+1],argv.slice(i+2),{cwd:snapshot,encoding:"utf8",timeout:10000,env:opts.env,shell:false});
   if(req.action==="python.unittest"){preflights++;assert.equal(r.status,78,r.stderr);if(fs.existsSync(path.join(snapshot,sentinel)))imported++;}
   return r;
  }});
 }});
 const variants=[
  [metadata+"dependencies=['requests']", "CONFIG_DEPENDENCIES_NOT_QUALIFIED"],
  ["[build-system]\nrequires=['setuptools']\n"+metadata,"CONFIG_SECTION_NOT_QUALIFIED"],
  [metadata+"[tool.pytest.ini_options]\naddopts='-q'","CONFIG_SECTION_NOT_QUALIFIED"],
  [metadata+"dynamic=['dependencies']","CONFIG_FIELD_NOT_QUALIFIED"],
  [metadata+"[project.optional-dependencies]\ndev=[]","CONFIG_FIELD_NOT_QUALIFIED"],
  [metadata+"[project.scripts]\nrun='module:main'","CONFIG_FIELD_NOT_QUALIFIED"],
  ["[project]\nname='fixture'","CONFIG_STATIC_METADATA_REQUIRED"],
  [metadata+"name='duplicate'","CONFIG_PARSE_INVALID"],
  [metadata+"requires-python='>=99.0'","CONFIG_PYTHON_VERSION_UNMET"],
  [metadata+"requires-python='>=3.11,<4'","CONFIG_PYTHON_VERSION_NOT_QUALIFIED"],
 ];
 for(const [config,reason] of variants){
  fs.writeFileSync(file,config);
  const result=await lane.collect(f.repo);assert.equal(result.status,"NOT_CONFIGURED",reason);assert.ok(result.pending_checks.some(c=>c.reason===reason));
  const row=result.checks[0];assert.equal(row.status,"NOT_RUN");assert.equal(row.executed,false);assert.equal(row.configuration_preflight_executed,true);assert.equal(row.process_exit_code,78);assert.equal(row.python_test_receipt.configuration.status,"REJECTED");assert.equal(row.python_test_receipt.reason,reason);assert.doesNotMatch(row.stdout,/DEBUGAI_PYTHON_UNITTEST_/);
  assert.equal(runChecks(f.repo)[0].status,"NOT_CONFIGURED");assert.equal(passed(runChecks(f.repo)),false);assert.equal(fs.existsSync(path.join(f.repo,sentinel)),false);
 }
 const pendingCandidate=preparePatchCandidate({repo:f.repo,selectedPaths:["value.py"],task:"candidate with unresolved config",requestHash:"8".repeat(64),stage:"debug",result:{operations:[{type:"replace",path:"value.py",old:"return 1",new:"return 2"}]}});
 const pendingResult=await lane.collectCandidate(pendingCandidate);assert.equal(pendingResult.status,"NOT_CONFIGURED");assert.deepEqual(qualifiedCandidateFailures(pendingCandidate,pendingResult),[]);
 assert.equal(preflights,variants.length+1);assert.equal(imported,0);
 fs.writeFileSync(file,metadata);
 const protectedConfig=preparePatchCandidate({repo:f.repo,selectedPaths:["pyproject.toml"],task:"change configuration oracle",requestHash:"9".repeat(64),stage:"debug",result:{operations:[{type:"replace",path:"pyproject.toml",old:"version='1.0'",new:"version='2.0'"}]}});
 assert.equal((await lane.collectCandidate(protectedConfig)).reason,"CANDIDATE_ORACLE_CHANGE_NOT_QUALIFIED");
 fs.writeFileSync(path.join(f.repo,"requirements.txt"),"\n");assert.equal(testInventory(f.repo).python.status,"DEPENDENCY_QUALIFICATION_REQUIRED");assert.deepEqual(configuredChecks(f.repo),[]);fs.unlinkSync(path.join(f.repo,"requirements.txt"));
 fs.writeFileSync(file,"a".repeat(65537));assert.deepEqual(configuredChecks(f.repo),[]);fs.unlinkSync(file);
 fs.writeFileSync(path.join(f.repo,"metadata.toml"),metadata);fs.symlinkSync("metadata.toml",file);assert.deepEqual(configuredChecks(f.repo),[]);
 // Missing dependencies field is also valid static metadata, no install needed.
 fs.unlinkSync(file);fs.writeFileSync(file,metadata);const action=resolveAction(f.repo,"python.unittest",{}),r=cp.spawnSync(action.command,action.args,{cwd:f.repo,encoding:"utf8",timeout:10000,shell:false});assert.equal(r.status,0,r.stderr);assert.equal(fs.existsSync(path.join(f.repo,sentinel)),true);
 const receipt=require("../../orchestrator/python-verification.js").pythonTestReceipt(r.stdout,action.required_paths,action.configuration);assert.equal(receipt.status,"COMPLETED");
 assert.equal(require("../../orchestrator/python-verification.js").pythonTestReceipt(r.stdout,action.required_paths,{...action.configuration,sha256:"0".repeat(64)}).status,"NOT_VERIFIED");
});

test("flat Python exact per-file coverage refuses foreign imported TestCases and suppressing load_tests even when all executed assertions pass",async t=>{
 const f=fixture(t),value=path.join(f.repo,"value.py"),second=path.join(f.repo,"tests/test_api.py");
 fs.writeFileSync(value,"def value():\n    return 2\n");
 const jobRoot=path.join(f.root,"jobs"),lane=createSandboxVerificationLane({jobRoot,wait:async({jobId})=>{
  const jobDir=path.join(jobRoot,"jobs",jobId);return require("../control/sandbox-runtime.js").runPreparedSandboxJob({jobDir,sandboxCommand:"TEST_ONLY_SYNTHETIC_OS_TRANSPORT",spawnSyncImpl:(_,argv,opts)=>{
   if(argv[0]==="--probe")return{status:0,stdout:"LANDLOCK_ABI=4"};const i=argv.indexOf("--");assert.equal(argv[i+1],"python3");assert.equal(opts.shell,false);assert.ok(!argv.includes("--node-modules"));
   const r=cp.spawnSync(argv[i+1],argv.slice(i+2),{cwd:path.join(jobDir,"repo"),env:opts.env,encoding:"utf8",timeout:10000,shell:false});assert.ok(Number.isInteger(r.status));return r;
  }});
 }});
 const c=()=>preparePatchCandidate({repo:f.repo,selectedPaths:["value.py"],task:"preserve original flat oracle",requestHash:"5".repeat(64),stage:"debug",result:{operations:[{type:"replace",path:"value.py",old:"return 2",new:"return 2 + 0"}]}});
 const local="import unittest\nfrom value import value\nclass TestApi(unittest.TestCase):\n def test_local(self): self.assertEqual(value(),2)\n";
 for(const [mode,body] of [["foreign","from test_value import TestValue\n"],["mixed",local+"from test_value import TestValue\n"],["hook",local+"class Hidden(unittest.TestCase):\n def test_hidden(self): self.fail('required test not run')\ndef load_tests(loader, tests, pattern): return loader.loadTestsFromTestCase(TestApi)\n"]]){
  fs.writeFileSync(second,body);const candidate=c(),out=await lane.collectCandidate(candidate),row=out.checks.find(x=>x.python_test_receipt);
  console.log("PYTHON_FLAT_ORIGIN",JSON.stringify({mode,status:out.status,files:row.python_test_receipt.file_coverage?.files}));
  assert.equal(out.status,"FINAL_INVALID");assert.equal(row.python_original_oracle_integrity,"MATCH");assert.deepEqual(row.python_test_receipt.file_coverage.files.map(x=>[x.path,x.executed]),[["tests/test_api.py",0],["tests/test_value.py",1]]);assert.deepEqual(require("../control/sandbox-patch-candidate.js").qualifiedCandidateFailures(candidate,out),[]);
 }
 fs.writeFileSync(second,local);const valid=await lane.collectCandidate(c());assert.equal(valid.status,"FINAL_VALID");assert.equal(valid.checks.find(x=>x.python_test_receipt).python_test_receipt.file_coverage.successfully_executed,2);assert.equal(fs.readFileSync(value,"utf8"),"def value():\n    return 2\n");assert.equal(fs.readFileSync(second,"utf8"),local);
});

test("explicit caller Python regression is separate from original oracle, and cannot qualify itself",async t=>{
 const {makePatchPacket}=require("../control/runtime-packets.js"),{repositorySnapshotId}=require("../control/repository-snapshot.js"),{qualifiedCandidateFailures}=require("../control/sandbox-patch-candidate.js"),{runPreparedSandboxJob,prepareSandboxJob}=require("../control/sandbox-runtime.js");
 const hash=s=>require("node:crypto").createHash("sha256").update(s).digest("hex");
 for(const mode of ["corrected","original-fail","generated-fail","mutate-test","mutate-init","mutate-config","unadmitted","outside","dependency"]){
  const f=fixture(t),old="tests/api/test_value.py",added=mode==="outside"?"tests/db/test_generated.py":"tests/api/test_generated.py",task="Correct value and add exact regression";
  fs.mkdirSync(path.join(f.repo,"tests/api"));fs.renameSync(path.join(f.repo,"tests/test_value.py"),path.join(f.repo,old));
  for(const p of ["tests/__init__.py","tests/api/__init__.py"])fs.writeFileSync(path.join(f.repo,p),"");
  const config="[project]\nname='fixture'\nversion='1'\ndependencies=[]\n";fs.writeFileSync(path.join(f.repo,"pyproject.toml"),config);
  if(mode==="dependency")fs.writeFileSync(path.join(f.repo,"requirements.txt"),"pytest==9\n");
  if(mode==="outside"){fs.mkdirSync(path.join(f.repo,"tests/db"));fs.writeFileSync(path.join(f.repo,"tests/db/__init__.py"),"");}
  const paths=["value.py",added],original=fs.readFileSync(path.join(f.repo,old),"utf8"),source=fs.readFileSync(path.join(f.repo,"value.py"),"utf8");
  const packet=makePatchPacket({runId:"run_pynew",diagnosisRef:"diagnosis_fixture",repositoryRevision:repositorySnapshotId(f.repo,{allowMissingGitMarker:true}),paths,preconditionHashes:{"value.py":hash(source)},requirementInput:{verbatim_request:JSON.stringify({task,paths:mode==="unadmitted"?["value.py"]:paths})}});
  const target={"mutate-test":old,"mutate-init":"tests/api/__init__.py","mutate-config":"pyproject.toml"}[mode];
  const body="import unittest\nfrom pathlib import Path\nfrom value import value\nclass Generated(unittest.TestCase):\n def test_new(self):\n  self.assertEqual(value(),"+(mode==="original-fail"?3:mode==="generated-fail"?4:2)+")\n"+(target?"  with Path("+JSON.stringify(target)+").open('a') as f: f.write('\\n')\n":"");
  const candidate=preparePatchCandidate({repo:f.repo,selectedPaths:paths,task,requestHash:hash(task),stage:"debug",result:{operations:[{type:"replace",path:"value.py",old:"return 1",new:"return "+(mode==="original-fail"?3:2)},{type:"create",path:added,content:body}]},requirementBinding:packet});
  const calls=[],jobRoot=path.join(f.root,"jobs");
  const lane=createSandboxVerificationLane({jobRoot,wait:async({jobId})=>{
   const jobDir=path.join(jobRoot,"jobs",jobId),request=JSON.parse(fs.readFileSync(path.join(jobDir,"request.json")));
   return runPreparedSandboxJob({jobDir,sandboxCommand:"TEST_ONLY_SYNTHETIC_OS_TRANSPORT",spawnSyncImpl:(_,argv,opts)=>{
    if(argv[0]==="--probe")return{status:0,stdout:"LANDLOCK_ABI=4"};
    const i=argv.indexOf("--");assert.equal(argv[i+1],"python3");assert.ok(!argv.includes("--allow-loopback-tcp"));assert.ok(!argv.includes("--node-modules"));
    const r=cp.spawnSync(argv[i+1],argv.slice(i+2),{cwd:path.join(jobDir,"repo"),encoding:"utf8",env:opts.env,timeout:10000,shell:false});
    if(request.action==="python.unittest")calls.push({selection:request.python_selection,args:argv.slice(i+1),status:r.status});
    return r;
   }});
  }});
  const retained=[];
  const result=await lane.collectCandidate(candidate,mode==="corrected"?{jobOwner:async({descriptor,prepareJob})=>{const job=prepareJob();retained[descriptor.ordinal]=job.job_id;return {job,recovered:false};}}:{});
  if(["unadmitted","outside","dependency"].includes(mode)){assert.equal(result.status,"NOT_CONFIGURED",mode);assert.equal(calls.length,0);continue;}
  const oldRow=result.checks.find(c=>c.name==="sandbox:test"),newRow=result.checks.find(c=>c.test_origin==="GENERATED_CANDIDATE_TEST"&&!c.generated_syntax);
  assert.equal(result.status,mode==="corrected"?"FINAL_VALID":"FINAL_INVALID",mode);
  assert.equal(oldRow.status,mode==="original-fail"?"FAIL":"PASS",mode);assert.equal(newRow.status,["corrected","original-fail"].includes(mode)?"PASS":"FAIL",mode);
  assert.deepEqual(oldRow.required_paths,[old]);assert.deepEqual(newRow.required_paths,[added]);assert.equal(newRow.independent_original_oracle,false);
  assert.equal(calls.length,2);assert.equal(calls[0].selection.path,null);assert.equal(calls[1].selection.path,added);assert.equal(calls[0].args.at(-1),old);assert.equal(calls[1].args.at(-1),added);
  assert.equal(newRow.candidate_manifest_digest,oldRow.candidate_manifest_digest);
  if(target){assert.equal(newRow.process_exit_code,0);assert.equal(newRow.python_original_oracle_integrity,"MISMATCH");}
  if(mode==="generated-fail")assert.deepEqual(qualifiedCandidateFailures(candidate,result),[]);
  if(mode==="corrected"){
   const recover=({descriptor,reopenJob})=>({job:reopenJob(retained[descriptor.ordinal]),recovered:true});
   const again=await lane.collectCandidate(candidate,{jobOwner:recover});assert.deepEqual(again,result);assert.equal(calls.length,2);
   await assert.rejects(()=>lane.collectCandidate(candidate,{jobOwner:({descriptor,reopenJob})=>({job:reopenJob(retained[descriptor.ordinal===retained.length-1?descriptor.ordinal-1:descriptor.ordinal]),recovered:true})}),/SANDBOX_CANDIDATE_JOB_BINDING_INVALID/);
   const resultPath=path.join(jobRoot,"jobs",retained.at(-1),"result.json"),raw=JSON.parse(fs.readFileSync(resultPath));raw.python_selection.path=null;fs.writeFileSync(resultPath,JSON.stringify(raw));
   await assert.rejects(()=>lane.collectCandidate(candidate,{jobOwner:recover}),/SANDBOX_CANDIDATE_RESULT_BINDING_INVALID/);assert.equal(calls.length,2);
  }
  assert.equal(fs.readFileSync(path.join(f.repo,old),"utf8"),original);assert.equal(fs.readFileSync(path.join(f.repo,"pyproject.toml"),"utf8"),config);assert.equal(fs.readFileSync(path.join(f.repo,"tests/api/__init__.py"),"utf8"),"");assert.equal(fs.readFileSync(path.join(f.repo,"value.py"),"utf8"),source);assert.equal(fs.existsSync(path.join(f.repo,added)),false);
  assert.throws(()=>prepareSandboxJob({sourceRepo:f.repo,jobRoot,action:"python.unittest",pythonSelection:{generated_paths:[added],path:added}}),/CANDIDATE_TEST_SELECTION_INVALID/);
 }
});
