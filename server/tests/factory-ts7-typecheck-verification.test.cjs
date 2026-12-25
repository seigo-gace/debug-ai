"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),cp=require("node:child_process");
const {createSandboxVerificationLane}=require("../control/sandbox-verification.js"),{runPreparedSandboxJob}=require("../control/sandbox-runtime.js"),{preparePatchCandidate}=require("../../orchestrator/patch-core.js");
const {writeSandboxDependencyProvenance}=require("../control/sandbox-artifact-provision.js");
const pkg={name:"fixture",version:"1.0.0",private:true,scripts:{typecheck:"tsc --noEmit"},devDependencies:{typescript:"7.0.2"}};
const config={compilerOptions:{strict:true,noEmit:true,target:"ES2022",module:"CommonJS",types:[]},files:["src/value.ts"]};
function fixture(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"factory-ts7-check-")),repo=path.join(root,"repo"),owner=path.join(root,"owner");
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));fs.mkdirSync(path.join(repo,"src"),{recursive:true});fs.mkdirSync(owner);
 fs.writeFileSync(path.join(repo,"package.json"),JSON.stringify(pkg));fs.writeFileSync(path.join(repo,"tsconfig.json"),JSON.stringify(config));fs.writeFileSync(path.join(repo,"src/value.ts"),'export const value: number = "wrong";\n');
 // Existing exact owner package installation and provenance, no new install.
 const product=path.resolve(__dirname,"../..");fs.copyFileSync(path.join(product,"package.json"),path.join(owner,"package.json"));fs.symlinkSync(fs.realpathSync(path.join(product,"node_modules")),path.join(owner,"node_modules"),"dir");
 writeSandboxDependencyProvenance({repositoryRoot:owner});
 return{root,repo,owner,jobRoot:path.join(root,"jobs")};
}
function lane(f,commands=[]){return createSandboxVerificationLane({jobRoot:f.jobRoot,wait:async({jobId})=>{
 const jobDir=path.join(f.jobRoot,"jobs",jobId);
 return runPreparedSandboxJob({jobDir,runtimeRoot:f.owner,sandboxCommand:"TEST_ONLY_SYNTHETIC_OS_TRANSPORT",spawnSyncImpl:(_,argv,opts)=>{
  if(argv[0]==="--probe")return {status:0,stdout:"LANDLOCK_ABI=4"};
  const i=argv.indexOf("--");assert.ok(i>=0);assert.equal(argv.includes("--allow-loopback-tcp"),false);assert.equal(opts.shell,false);
  if(argv[i+1]!=="python3"){const mount=argv[argv.indexOf("--node-modules")+1];assert.match(mount,/\/typescript-linux-x64\/lib$/);assert.equal(argv[i+1],path.join(mount,"tsc"));assert.equal(opts.env.NODE_PATH,undefined);}else assert.equal(argv.includes("--node-modules"),false);
  const r=cp.spawnSync(argv[i+1],argv.slice(i+2),{cwd:path.join(jobDir,"repo"),encoding:"utf8",timeout:15000,env:opts.env,shell:false});assert.ok(Number.isInteger(r.status),String(r.error||r.stderr));commands.push(r.status);return r;
 }});
}});}
test("exact dependency-only TS7 project uses existing native compiler for actual candidate diagnosis and corrected typecheck",async t=>{
 const f=fixture(t),commands=[],l=lane(f,commands),candidate=newText=>preparePatchCandidate({repo:f.repo,selectedPaths:["src/value.ts"],task:"fix original type",requestHash:"8".repeat(64),stage:"debug",result:{operations:[{type:"replace",path:"src/value.ts",old:'"wrong"',new:newText}]}});
 const fixed=await l.collectCandidate(candidate("42"));assert.equal(fixed.status,"FINAL_VALID");const row=fixed.checks.find(c=>c.typescript_typecheck_receipt);assert.ok(row);assert.equal(row.typescript_typecheck_receipt.status,"COMPLETED");
 const baseline=await l.collect(f.repo);assert.equal(baseline.status,"FINAL_INVALID");const failed=baseline.checks.find(c=>c.typescript_typecheck_receipt);assert.match(failed.stdout,/TS2322/);
 assert.deepEqual(commands,[0,1]);assert.equal(require("../../orchestrator/verify-core.js").runChecks(f.repo)[0].status,"NOT_CONFIGURED");assert.match(fs.readFileSync(path.join(f.repo,"src/value.ts"),"utf8"),/"wrong"/);
});

test("exact declared TS7 scope, owner compiler closure and config admission fail closed",async t=>{
 const f=fixture(t),commands=[],l=lane(f,commands),{testInventory}=require("../control/read-only-tool-runtime-base.js"),{operationKind}=require("../../orchestrator/effect-ledger.js");
 assert.equal(operationKind("typescript.typecheck"),"SANDBOX_EXECUTION");
 const inv=testInventory(f.repo);assert.equal(inv.checks.find(c=>c.name==="typecheck").configured,true);
 const candidate=(old,newer,rel="src/value.ts")=>preparePatchCandidate({repo:f.repo,selectedPaths:[rel],task:"fix static type",requestHash:"9".repeat(64),stage:"debug",result:{operations:[{type:"replace",path:rel,old,new:newer}]}});
 const bad=candidate('"wrong"','"still wrong"'),failed=await l.collectCandidate(bad);
 assert.equal(failed.status,"FINAL_INVALID");assert.equal(require("../control/sandbox-patch-candidate.js").qualifiedCandidateFailures(bad,failed).length,1);
 const provenance=path.join(f.owner,".debugai-sandbox-deps-provenance.json"),original=fs.readFileSync(provenance);
 fs.chmodSync(provenance,0o644);fs.writeFileSync(provenance,"{}");let out=await l.collect(f.repo);assert.equal(out.status,"NOT_CONFIGURED");assert.equal(out.checks[0].typescript_typecheck_receipt.compiler_dispatch_attempted,false);assert.ok(out.pending_checks.some(c=>c.reason==="TYPESCRIPT_OWNER_COMPILER_NOT_QUALIFIED"));assert.deepEqual(commands,[1]);
 fs.writeFileSync(provenance,original);
 for(const variant of [{...pkg,devDependencies:{typescript:"^7.0.2"}},{...pkg,dependencies:{other:"1.0"},devDependencies:pkg.devDependencies},{...pkg,scripts:{...pkg.scripts,pretypecheck:"echo never"}},{...pkg,workspaces:["src"]}]){
  fs.writeFileSync(path.join(f.repo,"package.json"),JSON.stringify(variant));out=await l.collect(f.repo);assert.equal(out.status,"NOT_CONFIGURED");assert.ok(out.pending_checks.some(c=>c.reason==="TYPESCRIPT_DEPENDENCY_SCOPE_NOT_QUALIFIED"));
 }
 fs.writeFileSync(path.join(f.repo,"package.json"),JSON.stringify(pkg));
 fs.writeFileSync(path.join(f.repo,"package-lock.json"),"{}");out=await l.collect(f.repo);assert.equal(out.status,"NOT_CONFIGURED");assert.ok(out.pending_checks.some(c=>c.reason==="TYPESCRIPT_LOCK_OR_PACKAGE_MANAGER_NOT_QUALIFIED"));fs.unlinkSync(path.join(f.repo,"package-lock.json"));
 for(const variant of [{...config,extends:"./another.json"},{...config,compilerOptions:{...config.compilerOptions,plugins:[{name:"untrusted"}]}},{...config,files:["../other.ts"]}]){
  fs.writeFileSync(path.join(f.repo,"tsconfig.json"),JSON.stringify(variant));out=await l.collect(f.repo);assert.equal(out.status,"NOT_CONFIGURED");assert.ok(out.pending_checks.some(c=>c.reason==="TYPESCRIPT_CONFIG_SCOPE_NOT_QUALIFIED"));
 }
 fs.writeFileSync(path.join(f.repo,"tsconfig.json"),JSON.stringify(config));
 fs.writeFileSync(path.join(f.repo,"src/other.ts"),"export const other=1;\n");const outside=candidate("other=1","other=2","src/other.ts");assert.equal((await l.collectCandidate(outside)).reason,"TYPESCRIPT_CANDIDATE_OUTSIDE_DECLARED_SCOPE");
 const extra=candidate('export const value: number = "wrong";','import {other} from "./other"; export const value: number = other;');out=await l.collectCandidate(extra);assert.equal(out.status,"NOT_CONFIGURED");assert.ok(out.pending_checks.some(c=>c.reason==="TYPESCRIPT_COMPILER_FILE_SCOPE_NOT_VERIFIED"));assert.deepEqual(commands,[1,0]);
 const oracle=candidate('"strict":true','"strict":false',"tsconfig.json");assert.equal((await l.collectCandidate(oracle)).reason,"CANDIDATE_ORACLE_CHANGE_NOT_QUALIFIED");
});

test("mixed exact TS7 and independent stdlib Python candidate verifies both original scopes",async t=>{
 const f=fixture(t),commands=[],l=lane(f,commands);
 fs.mkdirSync(path.join(f.repo,"tests"));fs.writeFileSync(path.join(f.repo,"value.py"),"def value(): return 1\n");fs.writeFileSync(path.join(f.repo,"tests/test_value.py"),"import unittest\nfrom value import value\nclass T(unittest.TestCase):\n def test_value(self): self.assertEqual(value(),2)\n");
 const baseline=await l.collect(f.repo);assert.equal(baseline.status,"FINAL_INVALID");assert.deepEqual(baseline.checks.map(c=>[c.name,c.status]),[["sandbox:typecheck","FAIL"],["sandbox:python:test","FAIL"]]);
 const candidate=preparePatchCandidate({repo:f.repo,selectedPaths:["src/value.ts","value.py"],task:"correct both original contracts",requestHash:"7".repeat(64),stage:"debug",result:{operations:[{type:"replace",path:"src/value.ts",old:'"wrong"',new:"42"},{type:"replace",path:"value.py",old:"return 1",new:"return 2"}]}});
 const corrected=await l.collectCandidate(candidate);assert.equal(corrected.status,"FINAL_VALID");assert.deepEqual(corrected.checks.map(c=>c.status),["PASS","PASS","PASS"]);assert.deepEqual(commands,[1,1,0,0,0]);assert.equal(corrected.pending_checks,undefined);
 assert.match(fs.readFileSync(path.join(f.repo,"src/value.ts"),"utf8"),/"wrong"/);assert.match(fs.readFileSync(path.join(f.repo,"value.py"),"utf8"),/return 1/);
});
