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
const specFor=action=>DOMAIN_SPECS.find(x=>x.action===action);
function regularUnlinked(root,rel){
  let name=root;
  try{const parts=rel.split("/");for(let i=0;i<parts.length;i++){
    name=path.join(name,parts[i]);const stat=fs.lstatSync(name);
    if(stat.isSymbolicLink()||(i===parts.length-1?!stat.isFile():!stat.isDirectory()))return false;
  }return true;}catch{return false;}
}
function discoverNodeDomainChecks(repo,pkg){
  if(!pkg)return [];
  const scripts=pkg.scripts&&typeof pkg.scripts==="object"&&!Array.isArray(pkg.scripts)?pkg.scripts:{};
  const hasDependencies=["dependencies","devDependencies","optionalDependencies","peerDependencies"].some(key=>Object.keys(pkg[key]||{}).length>0);
  const root=fs.realpathSync(repo),out=[];
  for(const spec of DOMAIN_SPECS){
    if(!Object.hasOwn(scripts,spec.script))continue;
    const declared=scripts[spec.script];
    const pending=(reason)=>out.push({...spec,configured:false,execution:"NOT_EXECUTED",reason,required_paths:[]});
    if(hasDependencies){pending("DEPENDENCY_QUALIFICATION_REQUIRED");continue;}
    if(typeof declared!=="string"||declared.length>2048){pending("DOMAIN_TEST_COMMAND_NOT_QUALIFIED");continue;}
    const match=/^node --test (.+)$/.exec(declared);
    const files=match?match[1].split(" "):[];
    const safe=new RegExp(`^tests?/${spec.domain}/[A-Za-z0-9_][A-Za-z0-9_.-]*\\.test\\.[cm]?js$`);
    if(!files.length||files.length>MAX_FILES||new Set(files).size!==files.length||files.some(file=>!safe.test(file))){pending("DOMAIN_TEST_COMMAND_NOT_QUALIFIED");continue;}
    if(files.some(file=>!regularUnlinked(root,file))){pending("DOMAIN_TEST_PATH_NOT_QUALIFIED");continue;}
    out.push({...spec,configured:true,execution:"NOT_EXECUTED",reason:null,required_paths:files,
      command:`node --test --test-reporter=tap ${files.join(" ")}`});
  }
  return out;
}
function resolveDomainAction(repo,action,args,pkg){
  if(!specFor(action)||!args||typeof args!=="object"||Array.isArray(args)||Object.keys(args).length)throw Error("SANDBOX_DOMAIN_ACTION_ARGS_INVALID");
  const check=discoverNodeDomainChecks(repo,pkg).find(row=>row.action===action);
  if(!check?.configured)throw Error(`SANDBOX_DOMAIN_TEST_NOT_QUALIFIED:${check?.reason||"NOT_CONFIGURED"}`);
  return {command:process.execPath,args:["--test","--test-reporter=tap",...check.required_paths],label:check.command};
}
// Parse the Node built-in TAP report only (no npm/shell lifecycle). Truncated,
// duplicate, empty, all-skip, todo and file-only process exits are not proof.
function domainTestReceipt(stdout,files){
  const fail=reason=>({status:"NOT_VERIFIED",reason});
  const raw=String(stdout??""),lines=raw.split(/\r?\n/);
  if(lines[0]!=="TAP version 13"||!Array.isArray(files)||!files.length)return fail("DOMAIN_TEST_REPORT_MISSING_OR_TRUNCATED");
  const counts={};
  for(const field of ["tests","pass","fail","cancelled","skipped","todo"]){
    const rows=lines.filter(line=>line.startsWith(`# ${field} `));
    if(rows.length!==1||!new RegExp(`^# ${field} [0-9]+$`).test(rows[0]))return fail("DOMAIN_TEST_REPORT_COUNTS_INVALID");
    const n=Number(rows[0].slice(field.length+3));if(!Number.isSafeInteger(n))return fail("DOMAIN_TEST_REPORT_COUNTS_INVALID");counts[field]=n;
  }
  if(counts.tests!==counts.pass+counts.fail+counts.cancelled+counts.skipped+counts.todo)return fail("DOMAIN_TEST_REPORT_COUNTS_INVALID");
  const fileOnly=lines.some(line=>{
    const match=/^\s*# Subtest: (.+)$/.exec(line);if(!match)return false;
    const name=match[1].replace(/\\/g,"/");return files.some(file=>name===file||name.endsWith(`/${file}`));
  });
  const completed=counts.tests>=files.length&&counts.pass===counts.tests&&counts.tests>0&&!fileOnly;
  return {status:completed?"COMPLETED":"FAIL",...counts,reason:completed?null:fileOnly?"DOMAIN_TEST_FILE_ONLY_EXIT":"DOMAIN_TEST_NOT_FULLY_EXECUTED"};
}
module.exports={DOMAIN_SPECS,specFor,discoverNodeDomainChecks,resolveDomainAction,domainTestReceipt};
