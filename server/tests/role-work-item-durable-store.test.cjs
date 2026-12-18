"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {makeRoleWorkItemDurableStore}=require("../control/role-work-item-durable-store.js");
const {continueWorkItem,STATUS}=require("../control/role-work-item-continuation.js");

function authority(){
  let manifest={workflow_input_refs:{}};const records=new Map();
  return {
    durableEnabled:()=>true,
    loadDurable:()=>({manifest:structuredClone(manifest)}),
    readDurableRecord:path=>structuredClone(records.get(path)),
    async commitDurable({manifestPatch,immutableRecords}){
      for(const {path,record} of immutableRecords){
        assert.equal(records.has(path),false,"immutable record must be unique");
        records.set(path,structuredClone(record));
      }
      manifest={workflow_input_refs:{...manifest.workflow_input_refs,...manifestPatch.workflow_input_refs}};
    },
    records
  };
}
test("durable adapter commits and restores same work item through manifest",async()=>{
  const auth=authority();
  const opts={runId:"run1",role:"diagnoser",workItemId:"same_A",inputBinding:"sha",
    validateProgress:async({progress})=>progress.step>0,
    validateCompletion:async({result})=>result.ok===true,
    executeStep:async({step})=>step===1?
      {status:STATUS.CONTINUE,progress:{step:1}}:{status:STATUS.COMPLETE,result:{ok:true}}};
  const first=await continueWorkItem({...opts,store:makeRoleWorkItemDurableStore({authority:auth,runId:"run1"})});
  assert.equal(first.status,STATUS.CONTINUE);
  const second=await continueWorkItem({...opts,store:makeRoleWorkItemDurableStore({authority:auth,runId:"run1"})});
  assert.equal(second.status,STATUS.COMPLETE);
  assert.equal(auth.records.size,2);
});
test("seeded direct role result is a durable COMPLETE work item and is idempotent",async()=>{
  const auth=authority(),store=makeRoleWorkItemDurableStore({authority:auth,runId:"run1"});
  const key=JSON.stringify(["run1","code_scout","role_limit_direct"]),result={relevant_files:["a.js"],unknowns:[]};
  const first=await store.seedComplete(key,{inputBinding:"direct-binding",result});
  assert.equal(first.status,"COMPLETE");assert.equal(first.revision,1);assert.equal(first.steps,1);
  const second=await store.seedComplete(key,{inputBinding:"direct-binding",result:{different:true}});
  assert.deepEqual(second,first);
  await assert.rejects(store.seedComplete(key,{inputBinding:"other",result}),{code:"INPUT_BINDING_MISMATCH"});
});
test("two independent roles use distinct durable index entries",async()=>{
  const auth=authority(),store=makeRoleWorkItemDurableStore({authority:auth,runId:"run1"});
  const opts={runId:"run1",workItemId:"A",inputBinding:"sha",store,
    validateProgress:async()=>true,validateCompletion:async()=>true,
    executeStep:async()=>({status:STATUS.CONTINUE,progress:{part:"one"}})};
  await Promise.all([continueWorkItem({...opts,role:"code_scout"}),continueWorkItem({...opts,role:"causal_scout"})]);
  assert.equal(auth.records.size,2);
});
test("reject stale per-item revision",async()=>{
  const auth=authority(),store=makeRoleWorkItemDurableStore({authority:auth,runId:"run1"});
  const key=JSON.stringify(["run1","diagnoser","A"]);
  const first={schema:"role-work-item-continuation/v1",key,input_binding:"sha",revision:1,steps:1,status:"CONTINUE",progress:{x:1},result:null};
  await store.commit(key,0,first);
  await assert.rejects(store.commit(key,0,{...first,revision:1}),{code:"STALE_WORK_ITEM_REVISION"});
});

 test("graph guarded step can resume only after exact committed CONTINUE; lost next invocation stays unknown",async()=>{
 const auth=authority(),runId="run1",role="diagnoser",workItemId="A",inputBinding="bound",key=JSON.stringify([runId,role,workItemId]);const store=makeRoleWorkItemDurableStore({authority:auth,runId});let calls=0;
 const opts={runId,role,workItemId,inputBinding,store,guardStepDispatch:true,validateProgress:async()=>true,validateCompletion:async()=>true,executeStep:async({step})=>{calls++;if(step===1)return {status:"CONTINUE",progress:{completed:1}};throw Object.assign(Error("AI_CORE_TIMEOUT"),{outcome_unknown:true});}};
 const first=await continueWorkItem(opts);assert.equal(await store.canResume(key,first),true);assert.equal(calls,1);
 await assert.rejects(continueWorkItem(opts),/AI_CORE_TIMEOUT/);assert.equal(await store.canResume(key,first),false);await assert.rejects(continueWorkItem(opts),e=>e.code==="ROLE_STEP_OUTCOME_UNKNOWN"&&e.outcome_unknown===true);assert.equal(calls,2);
 const unguarded=makeRoleWorkItemDurableStore({authority:authority(),runId});assert.equal(await unguarded.canResume(key,first),false);
});

test("lost committed work-item acknowledgement returns exact CONTINUE and COMPLETE without replay",async()=>{const auth=authority(),commit=auth.commitDurable.bind(auth);let loss=0,calls=0;auth.commitDurable=async args=>{await commit(args);if(args.immutableRecords[0].record.schema==="role-work-item-continuation/v1"){loss++;throw Object.assign(Error("AI_CORE_TIMEOUT"),{outcome_unknown:true});}};const opts={runId:"run1",role:"diagnoser",workItemId:"A",inputBinding:"bound",store:makeRoleWorkItemDurableStore({authority:auth,runId:"run1"}),guardStepDispatch:true,validateProgress:async()=>true,validateCompletion:async()=>true,executeStep:async({step})=>{calls++;return step===1?{status:"CONTINUE",progress:{x:1}}:{status:"COMPLETE",result:{ok:true}};}};assert.equal((await continueWorkItem(opts)).status,"CONTINUE");assert.equal((await continueWorkItem(opts)).status,"COMPLETE");assert.equal((await continueWorkItem(opts)).status,"COMPLETE");assert.equal(calls,2);assert.equal(loss,2);});
