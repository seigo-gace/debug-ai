"use strict";
// Transport/provenance only. Core alone measures capacity, chooses whether
// the caller's proposed projection is admissible, and executes the model.
const {createHash}=require("node:crypto");
const SCHEMA="gace.ai-core.model-local-continuation/v1";
const HEADER="X-AI-Core-Inference-Continuation";
const fail=(code="AI_CORE_CONTINUATION_INPUT_INVALID")=>{throw Object.assign(Error(code),{code});};
const object=v=>v!==null&&typeof v==="object"&&!Array.isArray(v);
const exact=(v,keys)=>object(v)&&Object.keys(v).sort().join(",")===keys.slice().sort().join(",");
const digest=v=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
const count=v=>Number.isSafeInteger(v)&&v>=0;
const hash=v=>createHash("sha256").update(v,"utf8").digest("hex");
const text=(v,cap=512*1024)=>typeof v==="string"&&v.trim()&&v.isWellFormed()&&!v.includes("\0")&&Buffer.byteLength(v)<=cap;
const canonical=rows=>JSON.stringify(rows.map(({role,content})=>({content,role})));
function continuationEnvelope(messages,tail,replacements=[]){
  if(!Array.isArray(messages)||messages.length<2||messages.length>128||!text(tail,8192)||!Array.isArray(replacements)||replacements.length>128)fail();
  const original=messages.map((row,i)=>{
    if(!exact(row,["role","content"])||!["system","user","assistant"].includes(row.role)||(row.role==="system"&&i!==0)||!text(row.content))fail();
    return Object.freeze({role:row.role,content:row.content});
  });
  if(original.find(row=>row.role!=="system")?.role!=="user"||!original.some(row=>row.role==="assistant")||Buffer.byteLength(canonical(original))>512*1024)fail();
  const last=original.at(-1);
  if(last.role!=="assistant"&&!(last.role==="user"&&last.content===tail&&original.at(-2).role==="assistant"))fail();
  const latest=original.findLastIndex(row=>row.role==="assistant"),seen=new Set(),projected=original.map(row=>({...row}));
  const changes=replacements.map(item=>{
    if(!exact(item,["index","replacement"])||!Number.isSafeInteger(item.index)||item.index<0||item.index>=latest||seen.has(item.index)||original[item.index].role!=="assistant"||!text(item.replacement)||Buffer.byteLength(item.replacement)>=Buffer.byteLength(original[item.index].content))fail();
    seen.add(item.index);projected[item.index].content=item.replacement;
    return Object.freeze({index:item.index,original_sha256:hash(original[item.index].content),replacement:item.replacement});
  });
  const append=rows=>last.role==="user"?rows:[...rows,{role:"user",content:tail}];
  const envelope=Object.freeze({schema:SCHEMA,mode:changes.length?"owner_projection":"exact",transcript_sha256:hash(canonical(original)),continuation_user:tail,continuation_sha256:hash(tail),replacements:Object.freeze(changes)});
  // Hash the owner's explicit proposal for receipt binding. No local token
  // estimates, automatic selection, truncation, or semantic acceptance.
  const expected=Object.freeze({unprojected_wire_messages_sha256:hash(canonical(append(original))),wire_messages_sha256:hash(canonical(append(projected))),original_message_count:original.length,wire_message_count:append(original).length});
  return Object.freeze({messages:Object.freeze(original),envelope,expected});
}
function bindingFromRequest(messages,envelope){
  if(!exact(envelope,["schema","mode","transcript_sha256","continuation_user","continuation_sha256","replacements"])||!Array.isArray(envelope.replacements))fail();
  const recreated=continuationEnvelope(messages,envelope.continuation_user,envelope.replacements.map(x=>({index:x?.index,replacement:x?.replacement})));
  const expected=recreated.envelope;
  if(envelope.schema!==SCHEMA||envelope.mode!==expected.mode||envelope.transcript_sha256!==expected.transcript_sha256||envelope.continuation_sha256!==expected.continuation_sha256||
      envelope.replacements.some((x,i)=>!exact(x,["index","original_sha256","replacement"])||x.original_sha256!==expected.replacements[i].original_sha256))fail();
  return recreated;
}
function validateContinuationReceipt(v){
  const keys=["schema","mode","transcript_sha256","continuation_sha256","unprojected_wire_messages_sha256","wire_messages_sha256","replacement_count","protected_turns_exact","original_message_count","wire_message_count","cache_prompt_requested","physical_resume_verified","semantic_verified","formal_acceptance_claimed","context_tokens","input_tokens_before_projection","input_tokens","input_tokens_reduced","requested_max_tokens","effective_max_tokens","full_request_fits","dispatch_status","output_status","gate_single_dispatch_observed","provider_prompt_tokens_alignment"];
  if(!object(v)||v.schema!==SCHEMA||!["exact","owner_projection"].includes(v.mode)||!["transcript_sha256","continuation_sha256","unprojected_wire_messages_sha256","wire_messages_sha256"].every(k=>digest(v[k]))||
    !["replacement_count","original_message_count","wire_message_count","context_tokens","input_tokens_before_projection","input_tokens","input_tokens_reduced","requested_max_tokens","effective_max_tokens"].every(k=>count(v[k]))||
    v.protected_turns_exact!==true||v.cache_prompt_requested!==false||v.physical_resume_verified!==false||v.semantic_verified!==false||v.formal_acceptance_claimed!==false||v.full_request_fits!==true||v.gate_single_dispatch_observed!==true||
    v.original_message_count<2||v.original_message_count>128||![v.original_message_count,v.original_message_count+1].includes(v.wire_message_count)||v.replacement_count>v.original_message_count-2||v.context_tokens<1||v.input_tokens<1||v.requested_max_tokens<1||v.effective_max_tokens!==v.requested_max_tokens||
    v.input_tokens_before_projection-v.input_tokens!==v.input_tokens_reduced||v.input_tokens+v.effective_max_tokens+32>v.context_tokens||v.dispatch_status!=="GENERATION_RESPONSE_OBSERVED"||
    !["UNKNOWN","VISIBLE_STOP","VISIBLE_OUTPUT_LIMIT"].includes(v.output_status)||!["UNKNOWN","MATCH","MISMATCH"].includes(v.provider_prompt_tokens_alignment))return null;
  if(v.mode==="exact"?(v.replacement_count!==0||v.input_tokens_reduced!==0||v.unprojected_wire_messages_sha256!==v.wire_messages_sha256):(v.replacement_count<1||v.input_tokens_reduced<1||v.unprojected_wire_messages_sha256===v.wire_messages_sha256||v.input_tokens_before_projection+v.effective_max_tokens+32<=v.context_tokens))return null;
  if(v.output_status==="UNKNOWN"?v.visible_output_sha256!==undefined:!digest(v.visible_output_sha256))return null;
  return Object.freeze({...Object.fromEntries(keys.map(k=>[k,v[k]])),...(v.visible_output_sha256===undefined?{}:{visible_output_sha256:v.visible_output_sha256})});
}
function readContinuationReceipt(response,body,support){
  let receipt;try{const raw=response.headers?.get?.(HEADER);if(typeof raw!=="string"||Buffer.byteLength(raw)>4096)throw Error();receipt=validateContinuationReceipt(JSON.parse(raw));}catch{fail("AI_CORE_CONTINUATION_RECEIPT_INVALID");}
  const {envelope,expected}=bindingFromRequest(body.messages,body.ai_core_continuation);
  if(!receipt||receipt.mode!==envelope.mode||receipt.transcript_sha256!==envelope.transcript_sha256||receipt.continuation_sha256!==envelope.continuation_sha256||receipt.replacement_count!==envelope.replacements.length||
    Object.entries(expected).some(([k,v])=>receipt[k]!==v)||!support||receipt.context_tokens!==support.context_tokens||receipt.input_tokens!==support.input_tokens||receipt.requested_max_tokens!==body.max_tokens||support.purpose!=="model_local_continuation")fail("AI_CORE_CONTINUATION_RECEIPT_INVALID");
  return receipt;
}
// Same fixed native provider counters as Core's cache-off observation.
// Positive explicitly observed counts contradict the request even if another
// counter disagrees. Missing, malformed or zero counts never prove KV state.
function hasPositiveNativeCacheObservation(result){
  return [result?.usage?.prompt_tokens_details?.cached_tokens,result?.timings?.cache_n].some(v=>Number.isSafeInteger(v)&&v>0&&v<=86_400_000);
}
function verifyContinuationOutput(receipt,result){
  if(receipt.cache_prompt_requested===false&&hasPositiveNativeCacheObservation(result))fail("AI_CORE_CONTINUATION_CACHE_OFF_CONTRADICTION");
  const choice=result.choices?.[0],content=choice?.message?.content;
  const status=choice?.finish_reason==="stop"?"VISIBLE_STOP":choice?.finish_reason==="length"?"VISIBLE_OUTPUT_LIMIT":"UNKNOWN";
  const prompt=result.usage?.prompt_tokens,alignment=!count(prompt)?"UNKNOWN":prompt===receipt.input_tokens?"MATCH":"MISMATCH";
  if(status==="UNKNOWN"||!text(content,2*1024*1024)||choice.message.tool_calls?.length||choice.message.function_call||receipt.output_status!==status||receipt.visible_output_sha256!==hash(content)||receipt.provider_prompt_tokens_alignment!==alignment)fail("AI_CORE_CONTINUATION_RECEIPT_INVALID");
  return receipt;
}
module.exports={SCHEMA,HEADER,continuationEnvelope,bindingFromRequest,validateContinuationReceipt,readContinuationReceipt,verifyContinuationOutput};
