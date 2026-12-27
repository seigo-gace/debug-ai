"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),cp=require("node:child_process"),crypto=require("node:crypto");
const {createSandboxVerificationLane,configuredChecks,toEvidence}=require("../control/sandbox-verification.js"),{runPreparedSandboxJob,resolveAction}=require("../control/sandbox-runtime.js"),{preparePatchCandidate}=require("../../orchestrator/patch-core.js");
const target="tests/loopback.test.cjs",src="src/client.cjs",command="node --test --test-reporter=tap "+target;
const redSource="exports.call=async(base,credential,route,timeout)=>{const r=await fetch(new URL(route,base));return {status:r.status,body:await r.text()};};\n";
const greenSource="exports.call=async(base,credential,route,timeout)=>{try{const r=await fetch(new URL(route,base),{headers:{authorization:'Bearer '+credential},signal:AbortSignal.timeout(timeout)});return {status:r.status,body:await r.text()};}catch(e){if(e.name==='TimeoutError')return {error:'TIMEOUT'};throw e;}};\n";
const oracle=`const test=require('node:test'),assert=require('node:assert/strict'),http=require('node:http'),{once}=require('node:events'),{call}=require('../src/client.cjs');
test('actual loopback HTTP contract',async t=>{
 const paths=[],server=http.createServer((req,res)=>{paths.push(req.url);
  if(req.headers.authorization!==('Bearer '+'fixture')){res.writeHead(401);return res.end('denied')}
  if(req.url==='/ok'){res.writeHead(200);return res.end('ready')}
  if(req.url==='/fail'){res.writeHead(500);return res.end('unavailable')}
  if(req.url==='/slow'){const timer=setTimeout(()=>{if(!res.destroyed)res.end('late')},250);res.on('close',()=>clearTimeout(timer));return}
  res.writeHead(404);res.end();
 });server.listen(0,'127.0.0.1');await once(server,'listening');const base='http://127.0.0.1:'+server.address().port;
 try{
  await t.test('authenticated HTTP 200',async()=>assert.deepEqual(await call(base,'fixture','/ok',1000),{status:200,body:'ready'}));
  await t.test('invalid credential HTTP 401',async()=>assert.deepEqual(await call(base,'invalid','/ok',1000),{status:401,body:'denied'}));
  await t.test('upstream HTTP 500',async()=>assert.deepEqual(await call(base,'fixture','/fail',1000),{status:500,body:'unavailable'}));
  await t.test('bounded response timeout',async()=>assert.deepEqual(await call(base,'fixture','/slow',70),{error:'TIMEOUT'}));
  assert.deepEqual(paths,['/ok','/ok','/fail','/slow']);
 }finally{server.closeAllConnections();await new Promise(r=>server.close(r))}
});
`;
const sha=x=>crypto.createHash("sha256").update(x).digest("hex");
function setup(t,{body=oracle,source=redSource,pkg={},extra={}}={}){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"generic-node-oracle-")),repo=path.join(root,"repo"),jobs=path.join(root,"jobs");t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const originals={"package.json":JSON.stringify({name:"generic-loopback-fixture",scripts:{test:command},...pkg}),[src]:source,[target]:body,...extra};
 for(const [p,v] of Object.entries(originals)){const dest=path.join(repo,p);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.writeFileSync(dest,v)}
 const calls=[],results=[],lane=createSandboxVerificationLane({jobRoot:jobs,wait:async({jobId})=>{
  const jobDir=path.join(jobs,"jobs",jobId),rq=JSON.parse(fs.readFileSync(path.join(jobDir,"request.json"))),snapshot=path.join(jobDir,"repo");
  const result=runPreparedSandboxJob({jobDir,sandboxCommand:"TEST_ONLY_SYNTHETIC_OS_TRANSPORT",spawnSyncImpl:(_,argv,opts)=>{
   if(argv[0]==="--probe")return{status:0,stdout:"LANDLOCK_ABI=4"};
   const i=argv.indexOf("--");assert.ok(i>=0);assert.equal(argv.includes("--allow-loopback-tcp"),rq.action==="package.test");assert.equal(opts.shell,false);
   const actual=argv[i+1],args=argv.slice(i+2);
   // Before the patch the same known exact script is invoked through local npm.
   // Offline flags are fixed; do not install/fetch or run any other npm script.
   if(actual==="npm"){assert.deepEqual(args,["run","test"]);assert.deepEqual(JSON.parse(fs.readFileSync(path.join(snapshot,"package.json"))).scripts,{test:command})}
   const r=cp.spawnSync(actual,args,{cwd:snapshot,env:{...opts.env,PATH:path.dirname(process.execPath)+":"+opts.env.PATH,npm_config_offline:"true",npm_config_audit:"false",npm_config_fund:"false",NO_PROXY:"127.0.0.1,localhost"},encoding:"utf8",timeout:10000,shell:false});assert.ok(Number.isInteger(r.status),String(r.error||r.stderr));calls.push({action:rq.action,actual,args,code:r.status});return r;
  }});results.push(result);return result;
 }});
 const candidate=(next=greenSource)=>preparePatchCandidate({repo,selectedPaths:[src],task:"repair exact local HTTP contract",requestHash:sha("contract"),stage:"debug",result:{operations:[{type:"replace",path:src,old:source,new:next}]}});
 return{repo,originals,lane,calls,results,candidate,unchanged(){for(const [p,v] of Object.entries(originals))assert.equal(fs.readFileSync(path.join(repo,p),"utf8"),v)}};
}
const actualRow=r=>r.checks.find(c=>c.name==="sandbox:test");
test("fixed generic declaration runs real local HTTP red/green, original and exact candidate typed oracle receipts",async t=>{
 const f=setup(t),before=await f.lane.collect(f.repo);assert.equal(before.status,"FINAL_INVALID");
 const old=actualRow(before);assert.equal(old.generic_node_test_receipt.status,"FAIL");assert.ok(old.generic_node_test_receipt.fail>0);
 const corrected=await f.lane.collectCandidate(f.candidate()),row=actualRow(corrected);
 assert.equal(corrected.status,"FINAL_VALID");assert.equal(row.generic_node_test_receipt.pass,5);assert.equal(row.generic_node_test_receipt.status,"COMPLETED");
 assert.equal(row.generic_node_test_receipt.execution_identity,"NODE24_DIRECT_DECLARED_ARGV");assert.equal(row.generic_node_test_receipt.npm_lifecycle_environment,"NOT_REPRODUCED");assert.equal(row.semantic_verification,"UNKNOWN");
 assert.equal(row.generic_node_oracle_postflight,"MATCH");assert.equal(row.generic_node_original_oracle_integrity,"MATCH");assert.equal(row.generic_node_snapshot_postflight,"MATCH");
 assert.equal(row.generic_node_test_receipt.source_manifest_digest,row.snapshot_manifest_digest);assert.equal(row.generic_node_test_receipt.staged_manifest_digest,row.candidate_manifest_digest);
 assert.deepEqual(row.generic_node_test_receipt.original_test_files,row.generic_node_test_receipt.staged_test_files);assert.equal(row.generic_node_test_receipt.original_test_files[0].sha256,sha(oracle));assert.equal(row.generic_node_test_receipt.original_test_files[0].executable_mode,0);
 assert.deepEqual(f.calls.filter(c=>c.action==="package.test").map(c=>[c.actual,c.args]),[[process.execPath,["--test","--test-reporter=tap",target]],[process.execPath,["--test","--test-reporter=tap",target]]]);f.unchanged();
});
test("zero exit with original test or existing source mutation, skip or empty tests cannot qualify",async t=>{
 const cases=[
  ["const test=require('node:test');test('mutates local test',()=>require('node:fs').appendFileSync("+JSON.stringify(target)+",' '));","MISMATCH"],
  ["const test=require('node:test');test('mutates local source',()=>require('node:fs').appendFileSync("+JSON.stringify(src)+",' '));","MATCH"],
  ["const test=require('node:test');test('mutates original mode',()=>require('node:fs').chmodSync("+JSON.stringify(target)+",0o755));","MISMATCH"],
  ["const test=require('node:test');test.skip('skip',()=>{});","MATCH"],["// no tests\n","MATCH"]
 ];
 for(const [body,oracleMatch] of cases){const f=setup(t,{body}),result=await f.lane.collect(f.repo),row=actualRow(result);
  assert.equal(row.process_exit_code,0);assert.equal(result.status,"FINAL_INVALID");assert.equal(row.status,"FAIL");assert.equal(row.generic_node_original_oracle_integrity,oracleMatch);if(body.includes("mutates"))assert.equal(row.generic_node_snapshot_postflight,"MISMATCH");f.unchanged();
 }
});
test("stale/missing generic typed receipts cannot be promoted from a green process",async t=>{
 const f=setup(t,{source:greenSource}),result=await f.lane.collect(f.repo),check=configuredChecks(f.repo).find(c=>c.action==="package.test"),raw=f.results[0];assert.equal(result.status,"FINAL_VALID");
 for(const change of [r=>delete r.generic_node_test_scope,r=>delete r.generic_node_snapshot_postflight,r=>r.generic_node_test_scope.original_test_files[0].sha256="a".repeat(64),r=>r.generic_node_test_scope.staged_manifest_digest="b".repeat(64)]){
  const bad=structuredClone(raw);change(bad);const ev=toEvidence(bad,check);assert.equal(ev.status,"FAIL");
 }
});
test("unsupported declarations preserve generic fallback without typed claim; no unsupported npm command executed",t=>{
 for(const [pkg,extra] of [
  [{scripts:{test:command,pretest:"node hook.js"}},{}],[{dependencies:{x:"1.0.0"}},{}],[{imports:{"#loader":"./loader.mjs"}},{}],[{scripts:{test:command+" --test-only"}},{}],[{scripts:{test:"node --test --test-reporter=tap tests/*.test.cjs"}},{}],[{}, {".npmrc":"offline=true"}],[{}, {"tests/tsconfig.json":"{}"}]
 ]){
  const f=setup(t,{pkg,extra});const action=resolveAction(f.repo,"package.test"),check=configuredChecks(f.repo).find(c=>c.action==="package.test");
  assert.equal(action.label,"npm run test");assert.equal(check.generic_node_test,undefined);assert.equal(toEvidence({pass:true,code:0,timed_out:false,stdout:"generic process output"},check).generic_node_test_receipt,undefined);assert.equal(f.calls.length,0);
 }
});

test("direct Node test does not fabricate npm lifecycle environment or retry failing original test",async t=>{
 const body="require('node:test')('npm lifecycle not reproduced',()=>require('node:assert/strict').equal(process.env.npm_lifecycle_event,'test'));";
 const f=setup(t,{body}),result=await f.lane.collect(f.repo),row=actualRow(result);assert.equal(result.status,"FINAL_INVALID");assert.equal(row.generic_node_test_receipt.status,"FAIL");assert.equal(row.generic_node_test_receipt.npm_lifecycle_environment,"NOT_REPRODUCED");assert.equal(f.calls.length,1);assert.equal(f.calls[0].actual,process.execPath);f.unchanged();
});

test("typed original generic Node candidate failures require exact real TAP, oracle and snapshot receipt before refix",async t=>{
 const f=setup(t),candidate=f.candidate(redSource+"// incomplete candidate\n"),actual=await f.lane.collectCandidate(candidate);
 assert.equal(actual.status,"FINAL_INVALID");const row=actualRow(actual);assert.equal(row.generic_node_test_receipt.status,"FAIL");assert.equal(row.exit_code,1);assert.equal(row.generic_node_oracle_postflight,"MATCH");assert.equal(row.generic_node_original_oracle_integrity,"MATCH");assert.equal(row.generic_node_snapshot_postflight,"MATCH");
 const {qualifiedCandidateFailures}=require("../control/sandbox-patch-candidate.js"),qualify=check=>qualifiedCandidateFailures(candidate,{...actual,checks:actual.checks.map(c=>c.name===row.name?check:c)});
 assert.deepEqual(qualify(row),[row]);
 for(const delta of [
   {generic_node_oracle_postflight:"MISMATCH"},{generic_node_original_oracle_integrity:"UNKNOWN"},{generic_node_snapshot_postflight:"MISMATCH"},
   {generic_node_test_receipt:{status:"NOT_VERIFIED",reason:"GENERIC_NODE_TEST_SCOPE_BINDING_INVALID"}},
   {generic_node_test_receipt:{...row.generic_node_test_receipt,pass:0,fail:5}},
   {generic_node_test_receipt:{...row.generic_node_test_receipt,source_manifest_digest:"a".repeat(64)}},
   {generic_node_test_receipt:{...row.generic_node_test_receipt,original_test_files:[{...row.generic_node_test_receipt.original_test_files[0],sha256:"a".repeat(64)}]}},
   {generic_node_test_receipt:{...row.generic_node_test_receipt,npm_lifecycle_environment:"REPRODUCED"}},
   {stdout:"TAP version 13\n# tests 0\n# pass 0\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0"},
   {stdout:"truncated"},{exit_code:2,process_exit_code:2,code:2},{sandbox:{...row.sandbox,network:"UNKNOWN"}}
 ])assert.deepEqual(qualify({...row,...delta}),[],JSON.stringify(delta));
 const missing={...row};for(const key of Object.keys(missing))if(key.startsWith("generic_node_"))delete missing[key];
 assert.deepEqual(qualify(missing),[],"lost typed receipt cannot fall back to legacy UNIT");
 assert.deepEqual(qualify({...missing,command:"npm run test"}),[],"fixed original declaration cannot be relabelled as legacy UNIT");
 f.unchanged();console.log("GENERIC_TYPED_REFIX_QUALIFICATION",JSON.stringify({actual_failure:row.generic_node_test_receipt.fail,scope:row.generic_node_snapshot_postflight,candidate:row.patch_candidate_id,original_unchanged:true}));
});
