"use strict";
const {contentHash}=require("../../orchestrator/durable-contracts.js");
const {limits,admitKbHits,admitKbValue}=require("./kb-response-admission.js");
const {createHash}=require("node:crypto");
const {reserveKbTransfer}=require("./kb-authority-reserve.js");
// Lazy import avoids the existing durable-effects -> tool-runtime dependency cycle.
const claimKbOwnerDispatch=(args)=>require("./durable-tool-effects.js").claimKbOwnerDispatch(args);
const assertClaimedKbOwnerDispatch=(args)=>require("./durable-tool-effects.js").assertClaimedKbOwnerDispatch(args);
const BINDING_SCHEMA="debugai.knowledge-owner-binding/v1";
const ID="gace-dev-kb";
function fail(code){throw Object.assign(Error(code),{code});}
function validateKnowledgeOwnerBinding(value){
  if(!value||typeof value!=="object"||Array.isArray(value)||Object.keys(value).sort().join("|")!=="provider_id|route_binding|schema"||
    value.schema!==BINDING_SCHEMA||value.provider_id!==ID||typeof value.route_binding!=="string"||!/^[a-f0-9]{64}$/.test(value.route_binding))
    fail("KB_OWNER_BINDING_INVALID");
  return Object.freeze({schema:BINDING_SCHEMA,provider_id:ID,route_binding:value.route_binding});
}
// Personal Development must not silently treat the historical TGserver log
// search as the G-ACE KB owner. Only an already-authorized owner injected by
// the existing composition boundary may enable that capability.
function selectKnowledgeOwner({personalDevelopment=false,tgserver=null,knowledgeOwner=undefined}={}){
  if(!personalDevelopment)return knowledgeOwner;
  if(knowledgeOwner!==undefined)return knowledgeOwner;
  return tgserver?.knowledgeOwner??null;
}
function createKnowledgeOwnerPort({tgserver=null,knowledgeOwner=undefined,authority=null}={}){
  // Undefined preserves the historical route. Explicit null or log-only
  // TGserver disables KB; never fall back to the legacy KB in new mode.
  const legacy=knowledgeOwner===undefined&&tgserver?.mode!=="LOG_ONLY";
  const provider=legacy?tgserver:knowledgeOwner;
  let binding=null,responsePolicy=null;
  if(!legacy&&provider!==null&&provider!==undefined){
    const configBinding=validateKnowledgeOwnerBinding({schema:BINDING_SCHEMA,provider_id:provider.provider_id,route_binding:provider.route_binding});
    if(!provider.response_policy)fail("KB_OWNER_RESPONSE_POLICY_REQUIRED");
    responsePolicy=limits(provider.response_policy);
    const exactOwnerDigest=typeof provider.exact==="function"?provider.exact_owner_source_sha256:null;
    if(typeof provider.exact==="function"&&(typeof exactOwnerDigest!=="string"||!/^[a-f0-9]{64}$/.test(exactOwnerDigest)))fail("KB_EXACT_OWNER_SOURCE_BINDING_REQUIRED");
    binding=validateKnowledgeOwnerBinding({...configBinding,route_binding:contentHash({provider_route_binding:configBinding.route_binding,response_policy:responsePolicy,...(exactOwnerDigest?{exact_owner_source_sha256:exactOwnerDigest}:{})})});
  }
  const searchAvailable=typeof provider?.search==="function";
  const exactAvailable=!legacy&&searchAvailable&&typeof provider?.exact==="function";
  const promoteAvailable=legacy&&typeof provider?.promote==="function";
  const scope=legacy?"TGSERVER_RETURNED_HITS_ONLY":"GACE_DEV_KB_RETURNED_HITS_ONLY";
  function assertRunBinding(runId){
    if(!authority?.durableEnabled?.()||typeof authority.loadDurable!=="function"||typeof runId!=="string"||!runId)
      fail("KB_RUN_AUTHORITY_REQUIRED");
    const m=authority.loadDurable(runId)?.manifest;
    if(m?.run_id!==runId||!m.policy_refs?.knowledge_owner_binding_v1)fail("KB_OWNER_BINDING_REQUIRED");
    const pinned=validateKnowledgeOwnerBinding(m.policy_refs.knowledge_owner_binding_v1);
    if(!binding||contentHash(pinned)!==contentHash(binding))fail("KB_OWNER_BINDING_MISMATCH");
  }
  async function search(query,{runId=null,legacyOptions={},ownerDispatchCapability=null,ownerDispatchArguments=null}={}){
    if(!searchAvailable)fail(legacy?"TGSERVER_ADAPTER_REQUIRED":"KB_NOT_CONFIGURED");
    if(legacy)return provider.search(query,legacyOptions);
    assertRunBinding(runId);
    const dispatchBinding=claimKbOwnerDispatch({capability:ownerDispatchCapability,runId,toolArguments:ownerDispatchArguments});
    const reservation=await reserveKbTransfer({authority,runId,policy:responsePolicy});
    const log=(event)=>{
      if(typeof tgserver?.log!=="function")return;
      try{Promise.resolve(tgserver.log({kind:"kb_transfer_usage",severity:event.status==="ADMITTED"?"info":"warn",run_id:runId,
        owner_id:ID,response_limit_bytes:reservation.response_limit_bytes,reserved_run_bytes:reservation.reserved_run_bytes,
        reservation_count:reservation.reservations,...event})).catch(()=>{});}catch{}
    };
    try{
      // The route receives only owner-bound Run identity and a bounded
      // response budget; no model-controlled host/project/revision options.
      assertClaimedKbOwnerDispatch({capability:ownerDispatchCapability,dispatchBinding});
      const hits=await provider.search(query,{runId,response_limit_bytes:reservation.response_limit_bytes,dispatchBinding});
      assertClaimedKbOwnerDispatch({capability:ownerDispatchCapability,dispatchBinding});
      if(!Array.isArray(hits))fail("KB_SEARCH_ENVELOPE_INVALID");
      admitKbHits(hits,{policy:responsePolicy});
      const allowed=new Set(["schema","knowledge_id","source_ref","catalog_commit","title","rank"]);
      const locator=(v,maxBytes)=>typeof v==="string"&&v.trim()===v&&v.length>0&&!/[\r\n]/.test(v)&&Buffer.byteLength(v,"utf8")<=maxBytes;
      for(const hit of hits){
        if(!hit||typeof hit!=="object"||Array.isArray(hit)||Object.keys(hit).some(k=>!allowed.has(k))||
          hit.schema!=="gace.kb.search-locator/v1"||!locator(hit.knowledge_id,512)||!locator(hit.source_ref,2048)||
          typeof hit.catalog_commit!=="string"||!/^[a-f0-9]{40}$/.test(hit.catalog_commit)||
          (Object.hasOwn(hit,"title")&&!locator(hit.title,256))||
          (Object.hasOwn(hit,"rank")&&(!Number.isSafeInteger(hit.rank)||hit.rank<1)))fail("KB_SEARCH_PROVENANCE_REQUIRED");
      }
      // Search is acquisition only. Full KB body/index rows never enter the
      // Run archive through this port; exact source proof is separate.
      const projected=hits.map(hit=>({...hit,kb_provider_id:ID,evidence_scope:"LOCATOR_ONLY",content_claim_support:false}));
      const admitted=admitKbHits(projected,{policy:responsePolicy});
      log({status:"ADMITTED",returned_hits:projected.length,projected_bytes:admitted.response_bytes,wire_bytes:null});
      return projected;
    }catch(error){
      const code=typeof error?.code==="string"&&/^KB_[A-Z_]+$/.test(error.code)?error.code:"KB_PROVIDER_UNAVAILABLE";
      log({status:"REJECTED",error_code:code,returned_hits:null,projected_bytes:null,wire_bytes:null});
      // Keep provider failure distinct from empty evidence; do not log raw response.
      if(error?.outcome_unknown===true)throw Object.assign(Error(code),{code,outcome_unknown:true});
      fail(code);
    }
  }
  async function exact(locator,{runId=null,offset_chars=0,max_chars=1200,expected=null,ownerDispatchCapability=null,ownerDispatchArguments=null}={}){
    if(!exactAvailable)fail("KB_NOT_CONFIGURED");
    assertRunBinding(runId);
    if(!Number.isSafeInteger(offset_chars)||offset_chars<0||!Number.isSafeInteger(max_chars)||max_chars<1||max_chars>2400)
      fail("KB_EXACT_RANGE_INVALID");
    const marker={kb_provider_id:ID,evidence_scope:"KNOWLEDGE_UNIT_EXCERPT_ONLY",upstream_source_verified:false};
    const overhead=Buffer.byteLength(JSON.stringify(marker),"utf8")-1;
    if(responsePolicy.maxResponseBytes<=overhead)fail("KB_RESPONSE_TOO_LARGE");
    const dispatchBinding=claimKbOwnerDispatch({capability:ownerDispatchCapability,runId,toolArguments:ownerDispatchArguments});
    const reservation=await reserveKbTransfer({authority,runId,policy:responsePolicy});
    const log=(event)=>{
      if(typeof tgserver?.log!=="function")return;
      try{Promise.resolve(tgserver.log({kind:"kb_transfer_usage",severity:event.status==="ADMITTED"?"info":"warn",run_id:runId,
        owner_id:ID,action:"EXACT_UNIT_EXCERPT",response_limit_bytes:reservation.response_limit_bytes,reserved_run_bytes:reservation.reserved_run_bytes,
        reservation_count:reservation.reservations,...event})).catch(()=>{});}catch{}
    };
    try{
      const request={runId,offset_chars,max_chars,response_limit_bytes:reservation.response_limit_bytes-overhead,dispatchBinding,
        ...(expected?{expected_unit_sha256:expected.unit_sha256}:{} )};
      assertClaimedKbOwnerDispatch({capability:ownerDispatchCapability,dispatchBinding});
      const result=await provider.exact({schema:"gace.kb.search-locator/v1",knowledge_id:locator.knowledge_id,source_ref:locator.source_ref,catalog_commit:locator.catalog_commit},request);
      assertClaimedKbOwnerDispatch({capability:ownerDispatchCapability,dispatchBinding});
      admitKbValue(result,{policy:responsePolicy});
      const exactKeys=(o,keys)=>o&&typeof o==="object"&&!Array.isArray(o)&&Object.keys(o).sort().join("|")===[...keys].sort().join("|");
      const sha=v=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
      const small=(v,max)=>typeof v==="string"&&v.trim()===v&&v.length>0&&!/[\r\n]/.test(v)&&Buffer.byteLength(v,"utf8")<=max;
      if(!exactKeys(result,["schema","authority","scope","knowledge_id","source_ref","catalog_commit","origin_repository","origin_commit","unit_sha256","unit_length_chars","excerpt","excerpt_sha256","range","source_hashes","owner_source_sha256"])||
        result.schema!=="gace.kb.owner-exact-excerpt/v1"||result.authority!=="ACTIVE_CURRENT_READ_ONLY"||result.scope!=="KNOWLEDGE_UNIT_EXCERPT_ONLY"||
        result.knowledge_id!==locator.knowledge_id||result.source_ref!==locator.source_ref||result.catalog_commit!==locator.catalog_commit||
        !((result.origin_repository===null&&result.origin_commit===null)||(small(result.origin_repository,512)&&typeof result.origin_commit==="string"&&/^[a-f0-9]{40}$/.test(result.origin_commit)))||
        !sha(result.unit_sha256)||!sha(result.excerpt_sha256)||result.owner_source_sha256!==provider.exact_owner_source_sha256||
        !exactKeys(result.source_hashes,["knowledgeMetadataSha256","relationshipsSha256","casesSha256"])||!Object.values(result.source_hashes).every(sha)||
        !Number.isSafeInteger(result.unit_length_chars)||result.unit_length_chars<0||
        typeof result.excerpt!=="string"||!result.excerpt.isWellFormed()||result.excerpt.length>max_chars||
        createHash("sha256").update(result.excerpt,"utf8").digest("hex")!==result.excerpt_sha256||
        !exactKeys(result.range,["unit","offset_chars","end_offset_chars","next_offset_chars"])||result.range.unit!=="UTF16_CODE_UNITS"||
        result.range.offset_chars!==offset_chars||result.range.end_offset_chars!==offset_chars+result.excerpt.length||
        !Number.isSafeInteger(result.range.end_offset_chars)||result.range.end_offset_chars>result.unit_length_chars||
        result.range.next_offset_chars!==(result.range.end_offset_chars<result.unit_length_chars?result.range.end_offset_chars:null)||
        (!result.excerpt.length&&result.unit_length_chars!==0)||
        (offset_chars===0&&result.range.end_offset_chars===result.unit_length_chars&&result.unit_sha256!==result.excerpt_sha256))fail("KB_EXACT_PROOF_INVALID");
      const identity={unit_sha256:result.unit_sha256,source_hashes:result.source_hashes,owner_source_sha256:result.owner_source_sha256,origin_repository:result.origin_repository,origin_commit:result.origin_commit,unit_length_chars:result.unit_length_chars};
      if(expected&&contentHash(expected)!==contentHash(identity))fail("KB_EXACT_SOURCE_CHANGED");
      // This is a verified excerpt of the knowledge unit, not a claim that
      // the whole upstream repository file was read or is semantically true.
      const projected={...result,...marker};
      if(contentHash(require("../runtime-evidence.js").scrub(projected))!==contentHash(projected))fail("KB_EXACT_REDACTION_BOUNDARY");
      const admitted=admitKbValue(projected,{policy:responsePolicy});
      log({status:"ADMITTED",projected_bytes:admitted.response_bytes,wire_bytes:null,excerpt_chars:result.excerpt.length});
      return projected;
    }catch(error){
      const code=typeof error?.code==="string"&&/^KB_[A-Z_]+$/.test(error.code)?error.code:"KB_PROVIDER_UNAVAILABLE";
      log({status:"REJECTED",error_code:code,projected_bytes:null,wire_bytes:null,excerpt_chars:null});
      if(error?.outcome_unknown===true)throw Object.assign(Error(code),{code,outcome_unknown:true});
      fail(code);
    }
  }
  async function promote(asset){
    if(!promoteAvailable)fail(legacy?"TGSERVER_ADAPTER_REQUIRED":"KB_NOT_CONFIGURED");
    // This new owner port is read-only. Gserver registration must remain in
    // the existing Gserver producer/owner admission path; never infer a
    // write grant merely from a function present on the read provider.
    return provider.promote(asset);
  }
  return Object.freeze({legacy,legacyAbsent:legacy&&!tgserver,binding,searchAvailable,exactAvailable,scope,search,exact,promote});
}
module.exports={BINDING_SCHEMA,validateKnowledgeOwnerBinding,selectKnowledgeOwner,createKnowledgeOwnerPort};
