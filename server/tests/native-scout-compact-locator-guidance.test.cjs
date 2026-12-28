"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),crypto=require("node:crypto");
const {contentHash}=require("../../orchestrator/durable-contracts.js");
const {makeToolResult}=require("../control/read-only-tool-runtime-base.js");
const {projectScoutSourceHistory}=require("../control/pydantic-candidate-port.js");
const oldInstruction="Search hit locators and coverage summary only; not source text or proof of absence. Complete original search evidence is retained. Use admitted source_read with the hit path, hash and offset to inspect original text before quoting. The full enumeration is retained for independent evidence review. Narrow source_search by exact directory or query for further candidates.";
function synthetic(query,n){
 const paths=Array.from({length:500},(_,i)=>"server/control/source-"+i+".js");
 const data=paths.slice(0,n).map((path,i)=>({path,sha256:crypto.createHash("sha256").update(path).digest("hex"),excerpt:"actual example ".repeat(40),match_offset_chars:200+i,truncated:false}));
 return makeToolResult("source.search",data,{searchCoverage:{schema:"debugai.source-search-coverage/v1",state:"INCOMPLETE",scope:"SEARCHABLE_REGULAR_FILES_ONLY",query,repository_absence_proven:false,inspected_paths:paths,inspected_files:500,discovered_files:526,matches:n,max_files:500,match_limit:20,max_content_chars:128000,read_errors:0,directory_errors:0,truncated_files:0,file_limit_reached:true,match_limit_reached:false}});
}
function verify(rows){
 const frozen=JSON.stringify(rows),obs=rows.map((r,i)=>({round:i+1,model_request:1,results:[{request:{tool:"source.search",arguments:{query:r.integrity.search_coverage.query}},result:r,effect_id:"proof-"+i,request_fingerprint:"proof-"+i}]}));
 const views=projectScoutSourceHistory(rows,obs,{context_tokens:12288,input_tokens:8291,requested_max_tokens:4096,effective_max_tokens:3965},4,4,true);
 assert.ok(views.every(Boolean));for(let i=0;i<rows.length;i++){const r=rows[i],v=views[i],{inspected_paths,...coverage}=r.integrity.search_coverage;
 assert.deepEqual(v.search_locators,r.data.map(({path,sha256,match_offset_chars,truncated})=>({path,sha256,match_offset_chars,truncated})));
 assert.deepEqual(v.search_coverage,{...coverage,inspected_paths_count:inspected_paths.length,inspected_paths_digest:contentHash(inspected_paths)});
 assert.equal(v.digest,r.integrity.result_sha256);assert.equal(v.evidence_id,r.evidence_id);assert.equal(v.authority,"RETAINED_REFERENCE_NOT_SOURCE_PROOF");assert.equal(v.source_rehydrate.expected_result_sha256,r.integrity.result_sha256);
 assert.match(v.instruction,/not source text or proof of absence/);assert.match(v.instruction,/match_offset_chars/);assert.ok(v.instruction.length<=180,"repeated guidance is not compact");
 }
 assert.equal(JSON.stringify(rows),frozen);
 const before=views.map(v=>({...v,instruction:oldInstruction}));
 const oldBytes=Buffer.byteLength(JSON.stringify(before)),newBytes=Buffer.byteLength(JSON.stringify(views));
 assert.ok(oldBytes-newBytes>=190*views.length);
 console.log("COMPACT_SEARCH_REFERENCE_BYTES",JSON.stringify({rows:views.length,oldBytes,newBytes,saved:oldBytes-newBytes}));
 if(process.env.R2_POINTER_COMPARISON_OUT){fs.writeFileSync(process.env.R2_POINTER_COMPARISON_OUT,JSON.stringify({old:before,new:views}),{flag:"wx",mode:0o600});}
}
test("four repeated search guides retain every exact locator and shrink only repeated instruction",()=>verify([synthetic("alpha",20),synthetic("beta",2),synthetic("gamma",1),synthetic("delta",0)]));
test("actual terminal Run search evidence retains every immutable locator and coverage", {skip:!process.env.R2_ACTUAL_SEARCH_RESULTS},()=>verify(JSON.parse(fs.readFileSync(process.env.R2_ACTUAL_SEARCH_RESULTS))));
