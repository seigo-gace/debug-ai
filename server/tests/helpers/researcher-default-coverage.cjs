"use strict";
// Test-only stand-in for model-produced requirement_item_coverage in legacy
// fixtures that predate the ledger contract.
const {decomposeRequirementItems}=require("../../control/role-work-item/adapters/researcher-work-item-adapter.js");
function attachDefaultRequirementCoverage(raw,requirement){
  if(!raw||raw.requirement_item_coverage?.length)return raw;
  const items=decomposeRequirementItems(requirement);
  const coverage=items.map((item,idx)=>{
    if(raw.research_status==="SUPPORTED"&&raw.evidence_refs?.length){
      if(idx===0)return {item_id:item.id,disposition:"supported",evidence_refs:[...raw.evidence_refs]};
      return {item_id:item.id,disposition:"unresolved"};
    }
    return {item_id:item.id,disposition:"page_local_absence"};
  });
  return {...raw,requirement_item_coverage:coverage};
}
module.exports={attachDefaultRequirementCoverage};
