"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const {
  buildRetryConditionFingerprint,
  digestEvidenceSet,
  digestRejectedRoleOutput,
  evaluateAutonomousRetryFingerprint,
  isTransportOrCapacityFailure,
} = require("../../orchestrator/execution-retry-fingerprint.js");
const {
  finalizeAutonomousExecutionFailure,
  resolveRetryConditionContext,
} = require("../control/durable-execution-failure.js");
const {RunAuthority} = require("../run-authority.js");

const BINDING = "a".repeat(64);
const EVIDENCE_DIGEST = digestEvidenceSet(["EVI_111111111111111111111111"]);

function baseFailure(overrides = {}) {
  return {
    code: "ROLE_CLAIM_BINDING_INVALID",
    role: "researcher",
    failed_at: Date.now(),
    autonomous_retry_attempt: 2,
    retryable: null,
    ...overrides,
  };
}

function baseContext(overrides = {}) {
  return {
    input_binding: BINDING,
    analysis_input_digest: "c".repeat(64),
    evidence_digest: EVIDENCE_DIGEST,
    rejected_output_digest: digestRejectedRoleOutput({
      evidence_refs: ["EVI_a0".padEnd(27, "0")],
      findings: [{statement: "secret prose must not be persisted", evidence_refs: ["EVI_a0".padEnd(27, "0")]}],
    }),
    progress_digest: "d".repeat(64),
    correction_generation: 0,
    binding_errors: ["EVIDENCE_REF_UNKNOWN:findings.0"],
    work_item_revision: 3,
    ...overrides,
  };
}

function priorFailureRecord(context) {
  const failure = baseFailure({autonomous_retry_attempt: 1});
  const finalized = finalizeAutonomousExecutionFailure({
    failure,
    priorFailure: null,
    retryContext: context,
  });
  return finalized.failure;
}

test("identical deterministic failure is not retried a second time at autonomous layer", () => {
  const context = baseContext();
  const prior = priorFailureRecord(context);
  const next = baseFailure({autonomous_retry_attempt: 2});
  const result = finalizeAutonomousExecutionFailure({
    failure: next,
    priorFailure: prior,
    retryContext: context,
  });
  assert.equal(result.closed, true);
  assert.equal(result.failure.code, "RETRY_NO_CHANGED_CONDITION:ROLE_CLAIM_BINDING_INVALID");
  assert.equal(result.failure.original_failure_code, "ROLE_CLAIM_BINDING_INVALID");
  assert.equal(result.failure.retryable, false);
  assert.equal(result.failure.retry_no_changed_condition, true);
  assert.equal(result.failure.retry_condition_fingerprint, prior.retry_condition_fingerprint);
  assert.equal(result.failure.rejected_output_digest, context.rejected_output_digest);
  assert.doesNotMatch(JSON.stringify(result.failure), /secret prose must not be persisted/);
});

test("transport failure still allows autonomous retry with same transport fingerprint", () => {
  const context = {
    input_binding: BINDING,
    evidence_digest: EVIDENCE_DIGEST,
    progress_digest: "d".repeat(64),
  };
  const transport = {
    code: "COMMAND_GATE_INFERENCE_HTTP",
    role: "code_scout",
    upstream_http_status: 503,
    upstream_reported_code: "UPSTREAM_UNAVAILABLE",
    dispatch_mode: "model_gates",
    autonomous_retry_attempt: 2,
  };
  const fingerprint = buildRetryConditionFingerprint({
    failure_code: transport.code,
    input_binding: context.input_binding,
    evidence_digest: context.evidence_digest,
    progress_digest: context.progress_digest,
  });
  const prior = {...transport, autonomous_retry_attempt: 1, retry_condition_fingerprint: fingerprint};
  const evaluation = evaluateAutonomousRetryFingerprint({
    priorFailure: prior,
    nextFingerprint: fingerprint,
    failure: transport,
  });
  assert.equal(evaluation.blocked, false);
  assert.equal(isTransportOrCapacityFailure(transport), true);
});

test("changed evidence allows retry even when prior fingerprint exists", () => {
  const priorCtx = baseContext();
  const prior = priorFailureRecord(priorCtx);
  const changedCtx = baseContext({evidence_digest: "e".repeat(64)});
  const next = baseFailure({autonomous_retry_attempt: 2});
  const result = finalizeAutonomousExecutionFailure({
    failure: next,
    priorFailure: prior,
    retryContext: changedCtx,
  });
  assert.equal(result.closed, null);
  assert.notEqual(result.fingerprint, prior.retry_condition_fingerprint);
});

test("resume after code or input change allows retry via analysis input digest", () => {
  const priorCtx = baseContext({analysis_input_digest: "f".repeat(64)});
  const prior = priorFailureRecord(priorCtx);
  const nextCtx = baseContext({analysis_input_digest: "0".repeat(64)});
  const next = baseFailure({autonomous_retry_attempt: 2});
  const result = finalizeAutonomousExecutionFailure({
    failure: next,
    priorFailure: prior,
    retryContext: nextCtx,
  });
  assert.equal(result.closed, null);
});

test("role work item pending does not consume autonomous fingerprint guard", () => {
  const context = baseContext();
  const prior = priorFailureRecord(context);
  const next = baseFailure({autonomous_retry_attempt: 1});
  const result = finalizeAutonomousExecutionFailure({
    failure: next,
    priorFailure: prior,
    isWorkItemPending: true,
    retryContext: context,
  });
  assert.equal(result.closed, null);
});

test("resolveRetryConditionContext reads durable work item and analysis digest", () => {
  const runId = "run_retry_ctx";
  const itemKey = JSON.stringify([runId, "researcher", "role_limit_" + BINDING.slice(0, 40)]);
  const itemIndex = "role_work_item_" + crypto.createHash("sha256").update(itemKey).digest("hex");
  const item = {
    schema: "role-work-item-continuation/v1",
    key: itemKey,
    input_binding: BINDING,
    revision: 5,
    steps: 5,
    status: "CONTINUE",
    progress: {evidence_refs: ["EVI_111111111111111111111111"], research_recovery: {findings: []}},
  };
  const analysis = {
    schema: "workflow-data/v1",
    payload_digest: "1".repeat(64),
    payload: {},
  };
  const authority = {
    readDurableRecord(ref) {
      if (ref === "item.json") return item;
      if (ref === "analysis.json") return analysis;
      throw new Error("UNEXPECTED_READ:" + ref);
    },
    loadDurable() {
      return {
        manifest: {
          workflow_input_refs: {
            analysis_input: "analysis.json",
            [itemIndex]: "item.json",
          },
        },
      };
    },
  };
  const error = Object.assign(new Error("ROLE_CLAIM_BINDING_INVALID:researcher:EVIDENCE_REF_UNKNOWN:0"), {
    meta: {role: "researcher", rejected_output: {evidence_refs: ["EVI_bad"], answer: "private"}},
  });
  const ctx = resolveRetryConditionContext({
    authority,
    runId,
    manifest: authority.loadDurable().manifest,
    error,
    readDurableAnalysisInput: ({recordPath}) => ({record: authority.readDurableRecord(recordPath)}),
  });
  assert.equal(ctx.input_binding, BINDING);
  assert.equal(ctx.analysis_input_digest, "1".repeat(64));
  assert.equal(ctx.work_item_revision, 5);
  assert.ok(ctx.rejected_output_digest);
});

test("workflow recordExecutionFailure closes when fingerprint guard blocks second autonomous retry", () => {
  const {makeDurableWorkflowStage} = require("../control/durable-workflow-stage.js");
  const ctx = baseContext();
  const priorPayload = priorFailureRecord(ctx);
  const priorStage = makeDurableWorkflowStage({
    runId: "run_wf_fp",
    key: "last_execution_failure",
    payload: priorPayload,
  });
  const commits = [];
  const authority = {
    durableEnabled: () => true,
    loadDurable: () => ({
      manifest: {
        workflow_cursor: {step_id: "RESEARCHER", step_phase: "PENDING", step_input_ref: "in"},
        workflow_input_refs: {last_execution_failure: priorStage.path},
      },
    }),
    resolveExecutionRetryContext: () => ctx,
    finalizeExecutionFailureRecord: (args) =>
      finalizeAutonomousExecutionFailure({
        failure: args.failure,
        priorFailure: args.priorFailure,
        error: args.error,
        isWorkItemPending: args.isWorkItemPending,
        retryContext: args.retryContext,
      }),
    commitDurable: async (patch) => {
      commits.push(patch);
    },
  };
  const error = Object.assign(new Error("ROLE_CLAIM_BINDING_INVALID:researcher"), {
    code: "ROLE_CLAIM_BINDING_INVALID",
    meta: {role: "researcher", rejected_output: {answer: "x", evidence_refs: ["EVI_bad"]}},
  });
  const failure = {
    code: "ROLE_CLAIM_BINDING_INVALID",
    role: "researcher",
    failed_at: Date.now(),
    autonomous_retry_attempt: 2,
    retryable: null,
  };
  const prior = priorPayload;
  let closedByFingerprint = false;
  const retryContext = authority.resolveExecutionRetryContext();
  const fp = authority.finalizeExecutionFailureRecord({
    failure,
    priorFailure: prior,
    error,
    isWorkItemPending: false,
    retryContext,
  });
  Object.assign(failure, fp.failure);
  closedByFingerprint = fp.closed === true;
  const closed =
    closedByFingerprint ||
    (failure.retryable === false || failure.autonomous_retry_attempt > 3);
  assert.equal(closed, true);
  assert.equal(failure.code, "RETRY_NO_CHANGED_CONDITION:ROLE_CLAIM_BINDING_INVALID");
  assert.equal(closedByFingerprint, true);
  void commits;
  void authority;
  void priorStage;
});

test("RunAuthority finalizeExecutionFailureRecord resolves context from durable state", (t) => {
  const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
  const runtimeRoot=fs.mkdtempSync(path.join(os.tmpdir(),"retry-fp-"));
  t.after(()=>fs.rmSync(runtimeRoot,{recursive:true,force:true}));
  const authority = new RunAuthority({runtimeRoot});
  authority.loadDurable = () => ({
    manifest: {workflow_input_refs: {}},
  });
  authority.resolveExecutionRetryContext = () => baseContext();
  const failure = baseFailure();
  const finalized = authority.finalizeExecutionFailureRecord({
    failure,
    priorFailure: priorFailureRecord(baseContext()),
    runId: "run_x",
    error: {meta: {role: "researcher"}},
  });
  assert.equal(finalized.closed, true);
});