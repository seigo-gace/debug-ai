"use strict";
// Complete fixed upstream mapper; this adapter owns only exact admitted scope,
// parser provenance, private read-only snapshot and bounded locator output.
const fs=require("node:fs"),path=require("node:path"),os=require("node:os"),cp=require("node:child_process"),crypto=require("node:crypto");
const hash=b=>crypto.createHash("sha256").update(b).digest("hex");
const PIN="ae25534f68d91c4257d2712f6013342a62ea034b53faae7d8cfdcd5ca1ca0178",REVISION="f96095604b87c0541e02d8652237a6d79481a9a6",PARSER_VERSION="6.0.3",PARSER_INTEGRITY="sha512-y2TvuxSZPDyQakkFRPZHKFm+KKVqIisdg9/CZwm9ftvKXLP8NRWj38/ODjNbr43SsoXqNuAisEf1GdCxqWcdBw==";
const ROOT=fs.existsSync("/opt/debugai-project-structure")?"/opt/debugai-project-structure":path.resolve(__dirname,"../../vendor/agent-scripts-project-structure");
const MAX_FILES=128,MAX_FILE=1024*1024,MAX_BYTES=8*1024*1024,MAX_OUTPUT=12000,MAX_MAP=2*1024*1024;
const ASSET_BINDING=Object.freeze({revision:REVISION,map_sha256:PIN,parser_version:PARSER_VERSION,parser_integrity:PARSER_INTEGRITY});
function equipment(){
 const mapper=path.join(ROOT,"map.ts"),parser=path.join(ROOT,"node_modules/typescript"),lock=JSON.parse(fs.readFileSync(path.join(ROOT,"package-lock.json"),"utf8"));
 if(hash(fs.readFileSync(mapper))!==PIN||lock.packages?.["node_modules/typescript"]?.integrity!==PARSER_INTEGRITY||lock.packages?.["node_modules/typescript"]?.version!==PARSER_VERSION||JSON.parse(fs.readFileSync(path.join(parser,"package.json"),"utf8")).version!==PARSER_VERSION)throw Error("PROJECT_STRUCTURE_ASSET_MISMATCH");
 return {mapper,parser:fs.realpathSync(parser)};
}
function available(){try{equipment();return true;}catch{return false;}}
function readExact(root,rel,resolveSafeFile){
 if(typeof rel!=="string"||!rel||rel.includes("\\")||/[\x00-\x1f\x7f:]/.test(rel)||rel.split("/").some(x=>!x||x==="."||x===".."||["node_modules","runtime","secrets",".git"].includes(x.toLowerCase()))||! /\.(?:ts|tsx|swift)$/i.test(rel))throw Error("PROJECT_STRUCTURE_PATH_INVALID");
 const checked=resolveSafeFile(root,rel);if(checked.safe!==rel||checked.full!==path.join(root,rel)||checked.st.size>MAX_FILE)throw Error("PROJECT_STRUCTURE_SCOPE_NOT_ADMITTED");
 const fd=fs.openSync(checked.full,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
 try{
  const st=fs.fstatSync(fd);if(!st.isFile()||st.dev!==checked.st.dev||st.ino!==checked.st.ino||st.size>MAX_FILE)throw Error("PROJECT_STRUCTURE_SOURCE_CHANGED");
  const raw=fs.readFileSync(fd);if(raw.length>MAX_FILE||raw.includes(0))throw Error("PROJECT_STRUCTURE_FILE_INVALID");new TextDecoder("utf8",{fatal:true}).decode(raw);
  return raw;
 }finally{fs.closeSync(fd);}
}
function projectStructure(root,args,resolveSafeFile){
 const {mapper,parser}=equipment();
 if(!args||typeof args!=="object"||Array.isArray(args)||Object.keys(args).some(k=>!["paths","mode","members"].includes(k))||!Array.isArray(args.paths)||!args.paths.length||args.paths.length>MAX_FILES||new Set(args.paths).size!==args.paths.length||!["dense","skeleton","exports","sigs","full"].includes(args.mode??"dense")||(args.members!==undefined&&typeof args.members!=="boolean"))throw Error("PROJECT_STRUCTURE_ARGUMENTS_INVALID");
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
  // Upstream resolves from target first. The target is a private copy with
  // no package metadata/code/deps; the only possible direct compiler is the
  // operator-pinned parser. Never load an admitted repo's node_modules.
  fs.mkdirSync(path.join(source,"node_modules"));fs.symlinkSync(parser,path.join(source,"node_modules/typescript"),"dir");
  const nodeArgs=[mapper,source,"--mode",args.mode??"dense","--include-tests","--no-docs","--out",out,...(args.members?["--members"]:[])];
  const raw=cp.execFileSync(process.execPath,nodeArgs,{cwd:temp,env:{PATH:"/usr/bin:/bin",HOME:temp,XDG_CONFIG_HOME:temp,LC_ALL:"C"},timeout:15000,maxBuffer:128*1024,encoding:"utf8",stdio:["ignore","pipe","pipe"]});
  if(fs.statSync(out).size>MAX_MAP)throw Error("PROJECT_STRUCTURE_OUTPUT_LIMIT");
  const text=fs.readFileSync(out,"utf8"),stats=JSON.parse(raw.trim());
  if(!Number.isSafeInteger(stats.files)||stats.files<0||stats.files>files.length||!Number.isSafeInteger(stats.emitted)||stats.emitted<0||stats.emitted>stats.files)throw Error("PROJECT_STRUCTURE_STATS_INVALID");
  for(const f of files)if(hash(readExact(root,f.path,resolveSafeFile))!==f.sha256)throw Error("PROJECT_STRUCTURE_SOURCE_CHANGED");
  return {schema:"debugai.project-structure-locator/v1",asset:ASSET_BINDING,authority:"SYMBOL_LOCATOR_ONLY_NOT_CALL_EDGE",files,scanned_files_reported:stats.files,emitted_files_reported:stats.emitted,unscanned_selected_count:files.length-stats.files,requested_files:files.length,coverage:"BOUNDED_SELECTED_PATHS_ONLY",repository_absence_proven:false,source_semantics_verified:false,mode:args.mode??"dense",swift_members:args.members===true,total_chars:text.length,truncated:text.length>MAX_OUTPUT,map_sha256:hash(text),content:text.slice(0,MAX_OUTPUT)};
 }finally{fs.rmSync(temp,{recursive:true,force:true});}
}
module.exports={ASSET_BINDING,available,projectStructure};
