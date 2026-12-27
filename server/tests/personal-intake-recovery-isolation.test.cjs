"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),http=require("node:http"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {createCommandModule}=require("../command-module/index.js"),{executeCommandModel}=require("../adapters/command-model-gate.js"),{PERSONAL_MODEL_IDS}=require("../roles.js"),{RepoPolicy}=require("../repo-policy.js"),{RunAuthority}=require("../run-authority.js"),{DurableWriterLock}=require("../../orchestrator/durable-writer-lock.js"),{DurableFileIO}=require("../../orchestrator/durable-file-io.js"),{createPersonalDevelopmentApi}=require("../personal-development-api.js"),{createServer}=require("../http.js"),{fetch,Agent}=require("undici");
test("startup intake skips one unavailable original repo without losing independent valid UUID",{timeout:20000},async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"intake-recovery-isolation-")),runtimeRoot=path.join(root,"runtime"),gone=path.join(root,"gone"),alias=path.join(root,"alias"),live=path.join(root,"live");
 for(const p of [gone,alias,live,runtimeRoot])fs.mkdirSync(p,{mode:0o700});
 for(const p of [gone,alias,live])fs.writeFileSync(path.join(p,"a.js"),"module.exports=42;\n");
 const lock=DurableWriterLock.acquire({root:path.join(runtimeRoot,"durable")}),policy=new RepoPolicy({workspaceRoot:root,allowlist:"gone,alias,live"}),io=new DurableFileIO({writerLock:lock}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:io}),transport=new Agent();
 const requests=[{request_id:"11111111-1111-4111-8111-111111111111",repo:gone,request:"Inspect unavailable original source"},{request_id:"11111112-1111-4111-8111-111111111111",repo:alias,request:"Inspect moved canonical source"},{request_id:"22222222-2222-4222-8222-222222222222",repo:live,request:"Inspect independent available original source"}];
 const reserve=x=>authority.bindPersonalDevelopmentRequest({requestId:x.request_id,repo:x.repo,rawRequest:x.request,claim:true}),old=reserve(requests[0]),moved=reserve(requests[1]),next=reserve(requests[2]);
 assert.equal(authority.personalDevelopmentAdmissionIntent(old),"NOT_STARTED");assert.equal(authority.personalDevelopmentAdmissionIntent(next),"NOT_STARTED");fs.rmSync(gone,{recursive:true,force:true});fs.rmSync(alias,{recursive:true,force:true});fs.symlinkSync(live,alias,"dir");
 const id=PERSONAL_MODEL_IDS.deepseek4b,posts=[];
 const gate=http.createServer(async(req,res)=>{
  res.setHeader("content-type","application/json");
  if(req.method==="GET")return res.end(JSON.stringify({object:"list",data:[{object:"model",id}]}));
  let raw="";for await(const chunk of req)raw+=chunk;posts.push(JSON.parse(raw));
  res.setHeader("X-AI-Core-Local-Token-Budget",JSON.stringify({context_tokens:8192,effective_max_tokens:4096}));
  res.end(JSON.stringify({model:id,choices:[{finish_reason:"length",message:{content:"partial not deliverable"}}],usage:{prompt_tokens:100,completion_tokens:4096,total_tokens:4196}}));
 });
 await new Promise(resolve=>gate.listen(0,"127.0.0.1",resolve));
 const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",planning_model:"deepseek4b",local_thinking_max_tokens:4096,commandModelStatus:()=>({configured_models:["deepseek4b"]}),callCommandModel:(model,options)=>executeCommandModel({model,spec:{origin:"http://127.0.0.1:"+gate.address().port,model_id:id,runtime_context_tokens:8192,max_output_tokens:4096},options,fetchImpl:fetch,apiKey:"fixture-local-only",transport,timeoutMs:10000,externalQualification:false}),callChatModel:()=>assert.fail("fallback forbidden")};
 const command=createCommandModule({aiCore}),workflow={evaluateCommandModule:options=>command.evaluate(options),collectPlanningEvidence:()=>[],findChatAnalysis:()=>null,startAnalysis:()=>assert.fail("no Run from incomplete planner output")};
 const api=createPersonalDevelopmentApi({aiCore,workflow,repoPolicy:policy,authority}),server=createServer({workflow,personalDevelopmentApi:api});
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
 t.after(async()=>{for(const s of [server,gate]){s.closeAllConnections();await new Promise(r=>s.close(r));}await transport.close();lock.close();fs.rmSync(root,{recursive:true,force:true});});
 const recovered=await api.recoverPending();
 assert.deepEqual(recovered,{skipped:[{request_id:requests[0].request_id,code:"REPO_NOT_FOUND"},{request_id:requests[1].request_id,code:"PERSONAL_DEVELOPMENT_REQUEST_CONFLICT"}]});
 let out;
 const get=async(op,input)=>{const response=await fetch("http://127.0.0.1:"+server.address().port+"/v1/develop/"+op,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(input)});return response.json();};
 for(let i=0;i<200;i++){out=await get("lookup",requests[2]);if(out.state!=="PLANNING")break;await new Promise(r=>setTimeout(r,10));}
 assert.equal(out.error_code,"COMMAND_GATE_INCOMPLETE_RESPONSE");assert.equal(posts.length,1);assert.match(JSON.stringify(posts[0]),/independent available original/);
 assert.doesNotMatch(JSON.stringify(posts[0]),/unavailable original|moved canonical/);assert.equal(authority.personalDevelopmentAdmissionIntent(moved),"NOT_STARTED");assert.equal(authority.personalDevelopmentOutcome(requests[1].request_id),null);assert.equal(authority.personalDevelopmentAdmissionIntent(old),"NOT_STARTED");assert.equal(authority.personalDevelopmentOutcome(requests[0].request_id),null);assert.deepEqual(authority.listRunIds(),[]);
 assert.deepEqual(await get("start",requests[2]),out);assert.equal(posts.length,1);
 // A different shared-store/digest error is not an unavailable repo. It
 // remains fail-closed with no model dispatch and no invented outcome.
 const corrupt={request_id:"33333333-3333-4333-8333-333333333333",repo:live,request:"Corrupt intent fixture"};
 reserve(corrupt);
 io.writeImmutableRecord("durable/personal-development-admission-intent/"+corrupt.request_id+".json",{schema:"debugai.personal-development-admission-intent/v1",request_id:corrupt.request_id,request_binding_digest:"f".repeat(64)});
 await assert.rejects(()=>api.recoverPending(),{code:"PERSONAL_DEVELOPMENT_RECEIPT_INVALID"});
 assert.equal(authority.personalDevelopmentOutcome(corrupt.request_id),null);assert.equal(posts.length,1);
 console.log("INTAKE_RECOVERY_ISOLATION",JSON.stringify({skipped:recovered.skipped,independent_posts:posts.length,unavailable_intent:authority.personalDevelopmentAdmissionIntent(old),run_id:out.run_id}));
});
