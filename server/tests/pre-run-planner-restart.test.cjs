"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),http=require("node:http"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),{randomUUID}=require("node:crypto"),{spawn}=require("node:child_process"),{once}=require("node:events"),{PERSONAL_MODEL_IDS}=require("../roles.js");
test("actual lost Planner process before outcome may not replay the same UUID", {timeout:20000},async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"pre-run-planner-restart-")),repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");fs.mkdirSync(repo);fs.writeFileSync(path.join(repo,"a.js"),"module.exports=42;\n");fs.mkdirSync(runtimeRoot,{mode:0o700});
 const payload={request_id:randomUUID(),repo,request:"Inspect a.js and determine source facts"},id=PERSONAL_MODEL_IDS.deepseek4b,posts=[];
 let reached;const firstPost=new Promise(resolve=>reached=resolve);
 const gate=http.createServer(async(req,res)=>{
  res.setHeader("content-type","application/json");
  if(req.method==="GET")return res.end(JSON.stringify({object:"list",data:[{object:"model",id}]}));
  let raw="";for await(const chunk of req)raw+=chunk;posts.push(JSON.parse(raw));assert.equal(posts.at(-1).model,id);
  if(posts.length===1){reached();return;} // Actual POST observed, process killed before its response/outcome.
  res.setHeader("X-AI-Core-Local-Token-Budget",JSON.stringify({context_tokens:8192,effective_max_tokens:4096}));
  res.end(JSON.stringify({model:id,choices:[{finish_reason:"length",message:{content:"partial must not publish"}}],usage:{prompt_tokens:2523,completion_tokens:4096,total_tokens:6619}}));
 });
 await new Promise(resolve=>gate.listen(0,"127.0.0.1",resolve));
 let child=null,errors="";
 async function launch(mode){
  const p=spawn(process.execPath,[path.join(__dirname,"fixtures","pre-run-planner-restart.cjs"),root,"http://127.0.0.1:"+gate.address().port,mode],{stdio:["ignore","pipe","pipe"]});child=p;p.stderr.on("data",c=>errors+=c);
  return new Promise((resolve,reject)=>{let raw="";p.stdout.on("data",c=>{raw+=c;if(raw.includes("\n")){try{resolve(JSON.parse(raw.split("\n")[0]).port);}catch(error){reject(error);}}});p.once("exit",(code,signal)=>reject(Error("child ended before readiness: "+code+" "+signal+" "+errors)));});
 }
 async function post(port,operation){const r=await fetch("http://127.0.0.1:"+port+"/v1/develop/"+operation,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(payload)});return r.json();}
 try{
  const first=await launch("start");assert.equal((await post(first,"start")).state,"PLANNING");await firstPost;
  const stopped=once(child,"exit");child.kill("SIGKILL");await stopped;child=null;
  const second=await launch("recover");let out;
  for(let i=0;i<200;i++){out=await post(second,"lookup");if(out.state!=="PLANNING")break;await new Promise(r=>setTimeout(r,10));}
  assert.equal(posts.length,1,"same UUID must not dispatch a second Planner request after uncertain prior result");
  assert.equal(out.state,"PLANNING_FAILED_OR_UNCERTAIN");assert.equal(out.run_id,null);assert.equal(out.complete,false);
  assert.equal(out.error_code,"PERSONAL_DEVELOPMENT_PLANNING_DISPATCH_OUTCOME_UNKNOWN");
  assert.deepEqual(await post(second,"start"),out);assert.equal(posts.length,1);
  console.log("PLANNER_RESTART_NO_REPLAY",JSON.stringify({request_id:payload.request_id,posts:posts.length,state:out.state,error_code:out.error_code,run_id:out.run_id}));
 }finally{if(child&&child.exitCode===null&&child.signalCode===null){const ended=once(child,"exit");child.kill("SIGTERM");await ended;}gate.closeAllConnections();await new Promise(r=>gate.close(r));fs.rmSync(root,{recursive:true,force:true});}
});

test("new reserved UUID without an intent recovers once; historical absence never proves undispatched",{timeout:20000},async t=>{
 const {RepoPolicy}=require("../repo-policy.js"),{RunAuthority}=require("../run-authority.js"),{DurableWriterLock}=require("../../orchestrator/durable-writer-lock.js"),{DurableFileIO}=require("../../orchestrator/durable-file-io.js");
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"pre-run-planner-reservations-")),repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");
 fs.mkdirSync(repo);fs.writeFileSync(path.join(repo,"a.js"),"module.exports=42;\n");fs.mkdirSync(runtimeRoot,{mode:0o700});
 const policy=new RepoPolicy({workspaceRoot:root,allowlist:"repo"}),lock=DurableWriterLock.acquire({root:path.join(runtimeRoot,"durable")}),io=new DurableFileIO({writerLock:lock}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:io});
 const requests=["Fresh reserved exact original","Historical unversioned exact original"].map(request=>({request_id:randomUUID(),repo,request}));
 const bind=req=>authority.bindPersonalDevelopmentRequest({requestId:req.request_id,repo:req.repo,rawRequest:req.request,claim:true});
 const fresh=bind(requests[0]),legacy=bind(requests[1]);
 // Fixture-only reconstruction of the actual prior request schema; no
 // admission-intent version was recorded by the old writer.
 const prior={...legacy};delete prior.admission_intent_version;io.replaceRecord("durable/personal-development-request/"+legacy.request_id+".json",prior);
 assert.equal(authority.personalDevelopmentAdmissionIntent(fresh),"NOT_STARTED");
 assert.equal(authority.personalDevelopmentAdmissionIntent(prior),"HISTORICAL_UNKNOWN");
 assert.throws(()=>authority.personalDevelopmentAdmissionIntent({...fresh,request_hash:"f".repeat(64)},{claim:true}),{code:"PERSONAL_DEVELOPMENT_RECEIPT_INVALID"});
 lock.close();
 const posts=[],id=PERSONAL_MODEL_IDS.deepseek4b;
 const gate=http.createServer(async(req,res)=>{
  res.setHeader("content-type","application/json");
  if(req.method==="GET")return res.end(JSON.stringify({object:"list",data:[{object:"model",id}]}));
  let raw="";for await(const chunk of req)raw+=chunk;const body=JSON.parse(raw);posts.push(body);
  res.setHeader("X-AI-Core-Local-Token-Budget",JSON.stringify({context_tokens:8192,effective_max_tokens:4096}));
  res.end(JSON.stringify({model:id,choices:[{finish_reason:"length",message:{content:"partial must not publish"}}],usage:{prompt_tokens:2523,completion_tokens:4096,total_tokens:6619}}));
 });
 await new Promise(resolve=>gate.listen(0,"127.0.0.1",resolve));
 const child=spawn(process.execPath,[path.join(__dirname,"fixtures","pre-run-planner-restart.cjs"),root,"http://127.0.0.1:"+gate.address().port,"recover"],{stdio:["ignore","pipe","pipe"]});
 let errors="";child.stderr.on("data",c=>errors+=c);
 try{
  const port=await new Promise((resolve,reject)=>{let raw="";child.stdout.on("data",c=>{raw+=c;if(raw.includes("\n")){try{resolve(JSON.parse(raw.split("\n")[0]).port);}catch(error){reject(error);}}});child.once("exit",(code,signal)=>reject(Error("child stopped "+code+" "+signal+" "+errors)));});
  const get=async(req,op="lookup")=>{const r=await fetch("http://127.0.0.1:"+port+"/v1/develop/"+op,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(req)});return r.json();};
  let got;for(let i=0;i<200;i++){got=await get(requests[0]);if(got.state!=="PLANNING")break;await new Promise(r=>setTimeout(r,10));}
  assert.equal(got.error_code,"COMMAND_GATE_INCOMPLETE_RESPONSE");
  const historical=await get(requests[1]);assert.equal(historical.error_code,"PERSONAL_DEVELOPMENT_PLANNING_DISPATCH_OUTCOME_UNKNOWN");assert.equal(historical.execution_finished,false);assert.equal(historical.followup_required,true);
  assert.deepEqual(await get(requests[0],"start"),got);assert.deepEqual(await get(requests[1],"start"),historical);
  assert.equal(posts.length,1);assert.match(JSON.stringify(posts[0]),/Fresh reserved exact original/);assert.doesNotMatch(JSON.stringify(posts[0]),/Historical unversioned exact original/);
 }finally{if(child.exitCode===null&&child.signalCode===null){const ended=once(child,"exit");child.kill("SIGTERM");await ended;}gate.closeAllConnections();await new Promise(r=>gate.close(r));fs.rmSync(root,{recursive:true,force:true});}
});
