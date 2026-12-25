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
  const action=resolveAction(snapshot,req.action,req.args);requests.push(req.action);
  const result=cp.spawnSync(action.command,action.args,{cwd:snapshot,encoding:"utf8",timeout:10000,shell:false});
  assert.ok(Number.isInteger(result.status),String(result.error||result.stderr));
  return {schema:"debugai.sandbox-result/v1",job_id:jobId,action:req.action,pass:result.status===0,code:result.status,command:action.label,stdout:result.stdout,stderr:result.stderr,snapshot:req.source_snapshot,candidate_snapshot:req.candidate_snapshot,candidate_construction:req.candidate_snapshot?"MATERIALIZED_VERIFIED":"NOT_CONFIGURED",snapshot_qualification:"MATERIALIZED_ENTRIES_MATCH",timed_out:false,isolation:{backend:"sidecar+landlock+seccomp"}};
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
