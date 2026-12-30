"use strict";
const cp=require("node:child_process");
const path=require("node:path");
const fs=require("node:fs");
const crypto=require("node:crypto");
const {TextDecoder}=require("node:util");
const MAX_SCAN_OUTPUT=16*1024*1024;
function scanNpmLockfile({command,dbPath,spawnSync},target,{timeoutMs=120000}={}){
  if(typeof command!=="string"||!path.isAbsolute(command)||typeof dbPath!=="string"||!path.isAbsolute(dbPath))throw Error("OSV_ASSETS_NOT_CONFIGURED");
  if(typeof target!=="string"||!path.isAbsolute(target)||path.basename(target)!=="package-lock.json"||!fs.existsSync(target)||fs.realpathSync(target)!==target||!fs.lstatSync(target).isFile())throw Error("OSV_LOCKFILE_NOT_ADMITTED");
  if(!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>120000)throw Error("OSV_TIMEOUT_INVALID");
  const cwd=path.dirname(target);
  // v2.4.0: --offline disables all network access; DB location is an
  // environment variable, not the former --local-db flag. Do not inherit
  // proxy credentials, Git config, HOME or arbitrary scanner configuration.
  const env={PATH:"/usr/bin:/bin",LC_ALL:"C.UTF-8",LANG:"C.UTF-8",HOME:cwd,XDG_CONFIG_HOME:cwd,OSV_SCANNER_LOCAL_DB_CACHE_DIRECTORY:dbPath};
  const r=spawnSync(command,["scan","source","--offline","--format","json","-L",target],{cwd,env,encoding:"buffer",timeout:timeoutMs,maxBuffer:MAX_SCAN_OUTPUT,shell:false,windowsHide:true});
  if(!r||r.error||r.signal)throw Error(r?.error?.code==="ETIMEDOUT"?"OSV_SCAN_TIMEOUT":r?.error?.code==="ENOENT"?"OSV_SCANNER_UNAVAILABLE":"OSV_EXEC_FAILED");
  if(r.status!==0&&r.status!==1)throw Error("OSV_SCAN_FAILED");
  let result;
  try{if(!Buffer.isBuffer(r.stdout)||r.stdout.length>MAX_SCAN_OUTPUT)throw Error("bounded");result=JSON.parse(new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(r.stdout));}
  catch{throw Error("OSV_INVALID_JSON");}
  if(!result||Array.isArray(result)||typeof result!=="object"||!Array.isArray(result.results))throw Error("OSV_INVALID_RESULT");
  // The caller supplies one exact private npm lockfile and owns a before/
  // after digest. Reject outputs referring to another source or ecosystem.
  let findings=0;
  for(const row of result.results){
    if(!row||row.source?.type!=="lockfile"||typeof row.source.path!=="string"||path.resolve(cwd,row.source.path)!==target||!Array.isArray(row.packages))throw Error("OSV_INVALID_RESULT");
    for(const pkg of row.packages){
      if(!pkg||pkg.package?.ecosystem!=="npm"||typeof pkg.package.name!=="string"||typeof pkg.package.version!=="string"||!pkg.package.version||pkg.package.commit||Object.hasOwn(pkg,"vulnerabilities")&&!Array.isArray(pkg.vulnerabilities))throw Error("OSV_INVALID_RESULT");
      // Upstream v2.4.0 PackageVulns uses json:\"vulnerabilities,omitempty\".
      // An omitted list for a concrete npm version is an empty list; explicit
      // null, unversioned dependencies and unexplained Git identities fail.
      if(!Object.hasOwn(pkg,"vulnerabilities"))pkg.vulnerabilities=[];
      for(const v of pkg.vulnerabilities){if(!v||typeof v.id!=="string"||!v.id)throw Error("OSV_INVALID_RESULT");findings++;}
    }
  }
  if((findings>0)!==(r.status===1))throw Error("OSV_RESULT_EXIT_MISMATCH");
  return {exit_code:r.status,vulnerable:r.status===1,result,raw_result_sha256:crypto.createHash("sha256").update(r.stdout).digest("hex")};
}
function createOsvAdapter({command=process.env.DEBUG_AI_OSV_SCANNER||"osv-scanner",dbPath=process.env.DEBUG_AI_OSV_DB,spawnSync=cp.spawnSync}={}){
  return {
    scanLockfile(target,options){return scanNpmLockfile({command,dbPath,spawnSync},target,options);},
    // Preserve the historical public API for callers not adopting the exact
    // lockfile contract. The current static.analysis route uses only scanLockfile.
    scan(target){if(!dbPath)throw new Error("OSV_DB_REQUIRED");const r=spawnSync(command,["scan","--offline","--local-db",dbPath,"--format","json",target],{encoding:"utf8",timeout:120000});if(r.error)throw new Error("OSV_EXEC_FAILED");if(r.status!==0&&r.status!==1)throw new Error("OSV_SCAN_FAILED");let result;try{result=JSON.parse(r.stdout||"{}")}catch{throw new Error("OSV_INVALID_JSON")}return {exit_code:r.status,vulnerable:r.status===1,result};}
  };
}
module.exports={createOsvAdapter};
