"use strict";
// Whole pinned Bats upstream CLI, existing isolated verification owner only.
// One explicitly discovered file per action: an empty test file cannot hide
// behind a different passing suite. No caller shell text/flags, no network.
const fs=require("node:fs"),path=require("node:path");
const ACTION="shell.bats",COMMAND="/usr/local/lib/debugai-bats/bin/bats",MAX_FILES=32;
const FILE=/^(?:test|tests|tests\/shell)\/[A-Za-z0-9_][A-Za-z0-9_.-]*\.bats$/;
const ROOTS=["test","tests","tests/shell"],MAX_DISCOVERY_ENTRIES=4096,MAX_DISCOVERY_DEPTH=8;
const EXCLUDED_DIRS=new Set([".git","node_modules","dist","build","coverage",".next",".cache","runtime","secrets"]);
function discoverShellBatsChecks(repo){
 const root=fs.realpathSync(repo),files=[];let scanned=0,hasShellDir=false,ambiguous=false,unsupported=false,incomplete=false;
 const unavailable=(detected,reason)=>({detected,reason,checks:[],execution:"NOT_EXECUTED"});
 function visit(rel,depth){
  const full=path.join(root,rel);
  let st;try{st=fs.lstatSync(full);}catch(e){if(e.code==="ENOENT")return;throw e;}
  // The original dedicated shell directory is a strict oracle scope.
  const dedicated=rel==="tests/shell";
  if(dedicated)hasShellDir=true;
  if(st.isSymbolicLink()||!st.isDirectory()){
   if(dedicated||st.isSymbolicLink()&&ROOTS.includes(rel))unsupported=true;
   return;
  }
  if(depth>MAX_DISCOVERY_DEPTH||fs.realpathSync(full)!==full){incomplete=true;return;}
  const entries=fs.readdirSync(full,{withFileTypes:true});
  if((scanned+=entries.length)>MAX_DISCOVERY_ENTRIES){incomplete=true;return;}
  for(const entry of entries){
   const child=rel+"/"+entry.name;
   if(/\.bats$/i.test(entry.name)){
    if(!entry.isFile()||entry.isSymbolicLink()||!FILE.test(child))unsupported=true;
    else files.push(child);
   }else if(entry.isSymbolicLink()){
    // Never follow aliases. Other frameworks' standalone symlinks need not
    // create a shell obligation, but a discovered shell suite is ambiguous.
    ambiguous=true;if(dedicated||child==="tests/shell")unsupported=true;
   }else if(entry.isDirectory()){
    if(dedicated){unsupported=true;continue;}
    if(EXCLUDED_DIRS.has(entry.name))continue;
    // Detection only under conventional test roots. An unsupported nested
    // .bats file is never executed or silently omitted beside a passing file.
    visit(child,depth+1);
   }else if(child==="tests/shell")unsupported=true;
  }
 }
 // Visit the two conventional roots; tests/shell is reached exactly once.
 visit("test",0);visit("tests",0);
 if(unsupported||incomplete||ambiguous&&(files.length||hasShellDir)||hasShellDir&&!files.some(f=>f.startsWith("tests/shell/"))||files.length>MAX_FILES)return unavailable(true,"SHELL_BATS_SCOPE_NOT_QUALIFIED");
 if(!files.length)return unavailable(false,"NO_BOUNDED_SHELL_BATS_FILES");
 const checks=files.sort().map(rel=>({action:ACTION,script:"shell:"+rel,check_type:"UNIT",timeout_ms:240000,
  required_paths:[rel],args:{path:rel},command:"bats --formatter tap "+rel,configured:true,execution:"NOT_EXECUTED"}));
 return {detected:true,reason:null,checks,execution:"NOT_EXECUTED",coverage:"BOUNDED_DIRECT_TEST_ROOTS_BATS_CONVENTION"};
}
function resolveShellBats(repo,args){
 if(!args||typeof args!=="object"||Array.isArray(args)||Object.keys(args).length!==1||typeof args.path!=="string"||!FILE.test(args.path))throw Error("SANDBOX_SHELL_BATS_ARGS_INVALID");
 const spec=discoverShellBatsChecks(repo).checks.find(x=>x.args.path===args.path);
 if(!spec)throw Error("SANDBOX_SHELL_BATS_SCOPE_NOT_QUALIFIED");
 return {command:COMMAND,args:["--formatter","tap",spec.args.path],label:spec.command};
}
function shellBatsReceipt(stdout){
 // Native Bats TAP formatter begins with positive plan and emits one
 // indexed terminal line per executed test. Empty, duplicate, skipped,
 // TODO, truncated or out-of-order reports may not pass.
 const raw=String(stdout??""),lines=raw.split(/\r?\n/),fail=reason=>({status:"NOT_VERIFIED",reason});
 const plan=/^1\.\.([0-9]+)$/.exec(lines[0]||"");
 if(!plan)return fail("SHELL_BATS_PLAN_MISSING_OR_TRUNCATED");
 const count=Number(plan[1]);if(!Number.isSafeInteger(count)||count<1||count>10000)return fail("SHELL_BATS_PLAN_INVALID");
 let executed=0,passed=0,skipped=0,failed=0;
 for(const line of lines.slice(1)){
  if(/^(?:1\.\.|Bail out!)/i.test(line))return fail("SHELL_BATS_REPORT_AMBIGUOUS");
  const row=/^(not ok|ok) ([0-9]+)(?: |$)(.*)$/.exec(line);if(!row){if(/^(?:not ok|ok)(?:\s|$)/.test(line))return fail("SHELL_BATS_REPORT_INVALID");continue;}
  if(Number(row[2])!==executed+1)return fail("SHELL_BATS_REPORT_ORDER_INVALID");executed++;
  if(/#[ \t]*(?:skip|todo)(?:[ \t]|$)/i.test(row[3]))skipped++;
  else if(row[1]==="ok")passed++;else failed++;
 }
 if(executed!==count)return fail("SHELL_BATS_REPORT_TRUNCATED");
 const complete=passed===count&&skipped===0&&failed===0;
 return {status:complete?"COMPLETED":"FAIL",planned:count,executed,passed,skipped,failed,reason:complete?null:"SHELL_BATS_NOT_FULLY_EXECUTED"};
}
module.exports={ACTION,COMMAND,FILE,discoverShellBatsChecks,resolveShellBats,shellBatsReceipt};
