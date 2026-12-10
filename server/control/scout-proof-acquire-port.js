"use strict";
const {readText}=require("./read-only-tool-runtime-base.js");
const {createHash}=require("node:crypto");
const {assertToolResultIntegrity}=require("./read-only-tool-runtime.js");
const {toolFingerprint,TOOL_OBSERVATION_MAX_EXCERPT_CHARS}=require("./tool-loop.js");

const {stableStringify}=require("./evidence-registry.js");
const SCOUT_PROOF_MAX_ACQUIRES=6;

// Proof acquisition is append-only and can be reused after a work-item restart.
// An acquisition port must never replace an earlier receipt or admit a new ID
// that is not backed by an actual admitted tool result.
function validateScoutProofExtension(base,extended){
  const fail=()=>{throw Error("SCOUT_PROOF_OBSERVATION_BINDING_MISMATCH");};
  if(!Array.isArray(base)||!Array.isArray(extended)||extended.length<base.length||
     base.some((o,i)=>stableStringify(o)!==stableStringify(extended[i])))fail();
  const hashes=new Map(),ids=[];
  for(const o of base)for(const item of o.results||[]){
    const r=item.result;
    if(r?.tool==="source.read"&&r.status==="OK"){
      assertToolResultIntegrity(r);
      const prior=hashes.get(r.data.path);
      if(prior!==undefined&&prior!==r.data.sha256)fail();
      hashes.set(r.data.path,r.data.sha256);
    }
  }
  let round=base.length?Math.max(...base.map(o=>Number(o.round)||0)):0;
  for(const o of extended.slice(base.length)){
    if(!Number.isSafeInteger(o?.round)||o.round<=round||!Array.isArray(o.results)||!o.results.length)fail();
    round=o.round;
    for(const item of o.results){
      const r=item?.result;
      if(!["source.read","source.search","symbol.lookup"].includes(r?.tool)||item.request?.tool!==r.tool)fail();
      assertToolResultIntegrity(r);
      if(r.tool==="source.read"){
        const prior=hashes.get(r.data.path);
        if(item.request.arguments?.path!==r.data.path||prior!==undefined&&prior!==r.data.sha256)fail();
        hashes.set(r.data.path,r.data.sha256);
      }
      if(!ids.includes(r.evidence_id))ids.push(r.evidence_id);
    }
  }
  return ids;
}

// Import an already captured, digest-bound supplement for independent measurement.
// This is not a new acquisition, and cannot add files absent from the original
// admitted snapshot. It is deliberately not an authority for live Run recovery.
function restoreSavedScoutProofSpans({observations,bytes,sha256,runId,revision}){
  const fail=()=>{throw Error("SCOUT_SAVED_PROOF_BINDING_MISMATCH");};
  if(!Buffer.isBuffer(bytes)||! /^[a-f0-9]{64}$/.test(sha256||"")||createHash("sha256").update(bytes).digest("hex")!==sha256)fail();
  const saved=JSON.parse(bytes.toString("utf8"));
  if(saved?.kind!=="R2_PINNED_MISSING_SOURCE_SPANS"||saved.run_id!==runId||saved.revision!==revision||!Array.isArray(saved.observations)||!saved.observations.length)fail();
  const originals=observations.flatMap(o=>(o.results||[]).map(x=>x.result)).filter(r=>r?.tool==="source.read"&&r.status==="OK");
  const seen=new Set(originals.map(r=>r.evidence_id));let extended=observations;
  for(const row of saved.observations){
    const r=row?.result,d=r?.data;
    assertToolResultIntegrity(r);
    if(r.tool!=="source.read"||typeof row.symbol!=="string"||!row.symbol||typeof d?.content!=="string"||!d.content.includes(row.symbol)||!Number.isSafeInteger(d.offset_chars)||d.offset_chars<0||seen.has(r.evidence_id)||
       !originals.some(old=>old.data.path===d.path&&old.data.sha256===d.sha256&&old.data.size===d.size))fail();
    seen.add(r.evidence_id);
    extended=appendObservation(extended,{tool:"source.read",arguments:{path:d.path,offset_chars:d.offset_chars,max_chars:d.content.length},reason:"Restore digest-bound saved source receipt; no new tool execution"},r);
  }
  return {observations:extended,evidence_ids:validateScoutProofExtension(observations,extended)};
}

function seenToolFingerprints(observations){
  const seen=new Set();
  for(const o of observations||[])for(const item of o.results||[]){
    if(typeof item.request_fingerprint==="string")seen.add(item.request_fingerprint);
    else if(item.request?.tool)seen.add(toolFingerprint(item.request.tool,item.request.arguments||{}));
  }
  return seen;
}
function locateSymbolInFile(repo,relPath,symbol,{maxChunks=48}={}){
  if(typeof repo!=="string"||typeof relPath!=="string"||typeof symbol!=="string"||!symbol)return null;
  let offset=0,binding=null;
  for(let i=0;i<maxChunks;i++){
    let page;
    try{page=readText(repo,relPath,{maxChars:TOOL_OBSERVATION_MAX_EXCERPT_CHARS,offsetChars:offset});}
    catch{return null;}
    binding={sha256:page.sha256,size:page.size,source_length_chars:page.source_length_chars};
    const local=page.content.indexOf(symbol);
    if(local>=0)return {...binding,offset_chars:offset+local};
    if(page.next_offset_chars===null&&(!page.truncated||offset+page.content.length>=(page.source_length_chars??0)))break;
    const next=page.next_offset_chars??offset+Math.max(1,page.content.length);
    if(next<=offset)break;
    offset=next;
  }
  return null;
}
function appendObservation(observations,request,result){
  const prior=Array.isArray(observations)?observations:[];
  const round=prior.length?Math.max(...prior.map(o=>Number(o.round)||0))+1:1;
  const request_fingerprint=toolFingerprint(request.tool,request.arguments||{});
  return [...prior,{round,results:[{request,result,request_fingerprint}]}];
}
function issueStillOpen(obs,iss,records){
  const {scoutSourceIssues}=require("./tool-loop.js");
  return scoutSourceIssues({relevant_files:[iss.path],call_path:[`${iss.path}:${iss.symbol}`],excluded_files:[],unknowns:[],contract_mismatch:null,claims:[]},obs,null,null,records).some(x=>x.reason==="UNSUPPORTED_SYMBOL"&&x.path===iss.path&&x.symbol===iss.symbol);
}

async function runScoutProofAcquire({execute,repoPath,issues,observations,records=[],maxAcquires=SCOUT_PROOF_MAX_ACQUIRES}){
  if(typeof execute!=="function"||!repoPath||!Array.isArray(issues)||!issues.length)return {observations,acquired_spans:[],evidence_ids:[]};
  const unsupported=issues.filter(i=>i?.reason==="UNSUPPORTED_SYMBOL"&&typeof i.path==="string"&&typeof i.symbol==="string"&&i.symbol.trim());
  if(!unsupported.length)return {observations,acquired_spans:[],evidence_ids:[]};
  const seen=seenToolFingerprints(observations);
  let nextObs=observations,acquired=0;const acquiredSpans=[],evidence_ids=[];
  const readArgs=(path,offset)=>({path,offset_chars:Math.max(0,offset-400),max_chars:TOOL_OBSERVATION_MAX_EXCERPT_CHARS});
  for(const issue of unsupported){
    if(acquired>=maxAcquires)break;
    if(!issueStillOpen(nextObs,issue,records))continue;
    const scheduleRead=(path,offset)=>{
      const args=readArgs(path,offset),fp=toolFingerprint("source.read",args);
      if(seen.has(fp)||nextObs.some(o=>(o.results||[]).some(item=>item.request_fingerprint===fp)))return null;
      return args;
    };
    const tryRead=async args=>{
      if(!args||acquired>=maxAcquires)return null;
      const result=await execute({tool:"source.read",arguments:args});
      assertToolResultIntegrity(result);
      seen.add(toolFingerprint("source.read",args));
      const request={tool:"source.read",arguments:args,reason:"Acquire admitted source for failed call-path proof"};
      nextObs=appendObservation(nextObs,request,result);
      if(!evidence_ids.includes(result.evidence_id))evidence_ids.push(result.evidence_id);
      acquired++;
      acquiredSpans.push({path:args.path,symbol:issue.symbol,evidence_id:result.evidence_id});
      return result;
    };
    const located=locateSymbolInFile(repoPath,issue.path,issue.symbol);
    let readResult=await tryRead(located?scheduleRead(issue.path,located.offset_chars):null);
    if(acquired<maxAcquires&&readResult&&issueStillOpen(nextObs,issue,records)&&located&&/\.(?:[cm]?[jt]sx?)$/i.test(issue.path)){
      const lookupArgs={path:issue.path,symbol:issue.symbol,mode:"definition",offset_chars:located.offset_chars,expected_sha256:located.sha256};
      const fp=toolFingerprint("symbol.lookup",lookupArgs);
      if(!seen.has(fp)){
        try{
          const lookup=await execute({tool:"symbol.lookup",arguments:lookupArgs});
          assertToolResultIntegrity(lookup);
          seen.add(fp);
          nextObs=appendObservation(nextObs,{tool:"symbol.lookup",arguments:lookupArgs,reason:"Locate definition for call-path proof"},lookup);
          if(!evidence_ids.includes(lookup.evidence_id))evidence_ids.push(lookup.evidence_id);
          acquired++;
          const def=lookup.data?.locations?.[0]?.path;
          if(typeof def==="string"&&def!==issue.path){
            const defLocated=locateSymbolInFile(repoPath,def,issue.symbol);
            if(defLocated){
              const defArgs=scheduleRead(def,defLocated.offset_chars);
              await tryRead(defArgs);
            }
          }
        }catch{/* bounded locator */}
      }
    }
    if(acquired<maxAcquires&&(!readResult||issueStillOpen(nextObs,issue,records))){
      const searchArgs={query:issue.symbol,limit:20,max_files:1000,all_matches:true};
      const searchFp=toolFingerprint("source.search",searchArgs);
      if(!seen.has(searchFp)){
        try{
          const search=await execute({tool:"source.search",arguments:searchArgs});
          assertToolResultIntegrity(search);
          seen.add(searchFp);
          nextObs=appendObservation(nextObs,{tool:"source.search",arguments:searchArgs,reason:"Locate call-path symbol before admitted source.read"},search);
          if(!evidence_ids.includes(search.evidence_id))evidence_ids.push(search.evidence_id);
          acquired++;
          const hit=(Array.isArray(search.data)?search.data:[]).find(h=>h.path===issue.path&&Number.isSafeInteger(h.match_offset_chars)&&String(h.excerpt||"").includes(issue.symbol));
          if(hit)await tryRead(scheduleRead(issue.path,hit.match_offset_chars));
        }catch{/* bounded search */}
      }
    }
  }
  return {observations:nextObs,acquired_spans:acquiredSpans,evidence_ids};
}

module.exports={runScoutProofAcquire,validateScoutProofExtension,restoreSavedScoutProofSpans,SCOUT_PROOF_MAX_ACQUIRES,locateSymbolInFile};