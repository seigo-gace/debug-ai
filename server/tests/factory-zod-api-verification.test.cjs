"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),cp=require("node:child_process");
const {createSandboxVerificationLane}=require("../control/sandbox-verification.js"),{runPreparedSandboxJob}=require("../control/sandbox-runtime.js"),{preparePatchCandidate}=require("../../orchestrator/patch-core.js"),{qualifiedCandidateFailures}=require("../control/sandbox-patch-candidate.js"),{writeSandboxDependencyProvenance}=require("../control/sandbox-artifact-provision.js");
const manifest={name:"zod-api-fixture",version:"1.0.0",type:"module",dependencies:{zod:"4.6.5"},scripts:{"test:api":"node --test tests/api/contract.test.mjs tests/api/cjs.test.cjs"}};
const source="import {z} from 'zod'; export const schema=z.object({id:z.number()}); export function handle(body){const r=schema.safeParse(body);return new Response(JSON.stringify(r.success?r.data:{error:'invalid'}),{status:r.success?200:400,headers:{'content-type':'application/json'}});}\n";
const esm="import test from 'node:test'; import assert from 'node:assert/strict'; import {handle} from '../../src/schema.mjs'; test('API requires string id',async()=>{const ok=handle({id:'ok'}),bad=handle({id:1});assert.equal(ok.status,200);assert.equal(ok.headers.get('content-type'),'application/json');assert.deepEqual(await ok.json(),{id:'ok'});assert.equal(bad.status,400);assert.deepEqual(await bad.json(),{error:'invalid'});});\n";
const cjs="const z=require('zod');require('node:test')('original CJS schema check',()=>require('node:assert/strict').equal(z.string().safeParse(1).success,false));\n";
function fixture(t){const root=fs.mkdtempSync(path.join(os.tmpdir(),"zod-api-")),repo=path.join(root,"repo"),runtimeRoot=path.join(root,"owner");t.after(()=>fs.rmSync(root,{recursive:true,force:true}));fs.mkdirSync(runtimeRoot);fs.copyFileSync(path.resolve("package.json"),path.join(runtimeRoot,"package.json"));fs.symlinkSync(fs.realpathSync(path.resolve("node_modules")),path.join(runtimeRoot,"node_modules"),"dir");writeSandboxDependencyProvenance({repositoryRoot:runtimeRoot});const original={"package.json":JSON.stringify(manifest),"src/schema.mjs":source,"tests/api/contract.test.mjs":esm,"tests/api/cjs.test.cjs":cjs};for(const [rel,text] of Object.entries(original)){const p=path.join(repo,rel);fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,text);}return{root,repo,runtimeRoot,original,jobRoot:path.join(root,"jobs")};}
// Actual Node24 dependency and test runtime on materialized copies. Explicit
// local synthetic OS transport only; real helper owner path remains unproven.
function lane(f,calls=[],mutate=r=>r){return createSandboxVerificationLane({jobRoot:f.jobRoot,wait:async({jobId})=>{const jobDir=path.join(f.jobRoot,"jobs",jobId);return mutate(runPreparedSandboxJob({jobDir,runtimeRoot:f.runtimeRoot,sandboxCommand:"TEST_ONLY_SYNTHETIC_OS_TRANSPORT",spawnSyncImpl:(_,argv,opts)=>{if(argv[0]==="--probe")return{status:0,stdout:"LANDLOCK_ABI=4"};const i=argv.indexOf("--");assert.equal(argv[i+1],process.execPath);assert.equal(argv.includes("--allow-loopback-tcp"),false);assert.equal(opts.env.NODE_PATH,undefined);assert.equal(opts.shell,false);if(argv.includes("--node-modules"))assert.equal(argv[argv.indexOf("--node-modules")+1],fs.realpathSync(path.resolve("node_modules/zod")));const r=cp.spawnSync(argv[i+1],argv.slice(i+2),{...opts,cwd:path.join(jobDir,"repo"),timeout:10000});assert.ok(Number.isInteger(r.status),String(r.error||r.stderr));calls.push([argv[i+2],r.status]);return r;}}));}});}
function candidate(f,replacement){return preparePatchCandidate({repo:f.repo,selectedPaths:["src/schema.mjs"],task:"correct original API schema",requestHash:"4".repeat(64),stage:"debug",result:{operations:[{type:"replace",path:"src/schema.mjs",old:"z.number()",new:replacement}]}});}
test("actual original CJS and ESM API oracles use exact verified owner Zod dependency; original failure and corrected candidate",async t=>{
 const f=fixture(t),calls=[],l=lane(f,calls),before=await l.collect(f.repo);assert.equal(before.status,"FINAL_INVALID");const r=before.checks.find(x=>x.domain==="api");assert.equal(r.zod_owner_import_receipt.status,"COMPLETED");assert.equal(r.node_domain_test_receipt.fail,1);assert.equal(r.node_domain_test_receipt.pass,1);
 const bad=candidate(f,"z.boolean()"),failed=await l.collectCandidate(bad);assert.equal(failed.status,"FINAL_INVALID");assert.equal(qualifiedCandidateFailures(bad,failed).length,1);
 const good=candidate(f,"z.string()"),fixed=await l.collectCandidate(good);assert.equal(fixed.status,"FINAL_VALID");const row=fixed.checks.find(x=>x.domain==="api");assert.equal(row.zod_owner_import_receipt.status,"COMPLETED");assert.equal(row.zod_owner_import_receipt.import_verified,true);assert.equal(row.node_domain_test_receipt.pass,2);assert.equal(row.domain_original_oracle_integrity,"MATCH");assert.equal(row.domain_oracle_postflight,"MATCH");assert.equal(row.semantic_verification,"UNKNOWN");
 for(const [rel,text] of Object.entries(f.original))assert.equal(fs.readFileSync(path.join(f.repo,rel),"utf8"),text);
});
const pin=require("../../orchestrator/zod-api-verification.js").PIN;
function lockfile(){return {name:manifest.name,version:manifest.version,lockfileVersion:3,requires:true,packages:{"":{name:manifest.name,version:manifest.version,dependencies:manifest.dependencies},"node_modules/zod":{version:pin.version,resolved:pin.resolved,integrity:pin.integrity,license:"MIT"}}};}
test("exact project lock and existing owner scope; target-local package is never used",async t=>{
 const f=fixture(t),lock=JSON.stringify(lockfile());fs.writeFileSync(path.join(f.repo,"package-lock.json"),lock);
 fs.mkdirSync(path.join(f.repo,"node_modules/zod"),{recursive:true});fs.writeFileSync(path.join(f.repo,"node_modules/zod/index.js"),"throw Error('target package must never execute');");fs.writeFileSync(path.join(f.repo,"node_modules/zod/package.json"),'{"name":"zod","type":"module","main":"index.js"}');
 const calls=[],fixed=await lane(f,calls).collectCandidate(candidate(f,"z.string()"));assert.equal(fixed.status,"FINAL_VALID");const row=fixed.checks.find(x=>x.domain==="api");assert.equal(row.zod_scope.package_lock_sha256,require("node:crypto").createHash("sha256").update(lock).digest("hex"));assert.equal(row.zod_owner_import_receipt.binding.closure_sha256,pin.closure_sha256);assert.equal(row.domain_behavior_status,"PASS");assert.equal(fs.readFileSync(path.join(f.repo,"package-lock.json"),"utf8"),lock);assert.deepEqual(calls.map(x=>x[1]),[0,0,0]);
});
test("extra dependencies, loader flags, scripts and incompatible project lock/config remain pending without owner import dispatch",async t=>{
 const f=fixture(t),calls=[],l=lane(f,calls);
 for(const pkg of [{...manifest,dependencies:{...manifest.dependencies,undici:"8.11.2"}},{...manifest,dependencies:{zod:"^4.6.5"}},{...manifest,scripts:{...manifest.scripts,pretest:"echo hidden"}},{...manifest,scripts:{"test:api":"node --import tsx --test tests/api/contract.test.mjs"}},{...manifest,imports:{"#loader":"./loader.mjs"}}]){
  fs.writeFileSync(path.join(f.repo,"package.json"),JSON.stringify(pkg));const r=await l.collect(f.repo);assert.equal(r.status,"NOT_CONFIGURED");assert.equal(calls.length,0);
 }
 fs.writeFileSync(path.join(f.repo,"package.json"),JSON.stringify(manifest));
 for(const raw of [JSON.stringify({...lockfile(),lockfileVersion:2}),JSON.stringify({...lockfile(),packages:{...lockfile().packages,"node_modules/undici":{version:"8.11.2"}}}),JSON.stringify({...lockfile(),packages:{...lockfile().packages,"node_modules/zod":{...lockfile().packages["node_modules/zod"],integrity:"sha512-invalid"}}})]){
  fs.writeFileSync(path.join(f.repo,"package-lock.json"),raw);assert.equal((await l.collect(f.repo)).status,"NOT_CONFIGURED");assert.equal(calls.length,0);
 }
 fs.unlinkSync(path.join(f.repo,"package-lock.json"));fs.writeFileSync(path.join(f.repo,".npmrc"),"ignore-scripts=false\n");assert.equal((await l.collect(f.repo)).status,"NOT_CONFIGURED");assert.equal(calls.length,0);
});
test("owner provenance missing, hidden lock mismatch and same-size closure tampering yield no behavior execution",async t=>{
 const f=fixture(t),calls=[],l=lane(f,calls),provenance=path.join(f.runtimeRoot,".debugai-sandbox-deps-provenance.json"),saved=fs.readFileSync(provenance);fs.unlinkSync(provenance);
 let r=await l.collect(f.repo),row=r.checks.find(x=>x.domain==="api");assert.equal(r.status,"NOT_CONFIGURED");assert.equal(row.zod_owner_import_receipt.reason,"ZOD_OWNER_ASSET_NOT_QUALIFIED");assert.equal(row.zod_behavior_test_attempted,false);assert.equal(row.domain_behavior_status,"NOT_RUN");assert.equal(calls.length,0);fs.writeFileSync(provenance,saved);
 // Private owner copy only, never mutate the real installed pinned package.
 const modules=path.join(f.runtimeRoot,"node_modules"),shared=fs.realpathSync(modules);fs.unlinkSync(modules);fs.mkdirSync(modules);
 const ownerPkg=JSON.parse(fs.readFileSync(path.join(f.runtimeRoot,"package.json"),"utf8"));for(const name of Object.keys({...ownerPkg.dependencies,...ownerPkg.devDependencies})){const dst=path.join(modules,name);fs.mkdirSync(path.dirname(dst),{recursive:true});if(name==="zod")fs.cpSync(path.join(shared,name),dst,{recursive:true});else fs.symlinkSync(path.join(shared,name),dst,"dir");}
 const hidden=path.join(modules,".package-lock.json"),raw=fs.readFileSync(path.join(shared,".package-lock.json"));const changed=JSON.parse(raw);changed.packages["node_modules/zod"].integrity="sha512-invalid";fs.writeFileSync(hidden,JSON.stringify(changed));
 r=await l.collect(f.repo);assert.equal(r.status,"NOT_CONFIGURED");assert.equal(r.checks.find(x=>x.domain==="api").zod_behavior_test_attempted,false);assert.equal(calls.length,0);
 fs.writeFileSync(hidden,raw);const file=path.join(modules,"zod/index.js"),body=fs.readFileSync(file);const bad=Buffer.from(body);bad[10]^=1;fs.writeFileSync(file,bad);r=await l.collect(f.repo);assert.equal(r.status,"NOT_CONFIGURED");assert.equal(r.checks.find(x=>x.domain==="api").zod_behavior_test_attempted,false);assert.equal(calls.length,0);assert.equal(fs.readFileSync(path.join(shared,"zod/index.js"),"utf8"),body.toString("utf8"));
});
test("bare other package, Zod subpath and direct owner path are explicitly unsupported, no repair grant",async t=>{
 const f=fixture(t),calls=[],l=lane(f,calls);fs.writeFileSync(path.join(f.repo,"src/schema.mjs"),source.replace("z.number()","z.string()"));
 const ownerPath=fs.realpathSync(path.resolve("node_modules/zod/index.cjs"));
 for(const specifier of ["zod/v4","undici",ownerPath]){
  fs.writeFileSync(path.join(f.repo,"tests/api/cjs.test.cjs"),"require("+JSON.stringify(specifier)+");require('node:test')('not expected to execute',()=>{});");const r=await l.collect(f.repo),row=r.checks.find(x=>x.domain==="api");assert.equal(row.zod_owner_import_receipt.status,"COMPLETED");assert.equal(r.status,"NOT_CONFIGURED");assert.equal(row.reason,"ZOD_IMPORT_PATH_NOT_QUALIFIED");assert.equal(row.domain_behavior_status,"NOT_QUALIFIED");
 }
 assert.ok(calls.every(x=>["--import"].includes(x[0])));
});
test("actual original lock mutation and missing/forged owner import or postflight cannot qualify behavior green",async t=>{
 const f=fixture(t),c=candidate(f,"z.string()"),lock=JSON.stringify(lockfile());fs.writeFileSync(path.join(f.repo,"package-lock.json"),lock);
 for(const tamper of [r=>delete r.zod_owner_import_receipt,r=>r.zod_owner_import_receipt.binding.closure_sha256="0".repeat(64),r=>r.zod_owner_import_receipt.hook_template_sha256="0".repeat(64),r=>r.zod_owner_import_receipt.proof_sha256="0".repeat(64),r=>delete r.zod_owner_postflight,r=>r.zod_behavior_test_attempted=false]){
  const r=await lane(f,[],x=>{if(x.action==="package.test.api")tamper(x);return x;}).collectCandidate(c);assert.equal(r.status,"FINAL_INVALID");assert.deepEqual(qualifiedCandidateFailures(c,r),[]);
 }
 fs.writeFileSync(path.join(f.repo,"tests/api/cjs.test.cjs"),cjs+"require('node:test')('mutation',()=>require('node:fs').appendFileSync('package-lock.json','\\n'));");
 const drift=await lane(f).collectCandidate(c),row=drift.checks.find(x=>x.domain==="api");assert.equal(drift.status,"FINAL_INVALID");assert.equal(row.node_domain_test_receipt.status,"COMPLETED");assert.equal(row.domain_oracle_postflight,"MISMATCH");assert.equal(row.domain_original_oracle_integrity,"MISMATCH");assert.deepEqual(qualifiedCandidateFailures(c,drift),[]);assert.equal(fs.readFileSync(path.join(f.repo,"package-lock.json"),"utf8"),lock);
});


test("original pinned Zod API remains qualified; explicit generated test does not inherit dependency authority",async t=>{
 const f=fixture(t),calls=[],l=lane(f,calls),fixed=await l.collectCandidate(candidate(f,"z.string()"));
 assert.equal(fixed.status,"FINAL_VALID");assert.equal(fixed.checks.find(x=>x.domain==="api").zod_owner_import_receipt.status,"COMPLETED");
 const rel="tests/api/generated.test.cjs",task="propose selected new regression test",raw=JSON.stringify({task,paths:[rel]});
 const {makePatchPacket}=require("../control/runtime-packets.js"),{repositorySnapshotId}=require("../control/repository-snapshot.js");
 const packet=makePatchPacket({runId:"zod-generated-denial",diagnosisRef:"fixture",repositoryRevision:repositorySnapshotId(f.repo,{allowMissingGitMarker:true}),paths:[rel],requirementInput:{verbatim_request:raw}});
 const proposed=preparePatchCandidate({repo:f.repo,selectedPaths:[rel],task,requestHash:"8".repeat(64),stage:"debug",requirementBinding:packet,result:{operations:[{type:"create",path:rel,content:"require('node:test')('self authored',()=>{});"}]}});
 const before=calls.length,result=await l.collectCandidate(proposed);assert.equal(result.status,"NOT_CONFIGURED");assert.equal(result.reason,"CANDIDATE_ORACLE_CHANGE_NOT_QUALIFIED");assert.equal(calls.length,before);assert.equal(fs.existsSync(path.join(f.repo,rel)),false);
 for(const [file,text] of Object.entries(f.original))assert.equal(fs.readFileSync(path.join(f.repo,file),"utf8"),text);
});

test("one exact Zod owner closure qualifies each declared API/DB/Bot/UI domain without skipping any original oracle",async t=>{
 const f=fixture(t),scripts={...manifest.scripts};
 for(const domain of ["db","bot","ui"]){
  const rel="tests/"+domain+"/contract.test.mjs";
  scripts["test:"+domain]="node --test "+rel;
  const text="import test from 'node:test'; import assert from 'node:assert/strict'; import {z} from 'zod'; import {schema} from '../../src/schema.mjs'; test('"+domain+" original contract',()=>{assert.equal(z.string().safeParse(1).success,false);assert.equal(schema.safeParse({id:'ok'}).success,true);});\n";
  fs.mkdirSync(path.join(f.repo,"tests",domain),{recursive:true});fs.writeFileSync(path.join(f.repo,rel),text);f.original[rel]=text;
 }
 f.original["package.json"]=JSON.stringify({...manifest,scripts});fs.writeFileSync(path.join(f.repo,"package.json"),f.original["package.json"]);
 const calls=[],l=lane(f,calls),before=await l.collect(f.repo);console.log("ZOD_MULTI_BASE",JSON.stringify({status:before.status,checks:before.checks.map(r=>[r.domain,r.status]),pending:before.pending_checks,calls:calls.length}));
 assert.equal(before.status,"FINAL_INVALID");assert.deepEqual(before.checks.map(r=>[r.domain,r.status]),[["api","FAIL"],["db","FAIL"],["bot","FAIL"],["ui","FAIL"]]);
 const bad=candidate(f,"z.boolean()"),failed=await l.collectCandidate(bad);assert.equal(failed.status,"FINAL_INVALID");assert.deepEqual(qualifiedCandidateFailures(bad,failed).map(r=>r.domain),["api","db","bot","ui"]);
 const fixed=await l.collectCandidate(candidate(f,"z.string()"));assert.equal(fixed.status,"FINAL_VALID");assert.deepEqual(fixed.checks.filter(r=>r.domain).map(r=>[r.domain,r.status]),[["api","PASS"],["db","PASS"],["bot","PASS"],["ui","PASS"]]);
 for(const r of fixed.checks.filter(r=>r.domain)){assert.equal(r.zod_owner_import_receipt.status,"COMPLETED");assert.equal(r.zod_owner_import_receipt.binding.closure_sha256,pin.closure_sha256);assert.equal(r.domain_original_oracle_integrity,"MATCH");assert.equal(r.domain_oracle_postflight,"MATCH");assert.equal(r.zod_owner_postflight,"MATCH");assert.equal(r.semantic_verification,"UNKNOWN");}
 for(const [rel,text] of Object.entries(f.original))assert.equal(fs.readFileSync(path.join(f.repo,rel),"utf8"),text);
});

test("multi-domain Zod rejects unqualified additional commands before any owner import, and one failing original domain cannot yield green",async t=>{
 const f=fixture(t),db="tests/db/contract.test.cjs",ui="tests/ui/contract.test.cjs";
 for(const [rel,text] of [[db,cjs],[ui,"require('node:test')('independent failing UI assertion',()=>require('node:assert/strict').equal(require('zod').string().safeParse(1).success,true));"]]){
  fs.mkdirSync(path.dirname(path.join(f.repo,rel)),{recursive:true});fs.writeFileSync(path.join(f.repo,rel),text);
 }
 const valid={...manifest.scripts,"test:db":"node --test "+db,"test:ui":"node --test "+ui};
 const calls=[],l=lane(f,calls);
 for(const scripts of [{...valid,"pretest:api":"echo hidden"},{...valid,"test:db":"node --import tsx --test "+db},{...valid,"test:db":"node --test tests/db/missing.test.cjs"},{...valid,"test:db":"node --test "+db+" && echo hidden"},{...valid,"test:foreign":"node --test "+db}]){
  fs.writeFileSync(path.join(f.repo,"package.json"),JSON.stringify({...manifest,scripts}));
  assert.equal((await l.collect(f.repo)).status,"NOT_CONFIGURED");assert.equal((await l.collectCandidate(candidate(f,"z.string()"))).status,"NOT_CONFIGURED");assert.equal(calls.length,0);
 }
 fs.writeFileSync(path.join(f.repo,"package.json"),JSON.stringify({...manifest,scripts:valid}));
 const c=candidate(f,"z.string()"),r=await l.collectCandidate(c);assert.equal(r.status,"FINAL_INVALID");assert.deepEqual(r.checks.filter(x=>x.domain).map(x=>[x.domain,x.status]),[["api","PASS"],["db","PASS"],["ui","FAIL"]]);assert.deepEqual(qualifiedCandidateFailures(c,r).map(x=>x.domain),["ui"]);
});

test("Zod API and DB SQLite smoke share exact candidate snapshot but SQL migration is not immutable test oracle",async t=>{
 const f=fixture(t),db="tests/db/contract.test.cjs",first="migrations/sqlite/001_init.sql",second="migrations/sqlite/002_title.sql",old="ALTER TABLE missing ADD COLUMN title TEXT;",fixed="ALTER TABLE item ADD COLUMN title TEXT;";
 const files={"package.json":JSON.stringify({...manifest,scripts:{...manifest.scripts,"test:db":"node --test "+db}}),"src/schema.mjs":source.replace("z.number()","z.string()"),[db]:cjs,[first]:"CREATE TABLE item(id INTEGER);",[second]:old,"package-lock.json":JSON.stringify(lockfile())};
 for(const [rel,text] of Object.entries(files)){fs.mkdirSync(path.dirname(path.join(f.repo,rel)),{recursive:true});fs.writeFileSync(path.join(f.repo,rel),text);}
 const l=lane(f),before=await l.collect(f.repo),baseDb=before.checks.find(c=>c.domain==="db");assert.equal(before.status,"FINAL_INVALID");assert.equal(baseDb.zod_owner_import_receipt.status,"COMPLETED");assert.equal(baseDb.domain_behavior_status,"PASS");assert.equal(baseDb.sqlite_migration_receipt.status,"FAIL");
 const c=preparePatchCandidate({repo:f.repo,selectedPaths:[second],task:"correct exact SQLite migration",requestHash:"9".repeat(64),stage:"debug",result:{operations:[{type:"replace",path:second,old,new:fixed}]}});
 const after=await l.collectCandidate(c),row=after.checks.find(x=>x.domain==="db");assert.equal(after.status,"FINAL_VALID");assert.equal(row.zod_owner_import_receipt.status,"COMPLETED");assert.equal(row.sqlite_migration_receipt.status,"COMPLETED");assert.equal(row.sqlite_migration_postflight,"MATCH");assert.equal(row.domain_original_oracle_integrity,"MATCH");assert.equal(row.domain_oracle_postflight,"MATCH");assert.equal(row.zod_owner_postflight,"MATCH");
 for(const [rel,text] of Object.entries(files))assert.equal(fs.readFileSync(path.join(f.repo,rel),"utf8"),text);
});
