"use strict";

const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {makeEvidenceRecord}=require("../control/evidence-registry.js");
const baseRuntime=require("../control/read-only-tool-runtime-base.js");
const {RepoPolicy}=require("../repo-policy.js");
const {createReadOnlyToolRuntime}=require("../control/read-only-tool-runtime.js");
const {runRoleWithReadOnlyTools}=require("../control/tool-loop.js");
const {STATUS,DECISION,verifySourceBoundary}=require("../control/source-verifier.js");

function fixture(){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"debugai-source-verify-"));assert.equal(fs.statSync(root).mode & 0o777,0o700);
  const repo=path.join(root,"repo");fs.mkdirSync(repo);fs.writeFileSync(path.join(repo,"package.json"),JSON.stringify({scripts:{test:"node --test"}}));
  const repoPolicy=new RepoPolicy({workspaceRoot:root}),runtime=createReadOnlyToolRuntime({repo,repoPolicy});
  return{root,repo,repoPolicy,runtime,cleanup:()=>fs.rmSync(root,{recursive:true,force:true})};
}
function official(payload={}){return makeEvidenceRecord("OFFICIAL_EXTERNAL",{title:"Official runtime guide",source_ref:"OFFICIAL-1",excerpt:"Node 24.20.0 requires feature X.",version:"24.20.0",...payload},{sourceRef:"OFFICIAL-1"});}
function context(runtime,record){return runtime.createEvidenceContext({user:JSON.stringify({evidence:[record]}),baseEvidenceIds:[record.evidence_id],observations:[]});}

test("source.verify supports only exact direct source text with exact structured version binding",async()=>{
  const f=fixture();try{
    const record=official(),evidenceContext=context(f.runtime,record);
    const result=await f.runtime.execute({role:"researcher",selectedSkillIds:["source-verifier"],tool:"source.verify",arguments:{evidence_id:record.evidence_id,expected_source_ref:"OFFICIAL-1",expected_version:"24.20.0",required_quote:"requires feature X",claim:"Node 24.20.0 requires feature X."},evidenceContext});
    assert.equal(result.tool,"source.verify");assert.equal(result.integrity.content_trust,"SOURCE_VERIFICATION_BOUNDARY_DATA");
    assert.equal(result.data.provenance_status,STATUS.VERIFIED);assert.equal(result.data.source_identity_status,STATUS.VERIFIED);assert.equal(result.data.version_applicability_status,STATUS.VERIFIED);assert.equal(result.data.required_quote_status,STATUS.VERIFIED);assert.equal(result.data.claim_support_status,STATUS.SUPPORTED);assert.equal(result.data.verification_decision,DECISION.VERIFIED_BOUNDARY);assert.equal(result.data.usable_for_supported_claim,true);assert.match(result.data.verification_id,/^SVR_[a-f0-9]{24}$/);
  }finally{f.cleanup();}
});

test("researcher frozen tool loop can request source.verify and receives only the runtime verification result",async()=>{
  const f=fixture();try{
    const record=official(),calls=[];let round=0;
    const aiCore={call:async(role,opts)=>{
      calls.push({role,selectedSkillIds:[...(opts.selectedSkillIds||[])],user:opts.user});round++;
      if(round===1)return{content:JSON.stringify({tool_requests:[{tool:"source.verify",arguments:{evidence_id:record.evidence_id,expected_source_ref:"OFFICIAL-1",expected_version:"24.20.0",claim:"Node 24.20.0 requires feature X."},reason:"verify direct support"}]})};
      return{content:JSON.stringify({research_status:"SUPPORTED",answer:"direct official evidence verified",evidence_refs:[record.evidence_id]})};
    }};
    const out=await runRoleWithReadOnlyTools({aiCore,role:"researcher",system:"Researcher JSON only",user:JSON.stringify({evidence:[record]}),toolRuntime:f.runtime,baseEvidenceIds:[record.evidence_id],strictEvidenceRefs:true,maxToolRounds:2,maxToolCalls:2});
    assert.equal(calls.length,2);assert.deepEqual(calls[0].selectedSkillIds,calls[1].selectedSkillIds);assert.equal(calls[0].selectedSkillIds.includes("source-verifier"),true);
    assert.equal(out.tool_loop.total_calls,1);assert.equal(out.tool_loop.observations.length,1);
    const verified=out.tool_loop.observations[0].results[0].result;assert.equal(verified.tool,"source.verify");assert.equal(verified.data.claim_support_status,STATUS.SUPPORTED);assert.equal(verified.data.version_applicability_status,STATUS.VERIFIED);assert.equal(verified.data.usable_for_supported_claim,true);
    assert.match(calls[1].user,/RUNTIME_TOOL_OBSERVATIONS_DATA_ONLY/);assert.match(calls[1].user,/SOURCE_VERIFICATION_BOUNDARY_DATA|source-verification/);
  }finally{f.cleanup();}
});

test("version mismatch rejects applicability while missing semantic match stays UNKNOWN rather than UNSUPPORTED",async()=>{
  const f=fixture();try{
    const record=official(),evidenceContext=context(f.runtime,record);
    const wrongVersion=await f.runtime.execute({role:"researcher",selectedSkillIds:["version-specific-research"],tool:"source.verify",arguments:{evidence_id:record.evidence_id,expected_version:"22.0.0",claim:"Node 24.20.0 requires feature X."},evidenceContext});
    assert.equal(wrongVersion.data.version_applicability_status,STATUS.FAIL);assert.equal(wrongVersion.data.verification_decision,DECISION.REJECTED_BOUNDARY);assert.equal(wrongVersion.data.usable_for_supported_claim,false);
    const paraphrase=await f.runtime.execute({role:"researcher",selectedSkillIds:["source-verifier"],tool:"source.verify",arguments:{evidence_id:record.evidence_id,expected_version:"24.20.0",claim:"feature X is mandatory on Node 24.20.0"},evidenceContext});
    assert.equal(paraphrase.data.claim_support_status,STATUS.UNKNOWN);assert.equal(paraphrase.data.verification_decision,DECISION.INSUFFICIENT_SEMANTIC_AUTHORITY);assert.equal(paraphrase.data.usable_for_supported_claim,false);
  }finally{f.cleanup();}
});

test("internal KB claim metadata never becomes semantic claim authority",async()=>{
  const f=fixture();try{
    const claim="Node 24.20.0 requires feature X.",record=makeEvidenceRecord("INTERNAL_KB",{id:"K1",claim,version:"24.20.0"},{sourceRef:"K1"}),evidenceContext=context(f.runtime,record);
    const result=await f.runtime.execute({role:"researcher",selectedSkillIds:["source-verifier"],tool:"source.verify",arguments:{evidence_id:record.evidence_id,expected_version:"24.20.0",claim},evidenceContext});
    assert.equal(result.data.provenance_status,STATUS.VERIFIED);assert.equal(result.data.version_applicability_status,STATUS.VERIFIED);assert.equal(result.data.claim_support_status,STATUS.UNKNOWN);assert.equal(result.data.verification_decision,DECISION.INSUFFICIENT_SEMANTIC_AUTHORITY);assert.equal(result.data.usable_for_supported_claim,false);
  }finally{f.cleanup();}
});

test("source.read direct content can support only an exact normalized claim",async()=>{
  const f=fixture();try{
    const sourceResult=baseRuntime.makeToolResult("source.read",{path:"server/a.js",sha256:"a".repeat(64),content:"const answer = 41;"}),evidenceContext=context(f.runtime,sourceResult);
    const exact=await f.runtime.execute({role:"researcher",selectedSkillIds:["source-verifier"],tool:"source.verify",arguments:{evidence_id:sourceResult.evidence_id,expected_source_ref:"source.read",claim:"const answer = 41;"},evidenceContext});
    assert.equal(exact.data.claim_support_status,STATUS.SUPPORTED);assert.equal(exact.data.verification_decision,DECISION.VERIFIED_BOUNDARY);assert.equal(exact.data.usable_for_supported_claim,true);
    const inferred=await f.runtime.execute({role:"researcher",selectedSkillIds:["source-verifier"],tool:"source.verify",arguments:{evidence_id:sourceResult.evidence_id,expected_source_ref:"source.read",claim:"answer equals forty one"},evidenceContext});
    assert.equal(inferred.data.claim_support_status,STATUS.UNKNOWN);assert.equal(inferred.data.usable_for_supported_claim,false);
  }finally{f.cleanup();}
});

test("explicit contradiction can return UNSUPPORTED but mere absence never does",()=>{
  const claim="legacy API is supported",record=official({excerpt:"Different source text",contradicts:[claim]});
  const contradicted=verifySourceBoundary({evidenceId:record.evidence_id,sourceType:record.source_type,sourceRef:record.source_ref,payload:record.payload,integrityDigest:record.integrity.content_sha256,args:{claim}});
  assert.equal(contradicted.claim_support_status,STATUS.UNSUPPORTED);assert.equal(contradicted.verification_decision,DECISION.REJECTED_BOUNDARY);
  const absent=verifySourceBoundary({evidenceId:record.evidence_id,sourceType:record.source_type,sourceRef:record.source_ref,payload:{excerpt:"Different source text"},integrityDigest:record.integrity.content_sha256,args:{claim}});
  assert.equal(absent.claim_support_status,STATUS.UNKNOWN);assert.equal(absent.verification_decision,DECISION.INSUFFICIENT_SEMANTIC_AUTHORITY);
});

test("source.verify rejects arbitrary evidence ids and is accessible only through a selected skill that allows it",async()=>{
  const f=fixture();try{
    const record=official(),evidenceContext=context(f.runtime,record);
    await assert.rejects(()=>f.runtime.execute({role:"researcher",selectedSkillIds:["source-priority-filter"],tool:"source.verify",arguments:{evidence_id:record.evidence_id},evidenceContext}),/TOOL_NOT_IN_SELECTED_SKILLS/);
    await assert.rejects(()=>f.runtime.execute({role:"researcher",selectedSkillIds:["source-verifier"],tool:"source.verify",arguments:{evidence_id:"EVI_NOT_REGISTERED"},evidenceContext}),/SOURCE_VERIFY_EVIDENCE_NOT_REGISTERED/);
  }finally{f.cleanup();}
});

test("tampered registered evidence cannot reach source verification",()=>{
  const f=fixture();try{
    const record=official(),tampered={...record,payload:{...record.payload,excerpt:"tampered"}};
    assert.throws(()=>context(f.runtime,tampered),/EVIDENCE_RECORD_HASH_MISMATCH/);
  }finally{f.cleanup();}
});

test("independent reviewer can verify registered source through either existing review skill without network or mutation permission",async()=>{
  const f=fixture();try{
    const {compileInvocation}=require("../control/invocation-compiler.js");
    const {getRoleContract}=require("../control/role-contracts.js");
    const {classifyTool}=require("../control/tool-risk.js");
    const record=official(),evidenceContext=context(f.runtime,record);
    const invocation=compileInvocation("local_reviewer",{task:"review evidence"});
    assert.ok(invocation.selected_skill_ids.includes("claim-evidence-review"));
    const args={evidence_id:record.evidence_id,expected_version:"24.20.0",required_quote:"requires feature X",claim:"Node 24.20.0 requires feature X."};
    for(const selectedSkillIds of [invocation.selected_skill_ids,["source-verifier"]]){
      const verified=await f.runtime.execute({role:"local_reviewer",selectedSkillIds,tool:"source.verify",arguments:args,evidenceContext});
      assert.equal(verified.data.usable_for_supported_claim,true);
    }
    assert.equal(classifyTool("source.verify"),2);
    assert.equal(getRoleContract("local_reviewer").network_scope,"LOCAL_ONLY");
    assert.equal(getRoleContract("local_reviewer").write_scope,"NONE");
    assert.ok(!getRoleContract("local_reviewer").allowed_tools.includes("authority.search"));
    await assert.rejects(()=>f.runtime.execute({role:"local_reviewer",selectedSkillIds:["claim-evidence-review"],tool:"source.verify",arguments:{evidence_id:"EVI_NOT_REGISTERED"},evidenceContext}),/SOURCE_VERIFY_EVIDENCE_NOT_REGISTERED/);
    await assert.rejects(()=>f.runtime.execute({role:"local_reviewer",selectedSkillIds:["fresh-context-review"],tool:"source.verify",arguments:args,evidenceContext}),/TOOL_NOT_IN_SELECTED_SKILLS/);
    await assert.rejects(()=>f.runtime.execute({role:"local_reviewer",selectedSkillIds:["claim-evidence-review"],tool:"authority.search",arguments:{query:"x"},evidenceContext}),/TOOL_NOT_IN_SELECTED_SKILLS/);
  }finally{f.cleanup();}
});

test("source.verify never accepts a required quote found only in derived metadata",async()=>{
  const f=fixture();try{
    const record=official({summary:"Feature Y is mandatory."}),evidenceContext=context(f.runtime,record);
    const result=await f.runtime.execute({role:"researcher",selectedSkillIds:["source-verifier"],tool:"source.verify",arguments:{evidence_id:record.evidence_id,claim:"Node 24.20.0 requires feature X.",required_quote:"Feature Y is mandatory."},evidenceContext});
    assert.equal(result.data.claim_support_status,STATUS.SUPPORTED);
    assert.equal(result.data.required_quote_status,STATUS.FAIL);
    assert.equal(result.data.verification_decision,DECISION.REJECTED_BOUNDARY);
    assert.equal(result.data.usable_for_supported_claim,false);
    const kb=makeEvidenceRecord("INTERNAL_KB",{summary:"unverified summary"},{sourceRef:"KB1"});
    const unknown=await f.runtime.execute({role:"local_reviewer",selectedSkillIds:["claim-evidence-review"],tool:"source.verify",arguments:{evidence_id:kb.evidence_id,required_quote:"unverified summary"},evidenceContext:context(f.runtime,kb)});
    assert.equal(unknown.data.required_quote_status,STATUS.UNKNOWN);
    assert.equal(unknown.data.verification_decision,DECISION.INSUFFICIENT_SEMANTIC_AUTHORITY);
    assert.equal(unknown.data.usable_for_supported_claim,false);
  }finally{f.cleanup();}
});

test("verbatim source quote preserves case, indentation and Unicode, even in a larger admitted source page",()=>{
  const args={evidenceId:"TRE_"+"a".repeat(24),sourceType:"TOOL_RESULT:source.read",sourceRef:"source.read",integrityDigest:"a".repeat(64),payload:{content:"x".repeat(4500)+"\n  const Value = 'Ａ';\n"}};
  for(const required_quote of ["const value = 'Ａ';","const Value = 'A';","const  Value = 'Ａ';"]){
    const r=verifySourceBoundary({...args,args:{required_quote}});
    assert.equal(r.required_quote_status,STATUS.FAIL);assert.equal(r.verification_decision,DECISION.REJECTED_BOUNDARY);
  }
  assert.equal(verifySourceBoundary({...args,args:{required_quote:"  const Value = 'Ａ';"}}).required_quote_status,STATUS.VERIFIED);
});

test("public research boundary requires cited original and independently registered exact-version quote receipt",()=>{
 const {verifiedPublicResearchBoundary}=require("../control/source-verifier.js");
 const source=baseRuntime.makeToolResult("authority.github.read",{retrieval_status:"VERIFIED_BLOB",source_ref:"https://github.com/example/project/blob/abc/README.md",version:"v1.2.3",excerpt:"Original documentation."});
 const data=verifySourceBoundary({evidenceId:source.evidence_id,sourceType:"TOOL_RESULT:authority.github.read",sourceRef:source.data.source_ref,payload:source.data,integrityDigest:source.integrity.result_sha256,args:{expected_version:"v1.2.3",expected_source_ref:source.data.source_ref,required_quote:"Original documentation."}});
 const receipt=baseRuntime.makeToolResult("source.verify",data);
 const research={research_status:"SUPPORTED",bound_version:"v1.2.3",evidence_refs:[source.evidence_id]};
 assert.equal(verifiedPublicResearchBoundary(research,[source,receipt]),true);
 assert.equal(verifiedPublicResearchBoundary(research,[source]),false);
 assert.equal(verifiedPublicResearchBoundary({...research,bound_version:"v2.0.0"},[source,receipt]),false);
 assert.equal(verifiedPublicResearchBoundary({...research,research_status:"INSUFFICIENT_EVIDENCE"},[source,receipt]),false);
 assert.equal(verifiedPublicResearchBoundary(research,[source,{...receipt,data:{...data,integrity_digest:"0".repeat(64)}}]),false);
 assert.equal(data.claim_support_status,"NOT_REQUESTED");assert.equal(data.usable_for_supported_claim,false);
});

test("public source verification must bind the exact retrieved receipt and literal quotation",()=>{
 const {verifiedPublicSourceReceipt}=require("../control/source-verifier.js");
 const r=baseRuntime.makeToolResult("authority.github.read",{source_ref:"https://github.com/example/project/blob/rev/LICENSE",version:"v1",excerpt:"Permission is granted.",retrieval_status:"VERIFIED_BLOB"});
 const receipt=verifySourceBoundary({evidenceId:r.evidence_id,sourceType:"TOOL_RESULT:authority.github.read",sourceRef:r.data.source_ref,payload:r.data,integrityDigest:r.integrity.result_sha256,args:{expected_source_ref:r.data.source_ref,expected_version:"v1",required_quote:r.data.excerpt}});
 const wrap=d=>baseRuntime.makeToolResult("source.verify",d);
 assert.equal(verifiedPublicSourceReceipt(r,wrap(receipt)),true);
 for(const change of [{integrity_digest:"0".repeat(64)},{source_ref:"https://github.com/example/project/blob/other/LICENSE"},{required_quote_status:"NOT_REQUESTED"},{source_type:"OFFICIAL_EXTERNAL"}])assert.equal(verifiedPublicSourceReceipt(r,wrap({...receipt,...change})),false);
});

test("verified public blob uses exact source/version/claim and request-bound verification receipt",async()=>{
 const f=fixture();try{
  const {verifiedPublicSourceReceipt,verifiedPublicResearchBoundary}=require("../control/source-verifier.js");
  const {contentHash}=require("../../orchestrator/durable-contracts.js");
  const source=baseRuntime.makeToolResult("authority.github.read",{retrieval_status:"VERIFIED_BLOB",source_ref:"https://github.com/example/project/blob/AbC/README.md",version:"v1.2.3",excerpt:"Use --Foo with value Ａ."});
  const evidenceContext=context(f.runtime,source);
  const args={evidence_id:source.evidence_id,expected_source_ref:source.data.source_ref,expected_version:"v1.2.3",required_quote:"--Foo",claim:source.data.excerpt};
  const verify=async argument=>(await f.runtime.execute({role:"local_reviewer",selectedSkillIds:["claim-evidence-review"],tool:"source.verify",arguments:argument,evidenceContext}));
  const proper=await verify(args);
  assert.equal(proper.data.usable_for_supported_claim,true);
  assert.equal(verifiedPublicSourceReceipt(source,proper),true);
  assert.equal(verifiedPublicResearchBoundary({research_status:"SUPPORTED",bound_version:"v1.2.3",evidence_refs:[source.evidence_id]},[source,proper]),true);
  const wrongVersion=await verify({...args,expected_version:"V1.2.3"});
  assert.equal(wrongVersion.data.version_applicability_status,"FAIL");
  const wrongClaim=await verify({...args,claim:"Use --foo with value A."});
  assert.equal(wrongClaim.data.claim_support_status,"UNKNOWN");
  assert.equal(wrongClaim.data.usable_for_supported_claim,false);
  const wrongIdentity=await verify({...args,expected_source_ref:" "+source.data.source_ref});
  assert.equal(wrongIdentity.data.source_identity_status,"FAIL");
  // Changing request-binding bytes, even behind a newly registered TRE
  // hash, cannot reuse the original source-verification ID.
  const tampered={...proper.data,request_binding:{...proper.data.request_binding,required_quote_sha256:"0".repeat(64)}};
  assert.equal(verifiedPublicSourceReceipt(source,baseRuntime.makeToolResult("source.verify",tampered)),false);
  const changedSource={...source,data:{...source.data,excerpt:"Changed primary original."}};
  assert.equal(verifiedPublicSourceReceipt(changedSource,proper),false);
  // Preserve the actual old v1 receipt digest without pretending it has a
  // new request or reviewer identity binding.
  const {schema,verification_id,semantic_policy,request_binding,...oldMaterial}=proper.data;
  const old={schema,verification_id:"SVR_"+contentHash(oldMaterial).slice(0,24),...oldMaterial,semantic_policy};
  assert.equal(verifiedPublicSourceReceipt(source,baseRuntime.makeToolResult("source.verify",old)),true);
 }finally{f.cleanup();}
});

test("legacy external evidence cannot relabel a registered locator without changing the hashed source payload",()=>{
 const f=fixture();try{
  const original=official();
  const tampered={...original,source_ref:"OTHER-PRIMARY"};
  assert.throws(()=>context(f.runtime,tampered),/EVIDENCE_OFFICIAL_SOURCE_IDENTITY_MISMATCH/);
  assert.doesNotThrow(()=>context(f.runtime,original));
  const legacyAlias=makeEvidenceRecord("OFFICIAL_EXTERNAL",{id:"OLD-RECORD",source_ref:"OLD-CITATION",url:"https://example.test/old",excerpt:"Old public text."},{sourceRef:"https://example.test/old"});
  assert.doesNotThrow(()=>context(f.runtime,legacyAlias));
 }finally{f.cleanup();}
});
