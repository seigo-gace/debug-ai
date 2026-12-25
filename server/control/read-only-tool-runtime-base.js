"use strict";
const fs=require("node:fs");
const path=require("node:path");
const crypto=require("node:crypto");
const {RepoPolicy}=require("../repo-policy.js");
const {TypeScript7LspClient,exactSymbolAt}=require("../adapters/typescript-lsp.js");
const {scrub}=require("../runtime-evidence.js");
const {extractSpecifiers}=require("../../orchestrator/context-core.js");
const {getRoleContract}=require("./role-contracts.js");
const {getSkill}=require("./skill-registry.js");
const {assertToolAdmission}=require("./tool-risk.js");
const {makeEvidenceRecord,assertEvidenceRecord}=require("./evidence-registry.js");
const {makeEvidenceProjection}=require("./evidence-projection.js");
const {PARENT_OWNED_SOURCE_ROOTS,isParentOwnedSourcePath}=require("../../orchestrator/source-scope.js");

const SEARCH_EXT=/\.(?:[cm]?[jt]sx?|json|md|py|go|rs|java|kt|kts|cs|cpp|cc|c|h|hpp|rb|php|swift|vue|svelte|toml|ya?ml|css|scss|html)$/i;
const TS_JS_EXT=/\.(?:[cm]?[jt]sx?)$/i;
const SKIP_DIRS=new Set([".git","node_modules","dist","build","coverage",".next",".cache","runtime"]);
const {readPublicGitHubSource,matchesPublicGitHubSource}=require("../adapters/public-github-source.js");
const AVAILABLE_TOOLS=Object.freeze(["source.read","source.search","symbol.lookup","dependency.map","source.structure","test.inventory","evidence.read","knowledge.search","authority.search","authority.github.read"]);
const EVIDENCE_CONTEXT=Symbol("debugai.evidence-read-context");

function sha256(v){return crypto.createHash("sha256").update(v).digest("hex");}
function stableStringify(value){
  if(value===undefined)return '"__DEBUGAI_UNDEFINED__"';
  if(value===null||typeof value!=="object")return JSON.stringify(value);
  if(Array.isArray(value))return`[${value.map(stableStringify).join(",")}]`;
  return`{${Object.keys(value).sort().map(key=>`${JSON.stringify(key)}:${stableStringify(value[key])}`).join(",")}}`;
}
function normalizeRel(value){
  const rel=String(value||"").replace(/\\/g,"/").replace(/^\.\//,"");
  if(!rel||path.posix.isAbsolute(rel)||/^[A-Za-z]:\//.test(rel)||rel.split("/").includes(".."))throw new Error("READ_PATH_INVALID");
  return rel;
}
function blockedReadPath(rel){
  const normalized=normalizeRel(rel);if(isParentOwnedSourcePath(normalized))return true;
  const p=normalized.toLowerCase();
  return p===".git"||p.startsWith(".git/")||p.includes("/.git/")||p==="secrets"||p.startsWith("secrets/")||p.includes("/secrets/")||/(^|\/)\.env($|\.)/.test(p)||/\.(pem|key|p12|pfx)$/.test(p);
}
function resolveSafeFile(repo,rel){
  const safe=normalizeRel(rel);if(blockedReadPath(safe))throw new Error(`READ_PROTECTED_PATH:${safe}`);
  const root=fs.realpathSync(repo);const full=path.resolve(root,safe);const prefix=root.endsWith(path.sep)?root:root+path.sep;
  if(full!==root&&!full.startsWith(prefix))throw new Error(`READ_PATH_ESCAPE:${safe}`);
  if(!fs.existsSync(full))throw new Error(`READ_FILE_NOT_FOUND:${safe}`);
  const real=fs.realpathSync(full);if(real!==root&&!real.startsWith(prefix))throw new Error(`READ_SYMLINK_ESCAPE:${safe}`);
  const realRel=path.relative(root,real).replace(/\\/g,"/");
  if(blockedReadPath(realRel))throw new Error(`READ_PROTECTED_PATH:${safe}`);
  const st=fs.statSync(real);if(!st.isFile())throw new Error(`READ_NOT_FILE:${safe}`);
  return {safe,full:real,st};
}
function readText(repo,rel,{maxChars=12000,offsetChars=null}={}){
  const {safe,full,st}=resolveSafeFile(repo,rel);if(st.size>1024*1024)throw new Error(`READ_FILE_TOO_LARGE:${safe}`);
  const raw=fs.readFileSync(full);if(raw.includes(0))throw new Error(`READ_BINARY_FILE:${safe}`);
  const text=raw.toString("utf8");
  if(offsetChars===null)return {path:safe,sha256:sha256(raw),size:raw.length,content:text.slice(0,maxChars),truncated:text.length>maxChars};
  if(!Number.isSafeInteger(offsetChars)||offsetChars<0||offsetChars>text.length)throw new Error("READ_SOURCE_OFFSET_INVALID");
  const end=Math.min(text.length,offsetChars+maxChars);
  return {path:safe,sha256:sha256(raw),size:raw.length,content:text.slice(offsetChars,end),truncated:offsetChars>0||end<text.length,offset_chars:offsetChars,next_offset_chars:end<text.length?end:null,source_length_chars:text.length};
}
function walkFiles(repo,{maxFiles=500,coverage=null}={}){
  const out=[];const stack=[repo];
  while(stack.length&&out.length<maxFiles){
    const dir=stack.pop();let entries=[];try{entries=fs.readdirSync(dir,{withFileTypes:true});}catch{if(coverage)coverage.directory_errors++;continue;}
    entries.sort((a,b)=>a.name.localeCompare(b.name));
    for(const e of entries){
      if(out.length>=maxFiles)break;
      if(e.isDirectory()){const rel=path.relative(repo,path.join(dir,e.name)).replace(/\\/g,"/");if(SKIP_DIRS.has(e.name)||isParentOwnedSourcePath(rel))continue;stack.push(path.join(dir,e.name));continue;}
      if(!e.isFile())continue;
      const rel=path.relative(repo,path.join(dir,e.name)).replace(/\\/g,"/");if(blockedReadPath(rel)||!SEARCH_EXT.test(rel))continue;out.push(rel);
    }
  }
  if(coverage)coverage.file_limit_reached=out.length>=maxFiles;
  return out;
}
// Reuse the admitted source-file inventory as a compact planning locator.
// File-name matches are navigation hints only: they do not establish a
// call edge, implementation behavior, or repository-wide absence.
function planningSourceLocators(repo,request){
  const coverage={directory_errors:0,file_limit_reached:false},files=walkFiles(repo,{coverage});
  const tokens=value=>String(value||"").replace(/([a-z0-9])([A-Z])/g,"$1 $2").toLowerCase().match(/[a-z0-9]{3,}/g)||[];
  const terms=[...new Set(tokens(request))];
  const rows=files.map(rel=>{const name=path.posix.basename(rel).replace(/\.[^.]+$/,"");
    return {path:rel,nameTokens:new Set(tokens(name)),pathTokens:new Set(tokens(rel))};});
  const frequency=new Map(terms.map(t=>[t,rows.filter(r=>r.nameTokens.has(t)).length]));
  const ranked=rows.map(r=>{
    const matched=terms.filter(t=>r.nameTokens.has(t));
    // Prefer specific basename terms over common directory names. A path
    // alone is never proof; the selected specialist still reads source.
    const score=matched.reduce((sum,t)=>sum+1+Math.log((rows.length+1)/((frequency.get(t)||0)+1)),0);
    const implementation=/(?:^|\/)(?:tests?|__tests__|fixtures)\//i.test(r.path)?0.7:1;
    return {path:r.path,matched_terms:matched,score:score*implementation};
  }).filter(r=>r.score>0).sort((a,b)=>b.score-a.score||a.path.localeCompare(b.path));
  return {schema:"debugai.planning-source-locators/v1",authority:"LOCATOR_ONLY_SOURCE_READ_REQUIRED",
    coverage:"PARTIAL",repository_absence_proven:false,discovered_files:files.length,
    file_limit_reached:coverage.file_limit_reached,directory_errors:coverage.directory_errors,
    additional_candidates:Math.max(0,ranked.length-24),candidates:ranked.slice(0,24).map(({score,...r})=>r)};
}
function excerpt(text,index,limit=900){const start=Math.max(0,index-250),end=Math.min(text.length,start+limit);return text.slice(start,end);}
function searchSource(repo,query,{limit=12,maxFiles=500,coverage=null,allMatches=false}={}){
  const q=String(query||"").trim().toLowerCase();if(q.length<2)throw new Error("SOURCE_SEARCH_QUERY_REQUIRED");const hits=[];
  const receipt={schema:"debugai.source-search-coverage/v1",state:"INCOMPLETE",scope:"SEARCHABLE_REGULAR_FILES_ONLY",repository_absence_proven:false,query:q,max_files:maxFiles,match_limit:limit,max_content_chars:128000,file_limit_reached:false,match_limit_reached:false,directory_errors:0,read_errors:0,truncated_files:0,inspected_paths:[],excluded_directories:[...SKIP_DIRS],excluded_root_directories:[...PARENT_OWNED_SOURCE_ROOTS],search_extensions:SEARCH_EXT.source};
  const files=walkFiles(repo,{maxFiles,coverage:receipt}),additional=[];
  if(allMatches)receipt.occurrence_mode="ALL_WITHIN_BOUNDED_SCOPE";
  for(const rel of files){
    if(hits.length>=limit){receipt.match_limit_reached=true;break;}
    let item;try{item=readText(repo,rel,{maxChars:receipt.max_content_chars});}catch{receipt.read_errors++;continue;}
    receipt.inspected_paths.push(rel);if(item.truncated)receipt.truncated_files++;
    const folded=item.content.toLowerCase(),match=folded.indexOf(q);if(match<0)continue;
    function hit(at){
      let idx=at;
      // Translate folded positions into original UTF-16 offsets.
      if(folded.length!==item.content.length){
        let originalOffset=0,foldedOffset=0;
        for(const character of item.content){
          const foldedWidth=character.toLowerCase().length;
          if(foldedOffset+foldedWidth>at){idx=originalOffset;break;}
          originalOffset+=character.length;foldedOffset+=foldedWidth;
        }
      }
      return {path:rel,sha256:item.sha256,excerpt:excerpt(item.content,idx),match_offset_chars:idx,truncated:item.truncated};
    }
    hits.push(hit(match));
    // Preserve the legacy first occurrence in every discovered file before
    // allocating the remaining match budget to additional occurrences.
    if(allMatches){
      const later=[];
      for(let pos=folded.indexOf(q,match+q.length);pos>=0;pos=folded.indexOf(q,pos+q.length)){
        if(later.length>=limit){receipt.match_limit_reached=true;break;}
        later.push(hit(pos));
      }
      if(later.length)additional.push(later);
    }
  }
  if(allMatches){
    // Round-robin secondary matches avoids exhausting the whole budget on
    // one implementation file. Every returned hit remains a locator only.
    for(let n=0;additional.some(group=>group.length>n);n++){
      for(const group of additional){
        if(n>=group.length)continue;
        if(hits.length>=limit){receipt.match_limit_reached=true;break;}
        hits.push(group[n]);
      }
      if(hits.length>=limit){if(additional.some(group=>group.length>n+1))receipt.match_limit_reached=true;break;}
    }
  }
  receipt.discovered_files=files.length;receipt.inspected_files=receipt.inspected_paths.length;receipt.matches=hits.length;
  if(!receipt.file_limit_reached&&!receipt.match_limit_reached&&!receipt.directory_errors&&!receipt.read_errors&&!receipt.truncated_files)receipt.state="COMPLETE_WITHIN_SEARCH_SCOPE";
  if(coverage)Object.assign(coverage,receipt);
  return hits;
}
// Narrow lexical candidate discovery for source-aware investigation/patch planning.
// NOT a confirmed language resolver, call graph or repository absence proof.
const LOCAL_DEPENDENCY_EXT=Object.freeze([".ts",".tsx",".js",".jsx",".mts",".cts",".mjs",".cjs"]);
function dependencyCandidatePaths(sourcePath,specifier){
  const rel=path.posix.normalize(path.posix.join(path.posix.dirname(sourcePath),specifier));
  if(!rel||rel==="."||rel===".."||rel.startsWith("../")||path.posix.isAbsolute(rel))return null;
  const hasExt=Boolean(path.posix.extname(rel));
  const options=hasExt?[rel]:[rel,...LOCAL_DEPENDENCY_EXT.map(ext=>rel+ext),...LOCAL_DEPENDENCY_EXT.map(ext=>rel+"/index"+ext)];
  return [...new Set(options)];
}
// Candidate evidence is not an import proof: reject symlinks in every ancestor,
// including aliases into otherwise protected areas of the same repository.
function dependencyPathHasSymlink(repo,rel){
  let current=fs.realpathSync(repo);
  for(const segment of rel.split("/")){
    current=path.join(current,segment);
    try{if(fs.lstatSync(current).isSymbolicLink())return true;}
    catch(error){if(error?.code==="ENOENT")return false;return true;}
  }
  return false;
}
function localDependencyMap(repo,sourcePath){
  const source=readText(repo,sourcePath,{maxChars:100000});
  const specifiers=extractSpecifiers(source.content).slice(0,128);
  const local_candidates=specifiers.map(specifier=>{
    if(!specifier.startsWith("."))return{specifier,status:"NOT_LOCAL"};
    const options=dependencyCandidatePaths(source.path,specifier);
    if(!options)return{specifier,status:"BLOCKED_OUTSIDE_REPO"};
    const matches=[];let unverified=false;
    for(const rel of options){
      if(rel.split("/").some(segment=>SKIP_DIRS.has(segment))||blockedReadPath(rel)){unverified=true;continue;}
      if(dependencyPathHasSymlink(repo,rel)){unverified=true;continue;}
      const candidate=path.join(repo,...rel.split("/"));
      let st;
      try{st=fs.lstatSync(candidate);}catch(error){if(error?.code!=="ENOENT")unverified=true;continue;}
      if(st.isDirectory())continue; // Bare directory may have a supported index module.\n      if(st.isSymbolicLink()||!st.isFile()){unverified=true;continue;}
      try{
        const item=readText(repo,rel,{maxChars:100000});
        matches.push({path:item.path,sha256:item.sha256});
      }catch{unverified=true;}
    }
    if(unverified)return{specifier,status:"BLOCKED_OR_UNVERIFIED"};
    if(matches.length>1)return{specifier,status:"AMBIGUOUS_LOCAL_CANDIDATES",candidates:matches};
    if(matches.length===1)return{specifier,status:"SINGLE_LOCAL_CANDIDATE",...matches[0]};
    return{specifier,status:"UNRESOLVED_WITHIN_BOUNDED_SCOPE"};
  });
  return{
    path:source.path,sha256:source.sha256,specifiers,local_candidates,
    coverage:{
      schema:"debugai.dependency-map-coverage/v1",state:"INCOMPLETE",
      scope:"LITERAL_RELATIVE_IMPORT_JS_TS_HEURISTIC",source_truncated:source.truncated,
      max_content_chars:100000,max_specifiers:128,specifier_limit_possible:specifiers.length>=128,
      repository_absence_proven:false,source_semantics_verified:false,
      note:"Regex specifiers and bounded extension checks yield file candidates only, not confirmed imports, transitive closure or call paths."
    }
  };
}
function testInventory(repo){
  const shell=require("../../orchestrator/shell-bats-verification.js").discoverShellBatsChecks(repo);
  const shellRows=shell.checks.map(c=>({name:c.script,configured:true,command:c.command,check_type:c.check_type,execution:"NOT_EXECUTED",reason:null,required_paths:c.required_paths}));
  if(shell.detected&&!shell.checks.length)shellRows.push({name:"shell:test",configured:false,command:null,check_type:"UNIT",execution:"NOT_EXECUTED",reason:shell.reason,required_paths:[]});
  let item;try{item=readText(repo,"package.json",{maxChars:1024*1024});}catch(error){
    if(String(error?.message)!=="READ_FILE_NOT_FOUND:package.json")throw error;
    const python=require("../../orchestrator/python-verification.js").discoverPythonChecks(repo);
    if(!python.detected&&!python.required_paths.length&&!shell.detected)throw error; // Preserve legacy no-manifest/no-python evidence shape.
    return {package_json:null,package_manager:null,checks:[...(python.check?[python.check]:[]),...shellRows],python,...(shell.detected?{shell}:{})};
  }
  let pkg;
  try{pkg=JSON.parse(item.content);}catch{throw new Error("TEST_INVENTORY_PACKAGE_JSON_INVALID");}
  const scripts=pkg?.scripts&&typeof pkg.scripts==="object"&&!Array.isArray(pkg.scripts)?pkg.scripts:{};
  let packageManager="npm";
  const declared=String(pkg?.packageManager||"").trim();
  if(/^(npm|pnpm|yarn|bun)(?:@|$)/i.test(declared))packageManager=declared.match(/^(npm|pnpm|yarn|bun)/i)[1].toLowerCase();
  else if(fs.existsSync(path.join(repo,"pnpm-lock.yaml")))packageManager="pnpm";
  else if(fs.existsSync(path.join(repo,"yarn.lock")))packageManager="yarn";
  else if(fs.existsSync(path.join(repo,"bun.lock"))||fs.existsSync(path.join(repo,"bun.lockb")))packageManager="bun";
  const checks=["lint","typecheck","test","build"].map(name=>({name,configured:typeof scripts[name]==="string"&&scripts[name].trim().length>0,command:typeof scripts[name]==="string"?scripts[name].slice(0,1000):null}));
  const ts=require("../../orchestrator/typescript-native-verification.js").discoverTypeScriptCheck(repo,pkg);
  if(ts){const i=checks.findIndex(c=>c.name==="typecheck");checks[i]={name:"typecheck",configured:ts.configured,command:ts.command??null,execution:"NOT_EXECUTED",reason:ts.reason,required_paths:ts.required_paths};}
  const domainChecks=require("../../orchestrator/node-domain-verification.js").discoverNodeDomainChecks(repo,pkg);
  for(const row of domainChecks)checks.push({name:row.script,configured:row.configured,command:row.command??null,check_type:row.check_type,execution:"NOT_EXECUTED",reason:row.reason,required_paths:row.required_paths});
  const python=require("../../orchestrator/python-verification.js").discoverPythonChecks(repo);
  if(python.detected)checks.push({name:"python:test",configured:!!python.check,command:python.check?.command??null,check_type:"UNIT",execution:"NOT_EXECUTED",reason:python.check?null:python.status,required_paths:python.required_paths});
  return{package_json:{path:item.path,sha256:item.sha256},package_manager:packageManager,checks:[...checks,...shellRows],...(python.detected?{python}:{}),...(shell.detected?{shell}:{})};
}
// Treat stderr as untrusted observation data. Only paths in the actual
// repository or the exact isolated job's repo are eligible for readback.
function observedStackLocations(repo,checks,{maxFrames=8,jobRoot=process.env.DEBUG_AI_SANDBOX_JOB_ROOT||"/sandbox-jobs"}={}){
  const root=fs.realpathSync(repo),frames=[],seen=new Set();
  for(const check of Array.isArray(checks)?checks:[]){
    if(check?.executed!==true||check.status!=="FAIL"||check.timed_out||check.sandbox?.backend!=="sidecar+landlock+seccomp")continue;
    const jobId=String(check.sandbox.job_id||"");
    const isolated=/^JOB_[a-f0-9]{24}$/.test(jobId)?path.resolve(jobRoot,"jobs",jobId,"repo"):null;
    const stderr=String(check.stderr||"").slice(-16000);
    for(const line of stderr.split(/\r?\n/)){
      const py=line.match(/^\s*File "([^"]+)", line ([1-9]\d*)\b/);
      const node=line.match(/(?:^|\s|\()((?:\/|\.\/)?[A-Za-z0-9_./-]+\.(?:[cm]?[jt]sx?|py|go|rs|java|rb|php)):([1-9]\d*)(?::([1-9]\d*))?(?:\)|\s|$)/);
      const m=py||node;if(!m)continue;
      let name=m[1];const row=Number(m[2]),column=py||!m[3]?null:Number(m[3]);
      if(!Number.isSafeInteger(row)||row>1000000||column!==null&&(!Number.isSafeInteger(column)||column>1000000))continue;
      if(path.isAbsolute(name)){
        const base=[root,isolated].filter(Boolean).find(p=>name.startsWith(p+path.sep));
        if(!base)continue;name=path.relative(base,name);
      }
      let source;try{
        const rel=normalizeRel(name);
        if(rel.split("/").some(x=>SKIP_DIRS.has(x))||blockedReadPath(rel))continue;
        source=readText(root,rel,{maxChars:100000});
      }catch{continue;}
      const lines=source.content.split(/\r?\n/);if(row>lines.length)continue;
      const key=source.path+":"+row+":"+column;if(seen.has(key))continue;seen.add(key);
      const from=Math.max(1,row-3),to=Math.min(lines.length,row+3);
      frames.push({path:source.path,line:row,column,sha256:source.sha256,source_truncated:source.truncated,excerpt_start_line:from,excerpt_end_line:to,excerpt:lines.slice(from-1,to).join("\n").slice(0,2400),job_id:jobId,authority:"OBSERVED_STACK_LOCATION_NOT_CAUSAL_PROOF"});
      if(frames.length>=maxFrames)return frames;
    }
  }
  return frames;
}
function initialInvestigationEvidence(repo,{request="",failure=null,checks=[],preferNamedSource=false,candidatePaths=null}={}){
  const explicit=[...(Array.isArray(failure?.source_paths)?failure.source_paths:[]),...(Array.isArray(failure?.test_paths)?failure.test_paths:[])];
  const mentioned=String(request||failure?.message||"").match(/[A-Za-z0-9_./-]+\.(?:[cm]?[jt]sx?|py|go|rs|java|rb|php)\b/g)||[];
  const records=[],unavailable=[];let inventory=null;
  try{inventory=testInventory(repo);records.push({kind:"initial_test_inventory",value:inventory});}
  catch(error){if(!String(error?.message||"").startsWith("READ_FILE_NOT_FOUND:"))throw error;}
  const configuredTest=inventory?.checks?.find(item=>item.name==="test"&&item.configured);
  const testPaths=[...(String(configuredTest?.command||"").match(/[A-Za-z0-9_./-]+\.(?:[cm]?[jt]sx?|py)\b/g)||[]),...(inventory?.python?.snapshot_required_paths||inventory?.python?.required_paths||[]),...(inventory?.checks?.find(item=>item.name==="typecheck"&&item.configured&&item.required_paths)?.required_paths||[])];
  // For candidate work, the declared targets and actual configured caller take
  // priority over path-like strings in untrusted historical failure logs.
  // Keep the existing read bound and normal investigation behavior.
  const priority=Array.isArray(candidatePaths)?[...candidatePaths.slice(0,1),...testPaths,...candidatePaths.slice(1),...explicit,...mentioned]:[...explicit,...mentioned,...testPaths];
  const named=new Set(mentioned.map(String)),paths=[...new Set(priority.map(String))].slice(0,4);
  const namedCount=paths.filter(name=>named.has(name)).length;
  // Named read-only work uses the existing bounded source reader directly,
  // not a repository-wide search for a file that the request already names.
  const namedLimit=preferNamedSource&&namedCount?Math.floor(12000/namedCount):3000;
  for(const name of paths){
    try{const source=readText(repo,name,{maxChars:named.has(name)?namedLimit:3000});records.push({kind:"initial_source",value:source});}
    catch(error){unavailable.push({path:name,reason:String(error?.message||"SOURCE_UNAVAILABLE").split(":")[0]});}
  }
  // A missing explicitly named source is not a repository-wide absence result.
  // Reuse bounded source inventory and package entry evidence.
  if(preferNamedSource&&unavailable.some(item=>named.has(item.path)&&item.reason==="READ_FILE_NOT_FOUND")){
    const coverage={directory_errors:0,file_limit_reached:false};
    const files=walkFiles(repo,{coverage});
    const missing=unavailable.filter(item=>named.has(item.path)&&item.reason==="READ_FILE_NOT_FOUND");
    const matches=files.filter(rel=>missing.some(item=>path.posix.basename(rel)===path.posix.basename(item.path)));
    const entryPoints=[];
    if(inventory?.package_json){
      try{
        const manifest=JSON.parse(readText(repo,"package.json",{maxChars:1024*1024}).content);
        for(const value of [manifest.main,...(typeof manifest.bin==="string"?[manifest.bin]:Object.values(manifest.bin||{}))]){
          if(typeof value==="string"&&value)entryPoints.push(value);
        }
      }catch{}
    }
    const existing=new Set(records.filter(item=>item.kind==="initial_source").map(item=>item.value.path));
    for(const rel of [...new Set([...matches,...entryPoints])].slice(0,4)){
      try{const source=readText(repo,rel,{maxChars:3000});if(!existing.has(source.path)){records.push({kind:"initial_source",value:source});existing.add(source.path);}}catch{}
    }
    records.push({kind:"initial_named_source_fallback",value:{missing_paths:missing.map(item=>item.path),basename_candidates:matches,package_entry_points:entryPoints,discovered_files:files.length,coverage:"PARTIAL",file_limit_reached:coverage.file_limit_reached,directory_errors:coverage.directory_errors,repository_absence_proven:false}});
  }
  // The patch packet already retains every selected target. Keep the
  // configured test callers visible even when the initial four-file window
  // is filled, and explicitly identify callers needing further source reads.
  if(Array.isArray(candidatePaths)){
    const observed=new Map(records.filter(r=>r.kind==="initial_source").map(r=>[r.value.path,r.value]));
    const callers=[...new Set(testPaths)].filter(p=>{try{return !blockedReadPath(normalizeRel(p));}catch{return false;}});
    const pending=callers.filter(p=>!observed.has(normalizeRel(p))||observed.get(normalizeRel(p)).truncated);
    if(pending.length)records.push({kind:"initial_candidate_caller_coverage",value:{configured_caller_paths:callers,pending_paths:pending,coverage:"PARTIAL",authority:"SOURCE_READ_REQUIRED_NOT_CALL_PROOF"}});
  }
  const stackLocations=observedStackLocations(repo,checks);
  for(const frame of stackLocations){
    // If a full matching source is already in the packet, transfer only its
    // location and digest rather than a second copy of the same source.
    const prior=records.find(r=>r.kind==="initial_source"&&r.value.path===frame.path&&r.value.sha256===frame.sha256&&!r.value.truncated);
    if(prior){const {excerpt,...location}=frame;records.push({kind:"initial_stack_location",value:{...location,excerpt_in:"initial_source"}});}
    else records.push({kind:"initial_stack_location",value:frame});
  }
  // Local source and an actually executed failing check warrant a narrow first
  // investigation, not a confirmed cause or exhaustive search receipt.
  const pkg=inventory?.package_json?JSON.parse(readText(repo,"package.json",{maxChars:1024*1024}).content):null;
  const hasDependencies=inventory?.python?inventory.python.status!=="AVAILABLE_STDLIB_DISCOVERY":pkg&&["dependencies","devDependencies","optionalDependencies","peerDependencies"].some(key=>Object.keys(pkg[key]||{}).length>0);
  const local=records.some(item=>item.kind==="initial_source"&&!/\.(?:test|spec)\.[^/]+$/.test(item.value.path))&&!hasDependencies&&Boolean(configuredTest)&&checks.some(item=>item.executed===true&&item.status==="FAIL"&&!item.timed_out);
  return {records,scope:{mode:local?"LOCAL_REPRODUCTION":"OPEN_INVESTIGATION",source_paths:records.filter(item=>item.kind==="initial_source").map(item=>item.value.path),unavailable,stack_location_count:stackLocations.length,additional_search:"REQUEST_FOR_MISSING_OR_COUNTER_EVIDENCE",coverage:"PARTIAL"}};
}
function languageIdFor(rel){
  const low=String(rel).toLowerCase();
  if(low.endsWith(".tsx"))return "typescriptreact";
  if(low.endsWith(".ts")||low.endsWith(".mts")||low.endsWith(".cts"))return "typescript";
  if(low.endsWith(".jsx"))return "javascriptreact";
  return "javascript";
}
function repoRelativeLocation(root,item){
  const candidate=item?.path;if(!candidate)return null;
  let real;try{real=fs.realpathSync(candidate);}catch{return null;}
  const rel=path.relative(root,real);
  if(!rel||rel.startsWith("..")||path.isAbsolute(rel))return null;
  const normalized=rel.replace(/\\/g,"/");
  if(normalized.split("/").some(part=>SKIP_DIRS.has(part))||blockedReadPath(normalized))return null;
  return {path:normalized,range:item.range||null};
}
function sanitizeSymbols(items,limit=128){
  const out=[];
  const visit=(list,depth=0)=>{
    if(!Array.isArray(list)||depth>8)return;
    for(const item of list){
      if(out.length>=limit)return;
      if(!item||typeof item!=="object")continue;
      out.push({name:String(item.name||"").slice(0,300),kind:Number.isInteger(item.kind)?item.kind:null,range:item.range||null,selectionRange:item.selectionRange||null});
      visit(item.children,depth+1);
    }
  };
  visit(items);return out;
}
async function symbolLookup(root,args,{lspFactory=(options)=>new TypeScript7LspClient(options)}={}){
  const mode=String(args?.mode||"definition");
  if(!["definition","references","document_symbols"].includes(mode))throw new Error(`SYMBOL_MODE_INVALID:${mode}`);
  const item=resolveSafeFile(root,args?.path);
  if(!TS_JS_EXT.test(item.safe))throw new Error(`SYMBOL_LANGUAGE_UNSUPPORTED:${item.safe}`);
  const symbol=String(args?.symbol||"").trim();
  if(mode!=="document_symbols"&&!symbol)throw new Error("SYMBOL_NAME_REQUIRED");
  const hasOffset=Object.hasOwn(args,"offset_chars"),hasHash=Object.hasOwn(args,"expected_sha256");
  let sourceBinding=null;
  if(hasOffset||hasHash){
    if(mode==="document_symbols"||!hasOffset||!hasHash||!Number.isSafeInteger(args.offset_chars)||args.offset_chars<0||!/^[a-f0-9]{64}$/.test(args.expected_sha256||""))throw new Error("SYMBOL_SOURCE_BINDING_INVALID");
    const source=readText(root,item.safe,{maxChars:1024*1024});
    if(source.truncated||source.sha256!==args.expected_sha256||!exactSymbolAt(source.content,symbol,args.offset_chars))throw new Error("SYMBOL_SOURCE_POSITION_MISMATCH");
    sourceBinding={source_sha256:source.sha256,source_offset_chars:args.offset_chars,authority:"EXACT_SOURCE_LOCATION_NOT_CALL_EDGE"};
  }
  const client=lspFactory({rootDir:root,timeoutMs:15000});
  if(!client||typeof client.start!=="function"||typeof client.stop!=="function")throw new Error("SYMBOL_LSP_FACTORY_INVALID");
  try{
    await client.start();
    if(typeof client.open==="function")client.open(item.full,languageIdFor(item.safe));
    if(mode==="document_symbols"){
      const symbols=await client.documentSymbols(item.full);
      return {path:item.safe,mode,symbols:sanitizeSymbols(symbols)};
    }
    const offset=sourceBinding?.source_offset_chars??null;
    const locations=mode==="definition"?await client.definition(item.full,symbol,offset):await client.references(item.full,symbol,offset);
    if(sourceBinding&&readText(root,item.safe,{maxChars:1024*1024}).sha256!==sourceBinding.source_sha256)throw new Error("SYMBOL_SOURCE_CHANGED_DURING_LOOKUP");
    const normalized=[];let outsideRepoOmitted=0;
    for(const location of Array.isArray(locations)?locations:[]){const safe=repoRelativeLocation(root,location);if(safe)normalized.push(safe);else outsideRepoOmitted++;}
    return {path:item.safe,mode,symbol:symbol.slice(0,300),locations:normalized.slice(0,128),outside_repo_omitted:outsideRepoOmitted,...(sourceBinding||{})};
  }finally{await client.stop();}
}
function skillAllowsTool(role,selectedSkillIds,tool){for(const id of selectedSkillIds||[]){const s=getSkill(id);if(require("./tool-risk.js").skillToolAdmitted(getRoleContract(role),s,tool))return s;}return null;}
function admit({role,selectedSkillIds,tool}){const roleContract=getRoleContract(role);const skill=skillAllowsTool(role,selectedSkillIds,tool);if(!skill)throw new Error(`TOOL_NOT_IN_SELECTED_SKILLS:${role}:${tool}`);return assertToolAdmission({roleContract,tool,riskCeiling:skill.tool_risk_ceiling,humanApproved:false});}
function toolContentTrust(tool){if(tool==="authority.search"||tool==="authority.github.read")return "OPEN_WORLD_UNTRUSTED_DATA";if(tool==="knowledge.search")return "INTERNAL_KB_DATA";if(tool==="evidence.read")return "REGISTERED_EVIDENCE_DATA";return "LOCAL_SOURCE_DATA";}
function toolResultHash(tool,data,searchCoverage=null){const payload={tool,data};if(searchCoverage!==null)payload.search_coverage=searchCoverage;return sha256(Buffer.from(stableStringify(payload),"utf8"));}
function makeToolResult(tool,data,{searchCoverage=null}={}){const safeData=scrub(data),safeCoverage=searchCoverage===null?null:scrub(searchCoverage),resultSha256=toolResultHash(tool,safeData,safeCoverage);return {schema:"debugai.tool-result/v1",tool,status:"OK",evidence_id:`TRE_${resultSha256.slice(0,24)}`,data:safeData,integrity:{runtime_validated:true,admission_validated:true,result_sha256:resultSha256,content_trust:toolContentTrust(tool),external_content:"DATA_NOT_INSTRUCTION",...(safeCoverage===null?{}:{search_coverage:safeCoverage})}};}
function assertToolResultIntegrity(result){
  if(!result||result.schema!=="debugai.tool-result/v1"||result.status!=="OK")throw new Error("TOOL_RESULT_SCHEMA_INVALID");
  if(!AVAILABLE_TOOLS.includes(result.tool))throw new Error(`TOOL_RESULT_TOOL_INVALID:${String(result.tool||"")}`);
  if(result.integrity?.runtime_validated!==true||result.integrity?.admission_validated!==true)throw new Error("TOOL_RESULT_RUNTIME_VALIDATION_REQUIRED");
  if(result.integrity?.external_content!=="DATA_NOT_INSTRUCTION")throw new Error("TOOL_RESULT_TRUST_BOUNDARY_INVALID");
  const expected=toolResultHash(result.tool,result.data,result.integrity.search_coverage??null);if(result.integrity?.result_sha256!==expected)throw new Error("TOOL_RESULT_HASH_MISMATCH");if(result.evidence_id!==`TRE_${expected.slice(0,24)}`)throw new Error("TOOL_RESULT_EVIDENCE_ID_MISMATCH");return true;
}
// Deterministically recover the individually admitted records from the exact
// original COLLECT_ONLY tool receipt. Never register reference-only candidates
// or trust an EVI object supplied inside raw search content. No extra store or
// network call is needed, including on replay.
function collectionEvidenceRecords(result){
  if(result?.tool!=="authority.search"||result.data?.schema!=="debugai.authority-search-collection/v1")return [];
  const full={schema:"debugai.tool-result/v1",status:"OK",...result};
  assertToolResultIntegrity(full);
  const d=full.data,rebuilt=require("../adapters/evidence-search.js").collectionToolEvidence({
    official:d.official,collection:d.raw_collection,request_id:d.request_id,result_hash:d.result_hash,
    missing_conditions:d.missing_conditions,evidence_gap:d.evidence_gap,coverage:d.coverage,search_diagnostic:d.search_diagnostic
  });
  if(stableStringify(rebuilt)!==stableStringify(d))throw Error("EVIDENCE_COLLECTION_RECEIPT_MISMATCH");
  return d.official.map(p=>{const record=makeEvidenceRecord("OFFICIAL_EXTERNAL",p,{sourceRef:p.source_ref});assertEvidenceRecord(record);return record;});
}
function collectionEvidenceIds(result){return collectionEvidenceRecords(result).map(x=>x.evidence_id);}
function normalizeRegisteredEvidence(record){
  if(!record||typeof record!=="object"||Array.isArray(record))throw new Error("EVIDENCE_REGISTER_OBJECT_REQUIRED");
  if(record.schema==="debugai.evidence-record/v1"&&record.integrity){assertEvidenceRecord(record);return record;}
  if(record.schema==="debugai.evidence-record/v1"){
    const rebuilt=makeEvidenceRecord(record.source_type,record.payload,{sourceRef:record.source_ref});
    if(rebuilt.evidence_id!==record.evidence_id)throw new Error(`EVIDENCE_VIEW_ID_MISMATCH:${String(record.evidence_id||"")}`);
    return rebuilt;
  }
  const toolRecord=record.schema==="debugai.tool-result/v1"&&record.integrity?record:makeToolResult(record.tool,record.data);
  if(record.evidence_id&&toolRecord.evidence_id!==record.evidence_id)throw new Error(`EVIDENCE_VIEW_ID_MISMATCH:${String(record.evidence_id)}`);
  assertToolResultIntegrity(toolRecord);return toolRecord;
}
function evidenceProjection(record,{maxChars=6000,offsetChars=undefined}={}){
  const bounded=Math.max(500,Math.min(12000,Number(maxChars)||6000));
  const page=content=>{
    const offset=offsetChars===undefined?0:offsetChars;
    if(!Number.isSafeInteger(offset)||offset<0||offset>=content.length&&offset!==0)throw Error("EVIDENCE_READ_OFFSET_INVALID");
    const end=Math.min(content.length,offset+bounded);
    const truncated=offset>0||end<content.length;
    return {truncated,options:offsetChars===undefined?{}:{offsetChars:offset,range:{unit:"UTF16_CODE_UNITS",offset_chars:offset,end_offset_chars:end,next_offset_chars:end<content.length?end:null}}};
  };
  if(record.schema==="debugai.evidence-record/v1"){
    const content=stableStringify({source_type:record.source_type,source_ref:record.source_ref,payload:record.payload}),{truncated,options}=page(content);
    return makeEvidenceProjection({parentEvidenceId:record.evidence_id,parentDigest:record.integrity.content_sha256,evidenceKind:`EVIDENCE_RECORD:${record.source_type}`,source:record.source_ref||record.source_type,content,maxExcerptChars:bounded,...options,provenanceStatus:"VERIFIED",applicabilityStatus:"UNKNOWN",executionStatus:"NOT_APPLICABLE",observedOutcome:"UNKNOWN",claimSupportStatus:"UNKNOWN",projectionCompleteness:truncated?"PARTIAL":"COMPLETE",omittedCount:truncated?1:0,omissionReason:truncated?"BOUNDED_EVIDENCE_READ":null});
  }
  const coverage=record.integrity?.search_coverage||null;
  const coverageHeader=coverage?JSON.stringify({search_coverage:{state:coverage.state,scope:coverage.scope,repository_absence_proven:false,inspected_files:coverage.inspected_files,discovered_files:coverage.discovered_files,max_files:coverage.max_files,match_limit:coverage.match_limit,max_content_chars:coverage.max_content_chars,file_limit_reached:coverage.file_limit_reached,match_limit_reached:coverage.match_limit_reached,read_errors:coverage.read_errors,directory_errors:coverage.directory_errors,truncated_files:coverage.truncated_files}})+"\n":"";
  const content=coverageHeader+stableStringify({tool:record.tool,data:record.data,...(coverage?{search_coverage:coverage}:{})}),{truncated,options}=page(content);
  return makeEvidenceProjection({parentEvidenceId:record.evidence_id,parentDigest:record.integrity.result_sha256,evidenceKind:`TOOL_RESULT:${record.tool}`,source:record.tool,content,maxExcerptChars:bounded,...options,provenanceStatus:"VERIFIED",applicabilityStatus:"UNKNOWN",executionStatus:"EXECUTED",observedOutcome:"UNKNOWN",claimSupportStatus:"UNKNOWN",projectionCompleteness:truncated?"PARTIAL":"COMPLETE",omittedCount:truncated?1:0,omissionReason:truncated?"BOUNDED_EVIDENCE_READ":null});
}
function evidenceViewCandidates(value,{limit=256,maxDepth=12}={}){
  let root=value;if(typeof root==="string"){try{root=JSON.parse(root);}catch{return[];}}
  const out=[],seen=new Set();
  function visit(item,depth){
    if(out.length>=limit||depth>maxDepth||item===null||typeof item!=="object")return;
    if(seen.has(item))return;seen.add(item);
    const id=String(item.evidence_id||"");
    if(id&&(item.schema==="debugai.evidence-record/v1"||(id.startsWith("TRE_")&&typeof item.tool==="string"&&Object.prototype.hasOwnProperty.call(item,"data"))))out.push(item);
    if(Array.isArray(item)){for(const child of item)visit(child,depth+1);return;}
    for(const child of Object.values(item))visit(child,depth+1);
  }
  visit(root,0);return out;
}
function addEvidenceToContext(context,records,{allowedEvidenceIds=null}={}){
  if(!context||context[EVIDENCE_CONTEXT]!==true||!(context.records instanceof Map))throw new Error("EVIDENCE_CONTEXT_INVALID");
  const allowed=allowedEvidenceIds===null?null:new Set((Array.isArray(allowedEvidenceIds)?allowedEvidenceIds:[]).map(String));
  for(const raw of Array.isArray(records)?records:[]){
    const id=String(raw?.evidence_id||"");if(allowed&&!allowed.has(id))continue;
    const record=normalizeRegisteredEvidence(raw),existing=context.records.get(record.evidence_id);
    if(existing&&stableStringify(existing)!==stableStringify(record))throw new Error(`EVIDENCE_CONTEXT_ID_CONFLICT:${record.evidence_id}`);
    const derived=collectionEvidenceRecords(record);
    for(const child of derived){
      const prior=context.records.get(child.evidence_id);
      if(prior&&stableStringify(prior)!==stableStringify(child))throw new Error(`EVIDENCE_CONTEXT_ID_CONFLICT:${child.evidence_id}`);
    }
    context.records.set(record.evidence_id,record);
    for(const child of derived)context.records.set(child.evidence_id,child);
  }
  return context;
}
function createEvidenceContext({user="",baseEvidenceIds=[],observations=[]}={}){
  const context={[EVIDENCE_CONTEXT]:true,records:new Map()},allowed=[...new Set((Array.isArray(baseEvidenceIds)?baseEvidenceIds:[]).map(String).filter(Boolean))];
  addEvidenceToContext(context,evidenceViewCandidates(user),{allowedEvidenceIds:allowed});
  const observed=[];for(const observation of Array.isArray(observations)?observations:[])for(const item of observation?.results||[])if(item?.result?.status==="OK")observed.push(item.result);
  addEvidenceToContext(context,observed);
  return context;
}
// Continue only from an already admitted, integrity-checked public-source
// observation. Model arguments cannot supply an arbitrary revision/hash as
// authority. Explicit selection is required when prior editions disagree.
function publicSourceContinuation(args,evidenceContext,{autoPin=false}={}){
  const {prior_evidence_id:priorId,...readArgs}=args;
  const lookup=evidenceContext?.[EVIDENCE_CONTEXT]===true&&evidenceContext.records instanceof Map?evidenceContext.records:null;
  const binding=record=>{
    try{assertToolResultIntegrity(record);if(record.tool!=="authority.github.read"||!matchesPublicGitHubSource(readArgs,record.data))throw Error();}
    catch{throw Error("PUBLIC_GITHUB_CONTINUATION_PRIOR_INVALID");}
    return {source:record.data,evidenceId:record.evidence_id,resultSha256:record.integrity.result_sha256};
  };
  if(Object.hasOwn(args,"prior_evidence_id")){
    if(typeof priorId!=="string"||!lookup?.has(priorId))throw Error("PUBLIC_GITHUB_CONTINUATION_PRIOR_NOT_REGISTERED");
    return {readArgs,versionBinding:binding(lookup.get(priorId))};
  }
  if(autoPin&&lookup&&(readArgs.offset_chars>0||readArgs.anchor!=null)){
    const matches=[...lookup.values()].filter(r=>r.tool==="authority.github.read"&&matchesPublicGitHubSource(readArgs,r.data)).map(binding);
    const distinct=new Set(matches.map(b=>stableStringify([b.source.revision,b.source.blob_sha,b.source.content_sha256,b.source.source_length_chars])));
    if(distinct.size>1)throw Error("PUBLIC_GITHUB_CONTINUATION_AMBIGUOUS");
    // For same-source pages a single admitted original is unambiguous;
    // no fuzzy locator or unrelated document substitution is permitted.
    if(matches.length)return {readArgs,versionBinding:matches.sort((a,b)=>a.evidenceId.localeCompare(b.evidenceId))[0]};
  }
  return {readArgs,versionBinding:null};
}
function createReadOnlyToolRuntime({repo,repoPolicy=new RepoPolicy(),tgserver=null,evidenceSearch=null,authoritySearchMode="LEGACY_FINAL_VALID",lspFactory,publicGitHubFetch=globalThis.fetch}={}){
  if(!["LEGACY_FINAL_VALID","COLLECT_ONLY"].includes(authoritySearchMode))throw new Error("EVIDENCE_SEARCH_TOOL_MODE_INVALID");
  const searchMethod=authoritySearchMode==="COLLECT_ONLY"?"collect":"search";
  const root=repoPolicy.assertRepo(repo);
  async function execute({role,selectedSkillIds,tool,arguments:args={},evidenceContext=null}={}){
    if(!AVAILABLE_TOOLS.includes(tool))throw new Error(`TOOL_IMPLEMENTATION_UNAVAILABLE:${tool}`);admit({role,selectedSkillIds,tool});
    let data,searchCoverage=null;
    if(tool==="source.read")data=readText(root,args.path,{maxChars:Math.max(500,Math.min(20000,Number(args.max_chars)||12000)),offsetChars:args.offset_chars??0});
    else if(tool==="source.search"){if(args.all_matches!==undefined&&typeof args.all_matches!=="boolean")throw Error("SOURCE_SEARCH_MODE_INVALID");searchCoverage={};data=searchSource(root,args.query,{limit:Math.max(1,Math.min(20,Number(args.limit)||12)),maxFiles:Math.max(50,Math.min(1000,Number(args.max_files)||500)),coverage:searchCoverage,allMatches:args.all_matches===true});}
    else if(tool==="symbol.lookup")data=await symbolLookup(root,args,{lspFactory:lspFactory||((options)=>new TypeScript7LspClient(options))});
    else if(tool==="dependency.map")data=localDependencyMap(root,args.path);
    else if(tool==="source.structure")data=require("./project-structure-equipment.js").projectStructure(root,args,resolveSafeFile);
    else if(tool==="test.inventory")data=testInventory(root);
    else if(tool==="evidence.read"){
      const id=String(args.evidence_id||"").trim();if(!id)throw new Error("EVIDENCE_READ_ID_REQUIRED");
      if(!evidenceContext||evidenceContext[EVIDENCE_CONTEXT]!==true)throw new Error("EVIDENCE_READ_CONTEXT_REQUIRED");
      const record=evidenceContext.records.get(id);if(!record)throw new Error(`EVIDENCE_READ_NOT_REGISTERED:${id}`);
      data=evidenceProjection(record,{maxChars:args.max_chars,offsetChars:args.offset_chars??0});
    }
    else if(tool==="knowledge.search"){
      if(!tgserver)throw new Error("TGSERVER_TOOL_NOT_CONFIGURED");
      data=await tgserver.search(String(args.query||""),{});
      if(!Array.isArray(data))throw new (require("../adapters/tgserver.js").TgserverError)("TGSERVER_ENVELOPE","TGserver returned an invalid search envelope");
      // Only the returned hits are observed. The existing adapter has no
      // independently established pagination/exhaustiveness contract.
      searchCoverage={schema:"debugai.knowledge-search-coverage/v1",state:"UNKNOWN",scope:"TGSERVER_RETURNED_HITS_ONLY",returned_hits:data.length,absence_proven:false};
    }
    else if(tool==="authority.search"){
      if(typeof evidenceSearch?.[searchMethod]!=="function")throw new Error("EVIDENCE_SEARCH_TOOL_NOT_CONFIGURED");
      const searchArgs={query:String(args.query||""),topics:Array.isArray(args.topics)?args.topics:[],limit:Math.max(1,Math.min(12,Number(args.limit)||6)),...(args.conditions===undefined?{}:{conditions:args.conditions}),...(args.preplanned_queries===undefined?{}:{preplanned_queries:args.preplanned_queries})};
      const acquired=await evidenceSearch[searchMethod](searchArgs);
      if(authoritySearchMode==="COLLECT_ONLY"){
        // The signed adapter assesses sources, never semantic truth or completion.
        // Retain the collection as a distinct, integrity-bound object, including
        // reference-only candidates and gaps. Never masquerade as FINAL_VALID.
        data=require("../adapters/evidence-search.js").collectionToolEvidence(acquired);
      }else data=acquired;
    }
    else if(tool==="authority.github.read"){
      if(blockedReadPath(args.path))throw new Error("PUBLIC_GITHUB_PROTECTED_PATH");
      const {readArgs,versionBinding}=publicSourceContinuation(args,evidenceContext,{autoPin:authoritySearchMode==="COLLECT_ONLY"});
      data=await readPublicGitHubSource(readArgs,{fetchImpl:publicGitHubFetch,versionBinding});
    }
    const result=makeToolResult(tool,data,{searchCoverage});assertToolResultIntegrity(result);if(evidenceContext)addEvidenceToContext(evidenceContext,[result]);return result;
  }
  const availableTools=AVAILABLE_TOOLS.filter(tool=>tool==="source.structure"?(require("./project-structure-equipment.js").available()||require("./project-structure-equipment.js").docsAvailable()):tool==="knowledge.search"?typeof tgserver?.search==="function":tool==="authority.search"?typeof evidenceSearch?.[searchMethod]==="function":tool==="authority.github.read"?typeof publicGitHubFetch==="function":true);
  return {repo:root,availableTools,createEvidenceContext,addEvidenceToContext,execute};
}
module.exports={AVAILABLE_TOOLS,stableStringify,normalizeRel,blockedReadPath,resolveSafeFile,readText,walkFiles,planningSourceLocators,searchSource,localDependencyMap,testInventory,observedStackLocations,initialInvestigationEvidence,languageIdFor,repoRelativeLocation,sanitizeSymbols,symbolLookup,toolResultHash,makeToolResult,assertToolResultIntegrity,collectionEvidenceRecords,collectionEvidenceIds,normalizeRegisteredEvidence,evidenceProjection,evidenceViewCandidates,addEvidenceToContext,createEvidenceContext,createReadOnlyToolRuntime};
