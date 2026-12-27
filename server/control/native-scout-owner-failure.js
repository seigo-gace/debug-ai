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
module.exports={validateNativeScoutOwnerFailure,makeNativeScoutOwnerFailure};
