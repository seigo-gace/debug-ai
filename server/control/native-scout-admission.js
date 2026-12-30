"use strict";

const ADMISSION_CODES=new Set([
 "MODEL_CONCURRENCY_LIMIT",
 "GLOBAL_CONCURRENCY_LIMIT",
 "MODEL_TRANSITION_BUSY",
 "ADMISSION_QUEUE_BUSY"
]);
const isHash=value=>typeof value==="string"&&/^[a-f0-9]{64}$/.test(value);

// One exact coordinator admission refusal. This is a pre-generation
// observation only; it is not model usage, a completed result, slot
// clearance, or permission to replay a different request.
function validateNativeScoutAdmissionRefusal(value){
 if(!value||typeof value!=="object"||Array.isArray(value)||
    Object.keys(value).sort().join("|")!=="authority|code|completed_model_usages|completed_tool_observations|model_request|schema|status|stream|wire_bytes|wire_sha256"||
    value.schema!=="debugai.native-scout-admission-refusal/v1"||
    value.authority!=="NEXT_REQUEST_PRE_GENERATION_ONLY"||value.status!==429||
    !ADMISSION_CODES.has(value.code)||typeof value.stream!=="boolean"||
    !isHash(value.wire_sha256)||!Number.isSafeInteger(value.wire_bytes)||value.wire_bytes<1||
    !Number.isSafeInteger(value.model_request)||value.model_request<1||
    !Number.isSafeInteger(value.completed_model_usages)||value.completed_model_usages!==value.model_request-1||
    !Number.isSafeInteger(value.completed_tool_observations)||value.completed_tool_observations<0)return null;
 return Object.freeze({...value});
}

// The retry must carry the byte-identical admitted request. A changed wire
// is a different request and cannot be accepted as recovery from admission.
function validateNativeScoutAdmissionRetryWire(value,refusal){
 if(!value||typeof value!=="object"||Array.isArray(value)||
    Object.keys(value).sort().join("|")!=="model_request|prior_wire_bytes|prior_wire_sha256|wire_bytes|wire_sha256"||
    !refusal||value.model_request!==refusal.model_request+1||
    !isHash(value.prior_wire_sha256)||value.prior_wire_sha256!==refusal.wire_sha256||
    !isHash(value.wire_sha256)||value.wire_sha256!==refusal.wire_sha256||
    !Number.isSafeInteger(value.prior_wire_bytes)||value.prior_wire_bytes!==refusal.wire_bytes||
    !Number.isSafeInteger(value.wire_bytes)||value.wire_bytes!==refusal.wire_bytes)return null;
 return Object.freeze({...value});
}

module.exports={ADMISSION_CODES,validateNativeScoutAdmissionRefusal,validateNativeScoutAdmissionRetryWire};
