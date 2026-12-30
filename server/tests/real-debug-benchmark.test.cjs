"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const b=require("../control/real-debug-benchmark.js"),s=require("../../scripts/real-debug-suite.cjs");
test("real suite requires actual sandbox assertions and completion receipt",()=>{
 const c=s.select("L1-01"),check={check_type:"UNIT",executed:true,status:"PASS",exit_code:0,timed_out:false,sandbox:{backend:"sidecar+landlock+seccomp"},stdout:s.marker(c.public_checks)};
 assert.equal(b.measuredTest({checks:[check]},c.public_checks),true);
 for(const delta of [{stdout:""},{executed:false},{timed_out:true},{sandbox:{backend:"fake"}},{exit_code:1}])assert.equal(b.measuredTest({checks:[{...check,...delta}]},c.public_checks),false);
 assert.equal(b.measuredTest({checks:[{...check,status:"FAIL",exit_code:1,stderr:"AssertionError"}]},c.public_checks,{red:true}),true);
 assert.equal(b.measuredTest({checks:[{...check,status:"FAIL",exit_code:1,stderr:"MODULE_NOT_FOUND"}]},c.public_checks,{red:true}),false);
});
test("fixed corpus and isolated public request cannot disclose private oracle",()=>{
 assert.equal(b.selectCases().length,50);assert.deepEqual(b.selectCases(["L5-01","L1-01"]),["L1-01","L5-01"]);assert.throws(()=>b.selectCases(["L1-01","L1-01"]));
 const c=s.select("L1-01"),r=b.requestFor(c,"/workspace/debug-ai/.verification/fixture"),p=s.payload(c);
 assert.equal(JSON.stringify(r).includes(c.oracle.cause),false);
 assert.equal(JSON.stringify(p).includes(c.oracle.reference_files["src/index.cjs"]),false);
 assert.equal(JSON.stringify(p).includes(s.marker(c.holdout_checks)),false);
});
test("independent grade material only accepts existing source replacement",()=>{
 const c=s.select("L1-01"),g=b.gradePayload(c,[{type:"replace",path:"src/index.cjs",content_utf8:"module.exports=(v,n)=>v>=n;"}]);
 assert.match(g["reproduce.cjs"],/DEBUGAI_ORACLE_COMPLETE/);assert.ok(g["reproduce.cjs"].includes(s.marker(c.holdout_checks)));
 assert.throws(()=>b.gradePayload(c,[{type:"replace",path:"reproduce.cjs",content_utf8:""}]));
 assert.throws(()=>b.gradePayload(c,[{type:"create",path:"src/new.cjs",content_utf8:""}]));
});
test("fixture readback rejects tampering and symlink",t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"debug-fixture-")),repo=path.join(root,"case");t.after(()=>fs.rmSync(root,{recursive:true,force:true}));const p=s.payload(s.select("L1-01"));s.writeNew(repo,p);assert.equal(b.exactFixture(repo,p),true);fs.writeFileSync(path.join(repo,"src/index.cjs"),"bad");assert.throws(()=>b.exactFixture(repo,p));fs.writeFileSync(path.join(repo,"src/index.cjs"),p["src/index.cjs"]);fs.symlinkSync("/outside",path.join(repo,"alias"));assert.throws(()=>b.exactFixture(repo,p),/SYMLINK/);
});
test("blocked and not-run cases cannot inflate functional repair precision",()=>{
 const x=b.makeSummary([{id:"L1-01",level:1,state:"DONE",repair_pass:true,review_pass:false,diagnosis:{},cause_accuracy:"UNREVIEWED"},{id:"L2-01",level:2,state:"BLOCKED",repair_pass:false}],50);assert.equal(x.total,50);assert.equal(x.completed,2);assert.equal(x.repair_pass,1);assert.equal(x.blocked,1);assert.equal(x.review_pass,0);assert.equal(x.unreviewed_diagnoses,1);
});

test("repeated identical blocked cases pause the suite without changing repair scoring",()=>{
 const blocked={state:"BLOCKED",error_code:"HYPOTHESIS_REVIEW_NOT_PASS",repair_pass:false};
 assert.equal(b.repeatedBlockedCode([blocked,blocked]),null);
 assert.equal(b.repeatedBlockedCode([blocked,blocked,blocked]),blocked.error_code);
 assert.equal(b.repeatedBlockedCode([blocked,{...blocked,error_code:"AI_CORE_TIMEOUT"},blocked]),null);
 assert.equal(b.repeatedBlockedCode([blocked,blocked,{state:"FAILED",error_code:blocked.error_code}]),null);
 assert.equal(b.repeatedBlockedCode([blocked,blocked,{state:"DONE",repair_pass:true}]),null);
});

test("interrupted benchmark child is held only for its exact saved owner and may be explicitly resumed",async()=>{
 const bid="realdebug_"+"a".repeat(32),runId="run_fixture",caseId="L1-01";
 const checkpoint={schema:b.SCHEMA,benchmark_id:bid,state:"RUNNING",case_ids:[caseId,"L1-02"],current:{run_id:runId,case_id:caseId,phase:"ANALYSIS"},results:[]};
 const item={run_id:runId,state:{job_status:"RUNNING",project_id:"debugai-real-debug-"+caseId,project_dir:"/workspace/debug-ai/.verification/real-debug/"+bid+"/"+caseId},manifest:{policy_refs:{}}};
 let cp=checkpoint;const changes=[];
 const runtimeEvidence={list:(id)=>id===bid?[{payload:cp}]:[],write:(id,type,payload)=>{assert.equal(id,bid);assert.equal(type,"real_debug_benchmark");cp=payload;}};
 const authority={bumpDurableEpoch:async args=>{changes.push(args);item.state.job_status=args.runStatePatch.job_status;item.manifest.policy_refs=args.manifestPatch.policy_refs;}};
 assert.equal(b.benchmarkRunOwner({...item,run_id:"other"},runtimeEvidence),null);
 assert.equal(b.benchmarkRunOwner({...item,state:{...item.state,project_dir:"/workspace/other"}},runtimeEvidence),null);
 const held=await b.holdInterruptedBenchmarkRun({item,authority,runtimeEvidence,now:()=>123});
 assert.equal(held.run_id,runId);assert.equal(cp.state,"PAUSED");assert.equal(cp.current.run_id,runId);assert.equal(cp.results.length,0);
 assert.equal(changes.length,1);assert.equal(b.isHeldBenchmarkRun(item,runtimeEvidence),true);
 await b.holdInterruptedBenchmarkRun({item,authority,runtimeEvidence,now:()=>124});
 assert.equal(changes.length,1,"restart must not advance a held run again");
});

 test("candidate timeout preserves independently observed analysis without replaying the completed roles",async t=>{
 const root=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),"debug-observed-timeout-")));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));fs.mkdirSync(path.join(root,"debug-ai"));
 const diagnosis={diagnosis_status:"HYPOTHESES_RETAINED",hypotheses:[{id:"H1",status:"HYPOTHESIS"}]};
 const records=new Map(),calls={analysis:0,patch:0};
 const runtimeEvidence={list:id=>records.has(id)?[{payload:records.get(id)}]:[],write:(id,type,data)=>records.set(id,structuredClone(data))};
 const workflow={startAnalysis:async()=>{calls.analysis++;return{run_id:"run_timeout"};},status:async()=>({durable:{job_status:"DONE",active_in_process:false,role_invocations:[{role:"diagnoser",phase:"SUCCEEDED"}]}}),inspect:async()=>({artifacts:{analysis:{payload:{diagnosis,deterministic_verification:{checks:[{check_type:"UNIT",executed:true,status:"FAIL",exit_code:1,stderr:"AssertionError",sandbox:{backend:"sidecar+landlock+seccomp"}}]},local_hypothesis_review:{json:{verdict:"PASS"}}}}}}),patchCandidate:async()=>{calls.patch++;throw Object.assign(Error("deadline"),{code:"AI_CORE_TIMEOUT"});}};
 const suite=b.createRealDebugBenchmark({workflow,repoPolicy:{workspaceRoot:root,assertRepo:p=>p},runtimeEvidence});
 const start=suite.start({case_ids:["L3-01"]});
 for(let i=0;i<100&&suite.status(start.benchmark_id).active_in_process;i++)await new Promise(resolve=>setImmediate(resolve));
 const status=suite.status(start.benchmark_id),row=status.results[0];
 assert.equal(status.state,"DONE");assert.equal(row.state,"BLOCKED");assert.equal(row.error_code,"AI_CORE_TIMEOUT");
 assert.deepEqual(row.diagnosis,diagnosis);assert.equal(row.hypothesis_review,"PASS");assert.equal(row.public_red,true);
 assert.deepEqual(row.role_invocations,[{role:"diagnoser",phase:"SUCCEEDED"}]);assert.equal(row.repair_pass,false);assert.equal(row.source_unchanged,null);assert.deepEqual(calls,{analysis:1,patch:1});
});

test("terminal analysis cannot report unchanged source without post-analysis readback",async t=>{
 const root=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),"debug-analysis-mutation-")));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));fs.mkdirSync(path.join(root,"debug-ai"));
 for(const mutate of [false,true]){
  const records=new Map();let repo,patchCalls=0;
  const runtimeEvidence={list:id=>records.has(id)?[{payload:records.get(id)}]:[],write:(id,type,data)=>records.set(id,structuredClone(data))};
  const workflow={startAnalysis:async input=>{repo=input.repo;return{run_id:"run_analysis"};},status:async()=>{
    if(mutate)fs.writeFileSync(path.join(repo,"src/index.cjs"),"module.exports=()=>0;");
    return{durable:{job_status:"BLOCKED",active_in_process:false,last_execution_error:"MODEL_BLOCKED"}};
  },patchCandidate:async()=>{patchCalls++;throw Error("must not patch");}};
  const suite=b.createRealDebugBenchmark({workflow,repoPolicy:{workspaceRoot:root,assertRepo:p=>p},runtimeEvidence});
  const started=suite.start({case_ids:["L3-01"]});
  for(let i=0;i<100&&suite.status(started.benchmark_id).active_in_process;i++)await new Promise(resolve=>setImmediate(resolve));
  const row=suite.status(started.benchmark_id).results[0];
  assert.equal(row.state,"BLOCKED");assert.equal(row.repair_pass,false);assert.equal(patchCalls,0);
  assert.equal(row.error_code,mutate?"BENCHMARK_FIXTURE_CONTENT_CHANGED":"MODEL_BLOCKED");
  assert.equal(row.source_unchanged,mutate?null:true);
 }
});

 test("real suite persists selected development route and rejects resume override",async t=>{
  const root=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),"debug-profile-")));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));fs.mkdirSync(path.join(root,"debug-ai"));
  const records=new Map(),calls=[];const runtimeEvidence={list:id=>records.has(id)?[{payload:records.get(id)}]:[],write:(id,type,data)=>records.set(id,structuredClone(data))};
  const workflow={startAnalysis:async input=>{calls.push(input.executionProfile);return{run_id:"run_profile"}},status:async()=>({durable:{job_status:"BLOCKED",active_in_process:false,last_execution_error:"MODEL_BLOCKED"}})};
  const suite=b.createRealDebugBenchmark({workflow,repoPolicy:{workspaceRoot:root,assertRepo:p=>p},runtimeEvidence});
  const x=suite.start({case_ids:["L4-01"],execution_profile:"CODER_DEVELOPMENT"});assert.equal(x.execution_profile,"CODER_DEVELOPMENT");
  for(let i=0;i<100&&suite.status(x.benchmark_id).active_in_process;i++)await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(calls,["CODER_DEVELOPMENT"]);assert.equal(suite.status(x.benchmark_id).execution_profile,"CODER_DEVELOPMENT");
  const id="realdebug_"+"f".repeat(32);records.set(id,{...suite.status(x.benchmark_id),benchmark_id:id,state:"PAUSED"});
  assert.throws(()=>suite.start({benchmark_id:id,execution_profile:"QWEN_CODER"}),/REAL_DEBUG_PROFILE_RESUME_OVERRIDE_FORBIDDEN/);
  assert.throws(()=>suite.start({case_ids:["L4-01"],execution_profile:"UNREGISTERED"}),/ROLE_EXECUTION_PROFILE_INVALID/);
 });

test("individual Code Scout qualification requires real matching source-read receipt and does not count as repair",async t=>{
 const root=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),"dq-scout-qualification-")));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const c=s.select("L1-01"),repo=path.join(root,"case");s.writeNew(repo,s.payload(c));
 const {createReadOnlyToolRuntime}=require("../control/read-only-tool-runtime-base.js");
 const runtime=createReadOnlyToolRuntime({repo,repoPolicy:{assertRepo:p=>p}});
 const result=await runtime.execute({role:"code_scout",selectedSkillIds:["source-call-path-trace"],tool:"source.read",arguments:{path:"src/index.cjs"}});
 const output={validated_output:{relevant_files:["src/index.cjs"],contract_mismatch:{file:"src/index.cjs",expected:c.contract,observed:c.files["src/index.cjs"]}},tool_loop:{observations:[{results:[{result,reused:false}]}]}};
 assert.equal(b.gradeCodeScoutQualification(c,output).passed,true);
 assert.equal(b.gradeCodeScoutQualification(c,{...output,tool_loop:{observations:[]}}).passed,false);
 assert.equal(b.gradeCodeScoutQualification(c,{...output,validated_output:{...output.validated_output,contract_mismatch:{...output.validated_output.contract_mismatch,observed:"invented"}}}).passed,false);
 const quote=observed=>({...output,validated_output:{...output.validated_output,contract_mismatch:{...output.validated_output.contract_mismatch,observed}}});
 // The repair of > to >= inserts "=" at the actual boundary. Reading the
 // right file and repeating an unrelated declaration is not localization.
 assert.equal(b.gradeCodeScoutQualification(c,quote("module.exports")).passed,false);
 assert.equal(b.gradeCodeScoutQualification(c,quote("v>n")).passed,true);
 assert.equal(b.gradeCodeScoutQualification(c,{...output,tool_loop:{observations:[{results:[{result,reused:true}]}]}}).passed,false);
 assert.equal(b.makeSummary([{id:c.id,level:1,state:"ROLE_MEASURED",repair_pass:false,review_pass:false}],1).repair_pass,0);
});

test("Researcher qualification binds actual authority, public assertions and package version",async t=>{
 const root=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),"dq-research-qualification-")));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const c=s.select("L1-01"),repo=path.join(root,"case");s.writeNew(repo,s.payload(c));
 const {createReadOnlyToolRuntime}=require("../control/read-only-tool-runtime-base.js");
 const runtime=createReadOnlyToolRuntime({repo,repoPolicy:{assertRepo:p=>p}});
 const results=await Promise.all(["README.md","reproduce.cjs","package.json"].map(path=>runtime.execute({role:"researcher",selectedSkillIds:["evidence-first-research"],tool:"source.read",arguments:{path}})));
 const refs=results.map(x=>x.evidence_id);
 const output={validated_output:{research_status:"SUPPORTED",bound_version:"1.0.0",evidence_refs:refs,answer:c.contract+" "+c.public_checks.join(" ")},tool_loop:{observations:[{results:results.map(result=>({result,reused:false}))}]}};
 assert.equal(b.gradeResearcherQualification(c,output).passed,true);
 assert.equal(b.gradeResearcherQualification(c,{...output,validated_output:{...output.validated_output,bound_version:"2.0.0"}}).passed,false);
 assert.equal(b.gradeResearcherQualification(c,{...output,validated_output:{...output.validated_output,evidence_refs:refs.slice(0,2)}}).passed,false);
 assert.equal(b.gradeResearcherQualification(c,{...output,validated_output:{...output.validated_output,answer:c.contract}}).passed,false);
 assert.equal(b.gradeResearcherQualification(c,{...output,tool_loop:{observations:[{results:results.slice(0,2).map(result=>({result,reused:false}))}]}}).passed,false);
});

test("independent review preserves the original requirement without exposing private oracle answers",()=>{
 const c=s.select("L4-04"),task=b.independentReviewTask(c);
 assert.ok(task.includes(c.contract));assert.match(task,/actual source and independent test evidence separately/);assert.match(task,/do not modify any files/);
 assert.equal(task.includes(c.oracle.reference_files["src/core.cjs"]),false);assert.equal(task.includes(s.marker(c.holdout_checks)),false);
});
