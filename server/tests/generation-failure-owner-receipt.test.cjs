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
  const phase=code==="COMMAND_GATE_INFERENCE_HTTP"?"RESPONSE_HEADERS":undefined,reported=phase?{...receipt,transport_failure_kind:"UPSTREAM_TIMEOUT"}:receipt;
  const aiCore={call:async role=>{
    if(role==="causal_scout"){
      dispatches++;
      throw Object.assign(Error(code),{code,outcome_unknown:true,meta:{role,dispatch_mode:"model_gates",dispatch_started:true,upstream_reported_code:upstream,...(code==="COMMAND_GATE_INFERENCE_HTTP"?{status:503}:{}),...(confirmed?{upstream_generation_recovery:reported,...(phase?{upstream_transport_failure_phase:phase}:{})}:{}),private_body:"never output me"}});
    }
    return{content:JSON.stringify({relevant_files:[],call_path:[],contract_mismatch:null,excluded_files:[],unknowns:[]})};
  }};
  const make=owner=>createWorkflow({aiCore,authority:owner,repoPolicy:policy,repositorySnapshot:()=>"git_fixture",runtimeEvidence:{write:(_id,type,payload)=>records.push({type,payload:scrub(payload)})}});
  const w=make(authority);
  const accepted=await w.startAnalysis({repo,projectId:"P",rawRequest:"fixture investigation",failure:{message:"fixture"}});
  let current;for(let i=0;i<100;i++){current=authority.loadDurable(accepted.run_id);if(["BLOCKED","RETRY_WAIT","DONE"].includes(current.state.job_status))break;await new Promise(r=>setTimeout(r,10));}
  assert.equal(current.state.job_status,"BLOCKED");const saved=io.readRecord(current.manifest.workflow_input_refs.last_execution_failure).payload;
  assert.equal(saved.outcome_unknown,true);assert.equal(saved.retryable,false);assert.equal(saved.failure_class,"MODEL_GENERATION_OUTCOME_UNKNOWN");assert.equal(saved.upstream_reported_code,upstream);
  assert.deepEqual(saved.upstream_generation_recovery,confirmed?reported:undefined);assert.equal(saved.upstream_transport_failure_phase,phase);
  assert.deepEqual(records.find(r=>r.type==="execution_failure").payload.upstream_generation_recovery,saved.upstream_generation_recovery);assert.equal(records.find(r=>r.type==="execution_failure").payload.upstream_transport_failure_phase,phase);
  assert.doesNotMatch(JSON.stringify(saved),/never output me/);
  const restarted=make(new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:io}));
  const recovery=await restarted.recoverStartup({awaitCompletion:true});
  assert(!recovery.claimed.includes(accepted.run_id));assert.equal(dispatches,1);assert.equal(restarted.status(accepted.run_id).durable.job_status,"BLOCKED");
});

const terminalReceipt={schema:"debugai.ai-core-generation-terminal-failure/v1",server_reported:true,generation_outcome:"FAILED",gate_lease_status:"RELEASED"};
function terminalError(role,mode){const terminal=mode==="malformed"?{...terminalReceipt,secret:"never retain me"}:terminalReceipt;return Object.assign(Error("COMMAND_GATE_STREAM_INVALID"),{code:"COMMAND_GATE_STREAM_INVALID",...(mode==="contradictory"?{outcome_unknown:true}:{}),meta:{role,dispatch_mode:"model_gates",dispatch_started:true,retryable:mode==="retryable-true",upstream_reported_code:mode==="contradictory"?"UPSTREAM_STREAM_INCOMPLETE":"UPSTREAM_STREAM_PROVIDER_ERROR",upstream_terminal_failure:terminal,...(mode==="contradictory"?{upstream_generation_recovery:receipt}:{}),...(mode==="malformed-recovery"?{upstream_generation_recovery:{...receipt,secret:"never retain me"}}:{}),private_body:"never output me"}});}
for(const mode of ["valid","malformed","contradictory","malformed-recovery","retryable-true"])test("durable terminal generation receipt controls failure classification without replay: "+mode,async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"terminal-generation-owner-")),repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");t.after(()=>fs.rmSync(root,{recursive:true,force:true}));fs.mkdirSync(repo);fs.writeFileSync(path.join(repo,"a.js"),"module.exports=42;\n");
 const io=new FixtureIo(),policy=new RepoPolicy({workspaceRoot:root}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:io}),records=[];let dispatches=0;
 const aiCore={call:async role=>{if(role==="causal_scout"){dispatches++;throw terminalError(role,mode);}return{content:JSON.stringify({relevant_files:[],call_path:[],contract_mismatch:null,excluded_files:[],unknowns:[]})};}};
 const make=owner=>createWorkflow({aiCore,authority:owner,repoPolicy:policy,repositorySnapshot:()=>"git_fixture",runtimeEvidence:{write:(_id,type,payload)=>records.push({type,payload:scrub(payload)})}});
 const w=make(authority),accepted=await w.startAnalysis({repo,projectId:"P",rawRequest:"fixture investigation",failure:{message:"fixture"}});
 let current;for(let i=0;i<100;i++){current=authority.loadDurable(accepted.run_id);if(["BLOCKED","RETRY_WAIT","DONE"].includes(current.state.job_status))break;await new Promise(r=>setTimeout(r,10));}
 assert.equal(current.state.job_status,"BLOCKED");const saved=io.readRecord(current.manifest.workflow_input_refs.last_execution_failure).payload;
 assert.equal(saved.retryable,false);assert.equal(saved.outcome_unknown,mode!=="valid");assert.equal(saved.failure_class,mode==="valid"?"MODEL_GENERATION_TERMINAL_FAILED":"MODEL_GENERATION_OUTCOME_UNKNOWN");assert.deepEqual(saved.upstream_terminal_failure,mode==="valid"?terminalReceipt:undefined);assert.deepEqual(saved.upstream_generation_recovery,mode==="contradictory"?receipt:undefined);assert.doesNotMatch(JSON.stringify(saved),/never retain me|never output me/);
 const invocation=records.filter(r=>r.type==="ai_invocation"&&r.payload.role==="causal_scout"&&r.payload.phase==="FAILED").at(-1)?.payload;assert.ok(invocation);assert.deepEqual(invocation.upstream_terminal_failure,mode==="valid"?terminalReceipt:undefined);
 if(mode==="valid"){assert.equal(saved.dispatch_started,true);assert.equal(saved.upstream_reported_code,"UPSTREAM_STREAM_PROVIDER_ERROR");assert.match(saved.retry_condition_fingerprint,/^[a-f0-9]{64}$/);}
 const restarted=make(new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:io}));const recovered=await restarted.recoverStartup({awaitCompletion:true});assert(!recovered.claimed.includes(accepted.run_id));assert.equal(dispatches,1);assert.equal(restarted.status(accepted.run_id).durable.job_status,"BLOCKED");
});

test("terminal failure scrub retains only authenticated terminal shape on failed dispatched native receipts",()=>{
 const row={schema:"debugai.execution-failure/v1",failure_class:"MODEL_GENERATION_TERMINAL_FAILED",dispatch_mode:"model_gates",dispatch_started:true,retryable:false,outcome_unknown:false,upstream_reported_code:"UPSTREAM_STREAM_PROVIDER_ERROR",upstream_terminal_failure:terminalReceipt};
 assert.deepEqual(scrub(row).upstream_terminal_failure,terminalReceipt);
 for(const patch of [{dispatch_mode:"legacy"},{dispatch_started:false},{retryable:true},{outcome_unknown:true},{upstream_reported_code:"UPSTREAM_STREAM_INCOMPLETE"},{upstream_terminal_failure:{...terminalReceipt,extra:"never retain me"}}])assert.equal(scrub({...row,...patch}).upstream_terminal_failure,"[REDACTED]");
});

for(const mode of ["valid","malformed","malformed-recovery"])test("WorkGraph immutable terminal failure receipt settles only known failed task and never replays: "+mode,async t=>{
 const {DurableWriterLock}=require("../../orchestrator/durable-writer-lock.js"),{DurableFileIO}=require("../../orchestrator/durable-file-io.js"),{RuntimeEvidenceStore}=require("../runtime-evidence.js"),{randomUUID}=require("node:crypto"),{contentHash}=require("../../orchestrator/durable-contracts.js");
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"terminal-generation-graph-")),repo=path.join(root,"repo"),runtimeRoot=path.join(root,"runtime");fs.mkdirSync(repo);fs.writeFileSync(path.join(repo,"a.js"),"module.exports=42;\n");fs.mkdirSync(runtimeRoot,{mode:0o700});const lock=DurableWriterLock.acquire({root:path.join(runtimeRoot,"durable")});t.after(()=>{lock.close();fs.rmSync(root,{recursive:true,force:true});});
 const policy=new RepoPolicy({workspaceRoot:root}),authority=new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:new DurableFileIO({writerLock:lock})}),calls=[];
 const aiCore={active_role_profile:"PERSONAL_DEVELOPMENT",planning_model:"deepseek4b",local_role_route_binding:"a".repeat(64),commandModelStatus:()=>({configured_models:["deepseek4b","qwen38","mimo9b","dasd4b"]}),callRoleModel:async role=>{calls.push(role);if(role==="code_scout")throw terminalError(role,mode);throw Error("DEPENDENT_MUST_NOT_DISPATCH");}};
 const make=owner=>createWorkflow({aiCore,authority:owner,repoPolicy:policy,runtimeEvidence:new RuntimeEvidenceStore(runtimeRoot)}),w=make(authority);
 const graph=[{task_id:"source",kind:"research",role:"code_scout",paths:["a.js"],depends_on:[],deliverable:"Inspect actual a.js source",verification:"Read exact original source",acceptance_ids:["source"]},{task_id:"review",kind:"review",role:"local_reviewer",paths:[],depends_on:["source"],deliverable:"Review source findings",verification:"Independently assess source",acceptance_ids:["source"]}];
 const plan={disposition:"PLAN",expected_decision:"Read source",action_plan:graph.map(t=>t.deliverable),model_selection:{roles:["code_scout","local_reviewer"],policy:"read only",work_graph:graph,acceptance_catalog:[{acceptance_id:"source",requirement:"Read a.js",verification:"Read actual source"}]},tool_selection:"source.read",correction:"none",verification:"source facts",completion_criteria:"read original source",evidence_refs:[],unknowns:[]};
 const input={repo,rawRequest:"Read a.js and independently review source; no changes.",executionProfile:"PERSONAL_DEVELOPMENT"},opts={chatOrigin:{chat_id:randomUUID(),turn_id:randomUUID()},commandMode:"QWEN_ONLY",researchRoles:["code_scout","local_reviewer"],commandPlan:{case_id:"chat_dev_0123456789abcdef",planning_deadline_at:null,candidate:plan,graph_execution:"READ_ONLY_V1"}};
 const accepted=await w.startAnalysis(input,opts);let status;for(let i=0;i<400;i++){status=w.status(accepted.run_id);if(["BLOCKED","DONE","FAILED"].includes(status.durable.job_status)&&!status.durable.active_in_process)break;await new Promise(r=>setTimeout(r,10));}
 assert.equal(status.durable.job_status,"BLOCKED");const key="graph_task_"+contentHash("source").slice(0,32),manifest=authority.loadDurable(accepted.run_id).manifest,ref=manifest.workflow_input_refs[key],record=authority.readDurableRecord(ref).payload;
 assert.equal(record.status,mode==="valid"?"FAILED":"DISPATCHED");assert.deepEqual(record.execution_failure?.upstream_terminal_failure,mode==="valid"?terminalReceipt:undefined);if(mode==="valid")assert.equal(record.execution_failure.failure_class,"MODEL_GENERATION_TERMINAL_FAILED");
 assert.deepEqual(calls,["code_scout"]);assert.equal(fs.readFileSync(path.join(repo,"a.js"),"utf8"),"module.exports=42;\n");
 const restarted=make(new RunAuthority({runtimeRoot,repoPolicy:policy,durableIo:new DurableFileIO({writerLock:lock})}));const recovery=await restarted.recoverStartup({awaitCompletion:true});assert(!recovery.claimed.includes(accepted.run_id));assert.deepEqual(calls,["code_scout"]);assert.equal(restarted.status(accepted.run_id).durable.job_status,"BLOCKED");assert.equal(authority.loadDurable(accepted.run_id).manifest.workflow_input_refs[key],ref);
});
