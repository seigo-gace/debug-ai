# Lord 独立監査索引 2026-12-19

Issue #41 を総合入口とする。本索引は Cursor 要約ではなく、監修側が原本を取得するための経路である。

**独立監査可能な状態の完成宣言はしない。** ChatGPT が実際に資料を取得し照合するまで未完成とする。

## 1. ChatGPT 既存 GitHub 連携で取得できるもの（push 後）

| 資料 | 取得方法 |
|---|---|
| 本索引 | `docs/LORD_AUDIT_INDEX_20261219.md` on branch `work/lord-4stage-design-20261218` |
| 全体棚卸し | `docs/LORD_INVENTORY_20261219.md` |
| 完成マッピング | `docs/LORD_COMPLETION_MAPPING_V1_3.md` |
| 実務試験一覧 | `docs/LORD_PRACTICAL_TEST_TABLE_20261219.md` |
| 性能実測 | `docs/LORD_PERFORMANCE_MEASUREMENTS_20261219.md` |
| 製品と Harness 対応 | `docs/LORD_PRODUCT_HARNESS_DIFF_20261219.md` |
| 未コミット棚卸し | `docs/LORD_UNCOMMITTED_INVENTORY_20261219.md` |
| 残存計画 | `docs/LORD_REMAINING_PLAN_20261219.md` |
| 正式設計 | `docs/LORD_DEVELOPMENT_ORDER_V1_6.md` `LORD_DESIGN_V1_4.md` `LORD_DEVELOPMENT_PLAN_V1_4.md` `LORD_REASONING_SUPPORT_V1_5.md` `LORD_DESIGN_V1_3.md` `LORD_DEVELOPMENT_PLAN_V1_3.md` |
| 原本パック | `docs/audit/lord-inventory-20261219/` |
| receipt 索引 | `docs/audit/lord-inventory-20261219/receipts_index.json` |
| 試験原本 | `docs/audit/lord-inventory-20261219/evidence/` |
| Harness source | `docs/audit/lord-inventory-20261219/harness-src/` |
| 未コミット差分 | `docs/audit/lord-inventory-20261219/diffs/` |
| 製品 untracked 写し | `docs/audit/lord-inventory-20261219/product-untracked/` |
| Stage 1 原本 | `docs/audit/lord-inventory-20261219/stage1/` |
| hash | `docs/audit/lord-inventory-20261219/SHA256SUMS.json` |
| Issue #41 | https://github.com/seigo-gace/debug-ai/issues/41 |

取得手順: GitHub で repo `seigo-gace/debug-ai`、ref は push 後の branch `work/lord-4stage-design-20261218` または Issue に記す commit SHA。`get_file_contents` または `raw.githubusercontent.com/seigo-gace/debug-ai/<SHA>/...`。

## 2. 既に GitHub にあるもの

| 資料 | URL / SHA |
|---|---|
| Issue #41 | https://github.com/seigo-gace/debug-ai/issues/41 |
| 旧 mapping `d12ab52c` | https://github.com/seigo-gace/debug-ai/blob/d12ab52c08f428fa7c547acb5e76d3a7a626ec13/docs/LORD_COMPLETION_MAPPING_V1_3.md （`115634Z` なし） |
| PR115 | https://github.com/seigo-gace/debug-ai/pull/115 HEAD `53366ad3` |
| v1.5.1 旧 GitHub | https://github.com/seigo-gace/debug-ai/blob/53366ad363a3eafa525790e72d0c61ffb2b46f2d/docs/LORD_DESIGN_V1_4.md |
| Rule #16 | https://github.com/G-ACE-inc/server-core/issues/16 |

## 3. ChatGPT が取得できないもの（理由と不足監査範囲）

| 資料 | 理由 | 不足する監査 |
|---|---|---|
| Contabo の `/tmp` と `/home/admin1/...` 実パス | GitHub 連携の対象外 | ライブ process、docker、ローカル権限。パック写しで代替 |
| 本番/常駐 container の現在ログ全文 | 本パックに未収録。Gate は変更していない | Runtime 現況の独立再観測 |
| skillload checkpoints 7 files | Permission denied | 当該未完了 dir の checkpoint 本文。grade なしのため合否対象外 |
| Phase B 11GB bench 全体 | 容量。results と gap/ledger はパック収録 | 生 llama-bench 全ファイル |
| Notion 正本 | SERVER_AI の必須取得経路ではない。GitHub 文書を正とする | Notion 側表記差 |
| Project #1 Current item | NOT_VERIFIED | Project 上の Current 状態 |

## 4. 追跡関係

正式要求（v1.3/v1.5.1/v1.6、4 責務、7 能力、14 能力、16 ID、22 試験、A〜G）
→ 開発項目（棚卸し §7）
→ 実装ファイル・関数（mapping §1/§5、製品と Harness 対応表）
→ 公開資産（mimoagent `c3df8469`、Lord `8f20d33f`、Aider `5dc9490bb`、llama.cpp b13409）
→ 試験（実務試験一覧、原 22 は正式未充足）
→ 保存原本（audit pack）
→ 独立評価（`independent_grade.json`）
→ 正式受入（0/4 0/7 0/16 1/22 0/7）
→ 残存作業（残存計画）

対応不明は未確認と明記する。

## 5. 固定版（棚卸し時点）

- 設計 worktree 開始 HEAD `36fe4b4575b3615c2a8dc9650a36c3b98587a949`
- 製品 HEAD `d12ab52c08f428fa7c547acb5e76d3a7a626ec13`
- Harness HEAD `a53a4dee56a805ba79490a307630e8d86296371e`
- preflight SHA256 `b555ee98d2034d695ba59aaa68a940d3b3bb8df4d758f0c0e010e08feeedf9d7`
- 最新 practical `115634Z` public/holdout PASS
- push 後の監査 commit SHA は Issue #41 コメントに記す
