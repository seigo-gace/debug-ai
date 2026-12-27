#!/usr/bin/env node
"use strict";

const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {fetch,Agent}=require("undici");
const {validateRepositoryRevisionBlock}=require("../server/control/repository-revision-gate.js");

const VERSION="debugai-cli/v1";

function usage(){return [
  "debugai health",
  'debugai develop <start|lookup> --input-json <request-id/repo/request JSON>',
  'debugai analyze "<request>" [--repo <server-visible-path>] [--run-id <id>]',
  'debugai start "<request>" [--repo <server-visible-path>]',
  'debugai analyze --input-json <exact request/repo/run_id JSON>',
  'debugai start --input-json <exact request/repo JSON>',
  'debugai resume [--run-id <id>] [--recovery-json <exact server recovery contract> | --field-directive-json <scoped clarification; requires exact run ID>]',
  'debugai wait [<run-id>] [--interval-ms <n>] [--timeout-ms <n>]',
  'debugai patch "<purpose>" [--run-id <id>] [--paths <a,b>]',
  'debugai patch --input-json <exact run_id/purpose/paths JSON>',
  "debugai verify [--repo <server-visible-path>] [--paths <a,b>]",
  'debugai verify --input-json <exact repo/paths/change_scope/task/candidate_ref JSON>',
  "debugai status <run-id>",
  "debugai inspect <run-id>",
  'debugai server-command <request|status> --input-json <service-contract-json>',
  'debugai gitops <request|status> --input-json <service-contract-json>',
].join("\n");}

function parseArgs(argv){
  const positional=[],flags={};
  for(let i=0;i<argv.length;i++){
    const value=argv[i];
    if(!value.startsWith("--")){positional.push(value);continue;}
    const equal=value.indexOf("=");
    if(equal>2){flags[value.slice(2,equal)]=value.slice(equal+1);continue;}
    const name=value.slice(2);
    if(i+1<argv.length&&!argv[i+1].startsWith("--"))flags[name]=argv[++i];else flags[name]=true;
  }
  return{positional,flags};
}

function splitList(value){return [...new Set(String(value||"").split(",").map(x=>x.trim()).filter(Boolean))];}
function stateFile(env=process.env){if(env.DEBUGAI_STATE_FILE)return path.resolve(env.DEBUGAI_STATE_FILE);const root=env.XDG_STATE_HOME?path.resolve(env.XDG_STATE_HOME):path.join(os.homedir(),".local","state");return path.join(root,"debugai","session.json");}
function loadState(file){if(!fs.existsSync(file))return null;const value=JSON.parse(fs.readFileSync(file,"utf8"));return value&&value.schema===VERSION?value:null;}
function saveState(file,value){fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});const temporary=`${file}.${process.pid}.tmp`;fs.writeFileSync(temporary,`${JSON.stringify({schema:VERSION,...value},null,2)}\n`,{mode:0o600});fs.renameSync(temporary,file);}
function serverUrl(flags,env=process.env){const value=String(flags.url||env.DEBUGAI_URL||"http://127.0.0.1:8787").replace(/\/$/,"");const url=new URL(value);if(!["http:","https:"].includes(url.protocol))throw new Error("DEBUGAI_URL_PROTOCOL_INVALID");return url.toString().replace(/\/$/,"");}
function serverRepo(input,env=process.env){
  const repo=path.resolve(String(input||process.cwd())),serverRoot=path.resolve(env.DEBUGAI_SERVER_WORKSPACE_ROOT||"/workspace"),hostRoot=env.DEBUGAI_WORKSPACE_HOST_PATH?path.resolve(env.DEBUGAI_WORKSPACE_HOST_PATH):null;
  if(repo===serverRoot||repo.startsWith(`${serverRoot}${path.sep}`))return repo;
  if(hostRoot&&(repo===hostRoot||repo.startsWith(`${hostRoot}${path.sep}`)))return path.join(serverRoot,path.relative(hostRoot,repo));
  return path.join(serverRoot,path.basename(repo));
}

// New personal development requests require an explicit, unambiguous target.
// Keep legacy CLI mapping separate for existing callers. Never guess a repo
// from cwd/basename; the HTTP RepoPolicy remains the final authorization owner.
function developServerRepo(input,env=process.env){
  if(typeof input!=="string"||!input.trim()||input!==input.trim()||!path.isAbsolute(input)||input.includes("\0")||input.split(path.sep).includes(".."))throw Error("DEVELOP_REPO_EXPLICIT_ABSOLUTE_REQUIRED");
  const repo=path.resolve(input),serverRoot=path.resolve(env.DEBUGAI_SERVER_WORKSPACE_ROOT||"/workspace"),hostRoot=env.DEBUGAI_WORKSPACE_HOST_PATH?path.resolve(env.DEBUGAI_WORKSPACE_HOST_PATH):null;
  const inside=(root,target)=>{const rel=path.relative(root,target);return rel!==""&&rel!==".."&&!rel.startsWith(".."+path.sep)&&!path.isAbsolute(rel);};
  if(repo===serverRoot||repo===hostRoot)throw Error("DEVELOP_REPO_ROOT_NOT_REPO");
  if(inside(serverRoot,repo))return repo;
  if(hostRoot&&inside(hostRoot,repo))return path.join(serverRoot,path.relative(hostRoot,repo));
  throw Error("DEVELOP_REPO_PATH_NOT_MAPPED");
}

// Structured verification preserves exact path-array and request/candidate identity
// through the existing verify endpoint. No candidate authority is granted here:
// the server checks candidate integrity, repo binding and the isolated lane.
function structuredVerificationInput(raw,env=process.env){
  let body;try{if(typeof raw!=="string")throw Error();body=JSON.parse(raw);}catch{throw Error("VERIFY_INPUT_JSON_INVALID");}
  if(!body||typeof body!=="object"||Array.isArray(body)||Object.keys(body).some(k=>!["repo","paths","change_scope","task","candidate_ref"].includes(k)))throw Error("VERIFY_INPUT_INVALID");
  const repo=developServerRepo(body.repo,env);
  const paths=(key)=>{
    if(!Object.hasOwn(body,key))return [];
    const values=body[key];
    if(!Array.isArray(values)||values.length>200||values.some(p=>typeof p!=="string"||!p.length||p.includes("\0")))throw Error("VERIFY_PATHS_INVALID");
    return values;
  };
  if(Object.hasOwn(body,"task")&&typeof body.task!=="string")throw Error("VERIFY_TASK_INVALID");
  let candidateRef;
  if(Object.hasOwn(body,"candidate_ref")){
    candidateRef=body.candidate_ref;
    if(!candidateRef||typeof candidateRef!=="object"||Array.isArray(candidateRef)||Object.keys(candidateRef).sort().join("|")!=="candidate_hash|id"||
      typeof candidateRef.id!=="string"||!/^patch_[a-f0-9]{24}$/.test(candidateRef.id)||typeof candidateRef.candidate_hash!=="string"||!/^[a-f0-9]{64}$/.test(candidateRef.candidate_hash))throw Error("VERIFY_CANDIDATE_REF_INVALID");
  }
  return {repo,selectedPaths:paths("paths"),changeScope:paths("change_scope"),task:body.task??"",...(candidateRef?{candidateRef}:{})};
}

// A successful HTTP exchange may contain a stale or foreign verification.
// Validate only existing owner receipt fields; this cannot establish fresh
// execution against the same identity or authorize any additional action.
function assertStructuredVerificationReceipt(result,body,errorCode="VERIFY_STRUCTURED_RECEIPT_MISMATCH_OUTCOME_UNKNOWN"){
  const fail=()=>{throw Error(errorCode);};
  if(!result||typeof result!=="object"||Array.isArray(result)||
    result.schema!=="debugai.verify-result/v1"||result.repo!==body.repo||
    result.read_only!==true||result.patch_applied!==false||
    !["PASS","FAIL","UNKNOWN","INSUFFICIENT_EVIDENCE"].includes(result.verdict))fail();
  // Current verifyReadOnly receipts name their reporting scope. A known
  // same-repo/candidate receipt for different requested files or change
  // scope is not evidence for this verification. Historical receipts without
  // this optional projection retain their existing compatibility.
  if(Object.hasOwn(result,"scope")){
    const scope=result.scope;
    if(!scope||!["FILES","REPOSITORY"].includes(scope.mode)||!Array.isArray(scope.files)||
      !Array.isArray(scope.change_scope)||JSON.stringify(scope.change_scope)!==JSON.stringify(body.changeScope)||
      Object.hasOwn(scope,"unavailable_paths")&&!Array.isArray(scope.unavailable_paths))fail();
    // Same repository-relative lexical semantics as the server source reader;
    // never resolve a client-local path or treat traversal as another path.
    const relative=p=>{
      if(typeof p!=="string"||!p.length||p.includes("\0"))return null;
      const rel=p.replace(/\\/g,"/");
      if(path.posix.isAbsolute(rel)||/^[A-Za-z]:\//.test(rel)||rel.split("/").includes(".."))return null;
      const normalized=path.posix.normalize(rel);
      return normalized==="."?null:normalized;
    };
    const requested=body.selectedPaths.map(relative),observed=scope.files.map(row=>relative(row?.path)),unavailable=(scope.unavailable_paths??[]).map(row=>relative(row?.path));
    // Candidate-created paths can legitimately be absent from baseline
    // scope.files. Their exact candidate identity is checked below.
    const candidatePaths=body.candidateRef&&Array.isArray(result.candidate_ref?.files)?result.candidate_ref.files.map(relative):[];
    const allowed=new Set([...requested,...candidatePaths]);
    // The producer reports FILES for observed or explicitly unavailable
    // baseline paths, otherwise REPOSITORY. Its explicit candidate scope is
    // selected paths plus candidate files, not other observed source.
    if([...requested,...observed,...unavailable,...candidatePaths].some(p=>p===null)||
      scope.mode!==(observed.length||unavailable.length?"FILES":"REPOSITORY")||
      (requested.length||body.candidateRef)&&[...observed,...unavailable].some(p=>!allowed.has(p))||
      result.verdict==="PASS"&&unavailable.length||
      requested.some(p=>!observed.includes(p)&&!candidatePaths.includes(p)&&!(result.verdict!=="PASS"&&unavailable.includes(p))))fail();
  }
  if(!body.candidateRef){
    if(Object.hasOwn(result,"candidate_ref")||Object.hasOwn(result,"review_target")&&
      (!result.review_target||Object.keys(result.review_target).sort().join("|")!=="kind"||result.review_target.kind!=="BASELINE_SOURCE"))fail();
    return;
  }
  const ref=result.candidate_ref,target=result.review_target;
  if(Object.hasOwn(result,"review_target")&&(!target||target.kind!=="ISOLATED_CANDIDATE"||
    target.candidate_id!==body.candidateRef.id||target.candidate_hash!==body.candidateRef.candidate_hash))fail();
  if(!ref||typeof ref!=="object"||Array.isArray(ref)||
    ref.id!==body.candidateRef.id||ref.candidate_hash!==body.candidateRef.candidate_hash||
    typeof ref.diff_hash!=="string"||!/^[a-f0-9]{64}$/.test(ref.diff_hash)||
    !Array.isArray(ref.files)||!ref.files.length||ref.files.some(p=>typeof p!=="string"||!p.length||p.includes("\0")))fail();
}

// Structured MCP analysis uses the same legacy repository mapping and
// HTTP endpoint. The original request is data, not another CLI flag.
function structuredAnalysisInput(raw,command,env){
  let body;try{if(typeof raw!=="string")throw Error();body=JSON.parse(raw);}catch{throw Error("ANALYSIS_STRUCTURED_INPUT_INVALID");}
  const allowed=command==="analyze"?["request","repo","run_id"]:["request","repo"];
  if(!body||typeof body!=="object"||Array.isArray(body)||Object.keys(body).some(k=>!allowed.includes(k))||
    typeof body.request!=="string"||!body.request.trim()||typeof body.repo!=="string"||!body.repo.trim()||body.repo.includes("\0")||
    Object.hasOwn(body,"run_id")&&(typeof body.run_id!=="string"||!body.run_id.trim()||body.run_id.includes("\0")))
    throw Error("ANALYSIS_STRUCTURED_INPUT_INVALID");
  return {instruction:body.request,requestedRunId:body.run_id??"",repo:serverRepo(body.repo,env)};
}

// Structured MCP candidate intake preserves the exact path array and literal
// purpose. Existing server Run/candidate/RepoPolicy checks remain authoritative.
// The packet codec trims outer path whitespace: reject it instead of retargeting.
function structuredPatchInput(raw){
  let body;try{if(typeof raw!=="string")throw Error();body=JSON.parse(raw);}catch{throw Error("PATCH_STRUCTURED_INPUT_INVALID");}
  if(!body||typeof body!=="object"||Array.isArray(body)||Object.keys(body).some(k=>!["run_id","purpose","paths"].includes(k))||
    typeof body.run_id!=="string"||!body.run_id.trim()||body.run_id.includes("\0")||typeof body.purpose!=="string"||!body.purpose.trim()||
    Object.hasOwn(body,"paths")&&(!Array.isArray(body.paths)||body.paths.length>200||body.paths.some(p=>typeof p!=="string"||!p.length||p!==p.trim()||p.includes("\0"))))
    throw Error("PATCH_STRUCTURED_INPUT_INVALID");
  return {runId:body.run_id,task:body.purpose,selectedPaths:body.paths??[]};
}

function httpTimeoutMs(env=process.env){
  const value=Number(env.DEBUGAI_HTTP_TIMEOUT_MS||1800000);
  if(!Number.isFinite(value)||value<1000||value>3600000)throw new Error("DEBUGAI_HTTP_TIMEOUT_INVALID");
  return Math.trunc(value);
}

async function requestJson(base,route,{method="GET",body,env=process.env,deadline=null}={}){
  const configuredTimeout=httpTimeoutMs(env);
  const remaining=deadline===null?configuredTimeout:Math.ceil(deadline-performance.now());
  if(remaining<=0)throw Error("WAIT_TIMEOUT");
  const timeoutMs=Math.min(configuredTimeout,remaining);
  const signal=AbortSignal.timeout(timeoutMs);
  const dispatcher=new Agent({
    headersTimeout:timeoutMs,
    bodyTimeout:timeoutMs,
    connectTimeout:Math.min(timeoutMs,30000)
  });
  try{
    const response=await fetch(`${base}${route}`,{
      method,
      headers:body?{"content-type":"application/json"}:undefined,
      body:body?JSON.stringify(body):undefined,
      dispatcher,
      signal
    });
    const text=await response.text();
    let value;
    try{value=JSON.parse(text);}
    catch{throw new Error(`DEBUGAI_HTTP_NON_JSON:${response.status}`);}
    if(!response.ok){
      const error=new Error(String(value?.error||`DEBUGAI_HTTP_${response.status}`));
      error.status=response.status;
      error.response=value;
      if(route==="/v1/runs/resume"&&method==="POST"&&response.status===400&&value?.code==="DURABLE_REPOSITORY_REVISION_BLOCKED"&&value.run_id===body?.runId&&
         typeof body.runId==="string"&&/^[A-Za-z0-9_-]{1,200}$/.test(body.runId)){
        const block=validateRepositoryRevisionBlock(value.repository_revision_gate,value.error);
        if(block){error.run_id=body.runId;error.repository_revision_gate=block;}
      }
      throw error;
    }
    return value;
  }catch(error){
    if(deadline!==null&&(performance.now()>=deadline||(remaining<=configuredTimeout&&signal.aborted)))throw Error("WAIT_TIMEOUT",{cause:error});
    throw error;
  }finally{
    if(signal.aborted)await dispatcher.destroy();else await dispatcher.close();
  }
}

function summary(command,result){
  if(command==="develop")return `Lord develop: ${result.state||"UNKNOWN"} run=${result.run_id||"NONE"} complete=${result.complete===true} followup_required=${result.followup_required===undefined?"UNKNOWN":result.followup_required===true}`;
  if(command==="health")return result.ok?"DebugAI health: PASS":"DebugAI health: FAIL";
  if(command==="analyze"||command==="start"||command==="resume")return `DebugAI ${command}: ${result.state||"UNKNOWN"} run=${result.run_id||"UNKNOWN"}`;
  if(command==="patch")return `DebugAI patch candidate: ${result.state||"UNKNOWN"} run=${result.run_id||"UNKNOWN"}`;
  if(command==="verify")return `DebugAI verify: ${result.verdict||"UNKNOWN"}`;
  if(command==="status"||command==="wait")return `DebugAI ${command}: ${result.durable?.job_status||result.state||"UNKNOWN"} run=${result.run_id||"UNKNOWN"}`;
  if(command==="inspect")return `DebugAI inspect: run=${result.run?.run_id||"UNKNOWN"}`;
  if(command==="server-command"||command==="gitops")return `DebugAI ${command}: ${result.state||"UNKNOWN"} id=${result.id||"UNKNOWN"}`;
  return "DebugAI command complete";
}

// Both existing control services normalize the requested id before their
// authoritative status lookup. A successful transport must not substitute a
// foreign status receipt. Keep GitOps' historical QUEUED request schema;
// all other successful status replies use the producer's status schema.
function assertControlStatusReceipt(command,body,result){
  const gitops=command==="gitops",id=String(body?.id||"").trim();
  const expectedSchema=gitops?"debugai.gitops-status/v1":"debugai.server-command-status/v1";
  const compatibleSchema=result?.schema===expectedSchema||gitops&&result?.state==="QUEUED"&&result?.schema==="debugai.gitops-request/v1";
  if(!(gitops?/^gitops_[0-9a-f]{24}$/:/^cmd_[0-9a-f]{24}$/).test(id)||!result||typeof result!=="object"||Array.isArray(result)||result.id!==id||!compatibleSchema||!["QUEUED","RUNNING","PASS","FAIL"].includes(result.state)){
    throw Error(gitops?"GITOPS_STATUS_RECEIPT_MISMATCH":"SERVER_COMMAND_STATUS_RECEIPT_MISMATCH");
  }
}

// The request endpoint creates an existing queue entry before returning.
// A contradictory acknowledgement is an unknown outcome, never a reason
// to resend or follow a different command. These are only fields the
// current producers return, normalized by their existing helpers.
function assertControlRequestReceipt(command,body,result){
  const gitops=command==="gitops",fail=()=>{throw Error(gitops?"GITOPS_REQUEST_RECEIPT_MISMATCH_OUTCOME_UNKNOWN":"SERVER_COMMAND_REQUEST_RECEIPT_MISMATCH_OUTCOME_UNKNOWN");};
  if(!body||typeof body!=="object"||Array.isArray(body)||!result||typeof result!=="object"||Array.isArray(result)||
    result.schema!==(gitops?"debugai.gitops-request/v1":"debugai.server-command-request/v1")||result.state!=="QUEUED"||
    typeof result.id!=="string"||!(gitops?/^gitops_[0-9a-f]{24}$/:/^cmd_[0-9a-f]{24}$/).test(result.id)||
    typeof result.repo!=="string"||!path.posix.isAbsolute(result.repo)||result.repo.includes("\0"))fail();
  // RepoPolicy returns a server-side realpath; a client cannot infer
  // lexical-alias identity. The receipt is not proof of repository
  // canonicalization or same-effect identity beyond the returned fields.
  try{
    if(gitops){
      const {normalizeBranch,normalizeSha}=require("../server/control/gitops-request.js");
      const action=String(body.action||"").trim();
      if(!["publish","deploy","reflect"].includes(action)||body.human_approved!==true||result.action!==action||
        result.branch!==normalizeBranch(body.branch)||result.expected_head!==normalizeSha(body.expected_head,"GITOPS_EXPECTED_HEAD_INVALID"))fail();
    }else{
      const {normalizeCommandId,normalizeArguments}=require("../server/control/server-command-request.js");
      const id=normalizeCommandId(body.command_id),action=id==="canonical.devlog_activate_start"?"write":"read";
      if(result.command_id!==id||result.action!==action||!Array.isArray(result.arguments)||
        JSON.stringify(result.arguments)!==JSON.stringify(normalizeArguments(id,body.arguments))||
        action==="write"&&(body.human_approved!==true||body.master_approved!==true||result.approval_class!=="MASTER"))fail();
    }
  }catch{fail();}
}

async function execute(argv,{env=process.env,cwd=process.cwd()}={}){
  const parsed=parseArgs(argv),command=parsed.positional.shift();if(!command||command==="help"||parsed.flags.help)return{help:usage(),exitCode:command?0:2};const base=serverUrl(parsed.flags,env),sessionFile=stateFile(env),storedSession=(["server-command","gitops","develop"].includes(command)||(["verify","patch","analyze","start"].includes(command)&&Object.hasOwn(parsed.flags,"input-json")))?null:loadState(sessionFile);
  // An implicit session is scoped to its original server. Never send its
  // Run ID or repository to a differently configured runtime.
  const session=storedSession?.server===base?storedSession:null;let result;
  const request=(route,options={})=>requestJson(base,route,{...options,env});
  if(command==="develop"){
    const operation=parsed.positional[0];if(!["start","lookup"].includes(operation))throw Error("DEVELOP_OPERATION_INVALID");
    if(typeof parsed.flags["input-json"]!=="string")throw Error("DEVELOP_INPUT_JSON_REQUIRED");
    const body=JSON.parse(parsed.flags["input-json"]);if(!body||typeof body!=="object"||Array.isArray(body))throw Error("DEVELOP_INPUT_INVALID");body.repo=developServerRepo(body.repo,env);
    result=await request("/v1/develop/"+operation,{method:"POST",body});
    const unknown=operation==="start"?"_OUTCOME_UNKNOWN":"";
    if(typeof body.request_id!=="string"||result?.request_id!==body.request_id)throw Error("DEVELOP_REQUEST_RECEIPT_MISMATCH"+unknown);
    if(result.run_status!=null&&(typeof result.run_id!=="string"||result.run_status?.run_id!==result.run_id))throw Error("DEVELOP_RUN_RECEIPT_MISMATCH"+unknown);
  }else if(command==="server-command"||command==="gitops"){
    const operation=parsed.positional[0];
    if(!["request","status"].includes(operation))throw new Error("CONTROL_OPERATION_INVALID");
    if(typeof parsed.flags["input-json"]!=="string")throw new Error("CONTROL_INPUT_JSON_REQUIRED");
    const body=JSON.parse(parsed.flags["input-json"]);
    result=await request(`/v1/${command}/${operation}`,{method:"POST",body});
    if(operation==="status")assertControlStatusReceipt(command,body,result);
    else assertControlRequestReceipt(command,body,result);
  }else if(command==="health")result=await request("/health");
  else if(command==="analyze"||command==="start"){
    let instruction,requestedRunId,repo;
    if(Object.hasOwn(parsed.flags,"input-json")){
      if(parsed.positional.length||Object.keys(parsed.flags).some(k=>!["input-json","url","no-summary"].includes(k)))throw Error("ANALYSIS_STRUCTURED_FLAG_CONFLICT");
      ({instruction,requestedRunId,repo}=structuredAnalysisInput(parsed.flags["input-json"],command,env));
    }else{
      instruction=parsed.positional.join(" ").trim();if(!instruction)throw new Error("ANALYZE_REQUEST_REQUIRED");
      requestedRunId=String(parsed.flags["run-id"]||"");
      if(parsed.flags.repo)repo=serverRepo(parsed.flags.repo,env);
      else if(requestedRunId||session?.run_id){
        // The existing authoritative status carries the exact repository.
        // A resumed Run may belong to a different repo than the previous
        // CLI session; an implicit follow-up must not retarget the request.
        const targetRun=requestedRunId||session.run_id;
        const owner=await request(`/v1/status/${encodeURIComponent(targetRun)}`);
        if(owner?.schema!=="debugai.run-status/v1"||owner.run_id!==targetRun||
          typeof owner.project_dir!=="string"||!path.isAbsolute(owner.project_dir)||
          owner.project_dir.includes("\0")||path.resolve(owner.project_dir)!==owner.project_dir||
          serverRepo(owner.project_dir,env)!==owner.project_dir)throw Error("ANALYSIS_TARGET_RUN_STATUS_MISMATCH");
        repo=owner.project_dir;
      }else repo=serverRepo(cwd,env);
    }
    const body={repo,projectId:path.basename(repo),failure:{message:instruction},localEvidence:[]};if(requestedRunId)body.runId=requestedRunId;
    result=await request(command==="start"?"/v1/runs/start":"/v1/analyze",{method:"POST",body});
    // A foreign or missing response may follow a real admission. Preserve
    // the previous local session and report an unknown outcome, never replay.
    if(typeof result?.run_id!=="string"||! /^[A-Za-z0-9_-]{1,200}$/.test(result.run_id)||requestedRunId&&result.run_id!==requestedRunId)throw Error("ANALYSIS_RUN_RECEIPT_MISMATCH_OUTCOME_UNKNOWN");
    saveState(sessionFile,{server:base,run_id:result.run_id,repo,updated_at:new Date().toISOString()});
  }else if(command==="resume"){
    const runId=String(parsed.flags["run-id"]||parsed.positional[0]||session?.run_id||"");if(!runId)throw new Error("RESUME_RUN_ID_REQUIRED");
    const body={runId};
    if(Object.hasOwn(parsed.flags,"recovery-json")){
      // An explicit blocked recovery is bound to the exact run and server
      // generation; do not resolve it through implicit CLI session state.
      if(typeof parsed.flags["run-id"]!=="string"||!parsed.flags["run-id"].trim()||typeof parsed.flags["recovery-json"]!=="string")throw Error("RESUME_RECOVERY_INPUT_INVALID");
      let recovery;try{recovery=JSON.parse(parsed.flags["recovery-json"]);}catch{throw Error("RESUME_RECOVERY_INPUT_INVALID");}
      if(!recovery||typeof recovery!=="object"||Array.isArray(recovery)||Object.keys(recovery).sort().join("|")!=="expected_generation|expected_step|failure_code"||
        !Number.isSafeInteger(recovery.expected_generation)||recovery.expected_generation<0||
        typeof recovery.expected_step!=="string"||!recovery.expected_step.trim()||
        typeof recovery.failure_code!=="string"||!recovery.failure_code.trim())throw Error("RESUME_RECOVERY_INPUT_INVALID");
      body.recovery=recovery;
    }
    if(Object.hasOwn(parsed.flags,"field-directive-json")){
      if(body.recovery||typeof parsed.flags["run-id"]!=="string"||!parsed.flags["run-id"].trim()||typeof parsed.flags["field-directive-json"]!=="string")throw Error("FIELD_DIRECTIVE_INVALID");
      try{body.field_directive=JSON.parse(parsed.flags["field-directive-json"]);}catch{throw Error("FIELD_DIRECTIVE_INVALID");}
    }
    result=await request("/v1/runs/resume",{method:"POST",body});if(result?.run_id!==runId)throw Error("RESUME_RUN_RECEIPT_MISMATCH_OUTCOME_UNKNOWN");const repo=session?.run_id===runId?session.repo||null:null;saveState(sessionFile,{server:base,run_id:runId,repo,updated_at:new Date().toISOString()});
  }else if(command==="patch"){
    let task,runId,selectedPaths;
    if(Object.hasOwn(parsed.flags,"input-json")){
      if(parsed.positional.length||Object.keys(parsed.flags).some(k=>!["input-json","url","no-summary"].includes(k)))throw Error("PATCH_STRUCTURED_FLAG_CONFLICT");
      ({task,runId,selectedPaths}=structuredPatchInput(parsed.flags["input-json"]));
    }else{
      task=parsed.positional.join(" ").trim();if(!task)throw Error("PATCH_PURPOSE_REQUIRED");
      runId=String(parsed.flags["run-id"]||session?.run_id||"");if(!runId)throw Error("PATCH_RUN_ID_REQUIRED");
      selectedPaths=splitList(parsed.flags.paths);
    }
    const [inspection,status]=await Promise.all([request(`/v1/inspect/${encodeURIComponent(runId)}`),request(`/v1/status/${encodeURIComponent(runId)}`)]);if(status?.run_id!==runId)throw Error("PATCH_STATUS_RUN_RECEIPT_MISMATCH");if(inspection?.run?.run_id!==runId)throw Error("PATCH_INSPECT_RUN_RECEIPT_MISMATCH");
    // The current inspect.run is a full authorized status projection. A
    // same-Run response for a different repository cannot supply a patch
    // target. Historical nested receipts without a schema may omit project_dir;
    // the modern full status schema requires it, and any conflicting or
    // malformed explicit value is never silently ignored.
    const patchRepo=status.project_dir;
    if(typeof patchRepo!=="string"||!patchRepo.trim()||patchRepo.includes("\0")||!(path.posix.isAbsolute(patchRepo)||/^[A-Za-z]:[\\/]/.test(patchRepo))||
      (inspection.run.schema==="debugai.run-status/v1"||Object.hasOwn(inspection.run,"project_dir"))&&inspection.run.project_dir!==patchRepo)throw Error("PATCH_REPOSITORY_RECEIPT_MISMATCH");
    const record=inspection?.artifacts?.analysis,analysis=record?.payload;if(!analysis)throw new Error("PATCH_ANALYSIS_ARTIFACT_REQUIRED");if(Object.hasOwn(record,"run_id")&&record.run_id!==runId||Object.hasOwn(analysis,"run_id")&&analysis.run_id!==runId)throw Error("PATCH_ANALYSIS_RUN_RECEIPT_MISMATCH");result=await request("/v1/patch-candidate",{method:"POST",body:{runId,analysis,repo:status.project_dir,selectedPaths,context:task,task}});if(result?.run_id!==runId)throw Error("PATCH_RUN_RECEIPT_MISMATCH_OUTCOME_UNKNOWN");saveState(sessionFile,{server:base,run_id:runId,repo:status.project_dir,updated_at:new Date().toISOString()});
  }else if(command==="verify"){
    if(Object.hasOwn(parsed.flags,"input-json")){
      if(parsed.positional.length||Object.keys(parsed.flags).some(k=>!["input-json","url","no-summary"].includes(k)))throw Error("VERIFY_STRUCTURED_FLAG_CONFLICT");
      const body=structuredVerificationInput(parsed.flags["input-json"],env);
      result=await request("/v1/verify",{method:"POST",body});
      assertStructuredVerificationReceipt(result,body);
    }else{
      const repo=serverRepo(parsed.flags.repo||cwd,env),body={repo,selectedPaths:splitList(parsed.flags.paths),changeScope:splitList(parsed.flags["change-scope"]),task:parsed.positional.join(" ").trim()};result=await request("/v1/verify",{method:"POST",body});
      // The legacy baseline entry must not accept a foreign or candidate
      // PASS receipt either. Keep its legacy path mapping and no apply.
      assertStructuredVerificationReceipt(result,body,"VERIFY_LEGACY_RECEIPT_MISMATCH_OUTCOME_UNKNOWN");
    }
  }else if(command==="status"||command==="inspect"){
    const runId=String(parsed.positional[0]||parsed.flags["run-id"]||session?.run_id||"");if(!runId)throw new Error("RUN_ID_REQUIRED");result=await request(`/v1/${command}/${encodeURIComponent(runId)}`);if(command==="status"&&result?.run_id!==runId)throw Error("STATUS_RUN_RECEIPT_MISMATCH");if(command==="inspect"&&result?.run?.run_id!==runId)throw Error("INSPECT_RUN_RECEIPT_MISMATCH");
  }else if(command==="wait"){
    // The current durable owner supersedes the legacy projection. A saved
    // terminal job can still have in-process continuation/recovery work.
    // Poll only the exact requested Run; no second dispatch or implicit retry.
    const runId=String(parsed.positional[0]||parsed.flags["run-id"]||session?.run_id||"");if(!runId)throw new Error("RUN_ID_REQUIRED");const interval=Number(parsed.flags["interval-ms"]||1000),timeout=Number(parsed.flags["timeout-ms"]||httpTimeoutMs(env));if(!Number.isFinite(interval)||interval<10||interval>60000)throw new Error("WAIT_INTERVAL_INVALID");if(!Number.isFinite(timeout)||timeout<1000||timeout>3600000)throw new Error("WAIT_TIMEOUT_INVALID");const deadline=performance.now()+timeout,terminal=new Set(["DONE","CANCELLED","BLOCKED","FAILED"]);for(;;){if(performance.now()>=deadline)throw Error("WAIT_TIMEOUT");result=await request(`/v1/status/${encodeURIComponent(runId)}`,{deadline});if(performance.now()>=deadline)throw Error("WAIT_TIMEOUT");if(result?.run_id!==runId)throw Error("WAIT_RUN_ID_MISMATCH");if(result.durable!=null){if(typeof result.durable!=="object"||Array.isArray(result.durable)||!["QUEUED","RUNNING","RETRY_WAIT","PAUSED","DONE","CANCELLED","BLOCKED","FAILED"].includes(result.durable.job_status)||Object.hasOwn(result.durable,"active_in_process")&&typeof result.durable.active_in_process!=="boolean")throw Error("WAIT_DURABLE_STATUS_INVALID");if(terminal.has(result.durable.job_status)&&result.durable.active_in_process!==true)break;}else if(["COMPLETE","BLOCKED"].includes(result.state))break;const remaining=deadline-performance.now();if(interval>=remaining){if(remaining>0)await new Promise(resolve=>setTimeout(resolve,Math.ceil(remaining)));throw Error("WAIT_TIMEOUT");}await new Promise(resolve=>setTimeout(resolve,interval));}
  }else throw new Error(`COMMAND_INVALID:${command}`);
  return{command,result,exitCode:command==="verify"&&result.verdict!=="PASS"?2:0};
}

async function main(){
  try{const out=await execute(process.argv.slice(2));if(out.help){process.stdout.write(`${out.help}\n`);process.exitCode=out.exitCode;return;}process.stdout.write(`${JSON.stringify(out.result,null,2)}\n`);if(!process.argv.includes("--no-summary"))process.stderr.write(`${summary(out.command,out.result)}\n`);process.exitCode=out.exitCode;}
  catch(error){process.stdout.write(`${JSON.stringify({schema:"debugai.cli-error/v1",ok:false,error:String(error?.message||error),status:error?.status||null,...(error?.repository_revision_gate?{run_id:error.run_id,repository_revision_gate:error.repository_revision_gate}:{})},null,2)}\n`);process.stderr.write(`DebugAI CLI error: ${String(error?.message||error)}\n`);process.exitCode=1;}
}

if(require.main===module)void main();

module.exports={VERSION,usage,parseArgs,splitList,stateFile,loadState,saveState,serverUrl,serverRepo,developServerRepo,httpTimeoutMs,requestJson,summary,execute};
