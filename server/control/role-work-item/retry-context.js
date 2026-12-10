"use strict";

const {contentHash} = require("../../../orchestrator/durable-contracts.js");
const {digestEvidenceSet, digestRejectedRoleOutput} = require("../../../orchestrator/execution-retry-fingerprint.js");
const {collectEvidenceIdsFromProgress} = require("../durable-execution-failure.js");

function retryMetaFromWorkItemState({role, inputBinding, progress, evidenceIds = null, rejectedOutput = null, correctionGeneration = 0} = {}) {
  const ids = evidenceIds || collectEvidenceIdsFromProgress(progress);
  return {
    role: role ?? null,
    input_binding: inputBinding ?? null,
    evidence_ids: [...new Set(ids.map(String).filter(Boolean))].sort(),
    progress_digest: progress ? contentHash(progress) : null,
    rejected_output_digest: digestRejectedRoleOutput(rejectedOutput),
    correction_generation: Number.isInteger(correctionGeneration) && correctionGeneration >= 0 ? correctionGeneration : 0,
  };
}

function attachRetryConditionMeta(error, meta) {
  if (!error || typeof error !== "object") return error;
  error.meta = {...(error.meta || {}), ...meta, evidence_digest: digestEvidenceSet(meta.evidence_ids)};
  return error;
}

module.exports = {retryMetaFromWorkItemState, attachRetryConditionMeta};