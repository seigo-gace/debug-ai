# Lord 最終開発・実装計画 v1.4 — 推論能力先行、個別AI実用化、装備追加、統合

**GitHub現行正本・再レビュー対象**。Master指示および3レビュー統合版。2026-12-14。Notion正本（https://app.notion.com/p/42fcdcf128e4818c9e92d5e0f2273584）のv1.4本文を収録。v1.3の競合記述は失効し、非競合仕様・既存試験・証拠を継承。製品実装・実機受入を宣言するものではない。

2026-12-14。正式設計 [Lord｜統合開発設計 v1.4](LORD_DESIGN_V1_4.md) に対応。仮設計v0.3と3レビュー、Master最終訂正を統合。以下が現行計画、従来v1.3の競合順序は失効、非競合の原条件/具体試験/Source mapping/証拠は継承。P0〜P6は実施順の説明で新規受入IDではない。Codexは一作業ずつ実装→実試験→独立評価→必要修正→次作業。実用化を目的にし、確認・計測・CI・記録だけで終わらない。

## 1. P0：実環境・推論条件・採用資産の固定

対象：AI Core PR12 477e5f8d8366b416ba49a2a055bb0face13aaa45、Lord PR115 da0782b2dc91c3ac144e576dfb26fb35934a481b（双方Draft未Merge、最新未Push/実Host未確認）。実動中Runを保全し、最新差分・実Hostの既存証拠を優先。再DL・再起動・同じ失敗条件の再試験を無意味に行わない。

実作業：

- 4モデルの実HF revision/weight SHA/元モデル/量子化/Template・EOS・stop・Thinking・Tool parserを正本照合。runtime build/image digest/CPU・OS・依存/threads/slot/cache/Context/設定/seed、公開実装commit/採用部品/必要依存/license/重大脆弱性を既存証拠へ記録。
- 直接推論を用い、各モデルの通常理解・知識活用・条件付き推論・矛盾/誤りの検出・最終回答、Thinkingと回答の完結を確認。既存正式課題の一部から失敗原因を切り分ける。公開推奨設定を初期候補に、現行共通temperature0/0.2・Template kwargs・最終JSON等の影響を分離。基礎能力が不足する場合は推論条件・推論技術を優先改善し、Tool/Agent/Rule追加で隠さない。
- 既存実測を再利用し、cold/warm load、TTFT/prefill/decode t/s、input/output/Thinking token、総wall/queue、peak RAM/CPU/pressure/swap/OOM、長文・ツール時の劣化を測定。公開例示4B 8〜10t/s、9B 4〜5t/sは診断参考。現在の4モデル構成を維持したQ5/IQ等の量子化、runtime/CPU最適build、Context・資源配分、開発環境・ハードウェアの改善を積極比較し、総時間と品質に利益があれば採用候補とする。費用/本番変更等の実際の承認のみ保持。
- 現CPU6/High34GiB/Max36GiB/3常駐＋DASD呼出/4B最大2・9B排他の運用に対し候補policy max\_active=4等の実矛盾を確認。既存AI Core validator/leaseの所有者側で整合。E09原3/4物理同時条件は資源改善の可能性を比較し、未解決なら該当受入だけ保留。他工程停止なし。

P0出口：再現可能な実体・基本応答・推論品質/失敗の分類・実測ベースライン、採用依存と認可、安全な実行条件、下記課題/評価/比較方法が成立。環境全調査を延々継続せず、各AIに必要な条件が確認できたら当該P1〜P4へ進み改善を完遂する。P0は全モデルの実務合格を要求する循環条件ではない。新Gateサービスなし。

## 2. P1〜P4：基礎推論改善→実務の完成

各工程の最初にそのモデルの推論能力を成立させ、次に公開実行核の最小機能を使い実務を完遂する。両者を反復改善。必要な実行基盤なしの直接chat、実行基盤だけのTool mock、形式出力のみを合格としない。テストは原R/E課題を再利用し、下表は既存試験に含める観点（新正式IDなし）。通常・未見・失敗修正を含む各4観点の必要成果を満たす。

| 工程 / AI | 代表実務と独立合格条件 | 既存対応 |
| --- | --- | --- |
| P1 MiMo | ①実Repo要求・依存・原文を特定、期待ファイル/関数/呼出を一致。②新規CLI/機能を隔離内で実装し全要求・機能/回帰・保護holdout。③複数ファイル障害を再現し原因・正しい差分・red→green・既存契約保持。④失敗テストを分析し局所修正、保存済成果再利用、再試験成功。元Repo不変、候補と試験のhash一致 | R2/R6/E01/E02/E03/E04/E05/E07 |
| P2 DeepSeek | ①自然な複合開発要求から必要条件をすべて理解し、既存設計8/計画9の原要件に対応。②依存/制約に矛盾しない実行可能計画・代替案。③複数原因仮説、実Evidence・反証・原因oracle一致。④条件変更/不足資料で必要な再計画、不明と確定を区別。過剰分解・虚偽事実・依存違反なし | R1/R3/R5/E01/E04/E05/E12 |
| P3 Qwen | ①指定版の一次資料を実検索/取得し出典・原文・結論一致。②複数資料の差異/矛盾/不足を比較、裏付けなき断定なし。③正常候補と欠陥候補を独立Source/diff/testから判定。④根拠不足/誤合格/取得失敗を正しく扱い必要情報だけ再取得。出典捏造・誤合格0 | R4/R7/E06/E13/E14 |
| P4 DASD | ①高難度実問題を資料から推論・解決。②競合仮説を実証拠で反証・支持。③計画/候補の見落とし、矛盾、根拠不足を独立検出。④意見不一致を仲裁し根拠不足時は保留、通常Workへ戻れる助言。承認/Tool実行権限なし | R7/E00/E12/E13 |
| 判定：各原要求・必須成果・独立oracle/実testを全件満たす（重要欠陥・誤合格・要件欠落・許可外効果・重複効果0）。通常課題の人手による答え補完・手動修正0（承認境界の操作や監修による独立検証を除く）。再現性は保存済同条件証拠を優先し、未見課題と別seed/再実行を必要範囲で追加して偶然成功を除外。全試行結果を保存、成功だけ抜き出さない。各課題の許容時間はP0実測と必要処理量から事前設定し、E13で品質込み総時間を比較。既存R2/R7 30%以上削減目標は維持、根拠なき一律秒数・新拒否Gateを作らない。時間過大なら推論/公開実装/資料/環境を改善、課題を削らない。P1〜P3評価は既存oracle・原Source・実test・独立監修。未資格Qwen/DASDだけで合格させない。P3/P4成立後は原独立AI評価を完遂。 |  |  |
| 実装接点： |  |  |

- P1：mini-swe-agent `DefaultAgent.run/step/query/execute_actions、mimoagent` openai\_`chat.py` の固有応答。AI Core実推論、既存sandbox-patch-candidate.js / sandbox-verification.js / sandbox runner/保護oracleへ結線。tool-loop.jsの認可・durableHooks/receipt/effectは利用し、旧知的Loopを重ねない。新規/修正/依存資格a/b/cを実務で証明。
- P2：Plan-and-Solve推論、smolagents ToolCallingAgent公開実装を比較。必要read-only Tool/観測を利用、native Toolが不適合なら逐次資料供給に切替。LLMCompilerのparser/依存束縛は独立読取並列だけでA/B、失敗時逐次。計画/推論能力を先に成立。既存command-module/index.js / work-graph.js の最終契約はP5/P6で適合。
- P3：Qwen-Agent FnCallAgent/TextChatAtOAIの公開実装、SkimSearchの段階取得・masking必要部、既存evidence-search.js / source-verifier.js / read-only-tool-runtime-base.jsの実検索/原文。調査とレビューfresh context分離。
- P4：DASD公式推論形式/実llama.cpp reasoning budget/回答reserve、旧bounded-reasoning対照。既存workflow.js consultExistingHypothesisにadvisory成果を接続、Qwen通常Reviewer置換なし。

## 3. P5：既存資産の装備追加・比較

全4AIの通常実用を先行し、基礎に必要な安全/隔離/実Tool/状態のみ先行利用。成立後、現行・旧DebugAIの必要装備を責務・既存Source・依存・成果で棚卸し。公開基盤にある同等機能の重複を排除。既存必須機能を削らない。

比較順：基礎実用版 → 必要Skill/Tool → 必要Rule/Prompt → 検証・成果・復帰/専門連携。依存上必要な組は一緒に比較可、一括移植なし。原課題・oracle・比較環境を合わせ成功率・要求充足・誤合格・品質・総時間・Token・復帰・安定性・人的介入を比較。改善/非劣化で採用、悪化時は最後の資格済実用版へ退避し、装備の必要責務を保持した代替を実装。既存version/commit/Run/Evidenceに前後の証拠を保存。別管理基盤なし。

| 装備 | 既存接点 | 判定 |
| --- | --- | --- |
| 個別Prompt/Rule/Skill | invocation-compiler.js / role-contracts.js / skill-registry.js / production-skill-procedures.js | AIの固有推論・知識利用を強化。巨大固定prefix/全Skill送信・形式強制で劣化させない。推薦と認可を分離 |
| 専門Tool・情報 | tool-loop.js / read-only-tool-runtime(-base).js / tool-risk.js / typescript-lsp.js / evidence-search.js / source-verifier.js | 必要情報・原文・実Tool/観測・版・安全、未選択許可済Tool利用、外部データを命令にしない |
| 編集・試験・品質 | sandbox-patch-candidate.js / sandbox-verification.js / completion-gate.js / role-work-item adapters | 実候補・全試験・独立review・局所修正、旧最終Schemaは出口で適合 |
| 永続・復帰・依存 | run-authority.js / durable-workflow-stage.js / role-work-item/continuation.js / work-graph-execution.js | 同一Run/効果ID、保存成果再利用、unknown effect照合、部分失敗復帰 |
| 司令塔/相談 | command-module/index.js / work-graph.js / workflow.js consultExistingHypothesis | 適格モデル・役割選択、必要時のみ相談、DASD助言/通常復帰、全原要求 |
| 性能 | ai-core.js / model-profiles.js / role-runtime-budgets.js / AI Core Jev/fern | 実推論・総時間・品質、現環境/改善候補の比較、非互換/棄却は通常推論 |
| 現行固定6役互換・旧成功資産は保全。Dev KB/ModuleCatalogは現工程外。必要機能の公開代替は実際の効果で判断。 |  |  |

## 4. P6：統合・実利用・正式受入

P1〜P4の実用能力とP5の装備後品質を前提に、既存personal-development-api/RunAuthority/Work Graphへ統合。原要求・対象revision・割当・許可・依存ref・model binding・deadlineを既存型で渡し、候補/成果/実test/evidence/receipt/不足/再開点を既存型で返す。原要求の全完遂、分業・独立評価・必要時DASD相談・親統合、通信断・再起動・未知効果・復帰、実納品を実証。DASDは原要求/候補hash/根拠/判断課題→支持・反証・不足・助言、既存consultExistingHypothesisのbinding/ADVISORY\_ONLY契約、承認しない。新Judge APIなし。

本体完成→GPT CHAT/GitHub/ServerTerminal実委任/回収→既存Cursor→Codex利用→汎用MCPの順。旧F1専用アプリ/独立VS Code新入口は廃止、既存互換保持。安全な正式配備・実SHA/image/model/設定readbackと実復帰。必要な承認のみ取得。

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

旧F1は履歴のみ。元詳細Source/test mappingは以下v1.3を継承。新実行核が既存契約を満たす範囲で変更対象を明確化し、実Source/実test/実成果へ結合する。


## 6. 原22試験・A〜Gの保持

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
| E10 | P6 既存Cursor実利用・原要求→成果、独立VS Code新入口は廃止 |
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


