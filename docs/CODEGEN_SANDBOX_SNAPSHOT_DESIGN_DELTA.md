# DebugAI Codegen Sandbox / Snapshot / Archive Design Delta

Status: DESIGN ONLY / NO RUNTIME IMPLEMENTATION AUTHORIZED
Target project: debugAI
Companion to: `docs/CODEGEN_RELIABILITY_DESIGN_DELTA.md`
Baseline preserved: `docs/DURABLE-CONTINUATION-DESIGN.md`

## 1. Purpose

Define the future code-generation workspace that can safely accept a repository tree or archive, preserve a large file set exactly, construct and repair code inside an isolated sandbox, create reproducible baseline/candidate snapshots, verify the result, and only then promote an approved candidate toward the real repository.

This design does not replace the existing DebugAI sandbox, durable state, `RunAuthority`, patch-candidate contract, approval boundary, or verification workflow. It closes a missing code-generation-specific design area around archive ingestion, exact repository materialization, large-tree integrity, snapshot identity, sandbox construction, candidate export, and round-trip verification.

## 2. Current boundary

Existing DebugAI already has a sandbox execution path and a running sandbox-runner. Existing sandbox security restrictions remain authoritative. Current evidence also shows that sandbox job snapshot copying excludes `build` and `node_modules`; this can make whole-repository self-verification incomplete when required native/dependency artifacts are not independently provisioned.

Historical/local handoff ZIP files are evidence of transport/packaging activity, not proof that current DebugAI owns a production-grade ZIP ingestion/export pipeline.

Therefore:

- existing sandbox execution = EXISTS;
- codegen Sandbox-First workspace = PARTIAL / NOT YET CONNECTED as a complete generation pipeline;
- baseline/candidate repository snapshot contract = DESIGN REQUIRED;
- large-file-count exact archive ingestion/export = NOT IMPLEMENTED as a verified DebugAI runtime capability;
- ZIP round-trip preservation = NOT VERIFIED;
- archive-to-sandbox-to-candidate E2E = NOT EXECUTED.

## 3. Authority split

`RepositorySnapshot` is the logical identity authority for a materialized repository state.

ZIP/TAR/etc. are transport containers only. Archive byte identity alone must not substitute for repository-content identity because compression method, timestamps, entry order, and metadata can change without changing repository content.

A snapshot identity should bind at least:

- source repository / task binding;
- source revision when available;
- normalized relative path;
- entry type: regular file / directory / symlink;
- file byte hash;
- executable bit / required mode metadata;
- symlink target without dereferencing outside the sandbox;
- selected repository contract/index digests;
- total entry count and total materialized bytes;
- snapshot schema/version;
- deterministic manifest digest.

Optional platform metadata may be retained when required, but unsupported metadata must be reported rather than silently invented.

## 4. Required flow

```text
Repository / uploaded archive / retrieved reusable bundle
  -> transport integrity check
  -> safe archive inventory without execution
  -> extraction-policy validation
  -> bounded streamed extraction into staging area
  -> path/type/size/count validation
  -> exact RepositorySnapshot BASELINE manifest
  -> full-tree integrity verification
  -> isolated Sandbox Workspace materialization
  -> repository index / symbol / dependency / test index
  -> candidate generation + multi-file construction
  -> compile / type / lint / targeted + relevant tests
  -> semantic diff / false-pass / evidence gates
  -> RepositorySnapshot CANDIDATE manifest
  -> BASELINE vs CANDIDATE exact diff
  -> independent review
  -> VERIFIED CANDIDATE
  -> optional deterministic export archive
  -> export re-read + manifest/hash round-trip verification
  -> existing approval boundary
  -> approved apply to real repository
  -> real repository/runtime verification
```

## 5. Large repository / many-file rule

A large repository must be physically preserved in the sandbox without requiring every file to be inserted into an LLM prompt.

Separate:

1. **Materialized tree** — complete allowed repository content needed for execution/build/test.
2. **Snapshot manifest** — exact paths/types/hashes/metadata and tree identity.
3. **Structural indexes** — file tree, symbols, references, dependency graph, test map.
4. **Active AI context** — only task-relevant files/symbols/evidence, rehydrated on demand.

Large file count is not permission to omit files silently. If policy excludes an entry, the exclusion must be explicit, deterministic, recorded in the snapshot contract, and proven not to invalidate the requested verification. Required files that cannot be materialized make the snapshot `INCOMPLETE/BLOCKED`, not PASS.

## 6. Archive ingestion safety

Archive handling must be fail-closed before extraction.

Required protections include:

- reject absolute paths;
- reject `..` traversal / Zip Slip;
- reject entries escaping the staging root through symlinks/hardlinks;
- reject device nodes, sockets, FIFOs, or unsupported special files unless a separately authorized contract exists;
- bound entry count, individual uncompressed size, total uncompressed size, nesting/decompression expansion, and extraction wall time;
- stream extraction rather than loading a whole large archive into memory;
- never execute archive content during inventory/extraction;
- preserve file bytes exactly;
- preserve executable-bit/symlink semantics required by the target repository;
- record unsupported metadata explicitly;
- detect duplicate/conflicting normalized paths;
- deterministic handling of case-collision hazards for cross-platform repositories;
- Secrets remain data and must not be copied into prompts/logs merely because they exist in the archive.

Limits must be configurable by verified policy and measured environment capacity. This design does not invent fixed production numbers before measurement.

## 7. Snapshot model

### BASELINE SNAPSHOT

Created after safe materialization and before candidate mutation. It freezes the exact working input.

### CANDIDATE SNAPSHOT

Created after candidate construction and verification. It binds the complete resulting tree and the evidence generated by verification.

### APPLY GATE

A candidate cannot be applied when:

- baseline source/revision no longer matches the intended target;
- required files disappeared without an approved deletion;
- snapshot manifest is incomplete;
- candidate contains out-of-scope entries;
- archive/export round-trip changes bytes or required metadata;
- verification evidence belongs to a different snapshot/revision.

A changed target requires rebase/reconstruction/reverification, not silent apply.

## 8. Sandbox construction rule

The sandbox is the construction area, not merely a test runner.

Future codegen work must be able to:

- materialize the complete allowed baseline tree;
- create/modify/delete multiple files as one candidate change unit;
- generate supporting files required by the requested implementation when in scope;
- run deterministic repository-native verification under the existing security boundary;
- compare multiple candidates without touching the real repository;
- discard failed candidates safely;
- retain evidence and candidate identity needed for review/resume;
- resume interrupted construction only when snapshot/source/tool identities still match.

No sandbox PASS is promoted directly to Production PASS. Environment-specific verification remains separate.

## 9. Dependency and generated-artifact policy

Do not blindly copy every cache/build artifact and do not blindly exclude them either.

Each class must have an explicit owner/policy:

- source and repository-owned fixtures/config/assets: normally snapshot material;
- lockfiles/manifests: snapshot material when repository-owned;
- dependencies (`node_modules`, virtualenv, vendor trees): reproduce from locked authority or include only when the target contract explicitly requires exact vendored bytes;
- native/build outputs: provision from exact source/toolchain identity when verification requires them; never use a mismatched binary fallback;
- caches/temp/logs: excluded unless they are the explicit task input;
- Secrets: never made model context merely to preserve a snapshot.

An excluded dependency/build tree must not cause a false whole-repository PASS. If required provisioning is unavailable, verification is BLOCKED.

## 10. Export / recompression contract

When the user or parent agent needs a ZIP/archive result, export is a packaging step after candidate verification.

Required export proof:

1. generate archive from CANDIDATE snapshot;
2. compute transport archive hash;
3. re-open the produced archive through the same safe inventory path;
4. extract to a fresh verification directory;
5. recompute the repository snapshot manifest;
6. require candidate manifest equivalence for all required entries/bytes/metadata;
7. only then mark `ARCHIVE_ROUNDTRIP=PASS`.

Compression ratio, archive entry order, or archive timestamps are not repository correctness evidence.

## 11. Scale / storage strategy

For large trees, avoid repeatedly copying every unchanged byte when a safe local mechanism can preserve identity. Implementation may use content-addressed blobs, copy-on-write/reflink, hardlink with mandatory copy-before-write protection, or other measured mechanisms, but the chosen mechanism must not allow candidate writes to mutate the baseline snapshot.

Optimization is subordinate to exactness. Snapshot identity must remain deterministic regardless of storage optimization.

## 12. Required tests before implementation can be called complete

At minimum:

- thousands/tens-of-thousands-file repository materialization test;
- mixed small/large file test;
- zero-byte files and empty directories where semantically relevant;
- executable file preservation;
- symlink preservation and escape rejection;
- duplicate/case-collision archive rejection;
- path traversal rejection;
- decompression-bomb/size/count-limit rejection;
- interruption during extraction with safe cleanup/resume behavior;
- baseline immutability while candidate changes many files;
- cross-file candidate generation and deletion/addition/rename cases;
- native/generated dependency provisioning with exact source binding;
- candidate snapshot exact diff;
- ZIP export/re-import round-trip equality;
- stale target revision rejection before apply;
- sandbox PASS followed by intentionally different runtime state to prove sandbox PASS does not overclaim Production PASS;
- real large-repository E2E with measured wall time/storage/memory overhead.

## 13. Integration with codegen reliability design

The codegen reliability flow is strengthened to:

```text
Requirement / Intent
  -> BASELINE RepositorySnapshot
  -> Sandbox Workspace
  -> context/reuse/change-plan gates
  -> Patch Engineer candidate construction
  -> compile/type/lint/tests/semantic-diff/false-pass
  -> CANDIDATE RepositorySnapshot
  -> independent review
  -> archive round-trip when an archive artifact is required
  -> approval
  -> real repository apply and verification
```

The sandbox/snapshot layer supplies exact repository identity and an isolated construction surface. It does not duplicate the existing six roles, `RunAuthority`, durable continuation, evidence registry, or Strict Completion.

## 14. Current status

This document is a formal design delta only.

`EXISTING_SANDBOX_EXECUTION=YES`
`CODEGEN_SANDBOX_CONSTRUCTION_PIPELINE=PARTIAL_NOT_CONNECTED`
`BASELINE_CANDIDATE_SNAPSHOT_CONTRACT=DESIGNED`
`LARGE_TREE_EXACT_PRESERVATION_RUNTIME=NOT_IMPLEMENTED`
`ZIP_SAFE_INGEST_RUNTIME=NOT_IMPLEMENTED`
`ZIP_EXPORT_ROUNDTRIP_RUNTIME=NOT_IMPLEMENTED`
`ARCHIVE_TO_SANDBOX_TO_CANDIDATE_E2E=NOT_EXECUTED`
`MAIN_MERGE=NO`
`DEPLOY=NO`
`PRODUCTION_CHANGE=NONE`

### 2026-10-10 Combined P1-B/P1-C integration note

The existing Node candidate lane runs node.check before configured package checks for changed JS paths. Created files exist only in the isolated Candidate snapshot, not the baseline. All checks must preserve identical baseline and candidate digests. The combined workflow retains the previously qualified preapproval failed-evidence retry and strict hypothesis-review gate. Package checks follow syntax checks, so integrated tests must account for four checks, with no weakening of failure conditions. No Python, dependency, semantic, production or real-model qualification follows from this source integration.

## 15. Candidate-aware preapproval verification — Codex CU, 2026-10-09

Purpose: close the actual Source gap where `collect(repo)` checked only BASELINE
and Workflow returned a generated candidate without executing its changed code.
The adopted Unified Plan §13.1(4), reliability delta §13 and Codex execution §5
remain the baseline: construct first, verify isolated modified code, bind evidence,
then retain explicit approval. PR63–65 already qualify bounded construction,
canonical PatchCandidate adaptation and identity; this CU extends those owners.

Chosen method: reuse `preparePatchCandidateSandboxJob` for every configured
lint/typecheck/test/build action in `collectCandidate`. Revalidate canonical hash
and current preconditions before execution and after each check; bind job/action,
BASELINE/CANDIDATE manifest/delta digests and canonical ID/hash on readback. All
checks must start from the same BASELINE and CANDIDATE digests. Reinventory the
owning source after each execution, rejecting unrelated-file drift as well as
selected-file drift. Each check gets a fresh isolated copy; build side effects do
not contaminate the next check. `FINAL_VALID` describes configured command outcomes
only; semantic correctness and whole-tree completeness stay UNKNOWN/NOT_VERIFIED.

Workflow owns invocation for initial Patch Engineer candidates and bounded re-fix
candidates before PATCH_READY/WAITING_APPROVAL. It registers deterministic check
Evidence, persists `candidate_verification` through existing RuntimeEvidence and
returns it with the candidate. A failed command yields FINAL_INVALID evidence;
a transport/integrity exception is persisted as failure and propagated. Existing
approval states remain candidate-only; neither FAIL nor PASS grants apply or
Strict Completion. Fresh failing-check-driven preapproval re-fix remains a next
CU; this change does not automatically consume new model calls or approve a fix.

### 2026-10-10 P1-C bounded preapproval refix wiring — current source delta

The preapproval regeneration path is additionally gated on the existing\nconfigured hypothesis reviewer; it invokes the same external FREE-bounded\nreview with existing Local Reviewer fallback and proceeds to Patch Engineer\nonly on a fresh PASS. No reviewer configured, FAIL, PENDING or INSUFFICIENT\nmeans no regenerated candidate; negative verdict is persisted and the run\nremains incomplete. Offline regression uses a stub reviewer with zero HTTP.\n\nAfter the original candidate is checked in the unchanged isolated Sandbox,
an actual FINAL_INVALID with at least one executed failing check may trigger
**one** local-model preapproval re-diagnosis and Patch Engineer candidate
regeneration, but only where existing persistent RuntimeEvidence read/write and
PatchService are available. Existing failed-check records become registered
Evidence and are supplied with the *same* immutable Patch Packet and source
precondition boundary. The fresh candidate must differ in canonical candidate
hash; a second isolated check is recorded and never fabricated as passing.
Each run persists a preapproval_refix_attempt record before local role calls
and at most one preapproval_refix_result. Subsequent entry to the same Run
cannot consume another preapproval attempt. Source/CI may qualify the contract
but are not proof of local inference success or true bug repair.

This preapproval retry never applies a candidate or changes approval authority.
A still-invalid second candidate remains explicitly FINAL_INVALID and must not
be mistaken for semantic completion. The existing WAITING_APPROVAL state
continues to mean candidate-only; it never means candidate verification passed.
The post-approval bounded refix path remains separate. No Scout, AI Core
transport, scheduler, provider quota, new model or parallel project is changed.


Dependency admission is deliberately explicit: declared dependencies/dev/optional/
peer dependencies return NOT_CONFIGURED / CANDIDATE_DEPENDENCIES_NOT_QUALIFIED.
Candidate jobs do not receive Sidecar-global node_modules or NODE_PATH. No npm
install, host cache/native artifact injection, network expansion, SIGKILL
supervisor or alternative execution path is introduced. This qualifies Node-based
JS scripts needing no package dependencies. TS compiler-backed candidate execution
requires future exact dependency admission; ordinary real TS7 regression is a
separate existing gate. Missing scripts/package remain NOT_CONFIGURED.

Focused new-test qualification (2026-12-12): a candidate that creates at least
one conventional JavaScript test/spec file may run those files through the
isolated `node --test` action, together with syntax checks for the candidate
files. When the repository has configured package checks and dependencies, the
same candidate must also run those checks with the existing exact source-bound
dependency provisioner; a green focused test alone is never delivery evidence.
If provisioning is unavailable, the candidate remains NOT_CONFIGURED/BLOCKED.
No npm install, host dependency borrowing or network expansion is introduced.
This is still bounded candidate evidence, not whole-repository semantic completion.
Existing test edits, package/lock/configuration edits, and candidates without a
new focused test remain subject to the original NOT_CONFIGURED/oracle gates.

In this slice, candidate edits to conventional test/spec files/test directories or
package manifests/lockfiles return CANDIDATE_ORACLE_CHANGE_NOT_QUALIFIED. The
configuration-oracle follow-up also holds changes to tsconfig*.json, ESLint,
Jest and Vitest conventional configuration names (including nested paths). This is
an execution qualification restriction, not a rejection of the product's required
future test-generation/configuration capabilities. Baseline test oracle is preserved;
arbitrary test-strength/overmock/semantic-diff proof remains unqualified.

Configuration-oracle follow-up (2026-10-09): the first collector guarded tests and
package files but allowed edits to configuration that can weaken the same checks.
Before widening dependency execution, reuse the collector's existing pre-job
qualification predicate to hold these edits before creating a job. The fail-first
regression on PR69's prior head reached execution for tsconfig.json; the corrected
negative covers six conventional paths. An independent ordinary configuration.js
source-edit holdout beside an unchanged strict tsconfig remains executable.
Existing real Sidecar controls retain baseline PASS, wrong-code/syntax FAIL and
equivalent-code/boundary holdout PASS; an additional wrong-code plus weakened
configuration candidate stays NOT_CONFIGURED with zero checks and unchanged
owning source. These measurements qualify a bounded name-based guard, not ESLint
or TS compiler semantic execution for the new candidate.

Alternatives: expanding dependency admission first would widen an oracle gap;
interpreting changed configuration or trusting command PASS needs independent
test-strength evidence and is deferred. Rejecting all files containing "config"
would unnecessarily withhold ordinary product edits. Keep conventional names
only and preserve the same NOT_CONFIGURED reason and approval state. Config edits
are not forbidden product capabilities; execution qualification waits for their
test-strength gate. Custom configuration names, imported test helpers, alternate
lockfiles and arbitrary oracle-dependency closure remain unqualified; this predicate
is not exhaustive protection or evidence that unchanged tests are strong.
Rollback: revert this follow-up's predicate, tests and selftest changes; stored
candidate identity/state formats, dependency policy and Sandbox permissions do not
change. Source/CI final counts and exact readback are recorded on #41/#42.

Alternatives rejected: checking the untouched owning repo (cannot attest candidate);
new executor/optional model tool (duplicates existing ownership and lets checks be
skipped); borrowing global dependencies (unbound target artifacts); automatically
installing generated dependencies (unqualified execution/network); silently trusting
changed tests (false PASS). Existing isolated copies give direct provenance with
less implementation than a new workspace subsystem. No architecture replacement.

Verification: fail-first 3/3 new regressions failed on the handoff baseline because
collectCandidate was absent. Corrected focused regressions cover edited bytes,
runtime FAIL, tamper/stale rejection, unrelated result rejection, workflow invocation
and Evidence persistence, test-oracle weakening, unrelated source drift, global-dependency denial and inspect readback. Ordinary canonical verify:
571/571 PASS, zero failures/skips. Existing Core Verify queue gate additionally
runs actual Sidecar baseline + bad-runtime + bad-syntax + valid equivalent candidate,
including unchanged independent negative/zero holdouts; exact CI and local Sidecar
results are recorded on the owning PR and Issues #41/#42 after execution.

Safety/compatibility/rollback: no owning source mutation, candidate approval/apply,
merge/deploy, Role/model/provider/Secret/Host authority change. `collect(repo)`
retains its prior read-only contract. Legacy/unconfigured lane returns explicit
NOT_CONFIGURED, preserving older fixtures without inventing candidate success.
Rollback is a normal revert of this CU; no stored PatchCandidate hashes or approval
receipts are reinterpreted. Source/CI qualification does not qualify live Runtime,
50/60 semantic improvement, large trees, archive support or Strict Completion.

### 2026-10-09 GPT CHAT handoff — package-manager oracle admission

**Owner and scope**: Master reported Codex capacity exhausted and transferred this
one bounded product CU to GPT CHAT. Existing PR69 branch/worktree and other
projects are preserved; no new Branch, Server checkout, executor, or Sandbox
permission is required. Source finding (the basis of this follow-up):
`orchestrator/verify-core.js:packageManager()` selects pnpm/yarn/bun from their
lockfiles, yet preapproval `changesVerificationOracle()` previously only held
npm manifests, tests and selected compiler/test configurations. A candidate
can therefore edit dependency execution authority while keeping its
application implementation unchanged. This is a proven *code-path policy
gap*, not a claim of a real exploit or successful model repair.

**Adopted narrow guard**: Extend the existing pre-job deny predicate to
cover `pnpm-lock.yaml`, `yarn.lock`, `bun.lock`/`bun.lockb`,
`.npmrc`, `.yarnrc`/`.yarnrc.yml`, `.pnp.*` runtime files,
`.pnpmfile.*`, `pnpm-workspace.yaml`, `bunfig.toml` and the
`.yarn/` package-manager plugin/release/cache tree, including nested
package paths. Unqualified candidate edits return
`NOT_CONFIGURED / CANDIDATE_ORACLE_CHANGE_NOT_QUALIFIED` before
job creation. Ordinary source files, including application configuration
not governing package/test execution, remain eligible under existing scope
rules; unedited package lock/config files may coexist with eligible changes.
Package dependencies are **still NOT_CONFIGURED** until a separate immutable
artifact provenance admission gate is independently verified.

**Why, and alternatives rejected**: Automatically executing with modified
lockfiles/manager config lets an unqualified candidate control verification
dependencies or weaken the oracle. Broadly banning every source filename
containing `config` would degrade valid application repairs. Introducing
another artifact provisioner, arbitrary package-manager install, network,
or global dependency mounts would bypass the existing Sidecar trust owner
and requires additional qualification. Thus only widen the existing
conventional-artifact hold now, while preserving the original design,
approval/apply policy and an evidence-based path to future valid
dependency updates.

**Acceptance and safety**: fail-first candidate modification negatives
must show unqualified artifact edits previously reached job dispatch.
After the fix, each lock/manager policy negative must return
`NOT_CONFIGURED` with zero Sidecar wait calls and zero job creation,
and original files unchanged. Independent holdout must allow a normal
source-only candidate beside unchanged package files. Preserve
preapproval-only verification, Sidecar+Landlock+seccomp boundaries,
strict result ID/hash binding, false-PASS rejection and no owning source
writes. Exact-head canonical and real Sidecar/CI qualification is
recorded separately in #41/#42 **only after actual execution**.

**Remaining limitations**: this bounded *name/path* admission is
deliberately not a full arbitrary code/helper/script provenance proof:
custom-named config imports, script-invoked alternate tools, yarn/PnP
resolver semantics, symlinked artifacts, and complete test strength remain
UNQUALIFIED. It does not provide real TS7 compiler execution for
third-party candidate projects, install dependencies, permit changing tests,
or establish live AI semantic success. Later immutable dependency artifact
admission must reuse trusted existing provenance owners with explicit
mismatch/unavailable negative tests. Rollback is a normal revert of this
single source predicate, two new regressions and this addition; no
stored candidate schema or runtime permission changes.

### 2026-12-12 Codex/Lord common candidate-delivery correction

Scope and traceability: `sandbox-verification.collectCandidate` remains the
shared verification path for the development graph, `patchCandidate`, and
`verifyReadOnly`; the original candidate-only, no-apply Sandbox contract is
retained. `candidateVerificationQualified` in `completion-gate` is the shared
delivery predicate.

Adopted: candidate files are re-inventoried after execution and their digest is
bound to the pre-execution manifest; mutation invalidates delivery. Package
tests use only the existing exact source-bound Sidecar provisioner, with no
install, network, or global dependency borrowing; unqualified declared
dependencies remain `NOT_CONFIGURED`. The shared delivery predicate rejects
`NOT_CONFIGURED` and unexecuted checks and requires every executed check to
pass. The existing Correction loop reuses tool/evidence receipts and bounded
`PATCH_CANDIDATE_INSUFFICIENT_EVIDENCE` recovery. The app-base image contains
Python so Node and Python remain Docker-contained; explicit test overrides do
not alter production Compose behavior.

Rejected: treating an external exact catalog as formal acceptance; host
runtime/package installation; a second orchestrator/state machine; broad test
oracle changes; or a direct candidate-only delivery gate. Focused evidence was
111/111 after rebuild and the graph/startup recovery slice was 88/88; the full
suite and Lord-generated acceptance remain separate evidence. Rollback is a
normal revert of this source/design change. Unknowns remain formal no-catalog
Lord-generated acceptance and the actual E01 candidate/review/delivery loop.


### 2026-12-12 Saved planner acceptance binding and MiMo capacity recovery

`PERSONAL_WORK_GRAPH_ACCEPTANCE_UNLINKED` is repaired only after the already parsed Planner result has a valid original requirement catalog. Each catalog row is mechanically bound only when it already exists on the candidate or its requirement/verification text is an exact deterministic anchor in the candidate; the bound IDs then propagate only along the candidate existing verification and final-review dependency chain. Task IDs, dependencies, roles, paths and deliverables are unchanged. If a row has no unique anchor, the repair fails closed. The result is revalidated with `validateCandidate` and `developmentAcceptanceCoverage`; invalid, incomplete or reviewless graphs remain blocked. No model replay is used, and the receipt records `graph_acceptance_repair`.

For the MiMo 9B E01 failure, the preserved runtime receipt measured 5,901 input tokens (1,918 cache-hit and 3,983 cache-miss), `max_tokens=2,048`, 2,048 completion tokens, prompt-eval 220,051.688 ms, decode 288,411.01 ms, `finish_reason=length`, and no provider token data on the subsequent 600,183 ms HTTP 503 `UPSTREAM_UNAVAILABLE`. The adopted common recovery is to reuse the committed read-only observations and transition an output-limited Patch Engineer candidate directly to the existing bounded Work Item continuation; it does not replay the same direct final candidate prompt. Development-plan candidate prompts also use the existing lossless graph projection, while packet digest and original requirement remain authoritative. The 503 remains an upstream availability observation, not an invented backend cause. No timeout, output ceiling, model, resource limit, security gate or acceptance condition was widened.

Evidence: focused contract/graph/runtime tests 61/61 PASS; full Docker regression 2,029/2,029 PASS, 0 FAIL, 1 intentional TS7-gate skip. Formal Lord-generated no-catalog E01 acceptance and actual candidate/review/delivery remain not accepted. Rollback is a normal revert of this source/design/test delta.


## 2026-12-12 E01 capacity and correction boundary

The fixed-source E01 rerun used the existing acceptance catalog and direct Patch Engineer lane. The first MiMo 9B invocation completed normally with input_tokens=5894 (cache_hit=1918, cache_miss=3976), max_output_tokens=2048, completion_tokens=677, total_tokens=6571, prompt_eval_ms=220659.979, decode_ms=101185.597, upstream_request_wall_ms=322303, and no OUTPUT_LIMIT or 503. It was blocked afterward with READ_ONLY_GRAPH_REPOSITORY_MISMATCH because the implementation Source changed during the live model call; this is a source-fixation violation, not a model-capacity failure. The next real-model attempt must use the rebuilt fixed image and an unchanged pinned Source revision for the entire invocation.

The common candidate verification lane now stops after the first candidate-bound failed check and records remaining checks as NOT_RUN. When a newly created focused test exists, it runs syntax and focused node.test only; the full package test is not duplicated inside the same candidate lane. Full repository regression remains a separate formal gate. Result-binding violations remain fail-closed and are not passed to model Correction, because a stale or mutated Sandbox receipt is an integrity failure rather than a code defect.

Correction now mechanically preserves the complete requirement contract from the original patch packet, including the original request, assigned acceptance requirements and acceptance IDs. A replacement whose contract digest differs is rejected before Sandbox verification. Missing selected files are observable by the existing Patch Engineer read-only runtime in both graph and direct correction paths; no apply or approval authority is added.


## 2026-12-12 receipt normalization and MiMo capacity closure

The fixed E01 run `run_mxkes7g5_cd4c688c56` completed its MiMo Patch Engineer call without the prior capacity failure. The preserved telemetry was input 5882 tokens (cache hit 1918, miss 3964), completion 760, total 6642, prompt evaluation 222697.403 ms, decode 110533.932 ms, and upstream wall 333658 ms. No OUTPUT_LIMIT or 503 occurred in this invocation.

The subsequent stop was a local durable receipt bug, not a model failure: `makeDurableWorkflowStage` applies the existing `scrub` normalization, while Graph receipt validation hashed the pre-normalized observation. The common Graph verification path now computes one normalized observation, persists it, compares the persisted value against that normalized value, and returns the same normalized observation on first execution and recovery. Candidate ID/hash, artifact binding, run ID, requirement contract, evidence integrity and approval boundaries remain unchanged.

The existing fail-closed repository revision guard refused to resume the old blocked Run after the Source fix changed its snapshot. The saved candidate `patch_6d2789da2134cdb29db27e90` and FINAL_VALID Sandbox receipt remain retained; no model, candidate, or Sandbox replay was used to bypass the guard. Future fixed-source Runs use the rebuilt Lord image and existing Sandbox runner.

Verification: focused Graph/Sandbox/recovery suite 161/161 PASS, 0 FAIL, 0 skipped; Docker `npm test` 2030 PASS, 0 FAIL, 1 skipped out of 2031. The single skip is the existing TypeScript 7 native LSP real gate, enabled only when `DEBUG_AI_REQUIRE_TS7_REAL=1` in GitHub CI; it is not counted as a formal PASS.

## 2026-12-12 Lord Planner selection correction contract

Scope and traceability: the existing compact scoped-development Planner path used by Lord's formal no-catalog E01 request. A real request reached `PERSONAL_PLANNING_SELECTION_INVALID` twice: the first draft had a wrong immutable requirement-row count, and the bounded correction still reported an internally inconsistent disposition. No Run ID, candidate, Sandbox job or apply authority was issued.

Adopted: retain the existing single bounded Correction loop and rejected-response isolation, but make its correction policy restate the complete deterministic selection invariants. The correction must preserve the immutable inventory row count and original IDs, while also requiring `PLAN` to have no unknowns and executable tasks/requirements, and requiring `NEEDS_EVIDENCE` or `ABSTAIN` to have a concrete unknown and no tasks. Delivery remains `UNSPECIFIED` unless the original request explicitly selects candidate or apply output. The model still owns semantic decomposition, verification meaning, task dependencies and research choice; the runtime continues to validate and compose IDs, graph structure, Sandbox and review edges.

Why: the previous instruction named only the first rejected field, so a valid row-count repair could leave a second deterministic disposition contradiction and terminate before any product work began. Repeating the full contract in the same existing correction costs at most one already-authorized bounded retry and avoids unsafe mechanical inference of epistemic state or an unbounded retry loop.

Rejected: mechanically changing the model's disposition, deleting unknowns, inventing rows, accepting a partially corrected selection, increasing model output limits, adding a planner/orchestrator, or replaying the terminal request ID. The validator and formal acceptance conditions remain unchanged; invalid or ambiguous output still fails closed.

Evidence and safety: command-module regression remains 44/44 PASS in Docker, including the immutable row-count correction and the combined disposition-policy assertion; `git diff --check` passes. The next real E01 attempt must use a new request UUID after the affected image is rebuilt and Source/image parity is verified. This change does not establish real-model success, Sandbox execution, independent review, delivery or formal Lord completion. Rollback is a normal revert of this source/test/design delta.

## 2026-12-12 Lord new-file planning boundary
Scope: the existing compact development Planner can observe selected future candidate files as `READ_FILE_NOT_FOUND` before a new-file candidate exists. Treating that observation as an unavailable prerequisite stopped E01 before Run issuance.
Adopted: use one existing bounded model correction only when every declared candidate path is absent, the valid blocked selection has no tasks, and its unknown refers to file/path existence. The correction asks the model to distinguish an explicitly requested new file from a true missing existing fact; it does not synthesize a plan or erase an unknown.
Safety: source reads, permissions, Sandbox isolation, candidate approval, acceptance coverage and delivery gates remain unchanged. The helper does not grant apply authority or relax non-development evidence rules.
Rejected: treating every missing path as creatable, deleting `NEEDS_EVIDENCE`, broadening missing-source reads, adding an orchestrator, or replaying a terminal request.
Verification: Docker full regression `2031 total / 2030 pass / 0 fail / 1 intentional TS7 skip`; real E01 candidate, Sandbox, independent review and delivery remain unaccepted until a new fixed-source UUID run completes.
Rollback: revert this source predicate, its focused regression when added, and this entry together; no durable schema or runtime permission changes are introduced.



## 2026-12-12 Lord Planner initial-inference contract

- Source finding: the compact developmentSelection route had its own long selection prompt, while the six-stage DECISION_METHOD, the fixed personal Master Prompt, and the runtime-owned downstream completion stages were only related indirectly. The model also received repo_planning_scope without a machine-generated distinction between observed prerequisites, obtainable missing facts, explicitly planned outputs, future verification, and true blockers. This allowed absent new-file paths and future Sandbox/Reviewer states to be misclassified as NEEDS_EVIDENCE; the run stopped before candidate generation.
- Adopted minimal common fix: DEVELOPMENT_SELECTION_PROTOCOL is now the dedicated phase contract for this route. It explicitly defines the Planner artifact as an executable semantic selection, states the fixed Master Prompt/phase Prompt division, applies the six judgment stages on the first call, and leaves acceptance IDs, graph IDs, Sandbox, independent review, delivery and authority to the existing runtime. The user payload now includes runtime-generated debugai.development-selection-context/v1 classifications. No evidence, permission, test result or completion is synthesized.
- Classification rules: an explicitly requested absent path is planned_outputs; an unrequested absent source path is obtainable_missing_information; downstream candidate/Sandbox/Reviewer/delivery states are future_verification; non-file-not-found access failures remain blocking_prerequisites; observed revision/check configuration remains confirmed_prerequisites. These are planning data, not evidence of execution.
- Correction policy: retained the existing single structural correction for malformed selection output, but removed the new-file-specific follow-up corrections. The initial phase contract and machine context now address that semantic distinction before inference. Existing validators, fixed requirement inventory, graph composition, acceptance repair, Sandbox, reviewer and authorization gates remain unchanged.
- Rejected alternatives: adding more Correction prose, mechanically rewriting NEEDS_EVIDENCE to PLAN, deleting unknowns, making every missing path creatable, adding a new Planner/Skill/orchestrator, increasing model output/time budget, or treating the selection as completion.
- Verification: Docker command-module regression is 45/45 PASS after the change, including a test that asserts one initial call, fixed Master prefix, six-stage phase protocol, planned new-file classification, future verification classification, and preservation of a permission blocker. Real-model before/after comparison remains pending until one new UUID E01 run is completed; prior failed runs remain historical evidence and are not replayed.
- Traceability: Lord design v1.3 responsibilities for deterministic runtime control versus AI semantic judgment; completion mapping C1/C2/C4 and E01. Rollback is a source revert of this delta and the corresponding Planner/test changes; no runtime authority or persisted Run state is altered.


## 2026-12-12 initial-inference real-model result

The first fixed-source real-model run after the initial phase-contract change used request UUID b7c1e6a4-2f93-4d71-8a05-6c9e3b2d1047 and pinned repository snapshot tree_98e8a686a8ad6c4ea636f20ecc0efa1934e5ba171d5b4d16fbd05bcfecf0afc6. It ended as PLANNING_FAILED_OR_UNCERTAIN with PERSONAL_DEVELOPMENT_EVIDENCE_PENDING and no Run ID, candidate, Sandbox or Reviewer execution. The saved model selection remained NEEDS_EVIDENCE with unknowns equal to the two explicitly requested new output paths. This is a real-model semantic failure, not an accepted E01 result.

The observed result means the first protocol/context change improved the contract observability but did not yet produce the required initial decision. No same-UUID replay was performed. The next minimal change makes the positive/negative example explicit and changes future verification entries from status NOT_RUN to classification future_output with not_a_prerequisite=true. The generic evidence-replanning correction is excluded from developmentSelection so its correction count is zero; the existing structural correction remains available only for malformed output. Rebuild and a new UUID are required before measuring the next attempt. Token/latency telemetry for this command-level selection is not exposed by the personal-development lookup payload, so no fabricated model metrics are recorded; the result is retained as qualitative real-model evidence and the next call must preserve telemetry if available.

## 2026-12-12 Planner LLM-Modulo contract and DeepSeek comparison

The saved c8d2f7a1-6b34-4e90-8c15-3f7a2d9e1046 result confirmed a semantic selection rejection at delivery.requirement_id=unknown_original_requirement. The two requested new paths were not unavailable prerequisites; the failure was a model-generated machine binding.

A sequential same-request comparison used the pinned Lord source and existing DeepSeek 4B Model Gate:

- Thinking OFF: finish stop; prompt 2119, completion 1108, total 3227; prefill 62642.588 ms; decode 90884.223 ms; terminal selection remained BLOCKED.
- Explicit Thinking ON: completion reached the 2048 output ceiling; prompt 1544, completion 2048, total 3592; prefill 160.068 ms; decode 177386.641 ms; terminal selection remained BLOCKED.

Thinking ON was not adopted. The result does not justify a model, timeout or budget expansion. The observed root is the generation and binding contract, not insufficient reasoning.

Adopted design is the existing Work Graph as an LLM-Modulo and HTN-like deterministic shell: the model selects requirement semantics, capabilities, paths, dependencies and delivery meaning; runtime code supplies the immutable requirement ID enum, validates the graph and composes acceptance/catalog IDs, verification, review and delivery bindings. The response schema now orders requirements, tasks and unknowns before disposition and delivery, while preserving all fields and validators. A malformed or unavailable prerequisite still fails closed.

Rejected alternatives: prompt-only correction loops, unconditional Thinking ON, a new orchestration state machine, automatic PLAN coercion, and adding Z3/DSPy/GEPA before an unmet constraint is demonstrated. Existing validation and RunAuthority remain authoritative.

Evidence: command-module regression 46/46 pass; AI Core timeout/server regression 47/47 pass; syntax and diff checks pass. Formal E01 has not yet been rerun on this change. Before formal E01, rebuild only the affected Lord container, verify Source/image parity, then perform one fixed-source E01 run and collect candidate, Sandbox, independent review and delivery evidence.


## 2026-12-12 Planner requirement-ID runtime binding

The formal E01 terminal receipt showed that the Planner selection schema lost its immutable requirement IDs before validation because the Command Gate received a runtime-control-suffixed user wire string and attempted to recover the inventory by parsing that string. This made a valid delivery binding appear as `unknown_original_requirement` and prevented Run issuance.

Adopted: the development-selection route now passes the runtime-generated immutable IDs as an explicit `developmentRequirementIds` option from the Command Module through AI Core to the Command Gate. The Gate validates that this option is restricted to the personal DeepSeek Planner, local development-selection envelope, unique `rN` IDs, and then supplies the IDs directly to the existing response schema. The wire user payload remains data and is never reparsed after runtime control data is appended. This is a common planner/graph contract fix, not a fixed delivery value or ID bypass; semantic requirement ownership remains model-selected and all existing validators, graph construction, acceptance, Sandbox, reviewer and delivery gates remain authoritative.

Verification: Docker command-module, command-gate and AI Core regression 124/124 PASS; syntax and diff checks pass. The combined server test had one environment-only failure because the container's `/app/server/gates.js` expects `/app/compose.yaml` while the mounted project is `/workspace/debug-ai`; the product regression was rerun without that path-bound test and passed. The affected image must be rebuilt and Source/image parity verified before one new formal E01 UUID attempt. The failed UUID is retained and will not be replayed.


## 2026-12-12 Planner delivery placeholder boundary

The fixed-source formal E01 `e6f8a0c2-3d45-4b67-8f90-1a2b3c4d5e6f` completed its initial DeepSeek selection and the one existing correction, but both returned the validator placeholder `unknown_original_requirement` for a semantic CANDIDATE_ONLY delivery. No Run ID, candidate, Sandbox job, Reviewer or delivery was issued. The live schema contained the immutable `r0..r11` enum; the observed failure is therefore retained as a local-model structured-output limitation, not converted into PASS.

Adopted common correction: preserve the model-selected delivery mode, and only resolve a diagnostic placeholder to a requirement ID when the original immutable inventory contains exactly one explicit matching delivery boundary (candidate-only requires a candidate plus an explicit no-apply boundary; apply-required requires an explicit apply boundary). Existing IDs remain authoritative; fabricated IDs, ambiguous boundaries and real unknowns still fail closed. No mode, acceptance row, graph task, authorization or verification requirement is invented or removed.

Verification: command-module regression 46/46 PASS after the fallback. The new regression proves the semantic mode is preserved and the unique original boundary is bound mechanically. The failed UUID is terminal and will not be replayed. A new fixed-source/image formal E01 is required to measure whether the common correction reaches candidate generation; candidate, isolated Sandbox, independent Reviewer and API delivery remain unaccepted.


## 2026-12-12 Planner machine-binding removal after E01 recheck

The fixed E01 `f8a0c2d4-5e67-4890-a1b2-c3d4e5f6a7b8` (DeepSeek task 92476; one bounded correction task 93836) terminated as `PLANNING_FAILED_OR_UNCERTAIN` with `delivery.unknown_original_requirement`, before Run issuance. The non-inference wire fixture confirmed the personal development-selection request sent `response_format.type=json_object` with the full nested schema and `delivery.requirement_id.enum=["","r0",...,"r11"]`, `enable_thinking=false`, and the runtime inventory in the user payload. The pinned backend was llama.cpp `0.5.0-dev`, commit `bd4f514db`; its Gate forwards the body unchanged to the model. The saved terminal diagnostics therefore establish a model machine-binding failure, not a missing request inventory or a permission blocker.

Adopted: retain `delivery.mode` as the only model-owned delivery decision. The generated selection schema now exposes `delivery.requirement_id` as the runtime-owned empty string; after semantic validation, the existing normalizer binds the unique explicit original boundary for CANDIDATE_ONLY/APPLY_REQUIRED. Legacy saved selections with a valid `rN` ID remain accepted, and diagnostic placeholders are accepted only under the existing exact unique-boundary predicate. Ambiguous, contradictory, scope-mismatched or fabricated boundaries still fail closed. No apply authority, acceptance condition, graph edge, Sandbox gate or independent review is changed.

Rejected: automatic mode coercion, binding every candidate to a fixed row, deleting delivery validation, changing model/timeout/output budget, replaying the terminal UUID, or adding a new scheduler. This is the common planner/graph responsibility split required by the existing design.

Verification: Docker Command Module/Gate regression `95/95 PASS`, including the empty-ID mechanical-binding positive case, legacy-ID compatibility, placeholder positive case and fail-closed paths; Source/image rebuild completed and health remained PASS. This change does not establish formal E01 success; the next authorized UUID must measure candidate generation and then continue to Sandbox, independent Reviewer and API delivery. Rollback is a normal revert of this source/test/design delta; no persisted Run state was rewritten.


## 2026-12-12 Planner capability-boundary correction after E01 semantic failure

The minimal fixed-source E01 `a7c9e1b3-2d45-4f67-8a90-1b2c3d4e5f60` passed delivery-ID normalization but its saved candidate selected twelve `review/local_reviewer` tasks with no candidate task, then stopped at `PERSONAL_DEVELOPMENT_EXECUTION_ROUTE_UNSUPPORTED`. The response was structurally valid and preserved all twelve original rows; this was a semantic capability-selection error, not a permission or Schema rejection. No Run, candidate, Sandbox, Reviewer or delivery was issued.

Adopted: strengthen only the existing development-selection phase protocol with a compact capability boundary: requested file creation/modification maps to `candidate`, existing inspection to `source`, diagnosis/design/planning retain their semantic roles, and `review` is only independent evaluation; runtime creates verification/reviewer tasks after a candidate. Related requirements must be grouped into the smallest production task set rather than one review task per requirement. The model still owns meaning and capability choice; the runtime does not rewrite a bad graph into PLAN.

Rejected: converting every review task into a candidate, synthesizing a candidate from paths, deleting invalid semantic output, adding a new scheduler, increasing output limits, or replaying the terminal UUID. The existing graph validator and fail-closed execution route remain authoritative.

Verification: Docker Command Module/Gate regression `96/96 PASS`; prompt regression asserts the capability boundary and anti-overpartition rule; Source/image rebuild and health API remain valid. Real-model effect is unmeasured until one new UUID attempt; prior UUIDs remain terminal. Rollback is a normal revert of this source/test/design delta.


## 2026-12-12 graph candidate repair context boundary

The latest fixed-source E01 candidate run c9e1b3d5-7f90-4a2c-8e1b-3d5f7a9c2e14 reached candidate generation and produced candidate patch_9dca9253ae73dcf9ebd8e68f (hash 9dca9253ae73dcf9ebd8e68fb78474597da15e1298ffc136a0991692dfb14906). Syntax checks passed, but the focused test failed six cases because the generated test referenced assert without importing node:assert/strict. The candidate remained unapplied and the Sandbox evidence was retained as FINAL_INVALID.

The existing bounded graph correction then failed before model dispatch with LOCAL_CHAT_CONTEXT_INSUFFICIENT: input tokens 9773 exceeded the fixed 8192 context after the full upstream catalog was appended to the repair payload. This was a common repair-input duplication defect, not evidence that the candidate or requirement was unresolved.

Adopted minimal correction: for basic development graph repair (requireDiagnosis=false, not reviewer-only), retain the immutable patch packet, caller evidence, rejected candidate and exact failed checks, but omit the duplicated upstream evidence and tool catalog from the model input. Compound planning and diagnostic/reviewer repairs continue to include their reviewed upstream evidence. Persisted evidence, candidate binding, Sandbox isolation, correction limit, independent review and delivery gates are unchanged.

Rejected: increasing context/output limits, replaying the formal UUID, weakening Sandbox or test imports, applying the rejected candidate, or adding a new recovery controller. Verification: Docker focused Graph/Command regression 135/135 PASS before the subsequent explicit-path fix, syntax check PASS, and git diff --check PASS. A fixed-source/image rebuild and one future bounded correction are required to measure real-model effect; the formal run remains historical and unaccepted.

## 2026-12-12 explicit candidate-path boundary

The new fixed-source formal E01 d1f3a5c7-9e2b-4d6f-8a1c-3e5b7d9f2a04 reached the existing development graph, and its Planner selected a candidate task with only scripts/lord-e01-cli.cjs even though the immutable original request explicitly declared scripts/lord-e01-cli.cjs and server/tests/lord-e01-cli.test.cjs. The Patch Engineer correctly produced operations for both requested outputs, and the unchanged safety validator correctly stopped the Run with GRAPH_CANDIDATE_SCOPE_INVALID before candidate persistence. No Sandbox, Reviewer or apply effect was issued.

Adopted common fix: the existing graph runtime now derives effective candidate paths as the union of the validated Planner task paths and all explicitly declared paths from the structured original request. The union is used for the pinned source packet, candidate prompt, operation scope, precondition hashes and candidate snapshot. It does not invent paths for unstructured requests, broaden permissions, change acceptance IDs, or rewrite the model graph meaning; the original request remains authoritative and all path safety checks, candidate-only approval, Sandbox, independent review and delivery gates remain active.

Rejected: dropping the requested test operation, weakening GRAPH_CANDIDATE_SCOPE_INVALID, accepting arbitrary model paths, mechanically fabricating a candidate, replaying the terminal UUID, or adding another controller. Verification: Docker syntax and focused personal graph/command/work-graph regression 111/111 PASS; the host Source now contains the same change and must be rebuilt before the next fixed-source run. This change does not establish E01 completion.


## 2026-12-12 candidate test execution boundary

The terminal E01 Run run_mxkrzh4m_80d75eef3f reached candidate verification. Both syntax checks passed, while the functional test failed because the generated test invoked a non-materialized tmpdir/extensionless path (`/sandbox-jobs/.../tmp/lord-e01-cli`) instead of the selected `scripts/lord-e01-cli.cjs`. The bounded correction returned the same candidate and the existing PATCH_CANDIDATE_NO_DELTA guard correctly prevented re-registration.

Adopted common correction: the development candidate contract now states the Sandbox materialization boundary for tests of new files and requires tests to resolve the exact selected repository-relative target or a path derived from the test location. It also requires explicit nonzero-status assertions. This is guidance only; Sandbox, candidate integrity, independent review and delivery gates remain authoritative. No candidate was applied and the terminal Run was not replayed.

Verification: terminal evidence preserved the exact failing command and sidecar+landlock+seccomp boundary; focused Source/image regression remains required after rebuild. Rollback is a normal revert of this source/test/design delta.

## 2026-12-12 candidate Node execution boundary

The terminal E01 Run run_mxku838n_4b0c740bfb resolved the prior repository-path issue but its functional Sandbox check failed with EACCES: the generated test passed the candidate `.cjs` path directly to execFileSync. Candidate materialization preserves file content and does not grant executable mode, so a shebang is not sufficient.

Adopted common correction: new-file tests must invoke Node scripts through process.execPath with the resolved repository-relative path, while retaining the existing isolated Sandbox and nonzero-status assertions. The candidate/apply/review gates remain unchanged; no candidate was applied and the terminal Run was not replayed.

## 2026-12-12 graph repair minimal evidence projection after E01 context exhaustion

The fixed formal E01 run_mxkvbv2n_9957d464b1 reached candidate verification. The candidate remained invalid because its newly generated test invoked the materialized .cjs file directly, producing the recorded Sandbox EACCES failure. The bounded Patch Engineer correction then consumed 592,968 ms, returned OUTPUT_LIMIT after 6,528 prompt tokens and 1,632 completion tokens, and the next correction was rejected by the model gate with 422 LOCAL_CHAT_CONTEXT_INSUFFICIENT. No candidate was applied; Sandbox, independent Reviewer and delivery remained unqualified.

Adopted common correction: basic development-graph repair now sends a minimal packet projection containing only the packet digest, immutable repository revision, selected/prohibited paths and requirement contract input/fields. It also uses a graph-repair evidence projection that preserves evidence IDs, candidate IDs/hashes, operation paths/content within bounded prompt excerpts, exact check status/command/exit/timing/binding fields and bounded output digests/excerpts, while omitting duplicate catalogs, full candidate metadata and oversized streams. The immutable packet and registered runtime evidence remain authoritative for validation; this projection changes only model-facing prompt bytes. Compound diagnosis/reviewer repairs retain their reviewed evidence path.

Rejected: increasing the model context or output limit, replaying the terminal UUID, dropping failure evidence, rewriting the candidate mechanically, granting executable permissions in Sandbox, or weakening candidate/Sandbox/Reviewer/delivery gates. Verification: Docker runtime-packets regression 12/12 PASS; combined Docker focused Graph/Command/Work Graph/Planner regression 171/171 PASS; Source/image parity hashes match for server/workflow.js, server/control/runtime-packets.js, the affected test and this delta; health API 200. A new fixed-source formal E01 is required to measure the prompt reduction. Prior terminal Run state and candidate remain unchanged.


## 2026-12-12 candidate module-format and test-oracle boundary

The next fixed formal E01 run_mxkwoih9_795bdda1cf confirmed the minimal repair projection effect: the Patch Engineer completed in 343,959 ms with 6,117 prompt tokens, 762 completion tokens and no context refusal. The generated candidate fixed the prior direct-execution EACCES pattern by using process.execPath, but its .cjs test used import.meta and fileURLToPath, causing a deterministic syntax failure before the unit test. The candidate remained unapplied and the independent Reviewer/delivery stages were not eligible.

Adopted common correction: both initial development candidate generation and graph repair now state the file-module boundary explicitly: .cjs tests must use CommonJS require and __dirname, never import.meta or ESM syntax. The candidate prompt also prohibits inventing additional input restrictions or test assertions beyond the immutable original requirement. Existing candidate scope, materialization, syntax, Sandbox, independent review, approval and delivery gates remain authoritative.

Rejected: converting the candidate test extension, changing Sandbox module semantics, mechanically rewriting model output, weakening syntax checks, or accepting a syntactically invalid candidate. Verification: Docker focused regression remains required after the image rebuild; the terminal Run and candidate are retained as evidence and are not replayed. A new fixed-source E01 is needed to measure this boundary; no existing Run state was rewritten.

## 2026-12-12 — Candidate Node execution boundary is mechanically preflighted

Observation: the fixed E01 run `run_mxkxbzpr_5e6becb897` reached real isolated verification, but the generated `.cjs` test directly spawned `scripts/lord-e01-cli.cjs`; candidate materialization intentionally preserves content and does not grant executable mode, so the exact candidate failed with `EACCES`. The existing correction call returned an unchanged candidate after the expensive Sandbox run.

Decision: extend the existing `isolatedOperations` preflight, shared by candidate generation and Sandbox preparation, to detect direct child-process launches from changed Node test files when a Node-script target is present. It raises the correctable `PATCH_CANDIDATE_NODE_EXECUTION_BOUNDARY` code; the existing Correction loop remains the only repair path. The validator accepts `process.execPath` as the executable and does not modify candidate content, relax sandbox permissions, or add a new state machine.

Traceability: preserves the Docker-only Node boundary, candidate-only/no-apply policy, exact candidate binding, and existing correction budget. Evidence: focused `server/tests/sandbox-candidate-verification.test.cjs` regression, followed by the existing focused suite and one new fixed-source E01 Run. Unknown until the new Run: whether the model produces a corrected candidate and reaches Reviewer/API delivery.




## 2026-12-12 — Bounded mechanical repair for new-file Node test launchers

Observation: the fixed E01 run run_mxky81fj_9dba8c7cd2 generated a direct execFileSync(script, args) launcher. The common preflight correctly stopped it before Sandbox with PATCH_CANDIDATE_NODE_EXECUTION_BOUNDARY, but the same-run MiMo correction consumed 387,878 ms and returned no usable candidate; the graph ended BLOCKED before Reviewer/API. The saved candidate and original requirement were retained.

Decision: use the existing PatchService/candidate-preparation boundary for one deterministic, meaning-preserving repair. When, and only when, a selected new Node script is created in the same candidate and a selected new .test/.spec.(c|m)?js file binds that target through __dirname plus a literal path, the bounded call parser rewrites execFileSync(script, args, options) to execFileSync(process.execPath, [script, ...args], options). It preserves the target, arguments, options and test oracle. Ambiguous aliases, existing executable targets, dynamic paths, other launch forms and semantic defects are not rewritten and remain for local AI correction. The existing candidate hash, requirement binding, isolated materialization, Sandbox, independent Reviewer and no-apply gates remain authoritative; the repair is recorded as candidate_mechanical_repair evidence.

Asset assessment: the existing TypeScript7LspClient remains the source-navigation/LSP asset. Docker TypeScript 7.0.2 exposes no legacy compiler AST API, and no new dependency was added. The limited parser is therefore intentionally narrower than a general AST/codemod and fails closed for ambiguous forms; node --check, existing LSP/tool contracts, candidate integrity and Sandbox remain in the verification chain. No ESLint/jscodeshift/framework/scheduler was added.

Verification: edited Source Docker regression 30/30 PASS; rebuilt Lord image and exact /app versus /workspace hashes match for the new helper, PatchService and workflow; combined Docker regression 201/201 PASS; health 200; saved E01 candidate reprocessed without model inference to a new candidate identity and passed isolated preflight after normalization. This is not formal E01 acceptance: the fixed Run remains BLOCKED with no Reviewer/API delivery, and no candidate was applied. Rollback is a normal revert of this source/test/design delta; no terminal Run state was rewritten.

## 2026-12-12 — Fixed static-analysis equipment is connected to candidate diagnosis

Observation: the saved E01 candidate was reprocessed without model inference through the existing PatchService. The bounded Node launcher repair produced candidate `patch_d1542bf65bb861506e2d3247` from `patch_450329e2386f1ff04b7901e0`, and both candidate syntax checks passed in the isolated Sandbox. The functional test still failed because the generated error-path assertions did not catch the nonzero `execFileSync` exception. This failure remains real evidence and was not converted to PASS.

Decision: add fixed, read-only static-analysis equipment to the existing Tool runtime and existing role/Skill admission. ESLint 10.17.0, ast-grep 0.51.4, Pyright 1.1.414 and the official Ruff 0.17.7 binary are pinned in `package.json`, `package-lock.json` and the Docker image. The adapter runs without a shell, limits paths/output/time, binds pre/post Source hashes, records findings and never edits the repository. It resolves binaries from the fixed image tool root while keeping the diagnostic cwd and selected paths bound to the admitted Repo. Existing TypeScript7 LSP, DebugMCP/DAP and candidate mechanical repair remain in place; no second orchestrator or arbitrary execution path was added.

Connection: `static.analysis` is admitted by the existing read-only Tool runtime and the Code Scout, Patch Engineer and Local Reviewer contracts, with existing Skill risk admission. The same runtime is available to initial inspection, candidate diagnosis and bounded repair context; it does not apply patches and does not replace Sandbox, holdout, independent review or delivery gates.

Verification: Docker focused regression 33/33 PASS and combined Planner/Graph/Sandbox/static-analysis regression 204/204 PASS. Actual Tool smoke through the admitted runtime: ESLint FINDINGS/exit 1, ast-grep PASS/exit 0, Ruff FINDINGS/exit 1, Pyright PASS/exit 0; all four were read-only with unchanged Source hashes. The saved E01 candidate's actual Sandbox result remains syntax PASS (2/2) and functional FAIL (exit 1, 3 positive and 3 error assertions failing). Formal E01 acceptance, independent Reviewer and API delivery remain UNKNOWN/not accepted.

Rejected: prompt-only instructions, arbitrary shell execution, unpinned package installation, direct mutation by analyzers, weakening nonzero-status assertions, or treating static-analysis findings as semantic correctness. Rollback is a normal revert of this source/image/design delta; existing Run state and candidate identities are unchanged.

## 2026-12-13 — Planner output-limit root correction: semantic selection only

Observation: fixed-source formal request 6b7c8d9e-0f10-4a2b-8c3d-4e5f6a7b8c90 ended before Run creation with COMMAND_GATE_INCOMPLETE_RESPONSE / OUTPUT_LIMIT. Recorded DeepSeek4B telemetry was prompt 2,198 tokens and completion exactly 2,048 tokens; no candidate, Sandbox, Reviewer or API result existed. Replaying that UUID is prohibited.

Root cause: the Planner schema still required redundant machine-owned task keys, string dependency IDs, string requirement IDs and repeated path arrays in addition to semantic task meaning. Under the fixed model budget, the model could consume the complete output allowance before returning valid selection. This was not an authorization or evidence gap.

Adopted common correction: development-selection responses now accept compact positional tasks containing capability, semantic task text, earlier task indexes and original requirement indexes; optional paths remain available only for non-candidate reads. Candidate paths are derived from immutable request scope. Runtime retains legacy saved-plan compatibility, derives stable task IDs and graph paths, validates scope/dependencies/requirements, and still creates Sandbox/Reviewer/delivery obligations mechanically. Six-stage judgment, every original requirement, verification strings, unknowns, disposition, delivery mode and fail-closed validation remain. Fixed Master Prompt and phase protocol explicitly separate semantic judgment from mechanical graph construction.

Rejected: increasing output limits or timeout, model replacement, dropping acceptance rows, accepting truncated JSON, replaying the terminal UUID, or mechanically guessing semantic tasks. Verification before formal rerun: Docker Command Module/Sandbox regression is 79 tests with 0 failures after compatibility fixes; focused broader regression and image parity remain required. Formal E01 acceptance remains UNKNOWN until a new fixed-source UUID reaches candidate, isolated Sandbox, independent Reviewer and API delivery. Rollback is a normal revert of this source/test/design delta; no durable Run state was rewritten.

## 2026-12-13+�u���T Common candidate input de-duplication and configured-glob boundary

Observed evidence from formal E01 attempt 8e0f1a2b-3c4d-4e5f-9a6b-7c8d9e0f1a2b is retained and the terminal Run is not replayed. MiMo 9B received 6,010 prompt tokens, spent about 336.24 seconds in prefill, generated about 1,691 tokens at approximately 6.4 tokens/second, and was canceled at the fixed 600-second boundary with HTTP 503 UPSTREAM_UNAVAILABLE. This is a capacity/input-shape failure, not evidence that the candidate or requirement was unresolved.

The common source was confirmed in the generated graph and initial evidence: one identical verification clause was concatenated once per acceptance row into candidate, verification and review tasks; configured commands such as tests/*.test.cjs were also parsed as the pseudo-paths .test.cjs and .test.mjs, causing unnecessary source reads and tool evidence. The graph had to retain the three acceptance IDs and their separate requirement text, but did not need repeated identical machine-owned verification text.

Adopted correction: Work Graph task verification is now a stable-unique join of the bound catalog clauses. The initial configured-test path extractor rejects glob suffix fragments while retaining concrete explicit paths and ordinary caller files. This is common to development candidate generation, correction and subsequent verification; it is not E01-only. No model, timeout, output ceiling, resource limit, authorization gate, evidence policy or acceptance condition was widened. A regression test covers shared verification clauses and glob commands.

Verification: host bind-mounted Source was tested inside Docker (57 focused tests, 0 failures before image rebuild); the affected debug-ai and sandbox-runner images were rebuilt and the implementation must be rechecked against their exact hashes. Formal E01 acceptance remains UNKNOWN until a new fixed-source UUID reaches candidate, isolated Sandbox, independent Reviewer and API delivery. Rollback is a normal revert of this delta; terminal Run state is untouched.


## 2026-12-13 — Public ast-grep rewrite connected to candidate-only repair

The previous launcher-boundary repair used a bounded parser at the existing PatchService/Sandbox boundary. The latest implementation now uses the pinned ast-grep CLI for the actual structural rewrite, still only on isolated candidate operation content. It recognizes only a unique launcher call in a newly created Node test whose script binding resolves through a literal __dirname-relative path to a newly created selected Node script. Supported forms are no-argument, identifier-argument, and literal-array-argument calls. The rewrite changes only the executable boundary to process.execPath and preserves the target, arguments, test oracle and candidate operation scope.

The adapter writes candidate content to a mode-0600 temporary file inside the Docker runtime, performs a JSON match-count check, requires exactly one AST match, applies ast-grep with --update-all to that temporary file, reads the transformed content, and removes the temporary file. The owning repository is never written, symlinks are not followed, shell/plugins/configuration are not enabled, and ambiguous/dynamic/multiple matches fail closed. The existing candidate hash, requirement binding, candidate-only approval, Sandbox materialization, independent Reviewer and delivery gates remain authoritative.

This adopts the useful SWE-agent/Aider principle of separating model meaning from deterministic edit/diagnostic/verification operations without adding a second agent, scheduler, shell executor or external provider. The existing mechanical repair remains the shared path; ast-grep is the narrowly missing structural transformation asset. Static ast-grep analysis remains read-only in the admitted Tool runtime; this rewrite is candidate-local and produces the existing candidate operation evidence.

Verification: Docker focused regression 36/36 PASS, including an assertion that the recorded repair mechanism is ast-grep-rewrite, plus existing Sandbox, candidate integrity, recovery projection and static-analysis tests. The fixed E01 remains terminal and unaccepted: no candidate, Sandbox, independent Reviewer or API delivery was produced for UUID 9f1a2b3c-4d5e-4f6a-8b7c-9d0e1f2a3b4c; it is not replayed. A new small fixed-source E01 is still required to measure real model generation and then continue to Sandbox, independent review and API delivery. This delta does not widen output limits, timeouts, permissions, model selection or acceptance conditions.


## 2026-12-13 — Mechanical new-file target boundary

The terminal fixed-source Run run_mxl486dl_086683c028 supplied the required root-cause evidence for the next common correction. The Patch Engineer completed two MiMo 9B calls (4,837/120 and 4,969/190 prompt/completion tokens; about 255.44/17.04 seconds and 266.37/24.11 seconds prefill/decode), but the first response was PATCH_CANDIDATE_INSUFFICIENT_EVIDENCE for intentionally absent new files and the correction returned PATCH_CANDIDATE_BLOCKED. RunAuthority correctly preserved a candidate-free terminal state; no Sandbox, Reviewer or API result was fabricated or replayed.

The common correction is a machine-owned target contract in the existing Development Plan packet projection. When selected source excerpts explicitly contain exists:false, the projection supplies selected, create, replace and unknown paths plus the operation rule (create for absent paths, replace for existing paths, delete only when explicitly authorized). The immutable packet, requirement text, source revision, candidate-only permissions and downstream validators remain authoritative; this is information supply, not model-output rewriting or evidence fabrication. Existing-file repair projections are unchanged.

Verification: Docker image rebuilt from the canonical checkout; runtime-packets.js and its test have identical Host/image SHA-256 0b0db08057633666336dcea074f38589a8ddbf292d50c56e0fd517fd891905fa and 70603d6d81eaf5ddead388217789c79634cd9c7bb3510fcffe55542549714bdf; health returned HTTP 200. The image-bound focused suite passed 88/88 with 0 failures, including packet, graph correction, Recovery, Sandbox, static-analysis and ast-grep tests. Formal E01 acceptance remains UNKNOWN until a new fixed-source Run produces a candidate and reaches isolated Sandbox, independent Reviewer and API delivery.


## 2026-12-13 — Common candidate edit strategy connected
## 2026-12-13 — Common candidate edit strategy connected

The integrated completion design item A/C2 is now implemented as a shared, machine-owned edit-format boundary rather than a prompt-only rule.

- server/control/candidate-edit-strategy.js derives FULL_FILE_CONTENT for pinned absent targets and ANCHORED_REPLACEMENT for pinned existing targets. It normalizes only safe, read-only candidate operations: an absent-target write becomes create; an existing-target write becomes a unique minimal replace when the pinned source permits it. Ambiguous cases remain the existing canonical operation and are still subject to PatchService/Sandbox gates.
- runtime-packets.graphTargetContract exposes the derived strategy in the model-facing projection while the immutable packet, revision, preconditions, permissions and acceptance requirements remain authoritative.
- invocation-compiler, ai-core, role modules, workflow direct/recovery calls, and the existing Model Step/Work Item adapter carry the same strategy. PatchService and both existing candidate-preflight paths apply the deterministic normalization; no new orchestrator, scheduler, model or authority was added.
- Docker image was rebuilt from the bind-mounted Source and debug-ai was recreated. The fixed model containers were not restarted. Image-bound tests passed: candidate strategy/Packet/Sandbox/Recovery 48/48; Model Step/Work Graph 62/62.

Formal E01 remains UNKNOWN/BLOCKED: run_mxl51ctj_06c57064e6 ended without a candidate after the first MiMo 9B call hit OUTPUT_LIMIT (5072 prompt, 2048 completion, 579322 ms); the same-Run recovery completed its bounded call (4792 prompt, 208 completion, 290635 ms) but no candidate/Sandbox/Reviewer/API receipt exists. This run was not replayed.

The broad startup-recovery suite was not used as a PASS signal; its current container invocation has unrelated REPO_NOT_ALLOWLISTED fixture failures.
## 2026-12-13 — Candidate artifact accumulation and capability-gap handoff design

### Decision

The review identified a real common limitation: individual candidate receipts are persisted, but the final graph projection selected the first verification receipt and had no machine-owned accumulation status for disjoint candidate results, stale source revisions, path conflicts or partial work. The correction extends the existing Work Graph/RunAuthority evidence path; it does not add an orchestrator, scheduler, database or second state machine.

The new design has two layers:

1. Candidate artifact accumulation is a deterministic projection over existing persisted PatchService candidates. It binds every artifact to the same repository and pinned source revision, rejects stale revisions, rejects overlapping paths, preserves duplicate receipts as reuse, and reports READY/PARTIAL/STALE/CONFLICT. A READY projection is evidence of a compatible artifact set, not permission to apply or completion. Materializing a multi-artifact candidate remains a separate required step; the existing single-candidate Sandbox and approval gates are not bypassed.
2. The graph finalizer uses the last observed verification receipt in a correction chain, records the accumulation projection, and requires a single READY artifact for the existing formal candidate gate. This prevents an obsolete first receipt from being published after a later correction and makes partial/conflict states explicit for scoped recovery.

### Adopted and rejected alternatives

- Adopted: deterministic accumulation over RunAuthority/PatchService records, because source identity, operation paths and candidate hashes are machine facts.
- Rejected: merging overlapping operations by textual heuristics, because that could alter semantics or preconditions.
- Rejected: silently combining multiple candidates into a new applied artifact, because a combined requirement packet, source preconditions, Sandbox verification and independent review must be re-bound first.
- Rejected: accepting PARTIAL/STALE/CONFLICT as completion, or replaying model generation to repair a receipt-only problem.
- Existing candidate-only, Sandbox isolation, independent review, explicit approval, Docker boundary and completion gates remain unchanged.

### Traceability and rollback

This implements the existing completion-mapping C3/C4/D1 direction for saved candidate accumulation and scoped recovery. The source change is limited to server/control/candidate-artifact-accumulator.js, its focused test, and the graph final projection in server/workflow.js. Reverting this delta restores the prior behavior without rewriting any durable Run or candidate record. Unknown: a later real graph with multiple disjoint candidate tasks still requires runtime proof of aggregate materialization and one Sandbox receipt.

## 2026-12-13 — Capability-gap handoff connected to existing Work Item evidence requests

The review's concern that a specialist can be selected with a required capability unavailable in the current runtime is confirmed in the compiler: foundation/phase skills may remain selected while only a subset of role tools is admitted. Previously this was implicit and could make the model treat a missing capability as an ordinary evidence failure.

Adopted correction: capability-gap.js deterministically compares selected skill requirements with the current admitted tools, treating already implemented deterministic planning capabilities as available. invocation-compiler exposes the gap in the non-authoritative invocation metadata and system prompt. The model receives an explicit no-invention boundary and can return UNKNOWN/INSUFFICIENT_EVIDENCE or use the existing parent Work Item missing_evidence_requests contract. This does not grant a tool, change a role's allowlist, or create a second scheduler.

Rejected: silently dropping the skill, treating a missing capability as PASS, adding a new dynamic permission service, or letting model output self-authorize tools. The existing Work Item parent remains the only owner of supplemental evidence requests; tool risk, role contract, RunAuthority and safety gates are unchanged. Rollback is a normal revert of capability-gap.js, invocation compiler wiring and its focused test.


## 2026-12-13 — Individual candidate Work persistence and mechanical composition

The previous accumulator was evidence projection only. This delta adopts a real execution path for multiple candidate Work nodes without adding a second orchestrator: the existing Work Graph keeps each candidate task, PatchService persists each candidate against the same pinned repository revision, and a deterministic candidate_compose tool node loads those exact saved candidates. candidate-composer.js composes disjoint files and non-overlapping same-file replacements, rejects stale revision, create/delete, and overlapping edits, and creates one new aggregate PatchService candidate from the original source snapshot. The aggregate alone enters the existing isolated Sandbox verification and independent Reviewer chain; no candidate is applied or approved by composition.

Dependency results are supplied to later candidate Work prompts as existing graph dependency observations. The composition node is durable under the existing graph stage/RunAuthority receipt and reuses a saved composition after recovery. The final candidate gate verifies the aggregate receipt against the last correction receipt, while the completion mapping records the contributing candidate IDs and paths separately. Unsupported dependent edits that require a virtual uncommitted file remain blocked rather than pretending they were independently verified.

## 2026-12-13 — Capability-gap acquisition handoff

A missing capability is now represented with an explicit handoff contract, not only a prompt warning. compileInvocation calculates availability after Skill-Tool admission, emits the existing Work Item missing_evidence_requests continuation mechanism, and states that the parent Work validates and executes only admitted read-only requests before resuming the same child Work. No Tool permission or mutation authority is granted by the gap report. The existing role-work-item evidence validator remains the sole request admission path.


## 2026-12-13 — Multi-Work composition contract completed

The first runtime integration fixture exposed two real contract defects that unit tests could not see. The composition node received Work Graph dependency records, whose candidate result is under \`observation.result\`, not at the record root; and the aggregate candidate had only composition evidence, while the existing Reviewer requires an \`isolated_candidate_change\` record bound to the exact aggregate identity. Both were corrected in the shared Workflow path.

The saved planner acceptance repair was also extended from a single candidate assumption to multiple candidate Works. It binds each catalog row to a deterministic candidate task, propagates the union to composition, verification and downstream review, and fails closed when any row has no candidate anchor. Task meaning, dependencies, source revision, candidate-only permission and apply approval remain unchanged.

Verification: the Docker bind-mounted integration fixture passed 1/1. It generated and persisted two independent PatchService candidates, mechanically composed them into one aggregate, executed the aggregate in the existing isolated Sandbox, passed the existing independent Reviewer evidence binding, produced READY accumulation for both source artifacts, and left the repository unchanged. The focused acceptance/capability/composer/graph suite passed 60/60; the previously rebuilt image suite remains 138/138 before this final Workflow fix and requires one final rebuild/readback.

This is a common Work Graph correction, not an E01-specific bypass. No model run was replayed, no terminal Run was changed, and no aggregate was applied automatically. Real-model multi-Work performance and capability-acquisition continuation remain UNKNOWN until a new fixed-source run exercises them.


## 2026-12-13 — Final parity and verification readback for Multi-Work delta

The final Source includes the dependency-observation fix, aggregate Reviewer evidence binding, multi-candidate acceptance repair, the integration fixture, and the current control-plane count fixture. Docker build succeeds using the pinned native build stage; the runtime image contains the compiled native addon, pinned dependencies, and the test tree required by the canonical check path, but no host compiler.

The pre-final rebuild observation recorded 2,052/2,064 with legacy failures. That observation is superseded by the fixed-image verification in the next section; it is retained only as historical diagnostic evidence and is not a current qualification result.

The final Docker rebuild must read back /app and /workspace hashes, health, and a representative historical Run record. No model Run was restarted or changed. Formal E01, real-model multi-Work performance, and real capability-acquisition continuation remain UNKNOWN.


## 2026-12-13 — Fixed-image tool resolution and complete regression readback

The fixed Docker image now copies the repository `tests/` tree because the canonical `npm run check` path reads those tests. This is a runtime qualification correction only: it adds no service, authority, scheduler, host installation or test bypass. The candidate mechanical-repair adapter resolves the pinned ast-grep binary first from the explicit `DEBUGAI_AST_GREP_BIN` override, then the image-owned `/app/node_modules/.bin/ast-grep`; if neither exists it fails closed without dispatch. The diagnostic working tree remains the admitted `/workspace/debug-ai` source, so source and tool image are intentionally distinct but fixed and reproducible.

The change preserves candidate identity binding, PatchService candidate-only semantics, Sandbox isolation, independent review, approval separation, RunAuthority recovery, and the existing evidence projection. It does not treat the image check or regression suite as a real-model E01 result. Reverting the Docker `COPY tests` line and the image-tool lookup restores the prior behavior; no durable Run or saved candidate is rewritten.

Verification after rebuilding `lord-dev-debug-ai`: ast-grep/Sandbox/static-analysis focused suite **34/34 PASS**; full bind-mounted Compose `npm test` **2,064 total / 2,063 PASS / 0 FAIL / 1 intentional skip**; `git diff --check` PASS. The single skip remains the existing TypeScript 7 native-LSP real gate and is not counted as a product PASS. Formal E01 candidate generation, isolated Sandbox delivery, independent Reviewer, product API delivery, real multi-Work model performance and real capability-acquisition continuation remain UNKNOWN and must not be inferred from these tests.
