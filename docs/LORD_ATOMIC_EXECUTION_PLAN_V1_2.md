# Lord 単発実行計画 v1.2 — 2026-12-19

本書は、既存正式設計を維持したまま、達成目標付きの単発実行単位を固定する下位計画の現行正本である。新規製品機能 ID ではない。正式受入条件は変更しない。本書単独では合格としない。文書改訂を製品開発成果や能力完成として計上しない。

現行順序は [v1.6](./LORD_DEVELOPMENT_ORDER_V1_6.md)。完成索引は [mapping v1.3](./LORD_COMPLETION_MAPPING_V1_3.md)。推論支援は [v1.5.1](./LORD_REASONING_SUPPORT_V1_5.md)。棚卸し基準は commit [`17983807ca6493baba6280072ebbba8d462267aa`](https://github.com/seigo-gace/debug-ai/commit/17983807ca6493baba6280072ebbba8d462267aa)。前版 [v1.1](./LORD_ATOMIC_EXECUTION_PLAN_V1_1.md) 固定 commit [`d3a237d78e9f9a9651981c189eb5d03e1d71e43c`](https://github.com/seigo-gace/debug-ai/blob/d3a237d78e9f9a9651981c189eb5d03e1d71e43c/docs/LORD_ATOMIC_EXECUTION_PLAN_V1_1.md) は履歴である。v1.1 と v1.0 は現行正本ではない。

全 114 単発作業の技術実装仕様は [LORD_ATOMIC_EXECUTION_PLAN_V1_2_WORK_SPECS.md](./LORD_ATOMIC_EXECUTION_PLAN_V1_2_WORK_SPECS.md) に置く。同ファイルは本書の下位仕様であり、別正本ではない。

開発は Master の 2026-12-20 再開指示を受領済みである。本書を正本として、以下のStage境界と実行契約に従い、既存成果を保全して未達作業を再開する。

## 0. 維持する正式条件

- 4 責務、7 能力、MiMo 14 開発能力、現行 16 開発 ID、原 22 試験、A〜G を維持する。
- 正式受入は **0/4、0/7、0/16、1/22（E02 限定）、0/7** のまま据え置く。
- F1 専用アプリは廃止済み。本体完成の分母に入れない。
- 現行正式リストは `A1 A2 A3 B1 B2 C1 C2 C3 C4 D1 D2 D3 E1 E2 E3 F2`。
- Stage 1 完成前に Stage 2 を主作業にしない。
- 9B 実推論排他、最大 3 系列、AI 用 CPU 0-7、既存メモリ制約を維持する。
- 既存 16/16 等の成功原本、Stage 2 の最新有効 27 PASS を再測定しない。
- 影響範囲に応じた回帰試験と、既存試験の再利用を区別する。
- 製品と Harness の不一致を勝手に統合しない。
- 公開資産の既存調査、固定版、採否記録を再利用する。
- `thinking_tokens` が無い場合は ABSENT。0 や推定値で埋めない。
- `reasoning_chars` や推定値を真正な思考 token 数として扱わない。
- 異なる課題の wall、不合格版と合格版の単純時間比較を正式な高速化率にしない。
- 50 件 corpus の合格数を開発目的に置き換えない。
- 観測のために raw CoT を永続保存しない。
- 既存 5 能力と 27 件 PASS を保全する。ここでの 5 能力は Phase A 正式合格 5/14 を指し、Stage 1 完成証拠ではない。

## 1. v1.1 からの改訂

| 項目 | v1.2 |
|---|---|
| 現行正本 | 本書。v1.1 / v1.0 は履歴 |
| 単発作業 | 114 件を維持。件数は固定条件ではない |
| 技術方式 | 監修方針と既存 Source 照合により具体化。着手時検討だけで省略しない |
| 実測依存 | 候補方式、選択条件、結果別分岐を事前定義 |
| 初期作業 | **S1-B3-W1**。read-only。再開承認後に追加設計会議なしで実行できる水準 |
| 実行管理 | PLANNED → READY → RUNNING → VERIFYING → ACCEPTED。失敗は REWORK。真の依存障害だけ BLOCKED |
| 正式対応 | v1.1 §8 の意味上対応を維持 |

## 2. 24 ブロック

名称・ID・基本責務は v1.1 から維持する。各ブロックは実装・検証・達成判定を含む。詳細は下位仕様。

| ブロック | 名称 | 実装 | 検証 | 達成判定 |
|---|---|---|---|---|
| S1-B1 | 量子化・モデル構成 | W1 原本固定 | W2 精度非退化 | Q4_K_M 維持 |
| S1-B2 | CPU 実行効率 | W2-W3 候補測定 | W4 採否 | t6 基準の最適構成 |
| S1-B3 | 思考予算の真正適用 | W3 不足観測 | W4-W5 制御と非退化 | W6 |
| S1-B4 | 動的思考量 | W3 実装 | W4 同品質比較 | W5 |
| S1-B5 | 複雑推論・反証・自己修正 | W2-W3 改善 | W4 独立 gold | W5 |
| S1-B6 | 長時間思考 | W3 実用接続 | W4 情報保持 | W5 |
| S1-B7 | Context・KV | W3 不足比較 | W4 実効性 | W4 |
| S1-B8 | 総合最適化 | なし。判定 | W1 4 点評価 | W2 |
| S2-B1 | 内部調査 | W3 接続 | W4 実 Repo | W5 |
| S2-B2 | Skill・Tool・知識 | W3 選択改善 | W4 実用効果 | W5 |
| S2-B3 | 技術判断・設計・実装 | W3 能力改善 | W4 実務 | W5 |
| S2-B4 | 自己検証・独立検証 | W2-W3 成立 | W4 誤合格 0 | W5 |
| S2-B5 | 実務検証 | 残 23 課題 | 各課題独立採点 | 残件原本 |
| S2-B6 | 製品統合 | W2 最小統合 | W3 統合後実効 | W4 |
| S2-B7 | 外部調査・補助 AI | W2/W4 実利用 | W3 版・根拠 | W5 |
| S2-B8 | 開発効率・継続判断 | W2/W4 改善 | W3 同品質 | W5 |
| S3-B1 | Cursor 実利用 | W2 入口接続 | W3 実回収 | W3 |
| S3-B2 | 開発依頼完遂 | W2 完遂 | W3 独立試験 | W3 |
| S3-B3 | 実用性能・品質 | W2 測定 | W2 同品質 | W3 |
| S4-B1 | Work Graph・Agent Loop | W1 実接続 | W2 成果供給 | W2 |
| S4-B2 | 継続・復帰・状態管理 | W1 接続 | W2 復帰 | W2 |
| S4-B3 | 独立評価・完成判断 | W1 接続 | W2 次作業判断 | W2 |
| S4-B4 | 正式利用入口・配備 | W1-W3 | W4 読戻し | W4 |
| S4-B5 | 全正式受入 | W1-W4 | 原試験 | W4 |

## 3. 依存関係

v1.6 の段階順序を維持する。思考予算・反証・長時間思考は全直列にしない。S1-B4 の真正適用判定は S1-B3 の観測方法を再利用する。S1-B6 は S1-B7 の Context 制約を参照する。E09 は Stage 1 完成の前提にしない。9B 実推論は同時 1 本。読取調査は最大 3 系列。

一回の実装命令には原則一つの単発作業だけを投入する。S1-B3-W1〜W5 を一括実行しない。

## 4. 実行管理

| 状態 | 意味 |
|---|---|
| PLANNED | 仕様確定。未着手 |
| READY | 先行依存が ACCEPTED。再開承認済み |
| RUNNING | 当該単発作業を実行中 |
| VERIFYING | 成功判定と非退化を確認中 |
| ACCEPTED | 当該作業の達成目標を満たした。正式能力完成ではない |
| REWORK | 失敗。修正条件を保持して戻す |
| BLOCKED | 真の依存障害。阻害要因と解除条件を記録 |

既存 GitHub Current と計画文書を使う。新しい管理システム・DB は作らない。合格済み作業を無意味に反復しない。個別試験合格を正式能力完成へ繰り入れない。

担当は v1.1 どおり。ChatGPT 監修側が単発命令を出し、Cursor Auto は確定命令だけを実行する。

## 5. 計画時点で確認した技術事実

これらは計画のための読取結果である。S1-B3-W1 の実行記録ではない。

| 事実 | 根拠 |
|---|---|
| 稼働 Cursor Lord image は `ghcr.io/ggml-org/llama.cpp:server-b13409@sha256:bb30a85b3f1963cb1b731c0dc989a6762a5e9cfbb19005796aa0ee9cd8e01ba1` | `docker inspect cursor-lord-mimo9b-dev` |
| `/app/llama --version` は `build 13409, commit e2dd959de` | 容器内読取。新規推論なし |
| `/props` `build_info` は `b13409-e2dd959de` | `GET 127.0.0.1:18427/props` |
| b13409 `tools/server/server-common.cpp` 1739-1750 は `reasoning_budget_tokens` を読み、`thinking_end_tags` が空でないときだけ sampling へ渡す | 公開 Source |
| `common/sampling.cpp` 322-332 は start/end tag があり、budget>=0 または grammar_lazy または reasoning_control のとき sampler を作る | 公開 Source |
| `common/reasoning-budget.cpp` の ctx は budget / remaining / state / force_pos を持つ | 公開 Source |
| `common_reasoning_budget_get_state` は存在するが、HTTP `/slots` は remaining/state/force_pos を出さない。`/slots` params に budget 欄なし | 稼働 Backend GET |
| COM_TRC は TRACE。既定ログだけでは内部状態の永続証拠にならない | Source |
| Gate `apply_lord_reasoning_budget` は lord 要求へ `reasoning_budget_tokens` を付ける。`claimed_applied` は false | standalone `runtime/model_gate.py` |
| compose は `--reasoning-budget 1024`、`-t 6`、cpuset 0-7、`cpus: 6`、ctx 32768、KV q8_0 | `compose.cursor-lord.yml` |
| CPU quota `cpus: 6` と cpuset `0-7` は別制約 | compose |
| 長文 7613 token: t8/0-7 は 1.050 tok/s、t6/0-5 は 6.318、t6/0-7 は 6.749 | 保存 completion timings |
| difficulty planner は構造信号を使うが、tier 予算 128/320/512 は候補であり未測定 | `mimo_given_input_difficulty.py` |
| gold lock 16 問は Plan-and-Solve appendix。gold は原文から独立計算。反証専用 closed set ではない | `stage1_published_appendix_gold_lock.json` |
| 製品 compiler blob `cd2bb35b`、vendor `d73837c6`。registry も不一致。role-runtime-budgets は双方 `ff67815a` | git hash-object |
| D2 の製品接点は `command-model-gate.js` / `ai-core.js`。AI Core 側は `decision_inference.py` / `decision_fern.py` | mapping / cursor mapping |
| Gate native tokenizer は `/apply-template` と `/tokenize` | `model_gate.py` `local_chat_token_budget` |

稼働 Backend の公開 Source 同一性は、計画時点では image digest・build_info・version まで確認した。バイナリと公開 Source の完全一致は S1-B3-W1 で再確認する。

## 6. v1.1 残存技術事項の解決

| # | 事項 | v1.2 の扱い |
|---|---|---|
| 1 | S1-B3-W1 の技術内容 | §7 で実行仕様を固定。観測正本は隔離 Cursor Lord Backend `127.0.0.1:18427`。本番 Gate は使わない |
| 2 | 観測入口 | 既存 HTTP では remaining/state/force_pos が取れない。W1 で再確認し、不足なら隔離 Backend に最小観測を追加する。主証拠は sampler 内部状態。COM_TRC は補助。`/slots` 欠落は否定証明にしない |
| 3 | S1-B2 候補 | 暫定基準は Q4_K_M / t6 / cpuset 0-7 / 既存 batch・ubatch・KV・Context。t8 は無条件採用しない。追加比較は既存測定で説明できない要因に限定 |
| 4 | S1-B4 方式 | 既存 planner を優先再利用。128/320/512 は無条件採用しない。構造特徴で初期予算を選び、S1-B3 の真正制御入口へ渡す。max_tokens とは分離 |
| 5 | S1-B5 公開セット | 既存 16 問 gold lock と T26 を複数条件に再利用。反証・自己修正の専用公開 closed set は現行ロックに無い。W1 で既存公開資産を再棚卸しする。適切なセットが無ければ gold 課題の新規作成はせず、Master 決裁事項として分離する |
| 6 | S1-B6 接続 | `mimo_stage1_given_input_continuation.py` と `mimo_stage1_given_input_checkpoint_policy.py`、mimoagent `c3df8469` compaction を優先。無圧縮 6/6 を品質基準にする |
| 7 | S1-B7 比較 | 無圧縮/圧縮、cold/warm、安定 prefix 維持/変更、現行 KV と必要な代替だけ。総当たり禁止 |
| 8 | S2-B6 採否 | 製品 compiler/registry を Skill 正本として維持。vendor は Harness 実行用 pin。一括上書き禁止。budgets は一致済み。関数単位の最小適合は W1 で差分表を固定 |
| 9 | 比較課題 | Stage 1 は S1-2 16 問、複数条件/反証対象、無圧縮 6/6、7613-token 長文。Stage 2 は L3-01、L3-03、L4-01、L4-04 を対照候補とする。全件再試験は命じない |
| 10 | E09 | 原 3/4 同時条件を維持。常駐数と実推論同時性を区別。9B 排他との競合は未解決のまま記録。条件緩和は Master 決裁 |
| 11 | gold 追加と独自問題禁止 | 独自問題作成禁止を維持。公開セット不足時は新規 gold を作らず Master 決裁へ出す。無断追加禁止 |

真の保留は次だけである。

- 反証・自己修正の適切な公開 closed set が見つからない場合の gold 課題追加可否。Master 決裁。
- E09 の 3/4 同時条件と 9B 排他が、資源対応後も真に競合する場合の正式条件変更。Master 決裁。
- 本番構成への反映。Master 承認。

## 7. S1-B3-W1 実行仕様

状態初期値: PLANNED。Master 再開承認後に READY。本作業は read-only。新規 AI 推論、本番変更、raw CoT 保存をしない。

### 7.1 一つの技術課題

隔離 Cursor Lord の Gate 送信から Backend 内部 sampler までの経路について、既存観測で何が取れ、何が取れないかを確定する。

### 7.2 達成目標

W2 が観測方式を選べるだけの事実表が揃うこと。W1 完了は S1-B3 完成ではない。

### 7.3 入力

- 本計画と下位仕様
- standalone `runtime/model_gate.py` `apply_lord_reasoning_budget` / `lord_exclusive_conflict_ports`
- `compose.cursor-lord.yml`
- `tests/test_cursor_lord_gate_contract.py`
- Harness `runtime/mimo_public_inference.py`
- 公開 Source b13409: `tools/server/server-common.cpp` 1739-1750、`common/sampling.cpp` 322-332、`common/reasoning-budget.cpp`、`common/reasoning-budget.h`
- 稼働容器 `cursor-lord-mimo9b-dev`

### 7.4 実行手順

1. `docker inspect cursor-lord-mimo9b-dev` で image digest、cpuset、NanoCpus、Memory、状態を記録する。
2. 容器内 `/app/llama --version` を読む。期待は `build 13409, commit e2dd959de`。
3. `GET http://127.0.0.1:18427/health` `/props` `/slots` を読む。completion は送らない。`/slots` の params に budget / remaining / state / force_pos があるかを記録する。
4. `GET http://127.0.0.1:18426/` 相当の Gate 生存だけ確認する。chat completion は送らない。
5. Gate Source で `model == 'lord'` のとき `apply_lord_reasoning_budget` が呼ばれること、field 名、既定 1024、client 明示値の保持を再読する。
6. 公開 Source の受信・初期化・accept/apply/get_state を再読し、稼働 `build_info` と tag/commit の対応を記録する。
7. 既存容器ログを読む。新規起動はしない。TRACE の有無、budget 関連行の有無を記録する。raw CoT は保存しない。
8. 既存 `/tokenize` と `/apply-template` が使えることだけ確認する。生成はしない。
9. 結果を W2 供給表にまとめる。

### 7.5 成功判定

次がすべて記録されていれば W1 は ACCEPTED。

- 稼働 image digest と compose pin の一致または不一致
- version / build_info と b13409 / e2dd959de の一致または不一致
- Gate が付ける field 名
- Backend が読む field 名と thinking_end_tags 条件
- sampler 初期化条件
- HTTP で取れる観測と取れない観測
- ログで取れる観測と取れない観測
- W2 分岐に必要な不足一覧

HTTP 200、CLI、Gate field 付与だけでは W1 成功の十分条件にしない。それらは経路確認の一部である。

### 7.6 失敗分岐

| 結果 | 次 |
|---|---|
| image または build が pin と不一致 | BLOCKED。観測正本を確定するまで W2 へ進まない |
| Gate Source と稼働 Gate の対応が取れない | REWORK。対象 process と Source path を再特定する |
| 読取はできたが内部状態が HTTP/ログに無い | ACCEPTED。W2 は隔離 Backend 最小観測追加を選ぶ |
| 内部状態が既存観測で取れる | ACCEPTED。W2 は既存観測を主経路にする |

### 7.7 W2 への供給

- 同一性判定
- 伝達経路図: Gate field → Backend JSON → thinking_end_tags → llama_params → sampler init → accept/apply
- 取得可能項目と取得不能項目
- 観測追加の要否
- 比較に使う request 識別子候補。W1 では新規 request を作らない

### 7.8 W2 以降の分岐

- W2: W1 の不足一覧から観測方式を確定する。内部状態が既存で取れれば追加実装しない。取れなければ隔離 Backend に remaining/state/force_pos/budget を request id 付きで出す最小観測だけを計画する。本番 Backend は変更しない。
- W3: W2 が追加観測を選んだ場合だけ実装する。
- W4: 異なる予算で実制御、自然終了、予算到達終了、最終回答保持を検証する。9B 排他。
- W5: S1-2 16/16 は再測定せず、変更影響がある場合だけ回帰する。
- W6: 真正適用の達成判定。

## 8. 技術実装方針の固定

### 8.1 S1-B2

基準: Q4_K_M、t6、cpuset 0-7、既存 batch/ubatch/KV/Context。保存値は t8/0-7 1.05 tok/s、t6/0-5 6.32 tok/s、t6/0-7 6.749 tok/s。CPU quota と cpuset を混同しない。追加候補は、既存測定で説明できない quota、実 CPU 使用率、thread 配置、context switch、CPU pressure、メモリ帯域、swap、RSS、prefill、decode に限る。CPU 8-11 禁止。本番無断変更禁止。

採否: 同品質で decode が基準以上、正答非退化、資源制約内。満たさなければ基準維持。

### 8.2 S1-B4

処理: 課題構造から初期予算を選ぶ → S1-B3 制御入口へ渡す → 回答 reserve を確保 → 未達・予算到達・矛盾を識別 → 必要時だけ追加推論または予算拡張 → 既存成果を保持し全再生成を避ける。単純キーワード一致だけで難易度を決めない。既存 planner の構造信号は再利用するが、128/320/512 は比較候補に留める。固定予算対動的予算を同一課題・同品質で比較する。精度低下、不要追加推論、総時間悪化なら固定予算または別候補へ戻す。

### 8.3 S1-B5

16/16 を保全する。PARTIAL と NOT_EVIDENCED を残さない。Plan-and-Solve は必要時の理解・計画・解決に使う。Self-Debug は観測結果に基づく自己修正に使う。CoT/PS/PS+ の既存不採用を無視して再導入しない。単純課題への強制二段階推論は禁止。公開セットは原典、固定版、利用条件、対象能力、正解独立性、MiMo 適合性を確認する。適切な公開セットが無ければ新規 gold を作らず Master 決裁へ出す。

### 8.4 S1-B6

保持情報: 原要求と制約、確定済み事実、未解決事項、根拠参照、現在の解決候補、継続状態。圧縮率だけで採用しない。原本参照による復元、欠落時復帰、空要約・失敗要約の保全、再圧縮反復防止を入れる。Stage 1 / 2 / 4 を混同しない。新規管理 DB を作らない。

### 8.5 S1-B7

Gate native tokenizer と llama.cpp cache 計測を使う。実 rendered token 列、原要求・制約・回答 reserve、安定 prefix と可変部分、重複除去、原本参照付き可逆圧縮、必要時だけ compaction、cache 無効化条件を実装計画に含む。指標は cache_n、prompt_n、prefill、decode、TTFT、総 wall、RAM、正答率。累積入力 token 数を実再計算量にしない。

### 8.6 S2-B6

Lord: Skill 正本・版管理、認可、正式役割、Work Graph、RunAuthority、独立評価・正式受入。AI Core: モデル実行、推論支援、Harness、Tool 実行接点、局所状態・計測。照合対象は命令記載の 13 資産。機能ごとに現行製品再利用、vendor 部品再利用、最小適合、不要重複除去を判定する。一括上書き禁止。dirty 81/83 を保全し、必要変更・試験専用変更・未採用変更・既存変更を区別する。今回は統合しない。

統合順序: 差分表固定 → Harness 側最小適合 → 製品 C2/D3/C4 接点への受け渡し → 契約試験 → 統合後実効確認。合格済み live は再実行しない。

### 8.7 E09

正式 3/4 同時条件を削除しない。既存 Lease、親 cgroup、モデル起動状態、実推論状態、CPU quota、cpuset、MemoryHigh/Max を対応付ける。常駐 3 + DASD ロードと、同時実推論は別条件として記録する。実行可能候補は、9B 排他を守ったまま 4B 側の同時実推論を原条件の範囲で試す構成である。真の競合が残れば緩和せず Master 決裁へ出す。

## 9. 正式要求対応

v1.1 §8 の意味上対応を維持する。16 ID、R1〜R7、E00〜E14、A〜G、4 責務、7 能力、14 開発能力は、実装・検証・正式受入まで接続する。正式受入は S4-B5。途中合格を繰り上げない。

## 10. 最初の単発作業

再開承認後の最初の単発作業は **S1-B3-W1** である。今回は実施しない。

## 11. 件数

- ブロック: 24
- 単発作業: 114
- 初期優先: S1-B3
- 最初の単発作業: S1-B3-W1

## 12. 参照原本

- 棚卸し commit `17983807ca6493baba6280072ebbba8d462267aa`
- v1.1 固定 commit `d3a237d78e9f9a9651981c189eb5d03e1d71e43c`
- [下位仕様](./LORD_ATOMIC_EXECUTION_PLAN_V1_2_WORK_SPECS.md)
- llama.cpp b13409 https://github.com/ggml-org/llama.cpp/tree/b13409
- mimoagent `c3df8469f250b15e7906487a6d52be4c1827a509`
- [監査パック](./audit/lord-inventory-20261219/)

## 2.1 Stage 1 実行契約：A群のみ

Stage 1の対象は推論基盤型のA群（動的思考予算、思考/回答分離、chat template、sampling、推論フォーマット、Context/Token/KV、可逆Compaction、checkpoint/continuation、自己検証・反証）だけである。S1-B1〜S1-B8はA群の実モデル・実行環境の観測で判定する。

実装装備型のB群（skill_search/skill_load、repo_map、LSP、Tree-sitter、bash/read/edit/test、MCP、GitHub/PR、Sandbox、PatchService、Reviewer）はStage 2以降である。Stage 1では新規B群実装・接続・効果測定を行わず、Tool呼出しや候補生成を推論性能の証拠にしない。17開発項目、22原試験、A〜G、正式受入条件は削減・変更しない.
