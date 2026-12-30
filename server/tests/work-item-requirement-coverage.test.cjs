"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {workItemResponseFormat,WORK_ITEM_ENVELOPE}=require("../control/invocation-compiler.js");
const {PERSONAL_MODEL_IDS}=require("../roles.js");
const {
  researcherRecoveryWorkItemResponseFormat,
  researcherSourceWorkItemResponseFormat,
  validateWorkItemEnvelopeBounds,
  validateRequest,
  executeCommandModel,
}=require("../adapters/command-model-gate.js");

const ids=["req-0","req-1"];
const researcherResult=(extra)=>({research_status:"SUPPORTED",answer:"ok",evidence_refs:["EVI_"+"a".repeat(24)],rejected_source_refs:[],contradictions:[],bound_version:null,...extra});
const coverage=rows=>({requirement_item_coverage:rows});

test("generic work-item schema is unchanged without researchRequirementItemIds",()=>{
  const baseline=JSON.stringify(workItemResponseFormat().schema);
  const recovery=JSON.stringify(researcherRecoveryWorkItemResponseFormat(ids).schema);
  assert.notEqual(baseline,recovery);
  assert.equal(JSON.stringify(workItemResponseFormat().schema),baseline);
});

test("requirement coverage schema is required on researcher recovery and source variants when ids are admitted",()=>{
  const generic=researcherRecoveryWorkItemResponseFormat(ids).schema.oneOf.find(v=>v.properties.result).properties.result.anyOf[0];
  assert.ok(generic.required.includes("requirement_item_coverage"));
  assert.deepEqual(generic.properties.requirement_item_coverage.items.properties.item_id.enum,ids);
  assert.equal(generic.properties.requirement_item_coverage.maxItems,ids.length*2);
  const source=researcherSourceWorkItemResponseFormat("TRE_"+"a".repeat(24),undefined,ids).schema.oneOf.find(v=>v.properties.result).properties.result.anyOf[0];
  assert.ok(source.required.includes("requirement_item_coverage"));
  const plain=researcherSourceWorkItemResponseFormat("TRE_"+"a".repeat(24)).schema.oneOf.find(v=>v.properties.result).properties.result.anyOf[0];
  assert.equal(Object.hasOwn(plain.properties,"requirement_item_coverage"),false);
});

test("post-decode coverage rules fail closed for directive and supported rows",()=>{
  const opts={researchRequirementItemIds:ids,workItemRole:"researcher"};
  assert.throws(()=>validateWorkItemEnvelopeBounds({status:"COMPLETE",result:researcherResult(coverage([{item_id:"req-0",disposition:"supported",evidence_refs:[],reason:""}]))},opts),e=>e.code==="COMMAND_GATE_WORK_ITEM_REQUIREMENT_COVERAGE_INVALID");
  assert.throws(()=>validateWorkItemEnvelopeBounds({status:"COMPLETE",result:researcherResult(coverage([{item_id:"req-0",disposition:"directive",evidence_refs:[],reason:""}]))},opts),e=>e.code==="COMMAND_GATE_WORK_ITEM_REQUIREMENT_COVERAGE_INVALID");
  assert.throws(()=>validateWorkItemEnvelopeBounds({status:"COMPLETE",result:researcherResult(coverage([{item_id:"req-0",disposition:"directive",evidence_refs:["EVI_"+"a".repeat(24)],reason:"use only stable ids"}]))},opts),e=>e.code==="COMMAND_GATE_WORK_ITEM_REQUIREMENT_COVERAGE_INVALID");
  assert.doesNotThrow(()=>validateWorkItemEnvelopeBounds({status:"COMPLETE",result:researcherResult(coverage([{item_id:"req-0",disposition:"directive",evidence_refs:[],reason:"constraint only"}]))},opts));
  assert.doesNotThrow(()=>validateWorkItemEnvelopeBounds({status:"COMPLETE",result:researcherResult(coverage([{item_id:"req-0",disposition:"supported",evidence_refs:["EVI_"+"a".repeat(24)],reason:""}]))},opts));
});

test("validateRequest admits researcher option only for personal work-item researcher role",()=>{
  const model="qwen38",spec={model_id:PERSONAL_MODEL_IDS[model],max_output_tokens:4096};
  const base={system:"s",user:"u",maxTokens:1024,deadlineAt:Date.now()+10000,dataClass:"LOCAL_ONLY",outputEnvelope:WORK_ITEM_ENVELOPE,workItemRole:"researcher"};
  assert.doesNotThrow(()=>validateRequest(model,spec,{...base,researchRequirementItemIds:ids},false));
  assert.throws(()=>validateRequest(model,spec,{...base,researchRequirementItemIds:["bad"]},false),/COMMAND_GATE_RESEARCH_REQUIREMENT_ITEM_IDS_INVALID/);
  assert.throws(()=>validateRequest(model,spec,{...base,workItemRole:"diagnoser",researchRequirementItemIds:ids},false),/COMMAND_GATE_RESEARCH_REQUIREMENT_ITEM_IDS_INVALID/);
});

test("executeCommandModel selects recovery coverage grammar for ledger calls",async()=>{
  const model="qwen38";
  const spec={origin:"http://127.0.0.1:18188",model_id:PERSONAL_MODEL_IDS[model],runtime_context_tokens:8192,max_output_tokens:4096};
  let format;
  await executeCommandModel({model,spec,options:{system:"s",user:"u",maxTokens:512,deadlineAt:Date.now()+10000,dataClass:"LOCAL_ONLY",outputEnvelope:WORK_ITEM_ENVELOPE,workItemRole:"researcher",researchRequirementItemIds:ids},fetchImpl:async(_,o)=>{
    if(o.method==="GET")return {ok:true,status:200,text:async()=>JSON.stringify({object:"list",data:[{object:"model",id:PERSONAL_MODEL_IDS[model]}]}),body:null};
    format=JSON.parse(o.body).response_format;
    return {ok:true,status:200,body:null,text:async()=>JSON.stringify({model:PERSONAL_MODEL_IDS[model],choices:[{finish_reason:"stop",message:{content:JSON.stringify({status:"BLOCKED",reason:"x"})}}],usage:{prompt_tokens:1,completion_tokens:1,total_tokens:2}})};
  },apiKey:"fixture",timeoutMs:10000,externalQualification:false});
  const complete=format.schema.oneOf.find(v=>v.properties.result).properties.result.anyOf[0];
  assert.ok(complete.required.includes("requirement_item_coverage"));
});

test("ai-core forwards researchRequirementItemIds into gate work-item grammar",async()=>{
  const {createAiCoreAdapter}=require("../adapters/ai-core.js");
  const {PERSONAL_MODEL_IDS,PERSONAL_MODEL_PORTS}=require("../roles.js");
  const gates=Object.fromEntries(Object.entries(PERSONAL_MODEL_IDS).map(([k,model_id])=>[k,{model_id,origin:`http://127.0.0.1:${PERSONAL_MODEL_PORTS[k]}`,runtime_context_tokens:8192,max_output_tokens:4096}]));
  let format;
  const ai=createAiCoreAdapter({baseUrl:"http://127.0.0.1:18187",apiKey:"test",dispatchMode:"model_gates",commandModelGates:gates,personalDevelopment:true,runtimeContextTokens:8192,dispatcher:{},fetchImpl:async(_,o)=>{
    if(o.method==="GET")return {ok:true,status:200,text:async()=>JSON.stringify({object:"list",data:[{object:"model",id:PERSONAL_MODEL_IDS.qwen38}]}),body:null};
    format=JSON.parse(o.body).response_format;
    return {ok:true,status:200,body:null,text:async()=>JSON.stringify({model:PERSONAL_MODEL_IDS.qwen38,choices:[{finish_reason:"stop",message:{content:JSON.stringify({status:"BLOCKED",reason:"x"})}}],usage:{}})};
  }});
  await ai.call("researcher",{outputEnvelope:WORK_ITEM_ENVELOPE,user:"{}",system:"extra",maxTokens:4096,deadlineAt:Date.now()+60000,researchRequirementItemIds:ids,excludeQueueFromDeadline:true,queueTimeoutMs:60000,timeoutMsOverride:60000});
  assert.ok(format.schema.oneOf.find(v=>v.properties.result).properties.result.anyOf[0].required.includes("requirement_item_coverage"));
});