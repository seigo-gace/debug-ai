"use strict";
// Isolated real-model measurement of a saved R4 capacity refusal.
// Never modifies the original Run or calls source acquisition tools.
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict"),crypto=require("node:crypto");
const {decodeEnvelope}=require("../orchestrator/durable-primitives.js");
const {contentHash}=require("../orchestrator/durable-contracts.js");
const {loadDurableWorkflowStage}=require("../server/control/durable-workflow-stage.js");
const {loadDurableAnalysisInput,assertExecutionRouteBinding}=require("../server/control/durable-workflow-input.js");
const {assertCheckpointIntegrity}=require("../orchestrator/role-checkpoint.js");
const {assertConsumable}=require("../orchestrator/role-result.js");
const {assertToolResultIntegrity}=require("../server/control/read-only-tool-runtime.js");
const {collectEvidenceIds,mergeEvidenceIds}=require("../server/control/tool-loop.js");
const {validateEvidenceRecords}=require("../server/control/role-work-item-evidence.js");
const {evidencePromptView,canonicalToolEvidence,dapHintProtocol}=require("../server/workflow.js");
const {createPersonalReviewerBenchmarkAdapter}=require("../server/control/local-reviewer-benchmark.js");
const {makeResearcherContinuationInvoke,beginResearcherSourceCoverageRepair,beginResearcherSectionAssessment}=require("../server/control/role-work-item/adapters/researcher-work-item-adapter.js");
const {getRoleModule}=require("../server/role-modules/index.js");
const {personalRoleModelForPlan,executionModelForRole}=require("../server/roles.js");
function find(dir,name){const found=[];for(const e of fs.readdirSync(dir,{withFileTypes:true})){const p=path.join(dir,e.name);if(e.isSymbolicLink())continue;if(e.isDirectory())found.push(...find(p,name));else if(e.name===name)found.push(p);}return found;}
// Old completed source-local measurements may reject exactly their last
// target and predate the derived requirement ledger. Rebuild from the
// original verified prompt; never import an unverified ledger or change
// previously accepted source dispositions.
function assertSavedPrefixRecovery(prior,saved,progress){
 const before=saved.progress.research_recovery,repair=before.source_repair;
 assert.deepEqual(prior.result.evidence_refs,repair.candidate.evidence_refs);
 const rejected=repair.candidate.rejected_source_refs;
 const observed=prior.result.rejected_source_refs;
 if(JSON.stringify(observed)!==JSON.stringify(rejected)){
  assert.ok(!rejected.includes(repair.target)&&!repair.candidate.evidence_refs.includes(repair.target));
  assert.deepEqual(observed,[...rejected,repair.target]);
 }
 assert.equal(prior.result.bound_version,repair.candidate.bound_version);
 const rebuilt=progress.research_recovery;
 if(!Object.hasOwn(before,"requirement_ledger")){
  const {requirement_ledger,...legacy}=rebuilt;
  assert.ok(requirement_ledger&&typeof requirement_ledger==="object");
  assert.deepEqual(legacy,before);
 }else assert.deepEqual(rebuilt,before);
 assert.deepEqual(progress.evidence_refs,saved.progress.evidence_refs);
}
// The caller must authenticate all saved files before calling this guard.
// Only a locally settled failure may continue, never an uncertain model effect.
function assertSectionResume({failure,previousInput,info,saved,previousCalls,progress}){
 const crossItem=failure.code==="NO_SEMANTIC_PROGRESS";
 assert.ok(crossItem||failure.code==="RESEARCH_RECOVERY_SECTION_INVALID");
 const {head:previousHead,...oldBinding}=previousInput,{head:newHead,...currentBinding}=info;
 assert.match(previousHead,/^[a-f0-9]{40}$/);
 if(crossItem){
  const {resumed_measurement_head,resumed_progress_sha256,prior_settled_calls,retained_sections,...binding}=oldBinding;
  assert.match(resumed_measurement_head,/^[a-f0-9]{40}$/);
  assert.match(resumed_progress_sha256,/^[a-f0-9]{64}$/);
  assert.ok(Number.isSafeInteger(prior_settled_calls)&&prior_settled_calls>0);
  assert.ok(Number.isSafeInteger(retained_sections)&&retained_sections>0);
  assert.deepEqual(binding,currentBinding);
 }else assert.deepEqual(oldBinding,currentBinding);
 assert.equal(saved.status,"CONTINUE");assert.ok(Number.isSafeInteger(saved.calls)&&saved.calls>0);
 assert.equal(previousCalls.length,saved.calls+(crossItem?0:1));
 assert.ok(previousCalls.every((call,i)=>call.call===i+1&&call.model===info.model));
 assert.equal(previousCalls.at(-1).phase,"REQUIREMENT_SECTION");
 const {section_assembly:initialAssembly,...initialState}=progress.research_recovery;
 const {section_assembly:storedAssembly,...storedState}=saved.progress.research_recovery;
 assert.deepEqual(storedState,initialState);
 assert.equal(storedAssembly.binding,initialAssembly.binding);
 assert.equal(storedAssembly.origin,initialAssembly.origin);assert.deepEqual(storedAssembly.base,initialAssembly.base);
 assert.deepEqual(storedAssembly.unresolved,initialAssembly.unresolved);
 assert.ok(Array.isArray(storedAssembly.sections)&&storedAssembly.sections.length>0);
 assert.deepEqual(saved.progress.evidence_refs,progress.evidence_refs);
 if(crossItem){
  assert.ok(previousCalls.every(c=>c.phase==="REQUIREMENT_SECTION"));
  assert.equal(storedAssembly.sections.length,initialState.requirement_ledger.items.length);
  assert.deepEqual(storedAssembly.sections.map(s=>s.item_id),initialState.requirement_ledger.items.map(i=>i.id));
  assert.deepEqual(storedAssembly.pending,[]);
  assert.equal(storedAssembly.section_split,undefined);assert.equal(storedAssembly.consistency,undefined);
  assert.ok(previousInput.retained_sections<=storedAssembly.sections.length);
  const byAnswer=new Map();
  for(const entry of storedAssembly.sections){
   assert.ok(entry.parts.length>0);
   const own=new Set();
   for(const r of entry.parts){
    assert.equal(r.item_id,entry.item_id);assert.match(r.digest,/^[a-f0-9]{64}$/);
    // The known settled failure is the old global wording check on
    // complete, distinct items, not a repeated item or page-local result.
    if(r.coverage.disposition==="page_local_absence"&&r.range)continue;
    const key=r.result.answer.trim().replace(/\s+/g," ");
    assert.ok(key&&!own.has(key));own.add(key);
    const group=byAnswer.get(key)??new Set();group.add(entry.item_id);byAnswer.set(key,group);
   }
  }
  assert.ok([...byAnswer.values()].some(g=>g.size>1));
 }
 return {previousHead,storedAssembly};
}
function assertFirstComparisonResume({info,originalProgress,failedInput,failedSaved,failure,failures}){
 const {head:oldHead,...oldBinding}=failedInput,{head:newHead,...newBinding}=info;
 assert.match(oldHead,/^[a-f0-9]{40}$/);assert.deepEqual(oldBinding,newBinding);
 assert.equal(failedSaved.status,"CONTINUE");assert.equal(failedSaved.calls,0);
 assert.equal(failure.code,"COMMAND_GATE_INCOMPLETE_RESPONSE");assert.equal(failures.length,1);
 const row=failures[0];
 assert.equal(row.call,1);assert.equal(row.phase,"SECTION_CONSISTENCY");assert.equal(row.attempt_kind,"NORMAL");assert.equal(row.model,info.model);assert.equal(row.code,failure.code);
 assert.match(row.user_sha256,/^[a-f0-9]{64}$/);assert.ok(Number.isSafeInteger(row.duration_ms)&&row.duration_ms>=0);
 const copy=structuredClone(failedSaved.progress);
 const assembly=copy.research_recovery.section_assembly,consistency=assembly.consistency;
 assert.ok(consistency&&Object.keys(consistency).sort().join("|")==="binding|completed|initial|pending");
 assert.match(consistency.binding,/^[a-f0-9]{64}$/);assert.deepEqual(consistency.completed,[]);assert.deepEqual(consistency.pending,[]);assert.equal(consistency.initial,null);
 delete assembly.consistency;
 copy.remaining_work=originalProgress.remaining_work;
 assert.deepEqual(copy,originalProgress);
 return structuredClone(failedSaved.progress);
}
// Recover the single settled local comparison rejection. No provider
// request is replayed: the original response is revalidated by current code.
function assertSettledComparisonResume({info,originalProgress,failedInput,saved,failure,previousCalls}){
 const {head:oldHead,...oldBinding}=failedInput,{head:newHead,...newBinding}=info;
 assert.match(oldHead,/^[a-f0-9]{40}$/);assert.deepEqual(oldBinding,newBinding);
 assert.equal(failure.code,"RESEARCH_RECOVERY_SECTION_CONSISTENCY_INVALID");
 assert.equal(saved.status,"CONTINUE");assert.equal(saved.calls,0);
 assert.equal(previousCalls.length,1);
 const row=previousCalls[0];
 assert.equal(row.call,1);assert.equal(row.model,info.model);assert.equal(row.phase,"SECTION_CONSISTENCY");assert.equal(row.attempt_kind,"NORMAL");
 assert.match(row.user_sha256,/^[a-f0-9]{64}$/);assert.ok(Number.isSafeInteger(row.duration_ms)&&row.duration_ms>=0);
 const response=JSON.parse(row.content);
 assert.equal(response.status,"COMPLETE");
 const copy=structuredClone(saved.progress),consistency=copy.research_recovery.section_assembly.consistency;
 assert.ok(consistency?.scope);assert.equal(consistency.scope.group,0);assert.equal(consistency.scope.part,0);assert.equal(consistency.scope.window,0);
 assert.deepEqual(consistency.scope.receipts,[]);assert.deepEqual(consistency.completed,[]);assert.deepEqual(consistency.pending,[]);
 assert.match(consistency.scope.binding,/^[a-f0-9]{64}$/);
 delete consistency.scope;copy.remaining_work=originalProgress.remaining_work;
 assert.deepEqual(copy,originalProgress);
 return {progress:structuredClone(saved.progress),observation:row};
}
function bindSettledComparisonObservation(user,row){
 const data=JSON.parse(user),scope=data.consistency_scope;
 assert.ok(scope&&scope.group===0&&scope.part===0&&scope.window===0);
 assert.ok(!data.section_consistency_validation_feedback);
 const digest=v=>crypto.createHash("sha256").update(v).digest("hex");
 if(digest(user)!==row.user_sha256){
  // The intervening revision added prior-pair receipts and clarified the
  // same comparison policy. Only an empty receipt set is compatible. The
  // exact historical packet digest must be reconstructed, not guessed.
  assert.deepEqual(data.completed_pair_comparisons,[]);
  delete data.completed_pair_comparisons;
  const added="Do not regenerate sections or completed pair rationales; completed_pair_comparisons are authenticated prior comparison receipts retained in full by the runtime. Compare the current supplied pair; do not infer missing evidence or erase any earlier contradiction, rejection or unknown.";
  assert.ok(typeof data.step_policy==="string"&&data.step_policy.includes(added));
  data.step_policy=data.step_policy.replace(added,"Do not regenerate sections.");
  assert.equal(digest(JSON.stringify(data)),row.user_sha256,"SETTLED_COMPARISON_PROMPT_BINDING_MISMATCH");
 }
 return JSON.parse(row.content);
}
async function main(){
 const [old,out,head,previousReport,previousReportSha,previousProgress,previousProgressSha]=process.argv.slice(2),runId="run_mxgfbuxu_f543e5d844";
 assert.ok(/^[a-f0-9]{40}$/.test(head));
 const states=find(old,runId+".json").filter(p=>path.basename(path.dirname(p))==="run-state-v2");assert.equal(states.length,1);
 const root=fs.realpathSync(path.resolve(path.dirname(states[0]),"../.."));
 const read=(ref,opts={})=>{const p=fs.realpathSync(path.resolve(root,ref));assert.ok(p.startsWith(root+path.sep));return decodeEnvelope(fs.readFileSync(p),{expectedSchema:opts.expectedSchema??null});};
 const authority={readDurableRecord:read};
 const state=decodeEnvelope(fs.readFileSync(states[0]));assert.equal(state.generation,32);assert.equal(state.job_status,"BLOCKED");
 const manifest=read("durable/execution-manifest/"+state.execution_ref.manifest_id+".json"),refs=manifest.workflow_input_refs;
 const input=loadDurableAnalysisInput({authority,recordPath:refs.analysis_input});assert.equal(input.record.run_id,runId);assert.equal(input.payload.execution_profile,"PERSONAL_DEVELOPMENT");
 const ctx=loadDurableWorkflowStage({authority,recordPath:refs.research_context,expectedKey:"research_context"}).payload;
 const rr=Object.values(manifest.role_execution_refs).filter(r=>r.role==="researcher");assert.equal(rr.length,1);
 const cp=read(rr[0].latest_checkpoint_ref,{expectedSchema:"role-checkpoint/v1"});assertCheckpointIntegrity(cp);
 const d=read(cp.work_result_refs["researcher.D"],{expectedSchema:"role-result/v1"});assertConsumable({roleResult:d});assert.equal(d.run_id,runId);assert.equal(d.input_binding_digest,rr[0].input_binding_digest);
 const original={task:input.payload.raw_request,failure:input.payload.failure,dap_hint:ctx.dap_hint||null,...(d.payload.A||{}),...(d.payload.B||{}),...(d.payload.C||{})};
 const key="role_limit_2620e62f91c68e02c36085c77eb89a8a7606d082",stage=loadDurableWorkflowStage({authority,recordPath:refs[key],expectedKey:key}).payload;
 assert.equal(stage.binding.slice(0,40),key.slice(11));assert.equal(stage.reason,"CONTEXT_LIMIT");
 const observations=stage.state.observations,tools=observations.flatMap(o=>o.results.map(i=>i.result));assert.equal(tools.length,6);
 for(const r of tools){assert.equal(r.status,"OK");assertToolResultIntegrity(r);}
 assert.equal(tools.filter(r=>r.tool==="authority.github.read").length,3);assert.equal(tools.filter(r=>r.tool==="source.verify").length,3);
 const records=validateEvidenceRecords([...(ctx.local_records||[]),...(ctx.knowledge_records||[]),...(ctx.official_records||[])]);
 const registeredToolEvidence=canonicalToolEvidence(ctx.scout_tool_evidence||[]),base=ctx.research_base||[];
 const ids=mergeEvidenceIds(base,collectEvidenceIds(observations));
 const system=["Researcher. Select decisive evidence. Return JSON only with exactly these top-level keys: research_status, answer, evidence_refs, rejected_source_refs, contradictions, bound_version. research_status must be SUPPORTED, CONTRADICTORY_EVIDENCE, or INSUFFICIENT_EVIDENCE. Keep answer concise without truncating decisive findings; use at most 3 focused items per array, and cite registered evidence IDs for supported conclusions. Keep contradictions and evidence gaps explicit. Use only registered evidence IDs. If evidence_gap is true, do not treat official evidence as confirmed; local evidence remains available and must be evaluated on its own merits.",dapHintProtocol(ctx.dap_hint||null)].filter(Boolean).join("\n");
 const aiCore=createPersonalReviewerBenchmarkAdapter();assertExecutionRouteBinding(input.payload,aiCore.local_role_route_binding);
 const executionModel=personalRoleModelForPlan("researcher",input.payload.execution_profile,input.payload.command_plan?.candidate),preferred=executionModelForRole("researcher",input.payload.execution_profile);
 const route={executionModel,...(executionModel!==preferred?{personalModelOverride:executionModel}:{})};
 const packet={task:{original_system:system,original_user:JSON.stringify(original),completed_tool_observations:observations,registered_tool_evidence:registeredToolEvidence},registered_evidence:evidencePromptView(records)};
 const hashes=tools.map(r=>r.integrity.result_sha256),binding=contentHash({role:"researcher",system,user:packet.task.original_user,baseEvidenceIds:base,registeredEvidence:[...records,...registeredToolEvidence],route,thinkingOverride:null});
 const info={authority:"SAVED_EVIDENCE_REAL_MODEL_MEASUREMENT_ONLY",head,runId,stage_key:key,original_input_digest:input.record.payload_digest,original_role_binding_match:binding===stage.binding,source_ids:tools.map(r=>r.evidence_id),source_hashes:hashes,model:executionModel};
 const prompt={system:"Existing Researcher continuation",user:JSON.stringify(packet)};
 let progress={};
 const scoped=process.env.LORD_R4_SECTION_ASSESSMENT;
 assert.ok(scoped===undefined||scoped==="1");
 if(scoped)assert.ok(previousReport&&previousProgress);
 if(previousReport){
  assert.match(previousReportSha||"",/^[a-f0-9]{64}$/);
  const bytes=fs.readFileSync(previousReport);
  assert.equal(crypto.createHash("sha256").update(bytes).digest("hex"),previousReportSha);
  const prior=JSON.parse(bytes);
  assert.equal(prior.authority,"SAVED_EVIDENCE_REAL_MODEL_MEASUREMENT_ONLY");
  assert.equal(prior.status,"COMPLETE");assert.match(prior.head,/^[a-f0-9]{40}$/);
  for(const k of ["runId","stage_key","original_input_digest","source_ids","source_hashes","model"])assert.deepEqual(prior[k],info[k]);
  assert.ok(Number.isSafeInteger(prior.calls)&&prior.calls>0);
  if(previousProgress!==undefined){
   // Independently measured, completed prefix only. Preserve the prior terminal
   // result and retry only its unresolved last source with the changed policy.
   // This is not a recovery admission for the production Run.
   assert.match(previousProgressSha||"",/^[a-f0-9]{64}$/);
   const bytes=fs.readFileSync(previousProgress);assert.equal(crypto.createHash("sha256").update(bytes).digest("hex"),previousProgressSha);
   const saved=JSON.parse(bytes),repair=saved.progress?.research_recovery?.source_repair;
   assert.equal(saved.status,"COMPLETE");assert.equal(saved.calls,prior.calls);
   if(scoped){
    assert.equal(prior.source_reacquisition_count,0);
    progress=beginResearcherSectionAssessment(prompt,ids,prior.result,saved.progress);
    Object.assign(info,{prior_progress_sha256:previousProgressSha,prior_terminal_status:prior.result.research_status,prior_prefix_reused:true,section_assessment:true});
   }else{
   assert.equal(prior.result?.research_status,"INSUFFICIENT_EVIDENCE");
   assert.ok(repair&&Array.isArray(repair.pending)&&repair.pending.length===0);
   assert.equal(repair.candidate.research_status,"SUPPORTED");
   assert.ok(prior.result.answer.startsWith(repair.candidate.answer+"\n\nSupplemental source analysis ("+repair.target+"):\n"));
   progress=beginResearcherSourceCoverageRepair(prompt,ids,repair.candidate);
   assertSavedPrefixRecovery(prior,saved,progress);
   Object.assign(info,{prior_progress_sha256:previousProgressSha,prior_unresolved_source_id:repair.target,prior_terminal_status:prior.result.research_status,prior_prefix_reused:true});
   }
  }else{assert.equal(previousProgressSha,undefined);progress=beginResearcherSourceCoverageRepair(prompt,ids,prior.result);}
  Object.assign(info,{prior_measurement_sha256:previousReportSha,prior_measurement_head:prior.head,prior_measurement_calls:prior.calls,source_reacquisition_count:0});
 }else {assert.equal(previousReportSha,undefined);assert.equal(previousProgress,undefined);assert.equal(previousProgressSha,undefined);}
 const resumeDir=process.env.LORD_R4_RESUME_DIRECTORY;
 if(resumeDir!==undefined){
  assert.ok(scoped&&previousReport&&previousProgress);
  const readExact=(name,envName)=>{
   const expected=process.env[envName];assert.match(expected||"",/^[a-f0-9]{64}$/);
   const file=path.join(resumeDir,name),stat=fs.lstatSync(file);assert.ok(stat.isFile()&&!stat.isSymbolicLink());
   const bytes=fs.readFileSync(file);assert.equal(crypto.createHash("sha256").update(bytes).digest("hex"),expected);return bytes.toString("utf8");
  };
  const previousInput=JSON.parse(readExact("measurement-input.json","LORD_R4_RESUME_INPUT_SHA256"));
  const saved=JSON.parse(readExact("measurement-progress.json","LORD_R4_RESUME_PROGRESS_SHA256"));
  const previousCalls=readExact("measurement-calls.jsonl","LORD_R4_RESUME_CALLS_SHA256").trim().split("\n").map(JSON.parse);
  const failure=JSON.parse(readExact("stderr.txt","LORD_R4_RESUME_FAILURE_SHA256"));
  assert.equal(readExact("exit","LORD_R4_RESUME_EXIT_SHA256").trim(),"1");
  const {previousHead,storedAssembly}=assertSectionResume({failure,previousInput,info,saved,previousCalls,progress});
  progress=structuredClone(saved.progress);
  Object.assign(info,{resumed_measurement_head:previousHead,resumed_progress_sha256:process.env.LORD_R4_RESUME_PROGRESS_SHA256,prior_settled_calls:previousCalls.length,retained_sections:storedAssembly.sections.length});
 }
 const firstComparisonDir=process.env.LORD_R4_FIRST_COMPARISON_DIRECTORY;
 if(firstComparisonDir!==undefined){
  assert.ok(resumeDir!==undefined);
  const readExact=(name,key)=>{
   const expected=process.env[key];assert.match(expected||"",/^[a-f0-9]{64}$/);
   const file=path.join(firstComparisonDir,name),stat=fs.lstatSync(file);assert.ok(stat.isFile()&&!stat.isSymbolicLink());
   const bytes=fs.readFileSync(file);assert.equal(crypto.createHash("sha256").update(bytes).digest("hex"),expected);return bytes.toString("utf8");
  };
  const failedInput=JSON.parse(readExact("measurement-input.json","LORD_R4_FIRST_COMPARISON_INPUT_SHA256"));
  const failedSaved=JSON.parse(readExact("measurement-progress.json","LORD_R4_FIRST_COMPARISON_PROGRESS_SHA256"));
  const failure=JSON.parse(readExact("stderr.txt","LORD_R4_FIRST_COMPARISON_FAILURE_SHA256"));
  const failures=readExact("measurement-failures.jsonl","LORD_R4_FIRST_COMPARISON_CALLS_SHA256").trim().split("\n").map(JSON.parse);
  assert.equal(readExact("exit","LORD_R4_FIRST_COMPARISON_EXIT_SHA256").trim(),"1");
  assert.equal(fs.existsSync(path.join(firstComparisonDir,"measurement-calls.jsonl")),false);
  progress=assertFirstComparisonResume({info,originalProgress:progress,failedInput,failedSaved,failure,failures});
  Object.assign(info,{prior_first_comparison_head:failedInput.head,prior_first_comparison_progress_sha256:process.env.LORD_R4_FIRST_COMPARISON_PROGRESS_SHA256,prior_first_comparison_failure_sha256:process.env.LORD_R4_FIRST_COMPARISON_FAILURE_SHA256});
 }
 let settledObservation=null,reusedSettledCalls=0;
 const settledDir=process.env.LORD_R4_SETTLED_COMPARISON_DIRECTORY;
 if(settledDir!==undefined){
  assert.ok(firstComparisonDir!==undefined);
  const readExact=(name,key)=>{
   const expected=process.env[key];assert.match(expected||"",/^[a-f0-9]{64}$/);
   const file=path.join(settledDir,name),stat=fs.lstatSync(file);assert.ok(stat.isFile()&&!stat.isSymbolicLink());
   const bytes=fs.readFileSync(file);assert.equal(crypto.createHash("sha256").update(bytes).digest("hex"),expected);return bytes.toString("utf8");
  };
  const failedInput=JSON.parse(readExact("measurement-input.json","LORD_R4_SETTLED_COMPARISON_INPUT_SHA256"));
  const saved=JSON.parse(readExact("measurement-progress.json","LORD_R4_SETTLED_COMPARISON_PROGRESS_SHA256"));
  const failure=JSON.parse(readExact("stderr.txt","LORD_R4_SETTLED_COMPARISON_FAILURE_SHA256"));
  const previousCalls=readExact("measurement-calls.jsonl","LORD_R4_SETTLED_COMPARISON_CALLS_SHA256").trim().split("\n").map(JSON.parse);
  assert.equal(readExact("exit","LORD_R4_SETTLED_COMPARISON_EXIT_SHA256").trim(),"1");
  assert.equal(fs.existsSync(path.join(settledDir,"measurement-failures.jsonl")),false);
  const resumed=assertSettledComparisonResume({info,originalProgress:progress,failedInput,saved,failure,previousCalls});
  progress=resumed.progress;settledObservation=resumed.observation;
  Object.assign(info,{prior_settled_comparison_head:failedInput.head,prior_settled_comparison_progress_sha256:process.env.LORD_R4_SETTLED_COMPARISON_PROGRESS_SHA256,prior_settled_comparison_calls_sha256:process.env.LORD_R4_SETTLED_COMPARISON_CALLS_SHA256,prior_settled_comparison_user_sha256:settledObservation.user_sha256});
 }
 fs.writeFileSync(path.join(out,"measurement-input.json"),JSON.stringify(info)+"\n",{flag:"wx",mode:0o600});
 let calls=0;const started=Date.now();
 const invoke=makeResearcherContinuationInvoke(async prompt=>{
  if(settledObservation){
   const response=bindSettledComparisonObservation(prompt.user,settledObservation);
   fs.writeFileSync(path.join(out,"measurement-reused-calls.jsonl"),JSON.stringify({...settledObservation,reused:true})+"\n",{flag:"wx",mode:0o600});
   settledObservation=null;reusedSettledCalls++;
   return response;
  }
  calls++;const t=Date.now(),data=JSON.parse(prompt.user),binding={call:calls,user_sha256:crypto.createHash("sha256").update(String(prompt.user)).digest("hex"),model:executionModel,
   phase:data.section_requirement?"REQUIREMENT_SECTION":data.section_decisions?"SECTION_CONSISTENCY":prompt.researchSourceTarget!==undefined?"SOURCE_LOCAL":prompt.workItemStepKind==="synthesis"?"SYNTHESIS":"RECONCILIATION_OR_PAGE",
   attempt_kind:data.section_consistency_validation_feedback?"CONSISTENCY_CORRECTION":data.runtime_response_bound_repair?"BOUND_CORRECTION":data.source_proof_diagnostic?"SOURCE_PROOF_CORRECTION":data.runtime_requirement_coverage_repair?"COVERAGE_CORRECTION":"NORMAL"};
  try{
   const result=await getRoleModule("researcher").execution.invokeDirect({aiCore,...route,...prompt});
   fs.appendFileSync(path.join(out,"measurement-calls.jsonl"),JSON.stringify({...binding,duration_ms:Date.now()-t,content:result.content})+"\n",{mode:0o600});
   return JSON.parse(result.content);
  }catch(error){
   fs.appendFileSync(path.join(out,"measurement-failures.jsonl"),JSON.stringify({...binding,duration_ms:Date.now()-t,...safeMeasurementError(error)})+"\n",{mode:0o600});
   throw error;
  }
 },ids,{scopedSavedConsistency:firstComparisonDir!==undefined?"narrow_first":resumeDir!==undefined});
 let result;do{
  result=await invoke(prompt,{previousProgress:progress});progress=result.progress||progress;
  const dest=path.join(out,"measurement-progress.json"),temp=dest+".tmp";
  fs.writeFileSync(temp,JSON.stringify({calls,status:result.status,progress})+"\n",{mode:0o600});fs.renameSync(temp,dest);
 }while(result.status==="CONTINUE");
 assert.equal(settledObservation,null);
 const report={...info,calls,reused_settled_calls:reusedSettledCalls,duration_ms:Date.now()-started,status:result.status,result:result.result||null,reason:result.reason||null};
 fs.writeFileSync(path.join(out,"measurement-result.json"),JSON.stringify(report)+"\n",{flag:"wx",mode:0o600});
 process.stdout.write(JSON.stringify({status:result.status,calls,reused_settled_calls:reusedSettledCalls,duration_ms:report.duration_ms,research_status:result.result?.research_status||null,evidence_refs:result.result?.evidence_refs||[],source_reacquisition_count:0})+"\n");
}
function safeMeasurementError(e){
 const code=String(e?.code||e?.message||"FAILED").split(":")[0],m=e?.meta||{};
 const safeCode=x=>typeof x==="string"&&/^[A-Z0-9_]{1,100}$/.test(x)?x:null;
 const count=x=>Number.isSafeInteger(x)&&x>=0?x:null;
 const result={code:safeCode(code)||"FAILED",http_status:count(m.status),upstream_reported_code:safeCode(m.upstream_reported_code),token_budget:count(m.upstream_token_budget)};
 if(code==="COMMAND_GATE_INCOMPLETE_RESPONSE"){
  result.completion_kind=safeCode(m.completion_kind);
  result.prompt_tokens=count(m.telemetry?.prompt_tokens);
  result.completion_tokens=count(m.telemetry?.completion_tokens);
  result.total_tokens=count(m.telemetry?.total_tokens);
 }
 if(code==="COMMAND_GATE_WORK_ITEM_RESPONSE_OVERSIZE"){
  if(typeof m.field==="string"&&/^(?:researcher|requirement_item_coverage|progress|blocked|envelope)(?:\.[a-z_]+(?:\[\])?)*$/.test(m.field))result.field=m.field;
  for(const k of ["actual","maxLength","maxItems"])if(count(m[k])!==null)result[k]=m[k];
 }
 if(code==="RESEARCH_RECOVERY_SECTION_CONSISTENCY_INVALID"&&Array.isArray(m.consistency_fields))
  result.consistency_fields=m.consistency_fields.filter(x=>["source_partition","answer","coverage","duplicate_item_id","item_id","evidence_refs","reason","quote","source_disposition"].includes(x));
 return result;
}
if(require.main===module)main().catch(e=>{process.stderr.write(JSON.stringify(safeMeasurementError(e))+"\n");process.exitCode=1;});

module.exports={assertSavedPrefixRecovery,assertSectionResume,assertFirstComparisonResume,assertSettledComparisonResume,bindSettledComparisonObservation,safeMeasurementError};
