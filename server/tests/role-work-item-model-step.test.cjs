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
    calls.push(prompt.system);
    if(calls.length===1)throw Object.assign(Error("limit"),{code:"AI_CORE_OUTPUT_TRUNCATED"});
    if(calls.length===2)return {status:"CONTINUE",progress:{completed_claims:[a],evidence_refs:[ids[0]],remaining_work:"second check"}};
    return {status:"COMPLETE",result:{verdict:"FAIL",decision:"DONE",claims:[b]}};
  },ids);
  const progress=await invoke({system:"review",user:"original task"},{previousProgress:{}});
  assert.equal(progress.status,"CONTINUE");
  assert.notEqual(calls[0],calls[1]);assert.match(calls[1],/OUTPUT_LIMIT_RECOVERY/);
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
test("explicit large-artifact mode does not discard a validated result at 8KiB",async()=>{
 const result={text:"x".repeat(16000),verified:true};
 const executeStep=makeModelStepExecutor({buildPrompt:async()=>({}),callModel:async()=>({status:"COMPLETE",result}),validateIntermediate:async()=>true,validateFinal:async()=>true,maxStepResponseBytes:null});
 const auth=authority();
 const final=await continueWorkItem({runId:"big",role:"local_reviewer",workItemId:"large-review",inputBinding:"hash",store:makeRoleWorkItemDurableStore({authority:auth,runId:"big"}),executeStep,validateProgress:async()=>true,validateCompletion:async({result})=>result.verified===true,maxProgressBytes:null});
 assert.deepEqual(final.result,result);
});
