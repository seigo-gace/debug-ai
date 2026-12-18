"use strict";
const {createHash}=require("node:crypto");
const {ContinuationError}=require("./continuation.js");
const {makeDurableWorkflowStage,loadDurableWorkflowStage}=require("../durable-workflow-stage.js");
const {contentHash}=require("../../../orchestrator/durable-contracts.js");

/**
 * Reuses RunAuthority's existing atomic durable commit and immutable records.
 * No second database, coordinator, model routing or role-state singleton.
 */
function makeRoleWorkItemDurableStore({authority,runId}={}){
  if(!authority?.durableEnabled?.()||typeof authority.commitDurable!=="function")
    throw new ContinuationError("DURABLE_AUTHORITY_REQUIRED");
  if(typeof runId!=="string"||!/^[A-Za-z0-9._-]{1,200}$/.test(runId))
    throw new ContinuationError("RUN_ID_INVALID");
  function locate(key){
    const tuple=JSON.parse(key);
    if(!Array.isArray(tuple)||tuple.length!==3||tuple[0]!==runId)
      throw new ContinuationError("WORK_ITEM_KEY_INVALID");
    const hash=createHash("sha256").update(key).digest("hex");
    return {index:"role_work_item_"+hash,stepIndex:"role_step_"+hash.slice(0,48),pathPrefix:"durable/work-item/"+runId+"/"+hash};
  }
  function stepReceipt(key,manifest){
    const {stepIndex}=locate(key),ref=manifest.workflow_input_refs?.[stepIndex];
    if(!ref)return null;
    const stage=loadDurableWorkflowStage({authority,recordPath:ref,expectedKey:stepIndex}),p=stage.payload;
    if(stage.record.run_id!==runId||p.work_item_digest!==contentHash(key)||!Number.isSafeInteger(p.prior_revision)||p.prior_revision<0||!Number.isSafeInteger(p.step)||p.step<1)
      throw new ContinuationError("WORK_ITEM_STEP_BINDING_MISMATCH");
    return {ref,p};
  }
  function settledStep(receipt,state){
    return Boolean(receipt&&state&&receipt.p.input_binding===state.input_binding&&receipt.p.prior_revision+1===state.revision&&receipt.p.step===state.steps);
  }
  return {
    // A committed CONTINUE alone is insufficient: the next invocation might
    // have been dispatched already. Only a positively settled step marker
    // permits automatic continuation; legacy or uncertain effects stay pending.
    async canResume(key,state){
      const {manifest}=authority.loadDurable(runId);
      return state?.status==="CONTINUE"&&settledStep(stepReceipt(key,manifest),state);
    },
    async beginStep(key,state){
      const {index,stepIndex}=locate(key),{manifest}=authority.loadDurable(runId),ref=manifest.workflow_input_refs?.[index]??null;
      const current=ref?authority.readDurableRecord(ref):null,prior=stepReceipt(key,manifest);
      if((current?.revision??0)!==state.revision||current&&contentHash(current)!==contentHash(state))throw new ContinuationError("STALE_WORK_ITEM_REVISION");
      if(prior&&!settledStep(prior,state))throw Object.assign(new ContinuationError("ROLE_STEP_OUTCOME_UNKNOWN"),{outcome_unknown:true});
      const made=makeDurableWorkflowStage({runId,key:stepIndex,payload:{work_item_digest:contentHash(key),input_binding:state.input_binding,prior_revision:state.revision,step:state.steps+1}});
      await authority.commitDurable({runId,expectedInputRefs:[{index,ref},{index:stepIndex,ref:prior?.ref??null}],manifestPatch:{workflow_input_refs:{[stepIndex]:made.path}},immutableRecords:[{path:made.path,record:made.record}]});
    },
    async load(key){
      const {index}=locate(key);
      const {manifest}=authority.loadDurable(runId);
      const ref=manifest.workflow_input_refs?.[index];
      if(!ref)return null;
      const record=authority.readDurableRecord(ref);
      if(record?.schema!=="role-work-item-continuation/v1"||record?.key!==key)
        throw new ContinuationError("WORK_ITEM_RECORD_INVALID");
      return record;
    },
    async seedComplete(key,{inputBinding,result,progress={}}={}){
      const {index}=locate(key);
      if(typeof inputBinding!=="string"||!inputBinding.trim())throw new ContinuationError("INPUT_BINDING_REQUIRED");
      if(!result||typeof result!=="object"||Array.isArray(result))throw new ContinuationError("COMPLETE_RESULT_REQUIRED");
      const {manifest}=authority.loadDurable(runId),ref=manifest.workflow_input_refs?.[index]??null;
      if(ref){const existing=authority.readDurableRecord(ref);if(existing?.schema!=="role-work-item-continuation/v1"||existing.key!==key)throw new ContinuationError("WORK_ITEM_RECORD_INVALID");if(existing.input_binding!==inputBinding)throw new ContinuationError("INPUT_BINDING_MISMATCH");if(existing.status!=="COMPLETE")throw new ContinuationError("WORK_ITEM_ALREADY_IN_PROGRESS");return existing;}
      const next={schema:"role-work-item-continuation/v1",key,input_binding:inputBinding,revision:1,steps:1,status:"COMPLETE",progress,result};
      const path=locate(key).pathPrefix+"/000001.json";
      await authority.commitDurable({runId,expectedInputRef:{index,ref:null},manifestPatch:{workflow_input_refs:{[index]:path}},immutableRecords:[{path,record:next}]});
      return next;
    },
    async commit(key,revision,nextState){
      const {index,pathPrefix}=locate(key);
      const {manifest,state}=authority.loadDurable(runId);
      const ref=manifest.workflow_input_refs?.[index];
      let previous=null;
      if(ref){
        previous=authority.readDurableRecord(ref);
        if(previous?.key!==key||previous?.schema!=="role-work-item-continuation/v1")
          throw new ContinuationError("WORK_ITEM_RECORD_INVALID");
      }
      if((previous?.revision??0)!==revision||nextState.revision!==revision+1||nextState.key!==key)
        throw new ContinuationError("STALE_WORK_ITEM_REVISION");
      const path=pathPrefix+"/"+String(nextState.revision).padStart(6,"0")+".json";
      try{
        await authority.commitDurable({runId,expectedInputRef:{index,ref:ref??null},manifestPatch:{workflow_input_refs:{[index]:path}},
          immutableRecords:[{path,record:nextState}]});
      }catch(error){
        // Reconcile only an uncertain acknowledgement of this exact write.
        // Integrity, authorization and epoch failures remain authoritative.
        if(/STALE|EPOCH|FENCE|CONFLICT|DENIED|AUTHORI[ZS]|INTEGRITY/i.test(String(error?.code||error?.message||""))||
           !(error?.outcome_unknown===true||/TIMEOUT|NETWORK|OUTCOME_UNKNOWN|DEADLINE/i.test(String(error?.code||error?.message||""))))throw error;
        const actual=authority.loadDurable(runId);
        if(actual.state?.execution_epoch!==state?.execution_epoch||actual.manifest.workflow_input_refs?.[index]!==path)throw error;
        const stored=authority.readDurableRecord(path);
        if(stored?.schema!==nextState.schema||stored?.key!==key||stored?.revision!==nextState.revision||
           stored?.input_binding!==nextState.input_binding||contentHash(stored)!==contentHash(nextState))throw error;
      }
    }
  };
}
module.exports={makeRoleWorkItemDurableStore};
