"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),http=require("node:http"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),{randomUUID}=require("node:crypto");
const {createChatHandler}=require("../chat/index.js"),{createCommandModule}=require("../command-module/index.js"),{executeCommandModel}=require("../adapters/command-model-gate.js"),{PERSONAL_MODEL_IDS}=require("../roles.js"),{RepoPolicy}=require("../repo-policy.js"),{fetch,Agent}=require("undici");
const task="Create a function export; preserve existing caller; return candidate only";
const raw=JSON.stringify({task,paths:["src/new.cjs"]});
const selection={disposition:"PLAN",requirements:[{join_previous:false,verification:"Check exported function"},{join_previous:false,verification:"Run caller"},{join_previous:false,verification:"No application"}],tasks:[{key:"caller",capability:"source",task:"Read actual caller",depends_on:[],paths:["reproduce.cjs"],requirements:["r0","r1"]},{key:"export",capability:"candidate",task:"Create scoped export",depends_on:["caller"],paths:["src/new.cjs"],requirements:["r0","r1","r2"]}],delivery:{mode:"CANDIDATE_ONLY",requirement_id:"r2"},unknowns:[]};
async function fixture(t,{forceLimit=false,invalidPath=false}={}){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"chat-compact-planner-")),repo=path.join(root,"repo"),rt=path.join(root,"runtime");fs.mkdirSync(repo);fs.mkdirSync(rt,{mode:0o700});
 const repoPolicy=new RepoPolicy({workspaceRoot:root,allowlist:"repo"}),agent=new Agent(),posts=[],errors=[],starts=[];
 const id=PERSONAL_MODEL_IDS.deepseek4b;
 const gate=http.createServer(async(req,res)=>{try{
  assert.equal(req.headers.authorization,"Bearer fixture-local-only");res.setHeader("content-type","application/json");
  if(req.method==="GET"){assert.equal(req.url,"/v1/models");return res.end(JSON.stringify({object:"list",data:[{object:"model",id}]}));}
  assert.equal(req.url,"/v1/chat/completions");let rawBody="";for await(const c of req)rawBody+=c;const body=JSON.parse(rawBody),user=JSON.parse(body.messages.at(-1).content);
  const schema=body.response_format.schema,compact=Array.isArray(schema.anyOf)&&schema.anyOf[0].properties.tasks!==undefined;
  posts.push({body,user,compact});
  // Scripted physical outcome deliberately distinguishes selected contract,
  // not an assertion about actual model performance or token consumption.
  const length=forceLimit||!compact;
  const result=structuredClone(selection);if(invalidPath)result.tasks[1].paths=["other.cjs"];
  res.setHeader("X-AI-Core-Local-Token-Budget",JSON.stringify({context_tokens:16384,effective_max_tokens:body.max_tokens}));
  res.end(JSON.stringify({model:id,choices:[{finish_reason:length?"length":"stop",message:{content:length?'{':JSON.stringify(result)}}],usage:{prompt_tokens:100,completion_tokens:length?body.max_tokens:120,total_tokens:100+(length?body.max_tokens:120)}}));
 }catch(e){errors.push(e);res.writeHead(500).end(JSON.stringify({error:"fixture failed"}));}});
 await new Promise(r=>gate.listen(0,"127.0.0.1",r));
 const spec={origin:"http://127.0.0.1:"+gate.address().port,model_id:id,runtime_context_tokens:16384,max_output_tokens:2048};
 const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",planning_model:"deepseek4b",local_thinking_max_tokens:2048,commandModelStatus:()=>({configured_models:["deepseek4b"]}),callCommandModel:async(model,options)=>executeCommandModel({model,spec,options,fetchImpl:fetch,apiKey:"fixture-local-only",transport:agent,timeoutMs:10000,externalQualification:false}),callChatModel:()=>assert.fail("No fallback model")};
 const command=createCommandModule({aiCore});
 const workflow={evaluateCommandModule:opts=>command.evaluate(opts),collectPlanningEvidence:()=>[{evidence_id:"repo_planning_scope",observation:"Partial locator only; source acquisition admitted"}],startAnalysis:async(input,internal)=>{starts.push({input,internal});return {schema:"debugai.run-accepted/v1",run_id:"fixture-run",state:"RUNNING"};},status:async()=>({state:"RESOLVING"})};
 const token="fixture-chat-secret-only-local-0001",handler=createChatHandler({aiCore,workflow,repoPolicy,runtimeRoot:rt,token,serverCommand:{execute:async()=>({status:"PASS"})}}),chat=http.createServer(async(req,res)=>{if(!await handler(req,res,new URL(req.url,"http://localhost")))res.writeHead(404).end();});
 await new Promise(r=>chat.listen(0,"127.0.0.1",r));
 t.after(async()=>{for(const s of [chat,gate]){s.closeAllConnections();await new Promise(r=>s.close(r));}await agent.close();fs.rmSync(root,{recursive:true,force:true});});
 const post=async payload=>{const response=await fetch("http://127.0.0.1:"+chat.address().port+"/chat/api",{method:"POST",headers:{authorization:"Bearer "+token,"content-type":"application/json"},body:JSON.stringify(payload)});assert.equal(response.status,200);return response.json();};
 const payload={text:raw,turn_id:randomUUID(),mode:"develop",development_target:"repo"};return {post,payload,posts,starts,errors};
}
test("authenticated Personal development chat reaches the existing compact scoped Planner rather than the full graph output",async t=>{
 const f=await fixture(t),out=await f.post(f.payload);assert.deepEqual(f.errors,[]);assert.equal(f.posts.length,1,JSON.stringify(out.turns[0].develop_meta));assert.equal(f.posts[0].compact,true);assert.equal(f.posts[0].body.max_tokens,2048);
 const turn=out.turns[0];assert.equal(turn.develop_meta.run_id,"fixture-run");assert.equal(turn.develop_meta.execution_stage,"DEVELOPMENT_GRAPH");assert.equal(f.starts.length,1);
 assert.equal(f.posts[0].user.task.instruction,raw);assert.deepEqual(f.posts[0].user.original_requirement_inventory.map(x=>x.text),["Create a function export;","preserve existing caller;","return candidate only"]);
 const {input,internal}=f.starts[0];assert.equal(input.rawRequest,raw);assert.equal(internal.commandPlan.graph_execution,"DEVELOPMENT_V1");const candidate=internal.commandPlan.candidate;assert.deepEqual(candidate.model_selection.acceptance_catalog.map(x=>x.requirement),["Create a function export;","preserve existing caller;","return candidate only"]);assert.deepEqual(candidate.model_selection.work_graph.map(x=>x.kind),["research","candidate","verification","review"]);assert.equal(candidate.model_selection.delivery_intent.mode,"CANDIDATE_ONLY");
 assert.equal((await f.post(f.payload)).id,out.id);assert.equal(f.posts.length,1);assert.equal(f.starts.length,1);
});
test("explicit unsupported scope, AUTO and real compact OUTPUT_LIMIT do not acquire authority or replay",async t=>{
 const f=await fixture(t,{forceLimit:true});
 for(const [payload,expectedCompact] of [[f.payload,true],[{...f.payload,turn_id:randomUUID(),command_mode:"AUTO"},false],[{...f.payload,turn_id:randomUUID(),text:"Inspect a.js"},false]]){
  const before=f.posts.length,out=await f.post(payload);assert.equal(f.posts.length,before+1);assert.equal(f.posts.at(-1).compact,expectedCompact);assert.equal(out.turns[0].develop_meta.validation_diagnostics[0].completion_kind,"OUTPUT_LIMIT");assert.equal(out.turns[0].develop_meta.run_id,undefined);assert.equal(f.starts.length,0);
 }
 assert.deepEqual(f.errors,[]);
});
test("compact Planner's exact selected paths remain enforced at the actual chat entrance",async t=>{
 const f=await fixture(t,{invalidPath:true}),out=await f.post(f.payload);assert.deepEqual(f.errors,[]);assert.equal(f.posts.length,2);assert.ok(f.posts.every(x=>x.compact));assert.equal(f.starts.length,0);assert.equal(out.turns[0].develop_meta.state,"BLOCKED");assert.equal(out.turns[0].develop_meta.run_id,undefined);
});
