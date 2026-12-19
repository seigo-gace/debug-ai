"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const test = require("node:test");
const http = require("node:http");
const { once } = require("node:events");
const { createServer } = require("../http.js");
const { PatchService } = require("../patch-service.js");
const { importMimoHarnessCandidate, MIMOAGENT_REVISION } = require("../control/mimo-harness-receipt.js");
const { createWorkflow } = require("../workflow.js");
const { createSandboxVerificationLane } = require("../control/sandbox-verification.js");
const { RepoPolicy } = require("../repo-policy.js");

function git(repo, ...args) {
  return execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

test("imports a pinned MiMo Harness patch as an existing candidate only", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "debugai-mimo-receipt-test-"));
  const runtime = fs.mkdtempSync(path.join(os.tmpdir(), "debugai-mimo-runtime-test-"));
  try {
    git(root, "init", "-q");
    fs.writeFileSync(path.join(root, "value.js"), "module.exports = 1;\n");
    git(root, "add", ".");
    execFileSync("git", ["-C", root, "-c", "user.name=test", "-c", "user.email=test@example.invalid", "commit", "-qm", "base"]);
    const revision = git(root, "rev-parse", "HEAD");
    fs.writeFileSync(path.join(root, "value.js"), "module.exports = 2;\n");
    const patch = execFileSync("git", ["-C", root, "diff", "--binary", revision]);
    fs.writeFileSync(path.join(root, "value.js"), "module.exports = 1;\n");
    const receipt = {
      schema: "ai-core.mimo-harness-receipt/v1",
      public_asset: { name: "mimoagent", revision: MIMOAGENT_REVISION },
      source_revision: revision,
      task: "Change the exported value from 1 to 2.",
      status: "Idle",
      candidate: { revision, bytes: patch.length, patch_sha256: crypto.createHash("sha256").update(patch).digest("hex") },
    };
    const result = importMimoHarnessCandidate({ patchService: new PatchService({ runtimeRoot: runtime }), repo: root, receipt, patch });
    assert.equal(result.schema, "debugai.mimo-harness-candidate-import/v1");
    assert.equal(result.candidate_only, true);
    assert.equal(result.patch_applied, false);
    assert.equal(result.candidate.operations.length, 1);
    assert.equal(result.candidate.operations[0].path, "value.js");
    assert.equal(result.candidate.operations[0].type, "replace");
    assert.equal(result.candidate.operations[0].old, "module.exports = 1;\n");
    assert.equal(result.candidate.operations[0].new, "module.exports = 2;\n");
    assert.equal(fs.readFileSync(path.join(root, "value.js"), "utf8"), "module.exports = 1;\n");
    fs.writeFileSync(path.join(root, "untracked.txt"), "not part of the fixed source\n");
    assert.throws(() => importMimoHarnessCandidate({ patchService: new PatchService({ runtimeRoot: runtime }), repo: root, receipt, patch }), /MIMO_RECEIPT_SOURCE_WORKTREE_DIRTY/);
    fs.rmSync(path.join(root, "untracked.txt"));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(runtime, { recursive: true, force: true });
  }
});

test("rejects a receipt whose patch hash does not match", () => {
  assert.throws(() => importMimoHarnessCandidate({
    patchService: { create() { throw new Error("must not create"); } },
    repo: "/repo",
    receipt: {
      schema: "ai-core.mimo-harness-receipt/v1",
      public_asset: { name: "mimoagent", revision: MIMOAGENT_REVISION },
      source_revision: "a".repeat(40),
      task: "task",
      candidate: { revision: "a".repeat(40), bytes: 3, patch_sha256: "0".repeat(64) },
    },
    patch: Buffer.from("bad"),
  }), /MIMO_RECEIPT_CANDIDATE_BINDING_MISMATCH/);
});


test("routes MiMo candidate import through the loopback boundary without apply authority", async () => {
  const server = createServer({ host: "127.0.0.1", workflow: { importMimoHarnessCandidate: async body => ({ schema: "debugai.mimo-harness-candidate-import/v1", candidate_only: true, patch_applied: false, task: body.task }) } });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const address = server.address();
    const response = await new Promise((resolve, reject) => {
      const request = http.request({ hostname: "127.0.0.1", port: address.port, path: "/v1/mimo/candidate/import", method: "POST", headers: { "content-type": "application/json" } }, result => {
        let body = "";
        result.setEncoding("utf8");
        result.on("data", chunk => { body += chunk; });
        result.on("end", () => resolve({ status: result.statusCode, body: JSON.parse(body) }));
      });
      request.on("error", reject);
      request.end(JSON.stringify({ task: "candidate-only" }));
    });
    assert.equal(response.status, 200);
    assert.deepEqual(response.body, { schema: "debugai.mimo-harness-candidate-import/v1", candidate_only: true, patch_applied: false, task: "candidate-only" });
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});


test("routes an imported MiMo candidate through existing read-only Sandbox and Reviewer contracts", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "debugai-mimo-downstream-test-"));
  const repo = path.join(root, "repo");
  const runtime = path.join(root, "runtime");
  fs.mkdirSync(repo);
  try {
    git(repo, "init", "-q");
    const nl = String.fromCharCode(10);
    fs.writeFileSync(path.join(repo, "value.js"), "module.exports = 1;" + nl);
    fs.writeFileSync(path.join(repo, "value.test.cjs"), "const assert=require(\"node:assert/strict\");assert.equal(require(\"./value.js\"),1);" + nl);
    fs.writeFileSync(path.join(repo, "package.json"), JSON.stringify({ name: "mimo-downstream-fixture", private: true, scripts: { lint: "node --check value.js", test: "node --test value.test.cjs", build: "node --check value.js" } }));
    git(repo, "add", ".");
    execFileSync("git", ["-C", repo, "-c", "user.name=test", "-c", "user.email=test@example.invalid", "commit", "-qm", "base"]);
    const revision = git(repo, "rev-parse", "HEAD");
    fs.writeFileSync(path.join(repo, "value.js"), "module.exports = 2;" + nl);
    const patch = execFileSync("git", ["-C", repo, "diff", "--binary", revision]);
    fs.writeFileSync(path.join(repo, "value.js"), "module.exports = 1;" + nl);
    const task = "Change the exported value from 1 to 2.";
    const receipt = { schema: "ai-core.mimo-harness-receipt/v1", public_asset: { name: "mimoagent", revision: MIMOAGENT_REVISION }, source_revision: revision, task, status: "Idle", candidate: { revision, bytes: patch.length, patch_sha256: crypto.createHash("sha256").update(patch).digest("hex") } };
    const repoPolicy = new RepoPolicy({ workspaceRoot: root, allowlist: "repo" });
    const patchService = new PatchService({ runtimeRoot: runtime, repoPolicy });
    const imported = importMimoHarnessCandidate({ patchService, repo, receipt, patch });
    const sandboxVerification = createSandboxVerificationLane({
      jobRoot: path.join(root, "jobs"),
      wait: async ({ jobId }) => {
        const request = JSON.parse(fs.readFileSync(path.join(root, "jobs", "jobs", jobId, "request.json"), "utf8"));
        return { schema: "debugai.sandbox-result/v1", job_id: jobId, action: request.action, code: 0, pass: true, timed_out: false, stdout: "ok", stderr: "", snapshot: request.source_snapshot, candidate_snapshot: request.candidate_snapshot, candidate_construction: "MATERIALIZED_VERIFIED", snapshot_qualification: "MATERIALIZED_ENTRIES_MATCH", candidate_post_execution_snapshot: { status: "PASS", manifest_digest: request.candidate_snapshot?.manifest?.digest }, isolation: { backend: "sidecar+landlock+seccomp", network: "DENY", workspace_mount: "ABSENT", secret_mounts: "ABSENT", docker_socket: "ABSENT" } };
      }
    });
    const workflow = createWorkflow({
      patchService,
      repoPolicy,
      sandboxVerification,
      aiCore: {
        active_role_profile: "PERSONAL_DEVELOPMENT",
        call: async (role, options) => {
          assert.equal(role, "local_reviewer");
          const packet = JSON.parse(options.user);
          const refs = packet.verification_evidence.filter(item => ["file_change_scope", "isolated_candidate_change", "deterministic_sandbox_check"].includes(item.payload?.kind)).map(item => item.evidence_id);
          return { content: JSON.stringify({ verdict: "PASS", decision: "DONE", claims: [{ type: "FACT", statement: "The imported candidate passed the existing deterministic checks and remains unapplied.", evidence_refs: refs }] }) };
        }
      }
    });
    const result = await workflow.verifyReadOnly({ repo, selectedPaths: ["value.js"], task, candidateRef: { id: imported.candidate.id, candidate_hash: imported.candidate.candidate_hash } });
    assert.equal(result.verdict, "PASS");
    assert.equal(result.candidate_ref.id, imported.candidate.id);
    assert.equal(result.candidate_ref.candidate_hash, imported.candidate.candidate_hash);
    assert.equal(result.deterministic_verification.status, "FINAL_VALID");
    assert.equal(result.patch_applied, false);
    assert.equal(fs.readFileSync(path.join(repo, "value.js"), "utf8"), "module.exports = 1;" + nl);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
