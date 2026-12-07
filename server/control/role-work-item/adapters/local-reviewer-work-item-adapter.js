"use strict";
const {continueRoleWorkItem}=require("../adapter.js");
const {ContinuationError}=require("../continuation.js");
const {isOutputLimit}=require("../../tool-loop.js");
const {parseAndValidateRoleOutput}=require("../../role-output-validator.js");
const {stableStringify}=require("../../evidence-registry.js");

const CLAIM_PROTOCOL="For a long review, output CONTINUE with progress.completed_claims containing only newly completed canonical claims, progress.evidence_refs and progress.remaining_work. A checkpoint must add a distinct material claim grounded in admitted evidence, not just a promise or a rewording. Preserve uncertainty. On COMPLETE return verdict, decision and claims for the remaining work; the runtime preserves previously committed claims. Reconcile material contradictions before choosing the overall verdict. Do not repeat the prior claims solely to reconstruct the JSON.";
function uniqueClaims(claims){
  const seen=new Set();return claims.filter(c=>{const k=stableStringify(c);if(seen.has(k))return false;seen.add(k);return true;});
}
function validatedClaims(claims,ids){
  if(!Array.isArray(claims)||claims.some(c=>!c||typeof c.statement!=="string"||!c.statement.trim()))throw new ContinuationError("REVIEW_CLAIM_STATEMENT_REQUIRED");
  return parseAndValidateRoleOutput("local_reviewer",{verdict:"UNKNOWN",decision:"CONTINUE",claims},{availableEvidenceIds:ids,strictEvidenceRefs:true,roleSemantics:"enforce"}).claims;
}
// Only the runtime's known pure verification wrapper can be partitioned without
// losing requirements or prior tool observations. Other review contracts stay
// on the normal continuation path rather than silently dropping information.
function verificationScopes(prompt,ids){
  try{
    const packet=JSON.parse(prompt.user),task=packet.task;
    if(!task||Object.keys(task).sort().join("|")!=="completed_tool_observations|continuation_instruction|original_system|original_user|registered_tool_evidence"||
      task.completed_tool_observations.length||task.registered_tool_evidence.length)return null;
    const original=typeof task.original_user==="string"?JSON.parse(task.original_user):task.original_user;
    if(!original||Object.keys(original).some(k=>!["requirement_input","verification_evidence"].includes(k)))return null;
    const views=packet.registered_evidence;
    if(!Array.isArray(views)||!views.length)return null;
    const lookup=new Map(views.map(record=>[record.evidence_id,record]));
    const raw=original.verification_evidence;
    let selected;
    if(Array.isArray(raw)){
      selected=raw.map(record=>{
        const {integrity,...view}=record,registered=lookup.get(record.evidence_id);
        return registered&&stableStringify(view)===stableStringify(registered)?registered:null;
      });
    }else if(Array.isArray(raw?.registered_evidence_refs)){
      selected=raw.registered_evidence_refs.map(id=>lookup.get(id));
    }else return null;
    if(!selected.length||selected.some(record=>!record||!ids.includes(record.evidence_id))||
      new Set(selected.map(x=>x.evidence_id)).size!==selected.length)return null;
    return {requirement:original.requirement_input??null,system:task.original_system,records:selected};
  }catch{return null;}
}
function refsForClaims(claims){
  return [...new Set(claims.flatMap(c=>[...(c.evidence_refs??[]),...(c.counter_evidence_refs??[])]))];
}
function makeReviewerContinuationInvoke(invoke,ids){
  return async(prompt,ctx)=>{
    let output,scopeState=null;
    const prior=validatedClaims(ctx.previousProgress?.completed_claims??[],ids);
    const original={...prompt,system:prompt.system+"\n"+CLAIM_PROTOCOL};
    const scope=verificationScopes(prompt,ids);
    const restored=ctx.previousProgress?.review_scope;
    async function scopedStep(){
      if(!scope)throw new ContinuationError("REVIEW_SCOPE_INPUT_UNAVAILABLE");
      const ordered=scope.records.map(x=>x.evidence_id),done=restored?.completed??[];
      if(!Array.isArray(done)||new Set(done.map(x=>x.evidence_id)).size!==done.length||
        done.some(x=>!ordered.includes(x.evidence_id)||!["PASS","FAIL","UNKNOWN","INSUFFICIENT_EVIDENCE","BLOCKED","APPROVED","REJECTED","ACCEPTED"].includes(x.verdict)))
        throw new ContinuationError("REVIEW_SCOPE_CHECKPOINT_INVALID");
      scopeState={completed:done};
      const next=scope.records.find(record=>!done.some(x=>x.evidence_id===record.evidence_id));
      if(!next){
        // All source records have been individually inspected. Reuse their
        // persisted findings rather than forcing regeneration of every claim.
        const synthesis=await invoke({...original,system:original.system+"\nREVIEW_SYNTHESIS: Every listed scope has been individually reviewed. Decide the OVERALL verdict against the original requirement and committed findings. Do not repeat committed claims. If evidence is insufficient, state that explicitly; never turn a failed scope into a positive overall verdict.",user:JSON.stringify({original_system:scope.system,requirement_input:scope.requirement,scope_results:done,committed_claims:prior,registered_evidence_ids:ordered})},ctx);
        if(synthesis?.status==="COMPLETE"&&["PASS","APPROVED","ACCEPTED"].includes(String(synthesis.result?.verdict||"").trim().toUpperCase())&&done.some(x=>["FAIL","REJECTED","BLOCKED"].includes(x.verdict)))
          throw new ContinuationError("REVIEW_SCOPE_VERDICT_CONTRADICTION");
        return synthesis;
      }
      const id=next.evidence_id,priorForScope=prior.filter(c=>refsForClaims([c]).includes(id));
      const response=await invoke({...original,system:original.system+"\nREVIEW_SCOPE: Inspect only the supplied evidence record against the original requirement. COMPLETE means this individual record is reviewed, NOT the overall work item. Cite its exact evidence ID. A scoped PASS must not assert overall completion.",user:JSON.stringify({original_system:scope.system,requirement_input:scope.requirement,verification_evidence:[next],registered_evidence_ids:[id],previous_scope_claims:priorForScope})},ctx);
      if(response?.status==="COMPLETE"){
        const result=parseAndValidateRoleOutput("local_reviewer",response.result,{availableEvidenceIds:[id],strictEvidenceRefs:true,roleSemantics:"enforce"});
        const claims=validatedClaims(result.claims,[id]);
        if(!refsForClaims([...priorForScope,...claims]).includes(id))throw new ContinuationError("REVIEW_SCOPE_EVIDENCE_REQUIRED");
        scopeState={completed:[...done,{evidence_id:id,verdict:String(result.verdict).trim().toUpperCase()}]};
        return {status:"CONTINUE",progress:{completed_claims:claims,evidence_refs:[id],remaining_work:scopeState.completed.length===ordered.length?"Synthesize overall review":"Review remaining evidence records"}};
      }
      if(response?.status==="CONTINUE"){
        const p=response.progress;
        if(!Array.isArray(p?.completed_claims)||!Array.isArray(p.evidence_refs)||p.evidence_refs.some(ref=>ref!==id))throw new ContinuationError("REVIEW_SCOPE_PROGRESS_INVALID");
        validatedClaims(p.completed_claims,[id]);
      }
      return response;
    }
    if(restored)output=await scopedStep();
    else{
      try{output=await invoke(original,ctx);}
      catch(error){
        if(!isOutputLimit(error))throw error;
        try{output=await invoke({...original,system:original.system+"\nOUTPUT_LIMIT_RECOVERY: Review only the next unresolved material finding now. Return a small valid CONTINUE checkpoint with that finding and remaining work. COMPLETE only if all remaining review work is actually finished."},ctx);}
        catch(retryError){if(!isOutputLimit(retryError)||!scope)throw retryError;output=await scopedStep();}
      }
    }
    if(output?.status==="CONTINUE"){
      const progress=output.progress;
      if(!progress||!Array.isArray(progress.completed_claims)||!Array.isArray(progress.evidence_refs))throw new ContinuationError("REVIEW_PROGRESS_CLAIMS_REQUIRED");
      const claims=validatedClaims(progress.completed_claims,ids),all=uniqueClaims([...prior,...claims]);
      const newScope=(scopeState?.completed?.length??0)>(restored?.completed?.length??0);
      if(all.length<=prior.length&&!newScope)throw new ContinuationError("NO_SEMANTIC_PROGRESS");
      const refs=[...new Set([...(ctx.previousProgress?.evidence_refs??[]),...progress.evidence_refs,...refsForClaims(all)])];
      const {review_scope:untrustedScope,...remaining}=progress;
      return {...output,progress:{...remaining,completed_claims:all,evidence_refs:refs,...(scopeState?{review_scope:scopeState}:{})}};
    }
    if(output?.status==="COMPLETE"&&prior.length){
      if(!Array.isArray(output.result?.claims))throw new ContinuationError("REVIEW_FINAL_CLAIMS_REQUIRED");
      return {...output,result:{...output.result,claims:uniqueClaims([...prior,...validatedClaims(output.result.claims,ids)])}};
    }
    return output;
  };
}
async function continueLocalReviewerWorkItem(props){
  const {reviewerEvidenceIds,...rest}=props;
  if(reviewerEvidenceIds===undefined)return continueRoleWorkItem({...rest,role:"local_reviewer"});
  return continueRoleWorkItem({...rest,role:"local_reviewer",maxProgressBytes:null,maxStepResponseBytes:null,invokeRole:makeReviewerContinuationInvoke(rest.invokeRole,reviewerEvidenceIds)});
}
module.exports={continueLocalReviewerWorkItem,makeReviewerContinuationInvoke};
