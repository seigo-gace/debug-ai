"use strict";

const crypto = require("node:crypto");

function digest(value) {
  return crypto.createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function unique(values) {
  return [...new Set((Array.isArray(values) ? values : []).map(String).filter(Boolean))];
}

function candidateIdentity(candidate) {
  if (!candidate || typeof candidate !== "object") throw new Error("CANDIDATE_ARTIFACT_REQUIRED");
  if (typeof candidate.id !== "string" || !candidate.id) throw new Error("CANDIDATE_ARTIFACT_ID_REQUIRED");
  if (!/^[a-f0-9]{64}$/.test(String(candidate.candidate_hash || ""))) throw new Error("CANDIDATE_ARTIFACT_HASH_REQUIRED");
  return Object.freeze({ id: candidate.id, hash: candidate.candidate_hash });
}

function operationPaths(candidate) {
  return unique((candidate.operations || []).map(operation => operation?.path));
}

function normalizeCandidateArtifact(candidate, { taskId = null, acceptanceIds = [] } = {}) {
  const identity = candidateIdentity(candidate);
  if (typeof candidate.repo !== "string" || !candidate.repo) throw new Error("CANDIDATE_ARTIFACT_REPO_REQUIRED");
  const sourceRevision = candidate.source_revision ?? candidate.requirement_binding?.payload?.repository_revision;
  if (typeof sourceRevision !== "string" || !sourceRevision) throw new Error("CANDIDATE_ARTIFACT_SOURCE_REVISION_REQUIRED");
  if (!Array.isArray(candidate.operations) || candidate.operations.length === 0) throw new Error("CANDIDATE_ARTIFACT_OPERATIONS_REQUIRED");
  const paths = unique(candidate.files?.length ? candidate.files : operationPaths(candidate));
  if (!paths.length || paths.some(path => !candidate.files?.includes?.(path) && !operationPaths(candidate).includes(path))) throw new Error("CANDIDATE_ARTIFACT_PATHS_INVALID");
  return Object.freeze({
    id: identity.id,
    candidate_hash: identity.hash,
    repo: candidate.repo,
    source_revision: sourceRevision,
    files: Object.freeze(paths),
    operations: Object.freeze(candidate.operations.map(operation => Object.freeze({ ...operation }))),
    task_id: taskId === null ? null : String(taskId),
    acceptance_ids: Object.freeze(unique(acceptanceIds)),
  });
}

function createCandidateArtifactAccumulator({ repositoryRevision, repo, selectedPaths = [], expectedTaskIds = [], requirementDigest = null } = {}) {
  if (typeof repositoryRevision !== "string" || !repositoryRevision) throw new Error("CANDIDATE_ACCUMULATOR_REVISION_REQUIRED");
  if (typeof repo !== "string" || !repo) throw new Error("CANDIDATE_ACCUMULATOR_REPO_REQUIRED");
  return {
    schema: "debugai.candidate-artifact-accumulator/v1",
    repository_revision: repositoryRevision,
    repo,
    selected_paths: unique(selectedPaths),
    expected_task_ids: unique(expectedTaskIds),
    requirement_digest: requirementDigest === null ? null : String(requirementDigest),
    artifacts: [],
    rejected: [],
  };
}

function reject(state, status, artifact, reason) {
  state.rejected.push({ status, candidate_id: artifact?.id ?? null, candidate_hash: artifact?.candidate_hash ?? null, task_id: artifact?.task_id ?? null, reason });
  return { accepted: false, status, reason };
}

function addCandidateArtifact(state, candidate, options = {}) {
  if (!state || state.schema !== "debugai.candidate-artifact-accumulator/v1") throw new Error("CANDIDATE_ACCUMULATOR_INVALID");
  const artifact = normalizeCandidateArtifact(candidate, options);
  if (artifact.task_id !== null && state.expected_task_ids.length && !state.expected_task_ids.includes(artifact.task_id)) {
    return reject(state, "CONFLICT", artifact, "CANDIDATE_TASK_ID_OUTSIDE_EXPECTED_SET");
  }
  const existing = state.artifacts.find(item => item.id === artifact.id);
  if (existing) {
    if (existing.candidate_hash === artifact.candidate_hash) return { accepted: true, reused: true, status: "REUSED", artifact: existing };
    return reject(state, "CONFLICT", artifact, "CANDIDATE_ID_HASH_CONFLICT");
  }
  if (artifact.repo !== state.repo || artifact.source_revision !== state.repository_revision) return reject(state, "STALE", artifact, "CANDIDATE_SOURCE_BINDING_MISMATCH");
  const allowed = new Set(state.selected_paths);
  if (allowed.size && artifact.files.some(file => !allowed.has(file))) return reject(state, "CONFLICT", artifact, "CANDIDATE_PATH_OUTSIDE_ACCUMULATOR_SCOPE");
  const occupied = new Set(state.artifacts.flatMap(item => item.files));
  if (artifact.files.some(file => occupied.has(file))) return reject(state, "CONFLICT", artifact, "CANDIDATE_PATH_OVERLAP");
  state.artifacts.push(artifact);
  state.artifacts.sort((a, b) => String(a.task_id ?? "").localeCompare(String(b.task_id ?? "")) || a.id.localeCompare(b.id));
  return { accepted: true, reused: false, status: "ACCEPTED", artifact };
}

function finalizeCandidateArtifactAccumulator(state) {
  if (!state || state.schema !== "debugai.candidate-artifact-accumulator/v1") throw new Error("CANDIDATE_ACCUMULATOR_INVALID");
  const seen = new Set(state.artifacts.map(item => item.task_id).filter(Boolean));
  const missing = state.expected_task_ids.filter(id => !seen.has(id));
  if (state.rejected.some(item => item.status === "STALE")) return { status: "STALE", missing_task_ids: missing, rejected: state.rejected.slice() };
  if (state.rejected.some(item => item.status === "CONFLICT")) return { status: "CONFLICT", missing_task_ids: missing, rejected: state.rejected.slice() };
  if (missing.length) return { status: "PARTIAL", missing_task_ids: missing, rejected: state.rejected.slice() };
  if (!state.artifacts.length) return { status: "PARTIAL", missing_task_ids: missing, rejected: state.rejected.slice() };
  const operations = state.artifacts.flatMap(item => item.operations);
  const files = unique(state.artifacts.flatMap(item => item.files));
  const candidate_hash = digest({ repository_revision: state.repository_revision, artifacts: state.artifacts.map(item => ({ id: item.id, candidate_hash: item.candidate_hash, task_id: item.task_id, operations: item.operations })) });
  return {
    status: "READY",
    repository_revision: state.repository_revision,
    repo: state.repo,
    files,
    operations,
    candidate_ids: state.artifacts.map(item => item.id),
    candidate_hashes: state.artifacts.map(item => item.candidate_hash),
    acceptance_ids: unique(state.artifacts.flatMap(item => item.acceptance_ids)),
    candidate_hash,
    artifact_count: state.artifacts.length,
  };
}

module.exports = { candidateIdentity, normalizeCandidateArtifact, createCandidateArtifactAccumulator, addCandidateArtifact, finalizeCandidateArtifactAccumulator };
