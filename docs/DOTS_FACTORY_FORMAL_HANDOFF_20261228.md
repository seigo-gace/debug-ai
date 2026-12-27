# Lord/AI Core formal integration handoff — candidate source only

## Exact source and authority
- Both existing GitHub branches: dot-factory-ahead-20261227.
- Lord product 3e0592cdbcaa65dd3ce962b006163faa27887532 tree ad362b25f07551fbb24727d2b7526411e351be77. Baseline c5fbf843e518a2f272f9d314a1ca04e52b6539e6 tree 8c5d455b38676172713278291a8710fbf9cb7c75 (prior Codex integrated report, NOT currently executing d2b5 image source).
- Core 36336d6fc947c31d75f4991dc7fdac8bd945c2e0 tree 3ef334cab7122ac279813923ccb1c64d19cb906e. Baseline c48799352b91799a5ebd4a6fff37e624dff9db23 tree f6ebaee6c9f2daebe3ebfe2c1563cbe2aeacba98 (prior Dots candidate; actual Gate source then unattested).
- Exact isolated Git reproduction confirms Lord 8 commits, 27 changed files from c5fbf84; Core 1 commit, 2 files from c487993. Prior 8 patch apply-check steps and latest 1 incremental application reproduced both final product trees; reverse-check PASS. Latest receipt SHA256 6ddd095de981260e391dc9cb1b6d8a092034ab3db3e71f11878caeb79d238987. All changed source syntax PASS. Manifest records per-commit and combined before/after path, Git blob, mode, SHA256/bytes, plus unchanged configuration/dependencies.
- No formal checkout, source, image, Run, model or formal remote branch was modified by candidate tests. Existing ahead commits are published.

## Minimum integration (Codex owns actual formal source)
1. Read current formal source HEAD/tree/status and changed-file hashes separately from current running image/container file hashes. Do not dump environment, credentials, prompt or journal. Latest read-only formal fingerprint (Issue #124 comment #8125198037) confirms current image differs from ab43ef and d2b5 and multiple formal files differ from both candidate endpoints. Exact source/owner config requested in #8125083316; no semantic merge may be claimed until provided. Main branch heads from earlier history are not substitutes.
2. Compare each source file with manifest: exact after = already integrated/no changes; exact before = missing known hunk; mixed/different = semantic compare against exact prior and final blobs, retaining formal local changes. Do not overwrite dirty files or replace whole repo. Current runtime remains untouched.
3. On a clean isolated exact baseline, use combined OR ordered incremental patches, never both. Set BASE/BASE_TREE/HEAD_TREE/PATCH from manifest; commands stop on any failure:
    (
      set -eu
      test "$(git rev-parse HEAD)" = "$BASE"
      test "$(git rev-parse 'HEAD^{tree}')" = "$BASE_TREE"
      test -z "$(git status --porcelain)"
      test -f "$PATCH"
      case "$(realpath -m "$PATCH")" in "$(git rev-parse --show-toplevel)"/*) exit 1;; esac
      git apply --check --index "$PATCH"
      git apply --index "$PATCH"
      test "$(git write-tree)" = "$HEAD_TREE"
      git diff --cached --check
      git apply --reverse --check "$PATCH"
    )
   Apply only in authorized isolated candidate. Exact intermediate commit/tree can take only remaining chronological patches. Read-only comparison: git rev-parse HEAD, git status --short, git hash-object -- <manifest path>, sha256sum <manifest path>. No stash/reset on formal source. Already integrated files need no duplicate edits.
4. Dependency/order:
   - 204bf8a then e05626e: Python original module oracle and explicit candidate-authored generated tests. Both touch python-verification/test; sandbox candidate/runtime/verification changes must stay together; generated test not independent.
   - aa6743a then ee075b1: same worker and JS port; bounded existing pressure/count/refusal plus finite subprocess/SDK failure diagnostic. Preserve exact worker+owner validator+workflow+scrub+tests. No retry after unknown; no old route rebinding or false completion.
   - 8879b0e: TS source substitution, existing read-only tools, tool-loop, workflow. Preserve lexical exact-path receipt and bounded reverse, no runtime/call proof; workflow overlaps ee075b1.
   - 767d08d: Qwen Git-original multiple literal completeness, preserve all original selection; no new provider.
   - 6fde3ee: existing external verify exact scope mode/path union/change_scope and compatibility for absent legacy scope; no new endpoint/POST.
   - 3e0592c: Native DASD advisory inner JSON ambiguous duplicate decoded keys rejected, existing no-replay/semantic owner/legitimate escaped content unchanged. Keep adapter and both actual HTTP/recovery test files together.
   - Core 36336d6: native SSE terminal marker canonicalization, model_gate + transport test only. Preserve unknown, lease, owner, resource, auth and legacy boundaries.
5. All these commits are already published; Codex should use exact patches/tests instead of rewriting code unless actual formal source has necessary conflict.

## Existing dependencies/config and isolated image preparation
No dependency, Dockerfile, compose, main.js, Core model-policy changes in this delta; verified exact unchanged hashes in manifest. Node 24.20.0 bookworm, TypeScript7.0.2 and MCP SDK2.2.0. Existing CP311 optional debug-ai-pydantic image target; Harness1.0.0/slim2.84.0/httpx2 2.18.2/openai3.76.1/pydantic-core2.50.5/PyYAML6.0.5. Dockerfile already uses --require-hashes, pip check, actual fixed-worker import, root-owned nonwritable venv. Existing optional .pydantic-wheelhouse/wheels-cp311 with DEBUG_AI_PYDANTIC_OFFLINE_WHEELS=true only if existing exact 31-wheel bundle + matching lock verified; base/apt/npm are NOT offline-guaranteed. No new dependencies, no Host install. Use actual existing local image/cache and unique isolated candidate tag, never overwrite old/running image.
Existing compose.pydantic.yml selects debug-ai-pydantic and DEBUG_AI_NATIVE_PYDANTIC_CODER=true. main.js requires DEBUG_AI_PERSONAL_DEVELOPMENT=true, DEBUG_AI_CORE_GATE_DISPATCH_MODE=model_gates, existing DEBUG_AI_COMMAND_MODEL_GATES and DEBUG_AI_CORE_INFERENCE_SUPPORT with admitted MiMo configuration, existing key. DEBUG_AI_MIMO_ROLE_STREAMING=true only if already approved by owner, native Scout follows it. Do not invent values, credentials, Gate ports, CPU settings, or dump env; retain actual formal config and loopback. Verify actual fixed /opt/lord-pydantic/bin/python import and source hashes, no stale pyc. Preserve existing RunAuthority volume and route identity.

Core existing Dockerfile.gate.refresh runtime-only/full-refresh use verified existing local base image, no dependency pull. Conditional candidate-only example (not executed): owner verifies local base image and exact Core runtime manifest + unique unused tag; docker build --network none --pull=false --target runtime-only --build-arg GATE_BASE_IMAGE="$EXACT_LOCAL_BASE_IMAGE" -f "$EXACT_CORE_CHECKOUT/Dockerfile.gate.refresh" -t "$UNUSED_CANDIDATE_TAG" "$EXACT_CORE_CHECKOUT/runtime". This uses known existing mechanism only; independently inspect candidate runtime source closure and no unbound stale bytes/pyc in disposable non-serving readback. If old extra config/source differs, fail closed, preserve originals; do not blindly remove, copy old config or recreate backend/Owner. Actual formal Gate command/project/compose must be attested instead of replacing with old default compose.

## Existing test sequence for isolated integrated candidate
Use existing isolated runtime/Docker, not formal running service. Node version 24.20.0; existing CP311 and TS7.0.2. Actual execution evidence, not model/quality claims:
    npm run build:durable-native
    npm run check
    node --test server/tests/factory-python-verification.test.cjs server/tests/native-scout-owner-diagnostic.test.cjs server/tests/native-scout-owner-child-lifecycle.test.cjs server/tests/typescript-source-substitution.test.cjs server/tests/workflow-initial-test-dependency-evidence.test.cjs server/tests/read-only-tool-loop.test.cjs server/tests/qwen-github-multi-literal-http.test.cjs server/tests/cli-contract.test.cjs mcp/tests/mcp-verify-candidate.test.mjs
    node --test server/tests/dasd-native-advisory.test.cjs server/tests/qwen-multi-literal-http.test.cjs
    npm test
Existing TS/AST executable and pinned SDK fixture env (not untrusted PYTHONPATH). R2_LIFECYCLE_SDK_PYTHON=/opt/lord-pydantic/bin/python in existing image; no-SDK Python negative only if existing actual executable. Optional omitted tests are not passes. Core:
    python3 -B -m unittest discover -s tests -p test_native_transport_recovery.py
Fresh batch native SDK driver server/tests/fixtures/native-scout-fresh-batch-gate.py pins previous c487993 source c5f2086a... in original test fixture; copy ONLY fixture in isolated tree and replace old assertion with actual current verified Core SHA 9612523487c38b00252792d05a81d631d925f4371ff313f5a11c02aa3c8b172a after verifying commit/tree, not product. Existing environment AC_SCOUT_CORE_SOURCE=exact isolated Core, AC_SCOUT_BATCH_FIXTURE=1, AC_SCOUT_STREAM=1, FIXTURE_PYTHON=existing pinned CP311; AC_SCOUT_PREPROJECTED_REFUSAL=1 for existing smaller request and AC_SCOUT_PREPROJECTED_SECOND=1 for stop on second refusal. Driver executes node --test server/tests/native-scout-fresh-batch.test.cjs. Scripted native backend, no physical model; distinguish old and new receipt.

Existing actual evidence (not rerun during delivery):
- Lord f7dd203 pre-final-D cumulative 2796 listed / 2773 PASS / 0 fail / 23 SKIP exit0; log SHA c679a84f0ad04ecfe397c216a52ea446ffdace627d161e8afdb32e5ddb092918.
- Final D targeted 12/12 actual CLI+MCP HTTP exit0 root log SHA 8d91cc4995d6f1790de471f1ba706f11d9029a6f30bde12d69f40a9f9c7ef31c.
- Core 36336d6 native transport28/28 root log SHA817fc7c2eff611d640a6f1b059ffff3c9cdb9df254aac9c849e25447510e4aa2.
- Post-ee075b1 actual native Coder pure-Python whole fixture1/1, 10 scripted backend generations, real original unittest FAIL->candidate FAIL->same Run repaired PASS plus generated test separate, one scripted independent reviewer, no apply/replay, SHA4a33c2b92753a692aca1f69876cfb228719c1a9e06fe5a119ed5d0a54ef5bf6e. Not physical MiMo/model proof.
- Latest formal R2 remains unresolved; no new causal claim from local results. Existing same Run read-only authoritative result: generation12 BLOCKED, model_request1/usage0/tool0/proof0/final0/capacity0/transport0; immutable model-request event to final execution failure elapsed 62 seconds (rounded down), not actual provider wall. Current latest event cannot be attributed to 600/900-second expiry. Evidence #8124967026 and #8125283390. Historical log window #8125310539: existing MiMo and Gate containers were present across the interval but no retained log lines were found; the then-Lord container was replaced. No model-dispatch or failure-cause inference is made from absent logging. Do not repeat physical R2 pending exact stored runtime evidence.

## Actual deployment and rollback owner separation
Formal cutover requires actual current source/image/compose/owner authority + effective Core policy/CPU/4 backend identity/no inflight, authoritative Run/Cursor idle and known restoration procedure. Record immutable previous IDs/image tags/runtime paths/compose and resource state; verify existing rollback before switch. No training restart, new CPU/weights/keys, journal edit or unknown Run replay. Existing authenticated Gate GET /internal/source/status returns executing source SHA, /internal/resources/status resource telemetry only; Lord /health + /v1/develop/capabilities and actual canonical MCP stdio initialize/tools/list/health (14 tools) readback. Health is not SDK/application acceptance. Verify actual image worker/port/workflow/all manifest paths and private effective flags separately, no secret exposure. Candidate only, preserve actual source and owner-managed volumes. User/owner separately approves any formal operation. No live command was performed by this asset; real model and formal R2/E07/4-model acceptance remain unproved.

## Git-direct reproducibility and actual current comparison
The product commits above are the fixed executable sources. This handoff document/manifest may be committed separately as documentation only; it is not a new product build. The companion JSON manifest is the exact verified file-level reference from the existing Git histories. Its patch filenames are archival references; the authoritative transport is the following existing Git objects, not a ZIP or a new service.

For a separately created, clean isolated worktree where the product parent is exact, derive one combined patch directly from Git (do not mix with individual patches):

    (
      set -eu
      git fetch origin dot-factory-ahead-20261227
      git cat-file -e "$BASE^{commit}"
      git cat-file -e "$TARGET^{commit}"
      test "$(git rev-parse "$BASE^{tree}")" = "$BASE_TREE"
      test "$(git rev-parse "$TARGET^{tree}")" = "$TARGET_TREE"
      test "$(git rev-parse HEAD)" = "$BASE"
      test -z "$(git status --porcelain)"
      case "$(realpath -m "$ISOLATED_PATCH_PATH")" in "$(git rev-parse --show-toplevel)"/*) exit 1;; esac
      test ! -e "$ISOLATED_PATCH_PATH"
      git diff --binary "$BASE" "$TARGET" > "$ISOLATED_PATCH_PATH"
      git apply --check --index "$ISOLATED_PATCH_PATH"
      git apply --index "$ISOLATED_PATCH_PATH"
      test "$(git write-tree)" = "$TARGET_TREE"
      git diff --cached --check
    )

Choose PATCH/ISOLATED_PATCH_PATH outside the checkout; the generated path must not already exist. Set BASE/TARGET/tree values separately for Lord and Core from the manifest. Do not run these commands in a formal/dirty worktree. For a different verified formal parent, use the manifest to locate exact before/after and Codex's existing changes; isolate that source and perform the actual merge/validation without overwriting formal-only changes. The runtime inventory result #8125198037: current image unknown relative to ab43ef/d2b5, LORD=OOOOOBOEE (worker, port, workflow, source-verifier, CLI, owner failure, runtime evidence, SDK requirements, wheel lock) and CORE=O. E is exact both candidate endpoints, B is exact earlier c5, O differs from both. The two SDK lock files match; the other O files require actual source comparison. This observation grants no deployment authority.

## Latest DASD and Core test/rollback evidence
- DASD C: agent 36 PASS/1 conditional SKIP/0 fail, SHA288ef218b534cc9309128d73634ce2ecb3297bb53b35c52da4f82f78be66ae6d; root 28 PASS/1 conditional SKIP/0 fail, SHAb09b80dccf5df14dfdb4c2f47df3407d17e9b4ed4d8655beefe8bb9b9a552b41. Actual scripted HTTP/SSE and same Run invalid result recovery; no physical model.
- Existing Core source-only four-model normal/benchmark policies 5/5 preflight, log SHAa99fdf10ace6b83f08afe768813628fd0dfb6ec976adf95654f9b1f947812ed9. Existing candidate source-only Compose: docs/candidates/contabo-personal-resource/compose.runtime.contabo-8c.source-only.yml. Do not substitute this template or default runtime/model-policy.yaml (coder/qwen35 only) for actual Canonical Compose.
- Core host_gate_refresh.sh is a paired Gate/training-owner path and cannot be used when Owner is retired or actual canonical project is different. Never start retired Owner. Use only verified existing canonical owner entry and exact rollback image/source/config/lock identity. Core current product has no Dockerfile/compose/policy/resource/dependency change; Lord current product has no Dockerfile/compose/SDK lock change. Actual owner-specific invocation and current source SHA remain required before deployment.
- Independent source candidate delta reconstruction for all 8 Lord commits plus 1 Core commit passed; actual test/source/deploy logs are reported in Issue #124 comments #8124583012 #8124812720 #8125059834 #8125257992. Current source comparison and R2 original receipts in #8125198037 #8124967026 #8125283390.
