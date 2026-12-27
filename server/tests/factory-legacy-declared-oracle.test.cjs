"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),cp=require("node:child_process");
const {createSandboxVerificationLane}=require("../control/sandbox-verification.js"),{runPreparedSandboxJob}=require("../control/sandbox-runtime.js"),{preparePatchCandidate}=require("../../orchestrator/patch-core.js");
for(const argv of [[],["--mode","strict"],["--mode=strict","fixture-v1.2"]])test("a candidate cannot replace an exact original direct Node verification script merely because its name is not a conventional test; argv="+JSON.stringify(argv),async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"legacy-oracle-")),repo=path.join(root,"repo"),jobs=path.join(root,"jobs");
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));fs.mkdirSync(repo);
 const command="node "+(argv.length===2&&argv[0].includes("=")?"./":"")+"verify.cjs"+(argv.length?" "+argv.join(" "):"");
 const assertion="require('node:assert/strict').deepEqual(process.argv.slice(2),"+JSON.stringify(argv)+");\n";
 const original={"package.json":JSON.stringify({name:"legacy-direct-oracle",scripts:{test:command}}),"app.cjs":"module.exports=1;\n","verify.cjs":assertion+"require('node:assert/strict').equal(require('./app.cjs'),2);\n"};
 for(const [p,v] of Object.entries(original))fs.writeFileSync(path.join(repo,p),v);
 const calls=[],lane=createSandboxVerificationLane({jobRoot:jobs,wait:async({jobId})=>{
  const jobDir=path.join(jobs,"jobs",jobId),rq=JSON.parse(fs.readFileSync(path.join(jobDir,"request.json"))),snapshot=path.join(jobDir,"repo");
  return runPreparedSandboxJob({jobDir,sandboxCommand:"TEST_ONLY_SYNTHETIC_OS_TRANSPORT",spawnSyncImpl:(_,argv,opts)=>{
   if(argv[0]==="--probe")return {status:0,stdout:"LANDLOCK_ABI=4"};
   const i=argv.indexOf("--"),exe=argv[i+1],args=argv.slice(i+2);
   if(exe==="npm"){assert.deepEqual(args,["run","test"]);assert.deepEqual(JSON.parse(fs.readFileSync(path.join(snapshot,"package.json"))).scripts,{test:command});}
   else{assert.equal(exe,process.execPath);assert.equal(args[0],"--check");assert.ok(["app.cjs","verify.cjs"].includes(args[1]));}
   const r=cp.spawnSync(exe,args,{cwd:snapshot,env:{...opts.env,PATH:path.dirname(process.execPath)+":"+opts.env.PATH,npm_config_offline:"true",npm_config_audit:"false",npm_config_fund:"false"},encoding:"utf8",timeout:10000,shell:false});assert.ok(Number.isInteger(r.status));calls.push({action:rq.action,code:r.status});return r;
  }});
 }});
 const candidate=(p,replacement)=>preparePatchCandidate({repo,selectedPaths:[p],task:"correct implementation without weakening original test",requestHash:"1".repeat(64),stage:"debug",result:{operations:[{type:"replace",path:p,old:original[p],new:replacement}]}});
 const before=await lane.collect(repo);assert.equal(before.status,"FINAL_INVALID");assert.equal(calls.at(-1).code,1);
 const originalCount=calls.length,bad=await lane.collectCandidate(candidate("verify.cjs",assertion+"require('node:assert/strict').equal(require('./app.cjs'),1);\n"));
 console.log("LEGACY_DECLARED_ORACLE",JSON.stringify({command,status:bad.status,reason:bad.reason,calls}));
 assert.equal(bad.status,"NOT_CONFIGURED");assert.equal(bad.reason,"CANDIDATE_ORACLE_CHANGE_NOT_QUALIFIED");assert.equal(calls.length,originalCount);
 const good=await lane.collectCandidate(candidate("app.cjs","module.exports=2;\n"));assert.equal(good.status,"FINAL_VALID");assert.equal(calls.at(-1).code,0);assert.equal(good.checks.find(x=>x.name==="sandbox:test").generic_node_test_receipt,undefined);
 for(const [p,v] of Object.entries(original))assert.equal(fs.readFileSync(path.join(repo,p),"utf8"),v);
});
