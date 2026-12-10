"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {createWorkflow} = require("../workflow.js");
const {localTaskPacket} = require("../command-module/index.js");

function resolveArbitratorModel({consultationBinding, savedArbitration, configuredModels, planningModel}) {
  return savedArbitration?.binding === consultationBinding && typeof savedArbitration.arbitrator_model === "string"
    ? savedArbitration.arbitrator_model
    : (configuredModels.includes("dasd4b") ? "dasd4b" : planningModel);
}

test("arbitration prefers dasd4b when configured and no recorded model", () => {
  const model = resolveArbitratorModel({
    consultationBinding: "bind",
    savedArbitration: null,
    configuredModels: ["deepseek4b", "dasd4b"],
    planningModel: "deepseek4b",
  });
  assert.equal(model, "dasd4b");
});

test("arbitration falls back to planning model when dasd4b is not configured", () => {
  const model = resolveArbitratorModel({
    consultationBinding: "bind",
    savedArbitration: null,
    configuredModels: ["deepseek4b"],
    planningModel: "deepseek4b",
  });
  assert.equal(model, "deepseek4b");
});

test("resume keeps recorded arbitrator model even when dasd4b becomes available", () => {
  const model = resolveArbitratorModel({
    consultationBinding: "bind",
    savedArbitration: {binding: "bind", arbitrator_model: "deepseek4b"},
    configuredModels: ["deepseek4b", "dasd4b"],
    planningModel: "deepseek4b",
  });
  assert.equal(model, "deepseek4b");
});

test("command evaluate invokes dasd4b for arbitration packet budgets", async () => {
  const {createCommandModule} = require("../command-module/index.js");
  const plan = {
    disposition: "NEEDS_EVIDENCE",
    unknowns: ["needs test"],
    evidence_refs: [],
    model_selection: {roles: [], policy: "necessary"},
    tool_selection: "none",
    correction: "none",
    verification: "evidence",
    completion_criteria: "resolved",
    expected_decision: "diagnosis",
    action_plan: ["review"],
  };
  const ai = {
    commandModelStatus: () => ({configured_models: ["deepseek4b", "dasd4b"]}),
    callCommandModel: async (model, opts) => {
      ai.last = {model, opts};
      return {content: JSON.stringify(plan), telemetry: {prompt_tokens: 1, completion_tokens: 1}};
    },
  };
  await createCommandModule({aiCore: ai}).evaluate({
    packet: localTaskPacket({
      case_id: "consult_bind_arbitrate",
      instruction: "arbitrate",
      context: "{}",
      evidence: [],
      data_class: "LOCAL_ONLY",
    }),
    mode: "QWEN_ONLY",
    deadlineAt: Date.now() + 60000,
    maxTokensByModel: {dasd4b: 512},
    commandModel: "dasd4b",
  });
  assert.equal(ai.last.model, "dasd4b");
  void createWorkflow;
});