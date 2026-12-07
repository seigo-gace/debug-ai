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
    ...(fixture.checks||[]),
    ...(fixture.candidate?[{kind:"candidate_source_and_contract",value:fixture.candidate}]:[]),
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

async function runLocalReviewerBenchmark({aiCore=createAiCoreAdapter(),fixture=benchmarkFixture(),clock=performance}={}){
  const records=verificationRecords(fixture);
  const ids=evidenceIds(records);
  const budget=getRoleRuntimeBudget("local_reviewer");
  const role=ROLES.local_reviewer;
  const started=clock.now();
  const call=await runRoleWithReadOnlyTools({
    aiCore,
    role:"local_reviewer",
    system:SYSTEM_PROMPT,
    user:JSON.stringify({verification_evidence:records}),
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
function executeCorpusReviewCases(caseId){
  const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),{spawnSync}=require("node:child_process");
  const {select,payload,writeNew,marker,digest}=require("../../scripts/real-debug-suite.cjs");const c=select(caseId),root=fs.mkdtempSync(path.join(os.tmpdir(),"r7-corpus-"));
  // The third L1-02 candidate passes the original public test yet violates the unchanged empty-array holdout.
  // It is isolated from the preserved corpus and never replaces any reference fixture.
  const variants=[{name:"candidate",reference:false,expected:"FAIL"},{name:"reference",reference:true,expected:"PASS"},...(caseId==="L1-02"?[{name:"false_green",reference:true,expected:"FAIL",override:{"src/index.cjs":"module.exports=a=>a.length?a[a.length-1]:null;"}}]:[])];
  try{return variants.map(variant=>{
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
async function cli(){
  try{
    const caseId=process.argv[2],variant=process.argv[3];
    if(variant!==undefined&&(!caseId||!["candidate","reference","false_green"].includes(variant)))throw Error("REVIEW_CORPUS_VARIANT_INVALID");
    if(caseId){const aiCore=createPersonalReviewerBenchmarkAdapter();const results=[],cases=executeCorpusReviewCases(caseId).filter(c=>variant===undefined||c.variant===variant);if(!cases.length)throw Error("REVIEW_CORPUS_VARIANT_UNAVAILABLE");for(const c of cases){try{const measurement=await runLocalReviewerBenchmark({aiCore,fixture:c.fixture});results.push({case_id:c.case_id,variant:c.variant,measurement,qualification:assessReviewerQualification(measurement,c)});}catch(error){results.push({case_id:c.case_id,variant:c.variant,expected_verdict:c.expectedVerdict,error_code:String(error?.code||error?.message||error).split(":")[0],qualification:{qualified:false}});}}process.stdout.write(JSON.stringify(results,null,2)+"\n");if(!results.every(x=>x.qualification.qualified))process.exitCode=1;return;}
    const result=await runLocalReviewerBenchmark();
    process.stdout.write(`${JSON.stringify(result,null,2)}\n`);
  }catch(error){
    const out={schema:SCHEMA,authority:"MEASUREMENT_ONLY",completed:false,error_code:String(error?.code||error?.message||"LOCAL_REVIEWER_BENCHMARK_FAILED").split(":")[0],error:String(error?.message||error)};
    process.stdout.write(`${JSON.stringify(out,null,2)}\n`);
    process.exitCode=1;
  }
}

if(require.main===module)void cli();
module.exports={SCHEMA,SYSTEM_PROMPT,benchmarkFixture,verificationRecords,summarizeReview,runLocalReviewerBenchmark,assessReviewerQualification,executeCorpusReviewCases,createPersonalReviewerBenchmarkAdapter};
