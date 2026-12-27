'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),cp=require('node:child_process'),crypto=require('node:crypto');
const {createSandboxVerificationLane,configuredChecks,toEvidence}=require('../control/sandbox-verification.js'),{runPreparedSandboxJob}=require('../control/sandbox-runtime.js'),{preparePatchCandidate}=require('../../orchestrator/patch-core.js');
const src='src/value.cjs',red='exports.value=()=>1;\n',green='exports.value=()=>2;\n',target='tests/value.test.cjs';
function setup(t,script,body){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'b18-node-')),repo=path.join(root,'repo'),jobs=path.join(root,'jobs');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const files={'package.json':JSON.stringify({name:'legacy-node-fixture',scripts:{test:script}}),[src]:red,...(body!==null?{[target]:body}:{})};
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
test('actual legacy npm Node TAP zero tests or all skipped cannot give verified candidate',async t=>{
 for(const [script,body] of [['node --test --test-reporter=tap',null],['node --test --test-reporter=tap',"require('node:test').skip('original skip',()=>{});"]]){
  const f=setup(t,script,body),result=await f.lane.collectCandidate(f.candidate()),row=result.checks.find(c=>c.name==='sandbox:test');assert.equal(row.exit_code,0);assert.equal(row.generic_node_test_receipt,undefined);assert.match(row.stdout,/TAP version 13/);assert.equal(result.status,'FINAL_INVALID',JSON.stringify({status:result.status,stdout:row.stdout}));
  assert.equal(row.legacy_node_tap_observation.status,'NOT_VERIFIED');assert.equal(row.legacy_node_tap_observation.authority,'NEGATIVE_ONLY_NOT_TYPED_ORACLE');assert.equal(row.status,'FAIL');assert.equal(f.calls.filter(c=>c.action==='package.test').length,1);
  for(const [p,s] of Object.entries(f.files))assert.equal(fs.readFileSync(path.join(f.repo,p),'utf8'),s);
 }
});
test('legacy actual Node pass retains process-only behavior, unsupported framework stdout not reclassified',async t=>{
 const f=setup(t,'node --test '+target,"require('node:test')('original behavior',()=>require('node:assert/strict').equal(require('../src/value.cjs').value(),2));");
 const before=await f.lane.collect(f.repo);assert.equal(before.status,'FINAL_INVALID');const result=await f.lane.collectCandidate(f.candidate()),row=result.checks.find(c=>c.name==='sandbox:test');assert.equal(result.status,'FINAL_VALID');assert.equal(row.generic_node_test_receipt,undefined);assert.equal(row.legacy_node_tap_observation,undefined);assert.equal(row.status,'PASS');
 const raw=f.raws.at(-1),check=configuredChecks(f.repo).find(c=>c.action==='package.test');assert.equal(toEvidence({...raw,stdout:'unknown other test framework output'},check).status,'PASS');
 assert.equal(toEvidence({...raw,stdout:'TAP version 13\n# tests 0\n# pass 0\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0\n'}, {action:'package.test',script:'test',check_type:'UNIT'}).status,'PASS');
});
