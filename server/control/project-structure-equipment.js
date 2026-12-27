"use strict";
// Complete fixed upstream mapper; this adapter owns only exact admitted scope,
// parser provenance, private read-only snapshot and bounded locator output.
const fs=require("node:fs"),path=require("node:path"),os=require("node:os"),cp=require("node:child_process"),crypto=require("node:crypto");
const hash=b=>crypto.createHash("sha256").update(b).digest("hex");
const PIN="ae25534f68d91c4257d2712f6013342a62ea034b53faae7d8cfdcd5ca1ca0178",REVISION="f96095604b87c0541e02d8652237a6d79481a9a6",PARSER_VERSION="6.0.3",PARSER_INTEGRITY="sha512-y2TvuxSZPDyQakkFRPZHKFm+KKVqIisdg9/CZwm9ftvKXLP8NRWj38/ODjNbr43SsoXqNuAisEf1GdCxqWcdBw==";
const ROOT=fs.existsSync("/opt/debugai-project-structure")?"/opt/debugai-project-structure":path.resolve(__dirname,"../../vendor/agent-scripts-project-structure");
const DOCS_BINDING=Object.freeze({revision:REVISION,source:"scripts/docs-list.ts",original_archive_sha256:"1dc628e7fe735b728235a974f077043786b6ce17e003e3552065cc6bed0a2a1b",sha256:"8a95fb7b325131cc163083537d1f5d03507b59aed296e43b1ef6603f8d94cb74",license:"MIT",execution:"VERIFIED_PRIVATE_NODE_BUILTINS_ONLY_V1"});
const MAX_FILES=128,MAX_FILE=1024*1024,MAX_BYTES=8*1024*1024,MAX_OUTPUT=12000,MAX_MAP=2*1024*1024;
// Exact runtime closure independently extracted from the integrity-locked
// npm package. TypeScript's bundled parser uses Node builtins; map.ts uses
// createSourceFile/AST APIs, not plugin loading, type checking, or build.
const PARSER_FILES=Object.freeze({
 "package.json":Object.freeze({bytes:3527,sha256:"9332e97c30d3e53ed54910b89207ed657fb444066484df6e5b6965bf130865e9"}),
 "lib/typescript.js":Object.freeze({bytes:9144216,sha256:"569177652966bd528c319171c7dd22860dbf72bde116cbc4f644f1d02bb12e39"})
});
const ASSET_BINDING=Object.freeze({revision:REVISION,map_sha256:PIN,parser_version:PARSER_VERSION,parser_integrity:PARSER_INTEGRITY,parser_runtime_files:PARSER_FILES,execution:"VERIFIED_PRIVATE_PARSER_CLOSURE_V1"});
const fail=()=>{throw Error("PROJECT_STRUCTURE_ASSET_MISMATCH");};
function regular(file,maxBytes){
 const stat=fs.lstatSync(file,{bigint:true});
 if(!stat.isFile()||stat.isSymbolicLink()||stat.size>BigInt(maxBytes))fail();
 return stat;
}
function fingerprint(file,maxBytes){
 const s=regular(file,maxBytes);
 return [file,s.dev,s.ino,s.size,s.mode,s.mtimeNs,s.ctimeNs].map(String).join(":");
}
function fixedBytes(file,maxBytes,sha256=null,exactSize=null){
 const named=regular(file,maxBytes);
 if(exactSize!==null&&named.size!==BigInt(exactSize))fail();
 const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
 try{
  const before=fs.fstatSync(fd,{bigint:true});
  if(!before.isFile()||before.dev!==named.dev||before.ino!==named.ino||before.size!==named.size)fail();
  // Bound actual reads even if a mutable source grows concurrently.
  const bytes=Buffer.alloc(Number(before.size));let n=0;while(n<bytes.length){const count=fs.readSync(fd,bytes,n,bytes.length-n,n);if(count===0)break;n+=count;}const after=fs.fstatSync(fd,{bigint:true});
  if(n!==bytes.length||after.size!==before.size||after.mtimeNs!==before.mtimeNs||after.ctimeNs!==before.ctimeNs||sha256!==null&&hash(bytes)!==sha256)fail();
  return bytes;
 }finally{fs.closeSync(fd);}
}
// Source checkout readiness is distinct from optional installed runtime
// availability. A successful locator in /opt must never mask missing
// Docker COPY inputs in a merged checkout.
function verifyProjectStructureSource(repo=path.resolve(__dirname,"../..")){
 const files={
  "docs-list.ts":DOCS_BINDING.sha256,"map.ts":PIN,
  "SKILL.md":"c1ae8a4973ee5c6032932625abdcae9b2b38ef1765ca01117d8d672bc358e587",
  "LICENSE":"14293556b79940745123d0160c71d27ed0e9fe9b8a848093f3ed78f4853caafe",
  "DEBUGAI_PROVENANCE.json":"527f61e0b64d54fa45d4fd1851f47cd8b3f9e5f4e2de7ae86a5164d4750aa2ac",
  "package.json":"2b880589f62f70c0ff36e55177831c6e6b5208366d57777cc4c767cc368eb986",
  "package-lock.json":"bdda069023571c5d8a0c662abe4045f434d53355b3716f6eb1ae0c0b84c9f149"
 };
 try{
  const root=fs.realpathSync(repo),relative="vendor/agent-scripts-project-structure",dir=path.join(root,relative);
  if(fs.realpathSync(dir)!==dir||!fs.lstatSync(dir).isDirectory())fail();
  for(const [name,pin] of Object.entries(files))fixedBytes(path.join(dir,name),128*1024,pin);
  // This is an exact existing single-line COPY contract, not a general
  // Dockerfile parser or a successful build/dependency-install assertion.
  const docker=fixedBytes(path.join(root,"Dockerfile"),128*1024).toString("utf8");
  const target="/opt/debugai-project-structure/",copy=docker.split(/\r?\n/).map(line=>line.trim().split(/\s+/)).filter(words=>words[0]==="COPY"&&words.at(-1)===target);
  const expected=Object.keys(files).map(name=>relative+"/"+name).sort();
  if(copy.length!==1||JSON.stringify(copy[0].slice(1,-1).sort())!==JSON.stringify(expected))fail();
  return {status:"SOURCE_CLOSURE_VERIFIED",files:expected.length,runtime_verified:false};
 }catch{throw Error("PROJECT_STRUCTURE_SOURCE_CLOSURE_INVALID");}
}
function equipmentPaths(){
 const parser=fs.realpathSync(path.join(ROOT,"node_modules/typescript"));
 return {mapper:path.join(ROOT,"map.ts"),lock:path.join(ROOT,"package-lock.json"),package:path.join(parser,"package.json"),entry:path.join(parser,"lib/typescript.js")};
}
function equipment(paths=equipmentPaths()){
 const lock=JSON.parse(fixedBytes(paths.lock,64*1024).toString("utf8"));
 if(lock.packages?.["node_modules/typescript"]?.integrity!==PARSER_INTEGRITY||lock.packages?.["node_modules/typescript"]?.version!==PARSER_VERSION)fail();
 const mapper=fixedBytes(paths.mapper,128*1024,PIN);
 const pkg=fixedBytes(paths.package,PARSER_FILES["package.json"].bytes,PARSER_FILES["package.json"].sha256,PARSER_FILES["package.json"].bytes);
 const entry=fixedBytes(paths.entry,PARSER_FILES["lib/typescript.js"].bytes,PARSER_FILES["lib/typescript.js"].sha256,PARSER_FILES["lib/typescript.js"].bytes);
 const metadata=JSON.parse(pkg.toString("utf8"));
 if(metadata.version!==PARSER_VERSION||metadata.main!=="./lib/typescript.js"||Object.keys(metadata.dependencies??{}).length!==0)fail();
 return {mapper,pkg,entry};
}
// Cheap capability advertisement cache only. Actual invocation never trusts
// this cache: it hashes bytes again and runs those same copied bytes.
let availabilityFingerprint=null;
function available(){
 try{
  const p=equipmentPaths(),key=[fingerprint(p.mapper,128*1024),fingerprint(p.lock,64*1024),fingerprint(p.package,PARSER_FILES["package.json"].bytes),fingerprint(p.entry,PARSER_FILES["lib/typescript.js"].bytes)].join("|");
  if(availabilityFingerprint!==key){equipment(p);availabilityFingerprint=key;}
  return true;
 }catch{availabilityFingerprint=null;return false;}
}
function materializeEquipment(temp,bundle){
 const parser=path.join(temp,"node_modules/typescript"),mapper=path.join(temp,"map.ts");
 fs.mkdirSync(path.join(parser,"lib"),{recursive:true,mode:0o700});
 fs.writeFileSync(mapper,bundle.mapper,{flag:"wx",mode:0o400});
 fs.writeFileSync(path.join(parser,"package.json"),bundle.pkg,{flag:"wx",mode:0o400});
 fs.writeFileSync(path.join(parser,"lib/typescript.js"),bundle.entry,{flag:"wx",mode:0o400});
 return mapper;
}
function readExact(root,rel,resolveSafeFile,accept=/\.(?:ts|tsx|swift)$/i){
 if(typeof rel!=="string"||!rel||rel.includes("\\")||/[\x00-\x1f\x7f:]/.test(rel)||rel.split("/").some(x=>!x||x==="."||x===".."||["node_modules","runtime","secrets",".git"].includes(x.toLowerCase()))||!accept.test(rel))throw Error("PROJECT_STRUCTURE_PATH_INVALID");
 const checked=resolveSafeFile(root,rel);if(checked.safe!==rel||checked.full!==path.join(root,rel)||checked.st.size>MAX_FILE)throw Error("PROJECT_STRUCTURE_SCOPE_NOT_ADMITTED");
 const fd=fs.openSync(checked.full,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
 try{
  const st=fs.fstatSync(fd);if(!st.isFile()||st.dev!==checked.st.dev||st.ino!==checked.st.ino||st.size>MAX_FILE)throw Error("PROJECT_STRUCTURE_SOURCE_CHANGED");
  const raw=fs.readFileSync(fd);if(raw.length>MAX_FILE||raw.includes(0))throw Error("PROJECT_STRUCTURE_FILE_INVALID");new TextDecoder("utf8",{fatal:true}).decode(raw);
  return raw;
 }finally{fs.closeSync(fd);}
}
// The unmodified upstream docs-list walks only the private copy. Its final
// reminder is a developer prompt in the upstream CLI, not source evidence.
const DOC_PATH=/^docs\/(?:[A-Za-z0-9_][A-Za-z0-9_.-]*\/)*[A-Za-z0-9_][A-Za-z0-9_.-]*\.md$/;
const docsAsset=()=>fixedBytes(path.join(ROOT,"docs-list.ts"),128*1024,DOCS_BINDING.sha256);
function docsAvailable(){try{docsAsset();return true;}catch{return false;}}
function docsList(root,args,resolveSafeFile){
 if(!args||Object.keys(args).some(k=>!["paths","mode","members"].includes(k))||args.mode!=="docs"||args.members===true||args.members!==undefined&&args.members!==false||!Array.isArray(args.paths)||!args.paths.length||args.paths.length>MAX_FILES||new Set(args.paths).size!==args.paths.length||args.paths.some(p=>typeof p!=="string"||!DOC_PATH.test(p)||p.split("/").slice(1,-1).some(x=>["archive","research"].includes(x))))throw Error("DOCS_LIST_ARGUMENTS_INVALID");
 const cli=docsAsset(),temp=fs.mkdtempSync(path.join(os.tmpdir(),"lord-docs-list-"));
 try{
  // Match the original relative scripts/../docs layout without copying
  // unselected files, package metadata, or repository-supplied executable code.
  const script=path.join(temp,"scripts/docs-list.ts");fs.mkdirSync(path.dirname(script),{mode:0o700});fs.writeFileSync(script,cli,{flag:"wx",mode:0o400});
  let bytes=0;const files=[];
  for(const rel of args.paths){
   const raw=readExact(root,rel,resolveSafeFile,DOC_PATH);
   if((bytes+=raw.length)>MAX_BYTES)throw Error("DOCS_LIST_SCOPE_LIMIT");
   const dest=path.join(temp,rel);fs.mkdirSync(path.dirname(dest),{recursive:true,mode:0o700});fs.writeFileSync(dest,raw,{flag:"wx",mode:0o400});
   files.push({path:rel,sha256:hash(raw),bytes:raw.length});
  }
  const scope=fs.realpathSync(temp),output=cp.execFileSync(process.execPath,["--permission","--allow-fs-read="+scope,script],{cwd:temp,env:{PATH:"/usr/bin:/bin",HOME:temp,XDG_CONFIG_HOME:temp,LC_ALL:"C"},timeout:15000,maxBuffer:128*1024,encoding:"utf8",stdio:["ignore","pipe","pipe"]});
  const header="Listing all markdown files in docs folder:\n",footer='\nReminder: keep docs up to date as behavior changes. When your task matches any "Read when" hint above (React hooks, cache directives, database work, tests, etc.), read that doc before coding, and suggest new coverage when it is missing.\n';
  if(!output.startsWith(header)||!output.endsWith(footer))throw Error("DOCS_LIST_OUTPUT_INVALID");
  const text=output.slice(header.length,output.length-footer.length);
  for(const f of files)if(hash(readExact(root,f.path,resolveSafeFile,DOC_PATH))!==f.sha256)throw Error("DOCS_LIST_SOURCE_CHANGED");
  // No metadata parsing/reimplementation here; original output remains
  // bounded untrusted locator text, not a source-read or semantic claim.
  return {schema:"debugai.docs-list-locator/v1",asset:DOCS_BINDING,authority:"DOCUMENT_LOCATOR_ONLY_NOT_SOURCE_PROOF",files,requested_files:files.length,coverage:"BOUNDED_SELECTED_DOCUMENTS_ONLY",repository_absence_proven:false,source_semantics_verified:false,mode:"docs",total_chars:text.length,truncated:text.length>MAX_OUTPUT,upstream_output_sha256:hash(output),content:text.slice(0,MAX_OUTPUT)};
 }finally{fs.rmSync(temp,{recursive:true,force:true});}
}
function projectStructure(root,args,resolveSafeFile){
 if(args?.mode==="docs")return docsList(root,args,resolveSafeFile);
 if(!args||typeof args!=="object"||Array.isArray(args)||Object.keys(args).some(k=>!["paths","mode","members"].includes(k))||!Array.isArray(args.paths)||!args.paths.length||args.paths.length>MAX_FILES||new Set(args.paths).size!==args.paths.length||!["dense","skeleton","exports","sigs","full"].includes(args.mode??"dense")||(args.members!==undefined&&typeof args.members!=="boolean"))throw Error("PROJECT_STRUCTURE_ARGUMENTS_INVALID");
 const bundle=equipment();
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),"lord-project-structure-"));
 try{
  const source=path.join(temp,"source"),out=path.join(temp,"map.txt");fs.mkdirSync(source,{mode:0o700});
  let bytes=0;const files=[];
  for(const rel of args.paths){
   const raw=readExact(root,rel,resolveSafeFile);
   if((bytes+=raw.length)>MAX_BYTES)throw Error("PROJECT_STRUCTURE_SCOPE_LIMIT");
   const dest=path.join(source,rel);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.writeFileSync(dest,raw,{flag:"wx",mode:0o600});
   files.push({path:rel,sha256:hash(raw),bytes:raw.length});
  }
  // Both upstream resolver roots (source and mapper) see only the exact
  // two-file private closure. No installed module symlink or other package
  // files enter the child. Node permission flags deny fallback FS reads and
  // child process/worker creation; this is not a network/OS sandbox claim.
  const mapper=materializeEquipment(temp,bundle),scope=fs.realpathSync(temp);
  const nodeArgs=["--permission","--allow-fs-read="+scope,"--allow-fs-write="+scope,mapper,source,"--mode",args.mode??"dense","--include-tests","--no-docs","--out",out,...(args.members?["--members"]:[])];
  const raw=cp.execFileSync(process.execPath,nodeArgs,{cwd:temp,env:{PATH:"/usr/bin:/bin",HOME:temp,XDG_CONFIG_HOME:temp,LC_ALL:"C"},timeout:15000,maxBuffer:128*1024,encoding:"utf8",stdio:["ignore","pipe","pipe"]});
  if(fs.statSync(out).size>MAX_MAP)throw Error("PROJECT_STRUCTURE_OUTPUT_LIMIT");
  const text=fs.readFileSync(out,"utf8"),stats=JSON.parse(raw.trim());
  if(!Number.isSafeInteger(stats.files)||stats.files<0||stats.files>files.length||!Number.isSafeInteger(stats.emitted)||stats.emitted<0||stats.emitted>stats.files)throw Error("PROJECT_STRUCTURE_STATS_INVALID");
  for(const f of files)if(hash(readExact(root,f.path,resolveSafeFile))!==f.sha256)throw Error("PROJECT_STRUCTURE_SOURCE_CHANGED");
  return {schema:"debugai.project-structure-locator/v1",asset:ASSET_BINDING,authority:"SYMBOL_LOCATOR_ONLY_NOT_CALL_EDGE",files,scanned_files_reported:stats.files,emitted_files_reported:stats.emitted,unscanned_selected_count:files.length-stats.files,requested_files:files.length,coverage:"BOUNDED_SELECTED_PATHS_ONLY",repository_absence_proven:false,source_semantics_verified:false,mode:args.mode??"dense",swift_members:args.members===true,total_chars:text.length,truncated:text.length>MAX_OUTPUT,map_sha256:hash(text),content:text.slice(0,MAX_OUTPUT)};
 }finally{fs.rmSync(temp,{recursive:true,force:true});}
}
module.exports={ASSET_BINDING,DOCS_BINDING,available,docsAvailable,projectStructure,verifyProjectStructureSource};
