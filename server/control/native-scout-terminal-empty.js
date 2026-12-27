"use strict";
// Finite native SDK observation: no role result, backend-slot clearance,
// physical measurement or retry authority is implied by this envelope.
function validateNativeScoutTerminalEmpty(value){
  if(!value||typeof value!=="object"||Array.isArray(value)||
     Object.keys(value).sort().join("|")!=="authority|completed_model_usages|completed_tool_requests|finish_reason|model_request|schema|stream"||
     value.schema!=="debugai.native-scout-terminal-empty/v1"||value.authority!=="SDK_TERMINAL_OBSERVATION_ONLY"||
     value.stream!==true||!Number.isSafeInteger(value.model_request)||value.model_request<1||value.model_request>128||
     value.completed_model_usages!==value.model_request||value.completed_tool_requests!==0||
     !["stop","length"].includes(value.finish_reason))return null;
  return Object.freeze({...value});
}
module.exports={validateNativeScoutTerminalEmpty};
