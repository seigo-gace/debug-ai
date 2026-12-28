"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
const {DurableWriterLock}=require("../../orchestrator/durable-writer-lock.js"),{DurableFileIO}=require("../../orchestrator/durable-file-io.js"),{RepoPolicy}=require("../repo-policy.js"),{RunAuthority}=require("../run-authority.js"),{RuntimeEvidenceStore}=require("../runtime-evidence.js"),{createWorkflow}=require("../workflow.js"),{createPersonalDevelopmentApi}=require("../personal-development-api.js");
test("proved pre-generation refusal survives first failure and same Run reconciliation without dispatch",async t=>{
 const {PERSONAL_MODEL_IDS}=require("../roles.js");
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"scout-refusal-proof-")),repo=path.join(root,"repo"),rt=path.join(root,"runtime");fs.mkdirSync(repo);fs.mkdirSync(rt,{mode:0o700});fs.writeFileSync(path.join(repo,"a.js"),"module.exports=42;\n");
 const lock=DurableWriterLock.acquire({root:path.join(rt,"durable")});t.after(()=>{lock.close();fs.rmSync(root,{recursive:true,force:true});});
 const policy=new RepoPolicy({workspaceRoot:root,allowlist:"repo"}),authority=new RunAuthority({runtimeRoot:rt,repoPolicy:policy,durableIo:new DurableFileIO({writerLock:lock})}),runtimeEvidence=new RuntimeEvidenceStore(rt);
 let dispatches=0,reconciles=0,bindingDigest;
 const proof={schema:"debugai.native-scout-capacity-refusal/v1",authority:"NEXT_REQUEST_PRE_GENERATION_ONLY",model_request:2,completed_model_usages:1,completed_tool_observations:2,stream:true,wire_sha256:"a".repeat(64),wire_bytes:75481,token_budget:{context_tokens:8192,input_tokens:17385,requested_max_tokens:4096,effective_max_tokens:0},context_refusal:{schema:"gace.ai-core.context-refusal/v1",gate_model:"mimo9b",model:PERSONAL_MODEL_IDS.mimo9b,purpose:"code_scout",budget_mode:"auto",prepared_request_sha256:"b".repeat(64),input_count_method:"NATIVE_CHAT_INPUT_TOKENS",requested_max_tokens:4096,effective_max_tokens:0,requested_answer_reserve_tokens:64,answer_reserve_tokens:819,reasoning_budget_tokens:320,reasoning_budget_status:"UNCONFIRMED",generation_dispatch_status:"NOT_EXECUTED",generation_authorized:false,semantic_verified:false}};
 const port={public_asset:require("../control/native-mimo-candidate.js").PYDANTIC_ASSET,route_binding:"a".repeat(64),dispatch:async()=>assert.fail("no coder"),reconcile:()=>assert.fail("no coder"),
 dispatchScout:async({binding,accountDispatch,settleCapacityRefusal})=>{dispatches++;bindingDigest=binding.binding_digest;
 for(const [i,event] of [{kind:"MODEL_REQUEST"},{kind:"MODEL_USAGE",total_tokens:2000},{kind:"TOOL_REQUEST"},{kind:"TOOL_REQUEST"},{kind:"MODEL_REQUEST"}].entries())await accountDispatch("sdk-"+(i+1),event);
 await settleCapacityRefusal(proof);throw Object.assign(Error("owner no receipt"),{code:"PYDANTIC_OWNER_OUTCOME_UNKNOWN"});},
 reconcileScout:async({binding,loadEnvelope})=>{reconciles++;assert.equal(binding.binding_digest,bindingDigest);assert.equal(loadEnvelope(),null);return null;}};
 const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",planning_model:"deepseek4b",local_role_route_binding:"b".repeat(64),commandModelStatus:()=>({configured_models:["deepseek4b","qwen38","mimo9b","dasd4b"]}),callCommandModel:async()=>assert.fail("no planner"),callRoleModel:async()=>assert.fail("no substitution")};
 const workflow=createWorkflow({aiCore,authority,repoPolicy:policy,runtimeEvidence,nativeMiMoCandidatePort:port,sandboxVerification:{collect:async()=>assert.fail("read only")}}),api=createPersonalDevelopmentApi({aiCore,authority,repoPolicy:policy,workflow,develop:async()=>assert.fail("direct Scout")});
 const req={request_id:crypto.randomUUID(),repo,role:"code_scout",request:"Restrict to a.js; retrieve and quote actual source."};await api.start(req);
 let first;for(let i=0;i<250;i++){first=await api.lookup(req);if(first.run_status?.durable?.job_status==="RETRY_WAIT")break;await new Promise(r=>setTimeout(r,10));}
 const last=first.run_status.durable.last_execution_failure;assert.equal(last.code,"NATIVE_SCOUT_RECEIPT_OUTCOME_UNKNOWN");
 assert.deepEqual(last.native_scout_capacity_refusal,proof);assert.equal(last.outcome_unknown,true);
 assert.equal((await api.start(req)).run_id,first.run_id);await api.recoverPending();await workflow.recoverStartup({awaitCompletion:true});
 const recovered=await api.lookup(req);assert.equal(recovered.run_id,first.run_id);assert.deepEqual(recovered.run_status.durable.last_execution_failure.native_scout_capacity_refusal,proof);assert.equal(recovered.run_status.durable.last_execution_failure.outcome_unknown,true);assert.equal(dispatches,1);assert.ok(reconciles>=1);
});
