"use strict";

const test=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {TeachingCoordinator}=require("../command-module/teaching-coordinator.js");

test("known paid cost does not authorize replay of an ambiguous dispatched teacher failure",async t=>{
  const runtime=fs.mkdtempSync(path.join(os.tmpdir(),"teaching-paid-"));t.after(()=>fs.rmSync(runtime,{recursive:true,force:true}));let calls=0;
  const coordinator=new TeachingCoordinator({root:path.join(runtime,"teaching-coordinator"),legacyRoot:runtime,authorizedBudgetUsd:0.2,paidCallReserveUsd:0.01,topics:["architecture"],cooldownMs:0,runTopic:async options=>{
    calls++;options.onStage({phase:"teacher_lesson",state:"running",model:"deepseek"});options.onStage({phase:"teacher_lesson",state:"complete",model:"deepseek",model_id:"deepseek/fixture",output:{lesson:"l",exercise:"e",criteria:"c"},cost:0.001});
    options.onStage({phase:"teacher_review_1",state:"running",model:"deepseek"});
    options.onStage({phase:"teacher_review_1",state:"failed",model:"deepseek",error:"COMMAND_DEADLINE_EXPIRED",cost:0.002,dispatch_started:true});
    throw Object.assign(new Error("deadline"),{code:"COMMAND_DEADLINE_EXPIRED",meta:{dispatch_started:true,telemetry:{cost:0.002}}});
  }});
  coordinator.initialize();await coordinator.step();assert.equal(coordinator.state.work_items.architecture.status,"BLOCKED_PAID_AMBIGUITY");assert.equal(coordinator.state.ledger.cost_status,"KNOWN");assert.equal(coordinator.state.ledger.spent_usd,0.003);
  await coordinator.step();assert.equal(calls,1);coordinator.release();
});

test("restart preserves known accounting while blocking an ambiguous paid replay",t=>{
  const runtime=fs.mkdtempSync(path.join(os.tmpdir(),"teaching-paid-restart-"));t.after(()=>fs.rmSync(runtime,{recursive:true,force:true}));
  const options={root:path.join(runtime,"teaching-coordinator"),legacyRoot:runtime,authorizedBudgetUsd:0.2,paidCallReserveUsd:0.01,topics:["architecture"],runTopic:async()=>{throw new Error("must not run");}};
  const first=new TeachingCoordinator(options);first.initialize();const item=first.state.work_items.architecture;
  first.state.active_work_item="architecture";first.state.status="RUNNING";item.status="RUNNING";item.attempts=1;item.phase="teacher_review_1";
  first.save();
  first.recordStage(item,{phase:"teacher_lesson",state:"running",model:"deepseek"});
  first.recordStage(item,{phase:"teacher_lesson",state:"complete",model:"deepseek",cost:0.001});
  first.recordStage(item,{phase:"teacher_review_1",state:"running",model:"deepseek"});
  first.recordStage(item,{phase:"teacher_review_1",state:"failed",model:"deepseek",cost:0.002,dispatch_started:true});
  first.release();
  const resumed=new TeachingCoordinator(options);resumed.initialize();assert.equal(resumed.state.work_items.architecture.status,"BLOCKED_PAID_AMBIGUITY");assert.equal(resumed.state.ledger.cost_status,"KNOWN");assert.equal(resumed.state.ledger.spent_usd,0.003);resumed.release();
});
