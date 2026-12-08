"use strict";
const {continueRoleWorkItem}=require("../adapter.js");
const {ContinuationError}=require("../continuation.js");
const {isOutputLimit,isReviewContextLimit}=require("../../tool-loop.js");
const {parseAndValidateRoleOutput}=require("../../role-output-validator.js");
const {stableStringify}=require("../../evidence-registry.js");
const {assertToolResultIntegrity}=require("../../read-only-tool-runtime.js");
const {createHash}=require("node:crypto");
const capacity=e=>isOutputLimit(e)||isReviewContextLimit(e);
const digest=v=>createHash("sha256").update(stableStringify(v),"utf8").digest("hex");
const unique=xs=>[...new Map(xs.map(x=>[stableStringify(x),x])).values()];
const arrays=["relevant_files","call_path","excluded_files","unknowns","claims"];
const canonical=(v,ids)=>parseAndValidateRoleOutput("code_scout",v,{availableEvidenceIds:ids,strictEvidenceRefs:true,roleSemantics:"enforce"});
function mergeParts(parts,ids){
  const out={relevant_files:[],call_path:[],excluded_files:[],unknowns:[],contract_mismatch:null,claims:[]};
  for(const p of parts)for(const k of arrays)out[k]=unique([...out[k],...(p[k]||[])]);
  const mismatches=unique(parts.map(x=>x.contract_mismatch).filter(Boolean));
  if(mismatches.length>1||out.excluded_files.some(x=>out.relevant_files.includes(x)))throw new ContinuationError("SCOUT_RECOVERY_SYNTHESIS_CONFLICT");
  out.contract_mismatch=mismatches[0]??null;
  return canonical(out,ids);
}
function scoutRecoveryInput(prompt,ids){
  const input=JSON.parse(prompt.user),w=input.task;
  if(!w||!Array.isArray(w.completed_tool_observations)||!Array.isArray(w.registered_tool_evidence)||typeof w.original_system!=="string")return null;
  const original=typeof w.original_user==="string"?JSON.parse(w.original_user):w.original_user;
  if(!original||!Object.hasOwn(original,"task")||Object.keys(original).some(k=>!["task","failure","evidence","initial_scope","dap_hint","evidence_reference_policy"].includes(k)))return null;
  const {evidence,initial_scope,...requirement}=original;
  const units=[],seen=new Set(),known=new Map();
  function add(kind,value){
    if(value===null||value===undefined)return;
    const hash=digest(value);
    if(seen.has(hash))return;
    seen.add(hash);units.push({kind,value,sha256:hash});
  }
  // Actual tool observations first. Keep source content, provenance, errors,
  // and exact observation order. Original requirements stay intact.
  for(const o of w.completed_tool_observations)for(const item of o.results||[]){
    const r=item.result;
    if(r?.status==="OK"){
      assertToolResultIntegrity(r);
      if(!ids.includes(r.evidence_id))throw new ContinuationError("SCOUT_RECOVERY_EVIDENCE_NOT_ADMITTED");
      known.set(r.evidence_id,r);
    }
    add("tool_observation",{round:o.round,request:item.request,result:r});
  }
  for(const r of w.registered_tool_evidence){
    if(r?.completed_observation_evidence_ref){
      if(!known.has(r.completed_observation_evidence_ref))throw new ContinuationError("SCOUT_RECOVERY_EVIDENCE_NOT_ADMITTED");
    }else if(!known.has(r?.evidence_id)||digest(known.get(r.evidence_id))!==digest(r))add("registered_tool_evidence",r);
  }
  for(const r of input.registered_evidence||[])add("registered_evidence",r);
  if(Array.isArray(evidence))for(const r of evidence)add("original_evidence",r);
  else if(evidence){
    if(Array.isArray(evidence.registered_evidence_refs)){
      if(evidence.registered_evidence_refs.some(id=>!(input.registered_evidence||[]).some(r=>r.evidence_id===id)))throw new ContinuationError("SCOUT_RECOVERY_EVIDENCE_NOT_ADMITTED");
    }else add("original_evidence",evidence);
  }
  add("initial_scope",initial_scope);add("unresolved_source_proof_issues",w.unresolved_source_proof_issues);
  if(!units.length)return null;
  return {requirement,system:w.original_system,units,binding:digest({requirement,system:w.original_system,units})};
}
function makeScoutContinuationInvoke(callModel,ids){
  return async(prompt,ctx)=>{
    const scope=scoutRecoveryInput(prompt,ids);
    if(!scope)return callModel(prompt,ctx);
    const state=ctx.previousProgress?.scout_recovery??{binding:scope.binding,cursor:0,offset:0,findings:[],pending:[],synthesis:[],page_budget:9000};
    if(state.binding!==scope.binding||!Number.isSafeInteger(state.cursor)||state.cursor<0||state.cursor>scope.units.length||!Number.isSafeInteger(state.offset)||state.offset<0||!Array.isArray(state.findings)||!Array.isArray(state.pending)||!Array.isArray(state.synthesis)||!Number.isSafeInteger(state.page_budget)||state.page_budget<1||state.page_budget>9000)throw new ContinuationError("SCOUT_RECOVERY_CHECKPOINT_INVALID");
    const prior=state.findings.map(v=>canonical(v,ids)),pending=state.pending.map(v=>canonical(v,ids));
    const progress=(next,remaining)=>({status:"CONTINUE",progress:{evidence_refs:ids,remaining_work:remaining,scout_recovery:next}});
    const invoke=async(data,policy)=>callModel({...prompt,system:prompt.system+"\n"+policy,user:JSON.stringify({original_requirement:scope.requirement,original_system:scope.system,registered_evidence_ids:ids,...data})},ctx);
    const partOf=r=>r?.status==="COMPLETE"?canonical(r.result,ids):r?.status==="CONTINUE"?canonical(r.progress?.completed_result,ids):null;
    if(state.cursor<scope.units.length){
      function batch(budget){
        let cursor=state.cursor,offset=state.offset,remaining=budget;const pages=[];
        while(cursor<scope.units.length&&remaining>0){
          const unit=scope.units[cursor],raw=stableStringify(unit.value);
          if(offset>=raw.length)throw new ContinuationError("SCOUT_RECOVERY_PAGE_INVALID");
          let end=Math.min(raw.length,offset+remaining);
          if(end<raw.length&&/[\uD800-\uDBFF]/.test(raw[end-1])&&/[\uDC00-\uDFFF]/.test(raw[end]))end=end>offset+1?end-1:end+1;
          pages.push({kind:unit.kind,sha256:unit.sha256,offset_chars:offset,end_offset_chars:end,total_chars:raw.length,content:raw.slice(offset,end)});
          remaining-=end-offset;
          if(end===raw.length){cursor++;offset=0;}else offset=end;
        }
        return {cursor,offset,pages};
      }
      let size=state.page_budget,response,active;
      // A capacity refusal reduces only the active batch. Every original byte
      // will still be visited; no cap on total evidence, findings or steps.
      while(true){
        active=batch(size);
        try{
          response=await invoke({evidence_pages:active.pages,previous_page_findings:pending},
            "SCOUT_RECOVERY_PAGE: Inspect only these exact evidence pages for source paths, actual call edges, requirement comparison, exclusions and unknowns. COMPLETE.result is the canonical partial Code Scout result for these pages, not the entire task. Empty arrays and null mismatch are valid when unsupported here. For a longer result return CONTINUE.progress.completed_result with newly completed canonical findings, evidence_refs and remaining_work. Do not infer unseen bytes or repeat saved findings.");
          break;
        }catch(e){if(!capacity(e)||size<=1)throw e;size=Math.max(1,Math.floor(size/2));}
      }
      const part=partOf(response);if(!part)return response;
      if(response.status==="CONTINUE"){
        const all=unique([...pending,part]);
        if(all.length===pending.length)throw new ContinuationError("NO_SEMANTIC_PROGRESS");
        return progress({...state,pending:all,page_budget:size},"Continue current evidence batch");
      }
      return progress({...state,cursor:active.cursor,offset:active.offset,findings:unique([...prior,...pending,part]),pending:[],page_budget:size},"Inspect remaining evidence batches or reconcile findings");
    }
    // The model reconciles its accumulated findings, not the full raw input.
    // The owning workflow retains raw observations and final source proof.
    const synthesis=state.synthesis.map(v=>canonical(v,ids));
    const policy="SCOUT_RECOVERY_SYNTHESIS: All raw evidence batches have been examined. Reconcile the findings against the exact original task. Trace actual cross-file call edges in order, separate implementation paths from locators, preserve material uncertainty, and select the supported mismatch or null. COMPLETE.result is the final canonical result. For a longer result return CONTINUE.progress.completed_result with only newly resolved canonical findings; do not repeat saved synthesis.";
    const response=await invoke({findings:prior,completed_synthesis:synthesis},policy);
    const part=partOf(response);if(!part)return response;
    if(response.status==="CONTINUE"){
      const all=unique([...synthesis,part]);if(all.length===synthesis.length)throw new ContinuationError("NO_SEMANTIC_PROGRESS");
      return progress({...state,synthesis:all},"Reconcile remaining findings");
    }
    return {status:"COMPLETE",result:synthesis.length?mergeParts([...synthesis,part],ids):part};
  };
}
async function continueCodeScoutWorkItem(props){
  const {scoutRecoveryEvidenceIds,...rest}=props;
  if(scoutRecoveryEvidenceIds===undefined)return continueRoleWorkItem({...rest,role:"code_scout"});
  return continueRoleWorkItem({...rest,role:"code_scout",maxTotalSteps:null,maxProgressBytes:null,maxStepResponseBytes:null,invokeRole:makeScoutContinuationInvoke(rest.invokeRole,scoutRecoveryEvidenceIds)});
}
module.exports={continueCodeScoutWorkItem,makeScoutContinuationInvoke};
