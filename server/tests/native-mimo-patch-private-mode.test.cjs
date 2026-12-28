"use strict";
const test=require("node:test"),a=require("node:assert/strict"),fs=require("node:fs"),p=require("node:path"),os=require("node:os"),cp=require("node:child_process"),crypto=require("node:crypto");
const {makeNativeMiMoCandidateBinding,prepareNativeMiMoCandidate,PYDANTIC_ASSET}=require("../control/native-mimo-candidate.js"),{makePatchPacket}=require("../control/runtime-packets.js"),{repositorySnapshotId}=require("../control/repository-snapshot.js"),{PatchService}=require("../patch-service.js"),{RepoPolicy}=require("../repo-policy.js");
const sha=x=>crypto.createHash("sha256").update(x).digest("hex");
test("native content-only Git patch preserves private original mode; explicit executable mode changes remain rejected",()=>{
 const workspace=fs.mkdtempSync(p.join(os.tmpdir(),"native-mode-fixture-")),repo=p.join(workspace,"repo"),runtimeRoot=p.join(workspace,"runtime");
 const oldUmask=process.umask(0o022);fs.mkdirSync(repo);fs.mkdirSync(runtimeRoot,{mode:0o700});const file=p.join(repo,"a.js"),before="module.exports=1;",after="// candidate content-only edit\nmodule.exports=2;";
 const git=(...args)=>cp.execFileSync("git",["-C",repo,...args],{stdio:["ignore","pipe","pipe"]});
 try{
  git("init","-q");git("config","user.name","Fixture");git("config","user.email","fixture@example.invalid");git("config","core.filemode","true");
  fs.writeFileSync(file,before,{mode:0o600});fs.chmodSync(file,0o600);git("add","a.js");git("commit","-qm","original");
  const patchWith=(mode)=>{fs.writeFileSync(file,after);fs.chmodSync(file,mode);const bytes=git("diff","--binary");fs.writeFileSync(file,before);fs.chmodSync(file,0o600);a.equal(git("status","--porcelain").toString(),"");return bytes;};
  const positive=patchWith(0o600),negative=patchWith(0o700);a.ok(!positive.toString().includes("new mode"));a.match(negative.toString(),/old mode 100644\nnew mode 100755/);
  const runId="run_fixture_abcdef012345",nativeTask="Modify only a.js content, preserve source and file mode.",task=nativeTask;
  const packet=makePatchPacket({runId,developmentRef:"fixture-development",repositoryRevision:repositorySnapshotId(repo),paths:["a.js"],preconditionHashes:{"a.js":sha(before)},requirementInput:{verbatim_request:task}});
  const binding=makeNativeMiMoCandidateBinding({runId,workId:"fixture-work",graphBinding:"b".repeat(64),ownerRouteBinding:"c".repeat(64),packet,repo,nativeTask,publicAsset:PYDANTIC_ASSET});
  const service=new PatchService({runtimeRoot,repoPolicy:new RepoPolicy({workspaceRoot:workspace})});
  function envelope(patch){const receipt=Buffer.from(JSON.stringify({schema:"ai-core.pydantic-coder-candidate-receipt/v1",public_asset:PYDANTIC_ASSET,source_revision:binding.source_revision,model:binding.model,task:nativeTask,status:"Idle",steps:1,model_calls:0,execution_identity:{model:binding.model,source_revision:binding.source_revision},candidate:{revision:binding.source_revision,bytes:patch.length,patch_sha256:sha(patch)}}));return {binding_digest:binding.binding_digest,receipt_sha256:sha(receipt),patch_sha256:sha(patch),receipt_bytes:receipt,patch_bytes:patch};}
  const args={binding,packet,repo,nativeTask,patchService:service,task};let result;
  a.doesNotThrow(()=>{result=prepareNativeMiMoCandidate({...args,envelope:envelope(positive)});});
  a.equal(result.receipt.authority,"CANDIDATE_ONLY_NOT_ACCEPTANCE");a.equal(result.candidate.operations[0].new,after);
  a.throws(()=>prepareNativeMiMoCandidate({...args,envelope:envelope(negative)}),{code:"NATIVE_MIMO_PATCH_UNSUPPORTED"});
  a.equal(fs.statSync(file).mode&511,0o600);a.equal(fs.readFileSync(file,"utf8"),before);a.equal(git("status","--porcelain").toString(),"");
 }finally{process.umask(oldUmask);fs.rmSync(workspace,{recursive:true,force:true});}
});
