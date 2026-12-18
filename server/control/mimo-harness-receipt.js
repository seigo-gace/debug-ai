"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const RECEIPT_SCHEMA = "ai-core.mimo-harness-receipt/v1";
const MIMOAGENT_REVISION = "c3df8469f250b15e7906487a6d52be4c1827a509";

function sha256(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function fail(code) {
  throw Object.assign(new Error(code), { code });
}

function safePath(value) {
  if (typeof value !== "string" || !value || value.includes("\0")) fail("MIMO_RECEIPT_PATH_INVALID");
  const normalized = value.replace(/\\/g, "/").replace(/^\.?\//, "");
  if (!normalized || normalized.startsWith("/") || normalized.split("/").some(part => !part || part === "." || part === "..")) {
    fail("MIMO_RECEIPT_PATH_INVALID");
  }
  if (normalized === ".git" || normalized.startsWith(".git/") || normalized.startsWith("secrets/") || normalized.includes("/.git/")) {
    fail("MIMO_RECEIPT_PROTECTED_PATH");
  }
  return normalized;
}

function parsePatchPaths(patch) {
  const entries = [];
  let current = null;
  for (const line of String(patch).split("\n")) {
    if (line.startsWith("diff --git ")) {
      if (current) entries.push(current);
      const match = /^diff --git a\/(.+) b\/(.+)$/.exec(line);
      if (!match || match[1].includes('"') || match[2].includes('"')) fail("MIMO_RECEIPT_PATCH_FORMAT_UNSUPPORTED");
      current = { before: safePath(match[1]), after: safePath(match[2]) };
    } else if (current && line.startsWith("--- ")) {
      current.before = line === "--- /dev/null" ? null : safePath(line.slice(6));
    } else if (current && line.startsWith("+++ ")) {
      current.after = line === "+++ /dev/null" ? null : safePath(line.slice(6));
    }
  }
  if (current) entries.push(current);
  if (!entries.length || entries.some(entry => !entry.before && !entry.after || (entry.before && entry.after && entry.before !== entry.after))) {
    fail("MIMO_RECEIPT_PATCH_FORMAT_UNSUPPORTED");
  }
  const paths = [...new Set(entries.flatMap(entry => [entry.before, entry.after].filter(Boolean)))];
  if (!paths.length || paths.length > 200) fail("MIMO_RECEIPT_PATCH_SCOPE_INVALID");
  return entries;
}

function readFileState(root, rel) {
  const full = path.join(root, rel);
  if (!fs.existsSync(full)) return { exists: false, bytes: Buffer.alloc(0) };
  const stat = fs.lstatSync(full);
  if (!stat.isFile() || stat.isSymbolicLink()) fail("MIMO_RECEIPT_NON_REGULAR_FILE");
  const bytes = fs.readFileSync(full);
  if (bytes.includes(0)) fail("MIMO_RECEIPT_BINARY_PATCH_UNSUPPORTED");
  return { exists: true, bytes };
}

function command(commandName, args, options = {}) {
  try {
    return execFileSync(commandName, args, { stdio: ["ignore", "pipe", "pipe"], ...options });
  } catch (error) {
    fail(`MIMO_RECEIPT_${commandName.toUpperCase()}_REJECTED`);
  }
}

function fixedSourceRevision(repo, expectedRevision = null) {
  const actualRevision = command("git", ["-C", repo, "rev-parse", "HEAD"]).toString("utf8").trim();
  if (expectedRevision && actualRevision !== expectedRevision) fail("MIMO_RECEIPT_SOURCE_REVISION_MISMATCH");
  const status = command("git", ["-C", repo, "status", "--porcelain", "--untracked-files=all"]).toString("utf8").trim();
  if (status) fail("MIMO_RECEIPT_SOURCE_WORKTREE_DIRTY");
  return actualRevision;
}

function materializeOperations(repo, sourceRevision, patch, entries) {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "debugai-mimo-receipt-"));
  const patchFile = path.join(temporary, "candidate.patch");
  try {
    const archive = command("git", ["-C", repo, "archive", "--format=tar", sourceRevision]);
    const archiveFile = path.join(temporary, "source.tar");
    fs.writeFileSync(archiveFile, archive, { mode: 0o600 });
    command("tar", ["-xf", archiveFile, "-C", temporary]);
    fs.writeFileSync(patchFile, patch, { mode: 0o600 });
    const beforeStates = new Map(entries.filter(entry => entry.before).map(entry => [entry.before, readFileState(temporary, entry.before)]));
    command("git", ["apply", "--check", "--whitespace=nowarn", "--", patchFile], { cwd: temporary });
    command("git", ["apply", "--whitespace=nowarn", "--", patchFile], { cwd: temporary });
    const operations = [];
    for (const entry of entries) {
      const before = entry.before ? beforeStates.get(entry.before) : { exists: false, bytes: Buffer.alloc(0) };
      const after = entry.after ? readFileState(temporary, entry.after) : { exists: false, bytes: Buffer.alloc(0) };
      const rel = entry.after || entry.before;
      if (!after.exists) {
        operations.push({ type: "delete", path: rel });
      } else if (!before.exists) {
        operations.push({ type: "create", path: rel, content: after.bytes.toString("utf8") });
      } else if (!before.bytes.equals(after.bytes)) {
        operations.push({ type: "replace", path: rel, old: before.bytes.toString("utf8"), new: after.bytes.toString("utf8") });
      }
    }
    if (!operations.length) fail("MIMO_RECEIPT_EMPTY_CANDIDATE");
    return operations;
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true });
  }
}

function validateReceipt({ repo, receipt, patch, task = null, expectedSourceRevision = null } = {}) {
  if (!receipt || receipt.schema !== RECEIPT_SCHEMA) fail("MIMO_RECEIPT_SCHEMA_INVALID");
  if (receipt.public_asset?.name !== "mimoagent" || receipt.public_asset?.revision !== MIMOAGENT_REVISION) fail("MIMO_RECEIPT_PUBLIC_ASSET_MISMATCH");
  if (typeof receipt.source_revision !== "string" || !/^[a-f0-9]{40}$/i.test(receipt.source_revision)) fail("MIMO_RECEIPT_SOURCE_REVISION_INVALID");
  if (expectedSourceRevision && receipt.source_revision !== expectedSourceRevision) fail("MIMO_RECEIPT_SOURCE_REVISION_MISMATCH");
  if (typeof receipt.task !== "string" || !receipt.task.trim()) fail("MIMO_RECEIPT_TASK_REQUIRED");
  if (task !== null && task !== receipt.task) fail("MIMO_RECEIPT_TASK_MISMATCH");
  if (!Buffer.isBuffer(patch)) fail("MIMO_RECEIPT_PATCH_REQUIRED");
  const candidate = receipt.candidate;
  if (!candidate || candidate.revision !== receipt.source_revision || candidate.bytes !== patch.length || candidate.patch_sha256 !== sha256(patch)) fail("MIMO_RECEIPT_CANDIDATE_BINDING_MISMATCH");
  return Object.freeze({ source_revision: receipt.source_revision, task: receipt.task, patch_sha256: sha256(patch), bytes: patch.length, status: receipt.status ?? null });
}

function importMimoHarnessCandidate({ patchService, repo, receipt, patch, task = null, expectedSourceRevision = null } = {}) {
  if (!patchService || typeof patchService.create !== "function") fail("MIMO_RECEIPT_PATCH_SERVICE_REQUIRED");
  const binding = validateReceipt({ repo, receipt, patch, task, expectedSourceRevision });
  fixedSourceRevision(repo, expectedSourceRevision ?? binding.source_revision);
  const entries = parsePatchPaths(patch.toString("utf8"));
  const paths = [...new Set(entries.flatMap(entry => [entry.before, entry.after].filter(Boolean)))];
  const operations = materializeOperations(repo, binding.source_revision, patch, entries);
  const candidate = patchService.create({
    repo,
    selectedPaths: paths,
    task: binding.task,
    stage: "mimo-harness-receipt-import",
    result: { operations, summary: "Imported candidate patch from the pinned local MiMo Harness; candidate-only until existing verification and approval." },
    persist: true,
  });
  return {
    schema: "debugai.mimo-harness-candidate-import/v1",
    candidate,
    candidate_only: true,
    patch_applied: false,
    harness: { schema: RECEIPT_SCHEMA, public_asset: { name: "mimoagent", revision: MIMOAGENT_REVISION }, ...binding },
  };
}

module.exports = { RECEIPT_SCHEMA, MIMOAGENT_REVISION, validateReceipt, importMimoHarnessCandidate };
