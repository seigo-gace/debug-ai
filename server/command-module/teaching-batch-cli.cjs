"use strict";

const path=require("node:path");
const {fetch}=require("undici");
const {createAiCoreAdapter}=require("../adapters/ai-core.js");
const {runTeaching,testSyntheticCode,canTeach,studentGate}=require("./teaching.js");
const {persistTeachingCandidate}=require("./teaching-kb-store.js");
const {readWeightManifest}=require("./teaching-weight-registry.js");
const {TeachingCoordinator,hasActiveUserWork,readTeachingAuthorization,createCoreReconciliationAdapter}=require("./teaching-coordinator.js");

const TEACHING_QWEN_MODEL="qwen35_teaching";
function fail(code){const error=new Error(code);error.code=code;throw error;}
function positiveNumber(value,code){const parsed=Number(value);if(!Number.isFinite(parsed)||parsed<=0)fail(code);return parsed;}

const root=process.argv[2];
if(!root||!path.isAbsolute(root)||process.argv.length!==3)fail("TEACHING_COORDINATOR_PATH_INVALID");
const authorization=readTeachingAuthorization();if(!authorization)fail("TEACHING_TOTAL_BUDGET_REQUIRED");
const {authorizedBudgetUsd,paidCallReserveUsd}=authorization;
if(path.basename(root)!=="teaching-coordinator")fail("TEACHING_COORDINATOR_PATH_INVALID");
const gates=JSON.parse(process.env.DEBUG_AI_COMMAND_MODEL_GATES||"{}");
const aiCore=createAiCoreAdapter({
  dispatchMode:"command_only",parallelTeaching:true,commandModelGates:gates,
  commandExternalQualification:process.env.DEBUG_AI_COMMAND_EXTERNAL_QUALIFICATION==="true",fetchImpl:fetch
});
if(!canTeach(aiCore))fail("TEACHING_DEEPSEEK_NOT_CONFIGURED");

const gate=studentGate(aiCore);
const budgets={qwen35:Math.min(1024,gates.qwen35?.max_output_tokens||1024),deepseek:Math.min(1024,gates.deepseek?.max_output_tokens||1024)};
if(gate===TEACHING_QWEN_MODEL)budgets[TEACHING_QWEN_MODEL]=Math.min(1024,gates[TEACHING_QWEN_MODEL]?.max_output_tokens||0);
if(!Number.isSafeInteger(budgets[gate])||budgets[gate]<1)fail("TEACHING_CONFIG_INVALID");

const tgserver=process.env.DEBUG_AI_TGSERVER_URL?require("../adapters/tgserver.js").createTgserverAdapter():null;
const coordinator=new TeachingCoordinator({
  root,legacyRoot:path.dirname(root),authorizedBudgetUsd,paidCallReserveUsd,reconciliationAdapter:createCoreReconciliationAdapter(aiCore),
  activeWork:()=>hasActiveUserWork({runtimeRoot:path.dirname(root)}),
  runTopic:({topic,deadlineAt,resume,priorFeedback,onStage})=>runTeaching({
    aiCore,topic,deadlineAt,resume,priorFeedback,onStage,maxTokensByModel:budgets,
    maxReviews:4,repairFormat:true,evidenceBound:true,studentFirst:true,
    sandbox:(code,{executionUnit})=>testSyntheticCode(code,{runtimeRoot:root,executionUnit}),
    persistKb:({topic:storedTopic,result})=>persistTeachingCandidate({runtimeRoot:path.dirname(root),tgserver,batchId:path.basename(root),chatId:null,topic:storedTopic,result})
  })
});

async function main(){
  try{coordinator.initialize();await coordinator.reconcileOutstanding();await coordinator.runUntilBlocked();}
  finally{coordinator.release();}
}
main().catch(error=>{process.stderr.write((/^[A-Z0-9_]{1,100}$/.test(error?.code||"")?error.code:"TEACHING_COORDINATOR_FAILED")+"\n");process.exitCode=1;});
