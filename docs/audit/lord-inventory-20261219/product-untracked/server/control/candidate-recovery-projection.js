"use strict";

const MAX_SOURCE_EXCERPT=3200;
const KEEP_EVIDENCE_KINDS=new Set(["initial_source","initial_test_inventory","initial_candidate_caller_coverage","initial_stack_location"]);

function clone(value){
  if(value===undefined)return undefined;
  return JSON.parse(JSON.stringify(value));
}

function compactSourceExcerpts(value){
  if(!Array.isArray(value))return [];
  return value.map(item=>{
    if(!item||typeof item!=="object")return item;
    const out={path:item.path,exists:item.exists!==false};
    for(const key of ["sha256","size","truncated"])if(item[key]!==undefined)out[key]=item[key];
    if(typeof item.excerpt==="string"){
      out.excerpt=item.excerpt.length>MAX_SOURCE_EXCERPT
        ?item.excerpt.slice(0,MAX_SOURCE_EXCERPT)+"\n...[candidate recovery projection truncated; immutable packet remains authoritative]..."
        :item.excerpt;
    }
    return out;
  });
}

function compactPatchPacket(packet){
  if(!packet||typeof packet!=="object"||Array.isArray(packet))return packet;
  const payload=packet.payload;
  if(!payload||typeof payload!=="object"||Array.isArray(payload))return packet;
  const contract=payload.requirement_contract;
  const input=contract?.input;
  const compactPayload={
    run_id:payload.run_id,
    development_ref:payload.development_ref,
    basis_kind:payload.basis_kind,
    repository_revision:payload.repository_revision,
    paths:Array.isArray(payload.paths)?clone(payload.paths):[],
    ...(Array.isArray(payload.prohibited_paths)&&payload.prohibited_paths.length?{prohibited_paths:clone(payload.prohibited_paths)}:{}),
    source_excerpts:compactSourceExcerpts(payload.source_excerpts),
    ...(contract?{requirement_contract:{
      schema:contract.schema,
      origin:contract.origin,
      input:input?{
        verbatim_request:clone(input.verbatim_request),
        verbatim_task:input.verbatim_task,
        verbatim_context:clone(input.verbatim_context??null)
      }:null,
      fields:clone(contract.fields),
      coverage_status:contract.coverage_status,
      semantic_verification:contract.semantic_verification
    }}:{})
  };
  return {
    ...clone(packet),
    prompt_projection:{
      canonical_packet_digest:packet.packet_digest??null,
      rule:"This is a compact candidate-recovery view. The immutable patch packet, repository revision, selected paths and requirement contract remain authoritative; omitted machine fields are not evidence.",
      omitted_fields:["precondition_hashes","reproduction_summary","test_inventory","invariants","evidence_refs"]
    },
    payload:compactPayload
  };
}

function compactCandidateRecoveryInput(input){
  if(typeof input==="string"){
    try{input=JSON.parse(input);}catch{return input;}
  }
  if(!input||typeof input!=="object"||Array.isArray(input))return input;
  const out={};
  if(input.patch_packet)out.patch_packet=compactPatchPacket(input.patch_packet);
  for(const key of ["diagnosis","candidate_validation_feedback","previous_candidate","previous_tool_evidence"]){
    if(input[key]!==undefined)out[key]=clone(input[key]);
  }
  for(const key of ["diagnosis_review","failed_checks","review_rejections","observed_candidate","observed_checks","upstream_evidence","upstream_tool_evidence"]){if(input[key]!==undefined)out[key]=clone(input[key]);}
  if(Array.isArray(input.caller_evidence)){
    out.caller_evidence=input.caller_evidence.filter(record=>KEEP_EVIDENCE_KINDS.has(record?.payload?.kind)).map(clone);
  }
  out.recovery_contract={
    mode:"CANDIDATE_ONLY",
    preserve_original_requirements:true,
    absent_selected_files_are_valid_new_file_targets:true,
    output:"Return one complete canonical patch-engineer object with non-empty operations, or explicit INSUFFICIENT_EVIDENCE/BLOCKED only when the immutable requirement truly lacks behavior.",
    no_new_tools_or_mutation:true
  };
  return out;
}

module.exports={MAX_SOURCE_EXCERPT,compactPatchPacket,compactCandidateRecoveryInput};
