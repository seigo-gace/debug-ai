"use strict";

const {contentHash, stableStringify} = require("./durable-contracts.js");

const TRANSPORT_FAILURE_CODES = new Set([
  "AI_CORE_TIMEOUT",
  "AI_CORE_QUEUE_TIMEOUT",
  "AI_CORE_ABORTED",
  "AI_CORE_HTTP",
  "COMMAND_GATE_INFERENCE_HTTP",
  "COMMAND_GATE_INCOMPLETE_RESPONSE",
]);

const DETERMINISTIC_FAILURE_PREFIXES = [
  "ROLE_CLAIM_BINDING_INVALID",
  "ROLE_CLAIM_EVIDENCE_INVALID",
  "ROLE_OUTPUT_",
  "ROLE_SEMANTIC_INVALID",
  "INVOCATION_",
  "SCOUT_PAGE_PROTOCOL_INVALID",
  "PATCH_CANDIDATE_",
  "NO_SEMANTIC_PROGRESS",
  "ROLE_COMPLETION_NOT_QUALIFIED",
  "MODEL_FINAL_REJECTED",
  "MODEL_INTERMEDIATE_REJECTED",
];

function headFailureCode(code) {
  return String(code || "EXECUTION_ERROR").split(":")[0].slice(0, 80);
}

function parseBindingFailureDetails(message) {
  const text = String(message || "");
  const match = /^ROLE_CLAIM_BINDING_INVALID:([a-z_]+):(.+)$/.exec(text);
  if (!match) return null;
  return {
    role: match[1],
    binding_errors: match[2].split("|").filter(Boolean).sort(),
  };
}

function digestEvidenceSet(evidenceIds) {
  const ids = [...new Set((evidenceIds || []).map(String).filter(Boolean))].sort();
  return contentHash({evidence_ids: ids});
}

function digestRejectedRoleOutput(output) {
  if (output === null || output === undefined) return null;
  const value = typeof output === "string" ? output : stableStringify(scrubRejectedOutputSurface(output));
  if (!value) return null;
  return contentHash({rejected_role_output_surface: value});
}

function scrubRejectedOutputSurface(value) {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) {
    return value.map(scrubRejectedOutputSurface);
  }
  const out = {};
  for (const key of Object.keys(value).sort()) {
    if (["statement", "answer", "reason", "summary", "content", "excerpt", "raw", "text"].includes(key)) continue;
    const item = value[key];
    if (key === "claims" && Array.isArray(item)) {
      out.claims = item.map(claim => {
        if (!claim || typeof claim !== "object") return claim;
        const slim = {};
        for (const ck of Object.keys(claim).sort()) {
          if (ck === "statement") continue;
          slim[ck] = scrubRejectedOutputSurface(claim[ck]);
        }
        return slim;
      });
      continue;
    }
    out[key] = scrubRejectedOutputSurface(item);
  }
  return out;
}

function buildRetryConditionFingerprint({
  failure_code,
  input_binding = null,
  analysis_input_digest = null,
  evidence_digest = null,
  rejected_output_digest = null,
  progress_digest = null,
  correction_generation = 0,
  claim_validation = null,
  binding_errors = null,
} = {}) {
  return contentHash({
    failure_code: headFailureCode(failure_code),
    input_binding: input_binding ?? null,
    analysis_input_digest: analysis_input_digest ?? null,
    evidence_digest: evidence_digest ?? null,
    rejected_output_digest: rejected_output_digest ?? null,
    progress_digest: progress_digest ?? null,
    correction_generation: Number.isInteger(correction_generation) && correction_generation >= 0 ? correction_generation : 0,
    claim_validation: claim_validation ?? null,
    binding_errors: binding_errors ?? null,
  });
}

function isTransportOrCapacityFailure(failure = {}) {
  const code = headFailureCode(failure.code);
  if (failure.retryable === true) return true;
  if (TRANSPORT_FAILURE_CODES.has(code)) {
    if (code === "COMMAND_GATE_INFERENCE_HTTP" || code === "AI_CORE_HTTP") {
      const status = failure.upstream_http_status;
      if (status === 422 && failure.upstream_reported_code === "LOCAL_CHAT_CONTEXT_INSUFFICIENT") return false;
      if (status === 503 || status === 502 || status === 504 || status === 429) return true;
      if (failure.upstream_reported_code && /TIMEOUT|UNAVAILABLE|RATE|CAPACITY/i.test(failure.upstream_reported_code)) return true;
      return status >= 500 && status <= 599;
    }
    if (failure.timeout_class === "TRANSPORT_TIMEOUT" || failure.timeout_class === "QUEUE_TIMEOUT") return true;
    return true;
  }
  if (failure.timeout_class === "DEADLINE_ABORT" && failure.retryable !== false) return false;
  return false;
}

function isDeterministicExecutionFailure(failure = {}) {
  const code = headFailureCode(failure.code);
  if (failure.retryable === false && !TRANSPORT_FAILURE_CODES.has(code)) return true;
  if (failure.failure_class === "LOCAL_CONTEXT_ADMISSION" || failure.failure_class === "LOCAL_INVOCATION_CONTRACT") return true;
  if (failure.claim_validation) return true;
  return DETERMINISTIC_FAILURE_PREFIXES.some(prefix => code.startsWith(prefix));
}

function evaluateAutonomousRetryFingerprint({priorFailure, nextFingerprint, failure, isWorkItemPending = false}) {
  if (isWorkItemPending || !priorFailure || !nextFingerprint) {
    return {blocked: false, retry_condition_fingerprint: nextFingerprint};
  }
  const priorFingerprint = priorFailure.retry_condition_fingerprint;
  if (!priorFingerprint || priorFingerprint !== nextFingerprint) {
    return {blocked: false, retry_condition_fingerprint: nextFingerprint};
  }
  if (isTransportOrCapacityFailure(failure) || !isDeterministicExecutionFailure(failure)) {
    return {blocked: false, retry_condition_fingerprint: nextFingerprint};
  }
  const original = headFailureCode(failure.code);
  return {
    blocked: true,
    retry_condition_fingerprint: nextFingerprint,
    terminal_code: `RETRY_NO_CHANGED_CONDITION:${original}`,
    failure_class: "DETERMINISTIC_RETRY_NO_PROGRESS",
    retryable: false,
  };
}

module.exports = {
  headFailureCode,
  parseBindingFailureDetails,
  digestEvidenceSet,
  digestRejectedRoleOutput,
  buildRetryConditionFingerprint,
  isTransportOrCapacityFailure,
  isDeterministicExecutionFailure,
  evaluateAutonomousRetryFingerprint,
};