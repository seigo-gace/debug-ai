"use strict";

const fs = require("node:fs");
const path = require("node:path");

function unique(values) {
  return [...new Set((Array.isArray(values) ? values : []).map(String).filter(Boolean))];
}

function sourceMap(sourceExcerpts) {
  return new Map((Array.isArray(sourceExcerpts) ? sourceExcerpts : [])
    .filter(item => item && typeof item.path === "string")
    .map(item => [item.path, item]));
}

function selectCandidateEditStrategy({ selectedPaths = [], sourceExcerpts = [] } = {}) {
  const paths = unique(selectedPaths);
  const excerpts = sourceMap(sourceExcerpts);
  const targets = paths.map(rel => {
    const observed = excerpts.get(rel);
    const exists = observed?.exists === true;
    const absent = observed?.exists === false;
    return {
      path: rel,
      exists: absent ? false : exists ? true : null,
      generation: absent ? "FULL_FILE_CONTENT" : exists ? "ANCHORED_REPLACEMENT" : "BOUND_CANONICAL_OPERATION",
      preferred_operation: absent ? "create" : exists ? "replace" : "create_or_replace",
      fallback_operation: absent ? null : exists ? "write" : null,
    };
  });
  const modes = new Set(targets.map(item => item.generation));
  return Object.freeze({
    schema: "debugai.candidate-edit-strategy/v1",
    mode: modes.size === 1 ? [...modes][0] : "PER_PATH",
    targets: Object.freeze(targets.map(Object.freeze)),
    machine_contract: "Runtime selects the operation form from the pinned source boundary; the model supplies only meaning and file content/diff data.",
  });
}

function strategyForPatchPacket(packet) {
  const payload = packet?.payload || {};
  return selectCandidateEditStrategy({ selectedPaths: payload.paths, sourceExcerpts: payload.source_excerpts });
}

function sourceText(repo, rel, excerpt) {
  if (excerpt?.exists === true && typeof excerpt.text === "string") return excerpt.text;
  if (repo && rel) {
    const root = path.resolve(repo);
    const full = path.resolve(root, rel);
    const relative = path.relative(root, full);
    if (relative.startsWith("..") || path.isAbsolute(relative)) return null;
    if (fs.existsSync(full) && fs.statSync(full).isFile()) return fs.readFileSync(full, "utf8");
  }
  return null;
}

function minimalReplacement(oldText, newText) {
  if (oldText === newText) return null;
  let start = 0;
  while (start < oldText.length && start < newText.length && oldText[start] === newText[start]) start += 1;
  let oldEnd = oldText.length;
  let newEnd = newText.length;
  while (oldEnd > start && newEnd > start && oldText[oldEnd - 1] === newText[newEnd - 1]) {
    oldEnd -= 1;
    newEnd -= 1;
  }
  const old = oldText.slice(start, oldEnd);
  const replacement = newText.slice(start, newEnd);
  if (!old || oldText.split(old).length - 1 !== 1) return null;
  return { old, new: replacement };
}

function normalizeCandidateOperations({ operations, repo, selectedPaths = [], sourceExcerpts = [] } = {}) {
  if (!Array.isArray(operations)) return { operations, strategy: selectCandidateEditStrategy({ selectedPaths, sourceExcerpts }), repairs: [] };
  const strategy = selectCandidateEditStrategy({ selectedPaths, sourceExcerpts });
  const excerpts = sourceMap(sourceExcerpts);
  const targets = new Map(strategy.targets.map(item => [item.path, item]));
  const repairs = [];
  const normalized = operations.map(operation => {
    if (!operation || typeof operation !== "object") return operation;
    const target = targets.get(operation.path);
    if (!target) return operation;
    if (target.exists === false && operation.type === "write") {
      repairs.push({ path: operation.path, from: "write", to: "create", reason: "ABSENT_TARGET_FULL_CONTENT" });
      return { ...operation, type: "create" };
    }
    if (target.exists === true && operation.type === "write" && typeof operation.content === "string") {
      const before = sourceText(repo, operation.path, excerpts.get(operation.path));
      const replacement = before === null ? null : minimalReplacement(before, operation.content);
      if (replacement) {
        repairs.push({ path: operation.path, from: "write", to: "replace", reason: "UNIQUE_MINIMAL_REPLACEMENT" });
        return { type: "replace", path: operation.path, ...replacement };
      }
    }
    return operation;
  });
  return { operations: normalized, strategy, repairs };
}

function strategyInstruction(strategy) {
  if (!strategy || strategy.schema !== "debugai.candidate-edit-strategy/v1") return "";
  return `CANDIDATE_EDIT_STRATEGY=${JSON.stringify(strategy)}. Emit canonical operations only. Use create with complete content for FULL_FILE_CONTENT targets. Use a single anchored replace with an exact old substring for ANCHORED_REPLACEMENT targets when possible. Runtime may normalize a safe unique write; it will not invent missing source or weaken preconditions.`;
}

module.exports = { selectCandidateEditStrategy, strategyForPatchPacket, normalizeCandidateOperations, strategyInstruction };

