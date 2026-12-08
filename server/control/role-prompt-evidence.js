"use strict";
const {contentHash}=require("../../orchestrator/durable-contracts.js");
const GROUPS=Object.freeze(["evidence","localEvidence","scout_tool_evidence","research_tool_evidence","knownKnowledge","official","verification_evidence"]);
function projectRolePrompt({task,step,previousProgress,evidence,views,structuredTask=false,criteria=null}){
  // Only known internally assembled tasks use an evidence reference projection.
  // User-authored strings remain verbatim. The original task, records and
  // durable binding are unchanged. No summarization or truncation is performed.
  const out={task,registered_evidence_ids:evidence,registered_evidence:views,...(criteria===null?{}:{criteria}),step,previous_progress:previousProgress};
  if(!structuredTask)return out;
  const obj=JSON.parse(task);
  if(!obj||typeof obj!=="object"||Array.isArray(obj))throw Error("ROLE_STRUCTURED_TASK_INVALID");
  const known=new Map(),ambiguous=new Set();
  for(const v of views){if(!v||typeof v.evidence_id!=="string")continue;const digest=contentHash(v),id=v.evidence_id;if(known.has(id)&&known.get(id)!==digest)ambiguous.add(id);known.set(id,digest);}
  const refs=[];
  const project=(target,prefix="")=>{for(const key of GROUPS){
    const group=target[key];if(!Array.isArray(group)||!group.length)continue;
    const ids=[];let exact=true;
    for(const v of group){if(!v||typeof v.evidence_id!=="string"||ambiguous.has(v.evidence_id)||known.get(v.evidence_id)!==contentHash(v)){exact=false;break;}ids.push(v.evidence_id);}
    if(!exact)continue;
    target[key]={registered_evidence_refs:ids};refs.push(prefix+key);
  }};
  project(obj);
  // Scout recovery may carry exact unresolved proof diagnostics. They do not
  // alter the internal wrapper's original evidence identity or permit truncation.
  const wrapperKeys=Object.keys(obj).sort().join("|");
  const baseWrapper="completed_tool_observations|continuation_instruction|original_system|original_user|registered_tool_evidence";
  const proofWrapper=wrapperKeys===baseWrapper+"|unresolved_source_proof_issues"&&Array.isArray(obj.unresolved_source_proof_issues);
  if((wrapperKeys===baseWrapper||proofWrapper)&&typeof obj.original_user==="string"){
    // Full observations and registered tool records can contain the same
    // authenticated result. Preserve the observation ordering, provenance and
    // original registry order; replace only byte-equivalent canonical records.
    const byId=new Map(),conflicts=new Set();
    for(const observation of Array.isArray(obj.completed_tool_observations)?obj.completed_tool_observations:[]){
      for(const item of Array.isArray(observation?.results)?observation.results:[]){
        const result=item?.result,id=result?.evidence_id;
        if(result?.schema!=="debugai.tool-result/v1"||result.status!=="OK"||typeof id!=="string"||!evidence.includes(id))continue;
        const digest=contentHash(result);
        if(byId.has(id)&&byId.get(id)!==digest)conflicts.add(id);
        byId.set(id,digest);
      }
    }
    if(Array.isArray(obj.registered_tool_evidence)){
      obj.registered_tool_evidence=obj.registered_tool_evidence.map(record=>{
        const id=record?.evidence_id;
        if(!byId.has(id)||conflicts.has(id)||byId.get(id)!==contentHash(record))return record;
        const pointer={completed_observation_evidence_ref:id};
        if(Buffer.byteLength(JSON.stringify(pointer))>=Buffer.byteLength(JSON.stringify(record)))return record;
        refs.push("registered_tool_evidence");return pointer;
      });
    }
    let nested;try{nested=JSON.parse(obj.original_user);}catch{}
    if(nested&&typeof nested==="object"&&!Array.isArray(nested)){
      // Evidence views omit transport integrity metadata; project only exact matching full views.
      // Keep the original durable input unchanged. Nonmatching or unknown user fields remain literal.
      const before=refs.length;project(nested,"original_user.");if(refs.length>before)obj.original_user=nested;
    }
  }
  out.task=obj;
  if(refs.includes("registered_tool_evidence"))out.completed_observation_reference_policy="A completed_observation_evidence_ref denotes the identical complete result in completed_tool_observations, by evidence_id. Its full source, provenance and result remain available; do not treat the pointer itself as an additional observation.";
  if(refs.length)out.evidence_reference_policy="Each task field containing registered_evidence_refs denotes exactly those complete records in registered_evidence, in the listed order. The records are supplied once; use their full contents and IDs. This is lossless deduplication, not missing evidence.";
  return out;
}
// Preserve every field and its ordering. A repeated record may become a pointer
// only when its identical, admitted full view remains in this same prompt.
function deduplicateRoleEvidence(user,baseEvidenceIds){
  const unchanged={user,baseline_bytes:Buffer.byteLength(user,"utf8"),candidate_bytes:Buffer.byteLength(user,"utf8"),deduplicated_records:0};
  let obj;try{obj=JSON.parse(user);}catch{return unchanged;}
  if(!obj||typeof obj!=="object"||Array.isArray(obj)||Object.hasOwn(obj,"evidence_reference_policy"))return unchanged;
  const allowed=new Set(baseEvidenceIds),known=new Map(),ambiguous=new Set();
  for(const key of GROUPS)for(const v of Array.isArray(obj[key])?obj[key]:[]){
    if(!v||typeof v!=="object"||!allowed.has(v.evidence_id)||!(v.schema==="debugai.evidence-record/v1"||(v.evidence_id.startsWith("TRE_")&&typeof v.tool==="string"&&Object.hasOwn(v,"data"))))continue;
    const hash=contentHash(v),id=v.evidence_id;
    if(known.has(id)&&known.get(id)!==hash)ambiguous.add(id);
    known.set(id,hash);
  }
  const seen=new Set();let count=0;
  for(const key of GROUPS){
    if(!Array.isArray(obj[key]))continue;
    obj[key]=obj[key].map(v=>{
      const id=v?.evidence_id;
      if(!known.has(id)||ambiguous.has(id)||known.get(id)!==contentHash(v))return v;
      if(!seen.has(id)){seen.add(id);return v;}
      count++;return {registered_evidence_ref:id};
    });
  }
  if(!count)return unchanged;
  obj.evidence_reference_policy="A registered_evidence_ref points to the identical complete record supplied elsewhere in this input. Resolve it using that record; this is lossless deduplication, not absent evidence.";
  const compact=JSON.stringify(obj),bytes=Buffer.byteLength(compact,"utf8");
  return bytes<unchanged.baseline_bytes?{...unchanged,user:compact,candidate_bytes:bytes,deduplicated_records:count}:unchanged;
}
module.exports={GROUPS,projectRolePrompt,deduplicateRoleEvidence};
