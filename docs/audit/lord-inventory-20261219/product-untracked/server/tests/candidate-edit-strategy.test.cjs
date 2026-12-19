"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {selectCandidateEditStrategy,normalizeCandidateOperations}=require("../control/candidate-edit-strategy.js");
const {compileInvocation}=require("../control/invocation-compiler.js");

test("machine selects full-content for absent files and anchored replacement for existing files",()=>{
  const strategy=selectCandidateEditStrategy({selectedPaths:["new.js","old.js"],sourceExcerpts:[{path:"new.js",exists:false},{path:"old.js",exists:true,text:"const x=1;\n"}]});
  assert.equal(strategy.schema,"debugai.candidate-edit-strategy/v1");
  assert.equal(strategy.mode,"PER_PATH");
  assert.deepEqual(strategy.targets.map(x=>[x.path,x.generation,x.preferred_operation]),[["new.js","FULL_FILE_CONTENT","create"],["old.js","ANCHORED_REPLACEMENT","replace"]]);
});

test("preflight normalizes new-file writes and unique existing-file writes without changing the repo",()=>{
  const repo=fs.mkdtempSync(path.join(os.tmpdir(),"debugai-edit-strategy-"));
  fs.mkdirSync(path.join(repo,"src"));
  fs.writeFileSync(path.join(repo,"src/existing.js"),"const x=1;\n");
  const out=normalizeCandidateOperations({repo,selectedPaths:["src/new.js","src/existing.js"],sourceExcerpts:[{path:"src/new.js",exists:false},{path:"src/existing.js",exists:true,text:"const x=1;\n"}],operations:[{type:"write",path:"src/new.js",content:"module.exports=2;\n"},{type:"write",path:"src/existing.js",content:"const x=2;\n"}]});
  assert.deepEqual(out.operations,[{type:"create",path:"src/new.js",content:"module.exports=2;\n"},{type:"replace",path:"src/existing.js",old:"1",new:"2"}]);
  assert.deepEqual(out.repairs.map(x=>x.to),["create","replace"]);
  assert.equal(fs.readFileSync(path.join(repo,"src/existing.js"),"utf8"),"const x=1;\n");
});

test("Compiler carries the machine-owned edit strategy into the model prompt",()=>{
  const strategy=selectCandidateEditStrategy({selectedPaths:["new.js"],sourceExcerpts:[{path:"new.js",exists:false}]});
  const compiled=compileInvocation("patch_engineer",{personalDevelopment:true,extraSystem:"CANDIDATE_PHASE=DEVELOPMENT_PLAN",candidateEditStrategy:strategy});
  assert.match(compiled.system,/CANDIDATE_EDIT_STRATEGY=/);
  assert.match(compiled.system,/FULL_FILE_CONTENT/);
});
