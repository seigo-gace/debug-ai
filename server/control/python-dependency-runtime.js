"use strict";

// B13: bounded, read-only reverse dependency discovery for Python sources.
// This is a locator, not an import resolver or call-graph oracle.  The parser
// runs the already admitted CPython 3.11 interpreter in isolated mode and
// never imports or executes repository code.
const fs=require("node:fs");
const path=require("node:path");
const childProcess=require("node:child_process");
const crypto=require("node:crypto");

const SKIP_DIRS=new Set([".git","node_modules","dist","build","coverage",".next",".cache","runtime"]);
function digest(value){return crypto.createHash("sha256").update(value).digest("hex");}
function normalizeRel(value){
  const rel=String(value||"").replace(/\\/g,"/").replace(/^\.\//,"");
  if(!rel||path.posix.isAbsolute(rel)||rel.split("/").some(p=>!p||p==="."||p===".."||SKIP_DIRS.has(p))||/[\x00-\x1f\x7f:\\]/.test(rel))throw Error("PYTHON_IMPORT_PATH_NOT_ADMITTED");
  return rel;
}
function blocked(rel){
  const p=rel.toLowerCase();
  return p==="secrets"||p.startsWith("secrets/")||p.includes("/.git/")||/(^|\/)\.env(?:$|\.)/.test(p)||/\.(?:pem|key|p12|pfx)$/.test(p);
}
function safeRead(repo,rel,maxBytes=100000){
  const safe=normalizeRel(rel);if(blocked(safe))throw Error("PYTHON_IMPORT_PATH_NOT_ADMITTED");
  const root=fs.realpathSync(repo),full=path.resolve(root,safe),prefix=root.endsWith(path.sep)?root:root+path.sep;
  if(!full.startsWith(prefix)||!fs.existsSync(full))throw Error("PYTHON_IMPORT_SOURCE_NOT_FOUND");
  const real=fs.realpathSync(full);if(!real.startsWith(prefix)||fs.lstatSync(full).isSymbolicLink())throw Error("PYTHON_IMPORT_SYMLINK_NOT_ADMITTED");
  const raw=fs.readFileSync(real);if(raw.length>maxBytes||raw.includes(0))throw Error("PYTHON_IMPORT_SOURCE_LIMIT");
  return {path:safe,content:raw.toString("utf8"),sha256:digest(raw),size:raw.length};
}
function walkPython(repo,prefix,maxFiles){
  const root=fs.realpathSync(repo),base=path.resolve(root,normalizeRel(prefix)),guard=root+path.sep;
  if(!base.startsWith(guard)||!fs.existsSync(base)||!fs.statSync(base).isDirectory())throw Error("PYTHON_INCOMING_SCOPE_UNAVAILABLE");
  const out=[],stack=[base];
  while(stack.length&&out.length<=maxFiles){
    const dir=stack.pop();let entries=[];try{entries=fs.readdirSync(dir,{withFileTypes:true});}catch{continue;}
    entries.sort((a,b)=>a.name.localeCompare(b.name));
    for(const entry of entries){
      if(out.length>maxFiles)break;
      const full=path.join(dir,entry.name),rel=path.relative(root,full).replace(/\\/g,"/");
      if(entry.isDirectory()){if(!SKIP_DIRS.has(entry.name)&&!blocked(rel))stack.push(full);continue;}
      if(entry.isFile()&&entry.name.endsWith(".py"))out.push(rel);
    }
  }
  return {files:out.slice(0,maxFiles),file_limit_reached:out.length>maxFiles};
}
const PARSER=String.raw`import ast,io,json,sys,tokenize
if sys.version_info[:2] != (3,11): sys.exit(3)
source=sys.stdin.buffer.read(100001)
if len(source)>100000: sys.exit(4)
try:
    encoding,_=tokenize.detect_encoding(io.BytesIO(source).readline)
    if encoding.lower().replace('_','-') not in ('utf-8','utf-8-sig'): sys.exit(6)
    tree=ast.parse(source.decode(encoding),filename='<admitted-source>',mode='exec')
except (SyntaxError,ValueError,RecursionError,UnicodeError): sys.exit(5)
rows=[]
for n in ast.walk(tree):
    if isinstance(n,(ast.Import,ast.ImportFrom)):
        rows.append(dict(kind=type(n).__name__,module=getattr(n,'module',None),level=getattr(n,'level',0),names=[a.name for a in n.names],line=n.lineno,col=n.col_offset,endline=n.end_lineno,endcol=n.end_col_offset))
rows.sort(key=lambda r:(r['line'],r['col']))
print(json.dumps(dict(count=len(rows),rows=rows[:128]),ensure_ascii=True,separators=(',',':')))`;
function parseImports(source,interpreter){
  const result=childProcess.spawnSync(interpreter,["-I","-S","-B","-c",PARSER],{input:source,encoding:"utf8",env:{PATH:"/usr/bin:/bin",LC_ALL:"C.UTF-8"},timeout:3000,maxBuffer:256*1024,shell:false});
  if(result.error||result.status!==0)throw Error(result.status===5?"PYTHON_IMPORT_PARSE_FAILED":"PYTHON_IMPORT_PARSER_UNAVAILABLE");
  let parsed;try{parsed=JSON.parse(result.stdout);}catch{throw Error("PYTHON_IMPORT_PARSER_OUTPUT_INVALID");}
  if(!Number.isSafeInteger(parsed.count)||!Array.isArray(parsed.rows)||parsed.rows.length!==Math.min(parsed.count,128))throw Error("PYTHON_IMPORT_PARSER_OUTPUT_INVALID");
  return parsed.rows;
}
function relativeCandidates(sourcePath,row){
  if(row.kind!=="ImportFrom"||!Number.isInteger(row.level)||row.level<1)return [];
  let base=path.posix.dirname(sourcePath);for(let i=1;i<row.level;i++){if(base===".")return [];base=path.posix.dirname(base);}
  const modules=row.module?[row.module]:["",...(row.names||[]).filter(n=>n!=="*")];
  const out=[];for(const mod of modules.slice(0,128)){
    const stem=path.posix.join(base,mod.replace(/\./g,"/"));
    out.push(mod?stem+".py":path.posix.join(stem,"__init__.py"));
    if(mod)out.push(stem+"/__init__.py");
  }
  return [...new Set(out)];
}
function incomingPythonDependencyMap(repo,{path:targetPath,expected_sha256,path_prefix,max_files=12,limit=12}={}){
  const target=safeRead(repo,targetPath);if(expected_sha256!==target.sha256)throw Error("PYTHON_IMPORT_SOURCE_HASH_MISMATCH");
  if(typeof path_prefix!=="string"||!path_prefix)throw Error("PYTHON_INCOMING_SCOPE_REQUIRED");
  if(!Number.isSafeInteger(max_files)||max_files<1||max_files>20||!Number.isSafeInteger(limit)||limit<1||limit>20)throw Error("PYTHON_INCOMING_BUDGET_INVALID");
  const interpreter=process.env.DEBUG_AI_PYTHON_AST_COMMAND||"/opt/lord-pydantic/bin/python";
  if(!path.isAbsolute(interpreter))throw Error("PYTHON_IMPORT_PARSER_UNAVAILABLE");
  const discovered=walkPython(repo,path_prefix,max_files),candidates=[],inspected=[];
  for(const rel of discovered.files){
    if(candidates.length>=limit||rel===target.path)break;
    let source,rows;try{source=safeRead(repo,rel);rows=parseImports(source.content,interpreter);}catch(error){if(error.message==="PYTHON_IMPORT_PARSER_UNAVAILABLE")throw error;continue;}
    inspected.push({path:source.path,sha256:source.sha256});
    for(const row of rows){
      if(candidates.length>=limit)break;
      const options=relativeCandidates(source.path,row);if(!options.includes(target.path))continue;
      const resolved=options.map(candidate=>{try{return safeRead(repo,candidate,100000);}catch{return null;}}).filter(Boolean);
      const hit=resolved.find(item=>item.path===target.path);if(!hit||hit.sha256!==target.sha256)continue;
      candidates.push({source_path:source.path,source_sha256:source.sha256,target_path:target.path,target_sha256:target.sha256,module:row.module,level:row.level,names:row.names,offset_chars:row.col,end_offset_chars:row.endcol,resolution_candidates:resolved.map(item=>({path:item.path,sha256:item.sha256})),authority:"STATIC_AST_RELATIVE_MODULE_CANDIDATE_NOT_RUNTIME_IMPORT"});
    }
  }
  const coverage={state:"INCOMPLETE",scope:"BOUNDED_INCOMING_PYTHON_RELATIVE_AST_IMPORT_CANDIDATES",path_prefix,max_files,limit,discovered_files:discovered.files.length,file_limit_reached:discovered.file_limit_reached,inspected_files:inspected.length,inspected_paths:inspected,runtime_import_verified:false,source_semantics_verified:false,repository_absence_proven:false,call_edges_verified:false};
  return {schema:"debugai.python-incoming-import-locator/v1",path:target.path,sha256:target.sha256,direction:"incoming",parser:"CPython-3.11-ast.parse",incoming_candidates:candidates,coverage};
}
module.exports={incomingPythonDependencyMap};
