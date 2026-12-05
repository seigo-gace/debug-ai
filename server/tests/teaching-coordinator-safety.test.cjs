"use strict";

const test=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {TeachingCoordinator}=require("../command-module/teaching-coordinator.js");

function runtime(t){const root=fs.mkdtempSync(path.join(os.tmpdir(),"teaching-safety-"));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));return root;}
function coordinator(root,runTopic){return new TeachingCoordinator({root:path.join(root,"teaching-coordinator"),legacyRoot:root,authorizedBudgetUsd:0.2,paidCallReserveUsd:0.01,topics:["architecture"],cooldownMs:0,runTopic});}

test("legacy deadline without a completed checkpoint remains blocked",t=>{
  const root=runtime(t),batch=path.join(root,"teaching-old");fs.mkdirSync(batch);
  fs.writeFileSync(path.join(batch,"status.json"),JSON.stringify({schema:"debugai.interactive-teaching-batch/v2",id:"old",status:"FINISHED",cost_usd:0.01,lessons:[{topic:"architecture",id:"missing",status:"FAILED",phase:"student_revision",error:"COMMAND_DEADLINE_EXPIRED",cost_usd:0}]})+"\n");
  const instance=coordinator(root,async()=>{throw new Error("must not run");});instance.initialize();assert.equal(instance.state.work_items.architecture.status,"BLOCKED_LEGACY_FAILURE");assert.equal(instance.state.queue.length,0);instance.release();
});

test("new paid result with unknown cost stops before student dispatch",async t=>{
  const root=runtime(t);let studentCalls=0;
  const instance=coordinator(root,async options=>{
    options.onStage({phase:"teacher_lesson",state:"running",model:"deepseek"});
    options.onStage({phase:"teacher_lesson",state:"complete",model:"deepseek",model_id:"deepseek/fixture",output:{lesson:"l",exercise:"e",criteria:"c"},cost:null});
    studentCalls++;throw new Error("must not reach student");
  });
  instance.initialize();await instance.step();assert.equal(studentCalls,0);assert.equal(instance.state.ledger.cost_status,"UNKNOWN");assert.equal(instance.state.work_items.architecture.status,"BLOCKED_PAID_AMBIGUITY");instance.release();
});

test("reservation is durable before dispatch and remains held after a lost reply",async t=>{
  const root=runtime(t);let receipt;
  const instance=coordinator(root,async options=>{
    options.onStage({phase:"teacher_lesson",state:"running",model:"deepseek"});
    receipt=JSON.parse(fs.readFileSync(path.join(root,"teaching-coordinator","coordinator.json"),"utf8")).ledger;
    assert.equal(receipt.reservations[0].status,"RESERVED");assert.equal(receipt.reserved_usd,0.01);
    throw Object.assign(new Error("lost"),{code:"COMMAND_GATE_TRANSPORT_FAILED"});
  });
  instance.initialize();await instance.step();const id=receipt.reservations[0].id;
  assert.equal(instance.state.ledger.reservations[0].status,"UNKNOWN");assert.equal(instance.state.ledger.reserved_usd,0.01);instance.release();
  const next=coordinator(root,async()=>{throw new Error("no replay");});next.initialize();
  assert.equal(next.state.ledger.reservations[0].id,id);assert.equal(next.state.ledger.cost_status,"UNKNOWN");
  await assert.rejects(next.reconcilePaidReservation(id,"provider-ref"),/TEACHING_PAID_RECONCILIATION_NOT_CONFIGURED/);next.release();
});
test("paid stage cannot complete or account cost without prior persisted reservation",async t=>{
  const root=runtime(t);const instance=coordinator(root,async o=>{
    o.onStage({phase:"teacher_lesson",state:"complete",model:"deepseek",cost:0.001});
    throw new Error("must not reach");
  });instance.initialize();await instance.step();
  assert.equal(instance.state.work_items.architecture.last_error.code,"TEACHING_COORDINATOR_STAGE_RECEIPT_MISMATCH");
  assert.equal(instance.state.ledger.spent_usd,0);assert.equal(instance.state.ledger.reservations.length,0);instance.release();
});
test("verified accounting reconciliation releases hold but never replays an ambiguous paid call",async t=>{
  const root=runtime(t);let calls=0;
  const options={root:path.join(root,"teaching-coordinator"),legacyRoot:root,authorizedBudgetUsd:0.2,paidCallReserveUsd:0.01,topics:["architecture"],cooldownMs:0,runTopic:async o=>{calls++;o.onStage({phase:"teacher_lesson",state:"running",model:"deepseek"});throw new Error("lost");}};
  const first=new TeachingCoordinator(options);first.initialize();await first.step();const id=first.state.ledger.reservations[0].id;first.release();
  const next=new TeachingCoordinator({...options,reconciliationAdapter:async({reservation,evidence_ref})=>({schema:"debugai.teaching-paid-reconciliation/v1",reservation_id:reservation.id,evidence_ref,receipt_id:"fixture-receipt",outcome:"CHARGED",cost_usd:0.002})});
  next.initialize();await next.reconcilePaidReservation(id,"fixture-ref");assert.equal(next.state.ledger.cost_status,"KNOWN");assert.equal(next.state.ledger.reserved_usd,0);assert.equal(next.state.ledger.spent_usd,0.002);await next.step();assert.equal(calls,1);next.release();
});
test("active user work arriving before a paid stage closes admission without a reservation",async t=>{
  const root=runtime(t);let active=false,dispatched=0;const instance=new TeachingCoordinator({root:path.join(root,"teaching-coordinator"),legacyRoot:root,authorizedBudgetUsd:0.2,topics:["architecture"],cooldownMs:0,activeWork:()=>active,runTopic:async o=>{active=true;o.onStage({phase:"teacher_lesson",state:"running",model:"deepseek"});dispatched++;}});
  instance.initialize();await instance.step();assert.equal(dispatched,0);assert.equal(instance.state.ledger.reservations.length,0);assert.equal(instance.state.work_items.architecture.status,"RETRY_WAIT");instance.release();
});

test("a manifest plus PeFT configuration does not prove a weight update or live adapter load",t=>{
  const root=runtime(t),p=path.join(root,"training-result.json");
  fs.writeFileSync(p,JSON.stringify({adapter_before_sha256:"a".repeat(64),adapter_after_sha256:"b".repeat(64),independent_quality_status:"HOLDOUT_LOSS_REDUCED",optimizer_steps:12}));
  fs.writeFileSync(path.join(root,"adapter_model.safetensors"),"fixture");fs.writeFileSync(path.join(root,"adapter_config.json"),"{}");
  const keys=["DEBUG_AI_QWEN_TEACHING_WEIGHT_MANIFEST","DEBUG_AI_QWEN35_TEACHING_PEFT"],prior=keys.map(k=>process.env[k]);t.after(()=>keys.forEach((k,i)=>{if(prior[i]===undefined)delete process.env[k];else process.env[k]=prior[i];}));
  process.env[keys[0]]=p;process.env[keys[1]]="true";
  const w=require("../command-module/teaching-weight-registry.js").readWeightManifest();
  assert.equal(w.weight_update,false);assert.equal(w.requested_student_model_gate,"qwen35_teaching");assert.equal(w.student_model_gate,"qwen35");assert.equal(w.load_status,"NOT_VERIFIED");assert.equal(w.training_status,"REPORTED_UNVERIFIED");
});
test("training receipt gates reject holdout leakage and unverified corrections",()=>{
  const {validateTrainingReceipt}=require("../command-module/teaching-weight-registry.js");
  const {contentHash}=require("../../orchestrator/durable-contracts.js");
  const h=n=>String(n).repeat(64),training=[{case_id:"train",scenario_group:"scenario",example_digest:h(1),source_digest:h(2),data_class:"SYNTHETIC_QUALIFICATION",independent_check:"SANDBOX_BOUND",evidence_digest:h(3)}],holdout=[{case_id:"eval",scenario_group:"scenario",example_digest:h(4),source_digest:h(5),data_class:"SYNTHETIC_QUALIFICATION",oracle_digest:h(6),critical:true}];
  const r={schema:"debugai.teaching-dataset-export-receipt/v1",receipt_id:"dataset",evidence_ref:"fixture",dataset_sha256:h(7),holdout_sha256:h(8),criteria_sha256:h(9),training,holdout};
  const seal=()=>r.manifest_digest=contentHash({training:r.training,holdout:r.holdout,dataset_sha256:r.dataset_sha256,holdout_sha256:r.holdout_sha256,criteria_sha256:r.criteria_sha256});seal();
  assert.throws(()=>validateTrainingReceipt("dataset_export",r,{}),/TEACHING_HOLDOUT_LEAKAGE/);
  r.holdout[0].scenario_group="distinct";r.training[0].independent_check="TEACHER_CORRECTION_BOUND";seal();
  assert.throws(()=>validateTrainingReceipt("dataset_export",r,{}),/TEACHING_DATASET_UNVERIFIED_TRAINING_ROW/);
  r.training[0].independent_check="SANDBOX_BOUND";seal();assert.equal(validateTrainingReceipt("dataset_export",r,{}).status,"DATASET_VERIFIED");
});
test("promotion requires independently evaluated improvement and the same actually loaded adapter",()=>{
  const {validateTrainingReceipt}=require("../command-module/teaching-weight-registry.js"),{contentHash}=require("../../orchestrator/durable-contracts.js");
  const h=n=>String(n).repeat(64),s={};
  function apply(stage,fields){const r={schema:"debugai.teaching-"+stage.replaceAll("_","-")+"-receipt/v1",receipt_id:stage,evidence_ref:"fixture-"+stage,...fields};s[stage]=validateTrainingReceipt(stage,r,s);return r;}
  const dataset={dataset_sha256:h(1),holdout_sha256:h(2),criteria_sha256:h(3),training:[{case_id:"train",scenario_group:"a",example_digest:h(4),source_digest:h(5),data_class:"SYNTHETIC_QUALIFICATION",independent_check:"SANDBOX_BOUND",evidence_digest:h(6)}],holdout:[{case_id:"eval",scenario_group:"b",example_digest:h(7),source_digest:h(8),data_class:"SYNTHETIC_QUALIFICATION",oracle_digest:h(9),critical:true}]};dataset.manifest_digest=contentHash(dataset);
  apply("dataset_export",dataset);
  const request={dataset_sha256:h(1),holdout_sha256:h(2),criteria_sha256:h(3),request_id:"req",base_model_sha256:h(4),tokenizer_sha256:h(5),trainer_config_sha256:h(6),trainer_code_sha256:h(7),resource_admission_ref:"fixture-resource"};
  apply("sft_request",request);
  const trained={...request,optimizer_steps:12,adapter_before_sha256:h(8),adapter_after_sha256:h(9),artifact_sha256:h(1)};
  apply("sft_receipt",trained);
  const holdout={request_id:"req",holdout_sha256:h(2),criteria_sha256:h(3),base_model_sha256:h(4),adapter_after_sha256:h(9),evaluator_sha256:h(2),cases:[{case_id:"eval",oracle_digest:h(9),baseline_evidence_digest:h(3),candidate_evidence_digest:h(4),baseline_pass:true,candidate_pass:false}]};
  assert.throws(()=>apply("holdout",holdout),/TEACHING_HOLDOUT_REGRESSION/);
  holdout.cases[0].baseline_pass=false;holdout.cases[0].candidate_pass=true;apply("holdout",holdout);
  const loaded={request_id:"req",base_model_sha256:h(4),adapter_after_sha256:h(9),artifact_sha256:h(1),holdout_receipt_id:"holdout",gate_id:"qwen35_teaching",process_instance_id:"instance",model_id:"fixture-model"};
  assert.throws(()=>apply("load",{...loaded,adapter_after_sha256:h(8)}),/TEACHING_TRAINING_RECEIPT_BINDING_MISMATCH/);
  apply("load",loaded);
  const active={...loaded,load_receipt_id:"load",prompt_digest:h(2),output_digest:h(3),inference_status:"PASS"};apply("active",active);
  const promotion={...active,active_receipt_id:"active",holdout_receipt_id:"holdout",authorization_ref:"fixture-approval",previous_model_sha256:h(7),rollback_target_ref:"fixture-old"};
  apply("promotion",promotion);assert.equal(s.promotion.status,"PROMOTED");
  assert.throws(()=>apply("rollback",{promotion_receipt_id:"promotion",restored_model_sha256:h(8),rollback_target_ref:"fixture-old",authorization_ref:"fixture-approval",inference_evidence_digest:h(3),inference_status:"PASS"}),/TEACHING_ROLLBACK_NOT_VERIFIED/);
});
test("missing training adapter cannot advance receipt stages",async t=>{
  const root=runtime(t),instance=coordinator(root,async()=>{throw new Error("no model");});instance.initialize();
  await assert.rejects(instance.recoverTrainingReceipt("sft_receipt","fixture"),/TEACHING_TRAINING_ADAPTER_NOT_CONFIGURED/);
  assert.equal(instance.state.training.sft_request.status,"BLOCKED_ADAPTER_NOT_CONFIGURED");assert.equal(instance.state.training.promotion.status,"PENDING_HOLDOUT_PASS");instance.release();
});
test("missing terminal paid receipt keeps the persisted reservation unresolved",async t=>{
  const root=runtime(t),instance=coordinator(root,async o=>{o.onStage({phase:"teacher_lesson",state:"running",model:"deepseek"});return {verdict:"TEACHER_PASS"};});instance.initialize();await instance.step();
  assert.equal(instance.state.ledger.cost_status,"UNKNOWN");assert.equal(instance.state.ledger.reservations[0].status,"UNKNOWN");assert.equal(instance.state.work_items.architecture.status,"BLOCKED_PAID_AMBIGUITY");instance.release();
});

test("canonical durable writer root protects teaching",t=>{
  const root=runtime(t),{hasActiveUserWork}=require("../command-module/teaching-coordinator.js");
  const {runStatePath}=require("../../orchestrator/commit-protocol.js");
  const f=path.join(root,"durable",runStatePath("run_path_probe"));
  fs.mkdirSync(path.dirname(f),{recursive:true});
  assert.equal(hasActiveUserWork({runtimeRoot:root}),false);
  for(const status of ["RUNNING","QUEUED","RETRY_WAIT","DONE","BLOCKED"]){
    fs.writeFileSync(f,JSON.stringify({job_status:status}));
    assert.equal(hasActiveUserWork({runtimeRoot:root}),["RUNNING","QUEUED","RETRY_WAIT"].includes(status),status);
  }
  fs.writeFileSync(f,"{");
  assert.equal(hasActiveUserWork({runtimeRoot:root}),true);
});

test("configured teaching adapter never becomes operational student without owner admission",()=>{
  const {studentGate}=require("../command-module/teaching.js");
  const adapterOnly={student_model_gate:"qwen35_teaching",weight_status:"PEFT_CONFIGURED_UNVERIFIED"};
  const models=configured_models=>({commandModelStatus:()=>({configured_models})});
  assert.equal(studentGate(models(["qwen35","qwen35_teaching"]),adapterOnly),"qwen35");
  assert.equal(studentGate(models(["qwen35_teaching"]),adapterOnly),null);
  assert.equal(studentGate(models(["qwen35"]),adapterOnly),"qwen35");
});

test("inactive history scan retains live authority across rewrite, replacement, exclusion and corruption",t=>{
 const root=runtime(t),{hasActiveUserWork}=require("../command-module/teaching-coordinator.js");
 const chatRoot=path.join(root,"chat"),runRoot=path.join(root,"runs");
 fs.mkdirSync(chatRoot);fs.mkdirSync(runRoot);
 const run=path.join(runRoot,"one.json"),chat=path.join(chatRoot,"one.json");
 const scan=excludeChatTurn=>hasActiveUserWork({runtimeRoot:root,chatRoot,runRoot,excludeChatTurn});
 fs.writeFileSync(run,JSON.stringify({job_status:"DONE"}));
 fs.writeFileSync(chat,JSON.stringify({id:"chat",turns:[{id:"turn",state:"complete",teaching_coordinator:"work",padding:""}]}));
 assert.equal(scan(),false);assert.equal(scan(),false);
 const old=fs.statSync(chat);
 fs.writeFileSync(chat,JSON.stringify({id:"chat",turns:[{id:"turn",state:"running",teaching_coordinator:"work",padding:"x"}]}));
 assert.equal(fs.statSync(chat).size,old.size,"same-size in-place rewrite");
 // The hardened sandbox denies utime; ordinary CI must still exercise restored
 // mtime. The sandbox exercises the identical rewrite/active-state assertion.
 try{fs.utimesSync(chat,old.atime,old.mtime);}
 catch(e){if(e.code!=="EPERM"||!root.startsWith("/sandbox-jobs/jobs/"))throw e;t.diagnostic("sandbox denied utime; same-size rewrite remains tested");}
 assert.equal(scan(),true);
 const exclusion={chat_id:"chat",turn_id:"turn",work_item_id:"work"};
 assert.equal(scan(exclusion),false);assert.equal(scan(),true);
 fs.unlinkSync(chat);assert.equal(scan(),false);
 const temp=run+".tmp";fs.writeFileSync(temp,JSON.stringify({job_status:"RUNNING"}));fs.renameSync(temp,run);
 assert.equal(scan(),true);
 fs.writeFileSync(run,"{");assert.equal(scan(),true);
 fs.writeFileSync(run,JSON.stringify({job_status:"DONE"}));assert.equal(scan(),false);
 fs.unlinkSync(run);assert.equal(scan(),false);
 try{fs.symlinkSync(chat,run);assert.equal(scan(),true);}
 catch(e){if(e.code!=="EPERM"||!root.startsWith("/sandbox-jobs/jobs/"))throw e;assert.equal(fs.existsSync(run),false);t.diagnostic("sandbox denied symlink creation; ordinary CI exercises symlink rejection");}
});
test("unchanged inactive history avoids JSON rereads at 1x, 10x and 100x history",t=>{
 const root=runtime(t),{hasActiveUserWork}=require("../command-module/teaching-coordinator.js"),{performance}=require("node:perf_hooks");
 const originalRead=fs.readFileSync;
 let reads=0,bytes=0,measuring=false;
 t.mock.method(fs,"readFileSync",function(...args){
   const value=originalRead.apply(this,args);
   if(measuring){reads++;bytes+=Buffer.byteLength(value);}
   return value;
 });
 const results=[];
 for(const count of [10,100,1000]){
   const chatRoot=path.join(root,"chat-"+count),runRoot=path.join(root,"runs-"+count);fs.mkdirSync(chatRoot);fs.mkdirSync(runRoot);
   for(let i=0;i<count;i++)fs.writeFileSync(path.join(chatRoot,i+".json"),JSON.stringify({id:"c"+i,turns:[{id:"t",state:"complete",answer:"x".repeat(1024)}]}));
   function measure(fn){
     reads=0;bytes=0;measuring=true;const begin=performance.now();
     try{assert.equal(fn(),false);return {reads,bytes,ms:performance.now()-begin};}finally{measuring=false;}
   }
   const old=()=>{for(const name of fs.readdirSync(chatRoot))if(JSON.parse(fs.readFileSync(path.join(chatRoot,name),"utf8")).turns.some(t=>t.state==="running"))return true;return false;};
   const current=()=>hasActiveUserWork({runtimeRoot:root,chatRoot,runRoot});
   const baseline=measure(old),cold=measure(current),warm=Array.from({length:5},()=>measure(current));
   assert.equal(baseline.reads,count);assert.equal(cold.reads,count);assert.ok(warm.every(x=>x.reads===0&&x.bytes===0));
   const p95=values=>values.map(x=>x.ms).sort((a,b)=>a-b)[Math.ceil(values.length*.95)-1];
   results.push({count,baseline_reads:baseline.reads,baseline_bytes:baseline.bytes,cold_reads:cold.reads,warm_reads:Math.max(...warm.map(x=>x.reads)),warm_bytes:Math.max(...warm.map(x=>x.bytes)),baseline_ms:baseline.ms,warm_p95_ms:p95(warm)});
 }
 t.diagnostic("TEACHING_ACTIVE_HISTORY_METRICS "+JSON.stringify(results));
});
