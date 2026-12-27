# Lord/AI Core formal integration handoff — candidate source only

## Exact source and authority
- Both existing GitHub branches: dot-factory-ahead-20261227.
- Lord product 2142eea53d0d84a83697c678f7ce8c18dcbb2464 tree e975cc6657391991cbdd957371632cc9c580d7c7. Baseline c5fbf843e518a2f272f9d314a1ca04e52b6539e6 tree 8c5d455b38676172713278291a8710fbf9cb7c75 (prior Codex integrated report, NOT currently executing d2b5 image source).
- Core 17586bdbe6339598e65d6522e0eed9c0ae2ccb34 tree dcce2782ea4ceac5e095611a8cb456ecda2888a0. Baseline c48799352b91799a5ebd4a6fff37e624dff9db23 tree f6ebaee6c9f2daebe3ebfe2c1563cbe2aeacba98 (prior Dots candidate; actual Gate source then unattested).
- Exact isolated Git reproduction confirms Lord 11 commits/34 paths (includes two documentation paths) from c5fbf84; Core 2 commits/3 paths from c487993. Exact incremental isolated replay of latest 4 commits reaches both fixed trees; cumulative reverse-check and parent diff check PASS. Latest receipt SHA256 ed12da5bfa85741dcd6e714e2b89be189e6629a924219a02625a303886cc686b. All changed source syntax PASS. Manifest records per-commit and combined before/after path, Git blob, mode, SHA256/bytes, plus unchanged configuration/dependencies.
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
No new dependency, Dockerfile, main.js, Core model-policy changes; existing dependency hashes unchanged. Exactly two existing Lord Compose service environment entries were added in 2142eea (same runtime values already verified by Codex); all other configuration unchanged. Node 24.20.0 bookworm, TypeScript7.0.2 and MCP SDK2.2.0. Existing CP311 optional debug-ai-pydantic image target; Harness1.0.0/slim2.84.0/httpx2 2.18.2/openai3.76.1/pydantic-core2.50.5/PyYAML6.0.5. Dockerfile already uses --require-hashes, pip check, actual fixed-worker import, root-owned nonwritable venv. Existing optional .pydantic-wheelhouse/wheels-cp311 with DEBUG_AI_PYDANTIC_OFFLINE_WHEELS=true only if existing exact 31-wheel bundle + matching lock verified; base/apt/npm are NOT offline-guaranteed. No new dependencies, no Host install. Use actual existing local image/cache and unique isolated candidate tag, never overwrite old/running image.
Existing compose.yaml now aligns DEBUGAI_URL=http://127.0.0.1:${DEBUG_AI_PORT:-8787} and PATH=/app/node_modules/.bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin; Codex has already applied these runtime values successfully, do not repeat solely for source alignment. Existing compose.pydantic.yml selects debug-ai-pydantic and DEBUG_AI_NATIVE_PYDANTIC_CODER=true. main.js requires DEBUG_AI_PERSONAL_DEVELOPMENT=true, DEBUG_AI_CORE_GATE_DISPATCH_MODE=model_gates, existing DEBUG_AI_COMMAND_MODEL_GATES and DEBUG_AI_CORE_INFERENCE_SUPPORT with admitted MiMo configuration, existing key. DEBUG_AI_MIMO_ROLE_STREAMING=true only if already approved by owner, native Scout follows it. Do not invent values, credentials, Gate ports, CPU settings, or dump env; retain actual formal config and loopback. Verify actual fixed /opt/lord-pydantic/bin/python import and source hashes, no stale pyc. Preserve existing RunAuthority volume and route identity.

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
Historical fresh-batch fixture for c487993 pins old source c5f2086a...; for latest pair 2142eea/17586bd, use verified current Gate source SHA 7ad10d87d36126532a464683680c5d116beebfd3788fa39a906a3c5f0e3d72de in a strictly pinned isolated test copy only, not product. Existing environment AC_SCOUT_CORE_SOURCE=exact isolated Core, AC_SCOUT_BATCH_FIXTURE=1, AC_SCOUT_STREAM=1, FIXTURE_PYTHON=existing pinned CP311; AC_SCOUT_PREPROJECTED_REFUSAL=1 for existing smaller request and AC_SCOUT_PREPROJECTED_SECOND=1 for stop on second refusal. Driver executes node --test server/tests/native-scout-fresh-batch.test.cjs. Scripted native backend, no physical model; distinguish old and new receipt.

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
- Core host_gate_refresh.sh is a paired Gate/training-owner path and cannot be used when Owner is retired or actual canonical project is different. Never start retired Owner. Use only verified existing canonical owner entry and exact rollback image/source/config/lock identity. Core current product has no Dockerfile/compose/policy/resource/dependency change; Lord current product changes only the two existing service env lines in Compose; Dockerfile/SDK lock unchanged. Actual owner-specific invocation and current source SHA remain required before deployment.
- Independent source candidate delta reconstruction for all 8 Lord commits plus 1 Core commit passed; actual test/source/deploy logs are reported in Issue #124 comments #8124583012 #8124812720 #8125059834 #8125257992. Current source comparison and R2 original receipts in #8125198037 #8124967026 #8125283390.

---
## Latest paired source update (takes precedence over previous release evidence)
# #124 Git直接引継ぎ — 最新製品対2142eea / 17586bd
コード・依存・構成・検証資料は既存Git公開済み。正式側は差分読戻しに基づく不足hunk統合のみ。新規コード作成・旧Run再送・本番操作の反復不要。

- Lord https://github.com/seigo-gace/debug-ai/commit/2142eea53d0d84a83697c678f7ce8c18dcbb2464 tree e975cc6657391991cbdd957371632cc9c580d7c7
- Core https://github.com/seigo-gace/ai-core/commit/17586bdbe6339598e65d6522e0eed9c0ae2ccb34 tree dcce2782ea4ceac5e095611a8cb456ecda2888a0
- 両repo branch dot-factory-ahead-20261227。製品対象は上記 exact 2 commits。後続の引継ぎ文書のみ更新は製品ファイルSHAが不変なら再Build理由にしない。
- Lord既存 c5fbf84→最新11コミット34パス（2文書のみ含む）。Core c487993→最新2コミット3パス。旧3e0592c / 36336d6 を置換する。前回既存の依存・正式Owner復元条件を保全。

## 追加差分の順序・効果
1. 06dc6465 は文書2件のみ、runtime変更なし。
2. f9293d6 はテスト2件の環境前提整理（allowlist隔離、固定TS呼出）、product変更なし。
3. 2142eea と 17586bd は対で扱う。既存SDKが承認済みnative Scout MODEL_REQUEST ordinalからopaque SHA256 correlation headerを作成、既存Gateは本人認証・MiMo native Scoutの正規経路だけを診断ログへ接続。REQUEST_VALIDATED / LEASE_ENTERED / BACKEND_DISPATCH_ATTEMPTED / BACKEND_HEADERS_OBSERVED / bounded terminal観測。body/prompt/credentials/生成結果なし。診断のみ、権限・受入・generation/lease/再送保証ではない。Malformed/foreign headerはGateで新権限を持たない。
4. 同じ2142eeaの既存 debug-ai service Compose 2行:
   DEBUGAI_URL: http://127.0.0.1:${DEBUG_AI_PORT:-8787}
   PATH: /app/node_modules/.bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
   #8125482239/#8125527464でCodex正式18887、MCP14/health、固定TS7.0.2の5/5確認済。ソース整合だけであり、正式設定を繰返し変えない。Ownerの既存override維持。Host/Pydantic override/other services unchanged。新依存なし。
5. 正確な差分・前後ファイルのblob/SHA/mode/bytes及び既存設定/依存は更新manifest.json。Composeはchanged_deployment_dependenciesに分離、他は既存SHA一致。Gate SHA7ad10d87d36126532a464683680c5d116beebfd3788fa39a906a3c5f0e3d72de、worker SHAda26cd28f31b6ee494c0386a2fe3e3009b428b756f0cd27ba00387ef50a674cd、Compose SHAbf92be22b6cdacf2057be657ee6f98af4a311b88cf924be799c5ac0609e05f10。

## 独立読戻しと条件
既存Git公開branchを読み取り、正確な旧ツリーから以下を隔離で適用:
Lord-09 06dc646→d005f30 / Lord-10 f9293d6→75f265f / Lord-11 2142eea→e975cc6、Core-02 17586bd→dcce278。全4個 apply --check --index / apply --index PASS、最終tree完全一致。累積reverse-check + exact親相対diff check PASS。apply-check.log SHA ed12da5bfa85741dcd6e714e2b89be189e6629a924219a02625a303886cc686b。旧ZIPはバックアップのみ、新ZIP作成なし。直接Git、必要な差分だけを隔離で使用。既存正式に差分がなければ再作成不要。

## 既存の実行済み検証（今回再実行なし）
- Core root native correlation + transport33/33、SHA66efc795d6db1c9b3b9bf95a3ac53011b7db149ec95bbd1a848589ae3b66a881。
- 実CP311 SDK/Core HTTP fixture nonstream/SSE各2/2、各4要求/3 scripted生成、ordinal3 422、1 bounded retry、no replay、active0/orphan0、correlation4個一意・exact ordinal。SHA65ce6f6887550fd02a6cd662474c6c385b34dfba5e56f3825eff61a456a0f60d / 66ad92069555734cfd6a79ec664c28c4bb30ecaceb34beac16e0f2b75a46a09a。
- scope controls4/4（native header1、legacy/other-purpose/invalid-binding0）、SHA4cf166de7d5883afc0fc8dd143f7244de47b781ec09b8ec3a8b321177f4db3c2。
- formal環境allowlist SSE fixture SHAad77b883fd7982d5bca2a48819012bffc45f8543fb008db0d34d356e405b511b、root環境fixture16/16 SHA4a7604b7a6c54b905f3c622b5f9bf241907996491e8023f21be8e81ac7b242b4、Compose regression7/7 SHA f4740f11cd6fd10be610c889cb4f45afb04fd8f570290cf2a39c4f0ddfe1b378。全て隔離モデルなし。
- 新テスト入口: Core tests/test_scout_correlation.py, tests/test_native_transport_recovery.py; Lord server/tests/native-sdk-scout-correlation.py, server/tests/native-scout-capacity-refusal.test.cjs と既存 fixtures/native-scout-capacity-refusal-gate.py（新Gate SHA既に既知候補へ追加済）、server/tests/independent-admin-port.test.cjs + runtime-volume-compose.test.cjs。既存ピン/CP311/Node24.20.0を再利用、未実行の条件はPASSとしない。

## 正式未達／次の正確な境界
正式ee075b1含む image35b855c5f03768a6a1275f9eefe5e846948081692985e3e654e5438b6d0e6693 は報告されるが現行正式の全製品SHA未確定、Core現行未確定。以前のIMAGE=U/LORD=OOOOOBOEE/CORE=O（SDK locks identical）も現行完全一致を証明しない。現在正式ソースを読み戻し、manifest before/afterと比較。既存修正を保全し不足hunkだけ統合、正式同一SHAなら改めてコード作成不要。
Python生成caller FINAL_INVALIDは正式の正確な失敗チェックと実行条件未回収。該当5ファイルはee075b1/3e0592cで同一、CP311.18/3.12.16の隔離各1/1 PASS。正式原因は未同定（test codeや製品を推測変更しない）。今回R2旧Runの実機因果/成功を主張しない。正式配備、権限・旧Run・Owner/CPU・本番手順は旧引継ぎの境界を維持する。実機/正式Host未操作。

## Optional scoped Python failure diagnostic (not product code; old formal source evidence first)
Formal supplied image35b855c5... includes ee075b1, but actual nonsecret fixed image source/exec readback #8125699532 was F=NYNNN SYS=3.11 SDK=3.11 PP=U. The test and three sandbox implementation hashes differ from the candidate; flat Python verification hash alone matches. This is not proof of cause. Both local CP311 and CP312 exact candidate tests passed; the formal original check/action/exit/oracle evidence is still required.
If the actual failing test name is confirmed as explicit caller Python regression, and its original detailed check receipt cannot be recovered, use the accompanying optional diagnostic preload in an isolated verification checkout/container with that exact formal source. It wraps the existing test-only lane's returned result, leaves all original assertions/operations intact and prints only a single finite check summary; it does not change product code, permissions or real models. Do not run inside a live formal process, and do not repeatedly execute it; retain its result and exact source hashes.

    LORD_DIAGNOSTIC_TEST_ROOT="$EXACT_ISOLATED_LORD_CHECKOUT" node --require "$EXACT_HANDOFF_PATH/DOTS_PYTHON_FORMAL_DIAGNOSTIC_20261228.cjs" --test --test-name-pattern='explicit caller Python regression is separate from original oracle, and cannot qualify itself' "$EXACT_ISOLATED_LORD_CHECKOUT/server/tests/factory-python-verification.test.cjs"

Existing exact local positive control: original PASS/exit0/oracle MATCH/executed1, generated PASS/exit0/oracle MATCH/executed1, syntax failure0, FINAL_VALID, 1/1 exit0. Diagnostic preload SHA 2514e20caa4e1babf916b0ca44c5f5bd4a1b05c4a40379beaa3fcc795c025a6b; log SHA d886b0c9a300736a27240c3a67f17d1d2f942c15f0406ecc7dcc03ea424b0ef8. This is not a reproduction of formal FINAL_INVALID. Retain formal source before/after and actual failure row without secrets.

Diagnostic limitation: the preload summarizes only the first collect/mode; a first positive cannot identify subsequent failing arms. Preserve the original assertion and exact later check evidence; NOT_RUN may appear as OTHER.

---
## 02:34 JST 最新候補（上記旧release指定に優先）
- 製品対 Lord 6e4d36159e1c087ed072aa486f3ba63e57f14a5e tree8541c42d31b6cb95dd7035070af5040fc1101ae8 / Core 17586bdbe6339598e65d6522e0eed9c0ae2ccb34 tree dcce2782ea4ceac5e095611a8cb456ecda2888a0。Lord test target 1ecc19ccff8108f4771e3c39c4070f13243c9881 tree0af0a088ad1805d67bed8270c3b62bd7c2063bce。両repo既存branch dot-factory-ahead-20261227。最新文書のみ更新は製品SHA変更なし。
- Lord 15コミット38パス（c5から）・Core2コミット3パス全依存の各前後blob/SHA/byte/modeを最新manifestに格納。前2142→c83fe5d6→00c6e319→6e4d3615→1ecc19ccの4commit隔離apply-check/index replay、全中間tree/最終tree exact、累積reverse/parent diff PASS。apply-check SHA f13afee2da5b0b7c48b01f60d17da1ba8da815b497546ff464c303e48b227a82。既存Git直接取得とexact preimage照合を利用。現行正式dirtyの独自修正を上書きしない。
- D製品修正：同じRunでstatus/inspect repo不一致による誤POSTと、既存許可2repo間のbackend誤候補生成をactual RED。既存RunAuthority所有repo比較で3 authority mode wrong HTTP400/model0/evidence/Run/candidate不変、same-repo actual positive。CLI現行nested status schemaではrepo必須、旧no-schema欠落はserver guardで互換。root targeted4/4 SHA77192aae7…、agent5/5 SHA6e1b55ea…、独立GO。A1/A2/E3/E08/E10。新DB/認可基盤/依存なし。
- root exact6e4 `npm run check` exit0 SHA1f0cb9589e1236b80b09f04f8a14cb58322da84bfcfcc9b1ced16a5a5dee3c40、`npm test` 2802listed/2779PASS/0FAIL/23conditional SKIP exit0 359s SHA02814827727e10b5e1cdebf9d2cfa280c391fb5d5c2cbe3244700382c7c320f3。Core17586 302 listed/301 PASS/1 import error missing filelock（元失敗保持）、別actual pinned filelock3.32.3/mimoagent c3df8469… 7/7 compaction PASS SHA30687ef1370860e09ced509d89e3b36fb073623d4d115791a797100e8091c7f0。物理実モデルなし。
- 00c6 test-only native fresh-batch pin/allowlist既存SDK/Core10条件30/30、1ecc admin-port source vs in-image test-only、製品構成変更なし。source strict4/4 SHAfb127c7749b86d70d2cadfcbfba949a28091185d98bdafe6ec1a2d31b255948f；formal imageでDockerfileが非COPYなら明示 `DEBUG_AI_TEST_RUNTIME_IMAGE=1 node --test server/tests/independent-admin-port.test.cjs`（source不足はSKIP）、完全なexact readonly sourceを使うなら `DEBUG_AI_DEPLOYMENT_SOURCE_ROOT=<exact source root> node --test server/tests/independent-admin-port.test.cjs`。通常source欠損FAIL、合格済MCP/TS配備をこのために反復しない。
- Qwen正式旧混在は既存exact前提差分で修復済報告 #8126257907：preimage ae33cba4…→a41f0645…、image f6bf31fc…、両export/Pydantic/MCP14。正式Qwen18再試験・実モデル受入は未達。旧ソースの場合のみ `git diff 7be93f1a0d6c431107c6bc37974d630909fccd7a 2142eea53d0d84a83697c678f7ce8c18dcbb2464 -- server/control/source-verifier.js`、既に最新版なら再適用不要。
- Python実機f6bf read-only #8126328225、68既知版/正式clean214e比較でもUUUU4。4 formal file独自差分が未取得、正式原本共有待ち、先行の既存5file差分を推測適用しない。正式物理R2過去62sの原因は記録欠落で未確定、Core17586相関正式反映・認可済み新規比較Runが必要。旧R2再送禁止。

---
## 03:12 JST 再開後の累積製品対（以前のrelease指定を更新）
- Lord `6f76821d19f965669ff0780aad0ff8253efee0f9` tree `b887450da573a19e2b95958d94331cb74f53fc67` / Core `9ed970b61d4a1d755e5839760fc6422eb1cd164e` tree `5b366fcbf520b3b2b81465710f2c94d1dd11c4a2`。既存 `dot-factory-ahead-20261227` branchのnon-force直接検証。Lord c5→20 commits/49 distinct paths、Core c487→4 commits/4 distinct paths、全親・中間tree/逆適用/最終tree、依存SHA一致。正式現行dirty sourceへの統合ではない。配備資材は上記の既存Compose/SDK/承認/復元契約を維持、依存追加なし。
- 実際の新規製品差分：①Core native duplicate JSON拒否、②R2 source.read UTF16ページ境界、③E07 second READY保存中断復帰、④E11受付receiptの矛盾拒否、⑤public Git UTF16ページ、⑥source.search両端preview、⑦Core finite JSON exponent overflow拒否、⑧public Git UTF8 BOM完全原文保持。各RED→GREEN・独立監査・exact blob読戻し。旧Run/正式ソース/実モデル無操作。旧物理R2原因や正式Qwen3 ASCII原因はこれらだけで確定しない。
- Lord aca8 exact cumulative base `aca8c4161cbc12a4abe11a67c1ca3b88393bb368` tree0ea2429… の `npm run check` exit0、`npm test` 2810 listed/2786 PASS/0 FAIL/24 SKIP exit0 SHA7cd8f3c99ba39eb53b3430f18217c1e28493f87f929f0b3eac1c813661fd15b9。その後 f6915/public+search targeted root18/18＋実SDK/CoreSSE1/1、Core9ed finite root30/30＋実SDK search nonstream1/1、Lord 6f BOM root10/10。最新全件回帰を再実行したとは主張しない。manifest/readbackに個別証拠を固定。旧Core301/302（依存import1エラー別扱い）＋補完compaction7/7、Core0681 root63/63を保全。
- Native exact fixture pinsに新Gate SHA `2bce5d933855481ccd2a252afea991813ffbb0b98795e600e5850b1c998ebbc6` 追加済み。旧正式fixtureや依存を弱めない。Current Lord test targetも6f76821。Source-only admin-portは明示 image modeで不足sourceをSKIP、source default欠落はFAIL。
- 正式Codex #8126556054 image a8fb5… D repo拘束正式3/3、Qwen修復後 source-verify13/14 PASS＋multi2 FAIL（計3未達）。実正式a8fb read-only #8126756662 `AUUUUA`、Git adapterとold multi fixture一致、中間3file＋old14test異なる。既存quoteのpartial UNKNOWN/full exact FAILは維持。先行aca8の `QWEN_MULTI_DIRECT_FAILURE` 有限diagnosticで実失敗stage/call数を確認可能、正式old期待値への無断緩和禁止。Python正式4fileの68履歴外 source、正確な失敗原本未取得。
- E07実機既存比較UUID fbccb4a3… read-only #8126612070 `E07_READ B=Y I=N O=L R=M S=N`。現存binding、pre-admission run_id=null/COMMAND_GATE_INCOMPLETE_RESPONSE、元request file不在でaccepted receipt照合不能。旧UUID再送不可。E07の因果診断・MiMo単体・同一Run正式条件を満たす新規認可済み比較を用いる。R2 Core正式反映・物理比較は別未達。
- 正式最新private snapshot報告 #8127032124: `4121b4cd64a524e115f944f75531e7eeb529ba9d`, tree `7de031b11f4a720931d0f13b650a64f7ea231fbf`, bundle SHA `3a9795518ae392037e24591f601aa4fe38c0b0f5587287a4e11f285906cff0f1`, 958 paths。**こちらの実原本取得は未成立。** 公開originへ未コミット原本をpushしない。既存private shareの参照だけをCodexへ要求済み (#8126935731/#8126969864/#8127031452)。同じlocal private ref更新は配送ではない。入手後、固定bundle SHA/commit/tree/958 source paths照合、正式sourceと意味・前提依存比較、exact不足hunkのみprivate隔離統合、実試験と独立レビューをDotsが引き取る。正式所有者の独自変更を保存。全正式受入未達。
