# Lord 最終開発・実装計画 v1.5.1 — 推論支援一体型個別実用化・装備・統合（外部レビュー統合版）

**現行開発順序は [v1.6](./LORD_DEVELOPMENT_ORDER_V1_6.md)（2026-12-18 Master再確認）が優先する。** 本書のP0〜P6、MiMo→DeepSeek→Qwen→DASD、P1完成後のP2〜P4は、現行実行順序としては失効する。原16ID、原22試験、A〜G、既存課題資産は継承する。各段階の実用完成を確認してから次へ進む。速度測定、障害対応、基盤開発を主目的にしない。

2026-12-14。Master採用方針による追加設計統合。外部レビュー統合済み。Master再開指示まで製品実装を保留。[推論支援詳細 v1.5.1](LORD_REASONING_SUPPORT_V1_5.md)を本計画の実装詳細とする。[現行設計](LORD_DESIGN_V1_4.md)に対応。**本書 P0〜P6 は継承仕様・履歴本文。現行の実行順序は [v1.6](./LORD_DEVELOPMENT_ORDER_V1_6.md) が優先。**[旧v1.4](https://github.com/seigo-gace/debug-ai/blob/ae1e3c387bcf9175e16796302f3cbc8a878f35c2/docs/LORD_DEVELOPMENT_PLAN_V1_4.md)・旧v1.3の原条件/試験/証拠を継承。実装は一作業ずつ実装→実試験→評価→修正→次作業。旧 MiMo→DeepSeek→Qwen→DASD の実装順は現行では維持しない。独立した情報取得・環境準備は資源と所有権の範囲で並行可能。全モデルの環境比較完了待ちは不要。P番号は工程順、原IDは不変。

責務範囲：AI Coreは4モデルの推論実行基盤・モデル別Harness・推論設定・計測・資源Lease・Docker componentを所有する。DebugAIリポジトリのLordは原要求、Work/依存、Role選択、役割別Tool/Skill/Rule、Evidence、Candidate、Sandbox、独立評価、復帰、承認、納品、API/CLI/MCP入口を所有する。公開実装の推論部品はAI Core側で再利用し、DebugAIにモデル推論Loopを複製しない。Lordの状態・成果・承認をAI Coreに複製しない。旧DebugAI・旧DQ記録は履歴および再利用候補に限り、現行の工程・完了判定・実行Sourceを拘束しない。F1専用アプリは完全凍結・削除済みで再作成しない。Cursor/Codex/MCP等は利用可能な入口から接続し、実接続確認時に正式採用する。

## 1. P0：最小環境固定・推論診断

対象：AI Core PR12登録477e5f8d。Lord製品SourceはCurrentが示す実行対象と実Sourceを実行前に固定し、da0782b2は過去の基準記録であって現行Sourceを拘束しない。設計文書、最新実装、実Host、Docker imageのSHAはCurrentで区別し、実行前に差分/実体を照合。既存実動中Run・証拠を保全。

対象モデルの実作業：
1. 元モデル/HF revision/GGUF SHA/量子化、実Template/tokenizer/EOS/stop/Thinking/parser、runtime build/image、実Context/threads/slot/CPU/RAM、実sampling/seed/budget、必要採用部品commit・依存lock/license/NOTICE・重大脆弱性を確認。再利用できる証拠は回収し不足だけ確認。
2. 設計§2のモデル・用途別初期プロファイルを使用。旧設定を対照とし、実推論・最終回答が正常に成立するかを下表の診断課題で分類。入力理解、推論、回答切断、Template/parser、資源、Tool/環境の失敗を分離する。
3. 同じ課題でload/TTFT/prefill/decode t/s、全token、queue/総wall、CPU/RAMピーク/pressure/swap/OOMを実測。現行Q4/CPUは比較開始点。実Template/Token prefixとcache再利用量を対象モデルの既存診断/必要な短い比較で確認（全モデル一括実測をP1開始条件にしない）。MiMoは固定schema vs 動的schema、可変情報末尾追加 vs 過去履歴書換え、冷温を分けて計測し、現成功Q4を保持。Q5比較にはprefill/decode・RAM/PSI/cacheを含める。MiMo Q4対Q5を優先、IQ4は必要時比較。他モデルも不足があれば同一モデルの量子化/runtime/Context/資源/ハードウェアを改善。DASD長考の段階比較は当該P4で必要時、P1開始条件にしない。3常駐＋DASDのロード・長Context時のメモリは現認可資源内で確認、OOMを起こすまで無理に走らせない。
4. 既存実行境界に設計§5の最小アダプタ項目を対応付ける。AI Core候補max_active=4と現運用の4B最大2・9B排他の競合を所有者側の既存lease/validatorで整合。環境改善を評価しE09の原3/4物理同時条件は削らず、該当受入だけ未達管理。

| AI | P0診断用の短い課題（Toolなし1件＋役割スモーク1件） |
| --- | --- |
| MiMo | 短い推論課題1件。実務スモークは隔離済み既存小規模関数修正→実test |
| DeepSeek | 複数条件を含む短い推論課題1件。実務スモークは既存短い要求の設計計画またはログ診断 |
| Qwen | 資料と出典の対応を確認する短い課題1件。実務スモークは既存版付き一次資料の実取得/照合 |
| DASD | 競合案の反証を確認する短い課題1件。実務スモークは既存難問/仲裁資料から根拠付き判断（Tool不要） |

P0は原因分類と最小安全実行条件の確認。短い診断の合格を実務合格にしない。原本から実際の入力・期待成果を固定、既存同条件結果を再利用し、対象モデルの基本応答・実測・実行境界が成立した時点でその実務工程へ進む。失敗した能力はP1〜P4で改善し、無関係な量子化比較、Qwen profileスイープ、DASD長考スイープをP1の前提にしない。Qwen/P4の比較は各工程入口の必要な原課題で実施。

## 2. P1〜P4：モデル固有推論・推論支援装備を一体開発→実務の完成

P1〜P4のモデル固有推論・Harness・推論プロファイルはAI Core側で実装する。DebugAI側は既存AI Core境界を通じて、原要求・Role別Tool/Skill/Rule・Evidence・Candidate・Sandbox・独立評価・復帰・納品を接続する。

各工程で固有推論、推論支援Skill/Tool、情報・Context・実行核を一体改善し実務を完遂する。短いToolなし診断は原因切分け用であって装備導入禁止条件ではない。広い能力の利用可能化と段階取得を同時実装し、既存成功直接経路を対照に必要部品から採用。外部操作・製品固有装備はP5/P6。必要な実行基盤なしの直接chat、実行基盤だけのTool mock、形式出力のみを合格としない。テストは原R/E課題を再利用し、下表は既存試験に含める観点（新正式IDなし）。通常・未見・失敗修正を含む各4観点の必要成果を満たす。

| 工程 / AI | 代表実務と独立合格条件 | 既存対応 |
| --- | --- | --- |
| P1 MiMo | ①実Repo要求・依存・原文を特定、期待ファイル/関数/呼出を一致。②新規CLI/機能を隔離内で実装し全要求・機能/回帰・保護holdout。③複数ファイル障害を再現し原因・正しい差分・red→green・既存契約保持。④失敗テストを分析し局所修正、保存済成果再利用、再試験成功。元Repo不変、候補と試験のhash一致 | R2/R6/E01/E02/E03/E04/E05/E07 |
| P2 DeepSeek | ①自然な複合開発要求から必要条件をすべて理解し、既存設計8/計画9の原要件に対応。②依存/制約に矛盾しない実行可能計画・代替案。③複数原因仮説、実Evidence・反証・原因oracle一致。④条件変更/不足資料で必要な再計画、不明と確定を区別。過剰分解・虚偽事実・依存違反なし | R1/R3/R5/E01/E04/E05/E12 |
| P3 Qwen | ①指定版の一次資料を実検索/取得し出典・原文・結論一致。②複数資料の差異/矛盾/不足を比較、裏付けなき断定なし。③正常候補と欠陥候補を独立Source/diff/testから判定。④根拠不足/誤合格/取得失敗を正しく扱い必要情報だけ再取得。出典捏造・誤合格0 | R4/R7/E06/E13/E14 |
| P4 DASD | ①高難度実問題を資料から推論・解決。②競合仮説を実証拠で反証・支持。③計画/候補の見落とし、矛盾、根拠不足を独立検出。④意見不一致を仲裁し根拠不足時は保留、通常Workへ戻れる助言。承認/Tool実行権限なし | R7/E00/E12/E13 |

判定：上記4観点の具体的な原R/E課題を実行前に選定し、原要求・期待成果・独立oracle/実testを満たす。重要欠陥/誤合格/要件欠落/許可外効果/重複効果/人手による答え補完0。既存証拠を再利用し、未見課題や必要な別seedで再現性を確認。許容時間はP0実測と課題の必要処理量から設定。既存R2/R7同品質30%以上改善目標を維持し、新拒否Gateにしない。P1〜P3は原Source/oracle/実testと独立監修、資格済Qwen/DASDは後段の原評価へ適用。

実装接点：

- P1：既存AI Core MiMo HarnessのMimocodeAgent/Native Tool/実Token/Gate/隔離を維持。MiMo CodeのSkill/Tool検索・budgeted-read・Context/局所継続、既存LSP/依存探索・Aider RepoMap等を必要に応じ部分採用。[推論支援詳細 v1.5.1](LORD_REASONING_SUPPORT_V1_5.md)の全開発推論能力を既存4観点/原R/E実務で品質・自律性・速度を実証。sandbox-patch-candidate.js / sandbox-verification.js / sandbox runner/保護oracle、tool-loop.jsの認可・durableHooks/receipt/effectの必要部品を利用。新規/修正/依存資格a/b/cを保持。mini-swe-agentは対照・必要部品で二重Loopにしない。
- P2：Plan-and-Solve＋単純逐次read-onlyを対照に、smolagents ToolCallingAgent＋OpenAIModelの構造化複数Tool callを実Gateで比較。必要read-only Tool/観測を利用、native Toolが不適合なら逐次資料供給に切替。LLMCompilerのparser/依存束縛は独立読取並列だけでA/B、失敗時逐次。計画/推論能力を先に成立。既存command-module/index.js / work-graph.js の最終契約はP5/P6で適合。
- P3：現採用蒸留のreview profile（presence 0/0.5/1.0、必要時1.5・temp比較）と原review fixtureの反復/切断/誤合格/品質/総wallを比較。Qwen-Agent FnCallAgent/TextChatAtOAIの公開実装、SkimSearchの段階取得・masking必要部、既存evidence-search.js / source-verifier.js / read-only-tool-runtime-base.jsの実検索/原文。調査とレビューfresh context分離。
- P4：DASD公式推論形式/実llama.cpp reasoning budget/回答reserve、旧bounded-reasoning対照。初期短い予算（4k〜8k候補）・実decode/品質/所要時間から長思考拡張を選定、全水準反復不要。現工程を優先する既存Leaseで実行し、未資格のDASDでP3を止めない。既存workflow.js consultExistingHypothesisにadvisory成果を接続、Qwen通常Reviewer置換なし。

### 既存課題資産と実施順

再利用する診断用の実Sourceを対象Run開始前の実revisionに固定（da0782b2は履歴、現行候補の固定値ではない）。P0の短い課題に既存原本の入力を利用し、正式R/E試験は元の実務課題・期待成果・受入契約を使用。保護holdout・oracle・参照解答をモデルへ渡さない。

| AI | 既存課題資産／選定例（診断・比較用） |
| --- | --- |
| MiMo | [real-debug-corpus.json](../scripts/real-debug-corpus.json) L1-01/L1-02/L1-03の未使用・未保存条件から必要な最小件数、[codegen-benchmark-suite.js](../scripts/codegen-benchmark-suite.js) s01等、R2/R6/E01/E03原課題。 |
| DeepSeek | [causal-scout-skill-effect-benchmark.js](../server/control/causal-scout-skill-effect-benchmark.js) failure_taxonomy/source_runtime_correlation/alternate_hypothesis、[diagnoser-skill-effect-benchmark.js](../server/control/diagnoser-skill-effect-benchmark.js) competing_falsifiable_hypotheses等、R1/R3/R5原課題。 |
| Qwen | [researcher-skill-effect-benchmark.js](../server/control/researcher-skill-effect-benchmark.js) exact_version_binding/contradictory_evidence_retention/no_evidence、[local-reviewer-benchmark.js](../server/control/local-reviewer-benchmark.js) benchmarkFixture/verificationRecords、R4/R7/E06原課題。 |
| DASD | 既存競合仮説・反証課題（diagnoser benchmarkのcross_refutation/correlation_insufficient等）、R7/E12原証拠。advisory接続は[既存相談回帰](../server/tests/hypothesis-feedback-recovery.test.cjs)を再利用し、mock回帰を実モデル実用性と区別。 |

P0は原因分類、P1〜P4は推論支援込み実務成果、P5は残る製品固有装備の差分評価、P6は統合・正式受入。実施前に既存入力/対象revision/期待成果/許容時間を該当Runに記録。変更軸は可能な限り分離（相互依存設定はセットで比較）。focused test→個別holdout、全回帰は統合・正式受入時または実際の影響範囲で必要な時。直接推論・mock・CIのみを実務合格にしない。P4をP1〜P3の前提にしない。

### P1再開の実装順（レビュー確定後）
1. 現成功版358d53a91等の実Source/依存・profile/receipt・候補/試験原本を既存経路で固定。L3-01/L3-02/L4-03保存済み比較基準。実物取得不可は不明としてCodexの現環境から回収。非公開原本は公開文書に置かない。
2. 既存推論・Tool/Skill・Context・検索の重複を対応付け、成功直接経路を保持。実Template/Token prefixとcache測定、安定schema・可変末尾、軽量能力目録・必要時検索/本文取得、予算付き原文・既存LSP/RepoMapを必要単位で一体実装。検索追加turn/cache無効化/初期索引も測定。全装備完成待ちにしない。
3. 原R2/E01/E03/E07等を利用し、実Repo調査・新機能・Debug・自律局所修正を実証。逆依存・変更影響・テスト選択・ログ解析・必要時bisect等は既存機能と公開部品を再利用し、必要な原試験を省略しない。能力群の不足に応じ公開Skill/Tool/Context/回復を追加・修正、成功証拠継承。根拠なしの速度改善報告禁止。
4. P1の能力・品質・速度・局所復帰を確定後P2→P3→P4。共通部品のみ共有、モデル固有方式・権限・能力・計測を分離。P5/P6へ継続し全原受入達成。
Codex逐次、独立調査/準備のみ並行可能。GPT由来の8step/900秒/8K/16K/固定Skill数等は恒久制約にしない。必要な認可/安全/成果保全/費用境界は維持。実装詳細・比較・選定は[推論支援詳細 v1.5.1](LORD_REASONING_SUPPORT_V1_5.md)。レビュー段階で製品Source/Host/Run変更なし。

### 実装境界・個別成立の具体化
[推論支援詳細 v1.5.1](LORD_REASONING_SUPPORT_V1_5.md) §11の所有者/接点表を採用。P1〜P4は上記原4観点の独立成果を個別資格とし、実行前に対象Runの実commit・ファイル/テストコマンド・原oracle/期待成果・実input/出力/Thinking/時間/資源予算・復帰条件を既存Current/receiptに固定。固定値の一律上限や追加試験IDを新設しない。P2の複合WorkはAIが意味上の依存・代替・再計画を決め、機械は既存型/循環/順序/参照を検査。P3では原文/URL/版/hash/抜粋を機械確認、Qwenが関連性・矛盾・妥当性を判断し不足を保持。P4はQwen通常レビューの代替にしない。P5/P6の正式合格は原条件の残りを実証。

## 3. P5：残る製品固有実作業装備の追加・比較

全4AIの推論支援込み個別実用を先行し、知的能力/速度に必要なSkill/Tool・安全/隔離/実Tool/状態を先行利用。成立後、現行DebugAIの必要装備を責務・既存Source・依存・成果で棚卸しする。旧DebugAIは凍結済み資産として、再利用対象を個別に照合し、現行工程の設計・Source・完了判定を拘束させない。公開基盤にある同等機能の重複を排除。既存必須機能を削らない。

比較順：推論支援込み個別実用合格時のcommit/weight/profile/原成果・実testを固定→残る製品固有Skill/Tool→必要Rule/Prompt→正式検証/成果/復帰/専門連携。依存単位ごとに製品固有追加装備なし（推論支援込み資格済み版）/現行方式/必要な代替方式を同一原課題・oracleで比較。成功率・要求充足・誤合格・品質・総時間・Token・復帰・安定性・人的介入が改善/非劣化なら採用。悪化時は資格済版へ退避し必要責務を別方式で実装。Rule/Skillのオンデマンド選択・段階開示を基本。前後の既存version/Run/Evidenceで検証。

| 装備 | 既存接点 | 判定 |
| --- | --- | --- |
| 個別Prompt/Rule/Skill | invocation-compiler.js / role-contracts.js / skill-registry.js / production-skill-procedures.js | AIの固有推論・知識利用を強化。巨大固定prefix/全Skill送信・形式強制で劣化させない。推薦と認可を分離 |
| 専門Tool・情報 | tool-loop.js / read-only-tool-runtime(-base).js / tool-risk.js / typescript-lsp.js / evidence-search.js / source-verifier.js | 必要情報・原文・実Tool/観測・版・安全、未選択許可済Tool利用、外部データを命令にしない |
| 編集・試験・品質 | sandbox-patch-candidate.js / sandbox-verification.js / completion-gate.js / role-work-item adapters | 実候補・全試験・独立review・局所修正、旧最終Schemaは出口で適合 |
| 永続・復帰・依存 | run-authority.js / durable-workflow-stage.js / role-work-item/continuation.js / work-graph-execution.js | 同一Run/効果ID、保存成果再利用、unknown effect照合、部分失敗復帰 |
| 司令塔/相談 | command-module/index.js / work-graph.js / workflow.js consultExistingHypothesis | 適格モデル・役割選択、必要時のみ相談、DASD助言/通常復帰、全原要求 |
| 性能 | ai-core.js / model-profiles.js / role-runtime-budgets.js / AI Core Jev/fern | 実推論・総時間・品質、現環境/改善候補の比較、非互換/棄却は通常推論 |

現行固定6役互換・旧成功資産は保全。Dev KB/ModuleCatalogは現工程外。必要機能の公開代替は実際の効果で判断。

## 4. P6：統合・実利用・正式受入

> **P6「DeepSeek 司令塔」等の固定役割記述は v1.5.1 継承仕様。** [v1.6](./LORD_DEVELOPMENT_ORDER_V1_6.md) では固定役割再現を目的としない。

P1〜P4の実用能力とP5の装備後品質を前提に、既存personal-development-api/RunAuthority/Work Graphへ統合。原要求・対象revision・割当・許可・依存ref・model binding・deadlineを既存型で渡し、候補/成果/実test/evidence/receipt/不足/再開点を既存型で返す。原要求の全完遂、分業・独立評価・必要時DASD相談・親統合、通信断・再起動・未知効果・復帰、実納品を実証。DASDは原要求/候補hash/根拠/判断課題→支持・反証・不足・助言、既存consultExistingHypothesisのbinding/ADVISORY\_ONLY契約、承認しない。新Judge APIなし。

Lord本体の実用化を優先し、利用可能になったGPT/GitHub/ServerTerminal/Cursor/Codex/MCP入口から既存契約へ接続する。入口接続はLord本体の能力完成条件を置き換えない。新専用アプリは作成しない。安全な正式配備・実SHA/image/model/設定readbackと実復帰。必要な承認のみ取得。

P6入口は各AIの基礎/装備後の資格済bindingを照合し、変更影響がある場合は代表実務を再現。統合に起因する劣化を局所修正する。E08/E09/E10/E11/E14等のシステム全体の受入は本工程で完結させ、単体工程では該当する能力・安全・復帰の部分証拠だけ取得する。

## 5. 全16開発IDの追跡（正式ID不変）

| ID | 新工程 / 実装接点 / 原試験 |
| --- | --- |
| A1 | P0/P5/P6 personal-development-api/run-authority/http、受付・同一Run・復帰 E08/E14 |
| A2 | P6 bin/debugai.js/bin/debugai-mcp.mjs/mcp/server.mjs、実Cursor既存入口 E10 |
| A3 | P0/P1〜4/P6 AI Core/model-profiles/roles/lease、実モデル・資源 E00/E09/E13 |
| B1 | P6 server-command-request/gitops-request/actions-artifact-evidence、GPT/Host実委任 E08/E11 |
| B2 | P1〜5/P6 role-modules/personal-development-api/develop-lane、7能力直接成果 R1〜7/E10/E11 |
| C1 | P2/P5/P6 command-module/work-graph/workflow、設計計画・依存 R1/E01/E04/E05/E12 |
| C2 | P1〜5 role-contracts/invocation-compiler/Skill/Tool、固有推論と実Tool R1〜7/E00/E09/E14 |
| C3 | P1〜5/P6 work-graph-execution/role-work-item/durable-workflow-stage、個別成果・継続 E07/E08/E09/E12/E14 |
| C4 | P1/P3/P5/P6 sandbox-patch-candidate/sandbox-verification/completion-gate、生成・Debug・独立試験 R6/R7/E01〜05/E07/E12 |
| D1 | P0〜6 AI Core/role-runtime-budgets/work-graph-execution、品質付き速度・資源 E09/E13 |
| D2 | P0/P5/P6 Jev/fern既存互換・通常fallback E13 |
| D3 | P1/P3/P5 typescript-lsp/evidence-search/source-verifier/tool-loop、原文/検索/Context R2/R4/E06/E13 |
| E1 | P1〜6 real-debug-corpus/sandbox-verification/completion-gate、原oracle・実成果 R3/R5/R6/R7/E01〜07/E12〜14 |
| E2 | P1〜6 resumable-skill-effect-suite/local-reviewer/consultation、専門実用/独立評価 R1〜7/E01〜07/E12〜14 |
| E3 | P6 personal-development-api/http/CLI/MCP/GitOps、実入口/納品 E10/E11/E12 |
| F2 | P6 compose/Dockerfile/live-runtime-readback/host-gitops-runner、正式配備・復帰 A〜G/E08/E14 |

F1専用アプリは製品対象外として完全凍結・削除済みであり、P0〜P6の実装対象・正式受入の前提にしない。元詳細Source/test mappingは以下v1.3を継承するが、旧設計・旧DebugAIの記録は履歴および再利用候補に限る。新実行核が既存契約を満たす範囲で変更対象を明確化し、実Source/実test/実成果へ結合する。

## 6. 原22試験・A〜Gの保持

下表はトレーサビリティであり、列挙された試験を工程ごとに全件再実行する命令ではない。部分証拠を後続へ継承し、原条件の残りだけ実施する。

| 原試験 | 主工程 / 原条件の出口 |
| --- | --- |
| R1 | P2/P5/P6 原要求全件・設計8/計画9・依存・独立 |
| R2 | P1/P5 実Repo・物理model・原文・依存・性能 |
| R3 | P2/P5 複数仮説・反証・実根拠 |
| R4 | P3/P5 版別一次資料・不足回復・性能 |
| R5 | P2/P5 実再現・原因oracle・解決案 |
| R6 | P1/P5 新規/修正・実差分・test/holdout・統合 |
| R7 | P3/P4/P5 正常/欠陥/誤合格/不足の独立評価 |
| E00 | P0/P4/P6 4物理ID/3常駐＋DASDロード解放（変更採用時は実構成整合） |
| E01 | P1/P2/P3/P5/P6 原CLI全要件・実コード・新test・Sandbox・独立review・API |
| E02 | P1/P5/P6 既存限定正式受入保全、変更影響のみ再資格 |
| E03 | P1/P2/P3/P5 複数ファイルDebug・red/green・oracle・holdout・独立 |
| E04 | P1/P2/P5 実API仕様・正常/異常/認証/timeout |
| E05 | P1/P2/P5 責務分離・局所編集・既存回帰 |
| E06 | P3/P5 一次根拠・版・ライセンス・実採用 |
| E07 | P1/P5 同一Run局所修正・再試験 |
| E08 | P5/P6 通信断/restart/同一Run/重複効果0 |
| E09 | P0/P6 実物理並列・競合・資源（原3/4条件は未解決） |
| E10 | P6以降 利用可能なCursor/Codex/MCP等の入口接続・原要求→成果。新専用アプリは作成しない |
| E11 | P6 GPT/GitHub/ServerTerminal実委任・回収・継続 |
| E12 | P2/P4/P5/P6 複合開発・難問相談・反証・裁定・元要求 |
| E13 | P0〜6 同品質総時間・Jev/fern・資源・相談比較 |
| E14 | P1〜6 全原異常・権限・未知効果・合法作業復帰 |

A=実4モデル/資源、B=4責務7能力・独立・並列、C=実利用入口、D=実開発課題、E=重複/欠落/許可外/虚偽0・復帰、F=品質付き高速化、G=実正式配備/読戻し/安全/復帰。原要件を保持し既存最新訂正の入口条件のみ適用。現時点4責務0/4、7能力0/7、16ID0/16、22試験1/22(E02)、A〜G0/7。設計完成と実製品完成を分ける。

## 7. リスク・復旧・短期完成

| リスク | 選択・対処 |
| --- | --- |
| 推論品質不足/反復/切断 | 実Template/設定/推論予算/量子化/runtimeを切分け、同一モデルで公開実績技術を適用。Tool増設で隠さない |
| CPU時間/Memory不足 | 既存cache/CPU最適化・資料/分解・量子化・開発環境/ハードウェア改善を比較。4モデル構成保持、必要機能削減なし |
| DeepSeek DAG破綻 | LLMCompiler不採用または読取のみ、Plan-and-Solve逐次で完遂 |
| MiMo危険操作/無限反復 | 既存隔離・認可・timeout/step/receipt・未知効果回収・保存済成果から局所再開 |
| Qwen Context/要約遅延 | 原文保存、必要範囲取得、maskingなしとの総時間比較、必要根拠を削らない |
| DASD誤判断/長思考 | 公式形式・回答reserve・独立oracle、一貫性確認、不明/反証、必要時Master判断 |
| 公開依存/権利/保守 | 実採用範囲のみcommit/lock/license/重大脆弱性、適合しない部品は実績ある代替。GPL一律排除なし |
| 装備追加で性能低下 | 直前資格済版へ退避、必要装備の方法を修正 |
| E09現物理条件競合 | 環境改善で原試験達成を検討、不可能なら調停、他工程継続 |

新規試験管理基盤なし。P0〜P4の比較・修正を意味のある実務単位で実施し、成功条件を満たすまで進める。Codex逐次。未実証の工期・速度・合格を作らない。実測で最短の有効経路を選ぶ。旧計画は [v1.3履歴・非競合契約・原試験詳細](LORD_DEVELOPMENT_PLAN_V1_3.md) に保全。

