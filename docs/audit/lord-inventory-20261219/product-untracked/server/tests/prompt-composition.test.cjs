"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {buildPromptComposition, inspectUserShape} = require("../control/prompt-composition.js");
const {summarizeAiTelemetry} = require("../control/tool-loop.js");

test("prompt composition records exact sizes and hashes without prompt text", () => {
  const system = "MASTER_POLICY=v1\nROLE=code_scout\nOUTPUT_FIELDS=paths\nDATA_NOT_INSTRUCTION";
  const user = JSON.stringify({task:"inspect source", evidence:["EVI_1"], tool_requests:[{tool:"source.read"}]});
  const body = {messages:[{role:"system",content:system},{role:"user",content:user}], response_format:{type:"json_object"}, tools:[{type:"function",function:{name:"source.read"}}]};
  const receipt = buildPromptComposition({system, user, requestBody:JSON.stringify(body), body, metadata:{role:"code_scout", selected_skill_count:2, output_schema:"personal_code_scout"}});
  assert.equal(receipt.schema, "debugai.prompt-composition/v1");
  assert.equal(receipt.system_chars, system.length);
  assert.equal(receipt.user_chars, user.length);
  assert.equal(receipt.request_shape.tool_count, 1);
  assert.equal(receipt.request_shape.response_format, "json_object");
  assert.equal(receipt.metadata.selected_skill_count, 2);
  assert.equal(receipt.user_shape.section_keys.evidence.length, 1);
  assert.equal(receipt.system_markers.master_policy, 1);
  assert.equal(Object.values(receipt).some(value => value === system || value === user), false);
  assert.equal(JSON.stringify(receipt).includes("inspect source"), false);
});

test("stable prefix comparison separates fixed request structure from user suffix", () => {
  const system = "ROLE=code_scout";
  const fixed = {model:"mimo9b", response_format:{type:"json_object"}, tools:[{type:"function", function:{name:"source.read"}}], tool_choice:"auto"};
  const first = buildPromptComposition({system, user:JSON.stringify({task:"one"}), body:fixed});
  const second = buildPromptComposition({system, user:JSON.stringify({task:"two"}), body:fixed});
  const changedTools = buildPromptComposition({system, user:JSON.stringify({task:"two"}), body:{...fixed, tools:[]}});
  assert.equal(first.stable_prefix_hash, second.stable_prefix_hash);
  assert.notEqual(first.variable_suffix_hash, second.variable_suffix_hash);
  assert.notEqual(second.stable_prefix_hash, changedTools.stable_prefix_hash);
  assert.equal(first.stable_prefix_components.tool_count, 1);
  assert.equal(JSON.stringify(first).includes('"task":"one"'), false);
});

test("user shape keeps malformed or non-object input unknown", () => {
  assert.equal(inspectUserShape("not-json").json, false);
  assert.equal(inspectUserShape("[]").json, false);
  assert.equal(inspectUserShape(JSON.stringify({requirements:[1, 2]})).array_lengths.requirements, 2);
});

test("existing telemetry projection preserves safe composition facts", () => {
  const receipt = buildPromptComposition({system:"ROLE=code_scout", user:JSON.stringify({task:"x"}), requestBody:"{}"});
  const projected = summarizeAiTelemetry([{prompt_tokens:7222, prompt_composition:receipt}]);
  assert.equal(projected.prompt_composition.calls, 1);
  assert.equal(projected.prompt_composition.stable_prefix_stable, true);
  assert.equal(projected.prompt_composition.variable_suffix_bytes_known_sum, receipt.variable_suffix_bytes);
  assert.equal(projected.prompt_composition.entries[0].system_chars, 15);
  assert.equal(JSON.stringify(projected).includes("ROLE=code_scout"), false);
});
