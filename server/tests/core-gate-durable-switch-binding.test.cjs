"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {createWorkflow}=require("../workflow.js");

function authority(){
  let manifest={workflow_input_refs:{}};
  const records=new Map();
  return {
    durableEnabled:()=>true,
    loadDurable:()=>({manifest:structuredClone(manifest)}),
    readDurableRecord:path=>structuredClone(records.get(path)),
    async commitDurable({manifestPatch,immutableRecords}){
      for(const {path,record} of immutableRecords){
        assert.equal(records.has(path),false);
        records.set(path,structuredClone(record));
      }
      manifest={workflow_input_refs:{...manifest.workflow_input_refs,...manifestPatch.workflow_input_refs}};
    }
  };
}

const response=()=>({content:JSON.stringify({status:"CONTINUE",progress:{evidence_refs:[],remaining_work:"required verification is not complete"}})});
const args={runId:"gate-switch-run",workItemId:"same-work",inputBinding:"unchanged-repo-and-task",task:"investigate a real failure",maxStepsPerCall:1};

test("legacy Diagnoser work items preserve the existing bound input across adapter construction",async()=>{
  const auth=authority();let calls=0;
  const model={runtime_route_binding:null,call:async()=>{calls++;return response();}};
  const first=await createWorkflow({authority:auth,aiCore:model}).continueDiagnoserTask(args);
  assert.equal(first.status,"CONTINUE");
  await assert.rejects(
    createWorkflow({authority:auth,aiCore:{call:async()=>{calls++;return response();}}}).continueDiagnoserTask(args),
    e=>e.code==="NO_SEMANTIC_PROGRESS",
    "unchanged legacy identity reuses the original work item instead of silently changing its binding"
  );
  assert.equal(calls,2);
});

test("a new Gate transport identity rejects reused Diagnoser progress BEFORE a different model endpoint is called",async()=>{
  const auth=authority();let calls=0;
  const initial={runtime_route_binding:"old-approved-route",call:async()=>{calls++;return response();}};
  await createWorkflow({authority:auth,aiCore:initial}).continueDiagnoserTask(args);
  assert.equal(calls,1);
  const replacement={runtime_route_binding:"new-approved-route",call:async()=>{calls++;throw Error("SHOULD_NOT_CONTACT_MODEL");}};
  await assert.rejects(
    createWorkflow({authority:auth,aiCore:replacement}).continueDiagnoserTask(args),
    e=>e.code==="INPUT_BINDING_MISMATCH"
  );
  assert.equal(calls,1,"incompatible route must fail before any inference dispatch");
});

test("the generic six-role continuation also rejects a changed Gate route with the original durable owner",async()=>{
  const auth=authority();let calls=0;
  const opts={...args,role:"code_scout",runId:"scout-gate-run"};
  await createWorkflow({authority:auth,aiCore:{runtime_route_binding:"gate-a",call:async()=>{calls++;return response();}}})
    .continueRoleTask(opts);
  await assert.rejects(
    createWorkflow({authority:auth,aiCore:{runtime_route_binding:"gate-b",call:async()=>{calls++;return response();}}})
      .continueRoleTask(opts),
    e=>e.code==="INPUT_BINDING_MISMATCH"
  );
  assert.equal(calls,1);
});

test("all six opt-in Role Work Item callers propagate cancellation to the Core Gate and cannot persist a late Role result",async()=>{
  for(const role of ["code_scout","causal_scout","researcher","diagnoser","patch_engineer","local_reviewer"]){
    const auth=authority(),ctl=new AbortController();let actualSignal=null,calls=0;
    const aiCore={runtime_route_binding:"existing-authorized-route",call:async(_role,options)=>{
      calls++;actualSignal=options.signal;ctl.abort();
      return response(); // upstream delivered late successful bytes after cancel
    }};
    const workflow=createWorkflow({authority:auth,aiCore});
    await assert.rejects(
      workflow.continueRoleTask({...args,runId:"cancel-"+role,role,signal:ctl.signal}),
      e=>e.code==="ROLE_WORK_ITEM_CANCELLED",
      "cancelled "+role+" must not become a durable Work Item"
    );
    assert.equal(actualSignal,ctl.signal,role+" must forward AbortSignal");
    assert.equal(calls,1,role+" must never dispatch a retry");
  }
});

test("dedicated Diagnoser continuation preserves cancellation boundary without forcing generic role semantics",async()=>{
  const auth=authority(),ctl=new AbortController();let forwarded=null,calls=0;
  const aiCore={runtime_route_binding:"existing-authorized-route",call:async(_role,options)=>{
    calls++;forwarded=options.signal;ctl.abort();return response();
  }};
  await assert.rejects(
    createWorkflow({authority:auth,aiCore}).continueDiagnoserTask({...args,runId:"cancel-diagnoser-dedicated",signal:ctl.signal}),
    e=>e.code==="ROLE_WORK_ITEM_CANCELLED"
  );
  assert.equal(forwarded,ctl.signal);
  assert.equal(calls,1);
});

test("durable switched role refuses an unpinned or changed configured route before inference",async()=>{
  const {makeDurableAnalysisInput}=require("../control/durable-workflow-input.js");
  const pin="a".repeat(64);
  for(const stored of [null,pin]){
    const auth=authority(),runId="profile-route-"+(stored?"changed":"missing");
    const made=makeDurableAnalysisInput({runId,rawRequest:args.task,executionProfile:"QWEN_CODER",executionRouteBinding:stored});
    await auth.commitDurable({manifestPatch:{workflow_input_refs:{analysis_input:made.path}},immutableRecords:[{path:made.path,record:made.record}]});
    let calls=0;
    const aiCore={local_role_route_binding:"b".repeat(64),call:async()=>{calls++;return response();},callRoleModel:async()=>{calls++;return response();}};
    await assert.rejects(createWorkflow({authority:auth,aiCore}).continueDiagnoserTask({...args,runId}),stored?/ROLE_EXECUTION_ROUTE_MISMATCH/:/ROLE_EXECUTION_ROUTE_UNPINNED/);
    assert.equal(calls,0);
  }
});


test("retired durable role profile never silently switches its bound physical model",async()=>{
  const {makeDurableAnalysisInput}=require("../control/durable-workflow-input.js");
  const auth=authority(),runId="retired-profile-run";
  const made=makeDurableAnalysisInput({runId,rawRequest:args.task});
  await auth.commitDurable({manifestPatch:{workflow_input_refs:{analysis_input:made.path}},immutableRecords:[{path:made.path,record:made.record}]});
  let calls=0;
  const aiCore={active_role_profile:"QWEN_CODER",local_role_route_binding:"b".repeat(64),call:async()=>{calls++;return response();},callRoleModel:async()=>{calls++;return response();}};
  await assert.rejects(createWorkflow({authority:auth,aiCore}).continueDiagnoserTask({...args,runId}),/LEGACY_ROLE_PROFILE_RETIRED/);
  assert.equal(calls,0);
});
