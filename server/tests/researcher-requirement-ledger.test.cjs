"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {makeResearcherContinuationInvoke:baseResearcherContinuationInvoke,decomposeRequirementItems,COVERAGE_REQUIRED_CODE}=require("../control/role-work-item/adapters/researcher-work-item-adapter.js");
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
const R4_TASK="Research the official Node.js v24.20.0 test runner and CLI documentation. Establish whether selective execution by test name is supported natively, its actual matching and nested-test behavior, whether this avoids adding a new test framework for our targeted regression use, and the relevant version and license evidence. Cite retrieved primary-source URLs and distinguish any uncertainty. No changes or tests.";
const {makeToolResult}=require("../control/read-only-tool-runtime.js");
const {verifySourceBoundary}=require("../control/source-verifier.js");

function verifyFor(r){
  return makeToolResult("source.verify",verifySourceBoundary({evidenceId:r.evidence_id,sourceType:"TOOL_RESULT:authority.github.read",sourceRef:r.data.source_ref,payload:r.data,integrityDigest:r.integrity.result_sha256,args:{expected_source_ref:r.data.source_ref,expected_version:r.data.version,required_quote:r.data.excerpt}}));
}
function readSource(path,excerpt,version="v1"){
  return makeToolResult("authority.github.read",{path,source_ref:`https://github.com/example/repo/blob/${version}/${path}`,version,revision:"rev",excerpt,retrieval_status:"VERIFIED_BLOB"});
}
function packet(taskText,rows){
  const task={original_system:"sys",original_user:JSON.stringify({task:taskText}),completed_tool_observations:[{round:0,results:rows.map(r=>({request:{tool:r.tool},result:r}))}],registered_tool_evidence:[]};
  return {system:"existing",user:JSON.stringify({task,registered_evidence:[]})};
}
const withQuote=(answer,excerpt)=>answer+"\nSource quote: "+JSON.stringify(excerpt);
const cov=rows=>rows;
const sup=(answer,refs,rejected=[],extra={})=>({research_status:"SUPPORTED",answer,evidence_refs:refs,rejected_source_refs:rejected,contradictions:[],bound_version:"v1",...extra});
const insuff=(answer,refs=[],rejected=[],extra={})=>({research_status:"INSUFFICIENT_EVIDENCE",answer,evidence_refs:refs,rejected_source_refs:rejected,contradictions:[],bound_version:null,...extra});

test("R4-shaped request decomposes into factual and directive items",()=>{
  const items=decomposeRequirementItems({task:R4_TASK});
  assert.deepEqual(items.map(i=>i.text),[
    "Research the official Node.js v24.20.0 test runner and CLI documentation.",
    "Establish whether selective execution by test name is supported natively,",
    "its actual matching and nested-test behavior,",
    "whether this avoids adding a new test framework for our targeted regression use,",
    "and the relevant version and license evidence.",
    "Cite retrieved primary-source URLs and distinguish any uncertainty.",
    "No changes or tests.",
  ]);
});

test("decomposition keeps versions, file names and decimal numbers intact",()=>{
  const items=decomposeRequirementItems({task:"Check package.json for lodash@4.17.21 and Python 3.12.1 support. Report v2.0."});
  assert.deepEqual(items.map(i=>i.text),["Check package.json for lodash@4.17.21 and Python 3.12.1 support.","Report v2.0."]);
  const ja=decomposeRequirementItems({task:"Node.js v24.20.0の公式文書を確認する。ライセンスを引用する。"});
  assert.deepEqual(ja.map(i=>i.text),["Node.js v24.20.0の公式文書を確認する。","ライセンスを引用する。"]);
});

test("decomposeRequirementItems supports Japanese clause punctuation",()=>{
  const items=decomposeRequirementItems({task:"公式文書で機能の有無、対象バージョン、利用許諾条件を確認し、引用してください。"});
  assert.equal(items.length,4);
  assert.match(items[0].text,/機能の有無/);
  assert.match(items[2].text,/利用許諾条件/);
});

test("strict ledger fails closed when final SUPPORTED leaves a requirement unresolved",async()=>{
  const doc=readSource("doc/guide.md","feature alpha is documented");
  const lic=readSource("LICENSE","Permission is hereby granted, free of charge, to any person obtaining a copy");
  const rows=[doc,lic,verifyFor(doc),verifyFor(lic)],ids=rows.map(r=>r.evidence_id);
  const prompt=packet("feature presence; license terms; version pin",rows);
  let correctionSeen=false;
  const invoke=makeResearcherContinuationInvoke(async p=>{
    const x=JSON.parse(p.user);
    if(x.evidence_pages){
      return {status:"COMPLETE",result:{...sup("Page supports feature alpha only",[doc.evidence_id]),requirement_item_coverage:cov([
        {item_id:"req-0",disposition:"supported",evidence_refs:[doc.evidence_id]},
        {item_id:"req-1",disposition:"page_local_absence"},
        {item_id:"req-2",disposition:"page_local_absence"},
      ])}};
    }
    if(x.unaccounted_source?.path==="LICENSE"){
      return {status:"COMPLETE",result:{...sup(withQuote("License grant observed",lic.data.excerpt),[doc.evidence_id,lic.evidence_id]),source_quote_lines:["L1"],requirement_item_coverage:cov([{item_id:"req-1",disposition:"supported",evidence_refs:[lic.evidence_id]}])}};
    }
    if(x.runtime_requirement_ledger_feedback){correctionSeen=true;return {status:"COMPLETE",result:insuff("still unsupported version",[doc.evidence_id,lic.evidence_id],[],{requirement_item_coverage:cov([{item_id:"req-2",disposition:"unresolved"}])})};}
    return {status:"COMPLETE",result:sup("unsupported SUPPORTED claim",[doc.evidence_id,lic.evidence_id],[],{requirement_item_coverage:cov([
      {item_id:"req-0",disposition:"supported",evidence_refs:[doc.evidence_id]},
      {item_id:"req-1",disposition:"supported",evidence_refs:[lic.evidence_id]},
      {item_id:"req-2",disposition:"unresolved"},
    ])})};
  },ids,{ledgerFeedbackHandler:true});
  let progress={},out;
  do{out=await invoke(prompt,{previousProgress:progress});progress=out.progress||progress;}while(out.status==="CONTINUE");
  assert.equal(correctionSeen,true);
  assert.equal(out.result.research_status,"INSUFFICIENT_EVIDENCE");
});

test("partial page success cannot become whole-task SUPPORTED without strict coverage reconciliation",async()=>{
  const doc=readSource("doc/guide.md","only partial evidence");
  const rows=[doc,verifyFor(doc)],ids=rows.map(r=>r.evidence_id);
  const prompt=packet("single combined requirement",rows);
  let synth=0;
  const invoke=makeResearcherContinuationInvoke(async p=>{
    const x=JSON.parse(p.user);
    if(x.evidence_pages)return {status:"COMPLETE",result:{...sup("page slice",[doc.evidence_id]),requirement_item_coverage:cov([{item_id:"req-0",disposition:"supported",evidence_refs:[doc.evidence_id]}])}};
    synth++;
    return {status:"COMPLETE",result:insuff("honest insufficient whole task",[doc.evidence_id],[],{requirement_item_coverage:cov([{item_id:"req-0",disposition:"unresolved"}])})};
  },ids);
  let progress={},out;
  do{out=await invoke(prompt,{previousProgress:progress});progress=out.progress;}while(out.status==="CONTINUE");
  assert.equal(out.status,"COMPLETE");
  assert.equal(out.result.research_status,"INSUFFICIENT_EVIDENCE");
  assert.equal(synth,1);
});

test("ledger correction runs once then fails closed when correction keeps duplicate invalid IDs",async()=>{
  const doc=readSource("doc/guide.md","supported text");
  const rows=[doc,verifyFor(doc)],ids=rows.map(r=>r.evidence_id);
  const prompt=packet("require evidence",rows);
  let corrections=0;
  const invoke=makeResearcherContinuationInvoke(async p=>{
    const x=JSON.parse(p.user);
    if(x.runtime_requirement_ledger_feedback){corrections++;return {status:"COMPLETE",result:sup("duplicate invalid partition",[doc.evidence_id,doc.evidence_id])};}
    if(x.evidence_pages)return {status:"COMPLETE",result:{...sup("supported page",[doc.evidence_id]),requirement_item_coverage:cov([{item_id:"req-0",disposition:"supported",evidence_refs:[doc.evidence_id]}])}};
    return {status:"COMPLETE",result:insuff("dropped support",[] ,[],{research_status:"INSUFFICIENT_EVIDENCE"})};
  },ids,{ledgerFeedbackHandler:true});
  await assert.rejects(async()=>{
    let progress={},out;
    do{out=await invoke(prompt,{previousProgress:progress});progress=out.progress;}while(out.status==="CONTINUE");
  },/RESEARCH_RECOVERY_REQUIREMENT_LEDGER_INCOMPLETE/);
  assert.equal(corrections,1);
});

test("completed_source_ids reuse skips a second model call for the next source",async()=>{
  const {beginResearcherSourceCoverageRepair}=require("../control/role-work-item/adapters/researcher-work-item-adapter.js");
  const a=readSource("guide.md","guide body");
  const b=readSource("LICENSE","Permission is hereby granted, free of charge, to any person obtaining a copy");
  const rows=[a,b,verifyFor(a),verifyFor(b)],ids=rows.map(r=>r.evidence_id);
  const prompt=packet("guide and license",rows);
  const previous=beginResearcherSourceCoverageRepair(prompt,ids,sup("guide only",[a.evidence_id]));
  previous.research_recovery.requirement_ledger.validated_source_findings[b.evidence_id]=
    sup(withQuote("cached license",b.data.excerpt),[b.evidence_id]);
  previous.research_recovery.source_repair.completed_source_ids=[b.evidence_id];
  previous.research_recovery.source_repair.target=b.evidence_id;
  let calls=0;
  const invoke=makeResearcherContinuationInvoke(async p=>{
    calls++;assert.fail("must reuse validated finding without another model call");
  },ids);
  const out=await invoke(prompt,{previousProgress:previous});
  assert.equal(calls,0);
  assert.equal(out.status,"COMPLETE");
  assert.ok(out.result.evidence_refs.includes(b.evidence_id));
});

test("Japanese multi-requirement request keeps earlier support under later page gaps",async()=>{
  const doc=readSource("doc/ja.md","機能は有効です");
  const lic=readSource("LICENSE","著作権表示およびMIT条件");
  const rows=[doc,lic,verifyFor(doc),verifyFor(lic)],ids=rows.map(r=>r.evidence_id);
  const task="公式文書で機能の有無、対象バージョン、利用許諾条件を確認し、引用してください。";
  const prompt=packet(task,rows);
  const items=decomposeRequirementItems({task:task});
  const invoke=makeResearcherContinuationInvoke(async p=>{
    const x=JSON.parse(p.user);
    if(x.evidence_pages?.length){
      const n=(x.completed_page_findings?.length||0)+1;
      if(n===1){
        return {status:"COMPLETE",result:{...sup("機能を確認",[doc.evidence_id]),requirement_item_coverage:cov([
          {item_id:items[0].id,disposition:"supported",evidence_refs:[doc.evidence_id]},
          {item_id:items[1].id,disposition:"page_local_absence"},
          {item_id:items[2].id,disposition:"page_local_absence"},
        ])}};
      }
      return {status:"COMPLETE",result:insuff("このページではバージョンは未対応",[],[],{requirement_item_coverage:cov([{item_id:items[1].id,disposition:"page_local_absence"}])})};
    }
    if(x.unaccounted_source?.path==="LICENSE"){
      return {status:"COMPLETE",result:{...sup(withQuote("MIT条件",lic.data.excerpt),[doc.evidence_id,lic.evidence_id]),source_quote_lines:["L1"],requirement_item_coverage:cov([{item_id:items[2].id,disposition:"supported",evidence_refs:[lic.evidence_id]}])}};
    }
    return {status:"COMPLETE",result:insuff("バージョンは未確認",[doc.evidence_id,lic.evidence_id],[],{requirement_item_coverage:cov([{item_id:items[1].id,disposition:"unresolved"}])})};
  },ids);
  let progress={},out;
  do{out=await invoke(prompt,{previousProgress:progress});progress=out.progress||progress;}while(out.status==="CONTINUE");
  assert.equal(out.result.research_status,"INSUFFICIENT_EVIDENCE");
  assert.ok(out.result.evidence_refs.includes(doc.evidence_id));
  assert.ok(out.result.evidence_refs.includes(lic.evidence_id));
  assert.equal(progress.research_recovery.requirement_ledger.items.find(i=>i.id===items[0].id).status,"supported");
});

test("Japanese license topic surfaces shared license_clauses on LICENSE repair",async()=>{
  const {beginResearcherSourceCoverageRepair}=require("../control/role-work-item/adapters/researcher-work-item-adapter.js");
  const {licenseRequirementClauses}=require("../control/source-document-kind.js");
  const doc=readSource("doc/ja.md","機能は有効です");
  const lic=readSource("LICENSE","著作権表示およびMIT条件");
  const rows=[doc,lic,verifyFor(doc),verifyFor(lic)],ids=rows.map(r=>r.evidence_id);
  const task="公式文書で機能の有無、対象バージョン、利用許諾条件を確認し、引用してください。";
  const prompt=packet(task,rows);
  const previous=beginResearcherSourceCoverageRepair(prompt,ids,insuff("pending license",[doc.evidence_id]));
  let sawLicense=false;
  const invoke=makeResearcherContinuationInvoke(async p=>{
    const x=JSON.parse(p.user);
    if(x.unaccounted_source?.path==="LICENSE"){
      sawLicense=true;
      assert.deepEqual(x.original_requirement.license_clauses,licenseRequirementClauses({task}));
      return {status:"COMPLETE",result:sup(withQuote("MIT条件",lic.data.excerpt),[lic.evidence_id])};
    }
    assert.fail("expected LICENSE repair invoke");
  },ids);
  await invoke(prompt,{previousProgress:previous});
  assert.ok(sawLicense);
});

test("Python Apache-2.0 docs: primary source must be cited or rejected in strict final",async()=>{
  const {beginResearcherSourceCoverageRepair}=require("../control/role-work-item/adapters/researcher-work-item-adapter.js");
  const doc=readSource("LICENSE.txt","Licensed under the Apache License, Version 2.0");
  const misc=readSource("README.md","unrelated overview");
  const rows=[doc,misc,verifyFor(doc),verifyFor(misc)],ids=rows.map(r=>r.evidence_id);
  const prompt=packet("Apache-2.0 license identity from Python project docs",rows);
  const previous=beginResearcherSourceCoverageRepair(prompt,ids,sup("doc only",[doc.evidence_id]));
  const invoke=makeResearcherContinuationInvoke(async p=>{
    const x=JSON.parse(p.user);
    if(x.cumulative_answer)return {status:"COMPLETE",result:sup("partition closed",[doc.evidence_id],[misc.evidence_id])};
    assert.equal(x.unaccounted_source.evidence_id,misc.evidence_id);
    return {status:"COMPLETE",result:insuff("misc unrelated",[],[misc.evidence_id])};
  },ids);
  let out=await invoke(prompt,{previousProgress:previous});
  while(out.status==="CONTINUE")out=await invoke(prompt,{previousProgress:out.progress});
  assert.equal(out.status,"COMPLETE");
  assert.ok(out.result.evidence_refs.includes(doc.evidence_id));
  assert.ok(out.result.rejected_source_refs.includes(misc.evidence_id));
});

test("resume mid-synthesis preserves ledger-supported items in checkpoint",async()=>{
  const doc=readSource("doc/test.md","--test-name-pattern documented");
  const rows=[doc,verifyFor(doc)],ids=rows.map(r=>r.evidence_id);
  const prompt=packet("filtering requirement",rows);
  let synthCalls=0;
  const invoke=makeResearcherContinuationInvoke(async p=>{
    const x=JSON.parse(p.user);
    if(x.evidence_pages)return {status:"COMPLETE",result:{...sup("page support",[doc.evidence_id]),requirement_item_coverage:cov([{item_id:"req-0",disposition:"supported",evidence_refs:[doc.evidence_id]}])}};
    if(x.synthesis_range){synthCalls++;if(synthCalls===1)return {status:"CONTINUE",progress:{completed_result:insuff("partial synthesis",[])}};}
    return {status:"COMPLETE",result:insuff("final insufficient",[doc.evidence_id],[],{requirement_item_coverage:cov([{item_id:"req-0",disposition:"supported",evidence_refs:[doc.evidence_id]}])})};
  },ids);
  let progress={},out;
  do{out=await invoke(prompt,{previousProgress:progress});progress=out.progress||progress;}while(out.status==="CONTINUE");
  assert.equal(out.result.research_status,"INSUFFICIENT_EVIDENCE");
  assert.deepEqual(progress.research_recovery.requirement_ledger.items[0].supporting_evidence_refs,[doc.evidence_id]);
});

test("recovery ledger calls pass researchRequirementItemIds to callModel",async()=>{
  const doc=readSource("doc/guide.md","body");
  const rows=[doc,verifyFor(doc)],ids=rows.map(r=>r.evidence_id);
  const prompt=packet("one requirement",rows);
  let seen=null;
  const invoke=makeResearcherContinuationInvoke(async p=>{
    seen=p.researchRequirementItemIds;
    return {status:"COMPLETE",result:insuff("page",[])};
  },ids);
  await invoke(prompt,{previousProgress:{}});
  assert.deepEqual(seen,["req-0"]);
});

test("missing requirement_item_coverage triggers one-shot coverage repair",async()=>{
  const doc=readSource("doc/guide.md","body");
  const rows=[doc,verifyFor(doc)],ids=rows.map(r=>r.evidence_id);
  const prompt=packet("one requirement",rows);
  let calls=0;
  const invoke=baseResearcherContinuationInvoke(async p=>{
    calls++;
    if(!stepPolicy(p).includes(COVERAGE_REQUIRED_CODE)&&!JSON.parse(p.user).runtime_requirement_coverage_repair){
      return {status:"COMPLETE",result:insuff("no coverage",[])};
    }
    return {status:"COMPLETE",result:insuff("with coverage",[],[],{requirement_item_coverage:cov([{item_id:"req-0",disposition:"page_local_absence"}])})};
  },ids);
  await invoke(prompt,{previousProgress:{}});
  assert.equal(calls,2);
});

test("directive rows allow SUPPORTED when factual items are supported",async()=>{
  const doc=readSource("doc/guide.md","native filtering documented");
  const rows=[doc,verifyFor(doc)],ids=rows.map(r=>r.evidence_id);
  const prompt=packet(R4_TASK,rows);
  const items=decomposeRequirementItems({task:R4_TASK});
  const factual=items.filter(i=>!/^(Cite retrieved|No changes)/i.test(i.text));
  const directives=items.filter(i=>/^(Cite retrieved|No changes)/i.test(i.text));
  const fullCoverage=()=>cov(
    factual.map(i=>({item_id:i.id,disposition:"supported",evidence_refs:[doc.evidence_id]})).concat(
      directives.map(i=>({item_id:i.id,disposition:"directive",reason:"instruction clause"}))
    )
  );
  const invoke=makeResearcherContinuationInvoke(async p=>{
    const x=JSON.parse(p.user);
    if(x.evidence_pages){
      return {status:"COMPLETE",result:sup("page fact",[doc.evidence_id],[],{requirement_item_coverage:fullCoverage()})};
    }
    return {status:"COMPLETE",result:sup("synthesis supported",[doc.evidence_id],[],{requirement_item_coverage:fullCoverage()})};
  },ids);
  let progress={},out;
  do{out=await invoke(prompt,{previousProgress:progress});progress=out.progress||progress;}while(out.status==="CONTINUE");
  assert.equal(out.result.research_status,"SUPPORTED");
  assert.equal(progress.research_recovery.requirement_ledger.items.find(i=>i.id===factual[0].id).status,"supported");
  assert.equal(progress.research_recovery.requirement_ledger.items.find(i=>i.id===directives[0].id).status,"directive");
});

test("directive label cannot erase a previously supported factual item",async()=>{
  const doc=readSource("doc/guide.md","fact");
  const rows=[doc,verifyFor(doc)],ids=rows.map(r=>r.evidence_id);
  const prompt=packet("factual check",rows);
  let pass=0;
  const invoke=makeResearcherContinuationInvoke(async p=>{
    pass++;
    if(pass===1)return {status:"COMPLETE",result:sup("supported",[doc.evidence_id],[],{requirement_item_coverage:cov([{item_id:"req-0",disposition:"supported",evidence_refs:[doc.evidence_id]}])})};
    return {status:"COMPLETE",result:sup("try directive",[doc.evidence_id],[],{requirement_item_coverage:cov([{item_id:"req-0",disposition:"directive",reason:"ignored"}])})};
  },ids);
  let progress={},out;
  do{out=await invoke(prompt,{previousProgress:progress});progress=out.progress||progress;}while(out.status==="CONTINUE"&&pass<2);
  assert.equal(progress.research_recovery.requirement_ledger.items[0].status,"supported");
  assert.deepEqual(progress.research_recovery.requirement_ledger.items[0].supporting_evidence_refs,[doc.evidence_id]);
});

test("all-directive ledger cannot finalize as SUPPORTED under strict accounting",async()=>{
  const doc=readSource("doc/guide.md","x");
  const rows=[doc,verifyFor(doc)],ids=rows.map(r=>r.evidence_id);
  const prompt=packet("Cite URLs. No changes or tests.",rows);
  const items=decomposeRequirementItems({task:"Cite URLs. No changes or tests."});
  const directiveCov=cov(items.map(i=>({item_id:i.id,disposition:"directive",reason:"instruction only"})));
  const invoke=makeResearcherContinuationInvoke(async p=>{
    if(JSON.parse(p.user).evidence_pages){
      return {status:"COMPLETE",result:sup("misleading",[doc.evidence_id],[],{requirement_item_coverage:directiveCov})};
    }
  if(JSON.parse(p.user).runtime_requirement_ledger_feedback){
      return {status:"COMPLETE",result:sup("still misleading",[doc.evidence_id],[],{requirement_item_coverage:directiveCov})};
    }
    return {status:"COMPLETE",result:sup("still misleading",[doc.evidence_id],[],{requirement_item_coverage:directiveCov})};
  },ids,{ledgerFeedbackHandler:true});
  await assert.rejects(async()=>{
    let progress={},out;
    do{out=await invoke(prompt,{previousProgress:progress});progress=out.progress||progress;}while(out.status==="CONTINUE");
  },/RESEARCH_RECOVERY_REQUIREMENT_LEDGER_INCOMPLETE/);
});
test("only cumulative synthesis calls request the synthesis output ceiling and ledger is sent once",async()=>{
  const doc=readSource("doc/guide.md","feature alpha is documented");
  const rows=[doc,verifyFor(doc)],ids=rows.map(r=>r.evidence_id);
  const prompt=packet("feature presence",rows);
  const seen=[];
  const invoke=makeResearcherContinuationInvoke(async p=>{
    const x=JSON.parse(p.user);
    seen.push({page:Boolean(x.evidence_pages),kind:p.workItemStepKind??"step",items:p.researchRequirementItemIds,dupLedger:Object.hasOwn(x,"requirement_ledger")});
    return {status:"COMPLETE",result:sup("feature alpha documented",[doc.evidence_id],[],{requirement_item_coverage:cov([{item_id:"req-0",disposition:"supported",evidence_refs:[doc.evidence_id]}])})};
  },ids);
  let progress={},out;
  do{out=await invoke(prompt,{previousProgress:progress});progress=out.progress||progress;}while(out.status==="CONTINUE");
  assert.equal(out.result.research_status,"SUPPORTED");
  assert.ok(seen.some(s=>s.page&&s.kind==="step"));
  assert.ok(seen.some(s=>!s.page&&s.kind==="synthesis"));
  assert.ok(seen.every(s=>Array.isArray(s.items)&&s.items[0]==="req-0"));
  assert.ok(seen.every(s=>s.dupLedger===false));
});

test("work-item system is step-invariant and run-stable user fields precede step data",async()=>{
  const doc=readSource("doc/guide.md","feature alpha is documented");
  const rows=[doc,verifyFor(doc)],ids=rows.map(r=>r.evidence_id);
  const prompt=packet("feature presence",rows);
  const calls=[];
  const invoke=makeResearcherContinuationInvoke(async p=>{
    calls.push(p);
    return {status:"COMPLETE",result:sup("feature alpha documented",[doc.evidence_id],[],{requirement_item_coverage:cov([{item_id:"req-0",disposition:"supported",evidence_refs:[doc.evidence_id]}])})};
  },ids);
  let progress={},out;
  do{out=await invoke(prompt,{previousProgress:progress});progress=out.progress||progress;}while(out.status==="CONTINUE");
  const steps=calls.filter(p=>Object.hasOwn(JSON.parse(p.user),"step_policy"));
  assert.ok(steps.length>=2,JSON.stringify(calls.map(p=>p.system.slice(0,40))));
  assert.equal(new Set(steps.map(p=>p.system)).size,1);
  for(const p of steps){
    const keys=Object.keys(JSON.parse(p.user));
    assert.deepEqual(keys.slice(0,2),["original_system","registered_evidence_ids"]);
    assert.equal(keys.at(-1),"step_policy");
  }
  const prefix=s=>s.slice(0,s.indexOf('"original_requirement"'));
  const prefixes=[...new Set(steps.map(p=>prefix(p.user).replace(/,"verified_primary_sources":.*$/,"").replace(/,$/,"")))];
  assert.equal(prefixes.length,1,prefixes.map(x=>x.slice(-160)).join(" || "));
});
