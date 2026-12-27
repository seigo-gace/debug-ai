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
    assert.match(JSON.stringify(researcherAcquisitionResponseFormat()),/authority\.github\.read/);assert.match(JSON.stringify(researcherAcquisitionResponseFormat()),/prior_evidence_id/);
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

test("actual HTTP source paging stays on the same registered immutable edition after a release tag moves",async t=>{
 const http=require("node:http"),root=fs.mkdtempSync(path.join(os.tmpdir(),"qwen-pinned-page-")),repo=path.join(root,"repo");fs.mkdirSync(repo);t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const oldRev="a".repeat(40),newRev="b".repeat(40),first="First bounded fact.\n",wanted="Exact original second-page fact.",original=first+wanted,changed=first+"Replacement version claim.",calls=[];let moved=false,wrongBlob=false;
 function file(text){const bytes=Buffer.from(text),sha=crypto.createHash("sha1").update(Buffer.concat([Buffer.from("blob "+bytes.length+"\0"),bytes])).digest("hex");return {type:"file",path:"README.md",encoding:"base64",content:bytes.toString("base64"),size:bytes.length,sha};}
 const server=http.createServer((req,res)=>{const u=new URL(req.url,"http://localhost");calls.push(u.pathname+u.search);let output;
  if(u.pathname.endsWith("/upstream/project"))output={private:false,visibility:"public",full_name:"upstream/project"};
  else if(u.pathname.includes("/commits/")){const ref=u.pathname.split("/").at(-1);output={sha:ref==="v1.0.0"?(moved?newRev:oldRev):ref};}
  else output=file(wrongBlob?changed:u.searchParams.get("ref")===oldRev?original:changed);
  res.writeHead(200,{"content-type":"application/json"});res.end(JSON.stringify(output));
 });await new Promise(r=>server.listen(0,"127.0.0.1",r));t.after(()=>new Promise(r=>server.close(r)));
 const fetchImpl=(url,opts)=>{const u=new URL(url);assert.equal(u.origin,"https://api.github.com");assert.equal(opts.credentials,"omit");assert.equal(opts.redirect,"error");assert.equal(opts.headers.Authorization,undefined);return fetch("http://127.0.0.1:"+server.address().port+u.pathname+u.search,opts);};
 const runtime=createReadOnlyToolRuntime({repo,repoPolicy:new RepoPolicy({workspaceRoot:root,allowlist:"repo"}),authoritySearchMode:"COLLECT_ONLY",publicGitHubFetch:fetchImpl}),ctx=runtime.createEvidenceContext();
 const read=(a,c=ctx)=>runtime.execute({role:"researcher",selectedSkillIds:["evidence-first-research"],tool:"authority.github.read",arguments:a,evidenceContext:c});
 const verify=(source,quote,c=ctx)=>runtime.execute({role:"local_reviewer",selectedSkillIds:["claim-evidence-review"],tool:"source.verify",arguments:{evidence_id:source.evidence_id,expected_source_ref:source.data.source_ref,expected_version:"v1.0.0",required_quote:quote,claim:quote},evidenceContext:c});
 const page1=await read({...args,max_chars:first.length});assert.equal(page1.data.excerpt,first);assert.equal(page1.data.next_offset_chars,first.length);
 moved=true;
 const resumed=runtime.createEvidenceContext({observations:[{results:[{result:page1}]}]});
 const implicit=await read({...args,offset_chars:page1.data.next_offset_chars},resumed);
 assert.equal(implicit.data.revision,oldRev);assert.equal(implicit.data.excerpt,wanted);assert.equal(implicit.data.prior_evidence_id,page1.evidence_id);
 const missing=await verify(page1,wanted);assert.equal(missing.data.required_quote_status,"UNKNOWN");assert.equal(missing.data.usable_for_supported_claim,false);assert.equal(missing.data.verification_decision,"INSUFFICIENT_SEMANTIC_AUTHORITY");
 const page2=await read({...args,offset_chars:page1.data.next_offset_chars,prior_evidence_id:page1.evidence_id},resumed);
 assert.equal(page2.data.excerpt,wanted);assert.equal(page2.data.version,"v1.0.0");assert.equal(page2.data.revision,oldRev);assert.equal(page2.data.source_ref,page1.data.source_ref);assert.equal(page2.data.blob_sha,page1.data.blob_sha);assert.equal(page2.data.content_sha256,page1.data.content_sha256);
 assert.equal(page2.data.prior_evidence_id,page1.evidence_id);assert.equal(page2.data.version_binding,"PRIOR_REGISTERED_ORIGINAL");
 assert.ok(calls.at(-2).endsWith("/commits/"+oldRev));assert.ok(calls.at(-1).endsWith("?ref="+oldRev));
 const same=await verify(page2,wanted,resumed);assert.equal(same.data.required_quote_status,"VERIFIED");assert.equal(same.data.version_applicability_status,"VERIFIED");assert.equal(same.data.usable_for_supported_claim,true);assert.equal(same.data.request_binding.actor_role,"local_reviewer");
 const anchor=await read({...args,anchor:wanted},resumed);assert.equal(anchor.data.source_ref,page1.data.source_ref);assert.equal(anchor.data.excerpt,wanted);assert.ok(anchor.data.prior_evidence_id);assert.ok(calls.at(-2).endsWith("/commits/"+oldRev));
 const before=calls.length;
 for(const patch of [{prior_evidence_id:"TRE_"+"f".repeat(24)},{prior_evidence_id:page1.evidence_id,repository:"other/repo"},{prior_evidence_id:page1.evidence_id,ref:"v2.0.0"},{prior_evidence_id:page1.evidence_id,path:"OTHER.md"}]){
  await assert.rejects(()=>read({...args,...patch,offset_chars:first.length},resumed),/PUBLIC_GITHUB_CONTINUATION_/);assert.equal(calls.length,before);
 }
 await assert.rejects(()=>runtime.execute({role:"local_reviewer",selectedSkillIds:["claim-evidence-review"],tool:"authority.github.read",arguments:{...args,prior_evidence_id:page1.evidence_id},evidenceContext:resumed}),/TOOL_NOT/);assert.equal(calls.length,before);
 wrongBlob=true;await assert.rejects(()=>read({...args,prior_evidence_id:page1.evidence_id,offset_chars:first.length},resumed),/PUBLIC_GITHUB_CONTINUATION_CONTENT_MISMATCH/);
 wrongBlob=false;const whole=await read({...args,prior_evidence_id:page1.evidence_id},resumed);assert.equal(whole.data.excerpt,original);assert.equal((await verify(whole,"No such original quote",resumed)).data.required_quote_status,"FAIL");
 // A fresh discovery is a distinct version observation, not a continuation.
 const fresh=await read(args,resumed);assert.equal(fresh.data.revision,newRev);assert.notEqual(fresh.data.source_ref,page1.data.source_ref);
 const n=calls.length;await assert.rejects(()=>read({...args,offset_chars:first.length},resumed),/PUBLIC_GITHUB_CONTINUATION_AMBIGUOUS/);assert.equal(calls.length,n);
});

test("UTF16 public Git pages do not split astral characters and retain immutable original evidence",async t=>{
 const http=require("node:http"),root=fs.mkdtempSync(path.join(os.tmpdir(),"qwen-unicode-page-")),repo=path.join(root,"repo");fs.mkdirSync(repo);t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const first="x".repeat(2399),wanted="😀 exact second-page fact.\n",original=first+wanted,raw=Buffer.from(original),sha=crypto.createHash("sha1").update(Buffer.concat([Buffer.from("blob "+raw.length+"\0"),raw])).digest("hex"),wholeHash=crypto.createHash("sha256").update(raw).digest("hex");let moved=false;
 const server=http.createServer((req,res)=>{const u=new URL(req.url,"http://localhost");const output=u.pathname.endsWith("/upstream/project")?{private:false,visibility:"public",full_name:"upstream/project"}:u.pathname.includes("/commits/")?{sha:u.pathname.endsWith("/v1.0.0")&&moved?"b".repeat(40):revision}:{type:"file",path:"README.md",encoding:"base64",content:raw.toString("base64"),size:raw.length,sha};res.writeHead(200,{"content-type":"application/json"});res.end(JSON.stringify(output));});await new Promise(r=>server.listen(0,"127.0.0.1",r));t.after(()=>new Promise(r=>server.close(r)));
 const fetchImpl=(url,opts)=>{const u=new URL(url);assert.equal(u.origin,"https://api.github.com");return fetch("http://127.0.0.1:"+server.address().port+u.pathname+u.search,opts);};
 const runtime=createReadOnlyToolRuntime({repo,repoPolicy:new RepoPolicy({workspaceRoot:root,allowlist:"repo"}),authoritySearchMode:"COLLECT_ONLY",publicGitHubFetch:fetchImpl}),ctx=runtime.createEvidenceContext();
 const read=(a,c=ctx)=>runtime.execute({role:"researcher",selectedSkillIds:["evidence-first-research"],tool:"authority.github.read",arguments:a,evidenceContext:c});
 const page1=await read({...args,max_chars:2400});assert.equal(page1.data.excerpt.isWellFormed(),true);assert.equal(page1.data.excerpt,first);assert.equal(page1.data.next_offset_chars,2399);
 assert.equal(page1.data.content_sha256,wholeHash);assert.equal(page1.data.blob_sha,sha);moved=true;
 const resumed=runtime.createEvidenceContext({observations:[{results:[{result:page1}]}]});
 await assert.rejects(()=>read({...args,offset_chars:2400,prior_evidence_id:page1.evidence_id},resumed),/PUBLIC_GITHUB_RANGE_INVALID/);
 await assert.rejects(()=>read({...args,offset_chars:2399,max_chars:1,prior_evidence_id:page1.evidence_id},resumed),/PUBLIC_GITHUB_PAGE_TOO_SMALL/);
 const pair=await read({...args,offset_chars:2399,max_chars:2,prior_evidence_id:page1.evidence_id},resumed);assert.equal(pair.data.excerpt,"😀");assert.equal(pair.data.next_offset_chars,2401);
 const page2=await read({...args,offset_chars:2399,prior_evidence_id:page1.evidence_id},resumed);assert.equal(page2.data.excerpt,wanted);assert.equal(page2.data.next_offset_chars,null);assert.equal(page2.data.revision,revision);assert.equal(page2.data.content_sha256,wholeHash);assert.equal(page2.data.blob_sha,sha);assert.equal(page2.data.prior_evidence_id,page1.evidence_id);assert.equal(page2.data.version_binding,"PRIOR_REGISTERED_ORIGINAL");
 assert.deepEqual(Buffer.from(page1.data.excerpt+page2.data.excerpt),raw);
 const checked=await runtime.execute({role:"local_reviewer",selectedSkillIds:["claim-evidence-review"],tool:"source.verify",arguments:{evidence_id:page2.evidence_id,expected_source_ref:page2.data.source_ref,expected_version:"v1.0.0",required_quote:wanted.trim(),claim:wanted},evidenceContext:resumed});
 assert.equal(checked.data.required_quote_status,"VERIFIED");assert.equal(checked.data.usable_for_supported_claim,true);
});

test("public Git verified full coverage includes the original UTF8 BOM and exact whole-line anchors",async t=>{
 const http=require("node:http"),root=fs.mkdtempSync(path.join(os.tmpdir(),"qwen-bom-page-")),repo=path.join(root,"repo");fs.mkdirSync(repo);t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const first="\ufeff# Exact heading",original=first+"\nExact source fact.\n",raw=Buffer.from(original),sha=crypto.createHash("sha1").update(Buffer.concat([Buffer.from("blob "+raw.length+"\0"),raw])).digest("hex"),wholeHash=crypto.createHash("sha256").update(raw).digest("hex");
 const server=http.createServer((req,res)=>{const u=new URL(req.url,"http://localhost"),output=u.pathname.endsWith("/upstream/project")?{private:false,visibility:"public",full_name:"upstream/project"}:u.pathname.includes("/commits/")?{sha:revision}:{type:"file",path:"README.md",encoding:"base64",content:raw.toString("base64"),size:raw.length,sha};res.writeHead(200,{"content-type":"application/json"});res.end(JSON.stringify(output));});await new Promise(r=>server.listen(0,"127.0.0.1",r));t.after(()=>new Promise(r=>server.close(r)));
 const fetchImpl=(url,opts)=>{const u=new URL(url);assert.equal(u.origin,"https://api.github.com");return fetch("http://127.0.0.1:"+server.address().port+u.pathname+u.search,opts);};
 const runtime=createReadOnlyToolRuntime({repo,repoPolicy:new RepoPolicy({workspaceRoot:root,allowlist:"repo"}),authoritySearchMode:"COLLECT_ONLY",publicGitHubFetch:fetchImpl}),ctx=runtime.createEvidenceContext();
 const read=(a,c=ctx)=>runtime.execute({role:"researcher",selectedSkillIds:["evidence-first-research"],tool:"authority.github.read",arguments:a,evidenceContext:c});
 const full=await read(args);assert.equal(full.data.retrieval_status,"VERIFIED_BLOB");assert.equal(full.data.blob_sha,sha);assert.equal(full.data.content_sha256,wholeHash);assert.equal(full.data.next_offset_chars,null);
 const checked=await runtime.execute({role:"local_reviewer",selectedSkillIds:["claim-evidence-review"],tool:"source.verify",arguments:{evidence_id:full.evidence_id,expected_source_ref:full.data.source_ref,expected_version:"v1.0.0",required_quote:first,claim:original},evidenceContext:ctx});
 console.log("BOM_ORIGINAL_OBSERVATION",JSON.stringify({length:full.data.source_length_chars,expectedLength:original.length,byteMatch:Buffer.from(full.data.excerpt).equals(raw),quote:checked.data.required_quote_status}));
 assert.equal(full.data.source_length_chars,original.length);assert.deepEqual(Buffer.from(full.data.excerpt),raw);assert.equal(checked.data.required_quote_status,"VERIFIED");assert.equal(checked.data.usable_for_supported_claim,true);
 const page1=await read({...args,max_chars:1});assert.equal(page1.data.excerpt,"\ufeff");assert.equal(page1.data.next_offset_chars,1);
 const page2=await read({...args,offset_chars:1,prior_evidence_id:page1.evidence_id});assert.equal(page2.data.source_length_chars,original.length);assert.equal(page2.data.content_sha256,wholeHash);assert.deepEqual(Buffer.from(page1.data.excerpt+page2.data.excerpt),raw);
 const anchored=await read({...args,anchor:first});assert.equal(anchored.data.offset_chars,0);assert.equal(anchored.data.matched_anchor,first);assert.equal(anchored.data.excerpt,original);
 await assert.rejects(()=>read({...args,anchor:first.slice(1)}),/PUBLIC_GITHUB_ANCHOR_NOT_FOUND/);
 const second=await read({...args,anchor:"Exact source fact."});assert.equal(second.data.offset_chars,first.length+1);assert.equal(second.data.excerpt,"Exact source fact.\n");
});
