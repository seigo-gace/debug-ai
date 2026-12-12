"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {continueWorkItem,STATUS}=require("../control/role-work-item-continuation.js");

function store(){
  const records=new Map();
  return {
    records,
    load:async key=>structuredClone(records.get(key)??null),
    commit:async(key,revision,next)=>{
      assert.equal(records.get(key)?.revision??0,revision,"stale writer");
      records.set(key,structuredClone(next));
    }
  };
}
const base=(s,executeStep)=>({
  runId:"r1",role:"diagnoser",workItemId:"investigation.A",inputBinding:"input-sha",
  store:s,executeStep,
  validateProgress:async({progress})=>Number.isInteger(progress.completed),
  validateCompletion:async({result})=>result?.verified===true
});
test("same work item resumes across invocations, then advances only on verified complete",async()=>{
  const s=store();const seen=[];
  const exec=async({step,previousProgress})=>{
    seen.push({step,previousProgress});
    return step<3?{status:STATUS.CONTINUE,progress:{completed:step}}:
      {status:STATUS.COMPLETE,result:{verified:true}};
  };
  const run=()=>continueWorkItem(base(s,exec));
  assert.equal((await run()).status,STATUS.CONTINUE);
  assert.equal((await run()).status,STATUS.CONTINUE);
  const final=await run();assert.equal(final.status,STATUS.COMPLETE);
  assert.deepEqual(seen.map(x=>x.previousProgress),[{}, {completed:1},{completed:2}]);
  assert.equal((await run()).steps,3);
  assert.equal(seen.length,3,"completed item must never replay");
});
test("independent role work items never share progress",async()=>{
  const s=store();const exec=async({previousProgress})=>({status:STATUS.CONTINUE,progress:{completed:(previousProgress.completed||0)+1}});
  const a=base(s,exec),b={...base(s,exec),role:"causal_scout"};
  const [ar,br]=await Promise.all([continueWorkItem(a),continueWorkItem(b)]);
  assert.equal(ar.steps,1);assert.equal(br.steps,1);assert.equal(s.records.size,2);
});
test("reject cross-input resume",async()=>{
  const s=store();const a=base(s,async()=>({status:STATUS.CONTINUE,progress:{completed:1}}));
  await continueWorkItem(a);
  await assert.rejects(continueWorkItem({...a,inputBinding:"changed"}),{code:"INPUT_BINDING_MISMATCH"});
});
test("reject unverified completion and preserve unfinished state",async()=>{
  const s=store();const a=base(s,async()=>({status:STATUS.COMPLETE,result:{verified:false}}));
  await assert.rejects(continueWorkItem(a),{code:"COMPLETION_NOT_VALIDATED"});
  assert.equal(s.records.size,0);
});
test("fail closed on no progress and bounded budget",async()=>{
  const s=store();const a=base(s,async({previousProgress})=>({status:STATUS.CONTINUE,progress:{completed:previousProgress.completed??0}}));
  await continueWorkItem(a);
  await assert.rejects(continueWorkItem(a),{code:"NO_SEMANTIC_PROGRESS"});
  const b=base(store(),async({step})=>({status:STATUS.CONTINUE,progress:{completed:step}}));
  const first=await continueWorkItem({...b,maxTotalSteps:1});
  assert.equal(first.status,STATUS.CONTINUE);
  const blocked=await continueWorkItem({...b,maxTotalSteps:1});
  assert.equal(blocked.status,STATUS.BLOCKED);
  assert.equal(blocked.reason,"TOTAL_STEP_BUDGET_EXHAUSTED");
});
test("persisted state survives store adapter reconstruction",async()=>{
  const s=store();const exec=async({step})=>step===1?{status:STATUS.CONTINUE,progress:{completed:1}}:{status:STATUS.COMPLETE,result:{verified:true}};
  await continueWorkItem(base(s,exec));
  const restored={load:s.load,commit:s.commit};
  const final=await continueWorkItem(base(restored,exec));assert.equal(final.status,STATUS.COMPLETE);
});
test("invalid store and oversized progress refuse execution",async()=>{
  const s=store(),a=base(s,async()=>({status:STATUS.CONTINUE,progress:{completed:1,data:"x".repeat(100)}}));
  await assert.rejects(continueWorkItem({...a,maxProgressBytes:32}),{code:"PROGRESS_TOO_LARGE"});
  await assert.rejects(continueWorkItem({...a,store:{}}),{code:"DURABLE_STORE_REQUIRED"});
});

test("reject corrupted or unverifiable restored final checkpoint",async()=>{
  const s=store();const exec=async()=>({status:STATUS.COMPLETE,result:{verified:true}});
  const args=base(s,exec);
  const completed=await continueWorkItem(args);
  assert.equal(completed.status,STATUS.COMPLETE);
  await assert.rejects(continueWorkItem({...args,validateCompletion:async()=>false}),{code:"RESTORED_COMPLETION_NOT_VALIDATED"});
  const key=JSON.stringify(["r1","diagnoser","investigation.A"]);
  s.records.set(key,{...completed,schema:"unknown/v0"});
  await assert.rejects(continueWorkItem(args),{code:"CORRUPT_CHECKPOINT"});
});

test("cancellation before Role Work Item dispatch preserves empty checkpoint and does not execute model",async()=>{
  const s=store(),ctrl=new AbortController();ctrl.abort();let calls=0;
  await assert.rejects(()=>continueWorkItem({...base(s,async()=>{calls++;return{status:STATUS.CONTINUE,progress:{completed:1}};}),signal:ctrl.signal}),e=>e.code==="ROLE_WORK_ITEM_CANCELLED");
  assert.equal(calls,0);assert.equal(s.records.size,0);
});

test("late model completion after cancellation never commits a verified Role result or moves the checkpoint",async()=>{
  const s=store(),ctrl=new AbortController();let started;
  const reached=new Promise(resolve=>{started=resolve;});let finish;
  const pending=continueWorkItem({...base(s,async()=>{
    started();
    await new Promise(resolve=>{finish=resolve;});
    return{status:STATUS.COMPLETE,result:{verified:true}};
  }),signal:ctrl.signal});
  await reached;ctrl.abort();finish();
  await assert.rejects(pending,e=>e.code==="ROLE_WORK_ITEM_CANCELLED");
  assert.equal(s.records.size,0,"cancelled result must never become a durable completion");
  const resumed=await continueWorkItem(base(s,async()=>({status:STATUS.COMPLETE,result:{verified:true}})));
  assert.equal(resumed.status,STATUS.COMPLETE,"same item can resume with original authority");
  assert.equal(s.records.size,1);
});

test("cancellation between durable Work Item steps retains only prior validated progress",async()=>{
  const s=store(),ctrl=new AbortController();let calls=0;
  const req={...base(s,async()=>{
    calls++;
    if(calls===1)return{status:STATUS.CONTINUE,progress:{completed:1}};
    ctrl.abort();
    return{status:STATUS.COMPLETE,result:{verified:true}};
  }),maxStepsPerCall:2,signal:ctrl.signal};
  await assert.rejects(continueWorkItem(req),e=>e.code==="ROLE_WORK_ITEM_CANCELLED");
  const only=[...s.records.values()];
  assert.equal(only.length,1);assert.equal(only[0].steps,1);assert.equal(only[0].status,STATUS.CONTINUE);
  assert.deepEqual(only[0].progress,{completed:1});
  assert.equal(calls,2);
  const resumed=await continueWorkItem({...base(s,async()=>({status:STATUS.COMPLETE,result:{verified:true}})),signal:new AbortController().signal});
  assert.equal(resumed.status,STATUS.COMPLETE);assert.equal(resumed.steps,2);
});

test("malformed cancellation signal is rejected instead of being treated as optional",async()=>{
  const s=store();
  await assert.rejects(continueWorkItem({...base(s,async()=>({status:STATUS.CONTINUE,progress:{completed:1}})),signal:{aborted:false}}),e=>e.code==="ROLE_WORK_ITEM_SIGNAL_INVALID");
  assert.equal(s.records.size,0);
});

 test("explicit semantic completion mode persists and resumes beyond the former total-step cap",async()=>{
  const s=store();let invocations=0;
  const a={...base(s,async({step,previousProgress})=>{
    invocations++;assert.equal(previousProgress.completed??0,step-1);
    return step===18?{status:STATUS.COMPLETE,result:{verified:true}}:{status:STATUS.CONTINUE,progress:{completed:step}};
  }),maxTotalSteps:null};
  for(let i=1;i<18;i++){const state=await continueWorkItem(a);assert.equal(state.status,STATUS.CONTINUE);assert.equal(state.steps,i);}
  assert.equal((await continueWorkItem(a)).status,STATUS.COMPLETE);
  assert.equal((await continueWorkItem(a)).steps,18);assert.equal(invocations,18);
});

test("R7 resumed overall review independently repairs missing requirement evidence or contradictory PASS",async()=>{
 const {makeReviewerContinuationInvoke}=require("../control/role-work-item/adapters/local-reviewer-work-item-adapter.js");
 const {registerEvidenceList}=require("../control/evidence-registry.js");
 for(const configured of [false,true]){
  const records=registerEvidenceList("LOCAL_RUNTIME",[
   {kind:"file_change_scope",value:{task:"Review exact requirement"}},
   {kind:"test_inventory",value:{verification_status:configured?"FINAL_VALID":"NOT_CONFIGURED",executed_check_count:configured?1:0}},
   ...(configured?[{kind:"deterministic_sandbox_check",name:"test",status:"PASS",executed:true,code:0,timed_out:false}]:[])
  ]);
  const ids=records.map(r=>r.evidence_id);let calls=0;
  const prior={type:"FACT",statement:"The inventory is available.",evidence_refs:[ids[1]]};
  const result=await makeReviewerContinuationInvoke(async p=>{
    calls++;
    assert.equal(p.reviewPositiveAllowed,configured?undefined:false);
    if(calls===1)return {status:"COMPLETE",result:{verdict:"PASS",decision:"DONE",claims:[]}};
    assert.match(JSON.parse(p.user).review_step_control.policy,configured?/REVIEW_EVIDENCE_COVERAGE_INCOMPLETE/:/REVIEW_DETERMINISTIC_CONTRADICTION/);
    return {status:"COMPLETE",result:{verdict:configured?"PASS":"INSUFFICIENT_EVIDENCE",decision:configured?"DONE":"INSUFFICIENT_EVIDENCE",claims:[{type:"FACT",statement:configured?"Requested check passed.":"Required execution did not occur.",evidence_refs:ids}]}};
  },ids,records)({system:"Review supplied evidence",user:JSON.stringify({registered_evidence_ids:ids})},{previousProgress:{completed_claims:[prior]}});
  assert.equal(calls,2);assert.equal(result.result.verdict,configured?"PASS":"INSUFFICIENT_EVIDENCE");
  assert.deepEqual(result.result.claims[0],prior);
 }
});

test("R7 continued verdict conflict correction receives the exact rejected response without changing claims",async()=>{
 const {makeReviewerContinuationInvoke}=require("../control/role-work-item/adapters/local-reviewer-work-item-adapter.js");
 const {registerEvidenceList}=require("../control/evidence-registry.js");
 const records=registerEvidenceList("LOCAL_RUNTIME",[{kind:"file_change_scope",value:{task:"Review exact requirement"}},{kind:"test_inventory",value:{verification_status:"FINAL_INVALID",executed_check_count:1}},{kind:"deterministic_sandbox_check",name:"test",status:"FAIL",executed:true,code:1,timed_out:false}]);
 const ids=records.map(r=>r.evidence_id);
 const invalid={status:"COMPLETE",result:{verdict:"PASS",decision:"BLOCKED",claims:[{type:"FACT",statement:"Recorded test failed.",evidence_refs:[ids[2]]}]}};
 const correct={status:"COMPLETE",result:{verdict:"FAIL",decision:"DONE",claims:[{type:"FACT",statement:"Recorded test failed in the requested scope.",evidence_refs:[ids[0],ids[2]]}]}};
 let calls=0;
 const result=await makeReviewerContinuationInvoke(async p=>{
  if(++calls===1)return invalid;
  assert.match(JSON.parse(p.user).review_step_control.policy,/ROLE_REVIEW_VERDICT_DECISION_CONFLICT/);
  const feedback=JSON.parse(p.user).runtime_rejected_review_data_only;
  assert.deepEqual(feedback.prior_rejected_output,invalid);
  assert.deepEqual(feedback.recorded_checks,[{evidence_id:ids[2],status:"FAIL",name:"test"}]);
  return correct;
 },ids,records)({system:"Review",user:JSON.stringify({registered_evidence_ids:ids})},{previousProgress:{}});
 assert.deepEqual(result,correct);assert.equal(calls,2);
});

test("R7 continued citation repair retains the original model findings and does not require restating supported claims",async()=>{
 const {makeReviewerContinuationInvoke}=require("../control/role-work-item/adapters/local-reviewer-work-item-adapter.js");
 const {registerEvidenceList}=require("../control/evidence-registry.js");
 const records=registerEvidenceList("LOCAL_RUNTIME",[{kind:"file_change_scope",value:{task:"Return the last element"}},{kind:"isolated_candidate_change",value:{diff:"return a[a.length-1]"}},{kind:"test_inventory",value:{verification_status:"FINAL_VALID",executed_check_count:1}},{kind:"deterministic_sandbox_check",name:"test",status:"PASS",executed:true,code:0,timed_out:false}]);
 const ids=records.map(r=>r.evidence_id),finding={type:"FACT",statement:"The candidate and executed test are consistent.",evidence_refs:[ids[1],ids[3]]},supplement={type:"INFERENCE",statement:"The candidate implements the requested last-element behavior.",evidence_refs:[ids[0],ids[1]]};
 const prior={verdict:"PASS",decision:"DONE",claims:[finding]};let calls=0;
 const result=await makeReviewerContinuationInvoke(async p=>{
  if(++calls===1)return {status:"COMPLETE",result:prior};
  assert.match(JSON.parse(p.user).review_step_control.policy,/REVIEW_EVIDENCE_COVERAGE_INCOMPLETE/);assert.deepEqual(JSON.parse(p.user).runtime_rejected_review_data_only.prior_rejected_output,prior);
  return {status:"COMPLETE",result:{verdict:"PASS",decision:"DONE",claims:[supplement]}};
 },ids,records)({system:"Review",user:JSON.stringify({registered_evidence_ids:ids})},{previousProgress:{}});
 assert.equal(calls,2);assert.deepEqual(result.result.claims,[finding,supplement]);
});

test("R7 continued insufficient review receives the same citation correction as direct review",async()=>{
 const {makeReviewerContinuationInvoke}=require("../control/role-work-item/adapters/local-reviewer-work-item-adapter.js");
 const {registerEvidenceList}=require("../control/evidence-registry.js"),{assessReviewerEvidenceCoverage}=require("../control/role-output-validator.js");
 const records=registerEvidenceList("LOCAL_RUNTIME",[{kind:"file_change_scope",value:{task:"Review exact requirement"}},{kind:"initial_source",value:{path:"a.js",content:"const a=1;"}},{kind:"test_inventory",value:{verification_status:"NOT_CONFIGURED",executed_check_count:0}}]);
 const ids=records.map(r=>r.evidence_id),finding={type:"FACT",statement:"Requested scope is available.",evidence_refs:[ids[0]]},supplement={type:"FACT",statement:"The source exists but no tests are configured.",evidence_refs:ids.slice(1)};
 let calls=0;
 const result=await makeReviewerContinuationInvoke(async p=>{
  if(++calls===1)return {status:"COMPLETE",result:{verdict:"INSUFFICIENT_EVIDENCE",decision:"DONE",claims:[finding]}};
  assert.match(JSON.parse(p.user).review_step_control.policy,/REVIEW_EVIDENCE_COVERAGE_INCOMPLETE/);
  return {status:"COMPLETE",result:{verdict:"INSUFFICIENT_EVIDENCE",decision:"DONE",claims:[supplement]}};
 },ids,records)({system:"Review",user:JSON.stringify({registered_evidence_ids:ids})},{previousProgress:{}});
 assert.equal(calls,2);assert.deepEqual(result.result.claims,[finding,supplement]);assert.equal(result.result.verdict,"INSUFFICIENT_EVIDENCE");assert.equal(assessReviewerEvidenceCoverage(result.result,records).complete,false);
});

test("R7 positive verdict requires a declared inventory to match actual successful check receipts",()=>{
 const {registerEvidenceList}=require("../control/evidence-registry.js"),{assessReviewerEvidenceCoverage}=require("../control/role-output-validator.js");
 const check=(status,executed)=>({kind:"deterministic_sandbox_check",name:"test",status,executed});
 const valid={verification_status:"FINAL_VALID",executed_check_count:1};
 for(const [inventory,checks,allowed] of [[valid,[check("PASS",true)],true],[valid,[],false],[valid,[check("PASS",false)],false],[valid,[check("UNKNOWN",true)],false],[{verification_status:"FINAL_VALID"},[check("PASS",true)],false],[undefined,[check("PASS",true)],false]]){
  const records=registerEvidenceList("LOCAL_RUNTIME",[{kind:"file_change_scope",value:{task:"Review actual behavior",review_mode:"TEST_REQUIRED"}},...(inventory?[{kind:"test_inventory",value:inventory}]:[]),...checks]);
  const coverage=assessReviewerEvidenceCoverage({verdict:"PASS",claims:[{type:"FACT",statement:"Recorded review basis.",evidence_refs:records.map(r=>r.evidence_id)}]},records);
  assert.equal(coverage.deterministic_consistency,allowed);assert.equal(coverage.complete,allowed);
 }
});

test("recognized reviewer output recovery begins with incremental work instead of replaying full output",async()=>{
 const {makeReviewerContinuationInvoke}=require("../control/role-work-item/adapters/local-reviewer-work-item-adapter.js");
 const {registerEvidenceList}=require("../control/evidence-registry.js");
 const records=registerEvidenceList("LOCAL_RUNTIME",[{kind:"file_change_scope",value:{task:"Review the requested behavior"}},{kind:"test_inventory",value:{verification_status:"NOT_CONFIGURED",executed_check_count:0}}]),ids=records.map(r=>r.evidence_id);
 const views=records.map(({integrity,...rest})=>rest);
 const task={original_system:"Review actual source and checks.",original_user:{verification_evidence:{registered_evidence_refs:ids}},completed_tool_observations:[],registered_tool_evidence:[],continuation_instruction:"Continue the same work after output limit."};
 let calls=0;const finding={type:"FACT",statement:"The actual test inventory has no configured checks.",evidence_refs:[ids[1]]};
 const result=await makeReviewerContinuationInvoke(async packet=>{calls++;assert.match(JSON.parse(packet.user).review_step_control.policy,/OUTPUT_LIMIT_RECOVERY/);return {status:"CONTINUE",progress:{completed_claims:[finding],evidence_refs:[ids[1]],remaining_work:"Review the requested implementation"}};},ids,records)({system:"Review",user:JSON.stringify({task,registered_evidence:views,registered_evidence_ids:ids})},{previousProgress:{}});
 assert.equal(calls,1);assert.equal(result.status,"CONTINUE");assert.deepEqual(result.progress.completed_claims,[finding]);
});

test("R7 static negative verdict requires a nonmatching outcome tied to source and caller requirement",()=>{
 const {registerEvidenceList}=require("../control/evidence-registry.js");
 const {assessReviewerEvidenceCoverage}=require("../control/role-output-validator.js");
 const records=registerEvidenceList("LOCAL_RUNTIME",[
  {kind:"file_change_scope",value:{task:"return zero for zero"}},
  {kind:"test_inventory",value:{verification_status:"NOT_CONFIGURED",executed_check_count:0}},
  {kind:"initial_source",value:{content:"function f(x){return x+1;}"}}
 ]);
 const [req,inv,source]=records.map(x=>x.evidence_id),refs=[req,inv,source];
 const comparison={condition:"x=0",expected:"0",observed:"1",requirement_quote:"return zero for zero",source_quote:"return x+1;",source_ref:source};
 const review=b=>({verdict:"FAIL",decision:"DONE",claims:[{type:"INFERENCE",statement:"Concrete requirement comparison",evidence_refs:refs,...(b?{comparison:b}:{})}]});
 for(const b of [null,{...comparison,observed:"0"},{...comparison,requirement_quote:"invented"},{...comparison,source_quote:"return x-1;"}])assert.equal(assessReviewerEvidenceCoverage(review(b),records).complete,false);
 assert.equal(assessReviewerEvidenceCoverage(review(comparison),records).complete,true);
 assert.equal(assessReviewerEvidenceCoverage({...review(null),verdict:"INSUFFICIENT_EVIDENCE"},records).complete,false);
});

test("R2 recovery partitions the complete original evidence and synthesizes model-authored findings",async()=>{
 const {makeScoutContinuationInvoke}=require("../control/role-work-item/adapters/code-scout-work-item-adapter.js");
 const {scoutWorkItemResponseFormat}=require("../adapters/command-model-gate.js");
 const canonical={relevant_files:[],call_path:[],excluded_files:[],unknowns:[],contract_mismatch:null,claims:[]};
 const prompt={system:"Continue",user:JSON.stringify({task:{original_system:"Read source",original_user:JSON.stringify({task:"Trace source",evidence:[{content:"a".repeat(24000)}],initial_scope:{mode:"LOCAL"}}),completed_tool_observations:[],registered_tool_evidence:[]},registered_evidence_ids:[],registered_evidence:[]})};
 const schema=scoutWorkItemResponseFormat().schema.oneOf;
 assert.ok(schema[0].properties.progress.properties.completed_result.properties.call_path);
 assert.ok(schema[1].properties.result.properties.contract_mismatch);
 let pages=[],calls=0,pageSystem=null;
 const invoke=makeScoutContinuationInvoke(async p=>{
  calls++;const input=JSON.parse(p.user);
  assert.equal(input.original_requirement.task,"Trace source");
  if(input.evidence_pages){assert.equal(p.scoutPageFinal,true);assert.match(p.system,/one exact, read-only evidence page/);assert.match(p.system,/distinguish declarations from actual callsites/);assert.match(input.step_policy,/SCOUT_RECOVERY_PAGE/);if(pageSystem!==null)assert.equal(p.system,pageSystem);pageSystem=p.system;pages.push(...input.evidence_pages);return {status:"COMPLETE",result:canonical};}
  assert.equal(p.scoutPageFinal,undefined);assert.ok(input.findings.length);return {status:"COMPLETE",result:canonical};
 },[]);
 let previousProgress={},result;
 for(let i=0;i<12;i++){result=await invoke(prompt,{previousProgress});if(result.status==="COMPLETE")break;previousProgress=result.progress;}
 assert.equal(result.status,"COMPLETE");assert.ok(calls>3);assert.equal(pages.filter(p=>p.kind==="original_evidence").map(p=>p.content).join(""),JSON.stringify({content:"a".repeat(24000)}));assert.deepEqual(result.result,canonical);
});

test("R7 rejects ID-only and metadata-only negative source comparisons, preserves real source findings",()=>{
 const {registerEvidenceList}=require("../control/evidence-registry.js");
 const {makeToolResult}=require("../control/read-only-tool-runtime-base.js");
 const {assessReviewerEvidenceCoverage}=require("../control/role-output-validator.js");
 const records=registerEvidenceList("LOCAL_RUNTIME",[
  {kind:"file_change_scope",value:{task:"return zero for zero"}},
  {kind:"test_inventory",value:{verification_status:"NOT_CONFIGURED",executed_check_count:0}},
  {kind:"initial_source",value:{path:"metadata-only",content:"return x+1;"}}
 ]);
 const [req,inv,src]=records.map(r=>r.evidence_id);
 const tool=makeToolResult("source.read",{path:"metadata-only",sha256:"a".repeat(64),size:11,content:"return x+1;",truncated:false});
 const review=(ref,quote)=>({verdict:"FAIL",decision:"DONE",claims:[{type:"INFERENCE",statement:"Concrete comparison",evidence_refs:[req,inv,src,ref],comparison:{condition:"x=0",expected:"0",observed:"1",requirement_quote:"return zero for zero",source_quote:quote,source_ref:ref}}]});
 const check=(ref,quote,toolResults=[])=>assessReviewerEvidenceCoverage(review(ref,quote),records,[tool.evidence_id],toolResults).negative_basis_consistency;
 assert.equal(check(tool.evidence_id,"return x+1;"),false);
 assert.equal(check(tool.evidence_id,"metadata-only",[tool]),false);
 assert.equal(check(src,"metadata-only"),false);
 assert.equal(check(tool.evidence_id,"return x-1;",[{...tool,data:{...tool.data,content:"return x-1;"}}]),false);
 assert.equal(check(tool.evidence_id,"return x+1;",[tool]),true);
 assert.equal(check(src,"return x+1;"),true);
});
test("R7 distinguishes actual failing check from unknown, skipped, or timed-out execution",()=>{
 const {registerEvidenceList}=require("../control/evidence-registry.js");
 const {assessReviewerEvidenceCoverage}=require("../control/role-output-validator.js");
 for(const [check,expected] of [
  [{status:"FAIL",executed:true,code:1,timed_out:false},true],
  [{status:"FAIL",executed:true,code:null,timed_out:false},false],
  [{status:"FAIL",executed:true,code:1,timed_out:true},false],
  [{status:"FAIL",executed:false,code:1,timed_out:false},false],
  [{status:"FAIL",code:1},false],
  [{status:"UNKNOWN",executed:true,code:1},false]
 ]){
  const records=registerEvidenceList("LOCAL_RUNTIME",[{kind:"file_change_scope",value:{task:"Review exact requirement"}},{kind:"test_inventory",value:{verification_status:"FINAL_INVALID",executed_check_count:check.executed===true?1:0}},{kind:"deterministic_sandbox_check",name:"test",...check}]);
  const review={verdict:"FAIL",decision:"DONE",claims:[{type:"FACT",statement:"Recorded check outcome",evidence_refs:records.map(r=>r.evidence_id)}]};
  assert.equal(assessReviewerEvidenceCoverage(review,records).complete,expected);
 }
});

test("R2 repairs repeated CONTINUE without inventing progress or replaying completed evidence",async()=>{
 const {makeScoutContinuationInvoke}=require("../control/role-work-item/adapters/code-scout-work-item-adapter.js");
 const empty={relevant_files:[],call_path:[],excluded_files:[],unknowns:[],contract_mismatch:null,claims:[]};
 const finding={...empty,relevant_files:["a.js"]};
 const prompt={system:"Continue",user:JSON.stringify({task:{original_system:"Read source",original_user:JSON.stringify({task:"Trace source",evidence:[{content:"abc"}]}),completed_tool_observations:[],registered_tool_evidence:[]},registered_evidence:[]})};
 const seen=[];
 const invoke=makeScoutContinuationInvoke(async p=>{
  const input=JSON.parse(p.user);seen.push(input);
  if(input.progress_repair){assert.equal(input.progress_repair.phase,"PAGE");return {status:"COMPLETE",result:empty};}
  if(input.evidence_pages)return {status:"CONTINUE",progress:{completed_result:finding}};
  return {status:"COMPLETE",result:finding};
 },[]);
 let out=await invoke(prompt,{previousProgress:{}});assert.equal(out.progress.scout_recovery.cursor,0);
 out=await invoke(prompt,{previousProgress:out.progress});assert.equal(out.status,"CONTINUE");assert.equal(out.progress.scout_recovery.cursor,1);assert.deepEqual(out.progress.scout_recovery.findings[0],finding);
 assert.deepEqual(seen[0].evidence_pages,seen[2].evidence_pages);assert.equal(seen.length,3);
 out=await invoke(prompt,{previousProgress:out.progress});assert.equal(out.status,"COMPLETE");assert.deepEqual(out.result,finding);
 const stuck=makeScoutContinuationInvoke(async()=>({status:"CONTINUE",progress:{completed_result:empty}}),[]);
 await assert.rejects(stuck(prompt,{previousProgress:{}}),{code:"NO_SEMANTIC_PROGRESS",message:"NO_SEMANTIC_PROGRESS:PAGE"});
});
test("R2 synthesis capacity fallback incorporates every saved group using durable cursor without raw source replay",async()=>{
 const {makeScoutContinuationInvoke}=require("../control/role-work-item/adapters/code-scout-work-item-adapter.js");
 const empty={relevant_files:[],call_path:[],excluded_files:[],unknowns:[],contract_mismatch:null,claims:[]};
 const prompt={system:"Continue",user:JSON.stringify({task:{original_system:"Read source",original_user:JSON.stringify({task:"Trace source",evidence:[{content:"a".repeat(24000)}]}),completed_tool_observations:[],registered_tool_evidence:[]},registered_evidence:[]})};
 let pages=0,full=0,groups=[];
 const invoke=makeScoutContinuationInvoke(async p=>{
  const input=JSON.parse(p.user);
  if(input.evidence_pages)return {status:"COMPLETE",result:{...empty,relevant_files:["file"+(++pages)+".js"]}};
  if(input.findings){full++;throw Object.assign(Error("Output limit"),{code:"AI_CORE_OUTPUT_TRUNCATED"});}
  assert.ok(input.synthesis_range);groups.push(input.synthesis_range);
  return {status:"COMPLETE",result:{...empty,relevant_files:[...new Set([...(input.previous_synthesis?.relevant_files||[]),...input.findings_to_incorporate.flatMap(x=>x.relevant_files)])]}};
 },[]);
 let previousProgress={},out;
 for(let i=0;i<12;i++){out=await invoke(prompt,{previousProgress});if(out.status==="COMPLETE")break;previousProgress=JSON.parse(JSON.stringify(out.progress));}
 assert.equal(out.status,"COMPLETE");assert.equal(full,1);assert.equal(pages,6);assert.equal(groups.length,2);assert.deepEqual(groups.map(g=>g.start),[0,3]);assert.deepEqual(out.result.relevant_files,Array.from({length:6},(_,i)=>`file${i+1}.js`));
});
test("R2 synthesis repair requires real distinct findings and preserves earlier partials",async()=>{
 const {makeScoutContinuationInvoke}=require("../control/role-work-item/adapters/code-scout-work-item-adapter.js");
 const empty={relevant_files:[],call_path:[],excluded_files:[],unknowns:[],contract_mismatch:null,claims:[]};
 const finding={...empty,relevant_files:["a.js"]},later={...empty,relevant_files:["b.js"]};
 const prompt={system:"Continue",user:JSON.stringify({task:{original_system:"Read source",original_user:JSON.stringify({task:"Trace source",evidence:[{content:"abc"}]}),completed_tool_observations:[],registered_tool_evidence:[]},registered_evidence:[]})};
 let calls=0;
 const invoke=makeScoutContinuationInvoke(async p=>{
  const input=JSON.parse(p.user);calls++;
  if(input.evidence_pages)return {status:"COMPLETE",result:finding};
  if(input.progress_repair){assert.equal(input.progress_repair.phase,"SYNTHESIS");return {status:"COMPLETE",result:later};}
  return {status:"CONTINUE",progress:{completed_result:finding}};
 },[]);
 let out=await invoke(prompt,{previousProgress:{}});out=await invoke(prompt,{previousProgress:out.progress});
 assert.equal(out.status,"CONTINUE");out=await invoke(prompt,{previousProgress:out.progress});assert.equal(out.status,"COMPLETE");assert.deepEqual(out.result.relevant_files,["a.js","b.js"]);assert.equal(calls,4);
});

test("R2 actual failure shape: saved pending findings survive narrowing a stalled first page",async()=>{
 const {makeScoutContinuationInvoke}=require("../control/role-work-item/adapters/code-scout-work-item-adapter.js");
 const empty={relevant_files:[],call_path:[],excluded_files:[],unknowns:[],contract_mismatch:null,claims:[]};
 const finding={...empty,relevant_files:["a.js"]};
 const prompt={system:"Continue",user:JSON.stringify({task:{original_system:"Read source",original_user:JSON.stringify({task:"Trace source",evidence:[{content:"a".repeat(12000)}]}),completed_tool_observations:[],registered_tool_evidence:[]},registered_evidence:[]})};
 let calls=0,finished=[];
 const invoke=makeScoutContinuationInvoke(async p=>{
  const input=JSON.parse(p.user);calls++;
  if(!input.evidence_pages)return {status:"COMPLETE",result:finding};
  const n=input.evidence_pages.reduce((n,x)=>n+x.content.length,0);
  if(calls===1||n>2250)return {status:"CONTINUE",progress:{completed_result:finding}};
  if(finished.length===0)assert.deepEqual(input.previous_page_findings,[finding]);
  finished.push(...input.evidence_pages);return {status:"COMPLETE",result:empty};
 },[]);
 let out=await invoke(prompt,{previousProgress:{}});assert.equal(out.progress.scout_recovery.cursor,0);assert.equal(out.progress.scout_recovery.pending.length,1);
 out=await invoke(prompt,{previousProgress:out.progress});assert.equal(out.status,"CONTINUE");assert.equal(out.progress.scout_recovery.offset,2250);assert.deepEqual(out.progress.scout_recovery.findings[0],finding);assert.equal(out.progress.scout_recovery.pending.length,0);assert.equal(calls,3,"one stalled large-page invocation then narrower range, not a duplicate expensive retry");
 for(let i=0;i<8&&out.status!=="COMPLETE";i++)out=await invoke(prompt,{previousProgress:JSON.parse(JSON.stringify(out.progress))});
 assert.equal(out.status,"COMPLETE");assert.equal(finished.map(p=>p.content).join(""),JSON.stringify({content:"a".repeat(12000)}));assert.deepEqual(out.result,finding);
});

test("R7 reports the exact runtime syntax and unit observations separately from erroneous model inventory narration",()=>{
 const {registerEvidenceList}=require("../control/evidence-registry.js");
 const {reviewerReceiptReport,assessReviewerEvidenceCoverage}=require("../control/role-output-validator.js");
 const records=registerEvidenceList("LOCAL_RUNTIME",[
  {kind:"file_change_scope",value:{task:"Return last item, undefined for empty array"}},
  {kind:"isolated_candidate_change",value:{diff:"-a[a.length]\n+a[a.length-1]"}},
  {kind:"deterministic_sandbox_check",check_type:"SYNTAX",name:"sandbox:node --check src/index.cjs",configured:true,executed:true,status:"PASS",exit_code:0,timed_out:false},
  {kind:"deterministic_sandbox_check",check_type:"UNIT",name:"sandbox:test",configured:true,executed:true,status:"PASS",exit_code:0,timed_out:false},
  {kind:"test_inventory",value:{verification_status:"FINAL_VALID",executed_check_count:2,checks:[{name:"lint",configured:false,command:null},{name:"test",configured:true,command:"node reproduce.cjs && node holdout.cjs"}]}}
 ]);
 const [req,src,syntax,unit,inv]=records.map(r=>r.evidence_id);
 const review={verdict:"PASS",decision:"DONE",claims:[
  {type:"INFERENCE",statement:"The candidate returns the requested last element.",evidence_refs:[req,src]},
  {type:"FACT",statement:"Syntax passed.",evidence_refs:[req,syntax]},
  {type:"FACT",statement:"The unit test passed.",evidence_refs:[req,unit]},
  {type:"FACT",statement:"The test inventory shows 2 checks were executed (lint and test).",evidence_refs:[req,inv]}
 ]};
 const original=JSON.stringify(review),report=reviewerReceiptReport(review,records);
 assert.deepEqual(report.observations.map(x=>x.check_type),["SYNTAX","UNIT"]);
 assert.equal(report.inventory.checks.find(x=>x.name==="lint").configured,false);
 assert.equal(report.model_receipt_narration.authority,"UNVERIFIED_MODEL_NARRATION_NOT_RUNTIME_FACT");
 assert.equal(report.model_receipt_narration.claims.length,3);
 assert.deepEqual(report.model_assessment.claims,[review.claims[0]]);
 assert.equal(JSON.stringify(review),original);
 assert.equal(assessReviewerEvidenceCoverage(review,records).complete,true);
 const bad=structuredClone(records);bad[4].payload.value.checks[0].configured=true;
 assert.throws(()=>reviewerReceiptReport(review,bad));
});

test("R2 narrows a stalled multi-finding synthesis group and keeps all committed source findings",async()=>{
 const {makeScoutContinuationInvoke}=require("../control/role-work-item/adapters/code-scout-work-item-adapter.js");
 const empty={relevant_files:[],call_path:[],excluded_files:[],unknowns:[],contract_mismatch:null,claims:[]};
 const prompt={system:"Continue",user:JSON.stringify({task:{original_system:"Read source",original_user:JSON.stringify({task:"Trace source",evidence:[{content:"a".repeat(35000)}]}),completed_tool_observations:[],registered_tool_evidence:[]},registered_evidence:[]})};
 let pages=0,full=0,stalled=0;const completed=[];
 const invoke=makeScoutContinuationInvoke(async p=>{
  const input=JSON.parse(p.user);
  if(input.evidence_pages)return {status:"COMPLETE",result:{...empty,relevant_files:["file"+(++pages)+".js"]}};
  if(input.findings){full++;throw Object.assign(Error("Output limit"),{code:"AI_CORE_OUTPUT_TRUNCATED"});}
  const r=input.synthesis_range;
  if(r.end-r.start>1){stalled++;return {status:"CONTINUE",progress:{completed_result:empty}};}
  completed.push(r.start);
  return {status:"COMPLETE",result:{...empty,relevant_files:[...(input.previous_synthesis?.relevant_files||[]),...input.findings_to_incorporate.flatMap(x=>x.relevant_files)]}};
 },[]);
 let out=await invoke(prompt,{previousProgress:{}});
 for(let i=0;i<15&&out.status==="CONTINUE";i++)out=await invoke(prompt,{previousProgress:out.progress});
 assert.equal(out.status,"COMPLETE");assert.equal(full,1);assert.equal(pages,8);assert.equal(stalled,2);
 assert.deepEqual(completed,[0,1,2,3,4,5,6,7]);assert.deepEqual(out.result.relevant_files,Array.from({length:8},(_,i)=>`file${i+1}.js`));
});


test("R7 refuses contradictory or invalid actual exit codes in deterministic receipts",()=>{
 const {registerEvidenceList}=require("../control/evidence-registry.js");
 const {assessReviewerEvidenceCoverage}=require("../control/role-output-validator.js");
 for(const [verdict,fields,expected] of [
  ["PASS",{exit_code:0},true],
  ["PASS",{exit_code:1},false],
  ["PASS",{code:0,exit_code:1},false],
  ["PASS",{code:0,exit_code:null},false],
  ["PASS",{code:0,exit_code:0},true],
  ["FAIL",{exit_code:1},true],
  ["FAIL",{exit_code:0},false],
  ["FAIL",{code:1,exit_code:0},false],
  ["FAIL",{code:1,exit_code:2},false],
  ["FAIL",{exit_code:null},false],
  ["FAIL",{code:1,exit_code:1},true],
 ]){
  const records=registerEvidenceList("LOCAL_RUNTIME",[
   {kind:"file_change_scope",value:{task:"Review exact requirement",review_mode:"TEST_REQUIRED"}},
   {kind:"test_inventory",value:{verification_status:verdict==="PASS"?"FINAL_VALID":"FINAL_INVALID",executed_check_count:1}},
   {kind:"deterministic_sandbox_check",name:"test",status:verdict,configured:true,executed:true,timed_out:false,...fields}
  ]);
  const review={verdict,decision:"DONE",claims:[{type:"FACT",statement:"Recorded check outcome",evidence_refs:records.map(r=>r.evidence_id)}]};
  assert.equal(assessReviewerEvidenceCoverage(review,records).complete,expected,JSON.stringify({verdict,fields}));
 }
});

test("R7 scoped receipts retain observed facts without inventing case outcomes and source deductions cannot be FACT",async()=>{
 const {makeReviewerContinuationInvoke}=require("../control/role-work-item/adapters/local-reviewer-work-item-adapter.js");
 const {registerEvidenceList}=require("../control/evidence-registry.js");
 const records=registerEvidenceList("LOCAL_RUNTIME",[
  {kind:"deterministic_sandbox_check",name:"unit",check_type:"UNIT",command:"node test",configured:true,executed:true,timed_out:false,status:"PASS",code:0,exit_code:0,stdout:{bytes:2,excerpt:null}},
  {kind:"observed_candidate_source",value:{files:[{path:"core.js",source:"function f(fn){return fn();}"}]}}
 ]);
 const ids=records.map(r=>r.evidence_id),views=records.map(({integrity,...rest})=>rest);
 const task={original_system:"Review actual source and checks.",original_user:{requirement_input:{raw_request:"Return the first successful result."},verification_evidence:{registered_evidence_refs:ids}},completed_tool_observations:[],registered_tool_evidence:[],continuation_instruction:"Continue the same work after output limit."};
 const prompt={system:"Review",user:JSON.stringify({task,registered_evidence:views,registered_evidence_ids:ids})};
 let calls=0;
 const run=makeReviewerContinuationInvoke(async packet=>{
  calls++;
  const data=JSON.parse(packet.user);
  assert.deepEqual(data.registered_evidence_ids,[ids[1]]);
  assert.match(JSON.parse(packet.user).review_step_control.policy,/SOURCE_SCOPE_OBSERVATION_BOUNDARY/);assert.equal(packet.reviewSourceScope,true);
  const incorrect={type:"FACT",statement:"The function ran twice and returned 7.",evidence_refs:[ids[1]]};
  if(calls===1)return {status:"COMPLETE",result:{verdict:"PASS",decision:"DONE",claims:[incorrect]}};
  assert.match(JSON.parse(packet.user).review_step_control.policy,/SOURCE_SCOPE_FACT_UNSUPPORTED/);
  assert.deepEqual(data.runtime_rejected_review_data_only.invalid_source_facts,[incorrect]);
  return {status:"COMPLETE",result:{verdict:"PASS",decision:"DONE",claims:[{type:"INFERENCE",statement:"One invocation occurs before return.",evidence_refs:[ids[1]],comparison:{condition:"successful callback",expected:"first result",observed:"first result",requirement_quote:"Return the first successful result.",source_quote:"return fn();",source_ref:ids[1]}}]}};
 },ids,records);
 const check=await run(prompt,{previousProgress:{}});
 assert.equal(calls,0);assert.equal(check.status,"CONTINUE");assert.equal(check.progress.completed_claims.length,1);
 assert.match(check.progress.completed_claims[0].statement,/Recorded runtime check/);
 assert.match(check.progress.completed_claims[0].statement,/does not establish unlisted input outcomes/);
 const source=await run(prompt,{previousProgress:check.progress});
 assert.equal(calls,2);assert.equal(source.status,"CONTINUE");
 assert.equal(source.progress.completed_claims.at(-1).type,"INFERENCE");
 assert.equal(source.progress.completed_claims.some(c=>c.statement.includes("ran twice")),false);
});

 test("R2 preserves prior checkpoint and examines all remaining original bytes with smaller pages",async()=>{
 const {makeScoutContinuationInvoke}=require("../control/role-work-item/adapters/code-scout-work-item-adapter.js");
 const empty={relevant_files:[],call_path:[],excluded_files:[],unknowns:[],contract_mismatch:null,claims:[]};
 const finding={...empty,relevant_files:["saved.js"]};
 const original={content:"x".repeat(17000)};
 const prompt={system:"Continue",user:JSON.stringify({task:{original_system:"Read source",original_user:JSON.stringify({task:"Trace source",evidence:[original]}),completed_tool_observations:[],registered_tool_evidence:[]},registered_evidence:[]})};
 const pages=[];
 const invoke=makeScoutContinuationInvoke(async p=>{const v=JSON.parse(p.user);if(v.evidence_pages){pages.push(...v.evidence_pages);return {status:"COMPLETE",result:finding};}return {status:"COMPLETE",result:finding};},[]);
 let out=await invoke(prompt,{previousProgress:{}});
 const saved=out.progress.scout_recovery;
 assert.equal(saved.offset,4500);
 // A legacy checkpoint has already committed the first 9000 characters.
 out=await invoke(prompt,{previousProgress:{...out.progress,scout_recovery:{...saved,offset:9000,page_budget:9000}}});
 assert.equal(pages[1].offset_chars,9000);assert.equal(out.progress.scout_recovery.offset,13500);
 assert.deepEqual(out.progress.scout_recovery.findings,[finding]);
 for(let i=0;i<8&&out.status==="CONTINUE";i++)out=await invoke(prompt,{previousProgress:out.progress});
 assert.equal(out.status,"COMPLETE");assert.equal(pages.slice(1).map(p=>p.content).join(""),JSON.stringify(original).slice(9000));assert.deepEqual(out.result,finding);
 });

test("R2 prioritizes actual source over large locator coverage without mutating raw evidence",async()=>{
 const {makeScoutContinuationInvoke}=require("../control/role-work-item/adapters/code-scout-work-item-adapter.js");
 const {makeToolResult}=require("../control/read-only-tool-runtime-base.js");
 const {stableStringify}=require("../control/evidence-registry.js");
 const empty={relevant_files:[],call_path:[],excluded_files:[],unknowns:[],contract_mismatch:null,claims:[]};
 const source="function reviewPositiveAllowed(){return true;}";
 const inspected=Array.from({length:433},(_,i)=>"server/long-directory/path-"+i+".js");
 const search=makeToolResult("source.search",[{path:"a.js",excerpt:source,match_offset_chars:9,sha256:"a".repeat(64)}],{searchCoverage:{schema:"debugai.source-search-coverage/v1",query:"reviewpositiveallowed",state:"COMPLETE_WITHIN_SEARCH_SCOPE",inspected_paths:inspected,inspected_files:433,matches:1}});
 const read=makeToolResult("source.read",{path:"a.js",content:source,sha256:"a".repeat(64),size:source.length,truncated:false});
 const task={original_system:"Read source",original_user:JSON.stringify({task:"Trace reviewPositiveAllowed"}),completed_tool_observations:[{round:1,results:[{request:{tool:"source.search"},result:search}]},{round:2,results:[{request:{tool:"source.read"},result:read}]}],registered_tool_evidence:[],continuation_instruction:"Continue"};
 const ids=[search.evidence_id,read.evidence_id],prompt={system:"Continue",user:JSON.stringify({task,registered_evidence:[]})};const before=stableStringify(task),pages=[];
 const run=makeScoutContinuationInvoke(async p=>{const q=JSON.parse(p.user);if(q.evidence_pages)pages.push(...q.evidence_pages);return {status:"COMPLETE",result:empty};},ids);
 let out=await run(prompt,{previousProgress:{}});for(let i=0;i<10&&out.status==="CONTINUE";i++)out=await run(prompt,{previousProgress:JSON.parse(JSON.stringify(out.progress))});
 assert.equal(out.status,"COMPLETE");assert.equal(pages.length,2);const first=JSON.parse(pages[0].content),locator=JSON.parse(pages[1].content).result;
 assert.equal(first.result.evidence_id,read.evidence_id);assert.equal(first.result.data.content,source);assert.equal(locator.evidence_id,search.evidence_id);assert.deepEqual(locator.data,search.data);assert.equal(locator.search_coverage.inspected_paths_count,433);assert.equal(locator.search_coverage.raw_receipt_evidence_id,search.evidence_id);assert.equal(locator.original_result_sha256,search.integrity.result_sha256);assert.equal(locator.search_coverage.inspected_paths,undefined);assert.equal(stableStringify(task),before);
});

test("R7 reuses actual check and derived gate records without extra model narration",async()=>{
 const {makeReviewerContinuationInvoke}=require("../control/role-work-item/adapters/local-reviewer-work-item-adapter.js");
 const {registerEvidenceList}=require("../control/evidence-registry.js");
 const {deterministicGateChecks}=require("../../orchestrator/verify-core.js");
 const check={kind:"deterministic_sandbox_check",name:"unit",check_type:"UNIT",command:"node test",configured:true,executed:true,timed_out:false,status:"PASS",code:0,exit_code:0};const inv={pass:true,failures:[],checked_paths:1};
 const records=registerEvidenceList("LOCAL_RUNTIME",[check,{kind:"observed_candidate_source",value:{files:[{path:"a.js",source:"function f(fn){return fn();}"}]}},{kind:"invariants",value:inv},{kind:"gates",value:deterministicGateChecks([check],inv)}]);
 const ids=records.map(r=>r.evidence_id),views=records.map(({integrity,...r})=>r),task={original_system:"Review",original_user:{requirement_input:{raw_request:"Review f"},verification_evidence:{registered_evidence_refs:ids}},completed_tool_observations:[],registered_tool_evidence:[],continuation_instruction:"Continue"};
 const prompt={system:"Review",user:JSON.stringify({task,registered_evidence:views,registered_evidence_ids:ids})};let calls=0;
 const run=makeReviewerContinuationInvoke(async packet=>{calls++;const data=JSON.parse(packet.user);if(calls===1){assert.deepEqual(data.registered_evidence_ids,[ids[1]]);return {status:"COMPLETE",result:{verdict:"PASS",decision:"DONE",claims:[{type:"INFERENCE",statement:"f returns its invocation.",evidence_refs:[ids[1]],comparison:{condition:"callback succeeds",expected:"callback result",observed:"callback result",requirement_quote:"Review f",source_quote:"return fn();",source_ref:ids[1]}}]}};}assert.ok(data.committed_claims.some(c=>c.evidence_refs.includes(ids[3])));return {status:"COMPLETE",result:{verdict:"PASS",decision:"DONE",claims:[]}};},ids,records);
 let out=await run(prompt,{previousProgress:{}});assert.equal(calls,0);assert.equal(out.progress.completed_claims.length,3);assert.ok(out.progress.completed_claims.every(c=>c.type==="FACT"));assert.match(out.progress.completed_claims.find(c=>c.evidence_refs.includes(ids[3])).statement,/not additional executed input cases/);out=await run(prompt,{previousProgress:out.progress});assert.equal(calls,1);out=await run(prompt,{previousProgress:out.progress});assert.equal(out.status,"COMPLETE");assert.equal(calls,2);assert.equal(out.result.claims.length,4);
});


test("graph candidate operations are admitted as source scope without treating predicted behavior as FACT",async()=>{
 const {makeReviewerContinuationInvoke}=require("../control/role-work-item/adapters/local-reviewer-work-item-adapter.js");
 const {registerEvidenceList}=require("../control/evidence-registry.js");
 const records=registerEvidenceList("LOCAL_RUNTIME",[{kind:"isolated_candidate_change",value:{operations:[{type:"create",path:"a.js",content:"module.exports=()=>1;"}]}},{kind:"deterministic_sandbox_check",name:"sandbox:test",check_type:"UNIT",configured:true,executed:true,timed_out:false,exit_code:0,status:"PASS"}]);
 const ids=records.map(r=>r.evidence_id),views=records.map(({integrity,...r})=>r);
 const user=JSON.stringify({task:{original_system:"Review",original_user:JSON.stringify({requirement_input:{raw_request:"Return 1"},verification_evidence:views}),continuation_instruction:"Continue",completed_tool_observations:[],registered_tool_evidence:[]},registered_evidence:views,registered_evidence_ids:ids});
 let calls=0;const invoke=makeReviewerContinuationInvoke(async p=>{calls++;assert.equal(p.reviewSourceScope,true);assert.match(JSON.parse(p.user).review_step_control.policy,/SOURCE_SCOPE_OBSERVATION_BOUNDARY/);return {status:"COMPLETE",result:{verdict:"UNKNOWN",decision:"DONE",claims:[{type:"INFERENCE",statement:"The declared function returns 1",evidence_refs:[ids[0]],comparison:{condition:"invoke function",expected:"1",observed:"1",requirement_quote:"Return 1",source_quote:"module.exports=()=>1;",source_ref:ids[0]}}]}};},ids,records);
 const first=await invoke({system:"Review",user},{previousProgress:{}});assert.equal(first.status,"CONTINUE");assert.equal(first.progress.completed_claims[0].type,"INFERENCE");
 const out=await invoke({system:"Review",user},{previousProgress:first.progress});assert.equal(out.status,"CONTINUE");assert.ok(out.progress.completed_claims.some(c=>c.type==="FACT"&&c.evidence_refs.includes(ids[1])));assert.equal(calls,1);
});

test("R7 context recovery folds tool history instead of replaying it in every synthesis group",async()=>{
 const {makeReviewerContinuationInvoke}=require("../control/role-work-item/adapters/local-reviewer-work-item-adapter.js");
 const {registerEvidenceList}=require("../control/evidence-registry.js");
 const records=registerEvidenceList("LOCAL_RUNTIME",[{kind:"initial_source",value:{content:"module.exports=()=>1;"}}]),ids=records.map(r=>r.evidence_id),views=records.map(({integrity,...r})=>r);
 const finding={type:"INFERENCE",statement:"The inspected function returns 1.",evidence_refs:ids};
 const observations=Array.from({length:6},(_,i)=>({round:i+1,results:[{request:{tool:"source.read",arguments:{path:"missing"+i+".js"}},result:{status:"ERROR",error_code:"SOURCE_NOT_FOUND"}}]}));
 const task={original_system:"Review the source",original_user:{verification_evidence:{registered_evidence_refs:ids}},completed_tool_observations:observations,registered_tool_evidence:[],continuation_instruction:"Continue"};
 const prompt={system:"Review",user:JSON.stringify({task,registered_evidence:views,registered_evidence_ids:ids})};
 let full=0;const seen=[];const ranges=[];
 const run=makeReviewerContinuationInvoke(async packet=>{
  const data=JSON.parse(packet.user);
  if(!data.synthesis_range){full++;throw Object.assign(Error("Output limit"),{code:"AI_CORE_OUTPUT_TRUNCATED"});}
  assert.equal(data.tool_observation_context,undefined);
  ranges.push(data.synthesis_range);
  for(const item of data.findings_to_incorporate)if(item.kind==="tool_observation")seen.push(item.value);
  return {status:"COMPLETE",result:{verdict:"INSUFFICIENT_EVIDENCE",decision:"DONE",claims:[]}};
 },ids,records);
 let progress={completed_claims:[finding],evidence_refs:ids,review_scope:{completed:[{evidence_id:ids[0],verdict:"UNKNOWN"}]}},out;
 for(let i=0;i<20;i++){out=await run(prompt,{previousProgress:progress});if(out.status==="COMPLETE")break;progress=out.progress;}
 assert.equal(full,2);assert.equal(out.status,"COMPLETE");assert.deepEqual(seen,observations);
 assert.equal(ranges.at(-1).end,ranges.at(-1).total);assert.deepEqual(out.result.claims,[finding]);
});

 test("R2 repairs the observed unsupported path and symbol using saved source without page replay",async()=>{
 const {makeScoutContinuationInvoke,beginScoutSourceProofRepair}=require("../control/role-work-item/adapters/code-scout-work-item-adapter.js");
 const {makeToolResult}=require("../control/read-only-tool-runtime-base.js");
 const content="function actual(){return true;}";const read=makeToolResult("source.read",{path:"a.js",content,sha256:"a".repeat(64),size:content.length,truncated:false});
 const task={original_system:"Trace actual source",original_user:JSON.stringify({task:"Trace actual"}),completed_tool_observations:[{round:1,results:[{request:{tool:"source.read"},result:read}]}],registered_tool_evidence:[]};
 const ids=[read.evidence_id],prompt={system:"Continue",user:JSON.stringify({task,registered_evidence:[]})};
 const bad={relevant_files:["a.js",".test.cjs"],call_path:["a.js:invented"],excluded_files:[],unknowns:[],contract_mismatch:null,claims:[]},good={...bad,relevant_files:["a.js"],call_path:["a.js:actual"]};
 const progress=beginScoutSourceProofRepair(prompt,ids,[],bad);let calls=0;
 const invoke=makeScoutContinuationInvoke(async p=>{calls++;const x=JSON.parse(p.user);assert.equal(x.evidence_pages,undefined);assert.deepEqual(x.rejected_synthesis_data_only,bad);assert.equal(x.actual_source_locators[0].path,"a.js");assert.equal(x.source_proof_issues.length,2);return {status:"COMPLETE",result:good};},ids,[]);
 const out=await invoke(prompt,{previousProgress:JSON.parse(JSON.stringify(progress))});assert.equal(calls,1);assert.equal(out.status,"COMPLETE");assert.deepEqual(out.result,good);
 const stuck=makeScoutContinuationInvoke(async()=>({status:"COMPLETE",result:bad}),ids,[]);await assert.rejects(stuck(prompt,{previousProgress:progress}),/SCOUT_RECOVERY_SOURCE_PROOF_INCOMPLETE/);
});

test("R2 repairs only unsupported call nodes while retaining all existing candidate findings",async()=>{
 const {makeScoutContinuationInvoke,beginScoutSourceProofRepair}=require("../control/role-work-item/adapters/code-scout-work-item-adapter.js");
 const {makeToolResult}=require("../control/read-only-tool-runtime-base.js");
 const content="function actual(){return true;} function caller(){return actual();}";const read=makeToolResult("source.read",{path:"a.js",content,sha256:"a".repeat(64),size:content.length,truncated:false});
 const task={original_system:"Trace actual source",original_user:JSON.stringify({task:"Trace actual"}),completed_tool_observations:[{round:1,results:[{request:{tool:"source.read"},result:read}]}],registered_tool_evidence:[]};
 const ids=[read.evidence_id],prompt={system:"Continue",user:JSON.stringify({task,registered_evidence:[]})};
 const bad={relevant_files:["a.js"],call_path:["a.js:caller","a.js:invented"],excluded_files:[],unknowns:["Uninspected callers remain unknown"],contract_mismatch:null,claims:[]};
 const progress=beginScoutSourceProofRepair(prompt,ids,[],bad),partial={relevant_files:[],call_path:["a.js:caller","a.js:actual"],excluded_files:[],unknowns:[],contract_mismatch:null,claims:[]};
 const invoke=makeScoutContinuationInvoke(async p=>{const x=JSON.parse(p.user);assert.equal(p.scoutPageFinal,true);assert.equal(x.rejected_synthesis_data_only,undefined);assert.deepEqual(x.current_call_path,bad.call_path);assert.deepEqual(x.unresolved_source_spans.map(s=>({path:s.path,evidence_id:s.evidence_id,content:s.content})),[{path:"a.js",evidence_id:read.evidence_id,content}]);assert.ok(!x.actual_source_locators[0].exact_symbol_locators.some(l=>l.symbol==="invented"));return {status:"COMPLETE",result:partial};},ids,[]);
 assert.deepEqual(await invoke(prompt,{previousProgress:progress}),{status:"COMPLETE",result:{...bad,call_path:partial.call_path}});
 for(const invalid of [{...partial,call_path:["a.js:actual"]},{...partial,unknowns:["changed"]}])await assert.rejects(makeScoutContinuationInvoke(async()=>({status:"COMPLETE",result:invalid}),ids,[])(prompt,{previousProgress:progress}),/SCOUT_RECOVERY_SOURCE_PROOF_INCOMPLETE/);
});

 test("R7 rejects missing INFERENCE evidence and corrects the same unfinished response before checkpointing",async()=>{
 const {makeReviewerContinuationInvoke}=require("../control/role-work-item/adapters/local-reviewer-work-item-adapter.js");
 const ids=["EVI_"+ "1".repeat(24)],claim={type:"INFERENCE",statement:"The requested behavior follows from the supplied source."};
 let calls=0;const prompt={system:"Review",user:JSON.stringify({registered_evidence_ids:ids})};
 const ctx={previousProgress:{}};
 const run=makeReviewerContinuationInvoke(async packet=>{
   calls++;
   if(calls===1)return {status:"CONTINUE",progress:{completed_claims:[claim],evidence_refs:[],remaining_work:"Review other paths"}};
   assert.match(JSON.parse(packet.user).review_step_control.policy,/INFERENCE_EVIDENCE_REQUIRED:0/);
   assert.deepEqual(JSON.parse(packet.user).runtime_rejected_review_data_only.validation_diagnostics,["ROLE_CLAIM_EVIDENCE_INVALID:local_reviewer:INFERENCE_EVIDENCE_REQUIRED:0"]);
   return {status:"CONTINUE",progress:{completed_claims:[{...claim,evidence_refs:ids}],evidence_refs:ids,remaining_work:"Review other paths"}};
 },ids,[]);
 const result=await run(prompt,ctx);assert.equal(calls,2);assert.equal(result.status,"CONTINUE");assert.deepEqual(result.progress.completed_claims,[{...claim,evidence_refs:ids}]);
 const refused=makeReviewerContinuationInvoke(async()=>({status:"CONTINUE",progress:{completed_claims:[claim],evidence_refs:[],remaining_work:"Review other paths"}}),ids,[]);
 await assert.rejects(refused(prompt,ctx),/INFERENCE_EVIDENCE_REQUIRED:0/);
 });

test("R7 direct API review target stays bound through existing scoped source and receipt continuation",async()=>{
 const {makeReviewerContinuationInvoke}=require("../control/role-work-item/adapters/local-reviewer-work-item-adapter.js");
 const {registerEvidenceList}=require("../control/evidence-registry.js");
 const check={kind:"deterministic_sandbox_check",name:"unit",check_type:"UNIT",configured:true,executed:true,timed_out:false,status:"PASS",code:0,exit_code:0};
 for(const candidate of [false,true]){
  const target=candidate?{kind:"ISOLATED_CANDIDATE",candidate_id:"patch_"+"a".repeat(24),candidate_hash:"b".repeat(64)}:{kind:"BASELINE_SOURCE"};
  const source=candidate?{kind:"isolated_candidate_change",value:{candidate_id:target.candidate_id,candidate_hash:target.candidate_hash,operations:[{type:"create",path:"a.js",content:"module.exports=()=>1;"}]}}:{kind:"initial_source",value:{path:"a.js",content:"module.exports=()=>1;"}};
  const records=registerEvidenceList("LOCAL_RUNTIME",[check,source]),ids=records.map(r=>r.evidence_id),views=records.map(({integrity,...r})=>r);
  const task={original_system:"Review the actual target",original_user:{requirement_input:{raw_request:"Return 1"},review_target:target,verification_evidence:{registered_evidence_refs:ids}},completed_tool_observations:[],registered_tool_evidence:[],continuation_instruction:"Continue"};
  const prompt={system:"Review",user:JSON.stringify({task,registered_evidence:views,registered_evidence_ids:ids})};
  let calls=0;const run=makeReviewerContinuationInvoke(async p=>{
   calls++;const input=JSON.parse(p.user);assert.deepEqual(input.review_target,target);
   if(calls===1){assert.equal(p.reviewSourceScope,true);assert.deepEqual(input.registered_evidence_ids,[ids[1]]);return {status:"COMPLETE",result:{verdict:"PASS",decision:"DONE",claims:[{type:"INFERENCE",statement:"The function returns 1.",evidence_refs:[ids[1]],comparison:{condition:"invoke function",expected:"1",observed:"1",requirement_quote:"Return 1",source_quote:"module.exports=()=>1;",source_ref:ids[1]}}]}};}
   assert.ok(input.committed_claims.some(c=>c.evidence_refs.includes(ids[0])));
   return {status:"COMPLETE",result:{verdict:"PASS",decision:"DONE",claims:[]}};
  },ids,records);
  let out=await run(prompt,{previousProgress:{}});assert.equal(calls,0);assert.equal(out.progress.completed_claims.length,1);
  out=await run(prompt,{previousProgress:JSON.parse(JSON.stringify(out.progress))});assert.equal(calls,1);assert.equal(out.status,"CONTINUE");
  out=await run(prompt,{previousProgress:JSON.parse(JSON.stringify(out.progress))});assert.equal(calls,2);assert.equal(out.status,"COMPLETE");
  // A forged target cannot enter the scoped path. The original wrapper is retained.
  const mismatched={...task,original_user:{...task.original_user,review_target:candidate?{...target,candidate_hash:"wrong"}:{kind:"BASELINE_SOURCE",candidate_id:"unexpected"}}};
  let fallback=0;
  await makeReviewerContinuationInvoke(async p=>{fallback++;assert.equal(p.reviewSourceScope,undefined);assert.equal(JSON.parse(p.user).task.original_user.review_target.kind,target.kind);return {status:"COMPLETE",result:{verdict:"UNKNOWN",decision:"DONE",claims:[]}};},ids,records)({...prompt,user:JSON.stringify({task:mismatched,registered_evidence:views,registered_evidence_ids:ids})},{previousProgress:{}});
  assert.equal(fallback,1);
 }
});

test("R2 source-proof correction uses actual rejected output and preserves the ordered supported nodes",async()=>{
 const {makeScoutContinuationInvoke,beginScoutSourceProofRepair}=require("../control/role-work-item/adapters/code-scout-work-item-adapter.js");
 const {makeToolResult}=require("../control/read-only-tool-runtime-base.js");
 const source="function caller(){return actual();} function actual(){return final();} function final(){return 1;}";
 const read=makeToolResult("source.read",{path:"a.js",content:source,sha256:"a".repeat(64),size:source.length,truncated:false});
 const task={original_system:"Trace actual source",original_user:JSON.stringify({task:"Trace the call from caller to final"}),completed_tool_observations:[{round:1,results:[{request:{tool:"source.read"},result:read}]}],registered_tool_evidence:[]};
 const ids=[read.evidence_id],prompt={system:"Continue",user:JSON.stringify({task,registered_evidence:[]})};
 const candidate={relevant_files:["a.js"],call_path:["a.js:caller","a.js:invented","a.js:final"],excluded_files:[],unknowns:["No external callers inspected"],contract_mismatch:null,claims:[]};
 const partial={relevant_files:[],call_path:["a.js:caller","a.js:actual","a.js:final"],excluded_files:[],unknowns:[],contract_mismatch:null,claims:[]};
 const reversed={...partial,call_path:["a.js:final","a.js:actual","a.js:caller"]};
 const prior=beginScoutSourceProofRepair(prompt,ids,[],candidate);let calls=0;
 const invoke=makeScoutContinuationInvoke(async p=>{
  const input=JSON.parse(p.user);calls++;
  assert.ok(input.unresolved_source_spans.some(x=>x.content.includes("actual")));
  if(calls===1)return {status:"COMPLETE",result:reversed};
  assert.equal(input.proof_repair_feedback.reason,"SUPPORTED_CALL_PATH_ORDER_OR_NODE_LOST");
  assert.deepEqual(input.proof_repair_feedback.rejected_output_data_only.result,reversed);
  return {status:"COMPLETE",result:partial};
 },ids,[]);
 const out=await invoke(prompt,{previousProgress:prior});
 assert.equal(calls,2);assert.deepEqual(out,{status:"COMPLETE",result:{...candidate,call_path:partial.call_path}});
});


test("reordered progress object keys do not masquerade as semantic work",async()=>{
 const s=store();const initial={completed:1,remaining:{path:"a.js",task:"verify"}};
 const req=base(s,async({step})=>({status:STATUS.CONTINUE,progress:step===1?initial:{remaining:{task:"verify",path:"a.js"},completed:1}}));
 await continueWorkItem(req);await assert.rejects(continueWorkItem(req),{code:"NO_SEMANTIC_PROGRESS"});
 const saved=[...s.records.values()][0];assert.equal(saved.steps,1);assert.deepEqual(saved.progress,initial);
});

test("reviewer missing evidence requests are continued without inventing a new claim",async()=>{const {makeReviewerContinuationInvoke}=require("../control/role-work-item/adapters/local-reviewer-work-item-adapter.js");const id="EVI_"+"a".repeat(24),request={tool:"evidence.read",arguments:{evidence_id:id},reason:"Need original observation"};const packet={system:"Review assigned requirement",user:JSON.stringify({registered_evidence_ids:[id]})};const out=await makeReviewerContinuationInvoke(async p=>{assert.equal(p.allowParentEvidenceRequests,true);return {status:"CONTINUE",progress:{completed_claims:[],evidence_refs:[],remaining_work:"Inspect the missing record",missing_evidence_requests:[request]}};},[id],[],{evidenceTools:["evidence.read"]})(packet,{previousProgress:{}});assert.deepEqual(out.progress.missing_evidence_requests,[request]);assert.deepEqual(out.progress.completed_claims,[]);await assert.rejects(makeReviewerContinuationInvoke(async()=>({status:"CONTINUE",progress:{completed_claims:[],evidence_refs:[],remaining_work:"request",missing_evidence_requests:[{...request,tool:"file.write"}]}}),[id],[],{evidenceTools:["evidence.read"]})(packet,{previousProgress:{}}),/WORK_ITEM_EVIDENCE_REQUEST_INVALID/);});

test("source scope repairs missing and forged comparisons without imposing comparison on synthesis",async()=>{
 const {makeReviewerContinuationInvoke}=require("../control/role-work-item/adapters/local-reviewer-work-item-adapter.js");
 const {registerEvidenceList}=require("../control/evidence-registry.js");
 const {reviewerWorkItemResponseFormat}=require("../adapters/command-model-gate.js");
 const records=registerEvidenceList("LOCAL_RUNTIME",[{kind:"observed_candidate_source",value:{files:[{path:"a.js",source:"module.exports=()=>1;"}]}},{kind:"deterministic_sandbox_check",name:"unit",check_type:"UNIT",configured:true,executed:true,timed_out:false,status:"PASS",exit_code:0}]);
 const ids=records.map(r=>r.evidence_id),views=records.map(({integrity,...r})=>r);
 const task={original_system:"Review",original_user:{requirement_input:{raw_request:"Return 1"},verification_evidence:{registered_evidence_refs:ids}},completed_tool_observations:[],registered_tool_evidence:[],continuation_instruction:"Continue"};
 const prompt={system:"Review",user:JSON.stringify({task,registered_evidence:views,registered_evidence_ids:ids})};
 for(const invalid of [undefined,{condition:"invoke",expected:"1",observed:"1",requirement_quote:"invented",source_quote:"module.exports=()=>1;",source_ref:ids[0]},{condition:"invoke",expected:"1",observed:"1",requirement_quote:"Return 1",source_quote:"invented",source_ref:ids[0]}]){
  let calls=0;
  const comparison={condition:"invoke",expected:"1",observed:"1",requirement_quote:"Return 1",source_quote:"module.exports=()=>1;",source_ref:ids[0]};
  const invoke=makeReviewerContinuationInvoke(async p=>{
    calls++;
    if(p.reviewSynthesis)return {status:"COMPLETE",result:{verdict:"PASS",decision:"DONE",claims:[]}};
    if(calls===2)assert.match(JSON.parse(p.user).review_step_control.policy,/REVIEW_SOURCE_COMPARISON_UNSUPPORTED/);
    return {status:"COMPLETE",result:{verdict:"PASS",decision:"DONE",claims:[{type:"INFERENCE",statement:"Return 1",evidence_refs:[ids[0]],comparison:calls===1?invalid:comparison}]}};
  },ids,records);
  let out=await invoke(prompt,{previousProgress:{}});
  assert.equal(calls,2);assert.equal(out.progress.completed_claims[0].comparison.observed,"1");
  out=await invoke(prompt,{previousProgress:JSON.parse(JSON.stringify(out.progress))});
  out=await invoke(prompt,{previousProgress:JSON.parse(JSON.stringify(out.progress))});
  assert.equal(out.status,"COMPLETE");assert.equal(calls,3);
 }
 const items=(source,synthesis)=>reviewerWorkItemResponseFormat(ids,true,true,source,synthesis).schema.oneOf[0].properties.progress.properties.completed_claims.items.anyOf[0];
 assert.ok(items(true,false).required.includes("comparison"));assert.ok(!items(false,true).required.includes("comparison"));
});

test("source scope binds structural comparison markers to the admitted record",async()=>{
 const {makeReviewerContinuationInvoke}=require("../control/role-work-item/adapters/local-reviewer-work-item-adapter.js");
 const {registerEvidenceList}=require("../control/evidence-registry.js");
 const records=registerEvidenceList("LOCAL_RUNTIME",[{kind:"observed_candidate_source",value:{files:[{path:"a.js",source:"module.exports=()=>1;"}]}},{kind:"deterministic_sandbox_check",name:"unit",check_type:"UNIT",configured:true,executed:true,timed_out:false,status:"PASS",exit_code:0}]);
 const ids=records.map(r=>r.evidence_id),views=records.map(({integrity,...r})=>r),task={original_system:"Review",original_user:{requirement_input:{raw_request:"Return 1"},verification_evidence:{registered_evidence_refs:ids}},completed_tool_observations:[],registered_tool_evidence:[],continuation_instruction:"Continue"};
 const prompt={system:"Review",user:JSON.stringify({task,registered_evidence:views,registered_evidence_ids:ids})};let calls=0;
 const run=makeReviewerContinuationInvoke(async p=>{
  calls++;const input=JSON.parse(p.user);assert.match(input.review_step_control.policy,/SOURCE_EVIDENCE/);
  return {status:"COMPLETE",result:{verdict:"UNKNOWN",decision:"DONE",claims:[{type:"INFERENCE",statement:"The source returns one.",evidence_refs:[ids[0]],comparison:{condition:"invoke",expected:"1",observed:"1",requirement_quote:"ASSIGNED_REQUIREMENT",source_quote:"module.exports=()=>1;",source_ref:"SOURCE_EVIDENCE"}}]}};
 },ids,records);
 const out=await run(prompt,{previousProgress:{}}),claim=out.progress.completed_claims[0];
 assert.equal(calls,1);assert.equal(claim.comparison.source_ref,ids[0]);assert.equal(claim.comparison.requirement_quote,"Return 1");assert.equal(claim.comparison.expected,"1");
});
