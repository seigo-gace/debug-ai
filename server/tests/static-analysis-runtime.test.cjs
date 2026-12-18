"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const repo=fs.existsSync("/workspace/debug-ai")?"/workspace/debug-ai":path.resolve(__dirname,"../..");
const {runStaticAnalysis}=require("../control/static-analysis-runtime.js");
const {createReadOnlyToolRuntime}=require("../control/read-only-tool-runtime.js");
const {RepoPolicy}=require("../repo-policy.js");

test("static.analysis dispatches fixed ESLint through the admitted read-only Tool",async()=>{
  const repoPolicy=fs.existsSync("/workspace/debug-ai")?null:new RepoPolicy({workspaceRoot:path.parse(repo).root,allowlist:path.basename(repo)});
  const runtime=createReadOnlyToolRuntime({repo,...(repoPolicy?{repoPolicy}:{})});
  assert.ok(runtime.availableTools.includes("static.analysis"));
  const result=await runtime.execute({role:"code_scout",selectedSkillIds:["failure-scope-reduction"],tool:"static.analysis",arguments:{analyzer:"eslint",paths:["server/control/static-analysis-runtime.js"]}});
  assert.equal(result.status,"OK");
  assert.equal(result.tool,"static.analysis");
  assert.equal(result.data.schema,"debugai.static-analysis/v1");
  assert.equal(result.data.analyzer,"eslint");
  assert.deepEqual(result.data.paths,["server/control/static-analysis-runtime.js"]);
  assert.equal(result.data.read_only,true);
  assert.equal(result.data.mutation_detected,false);
  assert.equal(result.data.source_refs[0].sha256,result.data.source_post_refs[0].sha256);
});

test("ast-grep requires an explicit supported language and pattern",()=>{
  assert.throws(()=>runStaticAnalysis({repo:repo,analyzer:"ast-grep",paths:["server/control/static-analysis-runtime.js"],language:"ruby",pattern:"x"}),/STATIC_ANALYSIS_AST_LANGUAGE_REQUIRED/);
  assert.throws(()=>runStaticAnalysis({repo:repo,analyzer:"ast-grep",paths:["server/control/static-analysis-runtime.js"],language:"javascript"}),/STATIC_ANALYSIS_AST_PATTERN_REQUIRED/);
});

test("static analysis rejects path traversal before process dispatch",()=>{
  assert.throws(()=>runStaticAnalysis({repo:repo,analyzer:"eslint",paths:["../package.json"]}),/STATIC_ANALYSIS_PATH_INVALID/);
});

const {repairNewNodeTestLaunchers}=require("../control/candidate-mechanical-repair.js");

test("candidate launcher repair uses ast-grep for a unique literal-array call",()=>{
  const target={type:"create",path:"scripts/lord-e01-cli.cjs",content:"console.log(1);"};
  const testFile={type:"create",path:"server/tests/lord-e01-cli.test.cjs",content:"const {execFileSync}=require('node:child_process'); const script='../../scripts/lord-e01-cli.cjs'; execFileSync(script, ['--bad']);"};
  const result=repairNewNodeTestLaunchers({operations:[target,testFile],selectedPaths:[target.path,testFile.path]});
  assert.equal(result.repairs.length,1);
  assert.equal(result.repairs[0].mechanism,"ast-grep-rewrite");
  assert.match(result.operations[1].content,/execFileSync\(process\.execPath, \[script, '--bad'\]\)/);
});
