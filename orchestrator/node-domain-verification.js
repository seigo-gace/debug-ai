"use strict";
// Narrow, dependency-free use of Node's existing built-in test runner. A
// declared package script is a locator, never a shell command or new authority.
const fs=require("node:fs"),path=require("node:path");
const DOMAIN_SPECS=Object.freeze([
  Object.freeze({action:"package.test.api",script:"test:api",domain:"api",check_type:"API",timeout_ms:240000}),
  Object.freeze({action:"package.test.db",script:"test:db",domain:"db",check_type:"INTEGRATION",timeout_ms:240000}),
  // Local update/handler/adapter contract tests only; no bot provider or network.
  Object.freeze({action:"package.test.bot",script:"test:bot",domain:"bot",check_type:"INTEGRATION",timeout_ms:240000}),
  // Deterministic view/form/component contracts through the same fixed native
  // runner. This is not a browser or physical DOM qualification. Unsupported
  // browser commands remain pending, not silently omitted from verification.
  Object.freeze({action:"package.test.ui",script:"test:ui",domain:"ui",check_type:"INTEGRATION",timeout_ms:240000}),
]);
const MAX_FILES=16;
const NATIVE_TS_VERSION="v24.20.0";
const isNativeTypeScript=file=>/\.[cm]?ts$/.test(file);
const domainTestPath=(domain,file)=>typeof file==="string"&&new RegExp("^tests?/"+domain+"/[A-Za-z0-9_][A-Za-z0-9_.-]*\\.test\\.[cm]?[jt]s$").test(file);
// Node's native strip-only execution ignores tsconfig and external loader
// conventions. Do not infer compatibility with a project's build config.
function nativeTsConfigurationAllowed(root,pkg,files){
 if(process.version!==NATIVE_TS_VERSION||["ts-node","tsx","babel","swc"].some(k=>Object.hasOwn(pkg,k)))return false;
 const dirs=new Set([root]);for(const file of files){let dir=path.dirname(path.join(root,file));while(dir!==root){dirs.add(dir);dir=path.dirname(dir);}}
 for(const dir of dirs){let handle;try{handle=fs.opendirSync(dir);let n=0,entry;while((entry=handle.readSync())!==null){if(++n>4096||/^(?:tsconfig(?:\.[^/]+)?\.json|jsconfig\.json|\.swcrc|babel\.config\.[^/]+|\.babelrc(?:\.[^/]+)?)$/i.test(entry.name))return false;}}catch{return false;}finally{handle?.closeSync();}}
 return true;
}
const specFor=action=>DOMAIN_SPECS.find(x=>x.action===action);
function regularUnlinked(root,rel){
  let name=root;
  try{const parts=rel.split("/");for(let i=0;i<parts.length;i++){
    name=path.join(name,parts[i]);const stat=fs.lstatSync(name);
    if(stat.isSymbolicLink()||(i===parts.length-1?!stat.isFile():!stat.isDirectory()))return false;
  }return true;}catch{return false;}
}
// Shared exact declaration boundary: both dependency qualification and the
// execution lane must recognize the same fixed, original domain test files.
function declaredNodeDomainFiles(root,pkg,spec){
  const declared=pkg.scripts[spec.script];
  if(typeof declared!=="string"||declared.length>2048)return {reason:"DOMAIN_TEST_COMMAND_NOT_QUALIFIED"};
  const match=/^node --test (.+)$/.exec(declared),files=match?match[1].split(" "):[];
  if(!files.length||files.length>MAX_FILES||new Set(files).size!==files.length||files.some(file=>!domainTestPath(spec.domain,file)))return {reason:"DOMAIN_TEST_COMMAND_NOT_QUALIFIED"};
  if(files.some(file=>!regularUnlinked(root,file)))return {reason:"DOMAIN_TEST_PATH_NOT_QUALIFIED"};
  const nativeTs=files.some(isNativeTypeScript);
  if(nativeTs&&!nativeTsConfigurationAllowed(root,pkg,files))return {reason:"NATIVE_TYPESCRIPT_CONFIGURATION_NOT_QUALIFIED"};
  return {files,nativeTs};
}
function qualifiedZodDomainScripts(root,pkg){
  const scripts=pkg?.scripts;if(!scripts||typeof scripts!=="object"||Array.isArray(scripts)||!Object.hasOwn(scripts,"test:api"))return false;
  return Object.keys(scripts).every(name=>{const spec=DOMAIN_SPECS.find(d=>d.script===name);return spec&&!declaredNodeDomainFiles(root,pkg,spec).reason;});
}
function discoverNodeDomainChecks(repo,pkg){
  if(!pkg)return [];
  const scripts=pkg.scripts&&typeof pkg.scripts==="object"&&!Array.isArray(pkg.scripts)?pkg.scripts:{};
  const hasDependencies=["dependencies","devDependencies","optionalDependencies","peerDependencies"].some(key=>Object.keys(pkg[key]||{}).length>0);
  const root=fs.realpathSync(repo),out=[];
  const zod=hasDependencies?require("./zod-api-verification.js").discoverZodScope(root,pkg):null;
  for(const spec of DOMAIN_SPECS){
    if(!Object.hasOwn(scripts,spec.script))continue;
    const pending=(reason)=>out.push({...spec,configured:false,execution:"NOT_EXECUTED",reason,required_paths:[]});
    if(hasDependencies&&!zod){pending("DEPENDENCY_QUALIFICATION_REQUIRED");continue;}
    const {reason,files,nativeTs}=declaredNodeDomainFiles(root,pkg,spec);
    if(reason){pending(reason);continue;}
    const sqlite=spec.domain==="db"?require("./sqlite-migration-smoke.js").discoverSQLiteMigrations(root):null;
    const extraTime=(sqlite?.configured?require("./sqlite-migration-smoke.js").TIMEOUT_MS:0)+(zod?require("./zod-api-verification.js").TIMEOUT_MS:0);
    out.push({...spec,...(nativeTs?{native_typescript_runtime:"NODE24_STRIP_ONLY"}:{}),...(sqlite?.detected?{sqlite_migration_scope:sqlite}:{}),...(zod?{zod_scope:zod}:{}),
      ...(sqlite?.detected||zod?{snapshot_required_paths:[...new Set([...files,...(sqlite?.detected?sqlite.paths:[]),...(zod?.required_config_paths??[])])]}:{}),
      ...(extraTime?{timeout_ms:spec.timeout_ms+extraTime}:{}),configured:true,execution:"NOT_EXECUTED",reason:null,required_paths:files,
      command:(zod?require("./zod-api-verification.js").LABEL:"node --test --test-reporter=tap ")+files.join(" ")});
  }
  return out;
}
function resolveDomainAction(repo,action,args,pkg){
  if(!specFor(action)||!args||typeof args!=="object"||Array.isArray(args)||Object.keys(args).length)throw Error("SANDBOX_DOMAIN_ACTION_ARGS_INVALID");
  const check=discoverNodeDomainChecks(repo,pkg).find(row=>row.action===action);
  if(!check?.configured)throw Error(`SANDBOX_DOMAIN_TEST_NOT_QUALIFIED:${check?.reason||"NOT_CONFIGURED"}`);
  return {command:process.execPath,args:["--test","--test-reporter=tap",...check.required_paths],label:check.command,...(check.zod_scope?{zod_scope:check.zod_scope,oracle_required_paths:[...check.required_paths,...check.zod_scope.required_config_paths]}:{}),...(check.sqlite_migration_scope?{sqlite_migration_scope:check.sqlite_migration_scope}:{})};
}
// Internal candidate-only addition; never a package lifecycle or arbitrary argv.
const GENERATED_NODE_TEST_ACTION="node.test.generated";
function generatedNodeTestCheck(repo,pkg,rel,{staged=false}={}){
  if(typeof rel!=="string"||!/\.[cm]?js$/.test(rel)||!pkg||!pkg.scripts||typeof pkg.scripts!=="object"||Array.isArray(pkg.scripts))return null;
  if(Object.keys(pkg.scripts).some(name=>!DOMAIN_SPECS.some(x=>x.script===name))||["dependencies","devDependencies","optionalDependencies","peerDependencies"].some(k=>Object.keys(pkg[k]||{}).length))return null;
  const checks=discoverNodeDomainChecks(repo,pkg);
  if(!checks.length||checks.some(c=>!c.configured||c.native_typescript_runtime))return null;
  const original=checks.find(c=>domainTestPath(c.domain,rel)&&c.required_paths.some(p=>path.posix.dirname(p)===path.posix.dirname(rel))&&!c.required_paths.includes(rel));
  if(!original||staged&&!regularUnlinked(fs.realpathSync(repo),rel))return null;
  // A mixed stdlib Python suite remains its own existing original action.
  // Bind its actual declared oracle files/config/initializers as unchanged
  // during every generated JS job; no dependency or interpreter authority
  // is inherited by this generated test.
  const python=require("./python-verification.js").discoverPythonChecks(repo);
  if(python.detected&&!python.check)return null;
  const pythonOraclePaths=python.check?(python.snapshot_required_paths??python.required_paths):[];
  // New test is not an original oracle; separate result and no automatic
  // implementation-refix authority from a candidate-authored assertion alone.
  return {action:GENERATED_NODE_TEST_ACTION,script:"generated-test:"+rel,domain:original.domain,check_type:"INTEGRATION",timeout_ms:120000,required_paths:[rel],args:{path:rel},command:"node --test --test-reporter=tap "+rel,test_origin:"GENERATED_CANDIDATE_TEST",...(pythonOraclePaths.length?{generated_python_oracle_paths:pythonOraclePaths}:{})};
}
function resolveGeneratedNodeTest(repo,args,pkg){
  if(!args||Object.keys(args).length!==1||typeof args.path!=="string")throw Error("SANDBOX_GENERATED_TEST_ARGS_INVALID");
  const check=generatedNodeTestCheck(repo,pkg,args.path,{staged:true});
  if(!check)throw Error("SANDBOX_GENERATED_TEST_NOT_QUALIFIED");
  return {command:process.execPath,args:["--test","--test-reporter=tap",args.path],label:check.command,...(check.generated_python_oracle_paths?{generated_python_oracle_paths:check.generated_python_oracle_paths}:{})};
}
// Existing package.test may use its existing loopback lane with a directly
// executable original declaration.  Unsupported package scripts remain the
// legacy process-only route, never this typed proof. npm lifecycle env differs.
function discoverFixedGenericNodeTest(repo,pkg){
  if(process.version!==NATIVE_TS_VERSION||!pkg||!pkg.scripts||typeof pkg.scripts!=="object"||Array.isArray(pkg.scripts)||Object.keys(pkg.scripts).length!==1)return null;
  if(["dependencies","devDependencies","optionalDependencies","peerDependencies"].some(k=>pkg[k]!==undefined&&(!pkg[k]||typeof pkg[k]!=="object"||Array.isArray(pkg[k])||Object.keys(pkg[k]).length)))return null;
  if(Object.keys(pkg).some(k=>!["name","version","description","private","license","type","scripts","dependencies","devDependencies","optionalDependencies","peerDependencies"].includes(k))||pkg.type!==undefined&&!["module","commonjs"].includes(pkg.type))return null;
  const script=pkg.scripts.test,match=typeof script==="string"&&script.length<=2048?/^node --test --test-reporter=tap (.+)$/.exec(script):null;
  if(!match)return null;
  const files=match[1].split(" "),root=fs.realpathSync(repo);
  if(!files.length||files.length>MAX_FILES||new Set(files).size!==files.length||files.some(p=>!/^tests?\/(?:[A-Za-z0-9_][A-Za-z0-9_-]*\/)?[A-Za-z0-9_][A-Za-z0-9_.-]*\.test\.[cm]?js$/.test(p)||!regularUnlinked(root,p))||!regularUnlinked(root,"package.json"))return null;
  const dirs=new Set([root]);for(const rel of files){let dir=path.dirname(path.join(root,rel));while(dir!==root){dirs.add(dir);dir=path.dirname(dir);}}
  const config=/^(?:\.npmrc|\.yarnrc(?:\.yml)?|\.pnpmfile\.[cm]?js|\.pnp(?:\.loader)?\.[cm]?js|pnpm-workspace\.yaml|(?:package-lock|npm-shrinkwrap)\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|(?:tsconfig(?:\.[^/]+)?|jsconfig)\.json|\.swcrc|babel\.config\.[^/]+|\.babelrc(?:\.[^/]+)?|(?:eslint|jest|vitest)\.config\.[^/]+)$/i;
  for(const dir of dirs){let handle;try{handle=fs.opendirSync(dir);let count=0,entry;while((entry=handle.readSync())!==null){if(++count>4096||config.test(entry.name))return null;}}catch{return null;}finally{handle?.closeSync();}}
  return {action:"package.test",script:"test",check_type:"UNIT",timeout_ms:240000,required_paths:files,command:script,generic_node_test:"ORIGINAL_DECLARED_NODE_ARGV"};
}
function fixedGenericNodeScope(check,source,staged){
  if(check?.generic_node_test!=="ORIGINAL_DECLARED_NODE_ARGV"||!Array.isArray(check.required_paths)||!source||!staged)return null;
  const entry=(manifest,rel)=>{const e=manifest.entries?.find(x=>x.type==="file"&&x.path===rel);return e&&/^[a-f0-9]{64}$/.test(e.sha256||"")&&Number.isSafeInteger(e.bytes)&&Number.isInteger(e.executable_mode)?{path:rel,sha256:e.sha256,bytes:e.bytes,executable_mode:e.executable_mode}:null};
  const original_test_files=check.required_paths.map(p=>entry(source,p)),staged_test_files=check.required_paths.map(p=>entry(staged,p)),original_package_file=entry(source,"package.json"),staged_package_file=entry(staged,"package.json");
  if(original_test_files.some(x=>!x)||staged_test_files.some(x=>!x)||!original_package_file||!staged_package_file||!/^[a-f0-9]{64}$/.test(source.digest||"")||!/^[a-f0-9]{64}$/.test(staged.digest||""))return null;
  return {execution_identity:"NODE24_DIRECT_DECLARED_ARGV",npm_lifecycle_environment:"NOT_REPRODUCED",command:check.command,source_manifest_digest:source.digest,staged_manifest_digest:staged.digest,original_package_file,staged_package_file,original_test_files,staged_test_files};
}
// Existing process-only fallback may run an exact plain Node test declaration
// through npm. Keep that execution and its lifecycle semantics; only observe
// a recognizable native TAP zero/all-skip report as negative-only evidence.
function discoverLegacyNodeTapCheck(repo,pkg){
 const scripts=pkg?.scripts,declared=scripts?.test;
 if(process.version!==NATIVE_TS_VERSION||typeof declared!=="string"||declared.length>2048||Object.hasOwn(scripts,"pretest")||Object.hasOwn(scripts,"posttest"))return null;
 const match=/^node --test(?: --test-reporter=tap)?(?: (.+))?$/.exec(declared);if(!match)return null;
 const files=match[1]?match[1].split(" "):[],root=fs.realpathSync(repo);
 if(files.length>MAX_FILES||new Set(files).size!==files.length||files.some(p=>!/^tests?\/(?:[A-Za-z0-9_][A-Za-z0-9_-]*\/)?[A-Za-z0-9_][A-Za-z0-9_.-]*\.test\.[cm]?js$/.test(p)||!regularUnlinked(root,p))||!regularUnlinked(root,"package.json"))return null;
 // No implicit project runner flags or npm shell/loader configuration.
 for(const rel of [".npmrc",".yarnrc",".pnpmfile.cjs",".pnp.cjs"])if(fs.existsSync(path.join(root,rel)))return null;
 return {declared_command:declared};
}
function nodeTapCounts(lines){
 if(lines[0]!=="TAP version 13")return null;
 const counts={};
 for(const field of ["tests","pass","fail","cancelled","skipped","todo"]){
   const rows=lines.filter(line=>line.startsWith(`# ${field} `));
   if(rows.length!==1||!new RegExp(`^# ${field} [0-9]+$`).test(rows[0]))return null;
   const n=Number(rows[0].slice(field.length+3));if(!Number.isSafeInteger(n))return null;counts[field]=n;
 }
 return counts.tests===counts.pass+counts.fail+counts.cancelled+counts.skipped+counts.todo?counts:null;
}
function legacyNodeTapNegative(result,scope){
 if(!scope||result?.command!=="npm run test"||result.pass!==true||result.code!==0||result.timed_out!==false||typeof result.stdout!=="string")return null;
 const lines=result.stdout.split(/\r?\n/),starts=lines.flatMap((line,i)=>line==="TAP version 13"?[i]:[]);
 if(starts.length!==1)return null;
 const prefix=lines.slice(0,starts[0]).filter(x=>x.trim());
 if(prefix.length!==2||!/^> (?:[^\r\n]+ )?test$/.test(prefix[0])||prefix[1]!=="> "+scope.declared_command)return null;
 const tap=lines.slice(starts[0]),counts=nodeTapCounts(tap);if(!counts)return null;
 const zero=counts.tests===0&&tap.includes("1..0"),allSkipped=counts.tests>0&&counts.skipped===counts.tests&&counts.pass===0&&counts.fail===0&&counts.cancelled===0&&counts.todo===0;
 if(!zero&&!allSkipped)return null;
 return {status:"NOT_VERIFIED",reason:zero?"LEGACY_NODE_TAP_ZERO_TESTS":"LEGACY_NODE_TAP_ALL_SKIPPED",authority:"NEGATIVE_ONLY_NOT_TYPED_ORACLE",declared_command:scope.declared_command,...counts};
}
// Parse the Node built-in TAP report only (no npm/shell lifecycle). Truncated,
// duplicate, empty, all-skip, todo and file-only process exits are not proof.
function domainTestReceipt(stdout,files){
  const fail=reason=>({status:"NOT_VERIFIED",reason});
  const raw=String(stdout??""),lines=raw.split(/\r?\n/);
  if(lines[0]!=="TAP version 13"||!Array.isArray(files)||!files.length)return fail("DOMAIN_TEST_REPORT_MISSING_OR_TRUNCATED");
  const counts=nodeTapCounts(lines);if(!counts)return fail("DOMAIN_TEST_REPORT_COUNTS_INVALID");
  const fileOnly=lines.flatMap(line=>{
    const match=/^\s*# Subtest: (.+)$/.exec(line);if(!match)return [];
    const name=match[1].replace(/\\/g,"/");return files.filter(file=>name===file||name.endsWith(`/${file}`));
  });
  // Native strip-only limitation is an unqualified runtime path, never
  // assertion repair. Preserve actual TAP counts and never pass it.
  if(fileOnly.length>0&&fileOnly.every(isNativeTypeScript)&&new Set(fileOnly).size===fileOnly.length&&counts.fail===fileOnly.length&&counts.cancelled===0&&counts.skipped===0&&counts.todo===0&&lines.some(l=>/^# SyntaxError \[ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX\]:/.test(l))&&lines.includes("# Node.js "+NATIVE_TS_VERSION))return {status:"NOT_CONFIGURED",...counts,reason:"NATIVE_TYPESCRIPT_STRIP_SYNTAX_UNSUPPORTED"};
  const completed=counts.tests>=files.length&&counts.pass===counts.tests&&counts.tests>0&&!fileOnly.length;
  return {status:completed?"COMPLETED":"FAIL",...counts,reason:completed?null:fileOnly.length?"DOMAIN_TEST_FILE_ONLY_EXIT":"DOMAIN_TEST_NOT_FULLY_EXECUTED"};
}
module.exports={qualifiedZodDomainScripts,discoverLegacyNodeTapCheck,legacyNodeTapNegative,discoverFixedGenericNodeTest,fixedGenericNodeScope,GENERATED_NODE_TEST_ACTION,GENERATED_NODE_TEST_MAX_FILES:MAX_FILES,generatedNodeTestCheck,resolveGeneratedNodeTest,DOMAIN_SPECS,specFor,domainTestPath,isNativeTypeScript,discoverNodeDomainChecks,resolveDomainAction,domainTestReceipt};
