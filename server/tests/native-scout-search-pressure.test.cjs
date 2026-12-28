"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),crypto=require("node:crypto");
const {contentHash}=require("../../orchestrator/durable-contracts.js");
const {makeToolResult}=require("../control/read-only-tool-runtime-base.js");
const {projectScoutSourceHistory,stricterScoutCapacityProjection}=require("../control/pydantic-candidate-port.js");
const budget={context_tokens:8192,input_tokens:17385,requested_max_tokens:4096,effective_max_tokens:0};
function synthetic(query,n){
 const paths=Array.from({length:500},(_,i)=>"server/control/long-repo-path-"+i+"/source.js");
 const data=paths.slice(0,n).map((path,i)=>({path,sha256:crypto.createHash("sha256").update(path).digest("hex"),excerpt:"example ".repeat(120),match_offset_chars:i,truncated:false}));
 return makeToolResult("source.search",data,{searchCoverage:{schema:"debugai.source-search-coverage/v1",state:"INCOMPLETE",scope:"SEARCHABLE_REGULAR_FILES_ONLY",query,repository_absence_proven:false,inspected_paths:paths,inspected_files:500,discovered_files:526,matches:n,max_files:500,match_limit:12,max_content_chars:128000,read_errors:0,directory_errors:0,truncated_files:0,file_limit_reached:true,match_limit_reached:false}});
}
function verify(rows){
 const frozen=JSON.stringify(rows);
 const observations=rows.map((result,i)=>({round:i+1,model_request:1,results:[{request:{tool:"source.search",arguments:{query:result.integrity.search_coverage.query.toUpperCase(),max_files:500,limit:12}},result,effect_id:"effect-"+i,request_fingerprint:"fingerprint-"+i}]}));
 const prior=projectScoutSourceHistory(rows,observations,{...budget,input_tokens:2200},1,1,false);
 assert.deepEqual(prior,rows.map(()=>null));
 const views=projectScoutSourceHistory(rows,observations,budget,2,2,true);
 assert.equal(views.length,rows.length);
 for(let i=0;i<rows.length;i++){
  const r=rows[i],p=views[i],{inspected_paths,...coverage}=r.integrity.search_coverage;
  assert.deepEqual(p.search_coverage,{...coverage,inspected_paths_count:inspected_paths.length,inspected_paths_digest:contentHash(inspected_paths)});
  assert.deepEqual(p.search_locators,r.data.map(({path,sha256,match_offset_chars,truncated})=>({path,sha256,match_offset_chars,truncated})));
  assert.equal(p.digest,r.integrity.result_sha256);assert.equal(p.evidence_id,r.evidence_id);
  assert.equal(p.authority,"RETAINED_REFERENCE_NOT_SOURCE_PROOF");assert.equal(p.source_rehydrate.expected_result_sha256,r.integrity.result_sha256);
 }
 assert.deepEqual(stricterScoutCapacityProjection(rows,prior,views,false),views);
 const forged=structuredClone(views);forged[0].search_locators=[];
 if(rows[0].data.length)assert.equal(stricterScoutCapacityProjection(rows,prior,forged,false),null);
 const missing=structuredClone(views);delete missing[0].search_locators;assert.equal(stricterScoutCapacityProjection(rows,prior,missing,false),null);
 assert.equal(stricterScoutCapacityProjection(rows,views,views,true),null);
 assert.equal(JSON.stringify(rows),frozen);
 console.log("SEARCH_REFERENCE_BYTES",Buffer.byteLength(frozen),Buffer.byteLength(JSON.stringify(views)));
 assert.ok(Buffer.byteLength(JSON.stringify(views))<Buffer.byteLength(frozen));
}
test("source-search overflow preserves every locator, coverage and immutable evidence, including latest empty search",()=>verify([synthetic("alpha",8),synthetic("beta",0)]));
test("single source-search return can also be projected only after proved capacity refusal",()=>verify([synthetic("alpha",8)]));
