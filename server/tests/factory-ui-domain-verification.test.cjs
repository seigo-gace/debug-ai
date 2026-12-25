"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),cp=require("node:child_process");
const {RepoPolicy}=require("../repo-policy.js");
const {createReadOnlyToolRuntime,assertToolResultIntegrity}=require("../control/read-only-tool-runtime-base.js");
const {createSandboxVerificationLane}=require("../control/sandbox-verification.js");
const {runPreparedSandboxJob,resolveAction}=require("../control/sandbox-runtime.js");
const {qualifiedCandidateFailures}=require("../control/sandbox-patch-candidate.js");
const {preparePatchCandidate}=require("../../orchestrator/patch-core.js");
const {operationKind}=require("../../orchestrator/effect-ledger.js");
const manifest={name:"ui-fixture",scripts:{"test:api":"node --test tests/api/route.test.cjs","test:ui":"node --test tests/ui/form.test.cjs"}};
const source=`exports.submit=body=>new URLSearchParams(body).get('title')||'';exports.render=title=>'<output>'+title+'</output>';`;
const oracle=`const test=require('node:test'),assert=require('node:assert/strict'),{submit,render}=require('../../src/form.cjs');
test('form values survive decoding and appear in the right output',()=>assert.equal(render(submit('title=hello%20world')),'<output>hello world</output>'));
test('blank form reports required field without success output',()=>assert.equal(render(submit('title=')),'<output role="alert">Required</output>'));`;
function fixture(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"factory-ui-")),repo=path.join(root,"repo");
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 for(const dir of ["src","tests/api","tests/ui",".git"])fs.mkdirSync(path.join(repo,dir),{recursive:true});
 fs.writeFileSync(path.join(repo,"package.json"),JSON.stringify(manifest));
 fs.writeFileSync(path.join(repo,"src/form.cjs"),source);
 fs.writeFileSync(path.join(repo,"tests/ui/form.test.cjs"),oracle);
 fs.writeFileSync(path.join(repo,"tests/api/route.test.cjs"),`const test=require('node:test'),assert=require('node:assert/strict');test('HTTP response media type contract',()=>{const r=new Response('ok',{headers:{'content-type':'text/html'}});assert.equal(r.status,200);assert.equal(r.headers.get('content-type'),'text/html');});`);
 return {root,repo,jobRoot:path.join(root,"jobs")};
}
// Real native Node execution on actual materialized snapshot; OS helper is
// explicitly substituted (Landlock probe unavailable in this environment).
// No browser or DOM is claimed: form value/HTML contract only.
function lane(f,observed=[]){
 return createSandboxVerificationLane({jobRoot:f.jobRoot,wait:async({jobId})=>{
  const jobDir=path.join(f.jobRoot,"jobs",jobId),request=JSON.parse(fs.readFileSync(path.join(jobDir,"request.json")));
  return runPreparedSandboxJob({jobDir,sandboxCommand:"TEST_ONLY_SYNTHETIC_OS_TRANSPORT",spawnSyncImpl:(_,argv,opts)=>{
   if(argv[0]==="--probe")return {status:0,stdout:"LANDLOCK_ABI=4"};
   const i=argv.indexOf("--");assert.ok(i>=0);assert.equal(argv.includes("--allow-loopback-tcp"),false);assert.equal(argv.includes("--node-modules"),false);assert.equal(argv[i+1],process.execPath);assert.equal(opts.shell,false);
   const r=cp.spawnSync(argv[i+1],argv.slice(i+2),{cwd:path.join(jobDir,"repo"),env:opts.env,encoding:"utf8",timeout:10000,shell:false});
   assert.ok(Number.isInteger(r.status),String(r.error||r.stderr));observed.push({action:request.action,code:r.status});return r;
  }});
 }});
}
function candidate(f,replacement){
 return preparePatchCandidate({repo:f.repo,selectedPaths:["src/form.cjs"],task:"preserve form value and report required field",requestHash:"7".repeat(64),stage:"debug",result:{operations:[{type:"replace",path:"src/form.cjs",old:"'<output>'+title+'</output>'",new:replacement}]}});
}
test("declared UI oracle cannot hide behind unrelated passing API check; actual candidate proof and refix receipt",async t=>{
 const f=fixture(t),actions=[],l=lane(f,actions);
 // Before correction, the existing route falsely reports only API PASS.
 const baseline=await l.collect(f.repo);
 assert.equal(baseline.status,"FINAL_INVALID");assert.deepEqual(actions,[{action:"package.test.api",code:0},{action:"package.test.ui",code:1}]);
 const inv=await createReadOnlyToolRuntime({repo:f.repo,repoPolicy:new RepoPolicy({workspaceRoot:f.root})}).execute({role:"code_scout",selectedSkillIds:["evidence-pack-builder"],tool:"test.inventory"});
 assertToolResultIntegrity(inv);assert.deepEqual(inv.data.checks.filter(x=>x.name==="test:ui").map(x=>[x.configured,x.execution]),[[true,"NOT_EXECUTED"]]);
 assert.equal(operationKind("package.test.ui"),"SANDBOX_EXECUTION");
 const bad=candidate(f,"'<output>'+title.trim()+'</output>'"),failed=await l.collectCandidate(bad);
 assert.equal(failed.status,"FINAL_INVALID");
 const qualified=qualifiedCandidateFailures(bad,failed);assert.equal(qualified.length,1);assert.equal(qualified[0].domain,"ui");
 const good=candidate(f,"title?'<output>'+title+'</output>':'<output role=\"alert\">Required</output>'"),fixed=await l.collectCandidate(good);
 assert.equal(fixed.status,"FINAL_VALID");
 const check=fixed.checks.find(x=>x.domain==="ui");assert.equal(check.node_domain_test_receipt.pass,2);assert.equal(check.node_domain_test_receipt.status,"COMPLETED");assert.equal(check.domain_original_oracle_integrity,"MATCH");assert.equal(check.domain_oracle_postflight,"MATCH");assert.equal(check.semantic_verification,"UNKNOWN");
 assert.equal(fs.readFileSync(path.join(f.repo,"src/form.cjs"),"utf8"),source);assert.equal(fs.readFileSync(path.join(f.repo,"tests/ui/form.test.cjs"),"utf8"),oracle);
});
test("unsupported UI/browser declarations are pending, never executed through shell or silently accepted",async t=>{
 const f=fixture(t);
 for(const declaration of ["playwright test","node --test tests/ui/form.test.cjs && echo pass","node --test tests/ui/*.test.cjs","node --test tests/api/route.test.cjs"]){
  fs.writeFileSync(path.join(f.repo,"package.json"),JSON.stringify({...manifest,scripts:{...manifest.scripts,"test:ui":declaration}}));
  const actions=[],result=await lane(f,actions).collect(f.repo);
  assert.equal(result.status,"NOT_CONFIGURED");assert.deepEqual(actions,[{action:"package.test.api",code:0}]);assert.ok(result.pending_checks.some(c=>c.name==="sandbox:test:ui"&&c.status==="NOT_RUN"&&c.reason==="DOMAIN_TEST_COMMAND_NOT_QUALIFIED"));
  assert.throws(()=>resolveAction(f.repo,"package.test.ui",{}),/SANDBOX_DOMAIN_TEST_NOT_QUALIFIED/);
 }
 fs.writeFileSync(path.join(f.repo,"package.json"),JSON.stringify(manifest));assert.throws(()=>resolveAction(f.repo,"package.test.ui",{command:"anything"}),/SANDBOX_DOMAIN_ACTION_ARGS_INVALID/);
 fs.unlinkSync(path.join(f.repo,"tests/ui/form.test.cjs"));fs.symlinkSync("../api/route.test.cjs",path.join(f.repo,"tests/ui/form.test.cjs"));
 const actions=[],linked=await lane(f,actions).collect(f.repo);assert.equal(linked.status,"NOT_CONFIGURED");assert.equal(linked.pending_checks[0].reason,"DOMAIN_TEST_PATH_NOT_QUALIFIED");assert.deepEqual(actions,[{action:"package.test.api",code:0}]);
});
