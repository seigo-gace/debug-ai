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

test("another role's skill does not authorize an otherwise role-allowed source read",async t=>{
  const runtime=fixture(t);
  await assert.rejects(()=>runtime.execute({role:"code_scout",selectedSkillIds:["evidence-first-research"],tool:"source.read",arguments:{path:"a.js"}}),/TOOL_NOT_IN_SELECTED_SKILLS/);
});
test("bounded reasoning receipts retain only real phase digests and measured tokens",()=>{
  const {validatedDispatchPhaseReceipts}=require("../adapters/chat-model-gate.js");
  const h="a".repeat(64),row={phase:1,request_body_sha256:h,system_prompt_sha256:h,user_prompt_sha256:h,prompt_tokens:12,completion_tokens:null,total_tokens:null,raw_reasoning:"never retained"};
  assert.deepEqual(validatedDispatchPhaseReceipts([row]),[{phase:1,request_body_sha256:h,system_prompt_sha256:h,user_prompt_sha256:h,prompt_tokens:12,completion_tokens:null,total_tokens:null}]);
  assert.equal(validatedDispatchPhaseReceipts([{...row,phase:2}]),null);
});
