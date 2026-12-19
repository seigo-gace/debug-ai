"use strict";

const {isPersonalModel}=require("../roles.js");

const CAPABILITY_ENVELOPE_VERSION="debugai.capability-envelope/v1";
const WORK_UNIT_MODES=Object.freeze(["MICRO","BOUNDED","COMPOSITE"]);
const MODEL_CLASSES=Object.freeze({deepseek4b:"SLM_4B",qwen38:"SLM_4B",mimo9b:"SLM_9B",dasd4b:"SLM_4B",coder:"LEGACY_ROLE_MODEL",qwen35:"LEGACY_ROLE_MODEL",granite:"LEGACY_ROLE_MODEL",ministral:"LEGACY_ROLE_MODEL",legacy:"LEGACY_ROLE_MODEL"});

// These are packing profiles, not semantic-quality claims. A measured model
// profile may replace them only after a fixed-source comparison. Until then,
// the envelope is deliberately conservative and remains UNQUALIFIED.
const PROJECTION_LIMITS=Object.freeze({
  MICRO:Object.freeze([700,600,500,400,320,240,160,96]),
  BOUNDED:Object.freeze([500,420,340,280,220,160,96]),
  COMPOSITE:Object.freeze([360,300,240,192,144,96])
});

function count(value,name,{max=100000}={}){
  if(value===undefined||value===null)return 0;
  if(!Number.isSafeInteger(value)||value<0||value>max)throw new Error(`CAPABILITY_${name.toUpperCase()}_INVALID`);
  return value;
}

function classifyWorkUnit({pathCount=0,evidenceCount=0,dependencyHops=0,toolCalls=0,outputFields=0}={}){
  const values={pathCount:count(pathCount,"path_count",{max:1000}),evidenceCount:count(evidenceCount,"evidence_count"),dependencyHops:count(dependencyHops,"dependency_hops",{max:1000}),toolCalls:count(toolCalls,"tool_calls",{max:1000}),outputFields:count(outputFields,"output_fields",{max:1000})};
  if(values.pathCount<=1&&values.evidenceCount<=4&&values.dependencyHops<=1&&values.toolCalls<=2&&values.outputFields<=5)return {mode:"MICRO",stats:Object.freeze(values)};
  if(values.pathCount<=3&&values.evidenceCount<=10&&values.dependencyHops<=2&&values.toolCalls<=4&&values.outputFields<=8)return {mode:"BOUNDED",stats:Object.freeze(values)};
  return {mode:"COMPOSITE",stats:Object.freeze(values)};
}

function makeCapabilityEnvelope({model,role,stats={},runtimeContextTokens=null,effectiveOutputTokens=null,qualification="UNQUALIFIED"}={}){
  if(typeof model!=="string"||!MODEL_CLASSES[model])throw new Error("CAPABILITY_MODEL_UNKNOWN");
  if(typeof role!=="string"||!role.trim())throw new Error("CAPABILITY_ROLE_REQUIRED");
  if(!["UNQUALIFIED","MEASUREMENT_ONLY","QUALIFIED"].includes(qualification))throw new Error("CAPABILITY_QUALIFICATION_INVALID");
  if(runtimeContextTokens!==null&&(!Number.isSafeInteger(runtimeContextTokens)||runtimeContextTokens<1))throw new Error("CAPABILITY_CONTEXT_INVALID");
  if(effectiveOutputTokens!==null&&(!Number.isSafeInteger(effectiveOutputTokens)||effectiveOutputTokens<1))throw new Error("CAPABILITY_OUTPUT_INVALID");
  const classified=classifyWorkUnit(stats),mode=classified.mode;
  const packingOutputTokens=runtimeContextTokens===null||effectiveOutputTokens===null?null:Math.min(effectiveOutputTokens,Math.max(256,Math.floor(runtimeContextTokens*0.25)));
  return Object.freeze({schema:CAPABILITY_ENVELOPE_VERSION,model,model_class:MODEL_CLASSES[model],personal_model:isPersonalModel(model),role,qualification,work_unit_mode:mode,projection_limits:Object.freeze([...PROJECTION_LIMITS[mode]]),runtime_context_tokens:runtimeContextTokens,effective_output_tokens:effectiveOutputTokens,packing_output_tokens:packingOutputTokens,stats:classified.stats,source_of_limits:"DETERMINISTIC_PACKING_PROFILE_ONLY",semantic_quality_status:"UNKNOWN_UNTIL_FIXED_SOURCE_MEASUREMENT"});
}

function assertCapabilityEnvelope(envelope){
  if(!envelope||envelope.schema!==CAPABILITY_ENVELOPE_VERSION||!MODEL_CLASSES[envelope.model]||typeof envelope.role!=="string"||!envelope.role.trim()||!WORK_UNIT_MODES.includes(envelope.work_unit_mode))throw new Error("CAPABILITY_ENVELOPE_INVALID");
  if(envelope.personal_model!==isPersonalModel(envelope.model))throw new Error("CAPABILITY_MODEL_CLASS_INVALID");
  if(!["UNQUALIFIED","MEASUREMENT_ONLY","QUALIFIED"].includes(envelope.qualification))throw new Error("CAPABILITY_QUALIFICATION_INVALID");
  if(!Array.isArray(envelope.projection_limits)||envelope.projection_limits.length<1||envelope.projection_limits.some(x=>!Number.isSafeInteger(x)||x<96))throw new Error("CAPABILITY_PROJECTION_LIMITS_INVALID");
  const context=envelope.runtime_context_tokens,output=envelope.effective_output_tokens,packing=envelope.packing_output_tokens;
  if(context!==null&&(!Number.isSafeInteger(context)||context<1))throw new Error("CAPABILITY_CONTEXT_INVALID");
  if(output!==null&&(!Number.isSafeInteger(output)||output<1))throw new Error("CAPABILITY_OUTPUT_INVALID");
  if(packing!==null&&(!Number.isSafeInteger(packing)||packing<1))throw new Error("CAPABILITY_PACKING_INVALID");
  const expectedPacking=context===null||output===null?null:Math.min(output,Math.max(256,Math.floor(context*0.25)));
  if(packing!==expectedPacking)throw new Error("CAPABILITY_PACKING_MISMATCH");
  if(envelope.semantic_quality_status!=="UNKNOWN_UNTIL_FIXED_SOURCE_MEASUREMENT")throw new Error("CAPABILITY_QUALITY_CLAIM_INVALID");
  return true;
}

module.exports={CAPABILITY_ENVELOPE_VERSION,WORK_UNIT_MODES,MODEL_CLASSES,PROJECTION_LIMITS,classifyWorkUnit,makeCapabilityEnvelope,assertCapabilityEnvelope};
