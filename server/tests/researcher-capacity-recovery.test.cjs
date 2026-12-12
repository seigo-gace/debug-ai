"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {makeResearcherContinuationInvoke:baseResearcherContinuationInvoke}=require("../control/role-work-item/adapters/researcher-work-item-adapter.js");
const {attachDefaultRequirementCoverage}=require("./helpers/researcher-default-coverage.cjs");
const stepPolicy=p=>p.system+"\n"+String(JSON.parse(p.user).step_policy??"");
function makeResearcherContinuationInvoke(fn,ids,{ledgerFeedbackHandler=false}={}){
  return baseResearcherContinuationInvoke(async p=>{
    const data=JSON.parse(p.user);
    let out;
    if(data.runtime_requirement_ledger_feedback&&data.final_synthesis_candidate){
      if(ledgerFeedbackHandler)out=await fn(p);
      else{
        const c=data.final_synthesis_candidate;
        out={status:"COMPLETE",result:attachDefaultRequirementCoverage({...c,answer:c.answer+"\nledger correction",research_status:"INSUFFICIENT_EVIDENCE"},data.original_requirement)};
      }
      if(ledgerFeedbackHandler&&out?.status==="COMPLETE"&&!out.result?.requirement_item_coverage?.length){
        const c=data.final_synthesis_candidate;
        out={status:"COMPLETE",result:attachDefaultRequirementCoverage({...c,answer:c.answer+"\nledger correction",research_status:"INSUFFICIENT_EVIDENCE"},data.original_requirement)};
      }
    }else out=await fn(p);
    if(!p.researchRequirementItemIds?.length)return out;
    const req=data.original_requirement;
    const patch=raw=>attachDefaultRequirementCoverage(raw,req);
    if(out?.status==="COMPLETE"&&out.result)out.result=patch(out.result);
    if(out?.status==="CONTINUE"&&out.progress?.completed_result)out.progress.completed_result=patch(out.progress.completed_result);
    return out;
  },ids);
}
const {makeToolResult}=require("../control/read-only-tool-runtime.js");
const {stableStringify}=require("../control/evidence-registry.js");
const result=(answer,refs=[])=>({research_status:"INSUFFICIENT_EVIDENCE",answer,evidence_refs:refs,rejected_source_refs:[],contradictions:[],bound_version:null});
function fixture(){
  const r=makeToolResult("source.read",{path:"src/a.js",content:"first exact source "+("x".repeat(12000))+" last exact source",sha256:"a".repeat(64),truncated:false});
  const task={original_system:"Preserve sources and versions",original_user:JSON.stringify({task:"Compare exact sources",evidence_gap:true,localEvidence:[]}),completed_tool_observations:[{round:0,results:[{request:{tool:"source.read"},result:r}]}],registered_tool_evidence:[]};
  return {r,ids:[r.evidence_id],prompt:{user:JSON.stringify({task,registered_evidence:[]}),system:"existing"}};
}
test("Researcher capacity recovery visits every saved observation range and synthesizes only after all pages",async()=>{
  const {r,ids,prompt}=fixture(),seen=[],original=stableStringify({round:0,request:{tool:"source.read"},result:r});
  let refused=false,step=0,synthesis=0,progress={};
  const invoke=makeResearcherContinuationInvoke(async p=>{
    const data=JSON.parse(p.user);assert.equal(data.original_requirement.task,"Compare exact sources");
    if(data.evidence_pages){
      if(!refused){refused=true;throw Object.assign(Error("capacity"),{code:"AI_CORE_OUTPUT_TRUNCATED"});}
      seen.push(...data.evidence_pages);
      return {status:"COMPLETE",result:result("page "+seen.length,ids)};
    }
    synthesis++;return {status:"COMPLETE",result:result("whole task still insufficient",ids)};
  },ids);
  let out;
  do{out=await invoke(prompt,{previousProgress:progress});progress=out.progress;assert.ok(++step<50);}while(out.status==="CONTINUE");
  assert.equal(out.status,"COMPLETE");assert.equal(out.result.answer,"whole task still insufficient");assert.equal(synthesis,1);
  const pages=seen.filter(p=>p.kind==="tool_observation");
  assert.equal(pages[0].offset_chars,0);assert.equal(pages.at(-1).end_offset_chars,original.length);
  assert.equal(pages.map(x=>x.content).join(""),original);
  for(let i=1;i<pages.length;i++)assert.equal(pages[i].offset_chars,pages[i-1].end_offset_chars);
});
test("Researcher recovery rejects tampered source and unrelated registered evidence before inference",async()=>{
  const {r,ids,prompt}=fixture(),raw=JSON.parse(prompt.user);
  const invoke=makeResearcherContinuationInvoke(async()=>assert.fail("must not infer"),ids);
  raw.task.completed_tool_observations[0].results[0].result.data.content="tampered";
  await assert.rejects(invoke({...prompt,user:JSON.stringify(raw)},{previousProgress:{}}),/TOOL_RESULT_HASH_MISMATCH/);
  await assert.rejects(makeResearcherContinuationInvoke(async()=>assert.fail("must not infer"),[])(prompt,{previousProgress:{}}),/RESEARCH_RECOVERY_EVIDENCE_NOT_ADMITTED/);
});
test("Researcher recovery binds its saved cursor to the exact original input",async()=>{
  const {ids,prompt}=fixture(),invoke=makeResearcherContinuationInvoke(async()=>({status:"COMPLETE",result:result("page",ids)}),ids);
  const first=await invoke(prompt,{previousProgress:{}});assert.equal(first.status,"CONTINUE");
  const raw=JSON.parse(prompt.user);raw.task.original_user=JSON.stringify({task:"different"});
  await assert.rejects(invoke({...prompt,user:JSON.stringify(raw)},{previousProgress:first.progress}),/RESEARCH_RECOVERY_CHECKPOINT_INVALID/);
});

function sourceFixture(){
 const mk=(name)=>makeToolResult("authority.github.read",{path:name,source_ref:"https://github.com/example/project/blob/rev/"+name,version:"v1",revision:"rev",excerpt:"actual text for "+name,retrieval_status:"VERIFIED_BLOB"});
 const a=mk("guide.md"),b=mk("LICENSE"),c=mk("unrelated.md");
 const {verifySourceBoundary}=require("../control/source-verifier.js");
 const verify=r=>makeToolResult("source.verify",verifySourceBoundary({evidenceId:r.evidence_id,sourceType:"TOOL_RESULT:authority.github.read",sourceRef:r.data.source_ref,payload:r.data,integrityDigest:r.integrity.result_sha256,args:{expected_source_ref:r.data.source_ref,expected_version:r.data.version,required_quote:r.data.excerpt}}));
 const rows=[a,b,c,verify(a),verify(b),verify(c)],ids=rows.map(r=>r.evidence_id);
 const task={original_system:"Preserve all material evidence",original_user:JSON.stringify({task:"Compare use, version and license; cite primary-source URLs."}),completed_tool_observations:[{round:0,results:rows.map(r=>({request:{tool:r.tool},result:r}))}],registered_tool_evidence:[]};
 return {a,b,c,ids,prompt:{system:"existing",user:JSON.stringify({task,registered_evidence:[]})}};
}
const withQuote=(answer,source)=>answer+"\nSource quote: "+JSON.stringify(source.data.excerpt);
const supported=(answer,refs,rejected=[])=>({research_status:"SUPPORTED",answer,evidence_refs:refs,rejected_source_refs:rejected,contradictions:[],bound_version:"v1"});
test("Researcher repairs omitted verified primary source using saved excerpt and preserves admitted citations",async()=>{
 const {a,b,c,ids,prompt}=sourceFixture();let repairs=[],progress={},out,steps=0;
 const invoke=makeResearcherContinuationInvoke(async p=>{
  const x=JSON.parse(p.user);
  if(x.evidence_pages)return {status:"COMPLETE",result:result("page",[])};
  if(x.unaccounted_source){
   repairs.push(x.unaccounted_source.evidence_id);
   assert.ok(!x.evidence_pages);
   if(x.unaccounted_source.evidence_id===b.evidence_id){
    assert.equal(x.unaccounted_source.excerpt,b.data.excerpt);
    assert.deepEqual(x.original_requirement,{license_clauses:["version and license"]});
    assert.equal(x.verified_primary_sources,undefined);assert.equal(x.prior_source_dispositions,undefined);
    assert.match(stepPolicy(p),/RESEARCH_LICENSE_SOURCE_ASSESSMENT/);
    return {status:"COMPLETE",result:supported(withQuote("License findings",b),[b.evidence_id])};
   }
   assert.equal(x.verified_primary_sources.length,3);
   return {status:"COMPLETE",result:supported("Guide and license findings. Unrelated document does not address the requirement.",[a.evidence_id,b.evidence_id],[c.evidence_id])};
  }
  assert.ok(x.verified_primary_sources.every(s=>s.source_ref.startsWith("https://")));
  return {status:"COMPLETE",result:supported("Guide finding",[a.evidence_id])};
 },ids);
 do{out=await invoke(prompt,{previousProgress:progress});progress=out.progress;assert.ok(++steps<30);}while(out.status==="CONTINUE");
 assert.equal(out.status,"COMPLETE");assert.deepEqual(repairs,[b.evidence_id,c.evidence_id]);
 assert.deepEqual(out.result.evidence_refs,[a.evidence_id,b.evidence_id]);assert.deepEqual(out.result.rejected_source_refs,[c.evidence_id]);
 assert.ok(out.result.answer.includes(a.data.source_ref));assert.ok(out.result.answer.includes(b.data.source_ref));assert.ok(!out.result.answer.includes(c.data.source_ref));
});
test("Researcher source repair cannot silently replace a previously accounted source",async()=>{
 const {a,b,c,ids,prompt}=sourceFixture();let progress={},out;
 const invoke=makeResearcherContinuationInvoke(async p=>{
  const x=JSON.parse(p.user);
  return {status:"COMPLETE",result:x.evidence_pages?result("page",[]):x.unaccounted_source?supported(withQuote("license only",b),[b.evidence_id]):supported("guide",[a.evidence_id],[c.evidence_id])};
 },ids);
 for(let i=0;i<20;i++){out=await invoke(prompt,{previousProgress:progress});progress=out.progress;if(progress?.research_recovery?.source_repair)break;}
 assert.equal(progress.research_recovery.source_repair.target,b.evidence_id);
 const repaired=await invoke(prompt,{previousProgress:progress});
 assert.equal(repaired.status,"COMPLETE");assert.deepEqual(repaired.result.evidence_refs,[a.evidence_id,b.evidence_id]);
 assert.deepEqual(repaired.result.rejected_source_refs,[c.evidence_id]);
 assert.ok(repaired.result.answer.includes("guide"));assert.ok(repaired.result.answer.includes("license only"));
});
test("Researcher preserves an honest insufficient final answer without upgrading or replaying sources",async()=>{
 const {a,b,c,ids,prompt}=sourceFixture();let progress={},out,steps=0;
 const seq=[];
 const invoke=makeResearcherContinuationInvoke(async p=>{
  const x=JSON.parse(p.user);
  if(x.evidence_pages){seq.push("page");return {status:"COMPLETE",result:result("page",[])};}
  if(x.unaccounted_source){
   seq.push("repair:"+x.unaccounted_source.evidence_id);
   if(x.unaccounted_source.evidence_id===b.evidence_id)return {status:"COMPLETE",result:{...result("license excerpt does not answer the requirement",[]),rejected_source_refs:[b.evidence_id]}};
   assert.equal(x.unaccounted_source.evidence_id,c.evidence_id);
   return {status:"COMPLETE",result:supported("unrelated document rejected",[],[c.evidence_id])};
  }
  if(x.source_supported||x.prior_status)assert.fail("must not reconcile");
  seq.push("synthesis");
  return {status:"COMPLETE",result:result("insufficient",[a.evidence_id])};
 },ids);
 do{out=await invoke(prompt,{previousProgress:progress});progress=out.progress;assert.ok(++steps<40);}while(out.status==="CONTINUE");
 assert.equal(out.status,"COMPLETE");
 assert.equal(out.result.research_status,"INSUFFICIENT_EVIDENCE");
 assert.ok(out.result.answer.includes(a.data.source_ref));
 assert.deepEqual(seq.filter(x=>x.startsWith("repair")),["repair:"+b.evidence_id,"repair:"+c.evidence_id]);
 assert.equal(seq.filter(x=>x==="reconcile").length,0);
 assert.equal(seq.indexOf("synthesis"),seq.lastIndexOf("synthesis"));
});
test("insufficient final synthesis with unaccounted primaries repairs then reconciles to supported",async()=>{
 const mk=(name,excerpt)=>makeToolResult("authority.github.read",{path:name,source_ref:"https://github.com/nodejs/node/blob/v24/"+name,version:"v24.20.0",revision:"rev",excerpt,retrieval_status:"VERIFIED_BLOB"});
 const testMd=mk("doc/api/test.md","## Filtering tests by name\n--test-name-pattern supports regex including nested suites");
 const lic=mk("LICENSE","Permission is hereby granted, free of charge, to any person obtaining a copy\nTHE SOFTWARE IS PROVIDED \"AS IS\", WITHOUT WARRANTY OF ANY KIND");
 const cliMd=mk("doc/api/cli.md","unrelated cli overview");
 const {verifySourceBoundary}=require("../control/source-verifier.js");
 const verify=r=>makeToolResult("source.verify",verifySourceBoundary({evidenceId:r.evidence_id,sourceType:"TOOL_RESULT:authority.github.read",sourceRef:r.data.source_ref,payload:r.data,integrityDigest:r.integrity.result_sha256,args:{expected_source_ref:r.data.source_ref,expected_version:r.data.version,required_quote:r.data.excerpt}}));
 const rows=[testMd,lic,cliMd,verify(testMd),verify(lic),verify(cliMd)],ids=rows.map(r=>r.evidence_id);
 const task={original_system:"sys",original_user:JSON.stringify({task:"filtering, license and docs"}) ,completed_tool_observations:[{round:0,results:rows.map(r=>({request:{tool:r.tool},result:r}))}],registered_tool_evidence:[]};
 const prompt={system:"existing",user:JSON.stringify({task,registered_evidence:[]})};
 let pages=0,repairs=0,reconcile=0;
 const finalPartition={...supported("Primary guide and license support the requirement.",[testMd.evidence_id,lic.evidence_id],[cliMd.evidence_id]),requirement_item_coverage:[
  {item_id:"req-0",disposition:"supported",evidence_refs:[testMd.evidence_id]},
  {item_id:"req-1",disposition:"supported",evidence_refs:[lic.evidence_id]},
 ]};
 const invoke=makeResearcherContinuationInvoke(async p=>{
  const x=JSON.parse(p.user);
  if(x.evidence_pages){
   pages++;
   if(pages===1)return {status:"COMPLETE",result:supported("Page-local support for --test-name-pattern",[testMd.evidence_id])};
   return {status:"COMPLETE",result:result("local test inventory does not establish whole-task support",[])};
  }
  if(x.unaccounted_source){
   repairs++;
   if(x.unaccounted_source.evidence_id===testMd.evidence_id)return {status:"COMPLETE",result:supported(withQuote("Official test guide documents --test-name-pattern",testMd),[testMd.evidence_id])};
   if(x.unaccounted_source.document_kind==="LICENSE")return {status:"COMPLETE",result:{...supported(withQuote("MIT-style grant in license",lic),[lic.evidence_id]),source_quote_lines:["L1"]}};
   return {status:"COMPLETE",result:supported("CLI page does not address filtering requirement",[],[cliMd.evidence_id])};
  }
  if(x.source_supported){
   reconcile++;
   assert.equal(x.prior_status,"INSUFFICIENT_EVIDENCE");
   assert.ok(x.source_supported.some(row=>row.id===testMd.evidence_id));
   assert.match(stepPolicy(p),/page-local or search-diagnostic absence is not counter-evidence/i);
   return {status:"COMPLETE",result:finalPartition};
  }
  return {status:"COMPLETE",result:result("whole task still insufficient",[])};
 },ids);
 let progress={},out,steps=0;
 do{out=await invoke(prompt,{previousProgress:progress});progress=out.progress;assert.ok(++steps<50);}while(out.status==="CONTINUE");
 assert.equal(pages,2);assert.equal(repairs,3);assert.equal(reconcile,1);
 assert.equal(out.status,"COMPLETE");assert.equal(out.result.research_status,"SUPPORTED");
 assert.deepEqual(out.result.evidence_refs,finalPartition.evidence_refs);
 assert.deepEqual(out.result.rejected_source_refs,finalPartition.rejected_source_refs);
});
test("insufficient-entry reconciliation rejects an invalid evidence partition",async()=>{
 const mk=(name,excerpt)=>makeToolResult("authority.github.read",{path:name,source_ref:"https://github.com/nodejs/node/blob/v24/"+name,version:"v1",revision:"rev",excerpt,retrieval_status:"VERIFIED_BLOB"});
 const testMd=mk("doc/api/test.md","## Filtering\n--test-name-pattern");
 const lic=mk("LICENSE","Permission is hereby granted, free of charge, to any person obtaining a copy");
 const {verifySourceBoundary}=require("../control/source-verifier.js");
 const verify=r=>makeToolResult("source.verify",verifySourceBoundary({evidenceId:r.evidence_id,sourceType:"TOOL_RESULT:authority.github.read",sourceRef:r.data.source_ref,payload:r.data,integrityDigest:r.integrity.result_sha256,args:{expected_source_ref:r.data.source_ref,expected_version:r.data.version,required_quote:r.data.excerpt}}));
 const rows=[testMd,lic,verify(testMd),verify(lic)],ids=rows.map(r=>r.evidence_id);
 const task={original_system:"sys",original_user:JSON.stringify({task:"filtering and license"}) ,completed_tool_observations:[{round:0,results:rows.map(r=>({request:{tool:r.tool},result:r}))}],registered_tool_evidence:[]};
 const prompt={system:"existing",user:JSON.stringify({task,registered_evidence:[]})};
 let pages=0;
 const invoke=makeResearcherContinuationInvoke(async p=>{
  const x=JSON.parse(p.user);
  if(x.evidence_pages){pages++;return {status:"COMPLETE",result:pages===1?supported("page guide",[testMd.evidence_id]):result("page gap",[])};}
  if(x.unaccounted_source){
   if(x.unaccounted_source.evidence_id===testMd.evidence_id)return {status:"COMPLETE",result:supported(withQuote("guide pattern",testMd),[testMd.evidence_id])};
   return {status:"COMPLETE",result:{...supported(withQuote("license grant",lic),[lic.evidence_id]),source_quote_lines:["L1"]}};
  }
  if(x.source_supported)return {status:"COMPLETE",result:supported("moved partition",[lic.evidence_id],[testMd.evidence_id])};
  return {status:"COMPLETE",result:result("insufficient whole task",[])};
 },ids);
 let progress={},mid;
 for(let i=0;i<50;i++){mid=await invoke(prompt,{previousProgress:progress});progress=mid.progress;if(mid.status!=="CONTINUE")break;if(progress?.research_recovery?.source_repair?.reconcile)break;}
 assert.equal(mid.status,"CONTINUE");assert.ok(progress.research_recovery.source_repair.reconcile);
 assert.equal(progress.research_recovery.source_repair.reconcile.prior_status,"INSUFFICIENT_EVIDENCE");
 await assert.rejects(invoke(prompt,{previousProgress:progress}),/RESEARCH_RECOVERY_RECONCILIATION_INVALID/);
});

test("a completed prior measurement can compare omitted primary sources without page replay",async()=>{
 const {a,b,c,ids,prompt}=sourceFixture();
 const {beginResearcherSourceCoverageRepair}=require("../control/role-work-item/adapters/researcher-work-item-adapter.js");
 const prior=supported("guide only",[a.evidence_id],[c.evidence_id]);
 const progress=beginResearcherSourceCoverageRepair(prompt,ids,prior);let calls=0;
 const invoke=makeResearcherContinuationInvoke(async p=>{
  calls++;const x=JSON.parse(p.user);assert.equal(x.evidence_pages,undefined);
  assert.equal(x.unaccounted_source.evidence_id,b.evidence_id);assert.equal(x.prior_synthesis,undefined);assert.equal(x.prior_source_dispositions,undefined);assert.deepEqual(x.original_requirement,{license_clauses:["version and license"]});
  return {status:"COMPLETE",result:supported(withQuote("Guide and license conclusions. Unrelated source is outside scope.",b),[a.evidence_id,b.evidence_id],[c.evidence_id])};
 },ids);
 const out=await invoke(prompt,{previousProgress:progress});assert.equal(calls,1);assert.equal(out.status,"COMPLETE");
 assert.ok(out.result.answer.includes(b.data.source_ref));assert.throws(()=>beginResearcherSourceCoverageRepair(prompt,ids,out.result),/NO_OMITTED_PRIMARY_SOURCE/);
});

test("Researcher focused repair fails closed if target omitted or earlier source disposition conflicts",async()=>{
 const {a,b,c,ids,prompt}=sourceFixture();
 const {beginResearcherSourceCoverageRepair}=require("../control/role-work-item/adapters/researcher-work-item-adapter.js");
 const progress=beginResearcherSourceCoverageRepair(prompt,ids,supported("guide",[a.evidence_id],[c.evidence_id]));
 for(const [answer,pattern] of [[supported("missing license",[a.evidence_id]),/SOURCE_COVERAGE_INCOMPLETE/],[supported("changed disposition",[b.evidence_id,c.evidence_id]),/SOURCE_DISPOSITION_CONFLICT/]]){
  await assert.rejects(makeResearcherContinuationInvoke(async()=>({status:"COMPLETE",result:answer}),ids)(prompt,{previousProgress:progress}),pattern);
 }
});

test("Researcher source repair keeps validated CONTINUE findings when final step does not repeat them",async()=>{
 const {a,b,c,ids,prompt}=sourceFixture();
 const {beginResearcherSourceCoverageRepair}=require("../control/role-work-item/adapters/researcher-work-item-adapter.js");
 const previous=beginResearcherSourceCoverageRepair(prompt,ids,supported("guide",[a.evidence_id],[c.evidence_id]));
 let calls=0;
 const invoke=makeResearcherContinuationInvoke(async p=>{
  const x=JSON.parse(p.user);assert.equal(x.unaccounted_source.evidence_id,b.evidence_id);assert.equal(x.evidence_pages,undefined);
  if(++calls===1)return {status:"CONTINUE",progress:{completed_result:supported(withQuote("license terms",b),[b.evidence_id])}};
  assert.equal(x.completed_source_findings[0].answer,withQuote("license terms",b));
  return {status:"COMPLETE",result:supported("license applicability comparison",[a.evidence_id])};
 },ids);
 const first=await invoke(prompt,{previousProgress:previous});assert.equal(first.status,"CONTINUE");
 const out=await invoke(prompt,{previousProgress:JSON.parse(JSON.stringify(first.progress))});
 assert.equal(out.status,"COMPLETE");assert.deepEqual(out.result.evidence_refs,[a.evidence_id,b.evidence_id]);
 assert.ok(out.result.answer.includes("license terms"));assert.ok(out.result.answer.includes("license applicability comparison"));
 const bad=makeResearcherContinuationInvoke(async()=>({status:"COMPLETE",result:supported("changed source disposition",[a.evidence_id],[b.evidence_id])}),ids);
 await assert.rejects(bad(prompt,{previousProgress:first.progress}),/SOURCE_DISPOSITION_CONFLICT/);
});

test("Researcher source repair cannot relabel an earlier finding as a new source analysis",async()=>{
 const {a,b,c,ids,prompt}=sourceFixture();
 const {beginResearcherSourceCoverageRepair}=require("../control/role-work-item/adapters/researcher-work-item-adapter.js");
 const previous=beginResearcherSourceCoverageRepair(prompt,ids,supported("guide only",[a.evidence_id],[c.evidence_id]));
 const invoke=makeResearcherContinuationInvoke(async p=>{
  const x=JSON.parse(p.user);assert.equal(x.prior_synthesis,undefined);assert.equal(x.unaccounted_source.excerpt,b.data.excerpt);
  return {status:"COMPLETE",result:supported("guide  only",[b.evidence_id])};
 },ids);
 await assert.rejects(invoke(prompt,{previousProgress:previous}),/NO_SEMANTIC_PROGRESS/);
});

test("Researcher rejects an unsupported CLI flag attributed to an admitted license and corrects only that source",async()=>{
 const {a,b,c,ids,prompt}=sourceFixture(),{beginResearcherSourceCoverageRepair}=require("../control/role-work-item/adapters/researcher-work-item-adapter.js");
 const previous=beginResearcherSourceCoverageRepair(prompt,ids,supported("verified guide",[a.evidence_id],[c.evidence_id]));
 let calls=0;const invoke=makeResearcherContinuationInvoke(async p=>{
  const x=JSON.parse(p.user);assert.equal(x.unaccounted_source.evidence_id,b.evidence_id);
  if(++calls===1)return {status:"COMPLETE",result:supported(withQuote("Use --grep",b),[b.evidence_id])};
  assert.deepEqual(x.source_proof_diagnostic,{code:"RESEARCH_RECOVERY_SOURCE_OPTION_UNSUPPORTED",target_document_kind:"LICENSE",options_absent_from_target_excerpt:["--grep"]});
  assert.match(stepPolicy(p),/Do not mention, even negatively, any command-line option listed/);
  return {status:"COMPLETE",result:supported(withQuote("The supplied license excerpt is distinct from the command guide.",b),[b.evidence_id])};
 },ids);
 const out=await invoke(prompt,{previousProgress:previous});assert.equal(calls,2);assert.equal(out.status,"COMPLETE");assert.ok(!out.result.answer.includes("--grep"));
 const refused=makeResearcherContinuationInvoke(async()=>({status:"COMPLETE",result:supported('Source quote: "invented license text"',[b.evidence_id])}),ids);
 await assert.rejects(refused(prompt,{previousProgress:previous}),/RESEARCH_RECOVERY_SOURCE_QUOTE_UNSUPPORTED/);
});

test("Researcher deterministically renders a selected original quote line without model transcription",async()=>{
 const {a,b,c,ids,prompt}=sourceFixture(),{beginResearcherSourceCoverageRepair}=require("../control/role-work-item/adapters/researcher-work-item-adapter.js");
 const previous=beginResearcherSourceCoverageRepair(prompt,ids,supported("guide",[a.evidence_id],[c.evidence_id]));
 let calls=0;const invoke=makeResearcherContinuationInvoke(async p=>{
  calls++;const x=JSON.parse(p.user);assert.deepEqual(x.quote_line_indices,[1]);assert.equal(x.unaccounted_source.evidence_id,b.evidence_id);
  return {status:"COMPLETE",result:supported("The license source has distinct scope.\nSource quote line: 1",[b.evidence_id])};
 },ids);
 const out=await invoke(prompt,{previousProgress:previous});assert.equal(calls,1);assert.equal(out.status,"COMPLETE");assert.ok(out.result.answer.includes("Source quote: "+JSON.stringify(b.data.excerpt)));
 const refused=makeResearcherContinuationInvoke(async()=>({status:"COMPLETE",result:supported("Source quote line: 99",[b.evidence_id])}),ids);
 await assert.rejects(refused(prompt,{previousProgress:previous}),/RESEARCH_RECOVERY_SOURCE_QUOTE_UNSUPPORTED/);
});

test("structured quote selection is rendered from admitted source and never persists as model text",async()=>{
 const {a,b,c,ids,prompt}=sourceFixture(),{beginResearcherSourceCoverageRepair}=require("../control/role-work-item/adapters/researcher-work-item-adapter.js");
 const previous=beginResearcherSourceCoverageRepair(prompt,ids,supported("guide",[a.evidence_id],[c.evidence_id]));
 const invoke=makeResearcherContinuationInvoke(async p=>{assert.deepEqual(p.researchQuoteLineIndices,[1]);return {status:"COMPLETE",result:{...supported("The license is distinct.",[b.evidence_id]),source_quote_lines:["L1"]}};},ids);
 const out=await invoke(prompt,{previousProgress:previous});assert.equal(out.status,"COMPLETE");assert.ok(out.result.answer.includes("Source quote: "+JSON.stringify(b.data.excerpt)));assert.equal(out.result.source_quote_lines,undefined);
 const invalid=makeResearcherContinuationInvoke(async()=>({status:"COMPLETE",result:{...supported("license",[b.evidence_id]),source_quote_lines:["L999"]}}),ids);await assert.rejects(invalid(prompt,{previousProgress:previous}),/RESEARCH_RECOVERY_SOURCE_QUOTE_UNSUPPORTED/);
});

test("Researcher preserves a source-local insufficiency and still evaluates independent remaining primary sources",async()=>{
 const {a,b,c,ids,prompt}=sourceFixture(),{beginResearcherSourceCoverageRepair}=require("../control/role-work-item/adapters/researcher-work-item-adapter.js");
 const previous=beginResearcherSourceCoverageRepair(prompt,ids,supported("Guide has direct support",[a.evidence_id]));
 const seen=[];
 const invoke=makeResearcherContinuationInvoke(async p=>{
  const x=JSON.parse(p.user);assert.equal(x.evidence_pages,undefined);seen.push(x.unaccounted_source.evidence_id);
  if(seen.length===1)return {status:"COMPLETE",result:result("The target does not resolve its material license question",[])};
  assert.deepEqual(x.previous_unresolved_source_refs,[b.evidence_id]);
  assert.match(stepPolicy(p),/TARGET only/);
  return {status:"COMPLETE",result:supported(withQuote("Another source provides independent relevant information",c),[c.evidence_id])};
 },ids);
 const first=await invoke(prompt,{previousProgress:previous});assert.equal(first.status,"CONTINUE");
 assert.equal(first.progress.research_recovery.source_repair.candidate.research_status,"INSUFFICIENT_EVIDENCE");
 assert.deepEqual(first.progress.research_recovery.source_repair.unresolved_source_refs,[b.evidence_id]);
 const forged=JSON.parse(JSON.stringify(first.progress));forged.research_recovery.source_repair.unresolved_source_refs=[a.evidence_id];
 await assert.rejects(invoke(prompt,{previousProgress:forged}),/SOURCE_CHECKPOINT_INVALID/);
 const final=await invoke(prompt,{previousProgress:JSON.parse(JSON.stringify(first.progress))});
 assert.equal(final.status,"COMPLETE");assert.equal(final.result.research_status,"INSUFFICIENT_EVIDENCE");
 assert.deepEqual(final.result.evidence_refs,[a.evidence_id,c.evidence_id]);
 assert.deepEqual(final.result.rejected_source_refs,[]);
 assert.deepEqual(seen,[b.evidence_id,c.evidence_id]);
 assert.match(final.result.answer,/Guide has direct support/);assert.match(final.result.answer,/material license question/);
});

test("Researcher source-local insufficiency that names its target still does not skip later sources",async()=>{
 const {a,b,c,ids,prompt}=sourceFixture(),{beginResearcherSourceCoverageRepair}=require("../control/role-work-item/adapters/researcher-work-item-adapter.js");
 const previous=beginResearcherSourceCoverageRepair(prompt,ids,supported("Guide",[a.evidence_id]));
 let n=0;
 const invoke=makeResearcherContinuationInvoke(async p=>{
  const x=JSON.parse(p.user);
  if(++n===1){assert.equal(x.unaccounted_source.evidence_id,b.evidence_id);return {status:"COMPLETE",result:result("License remains unresolved",[b.evidence_id])};}
  assert.equal(x.unaccounted_source.evidence_id,c.evidence_id);return {status:"COMPLETE",result:supported("Unrelated source rejected",[a.evidence_id],[c.evidence_id])};
 },ids);
 const first=await invoke(prompt,{previousProgress:previous});assert.equal(first.status,"CONTINUE");
 const final=await invoke(prompt,{previousProgress:first.progress});assert.equal(final.status,"COMPLETE");assert.equal(final.result.research_status,"INSUFFICIENT_EVIDENCE");assert.deepEqual(final.result.rejected_source_refs,[c.evidence_id]);assert.equal(n,2);
});

test("verified primary sources expose document_kind and MIT license_text_match for LICENSE targets only",async()=>{
 const mk=(name,excerpt)=>makeToolResult("authority.github.read",{path:name,source_ref:"https://github.com/nodejs/node/blob/v24/doc/"+name,version:"v24.20.0",revision:"rev",excerpt,retrieval_status:"VERIFIED_BLOB"});
 const mit="Node.js license\nPermission is hereby granted, free of charge, to any person obtaining a copy of this software.\nTHE SOFTWARE IS PROVIDED \"AS IS\", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED";
 const doc=mk("doc/api/test.md","## Filtering tests by name\n--test-name-pattern");
 const lic=mk("LICENSE",mit);
 const {verifySourceBoundary}=require("../control/source-verifier.js");
 const verify=r=>makeToolResult("source.verify",verifySourceBoundary({evidenceId:r.evidence_id,sourceType:"TOOL_RESULT:authority.github.read",sourceRef:r.data.source_ref,payload:r.data,integrityDigest:r.integrity.result_sha256,args:{expected_source_ref:r.data.source_ref,expected_version:r.data.version,required_quote:r.data.excerpt}}));
 const rows=[doc,lic,verify(doc),verify(lic)],ids=rows.map(r=>r.evidence_id);
 const task={original_system:"sys",original_user:JSON.stringify({task:"license and docs"}) ,completed_tool_observations:[{round:0,results:rows.map(r=>({request:{tool:r.tool},result:r}))}],registered_tool_evidence:[]};
 const prompt={system:"existing",user:JSON.stringify({task,registered_evidence:[]})};
 const {beginResearcherSourceCoverageRepair}=require("../control/role-work-item/adapters/researcher-work-item-adapter.js");
 const previous=beginResearcherSourceCoverageRepair(prompt,ids,supported("doc support",[doc.evidence_id]));
 let sawLicense=false;
 const invoke=makeResearcherContinuationInvoke(async p=>{
  const x=JSON.parse(p.user);
  if(x.unaccounted_source){
   assert.equal(x.unaccounted_source.document_kind,"LICENSE");
   assert.equal(x.unaccounted_source.license_text_match.identifier_candidate,"MIT");
   assert.deepEqual(x.unaccounted_source.license_text_match.matched_line_indices,[2,3]);
   assert.equal(x.unaccounted_source.license_text_match.complete_text_verified,true);
   assert.deepEqual(x.original_requirement,{license_clauses:["license and docs"]});
   assert.equal(x.verified_primary_sources,undefined);
   sawLicense=true;
   return {status:"COMPLETE",result:supported(withQuote("MIT from license",lic),[doc.evidence_id,lic.evidence_id])};
  }
  assert.fail("expected license repair");
 },ids);
 const out=await invoke(prompt,{previousProgress:previous});assert.ok(sawLicense);assert.equal(out.status,"COMPLETE");
});

test("source-local LICENSE insufficiency triggers one reconciliation preserving cited doc sources",async()=>{
 const mk=(name,excerpt)=>makeToolResult("authority.github.read",{path:name,source_ref:"https://github.com/nodejs/node/blob/v24/"+name,version:"v24.20.0",revision:"rev",excerpt,retrieval_status:"VERIFIED_BLOB"});
 const testMd=mk("doc/api/test.md","## Filtering\n--test-name-pattern");
 const cliMd=mk("doc/api/cli.md","### `--test-name-pattern`");
 const lic=mk("LICENSE","unrelated short text without grant");
 const {verifySourceBoundary}=require("../control/source-verifier.js");
 const verify=r=>makeToolResult("source.verify",verifySourceBoundary({evidenceId:r.evidence_id,sourceType:"TOOL_RESULT:authority.github.read",sourceRef:r.data.source_ref,payload:r.data,integrityDigest:r.integrity.result_sha256,args:{expected_source_ref:r.data.source_ref,expected_version:r.data.version,required_quote:r.data.excerpt}}));
 const rows=[testMd,cliMd,lic,verify(testMd),verify(cliMd),verify(lic)],ids=rows.map(r=>r.evidence_id);
 const task={original_system:"sys",original_user:JSON.stringify({task:"filtering and license"}) ,completed_tool_observations:[{round:0,results:rows.map(r=>({request:{tool:r.tool},result:r}))}],registered_tool_evidence:[]};
 const prompt={system:"existing",user:JSON.stringify({task,registered_evidence:[]})};
 const {beginResearcherSourceCoverageRepair}=require("../control/role-work-item/adapters/researcher-work-item-adapter.js");
 const prior=supported("Native filtering supported by test and cli docs.",[testMd.evidence_id,cliMd.evidence_id]);
 const previous=beginResearcherSourceCoverageRepair(prompt,ids,prior);
 let calls={repair:0,reconcile:0};
 const invoke=makeResearcherContinuationInvoke(async p=>{
  const x=JSON.parse(p.user);
  if(x.cumulative_answer){calls.reconcile++;assert.match(stepPolicy(p),/RESEARCH_SOURCE_RECONCILIATION/);assert.equal(x.cumulative_research_status,"SUPPORTED");
   return {status:"COMPLETE",result:{...prior,answer:prior.answer+" Reconciled: filtering supported; license absent in excerpt.",research_status:"SUPPORTED",rejected_source_refs:[lic.evidence_id]}};
  }
  if(x.unaccounted_source&&x.unaccounted_source.path==="LICENSE"){calls.repair++;
   return {status:"COMPLETE",result:{research_status:"INSUFFICIENT_EVIDENCE",answer:"LICENSE excerpt lacks license terms for this target.",evidence_refs:[],rejected_source_refs:[lic.evidence_id],contradictions:[],bound_version:null}};
  }
  return {status:"COMPLETE",result:result("page",[])};
 },ids);
 let progress=previous,out;
 do{out=await invoke(prompt,{previousProgress:progress});progress=out.progress;}while(out.status==="CONTINUE");
 assert.equal(calls.repair,1);assert.equal(calls.reconcile,1);assert.equal(out.status,"COMPLETE");assert.equal(out.result.research_status,"SUPPORTED");
 assert.deepEqual(out.result.evidence_refs,[testMd.evidence_id,cliMd.evidence_id]);assert.deepEqual(out.result.rejected_source_refs,[lic.evidence_id]);
});

test("reconciliation cannot move or invent evidence IDs",async()=>{
 const mk=(name)=>makeToolResult("authority.github.read",{path:name,source_ref:"https://github.com/example/project/blob/rev/"+name,version:"v1",revision:"rev",excerpt:"actual text for "+name,retrieval_status:"VERIFIED_BLOB"});
 const a=mk("guide.md"),b=mk("LICENSE");
 const {verifySourceBoundary}=require("../control/source-verifier.js");
 const verify=r=>makeToolResult("source.verify",verifySourceBoundary({evidenceId:r.evidence_id,sourceType:"TOOL_RESULT:authority.github.read",sourceRef:r.data.source_ref,payload:r.data,integrityDigest:r.integrity.result_sha256,args:{expected_source_ref:r.data.source_ref,expected_version:r.data.version,required_quote:r.data.excerpt}}));
 const rows=[a,b,verify(a),verify(b)],ids=rows.map(r=>r.evidence_id);
 const task={original_system:"Preserve all material evidence",original_user:JSON.stringify({task:"Compare use, version and license; cite primary-source URLs."}) ,completed_tool_observations:[{round:0,results:rows.map(r=>({request:{tool:r.tool},result:r}))}],registered_tool_evidence:[]};
 const prompt={system:"existing",user:JSON.stringify({task,registered_evidence:[]})};
 const {beginResearcherSourceCoverageRepair}=require("../control/role-work-item/adapters/researcher-work-item-adapter.js");
 const previous=beginResearcherSourceCoverageRepair(prompt,ids,supported("guide",[a.evidence_id]));
 const invoke=makeResearcherContinuationInvoke(async p=>{
  const x=JSON.parse(p.user);
  if(x.cumulative_answer)return {status:"COMPLETE",result:supported("promoted license",[a.evidence_id,b.evidence_id])};
  if(x.unaccounted_source?.evidence_id===b.evidence_id)return {status:"COMPLETE",result:{research_status:"INSUFFICIENT_EVIDENCE",answer:"license unclear",evidence_refs:[],rejected_source_refs:[b.evidence_id],contradictions:[],bound_version:null}};
  assert.fail("unexpected call");
 },ids);
 const mid=await invoke(prompt,{previousProgress:previous});
 assert.equal(mid.status,"CONTINUE");assert.ok(mid.progress.research_recovery.source_repair.reconcile);
 await assert.rejects(invoke(prompt,{previousProgress:mid.progress}),/RESEARCH_RECOVERY_RECONCILIATION_INVALID/);
});

test("LICENSE target answered SUPPORTED with quote merges without reconciliation",async()=>{
 const mk=(name,excerpt)=>makeToolResult("authority.github.read",{path:name,source_ref:"https://github.com/example/"+name,version:"v1",revision:"rev",excerpt,retrieval_status:"VERIFIED_BLOB"});
 const mit=mk("LICENSE","Permission is hereby granted, free of charge, to any person obtaining a copy\nTHE SOFTWARE IS PROVIDED \"AS IS\", WITHOUT WARRANTY OF ANY KIND");
 const guide=mk("guide.md","guide body");
 const {verifySourceBoundary}=require("../control/source-verifier.js");
 const verify=r=>makeToolResult("source.verify",verifySourceBoundary({evidenceId:r.evidence_id,sourceType:"TOOL_RESULT:authority.github.read",sourceRef:r.data.source_ref,payload:r.data,integrityDigest:r.integrity.result_sha256,args:{expected_source_ref:r.data.source_ref,expected_version:r.data.version,required_quote:r.data.excerpt}}));
 const rows=[guide,mit,verify(guide),verify(mit)],ids=rows.map(r=>r.evidence_id);
 const task={original_system:"s",original_user:JSON.stringify({task:"license"}) ,completed_tool_observations:[{round:0,results:rows.map(r=>({request:{tool:r.tool},result:r}))}],registered_tool_evidence:[]};
 const prompt={system:"existing",user:JSON.stringify({task,registered_evidence:[]})};
 const {beginResearcherSourceCoverageRepair}=require("../control/role-work-item/adapters/researcher-work-item-adapter.js");
 const previous=beginResearcherSourceCoverageRepair(prompt,ids,supported("guide",[guide.evidence_id]));
 let reconcile=0;
 const invoke=makeResearcherContinuationInvoke(async p=>{
  const x=JSON.parse(p.user);if(x.cumulative_answer)reconcile++;
  return {status:"COMPLETE",result:{...supported("MIT license terms observed",[guide.evidence_id,mit.evidence_id]),source_quote_lines:["L1"]}};
 },ids);
 const out=await invoke(prompt,{previousProgress:previous});
 assert.equal(reconcile,0);assert.equal(out.status,"COMPLETE");assert.equal(out.result.research_status,"SUPPORTED");
 assert.ok(out.result.answer.includes("Source quote: "+JSON.stringify("Permission is hereby granted, free of charge, to any person obtaining a copy")));
});

test("source document kind is derived from the verified path",()=>{
 const {documentKindFromPath,enrichPrimarySourceIdentity}=require("../control/source-document-kind.js");
 assert.equal(documentKindFromPath("doc/api/test.md"),"DOCUMENTATION");assert.equal(documentKindFromPath("LICENSE"),"LICENSE");
 assert.equal(documentKindFromPath("lib/test.js"),"SOURCE_FILE");
 assert.equal(enrichPrimarySourceIdentity({evidence_id:"e",source_ref:"u",path:"doc/api/test.md",excerpt:"Permission is hereby granted, free of charge, to any person obtaining a copy"}).license_text_match,undefined);
});
test("Researcher recovery repairs invalid evidence bindings once on a page step",async()=>{
 const {r,ids,prompt}=fixture();
 let calls=0;
 const invoke=makeResearcherContinuationInvoke(async p=>{
  calls++;
  const data=JSON.parse(p.user);
  if(data.runtime_rejected_research_data_only){
   assert.match(stepPolicy(p),/VALIDATION_FEEDBACK_NOT_EVIDENCE=ROLE_CLAIM_BINDING_INVALID:researcher/);
   assert.deepEqual(data.runtime_rejected_research_data_only.prior_rejected_output.evidence_refs,["EVI_not_admitted"]);
   assert.deepEqual(data.runtime_rejected_research_data_only.binding_errors,["TOP_LEVEL_EVIDENCE_REF_UNKNOWN:0:EVI_not_admitted"]);
   return {status:"COMPLETE",result:result("corrected page",ids)};
  }
  assert.ok(data.evidence_pages);
  return {status:"COMPLETE",result:result("bad page",["EVI_not_admitted"])};
 },ids);
 const out=await invoke(prompt,{previousProgress:{}});
 assert.equal(calls,2);
 assert.equal(out.status,"CONTINUE");
 assert.equal(out.progress.research_recovery.findings.at(-1).answer,"corrected page");
});
test("Researcher binding repair fails closed when correction remains invalid",async()=>{
 const {ids,prompt}=fixture();
 let calls=0;
 const invoke=makeResearcherContinuationInvoke(async()=>{
  calls++;
  return {status:"COMPLETE",result:result("still bad",["EVI_not_admitted"])};
 },ids);
 await assert.rejects(invoke(prompt,{previousProgress:{}}),/ROLE_CLAIM_BINDING_INVALID:researcher:/);
 assert.equal(calls,2);
});
test("Researcher binding repair is not used for non-binding recovery failures",async()=>{
 const {b,ids,prompt}=sourceFixture();
 const {beginResearcherSourceCoverageRepair}=require("../control/role-work-item/adapters/researcher-work-item-adapter.js");
 const previous=beginResearcherSourceCoverageRepair(prompt,ids,supported("guide",[b.evidence_id]));
 let calls=0;
 await assert.rejects(makeResearcherContinuationInvoke(async()=>{calls++;return {status:"COMPLETE",result:{...supported("Source quote line: 99",[b.evidence_id]),source_quote_lines:["L999"]}};},ids)(prompt,{previousProgress:previous}),/RESEARCH_RECOVERY_SOURCE_QUOTE_UNSUPPORTED/);
 assert.equal(calls,1);
});
test("a LICENSE target is compared against the whole requirement when no license clause was requested",async()=>{
 const {a,b,c,ids,prompt}=sourceFixture(),raw=JSON.parse(prompt.user);
 raw.task.original_user=JSON.stringify({task:"Compare use and version; cite primary-source URLs."});
 const p2={...prompt,user:JSON.stringify(raw)};
 const {beginResearcherSourceCoverageRepair}=require("../control/role-work-item/adapters/researcher-work-item-adapter.js");
 const previous=beginResearcherSourceCoverageRepair(p2,ids,supported("guide",[a.evidence_id],[c.evidence_id]));
 let calls=0;const out=await makeResearcherContinuationInvoke(async p=>{
  calls++;const x=JSON.parse(p.user);assert.equal(x.unaccounted_source.evidence_id,b.evidence_id);
  assert.equal(x.original_requirement.task,"Compare use and version; cite primary-source URLs.");
  assert.equal(x.verified_primary_sources.length,3);assert.doesNotMatch(stepPolicy(p),/RESEARCH_LICENSE_SOURCE_ASSESSMENT/);
  return {status:"COMPLETE",result:{...supported("The license file does not address use or version.",[],[b.evidence_id])}};
 },ids)(p2,{previousProgress:previous});
 assert.equal(calls,1);assert.equal(out.status,"COMPLETE");assert.ok(out.result.rejected_source_refs.includes(b.evidence_id));
});

test("Researcher refuses conflicting metadata for a duplicate admitted observation ID before model inference",async()=>{
 const {a,ids,prompt}=sourceFixture(),packet=JSON.parse(prompt.user);
 const duplicate=JSON.parse(JSON.stringify(a));
 duplicate.integrity.content_trust="FORGED_SOURCE_METADATA";
 packet.task.completed_tool_observations[0].results.push({request:{tool:a.tool},result:duplicate});
 const invoke=makeResearcherContinuationInvoke(async()=>assert.fail("must not infer"),ids);
 await assert.rejects(invoke({...prompt,user:JSON.stringify(packet)},{previousProgress:{}}),/RESEARCH_RECOVERY_EVIDENCE_CONFLICT/);
});


test("Researcher refuses conflicting registered evidence for an observed ID before inference",async()=>{
 const {r,ids,prompt}=fixture();
 for(const field of ["registered_tool_evidence","registered_evidence"]){
  const packet=JSON.parse(prompt.user),forged=JSON.parse(JSON.stringify(r));
  forged.status="ERROR";
  if(field==="registered_tool_evidence")packet.task.registered_tool_evidence.push(forged);
  else packet.registered_evidence.push(forged);
  const invoke=makeResearcherContinuationInvoke(async()=>assert.fail("must not infer"),ids);
  await assert.rejects(invoke({...prompt,user:JSON.stringify(packet)},{previousProgress:{}}),/RESEARCH_RECOVERY_EVIDENCE_CONFLICT/);
 }
});


test("Researcher refuses conflicting registered copies without a completed observation",async()=>{
 const {r,ids,prompt}=fixture(),packet=JSON.parse(prompt.user);
 const copy=JSON.parse(JSON.stringify(r)),altered={...copy,status:"ERROR"};
 packet.task.completed_tool_observations=[];
 packet.task.registered_tool_evidence=[copy,altered];
 const invoke=makeResearcherContinuationInvoke(async()=>assert.fail("must not infer"),ids);
 await assert.rejects(invoke({...prompt,user:JSON.stringify(packet)},{previousProgress:{}}),/RESEARCH_RECOVERY_EVIDENCE_CONFLICT/);
 packet.task.registered_tool_evidence=[copy];packet.registered_evidence=[altered];
 await assert.rejects(invoke({...prompt,user:JSON.stringify(packet)},{previousProgress:{}}),/RESEARCH_RECOVERY_EVIDENCE_CONFLICT/);
});


for(const scenario of ["discrepancy","consistent","rejected"])test("supplemental documentation reconciles only a concrete CLI discrepancy; scenario="+scenario,async()=>{
 const discrepancy=scenario!=="consistent",rejected=scenario==="rejected";
 const mk=(path,excerpt)=>makeToolResult("authority.github.read",{path,source_ref:"https://github.com/nodejs/node/blob/v24/"+path,version:"v1",revision:"rev",excerpt,retrieval_status:"VERIFIED_BLOB"});
 const guide=mk("doc/api/test.md","Use --test-name-pattern to select tests by name."),cli=mk("doc/api/cli.md","The --test-name-pattern option applies a regular expression.");
 const {verifySourceBoundary}=require("../control/source-verifier.js");
 const verify=r=>makeToolResult("source.verify",verifySourceBoundary({evidenceId:r.evidence_id,sourceType:"TOOL_RESULT:authority.github.read",sourceRef:r.data.source_ref,payload:r.data,integrityDigest:r.integrity.result_sha256,args:{expected_source_ref:r.data.source_ref,expected_version:r.data.version,required_quote:r.data.excerpt}}));
 const rows=[guide,cli,verify(guide),verify(cli)],ids=rows.map(r=>r.evidence_id);
 const task={original_system:"s",original_user:JSON.stringify({task:"Which native option selects tests by name?"}),completed_tool_observations:[{round:0,results:rows.map(r=>({request:{tool:r.tool},result:r}))}],registered_tool_evidence:[]};
 const prompt={system:"existing",user:JSON.stringify({task,registered_evidence:[]})};
 const {beginResearcherSourceCoverageRepair}=require("../control/role-work-item/adapters/researcher-work-item-adapter.js");
 const previous=beginResearcherSourceCoverageRepair(prompt,ids,supported(discrepancy?"Use --grep to select tests.":"Use --test-name-pattern to select tests.",[guide.evidence_id]));
 let calls=0;
 const invoke=makeResearcherContinuationInvoke(async p=>{const x=JSON.parse(p.user);calls++;
  if(x.unaccounted_source){assert.equal(x.unaccounted_source.evidence_id,cli.evidence_id);return {status:"COMPLETE",result:rejected?supported("Use --test to select test names by glob.",[],[cli.evidence_id]):supported(withQuote("Native --test-name-pattern selects names by regular expression.",cli),[cli.evidence_id])};}
  assert.match(stepPolicy(p),/Do not simply concatenate answers/);assert.match(x.cumulative_answer,/--grep/);if(rejected){assert.deepEqual(x.source_supported,[]);assert.match(x.cumulative_answer,/REJECTED_SOURCE_FINDING/);assert.deepEqual(x.rejected_source_refs,[cli.evidence_id]);}else assert.equal(x.source_supported[0].id,cli.evidence_id);
  assert.deepEqual(x.observed_source_options.map(s=>s.options),rejected?[["--test-name-pattern"]]:[["--test-name-pattern"],["--test-name-pattern"]]);assert.deepEqual(x.prior_options_not_observed,["--grep"]);assert.equal(x.verified_option_source_excerpts[0].excerpt,guide.data.excerpt);
  return {status:"COMPLETE",result:supported(withQuote("Use --test-name-pattern for name selection.",guide),rejected?[guide.evidence_id]:[guide.evidence_id,cli.evidence_id],rejected?[cli.evidence_id]:[])};
 },ids);
 const mid=await invoke(prompt,{previousProgress:previous});assert.equal(mid.status,discrepancy?"CONTINUE":"COMPLETE");
 const out=discrepancy?await invoke(prompt,{previousProgress:JSON.parse(JSON.stringify(mid.progress))}):mid;assert.equal(out.status,"COMPLETE");assert.equal(calls,discrepancy?2:1);
 assert.doesNotMatch(out.result.answer,/--grep/);assert.match(out.result.answer,/--test-name-pattern/);assert.deepEqual(out.result.evidence_refs,rejected?[guide.evidence_id]:[guide.evidence_id,cli.evidence_id]);assert.deepEqual(out.result.rejected_source_refs,rejected?[cli.evidence_id]:[]);
});

test("saved R4 completed prefix accepts only the old ledger shape and exact last-target rejection",()=>{
 const {assertSavedPrefixRecovery}=require("../../scripts/review-saved-r4.cjs");
 const cited=["TRE_original"],rejected=["TRE_unrelated"],target="TRE_last";
 const candidate={research_status:"SUPPORTED",answer:"original supported answer",evidence_refs:cited,rejected_source_refs:rejected,bound_version:"v24.20.0"};
 const legacy={binding:"original-binding",cursor:18,offset:0,page_chars:5200,findings:[],pending:[],source_repair:{candidate,target,pending:[]}};
 const prior={result:{...candidate,research_status:"INSUFFICIENT_EVIDENCE",rejected_source_refs:[...rejected,target]}};
 const saved={progress:{research_recovery:legacy,evidence_refs:[...cited,...rejected,target]}};
 const rebuilt={research_recovery:{...legacy,requirement_ledger:{items:[]}},evidence_refs:saved.progress.evidence_refs};
 assert.doesNotThrow(()=>assertSavedPrefixRecovery(prior,saved,rebuilt));
 assert.throws(()=>assertSavedPrefixRecovery({...prior,result:{...prior.result,rejected_source_refs:[...rejected,"TRE_wrong"]}},saved,rebuilt));
 assert.throws(()=>assertSavedPrefixRecovery(prior,saved,{...rebuilt,research_recovery:{...rebuilt.research_recovery,binding:"changed"}}));
 assert.throws(()=>assertSavedPrefixRecovery(prior,{progress:{...saved.progress,research_recovery:{...legacy,requirement_ledger:{items:["different"]}}}},rebuilt));
 assert.doesNotThrow(()=>assertSavedPrefixRecovery({...prior,result:{...prior.result,rejected_source_refs:rejected}},saved,rebuilt));
});

test("settled researcher response bound rejection permits one correction and retains saved source findings",async()=>{
 const {a,b,c,ids,prompt}=sourceFixture(),{beginResearcherSourceCoverageRepair}=require("../control/role-work-item/adapters/researcher-work-item-adapter.js");
 const previous=beginResearcherSourceCoverageRepair(prompt,ids,supported("guide",[a.evidence_id],[c.evidence_id]));
 const error=Object.assign(Error("COMMAND_GATE_WORK_ITEM_RESPONSE_OVERSIZE"),{code:"COMMAND_GATE_WORK_ITEM_RESPONSE_OVERSIZE",meta:{field:"researcher.answer",maxLength:2400,actual:2401}});
 let calls=0;
 const invoke=makeResearcherContinuationInvoke(async p=>{
  const x=JSON.parse(p.user);
  assert.match(stepPolicy(p),/answer max 2400/);assert.match(stepPolicy(p),/Use CONTINUE with a bounded new completed_result/);
  if(++calls===1)throw error;
  if(calls===2){assert.deepEqual(x.runtime_response_bound_repair,{field:"researcher.answer",actual:2401,maxLength:2400});return {status:"CONTINUE",progress:{completed_result:supported(withQuote("license terms",b),[b.evidence_id])}};}
  assert.equal(x.completed_source_findings[0].answer,withQuote("license terms",b));
  return {status:"COMPLETE",result:supported("license applicability comparison",[a.evidence_id])};
 },ids);
 const mid=await invoke(prompt,{previousProgress:previous});assert.equal(mid.status,"CONTINUE");
 const out=await invoke(prompt,{previousProgress:JSON.parse(JSON.stringify(mid.progress))});
 assert.equal(out.status,"COMPLETE");assert.equal(calls,3);assert.deepEqual(out.result.evidence_refs,[a.evidence_id,b.evidence_id]);
 let refused=0;
 await assert.rejects(makeResearcherContinuationInvoke(async()=>{refused++;throw error;},ids)(prompt,{previousProgress:previous}),/COMMAND_GATE_WORK_ITEM_RESPONSE_OVERSIZE/);
 assert.equal(refused,2);
 let unknown=0;
 await assert.rejects(makeResearcherContinuationInvoke(async()=>{unknown++;throw Object.assign(Error("COMMAND_GATE_TRANSPORT_FAILED"),{code:"COMMAND_GATE_TRANSPORT_FAILED"});},ids)(prompt,{previousProgress:previous}),/COMMAND_GATE_TRANSPORT_FAILED/);
 assert.equal(unknown,1);
});

test("source reconciliation saves bounded CONTINUE and resumes the same partition without source replay",async()=>{
 const {a,b,c,ids,prompt}=sourceFixture(),{beginResearcherSourceCoverageRepair}=require("../control/role-work-item/adapters/researcher-work-item-adapter.js");
 const prior=supported("guide supports use",[a.evidence_id],[c.evidence_id]);
 const previous=beginResearcherSourceCoverageRepair(prompt,ids,prior);
 let calls=0;
 const invoke=makeResearcherContinuationInvoke(async p=>{
  const x=JSON.parse(p.user);calls++;
  if(calls===1){assert.equal(x.unaccounted_source.evidence_id,b.evidence_id);return {status:"COMPLETE",result:{...result("license unclear"),rejected_source_refs:[b.evidence_id]}};}
  assert.ok(x.cumulative_answer);assert.equal(x.unaccounted_source,undefined);assert.equal(p.workItemStepKind,"synthesis");
  if(calls===2)return {status:"CONTINUE",progress:{completed_result:supported("Use confirmed by guide",[a.evidence_id])}};
  assert.equal(x.completed_reconciliation[0].answer,"Use confirmed by guide");
  return {status:"COMPLETE",result:{...prior,answer:"Use confirmed by guide; license remains unclear.",research_status:"INSUFFICIENT_EVIDENCE",rejected_source_refs:[c.evidence_id,b.evidence_id]}};
 },ids);
 const a1=await invoke(prompt,{previousProgress:previous});assert.ok(a1.progress.research_recovery.source_repair.reconcile);
 const a2=await invoke(prompt,{previousProgress:JSON.parse(JSON.stringify(a1.progress))});assert.equal(a2.status,"CONTINUE");
 const checkpoint=JSON.parse(JSON.stringify(a2.progress));assert.equal(checkpoint.research_recovery.source_repair.reconcile.fold.pending.length,1);
 const bad=structuredClone(checkpoint);bad.research_recovery.source_repair.reconcile.fold.binding="different";
 await assert.rejects(invoke(prompt,{previousProgress:bad}),/RESEARCH_RECOVERY_SOURCE_CHECKPOINT_INVALID/);assert.equal(calls,2);
 const repeated=makeResearcherContinuationInvoke(async()=>({status:"CONTINUE",progress:{completed_result:supported("Use confirmed by guide",[a.evidence_id])}}),ids);
 await assert.rejects(repeated(prompt,{previousProgress:structuredClone(checkpoint)}),/NO_SEMANTIC_PROGRESS/);
 const moved=makeResearcherContinuationInvoke(async()=>({status:"CONTINUE",progress:{completed_result:supported("promoted rejected license",[b.evidence_id])}}),ids);
 await assert.rejects(moved(prompt,{previousProgress:structuredClone(checkpoint)}),/RESEARCH_RECOVERY_RECONCILIATION_INVALID/);
 const done=await invoke(prompt,{previousProgress:checkpoint});assert.equal(done.status,"COMPLETE");assert.equal(calls,3);
 assert.deepEqual(done.result.evidence_refs,[a.evidence_id]);assert.deepEqual(done.result.rejected_source_refs,[c.evidence_id,b.evidence_id]);assert.match(done.result.answer,/license remains unclear/);
});


test("settled 3088/2400 reconciliation switches to bounded requirement sections and assembles without full-answer regeneration",async()=>{
 const {a,b,c,ids,prompt}=sourceFixture(),{beginResearcherSourceCoverageRepair}=require("../control/role-work-item/adapters/researcher-work-item-adapter.js");
 const initial=beginResearcherSourceCoverageRepair(prompt,ids,supported("guide establishes use",[a.evidence_id],[c.evidence_id]));
 const row=(id,disposition,refs=[],reason="Scoped assessment")=>({item_id:id,disposition,evidence_refs:refs,reason});
 const parts=[
  {result:supported("Use finding: "+"a".repeat(1550),[a.evidence_id]),coverage:row("req-0","supported",[a.evidence_id],"Guide supports the use condition")},
  {result:{...result("License uncertainty: "+"b".repeat(1550)),rejected_source_refs:[b.evidence_id]},coverage:row("req-1","unresolved",[],"License is not established")},
  {result:result("Cite only admitted primary sources"),coverage:row("req-2","directive",[],"Citation requirement")}
 ];
 let calls=0,whole=0;
 const fn=async p=>{
  const x=JSON.parse(p.user);calls++;
  if(x.unaccounted_source)return{status:"COMPLETE",result:{...result("license unclear"),rejected_source_refs:[b.evidence_id],requirement_item_coverage:[row("req-1","unresolved",[],"License unclear")]}};
  if(x.cumulative_answer){whole++;throw Object.assign(Error("COMMAND_GATE_WORK_ITEM_RESPONSE_OVERSIZE"),{code:"COMMAND_GATE_WORK_ITEM_RESPONSE_OVERSIZE",meta:{field:"researcher.answer",actual:3088,maxLength:2400}});}
  assert.equal(x.runtime_response_bound_repair,undefined);
  if(x.section_requirement){
   const i=Number(x.section_requirement.id.slice(4));
   assert.deepEqual(p.researchRequirementItemIds,[x.section_requirement.id]);
   assert.deepEqual(x.completed_section_ids,parts.slice(0,i).map(x=>x.coverage.item_id));
   assert.equal(x.original_requirement.task,x.section_requirement.text);
   assert.equal(x.completed_reconciliation,undefined);
   return{status:"COMPLETE",result:{...parts[i].result,requirement_item_coverage:[parts[i].coverage]}};
  }
  assert.equal(x.section_decisions.length,3);assert.equal(JSON.stringify(x.section_decisions).includes("a".repeat(50)),false);
  assert.equal(x.section_comparison_material.length,2);
  assert.equal(x.section_comparison_material[0].finding,parts[0].result.answer);
  assert.equal(x.verified_primary_sources.find(s=>s.evidence_id===a.evidence_id).excerpt,a.data.excerpt);
  return{status:"COMPLETE",result:{...result("Use is supported; the license remains unresolved.",[a.evidence_id]),rejected_source_refs:[c.evidence_id,b.evidence_id],bound_version:"v1",requirement_item_coverage:parts.map(x=>x.coverage)}};
 };
 const invoke=baseResearcherContinuationInvoke(fn,ids);
 const first=await invoke(prompt,{previousProgress:initial});assert.ok(first.progress.research_recovery.source_repair.reconcile);
 const split=await invoke(prompt,{previousProgress:JSON.parse(JSON.stringify(first.progress))});assert.equal(split.status,"CONTINUE");assert.equal(whole,1);
 const firstSection=await invoke(prompt,{previousProgress:JSON.parse(JSON.stringify(split.progress))});
 assert.equal(firstSection.progress.research_recovery.section_assembly.sections.length,1);
 const checkpoint=JSON.parse(JSON.stringify(firstSection.progress)),bad=structuredClone(checkpoint);
 bad.research_recovery.section_assembly.sections[0].parts[0].result.answer="tampered";
 await assert.rejects(invoke(prompt,{previousProgress:bad}),/RESEARCH_RECOVERY_SECTION_CHECKPOINT_INVALID/);
 let next=firstSection;
 while(next.status==="CONTINUE"){assert.ok(calls<9);next=await invoke(prompt,{previousProgress:JSON.parse(JSON.stringify(next.progress))});}
 assert.equal(next.status,"COMPLETE");assert.equal(whole,1);assert.equal(calls,6);
 assert.equal(next.result.research_status,"INSUFFICIENT_EVIDENCE");
 assert.ok(next.result.answer.length>3088);assert.ok(next.result.answer.includes(parts[0].result.answer));assert.ok(next.result.answer.includes(parts[1].result.answer));
 assert.deepEqual(next.result.evidence_refs,[a.evidence_id]);assert.deepEqual(next.result.rejected_source_refs,[c.evidence_id,b.evidence_id]);
 assert.equal(next.result.bound_version,"v1");assert.ok(next.result.answer.includes(a.data.source_ref));
});


test("authenticated completed Researcher measurement can be reassessed in bounded sections without replaying source acquisition",async()=>{
 const {a,b,c,ids,prompt}=sourceFixture();
 const {beginResearcherSourceCoverageRepair,beginResearcherSectionAssessment}=require("../control/role-work-item/adapters/researcher-work-item-adapter.js");
 const previous=beginResearcherSourceCoverageRepair(prompt,ids,supported("guide",[a.evidence_id],[c.evidence_id]));
 const complete={...supported("prior completed candidate",[a.evidence_id,b.evidence_id],[c.evidence_id])};
 const initial=beginResearcherSectionAssessment(prompt,ids,complete,previous);
 assert.equal(initial.research_recovery.section_assembly.origin,"saved_assessment");
 assert.deepEqual(initial.research_recovery.section_assembly.base,complete);
 assert.throws(()=>beginResearcherSectionAssessment(prompt,ids,{...complete,rejected_source_refs:[]},previous),/RESEARCH_RECOVERY_SECTION_DISPOSITION_CONFLICT/);
 const bad=structuredClone(previous);bad.research_recovery.binding="different";
 assert.throws(()=>beginResearcherSectionAssessment(prompt,ids,complete,bad),/RESEARCH_RECOVERY_SECTION_CHECKPOINT_INVALID/);
 let calls=0;
 const row={item_id:"req-0",disposition:"supported",evidence_refs:[a.evidence_id],reason:"Use compared",quote:a.data.excerpt};
 const fn=async p=>{calls++;const x=JSON.parse(p.user);assert.equal(x.section_requirement.id,"req-0");assert.equal(x.evidence_pages,undefined);assert.equal(x.verified_primary_sources.find(s=>s.evidence_id===a.evidence_id).excerpt,a.data.excerpt);
  if(calls===1)return{status:"CONTINUE",progress:{completed_result:{...supported("bounded first use finding",[a.evidence_id]),requirement_item_coverage:[row]}}};
  assert.equal(x.completed_section_parts.length,1);assert.equal(JSON.stringify(x.completed_section_parts).includes("bounded first use finding"),false);
  return{status:"COMPLETE",result:{...supported("another distinct use finding",[a.evidence_id]),requirement_item_coverage:[row]}};
 };
 const invoke=baseResearcherContinuationInvoke(fn,ids);
 const first=await invoke(prompt,{previousProgress:initial});assert.equal(first.progress.research_recovery.section_assembly.pending.length,1);
 const next=await invoke(prompt,{previousProgress:JSON.parse(JSON.stringify(first.progress))});
 assert.equal(next.progress.research_recovery.section_assembly.sections[0].parts.length,2);assert.equal(calls,2);
 const forged=baseResearcherContinuationInvoke(async()=>({status:"COMPLETE",result:{...supported("fake quote",[a.evidence_id]),requirement_item_coverage:[{...row,quote:"not present in source"}]}}),ids);
 await assert.rejects(forged(prompt,{previousProgress:initial}),/RESEARCH_RECOVERY_SECTION_INVALID/);
 const moved=baseResearcherContinuationInvoke(async()=>({status:"COMPLETE",result:{...supported("wrong source",[c.evidence_id]),requirement_item_coverage:[{...row,evidence_refs:[c.evidence_id]}]}}),ids);
 await assert.rejects(moved(prompt,{previousProgress:initial}),/RESEARCH_RECOVERY_SECTION_INVALID/);
 const unknown=baseResearcherContinuationInvoke(async()=>{throw Object.assign(Error("COMMAND_GATE_TRANSPORT_FAILED"),{code:"COMMAND_GATE_TRANSPORT_FAILED"});},ids);
 await assert.rejects(unknown(prompt,{previousProgress:initial}),/COMMAND_GATE_TRANSPORT_FAILED/);
});


test("section consistency cannot erase earlier unresolved findings or their evidence",async()=>{
 const {a,b,c,ids,prompt}=sourceFixture();
 const {beginResearcherSourceCoverageRepair,beginResearcherSectionAssessment}=require("../control/role-work-item/adapters/researcher-work-item-adapter.js");
 const saved=beginResearcherSourceCoverageRepair(prompt,ids,supported("guide",[a.evidence_id],[c.evidence_id]));
 const initial=beginResearcherSectionAssessment(prompt,ids,supported("prior",[a.evidence_id,b.evidence_id],[c.evidence_id]),saved);
 const row=(id,disposition,refs=[])=>({item_id:id,disposition,evidence_refs:refs,reason:"Scoped judgment"});
 let first=true;
 const fn=async p=>{
  const x=JSON.parse(p.user);
  if(x.section_requirement?.id==="req-0"){
   if(first){first=false;return{status:"CONTINUE",progress:{completed_result:{...result("Earlier material condition is unresolved",[b.evidence_id]),requirement_item_coverage:[row("req-0","unresolved",[b.evidence_id])]}}};}
   return{status:"COMPLETE",result:{...supported("Later distinct supported finding",[a.evidence_id]),requirement_item_coverage:[row("req-0","supported",[a.evidence_id])]}};
  }
  if(x.section_requirement?.id==="req-1")return{status:"COMPLETE",result:{...supported("License finding",[b.evidence_id]),requirement_item_coverage:[row("req-1","supported",[b.evidence_id])]}};
  if(x.section_requirement?.id==="req-2")return{status:"COMPLETE",result:{...result("Citation directive"),requirement_item_coverage:[row("req-2","directive")]}};
  assert.ok(x.section_comparison_material.some(r=>r.finding==="Earlier material condition is unresolved"));
  return{status:"COMPLETE",result:{...supported("All supported",[a.evidence_id,b.evidence_id],[c.evidence_id]),requirement_item_coverage:[row("req-0","supported",[a.evidence_id]),row("req-1","supported",[b.evidence_id]),row("req-2","directive")]}};
 };
 const invoke=baseResearcherContinuationInvoke(fn,ids);
 let current={status:"CONTINUE",progress:initial};
 for(let i=0;i<4;i++)current=await invoke(prompt,{previousProgress:JSON.parse(JSON.stringify(current.progress))});
 await assert.rejects(invoke(prompt,{previousProgress:current.progress}),/RESEARCH_RECOVERY_SECTION_CONSISTENCY_INVALID/);
});


test("settled single-item response oversize narrows the original requirement into authenticated source ranges and resumes",async()=>{
 const {a,b,c,ids,prompt}=sourceFixture();
 const {beginResearcherSourceCoverageRepair,beginResearcherSectionAssessment}=require("../control/role-work-item/adapters/researcher-work-item-adapter.js");
 const saved=beginResearcherSourceCoverageRepair(prompt,ids,supported("guide",[a.evidence_id],[c.evidence_id]));
 const initial=beginResearcherSectionAssessment(prompt,ids,supported("prior",[a.evidence_id,b.evidence_id],[c.evidence_id]),saved);
 const seen=[];let fullCalls=0;
 const fn=async p=>{
  const x=JSON.parse(p.user);
  assert.equal(x.section_requirement.id,"req-0");
  assert.equal(x.original_requirement.task,x.section_requirement.text);
  if(!x.section_scope){fullCalls++;throw Object.assign(Error("oversize"),{code:"COMMAND_GATE_WORK_ITEM_RESPONSE_OVERSIZE",meta:{field:"researcher.answer",actual:2700,maxLength:2400}});}
  const q=x.section_scope;seen.push(q);
  const source=x.verified_primary_sources[0];
  if(source){
   const original=[a,b,c].find(s=>s.evidence_id===source.evidence_id).data.excerpt;
   assert.equal(source.excerpt,original.slice(q.start,q.end));
  }
  return{status:"COMPLETE",result:{...result("No material conclusion for range "+q.identity+":"+q.start),
   requirement_item_coverage:[{item_id:"req-0",disposition:"page_local_absence",evidence_refs:[],reason:"This supplied range does not address the item"}]}};
 };
 const invoke=baseResearcherContinuationInvoke(fn,ids);
 let next=await invoke(prompt,{previousProgress:initial});
 assert.equal(next.progress.research_recovery.section_assembly.section_split.cursor,0);
 const bad=structuredClone(next.progress);bad.research_recovery.section_assembly.section_split.offset=1;
 await assert.rejects(invoke(prompt,{previousProgress:bad}),/RESEARCH_RECOVERY_SECTION_CHECKPOINT_INVALID/);
 for(let n=0;!next.progress.research_recovery.section_assembly.sections.length;n++){
  assert.ok(n<30);
  next=await invoke(prompt,{previousProgress:JSON.parse(JSON.stringify(next.progress))});
 }
 assert.equal(fullCalls,1);
 assert.ok(seen.length>1);
 const grouped=new Map();
 for(const q of seen){if(!grouped.has(q.identity))grouped.set(q.identity,[]);grouped.get(q.identity).push(q);}
 for(const ranges of grouped.values()){
  assert.equal(ranges[0].start,0);
  assert.equal(ranges.at(-1).end,ranges[0].total);
  for(let i=1;i<ranges.length;i++)assert.equal(ranges[i-1].end,ranges[i].start);
 }
 const completed=next.progress.research_recovery.section_assembly.sections[0];
 assert.equal(completed.item_id,"req-0");
 assert.ok(completed.split_binding);
 assert.ok(completed.parts.every(p=>p.range.complete&&p.coverage.disposition==="page_local_absence"));
});


test("oversized consistency is resumed per original item without redoing completed sections",async()=>{
 const {a,b,c,ids,prompt}=sourceFixture();
 const {beginResearcherSourceCoverageRepair,beginResearcherSectionAssessment}=require("../control/role-work-item/adapters/researcher-work-item-adapter.js");
 const saved=beginResearcherSourceCoverageRepair(prompt,ids,supported("guide",[a.evidence_id],[c.evidence_id]));
 const initial=beginResearcherSectionAssessment(prompt,ids,supported("prior",[a.evidence_id,b.evidence_id],[c.evidence_id]),saved);
 const rows=[{item_id:"req-0",disposition:"supported",evidence_refs:[a.evidence_id],reason:"Use supported"},{item_id:"req-1",disposition:"supported",evidence_refs:[b.evidence_id],reason:"License supported"},{item_id:"req-2",disposition:"directive",evidence_refs:[],reason:"Citation directive"}];
 let sectionCalls=0,whole=0;const scoped=[];
 const fn=async p=>{
  const x=JSON.parse(p.user);
  if(x.section_requirement){const n=sectionCalls++;return {status:"COMPLETE",result:{...(n===2?result("Citation rule"):supported("Actual finding "+n,rows[n].evidence_refs)),requirement_item_coverage:[rows[n]]}};}
  if(!x.consistency_scope){whole++;throw Object.assign(Error("oversize"),{code:"COMMAND_GATE_WORK_ITEM_RESPONSE_OVERSIZE",meta:{field:"researcher.answer",actual:2600,maxLength:2400}});}
  const n=Number(x.consistency_scope.item_id.slice(4));assert.deepEqual(p.researchRequirementItemIds,[rows[n].item_id]);
  assert.ok(x.section_comparison_material.length<=2);
  assert.equal(x.consistency_scope.group_count,2);
  assert.ok(x.section_decisions.length<=2);
  assert.ok(x.section_decisions.some(s=>s.item_id===rows[n].item_id));
  scoped.push(n);
  return {status:"COMPLETE",result:{...supported("Comparison "+n,n===2?[]:rows[n].evidence_refs,n===0?[c.evidence_id]:[]),requirement_item_coverage:[rows[n]]}};
 };
 const invoke=baseResearcherContinuationInvoke(fn,ids);
 let next={status:"CONTINUE",progress:initial},steps=0;
 while(next.status==="CONTINUE"){assert.ok(steps++<16);next=await invoke(prompt,{previousProgress:JSON.parse(JSON.stringify(next.progress))});}
 assert.equal(next.status,"COMPLETE");assert.equal(next.result.research_status,"SUPPORTED");assert.equal(whole,1);assert.equal(sectionCalls,3);assert.deepEqual(scoped,[0,0,1,1,2,2]);
 assert.ok(next.result.answer.includes("Actual finding 0"));assert.ok(next.result.answer.includes("Comparison 2"));
});


test("saved source disposition is correctable only with the exact admitted source and explicit reason",async()=>{
 const {a,b,c,ids,prompt}=sourceFixture();
 const {beginResearcherSourceCoverageRepair,beginResearcherSectionAssessment}=require("../control/role-work-item/adapters/researcher-work-item-adapter.js");
 const saved=beginResearcherSourceCoverageRepair(prompt,ids,supported("guide",[a.evidence_id],[c.evidence_id]));
 const initial=beginResearcherSectionAssessment(prompt,ids,supported("prior",[a.evidence_id,b.evidence_id],[c.evidence_id]),saved);
 const row={item_id:"req-0",disposition:"supported",evidence_refs:[c.evidence_id],quote:c.data.excerpt,reason:"SOURCE_DISPOSITION_CORRECTION: Reassessed the actual admitted source against the requested condition"};
 const mock=row=>baseResearcherContinuationInvoke(async()=>({status:"COMPLETE",result:{...supported("Reassessed source finding",[c.evidence_id]),requirement_item_coverage:[row]}}),ids);
 const result=await mock(row)(prompt,{previousProgress:initial});
 assert.equal(result.status,"CONTINUE");
 assert.equal(result.progress.research_recovery.section_assembly.sections[0].parts[0].result.evidence_refs[0],c.evidence_id);
 await assert.rejects(mock({...row,quote:a.data.excerpt})(prompt,{previousProgress:initial}),/RESEARCH_RECOVERY_SECTION_INVALID/);
 await assert.rejects(mock({...row,reason:"Changed without proof"})(prompt,{previousProgress:initial}),/RESEARCH_RECOVERY_SECTION_INVALID/);
});

test("a settled comparison limit narrows to authenticated paired ranges and resumes without replaying completed groups",async()=>{
 const {a,b,c,ids,prompt}=sourceFixture();
 const {beginResearcherSourceCoverageRepair,beginResearcherSectionAssessment}=require("../control/role-work-item/adapters/researcher-work-item-adapter.js");
 const saved=beginResearcherSourceCoverageRepair(prompt,ids,supported("guide",[a.evidence_id],[c.evidence_id]));
 const initial=beginResearcherSectionAssessment(prompt,ids,supported("prior",[a.evidence_id,b.evidence_id],[c.evidence_id]),saved);
 const rows=[{item_id:"req-0",disposition:"supported",evidence_refs:[a.evidence_id],reason:"Use supported"},{item_id:"req-1",disposition:"supported",evidence_refs:[b.evidence_id],reason:"License supported"},{item_id:"req-2",disposition:"directive",evidence_refs:[],reason:"Citation directive"}];
 const findings=["A".repeat(1100),"B".repeat(1100),"Citation rule"];
 const seen=[];let sections=0,whole=0,groupOver=0;
 const oversized=()=>Object.assign(Error("oversize"),{code:"COMMAND_GATE_WORK_ITEM_RESPONSE_OVERSIZE",meta:{field:"researcher.answer",actual:2800,maxLength:2400}});
 const invoke=baseResearcherContinuationInvoke(async p=>{
  const x=JSON.parse(p.user);
  if(x.section_requirement){const n=sections++;return{status:"COMPLETE",result:{...(n===2?result(findings[n]):supported(findings[n],rows[n].evidence_refs)),requirement_item_coverage:[rows[n]]}};}
  if(!x.consistency_scope){whole++;throw oversized();}
  const q=x.consistency_scope,n=Number(q.item_id.slice(4));
  if(q.group>0){
   assert.ok(x.completed_pair_comparisons.length>0);
   assert.ok(x.completed_pair_comparisons.every(r=>r.range.group<q.group&&typeof r.receipt==="string"&&r.coverage.every(c=>!Object.hasOwn(c,"reason"))));
  }
  if(n===0&&q.group===0&&q.window===null){groupOver++;throw oversized();}
  if(q.window!==null){
   assert.equal(x.section_comparison_material.length,2);
   for(const f of x.section_comparison_material){const k=Number(f.item_id.slice(4));assert.equal(f.finding,findings[k].slice(f.finding_range.start,f.finding_range.end));}
   assert.ok(x.section_comparison_material.every(f=>f.finding.length<=512));
   seen.push(q.window);
  }
  return{status:"COMPLETE",result:{...supported("Consistency "+n+" group "+q.group+" window "+q.window,rows[n].evidence_refs,n===0?[c.evidence_id]:[]),requirement_item_coverage:[rows[n]]}};
 },ids);
 let state={status:"CONTINUE",progress:initial};let steps=0;
 while(state.status==="CONTINUE"){
  assert.ok(++steps<40);
  state=await invoke(prompt,{previousProgress:JSON.parse(JSON.stringify(state.progress))});
 }
 assert.equal(state.status,"COMPLETE");assert.equal(sections,3);assert.equal(whole,1);assert.equal(groupOver,1);
 assert.deepEqual(seen,[0,1,2,3,4,5,6,7,8]);
 assert.equal(state.result.research_status,"SUPPORTED");
});


test("local source relevance does not reverse a saved global citation or discard its exact reason",async()=>{
 const {a,b,c,ids,prompt}=sourceFixture();
 const {beginResearcherSourceCoverageRepair,beginResearcherSectionAssessment}=require("../control/role-work-item/adapters/researcher-work-item-adapter.js");
 const saved=beginResearcherSourceCoverageRepair(prompt,ids,supported("guide",[a.evidence_id],[c.evidence_id]));
 const initial=beginResearcherSectionAssessment(prompt,ids,supported("prior",[a.evidence_id,b.evidence_id],[c.evidence_id]),saved);
 const rows=[{item_id:"req-0",disposition:"supported",evidence_refs:[a.evidence_id],reason:"Use supported"},
 {item_id:"req-1",disposition:"unresolved",evidence_refs:[a.evidence_id,b.evidence_id],quote:a.data.excerpt,reason:"SOURCE_LOCAL_RELEVANCE: Guide does not establish the license requirement"},
 {item_id:"req-2",disposition:"directive",evidence_refs:[],reason:"Citation directive"}];
 let compared=false;
 const fn=async p=>{
  const x=JSON.parse(p.user);
  if(x.section_requirement){const n=Number(x.section_requirement.id.slice(4));const r=n===0?supported("Use finding",[a.evidence_id]):n===1?{...result("License remains unresolved",[b.evidence_id]),rejected_source_refs:[a.evidence_id]}:result("Citation directive");return{status:"COMPLETE",result:{...r,requirement_item_coverage:[rows[n]]}};}
  compared=true;assert.equal(x.local_source_rejections.length,1);assert.equal(x.local_source_rejections[0].evidence_id,a.evidence_id);assert.equal(x.local_source_rejections[0].item_id,"req-1");
  assert.equal(x.local_source_rejections[0].quote,a.data.excerpt);assert.ok(x.verified_primary_sources.some(r=>r.evidence_id===a.evidence_id));
  return{status:"COMPLETE",result:{...result("Use supported; license remains unresolved",[a.evidence_id,b.evidence_id]),rejected_source_refs:[c.evidence_id],bound_version:"v1",requirement_item_coverage:rows}};
 };
 const invoke=baseResearcherContinuationInvoke(fn,ids);let next={status:"CONTINUE",progress:initial};let steps=0;
 while(next.status==="CONTINUE"){assert.ok(++steps<8);next=await invoke(prompt,{previousProgress:JSON.parse(JSON.stringify(next.progress))});}
 assert.ok(compared);assert.equal(next.result.research_status,"INSUFFICIENT_EVIDENCE");assert.ok(next.result.evidence_refs.includes(a.evidence_id));assert.ok(!next.result.rejected_source_refs.includes(a.evidence_id));
});

test("explicit requirement resolution retains original finding and rejects unrelated or fabricated proof",async()=>{
 const {a,b,c,ids,prompt}=sourceFixture();
 const {beginResearcherSourceCoverageRepair,beginResearcherSectionAssessment}=require("../control/role-work-item/adapters/researcher-work-item-adapter.js");
 const saved=beginResearcherSourceCoverageRepair(prompt,ids,supported("guide",[a.evidence_id],[c.evidence_id]));
 const initial=beginResearcherSectionAssessment(prompt,ids,supported("prior",[a.evidence_id,b.evidence_id],[c.evidence_id]),saved);
 const row=(item_id,disposition,evidence_refs=[],reason="Scoped judgment",quote)=>({item_id,disposition,evidence_refs,reason,...(quote===undefined?{}:{quote})});
 for(const mode of ["proved","other-open","forged","wrong-item"]){
  let first=true,oldDigest;
  const invoke=baseResearcherContinuationInvoke(async p=>{
   const x=JSON.parse(p.user);
   if(x.section_requirement?.id==="req-0"){
    if(first){first=false;return{status:"CONTINUE",progress:{completed_result:{...result("Earlier use condition unresolved",[a.evidence_id]),requirement_item_coverage:[row("req-0","unresolved",[a.evidence_id])]}}};}
    return{status:"COMPLETE",result:{...supported("Use established by guide",[a.evidence_id]),requirement_item_coverage:[row("req-0","supported",[a.evidence_id])]}};
   }
   if(x.section_requirement?.id==="req-1")return{status:"COMPLETE",result:{...(mode==="other-open"?result("Independent license remains unresolved",[b.evidence_id]):supported("License established",[b.evidence_id])),requirement_item_coverage:[row("req-1",mode==="other-open"?"unresolved":"supported",[b.evidence_id])]}};
   if(x.section_requirement?.id==="req-2")return{status:"COMPLETE",result:{...result("Citation directive"),requirement_item_coverage:[row("req-2","directive")]}};
   oldDigest=x.section_decisions[0].findings[0].digest;
   const resolved=row("req-0","supported",[a.evidence_id],"REQUIREMENT_RESOLUTION:"+(mode==="wrong-item"?x.section_decisions[1].findings[0].digest:oldDigest)+": v1 use condition is established by the admitted guide",mode==="forged"?"invented quote":a.data.excerpt);
   return{status:"COMPLETE",result:{...(mode==="other-open"?{...result("Use resolved; license still open",[a.evidence_id,b.evidence_id]),bound_version:"v1",rejected_source_refs:[c.evidence_id]}:supported("Both requirements resolved",[a.evidence_id,b.evidence_id],[c.evidence_id])),requirement_item_coverage:[resolved,row("req-1",mode==="other-open"?"unresolved":"supported",[b.evidence_id]),row("req-2","directive")]}};
  },ids);
  let next={status:"CONTINUE",progress:structuredClone(initial)};
  for(let i=0;i<4;i++)next=await invoke(prompt,{previousProgress:JSON.parse(JSON.stringify(next.progress))});
  const restored=JSON.parse(JSON.stringify(next.progress));
  if(["forged","wrong-item"].includes(mode)){await assert.rejects(invoke(prompt,{previousProgress:restored}),/RESEARCH_RECOVERY_SECTION_(RESOLUTION|CONSISTENCY)_INVALID/);continue;}
  const out=await invoke(prompt,{previousProgress:structuredClone(restored)});
  const replay=await invoke(prompt,{previousProgress:structuredClone(restored)});
  assert.deepEqual(out,replay);assert.equal(out.status,"COMPLETE");
  assert.equal(out.result.research_status,mode==="other-open"?"INSUFFICIENT_EVIDENCE":"SUPPORTED");
  assert.ok(out.result.answer.includes("Earlier use condition unresolved"));assert.ok(out.result.answer.includes(oldDigest));
 }
});


test("identical wording for distinct authenticated requirements reaches semantic comparison without replay",async()=>{
 const {a,b,c,ids,prompt}=sourceFixture();
 const {beginResearcherSourceCoverageRepair,beginResearcherSectionAssessment}=require("../control/role-work-item/adapters/researcher-work-item-adapter.js");
 const saved=beginResearcherSourceCoverageRepair(prompt,ids,supported("guide",[a.evidence_id],[c.evidence_id]));
 const initial=beginResearcherSectionAssessment(prompt,ids,supported("prior",[a.evidence_id,b.evidence_id],[c.evidence_id]),saved);
 const row=(id,disposition,refs=[])=>({item_id:id,disposition,evidence_refs:refs,reason:"Scoped judgment"});
 const rows=[row("req-0","supported",[a.evidence_id]),row("req-1","supported",[b.evidence_id]),row("req-2","directive")];
 let sectionCalls=0,comparisonCalls=0;
 const invoke=baseResearcherContinuationInvoke(async p=>{
  const x=JSON.parse(p.user);
  if(x.section_requirement){const n=sectionCalls++;return{status:"COMPLETE",result:{...(n===2?result("Citation directive"):supported("Shared condition",rows[n].evidence_refs)),requirement_item_coverage:[rows[n]]}};}
  comparisonCalls++;
  assert.deepEqual(x.shared_finding_groups.map(g=>g.map(r=>r.item_id)),[["req-0","req-1"]]);
  assert.notEqual(x.shared_finding_groups[0][0].digest,x.shared_finding_groups[0][1].digest);
  assert.deepEqual(x.section_comparison_material.map(r=>r.evidence_refs),[[a.evidence_id],[b.evidence_id]]);
  return{status:"COMPLETE",result:{...result("Second requirement needs more evidence",[a.evidence_id,b.evidence_id]),rejected_source_refs:[c.evidence_id],bound_version:"v1",requirement_item_coverage:[rows[0],row("req-1","unresolved",[b.evidence_id]),rows[2]]}};
 },ids);
 let next={status:"CONTINUE",progress:initial};
 for(let n=0;next.status==="CONTINUE";n++){assert.ok(n<5);next=await invoke(prompt,{previousProgress:structuredClone(next.progress)});}
 assert.equal(sectionCalls,3);assert.equal(comparisonCalls,1);assert.equal(next.status,"COMPLETE");
 assert.equal(next.result.research_status,"INSUFFICIENT_EVIDENCE");assert.equal(next.result.answer.split("Shared condition").length,3);
});


test("R4 measurement resumes the authenticated all-section cross-item stop, but rejects other effects and repeated same-item work",()=>{
 const {assertSectionResume}=require("../../scripts/review-saved-r4.cjs");
 const info={head:"b".repeat(40),model:"qwen",original_input_digest:"c".repeat(64)};
 const previousInput={...info,head:"a".repeat(40),resumed_measurement_head:"d".repeat(40),resumed_progress_sha256:"e".repeat(64),prior_settled_calls:2,retained_sections:1};
 const base={binding:"binding",origin:"saved_assessment",base:{answer:"prior"},unresolved:[],sections:[],pending:[]};
 const progress={evidence_refs:["E1","E2"],research_recovery:{requirement_ledger:{items:[{id:"req-0"},{id:"req-1"}]},section_assembly:base}};
 const saved={status:"CONTINUE",calls:2,progress:structuredClone(progress)};
 saved.progress.research_recovery.section_assembly.sections=["req-0","req-1"].map((id,i)=>({item_id:id,parts:[{item_id:id,digest:String(i+1).repeat(64),result:{answer:"Shared condition"},coverage:{disposition:"supported"}}]}));
 const previousCalls=[1,2].map(call=>({call,model:"qwen",phase:"REQUIREMENT_SECTION"}));
 const input={failure:{code:"NO_SEMANTIC_PROGRESS"},previousInput,info,saved,previousCalls,progress};
 assert.equal(assertSectionResume(input).storedAssembly.sections.length,2);
 for(const change of [x=>x.failure.code="TRANSPORT_FAILED",x=>x.previousCalls.pop(),x=>x.previousInput.original_input_digest="different",x=>x.saved.progress.research_recovery.section_assembly.sections.pop(),x=>x.saved.progress.research_recovery.section_assembly.pending.push({}),x=>x.saved.progress.research_recovery.section_assembly.sections[1].parts[0].result.answer="Different",x=>x.saved.progress.research_recovery.section_assembly.sections[0].parts.push(structuredClone(x.saved.progress.research_recovery.section_assembly.sections[0].parts[0]))]){
  const bad=structuredClone(input);change(bad);assert.throws(()=>assertSectionResume(bad));
 }
});


test("authenticated saved consistency starts in existing bounded comparison without whole-task dispatch",async()=>{
 const {a,b,c,ids,prompt}=sourceFixture();
 const {beginResearcherSourceCoverageRepair,beginResearcherSectionAssessment}=require("../control/role-work-item/adapters/researcher-work-item-adapter.js");
 const saved=beginResearcherSourceCoverageRepair(prompt,ids,supported("guide",[a.evidence_id],[c.evidence_id]));
 const initial=beginResearcherSectionAssessment(prompt,ids,supported("prior",[a.evidence_id,b.evidence_id],[c.evidence_id]),saved);
 const rows=[{item_id:"req-0",disposition:"supported",evidence_refs:[a.evidence_id],reason:"Use supported"},{item_id:"req-1",disposition:"supported",evidence_refs:[b.evidence_id],reason:"License supported"},{item_id:"req-2",disposition:"directive",evidence_refs:[],reason:"Citation directive"}];
 let sectionCalls=0,whole=0;const scoped=[];
 const fn=async p=>{
  const x=JSON.parse(p.user);
  if(x.section_requirement){const n=sectionCalls++;return {status:"COMPLETE",result:{...(n===2?result("Citation rule"):supported("Actual finding "+n,rows[n].evidence_refs)),requirement_item_coverage:[rows[n]]}};}
  if(!x.consistency_scope){whole++;assert.fail("whole-task consistency must not be dispatched");}
  const n=Number(x.consistency_scope.item_id.slice(4));assert.deepEqual(p.researchRequirementItemIds,[rows[n].item_id]);
  assert.ok(x.section_comparison_material.length<=2);
  assert.equal(x.consistency_scope.group_count,2);
  assert.ok(x.section_decisions.length<=2);
  assert.ok(x.section_decisions.some(s=>s.item_id===rows[n].item_id));
  scoped.push(n);
  return {status:"COMPLETE",result:{...supported("Comparison "+n,n===2?[]:rows[n].evidence_refs,n===0?[c.evidence_id]:[]),requirement_item_coverage:[rows[n]]}};
 };
 const invoke=baseResearcherContinuationInvoke(fn,ids,{scopedSavedConsistency:true});
 let next={status:"CONTINUE",progress:initial},steps=0;
 while(next.status==="CONTINUE"){assert.ok(steps++<16);next=await invoke(prompt,{previousProgress:JSON.parse(JSON.stringify(next.progress))});}
 assert.equal(next.status,"COMPLETE");assert.equal(next.result.research_status,"SUPPORTED");assert.equal(whole,0);assert.equal(sectionCalls,3);assert.deepEqual(scoped,[0,0,1,1,2,2]);
 assert.ok(next.result.answer.includes("Actual finding 0"));assert.ok(next.result.answer.includes("Comparison 2"));
});


test("settled incomplete model response narrows existing consistency scopes without regenerating sections",async()=>{
 const {a,b,c,ids,prompt}=sourceFixture();
 const {beginResearcherSourceCoverageRepair,beginResearcherSectionAssessment}=require("../control/role-work-item/adapters/researcher-work-item-adapter.js");
 const saved=beginResearcherSourceCoverageRepair(prompt,ids,supported("guide",[a.evidence_id],[c.evidence_id]));
 const initial=beginResearcherSectionAssessment(prompt,ids,supported("prior",[a.evidence_id,b.evidence_id],[c.evidence_id]),saved);
 const rows=[{item_id:"req-0",disposition:"supported",evidence_refs:[a.evidence_id],reason:"Use supported"},{item_id:"req-1",disposition:"supported",evidence_refs:[b.evidence_id],reason:"License supported"},{item_id:"req-2",disposition:"directive",evidence_refs:[],reason:"Citation directive"}];
 const findings=["A".repeat(1100),"B".repeat(1100),"Citation rule"];
 const seen=[];let sections=0,whole=0,groupOver=0;
 const oversized=()=>Object.assign(Error("incomplete"),{code:"COMMAND_GATE_INCOMPLETE_RESPONSE",meta:{completion_kind:"OUTPUT_LIMIT"}});
 const invoke=baseResearcherContinuationInvoke(async p=>{
  const x=JSON.parse(p.user);
  if(x.section_requirement){const n=sections++;return{status:"COMPLETE",result:{...(n===2?result(findings[n]):supported(findings[n],rows[n].evidence_refs)),requirement_item_coverage:[rows[n]]}};}
  if(!x.consistency_scope){whole++;throw oversized();}
  const q=x.consistency_scope,n=Number(q.item_id.slice(4));
  if(q.group>0){
   assert.ok(x.completed_pair_comparisons.length>0);
   assert.ok(x.completed_pair_comparisons.every(r=>r.range.group<q.group&&typeof r.receipt==="string"&&r.coverage.every(c=>!Object.hasOwn(c,"reason"))));
  }
  if(n===0&&q.group===0&&q.window===null){groupOver++;throw oversized();}
  if(q.window!==null){
   assert.equal(x.section_comparison_material.length,2);
   for(const f of x.section_comparison_material){const k=Number(f.item_id.slice(4));assert.equal(f.finding,findings[k].slice(f.finding_range.start,f.finding_range.end));}
   assert.ok(x.section_comparison_material.every(f=>f.finding.length<=512));
   seen.push(q.window);
  }
  return{status:"COMPLETE",result:{...supported("Consistency "+n+" group "+q.group+" window "+q.window,rows[n].evidence_refs,n===0?[c.evidence_id]:[]),requirement_item_coverage:[rows[n]]}};
 },ids);
 let state={status:"CONTINUE",progress:initial};let steps=0;
 while(state.status==="CONTINUE"){
  assert.ok(++steps<40);
  state=await invoke(prompt,{previousProgress:JSON.parse(JSON.stringify(state.progress))});
 }
 assert.equal(state.status,"COMPLETE");assert.equal(sections,3);assert.equal(whole,1);assert.equal(groupOver,1);
 assert.deepEqual(seen,[0,1,2,3,4,5,6,7,8]);
 assert.equal(state.result.research_status,"SUPPORTED");
});


test("saved R4 failure diagnostic retains safe completion kind and measured tokens",()=>{
 const {safeMeasurementError}=require("../../scripts/review-saved-r4.cjs");
 const result=safeMeasurementError({code:"COMMAND_GATE_INCOMPLETE_RESPONSE",meta:{completion_kind:"REASONING_ONLY",telemetry:{prompt_tokens:1024,completion_tokens:99,total_tokens:1123,content:"private"}}});assert.equal(result.completion_kind,"REASONING_ONLY");assert.equal(result.prompt_tokens,1024);assert.equal(result.completion_tokens,99);assert.equal(result.total_tokens,1123);assert.equal(Object.hasOwn(result,"content"),false);
});


test("first comparison recovery authenticates the unchanged original sections and only an empty failed comparison",()=>{
 const {assertFirstComparisonResume}=require("../../scripts/review-saved-r4.cjs");
 const info={head:"b".repeat(40),model:"qwen38",resumed_progress_sha256:"a".repeat(64)},failedInput={...info,head:"a".repeat(40)};
 const originalProgress={remaining_work:"Assess sections",evidence_refs:["EVI_1"],research_recovery:{section_assembly:{sections:[{item_id:"req-0",parts:[{digest:"c".repeat(64)}]}]}}};
 const progress=structuredClone(originalProgress);progress.remaining_work="Compare";progress.research_recovery.section_assembly.consistency={binding:"d".repeat(64),completed:[],pending:[],initial:null};
 const failedSaved={status:"CONTINUE",calls:0,progress},failure={code:"COMMAND_GATE_INCOMPLETE_RESPONSE"},failures=[{call:1,model:"qwen38",phase:"SECTION_CONSISTENCY",attempt_kind:"NORMAL",code:failure.code,user_sha256:"e".repeat(64),duration_ms:20}];
 const args={info,originalProgress,failedInput,failedSaved,failure,failures};assert.deepEqual(assertFirstComparisonResume(args),progress);
 assert.throws(()=>assertFirstComparisonResume({...args,failedSaved:{...failedSaved,calls:1}}));
 const changed=structuredClone(failedSaved);changed.progress.research_recovery.section_assembly.sections[0].parts[0].digest="f".repeat(64);assert.throws(()=>assertFirstComparisonResume({...args,failedSaved:changed}));
 assert.throws(()=>assertFirstComparisonResume({...args,failure:{code:"NETWORK_TIMEOUT"}}));
});

test("scoped consistency repairs one settled local validation failure without repeating sections or admitting invalid coverage",async()=>{
 const {a,b,c,ids,prompt}=sourceFixture();
 const {beginResearcherSourceCoverageRepair,beginResearcherSectionAssessment}=require("../control/role-work-item/adapters/researcher-work-item-adapter.js");
 for(const persistInvalid of [false,true]){
  const saved=beginResearcherSourceCoverageRepair(prompt,ids,supported("guide",[a.evidence_id],[c.evidence_id]));
  const initial=beginResearcherSectionAssessment(prompt,ids,supported("prior",[a.evidence_id,b.evidence_id],[c.evidence_id]),saved);
  const rows=[{item_id:"req-0",disposition:"supported",evidence_refs:[a.evidence_id],reason:"Use supported"},{item_id:"req-1",disposition:"supported",evidence_refs:[b.evidence_id],reason:"License supported"},{item_id:"req-2",disposition:"directive",evidence_refs:[],reason:"Citation directive"}];
  let sections=0,pairs=0,repairs=0,firstScope;
  const invoke=baseResearcherContinuationInvoke(async p=>{
   const x=JSON.parse(p.user);
   if(x.section_requirement){const n=sections++;return {status:"COMPLETE",result:{...(n===2?result("Citation rule"):supported("Actual finding "+n,rows[n].evidence_refs)),requirement_item_coverage:[rows[n]]}};}
   assert.ok(x.consistency_scope);
   const n=Number(x.consistency_scope.item_id.slice(4));
   const feedback=x.section_consistency_validation_feedback;
   if(feedback){
    repairs++;assert.deepEqual(x.consistency_scope,firstScope);
    assert.deepEqual(feedback.fields,["item_id"]);
    assert.equal(feedback.rejected_output_data_only.requirement_item_coverage[0].item_id,"req-1");
   }else{pairs++;if(pairs===1)firstScope=structuredClone(x.consistency_scope);}
   const invalid=pairs===1&&(!feedback||persistInvalid);
   return {status:"COMPLETE",result:{...supported("Comparison "+n,n===2?[]:rows[n].evidence_refs,n===0?[c.evidence_id]:[]),requirement_item_coverage:[invalid?{...rows[n],item_id:"req-1"}:rows[n]]}};
  },ids,{scopedSavedConsistency:true});
  const run=async()=>{let next={status:"CONTINUE",progress:initial},steps=0;while(next.status==="CONTINUE"){assert.ok(steps++<16);next=await invoke(prompt,{previousProgress:structuredClone(next.progress)});}return next;};
  if(persistInvalid){await assert.rejects(run(),e=>e.code==="RESEARCH_RECOVERY_SECTION_CONSISTENCY_INVALID"&&e.meta.consistency_fields.includes("item_id"));assert.equal(pairs,1);}
  else{const next=await run();assert.equal(next.result.research_status,"SUPPORTED");assert.equal(pairs,6);}
  assert.equal(sections,3);assert.equal(repairs,1);
 }
});

test("settled scoped comparison recovery authenticates the saved observation and exact historical prompt without model replay",()=>{
 const {assertSettledComparisonResume,bindSettledComparisonObservation}=require("../../scripts/review-saved-r4.cjs");
 const crypto=require("node:crypto");
 const info={head:"b".repeat(40),model:"qwen38",original_input_digest:"a".repeat(64)};
 const base={binding:"binding",completed:[],pending:[],initial:null};
 const originalProgress={remaining_work:"Compare",research_recovery:{section_assembly:{sections:[{item_id:"req-0"}],consistency:base}}};
 const saved={status:"CONTINUE",calls:0,progress:structuredClone(originalProgress)};
 saved.progress.remaining_work="Narrow";
 saved.progress.research_recovery.section_assembly.consistency.scope={binding:"c".repeat(64),group:0,part:0,window:0,receipts:[]};
 const scope={item_id:"req-0",group:0,part:0,window:0};
 const old={consistency_scope:scope,step_policy:"Before Do not regenerate sections. After"};
 const user_sha256=crypto.createHash("sha256").update(JSON.stringify(old)).digest("hex");
 const row={call:1,phase:"SECTION_CONSISTENCY",attempt_kind:"NORMAL",model:"qwen38",duration_ms:10,user_sha256,content:JSON.stringify({status:"COMPLETE",result:{requirement_item_coverage:[{item_id:"req-0"},{item_id:"req-0"}]}})};
 const input={info,originalProgress,failedInput:{...info,head:"d".repeat(40)},saved,failure:{code:"RESEARCH_RECOVERY_SECTION_CONSISTENCY_INVALID"},previousCalls:[row]};
 const recovered=assertSettledComparisonResume(input);
 assert.deepEqual(recovered.progress,saved.progress);
 const current={consistency_scope:scope,completed_pair_comparisons:[],step_policy:"Before Do not regenerate sections or completed pair rationales; completed_pair_comparisons are authenticated prior comparison receipts retained in full by the runtime. Compare the current supplied pair; do not infer missing evidence or erase any earlier contradiction, rejection or unknown. After"};
 assert.deepEqual(bindSettledComparisonObservation(JSON.stringify(current),recovered.observation),JSON.parse(row.content));
 assert.throws(()=>bindSettledComparisonObservation(JSON.stringify({...current,step_policy:current.step_policy+" Different"}),row));
 for(const change of [x=>x.failure.code="TRANSPORT_FAILED",x=>x.saved.calls=1,x=>x.previousCalls.push(row),x=>x.saved.progress.research_recovery.section_assembly.sections.push({item_id:"req-1"}),x=>x.failedInput.original_input_digest="wrong"]){const bad=structuredClone(input);change(bad);assert.throws(()=>assertSettledComparisonResume(bad));}
});
