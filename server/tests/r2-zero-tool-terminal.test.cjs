"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
const {DurableWriterLock}=require("../../orchestrator/durable-writer-lock.js"),{DurableFileIO}=require("../../orchestrator/durable-file-io.js"),{RunAuthority}=require("../run-authority.js"),{RepoPolicy}=require("../repo-policy.js"),{RuntimeEvidenceStore}=require("../runtime-evidence.js"),{createWorkflow}=require("../workflow.js"),{createPersonalDevelopmentApi}=require("../personal-development-api.js"),{createPydanticCandidatePort}=require("../control/pydantic-candidate-port.js"),{PERSONAL_MODEL_IDS}=require("../roles.js");
test("actual native streaming zero-SDK-tool Scout and owner terminal receipt (fixture)",{timeout:30000,skip:!process.env.R2_ZERO_ARM},async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"native-zero-scout-")),repo=path.join(root,"repo"),rt=path.join(root,"runtime");fs.mkdirSync(repo);fs.mkdirSync(rt,{mode:0o700});fs.writeFileSync(path.join(repo,"a.js"),"module.exports = 42;\n");
 const lock=DurableWriterLock.acquire({root:path.join(rt,"durable")});t.after(()=>{lock.close();fs.rmSync(root,{recursive:true,force:true});});
 const repoPolicy=new RepoPolicy({workspaceRoot:root}),authority=new RunAuthority({runtimeRoot:rt,repoPolicy,durableIo:new DurableFileIO({writerLock:lock})}),runtimeEvidence=new RuntimeEvidenceStore(rt),actual=createPydanticCandidatePort({repoPolicy,runtimeEvidence,gate:{origin:new URL(process.env.FACTORY_GATE_URL).origin,model_id:PERSONAL_MODEL_IDS.mimo9b,max_output_tokens:4096},apiKey:process.env.FACTORY_GATE_KEY,python:process.env.FIXTURE_PYTHON,workerEnv:{PYTHONPATH:""},requestLimit:8,scoutStreaming:true,inferenceSupport:{schema:"gace.ai-core.inference-support/v1",purpose:"patch_engineer",budget_mode:"auto",answer_reserve_tokens:768}});
 let dispatches=0,settles=0,receipt,error,diagnostic,tools=[];
 const port={...actual,dispatchScout:async options=>{dispatches++;try{const settle=options.settleEnvelope;receipt=await actual.dispatchScout({...options,executeScoutTool:async(...a)=>{tools.push(a[0]);return options.executeScoutTool(...a);},settleEnvelope:async r=>{settles++;return settle(r);}});return receipt;}catch(e){error=String(e.code||e.message);diagnostic=e.native_scout_terminal_empty;throw e;}}};
 const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",planning_model:"deepseek4b",local_role_route_binding:"a".repeat(64),commandModelStatus:()=>({configured_models:["deepseek4b","qwen38","mimo9b","dasd4b"]}),callCommandModel:async()=>assert.fail("no planner"),callRoleModel:async()=>assert.fail("no model substitution")};
 const workflow=createWorkflow({aiCore,authority,repoPolicy,runtimeEvidence,nativeMiMoCandidatePort:port,sandboxVerification:{collect:async()=>assert.fail("read only")}}),api=createPersonalDevelopmentApi({aiCore,authority,repoPolicy,workflow,develop:async()=>assert.fail("direct Scout")});
 const req={request_id:crypto.randomUUID(),repo,role:"code_scout",request:"Read a.js only, list the observed file; preserve dynamic execution unknown."};await api.start(req);
 let out;for(let i=0;i<1000;i++){out=await api.lookup(req);if(out.execution_finished||["BLOCKED","FAILED","RETRY_WAIT"].includes(out.run_status?.durable?.job_status))break;await new Promise(r=>setTimeout(r,10));}
 const inspect=()=>{const m=authority.loadDurable(out.run_id).manifest,keys=Object.keys(m.workflow_input_refs);return {receipt_keys:keys.filter(k=>k.startsWith("native_scout_result_")).length,budget:keys.filter(k=>k.startsWith("native_scout_budget_")).map(k=>authority.readDurableRecord(m.workflow_input_refs[k]).payload.kind).sort()};};
 const before=inspect(),arm=process.env.R2_ZERO_ARM;console.log("R2_ZERO",JSON.stringify({arm,dispatches,settles,error,diagnostic,receipt:receipt?{model_calls:receipt.model_calls,tool_calls:receipt.tool_calls,observations:receipt.observations.length,metrics:receipt.support_observations?.[0]?.provider_observation}:null,tools,state:out.state,job:out.run_status?.durable?.job_status,last_error:out.run_status?.durable?.last_execution_error,...before}));
 assert.equal(dispatches,1);assert.deepEqual(tools,arm==="tool"?["source.read"]:[]);
 if(["valid","invalid","length","reasoning-visible","tool"].includes(arm)){assert.ok(receipt);assert.equal(receipt.tool_calls,arm==="tool"?1:0);assert.equal(receipt.model_calls,arm==="tool"?2:1);assert.equal(receipt.observations.length,arm==="tool"?1:0);assert.equal(diagnostic,undefined);assert.equal(before.receipt_keys,1);assert.ok(before.budget.includes("MODEL_USAGE"));}
 else{assert.equal(receipt,undefined);assert.equal(before.receipt_keys,0);assert.equal(out.run_status.durable.last_execution_error,"NATIVE_SCOUT_RECEIPT_OUTCOME_UNKNOWN");if(arm==="drop"){assert.equal(diagnostic,undefined);assert.deepEqual(before.budget,["MODEL_REQUEST"]);}else{assert.equal(error,"PYDANTIC_SCOUT_TERMINAL_EMPTY");assert.deepEqual(before.budget,["MODEL_REQUEST","MODEL_USAGE"]);assert.deepEqual(diagnostic,{schema:"debugai.native-scout-terminal-empty/v1",authority:"SDK_TERMINAL_OBSERVATION_ONLY",stream:true,model_request:1,completed_model_usages:1,completed_tool_requests:0,finish_reason:arm==="empty-length"?"length":"stop"});}}
 const terminalEmpty=["empty","reasoning","empty-length"].includes(arm);
 if(terminalEmpty){
   const failure=out.run_status.durable.last_execution_failure;
   assert.deepEqual(failure.native_scout_terminal_empty,diagnostic);
   assert.equal(failure.native_scout_owner_failure.owner_error_code,"PYDANTIC_SCOUT_TERMINAL_EMPTY");
 }else if(arm==="drop")assert.equal(out.run_status.durable.last_execution_failure.native_scout_terminal_empty,undefined);
 assert.equal((await api.start(req)).run_id,out.run_id);await api.recoverPending();await workflow.recoverStartup({awaitCompletion:true});const after=await api.lookup(req);assert.equal(after.run_id,out.run_id);assert.equal(dispatches,1);
 if(terminalEmpty){
   const failure=after.run_status.durable.last_execution_failure;
   assert.equal(failure.code,"NATIVE_SCOUT_RECEIPT_NOT_OBSERVED");
   assert.deepEqual(failure.native_scout_terminal_empty,diagnostic);
   assert.deepEqual(failure.native_scout_owner_failure,out.run_status.durable.last_execution_failure.native_scout_owner_failure);
 }else if(arm==="drop")assert.equal(after.run_status.durable.last_execution_failure.native_scout_terminal_empty,undefined);
 console.log("R2_ZERO_RECOVERY",JSON.stringify({arm,state:after.state,job:after.run_status?.durable?.job_status,error:after.run_status?.durable?.last_execution_error,dispatches,...inspect()}));
});


test("native Scout empty terminal proof accepts only the exact finite zero-tool observation",()=>{
 const {validateNativeScoutTerminalEmpty}=require("../control/native-scout-terminal-empty.js");
 const proof={schema:"debugai.native-scout-terminal-empty/v1",authority:"SDK_TERMINAL_OBSERVATION_ONLY",stream:true,model_request:1,completed_model_usages:1,completed_tool_requests:0,finish_reason:"stop"};
 assert.deepEqual(validateNativeScoutTerminalEmpty(proof),proof);
 for(const bad of [null,[],{...proof,raw:"private"},{...proof,stream:false},{...proof,model_request:129},{...proof,completed_model_usages:0},{...proof,completed_tool_requests:1},{...proof,finish_reason:"tool_calls"},{...proof,authority:"ACCEPTANCE"}])assert.equal(validateNativeScoutTerminalEmpty(bad),null);
});
