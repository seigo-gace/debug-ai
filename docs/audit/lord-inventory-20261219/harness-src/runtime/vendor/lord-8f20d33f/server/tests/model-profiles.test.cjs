"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {PROFILE_VERSION,RUNTIME_MIN_INPUT_RESERVE_TOKENS,OUTPUT_HEADROOM_TOKENS,MODEL_PROFILES,PERSONAL_MODEL_PROFILES,ROLE_PROFILE,getModelProfileForRole,getPersonalModelProfile,resolveBoundedReasoningBudgets,getModelOutputHardCeilingForRole,assertModelProfiles}=require("../control/model-profiles.js");

test("model profiles preserve six-role backend authority and separate context from output request ceilings",()=>{
  assert.equal(PROFILE_VERSION,"debugai.model-profile/v4");assert.equal(RUNTIME_MIN_INPUT_RESERVE_TOKENS,1000);assert.equal(OUTPUT_HEADROOM_TOKENS,RUNTIME_MIN_INPUT_RESERVE_TOKENS);assert.equal(assertModelProfiles(),true);assert.equal(Object.keys(ROLE_PROFILE).length,6);assert.equal(getModelProfileForRole("code_scout").id,"coder");assert.equal(getModelProfileForRole("diagnoser").id,"qwen3");assert.equal(getModelProfileForRole("local_reviewer").id,"ministral");
  assert.equal(MODEL_PROFILES.coder.context.native_context_tokens,131072);assert.equal(MODEL_PROFILES.coder.context.declared_generation_max_tokens,8192);assert.equal(MODEL_PROFILES.qwen3.context.native_context_tokens,32768);assert.equal(MODEL_PROFILES.qwen3.context.extended_context_tokens,131072);assert.equal(MODEL_PROFILES.granite.context.native_context_tokens,131072);assert.equal(MODEL_PROFILES.granite.context.extended_context_tokens,524288);assert.equal(MODEL_PROFILES.ministral.context.native_context_tokens,262144);
  assert.equal(getModelOutputHardCeilingForRole("code_scout"),8192);assert.equal(getModelOutputHardCeilingForRole("patch_engineer"),8192);assert.equal(getModelOutputHardCeilingForRole("diagnoser"),32768);assert.equal(getModelOutputHardCeilingForRole("researcher"),131072);assert.equal(getModelOutputHardCeilingForRole("local_reviewer"),262144);
  for(const profile of Object.values(MODEL_PROFILES)){assert.ok(profile.context.authority.startsWith("https://"));assert.equal(profile.context.runtime_context_tokens,null);assert.equal(profile.context.runtime_context_qualified,false);assert.ok(profile.context.output_request_ceiling_tokens<=profile.context.native_context_tokens);}
});

test("model profiles record measured server speed without prematurely changing sampling",()=>{
  assert.equal(MODEL_PROFILES.coder.observed_generation_tps,14.66);assert.equal(MODEL_PROFILES.qwen3.observed_generation_tps,4.18);assert.equal(MODEL_PROFILES.granite.observed_generation_tps,5.82);assert.equal(MODEL_PROFILES.ministral.observed_generation_tps,7.98);
  for(const profile of Object.values(MODEL_PROFILES)){assert.equal(profile.sampling.current_temperature,0);assert.equal(profile.sampling.requested_temperature,0);assert.equal(profile.sampling.effective_temperature,null);assert.equal(profile.sampling.effective_temperature_confirmed,false);assert.equal(profile.sampling.enforcement,"CURRENT_COMPATIBILITY");assert.equal(profile.sampling.qualification,"PENDING_ROLE_BENCHMARK");assert.equal(profile.structured_output.semantic_validation,"APPLICATION_REQUIRED");assert.equal(profile.runtime_identity.serving_stack,"llama.cpp+llama-swap");assert.equal(profile.runtime_identity.runtime_version,null);assert.equal(profile.runtime_identity.model_artifact_digest,null);assert.equal(profile.observability.prompt_eval_ms,null);assert.equal(profile.observability.decode_ms,null);assert.equal(profile.observability.cache_hit_tokens,null);assert.equal(profile.observability.ttft_ms,null);assert.equal(profile.observability.peak_ram_mb,null);}
});

test("qwen3 keeps causal scout non-thinking and diagnoser thinking as separate unqualified role modes",()=>{
  assert.equal(MODEL_PROFILES.qwen3.current_role_modes.causal_scout.thinking,false);assert.equal(MODEL_PROFILES.qwen3.current_role_modes.diagnoser.thinking,true);assert.equal(MODEL_PROFILES.qwen3.current_role_modes.causal_scout.effective_thinking,null);assert.equal(MODEL_PROFILES.qwen3.current_role_modes.causal_scout.effective_thinking_confirmed,false);assert.equal(MODEL_PROFILES.qwen3.current_role_modes.diagnoser.effective_thinking,null);assert.equal(MODEL_PROFILES.qwen3.current_role_modes.diagnoser.effective_thinking_confirmed,false);assert.equal(MODEL_PROFILES.qwen3.current_role_modes.diagnoser.qualification,"PENDING_ROLE_BENCHMARK");
});

test("dasd4b personal profile records always-on bounded reasoning budgets within 8192 context",()=>{
  assert.equal(PERSONAL_MODEL_PROFILES.dasd4b.context.native_context_tokens,8192);
  assert.equal(PERSONAL_MODEL_PROFILES.dasd4b.bounded_reasoning.reasoning_budget_tokens,1200);
  assert.equal(PERSONAL_MODEL_PROFILES.dasd4b.bounded_reasoning.answer_budget_tokens,768);
  assert.equal(getPersonalModelProfile("dasd4b").id,"dasd4b");
  assert.deepEqual(resolveBoundedReasoningBudgets("dasd4b"),{reasoning_budget_tokens:1200,answer_budget_tokens:768,path:null});
});
