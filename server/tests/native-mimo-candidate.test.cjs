"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path"),os=require("node:os");
const {execFileSync}=require("node:child_process"),{createHash}=require("node:crypto");
const {makeNativeMiMoCandidateBinding,prepareNativeMiMoCandidate}=require("../control/native-mimo-candidate.js");
const {makePatchPacket}=require("../control/runtime-packets.js");
const {repositorySnapshotId}=require("../control/repository-snapshot.js");
const {PatchService}=require("../patch-service.js");
const {RepoPolicy}=require("../repo-policy.js");
const {isolatedOperations}=require("../control/sandbox-patch-candidate.js");
const sha=x=>createHash("sha256").update(x).digest("hex");
const git=(repo,args)=>execFileSync("git",["-C",repo,...args],{stdio:["ignore","pipe","pipe"]});
function setup(t,task="Implement declared change without applying"){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"native-mimo-proof-")),repo=path.join(root,"repo"),native=path.join(root,"isolated");
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));fs.mkdirSync(repo);
  fs.writeFileSync(path.join(repo,"a.js"),"module.exports=42;\n");
  fs.writeFileSync(path.join(repo,"other.js"),"module.exports=5;\n");
  fs.writeFileSync(path.join(repo,"package.json"),'{"scripts":{"test":"node a.js"}}\n');
  git(repo,["init","-q"]);git(repo,["add","."]);git(repo,["-c","user.email=fixture@example.invalid","-c","user.name=Fixture","commit","-qm","source"]);
  const revision=git(repo,["rev-parse","HEAD"]).toString().trim();
  const policy=new RepoPolicy({workspaceRoot:root,allowlist:"repo"});
  const patchService=new PatchService({runtimeRoot:path.join(root,"runtime"),repoPolicy:policy});
  const packet=makePatchPacket({runId:"run_native_fixture",developmentRef:"development_fixture",repositoryRevision:repositorySnapshotId(repo),paths:["a.js","b.js"],preconditionHashes:{"a.js":sha(fs.readFileSync(path.join(repo,"a.js")))},requirementInput:{verbatim_request:task,verbatim_task:task,verbatim_context:{},specification:null}});
  const nativeTask="Native candidate בלבד: "+task;
  const opts={runId:"run_native_fixture",workId:"candidate",attempt:1,graphBinding:"1".repeat(64),ownerRouteBinding:"2".repeat(64),packet,repo,nativeTask};
  const binding=makeNativeMiMoCandidateBinding(opts);
  execFileSync("git",["clone","--quiet","--local",repo,native],{stdio:["ignore","pipe","pipe"]});
  function envelope(change,receiptOverrides={}){
    change(native);git(native,["add","--intent-to-add","--","."]);
    const patch=git(native,["diff","--binary",revision]);
    const receipt={schema:"ai-core.mimo-harness-receipt/v1",public_asset:{name:"mimoagent",revision:"c3df8469f250b15e7906487a6d52be4c1827a509"},source_revision:revision,model:binding.model,task:nativeTask,status:"Idle",
      execution_identity:{model:binding.model,source_revision:revision,model_weight_digest:"UNKNOWN"},steps:3,model_calls:2,
      candidate:{revision,bytes:patch.length,patch_sha256:sha(patch),patch:"/untrusted/path/candidate.patch"},messages:[{content:"untrusted receipt text must not escape to graph"}],...receiptOverrides};
    const bytes=Buffer.from(JSON.stringify(receipt),"utf8");
    return {binding_digest:binding.binding_digest,receipt_sha256:sha(bytes),patch_sha256:sha(patch),receipt_bytes:bytes,patch_bytes:patch};
  }
  const prepare=(envelope,overrides={})=>prepareNativeMiMoCandidate({binding,packet,repo,nativeTask,envelope,patchService,task,...overrides});
  return {repo,native,packet,binding,opts,patchService,prepare,envelope,revision};
}
test("bound native Git patch enters the real candidate service only; original repo and pending approval remain unchanged",t=>{
  const f=setup(t),e=f.envelope(dir=>{fs.writeFileSync(path.join(dir,"a.js"),"module.exports=43;\n");fs.writeFileSync(path.join(dir,"b.js"),"module.exports=7;\n");});
  const {candidate,receipt}=f.prepare(e);
  assert.equal(receipt.authority,"CANDIDATE_ONLY_NOT_ACCEPTANCE");assert.equal(receipt.weight_identity_verified,false);assert.equal(receipt.reported_model_weight_digest,null);assert.equal(receipt.model_calls,2);
  assert.doesNotMatch(JSON.stringify(receipt),/untrusted/);
  assert.equal(receipt.patch_sha256,e.patch_sha256);assert.equal(candidate.requirement_binding.packet_digest,f.packet.packet_digest);
  assert.deepEqual(isolatedOperations(candidate).operations.map(x=>[x.type,x.path,x.content_utf8]),[["replace","a.js","module.exports=43;\n"],["create","b.js","module.exports=7;\n"]]);
  assert.throws(()=>f.patchService.load(candidate.id),/PATCH_CANDIDATE_NOT_FOUND/);
  assert.equal(f.patchService.persistCandidate(candidate).candidate_hash,candidate.candidate_hash);
  assert.equal(f.patchService.persistCandidate(candidate).candidate_hash,candidate.candidate_hash);
  assert.throws(()=>f.patchService.apply({candidateId:candidate.id,candidateHash:candidate.candidate_hash,decision:"reject",repo:f.repo}),/PATCH_APPROVAL_REQUIRED/);
  assert.equal(fs.readFileSync(path.join(f.repo,"a.js"),"utf8"),"module.exports=42;\n");assert.equal(fs.existsSync(path.join(f.repo,"b.js")),false);
  assert.equal(git(f.repo,["status","--porcelain"]).toString(),"");
});
test("changing receipt or work binding, task, repository source or native status cannot settle candidate",t=>{
  const f=setup(t),e=f.envelope(dir=>fs.writeFileSync(path.join(dir,"a.js"),"module.exports=43;\n"));
  assert.throws(()=>f.prepare({...e,receipt_sha256:"0".repeat(64)}),/NATIVE_MIMO_RECEIPT_DIGEST_MISMATCH/);
  assert.throws(()=>f.prepare({...e,binding_digest:"0".repeat(64)}),/NATIVE_MIMO_RECEIPT_DIGEST_MISMATCH/);
  const receipt=JSON.parse(e.receipt_bytes);
  for(const [field,value] of [["task","different"],["source_revision","0".repeat(40)],["model","other"],["status","Interrupted"]]){
    const bytes=Buffer.from(JSON.stringify({...receipt,[field]:value}));
    assert.throws(()=>f.prepare({...e,receipt_bytes:bytes,receipt_sha256:sha(bytes)}),/NATIVE_MIMO_(RECEIPT_BINDING_MISMATCH|CANDIDATE_NOT_COMPLETE)/);
  }
  const newBinding=makeNativeMiMoCandidateBinding({...f.opts,workId:"different"});
  assert.throws(()=>f.prepare(e,{binding:newBinding}),/NATIVE_MIMO_RECEIPT_DIGEST_MISMATCH/);
  fs.writeFileSync(path.join(f.repo,"a.js"),"module.exports=99;\n");
  assert.throws(()=>f.prepare(e),/REQUIREMENT_SOURCE_MISMATCH|NATIVE_MIMO_SOURCE_NOT_CLEAN/);
});
test("native diff scope, symlink, binary and mode mutation fail closed",async t=>{
  const cases=[
    ["out-of-scope",dir=>fs.writeFileSync(path.join(dir,"other.js"),"module.exports=9;\n"),/NATIVE_MIMO_PATH_NOT_ADMITTED/],
    ["symlink",dir=>fs.symlinkSync("a.js",path.join(dir,"b.js")),/NATIVE_MIMO_SOURCE_PATH_UNSAFE|NATIVE_MIMO_PATCH_UNSUPPORTED/],
    ["binary",dir=>fs.writeFileSync(path.join(dir,"b.js"),Buffer.from([0,255,0])),/NATIVE_MIMO_PATCH_UNSUPPORTED|NATIVE_MIMO_PATCH_NOT_TEXT/],
    ["mode",dir=>fs.chmodSync(path.join(dir,"a.js"),0o755),/NATIVE_MIMO_PATCH_UNSUPPORTED/],
  ];
  for(const [name,change,expected] of cases)await t.test(name,t=>{
    const f=setup(t),e=f.envelope(change);
    assert.throws(()=>f.prepare(e),expected);
    assert.equal(git(f.repo,["status","--porcelain"]).toString(),"");
  });
});
test("Pydantic Coder candidate asset is exact, and neither harness can impersonate the other",t=>{
  const f=setup(t),asset=require("../control/native-mimo-candidate.js").PYDANTIC_ASSET;
  assert.throws(()=>makeNativeMiMoCandidateBinding({...f.opts,publicAsset:{...asset,wheel_sha256:"0".repeat(64)}}),/NATIVE_HARNESS_ASSET_NOT_ADMITTED/);
  const binding=makeNativeMiMoCandidateBinding({...f.opts,publicAsset:asset});
  const original=f.envelope(dir=>fs.writeFileSync(path.join(dir,"a.js"),"module.exports=43;\n"));
  assert.throws(()=>f.prepare({...original,binding_digest:binding.binding_digest},{binding}),/NATIVE_MIMO_RECEIPT_BINDING_MISMATCH/);
  const receipt={...JSON.parse(original.receipt_bytes),schema:"ai-core.pydantic-coder-candidate-receipt/v1",public_asset:asset};
  const bytes=Buffer.from(JSON.stringify(receipt));
  const envelope={...original,binding_digest:binding.binding_digest,receipt_bytes:bytes,receipt_sha256:sha(bytes)};
  const approved=f.prepare(envelope,{binding});
  assert.deepEqual(approved.receipt.public_asset,asset);
  assert.equal(approved.receipt.authority,"CANDIDATE_ONLY_NOT_ACCEPTANCE");
  assert.throws(()=>f.prepare({...envelope,binding_digest:f.binding.binding_digest}),/NATIVE_MIMO_RECEIPT_BINDING_MISMATCH/);
  assert.equal(git(f.repo,["status","--porcelain"]).toString(),"");
});
