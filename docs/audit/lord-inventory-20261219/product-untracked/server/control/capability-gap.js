"use strict";

const DETERMINISTIC_CAPABILITIES = new Set(["diff.plan", "test.plan", "rollback.plan"]);

function capabilityGapReport(skills = [], availableTools = [], { admittedTools = availableTools } = {}) {
  const runtime = new Set(Array.isArray(admittedTools) ? admittedTools : []);
  const required = [...new Set((Array.isArray(skills) ? skills : []).flatMap(skill => skill?.required_capabilities || []))];
  const missing = required.filter(capability => !DETERMINISTIC_CAPABILITIES.has(capability) && !runtime.has(capability));
  return Object.freeze({
    required: Object.freeze(required),
    available: Object.freeze(required.filter(capability => !missing.includes(capability))),
    missing: Object.freeze(missing),
    handoff: missing.length ? "PARENT_WORK_MAY_REQUEST_ADMITTED_EVIDENCE_OR_SELECT_ANOTHER_SPECIALIST" : "NONE",
    handoff_contract: Object.freeze({
      mechanism: missing.length ? "EXISTING_WORK_ITEM_MISSING_EVIDENCE_REQUESTS" : "NONE",
      request_field: missing.length ? "missing_evidence_requests" : null,
      resume: missing.length ? "SAME_WORK_ITEM_CONTINUATION" : null,
      authority: "PARENT_WORK_ONLY",
      permission_grant: false,
    }),
  });
}

module.exports = { DETERMINISTIC_CAPABILITIES, capabilityGapReport };
