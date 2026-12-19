# 未コミット変更の棚卸し 2026-12-19

破棄していない。一括 commit していない。原本は `docs/audit/lord-inventory-20261219/diffs/` と `product-untracked/`。

## 1. 製品 debug-ai（81 path）

branch `fix/debugai-scout-diagnosis-handoff-20261016` HEAD `d12ab52c08f428fa7c547acb5e76d3a7a626ec13`

### 製品コード
- M `Dockerfile` `package.json`
- M `server/adapters/ai-core.js` `command-model-gate.js` `osv.js`
- M `server/chat/develop-lane.js`
- M `server/command-module/index.js` `work-graph.js`
- M `server/control/completion-gate.js` `invocation-compiler.js` `model-ab-benchmark.js` `read-only-tool-runtime-base.js` `role-contracts.js` `role-prompt-evidence.js` `runtime-packets.js` `sandbox-patch-candidate.js` `sandbox-runtime.js` `sandbox-sidecar.js` `sandbox-verification.js` `skill-procedures.js` `skill-registry.js` `tool-loop.js` `work-graph-execution.js`
- M `server/control/role-work-item/adapter.js` `durable-store.js` `model-step.js`
- M `server/gates.js` `http.js` `patch-service.js` `role-modules/index.js` `workflow.js`
- ?? `server/adapters/native-tool-call-compat.js`
- ?? `server/control/candidate-artifact-accumulator.js` `candidate-composer.js` `candidate-edit-strategy.js` `candidate-mechanical-repair.js` `candidate-recovery-projection.js` `capability-envelope.js` `capability-gap.js` `mimo-harness-receipt.js` `prompt-composition.js` `static-analysis-runtime.js`

### テスト
- M `server/tests/` 18 files
- ?? `server/tests/` 11 files

### 設計
- M `docs/CODEGEN_RELIABILITY_DESIGN_DELTA.md` `CODEGEN_SANDBOX_SNAPSHOT_DESIGN_DELTA.md` `LORD_COMPLETION_MAPPING_V1_3.md` `LORD_CURSOR_MAPPING_V1_3.md`
- 製品 mapping は 117640 bytes。`115634Z` を含まない。

### 証跡
- 製品 porcelain に evidence dir は無い。Stage 2 証跡は Harness 側。

### その他
- ?? `.codex-mimo-edit/`
- ?? `package-lock.json`
- ?? `server/control/candidate-composer.js.orig` `server/workflow.js.orig`

`git diff` は 53 files、監査コピー `diffs/product.diff`。

## 2. 設計 worktree

branch `work/lord-4stage-design-20261218` HEAD `36fe4b45`

- M `README.md` `docs/LORD_COMPLETION_MAPPING_V1_3.md` `docs/LORD_DESIGN_V1_3.md` `docs/LORD_DEVELOPMENT_PLAN_V1_3.md`
- ?? v1.4 設計/計画、v1.5 推論支援、v1.6 順序、role lock、stage1 計画
- 本棚卸しで追加: 監査文書と `docs/audit/lord-inventory-20261219/`

設計 mapping は棚卸し追記後 210319 bytes、sha256 `a19bca718c10661ff54797d462f86906190f0c073453a7e623fe9b0f56556928`。追記前は 207375 bytes / `166101c9...`。

## 3. Stage 2 live Harness（83 path）

HEAD `a53a4dee` dirty 83。分類:

- 製品相当コード: M `runtime/mimo_capabilities.py` `mimo_harness.py` `mimo_public_context.py` `mimo_public_inference.py` および Stage 1 runner 群。?? preflight、bridge、practical runner、vendor、entrypoint
- テスト: M/?? `tests/test_*`
- 設計: なし
- 証跡: ?? `evidence/stage2_practical_*` ほか
- その他: ?? compose、preservation lock

原本: `diffs/harness_porcelain.txt` `diffs/harness.diff` `harness-src/`

## 4. Cursor Lord standalone（14 path）

- M runtime/model_gate、preflight、runner、capabilities、entrypoint、capabilities test
- ?? compose.cursor-lord.yml、policy、scripts、tests、`.cursor-lord-gate-state/`、https evidence

原本: `diffs/standalone_porcelain.txt` `diffs/standalone.diff`

## 5. 取得制限

- skillload candidate checkpoints 7 files は Permission denied。`UNREADABLE_PATHS.json` に記録。当該 dir は grade なしで評価対象外。
- `/tmp` と local worktree は ChatGPT から直接読めない。本パックを GitHub に載せた後に限り取得可能。
