'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const [old,out,head,alternateModel,previousReport,previousReportSha,checkpointDir,checkpointInputSha,checkpointProgressSha]=process.argv.slice(2),source=path.resolve(__dirname,'..'); assert.ok(/^[a-f0-9]{40}$/.test(head)); const runId='run_mxfpo6db_26b912fd5d';
const req=(root,file)=>require(path.join(root,file));
const {decodeEnvelope}=req(source,'orchestrator/durable-primitives.js');
const {contentHash,stableStringify}=req(source,'orchestrator/durable-contracts.js');
const {loadDurableAnalysisInput}=req(source,'server/control/durable-workflow-input.js');
const {loadDurableWorkflowStage}=req(source,'server/control/durable-workflow-stage.js');
function find(dir,name){const out=[];for(const ent of fs.readdirSync(dir,{withFileTypes:true})){if(ent.isSymbolicLink())continue;const p=path.join(dir,ent.name);if(ent.isDirectory())out.push(...find(p,name));else if(ent.name===name)out.push(p);}return out;}
const states=find(old,runId+'.json').filter(p=>path.basename(path.dirname(p))==='run-state-v2');assert.equal(states.length,1);
const root=fs.realpathSync(path.resolve(path.dirname(states[0]),'../..'));
const read=(ref,opts={})=>{const p=fs.realpathSync(path.resolve(root,ref));assert.ok(p.startsWith(root+path.sep));return decodeEnvelope(fs.readFileSync(p),{expectedSchema:opts.expectedSchema??null});};
const authority={readDurableRecord:read};const state=decodeEnvelope(fs.readFileSync(states[0]));assert.equal(state.generation,26);assert.equal(state.job_status,'BLOCKED');
const manifest=read('durable/execution-manifest/'+state.execution_ref.manifest_id+'.json'),refs=manifest.workflow_input_refs;
const input=loadDurableAnalysisInput({authority,recordPath:refs.analysis_input});assert.equal(input.record.run_id,runId);assert.equal(input.payload.execution_profile,'PERSONAL_DEVELOPMENT');assert.deepEqual(input.payload.research_roles,['code_scout']);
const pin=manifest.policy_refs.personal_scout_checkpoint_recovery;assert.equal(pin.input_digest,input.record.payload_digest);assert.equal(pin.checkpoint_ref,refs[pin.work_item_key]);
const stage=loadDurableWorkflowStage({authority,recordPath:pin.checkpoint_ref,expectedKey:pin.work_item_key}).payload;assert.equal(stage.binding.slice(0,40),pin.work_item_key.slice(11));
const repo=fs.realpathSync(state.project_dir),revision=manifest.snapshot_refs.repository_snapshot_id;
const baseSystem='Code Scout. Return the complete canonical JSON. Preserve every material implementation path, dependency edge, original requirement, observed source quote and unresolved unknown. Be concise without omitting material content or repeating claims.';
const directPolicy=' Direct source inspection: relevant_files contains repository-relative implementation or configuration paths materially involved in the requested behavior and dependency chain. Distinguish files that IMPLEMENT the requested behavior from files read only to locate, configure a test of, or document it. relevant_files is the implementation scope, not a transcript of every successful source.read. For example, a reproduction script that only invokes the public entry and a manifest that only names a test script belong in excluded_files if neither defines the requested runtime behavior. Do include a test or manifest when the actual task concerns its own behavior or its settings materially change the implementation. Keep all actual tool receipts regardless of this classification. A lexical dependency candidate is a locator, not a proven call edge. Trace actual symbols and call edges. When the task identifies an existing entry file, read that file and trace its outgoing calls before treating the dependency chain as complete. Search for an explicitly missing entry or implementation path; package metadata alone cannot establish an implementation call. Use file:symbol nodes and actual source for each relevant file. If a target cannot be located, perform bounded source.search and report what remains unknown.';
const tail='Use the initial scope only to locate actual source; execute source.read on relevant implementation, including the mismatch file, before returning final JSON.';
function build(src){
 const w=req(src,'server/workflow.js'),runtime=req(src,'server/control/read-only-tool-runtime.js'),registry=req(src,'server/control/evidence-registry.js'),roles=req(src,'server/roles.js');
 assert.equal(w.repositorySnapshotId(repo,{allowMissingGitMarker:true}),revision);
 const original=input.payload.raw_request,failure=input.payload.failure;let task=original;try{const x=JSON.parse(original);if(x&&typeof x==='object'&&!Array.isArray(x)&&typeof x.task==='string'&&typeof x.contract==='string'&&x.contract.trim())task=x;}catch{}
 const rawInitial=runtime.initialInvestigationEvidence(repo,{request:original||failure?.message,failure,checks:[],preferNamedSource:true});
 const initial=w.addBoundedTestDependencyEvidence(repo,rawInitial),records=registry.registerEvidenceList('LOCAL_RUNTIME',[...(input.payload.local_evidence||[]),...initial.records]),ids=registry.evidenceIds(records);
 const scope={...initial.scope,repository_revision:revision,known_evidence_ids:ids},promptEvidence=w.codeScoutEvidencePromptView(records,repo,revision),projected=promptEvidence.some(x=>x?.omission_reason==='BOUNDED_SOURCE_READ');
 const recoveryPolicy=manifest.policy_refs?.g3_code_scout_truncation_recovery_used===true?' Previous output reached the generation limit and was discarded. Return the complete canonical role JSON, with each distinct material path, call edge, mismatch, exclusion and unknown represented once. Use exact path/symbol references instead of repeating source snippets or long narratives. Preserve all material evidence, uncertainty and required fields. Do not add a transcript, duplicate entries or prose outside JSON.':'';
 const system=(projected?baseSystem+' For PARTIAL source projections, source is a repository-relative path and version is its SHA-256. Use the existing source.read tool for omitted bytes when needed; never infer omitted source.':baseSystem)+recoveryPolicy+directPolicy+'\n'+tail;
 const user=JSON.stringify({task,failure,evidence:promptEvidence,initial_scope:scope,dap_hint:null});
 const model=roles.personalRoleModelForPlan('code_scout',input.payload.execution_profile,input.payload.command_plan?.candidate),preferred=roles.executionModelForRole('code_scout',input.payload.execution_profile);
 const route={executionModel:model,...(model!==preferred?{personalModelOverride:model}:{})};
 const packet={role:'code_scout',system,user,baseEvidenceIds:ids,registeredEvidence:records,route,thinkingOverride:null};
 const raw=contentHash(packet),canonical=contentHash({...packet,user:stableStringify(JSON.parse(user))});
 const sorted=JSON.stringify({task,failure,evidence:JSON.parse(stableStringify(promptEvidence)),initial_scope:JSON.parse(stableStringify(scope)),dap_hint:null});
 const sortedInner=contentHash({...packet,user:sorted});
 return {user,system,records,ids,route,raw,canonical,sortedInner,expectedContract:typeof task==='object'?task.contract:null};
}
async function main(){
 const p=build(source);
 const {assertToolResultIntegrity}=req(source,'server/control/read-only-tool-runtime.js');
 const {collectEvidenceIds,mergeEvidenceIds,scoutSourceIssues}=req(source,'server/control/tool-loop.js');
 const {evidencePromptView}=req(source,'server/workflow.js');
 const {makeScoutContinuationInvoke,beginScoutSourceProofRepair}=req(source,'server/control/role-work-item/adapters/code-scout-work-item-adapter.js');
 const {createPersonalReviewerBenchmarkAdapter}=req(source,'server/control/local-reviewer-benchmark.js');
 const {assertExecutionRouteBinding}=req(source,'server/control/durable-workflow-input.js');
 const {getRoleModule}=req(source,'server/role-modules/index.js');
 const observations=stage.state.observations,tools=observations.flatMap(o=>o.results.map(i=>i.result));
 for(const r of tools)if(r.status==='OK')assertToolResultIntegrity(r);
 assert.equal(tools.filter(r=>r.tool==='source.read'&&r.status==='OK').length,8);
 assert.equal(tools.filter(r=>r.tool==='source.search'&&r.status==='OK').length,1);
 let ids=mergeEvidenceIds(p.ids,collectEvidenceIds(observations));
 const {restoreSavedScoutProofSpans,restoreSavedScoutNavigation,validateScoutProofExtension}=req(source,'server/control/scout-proof-acquire-port.js');
 const savedSpansFile=process.env.LORD_R2_SAVED_SPANS_FILE,savedSpansSha=process.env.LORD_R2_SAVED_SPANS_SHA256;
 assert.equal(Boolean(savedSpansFile),Boolean(savedSpansSha));
 const supplement=savedSpansFile?restoreSavedScoutProofSpans({observations,bytes:fs.readFileSync(savedSpansFile),sha256:savedSpansSha,runId,revision}):null;
 let proofObservations=supplement?.observations??observations;
 // The actual direct-role answer is a different measurement contract from
 // the reconstructed original role envelope. Authenticate both original
 // files and the saved source receipts before allowing it to enter repair.
 const directNames=["BINDING_FILE","BINDING_SHA256","RESULT_FILE","RESULT_SHA256","PROOF_FILE","PROOF_SHA256"];
 const directValues=directNames.map(k=>process.env["LORD_R2_DIRECT_"+k]);
 let direct=null;
 if(directValues.some(Boolean)){
  assert.ok(directValues.every(Boolean));assert.ok(!previousReport&&!checkpointDir&&!alternateModel&&!supplement);
  const [bf,bh,rf,rh,pf,ph]=directValues,sha=b=>crypto.createHash("sha256").update(b).digest("hex");
  const checked=(file,h)=>{assert.match(h,/^[a-f0-9]{64}$/);const b=fs.readFileSync(file);assert.equal(sha(b),h);return JSON.parse(b);};
  const bind=checked(bf,bh),prior=checked(rf,rh),saved=checked(pf,ph);
  assert.equal(bind.authority,"SAVED_SOURCE_DIRECT_ROLE_ONLY");assert.equal(prior.authority,bind.authority);
  assert.equal(bind.original_run,runId);assert.equal(prior.original_run,runId);assert.equal(bind.input_digest,input.record.payload_digest);
  assert.equal(bind.prior_progress_sha256,ph);assert.equal(prior.formal_acceptance,false);
  assert.equal(prior.envelope.status,"COMPLETE");assert.deepEqual(prior.validated,prior.envelope.result);
  assert.equal(prior.weight_identity?.gate_model,bind.model);
  assert.ok(Array.isArray(saved.proof_observations));
  validateScoutProofExtension(observations,saved.proof_observations);
  proofObservations=saved.proof_observations;ids=mergeEvidenceIds(ids,collectEvidenceIds(proofObservations));
  const actual=JSON.parse(bind.user);assert.equal(actual.source_revision,revision);
  assert.ok(actual.original_task&&typeof actual.original_task.task==="string"&&typeof actual.original_task.contract==="string");
  assert.ok(Array.isArray(actual.verified_excerpts)&&actual.verified_excerpts.length);
  assert.deepEqual(actual.registered_evidence_ids,actual.verified_excerpts.map(e=>e.evidence_id));
  const receipts=proofObservations.flatMap(o=>o.results.map(x=>x.result));
  for(const e of actual.verified_excerpts){
   const r=receipts.find(x=>x.evidence_id===e.evidence_id);
   assert.ok(r&&r.tool==="source.read"&&r.status==="OK");assertToolResultIntegrity(r);
   assert.equal(r.data.path,e.path);assert.equal(r.data.sha256,e.source_sha256);
   const offset=e.offset_chars-(r.data.offset_chars??0);
   assert.ok(Number.isSafeInteger(offset)&&offset>=0&&typeof e.source_excerpt==="string"&&e.source_excerpt.length);
   assert.equal(r.data.content.slice(offset,offset+e.source_excerpt.length),e.source_excerpt);
  }
  assert.ok(typeof bind.system==="string"&&bind.system.trim());
  p.system=bind.system;p.user=JSON.stringify({task:actual.original_task});p.expectedContract=actual.original_task.contract;
  direct={candidate:prior.validated,model:bind.model,binding_sha256:bh,result_sha256:rh,proof_sha256:ph,
    verified_excerpt_count:actual.verified_excerpts.length,verified_excerpts:actual.verified_excerpts,original_user_sha256:sha(Buffer.from(bind.user))};
 }
 const packet={task:{original_system:p.system,original_user:p.user,completed_tool_observations:direct?proofObservations:observations,registered_tool_evidence:[],...(!direct&&stage.source_proof_issues?.length?{unresolved_source_proof_issues:stage.source_proof_issues}:{})},registered_evidence:evidencePromptView(p.records)};
 const aiCore=createPersonalReviewerBenchmarkAdapter();assertExecutionRouteBinding(input.payload,aiCore.local_role_route_binding);
 const originalRoute=p.route;
 // An explicit independent model comparison may use another already admitted
 // resident specialist; the original Run and its route binding never change.
 const roles=req(source,'server/roles.js');
 if(alternateModel!==undefined){
  assert.ok(roles.PERSONAL_SPECIALIST_MODELS.includes(alternateModel)&&alternateModel!==originalRoute.executionModel);
  p.route={executionModel:alternateModel,personalModelOverride:alternateModel};
 }
 if(direct){
  assert.ok(roles.PERSONAL_SPECIALIST_MODELS.includes(direct.model));
  p.route={executionModel:direct.model,...(direct.model!==roles.executionModelForRole("code_scout",input.payload.execution_profile)?{personalModelOverride:direct.model}:{})};
 }
 const roleBindingMatch=!direct&&[p.raw,p.canonical,p.sortedInner].includes(stage.binding);
 const info={authority:'SAVED_EVIDENCE_INDEPENDENT_MEASUREMENT_ONLY',head,runId,original_input_digest:input.record.payload_digest,original_role_binding_match:roleBindingMatch,original_role_binding_mismatch_reason:roleBindingMatch?null:'checkpoint binding is contentHash(callReadOnlyRole roleInput) with workflow scout system/joins; harness rebuild omits hintProtocol tails and uses a measurement packet, not the identical roleInput envelope',packet_digest:contentHash(packet),source_ids:tools.filter(r=>r.status==='OK').map(r=>r.evidence_id),source_hashes:tools.filter(r=>r.status==='OK').map(r=>r.integrity.result_sha256),model:p.route.executionModel,original_model:originalRoute.executionModel,independent_model_comparison:alternateModel!==undefined,source_reacquisition_count:0};
 if(direct)Object.assign(info,{authority:"SAVED_SOURCE_DIRECT_ROLE_REPAIR_MEASUREMENT_ONLY",original_role_binding_match:false,
  original_role_binding_mismatch_reason:"Authenticated direct-role answer repaired against saved original receipts; not an identical production role envelope",
  direct_binding_sha256:direct.binding_sha256,direct_result_sha256:direct.result_sha256,direct_proof_sha256:direct.proof_sha256,
  direct_original_user_sha256:direct.original_user_sha256,direct_verified_excerpt_count:direct.verified_excerpt_count,
  direct_verified_projection_digest:contentHash(direct.verified_excerpts),direct_verified_projection_chars:direct.verified_excerpts.reduce((n,e)=>n+e.source_excerpt.length,0),
  final_proof_evidence_ids:collectEvidenceIds(proofObservations)});
 if(supplement)Object.assign(info,{saved_source_spans_sha256:savedSpansSha,supplemental_source_ids:supplement.evidence_ids,supplemental_source_hashes:proofObservations.slice(observations.length).flatMap(o=>o.results.map(x=>x.result.integrity.result_sha256))});
 const prompt={system:'Role: code_scout. Continue the exact original assigned work item. Return the canonical work-item envelope with all material evidence and unknowns; no tools or mutation.',user:JSON.stringify(packet)};
 let calls=0,progress={},result;const started=Date.now();
 if(direct){
  const issues=scoutSourceIssues(direct.candidate,proofObservations,p.expectedContract,p.user,p.records);
  assert.ok(issues.length);progress=beginScoutSourceProofRepair(prompt,ids,p.records,direct.candidate);
  info.prior_direct_source_proof_issues=issues;
 }else if(previousReport){
  assert.match(previousReportSha||"",/^[a-f0-9]{64}$/);const bytes=fs.readFileSync(previousReport);
  assert.equal(crypto.createHash("sha256").update(bytes).digest("hex"),previousReportSha);
  const prior=JSON.parse(bytes);assert.equal(prior.authority,info.authority);assert.equal(prior.status,"COMPLETE");
  for(const k of ["runId","original_input_digest","packet_digest","source_ids","source_hashes","model","original_model","independent_model_comparison"])assert.deepEqual(prior[k],info[k]);
  assert.ok(Number.isSafeInteger(prior.calls)&&prior.calls>0);assert.ok(Array.isArray(prior.source_proof_issues));
  const currentIssues=scoutSourceIssues(prior.result,observations,p.expectedContract,p.user,p.records);
  assert.ok(currentIssues.length);
  // A hash-verified completed measurement may predate the explicit quote
  // contract. Keep its diagnostics and accept only the known additive checks.
  const key=x=>stableStringify(x),previous=new Set(prior.source_proof_issues.map(key)),current=new Set(currentIssues.map(key));
  assert.ok([...previous].every(x=>current.has(x)));
  assert.ok(currentIssues.every(x=>previous.has(key(x))||["REQUIRED_SOURCE_QUOTE_MISSING","CLAIM_SOURCE_REVISION_CONFLICT","CLAIM_SOURCE_QUOTE_MISMATCH"].includes(x.reason)));
  progress=beginScoutSourceProofRepair(prompt,ids,p.records,prior.result);
  Object.assign(info,{prior_measurement_sha256:previousReportSha,prior_measurement_head:prior.head,prior_measurement_calls:prior.calls});
 }else assert.equal(previousReportSha,undefined);
 if(checkpointDir){
  assert.ok(previousReport);const readChecked=(file,sha)=>{assert.match(sha||"",/^[a-f0-9]{64}$/);const bytes=fs.readFileSync(path.join(checkpointDir,file));assert.equal(crypto.createHash("sha256").update(bytes).digest("hex"),sha);return JSON.parse(bytes);};
  const checkpointInput=readChecked("measurement-input.json",checkpointInputSha),saved=readChecked("measurement-progress.json",checkpointProgressSha);
  for(const k of ["authority","runId","original_input_digest","packet_digest","source_ids","source_hashes","model","original_model","independent_model_comparison","prior_measurement_sha256"])assert.deepEqual(checkpointInput[k],info[k]);
  assert.equal(saved.status,"CONTINUE");assert.ok(Number.isSafeInteger(saved.calls)&&saved.calls>0);assert.equal(saved.progress.scout_recovery.binding,progress.scout_recovery.binding);
  const repair=saved.progress.scout_recovery.proof_repair;assert.ok(repair?.issues?.length);
  if(saved.proof_observations){
   for(const k of ["saved_source_spans_sha256","supplemental_source_ids","supplemental_source_hashes"])assert.deepEqual(checkpointInput[k],info[k]);
   validateScoutProofExtension(proofObservations,saved.proof_observations);proofObservations=saved.proof_observations;
   assert.deepEqual(scoutSourceIssues(repair.candidate,proofObservations,p.expectedContract,p.user,p.records),repair.issues);
  }else{
   assert.equal(checkpointInput.saved_source_spans_sha256,undefined);
   assert.deepEqual(scoutSourceIssues(repair.candidate,observations,p.expectedContract,p.user,p.records),repair.issues);
  }
  progress=saved.progress;Object.assign(info,{resumed_checkpoint_input_sha256:checkpointInputSha,resumed_checkpoint_progress_sha256:checkpointProgressSha,resumed_checkpoint_calls:saved.calls});
 }else{assert.equal(checkpointInputSha,undefined);assert.equal(checkpointProgressSha,undefined);}
 const blockedFile=process.env.LORD_R2_BLOCKED_PROGRESS_FILE,blockedSha=process.env.LORD_R2_BLOCKED_PROGRESS_SHA256,navFile=process.env.LORD_R2_NAVIGATION_FILE,navSha=process.env.LORD_R2_NAVIGATION_SHA256;
 assert.equal(Boolean(blockedFile),Boolean(blockedSha));assert.equal(Boolean(navFile),Boolean(navSha));
 if(direct)assert.ok(!blockedFile&&!navFile&&!checkpointDir);
 if(blockedFile){
  const bytes=fs.readFileSync(blockedFile);assert.equal(crypto.createHash("sha256").update(bytes).digest("hex"),blockedSha);
  const saved=JSON.parse(bytes);assert.equal(saved.status,"BLOCKED");assert.ok(checkpointDir&&Array.isArray(saved.proof_observations));
  validateScoutProofExtension(proofObservations,saved.proof_observations);proofObservations=saved.proof_observations;
  info.blocked_progress_sha256=blockedSha;
 }
 if(navFile){
  const saved=restoreSavedScoutNavigation({observations:proofObservations,bytes:fs.readFileSync(navFile),sha256:navSha,runId});
  proofObservations=saved.observations;info.navigation_sha256=navSha;info.navigation_evidence_ids=saved.evidence_ids;
 }
 fs.writeFileSync(path.join(out,'measurement-input.json'),JSON.stringify(info)+'\n',{flag:'wx',mode:0o600});
 const {runScoutProofAcquire}=req(source,'server/control/scout-proof-acquire-port.js');
 const {createReadOnlyToolRuntime}=req(source,'server/control/read-only-tool-runtime.js');
 const {RepoPolicy}=req(source,'server/repo-policy.js');
 const {compileInvocation}=req(source,'server/control/invocation-compiler.js');
 const scoutSkills=compileInvocation('code_scout',{task:JSON.parse(p.user).task}).selected_skill_ids;
 const proofRuntime=createReadOnlyToolRuntime({repo,repoPolicy:new RepoPolicy({workspaceRoot:process.env.DEBUG_AI_WORKSPACE_ROOT||path.dirname(source)})});
 const scoutProofAcquire=async({issues,observations})=>{
  const result=await runScoutProofAcquire({execute:({tool,arguments:args})=>proofRuntime.execute({role:'code_scout',selectedSkillIds:scoutSkills,tool,arguments:args}),repoPath:proofRuntime.repo,issues,observations});
  validateScoutProofExtension(proofObservations,result.observations);proofObservations=result.observations;return result;
 };
 let sourceReacquisitionCount=0;
 const invoke=makeScoutContinuationInvoke(async prompt=>{
  calls++;const startedCall=Date.now(),data=JSON.parse(prompt.user),binding={call:calls,user_sha256:crypto.createHash('sha256').update(prompt.user).digest('hex'),phase:data.implementation_file?'QUOTE_SUPPLEMENT':data.proof_repair_feedback?'PROOF_CORRECTION':data.source_proof_issues?'PROOF_REPAIR':'OTHER'};
  try{const r=await getRoleModule('code_scout').execution.invokeDirect({aiCore,...p.route,...prompt,scoutWorkItem:true});
   fs.appendFileSync(path.join(out,'measurement-calls.jsonl'),JSON.stringify({...binding,duration_ms:Date.now()-startedCall,content:r.content})+'\n',{mode:0o600});
   return JSON.parse(r.content);
  }catch(e){fs.appendFileSync(path.join(out,'measurement-failures.jsonl'),JSON.stringify({...binding,duration_ms:Date.now()-startedCall,code:e.code??'FAILED',http_status:e.meta?.status??null,token_budget:e.meta?.upstream_token_budget??null})+'\n',{mode:0o600});throw e;}
 },ids,p.records,scoutProofAcquire,n=>{sourceReacquisitionCount+=n;},()=>proofObservations,direct?.verified_excerpts??null);
 do{
  result=await invoke(prompt,{previousProgress:progress});
  progress=result.progress||{};
  const dest=path.join(out,'measurement-progress.json'),temp=dest+'.tmp';
  fs.writeFileSync(temp,JSON.stringify({calls,status:result.status,progress,proof_observations:proofObservations})+'\n',{mode:0o600});
  fs.renameSync(temp,dest);
 }while(result.status==='CONTINUE');
 const issues=result.status==='COMPLETE'?scoutSourceIssues(result.result,proofObservations,p.expectedContract,p.user,p.records):null;
 const report={...info,final_proof_evidence_ids:collectEvidenceIds(proofObservations),source_reacquisition_count:sourceReacquisitionCount,calls,duration_ms:Date.now()-started,status:result.status,result:result.result||null,reason:result.reason||null,source_proof_issues:issues};
 fs.writeFileSync(path.join(out,'measurement-result.json'),JSON.stringify(report)+'\n',{flag:'wx',mode:0o600});
 console.log(JSON.stringify({status:report.status,calls,duration_ms:report.duration_ms,source_proof_issues:issues,source_reacquisition_count:sourceReacquisitionCount}));
}
main().catch(e=>{console.error(JSON.stringify({code:String(e.code||e.message||'FAILED').split(':')[0],proof_diagnostic:/^SCOUT_RECOVERY_SOURCE_PROOF_INCOMPLETE:[A-Z_]+$/.test(e.message||'')?e.message.split(':')[1]:null,http_status:e.meta?.status??null,upstream_reported_code:e.meta?.upstream_reported_code??null,token_budget:e.meta?.upstream_token_budget??null}));process.exitCode=1;});
