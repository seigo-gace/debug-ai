"use strict";
// Whole pinned Bats upstream CLI, existing isolated verification owner only.
// One explicitly discovered file per action: an empty test file cannot hide
// behind a different passing suite. No caller shell text/flags, no network.
const fs=require("node:fs"),path=require("node:path");
const ACTION="shell.bats",COMMAND="/usr/local/lib/debugai-bats/bin/bats",MAX_FILES=32;
const FILE=/^tests\/shell\/[A-Za-z0-9_][A-Za-z0-9_.-]*\.bats$/;
function discoverShellBatsChecks(repo){
 const root=fs.realpathSync(repo),dir=path.join(root,"tests","shell");
 const unavailable=(detected,reason)=>({detected,reason,checks:[],execution:"NOT_EXECUTED"});
 try{
  const tests=fs.lstatSync(path.join(root,"tests"));if(tests.isSymbolicLink())return unavailable(true,"SHELL_BATS_SCOPE_NOT_QUALIFIED");if(!tests.isDirectory())return unavailable(false,"NO_ROOT_TESTS_DIRECTORY");
  const info=fs.lstatSync(dir);if(!info.isDirectory()||info.isSymbolicLink())return unavailable(true,"SHELL_BATS_SCOPE_NOT_QUALIFIED");
 }catch(e){if(e.code==="ENOENT")return unavailable(false,"NO_SHELL_BATS_DIRECTORY");throw e;}
 const entries=fs.readdirSync(dir,{withFileTypes:true});
 const files=entries.filter(e=>/\.bats$/i.test(e.name));
 // Refuse a linked/nested ambiguous oracle rather than silently omitting it.
 if(entries.some(e=>e.isSymbolicLink()||e.isDirectory())||!files.length||files.length>MAX_FILES||
    files.some(e=>!e.isFile()||!FILE.test("tests/shell/"+e.name)))return unavailable(true,"SHELL_BATS_SCOPE_NOT_QUALIFIED");
 const checks=files.map(e=>"tests/shell/"+e.name).sort().map(rel=>({action:ACTION,script:"shell:"+rel,check_type:"UNIT",timeout_ms:240000,
  required_paths:[rel],args:{path:rel},command:"bats --formatter tap "+rel,configured:true,execution:"NOT_EXECUTED"}));
 return {detected:true,reason:null,checks,execution:"NOT_EXECUTED",coverage:"BOUNDED_ROOT_TESTS_SHELL_BATS_CONVENTION"};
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
module.exports={ACTION,COMMAND,discoverShellBatsChecks,resolveShellBats,shellBatsReceipt};
