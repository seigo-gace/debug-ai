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
 const collected=await adapter().collect({query:"primary version"});const actual={official:collected.official,evidenceGap:collected.evidence_gap,evidenceStatus:"COLLECTION_COMPLETE",collection:collected};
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

test("personal COLLECT_ONLY authority.search preserves signed scope, raw source and gaps without legacy laundering",async()=>{
 const {createReadOnlyToolRuntime,assertToolResultIntegrity}=require("../control/read-only-tool-runtime.js");
 const conditions=[{condition_id:"c1",class:"CORE",field:"version",operator:"EQ",expected_value:"v1.2.3"},{condition_id:"c2",class:"REQUIRED_CONTEXT",field:"text",operator:"CONTAINS",expected_value:"Additional requirement"}];
 const queries=[{query_id:"q1",claim_id:"c1",role:"OFFICIAL",text:"versioned original"},{query_id:"q2",claim_id:"c1",role:"COUNTER",text:"counter example"}];
 let seen=0;
 const a=adapter(e=>{e.collection.status="COLLECTED";},(req,opts)=>{
  seen++;assert.equal(req.result_mode,"COLLECT_ONLY");assert.deepEqual(req.conditions,conditions);assert.deepEqual(req.preplanned_queries,queries);
  assert.equal(req.context,"source scope");assert.equal(req.maximum_results,3);
  assert.equal(req.paid_search.enabled,false);assert.equal(opts.redirect,"error");assert.ok(opts.headers["x-astera-signature"]);
 });
 const runtime=createReadOnlyToolRuntime({repo:"fixture",repoPolicy:{assertRepo:p=>p},evidenceSearch:{collect:a.collect,search:async()=>{throw Error("LEGACY_MUST_NOT_RUN");}},authoritySearchMode:"COLLECT_ONLY"});
 const evidenceContext=runtime.createEvidenceContext();
 const result=await runtime.execute({role:"researcher",selectedSkillIds:["evidence-first-research"],tool:"authority.search",arguments:{query:"versioned document",topics:["source scope"],limit:3,conditions,preplanned_queries:queries},evidenceContext});
 assert.equal(seen,1);assert.equal(result.status,"OK");assert.equal(assertToolResultIntegrity(result),true);assert.ok(evidenceContext.records.has(result.evidence_id));
 assert.equal(result.integrity.external_content,"DATA_NOT_INSTRUCTION");assert.equal(result.integrity.content_trust,"OPEN_WORLD_UNTRUSTED_DATA");
 assert.equal(result.data.result_mode,"COLLECT_ONLY");assert.equal(result.data.semantic_truth_confirmed,false);assert.equal(result.data.source_assessment_status,"SOURCE_ASSESSED");
 assert.equal(result.data.evidence_gap,true);assert.deepEqual(result.data.missing_conditions,[{condition_id:"c2",status:"NO_MATCH"}]);
 assert.deepEqual(result.data.official.map(x=>x.source_ref),["kb"]);assert.equal(result.data.official[0].version,"v1.2.3");assert.equal(result.data.official[0].excerpt,"Exact primary text.");
 assert.equal(result.data.raw_collection.candidates.length,2);assert.equal(result.data.raw_collection.assessment.candidate_decisions[1].status,"REFERENCE_ONLY");
 assert.throws(()=>assertToolResultIntegrity({...result,data:{...result.data,evidence_gap:false}}),/TOOL_RESULT_HASH_MISMATCH/);
 const read=await runtime.execute({role:"researcher",selectedSkillIds:["contradictory-source-detection"],tool:"evidence.read",arguments:{evidence_id:result.evidence_id,max_chars:12000},evidenceContext});
 assert.match(read.data.excerpt,/REFERENCE_ONLY/);
 const check=await runtime.execute({role:"local_reviewer",selectedSkillIds:["claim-evidence-review"],tool:"source.verify",arguments:{evidence_id:result.evidence_id,expected_source_ref:"kb",expected_version:"v1.2.3",required_quote:"Exact primary text.",claim:"Exact primary text."},evidenceContext});
 assert.equal(check.data.usable_for_supported_claim,false);assert.equal(check.data.required_quote_status,"UNKNOWN");
});

test("COLLECT_ONLY condition coverage retains contradiction and rejects unbound reported sufficiency",async()=>{
 const conflict=await adapter(e=>{
  const a=e.collection.assessment;e.collection.status="COLLECTED";
  a.accepted_candidate_ids=[];a.candidate_decisions.forEach(x=>{x.status="REFERENCE_ONLY";x.reasons=["CONFLICT"];});
  a.conditions[0].status="CONFLICT";a.conditions[0].contradicting_candidate_ids=["ref"];
 }).collect({query:"competing sources"});
 const {collectionToolEvidence}=require("../adapters/evidence-search.js"),receipt=collectionToolEvidence(conflict);
 assert.equal(receipt.evidence_gap,true);assert.deepEqual(receipt.official,[]);assert.deepEqual(receipt.raw_collection.assessment.conditions[0].contradicting_candidate_ids,["ref"]);
 const unbound=await adapter(e=>{e.collection.status="COLLECTED";e.collection.assessment.conditions[0].supporting_candidate_ids=[];}).collect({query:"unbound claim"});
 assert.equal(unbound.evidence_gap,true);assert.deepEqual(unbound.missing_conditions,[{condition_id:"c1",status:"SINGLE_OR_UNVERIFIED",reported_status:"KB_SUPPORTED",reason:"ADMITTED_SOURCE_BINDING_MISSING"}]);
 assert.throws(()=>collectionToolEvidence({...unbound,official:[{...unbound.official[0],excerpt:"changed"}]}),{code:"EVIDENCE_SEARCH_COLLECTION_CONTRACT"});
});

test("authority.search keeps legacy FINAL_VALID separate and never falls back from personal collection",async()=>{
 const {createReadOnlyToolRuntime}=require("../control/read-only-tool-runtime.js");
 const options={repo:"fixture",repoPolicy:{assertRepo:p=>p}},request={role:"researcher",selectedSkillIds:["evidence-first-research"],tool:"authority.search",arguments:{query:"official source"}};
 let legacyCalls=0,collectCalls=0;
 const legacy=createEvidenceSearchAdapter({baseUrl:"https://example.invalid",internalCredential:"x".repeat(32),fetchImpl:async(_,opts)=>{
  legacyCalls++;assert.equal(JSON.parse(opts.body).result_mode,undefined);
  return{ok:true,text:async()=>JSON.stringify({schema_version:"astera.evidence-search.result.v1",status:"FINAL_VALID",ai_used:false,payment_executed:false,evidence:[{title:"Legacy source",url:"https://example.invalid/source",candidate_id:"legacy"}]})};
 }});
 const old=createReadOnlyToolRuntime({...options,evidenceSearch:legacy});
 assert.ok(Array.isArray((await old.execute(request)).data));assert.equal(legacyCalls,1);
 const unavailable=createReadOnlyToolRuntime({...options,evidenceSearch:{search:legacy.search},authoritySearchMode:"COLLECT_ONLY"});
 assert.equal(unavailable.availableTools.includes("authority.search"),false);
 await assert.rejects(unavailable.execute(request),/EVIDENCE_SEARCH_TOOL_NOT_CONFIGURED/);assert.equal(legacyCalls,1);
 for(const error of [{code:"EVIDENCE_SEARCH_POLICY"},{code:"ECONNREFUSED"},{code:"EVIDENCE_SEARCH_HTTP",meta:{status:401}}]){
  const runtime=createReadOnlyToolRuntime({...options,evidenceSearch:{search:legacy.search,collect:async()=>{collectCalls++;throw Object.assign(Error(error.code),error);}},authoritySearchMode:"COLLECT_ONLY"});
  await assert.rejects(runtime.execute({...request,role:"local_reviewer",selectedSkillIds:["fresh-context-review"]}),/TOOL_NOT_IN_SELECTED_SKILLS/);
  await assert.rejects(runtime.execute(request),{code:error.code});
 }
 assert.equal(collectCalls,3);assert.equal(legacyCalls,1);
 assert.throws(()=>createReadOnlyToolRuntime({...options,authoritySearchMode:"AUTO"}),/EVIDENCE_SEARCH_TOOL_MODE_INVALID/);
});

test("workflow FINAL_VALID recovery excludes COLLECT_ONLY and historical personal arrays",async()=>{
 const {canRecoverLegacyAuthorityStatus}=require("../workflow.js");
 const {makeToolResult}=require("../control/read-only-tool-runtime.js"),{collectionToolEvidence}=require("../adapters/evidence-search.js");
 const legacy=makeToolResult("authority.search",[{source_ref:"old"}]),collected=makeToolResult("authority.search",collectionToolEvidence(await adapter().collect({query:"official source"})));
 const opts=r=>({evidenceGap:true,research:{research_status:"SUPPORTED",evidence_refs:[r.evidence_id]},toolEvidence:[r]});
 assert.equal(canRecoverLegacyAuthorityStatus(opts(legacy)),true);
 assert.equal(canRecoverLegacyAuthorityStatus(opts(collected)),false);
 assert.equal(canRecoverLegacyAuthorityStatus({...opts(legacy),activeRoleProfile:"PERSONAL_DEVELOPMENT"}),false);
 assert.equal(canRecoverLegacyAuthorityStatus({...opts(legacy),inputExecutionProfile:"PERSONAL_DEVELOPMENT"}),false);
 assert.equal(canRecoverLegacyAuthorityStatus({...opts(legacy),research:{research_status:"INSUFFICIENT_EVIDENCE",evidence_refs:[legacy.evidence_id]}}),false);
});

test("personal researcher role loop receives source assessment with missing conditions as data only",async()=>{
 const {createReadOnlyToolRuntime}=require("../control/read-only-tool-runtime.js"),{runRoleWithReadOnlyTools}=require("../control/tool-loop.js");
 const runtime=createReadOnlyToolRuntime({repo:"fixture",repoPolicy:{assertRepo:p=>p},evidenceSearch:adapter(),authoritySearchMode:"COLLECT_ONLY"});
 const conditions=[{condition_id:"c1",class:"CORE",field:"version",operator:"EQ",expected_value:"v1.2.3"},{condition_id:"c2",class:"REQUIRED_CONTEXT",field:"text",operator:"CONTAINS",expected_value:"License"}];
 let calls=0;
 const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",call:async(_role,opts)=>{
  calls++;
  if(calls===1)return {content:JSON.stringify({tool_requests:[{tool:"authority.search",arguments:{query:"official version and license",topics:["original requirements"],conditions}}]})};
  assert.match(opts.user,/SOURCE_ASSESSMENT_ONLY_NOT_SEMANTIC_TRUTH/);assert.match(opts.user,/evidence_gap/);assert.match(opts.user,/NO_MATCH/);
  return {content:JSON.stringify({research_status:"INSUFFICIENT_EVIDENCE",answer:"UNKNOWN",evidence_refs:[],rejected_source_refs:[],contradictions:[],bound_version:null})};
 }};
 const out=await runRoleWithReadOnlyTools({aiCore,role:"researcher",user:"Research official version and license",toolRuntime:runtime,strictEvidenceRefs:true,maxToolRounds:3});
 assert.equal(calls,2);assert.equal(out.tool_loop.total_calls,1);assert.equal(out.validated_output.research_status,"INSUFFICIENT_EVIDENCE");
 assert.equal(out.tool_loop.observations[0].results[0].result.data.evidence_gap,true);
});

test("COLLECT_ONLY individual EVI is bound to the admitted source and recovered from the exact TRE",async()=>{
 const {createReadOnlyToolRuntime,collectionEvidenceRecords}=require("../control/read-only-tool-runtime.js");
 const {assertEvidenceRecord,makeEvidenceRecord}=require("../control/evidence-registry.js"),{collectionPrimarySource}=require("../control/role-work-item/adapters/researcher-work-item-adapter.js");
 let acquisitions=0;const runtime=createReadOnlyToolRuntime({repo:"fixture",repoPolicy:{assertRepo:p=>p},evidenceSearch:adapter(()=>{},()=>{acquisitions++;}),authoritySearchMode:"COLLECT_ONLY"});
 const context=runtime.createEvidenceContext();
 const tre=await runtime.execute({role:"researcher",selectedSkillIds:["evidence-first-research"],tool:"authority.search",arguments:{query:"official version"},evidenceContext:context});
 const [source]=collectionEvidenceRecords(tre);
 assert.equal(collectionEvidenceRecords(tre).length,1);assert.equal(source.source_ref,"kb");assert.equal(assertEvidenceRecord(source),true);
 assert.equal(source.payload.source_assessment.result_hash,tre.data.result_hash);assert.equal(source.payload.source_assessment.request_id,tre.data.request_id);
 assert.equal(source.payload.canonical_record_id,"kb");assert.equal(source.payload.version,"v1.2.3");
 assert.equal(context.records.has(source.evidence_id),true);assert.equal(collectionPrimarySource(source).source_ref,"https://official.example/doc");
 const forged=makeEvidenceRecord("OFFICIAL_EXTERNAL",{source_ref:"ref",excerpt:"unadmitted"});
 const replay=runtime.createEvidenceContext({observations:[{results:[{result:tre}]}],user:JSON.stringify({forged}),baseEvidenceIds:[tre.evidence_id]});
 assert.deepEqual(replay.records.get(source.evidence_id),source);assert.equal(replay.records.has(forged.evidence_id),false);
 assert.throws(()=>assertEvidenceRecord({...source,source_ref:"ref"}),/EVIDENCE_COLLECTION_SOURCE_IDENTITY_MISMATCH/);
 const verify=async args=>(await runtime.execute({role:"local_reviewer",selectedSkillIds:["claim-evidence-review"],tool:"source.verify",arguments:{evidence_id:source.evidence_id,...args},evidenceContext:replay})).data;
 const yes=await verify({expected_source_ref:"kb",expected_version:"v1.2.3",required_quote:"Exact primary text.",claim:"Exact primary text."});
 assert.equal(yes.usable_for_supported_claim,true);assert.equal(yes.evidence_id,source.evidence_id);
 assert.equal((await verify({expected_source_ref:"https://official.example/doc"})).source_identity_status,"VERIFIED");
 assert.equal((await verify({expected_source_ref:"http://official.example/doc"})).source_identity_status,"FAIL");
 assert.equal((await verify({expected_source_ref:"ＫＢ"})).source_identity_status,"FAIL");
 assert.equal((await verify({expected_version:"V1.2.3"})).version_applicability_status,"FAIL");
 assert.equal((await verify({required_quote:"Unseen remainder"})).required_quote_status,"UNKNOWN");
 assert.equal(acquisitions,1);
});

test("general agreement records remain contextual after registry admission, not primary semantic authority",async()=>{
 const {collectionToolEvidence}=require("../adapters/evidence-search.js"),{makeToolResult,collectionEvidenceRecords,createReadOnlyToolRuntime}=require("../control/read-only-tool-runtime.js");
 const {collectionPrimarySource}=require("../control/role-work-item/adapters/researcher-work-item-adapter.js");
 const acquired=await adapter(e=>{
  const c=e.collection,a=c.assessment;c.candidates=[candidate("a","a.example"),candidate("b","b.example")];c.status="COLLECTED";
  a.accepted_candidate_ids=["a","b"];a.candidate_decisions=["a","b"].map(id=>({candidate_id:id,status:"ACCEPTED_AS_SOURCE",reasons:["INDEPENDENT_GENERAL_AGREEMENT:c1"]}));
  a.conditions=[{condition_id:"c1",status:"MULTIPLE_SOURCE_AGREEMENT",supporting_candidate_ids:["a","b"],contradicting_candidate_ids:[],registered_kb_candidate_ids:[],general_agreement_candidate_ids:["a","b"],independent_pairs:[["a","b"]]}];
 }).collect({query:"compare"});
 const tre=makeToolResult("authority.search",collectionToolEvidence(acquired)),sources=collectionEvidenceRecords(tre);
 assert.equal(sources.length,2);assert.ok(sources.every(s=>collectionPrimarySource(s)===null));
 for(const change of [
  x=>{x.authority="REGISTERED_PUBLIC_KB";},
  x=>{x.url="https://unrelated.example/doc";},
  x=>{x.source_assessment.reasons=["REGISTERED_PUBLIC_KB"];}
 ]){
  const bad=structuredClone(tre.data);change(bad.official[0]);
  assert.throws(()=>collectionEvidenceRecords(makeToolResult("authority.search",bad)),{code:"EVIDENCE_SEARCH_COLLECTION_CONTRACT"});
 }
 const runtime=createReadOnlyToolRuntime({repo:"fixture",repoPolicy:{assertRepo:p=>p},authoritySearchMode:"COLLECT_ONLY"});
 const context=runtime.createEvidenceContext({observations:[{results:[{result:tre}]}]});
 const check=await runtime.execute({role:"local_reviewer",selectedSkillIds:["claim-evidence-review"],tool:"source.verify",arguments:{evidence_id:sources[0].evidence_id,expected_version:"v1.2.3",required_quote:"Exact primary text.",claim:"Exact primary text."},evidenceContext:context});
 assert.equal(check.data.required_quote_status,"VERIFIED");assert.equal(check.data.claim_support_status,"UNKNOWN");assert.equal(check.data.usable_for_supported_claim,false);
});

test("researcher selects individually admitted source; fresh reviewer retrieves same exact source without acquisition",async()=>{
 const {createReadOnlyToolRuntime,collectionEvidenceRecords}=require("../control/read-only-tool-runtime.js"),{runRoleWithReadOnlyTools}=require("../control/tool-loop.js"),{citedResultEvidence}=require("../workflow.js");
 let acquisitions=0,tre;
 const runtime=createReadOnlyToolRuntime({repo:"fixture",repoPolicy:{assertRepo:p=>p},evidenceSearch:adapter(()=>{},()=>{acquisitions++;}),authoritySearchMode:"COLLECT_ONLY"});
 const wrapped={...runtime,execute:async args=>{const result=await runtime.execute(args);if(args.tool==="authority.search")tre=result;return result;}};
 let researchCalls=0;
 const researcher={active_role_profile:"PERSONAL_DEVELOPMENT",call:async(role,opts)=>{
  assert.equal(role,"researcher");researchCalls++;
  if(researchCalls===1)return {content:JSON.stringify({tool_requests:[{tool:"authority.search",arguments:{query:"official version"}}]})};
  const [source]=collectionEvidenceRecords(tre);assert.match(opts.user,/authority_source_selection/);assert.ok(opts.user.includes(source.evidence_id));
  return {content:JSON.stringify({research_status:"SUPPORTED",answer:"Exact primary text.",evidence_refs:[source.evidence_id],rejected_source_refs:[],contradictions:[],bound_version:"v1.2.3"})};
 }};
 const researched=await runRoleWithReadOnlyTools({aiCore:researcher,role:"researcher",user:"Research official version",toolRuntime:wrapped,strictEvidenceRefs:true,maxToolRounds:3});
 const [source]=collectionEvidenceRecords(tre);assert.ok(researched.tool_loop.evidence_ids.includes(source.evidence_id));assert.deepEqual(researched.validated_output.evidence_refs,[source.evidence_id]);
 const cited=citedResultEvidence([researched.validated_output],[],[tre]);
 assert.ok(cited.some(r=>r.evidence_id===tre.evidence_id));assert.ok(cited.some(r=>r.evidence_id===source.evidence_id));
 const fresh=runtime.createEvidenceContext({baseEvidenceIds:[tre.evidence_id]});assert.equal(fresh.records.has(source.evidence_id),false);
 runtime.addEvidenceToContext(fresh,[tre],{allowedEvidenceIds:[tre.evidence_id]});assert.equal(fresh.records.has(source.evidence_id),true);
 const proof=await runtime.execute({role:"local_reviewer",selectedSkillIds:["claim-evidence-review"],tool:"source.verify",arguments:{evidence_id:source.evidence_id,expected_version:"v1.2.3",required_quote:"Exact primary text.",claim:"Exact primary text."},evidenceContext:fresh});
 assert.equal(proof.data.usable_for_supported_claim,true);assert.equal(acquisitions,1);
 await assert.rejects(runtime.execute({role:"local_reviewer",selectedSkillIds:["fresh-context-review"],tool:"authority.search",arguments:{query:"reacquire"},evidenceContext:fresh}),/TOOL_NOT_IN_SELECTED_SKILLS/);
 assert.equal(acquisitions,1);
});

test("researcher continuation restores primary-source repair from the saved collection observation only",async()=>{
 const {collectionToolEvidence}=require("../adapters/evidence-search.js"),{makeToolResult,collectionEvidenceRecords}=require("../control/read-only-tool-runtime.js");
 const {beginResearcherSourceCoverageRepair,makeResearcherContinuationInvoke}=require("../control/role-work-item/adapters/researcher-work-item-adapter.js");
 const tre=makeToolResult("authority.search",collectionToolEvidence(await adapter().collect({query:"official version"})));
 const [source]=collectionEvidenceRecords(tre);
 const prompt={system:"Research",user:JSON.stringify({task:{original_system:"Research",original_user:JSON.stringify({task:"Compare version and missing license"}),completed_tool_observations:[{round:1,results:[{request:{tool:"authority.search"},result:tre}]}],registered_tool_evidence:[]},registered_evidence:[]})};
 const prior={research_status:"INSUFFICIENT_EVIDENCE",answer:"Need primary evidence",evidence_refs:[],rejected_source_refs:[],contradictions:[],bound_version:null};
 const ids=[tre.evidence_id,source.evidence_id],repair=beginResearcherSourceCoverageRepair(prompt,ids,prior);
 assert.equal(repair.research_recovery.source_repair.target,source.evidence_id);
 let calls=0;
 const invoke=makeResearcherContinuationInvoke(async p=>{calls++;assert.equal(p.researchSourceTarget,source.evidence_id);return {status:"BLOCKED",reason:"fixture deliberately unavailable"};},ids);
 assert.equal((await invoke(prompt,{previousProgress:repair})).status,"BLOCKED");assert.equal(calls,1);
 assert.throws(()=>beginResearcherSourceCoverageRepair(prompt,[tre.evidence_id],prior),/RESEARCH_RECOVERY_EVIDENCE_NOT_ADMITTED/);
});

test("COLLECT_ONLY source verification binds exact requested quote, version, claim and admitted role",async()=>{
 const {createReadOnlyToolRuntime,collectionEvidenceRecords}=require("../control/read-only-tool-runtime.js");
 let acquisitions=0;
 const runtime=createReadOnlyToolRuntime({repo:"fixture",repoPolicy:{assertRepo:p=>p},evidenceSearch:adapter(()=>{},()=>{acquisitions++;}),authoritySearchMode:"COLLECT_ONLY"});
 const researchContext=runtime.createEvidenceContext({user:"original researcher task"});
 const tre=await runtime.execute({role:"researcher",selectedSkillIds:["evidence-first-research"],tool:"authority.search",arguments:{query:"official version"},evidenceContext:researchContext});
 const [source]=collectionEvidenceRecords(tre);
 const args={evidence_id:source.evidence_id,expected_source_ref:"kb",expected_version:"v1.2.3",claim:"Exact primary text.",required_quote:"Exact primary text."};
 const researchProof=await runtime.execute({role:"researcher",selectedSkillIds:["source-verifier"],tool:"source.verify",arguments:args,evidenceContext:researchContext});
 // Fresh reviewer restores only the original observed collection, not the
 // Researcher's evaluation receipt or model context.
 const reviewTask="independent reviewer: validate the assigned literal primary source";
 const fresh=runtime.createEvidenceContext({user:reviewTask,baseEvidenceIds:[tre.evidence_id]});
 runtime.addEvidenceToContext(fresh,[tre],{allowedEvidenceIds:[tre.evidence_id]});
 const review=async arguments_=>(await runtime.execute({role:"local_reviewer",selectedSkillIds:["claim-evidence-review"],tool:"source.verify",arguments:arguments_,evidenceContext:fresh}));
 const first=await review(args),second=await review({...args,required_quote:"primary text."});
 assert.equal(first.data.usable_for_supported_claim,true);assert.equal(second.data.usable_for_supported_claim,true);
 assert.notEqual(first.data.verification_id,second.data.verification_id);
 assert.notEqual(first.evidence_id,second.evidence_id);
 assert.notEqual(first.evidence_id,researchProof.evidence_id);
 assert.equal(first.data.request_binding.actor_role,"local_reviewer");
 assert.equal(researchProof.data.request_binding.actor_role,"researcher");
 assert.match(first.data.request_binding.task_context_sha256,/^[a-f0-9]{64}$/);
 assert.notEqual(first.data.request_binding.task_context_sha256,researchProof.data.request_binding.task_context_sha256);
 assert.equal(JSON.stringify(first.data).includes(reviewTask),false);
 const other=runtime.createEvidenceContext({user:"another independent review task",baseEvidenceIds:[tre.evidence_id]});
 runtime.addEvidenceToContext(other,[tre],{allowedEvidenceIds:[tre.evidence_id]});
 const otherProof=await runtime.execute({role:"local_reviewer",selectedSkillIds:["claim-evidence-review"],tool:"source.verify",arguments:args,evidenceContext:other});
 assert.notEqual(otherProof.evidence_id,first.evidence_id);
 assert.notEqual(otherProof.data.request_binding.task_context_sha256,first.data.request_binding.task_context_sha256);
 const resumed=runtime.createEvidenceContext({user:reviewTask,observations:[{results:[{result:tre}]}]});
 const resumedProof=await runtime.execute({role:"local_reviewer",selectedSkillIds:["claim-evidence-review"],tool:"source.verify",arguments:args,evidenceContext:resumed});
 assert.deepEqual(resumedProof,first);
 assert.match(first.data.request_binding.required_quote_sha256,/^[a-f0-9]{64}$/);
 assert.notEqual(first.data.request_binding.required_quote_sha256,second.data.request_binding.required_quote_sha256);
 assert.equal(JSON.stringify(first.data).includes("Exact primary text."),false,"caller request text is not persisted");
 const disproven=await review({...args,claim:"exact primary text."});
 assert.equal(disproven.data.claim_support_status,"UNKNOWN");
 assert.equal(disproven.data.usable_for_supported_claim,false);
 const incompatible=await review({...args,expected_version:"V1.2.3"});
 assert.equal(incompatible.data.version_applicability_status,"FAIL");
 assert.equal(incompatible.data.usable_for_supported_claim,false);
 const recovered=await review(args);
 assert.deepEqual(recovered,first);
 assert.equal(acquisitions,1);
});

test("mandatory COLLECT_ONLY edition is literal before registry admission; corrected acquisition can be independently verified",async()=>{
 const {createReadOnlyToolRuntime,collectionEvidenceRecords,assertToolResultIntegrity}=require("../control/read-only-tool-runtime.js");
 const conditions=[{condition_id:"c1",class:"CORE",field:"version",operator:"EQ",expected_value:"v1.2.3"}];
 let attempts=0;
 const a=adapter(e=>{e.collection.status="COLLECTED";if(++attempts===1)e.collection.candidates[0].version="V1.2.3";});
 const runtime=createReadOnlyToolRuntime({repo:"fixture",repoPolicy:{assertRepo:p=>p},evidenceSearch:a,authoritySearchMode:"COLLECT_ONLY"});
 const original=runtime.createEvidenceContext({user:JSON.stringify({task:"Acquire the exact v1.2.3 primary source"}),baseEvidenceIds:[],observations:[]});
 const call={role:"researcher",selectedSkillIds:["evidence-first-research"],tool:"authority.search",arguments:{query:"versioned original",conditions},evidenceContext:original};
 await assert.rejects(runtime.execute(call),{code:"EVIDENCE_SEARCH_COLLECTION_CONTRACT"});
 assert.equal(original.records.size,0,"wrong edition must never become registered primary evidence");
 const result=await runtime.execute(call);assert.equal(attempts,2);assert.equal(assertToolResultIntegrity(result),true);
 const [record]=collectionEvidenceRecords(result);assert.equal(record.payload.version,"v1.2.3");
 assert.ok(original.records.has(record.evidence_id));
 const reviewContext=runtime.createEvidenceContext({user:JSON.stringify({task:"Independently verify the exact requested primary edition",evidence:[record]}),baseEvidenceIds:[record.evidence_id],observations:[]});
 const verified=await runtime.execute({role:"local_reviewer",selectedSkillIds:["claim-evidence-review"],tool:"source.verify",arguments:{evidence_id:record.evidence_id,expected_version:"v1.2.3",required_quote:"Exact primary text.",claim:"Exact primary text."},evidenceContext:reviewContext});
 assert.equal(verified.data.version_applicability_status,"VERIFIED");
 assert.equal(verified.data.required_quote_status,"VERIFIED");
 assert.equal(verified.data.request_binding.actor_role,"local_reviewer");
 assert.ok(verified.data.request_binding.task_context_sha256);
 assert.equal(attempts,2,"independent local verification must not reacquire the source");
});

test("required edition comparisons cannot normalize identifiers; optional edition remains contextual",async()=>{
 const core={condition_id:"c1",class:"CORE",field:"text",operator:"CONTAINS",expected_value:"Exact primary text."};
 for(const [version,expected] of [["V1.2.3","v1.2.3"],["v１.2.3","v1.2.3"],["v1.2.3 ","v1.2.3"],[123,"123"]]){
  const a=adapter(e=>{e.collection.candidates[0].version=version;});
  await assert.rejects(a.collect({query:"exact edition",conditions:[core,{condition_id:"c2",class:"REQUIRED_CONTEXT",field:"version",operator:"EQ",expected_value:expected}]}),{code:"EVIDENCE_SEARCH_COLLECTION_CONTRACT"});
 }
 const result=await adapter(e=>{e.collection.candidates[0].version="V1.2.3";}).collect({query:"contextual edition",conditions:[core,{condition_id:"c2",class:"OPTIONAL",field:"version",operator:"EQ",expected_value:"v1.2.3"}]});
 assert.equal(result.official[0].version,"V1.2.3");
 assert.equal(result.evidence_gap,true);
});

test("recovered COLLECT_ONLY receipt cannot label KB_SUPPORTED with no admitted supporting candidate as closed",async()=>{
 const {collectionToolEvidence}=require("../adapters/evidence-search.js"),{makeToolResult,collectionEvidenceRecords,assertToolResultIntegrity,createReadOnlyToolRuntime}=require("../control/read-only-tool-runtime.js");
 const result=await adapter(e=>{e.collection.status="COLLECTED";e.collection.assessment.conditions[0].supporting_candidate_ids=[];}).collect({query:"primary version"});
 assert.equal(result.evidence_gap,true);assert.equal(result.missing_conditions[0].reason,"ADMITTED_SOURCE_BINDING_MISSING");
 const original=collectionToolEvidence(result),tre=makeToolResult("authority.search",original);
 const [child]=collectionEvidenceRecords(tre);assert.equal(child.payload.version,"v1.2.3");
 const runtime=createReadOnlyToolRuntime({repo:"fixture",repoPolicy:{assertRepo:p=>p},authoritySearchMode:"COLLECT_ONLY"}),context=runtime.createEvidenceContext({user:JSON.stringify({task:"Verify exact original evidence",evidence:[child]}),baseEvidenceIds:[child.evidence_id]});
 const verified=await runtime.execute({role:"local_reviewer",selectedSkillIds:["claim-evidence-review"],tool:"source.verify",arguments:{evidence_id:child.evidence_id,expected_source_ref:"kb",expected_version:"v1.2.3",required_quote:"Exact primary text."},evidenceContext:context});
 assert.equal(verified.data.required_quote_status,"VERIFIED");assert.equal(original.evidence_gap,true,"one admitted original is not full condition coverage");
 // Reproduce a coherent old persisted TRE which has the upstream reported
 // status but lacks the adopted support binding. Local digest is valid.
 const stale=makeToolResult("authority.search",{...original,evidence_gap:false,missing_conditions:[]});
 assert.equal(assertToolResultIntegrity(stale),true);
 assert.throws(()=>collectionEvidenceRecords(stale),{code:"EVIDENCE_SEARCH_COLLECTION_CONTRACT"});
 assert.deepEqual(collectionEvidenceRecords(tre),[child]);assert.equal(tre.data.evidence_gap,true);
});
test("recovered general agreement requires actual independent witnesses and exact covered IDs",async()=>{
 const {collectionToolEvidence}=require("../adapters/evidence-search.js"),{makeToolResult,collectionEvidenceRecords,assertToolResultIntegrity}=require("../control/read-only-tool-runtime.js");
 const collected=await adapter(e=>{const c=e.collection,a=c.assessment;c.candidates=[candidate("a","a.example"),candidate("b","b.example")];c.status="COLLECTED";a.accepted_candidate_ids=["a","b"];a.candidate_decisions=["a","b"].map(id=>({candidate_id:id,status:"ACCEPTED_AS_SOURCE",reasons:["INDEPENDENT_GENERAL_AGREEMENT:c1"]}));a.conditions=[{condition_id:"c1",status:"MULTIPLE_SOURCE_AGREEMENT",supporting_candidate_ids:["a","b"],contradicting_candidate_ids:[],registered_kb_candidate_ids:[],general_agreement_candidate_ids:["a","b"],independent_pairs:[["a","b"]]}];}).collect({query:"comparison"});
 const original=collectionToolEvidence(collected);
 assert.equal(original.evidence_gap,false);assert.equal(collectionEvidenceRecords(makeToolResult("authority.search",original)).length,2);
 const missing=structuredClone(original);missing.raw_collection.assessment.conditions[0].supporting_candidate_ids=["a"];
 const sameSite=structuredClone(original);sameSite.raw_collection.candidates[1].canonical_locator.url="https://a.example/other";sameSite.official[1].url="https://a.example/other";
 for(const stale of [missing,sameSite]){
  const tre=makeToolResult("authority.search",stale);assert.equal(assertToolResultIntegrity(tre),true);assert.throws(()=>collectionEvidenceRecords(tre),{code:"EVIDENCE_SEARCH_COLLECTION_CONTRACT"});
 }
});

function recoveryAcquisition(collected){return {official:collected.official,evidenceGap:collected.evidence_gap,evidenceStatus:"COLLECTION_COMPLETE",collection:collected};}
async function replayAcquisition(actual,{conditions=null,collectionQuery}={}){
 const {acquireGraphExternalEvidence}=require("../workflow.js");
 const original=structuredClone(actual),stored={binding:"bound-graph-task",acquisition:actual};
 const observed=await acquireGraphExternalEvidence({binding:stored.binding,load:()=>stored,save:async()=>assert.fail("no history rewrite"),acquire:async()=>assert.fail("no blind reacquisition"),collectionConditions:conditions,collectionQuery});
 assert.deepEqual(actual,original);return observed;
}
test("historical B3 recovery repairs false closed witness without changing prior evidence or saved receipt",async()=>{
 const c=await adapter(e=>{e.collection.status="COLLECTED";e.collection.assessment.conditions[0].supporting_candidate_ids=[];}).collect({query:"primary version"});
 const stale=recoveryAcquisition(c);stale.evidenceGap=false;stale.collection.evidence_gap=false;stale.collection.missing_conditions=[];
 const observed=await replayAcquisition(stale);
 assert.equal(observed.evidenceGap,true);assert.equal(observed.collection.evidence_gap,true);
 assert.deepEqual(observed.official,c.official);assert.equal(observed.collection.missing_conditions[0].reason,"ADMITTED_SOURCE_BINDING_MISSING");
});
test("historical B3 recovery rejects forged outer official or forged inner source projection",async()=>{
 const c=await adapter(e=>{e.collection.status="COLLECTED";}).collect({query:"primary version"});
 for(const variant of ["outer","inner","both"]){
  const actual=structuredClone(recoveryAcquisition(c));
  if(variant!=="inner")actual.official=[{...actual.official[0],excerpt:"forged"}];
  if(variant!=="outer")actual.collection.official=[{...actual.collection.official[0],excerpt:"forged"}];
  // Both projected copies forged still cannot match the preserved raw candidate.
  await assert.rejects(replayAcquisition(actual),{code:"EVIDENCE_SEARCH_COLLECTION_CONTRACT"});
 }
});
test("historical B3 recovery preserves supported originals, explicit removed condition, and old partial state",async()=>{
 const conditions=[{condition_id:"c1",class:"CORE",field:"text",operator:"CONTAINS",expected_value:"Exact primary text."},{condition_id:"c2",class:"CORE",field:"text",operator:"CONTAINS",expected_value:"additional condition"}];
 const c=await adapter(e=>{e.collection.status="COLLECTED";}).collect({query:"primary version",conditions});
 const stale=recoveryAcquisition(c);stale.evidenceGap=false;stale.collection.evidence_gap=false;stale.collection.missing_conditions=[];
 const observed=await replayAcquisition(stale,{conditions});assert.equal(observed.evidenceGap,true);assert.deepEqual(observed.collection.missing_conditions,[{condition_id:"c2",status:"NO_MATCH"}]);
 const good=recoveryAcquisition(await adapter(e=>{e.collection.status="COLLECTED";}).collect({query:"primary version"}));
 assert.deepEqual(await replayAcquisition(good),good);
 const priorPartial=structuredClone(good);priorPartial.evidenceGap=true;priorPartial.collection.evidence_gap=true;
 assert.equal((await replayAcquisition(priorPartial)).evidenceGap,true);
});
test("historical B3 recovery rejects missing raw collection and same-domain substituted agreement witness",async()=>{
 const c=await adapter(e=>{const c=e.collection,a=c.assessment;c.candidates=[candidate("a","a.example"),candidate("b","b.example")];c.status="COLLECTED";a.accepted_candidate_ids=["a","b"];a.candidate_decisions=["a","b"].map(id=>({candidate_id:id,status:"ACCEPTED_AS_SOURCE",reasons:["INDEPENDENT_GENERAL_AGREEMENT:c1"]}));a.conditions=[{condition_id:"c1",status:"MULTIPLE_SOURCE_AGREEMENT",supporting_candidate_ids:["a","b"],contradicting_candidate_ids:[],registered_kb_candidate_ids:[],general_agreement_candidate_ids:["a","b"],independent_pairs:[["a","b"]]}];}).collect({query:"comparison"});
 const broken=structuredClone(recoveryAcquisition(c));broken.collection.collection.candidates[1].canonical_locator.url="https://a.example/other";broken.collection.official[1].url="https://a.example/other";broken.official[1].url="https://a.example/other";
 await assert.rejects(replayAcquisition(broken),{code:"EVIDENCE_SEARCH_COLLECTION_CONTRACT"});
 const missing=structuredClone(recoveryAcquisition(c));delete missing.collection;
 await assert.rejects(replayAcquisition(missing),{code:"EVIDENCE_SEARCH_COLLECTION_CONTRACT"});
});

test("historical B3 recovery honors real durable WorkGraph acquisition receipt, same Run and no replay",async t=>{
 const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
 const {RunAuthority}=require("../run-authority.js"),{DurableWriterLock}=require("../../orchestrator/durable-writer-lock.js"),{DurableFileIO}=require("../../orchestrator/durable-file-io.js");
 const {makeDurableWorkflowStage,loadDurableWorkflowStage}=require("../control/durable-workflow-stage.js"),{contentHash}=require("../../orchestrator/durable-contracts.js"),{acquireGraphExternalEvidence}=require("../workflow.js");
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"historical-b3-workgraph-"));
 const lock=DurableWriterLock.acquire({root:path.join(root,"durable")});
 t.after(()=>{lock.close();fs.rmSync(root,{recursive:true,force:true});});
 const io=new DurableFileIO({writerLock:lock}),authority=new RunAuthority({runtimeRoot:root,durableIo:io});
 const run=authority.start({rawRequest:"primary version",repo:root,projectId:"fixture"});await authority.initializeDurable(run);
 const runId=run.run_id,key="graph_external_"+contentHash("research").slice(0,32),binding=contentHash({graphBinding:"fixture",task:{task_id:"research"},dependencies:[]});
 const c=await adapter(e=>{e.coverage=null;e.collection.status="COLLECTED";e.collection.assessment.conditions[0].supporting_candidate_ids=[];}).collect({query:"primary version"});
 const historical=recoveryAcquisition(c);historical.evidenceGap=false;historical.collection.evidence_gap=false;historical.collection.missing_conditions=[];
 const made=makeDurableWorkflowStage({runId,key,payload:{binding,acquisition:historical}});
 await authority.commitDurable({runId,manifestPatch:{workflow_input_refs:{[key]:made.path}},expectedInputRef:{index:key,ref:null},immutableRecords:[{path:made.path,record:made.record}]});
 const pre=authority.loadDurable(runId),prior=authority.readDurableRecord(made.path);
 const reopened=new RunAuthority({runtimeRoot:root,durableIo:io});
 let reads=0;
 const replay=()=>acquireGraphExternalEvidence({binding,load:()=>{reads++;return loadDurableWorkflowStage({authority:reopened,recordPath:reopened.loadDurable(runId).manifest.workflow_input_refs[key],expectedKey:key}).payload;},save:async()=>assert.fail("no history rewrite"),acquire:async()=>assert.fail("no blind reacquisition")});
 const result=await replay();assert.equal(result.evidenceGap,true);assert.equal(result.collection.evidence_gap,true);assert.deepEqual(result.official,c.official);
 assert.deepEqual(await replay(),result);assert.equal(reads,2);
 assert.deepEqual(reopened.readDurableRecord(made.path),prior);assert.equal(reopened.loadDurable(runId).state.generation,pre.state.generation);
 assert.equal(reopened.loadDurable(runId).manifest.workflow_input_refs[key],made.path);
});

test("final B3 recovery preserves exact local requested edition and rejects stale or missing edition binding",async()=>{
 const {buildStructuredEvidenceQuery}=require("../adapters/evidence-search.js");
 const query=buildStructuredEvidenceQuery({rawRequest:"Find exact primary version v1.2.3"});
 const c=await adapter(e=>{e.collection.status="COLLECTED";}).collect(query);
 assert.equal(c.official[0].source_assessment.local_required_edition,"v1.2.3");
 const valid=recoveryAcquisition(c);assert.deepEqual(await replayAcquisition(valid,{collectionQuery:query,conditions:query.conditions}),valid);
 const stale=structuredClone(valid);delete stale.official[0].source_assessment.local_required_edition;delete stale.collection.official[0].source_assessment.local_required_edition;
 await assert.rejects(replayAcquisition(stale,{collectionQuery:query,conditions:query.conditions}),{code:"EVIDENCE_SEARCH_COLLECTION_CONTRACT"});
 const other=buildStructuredEvidenceQuery({rawRequest:"Find exact primary version v1.2.4"});
 await assert.rejects(replayAcquisition(valid,{collectionQuery:other,conditions:other.conditions}),{code:"EVIDENCE_SEARCH_COLLECTION_CONTRACT"});
});
