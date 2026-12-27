'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),cp=require('node:child_process'),crypto=require('node:crypto');
const {createSandboxVerificationLane,configuredChecks,toEvidence}=require('../control/sandbox-verification.js'),{runPreparedSandboxJob}=require('../control/sandbox-runtime.js'),{preparePatchCandidate}=require('../../orchestrator/patch-core.js');
const src='src/value.cjs',red='exports.value=()=>1;\n',green='exports.value=()=>2;\n',target='checks/test_value.py';
function setup(t,script,body){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'legacy-python-')),repo=path.join(root,'repo'),jobs=path.join(root,'jobs');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const files={'package.json':JSON.stringify({name:'legacy-python-fixture',scripts:{test:script}}),[src]:red,...(body!==null?{[target]:body}:{})};
 for(const [p,s] of Object.entries(files)){const f=path.join(repo,p);fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,s);}
 const calls=[],raws=[],lane=createSandboxVerificationLane({jobRoot:jobs,wait:async({jobId})=>{
  const jobDir=path.join(jobs,'jobs',jobId),request=JSON.parse(fs.readFileSync(path.join(jobDir,'request.json')));const r=runPreparedSandboxJob({jobDir,sandboxCommand:'TEST_ONLY_SYNTHETIC_OS_TRANSPORT',spawnSyncImpl:(_,argv,opts)=>{
   if(argv[0]==='--probe')return{status:0,stdout:'LANDLOCK_ABI=4'};
   const i=argv.indexOf('--');assert.equal(opts.shell,false);const exe=argv[i+1],args=argv.slice(i+2);
   if(exe==='npm'){assert.deepEqual(args,['run','test']);assert.deepEqual(JSON.parse(fs.readFileSync(path.join(jobDir,'repo','package.json'))).scripts,{test:script});}
   const res=cp.spawnSync(exe,args,{cwd:path.join(jobDir,'repo'),env:{...opts.env,PATH:path.dirname(process.execPath)+':'+process.env.PATH,npm_config_offline:'true',npm_config_audit:'false',npm_config_fund:'false',NO_PROXY:'127.0.0.1,localhost'},encoding:'utf8',timeout:10000,shell:false});assert.ok(Number.isInteger(res.status),String(res.error||res.stderr));calls.push({action:request.action,code:res.status});return res;
  }});raws.push(r);return r;
 }});
 return {repo,files,lane,calls,raws,candidate:()=>preparePatchCandidate({repo,selectedPaths:[src],task:'fix value',requestHash:crypto.createHash('sha256').update('value').digest('hex'),stage:'debug',result:{operations:[{type:'replace',path:src,old:red,new:green}]}})};
}
const script="python3 -B -m unittest discover -s checks";
const noTests="# Original file exists but contains no test method.\n";
const allSkipped="import unittest\nclass Original(unittest.TestCase):\n    @unittest.skip('original skip')\n    def test_value(self): pass\n";
const positive="import subprocess, unittest\nclass Original(unittest.TestCase):\n    def test_value(self):\n        self.assertEqual(subprocess.check_output(['node','-e',\"process.stdout.write(String(require('./src/value.cjs').value()))\"],text=True),'2')\n";
test("actual legacy npm Python unittest zero or all skipped cannot verify candidate",async t=>{
 const {discoverPythonChecks}=require("../../orchestrator/python-verification.js");
 for(const [body,reason] of [[allSkipped,"LEGACY_PYTHON_UNITTEST_ALL_SKIPPED"],[noTests,"LEGACY_PYTHON_UNITTEST_ZERO_TESTS"]]){
  const f=setup(t,script,body);assert.equal(discoverPythonChecks(f.repo).detected,false);
  const result=await f.lane.collectCandidate(f.candidate()),row=result.checks.find(c=>c.name==="sandbox:test");
  assert.equal(row.python_test_receipt,undefined);assert.match(row.stderr,/Ran [01] tests?/);
  if(body===noTests&&row.exit_code!==0){assert.equal(result.status,"FINAL_INVALID");assert.equal(row.status,"FAIL");assert.equal(row.legacy_python_unittest_observation,undefined);continue;}
  assert.equal(row.exit_code,0);
  assert.equal(result.status,"FINAL_INVALID",JSON.stringify({status:result.status,stdout:row.stdout,stderr:row.stderr}));
  assert.equal(row.legacy_python_unittest_observation.status,"NOT_VERIFIED");assert.equal(row.legacy_python_unittest_observation.reason,reason);
  assert.equal(row.legacy_python_unittest_observation.authority,"NEGATIVE_ONLY_NOT_TYPED_ORACLE");assert.equal(row.status,"FAIL");assert.equal(f.calls.filter(c=>c.action==="package.test").length,1);
  const readOnly=await f.lane.collect(f.repo);assert.equal(readOnly.status,"FINAL_INVALID");
  for(const [p,s] of Object.entries(f.files))assert.equal(fs.readFileSync(path.join(f.repo,p),"utf8"),s);
 }
});
test("actual legacy npm Python positive remains process-only, no unsupported framework reclassification",async t=>{
 const f=setup(t,script,positive),before=await f.lane.collect(f.repo);assert.equal(before.status,"FINAL_INVALID");
 const result=await f.lane.collectCandidate(f.candidate()),row=result.checks.find(c=>c.name==="sandbox:test");assert.equal(result.status,"FINAL_VALID");assert.equal(row.status,"PASS");assert.match(row.stderr,/Ran 1 test/);assert.equal(row.python_test_receipt,undefined);assert.equal(row.legacy_python_unittest_observation,undefined);
 const raw=f.raws.at(-1),check=configuredChecks(f.repo).find(c=>c.action==="package.test");
 const zero="\n----------------------------------------------------------------------\nRan 0 tests in 0.000s\n\nOK\n";
 // Synthetic older-runner exit-zero report: this local CP312 CLI exits 5
 // for zero tests; do not claim an actual CP311 run.
 const legacyZero=toEvidence({...raw,stderr:zero},check);assert.equal(legacyZero.status,"FAIL");assert.equal(legacyZero.legacy_python_unittest_observation.reason,"LEGACY_PYTHON_UNITTEST_ZERO_TESTS");
 const duplicate=zero+zero;assert.equal(toEvidence({...raw,stderr:duplicate},check).status,"PASS");
 const malformed="s\n----------------------------------------------------------------------\nRan 2 tests in 0.000s\n\nOK (skipped=2)\n";
 assert.equal(toEvidence({...raw,stderr:malformed},check).status,"PASS");
 assert.equal(toEvidence({...raw,stderr:zero,stdout:"unrelated runner output"},check).status,"PASS");
 assert.equal(toEvidence({...raw,stderr:zero},{action:"package.test",script:"test",check_type:"UNIT"}).status,"PASS");
 assert.equal(toEvidence({...raw,stderr:"unrelated framework report"},check).status,"PASS");
});


test("legacy Python negative observation scope never expands a custom runner or lifecycle",async t=>{
 const {discoverLegacyPythonUnittestCheck}=require("../../orchestrator/python-verification.js"),f=setup(t,script,positive);
 const pkg=JSON.parse(fs.readFileSync(path.join(f.repo,"package.json")));
 assert.ok(discoverLegacyPythonUnittestCheck(f.repo,pkg));
 for(const scripts of [{test:script,pretest:"custom"},{test:script,posttest:"custom"},{test:"python3 -B -m unittest discover -s ../outside"},{test:"python3 -B -m unittest discover -s checks && echo done"},{test:"pytest checks"}])
  assert.equal(discoverLegacyPythonUnittestCheck(f.repo,{scripts}),null);
 fs.writeFileSync(path.join(f.repo,"unittest.py"),"# shadowed module");
 assert.equal(discoverLegacyPythonUnittestCheck(f.repo,pkg),null);
});
