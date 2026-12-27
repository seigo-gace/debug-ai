"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
const {DurableWriterLock}=require("../../orchestrator/durable-writer-lock.js"),{DurableFileIO}=require("../../orchestrator/durable-file-io.js"),{RepoPolicy}=require("../repo-policy.js"),{RunAuthority}=require("../run-authority.js"),{RuntimeEvidenceStore}=require("../runtime-evidence.js"),{createWorkflow}=require("../workflow.js"),{createPersonalDevelopmentApi}=require("../personal-development-api.js");
for(const mode of ["history","unknown","empty","empty-invalid"])test("native Scout local owner diagnostic is bounded and preserved across no-receipt reconciliation: "+mode,async t=>{
 const ownerCode=mode==="history"?"PYDANTIC_SCOUT_HISTORY_BINDING_MISMATCH":mode==="unknown"?"UNRECOGNIZED_PRIVATE_ERROR":"PYDANTIC_SCOUT_TERMINAL_EMPTY";
 const empty={schema:"debugai.native-scout-terminal-empty/v1",authority:"SDK_TERMINAL_OBSERVATION_ONLY",stream:true,model_request:1,completed_model_usages:1,completed_tool_requests:mode==="empty-invalid"?1:0,finish_reason:"stop"};
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"scout-owner-diagnostic-")),repo=path.join(root,"repo"),rt=path.join(root,"runtime");fs.mkdirSync(repo);fs.mkdirSync(rt,{mode:0o700});fs.writeFileSync(path.join(repo,"a.js"),"module.exports = 42;\n");
 const lock=DurableWriterLock.acquire({root:path.join(rt,"durable")});t.after(()=>{lock.close();fs.rmSync(root,{recursive:true,force:true});});const policy=new RepoPolicy({workspaceRoot:root}),authority=new RunAuthority({runtimeRoot:rt,repoPolicy:policy,durableIo:new DurableFileIO({writerLock:lock})}),runtimeEvidence=new RuntimeEvidenceStore(rt);
 let dispatches=0,reconciles=0,ownerBinding;
 const port={public_asset:require("../control/native-mimo-candidate.js").PYDANTIC_ASSET,dispatch:async()=>assert.fail("no coder"),reconcile:()=>assert.fail("no coder"),route_binding:"a".repeat(64),dispatchScout:async({binding})=>{dispatches++;ownerBinding=binding.binding_digest;throw Object.assign(Error("private raw provider response must not be retained"),{code:ownerCode,...(mode.startsWith("empty")?{native_scout_terminal_empty:empty}:{})});},reconcileScout:async({binding,loadEnvelope})=>{reconciles++;assert.equal(binding.binding_digest,ownerBinding);assert.equal(loadEnvelope(),null);return null;}};
 const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",planning_model:"deepseek4b",local_role_route_binding:"b".repeat(64),commandModelStatus:()=>({configured_models:["deepseek4b","qwen38","mimo9b","dasd4b"]}),callCommandModel:async()=>assert.fail("no planner"),callRoleModel:async()=>assert.fail("no substitution")};
 const workflow=createWorkflow({aiCore,authority,repoPolicy:policy,runtimeEvidence,nativeMiMoCandidatePort:port,sandboxVerification:{collect:async()=>assert.fail("read only")}}),api=createPersonalDevelopmentApi({aiCore,authority,repoPolicy:policy,workflow,develop:async()=>assert.fail("direct Scout")});
 const req={request_id:crypto.randomUUID(),repo,role:"code_scout",request:"Restrict to a.js; retrieve and quote actual source."};await api.start(req);
 let first;for(let i=0;i<250;i++){first=await api.lookup(req);if(first.run_status?.durable?.job_status==="RETRY_WAIT")break;await new Promise(r=>setTimeout(r,10));}
 const p=first.run_status.durable.last_execution_failure;assert.equal(p.code,"NATIVE_SCOUT_RECEIPT_OUTCOME_UNKNOWN");assert.equal(dispatches,1);
 const expected=mode==="unknown"?undefined:{schema:"debugai.native-scout-owner-failure/v1",authority:"LOCAL_OWNER_ERROR_ONLY",binding_digest:ownerBinding,owner_error_code:ownerCode};
 const expectedEmpty=mode==="empty"?empty:undefined;
 assert.deepEqual(p.native_scout_owner_failure,expected);assert.deepEqual(p.native_scout_terminal_empty,expectedEmpty);assert.ok(!JSON.stringify(p).includes("private raw provider"));
 assert.equal((await api.start(req)).run_id,first.run_id);await api.recoverPending();await workflow.recoverStartup({awaitCompletion:true});const recovered=await api.lookup(req),f=recovered.run_status.durable.last_execution_failure;
 assert.equal(recovered.run_id,first.run_id);assert.equal(f.code,"NATIVE_SCOUT_RECEIPT_NOT_OBSERVED");assert.deepEqual(f.native_scout_owner_failure,expected);assert.deepEqual(f.native_scout_terminal_empty,expectedEmpty);assert.ok(!JSON.stringify(f).includes("private raw provider"));assert.equal(dispatches,1);assert.ok(reconciles>=1);assert.equal(Boolean(recovered.run_status.read_only_research),false);
});

test("native Scout owner diagnostic admits only finite local codes and exact digest schema",()=>{
 const {validateNativeScoutOwnerFailure,makeNativeScoutOwnerFailure}=require("../control/native-scout-owner-failure.js"),{scrub}=require("../runtime-evidence.js");
 const valid=makeNativeScoutOwnerFailure("a".repeat(64),"PYDANTIC_OWNER_OUTCOME_UNKNOWN");assert.deepEqual(validateNativeScoutOwnerFailure(valid),valid);assert.deepEqual(scrub({native_scout_owner_failure:valid}).native_scout_owner_failure,valid);
 for(const bad of [{...valid,raw:"private transcript"},{...valid,binding_digest:"not-hash"},{...valid,owner_error_code:"PRIVATE_PROVIDER_TEXT"},{...valid,authority:"ACCEPTED"},{...valid,schema:"untrusted"}]){
  assert.equal(validateNativeScoutOwnerFailure(bad),null);assert.equal(scrub({native_scout_owner_failure:bad}).native_scout_owner_failure,"[REDACTED]");
 }
});

test("native terminal empty proof exposes only exact finite SDK observation",()=>{
 const {validateNativeScoutTerminalEmpty}=require("../control/native-scout-terminal-empty.js"),{scrub}=require("../runtime-evidence.js");
 const valid={schema:"debugai.native-scout-terminal-empty/v1",authority:"SDK_TERMINAL_OBSERVATION_ONLY",stream:true,model_request:1,completed_model_usages:1,completed_tool_requests:0,finish_reason:"length"};
 assert.deepEqual(validateNativeScoutTerminalEmpty(valid),valid);assert.deepEqual(scrub({native_scout_terminal_empty:valid}).native_scout_terminal_empty,valid);
 for(const bad of [{...valid,stream:false},{...valid,completed_tool_requests:1},{...valid,completed_model_usages:0},{...valid,finish_reason:"private output"},{...valid,raw:"private"}]){
  assert.equal(validateNativeScoutTerminalEmpty(bad),null);assert.equal(scrub({native_scout_terminal_empty:bad}).native_scout_terminal_empty,"[REDACTED]");
 }
});
