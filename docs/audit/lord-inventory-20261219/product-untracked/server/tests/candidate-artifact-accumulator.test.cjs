"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  createCandidateArtifactAccumulator,
  addCandidateArtifact,
  finalizeCandidateArtifactAccumulator,
} = require("../control/candidate-artifact-accumulator.js");

const candidate = (id, path, revision = "rev-1", taskId = id) => ({
  id,
  candidate_hash: id.padEnd(64, "0").slice(0, 64),
  repo: "/repo",
  requirement_binding: { payload: { repository_revision: revision } },
  files: [path],
  operations: [{ type: "create", path, content: `module.exports = ${JSON.stringify(taskId)};` }],
});

test("candidate artifacts accumulate only when source and paths are disjoint", () => {
  const state = createCandidateArtifactAccumulator({
    repo: "/repo",
    repositoryRevision: "rev-1",
    selectedPaths: ["src/a.js", "src/b.js"],
    expectedTaskIds: ["a", "b"],
  });
  assert.equal(addCandidateArtifact(state, candidate("a", "src/a.js"), { taskId: "a" }).accepted, true);
  assert.equal(addCandidateArtifact(state, candidate("b", "src/b.js"), { taskId: "b" }).accepted, true);
  const result = finalizeCandidateArtifactAccumulator(state);
  assert.equal(result.status, "READY");
  assert.deepEqual(result.files, ["src/a.js", "src/b.js"]);
  assert.equal(result.artifact_count, 2);
  assert.equal(result.operations.length, 2);
});

test("stale and overlapping artifacts remain blocked instead of being merged", () => {
  const staleState = createCandidateArtifactAccumulator({ repo: "/repo", repositoryRevision: "rev-1", selectedPaths: ["src/a.js"], expectedTaskIds: ["a"] });
  assert.equal(addCandidateArtifact(staleState, candidate("a", "src/a.js", "rev-2"), { taskId: "a" }).status, "STALE");
  assert.equal(finalizeCandidateArtifactAccumulator(staleState).status, "STALE");

  const conflictState = createCandidateArtifactAccumulator({ repo: "/repo", repositoryRevision: "rev-1", selectedPaths: ["src/a.js"], expectedTaskIds: ["a", "b"] });
  assert.equal(addCandidateArtifact(conflictState, candidate("a", "src/a.js"), { taskId: "a" }).accepted, true);
  assert.equal(addCandidateArtifact(conflictState, candidate("b", "src/a.js"), { taskId: "b" }).status, "CONFLICT");
  assert.equal(finalizeCandidateArtifactAccumulator(conflictState).status, "CONFLICT");
});

test("missing artifact is partial and duplicate receipt is reused", () => {
  const state = createCandidateArtifactAccumulator({ repo: "/repo", repositoryRevision: "rev-1", selectedPaths: ["src/a.js", "src/b.js"], expectedTaskIds: ["a", "b"] });
  assert.equal(addCandidateArtifact(state, candidate("a", "src/a.js"), { taskId: "a" }).accepted, true);
  assert.equal(addCandidateArtifact(state, candidate("a", "src/a.js"), { taskId: "a" }).status, "REUSED");
  const result = finalizeCandidateArtifactAccumulator(state);
  assert.equal(result.status, "PARTIAL");
  assert.deepEqual(result.missing_task_ids, ["b"]);
});

test("an artifact from an unknown graph task cannot be accumulated", () => {
  const state = createCandidateArtifactAccumulator({
    repo: "/repo",
    repositoryRevision: "rev-1",
    selectedPaths: ["src/a.js"],
    expectedTaskIds: ["a"],
  });
  const result = addCandidateArtifact(state, candidate("f", "src/a.js"), { taskId: "foreign" });
  assert.equal(result.accepted, false);
  assert.equal(result.status, "CONFLICT");
  assert.equal(finalizeCandidateArtifactAccumulator(state).status, "CONFLICT");
});
