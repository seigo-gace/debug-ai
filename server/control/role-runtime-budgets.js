"use strict";

const {getModelOutputHardCeilingForRole}=require("./model-profiles.js");

/*
 * Output policy:
 * - max_tokens is a request ceiling, not a target consumption amount.
 * - do not derive generation allowance from historical prompt/prefill timeout.
 * - model context capacity and generation ceiling are separate facts.
 * - execution must additionally clamp this source ceiling to the independently
 *   qualified AI Core runtime n_ctx before a real request is sent.
 * - a high ceiling does not force the model to consume that many tokens; normal
 *   stop conditions remain authoritative.
 *
 * Historical low-cap rationales are retained below as REFUTED/SUPERSEDED so the
 * same capability-suppressing diagnosis cannot silently reappear later.
 */
function budget(role,{turnTimeoutMs=600000,toolLoopWallMs=1200000,maxToolRounds=3,maxToolCalls=8,historicalRefutedRationale=null,qualification="SOURCE_REQUALIFICATION_REQUIRED"}={}){
  return Object.freeze({
    max_tokens:getModelOutputHardCeilingForRole(role),
    turn_timeout_ms:turnTimeoutMs,
    tool_loop_wall_ms:toolLoopWallMs,
    max_tool_rounds:maxToolRounds,
    max_tool_calls:maxToolCalls,
    output_policy:"MODEL_GENERATION_OR_CONTEXT_CEILING_THEN_RUNTIME_N_CTX_CLAMP",
    historical_refuted_rationale:historicalRefutedRationale,
    qualification
  });
}

const ROLE_RUNTIME_BUDGETS=Object.freeze({
  code_scout:budget("code_scout",{
    historicalRefutedRationale:"[REFUTED] DebugAI real self-analysis 2026-09-29; Qwen2.5-Coder prompt processing exceeded the recovered three-minute budget -> max_tokens=600"
  }),
  causal_scout:budget("causal_scout",{
    historicalRefutedRationale:"[REFUTED] DebugAI real analyze 2026-09-28; Qwen3 cold prompt processing exceeded the recovered three-minute budget -> max_tokens=600"
  }),
  researcher:budget("researcher",{
    historicalRefutedRationale:"[REFUTED] DebugAI real analyze 2026-09-28; Granite prompt processing exceeded the recovered three-minute budget -> max_tokens=600"
  }),
  diagnoser:budget("diagnoser",{
    historicalRefutedRationale:"[REFUTED] DebugAI real analyze 2026-09-28; Qwen3 thinking prompt processing exceeded the recovered four-minute budget -> max_tokens=800"
  }),
  patch_engineer:budget("patch_engineer",{
    // L3/L4 actual candidate generation aborted at 360 s with zero response bytes.
    // Use the existing 600 s role ceiling; retain the 1200 s aggregate wall budget.
    historicalRefutedRationale:"[SUPERSEDED] DebugAI r25 exact authority 2026-09-24 -> max_tokens=2048; 2026-12-04 L3/L4 360 s candidate deadline aborted before response"
  }),
  local_reviewer:budget("local_reviewer",{
    historicalRefutedRationale:"[SUPERSEDED] Contabo real Local Reviewer benchmark 2026-09-27 retained max_tokens=1024; that run qualifies its historical path, not a universal output ceiling"
  }),
});

function getRoleRuntimeBudget(role){
  const budget=ROLE_RUNTIME_BUDGETS[role];
  if(!budget)throw new Error(`ROLE_RUNTIME_BUDGET_MISSING:${role}`);
  return budget;
}
// Per-step generation ceiling for ROLE_WORK_ITEM_V1 dispatches. Evidence:
// r4-97a1ca7 researcher successful steps 116–243 completion tokens; one
// 4096-token runaway (~456 s) was discarded. Step ceilings stay well below the
// model Gate max_output_tokens so OUTPUT_LIMIT continuation can recover.
const WORK_ITEM_STEP_MAX_TOKENS_BY_ROLE=Object.freeze({
  researcher:1280,
  local_reviewer:1280,
  code_scout:1280,
  causal_scout:1536,
  diagnoser:1536,
  patch_engineer:1536,
});
// Cumulative synthesis/correction outputs cannot be split by page halving, and
// non-English answers need more tokens per character.
const WORK_ITEM_SYNTHESIS_MAX_TOKENS_BY_ROLE=Object.freeze({
  researcher:2560,
  local_reviewer:2560,
});
function workItemStepMaxTokens(role,kind="step"){
  if(kind!=="step"&&kind!=="synthesis")throw new Error(`WORK_ITEM_STEP_KIND_INVALID:${kind}`);
  const ceiling=kind==="synthesis"?(WORK_ITEM_SYNTHESIS_MAX_TOKENS_BY_ROLE[role]??WORK_ITEM_STEP_MAX_TOKENS_BY_ROLE[role]):WORK_ITEM_STEP_MAX_TOKENS_BY_ROLE[role];
  if(!Number.isInteger(ceiling))throw new Error(`WORK_ITEM_STEP_MAX_TOKENS_MISSING:${role}`);
  const hard=getModelOutputHardCeilingForRole(role);
  if(ceiling<64||ceiling>=hard)throw new Error(`WORK_ITEM_STEP_MAX_TOKENS_INVALID:${role}`);
  return ceiling;
}
function assertRoleRuntimeBudgets(){
  const expected=["code_scout","causal_scout","researcher","diagnoser","patch_engineer","local_reviewer"];
  if(Object.keys(ROLE_RUNTIME_BUDGETS).join(",")!==expected.join(","))throw new Error("ROLE_RUNTIME_BUDGET_SET_MISMATCH");
  for(const [role,b] of Object.entries(ROLE_RUNTIME_BUDGETS)){
    const expectedCeiling=getModelOutputHardCeilingForRole(role);
    if(!Number.isInteger(b.max_tokens)||b.max_tokens!==expectedCeiling)throw new Error(`ROLE_RUNTIME_MAX_TOKENS_INVALID:${role}`);
    if(b.output_policy!=="MODEL_GENERATION_OR_CONTEXT_CEILING_THEN_RUNTIME_N_CTX_CLAMP")throw new Error(`ROLE_RUNTIME_OUTPUT_POLICY_INVALID:${role}`);
    if(!Number.isInteger(b.turn_timeout_ms)||b.turn_timeout_ms<1000||b.turn_timeout_ms>600000)throw new Error(`ROLE_RUNTIME_TIMEOUT_INVALID:${role}`);
    if(!Number.isInteger(b.tool_loop_wall_ms)||b.tool_loop_wall_ms<b.turn_timeout_ms)throw new Error(`ROLE_RUNTIME_WALL_INVALID:${role}`);
    if(!Number.isInteger(b.max_tool_rounds)||b.max_tool_rounds<1||b.max_tool_rounds>3)throw new Error(`ROLE_RUNTIME_TOOL_ROUNDS_INVALID:${role}`);
    if(!Number.isInteger(b.max_tool_calls)||b.max_tool_calls<1||b.max_tool_calls>8)throw new Error(`ROLE_RUNTIME_TOOL_CALLS_INVALID:${role}`);
    if(!String(b.historical_refuted_rationale||"").includes("["))throw new Error(`ROLE_RUNTIME_HISTORY_REQUIRED:${role}`);
    if(Object.hasOwn(WORK_ITEM_STEP_MAX_TOKENS_BY_ROLE,role)){workItemStepMaxTokens(role);workItemStepMaxTokens(role,"synthesis");}
  }
  return true;
}

module.exports={ROLE_RUNTIME_BUDGETS,getRoleRuntimeBudget,workItemStepMaxTokens,assertRoleRuntimeBudgets};
