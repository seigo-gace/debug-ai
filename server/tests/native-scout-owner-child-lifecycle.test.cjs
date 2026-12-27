"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),http=require("node:http"),cp=require("node:child_process");
const {createPydanticCandidatePort,scoutSkillCatalog}=require("../control/pydantic-candidate-port.js"),{PERSONAL_MODEL_IDS}=require("../roles.js"),{contentHash}=require("../../orchestrator/durable-contracts.js");
const {validateNativeScoutOwnerLifecycle,validateNativeScoutWorkerFailure}=require("../control/native-scout-owner-failure.js");
function fixture(t,{python,origin="http://127.0.0.1:1",padding=0,timeoutMs=10000,stream=true}){
 const repo=fs.mkdtempSync(path.join(os.tmpdir(),"r2-owner-child-"));t.after(()=>fs.rmSync(repo,{recursive:true,force:true}));
 const port=createPydanticCandidatePort({repoPolicy:{assertRepo:r=>r},runtimeEvidence:{write(){}},gate:{origin,model_id:PERSONAL_MODEL_IDS.mimo9b,max_output_tokens:4096},apiKey:"fixture-only",python,workerEnv:{PYTHONPATH:""},requestLimit:1,timeoutMs,scoutStreaming:stream,inferenceSupport:{schema:"gace.ai-core.inference-support/v1",purpose:"patch_engineer",budget_mode:"auto",answer_reserve_tokens:768}});
 const system="Read only scripted fixture",user=JSON.stringify({task:"Inspect source"+"x".repeat(padding)}),selectedSkillIds=["failure-scope-reduction"],tools=["source.read"];
 const raw={run_id:"run_child_fixture",role_binding:"a".repeat(64),repository_revision:"b".repeat(64),owner_route_binding:port.route_binding,model:PERSONAL_MODEL_IDS.mimo9b,input_digest:contentHash({system,user,selectedSkillIds,tools,skillCatalog:scoutSkillCatalog(user)})},binding={...raw,binding_digest:contentHash(raw)};
 const events=[];const invoke=()=>port.dispatchScout({binding,system,user,selectedSkillIds,tools,executeScoutTool:()=>assert.fail("no tool"),accountDispatch:async(_,event)=>{events.push(event.kind);return{authorized:true};},loadEnvelope:()=>null,settleEnvelope:()=>assert.fail("no release or result observation")});
 const unknown=async()=>{let error;await assert.rejects(invoke(),e=>{error=e;return e.code==="PYDANTIC_OWNER_OUTCOME_UNKNOWN";});const life=validateNativeScoutOwnerLifecycle(error.native_scout_owner_lifecycle);assert.ok(life);assert.equal(life.binding_digest,binding.binding_digest);assert.equal(port.reconcileScout({binding,loadEnvelope:()=>null}),null);return{life,worker:validateNativeScoutWorkerFailure(error.native_scout_worker_failure),events};};
 return{unknown};
}
const missingPython=process.env.R2_LIFECYCLE_NO_SDK_PYTHON;
const eligible=missingPython&&cp.spawnSync(missingPython,["-B","-c","import importlib.util;assert importlib.util.find_spec('pydantic_ai') is None"],{timeout:5000}).status===0;
test("actual fixed Python worker early import failure cannot crash owner through a large stdin pipe",{skip:!eligible},async t=>{
 for(const padding of [0,512*1024])await t.test("config bytes "+padding,async t=>{
  const f=fixture(t,{python:missingPython,padding}),{life,worker,events}=await f.unknown();
  assert.equal(life.exit_kind,padding?"STDIN_WRITE_FAILED":"EXIT_NONZERO");assert.equal(life.exit_code,1);assert.equal(life.signal,null);assert.deepEqual(events,[]);assert.equal(worker,null);
  for(const field of ["model_requests","completed_model_usages","tool_requests","support_receipts","skill_observations"])assert.equal(life[field],0);
  console.log("OWNER_EARLY_CHILD",JSON.stringify({padding,...life}));
 });
});
test("nonexecutable interpreter file is an observed spawn failure, not a provider attempt",async t=>{
 const folder=fs.mkdtempSync(path.join(os.tmpdir(),"owner-spawn-failure-"));t.after(()=>fs.rmSync(folder,{recursive:true,force:true}));
 const python=path.join(folder,"not-executable");fs.writeFileSync(python,"fixture only",{mode:0o600});
 const {life,worker,events}=await fixture(t,{python}).unknown();assert.equal(life.exit_kind,"SPAWN_FAILED");assert.equal(life.exit_code,null);assert.equal(life.signal,null);assert.deepEqual(events,[]);assert.equal(worker,null);
});
const sdkPython=process.env.R2_LIFECYCLE_SDK_PYTHON;
test("actual pinned SDK request observed locally and owner timeout kills only child, never replays",{skip:!sdkPython,timeout:20000},async t=>{
 let posts=0;const server=http.createServer(async(req,res)=>{for await(const c of req){};posts++;/* Deliberately keep socket waiting; local fixture only. */});
 server.listen(0,"127.0.0.1");await require("node:events").once(server,"listening");t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));});
 const f=fixture(t,{python:sdkPython,origin:"http://127.0.0.1:"+server.address().port,timeoutMs:10000}),{life,worker,events}=await f.unknown();
 assert.equal(posts,1);assert.deepEqual(events,["MODEL_REQUEST"]);assert.equal(life.model_requests,1);assert.equal(life.completed_model_usages,0);assert.equal(life.support_receipts,0);assert.equal(life.exit_kind,"OWNER_TIMEOUT");assert.equal(life.exit_code,null);assert.equal(life.signal,"SIGKILL");assert.equal(worker,null);
 console.log("OWNER_TIMEOUT_CHILD",JSON.stringify({posts,...life}));
});


const workerArm=process.env.R2_LIFECYCLE_WORKER_ARM;
test("actual native SDK worker failure goes through the bound Node owner without granting replay",{skip:!workerArm||!sdkPython,timeout:20000},async t=>{
 const {life,worker,events}=await fixture(t,{python:sdkPython,origin:process.env.R2_LIFECYCLE_GATE_ORIGIN,stream:workerArm==="drop"}).unknown();
 assert.deepEqual(events,["MODEL_REQUEST"]);assert.equal(life.exit_kind,"EXIT_NONZERO");assert.equal(life.exit_code,1);assert.equal(life.model_requests,1);assert.equal(life.completed_model_usages,0);assert.equal(life.tool_requests,0);assert.equal(life.skill_observations,1);assert.equal(life.support_receipts,workerArm==="drop"?1:0);
 assert.ok(worker);assert.equal(worker.binding_digest,life.binding_digest);assert.equal(worker.model_request,1);assert.equal(worker.phase,workerArm==="connect"?"REQUEST_HOOK_OBSERVED":"RESPONSE_HEADERS_OBSERVED");assert.equal(worker.http_status,workerArm==="connect"?null:workerArm==="drop"?200:502);assert.match(worker.wire_sha256,/^[a-f0-9]{64}$/);
 console.log("OWNER_WORKER_FAILURE",JSON.stringify({arm:workerArm,life,worker}));
});
