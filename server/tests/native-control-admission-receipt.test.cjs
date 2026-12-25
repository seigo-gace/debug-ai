"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {readGateErrorDiagnostics}=require("../adapters/chat-model-gate.js");
const {RunAuthority}=require("../run-authority.js"),{RepoPolicy}=require("../repo-policy.js"),{createWorkflow}=require("../workflow.js"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const codes=["NATIVE_DIRECT_OUTPUT_BUDGET_ALIAS_FORBIDDEN","NATIVE_DIRECT_COMPLETION_COUNT_INVALID","NATIVE_DIRECT_CONTEXT_OVERRIDE_NOT_AUTHORIZED","NATIVE_DIRECT_REASONING_TAG_OVERRIDE_FORBIDDEN"];
test("native immutable control refusal is recognized, never a transport retry permission",async()=>{
 for(const code of codes){
  const r=await readGateErrorDiagnostics(new Response(JSON.stringify({error:{code,message:"private body"}}),{status:422}));
  assert.equal(r.code,code);assert.equal(r.confirmed_admission,false);assert.equal(r.recovery,null);assert.doesNotMatch(JSON.stringify(r),/private body/);
 }
});
class Io{constructor(){this.m=new Map();}readRecord(k,{allowMissing=false,expectedSchema=null}={}){if(!this.m.has(k)){if(allowMissing)return null;throw Error("missing:"+k);}const v=structuredClone(this.m.get(k));if(expectedSchema&&v.schema!==expectedSchema)throw Error("schema");return v;}writeImmutableRecord(k,v){if(this.m.has(k))assert.deepEqual(this.m.get(k),v);else this.m.set(k,structuredClone(v));}replaceRecord(k,v){this.m.set(k,structuredClone(v));}}
test("existing owner durably blocks immutable native admission refusal without automatic new attempt",async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"native-admission-")),repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");t.after(()=>fs.rmSync(root,{recursive:true,force:true}));fs.mkdirSync(repo);fs.writeFileSync(path.join(repo,"a.js"),"module.exports=1;");
 const policy=new RepoPolicy({workspaceRoot:root}),io=new Io(),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:io});let calls=0;
 const aiCore={call:async role=>{if(role==="causal_scout"){calls++;throw Object.assign(Error("COMMAND_GATE_INFERENCE_HTTP"),{code:"COMMAND_GATE_INFERENCE_HTTP",meta:{role,status:422,dispatch_mode:"model_gates",upstream_reported_code:codes[0]}});}return{content:JSON.stringify({relevant_files:[],call_path:[],contract_mismatch:null,excluded_files:[],unknowns:[]})};}};
 const w=createWorkflow({aiCore,authority,repoPolicy:policy,repositorySnapshot:()=>"git_fixture"}),accepted=await w.startAnalysis({repo,projectId:"P",rawRequest:"fixture",failure:{message:"fixture"}});
 let state;for(let i=0;i<100;i++){state=authority.loadDurable(accepted.run_id);if(["BLOCKED","RETRY_WAIT","DONE"].includes(state.state.job_status))break;await new Promise(r=>setTimeout(r,10));}
 assert.equal(state.state.job_status,"BLOCKED");const receipt=io.readRecord(state.manifest.workflow_input_refs.last_execution_failure).payload;
 assert.equal(receipt.failure_class,"LOCAL_NATIVE_CONTROL_ADMISSION");assert.equal(receipt.retryable,false);assert.equal(receipt.upstream_reported_code,codes[0]);assert.equal(calls,1);
});
