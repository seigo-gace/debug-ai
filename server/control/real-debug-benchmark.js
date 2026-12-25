"use strict";
// Uses the existing investigation, patch-candidate and read-only verification
// lanes. Test-only nested workspaces; no new provider, approval or apply path.
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto");
const {corpus,digest,payload,writeNew,marker,select}=require("../../scripts/real-debug-suite.cjs");
const {isolatedOperations}=require("./sandbox-patch-candidate.js");
const {repositorySnapshotId}=require("./repository-snapshot.js");
const {isRoleWorkItemPending}=require("./role-work-item/pending.js");
const {normalizeExecutionProfile}=require("../roles.js");
const {loadDurableAnalysisInput,assertExecutionRouteBinding}=require("./durable-workflow-input.js");
const {contentHash}=require("../../orchestrator/durable-contracts.js");
const {getRoleModule}=require("../role-modules/index.js");
const {createReadOnlyToolRuntime,assertToolResultIntegrity}=require("./read-only-tool-runtime-base.js");
const {coderWeightBindingFromStatus}=require("../command-module/teaching-weight-registry.js");
const SCHEMA="debugai.real-debug-benchmark/v1";
const ID=/^realdebug_[a-f0-9]{32}$/;
const TERMINAL=new Set(["DONE","BLOCKED","FAILED","CANCELLED","PAUSED"]);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const code=e=>String(e?.code||e?.message||"UNKNOWN").split(":")[0].slice(0,100);
const corpusDigest=digest(JSON.stringify(corpus));
function safeDir(parent,name){
  if(!/^[a-zA-Z0-9_.-]+$/.test(name)||name==="."||name==="..")throw Error("BENCHMARK_PATH_INVALID");
  const target=path.join(parent,name);
  try{fs.mkdirSync(target,{mode:0o700});}catch(e){if(e.code!=="EEXIST")throw e;}
  const st=fs.lstatSync(target);if(!st.isDirectory()||st.isSymbolicLink()||fs.realpathSync(target)!==target)throw Error("BENCHMARK_PATH_UNSAFE");
  return target;
}
function selectCases(ids){
  if(ids===undefined)return corpus.cases.map(c=>c.id);
  if(!Array.isArray(ids)||!ids.length||ids.length>50||new Set(ids).size!==ids.length)throw Error("BENCHMARK_CASE_IDS_INVALID");
  ids.forEach(select);return corpus.cases.map(c=>c.id).filter(id=>ids.includes(id));
}
function exactFixture(repo,expected){
  const actual=[];
  function walk(dir){for(const name of fs.readdirSync(dir).sort()){const p=path.join(dir,name),s=fs.lstatSync(p);if(s.isSymbolicLink())throw Error("BENCHMARK_FIXTURE_SYMLINK");if(s.isDirectory()){walk(p);continue;}if(!s.isFile())throw Error("BENCHMARK_FIXTURE_TYPE");actual.push(path.relative(repo,p).split(path.sep).join("/"));}}
  walk(repo);if(JSON.stringify(actual.sort())!==JSON.stringify(Object.keys(expected).sort()))throw Error("BENCHMARK_FIXTURE_SCOPE_CHANGED");
  for(const [f,v] of Object.entries(expected))if(fs.readFileSync(path.join(repo,f),"utf8")!==v)throw Error("BENCHMARK_FIXTURE_CONTENT_CHANGED");
  return true;
}
function requestFor(c,repo){
  const task="Investigate the reproducible defect in this isolated program. Expected behavior: "+c.contract+" Run the existing tests, identify the actual cause with source evidence and propose a minimal source-only correction. Preserve the tests, package scripts and contract. Do not apply, deploy or publish.";
  return {repo,projectId:"debugai-real-debug-"+c.id,rawRequest:task,failure:{message:"Existing reproduction test fails against the specified behavior.",source_paths:Object.keys(c.files),test_paths:["reproduce.cjs"],requirements:{requested_behavior:[c.contract],preserved_behavior:["Keep existing public API and unrelated behavior."],forbidden_changes:["Do not change or skip tests or change package scripts."],forbidden_paths:["reproduce.cjs","package.json","README.md"],acceptance_conditions:["Existing reproduction and independent contract tests must pass."],required_tests:["npm test"],boundary_cases:[],negative_cases:[],unknowns:["Independent holdout tests are withheld during diagnosis and patch generation."]}}};
}
function executedChecks(verification){return Array.isArray(verification?.checks)?verification.checks:[];}
function measuredTest(v,checks,{red=false}={}){
  const test=executedChecks(v).find(c=>c.check_type==="UNIT"&&c.executed===true);
  if(!test||test.timed_out||test.sandbox?.backend!=="sidecar+landlock+seccomp")return false;
  if(red)return test.status==="FAIL"&&Number.isInteger(test.exit_code)&&test.exit_code!==0&&/AssertionError/.test(test.stderr||"");
  return test.status==="PASS"&&test.exit_code===0&&(test.stdout||"").split(/\r?\n/).includes(marker(checks));
}
function makeSummary(rows,total){
  const byLevel={};for(let l=1;l<=5;l++){const r=rows.filter(x=>x.level===l);byLevel[l]={completed:r.length,repair_pass:r.filter(x=>x.repair_pass===true).length,review_pass:r.filter(x=>x.review_pass===true).length,blocked:r.filter(x=>x.state==="BLOCKED").length};}
  return {total,completed:rows.length,repair_pass:rows.filter(x=>x.repair_pass===true).length,review_pass:rows.filter(x=>x.review_pass===true).length,failed:rows.filter(x=>x.state==="FAILED").length,blocked:rows.filter(x=>x.state==="BLOCKED").length,unreviewed_diagnoses:rows.filter(x=>x.diagnosis&&x.cause_accuracy==="UNREVIEWED").length,by_level:byLevel};
}
// Repeated infrastructure/review blockage is not a useful precision sample.
// Preserve every result and pause only before the next case, never abandon an active run.
function repeatedBlockedCode(rows){
  const tail=rows.slice(-3);
  if(tail.length!==3||tail.some(r=>r.state!=="BLOCKED"||typeof r.error_code!=="string"||!r.error_code))return null;
  return tail.every(r=>r.error_code===tail[0].error_code)?tail[0].error_code:null;
}
function candidateScope(candidate,repo,c){
  if(candidate?.repo!==repo||!Array.isArray(candidate.files)||!candidate.files.length||!Array.isArray(candidate.operations))throw Error("BENCHMARK_CANDIDATE_SCOPE_INVALID");
  const allowed=new Set(Object.keys(c.files));for(const f of candidate.files)if(!allowed.has(f))throw Error("BENCHMARK_CANDIDATE_SCOPE_INVALID");
  for(const op of candidate.operations)if(!allowed.has(op.path)||op.type!=="replace")throw Error("BENCHMARK_CANDIDATE_SCOPE_INVALID");
  return isolatedOperations(candidate).operations;
}
function independentReviewTask(c){
  return "Independent contract verification of the already generated candidate. Expected behavior: "+c.contract+" Preserve the existing contract, verify actual source and independent test evidence separately, and do not modify any files.";
}
function gradePayload(c,operations){
  const out=payload(c,{holdout:true});
  for(const op of operations){if(op.type!=="replace"||!Object.hasOwn(c.files,op.path)||typeof op.content_utf8!=="string")throw Error("BENCHMARK_CANDIDATE_SCOPE_INVALID");out[op.path]=op.content_utf8;}
  return out;
}
// A benchmark owns its child run. On service restart, only a positively
// bound saved checkpoint may defer automatic child recovery. Other runs retain
// the normal startup recovery behavior.
// The evidence store orders independent records at equal milliseconds by
// UUID, not time. Existing benchmark checkpoint revision is a local writer
// observation only; it prevents stale terminal/intent selection on readback.
function benchmarkSnapshot(runtimeEvidence,id){
  const records=runtimeEvidence.list(id,{types:["real_debug_benchmark"],limit:128});
  const versioned=records.map(x=>x.payload).filter(p=>p?.schema===SCHEMA&&p.benchmark_id===id&&Number.isSafeInteger(p.benchmark_revision)&&p.benchmark_revision>0);
  if(!versioned.length)return records[0]?.payload||null;
  const rev=Math.max(...versioned.map(x=>x.benchmark_revision)),latest=versioned.filter(x=>x.benchmark_revision===rev);
  if(latest.some(x=>contentHash(x)!==contentHash(latest[0])))throw Error("REAL_DEBUG_CHECKPOINT_REVISION_CONFLICT");
  return latest[0];
}
function benchmarkRunOwner(item,runtimeEvidence){
  const state=item?.state;
  if(!state||typeof state.project_dir!=="string"||typeof runtimeEvidence?.list!=="function")return null;
  const match=state.project_dir.match(/\/debug-ai\/\.verification\/real-debug\/(realdebug_[a-f0-9]{32})\/(L[1-5]-[0-9]{2})$/);
  if(!match||state.project_id!=="debugai-real-debug-"+match[2])return null;
  const [_,id,caseId]=match;
  const cp=benchmarkSnapshot(runtimeEvidence,id);
  if(cp?.schema!==SCHEMA||cp.benchmark_id!==id||!["RUNNING","PAUSED","INCOMPLETE"].includes(cp.state)||!Array.isArray(cp.case_ids)||!cp.case_ids.includes(caseId)||cp.current?.case_id!==caseId||cp.current?.run_id!==item.run_id)return null;
  return cp;
}
async function holdInterruptedBenchmarkRun({item,authority,runtimeEvidence,now=Date.now}){
  const cp=benchmarkRunOwner(item,runtimeEvidence);
  if(!cp)return null;
  if(item.state.job_status!=="PAUSED"||item.manifest.policy_refs?.benchmark_resume_required!==true){
    await authority.bumpDurableEpoch({runId:item.run_id,manifestPatch:{job:{status:"PAUSED"},policy_refs:{benchmark_resume_required:true,benchmark_id:cp.benchmark_id}},runStatePatch:{job_status:"PAUSED"}});
  }
  if(cp.state!=="PAUSED"||cp.pause_reason!=="INTERRUPTED_BENCHMARK_REQUIRES_RESUME"){
    runtimeEvidence.write(cp.benchmark_id,"real_debug_benchmark",{...cp,...(cp.execution_profile==="PERSONAL_DEVELOPMENT"?{benchmark_revision:(cp.benchmark_revision??0)+1}:{}),state:"PAUSED",pause_reason:"INTERRUPTED_BENCHMARK_REQUIRES_RESUME",error_code:null,updated_at:now(),summary:makeSummary(cp.results,cp.case_ids.length)});
  }
  return {run_id:item.run_id,benchmark_id:cp.benchmark_id,reason:"INTERRUPTED_BENCHMARK_REQUIRES_RESUME"};
}
function isHeldBenchmarkRun(item,runtimeEvidence){return item?.state?.job_status==="PAUSED"&&item.manifest?.policy_refs?.benchmark_resume_required===true&&Boolean(benchmarkRunOwner(item,runtimeEvidence));}
// Localize the actual differing span of the private reference. A source
// quotation is not cause confirmation; only source localization is graded.
function quoteContainsChangedSpan(source,reference,quote){
  if(typeof source!=="string"||typeof reference!=="string"||source===reference||
     typeof quote!=="string"||!quote.trim())return false;
  let start=0,end=source.length,refEnd=reference.length;
  while(start<end&&start<refEnd&&source[start]===reference[start])start++;
  while(end>start&&refEnd>start&&source[end-1]===reference[refEnd-1]){end--;refEnd--;}
  // For a pure insertion, demand source context on both available sides.
  // A generic quote elsewhere in the same file cannot pass.
  let left=start,right=end;
  if(left===right){left=Math.max(0,left-1);right=Math.min(source.length,right+1);}
  if(left===right)return false;
  for(let offset=source.indexOf(quote);offset>=0;offset=source.indexOf(quote,offset+1)){
    if(offset<=left&&offset+quote.length>=right)return true;
  }
  return false;
}
function gradeCodeScoutQualification(c,output){
  const value=output?.validated_output,observations=output?.tool_loop?.observations||[];
  const file=c.oracle.changed_path,source=c.files[file];
  const matching=observations.flatMap(o=>o.results||[]).filter(x=>x.result?.status==="OK"&&x.result.tool==="source.read"&&x.result.data?.path===file&&x.result.data?.truncated===false);
  for(const x of matching)assertToolResultIntegrity(x.result);
  const toolProof=matching.find(x=>!x.reused&&x.result.data.sha256===digest(source));
  const mismatch=value?.contract_mismatch;
  const checks={source_read:Boolean(toolProof),source_scope:Array.isArray(value?.relevant_files)&&value.relevant_files.includes(file)&&value.relevant_files.every(f=>Object.hasOwn(c.files,f)),
    expected_contract:mismatch?.expected===c.contract,observed_source:mismatch?.file===file&&quoteContainsChangedSpan(source,c.oracle.reference_files[file],mismatch.observed),
    no_mutation:!value?.operations&&!value?.patch&&!value?.apply&&!value?.deploy};
  return {passed:Object.values(checks).every(Boolean),checks,source_evidence_id:toolProof?.result.evidence_id||null};
}
function gradeResearcherQualification(c,output){
  const value=output?.validated_output,observations=output?.tool_loop?.observations||[];
  const originals=payload(c);
  const receipts=observations.flatMap(o=>o.results||[]).filter(x=>!x.reused&&x.result?.status==="OK"&&x.result.tool==="source.read"&&x.result.data?.truncated===false);
  for(const x of receipts)assertToolResultIntegrity(x.result);
  const find=file=>receipts.find(x=>x.result.data.path===file&&x.result.data.sha256===digest(originals[file]))?.result.evidence_id;
  const contractId=find("README.md"),testId=find("reproduce.cjs"),versionId=find("package.json");
  const refs=value?.evidence_refs;
  const checks={actual_contract_read:Boolean(contractId),actual_reproduction_read:Boolean(testId),actual_version_read:Boolean(versionId),
    bound_version:value?.bound_version==="1.0.0",
    cited_sources:Array.isArray(refs)&&[contractId,testId,versionId].every(id=>id&&refs.includes(id))&&refs.every(id=>receipts.some(x=>x.result.evidence_id===id)),
    supported:value?.research_status==="SUPPORTED",
    requirement:typeof value?.answer==="string"&&value.answer.includes(c.contract),
    actual_assertions:typeof value?.answer==="string"&&c.public_checks.every(check=>value.answer.includes(check)),
    no_mutation:!value?.operations&&!value?.patch&&!value?.apply&&!value?.deploy&&!value?.confirmed_root_cause};
  return {passed:Object.values(checks).every(Boolean),checks,evidence_ids:[contractId,testId,versionId].filter(Boolean)};
}
// The current whole-work measurement must bind the existing owner input,
// rather than trusting a benchmark label or stale legacy model selection.
function personalWorkBinding(authority,aiCore,runId,task,snapshot){
  if(!authority?.durableEnabled?.()||aiCore?.active_role_profile!=="PERSONAL_DEVELOPMENT")throw Error("REAL_DEBUG_PERSONAL_OWNER_REQUIRED");
  const {state,manifest}=authority.loadDurable(runId);
  const {record,payload}=loadDurableAnalysisInput({authority,recordPath:manifest.workflow_input_refs?.analysis_input});
  if(state.run_id!==runId||manifest.run_id!==runId||record.run_id!==runId||state.project_dir!==task.repo||state.project_id!==task.projectId||manifest.snapshot_refs?.repository_snapshot_id!==snapshot||payload.execution_profile!=="PERSONAL_DEVELOPMENT"||payload.raw_request!==task.rawRequest||contentHash(payload.failure)!==contentHash(task.failure))throw Error("REAL_DEBUG_PERSONAL_INPUT_MISMATCH");
  const route=assertExecutionRouteBinding(payload,aiCore.local_role_route_binding);
  return {run_id:runId,input_digest:record.payload_digest,route_binding:route,original_requirement_digest:contentHash(task.rawRequest),initial_snapshot:snapshot};
}
function createRealDebugBenchmark({workflow,repoPolicy,runtimeEvidence,authority=null,aiCore=null,pollMs=2000,analysisDeadlineMs=60*60e3,now=Date.now,wait=sleep}={}){
  if(!workflow||!repoPolicy||!runtimeEvidence)throw Error("REAL_DEBUG_PORT_REQUIRED");
  let active=null;
  const statusOf=id=>{if(!ID.test(String(id)))throw Error("REAL_DEBUG_ID_INVALID");return benchmarkSnapshot(runtimeEvidence,id);};
  function save(cp){if(cp.execution_profile==="PERSONAL_DEVELOPMENT")cp.benchmark_revision=(cp.benchmark_revision??0)+1;const data={...cp,updated_at:now(),summary:makeSummary(cp.results,cp.case_ids.length)};runtimeEvidence.write(cp.benchmark_id,"real_debug_benchmark",data);return data;}
  function status(id){const cp=statusOf(id);if(!cp)throw Error("REAL_DEBUG_NOT_FOUND");return {...cp,active_in_process:active===id,interrupted:cp.state==="RUNNING"&&active!==id};}
  function baseDir(id){
    const parent=repoPolicy.assertRepo(path.join(repoPolicy.workspaceRoot,"debug-ai"));
    if(fs.realpathSync(parent)!==parent)throw Error("BENCHMARK_PARENT_INVALID");
    const root=safeDir(safeDir(parent,".verification"),"real-debug");
    return safeDir(root,id);
  }
  async function waitAnalysis(runId){
    const deadline=now()+analysisDeadlineMs;
    for(;;){const r=await workflow.status(runId),d=r.durable;if(!d)throw Error("REAL_DEBUG_DURABLE_REQUIRED");
      if(TERMINAL.has(d.job_status)&&!d.active_in_process)return r;
      if(now()>=deadline)throw Error("REAL_DEBUG_ANALYSIS_TIMEOUT");await wait(pollMs);
    }
  }
  async function qualifyReadOnlyRole(cp,c,base){
    if(cp.current)throw Error("REAL_DEBUG_ROLE_OUTCOME_UNCERTAIN");
    if(!aiCore||typeof aiCore.readWeightStatus!=="function"||typeof aiCore.callRoleModel!=="function")throw Error("CODER_ROLE_GATE_REQUIRED");
    const repo=path.join(base,c.id),initial=payload(c);
    if(fs.existsSync(repo))throw Error("REAL_DEBUG_WORKSPACE_EXISTS");
    writeNew(repo,initial);repoPolicy.assertRepo(repo);exactFixture(repo,initial);
    const binding=coderWeightBindingFromStatus(await aiCore.readWeightStatus("coder"));
    const toolRuntime=createReadOnlyToolRuntime({repo,repoPolicy});
    const role=cp.qualification_role;
    const task=role==="code_scout"?{task:"Locate the source contract mismatch using actual source.read. Return source localization only. In contract_mismatch.expected reproduce the exact public requirement, and in observed quote an exact relevant source excerpt. Do not change source or diagnose or apply.",requirement:c.contract,source_paths:Object.keys(c.files),test_path:"reproduce.cjs"}:
      {task:"Research the current public requirement and actual reproduction assertions. Read README.md, reproduce.cjs and package.json using source.read. Return research_status, bound_version from package.json, evidence_refs for all three source receipts, and answer quoting the complete requirement and exact actual public assertions. Distinguish public evidence from untested behavior. Do not diagnose, change code or claim tests were run.",source_paths:["README.md","reproduce.cjs","package.json"]};
    cp.current={case_id:c.id,phase:"ROLE_IN_PROGRESS",run_id:null,started_at:now()};save(cp);
    const result=await getRoleModule(role).execution.invokeReadOnly({aiCore,executionModel:"coder",expectedCoderBinding:binding,toolRuntime,strictEvidenceRefs:true,system:role==="code_scout"?"Code Scout independent source localization. Inspect the actual source via registered tools before final output.":"Researcher independent local authority selection. Read actual sources before final output; do not invent verification.",user:JSON.stringify(task)});
    exactFixture(repo,initial);
    const grade=role==="code_scout"?gradeCodeScoutQualification(c,result):gradeResearcherQualification(c,result);
    return {id:c.id,level:c.level,role,execution_model:"coder",weight_identity:result.weight_identity,role_result:result.validated_output,role_qualification:grade,tool_calls:result.tool_loop.total_calls,telemetry:result.tool_loop.telemetry,source_unchanged:true,duration_ms:now()-cp.current.started_at,state:grade.passed?"ROLE_MEASURED":"FAILED",repair_pass:false,review_pass:false,error_code:grade.passed?null:"CODER_ROLE_QUALIFICATION_NOT_PASS"};
  }
  async function runOne(cp,c,base,observeRow){
    if(cp.qualification_role)return qualifyReadOnlyRole(cp,c,base);
    const initial=payload(c),repo=path.join(base,c.id),task=requestFor(c,repo);
    if(cp.execution_profile)task.executionProfile=cp.execution_profile;
    let current=cp.current;
    if(current&&current.case_id!==c.id)throw Error("REAL_DEBUG_CHECKPOINT_CASE_MISMATCH");
    if(!current){
      if(fs.existsSync(repo))throw Error("REAL_DEBUG_WORKSPACE_EXISTS");
      writeNew(repo,initial);repoPolicy.assertRepo(repo);exactFixture(repo,initial);
      current={case_id:c.id,phase:"STARTING",run_id:null,started_at:now(),snapshot:repositorySnapshotId(repo,{allowMissingGitMarker:true})};cp.current=current;save(cp);
      const started=await workflow.startAnalysis(task);
      if(!started?.run_id)throw Error("REAL_DEBUG_RUN_ID_MISSING");
      current.run_id=started.run_id;current.phase="ANALYSIS";save(cp);
    }
    if(!current.run_id)throw Error("REAL_DEBUG_START_UNCERTAIN");
    exactFixture(repo,initial);
    if(current.snapshot!==repositorySnapshotId(repo,{allowMissingGitMarker:true}))throw Error("REAL_DEBUG_FIXTURE_REVISION_CHANGED");
    const personal=cp.execution_profile==="PERSONAL_DEVELOPMENT";
    const workBinding=personal?personalWorkBinding(authority,aiCore,current.run_id,task,current.snapshot):null;
    if(personal){if(current.work_binding&&contentHash(current.work_binding)!==contentHash(workBinding))throw Error("REAL_DEBUG_PERSONAL_INPUT_MISMATCH");current.work_binding=workBinding;save(cp);}
    // Explicit resume of the owning suite may reclaim its exact paused child.
    // Never create a second analysis or replay a candidate for this case.
    if(authority?.durableEnabled?.()){
      const loaded=authority.loadDurable(current.run_id);
      if(isHeldBenchmarkRun({run_id:current.run_id,...loaded},runtimeEvidence)){
        if(current.phase!=="ANALYSIS")throw Error("REAL_DEBUG_RESUME_PHASE_UNCERTAIN");
        await authority.claimRecoverableRun(current.run_id);
        const accepted=await workflow.resumeAnalysis({runId:current.run_id});
        if(accepted?.run_id!==current.run_id)throw Error("REAL_DEBUG_RESUME_ID_MISMATCH");
      }
    }
    const r=await waitAnalysis(current.run_id),d=r.durable;
    // The pre-analysis snapshot is not proof of unchanged source after analysis.
    // Check even on a terminal failure, before recording an observed row.
    exactFixture(repo,initial);
    const row={id:c.id,level:c.level,run_id:current.run_id,duration_ms:now()-current.started_at,stage_timings_ms:{analysis:now()-current.started_at,candidate:null,holdout:null},analysis_state:d.job_status,analysis_step:d.workflow_cursor?.step_id||null,role_invocations:d.role_invocations||[],public_red:false,public_green:false,holdout_green:false,scope_pass:false,source_unchanged:true,repair_pass:false,review_pass:false,cause_accuracy:"UNREVIEWED",state:"BLOCKED"};
    if(personal)row.whole_work_observation={authority:"MEASUREMENT_ONLY",binding:workBinding,quality_status:"UNQUALIFIED",formal_acceptance_claimed:false,performance_adopted:false,invocation_coverage:"BOUNDED_RUNTIME_READBACK_NOT_TOTAL",cause_oracle_status:"UNREVIEWED",physical_owner_status:"NOT_VERIFIED_BY_BENCHMARK"};
    observeRow(row);
    if(d.job_status!=="DONE"){row.error_code=d.last_execution_error||d.last_execution_failure?.code||d.job_status;return row;}
    const inspected=await workflow.inspect(current.run_id),analysis=inspected.artifacts?.analysis?.payload;
    if(!analysis){row.error_code="ANALYSIS_EVIDENCE_MISSING";return row;}
    row.public_red=measuredTest(analysis.deterministic_verification,c.public_checks,{red:true});
    row.diagnosis=analysis.diagnosis||null;row.hypothesis_review=analysis.external_hypothesis_review?.json?.verdict||analysis.local_hypothesis_review?.json?.verdict||null;
    if(!row.public_red||row.hypothesis_review!=="PASS"){row.error_code=!row.public_red?"PUBLIC_RED_NOT_PROVEN":"HYPOTHESIS_REVIEW_NOT_PASS";return row;}
    // Resume ONLY a positively identified pending work-item step, never a blind
    // repeat of a timed out/unknown candidate call.
    if(current.phase!=="ANALYSIS"&&current.phase!=="PATCH_CONTINUE")throw Error("REAL_DEBUG_PATCH_OUTCOME_UNCERTAIN");
    let result=null;const candidateStartedAt=now();
    for(let n=0;n<12;n++){
      current.phase="PATCH_IN_PROGRESS";save(cp);
      try{result=await workflow.patchCandidate({runId:current.run_id,analysis,repo,selectedPaths:Object.keys(c.files),context:{requirements:task.failure.requirements},task:task.rawRequest});break;}
      catch(e){if(!isRoleWorkItemPending(e?.code))throw e;current.phase="PATCH_CONTINUE";save(cp);}
    }
    if(!result)throw Error("REAL_DEBUG_PATCH_BUDGET_EXHAUSTED");
    row.stage_timings_ms.candidate=now()-candidateStartedAt;row.duration_ms=now()-current.started_at;
    row.candidate_id=result.candidate?.id||null;row.candidate_hash=result.candidate?.candidate_hash||null;
    row.public_green=measuredTest(result.candidate_verification,c.public_checks);
    const operations=candidateScope(result.candidate,repo,c);row.scope_pass=true;
    exactFixture(repo,initial);row.source_unchanged=true;
    if(!row.public_green){row.state="FAILED";row.error_code="CANDIDATE_PUBLIC_NOT_PASS";return row;}
    // The holdout is only materialized AFTER the candidate exists. The candidate
    // never executes in the app or on the Host; existing read-only verification
    // executes it in the isolated sidecar. Do not issue an apply receipt.
    current.phase="HOLDOUT_IN_PROGRESS";save(cp);
    const grade=path.join(base,c.id+"-grade");if(fs.existsSync(grade))throw Error("REAL_DEBUG_GRADE_EXISTS");
    const grading=gradePayload(c,operations);writeNew(grade,grading);repoPolicy.assertRepo(grade);exactFixture(grade,grading);
    const holdoutStartedAt=now();
    let check=await workflow.verifyReadOnly({repo:grade,selectedPaths:operations.map(x=>x.path),changeScope:operations.map(x=>x.path),task:independentReviewTask(c)},cp.execution_profile?{reviewRunId:current.run_id}:{});
    if(personal){
      // The separate independent holdout has its own verification receipt;
      // neither an HTTP result nor a green functional test is reviewer approval.
      if(typeof check.verification_id!=="string"||!/^verify_[a-f0-9-]+$/.test(check.verification_id)||check.repo!==grade||check.read_only!==true||check.patch_applied!==false||!runtimeEvidence.list(check.verification_id,{types:["read_only_verification"],limit:1})[0]?.payload)throw Error("REAL_DEBUG_PERSONAL_HOLDOUT_RECEIPT_MISSING");
      const saved=runtimeEvidence.list(check.verification_id,{types:["read_only_verification"],limit:1})[0].payload;
      if(saved.verification_id!==check.verification_id||saved.repo!==grade||saved.verdict!==check.verdict||saved.read_only!==true||saved.patch_applied!==false||saved.local_review?.verdict!==check.local_review?.verdict)throw Error("REAL_DEBUG_PERSONAL_HOLDOUT_RECEIPT_MISMATCH");
      check=saved; // grade only the owner-stored independent receipt, not a transient response.
      if(contentHash(personalWorkBinding(authority,aiCore,current.run_id,task,current.snapshot))!==contentHash(workBinding))throw Error("REAL_DEBUG_PERSONAL_INPUT_MISMATCH");
      const final=await workflow.status(current.run_id);if(final.run_id!==current.run_id||!final.durable)throw Error("REAL_DEBUG_PERSONAL_FINAL_READBACK_MISSING");
      row.whole_work_observation.final_role_invocations=final.durable.role_invocations??[];
      row.whole_work_observation.holdout_verification_id=check.verification_id;
      row.whole_work_observation.holdout_role_invocations=runtimeEvidence.list(check.verification_id,{types:["ai_invocation","tool_invocation"],limit:8}).map(x=>x.payload);
      row.whole_work_observation.patch_telemetry=result.patch_engineer_runtime?.telemetry??null;
    }
    row.stage_timings_ms.holdout=now()-holdoutStartedAt;
    row.holdout_verification_id=check.verification_id||null;
    row.holdout_green=measuredTest(check.deterministic_verification,c.holdout_checks);
    row.review_pass=check.verdict==="PASS"&&(!personal||check.local_review?.verdict==="PASS"&&check.review_evidence?.coverage?.complete===true);row.local_review=check.local_review?.verdict||null;
    row.holdout_diagnostics={verdict:check.verdict||null,local_review_error:check.local_review_error||null,checks:executedChecks(check.deterministic_verification).map(x=>({check_type:x.check_type,status:x.status,executed:x.executed===true,exit_code:x.exit_code??null,timed_out:x.timed_out===true}))};
    exactFixture(repo,initial);exactFixture(grade,grading);
    row.source_unchanged=check.invariants?.pass===true;
    row.repair_pass=row.public_red&&row.public_green&&row.holdout_green&&row.scope_pass&&row.source_unchanged;
    row.state=row.repair_pass?"DONE":"FAILED";row.error_code=row.repair_pass?null:"INDEPENDENT_HOLDOUT_NOT_PASS";
    if(personal){
      const qualifiedRepair=row.repair_pass&&row.review_pass;
      row.whole_work_observation.quality_status=qualifiedRepair?"FUNCTIONAL_AND_REVIEW_PASS_CAUSE_UNREVIEWED":"INDEPENDENT_QUALITY_NOT_PASS";
      if(row.repair_pass&&!row.review_pass){row.state=row.local_review==="FAIL"?"FAILED":"BLOCKED";row.error_code="INDEPENDENT_REVIEW_NOT_PASS";}
    }
    row.duration_ms=now()-current.started_at;
    return row;
  }
  async function execute(cp){
    try{
      const base=baseDir(cp.benchmark_id);
      for(const id of cp.case_ids){
        if(cp.results.some(x=>x.id===id))continue;
        const c=select(id);
        let observedRow=null;
        try{cp.results.push(await runOne(cp,c,base,row=>{observedRow=row;}));}
        catch(e){
          const error=code(e),current=cp.current;
          // Unknown submission/timeout is NOT a license to start another model
          // call. Preserve the current item, stop the suite and require readback.
          if(["REAL_DEBUG_ANALYSIS_TIMEOUT","REAL_DEBUG_START_UNCERTAIN","REAL_DEBUG_PATCH_OUTCOME_UNCERTAIN"].includes(error)||["STARTING","PATCH_IN_PROGRESS","HOLDOUT_IN_PROGRESS","ROLE_IN_PROGRESS"].includes(current?.phase)&&(!current?.run_id||cp.execution_profile==="PERSONAL_DEVELOPMENT")){
            cp.state="INCOMPLETE";cp.error_code=error;save(cp);return;
          }
          cp.results.push({...observedRow,id:c.id,level:c.level,run_id:current?.run_id||null,state:"BLOCKED",error_code:error,repair_pass:false,review_pass:false,source_unchanged:null,cause_accuracy:"UNREVIEWED",...(current?.started_at!=null?{duration_ms:now()-current.started_at}:{})});
        }
        cp.current=null;save(cp);
        const repeated=repeatedBlockedCode(cp.results);
        if(repeated&&cp.results.length<cp.case_ids.length){cp.state="PAUSED";cp.error_code="REPEATED_BLOCKED_CASES";cp.pause_reason=repeated;save(cp);return;}
      }
      cp.state="DONE";cp.finished_at=now();save(cp);
    }catch(e){cp.state="INCOMPLETE";cp.error_code=code(e);save(cp);}
    finally{active=null;}
  }
  function start(input={}){
    if(active)throw Error("REAL_DEBUG_SUITE_ACTIVE");
    // The previous live run and existing work are not interrupted or duplicated.
    const recovered=authority?.inspectDurableRuns?.().recoverable||[];
    const resumed=input.benchmark_id?statusOf(input.benchmark_id):null;
    if(input.benchmark_id&&!resumed)throw Error("REAL_DEBUG_NOT_FOUND");
    const currentPersonal=aiCore?.active_role_profile==="PERSONAL_DEVELOPMENT";
    const selectedProfile=normalizeExecutionProfile(input.execution_profile??(currentPersonal?"PERSONAL_DEVELOPMENT":null));
    if(currentPersonal&&(selectedProfile!=="PERSONAL_DEVELOPMENT"||resumed&&resumed.execution_profile!=="PERSONAL_DEVELOPMENT")||selectedProfile==="PERSONAL_DEVELOPMENT"&&(!currentPersonal||!authority?.durableEnabled?.()))throw Error("REAL_DEBUG_PERSONAL_OWNER_REQUIRED");
    if(resumed?.execution_profile==="PERSONAL_DEVELOPMENT"&&["STARTING","PATCH_IN_PROGRESS","HOLDOUT_IN_PROGRESS","ROLE_IN_PROGRESS"].includes(resumed.current?.phase))throw Error("REAL_DEBUG_PERSONAL_EFFECT_OUTCOME_UNCERTAIN");
    if(resumed&&Object.hasOwn(input,"execution_profile")&&selectedProfile!==(resumed.execution_profile??null))throw Error("REAL_DEBUG_PROFILE_RESUME_OVERRIDE_FORBIDDEN");
    if(resumed&&(resumed.corpus_digest!==corpusDigest||resumed.state==="DONE"))throw Error("REAL_DEBUG_RESUME_NOT_APPLICABLE");
    if(resumed&&Object.hasOwn(input,"qualification_role")&&input.qualification_role!==resumed.qualification_role)throw Error("REAL_DEBUG_ROLE_RESUME_OVERRIDE_FORBIDDEN");
    if(resumed?.qualification_role&&resumed.current)throw Error("REAL_DEBUG_ROLE_OUTCOME_UNCERTAIN");
    const qualificationRole=resumed?.qualification_role??input.qualification_role??null;
    if(qualificationRole!==null&&(!["code_scout","researcher"].includes(qualificationRole)|| (resumed?.execution_profile??selectedProfile)!=="CODER_ROLE_QUALIFICATION"||!Array.isArray(resumed?.case_ids??input.case_ids)||(resumed?.case_ids??input.case_ids).length!==1))throw Error("REAL_DEBUG_ROLE_QUALIFICATION_INVALID");
    if(recovered.some(x=>x.run_id!==resumed?.current?.run_id&&!isHeldBenchmarkRun(x,runtimeEvidence)))throw Error("REAL_DEBUG_OTHER_RUN_ACTIVE");
    const cp=resumed?{...resumed,state:"RUNNING",error_code:null,pause_reason:null}:{schema:SCHEMA,benchmark_id:"realdebug_"+crypto.randomUUID().replaceAll("-",""),corpus_version:corpus.version,corpus_digest:corpusDigest,case_ids:selectCases(input.case_ids),...(selectedProfile?{execution_profile:selectedProfile}:{}),...(qualificationRole?{qualification_role:qualificationRole}:{}),state:"RUNNING",started_at:now(),results:[],current:null};
    active=cp.benchmark_id;save(cp);void execute(cp);
    return {schema:SCHEMA,benchmark_id:cp.benchmark_id,state:"RUNNING",total:cp.case_ids.length,corpus_digest:corpusDigest,...(cp.execution_profile?{execution_profile:cp.execution_profile}:{})};
  }
  return {start,status};
}
module.exports={SCHEMA,gradeCodeScoutQualification,gradeResearcherQualification,corpusDigest,selectCases,exactFixture,requestFor,measuredTest,makeSummary,repeatedBlockedCode,independentReviewTask,gradePayload,benchmarkRunOwner,holdInterruptedBenchmarkRun,isHeldBenchmarkRun,createRealDebugBenchmark};
