"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const {ownerCommandGateConfig,normalizeSupportConfig}=require("../adapters/core-inference-support.js");
const modelNames=["deepseek4b","qwen38","mimo9b","dasd4b"];
const gateConfig=Object.fromEntries(modelNames.map(model=>[model,{max_output_tokens:4096}]));
const raw=JSON.stringify(gateConfig);
const support=Object.fromEntries(modelNames.map(model=>[model,{answer_reserve_tokens:model==="dasd4b"?768:256}]));
test("personal headless mode keeps the four configured owner gates and their validation",()=>{
  const gates=ownerCommandGateConfig(raw,{personalDevelopment:true,chatEnabled:false});
  assert.deepEqual(gates,gateConfig);
  const normalized=normalizeSupportConfig(support,{personalDevelopment:true,dasdNativeAdvisory:true,gates});
  assert.deepEqual(Object.keys(normalized),[...modelNames].sort());
  assert.throws(()=>normalizeSupportConfig(support,{personalDevelopment:true,dasdNativeAdvisory:true,gates:{mimo9b:gateConfig.mimo9b}}),/AI_CORE_INFERENCE_SUPPORT_CONFIG_INVALID/);
});
test("legacy headless remains unconfigured and chat-enabled configurations are unchanged",()=>{
  assert.equal(ownerCommandGateConfig(raw,{personalDevelopment:false,chatEnabled:false}),null);
  assert.deepEqual(ownerCommandGateConfig(raw,{personalDevelopment:false,chatEnabled:true}),gateConfig);
  assert.deepEqual(ownerCommandGateConfig(raw,{personalDevelopment:true,chatEnabled:true}),gateConfig);
});
test("personal headless invalid/missing explicit gate config cannot invent owner routes",()=>{
  assert.throws(()=>ownerCommandGateConfig("{",{personalDevelopment:true,chatEnabled:false}),SyntaxError);
  const gates=ownerCommandGateConfig("",{personalDevelopment:true,chatEnabled:false});
  assert.deepEqual(gates,{});
  assert.throws(()=>normalizeSupportConfig(support,{personalDevelopment:true,dasdNativeAdvisory:true,gates}),/AI_CORE_INFERENCE_SUPPORT_CONFIG_INVALID/);
});
