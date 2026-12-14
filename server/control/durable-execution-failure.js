"use strict";

const {contentHash} = require("../../orchestrator/durable-contracts.js");
const {
  headFailureCode,
  parseBindingFailureDetails,
  digestEvidenceSet,
  digestRejectedRoleOutput,
  buildRetryConditionFingerprint,
  evaluateAutonomousRetryFingerprint,
} = require("../../orchestrator/execution-retry-fingerprint.js");

function collectEvidenceIdsFromProgress(progress) {
  const ids = [];
  if (!progress || typeof progress !== "object") return ids;
  if (Array.isArray(progress.evidence_refs)) ids.push(...progress.evidence_refs);
  const recovery = progress.research_recovery || progress.scout_recovery;
  if (recovery && Array.isArray(recovery.findings)) {
    for (const finding of recovery.findings) {
      if (Array.isArray(finding?.evidence_refs)) ids.push(...finding.evidence_refs);
    }
  }
  return ids;
}

function resolveRoleWorkItemRecord({authority, manifest, runId, role, readRecord}) {
  const refs = manifest?.workflow_input_refs || {};
  let selected = null;
  for (const [index, ref] of Object.entries(refs)) {
    if (!/^role_work_item_[a-f0-9]{64}$/.test(index) || typeof ref !== "string") continue;
    const record = readRecord(ref);
    if (!record || record.schema !== "role-work-item-continuation/v1") continue;
    let tuple;
    try {
      tuple = JSON.parse(record.key);
    } catch {
      continue;
    }
    if (!Array.isArray(tuple) || tuple.length !== 3 || tuple[0] !== runId) continue;
    if (role && tuple[1] !== role) continue;
    if (!selected || (Number(record.revision) || 0) > (Number(selected.record.revision) || 0)) {
      selected = {index, ref, record, work_item_id: tuple[2]};
    }
  }
  return selected;
}

function resolveRetryConditionContext({authority, runId, manifest, error, readDurableAnalysisInput = null}) {
  const meta = error?.meta || {};
  const role = meta.role || null;
  const readRecord = ref => authority.readDurableRecord(ref);
  const workItem = resolveRoleWorkItemRecord({authority, manifest, runId, role, readRecord});
  let analysis_input_digest = null;
  const analysisRef = manifest?.workflow_input_refs?.analysis_input;
  if (analysisRef && typeof readDurableAnalysisInput === "function") {
    try {
      const loaded = readDurableAnalysisInput({authority, recordPath: analysisRef});
      analysis_input_digest = loaded?.record?.payload_digest || null;
    } catch {
      analysis_input_digest = null;
    }
  }
  const bindingDetails = parseBindingFailureDetails(error?.message);
  const evidenceIds = Array.isArray(meta.evidence_ids)
    ? meta.evidence_ids
    : collectEvidenceIdsFromProgress(workItem?.record?.progress);
  const progressDigest = workItem?.record?.progress
    ? contentHash(workItem.record.progress)
    : meta.progress_digest || null;
  const rejected_output_digest = meta.rejected_output_digest
    || digestRejectedRoleOutput(meta.rejected_output)
    || (bindingDetails ? contentHash({binding_errors: bindingDetails.binding_errors}) : null);
  return {
    input_binding: meta.input_binding || workItem?.record?.input_binding || null,
    analysis_input_digest,
    evidence_digest: digestEvidenceSet(evidenceIds),
    rejected_output_digest,
    progress_digest: progressDigest,
    correction_generation: Number.isInteger(meta.correction_generation) ? meta.correction_generation : 0,
    claim_validation: meta.claim_validation || null,
    binding_errors: bindingDetails?.binding_errors || null,
    work_item_revision: workItem?.record?.revision ?? null,
  };
}

function finalizeAutonomousExecutionFailure({
  failure,
  priorFailure,
  error,
  isWorkItemPending = false,
  retryContext = {},
}) {
  const fingerprint = buildRetryConditionFingerprint({
    failure_code: failure.code,
    input_binding: retryContext.input_binding,
    analysis_input_digest: retryContext.analysis_input_digest,
    evidence_digest: retryContext.evidence_digest,
    rejected_output_digest: retryContext.rejected_output_digest,
    progress_digest: retryContext.progress_digest,
    correction_generation: retryContext.correction_generation,
    claim_validation: failure.claim_validation || retryContext.claim_validation || null,
    binding_errors: retryContext.binding_errors,
  });
  const evaluation = evaluateAutonomousRetryFingerprint({
    priorFailure,
    nextFingerprint: fingerprint,
    failure,
    isWorkItemPending,
  });
  failure.retry_condition_fingerprint = fingerprint;
  if (retryContext.rejected_output_digest) failure.rejected_output_digest = retryContext.rejected_output_digest;
  if (retryContext.work_item_revision !== null && retryContext.work_item_revision !== undefined) {
    failure.work_item_revision = retryContext.work_item_revision;
  }
  if (!evaluation.blocked) {
    return {failure, closed: null, fingerprint};
  }
  failure.original_failure_code = headFailureCode(failure.code);
  failure.code = evaluation.terminal_code;
  failure.failure_class = evaluation.failure_class;
  failure.retryable = evaluation.retryable;
  failure.retry_no_changed_condition = true;
  return {failure, closed: true, fingerprint};
}

module.exports = {
  collectEvidenceIdsFromProgress,
  resolveRetryConditionContext,
  finalizeAutonomousExecutionFailure,
};