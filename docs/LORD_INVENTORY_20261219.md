# Lord 全体棚卸し 2026-12-19 21:30 JST 命令

本資料は Master の一時中断・全体棚卸し命令に対する正式記録である。個別試験の合格数を Lord 全体の完成率にしない。正式受入は **0/4 責務、0/7 能力、0/16 開発ID、1/22 試験（E02 限定）、0/7 A〜G** のまま据え置く。独立監査可能な状態の完成宣言はしない。ChatGPT/Gemini が原本を実際に取得・照合するまで、監査成立とは扱わない。

実行中の Stage 2 live 試験は棚卸し開始時点で存在しなかった。最新 evidence は `stage2_practical_l4_01_20261219T115634Z` で終端済み。常駐 Cursor Lord、本番 `ai-mimo9b`、本番 Gate は停止・再起動していない。

関連資料:

- [監査索引](./LORD_AUDIT_INDEX_20261219.md)
- [完成マッピング](./LORD_COMPLETION_MAPPING_V1_3.md)
- [実務試験一覧](./LORD_PRACTICAL_TEST_TABLE_20261219.md)
- [性能実測](./LORD_PERFORMANCE_MEASUREMENTS_20261219.md)
- [製品とHarness差分](./LORD_PRODUCT_HARNESS_DIFF_20261219.md)
- [未コミット棚卸し](./LORD_UNCOMMITTED_INVENTORY_20261219.md)
- [残存開発計画](./LORD_REMAINING_PLAN_20261219.md)
- 原本パック `docs/audit/lord-inventory-20261219/`

## 1. 正本と版

| 対象 | 版 | GitHub 取得 |
|---|---|---|
| 現行順序 | [v1.6](./LORD_DEVELOPMENT_ORDER_V1_6.md) | 本記録時点では設計 branch 未 push。push 後に取得可能にする |
| 継承仕様 | [設計 v1.5.1](./LORD_DESIGN_V1_4.md) / [計画 v1.5.1](./LORD_DEVELOPMENT_PLAN_V1_4.md) / [推論支援 v1.5.1](./LORD_REASONING_SUPPORT_V1_5.md) | 同上。GitHub 上の旧 v1.5.1 は PR115 HEAD `53366ad3` |
| 履歴・原受入 | [設計 v1.3](./LORD_DESIGN_V1_3.md) / [計画 v1.3](./LORD_DEVELOPMENT_PLAN_V1_3.md) | GitHub `d12ab52c` および `8f20d33f` に旧版あり |
| 設計 worktree | `/home/admin1/projects/debug-ai/.worktrees/lord-4stage-design-20261218` branch `work/lord-4stage-design-20261218` HEAD `36fe4b4575b3615c2a8dc9650a36c3b98587a949` | 棚卸し開始時 GitHub 404 |
| 製品 debug-ai | branch `fix/debugai-scout-diagnosis-handoff-20261016` HEAD `d12ab52c08f428fa7c547acb5e76d3a7a626ec13` dirty 81 | PR115 HEAD は `53366ad3` で local より古い |
| Stage 2 live Harness | `/tmp/ai-core-mimo-harness` branch `codex/main/mimo-harness` HEAD `a53a4dee56a805ba79490a307630e8d86296371e` dirty 83 | SHA `a53a4dee` は GitHub 404 |
| Cursor Lord standalone | `/home/admin1/projects/ai-core/.worktrees/mimo-stage2-standalone-20261219` branch `stage2-clean-20261219` HEAD `6814642b` dirty 14 | 未 push |
| Rule #16 | `updated_at` 2026-10-29T22:20:49Z | 取得済み |
| Issue #41 body | `updated_at` 2026-12-19T11:06:26Z。本文は陳腐 | 取得済み |
| Project #1 Current | NOT_VERIFIED | item Current 未取得 |

## 2. 旧 17 ID と現行 16 ID

v1.3 計画は **17 作業 ID（本体 16、F1 後続）**。2026-12-13 Master 確定で **F1 専用アプリは廃止・凍結・削除**。現行正式リストは次の 16 ID である。

`A1 A2 A3 B1 B2 C1 C2 C3 C4 D1 D2 D3 E1 E2 E3 F2`

F1 は履歴のみ。本体完成の分母に入れない。受入条件の削減ではない。v1.5.1 / v1.6 は原 16 ID、原 22 試験、A〜G を継承する。

## 3. Stage 1〜4

| 段階 | 正式完成条件（v1.6） | 現状 | 正式完成 |
|---|---|---|---|
| Stage 1 MiMo 最大性能化 | 精度・速度・思考効率・資源効率が揃って最大化 | S1-2 16/16、Q4_K_M 維持、thinking_tokens ABSENT、反証/自己修正 NOT_EVIDENCED、複数条件 PARTIAL。速度のみでは未完成 | **未完成** |
| Stage 2 開発能力装備 | 装備した Tool/Skill/知識で調査〜実装・Debug・検証を実用精度で完遂 | corpus 50 のうち CASE_SPEC 27。最新有効 27/27 独立採点 PASS。未実施 23。製品未反映 | **未完成** |
| Stage 3 Cursor 実用完成 | Cursor 等から実開発を実用精度・速度で完遂 | Cursor Lord Gate 18426 は隔離接続として稼働。E10 正式受入なし | **未着手（正式）** |
| Stage 4 自律 Loop | 長時間継続、失敗復帰、独立評価後の次作業 | 既存 Agent Loop は製品 tree に存在するが Stage 2 Harness 未接続。E07/E08/E14 正式未受入 | **未着手（正式）** |

mapping §10.2 の 2026-12-19 03:20「第1段階区切り」は旧局所判定であり、現行 v1.6 の Stage 1 完成条件を置換しない。

## 4. Lord の 4 責務

| 責務 | 製品 Source | Stage 2 実証 | 正式受入 |
|---|---|---|---|
| 司令塔・設計計画 | `command-module/index.js` `work-graph.js` `workflow.js` | Stage 2 実務は Patch 修理に限定。R1/E01 正式未達 | 0 |
| 調査 | code-scout / researcher adapters、LSP、evidence-search | Harness に `repo_map` / `read` / `grep`。JS fixture の LSP は `LSP_ADAPTER_UNAVAILABLE`。R2/R4 正式未達 | 0 |
| 開発 | patch-engineer、sandbox-patch-candidate、patch-service | Stage 2 で corpus 修理の個別 PASS。R6/E03 正式未達 | 0 |
| 独立レビュー | local-reviewer、completion-gate | Stage 2 の独立採点は Lead による public/holdout。MiMo 以外 Reviewer の正式 R7 未達 | 0 |

正式 **0/4**。

## 5. Lord の 7 能力

| 能力 | 対応試験 | 現状 |
|---|---|---|
| 企画設計 | R1/E01/E12 | 製品経路あり。正式実モデル受入未実施 |
| 開発計画 | R1/E12 | 同上 |
| 内部調査 | R2 | Harness RepoMap は一部 case で使用。正式 R2 未受入 |
| 外部調査 | R4/E06 | Stage 2 corpus 修理の対象外。正式未受入 |
| コード生成 | R6/E01/E02 | E02 のみ既存限定正式受入。最新版全体へ転用しない |
| Debug・修正 | R3/R5/R6/E03/E07 | Stage 2 個別 PASS あり。正式 22 試験未充足 |
| 独立意味評価 | R7 | Lead 再採点はある。正式独立 Reviewer 受入なし |

正式 **0/7**。

## 6. MiMo の 14 開発能力

出典: [推論支援 v1.5.1](./LORD_REASONING_SUPPORT_V1_5.md) §。

| 能力 | Phase A | Stage 2 個別証拠 | 完成判定 |
|---|---|---|---|
| 要求理解 | 正式合格 5/14 の一部 | corpus task を読んで修理する間接証拠 | 正式未完成 |
| 内部調査 | 合格対象外 | 一部 `repo_map`/`read`/`grep`。再読残存 | 未完成 |
| 技術判断 | 合格対象外 | 未実証 | 未完成 |
| 設計理解 | 合格対象外 | L4-01 初回は公開試験だけで停止。是正後 PASS は個別 | 未完成 |
| 実装計画 | 合格対象外 | 未実証 | 未完成 |
| コード生成 | Phase A 合格。第2段階証拠 | 多数の個別修理 PASS | 正式未完成 |
| Debug | Phase A 合格。第2段階証拠 | L1〜L4 個別 PASS | 正式未完成 |
| テスト | Phase A 合格。第2段階証拠 | public/holdout 独立採点 | 正式未完成 |
| 品質改善 | 合格対象外 | 未実証 | 未完成 |
| 性能改善 | 合格対象外 | 同条件比較なし | 未検証 |
| 自己検証 | 合格対象外 | 公開 PASS 後の追加確認が一部。holdout 初回 FAIL あり | 未完成 |
| 知識活用 | 合格対象外 | Skill 使用は case 依存。強制 load なし | 未完成 |
| 推論効率 | Phase A 合格。第1段階再利用 | cache_read は取得。thinking_tokens ABSENT | 未完成 |
| 継続判断 | 合格対象外 | Harness 内 length 回復のみ。Agent Loop 未接続 | 未完成 |

Phase A 5/14 は Stage 1 完成証拠ではない。

## 7. 正式 16 開発項目（11 項目）

各項目の状態語: 実装済み / 部分実装 / 未実装 / 未検証 / 正式受入済み。製品 dirty 81 は未コミットのため、GitHub HEAD と local dirty を分ける。

### A1 共通受付・同一 Run 復帰
1. 目的/完成: UUID 受付、原要求保持、同一 Run 復帰。E08/E14。
2. 実装: `personal-development-api.js` `run-authority.js` `http.js` が製品 tree に存在。dirty に `http.js`。
3. 場所: 製品 `/home/admin1/projects/debug-ai` HEAD `d12ab52c`。関数は mapping §1。
4. 公開資産: 既存 Lord 実装。Stage 2 Harness は未使用。
5. 正式製品反映: 製品 tree に存在するが dirty。GitHub PR115 は `53366ad3`。
6. Harness のみ: なし。
7. 試験: E08/E14 正式未受入。既存 E02 は A1 受入ではない。
8. 未実装/未検証: 通信断・再起動の正式実証。
9. 問題: 製品 dirty と GitHub の乖離。
10. 残作業: Stage 4 で既存 RunAuthority を接続し E08/E14。
11. 依存: C3、F2。

状態: 部分実装 / 正式未受入。

### A2 Cursor/MCP/CLI 入口
1. 目的: 既存 MCP/CLI から実成果回収。E10。
2. 実装: `bin/debugai.js` `bin/debugai-mcp.mjs` `mcp/server.mjs`。
3. 場所: 製品 tree。
4. 公開資産: 既存 MCP。
5. 反映: 製品に存在。Cursor Lord 隔離 Gate は別経路。
6. Harness のみ: Cursor Lord 18426 は開発用隔離。製品 E10 ではない。
7. 試験: E10 未実施。
8. 未検証: Master 日本語依頼が指示役経由で実コードへ到達すること。
9. 問題: Stage 3 未着手。
10. 残作業: Stage 2 実用完成後に既存入口で E10。
11. 依存: B2、E3、Stage 2。

状態: 部分実装 / 未検証。

### A3 物理モデルと資源
1. 目的: 4 物理 ID、3 常駐+DASD、資源。E00/E09/E13。
2. 実装: model-profiles、ai-core adapter、lease。
3. 場所: 製品 + AI Core。Cursor Lord backend 18427 cpuset 0-7。本番 `ai-mimo9b` cpuset 0-4 healthy。
4. 公開資産: llama.cpp b13409（Cursor Lord image）。
5. 反映: 本番 Gate は Restarting `SHARED_PARENT_BUDGET_INVALID`。変更していない。
6. Harness のみ: 隔離 Cursor Lord。
7. 試験: E00/E09/E13 正式未受入。4B `ai-qwen38` `ai-deepseek4b` は Up unhealthy。`ai-dasd4b` Exited。
8. 未検証: DASD load/解放、E09 3/4 同時。
9. 問題: 本番 Gate 障害。Stage 1 測定の必須条件ではない。
10. 残作業: Master 承認後の Gate 切り分け。E00 正式。
11. 依存: D1、F2。9B 排他。

状態: 部分実装 / 未検証。

### B1 GitHub/Host 委任
1. 目的: GPT/Host が同一 ID で実開発を回収。E11。
2. 実装: server-command-request、gitops-request、actions-artifact-evidence。
3. 場所: 製品 tree。
4. 公開資産: server-core Host。
5. 反映: 既存。
6. Harness のみ: なし。
7. 試験: E11 正式未受入。
8. 未検証: GPT が手動転記なしで成果取得。
9. 問題: 最新 local 原本が GitHub 未掲載だった。
10. 残作業: 本監査パック公開後の独立取得。E11 は Stage 3/4。
11. 依存: A1、E3。

状態: 部分実装 / 未検証。

### B2 7 能力の直接成果
1. 目的: 7 能力を直接呼び実成果を返す。
2. 実装: role-modules、personal-development-api、develop-lane。dirty。
3. 場所: 製品。
4. 公開資産: 既存 role。
5. 反映: dirty。
6. Harness のみ: Stage 2 は実質 Patch 修理。
7. 試験: R1〜R7 正式未受入。
8. 未検証: 能力ごとの直接入口。
9. 問題: 個別 corpus PASS を 7 能力完成としない。
10. 残作業: 各能力の直接成果と独立評価。
11. 依存: C2、E2。

状態: 部分実装 / 正式未受入。

### C1 設計計画・依存
1. 目的: 設計 8・計画 9、依存 graph。R1/E01/E04/E05/E12。
2. 実装: command-module、work-graph、workflow。dirty。
3. 場所: 製品。
4. 公開資産: 既存。
5. 反映: dirty。
6. Harness のみ: なし。
7. 試験: R1/E01 正式未達。旧 E01 報告は正式受入にしない。
8. 未検証: 現行契約での実モデル納品。
9. 問題: 旧 Run と現行 Stage 2 を混同しない。
10. 残作業: Stage 2 後の原 E01/R1。
11. 依存: C2/C3/C4。

状態: 部分実装 / 未検証。

### C2 Skill/Tool/役割 binding
1. 目的: 固有推論と実 Tool。
2. 実装: 製品 `invocation-compiler.js` hash `cd2bb35b`、`skill-registry.js` hash `056a69f8`。Harness は vendor `8f20d33f` の compiler `d73837c6` / registry `509643e7` を bridge 経由で advisory 利用。
3. 場所: 製品 dirty。Harness `runtime/mimo_lord_skill_bridge.py/.js`。
4. 公開資産: Lord 固定 `8f20d33f`、mimoagent `c3df8469`。
5. 反映: bridge は製品 tree に無い。
6. Harness のみ: bridge、CapabilitySearchTool → `capability_search_payload`。
7. 試験: 契約試験あり。選択品質は回数では判定しない。
8. 未接続: 製品 Stage 2 経路。
9. 問題: keywordScore は単語 +20 のまま。
10. 残作業: 製品統合。強制 load はしない。
11. 依存: D3、E1。

状態: 部分実装（Harness） / 製品未反映。

### C3 個別成果・継続・復帰
1. 目的: Work 継続、同一 Run 修正。E07/E08。
2. 実装: work-graph-execution、role-work-item、durable-workflow-stage。dirty。
3. 場所: 製品。
4. 公開資産: 既存。
5. 反映: dirty。Harness 未接続。
6. Harness のみ: length 回復は出力予算回復であり C3 完成ではない。
7. 試験: E07 旧失敗原本あり。正式未受入。
8. 未接続: Stage 2 と Agent Loop。
9. 問題: Stage 1/2 正式受入前に Stage 4 を主作業にしない。
10. 残作業: Stage 4。
11. 依存: A1、C4。

状態: 部分実装 / 未接続。

### C4 生成・Debug・独立試験
1. 目的: 実候補、隔離試験、独立評価。
2. 実装: sandbox-patch-candidate、sandbox-verification、completion-gate。dirty。untracked candidate-* 。
3. 場所: 製品。
4. 公開資産: 既存 Sandbox。
5. 反映: dirty。Stage 2 採点は Harness 外の public/holdout。
6. Harness のみ: fixture 修理と Lead 独立採点。
7. 試験: Stage 2 個別 PASS。R6/R7/E01〜E05 正式未充足。
8. 未検証: 製品 completion-gate 経由の正式納品。
9. 問題: 公開 PASS だけで停止した初回 L4-01。
10. 残作業: 残 corpus と原 R6/E03。
11. 依存: E1、E2。

状態: 部分実装 / 正式未受入。

### D1 品質付き速度と資源
1. 目的: 同品質総時間、CPU/RAM。E09/E13。
2. 実装: role-runtime-budgets hash 製品と vendor とも `ff67815a`。work-graph-execution dirty。
3. 場所: 製品 + Harness。
4. 公開資産: llama.cpp。
5. 反映: 製品 budgets は既存。Stage 2 計測は Harness receipt。
6. Harness のみ: effort 768、length 回復 1536。
7. 試験: cache_read は取得。thinking_tokens ABSENT。異課題 wall 比較禁止。
8. 未検証: 同品質 30% 改善、E13。
9. 問題: claimed_applied false。
10. 残作業: Stage 1 思考予算の真正適用。同条件性能比較。
11. 依存: A3、Stage 1。

状態: 部分実装 / 未検証。

### D2 Jev/fern
1. 目的: 既存互換限定判断。E13。
2. 実装: command-model-gate dirty。
3. 場所: 製品。
4. 公開資産: 既存 Jev/fern。
5. 反映: dirty。
6. Harness のみ: 未使用。
7. 試験: E13 未実施。
8. 未検証: 品質付き比較。
9. 問題: 未測定を改善としない。
10. 残作業: E13。
11. 依存: D1。

状態: 部分実装 / 未検証。

### D3 原文・検索・Context
1. 目的: LSP/原文/Context。R2/R4/E06/E13。
2. 実装: 製品 typescript-lsp、evidence-search。Harness `mimo_repository.py` SHA256 `493b3f5f...`。Aider/Tree-sitter は image 内 `5dc9490bb`。
3. 場所: 製品 + Harness。
4. 公開資産: Aider RepoMap、Tree-sitter、grep_ast。
5. 反映: Harness 再利用。製品 D3 は既存経路。
6. Harness のみ: Stage 2 repo_map。
7. 試験: 一部 case で repo_map 使用。JS LSP は unavailable。
8. 未検証: 正式 R2/R4。
9. 問題: host Python に aider/tree_sitter なし。実行は container。
10. 残作業: 正式調査試験。再読削減は同条件未証明。
11. 依存: C2。

状態: 部分実装。

### E1 corpus と独立 holdout
1. 目的: 原 oracle、実成果。
2. 実装: `scripts/real-debug-corpus.json` 50 件。Harness CASE_SPEC 27。
3. 場所: 製品 corpus。Harness runner。
4. 公開資産: 既存 real-debug。
5. 反映: corpus は製品。実行は Harness。
6. Harness のみ: fixture と独立採点。
7. 試験: 最新有効 27 PASS。未実施 23。正式 22 試験とは別集合。
8. 未実施: L1-04..10、L4-05..10、L5-01..10。
9. 問題: L4-05 fixture/CASE_SPEC なし。
10. 残作業: 残 23 の fixture 準備と未実施 live。合格済み再測定禁止。
11. 依存: C4、Stage 2。

状態: 部分実装。

### E2 7 能力の実モデル受入
1. 目的: 実モデル成果と独立採点。
2. 実装: review-saved-*、local-reviewer。
3. 場所: 製品。
4. 公開資産: 既存。
5. 反映: 既存。
6. Harness のみ: Lead 独立採点。
7. 試験: 正式 0/7。
8. 未検証: 原 R1〜R7。
9. 問題: Stage 2 PASS を E2 受入にしない。
10. 残作業: 原試験の正式実施。
11. 依存: B2、C4。

状態: 未検証（正式）。

### E3 実入口と納品
1. 目的: API/MCP/Cursor/GitHub で成果回収。
2. 実装: personal-development-api、CLI、MCP。
3. 場所: 製品。
4. 公開資産: 既存。
5. 反映: 既存。
6. Harness のみ: なし。
7. 試験: E10/E11/E12 未受入。
8. 未検証: 実入口完遂。
9. 問題: Stage 3 未着手。
10. 残作業: Stage 3。
11. 依存: A2、B1、B2。

状態: 部分実装 / 未検証。

### F2 正式配備
1. 目的: 認可後の実機 readback と復帰。
2. 実装: compose、Dockerfile dirty、live-runtime-readback。
3. 場所: 製品。本番 `debug-ai-debug-ai-1` は触っていない。
4. 公開資産: Docker Compose。
5. 反映: 正式配備なし。
6. Harness のみ: 隔離 compose。
7. 試験: G 未受入。
8. 未実施: 正式採用。
9. 問題: Master 承認境界。
10. 残作業: 全受入後。
11. 依存: 16/16、22/22、A〜G。

状態: 未実施（正式配備）。

## 8. 原 22 試験

| ID | 正式受入 | 備考 |
|---|---|---|
| R1 | 未受入 | Stage 2 corpus ではない |
| R2 | 未受入 | 旧 R2 残作業は履歴。現行正式未達 |
| R3 | 未受入 | |
| R4 | 未受入 | |
| R5 | 未受入 | |
| R6 | 未受入 | Stage 2 修理は R6 正式代替ではない |
| R7 | 未受入 | |
| E00 | 未受入 | |
| E01 | 未受入 | 旧報告あり。正式未転用 |
| E02 | **限定正式受入を保持** | 最新版全体合格に転用しない |
| E03 | 未受入 | 旧 L4/L5 未達を外さない |
| E04 | 未受入 | |
| E05 | 未受入 | |
| E06 | 未受入 | |
| E07 | 未受入 | 旧失敗原本保全 |
| E08 | 未受入 | |
| E09 | 未受入 | 3/4 同時条件未決 |
| E10 | 未受入 | |
| E11 | 未受入 | |
| E12 | 未受入 | |
| E13 | 未受入 | |
| E14 | 未受入 | |

正式 **1/22（E02 限定）**。

## 9. A〜G

| ID | 原条件 | 現状 |
|---|---|---|
| A | 4 モデル単独 API、3 常駐+DASD、物理 ID、資源 | 未受入。本番 9B healthy。4B 一部 unhealthy/Exited。Gate Restarting |
| B | 4 責務 7 能力の実成果と独立評価 | 未受入 |
| C | Cursor/VS Code/API/GPT 実利用 | 未受入。隔離 Cursor Lord は開発接続 |
| D | 実開発課題の独立試験 | 未受入。E02 限定のみ既存 |
| E | 重複 0、欠落 0、許可外 0、虚偽完了 0、復帰 | 未受入 |
| F | 品質付き高速化 | 未受入。未測定改善は未検証 |
| G | 正式配備 readback | 未受入 |

正式 **0/7**。

## 10. Agent Loop・Cursor・4B/9B

- 既存 Agent Loop: 製品 `workflow.js` `work-graph-execution.js`。Stage 2 Harness 未接続。Stage 4 対象。
- Cursor: 隔離 Gate `127.0.0.1:18426` pid は棚卸し時点で LISTEN。backend container `cursor-lord-mimo9b-dev` healthy、cpuset 0-7、host 18427。製品 E10 未受入。
- 9B: 本番 `ai-mimo9b` healthy。Stage 2 live は Cursor Lord 常駐を再利用。9B 排他。
- 4B: 補助。`ai-qwen38`/`ai-deepseek4b` Up unhealthy。`ai-qwen35`/`ai-dasd4b` Exited。Stage 1 完成の前提にしない。
- 最大 3 系列方針は維持。今回は中断中のため新規系列を起動しない。

## 11. 現在の障害

1. Stage 1 残ギャップ: thinking_tokens ABSENT、思考予算真正適用未証明、反証/自己修正 NOT_EVIDENCED。
2. Stage 2 残 corpus 23 件未実施。L4-05 以降 fixture 未作成。
3. Harness 修理が製品 debug-ai に未反映。
4. 設計 branch と Harness SHA が棚卸し開始時 GitHub 未掲載。
5. 本番 Gate Restarting。変更禁止のまま切り分けのみ。
6. 正式 16 ID / 22 試験 / A〜G がほぼ未受入。
7. Issue #41 本文が 11:06Z で停止し、L3-01 以降が未記録だった。

## 12. 再開地点と保全対象

再開は Master 命令後のみ。保全:

- 製品 dirty 81 path
- 設計 worktree dirty 文書
- `/tmp/ai-core-mimo-harness` dirty 83 path と全 evidence
- Cursor Lord standalone dirty 14
- Stage 1 Phase A/B 原本
- 合格済み evidence dir（再測定禁止）

次の開発作業候補（再開後、今は実行しない）: 製品未反映分の統合準備、残 Stage 2 corpus の fixture、Stage 1 残ギャップ。合格済み live の反復はしない。
