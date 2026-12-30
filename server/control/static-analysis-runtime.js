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
// Existing static.analysis analyzer. Only a single real npm lockfile can be
// submitted; the scanner receives a private immutable copy, never a repo path.
const OSV_ASSET_SCHEMA="debugai.osv-offline-assets/v1",OSV_DB_REL="osv-scanner/npm/all.zip";
const osvHashCache=new Map();
function boundAsset(file,expected){
  const s=fs.lstatSync(file,{bigint:true});
  if(!s.isFile()||s.isSymbolicLink()||fs.realpathSync(file)!==file||
    !expected||!Number.isSafeInteger(expected.bytes)||BigInt(expected.bytes)!==s.size||
    !/^[a-f0-9]{64}$/.test(expected.sha256||""))throw Error("OSV_ASSET_BINDING_INVALID");
  const key=[s.dev,s.ino,s.size,s.mtimeNs,s.ctimeNs,expected.sha256].join(":");
  if(osvHashCache.get(file)!==key){
    const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
    try{const h=crypto.createHash("sha256"),buf=Buffer.alloc(1024*1024);
      for(let n;(n=fs.readSync(fd,buf,0,buf.length,null))>0;)h.update(buf.subarray(0,n));
      if(h.digest("hex")!==expected.sha256)throw Error("OSV_ASSET_HASH_MISMATCH");
    }finally{fs.closeSync(fd);}
    if(osvHashCache.size>=4)osvHashCache.clear();osvHashCache.set(file,key);
  }
  const a=fs.lstatSync(file,{bigint:true});
  if([a.dev,a.ino,a.size,a.mtimeNs,a.ctimeNs,expected.sha256].join(":")!==key)throw Error("OSV_ASSET_CHANGED");
  return key;
}
function npmLockfileBytes(root,rel){
  if(typeof rel!=="string"||path.posix.basename(rel)!=="package-lock.json"||
    rel.split("/").some(x=>!x||x==="."||x===".."||x.toLowerCase()===".env"||x.toLowerCase().startsWith(".env.")||[".git",".codex",".worktrees",".verification",".debugai-input","secrets","runtime","node_modules"].includes(x.toLowerCase()))||
    !/^[A-Za-z0-9._/-]+$/.test(rel))throw Error("OSV_LOCKFILE_NOT_ADMITTED");
  const realRoot=fs.realpathSync(root),file=path.join(realRoot,rel);
  if(!file.startsWith(realRoot+path.sep)||fs.realpathSync(file)!==file)throw Error("OSV_LOCKFILE_NOT_ADMITTED");
  const st=fs.lstatSync(file);if(!st.isFile()||st.size>16*1024*1024)throw Error("OSV_LOCKFILE_NOT_ADMITTED");
  const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
  try{const a=fs.fstatSync(fd);if(a.dev!==st.dev||a.ino!==st.ino||a.size!==st.size)throw Error("OSV_LOCKFILE_CHANGED");
    const b=fs.readFileSync(fd);const z=fs.fstatSync(fd);
    if(z.size!==a.size||z.mtimeMs!==a.mtimeMs||z.ctimeMs!==a.ctimeMs||b.length!==a.size)throw Error("OSV_LOCKFILE_CHANGED");return b;
  }finally{fs.closeSync(fd);}
}
function runOsvStaticAnalysis(root,selected,timeoutMs){
  if(selected.length!==1)throw Error("OSV_EXACT_LOCKFILE_REQUIRED");
  const command=process.env.DEBUG_AI_OSV_SCANNER,dbPath=process.env.DEBUG_AI_OSV_DB;
  if(!command||!dbPath||!path.isAbsolute(command)||!path.isAbsolute(dbPath))throw Error("OSV_ASSETS_NOT_CONFIGURED");
  const manifestPath=path.join(dbPath,"osv-offline-assets.json"),manifestStat=fs.lstatSync(manifestPath);
  if(!manifestStat.isFile()||manifestStat.size>8192||fs.realpathSync(manifestPath)!==manifestPath)throw Error("OSV_ASSET_MANIFEST_INVALID");
  const manifestBytes=fs.readFileSync(manifestPath),manifest=JSON.parse(manifestBytes);
  if(manifest.schema!==OSV_ASSET_SCHEMA||manifest.scanner?.version!=="2.4.0"||manifest.database?.ecosystem!=="npm"||
    manifest.database?.relative_path!==OSV_DB_REL||typeof manifest.database.generation!=="string"||!/^[0-9]+$/.test(manifest.database.generation))throw Error("OSV_ASSET_MANIFEST_INVALID");
  const db=path.join(dbPath,OSV_DB_REL),scannerKey=boundAsset(command,manifest.scanner),dbKey=boundAsset(db,manifest.database);
  const rel=selected[0],bytes=npmLockfileBytes(root,rel),before={path:rel,sha256:sha256(bytes),size:bytes.length};
  const dir=fs.mkdtempSync(path.join(require("node:os").tmpdir(),"debugai-osv-lockfile-"));let scan;
  try{
    const lock=path.join(dir,"package-lock.json");fs.writeFileSync(lock,bytes,{mode:0o400,flag:"wx"});
    scan=require("../adapters/osv.js").createOsvAdapter({command,dbPath}).scanLockfile(lock,{timeoutMs});
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
  const afterBytes=npmLockfileBytes(root,rel),after={path:rel,sha256:sha256(afterBytes),size:afterBytes.length};
  if(before.sha256!==after.sha256||sha256(fs.readFileSync(manifestPath))!==sha256(manifestBytes)||
     boundAsset(command,manifest.scanner)!==scannerKey||boundAsset(db,manifest.database)!==dbKey)throw Error("OSV_SOURCE_OR_ASSET_CHANGED");
  let total=0;const findings=[];
  for(const row of scan.result.results){if(!Array.isArray(row.packages))throw Error("OSV_INVALID_RESULT");
    for(const pkg of row.packages){if(!pkg.package||!Array.isArray(pkg.vulnerabilities))throw Error("OSV_INVALID_RESULT");
      for(const v of pkg.vulnerabilities){if(typeof v.id!=="string"||!v.id)throw Error("OSV_INVALID_RESULT");total++;
        if(findings.length<50)findings.push({package:String(pkg.package.name||"").slice(0,256),version:String(pkg.package.version||"").slice(0,100),id:v.id.slice(0,160)});}
    }
  }
  if((total>0)!==scan.vulnerable)throw Error("OSV_RESULT_EXIT_MISMATCH");
  const report={scope:"EXACT_NPM_LOCKFILE_AND_BOUND_OFFLINE_DATABASE_ONLY",lockfile:before,scanner_sha256:manifest.scanner.sha256,database_sha256:manifest.database.sha256,database_generation:manifest.database.generation,result_sha256:sha256(JSON.stringify(scan.result)),raw_result_sha256:scan.raw_result_sha256,finding_count:total,findings,findings_truncated:total>findings.length,whole_repository_clean_claim:false};
  return{schema:"debugai.static-analysis/v1",analyzer:"osv",language:"npm",paths:selected,source_refs:[before],source_post_refs:[after],command:[command,"scan","source","--offline","--format","json","-L","<immutable lockfile copy>"],version:{source:"BOUND_ASSET_MANIFEST",scanner_version:manifest.scanner.version,scanner_sha256:manifest.scanner.sha256},status:scan.vulnerable?"FINDINGS":"PASS",exit_code:scan.exit_code,signal:null,timed_out:false,stdout:JSON.stringify(report),stderr:"",error:null,read_only:true,mutation_detected:false,limits:{max_paths:1,max_findings:50,timeout_ms:timeoutMs}};
}

function runStaticAnalysis({repo,analyzer,paths,language,pattern,timeoutMs=DEFAULT_TIMEOUT_MS}={}){
  const root=path.resolve(String(repo||""));
  if(!fs.existsSync(root))throw new Error("STATIC_ANALYSIS_REPO_NOT_FOUND");
  const selected=[...new Set((Array.isArray(paths)?paths:[paths]).filter(Boolean).map(normalizePath))];
  if(!selected.length||selected.length>MAX_PATHS)throw new Error("STATIC_ANALYSIS_PATH_COUNT_INVALID");
  if(String(analyzer||"").toLowerCase()==="osv"){if(language!==undefined&&language!=="npm"||pattern!==undefined)throw Error("OSV_ANALYZER_ARGUMENTS_INVALID");return runOsvStaticAnalysis(root,selected,timeoutMs);}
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

