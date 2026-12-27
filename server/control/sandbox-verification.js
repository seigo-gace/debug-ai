"use strict";
const fs=require("node:fs");
const path=require("node:path");
const {prepareSandboxJob,waitSandboxResult,readSandboxRequest,readSandboxResult,normalizeJobRoot,snapshotInventory,assertSnapshotManifest}=require("./sandbox-runtime.js");
const {contentHash}=require("../../orchestrator/durable-contracts.js");

const {isolatedOperations,preparePatchCandidateSandboxJob}=require("./sandbox-patch-candidate.js");
const {discoverPythonChecks,isPythonOraclePath,pythonTestReceipt,discoverLegacyPythonUnittestCheck,legacyPythonUnittestNegative}=require("../../orchestrator/python-verification.js");
const {discoverLegacyNodeTapCheck,legacyNodeTapNegative,discoverFixedGenericNodeTest,fixedGenericNodeScope,GENERATED_NODE_TEST_ACTION,GENERATED_NODE_TEST_MAX_FILES,generatedNodeTestCheck,discoverNodeDomainChecks,specFor,domainTestReceipt}=require("../../orchestrator/node-domain-verification.js");

const {ACTION:TS_ACTION,discoverTypeScriptCheck,validateCompilerReceipt}=require("../../orchestrator/typescript-native-verification.js");
const {ACTION:SHELL_BATS_ACTION,discoverShellBatsChecks,shellBatsReceipt,SYNTAX_ACTION:SHELL_SYNTAX_ACTION,shellSyntaxLabel,shellSyntaxReceipt}=require("../../orchestrator/shell-bats-verification.js");
const {ACTION:JSON_SYNTAX_ACTION,strictJsonPath,jsonSyntaxLabel,jsonSyntaxReceipt}=require("../../orchestrator/json-syntax-verification.js");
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
  const nodeChecks=pkg?[...CHECKS.filter(c=>typeof scripts[c.script]==="string"&&scripts[c.script].trim()&&!(c.script==="typecheck"&&ts)).map(c=>c.action==="package.test"?(discoverFixedGenericNodeTest(repo,pkg)||(()=>{const scope=discoverLegacyNodeTapCheck(repo,pkg);if(scope)return {...c,legacy_node_tap_scope:scope};const pythonScope=discoverLegacyPythonUnittestCheck(repo,pkg);return pythonScope?{...c,legacy_python_unittest_scope:pythonScope}:c;})()):c),...(ts?.configured?[ts]:[]),...discoverNodeDomainChecks(repo,pkg).filter(c=>c.configured)]:[];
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
// Even the legacy process-only package.test route can have an exact
// original direct Node oracle whose filename is not a conventional test.
// Recognize only an unambiguous literal repository-relative script, with
// optional simple literal arguments after that script. This identifies the
// existing oracle for protection only; no shell parsing, loader/Node option
// interpretation, or new executable/argv authority.
function originalDirectNodeOraclePath(pkg){
  const declared=pkg?.scripts?.test;
  if(typeof declared!=="string"||declared.length>2048)return null;
  const match=/^node[ \t]+(?:\.\/)?((?:[A-Za-z0-9_][A-Za-z0-9_.-]*\/)*[A-Za-z0-9_][A-Za-z0-9_.-]*\.[cm]?js)(?:[ \t]+[A-Za-z0-9_./:@=+,-]+)*$/.exec(declared);
  return match?match[1]:null;
}
// Existing immutable caller-selected patch packet is the authority. Model
// selected paths or an arbitrary unbound PatchCandidate do not admit tests.
function admittedGeneratedTests(candidate,operations){
  const changes=operations.filter(op=>changesVerificationOracle(op.path));
  if(!changes.length||changes.length>GENERATED_NODE_TEST_MAX_FILES||changes.some(op=>op.type!=="create")||new Set(changes.map(op=>op.path)).size!==changes.length)return null;
  const packet=candidate.requirement_binding;
  try{
    if(packet?.schema!=="debugai.patch-packet/v2"||changes.some(({path:rel})=>Object.hasOwn(packet.payload?.precondition_hashes||{},rel)||!candidate.preconditions.some(p=>p.path===rel&&p.exists===false)||candidate.operations.filter(op=>op.path===rel).length!==1||candidate.operations.find(op=>op.path===rel)?.type!=="create"))return null;
    const {assertPatchRequirements}=require("./runtime-packets.js"),{repositorySnapshotId}=require("./repository-snapshot.js");
    assertPatchRequirements(packet,{operations:candidate.operations,repositoryRevision:repositorySnapshotId(candidate.repo,{allowMissingGitMarker:true})});
    const caller=JSON.parse(packet.payload.requirement_contract.input.verbatim_request);
    if(!caller||!["paths|task","acceptance_catalog|paths|task"].includes(Object.keys(caller).sort().join("|"))||typeof caller.task!=="string"||!caller.task.trim()||!Array.isArray(caller.paths)||caller.paths.some(p=>typeof p!=="string")||operations.some(op=>!caller.paths.includes(op.path)||!packet.payload.paths.includes(op.path)))return null;
    // Bounded direct Node JS domain lane and an already qualified original
    // stdlib Python suite, each with its own fixed action. No generic/hook
    // lifecycle, unsupported tooling/dependencies or existing oracle edits.
    const pkg=readPackage(candidate.repo);
    if(!pkg){
      const python=discoverPythonChecks(candidate.repo),scope=require("../../orchestrator/python-verification.js").pythonGeneratedScope(python,operations);
      if(!scope||configuredChecks(candidate.repo).some(c=>c.action!=="python.unittest"))return null;
      return scope.generated.map(rel=>({action:"python.unittest",script:"generated-test:"+rel,check_type:"UNIT",timeout_ms:240000,required_paths:[rel],command:python.check.command,python_selection:{generated_paths:scope.generated,path:rel},test_origin:"GENERATED_CANDIDATE_TEST",...(python.configuration?{python_configuration:python.configuration}:{}),...(python.package_scope?{python_package_scope:python.package_scope}:{})}));
    }
    const checks=changes.map(({path:rel})=>generatedNodeTestCheck(candidate.repo,pkg,rel));
    if(checks.some(c=>!c)||configuredChecks(candidate.repo).some(c=>!specFor(c.action)&&c.action!=="python.unittest"))return null;
    return checks;
  }catch{return null;}
}
function pendingSQLite(repo,checks){const sqlite=require("../../orchestrator/sqlite-migration-smoke.js").discoverSQLiteMigrations(repo);return sqlite.detected&&!checks.some(c=>c.action==="package.test.db")?[{name:"sandbox:sqlite:migrations",check_type:"INTEGRATION",status:"NOT_RUN",reason:"SQLITE_ORIGINAL_DB_ORACLE_NOT_CONFIGURED"}]:[];}
function sqliteEvidence(result,check){
 const expected=check.sqlite_migration_scope;if(!expected)return null;
 const receipt=result.sqlite_migration_receipt,scope=result.sqlite_migration_scope,manifest=(result.candidate_snapshot||result.snapshot)?.manifest;
 // Source discovery may identify a rejected symlink that the existing
 // snapshot policy intentionally omits. This is precheck pending, not a
 // successful or actually executed migration proof.
 if(!expected.configured&&!receipt&&!scope)return {status:"NOT_CONFIGURED",reason:expected.reason,process_exit_code:null,command:null,script_sha256:null,files:[],executed_paths:0,authority:"IN_MEMORY_MIGRATION_SMOKE_ONLY",observation:"SOURCE_SCOPE_PRECHECK_NOT_EXECUTED"};
 const files=expected.paths.map(p=>{const e=manifest?.entries?.find(e=>e.path===p&&e.type==="file");return e?{path:p,bytes:e.bytes,sha256:e.sha256,executable_mode:e.executable_mode}:null;});
 if(!receipt||JSON.stringify(scope)!==JSON.stringify(expected)||JSON.stringify(receipt.files)!==JSON.stringify(files)||receipt.authority!=="IN_MEMORY_MIGRATION_SMOKE_ONLY")return {status:"NOT_VERIFIED",reason:"SQLITE_MIGRATION_RECEIPT_BINDING_INVALID"};
 if(!expected.configured)return receipt.status==="NOT_CONFIGURED"&&receipt.process_exit_code===null&&receipt.command===null&&receipt.script_sha256===null?receipt:{status:"NOT_VERIFIED",reason:"SQLITE_MIGRATION_RECEIPT_BINDING_INVALID"};
 const sqlite=require("../../orchestrator/sqlite-migration-smoke.js");
 if(receipt.command!==sqlite.SMOKE_COMMAND||receipt.script_sha256!==sqlite.SMOKE_SCRIPT_SHA256||!sqlite.validSQLiteSchemaObservation(receipt)||files.some(f=>!f))return {status:"NOT_VERIFIED",reason:"SQLITE_MIGRATION_RECEIPT_BINDING_INVALID"};
 if(receipt.failure&&!sqlite.validateSQLiteFailure(receipt))return {status:"NOT_VERIFIED",reason:"SQLITE_MIGRATION_RECEIPT_BINDING_INVALID"};
 if(result.sqlite_migration_postflight!=="MATCH"){const {schema_observation,schema_observation_sha256,...remaining}=receipt;return {...remaining,status:"NOT_VERIFIED",reason:"SQLITE_MIGRATION_POSTFLIGHT_MISMATCH"};}
 if(receipt.status==="COMPLETED"&&(receipt.process_exit_code!==0||receipt.executed_paths!==files.length||receipt.integrity_check!=="OK"||receipt.foreign_key_violations!==0||receipt.reason!==null||typeof receipt.engine!=="string"||!/^\d+\.\d+\.\d+$/.test(receipt.engine)))return {status:"NOT_VERIFIED",reason:"SQLITE_MIGRATION_RECEIPT_BINDING_INVALID"};
 return receipt;
}
function fixedGenericNodeEvidence(result,check){
  if(!check.generic_node_test)return null;
  const scope=fixedGenericNodeScope(check,result.snapshot?.manifest,(result.candidate_snapshot||result.snapshot)?.manifest);
  if(!scope||JSON.stringify(result.generic_node_test_scope)!==JSON.stringify(scope)||result.command!==check.command||result.isolation?.network!=="CONTAINER_NETWORK_NONE+SANDBOX_LOOPBACK_TCP_PROFILE"||JSON.stringify(scope.original_test_files)!==JSON.stringify(scope.staged_test_files)||JSON.stringify(scope.original_package_file)!==JSON.stringify(scope.staged_package_file))return {status:"NOT_VERIFIED",reason:"GENERIC_NODE_TEST_SCOPE_BINDING_INVALID"};
  return {...domainTestReceipt(result.stdout,check.required_paths),...scope};
}
function toEvidence(result,check){
  const pythonReceipt=check.action==="python.unittest"?pythonTestReceipt(result.stdout,check.required_paths,check.python_configuration??null):null;
  const pythonPending=pythonReceipt?.status==="NOT_CONFIGURED"&&result.code===78&&!result.timed_out&&result.python_oracle_postflight==="MATCH"&&result.python_original_oracle_integrity==="MATCH";
  const tsReceipt=check.action===TS_ACTION?result.typescript_typecheck_receipt:null;
  const tsBound=validateCompilerReceipt(tsReceipt,check.scope,result.code,result.timed_out)&&result.typescript_oracle_postflight==="MATCH"&&result.typescript_original_oracle_integrity==="MATCH";
  const tsPending=tsBound&&tsReceipt.status==="NOT_CONFIGURED";
  const domainReceipt=(specFor(check.action)||check.action===GENERATED_NODE_TEST_ACTION)?domainTestReceipt(result.stdout,check.required_paths):null;
  const genericReceipt=fixedGenericNodeEvidence(result,check),legacyTap=check.generic_node_test?null:legacyNodeTapNegative(result,check.legacy_node_tap_scope),legacyPython=legacyPythonUnittestNegative(result,check.legacy_python_unittest_scope);
  const zodReceipt=check.zod_scope?result.zod_owner_import_receipt:null,zodValid=check.zod_scope&&require("../../orchestrator/zod-api-verification.js").validImport(zodReceipt,check.zod_scope)&&result.zod_behavior_test_attempted===true&&result.zod_owner_postflight==="MATCH";
  const zodPending=check.zod_scope&&zodReceipt?.status==="NOT_CONFIGURED"&&require("../../orchestrator/durable-contracts.js").contentHash(zodReceipt.scope)===require("../../orchestrator/durable-contracts.js").contentHash(check.zod_scope)&&result.zod_behavior_test_attempted===false&&result.code===78&&!result.timed_out&&result.domain_oracle_postflight==="MATCH"&&result.domain_original_oracle_integrity==="MATCH";
  const sqliteReceipt=sqliteEvidence(result,check),sqlitePending=sqliteReceipt?.status==="NOT_CONFIGURED"&&domainReceipt?.status==="COMPLETED"&&result.pass===true&&result.domain_oracle_postflight==="MATCH"&&result.domain_original_oracle_integrity==="MATCH";
  const zodPathPending=zodValid&&result.code===1&&!result.timed_out&&result.domain_oracle_postflight==="MATCH"&&result.domain_original_oracle_integrity==="MATCH"&&require("../../orchestrator/zod-api-verification.js").unsupportedImportReport(result.stdout,check.required_paths,domainReceipt);
  const domainPending=check.native_typescript_runtime==="NODE24_STRIP_ONLY"&&domainReceipt?.status==="NOT_CONFIGURED"&&result.code===1&&!result.timed_out&&result.domain_oracle_postflight==="MATCH"&&result.domain_original_oracle_integrity==="MATCH";
  const shellSyntax=check.action===SHELL_SYNTAX_ACTION?shellSyntaxReceipt(check.args.path,result):null;
  const shellSyntaxPending=shellSyntax?.status==="NOT_CONFIGURED";
  const jsonSyntax=check.action===JSON_SYNTAX_ACTION?jsonSyntaxReceipt(check.args.path,result,(result.candidate_snapshot||result.snapshot)?.manifest?.entries?.find(e=>e.type==="file"&&e.path===check.args.path)):null;
  const jsonSyntaxPending=jsonSyntax?.status==="NOT_CONFIGURED";
  const shellReceipt=check.action===SHELL_BATS_ACTION?shellBatsReceipt(result.stdout):null;
  return {
    kind:"deterministic_sandbox_check",
    name:`sandbox:${check.script}`,
    check_type:check.check_type,
    status:pythonPending||tsPending||shellSyntaxPending||jsonSyntaxPending||domainPending||sqlitePending||zodPending||zodPathPending?"NOT_RUN":result.pass===true&&result.code===0&&!result.timed_out&&(!pythonReceipt||(pythonReceipt.status==="COMPLETED"&&result.python_oracle_postflight==="MATCH"&&result.python_original_oracle_integrity==="MATCH"))&&(!domainReceipt||(domainReceipt.status==="COMPLETED"&&result.domain_oracle_postflight==="MATCH"&&result.domain_original_oracle_integrity==="MATCH"))&&!legacyTap&&!legacyPython&&(!genericReceipt||(genericReceipt.status==="COMPLETED"&&result.generic_node_oracle_postflight==="MATCH"&&result.generic_node_original_oracle_integrity==="MATCH"&&result.generic_node_snapshot_postflight==="MATCH"))&&(!check.zod_scope||zodValid)&&(!sqliteReceipt||sqliteReceipt.status==="COMPLETED")&&(!shellReceipt||(shellReceipt.status==="COMPLETED"&&result.shell_oracle_postflight==="MATCH"&&result.shell_original_oracle_integrity==="MATCH"))&&(check.action!==TS_ACTION||tsBound&&tsReceipt.status==="COMPLETED")&&(!shellSyntax||shellSyntax.status==="COMPLETED")&&(!jsonSyntax||jsonSyntax.status==="COMPLETED")?"PASS":"FAIL",
    ...(check.generated_syntax?{generated_syntax:true,test_origin:check.test_origin,independent_original_oracle:false}:{}),
    ...(pythonReceipt?{...(check.test_origin?{test_origin:check.test_origin,independent_original_oracle:false}:{}),python_test_receipt:pythonReceipt,process_exit_code:result.code,required_paths:check.required_paths,...(check.python_package_scope?{python_package_scope:check.python_package_scope}:{}),...(check.python_configuration?{python_configuration:check.python_configuration}:{}),...(pythonReceipt.configuration?{configuration_preflight_executed:true}:{}),...(pythonPending?{reason:pythonReceipt.reason}:{}),python_oracle_postflight:["MATCH","MISMATCH"].includes(result.python_oracle_postflight)?result.python_oracle_postflight:"UNKNOWN",python_original_oracle_integrity:["MATCH","MISMATCH"].includes(result.python_original_oracle_integrity)?result.python_original_oracle_integrity:"UNKNOWN",semantic_verification:"UNKNOWN"}:{}),
    ...(shellReceipt?{shell_bats_receipt:shellReceipt,process_exit_code:result.code,required_paths:check.required_paths,shell_oracle_postflight:["MATCH","MISMATCH"].includes(result.shell_oracle_postflight)?result.shell_oracle_postflight:"UNKNOWN",shell_original_oracle_integrity:["MATCH","MISMATCH"].includes(result.shell_original_oracle_integrity)?result.shell_original_oracle_integrity:"UNKNOWN",semantic_verification:"UNKNOWN"}:{}),
    ...(domainReceipt?{node_domain_test_receipt:domainReceipt,process_exit_code:result.code,...(check.native_typescript_runtime?{native_typescript_runtime:check.native_typescript_runtime,native_typescript_typechecking:"NOT_PERFORMED",native_typescript_runtime_attempted:true}:{}),...(domainPending?{reason:domainReceipt.reason}:{}),domain:check.domain,required_paths:check.required_paths,...(check.test_origin?{test_origin:check.test_origin,independent_original_oracle:false}:{}),domain_oracle_postflight:["MATCH","MISMATCH"].includes(result.domain_oracle_postflight)?result.domain_oracle_postflight:"UNKNOWN",domain_original_oracle_integrity:["MATCH","MISMATCH"].includes(result.domain_original_oracle_integrity)?result.domain_original_oracle_integrity:"UNKNOWN",semantic_verification:"UNKNOWN"}:{}),
    ...(check.zod_scope?{zod_scope:check.zod_scope,zod_owner_import_receipt:zodReceipt??{status:"NOT_VERIFIED"},zod_behavior_test_attempted:result.zod_behavior_test_attempted===true,zod_owner_postflight:result.zod_owner_postflight??"UNKNOWN",domain_behavior_status:result.zod_behavior_test_attempted!==true?"NOT_RUN":zodPathPending?"NOT_QUALIFIED":result.pass===true&&domainReceipt?.status==="COMPLETED"&&result.domain_oracle_postflight==="MATCH"&&result.domain_original_oracle_integrity==="MATCH"?"PASS":"FAIL",...(zodPending?{reason:zodReceipt.reason}:zodPathPending?{reason:"ZOD_IMPORT_PATH_NOT_QUALIFIED"}:{})}:{}),
    ...(legacyTap?{legacy_node_tap_observation:legacyTap,process_exit_code:result.code,semantic_verification:"UNKNOWN"}:{}),
    ...(legacyPython?{legacy_python_unittest_observation:legacyPython,process_exit_code:result.code,semantic_verification:"UNKNOWN"}:{}),
    ...(genericReceipt?{generic_node_test_receipt:genericReceipt,process_exit_code:result.code,required_paths:check.required_paths,generic_node_oracle_postflight:["MATCH","MISMATCH"].includes(result.generic_node_oracle_postflight)?result.generic_node_oracle_postflight:"UNKNOWN",generic_node_original_oracle_integrity:["MATCH","MISMATCH"].includes(result.generic_node_original_oracle_integrity)?result.generic_node_original_oracle_integrity:"UNKNOWN",generic_node_snapshot_postflight:["MATCH","MISMATCH"].includes(result.generic_node_snapshot_postflight)?result.generic_node_snapshot_postflight:"UNKNOWN",semantic_verification:"UNKNOWN"}:{}),
    ...(sqliteReceipt?{sqlite_migration_scope:check.sqlite_migration_scope,sqlite_migration_receipt:sqliteReceipt,...(sqliteReceipt.failure&&result.candidate_snapshot?{sqlite_migration_repair_snapshot_postflight:result.sqlite_migration_repair_snapshot_postflight??"UNKNOWN",sqlite_migration_snapshot_binding:{required_paths:result.snapshot?.manifest?.required_paths,limits:result.snapshot?.manifest?.limits,changed_paths:result.candidate_snapshot.changed_paths,binding_digest:result.candidate_snapshot.digest}}:{}),domain_behavior_status:result.pass===true&&domainReceipt?.status==="COMPLETED"&&result.domain_oracle_postflight==="MATCH"&&result.domain_original_oracle_integrity==="MATCH"?"PASS":"FAIL",sqlite_migration_postflight:result.sqlite_migration_postflight??"UNKNOWN",...(sqlitePending?{reason:sqliteReceipt.reason}:{})}:{}),
    ...(check.action===TS_ACTION?{typescript_typecheck_receipt:tsReceipt??{status:"NOT_VERIFIED"},typescript_scope:check.scope,typescript_oracle_postflight:result.typescript_oracle_postflight??"UNKNOWN",typescript_original_oracle_integrity:result.typescript_original_oracle_integrity??"UNKNOWN",...(tsPending?{reason:tsReceipt.reason}:{}),semantic_verification:"UNKNOWN"}:{}),
    ...(jsonSyntax?{json_syntax_receipt:jsonSyntax,process_exit_code:result.code,required_paths:[check.args.path],...(jsonSyntaxPending?{reason:jsonSyntax.reason}:{}),semantic_verification:"UNKNOWN"}:{}),
    ...(shellSyntax?{shell_syntax_receipt:shellSyntax,process_exit_code:result.code,required_paths:[check.args.path],...(shellSyntaxPending?{reason:shellSyntax.reason}:{}),semantic_verification:"UNKNOWN"}:{}),
    configured:!pythonPending&&!tsPending&&!shellSyntaxPending&&!jsonSyntaxPending&&!domainPending&&!sqlitePending&&!zodPending&&!zodPathPending,
    executed:!pythonPending&&!tsPending&&!shellSyntaxPending&&!jsonSyntaxPending&&!domainPending&&!sqlitePending&&!zodPending&&!zodPathPending&&(!check.zod_scope||result.zod_behavior_test_attempted===true),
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
  const jsonPaths=[...new Set(operations.filter(op=>op.type!=="delete"&&strictJsonPath(op.path)).map(op=>op.path))];
  return [...jsonPaths.map(rel=>({action:JSON_SYNTAX_ACTION,script:jsonSyntaxLabel(rel),check_type:"SYNTAX",timeout_ms:120000,args:{path:rel},command:jsonSyntaxLabel(rel)})),...paths.map(rel=>({action:"node.check",script:`node --check ${rel}`,check_type:"SYNTAX",timeout_ms:120000,args:{path:rel}})),...[...new Set(operations.filter(op=>op.type!=="delete"&&/\.py$/i.test(op.path)).map(op=>op.path))].map(rel=>({action:"python.check",script:`python compile ${rel}`,check_type:"SYNTAX",timeout_ms:120000,args:{path:rel}})),...[...new Set(operations.filter(op=>op.type!=="delete"&&/\.(?:sh|bash)$/i.test(op.path)).map(op=>op.path))].map(rel=>({action:SHELL_SYNTAX_ACTION,script:`bash -n ${rel}`,check_type:"SYNTAX",timeout_ms:120000,args:{path:rel},command:shellSyntaxLabel(rel)}))];
}
function pendingShell(shell){return shell.detected&&!shell.checks.length?[{name:"sandbox:shell:test",check_type:"UNIT",status:"NOT_RUN",reason:shell.reason}]:[];}
function createSandboxVerificationLane({jobRoot=process.env.DEBUG_AI_SANDBOX_JOB_ROOT||"/sandbox-jobs",prepare=prepareSandboxJob,wait=waitSandboxResult}={}){
  async function collect(repo){
    if(!repo)return {status:"NOT_CONFIGURED",checks:[]};
    const checks=configuredChecks(repo),pkg=readPackage(repo),python=discoverPythonChecks(repo),pending=[...discoverNodeDomainChecks(repo,pkg).filter(c=>!c.configured).map(c=>({name:`sandbox:${c.script}`,check_type:c.check_type,status:"NOT_RUN",reason:c.reason})),...pendingPython(python,pkg),...pendingTypeScript(repo,pkg),...pendingShell(discoverShellBatsChecks(repo)),...pendingSQLite(repo,checks)];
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
        ((specFor(check.action)||check.action===GENERATED_NODE_TEST_ACTION||check.action===SHELL_BATS_ACTION||check.action==="python.unittest"||check.action===TS_ACTION||(check.action===SHELL_SYNTAX_ACTION||check.action===JSON_SYNTAX_ACTION))&&(result.command!==check.command||result.isolation?.network!=="LANDLOCK_TCP_DENY+SECCOMP_SOCKET_DENY"))||(check.generic_node_test&&(result.command!==check.command||result.isolation?.network!=="CONTAINER_NETWORK_NONE+SANDBOX_LOOPBACK_TCP_PROFILE"))||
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
  async function collectCandidate(patchCandidate,{jobOwner=null}={}){
    // Validate canonical integrity and current preconditions even if execution is unavailable.
    const operations=isolatedOperations(patchCandidate).operations;
    const unavailable=reason=>({status:"NOT_CONFIGURED",reason,checks:[],patch_candidate_id:patchCandidate.id,patch_candidate_hash:patchCandidate.candidate_hash});
    // This bounded slice preserves the baseline oracle. Changed tests/configuration
    // need a separately qualified test-strength/dependency admission path.
    const generatedTests=operations.some(x=>changesVerificationOracle(x.path))?admittedGeneratedTests(patchCandidate,operations):null;
    if(operations.some(x=>changesVerificationOracle(x.path))&&!generatedTests)return unavailable("CANDIDATE_ORACLE_CHANGE_NOT_QUALIFIED");
    const pkg=readPackage(patchCandidate.repo),originalDirectOracle=originalDirectNodeOraclePath(pkg);
    if(originalDirectOracle&&operations.some(op=>op.path===originalDirectOracle))return unavailable("CANDIDATE_ORACLE_CHANGE_NOT_QUALIFIED");
    const syntaxChecks=candidateSyntaxChecks(operations),shellSyntaxRequested=syntaxChecks.some(c=>c.action===SHELL_SYNTAX_ACTION),jsonSyntaxRequested=syntaxChecks.some(c=>c.action===JSON_SYNTAX_ACTION);
    const python=discoverPythonChecks(patchCandidate.repo),shell=discoverShellBatsChecks(patchCandidate.repo),pythonChanged=operations.some(x=>/\.py$/i.test(x.path));
    if(!pkg&&!python.check&&!shell.checks.length&&!shellSyntaxRequested&&!jsonSyntaxRequested)return unavailable(shell.detected?"CANDIDATE_SHELL_BATS_SCOPE_NOT_QUALIFIED":python.status==="DEPENDENCY_QUALIFICATION_REQUIRED"?"CANDIDATE_DEPENDENCIES_NOT_QUALIFIED":"CANDIDATE_PACKAGE_NOT_CONFIGURED");
    const ts=discoverTypeScriptCheck(patchCandidate.repo,pkg);
    if(ts?.configured&&operations.some(op=>!ts.scope.files.includes(op.path)&&!(python.check&&/\.py$/i.test(op.path))))return unavailable("TYPESCRIPT_CANDIDATE_OUTSIDE_DECLARED_SCOPE");
    const nodeDependencies=!ts?.configured&&pkg&&["dependencies","devDependencies","optionalDependencies","peerDependencies"].some(key=>Object.keys(pkg[key]||{}).length);
    const zodProject=nodeDependencies&&discoverNodeDomainChecks(patchCandidate.repo,pkg).some(c=>c.configured&&c.zod_scope);
    if(nodeDependencies&&!zodProject&&!python.check&&!shell.checks.length&&!shellSyntaxRequested&&!jsonSyntaxRequested)return unavailable("CANDIDATE_DEPENDENCIES_NOT_QUALIFIED");
    const domainPending=discoverNodeDomainChecks(patchCandidate.repo,pkg).filter(c=>!c.configured);
    if(domainPending.length&&!python.check&&!python.detected&&!pythonChanged&&!shell.checks.length&&!jsonSyntaxRequested)return unavailable("CANDIDATE_DOMAIN_TEST_NOT_QUALIFIED");
    const allChecks=configuredChecks(patchCandidate.repo);
    const sqlOps=operations.filter(op=>/\.sql$/i.test(op.path));
    if(sqlOps.length){const db=allChecks.find(c=>c.action==="package.test.db"),scope=db?.sqlite_migration_scope;
      if(!scope?.configured||sqlOps.some(op=>op.type!=="replace"||!scope.paths.includes(op.path)))return unavailable("CANDIDATE_SQLITE_MIGRATION_SCOPE_NOT_QUALIFIED");}
    const packageChecks=nodeDependencies?allChecks.filter(c=>c.action==="python.unittest"||c.action===SHELL_BATS_ACTION||specFor(c.action)&&c.zod_scope):allChecks;
    const pending=[...pendingPython(python,pkg,pythonChanged),...pendingTypeScript(patchCandidate.repo,pkg),...pendingShell(shell),...pendingSQLite(patchCandidate.repo,packageChecks),...domainPending.map(c=>({name:`sandbox:${c.script}`,check_type:c.check_type,status:"NOT_RUN",reason:c.reason}))];
    if(nodeDependencies&&!zodProject)pending.push({name:"sandbox:node",check_type:"UNIT",status:"NOT_RUN",reason:"CANDIDATE_DEPENDENCIES_NOT_QUALIFIED"});
    else if(pkg&&(python.detected||pythonChanged)&&!allChecks.some(c=>c.action.startsWith("package.")||c.action===TS_ACTION)&&!domainPending.length)pending.push({name:"sandbox:node",check_type:"UNIT",status:"NOT_RUN",reason:"NODE_CHECKS_NOT_CONFIGURED"});
    if(!packageChecks.length&&!shellSyntaxRequested&&!jsonSyntaxRequested)return {...unavailable("CANDIDATE_CHECKS_NOT_CONFIGURED"),...(pending.length?{pending_checks:pending}:{})};
    if(jsonSyntaxRequested&&!packageChecks.some(c=>["UNIT","INTEGRATION"].includes(c.check_type)))pending.push({name:"sandbox:json:behavior",check_type:"UNIT",status:"NOT_RUN",reason:"JSON_BEHAVIORAL_ORACLE_NOT_CONFIGURED"});
    if(shellSyntaxRequested&&!packageChecks.length)pending.push({name:"sandbox:shell:test",check_type:"UNIT",status:"NOT_RUN",reason:"SHELL_BEHAVIORAL_ORACLE_NOT_CONFIGURED"});
    const pythonGenerated=generatedTests?.find(c=>c.python_selection);
    const checks=[...syntaxChecks.map(c=>pythonGenerated?.python_selection.generated_paths.includes(c.args?.path)?{...c,test_origin:"GENERATED_CANDIDATE_TEST",generated_syntax:true}:c),...packageChecks.map(c=>pythonGenerated&&c.action==="python.unittest"?{...c,python_selection:{generated_paths:pythonGenerated.python_selection.generated_paths,path:null}}:c),...(generatedTests??[])];
    const requiredPaths=[...new Set([...(pkg?["package.json"]:[]),...packageChecks.flatMap(c=>c.snapshot_required_paths??c.required_paths??[])])];
    const out=[];let baselineDigest=null,candidateDigest=null;
    const inventoryDigest=jobOwner?contentHash({checks,requiredPaths,job_root:normalizeJobRoot(jobRoot),candidate_id:patchCandidate.id,candidate_hash:patchCandidate.candidate_hash}):null;
    for(const [ordinal,check] of checks.entries()){
      const prepareJob=()=>preparePatchCandidateSandboxJob({patchCandidate,jobRoot,action:check.action,args:check.args||{},timeoutMs:check.timeout_ms,requiredPaths,pythonSelection:check.python_selection}).job;
      const reopenJob=jobId=>{
        if(typeof jobId!=="string"||!/^JOB_[a-f0-9]{24}$/.test(jobId))throw Error("SANDBOX_CANDIDATE_JOB_ID_INVALID");
        const jobs=path.join(normalizeJobRoot(jobRoot),"jobs"),dir=path.join(jobs,jobId),requestFile=path.join(dir,"request.json"),resultFile=path.join(dir,"result.json");
        if(!fs.existsSync(dir)||!fs.existsSync(requestFile))throw Object.assign(Error("GRAPH_SANDBOX_JOB_NOT_OBSERVED"),{outcome_unknown:true});
        if(!fs.lstatSync(jobs).isDirectory()||!fs.lstatSync(dir).isDirectory()||!fs.lstatSync(requestFile).isFile()||
          fs.existsSync(resultFile)&&!fs.lstatSync(resultFile).isFile())throw Error("SANDBOX_CANDIDATE_JOB_UNSAFE");
        return {job_id:jobId,request:readSandboxRequest(dir)};
      };
      const descriptor={ordinal,inventory_digest:inventoryDigest,action:check.action,args:check.args||{},timeout_ms:check.timeout_ms,candidate_id:patchCandidate.id,candidate_hash:patchCandidate.candidate_hash};
      const owned=jobOwner?await jobOwner({descriptor,prepareJob,reopenJob}):{job:prepareJob(),recovered:false};
      const job=owned.job,expected=job.request;
      if(jobOwner&&(expected.job_id!==job.job_id||expected.action!==descriptor.action||contentHash(expected.args)!==contentHash(descriptor.args)||expected.timeout_ms!==descriptor.timeout_ms||contentHash(expected.python_selection??null)!==contentHash(check.python_selection??null)||
        expected.candidate_snapshot?.patch_candidate_ref?.id!==patchCandidate.id||expected.candidate_snapshot?.patch_candidate_ref?.candidate_hash!==patchCandidate.candidate_hash||
        assertSnapshotManifest(expected.source_snapshot?.manifest).digest!==expected.source_snapshot.manifest.digest||assertSnapshotManifest(expected.candidate_snapshot?.manifest).digest!==expected.candidate_snapshot.manifest.digest))throw Error("SANDBOX_CANDIDATE_JOB_BINDING_INVALID");
      if(baselineDigest&& (baselineDigest!==expected.source_snapshot.manifest.digest||candidateDigest!==expected.candidate_snapshot.manifest.digest))throw new Error("SANDBOX_CANDIDATE_SOURCE_CHANGED_BETWEEN_CHECKS");
      baselineDigest=expected.source_snapshot.manifest.digest;candidateDigest=expected.candidate_snapshot.manifest.digest;
      const result=owned.recovered?readSandboxResult({jobRoot,jobId:job.job_id}):await wait({jobRoot,jobId:job.job_id,timeoutMs:check.timeout_ms+15000});
      if(owned.recovered&&!result)throw Object.assign(Error("GRAPH_SANDBOX_RESULT_NOT_OBSERVED"),{outcome_unknown:true});
      if(result?.schema!=="debugai.sandbox-result/v1"||result.job_id!==job.job_id||result.action!==check.action||contentHash(result.python_selection??null)!==contentHash(check.python_selection??null)||result.candidate_construction!=="MATERIALIZED_VERIFIED"||result.snapshot_qualification!=="MATERIALIZED_ENTRIES_MATCH"||result.isolation?.backend!=="sidecar+landlock+seccomp"||((specFor(check.action)||check.action===GENERATED_NODE_TEST_ACTION||check.action===SHELL_BATS_ACTION||check.action==="python.unittest"||check.action===TS_ACTION||(check.action===SHELL_SYNTAX_ACTION||check.action===JSON_SYNTAX_ACTION))&&(result.command!==check.command||result.isolation?.network!=="LANDLOCK_TCP_DENY+SECCOMP_SOCKET_DENY"))||(check.generic_node_test&&(result.command!==check.command||result.isolation?.network!=="CONTAINER_NETWORK_NONE+SANDBOX_LOOPBACK_TCP_PROFILE"))||!Number.isInteger(result.code)||typeof result.timed_out!=="boolean"||result.pass!==(result.code===0&&!result.timed_out)||assertSnapshotManifest(result.snapshot?.manifest).digest!==baselineDigest||assertSnapshotManifest(result.candidate_snapshot?.manifest).digest!==candidateDigest||result.candidate_snapshot?.digest!==expected.candidate_snapshot.digest||JSON.stringify(result.candidate_snapshot?.changed_paths)!==JSON.stringify(expected.candidate_snapshot.changed_paths)||result.candidate_snapshot?.patch_candidate_ref?.id!==patchCandidate.id||result.candidate_snapshot?.patch_candidate_ref?.candidate_hash!==patchCandidate.candidate_hash)throw new Error("SANDBOX_CANDIDATE_RESULT_BINDING_INVALID");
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
  return {collect,collectCandidate,recoverableCandidateJobs:true};
}
module.exports={admittedGeneratedTests,CHECKS,configuredChecks,candidateSyntaxChecks,toEvidence,createSandboxVerificationLane};
