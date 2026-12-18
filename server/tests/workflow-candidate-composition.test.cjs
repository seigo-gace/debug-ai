"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { RunAuthority } = require("../run-authority.js");
const { RepoPolicy } = require("../repo-policy.js");
const { createWorkflow } = require("../workflow.js");
const { PatchService } = require("../patch-service.js");
const { DurableWriterLock } = require("../../orchestrator/durable-writer-lock.js");
const { DurableFileIO } = require("../../orchestrator/durable-file-io.js");
const { RuntimeEvidenceStore } = require("../runtime-evidence.js");

test("multiple candidate Works are persisted, composed, sandbox-verified and independently reviewed", async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "debugai-candidate-composition-"));
  const repo = path.join(root, "repo");
  const runtimeRoot = path.join(root, "runtime");
  fs.mkdirSync(repo);
  fs.writeFileSync(path.join(repo, "package.json"), JSON.stringify({ name: "fixture" }));
  fs.mkdirSync(runtimeRoot, { recursive: true, mode: 0o700 });
  const lock = DurableWriterLock.acquire({ root: path.join(runtimeRoot, "durable") });
  t.after(() => {
    lock.close();
    fs.rmSync(root, { recursive: true, force: true });
  });

  const policy = new RepoPolicy({ workspaceRoot: root });
  const authority = new RunAuthority({
    runtimeRoot,
    repoPolicy: policy,
    durableIo: new DurableFileIO({ writerLock: lock })
  });
  const patchService = new PatchService({ runtimeRoot, repoPolicy: policy });
  const calls = [];
  const saved = [];
  const sandboxCandidates = [];

  const aiCore = {
    active_role_profile: "PERSONAL_DEVELOPMENT",
    planning_model: "deepseek4b",
    local_role_route_binding: "a".repeat(64),
    commandModelStatus: () => ({ configured_models: ["deepseek4b", "qwen38", "mimo9b", "dasd4b"] }),
    callRoleModel: async (role, model, opts) => {
      const payload = JSON.parse(opts.user);
      calls.push({ role, task_id: payload.assigned_task?.task_id ?? null });
      if (role === "code_scout") {
        return { content: JSON.stringify({ relevant_files: [], call_path: [], contract_mismatch: null, excluded_files: [], unknowns: [] }) };
      }
      if (role === "patch_engineer") {
        const paths = payload.patch_packet.payload.paths;
        assert.equal(paths.length, 1);
        const file = paths[0];
        const content = file.endsWith("cli.cjs") ? "module.exports = 43;\n" : "module.exports = require('../scripts/cli.cjs');\n";
        return { content: JSON.stringify({ operations: [{ type: "create", path: file, content }], summary: "candidate-only change" }) };
      }
      assert.equal(role, "local_reviewer");
      const evidence = payload.verification_evidence || [];
      const refs = evidence.map(entry => entry.evidence_id).filter(Boolean);
      return {
        content: JSON.stringify({
          verdict: "PASS",
          decision: "DONE",
          claims: [{ type: "FACT", statement: "The composed candidate and executed checks were inspected.", evidence_refs: refs }]
        })
      };
    }
  };

  const sandboxVerification = {
    collect: async () => assert.fail("baseline verification must not run"),
    collectCandidate: async candidate => {
      sandboxCandidates.push(candidate);
      assert.equal(candidate.operations.length, 2);
      const isolated = fs.mkdtempSync(path.join(root, "candidate-"));
      for (const operation of candidate.operations) {
        assert.equal(operation.type, "create");
        const target = path.join(isolated, operation.path);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, operation.content);
      }
      assert.equal(require(path.join(isolated, "scripts/cli.cjs")), 43);
      assert.equal(typeof require(path.join(isolated, "server/tests/cli.cjs")), "number");
      return {
        status: "FINAL_VALID",
        checks: [{
          kind: "deterministic_sandbox_check",
          check_type: "UNIT",
          name: "fixture:composed-candidate",
          status: "PASS",
          executed: true,
          timed_out: false,
          exit_code: 0,
          patch_candidate_id: candidate.id,
          patch_candidate_hash: candidate.candidate_hash
        }]
      };
    }
  };

  const workflow = createWorkflow({
    aiCore,
    authority,
    repoPolicy: policy,
    patchService,
    sandboxVerification,
    runtimeEvidence: new RuntimeEvidenceStore(runtimeRoot)
  });

  const task = (task_id, kind, role, paths, depends_on = []) => ({
    task_id,
    kind,
    role,
    paths,
    depends_on,
    deliverable: task_id,
    verification: "Create and verify the requested candidate artifacts.",
    acceptance_ids: ["original_request"]
  });
  const graph = [
    task("source", "research", "code_scout", []),
    task("candidate_cli", "candidate", "patch_engineer", ["scripts/cli.cjs"], ["source"]),
    task("candidate_test", "candidate", "patch_engineer", ["server/tests/cli.cjs"], ["source"]),
    task("candidate_compose", "tool", "tool", ["scripts/cli.cjs", "server/tests/cli.cjs"], ["candidate_cli", "candidate_test"]),
    task("candidate_verify", "verification", "tool", [], ["candidate_compose"]),
    task("candidate_review", "review", "local_reviewer", [], ["candidate_verify"])
  ];
  const plan = {
    disposition: "PLAN",
    expected_decision: "Create two candidate artifacts",
    action_plan: graph.map(item => item.deliverable),
    model_selection: {
      roles: ["code_scout", "patch_engineer", "local_reviewer"],
      policy: "candidate only",
      work_graph: graph
    },
    tool_selection: "existing sandbox",
    correction: "candidate only",
    verification: "actual isolated checks",
    completion_criteria: "both candidate artifacts are composed and reviewed",
    evidence_refs: [],
    unknowns: []
  };
  const input = {
    repo,
    rawRequest: "Create scripts/cli.cjs and server/tests/cli.cjs as one candidate; do not apply.",
    executionProfile: "PERSONAL_DEVELOPMENT"
  };
  const opts = {
    chatOrigin: { chat_id: randomUUID(), turn_id: randomUUID() },
    commandMode: "QWEN_ONLY",
    commandPlan: {
      case_id: "chat_dev_0123456789abcdef",
      planning_deadline_at: null,
      candidate: plan,
      graph_execution: "DEVELOPMENT_V1"
    }
  };

  const accepted = await workflow.startAnalysis(input, opts);
  for (let i = 0; i < 600; i += 1) {
    const status = workflow.status(accepted.run_id);
    if (["DONE", "BLOCKED", "FAILED"].includes(status.durable.job_status) && !status.durable.active_in_process) break;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  const status = workflow.status(accepted.run_id);
  assert.equal(status.durable.job_status, "DONE", JSON.stringify(status.durable));
  assert.equal(status.development_graph.state, "CANDIDATE_TESTS_AND_REVIEW_OBSERVED", JSON.stringify(status.development_graph));
  assert.equal(status.development_graph.mission_complete, false);
  assert.equal(status.development_graph.patch_applied, false);
  assert.equal(sandboxCandidates.length, 1);
  assert.equal(sandboxCandidates[0].operations.length, 2);
  assert.deepEqual(status.development_graph.candidate_aggregation.artifact_count, 2);
  assert.equal(status.development_graph.candidate_aggregation.status, "READY");
  assert.deepEqual(status.development_graph.candidate.composed_candidate_ids.length, 2);
  assert.equal(status.development_graph.graph_results.find(item => item.task_id === "candidate_compose").status, "RESULT");
  assert.equal(status.development_graph.graph_results.find(item => item.task_id === "candidate_verify").result.verification.status, "FINAL_VALID");
  assert.equal(status.development_graph.graph_results.find(item => item.task_id === "candidate_review").result.verdict, "PASS");
  assert.equal(calls.filter(item => item.role === "patch_engineer").length, 2);
  assert.equal(fs.existsSync(path.join(repo, "scripts/cli.cjs")), false);
  assert.equal(fs.existsSync(path.join(repo, "server/tests/cli.cjs")), false);

  const durable = authority.loadDurable(accepted.run_id);
  assert.ok(Object.keys(durable.manifest.workflow_input_refs).some(key => key.startsWith("graph_composed_")));
});
