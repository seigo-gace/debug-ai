"use strict";
const {limits,KbAdmissionError}=require("./kb-response-admission.js");
// Existing RunAuthority owns serial admission and persistence. This helper
// has no mutable counters, cache, file, loop or transport of its own.
async function reserveKbTransfer({authority,runId,policy=limits()}={}){
  const fail=code=>{throw new KbAdmissionError(code);};
  const cfg=limits(policy);
  if(!authority?.durableEnabled?.()||typeof authority.accountPersonalDispatch!=="function"||
    typeof runId!=="string"||!runId)fail("KB_RUN_AUTHORITY_REQUIRED");
  const committed=await authority.accountPersonalDispatch(runId,{
    kind:"KB_TRANSFER_RESERVE",max_response_bytes:cfg.maxResponseBytes,max_run_bytes:cfg.maxRunBytes
  });
  const m=committed?.manifest,r=m?.policy_refs?.kb_transfer_budget_v1;
  if(!m||m.run_id!==runId||!m.policy_refs?.personal_control_policy||r?.schema!=="debugai.kb-transfer-budget/v1"||
    r.max_response_bytes!==cfg.maxResponseBytes||r.max_run_bytes!==cfg.maxRunBytes||
    !Number.isSafeInteger(r.reservations)||r.reservations<1||
    !Number.isSafeInteger(r.reserved_bytes)||r.reserved_bytes!==r.reservations*r.max_response_bytes||
    r.reserved_bytes>r.max_run_bytes)fail("KB_TRANSFER_BUDGET_RECEIPT_INVALID");
  return Object.freeze({response_limit_bytes:r.max_response_bytes,reserved_run_bytes:r.reserved_bytes,reservations:r.reservations});
}
module.exports={reserveKbTransfer};
