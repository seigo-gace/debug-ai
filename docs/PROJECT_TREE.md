# Lord Project Tree (DebugAI compatibility paths)

`scripts/host-gitops-master-internal.sh` validates the canonical server-core Master
registry inside the existing runner; it is not an executor. The trusted Host
`scripts/host-gitops-register-master.sh` admits/disables/revokes private registry
entries with readback/audit and never deploys. `ops/tests/gitops-master-internal.test.cjs`
covers actual Bash/jq registry/receipt/lifecycle regression; shared real Host fixture
lives in `ops/tests/fixtures/gitops-delegation-fixture.cjs`.
`docs/MASTER_INTERNAL_PERSISTENT_DELEGATION.md` owns this additive design delta,
registration/mapping/lifecycle/compatibility and Runtime qualification contract.

`scripts/host-gitops-delegation.sh` is a sourced policy/receipt helper of the existing
Host GitOps runner, not an executor. `ops/tests/gitops-standing-delegation.test.cjs`
owns real Bash/jq authorization/receipt/replay regression.
`docs/GITOPS_STANDING_DELEGATION.md` records the explicit design delta, Host-only
trust contract, compatibility, revocation and live qualification gates.

`ops/tests/server-command-host-execution.test.cjs` executes the existing bounded
Host runner with real Bash/jq against temporary queues, checking terminal ID
correlation, mirror fallback and approval rejection. Verify CI owns this Host
toolchain gate; the production container does not acquire Host executor dependencies.
The existing oneshot refreshes authorized Docker group access with `sg docker`
and allows 40 minutes for the bounded deploy cycle. No socket permission change or
new service is introduced.

The existing `ops/systemd-user/debugai-server-command.path` watches Server Command
and GitOps request queues; its existing oneshot service runs their respective
bounded Bash runners. GitOps retains its exact-SHA Host approval contract.

This file is a responsibility map for development work. It is not an exhaustive generated file listing and does not replace architecture or current-state authority.

## Authority order

```text
README.md / Current #41
-> docs/LORD_DESIGN_V1_3.md
-> docs/LORD_DEVELOPMENT_PLAN_V1_3.md
-> docs/LORD_COMPLETION_MAPPING_V1_3.md
-> docs/PROJECT_TREE.md for responsibility/location lookup
-> task-specific source/tests and applicable retained architecture / qualification / MCP contracts
```

GitHub source, CI, shared AI Core runtime, live DebugAI Server state, and production state remain separate facts.

## Repository responsibility map

```text
.github/workflows/
  CI, exact-head Development Probe, Core Verify, public-readiness and targeted TGserver logging gates

server/
  production HTTP/runtime workflow, patch/verify services and runtime composition

server/control/
  RunAuthority, evidence/role/tool/skill policies, completion gates, Sandbox/DAP control and qualification logic

server/command-module/
  DeepSeek/Qwen command candidates and synthetic teaching; TeachingCoordinator is the sole durable owner of topic Work Items, cumulative authorized cost, checkpoints and explicit training-pipeline status without replacing RunAuthority or AI Core training ownership

server/adapters/
  external/internal service adapters including AI Core, TGserver and Evidence Search boundaries

server/tests/
  server/control/adapter/security/regression tests, including guarded GitOps host-executor policy contract and bounded automatic re-fix regression
  teaching-coordinator*.test.cjs covers legacy import, single writer, serial topics, safe retry, paid ambiguity, restart, cumulative budget, busy admission, distinct learning gates and malformed state
  role-contract-correctness.test.cjs covers malformed role fields, diagnosis Evidence binding,
  unsupported confirmation, UNKNOWN, shadow compatibility and held-out false-pass cases
  source-search-coverage.test.cjs covers bounded search negatives, receipt integrity and evidence rehydration
  dependency-map-local-candidates.test.cjs verifies Code Scout real read-only source candidates,
  source hashes, ambiguity, protected/symlink/escape bounds, truncation and directory-index holdouts
  patch-engineer-skill-effect-benchmark.test.cjs includes deterministic oracle false-pass and typed-field holdouts
  runtime-packets.test.cjs covers nested constraint/evidence immutability and input-alias isolation
  requirement-handoff.test.cjs covers actual workflow/candidate requirement binding, forbidden paths,
  stale references, insufficient input and re-fix retention; startup recovery also covers durable origin
  sandbox-snapshot-integrity.test.cjs covers LOCAL_FIXTURE_ONLY manifest/copy integrity,
  required omissions, unsupported links, changed bytes/modes and unconfigured construction

ops/tests/repository-snapshot-real-git.test.cjs
  explicit offline real-Git snapshot regression; separate from Git-command unit fixtures in the canonical Sandbox suite

orchestrator/
  platform-neutral canonical cores and durable primitives

tests/
  repository-level contracts and integration tests

mcp/
  guarded MCP transport and tests

bin/
  CLI and stdio entry points

scripts/
  build, audit and qualification scripts plus the bounded on-demand host GitOps executor

docs/
  design, Current state, qualification, MCP/handoff and compatibility evidence

legacy/pc-authority/
  preserved historical PC/Windows authority; not current live Server runtime

Dockerfile / compose.yaml
  container image, service residency, security and persistent-volume contract
```

## Guarded GitOps execution boundary

`server/control/gitops-request.js` owns the structured publish/deploy request queue inside the DebugAI source contract.

`scripts/host-gitops-runner.sh` is the bounded **on-demand** host executor for those requests. It uses the existing host `git`/`docker` command path only when explicitly invoked; it is not a resident Host Node/Python process and no DebugAI-specific systemd watcher/service is installed by this source.

Publish remains exact-current-HEAD, candidate-identity, file-scope and remote-readback gated. Deploy may start from a clean older server checkout, but only after exact remote/fetch target verification, a fast-forward ancestry check, and consumption of the exact request/SHA host approval file. This source contract does not itself authorize Production deployment.

## Current Sandbox verification path

```text
Core Verify
  -> build DebugAI image
  -> build existing sandbox-runner sidecar image
  -> Landlock + seccomp isolation gate
  -> DAP loopback-only gates
  -> existing managed Sandbox queue
  -> exact-source DebugAI package.test snapshot
  -> provenance-bound native/dependency provisioning
  -> exact-source-bound trusted SIGKILL supervisor only for crash-test descendants
  -> npm test inside sidecar+landlock+seccomp
  -> numeric Node test summary gate
  -> require tests>0 / pass=tests / fail=0 / skipped=0
```

At qualification head `71bc123112e07859dce5b7ae24afaff7eec86a4f` for implementation `d1ee3ffd175fc530afe8f38e782859d1d63c8e61`, Core Verify run `37403103007` produced `TESTS=464 / PASS=464 / FAIL=0 / SKIPPED=0` with `BACKEND=sidecar+landlock+seccomp`, `SIGNAL=EXACT_SOURCE_BOUND_CHILD_ONLY`, `SANDBOX_DOCKER_SOCKET=ABSENT`, real isolation PASS, strict socket deny PASS and DAP loopback-only PASS.

## Automatic re-fix execution boundary

`server/workflow.js` owns the bounded failed-retest recovery path. It reuses the existing canonical state machine rather than introducing a second orchestrator.

`server/tests/workflow-automatic-refix.test.cjs` locks four contracts: fresh failed retest can produce a new candidate but must return to explicit approval; fresh external hypothesis non-PASS escalates; retry-budget exhaustion escalates; and an explicitly approved replacement candidate can pass retest and reach Strict Completion `COMPLETE` in the same run.

Automatic re-fix is candidate-generation only. It does not own approval, apply, publish, deploy or shared Server-executor responsibilities.

## Mutation boundaries

- Source/document/CI work on the existing feature branch does not authorize live Server reflection.
- Merge, Deploy/recreate/restart, Secret/provider/model/profile changes and persistent-state deletion remain separate approval boundaries.
- Never create a second orchestrator, Sandbox service or runtime merely to make verification pass.
- Do not install Host Node/Python or a DebugAI-specific resident host service merely to execute Guarded GitOps.
- Test deletion, skip relaxation, fake PASS and security-policy relaxation are prohibited fixes.

## Historical bounded control surface extension — 2026-10-07

`server/http.js` exposes Server Command request/status through the existing `server/control/server-command-request.js` service. `server/main.js` passes its existing instance; no second service is constructed. `bin/debugai.js` forwards structured control JSON to HTTP, and `mcp/server.mjs` delegates the four appended control tools to that CLI. Existing GitOps routes, service, Host runners, systemd units and queues are reused unchanged. Regression coverage remains in the existing MCP, Server Command and GitOps test files; the historical pre-server audit required the then thirteen-tool surface and forbade approve/apply tools. The current Lord surface retains these thirteen plus debugai_develop; see README and the current MCP implementation.

## Candidate preapproval verification

`server/control/sandbox-verification.js` owns baseline collection and candidate-aware
lint/typecheck/test/build collection through the canonical adapter. `server/workflow.js`
invokes and persists this evidence before initial/refix candidates wait for approval.
`server/tests/sandbox-candidate-verification.test.cjs` covers identity/source/false-PASS
negatives and actual Workflow ownership. The existing `sandbox-queue-selftest.js`
`verify-candidates` mode qualifies real Sidecar candidate syntax/runtime failure and
independent boundary holdouts in Core Verify. Design/limitations belong to
`CODEGEN_SANDBOX_SNAPSHOT_DESIGN_DELTA.md` §15.

- `server/adapters/external-review-quota.js` — Host-owned FREE evidence validation and atomic rolling quota reservations for the existing external reviewer.
- `scripts/external-review-volume-probe.cjs` — offline container-recreation persistence probe used by the existing Runtime Volume CI.

## Actions Artifact evidence intake

- `scripts/actions-artifact-evidence.cjs`: on-demand CLI; existing private registry, RuntimeEvidence retention and ZERO producer.
- `server/control/actions-artifact-github.js`: authenticated bounded Host gh GET adapter.
- `server/control/actions-artifact-zip.js`: memory-only restricted ZIP/path/size/CRC gate.
- `server/control/actions-artifact-evidence.js`: metadata/provenance/masking/EVI registration and retained-ID localEvidence handoff.
- `server/tests/actions-artifact-evidence.test.cjs`: hostile archive, provenance, masking, retention and existing Diagnoser input regressions.

Design: Unified Plan §15/15.1; real slice and separate pending production gate: TGserver ZERO Development Evidence §7.

Product boundary (2026-10-11): obsolete generic `scripts/chatgpt-bounded-server-read.cjs` and its client suite are removed. Existing `.github/workflows/chatgpt-live-api-verify.yml` / target now retain only DebugAI's own admitted development reflection. Runtime request/runner/helper compatibility stays tested in `server/tests/host-read-runtime-bundle.test.cjs`. Existing MCP remains unchanged until a working real diagnosis/repair loop qualifies.

G3 uses the existing `server/control/role-output-validator.js` criterion evaluator,
`progress-controller.js` qualified state and `tool-loop.js` durable observations.
`server/tests/g3-role-semantic-progress.test.cjs` covers six-role semantic holdouts,
workflow and real source/tool integration; `server/tests/fixtures/g3-process-child.cjs`
uses native RunAuthority records across three independent processes, with shared
role cases in `g3-semantic-cases.cjs`. Same evaluator exposes bounded completion
rejection reasons; workflow routes them through existing RuntimeEvidence/TGserver
without retaining rejected output. Prefix/restart and diagnostic tests use the
same G3 suite. The same evaluator restores omitted final markers only from all
independently qualified checkpoint obligations; the original final gate still
runs. Design authority: Durable Design §26.20–§26.22.

## Personal development R7/R2 — DQ mapping (2026-12-09)

Authority: existing integrated design §2.2, §3.2–3.4 and implementation plan §2.1–2.5; C2/A3/R7/R2, C3/D3 continuation, E1/E2/E3 verification. No new acceptance or role.

- R7: `scripts/review-saved-e03.cjs` reuses the saved E03 candidate and independent receipts; `server/control/local-reviewer-benchmark.js` binds benchmark input and run identity; `server/control/role-work-item/adapters/local-reviewer-work-item-adapter.js` owns scoped model review, source/receipt separation and durable claim synthesis. Existing `role-output-validator.js` and Tool Runtime own evidence validity. Regression: `server/tests/local-reviewer-benchmark.test.cjs`, `server/tests/role-work-item-continuation.test.cjs`. The existing benchmark now registers deterministic receipts in the product evidence kind and fresh recognized source/receipt work enters the existing scoped path without a redundant unscoped model narration. This keeps source trace judgments model-owned. Independent real-model semantics, direct API/GitHub, real repository review and completion still require R7 acceptance; old E03 candidate evidence is not an R7 pass.
- R2: `server/control/role-work-item/adapters/code-scout-work-item-adapter.js` owns exact uncommitted evidence ranges and durable findings/synthesis. `server/adapters/chat-model-gate.js` admits the AI Core response-header timeout diagnostic; `server/workflow.js` owns failure state and existing recovery admission, not a second retry controller. Existing `server/control/run-observation-context.js` retains observed upstream failure attribution; `server/tests/run-observation-read.test.cjs`, `server/tests/g3-blocked-recovery-guard.test.cjs` and `server/tests/role-work-item-continuation.test.cjs` cover observation/recovery/continuation. AI Core PR12 `runtime/model_gate.py` owns timeout phase classification, `tests/test_model_gate.py` its transport/lease regression. Existing tool runtime owns source.read/search/symbol/dependency access. Smaller active ranges do not truncate original evidence or grant a recovery. The newly distinguished header-wait timeout is a subtype of the old 503; it uses the same one-time recovery pin and all original checks, never a second authorization. R2 requires actual source investigation, dependency/contract/impact and result retrieval; runtime proof remains pending.
- Current and plan retain acceptance/evidence status. CI and checkpoint persistence are not role completion. No new registry, resource change or timeout extension.

- R7 actual d2a72d0 terminal REVIEW_SOURCE_SCOPE_FACT_UNSUPPORTED: existing source-only scope now selects the existing reviewer work-item grammar's semantic claim subset via `workflow.js` → `role-modules/index.js` → `ai-core.js` → `command-model-gate.js`. Runtime receipt FACT remains available outside that scope; PASS/FAIL/UNKNOWN and model-authored trace decisions remain unchanged. `command-model-gate.test.cjs` and `role-work-item-continuation.test.cjs` verify the same scope; independent real-model judgment is still required.

- R2 actual d2a72d0 gen16 BLOCKED after three pages: source.search receipt 29,419 bytes, including 20,120 bytes coverage metadata for 433 paths; four actual source.read records already present. `tool-loop.js` now lets exact explicit-symbol source acquisition use its existing tool budget independently of prompt window fullness; `code-scout-work-item-adapter.js` prioritizes actual source and projects locator coverage for semantic investigation, preserving all hits, full durable raw receipts and exact digests. Explicit coverage investigations and old checkpoint bindings retain original view; no permission, source scope or retry-budget expansion. Targeted continuation and read-only tool-loop regressions; actual speed/semantic completion remains to be qualified.

- R7 f8743cf actual model ended PASS but remained semantically invalid: A count contradiction and fabricated FACT claims about input execution from invariants/gates. The existing receipt observation adapter now reuses the registered invariant and derived gate results in the same checkpoint as actual check records, so the model no longer separately narrates those mechanical observations. Source and overall semantic verdict remain model-owned. Regression in existing continuation suite; static semantic correctness and live acceptance remain unproved.

## Personal Development v1.1 capability mapping (2026-12-09)
Adopted Notion v1.1 / [Current #41](https://github.com/seigo-gace/debug-ai/issues/41#issuecomment-7537033645) supersedes the historical sequential qualification order. `server/personal-development-api.js` exposes the four responsibility groups and seven capability contracts through the existing capabilities endpoint, with existing role aliases and approval boundaries unchanged. `server/chat/develop-lane.js` dispatches a validated read-only design/planning graph for an explicit output-only request; actual evidence, synthesis and independent review determine completion. Combined tasks retain the existing Workflow/graph dispatch. W1 R2/R4 reuse read-only tool runtime/LSP/KB/authority search; W2 R6/R3/R5 reuse existing candidate/diagnosis/Sandbox; W3 R1/R7 reuse Command Module and independent review. No new runtime owner or role process. `server/tests/personal-development-api.test.cjs` covers discovery, exact request binding, output-only design/planning, compatibility, and non-dispatch. Actual capability acceptance still requires model results, independent evaluation and direct use.

### v1.1 output-only design/plan completion alignment (2026-12-09)
C1/B2/A1/C4/E2: explicit design/planning request → Command Module chooses necessary read-only work graph → R2/R4 real evidence → existing Command Module actual deliverable synthesis → R7 independent review → `completion-gate.js` read-only deliverable predicate → durable graph receipt. `work-graph.js` validates exact dependencies and excludes mutation/test tasks; `durable-workflow-input.js` binds to original explicit request; `personal-development-api.js` exposes completion only from durable receipt. Existing apply completion and legacy graphs unchanged. R1/E01/E12 and actual API/MCP results still require semantic qualification; CI does not satisfy acceptance.

- D3/R2: `server/control/tool-loop.js` factors repeated projection metadata only in the personal direct Scout model input; source bytes, range, hash, evidence IDs and canonical stored records are unchanged. R6/C4: candidate generation receives admitted caller-source records; failed isolated candidates receive actual failing stack/caller source from existing `initialInvestigationEvidence`, preserving the original pinned tree and test oracle. B2/R3/R5/R6: explicit `{capability:"debug",task,paths}` under `diagnoser` delegates to existing diagnosis plus scoped patch continuation, distinct from legacy diagnosis-only; approval unchanged. CI and real qualification remain separate.
