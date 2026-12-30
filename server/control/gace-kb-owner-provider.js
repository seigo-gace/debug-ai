"use strict";
// Transport-neutral data adapter to the existing G-ACE KB owner. This does not
// create an endpoint, credentials, authorization, persistence, or a new Tool.
// It is dormant until an already-authenticated capability & receipt verifier
// are supplied by the existing owner. The existing RunAuthority owns budget
// and logs; this adapter never logs query, locator, excerpt or receipt contents.
const {contentHash}=require("../../orchestrator/durable-contracts.js");
const {limits,admitKbHits,admitKbValue,readBoundedKbJson}=require("./kb-response-admission.js");
const ID="gace-dev-kb";
const SOURCE_KEYS=["knowledgeMetadataSha256","relationshipsSha256","casesSha256"];
function fail(code){throw Object.assign(Error(code),{code});}
function exactKeys(v,keys){return !!v&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).sort().join("|")===[...keys].sort().join("|");}
function hex(v,n=64){return typeof v==="string"&&new RegExp("^"+"[a-f0-9]{"+n+"}$").test(v);}
function sourceHashes(v){if(!exactKeys(v,SOURCE_KEYS)||!Object.values(v).every(x=>hex(x)))fail("KB_OWNER_SOURCE_PIN_INVALID");return Object.freeze({...v});}
function text(v,max){return typeof v==="string"&&v.isWellFormed()&&v.length>0&&v.trim()===v&&!/[\u0000-\u001f\u007f]/.test(v)&&Buffer.byteLength(v,"utf8")<=max;}
function locator(v,catalog,allowOptional=false){
  const fields=["schema","knowledge_id","source_ref","catalog_commit"];
  if(!v||Array.isArray(v)||typeof v!=="object"||Object.keys(v).some(k=>!fields.includes(k)&&!(allowOptional&&["title","rank"].includes(k)))||
     v.schema!=="gace.kb.search-locator/v1"||!text(v.knowledge_id,512)||!text(v.source_ref,2048)||v.catalog_commit!==catalog||
     (Object.hasOwn(v,"title")&&!text(v.title,256))||(Object.hasOwn(v,"rank")&&(!Number.isSafeInteger(v.rank)||v.rank<1)))fail("KB_SEARCH_PROVENANCE_REQUIRED");
  return Object.freeze({...v});
}
function createGaceKbOwnerProvider({existing_route_binding,catalog_commit,source_hashes,exact_owner_source_sha256,response_policy,
  verifyExistingOwnerBinding,verifyExistingOwnerDispatch,invokeExistingOwner,verifyExistingOwnerReceipt}={}){
  if(!hex(existing_route_binding)||!hex(catalog_commit,40)||!hex(exact_owner_source_sha256)||!response_policy||
     typeof verifyExistingOwnerBinding!=="function"||typeof verifyExistingOwnerDispatch!=="function"||typeof invokeExistingOwner!=="function"||typeof verifyExistingOwnerReceipt!=="function")fail("KB_NOT_CONFIGURED");
  const policy=limits(response_policy), hashes=sourceHashes(source_hashes);
  const pin=Object.freeze({provider_id:ID,existing_route_binding,catalog_commit,source_hashes:hashes,exact_owner_source_sha256});
  function assertOwner(){if(verifyExistingOwnerBinding(pin)!==true)fail("KB_OWNER_BINDING_REQUIRED");}
  assertOwner();
  const route_binding=contentHash(pin);
  async function receive(action,args,cap,dispatchBinding){
    assertOwner();
    if(!Number.isSafeInteger(cap)||cap<1||cap>policy.maxResponseBytes)fail("KB_RESPONSE_TOO_LARGE");
    if(!text(args.runId,256))fail("KB_RUN_AUTHORITY_REQUIRED");
    // Internal adapter call arguments only, not a new network schema.
    // Authentication, scope, request/receipt identity and freshness remain
    // verified by the existing private owner transport/authorization guard.
    const request=Object.freeze({action,route_binding,...args,catalog_commit,response_limit_bytes:cap});
    const dkeys=["schema","request_id","run_id","operation_name","dispatch_record_digest","canonical_arguments_digest","input_binding_digest","repo_snapshot_id","producing_attempt_id","execution_epoch"];
    if(!exactKeys(dispatchBinding,dkeys)||dispatchBinding.schema!=="debugai.kb-owner-effect-dispatch/v1"||!hex(dispatchBinding.request_id)||
       dispatchBinding.run_id!==args.runId||dispatchBinding.operation_name!=="knowledge.search"||!hex(dispatchBinding.dispatch_record_digest)||
       !hex(dispatchBinding.canonical_arguments_digest)||!hex(dispatchBinding.input_binding_digest)||!text(dispatchBinding.repo_snapshot_id,512)||
       !text(dispatchBinding.producing_attempt_id,256)||!Number.isSafeInteger(dispatchBinding.execution_epoch)||dispatchBinding.execution_epoch<0)fail("KB_OWNER_DISPATCH_REQUIRED");
    const dispatchContext=Object.freeze({...dispatchBinding});
    // Transport callback must independently authenticate this existing durable
    // dispatch against the current Run/operation; metadata is not a credential.
    const bindingContext=Object.freeze({pin,request,request_digest:contentHash(request),dispatch_binding:dispatchContext});
    if(await verifyExistingOwnerDispatch(bindingContext)!==true)fail("KB_OWNER_DISPATCH_NOT_ADMITTED");
    try{
    const dispatch=await invokeExistingOwner(request,dispatchContext);
    if(!dispatch||typeof dispatch!=="object"||!dispatch.response||!dispatch.receipt)fail("KB_OWNER_RECEIPT_REQUIRED");
    const bounded=limits({...policy,maxResponseBytes:cap,maxHitBytes:Math.min(policy.maxHitBytes,cap)});
    const read=await readBoundedKbJson(dispatch.response,{policy:bounded,remainingBytes:cap,includeWireDigest:true});
    // Existing verifier must authenticate the *exact received wire bytes*
    // and bind them to this operation, Run, route, immutable data pins,
    // actual executed outcome, and existing receipt/freshness. A string
    // receipt or model-generated claim is not authorization.
    if(await verifyExistingOwnerReceipt(dispatch.receipt,Object.freeze({...bindingContext,wire_sha256:read.wire_sha256,wire_bytes:read.wire_bytes}))!==true)fail("KB_OWNER_RECEIPT_INVALID");
    if(await verifyExistingOwnerDispatch(bindingContext)!==true)fail("KB_OWNER_DISPATCH_NOT_ADMITTED");
    assertOwner();return {value:read.value,bounded};
    }catch(error){
      // Once the existing transport was invoked, no unverified failure is a
      // proof that Owner did not execute. Preserve UNKNOWN; never auto replay.
      throw Object.assign(Error(typeof error?.code==="string"?error.code:"KB_OWNER_OUTCOME_UNKNOWN"),{code:typeof error?.code==="string"?error.code:"KB_OWNER_OUTCOME_UNKNOWN",outcome_unknown:true});
    }
  }
  async function search(query,{runId,response_limit_bytes,dispatchBinding}={}){
    if(typeof query!=="string"||!query.isWellFormed()||!query.trim()||query.length>2000||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(query))fail("KB_SEARCH_QUERY_INVALID");
    const {value:v,bounded}=await receive("search",{runId,query,limit:policy.maxHits},response_limit_bytes,dispatchBinding);
    if(!exactKeys(v,["authority","coverage","exact_source_required","locators","noncatalog_results"])||v.authority!=="LOCATOR_ONLY"||v.coverage!=="UNKNOWN"||v.exact_source_required!==true||!Array.isArray(v.locators)||
       !Number.isSafeInteger(v.noncatalog_results)||v.noncatalog_results<0||v.noncatalog_results+v.locators.length>policy.maxHits)fail("KB_SEARCH_ENVELOPE_INVALID");
    const hits=v.locators.map(x=>locator(x,catalog_commit,true));
    if(new Set(hits.map(x=>x.knowledge_id)).size!==hits.length||hits.some(x=>Object.hasOwn(x,"rank")&&x.rank>policy.maxHits))fail("KB_SEARCH_PROVENANCE_REQUIRED");
    admitKbHits(hits,{policy:bounded});return hits;
  }
  async function exact(rawLocator,{runId,offset_chars,max_chars,response_limit_bytes,expected_unit_sha256,dispatchBinding}={}){
    const loc=locator(rawLocator,catalog_commit,false);
    if(!Number.isSafeInteger(offset_chars)||offset_chars<0||!Number.isSafeInteger(max_chars)||max_chars<1||max_chars>2400||
       (expected_unit_sha256!==undefined&&!hex(expected_unit_sha256)))fail("KB_EXACT_RANGE_INVALID");
    const args={runId,locator:loc,offset_chars,max_chars,...(expected_unit_sha256!==undefined?{expected_unit_sha256}:{})};
    const {value:v,bounded}=await receive("exact",args,response_limit_bytes,dispatchBinding);
    if(!v||v.schema!=="gace.kb.owner-exact-excerpt/v1"||v.authority!=="ACTIVE_CURRENT_READ_ONLY"||v.scope!=="KNOWLEDGE_UNIT_EXCERPT_ONLY"||
       v.knowledge_id!==loc.knowledge_id||v.source_ref!==loc.source_ref||v.catalog_commit!==catalog_commit||v.owner_source_sha256!==exact_owner_source_sha256||
       contentHash(sourceHashes(v.source_hashes))!==contentHash(hashes)||(expected_unit_sha256!==undefined&&v.unit_sha256!==expected_unit_sha256))fail("KB_EXACT_SOURCE_CHANGED");
    // Existing knowledge-owner-port validates full exact type, range, hashes,
    // response budget, excerpt provenance and scrub boundary. Do not duplicate.
    admitKbValue(v,{policy:bounded});return v;
  }
  return Object.freeze({provider_id:ID,route_binding,response_policy:policy,exact_owner_source_sha256,search,exact});
}
module.exports={createGaceKbOwnerProvider};
