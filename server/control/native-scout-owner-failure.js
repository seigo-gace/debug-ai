"use strict";
// Finite local owner diagnostic only. Never a provider terminal receipt,
// source proof, successful Scout result, lease observation or replay grant.
const CODES=new Set([
 "PYDANTIC_OWNER_OUTCOME_UNKNOWN","PYDANTIC_OWNER_PROTOCOL_INVALID","PYDANTIC_OWNER_ACCOUNTING_MISMATCH",
 "PYDANTIC_OWNER_EVENT_NOT_ADMITTED","PYDANTIC_SCOUT_HISTORY_BINDING_MISMATCH",
 "PYDANTIC_SCOUT_TOOL_INVALID","PYDANTIC_SCOUT_TOOL_RECEIPT_INVALID",
 "PYDANTIC_SUPPORT_RECEIPT_INVALID","PYDANTIC_SCOUT_RESULT_INVALID",
 "PYDANTIC_SCOUT_RECEIPT_INVALID","PYDANTIC_SCOUT_RECEIPT_NOT_OBSERVED",
 "PYDANTIC_SCOUT_TERMINAL_EMPTY"
]);
function validateNativeScoutOwnerFailure(value){
 if(!value||typeof value!=="object"||Array.isArray(value)||Object.keys(value).sort().join("|")!=="authority|binding_digest|owner_error_code|schema"||
 value.schema!=="debugai.native-scout-owner-failure/v1"||value.authority!=="LOCAL_OWNER_ERROR_ONLY"||
 typeof value.binding_digest!=="string"||!/^[a-f0-9]{64}$/.test(value.binding_digest)||!CODES.has(value.owner_error_code))return null;
 return {...value};
}
function makeNativeScoutOwnerFailure(bindingDigest,ownerErrorCode){
 return validateNativeScoutOwnerFailure({schema:"debugai.native-scout-owner-failure/v1",authority:"LOCAL_OWNER_ERROR_ONLY",binding_digest:bindingDigest,owner_error_code:ownerErrorCode});
}
// Local process and SDK hook observations are diagnostic only: a request
// hook is not proof of wire delivery, and headers/exit are not a provider
// result, slot clearance or permission to repeat the request.
const isHash=v=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
const count=(v,max)=>Number.isSafeInteger(v)&&v>=0&&v<=max;
function validateNativeScoutOwnerLifecycle(v){
 if(!v||typeof v!=="object"||Array.isArray(v)||Object.keys(v).sort().join("|")!=="authority|binding_digest|completed_model_usages|exit_code|exit_kind|model_requests|schema|signal|skill_observations|support_receipts|tool_requests"||
 v.schema!=="debugai.native-scout-owner-lifecycle/v1"||v.authority!=="OWNER_SUBPROCESS_OBSERVATION_ONLY"||!isHash(v.binding_digest)||
 !count(v.model_requests,128)||!count(v.completed_model_usages,v.model_requests)||!count(v.support_receipts,v.model_requests)||!count(v.skill_observations,v.model_requests+1)||!count(v.tool_requests,1000000)||
 !(v.exit_code===null||count(v.exit_code,255))||![null,"SIGKILL","SIGTERM","SIGINT","OTHER"].includes(v.signal)||v.exit_code!==null&&v.signal!==null)return null;
 const ok=v.exit_kind==="EXIT_NONZERO"?v.exit_code!==null&&v.exit_code>0&&v.signal===null:
 v.exit_kind==="EXIT_ZERO_WITHOUT_FINAL"?v.exit_code===0&&v.signal===null:
 v.exit_kind==="SIGNAL"?v.exit_code===null&&v.signal!==null:
 v.exit_kind==="OWNER_TIMEOUT"?v.exit_code===null&&v.signal==="SIGKILL":
 v.exit_kind==="SPAWN_FAILED"?v.exit_code===null&&v.signal===null&&v.model_requests===0&&v.completed_model_usages===0&&v.tool_requests===0&&v.support_receipts===0&&v.skill_observations===0:
 v.exit_kind==="STDIN_WRITE_FAILED";
 return ok?Object.freeze({...v}):null;
}
function validateNativeScoutWorkerFailure(v){
 if(!v||typeof v!=="object"||Array.isArray(v)||Object.keys(v).sort().join("|")!=="authority|binding_digest|http_status|model_request|phase|schema|wire_sha256"||
 v.schema!=="debugai.native-scout-worker-failure/v1"||v.authority!=="SDK_WORKER_OBSERVATION_ONLY"||!isHash(v.binding_digest)||!count(v.model_request,128)||v.model_request===0)return null;
 const status=Number.isSafeInteger(v.http_status)&&v.http_status>=100&&v.http_status<=599;
 const ok=v.phase==="REQUEST_HOOK_NOT_OBSERVED"?v.http_status===null&&v.wire_sha256===null:
 v.phase==="REQUEST_HOOK_OBSERVED"?v.http_status===null&&isHash(v.wire_sha256):
 v.phase==="RESPONSE_HEADERS_OBSERVED"?status&&isHash(v.wire_sha256):
 ["SSE_TERMINAL_OBSERVED","SDK_RESPONSE_OBSERVED"].includes(v.phase)&&v.http_status===200&&isHash(v.wire_sha256);
 return ok?Object.freeze({...v}):null;
}
module.exports={validateNativeScoutOwnerFailure,makeNativeScoutOwnerFailure,validateNativeScoutOwnerLifecycle,validateNativeScoutWorkerFailure};
