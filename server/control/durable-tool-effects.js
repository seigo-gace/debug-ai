"use strict";

const {contentHash}=require("../../orchestrator/durable-contracts.js");
const {makeIntentRecord,makeDispatchAuthorizedRecord,makeSucceededRecord,makeFailedRecord,deriveEffectId,verifyEffectIdentity,assertReplayEligibleOperation}=require("../../orchestrator/effect-ledger.js");
const {assertToolResultIntegrity}=require("./read-only-tool-runtime.js");

const TOOL_CONTRACT_VERSION="debugai.read-only-tool-runtime/v1";
const ENVIRONMENT_DIGEST=contentHash({runtime:"debugai.read-only-tool-runtime",contract:TOOL_CONTRACT_VERSION});
const environmentFor=(tool,args)=>tool==="source.structure"?contentHash({runtime:ENVIRONMENT_DIGEST,asset:args?.mode==="docs"?require("./project-structure-equipment.js").DOCS_BINDING:require("./project-structure-equipment.js").ASSET_BINDING}):ENVIRONMENT_DIGEST;
const NON_REUSABLE_TOOLS=new Set(["authority.search"]);

function safeId(value,label){const v=String(value||"");if(!/^[A-Za-z0-9._-]{1,200}$/.test(v))throw new Error(`${label}_INVALID`);return v;}
function effectRecordPath(effectId){return `durable/effect-ledger/${safeId(effectId,"EFFECT_ID")}.json`;}
function effectDispatchPath(effectId){return `durable/effect-ledger/${safeId(effectId,"EFFECT_ID")}.dispatch.json`;}
function toolResultPath(effectId){return `durable/tool-result/${safeId(effectId,"EFFECT_ID")}.json`;}
function effectFields({runId,roleExecutionId,workUnitId,tool,args,inputBindingDigest,repoSnapshotId}){assertReplayEligibleOperation(tool);return{run_id:runId,role_execution_id:roleExecutionId,work_unit_id:workUnitId,operation_name:tool,tool_contract_version:TOOL_CONTRACT_VERSION,canonical_arguments_digest:contentHash(args||{}),input_binding_digest:inputBindingDigest,repo_snapshot_id:repoSnapshotId,verification_environment_digest:environmentFor(tool,args),freshness_policy_ref:tool==="authority.search"?"authority-search-current/v1":null};}
function expectedEffectId(context){return deriveEffectId(effectFields(context));}
function isReusableTool(tool){return !NON_REUSABLE_TOOLS.has(String(tool||""));}

// One in-process capability minted only after the EXISTING immutable tool
// dispatch authorization commits. Not a network credential, new durable
// ledger, or model/tool argument. Durable effect_id is the stable identity.
const KB_DISPATCH_SCHEMA="debugai.kb-owner-effect-dispatch/v1";
const kbOwnerDispatches=new WeakMap();
function kbDispatchError(code){throw Object.assign(Error(code),{code});}
function verifyKbDispatchCurrent(entry){
  const {authority,record,epoch}=entry;
  const live=authority.loadDurable(record.run_id);
  if(live?.state?.run_id!==record.run_id||live?.manifest?.run_id!==record.run_id||
    live.state.execution_epoch!==epoch||live.state.job_status!=="RUNNING"||
    live.manifest.job?.status!=="RUNNING"||live.manifest.cancellation!==null)
    kbDispatchError("KB_OWNER_DISPATCH_NOT_CURRENT");
  const saved=authority.readDurableRecord(effectDispatchPath(record.effect_id),{expectedSchema:"effect-record/v1",allowMissing:true});
  if(!saved||saved.status!=="DISPATCH_AUTHORIZED"||contentHash(saved)!==contentHash(record))
    kbDispatchError("KB_OWNER_DISPATCH_RECEIPT_INVALID");
  verifyEffectIdentity(saved);
  if(authority.readDurableRecord(effectRecordPath(record.effect_id),{expectedSchema:"effect-record/v1",allowMissing:true}))
    kbDispatchError("KB_OWNER_DISPATCH_TERMINAL");
}
function mintKbOwnerDispatch({authority,record,epoch}){
  if(record.operation_name!=="knowledge.search"||record.status!=="DISPATCH_AUTHORIZED")kbDispatchError("KB_OWNER_DISPATCH_NOT_ADMITTED");
  verifyEffectIdentity(record);
  const entry={authority,record,epoch,claimed:false};
  verifyKbDispatchCurrent(entry);
  const capability=Object.freeze(Object.create(null));
  kbOwnerDispatches.set(capability,entry);
  return capability;
}
function claimKbOwnerDispatch({capability,runId,toolArguments}={}){
  const entry=kbOwnerDispatches.get(capability);
  if(!entry)kbDispatchError("KB_OWNER_DISPATCH_REQUIRED");
  if(entry.claimed)kbDispatchError("KB_OWNER_DISPATCH_REPLAY");
  if(entry.record.run_id!==runId||contentHash(toolArguments||{})!==entry.record.canonical_arguments_digest)
    kbDispatchError("KB_OWNER_DISPATCH_ARGUMENT_MISMATCH");
  verifyKbDispatchCurrent(entry);
  entry.claimed=true;
  const r=entry.record;
  return Object.freeze({schema:KB_DISPATCH_SCHEMA,request_id:r.effect_id,run_id:r.run_id,
    operation_name:r.operation_name,dispatch_record_digest:contentHash(r),
    canonical_arguments_digest:r.canonical_arguments_digest,input_binding_digest:r.input_binding_digest,
    repo_snapshot_id:r.repo_snapshot_id,producing_attempt_id:r.producing_attempt_id,execution_epoch:entry.epoch});
}
function assertClaimedKbOwnerDispatch({capability,dispatchBinding}={}){
  const entry=kbOwnerDispatches.get(capability);
  if(!entry?.claimed||dispatchBinding?.schema!==KB_DISPATCH_SCHEMA||
    dispatchBinding.request_id!==entry.record.effect_id||dispatchBinding.run_id!==entry.record.run_id||
    dispatchBinding.dispatch_record_digest!==contentHash(entry.record)||
    dispatchBinding.canonical_arguments_digest!==entry.record.canonical_arguments_digest||
    dispatchBinding.input_binding_digest!==entry.record.input_binding_digest||
    dispatchBinding.repo_snapshot_id!==entry.record.repo_snapshot_id||
    dispatchBinding.producing_attempt_id!==entry.record.producing_attempt_id||
    dispatchBinding.operation_name!==entry.record.operation_name||
    dispatchBinding.execution_epoch!==entry.epoch)kbDispatchError("KB_OWNER_DISPATCH_RECEIPT_INVALID");
  verifyKbDispatchCurrent(entry);return true;
}

function createDurableToolEffectHooks({authority,runId,roleExecutionId,attemptId,workUnitId,inputBindingDigest,repoSnapshotId,guardDispatch=false}={}){
  if(!authority?.durableEnabled?.())throw new Error("DURABLE_RUN_AUTHORITY_REQUIRED");
  const base={runId,roleExecutionId,workUnitId,inputBindingDigest,repoSnapshotId};
  const readDispatch=id=>authority.readDurableRecord(effectDispatchPath(id),{expectedSchema:"effect-record/v1",allowMissing:true});
  async function commitObserved(records){
    const epoch=authority.loadDurable(runId).state.execution_epoch;
    try{await authority.commitDurable({runId,immutableRecords:records});}
    catch(error){
      const code=String(error?.code||error?.message||"");
      if(/EPOCH_FENCED|GENERATION_CONFLICT|MISMATCH|DIGEST|SECURITY|FORBIDDEN|CANCELLED/i.test(code)||!(error?.outcome_unknown===true||/TIMEOUT|NETWORK|OUTCOME_UNKNOWN|DEADLINE/i.test(code)))throw error;
      if(authority.loadDurable(runId).state.execution_epoch!==epoch)throw error;
      if(!records.every(({path,record})=>{const saved=authority.readDurableRecord(path,{allowMissing:true});return saved&&contentHash(saved)===contentHash(record);}))throw error;
    }
  }
  const makeIntent=(tool,args)=>makeIntentRecord({run_id:runId,role_execution_id:roleExecutionId,work_unit_id:workUnitId,operation_name:tool,tool_contract_version:TOOL_CONTRACT_VERSION,arguments:args,input_binding_digest:inputBindingDigest,repo_snapshot_id:repoSnapshotId,verification_environment_digest:environmentFor(tool,args),freshness_policy_ref:tool==="authority.search"?"authority-search-current/v1":null,producing_attempt_id:attemptId});
  return{
    ...(guardDispatch?{async onToolDispatch({tool,arguments:args}){
      const intent=makeIntent(tool,args),existing=readDispatch(intent.effect_id);
      if(existing){verifyEffectIdentity(existing);throw Object.assign(Error("DURABLE_TOOL_OUTCOME_UNKNOWN"),{outcome_unknown:true});}
      const authorized=makeDispatchAuthorizedRecord({intentRecord:intent,producing_attempt_id:attemptId});
      await authority.commitDurable({runId,immutableRecords:[{path:effectDispatchPath(intent.effect_id),record:authorized}]});
    }}:{}),
    // Private KB has mandatory guarded dispatch even in existing roles whose
    // unrelated local reads use the legacy non-guarded hook policy.
    async onKnowledgeOwnerDispatch({tool,arguments:args}){
      if(tool!=="knowledge.search")kbDispatchError("KB_OWNER_DISPATCH_NOT_ADMITTED");
      const epoch=authority.loadDurable(runId).state.execution_epoch;
      const intent=makeIntent(tool,args),existing=readDispatch(intent.effect_id);
      if(existing){verifyEffectIdentity(existing);throw Object.assign(Error("DURABLE_TOOL_OUTCOME_UNKNOWN"),{outcome_unknown:true});}
      const authorized=makeDispatchAuthorizedRecord({intentRecord:intent,producing_attempt_id:attemptId});
      await authority.commitDurable({runId,immutableRecords:[{path:effectDispatchPath(intent.effect_id),record:authorized}]});
      return mintKbOwnerDispatch({authority,record:authorized,epoch});
    },
    async reuseToolResult({tool,arguments:args,recoveryOfPending=false,requireKnowledgeOwnerDispatch=false}){
      if(requireKnowledgeOwnerDispatch===true&&tool!=="knowledge.search")kbDispatchError("KB_OWNER_DISPATCH_NOT_ADMITTED");
      const guarded=guardDispatch||requireKnowledgeOwnerDispatch===true;
      if(!isReusableTool(tool)&&!(guarded&&recoveryOfPending))return{reused:false,reason:"FRESHNESS_REUSE_DISABLED"};
      const fields=effectFields({...base,tool,args});const effectId=deriveEffectId(fields);const record=authority.readDurableRecord(effectRecordPath(effectId),{expectedSchema:"effect-record/v1",allowMissing:true});
      if(!record||record.status!=="SUCCEEDED"){
        if(guarded&&readDispatch(effectId)){
          if(record?.status==="FAILED"){
            verifyEffectIdentity(record);
            if(!recoveryOfPending||record.effect_id!==effectId||record.result_ref!==toolResultPath(effectId))throw Object.assign(Error("DURABLE_TOOL_PREVIOUS_FAILURE"),{code:"DURABLE_TOOL_PREVIOUS_FAILURE"});
            const result=authority.readDurableRecord(record.result_ref,{expectedSchema:"debugai.tool-result/v1",allowMissing:true});
            if(!result||result.status!=="ERROR"||typeof result.error_code!=="string"||contentHash(result)!==record.result_digest)throw Error("DURABLE_TOOL_FAILURE_RECEIPT_MISMATCH");
            return {reused:false,observed_failure:true,result,effect_id:effectId};
          }
          throw Object.assign(Error("DURABLE_TOOL_OUTCOME_UNKNOWN"),{outcome_unknown:true});
        }
        return{reused:false};
      }
      verifyEffectIdentity(record);
      if(record.effect_id!==effectId||record.result_ref!==toolResultPath(effectId))return{reused:false,reason:"EFFECT_BINDING_MISMATCH"};
      if(record.input_binding_digest!==inputBindingDigest||record.repo_snapshot_id!==repoSnapshotId||record.tool_contract_version!==TOOL_CONTRACT_VERSION||record.verification_environment_digest!==environmentFor(tool,args))return{reused:false};
      const result=authority.readDurableRecord(toolResultPath(effectId),{expectedSchema:"debugai.tool-result/v1",allowMissing:true});if(!result)return{reused:false};assertToolResultIntegrity(result);if(result.tool!==tool||contentHash(result)!==record.result_digest)return{reused:false};
      return{reused:true,result,effect_id:effectId};
    },
    async onToolResult({tool,arguments:args,result,requireKnowledgeOwnerDispatch=false}){
      if(requireKnowledgeOwnerDispatch===true&&tool!=="knowledge.search")kbDispatchError("KB_OWNER_DISPATCH_NOT_ADMITTED");
      const guarded=guardDispatch||requireKnowledgeOwnerDispatch===true;
      if(!result||result.status!=="OK"){
        if(guarded){
          const id=expectedEffectId({...base,tool,args}),authorized=readDispatch(id);
          if(!authorized)throw Error("DURABLE_TOOL_DISPATCH_RECEIPT_MISSING");
          if(!result||result.schema!=="debugai.tool-result/v1"||result.status!=="ERROR"||typeof result.error_code!=="string")throw Error("DURABLE_TOOL_FAILURE_RECEIPT_INVALID");
          verifyEffectIdentity(authorized);
          const failed=makeFailedRecord({authorizedRecord:authorized,producing_attempt_id:attemptId,failure_class:"TOOL_RESULT_NOT_OK",result_ref:toolResultPath(id),result_digest:contentHash(result)});
          await commitObserved([{path:toolResultPath(id),record:result},{path:effectRecordPath(id),record:failed}]);
          return {effect_id:id};
        }
        return null;
      }
      assertToolResultIntegrity(result);
      if(result.tool!==tool)throw new Error("DURABLE_TOOL_RESULT_BINDING_MISMATCH");
      const intent=makeIntentRecord({run_id:runId,role_execution_id:roleExecutionId,work_unit_id:workUnitId,operation_name:tool,tool_contract_version:TOOL_CONTRACT_VERSION,arguments:args,input_binding_digest:inputBindingDigest,repo_snapshot_id:repoSnapshotId,verification_environment_digest:environmentFor(tool,args),freshness_policy_ref:tool==="authority.search"?"authority-search-current/v1":null,producing_attempt_id:attemptId});
      const authorized=guarded?readDispatch(intent.effect_id):makeDispatchAuthorizedRecord({intentRecord:intent,producing_attempt_id:attemptId});
      if(!authorized||authorized.status!=="DISPATCH_AUTHORIZED"||authorized.effect_id!==intent.effect_id)throw Error("DURABLE_TOOL_DISPATCH_RECEIPT_MISSING");
      verifyEffectIdentity(authorized);
      const succeeded=makeSucceededRecord({authorizedRecord:authorized,producing_attempt_id:attemptId,result_ref:toolResultPath(intent.effect_id),result_digest:contentHash(result),evidence_refs:result.evidence_id?[result.evidence_id]:[],tool_result_identity:result.evidence_id||null});
      const existing=authority.readDurableRecord(effectRecordPath(intent.effect_id),{expectedSchema:"effect-record/v1",allowMissing:true});if(existing){verifyEffectIdentity(existing);if(existing.effect_id!==intent.effect_id||existing.result_ref!==toolResultPath(intent.effect_id))throw new Error("DURABLE_EFFECT_BINDING_MISMATCH");if(existing.status==="SUCCEEDED")return{effect_id:intent.effect_id};throw new Error(`DURABLE_EFFECT_CONFLICT:${intent.effect_id}:${existing.status}`);}
      await commitObserved([{path:toolResultPath(intent.effect_id),record:result},{path:effectRecordPath(intent.effect_id),record:succeeded}]);
      return{effect_id:intent.effect_id};
    },
    async onRoundCommitted(){return null;},
  };
}

module.exports={TOOL_CONTRACT_VERSION,ENVIRONMENT_DIGEST,NON_REUSABLE_TOOLS,isReusableTool,effectRecordPath,effectDispatchPath,toolResultPath,expectedEffectId,createDurableToolEffectHooks,claimKbOwnerDispatch,assertClaimedKbOwnerDispatch};
