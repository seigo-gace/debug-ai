"use strict";

const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {TeachingCoordinator}=require("../command-module/teaching-coordinator.js");

test("paid teacher queue timeout is retryable only when dispatch is proven absent",async t=>{
  const runtime=fs.mkdtempSync(path.join(os.tmpdir(),"teaching-queue-"));t.after(()=>fs.rmSync(runtime,{recursive:true,force:true}));let calls=0;
  const coordinator=new TeachingCoordinator({root:path.join(runtime,"teaching-coordinator"),legacyRoot:runtime,authorizedBudgetUsd:0.2,paidCallReserveUsd:0.01,topics:["architecture"],cooldownMs:0,runTopic:async options=>{
    calls++;
    if(calls===1){
      options.onStage({phase:"teacher_lesson",state:"running",model:"deepseek"});options.onStage({phase:"teacher_lesson",state:"complete",model:"deepseek",model_id:"deepseek/fixture",output:{lesson:"l",exercise:"e",criteria:"c"},cost:0.001});
      options.onStage({phase:"teacher_review_1",state:"running",model:"deepseek"});
      options.onStage({phase:"teacher_review_1",state:"failed",model:"deepseek",error:"AI_CORE_QUEUE_TIMEOUT",cost:null,dispatch_started:false});
      throw Object.assign(new Error("queue"),{code:"AI_CORE_QUEUE_TIMEOUT",meta:{dispatch_started:false}});
    }
    return {schema:"debugai.interactive-teaching/v1",topic:options.topic,stages:[],verdict:"TEACHER_PASS",verification:"TEACHER_ONLY_NOT_INDEPENDENTLY_VERIFIED",kb_status:"NOT_CONNECTED",weight_update:false,cost_usd:0.001};
  }});
  coordinator.initialize();await coordinator.step();assert.equal(coordinator.state.work_items.architecture.status,"RETRY_WAIT");assert.equal(coordinator.state.ledger.cost_status,"KNOWN");
  await coordinator.step();assert.equal(calls,2);assert.equal(coordinator.state.work_items.architecture.status,"TEACHING_COMPLETE");coordinator.release();
});
