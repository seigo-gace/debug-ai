# DebugAI Future Code Generation Reliability Design Delta

Status: DESIGN BASELINE + BOUNDED RUNTIME IMPLEMENTATION DELTA; remaining codegen gates remain design-only
Target project: debugAI
Applies to: future code-generation and code-repair reliability work
Baseline preserved: `docs/DURABLE-CONTINUATION-DESIGN.md`
Current-state authority remains: `docs/CURRENT_STATE.md`

## 1. Purpose

Increase the reliability of generated or repaired code by reducing wrong implementation, incomplete cross-file changes, unsupported claims, false PASS, and premature completion decisions.

This delta does not replace the existing DebugAI architecture, six-role workflow, `RunAuthority`, evidence model, approval boundary, Local Reviewer, External Review, Strict Completion, durable continuation, or existing deterministic verification. It extends the current Patch Engineer / verification path with code-generation-specific planning and verification gates.

## 2. Responsibility boundary

DebugAI owns:
- selecting task-relevant repository context and verified reusable candidates;
- producing an evidence-bound change plan;
- generating candidate-only code changes;
- verifying candidate scope, compile/type/lint/test effects, semantic diff, regression strength, and evidence sufficiency;
- routing failed verification evidence back into bounded repair;
- refusing PASS/COMPLETE when evidence is insufficient or stale.

DebugAI does not own:
- creating or curating ModuleCatalog assets;
- registering or validating G-ACE KB corpus records;
- silently modifying Catalog / KB source;
- turning retrieved reusable code into trusted code without target-specific verification;
- bypassing Master approval for mutation;
- weakening existing tests, security controls, or Strict Completion to obtain PASS.

ModuleCatalog is a read-only reuse-candidate source for this design. G-ACE KB is a read-only search/retrieval source for this design.

## 3. Required processing flow

```text
Request / failure / target repository
  -> Requirement + intent extraction
  -> Repository scope / dependency / contract context selection
  -> Catalog / KB reusable candidate lookup when relevant
  -> Change-plan + required-edit closure
  -> Patch Engineer candidate generation
  -> Candidate structural / semantic diff gate
  -> Compile / type / lint feedback
  -> Targeted tests
  -> Adjacent / full-relevant regression expansion
  -> Test-strength / false-pass gate
  -> Evidence sufficiency + hypothesis falsification
  -> bounded repair with evidence delta only
  -> fresh-context Local Reviewer
  -> existing External Final Review when required
  -> existing Strict Completion Gate
```

No stage may treat generated code, a green command, or a reviewer opinion by itself as proof of completion.

## 4. Inputs

Required or conditionally required inputs:
- immutable Master request / accepted task contract;
- current repository revision and allowed scope;
- relevant repository rules and local/path-specific instructions;
- failure evidence when debugging;
- symbol/reference/dependency information;
- existing tests and verification commands;
- existing DebugAI evidence, invariant, history, runtime-trace, and source-verification surfaces;
- verified reusable candidate metadata from ModuleCatalog / G-ACE KB when available;
- current runtime/source identity when runtime behavior is part of the claim.

Missing required inputs remain explicit gaps. They are not reconstructed from model confidence.

## 5. Outputs

The future code-generation path should produce bounded, durable artifacts rather than free-form confidence:
- `RequirementEnvelope`: explicit requested behavior, preserved constraints, forbidden changes, acceptance conditions;
- `ContextEnvelope`: selected files/symbols/contracts/dependencies and why each is relevant;
- `ReuseCandidateSet`: retrieved candidate assets plus provenance, compatibility status, and rejection reason when not reused;
- `ChangePlan`: required edits, companion edits, dependency closure, verification impact;
- existing patch candidate contract;
- `VerificationEvidence`: compile/type/lint/test/runtime observations with exact source binding;
- `SemanticDiffAssessment`: requested change coverage, out-of-scope edits, contract removals/weakening;
- `RegressionAssessment`: selected regression targets, generated-test status, test-strength evidence;
- `EvidenceDelta`: what new evidence justifies another repair attempt;
- existing reviewer and Strict Completion outputs.

These artifacts may be implemented using existing packet/core providers rather than model-callable tools when that better preserves responsibility boundaries.

## 6. Existing-function classification

| Capability | Classification | Design decision |
| --- | --- | --- |
| Failure Scope Reduction | IMPROVE / INTEGRATE | Reuse Code Scout, targeted regression strategy, cross-file dependency trace, and current scope/revision gates. Do not create a second scope authority. |
| Source / Runtime Correlation | ALREADY EXISTS + IMPROVE | Current revision/runtime mismatch and source verification already fail closed. Extend codegen claims to require exact source/runtime binding only when runtime behavior is asserted. |
| Hypothesis Falsification | ALREADY EXISTS | Existing falsifiable hypothesis contract remains authoritative. Codegen repair uses it; no duplicate falsification engine. |
| Evidence Sufficiency Assessment | ALREADY EXISTS + IMPROVE | Existing Researcher/Diagnoser/evidence rules already preserve insufficiency. Add a codegen-specific gate before repair/review transitions. |
| Fresh-context Review | ALREADY EXISTS | Local Reviewer remains the fresh-context reviewer. Do not add another equivalent reviewer role. |
| Overclaim / False-completion Review | ALREADY EXISTS + IMPROVE | Existing External Final Review and Strict Completion remain final owners. Feed codegen-specific evidence and false-pass findings into them. |
| No-progress Evidence Delta Control | ALREADY EXISTS + IMPROVE | Reuse ProgressController/no-progress and durable state. A repair retry requires new evidence, changed hypothesis, changed candidate, or changed verification condition. |
| Context-aware Code Generation | NEW INTEGRATION REQUIRED | Reuse Catalog `contextAwareContractCodegen` and repository-map/symbol context. Connect it to Patch Engineer candidate generation; do not create a second code generator. |
| Compile-feedback Repair | NEW INTEGRATION REQUIRED | Reuse Catalog `compileFeedbackRepair`; feed deterministic compiler/type/lint failures back into bounded repair. |
| Semantic Diff Review | NEW INTEGRATION REQUIRED | Reuse Catalog `semanticDiffReview`; enforce requested-scope coverage, required-edit closure, and contract-preservation before approval/review. |
| Regression Test Generation | NEW INTEGRATION REQUIRED | Reuse `failureToTestTranslator` + `regressionTestGenerator` + `targetedRegressionStrategy`. Generated tests remain candidates until build/reliable-pass/strength gates pass. |
| False-pass Detection | NEW INTEGRATION / EXTENSION REQUIRED | Reuse Catalog `falsePassDetector`; add stronger checks for skip/deletion/assertion weakening/expectation drift/overmock/error swallowing and, where justified, mutation/coverage feedback. |

## 7. Reuse decision

The existing ModuleCatalog Code Repair & Verification Skill Pack is the primary reuse source for code-generation-specific additions. The known reusable functions include repository pattern reuse, cross-file dependency tracing, multi-file planning, synchronized patchset generation, context-aware contract codegen, compile-feedback repair, semantic diff review, test-impact selection, failure-to-test translation, regression-test generation, targeted regression strategy, test-failure interpretation, and false-pass detection.

These assets are not automatically trusted in DebugAI merely because they exist in Catalog. DebugAI must verify:
- exact asset/version identity;
- interface compatibility;
- target-language/repository applicability;
- current source binding;
- target-specific tests;
- no weakening of approval/security/evidence boundaries.

If a thin adapter is sufficient, prefer it over reimplementation.

## 8. Evidence and research separation

Observed or source-verified DebugAI behavior, deterministic local tests, Catalog asset tests, and target repository/runtime tests are implementation evidence.

External papers and agent designs are design evidence only. They may justify experiments or architecture choices but cannot prove the future DebugAI implementation works.

Relevant research directions retained as design evidence include repository maps, dependency-aware repository planning, iterative repository retrieval, graph-based localization, specification/intent extraction, build/reliable-pass/coverage filtering for generated tests, coverage-guided test generation, mutation-testing feedback, and benchmark/test-soundness warnings.

Any claimed improvement must be measured on DebugAI itself after implementation.

## 9. Failure and rollback behavior

A failed generation/repair attempt returns to the earliest invalid stage supported by evidence:
- missing/contradictory requirement -> requirement/intent stage;
- missing dependency/companion edit -> context/change-plan stage;
- compiler/type/lint failure -> compile-feedback repair;
- targeted regression failure -> diagnosis/change-plan repair;
- false-pass/test weakness -> test-generation/test-strength stage;
- semantic scope violation -> change-plan/candidate generation;
- insufficient evidence -> Researcher/evidence acquisition;
- reviewer rejection -> evidence-bound repair;
- unchanged failure with no evidence delta -> BLOCKED/NO_PROGRESS, not blind retry.

Existing durable continuation and candidate identity rules must preserve recoverability. No new state machine is authorized.

## 10. False PASS prevention

A code-generation result cannot be promoted based on any single signal such as:
- code was generated;
- code compiles;
- one targeted test passed;
- CI is green;
- Local Reviewer returned PASS;
- a reusable asset was previously verified elsewhere.

Minimum completion evidence for a code-changing task must be derived from the task and can include:
- required-edit closure;
- semantic diff within scope;
- compile/type/lint success where applicable;
- targeted regression success;
- adjacent/full-relevant tests when impact requires them;
- false-pass/test-strength checks;
- exact source identity;
- runtime verification when the claim is runtime-specific;
- evidence sufficiency;
- fresh-context review;
- existing Strict Completion requirements.

Verified(A) + Verified(B) does not imply Verified(A+B). Reused assets must be reverified after composition/adaptation in the target repository.

## 11. Acceptance tests for future implementation

The design is considered implemented only after at least these evidence classes exist:

1. **Deterministic unit/contract tests** for every integrated codegen gate.
2. **Cross-file repair fixtures** proving required companion edits are not omitted.
3. **Negative semantic-diff fixtures** proving out-of-scope edits and contract weakening are blocked.
4. **Compile-feedback loop tests** proving a real compiler/type/lint failure is localized, repaired, and rechecked.
5. **Regression-generation tests** proving generated tests fail before the fix and pass after the fix where applicable.
6. **False-pass tests** proving skip/deletion/assertion weakening/expectation drift/overmock/error swallowing are rejected.
7. **Source/runtime mismatch tests** proving stale runtime evidence cannot qualify a new source revision.
8. **No-progress tests** proving unchanged evidence/candidate/failure cannot consume infinite repair loops.
9. **Fresh-context review tests** proving the reviewer does not receive hidden producer reasoning or an authority shortcut.
10. **Strict Completion regressions** proving missing evidence remains BLOCKED/UNKNOWN.
11. **Real repository E2E** on multiple repository-change shapes, including multi-file and implicit-contract changes.
12. **Same-model A/B** comparing current DebugAI baseline vs reliability gates under the same task/model/settings.

## 12. Comparison metrics

Compare baseline and future path using the same task set and model/runtime conditions.

Primary reliability metrics:
- valid patch rate;
- required-edit recall / omitted companion edits;
- out-of-scope edit rate;
- compile/type/lint failure rate;
- targeted and relevant regression pass rate;
- false-pass escape rate;
- unsupported/overclaim rate;
- completion false-positive rate;
- successful repair after first failed candidate;
- no-progress loop rate.

Cost/latency metrics:
- model calls;
- tool calls;
- prompt/completion tokens;
- cache reuse;
- wall time;
- verification time;
- external search/reviewer calls;
- repeated work avoided by durable reuse.

Adoption rule: a gate that materially increases cost without measurable reliability benefit must remain conditional, be simplified, or be rejected. Reliability improvement must not be purchased by weakening existing evidence, security, approval, or completion gates.

## 13. Integration point in the current architecture

The current guarded DebugAI workflow remains authoritative. This delta inserts code-generation reliability work primarily around the existing Patch Engineer and deterministic verification boundary:

```text
... Diagnoser
  -> External Hypothesis Review
  -> codegen context + reuse + change-plan gates   [new integration]
  -> Patch Engineer candidate                     [existing owner]
  -> semantic diff + compile/type/lint             [new integration]
  -> targeted/adjacent/full-relevant regression    [new integration]
  -> false-pass / test-strength gate               [new integration]
  -> existing Master approval / apply boundary
  -> existing deterministic retest + invariants
  -> existing Local Reviewer
  -> existing External Final Review
  -> existing Strict Completion
```

The exact placement of pre-approval compile/test execution must preserve the current sandbox/candidate-only safety model. If candidate code cannot be safely executed pre-approval under the existing sandbox contract, those checks must remain read-only/static until the approved apply/verification phase. This design does not grant new mutation authority.

## 14. Current implementation status

As of this design delta creation:
- current DebugAI already contains the evidence, falsification, durable/no-progress, fresh-review, source-verification, approval, and Strict Completion foundations described above;
- the future Catalog code-repair Skill Pack has local deterministic/small-repository evidence but is not connected to the current DebugAI AI Core/runtime;
- same-model/same-temperature real DebugAI A/B for these future codegen skills is NOT_EXECUTED;
- Catalog/KB retrieval-to-DebugAI target adaptation remains a future integration boundary;
- this file authorizes no implementation, merge, deploy, production change, Catalog mutation, or KB mutation.

## 12. 2026-12-13 Stage 2 asset-reuse runtime integration

### Adopted change

The existing Researcher route now has a dedicated 'asset-reuse-research' contract. It does not create a catalog, state owner, or mutation route. It makes the existing sequence explicit and selectable: 'knowledge.search' discovers candidates; 'authority.github.read' retrieves a fixed public repository/ref/path original; existing 'source.verify' verifies identity, version and literal source; the result remains evidence for the same owning Work. The parent Work still decides adaptation/reuse and downstream Patch/Sandbox/review gates remain authoritative.

### Rationale and rejected alternatives

- Accepted: a thin researcher Skill/procedure plus existing Tool Loop and evidence registration. This is the smallest connection that satisfies the selected capability without duplicating ModuleCatalog, TGserver, RunAuthority, or an orchestrator.
- Rejected: treating a search hit, duplicate parent projection, registration, or model assertion as an adopted asset; this would violate source authority and target verification.
- Rejected: importing a complete external SDK or adding a new asset database/state machine; ownership and persistence already belong to TGserver, existing evidence context, Work Item and RunAuthority.

### Traceability and safety

- Design requirements: §2 responsibility separation, §3 Catalog/KB lookup, §4 verified inputs, §5 ReuseCandidateSet, §7 exact identity/compatibility verification, §9 durable retry boundary and §10 false-PASS prevention.
- Source: 'server/control/skill-registry.js', 'server/control/role-contracts.js', 'server/control/invocation-compiler.js', 'server/control/skill-procedures.js'; existing 'read-only-tool-runtime.js', TGserver adapter and public GitHub source adapter remain the execution owners.
- Ownership impact: Researcher selects and verifies evidence only; parent Work owns reuse/adaptation; Patch Engineer remains candidate-only; Sandbox, Reviewer, Strict Completion and apply approval are unchanged.
- Security: only already-admitted read-only tools are exposed; public source retrieval remains fixed-revision, public-repository, bounded, redacted and hash checked. No dependency change, file write, patch apply, publish, deploy or secret access was added.

### Measured evidence and limits

- Focused contract/selection tests: 19/19 PASS, including researcher-only selection, fixed skill immutability and rejected cross-role selection.
- Runtime integration test: 1/1 PASS for knowledge discovery → pinned canonical GitHub source → automatic source verification → same Work final Researcher result; the test uses a deterministic public-source adapter fixture.
- This is a source/runtime contract qualification, not a real physical-model or formal E01 acceptance. Real-model asset selection, actual adaptation into a generated code candidate, downstream Sandbox/independent Reviewer/API delivery, and direct-vs-reuse time/token improvement remain UNKNOWN.

### Rollback and next gate

- Rollback is limited to removing the new Researcher skill/procedure, role selection entry and focused test; the existing tools and evidence path remain unchanged. The next single task is a bounded real-model Researcher run using a saved ModuleCatalog/G-ACE KB candidate, then verify actual evidence use before attempting candidate generation. Do not replay a closed E01 or claim asset adoption from this Source test alone.


## 2026-12-13 — Public implementation partial replacement: asset discovery boundary

The public-implementation comparison keeps the existing RunAuthority, Work Graph, evidence receipts, Docker execution boundary, and approval gates as the product authority. The selected partial replacement is the useful provider-side portion of the public methods: llama.cpp native JSON Schema/Grammar remains the bounded output mechanism; Aider/SWE-agent-style deterministic repository localization and ast-grep candidate-local rewriting remain on the existing Tool/PatchService path. Qwen-Agent and smolagents tool loops, Vercel AI SDK transport, and LLGuidance orchestration were rejected for direct import because they would create a second tool/state/evidence owner or add an unverified provider dependency.

The concrete source change is `server/chat/develop-lane.js` plus the existing `scopedDevelopmentRequest` contract. Natural-language asset/knowledge/reuse requests without caller-supplied candidate paths are converted to a compact read-only semantic selection with `paths: []`; the original request remains the durable raw request. Candidate generation is still fail-closed when no concrete path exists. This prevents the small planner from regenerating acceptance catalog text and graph IDs while preserving all original requirements for the runtime-owned catalog and review chain.

Verification: Docker focused Planner/graph/profile/asset regression `72/72 PASS`; Docker syntax and asset-scope boundary `PASS`; the prior real Run `d8e3f9a6-4b71-4c20-9d53-6e7f8a9b0c14` remains terminal and unchanged with `PERSONAL_WORK_GRAPH_ACCEPTANCE_CATALOG_INVALID` before execution. A new real model measurement is required after the fixed image is rebuilt. Real asset retrieval, pinned-source verification, downstream Work continuation, quality, latency and product completion remain UNKNOWN until that run reaches tool evidence and independent evaluation.


## 2026-12-13 — Qwen-Agent function-call boundary and empty-discovery fallback

The public adoption decision is narrowed to a provider-message boundary only. `server/adapters/native-tool-call-compat.js` reuses the Qwen-Agent/OpenAI function-call conversion principle to normalize native `tool_calls` and Qwen-Agent-style `function_call` records into the existing `tool_requests` envelope. `command-model-gate.js` supplies the existing typed Researcher acquisition schema as native tool definitions; `ai-core.js` and `tool-loop.js` pass this only through the read-only local Researcher acquisition route. No Qwen-Agent SDK, Python runtime, agent loop, message store, executor, or second state/evidence owner was added.

The fixed-source Run `run_mxlnbzzl_0bdd99ff75` proved the boundary and actual Tool dispatch: Qwen3.8-4B, first model call 105,356 ms (3,416 prompt / 104 completion tokens), native `knowledge.search` succeeded in 70 ms, and the second model call returned `UNKNOWN/INSUFFICIENT_EVIDENCE` because the internal search had no candidate. This is a valid negative result, not asset adoption or product completion. `assetReuseFallbackRequests` now invokes existing read-only `authority.search` once after an empty `knowledge.search`, without repeating the same query.

Verification after the connection change: Docker focused suite 77/77 PASS, including the pinned-source asset-reuse fixture, native-call adapter, planner/graph/profile regressions, and empty-discovery fallback. Real asset quality, exact upstream reuse, code-generation adaptation, Sandbox, independent review, API delivery, and formal Lord completion remain UNKNOWN.

## 2026-12-13 — Individual-role language boundary

The Japanese interface remains an instruction-role concern only. Personal specialist invocations (Code Scout, Causal Scout, Researcher, Diagnoser, Patch Engineer and Local Reviewer) now receive the shared `INDIVIDUAL_ROLE_LANGUAGE=ENGLISH` contract through `server/control/invocation-compiler.js`; their internal work records, artifacts and evaluations remain English, while exact user literals, repository paths, identifiers and source text are preserved verbatim. No translation model, Japanese prompt expansion, or additional inference round was introduced. This is a scope and efficiency constraint, not a new product capability or acceptance result.


## 13. 2026-12-13 Code Scout initial-wire capacity correction

The protected real Code Scout Run run_mxlp80yi_e8e3c94c03 was allowed to reach a durable terminal BLOCKED state without replay. The first local admission measured context_tokens=8192, input_tokens=10121, requested_max_tokens=2048, effective_max_tokens=0; this was an English specialist request and was not a Japanese-language issue. Existing same-Run recovery then succeeded without replaying Tool effects: one invocation used prompt_tokens=4006, completion_tokens=423, and the following synthesis used prompt_tokens=4151 with cache_hit_tokens=1717, cache_miss_tokens=2434, and completion_tokens=176. The final failure was separate: ROLE_SEMANTIC_INVALID:code_scout:ROLE_FIELD_INVALID:unknowns, followed by the existing no-changed-condition retry guard; saved page progress and receipts remain preserved, but no final Code Scout artifact is claimed.

The minimal common correction is in server/workflow.js: the existing codeScoutEvidencePromptView now applies the existing bounded Evidence Projection to machine-owned initial inventory and locator records (initial_test_inventory, initial_stack_location, initial_candidate_caller_coverage, initial_named_source_fallback) on the first wire. Canonical records, evidence IDs, hashes, source pages and required reread authority remain durable and unchanged. Source records still use the existing revision/hash-checked projection. Docker verification: focused projection tests 4/4 PASS, npm run check PASS, full workspace regression 2071 total / 2070 PASS / 0 FAIL / 1 intentional skip. The next real specialist run must measure the reduced first wire before any formal capability acceptance; no new model run was started in this correction.


## 14. 2026-12-13 llama.cpp Grammar compatibility correction

The existing Code Scout output contract was checked against llama.cpp issues #30749 and #27580. The prior non-blank pattern used the regex shorthand \S, which can be copied into invalid GBNF, and llama.cpp may silently drop minLength/maxLength when a string also has pattern. The adopted provider schema now omits pattern and retains minLength/maxLength, while the existing post-decode role validator remains authoritative for non-blank semantics. This is the selected first correction because it avoids both pattern-related failure modes without adding a provider dependency. No response coercion, evidence deletion, retry, or new state owner was added.

This is a provider-boundary safety correction only; it does not claim that the current deployed llama-server has converted and exercised the exact Grammar. The existing container has llama-server but no test-gbnf-validator binary, and direct unauthenticated backend probing was not used. Focused Docker command-model-gate verification passed 48/48 and canonical Docker syntax check passed. The subsequent full regression was not a clean qualification: the existing container environment produced REPO_NOT_ALLOWLISTED and Compose/DevLog environment-gated failures, so no full-regression PASS is claimed for this change. The protected real Run was not restarted or replayed. A future fixed-source run must separately measure actual provider Grammar acceptance, specialist quality, token usage and latency before formal acceptance.

References: https://github.com/ggml-org/llama.cpp/issues/30749, https://github.com/ggml-org/llama.cpp/issues/27580, https://github.com/ggml-org/llama.cpp/blob/master/grammars/README.md. LLGuidance remains deferred because the current failure is addressed at the existing provider boundary and no compatibility or measured benefit has been established.

## 15. 2026-12-13 Code Scout initial Context budget projection

DeepSeek① and Gemini② independently identify the same operational bottleneck: the first Code Scout wire can exceed the qualified 8,192-token runtime before the model can use its existing source tools. The adopted correction extends the existing `codeScoutEvidencePromptView` rather than adding a planner, graph, state owner or summarizer. `codeScoutEvidenceBudgetedPromptView` keeps every registered evidence record, parent ID, digest and reread authority, and shortens only already projectable excerpts when a conservative `context_tokens - output_tokens` estimate would otherwise be exceeded. If the estimate still cannot fit, all records are preserved and the normal source-read/recovery path remains authoritative.

The estimate is explicitly non-authoritative: three UTF-8 bytes per token is used only for deterministic pre-packing. The existing provider-side `inputTokenShadow` remains the exact, non-blocking measurement path and is not changed into an approval gate. Runtime evidence records the budget metrics so the next fixed-source specialist run can compare actual input tokens, completion, timing and quality against the protected 10,121-token first-wire baseline.

Docker verification on the current worktree: Code Scout projection/budget focused suite 6/6 PASS, command-model-gate 48/48 PASS, input-token-shadow 10/10 PASS, and `npm run check` PASS. No protected Run was restarted or replayed; actual provider token count, real specialist quality and formal capability acceptance remain pending.

The Gemini recommendation for a new Agentless/LocAgent-style orchestration layer is not adopted as a duplicate architecture. Existing bounded dependency inventory, AST/LSP/Tool Loop, Evidence Projection, RunAuthority and recovery are retained; only the missing initial budget application is added.


## 16. 2026-12-13 Native Tool duplicate-representation correction

The bounded real asset-reuse run `run_mxlth4r3_12b2f2c9d1` reached the existing Researcher acquisition boundary but ended `BLOCKED` after three bounded same-condition recovery attempts with `NATIVE_TOOL_CALL_COUNT_INVALID`. The saved evidence shows the first attempt waited behind the shared Qwen38 slot and the subsequent attempts failed at the provider-message boundary; no asset was adopted and no repository mutation occurred.

The adopted correction is limited to `server/adapters/native-tool-call-compat.js`: semantically identical native calls exposed simultaneously through provider `tool_calls`, `function_call`, or content blocks are deduplicated by normalized function name and arguments before the existing maximum-call check. Distinct tool names or arguments remain distinct and still fail closed when they exceed the configured bound. Tool allowlists, argument parsing, the existing typed acquisition envelope, Tool Loop, evidence registration, RunAuthority and read-only permissions are unchanged.

This applies the useful message-normalization portion of Qwen-Agent/OpenAI-compatible function calling without importing an SDK, adding an executor, or creating another state owner. The correction does not select the first of distinct calls, coerce malformed arguments, or turn a provider response into evidence.

Verification: Docker `server/tests/native-tool-call-compat.test.cjs` is 6/6 PASS, including duplicate provider representations and distinct-call count rejection; syntax and `git diff --check` pass. The real Run remains terminal and is not replayed. A new fixed-source real run is required to prove that the corrected boundary reaches `authority.github.read`/`source.verify`; actual asset adaptation into code generation, Sandbox, independent Reviewer, API delivery and formal completion remain UNKNOWN.

Rollback is limited to removing the semantic deduplication and its two focused regression cases. The next gate is a single new bounded Researcher run after the fixed Source/image is aligned; no formal E01 replay is authorized by this delta.


## 17. 2026-12-13 — Same-Run asset fallback after output-limit recovery

The fixed-source real Researcher Run `run_mxluw8we_55c35ed758` reached a terminal `READ_ONLY_INSUFFICIENT_EVIDENCE` without mutation. Its first model call hit `OUTPUT_LIMIT` after 3,694 prompt / 2,048 completion tokens. The bounded recovery changed only thinking to false and successfully executed the admitted native `knowledge.search`; the durable receipt `TRE_a7bf510492c42c2f44637420` and effect record `ea6ea9978cffe21d1131c8ad46efa58248d02edfec220f474e66e6ed78d4f193` prove the Tool call, but the internal result was empty. No public asset was adopted.

The remaining connection defect was that the workflow returned immediately after this successful recovery call, so the existing deterministic `assetReuseFallbackRequests` path did not get a continuation opportunity. The minimal correction is in `server/workflow.js`: after a recovered empty `knowledge.search`, reuse the returned Tool Loop continuation state and invoke the same existing loop once more. The loop's machine-owned fallback can then issue the already-admitted `authority.search` request without repeating `knowledge.search`, creating a second orchestrator, or changing the immutable task/Run binding. If no empty discovery is observed, the recovered result is returned unchanged.

Docker verification after the correction: asset-reuse and native-tool focused tests are 8/8 PASS; syntax and `git diff --check` are clean. The closed Run is not replayed. A new bounded real-model Researcher run is required to prove the fallback reaches a candidate and then `authority.github.read`/`source.verify`; until that occurs, asset adoption, code-generation adaptation, Sandbox, independent review, API delivery and formal completion remain UNKNOWN.

Design decision: accepted because it repairs a missing connection in the existing Tool Loop and preserves RunAuthority, durable receipts, evidence authority, Docker boundaries and read-only permissions. Rejected: unconditional authority search, repeating the internal search, widening the asset skill's authority, or treating an empty search as a valid asset.


## 18. 2026-12-13 — Asset-reuse recovery Skill admission correction

The fixed-source Run `run_mxlwgvbm_92dab3225f` proved that the previous workflow fallback connection was still not enough: the durable native `knowledge.search` receipt was present, but no `authority.search` request was admitted. The saved invocation used a runtime-fixed asset-reuse Skill set whose `allowed_tools` did not include the existing authoritative discovery Tool, so `assetReuseFallbackRequests` correctly returned no request rather than bypassing Skill admission. This was an admission-contract gap, not evidence that the external source was absent.

The minimal correction is `server/control/skill-registry.js`: `asset-reuse-research.allowed_tools` now includes the already role-admitted, read-only `authority.search`. The required capabilities, risk ceiling, role scope, source verification, public GitHub read, evidence registration, and fallback policy are unchanged. The existing fixed invocation test remains compatible when `authority.search` is not present in the caller's available Tools; the real recovery route can use it only when the runtime already exposes it.

The preceding workflow continuation correction remains in place. Together, the two corrections make the existing path deterministic: output-limit recovery → native `knowledge.search` → empty-result fallback `authority.search` once → candidate-dependent `authority.github.read` → `source.verify`. An empty or rejected external result remains `INSUFFICIENT_EVIDENCE`; it is never promoted to an asset.

Verification: Docker control-plane and asset-reuse tests are 16/16 PASS; Node syntax is clean. The Run above is terminal and not replayed. A new fixed-image real run is required to prove the newly admitted fallback, then exact-source retrieval and verification. Code generation, Sandbox, independent review, API delivery and formal completion remain UNKNOWN.


## 19. 2026-12-13 — Explicit fixed-source fallback real-run result

The final fixed-source real Researcher Run run_mxlxdcc4_eceb690436 used the latest Skill admission and explicit-source fallback. It reached terminal READ_ONLY_INSUFFICIENT_EVIDENCE. The durable native knowledge.search receipt TRE_a7bf510492c42c2f44637420 was preserved with an empty result. The subsequent bounded path produced four TOOL_EXECUTION_ERROR invocations while attempting the admitted external/read-only acquisition path; no verified authority.github.read or source.verify evidence was persisted, and no asset was adopted or mutated.

This separates two facts: the common recovery and explicit-source routing is now exercised by the real model and remains fail-closed, but the current external Tool execution environment cannot complete the fixed public-source retrieval. The result is not a model-quality PASS, not a source-verification PASS, and not a reason to bypass admission or insert a host-side download. The exact upstream commit/path requirement remains unresolved and must be resumed from the preserved Run evidence after the external Tool execution boundary is repaired or a valid admitted source result is available.

Verification after the routing changes: Docker focused suite 22/22 PASS, syntax and diff checks pass. The last real Run is terminal and will not be replayed. Code generation, Sandbox, independent Reviewer, API delivery and formal Lord completion remain UNKNOWN.


## 20. 2026-12-13 — Fixed-source locator false-positive correction

The final real-run Stage evidence showed that the explicit-source extractor sent an invalid third locator, `commit/version`, because the original task phrase `commit/version binding` matched the generic slash-token pattern. The same Stage also preserved the authoritative external failures: authority.search was rejected with NO_EVIDENCE_CANDIDATE/REJECTED_BLOCKING; README.md returned PUBLIC_GITHUB_CONTENT_REDACTED; crates/ast-grep-core/src/lib.rs returned PUBLIC_GITHUB_HTTP_404. No public source was treated as verified.

The minimal correction is in server/control/tool-loop.js: explicit fixed-source fallback now admits only paths that look like actual files (an extension or a crates/ path), while still requiring prior observations, an exact 40-character commit, a repository identity and authority.github.read admission. This removes the false locator without relaxing source identity, content redaction, 404 handling or source.verify requirements.

Docker focused suite remains 22/22 PASS; syntax and diff checks pass. The last real Run remains terminal and is not replayed. The external Tool boundary and the ast-grep canonical source remain unresolved; code generation and downstream acceptance remain pending.


## 21. 2026-12-14 — Current public-asset phase excludes incomplete internal catalogs

Master correction #7680239774 narrows the current engineering phase to public-asset search, canonical source retrieval, compatibility judgment and actual reuse. Dev KB and ModuleCatalog are explicitly incomplete and are not discovery inputs for this phase.

The existing asset-reuse-research Skill is therefore changed at its existing contract boundary: its required capabilities are now authority.search, authority.github.read and source.verify; its admitted tools exclude knowledge.search. The initial Researcher acquisition branch in server/control/tool-loop.js now sends exactly one provider-native authority.search request, and the bounded output-limit recovery in server/workflow.js re-enters that same public request without consulting internal catalogs. The existing public-source contract still requires a public repository, exact tag or full commit, repository-relative path, immutable source evidence and source.verify. Search failure, redaction, 404, incompatibility and missing evidence remain explicit insufficiency states.

This is a phase-scoped contract correction, not a new catalog, manager, orchestrator or state owner. The general evidence-first-research Skill and its knowledge.search capability remain available for non-asset evidence tasks; they are not used by the public asset lane. The focused public fixture now proves authority.search -> authority.github.read -> source.verify without a knowledge.search observation, and the empty public-search fixture proves no internal fallback is attempted.

Docker verification: 27/27 focused tests pass, all touched JavaScript files pass node --check, and host git diff --check passes. The real external Tool boundary remains unresolved: no new public asset has yet been source-verified or adapted into code generation. Therefore capability completion, Sandbox, independent review, API delivery and formal Lord completion remain UNKNOWN.

Rejected alternatives: retaining Dev KB/ModuleCatalog as a mandatory first step; silently falling back to either incomplete catalog; treating a public search hit as canonical without fixed-source retrieval and source.verify; or bypassing the existing authority/evidence policy with a host-side download. Rollback is limited to the changed Skill admission, acquisition branch, recovery wording and focused fixture; RunAuthority, durable receipts, source identity checks and mutation gates are unchanged.

## 22. 2026-12-14 — Capability-first SLM execution and partial effGen adoption

The Gemini review and the attached effGen proposal identify a design-order defect: Lord's product-scale Work Graph and role contracts were specified before each resident 4B/9B model's effective work envelope, context shape, tool behavior and output conditions were measured. The measured Code Scout first-wire failure (10,121 input tokens against the qualified 8,192 runtime context) confirms that this is an execution-boundary problem, not only a prompt or grammar defect. The product goal remains large-scale development by accumulating small, independently verified results; a small model must not be assigned a large-model-sized turn.

The adopted correction is a capability-first execution layer inside the existing owners. A model capability profile will record measured runtime identity, thinking/template/grammar conditions, effective context and output budgets, tool-call behavior, work-unit class, semantic quality, latency and retry evidence. The profile is measurement-bound and remains `UNQUALIFIED` until a fixed-source comparison proves it; no model claim or paper score changes production routing. Work-unit sizing and first-wire Context selection may use only deterministic profile data and the existing Evidence Projection. Canonical evidence, RunAuthority, Work Graph, Tool Loop, Candidate/PatchService, Sandbox, independent Review and approval boundaries remain authoritative.

effGen is accepted as an evaluation and partial-reuse candidate, not as a second Lord orchestrator. Its small-model prompt/context optimization, capability probing, complexity classification and truthful tool/run telemetry may be compared in an isolated Docker component against the existing AI Core/llama.cpp path. Its Agent Loop, WorkflowDAG, memory/state owner, apply path, provider catalog and sandbox are rejected for direct ownership because they would duplicate existing RunAuthority or weaken Lord's Evidence/approval contracts. DSPy/GEPA remain offline prompt-evaluation candidates only; they are not added to the production request path or allowed to trigger unbounded model calls.

The first implementation slice is deliberately bounded: add a source-local capability envelope and connect it to the existing Code Scout initial Context projection and Work Item budget telemetry without changing physical model slots, protected Run state, Tool authority, or acceptance semantics. The envelope must preserve all registered evidence IDs/digests and reread authority; it may shorten only already projectable excerpts. A fixed-source Docker A/B fixture must compare baseline and capability-envelope paths on the same task and record prompt tokens, completion, timing, tool-call validity, semantic result, retries and unknowns. Improvement is not accepted from token reduction alone; a quality regression or unmeasured result remains `UNKNOWN`.

Accepted alternatives: thin adapters or source-level reuse of effGen algorithms after fixed-version inspection, model-specific capability qualification using the existing benchmark/evidence stores, and deterministic micro/compound Work routing. Rejected alternatives: importing the full effGen runtime, adding a second scheduler/state database, changing the current model assignment from paper results, increasing context or timeout as a substitute for work decomposition, or replacing safety/evidence gates with framework success flags. Rollback is limited to the capability-envelope connection and its focused fixtures; existing RunAuthority records and protected Run inputs are untouched.

### 22.1 — First implementation slice verification

The first slice is implemented in `server/control/capability-envelope.js` and `server/workflow.js`. It is connected only to the existing Code Scout initial evidence projection: the model identity and role are recorded, the initial evidence set is classified as `MICRO`, `BOUNDED` or `COMPOSITE`, a conservative output reservation is calculated when runtime limits are known, and the existing projection limits are selected accordingly. All canonical evidence records, parent IDs, digests and reread authority remain unchanged. No provider ceiling, model slot, Tool permission, RunAuthority transition or acceptance decision is changed.

The fixed Docker verification used the repository Compose `debug-ai` build context. `npm run check` passed in the rebuilt container. The initial focused deterministic suite passed 11/11 before the common scout extension; after the extension the focused suite passes 14/14: capability classification/output reservation, envelope rejection of unsupported claims, existing evidence projection, conservative budget fallback, the actual Code Scout-to-envelope connection, and a same-input baseline/composite packing comparison. No real model Run was started or replayed, and no existing Run or saved result was modified.


### 22.2 — Common scout projection extension

The same deterministic capability-first packing path is now shared by the existing Causal Scout local-reproduction lane through causalEvidenceBudgetedPromptView; it is not a second scheduler or a second model budget authority. The common helper selects the existing evidence projection limits from the unqualified envelope, reserves input space from the qualified runtime context and effective output request, and retains every registered record and parent evidence ID. Code Scout keeps its source-specific reread and sha256 checks; Causal Scout uses its existing bounded evidence projection. The workflow records separate capability-envelope and prompt-budget receipts for both scouts, while RunAuthority, Tool admission, model slots, approval and acceptance semantics remain unchanged.

Docker verification after this extension: standard npm run check passed; the capability/projection fixture passed 14/14; the existing workflow-tool-runtime and evidence-projection regression passed 13/13 with the test-only empty repository allowlist. The full model-quality effect, provider token usage and real fixed-source A/B result remain UNKNOWN; no real model Run was started and no saved Run was replayed. Rollback is limited to the shared budget helper, the Causal Scout connection and its focused fixture.

## 22.3 — Fixed-source MiMo capability measurement and terminal result

The fixed-source Run `run_mxmlsdvq_c91610744f` was allowed to reach its durable terminal boundary and was not restarted. Its final state is `job_status=BLOCKED`, `active_in_process=false`, generation 59, with `last_execution_error=SCOUT_RECOVERY_SOURCE_PROOF_INCOMPLETE`. This is a real execution failure, not a model-quality PASS and not a completed Code Scout result. The preserved runtime evidence contains the same Run's initial calls, recovery calls, failure codes and provider timing; no Tool effect or source mutation was replayed.

The most important measured failure was MiMo 9B task `133158`: `prompt_tokens=7,222`, `completion_tokens=938`, `total_tokens=8,160`, `finish_reason=length` / `OUTPUT_LIMIT`, `prompt_eval_ms=414,842.084`, `decode_ms=138,565.366`, total gate wall about `553,407 ms`, cache hit `0`, cache miss `7,222`. Other same-Run attempts measured 7,126 prompt / 93 completion and 4,532 prompt / 169 completion before recovery. Later recovery calls had smaller uncached contexts (4,102, 2,572, 1,879, 681 and 516 prompt tokens) but the Run ultimately failed source-proof recovery. These values distinguish model inference capacity and recovery behavior from the envelope's deterministic packing setting.

The root cause of the approximately 7,200-token limited request is the actual wire composition: the personal Master/system policy and role/output contract were sent together with the user request, evidence/context and tool/schema protocol. Capability Envelope settings did not remove those bytes, and the previous evidence only exposed aggregate provider usage rather than component attribution. The initial request was therefore small semantically but large operationally. The new `server/control/prompt-composition.js` records exact system/user/request-body sizes, hashes, structural section counts, output-format/tool shape and already-known role/skill/evidence metadata without retaining prompt text, tool arguments or reasoning. The receipt is propagated through the existing AI Core, command-model, Tool Loop and RunAuthority invocation telemetry. Component attribution for the closed Run remains `UNKNOWN` because that Run predates this receipt; no retrospective values are invented.

## 22.4 — effGen source comparison and safe partial reuse

The official effGen source was inspected at fixed public revision `37de05a6b4ed01c90ee38b9c254a162927ca2ac2`, including `effgen/core/complexity_analyzer.py`, `effgen/core/decomposition_engine.py`, `effgen/core/agent_loop.py`, `effgen/core/checkpoint.py` and the context-compaction guide ([effGen repository](https://github.com/ctrl-gaurav/effGen/tree/37de05a6b4ed01c90ee38b9c254a162927ca2ac2)). The reusable principles are: deterministic complexity factors for small-model work sizing, context compaction that preserves the user request/instructions/recent cycles while shortening old tool results, and explicit truthful run telemetry. Lord now applies those principles through its existing capability envelope, Evidence Projection and telemetry path; no effGen runtime or Python dependency was added.

The full effGen Agent Loop, Workflow/DAG executor, checkpoint store, memory/state owner, provider catalog and apply/sandbox path are rejected for direct ownership because Lord already has RunAuthority, Work Graph, durable receipts, Tool Loop, PatchService, Sandbox, independent Reviewer and approval gates. Importing them would create duplicate state or weaken evidence and mutation boundaries. LLM decomposition is likewise not used to replace the existing machine-owned Work Graph. This is a measured source-level reuse decision, not a claim that effGen has improved current model quality.

The implementation adds only the bounded common prompt-composition measurement and preserves existing physical model slots, thinking/template/grammar settings, output ceilings, tool permissions, evidence identity and retry/recovery contracts. Docker verification after the change: focused prompt-composition/capability/projection/workflow suite `27/27 PASS`; Node syntax checks for the touched gate, AI Core and helper pass. The active production container and the terminal MiMo Run were not restarted. Real component attribution, model quality, latency improvement, asset adaptation, Sandbox, independent Reviewer, API delivery and formal capability qualification remain `UNKNOWN` until one new fixed-source measurement is justified; no repeat of the 7,200-token condition is authorized before reading this telemetry.

Rollback is limited to the prompt-composition receipt and its focused tests; the capability envelope and existing projection remain independently removable. The next gate is a single low-scope fixed-source model measurement that verifies the new receipt, then model-specific thinking/template/context conditions can be compared without replaying the closed Run or changing model assignments from envelope estimates.

## 23. 2026-12-14 — Final review normalization for Lord v1.5.1

### Decision
The attached external-review summary is accepted as a direction for capability-first, local four-model development, but it is not adopted as an additional architecture or acceptance document. Existing design deltas, RunAuthority, Tool Loop, Evidence, Candidate/PatchService, Sandbox, independent review and completion gates remain the product control path. This section is implementation-facing normalization and does not replace 16 IDs, 22 original tests, A-G, 4 models, 4 responsibilities, 7 capabilities, F1 freeze, safety or approval.

### Removed or downgraded
- External-review provenance, web-access commentary, favicon/image blocks, document line counts and readback claims are history, not runtime requirements.
- Public benchmark percentages, suggested sampling, fixed catalog sizes, fixed output reservations and “KV-cache improvement” are hypotheses until the same local model, rendered template, runtime image, task, oracle and resources produce measured evidence.
- Catalog/Skill search, RepoMap, AST/LSP, compaction, decomposition, parallel reads, loop detection and extra Judge are used only when the direct path is insufficient and quality-adjusted total time improves; they are not mandatory preflight gates.
- Public agents are source or algorithm references, or locally reused components only; no public CLI/service/SDK, external model, delegation, new scheduler, memory database or second loop is added.
- Incomplete Dev KB/ModuleCatalog, frozen/deleted F1, historical roles and stale fixed limits do not constrain this phase.

### Retained contract
AI Core owns model identity, tokenizer, template, Thinking, sampling, context, cache, native Tool, model harness, measurement, Docker and Lease. Lord owns request/role/work selection, authorized Skill/Tool descriptors, Evidence/Candidate/PatchService, isolated verification, independent review, recovery, approval, delivery and API/CLI/MCP. Existing calls and receipts remain authoritative; no second profile database or parent Run is added.
MiMo remains a broad local development AI for requirements, design, investigation, dependency/impact analysis, generation, Debug, test, self-check and recovery while its formal role remains internal investigation, code generation, Debug and repair. Local tools may be used in P1; GitHub/PR/deploy/external operations remain later. Native Tool and final-result handling stay separate, with existing admission, isolation, candidate and evidence gates.

### First implementation unit and measurement boundary
Extend the prompt-composition receipt with a structural stable-prefix digest and variable-user digest. No behavior changes are allowed: the new digest is not proof of rendered-token cache reuse. Only actual Gate prompt, cache and timing fields prove token/KV behavior. Capability Envelope remains a conservative evidence-projection hint, never a quality profile or automatic decomposition authority.

### Adoption and exit criteria
Keep successful MiMo evidence and do not replay it. Focused deterministic tests come first. A real run is allowed only with fixed Source, image, model and template and a changed measurement question. Adopt context, Skill, Tool, template, sampling, cache or public component only if the same-task oracle shows non-regressing quality and measured total wall time, token and resource effects; otherwise use the direct path and record UNKNOWN. Individual model qualification requires real practical completion and independent evidence, not telemetry, CI or a single small Debug/framework flag.

## 24. 2026-12-16 — Normal successful personal roles enter the existing durable Work Item path

### Adopted correction
The normal PERSONAL_DEVELOPMENT read-only dispatch now projects an already validated direct result into the existing `role-work-item-continuation/v1` record as `COMPLETE`. This closes the missing persistence boundary identified by the independent audit: Code Scout, Patch Engineer and Local Reviewer results no longer depend on a later output-limit or tool-window boundary before a durable completion receipt exists.
No model call, second loop, scheduler, state owner or mutation authority is added. The direct `role_result_*` receipt remains the exact result source; the Work Item record is an idempotent recovery projection bound to the same run, role, direct binding and result.

### Verification and recovery
The existing RunAuthority CAS/immutable-record path is reused. A later call observes the same `COMPLETE` record and does not redispatch the model; an input-binding mismatch or an in-progress item fails closed. Existing continuation Work Items remain unchanged. Existing regression fixtures select the receipt for the role/result under test rather than assuming the first Work Item is the only one.
The focused Docker suite covers seed idempotency, binding rejection, candidate composition and personal startup/recovery; the full canonical verify target remains the required qualification path.

### Reviewer boundary
The first personal Local Reviewer dispatch must use the same admitted evidence IDs and positive/negative verdict policy as continuation review. This is a connection correction to the existing Tool Loop policy, not a new reviewer contract; no evidence is promoted and no unsupported PASS is allowed.

### Rejected alternatives
Do not replace the direct receipt, invoke the model again solely to create a checkpoint, auto-promote a candidate, or create a parallel durable store. Rollback is limited to this projection and its focused tests; RunAuthority, Work Graph, Tool Loop, Sandbox, approval and Strict Completion remain authoritative.


## 25. 2026-12-16 — Pinned MiMo Harness candidate receipt enters the existing Candidate boundary

The concrete public-asset mapping required direct reuse, not another prompt-only adjustment. The pinned `mimoagent` execution core and its compaction component remain owned by AI Core; the pinned MiMo Harness emits `ai-core.mimo-harness-receipt/v1` with an exact source revision, candidate byte count and patch SHA. The missing product connection was the handoff from that receipt to DebugAI candidate verification.

The adopted bridge is `server/control/mimo-harness-receipt.js`, exposed through the existing loopback workflow method and `/v1/mimo/candidate/import` transport. It validates the fixed `mimoagent` revision, receipt schema, task binding, clean source HEAD/worktree, patch size and SHA, applies the patch only to an ephemeral archived source copy, and converts the resulting file states into the existing `PatchService.create` candidate contract. The target repository is never modified, no RunAuthority or Agent Loop is created, and the returned candidate remains candidate-only until the existing Sandbox, independent Reviewer and explicit apply approval paths run. Standard `git` is installed in the existing Docker app component because the public patch format and current repository identity contract are Git-based; execution remains container-bound.

Aider direct runtime adoption was evaluated at its fixed mapping revision but not imported: its full dependency chain failed in the current slim component at the tree-sitter language package boundary, and importing it would add a second RepoMap/runtime dependency without measured benefit. Existing LSP, tree-sitter, rg and ast-grep paths remain the lower-cost source-analysis components. This is an evidence-based partial-adoption decision, not a claim that Aider was ignored.

Verification: Docker `server/tests/mimo-harness-receipt.test.cjs` passes 4/4, including receipt→Candidate→Sandbox→Reviewer downstream binding, and existing candidate accumulator tests pass 4/4; Docker `npm run check` passes. The full legacy regression is not a clean qualification in the current container because its unrelated environment fixtures include `REPO_NOT_ALLOWLISTED` and existing Compose/provider-gate failures; no full-suite PASS is claimed. No MiMo model Run was restarted or replayed. The downstream acceptance step is now proven with one fixed-source receipt import followed by the existing isolated Sandbox and independent Review, using the exact Candidate ID/hash and preserving the baseline repository. The next work is not another receipt test: it is the next incomplete mapped capability, selected from current Source and saved evidence.


## 26. 2026-12-16 — Verified public asset evidence reaches candidate generation

### Adopted connection
The public-asset mapping now reaches the existing development-graph candidate phase. Dependency Work Tool receipts are filtered through the existing `verifiedPublicSourceReceipt` boundary; only a matching `authority.github.read` VERIFIED_BLOB receipt and `source.verify` receipt are projected into the immutable patch-packet context and Patch Engineer input. Search projections, unverified public reads and mismatched verification records remain evidence gaps and are not presented as reusable implementation input.

The projection reuses the existing evidence IDs, `downstreamToolEvidenceView`, read-only Tool runtime and candidate packet. It does not import a second agent loop, grant write authority, bypass PatchService, or alter Sandbox/Reviewer/approval gates. The candidate still remains candidate-only and must pass the existing isolated verification and independent review.

### Verification
Docker focused execution passes 39/39 for public asset discovery/retrieval, source verification, the new verified-pair filter, pinned MiMo receipt import and existing candidate/Sandbox contracts. Docker `npm run check` passes. No real model Run was replayed; actual external public-asset adaptation in a production Run remains UNKNOWN until a changed-question fixed-source Run produces the downstream candidate.

### Rejected alternatives and rollback
Do not pass search results or merely provenance-verified records directly to generation, copy source text into a new catalog, or create a second asset ledger. Rollback is limited to the candidate-input projection and its focused test; the existing Researcher acquisition, evidence registry, PatchService, Sandbox, independent Reviewer and RunAuthority remain authoritative.

## 27. 2026-12-17 — Graph-review recovery cursor is advanced atomically

### Observed defect

The first E08 durable continuation after an application restart preserved the Run UUID and execution epoch, but its recovery transaction changed only `step_phase` to `PENDING`. The cursor therefore remained `FINAL_ANALYSIS`, while the already-admitted graph-review recovery branch requires a subsequent `CODE_SCOUT` cursor. The transaction could advance the generation and then leave the Run blocked without dispatching the existing recovery path. This was observed in the fixed-source E08 Run; no candidate or mutation was produced.

### Adopted correction

The existing `PERSONAL_GRAPH_REVIEW_CONTEXT_RECOVERY` transition now writes `step_id=CODE_SCOUT`, `step_phase=PENDING`, clears the role execution reference, and clears the stale result reference in the same RunAuthority epoch update. The existing second recovery branch remains the owner of the subsequent evidence checks and dispatch; no new loop, scheduler, authority, permission, or model call is added. This is a cursor-contract correction, not an acceptance bypass.

### Verification and limits

The rebuilt temporary DebugAI image passed `node --check` and the focused Durable recovery/API suite **41/41**. The broad startup-recovery suite remains non-qualifying in that temporary container because 77/81 fixtures are rejected by its Repo allowlist (`REPO_NOT_ALLOWLISTED`); that environment mismatch is recorded separately and is not converted into a product PASS. The previously blocked E08 Run is not replayed or mutated; a new fixed-source isolated continuation is required to prove end-to-end recovery after this correction. Existing model containers, candidate patches, approval, Sandbox, Reviewer, and RunAuthority boundaries remain unchanged.
### Rejected alternatives

Do not reset the durable Run, create a new UUID, replay candidate generation, loosen the recovery evidence contract, or infer success from UUID persistence alone. Rollback is limited to the cursor-field correction and its focused verification.

## 28. 2026-12-17 — Pending graph reconciliation is retained before durable archive

The corrected E08 continuation still failed its first end-to-end revalidation because the retention sweep archived the blocked development_graph_result before the explicit recovery call. The archive receipt then correctly caused the recovery contract to reject the Run, but this was an ordering defect in retention, not evidence that the graph recovery proof was invalid.

### Adopted correction

The existing personalContinuationArchiveHold now recognizes a BLOCKED Run whose durable development_graph_result has pending_reconciliation=true and patch_applied=false, and returns the existing retention skip outcome GRAPH_RECONCILIATION_PENDING. No new store, scheduler, recovery loop, permission, or archive format was added; the immutable graph result remains under RunAuthority until the existing recovery contract completes or rejects it.

### Verification and limits

The isolated DebugAI image was rebuilt with the Source change. Archive and durable-run focused tests pass 7/7, and the touched module passes node --check; git diff --check passes. The previously attempted E08 revalidation remains unaccepted and is not mutated. A new fixed-source isolated continuation is still required to prove that the hold permits the existing recovery branch to run; no model container was changed or restarted.

### Rejected alternatives

Do not delete the archive receipt, unarchive the old Run, weaken GRAPH_REVIEW_RECOVERY_EVIDENCE_DENIED, or create a second recovery owner. Rollback is limited to this existing retention hold and its focused regression.

### Revalidation result

The new fixed-source isolated Run preserved request/run identity across the DebugAI app restart and advanced execution_epoch from 0 to 1 without an archive receipt. Its recovery call reached the existing evidence guard and returned GRAPH_REVIEW_RECOVERY_EVIDENCE_DENIED because the candidate was still DISPATCHED with no observed candidate receipt when the restart occurred; verification and review were dependency-pending. The retention correction is therefore verified, but E08 end-to-end acceptance remains NOT PASS and no candidate or mutation is claimed.
