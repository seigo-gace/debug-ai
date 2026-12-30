"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),crypto=require("node:crypto");
const {createEvidenceSearchAdapter,stableStringify,isEvidenceSearchUnavailable}=require("../adapters/evidence-search.js");
const hash=x=>crypto.createHash("sha256").update(stableStringify(x)).digest("hex");
const candidate=(id,host,overrides={})=>({schema_version:"astera.evidence-candidate.v1",candidate_id:id,title:id,excerpt:"Exact primary text.",canonical_record_id:id,canonical_locator:{url:"https://"+host+"/doc",replayable:true},content_hash:hash(id),version:"v1.2.3",cost:{class:"FREE"},source_class:"FREE_GENERAL_WEB",retrieval_trace:{fetched_actual_page:true},...overrides});
function fixture(req){
 const one=candidate("kb","official.example",{registered_kb_source:{target_id:"kb-1",official_url:"https://official.example/doc"}});
 const ref=candidate("ref","reference.example");
 const collection={decision_authority:"CALLER_AI",adoption_status:"ASSESSED",status:"PARTIAL",candidate_count:2,candidates:[one,ref],maximum_results:req.maximum_results,result_limit_reached:false,measurements:{},assessment:{policy:"REGISTERED_KB_OR_INDEPENDENT_GENERAL_V1",decision_authority:"CALLER_AI",semantic_truth_confirmed:false,conditions:[{condition_id:"c1",status:"KB_SUPPORTED",supporting_candidate_ids:["kb"],contradicting_candidate_ids:[],registered_kb_candidate_ids:["kb"],general_agreement_candidate_ids:[],independent_pairs:[]}],accepted_candidate_ids:["kb"],candidate_decisions:[{candidate_id:"kb",status:"ACCEPTED_AS_SOURCE",reasons:["REGISTERED_PUBLIC_KB"]},{candidate_id:"ref",status:"REFERENCE_ONLY",reasons:["INSUFFICIENT_OR_OUT_OF_SCOPE"]}]}};
 return {schema_version:"astera.evidence-search.result.v1",request_id:req.request_id,caller_id:req.caller_id,status:"COLLECTION_COMPLETE",result_mode:"COLLECT_ONLY",ai_used:false,payment_executed:false,evidence:[],quality:{final:{status:"SOURCE_ASSESSED",score_bp:null}},collection};
}
function adapter(change=()=>{},seen=()=>{}){
 return createEvidenceSearchAdapter({baseUrl:"https://example.invalid",internalCredential:"x".repeat(32),fetchImpl:async(url,opts)=>{const req=JSON.parse(opts.body);seen(req,opts);const e=fixture(req);change(e);return {ok:true,text:async()=>JSON.stringify({...e,result_hash:hash(e)})};}});
}
test("COLLECT_ONLY preserves partial candidates but admits only bound KB source, not legacy FINAL_VALID",async()=>{
 const a=adapter(()=>{},(r,o)=>{assert.equal(r.result_mode,"COLLECT_ONLY");assert.equal(r.paid_search.enabled,false);assert.equal(o.redirect,"error");assert.ok(o.headers["x-astera-signature"]);});
 const r=await a.collect({query:"versioned document"});assert.equal(r.official.length,1);assert.equal(r.official[0].source_ref,"kb");assert.equal(r.official[0].version,"v1.2.3");assert.equal(r.official[0].source_assessment.policy,"REGISTERED_KB_OR_INDEPENDENT_GENERAL_V1");assert.equal(r.collection.candidates.length,2);assert.equal(r.evidence_gap,true);
});
test("new contract rejects unknown candidate, duplicate, wrong request, semantic verdict, paid source, wrong edition",async()=>{
 for(const change of [e=>e.collection.assessment.accepted_candidate_ids.push("missing"),e=>e.collection.candidates[1].candidate_id="kb",e=>e.request_id="other",e=>e.collection.assessment.semantic_truth_confirmed=true,e=>e.collection.candidates[0].cost.class="PAID",e=>e.collection.candidates[0].version="v9.0.0"]){
  await assert.rejects(adapter(change).collect({query:"versioned document",conditions:[{class:"CORE",field:"text",operator:"CONTAINS",expected_value:"Exact primary text."},{class:"REQUIRED_CONTEXT",field:"version",operator:"EQ",expected_value:"v1.2.3"}]}),{code:"EVIDENCE_SEARCH_COLLECTION_CONTRACT"});
 }
});
test("general evidence requires bound independent pair, rejects duplicate and conflict",async()=>{
 const modify=(e,variant)=>{const c=e.collection,a=c.assessment;c.candidates=[candidate("a","a.example"),candidate("b",variant==="same-site"?"a.example":"b.example")];c.status="COLLECTED";a.accepted_candidate_ids=["a","b"];a.candidate_decisions=["a","b"].map(id=>({candidate_id:id,status:"ACCEPTED_AS_SOURCE",reasons:["INDEPENDENT_GENERAL_AGREEMENT:c1"]}));a.conditions=[{condition_id:"c1",status:variant==="conflict"?"CONFLICT":"MULTIPLE_SOURCE_AGREEMENT",supporting_candidate_ids:["a","b"],contradicting_candidate_ids:variant==="conflict"?["b"]:[],registered_kb_candidate_ids:[],general_agreement_candidate_ids:["a","b"],independent_pairs:variant==="no-pair"?[]:[["a","b"]]}];};
 const good=await adapter(e=>modify(e,"ok")).collect({query:"comparison"});assert.equal(good.official.length,2);assert.equal(good.evidence_gap,false);
 for(const variant of ["same-site","conflict","no-pair"])await assert.rejects(adapter(e=>modify(e,variant)).collect({query:"comparison"}),{code:"EVIDENCE_SEARCH_COLLECTION_CONTRACT"});
});
test("legacy search must not treat COLLECT_ONLY as FINAL_VALID",async()=>{await assert.rejects(adapter().search({query:"comparison"}),{code:"EVIDENCE_SEARCH_NOT_FINAL"});});
test("only recognized outage permits independent source fallback",()=>{assert.equal(isEvidenceSearchUnavailable({code:"EVIDENCE_SEARCH_TIMEOUT"}),true);assert.equal(isEvidenceSearchUnavailable({cause:{code:"ECONNREFUSED"}}),true);for(const code of ["EVIDENCE_SEARCH_HTTP","EVIDENCE_SEARCH_POLICY","EVIDENCE_SEARCH_COLLECTION_CONTRACT","EVIDENCE_SEARCH_SECRET_INVALID","ERR_TLS_CERT_ALTNAME_INVALID"])assert.equal(isEvidenceSearchUnavailable({code}),false);});

test("graph external acquisition checkpoints adopted evidence and reuses the exact bound receipt",async()=>{
 const {acquireGraphExternalEvidence}=require("../workflow.js");
 let checkpoint=null,calls=0;
 const actual={official:[{source_ref:"kb",excerpt:"original"}],evidenceGap:true,evidenceStatus:"COLLECTION_COMPLETE",collection:{missing_conditions:[{condition_id:"c2",status:"NO_MATCH"}]}};
 const ports={binding:"bound-graph-task",load:()=>checkpoint,save:async x=>(checkpoint=x),acquire:async()=>{calls++;return actual;}};
 assert.deepEqual(await acquireGraphExternalEvidence(ports),actual);
 assert.deepEqual(await acquireGraphExternalEvidence(ports),actual);
 assert.equal(calls,1);
 await assert.rejects(acquireGraphExternalEvidence({...ports,binding:"changed-graph-task"}),/GRAPH_EXTERNAL_EVIDENCE_BINDING_MISMATCH/);
 assert.equal(calls,1);
});
test("graph external acquisition refuses failed persistence and never fabricates source results",async()=>{
 const {acquireGraphExternalEvidence}=require("../workflow.js");
 const ports={binding:"graph-task",load:()=>null,save:async()=>{throw Error("WRITE_FAILED");},acquire:async()=>({official:[]})};
 await assert.rejects(acquireGraphExternalEvidence(ports),/WRITE_FAILED/);
 await assert.rejects(acquireGraphExternalEvidence({...ports,acquire:async()=>{throw Error("EVIDENCE_SEARCH_POLICY");}}),/EVIDENCE_SEARCH_POLICY/);
});
test("explicit condition omissions remain visible for Researcher rather than a false complete collection",async()=>{
 const conditions=[{condition_id:"c1",class:"CORE",field:"text",operator:"CONTAINS",expected_value:"Exact primary text."},{condition_id:"c2",class:"REQUIRED_CONTEXT",field:"version",operator:"EQ",expected_value:"v1.2.3"}];
 const result=await adapter(e=>{e.collection.status="COLLECTED";}).collect({query:"versioned document",conditions});
 assert.deepEqual(result.missing_conditions,[{condition_id:"c2",status:"NO_MATCH"}]);
 assert.equal(result.evidence_gap,true);assert.equal(result.official.length,1);
 await assert.rejects(adapter(e=>{e.collection.assessment.conditions[0].condition_id="unrequested";}).collect({query:"versioned document",conditions}),{code:"EVIDENCE_SEARCH_COLLECTION_CONTRACT"});
});

test("Astera job metadata is appended after module result hashing, but actual evidence remains hash-bound",async()=>{
 const job_id="evj_bad476b1-489d-4096-8750-927b9c63af8b";
 for(const replay of [false,true]){
  const a=createEvidenceSearchAdapter({baseUrl:"https://example.invalid",internalCredential:"x".repeat(32),fetchImpl:async(url,opts)=>{
   const e=fixture(JSON.parse(opts.body)),wire={...e,result_hash:hash(e),job_id,...(replay?{idempotent_replay:true}:{})};
   return {ok:true,text:async()=>JSON.stringify(wire)};
  }});
  const r=await a.collect({query:"versioned document"});assert.equal(r.official.length,1);assert.equal(r.official[0].source_ref,"kb");
 }
 for(const tamper of [
  e=>e.collection.candidates[0].excerpt="forged",
  e=>e.unhashed_extra="forged",
  e=>e.job_id="invalid",
  e=>e.idempotent_replay=false,
  e=>{delete e.job_id;e.idempotent_replay=true;}
 ]){
  const a=createEvidenceSearchAdapter({baseUrl:"https://example.invalid",internalCredential:"x".repeat(32),fetchImpl:async(url,opts)=>{
   const e=fixture(JSON.parse(opts.body)),wire={...e,result_hash:hash(e),job_id};tamper(wire);
   return {ok:true,text:async()=>JSON.stringify(wire)};
  }});
  await assert.rejects(a.collect({query:"versioned document"}),{code:"EVIDENCE_SEARCH_COLLECTION_CONTRACT"});
 }
});
