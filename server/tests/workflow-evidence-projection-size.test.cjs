"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {makeEvidenceRecord}=require("../control/evidence-registry.js");
const {makeToolResult,evidenceProjection,readText}=require("../control/read-only-tool-runtime.js");
const {evidencePromptView,causalEvidencePromptView,codeScoutEvidencePromptView,downstreamToolEvidenceView,localEvidenceProjectionShadow}=require("../workflow.js");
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
    makeEvidenceRecord("LOCAL_RUNTIME",{status:"FAIL",stderr:{excerpt:"unchanged failure evidence ".repeat(150)}}),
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
  assert.deepEqual(projected.slice(2),full.slice(2));
  assert.equal(JSON.stringify(records),before);
  assert.ok(readText(repo,projected[0].source).content.includes("const tail = 42;"));
  fs.appendFileSync(path.join(repo,"source.js"),"// new revision");
  assert.deepEqual(codeScoutEvidencePromptView(records,repo,"fixture_revision"),full);
});
