"use strict";
const fs=require("node:fs");
const path=require("node:path");
const C=require("../orchestrator/contracts.js");
const {compileInstruction}=require("../orchestrator/block-core.js");
const {Store}=require("../orchestrator/store.js");
const {StateMachine}=require("../orchestrator/state-machine.js");
const {CommitProtocol,makeCommitId}=require("../orchestrator/commit-protocol.js");
const {makeRunStateV2,validateRunStateV2,validateExecutionManifest,contentHash}=require("../orchestrator/durable-contracts.js");
const {makeInitialManifest,evolveManifest,digestManifest,applyPersonalBudgetEvent}=require("../orchestrator/execution-manifest.js");
const {normalizeChatOrigin,workflowInputPath,loadDurableAnalysisInput}=require("./control/durable-workflow-input.js");
const {PERSONAL_DIRECT_ROLES}=require("./roles.js");
// Bind only newly admitted personal input. Historical runs keep their
// original manifests; never retroactively claim a policy was applied.
function personalControlPolicy(manifest,inputRecord){
  const compiler=require("./control/invocation-compiler.js"),roles=require("./control/role-contracts.js"),skills=require("./control/skill-registry.js"),risk=require("./control/tool-risk.js");
  return {schema:"debugai.personal-control-policy/v1",input_ref:manifest.workflow_input_refs.analysis_input,input_digest:inputRecord.payload_digest,repository_revision:manifest.snapshot_refs?.repository_snapshot_id??null,route_binding:inputRecord.payload.execution_route_binding??null,master_policy_version:compiler.PERSONAL_MASTER_PROMPT_VERSION,master_policy_hash:compiler.PERSONAL_MASTER_PROMPT_HASH,role_contract_digest:contentHash(roles.ROLE_CONTRACTS),skill_contract_digest:contentHash(skills.SKILLS),tool_risk_digest:contentHash(risk.TOOL_RULES),budget_policy_digest:contentHash(manifest.budget_policy)};
}
function assertPersonalPolicyPreserved(previous,next){
  const pinned=previous.policy_refs?.personal_control_policy;
  if(!pinned)return;
  if(contentHash(next.policy_refs?.personal_control_policy??null)!==contentHash(pinned)||
     next.workflow_input_refs?.analysis_input!==pinned.input_ref||
     (next.snapshot_refs?.repository_snapshot_id??null)!==pinned.repository_revision||
     contentHash(next.budget_policy)!==pinned.budget_policy_digest)
    throw chatOriginError("PERSONAL_CONTROL_POLICY_BINDING_MISMATCH");
}
const CHAT_ORIGIN_RECEIPT_SCHEMA="debugai.chat-origin-receipt/v1";
function chatOriginDigest(origin){const value=normalizeChatOrigin(origin);if(!value)throw new Error("CHAT_ORIGIN_REQUIRED");return contentHash(value);}
function chatOriginReceiptPath(origin){return `durable/chat-origin-receipt/${chatOriginDigest(origin)}.json`;}
function chatOriginError(code){return Object.assign(new Error(code),{code});}
function validateChatReceipt(record,origin){
  if(!record||record.schema!==CHAT_ORIGIN_RECEIPT_SCHEMA||record.origin_digest!==chatOriginDigest(origin)||
     !/^[A-Za-z0-9_-]{1,200}$/.test(record.accepted_run_id||"")||
     !/^[a-f0-9]{64}$/.test(record.request_digest||"")||!/^[a-f0-9]{64}$/.test(record.input_digest||"")||
     typeof record.project_dir!=="string"||!path.isAbsolute(record.project_dir)||
     typeof record.project_id!=="string"||!record.project_id||
     typeof record.input_ref!=="string"||!record.input_ref.startsWith(`durable/workflow-data/${record.accepted_run_id}/`))
    throw chatOriginError("CHAT_ORIGIN_RECEIPT_INVALID");
  return record;
}
const {assertRepositoryRevisionGate}=require("./control/repository-revision-gate.js");
const {repositorySnapshotId}=require("./control/repository-snapshot.js");
const {resolveRetryConditionContext,finalizeAutonomousExecutionFailure}=require("./control/durable-execution-failure.js");

const RECOVERABLE_JOB_STATUSES=new Set(["QUEUED","RUNNING","RETRY_WAIT","PAUSED"]);
const TERMINAL_JOB_STATUSES=new Set(["DONE","CANCELLED","BLOCKED","FAILED"]);
const GC_PLAN_SCHEMA="debugai.durable-gc-plan/v1";
function gcPlanPath(runId){const id=String(runId||"");if(!/^[A-Za-z0-9._-]{1,200}$/.test(id))throw new Error("RUN_ID_INVALID");return`gc-plan/${id}.json`;}
function normalizeRepositorySnapshotId(value){if(value===null||value===undefined)return null;const text=String(value).trim();if(!text||text.length>200)throw new Error("DURABLE_REPOSITORY_SNAPSHOT_ID_INVALID");return text;}
function tryRepositorySnapshotId(projectDir,options={}){
  try{return repositorySnapshotId(path.resolve(String(projectDir||"")),options);}catch{return null;}
}

class RunAuthority{
  constructor({runtimeRoot,repoPolicy=null,durableIo=null}={}){if(!runtimeRoot)throw new Error("RUNTIME_ROOT_REQUIRED");this.store=new Store(path.join(runtimeRoot,"authority"));this.machine=new StateMachine({store:this.store});this.repoPolicy=repoPolicy;this.durableCommitTails=new Map();this.chatOriginIndex=null;this.pendingChatOrigins=new Set();this.commitProtocol=durableIo?new CommitProtocol({io:durableIo}):null;}
  start({rawRequest,repo,projectId}={}){
    const projectDir=this.repoPolicy?this.repoPolicy.assertRepo(repo):path.resolve(String(repo||process.cwd()));
    const plan=compileInstruction(String(rawRequest||"")),request=plan.request;
    this.store.saveRequest(request);
    const run=C.makeRunState({request_hash:request.request_hash,project_dir:projectDir,project_id:String(projectId||path.basename(projectDir))});
    this.store.saveRunState(run);
    this.store.saveBlocks(run.run_id,plan.blocks,request);
    return run;
  }
  load(runId){const run=this.store.loadRunState(String(runId||""));if(!run)throw new Error("RUN_NOT_FOUND");return run;}
  transition(runOrId,next){const run=typeof runOrId==="string"?this.load(runOrId):runOrId;return this.machine.transition(run,next);}
  durableEnabled(){return this.commitProtocol!==null;}
  _requireDurable(){if(!this.commitProtocol)throw new Error("DURABLE_AUTHORITY_NOT_CONFIGURED");return this.commitProtocol;}
  // Reserve the transport UUID before planning using the existing durable writer.
  bindPersonalDevelopmentRequest({requestId,repo,rawRequest,role=null,claim=false}={}){
    if((role!==null&&!PERSONAL_DIRECT_ROLES.includes(role))||typeof requestId!=="string"||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(requestId)||typeof rawRequest!=="string"||!rawRequest.trim())
      throw chatOriginError("PERSONAL_DEVELOPMENT_REQUEST_INVALID");
    const projectDir=this.repoPolicy?this.repoPolicy.assertRepo(repo):path.resolve(repo);
    const request=C.makeRequest({raw:rawRequest}),schema="debugai.personal-development-request/v1";
    const recordPath=`durable/personal-development-request/${requestId}.json`;
    const prior=this.readDurableRecord(recordPath,{expectedSchema:schema,allowMissing:true});
    if(prior){
      if(prior.schema!==schema||prior.request_id!==requestId||typeof prior.project_dir!=="string"||!/^[a-f0-9]{64}$/.test(prior.request_hash||""))
        throw chatOriginError("PERSONAL_DEVELOPMENT_RECEIPT_INVALID");
      if(prior.project_dir!==projectDir||prior.request_hash!==request.request_hash||(prior.role??null)!==role)
        throw chatOriginError("PERSONAL_DEVELOPMENT_REQUEST_CONFLICT");
      return prior;
    }
    if(!claim)return null;
    this.store.saveRequest(request);
    const snapshot=repositorySnapshotId(projectDir,{allowMissingGitMarker:Boolean(this.repoPolicy)});
    const record={schema,request_id:requestId,project_dir:projectDir,request_hash:request.request_hash,repository_snapshot_id:snapshot,admission_intent_version:1,...(role===null?{}:{role})};
    this._requireDurable().io.writeImmutableRecord(recordPath,record);
    return record;
  }
  // Reuse the same protected durable writer and original request store.
  personalDevelopmentRequests(){
    const io=this._requireDurable().io;
    return io.listFiles("durable/personal-development-request",{allowMissing:true}).map(file=>{
      const record=io.readRecord(file.relative,{expectedSchema:"debugai.personal-development-request/v1"});
      const original=this.store.loadRequest(record.request_hash);
      if(!original||original.request_hash!==record.request_hash||file.relative!==`durable/personal-development-request/${record.request_id}.json`)
        throw chatOriginError("PERSONAL_DEVELOPMENT_RECEIPT_INVALID");
      return {request_id:record.request_id,repo:record.project_dir,request:original.raw,...(record.role===undefined?{}:{role:record.role})};
    });
  }
  assertPersonalDevelopmentRevision(record){
    if(!record?.repository_snapshot_id)throw chatOriginError("PERSONAL_DEVELOPMENT_RECEIPT_REVISION_UNBOUND");
    const current=repositorySnapshotId(record.project_dir,{allowMissingGitMarker:Boolean(this.repoPolicy)});
    if(current!==record.repository_snapshot_id)throw chatOriginError("PERSONAL_DEVELOPMENT_REPOSITORY_REVISION_MISMATCH");
    return current;
  }
  // Existing UUID receipt plus an immutable before-effect intent. The old
  // pre-intent schema does not prove that an interrupted Planner never ran.
  personalDevelopmentAdmissionIntent(binding,{claim=false}={}){
    const id=binding?.request_id;
    if(typeof id!=="string"||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(id))
      throw chatOriginError("PERSONAL_DEVELOPMENT_REQUEST_INVALID");
    const current=this.readDurableRecord(`durable/personal-development-request/${id}.json`,{expectedSchema:"debugai.personal-development-request/v1"});
    if(current.request_id!==id||contentHash(current)!==contentHash(binding))throw chatOriginError("PERSONAL_DEVELOPMENT_RECEIPT_INVALID");
    if(!Object.hasOwn(current,"admission_intent_version"))return "HISTORICAL_UNKNOWN";
    if(current.admission_intent_version!==1)throw chatOriginError("PERSONAL_DEVELOPMENT_RECEIPT_INVALID");
    const schema="debugai.personal-development-admission-intent/v1",recordPath=`durable/personal-development-admission-intent/${id}.json`,expected={schema,request_id:id,request_binding_digest:contentHash(current)};
    const prior=this.readDurableRecord(recordPath,{expectedSchema:schema,allowMissing:true});
    if(prior!==null){
      if(contentHash(prior)!==contentHash(expected))throw chatOriginError("PERSONAL_DEVELOPMENT_RECEIPT_INVALID");
      return "INTENT_PRESENT";
    }
    if(!claim)return "NOT_STARTED";
    this._requireDurable().io.writeImmutableRecord(recordPath,expected);
    return "CLAIMED";
  }
  personalDevelopmentOutcome(requestId,outcome=null){
    if(typeof requestId!=="string"||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(requestId))
      throw chatOriginError("PERSONAL_DEVELOPMENT_REQUEST_INVALID");
    const schema="debugai.personal-development-outcome/v1",recordPath=`durable/personal-development-outcome/${requestId}.json`;
    const prior=this.readDurableRecord(recordPath,{expectedSchema:schema,allowMissing:true});
    if(prior){
      if(prior.request_id!==requestId||prior.outcome?.request_id!==requestId||prior.outcome?.run_id!==null||prior.outcome?.complete!==false)
        throw chatOriginError("PERSONAL_DEVELOPMENT_RECEIPT_INVALID");
      return prior.outcome;
    }
    if(outcome===null)return null;
    if(outcome.request_id!==requestId||outcome.run_id!==null||outcome.complete!==false)
      throw chatOriginError("PERSONAL_DEVELOPMENT_RECEIPT_INVALID");
    this._requireDurable().io.writeImmutableRecord(recordPath,{schema,request_id:requestId,outcome});
    return outcome;
  }
  reserveDurableCommitId(){this._requireDurable();return makeCommitId();}
  readDurableRecord(recordPath,{expectedSchema=null,allowMissing=false}={}){return this._requireDurable().readRecord(recordPath,{expectedSchema,allowMissing});}
  listDurableRunRecords(runId,{maxEntries=100000}={}){const protocol=this._requireDurable(),id=String(runId||"");if(!id)throw new Error("RUN_ID_REQUIRED");const out=[];for(const file of protocol.io.listFiles("durable",{allowMissing:true,maxEntries})){const record=protocol.io.readRecord(file.relative);if(record&&typeof record==="object"&&record.run_id===id)out.push({path:file.relative,record,byte_length:file.byte_length,mtime_ms:file.mtime_ms});}return out.sort((a,b)=>a.path.localeCompare(b.path));}
  removeDurableRecord(recordPath){return this._requireDurable().io.removeFile(recordPath);}
  writeGcPlan(plan){if(!plan||plan.schema!==GC_PLAN_SCHEMA||typeof plan.run_id!=="string")throw new Error("DURABLE_GC_PLAN_INVALID");return this._requireDurable().io.writeImmutableRecord(gcPlanPath(plan.run_id),plan);}
  listGcPlans({maxEntries=10000}={}){const io=this._requireDurable().io;return io.listFiles("gc-plan",{allowMissing:true,maxEntries}).map(file=>io.readRecord(file.relative,{expectedSchema:GC_PLAN_SCHEMA})).sort((a,b)=>a.run_id.localeCompare(b.run_id));}
  removeGcPlan(runId){return this._requireDurable().io.removeFile(gcPlanPath(runId));}
  removeLegacyRunIndex(runId){const id=String(runId||"");if(!/^[A-Za-z0-9_-]{1,200}$/.test(id))throw new Error("RUN_ID_INVALID");const file=path.join(this.store.dirs.run,`${id}.json`);let stat;try{stat=fs.lstatSync(file);}catch(error){if(error?.code==="ENOENT")return false;throw error;}if(!stat.isFile()||stat.isSymbolicLink())throw new Error("LEGACY_RUN_INDEX_UNSAFE");fs.unlinkSync(file);return true;}
  async initializeDurable(runOrId,{repositorySnapshotId=null,requireRepositoryBinding=false,initialAnalysisInput=null}={}){
    const protocol=this._requireDurable();const run=typeof runOrId==="string"?this.load(runOrId):runOrId;if(!run||typeof run!=="object"||typeof run.run_id!=="string")throw new Error("RUN_REQUIRED");
    const approvedProjectDir=this.repoPolicy?this.repoPolicy.assertRepo(run.project_dir):run.project_dir;const explicitSnapshot=normalizeRepositorySnapshotId(repositorySnapshotId),currentSnapshot=explicitSnapshot||tryRepositorySnapshotId(approvedProjectDir,{allowMissingGitMarker:Boolean(this.repoPolicy)});if(requireRepositoryBinding&&!currentSnapshot)throw new Error("DURABLE_REPOSITORY_SNAPSHOT_CURRENT_REQUIRED");
    const existing=protocol.loadRunState(run.run_id,{allowMissing:true});
    if(existing!==null){
      if(initialAnalysisInput)throw chatOriginError("CHAT_ORIGIN_INITIAL_STATE_EXISTS");
      validateRunStateV2(existing);const manifest=protocol.loadManifest(existing.execution_ref.manifest_id);validateExecutionManifest(manifest);
      const expectedSnapshot=normalizeRepositorySnapshotId(manifest.snapshot_refs?.repository_snapshot_id||null);
      if(expectedSnapshot!==null&&currentSnapshot!==null)assertRepositoryRevisionGate({expected_snapshot_id:expectedSnapshot,current_snapshot_id:currentSnapshot});
      else if(requireRepositoryBinding)assertRepositoryRevisionGate({expected_snapshot_id:expectedSnapshot,current_snapshot_id:currentSnapshot});
      return{created:false,state:existing,manifest};
    }
    const initial=makeRunStateV2({request_hash:run.request_hash,project_dir:run.project_dir,project_id:run.project_id,generation:0,execution_epoch:0});initial.run_id=run.run_id;validateRunStateV2(initial);
    let manifest=makeInitialManifest({run_id:run.run_id,request_digest:run.request_hash,snapshot_refs:currentSnapshot?{repository_snapshot_id:currentSnapshot}:{},policy_refs:{legacy_state_machine:"orchestrator/state-machine.js"}});
    let immutableRecords=[],runStatePatch={};
    if(initialAnalysisInput){
      const {record,path:ref,payload}=initialAnalysisInput;
      if(!record||record.run_id!==run.run_id||record.kind!=="INPUT_MANIFEST"||
         ref!==workflowInputPath(run.run_id,record.workflow_data_id)||
         contentHash(record.payload)!==record.payload_digest||contentHash(payload)!==record.payload_digest||
         !normalizeChatOrigin(payload.chat_origin))throw chatOriginError("CHAT_ORIGIN_INITIAL_INPUT_INVALID");
      manifest=evolveManifest(manifest,{job:{status:"RUNNING"},workflow_input_refs:{analysis_input:ref},
        workflow_cursor:{step_input_ref:ref},policy_refs:{chat_origin_digest:chatOriginDigest(payload.chat_origin)}});
      if(payload.execution_profile==="PERSONAL_DEVELOPMENT")manifest=evolveManifest(manifest,{policy_refs:{personal_control_policy:personalControlPolicy(manifest,record)}});
      immutableRecords=[{path:ref,record}];runStatePatch={job_status:"RUNNING"};
    }
    if(initialAnalysisInput)this.pendingChatOrigins.add(run.run_id);
    const committed=await protocol.commit({runId:run.run_id,expected:{generation:0,execution_epoch:0},manifest,createIfMissing:true,initialState:initial,immutableRecords,runStatePatch});return{created:true,state:committed.state,manifest};
  }
  loadDurable(runId,{allowMissing=false}={}){const protocol=this._requireDurable();const state=protocol.loadRunState(String(runId||""),{allowMissing});if(state===null&&allowMissing)return null;validateRunStateV2(state);const manifest=protocol.loadManifest(state.execution_ref.manifest_id);validateExecutionManifest(manifest);return{state,manifest};}
  _chatOriginRecord(runId,durable){
    if(!durable)return null;
    const {state,manifest}=durable,ref=manifest.workflow_input_refs?.analysis_input;
    if(!ref){if(manifest.policy_refs?.chat_origin_digest)throw chatOriginError("CHAT_ORIGIN_INPUT_MISSING");return null;}
    const {record,payload}=loadDurableAnalysisInput({authority:this,recordPath:ref});
    if(record.run_id!==runId||ref!==workflowInputPath(runId,record.workflow_data_id)||state.run_id!==runId||manifest.run_id!==runId||state.execution_ref.digest!==manifest.digest||digestManifest(manifest)!==manifest.digest||manifest.request_digest!==state.request_hash)
      throw chatOriginError("CHAT_ORIGIN_RUN_BINDING_MISMATCH");
    const origin=normalizeChatOrigin(payload.chat_origin);
    if(!origin){if(manifest.policy_refs?.chat_origin_digest)throw chatOriginError("CHAT_ORIGIN_INPUT_MISSING");return null;}
    const digest=chatOriginDigest(origin);
    if(manifest.policy_refs?.chat_origin_digest&&manifest.policy_refs.chat_origin_digest!==digest)throw chatOriginError("CHAT_ORIGIN_DIGEST_MISMATCH");
    return {origin,receipt:validateChatReceipt({schema:CHAT_ORIGIN_RECEIPT_SCHEMA,origin_digest:digest,
      accepted_run_id:runId,request_digest:state.request_hash,input_digest:record.payload_digest,input_ref:ref,
      project_dir:state.project_dir,project_id:state.project_id},origin)};
  }
  retainChatOrigin(runId){
    const found=this._chatOriginRecord(runId,this.loadDurable(runId));if(!found)return null;
    this._requireDurable().io.writeImmutableRecord(chatOriginReceiptPath(found.origin),found.receipt);
    if(this.chatOriginIndex)this._rememberChatOrigin(this.chatOriginIndex,found);
    this.pendingChatOrigins.delete(runId);
    return found.receipt;
  }
  _rememberChatOrigin(index,found){
    const digest=found.receipt.origin_digest,id=found.receipt.accepted_run_id;
    if(index.has(digest)&&index.get(digest)!==id)throw chatOriginError("CHAT_ORIGIN_AMBIGUOUS");
    index.set(digest,id);
  }
  findChatOrigin(origin){
    const wanted=normalizeChatOrigin(origin);if(!wanted)return null;
    const digest=chatOriginDigest(wanted),ref=chatOriginReceiptPath(wanted),stored=this.readDurableRecord(ref,{expectedSchema:CHAT_ORIGIN_RECEIPT_SCHEMA,allowMissing:true});
    if(stored){
      const receipt=validateChatReceipt(stored,wanted),live=this.loadDurable(receipt.accepted_run_id,{allowMissing:true});
      if(live){const actual=this._chatOriginRecord(receipt.accepted_run_id,live);if(!actual||contentHash(actual.receipt)!==contentHash(receipt))throw chatOriginError("CHAT_ORIGIN_RECEIPT_MISMATCH");}
      return {receipt,live};
    }
    // One writer owns this authority. Rebuild legacy bindings once per process;
    // reconcile only unresolved initial commits after that. The durable receipt
    // and immutable input remain authoritative, including after archive/GC.
    if(this.chatOriginIndex===null){
      const index=new Map();
      for(const runId of this.listRunIds()){
        const live=this.loadDurable(runId,{allowMissing:true});if(!live)continue;
        const known=live.manifest.policy_refs?.chat_origin_digest;
        if(known!==undefined&&!/^[a-f0-9]{64}$/.test(known))throw chatOriginError("CHAT_ORIGIN_DIGEST_INVALID");
        const actual=this._chatOriginRecord(runId,live);
        if(actual)this._rememberChatOrigin(index,actual);
      }
      this.chatOriginIndex=index;
    }
    for(const runId of this.pendingChatOrigins){
      const live=this.loadDurable(runId,{allowMissing:true});if(!live)continue;
      const actual=this._chatOriginRecord(runId,live);
      if(!actual)throw chatOriginError("CHAT_ORIGIN_INPUT_MISSING");
      this._rememberChatOrigin(this.chatOriginIndex,actual);
      this.pendingChatOrigins.delete(runId);
    }
    const runId=this.chatOriginIndex.get(digest);if(!runId)return null;
    const live=this.loadDurable(runId,{allowMissing:true});
    const actual=this._chatOriginRecord(runId,live);
    if(!actual||actual.receipt.origin_digest!==digest)throw chatOriginError("CHAT_ORIGIN_RECEIPT_MISMATCH");
    return {receipt:actual.receipt,live};
  }
  assertPersonalControlPolicy(runId){
    const {manifest}=this.loadDurable(runId),pinned=manifest.policy_refs?.personal_control_policy;if(!pinned)return null;
    const {record}=loadDurableAnalysisInput({authority:this,recordPath:manifest.workflow_input_refs.analysis_input});
    if(record.run_id!==runId||record.payload.execution_profile!=="PERSONAL_DEVELOPMENT"||contentHash(personalControlPolicy(manifest,record))!==contentHash(pinned))throw chatOriginError("PERSONAL_CONTROL_POLICY_BINDING_MISMATCH");
    return pinned;
  }
  async accountPersonalDispatch(runId,event){
    if(!this.durableEnabled())return null;
    const live=this.loadDurable(runId,{allowMissing:true});if(!live?.manifest?.policy_refs?.personal_control_policy)return null;
    this.assertPersonalControlPolicy(runId);
    return this.commitDurable({runId,budgetEvent:event});
  }
  async commitDurable({runId,manifestPatch={},runStatePatch={},immutableRecords=[],commitId=null,expectedInputRef=null,expectedInputRefs=[],expectedGeneration=null,budgetEvent=null}={}){
    const protocol=this._requireDurable(),epoch=this.loadDurable(runId).state.execution_epoch;
    const prior=this.durableCommitTails.get(runId)||Promise.resolve();
    const operation=prior.then(async()=>{
      const {state,manifest}=this.loadDurable(runId);
      if(state.execution_epoch!==epoch)throw Object.assign(new Error("EPOCH_FENCED"),{code:"EPOCH_FENCED"});
      if(expectedGeneration!==null&&state.generation!==expectedGeneration)throw Object.assign(Error("DURABLE_GENERATION_CONFLICT"),{code:"DURABLE_GENERATION_CONFLICT"});
      for(const expected of [...(expectedInputRef?[expectedInputRef]:[]),...expectedInputRefs]){
        if((manifest.workflow_input_refs?.[expected.index]??null)!==expected.ref)throw Object.assign(Error("STALE_WORK_ITEM_REVISION"),{code:"STALE_WORK_ITEM_REVISION"});
      }
      let nextManifest=evolveManifest(manifest,manifestPatch);
      if(!manifest.workflow_input_refs?.analysis_input&&nextManifest.workflow_input_refs?.analysis_input){
        const entry=immutableRecords.find(x=>x.path===nextManifest.workflow_input_refs.analysis_input);
        if(entry?.record?.payload?.execution_profile==="PERSONAL_DEVELOPMENT"){
          if(entry.record.run_id!==runId||entry.record.kind!=="INPUT_MANIFEST"||contentHash(entry.record.payload)!==entry.record.payload_digest)throw chatOriginError("PERSONAL_CONTROL_POLICY_BINDING_MISMATCH");
          nextManifest=evolveManifest(nextManifest,{policy_refs:{personal_control_policy:personalControlPolicy(nextManifest,entry.record)}});
        }
      }
      assertPersonalPolicyPreserved(manifest,nextManifest);
      if(budgetEvent!==null)nextManifest=applyPersonalBudgetEvent(nextManifest,budgetEvent);
      const committed=await protocol.commit({runId:state.run_id,expected:{generation:state.generation,execution_epoch:state.execution_epoch},manifest:nextManifest,runStatePatch,immutableRecords,commitId});
      return{state:committed.state,manifest:nextManifest,commit:committed};
    });
    const tail=operation.catch(()=>{});this.durableCommitTails.set(runId,tail);
    try{return await operation;}finally{if(this.durableCommitTails.get(runId)===tail)this.durableCommitTails.delete(runId);}
  }
  listRunIds(){return this.store.listRuns();}
  inspectDurableRuns(){const recoverable=[],terminal=[],incompatible=[];for(const runId of this.listRunIds()){try{const loaded=this.loadDurable(runId),status=loaded.state.job_status;if(loaded.manifest.cancellation!==null||status==="CANCELLED")terminal.push({run_id:runId,reason:"CANCELLED",...loaded});else if(RECOVERABLE_JOB_STATUSES.has(status))recoverable.push({run_id:runId,...loaded});else if(TERMINAL_JOB_STATUSES.has(status))terminal.push({run_id:runId,reason:status,...loaded});else incompatible.push({run_id:runId,error:`JOB_STATUS_INCOMPATIBLE:${status}`});}catch(error){incompatible.push({run_id:runId,error:String(error?.code||error?.message||error)});}}return{recoverable,terminal,incompatible};}
  async bumpDurableEpoch({runId,manifestPatch={},runStatePatch={},expectedGeneration=null}={}){const protocol=this._requireDurable();const {state,manifest}=this.loadDurable(runId);if(expectedGeneration!==null&&state.generation!==expectedGeneration)throw new Error("DURABLE_GENERATION_CONFLICT");const nextManifest=evolveManifest(manifest,manifestPatch);assertPersonalPolicyPreserved(manifest,nextManifest);const committed=await protocol.bumpEpoch({runId:state.run_id,expectedGeneration:state.generation,expectedEpoch:state.execution_epoch,manifest:nextManifest,runStatePatch});return{state:committed.state,manifest:nextManifest,commit:committed};}
  async claimRecoverableRun(runId,{claimedAt=Date.now()}={}){const {state,manifest}=this.loadDurable(runId);if(manifest.cancellation!==null||state.job_status==="CANCELLED")throw new Error("RUN_CANCELLED");if(!RECOVERABLE_JOB_STATUSES.has(state.job_status))throw new Error(`RUN_NOT_RECOVERABLE:${state.job_status}`);return this.bumpDurableEpoch({runId,manifestPatch:{job:{status:"RUNNING"},policy_refs:{startup_recovery_claimed_at:claimedAt,startup_recovery_from_epoch:state.execution_epoch}},runStatePatch:{job_status:"RUNNING"}});}
  resolveExecutionRetryContext(runId,error,{readDurableAnalysisInput=null}={}){const {manifest}=this.loadDurable(runId);return resolveRetryConditionContext({authority:this,runId,manifest,error,readDurableAnalysisInput});}
  finalizeExecutionFailureRecord({failure,priorFailure=null,error=null,isWorkItemPending=false,runId=null,retryContext=null}){const context=retryContext||(runId&&error?this.resolveExecutionRetryContext(runId,error):{});return finalizeAutonomousExecutionFailure({failure,priorFailure,error,isWorkItemPending,retryContext:context});}
}
module.exports={RunAuthority,CHAT_ORIGIN_RECEIPT_SCHEMA,chatOriginReceiptPath,RECOVERABLE_JOB_STATUSES,TERMINAL_JOB_STATUSES,GC_PLAN_SCHEMA,gcPlanPath,normalizeRepositorySnapshotId,tryRepositorySnapshotId};
