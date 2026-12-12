"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {continueWorkItem,STATUS}=require("../control/role-work-item-continuation.js");
const {makeModelStepExecutor}=require("../control/role-work-item-model-step.js");
const {makeRoleWorkItemDurableStore}=require("../control/role-work-item-durable-store.js");

function authority(){
  let manifest={workflow_input_refs:{}};const records=new Map();
  return {durableEnabled:()=>true,loadDurable:()=>({manifest:structuredClone(manifest)}),
    readDurableRecord:p=>structuredClone(records.get(p)),
    async commitDurable({manifestPatch,immutableRecords}){
      for(const {path,record} of immutableRecords){
        if(records.has(path))throw Error("DUPLICATE_IMMUTABLE_RECORD");
        records.set(path,structuredClone(record));
      }
      manifest={workflow_input_refs:{...manifest.workflow_input_refs,...manifestPatch.workflow_input_refs}};
    }};
}
test("bounded model turns continue the SAME item with durable intermediate handoff",async()=>{
  const auth=authority(),seen=[];
  const executeStep=makeModelStepExecutor({
    buildPrompt:async({previousProgress,step})=>({step,prior:previousProgress}),
    callModel:async(prompt)=>{
      seen.push(prompt);
      return prompt.step<3?JSON.stringify({status:"CONTINUE",progress:{evidence:["E1"],done:prompt.step}}):
        JSON.stringify({status:"COMPLETE",result:{diagnosis_status:"INSUFFICIENT_EVIDENCE",verified:true}});
    },
    validateIntermediate:async({progress})=>Array.isArray(progress.evidence),
    validateFinal:async({result})=>result?.verified===true
  });
  const common={runId:"r",role:"diagnoser",workItemId:"diagnosis-A",inputBinding:"hash",
    executeStep,validateProgress:async({progress})=>progress.done>0,
    validateCompletion:async({result})=>result.verified===true};
  for(let n=0;n<2;n++){
    const result=await continueWorkItem({...common,store:makeRoleWorkItemDurableStore({authority:auth,runId:"r"})});
    assert.equal(result.status,STATUS.CONTINUE);
  }
  const result=await continueWorkItem({...common,store:makeRoleWorkItemDurableStore({authority:auth,runId:"r"})});
  assert.equal(result.status,STATUS.COMPLETE);
  assert.equal(seen.length,3);
  assert.deepEqual(seen[2].prior,{evidence:["E1"],done:2});
});
test("invalid or unsupported model step fails before checkpoint",async()=>{
  const executor=makeModelStepExecutor({buildPrompt:async()=>({}),callModel:async()=>"{bad",
    validateIntermediate:async()=>true,validateFinal:async()=>true});
  await assert.rejects(executor({}),{code:"MODEL_STEP_JSON_INVALID"});
});
test("unverified intermediate cannot be published as progress",async()=>{
  const executor=makeModelStepExecutor({buildPrompt:async()=>({}),
    callModel:async()=>({status:"CONTINUE",progress:{claim:"done"}}),
    validateIntermediate:async()=>false,validateFinal:async()=>true});
  await assert.rejects(executor({}),{code:"MODEL_INTERMEDIATE_REJECTED"});
});

test("reviewer re-exhaustion changes the next request and retains prior validated findings",async()=>{
  const {makeReviewerContinuationInvoke}=require("../control/role-work-item/adapters/local-reviewer-work-item-adapter.js");
  const ids=["EVI_a","EVI_b"],a={type:"FACT",statement:"first check",evidence_refs:[ids[0]]},b={type:"FACT",statement:"second check",evidence_refs:[ids[1]]};
  const calls=[];
  const invoke=makeReviewerContinuationInvoke(async(prompt)=>{
    calls.push({system:prompt.system,user:JSON.parse(prompt.user)});
    if(calls.length===1)throw Object.assign(Error("limit"),{code:"AI_CORE_OUTPUT_TRUNCATED"});
    if(calls.length===2)return {status:"CONTINUE",progress:{completed_claims:[a],evidence_refs:[ids[0]],remaining_work:"second check"}};
    return {status:"COMPLETE",result:{verdict:"FAIL",decision:"DONE",claims:[b]}};
  },ids);
  const progress=await invoke({system:"review",user:"original task"},{previousProgress:{}});
  assert.equal(progress.status,"CONTINUE");
  assert.equal(calls[0].system,calls[1].system);assert.notEqual(calls[0].user.review_step_control.policy,calls[1].user.review_step_control.policy);assert.match(calls[1].user.review_step_control.policy,/OUTPUT_LIMIT_RECOVERY/);assert.equal(calls[0].user.original_user,calls[1].user.original_user);
  const complete=await invoke({system:"review",user:"original task"},{previousProgress:progress.progress});
  assert.deepEqual(complete.result.claims,[a,b]);
});
test("reviewer checkpoint cannot repeat a previously committed claim",async()=>{
  const {makeReviewerContinuationInvoke}=require("../control/role-work-item/adapters/local-reviewer-work-item-adapter.js");
  const claim={type:"FACT",statement:"checked",evidence_refs:["EVI_a"]};
  const invoke=makeReviewerContinuationInvoke(async()=>({status:"CONTINUE",progress:{completed_claims:[claim],evidence_refs:["EVI_a"],remaining_work:"changed wording"}}),["EVI_a"]);
  await assert.rejects(invoke({system:"review"},{previousProgress:{completed_claims:[claim],evidence_refs:["EVI_a"]}}),{code:"NO_SEMANTIC_PROGRESS"});
});
test("reviewer continuation never retries unknown effect or accepts unregistered evidence",async()=>{
  const {makeReviewerContinuationInvoke}=require("../control/role-work-item/adapters/local-reviewer-work-item-adapter.js");let n=0;
  const invoke=makeReviewerContinuationInvoke(async()=>{n++;throw Object.assign(Error("unknown"),{code:"AI_CORE_TIMEOUT"});},[]);
  await assert.rejects(invoke({system:"review"},{previousProgress:{}}),{code:"AI_CORE_TIMEOUT"});assert.equal(n,1);
  const bad=makeReviewerContinuationInvoke(async()=>({status:"CONTINUE",progress:{completed_claims:[{type:"FACT",statement:"fabricated",evidence_refs:["EVI_bad"]}],evidence_refs:[],remaining_work:"more"}}),[]);
  await assert.rejects(bad({system:"review"},{previousProgress:{}}),/ROLE_CLAIM_BINDING_INVALID/);
});
test("R7 continuation repairs a verdict decision conflict without discarding saved findings",async()=>{
 const {makeReviewerContinuationInvoke}=require("../control/role-work-item/adapters/local-reviewer-work-item-adapter.js");
 const id="EVI_failed",claim={type:"FACT",statement:"Independent check failed",evidence_refs:[id]},invalid={status:"COMPLETE",result:{verdict:"PASS",decision:"BLOCKED",claims:[claim]}},valid={status:"COMPLETE",result:{verdict:"FAIL",decision:"DONE",claims:[claim]}};
 const prompt={system:"review",user:"same original evidence"},ctx={previousProgress:{completed_claims:[claim],evidence_refs:[id]}};
 const calls=[];const invoke=makeReviewerContinuationInvoke(async(p,c)=>{calls.push(p);const data=JSON.parse(p.user);assert.equal(data.original_user,prompt.user);if(calls.length===2)assert.deepEqual(data.runtime_rejected_review_data_only.prior_rejected_output,invalid);assert.equal(c,ctx);return calls.length===1?invalid:valid;},[id]);
 const result=await invoke(prompt,ctx);assert.equal(calls.length,2);assert.equal(calls[1].system,calls[0].system);assert.match(JSON.parse(calls[1].user).review_step_control.policy,/ROLE_REVIEW_VERDICT_DECISION_CONFLICT/);assert.deepEqual(result,valid);
 let attempts=0;const bad=makeReviewerContinuationInvoke(async()=>{attempts++;return invalid;},[id]);
 await assert.rejects(bad(prompt,ctx),{code:"ROLE_REVIEW_VERDICT_DECISION_CONFLICT"});assert.equal(attempts,2);
});

test("explicit large-artifact mode does not discard a validated result at 8KiB",async()=>{
 const result={text:"x".repeat(16000),verified:true};
 const executeStep=makeModelStepExecutor({buildPrompt:async()=>({}),callModel:async()=>({status:"COMPLETE",result}),validateIntermediate:async()=>true,validateFinal:async()=>true,maxStepResponseBytes:null});
 const auth=authority();
 const final=await continueWorkItem({runId:"big",role:"local_reviewer",workItemId:"large-review",inputBinding:"hash",store:makeRoleWorkItemDurableStore({authority:auth,runId:"big"}),executeStep,validateProgress:async()=>true,validateCompletion:async({result})=>result.verified===true,maxProgressBytes:null});
 assert.deepEqual(final.result,result);
});

test("repeated output exhaustion partitions actual verification records and synthesizes only after all scopes",async()=>{
 const {makeReviewerContinuationInvoke}=require("../control/role-work-item/adapters/local-reviewer-work-item-adapter.js");
 const {makeEvidenceRecord}=require("../control/evidence-registry.js");
 const records=[makeEvidenceRecord("LOCAL_RUNTIME",{status:"PASS"}),makeEvidenceRecord("LOCAL_RUNTIME",{status:"FAIL"})],ids=records.map(x=>x.evidence_id),views=records.map(({integrity,...view})=>view);
 const prompt={system:"review",user:JSON.stringify({task:{original_system:"Review exact tests",original_user:JSON.stringify({requirement_input:{raw_request:"keep contract"},verification_evidence:records}),completed_tool_observations:[],registered_tool_evidence:[],continuation_instruction:"continue"},registered_evidence:views,registered_evidence_ids:ids})};
 let calls=0;const scopes=[];
 const invoke=makeReviewerContinuationInvoke(async p=>{
  calls++;if(calls===1){assert.match(JSON.parse(p.user).review_step_control.policy,/OUTPUT_LIMIT_RECOVERY/);throw Object.assign(Error("limit"),{code:"AI_CORE_OUTPUT_TRUNCATED"});}
  const u=JSON.parse(p.user);
  if(JSON.parse(p.user).review_step_control.policy.includes("REVIEW_SYNTHESIS")){assert.equal(u.scope_results.length,2);assert.equal(u.committed_claims.length,2);return{status:"COMPLETE",result:{verdict:"FAIL",decision:"DONE",claims:[]}};}
  assert.match(JSON.parse(p.user).review_step_control.policy,/REVIEW_SCOPE:/);assert.equal(u.verification_evidence.length,1);assert.equal(u.requirement_input.raw_request,"keep contract");
  const e=u.verification_evidence[0];scopes.push(e.evidence_id);
  return{status:"COMPLETE",result:{verdict:e.payload.status,decision:"DONE",claims:[{type:"FACT",statement:e.payload.status+" observed",evidence_refs:[e.evidence_id]}]}};
 },ids);
 const first=await invoke(prompt,{previousProgress:{}});assert.equal(first.status,"CONTINUE");assert.equal(first.progress.review_scope.completed.length,1);
 const second=await invoke(prompt,{previousProgress:first.progress});assert.equal(second.status,"CONTINUE");assert.equal(second.progress.review_scope.completed.length,2);
 const final=await invoke(prompt,{previousProgress:second.progress});assert.equal(final.status,"COMPLETE");assert.equal(final.result.verdict,"FAIL");assert.equal(final.result.claims.length,2);assert.deepEqual(scopes,ids);
});

test("indexed R7 verification wrapper retains actual scope and synthesizes only after all scopes",async()=>{
 const {makeReviewerContinuationInvoke}=require("../control/role-work-item/adapters/local-reviewer-work-item-adapter.js");
 const {makeEvidenceRecord}=require("../control/evidence-registry.js");
 const records=[makeEvidenceRecord("LOCAL_RUNTIME",{kind:"file_change_scope",value:{task:"keep contract"}}),makeEvidenceRecord("LOCAL_RUNTIME",{kind:"deterministic_sandbox_check",name:"lint",status:"PASS"}),makeEvidenceRecord("LOCAL_RUNTIME",{kind:"deterministic_sandbox_check",name:"test",status:"FAIL"})],ids=records.map(x=>x.evidence_id),views=records.map(({integrity,...view})=>view);
 const prompt={system:"review",user:JSON.stringify({task:{original_system:"Review exact tests",original_user:JSON.stringify({requirement_input:{raw_request:"keep contract",evidence_id:ids[0]},review_reference_index:records.map(r=>({evidence_id:r.evidence_id,kind:r.payload.kind,...(r.payload.name?{check:r.payload.name,status:r.payload.status}:{})})),verification_evidence:records}),completed_tool_observations:[],registered_tool_evidence:[],continuation_instruction:"continue"},registered_evidence:views,registered_evidence_ids:ids})};
 let calls=0;const scopes=[];
 const invoke=makeReviewerContinuationInvoke(async p=>{
  calls++;if(calls===1){assert.match(JSON.parse(p.user).review_step_control.policy,/OUTPUT_LIMIT_RECOVERY/);throw Object.assign(Error("limit"),{code:"AI_CORE_OUTPUT_TRUNCATED"});}
  const u=JSON.parse(p.user);
  if(JSON.parse(p.user).review_step_control.policy.includes("REVIEW_SYNTHESIS")){assert.equal(u.scope_results.length,3);assert.equal(u.committed_claims.length,3);return{status:"COMPLETE",result:{verdict:"FAIL",decision:"DONE",claims:[]}};}
  assert.match(JSON.parse(p.user).review_step_control.policy,/REVIEW_SCOPE:/);assert.equal(u.verification_evidence.length,1);assert.equal(u.requirement_input.raw_request,"keep contract");
  const e=u.verification_evidence[0];scopes.push(e.evidence_id);
  return{status:"COMPLETE",result:{verdict:e.payload.status??"UNKNOWN",decision:"DONE",claims:[{type:"FACT",statement:(e.payload.status??e.payload.value.task)+" observed",evidence_refs:[e.evidence_id]}]}};
 },ids);
 const first=await invoke(prompt,{previousProgress:{}});assert.equal(first.status,"CONTINUE");assert.equal(first.progress.review_scope.completed.length,1);
 const second=await invoke(prompt,{previousProgress:first.progress});assert.equal(second.status,"CONTINUE");assert.equal(second.progress.review_scope.completed.length,2);
 const third=await invoke(prompt,{previousProgress:second.progress});assert.equal(third.status,"CONTINUE");assert.equal(third.progress.review_scope.completed.length,3);
 const final=await invoke(prompt,{previousProgress:third.progress});assert.equal(final.status,"COMPLETE");assert.equal(final.result.verdict,"FAIL");assert.equal(final.result.claims.length,3);assert.deepEqual(scopes,ids);
});

test("scope synthesis cannot turn an observed failure into a case-varied positive verdict",async()=>{
 const {makeReviewerContinuationInvoke}=require("../control/role-work-item/adapters/local-reviewer-work-item-adapter.js");const {makeEvidenceRecord}=require("../control/evidence-registry.js");
 const record=makeEvidenceRecord("LOCAL_RUNTIME",{status:"FAIL"}),{integrity,...view}=record,id=record.evidence_id,claim={type:"FACT",statement:"test failed",evidence_refs:[id]};
 const p={system:"review",user:JSON.stringify({task:{original_system:"Review",original_user:JSON.stringify({verification_evidence:[record]}),completed_tool_observations:[],registered_tool_evidence:[],continuation_instruction:"continue"},registered_evidence:[view],registered_evidence_ids:[id]})};
 const invoke=makeReviewerContinuationInvoke(async()=>({status:"COMPLETE",result:{verdict:" pass ",decision:"DONE",claims:[]}}),[id]);
 await assert.rejects(invoke(p,{previousProgress:{completed_claims:[claim],evidence_refs:[id],review_scope:{completed:[{evidence_id:id,verdict:"FAIL"}]}}}),{code:"REVIEW_SCOPE_VERDICT_CONTRADICTION"});
});

test("one repeatedly exhausted record is reviewed in lossless pages and synthesis retries without losing claims",async()=>{
 const {makeReviewerContinuationInvoke}=require("../control/role-work-item/adapters/local-reviewer-work-item-adapter.js");
 const {makeEvidenceRecord,stableStringify}=require("../control/evidence-registry.js");
 const record=makeEvidenceRecord("LOCAL_RUNTIME",{output:"a".repeat(2390)+"日本語😀"+"z".repeat(3900),status:"FAIL"}),{integrity,...view}=record,id=record.evidence_id;
 const prompt={system:"review",user:JSON.stringify({task:{original_system:"Review the check",original_user:JSON.stringify({requirement_input:{raw_request:"keep full original"},verification_evidence:[record]}),completed_tool_observations:[],registered_tool_evidence:[],continuation_instruction:"continue"},registered_evidence:[view],registered_evidence_ids:[id]})};
 const limit=()=>Object.assign(Error("limit"),{code:"AI_CORE_OUTPUT_TRUNCATED"});
 let calls=0,synthesisRetries=0,pageRetries=0;const pages=[];
 const invoke=makeReviewerContinuationInvoke(async p=>{
   calls++;const u=JSON.parse(p.user);
   if(JSON.parse(p.user).review_step_control.policy.includes("REVIEW_SCOPE_PAGE:")){
     const e=u.verification_evidence[0];assert.equal(e.parent_evidence_id,id);assert.equal(e.parent_digest,integrity.content_sha256);
     if(!pageRetries++){throw limit();}
     pages.push(e);return {status:"COMPLETE",result:{verdict:"FAIL",decision:"DONE",claims:[{type:"FACT",statement:"Reviewed page "+e.range.offset_chars,evidence_refs:[id]}]}};
   }
   if(JSON.parse(p.user).review_step_control.policy.includes("REVIEW_RECORD_SYNTHESIS")||JSON.parse(p.user).review_step_control.policy.includes("REVIEW_SYNTHESIS:")){
     if(!JSON.parse(p.user).review_step_control.policy.includes("REVIEW_SYNTHESIS_OUTPUT_RECOVERY"))throw limit();
     synthesisRetries++;return {status:"COMPLETE",result:{verdict:"FAIL",decision:"DONE",claims:[]}};
   }
   throw limit();
 },[id]);
 let previousProgress={},out;for(let i=0;i<30;i++){out=await invoke(prompt,{previousProgress:structuredClone(previousProgress)});if(out.status==="COMPLETE")break;assert.equal(out.status,"CONTINUE");previousProgress=out.progress;}
 assert.equal(out.status,"COMPLETE");assert.equal(out.result.verdict,"FAIL");assert.equal(synthesisRetries,2);assert.ok(pages.length>3);
 assert.equal(pages.map(x=>x.excerpt).join(""),stableStringify(record.payload));
 assert.equal(out.result.claims.length,pages.length);assert.equal(pages.at(-1).range.next_offset_chars,null);
 for(let i=1;i<pages.length;i++)assert.equal(pages[i-1].range.end_offset_chars,pages[i].range.offset_chars);
});

test("mixed admitted verification records and tool results survive context refusal, repeated exhaustion and scoped continuation",async()=>{
 const {makeReviewerContinuationInvoke}=require("../control/role-work-item/adapters/local-reviewer-work-item-adapter.js");
 const {makeEvidenceRecord,stableStringify}=require("../control/evidence-registry.js");
 const {makeToolResult}=require("../control/read-only-tool-runtime-base.js");
 const base=makeEvidenceRecord("LOCAL_RUNTIME",{status:"FAIL"}),{integrity,...view}=base;
 const tool=makeToolResult("source.read",{path:"a.js",text:"x".repeat(6200)}),ids=[base.evidence_id,tool.evidence_id];
 const error={schema:"debugai.tool-result/v1",status:"ERROR",error_code:"SOURCE_READ_FAILED"};
 const observations=[{round:1,results:[{request:{tool:"source.read",reason:"inspect"},result:tool,reused:false,effect_id:null,work_unit_id:null},{request:{tool:"source.read",reason:"missing"},result:error}]}];
 const prompt={system:"review",user:JSON.stringify({task:{original_system:"Review exact evidence",original_user:{requirement_input:{raw_request:"keep contract"},verification_evidence:{registered_evidence_refs:[ids[0]]}},completed_tool_observations:observations,registered_tool_evidence:[{completed_observation_evidence_ref:tool.evidence_id}],continuation_instruction:"continue"},registered_evidence:[view],registered_evidence_ids:ids})};
 const capacity=()=>Object.assign(Error("context"),{code:"AI_CORE_HTTP",meta:{status:422,dispatch_mode:"model_gates",upstream_reported_code:"LOCAL_CHAT_CONTEXT_INSUFFICIENT",upstream_token_budget:{context_tokens:4096,input_tokens:4000,requested_max_tokens:1024,effective_max_tokens:0}}});
 const limit=()=>Object.assign(Error("limit"),{code:"AI_CORE_OUTPUT_TRUNCATED"});
 const pages=[];let calls=0,pageRetries=0;
 const invoke=makeReviewerContinuationInvoke(async p=>{
  calls++;const u=JSON.parse(p.user);
  if(calls===1){assert.match(JSON.parse(p.user).review_step_control.policy,/OUTPUT_LIMIT_RECOVERY/);throw capacity();}
  const context=u.tool_observation_context;
  if(JSON.parse(p.user).review_step_control.policy.includes("REVIEW_SYNTHESIS:")){assert.deepEqual(context.registered_tool_evidence_refs,[ids[1]]);assert.deepEqual(context.completed_tool_observations[0].results[0].result,{registered_evidence_ref:ids[1]});assert.deepEqual(context.completed_tool_observations[0].results[1].result,error);}
  else if(u.registered_evidence_ids?.includes(ids[1])){assert.deepEqual(context.registered_tool_evidence_refs,[ids[1]]);assert.equal(context.completed_tool_observations[0].results.length,1);assert.deepEqual(context.completed_tool_observations[0].results[0].result,{registered_evidence_ref:ids[1]});}
  else assert.equal(context,undefined);
  if(JSON.parse(p.user).review_step_control.policy.includes("REVIEW_SCOPE_PAGE:")){const e=u.verification_evidence[0];assert.equal(e.parent_evidence_id,ids[1]);assert.equal(e.parent_digest,tool.integrity.result_sha256);if(!pageRetries++)throw limit();pages.push(e);return{status:"COMPLETE",result:{verdict:"UNKNOWN",decision:"DONE",claims:[{type:"FACT",statement:"Inspected tool page "+e.range.offset_chars,evidence_refs:[ids[1]]}]}};}
  if(JSON.parse(p.user).review_step_control.policy.includes("REVIEW_RECORD_SYNTHESIS"))return{status:"COMPLETE",result:{verdict:"UNKNOWN",decision:"DONE",claims:[]}};
  if(JSON.parse(p.user).review_step_control.policy.includes("REVIEW_SYNTHESIS:")){assert.equal(u.scope_results.length,2);return{status:"COMPLETE",result:{verdict:"FAIL",decision:"DONE",claims:[]}};}
  assert.match(JSON.parse(p.user).review_step_control.policy,/REVIEW_SCOPE:/);const e=u.verification_evidence[0];if(e.evidence_id===ids[1])throw capacity();return{status:"COMPLETE",result:{verdict:"FAIL",decision:"DONE",claims:[{type:"FACT",statement:"Failed check",evidence_refs:[ids[0]]}]}};
 },ids);
 let previousProgress={},out;for(let n=0;n<20;n++){out=await invoke(prompt,{previousProgress:structuredClone(previousProgress)});if(out.status==="COMPLETE")break;assert.equal(out.status,"CONTINUE");previousProgress=out.progress;}
 assert.equal(out.status,"COMPLETE");assert.equal(out.result.verdict,"FAIL");assert.ok(pages.length>1);assert.ok(pageRetries>pages.length);
 assert.equal(pages.map(x=>x.excerpt).join(""),stableStringify(tool));assert.equal(out.result.claims.length,1+pages.length);
});
test("unverified context error is not retried as an admission refusal",async()=>{
 const {makeReviewerContinuationInvoke}=require("../control/role-work-item/adapters/local-reviewer-work-item-adapter.js");
 let calls=0;const error=Object.assign(Error("unknown context"),{code:"AI_CORE_HTTP",meta:{status:422,dispatch_mode:"model_gates",upstream_reported_code:"LOCAL_CHAT_CONTEXT_INSUFFICIENT"}});
 const invoke=makeReviewerContinuationInvoke(async()=>{calls++;throw error;},[]);
 await assert.rejects(invoke({system:"review",user:"{}"},{previousProgress:{}}),e=>e===error);assert.equal(calls,1);
});

test("repeated final synthesis exhaustion folds every saved finding across restored work-item checkpoints",async()=>{
 const {makeReviewerContinuationInvoke}=require("../control/role-work-item/adapters/local-reviewer-work-item-adapter.js");
 const {makeEvidenceRecord}=require("../control/evidence-registry.js");
 const records=Array.from({length:4},(_,i)=>makeEvidenceRecord("LOCAL_RUNTIME",{index:i,status:i===1?"FAIL":"PASS"})),ids=records.map(x=>x.evidence_id),views=records.map(({integrity,...view})=>view);
 const claims=ids.flatMap((id,i)=>Array.from({length:3},(_,j)=>({type:"FACT",statement:"Original finding "+i+"/"+j,evidence_refs:[id]})));
 const completed=ids.map((evidence_id,i)=>({evidence_id,verdict:i===1?"FAIL":"PASS"}));
 const prompt={system:"review",user:JSON.stringify({task:{original_system:"Review exact tests",original_user:JSON.stringify({requirement_input:{raw_request:"keep all requirements"},verification_evidence:records}),completed_tool_observations:[],registered_tool_evidence:[],continuation_instruction:"continue"},registered_evidence:views,registered_evidence_ids:ids})};
 const limit=()=>Object.assign(Error("limit"),{code:"AI_CORE_OUTPUT_TRUNCATED"});
 let initialCalls=0,groupCalls=0;const seen=[],newClaims=[];
 const invoke=makeReviewerContinuationInvoke(async p=>{
  if(!JSON.parse(p.user).review_step_control.policy.includes("REVIEW_SYNTHESIS_PARTITION:")){initialCalls++;throw limit();}
  const u=JSON.parse(p.user),r=u.synthesis_range;assert.equal(u.requirement_input.raw_request,"keep all requirements");
  if(r.end-r.start>3)throw limit();
  assert.equal(r.start,seen.length);seen.push(...u.findings_to_incorporate);groupCalls++;
  const failure=u.previous_synthesis?.verdict==="FAIL"||u.findings_to_incorporate.some(x=>x.kind==="review_outcome"&&x.value.verdict==="FAIL");
  const claim={type:"INFERENCE",statement:"Synthesis group "+r.start,evidence_refs:[ids[0]]};newClaims.push(claim);
  return{status:"COMPLETE",result:{verdict:failure?"FAIL":"PASS",decision:"DONE",claims:[claim]}};
 },ids);
 let previousProgress={completed_claims:claims,evidence_refs:ids,review_scope:{completed}},out;
 for(let n=0;n<20;n++){out=await invoke(prompt,{previousProgress:structuredClone(previousProgress)});if(out.status==="COMPLETE")break;assert.equal(out.status,"CONTINUE");previousProgress=out.progress;assert.deepEqual(previousProgress.completed_claims,claims);}
 assert.equal(out.status,"COMPLETE");assert.equal(out.result.verdict,"FAIL");assert.equal(initialCalls,2);assert.ok(groupCalls>3);
 assert.deepEqual(seen,[...completed.map(value=>({kind:"review_outcome",value})),...claims.map(value=>({kind:"committed_claim",value}))]);
 assert.deepEqual(out.result.claims,[...claims,...newClaims]);
});


test("review continuation corrects invalid evidence binding without accepting or rewriting it",async()=>{
 const {makeReviewerContinuationInvoke}=require("../control/role-work-item/adapters/local-reviewer-work-item-adapter.js");
 const id="EVI_allowed",claim={type:"FACT",statement:"observed failure",evidence_refs:[id]},calls=[];
 const invoke=makeReviewerContinuationInvoke(async p=>{calls.push(p);return {status:"COMPLETE",result:{verdict:"FAIL",decision:"DONE",claims:[calls.length===1?{...claim,evidence_refs:["EVI_invalid"]}:claim]}};},[id]);
 const prompt={system:"review",user:JSON.stringify({registered_evidence_ids:[id]})};
 const out=await invoke(prompt,{previousProgress:{}});assert.equal(calls.length,2);const {runtime_rejected_review_data_only:feedback,review_step_control:control,...original}=JSON.parse(calls[1].user);assert.deepEqual(original,JSON.parse(prompt.user));assert.deepEqual(feedback.prior_rejected_output.result.claims,[{...claim,evidence_refs:["EVI_invalid"]}]);assert.equal(calls[1].system,calls[0].system);assert.match(control.policy,/ROLE_CLAIM_BINDING_INVALID/);assert.deepEqual(out.result.claims,[claim]);assert.equal(out.result.verdict,"FAIL");
});

test("R7 synthesis rejects a new FACT that restates an unexecuted source prediction",async()=>{
 const {makeReviewerContinuationInvoke}=require("../control/role-work-item/adapters/local-reviewer-work-item-adapter.js");const {makeEvidenceRecord}=require("../control/evidence-registry.js");
 const record=makeEvidenceRecord("LOCAL_RUNTIME",{kind:"initial_source",value:{content:"return 7;"}}),{integrity,...view}=record,id=record.evidence_id;
 const claim={type:"INFERENCE",statement:"Static path returns 7",evidence_refs:[id]};
 const prompt={system:"review",user:JSON.stringify({task:{original_system:"Review",original_user:JSON.stringify({verification_evidence:[record]}),completed_tool_observations:[],registered_tool_evidence:[],continuation_instruction:"continue"},registered_evidence:[view],registered_evidence_ids:[id]})};
 const ctx={previousProgress:{completed_claims:[claim],evidence_refs:[id],review_scope:{completed:[{evidence_id:id,verdict:"PASS"}]}}};
 let attempts=0;
 const invalid={status:"COMPLETE",result:{verdict:"PASS",decision:"DONE",claims:[{...claim,type:"FACT"}]}};
 const bad=makeReviewerContinuationInvoke(async p=>{attempts++;assert.match(JSON.parse(p.user).review_step_control.policy,/SYNTHESIS_EVIDENCE_BOUNDARY/);assert.equal(p.reviewSynthesis,true);return invalid;},[id]);
 await assert.rejects(bad(prompt,structuredClone(ctx)),{code:"REVIEW_SYNTHESIS_FACT_UNSUPPORTED"});assert.equal(attempts,2);
 let correctedCalls=0;const correction=makeReviewerContinuationInvoke(async p=>{if(++correctedCalls===1)return invalid;assert.deepEqual(JSON.parse(p.user).runtime_rejected_review_data_only.invalid_synthesis_facts,invalid.result.claims);return {status:"COMPLETE",result:{verdict:"PASS",decision:"DONE",claims:[]}};},[id]);
 assert.deepEqual((await correction(prompt,structuredClone(ctx))).result.claims,[claim]);assert.equal(correctedCalls,2);
 const good=makeReviewerContinuationInvoke(async()=>({status:"COMPLETE",result:{verdict:"PASS",decision:"DONE",claims:[]}}),[id]);
 const result=await good(prompt,structuredClone(ctx));assert.equal(result.result.verdict,"PASS");assert.deepEqual(result.result.claims,[claim]);
});

test("causal diagnosis intermediate rejection gets one contract-specific correction without accepting invalid evidence",async()=>{
 const calls=[],ctx={previousProgress:{evidence_refs:["E1"]}},prompt={system:"causal evidence contract",user:"original exact evidence"};
 const execute=makeModelStepExecutor({buildPrompt:async()=>prompt,repairIntermediate:true,
  callModel:async(p,c)=>{calls.push(p);assert.equal(c,ctx);return calls.length===1?{status:"CONTINUE",progress:{evidence_refs:["invented"]}}:{status:"CONTINUE",progress:{evidence_refs:["E1"],remaining_work:"check counterexample"}};},
  validateIntermediate:async({progress})=>progress.evidence_refs?.every(x=>x==="E1")&&Boolean(progress.remaining_work),validateFinal:async()=>false});
 const result=await execute(ctx);assert.deepEqual(result.progress,{evidence_refs:["E1"],remaining_work:"check counterexample"});
 assert.equal(calls.length,2);assert.equal(calls[1].user,prompt.user);assert.match(calls[1].system,/INTERMEDIATE_CONTRACT_REJECTED/);
 let n=0;
 const rejected=makeModelStepExecutor({buildPrompt:async()=>prompt,repairIntermediate:true,callModel:async()=>{n++;return{status:"CONTINUE",progress:{}};},validateIntermediate:async()=>false,validateFinal:async()=>false});
 await assert.rejects(rejected(ctx),{code:"MODEL_INTERMEDIATE_REJECTED"});assert.equal(n,2);
 n=0;
 const transport=makeModelStepExecutor({buildPrompt:async()=>prompt,repairIntermediate:true,callModel:async()=>{n++;throw Object.assign(Error("upstream"),{code:"COMMAND_GATE_INFERENCE_HTTP"});},validateIntermediate:async()=>false,validateFinal:async()=>false});
 await assert.rejects(transport(ctx),{code:"COMMAND_GATE_INFERENCE_HTTP"});assert.equal(n,1);
});


test("bounded intermediate correction uses the actual rejected step and committed prior work, never retries an unknown effect",async()=>{
 const prior={evidence_refs:["E1"],remaining_work:"second item"},rejected={status:"CONTINUE",progress:{evidence_refs:["invented"],remaining_work:"second item"}},fixed={status:"CONTINUE",progress:{evidence_refs:["E1","E2"],remaining_work:"final review"}};
 const calls=[],ctx={previousProgress:prior,step:2};
 const exec=makeModelStepExecutor({buildPrompt:async()=>({system:"same role contract",user:JSON.stringify({task:"original",previous_progress:prior})}),callModel:async(p,c)=>{calls.push(p);assert.strictEqual(c,ctx);return calls.length===1?rejected:fixed;},validateIntermediate:async({progress,previousProgress})=>{assert.deepEqual(previousProgress,prior);return progress.evidence_refs.every(x=>["E1","E2"].includes(x));},validateFinal:async()=>true,repairIntermediate:true});
 assert.deepEqual(await exec(ctx),fixed);assert.equal(calls.length,2);const u=JSON.parse(calls[1].user);assert.equal(u.task,"original");assert.deepEqual(u.previous_progress,prior);assert.deepEqual(u.runtime_rejected_step_data_only.rejected_step_data_only,rejected);
 let attempts=0;const unknown=makeModelStepExecutor({buildPrompt:async()=>({system:"same",user:"same"}),callModel:async()=>{attempts++;throw Object.assign(Error("unknown"),{outcome_unknown:true});},validateIntermediate:async()=>true,validateFinal:async()=>true,repairIntermediate:true});await assert.rejects(unknown(ctx),/unknown/);assert.equal(attempts,1);
 for(const reason of [null,{}, "", "x".repeat(513)]){const blocked=makeModelStepExecutor({buildPrompt:async()=>({}),callModel:async()=>({status:"BLOCKED",reason}),validateIntermediate:async()=>true,validateFinal:async()=>true});await assert.rejects(blocked(ctx),{code:"MODEL_BLOCKED_REASON_INVALID"});}
});


test("same committed progress triggers one bounded semantic correction and never increments on repeated output",async()=>{
 const prior={evidence_refs:["E1"],remaining_work:"verify second source"},same={status:"CONTINUE",progress:{remaining_work:prior.remaining_work,evidence_refs:["E1"]}},next={status:"CONTINUE",progress:{evidence_refs:["E1","E2"],remaining_work:"review"}};
 for(const corrected of [next,same]){
  const calls=[],ctx={previousProgress:prior,step:2};
  const execute=makeModelStepExecutor({buildPrompt:async()=>({system:"Role",user:JSON.stringify({task:"original",previous_progress:prior})}),callModel:async p=>{calls.push(p);return calls.length===1?same:corrected;},validateIntermediate:async()=>true,validateFinal:async()=>true,repairIntermediate:true});
  if(corrected===same)await assert.rejects(execute(ctx),{code:"NO_SEMANTIC_PROGRESS"});else assert.deepEqual(await execute(ctx),next);
  assert.equal(calls.length,2);assert.match(calls[1].system,/NO_SEMANTIC_PROGRESS/);assert.equal(JSON.parse(calls[1].user).runtime_rejected_step_data_only.reason,"NO_SEMANTIC_PROGRESS");
 }
});


test("legacy no-progress policy preserves one model call while invalid intermediate correction remains enabled",async()=>{
 const prior={evidence_refs:["E1"],remaining_work:"verify second source"},same={status:"CONTINUE",progress:prior};
 for(const invalidFirst of [false,true]){
  const calls=[];
  const execute=makeModelStepExecutor({buildPrompt:async()=>({system:"Role",user:JSON.stringify({task:"original"})}),callModel:async p=>{calls.push(p);return invalidFirst&&calls.length===1?{status:"CONTINUE",progress:{evidence_refs:["BAD"]}}:same;},validateIntermediate:async({progress})=>progress.evidence_refs.every(id=>id==="E1"),validateFinal:async()=>true,repairIntermediate:true,repairStalledProgress:false});
  await assert.rejects(execute({previousProgress:prior,step:2}),{code:"NO_SEMANTIC_PROGRESS"});
  assert.equal(calls.length,invalidFirst?2:1);
  if(invalidFirst)assert.equal(JSON.parse(calls[1].user).runtime_rejected_step_data_only.reason,"MODEL_INTERMEDIATE_REJECTED");
 }
});

test("personal final contract correction keeps original task and committed progress and does not publish rejected results",async()=>{
 const invalid={status:"COMPLETE",result:{evidence_refs:["unregistered"]}},valid={status:"COMPLETE",result:{evidence_refs:["E1"]}};
 const ctx={previousProgress:{evidence_refs:["E1"]},step:2};const calls=[];
 const executor=makeModelStepExecutor({repairFinal:true,buildPrompt:async()=>({system:"trusted phase",user:JSON.stringify({task:"original",previous_progress:ctx.previousProgress})}),callModel:async p=>{calls.push(p);return calls.length===1?invalid:valid;},validateIntermediate:async()=>true,validateFinal:async({result})=>result.evidence_refs.every(id=>id==="E1")});
 assert.deepEqual(await executor(ctx),valid);assert.equal(calls.length,2);assert.match(calls[1].system,/FINAL_CONTRACT_REJECTED/);const input=JSON.parse(calls[1].user);assert.equal(input.task,"original");assert.deepEqual(input.previous_progress,ctx.previousProgress);assert.deepEqual(input.runtime_rejected_step_data_only.rejected_step_data_only,invalid);
 let n=0;const blocked=makeModelStepExecutor({repairFinal:true,buildPrompt:async()=>({system:"same",user:"literal"}),callModel:async()=>{n++;return invalid;},validateIntermediate:async()=>true,validateFinal:async()=>false});await assert.rejects(blocked(ctx),{code:"MODEL_FINAL_REJECTED"});assert.equal(n,2);
});

test("personal shared adapter corrects invalid intermediate outputs for every specialist before commit",async()=>{
 const {continueRoleWorkItem,ROLES}=require("../control/role-work-item/adapter.js");
 for(const role of ROLES){let calls=0;const auth=authority();const result=await continueRoleWorkItem({authority:auth,runId:"run_six",role,workItemId:"item",inputBinding:"bound",repairFinal:true,invokeRole:async prompt=>{calls++;if(calls===2)assert.match(prompt.system,/INTERMEDIATE_CONTRACT_REJECTED/);return calls===1?{status:"CONTINUE",progress:{evidence_refs:["BAD"]}}:{status:"COMPLETE",result:{evidence_refs:["E1"]}};},buildStepPrompt:async()=>({system:"role",user:JSON.stringify({task:"same"})}),validateIntermediate:async({progress})=>progress.evidence_refs.every(id=>id==="E1"),validateRoleResult:async({result})=>result.evidence_refs.every(id=>id==="E1")});assert.equal(calls,2);assert.equal(result.status,"COMPLETE");assert.equal(result.steps,1);assert.equal(result.revision,1);}
});
