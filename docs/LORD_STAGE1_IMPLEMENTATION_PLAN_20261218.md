# 第1段階 実装計画 — MiMo最大性能化（2026-12-18）

現行順序は [LORD_DEVELOPMENT_ORDER_V1_6.md](./LORD_DEVELOPMENT_ORDER_V1_6.md)。本計画は第1段階だけを対象とする。第2〜第4段階は、第1段階の実用完成を確認するまで主作業にしない。

## 完成条件

現環境で MiMo の次の4点が揃って最大化されたと判断できること。速度だけでは未完成。**第1段階の完了判定は Lead が行う。Composer は証拠の提出のみ。**

### 判定可能な完了規則（4点）

1. **精度**：MiMo Q4_K_M の基礎推論は **Phase A 36（last-item/slug/percentage 等）で要求理解が既に証拠化済み**。**要求理解を再測定しない**。残るのは receipt で未裏付けの軸（複数条件の整合・反証・自己修正・回答切断のうち不足分）と、既存 greedy を超える量子化精度のみ。採点は決定的 oracle / 既存 public ツール（新規採点基盤は作らない）で独立実施し、**MiMo に自己採点させない**。**real-debug L1 修理 corpus は第1段階精度スイートではない**（第2段階）。
2. **速度**：保存済み測定を再利用する。**候補設定が変わった場合だけ**再測定する。
3. **思考効率**：思考が回答に届いているか。空回答、`finish_reason=length`、reasoning のみ、切断、正答あたりの thinking token を記録する。
4. **資源効率**：保存済み speed 証拠を再利用。使い捨て S1-2/S1-5/Q4_0 run では RAM/PSI/swap/RSS を **既に記録**（`stage1_remaining_gap_inventory.json`）。履歴 **`042253Z`** の当時 PSI/swap/RSS は **UNKNOWN** — **速度 suite 再測定禁止**。

### 最大化の意味

- **閉じた候補リスト**を評価するか、他候補が支配されていることを示す。非劣化の設定を1つ残し、却下案と証拠を残す。速度のみでは完了しない。
- **量子化候補（本番変更なし）**：まず Q4_K_M 精度ベースライン。基準後に Q5_K_M・Q4_0。IQ4_XS は crash 原因が分かるまで含めない。
- **採用規則**：Q4_K_M を精度ベースラインとする。後続候補は、独立精度がベースラインより**低下しない**こと、かつ思考・資源が**精度向上なく悪化しない**ことを満たす場合のみ採用候補とする。**速度のみの改善は採用にならない**。
- **その他の閉じた比較例**：使い捨てサーバーが対応する範囲の thinking budget on/off；Plan-and-Solve（[arXiv:2305.04091](https://arxiv.org/abs/2305.04091) の**公開プロンプトを引用して再利用**。独自書き換え禁止）vs 直接回答。量子化比較の補助として、使い捨てベンチ image に **llama-perplexity**（または同等の既存バイナリ）が含まれる場合だけ利用する。含まれなければ **ABSENT** と記録してスキップする。
- **評価パッケージ**：ホストに `lm_eval` / `evalplus` は現状ない。インストールしない。新規 eval 基盤は作らない。欠如を理由に採点基盤を自作しない。採点は決定論 oracle と既存 public ツール（上記）に限定する。

公開済み推論支援（第1段階定義は [v1.6](./LORD_DEVELOPMENT_ORDER_V1_6.md)）を最大限使う。自作は不足部分に限定する。

### 測定経路（Gate/18189 停止時）

第1段階測定は**使い捨て llama.cpp サーバー**で行い、**Gate 修復を前提にしない**。127.0.0.1 バインド、**18187–18190 以外**の未使用ポート、モデルは read-only マウント。測定後は起動した使い捨て容器だけ停止・削除。2つ目の 9B を上げる前に RAM/PSI を read-only 確認し、OOM や 9B 排他違反の恐れがあれば、承認済みの使い捨て例外なしに起動しない。共存負荷を記録する。**`--network none` は localhost 到達を阻む場合は要求しない。**

Gate / 18189 / 親 quota は**本番反映と後段**の前提。Gate 復旧を第1段階の目的にしない。

## 再利用する確定成果（再測定禁止インデックス）

正常測定は繰り返さない。原本は `/home/admin1/mimo-phase-b-20261217/bench/results/`。**空ディレクトリは成功測定ではない。**

共通保存条件（各 dir の run.log / metrics を正とする）：親 ai-core.slice **cpu.max = 600000 100000**、共存 **ai-mimo9b cpuset 0-4**、使い捨てベンチの **cpuset / quant / image（例：b13409）** を記録。下記「t6 > t8」はこの条件下の観測であり恒久最適ではない。

| ディレクトリ | 状態 | 内容要約 |
|---|---|---|
| `20261218T040455Z` | partial（smoke） | 極小 llama-bench smoke のみ。精度・長文の成功測定ではない |
| `20261218T040520Z` | partial（smoke） | smoke のみ |
| `20261218T040902Z` | superseded | 縮小 llama-bench。`042253Z` で置換。**再測定禁止** |
| `20261218T040928Z` | superseded | 縮小 llama-bench。`042253Z` で置換。**再測定禁止** |
| `20261218T041733Z` | superseded | 縮小 llama-bench。`042253Z` で置換。**再測定禁止** |
| `20261218T042253Z` | success | llama-bench 行列・Q4_K_M 基準 tg/pp・greedy/quant 品質比較。同 dir の **server completion の Q4_0 等は量子化比較用**であり、Q4_K_M 長文 decode 成功と読み替えない |
| `20261218T043837Z` | empty | 成果なし |
| `20261218T044901Z` | empty | 成果なし |
| `20261218T050423Z` | empty | 成果なし |
| `20261218T060459Z` | success | reviewer **t8** 行列 |
| `20261218T100926Z` | partial（smoke） | t8 smoke のみ。長文 decode 成功ではない |
| `20261218T101403Z` | success | サーバー長文 MiMo **Q4_K_M** t8 / t6 等 |
| `20261218T103826Z` | partial | `run.log` のみ（測定完了証拠として不十分） |
| `20261218T104356Z` | success | MiMo t8 long 再測定 |
| `20261218T104624Z` | empty | 成果なし |
| `20261218T105835Z` | success | MiMo t6 cpuset 0-7 long |
| `20261218T105946Z` | partial（smoke） | t6 smoke のみ |
| `20261218T110011Z` | empty | 成果なし |
| `20261218T111015Z` | partial | 実行スクリプトのみ（測定成果なし） |
| `20261218T111126Z` | success | reviewer t6 cpuset 0-7 |
| `20261218T114416Z` | empty/aborted | 作成のみ・測定未実施 |
| `20261218T150628Z` | success（S1-2 verified） | **S1-2** appendix 16 direct；独立 gold **16/16**；gold lock baseline；**再測定禁止** |
| `20261218T151836Z` | success（S1-5 verified） | **S1-5** CoT 16/PS 15/PS+ 15；全手法 **NOT ADOPTED**；payload 保存；b13409・Q4_K_M・18421；**再測定禁止** |
| `20261218T153516Z` | success（Q4_0 verified） | **Q4_0** appendix direct **14/16**；verbatim Q only；**再測定禁止** |
| `20261218T154746Z` | confounded（recorded） | Q4_K_M **`--reasoning-format deepseek`**＋**`Q:\\nA:`**；**14/16**；**NOT ADOPTED**；**当 dir 再測定禁止** |

ルートの `phase-b-measure-nohup.log` / `reduced-bench-nohup.log` はログファイルであり結果ディレクトリではない。上表は **2026-12-18 follow-up 時点**の `bench/results/` タイムスタンプ dir 分類（S1-2 進行分を含む）。確定済み dir は再測定しない。

- 投機的decode（ngram、Qwen draft）は不採用。
- llama-bench の Q4_K_M 値と、サーバー長文の Q4_K_M / Q4_0 値は取り違えない。
- Phase B の Q4_0 短い greedy 1 件は appendix **16 件 direct**（`20261218T153516Z`、**14/16**）とは別証拠。
- **Q5_K_M ABSENT**（未測定・未 DL）。**IQ4_XS** は present だが Stage 1 appendix 観測では未使用。

## 作業順

### S1-1 保存証拠の固定

1. 上記再測定禁止インデックスと、**Phase A / Phase B 原本**を `stage1_evidence_lock.json`（または同等の1ファイル）に固定する。
2. **必ず棚卸しに含める既存基礎測定（再測定禁止）**：
   - **Phase A**：`/home/admin1/mimo-phase-a-20261217/`、台帳 `PHASE_A_36_DONE`。36 run、MiMo Q4_K_M、fixtures **last-item / slug / percentage**、温度 0.2/0.4/0.6/1.0、seed 1–3。33 exit 0。非零：slug 0.2 seed3 exit124、slug 1.0 seed2 exit124、percentage 0.2 seed1 exit1。温度 **0.4：9/9 exit 0**。代表 receipt は harness debug/codegen 系・`thinking_tokens` null の事例あり。
   - **Phase B**：`/home/admin1/mimo-phase-b-20261217/ledger.tsv`（27行：24-run 行列 + D + rerun）。正式 Phase B 未完。`bench/results/` 速度・品質原本（上表）。
3. **Phase A 混合エビデンス**（Master 正式 5/14＝要求理解、Debug、コード生成、テスト、推論効率）：**5/14 は第1段階完了ではない**。**要求理解・推論効率**→第1段階で再利用する証拠。**Debug・コード生成・テスト**→第2段階。**残り9能力**は Phase A 正式合格外。
4. **第2段階のみ**：real-debug **L1+ 修理 corpus**（Phase A fixtures の再測定は禁止・Stage1 の新 suite に含めない）。
5. その他の与件済み候補（Phase B 合成 fixture、Plan-and-Solve 論文、保存 completion 等）は索引として列挙可。新 corpus・新採点基盤は作らない。`lm_eval` / `evalplus` はインストールしない。
6. **Lead が Phase A 証拠をロックし、不足する第1段階軸を指名済み**（2026-12-18 evening）。**S1-2 は 16 件 published appendix gold のみで実施可**（下記）。mapping 専用 Composer は計測しない。

### S1-2 MiMo Q4_K_M の精度確認

**前提（2026-12-18 evening）**：`stage1_published_appendix_gold_lock.json`（`/home/admin1/mimo-phase-b-20261217/bench/stage1_published_appendix_gold_lock.json`、**16 items**；CommonsenseQA T23・StrategyQA T24 除外）が閉じた与件済みセット。**S1-2 はこの 16 件に限定してブロック解除**。それ以外の新 corpus・Phase A 再実行は禁止。

**再測定禁止（不変）**：**Phase A fixtures（last-item/slug/percentage 等）の再測定はしない**。Phase A 36・Phase B `bench/results/` 成功原本の再測定もしない。新 suite で Phase A を繰り返さない。**L1 debug-corpus 修理は含めない**（第2段階）。**反証・与件済み自己修正**は本 16 件セットの範囲外（未採点）。

実施内容：16 件に対する oracle / 決定論チェックで独立採点（**複数条件の整合**）。同一 S1-2 実行で回答切断（success-side cutoff）を観測。採用規則は上記「採用規則」および **`bench/stage1_s1_2_s1_5_preregistration.json`**（実行は prereg＋ **`-fa` on `-ub 512`**）。

**Lead 検証済み（2026-12-18）**：dir **`bench/results/20261218T150628Z/`** — 独立 gold **16/16**；**再測定禁止**（§10.2 参照）。

使い捨て llama.cpp（Gate 不要）。本番 `ai-mimo9b`、Gate、親 quota、`debug-ai-debug-ai-1` は変更しない。CPU は 0-7 のみ。容器安全規則は上記「測定経路」に従う。

### S1-3 思考効率

思考が回答へ届いているか、切断、空回答、過大思考、予算不足を保存応答と必要な短い実行で切り分ける。現行契約で `reasoning_budget` が送れない事実を維持し、送れるようにする作業は不足が実証された場合だけ行う。Plan-and-Solve は [Wang et al. 2023](https://arxiv.org/abs/2305.04091) の公開プロンプトを引用して再利用する。

### S1-4 資源効率

**Lead 検証（2026-12-18）**：`bench/stage1_remaining_gap_inventory.json`。dir **`150628Z`** / **`153516Z`**：`resources_before`・server RSS・**`resources_after_teardown`** 等 **PRESENT**。dir **`151836Z`**：before・server_up・**`resources_after_completions`** **PRESENT**；**`resources_after_teardown.txt` なし**。履歴 speed **`042253Z`**：当 run の PSI/swap/RSS **UNKNOWN**（`resources_*.txt` なし）— **再測定しない**。

保存済み speed 結果から threads/cpuset/Context/KV を整理。候補設定変更時以外は speed 再測定禁止。

### S1-5 第1段階推論支援の効果確認

**Lead 再読検証済み（2026-12-18）**：dir **`bench/results/20261218T151836Z/`** — **VERIFIED_COMPLETE**・**再測定禁止**。b13409 `sha256:bb30a85b…`、Q4_K_M、cpuset 0-7、t6、ctx 16384、KV q8_0、fa/ub 512、`127.0.0.1:18421`；step1 payload 保存（0.4/1/1024）；`Q: {verbatim_q}. A: {trigger}`；direct **S1-2 16/16 再利用**；容器撤去・ai-mimo9b 未触（cpuset 0-4）。**CoT 16/16** NOT ADOPTED（効果未確認）／**PS 15/16**（T18:e1 180≠540）NOT ADOPTED／**PS+ 15/16**（T25:e2 yok≠yoka；step2 数値10件）NOT ADOPTED。切断系失敗 0；`reasoning_content` CoT 7/PS 2/PS+ 0 vs direct 11；**thinking_tokens absent**。elapsed は速度証拠にしない。**複数条件の整合 PARTIAL 上限**・**反証/自己修正 NOT_EVIDENCED**・**Stage 1 完了ではない**（§10.2）。

**第1段階（与件済み入力の推論・回答）**：chat template / thinking 形式、思考と回答の分離、推論予算、Plan-and-Solve（論文プロンプト）、Context/Token/Cache、checkpoint/compaction/継続、必要な思考を切らない sampling。

**第2段階へ移す（開発装備）**：実装向け Skill/Tool 検索、RepoMap/LSP/Tree-sitter、budgeted-read（リポジトリ原文）、Edit/Test、GitHub/PR。

第1段階の推論支援効果は**使い捨て llama.cpp サーバー**に対して確認する。**Gate / 18189 は不要**（待機・修復を S1-5 の前提にしない）。既存 Harness を使う場合は **使い捨てサーバーの URL を指す設定のみ**（本番 Gate 経由は Stage1 の必須経路にしない）。RepoMap / 実装 Skill 検索等は第2段階で評価する。

### Q4_0 appendix direct 量子化精度（Lead 再読検証済み）

**dir** **`bench/results/20261218T153516Z/`** — **VERIFIED_COMPLETE**・**再測定禁止**。b13409 `sha256:bb30a85b…`、`/models/quants/MiMo-V2.6-Distill-Qwen-9B-Q4_0.gguf`、cpuset 0-7、t6、ctx 16384、KV q8_0、fa/ub 512、`127.0.0.1:18422`；16 payload 保存（0.4/1/1024・verbatim Q only）；baseline S1-2 Q4_K_M **16/16 再利用**；容器撤去・ai-mimo9b 未触（cpuset 0-4）。**14/16**（T25:e1 **L M A E**、T25:e2 **JSMW**）。length/empty/leak 0；`reasoning_content` 9/16；**thinking_tokens absent**。**Q4_K_M 維持**（16→14）。**Q5_K_M ABSENT**。**IQ4_XS** 未使用。§10.2.4 参照。

### Stage 1 残ギャップ（Lead 検証索引）

正本 **`bench/stage1_remaining_gap_inventory.json`**（マッピング §10.2.5）。**Stage 1 未完成**。**Q4_K_M 維持**。

- **thinking_tokens**：usage **ABSENT**（usage/timings **PRESENT**；件数推定禁止）
- **reasoning_content**：S1-2 **11/16**；Q4_0 **9/16**；S1-5 step1 CoT **7/16**・PS **2/16**・PS+ **0/16**（**9/58** 全体カウントは **11/16 と非比較**）
- **反証 / 与件済み自己修正**：**NOT_EVIDENCED**（closed set なし）
- **複数条件の整合**：**PARTIAL**；T26 **no-flip 両件**
- **接続実験**：**`154746Z`** — deepseek＋`Q:\nA:` **confounded**（14/16・NOT ADOPTED・dir 再測定禁止）。**未了**：**verbatim Q ＋ deepseek clean**；template / sampling / cache / **`--reasoning-budget`**
- **S1-2 送信形式**：Q4_0 `153516Z` と **prompt_tokens 16/16 一致** → **verbatim Q** が強い証拠（`154746Z` は +5/+4 で wrapper 差）
- **checkpoint / compaction / continuation**：**Stage 1 長思考支援**（未測定）

### S1-6 第1段階の実用判定

Lead が完了規則に照らして判定する。Composer は4点の証拠を提出する。未達なら不足だけを直す。揃うまで第2段階へ進まない。**本番容器・Gate・親 quota の変更は報告に加え Master 承認が必要**（使い捨てで確認した設定に限る）。

## 実行分担

正本: [LORD_ROLE_LOCK_20261218.md](./LORD_ROLE_LOCK_20261218.md)

- Lead（司令塔）: 設計・計画のレビュー統合の決定、結果判定、次指示。**第1段階完了の判定**。実装・測定・ファイル編集・コンテナ操作はしない。Composer が同一障害を解消できないとき、採否が割れたとき、実装前の設計/計画レビューが必要なときに Opus を依頼。
- Composer: 唯一の実装担当。調査、実装、測定、記録、文書更新（指示範囲）、検証。指示範囲外の本番変更はしない。同一障害が2回続いたら停止して報告。
- Opus: Lead 依頼時の設計・計画レビュー、および Composer が同一障害を解消できないとき／採否が割れたときのレビューのみ。実装はしない。**2026-12-18 Master**：Opus quota 枯渇 — Stage 1 証拠の独立確認は **Lead 再読**に限定。

## 禁止

- 正常な速度測定の反復
- 速度改善だけを第1段階完成とすること
- 障害対応や基盤開発を主目的にすること
- CPU 8-11 の使用
- 本番変更の無断実施
- Secret の出力
- 候補パッチのマージ
- fixture の変更
