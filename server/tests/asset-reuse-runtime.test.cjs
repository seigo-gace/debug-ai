"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const crypto=require("node:crypto");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {RepoPolicy}=require("../repo-policy.js");
const {createReadOnlyToolRuntime,makeToolResult}=require("../control/read-only-tool-runtime.js");
const {runRoleWithReadOnlyTools}=require("../control/tool-loop.js");
const {verifiedPublicAssetToolEvidence}=require("../workflow.js");
const {verifySourceBoundary}=require("../control/source-verifier.js");

function blobSha(text){const bytes=Buffer.from(text);return crypto.createHash("sha1").update(Buffer.concat([Buffer.from("blob "+bytes.length+"\0"),bytes])).digest("hex");}

test("candidate input receives only source-verified public asset receipts",async()=>{
  const source=makeToolResult("authority.github.read",{source_ref:"https://github.com/example/project/blob/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/README.md",version:"v1.0.0",revision:"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",excerpt:"Reusable implementation source.",retrieval_status:"VERIFIED_BLOB"});
  const verification=makeToolResult("source.verify",verifySourceBoundary({evidenceId:source.evidence_id,sourceType:"TOOL_RESULT:authority.github.read",sourceRef:source.data.source_ref,payload:source.data,integrityDigest:source.integrity.result_sha256,args:{expected_source_ref:source.data.source_ref,expected_version:source.data.version,required_quote:source.data.excerpt}}));
  const unverified=makeToolResult("authority.github.read",{...source.data,source_ref:source.data.source_ref.replace("README.md","other.md")});
  assert.deepEqual(verifiedPublicAssetToolEvidence([source,verification]),[source,verification]);
  assert.deepEqual(verifiedPublicAssetToolEvidence([source,unverified]),[]);
});

test("researcher discovers a reusable asset, retrieves its pinned original, verifies it, and resumes the same Work",async()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"debugai-asset-reuse-"));
  const repo=path.join(root,"repo");fs.mkdirSync(repo);fs.writeFileSync(path.join(repo,"package.json"),"{}");
  const revision="68e7d643d0e6931e646fd8895d189fb4e1ee337d";
  const source="export function run({nodes, edges}) { return {nodes, edges}; }\n";
  const sourcePath="assets/dependency-graph-builder/source/index.js";
  const sourceBytes=Buffer.from(source),blob=blobSha(source);
  const fetchCalls=[];
  const publicGitHubFetch=async url=>{
    fetchCalls.push(url);
    if(url.endsWith("/seigo-gace/modular-catalog"))return new Response(JSON.stringify({private:false,visibility:"public",full_name:"seigo-gace/modular-catalog"}));
    if(url.includes("/commits/"))return new Response(JSON.stringify({sha:revision}));
    return new Response(JSON.stringify({type:"file",path:sourcePath,encoding:"base64",content:sourceBytes.toString("base64"),size:sourceBytes.length,sha:blob}));
  };
  const candidate={asset_id:"dependency-graph-builder",repository:"seigo-gace/modular-catalog",ref:revision,path:sourcePath,version:"0.1.0",asset_kind:"capability"};
  const runtime=createReadOnlyToolRuntime({repo,repoPolicy:new RepoPolicy({workspaceRoot:root,allowlist:"repo"}),evidenceSearch:{search:async query=>[{...candidate,query}]},publicGitHubFetch});
  const modelCalls=[];let call=0;
  const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",call:async(_role,opts)=>{
    modelCalls.push(opts);call++;
    if(call===1){const first=JSON.parse(opts.user);assert.equal(first.phase,"PUBLIC_ASSET_DISCOVERY_ONLY");assert.equal(first.required_tool,"authority.search");assert.ok(Buffer.byteLength(opts.user)<1000);return{content:JSON.stringify({tool_requests:[{tool:"authority.search",arguments:{query:"reusable dependency graph builder source contract"},reason:"Discover an authoritative public asset before designing new code"}]})};}
    if(call===2){
      assert.match(opts.user,/dependency-graph-builder/);
      return{content:JSON.stringify({tool_requests:[{tool:"authority.github.read",arguments:{repository:candidate.repository,ref:candidate.ref,path:candidate.path,max_chars:2400},reason:"Retrieve the pinned canonical source for compatibility verification"}]})};
    }
    const marker="\n\nRUNTIME_TOOL_OBSERVATIONS_DATA_ONLY=";
    const view=JSON.parse(opts.user.slice(opts.user.lastIndexOf(marker)+marker.length));
    const original=view.evidence_window.items.find(x=>x.evidence_kind==="TOOL_RESULT:authority.github.read");
    assert.ok(original?.parent_evidence_id);
    assert.ok(view.evidence_window.items.some(x=>x.evidence_kind==="TOOL_RESULT:source.verify"));
    return{content:JSON.stringify({research_status:"SUPPORTED",answer:"Use the pinned canonical dependency graph builder source as the reuse input.",evidence_refs:[original.parent_evidence_id],rejected_source_refs:[],contradictions:[],bound_version:revision})};
  }};
  try{
    const out=await runRoleWithReadOnlyTools({aiCore,role:"researcher",user:JSON.stringify({task:"Find and use a reusable development asset for dependency graph construction; verify its exact canonical source before handing it to the owning Work."}),toolRuntime:runtime,strictEvidenceRefs:true,maxToolRounds:3});
    assert.equal(out.validated_output.research_status,"SUPPORTED");
    assert.equal(out.tool_loop.observations.filter(x=>x.results.some(y=>y.result.tool==="authority.search")).length,1);
    assert.equal(out.tool_loop.observations.flatMap(x=>x.results).filter(x=>x.result.tool==="authority.github.read").length,1);
    assert.equal(out.tool_loop.observations.flatMap(x=>x.results).filter(x=>x.result.tool==="source.verify").length,1);
    assert.equal(fetchCalls.length,3);
    assert.ok(modelCalls.length>=3);
    assert.equal(modelCalls[0].outputEnvelope,"PERSONAL_SCOUT_ACQUIRE_V1");
    assert.deepEqual(modelCalls[0].selectedSkillIds,modelCalls.at(-1).selectedSkillIds);
    assert.ok(modelCalls[0].selectedSkillIds.includes("asset-reuse-research"));
  }finally{fs.rmSync(root,{recursive:true,force:true});}
});


test("empty public asset search does not fall back to internal catalogs",async()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"debugai-asset-fallback-"));
  const repo=path.join(root,"repo");fs.mkdirSync(repo);
  const runtime=createReadOnlyToolRuntime({repo,repoPolicy:new RepoPolicy({workspaceRoot:root,allowlist:"repo"}),evidenceSearch:{search:async()=>[]}});
  let calls=0;
  const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",call:async()=>{
    calls++;
    if(calls===1)return{content:JSON.stringify({tool_requests:[{tool:"authority.search",arguments:{query:"dependency graph asset"},reason:"Discover an authoritative public asset"}]})};
    return{content:JSON.stringify({research_status:"INSUFFICIENT_EVIDENCE",answer:"No authoritative candidate was found.",evidence_refs:[],rejected_source_refs:[],contradictions:[],bound_version:null})};
  }};
  try{
    const out=await runRoleWithReadOnlyTools({aiCore,role:"researcher",user:JSON.stringify({task:"Find and reuse an existing development asset for dependency graph construction."}),toolRuntime:runtime,strictEvidenceRefs:true,maxToolRounds:3});
    const results=out.tool_loop.observations.flatMap(x=>x.results).map(x=>x.result);
    assert.equal(results.filter(x=>x.tool==="authority.search").length,1);
    assert.equal(results.filter(x=>x.tool==="knowledge.search").length,0);
    assert.equal(calls,2);
    assert.equal(out.validated_output.research_status,"INSUFFICIENT_EVIDENCE");
  }finally{fs.rmSync(root,{recursive:true,force:true});}
});
