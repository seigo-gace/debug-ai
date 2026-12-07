"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {resolveEffectiveMaxTokens}=require("../adapters/ai-core.js");
test("personal model budget follows physical Gate while preserving legacy model ceiling",()=>{
  const physicalModelSpec={runtime_context_tokens:16384,max_output_tokens:12000};
  const opts={runtimeContextTokens:16384,requireRuntimeContextQualification:true,physicalModelSpec};
  const result=resolveEffectiveMaxTokens("patch_engineer",12000,opts);
  assert.equal(result.effective_max_tokens,12000);
  assert.equal(result.model_output_hard_ceiling_tokens,12000);
  assert.equal(resolveEffectiveMaxTokens("patch_engineer",15000,opts).effective_max_tokens,12000);
  assert.throws(()=>resolveEffectiveMaxTokens("patch_engineer",12000,{runtimeContextTokens:16384}),{code:"AI_CORE_MAX_TOKENS_EXCEEDS_MODEL_CEILING"});
  assert.throws(()=>resolveEffectiveMaxTokens("patch_engineer",1000,{...opts,physicalModelSpec:{...physicalModelSpec,runtime_context_tokens:10000}}),{code:"AI_CORE_PHYSICAL_MODEL_BUDGET_INVALID"});
});
