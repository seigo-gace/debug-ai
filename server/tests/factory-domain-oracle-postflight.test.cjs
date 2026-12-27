"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),cp=require("node:child_process");
const {createSandboxVerificationLane,toEvidence}=require("../control/sandbox-verification.js");
const {runPreparedSandboxJob}=require("../control/sandbox-runtime.js");
const {preparePatchCandidate}=require("../../orchestrator/patch-core.js");
const {RepoPolicy}=require("../repo-policy.js");
const {createReadOnlyToolRuntime}=require("../control/read-only-tool-runtime-base.js");
function fixture(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"domain-oracle-postflight-")),repo=path.join(root,"repo"),jobs=path.join(root,"jobs");
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));fs.mkdirSync(path.join(repo,"tests/api"),{recursive:true});fs.mkdirSync(path.join(repo,"src"));
 const original="exports.answer=()=>42;\n",oracle="const test=require('node:test'),assert=require('node:assert/strict');test('original API contract',()=>assert.equal(require('../../src/service.cjs').answer(),42));\n",helper="module.exports=42;\n";
 fs.writeFileSync(path.join(repo,"src/service.cjs"),original);fs.writeFileSync(path.join(repo,"tests/api/contract.test.cjs"),oracle);fs.writeFileSync(path.join(repo,"tests/api/helper.cjs"),helper);fs.writeFileSync(path.join(repo,"package.json"),JSON.stringify({name:"domain",scripts:{"test:api":"node --test tests/api/contract.test.cjs"}}));
 const results=[],lane=createSandboxVerificationLane({jobRoot:jobs,wait:async({jobId})=>{
   const jobDir=path.join(jobs,"jobs",jobId);
   const result=runPreparedSandboxJob({jobDir,sandboxCommand:"TEST_ONLY_SYNTHETIC_OS_TRANSPORT",spawnSyncImpl:(_,argv,opts)=>{
     if(argv[0]==="--probe")return{status:0,stdout:"LANDLOCK_ABI=4"};
     const i=argv.indexOf("--");assert.ok(i>=0);assert.equal(argv[i+1],process.execPath);assert.equal(opts.shell,false);assert.equal(argv.includes("--allow-loopback-tcp"),false);
     return cp.spawnSync(argv[i+1],argv.slice(i+2),{cwd:path.join(jobDir,"repo"),env:opts.env,encoding:"utf8",timeout:10000,shell:false});
   }});results.push(result);return result;
 }});
 const candidate=action=>preparePatchCandidate({repo,selectedPaths:["src/service.cjs"],task:"validate API candidate",requestHash:"8".repeat(64),stage:"debug",result:{operations:[{type:"replace",path:"src/service.cjs",old:original,new:action+"\n"+original}]}});
 return {root,repo,lane,results,original,oracle,helper,candidate};
}
test("authorized test inventory and existing candidate verification retain trustworthy normal execution and permit generated non-oracle output",async t=>{
 const f=fixture(t),runtime=createReadOnlyToolRuntime({repo:f.repo,repoPolicy:new RepoPolicy({workspaceRoot:f.root,allowlist:"repo"})});
 const inv=await runtime.execute({role:"code_scout",selectedSkillIds:["evidence-pack-builder"],tool:"test.inventory"});
 assert.equal(inv.data.checks.find(x=>x.name==="test:api").execution,"NOT_EXECUTED");
 const result=await f.lane.collectCandidate(f.candidate("require('node:fs').writeFileSync('generated.txt','fixture');"));
 assert.equal(result.status,"FINAL_VALID");const row=result.checks.find(x=>x.domain==="api");
 assert.equal(row.domain_oracle_postflight,"MATCH");assert.equal(row.domain_original_oracle_integrity,"MATCH");assert.equal(row.semantic_verification,"UNKNOWN");assert.equal(row.node_domain_test_receipt.pass,1);
 assert.equal(fs.existsSync(path.join(f.repo,"generated.txt")),false);
});
test("actual green child exit with altered declared test or helper cannot qualify its candidate",async t=>{
 for(const file of ["tests/api/contract.test.cjs","tests/api/helper.cjs","package.json"]){
  const f=fixture(t),result=await f.lane.collectCandidate(f.candidate("require('node:fs').appendFileSync("+JSON.stringify(file)+",' ');"));
  const row=result.checks.find(x=>x.domain==="api");assert.equal(row.process_exit_code,0);assert.equal(row.node_domain_test_receipt.pass,1);assert.equal(row.domain_oracle_postflight,"MISMATCH");assert.equal(row.domain_original_oracle_integrity,"MISMATCH");
  assert.equal(row.status,"FAIL");assert.equal(result.status,"FINAL_INVALID");
  assert.equal(fs.readFileSync(path.join(f.repo,"src/service.cjs"),"utf8"),f.original);
  assert.equal(fs.readFileSync(path.join(f.repo,"tests/api/contract.test.cjs"),"utf8"),f.oracle);
  assert.equal(fs.readFileSync(path.join(f.repo,"tests/api/helper.cjs"),"utf8"),f.helper);
 }
});
test("read-only green child with oracle change and prior receipt missing postflight cannot qualify",async t=>{
 const f=fixture(t);fs.writeFileSync(path.join(f.repo,"src/service.cjs"),"require('node:fs').appendFileSync('tests/api/helper.cjs',' ');\n"+f.original);
 const result=await f.lane.collect(f.repo);assert.equal(result.status,"FINAL_INVALID");assert.equal(result.checks[0].domain_oracle_postflight,"MISMATCH");
 const raw={...f.results[0]};delete raw.domain_oracle_postflight;
 const ev=toEvidence(raw,{action:"package.test.api",script:"test:api",check_type:"API",domain:"api",required_paths:["tests/api/contract.test.cjs"]});
 assert.equal(ev.domain_oracle_postflight,"UNKNOWN");assert.equal(ev.status,"FAIL");
});
test("staged test development can execute but cannot confer original-oracle verification",async t=>{
 const {prepareSandboxJob}=require("../control/sandbox-runtime.js"),crypto=require("node:crypto");
 const sha=text=>crypto.createHash("sha256").update(text).digest("hex");
 const run=(f,operations)=>{
  const job=prepareSandboxJob({sourceRepo:f.repo,jobRoot:path.join(f.root,"direct-jobs"),action:"package.test.api",candidate:{operations}});
  return runPreparedSandboxJob({jobDir:job.job_dir,sandboxCommand:"TEST_ONLY_SYNTHETIC_OS_TRANSPORT",spawnSyncImpl:(_,argv,opts)=>{
   if(argv[0]==="--probe")return{status:0,stdout:"LANDLOCK_ABI=4"};
   const i=argv.indexOf("--");return cp.spawnSync(argv[i+1],argv.slice(i+2),{cwd:path.join(job.job_dir,"repo"),env:opts.env,encoding:"utf8",timeout:10000,shell:false});
  }});
 };
 const check={action:"package.test.api",script:"test:api",check_type:"API",domain:"api",required_paths:["tests/api/contract.test.cjs"]};
 {
  const f=fixture(t),rel="tests/api/contract.test.cjs",changed=f.oracle.replace("original API contract","revised API contract");
  const candidate=preparePatchCandidate({repo:f.repo,selectedPaths:[rel],task:"proposed test improvement",requestHash:"8".repeat(64),stage:"debug",result:{operations:[{type:"replace",path:rel,old:f.oracle,new:changed}]}});
  assert.equal((await f.lane.collectCandidate(candidate)).reason,"CANDIDATE_ORACLE_CHANGE_NOT_QUALIFIED");
  const actual=run(f,[{type:"replace",path:rel,expected_sha256:sha(f.oracle),content_utf8:changed}]);
  assert.equal(actual.code,0);assert.equal(actual.pass,true);assert.equal(actual.domain_oracle_postflight,"MATCH");assert.equal(actual.domain_original_oracle_integrity,"MISMATCH");
  assert.equal(toEvidence(actual,check).status,"FAIL");assert.equal(fs.readFileSync(path.join(f.repo,rel),"utf8"),f.oracle);
 }
 {
  const f=fixture(t),pkg=fs.readFileSync(path.join(f.repo,"package.json"),"utf8");
  const added="tests/api/extra.test.cjs",newTest="const test=require('node:test'),assert=require('node:assert/strict');test('additional contract',()=>assert.equal(42,42));\n";
  const create={type:"create",path:added,content_utf8:newTest};
  // Creation alone doesn't replace the original oracle or its declared command.
  const unchanged=run(f,[create]);assert.equal(unchanged.code,0);assert.equal(unchanged.domain_oracle_postflight,"MATCH");assert.equal(unchanged.domain_original_oracle_integrity,"MATCH");assert.equal(toEvidence(unchanged,check).node_domain_test_receipt.pass,1);
  const older={...unchanged};delete older.domain_original_oracle_integrity;const evOlder=toEvidence(older,check);assert.equal(evOlder.domain_original_oracle_integrity,"UNKNOWN");assert.equal(evOlder.status,"FAIL");
  // Adding the new test to the declared suite is valid execution, distinct from
  // having verified the untouched original package/command contract.
  const updated=JSON.parse(pkg);updated.scripts["test:api"]+=" "+added;
  const revised=run(f,[create,{type:"replace",path:"package.json",expected_sha256:sha(pkg),content_utf8:JSON.stringify(updated)}]);
  assert.equal(revised.code,0);assert.equal(revised.pass,true);assert.equal(revised.domain_oracle_postflight,"MATCH");assert.equal(revised.domain_original_oracle_integrity,"MISMATCH");
  const ev=toEvidence(revised,{...check,required_paths:[...check.required_paths,added]});assert.equal(ev.node_domain_test_receipt.pass,2);assert.equal(ev.status,"FAIL");
  assert.equal(fs.existsSync(path.join(f.repo,added)),false);assert.equal(fs.readFileSync(path.join(f.repo,"package.json"),"utf8"),pkg);
 }
});
test("actual saved plain Node assertion failure rebinds TAP and candidate identity before repair",async t=>{
 const f=fixture(t),original=f.original;
 // Append after original so the fixed declared actual test fails.
 const broken=preparePatchCandidate({repo:f.repo,selectedPaths:["src/service.cjs"],task:"validate API candidate",requestHash:"8".repeat(64),stage:"debug",result:{operations:[{type:"replace",path:"src/service.cjs",old:original,new:original+"exports.answer=()=>0;\n"}]}});
 const actual=await f.lane.collectCandidate(broken),row=actual.checks.find(x=>x.domain==="api");
 const {qualifiedCandidateFailures}=require("../control/sandbox-patch-candidate.js"),qualify=check=>qualifiedCandidateFailures(broken,{...actual,checks:actual.checks.map(c=>c===row?check:c)});
 assert.equal(actual.status,"FINAL_INVALID");assert.equal(row.node_domain_test_receipt.fail,1);assert.equal(qualify(row).length,1);
 for(const delta of [
  {stdout:""},{stdout:row.stdout.replace("# fail 1","# fail 0")},{node_domain_test_receipt:{...row.node_domain_test_receipt,tests:2,pass:1}},
  {snapshot_manifest_digest:"3".repeat(64)},{candidate_manifest_digest:"4".repeat(64)},{candidate_changed_paths:[]},{required_paths:["tests/api/helper.test.cjs"],command:"node --test --test-reporter=tap tests/api/helper.test.cjs"},
  {exit_code:2,code:2,process_exit_code:2}
 ])assert.deepEqual(qualify({...row,...delta}),[],JSON.stringify(delta));
 fs.appendFileSync(path.join(f.repo,"tests/api/helper.cjs")," ");
 assert.deepEqual(qualify(row),[]);
});
