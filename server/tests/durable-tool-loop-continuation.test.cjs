"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {RepoPolicy}=require("../repo-policy.js");
const {RunAuthority}=require("../run-authority.js");
const {createReadOnlyToolRuntime}=require("../control/read-only-tool-runtime.js");
const {createProgressController}=require("../control/progress-controller.js");
const {runRoleWithReadOnlyTools}=require("../control/tool-loop.js");
const {createDurableToolEffectHooks}=require("../control/durable-tool-effects.js");
const {contentHash}=require("../../orchestrator/durable-contracts.js");

class FakeDurableIo{
  constructor(){this.records=new Map();}
  readRecord(key,{expectedSchema=null,allowMissing=false}={}){if(!this.records.has(key)){if(allowMissing)return null;throw new Error(`MISSING:${key}`);}const value=structuredClone(this.records.get(key));if(expectedSchema&&value.schema!==expectedSchema)throw new Error(`SCHEMA:${key}:${value.schema}`);return value;}
  writeImmutableRecord(key,record){if(this.records.has(key)){const prior=JSON.stringify(this.records.get(key)),next=JSON.stringify(record);if(prior!==next)throw new Error(`IMMUTABLE_CONFLICT:${key}`);return;}this.records.set(key,structuredClone(record));}
  replaceRecord(key,record){this.records.set(key,structuredClone(record));}
}

function fixture(){
  const workspace=fs.mkdtempSync(path.join(os.tmpdir(),"debugai-continuation-"));
  const repo=path.join(workspace,"repo");fs.mkdirSync(repo);
  fs.writeFileSync(path.join(repo,"a.js"),'function alpha(){ return 1; }\nmodule.exports={alpha};\n');
  fs.writeFileSync(path.join(repo,"package.json"),JSON.stringify({packageManager:"npm@10.9.2",scripts:{test:"node --test"}}));
  return {workspace,repo,cleanup:()=>fs.rmSync(workspace,{recursive:true,force:true})};
}

test("progress controller restores evidence/work/effect identities and no-progress count",()=>{
  const first=createProgressController({maxNoProgressRounds:1});
  first.observe({evidenceIds:["E1"],completedWorkIds:["researcher.A"],completedEffectIds:["effect_A"]});
  first.observe({evidenceIds:["E1"],completedWorkIds:["researcher.A"],completedEffectIds:["effect_A"]});
  const saved=first.snapshot();
  assert.equal(saved.no_progress_rounds,1);

  const restored=createProgressController({maxNoProgressRounds:1,initialState:saved});
  const stop=restored.observe({evidenceIds:["E1"],completedWorkIds:["researcher.A"],completedEffectIds:["effect_A"]});
  assert.equal(stop.progress_delta,0);
  assert.equal(stop.stop,true);
  assert.equal(stop.decision,"HANDOFF_OR_INSUFFICIENT_EVIDENCE");
  assert.deepEqual(restored.snapshot().seen_evidence_ids,["E1"]);
  assert.deepEqual(restored.snapshot().completed_work_ids,["researcher.A"]);
  assert.deepEqual(restored.snapshot().completed_effect_ids,["effect_A"]);
});

test("tool loop resumes from committed continuation and reuses a prior tool result without redispatch",async()=>{
  const f=fixture();try{
    const baseRuntime=createReadOnlyToolRuntime({repo:f.repo,repoPolicy:new RepoPolicy({workspaceRoot:f.workspace})});
    let executeCount=0;
    const runtime={availableTools:baseRuntime.availableTools,execute:async input=>{executeCount++;return await baseRuntime.execute(input);}};
    let capturedState=null,capturedResult=null,calls=0;
    const aiCore1={call:async()=>{
      calls++;
      if(calls===1)return{content:JSON.stringify({tool_requests:[{tool:"source.read",arguments:{path:"a.js"},reason:"inspect"}]})};
      throw new Error("SIMULATED_PROCESS_CRASH");
    }};
    await assert.rejects(()=>runRoleWithReadOnlyTools({
      aiCore:aiCore1,role:"code_scout",user:"inspect alpha",toolRuntime:runtime,maxToolRounds:2,maxToolCalls:4,
      durableHooks:{
        onToolResult:async({result})=>{capturedResult=result;return{effect_id:"effect_A",completed_work_id:"researcher.A"};},
        onRoundCommitted:async({continuationState})=>{capturedState=continuationState;},
      },
    }),/SIMULATED_PROCESS_CRASH/);

    assert.equal(executeCount,1);
    assert.ok(capturedState);
    assert.equal(capturedState.rounds_completed,1);
    assert.equal(capturedState.total_calls,1);
    assert.ok(capturedState.seen_tool_fingerprints.length===1);

    let resumedCalls=0,reuseCount=0;
    const aiCore2={call:async()=>{
      resumedCalls++;
      if(resumedCalls===1)return{content:JSON.stringify({tool_requests:[{tool:"source.read",arguments:{path:"a.js"},reason:"resume"}]})};
      return{content:JSON.stringify({claims:[{type:"FACT",text:"alpha exists",evidence_refs:[capturedResult.evidence_id]}],decision:"HANDOFF"})};
    }};
    const out=await runRoleWithReadOnlyTools({
      aiCore:aiCore2,role:"code_scout",user:"inspect alpha",toolRuntime:runtime,maxToolRounds:2,maxToolCalls:4,
      continuationState:capturedState,strictEvidenceRefs:true,
      durableHooks:{
        reuseToolResult:async()=>{reuseCount++;return{reused:true,result:capturedResult,effect_id:"effect_A",completed_work_id:"researcher.A"};},
      },
    });
    assert.equal(reuseCount,1);
    assert.equal(executeCount,1);
    assert.equal(out.tool_loop.total_calls,1);
    assert.equal(out.tool_loop.parse_status,"FINAL");
    assert.equal(out.tool_loop.continuation_state.completed_effect_ids.includes("effect_A"),true);
  }finally{f.cleanup();}
});

test("real durable effect hooks prevent redispatch across a fresh Tool Loop attempt",async()=>{
  const f=fixture();try{
    const io=new FakeDurableIo();
    const authority=new RunAuthority({runtimeRoot:f.workspace,durableIo:io});
    const run=authority.start({rawRequest:"inspect alpha",repo:f.repo,projectId:"P"});
    await authority.initializeDurable(run);
    const baseRuntime=createReadOnlyToolRuntime({repo:f.repo,repoPolicy:new RepoPolicy({workspaceRoot:f.workspace})});
    let executeCount=0;
    const runtime={availableTools:baseRuntime.availableTools,execute:async input=>{executeCount++;return await baseRuntime.execute(input);}};
    const shared={authority,runId:run.run_id,roleExecutionId:"rex_tool_loop",workUnitId:"researcher.E",inputBindingDigest:contentHash({fixture:"same-input"}),repoSnapshotId:"snapshot_tool_loop"};
    let calls1=0;
    const aiCore1={call:async()=>{calls1++;if(calls1===1)return{content:JSON.stringify({tool_requests:[{tool:"source.read",arguments:{path:"a.js"},reason:"inspect"}]})};throw new Error("SIMULATED_PROCESS_CRASH");}};
    await assert.rejects(()=>runRoleWithReadOnlyTools({aiCore:aiCore1,role:"code_scout",user:"inspect alpha",toolRuntime:runtime,maxToolRounds:2,maxToolCalls:4,durableHooks:createDurableToolEffectHooks({...shared,attemptId:"att_1"})}),/SIMULATED_PROCESS_CRASH/);
    assert.equal(executeCount,1);

    let calls2=0;
    const aiCore2={call:async()=>{calls2++;if(calls2===1)return{content:JSON.stringify({tool_requests:[{tool:"source.read",arguments:{path:"a.js"},reason:"resume"}]})};const result=await baseRuntime.execute({role:"code_scout",selectedSkillIds:["code-scout-source-inspection"],tool:"source.read",arguments:{path:"a.js"}}).catch(()=>null);return{content:JSON.stringify({claims:[],decision:"HANDOFF",note:result?"reused":"done"})};}};
    const out=await runRoleWithReadOnlyTools({aiCore:aiCore2,role:"code_scout",user:"inspect alpha",toolRuntime:runtime,maxToolRounds:2,maxToolCalls:4,durableHooks:createDurableToolEffectHooks({...shared,attemptId:"att_2"})});
    assert.equal(executeCount,1);
    assert.equal(out.tool_loop.observations[0].results[0].reused,true);
    assert.ok(out.tool_loop.continuation_state.completed_effect_ids.length>=1);
  }finally{f.cleanup();}
});

test("personal reviewer output boundary reuses exact committed read-only tool result and reads missing evidence",async()=>{
 const f=fixture();try{
 const {makeEvidenceRecord}=require("../control/evidence-registry.js");const recs=[makeEvidenceRecord("LOCAL_RUNTIME",{status:"FAIL"}),makeEvidenceRecord("LOCAL_RUNTIME",{status:"PASS"})],ids=recs.map(x=>x.evidence_id);
 const base=createReadOnlyToolRuntime({repo:f.repo,repoPolicy:new RepoPolicy({workspaceRoot:f.workspace})});let executed=0,n=0,captured=null;
 const runtime={...base,execute:async input=>{executed++;return base.execute(input);}};
 const shared={role:"local_reviewer",user:JSON.stringify({verification_evidence:recs}),toolRuntime:runtime,baseEvidenceIds:ids,registeredEvidence:recs,strictEvidenceRefs:true};
 const request=id=>({tool:"evidence.read",arguments:{evidence_id:id},reason:"inspect evidence"});
 const aiCore1={active_role_profile:"PERSONAL_DEVELOPMENT",call:async()=>{if(++n===1)return{content:JSON.stringify({tool_requests:[request(ids[0])]})};throw Object.assign(Error("limit"),{code:"AI_CORE_OUTPUT_TRUNCATED"});}};
 try{await runRoleWithReadOnlyTools({...shared,aiCore:aiCore1});assert.fail("expected output limit");}catch(error){assert.equal(error.code,"AI_CORE_OUTPUT_TRUNCATED");captured=error.roleContinuationState;}
 assert.equal(executed,1);assert.ok(captured.observations[0].results[0].request_fingerprint);
 let m=0;const aiCore2={active_role_profile:"PERSONAL_DEVELOPMENT",call:async()=>++m===1?{content:JSON.stringify({tool_requests:[request(ids[0]),request(ids[1])]})}:{content:JSON.stringify({verdict:"FAIL",decision:"DONE",claims:[{type:"FACT",statement:"Recorded failure",evidence_refs:[ids[0]]}]})}};
 const result=await runRoleWithReadOnlyTools({...shared,aiCore:aiCore2,continuationState:captured});
 assert.equal(executed,2);assert.equal(result.tool_loop.total_calls,2);assert.equal(result.tool_loop.observations[1].results[0].reused,true);assert.equal(result.tool_loop.observations[1].results[1].reused,false);assert.equal(result.validated_output.verdict,"FAIL");
 }finally{f.cleanup();}
});


test("personal reviewer continues across three-round and eight-call windows without replay or losing evidence",async()=>{
 const f=fixture();try{
 const {makeEvidenceRecord}=require("../control/evidence-registry.js");
 const recs=Array.from({length:11},(_,i)=>makeEvidenceRecord("LOCAL_RUNTIME",{index:i,status:"FAIL"})),ids=recs.map(x=>x.evidence_id);
 const base=createReadOnlyToolRuntime({repo:f.repo,repoPolicy:new RepoPolicy({workspaceRoot:f.workspace})});let executed=0,turn=0,committed=null,state=null,boundaries=0;
 const runtime={...base,execute:async input=>{executed++;return base.execute(input);}};
 const request=id=>({tool:"evidence.read",arguments:{evidence_id:id},reason:"inspect evidence"});
 const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",call:async()=>{if(turn<11){const count=turn===6?2:3;const next=ids.slice(turn,turn+count);turn+=next.length;return {content:JSON.stringify({tool_requests:next.map(request)})};}return {content:JSON.stringify({verdict:"FAIL",decision:"DONE",claims:[{type:"FACT",statement:"Recorded failure",evidence_refs:[ids[0],ids[10]]}]})};}};
 const shared={aiCore,role:"local_reviewer",user:JSON.stringify({verification_evidence:recs}),toolRuntime:runtime,baseEvidenceIds:ids,registeredEvidence:recs,strictEvidenceRefs:true,allowWindowContinuation:true,maxToolRounds:3,maxToolCalls:8,durableHooks:{onRoundCommitted:async({continuationState})=>{committed=structuredClone(continuationState);}}};
 let result;for(let i=0;i<5;i++){try{result=await runRoleWithReadOnlyTools({...shared,continuationState:state});break;}catch(error){assert.equal(error.code,"ROLE_TOOL_WINDOW_CONTINUE");assert.deepEqual(error.roleContinuationState,committed);assert.equal(committed.total_calls,8);state=structuredClone(committed);boundaries++;}}
 assert.ok(result);assert.equal(boundaries,1);assert.equal(executed,11);assert.equal(result.tool_loop.total_calls,11);assert.equal(result.tool_loop.observations.length,4);assert.equal(result.validated_output.verdict,"FAIL");assert.equal(result.tool_loop.tool_evidence_ids.length,11);
 }finally{f.cleanup();}
});


test("original task remains the skill eligibility input through tool observations and resumed turns",async()=>{
 const f=fixture();try{
  const {compileInvocation}=require("../control/invocation-compiler.js");
  const base=createReadOnlyToolRuntime({repo:f.repo,repoPolicy:new RepoPolicy({workspaceRoot:f.workspace})});
  const original="Inspect Python compatibility and a.js before reviewing",seen=[];
  const aiCore={call:async(role,p)=>{
   seen.push(p);const compiled=compileInvocation(role,{task:p.user,skillTask:p.skillTask,extraSystem:p.system,selectedSkillIds:p.selectedSkillIds});
   assert.ok(compiled.selected_skill_ids.includes("python-edge-semantics"));
   if(seen.length===1)return {content:JSON.stringify({tool_requests:[{tool:"source.read",arguments:{path:"a.js"},reason:"inspect source"}]})};
   return {content:JSON.stringify({verdict:"INSUFFICIENT_EVIDENCE",decision:"INSUFFICIENT_EVIDENCE",claims:[]})};
  }};
  const out=await runRoleWithReadOnlyTools({aiCore,role:"local_reviewer",system:"REVIEW_PHASE=READ_ONLY_DELIVERABLE\nInspect",user:original,toolRuntime:base,maxToolRounds:2,maxToolCalls:4});
  assert.equal(seen.length,2);assert.ok(seen.every(p=>p.skillTask===original));assert.deepEqual(seen[0].selectedSkillIds,seen[1].selectedSkillIds);assert.equal(out.tool_loop.total_calls,1);
 }finally{f.cleanup();}
});

test("bounded tool rounds retain an unexecuted request tail and drain it before another inference",async()=>{
 const f=fixture();try{
 const paths=["a.js","b.js","c.js","d.js"];for(const name of paths.slice(1))fs.writeFileSync(path.join(f.repo,name),"module.exports="+JSON.stringify(name)+";\n");
 const base=createReadOnlyToolRuntime({repo:f.repo,repoPolicy:new RepoPolicy({workspaceRoot:f.workspace})});
 const executed=[];let calls=0,committed=null,state=null;
 const runtime={...base,execute:async input=>{executed.push(input.arguments.path);return base.execute(input);}};
 const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",call:async()=>{calls++;return {content:JSON.stringify(calls===1?{tool_requests:paths.map(path=>({tool:"source.read",arguments:{path},reason:"inspect source"}))}:{research_status:"INSUFFICIENT_EVIDENCE",answer:"UNKNOWN",evidence_refs:[],rejected_source_refs:[],contradictions:[],bound_version:null})};}};
 const shared={aiCore,role:"researcher",user:"Inspect the evidence",toolRuntime:runtime,allowWindowContinuation:true,maxToolRounds:1,maxToolCalls:8,durableHooks:{onRoundCommitted:async({continuationState})=>{committed=structuredClone(continuationState);}}};
 await assert.rejects(()=>runRoleWithReadOnlyTools(shared),error=>{assert.equal(error.code,"ROLE_TOOL_WINDOW_CONTINUE");state=structuredClone(error.roleContinuationState);assert.deepEqual(state,committed);return true;});
 assert.deepEqual(executed,paths.slice(0,3));assert.equal(state.pending_tool_requests.length,1);assert.equal(calls,1);
 await assert.rejects(()=>runRoleWithReadOnlyTools({...shared,continuationState:state}),error=>{assert.equal(error.code,"ROLE_TOOL_WINDOW_CONTINUE");state=structuredClone(error.roleContinuationState);return true;});
 assert.deepEqual(executed,paths);assert.equal(calls,1);assert.equal(state.pending_tool_requests,undefined);
 const out=await runRoleWithReadOnlyTools({...shared,continuationState:state});assert.equal(out.tool_loop.total_calls,4);assert.equal(calls,2);assert.deepEqual(executed,paths);
 }finally{f.cleanup();}
});

 test("bound Patch Engineer work drains pending read-only requests before generating a candidate",async()=>{
 const f=fixture();try{
  const paths=["a.js","b.js","c.js","d.js"];for(const file of paths.slice(1))fs.writeFileSync(path.join(f.repo,file),"module.exports=1;\n");
  const base=createReadOnlyToolRuntime({repo:f.repo,repoPolicy:new RepoPolicy({workspaceRoot:f.workspace})});const executed=[];let calls=0,state=null;
  const runtime={...base,execute:async input=>{executed.push(input.arguments.path);return base.execute(input);}};
  const candidate={operations:[{type:"create",path:"new.js",content:"module.exports=1;\n"}],summary:"Create requested module"};
  const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",call:async()=>({content:JSON.stringify(++calls===1?{tool_requests:paths.map(path=>({tool:"source.read",arguments:{path},reason:"inspect caller"}))}:candidate)})};
  const shared={aiCore,role:"patch_engineer",user:"Read the caller and create new.js",system:"CANDIDATE_PHASE=DEVELOPMENT_PLAN",toolRuntime:runtime,allowWindowContinuation:true,maxToolRounds:1,maxToolCalls:8,durableHooks:{onRoundCommitted:async()=>{}}};
  for(let i=0;i<2;i++){await assert.rejects(()=>runRoleWithReadOnlyTools({...shared,continuationState:state}),error=>{assert.equal(error.code,"ROLE_TOOL_WINDOW_CONTINUE");state=structuredClone(error.roleContinuationState);return true;});assert.equal(calls,1);}
  assert.deepEqual(executed,paths);assert.equal(state.pending_tool_requests,undefined);
  const result=await runRoleWithReadOnlyTools({...shared,continuationState:state});assert.deepEqual(result.validated_output.operations,candidate.operations);assert.equal(result.tool_loop.total_calls,4);assert.equal(calls,2);assert.equal(fs.existsSync(path.join(f.repo,"new.js")),false);
 }finally{f.cleanup();}
});

test("inadmissible tool in a deferred batch is rejected before any acquisition or durable queue commit",async()=>{
 const f=fixture();try{
  const base=createReadOnlyToolRuntime({repo:f.repo,repoPolicy:new RepoPolicy({workspaceRoot:f.workspace})});let executed=0,committed=0;
  const runtime={...base,execute:async input=>{executed++;return base.execute(input);}};
  const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",call:async()=>({content:JSON.stringify({tool_requests:[...Array.from({length:3},()=>({tool:"source.read",arguments:{path:"a.js"},reason:"inspect"})),{tool:"patch.apply",arguments:{},reason:"apply"}]})})};
  await assert.rejects(()=>runRoleWithReadOnlyTools({aiCore,role:"patch_engineer",user:"Inspect a.js",system:"CANDIDATE_PHASE=DEVELOPMENT_PLAN",toolRuntime:runtime,allowWindowContinuation:true,durableHooks:{onRoundCommitted:async()=>{committed++;}}}),/ROLE_TOOL_REQUEST_NOT_ADMITTED:patch_engineer:patch.apply/);
  assert.equal(executed,0);assert.equal(committed,0);
 }finally{f.cleanup();}
});
