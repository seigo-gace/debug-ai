"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {copySnapshot,buildSandboxArgs,probeSandboxHelper,resolveAction,prepareSandboxJob,readSandboxRequest,cleanupTerminalSandboxArtifacts,buildSandboxEnv,runPreparedSandboxJob,readSandboxResult}=require("../control/sandbox-runtime.js");

function fixture(){const root=fs.mkdtempSync(path.join(os.tmpdir(),"debugai-sbx-test-"));const repo=path.join(root,"repo"),jobs=path.join(root,"jobs-root");fs.mkdirSync(repo);fs.writeFileSync(path.join(repo,"package.json"),JSON.stringify({scripts:{test:"node t.cjs"}}));fs.writeFileSync(path.join(repo,"a.js"),"const x=1;\n");fs.writeFileSync(path.join(repo,"t.cjs"),"process.exit(0);\n");fs.writeFileSync(path.join(repo,".env"),"SECRET=x\n");return{root,repo,jobs,cleanup:()=>fs.rmSync(root,{recursive:true,force:true})};}

test("sandbox snapshot excludes protected files and symlinks",()=>{
  const f=fixture();try{const outside=path.join(f.root,"outside.txt");fs.writeFileSync(outside,"x");try{fs.symlinkSync(outside,path.join(f.repo,"link.txt"));}catch{}
    const dst=path.join(f.root,"copy"),summary=copySnapshot(f.repo,dst);assert.ok(fs.existsSync(path.join(dst,"a.js")));assert.equal(fs.existsSync(path.join(dst,".env")),false);assert.equal(fs.existsSync(path.join(dst,"link.txt")),false);assert.ok(summary.files>=3);
  }finally{f.cleanup();}
});

test("native sandbox args expose only snapshot, private tmp, timeout, and command",()=>{
  const args=buildSandboxArgs({snapshotDir:"/sandbox-jobs/jobs/JOB_1/repo",tmpDir:"/sandbox-jobs/jobs/JOB_1/tmp",timeoutMs:15000,command:"/usr/local/bin/node",args:["--check","a.js"]});const wire=args.join(" ");const extended=buildSandboxArgs({snapshotDir:"/sandbox-jobs/jobs/JOB_1/repo",tmpDir:"/sandbox-jobs/jobs/JOB_1/tmp",timeoutMs:15000,command:"npm",args:["run","test"],nodeModules:"/app/node_modules",allowLoopbackTcp:true}).join(" ");assert.match(extended,/--node-modules \/app\/node_modules/);assert.match(extended,/--allow-loopback-tcp/);
  assert.match(wire,/--snapshot \/sandbox-jobs\/jobs\/JOB_1\/repo/);assert.match(wire,/--tmp \/sandbox-jobs\/jobs\/JOB_1\/tmp/);assert.match(wire,/--timeout-ms 15000/);assert.doesNotMatch(wire,/\/workspace/);assert.doesNotMatch(wire,/\/run\/secrets/);assert.doesNotMatch(wire,/docker\.sock/);
});

test("sandbox action resolver is allowlisted and package scripts must exist",()=>{
  const f=fixture();try{assert.equal(resolveAction(f.repo,"package.test").label,"npm run test");assert.equal(resolveAction(f.repo,"node.check",{path:"a.js"}).label,"node --check a.js");assert.throws(()=>resolveAction(f.repo,"package.deploy"),/SANDBOX_ACTION_INVALID/);assert.throws(()=>resolveAction(f.repo,"node.check",{path:"..\/x.js"}),/SANDBOX_PATH_INVALID/);assert.throws(()=>resolveAction(f.repo,"package.build"),/SANDBOX_SCRIPT_NOT_CONFIGURED/);}finally{f.cleanup();}
});

test("sandbox helper probe requires Landlock ABI evidence",()=>{
  const ok=probeSandboxHelper({spawnSyncImpl:()=>({status:0,stdout:"LANDLOCK_ABI=4\nSECCOMP_FILTER=SUPPORTED\n",stderr:""})});assert.equal(ok.available,true);assert.equal(ok.landlock_abi,4);
  const bad=probeSandboxHelper({spawnSyncImpl:()=>({status:0,stdout:"unknown\n",stderr:""})});assert.equal(bad.available,false);assert.equal(bad.landlock_abi,null);
});

test("sandbox job preparation snapshots source and excludes protected material",()=>{
  const f=fixture();try{const job=prepareSandboxJob({sourceRepo:f.repo,jobRoot:f.jobs,action:"package.test",timeoutMs:5000});const req=readSandboxRequest(job.job_dir);assert.equal(req.job_id,job.job_id);assert.equal(req.action,"package.test");assert.ok(fs.existsSync(path.join(job.job_dir,"repo","a.js")));assert.equal(fs.existsSync(path.join(job.job_dir,"repo",".env")),false);}finally{f.cleanup();}
});

test("exact-source TypeScript 7 gate is fixed and absent from ordinary sandbox env",()=>{
  const ordinary=buildSandboxEnv({homeDir:"/tmp/home",npmCache:"/tmp/npm"});const exact=buildSandboxEnv({homeDir:"/tmp/home",npmCache:"/tmp/npm",requireTypeScript7Real:true});assert.equal(Object.prototype.hasOwnProperty.call(ordinary,"DEBUG_AI_REQUIRE_TS7_REAL"),false);assert.equal(exact.DEBUG_AI_REQUIRE_TS7_REAL,"1");
});

test("TypeScript 7 real requirement cannot be enabled without supervised exact-source package test scope",()=>{
  const f=fixture();try{const job=prepareSandboxJob({sourceRepo:f.repo,jobRoot:f.jobs,action:"package.test",timeoutMs:5000});assert.throws(()=>runPreparedSandboxJob({jobDir:job.job_dir,requireTypeScript7Real:true}),/SANDBOX_TS7_REAL_SCOPE_INVALID/);}finally{f.cleanup();}
});

test("prepared sandbox job fail-closes when native helper probe is unavailable",()=>{
  const f=fixture();try{const job=prepareSandboxJob({sourceRepo:f.repo,jobRoot:f.jobs,action:"node.check",args:{path:"a.js"},timeoutMs:5000});const fake=()=>({status:127,stdout:"",stderr:"missing",error:null});assert.throws(()=>runPreparedSandboxJob({jobDir:job.job_dir,spawnSyncImpl:fake}),/SANDBOX_HELPER_UNAVAILABLE/);assert.equal(fs.existsSync(path.join(job.job_dir,"repo")),true);assert.equal(fs.existsSync(path.join(job.job_dir,"tmp")),true);}finally{f.cleanup();}
});

test("terminal sandbox cleanup removes heavy work data but preserves request and result",()=>{
  const f=fixture();try{const job=prepareSandboxJob({sourceRepo:f.repo,jobRoot:f.jobs,action:"node.check",args:{path:"a.js"},timeoutMs:5000});const calls=[];const fake=(command,args)=>{calls.push({command,args});if(args[0]==="--probe")return{status:0,stdout:"LANDLOCK_ABI=4\nSECCOMP_FILTER=SUPPORTED\n",stderr:""};return{status:0,stdout:"ok",stderr:""};};const result=runPreparedSandboxJob({jobDir:job.job_dir,spawnSyncImpl:fake});assert.equal(result.pass,true);assert.equal(result.isolation.backend,"sidecar+landlock+seccomp");assert.equal(result.isolation.workspace_mount,"ABSENT");assert.equal(result.isolation.secret_mounts,"ABSENT");assert.equal(result.isolation.docker_socket,"ABSENT");assert.match(result.isolation.network,/SECCOMP_SOCKET_DENY/);assert.equal(result.isolation.typescript7_real,"DEFAULT");assert.equal(calls.length,2);assert.equal(readSandboxResult({jobRoot:f.jobs,jobId:job.job_id}).pass,true);assert.equal(fs.existsSync(path.join(job.job_dir,"repo")),false);assert.equal(fs.existsSync(path.join(job.job_dir,"tmp")),false);assert.equal(fs.existsSync(path.join(job.job_dir,"request.json")),true);assert.equal(fs.existsSync(path.join(job.job_dir,"result.json")),true);assert.equal(fs.readFileSync(path.join(f.repo,"a.js"),"utf8"),"const x=1;\n");}finally{f.cleanup();}
});

test("terminal sandbox cleanup rejects non-job directories",()=>{
  const f=fixture();try{assert.throws(()=>cleanupTerminalSandboxArtifacts(path.join(f.root,"not-a-job")),/SANDBOX_JOB_DIR_INVALID/);}finally{f.cleanup();}
});


test("candidate node.check accepts newly constructed JS only in isolated snapshot",()=>{
  const f=fixture();
  try{
    const job=prepareSandboxJob({sourceRepo:f.repo,jobRoot:f.jobs,action:"node.check",args:{path:"added.js"},timeoutMs:5000,candidate:{operations:[{type:"create",path:"added.js",content_utf8:"const created = true;\n"}]}});
    const req=readSandboxRequest(job.job_dir);
    assert.equal(req.action,"node.check");
    assert.equal(req.candidate_snapshot.construction,"MATERIALIZED_VERIFIED");
    assert.equal(fs.readFileSync(path.join(job.job_dir,"repo","added.js"),"utf8"),"const created = true;\n");
    assert.equal(fs.existsSync(path.join(f.repo,"added.js")),false);
    assert.throws(()=>prepareSandboxJob({sourceRepo:f.repo,jobRoot:f.jobs,action:"node.check",args:{path:"uncreated.js"},timeoutMs:5000}),/SANDBOX_SNAPSHOT_REQUIRED_PATH_MISSING|SANDBOX_REQUIRED_PATH|SNAPSHOT/);
  }finally{f.cleanup();}
});


test("candidate Node syntax job keeps exact BASELINE digest shared with package checks",()=>{
  const f=fixture();
  try{
    const candidate={operations:[{type:"create",path:"added.js",content_utf8:"const fresh = true;\n"}]};
    const check=prepareSandboxJob({sourceRepo:f.repo,jobRoot:f.jobs,action:"node.check",args:{path:"added.js"},timeoutMs:5000,requiredPaths:["package.json"],candidate});
    const pkg=prepareSandboxJob({sourceRepo:f.repo,jobRoot:f.jobs,action:"package.test",timeoutMs:5000,requiredPaths:["package.json"],candidate});
    assert.equal(check.request.source_snapshot.manifest.digest,pkg.request.source_snapshot.manifest.digest);
    assert.equal(check.request.candidate_snapshot.manifest.digest,pkg.request.candidate_snapshot.manifest.digest);
    assert.throws(()=>prepareSandboxJob({sourceRepo:f.repo,jobRoot:f.jobs,action:"node.check",args:{path:"absent.js"},timeoutMs:5000,requiredPaths:["package.json"],candidate}),/SANDBOX_NODE_CHECK_CANDIDATE_PATH_MISSING/);
  }finally{f.cleanup();}
});

test("candidate node.test is restricted to an isolated candidate snapshot",()=>{
  const f=fixture();
  try{
    const candidate={operations:[{type:"create",path:"added.test.cjs",content_utf8:"const test=require('node:test');test('ok',()=>{});\n"}]};
    const job=prepareSandboxJob({sourceRepo:f.repo,jobRoot:f.jobs,action:"node.test",args:{path:"added.test.cjs"},timeoutMs:5000,candidate});
    assert.equal(readSandboxRequest(job.job_dir).action,"node.test");
    assert.throws(()=>prepareSandboxJob({sourceRepo:f.repo,jobRoot:f.jobs,action:"node.test",args:{path:"a.test.cjs"},timeoutMs:5000}),/SANDBOX_NODE_TEST_CANDIDATE_REQUIRED/);
    assert.equal(fs.existsSync(path.join(f.repo,"added.test.cjs")),false);
  }finally{f.cleanup();}
});

test("candidate execution records post-run snapshot mutation as a failed result",()=>{
  const f=fixture();
  try{
    const job=prepareSandboxJob({sourceRepo:f.repo,jobRoot:f.jobs,action:"node.test",args:{path:"added.test.cjs"},timeoutMs:5000,candidate:{operations:[{type:"create",path:"added.test.cjs",content_utf8:"const test=require('node:test');test('ok',()=>{});\n"}]}});
    const fake=(command,args)=>{
      if(args[0]==="--probe")return{status:0,stdout:"LANDLOCK_ABI=4\n",stderr:""};
      fs.writeFileSync(path.join(job.job_dir,"repo","added.test.cjs"),"tampered\n");
      return{status:0,stdout:"ok",stderr:""};
    };
    const result=runPreparedSandboxJob({jobDir:job.job_dir,spawnSyncImpl:fake});
    assert.equal(result.pass,false);
    assert.equal(result.code,1);
    assert.equal(result.candidate_post_execution_snapshot.status,"FAIL");
    assert.equal(readSandboxResult({jobRoot:f.jobs,jobId:job.job_id}).candidate_post_execution_snapshot.status,"FAIL");
  }finally{f.cleanup();}
});
