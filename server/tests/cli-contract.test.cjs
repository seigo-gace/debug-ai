"use strict";

const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const http=require("node:http");
const os=require("node:os");
const path=require("node:path");
const {spawn}=require("node:child_process");

function runCli(args,env){return new Promise((resolve,reject)=>{const child=spawn(process.execPath,[path.join(__dirname,"..","..","bin","debugai.js"),...args],{env:{...process.env,...env},cwd:env.TEST_CWD,stdio:["ignore","pipe","pipe"]});let stdout="",stderr="";child.stdout.on("data",chunk=>stdout+=chunk);child.stderr.on("data",chunk=>stderr+=chunk);child.on("error",reject);child.on("close",code=>{let json;try{json=JSON.parse(stdout);}catch(error){return reject(new Error(`CLI_NON_JSON:${stdout}:${error.message}`));}resolve({code,json,stderr});});});}

test("debugai CLI is a JSON HTTP client for health, analyze, async start/resume, patch, verify, status, and inspect",async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"debugai-cli-")),repo=path.join(root,"repo"),state=path.join(root,"state.json");fs.mkdirSync(repo);t.after(()=>fs.rmSync(root,{recursive:true,force:true}));const calls=[];
  const analysis={run_id:"run_cli_1",state:"HYPOTHESIS_APPROVED",diagnosis:{public_statement:"fixture"},external_hypothesis_review:{json:{verdict:"PASS"}}};
  const server=http.createServer(async(req,res)=>{let raw="";for await(const chunk of req)raw+=chunk;const body=raw?JSON.parse(raw):null;calls.push({method:req.method,url:req.url,body});let value,status=200;
    if(req.url==="/health")value={ok:true,service:"debug-ai"};
    else if(req.url==="/v1/analyze")value=analysis;
    else if(req.url==="/v1/runs/start")value={schema:"debugai.run-accepted/v1",run_id:"run_cli_1",state:"RUNNING",resumed:false};
    else if(req.url==="/v1/runs/resume")value={schema:"debugai.run-accepted/v1",run_id:"run_cli_1",state:"RUNNING",resumed:true};
    else if(req.url==="/v1/status/run_cli_1")value={schema:"debugai.run-status/v1",run_id:"run_cli_1",state:"RESOLVING",project_dir:"/workspace/repo"};
    else if(req.url==="/v1/inspect/run_cli_1")value={schema:"debugai.run-inspection/v1",run:{run_id:"run_cli_1"},artifacts:{analysis:{payload:analysis}}};
    else if(req.url==="/v1/patch-candidate")value={run_id:"run_cli_1",state:"WAITING_MASTER_APPROVAL",candidate:{id:"patch_1",candidate_hash:"a".repeat(64)}};
    else if(req.url==="/v1/verify")value={schema:"debugai.verify-result/v1",repo:body.repo,read_only:true,patch_applied:false,verdict:"PASS"};
    else{status=404;value={error:"not_found"};}
    res.writeHead(status,{"content-type":"application/json"});res.end(JSON.stringify(value));
  });await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));const env={DEBUGAI_URL:`http://127.0.0.1:${server.address().port}`,DEBUGAI_STATE_FILE:state,DEBUGAI_SERVER_WORKSPACE_ROOT:"/workspace",DEBUGAI_WORKSPACE_HOST_PATH:root,TEST_CWD:repo};

  const health=await runCli(["health"],env);assert.equal(health.code,0);assert.equal(health.json.ok,true);assert.match(health.stderr,/health: PASS/);
  const analyze=await runCli(["analyze","investigate callback redirect"],env);assert.equal(analyze.code,0);assert.equal(analyze.json.run_id,"run_cli_1");assert.equal(JSON.parse(fs.readFileSync(state,"utf8")).run_id,"run_cli_1");
  const start=await runCli(["start","investigate async callback redirect"],env);assert.equal(start.code,0);assert.equal(start.json.state,"RUNNING");
  const resume=await runCli(["resume"],env);assert.equal(resume.code,0);assert.equal(resume.json.run_id,"run_cli_1");assert.match(resume.stderr,/resume: RUNNING/);
  const patch=await runCli(["patch","fix only the callback","--paths","src/auth.js"],env);assert.equal(patch.code,0);assert.equal(patch.json.state,"WAITING_MASTER_APPROVAL");
  const verify=await runCli(["verify","--repo",repo,"--paths","src/auth.js","--change-scope","oauth callback"],env);assert.equal(verify.code,0);assert.equal(verify.json.patch_applied,false);assert.match(verify.stderr,/verify: PASS/);
  const status=await runCli(["status","run_cli_1"],env);assert.equal(status.code,0);assert.equal(status.json.state,"RESOLVING");
  const inspect=await runCli(["inspect","run_cli_1"],env);assert.equal(inspect.code,0);assert.equal(inspect.json.run.run_id,"run_cli_1");

  const analyzeCalls=calls.filter(call=>call.url==="/v1/analyze");assert.equal(analyzeCalls.length,1);assert.equal(analyzeCalls[0].body.repo,"/workspace/repo");assert.equal(analyzeCalls[0].body.failure.message,"investigate callback redirect");assert.equal(analyzeCalls[0].body.runId,undefined);
  const startCall=calls.find(call=>call.url==="/v1/runs/start");assert.equal(startCall.body.failure.message,"investigate async callback redirect");const resumeCall=calls.find(call=>call.url==="/v1/runs/resume");assert.deepEqual(resumeCall.body,{runId:"run_cli_1"});
  const patchCall=calls.find(call=>call.url==="/v1/patch-candidate");assert.equal(patchCall.body.runId,"run_cli_1");assert.deepEqual(patchCall.body.selectedPaths,["src/auth.js"]);assert.deepEqual(patchCall.body.analysis,analysis);
  const verifyCall=calls.find(call=>call.url==="/v1/verify");assert.equal(verifyCall.body.repo,"/workspace/repo");assert.deepEqual(verifyCall.body.selectedPaths,["src/auth.js"]);assert.equal(calls.some(call=>call.url==="/v1/approve-apply-verify"),false);
});

test("debugai verify preserves JSON output and exits non-zero for non-PASS verdict",async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"debugai-cli-fail-"));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));const server=http.createServer((_req,res)=>{res.writeHead(200,{"content-type":"application/json"});res.end(JSON.stringify({schema:"debugai.verify-result/v1",repo:"/workspace/repo",read_only:true,patch_applied:false,verdict:"UNKNOWN"}));});await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
  const out=await runCli(["verify","--repo","/workspace/repo"],{DEBUGAI_URL:`http://127.0.0.1:${server.address().port}`,DEBUGAI_STATE_FILE:path.join(root,"state.json"),TEST_CWD:root});assert.equal(out.code,2);assert.equal(out.json.verdict,"UNKNOWN");assert.equal(out.json.patch_applied,false);
});

test("debugai CLI errors are formal JSON and patch requires an analysis run",async()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"debugai-cli-error-"));try{const out=await runCli(["patch","fix it"],{DEBUGAI_URL:"http://127.0.0.1:1",DEBUGAI_STATE_FILE:path.join(root,"missing.json"),TEST_CWD:root});assert.equal(out.code,1);assert.equal(out.json.schema,"debugai.cli-error/v1");assert.equal(out.json.error,"PATCH_RUN_ID_REQUIRED");}finally{fs.rmSync(root,{recursive:true,force:true});}
});

test("CLI forwards exact guarded recovery to the same run and rejects implicit or malformed recovery before HTTP",async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"debugai-cli-recovery-")),state=path.join(root,"state.json");t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const calls=[];let allowed=true;
 const server=http.createServer(async(req,res)=>{let raw="";for await(const chunk of req)raw+=chunk;calls.push({url:req.url,body:JSON.parse(raw)});
  res.writeHead(allowed?202:409,{"content-type":"application/json"});res.end(JSON.stringify(allowed?{run_id:"run_original",state:"RUNNING"}:{error:"GRAPH_REVIEW_RECOVERY_STATE_MISMATCH"}));
 });await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const env={DEBUGAI_URL:"http://127.0.0.1:"+server.address().port,DEBUGAI_STATE_FILE:state,TEST_CWD:root};
 const recovery={expected_generation:20,expected_step:"CODE_SCOUT",failure_code:"PERSONAL_GRAPH_REVIEW_CONTEXT_RECOVERY"},args=["resume","--run-id","run_original","--recovery-json",JSON.stringify(recovery)];
 const ok=await runCli(args,env);assert.equal(ok.code,0);assert.equal(ok.json.run_id,"run_original");assert.deepEqual(calls,[{url:"/v1/runs/resume",body:{runId:"run_original",recovery}}]);
 const before=fs.readFileSync(state,"utf8");
 for(const bad of [["resume","--recovery-json",JSON.stringify(recovery)],["resume","--run-id","run_original","--recovery-json",JSON.stringify({...recovery,extra:true})],["resume","--run-id","run_original","--recovery-json","null"]]){
  const out=await runCli(bad,env);assert.equal(out.code,1);assert.equal(out.json.error,"RESUME_RECOVERY_INPUT_INVALID");
 }
 assert.equal(calls.length,1);allowed=false;
 const blocked=await runCli(args,env);assert.equal(blocked.code,1);assert.equal(blocked.json.error,"GRAPH_REVIEW_RECOVERY_STATE_MISMATCH");assert.deepEqual(calls[1],calls[0]);assert.equal(fs.readFileSync(state,"utf8"),before);
});

test("wait bounds a stalled HTTP status read by its own deadline and preserves the same run",async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"debugai-wait-deadline-"));
  const calls=[];let stalled=true;
  const server=http.createServer((req,res)=>{
    calls.push([req.method,req.url]);
    if(stalled)return;
    res.writeHead(200,{"content-type":"application/json"});
    res.end(JSON.stringify({run_id:"run_original",durable:{job_status:"DONE"}}));
  });
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  t.after(()=>{server.closeAllConnections();server.close();fs.rmSync(root,{recursive:true,force:true});});
  const {execute}=require("../../bin/debugai.js");
  const env={DEBUGAI_URL:"http://127.0.0.1:"+server.address().port,DEBUGAI_STATE_FILE:path.join(root,"state.json"),DEBUGAI_HTTP_TIMEOUT_MS:"30000"};
  const started=performance.now();
  await assert.rejects(execute(["wait","run_original","--timeout-ms","1000"],{env}),/WAIT_TIMEOUT/);
  assert.ok(performance.now()-started<5000,"wait must not inherit the long transport timeout");
  assert.deepEqual(calls,[["GET","/v1/status/run_original"]]);
  stalled=false;
  const observed=await execute(["status","run_original"],{env});
  assert.equal(observed.result.run_id,"run_original");
  assert.equal(observed.result.durable.job_status,"DONE");
  assert.deepEqual(calls,[["GET","/v1/status/run_original"],["GET","/v1/status/run_original"]]);
});

test("wait does not issue another status call after the polling deadline",async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"debugai-wait-poll-"));
  let calls=0;
  const server=http.createServer((_req,res)=>{calls++;res.writeHead(200,{"content-type":"application/json"});res.end(JSON.stringify({run_id:"run_original",durable:{job_status:"RUNNING"}}));});
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  t.after(()=>{server.closeAllConnections();server.close();fs.rmSync(root,{recursive:true,force:true});});
  const {execute}=require("../../bin/debugai.js");
  const env={DEBUGAI_URL:"http://127.0.0.1:"+server.address().port,DEBUGAI_STATE_FILE:path.join(root,"state.json"),DEBUGAI_HTTP_TIMEOUT_MS:"30000"};
  await assert.rejects(execute(["wait","run_original","--timeout-ms","1000","--interval-ms","5000"],{env}),/WAIT_TIMEOUT/);
  assert.equal(calls,1);
});

test("embedded CLI transport honors the supplied environment rather than process-global timeout configuration",async()=>{
  const {execute}=require("../../bin/debugai.js");
  await assert.rejects(execute(["health"],{env:{DEBUGAI_URL:"http://127.0.0.1:1",DEBUGAI_HTTP_TIMEOUT_MS:"0"}}),/DEBUGAI_HTTP_TIMEOUT_INVALID/);
});

test("structured verify preserves candidate and literal arrays; invalid mixed flags never reach HTTP",async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"debugai-cli-verify-exact-"));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 let wrongRepo=false;const calls=[],server=http.createServer(async(req,res)=>{let raw="";for await(const c of req)raw+=c;const body=JSON.parse(raw);calls.push({url:req.url,body});res.writeHead(200,{"content-type":"application/json"});res.end(JSON.stringify({schema:"debugai.verify-result/v1",repo:wrongRepo?"/workspace/other":body.repo,verdict:wrongRepo?"PASS":"FAIL",read_only:true,patch_applied:false,candidate_ref:{...body.candidateRef,diff_hash:"c".repeat(64),files:["x,y.js"]}}));});
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const state=path.join(root,"corrupt-session.json");fs.writeFileSync(state,"not json");
 const env={DEBUGAI_URL:"http://127.0.0.1:"+server.address().port,DEBUGAI_STATE_FILE:state,DEBUGAI_SERVER_WORKSPACE_ROOT:"/workspace",TEST_CWD:root};
 const input={repo:"/workspace/repo",paths:["x,y.js"],change_scope:["--literal"],task:"--task literal",candidate_ref:{id:"patch_"+"a".repeat(24),candidate_hash:"b".repeat(64)}},args=["verify","--input-json",JSON.stringify(input)];
 const valid=await runCli(args,env);assert.equal(valid.code,2);assert.equal(valid.json.verdict,"FAIL");
 assert.deepEqual(calls,[{url:"/v1/verify",body:{repo:input.repo,selectedPaths:input.paths,changeScope:input.change_scope,task:input.task,candidateRef:input.candidate_ref}}]);
 for(const invalid of [[...args,"--repo","/workspace/other"],[...args,"extra"],["verify","--input-json","{bad"],["verify","--input-json",JSON.stringify({...input,reviewMode:"SOURCE_ONLY"})],["verify","--input-json",JSON.stringify({...input,candidate_ref:{...input.candidate_ref,apply:true}})],["verify","--input-json",JSON.stringify({...input,paths:"x,y.js"})]]){
  const out=await runCli(invalid,env);assert.equal(out.code,1);assert.equal(out.json.schema,"debugai.cli-error/v1");assert.equal(calls.length,1);
 }
 wrongRepo=true;const mismatch=await runCli(args,env);assert.equal(mismatch.code,1);assert.equal(mismatch.json.error,"VERIFY_STRUCTURED_RECEIPT_MISMATCH_OUTCOME_UNKNOWN");assert.equal(calls.length,2);assert.equal(fs.readFileSync(state,"utf8"),"not json");
});

test("legacy CLI baseline verification never accepts a foreign repo or candidate PASS receipt",async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"debugai-cli-baseline-binding-"));let mode="foreign",calls=[];
 const server=http.createServer(async(req,res)=>{
  let raw="";for await(const c of req)raw+=c;const body=JSON.parse(raw);calls.push({url:req.url,body});
  const value={schema:"debugai.verify-result/v1",repo:mode==="foreign"?"/workspace/other":body.repo,read_only:true,patch_applied:false,verdict:"PASS",...(mode==="candidate"?{review_target:{kind:"ISOLATED_CANDIDATE",candidate_id:"patch_foreign",candidate_hash:"a".repeat(64)}}:{})};
  res.writeHead(200,{"content-type":"application/json"});res.end(JSON.stringify(value));
 });
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
 t.after(()=>{server.closeAllConnections();server.close();fs.rmSync(root,{recursive:true,force:true});});
 const env={DEBUGAI_URL:"http://127.0.0.1:"+server.address().port,DEBUGAI_STATE_FILE:path.join(root,"state.json"),DEBUGAI_SERVER_WORKSPACE_ROOT:"/workspace",TEST_CWD:root};
 for(const bad of ["foreign","candidate"]){mode=bad;const out=await runCli(["verify","--repo","/workspace/repo","--paths","src/a.js"],env);assert.equal(out.code,1);assert.equal(out.json.error,"VERIFY_LEGACY_RECEIPT_MISMATCH_OUTCOME_UNKNOWN");}
 mode="valid";const result=await runCli(["verify","--repo","/workspace/repo","--paths","src/a.js"],env);assert.equal(result.code,0);assert.equal(result.json.repo,"/workspace/repo");
 assert.equal(calls.length,3);assert.ok(calls.every(c=>c.url==="/v1/verify"&&c.body.repo==="/workspace/repo"&&c.body.selectedPaths[0]==="src/a.js"));
});

test("explicit legacy analysis Run cannot replace local session with a foreign receipt",async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"debugai-cli-analyze-binding-")),state=path.join(root,"state.json");
 const original={schema:"debugai-cli/v1",server:"http://127.0.0.1",run_id:"run_original",repo:"/workspace/repo",updated_at:"2026-12-27T00:00:00Z"};fs.writeFileSync(state,JSON.stringify(original));const before=fs.readFileSync(state,"utf8");let mode="foreign",calls=[];
 const server=http.createServer(async(req,res)=>{
  let raw="";for await(const c of req)raw+=c;const body=JSON.parse(raw);calls.push({url:req.url,body});
  const value=mode==="missing"?{state:"RUNNING"}:{run_id:mode==="foreign"?"run_other":body.runId||"run_new",state:"RUNNING"};
  res.writeHead(req.url==="/v1/runs/start"?202:200,{"content-type":"application/json"});res.end(JSON.stringify(value));
 });
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));t.after(()=>{server.closeAllConnections();server.close();fs.rmSync(root,{recursive:true,force:true});});
 const env={DEBUGAI_URL:"http://127.0.0.1:"+server.address().port,DEBUGAI_STATE_FILE:state,DEBUGAI_SERVER_WORKSPACE_ROOT:"/workspace",TEST_CWD:root};
 const result=await runCli(["analyze","original request","--repo","/workspace/repo","--run-id","run_original"],env);
 assert.equal(result.code,1);assert.equal(result.json.error,"ANALYSIS_RUN_RECEIPT_MISMATCH_OUTCOME_UNKNOWN");assert.equal(fs.readFileSync(state,"utf8"),before);
 mode="missing";const missing=await runCli(["start","new request","--repo","/workspace/repo"],env);assert.equal(missing.code,1);assert.equal(missing.json.error,"ANALYSIS_RUN_RECEIPT_MISMATCH_OUTCOME_UNKNOWN");assert.equal(fs.readFileSync(state,"utf8"),before);
 mode="valid";const same=await runCli(["analyze","original request","--repo","/workspace/repo","--run-id","run_original"],env);assert.equal(same.code,0);assert.equal(same.json.run_id,"run_original");assert.equal(JSON.parse(fs.readFileSync(state,"utf8")).run_id,"run_original");
 assert.equal(calls.length,3);assert.equal(calls[0].body.runId,"run_original");assert.equal(calls[1].body.runId,undefined);
});

test("explicit resume followed by implicit analysis targets the same server-owned repository, not the previous session repo",async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"debugai-cli-target-")),state=path.join(root,"state.json");t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const calls=[];let foreignStatus=false;
 const server=http.createServer(async(req,res)=>{
  let raw="";for await(const chunk of req)raw+=chunk;const body=raw?JSON.parse(raw):null;calls.push({method:req.method,url:req.url,body});
  let value;
  if(req.url==="/v1/runs/resume")value={schema:"debugai.run-accepted/v1",run_id:body.runId,state:"RUNNING",resumed:true};
  else if(req.url==="/v1/status/run_b")value={schema:"debugai.run-status/v1",run_id:foreignStatus?"run_a":"run_b",project_dir:"/workspace/repo-b",state:"RESOLVING"};
  else if(req.url==="/v1/runs/start"||req.url==="/v1/analyze")value={schema:"debugai.run-accepted/v1",run_id:body.runId||"run_new",state:"RUNNING"};
  else {res.writeHead(404,{"content-type":"application/json"});return res.end('{"error":"unexpected"}');}
  res.writeHead(200,{"content-type":"application/json"});res.end(JSON.stringify(value));
 });
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const base="http://127.0.0.1:"+server.address().port,env={DEBUGAI_URL:base,DEBUGAI_STATE_FILE:state,DEBUGAI_SERVER_WORKSPACE_ROOT:"/workspace",TEST_CWD:root};
 const setSession=()=>fs.writeFileSync(state,JSON.stringify({schema:"debugai-cli/v1",server:base,run_id:"run_a",repo:"/workspace/repo-a"}));
 setSession();assert.equal((await runCli(["resume","--run-id","run_b"],env)).code,0);
 assert.equal((await runCli(["start","follow-up requirement"],env)).code,0);
 assert.equal(calls.find(x=>x.url==="/v1/runs/start").body.repo,"/workspace/repo-b");
 setSession();assert.equal((await runCli(["analyze","same explicit Run","--run-id","run_b"],env)).code,0);
 assert.equal(calls.find(x=>x.url==="/v1/analyze").body.repo,"/workspace/repo-b");
 setSession();foreignStatus=true;const before=calls.filter(x=>x.method==="POST").length;
 const blocked=await runCli(["analyze","same explicit Run","--run-id","run_b"],env);
 assert.equal(blocked.code,1);assert.equal(blocked.json.error,"ANALYSIS_TARGET_RUN_STATUS_MISMATCH");assert.equal(calls.filter(x=>x.method==="POST").length,before);
 fs.writeFileSync(state,JSON.stringify({schema:"debugai-cli/v1",server:"http://127.0.0.1:1",run_id:"run_a",repo:"/workspace/repo-a"}));
 const changed=await runCli(["resume"],env);assert.equal(changed.code,1);assert.equal(changed.json.error,"RESUME_RUN_ID_REQUIRED");assert.equal(calls.filter(x=>x.method==="POST").length,before);
});
