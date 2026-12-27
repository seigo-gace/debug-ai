"use strict";
// Adapter from the existing, SHA-bound patch-candidate/v1 to the existing Sandbox.
// It NEVER invokes approval/apply, never writes the owning repository, and does
// not infer that simulated or actual candidate tests establish semantic quality.
const fs=require("node:fs"),path=require("node:path");
const {assertCandidateIntegrity,revalidatePatchCandidate,candidateExpectedState,renderExistingText}=require("../../orchestrator/patch-core.js");
const {prepareSandboxJob,snapshotInventory}=require("./sandbox-runtime.js");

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
function preparePatchCandidateSandboxJob({patchCandidate,jobRoot,action,args={},timeoutMs=120000,requiredPaths=[],pythonSelection=undefined}={}){
 const candidate=isolatedOperations(patchCandidate);
 if(pythonSelection!==undefined){
  const checks=require("./sandbox-verification.js").admittedGeneratedTests(patchCandidate,candidate.operations),generated=checks?.find(c=>c.python_selection);
  if(!generated||action!=="python.unittest"||JSON.stringify(pythonSelection.generated_paths)!==JSON.stringify(generated.python_selection.generated_paths)||pythonSelection.path!==null&&!checks.some(c=>c.python_selection?.path===pythonSelection.path))throw Error("SANDBOX_PYTHON_CANDIDATE_TEST_SELECTION_INVALID");
 }
 const job=prepareSandboxJob({sourceRepo:patchCandidate.repo,jobRoot,action,args,timeoutMs,requiredPaths,pythonSelection,candidate:{...candidate,patch_candidate_ref:{id:patchCandidate.id,candidate_hash:patchCandidate.candidate_hash}}});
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
function qualifiedDomainFailure(candidate,c){
 const spec=require("../../orchestrator/node-domain-verification.js").DOMAIN_SPECS.find(d=>d.domain===c.domain&&d.check_type===c.check_type&&c.name==="sandbox:"+d.script);
 const r=c.node_domain_test_receipt,paths=c.required_paths,domain=require("../../orchestrator/node-domain-verification.js");
 if(!spec||c.configured!==true||c.exit_code!==1||(c.sqlite_migration_scope||c.sqlite_migration_receipt)&&(c.sqlite_migration_receipt?.status!=="COMPLETED"||c.sqlite_migration_postflight!=="MATCH"||c.sqlite_migration_receipt.command!==require("../../orchestrator/sqlite-migration-smoke.js").SMOKE_COMMAND||!require("../../orchestrator/sqlite-migration-smoke.js").knownSmokeScript(c.sqlite_migration_receipt.script_sha256)||!require("../../orchestrator/sqlite-migration-smoke.js").validSQLiteSchemaObservation(c.sqlite_migration_receipt))||c.domain_oracle_postflight!=="MATCH"||c.domain_original_oracle_integrity!=="MATCH"||c.process_exit_code!==c.exit_code||c.code!==c.exit_code||
   c.snapshot_qualification!=="MATERIALIZED_ENTRIES_MATCH"||!/^[a-f0-9]{64}$/.test(c.snapshot_manifest_digest||"")||!/^[a-f0-9]{64}$/.test(c.candidate_manifest_digest||"")||
   c.sandbox?.network!=="LANDLOCK_TCP_DENY+SECCOMP_SOCKET_DENY"||c.sandbox?.workspace_mount!=="ABSENT"||c.sandbox?.secret_mounts!=="ABSENT"||c.sandbox?.docker_socket!=="ABSENT"||
   !Array.isArray(paths)||!paths.length||paths.length>16||new Set(paths).size!==paths.length||paths.some(p=>!domain.domainTestPath(spec.domain,p))||
   c.command!==(c.zod_scope?require("../../orchestrator/zod-api-verification.js").LABEL:"node --test --test-reporter=tap ")+paths.join(" "))return false;
 if(c.zod_scope||c.zod_owner_import_receipt){if(!c.zod_scope||c.zod_behavior_test_attempted!==true||c.zod_owner_postflight!=="MATCH"||!require("../../orchestrator/zod-api-verification.js").validImport(c.zod_owner_import_receipt,c.zod_scope))return false;}
 if(paths.some(domain.isNativeTypeScript)&&(c.native_typescript_runtime!=="NODE24_STRIP_ONLY"||c.native_typescript_typechecking!=="NOT_PERFORMED"||c.native_typescript_runtime_attempted!==true))return false;
 if(!r||r.status!=="FAIL"||r.reason!=="DOMAIN_TEST_NOT_FULLY_EXECUTED"||["tests","pass","fail","cancelled","skipped","todo"].some(k=>!Number.isSafeInteger(r[k])||r[k]<0))return false;
 if(!(r.fail>0&&r.tests>=paths.length&&r.tests===r.pass+r.fail&&r.cancelled===0&&r.skipped===0&&r.todo===0))return false;
 // Reparse the exact retained TAP for JS as well as native TS. The
 // original check label alone cannot turn a missing report into a repair.
 const {contentHash}=require("../../orchestrator/durable-contracts.js");
 if(contentHash(domain.domainTestReceipt(c.stdout,paths))!==contentHash(r))return false;
 try{
  const checks=require("./sandbox-verification.js").configuredChecks(candidate.repo);
  const pkg=JSON.parse(fs.readFileSync(path.join(candidate.repo,"package.json"),"utf8").replace(/^\uFEFF/,""));
  const declared=checks.find(x=>x.action===spec.action);
  if(!declared||declared.command!==c.command||contentHash(declared.required_paths)!==contentHash(paths)||
    contentHash(declared.sqlite_migration_scope??null)!==contentHash(c.sqlite_migration_scope??null)||
    contentHash(declared.zod_scope??null)!==contentHash(c.zod_scope??null))return false;
  // Mirror the existing lane's original admitted package inventory under
  // its dependency-qualified mode; no new tests or authority are admitted.
  const typedTS=checks.some(x=>x.action===require("../../orchestrator/typescript-native-verification.js").ACTION);
  const nodeDependencies=!typedTS&&["dependencies","devDependencies","optionalDependencies","peerDependencies"].some(k=>Object.keys(pkg[k]||{}).length);
  const packageChecks=nodeDependencies?checks.filter(x=>x.action==="python.unittest"||x.action===require("../../orchestrator/shell-bats-verification.js").ACTION||domain.specFor(x.action)&&x.zod_scope):checks;
  const requiredPaths=[...new Set(["package.json",...packageChecks.flatMap(x=>x.snapshot_required_paths??x.required_paths??[])])];
  const baseline=snapshotInventory(candidate.repo,{requiredPaths}),operations=isolatedOperations(candidate).operations;
  if(baseline.digest!==c.snapshot_manifest_digest||!Array.isArray(c.candidate_changed_paths)||contentHash([...c.candidate_changed_paths].sort())!==contentHash(operations.map(op=>op.path).sort()))return false;
  // Reconstruct only the pure identity of the already materialized
  // candidate, not its execution. The staging owner preserves directories,
  // retains replacement executable bits, creates mode0 files, and drops
  // baseline exclusions when copying the bounded snapshot.
  const entries=new Map(baseline.entries.map(x=>[x.path,x])),hash=x=>require("node:crypto").createHash("sha256").update(x).digest("hex");
  for(const op of operations){
   const before=entries.get(op.path),parent=path.posix.dirname(op.path);
   if(parent!=="."&&entries.get(parent)?.type!=="directory"||op.type==="create"&&before||op.type!=="create"&&(!before||before.type!=="file"||before.sha256!==op.expected_sha256))return false;
   if(op.type==="delete"){entries.delete(op.path);continue;}
   const data=Buffer.from(op.content_utf8,"utf8");
   entries.set(op.path,{path:op.path,type:"file",executable_mode:before?.executable_mode??0,bytes:data.length,sha256:hash(data)});
  }
  const rows=[...entries.values()].sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0),files=rows.filter(x=>x.type==="file");
  if(requiredPaths.some(p=>!entries.has(p)))return false;
  const {digest,...body}=baseline;
  const staged={...body,entries:rows,exclusions:[],entry_count:rows.length,files:files.length,bytes:files.reduce((n,x)=>n+x.bytes,0)};
  return hash(JSON.stringify(staged))===c.candidate_manifest_digest;
 }catch{return false;}
}
// Python native unittest failures qualify a source repair only when every
// admitted file's suite actually executed and the original oracle remained
// unchanged. Missing/empty/skipped suites or unclassified runner/import errors are coverage gaps, not qualified assertion failures.
// The fixed generic Node argv is an original oracle, not an arbitrary
// legacy process exit. When that declaration is available the saved typed
// receipt must rebind to the exact source, staged identity and TAP failure.
function fixedGenericRefixContext(candidate){
 try{
  if(typeof candidate?.repo!=="string")return null;
  const checks=require("./sandbox-verification.js").configuredChecks(candidate.repo);
  const declared=checks.find(c=>c.action==="package.test"&&c.generic_node_test==="ORIGINAL_DECLARED_NODE_ARGV");
  return declared?{declared,checks}:null;
 }catch{return null;}
}
function genericNodeTypedCheck(c,context){
 return Object.keys(c||{}).some(k=>k.startsWith("generic_node_"))||
   (c?.check_type==="UNIT"&&(Boolean(context)||typeof c.command==="string"&&c.command.startsWith("node --test --test-reporter=tap ")));
}
function qualifiedGenericNodeFailure(candidate,c,context){
 const r=c.generic_node_test_receipt,domain=require("../../orchestrator/node-domain-verification.js"),{contentHash}=require("../../orchestrator/durable-contracts.js");
 if(!context||c.name!=="sandbox:test"||c.check_type!=="UNIT"||c.configured!==true||
   c.exit_code!==1||c.process_exit_code!==1||c.code!==1||c.snapshot_qualification!=="MATERIALIZED_ENTRIES_MATCH"||
   c.generic_node_oracle_postflight!=="MATCH"||c.generic_node_original_oracle_integrity!=="MATCH"||c.generic_node_snapshot_postflight!=="MATCH"||
   c.sandbox?.network!=="CONTAINER_NETWORK_NONE+SANDBOX_LOOPBACK_TCP_PROFILE"||c.sandbox?.workspace_mount!=="ABSENT"||c.sandbox?.secret_mounts!=="ABSENT"||c.sandbox?.docker_socket!=="ABSENT"||
   !/^[a-f0-9]{64}$/.test(c.snapshot_manifest_digest||"")||!/^[a-f0-9]{64}$/.test(c.candidate_manifest_digest||"")||
   r?.execution_identity!=="NODE24_DIRECT_DECLARED_ARGV"||r.npm_lifecycle_environment!=="NOT_REPRODUCED"||
   c.command!==context.declared.command||JSON.stringify(c.required_paths)!==JSON.stringify(context.declared.required_paths)||
   r.source_manifest_digest!==c.snapshot_manifest_digest||r.staged_manifest_digest!==c.candidate_manifest_digest)return false;
 try{
  const paths=context.declared.required_paths,oraclePaths=new Set(["package.json",...paths]),operations=isolatedOperations(candidate).operations;
  if(operations.some(op=>oraclePaths.has(op.path))||!Array.isArray(c.candidate_changed_paths)||contentHash([...c.candidate_changed_paths].sort())!==contentHash(operations.map(op=>op.path).sort()))return false;
  const requiredPaths=[...new Set(["package.json",...context.checks.flatMap(x=>x.snapshot_required_paths??x.required_paths??[])])];
  const baseline=snapshotInventory(candidate.repo,{requiredPaths});
  if(baseline.digest!==c.snapshot_manifest_digest)return false;
  // Only prove current original bytes here. The existing candidate receipt
  // already owns the staged manifest digest and both postflight checks;
  // original/staged oracle identity must be exact, not re-materialized.
  const original=domain.fixedGenericNodeScope(context.declared,baseline,baseline),tap=domain.domainTestReceipt(c.stdout,paths);
  if(!original||tap.status!=="FAIL"||tap.reason!=="DOMAIN_TEST_NOT_FULLY_EXECUTED"||tap.fail<=0||
    tap.cancelled!==0||tap.skipped!==0||tap.todo!==0||tap.tests<paths.length||tap.tests!==tap.pass+tap.fail)return false;
  return contentHash({...tap,...original,staged_manifest_digest:c.candidate_manifest_digest})===contentHash(r);
 }catch{return false;}
}
function qualifiedPythonFailure(c){
 const r=c.python_test_receipt,p=c.required_paths,python=require("../../orchestrator/python-verification.js");
 if(c.test_origin!==undefined||c.independent_original_oracle===false||c.configured!==true||c.python_oracle_postflight!=="MATCH"||c.python_original_oracle_integrity!=="MATCH"||c.process_exit_code!==c.exit_code||c.code!==c.exit_code||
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
function jsonTypedCheck(c){return Boolean(c.json_syntax_receipt)||String(c.name||"").startsWith("sandbox:node JSON.parse -- ")||String(c.command||"").startsWith("node JSON.parse -- ");}
function qualifiedJsonSyntaxFailure(candidate,c){
 const json=require("../../orchestrator/json-syntax-verification.js"),{contentHash}=require("../../orchestrator/durable-contracts.js"),p=c.required_paths,r=c.json_syntax_receipt;
 if(c.configured!==true||c.check_type!=="SYNTAX"||c.exit_code!==1||c.process_exit_code!==1||c.code!==1||c.snapshot_qualification!=="MATERIALIZED_ENTRIES_MATCH"||!/^[a-f0-9]{64}$/.test(c.snapshot_manifest_digest||"")||!/^[a-f0-9]{64}$/.test(c.candidate_manifest_digest||"")||c.sandbox?.network!=="LANDLOCK_TCP_DENY+SECCOMP_SOCKET_DENY"||c.sandbox?.workspace_mount!=="ABSENT"||c.sandbox?.secret_mounts!=="ABSENT"||c.sandbox?.docker_socket!=="ABSENT"||!Array.isArray(p)||p.length!==1||r?.status!=="FAIL"||!["JSON_PARSE_INVALID","JSON_UTF8_INVALID"].includes(r.reason)||c.command!==json.jsonSyntaxLabel(p[0])||c.name!=="sandbox:"+c.command)return false;
 try{
   const op=isolatedOperations(candidate).operations.find(x=>x.path===p[0]&&x.type!=="delete");
   if(!op||!Array.isArray(c.candidate_changed_paths)||!c.candidate_changed_paths.includes(p[0]))return false;
   const data=Buffer.from(op.content_utf8,"utf8"),expected={bytes:data.length,sha256:require("node:crypto").createHash("sha256").update(data).digest("hex")};
   return contentHash(json.jsonSyntaxReceipt(p[0],c,expected))===contentHash(r);
 }catch{return false;}
}
// Strict new evidence category inside the existing candidate-only repair
// authority. The original DB test succeeded; only the fixed SQLite smoke
// failed. Rebind exact original/materialized snapshot and single SQL replace.
function qualifiedSQLiteMigrationFailure(candidate,c){
 const sqlite=require("../../orchestrator/sqlite-migration-smoke.js"),domain=require("../../orchestrator/node-domain-verification.js"),{contentHash}=require("../../orchestrator/durable-contracts.js"),r=c.sqlite_migration_receipt,b=c.sqlite_migration_snapshot_binding,p=c.required_paths;
 if(c.name!=="sandbox:test:db"||c.domain!=="db"||c.check_type!=="INTEGRATION"||c.status!=="FAIL"||c.configured!==true||c.executed!==true||c.timed_out!==false||c.code!==0||c.exit_code!==0||c.process_exit_code!==0||c.domain_behavior_status!=="PASS"||c.domain_oracle_postflight!=="MATCH"||c.domain_original_oracle_integrity!=="MATCH"||c.sqlite_migration_postflight!=="MATCH"||c.sqlite_migration_repair_snapshot_postflight!=="MATCH"||c.snapshot_qualification!=="MATERIALIZED_ENTRIES_MATCH"||c.candidate_construction!=="MATERIALIZED_VERIFIED"||c.sandbox?.backend!=="sidecar+landlock+seccomp"||c.sandbox?.network!=="LANDLOCK_TCP_DENY+SECCOMP_SOCKET_DENY"||c.sandbox?.workspace_mount!=="ABSENT"||c.sandbox?.secret_mounts!=="ABSENT"||c.sandbox?.docker_socket!=="ABSENT"||!sqlite.validateSQLiteFailure(r)||!b||!Array.isArray(p)||!p.length||p.length>16||new Set(p).size!==p.length||p.some(x=>!domain.domainTestPath("db",x))||c.command!=="node --test --test-reporter=tap "+p.join(" ")||c.node_domain_test_receipt?.status!=="COMPLETED"||contentHash(domain.domainTestReceipt(c.stdout,p))!==contentHash(c.node_domain_test_receipt))return null;
 try{
  const failed=r.failure.path,packet=candidate.requirement_binding;
  require("./runtime-packets.js").assertPatchPacket(packet);
  if(!sqlite.FILE.test(failed)||!Array.isArray(packet.payload.paths)||packet.payload.paths.length!==1||packet.payload.paths[0]!==failed||!Array.isArray(candidate.files)||candidate.files.length!==1||candidate.files[0]!==failed||candidate.operations.some(op=>op.type!=="replace"||op.path!==failed))return null;
  const {operations}=isolatedOperations(candidate);if(operations.length!==1||operations[0].path!==failed||operations[0].type!=="replace")return null;
  const scope=sqlite.discoverSQLiteMigrations(candidate.repo);if(!scope.configured||contentHash(scope)!==contentHash(c.sqlite_migration_scope)||!scope.paths.includes(failed)||!Array.isArray(b.required_paths)||b.required_paths.length>8000||!scope.paths.every(x=>b.required_paths.includes(x))||!p.every(x=>b.required_paths.includes(x))||b.limits?.maxFiles!==8000||b.limits?.maxBytes!==256*1024*1024)return null;
  const baseline=snapshotInventory(candidate.repo,{requiredPaths:b.required_paths});
  if(baseline.digest!==c.snapshot_manifest_digest||JSON.stringify(baseline.required_paths)!==JSON.stringify(b.required_paths))return null;
  const old=baseline.entries.find(e=>e.path===failed&&e.type==="file");if(!old||old.sha256!==operations[0].expected_sha256||packet.payload.precondition_hashes[failed]!==old.sha256)return null;
  const data=Buffer.from(operations[0].content_utf8,"utf8"),hash=x=>require("node:crypto").createHash("sha256").update(x).digest("hex"),after={...old,bytes:data.length,sha256:hash(data)};
  const {digest,...body}=baseline,staged={...body,entries:baseline.entries.map(e=>e.path===failed?after:e),exclusions:[],bytes:baseline.bytes-old.bytes+after.bytes},candidateDigest=hash(JSON.stringify(staged));
  const delta=[{path:failed,type:"replace",before_sha256:old.sha256,after_sha256:after.sha256}];
  if(c.candidate_manifest_digest!==candidateDigest||contentHash(b.changed_paths)!==contentHash(delta)||JSON.stringify(c.candidate_changed_paths)!==JSON.stringify([failed])||b.binding_digest!==hash(JSON.stringify({baseline_digest:baseline.digest,candidate_digest:candidateDigest,changed_paths:delta,patch_candidate_ref:{id:candidate.id,candidate_hash:candidate.candidate_hash}})))return null;
  const files=scope.paths.map(path=>{const e=staged.entries.find(e=>e.path===path);return {path,bytes:e.bytes,sha256:e.sha256,executable_mode:e.executable_mode};});
  if(contentHash(r.files)!==contentHash(files))return null;
  return {failed_path:failed,kind:r.failure.kind,smoke_exit_code:1,behavior_exit_code:0,authority:"EXACT_SELECTED_SQL_FILE_CANDIDATE_REFIX_ONLY"};
 }catch{return null;}
}
function sqliteRefixScopeAllowed(failures,selectedPaths,packet){
 const rows=(failures||[]).filter(c=>c.sqlite_migration_refix);
 if(!rows.length)return true;
 const failed=rows[0].sqlite_migration_refix.failed_path;
 return rows.length===1&&failures.length===1&&Array.isArray(selectedPaths)&&selectedPaths.length===1&&selectedPaths[0]===failed&&Array.isArray(packet?.payload?.paths)&&packet.payload.paths.length===1&&packet.payload.paths[0]===failed;
}
function qualifiedCandidateFailures(candidate,verification){
 if(!candidate?.id||!candidate?.candidate_hash||verification?.status!=="FINAL_INVALID"||verification.patch_candidate_id!==candidate.id||verification.patch_candidate_hash!==candidate.candidate_hash)return [];
 const failed=(verification.checks||[]).filter(c=>c.status==="FAIL");
 if(failed.length===1&&!verification.pending_checks?.length&&verification.checks.every(c=>c.patch_candidate_id===candidate.id&&c.patch_candidate_hash===candidate.candidate_hash&&(c===failed[0]||c.status==="PASS"&&c.executed===true&&c.timed_out===false))){
  const c=failed[0],typed=qualifiedSQLiteMigrationFailure(candidate,c);if(typed)return [{...c,sqlite_migration_refix:typed}];
 }
 const genericContext=failed.some(c=>c.check_type==="UNIT")?fixedGenericRefixContext(candidate):null;
 return failed.length&&failed.every(c=>c.test_origin!=="GENERATED_CANDIDATE_TEST"&&(["SYNTAX","LINT","TYPECHECK","UNIT","BUILD"].includes(c.check_type)&&!c.domain&&!c.node_domain_test_receipt&&!c.python_test_receipt&&!c.typescript_typecheck_receipt&&!c.shell_bats_receipt&&!c.shell_syntax_receipt&&!genericNodeTypedCheck(c,genericContext)&&!jsonTypedCheck(c)||qualifiedJsonSyntaxFailure(candidate,c)||qualifiedGenericNodeFailure(candidate,c,genericContext)||qualifiedDomainFailure(candidate,c)||qualifiedPythonFailure(c)||qualifiedTypeScriptFailure(c)||qualifiedShellBatsFailure(c)||qualifiedShellSyntaxFailure(c))&&c.executed===true&&c.timed_out===false&&Number.isInteger(c.exit_code)&&c.exit_code>0&&c.sandbox?.backend==="sidecar+landlock+seccomp"&&c.candidate_construction==="MATERIALIZED_VERIFIED"&&c.patch_candidate_id===candidate.id&&c.patch_candidate_hash===candidate.candidate_hash)?failed:[];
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

module.exports={isolatedOperations,preparePatchCandidateSandboxJob,sameIsolatedChange,qualifiedCandidateFailures,sqliteRefixScopeAllowed,parseDirectReviewRequest};
