"use strict";
const {getSkillProcedure}=require("./skill-procedures.js");

const PRODUCTION_OVERRIDES=Object.freeze({
  "failure-scope-reduction":Object.freeze([
    "Start at the observed failing entry point and follow only evidence-backed callers, callees, configuration, state and dependency boundaries. Retain a UI, logging, metrics or test file if its behavior actually participates in the defect; do not exclude a file merely by category.",
    "Use source.search, source.read and symbol.lookup to distinguish a verified relevant path, a verified exclusion and an unresolved path. Preserve material branch conditions and search coverage gaps for downstream roles."
  ]),
  "source-call-path-trace":Object.freeze([
    "Trace the observed entry point through the actual caller, callee and conditional branch; include asynchronous, error and fallback edges only when source or runtime evidence supports them. Use supplied file:symbol identifiers; stop at the last supported edge and record unknowns."
  ]),
  "source-contract-mismatch":Object.freeze([
    "Compare explicit expected and observed behavior for the same input, state, version and branch. Preserve material guards, boundary values and conditions rather than stripping shared context when it changes meaning. If no explicit contract or implementing source is available, return null and record the gap."
  ]),
  "source-runtime-correlation":Object.freeze([
    "Align source and runtime observations by request, revision, state and chronological order where supplied. Distinguish configured behavior from executed behavior and preserve missing telemetry. Use the actual supplied observations, not a benchmark vocabulary or memorized causal chain."
  ]),
  "evidence-first-research":Object.freeze([
    "Identify the decision-relevant question, target version and source gap; reuse admitted evidence and search authoritative sources only for unresolved claims. Verify claim support and version applicability before citing a source. Keep missing or conflicting evidence visible; do not answer from memory."
  ]),
  "reproduce-before-fix":Object.freeze([
    "Bind the candidate to the existing independently observed failure and confirmed diagnosis. If reproduction is unavailable, preserve the actual limitation; never invent a passed check. Preserve requested behavior and the failing test oracle; do not edit assertions merely to make a defect pass."
  ]),
  "fresh-context-review":Object.freeze([
    "Reconstruct the review from original requirements, exact source revision, diff and independently executed evidence, not upstream verdicts. Check whether each changed behavior and important invariant is actually covered; distinguish missing evidence from executed failure."
  ]),
  "failure-taxonomy-router":Object.freeze([
    "Classify the failure family only from supplied observations and use UNKNOWN when no family is sufficiently supported.",
    "Do not treat a family label as a root cause. Preserve unsupported links and materially distinct alternatives instead of filling gaps from memory."
  ]),
  "causal-chain-builder":Object.freeze([
    "Build the causal chain only from supplied positive source, runtime, state, and symptom observations in chronological order.",
    "Keep unsupported links and alternate hypotheses separate from supported causal edges. Never promote correlation to causation when a required edge is missing."
  ]),
  "alternate-hypothesis-seed":Object.freeze([
    "Retain each materially distinct alternative that remains open because supplied telemetry or evidence is missing. Identify the missing observation that would discriminate it from the leading chain.",
    "Emit alternatives as hypotheses, not facts, and do not invent identifiers, causal edges, or unsupported observations."
  ]),
  "source-verifier":Object.freeze([
    "Use source.verify before treating a cited source as claim support. SUPPORTED is valid only when source.verify returns claim_support_status=SUPPORTED; UNKNOWN is not rejection but cannot support a final factual claim.",
    "Bind a target version only when source.verify returns version_applicability_status=VERIFIED. UNKNOWN version applicability must remain an evidence gap, and FAIL/UNSUPPORTED must be rejected without rewriting the source claim."
  ]),
  "source-priority-filter":Object.freeze([
    "Prefer verified official API references, versioned guides, release notes, standards, or upstream advisories over community summaries or anonymous posts.",
    "Authority priority does not erase conflicts: retain rejected lower-authority references and explicit contradiction pairs."
  ]),
  "version-specific-research":Object.freeze([
    "Bind every selected source to the requested target version before answering, and set bound_version only when verified applicable evidence supports it.",
    "Do not merge behavior across versions or assume the newest documentation applies to an older target."
  ]),
  "contradictory-source-detection":Object.freeze([
    "Detect incompatible claims about the same target and retain one stable contradiction relationship per conflicting pair.",
    "When equally authoritative applicable sources conflict, preserve both and return uncertainty instead of selecting a winner without additional evidence."
  ]),
  "hypothesis-falsification":Object.freeze([
    "Create separate hypotheses for materially distinct causal candidates and give each a concrete observation that would falsify it. Prefer a discriminating observation or independent reproduction over repeating the same supporting evidence.",
    "Do not confirm a cause when only correlation, missing telemetry, or an untraced causal edge is available."
  ]),
  "cross-refutation":Object.freeze([
    "Search supplied evidence for observations that contradict or survive removal of the leading hypothesis, and bind them as counter evidence.",
    "Reject a hypothesis only when supplied counter evidence supports rejection; the existence of another hypothesis is insufficient."
  ]),
  "evidence-sufficiency-assessment":Object.freeze([
    "Set confirmed_root_cause only when supplied evidence proves the complete required causal chain; otherwise preserve UNKNOWN or INSUFFICIENT_EVIDENCE.",
    "Keep unsupported causal claims explicit and do not convert correlation into confirmation."
  ]),
  "rejected-hypothesis-avoidance":Object.freeze([
    "Preserve a historical REJECTED hypothesis unless new supplied evidence directly addresses the evidence that caused its rejection.",
    "If all retained hypotheses remain rejected, return no active hypothesis rather than inventing a replacement."
  ]),
  "minimal-diff-planner":Object.freeze([
    "Select the smallest complete correction supported by diagnosis and source evidence. Preserve interface, authorization, error handling and unrelated behavior. For an existing file emit an exact uniquely matching replace span; use create only for a new file. Do not repeat the entire file when a bounded replacement is sufficient.",
    "If diagnosis is not confirmed, do not guess a change even when candidate files are supplied."
  ]),
  "regression-risk-map":Object.freeze([
    "Trace callers, failure branches, boundary inputs and affected invariants of the selected change. Include their existing tests or missing coverage; exclude unrelated modules without suppressing a material dependency.",
    "When patching is blocked or no candidate scope exists, return no regression risks rather than inventing a review surface."
  ]),
  "python-edge-semantics":Object.freeze([
    "Only for proven Python source tasks: inspect bool versus int identity/equality, Unicode versus ASCII, hashability, mutation/aliasing, iteration and last-element boundary assumptions against provided code and reproduction tests.",
    "Require an actual failing or passing deterministic Python test for any correctness claim. Emit uncertain points as UNKNOWN, preserve exact source/scope; never treat model self-review as validation or change non-Python modules."
  ]),
  "rollback-plan-builder":Object.freeze([
    "Bind rollback_boundary to the exact changed file and symbol using a reversible identifier derived from supplied patch scope.",
    "When patching is blocked or no candidate change exists, rollback_boundary must be null."
  ])
});

function productionSkillProcedureSteps(id){const override=PRODUCTION_OVERRIDES[id];if(override)return [...override];const procedure=getSkillProcedure(id);return procedure?[...procedure.steps]:[];}
function compileProductionSkillProcedure(id){const steps=productionSkillProcedureSteps(id);return steps.length?`${id}: ${steps.join(" ")}`:"";}

module.exports={PRODUCTION_OVERRIDES,productionSkillProcedureSteps,compileProductionSkillProcedure};
