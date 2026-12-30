"use strict";
const {contentHash}=require("../../orchestrator/durable-contracts.js");
const {runStatePath,manifestPath}=require("../../orchestrator/commit-protocol.js");
const {effectRecordPath,toolResultPath}=require("./durable-tool-effects.js");

const {loadDurableAnalysisInput}=require("./durable-workflow-input.js");
const {loadDurableWorkflowStage}=require("./durable-workflow-stage.js");
// A terminal analysis is not necessarily a terminal development operation.
function personalContinuationArchiveHold(authority,{state,manifest}){
  const refs=manifest.workflow_input_refs||{};
  // A blocked development graph with pending reconciliation is still a
  // recoverable product state. Keep its immutable graph result and recovery
  // inputs in RunAuthority until the existing recovery contract can inspect
  // them; archiving first makes the recovery contract reject the same Run.
  if(state.job_status==="BLOCKED"&&refs.development_graph_result){
    const graph=loadDurableWorkflowStage({authority,recordPath:refs.development_graph_result,expectedKey:"development_graph_result"});
    if(graph.record.run_id===state.run_id&&graph.payload.pending_reconciliation===true&&graph.payload.patch_applied===false)
      return "GRAPH_RECONCILIATION_PENDING";
  }
  if(state.job_status!=="DONE"||manifest.policy_refs?.archive_receipt_ref)return null;
  if(!refs.analysis_input)return null;
  const raw=authority.readDurableRecord(refs.analysis_input);
  if(raw?.payload?.execution_profile!=="PERSONAL_DEVELOPMENT")return null;
  const input=loadDurableAnalysisInput({authority,recordPath:refs.analysis_input});
  if(input.record.run_id!==state.run_id)throw new Error("ARCHIVE_PERSONAL_INPUT_RUN_MISMATCH");
  if(!input.payload.chat_origin||input.payload.research_roles)return null;
  if(!refs.chat_final_analysis)return "PERSONAL_FINAL_ANALYSIS_PENDING";
  const final=loadDurableWorkflowStage({authority,recordPath:refs.chat_final_analysis,expectedKey:"chat_final_analysis"});
  if(final.record.run_id!==state.run_id||final.payload.input_digest!==input.record.payload_digest)throw new Error("ARCHIVE_PERSONAL_FINAL_BINDING_MISMATCH");
  const analysis=final.payload.analysis;
  if(analysis?.state==="AWAITING_EXTERNAL_HYPOTHESIS_REVIEW"&&analysis.external_hypothesis_review==null&&analysis.local_hypothesis_review==null)return "PERSONAL_LOCAL_REVIEW_PENDING";
  if(analysis?.state==="HYPOTHESIS_APPROVED"&&input.payload.command_plan?.candidate?.model_selection?.roles?.includes("patch_engineer")&&!refs.chat_patch_result)return "PERSONAL_PATCH_CONTINUATION_PENDING";
  return null;
}

const ARCHIVABLE_TERMINAL_STATUSES=new Set(["DONE","BLOCKED","FAILED"]);
const ARCHIVE_RECEIPT_SCHEMA="debugai.durable-archive-receipt/v1";
function safeId(value,label){const v=String(value||"");if(!/^[A-Za-z0-9._-]{1,200}$/.test(v))throw new Error(`${label}_INVALID`);return v;}
function archiveReceiptPath(runId){return `durable/archive-receipt/${safeId(runId,"RUN_ID")}.json`;}
function recordKey(path,record){return `${path}:${contentHash(record)}`;}
function collectEffectIds(record,set){if(!record||typeof record!=="object")return;for(const key of ["effect_refs","effect_record_refs","completed_effect_identities"]){for(const value of Array.isArray(record[key])?record[key]:[]){const text=String(value||"");if(!text)continue;const match=text.match(/(?:^|\/)(eff_[A-Za-z0-9._-]+)(?:\.json)?$/);set.add(match?match[1]:text);}}}
function collectTerminalArchiveRecords({authority,runId}={}){
  if(!authority?.durableEnabled?.())throw new Error("DURABLE_RUN_AUTHORITY_REQUIRED");
  const {state,manifest}=authority.loadDurable(runId);if(!ARCHIVABLE_TERMINAL_STATUSES.has(state.job_status))throw new Error(`RUN_NOT_ARCHIVABLE:${state.job_status}`);
  const hold=personalContinuationArchiveHold(authority,{state,manifest});if(hold)throw new Error(`RUN_NOT_ARCHIVABLE:${hold}`);
  const records=[],seenPaths=new Set(),effectIds=new Set();
  function add(path,record){if(typeof path!=="string"||!path||seenPaths.has(path))return;seenPaths.add(path);records.push({path,record});collectEffectIds(record,effectIds);}
  if(typeof authority.listDurableRunRecords==="function")for(const item of authority.listDurableRunRecords(runId))add(item.path,item.record);
  add(runStatePath(runId),state);add(manifestPath(manifest.manifest_id),manifest);
  for(const recordPath of Object.values(manifest.workflow_input_refs||{})){if(typeof recordPath!=="string"||!recordPath)continue;add(recordPath,authority.readDurableRecord(recordPath));}
  for(const ref of Object.values(manifest.role_execution_refs||{})){
    for(const key of ["latest_checkpoint_ref","final_role_result_ref"]){const recordPath=ref?.[key];if(typeof recordPath!=="string"||!recordPath)continue;const record=authority.readDurableRecord(recordPath);add(recordPath,record);for(const workPath of Object.values(record?.work_result_refs||{})){if(typeof workPath!=="string"||!workPath)continue;add(workPath,authority.readDurableRecord(workPath));}}
  }
  for(const effectId of [...effectIds].sort()){
    const ePath=effectRecordPath(effectId),tPath=toolResultPath(effectId);const effect=authority.readDurableRecord(ePath,{allowMissing:true});if(effect)add(ePath,effect);const result=authority.readDurableRecord(tPath,{allowMissing:true});if(result)add(tPath,result);
  }
  records.sort((a,b)=>a.path.localeCompare(b.path));
  const digest=contentHash({run_id:runId,records:records.map(item=>({path:item.path,digest:contentHash(item.record)}))});
  return{run_id:runId,state,manifest,records,digest};
}
async function archiveTerminalRun({authority,tgserver,runId,now=Date.now()}={}){
  if(!tgserver||typeof tgserver.log!=="function")throw new Error("TGSERVER_ADAPTER_REQUIRED");if(!Number.isFinite(now))throw new Error("ARCHIVE_TIME_INVALID");
  const bundle=collectTerminalArchiveRecords({authority,runId});const accepted=[];
  // Archival must await durable TGserver admission, never treat a queued async log as a receipt.
  const archiveLog=typeof tgserver.archiveLog==="function"?event=>tgserver.archiveLog(event):event=>tgserver.log(event);
  for(const item of bundle.records){const out=await archiveLog({run_id:runId,severity:"info",kind:"durable_archive_record",archive_schema:"debugai.durable-run-archive/v1",archive_digest:bundle.digest,source_generation:bundle.state.generation,record_path:item.path,record_digest:contentHash(item.record),record:item.record});if(!out||!["accepted","duplicate"].includes(out.status))throw new Error(`TGSERVER_ARCHIVE_REJECTED:${item.path}`);accepted.push({path:item.path,status:out.status});}
  const complete=await archiveLog({run_id:runId,severity:"info",kind:"durable_archive_complete",archive_schema:"debugai.durable-run-archive/v1",archive_digest:bundle.digest,source_generation:bundle.state.generation,source_execution_epoch:bundle.state.execution_epoch,source_manifest_id:bundle.manifest.manifest_id,record_count:bundle.records.length,job_status:bundle.state.job_status,finished_at:bundle.manifest.job.finished_at||null});if(!complete||!["accepted","duplicate"].includes(complete.status))throw new Error("TGSERVER_ARCHIVE_COMPLETE_REJECTED");
  const receipt={schema:ARCHIVE_RECEIPT_SCHEMA,run_id:runId,archive_digest:bundle.digest,record_count:bundle.records.length,tgserver_status:complete.status,source_generation:bundle.state.generation,source_execution_epoch:bundle.state.execution_epoch,source_manifest_id:bundle.manifest.manifest_id,expected_post_archive_generation:bundle.state.generation+1,archived_at:now,eligible_for_local_gc_at:now+72*3600e3,record_index:accepted.map(x=>x.path)};const path=archiveReceiptPath(runId);
  const committed=await authority.commitDurable({runId,expectedGeneration:bundle.state.generation,manifestPatch:{policy_refs:{archive_receipt_ref:path,archive_digest:bundle.digest,archive_completed_at:now,archive_source_generation:bundle.state.generation}},immutableRecords:[{path,record:receipt}]});if(committed?.state?.generation!==receipt.expected_post_archive_generation)throw new Error("ARCHIVE_RECEIPT_GENERATION_MISMATCH");
  return{receipt,path,committed};
}
module.exports={ARCHIVABLE_TERMINAL_STATUSES,ARCHIVE_RECEIPT_SCHEMA,archiveReceiptPath,collectTerminalArchiveRecords,archiveTerminalRun,recordKey,personalContinuationArchiveHold};
