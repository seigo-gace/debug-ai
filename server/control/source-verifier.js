"use strict";

const {contentHash}=require("../../orchestrator/durable-contracts.js");

const STATUS=Object.freeze({
  VERIFIED:"VERIFIED",
  FAIL:"FAIL",
  UNKNOWN:"UNKNOWN",
  NOT_REQUESTED:"NOT_REQUESTED",
  SUPPORTED:"SUPPORTED",
  UNSUPPORTED:"UNSUPPORTED",
});
const DECISION=Object.freeze({
  VERIFIED_BOUNDARY:"VERIFIED_BOUNDARY",
  REJECTED_BOUNDARY:"REJECTED_BOUNDARY",
  INSUFFICIENT_SOURCE_IDENTITY:"INSUFFICIENT_SOURCE_IDENTITY",
  INSUFFICIENT_VERSION_AUTHORITY:"INSUFFICIENT_VERSION_AUTHORITY",
  INSUFFICIENT_SEMANTIC_AUTHORITY:"INSUFFICIENT_SEMANTIC_AUTHORITY",
});
const MAX_TEXT=4000;
const MAX_VALUES=32;
const COLLECTION_POLICY="REGISTERED_KB_OR_INDEPENDENT_GENERAL_V1";
const REQUEST_BINDING_SCHEMA="debugai.source-verification-request-binding/v1";
const REQUEST_FIELDS=Object.freeze(["expected_source_ref","expected_version","required_quote","claim"]);
const VERIFICATION_FIELDS=Object.freeze([
  "evidence_id","source_type","source_ref","integrity_digest","provenance_status","source_identity_status",
  "version_applicability_status","required_quote_status","claim_support_status","verification_decision","usable_for_supported_claim"
]);
const ADMITTED_SOURCE_VERIFIERS=new Set(["researcher","local_reviewer"]);
function collectionSource(payload,sourceType){
  return sourceType==="OFFICIAL_EXTERNAL"&&payload?.source_assessment?.policy===COLLECTION_POLICY;
}
function literalPublicSource(payload,sourceType){
  return collectionSource(payload,sourceType)||(sourceType==="TOOL_RESULT:authority.github.read"&&payload?.retrieval_status==="VERIFIED_BLOB");
}
// Digest the exact argument bytes, not a casefolded/normalized approximation
// or the status that resulted from checking them. Do not persist question,
// claims or quotes in receipts solely to bind the verification request.
function requestFieldDigest(field,value){
  if(value===undefined||value===null||value==="")return null;
  if(typeof value!=="string"||value.length>MAX_TEXT)throw Error("SOURCE_VERIFY_REQUEST_BINDING_INVALID");
  return contentHash({schema:REQUEST_BINDING_SCHEMA,field,value});
}
function makeRequestBinding(args,verificationActor,verificationTaskContextDigest){
  if(verificationActor!==null&&!ADMITTED_SOURCE_VERIFIERS.has(verificationActor))throw Error("SOURCE_VERIFY_ACTOR_INVALID");
  if(verificationTaskContextDigest!==null&&
     (typeof verificationTaskContextDigest!=="string"||! /^[a-f0-9]{64}$/.test(verificationTaskContextDigest)))
    throw Error("SOURCE_VERIFY_TASK_CONTEXT_INVALID");
  return Object.freeze({schema:REQUEST_BINDING_SCHEMA,actor_role:verificationActor,task_context_sha256:verificationTaskContextDigest,...Object.fromEntries(
    REQUEST_FIELDS.map(field=>[field+"_sha256",requestFieldDigest(field,args[field])])
  )});
}
function strictSourceIdentity(sourceRef,payload,args,sourceType){
  const wanted=args.expected_source_ref;
  if(wanted===undefined||wanted===null||wanted==="")return typeof sourceRef==="string"&&sourceRef.length?STATUS.VERIFIED:STATUS.UNKNOWN;
  const locators=collectionSource(payload,sourceType)?[sourceRef,payload.url]:[sourceRef];
  return typeof wanted==="string"&&locators.includes(wanted)?STATUS.VERIFIED:STATUS.FAIL;
}
function strictVersionStatus(payload,expected){
  if(expected===undefined||expected===null||expected==="")return STATUS.NOT_REQUESTED;
  return typeof payload?.version!=="string"||!payload.version?STATUS.UNKNOWN:payload.version===expected?STATUS.VERIFIED:STATUS.FAIL;
}

function normalize(value){return String(value??"").normalize("NFKC").replace(/\s+/gu," ").trim();}
function normalizeCasefold(value){return normalize(value).toLowerCase();}
function boundedString(value,name,{required=false,max=MAX_TEXT}={}){
  const out=normalize(value);
  if(required&&!out)throw new Error(`${name}_REQUIRED`);
  if(out.length>max)throw new Error(`${name}_TOO_LONG`);
  return out;
}
function pushString(out,value){
  if(typeof value!=="string")return;
  const text=normalize(value);if(!text||text.length>MAX_TEXT||out.includes(text)||out.length>=MAX_VALUES)return;out.push(text);
}
function pushMany(out,value){
  if(Array.isArray(value)){for(const item of value)pushString(out,item);return;}
  pushString(out,value);
}
function directTextCandidates(payload){
  const source=payload&&typeof payload==="object"&&!Array.isArray(payload)?payload:{},out=[];
  for(const key of ["excerpt","statement","claim","text","content","summary"])pushString(out,source[key]);
  for(const key of ["claims","supports","statements","direct_claims"])pushMany(out,source[key]);
  return out;
}
function authoritativeClaimCandidates(payload,sourceType){
  const source=payload&&typeof payload==="object"&&!Array.isArray(payload)?payload:{},out=[],type=String(sourceType||"");
  if(type==="OFFICIAL_EXTERNAL"){
    // A collected general-web agreement is a contextual observation, not
    // a registered primary original. Its verbatim quote can be checked,
    // but a machine match alone must not turn it into primary authority.
    if(source.source_assessment?.policy!=="REGISTERED_KB_OR_INDEPENDENT_GENERAL_V1"||
       source.authority==="REGISTERED_PUBLIC_KB")pushString(out,source.excerpt);
  }
  else if(type==="TOOL_RESULT:source.read")pushString(out,source.content);
  else if(type==="TOOL_RESULT:authority.github.read"&&source.retrieval_status==="VERIFIED_BLOB")pushString(out,source.excerpt);
  return out;
}
function contradictionCandidates(payload,sourceType){
  if(String(sourceType||"")!=="OFFICIAL_EXTERNAL")return[];
  const source=payload&&typeof payload==="object"&&!Array.isArray(payload)?payload:{},out=[];
  for(const key of ["contradicts","contradicted_claims","unsupported_claims","rejected_claims"])pushMany(out,source[key]);
  return out;
}
function versionCandidates(payload){
  const source=payload&&typeof payload==="object"&&!Array.isArray(payload)?payload:{},out=[];
  for(const key of ["version","bound_version","runtime_version","software_version","version_ref","target_version"])pushString(out,source[key]);
  for(const key of ["versions","supported_versions","applicable_versions"])pushMany(out,source[key]);
  return out;
}
function sourceIdentityStatus(sourceRef,expectedSourceRef){
  const expected=boundedString(expectedSourceRef,"SOURCE_VERIFY_EXPECTED_SOURCE_REF");
  if(!expected)return sourceRef?STATUS.VERIFIED:STATUS.UNKNOWN;
  const actual=normalize(sourceRef);if(!actual)return STATUS.UNKNOWN;
  return actual===expected?STATUS.VERIFIED:STATUS.FAIL;
}
function versionStatus(payload,expectedVersion){
  const expected=boundedString(expectedVersion,"SOURCE_VERIFY_EXPECTED_VERSION");
  if(!expected)return STATUS.NOT_REQUESTED;
  const candidates=versionCandidates(payload);if(!candidates.length)return STATUS.UNKNOWN;
  const needle=normalizeCasefold(expected);
  return candidates.some(item=>normalizeCasefold(item)===needle)?STATUS.VERIFIED:STATUS.FAIL;
}
function originalSourceText(payload,sourceType){
  const source=payload&&typeof payload==="object"&&!Array.isArray(payload)?payload:{};
  if(sourceType==="OFFICIAL_EXTERNAL")return source.excerpt;
  if(sourceType==="TOOL_RESULT:source.read")return source.content;
  if(sourceType==="TOOL_RESULT:authority.github.read"&&source.retrieval_status==="VERIFIED_BLOB")return source.excerpt;
  return null;
}
function quoteStatus(payload,requiredQuote,sourceType){
  if(requiredQuote==null||requiredQuote==="")return STATUS.NOT_REQUESTED;
  if(typeof requiredQuote!=="string")throw new Error("SOURCE_VERIFY_REQUIRED_QUOTE_INVALID");
  if(requiredQuote.length>MAX_TEXT)throw new Error("SOURCE_VERIFY_REQUIRED_QUOTE_TOO_LONG");
  if(!requiredQuote.trim())return STATUS.NOT_REQUESTED;
  // Verbatim quotes retain case, whitespace and Unicode. The registered
  // source is already bounded by Tool/Evidence admission; do not discard
  // an otherwise valid source page merely because it exceeds claim length.
  const source=originalSourceText(payload,sourceType);
  if(typeof source!=="string"||!source.length)return STATUS.UNKNOWN;
  if(source.includes(requiredQuote))return STATUS.VERIFIED;
  // The COLLECT_ONLY excerpt is bounded source evidence. Absence from this
  // excerpt does not prove absence from the entire original document.
  if(sourceType==="OFFICIAL_EXTERNAL"&&payload?.source_assessment?.policy==="REGISTERED_KB_OR_INDEPENDENT_GENERAL_V1")return STATUS.UNKNOWN;
  // A VERIFIED_BLOB receipt proves the retrieved full file identity, not
  // that this single bounded excerpt includes every original character.
  if(sourceType==="TOOL_RESULT:authority.github.read"&&payload?.retrieval_status==="VERIFIED_BLOB"&&
     !(payload.offset_chars===0&&payload.next_offset_chars===null&&payload.source_length_chars===source.length))return STATUS.UNKNOWN;
  if(sourceType==="TOOL_RESULT:source.read"&&(payload?.truncated===true||
     (Number.isSafeInteger(payload?.offset_chars)&&payload.offset_chars>0)))return STATUS.UNKNOWN;
  return STATUS.FAIL;
}
function claimSupportStatus(payload,claim,sourceType){
  const requested=boundedString(claim,"SOURCE_VERIFY_CLAIM");
  if(!requested)return STATUS.NOT_REQUESTED;
  if(literalPublicSource(payload,sourceType)){
    // Public source code, symbols, commands and Unicode literals are not
    // interchangeable under NFKC or casefold. An exact literal comparison is
    // a bounded textual observation; semantic interpretation stays with the
    // independent evaluator. General agreement is never primary authority.
    if(collectionSource(payload,sourceType)&&payload.authority!=="REGISTERED_PUBLIC_KB")return STATUS.UNKNOWN;
    const source=originalSourceText(payload,sourceType);
    return typeof claim==="string"&&typeof source==="string"&&claim===source?STATUS.SUPPORTED:STATUS.UNKNOWN;
  }
  const needle=normalizeCasefold(requested);
  if(contradictionCandidates(payload,sourceType).some(item=>normalizeCasefold(item)===needle))return STATUS.UNSUPPORTED;
  if(authoritativeClaimCandidates(payload,sourceType).some(item=>normalizeCasefold(item)===needle))return STATUS.SUPPORTED;
  return STATUS.UNKNOWN;
}
function verificationDecision({sourceIdentity,version,quote,claimSupport}){
  if(sourceIdentity===STATUS.FAIL||version===STATUS.FAIL||quote===STATUS.FAIL||claimSupport===STATUS.UNSUPPORTED)return DECISION.REJECTED_BOUNDARY;
  if(sourceIdentity===STATUS.UNKNOWN)return DECISION.INSUFFICIENT_SOURCE_IDENTITY;
  if(version===STATUS.UNKNOWN)return DECISION.INSUFFICIENT_VERSION_AUTHORITY;
  if(quote===STATUS.UNKNOWN||claimSupport===STATUS.UNKNOWN)return DECISION.INSUFFICIENT_SEMANTIC_AUTHORITY;
  return DECISION.VERIFIED_BOUNDARY;
}
function verifySourceBoundary({evidenceId,sourceType,sourceRef,payload,integrityDigest,args={},verificationActor=null,verificationTaskContextDigest=null}={}){
  const evidence=boundedString(evidenceId,"SOURCE_VERIFY_EVIDENCE_ID",{required:true,max:200}),type=String(sourceType||"UNKNOWN");
  const digest=boundedString(integrityDigest,"SOURCE_VERIFY_INTEGRITY_DIGEST",{required:true,max:128});
  if(!/^[a-f0-9]{64}$/i.test(digest))throw new Error("SOURCE_VERIFY_INTEGRITY_DIGEST_INVALID");
  const literal=literalPublicSource(payload,type);
  const requestBinding=makeRequestBinding(args,verificationActor,verificationTaskContextDigest);
  const identity=literal?strictSourceIdentity(sourceRef,payload,args,type):sourceIdentityStatus(sourceRef,args.expected_source_ref);
  const version=literal?strictVersionStatus(payload,args.expected_version):versionStatus(payload,args.expected_version);
  const quote=quoteStatus(payload,args.required_quote,type),claim=claimSupportStatus(payload,args.claim,type);
  const decision=verificationDecision({sourceIdentity:identity,version,quote,claimSupport:claim});
  const usable=decision===DECISION.VERIFIED_BOUNDARY&&claim===STATUS.SUPPORTED&&(version===STATUS.VERIFIED||version===STATUS.NOT_REQUESTED);
  const material={evidence_id:evidence,source_type:type,source_ref:sourceRef===null||sourceRef===undefined?null:String(sourceRef),integrity_digest:digest,provenance_status:STATUS.VERIFIED,source_identity_status:identity,version_applicability_status:version,required_quote_status:quote,claim_support_status:claim,verification_decision:decision,usable_for_supported_claim:usable,request_binding:requestBinding};
  const semanticPolicy=collectionSource(payload,type)&&payload.authority!=="REGISTERED_PUBLIC_KB"?
    "Collected general agreement is contextual; a literal quote match alone is not primary authority. Non-match remains UNKNOWN. Version applicability is VERIFIED only from the exact structured version.":
    literal?
    "SUPPORTED is emitted only for the exact literal primary excerpt, not casefold, Unicode normalization or paraphrase. Non-match on a bounded page remains UNKNOWN; a complete verified source can reject an absent quote. Version and source identity are exact. The request binding records the checked arguments, admitted caller role and original role-context digest when available, not independent semantic correctness.":
    "SUPPORTED is emitted only for exact normalized direct text from OFFICIAL_EXTERNAL excerpt or TOOL_RESULT:source.read content. Non-match remains UNKNOWN, never UNSUPPORTED. Explicit contradiction is accepted only from OFFICIAL_EXTERNAL structured contradiction fields. Version applicability is VERIFIED only from exact structured version fields.";
  return Object.freeze({schema:"debugai.source-verification/v1",verification_id:`SVR_${contentHash(material).slice(0,24)}`,...material,semantic_policy:semanticPolicy});
}

// Public-source recovery establishes a bounded provenance result only. It
// does not independently qualify the model's semantic answer or the mission.
function verifiedPublicSourceReceipt(source,verification){
  const d=verification?.data,s=source?.data;
  // Recheck both persisted receipts before using this boundary independently.
  // Lazy import avoids the Tool runtime's existing source-verifier dependency
  // at module initialization; no second registry or request is introduced.
  try{
    const {assertToolResultIntegrity}=require("./read-only-tool-runtime.js");
    assertToolResultIntegrity(source);assertToolResultIntegrity(verification);
    if(!d||!VERIFICATION_FIELDS.every(field=>Object.hasOwn(d,field)))return false;
    const material=Object.fromEntries(VERIFICATION_FIELDS.map(field=>[field,d[field]]));
    if(Object.hasOwn(d,"request_binding")){
      const b=d.request_binding,expectedKeys=["schema","actor_role","task_context_sha256",...REQUEST_FIELDS.map(k=>k+"_sha256")].sort();
      if(!b||typeof b!=="object"||Array.isArray(b)||Object.keys(b).sort().join("|")!==expectedKeys.join("|")||
         b.schema!==REQUEST_BINDING_SCHEMA||(b.actor_role!==null&&!ADMITTED_SOURCE_VERIFIERS.has(b.actor_role))||
         (b.task_context_sha256!==null&&!/^[a-f0-9]{64}$/.test(b.task_context_sha256||""))||
         REQUEST_FIELDS.some(k=>b[k+"_sha256"]!==null&&!/^[a-f0-9]{64}$/.test(b[k+"_sha256"]||""))||
         !b.required_quote_sha256||b.expected_version_sha256!==requestFieldDigest("expected_version",s?.version)||
         (b.expected_source_ref_sha256!==null&&b.expected_source_ref_sha256!==requestFieldDigest("expected_source_ref",s?.source_ref)))return false;
      material.request_binding=b;
    }
    // Old v1 receipts retain their historical status/source provenance and
    // exact digest. They are not relabelled as argument- or actor-bound.
    if(d.verification_id!=="SVR_"+contentHash(material).slice(0,24))return false;
  }catch{return false;}
  return source?.status==="OK"&&source.tool==="authority.github.read"&&s?.retrieval_status==="VERIFIED_BLOB"&&
    verification?.status==="OK"&&verification.tool==="source.verify"&&d?.schema==="debugai.source-verification/v1"&&
    d.evidence_id===source.evidence_id&&/^[a-f0-9]{64}$/.test(source.integrity?.result_sha256||"")&&d.integrity_digest===source.integrity.result_sha256&&
    typeof s.source_ref==="string"&&s.source_ref.length>0&&d.source_ref===s.source_ref&&d.source_type==="TOOL_RESULT:authority.github.read"&&
    d.provenance_status===STATUS.VERIFIED&&d.source_identity_status===STATUS.VERIFIED&&d.version_applicability_status===STATUS.VERIFIED&&
    d.required_quote_status===STATUS.VERIFIED&&d.verification_decision===DECISION.VERIFIED_BOUNDARY;
}
function verifiedPublicResearchBoundary(research,records){
  if(research?.research_status!=="SUPPORTED"||typeof research.bound_version!=="string"||!research.bound_version.trim())return false;
  const ids=new Set(research.evidence_refs||[]);
  const sources=records.filter(r=>r.tool==="authority.github.read"&&r.data?.retrieval_status==="VERIFIED_BLOB"&&ids.has(r.evidence_id));
  if(!sources.length)return false;
  return sources.every(r=>strictVersionStatus(r.data,research.bound_version)===STATUS.VERIFIED&&records.some(v=>verifiedPublicSourceReceipt(r,v)));
}
// A single exact edition checked by the researcher cannot be renamed (or
// dropped) in its own SUPPORTED output. This is a negative consistency guard,
// not a semantic source qualification or a requirement to use a particular Tool.
function researchCollectionEditionMismatch(research,records,toolResults){
  if(research?.research_status!=="SUPPORTED"||!Array.isArray(research.evidence_refs))return false;
  const {assertEvidenceRecord}=require("./evidence-registry.js");
  const {assertToolResultIntegrity}=require("./read-only-tool-runtime.js");
  const ids=new Set(research.evidence_refs);
  const sources=records.filter(r=>ids.has(r?.evidence_id)&&collectionSource(r.payload,r.source_type));
  if(!sources.length)return false;
  for(const r of sources)assertEvidenceRecord(r);
  const versions=new Set(sources.map(r=>r.payload.version));
  // A multi-edition comparison has its own semantic contract. Do not infer
  // a single target version for it from the first observed source.
  if(versions.size!==1||typeof [...versions][0]!=="string"||![...versions][0])return false;
  const version=[...versions][0];
  const explicit=sources.some(r=>r.payload.source_assessment.local_required_edition===version);
  const checked=sources.some(r=>toolResults.some(v=>{
    const d=v?.data,b=d?.request_binding;
    if(v?.status!=="OK"||v.tool!=="source.verify"||d?.evidence_id!==r.evidence_id||
       d.integrity_digest!==r.integrity.content_sha256||d.source_type!=="OFFICIAL_EXTERNAL"||
       d.source_ref!==r.source_ref||d.version_applicability_status!==STATUS.VERIFIED||
       b?.actor_role!=="researcher"||b.expected_version_sha256!==requestFieldDigest("expected_version",version))return false;
    assertToolResultIntegrity(v);return true;
  }));
  return (explicit||checked)&&strictVersionStatus({version},research.bound_version)!==STATUS.VERIFIED;
}
// A wholly cited one-edition direct Git source scope can establish this
// exact negative consistency check. Mixed/unverified evidence and actual
// multi-edition comparisons remain outside the guard.
function researchPublicEditionMismatch(research,toolResults){
  if(research?.research_status!=="SUPPORTED"||!Array.isArray(research.evidence_refs)||!Array.isArray(toolResults))return false;
  const ids=new Set(research.evidence_refs);
  const sources=toolResults.filter(r=>r?.tool==="authority.github.read"&&ids.has(r.evidence_id));
  if(!sources.length)return false;
  const verified=(source,receipt)=>receipt?.data?.request_binding?.actor_role==="researcher"&&verifiedPublicSourceReceipt(source,receipt);
  if(sources.some(source=>!toolResults.some(receipt=>verified(source,receipt))))return false;
  if([...ids].some(id=>!sources.some(source=>source.evidence_id===id)&&!toolResults.some(receipt=>receipt.evidence_id===id&&sources.some(source=>verified(source,receipt)))))return false;
  const versions=new Set(sources.map(source=>source.data.version));
  if(versions.size!==1)return false;
  const version=[...versions][0];
  return typeof version==="string"&&version.length>0&&strictVersionStatus({version},research.bound_version)!==STATUS.VERIFIED;
}
// Direct Git originals have the same exact-literal negative consistency
// boundary as collected originals. Apply only when every cited verified
// blob is from the bound edition and the exact asserted literal was checked
// against each by the same admitted researcher context. Supporting, unchecked,
// unrelated, or multi-edition evidence remains outside this negative guard.
// This is bounded literal consistency, not whole-document absence or semantics.
function researchPublicQuoteUnverified(research,toolResults){
  if(research?.research_status!=="SUPPORTED"||typeof research.answer!=="string"||!research.answer.trim()||research.answer.length>MAX_TEXT||
     !Array.isArray(research.evidence_refs)||!Array.isArray(toolResults))return false;
  const ids=new Set(research.evidence_refs),sources=toolResults.filter(r=>r?.tool==="authority.github.read"&&ids.has(r.evidence_id));
  if(!sources.length)return false;
  const {assertToolResultIntegrity}=require("./read-only-tool-runtime.js"),admittedRefs=new Set();
  let contexts=null;
  for(const source of sources){
    const payload=source.data,sourceType="TOOL_RESULT:authority.github.read";
    if(source.status!=="OK"||payload?.retrieval_status!=="VERIFIED_BLOB"||typeof payload.version!=="string"||
       strictVersionStatus(payload,research.bound_version)!==STATUS.VERIFIED)return false;
    const trusted=toolResults.filter(v=>v?.data?.request_binding?.actor_role==="researcher"&&verifiedPublicSourceReceipt(source,v));
    if(!trusted.length||quoteStatus(payload,research.answer,sourceType)===STATUS.VERIFIED)return false;
    const negative=toolResults.filter(v=>{
      const d=v?.data,b=d?.request_binding,context=b?.task_context_sha256;
      if(v?.status!=="OK"||v.tool!=="source.verify"||d?.evidence_id!==source.evidence_id||
         b?.actor_role!=="researcher"||typeof context!=="string"||!/^[a-f0-9]{64}$/.test(context)||
         !trusted.some(t=>t.data.request_binding.task_context_sha256===context)||
         ![STATUS.UNKNOWN,STATUS.FAIL].includes(d.required_quote_status))return false;
      assertToolResultIntegrity(v);
      const exact=verifySourceBoundary({evidenceId:source.evidence_id,sourceType,sourceRef:payload.source_ref,payload,
        integrityDigest:source.integrity.result_sha256,verificationActor:"researcher",verificationTaskContextDigest:context,
        args:{expected_source_ref:payload.source_ref,expected_version:payload.version,required_quote:research.answer}});
      return contentHash(d)===contentHash(exact);
    });
    if(!negative.length)return false;
    const own=new Set(negative.map(v=>v.data.request_binding.task_context_sha256));
    contexts=contexts===null?own:new Set([...contexts].filter(c=>own.has(c)));
    if(!contexts.size)return false;
    admittedRefs.add(source.evidence_id);
    for(const v of [...trusted,...negative])admittedRefs.add(v.evidence_id);
  }
  return [...ids].every(id=>admittedRefs.has(id));
}
// An exact literal cannot be claimed as the answer when every cited,
// admitted collection original was checked for that same literal and none
// of the observed excerpts verifies it. This is not document-wide absence
// or a semantic judgment; unchecked or independently supporting evidence
// must not be rejected by this negative consistency guard.
function researchCollectionQuoteUnverified(research,records,toolResults){
  if(research?.research_status!=="SUPPORTED"||typeof research.answer!=="string"||
     !research.answer.trim()||research.answer.length>MAX_TEXT||!Array.isArray(research.evidence_refs))return false;
  const ids=new Set(research.evidence_refs);
  const sources=new Map(records.filter(r=>ids.has(r?.evidence_id)&&collectionSource(r.payload,r.source_type)).map(r=>[r.evidence_id,r]));
  if(!sources.size)return false;
  const multi=sources.size>1;
  // Extend only exact registered primary originals; legacy sole-original
  // handling remains unchanged. General agreement is not primary authority.
  if(multi&&[...sources.values()].some(r=>r.payload.authority!=="REGISTERED_PUBLIC_KB"))return false;
  const {assertEvidenceRecord}=require("./evidence-registry.js");
  const {assertToolResultIntegrity}=require("./read-only-tool-runtime.js");
  for(const source of sources.values())assertEvidenceRecord(source);
  const digest=requestFieldDigest("required_quote",research.answer);
  const sameSourceCheck=(v,source)=>v?.status==="OK"&&v.tool==="source.verify"&&
    v.data?.evidence_id===source.evidence_id&&v.data.integrity_digest===source.integrity.content_sha256&&
    v.data.source_type==="OFFICIAL_EXTERNAL"&&v.data.source_ref===source.source_ref&&
    v.data.request_binding?.actor_role==="researcher";
  // Other cited material may support a semantic explanation; do not infer
  // that this collection exhausts the researcher's evidence.
  if([...ids].some(id=>!sources.has(id)&&!toolResults.some(v=>v.evidence_id===id&&
    (!multi||v.data?.request_binding?.required_quote_sha256===digest)&&
    [...sources.values()].some(source=>sameSourceCheck(v,source)))))return false;
  let contexts=null;
  for(const source of sources.values()){
    if(quoteStatus(source.payload,research.answer,source.source_type)===STATUS.VERIFIED)return false;
    const exactChecks=toolResults.filter(v=>sameSourceCheck(v,source)&&v.data.request_binding.required_quote_sha256===digest);
    for(const v of exactChecks)assertToolResultIntegrity(v);
    if(exactChecks.some(v=>v.data.required_quote_status===STATUS.VERIFIED))return false;
    const negatives=exactChecks.filter(v=>[STATUS.UNKNOWN,STATUS.FAIL].includes(v.data.required_quote_status));
    if(!negatives.length)return false;
    if(multi){
      // Same real role-input context, not separately executed past research
      // or the independent reviewer's observations.
      const bound=new Set(negatives.map(v=>v.data.request_binding.task_context_sha256).filter(x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x)));
      contexts=contexts===null?bound:new Set([...contexts].filter(x=>bound.has(x)));
      if(!contexts.size)return false;
    }
  }
  return true;
}

module.exports={researchPublicQuoteUnverified,researchCollectionQuoteUnverified,researchCollectionEditionMismatch,researchPublicEditionMismatch,verifiedPublicSourceReceipt,verifiedPublicResearchBoundary,STATUS,DECISION,MAX_TEXT,MAX_VALUES,normalize,directTextCandidates,authoritativeClaimCandidates,contradictionCandidates,versionCandidates,sourceIdentityStatus,versionStatus,quoteStatus,claimSupportStatus,verificationDecision,verifySourceBoundary};
