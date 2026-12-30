"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),crypto=require("node:crypto"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {readPublicGitHubSource}=require("../adapters/public-github-source.js");
const {createReadOnlyToolRuntime}=require("../control/read-only-tool-runtime.js");
const {RepoPolicy}=require("../repo-policy.js");
const {researcherAcquisitionResponseFormat}=require("../adapters/command-model-gate.js");
const revision="a".repeat(40),source="Version one source text.",bytes=Buffer.from(source);
const blob=crypto.createHash("sha1").update(Buffer.concat([Buffer.from("blob "+bytes.length+"\0"),bytes])).digest("hex");
const args={repository:"upstream/project",ref:"v1.0.0",path:"README.md"};
function mock({privateRepo=false,corrupt=false}={}){
  const calls=[];return{calls,fetchImpl:async(url,options)=>{calls.push({url,options});const data=url.endsWith("/upstream/project")?{private:privateRepo,visibility:privateRepo?"private":"public",full_name:"upstream/project"}:url.includes("/commits/")?{sha:revision}:{type:"file",path:"README.md",encoding:"base64",content:bytes.toString("base64"),size:bytes.length,sha:corrupt?"b".repeat(40):blob};return new Response(JSON.stringify(data));}};
}
test("public upstream read pins release to commit, validates Git blob and returns original page",async()=>{
  const m=mock(),out=await readPublicGitHubSource(args,m);
  assert.equal(out.excerpt,source);assert.equal(out.revision,revision);assert.equal(out.blob_sha,blob);assert.equal(out.source_ref,"https://github.com/upstream/project/blob/"+revision+"/README.md");
  assert.equal(m.calls.length,3);for(const c of m.calls){assert.match(c.url,/^https:\/\/api\.github\.com\/repos\//);assert.equal(c.options.method,"GET");assert.equal(c.options.redirect,"error");assert.equal(c.options.credentials,"omit");assert.equal(c.options.headers.Authorization,undefined);}
  assert.ok(m.calls[2].url.endsWith("?ref="+revision));
});
test("public fetch denies private repo, traversal, arbitrary host, bad ref and corrupted source",async()=>{
  const m=mock({privateRepo:true});await assert.rejects(()=>readPublicGitHubSource(args,m),/REPOSITORY_NOT_PUBLIC/);assert.equal(m.calls.length,1);
  for(const patch of [{repository:"https://localhost/test"},{path:"../secret"},{path:".env"},{ref:"main?x=1"},{max_chars:99999}]){const x=mock();await assert.rejects(()=>readPublicGitHubSource({...args,...patch},x),/PUBLIC_GITHUB_/);assert.equal(x.calls.length,0);}
  await assert.rejects(()=>readPublicGitHubSource(args,mock({corrupt:true})),/BLOB_HASH_MISMATCH/);
});
test("existing Researcher and independent reviewer share registered original evidence without network expansion",async()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"debugai-public-source-"));try{
    const repo=path.join(root,"repo");fs.mkdirSync(repo);fs.writeFileSync(path.join(repo,"package.json"),"{}");
    const m=mock(),runtime=createReadOnlyToolRuntime({repo,repoPolicy:new RepoPolicy({workspaceRoot:root,allowlist:"repo"}),publicGitHubFetch:m.fetchImpl}),evidenceContext=runtime.createEvidenceContext();
    const result=await runtime.execute({role:"researcher",selectedSkillIds:["evidence-first-research"],tool:"authority.github.read",arguments:args,evidenceContext});
    assert.equal(result.integrity.content_trust,"OPEN_WORLD_UNTRUSTED_DATA");
    const checked=await runtime.execute({role:"local_reviewer",selectedSkillIds:["claim-evidence-review"],tool:"source.verify",arguments:{evidence_id:result.evidence_id,expected_source_ref:result.data.source_ref,expected_version:"v1.0.0",required_quote:"one source",claim:source},evidenceContext});
    assert.equal(checked.data.usable_for_supported_claim,true);
    await assert.rejects(()=>runtime.execute({role:"local_reviewer",selectedSkillIds:["claim-evidence-review"],tool:"authority.github.read",arguments:args,evidenceContext}),/TOOL_NOT/);
    assert.equal(m.calls.length,3);
    assert.match(JSON.stringify(researcherAcquisitionResponseFormat()),/authority\.github\.read/);
  }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test("large official document is hash checked before exact anchor extraction; ambiguous or missing anchors fail",async()=>{
 const large="header\n"+"x".repeat(170000)+"\n## Exact heading\nactual authoritative text\n";
 const bytes=Buffer.from(large),sha=crypto.createHash("sha1").update(Buffer.concat([Buffer.from("blob "+bytes.length+"\0"),bytes])).digest("hex");
 const calls=[];const fetchImpl=async(url,opts)=>{calls.push(url);return new Response(JSON.stringify(url.endsWith("/upstream/project")?{private:false,visibility:"public",full_name:"upstream/project"}:url.includes("/commits/")?{sha:revision}:{type:"file",path:"README.md",encoding:"base64",content:bytes.toString("base64"),size:bytes.length,sha}));};
 const result=await readPublicGitHubSource({...args,anchor:"## Exact heading"},{fetchImpl});
 assert.equal(result.offset_chars,large.indexOf("## Exact heading"));assert.equal(result.excerpt,"## Exact heading\nactual authoritative text\n");
 assert.equal(result.matched_anchor,"## Exact heading");assert.ok(calls.every(url=>!url.includes("heading")));
 await assert.rejects(()=>readPublicGitHubSource({...args,anchor:"## missing"},{fetchImpl}),/ANCHOR_NOT_FOUND/);
 await assert.rejects(()=>readPublicGitHubSource({...args,anchor:"## Exact heading",offset_chars:1},{fetchImpl}),/ANCHOR_INVALID/);
});
