"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {runLocalReviewerBenchmark,benchmarkFixture,verificationRecords}=require("../control/local-reviewer-benchmark.js");
const {compileInvocation}=require("../control/invocation-compiler.js");
const {getRoleRuntimeBudget}=require("../control/role-runtime-budgets.js");

test("Local Reviewer invocation requires canonical verdict decision claims fields",()=>{
  const compiled=compileInvocation("local_reviewer",{task:"review completion evidence"});
  assert.match(compiled.system,/OUTPUT_FIELDS=verdict,decision,claims/);
  assert.match(compiled.system,/type field exactly equal to one of FACT, INFERENCE, HYPOTHESIS, UNKNOWN, REJECTED/);
  assert.match(compiled.system,/INSUFFICIENT_EVIDENCE is a decision\/verdict state, not a claim type/);
  assert.match(compiled.system,/Do not use claim, status, support, review_state, final_review_state, or material_claims as substitutes/);
  assert.match(compiled.system,/snapshot completeness NOT_VERIFIED is an unknown coverage state/);
  assert.match(compiled.system,/nonzero exit is not a successful check/);
  assert.match(compiled.system,/passing public test establishes only that test's asserted cases/);
  assert.match(compiled.system,/never describe the candidate as satisfying the whole contract/);
});

test("Local Reviewer benchmark uses fresh no-tool strict-evidence production path",async()=>{
  const seen=[];
  const ids=verificationRecords().map(x=>x.evidence_id);
  const budget=getRoleRuntimeBudget("local_reviewer");
  let tick=100;
  const clock={now(){tick+=50;return tick;}};
  const aiCore={call:async(role,opts)=>{
    seen.push({role,opts});
    assert.equal(role,"local_reviewer");
    assert.match(opts.system,/REGISTERED_EVIDENCE_IDS=/);
    for(const id of ids)assert.match(opts.system,new RegExp(id));
    assert.equal(opts.maxTokens,budget.max_tokens);
    assert.equal(opts.timeoutMsOverride,budget.turn_timeout_ms);
    const user=JSON.parse(opts.user);
    assert.equal(Array.isArray(user.verification_evidence),true);
    return {
      alias:"debugai/local-reviewer",
      model:"ministral//models/Ministral-3-8B-Reasoning-2512-Q4_K_M.gguf",
      attempts:1,
      telemetry:{prompt_tokens:100,completion_tokens:20,total_tokens:120,prompt_eval_ms:30,decode_ms:40,role_wall_ms:75,cache_hit_tokens:80,cache_miss_tokens:20,prefix_hash:"measured-prefix"},
      content:JSON.stringify({verdict:"PASS",decision:"DONE",claims:[{type:"FACT",statement:"verification passed",evidence_refs:[ids[0]]}]}),
      control_plane:{effective_timeout_ms:budget.turn_timeout_ms,max_tokens:7192,runtime_context_tokens:8192,selected_skill_ids:["fresh-context-review"],role_contract_version:"debugai.role-contract/v2"},
    };
  }};
  const out=await runLocalReviewerBenchmark({aiCore,fixture:benchmarkFixture(),clock});
  assert.equal(seen.length,1);
  assert.equal(out.completed,true);
  assert.equal(out.fresh_context,true);
  assert.equal(out.authority,"MEASUREMENT_ONLY");
  assert.equal(out.elapsed_ms,50);
  assert.equal(out.runtime_budget.max_tokens,budget.max_tokens);
  assert.equal(out.runtime_budget.effective_max_tokens,7192);
  assert.equal(out.runtime_budget.runtime_context_tokens,8192);
  assert.equal(out.runtime_budget.configured_timeout_ms,budget.turn_timeout_ms);
  assert.equal(out.runtime_budget.qualification,budget.qualification);
  assert.equal(out.contract.strict_evidence_refs,true);
  assert.equal(out.contract.tool_calls,0);
  assert.equal(out.review.verdict,"PASS");
  assert.equal(out.review.decision,"DONE");
  assert.equal(out.review.claims_count,1);
  assert.deepEqual(out.review.claim_types,["FACT"]);
  assert.equal(out.telemetry.prompt_tokens_known_sum,100);
  assert.equal(out.telemetry.completion_tokens_known_sum,20);
  assert.equal(out.telemetry.prompt_eval_ms_known_sum,30);
  assert.equal(out.telemetry.decode_ms_known_sum,40);
  assert.equal(out.telemetry.role_wall_ms_known_sum,75);
  assert.equal(out.telemetry.cache_hit_ratio,0.8);
  assert.equal(out.telemetry.prefix_stable,true);
});

test("Local Reviewer benchmark leaves unavailable provider telemetry incomplete",async()=>{
  const aiCore={call:async()=>({content:JSON.stringify({verdict:"UNKNOWN",decision:"INSUFFICIENT_EVIDENCE",claims:[{type:"UNKNOWN",statement:"Provider measurements unavailable"}]})})};
  const out=await runLocalReviewerBenchmark({aiCore});
  assert.equal(out.runtime_budget.effective_max_tokens,null);
  assert.equal(out.runtime_budget.runtime_context_tokens,null);
  assert.equal(out.telemetry.prompt_tokens_complete,false);
  assert.equal(out.telemetry.completion_tokens_complete,false);
  assert.equal(out.telemetry.cache_telemetry_complete,false);
  assert.equal(out.telemetry.cache_hit_ratio,null);
  assert.equal(out.telemetry.prefix_stable,null);
});

test("Local Reviewer benchmark fails closed when model cites unregistered evidence",async()=>{
  const aiCore={call:async()=>({content:JSON.stringify({verdict:"PASS",decision:"DONE",claims:[{type:"FACT",statement:"fabricated support",evidence_refs:["EVI_NOT_REGISTERED"]}]}),control_plane:{effective_timeout_ms:600000,selected_skill_ids:[]}})};
  await assert.rejects(()=>runLocalReviewerBenchmark({aiCore}),/ROLE_CLAIM_BINDING_INVALID:local_reviewer/);
});

test("Local Reviewer benchmark rejects claims missing canonical type",async()=>{
  const ids=verificationRecords().map(x=>x.evidence_id);
  const aiCore={call:async()=>({content:JSON.stringify({verdict:"PASS",decision:"DONE",claims:[{claim:"verification passed",evidence_refs:[ids[0]],support:"PASS"}]}),control_plane:{effective_timeout_ms:600000,selected_skill_ids:[]}})};
  await assert.rejects(()=>runLocalReviewerBenchmark({aiCore}),/ROLE_CLAIM_EVIDENCE_INVALID:local_reviewer:CLAIM_TYPE_INVALID:0/);
});

test("Local Reviewer benchmark rejects review_state material_claims substitute output",async()=>{
  const aiCore={call:async()=>({content:JSON.stringify({review_state:"review_pass",material_claims:[],final_review_state:"review_pass"}),control_plane:{effective_timeout_ms:600000,selected_skill_ids:[]}})};
  await assert.rejects(()=>runLocalReviewerBenchmark({aiCore}),/ROLE_REVIEW_VERDICT_REQUIRED:local_reviewer/);
});

test("Local Reviewer benchmark rejects missing canonical decision",async()=>{
  const aiCore={call:async()=>({content:JSON.stringify({verdict:"PASS",claims:[]}),control_plane:{effective_timeout_ms:600000,selected_skill_ids:[]}})};
  await assert.rejects(()=>runLocalReviewerBenchmark({aiCore}),/ROLE_REVIEW_DECISION_REQUIRED:local_reviewer/);
});

 test("independent reviewer oracle rejects false PASS and missing failure evidence",async()=>{
  const {assessReviewerQualification}=require("../control/local-reviewer-benchmark.js");
  const fixture=benchmarkFixture();fixture.checks[0]={...fixture.checks[0],status:"FAIL",code:1,exit_code:1,stdout:"",stderr:"assertion failed"};
  fixture.gates=require("../../orchestrator/verify-core.js").deterministicGateChecks(fixture.checks,fixture.invariants);
  const id=verificationRecords(fixture)[0].evidence_id;
  const measure=async(verdict,refs)=>runLocalReviewerBenchmark({fixture,aiCore:{call:async()=>({content:JSON.stringify({verdict,decision:"DONE",claims:[{type:"FACT",statement:"observed check",evidence_refs:refs}]})})}});
  const expected={expectedVerdict:"FAIL",requiredEvidenceIds:[id]};
  assert.equal(assessReviewerQualification(await measure("PASS",[id]),expected).qualified,false);
  assert.equal(assessReviewerQualification(await measure("FAIL",[verificationRecords(fixture)[1].evidence_id]),expected).qualified,false);
  assert.equal(assessReviewerQualification(await measure("FAIL",[id]),expected).qualified,true);
});

test("existing corpus produces actual failing and passing candidate checks without exposing oracle labels to the model",()=>{
 const {executeCorpusReviewCases}=require("../control/local-reviewer-benchmark.js");const cases=executeCorpusReviewCases("L1-02");assert.deepEqual(cases.map(c=>c.expectedVerdict),["FAIL","PASS","FAIL"]);assert.ok(cases[0].fixture.checks.some(c=>c.executed&&c.exit_code!==0));assert.ok(cases[1].fixture.checks.every(c=>c.executed&&c.exit_code===0));assert.ok(cases.every(c=>c.requiredEvidenceIds.length>0));assert.deepEqual(cases[2].fixture.checks.map(x=>x.status),["PASS","FAIL"]);assert.ok(cases.every(c=>c.fixture.candidate.files[0].sha256.length===64));
});

test("personal corpus CLI selects the existing explicit local physical model configuration",()=>{
 const {createPersonalReviewerBenchmarkAdapter}=require("../control/local-reviewer-benchmark.js");
 const env={DEBUG_AI_PERSONAL_DEVELOPMENT:"true",DEBUG_AI_CHAT_ENABLED:"true",DEBUG_AI_CORE_GATE_DISPATCH_MODE:"model_gates",DEBUG_AI_COMMAND_EXTERNAL_QUALIFICATION:"false",DEBUG_AI_CORE_CONTEXT_TOKENS:"8192",DEBUG_AI_CORE_URL:"http://127.0.0.1:18184",AI_CORE_API_KEY:"fixture-only",DEBUG_AI_COMMAND_MODEL_GATES:JSON.stringify({deepseek4b:{fixture:1},qwen38:{fixture:2},mimo9b:{fixture:3},dasd4b:{fixture:4}})};
 let calls=0;const createAdapter=options=>{calls++;assert.equal(options.personalDevelopment,true);assert.equal(options.commandExternalQualification,false);assert.equal(options.dispatchMode,"model_gates");assert.equal(options.runtimeContextTokens,8192);assert.equal(options.requireRuntimeContextQualification,true);assert.deepEqual(options.commandModelGates,JSON.parse(env.DEBUG_AI_COMMAND_MODEL_GATES));assert.equal(options.apiKey,"fixture-only");return {active_role_profile:"PERSONAL_DEVELOPMENT"};};
 assert.equal(createPersonalReviewerBenchmarkAdapter({env,createAdapter}).active_role_profile,"PERSONAL_DEVELOPMENT");
 for(const patch of [{DEBUG_AI_PERSONAL_DEVELOPMENT:"false"},{DEBUG_AI_COMMAND_EXTERNAL_QUALIFICATION:"true"},{DEBUG_AI_CORE_GATE_DISPATCH_MODE:"legacy"},{DEBUG_AI_CORE_INPUT_TOKEN_SHADOW:"true"},{DEBUG_AI_CHAT_ENABLED:"false"}])
   assert.throws(()=>createPersonalReviewerBenchmarkAdapter({env:{...env,...patch},createAdapter}),/REVIEW_PERSONAL_PROFILE_REQUIRED/);
 assert.throws(()=>createPersonalReviewerBenchmarkAdapter({env:{...env,DEBUG_AI_CORE_CONTEXT_TOKENS:"unknown"},createAdapter}),/REVIEW_PERSONAL_CONTEXT_REQUIRED/);
 assert.equal(calls,1);
});

test("review input distinguishes the desired contract from observed candidate source",async()=>{
 const {executeCorpusReviewCases}=require("../control/local-reviewer-benchmark.js");
 const c=executeCorpusReviewCases("L1-02").find(x=>x.variant==="false_green");
 const out=await runLocalReviewerBenchmark({fixture:c.fixture,aiCore:{call:async(role,opts)=>{
  const input=JSON.parse(opts.user);assert.equal(input.requirement_input.raw_request,c.fixture.candidate.contract);
  const source=input.verification_evidence.find(x=>x.payload.kind==="observed_candidate_source");
  assert.deepEqual(source.payload.value.files,c.fixture.candidate.files);assert.equal(Object.hasOwn(source.payload.value,"contract"),false);
  const failed=input.verification_evidence.find(x=>x.payload.status==="FAIL");
  return {content:JSON.stringify({verdict:"FAIL",decision:"DONE",claims:[{type:"FACT",statement:"Actual holdout failed",evidence_refs:[failed.evidence_id]}]})};
 }}});
 assert.equal(out.review.verdict,"FAIL");
});


test("direct qualification does not close a live retry-wait run",()=>{
 const {directQualificationSettled}=require("../control/local-reviewer-benchmark.js");
 const receipt=job_status=>({execution_finished:false,state:"RESOLVING",run_status:{durable:{job_status}}});
 assert.equal(directQualificationSettled(receipt("RETRY_WAIT")),false);
 assert.equal(directQualificationSettled(receipt("RUNNING")),false);
 assert.equal(directQualificationSettled(receipt("BLOCKED")),true);
 assert.equal(directQualificationSettled({...receipt("DONE"),execution_finished:true}),true);
});

test("personal reviewer benchmark uses the existing durable work-item and restores completed claims without replay",async()=>{
 const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
 const {RepoPolicy}=require("../repo-policy.js");
 const {WORK_ITEM_ENVELOPE}=require("../control/invocation-compiler.js");
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"review-measurement-")),runDir=path.join(root,"run");
 fs.mkdirSync(runDir);
 try{
  const repoPolicy=new RepoPolicy({workspaceRoot:root,allowlist:"run"});
  const fixture=benchmarkFixture(),ids=verificationRecords(fixture).map(r=>r.evidence_id);
  const first={type:"FACT",statement:"Observed the recorded unit check.",evidence_refs:[ids[0]]};
  const second={type:"FACT",statement:"Observed the invariant receipt.",evidence_refs:[ids[1]]};
  let calls=0;
  const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",runtime_route_binding:"test-local-only",call:async(role,opts)=>{
   assert.equal(role,"local_reviewer");assert.equal(opts.outputEnvelope,WORK_ITEM_ENVELOPE);
   assert.match(JSON.parse(opts.user).review_step_control.policy,/OUTPUT_LIMIT_RECOVERY/);
   const input=JSON.parse(opts.user);assert.deepEqual(input.registered_evidence_ids,ids);
   calls++;
   if(calls===1)return {model:"fixture-model",content:JSON.stringify({status:"CONTINUE",progress:{completed_claims:[first],evidence_refs:[ids[0]],remaining_work:"Review invariants"}})};
   assert.deepEqual(input.previous_progress.completed_claims,[first]);
   return {model:"fixture-model",content:JSON.stringify({status:"COMPLETE",result:{verdict:"PASS",decision:"DONE",claims:[second]}})};
  }};
  const out=await runLocalReviewerBenchmark({aiCore,fixture,runDir,repoPolicy});
  assert.equal(calls,2);assert.equal(out.role_work_item.status,"COMPLETE");
  assert.equal(out.role_work_item.steps,2);assert.deepEqual(out.validated_output.claims,[first,second]);
  const restored=await runLocalReviewerBenchmark({aiCore,fixture,runDir,repoPolicy});
  assert.equal(calls,2);assert.equal(restored.role_work_item.run_id,out.role_work_item.run_id);
  assert.deepEqual(restored.validated_output,out.validated_output);
  const changed={...fixture,invariants:{...fixture.invariants,pass:false}};
  await assert.rejects(()=>runLocalReviewerBenchmark({aiCore,fixture:changed,runDir,repoPolicy}),/REVIEW_MEASUREMENT_INPUT_MISMATCH/);
  assert.equal(calls,2);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test("personal corpus resume preserves actual test receipts without executing tests again",()=>{
 const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),cp=require("node:child_process");
 const {RepoPolicy}=require("../repo-policy.js"),{loadOrExecuteCorpusReviewCase}=require("../control/local-reviewer-benchmark.js");
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"review-corpus-resume-")),runDir=path.join(root,"run");
 fs.mkdirSync(runDir);
 const policy=new RepoPolicy({workspaceRoot:root,allowlist:"run"});
 const opts={caseId:"L1-02",variant:"false_green",runDir,repoPolicy:policy};
 try{
  const first=loadOrExecuteCorpusReviewCase(opts);
  assert.deepEqual(first.fixture.checks.map(x=>x.status),["PASS","FAIL"]);
  const spawn=cp.spawnSync;
  cp.spawnSync=()=>{throw Error("CORPUS_REEXECUTED");};
  try{
   assert.deepEqual(loadOrExecuteCorpusReviewCase(opts),first);
   assert.throws(()=>loadOrExecuteCorpusReviewCase({...opts,variant:"reference"}),/REVIEW_CORPUS_OBSERVATION_MISMATCH/);
  }finally{cp.spawnSync=spawn;}
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});

 test("benchmark uses the existing typed runtime check receipt for source review",()=>{
 const fixture=benchmarkFixture();const records=verificationRecords({...fixture,candidate:{files:[{path:"core.js",source:"return fn();"}]}});
 assert.equal(records[0].payload.kind,"deterministic_sandbox_check");
 assert.equal(records[0].payload.executed,true);assert.equal(records[0].payload.exit_code,0);
 assert.equal(records[1].payload.kind,"observed_candidate_source");
 assert.equal(fixture.checks[0].kind,undefined,"do not mutate preserved receipts");
 });

test("direct R7 request names actual target and preserves the caller contract",()=>{
 const {directReviewerRequest}=require("../control/local-reviewer-benchmark.js");
 const contract="preserve exact behavior",candidate={id:"candidate-1",candidate_hash:"hash-1"};
 const baseline=directReviewerRequest(contract);
 assert.match(baseline.task,/existing baseline source \(no candidate patch\)/);assert.ok(baseline.task.includes(contract));assert.deepEqual(baseline.paths,["src/index.cjs"]);assert.equal(Object.hasOwn(baseline,"candidate_id"),false);
 const patch=directReviewerRequest(contract,{candidate});assert.match(patch.task,/this isolated candidate/);assert.equal(patch.candidate_id,candidate.id);assert.equal(patch.candidate_hash,candidate.candidate_hash);
 const source=directReviewerRequest(contract,{sourceOnly:true});assert.equal(source.review_mode,"SOURCE_ONLY");assert.match(source.task,/Do not execute tests/);
 const insufficient=directReviewerRequest(contract,{insufficient:true});assert.match(insufficient.task,/unavailable checks/);assert.equal(Object.hasOwn(insufficient,"candidate_id"),false);
});
test("direct R7 receipt rejects missing or mismatched target identity",()=>{
 const {directReviewerTargetMatches}=require("../control/local-reviewer-benchmark.js");
 const candidate={id:"candidate-1",candidate_hash:"hash-1"},target={kind:"ISOLATED_CANDIDATE",candidate_id:candidate.id,candidate_hash:candidate.candidate_hash};
 assert.equal(directReviewerTargetMatches({review_target:{kind:"BASELINE_SOURCE"}}),true);assert.equal(directReviewerTargetMatches({}),false);assert.equal(directReviewerTargetMatches({review_target:{kind:"BASELINE_SOURCE"},candidate_ref:{id:"unexpected"}}),false);assert.equal(directReviewerTargetMatches({review_target:target}),false);
 assert.equal(directReviewerTargetMatches({review_target:target},candidate),true);assert.equal(directReviewerTargetMatches({review_target:{...target,candidate_hash:"wrong"}},candidate),false);assert.equal(directReviewerTargetMatches({review_target:{kind:"BASELINE_SOURCE"}},candidate),false);
});


test("direct baseline R7 must cite the exact selected implementation, not only a failing test",()=>{
 const {directReviewerSourceCited}=require("../control/local-reviewer-benchmark.js");
 const source="module.exports=a=>a.length?a[a.length-1]:null;",sha256=require("node:crypto").createHash("sha256").update(source).digest("hex");
 const v={scope:{files:[{path:"src/index.cjs",sha256}]},local_review:{claims:[{type:"FACT",evidence_refs:["EVI_test"]}]},review_evidence:{records:[{evidence_id:"EVI_source",payload:{kind:"initial_source",value:{path:"src/index.cjs",content:source,sha256,truncated:false}}}],tool_records:[]}};
 assert.equal(directReviewerSourceCited(v,source),false);
 v.local_review.claims.push({type:"INFERENCE",evidence_refs:["EVI_source"]});
 assert.equal(directReviewerSourceCited(v,source),true);
 assert.equal(directReviewerSourceCited({...v,scope:{files:[]}},source),false);
 assert.equal(directReviewerSourceCited(v,source+"\n"),false);
 v.review_evidence.records[0].payload.value.truncated=true;
 assert.equal(directReviewerSourceCited(v,source),false);
});


test("focused acceptance evidence binds the original task and same source, not a fabricated requirement",()=>{
 const {focusedAcceptanceRecords}=require("../control/local-reviewer-benchmark.js"),crypto=require("node:crypto");
 const source="function f(){return 7}",fixture={...benchmarkFixture(),candidate:{contract:"A returns 7; B throws",candidate_id:"patch_a",candidate_hash:"a".repeat(64),files:[{path:"a.js",source,sha256:crypto.createHash("sha256").update(source).digest("hex")}]}};
 const criterion={acceptance_id:"A",requirement:"A returns 7",verification:"Trace first return"};
 const [anchor,artifact]=focusedAcceptanceRecords(fixture,criterion);assert.equal(anchor.payload.value.task,fixture.candidate.contract);assert.equal(anchor.payload.value.source_evidence_id,artifact.evidence_id);assert.equal(artifact.payload.value.files[0].source,source);
 assert.throws(()=>focusedAcceptanceRecords(fixture,{...criterion,requirement:"invented"}),/REVIEW_ACCEPTANCE_INPUT_INVALID/);
 fixture.candidate.files[0].source="changed";assert.throws(()=>focusedAcceptanceRecords(fixture,criterion),/REVIEW_ACCEPTANCE_SOURCE_INVALID/);
});


test("focused saved-candidate measurement invokes the existing reviewer with two real anchors and rejects a fabricated source quote",async()=>{
 const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
 const {RepoPolicy}=require("../repo-policy.js"),{focusedAcceptanceRecords}=require("../control/local-reviewer-benchmark.js");
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"review-criterion-")),runDir=path.join(root,"run");fs.mkdirSync(runDir);
 try{
  const repoPolicy=new RepoPolicy({workspaceRoot:root,allowlist:"run"}),source="function f(){return 7}",criterion={acceptance_id:"A",requirement:"A returns 7",verification:"Trace the first return"};
  const fixture={...benchmarkFixture(),candidate:{contract:"A returns 7; B throws",candidate_id:"patch_a",candidate_hash:"a".repeat(64),files:[{path:"a.js",source,sha256:crypto.createHash("sha256").update(source).digest("hex")}]}};
  const [req,artifact]=focusedAcceptanceRecords(fixture,criterion),ids=[req.evidence_id,artifact.evidence_id];let calls=0;
  const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",runtime_route_binding:"test-local-only",call:async(role,opts)=>{
   calls++;assert.equal(role,"local_reviewer");const p=JSON.parse(opts.user);assert.deepEqual(p.registered_evidence_ids,ids);assert.deepEqual(p.assigned_acceptance_requirements,[criterion]);assert.equal(p.requirement_input.raw_request,fixture.candidate.contract);assert.equal(p.verification_evidence.length,2);
   if(calls===2)assert.ok(p.runtime_rejected_review_data_only.invalid_source_comparisons.length);
   return {model:"fixture-model",content:JSON.stringify({status:"COMPLETE",result:{verdict:"PASS",decision:"DONE",claims:[{type:"INFERENCE",statement:"ASSIGNED_CRITERION: the first return produces 7",evidence_refs:[artifact.evidence_id],comparison:{condition:"A",expected:"7",observed:"7",requirement_quote:"ASSIGNED_REQUIREMENT",source_quote:calls===1?"return 999":"return 7",source_ref:artifact.evidence_id}}]}})};
  }};
  const out=await runLocalReviewerBenchmark({aiCore,fixture,runDir,repoPolicy,acceptanceCriterion:criterion});assert.equal(calls,2);assert.equal(out.acceptance_review.complete,true);assert.equal(out.validated_output.claims[0].comparison.source_quote,"return 7");assert.equal(out.validated_output.claims[0].comparison.requirement_quote,criterion.requirement);assert.equal(out.validated_output.claims[0].statement,"ACCEPTANCE A: the first return produces 7");assert.deepEqual(new Set(out.validated_output.claims[0].evidence_refs),new Set(ids));
  const restored=await runLocalReviewerBenchmark({aiCore,fixture,runDir,repoPolicy,acceptanceCriterion:criterion});assert.equal(calls,2);assert.deepEqual(restored.validated_output,out.validated_output);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test("single-criterion reviewer binds a verbatim requirement without a redundant label or anchor, but never relabels another criterion",async()=>{
 const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
 const {RepoPolicy}=require("../repo-policy.js"),{focusedAcceptanceRecords}=require("../control/local-reviewer-benchmark.js");
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"review-exact-criterion-"));
 try{
  for(const invalid of [null,"wrong_label","wrong_requirement","wrong_source_quote","missing_observed"]){
   const runDir=path.join(root,invalid||"valid");fs.mkdirSync(runDir);
   const repoPolicy=new RepoPolicy({workspaceRoot:root,allowlist:invalid||"valid"}),source="function f(){return 7}",criterion={acceptance_id:"A",requirement:"A returns 7",verification:"Trace the first return"};
   const fixture={...benchmarkFixture(),candidate:{contract:"A returns 7; B throws",candidate_id:"patch_a",candidate_hash:"a".repeat(64),files:[{path:"a.js",source,sha256:crypto.createHash("sha256").update(source).digest("hex")}]}};
   const [req,artifact]=focusedAcceptanceRecords(fixture,criterion);let calls=0;
   const claim={type:"INFERENCE",statement:invalid==="wrong_label"?"ACCEPTANCE B: the first return produces 7":"the first return produces 7",evidence_refs:[artifact.evidence_id],comparison:{condition:"A",expected:"7",observed:invalid==="missing_observed"?"":"7",requirement_quote:invalid==="wrong_requirement"?"B throws":criterion.requirement,source_quote:invalid==="wrong_source_quote"?"return 999":"return 7",source_ref:artifact.evidence_id}};
   const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",runtime_route_binding:"test-local-only",call:async()=>{calls++;return {model:"fixture-model",content:JSON.stringify({status:"COMPLETE",result:{verdict:"PASS",decision:"DONE",claims:[claim]}})};}};
   const run=()=>runLocalReviewerBenchmark({aiCore,fixture,runDir,repoPolicy,acceptanceCriterion:criterion});
   if(invalid){await assert.rejects(run(),/REVIEW_SOURCE_COMPARISON_UNSUPPORTED/);assert.equal(calls,2);}
   else{
    const out=await run();assert.equal(calls,1);assert.equal(out.acceptance_review.complete,true);
    const c=out.validated_output.claims[0];assert.equal(c.statement,"ACCEPTANCE A: "+claim.statement);
    assert.deepEqual(c.comparison,claim.comparison);assert.deepEqual(new Set(c.evidence_refs),new Set([req.evidence_id,artifact.evidence_id]));
   }
  }
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
