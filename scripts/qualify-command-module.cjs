#!/usr/bin/env node
"use strict";

// Explicit one-case standalone qualification of the existing command module.
// Evaluation reads only prompts; training projects only audited observations.
// Reference labels never enter a model request. Does not run real-debug suites, start a server,
// mutate source, train weights, or publish raw model reasoning.
const fs=require("node:fs");
const {createHash}=require("node:crypto");
const {createAiCoreAdapter}=require("../server/adapters/ai-core.js");
const {createCommandModule,localTaskPacket,qualificationPacket,trainingPacket,teacherTrainingCandidate,MODES}=require("../server/command-module/index.js");
function integer(value,label){
  const n=Number(value);if(!Number.isSafeInteger(n)||n<1)throw new Error(label);return n;
}
async function main(){
  const args=process.argv.slice(2),training=args[0]==="--training",personal=args[0]==="--personal",local=args[0]==="--local"||personal;
  if(training||local)args.shift();
  const planningDeliverable=personal&&args[0]==="--deliverable";
  if(planningDeliverable)args.shift();
  const revisionFile=planningDeliverable&&args[0]==="--revision-file"?(args.shift(),args.shift()):null;
  if(revisionFile===undefined)throw new Error("COMMAND_REVISION_FILE_REQUIRED");
  const [file,id,mode,qwenBudget,deepseekBudget,wallMs,...extra]=args;
  if(!file||!id||!MODES.includes(mode)||extra.length||!wallMs)throw new Error("USAGE: qualify-command-module.cjs [--training|--local|--personal [--deliverable [--revision-file <feedback.json>]]] <input.jsonl> <case-id> <mode> <qwen-max-tokens-or-0> <deepseek-max-tokens-or-0> <deadline-ms>");
  const raw=fs.readFileSync(file),sourceRecords=raw.toString("utf8").split(/\r?\n/).filter(x=>x.trim()).map(line=>JSON.parse(line));
  const records=sourceRecords.map(local?localTaskPacket:training?trainingPacket:qualificationPacket);
  if(new Set(records.map(x=>x.case_id)).size!==records.length)throw new Error("COMMAND_CASE_ID_DUPLICATE");
  const packet=records.find(x=>x.case_id===id);if(!packet)throw new Error("COMMAND_CASE_NOT_FOUND");
  const externalFlag=process.env.DEBUG_AI_COMMAND_EXTERNAL_QUALIFICATION||"false";
  if(!["true","false"].includes(externalFlag))throw new Error("COMMAND_EXTERNAL_FLAG_INVALID");
  const commandExternalQualification=!local&&externalFlag==="true";
  if(local&&(mode==="DEEPSEEK_ONLY"||mode==="COOPERATIVE")){const error=new Error("COMMAND_LOCAL_EXTERNAL_NOT_ADMITTED");error.code="COMMAND_LOCAL_EXTERNAL_NOT_ADMITTED";throw error;}
  const maxTokensByModel={};
  if(personal&&(mode!=="QWEN_ONLY"||deepseekBudget!=="0"||externalFlag!=="false"))throw Object.assign(Error("COMMAND_PERSONAL_LOCAL_ONLY"),{code:"COMMAND_PERSONAL_LOCAL_ONLY"});
  if(qwenBudget!=="0")maxTokensByModel[personal?require("../server/roles.js").PERSONAL_PLANNER:"qwen35"]=integer(qwenBudget,"QWEN_BUDGET_INVALID");
  if(deepseekBudget!=="0")maxTokensByModel.deepseek=integer(deepseekBudget,"DEEPSEEK_BUDGET_INVALID");
  const revisionRaw=revisionFile?fs.readFileSync(revisionFile):null;
  const planningRevision=revisionRaw?JSON.parse(revisionRaw.toString("utf8")):null;
  if(revisionRaw&&(!planningRevision||typeof planningRevision!=="object"||Array.isArray(planningRevision)))throw new Error("COMMAND_REVISION_FILE_INVALID");
  const aiCore=personal?require("../server/control/local-reviewer-benchmark.js").createPersonalReviewerBenchmarkAdapter():createAiCoreAdapter({
    dispatchMode:"command_only",
    commandModelGates:JSON.parse(process.env.DEBUG_AI_COMMAND_MODEL_GATES||"{}"),
    commandExternalQualification
  });
  const commandModule=createCommandModule({aiCore,allowExternalQualification:commandExternalQualification,standalone:!personal});
  const result=await commandModule.evaluate({packet,mode,maxTokensByModel,planningDeliverable,planningRevision,deadlineAt:Date.now()+integer(wallMs,"COMMAND_WALL_BUDGET_INVALID")});
  const teacherCandidate=training&&mode==="DEEPSEEK_ONLY"&&result.state==="CANDIDATE_ONLY"?
    {teacher_training_candidate:teacherTrainingCandidate(sourceRecords[records.indexOf(packet)],result)}:{};
  console.log(JSON.stringify({prompt_file_sha256:createHash("sha256").update(raw).digest("hex"),input_split:personal?"PERSONAL_LOCAL_TASK":local?"LOCAL_TASK":training?"TRAINING_CANDIDATE":"HELDOUT_PROMPT_ONLY",...result,...(revisionRaw?{revision_file_sha256:createHash("sha256").update(revisionRaw).digest("hex")}:{}) ,...teacherCandidate}));
  if(result.state==="BLOCKED"||result.state==="REVIEW_REQUIRED")process.exitCode=2;
}
main().catch(error=>{console.error(JSON.stringify({status:"BLOCKED",error_code:/^[A-Z0-9_]{1,100}$/.test(error?.code||"")?error.code:"COMMAND_QUALIFICATION_INPUT_OR_CONFIG_ERROR"}));process.exitCode=1;});
