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
const TOOL_ERROR_CLASSES=new Set(["AUTHORIZATION_DENIED","CAPABILITY_NOT_FOUND","SDK_TOOL_RETRY","SDK_TOOL_ARGUMENT_ERROR","SDK_TOOL_EXECUTION_ERROR"]);
const CANDIDATE_OWNER_ERROR_CODES=new Set(["PYDANTIC_OWNER_OUTCOME_UNKNOWN","PYDANTIC_TOOL_OUTCOME_NOT_CONFIRMED"]);
const capabilityId=v=>typeof v==="string"&&v.length>=1&&v.length<=128&&/^[A-Za-z0-9_-]+$/.test(v);
function validateToolObservationRows(rows,max=100000){
 if(!Array.isArray(rows)||rows.length>max)return null;
 const ids=new Set(),out=[];
 for(const row of rows){
   if(!row||typeof row!=="object"||Array.isArray(row))return null;
   const keys=Object.keys(row),allowed=new Set(["event_id","tool","status","result_sha256","argument_sha256","requested_capability_id","error_class"]);
   if(keys.some(key=>!allowed.has(key))||!keys.includes("event_id")||!keys.includes("tool")||!keys.includes("status")||!keys.includes("result_sha256"))return null;
   const match=typeof row.event_id==="string"&&/^sdk-(\d+)-tool-([A-Za-z0-9_]{1,40})-[a-f0-9]{24}$/.exec(row.event_id);
   if(!match||ids.has(row.event_id)||!Number.isSafeInteger(Number(match[1]))||Number(match[1])<1||typeof row.tool!=="string"||row.tool!==match[2]||
      !["RETURNED","RETURNED_AFTER_ERROR","RAISED","NO_RETURN_OBSERVED"].includes(row.status)||
      (["RETURNED","RETURNED_AFTER_ERROR"].includes(row.status)?!isHash(row.result_sha256):row.result_sha256!==null)||
      (["RETURNED","RETURNED_AFTER_ERROR","RAISED"].includes(row.status)?!isHash(row.argument_sha256):row.argument_sha256!==undefined&&!isHash(row.argument_sha256))||
      row.requested_capability_id!==undefined&&(row.tool!=="load_capability"||!capabilityId(row.requested_capability_id))||
      row.error_class!==undefined&&(!TOOL_ERROR_CLASSES.has(row.error_class)||!["RAISED","RETURNED_AFTER_ERROR"].includes(row.status)))return null;
   ids.add(row.event_id);out.push(Object.freeze({...row}));
 }
 return Object.freeze(out);
}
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
 v.exit_kind==="COMPLETE_WITH_UNCONFIRMED_TOOL"?v.exit_code===0&&v.signal===null&&v.tool_requests>0:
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
// The candidate lane shares the same bounded subprocess/HTTP observation
// contract, but cannot be confused with a Scout receipt or authority.
function validateNativeCandidateOwnerFailure(value){
 // A rejected support RPC is distinct from observed child termination.
 // Preserve only the exact local validator category and admitted counts.
 if(value?.schema==="debugai.native-candidate-owner-protocol-failure/v1"){
   const p=value.protocol;
   if(Object.keys(value).sort().join("|")!=="authority|binding_digest|owner_error_code|protocol|schema"||
      value.authority!=="LOCAL_OWNER_ERROR_ONLY"||!isHash(value.binding_digest)||
      !["AI_CORE_LOCAL_BUDGET_INVALID","AI_CORE_INFERENCE_SUPPORT_RECEIPT_INVALID","AI_CORE_INFERENCE_AUDIT_RECEIPT_INVALID"].includes(value.owner_error_code)||
      !p||typeof p!=="object"||Array.isArray(p)||Object.keys(p).sort().join("|")!=="completed_model_usages|model_requests|phase|skill_observations|stream|support_receipts|tool_requests"||
      p.phase!=="SUPPORT_RPC_REJECTED"||typeof p.stream!=="boolean"||!count(p.model_requests,128)||p.model_requests===0||
      p.completed_model_usages!==p.model_requests-1||p.support_receipts!==p.completed_model_usages||p.skill_observations!==p.model_requests||!count(p.tool_requests,1000000))return null;
   return Object.freeze({...value,protocol:Object.freeze({...p})});
 }
 if(!value||typeof value!=="object"||Array.isArray(value)||!(["authority|binding_digest|lifecycle|owner_error_code|schema|worker","authority|binding_digest|lifecycle|owner_error_code|schema|tool_observations|worker"].includes(Object.keys(value).sort().join("|")))||
 value.schema!=="debugai.native-candidate-owner-failure/v1"||value.authority!=="LOCAL_OWNER_ERROR_ONLY"||!CANDIDATE_OWNER_ERROR_CODES.has(value.owner_error_code)||!isHash(value.binding_digest))return null;
 const lifecycle=value.lifecycle?.schema==="debugai.native-candidate-owner-lifecycle/v1"&&validateNativeScoutOwnerLifecycle({...value.lifecycle,schema:"debugai.native-scout-owner-lifecycle/v1"});
 if(!lifecycle||lifecycle.binding_digest!==value.binding_digest)return null;
 const worker=value.worker===null?null:value.worker?.schema==="debugai.native-candidate-worker-failure/v1"&&validateNativeScoutWorkerFailure({...value.worker,schema:"debugai.native-scout-worker-failure/v1"});
 if(value.worker!==null&&(!worker||worker.binding_digest!==value.binding_digest||worker.model_request!==lifecycle.model_requests||lifecycle.exit_kind!=="EXIT_NONZERO"||lifecycle.exit_code!==1))return null;
 const toolObservations=value.tool_observations===undefined?undefined:validateToolObservationRows(value.tool_observations);
 if(value.tool_observations!==undefined&&(!toolObservations||toolObservations.length!==lifecycle.tool_requests)||value.owner_error_code==="PYDANTIC_TOOL_OUTCOME_NOT_CONFIRMED"&&(!toolObservations||toolObservations.some(row=>row.status==="RETURNED")))return null;
 return Object.freeze({...value,lifecycle:Object.freeze({...lifecycle,schema:"debugai.native-candidate-owner-lifecycle/v1"}),worker:worker?Object.freeze({...worker,schema:"debugai.native-candidate-worker-failure/v1"}):null,...(toolObservations?{tool_observations:toolObservations}:{})});
}
module.exports={validateNativeScoutOwnerFailure,makeNativeScoutOwnerFailure,validateNativeScoutOwnerLifecycle,validateNativeScoutWorkerFailure,validateNativeCandidateOwnerFailure,validateToolObservationRows,TOOL_ERROR_CLASSES};
