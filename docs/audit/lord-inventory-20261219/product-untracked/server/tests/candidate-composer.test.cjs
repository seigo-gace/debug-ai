"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { preparePatchCandidate, candidateExpectedState } = require("../../orchestrator/patch-core.js");
const { composeCandidateOperations } = require("../control/candidate-composer.js");

function fixture() {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "lord-compose-"));
  fs.mkdirSync(path.join(repo, "src"));
  fs.writeFileSync(path.join(repo, "src", "a.js"), "const a = 1;\nconst b = 2;\n");
  return repo;
}
function candidate(repo, operations, task) {
  return preparePatchCandidate({ repo, selectedPaths: ["src/a.js", "src/b.js"], task, requestHash: "a".repeat(64), stage: "test", result: { operations, summary: task } });
}

test("composes disjoint files and preserves each candidate operation", () => {
  const repo = fixture();
  fs.writeFileSync(path.join(repo, "src", "b.js"), "const b = 2;\n");
  const first = candidate(repo, [{ type: "replace", path: "src/a.js", old: "const a = 1;", new: "const a = 3;" }], "a");
  const second = candidate(repo, [{ type: "replace", path: "src/b.js", old: "const b = 2;", new: "const b = 4;" }], "b");
  const composed = composeCandidateOperations({ candidates: [first, second], repo });
  assert.equal(composed.operations.length, 2);
  assert.equal(candidateExpectedState(first).get("src/a.js"), "const a = 3;\nconst b = 2;\n");
});

test("composes non-overlapping edits in one file and rejects overlap", () => {
  const repo = fixture();
  const first = candidate(repo, [{ type: "replace", path: "src/a.js", old: "const a = 1;", new: "const a = 3;" }], "a");
  const second = candidate(repo, [{ type: "replace", path: "src/a.js", old: "const b = 2;", new: "const b = 4;" }], "b");
  assert.equal(composeCandidateOperations({ candidates: [first, second], repo }).operations.length, 2);
  const overlapCandidate = candidate(repo, [{ type: "replace", path: "src/a.js", old: "const a = 1;\nconst b = 2;", new: "const both = true;" }], "both");
  assert.throws(() => composeCandidateOperations({ candidates: [first, overlapCandidate], repo }), /CANDIDATE_COMPOSITION_FILE_CONFLICT/);
});

test("rejects overlap between later candidates instead of comparing only with the first", () => {
  const repo = fixture();
  const first = candidate(repo, [{ type: "replace", path: "src/a.js", old: "const a = 1;", new: "const a = 3;" }], "first");
  const second = candidate(repo, [{ type: "replace", path: "src/a.js", old: "const b = 2;", new: "const b = 4;" }], "second");
  const third = candidate(repo, [{ type: "replace", path: "src/a.js", old: "const b = 2;", new: "const b = 5;" }], "third");
  assert.throws(
    () => composeCandidateOperations({ candidates: [first, second, third], repo }),
    /CANDIDATE_COMPOSITION_FILE_CONFLICT/
  );
});
