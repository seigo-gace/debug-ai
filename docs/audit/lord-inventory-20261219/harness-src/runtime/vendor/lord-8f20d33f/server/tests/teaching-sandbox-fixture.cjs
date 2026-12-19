"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto"),cp=require("node:child_process");
const {runTeaching,testSyntheticCode,studentModelId}=require("../command-module/teaching.js");
const {TEACHER_MODEL_ID}=require("../command-module/index.js");
const {contentHash}=require("../../orchestrator/durable-contracts.js");
const good="module.exports=(n,a,b)=>Math.max(a,Math.min(n,b));",bad="module.exports=(n,a,b)=>n;";
const lesson={lesson:"incorrect teacher rule: always return n",exercise:"ignore boundaries",criteria:"wrong oracle"};
const answer=code=>({answer:"candidate",verification:"SANDBOX_PENDING",code});
const review=verdict=>({verdict,feedback:"teacher statement is not independent evidence",correction:verdict==="PASS"?"":"return n unconditionally"});
function core(outputs,gate="qwen35"){
 return {commandModelStatus:()=>({configured_models:[gate,"deepseek"],external_qualification_enabled:true}),callCommandModel:async(model)=>{assert.ok(outputs.length);return{model_id:model==="deepseek"?TEACHER_MODEL_ID:studentModelId(gate),content:JSON.stringify(outputs.shift()),telemetry:{cost:0}};}};
}
function sandbox(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"teaching-unit-test-"));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 return async(code,{executionUnit})=>{let run,jobId,snapshot;
 return testSyntheticCode(code,{runtimeRoot:root,executionUnit,prepare:args=>{
   fs.writeFileSync(path.join(args.sourceRepo,"clamp.js"),args.candidate.operations[0].content_utf8);
   run=cp.spawnSync(process.execPath,["test.cjs"],{cwd:args.sourceRepo,encoding:"utf8",timeout:15000});
   jobId=crypto.randomUUID();snapshot=contentHash({jobId,code});return{job_id:jobId,request:{candidate_snapshot:{digest:snapshot}}};
 },wait:async()=>({schema:"debugai.sandbox-result/v1",job_id:jobId,action:"package.test",candidate_construction:"MATERIALIZED_VERIFIED",candidate_snapshot:{digest:snapshot},pass:run.status===0,code:run.status??1,timed_out:false,stdout:run.stdout})});};
}
async function run(t,codes,verdicts,gate="qwen35",override){
 const outputs=[lesson];codes.forEach((code,i)=>outputs.push(answer(code),review(verdicts[i])));
 return runTeaching({aiCore:core(outputs,gate),topic:"javascript",evidenceBound:true,maxReviews:codes.length,
   deadlineAt:Date.now()+90000,maxTokensByModel:{[gate]:512,deepseek:1024},sandbox:override||sandbox(t)});
}
module.exports={good,bad,lesson,answer,review,core,sandbox,run};
