"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),cp=require("node:child_process"),crypto=require("node:crypto");
const {createSandboxVerificationLane}=require("../control/sandbox-verification.js"),{runPreparedSandboxJob,resolveAction}=require("../control/sandbox-runtime.js"),{preparePatchCandidate}=require("../../orchestrator/patch-core.js"),{qualifiedCandidateFailures}=require("../control/sandbox-patch-candidate.js");
const rel="config/app.json",original='{"value":1}\n',invalid='{"value":2,}\n',valid='{"value":2}\n',sha=b=>crypto.createHash("sha256").update(b).digest("hex");
function fixture(t){const root=fs.mkdtempSync(path.join(os.tmpdir(),"factory-json-syntax-")),repo=path.join(root,"repo");t.after(()=>fs.rmSync(root,{recursive:true,force:true}));fs.mkdirSync(path.join(repo,"config"),{recursive:true});fs.writeFileSync(path.join(repo,rel),original);return {repo,jobRoot:path.join(root,"jobs")};}
function candidate(f,next,hash="1"){return preparePatchCandidate({repo:f.repo,selectedPaths:[rel],task:"Correct selected application JSON",requestHash:hash.repeat(64),stage:"debug",result:{operations:[{type:"replace",path:rel,old:original,new:next}]}});}
function lane(f,commands=[]){return createSandboxVerificationLane({jobRoot:f.jobRoot,wait:async({jobId})=>{
 const jobDir=path.join(f.jobRoot,"jobs",jobId),q=JSON.parse(fs.readFileSync(path.join(jobDir,"request.json")));
 return runPreparedSandboxJob({jobDir,sandboxCommand:"TEST_ONLY_SYNTHETIC_OS_TRANSPORT",spawnSyncImpl:(_,argv,opts)=>{
  if(argv[0]==="--probe")return {status:0,stdout:"LANDLOCK_ABI=4"};
  const i=argv.indexOf("--");assert.ok(i>=0);assert.equal(argv.includes("--allow-loopback-tcp"),false);assert.equal(opts.shell,false);
  const r=cp.spawnSync(argv[i+1],argv.slice(i+2),{cwd:path.join(jobDir,"repo"),encoding:"utf8",timeout:10000,shell:false,env:opts.env});assert.ok(Number.isInteger(r.status),String(r.error||r.stderr));commands.push([q.action,r.status]);return r;
 }});
}});}
test("exact candidate JSON syntax failure qualifies only actual bound parser result; standalone success does not qualify behavior",async t=>{
 const f=fixture(t),commands=[],l=lane(f,commands),bad=candidate(f,invalid),red=await l.collectCandidate(bad),row=red.checks[0];
 assert.equal(red.status,"FINAL_INVALID");assert.equal(row.json_syntax_receipt.reason,"JSON_PARSE_INVALID");assert.equal(row.json_syntax_receipt.sha256,sha(invalid));assert.equal(qualifiedCandidateFailures(bad,red).length,1);
 for(const modify of [x=>delete x.json_syntax_receipt,x=>x.json_syntax_receipt.sha256=sha(valid),x=>x.stdout=JSON.stringify({state:"JSON_PARSE_INVALID",bytes:valid.length,sha256:sha(valid)}),x=>x.required_paths=["other.json"],x=>x.timed_out=true]){
  const copy=structuredClone(red);modify(copy.checks[0]);assert.deepEqual(qualifiedCandidateFailures(bad,copy),[]);
 }
 const good=candidate(f,valid,"2"),green=await l.collectCandidate(good);assert.equal(green.status,"NOT_CONFIGURED");assert.equal(green.checks[0].status,"PASS");assert.equal(green.checks[0].json_syntax_receipt.sha256,sha(valid));assert.equal(green.checks[0].json_syntax_receipt.schema_verified,false);assert.equal(green.checks[0].json_syntax_receipt.behavior_verified,false);assert.ok(green.pending_checks.some(x=>x.reason==="JSON_BEHAVIORAL_ORACLE_NOT_CONFIGURED"));assert.deepEqual(commands,[["json.check",1],["json.check",0]]);
 fs.writeFileSync(path.join(f.repo,"package.json"),JSON.stringify({name:"json-lint-only",scripts:{lint:"node -e \"process.exit(0)\""}}));const lintOnly=await l.collectCandidate(candidate(f,valid,"3"));assert.equal(lintOnly.status,"NOT_CONFIGURED");assert.ok(lintOnly.pending_checks.some(x=>x.reason==="JSON_BEHAVIORAL_ORACLE_NOT_CONFIGURED"));
 assert.equal(fs.readFileSync(path.join(f.repo,rel),"utf8"),original);assert.equal(require("../../orchestrator/effect-ledger.js").operationKind("json.check"),"SANDBOX_EXECUTION");
});
test("fixed JSON parser accepts only exact safe path and never executes source values or exposes invalid content",async t=>{
 const f=fixture(t),{jsonSyntaxReceipt}=require("../../orchestrator/json-syntax-verification.js");
 for(const args of [{path:rel,command:"node -e"},{path:"../a.json"},{path:"/tmp/a.json"},{path:"secrets/a.json"},{path:".env.json"},{path:"config/../app.json"},{path:"config/app.js"}])assert.throws(()=>resolveAction(f.repo,"json.check",args));
 fs.symlinkSync("app.json",path.join(f.repo,"config/link.json"));assert.throws(()=>resolveAction(f.repo,"json.check",{path:"config/link.json"}),/SANDBOX_JSON_SYNTAX_SOURCE_NOT_QUALIFIED/);
 const {prepareSandboxJob}=require("../control/sandbox-runtime.js");assert.throws(()=>prepareSandboxJob({sourceRepo:f.repo,jobRoot:f.jobRoot,action:"json.check",args:{path:rel}}),/SANDBOX_JSON_SYNTAX_CANDIDATE_REQUIRED/);assert.throws(()=>prepareSandboxJob({sourceRepo:f.repo,jobRoot:f.jobRoot,action:"json.check",args:{path:rel},candidate:{patch_candidate_ref:{id:"fixture"},operations:[{path:"config/other.json",type:"replace"}]}}),/SANDBOX_JSON_SYNTAX_CANDIDATE_REQUIRED/);
 const command=resolveAction(f.repo,"json.check",{path:rel});for(const [data,status] of [[Buffer.from('{"text":"process.exit(7)"}\n'),"COMPLETED"],[Buffer.from('{"private":"PRIVATE_FIXTURE_NEVER_VISIBLE",}'),"FAIL"],[Buffer.from([0xc3,0x28]),"FAIL"]]){
  fs.writeFileSync(path.join(f.repo,rel),data);const r=cp.spawnSync(command.command,command.args,{cwd:f.repo,encoding:"utf8",shell:false});
  const receipt=jsonSyntaxReceipt(rel,{code:r.status,timed_out:false,stdout:r.stdout,stderr:r.stderr},{bytes:data.length,sha256:sha(data)});assert.equal(receipt.status,status);assert.doesNotMatch(r.stdout+r.stderr,/PRIVATE_FIXTURE_NEVER_VISIBLE|process\.exit/);
 }
});
