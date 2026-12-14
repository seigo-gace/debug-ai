"use strict";
// Generic isolated real-model measurement of a saved Researcher CONTEXT_LIMIT continuation.
// Never modifies the original Run or calls source acquisition tools.
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict"),crypto=require("node:crypto");
const {decodeEnvelope}=require("../orchestrator/durable-primitives.js");
const {contentHash,stableStringify}=require("../orchestrator/durable-contracts.js");
const {loadDurableWorkflowStage}=require("../server/control/durable-workflow-stage.js");
const {loadDurableAnalysisInput,assertExecutionRouteBinding}=require("../server/control/durable-workflow-input.js");
const {assertCheckpointIntegrity}=require("../orchestrator/role-checkpoint.js");
const {assertConsumable}=require("../orchestrator/role-result.js");
const {assertToolResultIntegrity}=require("../server/control/read-only-tool-runtime.js");
const {collectEvidenceIds,mergeEvidenceIds}=require("../server/control/tool-loop.js");
const {validateEvidenceRecords,mergeBaseEvidenceWithRecords}=require("../server/control/role-work-item-evidence.js");
const {evidencePromptView,canonicalToolEvidence,dapHintProtocol}=require("../server/workflow.js");
const {makeResearcherContinuationInvoke}=require("../server/control/role-work-item/adapters/researcher-work-item-adapter.js");
const {getRoleModule}=require("../server/role-modules/index.js");
const {personalRoleModelForPlan,executionModelForRole}=require("../server/roles.js");
function find(dir,name){const found=[];for(const e of fs.readdirSync(dir,{withFileTypes:true})){const p=path.join(dir,e.name);if(e.isSymbolicLink())continue;if(e.isDirectory())found.push(...find(p,name));else if(e.name===name)found.push(p);}return found;}
function researcherSystem(hintProtocol){
  return ["Researcher. Select decisive evidence. Return JSON only with exactly these top-level keys: research_status, answer, evidence_refs, rejected_source_refs, contradictions, bound_version. research_status must be SUPPORTED, CONTRADICTORY_EVIDENCE, or INSUFFICIENT_EVIDENCE. Keep answer concise without truncating decisive findings; use at most 3 focused items per array, and cite registered evidence IDs for supported conclusions. Keep contradictions and evidence gaps explicit. Use only registered evidence IDs. If evidence_gap is true, do not treat official evidence as confirmed; local evidence remains available and must be evaluated on its own merits.",hintProtocol].filter(Boolean).join("\n");
}
function loadSavedContinuation(runtimeDurableRoot,runId){
 assert.ok(/^[A-Za-z0-9._-]{1,200}$/.test(runId));
 const states=find(runtimeDurableRoot,runId+".json").filter(p=>path.basename(path.dirname(p))==="run-state-v2");
 assert.equal(states.length,1);
 const root=fs.realpathSync(path.resolve(path.dirname(states[0]),"../.."));
 const read=(ref,opts={})=>{const p=fs.realpathSync(path.resolve(root,ref));assert.ok(p.startsWith(root+path.sep));return decodeEnvelope(fs.readFileSync(p),{expectedSchema:opts.expectedSchema??null});};
 const authority={readDurableRecord:read};
 const state=decodeEnvelope(fs.readFileSync(states[0]));assert.equal(state.run_id,runId);
 const manifest=read("durable/execution-manifest/"+state.execution_ref.manifest_id+".json"),refs=manifest.workflow_input_refs;
 const input=loadDurableAnalysisInput({authority,recordPath:refs.analysis_input});assert.equal(input.record.run_id,runId);
 const ctx=loadDurableWorkflowStage({authority,recordPath:refs.research_context,expectedKey:"research_context"}).payload;
 const stageEntries=Object.entries(refs).filter(([k])=>k.startsWith("role_limit_"));
 assert.equal(stageEntries.length,1);
 const [stageKey,stageRef]=stageEntries[0];
 const stage=loadDurableWorkflowStage({authority,recordPath:stageRef,expectedKey:stageKey}).payload;
 assert.equal(stage.reason,"CONTEXT_LIMIT");
 const workEntries=Object.entries(refs).filter(([k])=>k.startsWith("role_work_item_"));
 assert.equal(workEntries.length,1);
 const [,workItemRef]=workEntries[0];
 const workItemRecord=read(workItemRef);
 assert.equal(workItemRecord.schema,"role-work-item-continuation/v1");
 const rr=Object.values(manifest.role_execution_refs).filter(r=>r.role==="researcher");
 assert.equal(rr.length,1);
 const cp=read(rr[0].latest_checkpoint_ref,{expectedSchema:"role-checkpoint/v1"});assertCheckpointIntegrity(cp);
 const d=read(cp.work_result_refs["researcher.D"],{expectedSchema:"role-result/v1"});assertConsumable({roleResult:d});assert.equal(d.run_id,runId);
 const original={task:input.payload.raw_request,failure:input.payload.failure,dap_hint:ctx.dap_hint||null,...(d.payload.A||{}),...(d.payload.B||{}),...(d.payload.C||{})};
 const observations=stage.state.observations,tools=observations.flatMap(o=>o.results.map(i=>i.result));
 for(const r of tools){assert.equal(r.status,"OK");assertToolResultIntegrity(r);}
 const records=validateEvidenceRecords([...(ctx.local_records||[]),...(ctx.knowledge_records||[]),...(ctx.official_records||[])]);
 const registeredToolEvidence=canonicalToolEvidence(ctx.scout_tool_evidence||[]),base=ctx.research_base||[];
 const ids=mergeEvidenceIds(base,collectEvidenceIds(observations));
 const hintProtocol=dapHintProtocol(ctx.dap_hint||null);
 const system=researcherSystem(hintProtocol);
 const user=JSON.stringify(original);
 const executionModel=personalRoleModelForPlan("researcher",input.payload.execution_profile,input.payload.command_plan?.candidate);
 const preferred=executionModelForRole("researcher",input.payload.execution_profile);
 const route={executionModel,...(executionModel!==preferred?{personalModelOverride:executionModel}:{})};
 const routeBinding=input.payload.execution_route_binding;
 assert.ok(typeof routeBinding==="string"&&/^[a-f0-9]{64}$/.test(routeBinding));
 const roleInput={role:"researcher",system,user,baseEvidenceIds:base,registeredEvidence:[...records,...registeredToolEvidence],route,thinkingOverride:null};
 const roleLimitBinding=contentHash(roleInput);
 const evidence=mergeBaseEvidenceWithRecords(ids,records);
 const task=stableStringify({original_system:system,original_user:user,completed_tool_observations:observations,registered_tool_evidence:registeredToolEvidence,continuation_instruction:"The previous response exhausted its output window. Continue the SAME assigned work in explicit semantic steps. Return CONTINUE with evidence_refs, remaining_work and completed findings in progress before exhausting the next window. Preserve all material findings and evidence in the final canonical result. Do not invent unfinished output or claim missing observations; if more tools are essential report insufficiency."});
 const workItemBinding=contentHash({role:"researcher",task,evidence,input_binding:roleLimitBinding,execution_model:executionModel,core_route_binding:routeBinding});
 const bindingMatch=workItemBinding===workItemRecord.input_binding;
 const bindingMismatchReason=bindingMatch?null:`rebuilt=${workItemBinding} saved=${workItemRecord.input_binding} role_limit_binding=${roleLimitBinding} stage_binding=${stage.binding}`;
 const packet={task:{original_system:system,original_user:user,completed_tool_observations:observations,registered_tool_evidence:registeredToolEvidence},registered_evidence:evidencePromptView(records)};
 const prompt={system:"Existing Researcher continuation",user:JSON.stringify(packet)};
 const previousProgress=workItemRecord.progress||{};
 return {root,runId,stageKey,stage,ids,prompt,previousProgress,routeBinding,route,inputPayload:input.payload,info:{runId,stage_key:stageKey,original_input_digest:input.record.payload_digest,original_role_binding_match:bindingMatch,binding_mismatch_reason:bindingMismatchReason,stage_role_binding_match:roleLimitBinding===stage.binding,research_recovery_cursor:previousProgress.research_recovery?.cursor??null,registered_evidence_ids_count:ids.length,route,model:executionModel}};
}
async function main(){
 const argv=process.argv.slice(2);
 const inspectOnly=argv[0]==="--inspect-only";
 const positional=inspectOnly?argv.slice(1):argv;
 const [runtimeDurableRoot,runId,outDir,head]=positional;
 assert.ok(runtimeDurableRoot&&runId&&head);
 assert.ok(/^[a-f0-9]{40}$/.test(head));
 if(!inspectOnly)assert.ok(outDir);
 const loaded=loadSavedContinuation(path.resolve(runtimeDurableRoot),runId);
 if(inspectOnly){
  let resumable;
  try{await makeResearcherContinuationInvoke(async()=>{throw Error("INSPECT_MODEL_CALL_REACHED");},loaded.ids)(loaded.prompt,{previousProgress:loaded.previousProgress});resumable="NO_MODEL_CALL_NEEDED";}
  catch(e){resumable=String(e?.message||e)==="INSPECT_MODEL_CALL_REACHED"?"RESUMABLE":"NOT_RESUMABLE:"+String(e?.code||e?.message||e).split(":")[0];}
  process.stdout.write(JSON.stringify({...loaded.info,saved_progress_resumable:resumable})+"\n");
  return;
 }
 fs.mkdirSync(outDir,{recursive:true,mode:0o700});
 const out=path.resolve(outDir);
 const info={authority:"SAVED_EVIDENCE_REAL_MODEL_MEASUREMENT_ONLY",head,source_reacquisition_count:0,...loaded.info};
 fs.writeFileSync(path.join(out,"measurement-input.json"),JSON.stringify(info)+"\n",{flag:"wx",mode:0o600});
 const {createPersonalReviewerBenchmarkAdapter}=require("../server/control/local-reviewer-benchmark.js");
 const aiCore=createPersonalReviewerBenchmarkAdapter();
 assertExecutionRouteBinding(loaded.inputPayload,aiCore.local_role_route_binding);
 let calls=0;const started=Date.now();
 const invoke=makeResearcherContinuationInvoke(async prompt=>{
  calls++;
  const t=Date.now();
  const result=await getRoleModule("researcher").execution.invokeDirect({aiCore,...loaded.route,...prompt});
  fs.appendFileSync(path.join(out,"measurement-calls.jsonl"),JSON.stringify({call:calls,duration_ms:Date.now()-t,user_sha256:crypto.createHash("sha256").update(String(prompt.user)).digest("hex"),content:result.content})+"\n",{mode:0o600});
  return JSON.parse(result.content);
 },loaded.ids);
 let progress=loaded.previousProgress,result;
 do{
  result=await invoke(loaded.prompt,{previousProgress:progress});
  progress=result.progress||progress;
  const dest=path.join(out,"measurement-progress.json"),temp=dest+".tmp";
  fs.writeFileSync(temp,JSON.stringify({calls,status:result.status,progress})+"\n",{mode:0o600});
  fs.renameSync(temp,dest);
 }while(result.status==="CONTINUE");
 const report={...info,calls,duration_ms:Date.now()-started,status:result.status,result:result.result||null,reason:result.reason||null};
 fs.writeFileSync(path.join(out,"measurement-result.json"),JSON.stringify(report)+"\n",{flag:"wx",mode:0o600});
 process.stdout.write(JSON.stringify({status:result.status,calls,duration_ms:report.duration_ms,research_status:result.result?.research_status||null,evidence_refs:result.result?.evidence_refs||[],source_reacquisition_count:0})+"\n");
}
module.exports={loadSavedContinuation,researcherSystem};
main().catch(e=>{process.stderr.write(JSON.stringify({code:String(e.code||e.message||"FAILED").split(":")[0],message:String(e.message||e)})+"\n");process.exitCode=1;});