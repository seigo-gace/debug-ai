"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {createWorkflow}=require("../workflow.js");
const {RepoPolicy}=require("../repo-policy.js");
const {RunAuthority}=require("../run-authority.js");

class FakeDurableIo{
  constructor(){this.records=new Map();}
  readRecord(key,{expectedSchema=null,allowMissing=false}={}){if(!this.records.has(key)){if(allowMissing)return null;throw new Error(`MISSING:${key}`);}const value=structuredClone(this.records.get(key));if(expectedSchema&&value.schema!==expectedSchema)throw new Error(`SCHEMA:${key}:${value.schema}`);return value;}
  writeImmutableRecord(key,record){if(this.records.has(key)){const prior=JSON.stringify(this.records.get(key)),next=JSON.stringify(record);if(prior!==next)throw new Error(`IMMUTABLE_CONFLICT:${key}`);return;}this.records.set(key,structuredClone(record));}
  replaceRecord(key,record){this.records.set(key,structuredClone(record));}
}

function fixture(durable=false){
  const workspace=fs.mkdtempSync(path.join(os.tmpdir(),"debugai-codegen-bench-"));
  const repo=path.join(workspace,"debug-ai");fs.mkdirSync(repo);
  fs.writeFileSync(path.join(repo,"source.txt"),"source\n");
  const runtimeRoot=path.join(workspace,"runtime");fs.mkdirSync(runtimeRoot);
  const repoPolicy=new RepoPolicy({workspaceRoot:workspace});
  const authority=new RunAuthority({runtimeRoot,repoPolicy,...(durable?{durableIo:new FakeDurableIo()}:{})});
  const records=[];
  const runtimeEvidence={
    write(runId,type,payload){records.unshift({run_id:runId,type,payload});return{id:"x",path:"x"};},
    list(runId,{types=[],limit=100}={}){return records.filter(x=>x.run_id===runId&&(!types.length||types.includes(x.type))).slice(0,limit);}
  };
  return{workspace,repo,repoPolicy,authority,runtimeEvidence,cleanup:()=>fs.rmSync(workspace,{recursive:true,force:true})};
}

test("async codegen benchmark invokes patch engineer only and returns candidate by polling",async()=>{
  const f=fixture();try{
    const roles=[];
    const aiCore={call:async(role)=>{roles.push(role);assert.equal(role,"patch_engineer");return{content:JSON.stringify({summary:"candidate",operations:[{type:"create",path:".debugai_codegen_benchmark/s01.py",content:"def select_latest_version(tags):\n    return None\n"}]}),telemetry:{queue_wait_ms:7,prepare_ms:2,upstream_request_wall_ms:11,parse_validate_ms:1,role_wall_ms:21,request_bytes:100,response_bytes:40,prompt_tokens:10,completion_tokens:4,total_tokens:14,prompt_eval_ms:5,decode_ms:6,cache_hit_tokens:0,cache_miss_tokens:10,prefix_hash:"patch-prefix"},control_plane:{selected_skill_ids:["reproduce-before-fix","minimal-diff-planner"]}};}};
    const patchService={create:({result})=>({id:"patch_"+"a".repeat(24),candidate_hash:"a".repeat(64),diff_hash:"b".repeat(64),summary:result.summary,files:result.operations.map(x=>x.path),operations:result.operations,diff:"candidate"})};
    const workflow=createWorkflow({aiCore,patchService,authority:f.authority,repoPolicy:f.repoPolicy,runtimeEvidence:f.runtimeEvidence});
    const accepted=await workflow.startCodegenBenchmark({repo:f.repo,level:"small",case_id:"s01",selected_paths:[".debugai_codegen_benchmark/s01.py"],task:"Implement s01 exactly.",diagnosis:{cause_kind:"SYNTHETIC_CODEGEN_BENCHMARK",public_statement:"Implement s01."}});
    assert.equal(accepted.state,"RUNNING");
    let status;
    for(let i=0;i<50;i++){status=workflow.codegenBenchmarkStatus(accepted.run_id);if(status.state!=="RUNNING")break;await new Promise(r=>setTimeout(r,5));}
    assert.equal(status.state,"DONE");
    assert.equal(status.case_id,"s01");
    assert.equal(status.candidate_qualified,false);
    assert.equal(status.candidate_verification.status,"NOT_CONFIGURED");
    assert.equal(status.candidate.files[0],".debugai_codegen_benchmark/s01.py");
    assert.ok(Number.isInteger(status.duration_ms)&&status.duration_ms>=0);
    assert.equal(status.patch_engineer_runtime.telemetry.queue_wait_ms_known_sum,7);
    assert.equal(status.patch_engineer_runtime.telemetry.upstream_request_wall_ms_known_sum,11);
    assert.equal(status.patch_engineer_runtime.telemetry.prompt_eval_ms_known_sum,5);
    assert.equal(status.patch_engineer_runtime.telemetry.decode_ms_known_sum,6);
    assert.equal(status.patch_engineer_runtime.telemetry.prompt_tokens_known_sum,10);
    assert.deepEqual(status.patch_engineer_runtime.selected_skill_ids,["reproduce-before-fix","minimal-diff-planner","regression-risk-map"]);
    const patchRecord=f.runtimeEvidence.list(accepted.run_id,{types:["patch_candidate"],limit:1})[0];
    assert.equal(patchRecord.payload.patch_engineer_runtime.telemetry.queue_wait_ms_known_sum,7);
    assert.deepEqual(roles,["patch_engineer"]);
    const packet=f.runtimeEvidence.list(accepted.run_id,{types:["patch_packet"],limit:1})[0].payload;
    assert.equal(packet.payload.requirement_contract.input.verbatim_request,"Implement s01 exactly.");
    assert.equal(packet.payload.requirement_contract.input.verbatim_task,"Implement s01 exactly.");
    assert.equal(packet.payload.requirement_contract.input.verbatim_context,null);
    require("../control/runtime-packets.js").assertPatchPacket(packet);
    assert.equal(f.authority.load(accepted.run_id).state,"WAITING_APPROVAL");
  }finally{f.cleanup();}
});

test("async codegen benchmark rejects paths outside the isolated benchmark namespace",async()=>{
  const f=fixture();try{
    const workflow=createWorkflow({aiCore:{call:async()=>{throw new Error("SHOULD_NOT_CALL");}},patchService:{create:()=>{throw new Error("SHOULD_NOT_CREATE");}},authority:f.authority,repoPolicy:f.repoPolicy,runtimeEvidence:f.runtimeEvidence});
    await assert.rejects(()=>workflow.startCodegenBenchmark({repo:f.repo,level:"small",case_id:"s01",selected_paths:["server/main.js"],task:"bad",diagnosis:{cause_kind:"SYNTHETIC_CODEGEN_BENCHMARK"}}),/CODEGEN_BENCHMARK_PATH_INVALID/);
  }finally{f.cleanup();}
});

test("isolated codegen failure does not invoke 4B diagnosis or review and retains verification",async()=>{
  const f=fixture();try{
    const roles=[];
    const aiCore={call:async(role)=>{roles.push(role);assert.equal(role,"patch_engineer");return{content:JSON.stringify({summary:"candidate",operations:[{type:"create",path:".debugai_codegen_benchmark/s01.py",content:"def select_latest_version(tags):\n    return None\n"}]})};}};
    const patchService={create:({result})=>({schema:"patch-candidate/v1",id:"patch_"+"a".repeat(24),candidate_hash:"a".repeat(64),diff_hash:"b".repeat(64),summary:result.summary,files:result.operations.map(x=>x.path),operations:result.operations,diff:"candidate"})};
    const sandboxVerification={collectCandidate:async()=>({status:"FINAL_INVALID",checks:[{check_type:"UNIT",status:"FAIL",executed:true,exit_code:1}]})};
    const workflow=createWorkflow({aiCore,patchService,authority:f.authority,repoPolicy:f.repoPolicy,runtimeEvidence:f.runtimeEvidence,sandboxVerification,externalReview:{hypothesis:async()=>{throw Error("MUST_NOT_CALL_REVIEW");}}});
    const accepted=await workflow.startCodegenBenchmark({repo:f.repo,level:"small",case_id:"s01",selected_paths:[".debugai_codegen_benchmark/s01.py"],task:"Implement s01 exactly.",diagnosis:{cause_kind:"SYNTHETIC_CODEGEN_BENCHMARK",public_statement:"Implement s01."}});
    let status;
    for(let i=0;i<50;i++){status=workflow.codegenBenchmarkStatus(accepted.run_id);if(status.state!=="RUNNING")break;await new Promise(r=>setTimeout(r,5));}
    assert.equal(status.state,"DONE");
    assert.equal(status.candidate_qualified,false);
    assert.equal(status.candidate_verification.status,"FINAL_INVALID");
    assert.equal(status.candidate_verification.checks[0].status,"FAIL");
    assert.deepEqual(roles,["patch_engineer"]);
    assert.equal(f.runtimeEvidence.list(accepted.run_id,{types:["preapproval_refix_attempt"]}).length,0);
  }finally{f.cleanup();}
});

 test("durable codegen binds Coder and does not resume as ordinary analysis",async()=>{
 const f=fixture(true);try{
 const calls=[];const aiCore={active_role_profile:"QWEN_CODER",local_role_route_binding:"a".repeat(64),commandModelStatus:()=>({configured_models:["qwen35"]}),callRoleModel:async(role,model,opts)=>{calls.push([role,model]);return{content:JSON.stringify({summary:"candidate",operations:[{type:"create",path:".debugai_codegen_benchmark/s01.py",content:"def select_latest_version(tags):\\n    return None\\n"}]})};},call:async()=>{throw Error("LEGACY_NOT_ADMITTED");}};
 const patchService={create:({result})=>({id:"patch_"+"a".repeat(24),candidate_hash:"a".repeat(64),diff_hash:"b".repeat(64),summary:result.summary,files:result.operations.map(x=>x.path),operations:result.operations,diff:"candidate"})};
 const workflow=createWorkflow({aiCore,patchService,authority:f.authority,repoPolicy:f.repoPolicy,runtimeEvidence:f.runtimeEvidence});
 const accepted=await workflow.startCodegenBenchmark({repo:f.repo,level:"small",case_id:"s01",selected_paths:[".debugai_codegen_benchmark/s01.py"],task:"Implement s01 exactly.",diagnosis:{cause_kind:"SYNTHETIC_CODEGEN_BENCHMARK",public_statement:"Implement s01."}});
 let status;for(let i=0;i<100;i++){status=workflow.codegenBenchmarkStatus(accepted.run_id);if(status.state!=="RUNNING")break;await new Promise(r=>setTimeout(r,10));}
 assert.equal(status.state,"DONE",JSON.stringify(status));assert.deepEqual(calls,[["patch_engineer","coder"]]);
 const d=f.authority.loadDurable(accepted.run_id);assert.equal(d.state.job_status,"DONE");assert.equal(d.manifest.policy_refs.codegen_benchmark_only,true);assert.ok(d.manifest.workflow_input_refs.analysis_input);assert.equal(fs.existsSync(path.join(f.repo,".debugai_codegen_benchmark/s01.py")),false);
 await assert.rejects(()=>workflow.resumeAnalysis({runId:accepted.run_id}),/CODEGEN_BENCHMARK_RESUME_NOT_ADMITTED/);await workflow.recoverStartup({awaitCompletion:true});assert.equal(calls.length,1);
 }finally{f.cleanup();}
 });
