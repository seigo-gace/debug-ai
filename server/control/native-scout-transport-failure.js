"use strict";
const {validateReportedGenerationRecovery,validateReportedTransportFailurePhase}=require("../adapters/chat-model-gate.js");
// One admitted request's reported failure only. Never a successful native
// result, usage, cancellation, free physical slot, or authority to replay.
function validateNativeScoutTransportFailure(value){
 if(!value||typeof value!=="object"||Array.isArray(value)||Object.keys(value).sort().join("|")!=="authority|completed_model_usages|completed_tool_observations|model_request|prior_refusals|recovery|retry_wire_sha256|schema|status|stream|transport_failure_phase|upstream_reported_code|wire_sha256"||
    value.schema!=="debugai.native-scout-transport-failure/v1"||value.authority!=="SERVER_REPORTED_TRANSPORT_OBSERVATION_ONLY"||!((value.status===503&&value.upstream_reported_code==="UPSTREAM_UNAVAILABLE")||(value.status===200&&value.upstream_reported_code==="UPSTREAM_STREAM_INTERRUPTED"&&value.stream===true))||typeof value.stream!=="boolean"||typeof value.wire_sha256!=="string"||!/^[a-f0-9]{64}$/.test(value.wire_sha256)||!Number.isSafeInteger(value.model_request)||value.model_request<1||![0,1].includes(value.prior_refusals)||!Number.isSafeInteger(value.completed_model_usages)||value.completed_model_usages<0||value.completed_model_usages!==value.model_request-1-value.prior_refusals||!(value.prior_refusals===0?value.retry_wire_sha256===null:typeof value.retry_wire_sha256==="string"&&/^[a-f0-9]{64}$/.test(value.retry_wire_sha256))||!Number.isSafeInteger(value.completed_tool_observations)||value.completed_tool_observations<0)return null;
 const recovery=validateReportedGenerationRecovery(value.recovery,value.upstream_reported_code),phase=validateReportedTransportFailurePhase(value.transport_failure_phase,recovery,value.upstream_reported_code);
 if(!recovery||!phase)return null;
 return {...value,recovery,transport_failure_phase:phase};
}
module.exports={validateNativeScoutTransportFailure};
