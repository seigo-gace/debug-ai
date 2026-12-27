"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),http=require("node:http"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),{once}=require("node:events"),{randomUUID}=require("node:crypto");
const {createAiCoreAdapter}=require("../adapters/ai-core.js"),{PERSONAL_MODEL_IDS,PERSONAL_MODEL_PORTS}=require("../roles.js");
const cases=[
 '{"error":{"code":"UPSTREAM_UNAVAILABLE","message":"PRIVATE_DIAGNOSTIC"},"error":{"code":"ADMISSION_DEADLINE_EXPIRED"}}',
 '{"error":{"code":"UPSTREAM_UNAVAILABLE","code":"ADMISSION_DEADLINE_EXPIRED"}}',
 '{"error":{"code":"UPSTREAM_UNAVAILABLE","c\\u006fde":"ADMISSION_DEADLINE_EXPIRED"}}',
 '{"error":{"code":"ADMISSION_DEADLINE_EXPIRED","message":"PRIVATE_DIAGNOSTIC"}}'
];
const exact=' \n { "error" : { "code" : "ADMISSION_DEADLINE_EXPIRED" } } \n';
async function fixture(t,errorWire,k="mimo9b",chat=false,firstStatus=429){
 const id=PERSONAL_MODEL_IDS[k],posts=[],errors=[];
 const server=http.createServer(async(req,res)=>{try{
  if(req.method==="GET"){assert.equal(req.url,"/v1/models");res.writeHead(200,{"content-type":"application/json"});res.end(JSON.stringify({object:"list",data:[{object:"model",id}]}));return;}
  assert.equal(req.url,"/v1/chat/completions");let body="";for await(const c of req)body+=c;posts.push(body);assert.equal(JSON.parse(body).model,id);if(!chat)assert.ok(Number(req.headers["x-ai-core-wait-ms"])>0);
  res.writeHead(posts.length===1?firstStatus:403,{"content-type":"application/json"});res.end(posts.length===1?errorWire:JSON.stringify({error:{code:"UNAUTHORIZED"}}));
 }catch(e){errors.push(String(e));res.destroy();}});
 server.listen(0,"127.0.0.1");await once(server,"listening");t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));assert.deepEqual(errors,[]);});
 const gates=Object.fromEntries(Object.entries(PERSONAL_MODEL_IDS).map(([name,model_id])=>[name,{model_id,origin:"http://127.0.0.1:"+PERSONAL_MODEL_PORTS[name],runtime_context_tokens:8192,max_output_tokens:name==="dasd4b"?4096:2048}]));
 const ai=createAiCoreAdapter({baseUrl:gates.deepseek4b.origin,apiKey:"fixture-only",dispatchMode:"model_gates",commandModelGates:gates,personalDevelopment:true,runtimeContextTokens:8192,dasdNativeAdvisory:k!=="dasd4b",dispatcher:{},fetchImpl:(u,o)=>{const url=new URL(u);assert.equal(url.origin,gates[k].origin);return fetch("http://127.0.0.1:"+server.address().port+url.pathname,{...o,dispatcher:undefined});}});
 const budget=[];
 const invoke=()=>ai.callRoleModel("code_scout",k,{system:"Inspect source",user:"Inspect a.js",maxTokens:512,deadlineAt:Date.now()+5000,dispatchBudget:e=>budget.push(e)});
 return {ai,invoke,posts,budget};
}
test("only exact duplicate-free native Gate admission refusal can rejoin same request",async t=>{
 for(const [index,raw] of cases.entries())await t.test("ambiguous-"+index,async t=>{
  const f=await fixture(t,raw);
  let error;try{await f.invoke();assert.fail("expected HTTP error");}catch(e){error=e;}
  console.log("NATIVE_ADMISSION_WIRE",JSON.stringify({index,posts:f.posts.length,code:error.code,unknown:error.outcome_unknown===true,reported:error.meta?.upstream_reported_code}));
  assert.equal(f.posts.length,1);assert.equal(error.code,"COMMAND_GATE_INFERENCE_HTTP");assert.equal(error.outcome_unknown,true);assert.equal(error.meta.status,429);assert.equal(error.meta.dispatch_started,true);assert.equal(error.meta.retryable,false);assert.equal(error.meta.upstream_generation_recovery,undefined);assert.doesNotMatch(JSON.stringify(error),/PRIVATE_DIAGNOSTIC/);assert.deepEqual(f.budget,[{kind:"MODEL_REQUEST"}]);
 });
 await t.test("exact canonical refusal",async t=>{const f=await fixture(t,exact);await assert.rejects(f.invoke(),e=>e.code==="COMMAND_GATE_INFERENCE_HTTP"&&e.meta.status===403);assert.equal(f.posts.length,2);assert.equal(f.posts[0],f.posts[1]);assert.deepEqual(f.budget,[{kind:"MODEL_REQUEST"},{kind:"MODEL_REQUEST"}]);});
});
test("same ambiguous admission never claims known outcome in direct chat or bounded DASD command",async t=>{
 await t.test("chat",async t=>{
  const f=await fixture(t,cases[0],"mimo9b",true);
  await assert.rejects(f.ai.callChatModel({model:"mimo9b",messages:[{role:"user",content:"Inspect"}],maxTokens:512,deadlineAt:Date.now()+5000}),e=>e.code==="CHAT_GATE_HTTP"&&e.outcome_unknown===true&&e.meta.dispatch_started===true&&e.meta.retryable===false&&e.meta.status===429&&!e.meta.upstream_generation_recovery);
  assert.equal(f.posts.length,1);
 });
 await t.test("bounded DASD",async t=>{
  const f=await fixture(t,cases[0],"dasd4b");
  const {localTaskPacket,PERSONAL_ADVISORY_ENVELOPE}=require("../command-module/index.js");
  const task=localTaskPacket({case_id:"consult_"+"a".repeat(24)+"_arbitrate",instruction:"Resolve observation conflict",context:"Scoped observations disagree",data_class:"LOCAL_ONLY",evidence:[{evidence_id:"EVI_"+"a".repeat(24),observation:"First observation"},{evidence_id:"EVI_"+"b".repeat(24),observation:"Second observation"}]});
  await assert.rejects(f.ai.callCommandModel("dasd4b",{system:"advisory scope",user:JSON.stringify({task}),maxTokens:4096,deadlineAt:Date.now()+5000,dataClass:"LOCAL_ONLY",outputEnvelope:PERSONAL_ADVISORY_ENVELOPE}),e=>e.code==="COMMAND_GATE_INFERENCE_HTTP"&&e.outcome_unknown===true&&e.meta.dispatch_started===true&&e.meta.retryable===false&&e.meta.status===429&&!e.meta.upstream_generation_recovery);
  assert.equal(f.posts.length,1);
 });
});
const timeoutPhaseWire=JSON.stringify({error:{code:"UPSTREAM_UNAVAILABLE"},generation_outcome:"UNKNOWN",backend_slot_status:"RECOVERY_PENDING",transport_failure_kind:"UPSTREAM_TIMEOUT",transport_failure_phase:"RESPONSE_HEADERS"});
test("actual phase diagnostic is separate from native v1 recovery and never authorizes replay",async t=>{
 for(const [index,wire,expected] of [[0,timeoutPhaseWire,"RESPONSE_HEADERS"],[1,timeoutPhaseWire.replace('"RESPONSE_HEADERS"','"SSE_BODY"'),undefined],[2,timeoutPhaseWire.replace('"RESPONSE_HEADERS"','"PRIVATE_BODY"'),undefined],[3,timeoutPhaseWire.replace('"transport_failure_phase":"RESPONSE_HEADERS"','"transport_failure_phase":"REQUEST_DISPATCH","transport_failure_phase":"RESPONSE_HEADERS"'),undefined],[4,timeoutPhaseWire.replace('"transport_failure_phase":"RESPONSE_HEADERS"','"transport_failure_phase":"PRIVATE_BODY","transport_failure_ph\\u0061se":"RESPONSE_HEADERS"'),undefined],[5,timeoutPhaseWire.replace(',"transport_failure_phase":"RESPONSE_HEADERS"',''),undefined]])await t.test(String(index),async t=>{
  const f=await fixture(t,wire,"mimo9b",false,503);
  await assert.rejects(f.invoke(),e=>{assert.equal(e.code,"COMMAND_GATE_INFERENCE_HTTP");assert.equal(e.outcome_unknown,true);assert.equal(e.meta.retryable,false);assert.equal(e.meta.upstream_transport_failure_phase,expected);assert.deepEqual(e.meta.upstream_generation_recovery,{schema:"debugai.ai-core-generation-recovery/v1",generation_outcome:"UNKNOWN",backend_slot_status:"RECOVERY_PENDING",transport_failure_kind:"UPSTREAM_TIMEOUT",server_reported:true});assert.doesNotMatch(JSON.stringify(e),/PRIVATE_BODY/);return true;});assert.equal(f.posts.length,1);
 });
});
for(const [wire,httpStatus,phase] of [[cases[0],429,undefined],[timeoutPhaseWire,503,"RESPONSE_HEADERS"]])test("actual Scout HTTP unknown receipt leaves same graph DISPATCHED without restart replay: "+httpStatus,async t=>{
 const f=await fixture(t,wire,"mimo9b",false,httpStatus);
 const {RunAuthority}=require("../run-authority.js"),{RepoPolicy}=require("../repo-policy.js"),{createWorkflow}=require("../workflow.js"),{RuntimeEvidenceStore}=require("../runtime-evidence.js"),{DurableWriterLock}=require("../../orchestrator/durable-writer-lock.js"),{DurableFileIO}=require("../../orchestrator/durable-file-io.js"),{contentHash}=require("../../orchestrator/durable-contracts.js");
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"real-http-scout-owner-")),repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");fs.mkdirSync(repo);fs.writeFileSync(path.join(repo,"a.js"),"module.exports=42;\n");fs.mkdirSync(runtimeRoot,{mode:0o700});const lock=DurableWriterLock.acquire({root:path.join(runtimeRoot,"durable")});t.after(()=>{lock.close();fs.rmSync(root,{recursive:true,force:true});});
 const policy=new RepoPolicy({workspaceRoot:root}),owner=()=>new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:new DurableFileIO({writerLock:lock})}),authority=owner(),make=owner=>createWorkflow({aiCore:f.ai,authority:owner,repoPolicy:policy,runtimeEvidence:new RuntimeEvidenceStore(runtimeRoot)}),w=make(authority);
 const graph=[{task_id:"source",kind:"research",role:"code_scout",paths:["a.js"],depends_on:[],deliverable:"Inspect actual a.js source",verification:"Read exact original source",acceptance_ids:["source"]},{task_id:"review",kind:"review",role:"local_reviewer",paths:[],depends_on:["source"],deliverable:"Review source findings",verification:"Independently assess source",acceptance_ids:["source"]}];
 const plan={disposition:"PLAN",expected_decision:"Read source",action_plan:graph.map(t=>t.deliverable),model_selection:{roles:["code_scout","local_reviewer"],policy:"read only",work_graph:graph,acceptance_catalog:[{acceptance_id:"source",requirement:"Read a.js",verification:"Read actual source"}]},tool_selection:"source.read",correction:"none",verification:"source facts",completion_criteria:"read original source",evidence_refs:[],unknowns:[]};
 const input={repo,rawRequest:"Read a.js and independently review source; no changes.",executionProfile:"PERSONAL_DEVELOPMENT"},opts={chatOrigin:{chat_id:randomUUID(),turn_id:randomUUID()},commandMode:"QWEN_ONLY",researchRoles:["code_scout","local_reviewer"],commandPlan:{case_id:"chat_dev_0123456789abcdef",planning_deadline_at:null,candidate:plan,graph_execution:"READ_ONLY_V1"}};
 const accepted=await w.startAnalysis(input,opts);let status;for(let i=0;i<400;i++){status=w.status(accepted.run_id);if(["BLOCKED","DONE","FAILED"].includes(status.durable.job_status)&&!status.durable.active_in_process)break;await new Promise(r=>setTimeout(r,10));}
 const key="graph_task_"+contentHash("source").slice(0,32),manifest=authority.loadDurable(accepted.run_id).manifest,ref=manifest.workflow_input_refs[key],record=ref&&authority.readDurableRecord(ref).payload;
 console.log("NATIVE_ADMISSION_SAME_RUN",JSON.stringify({posts:f.posts.length,job:status.durable.job_status,source:record?.status}));
 assert.equal(f.posts.length,1);assert.equal(status.durable.job_status,"BLOCKED");assert.equal(record.status,"DISPATCHED");assert.equal(record.execution_failure?.upstream_terminal_failure,undefined);
 const rows=new RuntimeEvidenceStore(runtimeRoot).list(accepted.run_id,{types:["ai_invocation"],limit:96});const failed=rows.find(r=>r.payload.phase==="FAILED").payload;assert.equal(failed.upstream_transport_failure_phase,phase);if(phase)assert.equal(failed.upstream_generation_recovery.transport_failure_kind,"UPSTREAM_TIMEOUT");
 const restarted=make(owner());const recovery=await restarted.recoverStartup({awaitCompletion:true});assert(!recovery.claimed.includes(accepted.run_id));assert.equal(f.posts.length,1);assert.equal(restarted.status(accepted.run_id).durable.job_status,"BLOCKED");assert.equal(authority.loadDurable(accepted.run_id).manifest.workflow_input_refs[key],ref);assert.equal(fs.readFileSync(path.join(repo,"a.js"),"utf8"),"module.exports=42;\n");
});
