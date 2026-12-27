"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),cp=require("node:child_process"),crypto=require("node:crypto");
const {createSandboxVerificationLane}=require("../control/sandbox-verification.js"),{preparePatchCandidate}=require("../../orchestrator/patch-core.js"),{makePatchPacket}=require("../control/runtime-packets.js"),{repositorySnapshotId}=require("../control/repository-snapshot.js"),{runPreparedSandboxJob}=require("../control/sandbox-runtime.js");
const src="src/service.cjs",original="tests/api/original.test.cjs",added="tests/api/generated.test.cjs";
const hash=s=>crypto.createHash("sha256").update(s).digest("hex");
const assertion=(expected,label)=>"const test=require('node:test'),assert=require('node:assert/strict');test("+JSON.stringify(label)+",()=>assert.equal(require('../../src/service.cjs').value(),"+expected+"));\n";
function setup(t,{originalExpected=42,pkgExtra={},extraFiles={}}={}){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"generated-test-")),repo=path.join(root,"repo"),jobRoot=path.join(root,"jobs");t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const contents={"package.json":JSON.stringify({name:"generated-fixture",scripts:{"test:api":"node --test "+original},...pkgExtra}),[src]:"exports.value=()=>42;\n",[original]:assertion(originalExpected,"original oracle"),...extraFiles};
 for(const [p,v] of Object.entries(contents)){const file=path.join(repo,p);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,v)}
 const invocations=[],lane=createSandboxVerificationLane({jobRoot,wait:async({jobId})=>{
  const jobDir=path.join(jobRoot,"jobs",jobId),request=JSON.parse(fs.readFileSync(path.join(jobDir,"request.json")));
  return runPreparedSandboxJob({jobDir,sandboxCommand:"TEST_ONLY_SYNTHETIC_OS_TRANSPORT",spawnSyncImpl:(_,argv,opts)=>{
   if(argv[0]==="--probe")return{status:0,stdout:"LANDLOCK_ABI=4"};
   const i=argv.indexOf("--");assert.ok(i>=0);assert.equal(argv[i+1],request.action.startsWith("python.")?"python3":process.execPath);assert.ok(!argv.includes("--allow-loopback-tcp"));assert.ok(!argv.includes("--node-modules"));
   const r=cp.spawnSync(argv[i+1],argv.slice(i+2),{cwd:path.join(jobDir,"repo"),encoding:"utf8",env:opts.env,timeout:10000,shell:false});invocations.push({action:request.action,argv:argv.slice(i+1),exit:r.status});return r;
  }});
 }});
 function candidate({body=assertion(42,"new check"),newPath=added,callerPaths=[newPath],packetPaths=[newPath],raw=null,operations=null,noPacket=false}={}){
  const task="Add a new independent regression check",rawRequest=raw===null?JSON.stringify({task,paths:callerPaths}):raw;
  const packet=makePatchPacket({runId:"run_newtest",diagnosisRef:"diagnosis_fixture",repositoryRevision:repositorySnapshotId(repo,{allowMissingGitMarker:true}),paths:packetPaths,preconditionHashes:Object.fromEntries(packetPaths.filter(p=>contents[p]).map(p=>[p,hash(contents[p])])),requirementInput:{verbatim_request:rawRequest}});
  return preparePatchCandidate({repo,selectedPaths:packetPaths,task,requestHash:hash(task),stage:"debug",result:{operations:operations||[{type:"create",path:newPath,content:body}]},...(!noPacket?{requirementBinding:packet}:{})});
 }
 return {repo,contents,lane,candidate,invocations,unchanged(){for(const [p,v] of Object.entries(contents))assert.equal(fs.readFileSync(path.join(repo,p),"utf8"),v);assert.ok(!fs.existsSync(path.join(repo,added)))}};
}
test("explicit original caller new-path candidate executes original and generated tests separately",async t=>{
 const f=setup(t),result=await f.lane.collectCandidate(f.candidate());
 assert.equal(result.status,"FINAL_VALID");const originalRow=result.checks.find(c=>c.name==="sandbox:test:api"),newRow=result.checks.find(c=>c.test_origin==="GENERATED_CANDIDATE_TEST");
 assert.equal(originalRow.status,"PASS");assert.equal(newRow.status,"PASS");assert.equal(newRow.semantic_verification,"UNKNOWN");assert.equal(newRow.independent_original_oracle,false);assert.equal(newRow.domain_original_oracle_integrity,"MATCH");assert.equal(newRow.domain_oracle_postflight,"MATCH");assert.equal(newRow.node_domain_test_receipt.pass,1);
 assert.deepEqual(f.invocations.filter(x=>x.argv.includes("--test")).map(x=>x.argv.at(-1)),[original,added]);f.unchanged();
});
test("new failed, skipped or zero-test process cannot qualify and original failure remains decisive",async t=>{
 for(const [oldExpected,body,oldStatus,newStatus] of [[42,assertion(1,"failed new"),"PASS","FAIL"],[42,"const test=require('node:test');test.skip('skipped',()=>{});","PASS","FAIL"],[42,"// no test\n","PASS","FAIL"],[1,assertion(42,"candidate succeeds"),"FAIL","PASS"]]){
  const f=setup(t,{originalExpected:oldExpected}),result=await f.lane.collectCandidate(f.candidate({body}));
  assert.equal(result.status,"FINAL_INVALID");assert.equal(result.checks.find(c=>c.name==="sandbox:test:api").status,oldStatus);assert.equal(result.checks.find(c=>c.test_origin==="GENERATED_CANDIDATE_TEST").status,newStatus);f.unchanged();
 }
});
test("generated verification does not grant model-planned paths, old edits, dependencies or hooks",async t=>{
 const variants=[
  [{},{noPacket:true}],[{},{raw:"unstructured task"}],[{},{callerPaths:[src]}],[{},{packetPaths:[src]}],[{},{newPath:"tests/api/sub/not.test.cjs"}],
  [{},{operations:[{type:"replace",path:original,old:assertion(42,"original oracle"),new:assertion(42,"changed oracle")}],packetPaths:[original],callerPaths:[original]}],
  [{pkgExtra:{dependencies:{example:"1.0.0"}}},{}],[{pkgExtra:{scripts:{"test:api":"node --test "+original,"pretest:api":"node harmless.cjs"}}},{}]
 ];
 for(const [opts,candidate] of variants){
  const f=setup(t,opts);
  // A nonexistent nested parent is rejected by existing patch preconditions.
  if(candidate.newPath?.includes("/sub/"))fs.mkdirSync(path.join(f.repo,"tests/api/sub"));
  const result=await f.lane.collectCandidate(f.candidate(candidate));assert.equal(result.status,"NOT_CONFIGURED");assert.equal(f.invocations.length,0);f.unchanged();
 }
});

test("generated candidate test cannot overwrite original during execution or use a bare sandbox action",async t=>{
 const f=setup(t),body="require('node:fs').appendFileSync('tests/api/original.test.cjs',' ');\n"+assertion(42,"candidate green");
 const result=await f.lane.collectCandidate(f.candidate({body})),old=result.checks.find(c=>c.name==="sandbox:test:api"),generated=result.checks.find(c=>c.test_origin==="GENERATED_CANDIDATE_TEST");
 assert.equal(old.status,"PASS");assert.equal(generated.process_exit_code,0);assert.equal(generated.node_domain_test_receipt.pass,1);assert.equal(generated.domain_original_oracle_integrity,"MISMATCH");assert.equal(generated.status,"FAIL");assert.equal(result.status,"FINAL_INVALID");f.unchanged();
 const {prepareSandboxJob}=require("../control/sandbox-runtime.js"),jobRoot=path.join(f.repo,"..","bare");
 assert.throws(()=>prepareSandboxJob({sourceRepo:f.repo,jobRoot,action:"node.test.generated",args:{path:added}}),/CANDIDATE_REQUIRED/);
 const c=f.candidate(),patch_candidate_ref={id:c.id,candidate_hash:c.candidate_hash};
 for(const args of [{path:original},{path:added,flag:"--test-only"}])assert.throws(()=>prepareSandboxJob({sourceRepo:f.repo,jobRoot,action:"node.test.generated",args,candidate:{patch_candidate_ref,operations:[{type:"create",path:added,content_utf8:body}]}}),/CANDIDATE_REQUIRED/);
 assert.throws(()=>prepareSandboxJob({sourceRepo:f.repo,jobRoot,action:"node.test.generated",args:{path:added},candidate:{patch_candidate_ref,operations:[{type:"create",path:added,content_utf8:body},{type:"replace",path:original,expected_sha256:hash(f.contents[original]),content_utf8:"// changed"}]}}),/CANDIDATE_REQUIRED/);
});
test("real original red-to-green source correction retains and separately executes selected new regression test",async t=>{
 const f=setup(t,{originalExpected:1}),before=await f.lane.collect(f.repo);assert.equal(before.status,"FINAL_INVALID");
 const replacement="exports.value=()=>1;\n",operations=[{type:"replace",path:src,old:f.contents[src],new:replacement},{type:"create",path:added,content:assertion(1,"new regression")}];
 const result=await f.lane.collectCandidate(f.candidate({operations,callerPaths:[src,added],packetPaths:[src,added]}));
 assert.equal(result.status,"FINAL_VALID");const originals=result.checks.filter(c=>c.name==="sandbox:test:api"),additional=result.checks.filter(c=>c.test_origin==="GENERATED_CANDIDATE_TEST");
 assert.equal(originals.length,1);assert.equal(additional.length,1);
 for(const row of [...originals,...additional]){assert.equal(row.status,"PASS");assert.equal(row.domain_original_oracle_integrity,"MATCH");assert.equal(row.node_domain_test_receipt.pass,1);assert.equal(row.candidate_manifest_digest,originals[0].candidate_manifest_digest)}
 f.unchanged();
});

test("two explicit generated tests complete one multi-file candidate with exact original and per-file oracles",async t=>{
 const added2="tests/api/second.test.cjs",f=setup(t,{originalExpected:1}),before=await f.lane.collect(f.repo);assert.equal(before.status,"FINAL_INVALID");
 const operations=[{type:"replace",path:src,old:f.contents[src],new:"exports.value=()=>1;\n"},{type:"create",path:added,content:assertion(1,"first regression")},{type:"create",path:added2,content:assertion(1,"second regression")}],paths=operations.map(op=>op.path);
 const result=await f.lane.collectCandidate(f.candidate({operations,callerPaths:paths,packetPaths:paths}));
 console.log("MULTI_GENERATED_CANDIDATE",JSON.stringify({status:result.status,reason:result.reason,actions:f.invocations.map(x=>[x.action,x.argv.at(-1),x.exit])}));
 assert.equal(result.status,"FINAL_VALID");
 const originalRow=result.checks.find(c=>c.name==="sandbox:test:api"),generated=result.checks.filter(c=>c.test_origin==="GENERATED_CANDIDATE_TEST");
 assert.equal(originalRow.status,"PASS");assert.equal(generated.length,2);
 assert.deepEqual(generated.map(r=>r.required_paths[0]),[added,added2]);
 for(const r of generated){assert.equal(r.status,"PASS");assert.equal(r.independent_original_oracle,false);assert.equal(r.domain_original_oracle_integrity,"MATCH");assert.equal(r.domain_oracle_postflight,"MATCH");assert.equal(r.node_domain_test_receipt.pass,1);assert.equal(r.candidate_manifest_digest,originalRow.candidate_manifest_digest);}
 f.unchanged();assert.ok(!fs.existsSync(path.join(f.repo,added2)));
});

test("each generated test must execute, and any unadmitted scope or failed second assertion remains unqualified",async t=>{
 const f=setup(t),added2="tests/api/second.test.cjs",paths=[added,added2];
 const operations=[{type:"create",path:added,content:assertion(42,"first passes")},{type:"create",path:added2,content:assertion(99,"second fails")}];
 const result=await f.lane.collectCandidate(f.candidate({operations,callerPaths:paths,packetPaths:paths}));
 assert.equal(result.status,"FINAL_INVALID");assert.deepEqual(result.checks.filter(r=>r.test_origin==="GENERATED_CANDIDATE_TEST").map(r=>r.status),["PASS","FAIL"]);
 assert.equal(result.checks.find(r=>r.name==="sandbox:test:api").status,"PASS");f.unchanged();
 for(const mode of ["unadmitted","old-edit","foreign-domain"]){
  const g=setup(t);
  const ops=mode==="old-edit"?[...operations,{type:"replace",path:original,old:g.contents[original],new:assertion(1,"weakened oracle")}]:mode==="foreign-domain"?[operations[0],{...operations[1],path:"tests/db/foreign.test.cjs"}]:operations;
  if(mode==="foreign-domain")fs.mkdirSync(path.join(g.repo,"tests/db"));
  const actual=ops.map(o=>o.path),bad=await g.lane.collectCandidate(g.candidate({operations:ops,callerPaths:mode==="unadmitted"?[added]:actual,packetPaths:actual}));
  assert.equal(bad.status,"NOT_CONFIGURED");assert.equal(g.invocations.length,0);
 }
});

const mixedPythonFiles={"value.py":"def value():\n return 42\n","tests/__init__.py":"","tests/api/__init__.py":"","tests/api/test_value.py":"import unittest\nfrom value import value\nclass Original(unittest.TestCase):\n def test_value(self): self.assertEqual(value(), 1)\n","pyproject.toml":"[project]\nname='fixture'\nversion='1.0.0'\ndependencies=[]\nrequires-python='>=3.11'\n"};
test("explicit generated JS checks and existing original stdlib Python package oracle share one candidate",async t=>{
 const f=setup(t,{originalExpected:1,extraFiles:mixedPythonFiles}),before=await f.lane.collect(f.repo);assert.equal(before.status,"FINAL_INVALID");
 const operations=[{type:"replace",path:src,old:f.contents[src],new:"exports.value=()=>1;\n"},{type:"replace",path:"value.py",old:f.contents["value.py"],new:"def value():\n return 1\n"},{type:"create",path:added,content:assertion(1,"new check")}],selected=operations.map(x=>x.path);
 const r=await f.lane.collectCandidate(f.candidate({operations,callerPaths:selected,packetPaths:selected}));console.log("MIXED_GENERATED_PYTHON",JSON.stringify({status:r.status,reason:r.reason,commands:f.invocations.map(x=>[x.action,x.exit])}));
 assert.equal(r.status,"FINAL_VALID");
 const n=r.checks.find(c=>c.name==="sandbox:test:api"),p=r.checks.find(c=>c.python_test_receipt),g=r.checks.find(c=>c.test_origin==="GENERATED_CANDIDATE_TEST");
 assert.deepEqual([n.status,p.status,g.status],["PASS","PASS","PASS"]);assert.equal(g.independent_original_oracle,false);assert.equal(p.python_test_receipt.configuration.status,"ADMITTED");assert.equal(p.python_test_receipt.file_coverage.successfully_executed,1);assert.equal(g.domain_original_oracle_integrity,"MATCH");assert.equal(g.domain_oracle_postflight,"MATCH");assert.equal(g.candidate_manifest_digest,p.candidate_manifest_digest);
 f.unchanged();
});

test("generated JS cannot silently mutate original Python test, initializer or static config after its own assertions pass",async t=>{
 for(const target of ["tests/api/test_value.py","tests/api/__init__.py","pyproject.toml"]){
  const f=setup(t,{extraFiles:mixedPythonFiles}),body="require('node:fs').appendFileSync("+JSON.stringify(target)+",'\\n');\n"+assertion(42,"generated positive assertion");
  const operations=[{type:"replace",path:"value.py",old:f.contents["value.py"],new:"def value():\n return 1\n"},{type:"create",path:added,content:body}],selected=operations.map(o=>o.path);
  const r=await f.lane.collectCandidate(f.candidate({operations,callerPaths:selected,packetPaths:selected}));
  const originalPython=r.checks.find(c=>c.python_test_receipt),g=r.checks.find(c=>c.test_origin==="GENERATED_CANDIDATE_TEST");
  assert.equal(originalPython.status,"PASS");assert.equal(g.process_exit_code,0);assert.equal(g.node_domain_test_receipt.pass,1);assert.equal(g.domain_original_oracle_integrity,"MISMATCH");assert.equal(g.domain_oracle_postflight,"MISMATCH");assert.equal(g.status,"FAIL");assert.equal(r.status,"FINAL_INVALID");f.unchanged();
 }
});

test("mixed generated path refuses unqualified Python dependency and linked original tests; isolated static config rejection cannot green",async t=>{
 for(const variant of ["dependency","linked","invalid-static-config"]){
  const f=setup(t,{extraFiles:mixedPythonFiles});
  if(variant==="dependency")fs.writeFileSync(path.join(f.repo,"requirements.txt"),"pytest\n");
  if(variant==="linked"){const file=path.join(f.repo,"tests/api/test_value.py");fs.unlinkSync(file);fs.symlinkSync("../../value.py",file);}
  if(variant==="invalid-static-config")fs.writeFileSync(path.join(f.repo,"pyproject.toml"),"[project]\nname='fixture'\ndependencies=['pytest']\n");
  const r=await f.lane.collectCandidate(f.candidate());assert.equal(r.status,"NOT_CONFIGURED");
  if(variant==="invalid-static-config"){const python=r.checks.find(x=>x.python_test_receipt);assert.equal(python.status,"NOT_RUN");assert.equal(python.python_test_receipt.status,"NOT_CONFIGURED");}
  else assert.equal(f.invocations.length,0);
 }
 const f=setup(t,{extraFiles:mixedPythonFiles}),file=path.join(f.repo,"tests/api/test_value.py");fs.unlinkSync(file);fs.symlinkSync("../../../outside.py",file);assert.throws(()=>f.candidate(),error=>error.message==="DURABLE_REPO_SNAPSHOT_UNAVAILABLE"&&String(error.cause?.message).startsWith("REPOSITORY_SNAPSHOT_SYMLINK_TRAVERSAL:"));assert.equal(f.invocations.length,0);
});
