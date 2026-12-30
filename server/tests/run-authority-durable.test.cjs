"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {RunAuthority}=require("../run-authority.js");

class FakeDurableIo{
  constructor(){this.records=new Map();}
  readRecord(key,{allowMissing=false}={}){if(!this.records.has(key)){if(allowMissing)return null;throw new Error(`MISSING:${key}`);}return structuredClone(this.records.get(key));}
  writeImmutableRecord(key,record){if(this.records.has(key)){const prior=JSON.stringify(this.records.get(key)),next=JSON.stringify(record);if(prior!==next)throw new Error(`IMMUTABLE_CONFLICT:${key}`);return;}this.records.set(key,structuredClone(record));}
  replaceRecord(key,record){this.records.set(key,structuredClone(record));}
  listFiles(prefix){return [...this.records.keys()].filter(key=>key.startsWith(prefix+"/")).map(relative=>({relative}));}
}

test("RunAuthority owns durable commit protocol without replacing legacy state machine",async()=>{
  const runtimeRoot=fs.mkdtempSync(path.join(os.tmpdir(),"debugai-run-authority-"));
  try{
    const authority=new RunAuthority({runtimeRoot,durableIo:new FakeDurableIo()});
    const run=authority.start({rawRequest:"investigate",repo:runtimeRoot,projectId:"P"});
    assert.equal(authority.durableEnabled(),true);
    const initialized=await authority.initializeDurable(run);
    assert.equal(initialized.created,true);
    assert.equal(initialized.state.run_id,run.run_id);
    assert.equal(initialized.state.generation,0);
    assert.equal(initialized.state.execution_epoch,0);

    const again=await authority.initializeDurable(run.run_id);
    assert.equal(again.created,false);
    assert.equal(again.state.run_id,run.run_id);

    const committed=await authority.commitDurable({runId:run.run_id,manifestPatch:{workflow_input_refs:{failure:"wd_failure"}}});
    assert.equal(committed.state.generation,1);
    assert.equal(committed.manifest.workflow_input_refs.failure,"wd_failure");

    await assert.rejects(()=>authority.bumpDurableEpoch({runId:run.run_id,expectedGeneration:0}),/DURABLE_GENERATION_CONFLICT/);
    assert.equal(authority.loadDurable(run.run_id).state.generation,1);
    const epoch=await authority.bumpDurableEpoch({runId:run.run_id,expectedGeneration:1});
    assert.equal(epoch.state.generation,2);
    assert.equal(epoch.state.execution_epoch,1);

    const legacy=authority.load(run.run_id);
    assert.equal(legacy.run_id,run.run_id);
  }finally{fs.rmSync(runtimeRoot,{recursive:true,force:true});}
});

test("RunAuthority classifies startup recovery candidates and atomically bumps their epoch",async()=>{
  const runtimeRoot=fs.mkdtempSync(path.join(os.tmpdir(),"debugai-run-recovery-"));
  try{
    const io=new FakeDurableIo();const authority=new RunAuthority({runtimeRoot,durableIo:io});
    const recoverable=authority.start({rawRequest:"recover me",repo:runtimeRoot,projectId:"P"});
    await authority.initializeDurable(recoverable);
    const terminal=authority.start({rawRequest:"already done",repo:runtimeRoot,projectId:"P"});
    await authority.initializeDurable(terminal);
    await authority.commitDurable({runId:terminal.run_id,manifestPatch:{job:{status:"DONE"}},runStatePatch:{job_status:"DONE"}});
    const cancelled=authority.start({rawRequest:"cancelled",repo:runtimeRoot,projectId:"P"});
    await authority.initializeDurable(cancelled);
    await authority.commitDurable({runId:cancelled.run_id,manifestPatch:{job:{status:"CANCELLED"},cancellation:{reason:"user"}},runStatePatch:{job_status:"CANCELLED"}});

    const scan=authority.inspectDurableRuns();
    assert.deepEqual(scan.recoverable.map(x=>x.run_id),[recoverable.run_id]);
    assert.deepEqual(new Set(scan.terminal.map(x=>x.run_id)),new Set([terminal.run_id,cancelled.run_id]));
    assert.deepEqual(scan.incompatible,[]);

    const claimed=await authority.claimRecoverableRun(recoverable.run_id,{claimedAt:1234});
    assert.equal(claimed.state.execution_epoch,1);
    assert.equal(claimed.state.job_status,"RUNNING");
    assert.equal(claimed.manifest.job.status,"RUNNING");
    assert.equal(claimed.manifest.policy_refs.startup_recovery_from_epoch,0);
    assert.equal(claimed.manifest.policy_refs.startup_recovery_claimed_at,1234);
    await assert.rejects(()=>authority.claimRecoverableRun(terminal.run_id),/RUN_NOT_RECOVERABLE:DONE/);
    await assert.rejects(()=>authority.claimRecoverableRun(cancelled.run_id),/RUN_CANCELLED/);
  }finally{fs.rmSync(runtimeRoot,{recursive:true,force:true});}
});

test("startup scan fails closed for an incompatible durable storage format",async()=>{
  const runtimeRoot=fs.mkdtempSync(path.join(os.tmpdir(),"debugai-run-incompatible-"));
  try{
    const io=new FakeDurableIo();const authority=new RunAuthority({runtimeRoot,durableIo:io});
    const run=authority.start({rawRequest:"future format",repo:runtimeRoot,projectId:"P"});
    await authority.initializeDurable(run);
    const key=`durable/run-state-v2/${run.run_id}.json`,future=io.records.get(key);
    io.records.set(key,{...future,storage_format_version:999});
    const scan=authority.inspectDurableRuns();
    assert.deepEqual(scan.recoverable,[]);
    assert.deepEqual(scan.terminal,[]);
    assert.equal(scan.incompatible.length,1);
    assert.equal(scan.incompatible[0].run_id,run.run_id);
    assert.match(scan.incompatible[0].error,/incompatible storage_format_version=999/);
  }finally{fs.rmSync(runtimeRoot,{recursive:true,force:true});}
});

test("startup scan fails closed before claiming an incompatible workflow version",async()=>{
  const runtimeRoot=fs.mkdtempSync(path.join(os.tmpdir(),"debugai-workflow-incompatible-"));
  try{
    const io=new FakeDurableIo();const authority=new RunAuthority({runtimeRoot,durableIo:io});
    const run=authority.start({rawRequest:"future workflow",repo:runtimeRoot,projectId:"P"});
    const initialized=await authority.initializeDurable(run);
    const manifestKey=`durable/execution-manifest/${initialized.state.execution_ref.manifest_id}.json`;
    const manifest=io.records.get(manifestKey);
    io.records.set(manifestKey,{...manifest,workflow_cursor:{...manifest.workflow_cursor,workflow_version:999}});
    const scan=authority.inspectDurableRuns();
    assert.deepEqual(scan.recoverable,[]);
    assert.deepEqual(scan.terminal,[]);
    assert.equal(scan.incompatible.length,1);
    assert.equal(scan.incompatible[0].run_id,run.run_id);
    assert.match(scan.incompatible[0].error,/incompatible workflow_version=999/);
  }finally{fs.rmSync(runtimeRoot,{recursive:true,force:true});}
});

test("personal request identity survives authority recreation and rejects conflicting reuse",()=>{
  const runtimeRoot=fs.mkdtempSync(path.join(os.tmpdir(),"debugai-personal-receipt-"));
  try{
    const io=new FakeDurableIo(),repo=path.join(runtimeRoot,"repo");fs.mkdirSync(repo);fs.writeFileSync(path.join(repo,"source.js"),"const a=1;");
    const repoPolicy={assertRepo:p=>path.resolve(p)},input={requestId:"11111111-1111-4111-8111-111111111111",repo,rawRequest:"inspect"};
    const first=new RunAuthority({runtimeRoot,durableIo:io,repoPolicy});
    assert.equal(first.bindPersonalDevelopmentRequest(input),null);
    const record=first.bindPersonalDevelopmentRequest({...input,claim:true});
    const recovered=new RunAuthority({runtimeRoot,durableIo:io,repoPolicy});
    assert.deepEqual(recovered.bindPersonalDevelopmentRequest(input),record);
    assert.deepEqual(recovered.bindPersonalDevelopmentRequest({...input,claim:true}),record);
    assert.throws(()=>recovered.bindPersonalDevelopmentRequest({...input,rawRequest:"modify",claim:true}),{code:"PERSONAL_DEVELOPMENT_REQUEST_CONFLICT"});
    assert.throws(()=>recovered.bindPersonalDevelopmentRequest({...input,repo:path.dirname(runtimeRoot)}),{code:"PERSONAL_DEVELOPMENT_REQUEST_CONFLICT"});
    assert.equal(recovered.store.loadRequest(record.request_hash).raw,"inspect");
    assert.deepEqual(recovered.personalDevelopmentRequests(),[{request_id:input.requestId,repo,request:"inspect"}]);
    assert.equal(recovered.assertPersonalDevelopmentRevision(record),record.repository_snapshot_id);
    fs.writeFileSync(path.join(repo,"source.js"),"const a=2;");
    assert.throws(()=>recovered.assertPersonalDevelopmentRevision(record),{code:"PERSONAL_DEVELOPMENT_REPOSITORY_REVISION_MISMATCH"});
    const outcome={request_id:input.requestId,run_id:null,complete:false,state:"PLAN_ONLY"};
    recovered.personalDevelopmentOutcome(input.requestId,outcome);
    assert.deepEqual(first.personalDevelopmentOutcome(input.requestId),outcome);
  }finally{fs.rmSync(runtimeRoot,{recursive:true,force:true});}
});

test("RunAuthority checks the generation and both task/directive refs atomically",async()=>{
 const runtimeRoot=fs.mkdtempSync(path.join(os.tmpdir(),"debugai-field-cas-"));
 try{
  const a=new RunAuthority({runtimeRoot,durableIo:new FakeDurableIo()});
  const run=await a.initializeDurable(a.start({rawRequest:"original",repo:runtimeRoot,projectId:"P"})),runId=run.state.run_id;
  const first=a.commitDurable({runId,expectedGeneration:0,expectedInputRefs:[{index:"field_task",ref:null},{index:"graph_task",ref:null}],manifestPatch:{workflow_input_refs:{field_task:"field_ref"}}});
  const second=a.commitDurable({runId,expectedGeneration:0,manifestPatch:{workflow_input_refs:{graph_task:"old_dispatch"}}});
  await first;await assert.rejects(second,/DURABLE_GENERATION_CONFLICT/);
  await assert.rejects(a.commitDurable({runId,expectedInputRefs:[{index:"field_task",ref:null},{index:"graph_task",ref:null}],manifestPatch:{workflow_input_refs:{graph_task:"old_dispatch"}}}),/STALE_WORK_ITEM_REVISION/);
  assert.equal(a.loadDurable(runId).manifest.workflow_input_refs.field_task,"field_ref");
  assert.equal(a.loadDurable(runId).manifest.workflow_input_refs.graph_task,undefined);
 }finally{fs.rmSync(runtimeRoot,{recursive:true,force:true});}
});


test("existing personal manifest budget counts admitted dispatches and only measured tokens",()=>{
 const {makeInitialManifest,applyPersonalBudgetEvent}=require("../../orchestrator/execution-manifest.js");
 let m=makeInitialManifest({run_id:"run_budget",request_digest:"a".repeat(64),policy_refs:{personal_control_policy:{schema:"fixture"}},budget_policy:{max_model_dispatches_per_run:1,max_tool_dispatches_per_run:1,max_tokens_per_run:30,max_wall_time_ms_per_run:100}});
 m=applyPersonalBudgetEvent(m,{kind:"MODEL_REQUEST"},100);assert.equal(m.job.model_dispatches,1);assert.equal(m.job.started_at,100);
 assert.throws(()=>applyPersonalBudgetEvent(m,{kind:"MODEL_REQUEST"},101),/RUN_BUDGET_DISPATCH_EXHAUSTED/);
 m=applyPersonalBudgetEvent(m,{kind:"MODEL_USAGE",total_tokens:20},102);assert.equal(m.job.tokens_consumed,20);
 m=applyPersonalBudgetEvent(m,{kind:"MODEL_USAGE",total_tokens:null},103);assert.equal(m.job.tokens_consumed,20);assert.equal(m.policy_refs.personal_token_accounting_incomplete,true);
 m=applyPersonalBudgetEvent(m,{kind:"TOOL_REQUEST"},104);assert.equal(m.job.tool_dispatches,1);
 assert.throws(()=>applyPersonalBudgetEvent(m,{kind:"TOOL_REQUEST"},200),/RUN_BUDGET_WALL_EXHAUSTED/);
});

test("terminal archive cannot attach an old TG receipt after a lawful epoch continuation",async()=>{
  const {archiveTerminalRun,archiveReceiptPath}=require("../control/durable-run-archive.js");
  const runtimeRoot=fs.mkdtempSync(path.join(os.tmpdir(),"debugai-archive-epoch-cas-"));
  try{
    const io=new FakeDurableIo(),authority=new RunAuthority({runtimeRoot,durableIo:io});
    const run=authority.start({rawRequest:"read-only research",repo:runtimeRoot,projectId:"P"});
    const runId=run.run_id;await authority.initializeDurable(run);
    await authority.commitDurable({runId,manifestPatch:{job:{status:"DONE"}},runStatePatch:{job_status:"DONE"}});
    const old=authority.loadDurable(runId);
    let reached,release;const waiting=new Promise(r=>{reached=r;}),ack=new Promise(r=>{release=r;});
    const tgserver={log:async e=>{if(e.kind==="durable_archive_complete"){reached(e);await ack;}return{status:"accepted"};}};
    const archive=archiveTerminalRun({authority,tgserver,runId,now:100});
    const remote=await waiting;assert.equal(remote.source_generation,old.state.generation);
    await authority.bumpDurableEpoch({runId,expectedGeneration:old.state.generation,manifestPatch:{job:{status:"RUNNING"},policy_refs:{fixture_coverage_recovery:true}},runStatePatch:{job_status:"RUNNING"}});
    const resumed=authority.loadDurable(runId);assert.equal(resumed.state.execution_epoch,old.state.execution_epoch+1);
    const rejected=assert.rejects(archive,/DURABLE_GENERATION_CONFLICT/);release();await rejected;
    assert.deepEqual(authority.loadDurable(runId),resumed);assert.equal(io.readRecord(archiveReceiptPath(runId),{allowMissing:true}),null);
  }finally{fs.rmSync(runtimeRoot,{recursive:true,force:true});}
});

test("terminal archive rejects same-epoch generation change during external receipt wait",async()=>{
  const {archiveTerminalRun,archiveReceiptPath}=require("../control/durable-run-archive.js");
  const runtimeRoot=fs.mkdtempSync(path.join(os.tmpdir(),"debugai-archive-generation-cas-"));
  try{
    const io=new FakeDurableIo(),authority=new RunAuthority({runtimeRoot,durableIo:io});
    const run=authority.start({rawRequest:"archive task",repo:runtimeRoot,projectId:"P"});
    const runId=run.run_id;await authority.initializeDurable(run);
    await authority.commitDurable({runId,manifestPatch:{job:{status:"DONE"}},runStatePatch:{job_status:"DONE"}});
    const old=authority.loadDurable(runId);let reached,release;
    const waiting=new Promise(r=>{reached=r;}),ack=new Promise(r=>{release=r;});
    const archive=archiveTerminalRun({authority,tgserver:{log:async e=>{if(e.kind==="durable_archive_complete"){reached();await ack;}return{status:"accepted"};}},runId,now:100});
    await waiting;await authority.commitDurable({runId,expectedGeneration:old.state.generation,manifestPatch:{policy_refs:{fixture_new_evidence:true}}});
    const newer=authority.loadDurable(runId);assert.equal(newer.state.execution_epoch,old.state.execution_epoch);
    const rejected=assert.rejects(archive,/DURABLE_GENERATION_CONFLICT/);release();await rejected;
    assert.deepEqual(authority.loadDurable(runId),newer);assert.equal(io.readRecord(archiveReceiptPath(runId),{allowMissing:true}),null);
  }finally{fs.rmSync(runtimeRoot,{recursive:true,force:true});}
});

test("concurrent terminal archive sweeps settle exactly one local receipt and preserve its generation",async()=>{
  const {archiveTerminalRun,archiveReceiptPath}=require("../control/durable-run-archive.js");
  const runtimeRoot=fs.mkdtempSync(path.join(os.tmpdir(),"debugai-archive-double-cas-"));
  try{
    const io=new FakeDurableIo(),authority=new RunAuthority({runtimeRoot,durableIo:io});
    const run=authority.start({rawRequest:"archive task",repo:runtimeRoot,projectId:"P"});
    const runId=run.run_id;await authority.initializeDurable(run);
    await authority.commitDurable({runId,manifestPatch:{job:{status:"DONE"}},runStatePatch:{job_status:"DONE"}});
    const old=authority.loadDurable(runId);
    const gate=()=>{let entered,release;const waiting=new Promise(r=>{entered=r;}),ack=new Promise(r=>{release=r;});return{waiting,release,tgserver:{log:async e=>{if(e.kind==="durable_archive_complete"){entered();await ack;}return{status:"accepted"};}}};};
    const a=gate(),b=gate(),pa=archiveTerminalRun({authority,tgserver:a.tgserver,runId,now:100}),pb=archiveTerminalRun({authority,tgserver:b.tgserver,runId,now:200});
    await Promise.all([a.waiting,b.waiting]);a.release();const first=await pa;
    const rejected=assert.rejects(pb,/DURABLE_GENERATION_CONFLICT/);b.release();await rejected;
    assert.equal(first.receipt.source_generation,old.state.generation);assert.equal(first.committed.state.generation,old.state.generation+1);
    assert.deepEqual(io.readRecord(archiveReceiptPath(runId)),first.receipt);
    assert.equal(authority.loadDurable(runId).state.generation,old.state.generation+1);
  }finally{fs.rmSync(runtimeRoot,{recursive:true,force:true});}
});

test("unknown terminal archive admission never materializes local receipt",async()=>{
  const {archiveTerminalRun,archiveReceiptPath}=require("../control/durable-run-archive.js");
  const runtimeRoot=fs.mkdtempSync(path.join(os.tmpdir(),"debugai-archive-unknown-"));
  try{
    const io=new FakeDurableIo(),authority=new RunAuthority({runtimeRoot,durableIo:io});
    const run=authority.start({rawRequest:"archive task",repo:runtimeRoot,projectId:"P"});
    const runId=run.run_id;await authority.initializeDurable(run);
    await authority.commitDurable({runId,manifestPatch:{job:{status:"DONE"}},runStatePatch:{job_status:"DONE"}});
    const old=authority.loadDurable(runId);
    let remoteCompletes=0;await assert.rejects(archiveTerminalRun({authority,tgserver:{log:async e=>{if(e.kind==="durable_archive_complete"){remoteCompletes++;throw Error("TG_OUTCOME_UNKNOWN");}return{status:"accepted"};}},runId,now:100}),/TG_OUTCOME_UNKNOWN/);
    assert.equal(remoteCompletes,1);assert.deepEqual(authority.loadDurable(runId),old);
    assert.equal(io.readRecord(archiveReceiptPath(runId),{allowMissing:true}),null);
  }finally{fs.rmSync(runtimeRoot,{recursive:true,force:true});}
});
