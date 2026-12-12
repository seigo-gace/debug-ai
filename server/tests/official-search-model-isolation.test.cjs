"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {createWorkflow} = require("../workflow.js");

test("non-final Astera diagnostic stays in runtime records but not researcher model input", async () => {
  const diagnostic = {
    status: "REJECTED_BLOCKING",
    score_bp: 1750,
    blocking_reasons: ["NO_EVIDENCE_CANDIDATE"],
    result_hash: "a".repeat(64),
  };
  const err = Object.assign(new Error("Evidence Search status REJECTED_BLOCKING"), {
    code: "EVIDENCE_SEARCH_NOT_FINAL",
    meta: {
      status: "REJECTED_BLOCKING",
      request_id: "debugai_test",
      quality_diagnostic: diagnostic,
      diagnostic_kind: "QUALITY_REJECTED",
    },
  });
  const runtime = [];
  const calls = [];
  const evidenceSearch = {search: async () => { throw err; }};
  const aiCore = {
    call: async (role, payload) => {
      calls.push({role, user: payload.user, system: payload.system});
      const researcher = {
        research_status: "INSUFFICIENT_EVIDENCE",
        answer: "local only",
        evidence_refs: [],
        rejected_source_refs: [],
        contradictions: [],
        bound_version: null,
      };
      const diagnoser = {
        diagnosis_status: "INSUFFICIENT_EVIDENCE",
        hypotheses: [],
        confirmed_root_cause: null,
        unsupported_claims: [],
      };
      return {content: JSON.stringify(role === "diagnoser" ? diagnoser : role === "researcher" ? researcher : {decision: "HANDOFF"})};
    },
  };
  const w = createWorkflow({aiCore, evidenceSearch, runtimeEvidence: {write: (_run, kind, payload) => runtime.push({kind, payload}), list: () => []}});
  await w.runAnalysis({failure: {message: "Node.js test runner --test-name-pattern"}});
  const researcherCall = calls.find((c) => c.role === "researcher");
  assert.ok(researcherCall);
  const input = JSON.parse(researcherCall.user);
  assert.equal(input.official_search?.admitted, false);
  assert.equal(input.official_search?.diagnostic_kind, "QUALITY_REJECTED");
  assert.equal(Object.hasOwn(input, "official_quality_diagnostic"), false);
  assert.doesNotMatch(JSON.stringify(input), /NO_EVIDENCE_CANDIDATE/);
  assert.match(researcherCall.system, /neutral acquisition metadata only/);
  const stored = runtime.find((r) => r.kind === "official_search_diagnostic");
  assert.ok(stored?.payload?.quality_diagnostic);
  assert.deepEqual(stored.payload.quality_diagnostic.blocking_reasons, ["NO_EVIDENCE_CANDIDATE"]);
});

test("FINAL_VALID official evidence shape is unchanged for researcher input", async () => {
  const calls = [];
  const evidenceSearch = {
    search: async () => [{title: "Node docs", url: "https://nodejs.org/doc", excerpt: "observed"}],
  };
  const aiCore = {
    call: async (role, payload) => {
      calls.push({role, user: payload.user});
      const researcher = {
        research_status: "INSUFFICIENT_EVIDENCE",
        answer: "x",
        evidence_refs: [],
        rejected_source_refs: [],
        contradictions: [],
        bound_version: null,
      };
      const diagnoser = {
        diagnosis_status: "INSUFFICIENT_EVIDENCE",
        hypotheses: [],
        confirmed_root_cause: null,
        unsupported_claims: [],
      };
      return {content: JSON.stringify(role === "diagnoser" ? diagnoser : role === "researcher" ? researcher : {decision: "HANDOFF"})};
    },
  };
  await createWorkflow({aiCore, evidenceSearch}).runAnalysis({failure: {message: "Node.js docs"}});
  const input = JSON.parse(calls.find((c) => c.role === "researcher").user);
  assert.ok(Array.isArray(input.official));
  assert.equal(Object.hasOwn(input, "official_search"), false);
  assert.equal(input.evidence_gap, false);
});