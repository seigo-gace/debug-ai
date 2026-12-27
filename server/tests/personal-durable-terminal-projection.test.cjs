const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
const {RunAuthority}=require("../run-authority"),{RepoPolicy}=require("../repo-policy"),{createWorkflow}=require("../workflow"),{createPersonalDevelopmentApi}=require("../personal-development-api"),{createServer}=require("../http"),{DurableWriterLock}=require("../../orchestrator/durable-writer-lock"),{DurableFileIO}=require("../../orchestrator/durable-file-io"),{makeDurableAnalysisInput}=require("../control/durable-workflow-input"),{makeDurableWorkflowStage}=require("../control/durable-workflow-stage");
test("same admitted UUID reports idle durable BLOCKED instead of stale legacy state", {timeout:20000}, async()=>{
const root=fs.mkdtempSync(path.join(os.tmpdir(),"status-observe-")),repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");fs.mkdirSync(repo);fs.writeFileSync(path.join(repo,"a.js"),"module.exports=42;\n");fs.mkdirSync(runtimeRoot,{mode:0o700});
const lock=DurableWriterLock.acquire({root:path.join(runtimeRoot,"durable")}),policy=new RepoPolicy({workspaceRoot:root,allowlist:"repo"}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:new DurableFileIO({writerLock:lock})});
let calls=0,server;const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",planning_model:"deepseek4b",local_role_route_binding:"a".repeat(64),commandModelStatus:()=>({configured_models:["deepseek4b","mimo9b","qwen38","dasd4b"]}),call:async()=>{calls++;throw Error("unexpected");},callRoleModel:async()=>{calls++;throw Error("unexpected");}};
try{
 const request={request_id:crypto.randomUUID(),repo,request:"Inspect old fixture failures without applying changes"},origin={chat_id:request.request_id,turn_id:crypto.createHash("sha256").update(JSON.stringify([repo,request.request.trim()])).digest("hex").slice(0,36)};
 authority.bindPersonalDevelopmentRequest({requestId:request.request_id,repo,rawRequest:request.request,claim:true});
 const legacy=authority.start({rawRequest:request.request,repo});
 const input=makeDurableAnalysisInput({runId:legacy.run_id,rawRequest:request.request,executionProfile:"PERSONAL_DEVELOPMENT",chatOrigin:origin,commandMode:"QWEN_ONLY"});
 await authority.initializeDurable(legacy,{initialAnalysisInput:input});
 const failure=makeDurableWorkflowStage({runId:legacy.run_id,key:"last_execution_failure",payload:{code:"DURABLE_REPOSITORY_REVISION_BLOCKED"}});
 await authority.commitDurable({runId:legacy.run_id,manifestPatch:{job:{status:"BLOCKED"},workflow_input_refs:{last_execution_failure:failure.path},workflow_cursor:{step_id:"CAUSAL_SCOUT",step_phase:"BLOCKED",step_input_ref:input.path,step_result_ref:null,active_role_execution_id:null}},runStatePatch:{job_status:"BLOCKED"},immutableRecords:[{path:failure.path,record:failure.record}]});
 authority.retainChatOrigin(legacy.run_id);
 const original=authority.loadDurable(legacy.run_id);
 const workflow=createWorkflow({aiCore,authority,repoPolicy:policy});
 let pendingRelease,pendingCalls=0;
 const api=createPersonalDevelopmentApi({aiCore,authority,repoPolicy:policy,workflow,develop:async()=>{pendingCalls++;return await new Promise(resolve=>{pendingRelease=resolve;});}});
 server=createServer({workflow,personalDevelopmentApi:api});await new Promise(r=>server.listen(0,"127.0.0.1",r));
 const req=async(op,x)=>{const r=await fetch("http://127.0.0.1:"+server.address().port+"/v1/develop/"+op,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(x)});assert.equal(r.status,op==="start"?202:200);return r.json();};
 const existing=await req("lookup",request),same=await req("start",request);assert.equal(existing.run_id,legacy.run_id);assert.equal(existing.run_status.durable.job_status,"BLOCKED");assert.equal(existing.run_status.durable.workflow_cursor.step_id,"CAUSAL_SCOUT");assert.equal(existing.run_status.durable.last_execution_error,"DURABLE_REPOSITORY_REVISION_BLOCKED");assert.equal(existing.state,"BLOCKED");assert.equal(existing.complete,false);assert.equal(existing.followup_required,true);assert.deepEqual(same,existing);assert.equal(pendingCalls,0);
 const other={...request,request_id:crypto.randomUUID()};const pre=await req("start",other),during=await req("lookup",other);assert.equal(pre.state,"PLANNING");assert.equal(during.state,"PLANNING");assert.equal(during.run_id,null);assert.deepEqual(await req("lookup",request),existing);assert.equal(pendingCalls,1);
 console.log("STATUS_OBSERVATION",JSON.stringify({same_request_state:existing.state,run_id:existing.run_id,durable:existing.run_status.durable.job_status,phase:existing.run_status.durable.workflow_cursor.step_id,failure:existing.run_status.durable.last_execution_error,other_pending_state:during.state,other_run_id:during.run_id,model_calls:calls,planner_calls:pendingCalls}));
 pendingRelease({content:"fixture no admission",develop:{state:"BLOCKED",reason:"FIXTURE_NO_ACCEPTANCE"}});for(let i=0;i<40;i++){if((await req("lookup",other)).state!=="PLANNING")break;await new Promise(r=>setTimeout(r,10));}
 assert.deepEqual(authority.loadDurable(legacy.run_id),original);assert.equal(calls,0);assert.equal(authority.listRunIds().length,1);
}finally{if(server?.listening){server.closeAllConnections();await new Promise(r=>server.close(r));}lock.close();fs.rmSync(root,{recursive:true,force:true});}
});
