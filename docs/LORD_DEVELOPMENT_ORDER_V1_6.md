# Lord 開発目的・開発順序 v1.6 — 2026-12-18 Master再確認

本書は、2026-12-18 20:31 JST の Master 指示を現行の開発目的と開発順序として固定する。競合する旧設計・旧計画・旧方針固定の実行順序は本書が優先する。原受入、安全、認可、秘密、費用、CPU制約、POLICY-LOCK、本番変更の承認条件は維持する。本書単独では合格としない。実行状態と証拠は [Current #41](https://github.com/seigo-gace/debug-ai/issues/41) で管理する。

関連文書：[設計 v1.5.1](./LORD_DESIGN_V1_4.md) / [計画 v1.5.1](./LORD_DEVELOPMENT_PLAN_V1_4.md) / [推論支援 v1.5.1](./LORD_REASONING_SUPPORT_V1_5.md) / [完成マッピング](./LORD_COMPLETION_MAPPING_V1_3.md)。旧文書の非競合仕様、原16ID、原22試験、A〜Gは継承する。

## 1. 開発目的

公開OSSと実用済み公開資産を、完成品または部品として最大限活用する。極力自作せず、短期間で自律開発特化AI「Lord」を完成させる。

Lordの完成像は、開発要求を理解し、調査・設計・実装・Debug・検証を実用精度と実用速度で完遂し、その後に長時間の自発的開発、状態管理、障害復旧、独立評価、次作業への継続ができることである。

旧設計の役割分担や構造を再現することを目的にしない。速度測定、障害対応、基盤開発を本来の目的にすり替えない。

## 2. 開発順序

順序は固定する。各段階の実用完成を確認してから次の段階へ進む。前段階が未完のまま後段階を主作業にしない。

### 第1段階：MiMoの最大性能化

現在のサーバー環境で、MiMoの推論精度、速度、思考効率、資源効率を最大化する。推論速度だけの改善を完成条件にしない。既存の公開推論支援技術を最大限活用する。

第1段階に含むもの：

- モデル固有の推論品質。要求理解、複数条件の整合、反証、自己修正、回答切断や思考不足の切り分け。
- **推論支援（与件済み入力に対する MiMo の推論・回答のしかた）**：chat template / thinking 形式、思考と回答の分離、推論予算（reasoning budget）、[Plan-and-Solve](https://arxiv.org/abs/2305.04091)（論文プロンプトの再利用・引用）、Context / Token / Cache、checkpoint / compaction / 継続（長い思考の推論支援。第4段階 Agent Loop とは別）、必要な思考を切らない sampling 設定。
- 同一品質での速度、思考量、CPU/RAM/KVの資源効率。
- 量子化、runtime、threads、Context、投機的decode等の採否。採否は実測。量子化は Q4_K_M 精度ベースライン確認の後。本番量子化は変更しない。

第1段階に含めないもの：

- 速度数値だけを揃えること。
- 実装時の業務装備、GitHub/PR/配備、Cursor接続、Agent Loopの完成。
- 正常に終わった測定の反復。
- 4Bモデルの個別実用化をMiMo完成の前提にすること。

第1段階の実用完成：保存済み測定と必要な精度・思考・資源の確認により、現環境でMiMoの精度、速度、思考効率、資源効率が揃って最大化されたと判断できること。速度だけが上がっても未完成とする。

### 第2段階：開発能力の装備

最大性能化したMiMoに、開発に必要なTool、Skill、知識、調査、設計、実装、Debug、検証能力を装備する。既存公開資産と既存開発成果を最大限再利用する。4Bモデル（qwen38、deepseek4b、dasd4b）は必要に応じて補助として使う。独立レビューはMiMo以外のモデルを使う。

第2段階の装備は、開発作業そのものを完遂するための能力である。第1段階の推論支援と混同しない。

第2段階に含むもの：

- 調査、設計、実装計画、コード生成、Debug、試験、自己検証。
- **開発装備（リポジトリ・開発成果物の取得と操作）**：実装向け Skill/Tool 検索、RepoMap / LSP / Tree-sitter 調査、Edit/Test、GitHub/PR 等。
- 既存Harness、公開Skill、既存DebugAIの候補・試験・隔離資産の再利用（例：real-debug L1 修理 corpus は第2段階の開発能力証拠）。
- 実務実証に必要な最小のRead/Search/Edit/Test。

第2段階に含めないもの：

- 旧6役・4モデル固定割当の再現。
- Cursor実用完成や長時間自律Loopの完成。
- 新基盤、新KB、二重Loopの自作。

第2段階の実用完成：最大性能化したMiMoが、装備したTool/Skill/知識を使って、調査から実装・Debug・検証までの開発作業を実用精度で完遂できること。

### 第3段階：開発特化AIの実用完成

Cursor等から利用し、実際の開発を実用レベルの精度と速度で完遂できることを証明する。既存API/CLI/MCPと既存認可済み接続を再利用する。入口接続は本体能力の完成条件を置き換えない。

第3段階の実用完成：Cursor等の実利用入口から、実際の開発依頼を実用精度と実用速度で完遂できること。

### 第4段階：自律開発特化Lordの完成

実用完成した開発特化AIに、手足となるAI Agent Loop等を装備する。長時間の自発的開発、状態管理、障害復旧、独立評価、次作業への継続を実現する。既存RunAuthority、Work Graph、receipt、復帰機構を再利用し、別状態正本を作らない。

第4段階の実用完成：人手の都度指示なしに、長時間の開発を継続し、失敗から復帰し、独立評価の結果で次作業へ進めること。

## 3. 全段階の共通原則

- 公開資産の直接利用、部品利用、既存資産の最小改修を優先する。自作は不足部分に限定する。
- 既存の成功成果と測定原本を保全する。正常な測定の反復を禁止する。
- 各段階の実用完成を確認してから次へ進む。
- AIが使ってよいCPUは0-7のみ。8-11は使わない。
- 既存CPU使用制約、POLICY-LOCK、本番環境の変更承認条件を維持する。
- 本番モデル容器、Gate、親quotaの変更は、使い捨て測定で改善が確認できた設定だけを対象とし、**報告に加え Master 承認**が必要。承認なしに反映しない。
- 候補パッチはマージしない。fixture commitは変えない。本番 `debug-ai-debug-ai-1` は触らない。Secretは出さない。
- GPTの「4モデル固定・役割固定」は拘束しない。MiMo 9Bが開発の中核。4Bは補助。
- 旧v1.3の4責務7能力、旧v1.5.1のP0〜P6と4モデル個別実用化順は、原受入の追跡に使う。現行の実行順序としては本書が優先する。

## 4. 旧設計との差分

| 旧記述 | 現行 |
|---|---|
| 4モデルをMiMo→DeepSeek→Qwen→DASDの順で個別実用化する | 第1段階はMiMo最大性能化。4Bは第2段階以降の補助 |
| DeepSeek=設計計画、Qwen=調査/通常レビュー、DASD=仲裁、という固定担当の再現 | 固定役割分担の再現を目的にしない。独立レビューはMiMo以外 |
| P1完成後にP2〜P4へ進む | 第1段階完成後に第2段階。4B個別実用化を先行条件にしない |
| 推論支援Skillと実装時Skillを同じ装備として扱う | 第1段階は推論支援。第2段階は開発能力の装備 |
| 速度改善を主作業にする | 第1段階は精度・速度・思考効率・資源効率。速度のみでは未完成 |
| 親CPU 6を現行上限とする | AI用CPUは0-7。親quotaの実値とGate契約は実機で確認し、承認なしに変えない |
| ローカル正本をv1.3だけとする | 現行順序は本書。v1.5.1は継承仕様。v1.3は履歴と原受入 |

## 5. 現在地（2026-12-18）

第1段階は未完成。

確定していること：

- 投機的decode（ngram、Qwen draft）はこのCPUでは不採用。
- MiMo長文decodeは保存条件（親quota 600000、共存テナント ai-mimo9b cpuset 0-4、各結果ディレクトリ記録の cpuset/quant/image）の下で t8 より t6 が速い、という速度測定がある。恒常最適ではなく条件付き。第1段階の一部であり、完成ではない。
- Phase B に Q4_0 短い greedy 比較（1 件）あり。**Q4_0 appendix direct 16 件**は **`bench/results/20261218T153516Z/`** で **Lead 検証済み 14/16**（**再測定禁止**）。**Q4_K_M 採用維持**（16→14 精度低下）。**Q5_K_M ABSENT**（未測定・未 DL）。**IQ4_XS** は present だが Stage 1 では未使用（旧 server crash 観測は履歴）。
- 動的推論予算は現行llama.cpp/Gate契約では未送信。使い捨て llama.cpp サーバーであれば Gate/18189 修復なしに第1段階測定可能（本番反映・後段の前提として Gate は別途）。
- **Phase A 原本**（`/home/admin1/mimo-phase-a-20261217/`、`PHASE_A_36_DONE`、36 run・MiMo Q4_K_M・fixtures last-item/slug/percentage 等）は**既存の基礎能力測定**である。**再測定禁止。**
- **Phase A 混合エビデンス規則**：Master 正式合格 5/14（要求理解、Debug、コード生成、テスト、推論効率）は**第1段階完了証拠ではない**。うち **要求理解・推論効率**は第1段階でも再利用する既存証拠。**Debug・コード生成・テスト**は第2段階（開発能力）の証拠。残り9能力は Phase A 正式合格対象外。
- **Phase B 台帳**（`/home/admin1/mimo-phase-b-20261217/ledger.tsv`、27行・正式 Phase B 未完）は速度・合成系の既存原本。**再測定禁止。**
- **第1段階 S1-2 用閉じた与件済みセット**：`/home/admin1/mimo-phase-b-20261217/bench/stage1_published_appendix_gold_lock.json`（Plan-and-Solve 論文 Appendix A.2 由来 **16 items**；CommonsenseQA・StrategyQA 表は Q 単独では gold 不可のため除外）。独立計算 gold・**`measurement_performed=true`**（**`s1_2_direct_baseline_results_dir`**=`…/bench/results/20261218T150628Z`）。**当 baseline dir 再測定禁止**。**Phase A 36 の再測定はしない。**
- 既存Harnessにskill_search/skill_load、repo_map、lsp_lookup、read_budgeted等がある。第2段階装備の再利用候補。実選択品質はreceiptから未証明。

**S1-2（Lead 検証済み）**：結果 dir **`…/bench/results/20261218T150628Z/`** — 独立 gold **16/16**（再読確認済み）。**当 dir 再測定禁止**。**複数条件の整合は PARTIAL 上限**。**反証/自己修正は NOT_EVIDENCED**。

**S1-5（Lead 再読検証済み）**：結果 dir **`…/bench/results/20261218T151836Z/`** — **VERIFIED_COMPLETE**（**再測定禁止**）。CoT/PS/PS+ は **全 NOT ADOPTED**（§10.2.3）。

**Q4_0 appendix direct（Lead 再読検証済み）**：dir **`…/bench/results/20261218T153516Z/`** — **VERIFIED_COMPLETE**（**再測定禁止**）。verbatim Q only・**14/16**・**Q4_K_M 維持**（§10.2.4）。

**Q4_K_M `--reasoning-format deepseek` 試行（Lead 再読）**：dir **`…/bench/results/20261218T154746Z/`** — 使い捨て server **起動済み**（`second_9b_started=false` メモは**誤**）；**`--reasoning-format deepseek`**；payload **`Q: …\\nA:`**（**verbatim Q only ではない**）；**14/16**（T25 e1/e2 FAIL）；**reasoning_content 12/16**。**CONFOUNDED**（wrapper 同時変更）— **NOT ADOPTED**・**当 dir 再測定禁止**。**verbatim Q ＋ deepseek clean 比較は未実施**。S1-2 は Q4_0 と prompt_tokens **16/16 一致**で **verbatim Q 送信が強い証拠**。

**第1段階完了宣言はしない**。**独立レビュー**：Master 指示により **Opus quota 枯渇** — 以降の独立確認は **Lead 原本再読**（追加 Opus レビューなし）。**E08 / R6 / R7 は第1段階目的外**（§10.2 マッピング参照）。

未完成のまま残していること：

- **第1段階**（索引 **`bench/stage1_remaining_gap_inventory.json`** ＋ §10.2.6）：**`thinking_tokens` usage ABSENT**；**反証/自己修正 NOT_EVIDENCED**；**複数条件 PARTIAL**（T26 no-flip）；**S1-5**・**Q4_0** 検証済み・**Q4_K_M 維持**；**`154746Z`** confounded deepseek **14/16**・**NOT ADOPTED**・**dir 再測定禁止** — **verbatim Q＋deepseek clean 未実施**；資源・**042253Z UNKNOWN**・**reasoning-budget**・template/sampling/cache **UNMEASURED**；**checkpoint/compaction/continuation**（Stage 1・未測定）。
- **第2段階以降**：Phase A 正式合格外の**残り9能力**（主に開発能力・後段証拠。第1段階完了項目ではない）。
- 第2段階の開発能力装備の実用確認。
- 第3段階のCursor実用完成。
- 第4段階の自律Loop完成。

Gate 再起動・18189 停止・親 quota は、**本番反映と後段工程の前提**であり、第1段階の使い捨て測定の必須条件ではない。障害対応そのものを開発目的にしない。本番変更は Master 承認を含む承認条件に従う。

## 6. 実行役割の固定

全4段階の Lead / Composer / Opus の分担は [LORD_ROLE_LOCK_20261218.md](./LORD_ROLE_LOCK_20261218.md) で固定する。Lead は設計統合・判定・指示のみ。Composer は唯一の実装担当。Opus は Lead 依頼の設計/計画レビューと Composer 不能時のレビュー。**2026-12-18**：Master により **Opus quota 枯渇** — 当該時点以降の Stage 1 証拠確認は **Lead 原本再読**に置き換え（Opus 依頼は出さない）。

## 7. 次に進める作業

現在の主作業は第1段階である。

1. 保存済み測定を再利用し、正常測定を繰り返さない。
2. Phase A 36・Phase B 台帳を再利用し、**last-item/slug/percentage 等 Phase A fixtures の再測定はしない**。S1-2 は **`stage1_published_appendix_gold_lock.json`（16 items）に限定して実施可**（複数条件の整合・該当 cutoff 観測）。**Phase A / Phase B の再測定は禁止**。反証・与件済み自己修正は別 closed set 確定まで未採点。L1 debug-corpus 修理は第2段階。
3. **未了の Stage 1 公開接続**：**verbatim Q ＋ `--reasoning-format deepseek` clean 比較**（`154746Z` は wrapper 混在で **不可**）；template / sampling / cache / **reasoning-budget** / **checkpoint・compaction・continuation**。**S1-2/S1-5/Q4_0/`154746Z` 再測定禁止**。
4. 速度、精度、思考、資源が揃って最大化されたと確認できるまで、第2段階以降を主作業にしない。

第1段階の実用完成後に、第2段階の開発能力装備へ進む。

## Stage 1/2 capability boundary: A-group and B-group

Stage 1 is limited to reasoning infrastructure A-group: dynamic thinking and answer budgets, thinking/answer separation, chat-template and sampling configuration, reasoning format, Context/Token/KV-cache management, reversible compaction, checkpoint/continuation, and self-verification or contradiction checks. Evidence must distinguish requested settings from observed effects.

Implementation equipment B-group is Stage 2+: skill_search/skill_load, repo_map, LSP, Tree-sitter, bash/read/edit/test tools, MCP, GitHub/PR, Sandbox, PatchService, and Reviewer. Stage 1 must not add or connect new B-group functions. Tool availability or candidate generation is not reasoning evidence.

This changes evidence allocation only. The formal 17 development items, 22 original practical tests, A-G conditions, safety, and acceptance denominators remain unchanged. Stage 1 completion is judged only by reasoning quality, difficult-task performance, thinking efficiency, physical speed, and resource evidence.
