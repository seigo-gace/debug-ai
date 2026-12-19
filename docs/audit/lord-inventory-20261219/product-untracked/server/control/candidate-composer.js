"use strict";

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { assertCandidateIntegrity, candidateExpectedState } = require("../../orchestrator/patch-core.js");

const sha256 = value => crypto.createHash("sha256").update(String(value), "utf8").digest("hex");
const normalize = value => String(value ?? "").replace(/\r\n/g, "\n");
const operationKey = operation => JSON.stringify(operation);

function readBaseline(repo, relative) {
  const full = path.join(repo, relative);
  return fs.existsSync(full) ? normalize(fs.readFileSync(full, "utf8")) : null;
}

function changedSpan(before, after) {
  if (before === after) return null;
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start += 1;
  let beforeEnd = before.length;
  let afterEnd = after.length;
  while (beforeEnd > start && afterEnd > start && before[beforeEnd - 1] === after[afterEnd - 1]) {
    beforeEnd -= 1;
    afterEnd -= 1;
  }
  return { start, end: beforeEnd };
}

function overlap(a, b) {
  return a && b && a.start < b.end && b.start < a.end;
}

function sameOperations(left, right) {
  return left.length === right.length && left.every((operation, index) => operationKey(operation) === operationKey(right[index]));
}

function composeCandidateOperations({ candidates, repo, sourceRevision } = {}) {
  if (!Array.isArray(candidates) || candidates.length < 1) throw new Error("CANDIDATE_COMPOSITION_INPUT_REQUIRED");
  const byPath = new Map();
  const candidateIds = [];
  for (const candidate of candidates) {
    assertCandidateIntegrity(candidate);
    if (candidate.repo !== repo) throw new Error("CANDIDATE_COMPOSITION_REPO_MISMATCH");
    const revision = candidate.source_revision ?? candidate.requirement_binding?.payload?.repository_revision;
    if (sourceRevision && revision !== sourceRevision) throw new Error("CANDIDATE_COMPOSITION_SOURCE_MISMATCH");
    candidateIds.push(candidate.id);
    const state = candidateExpectedState(candidate);
    for (const relative of candidate.files) {
      const operations = candidate.operations.filter(operation => operation.path === relative);
      const baseline = readBaseline(repo, relative);
      const final = state.get(relative);
      const entry = byPath.get(relative) || [];
      entry.push({ candidate, operations, baseline, final, span: changedSpan(baseline ?? "", final ?? "") });
      byPath.set(relative, entry);
    }
  }

  const operations = [];
  for (const [relative, entries] of [...byPath.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    if (entries.length === 1) {
      operations.push(...entries[0].operations);
      continue;
    }
    if (entries.some(entry => entry.baseline === null || entry.final === null)) throw new Error(`CANDIDATE_COMPOSITION_FILE_CONFLICT:${relative}`);
    // Compare every pair. Comparing all entries with only the first one can
    // miss a conflict between later candidates (A is disjoint from B and C,
    // while B and C edit the same source span). Letting that through creates
    // an aggregate whose second baseline-anchored replacement fails only after
    // materialization, too late for the composition gate to explain the
    // conflict. Identical artifacts are safe to reuse; all other overlap and
    // no-op/changed pairs remain fail-closed.
    for (let left = 0; left < entries.length; left += 1) {
      for (let right = left + 1; right < entries.length; right += 1) {
        const a = entries[left];
        const b = entries[right];
        const identical = a.final === b.final && sameOperations(a.operations, b.operations);
        if (identical) continue;
        if (a.span === null || b.span === null || overlap(a.span, b.span)) {
          throw new Error(`CANDIDATE_COMPOSITION_FILE_CONFLICT:${relative}`);
        }
      }
    }
    // Applying all baseline-anchored replacements in source order preserves
    // each candidate's exact operation and lets PatchCore revalidate the
    // complete aggregate before Sandbox materialization.
    const flat = entries.flatMap(entry => entry.operations);
    if (flat.some(operation => operation.type !== "replace")) throw new Error(`CANDIDATE_COMPOSITION_FILE_CONFLICT:${relative}`);
    operations.push(...flat);
  }
  return { operations, candidate_ids: candidateIds, composition_hash: sha256(JSON.stringify({ sourceRevision, candidateIds, operations })) };
}

module.exports = { composeCandidateOperations, changedSpan };
