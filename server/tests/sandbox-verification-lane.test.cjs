"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {configuredChecks,candidateSyntaxChecks,toEvidence,createSandboxVerificationLane}=require("../control/sandbox-verification.js");
const {snapshotInventory}=require("../control/sandbox-runtime.js");

function preparedJob(input,id){
  return {job_id:id,request:{source_snapshot:{manifest:snapshotInventory(input.sourceRepo,{requiredPaths:input.requiredPaths})}}};
}
function resultBinding(job){return {snapshot:job.request.source_snapshot,snapshot_qualification:"MATERIALIZED_ENTRIES_MATCH"};}

function repoWith(scripts){
  const repo=fs.mkdtempSync(path.join(os.tmpdir(),"debugai-sandbox-verification-"));
  fs.writeFileSync(path.join(repo,"package.json"),JSON.stringify({name:"fixture",scripts}));
  return repo;
}

test("configuredChecks exposes only designed package verification actions",()=>{
  const repo=repoWith({lint:"eslint .",typecheck:"tsc --noEmit",test:"node --test",build:"tsc",deploy:"echo no"});
  try{
    const checks=configuredChecks(repo);
    assert.deepEqual(checks.map(x=>x.action),["package.lint","package.typecheck","package.test","package.build"]);
    assert.equal(checks.some(x=>x.script==="deploy"),false);
  }finally{fs.rmSync(repo,{recursive:true,force:true});}
});

test("sandbox verification prepares snapshot jobs and returns deterministic evidence",async()=>{
  const repo=repoWith({lint:"eslint .",test:"node --test"});
  const prepared=[];
  const prepare=input=>{const job=preparedJob(input,`JOB_${prepared.length+1}`);prepared.push({...input,job});return job;};
  const wait=async({jobId})=>({schema:"debugai.sandbox-result/v1",job_id:jobId,...resultBinding(prepared[Number(jobId.split("_")[1])-1].job),action:prepared[Number(jobId.split("_")[1])-1].action,command:"npm run fixture",code:jobId==="JOB_1"?0:1,pass:jobId==="JOB_1",timed_out:false,duration_ms:12,stdout:"ok",stderr:"",isolation:{backend:"sidecar+landlock+seccomp",network:"DENY",workspace_mount:"ABSENT",secret_mounts:"ABSENT",docker_socket:"ABSENT"}});
  try{
    const lane=createSandboxVerificationLane({jobRoot:"/sandbox-jobs",prepare,wait});
    const out=await lane.collect(repo);
    assert.equal(out.status,"FINAL_INVALID");
    assert.equal(prepared.length,2);
    assert.equal(prepared.every(x=>x.sourceRepo===repo),true);
    assert.deepEqual(out.checks.map(x=>x.status),["PASS","FAIL"]);
    assert.equal(out.checks[0].kind,"deterministic_sandbox_check");
    assert.equal(out.checks[0].configured,true);
    assert.equal(out.checks[0].executed,true);
    assert.equal(out.checks[0].sandbox.backend,"sidecar+landlock+seccomp");
  }finally{fs.rmSync(repo,{recursive:true,force:true});}
});

test("toEvidence never upgrades a failed sandbox command to PASS",()=>{
  const check={script:"typecheck",check_type:"TYPECHECK"};
  const evidence=toEvidence({job_id:"JOB_X",command:"npm run typecheck",code:2,pass:false,timed_out:false,duration_ms:3,stdout:"",stderr:"bad",isolation:{}},check);
  assert.equal(evidence.status,"FAIL");
  assert.equal(evidence.code,2);
  assert.equal(evidence.executed,true);
});

test("repo without configured verification remains NOT_CONFIGURED",async()=>{
  const repo=repoWith({start:"node index.js"});
  try{
    const lane=createSandboxVerificationLane({prepare(){throw new Error("SHOULD_NOT_PREPARE");},wait(){throw new Error("SHOULD_NOT_WAIT");}});
    const out=await lane.collect(repo);
    assert.deepEqual(out,{status:"NOT_CONFIGURED",checks:[]});
  }finally{fs.rmSync(repo,{recursive:true,force:true});}
});


test("sandbox verification returns FINAL_VALID only if every configured check passes",async()=>{
  const repo=repoWith({lint:"eslint .",test:"node --test"});
  const prepared=[];
  const prepare=input=>{const job=preparedJob(input,`JOB_${prepared.length+1}`);prepared.push({...input,job});return job;};
  const wait=async({jobId})=>({schema:"debugai.sandbox-result/v1",job_id:jobId,...resultBinding(prepared[Number(jobId.split("_")[1])-1].job),action:prepared[Number(jobId.split("_")[1])-1].action,command:"npm run fixture",code:0,pass:true,timed_out:false,duration_ms:1,isolation:{backend:"sidecar+landlock+seccomp"}});
  try{
    const out=await createSandboxVerificationLane({prepare,wait}).collect(repo);
    assert.equal(out.status,"FINAL_VALID");
    assert.equal(prepared.length,2);
    assert.deepEqual(out.checks.map(x=>x.status),["PASS","PASS"]);
  }finally{fs.rmSync(repo,{recursive:true,force:true});}
});


test("candidate syntax plan uses existing Node gate without modifying oracle or deleted files",()=>{
  const checks=candidateSyntaxChecks([{type:"replace",path:"src/a.js"},{type:"create",path:"lib/new.mjs"},{type:"delete",path:"old.cjs"},{type:"replace",path:"src/a.js"},{type:"replace",path:"module.ts"}]);
  assert.deepEqual(checks.map(c=>[c.action,c.args.path,c.check_type]),[["node.check","src/a.js","SYNTAX"],["node.check","lib/new.mjs","SYNTAX"]]);
});

test("read-only verification rejects mismatched job, action, source and materialization receipts",async t=>{
 const repo=repoWith({test:"node --test"});t.after(()=>fs.rmSync(repo,{recursive:true,force:true}));
 for(const mutate of [
  r=>({...r,job_id:"JOB_OTHER"}),
  r=>({...r,action:"package.lint"}),
  r=>({...r,snapshot:{manifest:{...r.snapshot.manifest,digest:"0".repeat(64)}}}),
  r=>({...r,snapshot_qualification:"NOT_VERIFIED"}),
  r=>({...r,isolation:{backend:"unbound"}}),
  r=>({...r,candidate_snapshot:{manifest:r.snapshot.manifest}}),
  r=>({...r,code:1,pass:true}),
  r=>({...r,code:0,pass:false}),
  r=>({...r,timed_out:true,pass:true}),
  r=>({...r,timed_out:undefined}),
  r=>({...r,code:"0"})
 ]){
  let job;const lane=createSandboxVerificationLane({prepare:input=>(job=preparedJob(input,"JOB_1")),wait:async()=>mutate({schema:"debugai.sandbox-result/v1",job_id:job.job_id,action:"package.test",...resultBinding(job),code:0,pass:true,timed_out:false,isolation:{backend:"sidecar+landlock+seccomp"}})});
  await assert.rejects(()=>lane.collect(repo),/SANDBOX_READ_ONLY_RESULT_BINDING_INVALID|SANDBOX_SNAPSHOT_MANIFEST_INVALID/);
 }
});
test("read-only verification cannot combine results from different source snapshots",async t=>{
 const repo=repoWith({lint:"node --check a.js",test:"node --test"});t.after(()=>fs.rmSync(repo,{recursive:true,force:true}));
 fs.writeFileSync(path.join(repo,"a.js"),"module.exports=1;");
 let job,action,count=0;const lane=createSandboxVerificationLane({prepare:input=>{action=input.action;return job=preparedJob(input,"JOB_"+(++count));},wait:async()=>{
  const r={schema:"debugai.sandbox-result/v1",job_id:job.job_id,action,...resultBinding(job),code:0,pass:true,timed_out:false,isolation:{backend:"sidecar+landlock+seccomp"}};
  if(count===1)fs.writeFileSync(path.join(repo,"a.js"),"module.exports=2;");
  return r;
 }});
 const out=await lane.collect(repo);assert.equal(out.status,"NOT_CONFIGURED");assert.equal(out.reason,"SANDBOX_READ_ONLY_SOURCE_CHANGED_BETWEEN_CHECKS");assert.equal(out.checks.length,1);
});
