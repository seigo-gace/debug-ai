"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),cp=require("node:child_process");
const {testInventory,initialInvestigationEvidence}=require("../control/read-only-tool-runtime-base.js"),{configuredChecks,createSandboxVerificationLane}=require("../control/sandbox-verification.js"),{resolveAction}=require("../control/sandbox-runtime.js"),{preparePatchCandidate}=require("../../orchestrator/patch-core.js");
const {runChecks,passed}=require("../../orchestrator/verify-core.js");
function fixture(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"factory-mixed-")),repo=path.join(root,"repo");t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 fs.mkdirSync(path.join(repo,"tests"),{recursive:true});fs.mkdirSync(path.join(repo,".git"));
 fs.writeFileSync(path.join(repo,"package.json"),JSON.stringify({private:true,scripts:{test:"node --test tests/value.test.cjs"}}));
 fs.writeFileSync(path.join(repo,"value.js"),"module.exports=42;\n");
 fs.writeFileSync(path.join(repo,"tests","value.test.cjs"),"const assert=require('node:assert/strict'); require('node:test')('js',()=>assert.equal(require('../value'),42));\n");
 fs.writeFileSync(path.join(repo,"value.py"),"def value():\n    return 1\n");
 fs.writeFileSync(path.join(repo,"tests","test_value.py"),"import unittest\nfrom value import value\nclass T(unittest.TestCase):\n def test_value(self): self.assertEqual(value(),2)\n");
 return {root,repo};
}
function laneFixture(f){
 const jobRoot=path.join(f.root,"jobs"),requests=[];
 const lane=createSandboxVerificationLane({jobRoot,wait:async({jobId})=>{
  const dir=path.join(jobRoot,"jobs",jobId),req=JSON.parse(fs.readFileSync(path.join(dir,"request.json"))),snapshot=path.join(dir,"repo");
  const action=resolveAction(snapshot,req.action,req.args);requests.push({action:req.action,required:req.source_snapshot.manifest});
  const r=cp.spawnSync(action.command,action.args,{cwd:snapshot,encoding:"utf8",timeout:15000,shell:false});
  assert.ok(Number.isInteger(r.status),String(r.error||r.stderr));
  return {schema:"debugai.sandbox-result/v1",job_id:jobId,action:req.action,pass:r.status===0,code:r.status,command:action.label,stdout:r.stdout,stderr:r.stderr,snapshot:req.source_snapshot,candidate_snapshot:req.candidate_snapshot,candidate_construction:req.candidate_snapshot?"MATERIALIZED_VERIFIED":"NOT_CONFIGURED",snapshot_qualification:"MATERIALIZED_ENTRIES_MATCH",timed_out:false,isolation:{backend:"sidecar+landlock+seccomp",network:"LANDLOCK_TCP_DENY+SECCOMP_SOCKET_DENY"}};
 }});
 return{lane,requests};
}
test("mixed source inventory and candidate run both declared Node and stdlib Python oracles",async t=>{
 const f=fixture(t),inv=testInventory(f.repo);
 assert.equal(inv.python?.status,"AVAILABLE_STDLIB_DISCOVERY");assert.ok(inv.checks.some(x=>x.name==="python:test"));
 const ev=initialInvestigationEvidence(f.repo,{request:"fix value.py",candidatePaths:["value.py"]});
 for(const n of ["tests/value.test.cjs","tests/test_value.py"])assert.ok(ev.records.some(x=>x.kind==="initial_source"&&x.value.path===n));
 assert.deepEqual(configuredChecks(f.repo).map(x=>x.action),["package.test","python.unittest"]);
 const {lane,requests}=laneFixture(f),before=await lane.collect(f.repo);
 assert.equal(before.status,"FINAL_INVALID");assert.deepEqual(before.checks.map(x=>x.status),["PASS","FAIL"]);
 const proposal=preparePatchCandidate({repo:f.repo,selectedPaths:["value.py"],task:"fix Python result",requestHash:"1".repeat(64),stage:"debug",result:{operations:[{type:"replace",path:"value.py",old:"return 1",new:"return 2"}]}});
 const after=await lane.collectCandidate(proposal);assert.equal(after.status,"FINAL_VALID");assert.deepEqual(after.checks.map(x=>x.status),["PASS","PASS","PASS"]);
 assert.deepEqual(requests.map(x=>x.action),["package.test","python.unittest","python.check","package.test","python.unittest"]);
 assert.match(fs.readFileSync(path.join(f.repo,"value.py"),"utf8"),/return 1/);
});
test("mixed unqualified Python dependency does not become green merely by Node PASS; independent Node check still runs",async t=>{
 const f=fixture(t);fs.writeFileSync(path.join(f.repo,"requirements.txt"),"pytest==9\n");
 const {lane,requests}=laneFixture(f),out=await lane.collect(f.repo);assert.equal(out.status,"NOT_CONFIGURED");
 assert.ok(out.pending_checks.some(x=>x.reason==="DEPENDENCY_QUALIFICATION_REQUIRED"));assert.deepEqual(requests.map(x=>x.action),["package.test"]);
 const proposal=preparePatchCandidate({repo:f.repo,selectedPaths:["value.js"],task:"js change",requestHash:"1".repeat(64),stage:"debug",result:{operations:[{type:"replace",path:"value.js",old:"42",new:"42 /* same */"}]}});
 const checked=await lane.collectCandidate(proposal);assert.equal(checked.status,"NOT_CONFIGURED");assert.ok(checked.pending_checks.some(x=>x.reason==="DEPENDENCY_QUALIFICATION_REQUIRED"));
});
test("existing postapproval verifier does not accept mixed Node-only results or partly skipped Python tests",t=>{
 const f=fixture(t),r=runChecks(f.repo);
 assert.equal(passed(r),false);assert.ok(r.some(x=>x.name==="python:test"&&x.status==="FAIL"));
 fs.writeFileSync(path.join(f.repo,"value.py"),"def value():\n    return 2\n");
 assert.equal(passed(runChecks(f.repo)),true);
 fs.appendFileSync(path.join(f.repo,"tests","test_value.py")," @unittest.skip('required unavailable')\n def test_required(self): pass\n");
 assert.equal(passed(runChecks(f.repo)),false);
});
test("unqualified Node dependencies don't stop independent stdlib Python candidate check or become green",async t=>{
 const f=fixture(t);
 fs.writeFileSync(path.join(f.repo,"package.json"),JSON.stringify({private:true,dependencies:{"unprovisioned-package":"1.0.0"},scripts:{test:"node --test tests/value.test.cjs"}}));
 const proposal=preparePatchCandidate({repo:f.repo,selectedPaths:["value.py"],task:"fix python value",requestHash:"1".repeat(64),stage:"debug",result:{operations:[{type:"replace",path:"value.py",old:"return 1",new:"return 2"}]}});
 const {lane,requests}=laneFixture(f),result=await lane.collectCandidate(proposal);
 assert.equal(result.status,"NOT_CONFIGURED");assert.deepEqual(requests.map(x=>x.action),["python.check","python.unittest"]);
 assert.ok(result.pending_checks.some(x=>x.reason==="CANDIDATE_DEPENDENCIES_NOT_QUALIFIED"));
 assert.ok(result.checks.every(x=>x.status==="PASS"));
});
test("candidate touching Python without any bounded python oracle cannot claim full verification from Node checks",async t=>{
 const f=fixture(t);
 fs.unlinkSync(path.join(f.repo,"tests","test_value.py"));
 const proposal=preparePatchCandidate({repo:f.repo,selectedPaths:["value.py"],task:"fix python without existing oracle",requestHash:"1".repeat(64),stage:"debug",result:{operations:[{type:"replace",path:"value.py",old:"return 1",new:"return 2"}]}});
 const {lane,requests}=laneFixture(f),result=await lane.collectCandidate(proposal);
 assert.equal(result.status,"NOT_CONFIGURED");assert.ok(result.pending_checks.some(x=>x.reason==="NO_ROOT_UNITTEST_CANDIDATES"));
 assert.deepEqual(requests.map(x=>x.action),["python.check","package.test"]);
});
