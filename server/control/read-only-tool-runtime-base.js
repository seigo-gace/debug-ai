"use strict";
const fs=require("node:fs");
const path=require("node:path");
const crypto=require("node:crypto");
const {RepoPolicy}=require("../repo-policy.js");
const {TypeScript7LspClient,exactSymbolAt,utf16PositionOffset,normalizeLocations}=require("../adapters/typescript-lsp.js");
const {scrub}=require("../runtime-evidence.js");
const {extractSpecifiers}=require("../../orchestrator/context-core.js");
const {getRoleContract}=require("./role-contracts.js");
const {getSkill}=require("./skill-registry.js");
const {assertToolAdmission}=require("./tool-risk.js");
const {makeEvidenceRecord,assertEvidenceRecord}=require("./evidence-registry.js");
const {makeEvidenceProjection}=require("./evidence-projection.js");
const {createKnowledgeOwnerPort}=require("./knowledge-owner-port.js");
const {PARENT_OWNED_SOURCE_ROOTS,isParentOwnedSourcePath}=require("../../orchestrator/source-scope.js");
const {assertAbsentPatchPath}=require("../../orchestrator/patch-core.js");
const {runStaticAnalysis}=require("./static-analysis-runtime.js");
const {incomingPythonDependencyMap}=require("./python-dependency-runtime.js");

// Reuse the same admitted, bounded source reader for the existing multi-domain
// verification equipment. Exact conventional names only; no generic text,
// configuration-directory expansion or new access authority.
const SEARCH_EXT=/\.(?:[cm]?[jt]sx?|json|md|py|go|rs|java|kt|kts|cs|cpp|cc|c|h|hpp|rb|php|swift|vue|svelte|toml|ya?ml|css|scss|html|sh|bash|bats|sql|ps1|psm1|psd1|mk)$/i;
const SEARCH_FILE_NAMES=/^(?:(?:Dockerfile|Containerfile)(?:\.[A-Za-z0-9_-]+)*|(?:GNU)?[Mm]akefile|Jenkinsfile|Procfile|requirements(?:[-_.][A-Za-z0-9_.-]+)?\.txt)$/;
// Named source evidence and explicit Scout scope use the same existing
// searchable text-file extension policy (including docs/Swift/config/etc.).
// A name is a locator, not admission; source.read still owns path and access.
function namedSourcePaths(text){
  const tokens=String(text||"").match(/[A-Za-z0-9_./-]+/g)||[];
  return [...new Set(tokens.map(value=>value.replace(/\.+$/,"")).filter(value=>SEARCH_EXT.test(value)||SEARCH_FILE_NAMES.test(path.posix.basename(value))))];
}
const TS_JS_EXT=/\.(?:[cm]?[jt]sx?)$/i;
const SKIP_DIRS=new Set([".git","node_modules","dist","build","coverage",".next",".cache","runtime"]);
const {readPublicGitHubSource,matchesPublicGitHubSource}=require("../adapters/public-github-source.js");
// Static analysis is an existing bounded read-only capability backed by
// static-analysis-runtime.js. Keep it in the same base Tool surface as the
// source/test inspectors so role admission and actual execution cannot drift.
const AVAILABLE_TOOLS=Object.freeze(["source.read","source.search","symbol.lookup","dependency.map","source.structure","test.inventory","static.analysis","evidence.read","knowledge.search","authority.search","authority.github.read"]);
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
// Source positions remain UTF-16 code-unit offsets (including LSP). A
// bounded JSON/SDK page must not contain an isolated surrogate from a
// valid UTF-8 source. Shorten only a split end; the returned cursor is the
// exact next code-unit position, so following it cannot lose any bytes.
function splitsSourceCodePoint(text,offset){
  if(offset<=0||offset>=text.length)return false;
  const left=text.charCodeAt(offset-1),right=text.charCodeAt(offset);
  return left>=0xD800&&left<=0xDBFF&&right>=0xDC00&&right<=0xDFFF;
}
function sourcePageEnd(text,start,maxChars){
  const end=Math.min(text.length,start+Math.trunc(maxChars));
  return splitsSourceCodePoint(text,end)?end-1:end;
}
function readText(repo,rel,{maxChars=12000,offsetChars=null}={}){
  const {safe,full,st}=resolveSafeFile(repo,rel);if(st.size>1024*1024)throw new Error(`READ_FILE_TOO_LARGE:${safe}`);
  const raw=fs.readFileSync(full);if(raw.includes(0))throw new Error(`READ_BINARY_FILE:${safe}`);
  // Hash identifies original bytes, so never register silently replacement-
  // decoded text as exact source. Preserve UTF-8 BOM and valid U+FFFD; other
  // encodings require an explicitly supported decoder, not approximation.
  let text;try{text=new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(raw);}catch{throw new Error(`READ_SOURCE_ENCODING_UNSUPPORTED:${safe}`);}
  if(offsetChars===null){const end=sourcePageEnd(text,0,maxChars);return {path:safe,sha256:sha256(raw),size:raw.length,content:text.slice(0,end),truncated:end<text.length};}
  if(!Number.isSafeInteger(offsetChars)||offsetChars<0||offsetChars>text.length||splitsSourceCodePoint(text,offsetChars))throw new Error("READ_SOURCE_OFFSET_INVALID");
  const end=sourcePageEnd(text,offsetChars,maxChars);
  if(end<=offsetChars&&offsetChars<text.length)throw new Error("READ_SOURCE_PAGE_TOO_SMALL");
  return {path:safe,sha256:sha256(raw),size:raw.length,content:text.slice(offsetChars,end),truncated:offsetChars>0||end<text.length,offset_chars:offsetChars,next_offset_chars:end<text.length?end:null,source_length_chars:text.length};
}
function searchPrefixRoot(repo,prefix){
  if(prefix===undefined)return repo;
  if(typeof prefix!=="string"||!prefix||prefix.length>512||/[\x00-\x1f\x7f:\\]/.test(prefix)||path.posix.isAbsolute(prefix)||prefix.split("/").some(part=>!part||part==="."||part===".."))throw Error("SOURCE_SEARCH_PREFIX_INVALID");
  if(blockedReadPath(prefix)||prefix.split("/").some(part=>SKIP_DIRS.has(part)||part.toLowerCase()==="secrets")||dependencyPathHasSymlink(repo,prefix))throw Error("SOURCE_SEARCH_PREFIX_NOT_ADMITTED");
  const full=path.join(fs.realpathSync(repo),prefix);
  try{if(!fs.lstatSync(full).isDirectory())throw Error();if(fs.realpathSync(full)!==full)throw Error();}catch{throw Error("SOURCE_SEARCH_PREFIX_UNAVAILABLE");}
  return full;
}
function walkFiles(repo,{maxFiles=500,coverage=null,pathPrefix=undefined,jsTsOnly=false,pythonOnly=false,maxDirectories=Infinity}={}){
  const out=[];const stack=[searchPrefixRoot(repo,pathPrefix)];let directories=0;
  while(stack.length&&out.length<maxFiles&&directories<maxDirectories){
    directories++;
    const dir=stack.pop();let entries=[];try{entries=fs.readdirSync(dir,{withFileTypes:true});}catch{if(coverage)coverage.directory_errors++;continue;}
    entries.sort((a,b)=>a.name.localeCompare(b.name));
    for(const e of entries){
      if(out.length>=maxFiles)break;
      if(e.isDirectory()){const rel=path.relative(repo,path.join(dir,e.name)).replace(/\\/g,"/");if(SKIP_DIRS.has(e.name)||isParentOwnedSourcePath(rel)||(pythonOnly&&blockedReadPath(rel)))continue;stack.push(path.join(dir,e.name));continue;}
      if(!e.isFile())continue;
      const rel=path.relative(repo,path.join(dir,e.name)).replace(/\\/g,"/");if(blockedReadPath(rel)||(pythonOnly?!rel.endsWith(".py"):jsTsOnly?!TS_JS_EXT.test(rel):(!SEARCH_EXT.test(rel)&&!SEARCH_FILE_NAMES.test(e.name))))continue;out.push(rel);
    }
  }
  if(coverage){coverage.file_limit_reached=out.length>=maxFiles;if(pythonOnly){coverage.directories_inspected=directories;coverage.directory_limit_reached=stack.length>0&&directories>=maxDirectories;}}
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
function excerpt(text,index,limit=900){
  let start=Math.max(0,index-250);
  // Keep an actual UTF-16 source locator unchanged while returning a
  // whole-code-point preview. The existing page bound still applies.
  if(splitsSourceCodePoint(text,start))start--;
  return text.slice(start,sourcePageEnd(text,start,limit));
}
function searchSource(repo,query,{limit=12,maxFiles=500,coverage=null,allMatches=false,pathPrefix=undefined}={}){
  const q=String(query||"").trim().toLowerCase();if(q.length<2)throw new Error("SOURCE_SEARCH_QUERY_REQUIRED");const hits=[];
  const receipt={schema:"debugai.source-search-coverage/v1",state:"INCOMPLETE",scope:"SEARCHABLE_REGULAR_FILES_ONLY",repository_absence_proven:false,query:q,max_files:maxFiles,match_limit:limit,max_content_chars:128000,file_limit_reached:false,match_limit_reached:false,directory_errors:0,read_errors:0,truncated_files:0,inspected_paths:[],excluded_directories:[...SKIP_DIRS],excluded_root_directories:[...PARENT_OWNED_SOURCE_ROOTS],search_extensions:SEARCH_EXT.source,search_file_names:SEARCH_FILE_NAMES.source};
  const files=walkFiles(repo,{maxFiles,coverage:receipt,pathPrefix}),additional=[];if(pathPrefix!==undefined)receipt.path_prefix=pathPrefix;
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
  // A dot in an extensionless module stem (user.service, schema.v2)
  // is not a known explicit file suffix. Preserve exact source/data names
  // while considering the same bounded JS/TS alternatives for other stems.
  const explicitExt=SEARCH_EXT.test(rel)||/\.(?:txt|csv|xml|node|wasm|svg|png|jpe?g|gif|webp|ico|pdf|less|sass|styl|map)$/i.test(rel);
  const options=explicitExt?[rel]:[rel,...LOCAL_DEPENDENCY_EXT.map(ext=>rel+ext),...LOCAL_DEPENDENCY_EXT.map(ext=>rel+"/index"+ext)];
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
function resolveLocalDependencyCandidate(repo,sourcePath,specifier){
    if(!specifier.startsWith("."))return{specifier,status:"NOT_LOCAL"};
    const options=dependencyCandidatePaths(sourcePath,specifier);
    if(!options)return{specifier,status:"BLOCKED_OUTSIDE_REPO"};
    const matches=[];let unverified=false;
    for(const rel of options){
      // An already verified exact regular file cannot contain index children.
      // Do not mistake ENOTDIR underneath it for an unverified competing path.
      if(matches[0]?.path===options[0]&&rel.startsWith(options[0]+"/"))continue;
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
}
// Only the explicit extension substitutions proven by the existing pinned
// TS7 NodeNext fixture. Keep literal path observations separate: no tsconfig,
// alias, declaration, compiler preference or runtime resolution is inferred.
const TS_SOURCE_SUBSTITUTION_AUTHORITY="TYPESCRIPT_SOURCE_SUBSTITUTION_CANDIDATE_NOT_RUNTIME_RESOLUTION";
function tsSourceSubstitutionSpecifier(sourcePath,specifier){
  if(!/\.(?:ts|tsx|mts|cts)$/.test(sourcePath)||!specifier.startsWith("."))return null;
  const match=/\.(js|mjs|cjs)$/.exec(specifier);
  return match?specifier.slice(0,-match[0].length)+({js:".ts",mjs:".mts",cjs:".cts"}[match[1]]):null;
}
function typescriptSourceCandidate(repo,sourcePath,specifier,literal){
  const alternate=tsSourceSubstitutionSpecifier(sourcePath,specifier);
  if(!alternate||!["UNRESOLVED_WITHIN_BOUNDED_SCOPE","SINGLE_LOCAL_CANDIDATE"].includes(literal.status))return null;
  // The alternate uses the existing exact-suffix resolver: one extra
  // candidate at most for these explicit imports, same path/symlink fence.
  const found=resolveLocalDependencyCandidate(repo,sourcePath,alternate);
  if(!["SINGLE_LOCAL_CANDIDATE","BLOCKED_OR_UNVERIFIED"].includes(found.status))return null;
  return {specifier,status:found.status,literal_status:literal.status,
    ...(literal.status==="SINGLE_LOCAL_CANDIDATE"?{literal_candidate:{path:literal.path,sha256:literal.sha256}}:{}),
    ...(found.status==="SINGLE_LOCAL_CANDIDATE"?{path:found.path,sha256:found.sha256}:{}),
    authority:TS_SOURCE_SUBSTITUTION_AUTHORITY,source_semantics_verified:false,coverage:"EXACT_SUFFIX_ALTERNATIVE_ONLY_OTHER_FORMS_NOT_SEARCHED"};
}
// Python's existing CP311 standard-library parser is used as a locator only.
const PYTHON_AST_LOCATOR=String.raw`import ast,io,json,sys,tokenize
if sys.version_info[:2] != (3,11):
    sys.exit(3)
source=sys.stdin.buffer.read(100001)
if len(source)>100000:
    sys.exit(4)
try:
    encoding,_=tokenize.detect_encoding(io.BytesIO(source).readline)
    if encoding!="utf-8":
        sys.exit(6)
    tree=ast.parse(source.decode("utf-8"),filename="<admitted-source>",mode="exec")
except (SyntaxError,ValueError,RecursionError,UnicodeError):
    sys.exit(5)
rows=[]
for n in ast.walk(tree):
    if isinstance(n,(ast.Import,ast.ImportFrom)):
        rows.append(dict(kind=type(n).__name__,module=getattr(n,"module",None),level=getattr(n,"level",0),names=[a.name for a in n.names],line=n.lineno,col=n.col_offset,endline=n.end_lineno,endcol=n.end_col_offset))
rows.sort(key=lambda r:(r["line"],r["col"]))
print(json.dumps(dict(count=len(rows),rows=rows[:128]),ensure_ascii=True,separators=(",",":")))
`;
function pythonImportOffset(source,line,col){
  const lines=source.match(/[^\r\n]*(?:\r\n|\r|\n|$)/g);
  if(!Number.isSafeInteger(line)||line<1||line>lines.length||!Number.isSafeInteger(col)||col<0)throw Error("PYTHON_IMPORT_POSITION_INVALID");
  const current=lines[line-1],bytes=Buffer.from(current,"utf8");
  if(col>bytes.length)throw Error("PYTHON_IMPORT_POSITION_INVALID");
  const segment=new TextDecoder("utf8",{fatal:true}).decode(bytes.subarray(0,col));
  return lines.slice(0,line-1).reduce((n,s)=>n+s.length,0)+segment.length;
}
function assertPythonImportPath(repo,rel){
  if(typeof rel!=="string"||!rel.endsWith(".py")||rel.split("/").some(p=>!p||p==="."||p===".."||SKIP_DIRS.has(p))||/[\x00-\x1f\x7f:\\]/.test(rel)||blockedReadPath(rel)||dependencyPathHasSymlink(repo,rel))throw Error("PYTHON_IMPORT_PATH_NOT_ADMITTED");
}
// An explicit source root is a caller-selected lookup scope, not evidence
// that Python will use that root at runtime. Reuse the existing directory
// admission checks; "." explicitly denotes the already admitted repo.
function pythonAbsoluteSourceRoot(repo,root){
  if(root===undefined)return null;
  if(root===".")return root;
  searchPrefixRoot(repo,root);return root;
}
function pythonImportMap(repo,args,{targetPath=null,timeoutMs=3000,probeBudget=null,deadline=Infinity}={}){
  const rel=args.path;assertPythonImportPath(repo,rel);
  const sourceRoot=pythonAbsoluteSourceRoot(repo,args.source_root);
  if(!/^[a-f0-9]{64}$/.test(args.expected_sha256||""))throw Error("PYTHON_IMPORT_SOURCE_HASH_REQUIRED");
  const source=readText(repo,rel,{maxChars:100000});
  if(source.sha256!==args.expected_sha256)throw Error("PYTHON_IMPORT_SOURCE_HASH_MISMATCH");
  if(source.truncated||source.size>100000||sha256(Buffer.from(source.content,"utf8"))!==source.sha256)throw Error("PYTHON_IMPORT_SOURCE_ENCODING_OR_LIMIT");
  // Owner-only runtime path, never from the Tool request. The original
  // debug-ai image may lack Python; fail closed rather than execute a fallback.
  const interpreter=process.env.DEBUG_AI_PYTHON_AST_COMMAND||"/opt/lord-pydantic/bin/python";
  if(!path.isAbsolute(interpreter))throw Error("PYTHON_IMPORT_PARSER_UNAVAILABLE");
  const parseWindow=deadline-Date.now();if(parseWindow<=0)throw Error("PYTHON_IMPORT_WINDOW_EXHAUSTED");
  const result=require("node:child_process").spawnSync(interpreter,["-I","-S","-B","-c",PYTHON_AST_LOCATOR],{cwd:__dirname,input:source.content,encoding:"utf8",env:{PATH:"/usr/bin:/bin",LC_ALL:"C.UTF-8"},timeout:Math.min(timeoutMs,parseWindow),maxBuffer:256*1024,shell:false});
  if(result.status!==0||result.error)throw Error(result.status===5?"PYTHON_IMPORT_PARSE_FAILED":result.status===6?"PYTHON_IMPORT_SOURCE_ENCODING_OR_LIMIT":"PYTHON_IMPORT_PARSER_UNAVAILABLE");
  let parsed;try{parsed=JSON.parse(result.stdout);}catch{throw Error("PYTHON_IMPORT_PARSER_OUTPUT_INVALID");}
  if(!Number.isSafeInteger(parsed.count)||parsed.count<0||!Array.isArray(parsed.rows)||parsed.rows.length!==Math.min(parsed.count,128))throw Error("PYTHON_IMPORT_PARSER_OUTPUT_INVALID");
  let remainingProbes=128,candidate_limit_reached=false;
  const imports=parsed.rows.map(row=>{
    const offset_chars=pythonImportOffset(source.content,row.line,row.col),end_offset_chars=pythonImportOffset(source.content,row.endline,row.endcol);
    if(end_offset_chars<=offset_chars||end_offset_chars>source.content.length)throw Error("PYTHON_IMPORT_POSITION_INVALID");
    const record={kind:row.kind,module:row.module,level:row.level,names:row.names.slice(0,128),names_truncated:row.names.length>128,offset_chars,end_offset_chars,candidates:[],status:"ABSOLUTE_IMPORT_UNRESOLVED"};
    const absolute=row.level===0;
    if(absolute&&sourceRoot===null||!absolute&&row.kind!=="ImportFrom")return record;
    let base=absolute?sourceRoot:path.posix.dirname(rel);
    if(!absolute)for(let i=1;i<row.level;i++){if(base==="."){record.status="BLOCKED_OUTSIDE_REPO";return record;}base=path.posix.dirname(base);}
    // Only literal module locations are proposed. Absolute imports require
    // an explicit repo directory; never apply sys.path or import a module.
    // `from pkg import name` may name an attribute OR a child module. Keep
    // the existing base module candidate and probe that literal child only
    // under the same bounded resolver. A candidate file is not import proof.
    const namedSubmodules=row.kind==="ImportFrom"?row.names.filter(n=>n!=="*"):[];
    const modules=[...new Set(row.kind==="Import"?row.names:row.module?[row.module,...namedSubmodules.map(n=>row.module+"."+n)]:absolute?[]:["",...namedSubmodules])];
    const candidateOptions=mod=>{const stem=path.posix.join(base,mod.replace(/\./g,"/"));return mod?[stem+".py",stem+"/__init__.py"]:[path.posix.join(stem,"__init__.py")];};
    let unverified=false,limited=modules.length>128;
    if(targetPath&&!modules.slice(0,128).some(mod=>candidateOptions(mod).includes(targetPath))){
      if(limited){candidate_limit_reached=true;record.candidate_limit_reached=true;record.status="CANDIDATE_PROBE_LIMIT_REACHED";}
      else record.status="NOT_TARGET_LITERAL_CANDIDATE";
      return record;
    }
    const seenCandidates=new Set();
    for(const mod of modules.slice(0,128)){
      const options=candidateOptions(mod);
      for(const p of options){
        if(seenCandidates.has(p))continue;seenCandidates.add(p);
        if(Date.now()>=deadline||remainingProbes<=0||probeBudget&&probeBudget.remaining<=0){limited=true;break;}remainingProbes--;if(probeBudget)probeBudget.remaining--;
        if(blockedReadPath(p)||p.split("/").some(x=>SKIP_DIRS.has(x))||dependencyPathHasSymlink(repo,p)){unverified=true;continue;}
        try{const target=readText(repo,p,{maxChars:1});record.candidates.push({path:target.path,sha256:target.sha256});}catch(e){if(!String(e.message).startsWith("READ_FILE_NOT_FOUND:"))unverified=true;}
      }
    }
    if(limited){candidate_limit_reached=true;record.candidate_limit_reached=true;}
    // Do not publish candidates from a partially blocked resolution.
    if(unverified){record.candidates=[];record.status="BLOCKED_OR_UNVERIFIED";}
    else record.status=limited?"CANDIDATE_PROBE_LIMIT_REACHED":record.candidates.length?(absolute?"BOUNDED_EXPLICIT_ROOT_ABSOLUTE_MODULE_CANDIDATES":"BOUNDED_RELATIVE_MODULE_CANDIDATES"):"UNRESOLVED_WITHIN_BOUNDED_SCOPE";
    return record;
  });
  if(dependencyPathHasSymlink(repo,rel)||readText(repo,rel,{maxChars:1}).sha256!==source.sha256)throw Error("PYTHON_IMPORT_SOURCE_CHANGED");
  return {schema:"debugai.python-import-locator/v1",path:source.path,sha256:source.sha256,parser:"CPython-3.11-ast.parse",imports,coverage:{state:"INCOMPLETE",scope:"EXACT_SOURCE_STATIC_IMPORT_STATEMENTS",...(sourceRoot===null?{}:{absolute_candidate_source_root:sourceRoot}),source_import_statements:parsed.count,returned_import_statements:imports.length,statement_limit_reached:parsed.count>imports.length,max_source_bytes:100000,max_statements:128,max_candidate_probes:128,candidate_probes:128-remainingProbes,candidate_limit_reached,runtime_import_verified:false,source_semantics_verified:false,repository_absence_proven:false,note:"AST statements and literal candidate files only; from-import names may be attributes or submodules. Package roots, actual import resolution, dynamic imports, transitive relations and execution remain unverified."}};
}
// Incoming Python lookup uses the same CP311 AST and candidate resolver,
 // but only probes actual literal relative or explicitly rooted absolute statements that might name this target.
function incomingPythonImportMap(repo,args){
  assertPythonImportPath(repo,args.path);
  const sourceRoot=pythonAbsoluteSourceRoot(repo,args.source_root);
  if(!/^[a-f0-9]{64}$/.test(args.expected_sha256||""))throw Error("PYTHON_IMPORT_SOURCE_HASH_REQUIRED");
  if(typeof args.path_prefix!=="string"||!args.path_prefix)throw Error("PYTHON_INCOMING_SCOPE_REQUIRED");
  if(args.max_files!==undefined&&(!Number.isSafeInteger(args.max_files)||args.max_files<1||args.max_files>20)||args.limit!==undefined&&(!Number.isSafeInteger(args.limit)||args.limit<1||args.limit>20))throw Error("PYTHON_INCOMING_BUDGET_INVALID");
  const target=readText(repo,args.path,{maxChars:1});
  if(target.sha256!==args.expected_sha256)throw Error("PYTHON_IMPORT_SOURCE_HASH_MISMATCH");
  const maxFiles=args.max_files??12,limit=args.limit??12,deadline=Date.now()+6000,incoming_candidates=[],probeBudget={remaining:128};
  const coverage={state:"INCOMPLETE",scope:sourceRoot===null?"BOUNDED_INCOMING_PYTHON_RELATIVE_AST_IMPORT_CANDIDATES":"BOUNDED_INCOMING_PYTHON_AST_IMPORT_CANDIDATES",...(sourceRoot===null?{}:{absolute_candidate_source_root:sourceRoot}),path_prefix:args.path_prefix,max_files:maxFiles,max_directories:128,max_parser_attempts:maxFiles,parser_attempts:0,max_parser_window_ms:6000,max_candidate_probes:128,candidate_limit:limit,candidate_limit_reached:false,directory_errors:0,unverified_source_files:0,source_statement_limit_files:0,source_candidate_limit_files:0,unverified_target_statements:0,parser_window_reached:false,inspected_paths:[],runtime_import_verified:false,source_semantics_verified:false,repository_absence_proven:false,call_edges_verified:false};
  const files=walkFiles(repo,{maxFiles:maxFiles+1,coverage,pathPrefix:args.path_prefix,pythonOnly:true,maxDirectories:128});
  // The extra discovery entry records a real cap, not a parser call.
  coverage.file_limit_reached=files.length>maxFiles;
  for(const rel of files.slice(0,maxFiles)){
    if(incoming_candidates.length>=limit){coverage.candidate_limit_reached=true;break;}
    const remaining=deadline-Date.now();if(remaining<=0){coverage.parser_window_reached=true;break;}
    if(rel===target.path)continue;
    let source,mapped;
    try{
      assertPythonImportPath(repo,rel);
      source=readText(repo,rel,{maxChars:1});
      coverage.parser_attempts++;
      mapped=pythonImportMap(repo,{path:rel,expected_sha256:source.sha256,...(sourceRoot===null?{}:{source_root:sourceRoot})},{targetPath:target.path,timeoutMs:Math.min(3000,remaining),probeBudget,deadline});
    }catch(error){
      if(error?.message==="PYTHON_IMPORT_PARSER_UNAVAILABLE"&&Date.now()<deadline)throw error;
      coverage.unverified_source_files++;continue;
    }
    coverage.inspected_paths.push({path:rel,sha256:source.sha256});
    if(mapped.coverage.statement_limit_reached)coverage.source_statement_limit_files++;
    if(mapped.coverage.candidate_limit_reached)coverage.source_candidate_limit_files++;
    for(const row of mapped.imports){
      if(incoming_candidates.length>=limit){coverage.candidate_limit_reached=true;break;}
      if(row.status==="BLOCKED_OR_UNVERIFIED"||row.status==="CANDIDATE_PROBE_LIMIT_REACHED"){coverage.unverified_target_statements++;continue;}
      const hit=row.candidates.find(item=>item.path===target.path);if(!hit)continue;
      if(hit.sha256!==target.sha256)throw Error("PYTHON_IMPORT_TARGET_CHANGED");
      incoming_candidates.push({source_path:rel,source_sha256:source.sha256,target_path:target.path,target_sha256:target.sha256,module:row.module,level:row.level,names:row.names,names_truncated:row.names_truncated,offset_chars:row.offset_chars,end_offset_chars:row.end_offset_chars,resolution_candidates:row.candidates,authority:row.level===0?"STATIC_AST_ABSOLUTE_MODULE_CANDIDATE_NOT_RUNTIME_IMPORT":"STATIC_AST_RELATIVE_MODULE_CANDIDATE_NOT_RUNTIME_IMPORT"});
    }
  }
  if(Date.now()>=deadline)coverage.parser_window_reached=true;
  if(dependencyPathHasSymlink(repo,target.path)||readText(repo,target.path,{maxChars:1}).sha256!==target.sha256)throw Error("PYTHON_IMPORT_TARGET_CHANGED");
  coverage.candidate_probes=128-probeBudget.remaining;coverage.candidate_probe_budget_exhausted=probeBudget.remaining===0;coverage.discovered_files=files.length;coverage.inspected_files=coverage.inspected_paths.length;coverage.candidates=incoming_candidates.length;
  return {schema:"debugai.python-incoming-import-locator/v1",path:target.path,sha256:target.sha256,direction:"incoming",parser:"CPython-3.11-ast.parse",incoming_candidates,coverage};
}
function localDependencyMap(repo,sourcePath){
  const source=readText(repo,sourcePath,{maxChars:100000});
  const specifiers=extractSpecifiers(source.content).slice(0,128);
  const local_candidates=specifiers.map(specifier=>resolveLocalDependencyCandidate(repo,source.path,specifier));
  const typescript_source_candidates=local_candidates.map(literal=>typescriptSourceCandidate(repo,source.path,literal.specifier,literal)).filter(Boolean);
  return{
    path:source.path,sha256:source.sha256,specifiers,local_candidates,...(typescript_source_candidates.length?{typescript_source_candidates}:{}),
    coverage:{
      schema:"debugai.dependency-map-coverage/v1",state:"INCOMPLETE",
      scope:"LITERAL_RELATIVE_IMPORT_JS_TS_HEURISTIC",source_truncated:source.truncated,
      max_content_chars:100000,max_specifiers:128,specifier_limit_possible:specifiers.length>=128,
      repository_absence_proven:false,source_semantics_verified:false,
      note:"Regex specifiers and bounded extension checks yield file candidates only, not confirmed imports, transitive closure or call paths."
    }
  };
}
// Reverse navigation reuses the existing exact literal candidate resolver.
// Even a single candidate is NOT proof of a resolved compiler/runtime edge.
function incomingDependencyMap(repo,targetPath,{maxFiles=500,limit=12,pathPrefix=undefined}={}){
  if(typeof targetPath!=="string"||!targetPath||/[\x00-\x1f\x7f:\\]/.test(targetPath)||targetPath.split("/").some(p=>!p||p==="."||p===".."))throw Error("DEPENDENCY_MAP_TARGET_INVALID");
  const normalized=normalizeRel(targetPath);
  if(blockedReadPath(normalized)||normalized.split("/").some(p=>SKIP_DIRS.has(p))||dependencyPathHasSymlink(repo,normalized))throw Error("DEPENDENCY_MAP_TARGET_NOT_ADMITTED");
  const target=readText(repo,normalized,{maxChars:100000});
  const coverage={schema:"debugai.dependency-map-coverage/v1",state:"INCOMPLETE",scope:"INCOMING_LITERAL_RELATIVE_IMPORT_JS_TS_HEURISTIC",...(pathPrefix!==undefined?{path_prefix:pathPrefix}:{}),
    repository_absence_proven:false,source_semantics_verified:false,call_edges_verified:false,max_files:maxFiles,candidate_limit:limit,max_content_chars:100000,max_specifiers_per_file:128,file_limit_reached:false,candidate_limit_reached:false,directory_errors:0,read_errors:0,truncated_files:0,observed_unique_specifier_ceiling_files:0,extractor_coverage:"BOUNDED_DEDUPLICATED_LITERAL_SPECIFIERS_NOT_COMPLETENESS",unverified_target_specifiers:0,inspected_paths:[],
    note:"Bounded direct lexical import or re-export candidates only; inspect actual importer source and use existing LSP for semantic relationships. Comments, compiler aliases, dynamic imports, unsearched files, ambiguity and execution remain unknown."};
  const files=walkFiles(repo,{maxFiles,coverage,pathPrefix,jsTsOnly:true}),incoming_candidates=[];
  for(const rel of files){
    if(incoming_candidates.length>=limit){coverage.candidate_limit_reached=true;break;}
    if(rel===target.path)continue;
    let source;try{source=readText(repo,rel,{maxChars:coverage.max_content_chars});}catch{coverage.read_errors++;continue;}
    coverage.inspected_paths.push(rel);if(source.truncated)coverage.truncated_files++;
    const specifiers=extractSpecifiers(source.content).slice(0,coverage.max_specifiers_per_file);
    if(specifiers.length>=coverage.max_specifiers_per_file)coverage.observed_unique_specifier_ceiling_files++;
    for(const specifier of specifiers){
      if(incoming_candidates.length>=limit){coverage.candidate_limit_reached=true;break;}
      if(!specifier.startsWith("."))continue;
      const literalTarget=dependencyCandidatePaths(source.path,specifier)?.includes(target.path),alternate=tsSourceSubstitutionSpecifier(source.path,specifier);
      const substitutionTarget=alternate&&dependencyCandidatePaths(source.path,alternate)?.includes(target.path);
      if(!literalTarget&&!substitutionTarget)continue;
      const resolved=resolveLocalDependencyCandidate(repo,source.path,specifier);
      if(resolved.status==="BLOCKED_OR_UNVERIFIED"){coverage.unverified_target_specifiers++;continue;}
      if(!literalTarget&&substitutionTarget){
        const candidate=typescriptSourceCandidate(repo,source.path,specifier,resolved);
        if(candidate?.status!=="SINGLE_LOCAL_CANDIDATE"||candidate.path!==target.path){coverage.unverified_target_specifiers++;continue;}
        if(candidate.sha256!==target.sha256)throw Error("DEPENDENCY_MAP_TARGET_CHANGED");
        incoming_candidates.push({source_path:source.path,source_sha256:source.sha256,specifier,status:candidate.status,target_path:target.path,target_sha256:target.sha256,
          literal_status:candidate.literal_status,...(candidate.literal_candidate?{literal_candidate:candidate.literal_candidate}:{}),authority:candidate.authority,source_semantics_verified:false,substitution_coverage:candidate.coverage});
        continue;
      }
      const candidates=resolved.status==="SINGLE_LOCAL_CANDIDATE"?[{path:resolved.path,sha256:resolved.sha256}]:resolved.status==="AMBIGUOUS_LOCAL_CANDIDATES"?resolved.candidates:[];
      const match=candidates.find(c=>c.path===target.path);
      if(!match){coverage.unverified_target_specifiers++;continue;}
      if(match.sha256!==target.sha256)throw Error("DEPENDENCY_MAP_TARGET_CHANGED");
      incoming_candidates.push({source_path:source.path,source_sha256:source.sha256,specifier,status:resolved.status,target_path:target.path,target_sha256:target.sha256,...(resolved.status==="AMBIGUOUS_LOCAL_CANDIDATES"?{resolution_candidates:candidates}:{}),authority:"LEXICAL_INCOMING_CANDIDATE_NOT_CALL_EDGE"});
    }
  }
  if(incoming_candidates.length>=limit)coverage.candidate_limit_reached=true;
  if(dependencyPathHasSymlink(repo,normalized)||readText(repo,normalized,{maxChars:1}).sha256!==target.sha256)throw Error("DEPENDENCY_MAP_TARGET_CHANGED");
  coverage.discovered_files=files.length;coverage.inspected_files=coverage.inspected_paths.length;coverage.candidates=incoming_candidates.length;
  return {path:target.path,sha256:target.sha256,direction:"incoming",incoming_candidates,coverage};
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
  const mentioned=namedSourcePaths(request||failure?.message||"");
  const records=[],unavailable=[];let inventory=null;
  try{inventory=testInventory(repo);records.push({kind:"initial_test_inventory",value:inventory});}
  catch(error){if(!String(error?.message||"").startsWith("READ_FILE_NOT_FOUND:"))throw error;}
  const configuredTest=inventory?.checks?.find(item=>item.name==="test"&&item.configured);
  // A wildcard token is a pattern, not a literal caller path. Keep the
  // existing lexical path hints within plain segments; do not expand globs.
  const literalTestPaths=String(configuredTest?.command||"").split(/[\s"']+/).filter(token=>!/[?*\[\]{}]|[@+!]\(/.test(token)).flatMap(token=>token.match(/[A-Za-z0-9_./-]+\.(?:[cm]?[jt]sx?|py)\b/g)||[]);
  const testPaths=[...literalTestPaths,...(inventory?.python?.snapshot_required_paths||inventory?.python?.required_paths||[]),...(inventory?.checks?.find(item=>item.name==="typecheck"&&item.configured&&item.required_paths)?.required_paths||[])];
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
// An LSP range is navigation, not proof of a runtime call. On explicit
// request, verify the actual target token and exact source hash at that range.
function bindTargetLocations(root,locations,symbol,cache=new Map()){
  let matched=0,unverified=0;
  const rows=locations.map(location=>{
    const unavailable=reason=>{unverified++;return {...location,target_binding:{status:"UNVERIFIED_TARGET_RANGE",reason}};};
    if(!TS_JS_EXT.test(location.path))return unavailable("TARGET_LANGUAGE_UNSUPPORTED");
    if(!cache.has(location.path)){
      let source=null;
      try{if(!dependencyPathHasSymlink(root,location.path))source=readText(root,location.path,{maxChars:1024*1024});}catch{}
      cache.set(location.path,source&&!source.truncated?source:null);
    }
    const source=cache.get(location.path);if(!source)return unavailable("TARGET_SOURCE_UNAVAILABLE");
    const start=utf16PositionOffset(source.content,location.range?.start),end=utf16PositionOffset(source.content,location.range?.end);
    if(start===null||end===null||end!==start+symbol.length||!exactSymbolAt(source.content,symbol,start))return unavailable("LSP_RANGE_SYMBOL_MISMATCH");
    matched++;
    return {...location,target_binding:{status:"EXACT_TARGET_IDENTIFIER_RANGE",sha256:source.sha256,offset_chars:start,end_offset_chars:end,authority:"EXACT_LSP_TARGET_BYTES_NOT_CALL_EDGE"}};
  });
  return {rows,matched,unverified};
}
// Use the existing TS7 call-hierarchy provider only with its own prepared
// item. All local names and call-site ranges must bind exact source bytes.
// This is a compiler-reported static relation, never observed runtime work.
function bindHierarchyItem(root,item,cache){
  if(typeof item?.name!=="string"||!item.name||item.name.length>300||typeof item.uri!=="string"||!item.uri.startsWith("file:"))return null;
  let location;try{location=repoRelativeLocation(root,normalizeLocations({uri:item.uri,range:item.selectionRange})[0]);}catch{return null;}
  if(!location)return null;
  const binding=bindTargetLocations(root,[location],item.name,cache).rows[0].target_binding;
  if(binding.status!=="EXACT_TARGET_IDENTIFIER_RANGE")return null;
  const source=cache.get(location.path),start=utf16PositionOffset(source.content,item.range?.start),end=utf16PositionOffset(source.content,item.range?.end);
  if(start===null||end===null||start>binding.offset_chars||end<binding.end_offset_chars)return null;
  return {path:location.path,name:item.name,sha256:binding.sha256,offset_chars:binding.offset_chars,end_offset_chars:binding.end_offset_chars,body_start_chars:start,body_end_chars:end};
}
async function boundCallHierarchy(root,client,file,symbol,sourceBinding,mode){
  if(client.callHierarchySupported!==true||typeof client.prepareCallHierarchy!=="function"||typeof client[mode==="incoming_calls"?"incomingCalls":"outgoingCalls"]!=="function")throw Error("SYMBOL_CALL_HIERARCHY_UNSUPPORTED");
  const authority="LSP_STATIC_CALL_HIERARCHY_SOURCE_BOUND_NOT_RUNTIME_CALL",cache=new Map();
  const coverage={schema:"debugai.lsp-static-call-hierarchy-coverage/v1",repository_absence_proven:false,runtime_call_verified:false,max_edges:128,max_call_sites:128,prepared_items:0,unverified_edges:0,unverified_call_sites:0,edge_limit_reached:false,call_site_limit_reached:false};
  const result={authority,status:"ROOT_UNVERIFIED",root:null,edges:[],coverage};
  const prepared=await client.prepareCallHierarchy(file,symbol,sourceBinding.source_offset_chars);
  if(!Array.isArray(prepared)){return result;}
  coverage.prepared_items=prepared.length;
  if(prepared.length!==1){result.status=prepared.length>1?"ROOT_AMBIGUOUS":"ROOT_UNVERIFIED";return result;}
  const raw=prepared[0],entry=raw?.name===symbol?bindHierarchyItem(root,raw,cache):null;
  if(!entry)return result;
  result.root=entry;
  const incoming=mode==="incoming_calls",calls=await client[incoming?"incomingCalls":"outgoingCalls"](raw);
  if(!Array.isArray(calls)){result.status="CALL_HIERARCHY_UNVERIFIED";return result;}
  coverage.returned_edges=calls.length;coverage.edge_limit_reached=calls.length>coverage.max_edges;
  let attemptedSites=0;
  for(const call of calls.slice(0,coverage.max_edges)){
    const other=bindHierarchyItem(root,incoming?call?.from:call?.to,cache);
    if(!other||!Array.isArray(call?.fromRanges)||!call.fromRanges.length){coverage.unverified_edges++;continue;}
    const caller=incoming?other:entry,callee=incoming?entry:other,sites=[];
    for(const range of call.fromRanges){
      if(attemptedSites>=coverage.max_call_sites){coverage.call_site_limit_reached=true;break;}
      attemptedSites++;
      const b=bindTargetLocations(root,[{path:caller.path,range}],callee.name,cache).rows[0].target_binding;
      if(b.status!=="EXACT_TARGET_IDENTIFIER_RANGE"||b.sha256!==caller.sha256||b.offset_chars<caller.body_start_chars||b.end_offset_chars>caller.body_end_chars){coverage.unverified_call_sites++;continue;}
      sites.push({path:caller.path,sha256:b.sha256,offset_chars:b.offset_chars,end_offset_chars:b.end_offset_chars,symbol:callee.name,authority:"EXACT_LSP_STATIC_CALL_SITE_BYTES_NOT_RUNTIME_CALL"});
    }
    if(!sites.length){coverage.unverified_edges++;continue;}
    result.edges.push({caller,callee,call_sites:sites,authority});
  }
  if(readText(root,entry.path,{maxChars:1}).sha256!==entry.sha256)throw Error("SYMBOL_CALL_HIERARCHY_ROOT_CHANGED");
  result.status=result.edges.length?"STATIC_CALL_SITES_BOUND":"NO_BOUND_STATIC_CALL_SITES_OBSERVED";
  return result;
}
async function symbolLookup(root,args,{lspFactory=(options)=>new TypeScript7LspClient(options)}={}){
  const mode=String(args?.mode||"definition");
  if(!["definition","references","document_symbols","incoming_calls","outgoing_calls"].includes(mode))throw new Error(`SYMBOL_MODE_INVALID:${mode}`);
  const item=resolveSafeFile(root,args?.path);
  if(!TS_JS_EXT.test(item.safe))throw new Error(`SYMBOL_LANGUAGE_UNSUPPORTED:${item.safe}`);
  const symbol=String(args?.symbol||"").trim();
  if(mode!=="document_symbols"&&!symbol)throw new Error("SYMBOL_NAME_REQUIRED");
  const hasOffset=Object.hasOwn(args,"offset_chars"),hasHash=Object.hasOwn(args,"expected_sha256");
  if(args.bind_locations!==undefined&&typeof args.bind_locations!=="boolean")throw Error("SYMBOL_TARGET_BINDING_INVALID");
  const bindLocations=args.bind_locations===true,callHierarchy=mode==="incoming_calls"||mode==="outgoing_calls";
  if(callHierarchy&&(!hasOffset||!hasHash))throw Error("SYMBOL_CALL_HIERARCHY_REQUIRES_SOURCE");
  if(bindLocations&&(mode==="document_symbols"||!hasOffset||!hasHash))throw Error("SYMBOL_TARGET_BINDING_REQUIRES_SOURCE");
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
    if((bindLocations||callHierarchy)&&client.positionEncoding!=="utf-16")throw Error("SYMBOL_TARGET_POSITION_ENCODING_UNSUPPORTED");
    if(typeof client.open==="function")client.open(item.full,languageIdFor(item.safe));
    if(mode==="document_symbols"){
      const symbols=await client.documentSymbols(item.full);
      return {path:item.safe,mode,symbols:sanitizeSymbols(symbols)};
    }
    if(callHierarchy){
      const hierarchy=await boundCallHierarchy(root,client,item.full,symbol,sourceBinding,mode);
      if(readText(root,item.safe,{maxChars:1}).sha256!==sourceBinding.source_sha256)throw Error("SYMBOL_SOURCE_CHANGED_DURING_LOOKUP");
      return {path:item.safe,mode,symbol:symbol.slice(0,300),...sourceBinding,hierarchy};
    }
    const offset=sourceBinding?.source_offset_chars??null;
    const locations=mode==="definition"?await client.definition(item.full,symbol,offset):await client.references(item.full,symbol,offset);
    if(sourceBinding&&readText(root,item.safe,{maxChars:1024*1024}).sha256!==sourceBinding.source_sha256)throw new Error("SYMBOL_SOURCE_CHANGED_DURING_LOOKUP");
    const normalized=[];let outsideRepoOmitted=0;
    for(const location of Array.isArray(locations)?locations:[]){const safe=repoRelativeLocation(root,location);if(safe)normalized.push(safe);else outsideRepoOmitted++;}
    const bounded=normalized.slice(0,128);
    if(bindLocations){
      const binding=bindTargetLocations(root,bounded,symbol);
      return {path:item.safe,mode,symbol:symbol.slice(0,300),locations:binding.rows,outside_repo_omitted:outsideRepoOmitted,...sourceBinding,target_binding_summary:{schema:"debugai.lsp-target-source-binding/v1",position_encoding:"utf-16",matched:binding.matched,unverified:binding.unverified,locations_truncated:normalized.length>bounded.length,repository_absence_proven:false,call_edges_verified:false}};
    }
    return {path:item.safe,mode,symbol:symbol.slice(0,300),locations:bounded,outside_repo_omitted:outsideRepoOmitted,...(sourceBinding||{})};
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
  const coverageHeader=coverage?JSON.stringify({search_coverage:{state:coverage.state,scope:coverage.scope,...(Object.hasOwn(coverage,"exact_source_required")?{exact_source_required:coverage.exact_source_required,content_claim_support:coverage.content_claim_support}:{}),...(Object.hasOwn(coverage,"path_prefix")?{path_prefix:coverage.path_prefix}:{}),repository_absence_proven:false,inspected_files:coverage.inspected_files,discovered_files:coverage.discovered_files,max_files:coverage.max_files,match_limit:coverage.match_limit,max_content_chars:coverage.max_content_chars,file_limit_reached:coverage.file_limit_reached,match_limit_reached:coverage.match_limit_reached,read_errors:coverage.read_errors,directory_errors:coverage.directory_errors,truncated_files:coverage.truncated_files}})+"\n":"";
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
function exactKbReadArgs(args,evidenceContext){
  const fail=code=>{throw Object.assign(Error(code),{code});};
  if(!args||typeof args!=="object"||Array.isArray(args)||Object.keys(args).some(k=>!["action","prior_evidence_id","knowledge_id","offset_chars","max_chars"].includes(k))||
    args.action!=="exact"||typeof args.prior_evidence_id!=="string"||typeof args.knowledge_id!=="string"||
    !Number.isSafeInteger(args.offset_chars)||args.offset_chars<0||
    (args.max_chars!==undefined&&(!Number.isSafeInteger(args.max_chars)||args.max_chars<1||args.max_chars>2400)))fail("KB_EXACT_ARGUMENTS_INVALID");
  const records=evidenceContext?.[EVIDENCE_CONTEXT]===true&&evidenceContext.records instanceof Map?evidenceContext.records:null;
  if(!records?.has(args.prior_evidence_id))fail("KB_EXACT_PRIOR_NOT_REGISTERED");
  const prior=records.get(args.prior_evidence_id);
  try{assertToolResultIntegrity(prior);}catch{fail("KB_EXACT_PRIOR_INVALID");}
  if(prior.tool!=="knowledge.search")fail("KB_EXACT_PRIOR_INVALID");
  const scope=prior.integrity?.search_coverage?.scope;
  let locator,expected=null;
  const identity=d=>({unit_sha256:d.unit_sha256,source_hashes:d.source_hashes,owner_source_sha256:d.owner_source_sha256,origin_repository:d.origin_repository,origin_commit:d.origin_commit,unit_length_chars:d.unit_length_chars});
  if(scope==="GACE_DEV_KB_RETURNED_HITS_ONLY"&&prior.integrity.search_coverage?.exact_source_required===true&&Array.isArray(prior.data)){
    const matches=prior.data.filter(d=>d.knowledge_id===args.knowledge_id&&d.kb_provider_id==="gace-dev-kb"&&d.evidence_scope==="LOCATOR_ONLY"&&d.content_claim_support===false);
    if(matches.length!==1)fail("KB_EXACT_LOCATOR_NOT_UNIQUE");
    locator=matches[0];
  }else if(scope==="GACE_DEV_KB_KNOWLEDGE_UNIT_EXCERPT_ONLY"&&prior.data?.schema==="gace.kb.owner-exact-excerpt/v1"&&prior.data.knowledge_id===args.knowledge_id&&
    prior.data.kb_provider_id==="gace-dev-kb"&&prior.data.evidence_scope==="KNOWLEDGE_UNIT_EXCERPT_ONLY"){
    if(prior.data.range?.next_offset_chars!==args.offset_chars)fail("KB_EXACT_CONTINUATION_RANGE_INVALID");
    locator=prior.data;expected=identity(prior.data);
  }else fail("KB_EXACT_PRIOR_INVALID");
  // Preserve the exact unit identity even when the caller repeats the prior
  // search locator instead of naming the last page. Conflicts are not guessed.
  for(const record of records.values()){
    if(record?.tool!=="knowledge.search"||record.integrity?.search_coverage?.scope!=="GACE_DEV_KB_KNOWLEDGE_UNIT_EXCERPT_ONLY")continue;
    try{assertToolResultIntegrity(record);}catch{fail("KB_EXACT_PRIOR_INVALID");}
    const d=record.data;
    if(d?.knowledge_id!==locator.knowledge_id||d?.source_ref!==locator.source_ref||d?.catalog_commit!==locator.catalog_commit)continue;
    const binding=identity(d);
    if(expected&&stableStringify(expected)!==stableStringify(binding))fail("KB_EXACT_SOURCE_AMBIGUOUS");
    expected=binding;
  }
  return {locator,expected,offset_chars:args.offset_chars,max_chars:args.max_chars??1200};
}
function createReadOnlyToolRuntime({repo,repoPolicy=new RepoPolicy(),tgserver=null,knowledgeOwner=undefined,knowledgeAuthority=null,knowledgeRunId=null,evidenceSearch=null,authoritySearchMode="LEGACY_FINAL_VALID",lspFactory,publicGitHubFetch=globalThis.fetch,allowedMissingSourcePaths=[]}={}){
  if(!["LEGACY_FINAL_VALID","COLLECT_ONLY"].includes(authoritySearchMode))throw new Error("EVIDENCE_SEARCH_TOOL_MODE_INVALID");
  const searchMethod=authoritySearchMode==="COLLECT_ONLY"?"collect":"search";
  const root=repoPolicy.assertRepo(repo),kb=createKnowledgeOwnerPort({tgserver,knowledgeOwner,authority:knowledgeAuthority});
  // Owner-supplied immutable exact path scope only. Do not accept an
  // unbounded boolean or a tool argument as authority to observe absence.
  if(!Array.isArray(allowedMissingSourcePaths))throw Error("READ_ABSENT_SCOPE_INVALID");
  const missingPaths=new Set(allowedMissingSourcePaths.map(rel=>{
    if(typeof rel!=="string"||normalizeRel(rel)!==rel||rel.split("/").some(part=>!part||part==="."))throw Error("READ_ABSENT_SCOPE_INVALID");
    return rel;
  }));
  async function execute({role,selectedSkillIds,tool,arguments:args={},evidenceContext=null,ownerDispatchCapability=null}={}){
    if(!AVAILABLE_TOOLS.includes(tool))throw new Error(`TOOL_IMPLEMENTATION_UNAVAILABLE:${tool}`);admit({role,selectedSkillIds,tool});
    let data,searchCoverage=null;
    if(tool==="source.read"){
      if(args.expected_sha256!==undefined&&(typeof args.expected_sha256!=="string"||!/^[a-f0-9]{64}$/.test(args.expected_sha256)))throw Error("READ_SOURCE_HASH_INVALID");
      try{data=readText(root,args.path,{maxChars:Math.max(500,Math.min(20000,Number(args.max_chars)||12000)),offsetChars:args.offset_chars??0});}
      catch(error){
        if(role!=="patch_engineer"||!missingPaths.has(args.path)||args.expected_sha256!==undefined||
           args.offset_chars!==undefined&&args.offset_chars!==0||error?.message!=="READ_FILE_NOT_FOUND:"+args.path)throw error;
        // Recheck true absence, parent directory and symlink safety using
        // the exact same existing guard as candidate creation admission.
        assertAbsentPatchPath(root,args.path);
        data={path:args.path,exists:false,sha256:null,content:"",truncated:false,authority:"ADMITTED_PATCH_TARGET_ABSENCE_ONLY"};
      }
      if(args.expected_sha256!==undefined&&data.sha256!==args.expected_sha256)throw Error("READ_SOURCE_HASH_MISMATCH");
    }
    else if(tool==="source.search"){if(args.all_matches!==undefined&&typeof args.all_matches!=="boolean")throw Error("SOURCE_SEARCH_MODE_INVALID");searchCoverage={};data=searchSource(root,args.query,{limit:Math.max(1,Math.min(20,Number(args.limit)||12)),maxFiles:Math.max(50,Math.min(1000,Number(args.max_files)||500)),coverage:searchCoverage,allMatches:args.all_matches===true,pathPrefix:args.path_prefix});}
    else if(tool==="symbol.lookup")data=await symbolLookup(root,args,{lspFactory:lspFactory||((options)=>new TypeScript7LspClient(options))});
    else if(tool==="dependency.map"){
      if(args.language==="python"){
        if(args.direction==="incoming"){
          if(Object.keys(args).some(k=>!["language","path","expected_sha256","direction","path_prefix","max_files","limit","source_root"].includes(k)))throw Error("PYTHON_IMPORT_ARGUMENTS_INVALID");
          data=incomingPythonImportMap(root,args);
        }else{
          if(Object.keys(args).some(k=>!["language","path","expected_sha256","direction","source_root"].includes(k))||args.direction!==undefined&&args.direction!=="outgoing")throw Error("PYTHON_IMPORT_ARGUMENTS_INVALID");
          data=pythonImportMap(root,args);
        }
      }
      else if(args.language!==undefined||args.expected_sha256!==undefined||args.source_root!==undefined)throw Error("DEPENDENCY_MAP_LANGUAGE_INVALID");
      else if(args.direction==="incoming"){
        if(args.max_files!==undefined&&(!Number.isSafeInteger(args.max_files)||args.max_files<1)||args.limit!==undefined&&(!Number.isSafeInteger(args.limit)||args.limit<1))throw Error("DEPENDENCY_MAP_BUDGET_INVALID");
        data=incomingDependencyMap(root,args.path,{maxFiles:Math.max(50,Math.min(1000,args.max_files??500)),limit:Math.max(1,Math.min(20,args.limit??12)),pathPrefix:args.path_prefix});
      }
      else{if(args.direction!==undefined&&args.direction!=="outgoing"||args.path_prefix!==undefined||args.max_files!==undefined||args.limit!==undefined)throw Error("DEPENDENCY_MAP_DIRECTION_INVALID");data=localDependencyMap(root,args.path);}
    }
    else if(tool==="source.structure")data=require("./project-structure-equipment.js").projectStructure(root,args,resolveSafeFile);
    else if(tool==="test.inventory")data=testInventory(root);
    else if(tool==="static.analysis")data=runStaticAnalysis({repo:root,analyzer:args.analyzer,paths:args.paths??args.path,language:args.language,pattern:args.pattern,timeoutMs:Math.max(1000,Math.min(120000,Number(args.timeout_ms)||120000))});
    else if(tool==="evidence.read"){
      const id=String(args.evidence_id||"").trim();if(!id)throw new Error("EVIDENCE_READ_ID_REQUIRED");
      if(!evidenceContext||evidenceContext[EVIDENCE_CONTEXT]!==true)throw new Error("EVIDENCE_READ_CONTEXT_REQUIRED");
      const record=evidenceContext.records.get(id);if(!record)throw new Error(`EVIDENCE_READ_NOT_REGISTERED:${id}`);
      data=evidenceProjection(record,{maxChars:args.max_chars,offsetChars:args.offset_chars??0});
    }
    else if(tool==="knowledge.search"){
      if(args.action==="exact"){
        if(!kb.exactAvailable)throw Object.assign(Error("KB_NOT_CONFIGURED"),{code:"KB_NOT_CONFIGURED"});
        const exact=exactKbReadArgs(args,evidenceContext);
        data=await kb.exact(exact.locator,{runId:knowledgeRunId,offset_chars:exact.offset_chars,max_chars:exact.max_chars,expected:exact.expected,ownerDispatchCapability,ownerDispatchArguments:args});
        if(stableStringify(scrub(data))!==stableStringify(data))throw Object.assign(Error("KB_EXACT_REDACTION_BOUNDARY"),{code:"KB_EXACT_REDACTION_BOUNDARY"});
        searchCoverage={schema:"debugai.knowledge-search-coverage/v1",state:"UNKNOWN",scope:"GACE_DEV_KB_KNOWLEDGE_UNIT_EXCERPT_ONLY",returned_hits:1,absence_proven:false,content_claim_support:"EXCERPT_ONLY",upstream_source_required_if_claimed:true};
      }else{
        if(kb.legacy&&!tgserver)throw new Error("TGSERVER_TOOL_NOT_CONFIGURED");
        if(!kb.legacy&&(args.action!==undefined&&args.action!=="search"||typeof args.query!=="string"||!args.query.trim()||Buffer.byteLength(args.query,"utf8")>2048||
          Object.keys(args).some(k=>!["action","query"].includes(k))))throw Object.assign(Error("KB_SEARCH_ARGUMENTS_INVALID"),{code:"KB_SEARCH_ARGUMENTS_INVALID"});
        data=await kb.search(String(args.query||""),{runId:knowledgeRunId,ownerDispatchCapability,ownerDispatchArguments:args});
        if(!Array.isArray(data))throw new (require("../adapters/tgserver.js").TgserverError)("TGSERVER_ENVELOPE","TGserver returned an invalid search envelope");
        searchCoverage={schema:"debugai.knowledge-search-coverage/v1",state:"UNKNOWN",scope:kb.scope,returned_hits:data.length,absence_proven:false,...(kb.legacy?{}:{exact_source_required:true,content_claim_support:false})};
      }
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
  const availableTools=AVAILABLE_TOOLS.filter(tool=>tool==="source.structure"?(require("./project-structure-equipment.js").available()||require("./project-structure-equipment.js").docsAvailable()):tool==="knowledge.search"?kb.searchAvailable:tool==="authority.search"?typeof evidenceSearch?.[searchMethod]==="function":tool==="authority.github.read"?typeof publicGitHubFetch==="function":true);
  return {repo:root,availableTools,knowledgeExactAvailable:kb.exactAvailable,requiresKnowledgeOwnerDispatch:!kb.legacy&&kb.searchAvailable,createEvidenceContext,addEvidenceToContext,execute};
}
module.exports={AVAILABLE_TOOLS,stableStringify,normalizeRel,blockedReadPath,resolveSafeFile,readText,splitsSourceCodePoint,walkFiles,planningSourceLocators,namedSourcePaths,searchSource,localDependencyMap,testInventory,observedStackLocations,initialInvestigationEvidence,languageIdFor,repoRelativeLocation,sanitizeSymbols,symbolLookup,toolResultHash,makeToolResult,assertToolResultIntegrity,collectionEvidenceRecords,collectionEvidenceIds,normalizeRegisteredEvidence,evidenceProjection,evidenceViewCandidates,addEvidenceToContext,createEvidenceContext,createReadOnlyToolRuntime};
