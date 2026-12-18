"use strict";

const crypto=require("node:crypto");
const fs=require("node:fs");
const path=require("node:path");
const cp=require("node:child_process");

const MAX_PATHS=16;
const MAX_OUTPUT=24000;
const MAX_PATTERN=1000;
const DEFAULT_TIMEOUT_MS=120000;
const FIXED_TOOL_ROOT=process.env.DEBUGAI_STATIC_TOOL_ROOT||"/app";

function sha256(value){return crypto.createHash("sha256").update(value).digest("hex");}
function normalizePath(value){
  const rel=String(value||"").replace(/\\/g,"/").replace(/^\.\//,"");
  if(!rel||path.posix.isAbsolute(rel)||rel.split("/").includes("..")||rel.startsWith(".git/"))throw new Error("STATIC_ANALYSIS_PATH_INVALID");
  return rel;
}
function sourceRefs(repo,paths){
  return paths.map(rel=>{
    const full=path.resolve(repo,...rel.split("/")),root=path.resolve(repo),prefix=root.endsWith(path.sep)?root:root+path.sep;
    if(full!==root&&!full.startsWith(prefix))throw new Error("STATIC_ANALYSIS_PATH_ESCAPE");
    const stat=fs.statSync(full);if(!stat.isFile())throw new Error("STATIC_ANALYSIS_TARGET_NOT_FILE");
    const bytes=fs.readFileSync(full);return{path:rel,sha256:sha256(bytes),size:bytes.length};
  });
}
function analyzerSpec(name,{language=null,pattern=null}={}){
  const analyzer=String(name||"").toLowerCase();
  if(analyzer==="eslint")return{analyzer,language:"javascript",binary:"node_modules/.bin/eslint",args:["--no-config-lookup","--format","json","--rule","no-undef:error"]};
  if(analyzer==="ruff")return{analyzer,language:"python",binary:"/usr/local/bin/ruff",args:["check","--isolated","--output-format","json"]};
  if(analyzer==="pyright")return{analyzer,language:"python",binary:"node_modules/.bin/pyright",args:["--outputjson"]};
  if(analyzer==="ast-grep"){
    const lang=String(language||"").toLowerCase();
    if(!["javascript","typescript","python"].includes(lang))throw new Error("STATIC_ANALYSIS_AST_LANGUAGE_REQUIRED");
    const sourcePattern=String(pattern||"").trim();
    if(!sourcePattern||sourcePattern.length>MAX_PATTERN)throw new Error("STATIC_ANALYSIS_AST_PATTERN_REQUIRED");
    return{analyzer,language:lang,binary:"node_modules/.bin/ast-grep",args:["--lang",lang,"--pattern",sourcePattern]};
  }
  throw new Error("STATIC_ANALYSIS_ANALYZER_UNSUPPORTED");
}
function resolveExecutable(repo,binary){
  if(path.isAbsolute(binary))return binary;
  const fixed=path.join(FIXED_TOOL_ROOT,binary);
  return fs.existsSync(fixed)?fixed:path.join(repo,binary);
}
function runCommand(repo,binary,args,timeoutMs){
  const executable=resolveExecutable(repo,binary);
  if(!fs.existsSync(executable))throw Object.assign(new Error("STATIC_ANALYSIS_TOOL_NOT_CONFIGURED"),{code:"STATIC_ANALYSIS_TOOL_NOT_CONFIGURED"});
  const env={PATH:"/usr/local/bin:/usr/bin:/bin",LANG:"C.UTF-8",LC_ALL:"C.UTF-8",NO_COLOR:"1"};
  const out=cp.spawnSync(executable,args,{cwd:repo,env,encoding:"utf8",timeout:timeoutMs,maxBuffer:MAX_OUTPUT*4,windowsHide:true});
  const stdout=String(out.stdout||"").slice(0,MAX_OUTPUT),stderr=String(out.stderr||"").slice(0,MAX_OUTPUT);
  return{stdout,stderr,exit_code:Number.isInteger(out.status)?out.status:null,signal:out.signal||null,timed_out:Boolean(out.error?.code==="ETIMEDOUT"),error:out.error?String(out.error.message||out.error):null};
}
function runStaticAnalysis({repo,analyzer,paths,language,pattern,timeoutMs=DEFAULT_TIMEOUT_MS}={}){
  const root=path.resolve(String(repo||""));
  if(!fs.existsSync(root))throw new Error("STATIC_ANALYSIS_REPO_NOT_FOUND");
  const selected=[...new Set((Array.isArray(paths)?paths:[paths]).filter(Boolean).map(normalizePath))];
  if(!selected.length||selected.length>MAX_PATHS)throw new Error("STATIC_ANALYSIS_PATH_COUNT_INVALID");
  const spec=analyzerSpec(analyzer,{language,pattern});
  const refs=sourceRefs(root,selected);
  if(spec.language==="javascript"&&!selected.every(x=>/\.(?:[cm]?[jt]sx?)$/i.test(x)))throw new Error("STATIC_ANALYSIS_LANGUAGE_PATH_MISMATCH");
  if(spec.language==="python"&&!selected.every(x=>/\.py$/i.test(x)))throw new Error("STATIC_ANALYSIS_LANGUAGE_PATH_MISMATCH");
  const args=[...spec.args,...selected];
  const executable=resolveExecutable(root,spec.binary);
  const version=runCommand(root,executable,["--version"],Math.min(15000,timeoutMs));
  const result=runCommand(root,spec.binary,args,timeoutMs);
  const after=sourceRefs(root,selected);
  const mutated=refs.some((before,i)=>before.sha256!==after[i].sha256||before.size!==after[i].size);
  if(mutated)throw new Error("STATIC_ANALYSIS_SOURCE_MUTATED");
  return{schema:"debugai.static-analysis/v1",analyzer:spec.analyzer,language:spec.language,paths:selected,source_refs:refs,source_post_refs:after,command:[spec.binary,...args],version:{stdout:version.stdout,stderr:version.stderr,exit_code:version.exit_code},status:result.timed_out?"TIMEOUT":result.exit_code===0?"PASS":"FINDINGS",exit_code:result.exit_code,signal:result.signal,timed_out:result.timed_out,stdout:result.stdout,stderr:result.stderr,error:result.error,read_only:true,mutation_detected:false,limits:{max_paths:MAX_PATHS,max_output_chars:MAX_OUTPUT,timeout_ms:timeoutMs}};
}
module.exports={MAX_PATHS,MAX_OUTPUT,runStaticAnalysis,normalizePath,analyzerSpec,resolveExecutable};
