"use strict";

const crypto=require("node:crypto");
const {executionModelForRole}=require("../roles.js");
const {coderWeightBindingFromStatus}=require("../command-module/teaching-weight-registry.js");
const {createCommandModule,localTaskPacket,MODES,resolveDiagnosisRoles,selectResearchRoles}=require("../command-module/index.js");

const {scopedDevelopmentRequest,supportsReadOnlyGraph,supportsDevelopmentGraph,planningCapability,supportsPlanningGraph}=require("../command-module/work-graph.js");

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

// Public-asset discovery is a read-only semantic selection. Natural-language requests
// without explicit candidate paths receive an empty machine-owned scope; candidate
// tasks still fail closed unless the caller supplied concrete paths.
function compactAssetResearchInstruction(instruction,enabled){
  const text=String(instruction||"").trim();
  if(!enabled||!text||scopedDevelopmentRequest(text))return instruction;
  if(!/(?:asset|reuse|reusable|public implementation|open[- ]source|knowledge|research|資産|再利用|公開実装|OSS|調査|能力取得)/iu.test(text))return instruction;
  // Asset/research language may still surround a real implementation request (for example, "research ... then create and test a candidate"). Keep such requests on the full development-plan contract; the compact selection is only for genuinely read-only asset discovery.
  if(/(?:create|modify|implement|fix|apply|generate|build|write|edit|patch|test|生成|修正|実装|適用|変更|作成|構築|編集|テスト)\b/iu.test(text))return instruction;
  return JSON.stringify({task:text,paths:[]});
}

async function runServerObservation(serverCommand,spec,signal,deadlineAt){
  if(signal?.aborted)fail("CHAT_CANCELLED");
  const observation=value=>({evidence_id:spec.evidence_id,observation:clip(value)});
  try{
    const result=await serverCommand.execute({command_id:spec.command_id,arguments:spec.arguments});
    return observation(result);
  }catch(error){
    const id=typeof error?.request_id==="string"&&/^cmd_[0-9a-f]{24}$/.test(error.request_id)?error.request_id:null;
    const code=error?.code||"SERVER_COMMAND_FAILED";
    if(code==="SERVER_COMMAND_TIMEOUT"){
      // A timeout does not say whether the existing read-only request ran.
      // Recover the same ID once while the original deadline still permits
      // it; never enqueue a replacement observation.
      if(id&&typeof serverCommand.status==="function"&&!signal?.aborted&&
         (deadlineAt==null||Date.now()<deadlineAt)){
        try{
          const status=await serverCommand.status(id);
          if(status?.schema==="debugai.server-command-status/v1"&&status.id===id){
            if(status.state==="PASS"&&status.result&&typeof status.result==="object"&&!Array.isArray(status.result))
              return observation({...status.result,request_id:id});
            if(status.state==="FAIL")return observation({status:"FAIL",code:"SERVER_COMMAND_EXEC_FAILED",command_id:spec.command_id,request_id:id});
          }
        }catch{/* No new request and no invented terminal state. */}
      }
      return observation({status:"UNKNOWN",code,command_id:spec.command_id,...(id?{request_id:id}:{})});
    }
    return observation({status:"FAIL",code,command_id:spec.command_id,...(id?{request_id:id}:{})});
  }
}

async function collectBaselineEvidence(serverCommand,signal,deadlineAt,{parallel=false}={}){
  if(parallel){
    assertDevelopActive(signal,deadlineAt);
    const results=await Promise.all(BASELINE_COMMANDS.map(spec=>runServerObservation(serverCommand,spec,signal,deadlineAt)));
    assertDevelopActive(signal,deadlineAt);
    return results;
  }
  const out=[];
  for(const spec of BASELINE_COMMANDS){
    assertDevelopActive(signal,deadlineAt);
    out.push(await runServerObservation(serverCommand,spec,signal,deadlineAt));
    assertDevelopActive(signal,deadlineAt);
  }
  return out;
}

function formatDevelopAnswer({instruction,evidence,decision,mode,state,reason}){
  const lines=["## 開発作業モード（DQ-Orchestrator）","","**依頼:** "+instruction.trim(),"","### サーバー観測（読み取り専用・結果状態を含む）"];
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

async function runDevelopTurn({aiCore,serverCommand,instruction,commandMode="QWEN_ONLY",deadlineAt,signal,workflow=null,targetRepo=null,onAccepted=null,chatOrigin=null,collectHostEvidence=true,expectedRepositorySnapshotId=null,compactScopedDevelopment=false}){
  if(collectHostEvidence&&(!serverCommand||typeof serverCommand.execute!=="function"))fail("CHAT_DEVELOP_SERVER_UNAVAILABLE");
  if(typeof instruction!=="string"||!instruction.trim())fail("CHAT_INPUT_INVALID");
  if(!MODES.includes(commandMode))fail("CHAT_COMMAND_MODE_INVALID");
  const originalInstruction=instruction;
  const scopedInstruction=compactAssetResearchInstruction(instruction,compactScopedDevelopment&&aiCore.active_role_profile==="PERSONAL_DEVELOPMENT"&&Boolean(targetRepo));
  const evidence=collectHostEvidence?await collectBaselineEvidence(serverCommand,signal,deadlineAt,{parallel:aiCore.active_role_profile==="PERSONAL_DEVELOPMENT"}):[];
  const executionProfile=aiCore.active_role_profile==="PERSONAL_DEVELOPMENT"?"PERSONAL_DEVELOPMENT":"QWEN_CODER";
  const planner=aiCore.planning_model??"qwen35";
  const explicitPlanning=executionProfile==="PERSONAL_DEVELOPMENT"?planningCapability(originalInstruction):null;
  assertDevelopActive(signal,deadlineAt);
  if(executionProfile==="PERSONAL_DEVELOPMENT"&&targetRepo&&typeof workflow?.collectPlanningEvidence==="function"){
    evidence.push(...await workflow.collectPlanningEvidence({repo:targetRepo,request:originalInstruction,expectedRepositorySnapshotId}));
    assertDevelopActive(signal,deadlineAt);
  }
  const commandModule=targetRepo?{evaluate:workflow?.evaluateCommandModule}:createCommandModule({aiCore,standalone:true});
  if(typeof commandModule.evaluate!=="function"||(targetRepo&&typeof workflow?.startAnalysis!=="function"))fail("CHAT_DEVELOP_WORKFLOW_UNAVAILABLE");
  const packet=localTaskPacket({
    case_id:"chat_dev_"+crypto.randomBytes(8).toString("hex"),
    instruction:executionProfile==="PERSONAL_DEVELOPMENT"?scopedInstruction:originalInstruction.trim(),
    context:(explicitPlanning?`Explicit ${explicitPlanning} deliverable only. Do not execute implementation, tests or apply changes for this request. Preserve the caller task exactly; ${explicitPlanning==="design"?"provide requirements, architecture, responsibilities, interfaces/contracts, technology and asset reuse decisions, constraints and unresolved evidence":"provide work units, dependencies, reuse, concurrency, acceptance, verification and replanning conditions"}. Select only necessary read-only research (code_scout or researcher) and their semantic dependencies. Existing runtime constructs the execution graph, design/planning synthesis and independent local_reviewer review. Do not generate the execution graph or run future implementation work. The final deliverable is generated after research. Identify any genuinely unavailable prerequisite, never invent observations. `:"")+(targetRepo?(executionProfile==="PERSONAL_DEVELOPMENT"?"Master指定の対象Repo。repo_planning_scopeは既存の読取Toolによる事前観測で、全体調査ではない。既存Workflowが必要な役割とToolを実行する。未取得のソースは調査作業として選定し、取得不能な前提とは区別する。変更承認は別工程。":"Masterが対象Repoを明示した。既存Workflowの役割契約と必要な役割を選定する。診断実行と変更承認は区別する。"):"Masterは Contabo上のDebugAIへ開発作業を依頼している。対象Repo未指定のため計画候補のみ。"),
    evidence,
    data_class:"LOCAL_ONLY"
  });
  const evaluated=await commandModule.evaluate({
    packet,mode:commandMode,...(explicitPlanning&&targetRepo?{planningSelection:true}:compactScopedDevelopment&&executionProfile==="PERSONAL_DEVELOPMENT"&&targetRepo&&scopedDevelopmentRequest(scopedInstruction)?{developmentSelection:true}:{}),
    maxTokensByModel:planner==="qwen35"?{qwen35:1024,deepseek:512}:{[planner]:executionProfile==="PERSONAL_DEVELOPMENT"&&Number.isSafeInteger(aiCore.local_thinking_max_tokens)&&aiCore.local_thinking_max_tokens>0?aiCore.local_thinking_max_tokens:1024},
    deadlineAt,signal
  });
  assertDevelopActive(signal,deadlineAt);
  const planningWeight=evaluated.calls?.find(c=>c.model===planner&&c.status==="CANDIDATE_VALID")?.weight_identity??null;
  const decision=evaluated.selected_candidate||evaluated.calls?.find(c=>c.status==="CANDIDATE_VALID")?.output||null;
  if(decision&&["CANDIDATE_ONLY","AGREEMENT_CANDIDATE"].includes(evaluated.state)){
    let answer=formatDevelopAnswer({instruction,evidence,decision,mode:commandMode,state:evaluated.state,reason:evaluated.reason});
    if(explicitPlanning){
      if(!targetRepo||!evaluated.selected_candidate||!supportsPlanningGraph(evaluated.selected_candidate)){
        return {content:answer,model_id:"debugai-develop-lane",finish_reason:"stop",develop:{planning_weight_identity:planningWeight,command_mode:commandMode,state:"BLOCKED",reason:decision.disposition==="NEEDS_EVIDENCE"?"PERSONAL_DEVELOPMENT_EVIDENCE_PENDING":"PERSONAL_PLANNING_GRAPH_REQUIRED",planning_capability:explicitPlanning,candidate:decision,evidence_ids:evidence.map(e=>e.evidence_id)}};
      }
      const candidate=evaluated.selected_candidate;
      const accepted=await workflow.startAnalysis({repo:targetRepo,rawRequest:originalInstruction,executionProfile,localEvidence:evidence.map(value=>({kind:"chat_host_observation",value}))},{chatOrigin,commandMode,admissionSignal:signal,...(expectedRepositorySnapshotId?{expectedRepositorySnapshotId}:{}),researchRoles:candidate.model_selection.roles,commandPlan:{case_id:packet.case_id,planning_deadline_at:deadlineAt??null,candidate,planning_weight_identity:planningWeight,graph_execution:"READ_ONLY_V1"}});
      if(accepted?.schema!=="debugai.run-accepted/v1"||!accepted.run_id||!["RUNNING","ALREADY_RUNNING","ALREADY_ACCEPTED"].includes(accepted.state))fail("CHAT_DEVELOP_RUN_RECEIPT_INVALID");
      const meta={command_mode:commandMode,run_id:accepted.run_id,workflow_state:accepted.state,execution_profile:executionProfile,execution_stage:"READ_ONLY_GRAPH",planning_capability:explicitPlanning,planning_weight_identity:planningWeight};
      if(onAccepted)await onAccepted(meta);
      return {content:answer+"\n\nRead-only deliverable workflow accepted: "+accepted.run_id+". Independent evaluation is still required.",model_id:"debugai-develop-lane",finish_reason:"stop",develop:{...meta,state:evaluated.state,candidate,evidence_ids:evidence.map(e=>e.evidence_id)}};
    }
    let accepted=null;
    const generalGraph=executionProfile==="PERSONAL_DEVELOPMENT"&&supportsDevelopmentGraph(evaluated.selected_candidate);
    // Do not silently discard an explicit design/planning artifact by falling
    // into the older diagnosis lane when its compound graph is unsupported.
    const compound=evaluated.selected_candidate?.model_selection?.work_graph?.some(t=>["design","planning"].includes(t.kind));
    const diagnosisRoles=generalGraph||compound?null:resolveDiagnosisRoles(evaluated.selected_candidate);
    const researchRoles=selectResearchRoles(evaluated.selected_candidate,{executionProfile}),graphExecution=executionProfile==="PERSONAL_DEVELOPMENT"&&researchRoles&&supportsReadOnlyGraph(evaluated.selected_candidate),executionStage=generalGraph?"DEVELOPMENT_GRAPH":graphExecution?"READ_ONLY_GRAPH":researchRoles?.length===1&&researchRoles[0]==="local_reviewer"?"READ_ONLY_VERIFICATION":researchRoles?"READ_ONLY_RESEARCH":"DIAGNOSIS";
    if(targetRepo&&evaluated.selected_candidate&&(generalGraph||diagnosisRoles||researchRoles)){
      assertDevelopActive(signal,deadlineAt);
      // Query the authenticated owner only when the selected plan needs Coder.
      // Do not turn unavailable status into a claim of an unpromoted model.
      const executionRoles=generalGraph?evaluated.selected_candidate.model_selection.roles:diagnosisRoles||researchRoles;
      const expanded=diagnosisRoles&&JSON.stringify(diagnosisRoles)!==JSON.stringify(evaluated.selected_candidate.model_selection.roles);
      const needsCoder=executionRoles.some(role=>executionModelForRole(role,executionProfile)==="coder");
      let coderBinding;
      if(needsCoder){
        if(typeof aiCore.readWeightStatus!=="function")fail("CODER_WEIGHT_READBACK_UNAVAILABLE");
        coderBinding=coderWeightBindingFromStatus(await aiCore.readWeightStatus("coder",{signal}));
      }
      assertDevelopActive(signal,deadlineAt);
      accepted=await workflow.startAnalysis({repo:targetRepo,rawRequest:originalInstruction,executionProfile,localEvidence:evidence.map(value=>({kind:"chat_host_observation",value}))},{chatOrigin,commandMode,admissionSignal:signal,...(expectedRepositorySnapshotId?{expectedRepositorySnapshotId}:{}),commandPlan:{case_id:packet.case_id,planning_deadline_at:deadlineAt??null,candidate:evaluated.selected_candidate,planning_weight_identity:planningWeight,...(generalGraph?{graph_execution:"DEVELOPMENT_V1"}:graphExecution?{graph_execution:"READ_ONLY_V1"}:{}),...(expanded?{resolved_roles:diagnosisRoles}:{}),...(needsCoder?{coder_weight_binding:coderBinding}:{})},...(researchRoles?{researchRoles}:{})});
      if(accepted?.schema!=="debugai.run-accepted/v1"||typeof accepted.run_id!=="string"||!accepted.run_id||!["RUNNING","ALREADY_RUNNING","ALREADY_ACCEPTED"].includes(accepted.state))fail("CHAT_DEVELOP_RUN_RECEIPT_INVALID");
      const meta={command_mode:commandMode,run_id:accepted.run_id,workflow_state:accepted.state,execution_profile:executionProfile,execution_stage:executionStage,planning_weight_identity:planningWeight};
      if(onAccepted)await onAccepted(meta);
      if(expanded)answer+="\n\n必須依存役割を補完: "+diagnosisRoles.join(", ")+"。候補生成と独立検証・適用承認は分離します。";
      answer+="\n\n既存Workflowの"+(executionStage==="DEVELOPMENT_GRAPH"?"一般開発グラフ受付: ":executionStage==="READ_ONLY_GRAPH"?"依存グラフ調査受付: ":executionStage==="READ_ONLY_VERIFICATION"?"読み取り検証受付: ":researchRoles?"読み取り調査受付: ":"診断受付: ")+accepted.run_id+" / "+accepted.state+"。元の依頼の完了ではありません。変更は既存承認経路で扱います。";
    }else if(targetRepo){
      if(executionProfile==="PERSONAL_DEVELOPMENT"&&decision.disposition==="NEEDS_EVIDENCE"){
        answer+="\n\n既存の証拠収集能力を考慮した再計画後も、実行前提が未解決です。Run未発行。";
        return {content:answer,model_id:"debugai-develop-lane",finish_reason:"stop",develop:{planning_weight_identity:planningWeight,command_mode:commandMode,state:"BLOCKED",reason:"PERSONAL_DEVELOPMENT_EVIDENCE_PENDING",evidence_ids:evidence.map(e=>e.evidence_id),candidate:decision}};
      }
      if(executionProfile==="PERSONAL_DEVELOPMENT"&&decision.disposition==="PLAN"&&decision.model_selection.roles.length){
        answer+="\n\n選択役割の実行入口が未接続です。Run未発行。";
        return {content:answer,model_id:"debugai-develop-lane",finish_reason:"stop",develop:{planning_weight_identity:planningWeight,command_mode:commandMode,state:"BLOCKED",reason:"PERSONAL_DEVELOPMENT_EXECUTION_ROUTE_UNSUPPORTED",evidence_ids:evidence.map(e=>e.evidence_id),candidate:decision}};
      }
      answer+="\n\n選択された役割構成に対応する実行入口は未接続です。今回は計画候補のみで、代替の全役割実行はしていません。";
    }
    return {content:answer,model_id:"debugai-develop-lane",finish_reason:"stop",develop:{planning_weight_identity:planningWeight,command_mode:commandMode,state:evaluated.state,reason:evaluated.reason||null,evidence_ids:evidence.map(e=>e.evidence_id),...(accepted?{run_id:accepted.run_id,workflow_state:accepted.state,execution_profile:executionProfile,execution_stage:executionStage}:{})}};
  }
  if(executionProfile==="PERSONAL_DEVELOPMENT"&&targetRepo){
    // A free-text fallback cannot admit a durable workflow. Preserve the real
    // failure and bounded validator diagnostics instead of generating a plan-only answer.
    const validation_diagnostics=(evaluated.calls||[]).filter(c=>c.validation_field||c.completion_kind).map(c=>({model:c.model,error_code:c.error_code,...(c.validation_field?{field:c.validation_field,type:c.validation_type}:{}),...(c.completion_kind?{completion_kind:c.completion_kind,prompt_tokens:c.telemetry?.prompt_tokens??null,completion_tokens:c.telemetry?.completion_tokens??null}:{})}));
    return {content:"開発計画の構造化出力が受理されませんでした。実行未開始: "+String(evaluated.reason||evaluated.state),model_id:"debugai-develop-lane",finish_reason:"stop",develop:{planning_weight_identity:planningWeight,command_mode:commandMode,state:evaluated.state,reason:evaluated.reason||null,evidence_ids:evidence.map(e=>e.evidence_id),validation_diagnostics}};
  }
  const observation=evidence.map(item=>"["+item.evidence_id+"]\n"+item.observation).join("\n\n");
  const messages=[{role:"user",content:"以下はContaboホストの読み取り専用観測と未確定状態です。\n\n"+observation+"\n\nMasterの依頼:\n"+instruction.trim()+"\n\n観測を根拠に、次に実行すべき具体的な調査・変更手順を日本語で提案してください。未実行の作業を完了扱いにしないでください。"}];
  assertDevelopActive(signal,deadlineAt);
  const chatted=await aiCore.callChatModel({messages,maxTokens:1024,deadlineAt,signal,chatMode:"develop"});
  assertDevelopActive(signal,deadlineAt);
  const prefix="## 開発作業モード（Contabo・サーバー観測）\n\n### 読み取り要求・結果状態\n"+evidence.map(e=>"- "+e.evidence_id).join("\n")+"\n\n";
  return {content:prefix+chatted.content,model_id:chatted.model_id,finish_reason:chatted.finish_reason,weight_identity:chatted.weight_identity??null,develop:{planning_weight_identity:planningWeight,command_mode:commandMode,state:evaluated.state,reason:evaluated.reason||"CHAT_DEVELOP_PLAN_FALLBACK",evidence_ids:evidence.map(e=>e.evidence_id)}};
}

module.exports={runDevelopTurn,collectBaselineEvidence,BASELINE_COMMANDS,compactAssetResearchInstruction};
