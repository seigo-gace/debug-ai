"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
const {DurableWriterLock}=require("../../orchestrator/durable-writer-lock.js"),{DurableFileIO}=require("../../orchestrator/durable-file-io.js"),{RepoPolicy}=require("../repo-policy.js"),{RunAuthority}=require("../run-authority.js"),{RuntimeEvidenceStore}=require("../runtime-evidence.js"),{createWorkflow}=require("../workflow.js"),{createPersonalDevelopmentApi}=require("../personal-development-api.js"),{contentHash}=require("../../orchestrator/durable-contracts.js"),{PERSONAL_MODEL_IDS}=require("../roles.js");
const {PYDANTIC_ASSET}=require("../control/native-mimo-candidate.js");

test("native Scout admission refusal is durable in the same Run and never replayed",async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"native-admission-durable-")),repo=path.join(root,"repo"),runtime=path.join(root,"runtime");fs.mkdirSync(repo);fs.mkdirSync(runtime,{mode:0o700});fs.writeFileSync(path.join(repo,"a.js"),"module.exports=42;\n");
 const lock=DurableWriterLock.acquire({root:path.join(runtime,"durable")});t.after(()=>{lock.close();fs.rmSync(root,{recursive:true,force:true});});
 const policy=new RepoPolicy({workspaceRoot:root,allowlist:"repo"}),durableIo=new DurableFileIO({writerLock:lock}),authority=new RunAuthority({runtimeRoot:runtime,repoPolicy:policy,durableIo}),runtimeEvidence=new RuntimeEvidenceStore(runtime);
 const base={public_asset:PYDANTIC_ASSET,route_binding:"a".repeat(64),dispatch:async()=>assert.fail("candidate lane not admitted"),reconcile:()=>assert.fail("candidate lane not admitted")};let dispatches=0,receipt;
 const port={...base,dispatchScout:async({binding,user,selectedSkillIds,accountDispatch,executeScoutTool,settleAdmissionRefusal,settleEnvelope})=>{
  dispatches++;
  await accountDispatch("sdk-1",{kind:"MODEL_REQUEST"});
  const refusal={schema:"debugai.native-scout-admission-refusal/v1",authority:"NEXT_REQUEST_PRE_GENERATION_ONLY",status:429,code:"GLOBAL_CONCURRENCY_LIMIT",model_request:1,completed_model_usages:0,completed_tool_observations:0,stream:false,wire_sha256:"a".repeat(64),wire_bytes:2048};
  assert.equal(await settleAdmissionRefusal(refusal),true);
  await accountDispatch("sdk-2",{kind:"MODEL_REQUEST"});await accountDispatch("sdk-3",{kind:"MODEL_USAGE",total_tokens:20});await accountDispatch("sdk-4",{kind:"TOOL_REQUEST"});
  const observed=await executeScoutTool("source.read",{path:"a.js",max_chars:1200,offset_chars:0});
  await accountDispatch("sdk-5",{kind:"MODEL_REQUEST"});await accountDispatch("sdk-6",{kind:"MODEL_USAGE",total_tokens:24});
  const retry={model_request:2,prior_wire_sha256:refusal.wire_sha256,wire_sha256:refusal.wire_sha256,prior_wire_bytes:refusal.wire_bytes,wire_bytes:refusal.wire_bytes};
  const result={relevant_files:["a.js"],call_path:["a.js:module.exports"],excluded_files:[],unknowns:[],contract_mismatch:null,claims:[{type:"FACT",statement:"a.js exact source: module.exports=42;",evidence_refs:[observed.result.evidence_id]}]};
  receipt={schema:"debugai.pydantic-scout-receipt/v1",binding_digest:binding.binding_digest,model:binding.model,authority:"MODEL_ASSESSMENT_ONLY",result,model_calls:3,tool_calls:1,admission_refusals:[refusal],admission_retry_wires:[retry],observations:[{round:1,results:[{request:observed.request,effect_id:observed.effect_id,result_digest:contentHash(observed.result),request_fingerprint:observed.request_fingerprint}]}],skill_observation:{schema:"debugai.pydantic-skill-observation/v1",authority:"PROCEDURE_ACTIVATION_ONLY",catalog:require("../control/pydantic-candidate-port.js").scoutSkillCatalog(user).map(s=>s.id),recommended:selectedSkillIds,active_on_model_request:[[],[],[]]},support_observations:[]};
  await settleEnvelope(receipt);return receipt;
 },reconcileScout:async({loadEnvelope})=>loadEnvelope()};
 const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",planning_model:"deepseek4b",local_role_route_binding:"b".repeat(64),commandModelStatus:()=>({configured_models:["deepseek4b","qwen38","mimo9b","dasd4b"]}),callCommandModel:async()=>assert.fail("planner not admitted"),callRoleModel:async()=>assert.fail("other model not admitted")};
 const workflow=createWorkflow({aiCore,authority,repoPolicy:policy,runtimeEvidence,nativeMiMoCandidatePort:port,sandboxVerification:{collect:async()=>assert.fail("read-only Scout only")}}),api=createPersonalDevelopmentApi({aiCore,authority,repoPolicy:policy,workflow,develop:async()=>assert.fail("direct Scout not admitted")});
 const request={request_id:crypto.randomUUID(),repo,role:"code_scout",request:"Restrict to a.js and return the exact observed source."};await api.start(request);let out;
 for(let i=0;i<500;i++){out=await api.lookup(request);if(out.execution_finished||["DONE","BLOCKED","FAILED","RETRY_WAIT"].includes(out.run_status?.durable?.job_status))break;await new Promise(resolve=>setTimeout(resolve,10));}
 assert.equal(out.run_status.durable.job_status,"DONE",JSON.stringify(out.run_status.durable.last_execution_failure));assert.equal(dispatches,1);assert.equal(out.state,"READ_ONLY_RESULT_UNVERIFIED");
 const manifest=authority.loadDurable(out.run_id).manifest,keys=Object.keys(manifest.workflow_input_refs).filter(key=>key.startsWith("native_scout_admission_"));assert.equal(keys.length,1);assert.deepEqual(authority.readDurableRecord(manifest.workflow_input_refs[keys[0]]).payload.native_scout_admission_refusal,receipt.admission_refusals[0]);
 assert.equal((await api.start(request)).run_id,out.run_id);await api.recoverPending();await workflow.recoverStartup({awaitCompletion:true});assert.equal(dispatches,1);assert.deepEqual(fs.readFileSync(path.join(repo,"a.js"),"utf8"),"module.exports=42;\n");
});
