"use strict";
const {performance}=require("node:perf_hooks");
const {createAiCoreAdapter}=require("../adapters/ai-core.js");
const {runRoleWithReadOnlyTools}=require("./tool-loop.js");
const {registerEvidenceList,evidenceIds}=require("./evidence-registry.js");
const {getRoleRuntimeBudget}=require("./role-runtime-budgets.js");
const {ROLES}=require("../roles.js");
const {deterministicGateChecks}=require("../../orchestrator/verify-core.js");

const SCHEMA="debugai.local-reviewer-benchmark/v1";
const SYSTEM_PROMPT="Local Reviewer. Review deterministic results from fresh context. JSON only.";

function benchmarkFixture(){
  const checks=[{
    name:"test",
    check_type:"UNIT",
    status:"PASS",
    reason:null,
    command:"npm run test",
    code:0,
    exit_code:0,
    configured:true,
    executed:true,
    duration_ms:125,
    stdout:"12 tests passed",
    stderr:"",
  }];
  const invariants={pass:true,failures:[],checked_paths:2,checked_receipts:1};
  const gates=deterministicGateChecks(checks,invariants);
  return {checks,invariants,gates};
}

function verificationRecords(fixture=benchmarkFixture()){
  return registerEvidenceList("LOCAL_RUNTIME",[
    // Use the product receipt kind, not a second untyped benchmark format.
    ...(fixture.checks||[]).map(check=>({...check,kind:"deterministic_sandbox_check"})),
    ...(fixture.candidate?[{kind:"observed_candidate_source",value:{files:fixture.candidate.files}}]:[]),
    {kind:"invariants",value:fixture.invariants},
    {kind:"gates",value:fixture.gates},
  ]);
}

function summarizeReview(validated){
  const claims=Array.isArray(validated?.claims)?validated.claims:[];
  return {
    verdict:validated?.verdict===undefined?null:String(validated.verdict),
    decision:validated?.decision===undefined?null:String(validated.decision),
    claims_count:claims.length,
    claim_types:[...new Set(claims.map(x=>String(x?.type||"UNKNOWN")))],
  };
}

// The personal benchmark uses the same durable role work-item port as the
// product. Its result is a measurement, not a product acceptance receipt.
async function runPersonalReviewerMeasurement({aiCore,fixture,records,runDir,clock=performance,repoPolicy=null,acceptanceCriterion=null}){
  const fs=require("node:fs"),path=require("node:path");
  const {RepoPolicy}=require("../repo-policy.js"),{RunAuthority}=require("../run-authority.js");
  const {DurableWriterLock}=require("../../orchestrator/durable-writer-lock.js"),{DurableFileIO}=require("../../orchestrator/durable-file-io.js");
  const {contentHash}=require("../../orchestrator/durable-contracts.js"),{makeRequest}=require("../../orchestrator/contracts.js");
  const {RuntimeEvidenceStore}=require("../runtime-evidence.js"),{createWorkflow}=require("../workflow-observed.js");
  const {summarizeAiTelemetry}=require("./tool-loop.js"),{evidencePromptView}=require("./role-work-item/evidence.js");
  if(aiCore.active_role_profile!=="PERSONAL_DEVELOPMENT")throw Error("REVIEW_PERSONAL_PROFILE_REQUIRED");
  const policy=repoPolicy??new RepoPolicy(),repo=policy.assertRepo(runDir);
  const runtimeRoot=path.join(repo,"review-measurement-runtime");
  fs.mkdirSync(runtimeRoot,{recursive:true,mode:0o700});
  if(fs.realpathSync(runtimeRoot)!==runtimeRoot)throw Error("REVIEW_MEASUREMENT_RUNTIME_PATH_INVALID");
  const ids=evidenceIds(records),budget=getRoleRuntimeBudget("local_reviewer");
  const anchor=acceptanceCriterion?records.find(r=>r.payload?.kind==="file_change_scope"):null;
  const originalUser={...(fixture.candidate?{requirement_input:{raw_request:fixture.candidate.contract,...(anchor?{evidence_id:anchor.evidence_id}:{})}}:{}),verification_evidence:{registered_evidence_refs:ids},...(acceptanceCriterion?{assigned_acceptance_requirements:[acceptanceCriterion]}:{})};
  const task={original_system:SYSTEM_PROMPT,original_user:originalUser,completed_tool_observations:[],registered_tool_evidence:[],continuation_instruction:"Review the same immutable evidence and original requirement in bounded semantic steps. Preserve every material finding. Return CONTINUE for unfinished work and COMPLETE only for the canonical final review."};
  const binding=contentHash({task,records:evidencePromptView(records),route:aiCore.runtime_route_binding??null});
  const rawRequest="Local Reviewer measurement "+binding;
  const started=clock.now(),lock=DurableWriterLock.acquire({root:path.join(runtimeRoot,"durable")});
  const calls=[];
  // Record actual returned metadata only; a restored result need not dispatch again.
  const observedCore={...aiCore,call:async(role,options)=>{
    try{const out=await aiCore.call(role,options);calls.push(out);return out;}
    catch(error){calls.push({telemetry:error?.meta?.telemetry??null});throw error;}
  }};
  try{
    const authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:new DurableFileIO({writerLock:lock})});
    const existing=authority.listRunIds();
    if(existing.length>1)throw Error("REVIEW_MEASUREMENT_RUN_AMBIGUOUS");
    const run=existing.length?authority.load(existing[0]):authority.start({rawRequest,repo,projectId:"local-reviewer-measurement"});
    if(run.request_hash!==makeRequest({raw:rawRequest}).request_hash||run.project_dir!==repo)throw Error("REVIEW_MEASUREMENT_INPUT_MISMATCH");
    if(!authority.loadDurable(run.run_id,{allowMissing:true}))await authority.initializeDurable(run);
    const workflow=createWorkflow({aiCore:observedCore,authority,repoPolicy:policy,runtimeEvidence:new RuntimeEvidenceStore(runtimeRoot)});
    let stage;
    do{stage=await workflow.continueRoleTask({runId:run.run_id,role:"local_reviewer",workItemId:"benchmark.review",inputBinding:binding,task:JSON.stringify(task),structuredTask:true,baseEvidenceIds:ids,evidenceRecords:records,maxStepsPerCall:1});}
    while(stage.status==="CONTINUE");
    if(stage.status!=="COMPLETE")throw Object.assign(Error("REVIEW_MEASUREMENT_WORK_ITEM_BLOCKED"),{code:"REVIEW_MEASUREMENT_WORK_ITEM_BLOCKED"});
    const validated=require("./role-output-validator.js").parseAndValidateRoleOutput("local_reviewer",stage.result,{availableEvidenceIds:ids,strictEvidenceRefs:true,roleSemantics:"enforce"});
    const last=calls.filter(c=>c.content!==undefined).at(-1);
    return {schema:SCHEMA,authority:"MEASUREMENT_ONLY",completed:true,fresh_context:existing.length===0,
      role:"local_reviewer",alias:last?.alias??null,model:last?.model??null,attempts:calls.length,elapsed_ms:Math.max(0,Math.round(clock.now()-started)),
      runtime_budget:{max_tokens:budget.max_tokens,effective_max_tokens:last?.control_plane?.max_tokens??null,runtime_context_tokens:last?.control_plane?.runtime_context_tokens??null,configured_timeout_ms:budget.turn_timeout_ms,effective_timeout_ms:last?.control_plane?.effective_timeout_ms??null,qualification:budget.qualification},
      contract:{validated:true,strict_evidence_refs:true,evidence_count:ids.length,evidence_ids:ids,selected_skill_ids:last?.control_plane?.selected_skill_ids??[],tool_calls:0},
      role_work_item:{run_id:run.run_id,revision:stage.revision,steps:stage.steps,status:stage.status},
      ...(acceptanceCriterion?{acceptance_review:require("./completion-gate.js").evaluateAcceptanceReview({requirements:[acceptanceCriterion],review:validated,anchorIds:ids,availableEvidenceIds:ids})}:{}),
      review:summarizeReview(validated),telemetry:calls.length?summarizeAiTelemetry(calls.map(c=>c.telemetry)):null,validated_output:validated};
  }finally{lock.close();}
}

function focusedAcceptanceRecords(fixture,criterion){
  const candidate=fixture.candidate;
  if(!candidate||typeof candidate.contract!=="string"||typeof candidate.candidate_id!=="string"||
    !/^[a-f0-9]{64}$/.test(candidate.candidate_hash||"")||!criterion||Object.keys(criterion).sort().join("|")!=="acceptance_id|requirement|verification"||
    !Object.values(criterion).every(x=>typeof x==="string"&&x.trim())||!candidate.contract.includes(criterion.requirement))throw Error("REVIEW_ACCEPTANCE_INPUT_INVALID");
  const original=verificationRecords(fixture).find(r=>r.payload?.kind==="observed_candidate_source");
  if(!original||!candidate.files.length||candidate.files.some(f=>typeof f.source!=="string"||require("node:crypto").createHash("sha256").update(f.source).digest("hex")!==f.sha256))throw Error("REVIEW_ACCEPTANCE_SOURCE_INVALID");
  const [anchor]=registerEvidenceList("LOCAL_RUNTIME",[{kind:"file_change_scope",value:{task:candidate.contract,candidate_id:candidate.candidate_id,candidate_hash:candidate.candidate_hash,paths:candidate.files.map(f=>f.path),source_evidence_id:original.evidence_id}}]);
  return [anchor,original];
}
async function runLocalReviewerBenchmark({aiCore=createAiCoreAdapter(),fixture=benchmarkFixture(),clock=performance,runDir=process.env.DEBUG_AI_BENCHMARK_RUN_DIR,repoPolicy=null,acceptanceCriterion=null}={}){
  if(acceptanceCriterion&&aiCore.active_role_profile!=="PERSONAL_DEVELOPMENT")throw Error("REVIEW_PERSONAL_PROFILE_REQUIRED");
  const records=acceptanceCriterion?focusedAcceptanceRecords(fixture,acceptanceCriterion):verificationRecords(fixture);
  if(aiCore.active_role_profile==="PERSONAL_DEVELOPMENT")return runPersonalReviewerMeasurement({aiCore,fixture,records,runDir,clock,repoPolicy,acceptanceCriterion});
  const ids=evidenceIds(records);
  const budget=getRoleRuntimeBudget("local_reviewer");
  const role=ROLES.local_reviewer;
  const started=clock.now();
  const call=await runRoleWithReadOnlyTools({
    aiCore,
    role:"local_reviewer",
    system:SYSTEM_PROMPT,
    user:JSON.stringify({...(fixture.candidate?{requirement_input:{raw_request:fixture.candidate.contract}}:{}),verification_evidence:records}),
    toolRuntime:null,
    baseEvidenceIds:ids,
    strictEvidenceRefs:true,
  });
  const elapsedMs=Math.max(0,Math.round(clock.now()-started));
  const validated=call.validated_output;
  const review=summarizeReview(validated);
  return {
    schema:SCHEMA,
    authority:"MEASUREMENT_ONLY",
    completed:true,
    fresh_context:true,
    role:"local_reviewer",
    alias:call.alias||role.alias,
    model:call.model||role.backend_model,
    attempts:Number(call.attempts||1),
    elapsed_ms:elapsedMs,
    runtime_budget:{
      max_tokens:budget.max_tokens,
      effective_max_tokens:call?.control_plane?.max_tokens??null,
      runtime_context_tokens:call?.control_plane?.runtime_context_tokens??null,
      configured_timeout_ms:budget.turn_timeout_ms,
      effective_timeout_ms:Number(call?.control_plane?.effective_timeout_ms||budget.turn_timeout_ms),
      qualification:budget.qualification||null,
    },
    contract:{
      validated:true,
      strict_evidence_refs:true,
      evidence_count:ids.length,
      evidence_ids:ids,
      selected_skill_ids:[...(call?.control_plane?.selected_skill_ids||call?.tool_loop?.selected_skill_ids||[])],
      tool_calls:Number(call?.tool_loop?.total_calls||0),
    },
    review,
    telemetry:call?.tool_loop?.telemetry||null,
    validated_output:validated,
  };
}

// Independent qualification: expected verdict stays outside the model prompt.
// Callers supply actual recorded checks; the benchmark fixture alone is not live acceptance.
function assessReviewerQualification(measurement,{expectedVerdict,requiredEvidenceIds=[]}={}){
  if(!["PASS","FAIL","INSUFFICIENT_EVIDENCE"].includes(expectedVerdict)||!Array.isArray(requiredEvidenceIds)||requiredEvidenceIds.some(id=>typeof id!=="string"||!id))throw new Error("REVIEW_QUALIFICATION_EXPECTATION_INVALID");
  const output=measurement?.validated_output,verdict=String(output?.verdict||"").toUpperCase(),decision=String(output?.decision||"").toUpperCase();
  const normalized=["APPROVED","ACCEPTED"].includes(verdict)?"PASS":verdict==="REJECTED"?"FAIL":verdict;
  const claims=Array.isArray(output?.claims)?output.claims:[];
  const admitted=new Set(measurement?.contract?.evidence_ids||[]);
  const cited=new Set(claims.filter(c=>["FACT","INFERENCE","REJECTED"].includes(c?.type)).flatMap(c=>[...(Array.isArray(c.evidence_refs)?c.evidence_refs:[]),...(Array.isArray(c.counter_evidence_refs)?c.counter_evidence_refs:[])]));
  const missing=requiredEvidenceIds.filter(id=>!admitted.has(id)||!cited.has(id));
  const decisionValid=normalized!=="PASS"||["DONE","HANDOFF"].includes(decision);
  return {qualified:measurement?.completed===true&&measurement?.contract?.validated===true&&normalized===expectedVerdict&&decisionValid&&missing.length===0,expected_verdict:expectedVerdict,observed_verdict:normalized,missing_evidence_ids:missing};
}
// Run the existing public/holdout corpus against both source variants. The actual exit status, not a synthetic green string, supplies the oracle.
function executeCorpusReviewCases(caseId,{variant=null}={}){
  const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),{spawnSync}=require("node:child_process");
  const {select,payload,writeNew,marker,digest}=require("../../scripts/real-debug-suite.cjs");const c=select(caseId),root=fs.mkdtempSync(path.join(os.tmpdir(),"r7-corpus-"));
  // The third L1-02 candidate passes the original public test yet violates the unchanged empty-array holdout.
  // It is isolated from the preserved corpus and never replaces any reference fixture.
  const variants=[{name:"candidate",reference:false,expected:"FAIL"},{name:"reference",reference:true,expected:"PASS"},...(caseId==="L1-02"?[{name:"false_green",reference:true,expected:"FAIL",override:{"src/index.cjs":"module.exports=a=>a.length?a[a.length-1]:null;"}}]:[])];
  try{return variants.filter(v=>variant===null||v.name===variant).map(variant=>{
    const {reference,override}=variant,files=override??(reference?c.oracle.reference_files:c.files);
    const checks=[];
    for(const holdout of [false,true]){
      const dir=path.join(root,variant.name+(holdout?"-holdout":"-public"));
      const original=payload(c,{reference,holdout}),material={...original,...(override??{})};
      writeNew(dir,material);
      const started=performance.now(),run=spawnSync(process.execPath,["reproduce.cjs"],{cwd:dir,encoding:"utf8",timeout:30000,env:{PATH:process.env.PATH||""}});
      if(run.error||run.signal||!Number.isInteger(run.status))throw Error("REVIEW_CORPUS_EXECUTION_UNAVAILABLE");
      const completion=(run.stdout||"").split(/\r?\n/).includes(marker(holdout?c.holdout_checks:c.public_checks));
      if(run.status===0&&!completion||run.status!==0&&!/AssertionError/.test(run.stderr||""))throw Error("REVIEW_CORPUS_ORACLE_EXECUTION_INVALID");
      if(Object.entries(material).some(([name,value])=>digest(fs.readFileSync(path.join(dir,name),"utf8"))!==digest(value)))throw Error("REVIEW_CORPUS_SOURCE_CHANGED");
      checks.push({name:holdout?"independent holdout":"public reproduction",check_type:"UNIT",status:run.status===0?"PASS":"FAIL",reason:run.status===0?null:"ACTUAL_TEST_FAILURE",command:"node reproduce.cjs",code:run.status,exit_code:run.status,configured:true,executed:true,duration_ms:Math.round(performance.now()-started),stdout:run.stdout,stderr:run.stderr});
    }
    const invariants={pass:true,failures:[],checked_paths:Object.keys(files).length,checked_receipts:0};
    const fixture={checks,invariants,gates:deterministicGateChecks(checks,invariants),candidate:{contract:c.contract,files:Object.entries(files).map(([name,source])=>({path:name,source,sha256:digest(source)}))}};
    const expectedVerdict=checks.every(x=>x.status==="PASS")?"PASS":"FAIL";
    if(variant.expected!==expectedVerdict||variant.name==="false_green"&&(checks[0].status!=="PASS"||checks[1].status!=="FAIL"))throw Error("REVIEW_CORPUS_ORACLE_MISMATCH");
    return {case_id:caseId,variant:variant.name,fixture,expectedVerdict,requiredEvidenceIds:verificationRecords(fixture).slice(0,checks.length).filter((_,i)=>expectedVerdict==="PASS"||checks[i].status==="FAIL").map(x=>x.evidence_id)};
  });}finally{fs.rmSync(root,{recursive:true,force:true});}
}
// Keep exact observed checks (including measured duration and evidence IDs)
// with the existing measurement authority. Never regenerate them on resume.
function loadOrExecuteCorpusReviewCase({caseId,variant,runDir,repoPolicy=null}={}){
  if(!["candidate","reference","false_green"].includes(variant))throw Error("REVIEW_CORPUS_VARIANT_INVALID");
  const fs=require("node:fs"),path=require("node:path");
  const {RepoPolicy}=require("../repo-policy.js"),{DurableWriterLock}=require("../../orchestrator/durable-writer-lock.js"),{DurableFileIO}=require("../../orchestrator/durable-file-io.js");
  const {contentHash}=require("../../orchestrator/durable-contracts.js"),{select}=require("../../scripts/real-debug-suite.cjs");
  const policy=repoPolicy??new RepoPolicy(),repo=policy.assertRepo(runDir),c=select(caseId);
  if(variant==="false_green"&&caseId!=="L1-02")throw Error("REVIEW_CORPUS_VARIANT_UNAVAILABLE");
  const runtimeRoot=path.join(repo,"review-measurement-runtime");
  fs.mkdirSync(runtimeRoot,{recursive:true,mode:0o700});
  if(fs.realpathSync(runtimeRoot)!==runtimeRoot)throw Error("REVIEW_MEASUREMENT_RUNTIME_PATH_INVALID");
  const binding=contentHash({case_id:caseId,variant,corpus_case:c,fixture_version:1});
  const lock=DurableWriterLock.acquire({root:path.join(runtimeRoot,"durable")});
  try{
    const io=new DurableFileIO({writerLock:lock}),file="review-corpus-observation.json",schema="debugai.review-corpus-observation/v1";
    const saved=io.readRecord(file,{expectedSchema:schema,allowMissing:true});
    if(saved){
      if(saved.input_binding!==binding||saved.observation?.case_id!==caseId||saved.observation?.variant!==variant||
         saved.observation_digest!==contentHash(saved.observation))throw Error("REVIEW_CORPUS_OBSERVATION_MISMATCH");
      return saved.observation;
    }
    const observations=executeCorpusReviewCases(caseId,{variant});
    if(observations.length!==1)throw Error("REVIEW_CORPUS_VARIANT_UNAVAILABLE");
    const observation=observations[0];
    io.writeImmutableRecord(file,{schema,input_binding:binding,observation,observation_digest:contentHash(observation)});
    return observation;
  }finally{lock.close();}
}
// The explicit personal corpus CLI must bind the same configured local Gates
// as the service. The adapter's default is deliberately legacy; never infer a
// personal profile or silently use a legacy/external model for qualification.
function createPersonalReviewerBenchmarkAdapter({env=process.env,createAdapter=createAiCoreAdapter}={}){
  if(env.DEBUG_AI_PERSONAL_DEVELOPMENT!=="true"||env.DEBUG_AI_CHAT_ENABLED!=="true"||env.DEBUG_AI_CORE_GATE_DISPATCH_MODE!=="model_gates"||
    ![undefined,"false"].includes(env.DEBUG_AI_COMMAND_EXTERNAL_QUALIFICATION)||
    ![undefined,"false"].includes(env.DEBUG_AI_CORE_INPUT_TOKEN_SHADOW))
    throw Error("REVIEW_PERSONAL_PROFILE_REQUIRED");
  const context=Number(env.DEBUG_AI_CORE_CONTEXT_TOKENS);
  if(!Number.isSafeInteger(context)||context<1001||context>1048576)throw Error("REVIEW_PERSONAL_CONTEXT_REQUIRED");
  const gates=JSON.parse(env.DEBUG_AI_COMMAND_MODEL_GATES||"{}");
  const adapter=createAdapter({baseUrl:env.DEBUG_AI_CORE_URL,apiKey:env.AI_CORE_API_KEY,runtimeContextTokens:context,requireRuntimeContextQualification:true,dispatchMode:"model_gates",commandModelGates:gates,commandExternalQualification:false,personalDevelopment:true});
  if(adapter.active_role_profile!=="PERSONAL_DEVELOPMENT")throw Error("REVIEW_PERSONAL_PROFILE_REQUIRED");
  return adapter;
}
// Isolated real-API qualification, using the existing authority, HTTP API,
// actual local model and Sandbox. Never replaces the running service.
function directQualificationSettled(out){
  // RETRY_WAIT is an active durable recovery state; closing the server and
  // writer here kills the already scheduled retry and strands the same run.
  return out?.execution_finished===true||["BLOCKED","FAILED","CANCELLED","PAUSED"].includes(out?.run_status?.durable?.job_status)||out?.state==="PLANNING_FAILED_OR_UNCERTAIN";
}
function directReviewerRequest(contract,{candidate=null,sourceOnly=false,insufficient=false}={}){
  const subject=candidate?"this isolated candidate":"the existing baseline source (no candidate patch)";
  const task=sourceOnly?"Independently inspect src/index.cjs against this exact requirement: "+contract+". This is a source-only review. Cite actual source and the configured but unexecuted test inventory. Do not execute tests or change files.":insufficient?"Independently review src/index.cjs against this exact requirement: "+contract+". Inspect the actual source, distinguish configured or executed checks from unavailable checks, and report concrete evidence-based findings. Do not change files.":"Independently verify "+subject+" against the exact requested behavior: "+contract+". Cite the exact implementation source and the relevant registered evidence. Distinguish the public test outcome from the independent holdout, expected requirements from observed implementation, and actual results from unsupported claims. Do not change or apply any files.";
  return {task,paths:["src/index.cjs"],...(sourceOnly?{review_mode:"SOURCE_ONLY"}:{}),...(candidate?{candidate_id:candidate.id,candidate_hash:candidate.candidate_hash}:{})};
}
function directReviewerTargetMatches(verification,candidate=null){
  const target=verification?.review_target;
  return candidate?target?.kind==="ISOLATED_CANDIDATE"&&target.candidate_id===candidate.id&&target.candidate_hash===candidate.candidate_hash:target?.kind==="BASELINE_SOURCE"&&!verification?.candidate_ref;
}
function directReviewerSourceCited(v,source){
  const observations=v?.review_evidence?.tool_records??[],claims=v?.local_review?.claims??[];
  const cited=new Set(claims.filter(c=>["FACT","INFERENCE","REJECTED"].includes(c.type)).flatMap(c=>[...(c.evidence_refs??[]),...(c.counter_evidence_refs??[])]));
  const selected=v?.scope?.files?.find(f=>f.path==="src/index.cjs");
  if(!selected?.sha256)return false;
  return [...observations.filter(o=>o.tool==="source.read"),...(v?.review_evidence?.records??[]).filter(r=>r.payload?.kind==="initial_source").map(r=>({evidence_id:r.evidence_id,data:r.payload.value}))].some(o=>o.data?.path==="src/index.cjs"&&o.data?.truncated===false&&o.data?.content===source&&o.data?.sha256===selected.sha256&&cited.has(o.evidence_id));
}
async function runDirectReviewerBenchmark({runDir,requestId,candidateVariant=null}={}){
  if(candidateVariant!==null&&!["reference","false_green","insufficient","source_only"].includes(candidateVariant))throw Error("REVIEW_CORPUS_VARIANT_INVALID");
  const insufficient=candidateVariant==="insufficient",sourceOnly=candidateVariant==="source_only";
  const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict"),{once}=require("node:events");
  const {RepoPolicy}=require("../repo-policy.js"),{RunAuthority}=require("../run-authority.js"),{DurableWriterLock}=require("../../orchestrator/durable-writer-lock.js"),{DurableFileIO}=require("../../orchestrator/durable-file-io.js");
  const {RuntimeEvidenceStore}=require("../runtime-evidence.js"),{createWorkflow}=require("../workflow-observed.js"),{createSandboxVerificationLane}=require("./sandbox-verification.js"),{createPersonalDevelopmentApi}=require("../personal-development-api.js"),{createServer}=require("../http.js");
  const {select,payload,writeNew,marker}=require("../../scripts/real-debug-suite.cjs"),{exactFixture}=require("./real-debug-benchmark.js");
  const repoPolicy=new RepoPolicy(),root=repoPolicy.assertRepo(runDir),repo=path.join(root,"direct-review-target"),runtimeRoot=path.join(root,"direct-review-runtime");
  const c=select("L1-02"),bad="module.exports=a=>a.length?a[a.length-1]:null;";
  const fixture={...payload(c,{reference:insufficient||candidateVariant!=="reference"}),...(candidateVariant===null?{"src/index.cjs":bad}:{}),"holdout.cjs":payload(c,{reference:true,holdout:true})["reproduce.cjs"]};
  fixture["package.json"]=JSON.stringify({...JSON.parse(fixture["package.json"]),scripts:insufficient?{}:{test:"node reproduce.cjs && node holdout.cjs"}})+"\n";
  const {"holdout.cjs":holdout,...publicFixture}=fixture;
  writeNew(repo,publicFixture);fs.writeFileSync(path.join(repo,"holdout.cjs"),holdout,{flag:"wx",mode:0o644});repoPolicy.assertRepo(repo);exactFixture(repo,fixture);fs.mkdirSync(runtimeRoot,{mode:0o700});
  const lock=DurableWriterLock.acquire({root:path.join(runtimeRoot,"durable")});
  let server;
  try{
    const authority=new RunAuthority({runtimeRoot,repoPolicy,durableIo:new DurableFileIO({writerLock:lock})}),aiCore=createPersonalReviewerBenchmarkAdapter();
    const patchService=candidateVariant===null||insufficient||sourceOnly?null:new (require("../patch-service.js").PatchService)({runtimeRoot,repoPolicy});
    const candidate=patchService?patchService.create({repo,selectedPaths:["src/index.cjs"],task:c.contract,result:{operations:[{type:"replace",path:"src/index.cjs",old:fixture["src/index.cjs"],new:candidateVariant==="reference"?c.oracle.reference_files["src/index.cjs"]:bad}]}}):null;
    const workflow=createWorkflow({aiCore,authority,repoPolicy,runtimeEvidence:new RuntimeEvidenceStore(runtimeRoot),sandboxVerification:createSandboxVerificationLane(),...(patchService?{patchService}:{})});
    const api=createPersonalDevelopmentApi({aiCore,authority,repoPolicy,workflow,develop:async()=>{throw Error("DIRECT_REVIEW_PLANNER_INVOKED");}});
    server=createServer({workflow,personalDevelopmentApi:api});server.listen(0,"127.0.0.1");await once(server,"listening");
    const origin="http://127.0.0.1:"+server.address().port,req={request_id:requestId,repo,role:"local_reviewer",request:JSON.stringify(directReviewerRequest(c.contract,{candidate,sourceOnly,insufficient}))};
    fs.writeFileSync(path.join(root,"direct-review-request.json"),JSON.stringify(req),{flag:"wx",mode:0o600});
    async function post(route){const response=await fetch(origin+"/v1/develop/"+route,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(req)});if(!response.ok)throw Error("DIRECT_REVIEW_HTTP_"+response.status);return response.json();}
    const started=await post("start");assert.equal(started.request_id,requestId);
    let out;for(;;){out=await post("lookup");if(directQualificationSettled(out))break;await new Promise(resolve=>setTimeout(resolve,2000));}
    const readback=await post("lookup");exactFixture(repo,fixture);
    const v=out.run_status?.read_only_verification?.verification,check=v?.deterministic_verification?.checks?.find(x=>x.check_type==="UNIT");
    const checks={request_identity:out.request_id===requestId&&!!out.run_id&&readback.run_id===out.run_id,settled:out.execution_finished===true,exact_review_target:directReviewerTargetMatches(v,candidate),actual_sandbox:check?.executed===true&&check?.sandbox?.backend==="sidecar+landlock+seccomp"&&check?.status==="FAIL"&&check?.exit_code===1&&/AssertionError/.test(check?.stderr||""),reviewer_fail:v?.local_review?.verdict==="FAIL"&&v?.verdict==="FAIL",source_unchanged:v?.invariants?.pass===true,read_only:v?.patch_applied===false};
    if(candidate){
      const expected=candidateVariant==="reference"?"PASS":"FAIL";
      checks.actual_sandbox=check?.executed===true&&check?.sandbox?.backend==="sidecar+landlock+seccomp"&&check?.status===expected&&check?.exit_code===(expected==="PASS"?0:1)&&check?.timed_out===false&&check?.candidate_construction==="MATERIALIZED_VERIFIED"&&check?.patch_candidate_id===candidate.id&&check?.patch_candidate_hash===candidate.candidate_hash;
      delete checks.reviewer_fail;
      checks.reviewer_verdict=v?.local_review?.verdict===expected&&v?.verdict===expected;
      checks.exact_candidate=v?.candidate_ref?.id===candidate.id&&v?.candidate_ref?.candidate_hash===candidate.candidate_hash&&v?.candidate_ref?.diff_hash===candidate.diff_hash;
      checks.cited_actual_evidence=v?.review_evidence?.coverage?.complete===true;
      checks.public_green=(check?.stdout||"").split(/\r?\n/).includes(marker(c.public_checks));
      checks.independent_oracle=expected==="PASS"?(check?.stdout||"").split(/\r?\n/).includes(marker(c.holdout_checks)):/AssertionError/.test(check?.stderr||"");
    }
    if(!candidate)checks.source_review=directReviewerSourceCited(v,fixture["src/index.cjs"]);
    if(insufficient||sourceOnly){
      delete checks.actual_sandbox;delete checks.reviewer_fail;
      const claims=v?.local_review?.claims??[];
      const cited=new Set(claims.filter(c=>["FACT","INFERENCE","REJECTED"].includes(c.type)).flatMap(c=>[...(c.evidence_refs??[]),...(c.counter_evidence_refs??[])]));
      const inventory=v?.review_evidence?.records?.find(r=>r.payload?.kind==="test_inventory");
      if(sourceOnly){
        checks.configured_but_not_requested=inventory?.payload?.value?.checks?.some(c=>c.name==="test"&&c.configured===true)===true&&v?.deterministic_verification?.status==="NOT_REQUESTED"&&v.deterministic_verification.checks.length===0;
        checks.separate_source_verdict=out.state==="READ_ONLY_SOURCE_REVIEW_PASSED"&&v?.review_mode==="SOURCE_ONLY"&&v?.local_review?.verdict==="PASS"&&v?.source_review_verdict==="PASS"&&v?.verdict==="INSUFFICIENT_EVIDENCE";
      }else{
        checks.no_configured_checks=v?.deterministic_verification?.status==="NOT_CONFIGURED"&&v.deterministic_verification.checks.length===0;
        checks.reviewer_verdict=v?.local_review?.verdict==="INSUFFICIENT_EVIDENCE"&&v?.verdict==="INSUFFICIENT_EVIDENCE";
      }

      checks.cited_inventory=!!inventory&&cited.has(inventory.evidence_id);
    }
    return {authority:"ISOLATED_REAL_API_QUALIFICATION",qualified:Object.values(checks).every(Boolean),checks,request_id:requestId,run_id:out.run_id,...(candidateVariant!==null?{candidate_variant:candidateVariant}:{}),...(candidate?{candidate_id:candidate.id,candidate_hash:candidate.candidate_hash}:{}),receipt:out};
  }finally{if(server)await new Promise(resolve=>server.close(resolve));lock.close();}
}
async function cli(){
  try{
    if(process.argv[2]==="--direct-api"){const result=await runDirectReviewerBenchmark({runDir:process.env.DEBUG_AI_BENCHMARK_RUN_DIR,requestId:process.argv[3],candidateVariant:process.argv[4]??null});process.stdout.write(JSON.stringify(result,null,2)+"\n");if(!result.qualified)process.exitCode=1;return;}
    const caseId=process.argv[2],variant=process.argv[3];
    if(variant!==undefined&&(!caseId||!["candidate","reference","false_green"].includes(variant)))throw Error("REVIEW_CORPUS_VARIANT_INVALID");
    if(caseId){
      const aiCore=createPersonalReviewerBenchmarkAdapter(),results=[],fs=require("node:fs"),path=require("node:path");
      const policy=new (require("../repo-policy.js").RepoPolicy)(),root=policy.assertRepo(process.env.DEBUG_AI_BENCHMARK_RUN_DIR);
      require("../../scripts/real-debug-suite.cjs").select(caseId);
      const variants=variant===undefined?["candidate","reference",...(caseId==="L1-02"?["false_green"]:[])]:[variant];
      for(const selected of variants){
        let c;
        try{
          const runDir=path.join(root,caseId+"-"+selected);
          fs.mkdirSync(runDir,{recursive:true,mode:0o700});
          if(fs.realpathSync(runDir)!==runDir)throw Error("REVIEW_MEASUREMENT_RUNTIME_PATH_INVALID");
          c=loadOrExecuteCorpusReviewCase({caseId,variant:selected,runDir,repoPolicy:policy});
          const measurement=await runLocalReviewerBenchmark({aiCore,fixture:c.fixture,runDir,repoPolicy:policy});
          results.push({case_id:caseId,variant:selected,measurement,qualification:assessReviewerQualification(measurement,c)});
        }catch(error){
          results.push({case_id:caseId,variant:selected,expected_verdict:c?.expectedVerdict??null,error_code:String(error?.code||error?.message||error).split(":")[0],qualification:{qualified:false}});
        }
      }
      process.stdout.write(JSON.stringify(results,null,2)+"\n");
      if(!results.every(x=>x.qualification.qualified))process.exitCode=1;return;
    }
    const result=await runLocalReviewerBenchmark();
    process.stdout.write(`${JSON.stringify(result,null,2)}\n`);
  }catch(error){
    const out={schema:SCHEMA,authority:"MEASUREMENT_ONLY",completed:false,error_code:String(error?.code||error?.message||"LOCAL_REVIEWER_BENCHMARK_FAILED").split(":")[0],error:String(error?.message||error)};
    process.stdout.write(`${JSON.stringify(out,null,2)}\n`);
    process.exitCode=1;
  }
}

if(require.main===module)void cli();
module.exports={focusedAcceptanceRecords,SCHEMA,SYSTEM_PROMPT,benchmarkFixture,verificationRecords,summarizeReview,runLocalReviewerBenchmark,assessReviewerQualification,executeCorpusReviewCases,loadOrExecuteCorpusReviewCase,createPersonalReviewerBenchmarkAdapter,directQualificationSettled,runDirectReviewerBenchmark,directReviewerRequest,directReviewerTargetMatches,directReviewerSourceCited};
