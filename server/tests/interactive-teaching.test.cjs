"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),http=require("node:http"),crypto=require("node:crypto");
const {runTeaching,teachingTopics,testSyntheticCode,teachingSandboxContract}=require("../command-module/teaching.js");
const {createChatHandler}=require("../chat/index.js");
const {TEACHER_MODEL_ID}=require("../command-module/index.js"),{QWEN_MODEL}=require("../adapters/command-model-gate.js");
const teacher={lesson:"境界値",exercise:"実装",criteria:"テスト"};
const student={answer:"範囲を比較する",verification:"境界値を検証する",code:"module.exports=(n,min,max)=>Math.max(min,Math.min(n,max));"};
const review=(verdict)=>({verdict,feedback:"評価",correction:"修正"});
function core(outputs){let calls=[];return {calls,commandModelStatus:()=>({configured_models:["qwen35","deepseek"],external_qualification_enabled:true}),callCommandModel:async(model,opts)=>{calls.push({model,...opts});const value=outputs.shift();assert.ok(value,"unexpected model call");if(value instanceof Error)throw value;return{model_id:model==="deepseek"?TEACHER_MODEL_ID:QWEN_MODEL,content:JSON.stringify(value),telemetry:{cost:model==="deepseek"?0.001:null}};}};}
const opts=(aiCore,topic,extra={})=>({aiCore,topic,deadlineAt:Date.now()+10000,...extra});
test("interactive teaching actually requests lesson, student, review, correction and retest",async()=>{
 const aiCore=core([teacher,student,review("PASS"),student,review("PASS")]);let runs=0,events=[];
 const result=await runTeaching(opts(aiCore,"javascript",{sandbox:async code=>({job_id:"fixture-"+(++runs),pass:runs===2,code:runs===2?0:1,timed_out:false}),onStage:e=>events.push(e)}));
 assert.deepEqual(aiCore.calls.map(x=>x.model),["deepseek","qwen35","deepseek","qwen35","deepseek"]);assert.equal(runs,2);
 assert.equal(result.verdict,"TEACHER_PASS");assert.equal(result.verification,"SANDBOX_PASS");assert.equal(result.kb_status,"NOT_CONNECTED");assert.equal(result.weight_update,false);assert.equal(result.cost_usd,0.003);
 assert.ok(aiCore.calls.every(x=>x.dataClass==="SYNTHETIC_QUALIFICATION"));
 assert.equal(JSON.parse(aiCore.calls[2].user).evidence.pass,false);assert.equal(JSON.parse(aiCore.calls[4].user).evidence.pass,true);
 assert.ok(events.some(x=>x.phase==="student_revision"&&x.state==="running"));
});
test("teacher agreement is not independent evidence and sandbox failure cannot become PASS",async()=>{
 const c=core([teacher,{answer:"設計",verification:"確認"},review("PASS")]);const r=await runTeaching(opts(c,"architecture"));assert.equal(r.verification,"TEACHER_ONLY_NOT_INDEPENDENTLY_VERIFIED");assert.equal(r.weight_update,false);
 const d=core([teacher,student,review("PASS"),student,review("PASS")]);const f=await runTeaching(opts(d,"javascript",{sandbox:async()=>({job_id:"fixture",pass:false,code:1,timed_out:false})}));assert.equal(f.verdict,"REVISE_REQUIRED");assert.equal(f.verification,"SANDBOX_FAIL");
});
test("private arbitrary topics, missing teacher and malformed provider response never silently fall back",async()=>{
 const c=core([]);await assert.rejects(runTeaching(opts(c,"private source")),/TEACHING_TOPIC_INVALID/);assert.equal(c.calls.length,0);
 c.commandModelStatus=()=>({configured_models:["qwen35"],external_qualification_enabled:false});await assert.rejects(runTeaching(opts(c,"requirements")),/TEACHING_DEEPSEEK_NOT_CONFIGURED/);assert.equal(c.calls.length,0);
 const d=core([{lesson:"x"}]);await assert.rejects(runTeaching(opts(d,"requirements")),/TEACHING_RESPONSE_SCHEMA_INVALID/);assert.equal(d.calls.length,1);
 const abort=new AbortController();abort.abort();const e=core([]);await assert.rejects(runTeaching(opts(e,"requirements",{signal:abort.signal})),/COMMAND_CANCELLED/);assert.equal(e.calls.length,0);
});
test("synthetic sandbox submits only a candidate replacement against fixed tests",async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"teaching-fixture-"));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));let submitted;
 const result=await testSyntheticCode(student.code,{runtimeRoot:root,jobRoot:path.join(root,"jobs"),prepare:args=>{submitted=args;assert.equal(args.candidate.operations[0].path,"clamp.js");assert.match(fs.readFileSync(path.join(args.sourceRepo,"test.cjs"),"utf8"),/assert.equal/);return{job_id:"j",request:{candidate_snapshot:{digest:"bound"}}};},wait:async()=>({schema:"debugai.sandbox-result/v1",job_id:"j",action:"package.test",candidate_construction:"MATERIALIZED_VERIFIED",candidate_snapshot:{digest:"bound"},pass:true,code:0,timed_out:false,stdout:"DEBUGAI_TEACHING_ASSERTIONS_V1="+JSON.stringify(teachingSandboxContract().cases)})});
 assert.equal(result.pass,true);assert.equal(submitted.action,"package.test");assert.equal(fs.existsSync(submitted.sourceRepo),false);
});
test("chat teaching route persists actual stages and never submits arbitrary chat text",async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"teaching-chat-")),token=crypto.randomBytes(24).toString("hex");
 const aiCore=core([{answer:"初回解答",verification:"確認手順"},teacher,{answer:"設計",verification:"確認"},review("PASS")]);aiCore.callChatModel=async({messages})=>{assert.equal(messages.length,1);return{content:"ordinary",finish_reason:"stop",model_id:"fixture"};};
 const handler=createChatHandler({runtimeRoot:root,token,aiCore,teachingAuthorization:{authorizedBudgetUsd:0.2,paidCallReserveUsd:0.01},teachingBudgets:{qwen35:512,deepseek:1024}}),server=http.createServer(async(req,res)=>{if(!await handler(req,res,new URL(req.url,"http://localhost")))res.writeHead(404).end();});
 await new Promise(r=>server.listen(0,"127.0.0.1",r));t.after(async()=>{await new Promise(r=>server.close(r));fs.rmSync(root,{recursive:true,force:true});});
 const base="http://127.0.0.1:"+server.address().port,headers={authorization:"Bearer "+token,"content-type":"application/json"};
 const post=payload=>fetch(base+"/chat/api",{method:"POST",headers,body:JSON.stringify(payload)});
 const status=await(await fetch(base+"/chat/api",{headers})).json();assert.equal(status.teaching.available,true);
 const topic="architecture",text=teachingTopics().find(x=>x.id===topic).label,turn_id=crypto.randomUUID();
 const bad=await post({mode:"teaching",topic,text:"private",turn_id});assert.equal(bad.status,400);assert.equal(aiCore.calls.length,0);
 const payload={mode:"teaching",topic,text,turn_id};const response=await post(payload);assert.equal(response.status,200);const item=await response.json();assert.equal(item.turns[0].teaching.verdict,"TEACHER_PASS");assert.equal(item.turns[0].teaching.stages.length,4);
 assert.deepEqual(aiCore.calls.map(x=>x.model),["qwen35","deepseek","qwen35","deepseek"]);assert.deepEqual(JSON.parse(aiCore.calls[0].user),{task:require("../command-module/teaching.js").selectTopic(topic).task});assert.equal(JSON.parse(aiCore.calls[2].user).initial_student_answer.answer,"初回解答");
 assert.equal((await post(payload)).status,200);assert.equal(aiCore.calls.length,4);
 const ledger=JSON.parse(fs.readFileSync(path.join(root,"teaching-coordinator","coordinator.json"),"utf8"));
 assert.equal(ledger.ledger.spent_usd,0.002);assert.equal(ledger.ledger.reservations.length,2);assert.equal(ledger.interactive_turns.length,1);
 assert.equal((await post({...payload,turn_id:crypto.randomUUID()})).status,409);assert.equal(aiCore.calls.length,4);
 const read=await(await fetch(base+"/chat/api/"+item.id,{headers})).json();assert.equal(read.turns[0].teaching.stages[1].output.lesson,teacher.lesson);
 const normal=await(await post({id:item.id,turn_id:crypto.randomUUID(),text:"normal"})).json();assert.equal(normal.turns[1].answer,"ordinary");
});

test("existing develop mode remains local and independently callable after teaching integration",async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"teaching-develop-")),token=crypto.randomBytes(24).toString("hex");let observations=0,calls=0;
 const aiCore={commandModelStatus:()=>({configured_models:["qwen35","deepseek"],external_qualification_enabled:true}),callCommandModel:async(model,opts)=>{calls++;assert.equal(model,"qwen35");assert.equal(opts.dataClass,"LOCAL_ONLY");return{model_id:QWEN_MODEL,content:JSON.stringify({disposition:"PLAN",expected_decision:"inspect",action_plan:["inspect"],model_selection:{roles:[],policy:"local"},tool_selection:"read",correction:"none",verification:"check",completion_criteria:"proof",evidence_refs:[],unknowns:[]})};}};
 const handler=createChatHandler({runtimeRoot:root,token,aiCore,teachingBudgets:{qwen35:512,deepseek:1024},serverCommand:{execute:async()=>{observations++;return{status:"PASS"};}}});
 const server=http.createServer(async(req,res)=>{if(!await handler(req,res,new URL(req.url,"http://localhost")))res.writeHead(404).end();});
 await new Promise(r=>server.listen(0,"127.0.0.1",r));t.after(async()=>{await new Promise(r=>server.close(r));fs.rmSync(root,{recursive:true,force:true});});
 const res=await fetch("http://127.0.0.1:"+server.address().port+"/chat/api",{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({text:"private local investigation",mode:"develop",turn_id:crypto.randomUUID()})});
 const data=await res.json();assert.equal(res.status,200);assert.equal(data.turns[0].state,"complete");assert.equal(data.turns[0].interaction_mode,"develop");assert.equal(observations,4);assert.equal(calls,1);
});


test("parallel topics overlap, retain separate stages and one failed topic does not erase another",async()=>{
 const {runTeachingBatch}=require("../command-module/teaching.js");
 let release,entered;const held=new Promise(r=>release=r),start=new Promise(r=>entered=r);const events=[];
 const aiCore={commandModelStatus:()=>({configured_models:["qwen35","deepseek"],external_qualification_enabled:true}),callCommandModel:async(model,o)=>{
  const u=JSON.parse(o.user);
  if(model==="deepseek"&&u.task.includes("メモアプリ"))throw Object.assign(Error(),{code:"FIXTURE_FAILURE"});
  if(model==="deepseek"&&!u.teaching)return{model_id:TEACHER_MODEL_ID,content:JSON.stringify(teacher),telemetry:{cost:0.001}};
  if(model==="qwen35"&&u.task.includes("在庫照会")){entered();await held;}
  return{model_id:model==="deepseek"?TEACHER_MODEL_ID:QWEN_MODEL,content:JSON.stringify(model==="deepseek"?review("PASS"):{answer:"回答",verification:"確認"}),telemetry:{cost:0.001}};
 }};
 const p=runTeachingBatch({topics:["architecture","requirements","debugging"],aiCore,deadlineAt:Date.now()+10000,maxConcurrent:2,onTopic:e=>events.push(e)});
 await start;await new Promise(r=>setImmediate(r));assert.ok(events.some(x=>x.topic==="requirements"&&x.state==="failed"));assert.ok(events.some(x=>x.topic==="debugging"&&x.state==="complete"));
 release();const result=await p;assert.deepEqual(result.map(x=>x.state),["complete","failed","complete"]);
 assert.equal(result[0].result.topic,"architecture");assert.equal(result[2].result.topic,"debugging");
});
test("parallel batch preserves pending topics when admission closes",async()=>{
 const {runTeachingBatch}=require("../command-module/teaching.js");const aiCore=core([]);
 const out=await runTeachingBatch({topics:["architecture","requirements"],aiCore,deadlineAt:Date.now()+10000,canStart:()=>false});
 assert.deepEqual(out.map(x=>x.state),["pending","pending"]);assert.equal(aiCore.calls.length,0);
});


test("teacher PASS permits empty correction, but REVISE still requires actionable correction",async()=>{
 const a=core([teacher,{answer:"設計",verification:"確認"},{verdict:"PASS",feedback:"基準達成",correction:""}]);
 const out=await runTeaching(opts(a,"architecture"));assert.equal(out.verdict,"TEACHER_PASS");assert.equal(out.stages.at(-1).output.correction,"");
 const b=core([teacher,{answer:"設計",verification:"確認"},{verdict:"REVISE",feedback:"不足",correction:""}]);
 await assert.rejects(runTeaching(opts(b,"architecture")),e=>e.code==="TEACHING_RESPONSE_FIELD_INVALID"&&e.field==="correction"&&e.kind==="empty");
});
test("known-cost malformed evaluation is repaired once and prior feedback reaches student",async()=>{
 const a=core([teacher,{answer:"設計",verification:"確認"},{verdict:"REVISE",feedback:["不足"],correction:"修正"},review("REVISE"),{answer:"修正",verification:"確認"},review("REVISE"),{answer:"再修正",verification:"確認"},review("PASS")]);
 const out=await runTeaching(opts(a,"architecture",{repairFormat:true,maxReviews:4,priorFeedback:{feedback:"過去の不足",correction:"修正"}}));
 assert.equal(out.verdict,"TEACHER_PASS");assert.equal(out.stages.find(s=>s.invalid_field==="feedback").invalid_kind,"array");assert.ok(out.stages.some(s=>s.phase==="teacher_review_1_format_repair"&&s.state==="complete"));
 assert.equal(JSON.parse(a.calls[1].user).prior_feedback.feedback,"過去の不足");assert.ok(out.stages.some(s=>s.phase==="teacher_review_3"));
});
test("malformed paid response without cost must not be repaired automatically",async()=>{
 const a=core([teacher,{answer:"設計",verification:"確認"},{verdict:"REVISE",feedback:"不足",correction:""}]);
 const original=a.callCommandModel;a.callCommandModel=async(...args)=>{const v=await original(...args);if(a.calls.length===3)v.telemetry.cost=null;return v;};
 await assert.rejects(runTeaching(opts(a,"architecture",{repairFormat:true,maxReviews:4})),/TEACHING_RESPONSE_FIELD_INVALID/);assert.equal(a.calls.length,3);
});


test("resume validated teacher and student stages without repeating model requests",async()=>{
 const a=core([review("PASS")]);const resume={source:{batch:"fixture",id:"fixture"},teaching:{phase:"teacher_lesson",state:"complete",model:"deepseek",model_id:TEACHER_MODEL_ID,output:teacher},answer:{phase:"student_attempt",state:"complete",model:"qwen35",model_id:QWEN_MODEL,output:{answer:"設計",verification:"確認"}}};
 const out=await runTeaching(opts(a,"architecture",{resume}));assert.equal(out.verdict,"TEACHER_PASS");assert.equal(a.calls.length,1);assert.equal(out.reused_stages.length,2);
});
test("evidence-bound code rejects fabricated verification and mismatched sandbox evidence",async()=>{
 const a=core([teacher,student]);
 await assert.rejects(runTeaching(opts(a,"javascript",{evidenceBound:true,sandbox:async()=>{throw Error("must not run");}})),/TEACHING_VERIFICATION_CONTRACT_INVALID/);
 const b=core([teacher,{...student,verification:"SANDBOX_PENDING"}]);
 await assert.rejects(runTeaching(opts(b,"javascript",{evidenceBound:true,sandbox:async()=>({pass:true})})),/TEACHING_EVIDENCE_BINDING_INVALID/);
});

test("legacy direct teaching is included once, batch history is not counted twice, and missing cost blocks paid work",async t=>{
 const {TeachingCoordinator}=require("../command-module/teaching-coordinator.js");
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"teaching-shared-"));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));fs.mkdirSync(path.join(root,"chat"));
 const directId=crypto.randomUUID(),batchId=crypto.randomUUID(),legacy=path.join(root,"teaching-old");fs.mkdirSync(legacy);
 const stages=[{phase:"teacher_lesson",state:"complete",model:"deepseek",cost:0.003,model_id:TEACHER_MODEL_ID,output:teacher}];
 const make=id=>({id,turns:[{id,mode:"teaching",topic:"architecture",state:"complete",teaching:{cost_usd:0.003,stages}}]});
 fs.writeFileSync(path.join(root,"chat",directId+".json"),JSON.stringify(make(directId)));
 fs.writeFileSync(path.join(legacy,batchId+".json"),JSON.stringify(make(batchId)));
 fs.writeFileSync(path.join(root,"chat",batchId+".json"),JSON.stringify(make(batchId)));
 fs.writeFileSync(path.join(legacy,"status.json"),JSON.stringify({schema:"debugai.interactive-teaching-batch/v2",id:"teaching-old",status:"FINISHED",cost_usd:0.003,lessons:[{id:batchId,topic:"architecture",status:"COMPLETE",verdict:"TEACHER_PASS"}]}));
 let calls=0;const options={root:path.join(root,"teaching-coordinator"),legacyRoot:root,authorizedBudgetUsd:0.2,runTopic:async()=>{calls++;throw new Error("must not run");}};
 const first=new TeachingCoordinator(options);first.initialize();assert.equal(first.state.ledger.spent_usd,0.006);assert.equal(first.state.legacy_import.chat_sources.length,1);first.release();
 fs.unlinkSync(path.join(root,"chat",directId+".json"));
 const second=new TeachingCoordinator(options);second.initialize();assert.equal(second.state.ledger.spent_usd,0.006);assert.equal(second.state.ledger.cost_status,"KNOWN");second.release();
 const uncertain=make(crypto.randomUUID());uncertain.turns[0].state="interrupted";fs.writeFileSync(path.join(root,"chat",uncertain.id+".json"),JSON.stringify(uncertain));
 const third=new TeachingCoordinator(options);third.initialize();assert.equal(third.state.ledger.cost_status,"UNKNOWN");await third.step();assert.equal(calls,0);third.release();
});
test("interactive teaching uses the same writer and never dispatches while autonomous owner holds it",async t=>{
 const {TeachingCoordinator}=require("../command-module/teaching-coordinator.js");
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"teaching-owner-")),token=crypto.randomBytes(24).toString("hex"),aiCore=core([]);
 const owner=new TeachingCoordinator({root:path.join(root,"teaching-coordinator"),legacyRoot:root,authorizedBudgetUsd:0.2,runTopic:async()=>{throw new Error("unused");}});owner.initialize();
 const handler=createChatHandler({runtimeRoot:root,token,aiCore,teachingAuthorization:{authorizedBudgetUsd:0.2,paidCallReserveUsd:0.01},teachingBudgets:{qwen35:512,deepseek:1024}});
 const server=http.createServer(async(req,res)=>{if(!await handler(req,res,new URL(req.url,"http://localhost")))res.end();});await new Promise(r=>server.listen(0,"127.0.0.1",r));
 t.after(async()=>{owner.release();await new Promise(r=>server.close(r));fs.rmSync(root,{recursive:true,force:true});});
 const topic="requirements",r=await fetch("http://127.0.0.1:"+server.address().port+"/chat/api",{method:"POST",headers:{authorization:"Bearer "+token,"content-type":"application/json"},body:JSON.stringify({mode:"teaching",topic,text:teachingTopics().find(t=>t.id===topic).label,turn_id:crypto.randomUUID()})});
 assert.equal(r.status,409);assert.equal(aiCore.calls.length,0);
});

test("zero exit without independently reported assertions is not Sandbox PASS",async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"teaching-no-assertion-"));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const prepare=()=>({job_id:"j",request:{candidate_snapshot:{digest:"bound"}}});
 const receipt={schema:"debugai.sandbox-result/v1",job_id:"j",action:"package.test",candidate_construction:"MATERIALIZED_VERIFIED",candidate_snapshot:{digest:"bound"},pass:true,code:0,timed_out:false};
 await assert.rejects(testSyntheticCode(student.code,{runtimeRoot:root,prepare,wait:async()=>({...receipt,stdout:""})}),/TEACHING_SANDBOX_ASSERTION_RECEIPT_INVALID/);
 await assert.rejects(testSyntheticCode(student.code,{runtimeRoot:root,prepare,wait:async()=>({...receipt,stdout:"DEBUGAI_TEACHING_ASSERTIONS_V1=[]"})}),/TEACHING_SANDBOX_ASSERTION_RECEIPT_INVALID/);
});

test("resume refuses a saved answer from a different student model",async()=>{
 const a=core([{answer:"新しい回答",verification:"確認"},review("PASS")]);
 const resume={source:{batch:"fixture",id:"fixture"},teaching:{phase:"teacher_lesson",state:"complete",model:"deepseek",model_id:TEACHER_MODEL_ID,output:teacher},answer:{phase:"student_attempt",state:"complete",model:"qwen35_teaching",model_id:"Qwen/Qwen3.5-4B-teaching-interactive",output:{answer:"未採用モデル",verification:"確認"}}};
 const out=await runTeaching(opts(a,"architecture",{resume}));
 assert.equal(out.verdict,"TEACHER_PASS");
 assert.deepEqual(a.calls.map(x=>x.model),["qwen35","deepseek"]);
 assert.equal(out.reused_stages.length,1);
});

test("resumed teacher lesson reaches the KB candidate without billing or repeating its execution",async()=>{
 const {buildRecord}=require("../command-module/teaching-kb-store.js");
 const {classifyRecord}=require("../command-module/teaching-distill-adapter.js");
 const {contentHash}=require("../../orchestrator/durable-contracts.js");
 const ai=core([{...student,verification:"SANDBOX_PENDING"},review("PASS")]);
 const resume={source:{batch:"fixture",id:"fixture"},teaching:{phase:"teacher_lesson",state:"complete",model:"deepseek",model_id:TEACHER_MODEL_ID,output:teacher}};
 const result=await runTeaching(opts(ai,"javascript",{resume,evidenceBound:true,sandbox:async(code,{executionUnit})=>({
   job_id:"fixture",pass:true,code:0,timed_out:false,action:"package.test",candidate_snapshot_digest:"a".repeat(64),
   candidate_sha256:crypto.createHash("sha256").update(code).digest("hex"),
   execution_unit_digest:contentHash(executionUnit),...teachingSandboxContract()
 })}));
 assert.deepEqual(ai.calls.map(x=>x.model),["qwen35","deepseek"]);
 assert.equal(result.cost_usd,0.001);
 assert.equal(result.stages.some(x=>x.phase==="teacher_lesson"),false);
 const rec=buildRecord({topic:"javascript",result});
 assert.deepEqual(rec.teacher_lesson,teacher);
 assert.equal(classifyRecord(rec).eligible,true);
 const changed=structuredClone(result);changed.reused_stages[0].stage.output.lesson="altered";
 assert.equal(classifyRecord(buildRecord({topic:"javascript",result:changed})).eligible,false);
 const foreign=structuredClone(result);foreign.reused_stages[0].stage.model_id="not-teacher";
 foreign.reused_stages[0].stage_digest=contentHash(foreign.reused_stages[0].stage);
 assert.equal(classifyRecord(buildRecord({topic:"javascript",result:foreign})).eligible,false);
});


test("KB coverage teaching records a teacher-free baseline and then student revision without transmitting baseline to teacher lesson",async()=>{
 const baseline={answer:"first answer",verification:"initial checks"};
 const revised={answer:"revised answer",verification:"revised checks"};
 const ai=core([baseline,teacher,revised,review("PASS")]),events=[];
 const out=await runTeaching(opts(ai,"architecture",{studentFirst:true,onStage:s=>events.push(s)}));
 assert.deepEqual(ai.calls.map(c=>c.model),["qwen35","deepseek","qwen35","deepseek"]);
 assert.deepEqual(Object.keys(JSON.parse(ai.calls[0].user)),["task"]);
 assert.deepEqual(Object.keys(JSON.parse(ai.calls[1].user)),["task"]);
 assert.deepEqual(JSON.parse(ai.calls[2].user).initial_student_answer,baseline);
 assert.equal(out.baseline_status,"RECORDED_NOT_INDEPENDENTLY_VERIFIED");
 assert.equal(out.verification,"TEACHER_ONLY_NOT_INDEPENDENTLY_VERIFIED");
 assert.equal(events.filter(s=>s.phase==="student_baseline"&&s.state==="complete").length,1);
 const {resumePacket}=require("../command-module/teaching-coordinator.js");
 const resume=resumePacket({id:"fixture",checkpoint:{stages:out.stages.slice(0,1)}});
 assert.equal(resume.teaching,null);
 assert.deepEqual(resume.baseline.output,baseline);
 const next=core([teacher,revised,review("PASS")]);
 const again=await runTeaching(opts(next,"architecture",{studentFirst:true,resume}));
 assert.deepEqual(next.calls.map(c=>c.model),["deepseek","qwen35","deepseek"]);
 assert.deepEqual(JSON.parse(next.calls[1].user).initial_student_answer,baseline);
 assert.equal(again.reused_stages[0].phase,"student_baseline");
 assert.equal(again.cost_usd,0.002);
});


test("checkpointed teacher-free code answer recovers missing baseline Sandbox before any paid call",async()=>{
 const {contentHash}=require("../../orchestrator/durable-contracts.js");
 const {resumePacket}=require("../command-module/teaching-coordinator.js");
 const baseline={...student,verification:"SANDBOX_PENDING"};
 const stage={phase:"student_baseline",state:"complete",model:"qwen35",model_id:QWEN_MODEL,output:baseline,cost:null};
 const resume=resumePacket({id:"fixture",checkpoint:{stages:[stage]}});
 const ai=core([teacher,baseline,review("PASS")]);let calls=0;const events=[];
 const sandbox=async(code,{executionUnit})=>{
   if(++calls===1)assert.equal(ai.calls.length,0);
   return {job_id:"fixture-"+calls,pass:true,code:0,timed_out:false,action:"package.test",candidate_snapshot_digest:"a".repeat(64),candidate_sha256:crypto.createHash("sha256").update(code).digest("hex"),execution_unit_digest:contentHash(executionUnit),...teachingSandboxContract()};
 };
 const result=await runTeaching(opts(ai,"javascript",{resume,studentFirst:true,evidenceBound:true,sandbox,onStage:s=>events.push(s)}));
 assert.equal(calls,2);assert.deepEqual(ai.calls.map(x=>x.model),["deepseek","qwen35","deepseek"]);
 assert.equal(result.baseline_sandbox.stage_digest,contentHash(stage));
 assert.equal(result.baseline_sandbox.receipt.verified_assertion_count,9);
 assert.equal(events.filter(s=>s.phase==="sandbox_baseline"&&s.state==="complete").length,1);
 assert.equal(events.some(s=>s.phase==="student_baseline"),false);
 assert.deepEqual(Object.keys(JSON.parse(ai.calls[0].user)),["task"]);
 assert.equal(JSON.parse(ai.calls[1].user).initial_student_verification.pass,true);
});
