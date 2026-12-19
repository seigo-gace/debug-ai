"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { capabilityGapReport } = require("../control/capability-gap.js");
const { compileInvocation } = require("../control/invocation-compiler.js");

test("capability gaps are explicit and deterministic capabilities are not reported missing", () => {
  const report = capabilityGapReport([
    { required_capabilities: ["source.read", "diff.plan", "runtime.trace.read"] },
  ], ["source.read"]);
  assert.deepEqual(report.missing, ["runtime.trace.read"]);
  assert.equal(report.available.includes("diff.plan"), true);
  assert.match(report.handoff, /PARENT_WORK/);
});

test("capability availability follows admitted Skill-Tool links, not raw runtime presence", () => {
  const report = capabilityGapReport([{ required_capabilities: ["runtime.trace.read"] }], ["runtime.trace.read"], { admittedTools: [] });
  assert.deepEqual(report.missing, ["runtime.trace.read"]);
  assert.equal(report.handoff_contract.authority, "PARENT_WORK_ONLY");
});

test("compiled invocation exposes unavailable skill capabilities without granting tools", () => {
  const invocation = compileInvocation("diagnoser", {
    task: "diagnose runtime trace",
    availableTools: ["evidence.read"],
  });
  assert.ok(invocation.capability_gaps.missing.includes("runtime.trace.read"));
  assert.match(invocation.system, /CAPABILITY_GAPS=.*runtime\.trace\.read/);
  assert.deepEqual(invocation.admitted_tool_ids, ["evidence.read"]);
  assert.equal(invocation.capability_gaps.handoff_contract.request_field, "missing_evidence_requests");
  assert.match(invocation.system, /CAPABILITY_GAP_HANDOFF=.*missing_evidence_requests/);
});
