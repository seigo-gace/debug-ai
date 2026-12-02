"use strict";

const crypto=require("node:crypto");
const {executionModelForRole}=require("../roles.js");
const {coderWeightBindingFromStatus}=require("../command-module/teaching-weight-registry.js");
const {createCommandModule,localTaskPacket,MODES,resolveDiagnosisRoles,selectResearchRoles}=require("../command-module/index.js");

const BASELINE_COMMANDS=Object.freeze([
  {evidence_id:"host_health",command_id:"service.debug_ai_health",arguments:[]},
  {evidence_id:"host_runtime",command_id:"service.debug_ai_state",arguments:[]},
  {evidence_id:"host_pwd",command_id:"project.pwd",arguments:[]},
  {evidence_id:"host_inventory",command_id:"system.projects_inventory",arguments:["0"]}
]);

function clip(value,max=3500){
  const raw=typeof value==="string"?value:JSON.stringify(value);
  return raw.length>max?raw.slice(0,max)+"\n…(truncated)":raw;
}
function fail(code){const e=new Error(code);e.code=code;throw e;}
function assertDevelopActive(signal,deadlineAt){
  if(signal?.aborted)fail("CHAT_CANCELLED");
  if(deadlineAt!=null&&(!Number.isSafeInteger(deadlineAt)||Date.now()>=deadlineAt))fail("CHAT_DEADLINE_EXPIRED");
}

async function runServerObservation(serverCommand,spec,signal){
  if(signal?.aborted)fail("CHAT_CANCELLED");
  try{
    const result=await serverCommand.execute({command_id:spec.command_id,arguments:spec.arguments});
    return {evidence_id:spec.evidence_id,observation:clip(result)};
  }catch(error){
    return {evidence_id:spec.evidence_id,observation:clip({status:"FAIL",code:error?.code||"SERVER_COMMAND_FAILED",command_id:spec.command_id})};
  }
}

async function collectBaselineEvidence(serverCommand,signal,deadlineAt){
  const out=[];
  for(const spec of BASELINE_COMMANDS){
    assertDevelopActive(signal,deadlineAt);
    out.push(await runServerObservation(serverCommand,spec,signal));
    assertDevelopActive(signal,deadlineAt);
  }
  return out;
}

function formatDevelopAnswer({instruction,evidence,decision,mode,state,reason}){
  const lines=["## 開発作業モード（DQ-Orchestrator）","","**依頼:** "+instruction.trim(),"","### サーバー観測（読み取り専用・実行済み）"];
  for(const item of evidence)lines.push("- **"+item.evidence_id+"**", "```",item.observation,"```","");
  lines.push("### 計画候補（mode="+mode+", state="+state+(reason?(", "+reason):"")+")");
  if(!decision){
    lines.push("","計画候補を生成できませんでした。エラー内容を確認し、依頼を具体化して再送してください。");
    return lines.join("\n");
  }
  lines.push("","**判断:** "+decision.disposition,"","**想定結果:** "+decision.expected_decision,"","**作業手順:**");
  for(const step of decision.action_plan)lines.push("- "+step);
  lines.push("","**ツール方針:** "+decision.tool_selection,"","**検証:** "+decision.verification,"","**完了条件:** "+decision.completion_criteria);
  if(decision.unknowns?.length)lines.push("","**未確定:**",...decision.unknowns.map(x=>"- "+x));
  lines.push("","---","計画候補と実行結果は区別します。変更は既存の承認経路で扱います。");
  return lines.join("\n");
}

async function runDevelopTurn({aiCore,serverCommand,instruction,commandMode="QWEN_ONLY",deadlineAt,signal,workflow=null,targetRepo=null,onAccepted=null,chatOrigin=null}){
  if(!serverCommand||typeof serverCommand.execute!=="function")fail("CHAT_DEVELOP_SERVER_UNAVAILABLE");
  if(typeof instruction!=="string"||!instruction.trim())fail("CHAT_INPUT_INVALID");
  if(!MODES.includes(commandMode))fail("CHAT_COMMAND_MODE_INVALID");
  const evidence=await collectBaselineEvidence(serverCommand,signal,deadlineAt);
  assertDevelopActive(signal,deadlineAt);
  const commandModule=targetRepo?{evaluate:workflow?.evaluateCommandModule}:createCommandModule({aiCore,standalone:true});
  if(typeof commandModule.evaluate!=="function"||(targetRepo&&typeof workflow?.startAnalysis!=="function"))fail("CHAT_DEVELOP_WORKFLOW_UNAVAILABLE");
  const packet=localTaskPacket({
    case_id:"chat_dev_"+crypto.randomBytes(8).toString("hex"),
    instruction:instruction.trim(),
    context:targetRepo?"Masterが対象Repoを明示した。既存Workflowの役割契約と必要な役割を選定する。診断実行と変更承認は区別する。":"Masterは Contabo上のDebugAIへ開発作業を依頼している。対象Repo未指定のため計画候補のみ。",
    evidence,
    data_class:"LOCAL_ONLY"
  });
  const evaluated=await commandModule.evaluate({
    packet,mode:commandMode,
    maxTokensByModel:{qwen35:1024,deepseek:512},
    deadlineAt,signal
  });
  assertDevelopActive(signal,deadlineAt);
  const planningWeight=evaluated.calls?.find(c=>c.model==="qwen35"&&c.status==="CANDIDATE_VALID")?.weight_identity??null;
  const decision=evaluated.selected_candidate||evaluated.calls?.find(c=>c.status==="CANDIDATE_VALID")?.output||null;
  if(decision&&["CANDIDATE_ONLY","AGREEMENT_CANDIDATE"].includes(evaluated.state)){
    let answer=formatDevelopAnswer({instruction,evidence,decision,mode:commandMode,state:evaluated.state,reason:evaluated.reason});
    let accepted=null;
    const diagnosisRoles=resolveDiagnosisRoles(evaluated.selected_candidate);
    const researchRoles=selectResearchRoles(evaluated.selected_candidate),executionStage=researchRoles?.includes("local_reviewer")?"READ_ONLY_VERIFICATION":researchRoles?"READ_ONLY_RESEARCH":"DIAGNOSIS";
    if(targetRepo&&evaluated.selected_candidate&&(diagnosisRoles||researchRoles)){
      assertDevelopActive(signal,deadlineAt);
      // Query the authenticated owner only when the selected plan needs Coder.
      // Do not turn unavailable status into a claim of an unpromoted model.
      const executionRoles=diagnosisRoles||researchRoles;
      const expanded=diagnosisRoles&&JSON.stringify(diagnosisRoles)!==JSON.stringify(evaluated.selected_candidate.model_selection.roles);
      const needsCoder=executionRoles.some(role=>executionModelForRole(role,"QWEN_CODER")==="coder");
      let coderBinding;
      if(needsCoder){
        if(typeof aiCore.readWeightStatus!=="function")fail("CODER_WEIGHT_READBACK_UNAVAILABLE");
        coderBinding=coderWeightBindingFromStatus(await aiCore.readWeightStatus("coder",{signal}));
      }
      assertDevelopActive(signal,deadlineAt);
      accepted=await workflow.startAnalysis({repo:targetRepo,rawRequest:instruction,executionProfile:"QWEN_CODER",localEvidence:evidence.map(value=>({kind:"chat_host_observation",value}))},{chatOrigin,commandMode,admissionSignal:signal,commandPlan:{case_id:packet.case_id,planning_deadline_at:deadlineAt??null,candidate:evaluated.selected_candidate,planning_weight_identity:planningWeight,...(expanded?{resolved_roles:diagnosisRoles}:{}),...(needsCoder?{coder_weight_binding:coderBinding}:{})},...(researchRoles?{researchRoles}:{})});
      if(accepted?.schema!=="debugai.run-accepted/v1"||typeof accepted.run_id!=="string"||!accepted.run_id||!["RUNNING","ALREADY_RUNNING","ALREADY_ACCEPTED"].includes(accepted.state))fail("CHAT_DEVELOP_RUN_RECEIPT_INVALID");
      const meta={command_mode:commandMode,run_id:accepted.run_id,workflow_state:accepted.state,execution_profile:"QWEN_CODER",execution_stage:executionStage,planning_weight_identity:planningWeight};
      if(onAccepted)await onAccepted(meta);
      if(expanded)answer+="\n\n必須依存役割を補完: "+diagnosisRoles.join(", ")+"。候補生成と独立検証・適用承認は分離します。";
      answer+="\n\n既存Workflowの"+(executionStage==="READ_ONLY_VERIFICATION"?"読み取り検証受付: ":researchRoles?"読み取り調査受付: ":"診断受付: ")+accepted.run_id+" / "+accepted.state+"。元の依頼の完了ではありません。変更は既存承認経路で扱います。";
    }else if(targetRepo){
      answer+="\n\n選択された役割構成に対応する実行入口は未接続です。今回は計画候補のみで、代替の全役割実行はしていません。";
    }
    return {content:answer,model_id:"debugai-develop-lane",finish_reason:"stop",develop:{planning_weight_identity:planningWeight,command_mode:commandMode,state:evaluated.state,reason:evaluated.reason||null,evidence_ids:evidence.map(e=>e.evidence_id),...(accepted?{run_id:accepted.run_id,workflow_state:accepted.state,execution_profile:"QWEN_CODER",execution_stage:executionStage}:{})}};
  }
  const observation=evidence.map(item=>"["+item.evidence_id+"]\n"+item.observation).join("\n\n");
  const messages=[{role:"user",content:"以下はContaboホストから取得した読み取り専用観測です。\n\n"+observation+"\n\nMasterの依頼:\n"+instruction.trim()+"\n\n観測を根拠に、次に実行すべき具体的な調査・変更手順を日本語で提案してください。未実行の作業を完了扱いにしないでください。"}];
  assertDevelopActive(signal,deadlineAt);
  const chatted=await aiCore.callChatModel({messages,maxTokens:1024,deadlineAt,signal,chatMode:"develop"});
  assertDevelopActive(signal,deadlineAt);
  const prefix="## 開発作業モード（Contabo・サーバー観測済み）\n\n### 読み取り実行済み\n"+evidence.map(e=>"- "+e.evidence_id).join("\n")+"\n\n";
  return {content:prefix+chatted.content,model_id:chatted.model_id,finish_reason:chatted.finish_reason,weight_identity:chatted.weight_identity??null,develop:{planning_weight_identity:planningWeight,command_mode:commandMode,state:evaluated.state,reason:evaluated.reason||"CHAT_DEVELOP_PLAN_FALLBACK",evidence_ids:evidence.map(e=>e.evidence_id)}};
}

module.exports={runDevelopTurn,collectBaselineEvidence,BASELINE_COMMANDS};
