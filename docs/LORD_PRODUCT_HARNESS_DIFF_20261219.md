# 正式製品と一時 Harness の対応 2026-12-19

無断の製品反映はしていない。以下は照合結果である。

## 1. 実行正本

| 対象 | 現在の正本 | 製品 debug-ai への反映 |
|---|---|---|
| debug-ai 製品本体 | HEAD `d12ab52c` dirty 81 | 本体。Stage 2 live 修理は未反映 |
| AI Core | 本番 `ai-mimo9b` + 隔離 Cursor Lord。Harness remote `seigo-gace/ai-core` | Stage 2 live SHA `a53a4dee` は GitHub 未掲載だった |
| Stage 2 live Harness | `/tmp/ai-core-mimo-harness`。compose が host preflight を `/app/runtime/mimo_harness.py` に mount | 製品 tree に preflight なし |
| mimo_lord_skill_bridge | Harness `runtime/mimo_lord_skill_bridge.py/.js` のみ | 製品 tree に不在 |
| invocation-compiler | 製品 blob `cd2bb35b172d4e4e7c87d9fb0469b00deca0e0bd`。Harness vendor `8f20d33f` blob `d73837c610cc062824164070515bad354bdbbcc6` | 内容が一致しない |
| skill-registry | 製品 `056a69f8097c33c3076a5b876a2d6e7bd9ab9108`。vendor `509643e7ebf1f85fc2c5b2e962729ad734185cf3` | 内容が一致しない |
| role-runtime-budgets | 製品と vendor とも `ff67815aa4599efd04a5241bd43822c1aa878238` | 一致 |
| 推論 Gate/Backend | Cursor Lord Gate 18426、backend 18427。本番 Gate Restarting | 本番 Gate は未変更 |
| Cursor 接続 | 隔離 Cursor Lord。standalone worktree dirty 14 | 製品 E10 未接続 |
| 既存 Agent Loop | 製品 workflow / work-graph-execution | Stage 2 Harness 未 wire |

## 2. Harness で実証され製品未反映のもの

| 機能 | Harness 根拠 | 製品 | 統合に必要な作業 |
|---|---|---|---|
| Stage 2 preflight / length 回復 | `mimo_harness.stage2-preflight.py` SHA256 `b555ee98d2034d695ba59aaa68a940d3b3bb8df4d758f0c0e010e08feeedf9d7`。`_length_budget_retry_allowed`: tool_calls>0 または tool_calls==0 かつ reasoning_chars>0。Role 上限 1536 | 未反映 | AI Core/製品のどちらが所有するかを既存境界で決め、最小移植。無断 merge 禁止 |
| 公開契約調査文 | copy-not-writeback、Object.assign rollback、初回編集前の mutation/責務/caller 確認 | 未反映 | 同上 |
| Lord skill bridge | advisory、forced_load false。SHA256 py `b6658069...` js `905e63eb...` | 未反映 | vendor pin と NODE_PATH を製品または AI Core の既存装備経路へ接続 |
| vendor 8f20d33f | compose mount `/opt/lord-8f20d33f` | 製品現行 compiler/registry とは別 blob | 固定 SHA のまま再利用するか、現行製品関数へ読み替えるかを製品境界で判断 |
| compose stage2-git | SHA256 `9d167590...`。debug-ai node_modules を `/opt/lord-node_modules` | 製品 compose ではない | 隔離 compose のまま保全。本番 compose へ無断反映しない |
| RepoMap Aider/Tree-sitter | `mimo_repository.py`。image 内 aider `5dc9490bb` | 製品 LSP は別実装 | 既存 D3 経路との重複を避けて接続 |
| CapabilitySearch | `CapabilitySearchTool.execute` → `capability_search_payload` | 製品 skill 経路は別 | 製品 C2 へ接続するか Harness 限定かを再開後に判断 |
| 実務 runner CASE_SPEC | 27 case。L4-05 以降なし | 製品 real-debug-suite は別 | 残 23 の fixture。合格済み再実行なし |

## 3. 反映順（再開後。今回は実施しない）

1. mapping / 設計文書の GitHub 正本化（本記録）
2. `/tmp` preflight / length / 調査文
3. `mimo_lord_skill_bridge` と vendor `8f20d33f`
4. compose 配線
5. 製品 debug-ai 本体

製品 dirty 81 を一括 commit しない。

## 4. 主要 Harness 関数

- `_length_budget_retry_allowed`
- `_validate_native_stream_result`
- `CapabilitySearchTool.execute`
- `recommend_patch_skills` / `select_skills` / `compile_invocation`
- `mimo_repository` RepoMap
- `select_practical_case` / `_CASE_SPECS`

原本コピー: `docs/audit/lord-inventory-20261219/harness-src/`
差分: `docs/audit/lord-inventory-20261219/diffs/`
