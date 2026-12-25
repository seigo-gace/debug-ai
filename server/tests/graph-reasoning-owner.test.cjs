"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {mkdtempSync,mkdirSync,writeFileSync,rmSync}=require("node:fs");
const path=require("node:path"),os=require("node:os");
const {randomUUID,createHash}=require("node:crypto");
const {RunAuthority}=require("../run-authority.js"),{RepoPolicy}=require("../repo-policy.js"),{createWorkflow}=require("../workflow-observed.js");
const {createAiCoreAdapter}=require("../adapters/ai-core.js"),{PERSONAL_MODEL_IDS,PERSONAL_MODEL_PORTS}=require("../roles.js");
const {makeDurableAnalysisInput,executionRouteBindingForProfile}=require("../control/durable-workflow-input.js");
const {makeDurableWorkflowStage}=require("../control/durable-workflow-stage.js");
const {contentHash,stableStringify}=require("../../orchestrator/durable-contracts.js");
async function setup(t,{lost=false,badReceipt=false,outputLimit=false}={}){
 const root=mkdtempSync(path.join(os.tmpdir(),"graph-reasoning-")),repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");mkdirSync(repo);writeFileSync(path.join(repo,"a.js"),"module.exports=42;");
 const {DurableWriterLock}=require("../../orchestrator/durable-writer-lock.js"),{DurableFileIO}=require("../../orchestrator/durable-file-io.js");
 mkdirSync(runtimeRoot,{mode:0o700});
 const lock=DurableWriterLock.acquire({root:path.join(runtimeRoot,"durable")});
 t.after(()=>{lock.close();rmSync(root,{recursive:true,force:true});});
 const io=new DurableFileIO({writerLock:lock}),policy=new RepoPolicy({workspaceRoot:root}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:io}),calls=[];
 const gates=Object.fromEntries(Object.entries(PERSONAL_MODEL_IDS).map(([key,model_id])=>[key,{model_id,origin:"http://127.0.0.1:"+PERSONAL_MODEL_PORTS[key],runtime_context_tokens:8192,max_output_tokens:2048}]));
 const fetchImpl=async(url,opts)=>{
  const model=PERSONAL_MODEL_IDS.mimo9b;if(opts.method==="GET")return Response.json({object:"list",data:[{object:"model",id:model}]});
  const b=JSON.parse(opts.body);calls.push(b);if(lost)throw Error("fixture lost response");
  const o=b.ai_core_inference,phase=o.purpose,source=b.ai_core_cove||b.ai_core_reflection;
  const support={schema:o.schema,gate_model:"mimo9b",model,purpose:phase,budget_mode:o.budget_mode,input_tokens:800,context_tokens:8192,requested_max_tokens:b.max_tokens,effective_max_tokens:b.max_tokens,answer_reserve_tokens:o.answer_reserve_tokens,requested_answer_reserve_tokens:o.answer_reserve_tokens,profile_id:"personal/mimo9b/explicit-request/v1",sampling_requested:Object.fromEntries(["temperature","top_p","min_p","top_k","seed","presence_penalty","frequency_penalty","repeat_penalty"].map(k=>[k,b[k]??null])),thinking_requested:b.chat_template_kwargs?.enable_thinking??null,settings_application_status:"UNCONFIRMED",settings_source:Object.fromEntries([...["temperature","top_p","min_p","top_k","seed","presence_penalty","frequency_penalty","repeat_penalty"].map(k=>[k,Object.hasOwn(b,k)?"CALLER":"UNSPECIFIED"]),["enable_thinking",b.chat_template_kwargs?.enable_thinking===undefined?"UNSPECIFIED":"CALLER"]]),reasoning_budget_tokens:b.reasoning_budget_tokens??null,reasoning_budget_status:b.reasoning_budget_tokens!==undefined?"UNCONFIRMED":"NOT_REQUESTED",difficulty_tier:null,cache_prompt_requested:false,weight_identity_status:"NOT_VERIFIED"};
  const common={question_sha256:badReceipt?"f".repeat(64):source?.question_sha256,draft_sha256:source?.draft_sha256,gate_single_dispatch_observed:true,cache_prompt_requested:false,physical_context_isolation_status:"UNCONFIRMED",semantic_verified:false,formal_acceptance_claimed:false,model_self_correction_verified:false,analysis_status:"ANALYZED"};
  const headers={"X-AI-Core-Inference-Support":JSON.stringify(support),"X-AI-Core-Local-Token-Budget":JSON.stringify({context_tokens:8192,effective_max_tokens:b.max_tokens})};
  const text=phase==="model_local_continuation"?"Continuation visible output":phase==="self_check"?"VERDICT: CONTRADICTION_FOUND\n- Draft CONTRADICTS source":phase==="revision"?"Revised visible candidate":"INDEPENDENT_ANSWER: alternative\nINDEPENDENT_STATUS: PASS";
  const finish=phase==="model_local_continuation"&&outputLimit?"length":"stop";
  if(phase==="model_local_continuation"){
   const c=require("../adapters/core-continuation.js").bindingFromRequest(b.messages,b.ai_core_continuation);
   headers["X-AI-Core-Inference-Continuation"]=JSON.stringify({schema:c.envelope.schema,mode:c.envelope.mode,transcript_sha256:badReceipt?"f".repeat(64):c.envelope.transcript_sha256,continuation_sha256:c.envelope.continuation_sha256,...c.expected,replacement_count:0,protected_turns_exact:true,cache_prompt_requested:false,physical_resume_verified:false,semantic_verified:false,formal_acceptance_claimed:false,context_tokens:8192,input_tokens_before_projection:800,input_tokens:800,input_tokens_reduced:0,requested_max_tokens:b.max_tokens,effective_max_tokens:b.max_tokens,full_request_fits:true,dispatch_status:"GENERATION_RESPONSE_OBSERVED",output_status:finish==="length"?"VISIBLE_OUTPUT_LIMIT":"VISIBLE_STOP",gate_single_dispatch_observed:true,provider_prompt_tokens_alignment:"MATCH",visible_output_sha256:createHash("sha256").update(text).digest("hex")});
  }else if(phase==="independent_cove")headers["X-AI-Core-Inference-Cove"]=JSON.stringify({...common,schema:"ai-core.mimo-reasoning-support-cove-observation/v1",phase_schema:"gace.ai-core.independent-cove/v1",independent_dispatch_verified:true,comparison_status:"DISAGREEMENT_SIGNAL",model_reported_status:"PASS"});
  else headers["X-AI-Core-Inference-Reflection"]=JSON.stringify({...common,schema:"gace.ai-core.reflection-observation/v1",phase_schema:"gace.ai-core.reflection/v1",phase,critique_sha256:source.critique_sha256??null,deterministic_issue_count:1,critique_issue_count:0,model_reported_verdict:phase==="self_check"?"CONTRADICTION_FOUND":null,candidate_issue_count:phase==="self_check"?1:0,...(phase==="revision"?{candidate_audit_status:"NO_CANDIDATE_ISSUES_NOT_VERIFIED"}:{})});
  return Response.json({model,choices:[{finish_reason:finish,message:{content:text}}],usage:{prompt_tokens:800,completion_tokens:10,total_tokens:810}},{headers});
 };
 const aiCore=createAiCoreAdapter({baseUrl:"http://127.0.0.1:18187",apiKey:"test",dispatchMode:"model_gates",commandModelGates:gates,personalDevelopment:true,runtimeContextTokens:8192,dispatcher:{},fetchImpl,coreInferenceSupport:{mimo9b:{answer_reserve_tokens:256}}});
 const workflow=()=>createWorkflow({aiCore,authority,repoPolicy:policy,repositorySnapshot:()=>"fixture_revision"});
 const question="Read a.js; preserve the source; no changes.",run=authority.start({rawRequest:question,repo,projectId:"fixture"}),runId=run.run_id;
 const task={task_id:"read",kind:"research",role:"code_scout",depends_on:[],paths:["a.js"],deliverable:"Read a.js",verification:"source evidence",acceptance_ids:["source"]};
 const candidate={disposition:"PLAN",expected_decision:"Read source",action_plan:["Inspect"],model_selection:{roles:["code_scout"],policy:"read only",work_graph:[task]},tool_selection:"source.read",correction:"none",verification:"source evidence",completion_criteria:"source facts",evidence_refs:[],unknowns:[]};
 const input=makeDurableAnalysisInput({runId,rawRequest:question,executionProfile:"PERSONAL_DEVELOPMENT",executionRouteBinding:executionRouteBindingForProfile("PERSONAL_DEVELOPMENT",aiCore.local_role_route_binding),researchRoles:["code_scout"],chatOrigin:{chat_id:randomUUID(),turn_id:randomUUID()},commandMode:"QWEN_ONLY",commandPlan:{case_id:"chat_dev_0123456789abcdef",planning_deadline_at:null,candidate,graph_execution:"READ_ONLY_V1"}});
 await authority.initializeDurable(run,{repositorySnapshotId:"fixture_revision",initialAnalysisInput:input});
 const draft={relevant_files:["a.js"],call_path:[],excluded_files:[],unknowns:[],contract_mismatch:null};
 const key="graph_task_"+contentHash(task.task_id).slice(0,32),made=makeDurableWorkflowStage({runId,key,payload:{status:"RESULT",binding:"b".repeat(64),observation:{result:draft,records:[],evidence_refs:[]}}});
 await authority.commitDurable({runId,manifestPatch:{workflow_input_refs:{[key]:made.path}},immutableRecords:[{path:made.path,record:made.record}]});
 const args=(phase,overrides={})=>({runId,taskId:"read",phase,expectedGeneration:authority.loadDurable(runId).state.generation,maxTokens:512,reasoningBudgetTokens:128,deadlineAt:Date.now()+10000,...overrides});
 return {authority,workflow,calls,args,runId,question,draft,key,made,source:{source:"WORKGRAPH_OWNER_INTERNAL"}};
}
test("explicit existing Workflow owner phase binds graph draft, budget and immutable result; no automatic repeat",async t=>{
 const f=await setup(t),w=f.workflow();
 await assert.rejects(w.executeGraphReasoningPhase(f.args("independent_cove")),{code:"GRAPH_REASONING_NOT_AUTHORIZED"});
 assert.equal(f.calls.length,0);
 const a=f.args("independent_cove"),result=await w.executeGraphReasoningPhase(a,f.source);
 assert.equal(result.formal_acceptance_claimed,false);assert.equal(result.graph_result_changed,false);
 assert.equal(f.calls.length,1);assert.deepEqual(f.calls[0].messages,[{role:"user",content:f.question}]);
 assert.equal(f.calls[0].ai_core_cove.draft,stableStringify(f.draft));
 let status=f.authority.loadDurable(f.runId);assert.equal(status.manifest.job.model_dispatches,1);assert.equal(status.manifest.job.tokens_consumed,810);
 assert.equal(status.manifest.workflow_input_refs[f.key],f.made.path);
 assert.deepEqual(await f.workflow().executeGraphReasoningPhase(a,f.source),result);assert.equal(f.calls.length,1);
 await assert.rejects(w.executeGraphReasoningPhase(f.args("independent_cove",{maxTokens:513}),f.source),{code:"GRAPH_REASONING_RECEIPT_BINDING_MISMATCH"});
 assert.equal(f.calls.length,1);
});
test("reflection revision consumes exact prior immutable self-check only; graph result not rewritten",async t=>{
 const f=await setup(t),w=f.workflow();
 await assert.rejects(w.executeGraphReasoningPhase(f.args("revision"),f.source),{code:"GRAPH_REASONING_CRITIQUE_NOT_OBSERVED"});
 assert.equal(f.calls.length,0);
 await w.executeGraphReasoningPhase(f.args("self_check"),f.source);assert.equal(f.calls.length,1);
 const r=await w.executeGraphReasoningPhase(f.args("revision"),f.source);assert.equal(r.observation.phase,"revision");assert.equal(r.graph_result_changed,false);
 assert.equal(f.calls.length,2);assert.equal(f.calls[1].ai_core_reflection.critique,"VERDICT: CONTRADICTION_FOUND\n- Draft CONTRADICTS source");
 const status=f.authority.loadDurable(f.runId);assert.equal(status.manifest.job.model_dispatches,2);assert.equal(status.manifest.job.tokens_consumed,1620);
 assert.equal(status.manifest.workflow_input_refs[f.key],f.made.path);
});
test("lost or mismatched upstream receipt preserves pending intent and does not redispatch after restart",async t=>{
 for(const opts of [{lost:true},{badReceipt:true}]){
  const f=await setup(t,opts),args=f.args("independent_cove");
  await assert.rejects(f.workflow().executeGraphReasoningPhase(args,f.source),e=>e.outcome_unknown===true);
  assert.equal(f.calls.length,1);
  await assert.rejects(f.workflow().executeGraphReasoningPhase(args,f.source),{code:"GRAPH_REASONING_OUTCOME_UNKNOWN"});
  const status=f.authority.loadDurable(f.runId);assert.equal(status.manifest.job.model_dispatches,1);assert.equal(status.manifest.job.tokens_consumed,0);
  assert.equal(f.calls.length,1);assert.equal(status.manifest.workflow_input_refs[f.key],f.made.path);
 }
});

test("two simultaneous explicit owner attempts cannot both admit the same phase; invalid/stale inputs dispatch nothing",async t=>{
 const f=await setup(t),w=f.workflow();
 await assert.rejects(w.executeGraphReasoningPhase(f.args("independent_cove",{expectedGeneration:0}),f.source),{code:"GRAPH_REASONING_RUN_NOT_ADMITTED"});
 await assert.rejects(w.executeGraphReasoningPhase(f.args("independent_cove",{taskId:"not-admitted"}),f.source),{code:"GRAPH_REASONING_TASK_NOT_ADMITTED"});
 const ctl=new AbortController();ctl.abort();
 await assert.rejects(w.executeGraphReasoningPhase(f.args("independent_cove",{signal:ctl.signal}),f.source),{code:"GRAPH_REASONING_RUN_NOT_ADMITTED"});
 assert.equal(f.calls.length,0);
 const args=f.args("independent_cove"),results=await Promise.allSettled([
  w.executeGraphReasoningPhase(args,f.source),f.workflow().executeGraphReasoningPhase(args,f.source)]);
 assert.ok(results.some(x=>x.status==="fulfilled"));assert.equal(f.calls.length,1);
 const result=results.find(x=>x.status==="fulfilled").value;
 assert.deepEqual(await f.workflow().executeGraphReasoningPhase(args,f.source),result);
 assert.equal(f.authority.loadDurable(f.runId).manifest.job.model_dispatches,1);
});

test("exact continuation derives immutable original transcript, binds output and returns stored auxiliary result once",async t=>{
 for(const outputLimit of [false,true]){
  const f=await setup(t,{outputLimit}),w=f.workflow(),args=f.args("model_local_continuation");
  const result=await w.executeGraphReasoningPhase(args,f.source);
  assert.equal(f.calls.length,1);const body=f.calls[0];assert.equal(body.ai_core_inference.purpose,"model_local_continuation");
  assert.deepEqual(body.messages,[{role:"user",content:f.question},{role:"assistant",content:stableStringify(f.draft)}]);
  assert.equal(body.ai_core_continuation.mode,"exact");assert.deepEqual(body.ai_core_continuation.replacements,[]);
  assert.equal(body.cache_prompt,false);assert.match(body.ai_core_continuation.continuation_user,/Continue from the last verified findings/);
  assert.equal(result.observation.transcript_sha256,body.ai_core_continuation.transcript_sha256);
  assert.equal(result.observation.output_status,outputLimit?"VISIBLE_OUTPUT_LIMIT":"VISIBLE_STOP");
  assert.equal(result.observation.physical_resume_verified,false);assert.equal(result.formal_acceptance_claimed,false);
  assert.equal(result.graph_result_changed,false);assert.equal(result.visible_output,"Continuation visible output");
  assert.equal(result.output_sha256,result.observation.visible_output_sha256);
  const stored=f.authority.readDurableRecord(result.receipt_ref);
  assert.equal(stored.payload.visible_output,result.visible_output);assert.equal(stored.payload.output_sha256,result.output_sha256);
  assert.deepEqual(await f.workflow().executeGraphReasoningPhase(args,f.source),result);assert.equal(f.calls.length,1);
  const status=f.authority.loadDurable(f.runId);assert.equal(status.manifest.job.model_dispatches,1);
  assert.equal(status.manifest.job.tokens_consumed,810);assert.equal(status.manifest.workflow_input_refs[f.key],f.made.path);
 }
});
test("continuation denies arbitrary transcript, projection, tail and auto budgets before any effect",async t=>{
 const f=await setup(t),w=f.workflow();
 for(const overrides of [{messages:[{role:"user",content:"untrusted"}]},{replacements:[{index:0,replacement:"changed"}]},{continuationUser:"untrusted"},{budgetMode:"auto",reasoningBudgetTokens:undefined}]){
  await assert.rejects(w.executeGraphReasoningPhase(f.args("model_local_continuation",overrides),f.source),{code:"GRAPH_REASONING_REQUEST_INVALID"});
 }
 assert.equal(f.calls.length,0);assert.equal(f.authority.loadDurable(f.runId).manifest.job.model_dispatches,0);
});
test("lost or mismatched exact continuation response cannot replay from stored intent",async t=>{
 for(const opts of [{lost:true},{badReceipt:true}]){
  const f=await setup(t,opts),args=f.args("model_local_continuation");
  await assert.rejects(f.workflow().executeGraphReasoningPhase(args,f.source),e=>e.outcome_unknown===true);
  assert.equal(f.calls.length,1);
  await assert.rejects(f.workflow().executeGraphReasoningPhase(args,f.source),{code:"GRAPH_REASONING_OUTCOME_UNKNOWN"});
  assert.equal(f.calls.length,1);assert.equal(f.authority.loadDurable(f.runId).manifest.job.model_dispatches,1);
 }
});
