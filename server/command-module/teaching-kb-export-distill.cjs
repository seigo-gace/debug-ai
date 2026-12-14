"use strict";
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto");
const {DurableWriterLock}=require("../../orchestrator/durable-writer-lock.js");
const {classifyRecord,OUT_SCHEMA}=require("./teaching-distill-adapter.js");
const fail=code=>{throw Object.assign(new Error(code),{code});};
const sha=v=>crypto.createHash("sha256").update(v).digest("hex");
// Bounded process-local read cache, not a persisted training authority.
const readCache=new Map(),MAX_CACHE_ENTRIES=2048,MAX_CACHE_BYTES=16*1024*1024;
let cacheBytes=0;
function generation(st){
  return [st.dev,st.ino,st.size,st.mode,st.nlink,st.mtimeNs,st.ctimeNs].join(":");
}
function forget(key){
  const old=readCache.get(key);
  if(old){cacheBytes-=old.bytes;readCache.delete(key);}
}
function remember(key,entry){
  forget(key);
  if(entry.bytes>MAX_CACHE_BYTES)return;
  readCache.set(key,entry);cacheBytes+=entry.bytes;
  while(readCache.size>MAX_CACHE_ENTRIES||cacheBytes>MAX_CACHE_BYTES)forget(readCache.keys().next().value);
}
function safeRead(file,fullAudit=false){
  const key=path.resolve(file);
  try{
    const before=fs.lstatSync(file,{bigint:true});
    if(!before.isFile())fail("TEACHING_DISTILL_EXPORT_FILE_INVALID");
    const stamp=generation(before),old=readCache.get(key);
    const cacheable=before.nlink===1n&&typeof before.ctimeNs==="bigint"&&typeof before.mtimeNs==="bigint";
    if(!fullAudit&&cacheable&&old?.stamp===stamp){
      remember(key,old);return old.raw;
    }
    forget(key);
    const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
    try{
      const opened=fs.fstatSync(fd,{bigint:true});
      if(!opened.isFile()||generation(opened)!==stamp)fail("TEACHING_DISTILL_EXPORT_FILE_CHANGED");
      const raw=fs.readFileSync(fd,"utf8");
      if(generation(fs.fstatSync(fd,{bigint:true}))!==stamp||
         generation(fs.lstatSync(file,{bigint:true}))!==stamp)fail("TEACHING_DISTILL_EXPORT_FILE_CHANGED");
      if(cacheable)remember(key,{stamp,raw,bytes:Math.max(Number(before.size),raw.length*2)});
      return raw;
    }finally{fs.closeSync(fd);}
  }catch(e){forget(key);throw e;}
}
function writeAtomic(file,raw,read=safeRead){
  if(fs.existsSync(file)&&read(file)===raw)return;
  const temp=file+"."+crypto.randomUUID()+".tmp";let fd;
  try{
    fd=fs.openSync(temp,"wx",0o600);fs.writeFileSync(fd,raw);fs.fsyncSync(fd);fs.closeSync(fd);fd=undefined;
    fs.renameSync(temp,file);const d=fs.openSync(path.dirname(file),fs.constants.O_RDONLY|fs.constants.O_DIRECTORY|fs.constants.O_NOFOLLOW);
    try{fs.fsyncSync(d);}finally{fs.closeSync(d);}
  }finally{if(fd!==undefined)fs.closeSync(fd);if(fs.existsSync(temp))fs.unlinkSync(temp);}
}
function exportRows(runtimeRoot,acceptedPath,{fullAudit=false}={}){
  const read=file=>safeRead(file,fullAudit);
  if(!runtimeRoot||!path.isAbsolute(runtimeRoot)||!acceptedPath||!path.isAbsolute(acceptedPath))fail("TEACHING_DISTILL_EXPORT_PATH_INVALID");
  const root=path.join(runtimeRoot,"teaching-kb"),candidatesDir=path.join(root,"candidates"),exportDir=path.join(root,"export");
  if(!fs.existsSync(candidatesDir))fail("TEACHING_DISTILL_CANDIDATES_MISSING");
  for(const p of [root,candidatesDir])if(!fs.lstatSync(p).isDirectory()||fs.lstatSync(p).isSymbolicLink())fail("TEACHING_DISTILL_EXPORT_PATH_INVALID");
  fs.mkdirSync(exportDir,{recursive:true,mode:0o700});
  if(fs.lstatSync(exportDir).isSymbolicLink())fail("TEACHING_DISTILL_EXPORT_PATH_INVALID");
  const lock=DurableWriterLock.acquire({root:path.join(root,".writer")});
  try{
    const existed=fs.existsSync(acceptedPath),original=existed?read(acceptedPath):"";
    const seen=new Set(),legacyRows=[];
    for(const line of original.split("\n").filter(Boolean)){
      let row;try{row=JSON.parse(line);}catch{fail("TEACHING_DISTILL_ACCEPTED_CORRUPT");}
      if(!row||row.schema!==OUT_SCHEMA||typeof row.case_id!=="string"||!row.case_id)fail("TEACHING_DISTILL_ACCEPTED_CORRUPT");
      const keys=[row.case_id,row.source_id&&"src:"+row.source_id,row.example_digest&&"example:"+row.example_digest,row.semantic_digest&&"semantic:"+row.semantic_digest].filter(Boolean);
      if(keys.some(key=>seen.has(key)))fail("TEACHING_DISTILL_ACCEPTED_DUPLICATE");
      keys.forEach(key=>seen.add(key));
      if(!row.evidence_digest||!row.scenario_family||row.training_execution_allowed!==false)legacyRows.push(row.case_id);
    }
    const manifest={schema:"debugai.teaching-distill-export/v2",runtime_root:runtimeRoot,accepted_path:acceptedPath,examined:0,adopted:{sft:[],recovery:[]},rejected:[],skipped_duplicate:[],historical_rows_requiring_requalification:legacyRows,training_execution_authorized:false};
    const append=[],qualified=[],qualifiedSemantic=new Set(),qualifiedSource=new Set();
    for(const name of fs.readdirSync(candidatesDir).filter(n=>n.endsWith(".json")).sort()){
      manifest.examined++;
      let record;try{record=JSON.parse(read(path.join(candidatesDir,name)));}catch{manifest.rejected.push({file:name,reason:"TEACHING_DISTILL_RECORD_INVALID"});continue;}
      const gate=classifyRecord(record,{includeRow:true});
      if(!gate.eligible){manifest.rejected.push({source_id:record?.id,topic:record?.topic,verdict:record?.verdict,verification:record?.verification,split:gate.split,reason:gate.reason});continue;}
      const row=gate.row;
      if(qualifiedSource.has(row.source_id)||qualifiedSemantic.has(row.semantic_digest)){manifest.skipped_duplicate.push({source_id:record.id,reason:"QUALIFIED_SEMANTIC_DUPLICATE"});continue;}
      qualifiedSource.add(row.source_id);qualifiedSemantic.add(row.semantic_digest);qualified.push(row);
      const keys=[row.case_id,"src:"+row.source_id,"example:"+row.example_digest,"semantic:"+row.semantic_digest];
      if(keys.some(k=>seen.has(k))){manifest.skipped_duplicate.push({source_id:record.id,case_id:row.case_id,reason:"ALREADY_ACCEPTED"});continue;}
      keys.forEach(k=>seen.add(k));append.push(row);
      manifest.adopted[gate.split].push({case_id:row.case_id,source_id:record.id,topic:record.topic});
    }
    lock.assertWritable();
    if(fs.existsSync(acceptedPath)!==existed||(existed&&read(acceptedPath)!==original))fail("TEACHING_DISTILL_ACCEPTED_CHANGED");
    if(append.length)writeAtomic(acceptedPath,(original&&!original.endsWith("\n")?original+"\n":original)+append.map(r=>JSON.stringify(r)+"\n").join(""),read);
    // An immutable, requalified candidate snapshot is separate from historical
    // accepted data. It is not the owner's authenticated SFT dataset receipt.
    const snapshot=qualified.map(r=>JSON.stringify(r)+"\n").join(""),digest=sha(snapshot);
    const snapshotPath=path.join(exportDir,"candidate-set-"+digest+".jsonl");
    if(fs.existsSync(snapshotPath)){if(read(snapshotPath)!==snapshot)fail("TEACHING_DISTILL_SNAPSHOT_CONFLICT");}
    else writeAtomic(snapshotPath,snapshot,read);
    manifest.candidate_snapshot={path:snapshotPath,sha256:digest,rows:qualified.length,scenario_families:[...new Set(qualified.map(r=>r.scenario_family))].sort(),status:"CANDIDATE_ONLY"};
    writeAtomic(path.join(exportDir,"distill-manifest.json"),JSON.stringify(manifest,null,2)+"\n",read);
    return manifest;
  }finally{lock.close();}
}
if(require.main===module){
 const m=exportRows(process.argv[2],process.argv[3],{fullAudit:process.argv.includes("--full-audit")});
 console.log(JSON.stringify({schema:OUT_SCHEMA,adopted_sft:m.adopted.sft.length,adopted_recovery:m.adopted.recovery.length,rejected:m.rejected.length,manifest:path.join(m.runtime_root,"teaching-kb","export","distill-manifest.json")}));
}
module.exports={exportRows};
