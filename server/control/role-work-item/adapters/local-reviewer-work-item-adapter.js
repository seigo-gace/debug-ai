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
function makeReviewerContinuationInvoke(invoke,ids){
  return async(prompt,ctx)=>{
    let output;
    const original={...prompt,system:prompt.system+"\n"+CLAIM_PROTOCOL};
    try{output=await invoke(original,ctx);}
    catch(error){
      if(!isOutputLimit(error))throw error;
      // The previous generation ended at an observed output boundary. Recover
      // using a distinct, narrower instruction; never treat truncated text as proof.
      output=await invoke({...original,system:original.system+"\nOUTPUT_LIMIT_RECOVERY: Review only the next unresolved material finding now. Return a small valid CONTINUE checkpoint with that finding and remaining work. COMPLETE only if all remaining review work is actually finished."},ctx);
    }
    const prior=ctx.previousProgress?.completed_claims??[];
    if(output?.status==="CONTINUE"){
      const progress=output.progress;
      if(!progress||!Array.isArray(progress.completed_claims)||!Array.isArray(progress.evidence_refs))throw new ContinuationError("REVIEW_PROGRESS_CLAIMS_REQUIRED");
      const claims=validatedClaims(progress.completed_claims,ids);
      const all=uniqueClaims([...validatedClaims(prior,ids),...claims]);
      if(all.length<=prior.length)throw new ContinuationError("NO_SEMANTIC_PROGRESS");
      const refs=[...new Set([...(ctx.previousProgress?.evidence_refs??[]),...(progress.evidence_refs??[]),...all.flatMap(c=>[...(c.evidence_refs??[]),...(c.counter_evidence_refs??[])])])];
      return {...output,progress:{...progress,completed_claims:all,evidence_refs:refs}};
    }
    if(output?.status==="COMPLETE"&&prior.length){
      if(!Array.isArray(output.result?.claims))throw new ContinuationError("REVIEW_FINAL_CLAIMS_REQUIRED");
      return {...output,result:{...output.result,claims:uniqueClaims([...validatedClaims(prior,ids),...validatedClaims(output.result.claims,ids)])}};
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
