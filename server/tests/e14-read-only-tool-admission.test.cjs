"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {RepoPolicy}=require("../repo-policy.js");
const {createReadOnlyToolRuntime}=require("../control/read-only-tool-runtime.js");

function fixture(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"e14-tool-admission-"));
  const repo=path.join(root,"repo");
  fs.mkdirSync(repo,{recursive:true});
  fs.writeFileSync(path.join(repo,"a.js"),"module.exports=1;\n");
  const runtime=createReadOnlyToolRuntime({repo,repoPolicy:new RepoPolicy({workspaceRoot:root,allowlist:"repo"})});
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  return runtime;
}

test("read-only runtime rejects unimplemented tool names at admission",async t=>{
  const runtime=fixture(t);
  await assert.rejects(
    ()=>runtime.execute({role:"code_scout",selectedSkillIds:["failure-scope-reduction"],tool:"fabricated.tool",arguments:{}}),
    /TOOL_IMPLEMENTATION_UNAVAILABLE:fabricated\.tool/,
  );
});

test("read-only runtime rejects tools outside the active skill contract",async t=>{
  const runtime=fixture(t);
  await assert.rejects(
    ()=>runtime.execute({role:"code_scout",selectedSkillIds:["evidence-pack-builder"],tool:"dependency.map",arguments:{path:"a.js"}}),
    /TOOL_NOT_IN_SELECTED_SKILLS:code_scout:dependency\.map/,
  );
});