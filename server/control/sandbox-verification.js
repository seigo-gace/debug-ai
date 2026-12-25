"use strict";
const fs=require("node:fs");
const path=require("node:path");
const {prepareSandboxJob,waitSandboxResult,snapshotInventory,assertSnapshotManifest}=require("./sandbox-runtime.js");

const {isolatedOperations,preparePatchCandidateSandboxJob}=require("./sandbox-patch-candidate.js");
const {discoverPythonChecks,isPythonOraclePath,pythonTestReceipt}=require("../../orchestrator/python-verification.js");
const {discoverNodeDomainChecks,specFor,domainTestReceipt}=require("../../orchestrator/node-domain-verification.js");

const {ACTION:TS_ACTION,discoverTypeScriptCheck,validateCompilerReceipt}=require("../../orchestrator/typescript-native-verification.js");
const {ACTION:SHELL_BATS_ACTION,discoverShellBatsChecks,shellBatsReceipt,SYNTAX_ACTION:SHELL_SYNTAX_ACTION,shellSyntaxLabel,shellSyntaxReceipt}=require("../../orchestrator/shell-bats-verification.js");
const CHECKS=Object.freeze([
  Object.freeze({action:"package.lint",script:"lint",check_type:"LINT",timeout_ms:120000}),
  Object.freeze({action:"package.typecheck",script:"typecheck",check_type:"TYPECHECK",timeout_ms:180000}),
  Object.freeze({action:"package.test",script:"test",check_type:"UNIT",timeout_ms:240000}),
  Object.freeze({action:"package.build",script:"build",check_type:"BUILD",timeout_ms:300000}),
]);

function readPackage(repo){
  const file=path.join(repo,"package.json");
  if(!fs.existsSync(file))return null;
  return JSON.parse(fs.readFileSync(file,"utf8").replace(/^\uFEFF/,""));
}
function configuredChecks(repo){
  const pkg=readPackage(repo),python=discoverPythonChecks(repo);
  const scripts=pkg?.scripts||{},ts=discoverTypeScriptCheck(repo,pkg);
  const nodeChecks=pkg?[...CHECKS.filter(c=>typeof scripts[c.script]==="string"&&scripts[c.script].trim()&&!(c.script==="typecheck"&&ts)),...(ts?.configured?[ts]:[]),...discoverNodeDomainChecks(repo,pkg).filter(c=>c.configured)]:[];
  return [...nodeChecks,...discoverShellBatsChecks(repo).checks,...(python.check?[{action:"python.unittest",script:pkg?"python:test":"test",check_type:"UNIT",timeout_ms:240000,required_paths:python.required_paths,command:python.check.command,...(python.configuration?{python_configuration:python.configuration}:{}),...(python.snapshot_required_paths?{snapshot_required_paths:python.snapshot_required_paths}:{}),...(python.package_scope?{python_package_scope:python.package_scope}:{})}]:[])];
}
function pendingTypeScript(repo,pkg){const c=discoverTypeScriptCheck(repo,pkg);return c&&!c.configured?[{name:"sandbox:typecheck",check_type:"TYPECHECK",status:"NOT_RUN",reason:c.reason}]:[];}
function pendingPython(python,pkg,pythonChanged=false){
  if(python.check||(!python.detected&&!pythonChanged))return [];
  return [{name:pkg?"sandbox:python:test":"sandbox:test",check_type:"UNIT",status:"NOT_RUN",reason:python.status}];
}
function changesVerificationOracle(relative){
  if(/\.bats$/i.test(relative)||isPythonOraclePath(relative))return true;
  if(/(^|\/)(?:package(?:-lock)?\.json|npm-shrinkwrap\.json|[^/]*\.(?:test|spec)\.[^/]+)$|(^|\/)(?:tests?|__tests__)(\/|$)/i.test(relative))return true;
  // Config edits can disable otherwise unchanged checks. Qualification is held,
  // rather than treating a successful weakened command as candidate evidence.
  const parts=relative.toLowerCase().split("/");
  // Package manager locks, plugin paths and execution configuration determine
  // which code/checks run; no candidate may rewrite this oracle without
  // independently qualified artifact and test-strength admission.
  if(parts.includes(".yarn"))return true;
  const name=path.posix.basename(relative).toLowerCase();
  if(/^(?:pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|\.npmrc|\.yarnrc(?:\.yml)?|\.pnp(?:\.loader)?\.[cm]?js|\.pnpmfile\.[cm]?js|pnpm-workspace\.yaml|bunfig\.toml)$/.test(name))return true;
  return /^tsconfig(?:\.[^/]+)?\.json$/.test(name)||
    /^(?:eslint|jest|vitest)\.config\.(?:[cm]?[jt]s|json)$/.test(name)||
    /^\.eslintrc(?:\.(?:[cm]?js|json|ya?ml))?$/.test(name);
}
function toEvidence(result,check){
  const pythonReceipt=check.action==="python.unittest"?pythonTestReceipt(result.stdout,check.required_paths,check.python_configuration??null):null;
  const pythonPending=pythonReceipt?.status==="NOT_CONFIGURED"&&result.code===78&&!result.timed_out&&result.python_oracle_postflight==="MATCH"&&result.python_original_oracle_integrity==="MATCH";
  const tsReceipt=check.action===TS_ACTION?result.typescript_typecheck_receipt:null;
  const tsBound=validateCompilerReceipt(tsReceipt,check.scope,result.code,result.timed_out)&&result.typescript_oracle_postflight==="MATCH"&&result.typescript_original_oracle_integrity==="MATCH";
  const tsPending=tsBound&&tsReceipt.status==="NOT_CONFIGURED";
  const domainReceipt=specFor(check.action)?domainTestReceipt(result.stdout,check.required_paths):null;
  const domainPending=check.native_typescript_runtime==="NODE24_STRIP_ONLY"&&domainReceipt?.status==="NOT_CONFIGURED"&&result.code===1&&!result.timed_out&&result.domain_oracle_postflight==="MATCH"&&result.domain_original_oracle_integrity==="MATCH";
  const shellSyntax=check.action===SHELL_SYNTAX_ACTION?shellSyntaxReceipt(check.args.path,result):null;
  const shellSyntaxPending=shellSyntax?.status==="NOT_CONFIGURED";
  const shellReceipt=check.action===SHELL_BATS_ACTION?shellBatsReceipt(result.stdout):null;
  return {
    kind:"deterministic_sandbox_check",
    name:`sandbox:${check.script}`,
    check_type:check.check_type,
    status:pythonPending||tsPending||shellSyntaxPending||domainPending?"NOT_RUN":result.pass===true&&result.code===0&&!result.timed_out&&(!pythonReceipt||(pythonReceipt.status==="COMPLETED"&&result.python_oracle_postflight==="MATCH"&&result.python_original_oracle_integrity==="MATCH"))&&(!domainReceipt||(domainReceipt.status==="COMPLETED"&&result.domain_oracle_postflight==="MATCH"&&result.domain_original_oracle_integrity==="MATCH"))&&(!shellReceipt||(shellReceipt.status==="COMPLETED"&&result.shell_oracle_postflight==="MATCH"&&result.shell_original_oracle_integrity==="MATCH"))&&(check.action!==TS_ACTION||tsBound&&tsReceipt.status==="COMPLETED")&&(!shellSyntax||shellSyntax.status==="COMPLETED")?"PASS":"FAIL",
    ...(pythonReceipt?{python_test_receipt:pythonReceipt,process_exit_code:result.code,required_paths:check.required_paths,...(check.python_package_scope?{python_package_scope:check.python_package_scope}:{}),...(check.python_configuration?{python_configuration:check.python_configuration}:{}),...(pythonReceipt.configuration?{configuration_preflight_executed:true}:{}),...(pythonPending?{reason:pythonReceipt.reason}:{}),python_oracle_postflight:["MATCH","MISMATCH"].includes(result.python_oracle_postflight)?result.python_oracle_postflight:"UNKNOWN",python_original_oracle_integrity:["MATCH","MISMATCH"].includes(result.python_original_oracle_integrity)?result.python_original_oracle_integrity:"UNKNOWN",semantic_verification:"UNKNOWN"}:{}),
    ...(shellReceipt?{shell_bats_receipt:shellReceipt,process_exit_code:result.code,required_paths:check.required_paths,shell_oracle_postflight:["MATCH","MISMATCH"].includes(result.shell_oracle_postflight)?result.shell_oracle_postflight:"UNKNOWN",shell_original_oracle_integrity:["MATCH","MISMATCH"].includes(result.shell_original_oracle_integrity)?result.shell_original_oracle_integrity:"UNKNOWN",semantic_verification:"UNKNOWN"}:{}),
    ...(domainReceipt?{node_domain_test_receipt:domainReceipt,process_exit_code:result.code,...(check.native_typescript_runtime?{native_typescript_runtime:check.native_typescript_runtime,native_typescript_typechecking:"NOT_PERFORMED",native_typescript_runtime_attempted:true}:{}),...(domainPending?{reason:domainReceipt.reason}:{}),domain:check.domain,required_paths:check.required_paths,domain_oracle_postflight:["MATCH","MISMATCH"].includes(result.domain_oracle_postflight)?result.domain_oracle_postflight:"UNKNOWN",domain_original_oracle_integrity:["MATCH","MISMATCH"].includes(result.domain_original_oracle_integrity)?result.domain_original_oracle_integrity:"UNKNOWN",semantic_verification:"UNKNOWN"}:{}),
    ...(check.action===TS_ACTION?{typescript_typecheck_receipt:tsReceipt??{status:"NOT_VERIFIED"},typescript_scope:check.scope,typescript_oracle_postflight:result.typescript_oracle_postflight??"UNKNOWN",typescript_original_oracle_integrity:result.typescript_original_oracle_integrity??"UNKNOWN",...(tsPending?{reason:tsReceipt.reason}:{}),semantic_verification:"UNKNOWN"}:{}),
    ...(shellSyntax?{shell_syntax_receipt:shellSyntax,process_exit_code:result.code,required_paths:[check.args.path],...(shellSyntaxPending?{reason:shellSyntax.reason}:{}),semantic_verification:"UNKNOWN"}:{}),
    configured:!pythonPending&&!tsPending&&!shellSyntaxPending&&!domainPending,
    executed:!pythonPending&&!tsPending&&!shellSyntaxPending&&!domainPending,
    code:result.code,
    exit_code:result.code,
    timed_out:Boolean(result.timed_out),
    duration_ms:Number(result.duration_ms||0),
    command:String(result.command||""),
    stdout:String(result.stdout||""),
    stderr:String(result.stderr||""),
    // PASS above is the command outcome, never full-tree/candidate qualification.
    snapshot_qualification:result.snapshot_qualification||"NOT_VERIFIED",
    snapshot_manifest_digest:result.snapshot?.manifest?.digest||null,
    snapshot_completeness:"NOT_VERIFIED",
    candidate_construction:result.candidate_construction==="MATERIALIZED_VERIFIED"?"MATERIALIZED_VERIFIED":"NOT_CONFIGURED",
    candidate_manifest_digest:result.candidate_snapshot?.manifest?.digest||null,
    patch_candidate_id:result.candidate_snapshot?.patch_candidate_ref?.id||null,
    patch_candidate_hash:result.candidate_snapshot?.patch_candidate_ref?.candidate_hash||null,
    candidate_changed_paths:Array.isArray(result.candidate_snapshot?.changed_paths)?result.candidate_snapshot.changed_paths.map(x=>x.path):[],
    sandbox:{backend:result?.isolation?.backend||null,job_id:result.job_id,network:result?.isolation?.network||null,workspace_mount:result?.isolation?.workspace_mount||null,secret_mounts:result?.isolation?.secret_mounts||null,docker_socket:result?.isolation?.docker_socket||null},
  };
}
function candidateSyntaxChecks(operations){
  const paths=[...new Set(operations.filter(op=>op.type!=="delete"&&/\.[cm]?js$/i.test(op.path)).map(op=>op.path))];
  return [...paths.map(rel=>({action:"node.check",script:`node --check ${rel}`,check_type:"SYNTAX",timeout_ms:120000,args:{path:rel}})),...[...new Set(operations.filter(op=>op.type!=="delete"&&/\.py$/i.test(op.path)).map(op=>op.path))].map(rel=>({action:"python.check",script:`python compile ${rel}`,check_type:"SYNTAX",timeout_ms:120000,args:{path:rel}})),...[...new Set(operations.filter(op=>op.type!=="delete"&&/\.(?:sh|bash)$/i.test(op.path)).map(op=>op.path))].map(rel=>({action:SHELL_SYNTAX_ACTION,script:`bash -n ${rel}`,check_type:"SYNTAX",timeout_ms:120000,args:{path:rel},command:shellSyntaxLabel(rel)}))];
}
function pendingShell(shell){return shell.detected&&!shell.checks.length?[{name:"sandbox:shell:test",check_type:"UNIT",status:"NOT_RUN",reason:shell.reason}]:[];}
function createSandboxVerificationLane({jobRoot=process.env.DEBUG_AI_SANDBOX_JOB_ROOT||"/sandbox-jobs",prepare=prepareSandboxJob,wait=waitSandboxResult}={}){
  async function collect(repo){
    if(!repo)return {status:"NOT_CONFIGURED",checks:[]};
    const checks=configuredChecks(repo),pkg=readPackage(repo),python=discoverPythonChecks(repo),pending=[...discoverNodeDomainChecks(repo,pkg).filter(c=>!c.configured).map(c=>({name:`sandbox:${c.script}`,check_type:c.check_type,status:"NOT_RUN",reason:c.reason})),...pendingPython(python,pkg),...pendingTypeScript(repo,pkg),...pendingShell(discoverShellBatsChecks(repo))];
    if(pkg&&python.detected&&!checks.some(c=>c.action.startsWith("package.")||c.action===TS_ACTION)&&!pending.some(c=>c.name.startsWith("sandbox:test:")))pending.push({name:"sandbox:node",check_type:"UNIT",status:"NOT_RUN",reason:"NODE_CHECKS_NOT_CONFIGURED"});
    if(!checks.length)return {status:"NOT_CONFIGURED",checks:[],...(pending.length?{pending_checks:pending}:{} )};
    const required=[...new Set([...(pkg?["package.json"]:[]),...checks.flatMap(c=>c.snapshot_required_paths??c.required_paths??["package.json"])])];
    const out=[];let sourceDigest=null;
    for(const check of checks){
      const job=prepare({sourceRepo:repo,jobRoot,action:check.action,args:check.args||{},timeoutMs:check.timeout_ms,requiredPaths:required});
      const expected=assertSnapshotManifest(job.request?.source_snapshot?.manifest);
      // Every receipt must belong to the exact source snapshot and command.
      // A different job's green result is not proof of this repository.
      const result=await wait({jobRoot,jobId:job.job_id,timeoutMs:check.timeout_ms+15000});
      if(result?.schema!=="debugai.sandbox-result/v1"||result.job_id!==job.job_id||result.action!==check.action||
        result.snapshot_qualification!=="MATERIALIZED_ENTRIES_MATCH"||
        result.isolation?.backend!=="sidecar+landlock+seccomp"||result.candidate_snapshot||
        ((specFor(check.action)||check.action===SHELL_BATS_ACTION||check.action==="python.unittest"||check.action===TS_ACTION||check.action===SHELL_SYNTAX_ACTION)&&(result.command!==check.command||result.isolation?.network!=="LANDLOCK_TCP_DENY+SECCOMP_SOCKET_DENY"))||
        !Number.isInteger(result.code)||typeof result.timed_out!=="boolean"||result.pass!==(result.code===0&&!result.timed_out)||
        assertSnapshotManifest(result.snapshot?.manifest).digest!==expected.digest)
        throw new Error("SANDBOX_READ_ONLY_RESULT_BINDING_INVALID");
      if(sourceDigest!==null&&sourceDigest!==expected.digest)
        return {status:"NOT_CONFIGURED",reason:"SANDBOX_READ_ONLY_SOURCE_CHANGED_BETWEEN_CHECKS",checks:out};
      sourceDigest=expected.digest;
      const evidence=toEvidence(result,check);out.push(evidence);if(evidence.status==="NOT_RUN")pending.push({name:evidence.name,check_type:evidence.check_type,status:"NOT_RUN",reason:evidence.reason});
    }
    return {status:out.some(check=>check.status==="FAIL")?"FINAL_INVALID":pending.length?"NOT_CONFIGURED":"FINAL_VALID",checks:out,...(pending.length?{pending_checks:pending}:{})};
  }
  async function collectCandidate(patchCandidate){
    // Validate canonical integrity and current preconditions even if execution is unavailable.
    const operations=isolatedOperations(patchCandidate).operations;
    const unavailable=reason=>({status:"NOT_CONFIGURED",reason,checks:[],patch_candidate_id:patchCandidate.id,patch_candidate_hash:patchCandidate.candidate_hash});
    // This bounded slice preserves the baseline oracle. Changed tests/configuration
    // need a separately qualified test-strength/dependency admission path.
    if(operations.some(x=>changesVerificationOracle(x.path)))return unavailable("CANDIDATE_ORACLE_CHANGE_NOT_QUALIFIED");
    const syntaxChecks=candidateSyntaxChecks(operations),shellSyntaxRequested=syntaxChecks.some(c=>c.action===SHELL_SYNTAX_ACTION);
    const pkg=readPackage(patchCandidate.repo),python=discoverPythonChecks(patchCandidate.repo),shell=discoverShellBatsChecks(patchCandidate.repo),pythonChanged=operations.some(x=>/\.py$/i.test(x.path));
    if(!pkg&&!python.check&&!shell.checks.length&&!shellSyntaxRequested)return unavailable(shell.detected?"CANDIDATE_SHELL_BATS_SCOPE_NOT_QUALIFIED":python.status==="DEPENDENCY_QUALIFICATION_REQUIRED"?"CANDIDATE_DEPENDENCIES_NOT_QUALIFIED":"CANDIDATE_PACKAGE_NOT_CONFIGURED");
    const ts=discoverTypeScriptCheck(patchCandidate.repo,pkg);
    if(ts?.configured&&operations.some(op=>!ts.scope.files.includes(op.path)&&!(python.check&&/\.py$/i.test(op.path))))return unavailable("TYPESCRIPT_CANDIDATE_OUTSIDE_DECLARED_SCOPE");
    const nodeDependencies=!ts?.configured&&pkg&&["dependencies","devDependencies","optionalDependencies","peerDependencies"].some(key=>Object.keys(pkg[key]||{}).length);
    if(nodeDependencies&&!python.check&&!shell.checks.length&&!shellSyntaxRequested)return unavailable("CANDIDATE_DEPENDENCIES_NOT_QUALIFIED");
    const domainPending=discoverNodeDomainChecks(patchCandidate.repo,pkg).filter(c=>!c.configured);
    if(domainPending.length&&!python.check&&!python.detected&&!pythonChanged&&!shell.checks.length)return unavailable("CANDIDATE_DOMAIN_TEST_NOT_QUALIFIED");
    const allChecks=configuredChecks(patchCandidate.repo);
    const packageChecks=nodeDependencies?allChecks.filter(c=>c.action==="python.unittest"||c.action===SHELL_BATS_ACTION):allChecks;
    const pending=[...pendingPython(python,pkg,pythonChanged),...pendingTypeScript(patchCandidate.repo,pkg),...pendingShell(shell),...domainPending.map(c=>({name:`sandbox:${c.script}`,check_type:c.check_type,status:"NOT_RUN",reason:c.reason}))];
    if(nodeDependencies)pending.push({name:"sandbox:node",check_type:"UNIT",status:"NOT_RUN",reason:"CANDIDATE_DEPENDENCIES_NOT_QUALIFIED"});
    else if(pkg&&(python.detected||pythonChanged)&&!allChecks.some(c=>c.action.startsWith("package.")||c.action===TS_ACTION)&&!domainPending.length)pending.push({name:"sandbox:node",check_type:"UNIT",status:"NOT_RUN",reason:"NODE_CHECKS_NOT_CONFIGURED"});
    if(!packageChecks.length&&!shellSyntaxRequested)return {...unavailable("CANDIDATE_CHECKS_NOT_CONFIGURED"),...(pending.length?{pending_checks:pending}:{})};
    if(shellSyntaxRequested&&!packageChecks.length)pending.push({name:"sandbox:shell:test",check_type:"UNIT",status:"NOT_RUN",reason:"SHELL_BEHAVIORAL_ORACLE_NOT_CONFIGURED"});
    const checks=[...syntaxChecks,...packageChecks];
    const requiredPaths=[...new Set([...(pkg?["package.json"]:[]),...packageChecks.flatMap(c=>c.snapshot_required_paths??c.required_paths??[])])];
    const out=[];let baselineDigest=null,candidateDigest=null;
    for(const check of checks){
      const {job}=preparePatchCandidateSandboxJob({patchCandidate,jobRoot,action:check.action,args:check.args||{},timeoutMs:check.timeout_ms,requiredPaths});
      const expected=job.request;
      if(baselineDigest&& (baselineDigest!==expected.source_snapshot.manifest.digest||candidateDigest!==expected.candidate_snapshot.manifest.digest))throw new Error("SANDBOX_CANDIDATE_SOURCE_CHANGED_BETWEEN_CHECKS");
      baselineDigest=expected.source_snapshot.manifest.digest;candidateDigest=expected.candidate_snapshot.manifest.digest;
      const result=await wait({jobRoot,jobId:job.job_id,timeoutMs:check.timeout_ms+15000});
      if(result?.schema!=="debugai.sandbox-result/v1"||result.job_id!==job.job_id||result.action!==check.action||result.candidate_construction!=="MATERIALIZED_VERIFIED"||result.snapshot_qualification!=="MATERIALIZED_ENTRIES_MATCH"||result.isolation?.backend!=="sidecar+landlock+seccomp"||((specFor(check.action)||check.action===SHELL_BATS_ACTION||check.action==="python.unittest"||check.action===TS_ACTION||check.action===SHELL_SYNTAX_ACTION)&&(result.command!==check.command||result.isolation?.network!=="LANDLOCK_TCP_DENY+SECCOMP_SOCKET_DENY"))||!Number.isInteger(result.code)||typeof result.timed_out!=="boolean"||result.pass!==(result.code===0&&!result.timed_out)||assertSnapshotManifest(result.snapshot?.manifest).digest!==baselineDigest||assertSnapshotManifest(result.candidate_snapshot?.manifest).digest!==candidateDigest||result.candidate_snapshot?.digest!==expected.candidate_snapshot.digest||JSON.stringify(result.candidate_snapshot?.changed_paths)!==JSON.stringify(expected.candidate_snapshot.changed_paths)||result.candidate_snapshot?.patch_candidate_ref?.id!==patchCandidate.id||result.candidate_snapshot?.patch_candidate_ref?.candidate_hash!==patchCandidate.candidate_hash)throw new Error("SANDBOX_CANDIDATE_RESULT_BINDING_INVALID");
      // Revalidate the owning source after the check; a stale result cannot qualify it.
      isolatedOperations(patchCandidate);
      if(snapshotInventory(patchCandidate.repo,{requiredPaths}).digest!==baselineDigest)throw new Error("SANDBOX_CANDIDATE_SOURCE_CHANGED_DURING_CHECK");
      const evidence=toEvidence(result,check);out.push(evidence);if(evidence.status==="NOT_RUN")pending.push({name:evidence.name,check_type:evidence.check_type,status:"NOT_RUN",reason:evidence.reason});
      if(check.check_type==="SYNTAX"&&evidence.status==="FAIL"){
        // A failed syntax prerequisite cannot produce a qualified candidate.
        // Save the remaining inventory as NOT_RUN rather than claiming success.
        return {status:"FINAL_INVALID",checks:out,pending_checks:[...checks.slice(out.length).map(c=>({name:"sandbox:"+c.script,check_type:c.check_type,status:"NOT_RUN",reason:"SYNTAX_PREREQUISITE_FAILED"})),...pending],patch_candidate_id:patchCandidate.id,patch_candidate_hash:patchCandidate.candidate_hash,semantic_verification:"UNKNOWN"};
      }
    }
    return {status:out.some(x=>x.status==="FAIL")?"FINAL_INVALID":pending.length?"NOT_CONFIGURED":"FINAL_VALID",checks:out,...(pending.length?{pending_checks:pending}:{}),patch_candidate_id:patchCandidate.id,patch_candidate_hash:patchCandidate.candidate_hash,semantic_verification:"UNKNOWN"};
  }
  return {collect,collectCandidate};
}
module.exports={CHECKS,configuredChecks,candidateSyntaxChecks,toEvidence,createSandboxVerificationLane};
