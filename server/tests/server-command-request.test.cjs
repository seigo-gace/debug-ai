"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {ServerCommandRequestService,normalizeGitHubWriteArguments}=require("../control/server-command-request.js");
function fixture(){const workspace=fs.mkdtempSync(path.join(os.tmpdir(),"debugai-server-command-")),repo=path.join(workspace,"debug-ai"),testRepo=path.join(repo,".debugai-input","test-repos","AI-Numbers");fs.mkdirSync(testRepo,{recursive:true});const repoPolicy={assertRepo(value){const resolved=path.resolve(value);if(resolved===path.resolve(repo)||resolved===path.resolve(testRepo))return resolved;throw new Error("REPO_NOT_ALLOWLISTED");}};return{workspace,repo,testRepo,service:new ServerCommandRequestService({repoPolicy,defaultRepo:repo}),cleanup:()=>fs.rmSync(workspace,{recursive:true,force:true})};}
test("server command queues only fixed read-only command ids",()=>{const f=fixture();try{const q=f.service.request({command_id:"project.pwd"});assert.equal(q.state,"QUEUED");assert.equal(q.command_id,"project.pwd");const body=JSON.parse(fs.readFileSync(path.join(f.repo,".debugai-input","server-command","requests",q.id+".json"),"utf8"));assert.equal(body.action,"read");assert.equal(body.command_id,"project.pwd");assert.equal(body.repo,f.repo);assert.equal("human_approved" in body,false);for(const id of ["project.git_status","project.git_changed_paths","project.git_recent_commits","service.debug_ai_state","service.sandbox_state","service.debug_ai_health","system.disk_usage","system.projects_inventory","asteria.baseline_probe_start","asteria.baseline_probe_status","canonical.devlog_activate_status","github.auth_status","github.repo_view","github.pr_current","github.actions_recent","github.control_current"])assert.equal(f.service.request({command_id:id}).command_id,id);
    const inspect=f.service.request({command_id:"system.project_file_inspect",arguments:["debug-ai","README.md"]});assert.deepEqual(inspect.arguments,["debug-ai","README.md"]);
    assert.throws(()=>f.service.request({command_id:"system.project_file_inspect",arguments:["debug-ai",".env"]}),/PROJECT_FILE_INSPECT_PATH_FORBIDDEN/);assert.throws(()=>f.service.request({command_id:"canonical.devlog_activate_start"}),/CANONICAL_DEVLOG_MASTER_APPROVAL_REQUIRED/);const activation=f.service.request({command_id:"canonical.devlog_activate_start",human_approved:true,master_approved:true});assert.equal(activation.action,"write");assert.equal(activation.approval_class,"MASTER");const activationBody=JSON.parse(fs.readFileSync(path.join(f.repo,".debugai-input","server-command","requests",activation.id+".json"),"utf8"));assert.equal(activationBody.master_approved,true);assert.equal(activationBody.action,"write");assert.throws(()=>f.service.request({command_id:"bash"}),/SERVER_COMMAND_NOT_ALLOWED/);const gh=f.service.request({command_id:"github.gh_read",arguments:["pr","view","--repo","seigo-gace/debug-ai","--json","number,state"]});assert.deepEqual(gh.arguments,["pr","view","--repo","seigo-gace/debug-ai","--json","number,state"]);assert.throws(()=>f.service.request({command_id:"github.gh_read",arguments:["pr","merge","40"]}),/GITHUB_GH_READ_MUTATION_FORBIDDEN/);assert.throws(()=>f.service.request({command_id:"github.gh_read",arguments:["api","repos/seigo-gace/debug-ai/issues","-f","title=x"]}),/GITHUB_GH_READ/);const scoped=f.service.request({command_id:"project.git_status",repo:f.testRepo});assert.equal(scoped.repo,f.testRepo);const py=f.service.request({command_id:"project.python_unittest",repo:f.testRepo,arguments:["debugai_dogfood/test_easy_version_bug.py"]});assert.deepEqual(py.arguments,["debugai_dogfood/test_easy_version_bug.py"]);assert.throws(()=>f.service.request({command_id:"project.python_unittest",repo:f.testRepo,arguments:["../escape.py"]}),/PYTHON_UNITTEST_PATH_INVALID/);}finally{f.cleanup();}});

test("read-only host inventory accepts a simple page and rejects arbitrary arguments",()=>{
  const f=fixture();try{
    const first=f.service.request({command_id:"system.projects_inventory"});
    assert.deepEqual(first.arguments,["0"]);
    const next=f.service.request({command_id:"system.projects_inventory",arguments:["12"]});
    assert.deepEqual(next.arguments,["12"]);
    const queued=JSON.parse(fs.readFileSync(path.join(f.repo,".debugai-input","server-command","requests",next.id+".json"),"utf8"));
    assert.equal(queued.action,"read");
    assert.equal(queued.command_id,"system.projects_inventory");
    assert.deepEqual(queued.arguments,["12"]);
    for(const args of [["../etc"],["1","rm"],["-1"],["10000"],["1;whoami"]])
      assert.throws(()=>f.service.request({command_id:"system.projects_inventory",arguments:args}),/PROJECT_INVENTORY_PAGE_INVALID|SERVER_COMMAND_ARGUMENTS_INVALID/);
  }finally{f.cleanup();}
});

test("server command execute returns request identity and preserves it on failure",async()=>{
  const f=fixture();try{
    f.service.status=id=>({schema:"debugai.server-command-status/v1",id,state:"PASS",result:{command_id:"project.pwd",stdout:"/home/admin1/projects/debug-ai",exit_code:0,read_only:true}});
    const pass=await f.service.execute({command_id:"project.pwd"});
    assert.match(pass.request_id,/^cmd_[0-9a-f]{24}$/);assert.equal(pass.stdout,"/home/admin1/projects/debug-ai");
    f.service.status=id=>({schema:"debugai.server-command-status/v1",id,state:"FAIL",error:"COMMAND_EXEC_FAILED"});
    await assert.rejects(()=>f.service.execute({command_id:"project.pwd"}),error=>{assert.match(error.request_id,/^cmd_[0-9a-f]{24}$/);assert.equal(error.command_id,"project.pwd");assert.equal(error.code,"SERVER_COMMAND_EXEC_FAILED");return true;});
  }finally{f.cleanup();}
});

test("server command status falls back to queue-root readback mirror",()=>{
  const f=fixture();try{
    const q=f.service.request({command_id:"project.pwd"}),root=path.join(f.repo,".debugai-input","server-command");
    fs.unlinkSync(path.join(root,"requests",q.id+".json"));
    fs.writeFileSync(path.join(root,`readback_${q.id}.json`),JSON.stringify({schema:"debugai.server-command-status/v1",id:q.id,state:"PASS",result:{command_id:"project.pwd",stdout:"/home/admin1/projects/debug-ai",exit_code:0,read_only:true}}));
    const out=f.service.status(q.id);assert.equal(out.state,"PASS");assert.equal(out.result.stdout,"/home/admin1/projects/debug-ai");assert.equal(out.request_binding,"RETAINED_REQUEST_UNAVAILABLE");
  }finally{f.cleanup();}
});

test("server command status treats processing file as RUNNING instead of NOT_FOUND",()=>{
  const f=fixture();try{
    const q=f.service.request({command_id:"project.pwd"}),root=path.join(f.repo,".debugai-input","server-command");
    fs.mkdirSync(path.join(root,"processing"),{recursive:true});
    fs.renameSync(path.join(root,"requests",q.id+".json"),path.join(root,"processing",q.id+".json"));
    assert.deepEqual(f.service.status(q.id),{schema:"debugai.server-command-status/v1",id:q.id,state:"RUNNING"});
  }finally{f.cleanup();}
});

test("server command execute waits through RUNNING and returns PASS",async()=>{
  const f=fixture();try{
    let calls=0;
    f.service.status=id=>{calls+=1;return calls===1?{schema:"debugai.server-command-status/v1",id,state:"RUNNING"}:{schema:"debugai.server-command-status/v1",id,state:"PASS",result:{command_id:"project.pwd",stdout:"/home/admin1/projects/debug-ai",exit_code:0,read_only:true}};};
    const out=await f.service.execute({command_id:"project.pwd"});
    assert.ok(calls>=2);assert.equal(out.stdout,"/home/admin1/projects/debug-ai");assert.match(out.request_id,/^cmd_[0-9a-f]{24}$/);
  }finally{f.cleanup();}
});


test("github write gateway separates routine and master-gated gh operations",()=>{
  const f=fixture();try{
    const routine=f.service.requestGitHubMutation({human_approved:true,arguments:["issue","comment","41","--repo","seigo-gace/debug-ai","--body","checkpoint"]});
    assert.equal(routine.state,"QUEUED");assert.equal(routine.action,"write");assert.equal(routine.approval_class,"ROUTINE");
    assert.throws(()=>f.service.requestGitHubMutation({human_approved:false,arguments:["issue","comment","41","--body","x"]}),/GITHUB_GH_WRITE_HUMAN_APPROVAL_REQUIRED/);
    assert.throws(()=>f.service.requestGitHubMutation({human_approved:true,arguments:["pr","merge","40","--repo","seigo-gace/debug-ai"]}),/GITHUB_GH_WRITE_MASTER_APPROVAL_REQUIRED/);
    const merge=f.service.requestGitHubMutation({human_approved:true,master_approved:true,arguments:["pr","merge","40","--repo","seigo-gace/debug-ai","--merge"]});
    assert.equal(merge.approval_class,"MASTER");
    assert.equal(normalizeGitHubWriteArguments(["project","item-edit","--id","PVTI_x","--field-id","PVTF_x","--text","Gate"],{}).approval,"ROUTINE");
  }finally{f.cleanup();}
});

test("HTTP and CLI reuse Server Command service request/status and GitOps contracts",async t=>{
  const {createServer}=require("../http.js"),{execute}=require("../../bin/debugai.js");
  const f=fixture();t.after(f.cleanup);
  const calls=[],request=f.service.request.bind(f.service),status=f.service.status.bind(f.service);
  f.service.request=body=>{calls.push(["request",body]);return request(body);};
  f.service.status=id=>{calls.push(["status",id]);return status(id);};
  const {GitOpsRequestService}=require("../control/gitops-request.js"),actualGitOps=new GitOpsRequestService({repoPolicy:f.service.repoPolicy});
  const gitOps={request(body){calls.push(["gitops-request",body]);return actualGitOps.request(body);},status(body){calls.push(["gitops-status",body]);return actualGitOps.status(body);}};
  const server=createServer({workflow:{},serverCommand:f.service,gitOps});
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const base=`http://127.0.0.1:${server.address().port}`,env={DEBUGAI_URL:base,DEBUGAI_STATE_FILE:path.join(f.workspace,"session.json")};
  const input={command_id:"project.pwd",repo:f.repo,arguments:[]};
  const q=await execute(["server-command","request","--input-json",JSON.stringify(input)],{env});
  assert.equal(q.result.state,"QUEUED");assert.deepEqual(calls[0],["request",input]);
  const s=await execute(["server-command","status","--input-json",JSON.stringify({id:q.result.id})],{env});
  assert.equal(s.result.state,"QUEUED");assert.deepEqual(calls[1],["status",q.result.id]);
  for(const bad of [{command_id:"bash",repo:f.repo},{command_id:"project.pwd",repo:"/forbidden"}]){
    await assert.rejects(execute(["server-command","request","--input-json",JSON.stringify(bad)],{env}),/SERVER_COMMAND_NOT_ALLOWED|REPO_NOT_ALLOWLISTED/);
  }
  const gitBody={repo:f.repo,action:"publish",human_approved:true,branch:"main",expected_head:"a".repeat(40),files:["a.js"],commit_message:"fixture",candidate_id:"patch_"+"b".repeat(24),candidate_hash:"b".repeat(64)};
  await assert.rejects(execute(["gitops","request","--input-json",JSON.stringify({...gitBody,human_approved:false})],{env}),/GITOPS_HUMAN_APPROVAL_REQUIRED/);
  const gitQueued=await execute(["gitops","request","--input-json",JSON.stringify(gitBody)],{env});
  assert.equal(gitQueued.result.state,"QUEUED");assert.deepEqual(calls.at(-1),["gitops-request",gitBody]);
  const gitStatus={repo:f.repo,id:gitQueued.result.id};
  assert.equal((await execute(["gitops","status","--input-json",JSON.stringify(gitStatus)],{env})).result.state,"QUEUED");
  assert.deepEqual(calls.at(-1),["gitops-status",gitStatus]);
  assert.equal(fs.existsSync(env.DEBUGAI_STATE_FILE),false);
  const response=await fetch(`${base}/v1/server-command/request`,{method:"POST",body:JSON.stringify(input)});
  assert.equal(response.status,202);
  const unavailable=createServer({workflow:{}});await new Promise(resolve=>unavailable.listen(0,"127.0.0.1",resolve));
  try{for(const route of ["request","status"]){const r=await fetch(`http://127.0.0.1:${unavailable.address().port}/v1/server-command/${route}`,{method:"POST",body:"{}"});assert.equal(r.status,400);assert.equal((await r.json()).error,"SERVER_COMMAND_UNAVAILABLE");}}finally{await new Promise(resolve=>unavailable.close(resolve));}
});

test("existing Host bounded Docker devlog read permits only known Compose service and a short tail",()=>{
  const f=fixture();try{
    const x=f.service.request({command_id:"service.debug_ai_logs",arguments:["debug-ai","12"]});
    assert.equal(x.action,"read");assert.deepEqual(x.arguments,["debug-ai","12"]);
    const y=f.service.request({command_id:"service.debug_ai_logs",arguments:["sandbox-runner","1"]});
    assert.deepEqual(y.arguments,["sandbox-runner","1"]);
    for(const invalid of [[],["server-core","12"],["debug-ai","21"],["debug-ai","0"],["debug-ai","10","exec"],["debug-ai","1;rm"]]){
      assert.throws(()=>f.service.request({command_id:"service.debug_ai_logs",arguments:invalid}),/SERVER_COMMAND|LOG_TAIL/);
    }
    const z=f.service.request({command_id:"service.registered_container_logs",arguments:["tgserver-tgs","5"]});
    assert.deepEqual(z.arguments,["tgserver-tgs","5"]);
    for(const invalid of [[],["","5"],["../x","5"],["tgserver-tgs","21"],["tgserver-tgs","0"]]){
      assert.throws(()=>f.service.request({command_id:"service.registered_container_logs",arguments:invalid}),/SERVER_COMMAND|REGISTERED_CONTAINER|LOG_TAIL/);
    }
  }finally{f.cleanup();}
});

test("same-id Host result must preserve command/action receipt, never overwrite request identity or become false evidence",async t=>{
 const f=fixture();t.after(f.cleanup);const {createReadOnlyToolRuntime}=require("../control/read-only-tool-runtime.js"),{RepoPolicy}=require("../repo-policy.js");
 const events=[],runtime=createReadOnlyToolRuntime({repo:f.repo,repoPolicy:new RepoPolicy({workspaceRoot:f.workspace}),serverCommand:f.service,onServerCommandEvent:async x=>events.push(x)});
 const run=(command_id="project.pwd")=>runtime.execute({role:"code_scout",selectedSkillIds:["failure-scope-reduction"],tool:"server.command.read",arguments:{command_id}});
 const real={command_id:"project.pwd",stdout:"/actual/workspace",exit_code:0,read_only:true};
 for(const [change,outer] of [[{command_id:"project.git_head"},{}],[{read_only:false},{}],[{exit_code:"0"},{}],[{stdout:null},{}],[{request_id:"forged"},{}],[{}, {command_id:"project.git_head"}]]){
  f.service.status=id=>({schema:"debugai.server-command-status/v1",id,state:"PASS",command_id:"project.pwd",result:{...real,...change},...outer});
  await assert.rejects(run(),/SERVER_COMMAND_RESULT_BINDING_INVALID/);
  assert.equal(events.at(-1).status,"FAIL");assert.match(events.at(-1).request_id,/^cmd_[0-9a-f]{24}$/);
 }
 f.service.status=id=>({schema:"debugai.server-command-status/v1",id,state:"PASS",command_id:"project.pwd",result:real});
 const valid=await run();assert.equal(valid.data.command_id,"project.pwd");assert.equal(valid.data.stdout,real.stdout);assert.equal(valid.data.read_only,true);
 // Command execution result is distinct from the test verdict. Preserve nonzero
 // subprocess exits as evidence rather than claiming actual test success.
 f.service.status=id=>({schema:"debugai.server-command-status/v1",id,state:"PASS",command_id:"project.python_unittest",result:{command_id:"project.python_unittest",stdout:"FAILED",exit_code:1,read_only:true}});
 const failedTest=await f.service.execute({command_id:"project.python_unittest",repo:f.testRepo,arguments:["test_x.py"]});assert.equal(failedTest.exit_code,1);assert.equal(failedTest.stdout,"FAILED");
});

test("actual HTTP status rejects a wrong command output stored under valid retained Host request id",async t=>{
 const f=fixture();t.after(f.cleanup);const {createServer}=require("../http.js"),{execute}=require("../../bin/debugai.js"),server=createServer({workflow:{},serverCommand:f.service});
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const env={DEBUGAI_URL:"http://127.0.0.1:"+server.address().port,DEBUGAI_STATE_FILE:path.join(f.workspace,"unused.json")};
 const q=(await execute(["server-command","request","--input-json",JSON.stringify({command_id:"project.pwd",repo:f.repo})],{env})).result;
 const root=f.service.queueRoot();fs.mkdirSync(path.join(root,"done"));fs.mkdirSync(path.join(root,"status"));fs.renameSync(path.join(root,"requests",q.id+".json"),path.join(root,"done",q.id+".json"));
 const file=path.join(root,"status",q.id+".json"),status={schema:"debugai.server-command-status/v1",id:q.id,state:"PASS",command_id:"project.git_head",result:{command_id:"project.git_head",stdout:"wrong",exit_code:0,read_only:true}};
 fs.writeFileSync(file,JSON.stringify(status));const args=["server-command","status","--input-json",JSON.stringify({id:q.id})];
 await assert.rejects(execute(args,{env}),/SERVER_COMMAND_RESULT_BINDING_INVALID/);
 status.command_id=status.result.command_id="project.pwd";status.result.stdout=f.repo;fs.writeFileSync(file,JSON.stringify(status));
 const recovered=await execute(args,{env});assert.equal(recovered.result.id,q.id);assert.equal(recovered.result.result.stdout,f.repo);assert.equal(recovered.result.request_binding,"RETAINED_REQUEST_COMMAND_ACTION_MATCH");assert.equal(fs.readdirSync(path.join(root,"requests")).length,0);
});

test("actual existing Host runner produces accepted retained command receipt in disposable local repo",async t=>{
 const f=fixture();t.after(f.cleanup);const {spawnSync}=require("node:child_process");
 fs.mkdirSync(path.join(f.repo,".git"));const q=f.service.request({command_id:"project.pwd"}),root=f.service.queueRoot(),file=path.join(root,"requests",q.id+".json");
 // Container path mapping is simulated only at the fixture boundary; the
 // unchanged runner requires its fixed canonical workspace root.
 const request=JSON.parse(fs.readFileSync(file,"utf8"));request.repo="/workspace/debug-ai";fs.writeFileSync(file,JSON.stringify(request));
 const runner=path.resolve(__dirname,"../../scripts/host-server-command-runner.sh"),r=spawnSync("bash",[runner],{encoding:"utf8",timeout:10000,env:{...process.env,DEBUG_AI_HOST_REPO:f.repo,DEBUG_AI_SERVER_COMMAND_DOCKER_BIN:"true",DEBUG_AI_SERVER_COMMAND_GH_BIN:"true",DEBUG_AI_SERVER_COMMAND_CURL_BIN:"true"}});
 assert.ifError(r.error);assert.equal(r.status,0,r.stderr);
 const status=f.service.status(q.id);assert.equal(status.id,q.id);assert.equal(status.command_id,"project.pwd");assert.equal(status.state,"PASS");assert.equal(status.result.stdout,f.repo);assert.equal(status.result.exit_code,0);assert.equal(status.result.read_only,true);assert.equal(status.request_binding,"RETAINED_REQUEST_COMMAND_ACTION_MATCH");
 assert.equal(fs.existsSync(path.join(root,"done",q.id+".json")),true);assert.equal(fs.readdirSync(path.join(root,"requests")).length,0);
});
