"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {initialInvestigationEvidence}=require("../control/read-only-tool-runtime.js");
const {addBoundedTestDependencyEvidence}=require("../workflow.js");
function fixture(callback){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"debugai-initial-dependency-"));
 try{return callback(root);}finally{fs.rmSync(root,{recursive:true,force:true});}
}
test("a failing real test seeds its directly imported implementation, without pretending call proof",()=>{
 fixture(root=>{
  fs.mkdirSync(path.join(root,"src"));
  fs.writeFileSync(path.join(root,"package.json"),JSON.stringify({scripts:{test:"node --test unicode-search.test.cjs"}}));
  fs.writeFileSync(path.join(root,"unicode-search.test.cjs"),'const assert=require("node:assert"); const search=require("./src/offset.js");\n');
  fs.writeFileSync(path.join(root,"src/offset.js"),"function excerpt(s,offset){return s.slice(offset);} module.exports=excerpt;\n");
  const source=initialInvestigationEvidence(root,{request:"Investigate a Unicode search excerpt mismatch",
    checks:[{status:"FAIL",executed:true,timed_out:false}]});
  assert.equal(source.records.filter(x=>x.kind==="initial_dependency_candidate").length,0);
  const actual=addBoundedTestDependencyEvidence(root,source);
  const items=actual.records.filter(x=>x.kind==="initial_dependency_candidate");
  assert.equal(items.length,1);
  assert.equal(items[0].value.path,"src/offset.js");
  assert.match(items[0].value.content,/function excerpt/);
  assert.match(items[0].value.sha256,/^[0-9a-f]{64}$/);
  assert.equal(items[0].from_test,"unicode-search.test.cjs");
  assert.equal(items[0].edge_status,"LEXICAL_SINGLE_CANDIDATE");
  assert.deepEqual(actual.scope.dependency_candidate_paths,["src/offset.js"]);
  assert.equal(actual.scope.dependency_coverage,"PARTIAL_HEURISTIC_NOT_CALL_PROOF");
  assert.equal(actual.scope.coverage,"PARTIAL");
  assert.deepEqual(actual.scope.source_paths,source.scope.source_paths);
 });
});
test("direct import expansion cannot expose protected or symlink files",()=>{
 fixture(root=>{
  fs.mkdirSync(path.join(root,"secrets"));
  fs.writeFileSync(path.join(root,"package.json"),JSON.stringify({scripts:{test:"node --test case.test.cjs"}}));
  fs.writeFileSync(path.join(root,"case.test.cjs"),'require("./secrets/key.js"); require("./external.js");\n');
  fs.writeFileSync(path.join(root,"secrets/key.js"),"NEVER_EXPOSE_SECRET");
  fs.symlinkSync(path.join(root,"secrets/key.js"),path.join(root,"external.js"));
  const initial=initialInvestigationEvidence(root,{request:"Investigate test",checks:[]});
  const actual=addBoundedTestDependencyEvidence(root,initial);
  assert.equal(actual.records.filter(x=>x.kind==="initial_dependency_candidate").length,0);
  assert.deepEqual(actual,initial);
  assert.doesNotMatch(JSON.stringify(actual),/NEVER_EXPOSE_SECRET/);
 });
});
test("bounded first-hop candidate selection never traverses transitive dependencies",()=>{
 fixture(root=>{
  fs.writeFileSync(path.join(root,"package.json"),JSON.stringify({scripts:{test:"node --test first.test.cjs"}}));
  fs.writeFileSync(path.join(root,"first.test.cjs"),'require("./a.js"); require("./b.js"); require("./c.js");\n');
  fs.writeFileSync(path.join(root,"a.js"),'require("./deep.js"); module.exports=1;\n');
  for(const name of ["b.js","c.js","deep.js"])fs.writeFileSync(path.join(root,name),"module.exports=1;\n");
  const initial=initialInvestigationEvidence(root,{request:"test",checks:[]});
  const actual=addBoundedTestDependencyEvidence(root,initial);
  assert.equal(actual.records.filter(x=>x.kind==="initial_dependency_candidate").length,2);
  assert.equal(actual.scope.dependency_candidate_paths.includes("deep.js"),false);
  assert.equal(actual.records.length,initial.records.length+2);
 });
});

test("candidate source collection keeps configured callers ahead of incidental failure paths",()=>{
 fixture(root=>{
  fs.writeFileSync(path.join(root,"package.json"),JSON.stringify({scripts:{test:"node reproduce.cjs"}}));
  for(const file of ["a.js","b.js","c.js","d.js","target.cjs"])fs.writeFileSync(path.join(root,file),"module.exports=1;\n");
  fs.writeFileSync(path.join(root,"reproduce.cjs"),'const api=require("./target.cjs"); api(1,1);\n');
  const request="a.js b.js c.js d.js target.cjs";
  const normal=initialInvestigationEvidence(root,{request});
  const selected=initialInvestigationEvidence(root,{request,candidatePaths:["target.cjs"]});
  const sources=x=>x.records.filter(r=>r.kind==="initial_source").map(r=>r.value);
  assert.equal(sources(normal).some(r=>r.path==="reproduce.cjs"),false);
  assert.deepEqual(sources(selected).map(r=>r.path),["target.cjs","reproduce.cjs","a.js","b.js"]);
  assert.match(sources(selected)[1].content,/api\(1,1\)/);
  assert.match(sources(selected)[1].sha256,/^[0-9a-f]{64}$/);
  assert.equal(selected.scope.coverage,"PARTIAL");
 });
});

test("four selected targets do not evict the configured caller from the initial window",()=>{
 fixture(root=>{
  fs.writeFileSync(path.join(root,"package.json"),JSON.stringify({scripts:{test:"node caller.cjs"}}));
  for(const f of ["a.js","b.js","c.js","d.js"])fs.writeFileSync(path.join(root,f),"module.exports=1;\n");
  fs.writeFileSync(path.join(root,"caller.cjs"),'const f=require("./a.js"); f();\n');
  const initial=initialInvestigationEvidence(root,{request:"modify a.js b.js c.js d.js",candidatePaths:["a.js","b.js","c.js","d.js"]});
  const sources=initial.records.filter(r=>r.kind==="initial_source");
  assert.equal(sources.length,4);
  assert.equal(sources[1].value.path,"caller.cjs");
  assert.match(sources[1].value.content,/f\(\)/);
  assert.equal(initial.scope.coverage,"PARTIAL");
 });
});
test("unread configured callers are explicitly identified without expanding the initial window",()=>{
 fixture(root=>{
  const callers=Array.from({length:5},(_,i)=>"caller"+i+".cjs");
  fs.writeFileSync(path.join(root,"package.json"),JSON.stringify({scripts:{test:"node --test "+callers.join(" ")}}));
  for(const f of ["target.js",...callers])fs.writeFileSync(path.join(root,f),"module.exports=1;\n");
  const initial=initialInvestigationEvidence(root,{request:"modify target.js",candidatePaths:["target.js"]});
  assert.equal(initial.records.filter(r=>r.kind==="initial_source").length,4);
  const coverage=initial.records.find(r=>r.kind==="initial_candidate_caller_coverage").value;
  assert.deepEqual(coverage.pending_paths,callers.slice(3));
  assert.equal(coverage.coverage,"PARTIAL");
 });
});

test("initial selected TypeScript test does not promote competing literal JS or implicit TS substitution to an unambiguous first hop",()=>{
 fixture(root=>{
  fs.writeFileSync(path.join(root,"package.json"),JSON.stringify({type:"module",scripts:{test:"node --test case.test.ts"}}));
  const files={"case.test.ts":'import "./ambiguous.js";\nimport "./side.js";\nimport "./exact.js";\n',"ambiguous.js":"export const js=1;\n","ambiguous.ts":"export const ts=2;\n","side.ts":"export const side=3;\n","exact.js":"export const exact=4;\n"};
  for(const [p,s] of Object.entries(files))fs.writeFileSync(path.join(root,p),s);
  const initial=initialInvestigationEvidence(root,{request:"Investigate failing case.test.ts",checks:[{status:"FAIL",executed:true,timed_out:false}],candidatePaths:["case.test.ts"]});
  assert.ok(initial.records.some(r=>r.kind==="initial_source"&&r.value.path==="case.test.ts"));
  const actual=addBoundedTestDependencyEvidence(root,initial),rows=actual.records.filter(r=>r.kind==="initial_dependency_candidate");
  assert.deepEqual(rows.map(r=>r.value.path),["exact.js"]);
  assert.equal(rows[0].from_test,"case.test.ts");assert.equal(rows[0].edge_status,"LEXICAL_SINGLE_CANDIDATE");
  assert.deepEqual(actual.scope.dependency_candidate_paths,["exact.js"]);
 });
});
