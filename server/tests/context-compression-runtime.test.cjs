"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {makeToolResult}=require("../control/read-only-tool-runtime.js");
const {runRoleWithReadOnlyTools}=require("../control/tool-loop.js");

function observation(result,round=0){return{round,results:[{request:{tool:"source.read",reason:"fixture"},result,reused:false}]};}
function promptView(user){
  const marker="RUNTIME_TOOL_OBSERVATIONS_DATA_ONLY=";
  const at=String(user||"").indexOf(marker);
  assert.ok(at>=0,"tool observation marker must be present");
  return JSON.parse(String(user).slice(at+marker.length));
}

test("tool loop applies measured 85 percent context pressure to the next working-context prompt",async()=>{
  const historical=[];
  for(let i=1;i<=6;i++)historical.push(makeToolResult("source.read",{path:`src/old-${i}.js`,content:`old-${i}`}));
  const continuationState={
    rounds_completed:0,
    total_calls:0,
    observations:historical.map((result,index)=>observation(result,index+1)),
    seen_tool_fingerprints:[],
    progress:null,
    completed_work_ids:[],
    completed_effect_ids:[]
  };
  const calls=[];let latest=null;
  const toolRuntime={
    availableTools:["source.read"],
    execute:async()=>{latest=makeToolResult("source.read",{path:"src/latest.js",content:"latest"});return latest;}
  };
  const aiCore={
    runtime_context_tokens:10000,
    call:async(role,opts)=>{
      calls.push({role,...opts});
      if(calls.length===1){
        const before=promptView(opts.user);
        assert.equal(before.evidence_window.items.length,6);
        return{
          content:JSON.stringify({tool_requests:[{tool:"source.read",arguments:{path:"src/latest.js"},reason:"inspect latest"}]}),
          telemetry:{prompt_tokens:8500},
          control_plane:{runtime_context_tokens:10000,selected_skill_ids:["failure-scope-reduction"]}
        };
      }
      const after=promptView(opts.user);
      assert.equal(after.evidence_window.items.length,5);
      assert.equal(after.compressed_history.historical_total,2);
      assert.ok(after.evidence_window.items.some(item=>item.parent_evidence_id===latest.evidence_id));
      assert.ok(after.compressed_history.retained_refs.some(item=>item.evidence_id===historical[0].evidence_id));
      return{
        content:JSON.stringify({claims:[{type:"FACT",text:"latest evidence inspected",evidence_refs:[latest.evidence_id]}],decision:"HANDOFF"}),
        telemetry:{prompt_tokens:4000},
        control_plane:{runtime_context_tokens:10000,selected_skill_ids:["failure-scope-reduction"]}
      };
    }
  };
  const out=await runRoleWithReadOnlyTools({aiCore,role:"code_scout",system:"Code Scout JSON only",user:'{"failure":"alpha"}',toolRuntime,continuationState});
  assert.equal(calls.length,2);
  assert.equal(out.tool_loop.parse_status,"FINAL");
  assert.equal(out.tool_loop.observations.length,7);
});

function capacityError(overrides={}){
  return Object.assign(Error("local capacity admission"),{code:"AI_CORE_HTTP",meta:{status:422,dispatch_mode:"model_gates",upstream_reported_code:"LOCAL_CHAT_CONTEXT_INSUFFICIENT",upstream_token_budget:{context_tokens:8192,input_tokens:8000,requested_max_tokens:8192,effective_max_tokens:0},...overrides}});
}
function capacityFixture(count=8){
  const history=Array.from({length:count},(_,i)=>makeToolResult("source.read",{path:`src/old-${i}.js`,content:"fixture "+String(i)+"x".repeat(900)}));
  const continuationState={rounds_completed:0,total_calls:0,observations:history.map((r,i)=>observation(r,i+1)),seen_tool_fingerprints:[],progress:null,completed_work_ids:[],completed_effect_ids:[]};
  return {history,continuationState};
}
test("measured local refusal retries a smaller prompt once without replaying tool work",async()=>{
  const {history,continuationState}=capacityFixture();const calls=[];
  const aiCore={call:async(role,opts)=>{
    calls.push(opts);
    if(calls.length===1)throw capacityError();
    assert.equal(promptView(opts.user).evidence_window.items.length,5);
    assert.ok(Buffer.byteLength(opts.user)<Buffer.byteLength(calls[0].user));
    assert.equal(opts.deadlineAt,calls[0].deadlineAt);
    assert.equal(opts.system,calls[0].system);
    return {content:JSON.stringify({claims:[{type:"FACT",text:"fixture inspected",evidence_refs:[history.at(-1).evidence_id]}],decision:"HANDOFF"})};
  }};
  const out=await runRoleWithReadOnlyTools({aiCore,role:"code_scout",system:"Code Scout JSON only",user:'{"failure":"alpha"}',toolRuntime:{availableTools:["source.read"],execute:async()=>assert.fail("no tool replay")},continuationState});
  assert.equal(calls.length,2);assert.equal(out.tool_loop.observations.length,8);assert.equal(out.tool_loop.telemetry.llm_calls,2);
});
test("capacity retry never replays unclassified, invalid, unchanged or repeated refusals",async()=>{
  for(const [count,error,expected] of [[8,capacityError({status:400}),1],[8,capacityError({upstream_token_budget:{context_tokens:8192}}),1],[5,capacityError(),1],[8,capacityError(),2]]){
    const {continuationState}=capacityFixture(count);let calls=0;
    await assert.rejects(()=>runRoleWithReadOnlyTools({aiCore:{call:async()=>{calls++;throw error;}},role:"code_scout",system:"Code Scout JSON only",user:'{"failure":"alpha"}',toolRuntime:{availableTools:["source.read"],execute:async()=>assert.fail("no tool replay")},continuationState}),e=>e===error);
    assert.equal(calls,expected);
  }
});

test("exact positive partial Core refusal enters existing one-shot smaller evidence window; never replays tools",async()=>{
  const {history,continuationState}=capacityFixture(), calls=[];
  const budget={context_tokens:8192,input_tokens:3000,requested_max_tokens:7000,effective_max_tokens:5160};
  const error=capacityError({upstream_token_budget:budget});
  const {validateReportedTokenBudget}=require("../adapters/chat-model-gate.js");
  assert.deepEqual(validateReportedTokenBudget(budget,"LOCAL_CHAT_CONTEXT_INSUFFICIENT"),budget);
  const aiCore={call:async(role,opts)=>{
    calls.push(opts);
    if(calls.length===1)throw error;
    assert.ok(Buffer.byteLength(opts.user)<Buffer.byteLength(calls[0].user));
    assert.equal(opts.deadlineAt,calls[0].deadlineAt);
    assert.equal(opts.system,calls[0].system);
    return {content:JSON.stringify({claims:[{type:"FACT",text:"fixture inspected",evidence_refs:[history.at(-1).evidence_id]}],decision:"HANDOFF"})};
  }};
  const out=await runRoleWithReadOnlyTools({aiCore,role:"code_scout",system:"Code Scout JSON only",user:'{"failure":"alpha"}',toolRuntime:{availableTools:["source.read"],execute:async()=>assert.fail("no tool replay")},continuationState});
  assert.equal(calls.length,2);assert.equal(out.tool_loop.observations.length,8);
  for(const bad of [{...budget,effective_max_tokens:0},{...budget,effective_max_tokens:5159},{...budget,effective_max_tokens:5161},{...budget,requested_max_tokens:512,effective_max_tokens:512},{...budget,input_tokens:100}])
    assert.equal(validateReportedTokenBudget(bad,"LOCAL_CHAT_CONTEXT_INSUFFICIENT"),null);
  for(const overrides of [{outcome_unknown:true},{status:400}]){
    const uncertain=capacityError({upstream_token_budget:budget,...overrides});
    const {continuationState:state}=capacityFixture();let attempted=0;
    await assert.rejects(()=>runRoleWithReadOnlyTools({aiCore:{call:async()=>{attempted++;throw uncertain;}},role:"code_scout",system:"Code Scout JSON only",user:'{"failure":"alpha"}',toolRuntime:{availableTools:["source.read"],execute:async()=>assert.fail("no tool replay")},continuationState:state}),e=>e===uncertain);
    assert.equal(attempted,1);
  }
});
