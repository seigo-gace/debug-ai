"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {createHash}=require("node:crypto");
const {continuationEnvelope,validateContinuationReceipt,readContinuationReceipt,verifyContinuationOutput}=require("../adapters/core-continuation.js");
const {scrub}=require("../runtime-evidence.js");
const hash=s=>createHash("sha256").update(s).digest("hex");
const transcript=()=>[{role:"system",content:"絶対保持 system"},{role:"user",content:" original request "},{role:"assistant",content:"older visible explanation with details"},{role:"user",content:"retained constraint"},{role:"assistant",content:"latest draft"}];
function specimen(messages=transcript(),replacements=[]){
 const bound=continuationEnvelope(messages," 継続 ",replacements),project=!!replacements.length;
 const body={messages:bound.messages,ai_core_continuation:bound.envelope,max_tokens:512};
 const receipt={schema:bound.envelope.schema,mode:bound.envelope.mode,transcript_sha256:bound.envelope.transcript_sha256,continuation_sha256:bound.envelope.continuation_sha256,...bound.expected,replacement_count:replacements.length,protected_turns_exact:true,cache_prompt_requested:false,physical_resume_verified:false,semantic_verified:false,formal_acceptance_claimed:false,context_tokens:8192,input_tokens_before_projection:project?8000:800,input_tokens:800,input_tokens_reduced:project?7200:0,requested_max_tokens:512,effective_max_tokens:512,full_request_fits:true,dispatch_status:"GENERATION_RESPONSE_OBSERVED",output_status:"VISIBLE_STOP",gate_single_dispatch_observed:true,provider_prompt_tokens_alignment:"MATCH",visible_output_sha256:hash("answer")};
 const support={purpose:"model_local_continuation",context_tokens:8192,input_tokens:800};
 const response=(r)=>({headers:{get:()=>JSON.stringify(r)}});
 return {bound,body,receipt,support,response};
}
test("exact transcript/tail hashes bind Unicode and preserve all input; projection is explicit not automatic",()=>{
 const m=transcript(),x=specimen(m);assert.deepEqual(x.bound.messages,m);assert.equal(x.bound.envelope.replacements.length,0);
 assert.equal(x.bound.expected.wire_messages_sha256,x.bound.expected.unprojected_wire_messages_sha256);
 assert.equal(x.bound.envelope.transcript_sha256,hash(JSON.stringify(m.map(({role,content})=>({content,role})))));
 const p=specimen(m,[{index:2,replacement:"short"}]);assert.notEqual(p.bound.expected.wire_messages_sha256,p.bound.expected.unprojected_wire_messages_sha256);
 assert.equal(p.bound.envelope.replacements[0].original_sha256,hash(m[2].content));assert.equal(m[2].content,"older visible explanation with details");
 const already=continuationEnvelope([...m,{role:"user",content:" 継続 "}]," 継続 ");assert.equal(already.expected.original_message_count,already.expected.wire_message_count);
});
test("invalid implicit projection, protected turn, tool/hidden content, malformed Unicode reject",()=>{
 for(const changes of [[{index:0,replacement:"x"}],[{index:1,replacement:"x"}],[{index:4,replacement:"x"}],[{index:2,replacement:"longer than the original explanation, is invalid"}],[{index:2,replacement:"x"},{index:2,replacement:"y"}]])assert.throws(()=>continuationEnvelope(transcript(),"continue",changes),{code:"AI_CORE_CONTINUATION_INPUT_INVALID"});
 for(const row of [{role:"tool",content:"secret"},{role:"assistant",content:"x",reasoning_content:"private"},{role:"assistant",content:"\uD800"}])assert.throws(()=>continuationEnvelope([...transcript().slice(0,-1),row],"continue"),{code:"AI_CORE_CONTINUATION_INPUT_INVALID"});
});
test("strict receipt binds exact source, wire projection, measured capacity, output hash, usage; no semantic claim",()=>{
 const x=specimen(transcript(),[{index:2,replacement:"short"}]);
 assert.ok(readContinuationReceipt(x.response(x.receipt),x.body,x.support));
 for(const altered of [{...x.receipt,wire_messages_sha256:"a".repeat(64)},{...x.receipt,semantic_verified:true},{...x.receipt,input_tokens_before_projection:801,input_tokens_reduced:1},{...x.receipt,physical_resume_verified:true},{...x.receipt,input_tokens:801,input_tokens_reduced:7199},{...x.receipt,formal_acceptance_claimed:true}])assert.throws(()=>readContinuationReceipt(x.response(altered),x.body,x.support),{code:"AI_CORE_CONTINUATION_RECEIPT_INVALID"});
 const r=verifyContinuationOutput(x.receipt,{choices:[{finish_reason:"stop",message:{content:"answer"}}],usage:{prompt_tokens:800}});assert.equal(r.output_status,"VISIBLE_STOP");assert.equal(r.semantic_verified,false);
 assert.throws(()=>verifyContinuationOutput(x.receipt,{choices:[{finish_reason:"stop",message:{content:"different"}}],usage:{prompt_tokens:800}}),{code:"AI_CORE_CONTINUATION_RECEIPT_INVALID"});
 const limit={...x.receipt,output_status:"VISIBLE_OUTPUT_LIMIT",provider_prompt_tokens_alignment:"MISMATCH"};assert.equal(verifyContinuationOutput(limit,{choices:[{finish_reason:"length",message:{content:"answer"}}],usage:{prompt_tokens:801}}).output_status,"VISIBLE_OUTPUT_LIMIT");
});
test("evidence keeps only validated bounded receipt and redacts raw fields",()=>{
 const x=specimen(),r=scrub({ai_core_inference_continuation:{...x.receipt,raw_reasoning:"private",raw_transcript:"not saved"}});
 assert.equal(r.ai_core_inference_continuation.protected_turns_exact,true);assert.equal(r.ai_core_inference_continuation.raw_transcript,undefined);
 assert.equal(scrub({ai_core_inference_continuation:{...x.receipt,physical_resume_verified:true}}).ai_core_inference_continuation,"[REDACTED]");
 assert.equal(validateContinuationReceipt(x.receipt).semantic_verified,false);
});
