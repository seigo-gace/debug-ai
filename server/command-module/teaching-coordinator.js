"use strict";

const fs=require("node:fs");
const path=require("node:path");
const crypto=require("node:crypto");
const {teachingTopics}=require("./teaching.js");
const {DurableWriterLock}=require("../../orchestrator/durable-writer-lock.js");
const {DurableFileIO}=require("../../orchestrator/durable-file-io.js");
const {RECEIPT_STAGES,validateTrainingReceipt}=require("./teaching-weight-registry.js");
const {buildRecord,hasBoundTrainingEvidence}=require("./teaching-kb-store.js");

const SCHEMA="debugai.teaching-coordinator/v3";
const LEGACY_SCHEMAS=new Set(["debugai.teaching-coordinator/v1","debugai.teaching-coordinator/v2"]);
const LEASE_SCHEMA="debugai.teaching-coordinator-lease/v1";
const RETRYABLE_ERRORS=new Set(["AI_CORE_QUEUE_TIMEOUT","COMMAND_DEADLINE_EXPIRED","TEACHING_DEADLINE_EXPIRED"]);
const LEGACY_TERMINAL=new Set(["FINISHED","FAILED","PAUSED_COST_UNKNOWN","PAUSED_COST_LIMIT_OR_UNKNOWN","PAUSED_EXISTING_CHAT_OR_JOB","PAUSED_DEADLINE"]);
const WORK_STATUSES=new Set(["QUEUED","RUNNING","RETRY_WAIT","TEACHING_COMPLETE","BLOCKED","BLOCKED_PAID_AMBIGUITY","BLOCKED_INTERRUPTED_NO_CHECKPOINT","BLOCKED_TEACHER_NOT_PASS","BLOCKED_LEGACY_FAILURE"]);
const PIPELINE_KEYS=["teacher_evaluation","sandbox_evidence","kb_candidate","kb_registration","distill","dataset_export","sft_request","sft_receipt","holdout","promotion","rollback"];
const PAID_MODEL="deepseek";
const CHAT_ID=/^[a-f0-9-]{36}$/i;
function readTeachingAuthorization(env=process.env){const authorizedBudgetUsd=Number(env.DEBUG_AI_TEACHING_TOTAL_BUDGET_USD),paidCallReserveUsd=Number(env.DEBUG_AI_TEACHING_PAID_CALL_RESERVE_USD||"0.01");return finiteCost(authorizedBudgetUsd)&&authorizedBudgetUsd>0&&authorizedBudgetUsd<=10&&finiteCost(paidCallReserveUsd)&&paidCallReserveUsd>0&&paidCallReserveUsd<=0.10?{authorizedBudgetUsd,paidCallReserveUsd}:null;}
const ATTEMPT_CAP_USD=0.10;
const HELD_PAID=new Set(["RESERVED","UNKNOWN"]);
const SETTLED_PAID=new Set(["SETTLED","AMBIGUOUS_KNOWN_COST","NOT_DISPATCHED"]);

function fail(code){const error=new Error(code);error.code=code;throw error;}
function finiteCost(value){return typeof value==="number"&&Number.isFinite(value)&&value>=0;}
function total(values){const n=values.reduce((a,b)=>a+b,0);if(!finiteCost(n))fail("TEACHING_COST_LEDGER_INVALID");return n;}
function equalCost(a,b){return Math.abs(a-b)<=1e-10;}
function heldCost(ledger){return total(ledger.reservations.filter(r=>HELD_PAID.has(r.status)).map(r=>r.reserve_usd));}
function settledCost(ledger){return total(ledger.reservations.filter(r=>SETTLED_PAID.has(r.status)).map(r=>r.cost_usd));}
function summarizeLedger(ledger){
  ledger.spent_usd=total([ledger.imported_spent_usd,settledCost(ledger)]);
  ledger.reserved_usd=heldCost(ledger);
  ledger.cost_status=ledger.legacy_cost_status==="UNKNOWN"||ledger.reservations.some(r=>r.status==="UNKNOWN")?"UNKNOWN":"KNOWN";
  if(ledger.cost_status==="KNOWN")ledger.unknown_reason=null;
}
function validLedger(state){
  const l=state.ledger;
  if(!finiteCost(l.imported_spent_usd)||!finiteCost(l.reserved_usd)||!["KNOWN","UNKNOWN"].includes(l.legacy_cost_status)||!Array.isArray(l.reservations)||
    typeof l.budget_violation!=="boolean"||state.authorization.attempt_cap_usd!==ATTEMPT_CAP_USD)return false;
  const ids=new Set(),receipts=new Set();
  for(const r of l.reservations){
    const item=Object.values(state.work_items).find(i=>i.id===r?.work_item_id);
    if(!r||typeof r.id!=="string"||ids.has(r.id)||!item||!Number.isInteger(r.attempt)||r.attempt<1||r.attempt>item.attempts||
      typeof r.phase!=="string"||r.id!==item.id+":"+r.attempt+":"+r.phase||!finiteCost(r.reserve_usd)||r.reserve_usd<=0||
      (!HELD_PAID.has(r.status)&&!SETTLED_PAID.has(r.status))||
      (HELD_PAID.has(r.status)?r.cost_usd!==null:!finiteCost(r.cost_usd))||
      (r.status==="NOT_DISPATCHED"&&r.cost_usd!==0))return false;
    if(r.receipt_id!==undefined&&r.receipt_id!==null){if(typeof r.receipt_id!=="string"||!r.receipt_id||receipts.has(r.receipt_id))return false;receipts.add(r.receipt_id);}
    ids.add(r.id);
  }
  const expected=l.legacy_cost_status==="UNKNOWN"||l.reservations.some(r=>r.status==="UNKNOWN")?"UNKNOWN":"KNOWN";
  return l.cost_status===expected&&equalCost(l.spent_usd,total([l.imported_spent_usd,settledCost(l)]))&&equalCost(l.reserved_usd,heldCost(l));
}
function newLedger(spent,costStatus,reason){return {spent_usd:spent,imported_spent_usd:spent,reserved_usd:0,reservations:[],legacy_cost_status:costStatus,cost_status:costStatus,unknown_reason:reason,budget_violation:false};}
function atomicWrite(file,value){
  const temporary=file+"."+crypto.randomUUID()+".tmp";
  let fd;
  try{
    if(fs.existsSync(file)&&(!fs.lstatSync(file).isFile()||fs.lstatSync(file).isSymbolicLink()))fail("TEACHING_COORDINATOR_STATE_INVALID");
    fd=fs.openSync(temporary,fs.constants.O_CREAT|fs.constants.O_EXCL|fs.constants.O_WRONLY|fs.constants.O_NOFOLLOW,0o600);
    fs.writeFileSync(fd,JSON.stringify(value)+"\n");
    fs.fsyncSync(fd);fs.closeSync(fd);fd=undefined;
    fs.renameSync(temporary,file);
    const directory=fs.openSync(path.dirname(file),fs.constants.O_RDONLY|fs.constants.O_DIRECTORY|fs.constants.O_NOFOLLOW);
    try{fs.fsyncSync(directory);}finally{fs.closeSync(directory);}
  }finally{
    if(fd!==undefined)fs.closeSync(fd);
    if(fs.existsSync(temporary))fs.unlinkSync(temporary);
  }
}
function readJson(file,code="TEACHING_COORDINATOR_STATE_INVALID"){
  let fd;
  try{
    fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
    if(!fs.fstatSync(fd).isFile())fail(code);
    return JSON.parse(fs.readFileSync(fd,"utf8"));
  }catch{fail(code);}finally{if(fd!==undefined)fs.closeSync(fd);}
}
function digestFile(file){return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");}
function safeError(error){return /^[A-Z0-9_]{1,100}$/.test(error?.code||"")?error.code:"TEACHING_COORDINATOR_WORK_FAILED";}
function completedStages(item){return item.checkpoint.stages.filter(stage=>stage.state==="complete");}
function defaultPipeline(){
  return {
    teacher_evaluation:{status:"PENDING"},
    sandbox_evidence:{status:"PENDING"},
    kb_candidate:{status:"PENDING"},
    kb_registration:{status:"PENDING"},
    distill:{status:"PENDING_KB_CANDIDATE"},
    dataset_export:{status:"PENDING_DISTILL"},
    sft_request:{status:"BLOCKED_ADAPTER_NOT_CONFIGURED",owner:"ai-core"},
    sft_receipt:{status:"PENDING_REQUEST"},
    holdout:{status:"PENDING_SFT_RECEIPT"},
    promotion:{status:"PENDING_HOLDOUT_PASS"},
    rollback:{status:"NOT_REQUIRED"}
  };
}
const AUTO_KEY=/^auto_[a-f0-9]{64}$/;
function validateAutoCoverage(need,receipt,now=Date.now()){
  const hex=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
  const ident=x=>typeof x==="string"&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,191}$/.test(x);
  if(need?.schema!=="debugai.auto-teacher-need/v1"||!hex(need.need_digest)||
    !receipt||Object.keys(receipt).sort().join(",")!=="asset_refs,decision,evidence_sha256,expires_at,need_digest,owner_id,schema,topic"||
    receipt.schema!=="gace.kb.auto-coverage/v1"||receipt.need_digest!==need.need_digest||
    !["COVERED","TEACHER_REQUIRED"].includes(receipt.decision)||
    !teachingTopics().some(t=>t.id===receipt.topic)||!hex(receipt.evidence_sha256)||!ident(receipt.owner_id)||
    !Number.isSafeInteger(receipt.expires_at)||receipt.expires_at<=Math.floor(now/1000)||
    !Array.isArray(receipt.asset_refs)||receipt.asset_refs.length>128||receipt.asset_refs.some(x=>!ident(x))||
    (receipt.decision==="COVERED"&&!receipt.asset_refs.length))fail("TEACHING_AUTO_COVERAGE_INVALID");
  return receipt;
}
function createWorkItem(topic,now){
  return {
    id:crypto.randomUUID(),topic,status:"QUEUED",attempts:0,max_attempts:3,available_at:now,
    phase:null,last_error:null,result:null,
    checkpoint:{source:null,stages:[],inflight:null,updated_at:null},
    accounted_cost_events:[],pipeline:defaultPipeline()
  };
}
function validateState(state,{allowLegacy=false}={}){
  if(!state||(state.schema!==SCHEMA&&!(allowLegacy&&LEGACY_SCHEMAS.has(state.schema)))||!Number.isSafeInteger(state.revision)||state.revision<1||
    !state.authorization||!finiteCost(state.authorization.total_budget_usd)||state.authorization.total_budget_usd<=0||!finiteCost(state.authorization.paid_call_reserve_usd)||state.authorization.paid_call_reserve_usd<=0||
    !state.ledger||!finiteCost(state.ledger.spent_usd)||!["KNOWN","UNKNOWN"].includes(state.ledger.cost_status)||
    !state.legacy_import||state.legacy_import.status!=="COMPLETE"||!Array.isArray(state.legacy_import.sources)||
    !state.work_items||typeof state.work_items!=="object"||Array.isArray(state.work_items)||!Array.isArray(state.queue)||
    !state.training||!state.training.distill||!state.training.dataset_export||!state.training.sft_request||!state.training.sft_receipt||!state.training.holdout||!state.training.promotion||!state.training.rollback||
    !(state.active_work_item===null||typeof state.active_work_item==="string"))fail("TEACHING_COORDINATOR_STATE_INVALID");
  if(new Set(state.queue).size!==state.queue.length||state.queue.some(topic=>!Object.hasOwn(state.work_items,topic))||
    (state.active_work_item!==null&&!Object.hasOwn(state.work_items,state.active_work_item)))fail("TEACHING_COORDINATOR_STATE_INVALID");
  const running=Object.values(state.work_items).filter(item=>item?.status==="RUNNING");
  if(running.length>1||(state.active_work_item===null&&running.length)||(state.active_work_item!==null&&(running.length!==1||running[0].topic!==state.active_work_item)))fail("TEACHING_COORDINATOR_STATE_INVALID");
  for(const [topic,item] of Object.entries(state.work_items)){
    if(AUTO_KEY.test(topic)&&(!item.auto_need||topic!=="auto_"+item.auto_need.need_digest||!teachingTopics().some(t=>t.id===item.lesson_topic)||item.auto_need.coverage?.decision!=="TEACHER_REQUIRED"))fail("TEACHING_AUTO_WORK_BINDING_INVALID");
    if(item?.topic!==topic||typeof item.id!=="string"||!WORK_STATUSES.has(item.status)||!Number.isInteger(item.attempts)||item.attempts<0||
      !Number.isInteger(item.max_attempts)||item.max_attempts<1||item.attempts>item.max_attempts||!Number.isSafeInteger(item.available_at)||
      !item.checkpoint||!Array.isArray(item.checkpoint.stages)||!Array.isArray(item.accounted_cost_events)||new Set(item.accounted_cost_events).size!==item.accounted_cost_events.length||
      item.accounted_cost_events.some(event=>typeof event!=="string")||!item.pipeline||PIPELINE_KEYS.some(key=>!item.pipeline[key]||typeof item.pipeline[key].status!=="string")||
      item.checkpoint.stages.some(stage=>!stage||typeof stage.phase!=="string"||typeof stage.state!=="string"||typeof stage.model!=="string"))fail("TEACHING_COORDINATOR_STATE_INVALID");
  }
  if(state.interactive_turns!==undefined&&(!Array.isArray(state.interactive_turns)||new Set(state.interactive_turns.map(t=>t?.turn_id)).size!==state.interactive_turns.length||state.interactive_turns.some(t=>!t||!CHAT_ID.test(t.chat_id||"")||!CHAT_ID.test(t.turn_id||"")||!Object.hasOwn(state.work_items,t.topic)||t.work_item_id!==state.work_items[t.topic].id)))fail("TEACHING_COORDINATOR_STATE_INVALID");
  if(state.legacy_import.chat_sources!==undefined&&(!Array.isArray(state.legacy_import.chat_sources)||new Set(state.legacy_import.chat_sources.map(s=>s?.turn_id)).size!==state.legacy_import.chat_sources.length||state.legacy_import.chat_sources.some(s=>!s||!CHAT_ID.test(s.chat_id||"")||!CHAT_ID.test(s.turn_id||"")||!/^([a-f0-9]{64})$/.test(s.digest||"")||!(s.cost_usd===null||finiteCost(s.cost_usd)))))fail("TEACHING_COORDINATOR_STATE_INVALID");
  if(state.schema===SCHEMA&&(!Number.isSafeInteger(state.writer_generation)||state.writer_generation<1||typeof state.writer_incarnation!=="string"||!state.writer_incarnation||!validLedger(state)))fail("TEACHING_COORDINATOR_STATE_INVALID");
  return state;
}
function discoverLegacyStatuses(legacyRoot,coordinatorRoot){
  if(!legacyRoot||!path.isAbsolute(legacyRoot)||!fs.existsSync(legacyRoot))return [];
  const coordinatorReal=fs.realpathSync(coordinatorRoot);
  const found=[];
  for(const entry of fs.readdirSync(legacyRoot,{withFileTypes:true})){
    if(!entry.isDirectory())continue;
    if(!entry.name.startsWith("teaching-"))continue;
    const directory=path.join(legacyRoot,entry.name);
    let real;try{real=fs.realpathSync(directory);}catch{continue;}
    if(real===coordinatorReal)continue;
    const statusPath=path.join(directory,"status.json");
    if(fs.existsSync(statusPath))found.push(statusPath);
  }
  return found.sort();
}
function legacyCheckpoint(statusPath,lesson){
  if(!/^[0-9a-f-]{36}$/i.test(lesson?.id||""))return {source:null,stages:[]};
  const turnPath=path.join(path.dirname(statusPath),lesson.id+".json");
  if(!fs.existsSync(turnPath))return {source:null,stages:[]};
  const record=readJson(turnPath,"TEACHING_LEGACY_IMPORT_INVALID");
  const turn=record?.turns?.[0];
  if(turn?.topic!==lesson.topic||turn.mode!=="teaching"||!Array.isArray(turn.teaching?.stages))fail("TEACHING_LEGACY_IMPORT_INVALID");
  return {source:{batch:path.basename(path.dirname(statusPath)),id:lesson.id,digest:digestFile(turnPath)},stages:turn.teaching.stages};
}
function importLegacy({statusPaths,topics,totalBudgetUsd,reserveUsd,now}){
  const workItems=Object.fromEntries(topics.map(topic=>[topic,createWorkItem(topic,now)]));
  const latest=new Map(),sources=[];
  let spent=0,costStatus="KNOWN";const seenPaths=new Set(),seenIds=new Set();
  for(const inputPath of statusPaths){
    const statusPath=fs.realpathSync(inputPath);if(seenPaths.has(statusPath))continue;seenPaths.add(statusPath);
    const status=readJson(statusPath,"TEACHING_LEGACY_IMPORT_INVALID");
    if(!["debugai.interactive-teaching-batch/v1","debugai.interactive-teaching-batch/v2"].includes(status?.schema)||!LEGACY_TERMINAL.has(status.status)||!Array.isArray(status.lessons)||status.lessons.some(lesson=>lesson?.status==="RUNNING")||!(status.cost_usd===null||finiteCost(status.cost_usd)))fail("TEACHING_LEGACY_IMPORT_INVALID");
    const sourceId=status.id||path.basename(path.dirname(statusPath));if(seenIds.has(sourceId))fail("TEACHING_LEGACY_IMPORT_DUPLICATE_ID");seenIds.add(sourceId);
    sources.push({path:statusPath,digest:digestFile(statusPath),id:sourceId});
    if(status.cost_usd===null)costStatus="UNKNOWN";else spent+=status.cost_usd;
    for(const lesson of status.lessons){
      if(!lesson||!topics.includes(lesson.topic)||typeof lesson.status!=="string")fail("TEACHING_LEGACY_IMPORT_INVALID");
      latest.set(lesson.topic,{statusPath,lesson});
    }
  }
  for(const [topic,{statusPath,lesson}] of latest){
    const item=workItems[topic],checkpoint=legacyCheckpoint(statusPath,lesson);
    item.status="BLOCKED_LEGACY_FAILURE";
    item.checkpoint={...checkpoint,inflight:null,updated_at:new Date(now).toISOString()};
    item.phase=lesson.phase||null;
    item.last_error=lesson.error?{code:lesson.error,phase:lesson.phase||null,model:null,dispatch_started:null}:null;
    if(lesson.verdict==="TEACHER_PASS"){
      const bound=topic!=="javascript"||hasBoundTrainingEvidence(buildRecord({topic,result:{schema:"debugai.interactive-teaching/v1",verdict:lesson.verdict,verification:lesson.verification,stages:checkpoint.stages}}));
      item.status=bound?"TEACHING_COMPLETE":"QUEUED";
      item.pipeline.teacher_evaluation={status:bound?"PASS":"PASS_REQUIRES_REVALIDATION",verdict:lesson.verdict};
      item.pipeline.sandbox_evidence={status:topic==="javascript"?(bound?"PASS":"REVALIDATION_REQUIRED"):"NOT_REQUIRED",verification:lesson.verification||null};
    }else if(lesson.verdict==="REVISE_REQUIRED"&&finiteCost(lesson.cost_usd)&&checkpoint.stages.some(stage=>stage.model===PAID_MODEL&&stage.state==="complete"&&stage.output?.verdict==="REVISE")){
      item.status="QUEUED";
    }else if(RETRYABLE_ERRORS.has(lesson.error)&&checkpoint.stages.some(stage=>stage.state==="complete")){
      const failedStage=[...checkpoint.stages].reverse().find(stage=>stage.state==="failed");
      if(failedStage?.model===PAID_MODEL&&failedStage.dispatch_started!==false&&!finiteCost(failedStage.cost)){
        item.status="BLOCKED_PAID_AMBIGUITY";
      }else item.status="QUEUED";
    }
  }
  return {
    schema:SCHEMA,revision:1,id:null,writer_generation:0,writer_incarnation:null,
    status:costStatus==="UNKNOWN"?"PAUSED_COST_UNKNOWN":"READY",active_work_item:null,
    authorization:{total_budget_usd:totalBudgetUsd,paid_call_reserve_usd:reserveUsd,attempt_cap_usd:ATTEMPT_CAP_USD},
    ledger:newLedger(spent,costStatus,costStatus==="UNKNOWN"?"LEGACY_COST_UNKNOWN":null),
    legacy_import:{status:"COMPLETE",completed_at:new Date(now).toISOString(),sources},
    queue:topics.filter(topic=>workItems[topic].status==="QUEUED"),work_items:workItems,
    training:{distill:{status:"PENDING_CANDIDATES"},dataset_export:{status:"PENDING_DISTILL"},sft_request:{status:"BLOCKED_ADAPTER_NOT_CONFIGURED",owner:"ai-core"},sft_receipt:{status:"PENDING_REQUEST"},holdout:{status:"PENDING_SFT_RECEIPT"},promotion:{status:"PENDING_HOLDOUT_PASS"},rollback:{status:"NOT_REQUIRED"}},
    created_at:new Date(now).toISOString(),updated_at:new Date(now).toISOString()
  };
}
// Old batch turns were hard-linked/copied into chat history. Count each paid
// dispatch only once; a direct legacy teaching turn has no batch status.
function legacyChatInventory(state,runtimeRoot){
  const dir=path.join(runtimeRoot,"chat"),sources=[],seen=new Set(),batchTurns=new Map();
  let known=true;
  if(!fs.existsSync(dir))return {sources,known};
  try{
    if(!fs.lstatSync(dir).isDirectory()||fs.lstatSync(dir).isSymbolicLink())fail("TEACHING_LEGACY_CHAT_INVALID");
    for(const source of state.legacy_import.sources){
      const status=readJson(source.path,"TEACHING_LEGACY_IMPORT_INVALID");
      for(const lesson of status.lessons){
        if(!CHAT_ID.test(lesson.id||""))continue;
        if(batchTurns.has(lesson.id))fail("TEACHING_LEGACY_CHAT_DUPLICATE");
        const saved=legacyCheckpoint(source.path,lesson);batchTurns.set(lesson.id,saved.source?JSON.stringify(saved.stages):null);
      }
    }
    for(const name of fs.readdirSync(dir).filter(n=>n.endsWith(".json")&&CHAT_ID.test(n.slice(0,-5))).sort()){
      const chat=readJson(path.join(dir,name),"TEACHING_LEGACY_CHAT_INVALID");
      if(chat.id!==name.slice(0,-5)||!Array.isArray(chat.turns))fail("TEACHING_LEGACY_CHAT_INVALID");
      for(const turn of chat.turns){
        if(turn.mode!=="teaching"&&turn.interaction_mode!=="teaching")continue;
        if(!CHAT_ID.test(turn.id||"")||seen.has(turn.id))fail("TEACHING_LEGACY_CHAT_DUPLICATE");
        seen.add(turn.id);
        const binding=(state.interactive_turns||[]).find(t=>t.turn_id===turn.id);
        if(binding){
          if(binding.chat_id!==chat.id||binding.topic!==turn.topic||turn.teaching_coordinator!==binding.work_item_id)known=false;
          continue;
        }
        if(turn.teaching_coordinator){known=false;continue;}
        const stages=turn.teaching?.stages;
        if(batchTurns.has(turn.id)){
          if(batchTurns.get(turn.id)===null||batchTurns.get(turn.id)!==JSON.stringify(stages))known=false;
          continue;
        }
        let cost=null;
        if(turn.state==="complete"&&Array.isArray(stages)&&stages.some(s=>s.model===PAID_MODEL)){
          const paid=stages.filter(s=>s.model===PAID_MODEL);
          if(paid.every(s=>["complete","failed"].includes(s.state)&&finiteCost(s.cost))){
            const amount=total(paid.map(s=>s.cost));
            if(finiteCost(turn.teaching.cost_usd)&&equalCost(amount,turn.teaching.cost_usd))cost=amount;
          }
        }
        if(cost===null)known=false;
        const digest=crypto.createHash("sha256").update(JSON.stringify({topic:turn.topic,state:turn.state,paid:Array.isArray(stages)?stages.filter(s=>s.model===PAID_MODEL).map(s=>[s.phase,s.state,s.cost??null,s.dispatch_started??null]):null,cost})).digest("hex");
        sources.push({chat_id:chat.id,turn_id:turn.id,digest,cost_usd:cost});
      }
    }
  }catch{known=false;}
  return {sources,known};
}
function resumePacket(item){
  const stages=item.checkpoint.stages;
  const lessonIndex=stages.findLastIndex(stage=>stage.model==="deepseek"&&stage.state==="complete"&&/^teacher_lesson(?:_format_repair)?$/.test(stage.phase));
  const baseline=stages.find((stage,index)=>(lessonIndex<0||index<lessonIndex)&&stage.state==="complete"&&/^(qwen35|qwen35_teaching)$/.test(stage.model)&&/^student_baseline(?:_format_repair)?$/.test(stage.phase));
  const baselineIndex=baseline?stages.indexOf(baseline):-1;
  const baselineReceipts=baseline?stages.slice(baselineIndex+1,lessonIndex<0?undefined:lessonIndex).filter(s=>s.phase==="sandbox_baseline"&&s.model==="sandbox"&&s.state==="complete"):[];
  if(baselineReceipts.length>1)fail("TEACHING_BASELINE_SANDBOX_INVALID");
  const baselineSandbox=baselineReceipts[0]?.output;
  if(lessonIndex<0)return baseline?{source:item.checkpoint.source||{coordinator:true,work_item_id:item.id},baseline,teaching:null,answer:null,review:null,...(baselineSandbox?{baselineSandbox}:{})}:null;
  const answerIndex=stages.findLastIndex((stage,index)=>index>lessonIndex&&/^(qwen35|qwen35_teaching)$/.test(stage.model)&&stage.state==="complete"&&/^student_(attempt|revision)(?:_format_repair)?$/.test(stage.phase));
  const review=answerIndex<0?null:stages.slice(answerIndex+1).findLast(stage=>stage.model==="deepseek"&&stage.state==="complete"&&/^teacher_review_[1-4](?:_format_repair)?$/.test(stage.phase));
  const codeStages=stages.slice(lessonIndex+1).filter(s=>s.state==="complete"&&
    (/^student_(attempt|revision)(?:_format_repair)?$/.test(s.phase)||/^sandbox_[1-4]$/.test(s.phase)||/^teacher_review_[1-4](?:_format_repair)?$/.test(s.phase)));
  return {source:item.checkpoint.source||{coordinator:true,work_item_id:item.id},teaching:stages[lessonIndex],answer:answerIndex<0?null:stages[answerIndex],review:review?.output?.verdict==="REVISE"?review:null,...(codeStages.length?{codeStages,codeHistory:stages}:{}),...(baseline?{baseline}:{ }),...(baselineSandbox?{baselineSandbox}:{})};
}
function priorFeedback(item){
  const review=[...item.checkpoint.stages].reverse().find(stage=>stage.model==="deepseek"&&stage.state==="complete"&&stage.output?.verdict==="REVISE"&&typeof stage.output.feedback==="string"&&typeof stage.output.correction==="string");
  return review?{feedback:review.output.feedback,correction:review.output.correction}:null;
}

class TeachingCoordinator{
  constructor({root,authorizedBudgetUsd,paidCallReserveUsd=0.01,legacyRoot=path.dirname(root||"/"),legacyStatusPaths=null,topics=teachingTopics().map(topic=>topic.id),runTopic,activeWork=()=>false,cooldownMs=60000,perTopicDeadlineMs=1800000,maxAttempts=3,now=()=>Date.now(),reconciliationAdapter=null,trainingAdapter=null,processAlive=pid=>{try{process.kill(pid,0);return true;}catch(error){if(error.code==="ESRCH")return false;throw error;}}}={}){
    if(!root||!path.isAbsolute(root)||!finiteCost(authorizedBudgetUsd)||authorizedBudgetUsd<=0||!finiteCost(paidCallReserveUsd)||paidCallReserveUsd<=0||
      !Array.isArray(topics)||!topics.length||new Set(topics).size!==topics.length||typeof runTopic!=="function"||typeof activeWork!=="function"||(reconciliationAdapter!==null&&typeof reconciliationAdapter!=="function")||(trainingAdapter!==null&&typeof trainingAdapter!=="function")||paidCallReserveUsd>ATTEMPT_CAP_USD||
      !Number.isSafeInteger(cooldownMs)||cooldownMs<0||!Number.isSafeInteger(perTopicDeadlineMs)||perTopicDeadlineMs<1||!Number.isInteger(maxAttempts)||maxAttempts<1)fail("TEACHING_COORDINATOR_CONFIG_INVALID");
    if(!legacyRoot||!path.isAbsolute(legacyRoot))fail("TEACHING_COORDINATOR_CONFIG_INVALID");
    this.root=root;this.statePath=path.join(root,"coordinator.json");this.leasePath=path.join(legacyRoot,"teaching-coordinator.lock");
    this.authorizedBudgetUsd=authorizedBudgetUsd;this.paidCallReserveUsd=paidCallReserveUsd;this.legacyRoot=legacyRoot;this.legacyStatusPaths=legacyStatusPaths;
    this.topics=topics;this.runTopic=runTopic;this.activeWork=activeWork;this.cooldownMs=cooldownMs;this.perTopicDeadlineMs=perTopicDeadlineMs;this.maxAttempts=maxAttempts;this.now=now;this.processAlive=processAlive;
    this.leaseToken=null;this.state=null;this.writerLock=null;this.lastSavedRevision=null;this.stepActive=false;this.reconciliationAdapter=reconciliationAdapter;this.trainingAdapter=trainingAdapter;
  }
  acquire(){
    if(this.writerLock)fail("TEACHING_COORDINATOR_ALREADY_RUNNING");
    const relative=path.relative(this.legacyRoot,this.root);
    if(!relative||relative.startsWith(".."+path.sep)||relative===".."||path.isAbsolute(relative)||relative.includes(path.sep))fail("TEACHING_COORDINATOR_PATH_INVALID");
    try{this.writerLock=DurableWriterLock.acquire({root:path.join(this.legacyRoot,".teaching-coordinator-writer")});}
    catch(error){if(error?.code==="DURABLE_WRITER_BUSY")fail("TEACHING_COORDINATOR_ALREADY_RUNNING");throw error;}
    try{
      // A pre-v2 PID marker cannot prove another namespace's worker is dead.
      // Never steal it. Reconcile the legacy owner before migration.
      if(fs.existsSync(this.leasePath))fail("TEACHING_LEGACY_LEASE_RECONCILIATION_REQUIRED");
      fs.mkdirSync(this.root,{recursive:true,mode:0o700});
      const rootStat=fs.lstatSync(this.root);
      if(!rootStat.isDirectory()||rootStat.isSymbolicLink()||fs.realpathSync(this.root)!==path.resolve(this.root))fail("TEACHING_COORDINATOR_PATH_INVALID");
      this.leaseToken=this.writerLock.incarnationId;
      this.rootIO=new DurableFileIO({writerLock:this.writerLock});
      const binding=this.rootIO.readRecord("coordinator-root.json",{expectedSchema:"debugai.teaching-coordinator-root/v1",allowMissing:true});
      if(binding&&binding.root!==relative)fail("TEACHING_COORDINATOR_ROOT_MISMATCH");
      if(binding&&!fs.existsSync(this.statePath))fail("TEACHING_COORDINATOR_STATE_MISSING");
      this.rootBinding=binding;this.relativeRoot=relative;
    }catch(error){this.release();throw error;}
  }
  assertWriter(){
    if(!this.writerLock||!this.leaseToken)fail("TEACHING_COORDINATOR_LEASE_REQUIRED");
    this.writerLock.assertWritable();
    if(this.lastSavedRevision!==null){
      const disk=validateState(readJson(this.statePath));
      if(disk.writer_incarnation!==this.leaseToken||disk.writer_generation!==this.state.writer_generation||disk.revision!==this.lastSavedRevision)fail("TEACHING_COORDINATOR_STALE_WRITER");
    }
  }
  release(){
    if(!this.writerLock)return;
    try{this.writerLock.close();}finally{this.writerLock=null;this.leaseToken=null;this.lastSavedRevision=null;}
  }
  save(){
    this.assertWriter();
    this.state.revision++;this.state.updated_at=new Date(this.now()).toISOString();validateState(this.state);
    try{atomicWrite(this.statePath,this.state);this.lastSavedRevision=this.state.revision;}
    catch(error){this.writerLock.markFaulted("DURABLE_TEACHING_STATE_WRITE_FAILED");throw error;}
  }
  initialize(){
    this.acquire();
    try{
      if(fs.existsSync(this.statePath)){
        this.state=validateState(readJson(this.statePath),{allowLegacy:true});
        if(this.state.schema!==SCHEMA){
          const old=this.state.ledger;
          if(this.state.schema==="debugai.teaching-coordinator/v1"){this.state.writer_generation=0;this.state.writer_incarnation=null;}
          this.state.schema=SCHEMA;
          this.state.authorization.attempt_cap_usd=ATTEMPT_CAP_USD;
          this.state.ledger=newLedger(old.spent_usd,old.cost_status,old.unknown_reason);
          const inflight=this.state.active_work_item&&this.state.work_items[this.state.active_work_item]?.checkpoint.inflight;
          if(inflight?.model===PAID_MODEL&&inflight.paid_dispatch_ambiguous&&!inflight.cost_known){
            this.state.ledger.legacy_cost_status="UNKNOWN";this.state.ledger.unknown_reason="LEGACY_PAID_DISPATCH_UNRECONCILED";summarizeLedger(this.state.ledger);
          }
        }
        if(this.state.authorization.total_budget_usd!==this.authorizedBudgetUsd||this.state.authorization.paid_call_reserve_usd!==this.paidCallReserveUsd)fail("TEACHING_COORDINATOR_AUTHORIZATION_MISMATCH");
        if(Object.keys(this.state.work_items).filter(topic=>!AUTO_KEY.test(topic)).sort().join("\n")!==[...this.topics].sort().join("\n"))fail("TEACHING_COORDINATOR_TOPIC_SET_MISMATCH");
      }else{
        const statusPaths=this.legacyStatusPaths||discoverLegacyStatuses(this.legacyRoot,this.root);
        this.state=importLegacy({statusPaths,topics:this.topics,totalBudgetUsd:this.authorizedBudgetUsd,reserveUsd:this.paidCallReserveUsd,now:this.now()});
        this.state.id=path.basename(this.root);for(const item of Object.values(this.state.work_items))item.max_attempts=this.maxAttempts;
      }
      if(!this.state.interactive_turns)this.state.interactive_turns=[];
      if(!this.state.legacy_import.chat_sources){
        const chat=legacyChatInventory(this.state,this.legacyRoot);
        this.state.legacy_import.chat_sources=chat.sources;
        this.state.ledger.imported_spent_usd+=total(chat.sources.filter(s=>finiteCost(s.cost_usd)).map(s=>s.cost_usd));
        if(!chat.known){this.state.ledger.legacy_cost_status="UNKNOWN";this.state.ledger.unknown_reason="LEGACY_CHAT_COST_UNKNOWN";}
        summarizeLedger(this.state.ledger);
      }
      if(!this.state.training.load)this.state.training.load={status:"PENDING_HOLDOUT_PASS"};
      if(!this.state.training.active)this.state.training.active={status:"PENDING_LOAD"};
      this.state.writer_generation++;this.state.writer_incarnation=this.leaseToken;
      // Bind the only state root before its first write. A crash in between
      // leaves a blocked missing-state condition, not an alternate fresh ledger.
      if(!this.rootBinding)this.rootIO.writeImmutableRecord("coordinator-root.json",{schema:"debugai.teaching-coordinator-root/v1",root:this.relativeRoot});
      this.checkLegacyInventory();
      this.save();
      this.recoverInterrupted();return this.state;
    }catch(error){this.release();throw error;}
  }
  checkLegacyInventory(){
    const paths=this.legacyStatusPaths||discoverLegacyStatuses(this.legacyRoot,this.root);
    const actual=new Map();
    for(const p of paths){const real=fs.realpathSync(p);actual.set(real,digestFile(real));}
    const expected=this.state.legacy_import.sources;
    if(actual.size!==expected.length||expected.some(s=>actual.get(s.path)!==s.digest)){
      this.state.ledger.legacy_cost_status="UNKNOWN";this.state.ledger.unknown_reason="LEGACY_INVENTORY_CHANGED";summarizeLedger(this.state.ledger);
      return false;
    }
    const chat=legacyChatInventory(this.state,this.legacyRoot);
    const imported=new Map((this.state.legacy_import.chat_sources||[]).map(s=>[s.turn_id,s]));
    // Deletion of an already imported history cannot erase its accounted cost.
    // New unbound or altered teaching records require owner reconciliation.
    if(!chat.known||chat.sources.some(s=>{const before=imported.get(s.turn_id);return !before||before.chat_id!==s.chat_id||before.digest!==s.digest;})){
      this.state.ledger.legacy_cost_status="UNKNOWN";this.state.ledger.unknown_reason="LEGACY_CHAT_COST_UNKNOWN";summarizeLedger(this.state.ledger);
      return false;
    }
    return true;
  }
  admitAutoNeed(need,coverage){
    this.assertWriter();
    validateAutoCoverage(need,coverage,this.now());
    if(coverage.decision!=="TEACHER_REQUIRED")fail("TEACHING_AUTO_NOT_REQUIRED");
    const topic="auto_"+need.need_digest;
    const binding={need_digest:need.need_digest,run_id:need.run_id,execution_epoch:need.execution_epoch,input_digest:need.input_digest,reason:need.reason,coverage:{decision:coverage.decision,topic:coverage.topic,evidence_sha256:coverage.evidence_sha256,owner_id:coverage.owner_id}};
    const old=this.state.work_items[topic];
    if(old){
      if(JSON.stringify(old.auto_need)!==JSON.stringify(binding)||old.lesson_topic!==coverage.topic)fail("TEACHING_AUTO_WORK_BINDING_INVALID");
      return old;
    }
    const item={...createWorkItem(topic,this.now()),max_attempts:this.maxAttempts,auto_need:binding,lesson_topic:coverage.topic};
    this.state.work_items[topic]=item;this.state.queue.push(topic);this.save();return item;
  }
  bindInteractiveTurn({chatId,turnId,topic}){
    this.assertWriter();
    if(AUTO_KEY.test(topic)||!CHAT_ID.test(chatId||"")||!CHAT_ID.test(turnId||"")||!Object.hasOwn(this.state.work_items,topic))fail("TEACHING_INTERACTIVE_BINDING_INVALID");
    if(this.state.interactive_turns.some(t=>t.turn_id===turnId))fail("TEACHING_INTERACTIVE_REPLAY");
    const item=this.nextItem(topic);
    if(!item)fail("TEACHING_TOPIC_NOT_ELIGIBLE");
    const binding={chat_id:chatId,turn_id:turnId,topic,work_item_id:item.id};
    this.state.interactive_turns.push(binding);this.save();return binding;
  }
  interruptReservation(item){
    const id=item.checkpoint.inflight?.reservation_id;
    const r=this.state.ledger.reservations.find(x=>x.id===id);
    if(r?.status==="RESERVED"){
      r.status="UNKNOWN";r.cost_usd=null;r.unknown_reason="PAID_DISPATCH_INTERRUPTED";
      this.state.ledger.unknown_reason=r.unknown_reason;summarizeLedger(this.state.ledger);
      item.checkpoint.inflight.paid_dispatch_ambiguous=true;
    }
  }
  recoverInterrupted(){
    const topic=this.state.active_work_item;if(!topic)return;
    const item=this.state.work_items[topic];
    if(!item||item.status!=="RUNNING")fail("TEACHING_COORDINATOR_STATE_INVALID");
    this.interruptReservation(item);
    const inflight=item.checkpoint.inflight;
    if(inflight?.model===PAID_MODEL&&inflight.paid_dispatch_ambiguous){
      item.status="BLOCKED_PAID_AMBIGUITY";item.last_error={code:"TEACHING_PAID_DISPATCH_AMBIGUOUS",phase:inflight.phase,model:PAID_MODEL,dispatch_started:null};
      if(!inflight.cost_known&&!inflight.reservation_id){this.state.ledger.legacy_cost_status="UNKNOWN";this.state.ledger.unknown_reason="PAID_DISPATCH_INTERRUPTED";summarizeLedger(this.state.ledger);}
    }else if(completedStages(item).length&&item.attempts<item.max_attempts){
      item.status="RETRY_WAIT";item.available_at=this.now()+this.cooldownMs;item.last_error={code:"TEACHING_PROCESS_RESTARTED",phase:inflight?.phase||item.phase,model:inflight?.model||null,dispatch_started:false};
    }else{
      item.status="BLOCKED_INTERRUPTED_NO_CHECKPOINT";item.last_error={code:"TEACHING_INTERRUPTED_NO_CHECKPOINT",phase:item.phase,model:inflight?.model||null,dispatch_started:null};
    }
    item.checkpoint.inflight=null;this.state.active_work_item=null;this.state.status=item.status;this.save();
  }
  admitPaidStage(item){
    if(!this.checkLegacyInventory()){this.save();fail("TEACHING_COST_UNKNOWN");}
    const l=this.state.ledger;
    if(l.cost_status!=="KNOWN")fail("TEACHING_COST_UNKNOWN");
    if(l.budget_violation||l.spent_usd+l.reserved_usd+this.paidCallReserveUsd>this.authorizedBudgetUsd+1e-10)fail("TEACHING_TOTAL_BUDGET_EXHAUSTED");
    const attempt=l.reservations.filter(r=>r.work_item_id===item.id&&r.attempt===item.attempts);
    const used=total(attempt.map(r=>HELD_PAID.has(r.status)?r.reserve_usd:r.cost_usd));
    if(used+this.paidCallReserveUsd>ATTEMPT_CAP_USD+1e-10)fail("TEACHING_ATTEMPT_BUDGET_EXHAUSTED");
  }
  recordStage(item,stage){
    this.assertWriter();
    if(this.state.active_work_item!==item.topic||item.status!=="RUNNING")fail("TEACHING_COORDINATOR_STALE_STAGE");
    if(!stage||typeof stage.phase!=="string"||!["running","complete","failed"].includes(stage.state)||typeof stage.model!=="string")fail("TEACHING_COORDINATOR_STAGE_INVALID");
    const prior=item.checkpoint.inflight,l=this.state.ledger;
    item.phase=stage.phase;
    if(stage.state==="running"){
      if(prior?.stage_state==="running")fail("TEACHING_COORDINATOR_STAGE_OVERLAP");
      if(this.activeWork())fail("TEACHING_USER_WORK_ADMISSION_CLOSED");
      let reservationId=null;
      if(stage.model===PAID_MODEL){
        this.admitPaidStage(item);
        reservationId=item.id+":"+item.attempts+":"+stage.phase;
        if(l.reservations.some(r=>r.id===reservationId))fail("TEACHING_PAID_RESERVATION_DUPLICATE");
        l.reservations.push({id:reservationId,work_item_id:item.id,attempt:item.attempts,phase:stage.phase,reserve_usd:this.paidCallReserveUsd,status:"RESERVED",cost_usd:null,started_at:new Date(this.now()).toISOString()});
        summarizeLedger(l);
      }
      item.checkpoint.inflight={phase:stage.phase,model:stage.model,stage_state:"running",reservation_id:reservationId,paid_dispatch_ambiguous:stage.model===PAID_MODEL,started_at:new Date(this.now()).toISOString()};
      item.checkpoint.updated_at=new Date(this.now()).toISOString();this.save();return {effect_id:reservationId};
    }
    if(prior?.stage_state!=="running"||prior.phase!==stage.phase||prior.model!==stage.model)fail("TEACHING_COORDINATOR_STAGE_RECEIPT_MISMATCH");
    let ambiguity=false,costKnown=finiteCost(stage.cost);
    if(stage.model===PAID_MODEL){
      const r=l.reservations.find(x=>x.id===prior.reservation_id);
      if(r?.status!=="RESERVED")fail("TEACHING_PAID_RESERVATION_INVALID");
      if(stage.teacher_receipt){const receipt=stage.teacher_receipt;if(receipt.effect_id!==r.id||receipt.state!=="SETTLED"||receipt.generation!==stage.provider_generation||!equalCost(receipt.charge_units/1e12,stage.cost))fail("TEACHING_PAID_RECONCILIATION_INVALID");r.core_execution_id=receipt.execution_id;r.core_generation=receipt.generation;r.receipt_id=receipt.receipt_digest;}
      if(stage.state==="failed"&&stage.dispatch_started===false&&(!costKnown||stage.cost===0)){
        r.status="NOT_DISPATCHED";r.cost_usd=0;costKnown=true;
      }else if(costKnown){
        ambiguity=stage.state==="failed";r.status=ambiguity?"AMBIGUOUS_KNOWN_COST":"SETTLED";r.cost_usd=stage.cost;
        if(stage.cost>r.reserve_usd+1e-10)l.budget_violation=true;
      }else{
        ambiguity=true;r.status="UNKNOWN";r.cost_usd=null;r.unknown_reason="PAID_STAGE_COST_UNKNOWN";l.unknown_reason=r.unknown_reason;
      }
      r.finished_at=new Date(this.now()).toISOString();summarizeLedger(l);
      if(l.spent_usd>this.authorizedBudgetUsd+1e-10)l.budget_violation=true;
      item.accounted_cost_events.push(r.id);
    }
    item.checkpoint.stages.push(stage);
    item.checkpoint.inflight={...prior,stage_state:stage.state,paid_dispatch_ambiguous:ambiguity,dispatch_started:stage.dispatch_started??null,cost_known:costKnown};
    item.checkpoint.updated_at=new Date(this.now()).toISOString();this.save();
    if(l.cost_status==="UNKNOWN")fail("TEACHING_COST_UNKNOWN");
    if(l.budget_violation)fail("TEACHING_PAID_RESERVE_EXCEEDED");
  }
  async reconcileOutstanding(){
    this.assertWriter();
    if(typeof this.reconciliationAdapter!=="function")return [];
    const pending=this.state.ledger.reservations.filter(r=>["UNKNOWN","AMBIGUOUS_KNOWN_COST"].includes(r.status)&&!r.receipt_id);
    const results=[];
    for(const r of pending){
      try{await this.reconcilePaidReservation(r.id,"ai-core:teacher:"+r.id);results.push({reservation_id:r.id,status:"ACCOUNTING_RECONCILED"});}
      catch(error){results.push({reservation_id:r.id,status:"UNRESOLVED",code:safeError(error)});}
    }
    return results;
  }
  async reconcilePaidReservation(reservationId,evidenceRef){
    this.assertWriter();
    if(this.state.active_work_item!==null||this.stepActive)fail("TEACHING_COORDINATOR_STEP_ALREADY_RUNNING");
    if(typeof this.reconciliationAdapter!=="function")fail("TEACHING_PAID_RECONCILIATION_NOT_CONFIGURED");
    const r=this.state.ledger.reservations.find(x=>x.id===reservationId);
    if(!r||!["UNKNOWN","AMBIGUOUS_KNOWN_COST"].includes(r.status)||typeof evidenceRef!=="string"||!evidenceRef)fail("TEACHING_PAID_RECONCILIATION_INVALID");
    const priorStatus=r.status,priorCost=r.cost_usd;
    this.stepActive=true;
    try{
      // Only the existing authenticated provider-owner adapter may return
      // a verified receipt. Arbitrary callers cannot supply a receipt body.
      const receipt=await this.reconciliationAdapter({reservation:{...r},evidence_ref:evidenceRef});
      this.assertWriter();
      if(r.status!==priorStatus||r.cost_usd!==priorCost||receipt?.schema!=="debugai.teaching-paid-reconciliation/v1"||receipt.reservation_id!==r.id||
        receipt.evidence_ref!==evidenceRef||typeof receipt.receipt_id!=="string"||!receipt.receipt_id||
        this.state.ledger.reservations.some(x=>x.receipt_id===receipt.receipt_id)||!["NOT_DISPATCHED","CHARGED"].includes(receipt.outcome)||!finiteCost(receipt.cost_usd)||
        (receipt.outcome==="NOT_DISPATCHED"&&receipt.cost_usd!==0)||
        (priorStatus==="AMBIGUOUS_KNOWN_COST"&&(receipt.outcome!=="CHARGED"||!equalCost(priorCost,receipt.cost_usd))))fail("TEACHING_PAID_RECONCILIATION_INVALID");
      r.status=receipt.outcome==="NOT_DISPATCHED"?"NOT_DISPATCHED":"AMBIGUOUS_KNOWN_COST";r.cost_usd=receipt.cost_usd;r.receipt_id=receipt.receipt_id;r.reconciled_evidence_ref=evidenceRef;
      summarizeLedger(this.state.ledger);
      if(r.cost_usd>r.reserve_usd+1e-10||this.state.ledger.spent_usd>this.authorizedBudgetUsd+1e-10)this.state.ledger.budget_violation=true;
      // A charged call is not replayable. Reconciliation restores accounting,
      // not an invented model answer or automatic replay authority.
      this.save();return {...r};
    }finally{this.stepActive=false;}
  }
  async recoverTrainingReceipt(stage,evidenceRef){
    this.assertWriter();
    if(this.state.active_work_item!==null||this.stepActive)fail("TEACHING_COORDINATOR_STEP_ALREADY_RUNNING");
    if(typeof this.trainingAdapter!=="function")fail("TEACHING_TRAINING_ADAPTER_NOT_CONFIGURED");
    if(!RECEIPT_STAGES.includes(stage)||typeof evidenceRef!=="string"||!evidenceRef)fail("TEACHING_TRAINING_RECEIPT_INVALID");
    this.stepActive=true;
    try{
      // Read an independently authenticated, existing receipt; never initiate
      // SFT, load, promotion or rollback from a supplied status string.
      const receipt=await this.trainingAdapter({stage,evidence_ref:evidenceRef});
      this.assertWriter();
      if(receipt?.evidence_ref!==evidenceRef)fail("TEACHING_TRAINING_RECEIPT_BINDING_MISMATCH");
      const accepted=validateTrainingReceipt(stage,receipt,this.state.training);
      if(this.state.training[stage]?.receipt)fail("TEACHING_TRAINING_RECEIPT_REPLACEMENT_REQUIRES_NEW_DATASET");
      this.state.training[stage]=accepted;this.save();return accepted;
    }finally{this.stepActive=false;}
  }
  updatePipeline(item,result){
    item.pipeline.teacher_evaluation={status:result.verdict==="TEACHER_PASS"?"PASS":"NOT_PASS",verdict:result.verdict};
    item.pipeline.sandbox_evidence={status:result.verification==="SANDBOX_PASS"?"PASS":result.verification==="SANDBOX_FAIL"?"FAIL":"NOT_REQUIRED",verification:result.verification};
    item.pipeline.kb_candidate={status:result.kb_record_id?"STORED":"PENDING",record_id:result.kb_record_id||null};
    item.pipeline.kb_registration={status:result.kb_registration_status==="VERIFIED"?"PASS":result.kb_status==="TGSERVER_KB_INGESTED"?"ACCEPTED_UNVERIFIED":result.kb_registration_status==="AMBIGUOUS"?"BLOCKED_AMBIGUITY":result.kb_status==="TGSERVER_PROMOTION_FAILED"?"FAILED":"PENDING",kb_status:result.kb_status||"NOT_CONNECTED"};
    item.pipeline.distill={status:result.verdict==="TEACHER_PASS"&&result.verification==="SANDBOX_PASS"&&result.kb_record_id&&result.kb_training_eligible===true&&/^[a-f0-9]{64}$/.test(result.kb_evidence_binding_digest||"")?"CANDIDATE_READY":"NOT_ELIGIBLE"};
    item.pipeline.dataset_export={status:item.pipeline.distill.status==="CANDIDATE_READY"?"PENDING_DISTILL":"NOT_ELIGIBLE"};
    item.pipeline.sft_request={status:"BLOCKED_ADAPTER_NOT_CONFIGURED",owner:"ai-core"};
    item.pipeline.sft_receipt={status:"PENDING_REQUEST"};item.pipeline.holdout={status:"PENDING_SFT_RECEIPT"};item.pipeline.promotion={status:"PENDING_HOLDOUT_PASS"};item.pipeline.rollback={status:"NOT_REQUIRED"};
    const ready=Object.values(this.state.work_items).filter(work=>work.pipeline.distill.status==="CANDIDATE_READY").length;
    this.state.training.distill={status:ready?"CANDIDATES_READY":"PENDING_CANDIDATES",candidate_count:ready};
    if(!this.state.training.dataset_export.receipt)this.state.training.dataset_export={status:ready?"PENDING_DISTILL":"PENDING_CANDIDATES"};
  }
  nextItem(selectedTopic=null){
    return this.state.queue.map(topic=>this.state.work_items[topic]).find(item=>(selectedTopic===null?!AUTO_KEY.test(item.topic):item.topic===selectedTopic)&&(item.status==="QUEUED"||item.status==="RETRY_WAIT")&&item.available_at<=this.now()&&item.attempts<item.max_attempts)||null;
  }
  async step({topic=null,signal,onStage=()=>{},autoCoverage=null}={}){
    if(!this.state)this.initialize();
    this.assertWriter();
    if(this.state.active_work_item!==null||this.stepActive)fail("TEACHING_COORDINATOR_STEP_ALREADY_RUNNING");
    if(this.state.ledger.cost_status!=="KNOWN"){this.state.status="PAUSED_COST_UNKNOWN";this.save();return this.state;}
    if(this.activeWork()){this.state.status="PAUSED_EXISTING_CHAT_OR_RUN";this.save();return this.state;}
    if(this.state.ledger.budget_violation||this.state.ledger.spent_usd+this.state.ledger.reserved_usd+this.paidCallReserveUsd>this.authorizedBudgetUsd+1e-10){this.state.status="PAUSED_TOTAL_BUDGET";this.save();return this.state;}
    const item=this.nextItem(topic);
    if(!item){
      if(topic!==null){this.state.status="PAUSED_TOPIC_NOT_ELIGIBLE";this.save();return this.state;}
      const waiting=Object.values(this.state.work_items).some(work=>work.status==="RETRY_WAIT");
      const blocked=Object.values(this.state.work_items).some(work=>work.status.startsWith("BLOCKED"));
      this.state.status=waiting?"PAUSED_RETRY_COOLDOWN":blocked?"BLOCKED":"TEACHING_FINISHED_TRAINING_PENDING";this.save();return this.state;
    }
    if(item.auto_need){validateAutoCoverage({schema:"debugai.auto-teacher-need/v1",need_digest:item.auto_need.need_digest},autoCoverage,this.now());if(autoCoverage.decision!=="TEACHER_REQUIRED"||autoCoverage.topic!==item.lesson_topic||autoCoverage.evidence_sha256!==item.auto_need.coverage.evidence_sha256||autoCoverage.owner_id!==item.auto_need.coverage.owner_id)fail("TEACHING_AUTO_WORK_BINDING_INVALID");}
    item.status="RUNNING";item.attempts++;item.last_error=null;item.result=null;this.state.active_work_item=item.topic;this.state.status="RUNNING";this.save();
    this.stepActive=true;
    try{
      const result=await this.runTopic({topic:item.lesson_topic??item.topic,autoNeed:item.auto_need??null,attempt:item.attempts,deadlineAt:this.now()+this.perTopicDeadlineMs,signal,resume:resumePacket(item),priorFeedback:priorFeedback(item),onStage:stage=>{const admission=this.recordStage(item,stage);onStage(stage);return admission;}});
      if(item.checkpoint.inflight?.stage_state==="running")fail("TEACHING_COORDINATOR_STAGE_RECEIPT_MISSING");
      item.result=item.auto_need?{...result,auto_need:item.auto_need}:result;item.checkpoint.inflight=null;this.updatePipeline(item,result);
      if(result.verdict==="TEACHER_PASS")item.status="TEACHING_COMPLETE";
      else if(result.verdict==="REVISE_REQUIRED"&&item.attempts<item.max_attempts){item.status="RETRY_WAIT";item.available_at=this.now()+this.cooldownMs;}
      else item.status="BLOCKED_TEACHER_NOT_PASS";
    }catch(error){
      this.interruptReservation(item);
      const code=safeError(error),inflight=item.checkpoint.inflight,dispatchStarted=error?.meta?.dispatch_started??inflight?.dispatch_started??null;
      item.last_error={code,phase:item.phase,model:inflight?.model||null,dispatch_started:dispatchStarted};
      const paidAmbiguity=inflight?.model===PAID_MODEL&&inflight.paid_dispatch_ambiguous;
      if(paidAmbiguity){item.status="BLOCKED_PAID_AMBIGUITY";if(!inflight.cost_known&&!inflight.reservation_id){this.state.ledger.legacy_cost_status="UNKNOWN";this.state.ledger.unknown_reason="PAID_DISPATCH_AMBIGUOUS";summarizeLedger(this.state.ledger);}}
      else if((RETRYABLE_ERRORS.has(code)&&completedStages(item).length||code==="TEACHING_USER_WORK_ADMISSION_CLOSED")&&item.attempts<item.max_attempts&&this.state.ledger.cost_status==="KNOWN"){
        item.status="RETRY_WAIT";item.available_at=this.now()+this.cooldownMs;
      }else item.status="BLOCKED";
    }finally{
      this.stepActive=false;
      this.state.active_work_item=null;this.state.status=item.status;this.save();
    }
    return this.state;
  }
  async runUntilBlocked(){
    if(!this.state)this.initialize();
    for(;;){
      const before=this.state.revision;await this.step();
      if(!this.nextItem()||this.state.revision===before||this.state.status.startsWith("PAUSED"))return this.state;
    }
  }
}

// Process-local negative cache only: neither this cache nor file metadata is
// execution authority. Existing atomically published chat/run-state JSON is
// still authoritative, and any changed, missing or unreadable record is checked.
// Include ctime, inode and device so same-size rewrites, restored mtime and
// atomic replacements cannot be mistaken for the old generation.
const inactiveWorkCache=new Map(),MAX_INACTIVE_WORK_CACHE=20000;
function workFileGeneration(st){
  if(!st.isFile()||st.nlink!==1n||typeof st.ctimeNs!=="bigint"||typeof st.mtimeNs!=="bigint")return null;
  return [st.dev,st.ino,st.size,st.mode,st.mtimeNs,st.ctimeNs].join(":");
}
function cacheInactiveWork(file,generation){
  if(generation===null)return;
  inactiveWorkCache.delete(file);
  inactiveWorkCache.set(file,generation);
  if(inactiveWorkCache.size>MAX_INACTIVE_WORK_CACHE)inactiveWorkCache.delete(inactiveWorkCache.keys().next().value);
}
function hasActiveUserWork({runtimeRoot="/app/runtime",chatRoot=path.join(runtimeRoot,"chat"),runRoot=path.join(runtimeRoot,"durable",path.dirname(require("../../orchestrator/commit-protocol.js").runStatePath("run_path_probe"))),excludeChatTurn=null}={}){
  for(const directory of [chatRoot,runRoot]){
    let names;try{names=fs.readdirSync(directory).filter(name=>name.endsWith(".json"));}catch(e){if(e.code==="ENOENT")continue;return true;}
    for(const name of names){
      const file=path.resolve(directory,name);
      let fd;
      try{
        const before=fs.lstatSync(file,{bigint:true});
        if(!before.isFile())return true;
        const generation=workFileGeneration(before);
        if(generation!==null&&inactiveWorkCache.get(file)===generation){
          // Keep the cache bounded without favoring already deleted history.
          cacheInactiveWork(file,generation);
          continue;
        }
        inactiveWorkCache.delete(file);
        fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
        const opened=fs.fstatSync(fd,{bigint:true});
        if(!opened.isFile()||opened.dev!==before.dev||opened.ino!==before.ino)return true;
        const value=JSON.parse(fs.readFileSync(fd,"utf8"));
        const after=fs.fstatSync(fd,{bigint:true}),published=fs.lstatSync(file,{bigint:true});
        const completeGeneration=workFileGeneration(opened);
        if(!published.isFile()||opened.dev!==published.dev||opened.ino!==published.ino||
           opened.size!==after.size||opened.mtimeNs!==after.mtimeNs||opened.ctimeNs!==after.ctimeNs||
           after.size!==published.size||after.mtimeNs!==published.mtimeNs||after.ctimeNs!==published.ctimeNs)return true;
        if(!value||typeof value!=="object"||Array.isArray(value)||(value.turns!=null&&!Array.isArray(value.turns)))return true;
        const activeJob=["RUNNING","QUEUED","RETRY_WAIT"].includes(value.job_status);
        const running=value.turns?.filter(turn=>turn.state==="running")||[];
        if(activeJob||running.some(turn=>!(directory===chatRoot&&excludeChatTurn&&value.id===excludeChatTurn.chat_id&&turn.id===excludeChatTurn.turn_id&&turn.teaching_coordinator===excludeChatTurn.work_item_id)))return true;
        // A running turn excluded for its own coordinator must never be cached
        // as inactive for a different caller. Only known historical records qualify.
        if(!running.length&&(Array.isArray(value.turns)||["DONE","CANCELLED","BLOCKED","FAILED"].includes(value.job_status))&&completeGeneration===generation)cacheInactiveWork(file,generation);
      }catch{return true;}
      finally{if(fd!==undefined)fs.closeSync(fd);}
    }
  }
  return false;
}

function createCoreReconciliationAdapter(aiCore){
  if(typeof aiCore?.readTeacherReceipt!=="function")return null;
  return async ({reservation,evidence_ref})=>{
    if(evidence_ref!=="ai-core:teacher:"+reservation.id)fail("TEACHING_PAID_RECONCILIATION_INVALID");
    const receipt=await aiCore.readTeacherReceipt(reservation.id);
    if(receipt?.state!=="SETTLED"||receipt.effect_id!==reservation.id||!Number.isSafeInteger(receipt.charge_units)||receipt.charge_units<0)fail("TEACHING_PAID_RECEIPT_UNRESOLVED");
    return {schema:"debugai.teaching-paid-reconciliation/v1",reservation_id:reservation.id,evidence_ref,receipt_id:receipt.receipt_digest,outcome:"CHARGED",cost_usd:receipt.charge_units/1e12};
  };
}
function createAutoTeachingProcessor({aiCore,runtimeRoot,teachingBudgets,tgserver,authorization=readTeachingAuthorization()}={}){
  if(typeof aiCore?.readTeacherCoverage!=="function")return null;
  return async need=>{
    // Only the digest is transmitted to the authenticated Core owner.
    // The teacher receives a pre-existing synthetic topic, never repository data.
    const coverage=validateAutoCoverage(need,await aiCore.readTeacherCoverage(need.need_digest));
    const projection={decision:coverage.decision,topic:coverage.topic,evidence_sha256:coverage.evidence_sha256,owner_id:coverage.owner_id,asset_refs:coverage.asset_refs};
    if(coverage.decision==="COVERED"){
      // Existing KB read-only search only. Search ranking/absence is not a
      // teacher admission or a verification grant.
      if(typeof tgserver?.search!=="function")return {status:"KB_COVERED_LOCAL_REUSE_REQUIRED",coverage:projection,external_dispatch:"NOT_REQUESTED"};
      const guidance=[];
      for(const id of coverage.asset_refs){
        const hits=await tgserver.search(id);
        let matched=null;
        for(const hit of Array.isArray(hits)?hits:[]){
          let value=hit?.message??hit;
          if(typeof value==="string"){try{value=JSON.parse(value);}catch{continue;}}
          if(value&&typeof value==="object"&&[value.knowledge_id,value.learning_asset_id,value.teaching_record_id,value.id].includes(id)){
            const safe=require("../runtime-evidence.js").scrub(value);
            const material=JSON.stringify(safe);
            if(material.length>0&&material.length<=16000){matched={asset_ref:id,payload:safe};break;}
          }
        }
        if(!matched)return {status:"KB_COVERED_LOCAL_REUSE_REQUIRED",coverage:projection,external_dispatch:"NOT_REQUESTED"};
        guidance.push(matched);
      }
      if(JSON.stringify(guidance).length>64000)fail("TEACHING_AUTO_GUIDANCE_TOO_LARGE");
      return {status:"KB_GUIDANCE_AVAILABLE",coverage:projection,guidance,external_dispatch:"NOT_REQUESTED"};
    }
    if(!authorization||!teachingBudgets)return {status:"TEACHER_AUTHORIZATION_REQUIRED",coverage:projection,external_dispatch:"NOT_REQUESTED"};
    const {runTeaching,testSyntheticCode}=require("./teaching.js");
    const {persistTeachingCandidate}=require("./teaching-kb-store.js");
    const coordinator=new TeachingCoordinator({root:path.join(runtimeRoot,"teaching-coordinator"),legacyRoot:runtimeRoot,...authorization,
      reconciliationAdapter:createCoreReconciliationAdapter(aiCore),
      activeWork:()=>hasActiveUserWork({runtimeRoot}),
      runTopic:({topic,autoNeed,deadlineAt,signal,resume,priorFeedback,onStage})=>runTeaching({aiCore,topic,deadlineAt,signal,resume,priorFeedback,onStage,maxTokensByModel:teachingBudgets,maxReviews:4,repairFormat:true,evidenceBound:true,studentFirst:true,
        sandbox:(code,{executionUnit})=>testSyntheticCode(code,{runtimeRoot,executionUnit}),
        persistKb:({topic,result})=>persistTeachingCandidate({runtimeRoot,tgserver,batchId:"auto_"+autoNeed.need_digest,chatId:null,topic,result})})});
    try{
      coordinator.initialize();await coordinator.reconcileOutstanding();
      const item=coordinator.admitAutoNeed(need,coverage);
      if(coordinator.nextItem(item.topic))await coordinator.step({topic:item.topic,autoCoverage:coverage});
      const live=coordinator.state.work_items[item.topic];
      const guidance=live.status==="TEACHING_COMPLETE"?(live.result?.stages||[]).filter(stage=>stage.state==="complete"&&stage.model==="deepseek"&&(/^teacher_lesson/.test(stage.phase)||/^teacher_review_/.test(stage.phase))).map(stage=>({phase:stage.phase,output:stage.output})):null;
      if(guidance&&JSON.stringify(guidance).length>64000)fail("TEACHING_AUTO_GUIDANCE_TOO_LARGE");
      return {status:live.status==="TEACHING_COMPLETE"?"TEACHER_RESULT_AVAILABLE":live.status,guidance,coordinator_status:coordinator.state.status,coverage:projection,work_item_id:live.id,attempts:live.attempts,
        result_digest:live.result?require("../../orchestrator/durable-contracts.js").contentHash(live.result):null,
        kb_record_id:live.result?.kb_record_id??null,verification:live.result?.verification??null,
        external_dispatch:live.attempts?"COORDINATOR_EVIDENCE_REQUIRED":"NOT_REQUESTED"};
    }finally{coordinator.release();}
  };
}
module.exports={SCHEMA,TeachingCoordinator,createCoreReconciliationAdapter,createAutoTeachingProcessor,validateAutoCoverage,discoverLegacyStatuses,hasActiveUserWork,validateState,resumePacket,readTeachingAuthorization};
