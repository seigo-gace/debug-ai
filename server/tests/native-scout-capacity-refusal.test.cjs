"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {RepoPolicy}=require("../repo-policy.js"),{createReadOnlyToolRuntime}=require("../control/read-only-tool-runtime.js"),{runRoleWithReadOnlyTools,TOOL_OBSERVATION_MARKER}=require("../control/tool-loop.js");
if(process.env.C_NATIVE_422_FIXTURE==='1')test('native MiMo late capacity refusal retains exact proof without replay',async t=>{
 const crypto=require('node:crypto'),{DurableWriterLock}=require('../../orchestrator/durable-writer-lock.js'),{DurableFileIO}=require('../../orchestrator/durable-file-io.js'),{RunAuthority}=require('../run-authority.js'),{RuntimeEvidenceStore}=require('../runtime-evidence.js'),{createWorkflow}=require('../workflow.js'),{createPersonalDevelopmentApi}=require('../personal-development-api.js'),{createPydanticCandidatePort}=require('../control/pydantic-candidate-port.js'),{PERSONAL_MODEL_IDS}=require('../roles.js');
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'native-named-quotes-')),repo=path.join(root,'repo'),rt=path.join(root,'runtime');fs.mkdirSync(repo);fs.mkdirSync(rt,{mode:0o700});const initial=process.env.C_NATIVE_422_INITIAL==='1',recover=process.env.C_NATIVE_422_RETRY==='1',second=process.env.C_NATIVE_422_SECOND==='1',bad=process.env.C_NATIVE_422_BAD||'',projected=process.env.C_NATIVE_422_PROJECTED==='1';const files={'a.js':'module.exports = 42;\n'+(recover?'// '+('abcdef012345'.repeat(120))+'\n':''),'b.js':'module.exports = 7;\n'};for(const [p,b] of Object.entries(files))fs.writeFileSync(path.join(repo,p),b);
 const lock=DurableWriterLock.acquire({root:path.join(rt,'durable')});t.after(()=>{lock.close();fs.rmSync(root,{recursive:true,force:true});});const policy=new RepoPolicy({workspaceRoot:root,allowlist:"repo"}),authority=new RunAuthority({runtimeRoot:rt,repoPolicy:policy,durableIo:new DurableFileIO({writerLock:lock})}),runtimeEvidence=new RuntimeEvidenceStore(rt);
 const config={repoPolicy:policy,runtimeEvidence,gate:{origin:new URL(process.env.FACTORY_GATE_URL).origin,model_id:PERSONAL_MODEL_IDS.mimo9b,max_output_tokens:4096},apiKey:process.env.FACTORY_GATE_KEY,python:process.env.FIXTURE_PYTHON,workerEnv:{PYTHONPATH:''},requestLimit:Number(process.env.C_NATIVE_422_LIMIT||8),inferenceSupport:{schema:'gace.ai-core.inference-support/v1',purpose:'patch_engineer',budget_mode:'auto',answer_reserve_tokens:768}};
 const streaming=process.env.C_NATIVE_422_STREAM==='1';
 const actual=createPydanticCandidatePort({...config,scoutStreaming:streaming}),otherRoute=createPydanticCandidatePort({...config,scoutStreaming:!streaming});
 assert.notEqual(actual.route_binding,otherRoute.route_binding);
 assert.throws(()=>actual.reconcileScout({binding:{owner_route_binding:otherRoute.route_binding},loadEnvelope:()=>assert.fail('foreign route cannot load receipt')}),/PYDANTIC_SCOUT_BINDING_MISMATCH/);
 let dispatches=0,receipt,reads=[];const port={...actual,dispatchScout:async options=>{dispatches++;if(process.env.C_NATIVE_CORRELATION==="1"){
  const binding=options.binding.binding_digest;assert.match(binding,/^[a-f0-9]{64}$/);
  const expected=Array.from({length:4},(_,i)=>crypto.createHash("sha256").update("debugai.native-scout-correlation/v1\n"+binding+"\n"+(i+1),"utf8").digest("hex"));
  console.log("SCOUT_CORRELATION_EXPECTED",JSON.stringify(expected));
 }const run=options.executeScoutTool;receipt=await actual.dispatchScout({...options,executeScoutTool:async(...args)=>{const r=await run(...args);if(r.request?.tool==='source.read')reads.push({path:r.request.arguments.path,effect:r.effect_id,digest:r.result.integrity?.result_sha256});return r;}});return receipt;}};
 const aiCore={active_role_profile:'PERSONAL_DEVELOPMENT',planning_model:'deepseek4b',local_role_route_binding:'a'.repeat(64),commandModelStatus:()=>({configured_models:['deepseek4b','qwen38','mimo9b','dasd4b']}),callCommandModel:async()=>assert.fail('no planner'),callRoleModel:async()=>assert.fail('no model substitution')};
 const workflow=createWorkflow({aiCore,authority,repoPolicy:policy,runtimeEvidence,nativeMiMoCandidatePort:port,sandboxVerification:{collect:async()=>assert.fail('read only')}}),api=createPersonalDevelopmentApi({aiCore,authority,repoPolicy:policy,workflow,develop:async()=>assert.fail('direct Scout')});
 const req={request_id:crypto.randomUUID(),repo,role:'code_scout',request:'Restrict this request to a.js and b.js. Return exact source quotes for each named implementation file.'};await api.start(req);let out;for(let i=0;i<400;i++){out=await api.lookup(req);if(out.execution_finished||['BLOCKED','FAILED','RETRY_WAIT'].includes(out.run_status?.durable?.job_status))break;await new Promise(r=>setTimeout(r,10));}
 console.log('NATIVE_CAPACITY_REFUSAL',JSON.stringify({state:out.state,status:out.run_status?.durable?.job_status,error:out.run_status?.durable?.last_execution_error,dispatches,reads}));
 assert.equal(dispatches,1);assert.equal(reads.length,initial?0:2);assert.deepEqual(reads.map(r=>r.path).sort(),initial?[]:Object.keys(files).sort());assert.equal(new Set(reads.map(r=>r.effect)).size,initial?0:2);
 if(!initial&&recover&&!second&&!bad&&!projected&&!process.env.C_NATIVE_422_LIMIT){
   assert.equal(out.run_status.durable.job_status,"DONE",JSON.stringify(out.run_status.durable.last_execution_failure));assert.equal(out.state,"READ_ONLY_RESULT_UNVERIFIED");assert.equal(out.complete,false);
   assert.ok(receipt);assert.equal(receipt.model_calls,4);assert.equal(receipt.support_observations.length,3);assert.equal(receipt.capacity_refusals.length,1);assert.equal(receipt.capacity_retry_wires.length,1);
   assert.equal(receipt.capacity_retry_wires[0].model_request,4);assert.equal(receipt.capacity_retry_wires[0].prior_wire_sha256,receipt.capacity_refusals[0].wire_sha256);
   assert.ok(receipt.capacity_retry_wires[0].wire_bytes<receipt.capacity_retry_wires[0].prior_wire_bytes);
   assert.equal((await api.start(req)).run_id,out.run_id);await api.recoverPending();await workflow.recoverStartup({awaitCompletion:true});assert.equal(dispatches,1);assert.equal(reads.length,initial?0:2);
   console.log("SCOUT_CAPACITY_RETRY",JSON.stringify({model_calls:receipt.model_calls,support_observations:receipt.support_observations.length,refusal:receipt.capacity_refusals[0],wire:receipt.capacity_retry_wires[0],dispatches,reads:reads.length}));
 }else{
   assert.equal(receipt,undefined);assert.equal(out.run_status?.durable?.job_status,'RETRY_WAIT');assert.equal(out.run_status?.durable?.last_execution_error,'NATIVE_SCOUT_RECEIPT_OUTCOME_UNKNOWN');assert.equal(Boolean(out.run_status.read_only_research),false);
   const proof=out.run_status.durable.last_execution_failure.native_scout_capacity_refusal;
   if(bad){
     assert.equal(proof,undefined);assert.equal(Object.keys(authority.loadDurable(out.run_id).manifest.workflow_input_refs).some(k=>k.startsWith("native_scout_refusal_")),false);
     assert.equal((await api.start(req)).run_id,out.run_id);await api.recoverPending();await workflow.recoverStartup({awaitCompletion:true});assert.equal(dispatches,1);assert.equal(reads.length,initial?0:2);
     return;
   }
   assert.ok(proof,JSON.stringify(out.run_status.durable.last_execution_failure));
   assert.equal(proof.model_request,initial?1:second?4:3);if(second)assert.equal(proof.prior_refusals,1);assert.equal(proof.completed_model_usages,initial?0:2);assert.equal(proof.completed_tool_observations,initial?0:2);assert.equal(proof.stream,streaming);
   assert.deepEqual(proof.token_budget,{context_tokens:8192,input_tokens:5720,requested_max_tokens:4096,effective_max_tokens:2440});assert.equal(proof.context_refusal.generation_dispatch_status,"NOT_EXECUTED");assert.equal(proof.context_refusal.generation_authorized,false);
   const m=authority.loadDurable(out.run_id).manifest,keys=Object.keys(m.workflow_input_refs).filter(k=>k.startsWith("native_scout_refusal_")).sort(),k=keys.at(-1);assert.equal(keys.length,second?2:1);assert.ok(k);assert.deepEqual(authority.readDurableRecord(m.workflow_input_refs[k]).payload.native_scout_capacity_refusal,proof);
   assert.equal(out.run_status.durable.last_execution_failure.outcome_unknown,true);
   assert.equal((await api.start(req)).run_id,out.run_id);await api.recoverPending();await workflow.recoverStartup({awaitCompletion:true});const recovered=await api.lookup(req);
   assert.equal(recovered.run_id,out.run_id);assert.ok(['RETRY_WAIT','BLOCKED'].includes(recovered.run_status.durable.job_status));assert.equal(recovered.run_status.durable.last_execution_error,'NATIVE_SCOUT_RECEIPT_NOT_OBSERVED');assert.deepEqual(recovered.run_status.durable.last_execution_failure.native_scout_capacity_refusal,proof);assert.equal(recovered.run_status.durable.last_execution_failure.outcome_unknown,true);assert.equal(Boolean(recovered.run_status.read_only_research),false);assert.equal(dispatches,1);assert.equal(reads.length,initial?0:2);
   console.log('SCOUT_CAPACITY_UNKNOWN_RECOVERY',JSON.stringify({proof,status:recovered.run_status.durable.job_status,error:recovered.run_status.durable.last_execution_error,dispatches,reads:reads.length}));
 }
 for(const [p,b] of Object.entries(files))assert.equal(fs.readFileSync(path.join(repo,p),'utf8'),b);
});

test("native Scout refusal projection preserves only exact finite next-request evidence",()=>{
 const {validateNativeScoutCapacityRefusal}=require("../control/native-scout-capacity.js"),{PERSONAL_MODEL_IDS}=require("../roles.js"),{scrub}=require("../runtime-evidence.js");
 const proof={schema:"debugai.native-scout-capacity-refusal/v1",authority:"NEXT_REQUEST_PRE_GENERATION_ONLY",model_request:3,completed_model_usages:2,completed_tool_observations:2,stream:true,wire_sha256:"a".repeat(64),token_budget:{context_tokens:8192,input_tokens:5720,requested_max_tokens:4096,effective_max_tokens:2440},context_refusal:{schema:"gace.ai-core.context-refusal/v1",gate_model:"mimo9b",model:PERSONAL_MODEL_IDS.mimo9b,purpose:"code_scout",budget_mode:"auto",prepared_request_sha256:"b".repeat(64),input_count_method:"NATIVE_CHAT_INPUT_TOKENS",requested_max_tokens:4096,effective_max_tokens:2440,requested_answer_reserve_tokens:768,answer_reserve_tokens:819,reasoning_budget_tokens:128,reasoning_budget_status:"UNCONFIRMED",generation_dispatch_status:"NOT_EXECUTED",generation_authorized:false,semantic_verified:false}};
 assert.deepEqual(validateNativeScoutCapacityRefusal(proof),proof);assert.deepEqual(scrub({native_scout_capacity_refusal:proof}).native_scout_capacity_refusal,proof);
 for(const bad of [{...proof,raw_provider:"forbidden"},{...proof,model_request:2},{...proof,wire_sha256:"invalid"},{...proof,wire_sha256:["a".repeat(64)]},{...proof,token_budget:{...proof.token_budget,effective_max_tokens:4096}},{...proof,context_refusal:{...proof.context_refusal,purpose:"patch_engineer"}},{...proof,context_refusal:{...proof.context_refusal,generation_authorized:true}},{...proof,context_refusal:{...proof.context_refusal,model:"foreign"}}]){
  assert.equal(validateNativeScoutCapacityRefusal(bad),null);assert.equal(scrub({native_scout_capacity_refusal:bad}).native_scout_capacity_refusal,"[REDACTED]");
 }
});
