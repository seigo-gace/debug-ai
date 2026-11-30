"use strict";

const test=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {TeachingCoordinator}=require("../command-module/teaching-coordinator.js");

test("deadline recovery stops at the finite Work Item attempt limit",async t=>{
  const runtime=fs.mkdtempSync(path.join(os.tmpdir(),"teaching-attempts-"));t.after(()=>fs.rmSync(runtime,{recursive:true,force:true}));let calls=0;
  const coordinator=new TeachingCoordinator({root:path.join(runtime,"teaching-coordinator"),legacyRoot:runtime,authorizedBudgetUsd:0.2,paidCallReserveUsd:0.01,topics:["architecture"],cooldownMs:0,maxAttempts:3,runTopic:async options=>{
    calls++;if(calls===1){options.onStage({phase:"teacher_lesson",state:"running",model:"deepseek"});options.onStage({phase:"teacher_lesson",state:"complete",model:"deepseek",model_id:"deepseek/fixture",output:{lesson:"l",exercise:"e",criteria:"c"},cost:0.001});}
    options.onStage({phase:"student_attempt",state:"running",model:"qwen35"});options.onStage({phase:"student_attempt",state:"failed",model:"qwen35",error:"COMMAND_DEADLINE_EXPIRED",cost:null,dispatch_started:false});
    throw Object.assign(new Error("deadline"),{code:"COMMAND_DEADLINE_EXPIRED",meta:{dispatch_started:false}});
  }});
  coordinator.initialize();await coordinator.step();await coordinator.step();await coordinator.step();assert.equal(calls,3);assert.equal(coordinator.state.work_items.architecture.attempts,3);assert.equal(coordinator.state.work_items.architecture.status,"BLOCKED");coordinator.release();
});
