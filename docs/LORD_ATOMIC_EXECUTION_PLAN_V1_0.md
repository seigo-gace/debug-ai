# Lord 単発実行計画 v1.0 — 2026-12-19

**履歴版。現行正本ではない。** 現行正本は [v1.1](./LORD_ATOMIC_EXECUTION_PLAN_V1_1.md)。本ファイルは commit [`25055cab9666441c226c6248ff85ee0eab0bb7fc`](https://github.com/seigo-gace/debug-ai/blob/25055cab9666441c226c6248ff85ee0eab0bb7fc/docs/LORD_ATOMIC_EXECUTION_PLAN_V1_0.md) の内容を履歴として保持する。以下の本文は v1.0 登録時の記録であり、現行実行計画ではない。

本書は、既存正式設計を維持したまま、達成目標付きの単発実行単位を固定する下位計画である。新規製品機能 ID ではない。正式受入条件は変更しない。本書単独では合格としない。

現行順序は [v1.6](./LORD_DEVELOPMENT_ORDER_V1_6.md)。完成索引は [mapping v1.3](./LORD_COMPLETION_MAPPING_V1_3.md)。推論支援は [v1.5.1](./LORD_REASONING_SUPPORT_V1_5.md)。棚卸し基準は commit [`17983807ca6493baba6280072ebbba8d462267aa`](https://github.com/seigo-gace/debug-ai/commit/17983807ca6493baba6280072ebbba8d462267aa) と [Issue #41 棚卸し記録](https://github.com/seigo-gace/debug-ai/issues/41#issuecomment-7867222469)。残存計画は [LORD_REMAINING_PLAN_20261219.md](./LORD_REMAINING_PLAN_20261219.md)。

開発は一時中断中である。Master の再開承認まで、本書の実装・AI 推論試験・本番変更は開始しない。

## 0. 維持する正式条件

- 4 責務、7 能力、MiMo 14 開発能力、現行 16 開発 ID、原 22 試験、A〜G を維持する。
- 正式受入は **0/4、0/7、0/16、1/22（E02 限定）、0/7** のまま据え置く。
- F1 専用アプリは廃止済み。本体完成の分母に入れない。
- 旧 17 ID は本体 16 + 後続 F1。現行正式リストは `A1 A2 A3 B1 B2 C1 C2 C3 C4 D1 D2 D3 E1 E2 E3 F2`。
- Stage 1 完成前に Stage 2 を主作業にしない。
- 9B 実推論排他、最大 3 系列、AI 用 CPU 0-7、既存メモリ制約を維持する。
- 既存 16/16 等の成功原本、Stage 2 の最新有効 27 PASS を再測定しない。
- 影響範囲に応じた回帰試験と、既存試験の再利用を区別する。
- 製品と Harness の不一致を勝手に統合しない。
- 公開資産の既存調査、固定版、採否記録を再利用する。
- Cursor 残量 8% は確認不能のため、計画根拠に使わない。
- `thinking_tokens` が無い場合は ABSENT。0 や推定値で埋めない。
- 異なる課題の wall を高速化率にしない。

## 1. DeepSeek 案からの修正

| 項目 | 本計画での扱い |
|---|---|
| L1 | **3/10 合格、残 7 件**。L1-01〜03 の最新有効 PASS を保全。L1-04〜10 は未実施 |
| Cursor 残量 8% | 確認不能。計画根拠から除外 |
| 成功原本 | S1-2 16/16、S1-5、Q4_0、Phase A 36、Stage 2 最新有効 27 PASS は再測定禁止 |
| 回帰と再利用 | 変更影響がある試験だけ回帰する。合格済み原本は再利用する |
| 直列依存 | 思考予算・反証・長時間思考を、根拠なく全直列にしない |
| Stage 順序 | v1.6 どおり Stage 1 完成前に Stage 2 を主作業にしない |
| 製品 / Harness | 不一致を記録する。無断統合しない |

## 2. 24 ブロック一覧

| ブロック | 名称 | 段階完成との関係 |
|---|---|---|
| S1-B1 | 量子化・モデル構成 | Stage 1 精度・資源 |
| S1-B2 | CPU 実行効率 | Stage 1 速度・資源 |
| S1-B3 | 思考予算の真正適用 | Stage 1 思考効率。**初期優先** |
| S1-B4 | 動的思考量 | Stage 1 思考効率 |
| S1-B5 | 複雑推論・反証・自己修正 | Stage 1 精度 |
| S1-B6 | 長時間思考 | Stage 1 思考効率。Stage 4 Loop とは別 |
| S1-B7 | Context・KV キャッシュ | Stage 1 思考・資源 |
| S1-B8 | 総合最適化 | Stage 1 実用完成判定 |
| S2-B1 | 内部調査 | 7 能力の内部調査、14 能力の内部調査 |
| S2-B2 | Skill・Tool・知識 | C2、知識活用、推論効率 |
| S2-B3 | 技術判断・設計・実装 | 開発責務、コード生成、Debug |
| S2-B4 | 自己検証・独立検証 | 自己検証と独立レビューを分離 |
| S2-B5 | 実務検証 | corpus 実務。正式 22 試験の代替ではない |
| S2-B6 | 製品統合 | Harness 実証の製品境界反映 |
| S2-B7 | 外部調査・補助 AI | 外部調査、4B 補助、独立 Reviewer |
| S2-B8 | 開発効率・継続判断 | 品質付き時間、継続判断 |
| S3-B1 | Cursor 実利用 | E10、A2、C |
| S3-B2 | 開発依頼完遂 | Stage 3 実用完成 |
| S3-B3 | 実用性能・品質 | Stage 3 の品質付き速度 |
| S4-B1 | Work Graph・Agent Loop | C1/C3、既存 Loop |
| S4-B2 | 継続・復帰・状態管理 | E07/E08/E14 |
| S4-B3 | 独立評価・完成判断 | R7、completion-gate |
| S4-B4 | 正式利用入口・配備 | E10/E11、F2、G |
| S4-B5 | 全正式受入 | 16 ID、22 試験、A〜G |

単発作業は 43 件。一覧は §5。

## 3. 依存関係

v1.6 の段階順序は維持する。

```text
Stage 1 実用完成 → Stage 2 主作業 → Stage 3 → Stage 4 → 全正式受入
```

段階内は、根拠のある依存だけを置く。

| 依存 | 根拠 | 全直列にしないもの |
|---|---|---|
| S1-B8 は S1-B1〜B7 の証拠を要する | Stage 1 は 4 点が揃って完成 | B3/B5/B6 を互いに完了待ちにしない |
| S1-B4 の真正適用判定は S1-B3 の観測方法を再利用する | 同じ `reasoning_budget_tokens` 経路 | B4 の既存 planner 調査は B3 完了前でも再利用可 |
| S1-B6 は S1-B7 の Context 制約を参照する | 長時間思考は Context/Cache と同時に切れる | B6 を B5 の完了待ちにしない |
| S2 主作業は S1-B8 の後 | v1.6 | 保全済み 27 PASS は Stage 1 完了を待たずに保持 |
| S2-B6 は S2-B1〜B5 の実証後 | 未実証機能を製品へ入れない | 製品 dirty 81 の一括統合はしない |
| S3 は Stage 2 実用完成後 | v1.6 | 隔離 Cursor Lord 接続は開発用であり E10 ではない |
| S4 は Stage 3 実用完成後 | v1.6 | 既存 Loop の読取調査は後段着手前でも可 |
| S4-B5 は S4-B1〜B4 と原受入の後 | 正式完成条件 | 個別 PASS で受入を増やさない |

9B 実推論が必要な作業は同時に 1 本だけとする。読取調査は 3 系列上限の範囲で並行できる。

## 4. 初期優先ブロック S1-B3

再開後の最初の実装候補は S1-B3 である。今回は計画記録までとし、実装も実推論試験も開始しない。

### 4.1 既存調査で確定していること

| 事実 | 根拠 |
|---|---|
| 隔離 Cursor Lord backend は `--reasoning-budget 1024` | `compose.cursor-lord.yml`、image `b13409` digest `sha256:bb30a85b...` |
| Gate は lord 要求へ `reasoning_budget_tokens` を付与する | standalone `runtime/model_gate.py` `apply_lord_reasoning_budget`。既定 1024 |
| 契約試験は要求へ 1024 が載ることを確認している | `tests/test_cursor_lord_gate_contract.py` |
| `claimed_applied` は false | Gate コメント、mapping、棚卸し |
| `thinking_tokens` は ABSENT | S1-2/S1-5/Q4_0、Cursor Lord probe、Stage 2 receipt |
| b13409 固定 Source `e2dd959de` | CLI `--reasoning-budget` は `sampling.reasoning_budget_tokens`。HTTP は `reasoning_budget_tokens` / 別名 `thinking_budget_tokens`。`thinking_end_tags` が空でないときだけ sampling へ転送。usage に thinking_tokens なし |
| HTTP 200 と CLI だけでは適用証明にしない | mapping Stage 1 b13409 予算経路 |
| CLI `--reasoning-budget 32` は 15/16 で NOT ADOPTED | これは動的予算全体の不採用根拠ではない |
| 旧 gap inventory の `gate_harness_send_budget=ABSENT` | 2026-12-18 時点。その後の隔離 Gate 付与とは時点が違う。真正適用は依然未証明 |
| Harness `mimo_public_inference.py` | 正規 field は `reasoning_budget_tokens`。per-request wire は未検証扱い。`claimed_applied` false |
| 本番 Gate | Restarting `SHARED_PARENT_BUDGET_INVALID`。今回変更しない。Stage 1 測定の必須条件ではない |

### 4.2 未確認箇所（S1-B3-W1 の対象）

次は既存 Source 調査を再利用したうえで、再開後に確定する。今回は実装しない。

1. 隔離 Gate が付けた `reasoning_budget_tokens` が、backend HTTP 受理後に sampling へ転送されるか。
2. live session の `thinking_end_tags` が空でないか。空なら sampler が作られない。
3. sampler が実際に作成・計数・枯渇時強制終了するか。`/slots` の samplers 表示欠落だけでは否定しない。
4. `POST /v1/chat/completions/control` の `reasoning_end` は要求単位 budget とは別経路。隔離 Gate / Harness は未接続。
5. 本番 Gate 経路と隔離 Cursor Lord 経路と使い捨て llama.cpp 経路のどれを真正適用の観測正本にするか。
6. Harness が読む `completion_tokens_details.reasoning_tokens/thinking_tokens` が backend から返るか。

### 4.3 真正適用の観測方法（S1-B3-W2。方式は未確定）

確定済みの否定条件:

- HTTP 200 だけでは適用としない。
- CLI 起動引数だけでは適用としない。
- Gate が field を付けただけでは適用としない。
- `reasoning_chars` は思考 token 数ではない。
- `thinking_tokens` ABSENT を 0 としない。
- `claimed_applied` を観測なしに true にしない。

監修判断待ちの候補。独断で採用しない。

| 候補 | 内容 | 未確定理由 |
|---|---|---|
| A | `reasoning_content` の有無 | 予算適用そのものの証明ではない |
| B | sampler / thinking_end_tags / 強制終了の内部観測 | 観測入口が未確定 |
| C | S1-2 正答率の非退化 | 精度保全であり適用証明ではない |
| D | `--reasoning-format deepseek` 再検証 | 過去 `154746Z` は交絡。clean 比較は未実施 |
| E | budget 到達時の強制終了タグ | 制御効果の候補。計測手順未確定 |

Master は thinking_tokens 代替の採用判断をまだ出していない。

### 4.4 S1-B3 の単発作業

| ID | 作業 | 今回 |
|---|---|---|
| S1-B3-W1 | 既存 Source 調査成果を再利用し、Gate から Backend 内部の実制御までの未確認箇所を確定する | 計画のみ |
| S1-B3-W2 | 真正適用の観測方法を確定する。未確定候補は監修へ返す | 計画のみ |
| S1-B3-W3 | 不足部分だけの最小実装を行う | 再開承認後 |
| S1-B3-W4 | 実際の制御効果を検証する | 再開承認後。9B 排他 |
| S1-B3-W5 | 影響範囲の非退化を確認する。S1-2 16/16 は再測定せず、変更影響がある場合だけ回帰する | 再開承認後 |

完成条件: 要求した思考予算が Backend 内部で実際に制御へ使われたことを、確定した観測方法で示せること。送信成功や出力予算回復では完成にしない。

非退化条件: Q4_K_M 維持、S1-2 16/16 保全、thinking_tokens を 0 埋めしない、本番 9B / 本番 Gate / 本番量子化を無断変更しない。

## 5. 各ブロックの記録

各ブロックの共通非退化: 正式受入条件を変えない。成功原本を再測定しない。Secret を出さない。CPU 8-11 を使わない。

### S1-B1 量子化・モデル構成

- 正式要求: Stage 1 精度。A3/D1 のモデル構成。E00 の物理 ID。
- 現状と保全: Q4_K_M 維持。S1-2 `150628Z` 16/16。Q4_0 `153516Z` 14/16。Q5_K_M ABSENT。IQ4_XS は present だが未使用。本番量子化は未変更。
- 達成目標: 精度ベースラインを維持したまま、閉じた量子化候補の採否を証拠付きで残す。
- 依存: なし。S1-B8 へ供給。
- 単発作業: `S1-B1-W1` 既存量子化原本の再利用固定。`S1-B1-W2` Q5_K_M / IQ4_XS の採否を監修判断へ返す。
- Source / 固定版: MiMo Q4_K_M GGUF hash は設計 v1.5.1。測定 image b13409。
- 公開資産: 既存 GGUF と llama.cpp。新規モデルは導入しない。
- 技術方式: Q4_K_M 維持は確定。Q5 測定の要否は未確定。
- 検証: 既存原本の再読。新規測定は候補を採る場合だけ。
- 非退化: 16/16 を再測定しない。速度だけで量子化を変えない。
- 完成条件: 採用量子化が精度非退化であること。
- 後続供給: S1-B8、A3。

### S1-B2 CPU 実行効率

- 正式要求: Stage 1 速度と資源。D1。E13 の前段証拠。
- 現状と保全: 条件付き t6/t8 観測あり。恒常最適ではない。`042253Z` の PSI/swap/RSS は UNKNOWN。速度 suite 再測定禁止。
- 達成目標: 保存済み速度・資源証拠を再利用し、候補設定が変わったときだけ測る。
- 依存: S1-B1 の採用量子化。S1-B8 へ供給。
- 単発作業: `S1-B2-W1` 既存 speed/resources 原本の再利用。`S1-B2-W2` 設定変更時のみ影響範囲測定。
- Source: Phase B `bench/results/`、gap inventory。
- 公開資産: llama.cpp / llama-bench。
- 技術方式: 既存測定の再利用は確定。再測定条件は「候補設定変更時のみ」で確定。
- 検証: 原本の条件記録（cpuset、quant、image、親 quota）。
- 非退化: 異条件の速度を恒久最適としない。
- 完成条件: 速度が Stage 1 の一部として説明でき、速度だけで完成としないこと。
- 後続供給: S1-B8、D1。

### S1-B3 思考予算の真正適用

- 正式要求: Stage 1 推論予算。14 能力の推論効率。D1。
- 現状と保全: §4。claimed_applied false。thinking_tokens ABSENT。
- 達成目標: 思考予算が Backend 内部制御へ真正適用されたことを示す。
- 依存: 初期優先。S1-B4 の適用判定が観測方法を再利用する。S1-B5/B6 の完了待ちにはしない。
- 単発作業: `S1-B3-W1`〜`W5`。§4.4。
- Source: `model_gate.py` `apply_lord_reasoning_budget`、`compose.cursor-lord.yml`、`mimo_public_inference.py`、b13409 `e2dd959de`。
- 公開資産: llama.cpp b13409。独自 sampler は作らない。
- 技術方式: field 名 `reasoning_budget_tokens` は確定。真正適用の観測方法は未確定。
- 検証: 確定した観測方法。S1-2 は再測定せず非退化に使う。
- 非退化: §4.4。
- 完成条件: §4.4。
- 後続供給: S1-B4、S1-B8。

### S1-B4 動的思考量

- 正式要求: Stage 1 思考効率。難易度に応じた思考量。
- 現状と保全: B planner は locked 16 で low1/medium9/high6、予算 128/320/512。disposable 接続は CONNECTED_NOT_MEASURED。mixed-set 既定は 16 問を CLI 512 に潰す。CLI 32 不採用は動的予算全体の不採用ではない。
- 達成目標: 難易度に応じた思考量が、固定予算より精度を落とさず使えるかを判定する。
- 依存: 真正適用の観測は S1-B3 の方法を使う。planner 原本の再読は B3 完了前でも可。
- 単発作業: `S1-B4-W1` 既存 planner / CONNECTED_NOT_MEASURED 原本の再利用。`S1-B4-W2` 動的思考量が Stage 1 完成に必須かを監修判断へ返す。
- Source: `mimo_given_input_difficulty.py` `plan_given_input_thinking_budget`、Gate の短文分岐。
- 公開資産: 既存 difficulty planner。
- 技術方式: planner の存在は確定。live 効果は未測定。必須性は未確定。
- 検証: 既存原本。必要なら閉じた 16 問の影響範囲測定。16/16 direct は再測定しない。
- 非退化: 予算 32 の失敗を動的方式全体へ一般化しない。
- 完成条件: 採否が証拠付きで残ること。未測定のまま採用しない。
- 後続供給: S1-B8。

### S1-B5 複雑推論・反証・自己修正

- 正式要求: Stage 1 精度。複数条件の整合、反証、自己修正。14 能力の要求理解は Phase A で再利用。
- 現状と保全: S1-2 16/16。複数条件 PARTIAL。T26 は no-flip。反証 NOT_EVIDENCED。与件済み自己修正 NOT_EVIDENCED。閉じたセットなし。
- 達成目標: 残る精度軸を、閉じた与件と独立 gold で判定できる状態にする。
- 依存: S1-B3/B6 の完了待ちにしない。S1-B8 へ供給。
- 単発作業: `S1-B5-W1` 反証・自己修正の閉じたセット有無を既存公開資産から確定する。`S1-B5-W2` PARTIAL を Stage 1 完成条件へどう載せるかを監修判断へ返す。
- Source: gold lock 16、gap inventory、Phase A 36。
- 公開資産: Plan-and-Solve appendix。独自問題は作らない方針を維持。
- 技術方式: 既存 16 問の再利用は確定。新 closed set の要否は未確定。新 eval 基盤は作らない。
- 検証: 独立 gold。MiMo 自己採点は使わない。
- 非退化: 16/16 を再測定しない。real-debug L1 を Stage 1 精度スイートにしない。
- 完成条件: 残精度軸が判定可能であること。NOT_EVIDENCED のまま完成にしない、という扱い自体が監修判断待ち。
- 後続供給: S1-B8。

### S1-B6 長時間思考

- 正式要求: Stage 1 の checkpoint / compaction / 継続。Stage 4 Agent Loop とは別。
- 現状と保全: `011800Z` compaction 7715→763。`013700Z` 無圧縮継続 6/6。`165737Z` 意味保持 PASS、gold 6/6。実用接続は未完成。gap inventory は continuation を Stage 2 側 blocked にも書いている。
- 達成目標: 長い思考を切らずに継続できる推論支援の採否を決める。
- 依存: Context 制約は S1-B7 を参照。S1-B5 の完了待ちにしない。
- 単発作業: `S1-B6-W1` 既存 compaction/continuation 原本の再利用。`S1-B6-W2` Stage 1 に残す範囲と Stage 2 へ送る範囲を監修判断へ返す。
- Source: Stage 1 continuation 原本、mimoagent compaction 部品。
- 公開資産: mimoagent `c3df8469`、MiMo Code `044040f9`。
- 技術方式: 無圧縮 6/6 が現行正答基準であることは確定。実用接続方式は未確定。
- 検証: 既存原本。正常比較の反復はしない。
- 非退化: 要約で正答を落とさない。
- 完成条件: 長時間思考の採否と残ギャップが説明できること。
- 後続供給: S1-B8。S2-B8 / S4 とは混ぜない。

### S1-B7 Context・KV キャッシュ

- 正式要求: Stage 1 Context / Token / Cache。D1/D3 の計測前段。
- 現状と保全: S1-2 timings PRESENT。gap inventory は saved runs の cached_tokens 0 と記録。Stage 2 receipt には `cache_read_tokens` がある。template / sampling / cache の意図的比較は UNMEASURED。
- 達成目標: Context と KV の再利用が、精度を落とさず効いているかを判定する。
- 依存: S1-B8 へ供給。S1-B6 が参照する。
- 単発作業: `S1-B7-W1` 既存 timings / cache 観測の再利用。`S1-B7-W2` 未測定の cache 比較が Stage 1 完成に必須かを監修判断へ返す。
- Source: b13409、Cursor Lord `-c 32768` `-ctk/-ctv q8_0`、Stage 2 receipts。
- 公開資産: llama.cpp KV。
- 技術方式: 観測値の保存は確定。cache 比較実験の要否は未確定。
- 検証: 既存原本。異課題 cache 量を効率改善としない。
- 非退化: 必要思考を削る圧縮を採用しない。
- 完成条件: Context/KV の現状と残測定が説明できること。
- 後続供給: S1-B6、S1-B8、S2-B8。

### S1-B8 総合最適化

- 正式要求: Stage 1 実用完成。精度・速度・思考効率・資源効率。
- 現状と保全: Stage 1 未完成。速度のみでは未完成。
- 達成目標: 4 点が揃って最大化されたと Lead が判定できる証拠を揃える。
- 依存: S1-B1〜B7。Stage 2 主作業の前提。
- 単発作業: `S1-B8-W1` 4 点判定。不足だけを戻す。
- Source: Stage 1 計画、gap inventory、本計画。
- 公開資産: 既存測定一式。
- 技術方式: 4 点条件は確定。thinking_tokens ABSENT のまま完成判定できるかは未確定。
- 検証: 保存原本と必要な不足測定。
- 非退化: 速度のみで完成宣言しない。
- 完成条件: v1.6 Stage 1 実用完成。
- 後続供給: Stage 2 主作業開始条件。

### S2-B1 内部調査

- 正式要求: 7 能力の内部調査。14 能力の内部調査。R2。D3。
- 現状と保全: Harness `mimo_repository.py` が Aider/Tree-sitter を使う。一部 case で `repo_map`。JS LSP は `LSP_ADAPTER_UNAVAILABLE`。正式 R2 未受入。
- 達成目標: 実 Source / symbol / 依存 / 影響を原文付きで取れること。
- 依存: Stage 1 完成後に主作業。
- 単発作業: `S2-B1-W1` 既存 RepoMap/LSP 調査の再利用。`S2-B1-W2` 正式 R2 残条件の実施計画。
- Source: `mimo_repository.py`、製品 `typescript-lsp.js`。両者は別実装。
- 公開資産: Aider `5dc9490bb`、Tree-sitter。
- 技術方式: Harness RepoMap 再利用は確定。製品 LSP との統合方式は未確定。
- 検証: 正式 R2 原条件。corpus 修理だけでは R2 受入にしない。
- 非退化: 索引を証拠本文の代わりにしない。
- 完成条件: R2 原条件。
- 後続供給: S2-B3、S2-B5。

### S2-B2 Skill・Tool・知識

- 正式要求: C2。14 能力の知識活用・推論効率。
- 現状と保全: `CapabilitySearchTool.execute` → `capability_search_payload`。Lord bridge は advisory、forced_load false。製品 compiler/registry と vendor `8f20d33f` は blob 不一致。
- 達成目標: 必要な Skill/Tool を選べ、知識を使えること。回数を品質にしない。
- 依存: Stage 1 完成後。S2-B6 の前提資料。
- 単発作業: `S2-B2-W1` 既存 Skill/Tool 調査と bridge 保全。`S2-B2-W2` 選択品質の評価方法を確定する。評価指標が未確定なら監修へ返す。
- Source: `mimo_lord_skill_bridge.py/.js`、vendor `getRoleSkills` `selectSkills` `resolveSkills` `compileInvocation`。
- 公開資産: Lord `8f20d33f`、MiMo Code skill 検索。
- 技術方式: 強制 load しないことは確定。製品関数へ読み替えるか pin を保つかは未確定。
- 検証: 選択妥当性、再読、初回修正。呼出回数ではない。
- 非退化: 強制 Skill で合格済み経路を壊さない。
- 完成条件: 知識活用が実務で使えること。
- 後続供給: S2-B3、S2-B5、S2-B6。

### S2-B3 技術判断・設計・実装

- 正式要求: 開発責務。コード生成、Debug。14 能力の技術判断、設計理解、実装計画、コード生成、Debug、テスト。R6。
- 現状と保全: Stage 2 最新有効 27 PASS は Debug/生成/試験の個別証拠。技術判断・設計理解・実装計画は未完成。L4-01 初回は公開試験だけで停止した。
- 達成目標: 契約全体を見て、最小差分で実装・修理できること。
- 依存: S2-B1/B2 の調査結果を使う。
- 単発作業: `S2-B3-W1` 27 PASS の保全。`S2-B3-W2` 未完成の技術判断・設計・実装計画の残作業を固定する。
- Source: Harness preflight 調査文、製品 patch-engineer / sandbox。
- 公開資産: 既存 corpus と Sandbox。
- 技術方式: copy-not-writeback 等の調査文は Harness で確定。製品反映は未実施。
- 検証: public + holdout。正式 R6 は別。
- 非退化: 27 PASS を再測定しない。
- 完成条件: Stage 2 の実装・Debug 実用。正式 R6 受入は S4-B5。
- 後続供給: S2-B4、S2-B5。

### S2-B4 自己検証・独立検証

- 正式要求: 14 能力の自己検証。7 能力の独立意味評価。R7。自己レビューと独立レビューは別。
- 現状と保全: Stage 2 独立採点は Lead による public/holdout。MiMo 以外 Reviewer の正式 R7 は未達。
- 達成目標: 自己検証で誤合格を減らし、独立評価は MiMo 以外で行う。
- 依存: S2-B3 の候補。
- 単発作業: `S2-B4-W1` Lead 採点と正式 Reviewer の分離を維持する。`S2-B4-W2` 正式 R7 の実施計画。
- Source: 製品 local-reviewer、completion-gate。Harness 外の independent_grade。
- 公開資産: 既存 holdout/oracle。holdout は model workspace に載せない。
- 技術方式: holdout 非搭載は確定。独立 Reviewer のモデル割当は v1.6 どおり MiMo 以外。詳細手順は未確定。
- 検証: 原 R7。
- 非退化: 公開 PASS だけで独立合格としない。
- 完成条件: 自己検証と独立評価が分離して成立すること。
- 後続供給: S2-B5、S4-B3。

### S2-B5 実務検証

- 正式要求: Stage 2 実用完成の実務証拠。E1。L1〜L5 corpus。正式 22 試験の代替ではない。
- 現状と保全: L1 は 3/10。L2 10/10、L3 10/10、L4 4/10。L5 0/10。最新有効 27 PASS。未実施 23。L4-05 以降は fixture/CASE_SPEC なし。
- 達成目標: 未実施 23 件を、合格済みを繰り返さずに検証する。
- 依存: Stage 1 完成後に主作業。fixture 準備は読取・非推論文書作業として先行可。
- 単発作業: `S2-B5-W1` 27 PASS と除外原本の保全。`S2-B5-W2` 未実施 23 件。L1 残 7 件を含む。
- Source: `real-debug-corpus.json` 50 件、runner `_CASE_SPECS` 27。
- 公開資産: 既存 real-debug corpus。
- 技術方式: public + holdout + Lead 独立採点は確定。
- 検証: 原 corpus 条件。起動失敗と holdout FAIL を合格と混ぜない。
- 非退化: 合格 dir 再測定禁止。
- 完成条件: 残件の有効原本。これだけでは Stage 2 完成でも正式 22 試験受入でもない。
- 後続供給: S2-B8、Stage 2 完成判定。

### S2-B6 製品統合

- 正式要求: Stage 2 装備を正式製品または AI Core 所有境界へ載せる。C2/C4/D3。
- 現状と保全: 製品 HEAD `d12ab52c` dirty 81。Harness HEAD `a53a4dee` dirty 83。bridge は製品に無い。無断統合していない。
- 達成目標: 実証済み機能を、所有境界に沿って最小反映する。
- 依存: S2-B1〜B5 の実証。監修が所有境界を決めるまで統合しない。
- 単発作業: `S2-B6-W1` 製品と Harness の不一致を維持したまま反映候補を確定する。`S2-B6-W2` 再開後の最小統合。今回は実施しない。
- Source: 製品 dirty と Harness preflight/bridge/compose。
- 公開資産: 既存 Lord / mimoagent。
- 技術方式: 反映順の候補は棚卸しにある。所有境界は未確定。
- 検証: 影響範囲の非推論契約試験。合格済み live は再実行しない。
- 非退化: dirty 81 を一括 commit しない。本番 compose へ無断反映しない。
- 完成条件: 所有境界に沿った反映。
- 後続供給: S3、製品実行経路。

### S2-B7 外部調査・補助 AI

- 正式要求: 7 能力の外部調査。R4/E06。4B 補助。独立レビューは MiMo 以外。
- 現状と保全: 外部調査は Stage 2 corpus の対象外。4B は `ai-qwen38`/`ai-deepseek4b` unhealthy、DASD Exited。4B 個別実用化は Stage 1 前提ではない。
- 達成目標: 必要な外部一次資料と補助 AI を、正式担当を崩さず使えること。
- 依存: Stage 1 完成後。独立レビューは S2-B4 と接続。
- 単発作業: `S2-B7-W1` 外部調査の未実施を原条件のまま残す。`S2-B7-W2` 4B 補助の利用条件を既存設計どおり維持する。
- Source: researcher adapter、evidence-search、model-profiles。
- 公開資産: 既存 COLLECT_ONLY。新 RAG は作らない。
- 技術方式: 4B は補助、独立レビューは MiMo 以外、は確定。4B の現行 unhealthy をどう扱うかは Runtime 確認事項。
- 検証: R4/E06 原条件。
- 非退化: 4B 完成を MiMo 完成の前提にしない。
- 完成条件: 外部調査の正式成果。
- 後続供給: S2-B4、S4-B3。

### S2-B8 開発効率・継続判断

- 正式要求: 14 能力の性能改善・継続判断。D1。E13 の前段。Stage 4 継続とは別。
- 現状と保全: 異課題 wall 比較は禁止。L2-07 と L2-08 の差は正式高速化率ではない。thinking_tokens ABSENT。
- 達成目標: 同品質の総開発時間と、未達時の停止/継続判断を測れること。
- 依存: S2-B5 の原本。
- 単発作業: `S2-B8-W1` 同品質比較の条件固定。`S2-B8-W2` 継続判断を Stage 4 Loop と分離して記録する。
- Source: Harness receipts、role-runtime-budgets `ff67815a`。
- 公開資産: 既存計測。
- 技術方式: 異課題比較禁止は確定。同品質比較の課題選定は未確定。
- 検証: 同一課題・同一品質。
- 非退化: 未測定改善を採用しない。
- 完成条件: 効率と継続判断の証拠があること。
- 後続供給: S3-B3、S4-B2。

### S3-B1 Cursor 実利用

- 正式要求: A2、E10、C。
- 現状と保全: 隔離 Cursor Lord Gate 18426 は開発接続。製品 E10 は未受入。新専用アプリは作らない。
- 達成目標: 既存 Cursor 入口から Lord を実利用できること。
- 依存: Stage 2 実用完成後。
- 単発作業: `S3-B1-W1` 隔離接続と製品入口の分離を維持。`S3-B1-W2` E10 原条件の実施。
- Source: `bin/debugai.js` `mcp/server.mjs`、既存 MCP。
- 公開資産: 既存 MCP。
- 技術方式: 既存入口再利用は確定。
- 検証: E10 原文。
- 非退化: 本体実用受入前に最終完成を前提にしない。入口試験と正式完成を分ける。
- 完成条件: E10。
- 後続供給: S3-B2。

### S3-B2 開発依頼完遂

- 正式要求: Stage 3 実用完成。実依頼から実コードと試験。
- 現状と保全: 未着手。
- 達成目標: Master の開発依頼を実用精度で完遂する。
- 依存: S3-B1。
- 単発作業: `S3-B2-W1` 実依頼完遂の受入手順を原条件どおり固定する。
- Source: 製品 develop 経路。
- 公開資産: 既存 API/CLI/MCP。
- 技術方式: 既存入口は確定。課題選定は再開後。
- 検証: 実成果と独立試験。
- 非退化: fixture 合格を実用完遂としない。
- 完成条件: v1.6 Stage 3。
- 後続供給: S3-B3、Stage 4。

### S3-B3 実用性能・品質

- 正式要求: Stage 3 の実用速度と品質。E13 の一部。
- 現状と保全: 同条件の実用性能は未測定。
- 達成目標: 実用品質を保った総時間を説明できること。
- 依存: S3-B2。
- 単発作業: `S3-B3-W1` 同品質測定。
- Source: 製品計測、Stage 2 receipts。
- 公開資産: 既存。
- 技術方式: 異課題比較禁止は確定。
- 検証: 同一依頼・同一品質。
- 非退化: 品質を落とした高速化を採用しない。
- 完成条件: 実用性能の説明。
- 後続供給: Stage 4、E13。

### S4-B1 Work Graph・Agent Loop

- 正式要求: C1/C3。既存親子 Loop。
- 現状と保全: 製品に workflow / work-graph-execution がある。Stage 2 Harness 未接続。
- 達成目標: 既存 Loop で長時間開発を回せること。別状態正本を作らない。
- 依存: Stage 3 完成後。
- 単発作業: `S4-B1-W1` 既存 Loop 接続。
- Source: `workflow.js` `work-graph-execution.js`。
- 公開資産: 既存 Lord Loop。二重 Loop 禁止。
- 技術方式: 既存再利用は確定。
- 検証: 実依存と成果供給。
- 非退化: 新基盤を作らない。
- 完成条件: Loop が実成果を積めること。
- 後続供給: S4-B2。

### S4-B2 継続・復帰・状態管理

- 正式要求: E07/E08/E14。C3/A1。
- 現状と保全: 旧 E07 失敗原本あり。正式未受入。
- 達成目標: 同一 Run で復帰し、重複効果を出さない。
- 依存: S4-B1。
- 単発作業: `S4-B2-W1` 原条件の復帰試験。
- Source: RunAuthority、durable-store、receipt。
- 公開資産: 既存。
- 技術方式: 既存復帰機構の再利用は確定。
- 検証: 原 E07/E08/E14。
- 非退化: 未知効果の再送禁止。
- 完成条件: 原試験合格。
- 後続供給: S4-B3、S4-B5。

### S4-B3 独立評価・完成判断

- 正式要求: R7。completion-gate。相談と正式独立判定の分離。
- 現状と保全: 正式 R7 未受入。
- 達成目標: 独立評価の結果で完成/未達を判定できること。
- 依存: S4-B2、S2-B4。
- 単発作業: `S4-B3-W1` 正式独立評価。
- Source: local-reviewer、completion-gate。
- 公開資産: 既存。
- 技術方式: MiMo 以外の独立レビューは確定。
- 検証: 原 R7。
- 非退化: 自己評価を正式合格にしない。
- 完成条件: 独立評価が完成判断に使えること。
- 後続供給: S4-B5。

### S4-B4 正式利用入口・配備

- 正式要求: E10/E11、B1/E3/F2、G。
- 現状と保全: 正式配備なし。本番 `debug-ai-debug-ai-1` は棚卸し時未変更。
- 達成目標: 認可後に正式入口と配備を readback できること。
- 依存: 配備前受入。Master 承認。
- 単発作業: `S4-B4-W1` 入口と配備。承認なしに実施しない。
- Source: compose、Dockerfile、live-runtime-readback。
- 公開資産: Docker Compose。
- 技術方式: 既存配備経路は確定。実施は承認待ち。
- 検証: 実 SHA / image / model / 設定の読戻し。
- 非退化: 既存利用者互換。
- 完成条件: G。
- 後続供給: S4-B5。

### S4-B5 全正式受入

- 正式要求: 4/4、7/7、16/16、22/22、A〜G。E02 限定受入は保持。
- 現状と保全: 0/4、0/7、0/16、1/22、0/7。
- 達成目標: 原条件を削減せず正式受入する。
- 依存: S4-B1〜B4 と各原試験。
- 単発作業: `S4-B5-W1` 全正式受入の照合。条件変更禁止。
- Source: 原計画、mapping、Current #41。
- 公開資産: 既存証拠。
- 技術方式: 原条件維持は確定。
- 検証: 独立評価付きの原試験。
- 非退化: 個別 PASS で分母を変えない。
- 完成条件: Lord 正式完成。
- 後続供給: なし。F1 は対象外。

## 6. 正式要求から 24 ブロックへの対応

対応漏れ 0。正式条件の変更 0。

### 6.1 16 開発 ID

| ID | 主ブロック | 補助ブロック |
|---|---|---|
| A1 | S4-B2 | S4-B5 |
| A2 | S3-B1 | S4-B4 |
| A3 | S1-B1 | S1-B2、S4-B5 |
| B1 | S4-B4 | S3-B1 |
| B2 | S2-B3 | S2-B1、S2-B4、S2-B7、S4-B5 |
| C1 | S4-B1 | S2-B3 |
| C2 | S2-B2 | S1-B3、S2-B6 |
| C3 | S4-B1 | S4-B2 |
| C4 | S2-B3 | S2-B4、S4-B3 |
| D1 | S1-B2 | S1-B3、S2-B8、S3-B3 |
| D2 | S3-B3 | S4-B5 |
| D3 | S2-B1 | S1-B7、S2-B7 |
| E1 | S2-B5 | S4-B5 |
| E2 | S2-B4 | S2-B7、S4-B3 |
| E3 | S3-B1 | S4-B4 |
| F2 | S4-B4 | S4-B5 |

F1 は対応対象外。

### 6.2 原 22 試験

| 試験 | 主ブロック |
|---|---|
| R1 | S2-B3、S4-B1 |
| R2 | S2-B1 |
| R3 | S2-B3、S2-B4 |
| R4 | S2-B7 |
| R5 | S2-B3 |
| R6 | S2-B3、S2-B5 |
| R7 | S2-B4、S4-B3 |
| E00 | S1-B1、S4-B5 |
| E01 | S3-B2、S4-B5 |
| E02 | S4-B5。既存限定受入を保持し、変更影響のみ再資格 |
| E03 | S2-B5。旧 L4/L5 未達を外さない |
| E04 | S3-B2、S4-B5 |
| E05 | S2-B3、S4-B5 |
| E06 | S2-B7 |
| E07 | S4-B2 |
| E08 | S4-B2 |
| E09 | S4-B5。3/4 同時条件は未決のまま |
| E10 | S3-B1、S4-B4 |
| E11 | S4-B4 |
| E12 | S4-B1、S4-B3 |
| E13 | S1-B2、S2-B8、S3-B3 |
| E14 | S4-B2 |

### 6.3 A〜G

| 受入 | 主ブロック |
|---|---|
| A | S1-B1、S1-B2、S4-B5 |
| B | S2 全ブロック、S4-B3、S4-B5 |
| C | S3-B1、S4-B4 |
| D | S2-B5、S3-B2、S4-B5 |
| E | S4-B2、S4-B5 |
| F | S1-B2、S2-B8、S3-B3、D2 |
| G | S4-B4、S4-B5 |

### 6.4 4 責務

| 責務 | 主ブロック |
|---|---|
| 司令塔・設計計画 | S2-B3、S4-B1 |
| 調査 | S2-B1、S2-B7 |
| 開発 | S2-B3、S2-B5 |
| 独立レビュー | S2-B4、S4-B3 |

### 6.5 7 能力

| 能力 | 主ブロック |
|---|---|
| 企画設計 | S2-B3、S4-B1 |
| 開発計画 | S2-B3、S4-B1 |
| 内部調査 | S2-B1 |
| 外部調査 | S2-B7 |
| コード生成 | S2-B3 |
| Debug・修正 | S2-B3、S2-B5 |
| 独立意味評価 | S2-B4、S4-B3 |

### 6.6 14 開発能力

| 能力 | 主ブロック |
|---|---|
| 要求理解 | S1-B5、S2-B3 |
| 内部調査 | S2-B1 |
| 技術判断 | S2-B3 |
| 設計理解 | S2-B3 |
| 実装計画 | S2-B3 |
| コード生成 | S2-B3 |
| Debug | S2-B3、S2-B5 |
| テスト | S2-B4、S2-B5 |
| 品質改善 | S2-B3、S2-B8 |
| 性能改善 | S1-B2、S2-B8、S3-B3 |
| 自己検証 | S2-B4 |
| 知識活用 | S2-B2、S2-B7 |
| 推論効率 | S1-B3、S1-B4、S1-B7、S2-B2 |
| 継続判断 | S2-B8、S4-B2 |

### 6.7 重複と矛盾の確認

- 24 ブロックは実行単位であり、16 ID を置換しない。
- 一つの正式要求が複数ブロックに出るのは、段階が違うためであり、受入の二重計上ではない。
- Stage 2 の 27 PASS は S2-B5 の保全成果であり、S4-B5 の正式受入ではない。
- mapping §10.2 の「第1段階区切り」は旧局所判定であり、本計画は v1.6 を優先する。
- gap inventory の continuation を Stage 2 blocked とする記述と、v1.6 が長時間思考を Stage 1 に含める記述は、監修判断待ちの矛盾として残す。独断で一方へ寄せない。
- 製品 mapping と Harness vendor の compiler/registry 不一致は、S2-B6 の未確定事項として残す。

## 7. 監修判断待ち

1. S1-B3 真正適用の観測方法。候補 A〜E。
2. `thinking_tokens` ABSENT の代替指標を採るか。Master 未判断。
3. `thinking_tokens` ABSENT のまま Stage 1 完成判定できるか。
4. Q5_K_M を取得・測定するか。IQ4_XS を候補に戻すか。
5. 反証・自己修正の閉じた公開セットが無い場合の扱い。新問題作成と新 eval 基盤禁止との関係。
6. 複数条件 PARTIAL を Stage 1 完成でどう扱うか。
7. 動的思考量が Stage 1 完成に必須か。
8. 長時間思考を Stage 1 に残す範囲。gap inventory と v1.6 の記述差。
9. Context/KV の未測定比較が Stage 1 完成に必須か。
10. 製品と Harness の所有境界。pin `8f20d33f` を保つか、現行製品関数へ読み替えるか。
11. E09 の 3/4 モデル同時条件。原条件は未変更。
12. 同品質比較に使う課題。未選定。

## 8. 最初の実装候補

再開承認後の最初の実装候補は **S1-B3-W1 から W5** である。

今回は実施しない。Master の再開承認が必要である。

## 9. 件数

- ブロック: 24
- 単発作業: 43
- 初期優先: S1-B3
- 最初の実装候補作業: S1-B3-W1〜W5

## 10. 参照原本

- 棚卸し commit `17983807ca6493baba6280072ebbba8d462267aa`
- [全体棚卸し](./LORD_INVENTORY_20261219.md)
- [実務試験一覧](./LORD_PRACTICAL_TEST_TABLE_20261219.md)
- [性能実測](./LORD_PERFORMANCE_MEASUREMENTS_20261219.md)
- [製品と Harness 差分](./LORD_PRODUCT_HARNESS_DIFF_20261219.md)
- [監査パック](./audit/lord-inventory-20261219/)
- Stage 1 gap inventory（パック内 `stage1/stage1_remaining_gap_inventory.json`）
