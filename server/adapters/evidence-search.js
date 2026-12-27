"use strict";
const fs=require("node:fs");
const crypto=require("node:crypto");

const BOUNDED_STRING_ARRAY_MAX_ITEMS=32;
const BOUNDED_STRING_MAX_LEN=512;
const STRUCTURED_QUESTION_MAX_LEN=200;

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

function boundedToken(value){return typeof value==="string"&&/^[A-Z0-9_]{1,100}$/.test(value)?value:null;}
function boundedProviderCode(value){return typeof value==="string"&&/^[A-Za-z0-9_.-]{1,100}$/.test(value)?value:null;}
function boundedBp(value){return Number.isInteger(value)&&value>=0&&value<=10000?value:null;}
function boundedHash64(value){return typeof value==="string"&&/^[a-f0-9]{64}$/.test(value)?value:null;}
function dedupeStrings(values,max=BOUNDED_STRING_ARRAY_MAX_ITEMS){
  const out=[],seen=new Set();
  for(const value of values){
    const s=String(value||"").trim();
    if(!s||s.length>BOUNDED_STRING_MAX_LEN||seen.has(s))continue;
    seen.add(s);out.push(s);
    if(out.length>=max)break;
  }
  return out;
}
function validateBoundedStringArray(fieldName,value){
  if(value===undefined)return undefined;
  if(!Array.isArray(value))throw new EvidenceSearchError("EVIDENCE_SEARCH_REQUEST_CONTRACT",`${fieldName} must be an array`,{code:"INVALID_UPSTREAM_SEARCH_PLAN"});
  if(value.length>BOUNDED_STRING_ARRAY_MAX_ITEMS)throw new EvidenceSearchError("EVIDENCE_SEARCH_REQUEST_CONTRACT",`${fieldName} exceeds maximum length`,{code:"INVALID_UPSTREAM_SEARCH_PLAN"});
  const out=[];
  for(const item of value){
    if(typeof item!=="string")throw new EvidenceSearchError("EVIDENCE_SEARCH_REQUEST_CONTRACT",`${fieldName} elements must be strings`,{code:"INVALID_UPSTREAM_SEARCH_PLAN"});
    const s=item.trim();
    if(!s||s.length>BOUNDED_STRING_MAX_LEN)throw new EvidenceSearchError("EVIDENCE_SEARCH_REQUEST_CONTRACT",`${fieldName} element out of bounds`,{code:"INVALID_UPSTREAM_SEARCH_PLAN"});
    out.push(s);
  }
  return dedupeStrings(out);
}

function firstSentenceGoal(text){
  const raw=String(text||"").trim();
  if(!raw)return"";
  const match=raw.match(/^[\s\S]*?(?:[.!?](?=\s|$)|$)/);
  const sentence=(match?match[0]:raw).trim();
  return sentence.length>STRUCTURED_QUESTION_MAX_LEN?sentence.slice(0,STRUCTURED_QUESTION_MAX_LEN).trim():sentence;
}

function literalCliOptionTokens(text){
  return dedupeStrings([...String(text||"").matchAll(/(?<![\w-])--[a-z][a-z0-9-]*/gi)].map(m=>m[0]));
}
function literalVersion(text){
  const match=String(text||"").match(/(?<![\w.])(v?\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?)(?![\w.])/);
  return match?match[1]:null;
}
// Local edition binding is deliberately separate from the legacy structured
// query: a version-only upstream condition is invalid without a CORE token.
// Use full caller context when it contains the (possibly truncated) question.
// Do not case-fold, normalize, coerce numeric editions, or select the first
// edition of a comparison. A range is not a single exact edition.
const COLLECTION_EDITION_PATTERN=/(?<![\w.])([vV]?\d+\.\d+\.\d+(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?)(?![\w+-]|\.\d)/g;
function collectionEditionFacts(texts){
  const editions=new Set();let range=false;
  for(const text of texts){
    for(const match of String(text||"").matchAll(COLLECTION_EDITION_PATTERN)){
      editions.add(match[1]);
      if(/(?:[<>]=?|[~^])\s*$/.test(text.slice(Math.max(0,match.index-8),match.index))||/^\s*(?:or\s+(?:later|newer|earlier|older)|and above|以上|以下|以降|以前)/i.test(text.slice(match.index+match[0].length)))range=true;
    }
  }
  return {editions,range};
}
function localCollectionEdition(question,topics,conditions){
  const context=Array.isArray(topics)?topics.filter(x=>typeof x==="string"&&x.trim()):[];
  const texts=context.some(x=>x.trim().startsWith(question))?context:[question,...context];
  const {editions,range}=collectionEditionFacts(texts);
  if(editions.size>1||range)throw new EvidenceSearchError("EVIDENCE_SEARCH_EDITION_AMBIGUOUS","Multiple or range edition requirements need independent clarification; no exact edition was selected");
  const edition=[...editions][0]??null;
  const versionConditions=(conditions||[]).filter(x=>x?.field==="version"&&x.operator==="EQ");
  const required=versionConditions.filter(x=>x.class!=="OPTIONAL");
  if(edition!==null&&required.some(x=>typeof x.expected_value!=="string"||x.expected_value!==edition))throw new EvidenceSearchError("EVIDENCE_SEARCH_EDITION_AMBIGUOUS","The explicit edition condition conflicts with the caller's literal edition");
  // A chosen upstream condition already uses the exact existing check.
  // Preserve explicitly optional context rather than silently changing it.
  return versionConditions.length?null:edition;
}
// Literal module specifiers (node:test, npm:pkg, std:fs) and backticked code spans; URLs excluded.
function literalCodeTokens(text){
  const full=String(text||"");
  const specifiers=[...full.matchAll(/(?<![\w/.:])([a-z][a-z0-9_-]{1,31}:[A-Za-z0-9_][A-Za-z0-9_./-]{0,63})(?![\w:])/g)].map(m=>m[1]).filter(x=>!/^(https?|ftp|file|mailto|data):/i.test(x)&&!x.includes("//"));
  const spans=[...full.matchAll(/`([^`\n]{1,64})`/g)].map(m=>m[1].trim()).filter(Boolean);
  return [...specifiers,...spans];
}
function verifiedSourceIdentifiers(source){
  if(!source||typeof source!=="object")return [];
  const identifiers=[];
  const repo=typeof source.repository==="string"?source.repository.trim():"";
  const version=typeof source.version==="string"?source.version.trim():"";
  const revision=typeof source.revision==="string"?source.revision.trim():"";
  const ref=typeof source.ref==="string"?source.ref.trim():"";
  const pathValue=typeof source.path==="string"?source.path.trim():"";
  const sourceRef=typeof source.source_ref==="string"?source.source_ref.trim():"";
  if(repo&&version)identifiers.push(`${repo}@${version}`);
  else if(repo&&ref)identifiers.push(`${repo}@${ref}`);
  if(/^[a-f0-9]{40}$/i.test(revision))identifiers.push(revision.toLowerCase());
  if(sourceRef)identifiers.push(sourceRef);
  if(pathValue)identifiers.push(pathValue);
  return identifiers;
}

function buildStructuredEvidenceQuery({rawRequest="",failure=null,verifiedSources=[]}={}){
  const full=String(rawRequest||failure?.message||failure?.summary||"").trim();
  const query=firstSentenceGoal(full)||"debug failure";
  const topics=full?[full]:[];
  const cliTokens=literalCliOptionTokens(full);
  const aliases=dedupeStrings([
    ...cliTokens,
    ...literalCodeTokens(full)
  ]);
  const identifiers=dedupeStrings([
    ...cliTokens,
    ...(Array.isArray(verifiedSources)?verifiedSources.flatMap(verifiedSourceIdentifiers):[])
  ]);
  const version=literalVersion(full);
  const conditions=[];
  for(const token of cliTokens){
    conditions.push({class:"CORE",field:"text",operator:"CONTAINS",expected_value:token});
  }
  if(version)conditions.push({class:"REQUIRED_CONTEXT",field:"version",operator:"EQ",expected_value:version});
  const hasCore=conditions.some(c=>c?.class==="CORE");
  return {
    query,
    topics,
    ...(identifiers.length?{identifiers}:{}),
    ...(aliases.length?{aliases}:{}),
    ...(hasCore?{conditions}:{})
  };
}

// A multi-edition question is still ambiguous at the individual acquisition
// boundary. An already-admitted read-only WorkGraph can, however, own one
// exact edition per researcher and one independent review of all of them.
// Do not select an edition for an unsplit question or rewrite the original
// Run request. Only the external collection query receives a scoped view.
function graphEditionCollectionRequest({rawRequest,task,graph}){
  if(typeof rawRequest!=="string"||!/(?:\bcompare\b|\bdifferences?\b|比較|差異|違い|変更点)/i.test(rawRequest)||!Array.isArray(graph))return null;
  const original=collectionEditionFacts([rawRequest]);
  if(original.range||original.editions.size<2)return null;
  // Only an explicit list of exact editions is eligible. Natural-language
  // ranges ("from ... to", "between ... and", "all releases", hyphen or
  // wave-dash intervals) must not silently become just their endpoints.
  const spans=[...rawRequest.matchAll(COLLECTION_EDITION_PATTERN)];
  if(spans.length!==original.editions.size||/\b(?:from|between|all\s+(?:releases|versions)|every\s+(?:release|version))\b|(?:全(?:版|バージョン)|から|まで|〜|～)/i.test(rawRequest)||
     spans.slice(1).some((span,i)=>!/^\s*(?:and|vs\.?|versus|と|および|及び|、|,)\s*$/i.test(rawRequest.slice(spans[i].index+spans[i][0].length,span.index))))return null;
  const researchers=graph.filter(t=>t?.kind==="research"&&t.role==="researcher");
  if(researchers.length!==original.editions.size)return null;
  const assignments=new Map();
  for(const item of researchers){
    const facts=collectionEditionFacts([item.deliverable]);
    const edition=[...facts.editions][0];
    if(facts.range||facts.editions.size!==1||!original.editions.has(edition)||assignments.has(edition))return null;
    assignments.set(edition,item);
  }
  if(assignments.size!==original.editions.size)return null;
  const byId=new Map(graph.map(t=>[t.task_id,t]));
  const reviewed=graph.some(t=>{
    if(t?.kind!=="review"||t.role!=="local_reviewer")return false;
    const seen=new Set();
    function visit(id){if(seen.has(id))return;seen.add(id);for(const dep of byId.get(id)?.depends_on||[])visit(dep);}
    for(const id of t.depends_on||[])visit(id);
    return researchers.every(r=>seen.has(r.task_id)&&r.acceptance_ids.every(id=>t.acceptance_ids.includes(id)));
  });
  if(!reviewed)return null;
  const edition=[...assignments.entries()].find(([,t])=>t.task_id===task?.task_id)?.[0];
  if(!edition)return null;
  // Preserve all other original query words and literals, only masking the
  // other exact editions whose acquisition is separately owned by the graph.
  const context=rawRequest.replace(COLLECTION_EDITION_PATTERN,(literal)=>literal===edition?literal:"[other requested edition; separately acquired]");
  const scoped=task.deliverable+"\n"+context;
  const facts=collectionEditionFacts([scoped]);
  if(facts.range||facts.editions.size!==1||!facts.editions.has(edition))return null;
  return scoped;
}

// Non-final results are diagnostic data only, never admitted evidence.
function qualityDiagnostic(envelope){
  const q=envelope?.quality?.final;
  if(!q||typeof q!=="object")return null;
  const scores={};for(const key of ["accuracy","provenance","suitability","corroboration","freshness","conflict_coverage"]){const v=boundedBp(q.criterion_scores?.[key]);if(v!==null)scores[key]=v;}
  return {status:boundedToken(q.status),score_bp:boundedBp(q.score_bp),initial_minimum_bp:boundedBp(q.gates?.initial_minimum_bp),final_minimum_bp:boundedBp(q.gates?.final_minimum_bp),criterion_scores:scores,blocking_reasons:Array.isArray(q.blocking_reasons)&&q.blocking_reasons.every(x=>boundedToken(x)!==null)?[...new Set(q.blocking_reasons.map(x=>boundedToken(x)).filter(Boolean))]:null,result_hash:boundedHash64(envelope.result_hash)};
}

const PROVIDER_OUTCOMES=new Set(["FOUND","NOT_FOUND","RETRIEVAL_FAILED","SKIPPED","NOT_APPLICABLE","CHALLENGE"]);
function validateProviderRecord(record){
  if(!record||typeof record!=="object")return null;
  const provider_id=boundedProviderCode(record.provider_id);
  const statusRaw=typeof record.status==="string"?record.status.toUpperCase():typeof record.outcome==="string"?record.outcome.toUpperCase():null;
  const status=statusRaw&&PROVIDER_OUTCOMES.has(statusRaw)?statusRaw:null;
  if(!provider_id||!status)return null;
  const error_code=boundedToken(record.error_code);
  const candidate_count=Number.isInteger(record.candidate_count)&&record.candidate_count>=0&&record.candidate_count<=100000?record.candidate_count:null;
  const out={provider_id,status};
  if(error_code)out.error_code=error_code;
  if(candidate_count!==null)out.candidate_count=candidate_count;
  return out;
}
function validateQueryExecutionPhase(phase){
  if(!Array.isArray(phase))return null;
  const queries=[];
  for(const item of phase){
    if(!item||typeof item!=="object")continue;
    const query_id=boundedProviderCode(item.query_id);
    const role=boundedToken(item.role);
    const statusRaw=typeof item.status==="string"?item.status.toUpperCase():null;
    const status=statusRaw&&PROVIDER_OUTCOMES.has(statusRaw)?statusRaw:null;
    const provider_records=Array.isArray(item.provider_records)?item.provider_records.map(validateProviderRecord).filter(Boolean):[];
    if(!query_id&&!role&&!status&&!provider_records.length)continue;
    const out={};
    if(query_id)out.query_id=query_id;
    if(role)out.role=role;
    if(status)out.status=status;
    if(provider_records.length)out.provider_records=provider_records.slice(0,64);
    queries.push(out);
    if(queries.length>=32)break;
  }
  return queries.length?queries:null;
}
function validateProviderExecution(items){
  if(!Array.isArray(items))return null;
  const records=items.map(validateProviderRecord).filter(Boolean).slice(0,64);
  return records.length?records:null;
}
function searchDiagnostic(envelope){
  if(!envelope||typeof envelope!=="object")return null;
  const out={};
  const planHash=boundedHash64(envelope.query_plan_hash);
  if(planHash)out.query_plan_hash=planHash;
  const coverage=envelope.coverage;
  if(coverage&&typeof coverage==="object"&&!Array.isArray(coverage)){
    const cov={};
    for(const[key,value]of Object.entries(coverage)){
      if(key==="evidence_id"||key==="excerpt")continue;
      if(Number.isInteger(value)&&value>=0&&value<=1000000)cov[key]=value;
    }
    if(Object.keys(cov).length)out.coverage=cov;
  }
  const qe=envelope.query_execution;
  if(qe&&typeof qe==="object"){
    const initial=validateQueryExecutionPhase(qe.initial);
    const reinforcement=validateQueryExecutionPhase(qe.reinforcement);
    const exec={};
    if(initial)exec.initial=initial;
    if(reinforcement)exec.reinforcement=reinforcement;
    if(Object.keys(exec).length)out.query_execution=exec;
  }
  const provider_execution=validateProviderExecution(envelope.provider_execution);
  if(provider_execution)out.provider_execution=provider_execution;
  return Object.keys(out).length?out:null;
}

function collectProviderStatuses(searchDiagnostic){
  const statuses=[];
  const phases=searchDiagnostic?.query_execution;
  if(phases&&typeof phases==="object"){
    for(const phase of ["initial","reinforcement"]){
      for(const query of phases[phase]||[]){
        if(query?.status)statuses.push(String(query.status).toUpperCase());
        for(const record of query?.provider_records||[])if(record?.status)statuses.push(String(record.status).toUpperCase());
      }
    }
  }
  for(const record of searchDiagnostic?.provider_execution||[])if(record?.status)statuses.push(String(record.status).toUpperCase());
  return statuses;
}
function classifyDiagnosticKind({search_diagnostic=null,quality_diagnostic=null}={}){
  const statuses=collectProviderStatuses(search_diagnostic);
  if(!statuses.length)return"NOT_SEARCHED";
  if(statuses.every(s=>s==="SKIPPED"||s==="NOT_APPLICABLE"))return"NOT_SEARCHED";
  if(statuses.some(s=>s==="RETRIEVAL_FAILED"||s==="CHALLENGE"))return"RETRIEVAL_FAILED";
  if(statuses.some(s=>s==="FOUND")&&quality_diagnostic?.status&&String(quality_diagnostic.status).startsWith("REJECTED"))return"QUALITY_REJECTED";
  if(statuses.some(s=>s==="NOT_FOUND")&&!statuses.some(s=>s==="FOUND"))return"SEARCHED_NOT_FOUND";
  if(quality_diagnostic?.status&&String(quality_diagnostic.status).startsWith("REJECTED"))return"QUALITY_REJECTED";
  return"UNKNOWN";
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

const COLLECTION_POLICY="REGISTERED_KB_OR_INDEPENDENT_GENERAL_V1";
function collectionContract(message){throw new EvidenceSearchError("EVIDENCE_SEARCH_COLLECTION_CONTRACT",message);}
function nonempty(value){return typeof value==="string"&&value.trim().length>0;}
function webLocator(value){try{const u=new URL(value);return ["https:","http:"].includes(u.protocol)&&!u.username&&!u.password;}catch{return false;}}
function independentGeneralPair(a,b){
  return a?.source_class==="FREE_GENERAL_WEB"&&a.retrieval_trace?.fetched_actual_page===true&&b?.source_class==="FREE_GENERAL_WEB"&&b.retrieval_trace?.fetched_actual_page===true&&
    a.canonical_record_id!==b.canonical_record_id&&a.content_hash!==b.content_hash&&webLocator(a.canonical_locator?.url)&&webLocator(b.canonical_locator?.url)&&
    new URL(a.canonical_locator.url).hostname.toLowerCase()!==new URL(b.canonical_locator.url).hostname.toLowerCase();
}
// Both live acquisition and durable projection must use the same exact
// admitted support, not the upstream condition-status label alone.
function coveredCollectionCondition(row,official){
  if(!row||!["KB_SUPPORTED","MULTIPLE_SOURCE_AGREEMENT"].includes(row.status)||
     !Array.isArray(row.supporting_candidate_ids)||!Array.isArray(row.contradicting_candidate_ids)||row.contradicting_candidate_ids.length||
     !Array.isArray(row.registered_kb_candidate_ids)||!Array.isArray(row.independent_pairs))return false;
  const bound=official.filter(x=>row.supporting_candidate_ids.includes(x.source_ref)&&x.source_assessment.condition_ids.includes(row.condition_id));
  return row.status==="KB_SUPPORTED"?
    bound.some(x=>x.authority==="REGISTERED_PUBLIC_KB"&&row.registered_kb_candidate_ids.includes(x.source_ref)):
    row.independent_pairs.some(pair=>Array.isArray(pair)&&pair.length===2&&pair[0]!==pair[1]&&pair.every(id=>bound.some(x=>x.source_ref===id&&x.source_assessment.independent_pairs.some(w=>w.condition_id===row.condition_id&&pair.every(p=>w.candidate_ids.includes(p))))));
}
function validateCollection(envelope,{requestId,callerId,maximumResults,conditions,localRequiredEdition=null}){
  if(envelope?.schema_version!=="astera.evidence-search.result.v1"||envelope.result_mode!=="COLLECT_ONLY"||envelope.status!=="COLLECTION_COMPLETE"||envelope.request_id!==requestId||envelope.caller_id!==callerId)collectionContract("collection response binding mismatch");
  if(envelope.ai_used!==false||envelope.payment_executed!==false||!Array.isArray(envelope.evidence)||envelope.evidence.length!==0||envelope.quality?.final?.status!=="SOURCE_ASSESSED"||envelope.quality.final.score_bp!==null)collectionContract("collection and legacy contracts must remain separate");
  // Astera's module hashes the result before the HTTP job manager appends
  // job_id (and idempotent_replay on terminal replay). Those two fields are
  // transport metadata, not part of the evidence result. Validate their
  // types and exclude only these named fields; every other field is hashed.
  const {result_hash,job_id,idempotent_replay,...material}=envelope;
  if(job_id!==undefined&&(typeof job_id!=="string"||!/^evj_[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(job_id)))collectionContract("collection transport job identity invalid");
  if(idempotent_replay!==undefined&&(idempotent_replay!==true||job_id===undefined))collectionContract("collection transport replay identity invalid");
  if(!boundedHash64(result_hash)||sha256(stableStringify(material))!==result_hash)collectionContract("collection result hash mismatch");
  return {...projectCollection(envelope.collection,{requestId,result_hash,maximumResults,conditions,localRequiredEdition}),coverage:envelope.coverage??null,search_diagnostic:searchDiagnostic(envelope)};
}
// Shared admitted-source projection; recovery verifies retained witness
// consistency, not the original absent signed transport envelope.
function projectCollection(c,{requestId,result_hash,maximumResults,conditions,localRequiredEdition=null}){
  const a=c?.assessment;
  if(c?.decision_authority!=="CALLER_AI"||c.adoption_status!=="ASSESSED"||!["COLLECTED","PARTIAL","NOT_FOUND","RETRIEVAL_FAILED"].includes(c.status)||!Array.isArray(c.candidates)||c.candidate_count!==c.candidates.length||c.maximum_results!==maximumResults||c.candidates.length>maximumResults||typeof c.result_limit_reached!=="boolean"||a?.policy!==COLLECTION_POLICY||a.decision_authority!=="CALLER_AI"||a.semantic_truth_confirmed!==false||!Array.isArray(a.conditions)||!Array.isArray(a.accepted_candidate_ids)||!Array.isArray(a.candidate_decisions))collectionContract("invalid collection structure");
  const records=new Map(),decisions=new Map(),conditionMap=new Map();
  for(const item of c.candidates){
    if(item?.schema_version!=="astera.evidence-candidate.v1"||!nonempty(item.candidate_id)||records.has(item.candidate_id))collectionContract("candidate identity missing or duplicated");
    records.set(item.candidate_id,item);
  }
  const accepted=new Set(a.accepted_candidate_ids);
  if(accepted.size!==a.accepted_candidate_ids.length||[...accepted].some(id=>!records.has(id)))collectionContract("unbound accepted candidate");
  for(const row of a.candidate_decisions){
    if(!records.has(row?.candidate_id)||decisions.has(row.candidate_id)||!Array.isArray(row.reasons)||!row.reasons.every(nonempty)||row.status!==(accepted.has(row.candidate_id)?"ACCEPTED_AS_SOURCE":"REFERENCE_ONLY"))collectionContract("invalid candidate decision binding");
    decisions.set(row.candidate_id,row);
  }
  if(decisions.size!==records.size)collectionContract("candidate decisions incomplete");
  for(const row of a.conditions){
    if(!nonempty(row?.condition_id)||conditionMap.has(row.condition_id)||!["CONFLICT","KB_SUPPORTED","MULTIPLE_SOURCE_AGREEMENT","SINGLE_OR_UNVERIFIED","NO_MATCH"].includes(row.status))collectionContract("invalid condition assessment");
    for(const key of ["supporting_candidate_ids","contradicting_candidate_ids","registered_kb_candidate_ids","general_agreement_candidate_ids"]){
      if(!Array.isArray(row[key])||row[key].some(id=>!records.has(id)))collectionContract("unbound condition candidate");
    }
    if(!Array.isArray(row.independent_pairs)||row.independent_pairs.some(p=>!Array.isArray(p)||p.length!==2||p[0]===p[1]||p.some(id=>!row.general_agreement_candidate_ids.includes(id)||!row.supporting_candidate_ids.includes(id))))collectionContract("invalid agreement witness");
    conditionMap.set(row.condition_id,row);
  }
  // An explicit edition is an identity, not a search term. Match the
  // literal value before registration, as source.verify does on readback.
  // Legacy discovery/ranking and optional context remain unchanged.
  const versions=(conditions||[]).filter(x=>x.field==="version"&&x.operator==="EQ"&&x.class!=="OPTIONAL").map(x=>String(x.expected_value));
  if(localRequiredEdition!==null)versions.push(localRequiredEdition);
  const official=[];
  for(const id of accepted){
    const item=records.get(id),decision=decisions.get(id);
    if(!nonempty(item.title)||!nonempty(item.excerpt)||!nonempty(item.canonical_record_id)||!webLocator(item.canonical_locator?.url)||item.canonical_locator.replayable!==true||!boundedHash64(item.content_hash)||item.cost?.class!=="FREE"||versions.some(v=>typeof item.version!=="string"||item.version!==v))collectionContract("accepted source lacks original, identity, free cost or requested edition");
    const kb=decision.reasons.includes("REGISTERED_PUBLIC_KB")&&nonempty(item.registered_kb_source?.target_id)&&webLocator(item.registered_kb_source?.official_url);
    const agreement=decision.reasons.filter(x=>x.startsWith("INDEPENDENT_GENERAL_AGREEMENT:")).map(x=>x.slice("INDEPENDENT_GENERAL_AGREEMENT:".length));
    const witnesses=agreement.flatMap(cid=>{
      const row=conditionMap.get(cid);
      if(!row||row.status==="CONFLICT"||row.contradicting_candidate_ids.length||!row.general_agreement_candidate_ids.includes(id)||item.source_class!=="FREE_GENERAL_WEB"||item.retrieval_trace?.fetched_actual_page!==true)collectionContract("general source not independently supported");
      const pairs=row.independent_pairs.filter(p=>p.includes(id)&&p.every(x=>accepted.has(x)));
      if(!pairs.length)collectionContract("general agreement witness missing");
      for(const pair of pairs){
        const peer=records.get(pair.find(x=>x!==id));
        if(!independentGeneralPair(item,peer))collectionContract("duplicate or non-independent source witness");
      }
      return pairs.map(p=>({condition_id:cid,candidate_ids:p}));
    });
    if(!kb&&!witnesses.length)collectionContract("source adoption reason missing");
    official.push({...mapEvidence(item),authority:kb?"REGISTERED_PUBLIC_KB":"INDEPENDENT_GENERAL_AGREEMENT",version:item.version??null,revision_id:item.revision_id??null,canonical_record_id:item.canonical_record_id,source_assessment:{policy:COLLECTION_POLICY,candidate_id:id,request_id:requestId,result_hash,...(localRequiredEdition===null?{}:{local_required_edition:localRequiredEdition}),reasons:[...decision.reasons],condition_ids:a.conditions.filter(row=>row.status!=="CONFLICT"&&(row.registered_kb_candidate_ids.includes(id)||row.general_agreement_candidate_ids.includes(id))).map(row=>row.condition_id),independent_pairs:witnesses,registered_kb_source:kb?item.registered_kb_source:null}});
  }
  // Explicit caller conditions are the requirements, not merely whatever
  // rows the provider elected to return. Preserve missing rows for the
  // existing Researcher fallback; an omitted condition is not satisfied.
  const expectedIds=Array.isArray(conditions)?conditions.map((x,i)=>String(x.condition_id||"condition_"+(i+1)).normalize("NFKC").replace(/\s+/g," ").trim()):null;
  if(expectedIds&&(new Set(expectedIds).size!==expectedIds.length||[...conditionMap.keys()].some(id=>!expectedIds.includes(id))))collectionContract("condition request binding mismatch");
  const missing=[];
  for(const row of a.conditions){
    if(!["KB_SUPPORTED","MULTIPLE_SOURCE_AGREEMENT"].includes(row.status)){
      missing.push({condition_id:row.condition_id,status:row.status});continue;
    }
    // A provider status is not itself evidence coverage. Conditions need
    // supporting, admitted sources (and, for general evidence, the already
    // validated independent pair) rather than an unrelated accepted source.
    if(!coveredCollectionCondition(row,official))missing.push({condition_id:row.condition_id,status:"SINGLE_OR_UNVERIFIED",reported_status:row.status,reason:"ADMITTED_SOURCE_BINDING_MISSING"});
  }
  for(const id of expectedIds||[])if(!conditionMap.has(id))missing.push({condition_id:id,status:"NO_MATCH"});
  return {official,collection:c,request_id:requestId,result_hash,missing_conditions:missing,evidence_gap:!official.length||c.status!=="COLLECTED"||c.result_limit_reached||missing.length>0||!a.conditions.length};
}
// The read-only tool has a distinct collection receipt, not the legacy
// FINAL_VALID array. This is an observation of source assessment, not a
// source-level semantic verdict. Only the signed adapter's admitted sources
// are listed as official; reference-only candidates remain untrusted data.
function collectionToolEvidence(result){
  const c=result?.collection,a=c?.assessment,official=result?.official;
  if(!result||!/^debugai_[a-f0-9-]{36}$/.test(result.request_id||"")||!boundedHash64(result.result_hash)||
     typeof result.evidence_gap!=="boolean"||!Array.isArray(result.missing_conditions)||
     c?.decision_authority!=="CALLER_AI"||a?.decision_authority!=="CALLER_AI"||
     a.policy!==COLLECTION_POLICY||a.semantic_truth_confirmed!==false||
     !["COLLECTED","PARTIAL","NOT_FOUND","RETRIEVAL_FAILED"].includes(c.status)||
     !Array.isArray(c.candidates)||!Array.isArray(a.accepted_candidate_ids)||!Array.isArray(official))
    collectionContract("collection tool receipt shape invalid");
  const accepted=new Set(a.accepted_candidate_ids),records=new Map(c.candidates.map(x=>[x?.candidate_id,x]));
  const decisions=new Map((Array.isArray(a.candidate_decisions)?a.candidate_decisions:[]).map(x=>[x?.candidate_id,x]));
  const officialIds=new Set(official.map(x=>x?.source_ref));
  if(accepted.size!==a.accepted_candidate_ids.length||records.size!==c.candidates.length||
     officialIds.size!==official.length||accepted.size!==officialIds.size||
     official.some(x=>!x||!accepted.has(x.source_ref)||!records.get(x.source_ref)||
       x.source_assessment?.policy!==COLLECTION_POLICY||
       x.source_assessment?.candidate_id!==x.source_ref||
       x.source_assessment?.request_id!==result.request_id||
       x.source_assessment?.result_hash!==result.result_hash||
       x.version!==(records.get(x.source_ref).version??null)||
       x.content_hash!==records.get(x.source_ref).content_hash||
       x.excerpt!==records.get(x.source_ref).excerpt))
    collectionContract("collection tool source binding invalid");
  // The adapted source cannot be relabelled as the other authority class,
  // a different original URL, or a different canonical/revision locator when
  // a durable receipt is projected to individual registry evidence.
  for(const source of official){
    const raw=records.get(source.source_ref),decision=decisions.get(source.source_ref),assessment=source.source_assessment;
    if(Object.hasOwn(assessment,"local_required_edition")&&(typeof assessment.local_required_edition!=="string"||assessment.local_required_edition!==raw.version||assessment.local_required_edition!==source.version))collectionContract("collection tool local edition binding invalid");
    if(!decision||decision.status!=="ACCEPTED_AS_SOURCE"||!Array.isArray(decision.reasons)||
       stableStringify(assessment.reasons)!==stableStringify(decision.reasons))
      collectionContract("collection tool source adoption binding invalid");
    const kb=decision.reasons.includes("REGISTERED_PUBLIC_KB")&&nonempty(raw.registered_kb_source?.target_id)&&webLocator(raw.registered_kb_source?.official_url);
    const conditionIds=(a.conditions||[]).filter(row=>row.status!=="CONFLICT"&&
      (row.registered_kb_candidate_ids.includes(source.source_ref)||row.general_agreement_candidate_ids.includes(source.source_ref))).map(row=>row.condition_id);
    const witnesses=decision.reasons.filter(x=>x.startsWith("INDEPENDENT_GENERAL_AGREEMENT:")).flatMap(reason=>{
      const cid=reason.slice("INDEPENDENT_GENERAL_AGREEMENT:".length),row=(a.conditions||[]).find(x=>x.condition_id===cid);
      if(!row||row.status==="CONFLICT"||row.contradicting_candidate_ids.length||
         !row.general_agreement_candidate_ids.includes(source.source_ref))collectionContract("collection tool source witness invalid");
      const pairs=row.independent_pairs.filter(pair=>Array.isArray(pair)&&pair.length===2&&pair[0]!==pair[1]&&pair.includes(source.source_ref)&&pair.every(id=>accepted.has(id)&&row.general_agreement_candidate_ids.includes(id)&&row.supporting_candidate_ids.includes(id)));
      for(const pair of pairs){
        const peer=records.get(pair.find(x=>x!==source.source_ref));
        if(!independentGeneralPair(raw,peer))collectionContract("duplicate or non-independent source witness");
      }
      return pairs.map(pair=>({condition_id:cid,candidate_ids:pair}));
    });
    if(source.authority!==(kb?"REGISTERED_PUBLIC_KB":"INDEPENDENT_GENERAL_AGREEMENT")||
       (!kb&&!witnesses.length)||
       source.url!==raw.canonical_locator?.url||source.canonical_record_id!==raw.canonical_record_id||
       source.revision_id!==(raw.revision_id??null)||
       stableStringify(assessment.condition_ids)!==stableStringify(conditionIds)||
       stableStringify(assessment.independent_pairs)!==stableStringify(witnesses)||
       stableStringify(assessment.registered_kb_source)!==stableStringify(kb?raw.registered_kb_source:null))
      collectionContract("collection tool source provenance binding invalid");
  }
  if(!result.evidence_gap&&(!official.length||c.status!=="COLLECTED"||c.result_limit_reached||
     result.missing_conditions.length||!Array.isArray(a.conditions)||!a.conditions.length||
     a.conditions.some(row=>!coveredCollectionCondition(row,official))))
    collectionContract("collection tool gap cannot be declared closed");
  return {
    schema:"debugai.authority-search-collection/v1",result_mode:"COLLECT_ONLY",
    authority_boundary:"SOURCE_ASSESSMENT_ONLY_NOT_SEMANTIC_TRUTH",
    collection_status:c.status,evidence_gap:result.evidence_gap,
    missing_conditions:result.missing_conditions,official,
    request_id:result.request_id,result_hash:result.result_hash,
    source_assessment_status:"SOURCE_ASSESSED",
    semantic_truth_confirmed:false,decision_authority:"CALLER_AI",
    // Retain assessment and rejected references for evidence.read / recovery.
    // These are not official source observations or independent semantic proof.
    raw_collection:c,coverage:result.coverage??null,search_diagnostic:result.search_diagnostic??null
  };
}
// Called only after existing immutable graph acquisition binding has been read.
// Original transport envelope is not retained; result_hash is a bound identity,
// not re-authenticated from invented fields. Revalidate exact saved projection.
function revalidateSavedCollectionAcquisition(acquisition,{conditions,collectionQuery}={}){
  if(!acquisition||!Array.isArray(acquisition.official))collectionContract("saved collection acquisition invalid");
  const isCollection=acquisition.evidenceStatus==="COLLECTION_COMPLETE"||Object.hasOwn(acquisition,"collection")||
    acquisition.official.some(x=>x?.source_assessment?.policy===COLLECTION_POLICY||["REGISTERED_PUBLIC_KB","INDEPENDENT_GENERAL_AGREEMENT"].includes(x?.authority));
  if(!isCollection)return acquisition; // preserve unrelated historical legacy acquisition
  const saved=acquisition.collection,c=saved?.collection;
  if(acquisition.evidenceStatus!=="COLLECTION_COMPLETE"||!saved||!Array.isArray(saved.official)||
    typeof acquisition.evidenceGap!=="boolean"||saved.evidence_gap!==acquisition.evidenceGap||
    typeof saved.request_id!=="string"||!/^debugai_[a-f0-9-]{36}$/.test(saved.request_id)||!boundedHash64(saved.result_hash)||
    !Number.isInteger(c?.maximum_results)||c.maximum_results<1||c.maximum_results>128||
    !Array.isArray(saved.missing_conditions))collectionContract("saved collection binding unavailable");
  const localRequiredEdition=collectionQuery?localCollectionEdition(collectionQuery.query,collectionQuery.topics,conditions):null;
  const observed=projectCollection(c,{requestId:saved.request_id,result_hash:saved.result_hash,maximumResults:c.maximum_results,conditions,localRequiredEdition});
  if(stableStringify(observed.official)!==stableStringify(saved.official)||stableStringify(observed.official)!==stableStringify(acquisition.official))
    collectionContract("saved collection source projection mismatch");
  const missing=new Map(observed.missing_conditions.map(x=>[x.condition_id,x]));
  const retainedIds=new Set();
  for(const row of saved.missing_conditions){
    if(!nonempty(row?.condition_id)||retainedIds.has(row.condition_id)||!["CONFLICT","SINGLE_OR_UNVERIFIED","NO_MATCH"].includes(row.status)||
      Object.keys(row).some(k=>!["condition_id","status","reported_status","reason"].includes(k))||
      (row.reported_status!==undefined&&!["KB_SUPPORTED","MULTIPLE_SOURCE_AGREEMENT"].includes(row.reported_status))||
      (row.reason!==undefined&&row.reason!=="ADMITTED_SOURCE_BINDING_MISSING"))
      collectionContract("saved collection missing scope invalid");
    retainedIds.add(row.condition_id);
    if(!missing.has(row.condition_id))missing.set(row.condition_id,row);
  }
  // Never promote a persisted partial state. A formerly false closure can
  // only become partial; exact sources are preserved and no history is edited.
  const evidenceGap=acquisition.evidenceGap||observed.evidence_gap||missing.size>0;
  const reconciled={...saved,evidence_gap:evidenceGap,missing_conditions:[...missing.values()]};
  // Preserve the final candidate's stronger TRE/source projection guard.
  collectionToolEvidence(reconciled);
  return {...acquisition,evidenceGap,collection:reconciled};
}
// Only a known transport outage permits independent, already-admitted source tools.
// Authentication, contract, invalid URL, TLS, policy and unknown errors remain failures.
function isEvidenceSearchUnavailable(error){
  if(error?.code==="EVIDENCE_SEARCH_TIMEOUT")return true;
  return ["ECONNREFUSED","ECONNRESET","ETIMEDOUT","EHOSTUNREACH","ENETUNREACH","EAI_AGAIN","UND_ERR_CONNECT_TIMEOUT","UND_ERR_SOCKET"].includes(error?.cause?.code||error?.code);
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

  async function searchRequest({query,topics=[],limit=8,conditions,preplanned_queries,identifiers,aliases},collectOnly=false){
    const question=String(query||"").trim();
    if(!question)throw new EvidenceSearchError("QUERY_REQUIRED","query required");
    const validatedIdentifiers=validateBoundedStringArray("identifiers",identifiers);
    const validatedAliases=validateBoundedStringArray("aliases",aliases);
    validateAcquisitionPlan({conditions,preplanned_queries});
    const localRequiredEdition=collectOnly?localCollectionEdition(question,topics,conditions):null;
    const requestId=`debugai_${crypto.randomUUID()}`;
    const payload={
      request_id:requestId,
      caller_id:callerId,
      question,
      context:Array.isArray(topics)&&topics.length?topics.map(String).join("\n"):"DebugAI evidence lookup",
      search:{free_projection:true,free_current:true,free_general_web:true},
      paid_search:{enabled:false},
      ...(collectOnly?{result_mode:"COLLECT_ONLY"}:{}),
      ...(conditions===undefined?{}:{conditions}),
      ...(preplanned_queries===undefined?{}:{preplanned_queries}),
      ...(validatedIdentifiers===undefined?{}:{identifiers:validatedIdentifiers}),
      ...(validatedAliases===undefined?{}:{aliases:validatedAliases}),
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
      const r=await fetchImpl(endpoint,{method:"POST",headers,body,signal:ctl.signal,...(collectOnly?{redirect:"error"}:{})});
      const text=await r.text();
      let envelope;
      try{envelope=JSON.parse(text);}catch{throw new EvidenceSearchError("EVIDENCE_SEARCH_ENVELOPE","invalid JSON");}
      if(!r.ok)throw new EvidenceSearchError("EVIDENCE_SEARCH_HTTP",`Evidence Search HTTP ${r.status}`,{status:r.status,code:envelope?.code||null,request_id:requestId});
      if(envelope?.schema_version!=="astera.evidence-search.result.v1")throw new EvidenceSearchError("EVIDENCE_SEARCH_SCHEMA","unexpected Evidence Search schema");
      if(envelope?.ai_used!==false||envelope?.payment_executed!==false)throw new EvidenceSearchError("EVIDENCE_SEARCH_POLICY","Evidence Search violated non-AI/free-only contract");
      if(collectOnly)return validateCollection(envelope,{requestId,callerId,maximumResults:payload.maximum_results,conditions,localRequiredEdition});
      if(envelope?.status!=="FINAL_VALID"){
        const quality_diagnostic=qualityDiagnostic(envelope);
        const search_diagnostic=searchDiagnostic(envelope);
        const diagnostic_kind=classifyDiagnosticKind({search_diagnostic,quality_diagnostic});
        throw new EvidenceSearchError("EVIDENCE_SEARCH_NOT_FINAL",`Evidence Search status ${String(envelope?.status||"UNKNOWN")}`,{
          status:envelope?.status||null,
          request_id:envelope?.request_id||requestId,
          quality_diagnostic,
          ...(search_diagnostic?{search_diagnostic}:{}),
          diagnostic_kind
        });
      }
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

  const search=args=>searchRequest(args,false),collect=args=>searchRequest(args,true);
  return{endpoint,healthEndpoint,search,collect,health};
}

module.exports={
  EvidenceSearchError,
  createEvidenceSearchAdapter,
  stableStringify,
  internalHeaders,
  mapEvidence,
  acquisitionErrorDiagnostic,
  buildStructuredEvidenceQuery,
  graphEditionCollectionRequest,
  searchDiagnostic,
  classifyDiagnosticKind,
  qualityDiagnostic,
  validateCollection,
  collectionToolEvidence,
  revalidateSavedCollectionAcquisition,
  isEvidenceSearchUnavailable
};
