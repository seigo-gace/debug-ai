# Lord 推論性能・開発効率 実測一覧 2026-12-19

原則: 異なる課題の wall を直接比較して高速化と断定しない。thinking_tokens が無い場合は **ABSENT**。0 や推定値で埋めない。未測定は未検証。

原本: `docs/audit/lord-inventory-20261219/stage1/` および `evidence/*/harness_receipt.json`。

## 1. Stage 1

| 項目 | 改善前 | 改善後 / 実測 | 未解決 |
|---|---|---|---|
| 推論精度 | Phase A 36 保全 | S1-2 Q4_K_M direct **16/16** `20261218T150628Z`。Q4_0 **14/16** `153516Z`。Q4_K_M 維持 | 複数条件 PARTIAL。反証/自己修正 NOT_EVIDENCED |
| 推論速度 | 履歴 `042253Z` 等 | 条件付き t6/t8 観測あり。恒常最適ではない | `042253Z` の PSI/swap/RSS は UNKNOWN。速度 suite 再測定禁止 |
| 思考予算の真正適用 | Gate/Harness 送信 ABSENT | CLI `--reasoning-budget 32` は 15/16 で NOT ADOPTED。claimed_applied false | 真正適用は未証明 |
| 動的思考量 | 未接続 | B disposable は CONNECTED_NOT_MEASURED | 未検証 |
| 長時間思考 | 未完成 | checkpoint/compaction/continuation 比較あり。`013700Z` 無圧縮 6/6 | 実用接続未完成 |
| Context/圧縮 | 未完成 | local compaction `011800Z` 7715→763 保全 | 総時間込みの採用未確定 |
| KV cache | 測定 dir に timings.cache_n 記録 | S1-2 timings PRESENT | 製品経路の正式比較未実施 |
| 推論支援 CoT/PS/PS+ | S1-2 16/16 | S1-5 全 NOT ADOPTED | 再測定禁止 |
| thinking_tokens | ABSENT | ABSENT | 0 埋め禁止 |
| CPU/メモリ | S1-2/S1-5/Q4_0 で resources 記録 | 151836Z は after_teardown なし | 042253Z UNKNOWN |

再測定禁止: Phase A 36、Phase B ledger、S1-2 `150628Z`、S1-5 `151836Z`、Q4_0 `153516Z`、confounded `154746Z`。

## 2. Stage 2 実務 receipt から取得できる計測

全 39 evidence dir の token_usage に `thinking_tokens` キーは無く、本表は ABSENT とする。usage キーは `input_tokens` `output_tokens` `cache_read_tokens` `cache_creation_tokens` `quality_output_tokens` `consumed_output_tokens`。

代表（最新有効 PASS。異課題比較ではない）:

| case | dir | wall s | steps | input | cache_read | output | thinking_tokens |
|---|---|---|---|---|---|---|---|
| L3-01 是正後 | `110604Z` | 350.8 | 8 | 73526 | 71029 | 1567 | ABSENT |
| L3-03 是正後 | `111220Z` | 1513.5 | 13 | 170173 | 165283 | 6107 | ABSENT |
| L4-01 是正後 | `115634Z` | 1168.6 | 9 | 102852 | 97015 | 4209 | ABSENT |
| L4-04 | `103625Z` | 716.1 | 6 | 63479 | 61015 | 2516 | ABSENT |

全件は [実務試験一覧](./LORD_PRACTICAL_TEST_TABLE_20261219.md)。

## 3. 項目別判定

| 対象 | 実測 | 判定 |
|---|---|---|
| 推論速度 | Stage 1 条件付き測定。Stage 2 は課題ごと wall | 同品質同条件の高速化率は未確定 |
| 推論精度 | S1-2 16/16。Stage 2 最新有効 27 PASS | Stage 1/2 とも正式完成ではない |
| 思考予算真正適用 | claimed_applied false。thinking_tokens ABSENT | 未検証 |
| 動的思考量 | Harness effort は構造信号で初期 640/768。単語依存の交絡記録あり | 真正思考予算ではない |
| 長時間思考 | L3-03/L4-01/L4-04 で length 後の長 step。最長 step は predicted_ms 支配 | tool 時間の独立計測 UNKNOWN |
| Context 圧縮 | Stage 1 compaction 比較。Stage 2 receipt に cache_read | 正式採用未確定 |
| KV cache | cache_read_tokens は receipt に存在 | 改善前後の同条件比較は未実施 |
| Tool 選択 | invoked_tool_names を原本保存 | 初回適切選択の正式採点は未完 |
| Skill 活用 | 一部 case で skill_search/load。L4-04 は Skill 0 で PASS | 回数を品質としない。21:02 B |
| Repository 調査 | repo_map は case 依存。LSP JS は unavailable | 正式 R2 未受入 |
| 設計理解・影響分析 | L4-01 初回 holdout FAIL。是正後 copy 適用 PASS | 個別証拠。能力完成ではない |
| 初回修正精度 | 一部 case は初回誤り後に修正 | 正式指標未固定 |
| 自己検証・失敗回復 | length 回復、read gate 失敗後再読 | 失敗予防とは別 |
| 開発完遂時間 | 各 dir の wall を保存 | 異課題比較禁止。L2-07 1017.8s と L2-08 311.2s は正式高速化率にしない |
| CPU/メモリ/4B/9B | Cursor Lord cpuset 0-7。本番 9B 0-4。Stage 1 resources 一部保存 | E09/E13 正式未実施 |

## 4. 21:02 時間内訳（保存原本再読）

- L3-03 `111220Z` 最長 metric i=6 wall 204.563s、predicted_ms 195449 支配
- L4-04 `103625Z` 最長 i=1 wall 205.527s、predicted_ms 205036 支配
- L4-01 `115634Z` 最長 i=8 wall 305.875s、predicted_ms 263954 支配
- tool 実行時間の独立計測は UNKNOWN
- thinking_tokens ABSENT

## 5. 未検証の改善主張

次は実測不足のため未検証とする。

- Skill 強制や調査 tool 削減による完成時間の相乗効果
- length 回復を思考予算適用とみなすこと
- 異なる corpus 間の wall 短縮
- 製品反映後の性能
