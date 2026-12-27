"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),cp=require("node:child_process"),crypto=require("node:crypto");
const {RunAuthority}=require("../run-authority.js"),{RepoPolicy}=require("../repo-policy.js"),{createWorkflow}=require("../workflow.js"),{createPersonalDevelopmentApi}=require("../personal-development-api.js");
const {DurableWriterLock}=require("../../orchestrator/durable-writer-lock.js"),{DurableFileIO}=require("../../orchestrator/durable-file-io.js"),{repositorySnapshotId}=require("../control/repository-snapshot.js");
const {RuntimeEvidenceStore}=require("../runtime-evidence.js");
for(const mutate of [false,true])test("read-only pre-research context preserves original revision after actual Scout receipt; mutate="+mutate,async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"read-only-context-revision-")),repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");
 fs.mkdirSync(repo);fs.mkdirSync(runtimeRoot,{mode:0o700});
 const source=path.join(repo,"a.js");fs.writeFileSync(source,"module.exports=42;\n");
 const git=(...args)=>cp.execFileSync("git",["-C",repo,...args],{stdio:"pipe"});
 git("init","-q");git("add","a.js");git("-c","user.name=Fixture","-c","user.email=fixture@example.invalid","commit","-qm","original");
 const expected=repositorySnapshotId(repo),lock=DurableWriterLock.acquire({root:path.join(runtimeRoot,"durable")});
 t.after(()=>{lock.close();fs.rmSync(root,{recursive:true,force:true});});
 const policy=new RepoPolicy({workspaceRoot:root}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:new DurableFileIO({writerLock:lock})});let calls=0,sourceObserved=false;
 const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",planning_model:"deepseek4b",local_role_route_binding:"a".repeat(64),commandModelStatus:()=>({configured_models:["deepseek4b","qwen38","mimo9b","dasd4b"]}),callRoleModel:async(role,model,opts)=>{
  assert.equal(role,"code_scout");assert.equal(model,"mimo9b");calls++;
  if(calls===1)return {content:JSON.stringify({tool_requests:[{tool:"source.read",arguments:{path:"a.js"},reason:"Inspect exact source"}]})};
  assert.equal(calls,2);assert.match(opts.user,/RUNTIME_TOOL_OBSERVATIONS_DATA_ONLY/);assert.match(opts.user,/module.exports=42/);sourceObserved=true;
  if(mutate)fs.writeFileSync(source,"module.exports=99;\n"); // independent fixture actor, never admitted model/Tool mutation
  return {content:JSON.stringify({relevant_files:["a.js"],call_path:[],contract_mismatch:null,excluded_files:[],unknowns:[]})};
 }};
 const workflow=createWorkflow({aiCore,authority,repoPolicy:policy,runtimeEvidence:new RuntimeEvidenceStore(runtimeRoot),sandboxVerification:{collect:async()=>assert.fail("source-only must not execute checks")}});
 const api=createPersonalDevelopmentApi({aiCore,authority,repoPolicy:policy,workflow,develop:async()=>assert.fail("planner must not run")});
 const req={request_id:crypto.randomUUID(),repo,request:"Inspect a.js and identify its exported value and change scope without mutation",role:"code_scout"};
 await api.start(req);let out;for(let i=0;i<400;i++){out=await api.lookup(req);if(out.execution_finished===true||out.run_status?.durable?.job_status==="BLOCKED")break;await new Promise(r=>setTimeout(r,10));}
 const state=authority.loadDurable(out.run_id),refs=state.manifest.workflow_input_refs,ctx=refs.research_context?authority.readDurableRecord(refs.research_context).payload:null,observed=repositorySnapshotId(repo);
 assert.equal(calls,2);assert.equal(sourceObserved,true);assert.equal(state.manifest.snapshot_refs.repository_snapshot_id,expected);
 console.log("PRE_CONTEXT_REVISION",JSON.stringify({mutate,job:state.state.job_status,expected,observed,context_revision:ctx?.repo_snapshot_id??null,initial_revision:ctx?.initial_scope?.repository_revision??null,calls,result_present:Boolean(out.run_status.read_only_research)}));
 if(mutate){
  assert.notEqual(observed,expected);assert.equal(fs.readFileSync(source,"utf8"),"module.exports=99;\n");
  assert.equal(state.state.job_status,"BLOCKED");assert.equal(ctx,null);assert.ok(!refs.read_only_research_result);assert.ok(!refs.read_only_research_review);
  const scout=authority.readDurableRecord(refs.code_scout).payload.result;
  const prior=scout.tool_loop.observations.flatMap(o=>o.results.map(i=>i.result)).find(r=>r.tool==="source.read");
  assert.ok(prior);require("../control/read-only-tool-runtime.js").assertToolResultIntegrity(prior);
  assert.equal(prior.data.content,"module.exports=42;\n");assert.equal(prior.data.sha256,crypto.createHash("sha256").update("module.exports=42;\n").digest("hex"));
  assert.equal(authority.readDurableRecord(refs.last_execution_failure).payload.code,"READ_ONLY_RESEARCH_REPO_MISMATCH");
  await assert.rejects(workflow.resumeAnalysis({runId:out.run_id}),/DURABLE_REPOSITORY_REVISION_BLOCKED|RUN_NOT_RECOVERABLE/);assert.equal(calls,2);
 }else{
  assert.equal(state.state.job_status,"DONE");assert.equal(out.state,"READ_ONLY_RESULT_UNVERIFIED");assert.equal(observed,expected);assert.equal(ctx.repo_snapshot_id,expected);
  assert.equal(ctx.initial_scope.repository_revision,expected);assert.equal(fs.readFileSync(source,"utf8"),"module.exports=42;\n");
  assert.ok(out.run_status.read_only_research.source_evidence.some(r=>r.tool==="source.read"&&r.data.content==="module.exports=42;\n"));
 }
});
