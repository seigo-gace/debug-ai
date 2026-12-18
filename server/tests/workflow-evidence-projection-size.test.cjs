"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {makeEvidenceRecord}=require("../control/evidence-registry.js");
const {makeToolResult,evidenceProjection,readText}=require("../control/read-only-tool-runtime.js");
const {evidencePromptView,causalEvidencePromptView,causalEvidenceBudgetedPromptView,codeScoutEvidencePromptView,codeScoutEvidenceBudgetedPromptView,downstreamToolEvidenceView,localEvidenceProjectionShadow}=require("../workflow.js");
const bytes=x=>Buffer.byteLength(JSON.stringify(x),"utf8");
test("projection selects the smaller wire representation without changing canonical evidence",()=>{
  const records=[makeEvidenceRecord("LOCAL_RUNTIME",{content:"small"}),makeEvidenceRecord("LOCAL_RUNTIME",{content:"あ".repeat(8000)+"TAIL"}),makeEvidenceRecord("LOCAL_RUNTIME",{content:"x".repeat(1401)})];
  const snapshot=JSON.stringify(records);
  const candidate=causalEvidencePromptView(records),full=evidencePromptView(records);
  for(let i=0;i<records.length;i++){
    const projection=evidenceProjection(records[i],{maxChars:700});
    const expected=JSON.stringify(records[i].payload).length>1400&&bytes(projection)<bytes(full[i])?projection:full[i];
    assert.deepEqual(candidate[i],expected);
  }
  assert.deepEqual(candidate[0],full[0]);
  assert.equal(candidate[1].parent_evidence_id,records[1].evidence_id);
  assert.equal(candidate[1].parent_digest,records[1].integrity.content_sha256);
  assert.equal(JSON.stringify(records),snapshot);
  const shadow=localEvidenceProjectionShadow(records);
  assert.equal(shadow.mode,"SHADOW_ONLY");
  assert.equal(shadow.baseline_bytes,bytes(full));
  assert.equal(shadow.candidate_bytes,bytes(candidate));
  assert.equal(shadow.saved_bytes,bytes(full)-bytes(candidate));
  assert.ok(shadow.saved_bytes>0);
  assert.equal(shadow.record_count,3);
  assert.equal(JSON.stringify(shadow).includes("TAIL"),false);
});
test("tool evidence retains full view when reread is unavailable and never expands wire bytes",()=>{
  const records=[makeToolResult("source.read",{content:"x".repeat(1401)}),makeToolResult("source.read",{content:"あ".repeat(9000)})];
  const full=evidencePromptView(records),before=JSON.stringify(records);
  assert.deepEqual(downstreamToolEvidenceView(records,false),full);
  const view=downstreamToolEvidenceView(records,true);
  for(let i=0;i<records.length;i++)assert.ok(bytes(view[i])<=bytes(full[i]));
  assert.equal(view[1].parent_evidence_id,records[1].evidence_id);
  assert.equal(view[1].parent_digest,records[1].integrity.result_sha256);
  assert.equal(JSON.stringify(records),before);
});
test("empty shadow metrics do not invent savings",()=>{
  assert.deepEqual(localEvidenceProjectionShadow([]),{mode:"SHADOW_ONLY",baseline_bytes:2,candidate_bytes:2,saved_bytes:0,projected_records:0,record_count:0});
});

test("independent Coder source projection preserves reread authority and all non-source evidence",t=>{
  const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
  const repo=fs.mkdtempSync(path.join(os.tmpdir(),"dq-code-scout-projection-"));
  t.after(()=>fs.rmSync(repo,{recursive:true,force:true}));
  fs.writeFileSync(path.join(repo,"source.js"),"const observed = true;\n"+"// proof data\n".repeat(200)+"const tail = 42;\n");
  const source=readText(repo,"source.js",{maxChars:3000});
  const dependency=readText(repo,"source.js",{maxChars:2400});
  const records=[
    makeEvidenceRecord("LOCAL_RUNTIME",{kind:"initial_source",value:source}),
    makeEvidenceRecord("LOCAL_RUNTIME",{kind:"initial_dependency_candidate",value:dependency,from_test:"source.test.cjs",edge_status:"LEXICAL_SINGLE_CANDIDATE"}),
    makeEvidenceRecord("LOCAL_RUNTIME",{kind:"initial_test_inventory",value:{checks:[{name:"test",command:"npm test",status:"CONFIGURED"}],stderr:"unchanged failure evidence ".repeat(150)}}),
    makeEvidenceRecord("LOCAL_RUNTIME",{kind:"initial_source",value:{...source,sha256:"0".repeat(64)}})
  ];
  const before=JSON.stringify(records),full=evidencePromptView(records),projected=codeScoutEvidencePromptView(records,repo,"fixture_revision");
  for(let i=0;i<2;i++){
    assert.equal(projected[i].parent_evidence_id,records[i].evidence_id);
    assert.equal(projected[i].parent_digest,records[i].integrity.content_sha256);
    assert.equal(projected[i].source,"source.js");
    assert.equal(projected[i].version,source.sha256);
    assert.equal(projected[i].projection_completeness,"PARTIAL");
    assert.equal(projected[i].omission_reason,"BOUNDED_SOURCE_READ");
    assert.equal(projected[i].repository_revision,"fixture_revision");
    assert.ok(bytes(projected[i])<bytes(full[i]));
  }
  assert.ok(projected[1].excerpt.includes("source.test.cjs"));
  assert.ok(projected[1].excerpt.includes("LEXICAL_SINGLE_CANDIDATE"));
  assert.ok(bytes(projected[2])<=bytes(full[2]));
  assert.equal(projected[2].parent_evidence_id,records[2].evidence_id);
  assert.equal(projected[2].parent_digest,records[2].integrity.content_sha256);
  assert.deepEqual(projected[3],full[3]);
  assert.equal(JSON.stringify(records),before);
  assert.ok(readText(repo,projected[0].source).content.includes("const tail = 42;"));
  fs.appendFileSync(path.join(repo,"source.js"),"// new revision");
  const afterRevision=codeScoutEvidencePromptView(records,repo,"fixture_revision");
  assert.deepEqual(afterRevision.slice(0,2),full.slice(0,2));
  assert.deepEqual(afterRevision[2],projected[2]);
  assert.deepEqual(afterRevision[3],full[3]);
});

test("Code Scout initial evidence uses the existing projection with a conservative input budget",t=>{
  const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
  const repo=fs.mkdtempSync(path.join(os.tmpdir(),"dq-code-scout-budget-"));
  t.after(()=>fs.rmSync(repo,{recursive:true,force:true}));
  const records=[];
  for(let i=0;i<8;i++){
    const name=`source-${i}.js`,content=`export function target${i}(){ return ${i}; }\n`+"// retained source context\n".repeat(180);
    fs.writeFileSync(path.join(repo,name),content);
    records.push(makeEvidenceRecord("LOCAL_RUNTIME",{kind:"initial_source",value:readText(repo,name,{maxChars:3000})}));
  }
  records.push(makeEvidenceRecord("LOCAL_RUNTIME",{kind:"initial_test_inventory",value:{checks:[{name:"test",command:"npm test",status:"CONFIGURED"}],stderr:"inventory detail ".repeat(800)}}));
  const before=JSON.stringify(records);
  const full=codeScoutEvidencePromptView(records,repo,"fixture_revision");
  const packed=codeScoutEvidenceBudgetedPromptView(records,repo,"fixture_revision",{contextTokens:8192,outputTokens:2048,fixedPrompt:{task:"fixed request ".repeat(1200),failure:{message:"bounded failure"},initial_scope:{repository_revision:"fixture_revision"}}});
  assert.equal(packed.metrics.mode,"SHADOW_ONLY");
  assert.ok(packed.metrics.saved_bytes>0);
  assert.ok(packed.metrics.candidate_bytes<packed.metrics.baseline_bytes);
  assert.ok(packed.metrics.projection_limit<700);
  assert.equal(packed.records.length,records.length);
  assert.deepEqual(packed.records.map(x=>x.parent_evidence_id).filter(Boolean),records.map(x=>x.evidence_id));
  assert.equal(JSON.stringify(records),before);
  assert.equal(full.length,packed.records.length);
});

test("Code Scout budget fallback preserves all evidence when the conservative estimate cannot fit",t=>{
  const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
  const repo=fs.mkdtempSync(path.join(os.tmpdir(),"dq-code-scout-budget-over-"));
  t.after(()=>fs.rmSync(repo,{recursive:true,force:true}));
  fs.writeFileSync(path.join(repo,"source.js"),"export const value = true;\n"+"// source\n".repeat(500));
  const source=readText(repo,"source.js",{maxChars:3000});
  const records=[makeEvidenceRecord("LOCAL_RUNTIME",{kind:"initial_source",value:source})];
  const packed=codeScoutEvidenceBudgetedPromptView(records,repo,"fixture_revision",{contextTokens:256,outputTokens:128,fixedPrompt:{task:"x".repeat(20000)}});
  assert.equal(packed.records.length,1);
  assert.equal(packed.metrics.budget_status,"OVER_CONSERVATIVE_ESTIMATE_PRESERVED_ALL_RECORDS");
  assert.equal(packed.records[0].parent_evidence_id,records[0].evidence_id);
});

test("Code Scout projection honors the capability envelope without dropping evidence",t=>{
  const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
  const {makeCapabilityEnvelope}=require("../control/capability-envelope.js");
  const repo=fs.mkdtempSync(path.join(os.tmpdir(),"dq-code-scout-envelope-"));
  t.after(()=>fs.rmSync(repo,{recursive:true,force:true}));
  fs.writeFileSync(path.join(repo,"source.js"),"export const value = true;\n"+"// source context\n".repeat(500));
  const records=[makeEvidenceRecord("LOCAL_RUNTIME",{kind:"initial_source",value:readText(repo,"source.js",{maxChars:3000})})];
  const envelope=makeCapabilityEnvelope({model:"mimo9b",role:"code_scout",runtimeContextTokens:8192,effectiveOutputTokens:2048,stats:{pathCount:1,evidenceCount:1,dependencyHops:0,toolCalls:0,outputFields:5}});
  const packed=codeScoutEvidenceBudgetedPromptView(records,repo,"fixture_revision",{contextTokens:8192,outputTokens:envelope.packing_output_tokens,fixedPrompt:{task:"fixed request ".repeat(1800)},capabilityEnvelope:envelope});
  assert.equal(envelope.work_unit_mode,"MICRO");
  assert.ok(packed.metrics.projection_limit<=700);
  assert.equal(packed.records.length,records.length);
  assert.equal(packed.records[0].parent_evidence_id,records[0].evidence_id);
});

test("composite capability packing reduces projectable excerpts without dropping records",t=>{
  const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
  const {makeCapabilityEnvelope}=require("../control/capability-envelope.js");
  const repo=fs.mkdtempSync(path.join(os.tmpdir(),"dq-code-scout-composite-"));
  t.after(()=>fs.rmSync(repo,{recursive:true,force:true}));
  const records=[];
  for(let i=0;i<5;i++){
    const name=`source-${i}.js`;
    fs.writeFileSync(path.join(repo,name),`export const value${i} = ${i};\n`+"// source context\n".repeat(150));
    records.push(makeEvidenceRecord("LOCAL_RUNTIME",{kind:"initial_source",value:readText(repo,name,{maxChars:3000})}));
  }
  const fixedPrompt={task:"fixed request ".repeat(400),initial_scope:{repository_revision:"fixture_revision"}};
  const envelope=makeCapabilityEnvelope({model:"mimo9b",role:"code_scout",runtimeContextTokens:8192,effectiveOutputTokens:2048,stats:{pathCount:5,evidenceCount:5,dependencyHops:3,toolCalls:0,outputFields:5}});
  const baseline=codeScoutEvidenceBudgetedPromptView(records,repo,"fixture_revision",{contextTokens:8192,outputTokens:2048,fixedPrompt});
  const packed=codeScoutEvidenceBudgetedPromptView(records,repo,"fixture_revision",{contextTokens:8192,outputTokens:envelope.packing_output_tokens,fixedPrompt,capabilityEnvelope:envelope});
  assert.equal(envelope.work_unit_mode,"COMPOSITE");
  assert.ok(packed.metrics.candidate_bytes<=baseline.metrics.candidate_bytes);
  assert.ok(packed.metrics.projection_limit<=baseline.metrics.projection_limit);
  assert.equal(packed.records.length,records.length);
  assert.deepEqual(packed.records.map(record=>record.parent_evidence_id),records.map(record=>record.evidence_id));
});

test("Causal Scout composite packing reuses the common envelope without dropping evidence",()=>{
  const {makeCapabilityEnvelope}=require("../control/capability-envelope.js");
  const records=Array.from({length:6},(_,i)=>makeEvidenceRecord("LOCAL_RUNTIME",{kind:"initial_source",value:{path:`source-${i}.js`,content:"causal evidence ".repeat(220)}}));
  const envelope=makeCapabilityEnvelope({model:"deepseek4b",role:"causal_scout",runtimeContextTokens:8192,effectiveOutputTokens:2048,stats:{pathCount:6,evidenceCount:6,dependencyHops:3,toolCalls:0,outputFields:6}});
  const fixedPrompt={task:"fixed causal request ".repeat(500),initial_scope:{mode:"LOCAL_REPRODUCTION"}};
  const baseline=causalEvidenceBudgetedPromptView(records,{contextTokens:8192,outputTokens:2048,fixedPrompt});
  const packed=causalEvidenceBudgetedPromptView(records,{contextTokens:8192,outputTokens:envelope.packing_output_tokens,fixedPrompt,capabilityEnvelope:envelope});
  assert.equal(envelope.work_unit_mode,"COMPOSITE");
  assert.ok(packed.metrics.candidate_bytes<=baseline.metrics.candidate_bytes);
  assert.ok(packed.metrics.projection_limit<=baseline.metrics.projection_limit);
  assert.equal(packed.records.length,records.length);
  assert.deepEqual(packed.records.map(record=>record.parent_evidence_id),records.map(record=>record.evidence_id));
});
