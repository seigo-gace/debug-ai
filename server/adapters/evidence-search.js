"use strict";
const fs=require("node:fs");
const crypto=require("node:crypto");

class EvidenceSearchError extends Error{
  constructor(code,msg,meta={}){super(msg);this.name="EvidenceSearchError";this.code=code;this.meta=meta;}
}

function stableStringify(value){
  if(value===null||typeof value!=="object")return JSON.stringify(value);
  if(Array.isArray(value))return`[${value.map(stableStringify).join(",")}]`;
  const keys=Object.keys(value).sort();
  return`{${keys.map(key=>`${JSON.stringify(key)}:${stableStringify(value[key])}`).join(",")}}`;
}
function sha256(value){return crypto.createHash("sha256").update(value).digest("hex");}
function loadCredential(options){
  const raw=options.value!==undefined&&options.value!==null
    ?Buffer.from(String(options.value),"utf8")
    :options.file?fs.readFileSync(options.file):Buffer.alloc(0);
  if(raw.length<32)throw new EvidenceSearchError("EVIDENCE_SEARCH_SECRET_INVALID","Evidence Search internal secret must be at least 32 bytes");
  return raw;
}
function internalHeaders({body,key,callerId="debug-ai",requestId,now=Date.now(),ttlMs=60000,nonce=crypto.randomUUID()}){
  const fields={
    service:"astera-main",
    caller_id:String(callerId),
    request_id:String(requestId),
    issued_at:new Date(now).toISOString(),
    expires_at:new Date(now+ttlMs).toISOString(),
    nonce:String(nonce),
    body_sha256:sha256(Buffer.from(body,"utf8"))
  };
  const signature=crypto.createHmac("sha256",key).update(stableStringify(fields)).digest("hex");
  return{
    "x-astera-service":fields.service,
    "x-astera-caller-id":fields.caller_id,
    "x-astera-request-id":fields.request_id,
    "x-astera-issued-at":fields.issued_at,
    "x-astera-expires-at":fields.expires_at,
    "x-astera-nonce":fields.nonce,
    "x-astera-body-sha256":fields.body_sha256,
    "x-astera-signature":signature
  };
}
function mapEvidence(item){
  if(!item||typeof item!=="object")return null;
  const title=String(item.title||"").trim();
  const url=String(item.canonical_locator?.url||item.url||"").trim();
  if(!title||!url)return null;
  return{
    title,
    url,
    authority:String(item.source_role||item.authority_id||"unknown"),
    excerpt:String(item.excerpt||""),
    source_ref:item.candidate_id||item.canonical_record_id||url,
    provider_id:item.provider_id||null,
    content_hash:item.content_hash||null,
    published_at:item.published_at||null,
    updated_at:item.updated_at||null
  };
}

// Non-final results are diagnostic data only, never admitted evidence.
function qualityDiagnostic(envelope){
  const q=envelope?.quality?.final;
  if(!q||typeof q!=="object")return null;
  const code=value=>typeof value==="string"&&/^[A-Z0-9_]{1,100}$/.test(value)?value:null;
  const bp=value=>Number.isInteger(value)&&value>=0&&value<=10000?value:null;
  const hash=value=>typeof value==="string"&&/^[a-f0-9]{64}$/.test(value)?value:null;
  const scores={};for(const key of ["accuracy","provenance","suitability","corroboration","freshness","conflict_coverage"]){const v=bp(q.criterion_scores?.[key]);if(v!==null)scores[key]=v;}
  return {status:code(q.status),score_bp:bp(q.score_bp),initial_minimum_bp:bp(q.gates?.initial_minimum_bp),final_minimum_bp:bp(q.gates?.final_minimum_bp),criterion_scores:scores,blocking_reasons:Array.isArray(q.blocking_reasons)&&q.blocking_reasons.every(x=>code(x)!==null)?[...new Set(q.blocking_reasons)]:null,result_hash:hash(envelope.result_hash)};
}
// Validate only existing upstream invariants before dispatch. Missing
// conditions/queries keep the upstream default compiler; do not fabricate
// COUNTER queries, loosen source requirements, or silently discard input.
function validateAcquisitionPlan({conditions,preplanned_queries}){
  if(conditions!==undefined&&(!Array.isArray(conditions)||!conditions.some(c=>c?.class==="CORE")))
    throw new EvidenceSearchError("EVIDENCE_SEARCH_REQUEST_CONTRACT","CORE condition required",{code:"NO_CORE_CONDITION"});
  if(preplanned_queries===undefined)return;
  if(!Array.isArray(preplanned_queries)||!preplanned_queries.length)
    throw new EvidenceSearchError("EVIDENCE_SEARCH_REQUEST_CONTRACT","Nonempty preplanned queries required",{code:"INVALID_UPSTREAM_SEARCH_PLAN"});
  const claims=new Map(),roles=new Set(["OFFICIAL","PRIMARY","INDEPENDENT","VERSION","COUNTER","NUMERIC_LOWER","NUMERIC_UPPER","NUMERIC_ALTERNATE"]);
  for(const q of preplanned_queries){
    if(typeof q?.claim_id!=="string"||!q.claim_id.trim()||!roles.has(q.role)||typeof(q.normalized_query_text||q.text)!=="string"||!(q.normalized_query_text||q.text).trim())
      throw new EvidenceSearchError("EVIDENCE_SEARCH_REQUEST_CONTRACT","Incomplete preplanned query",{code:"INVALID_UPSTREAM_SEARCH_PLAN"});
    const id=q.claim_id.trim();if(!claims.has(id))claims.set(id,new Set());claims.get(id).add(q.role);
  }
  if([...claims.values()].some(roles=>!roles.has("COUNTER")))
    throw new EvidenceSearchError("EVIDENCE_SEARCH_REQUEST_CONTRACT","Every claim needs a counter query",{code:"COUNTER_ROLE_REQUIRED_BY_DESIGN"});
}
// Error details are diagnostic only. Never expose raw provider text, body,
// headers, secrets or arbitrary upstream values to a role or log.
function acquisitionErrorDiagnostic(error){
  if(!["EVIDENCE_SEARCH_HTTP","EVIDENCE_SEARCH_REQUEST_CONTRACT"].includes(error?.code))return null;
  const m=error.meta||{},out={};
  if(Number.isInteger(m.status)&&m.status>=400&&m.status<=599)out.http_status=m.status;
  if(typeof m.code==="string"&&/^[A-Z][A-Z0-9_]{0,99}$/.test(m.code))out.upstream_code=m.code;
  if(typeof m.request_id==="string"&&/^debugai_[a-f0-9-]{36}$/.test(m.request_id))out.request_id=m.request_id;
  return Object.keys(out).length?out:null;
}
function createEvidenceSearchAdapter(options={}){
  const baseUrl=options.baseUrl||process.env.DEBUG_AI_EVIDENCE_SEARCH_URL;
  const fetchImpl=options.fetchImpl||globalThis.fetch;
  const timeoutMs=Number(options.timeoutMs||30000);
  const callerId=options.callerId||process.env.DEBUG_AI_EVIDENCE_SEARCH_CALLER_ID||"debug-ai";
  const credentialValue=options.internalCredential||process.env.DEBUG_AI_EVIDENCE_SEARCH_SECRET;
  const credentialFile=options.internalCredentialFile||process.env.DEBUG_AI_EVIDENCE_SEARCH_SECRET_FILE;
  if(!baseUrl)throw new EvidenceSearchError("EVIDENCE_SEARCH_URL_REQUIRED","DEBUG_AI_EVIDENCE_SEARCH_URL is required");
  if(typeof fetchImpl!=="function")throw new EvidenceSearchError("FETCH_REQUIRED","fetch implementation is required");
  const key=loadCredential({value:credentialValue,file:credentialFile});
  const endpoint=new URL("/internal/v1/evidence/search",baseUrl).toString();
  const healthEndpoint=new URL("/healthz",baseUrl).toString();

  async function search({query,topics=[],limit=8,conditions,preplanned_queries}){
    const question=String(query||"").trim();
    if(!question)throw new EvidenceSearchError("QUERY_REQUIRED","query required");
    validateAcquisitionPlan({conditions,preplanned_queries});
    const requestId=`debugai_${crypto.randomUUID()}`;
    const payload={
      request_id:requestId,
      caller_id:callerId,
      question,
      context:Array.isArray(topics)&&topics.length?topics.map(String).join("\n"):"DebugAI evidence lookup",
      search:{free_projection:true,free_current:true,free_general_web:true},
      paid_search:{enabled:false},
      ...(conditions===undefined?{}:{conditions}),
      ...(preplanned_queries===undefined?{}:{preplanned_queries}),
      maximum_results:Math.max(1,Math.min(128,Number(limit)||8)),
      deadline_ms:Math.max(1000,Math.min(60000,timeoutMs))
    };
    const body=JSON.stringify(payload);
    const headers={
      "content-type":"application/json",
      ...internalHeaders({body,key,callerId,requestId,ttlMs:Math.min(timeoutMs+5000,60000)})
    };
    const ctl=new AbortController();
    const timer=setTimeout(()=>ctl.abort(),timeoutMs);
    try{
      const r=await fetchImpl(endpoint,{method:"POST",headers,body,signal:ctl.signal});
      const text=await r.text();
      let envelope;
      try{envelope=JSON.parse(text);}catch{throw new EvidenceSearchError("EVIDENCE_SEARCH_ENVELOPE","invalid JSON");}
      if(!r.ok)throw new EvidenceSearchError("EVIDENCE_SEARCH_HTTP",`Evidence Search HTTP ${r.status}`,{status:r.status,code:envelope?.code||null,request_id:requestId});
      if(envelope?.schema_version!=="astera.evidence-search.result.v1")throw new EvidenceSearchError("EVIDENCE_SEARCH_SCHEMA","unexpected Evidence Search schema");
      if(envelope?.ai_used!==false||envelope?.payment_executed!==false)throw new EvidenceSearchError("EVIDENCE_SEARCH_POLICY","Evidence Search violated non-AI/free-only contract");
      if(envelope?.status!=="FINAL_VALID")throw new EvidenceSearchError("EVIDENCE_SEARCH_NOT_FINAL",`Evidence Search status ${String(envelope?.status||"UNKNOWN")}`,{status:envelope?.status||null,request_id:envelope?.request_id||requestId,quality_diagnostic:qualityDiagnostic(envelope)});
      return(Array.isArray(envelope.evidence)?envelope.evidence:[]).map(mapEvidence).filter(Boolean);
    }catch(e){
      if(e?.name==="AbortError")throw new EvidenceSearchError("EVIDENCE_SEARCH_TIMEOUT",`Evidence Search timeout after ${timeoutMs}ms`);
      throw e;
    }finally{clearTimeout(timer);}
  }

  async function health(){
    const ctl=new AbortController();
    const timer=setTimeout(()=>ctl.abort(),Math.min(timeoutMs,3000));
    try{
      const r=await fetchImpl(healthEndpoint,{method:"GET",signal:ctl.signal});
      if(!r.ok)return null;
      return await r.json();
    }catch(e){if(e?.name==="AbortError")return null;throw e;}finally{clearTimeout(timer);}
  }

  return{endpoint,healthEndpoint,search,health};
}

module.exports={EvidenceSearchError,createEvidenceSearchAdapter,stableStringify,internalHeaders,mapEvidence,acquisitionErrorDiagnostic};
