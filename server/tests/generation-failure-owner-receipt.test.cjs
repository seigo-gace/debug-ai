"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {RunAuthority}=require("../run-authority.js"),{RepoPolicy}=require("../repo-policy.js"),{createWorkflow}=require("../workflow.js"),{scrub}=require("../runtime-evidence.js");
class FixtureIo{
  constructor(){this.records=new Map();}
  readRecord(k,{expectedSchema=null,allowMissing=false}={}){if(!this.records.has(k)){if(allowMissing)return null;throw Error("MISSING:"+k);}const v=structuredClone(this.records.get(k));if(expectedSchema&&v.schema!==expectedSchema)throw Error("SCHEMA:"+k);return v;}
  writeImmutableRecord(k,v){if(this.records.has(k))assert.deepEqual(this.records.get(k),v);else this.records.set(k,structuredClone(v));}
  replaceRecord(k,v){this.records.set(k,structuredClone(v));}
}
const receipt={schema:"debugai.ai-core-generation-recovery/v1",generation_outcome:"UNKNOWN",backend_slot_status:"RECOVERY_PENDING",transport_failure_kind:null,server_reported:true};
for(const [code,upstream,confirmed] of [["COMMAND_GATE_STREAM_INVALID","UPSTREAM_STREAM_INCOMPLETE",true],["COMMAND_GATE_INFERENCE_HTTP","UPSTREAM_UNAVAILABLE",true],["COMMAND_GATE_TRANSPORT_FAILED",null,false]])test("durable owner preserves unknown generation and no automatic replay: "+code,async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"generation-owner-")),repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));fs.mkdirSync(repo);fs.writeFileSync(path.join(repo,"a.js"),"module.exports=42;\n");
  const io=new FixtureIo(),policy=new RepoPolicy({workspaceRoot:root}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:io}),records=[];
  let dispatches=0;
  const aiCore={call:async role=>{
    if(role==="causal_scout"){
      dispatches++;
      throw Object.assign(Error(code),{code,outcome_unknown:true,meta:{role,dispatch_mode:"model_gates",dispatch_started:true,upstream_reported_code:upstream,...(code==="COMMAND_GATE_INFERENCE_HTTP"?{status:503}:{}),...(confirmed?{upstream_generation_recovery:receipt}:{}),private_body:"never output me"}});
    }
    return{content:JSON.stringify({relevant_files:[],call_path:[],contract_mismatch:null,excluded_files:[],unknowns:[]})};
  }};
  const make=owner=>createWorkflow({aiCore,authority:owner,repoPolicy:policy,repositorySnapshot:()=>"git_fixture",runtimeEvidence:{write:(_id,type,payload)=>records.push({type,payload:scrub(payload)})}});
  const w=make(authority);
  const accepted=await w.startAnalysis({repo,projectId:"P",rawRequest:"fixture investigation",failure:{message:"fixture"}});
  let current;for(let i=0;i<100;i++){current=authority.loadDurable(accepted.run_id);if(["BLOCKED","RETRY_WAIT","DONE"].includes(current.state.job_status))break;await new Promise(r=>setTimeout(r,10));}
  assert.equal(current.state.job_status,"BLOCKED");const saved=io.readRecord(current.manifest.workflow_input_refs.last_execution_failure).payload;
  assert.equal(saved.outcome_unknown,true);assert.equal(saved.retryable,false);assert.equal(saved.failure_class,"MODEL_GENERATION_OUTCOME_UNKNOWN");assert.equal(saved.upstream_reported_code,upstream);
  assert.deepEqual(saved.upstream_generation_recovery,confirmed?receipt:undefined);
  assert.deepEqual(records.find(r=>r.type==="execution_failure").payload.upstream_generation_recovery,saved.upstream_generation_recovery);
  assert.doesNotMatch(JSON.stringify(saved),/never output me/);
  const restarted=make(new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:io}));
  const recovery=await restarted.recoverStartup({awaitCompletion:true});
  assert(!recovery.claimed.includes(accepted.run_id));assert.equal(dispatches,1);assert.equal(restarted.status(accepted.run_id).durable.job_status,"BLOCKED");
});
