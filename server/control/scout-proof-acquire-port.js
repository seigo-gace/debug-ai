"use strict";
const {readText}=require("./read-only-tool-runtime-base.js");
const {createHash}=require("node:crypto");
const {exactSymbolAt}=require("../adapters/typescript-lsp.js");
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
      if(!["source.read","source.search","symbol.lookup","dependency.map"].includes(r?.tool)||item.request?.tool!==r.tool)fail();
      assertToolResultIntegrity(r);
      if(r.tool==="source.read"){
        const prior=hashes.get(r.data.path);
        if(item.request.arguments?.path!==r.data.path||prior!==undefined&&prior!==r.data.sha256)fail();
        hashes.set(r.data.path,r.data.sha256);
      }
      const args=item.request.arguments||{},d=r.data;
      if(r.tool==="symbol.lookup"&&args.offset_chars!==undefined){
        if(d.path!==args.path||d.symbol!==args.symbol||d.mode!==args.mode||
           d.source_offset_chars!==args.offset_chars||d.source_sha256!==args.expected_sha256||
           hashes.get(d.path)!==d.source_sha256)fail();
      }
      if(r.tool==="dependency.map"&&(d.path!==args.path||hashes.get(d.path)!==d.sha256||!Array.isArray(d.local_candidates)))fail();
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

// Independent saved measurement only: preserve actual source-bound navigation,
// not inferred execution edges. The caller supplies the verified archive hash.
function restoreSavedScoutNavigation({observations,bytes,sha256,runId}){
  const fail=()=>{throw Error("SCOUT_SAVED_NAVIGATION_BINDING_MISMATCH");};
  if(!Buffer.isBuffer(bytes)||! /^[a-f0-9]{64}$/.test(sha256||"")||createHash("sha256").update(bytes).digest("hex")!==sha256)fail();
  const saved=JSON.parse(bytes.toString("utf8"));
  if(saved?.authority!=="PINNED_ORIGINAL_SOURCE_NAVIGATION_NOT_DYNAMIC_CALL_PROOF"||saved.run_id!==runId||!Array.isArray(saved.results)||!saved.results.length)fail();
  const source=new Map(observations.flatMap(o=>(o.results||[]).map(i=>i.result)).filter(r=>r?.tool==="source.read"&&r.status==="OK").map(r=>[r.evidence_id,r]));
  const seen=seenToolFingerprints(observations);let extended=observations;
  for(const row of saved.results){
    const r=row?.receipt,d=r?.data;if(!r)continue;
    assertToolResultIntegrity(r);
    let args;
    if(r.tool==="symbol.lookup"){
      const origin=source.get(row.source_evidence_id);
      const i=d.source_offset_chars-(origin?.data?.offset_chars??0);
      if(!origin||d.path!==row.file||d.symbol!==row.symbol||d.mode!==row.mode||origin.data.path!==d.path||origin.data.sha256!==d.source_sha256||
         !Number.isSafeInteger(d.source_offset_chars)||i<0||!exactSymbolAt(origin.data.content,d.symbol,i)||d.authority!=="EXACT_SOURCE_LOCATION_NOT_CALL_EDGE")fail();
      args={path:d.path,symbol:d.symbol,mode:d.mode,offset_chars:d.source_offset_chars,expected_sha256:d.source_sha256};
    }else if(r.tool==="dependency.map"){
      if(d.path!==row.file||![...source.values()].some(x=>x.data.path===d.path&&x.data.sha256===d.sha256))fail();
      args={path:d.path};
    }else fail();
    const fingerprint=toolFingerprint(r.tool,args);if(seen.has(fingerprint))continue;
    seen.add(fingerprint);
    extended=appendObservation(extended,{tool:r.tool,arguments:args,reason:"Restore original digest-bound navigation receipt; no new tool execution"},r);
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
function exactOccurrence(data,symbol,maxOffset=data.content.length){
  const text=data.content,base=data.offset_chars??0;
  for(let i=text.indexOf(symbol);i>=0&&i<maxOffset;i=text.indexOf(symbol,i+1)){
    // A partial excerpt cannot establish the identifier boundary at an
    // unobserved neighbor. Never treat a page edge as the end of a token.
    if(exactSymbolAt(text,symbol,i,{completeStart:base===0,completeEnd:data.next_offset_chars===null||data.truncated===false}))return i;
  }
  return -1;
}
function locateSymbolInFile(repo,relPath,symbol,{maxChunks=48}={}){
  if(typeof repo!=="string"||typeof relPath!=="string"||typeof symbol!=="string"||!symbol.trim()||
     !Number.isSafeInteger(maxChunks)||maxChunks<1)return null;
  // readText already reads and hashes the entire bounded safe file. Fetch
  // the bounded scan region once, with lookahead for a split identifier
  // and its trailing boundary, instead of repeatedly reading/hashing it.
  const bound=Math.min(1024*1024,maxChunks*TOOL_OBSERVATION_MAX_EXCERPT_CHARS);
  let page;
  try{page=readText(repo,relPath,{maxChars:Math.min(1024*1024,bound+symbol.length+2),offsetChars:0});}
  catch{return null;}
  const local=exactOccurrence(page,symbol,bound);
  if(local<0)return null;
  return {sha256:page.sha256,size:page.size,source_length_chars:page.source_length_chars,offset_chars:local};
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
    // A symbol assigned to the wrong file cannot be proved by reading that
    // file again. Reuse actual saved occurrences in already-inspected files.
    // Resolve precise positions with the existing LSP, not a lexical guess.
    // Definition/reference receipts are navigation observations, not proof
    // that a dynamic call necessarily executes or resolves to that target.
    if(!located&&acquired<maxAcquires){
      const alternatives=[];
      for(const o of nextObs)for(const item of o.results||[]){
        const r=item.result,d=r?.data;
        if(r?.tool!=="source.read"||r.status!=="OK"||d?.path===issue.path||typeof d?.content!=="string"||!Number.isSafeInteger(d.offset_chars)||! /^[a-f0-9]{64}$/.test(d.sha256||"")||! /\.(?:[cm]?[jt]sx?)$/i.test(d.path))continue;
        assertToolResultIntegrity(r);
        const i=exactOccurrence(d,issue.symbol);
        if(i>=0)
          alternatives.push({path:d.path,symbol:issue.symbol,offset_chars:d.offset_chars+i,expected_sha256:d.sha256});
      }
      const seenLocations=new Set();
      for(const location of alternatives){
        const key=location.path+":"+location.offset_chars;
        if(seenLocations.has(key))continue;
        seenLocations.add(key);
        for(const mode of ["definition","references"]){
          if(acquired>=maxAcquires)break;
          const args={...location,mode},fp=toolFingerprint("symbol.lookup",args);
          if(seen.has(fp))continue;
          try{
            const lookup=await execute({tool:"symbol.lookup",arguments:args});
            assertToolResultIntegrity(lookup);
            if(lookup.data?.source_sha256!==location.expected_sha256||lookup.data?.source_offset_chars!==location.offset_chars)throw Error("SCOUT_PROOF_LSP_SOURCE_BINDING_MISMATCH");
            nextObs=appendObservation(nextObs,{tool:"symbol.lookup",arguments:args,reason:"Resolve existing cross-file symbol occurrence without inventing a call edge"},lookup);
            seen.add(fp);if(!evidence_ids.includes(lookup.evidence_id))evidence_ids.push(lookup.evidence_id);
            acquired++;
          }catch{/* unavailable or unbound locator cannot establish a relationship */}
        }
        if(acquired>=maxAcquires)break;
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
          const hit=(Array.isArray(search.data)?search.data:[]).find(h=>h.path===issue.path&&Number.isSafeInteger(h.match_offset_chars)&&exactSymbolAt(String(h.excerpt||""),issue.symbol,Math.min(250,h.match_offset_chars)));
          if(hit)await tryRead(scheduleRead(issue.path,hit.match_offset_chars));
        }catch{/* bounded search */}
      }
    }
  }
  return {observations:nextObs,acquired_spans:acquiredSpans,evidence_ids};
}

module.exports={runScoutProofAcquire,validateScoutProofExtension,restoreSavedScoutProofSpans,restoreSavedScoutNavigation,SCOUT_PROOF_MAX_ACQUIRES,locateSymbolInFile};