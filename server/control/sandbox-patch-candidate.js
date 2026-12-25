"use strict";
// Adapter from the existing, SHA-bound patch-candidate/v1 to the existing Sandbox.
// It NEVER invokes approval/apply, never writes the owning repository, and does
// not infer that simulated or actual candidate tests establish semantic quality.
const fs=require("node:fs"),path=require("node:path");
const {assertCandidateIntegrity,revalidatePatchCandidate,candidateExpectedState,renderExistingText}=require("../../orchestrator/patch-core.js");
const {prepareSandboxJob}=require("./sandbox-runtime.js");

function isolatedOperations(patchCandidate){
 assertCandidateIntegrity(patchCandidate);
 revalidatePatchCandidate(patchCandidate);
 if(!Array.isArray(patchCandidate.files)||!patchCandidate.files.length)throw new Error("SANDBOX_PATCH_FILES_REQUIRED");
 for(const op of patchCandidate.operations){
  if(op.type==="write")throw new Error("PATCH_OPERATION_V1_WRITE_FORBIDDEN");
  if(!["replace","create","delete"].includes(op.type))throw new Error("SANDBOX_PATCH_OPERATION_UNSUPPORTED");
 }
 const target=candidateExpectedState(patchCandidate);
 const initial=new Map(patchCandidate.preconditions.map(x=>[x.path,x]));
 const operations=[];
 for(const rel of patchCandidate.files){
  const pre=initial.get(rel);
  if(!pre)throw new Error("SANDBOX_PATCH_PRECONDITION_MISSING");
  const next=target.get(rel);
  if(next===undefined)throw new Error("SANDBOX_PATCH_STATE_MISSING");
  if(next===null){if(pre.exists)operations.push({type:"delete",path:rel,expected_sha256:pre.sha256});continue;}
  let after=next;
  if(pre.exists){const old=fs.readFileSync(path.join(patchCandidate.repo,rel),"utf8");after=renderExistingText(old,next);}
  if(pre.exists&&require("node:crypto").createHash("sha256").update(Buffer.from(after,"utf8")).digest("hex")===pre.sha256)continue;
  operations.push({type:pre.exists?"replace":"create",path:rel,...(pre.exists?{expected_sha256:pre.sha256}:{}),content_utf8:after});
 }
 if(!operations.length)throw new Error("SANDBOX_PATCH_NO_EFFECT");
 return {operations};
}
function preparePatchCandidateSandboxJob({patchCandidate,jobRoot,action,args={},timeoutMs=120000,requiredPaths=[]}={}){
 const candidate=isolatedOperations(patchCandidate);
 const job=prepareSandboxJob({sourceRepo:patchCandidate.repo,jobRoot,action,args,timeoutMs,requiredPaths,candidate:{...candidate,patch_candidate_ref:{id:patchCandidate.id,candidate_hash:patchCandidate.candidate_hash}}});
 return {job,patch_candidate_ref:{id:patchCandidate.id,candidate_hash:patchCandidate.candidate_hash,integrity_verified:true},candidate_manifest_digest:job.request.candidate_snapshot?.manifest?.digest||null};
}
function sameIsolatedChange(a,b){
 if(a.repo!==b.repo)return false;
 const normalized=c=>isolatedOperations(c).operations.slice().sort((x,y)=>x.path<y.path?-1:x.path>y.path?1:0);
 return JSON.stringify(normalized(a))===JSON.stringify(normalized(b));
}
// Only real failed commands from the exact materialized candidate may
// drive a graph repair. Transport errors, missing checks and timeouts
// are not evidence of an implementation defect.
// The fixed original-domain Node runner already distinguishes a genuine
// assertion failure from process/transport/coverage failures. Only a
// complete positive failure receipt against both unchanged oracles may
// drive the existing isolated re-fix path.
function qualifiedDomainFailure(c){
 const spec=require("../../orchestrator/node-domain-verification.js").DOMAIN_SPECS.find(d=>d.domain===c.domain&&d.check_type===c.check_type&&c.name==="sandbox:"+d.script);
 const r=c.node_domain_test_receipt,paths=c.required_paths,domain=require("../../orchestrator/node-domain-verification.js");
 if(!spec||c.configured!==true||(c.sqlite_migration_scope||c.sqlite_migration_receipt)&&(c.sqlite_migration_receipt?.status!=="COMPLETED"||c.sqlite_migration_postflight!=="MATCH"||c.sqlite_migration_receipt.command!==require("../../orchestrator/sqlite-migration-smoke.js").SMOKE_COMMAND||c.sqlite_migration_receipt.script_sha256!==require("../../orchestrator/sqlite-migration-smoke.js").SMOKE_SCRIPT_SHA256)||c.domain_oracle_postflight!=="MATCH"||c.domain_original_oracle_integrity!=="MATCH"||c.process_exit_code!==c.exit_code||c.code!==c.exit_code||
   c.snapshot_qualification!=="MATERIALIZED_ENTRIES_MATCH"||!/^[a-f0-9]{64}$/.test(c.snapshot_manifest_digest||"")||!/^[a-f0-9]{64}$/.test(c.candidate_manifest_digest||"")||
   c.sandbox?.network!=="LANDLOCK_TCP_DENY+SECCOMP_SOCKET_DENY"||c.sandbox?.workspace_mount!=="ABSENT"||c.sandbox?.secret_mounts!=="ABSENT"||c.sandbox?.docker_socket!=="ABSENT"||
   !Array.isArray(paths)||!paths.length||paths.length>16||new Set(paths).size!==paths.length||paths.some(p=>!domain.domainTestPath(spec.domain,p))||
   c.command!=="node --test --test-reporter=tap "+paths.join(" "))return false;
 if(paths.some(domain.isNativeTypeScript)&&(c.native_typescript_runtime!=="NODE24_STRIP_ONLY"||c.native_typescript_typechecking!=="NOT_PERFORMED"||c.native_typescript_runtime_attempted!==true||require("../../orchestrator/durable-contracts.js").contentHash(domain.domainTestReceipt(c.stdout,paths))!==require("../../orchestrator/durable-contracts.js").contentHash(r)))return false;
 if(!r||r.status!=="FAIL"||r.reason!=="DOMAIN_TEST_NOT_FULLY_EXECUTED"||["tests","pass","fail","cancelled","skipped","todo"].some(k=>!Number.isSafeInteger(r[k])||r[k]<0))return false;
 return r.fail>0&&r.tests>=paths.length&&r.tests===r.pass+r.fail&&r.cancelled===0&&r.skipped===0&&r.todo===0;
}
// Python native unittest failures qualify a source repair only when every
// admitted file's suite actually executed and the original oracle remained
// unchanged. Missing/empty/skipped suites or unclassified runner/import errors are coverage gaps, not qualified assertion failures.
function qualifiedPythonFailure(c){
 const r=c.python_test_receipt,p=c.required_paths,python=require("../../orchestrator/python-verification.js");
 if(c.configured!==true||c.python_oracle_postflight!=="MATCH"||c.python_original_oracle_integrity!=="MATCH"||c.process_exit_code!==c.exit_code||c.code!==c.exit_code||
   c.snapshot_qualification!=="MATERIALIZED_ENTRIES_MATCH"||!/^[a-f0-9]{64}$/.test(c.snapshot_manifest_digest||"")||!/^[a-f0-9]{64}$/.test(c.candidate_manifest_digest||"")||
   c.sandbox?.network!=="LANDLOCK_TCP_DENY+SECCOMP_SOCKET_DENY"||c.sandbox?.workspace_mount!=="ABSENT"||c.sandbox?.secret_mounts!=="ABSENT"||c.sandbox?.docker_socket!=="ABSENT"||
   !Array.isArray(p)||!p.length||c.command!==python.pythonTestLabel(p,c.python_configuration)||(p.some(x=>typeof x==="string"&&x.split("/").length===3)?c.python_package_scope!==python.PACKAGE_SCOPE:c.python_package_scope!==undefined)||!r||r.status!=="FAIL"||r.reason!=="PYTHON_UNITTEST_NOT_SUCCESSFULLY_EXECUTED"||
   ![r.discovered,r.executed,r.skipped,r.expected_failures,r.failures,r.errors,r.unexpected_successes,r.passed].every(n=>Number.isSafeInteger(n)&&n>=0)||
   r.discovered!==r.executed||r.executed===0||r.skipped!==0||r.expected_failures!==0||r.unexpected_successes!==0||r.errors!==0||r.failures<=0||r.passed+r.failures!==r.executed)return false;
 const f=r.file_coverage,checked=require("../../orchestrator/python-verification.js").pythonTestReceipt(c.stdout,p,c.python_configuration??null),{contentHash}=require("../../orchestrator/durable-contracts.js");
 return checked.status==="FAIL"&&contentHash(checked)===contentHash(r)&&f?.declared===p.length&&f.nonempty===p.length&&f.fully_executed===p.length;
}
function qualifiedTypeScriptFailure(c){
 const t=require("../../orchestrator/typescript-native-verification.js");
 return c.configured===true&&c.command===t.COMMAND&&c.check_type==="TYPECHECK"&&c.typescript_oracle_postflight==="MATCH"&&c.typescript_original_oracle_integrity==="MATCH"&&c.typescript_typecheck_receipt?.status==="FAIL"&&t.validateCompilerReceipt(c.typescript_typecheck_receipt,c.typescript_scope,c.exit_code,c.timed_out)&&c.code===c.exit_code&&c.snapshot_qualification==="MATERIALIZED_ENTRIES_MATCH"&&/^[a-f0-9]{64}$/.test(c.snapshot_manifest_digest||"")&&/^[a-f0-9]{64}$/.test(c.candidate_manifest_digest||"")&&c.sandbox?.network==="LANDLOCK_TCP_DENY+SECCOMP_SOCKET_DENY"&&c.sandbox?.workspace_mount==="ABSENT"&&c.sandbox?.secret_mounts==="ABSENT"&&c.sandbox?.docker_socket==="ABSENT";
}
function qualifiedShellBatsFailure(c){
 const {FILE,shellBatsReceipt}=require("../../orchestrator/shell-bats-verification.js"),{contentHash}=require("../../orchestrator/durable-contracts.js"),r=c.shell_bats_receipt,p=c.required_paths;
 // A fully executed original Bats assertion failure is repair evidence;
 // empty/skipped suites, unbound output and altered oracles are not.
 if(c.configured!==true||c.check_type!=="UNIT"||c.shell_oracle_postflight!=="MATCH"||c.shell_original_oracle_integrity!=="MATCH"||c.process_exit_code!==c.exit_code||c.code!==c.exit_code||c.exit_code!==1||
   c.snapshot_qualification!=="MATERIALIZED_ENTRIES_MATCH"||!/^[a-f0-9]{64}$/.test(c.snapshot_manifest_digest||"")||!/^[a-f0-9]{64}$/.test(c.candidate_manifest_digest||"")||
   c.sandbox?.network!=="LANDLOCK_TCP_DENY+SECCOMP_SOCKET_DENY"||c.sandbox?.workspace_mount!=="ABSENT"||c.sandbox?.secret_mounts!=="ABSENT"||c.sandbox?.docker_socket!=="ABSENT"||
   !Array.isArray(p)||p.length!==1||typeof p[0]!=="string"||!FILE.test(p[0])||c.name!=="sandbox:shell:"+p[0]||c.command!=="bats --formatter tap "+p[0]||
   r?.status!=="FAIL"||r.reason!=="SHELL_BATS_NOT_FULLY_EXECUTED"||!["planned","executed","passed","skipped","failed"].every(k=>Number.isSafeInteger(r[k])&&r[k]>=0)||r.planned!==r.executed||r.skipped!==0||r.failed<=0||r.failed+r.passed!==r.executed)return false;
 return contentHash(shellBatsReceipt(c.stdout))===contentHash(r);
}
function qualifiedShellSyntaxFailure(c){
 const {shellSyntaxLabel,shellSyntaxReceipt}=require("../../orchestrator/shell-bats-verification.js"),{contentHash}=require("../../orchestrator/durable-contracts.js"),p=c.required_paths,r=c.shell_syntax_receipt;
 if(c.configured!==true||c.check_type!=="SYNTAX"||c.exit_code!==2||c.process_exit_code!==2||c.code!==2||c.snapshot_qualification!=="MATERIALIZED_ENTRIES_MATCH"||!/^[a-f0-9]{64}$/.test(c.snapshot_manifest_digest||"")||!/^[a-f0-9]{64}$/.test(c.candidate_manifest_digest||"")||c.sandbox?.network!=="LANDLOCK_TCP_DENY+SECCOMP_SOCKET_DENY"||c.sandbox?.workspace_mount!=="ABSENT"||c.sandbox?.secret_mounts!=="ABSENT"||c.sandbox?.docker_socket!=="ABSENT"||!Array.isArray(p)||p.length!==1||r?.status!=="FAIL"||r.reason!=="BASH_SYNTAX_ERROR"||c.command!==shellSyntaxLabel(p[0]))return false;
 try{return contentHash(shellSyntaxReceipt(p[0],c))===contentHash(r);}catch{return false;}
}
function qualifiedCandidateFailures(candidate,verification){
 if(!candidate?.id||!candidate?.candidate_hash||verification?.status!=="FINAL_INVALID"||verification.patch_candidate_id!==candidate.id||verification.patch_candidate_hash!==candidate.candidate_hash)return [];
 const failed=(verification.checks||[]).filter(c=>c.status==="FAIL");
 return failed.length&&failed.every(c=>(["SYNTAX","LINT","TYPECHECK","UNIT","BUILD"].includes(c.check_type)&&!c.domain&&!c.node_domain_test_receipt&&!c.python_test_receipt&&!c.typescript_typecheck_receipt&&!c.shell_bats_receipt&&!c.shell_syntax_receipt||qualifiedDomainFailure(c)||qualifiedPythonFailure(c)||qualifiedTypeScriptFailure(c)||qualifiedShellBatsFailure(c)||qualifiedShellSyntaxFailure(c))&&c.executed===true&&c.timed_out===false&&Number.isInteger(c.exit_code)&&c.exit_code>0&&c.sandbox?.backend==="sidecar+landlock+seccomp"&&c.candidate_construction==="MATERIALIZED_VERIFIED"&&c.patch_candidate_id===candidate.id&&c.patch_candidate_hash===candidate.candidate_hash)?failed:[];
}
// Existing request string remains the immutable UUID input. A caller may
// specify a review target without starting the planner or applying a patch.
function parseDirectReviewRequest(raw){
 let input;try{input=JSON.parse(raw);}catch{return {task:raw,selectedPaths:[]};}
 if(!input||typeof input!=="object"||Array.isArray(input)||!Object.keys(input).some(k=>["task","paths","candidate_id","candidate_hash","review_mode"].includes(k)))return {task:raw,selectedPaths:[]};
 const invalid=()=>{throw Object.assign(Error("PERSONAL_REVIEW_TARGET_INVALID"),{code:"PERSONAL_REVIEW_TARGET_INVALID"});};
 if(Object.keys(input).some(k=>!["task","paths","candidate_id","candidate_hash","review_mode"].includes(k))||typeof input.task!=="string"||!input.task.trim())invalid();
 if(input.review_mode!==undefined&&!["TEST_REQUIRED","SOURCE_ONLY"].includes(input.review_mode))invalid();
 const paths=input.paths===undefined?[]:input.paths;
 if(!Array.isArray(paths)||paths.some(p=>typeof p!=="string"||!p||p.includes("\\")||path.posix.isAbsolute(p)||/^[A-Za-z]:/.test(p)||p.split("/").some(x=>!x||x==="."||x==="..")))invalid();
 const candidate=input.candidate_id!==undefined||input.candidate_hash!==undefined;
 if(candidate&&(typeof input.candidate_id!=="string"||!/^patch_[a-f0-9]{24}$/.test(input.candidate_id)||typeof input.candidate_hash!=="string"||!/^[a-f0-9]{64}$/.test(input.candidate_hash)))invalid();
 return {task:input.task,selectedPaths:[...new Set(paths)],...(input.review_mode!==undefined?{reviewMode:input.review_mode}:{}),...(candidate?{candidateRef:{id:input.candidate_id,candidate_hash:input.candidate_hash}}:{})};
}

module.exports={isolatedOperations,preparePatchCandidateSandboxJob,sameIsolatedChange,qualifiedCandidateFailures,parseDirectReviewRequest};
