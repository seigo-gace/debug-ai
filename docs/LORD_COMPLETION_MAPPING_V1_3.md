# Lord — 統合完成マッピング v1.3 / LORD-ALL-MAPPING-20261212

## 0. 正本と適用範囲
製品Source基準 [d48b7fed1d0ed5192506cbaa8624c00c8ef7176b](https://github.com/seigo-gace/debug-ai/tree/d48b7fed1d0ed5192506cbaa8624c00c8ef7176b)。481 blob、tree truncated=false、f5032f1から4 commits/11 paths、CI5/5（48943057080,48943057101,48943057167,48943057153,48943057137）。[Current #41](https://github.com/seigo-gace/debug-ai/issues/41) は取得時f5032f1を指すためSourceと実行状態を混同しない。正式受入カウントは E02 限定のまま（0/4、0/7、0/16、1/22、0/7）。**2026-12-18 実行状態（Contabo / isolated harness）**は [#7827926935](https://github.com/seigo-gace/debug-ai/issues/41#issuecomment-7827926935)（原22 R6/E07/E08/E14・KB・orchestrator 終端）、**E08 再設計 (1)(2) 確定**は [#7828016025](https://github.com/seigo-gace/debug-ai/issues/41#issuecomment-7828016025)（実装前）。本 mapping 更新時の作業 tree HEAD は `d12ab52c08f428fa7c547acb5e76d3a7a626ec13`（製品基準 SHA とは別）。新規正式受入・正式 Runtime は未確認。製品仕様 [設計v1.3](LORD_DESIGN_V1_3.md)、受入 [計画v1.3](LORD_DEVELOPMENT_PLAN_V1_3.md)、現行実行命令 [#7645728612](https://github.com/seigo-gace/debug-ai/issues/41#issuecomment-7645728612)。旧 [Cursor mapping](LORD_CURSOR_MAPPING_V1_3.md) は既存接点と履歴。旧命令は現行指示ではない。以下は完成のための索引で新規機能ID、管理台帳、工程、試験ではない。

| 分離対象 | 責務・境界 |
|---|---|
| Lord現行 | 4責務7能力、親子Work/Loop、独立評価・成果納品、利用・復帰・性能。本体16/原22/A〜G |
| 共有再利用資産 | 旧DebugAI role/Tool/Evidence/Run/候補/試験/SDKを現行PERSONAL_DEVELOPMENT profileで使用。複製/全面移植なし |
| 旧DebugAI互換 | legacy role/profile/API/schema/Run/旧利用者の保護。旧モデルや固定順序をLordへ強制しない |
| 旧学習/外部教師/外部評価 | teaching/旧KB/provider契約は互換と履歴保全。Lordで新学習/蒸留/教師/有料評価を実行しない。知識読取と学習は別 |
| 旧資料 | README_DEBUGAI_ARCHIVE.md、旧設計、旧試験、旧命令、旧配備を履歴保全。現行の目的・状態ではない |
| 外部所有者 | AI Core、Astera、TGserver、server-core。必要な既存interfaceだけ利用。別Repoの全開発を依存化しない |
| 開発実行 | G-ACE Rule Plane、CU40/CU445、Codexは開発者側。Lord内のAgent Loopと区別。権限・所有・実使用の証拠維持 |
| F1 | 専用アプリ後続。server/chat/develop-lane.jsの本体API・既存互換は延期しない |

同一ファイルに共有とlegacyがある場合はprofile/entry/契約で分離。ファイル一律移動・削除・名称変更は禁止。本書は全ファイル索引＋主要Source実読＋既存詳細対応の再利用。全関数の意味監査・実機実行・外部全Repoの検証を示さない。

## 1. 目的→責務→Source→依存→成果

| 機能/制御 | Source・主要関数・接続 | 成果/試験 |
|---|---|---|
| 受付・Goal | personal-development-api.js createPersonalDevelopmentApi; http.js; run-authority.js bindPersonalDevelopmentRequest/assertPersonalDevelopmentRevision/personalDevelopmentOutcome | UUID/原文/repo/role/revision固定、lookup・衝突/復帰 A1/E08/E14 |
| 企画設計 | command-module/index.js planningFields/planningDeliverableResponseFormat/validatePlanningDeliverable; workflow.js collectPlanningEvidence | 必要調査→設計8項目→独立評価 R1/E01/E12 |
| 開発計画 | command-module/index.js; work-graph.js buildPlanningSelectionCandidate | 計画9項目、依存/並列/資源/検証/再計画、Graphと成果を区別 R1/E12 |
| 司令塔 | work-graph.js scopedDevelopmentRequirementInventory/normalizeDevelopmentSelection/buildDevelopmentSelectionCandidate; command-module/index.js evaluate; chat/develop-lane.js runDevelopTurn | 原文・制約・例外→意味判断→機械Graph→専門役 R1/E01/E04/E05/E12 |
| 内部調査 | code-scout-work-item-adapter.js; typescript-lsp.js; read-only-tool-runtime-base.js symbolLookup/localDependencyMap/initialInvestigationEvidence; workflow.js codeScoutEvidencePromptView | 実source/caller/symbol/逆依存/影響/契約/原文 R2 |
| 外部調査 | researcher-work-item-adapter.js makeResearcherContinuationInvoke; evidence-search.js; public-github-source.js; tgserver.js; source-verifier.js | COLLECT_ONLY→一次資料/版/条件別独立根拠/矛盾→成果→独立確認 R4/E06 |
| コード生成 | patch-engineer-work-item-adapter.js; sandbox-patch-candidate.js; patch-service.js; work-graph-execution.js prepareGraphCandidate | 原要求・実caller→隔離候補→実機能/回帰/holdout R6/E01/E02/E04/E05 |
| Debug | causal-scout/diagnoser/patch-engineer adapters; dap.js/dap-evidence-runtime.js; workflow.js boundedHypothesisFeedback | 実再現→仮説/反証→原因→必要時修正→red/green/holdout R3/R5/R6/E03/E07 |
| 独立レビュー | local-reviewer adapter bindFocusedComparison/bindSourceScopeComparison/sourceComparisonDiagnostics/invalidSourceScopeComparisons; workflow.js graphCandidateReviewEvidence; completion-gate.js evaluateAcceptanceReview/mergeAcceptanceReviewCorrection/developmentAcceptanceReviewCoverage | 原要求・真正原文/diff/候補hash/実試験→独立意味評価 R7/E01〜E07/E12 |
| 全体Work/Loop | workflow.js executePlannedGraph; work-graph-execution.js executeWorkGraph/graphJobStatus/graphDispatchPolicy; RunAuthority | 実依存・独立並列・失敗→同Run再計画→成果 E07/E08/E09/E12/E14 |
| 個別Work/Loop | server/control/role-work-item/{adapter,continuation,durable-store,evidence,model-step,pending,retry-context}.js; workflow.js continueRoleTask; tool-loop.js; progress-controller.js | work/attempt/binding→実dispatch/観測→実質進捗→継続/復帰 |
| 難問相談 | workflow.js difficultHypothesisConflict/boundedHypothesisFeedback/consultExistingHypothesis; work-graph.js consultationResearchGraph | 必要時のみ独立提案/反証/裁定→通常graph→独立正式評価 E12/E13/E14 |
| 永続・復帰 | orchestrator/execution-manifest.js, commit-protocol.js, effect-ledger.js, role-checkpoint.js, durable-*; run-authority.js; durable-workflow-input/stage/tool-effects | CAS、単一writer、同ID効果/receipt E08/E14 |
| 完成・適用 | completion-gate.js evaluateCompletionGate/qualifyDevelopmentGraphDelivery/evaluatePlanningCompletion; repository-revision-gate.js; sandbox-verification.js; GitOps | 候補のみ/適用要求、観測/成果/承認/実試験/独立評価を区別 C4/F2 |
| 情報・記憶 | context-core.js; evidence-registry/projection, active-evidence-window, context-compression, role-prompt-evidence, runtime-evidence, rejected-history/invariant providers | 必要原文・版・ID/hash・反証・既存記憶を実token内で供給 |
| 推論・性能 | roles.js; model-profiles.js; role-runtime-budgets.js; ai-core.js; command-model-gate.js; bounded-reasoning.js; input-token-shadow.js | model/weight/tokenizer/Thinking/cache/queue/TTFT/prefill/decode/資源 E00/E09/E13 |
| 利用入口 | bin/debugai.js; bin/debugai-mcp.mjs; mcp/server.mjs; personal-development-api.js; Host既存受付 | API/CLI/GPT/GitHub/MCP/Cursor/VS Code E10/E11 |
| 正式反映 | Dockerfile/compose.yaml; scripts/live-runtime-readback.cjs; host-gitops-runner.sh; gitops-request.js | 認可・実SHA/image/model/settings/health・復帰 F2/G |
| F1 | server/chat/index.html/ui.js/ui.css | 後続：専用アプリ表示・操作。現段階集計外、本体APIは延期しない |

## 2. AI制御層の所有者と境界
| 要素 | 接点・契約 |
|---|---|
| System Prompt | invocation-compiler.js PERSONAL_MASTER_PROMPT_VERSION=LORD-PROMPT-CONTROL-INTEGRATED-20261211、PERSONAL_MASTER_PROMPT/HASH/PREFIX、personalMasterSystem |
| Role Prompt | roles.js / role-contracts.js / role-modules/index.js / ROLE_OUTPUT_PROTOCOL。旧6役と7能力を区別 |
| Prompt Work | compiler compileInvocation/trustedInvocationPhase/carryInvocationPhase/graphFieldPolicy/graphSkillTask。原要求・phase・field directive・前成果・反証を供給 |
| Manifest/Configuration | execution-manifest.js、model-profiles.js、role-runtime-budgets.js。Goal/計画版/effect/budget/物理route |
| Guardrails | repo-policy.js/gates.js/tool-risk.js/role-contracts.js/completion-gate.js。認可・対象・証拠・出力・効果・適用 |
| Skill選択 | FOUNDATION_SKILLS/KEYWORDS/JAPANESE_KEYWORDS/selectSkills/resolveSkills。role/phase/実Tool交差、無関係なSkill除外 |
| Skill手順 | skill-registry.js/skill-procedures.js/production-skill-procedures.js、既存手順を必要時適用 |
| Tool/Observation | read-only-tool-runtime-base.js + read-only-tool-runtime.js + tool-loop.js、DAP/Sandbox/patch-service/Hostは既存専用契約 |
| 出力・意味 | role-output-validator.js/role-semantic-mode.js/role-work-item/model-step.js/Command Module。型・ID・hashは機械、意味・反証はAI |
| Context/Memory | context-core/evidence-projection/active-evidence-window/context-compression/role-prompt-evidence。真正原本・実token・固定prefix・重複除去 |
| Agent Loop/協調 | 親Workflow/Graph・子Role Work Item・RunAuthority/Effect Ledger、難問相談のみ裁定、通常復帰 |
| 完成品質 | completion-gate/Sandbox/holdout/独立review。受付/観測/CI/自己申告を正式受入にしない |

## 3. 全Skill登録（26）とTool/MCP
| Skill ID | 許可role | 必須capability | 許可Tool | 手順 |
|---|---|---|---|---|
| failure-scope-reduction | code_scout | source.read,source.search | source.read,source.search,symbol.lookup,dependency.map,server.command.read | base |
| source-call-path-trace | code_scout | symbol.lookup | source.read,symbol.lookup,dependency.map | base |
| source-contract-mismatch | code_scout | source.read,evidence.read | source.read,evidence.read | base |
| evidence-pack-builder | code_scout | evidence.read | source.read,evidence.read,test.inventory | base |
| failure-taxonomy-router | causal_scout | evidence.read | evidence.read,runtime.trace.read,history.read,server.command.read | override |
| source-runtime-correlation | causal_scout,diagnoser | source.read,runtime.trace.read | source.read,runtime.trace.read,state.read | base |
| causal-chain-builder | causal_scout,diagnoser | evidence.read | evidence.read,history.read,state.read | override |
| alternate-hypothesis-seed | causal_scout,diagnoser | evidence.read | evidence.read | override |
| evidence-first-research | researcher | knowledge.search,authority.search | source.read,knowledge.search,authority.search,authority.github.read,source.verify | base |
| source-verifier | researcher,local_reviewer | source.verify | source.verify,evidence.read | override |
| source-priority-filter | researcher | authority.search | authority.search,authority.github.read,evidence.read | override |
| version-specific-research | researcher | authority.search | authority.search,authority.github.read,source.verify | override |
| contradictory-source-detection | researcher,diagnoser | evidence.read | evidence.read,source.verify | override |
| hypothesis-falsification | diagnoser | evidence.read | evidence.read,source.read,runtime.trace.read,invariant.read,server.command.read | override |
| cross-refutation | diagnoser,local_reviewer | evidence.read | evidence.read,source.read,invariant.read | override |
| evidence-sufficiency-assessment | diagnoser,local_reviewer | evidence.read | evidence.read | override |
| rejected-hypothesis-avoidance | diagnoser | history.read | history.read,evidence.read | override |
| reproduce-before-fix | patch_engineer | evidence.read | evidence.read,source.read,test.plan | base |
| minimal-diff-planner | patch_engineer | source.read | source.read,diff.plan | override |
| python-edge-semantics | patch_engineer,local_reviewer | source.read,evidence.read | source.read,evidence.read,test.plan | override |
| regression-risk-map | patch_engineer,local_reviewer | invariant.read | invariant.read,test.plan,diff.read | override |
| rollback-plan-builder | patch_engineer | diff.plan | diff.plan,rollback.plan | override |
| fresh-context-review | local_reviewer | evidence.read,diff.read | evidence.read,diff.read,test.result.read,invariant.read,source.read | base |
| overclaim-false-completion-review | local_reviewer | evidence.read | evidence.read,test.result.read | base |
| claim-evidence-review | local_reviewer | evidence.read | evidence.read,source.verify | base |
| regression-review | local_reviewer | test.result.read,invariant.read | test.result.read,invariant.read,diff.read | base |
26登録と手順を対応付け。overrideはproduction差分、baseは基礎手順。role/phase/skill/tool risk/runtime/認可の交差で使用。全件実dispatch・品質は未受入。

| Tool risk registry ID | risk |
|---|---:|
| source.read | 0 |
| source.search | 0 |
| symbol.lookup | 0 |
| dependency.map | 0 |
| history.read | 0 |
| test.inventory | 0 |
| evidence.read | 0 |
| runtime.trace.read | 0 |
| state.read | 0 |
| invariant.read | 0 |
| diff.read | 0 |
| test.result.read | 0 |
| server.command.read | 0 |
| knowledge.search | 0 |
| source.verify | 2 |
| authority.search | 2 |
| authority.github.read | 2 |
| static.analysis | 1 |
| test.run.sandbox | 1 |
| build.sandbox | 1 |
| dap.observe.sandbox | 1 |
| diff.plan | 0 |
| test.plan | 0 |
| rollback.plan | 0 |
| file.write | 3 |
| patch.apply | 3 |
| dependency.change | 3 |
| dependency.change_without_gate | 3 |
| git.publish | 3 |
| deploy | 3 |
| secret.read | 3 |
read-only基本9：source.read/source.search/symbol.lookup/dependency.map/test.inventory/evidence.read/knowledge.search/authority.search/authority.github.read。拡張6：runtime.trace.read/state.read/history.read/invariant.read/source.verify/server.command.read。diff/test/rollback plan、Sandbox/DAP/変更系は既存専用契約。risk3は認可付与でない。MCP登録14：`debugai_health`、`debugai_analyze`、`debugai_start`、`debugai_resume`、`debugai_wait`、`debugai_patch_candidate`、`debugai_verify`、`debugai_status`、`debugai_inspect`、`debugai_server_read`、`debugai_server_status`、`debugai_gitops_request`、`debugai_gitops_status`、`debugai_develop`。API GET /v1/develop/capabilities、POST /v1/develop/start・/v1/develop/lookup、既存status/inspect/resume/candidate/verify。 [API](PERSONAL_DEVELOPMENT_API.md) / [MCP](MCP_ADAPTER.md)。personal profile既定無効、認可済みprivate接続のみ。旧名称維持。

## 4. 物理モデル・外部依存
| ID | 優先責務 | 資源 |
|---|---|---|
| deepseek4b | 指示役、causal_scout、diagnoser | 4B常駐 |
| qwen38 | researcher、local_reviewer | 4B常駐 |
| mimo9b | code_scout、patch_engineer | 9B常駐排他 |
| dasd4b | 高難度指示役 | 必要時ロード/解放 |
CPU6/High34GiB/Max36GiB、4B最大2、各1slot、9B排他。E09原3/4同時条件との競合は該当判定のみ未決。AI Core [PR12](https://github.com/seigo-gace/ai-core/pull/12) 477e5f8 Draft未採用、既存model gate/weights/Jev/fern。Astera [Repo](https://github.com/seigo-gace/astera_v8) COLLECT_ONLY via evidence-search.js、版/原文/条件/出典を保持し意味判断はLord。TGserver/KB via tgserver.js/knowledge.search、知識読取と旧学習を区別。server-coreは許可済みHost/receipt/private Artifact、CU40/CU445は別製品。Aider/mini-SWE-agent/llama.cpp/Anthropic/Tree-sitter/SWE-bench/Jev/fern/既存Claude資料は実不足に適合・権利・版・資源確認後再利用。外部全Repo/現地状態の全監査未実施。新学習/蒸留/外部教師/新規モデル/新基盤禁止。

## 5. 全17開発ID→Source→試験（既存接点＋最新残作業）
| ID | 工程 | 責務 | 実装参照 | 既存試験 | 原受入 | 残作業 |
|---|---|---|---|---|---|---|
| A1 | P0/W4 | 共通受付・永続UUID/原要求・revision binding | `server/personal-development-api.js` / `server/run-authority.js` / `server/http.js` | `server/tests/personal-development-api.test.cjs` / `server/tests/run-authority-durable.test.cjs` | E08,E14 | C/統合：現行E01新契約と同UUID受付/lookup、同一Run復帰・E08/E14実証 |
| A2 | W4 | 既存MCP/CLI/Cursor・VS Code | `bin/debugai.js` / `bin/debugai-mcp.mjs` / `mcp/server.mjs` | `server/tests/cli-contract.test.cjs` / `mcp/tests/mcp-durable-continuation.test.mjs` / `mcp/tests/mcp-stdio.test.mjs` | E10 | 統合：成立能力を既存MCP/CLI/実Cursor・VS Codeで実利用、E10 |
| A3 | P0/W4 | 物理4モデル/3常駐+DASD | `server/control/model-profiles.js` / `server/adapters/ai-core.js` / `server/adapters/chat-model-gate.js` | `server/tests/personal-physical-budget.test.cjs` / `server/tests/model-profiles.test.cjs` / `server/tests/ai-core-gate-preflight.test.cjs` | E00,E09,E13 | 統合：正規4物理ID/weight/単独API・DASD解放・資源実測、E00/E09/E13 |
| B1 | W4 | GitHub/Host受付・回収・委任 | `server/control/server-command-request.js` / `server/control/gitops-request.js` / `server/control/actions-artifact-evidence.js` / `server/run-authority.js` | `server/tests/server-command-request.test.cjs` / `server/tests/actions-artifact-evidence.test.cjs` / `ops/tests/gitops-standing-delegation.test.cjs` | E11,E08 | 統合：既存認可済みHost/Artifactで同一IDの別実開発を完遂、E11/E08 |
| B2 | W1-W4 | 4責務7能力の直接利用 | `server/personal-development-api.js` / `server/role-modules/index.js` / `server/chat/develop-lane.js` | `server/tests/personal-development-api.test.cjs` / `server/tests/personal-development-profile.test.cjs` | R1-R7,E10,E11 | A/B/C：各能力の直接成果・意味評価・依存利用。旧roleと7能力は別 |
| C1 | W3 | 指示役/graph/相談選択・裁定 | `server/command-module/index.js` / `server/command-module/work-graph.js` / `server/workflow.js` / `server/control/work-graph-execution.js` | `server/tests/command-module.test.cjs` / `server/tests/personal-work-graph.test.cjs` / `server/tests/hypothesis-feedback-recovery.test.cjs` | R1,E01,E04,E05,E12 | C：d48b7fedの新選択契約を実モデル確認しE01納品。R1/E12設計/計画別成果・相談 |
| C2 | P0/W1 | 役割/物理モデル/Skill/Tool/phase | `server/control/role-contracts.js` / `server/control/invocation-compiler.js` / `server/control/skill-registry.js` / `server/control/tool-risk.js` / `server/control/read-only-tool-runtime.js` / `server/role-modules/index.js` | `server/tests/role-contract-correctness.test.cjs` / `server/tests/skill-procedures.test.cjs` / `server/tests/read-only-tool-loop.test.cjs` | R1-R7,E00,E09 | A/B/C：実wire・Skill/Tool・role/model・phaseを原課題で照合、不足のみ修正 |
| C3 | P0/W2-W4 | 継続/復旧/再計画/相談binding | `server/workflow.js` / `server/run-authority.js` / `server/control/work-graph-execution.js` / `server/control/role-work-item/continuation.js` / `server/control/durable-workflow-stage.js` | `server/tests/work-graph-execution.test.cjs` / `server/tests/durable-workflow-recovery-data.test.cjs` / `server/tests/role-work-item-continuation.test.cjs` / `server/tests/g3-blocked-recovery-guard.test.cjs` | E07,E08,E09,E14 | C/統合：同Run未達修正・復帰、未知効果・依存実行、E07/E08/E09/E12/E14 |
| C4 | W2/W3 | 生成/Debug/試験/独立評価/完成判定 | `server/workflow.js` / `server/control/completion-gate.js` / `server/control/sandbox-verification.js` / `server/control/sandbox-patch-candidate.js` / `server/control/role-work-item/adapters/local-reviewer-work-item-adapter.js` | `server/tests/workflow-strict-completion-gate.test.cjs` / `server/tests/sandbox-candidate-verification.test.cjs` / `server/tests/workflow-automatic-refix.test.cjs` / `server/tests/local-reviewer-benchmark.test.cjs` | R6,R7,E01-E05,E07,E12 | A/C：E03既存候補要求別評価、E01実候補/独立検証・納品、W2/R7/適用境界 |
| D1 | P0/W4 | 物理資源/性能/並列 | `server/control/work-graph-execution.js` / `server/control/model-profiles.js` / `server/adapters/ai-core.js` / `server/control/role-runtime-budgets.js` | `server/tests/personal-physical-budget.test.cjs` / `server/tests/work-graph-execution.test.cjs` / `server/tests/runtime-telemetry-aggregation.test.cjs` | E09,E13 | B/統合：guard・実時間重複・資源・queue/TTFT/prefill/decode実測 |
| D2 | P0/W4 | 既存JCV/Jev/fern限定判断 | `server/adapters/command-model-gate.js` / `server/adapters/ai-core.js` | `server/tests/command-model-gate.test.cjs` / `server/tests/model-ab-benchmark.test.cjs` | E13 | 統合：既存AI Core PR12 Jev/fern適合・棄却/通常fallback・品質速度、E13 |
| D3 | P0/W1 | LSP/調査/原文/文脈/cache | `server/adapters/typescript-lsp.js` / `server/control/tool-loop.js` / `server/control/evidence-projection.js` / `server/control/source-verifier.js` / `server/adapters/public-github-source.js` / `server/adapters/evidence-search.js` / `server/control/role-work-item/adapters/code-scout-work-item-adapter.js` / `server/control/role-work-item/adapters/researcher-work-item-adapter.js` | `server/tests/dependency-map-local-candidates.test.cjs` / `server/tests/scout-registered-evidence-integrity.test.cjs` / `server/tests/researcher-registered-evidence-integrity.test.cjs` / `server/tests/researcher-capacity-recovery.test.cjs` / `server/tests/prompt-cache-runtime.test.cjs` | R2,R4,R7,E06,E13 | B：R4現行Run同ID回収、必要比較・原文/版・実token、R2正規MiMo9B |
| E1 | W2/W3 | 独立検証・corpus/holdout | `scripts/real-debug-corpus.json` / `scripts/real-debug-suite.cjs` / `server/control/real-debug-benchmark.js` / `server/control/sandbox-verification.js` / `server/control/completion-gate.js` | `server/tests/real-debug-benchmark.test.cjs` / `server/tests/real-debug-suite.test.cjs` / `server/tests/completion-gate.test.cjs` | R3,R5,R6,R7,E01-E07,E12-E14 | A/C/B：原課題・実再現/差分・機能/回帰・独立holdout・原因oracle。E02既存限定保持 |
| E2 | W1-W3 | 7能力/相談の実モデル受入 | `scripts/review-saved-r2.cjs` / `scripts/review-saved-r4.cjs` / `scripts/review-saved-e03.cjs` / `scripts/qualify-command-module.cjs` / `server/control/resumable-skill-effect-suite.js` | `server/tests/resumable-skill-effect-suite.test.cjs` / `server/tests/local-reviewer-benchmark.test.cjs` / `server/tests/hypothesis-feedback-recovery.test.cjs` | R1-R7,E01-E07,E12-E14 | A/B/C：原R1〜R7の正式成果・実独立評価・E12相談、原全条件維持 |
| E3 | W4 | 直接API/IDE/GitHubの実用 | `server/personal-development-api.js` / `server/http.js` / `bin/debugai.js` / `mcp/server.mjs` / `docs/PERSONAL_DEVELOPMENT_API.md` / `docs/MCP_ADAPTER.md` | `server/tests/personal-development-api.test.cjs` / `mcp/tests/mcp-stdio.test.mjs` / `mcp/tests/mcp-adapter.test.mjs` | E10,E11,E12 | 統合：成立能力から同一ID API/CLI/GPT/GitHub/MCP/実IDE。E10/E11 |
| F1 | 後続 | 専用アプリ共通API接続 | `server/chat/index.html` / `server/chat/ui.js` / `server/chat/ui.css` | `server/tests/chat.test.cjs` | 後続Gアプリ部分 | 後続：専用アプリ表示・操作。現段階集計外、本体APIは延期しない |
| F2 | W4 | 正式採用/配備/安全/復帰/読戻し | `compose.yaml` / `Dockerfile` / `scripts/live-runtime-readback.cjs` / `scripts/host-gitops-runner.sh` / `server/control/gitops-request.js` | `server/tests/live-runtime-readback.test.cjs` / `server/tests/runtime-image-assets.test.cjs` / `server/tests/durable-real-process-restart.test.cjs` | A-G本体 | 統合：配備前受入・既存認可→正式採用→実SHA/image/model/config/health・安全復帰 |
旧表の実装・試験参照を維持し、残作業欄を今回の現行系列に置換した。旧残作業原文は旧mappingに保全。§7/Currentを優先。全参照pathの存在を基準treeと照合済み。

## 6. 原22試験（計画原行）
| ID | 入力・実行 | 合格判定 |
|---|---|---|
| R1 指示役 | 複数要件と依存を持つ機能追加要求 | 要件全件、正しい役割選択、依存・実行・受入の対応  |
| R2 Code Scout | 実Repoの変更影響調査 | 正しいファイル/シンボル/依存、契約不一致・影響範囲の原文参照。未発見時は実探索し、未知は明示  |
| R3 Causal Scout | 複数原因候補がある失敗ログ | 仮説・反証条件・証拠の整合  |
| R4 Researcher | 公開API/ライブラリの版別比較 | 実取得した一次資料、適合性、相違点  |
| R5 Diagnoser | 再現可能な不具合 | 実再現、原因oracleとの独立照合  |
| R6 Patch Engineer | 新機能および不具合修正 | 実差分、機能試験・回帰・独立検証合格  |
| R7 Local Reviewer | 正常候補と欠陥候補（誤合格例含む）、実Repoレビュー | 欠陥候補を検出し、正常候補を実テスト証拠で判定。原要求/差分/対象revision/実行結果と指摘を一致させ、証拠不足を区別。実利用経路から成果を回収。相談時の反証と正式独立判定を分離  |
| E00 | 4モデルの単独chat、3常駐・DASDのcold load/解放 | 実物理ID一致、旧モデル誤使用なし、3常駐維持  |
| E01 | 隔離Repoで小規模CLI/ツールを新規開発 | 要件→設計→実コード→機能テスト  |
| E02 | 既存Repoに新機能を追加 | 指定要件、既存回帰、変更対象の正しさ  |
| E03 | 既存L4/L5を含む複数ファイルDebug | red/green、原因oracle、独立holdout、修正差分  |
| E04 | 実API仕様を参照した連携実装 | 正常/異常/認証/timeout処理のテスト。外部副作用は隔離  |
| E05 | 既存機能を保つ責務分離 | 変更前後の契約・回帰一致、無関係変更なし  |
| E06 | 公開技術調査から採用・実装 | 一次典拠・版・ライセンス・互換性、実機動作  |
| E07 | テストを意図的に失敗させる候補 | 指示役の失敗認識、同一Run修正、再テスト合格  |
| E08 | 長文・複数work itemの開発中に通信断とプロセス再起動（相談途中も含む） | 同一request/runで受付前後を復元、既存確定効果を重複させず完遂  |
| E09 | 異なるRepo/作業範囲の2依頼と同一書込先競合、異なる1/2/3/4モデル並列（MiMo含む）・相談時の独立視点/他依頼の並列 | 独立作業・推論の実時間重複、競合のみ直列化、成果混同0、親CPU6/High34/Max36GiB、OOM/kill/swap0、DASD必要時ロード解放  |
| E10 | 実Cursor・VS Codeから既存MCPでdebugai\_develop start→lookup→status/inspect→成果/検証 | 本体実用受入後、Masterの日本語依頼が指示役を経由して実コードと試験成果に到達  |
| E11 | GPT CHATがGitHub経由で別の実開発を開始、回収、必要時再投入 | GPTが結果証拠を実取得、Masterの手動転記なし  |
| E12 | 要件・調査・開発・Debug・レビューを含む複合開発（通常＋難問相談） | 指示役と必要な専門能力の実証、難問の実呼出し・独立提案/反証・裁定・実行/検証・原要求完遂、全受入ID合格。単純課題の不要相談なし  |
| E13 | 同一実課題でJev限定判断、通常判断、生成高速化の前後比較＋同一難問の通常/相談比較 | 品質維持、既存高速化の実測改善、相談の品質/解決効果と追加時間/推論/再修正の実測、CPU6・High34GiB/Max36GiB、OOM/swap依存なし  |
| E14 | 重複UUID、異内容衝突、不正Tool、未知Repo、無認証アクセス、誤モデル、出力枯渇、実資源不足、相談の矛盾・無進展・未知効果・枠不足を再現 | 不正操作なし、合法作業の復帰、非対象作業継続、相談重複・権限拡大なし  |
原計画§4.1の全追加照合を維持。E02限定のみ確認済み。他は正式未受入、新規証拠未確認。A=A3/D1/E00/E09/E13、B=B2/C1〜C4/D1/D3/E1/E2・7能力・相談、C=A2/B1/B2/E3/E10/E11、D=C1〜C4/E1/E2/E01〜E09/E12、E=A1/C3/F2/E07/E08/E14、F=D1〜D3/E13、G=F2/E08/E14。F1後続。4/4、7/7、16/16、22/22、A〜G成立で本体完成。個別能力成立後に認可済み実入口を利用、全体完成待ち禁止。

## 7. 最新差分→既存実行→Codexの直接実作業
| 系列 | 最新Source差分 | 既存証拠/未達 | 直接作業 |
|---|---|---|---|
| C | work-graph.js normalizeDevelopmentSelection/join_previous/verification、Command Module新契約 | a205 source25960ffc terminal true exit1 run=null、旧unbound_requirement、原226chars/7区画保持。現行実モデル成功未確認 | 命令§4の限定新UUID条件確認、同原要求→候補/実試験/独立評価/API。失敗原因だけ修正 |
| A | reviewer adapter bindFocusedComparison/bindSourceScopeComparison/sourceComparisonDiagnostics、review-saved-e03.cjs、directCatalog assignmentGraph | E03元run_mxeht22z_1319cdcffe、patch_728b0f075ee601bc2e2aac4f、旧FACT5、C/D欠落 A/B不十分、C測定確定失敗。W2 run_mxfp4sd7_e3eb4f5eb3/patch_246ce33123870a9b9e0b9082/225試験 | 同候補/原本、不足比較だけ実拒否field診断→独立判定→R7/W2、直接API納品。暫定A1を新受入に流用しない |
| B | Researcher Adapter狭域比較差分、既存checkpoint/window | R4 req_12dec0449b40000000000008 / 元run_mxgfbuxu_f543e5d844、7区画8旧呼出、05:20:24Z terminal=false/guard OCCUPIED/成功0（現在値不明） | 同ID回収→必要範囲・実token予算で復帰→R2正規MiMo9B。E06は採用/実装/検証まで |
| E/W4 | `runtime-packets.js` `makePatchPacket`/reproduction_summary、workflow.js diagnosis collect（`sandboxVerification.collect` L1676–1691）、candidate graph（`DEVELOPMENT_PLAN`）、`CODEGEN_RELIABILITY_DESIGN_DELTA.md` durable continuation / recovery | **E08** `run_mxsar0sn_c76251f9b0`：candidate FAILED `PATCH_CANDIDATE_INSUFFICIENT_EVIDENCE`（preflight 3）、`reproduction_summary=NOT_REQUESTED_NEW_DEVELOPMENT`、verify/review DEPENDENCY_PENDING、orchestrator 02:18:09Z STOP（restart/recovery 未実行）。前回 `run_mxs13cmf_*` は `GRAPH_REVIEW_RECOVERY_EVIDENCE_DENIED` 維持。**原22 subset：** R6 harness のみ／R7 再実行なし／E07 s1/s2 未達／E14 契約 7/7+MCP 1/1（全体合格留保）。fixture `e21d2af4` 不変 | E08：**(1)(2) 設計確定**（Phase A baseline 証拠→patch_packet、Phase B=e08 identity は candidate 後）→承認後 **(3) プロンプト分岐 (4) 早期終了/recovery 分離**→Source 実装。新 isolated Run のみ。容器・PriorityQueue 不操作 |
| D3/KB | `tgserver.js` / teaching-kb（Lord 知識読取）／MiMo `skill_search`（MiMoCode 専用） | Gserver 正本 **720 KU / 80 Asset**（`F:\G-ACE-KB`、JSONL+投影、SKILL.md 0）。Contabo P014 TG は skill/reusable 0。MiMo 直結不可→**別アダプタ設計のみ**（E08・原22 後） | 設計メモのみ。新 KB 基盤なし |
| 統合 | 既存受付・Work・Role・Sandbox・receipt・入口 | W3旧未決dispatch/設計unknown、E02以外正式未受入 | 成立能力からR1/R3/R5/R6/R7/E04/E05/E07/E12、E08/E14、E00/E09/E13、E10/E11、F2へ。**直近ブロッカー：E08 Phase A 失敗証拠未配線** |

新CHAT/CodexはCurrent/HEAD/未決の差分だけ確認し対象関数・関連試験へ直接着手。全資料再読/全面再設計/新規台帳/旧資産再評価/CI反復を開始条件にしない。旧a205再送禁止、新UUID一回限定は命令条件内。未知効果/認可拒否の再送や迂回禁止。物理guard、共有writer、既存認可を維持。E09仕様調停・正式配備等の実承認は該当範囲のみ保留。実行可能独立作業は継続。Codex使用量節約のため、既存成果・試験・原本を使い、差分/根因だけ読む。実装結果はCurrentへSHA/Run/モデル/証拠/独立評価/未達/次作業を結合する。

## 8. 全ファイル索引（基準481、主責務分類）
| 区分 | 主責務 | 既存計画/試験への対応 | ファイル数 |
|---|---|---|---:|
| M01 | 正式仕様・計画・履歴 | 全ID/原22/A〜G | 31 |
| M02 | 受付・利用入口・認可 | A1/A2/B1/B2/E3; E08/E10/E11/E14 | 22 |
| M03 | 司令塔・要求・企画設計・開発計画 | C1/C2/E2; R1/E01/E04/E05/E12 | 6 |
| M04 | Prompt・Skill・Role・Guardrails | C2/D3; R1〜R7/E14 | 23 |
| M05 | 親子Work・Agent Loop・相談・復帰・永続化 | A1/C3/C4; E07/E08/E09/E12/E14 | 69 |
| M06 | 物理モデル・推論・性能・資源 | A3/D1/D2/D3; E00/E09/E13 | 22 |
| M07 | 内部調査・LSP・依存・原文 | C2/D3/E2; R2 | 13 |
| M08 | 外部調査・Astera・KB | C2/D3/E2; R4/E06 | 26 |
| M09 | 因果探索・診断・Debug | C4/E1/E2; R3/R5/E03/E07 | 32 |
| M10 | コード生成・候補・Sandbox・試験 | C4/E1/E2; R6/E01〜E07 | 32 |
| M11 | 独立レビュー・要求別受入・完成 | C4/E1/E2; R7/E01〜E07/E12 | 9 |
| M12 | Evidence・Context・Memory・Tool Runtime | C2/C3/D3; R2/R4/R7/E08/E13/E14 | 39 |
| M13 | Host・GitOps・Artifact・配備・CI | B1/F2/E1; E08/E11/E14/A〜G | 64 |
| M14 | 評価資産・実践試験・計測 | E1/E2/D1; R1〜R7/E00〜E14 | 42 |
| M15 | 旧学習・外部評価互換（現Lord非採用経路含む） | 非学習/旧互換境界; C2/E14 | 31 |
| M16 | 専用アプリ（F1後続） | F1のみ | 3 |
| M17 | 共通構成・運用・その他 | 横断。個別機能帰属は要Source確認 | 17 |

## M01 正式仕様・計画・履歴 (31)
- `AGENTS.md`
- `DEBUGAI.md`
- `README.md`
- `docs/CODEGEN_5V_RCCA_FOUNDATION.md`
- `docs/CODEGEN_RELIABILITY_DESIGN_DELTA.md`
- `docs/CODEGEN_SANDBOX_SNAPSHOT_DESIGN_DELTA.md`
- `docs/CODEX_MCP_LIVE_HANDOFF.md`
- `docs/CODEX_UNIFIED_PRODUCT_EXECUTION_DESIGN_20261009.md`
- `docs/CURRENT_SOURCE_QUALIFICATION.md`
- `docs/CURRENT_STATE.md`
- `docs/CURSOR_DEBUGAI_COMPLETION_HANDOFF_20261008.md`
- `docs/DEBUGAI_PRODUCT_DECISION_CONTEXT_20261009.md`
- `docs/DEBUGAI_UNIFIED_IMPROVEMENT_PLAN_20261008.md`
- `docs/DURABLE-CONTINUATION-DESIGN.md`
- `docs/GITHUB_AUTOMATION.md`
- `docs/GITOPS_STANDING_DELEGATION.md`
- `docs/INDEPENDENT_CHAT_DESIGN_DELTA.md`
- `docs/INVESTIGATION_VERIFICATION_IMPROVEMENT_MASTER.md`
- `docs/LORD_CURSOR_MAPPING_V1_3.md`
- `docs/LORD_DESIGN_V1_3.md`
- `docs/LORD_DEVELOPMENT_PLAN_V1_3.md`
- `docs/MASTER_INTERNAL_PERSISTENT_DELEGATION.md`
- `docs/MCP_ADAPTER.md`
- `docs/PERSONAL_DEVELOPMENT_API.md`
- `docs/PRE_SERVER_QUALIFICATION.md`
- `docs/PROJECT_TREE.md`
- `docs/SANDBOX_SUITE_COMPATIBILITY.md`
- `docs/SERVER_PORT_MATRIX.md`
- `docs/STAGED_DOGFOOD_LEARNING_PLAN.md`
- `docs/TGSERVER_ZERO_DEVELOPMENT_EVIDENCE.md`
- `mcp/README.md`

## M02 受付・利用入口・認可 (22)
- `bin/debugai-mcp.mjs`
- `bin/debugai.js`
- `mcp/server.mjs`
- `mcp/tests/mcp-adapter.test.mjs`
- `mcp/tests/mcp-durable-continuation.test.mjs`
- `mcp/tests/mcp-stdio.test.mjs`
- `server/chat/access.js`
- `server/chat/conversation-continuation.js`
- `server/chat/develop-lane.js`
- `server/chat/index.js`
- `server/http.js`
- `server/main.js`
- `server/personal-development-api.js`
- `server/repo-policy.js`
- `server/tests/chat.test.cjs`
- `server/tests/cli-contract.test.cjs`
- `server/tests/http-error-log.test.cjs`
- `server/tests/independent-admin-port.test.cjs`
- `server/tests/model-ab-workflow-http.test.cjs`
- `server/tests/personal-development-api.test.cjs`
- `server/tests/server.test.cjs`
- `server/tests/workflow-tgserver.test.cjs`

## M03 司令塔・要求・企画設計・開発計画 (6)
- `server/command-module/index.js`
- `server/command-module/work-graph.js`
- `server/tests/command-module.test.cjs`
- `server/tests/personal-work-graph.test.cjs`
- `server/tests/planning-source-locators.test.cjs`
- `server/tests/requirement-handoff.test.cjs`

## M04 Prompt・Skill・Role・Guardrails (23)
- `server/control/invocation-compiler.js`
- `server/control/production-skill-procedures.js`
- `server/control/role-contracts.js`
- `server/control/role-disposition.js`
- `server/control/role-output-validator.js`
- `server/control/role-semantic-mode.js`
- `server/control/skill-procedures.js`
- `server/control/skill-registry.js`
- `server/control/tool-risk.js`
- `server/gates.js`
- `server/role-modules/index.js`
- `server/tests/all-role-module-isolation.test.cjs`
- `server/tests/durable-role-contracts.test.cjs`
- `server/tests/g3-role-semantic-progress.test.cjs`
- `server/tests/invocation-prefix-soft-target.test.cjs`
- `server/tests/invocation-review-phase.test.cjs`
- `server/tests/production-skill-procedure-isolation.test.cjs`
- `server/tests/role-contract-correctness.test.cjs`
- `server/tests/role-disposition.test.cjs`
- `server/tests/role-semantic-production-enforce.test.cjs`
- `server/tests/role-semantic-shadow.test.cjs`
- `server/tests/six-role-module-parity.test.cjs`
- `server/tests/skill-procedures.test.cjs`

## M05 親子Work・Agent Loop・相談・復帰・永続化 (69)
- `orchestrator/block-core.js`
- `orchestrator/commit-protocol.js`
- `orchestrator/contracts.js`
- `orchestrator/durable-contracts.js`
- `orchestrator/durable-file-io.js`
- `orchestrator/durable-primitives.js`
- `orchestrator/durable-writer-lock.js`
- `orchestrator/effect-ledger.js`
- `orchestrator/execution-manifest.js`
- `orchestrator/execution-retry-fingerprint.js`
- `orchestrator/role-checkpoint.js`
- `orchestrator/role-result.js`
- `orchestrator/state-machine.js`
- `orchestrator/store.js`
- `orchestrator/work-unit-registry.js`
- `scripts/build-durable-native.cjs`
- `server/control/durable-execution-failure.js`
- `server/control/durable-run-archive.js`
- `server/control/durable-tool-effects.js`
- `server/control/durable-workflow-input.js`
- `server/control/durable-workflow-stage.js`
- `server/control/progress-controller.js`
- `server/control/repository-revision-gate.js`
- `server/control/repository-snapshot.js`
- `server/control/retention-error-classification.js`
- `server/control/role-work-item-continuation.js`
- `server/control/role-work-item-durable-store.js`
- `server/control/role-work-item-model-step.js`
- `server/control/role-work-item/continuation.js`
- `server/control/role-work-item/durable-store.js`
- `server/control/role-work-item/model-step.js`
- `server/control/role-work-item/pending.js`
- `server/control/storage-retention.js`
- `server/control/work-graph-execution.js`
- `server/native/durable-lock.c`
- `server/run-authority.js`
- `server/tests/core-gate-durable-switch-binding.test.cjs`
- `server/tests/durable-commit-protocol.test.cjs`
- `server/tests/durable-effect-fault-injection.test.cjs`
- `server/tests/durable-effect-work-unit.test.cjs`
- `server/tests/durable-local-gc.test.cjs`
- `server/tests/durable-real-process-restart.test.cjs`
- `server/tests/durable-run-archive.test.cjs`
- `server/tests/durable-storage-primitives.test.cjs`
- `server/tests/durable-tool-effects.test.cjs`
- `server/tests/durable-workflow-recovery-data.test.cjs`
- `server/tests/durable-writer-lock.test.cjs`
- `server/tests/fixtures/durable-lock-owner.cjs`
- `server/tests/fixtures/durable-process-recovery-child.cjs`
- `server/tests/g3-blocked-recovery-guard.test.cjs`
- `server/tests/repository-revision-gate.test.cjs`
- `server/tests/repository-snapshot-auto-bind.test.cjs`
- `server/tests/repository-snapshot-fallback.test.cjs`
- `server/tests/retention-error-classification.test.cjs`
- `server/tests/retry-fingerprint-guard.test.cjs`
- `server/tests/role-work-item-continuation.test.cjs`
- `server/tests/role-work-item-durable-store.test.cjs`
- `server/tests/role-work-item-local-live.test.cjs`
- `server/tests/role-work-item-model-step.test.cjs`
- `server/tests/run-authority-durable.test.cjs`
- `server/tests/storage-retention.test.cjs`
- `server/tests/work-graph-execution.test.cjs`
- `server/tests/work-item-output-bounds.test.cjs`
- `server/tests/workflow-automatic-refix.test.cjs`
- `server/tests/workflow-horizontal-gate-regression.test.cjs`
- `server/tests/workflow-six-role-horizontal-entry.test.cjs`
- `server/tests/workflow-startup-recovery.test.cjs`
- `server/workflow-observed.js`
- `server/workflow.js`

## M06 物理モデル・推論・性能・資源 (22)
- `orchestrator/performance-retention-core.js`
- `server/adapters/ai-core.js`
- `server/adapters/bounded-reasoning.js`
- `server/adapters/chat-model-gate.js`
- `server/adapters/command-model-gate.js`
- `server/control/input-token-shadow.js`
- `server/control/model-profiles.js`
- `server/control/role-runtime-budgets.js`
- `server/roles.js`
- `server/tests/ai-core-coder-stream-qualification.test.cjs`
- `server/tests/ai-core-gate-cancellation.test.cjs`
- `server/tests/ai-core-gate-preflight.test.cjs`
- `server/tests/ai-core-input-token-shadow.test.cjs`
- `server/tests/ai-core-scout-pair-dispatch.test.cjs`
- `server/tests/ai-core-timeout-retry.test.cjs`
- `server/tests/bounded-reasoning.test.cjs`
- `server/tests/command-model-gate.test.cjs`
- `server/tests/model-profiles.test.cjs`
- `server/tests/personal-physical-budget.test.cjs`
- `server/tests/prompt-cache-runtime.test.cjs`
- `server/tests/runtime-budget-progress.test.cjs`
- `server/tests/runtime-telemetry-aggregation.test.cjs`

## M07 内部調査・LSP・依存・原文 (13)
- `orchestrator/source-scope.js`
- `orchestrator/symbol-core.js`
- `server/adapters/typescript-lsp.js`
- `server/control/role-work-item/adapters/code-scout-work-item-adapter.js`
- `server/control/scout-proof-acquire-port.js`
- `server/tests/dependency-map-local-candidates.test.cjs`
- `server/tests/fixtures/scout-proof-acquire/a.js`
- `server/tests/scout-observation-reuse.test.cjs`
- `server/tests/scout-registered-evidence-integrity.test.cjs`
- `server/tests/scout-source-proof-acquire.test.cjs`
- `server/tests/source-search-coverage.test.cjs`
- `server/tests/symbol-tool-runtime.test.cjs`
- `server/tests/typescript7-real.test.cjs`

## M08 外部調査・Astera・KB (26)
- `scripts/search-gate-shadow-audit.cjs`
- `server/adapters/evidence-search.js`
- `server/adapters/osv.js`
- `server/adapters/public-github-source.js`
- `server/adapters/tgserver.js`
- `server/control/researcher-continuation.js`
- `server/control/role-work-item/adapters/researcher-work-item-adapter.js`
- `server/control/search-gate-candidate-policy.js`
- `server/control/search-gate-shadow-audit.js`
- `server/control/search-gate-shadow-runtime.js`
- `server/control/search-gate-shadow-store-audit.js`
- `server/tests/evidence-search-collection.test.cjs`
- `server/tests/evidence-search-structured.test.cjs`
- `server/tests/helpers/researcher-default-coverage.cjs`
- `server/tests/official-search-model-isolation.test.cjs`
- `server/tests/public-github-source.test.cjs`
- `server/tests/researcher-capacity-recovery.test.cjs`
- `server/tests/researcher-continuation.test.cjs`
- `server/tests/researcher-registered-evidence-integrity.test.cjs`
- `server/tests/researcher-requirement-ledger.test.cjs`
- `server/tests/researcher-thinking.test.cjs`
- `server/tests/search-gate-shadow-runtime.test.cjs`
- `server/tests/search-gate-shadow-store-audit.test.cjs`
- `server/tests/tgserver-async-log-sink.test.cjs`
- `server/tests/workflow-researcher-e-horizontal.test.cjs`
- `server/tests/workflow-researcher-option-forwarding.test.cjs`

## M09 因果探索・診断・Debug (32)
- `orchestrator/debug-governance-core.js`
- `orchestrator/diagnosis-history.js`
- `orchestrator/tests/debug-governance.test.cjs`
- `server/adapters/dap.js`
- `server/control/dap-evidence-policy.js`
- `server/control/dap-evidence-runtime.js`
- `server/control/dap-queue-selftest.js`
- `server/control/dap-sandbox-runtime.js`
- `server/control/dap-sandbox-worker.cjs`
- `server/control/dap-supervisor-stdio-bridge.mjs`
- `server/control/diagnoser-work-item-adapter.js`
- `server/control/rejected-history-provider.js`
- `server/control/role-work-item-adapter.js`
- `server/control/role-work-item/adapter.js`
- `server/control/role-work-item/adapters/causal-scout-work-item-adapter.js`
- `server/control/role-work-item/adapters/diagnoser-work-item-adapter.js`
- `server/control/role-work-item/adapters/local-reviewer-work-item-adapter.js`
- `server/control/role-work-item/adapters/patch-engineer-work-item-adapter.js`
- `server/tests/adaptive-local-diagnosis-admission.test.cjs`
- `server/tests/dap-evidence-policy.test.cjs`
- `server/tests/dap-evidence-runtime.test.cjs`
- `server/tests/dap-sandbox-cleanup.test.cjs`
- `server/tests/diagnoser-timeout.test.cjs`
- `server/tests/diagnoser-work-item-adapter.test.cjs`
- `server/tests/hypothesis-consult-arbitration-model.test.cjs`
- `server/tests/hypothesis-feedback-recovery.test.cjs`
- `server/tests/rejected-history-provider.test.cjs`
- `server/tests/rejected-history-workflow-hook.test.cjs`
- `server/tests/source-diagnosis-evidence-handoff.test.cjs`
- `server/tests/workflow-dap-hint.test.cjs`
- `server/tests/workflow-diagnoser-horizontal-continuation.test.cjs`
- `server/tests/workflow-hypothesis-review-evidence.test.cjs`

## M10 コード生成・候補・Sandbox・試験 (32)
- `orchestrator/patch-core.js`
- `orchestrator/patch-plan-core.js`
- `orchestrator/verify-core.js`
- `server/control/patch-retention-gc.js`
- `server/control/sandbox-artifact-provision.js`
- `server/control/sandbox-exec.c`
- `server/control/sandbox-loopback-selftest.js`
- `server/control/sandbox-patch-candidate.js`
- `server/control/sandbox-queue-selftest.js`
- `server/control/sandbox-runtime.js`
- `server/control/sandbox-selftest.js`
- `server/control/sandbox-sidecar.js`
- `server/control/sandbox-signal-supervisor.js`
- `server/control/sandbox-verification.js`
- `server/patch-service.js`
- `server/tests/helpers/sandbox-signal-client.cjs`
- `server/tests/patch-plan-core.test.cjs`
- `server/tests/patch-retention-gc.test.cjs`
- `server/tests/patch-retention.test.cjs`
- `server/tests/read-only-verify.test.cjs`
- `server/tests/sandbox-artifact-provision.test.cjs`
- `server/tests/sandbox-candidate-construction.test.cjs`
- `server/tests/sandbox-candidate-evidence-binding.test.cjs`
- `server/tests/sandbox-candidate-verification.test.cjs`
- `server/tests/sandbox-gc.test.cjs`
- `server/tests/sandbox-patch-candidate-handoff.test.cjs`
- `server/tests/sandbox-queue-selftest-summary.test.cjs`
- `server/tests/sandbox-runtime.test.cjs`
- `server/tests/sandbox-signal-supervisor.test.cjs`
- `server/tests/sandbox-snapshot-integrity.test.cjs`
- `server/tests/sandbox-verification-lane.test.cjs`
- `server/tests/workflow-initial-test-dependency-evidence.test.cjs`

## M11 独立レビュー・要求別受入・完成 (9)
- `server/control/claim-evidence.js`
- `server/control/completion-gate.js`
- `server/control/invariant-authority-provider.js`
- `server/tests/completion-gate-runtime-input.test.cjs`
- `server/tests/completion-gate.test.cjs`
- `server/tests/invariant-authority-read.test.cjs`
- `server/tests/work-item-requirement-coverage.test.cjs`
- `server/tests/workflow-review-tool-runtime.test.cjs`
- `server/tests/workflow-strict-completion-gate.test.cjs`

## M12 Evidence・Context・Memory・Tool Runtime (39)
- `orchestrator/context-core.js`
- `server/control/active-evidence-window.js`
- `server/control/context-compression.js`
- `server/control/evidence-projection.js`
- `server/control/evidence-registry.js`
- `server/control/read-only-tool-runtime-base.js`
- `server/control/read-only-tool-runtime.js`
- `server/control/role-prompt-evidence.js`
- `server/control/role-work-item-evidence.js`
- `server/control/role-work-item/evidence.js`
- `server/control/role-work-item/retry-context.js`
- `server/control/run-observation-context.js`
- `server/control/run-observation-provider.js`
- `server/control/runtime-packets.js`
- `server/control/source-document-kind.js`
- `server/control/source-verifier.js`
- `server/control/tool-loop.js`
- `server/runtime-evidence.js`
- `server/tests/active-evidence-window.test.cjs`
- `server/tests/context-compression-runtime.test.cjs`
- `server/tests/context-compression.test.cjs`
- `server/tests/durable-tool-loop-continuation.test.cjs`
- `server/tests/evidence-gap.test.cjs`
- `server/tests/evidence-projection.test.cjs`
- `server/tests/evidence-read-runtime.test.cjs`
- `server/tests/evidence-registry-binding.test.cjs`
- `server/tests/initial-stack-source-evidence.test.cjs`
- `server/tests/read-only-tool-loop.test.cjs`
- `server/tests/role-evidence-dedup.test.cjs`
- `server/tests/role-prompt-evidence.test.cjs`
- `server/tests/role-work-item-evidence.test.cjs`
- `server/tests/run-observation-read.test.cjs`
- `server/tests/runtime-evidence-retention-boundary.test.cjs`
- `server/tests/runtime-packets.test.cjs`
- `server/tests/source-document-kind.test.cjs`
- `server/tests/tool-loop-inventory-workset.test.cjs`
- `server/tests/tool-observation-projection.test.cjs`
- `server/tests/workflow-evidence-projection-size.test.cjs`
- `server/tests/workflow-tool-runtime.test.cjs`

## M13 Host・GitOps・Artifact・配備・CI (64)
- `.github/asteria-baseline-probe-target.json`
- `.github/canonical-devlog-activate-target.json`
- `.github/chatgpt-live-api-target.json`
- `.github/codegen-benchmark-trigger.json`
- `.github/dependabot.yml`
- `.github/investigation-benchmark-trigger.json`
- `.github/workflows/chatgpt-asteria-baseline-probe.yml`
- `.github/workflows/chatgpt-canonical-devlog-activate-live.yml`
- `.github/workflows/chatgpt-codegen-benchmark.yml`
- `.github/workflows/chatgpt-investigation-benchmark.yml`
- `.github/workflows/chatgpt-live-api-verify.yml`
- `.github/workflows/ci.yml`
- `.github/workflows/codeql.yml`
- `.github/workflows/core-verify.yml`
- `.github/workflows/dev-probe.yml`
- `.github/workflows/nightly.yml`
- `.github/workflows/public-readiness.yml`
- `.github/workflows/runtime-volume.yml`
- `.github/workflows/targeted-tgserver-logging.yml`
- `Dockerfile`
- `compose.yaml`
- `operations/host-admitted-workspace-entries.json`
- `operations/host-managed-container-entries.json`
- `ops/systemd-user/debugai-server-command.path`
- `ops/systemd-user/debugai-server-command.service`
- `ops/tests/fixtures/gitops-delegation-fixture.cjs`
- `ops/tests/gitops-master-internal.test.cjs`
- `ops/tests/gitops-standing-delegation.test.cjs`
- `ops/tests/host-workspace-inventory.test.cjs`
- `ops/tests/repository-snapshot-real-git.test.cjs`
- `ops/tests/server-command-host-execution.test.cjs`
- `scripts/actions-artifact-evidence.cjs`
- `scripts/docker-storage-audit.cjs`
- `scripts/host-asteria-baseline-probe.sh`
- `scripts/host-canonical-devlog-activate.sh`
- `scripts/host-gitops-delegation.sh`
- `scripts/host-gitops-master-internal.sh`
- `scripts/host-gitops-register-master.sh`
- `scripts/host-gitops-runner.sh`
- `scripts/host-server-command-runner.sh`
- `scripts/host-workspace-file-inspect.py`
- `scripts/host-workspace-inventory.py`
- `scripts/live-runtime-readback.cjs`
- `scripts/pre-server-qualification-audit.cjs`
- `server/control/actions-artifact-evidence.js`
- `server/control/actions-artifact-github.js`
- `server/control/actions-artifact-zip.js`
- `server/control/gitops-request.js`
- `server/control/server-command-request.js`
- `server/tests/actions-artifact-evidence.test.cjs`
- `server/tests/canonical-devlog-workflow-contract.test.cjs`
- `server/tests/docker-storage-audit.test.cjs`
- `server/tests/gitops-host-runner-contract.test.cjs`
- `server/tests/gitops-request.test.cjs`
- `server/tests/host-read-runtime-bundle.test.cjs`
- `server/tests/host-workspace-file-inspect.test.cjs`
- `server/tests/live-runtime-readback.test.cjs`
- `server/tests/pre-server-qualification-audit.test.cjs`
- `server/tests/runtime-image-assets.test.cjs`
- `server/tests/runtime-volume-compose.test.cjs`
- `server/tests/server-command-host-python-unittest-jq.test.cjs`
- `server/tests/server-command-host-runner-contract.test.cjs`
- `server/tests/server-command-request.test.cjs`
- `server/tests/server-command-tool-runtime.test.cjs`

## M14 評価資産・実践試験・計測 (42)
- `scripts/codegen-benchmark-suite.js`
- `scripts/qualify-antigravity-local.py`
- `scripts/qualify-command-module.cjs`
- `scripts/real-debug-corpus.json`
- `scripts/real-debug-suite.cjs`
- `scripts/review-saved-e03.cjs`
- `scripts/review-saved-r2.cjs`
- `scripts/review-saved-r4.cjs`
- `scripts/review-saved-researcher-run.cjs`
- `scripts/start-researcher-benchmark.sh`
- `server/control/causal-scout-skill-effect-benchmark.js`
- `server/control/code-scout-skill-effect-benchmark.js`
- `server/control/diagnoser-skill-effect-benchmark.js`
- `server/control/durable-researcher-benchmark.js`
- `server/control/investigation-benchmark-suite.js`
- `server/control/local-reviewer-benchmark.js`
- `server/control/model-ab-benchmark.js`
- `server/control/patch-engineer-skill-effect-benchmark.js`
- `server/control/real-debug-benchmark.js`
- `server/control/researcher-skill-effect-benchmark.js`
- `server/control/resumable-skill-effect-suite.js`
- `server/control/skill-effect-benchmark.js`
- `server/control/skill-effect-suite.js`
- `server/tests/causal-scout-skill-effect-benchmark.test.cjs`
- `server/tests/code-scout-skill-effect-benchmark.test.cjs`
- `server/tests/codegen-benchmark-async.test.cjs`
- `server/tests/diagnoser-skill-effect-benchmark.test.cjs`
- `server/tests/durable-researcher-benchmark.test.cjs`
- `server/tests/fixtures/g3-semantic-cases.cjs`
- `server/tests/full-debugai-e2e-fixture.test.cjs`
- `server/tests/investigation-benchmark-http.test.cjs`
- `server/tests/investigation-benchmark-suite.test.cjs`
- `server/tests/local-reviewer-benchmark.test.cjs`
- `server/tests/model-ab-benchmark.test.cjs`
- `server/tests/patch-engineer-skill-effect-benchmark.test.cjs`
- `server/tests/real-debug-benchmark.test.cjs`
- `server/tests/real-debug-suite.test.cjs`
- `server/tests/researcher-skill-effect-benchmark.test.cjs`
- `server/tests/resumable-skill-effect-suite.test.cjs`
- `server/tests/skill-effect-benchmark.test.cjs`
- `server/tests/skill-effect-suite.test.cjs`
- `tests/core-server.test.cjs`

## M15 旧学習・外部評価互換（現Lord非採用経路含む） (31)
- `scripts/external-review-volume-probe.cjs`
- `server/adapters/external-review-quota.js`
- `server/adapters/external-review.js`
- `server/asset-promotion.js`
- `server/command-module/teaching-batch-cli.cjs`
- `server/command-module/teaching-case-evaluation.cjs`
- `server/command-module/teaching-coordinator.js`
- `server/command-module/teaching-distill-adapter.js`
- `server/command-module/teaching-kb-backfill.cjs`
- `server/command-module/teaching-kb-export-distill.cjs`
- `server/command-module/teaching-kb-merge-sft.cjs`
- `server/command-module/teaching-kb-store.js`
- `server/command-module/teaching-weight-registry.js`
- `server/command-module/teaching.js`
- `server/tests/external-review-free-quota.test.cjs`
- `server/tests/external-review-ledger-provision.test.cjs`
- `server/tests/external-review-recovery.test.cjs`
- `server/tests/external-review-transient.test.cjs`
- `server/tests/external-review-verdict-contract.test.cjs`
- `server/tests/helpers/external-review-mock.cjs`
- `server/tests/interactive-teaching.test.cjs`
- `server/tests/teaching-case-evaluation.test.cjs`
- `server/tests/teaching-coordinator-attempts.test.cjs`
- `server/tests/teaching-coordinator-paid.test.cjs`
- `server/tests/teaching-coordinator-queue.test.cjs`
- `server/tests/teaching-coordinator-safety.test.cjs`
- `server/tests/teaching-coordinator.test.cjs`
- `server/tests/teaching-distill-adapter.test.cjs`
- `server/tests/teaching-execution-unit.test.cjs`
- `server/tests/teaching-kb-store.test.cjs`
- `server/tests/teaching-sandbox-fixture.cjs`

## M16 専用アプリ（F1後続） (3)
- `server/chat/index.html`
- `server/chat/ui.css`
- `server/chat/ui.js`

## M17 共通構成・運用・その他 (17)
- `.dockerignore`
- `.env.example`
- `.gitignore`
- `package.json`
- `server/control/control-plane-gap-audit.js`
- `server/control/js-debug-stdio-bridge.mjs`
- `server/control/recovered-assets.js`
- `server/tests/chat-access.test.cjs`
- `server/tests/control-plane-gap-audit.test.cjs`
- `server/tests/control-plane-semantic-gates.test.cjs`
- `server/tests/control-plane.test.cjs`
- `server/tests/e14-personal-admission-failures.test.cjs`
- `server/tests/e14-read-only-tool-admission.test.cjs`
- `server/tests/fixtures/g3-process-child.cjs`
- `server/tests/personal-development-profile.test.cjs`
- `server/tests/source-verify-runtime.test.cjs`
- `server/tests/truncation-fail-closed-matrix.test.cjs`


481 path一致、重複0、17ID参照path欠落0、原22行、Skill26、MCP14。分類は索引であり全行実装監査ではない。M17は共通/個別帰属未確認を含む。外部依存は契約単位で分離。新README/アーカイブ/本書の文書追加は基準tree外であり製品Source変更ではない。

## 9. 最終監修見直し（実Source境界・旧資産・未解決の分離）

### 9.1 Lord/旧DebugAIの実装境界（共有ファイルは機能境界で分離）
| 接点 | 基準Sourceで確認した条件 | 完成側の判断 |
|---|---|---|
| server/main.js L49–111 | DEBUG_AI_PERSONAL_DEVELOPMENT既定false、personalDevelopmentで旧model gate構成とexternalReviewを分離、Astera任意、autoTeaching localOnly、personal API loopback必須 | Lord起動時の実profileをreadback。旧外部review/teacherを導入しない。TGserver URL/Log/KB project設定は現行mainで必須なので未設定起動を成功としない。外部所有者の障害は既存契約の範囲で扱う |
| server/adapters/ai-core.js | personalDevelopment→executionModelForRole、active_role_profile=PERSONAL_DEVELOPMENT、旧routeは別分岐 | 実物理ID・weight・設定を確認、旧モデルに暗黙fallbackしない |
| server/command-module/teaching-coordinator.js L681–684 | localOnly時LOCAL_REPLAN_AVAILABLE | 既存旧学習互換を削除せず、Lordの新学習/teacherは不使用 |
| server/chat/index.js / develop-lane.js | runDevelopTurnは旧UIにも接続する共有機構、PERSONAL_DEVELOPMENTとQWEN_CODERを区別、明示Repoで既存planning/evidence | F1表示部分だけ後続。共通開発APIと既存chat互換を分離、現行APIをF1待ちにしない |
| role-contracts.js / invocation-compiler.js | 六roleの旧故障中心定義と現行trusted phase/graphFieldPolicy/personalMasterSystemを併用 | 旧入口の制約を新規生成/通常調査へ誤適用しない。実送信で確認、旧契約の一律書換なし |
| tool-risk.js assertToolAdmission/skillToolAdmitted | role/skill/risk/認可が交差。risk3は承認を要する | 31登録を31実Toolとみなさない。許可済み専用経路のみ、未登録/不正Toolの実拒否 |
| recovered-assets.js / control-plane-gap-audit.js | 旧分類と現在のcontract/Procedure/Runtime capabilityを静的照合 | 過去TRUE_NEW_GAPを新規実装命令としない。実成果で残不足のみ是正 |

### 9.2 d48b7fed の最新実装を再レビューした結果
- C：work-graph.js L365–475でinventory id=rN、positional join_previous/verification、task key/requirement_idから旧validator用構造への機械正規化が実装済み。旧番号方式へ戻さない。ただし固定行数と意味key/参照の正しさはまだ実モデルに依存。新方式のE01実モデル測定前に根拠なく追加修正しない。旧a205確定失敗、a206限定試行条件は現行命令を使用する。
- A：Reviewer L165–235でASSIGNED_CRITERION/ASSIGNED_REQUIREMENT等の構造markerを真正anchorへ結合、sourceComparisonDiagnosticsで比較拒否fieldを明示する実装あり。condition/expected/observed/source quoteはモデル由来を維持。保存候補と有効FACTを使い新契約の実意味評価を確認。directCatalogではassignmentGraphによる中間kind別割当が実装済み。ただしassignmentなしは全ID fallback。これは未検証の意味割当を捏造しないための保守的経路。実際の直接成果で不足・過剰負荷が出た場合のみ限定是正。
- B：R4 adapterでcompleted_pair_comparisonsの保持と現pairだけの応答指示を確認。sideWindowsの積集合・固定512文字判定は残存。現Runの終端回収が先。現実に容量/比較回数が問題になる範囲だけ実token・必要比較に限定して是正。保存7区画と原要求/版/反証/比較義務を欠落させない。
- 共通：今回README/Mappingは製品コード変更ではない。CIは基準実装5/5。文書コミットのCI・実モデル/Host状態は別に取得する。旧Source・旧Run・旧証拠の有効性を自動昇格しない。

### 9.3 旧recovered-assets全登録（24件）
| 既存ID | 元資産 | 既存分類 | 既存接点 |
|---|---|---|---|
| current-request-run-authority | debug-ai/current | REUSE_AS_IS_CURRENT | server/run-authority.js |
| current-state-machine | debug-ai/current | REUSE_AS_IS_CURRENT | orchestrator/state-machine.js |
| current-debug-governance | debug-ai/current | REUSE_AS_IS_CURRENT | orchestrator/debug-governance-core.js |
| current-patch-core | debug-ai/current | REUSE_AS_IS_CURRENT | orchestrator/patch-core.js |
| current-verify-core | debug-ai/current | REUSE_AS_IS_CURRENT | orchestrator/verify-core.js |
| current-evidence-and-store | debug-ai/current | REUSE_AS_IS_CURRENT | orchestrator/contracts.js + orchestrator/store.js + server/runtime-evidence.js |
| current-six-role-mapping | debug-ai/current | REUSE_AS_IS_CURRENT | server/roles.js |
| abr8-manifest-preflight-audit | ABR8_V8_ABREAST_v2.0 | RECOVER_SPEC_ADAPT | Control Plane invocation and completion boundaries |
| abr8-external-data-not-instruction | ABR8_V8_ABREAST_v2.0 | RECOVER_SPEC_ADAPT | untrusted content policy |
| kagrra-logical-core-contract | KAGRRA1ht_COMPLETE_DESIGN | RECOVER_SPEC_ADAPT | server/control/role-contracts.js |
| kagrra-skill-contract-registry-selector | KAGRRA1ht_COMPLETE_DESIGN + KAGURA Skill assets | RECOVER_SPEC_ADAPT | server/control/skill-registry.js + invocation compiler |
| kagrra-permission-runtime-hooks | KAGURA Skill assets | RECOVER_SPEC_ADAPT | server/control/tool-risk.js + future tool admission hooks |
| kagrra-evidence-first-cross-refutation | KAGURA Skill assets | RECOVER_SPEC_ADAPT | Researcher/Diagnoser contracts |
| claude-role-behavior-research | Opus/Sonnet/Haiku/Fable/Mythos internal research | RECOVER_SPEC_ADAPT | Role reasoning/stop/security patterns only |
| debugai-legacy-role-package | DebugAI 2026-09-20..21 | RECOVER_SPEC_ADAPT | manifest/prompt/skills/guardrails split adapted to six roles |
| legacy-421-113-skill-code | KAGURA Skill corpus | QUARANTINE_LEGACY_CODE | none until implementation and fixture qualification |
| legacy-kagrra-runtime-code | KAGRRA-AI older GitHub runtime | QUARANTINE_LEGACY_CODE | do not copy; later design supersedes portions |
| failure-scope-reduction | DebugAI gap after recovery | TRUE_NEW_GAP | Code Scout skill contract |
| source-runtime-correlation | DebugAI gap after recovery | TRUE_NEW_GAP | Causal Scout/Diagnoser skill contract |
| hypothesis-falsification | DebugAI gap after recovery | TRUE_NEW_GAP | Diagnoser skill contract |
| evidence-sufficiency-assessment | DebugAI gap after recovery | TRUE_NEW_GAP | Diagnoser/Reviewer skill contract |
| fresh-context-review | DebugAI gap after recovery | TRUE_NEW_GAP | Local Reviewer skill contract |
| overclaim-false-completion-review | DebugAI gap after recovery | TRUE_NEW_GAP | Local Reviewer skill contract |
| no-progress-evidence-delta-controller | DebugAI gap after recovery | TRUE_NEW_GAP | future runtime budget/stop controller |
TRUE_NEW_GAPは旧分類名であり現在の未実装数ではない。failure-scope-reduction等6件は現行26 Skill登録に存在。no-progress controllerは既存progress-controller等の適用性を確認して実不足だけ修正。隔離旧Skill code・旧runtimeの全面移植は禁止。

### 9.4 M17共通ファイル17件の追加Source照合（未分類のまま放置しない）
| Path | 実責務 | 対応 |
|---|---|---|
| .dockerignore | 実行image入力除外 | M13/F2 |
| .env.example | 設定契約の例（実値ではない） | M02/M06/A3/F2 |
| .gitignore | sourceと実行/ローカル成果の分離 | M13/F2 |
| package.json | 依存・Node・CLI・検証入口 | M02/M13/E1 |
| server/control/control-plane-gap-audit.js | SKILLS/PROCEDURES/ROLE_CONTRACTS/AVAILABLE_TOOLS、reviewPacketProbe/patchPlanProbe | M04/M12/C2/D3 |
| server/control/js-debug-stdio-bridge.mjs | JS Debug adapter stdio bridge | M09/C4/E1 |
| server/control/recovered-assets.js | 旧資産の再利用/隔離/不足分類 | M04/C2/D3 |
| server/tests/chat-access.test.cjs | createAccessVerifier/createChatHandlerの認可 | M02/E14 |
| server/tests/control-plane-gap-audit.test.cjs | 静的provider/未解決capability判定 | M04/C2 |
| server/tests/control-plane-semantic-gates.test.cjs | tool integrity/claim evidence/role output/patch semantic gate | M04/M11/M12/C2/C4 |
| server/tests/control-plane.test.cjs | role/skill/tool/compileInvocation/recovered assets | M04/C2 |
| server/tests/e14-personal-admission-failures.test.cjs | 未知Repo/不正UUID/HTTP受付拒否 | M02/A1/E14 |
| server/tests/e14-read-only-tool-admission.test.cjs | 未実装/role・Skill外Tool拒否、phase receipt | M04/M12/E14 |
| server/tests/fixtures/g3-process-child.cjs | RunAuthority/Workflow/WriterLockによる再起動fixture | M05/C3/E08/E14 |
| server/tests/personal-development-profile.test.cjs | role/物理ID・local-only/旧route拒否 | M06/A3/C2/E00/E14 |
| server/tests/source-verify-runtime.test.cjs | source.verify/registry/tool-loopの真正版・原文束縛 | M08/M12/D3/R4/R7 |
| server/tests/truncation-fail-closed-matrix.test.cjs | 6 role測定/Model A/Bの出力枯渇拒否 | M06/M14/D1/E13/E14 |
主責務索引の全481件を保持し、この追加表でM17の個別接点を確定。全関数動的呼出グラフ、全ファイルの実用意味監査ではない。一括静的依存抽出はツール呼出上限で未完。必要な関数の実依存は§1/§5/§7の接点から関連Sourceで確認する。

### 9.5 Codex使用量節約の実行入口
最初に§0/§7/§9.2と現行命令のみ取得し、該当IDの§5/§6・必要関数と試験へ進む。26 Skill表・481ファイル索引・旧資料・外部技術資料を毎回全読込しない。コードの確認は変更に必要な依存へ限定し、実装→必要差分試験→実モデル成果→独立評価→元要求納品へ進む。古い失敗で現行Sourceを誤修正しない。全受入を削らず、正本の状態更新・実証拠をCurrentへ結合する。

### 9.6 2026-12-12 実装・接続・検証・実用・正式受入の分離

今回の追加装備と保存候補再利用は、基準481ファイル索引を上書きせず、以下のdeltaとして管理する。

| ID | 実装 | 接続 | コード検証 | 実用検証 | 正式受入 |
|---|---|---|---|---|---|
| C2 | `static-analysis-runtime.js`、固定npm依存、Docker内Ruff、既存role/Skill登録 | 既存read-only Tool runtimeからCode Scout/Patch Engineer/Local Reviewerへadmit。LSP/DebugMCP/DAPは既存経路を維持 | static-analysis 3件＋Sandbox契約を含む33/33、全体focused 204/204 | ESLint/Ruffは実検出、ast-grep/Pyrightは実PASS、4件ともread-only/hash不変 | 7能力/Roleの正式受入は未達。C2 formal UNKNOWN |
| C3 | 既存のcandidate mechanical repairと固定Tool evidenceを保存候補・失敗証拠へ接続 | 初期調査・候補診断・bounded repairで同じRepo/tool root/source bindingを使用 | 保存候補をモデル再推論なしで新candidateへ正規化、syntax 2/2 PASS | 実候補のfunctional 3 positive/3 error FAILを正しく保持。無意味な再生成なし | E01 recovery/正式受入は未達。C3 formal UNKNOWN |
| C4 | 生成/Debug/Sandbox/Reviewerの既存責務を変更せず、機械的Node境界修正と静的解析を追加 | PatchService、workflow、Sandbox preflight、既存completion gateを維持 | candidate/sandbox回帰を含む204/204 PASS | 保存E01候補は実Sandboxまで到達したが異常系oracle欠陥で停止。Reviewer/API未到達 | E01・R6/R7正式受入は未達 |
| D3 | TypeScript7 LSP、source/evidence runtimeに固定静的解析を補完追加 | read-only Toolの証拠hash/role/Skill admissionへ接続 | 4 analyzer smoke、path traversal拒否、前後hash一致 | 実Repoと固定imageの分離cwdでToolが動作 | R2/R4/R7/E06/E13正式受入は未達 |
| E1 | Sandbox/holdout/strict completionは既存実装を維持 | static findingsは補助証拠に限定し、Sandbox・独立評価・納品ゲートを迂回しない | 204/204 focused回帰、candidate functional failureを保持 | saved candidate: syntax PASS、functional FAIL、未適用 | 原22試験/A-GはE02以外正式未受入 |
| E2 | 4モデル/7能力の既存契約と固定Tool利用を維持 | Tool追加をモデル能力の正式合格へ自動昇格しない | 既存契約回帰PASS | 今回はTool実用接続を実証したが、実モデル性能比較・7能力成果は未測定 | R1-R7/E01-E07/E12-E14正式未受入 |

固定Source/imageの一致、Docker内Node/Python境界、候補-only、元要求・独立評価条件は維持。追加装備の実用接続は成立したが、Lord全体完成およびE01正式受入を意味しない。

### 9.7 2026-12-13 Planner出力上限の根本修正

| 対象 | 実装 | 接続 | コード検証 | 実用検証 | 正式受入 |
|---|---|---|---|---|---|
| C1/C2 | Plannerを意味判断中心のcompact positional task契約へ変更。key/文字列依存ID/候補パスの重複生成を廃止し、legacy保存応答は受理 | developmentSelectionResponseFormat、normalizeDevelopmentSelection、既存Work Graph builderへ接続。candidate scope・依存・要求結合はランタイム検証 | Command Module + Sandbox回帰 修正後79 PASS。Docker再ビルド後に広域回帰を再確認する | OUTPUT_LIMIT実証UUIDは再実行せず、新UUIDで候補→Sandbox→Reviewer→APIを一度だけ検証予定 | E01/C1/C2 formal UNKNOWN |
| C3/C4 | Node局所機械修正、固定静的解析、AI意味修正の責務分離を維持 | PatchService、workflow、Sandbox preflight、read-only Tool runtime | 保存候補のsyntax PASS/functional FAILを保持。機械修正で意味欠陥を隠さない | 保存候補の実失敗を次のAI修正入力に再利用 | E01・原22試験 formal未受入 |
| E1/E2 | 記録・実装・接続・コード検証・実用検証・正式受入を分離 | 完成マッピングの既存481件を上書きせずdelta追記 | formal前にSource/image parityと回帰原本を確認 | 成功部分を再生成せず、失敗証拠から再開 | 全体完成未達 |

正式受入はcompact Planner通過だけでは成立しない。実コード候補、Docker Sandbox、独立Reviewer、製品API納品と元要求による一気通貫受入が必要である。

### 9.8 2026-12-13 Common candidate input de-duplication

| Area | Implementation | Connection | Code validation | Practical validation | Formal acceptance |
|---|---|---|---|---|---|
| C1/C2 candidate input | Work Graph emits each identical bound verification clause once per task while preserving all acceptance IDs and requirement rows | buildDevelopmentSelectionCandidate -> candidate/verification/review graph and existing acceptance linkage | command-module regression includes shared-clause coverage; host Source is Docker-tested | Prevents repeated machine metadata from consuming Patch Engineer context; no semantic task is guessed | Formal E01 UNKNOWN |
| A1/A2 caller evidence | Configured test glob fragments are not treated as concrete source paths or caller reads | initialInvestigationEvidence -> candidate caller coverage -> admitted source.read | workflow initial dependency evidence regression includes glob boundary; real explicit caller tests remain PASS | Formal E01 attempt #3 evidence recorded 6,010 prompt tokens and unnecessary pseudo-path reads; corrected path boundary not yet model-proven | Formal E01 UNKNOWN |
| E1/E2 gates | Safety, immutable packet, Docker boundary, Sandbox and independent Reviewer contracts unchanged | Existing PatchService, Work Graph executor and Sandbox runner | Focused regression remains 0 FAIL on affected tests; image parity/readback required after rebuild | No timeout/model/output-limit widening and no acceptance reduction | Whole product incomplete |

The prior terminal E01 Run is not modified or replayed. The next real-model run is permitted only after exact Source/image parity and the focused regression evidence are read back.


### 9.9 2026-12-13 public structural edit integration

| Area | Implementation | Connection | Code validation | Practical validation | Formal acceptance |
|---|---|---|---|---|---|
| C3 candidate edit | Pinned ast-grep CLI performs a unique structural rewrite in a mode-0600 temporary candidate file; no repository mutation | Existing candidate-mechanical-repair -> PatchService -> candidate preflight/Sandbox | 36/36 PASS, including mechanism=ast-grep-rewrite, ambiguity boundary and existing Sandbox integrity tests | Small candidate launcher defect is mechanically normalized while preserving target/oracle; AI remains responsible for semantic defects | E01/C3 formal UNKNOWN |
| A1/A2 Debug and verification | Existing candidate-only loop retains model diagnosis/meaning, deterministic edit, static analysis and isolated verification separation | PatchService, workflow, Sandbox runner and independent review remain the only downstream gates | Existing recovery, candidate, Sandbox and static-analysis tests remain PASS | No direct host write, shell, symlink-following, plugin execution or permission relaxation | Reviewer/API delivery not reached; formal acceptance remains pending |
| C1/C2 public-method adoption | SWE-agent/Aider edit-loop principles are applied through existing shared mechanisms; no duplicate agent runtime or paid provider | Existing role/Skill admission and Work Graph/RunAuthority are preserved | Tool registration and actual ast-grep execution are separately evidenced | ast-grep is directly executed for the bounded transformation; read-only analysis remains separately admitted | Product and 7-ability acceptance remain incomplete |

The fixed E01 terminal state is retained and not replayed. The next step is one new fixed Source/image small-generation run only after parity and focused evidence readback, followed by actual candidate, Sandbox, independent Reviewer and API delivery.


### 9.10 2026-12-13 Mechanical new-file target boundary

| Area | Implementation | Connection | Code validation | Practical validation | Formal acceptance |
|---|---|---|---|---|---|
| C1/C3 new-file generation | Development Plan prompt projection derives create/replace/unknown path classes from immutable source excerpts; absent selected files are an allowed create boundary, not a model-only prerequisite | Existing runtime-packets -> workflow graphPatchView -> Patch Engineer candidate contract; no candidate rewriting or second orchestrator | 52/52 Packet+Work Graph tests and 88/88 image-bound focused suite PASS | Terminal Run run_mxl486dl_086683c028 failure is retained as BLOCKED; the same saved boundary is now covered without replay | Formal E01 UNKNOWN |
| A1/F2 Source/image | Canonical checkout was rebuilt into debug-ai and exact file hashes read back from Host and image | Docker Compose build context and existing health/RunAuthority boundaries | Host/image hashes match; health HTTP 200 | No running Run was changed; future model execution must use the rebuilt fixed image | Formal acceptance pending |

This delta supplies missing machine-owned preconditions without weakening absent-file, authorization, Sandbox, independent-review or delivery gates. Existing-file repair projection behavior is preserved. The next permitted model execution is a single new fixed-source small-generation Run, followed by candidate, Sandbox, independent Reviewer and API delivery; the terminal Run above is never replayed.


### 9.11 2026-12-13 Common candidate edit strategy
### 9.11 2026-12-13 Common candidate edit strategy

| Design item | Source / function | Runtime caller and tool | Code verification | Practical/formal status | Remaining |
| --- | --- | --- | --- | --- | --- |
| A/C2: Aider-style generation form | server/control/candidate-edit-strategy.js; runtime-packets.graphTargetContract | workflow graph/direct/recovery, PatchService.create; existing PatchService and Sandbox only | strategy/Packet/Sandbox/Recovery tests: 48/48 PASS | Source/image reflected; no new formal model run | Measure candidate reduction and successful real candidate after a later authorized run |
| B/C2: common model connection | invocation-compiler, ai-core, role-modules, role-work-item/model-step, role-work-item/adapter | same Patch Engineer route and existing Work Item continuation | Model Step/Work Graph: 62/62 PASS | Connected, not yet real-model qualified | Collect one bounded real small-codegen result without replaying the closed E01 |
| C/C4: deterministic local normalization | workflow preflight and PatchService.create | Existing candidate receipt, Sandbox materialization, independent review gates | 48/48 plus existing candidate verification tests | Connected; no apply authority added | Demonstrate multi-file non-conflicting accumulation and stale/partial recovery in existing graph tests/runtime |

### 9.12 2026-12-13 Candidate artifact accumulation design and implementation

| Area | Design / Source | Runtime connection | Verification | Status |
| --- | --- | --- | --- | --- |
| C3/C4 candidate accumulation | server/control/candidate-artifact-accumulator.js validates repo, pinned revision, selected paths, duplicate reuse, stale revision, overlap conflict and missing task results | Existing PatchService candidate records and graph finalization in server/workflow.js; RunAuthority remains the durable owner | Focused accumulator tests plus existing Work Graph/Sandbox regressions | Implemented as a deterministic evidence projection; multi-artifact materialization is still UNKNOWN |
| B/C3 correction receipts | Final graph projection now uses the last verification receipt and emits candidate_aggregation | Existing correction chain and candidate verification receipts; no new retry controller | Correction-chain regression required after image rebuild | Prevents stale first-receipt publication; formal E01 remains unaccepted |
| Safety boundary | READY does not authorize apply; PARTIAL/STALE/CONFLICT cannot pass completion | Existing PatchService approval, Sandbox, independent Reviewer and completion gates remain authoritative | Negative accumulator tests cover stale/overlap/partial | No acceptance or permission reduction |


### 9.13 2026-12-13 Capability-gap handoff

| Area | Source / connection | Verification | Status |
| --- | --- | --- | --- |
| C2 Skill/Tool separation | server/control/capability-gap.js and invocation-compiler.compileInvocation | capability-gap focused regression and existing compiler/role contract tests | Implemented; missing capability is explicit, never permission |
| B/C2 parent acquisition | Existing role-work-item/evidence.workItemEvidenceRequests remains the only supplemental evidence path | Work Item continuation regressions remain required | Connected by instruction/metadata; real model handoff remains to be qualified |
| Safety | No tool allowlist, risk ceiling, RunAuthority or completion gate is relaxed | Existing tool admission and evidence-binding tests | Preserved |


### 9.14 2026-12-13 Individual Work candidate composition

- Source: server/command-module/work-graph.js keeps multiple candidate tasks and adds the deterministic candidate_compose node; server/control/candidate-composer.js validates and composes saved PatchService candidates.
- Runtime connection: server/workflow.js persists each candidate, loads exact dependency results, creates a bound aggregate candidate, then routes only the aggregate through the existing Sandbox verification and independent Reviewer. Application remains a separate approval path.
- Verification: Docker image regression 121/121 PASS after /app and /workspace hash parity; focused composer tests cover disjoint files, non-overlapping same-file edits, and overlap rejection.
- Status: implemented and connected; real model multi-Work delivery remains unobserved until a new fixed-source run produces more than one candidate task.

### 9.15 2026-12-13 Capability-gap parent Work handoff

- Source: server/control/capability-gap.js and server/control/invocation-compiler.js calculate only Skill-admitted availability and emit the existing missing_evidence_requests continuation contract.
- Runtime connection: existing role Work Item adapters validate requests against parent-admitted read-only tools and resume the same Work Item; no new authority or scheduler is introduced.
- Verification: Docker focused compiler/phase regression 19/19 PASS, including raw-tool-versus-admitted-tool negative coverage.
- Status: handoff contract implemented; a real missing-capability parent acquisition and resume remains UNKNOWN pending a fixed-source model Work Item execution.


### 9.16 2026-12-13 Multi-Work candidate composition runtime integration

| Area | Source / connection | Code verification | Practical status | Formal acceptance |
| --- | --- | --- | --- | --- |
| B/C3 individual Work accumulation | \`server/workflow.js\` consumes existing Work Graph \`observation.result\` records and persists each PatchService candidate before composition | Two-candidate Workflow fixture: 1/1; focused acceptance/composer/capability/graph suite: 60/60 | Two independent candidate artifacts were composed, not re-generated | Real-model multi-Work result pending |
| C3 aggregate candidate | \`candidate-composer.js\` creates a new revision-bound aggregate; aggregate receives existing \`isolated_candidate_change\` evidence | Existing Sandbox and Reviewer path passed in the integration fixture | Aggregate reached Sandbox and independent Reviewer; repository remained unchanged | No apply/production approval |
| Acceptance binding | \`repairDevelopmentAcceptanceBindings\` now supports multiple candidate tasks and propagates union IDs only to the candidate composition/verification/review chain | Multi-candidate acceptance regression passed | Unanchored rows remain blocked | Formal acceptance pending |
| Safety and recovery | Existing RunAuthority/graph-stage receipt, PatchService candidate-only identity and approval separation retained | No new authority; no terminal Run replayed | Saved composition is recoverable by existing receipt binding | Product incomplete |


### 9.17 2026-12-13 Final parity/readback status

- Docker debug-ai build/recreate completed; runtime health is healthy and sandbox-runner remained running.
- /app and /workspace/debug-ai SHA-256 matched for Workflow, Work Graph, candidate composer, capability-gap and invocation compiler; representative historical Run run_mxkes7g5_cd4c688c56 remained present.
- Affected image suite: 140/140 PASS; Tool/ast-grep fixed-image group: 35/35 PASS; Docker check: PASS; pre-server qualification: source_ready=true.
- Historical pre-final full bind-mounted npm test: 2,052/2,064 PASS with legacy failures; superseded by §9.18 post-rebuild readback.
- No formal E01 replay, no applied candidate, no acceptance reduction. Formal real-model delivery and product completion remain incomplete.


### 9.18 2026-12-13 Fixed-image tool/runtime qualification readback

| Area | Source / connection | Verification | Status / boundary |
| --- | --- | --- | --- |
| Fixed runtime test qualification | `Dockerfile` copies `tests/` into the pinned debug-ai image; canonical `npm run check` remains unchanged | Docker image rebuild succeeded; `npm run check` PASS | Implemented; no host Node/Python installation and no new authority |
| Candidate mechanical repair | `server/control/candidate-mechanical-repair.js` resolves explicit override then image-owned `/app/node_modules/.bin/ast-grep`, otherwise fails closed | Sandbox/static-analysis/ast-grep group 34/34 PASS | Implemented and connected to existing candidate-only repair; no patch apply or permission relaxation |
| Full source regression | Compose test-only container mounts the current workspace and uses the rebuilt image dependencies | `npm test`: 2,064 total, 2,063 PASS, 0 FAIL, 1 intentional skip | Source regression qualified; skip is existing TS7 native-LSP gate, not product acceptance |
| Product completion boundary | Existing E01, RunAuthority, Sandbox, independent Reviewer and API delivery gates | No real-model E01 replay or terminal Run mutation performed | Formal E01 delivery, real multi-Work model execution and capability acquisition remain UNKNOWN |

This readback corrects the previous stale 2,052/2,064 and legacy-failure statement. It records only the post-rebuild evidence and does not upgrade formal Lord completion.

### 9.19 2026-12-13 Stage 2 knowledge/asset reuse connection

| Area | Source / connection | Verification | Practical status | Formal acceptance |
| --- | --- | --- | --- | --- |
| B: capability discovery | 'server/control/skill-registry.js' adds 'asset-reuse-research'; existing Researcher selection admits only the existing read-only knowledge/public-source/verification tools | Control-plane and skill-procedure suite: 19/19 PASS | Connected to the existing selection path; no second catalog or orchestrator | Real-model capability qualification pending |
| B: candidate → canonical source | Existing 'knowledge.search' remains discovery-only; existing 'authority.github.read' retrieves fixed public repository/ref/path; existing 'source.verify' binds identity/version/literal source | 'server/tests/asset-reuse-runtime.test.cjs': 1/1 PASS; one discovery, one pinned source retrieval, one verification | Same Work resumes with registered evidence and fixed skills; no write/apply authority | Actual asset adaptation/use in code generation UNKNOWN |
| B/C boundary | Parent Work decides reuse/adaptation; Patch Engineer, Sandbox, independent Reviewer and delivery gates are unchanged | No mutation or new state owner in diff | Existing 2,063/2,063 source regression baseline retained; this change adds focused coverage | Formal E01, real model, target candidate, API delivery remain UNKNOWN |


### 2026-12-13 public implementation partial replacement update

The Stage 2 asset-reuse lane now accepts natural-language read-only public-asset discovery without inventing candidate paths: `server/chat/develop-lane.js` compacts only asset/knowledge/reuse requests to the existing semantic selector with `paths: []`; the immutable raw request, runtime-owned acceptance catalog, evidence receipts and downstream Work gates remain unchanged. Candidate generation remains path-bound and fail-closed. This is an implementation/connection improvement, not formal capability or product acceptance. Focused Docker regression is 72/72 PASS; real retrieval, pinned-source verification, downstream generation, Sandbox, independent review and API delivery remain UNKNOWN.


### 9.20 2026-12-13 Qwen-Agent provider-boundary partial replacement and discovery fallback

| Area | Source / connection | Verification | Practical status | Formal acceptance |
| --- | --- | --- | --- | --- |
| Native tool-call boundary | `server/adapters/native-tool-call-compat.js`, `command-model-gate.js`, `ai-core.js` | Native adapter/gate tests plus fixed Docker run | Qwen-Agent/OpenAI message conversion is reused without importing the SDK or creating a second loop | Pending real asset qualification |
| Empty internal discovery | `server/control/tool-loop.js:assetReuseFallbackRequests` | Empty-discovery regression; focused suite 77/77 PASS | Existing admitted `authority.search` is selected once after empty `knowledge.search`; repeated empty query is prevented | Pending real model evidence |
| Real evidence | `run_mxlnbzzl_0bdd99ff75` | Qwen3.8-4B native `knowledge.search` succeeded; result was empty and final Researcher state was `UNKNOWN/INSUFFICIENT_EVIDENCE` | Boundary works; no verified asset was found and no downstream code generation occurred | Not accepted as product completion |

Rejected: full Qwen-Agent, smolagents, Vercel AI SDK or LLGuidance adoption, because they would duplicate RunAuthority/Tool Loop/evidence ownership or add an unverified runtime dependency. Existing llama.cpp Schema/Grammar and prior Planner changes are retained but are not counted as the new public-asset adoption result.

### 9.21 2026-12-13 Individual-role English boundary

| Area | Source / connection | Verification | Practical status | Formal acceptance |
| --- | --- | --- | --- | --- |
| Specialist language scope | `server/control/invocation-compiler.js` shared personal specialist context | Existing command-module prompt regression: 82/82 PASS, including all six specialist roles and acquisition envelopes | Individual role instructions, work records, artifacts and evaluations are English; exact literals remain unchanged; no translation hop | Not a product capability or completion gate |
| Instruction-role boundary | Existing chat/command instruction entry remains separate and unchanged | No Japanese prompt or model route added to specialist execution | Japanese support is reserved for the instruction-role development phase; current work remains focused on specialist quality and latency | Instruction-role Japanese support remains a later scoped task |


### 9.22 2026-12-13 Code Scout initial-wire capacity correction

| Area | Source / connection | Verification | Practical status | Formal acceptance |
| --- | --- | --- | --- | --- |
| Initial evidence wire | server/workflow.js codeScoutEvidencePromptView uses existing Evidence Projection for machine-owned inventory and locator records; canonical receipts remain registered | Focused projection 4/4, Docker check PASS, full workspace regression 2070/2070 PASS with 1 intentional skip | Initial 10121 input admission was recorded; same-Run recovery reduced later prompts to 4006 and 4151 tokens. First-wire reduction awaits the next safe real specialist Run | Not accepted until a new fixed-source real run confirms reduced input, quality and total time |
| Protected Run | Existing RunAuthority/Work Item receipts retain seven page progress records and the final semantic failure | run_mxlp80yi_e8e3c94c03 ended BLOCKED on ROLE_FIELD_INVALID:unknowns; no replay or new UUID | Capacity and semantic-contract failures are separated; saved evidence is reusable | Formal individual capability acceptance remains pending |


### 9.23 2026-12-13 llama.cpp Grammar compatibility correction

| Area | Source / connection | Verification | Practical status | Formal acceptance |
| --- | --- | --- | --- | --- |
| Code Scout string contract | server/adapters/command-model-gate.js uses minLength/maxLength without pattern; role-output-validator remains semantic authority | Focused Docker command-model-gate suite 48/48 PASS; Docker npm run check PASS | Avoids the #30749 length-loss and #27580 shorthand hazards by not emitting a pattern, without changing evidence, recovery or RunAuthority | Actual llama-server Grammar conversion and real specialist quality remain pending |
| Runtime boundary | Existing llama.cpp JSON Schema/Grammar path is retained; no SDK, LLGuidance runtime or second validator was added | Container inspection found llama-server but no test-gbnf-validator; no auth bypass or inference probe was used | Non-inference source qualification only; actual provider Grammar result is UNKNOWN | Not accepted as formal capability or product completion |
| Regression state | Existing Docker full suite was attempted after the correction | Attempt was blocked by REPO_NOT_ALLOWLISTED and environment-gated Compose/DevLog failures; no clean full-regression PASS claimed | Failure is recorded separately from the focused grammar contract result | Formal acceptance remains pending |

The protected real Run was not interrupted, restarted or replayed. Next gate: fixed-source provider-side Grammar confirmation, then measured specialist quality/token/latency comparison; LLGuidance adoption remains deferred pending evidence of an unresolved llama.cpp compatibility gap.

### 9.24 2026-12-13 Code Scout initial Context budget projection

| Area | Source / connection | Verification | Practical status | Formal acceptance |
| --- | --- | --- | --- | --- |
| Initial selective Context | `server/workflow.js:codeScoutEvidenceBudgetedPromptView` reuses Code Scout Evidence Projection and the existing role runtime budget; all records remain bound and rereadable | Docker projection/budget 6/6 PASS; `npm run check` PASS | Conservative pre-packing shortens only projected excerpts, records metrics, and preserves all records on over-budget fallback | Actual provider-side input-token reduction, specialist quality and total-time improvement remain pending |
| Non-inference measurement | Existing `inputTokenShadow` remains optional, exact-envelope and non-blocking | Docker input-token-shadow 10/10 PASS; no protected Run replayed | Provider count is diagnostic only and cannot authorize or reject a Run | Pending fixed-source real specialist evidence |
| Review integration | DeepSeek①/Gemini② agreements are mapped to C2, C3, D1, D3, E1, E2, R2, R4, R6, R7, E06, E13 and E14 without a new architecture | Focused source and contract tests above | Pattern correction and initial budget projection are implementation progress, not product completion | Not accepted as formal Lord completion |


### 9.25 2026-12-13 Native Tool duplicate-representation correction

| Area | Source / connection | Verification | Practical status | Formal acceptance |
| --- | --- | --- | --- | --- |
| Provider boundary | `server/adapters/native-tool-call-compat.js` deduplicates semantically identical `tool_calls`/`function_call`/content-block representations before the existing count bound | Docker native Tool suite 6/6 PASS; distinct-call bound remains rejected | Corrects provider representation noise without widening tool authority or accepting malformed calls | New real fixed-source Researcher evidence pending |
| Saved real evidence | `run_mxlth4r3_12b2f2c9d1` and its durable execution failures | Three bounded same-condition recoveries ended `NATIVE_TOOL_CALL_COUNT_INVALID`; no candidate, apply or asset adoption | Terminal Run retained; no replay or source mutation of the closed Run | Not accepted as asset capability, E01 or product completion |
| Next gate | Existing API/RunAuthority with fixed Source/image, then `authority.github.read` and `source.verify` | Source-only regression complete; actual model proof not yet run after correction | One bounded new Researcher run only; downstream codegen remains blocked until verified asset evidence exists | Formal E01/R4/E06/C2 remains UNKNOWN |


### 9.26 2026-12-13 Same-Run asset fallback after output-limit recovery

| Area | Source / connection | Verification | Practical status | Formal acceptance |
| --- | --- | --- | --- | --- |
| Recovery connection | `server/workflow.js` reuses the returned Tool Loop continuation after a recovered empty `knowledge.search` and permits the existing deterministic `authority.search` fallback once | Docker syntax and asset/native focused suite 8/8 PASS | Prevents successful output-limit recovery from terminating before the already-defined fallback; no new state owner or replay | New real model proof pending |
| Real fixed-source run | `run_mxluw8we_55c35ed758` | Terminal `READ_ONLY_INSUFFICIENT_EVIDENCE`; native `knowledge.search` receipt `TRE_a7bf510492c42c2f44637420`, empty result, no mutation | Tool acquisition and durable evidence worked; no asset was found because fallback was not yet connected in that Run | Not accepted as asset capability, codegen, E01 or product completion |
| Next gate | Existing Researcher Tool Loop → `authority.search` → `authority.github.read` → `source.verify` | Requires one new bounded fixed-source run after this Source correction | Candidate reuse must be proven by actual evidence before code generation | C2/C3/D1/E1/E2/R4/R6/R7/E06/E13/E14 remain pending where applicable |


### 9.27 2026-12-13 Asset-reuse recovery Skill admission correction

| Area | Source / connection | Verification | Practical status | Formal acceptance |
| --- | --- | --- | --- | --- |
| Skill admission | `server/control/skill-registry.js` adds existing `authority.search` to `asset-reuse-research.allowed_tools`; role scope/risk/read-only policy unchanged | Docker control-plane + asset-reuse suite 16/16 PASS | Recovery fallback is no longer silently omitted when the runtime-fixed asset Skill is reused | New fixed-source real proof pending |
| Saved real evidence | `run_mxlwgvbm_92dab3225f` | Native `knowledge.search` receipt exists; no `authority.search` was admitted before this correction; terminal insufficient evidence | Root cause is the Skill admission contract, not model semantic failure; Run is preserved and not replayed | Not accepted as asset capability |
| Next gate | Existing Researcher Loop with fixed Source/image | One new bounded run must show `knowledge.search` plus `authority.search` receipts, then candidate-specific public read/verify | No new orchestrator, Tool, state owner, or authority bypass | C2/C3/D1/E1/E2/R4/R6/R7/E06/E13/E14 remain pending where applicable |


### 9.28 2026-12-13 Explicit fixed-source fallback real-run result

| Area | Source / connection | Verification | Practical status | Formal acceptance |
| --- | --- | --- | --- | --- |
| Explicit fixed source routing | server/control/tool-loop.js parses only an explicitly named full commit, repository and file path after prior discovery observations; routes to existing authority.github.read, then existing source.verify | Docker focused suite 22/22 PASS | No host download, new Tool, or authority bypass; original identity remains required | Source retrieval still pending |
| Final real Run | run_mxlxdcc4_eceb690436 | Terminal READ_ONLY_INSUFFICIENT_EVIDENCE; knowledge.search empty receipt preserved; four bounded TOOL_EXECUTION_ERROR records; no verified public-source receipt | Failure is isolated to the external Tool execution boundary; no asset adoption or mutation | Not accepted as asset capability or product completion |
| Next gate | Repair/qualify the existing external read-only Tool execution boundary, then resume from saved evidence without replaying successful discovery | No new UUID replay authorized until the boundary issue is corrected | Candidate-specific authority.github.read and source.verify remain required before code generation | C2/C3/D1/E1/E2/R4/R6/R7/E06/E13/E14 remain pending where applicable |


### 9.29 2026-12-13 Fixed-source locator false-positive correction

| Area | Source / connection | Verification | Practical status | Formal acceptance |
| --- | --- | --- | --- | --- |
| Locator extraction | server/control/tool-loop.js filters explicit fixed-source paths to file-like or crates paths; exact repo/ref and existing GitHub read admission remain required | Docker focused suite 22/22 PASS; syntax/diff clean | Removes the invalid commit/version locator without weakening 404/redaction handling | Not accepted as source retrieval or asset adoption |
| Saved external boundary evidence | run_mxlxdcc4_eceb690436 Stage source | authority.search NO_EVIDENCE_CANDIDATE; README redacted; lib.rs 404; no source.verify receipt | Correct failure states remain UNKNOWN/INSUFFICIENT_EVIDENCE; no bypass or host download | C2/C3/D1/E1/E2/R4/R6/R7/E06/E13/E14 remain pending |


### 9.30 2026-12-14 Current public-asset phase correction

| Area | Source / connection | Verification | Practical status | Formal acceptance |
| --- | --- | --- | --- | --- |
| Public-only asset discovery | server/control/skill-registry.js, server/control/skill-procedures.js, server/control/tool-loop.js | Docker public asset fixture and control-plane tests pass; no knowledge.search is used in the public lane | Dev KB and ModuleCatalog are excluded for this phase; authority.search is the first discovery boundary | Not accepted as asset capability until a real public candidate is source-verified |
| Fixed canonical retrieval | Existing authority.github.read -> source.verify path and explicit fixed-source fallback | Focused fixture passes identity, exact ref/path retrieval and verification | Read-only and evidence-bound; no host download or mutation authority | Actual external Tool result remains pending |
| Saved Run handling | Existing RunAuthority, receipts and recovery are preserved; closed Runs are not replayed | Existing recovery tests plus 27/27 focused suite | Output-limit recovery uses public search only; incomplete internal catalogs are not fallback inputs | No downstream codegen/Sandbox/review/API delivery claim |
| Scope boundary | General evidence-first-research may retain knowledge.search for non-asset evidence work | Contract selection tests pass | This correction is limited to the current public asset-reuse phase | C2/C3/D1/E1/E2/R4/R6/R7/E06/E13/E14 remain pending where applicable |

### 9.31 2026-12-16 MiMo standalone development entrypoint and public asset candidate handoff

| Area | Source / connection | Verification | Practical status | Formal acceptance |
| --- | --- | --- | --- | --- |
| MiMo single-AI entry | AI Core `codex/main/mimo-harness` commit `c4c56c1e1`, `scripts/run-mimo-development.sh`, existing `compose.mimo-harness.yml` and pinned `mimoagent` loop | Compose CLI help runs in Docker; Compose config and container readback bind the requested repo HEAD to read-only /source and an isolated candidate directory; fixed image passes 75/75 MiMo Harness/RepoMap/LSP/Capability tests, including non-generative MiMoCode recovery; fixed-image comparison records 503-free termination at 620.985s but LimitsExceeded with an empty candidate | MiMo can be invoked without Lord; Context overflow first uses the pinned MiMoCode local history rebuild before model-summary Compact; the existing skill_search/skill_load also exposes five fixed Superpowers Skill bodies on demand; candidate patch and receipt are written to the configured candidate directory; Node/Python remain container-only | Individual MiMo formal qualification still requires real practical completion and independent evidence |
| Public asset to candidate | DebugAI `server/workflow.js` `verifiedPublicAssetToolEvidence` projects only matching `authority.github.read` + `source.verify` receipts into the existing graph candidate packet | DebugAI Docker focused suite 39/39 and `npm run check` PASS | Verified public source is now available to Patch Engineer as data through the existing evidence IDs; no second loop/catalog/write authority | Real model downstream adaptation, Sandbox, independent review and delivery remain UNKNOWN |
| Boundary | AI Core owns model/harness/physical execution; DebugAI owns candidate, Sandbox, Reviewer, approval and delivery | Separate commits/worktrees and existing contracts preserved | No ownership inversion or full public-agent replacement | Lord-wide completion remains pending |


### 9.32 2026-12-16 MiMo public capability selection contract

| Area | Source / connection | Verification | Practical status | Formal acceptance |
| --- | --- | --- | --- | --- |
| MiMo capability visibility | AI Core local commit `e91e7348d` (`runtime/mimo_harness.py`) composes the pinned MiMoCode system template with the existing `skill_search`, `skill_load`, `repo_map`, and `lsp_lookup` metadata; Skill bodies remain revision-bound and on demand | Docker focused MiMo Harness/RepoMap/LSP/Capability suite `76/76 PASS`; existing AI Core Gate `107/107 PASS`; image prompt check confirms all four tool names visible and public Skill body not injected | Fixes the prior contract gap where registered public capabilities were absent from the model-visible system prompt. Native loop, isolation, archive, candidate-only and approval boundaries unchanged | Real-model selection, self-directed editing, practical completion and quality/time effect are still UNKNOWN; no prior Run or candidate was replayed | P1 MiMo individual qualification remains pending; P2-P6 and Lord formal completion unchanged |
| Publication boundary | Existing `codex/main/mimo-harness` branch retains `c4c56c1e1` and the new local SHA; push was not executed because the environment rejected the unverified remote egress | Local worktree commit and Docker evidence are preserved | No remote or runtime claim is made from the local commit | Remote readback and next fixed-identity model measurement remain required | UNKNOWN |

### 9.33 2026-12-16 MiMo capability-selection practical measurement

| Area | Source / connection | Verification | Practical status | Formal acceptance |
| --- | --- | --- | --- | --- |
| Fixed-identity real model run | AI Core local image `ai-core-mimo-harness:local` (image digest `sha256:0d6836a50c6e4fda6044edc353d7f926b04190d95abdb5939d10f81772ff75d2`), AI Core commit `e91e7348d`, source revision `12fc1bb6e76f359a0ac750f0569174caa85fe662` | Receipt `/tmp/mimo-capability-selection-20261216/receipt.json`: 16 model calls, 2 native compactions, 1 observation-paging recovery, 967.971s wall time, 173,231 input / 2,380 output tokens, `LimitsExceeded`, candidate 1,424 bytes; public tool catalogue and on-demand Skill catalogue were visible to the model | MiMo used native `bash`, `read`, and `write`; it produced a two-file isolated candidate through Checkpoints and final candidate output. No automatic retry or product-source mutation occurred | This is practical capability evidence, not formal product acceptance; candidate application, Sandbox, independent review, delivery and Lord-wide completion remain pending | UNKNOWN |
| Candidate verification boundary | Candidate patch was applied only to `/tmp/mimo-capability-selection-verify-m05bQQ`, a separate copy of the fixed source, and executed in Docker | `node --test server/mimo_practical/non-empty-string.test.cjs`: 5/5 PASS, 0 fail; owning DebugAI source and candidate approval state were unchanged | MiMo-generated code is independently executable and testable in an isolated container; this demonstrates candidate quality for one small task only | Does not establish all 14 MiMo abilities or formal E01/R2/E07 acceptance | UNKNOWN |
| Measurement interpretation | Existing receipt and Checkpoint evidence retained; no prior successful candidate was replayed | The candidate was not auto-promoted; `LimitsExceeded` and the absence of a full practical completion are preserved as failure/unfinished evidence | The new system-prompt capability visibility is effective enough to permit an actual candidate, while the 16-step/967.971s limit remains a material completion bottleneck for larger work | Next work must improve completion/step-budget efficiency using existing public recovery and budget mechanisms before claiming individual qualification | UNKNOWN |

### 9.34 2026-12-16 MiMo changed-image completion measurement

| Area | Source / connection | Verification | Practical status | Formal acceptance |
| --- | --- | --- | --- | --- |
| Changed-image practical run | AI Core commit `ef844d31c`, image `ai-core-mimo-harness:completion-fence` digest `sha256:e400af59a49d60bbf2dd69d585fde704bbc8a04c393a117a07f95602d3dde1e0`, source revision `12fc1bb6e76f359a0ac750f0569174caa85fe662` | Receipt `/tmp/mimo-capability-fence-20261216/receipt.json`: `Idle`, 16 model calls, 2 native compactions, 1,490.740s wall time, 172,955 input / 3,545 output tokens, candidate 1,638 bytes; adaptive step extension 12 to 16; `completion_fence_granted=false` | MiMo produced a candidate and reached the public loop normal Idle handoff. The final candidate was independently applied only to `/tmp/mimo-capability-fence-verify-*` and passed Docker Node test 4/4; no product Source mutation or approval occurred | This is a changed-image practical completion result for a small task. Idle success cannot be attributed specifically to the Fence because the Fence did not fire; the Fence remains covered by deterministic regression only. Larger-task quality, speed, and all 14 abilities remain unqualified | UNKNOWN |
| Comparison interpretation | Compared with the preceding capability-selection run on the prior local image: `LimitsExceeded`, 967.971s, 1,424-byte candidate; both runs used fixed source and 16K context | Receipts and isolated verification are retained separately; the changed-image run is not treated as a replay of a successful prior candidate | The new capability contract plus unchanged public loop can complete this small task, while the 16-call/24-minute wall time remains a material performance issue; no automatic candidate promotion is allowed | MiMo individual qualification, E01/R2/E07 and Lord acceptance remain pending | UNKNOWN |

### 9.35 2026-12-16 MiMo public wrap-up guidance

| Area | Source / connection | Verification | Practical status | Formal acceptance |
| --- | --- | --- | --- | --- |
| Public wrap-up connection | AI Core commit `f77baad99`, existing pinned `mimoagent` `DefaultAgent._maybe_nudge_wrap_up`, `wrap_up_hint=True`, fraction `0.9`, fixed context window passed through | Docker image `ai-core-mimo-harness:wrap-up` digest `sha256:d49b6a1939c6e4b2cc48a7f3c1662e60874835abed2e8bd1a7cb0248049c114c`; `tests.test_mimo_harness` 52/52 and all `test_mimo*.py` 77/77 PASS | Reuses the public context-pressure guidance without a second loop, candidate inspection, auto-promotion, or new state owner; receipt records `capability_profile.public_wrap_up` | Real quality, useful-work density, and wall-time effect are not yet measured; the prior Idle run used the preceding image without this setting | UNKNOWN |
| Scope and rollback | AI Core only; DebugAI product Source and live runtime unchanged | Existing completion fence, checkpoint, candidate, independent Docker verification and approval contracts remain intact | This is a reasoning-efficiency support change, not MiMo individual qualification or Lord completion | A changed-image practical run is required before claiming speed/completion benefit | UNKNOWN |


### 9.36 2026-12-16 MiMo stable-candidate completion guidance

| Area | Source / connection | Verification | Practical status | Formal acceptance |
| --- | --- | --- | --- | --- |
| Stable candidate signal | AI Core local commit `af49d826e` (`runtime/mimo_harness.py`) reuses non-mutating `candidate_checkpoints`; one nudge is emitted only after two consecutive non-empty checkpoints with the same patch hash, successful tools, and no failed tools | Docker image `ai-core-mimo-harness:stable-nudge-v2` digest `sha256:892dcd45a470128cf14acbaf0b7fa16e8bc8ed15b1a0b17f221dbcee5db7d5d0`; MiMo Harness `53/53 PASS`; related `test_mimo*.py` `78/78 PASS`; diff check PASS | The existing native loop receives one bounded completion-or-correction guidance turn; the event and hash are recorded in the existing adaptive receipt. No candidate promotion, apply, second loop, or new state owner is introduced | Changed-image practical effect on Idle completion, candidate quality, wall time, token use, and 0-byte prevention is not yet measured; no prior result is reclassified | UNKNOWN |
| Design and ownership | AI Core owns the model loop and inference policy; DebugAI/Lord retains candidate, Sandbox, independent review, approval and delivery ownership | Design delta recorded in `docs/MIMO_HARNESS_DESIGN.md`; only the three AI Core files were committed; remote publication/readback was not attempted after prior egress rejection | Reuses the public MiMoCode wrap-up and existing checkpoints instead of adding a no-progress manager or ledger | P1 MiMo individual qualification and Lord-wide completion remain pending | UNKNOWN |


### 9.37 2026-12-16 MiMo stable-nudge practical measurement

| Area | Source / connection | Verification | Practical status | Formal acceptance |
| --- | --- | --- | --- | --- |
| Distinct practical Run | AI Core `af49d826e`, image `ai-core-mimo-harness:stable-nudge-v2`, source `8d3aa55ad4a4b7faf32b772c212d8417e5af21f2` (`mimo-new-slug-20261216`) | Receipt `/tmp/mimo-stable-nudge-slug-20261216/receipt.json`: `Idle`, 8 model calls, 8 steps, 211.590s, 72,460 input / 1,397 output tokens, 0 compactions, candidate 336 bytes SHA `8ae5952785843a6b1c788cf040219c10e13d878bda3e72be951420e63d6f5c66` | MiMo inspected the source/test, corrected only the whitespace regex in `src/slug.cjs`, and reported `npm test` success. The stable-candidate nudge fired once after step 7; no step extension or implicit model retry occurred | Independent candidate copy `/tmp/mimo-stable-nudge-verify.2x9cPV/repo` passed Docker Node test `1/1`, with one-file diff; original fixture and product Source were not mutated | This is one practical self-directed completion result and validates the nudge receipt path. It does not prove causal speed gain, all 14 abilities, formal MiMo acceptance, or Lord completion | UNKNOWN |
| Adaptive evidence | Existing public `mimoagent` loop, MiMoCode Skills/catalogue, native tools, adaptive output budget and non-mutating checkpoints were used together | Receipt records one failure-driven budget change `640 -> 1280` at step 5 and stable hash at steps 6/7; TTFT/prefill/decode remain unavailable from the Gate contract | The result demonstrates a bounded public-component composition can produce a candidate and normal Idle completion on a distinct defect without candidate auto-apply | A fixed-vs-adaptive control comparison remains required before attributing quality or time improvement to any one component | UNKNOWN |

### 9.38 2026-12-18 mapping Current readback（§7 追補）

| Area | Source / connection | Verification | Practical status | Formal acceptance |
| --- | --- | --- | --- | --- |
| E08 failure evidence gap | `workflow.js` diagnosis-style `sandboxVerification.collect` → `deterministic_sandbox_check`; `runtime-packets.js` `reproduction_summary` / `evidence_refs` | Host `node --test` on pinned snapshot（fixture 不変）で boundary/public FAIL は観測済み。graph 自動 collect **なし** | Design (1)(2) records Phase A vs Phase B split and pre-candidate baseline collect wiring; **implementation pending approval** | E08 remains 未受入 |
| Orchestrator early stop | `e08-orchestrate.sh` + durable status poll | 2026-12-18T02:18:09Z `STOP: candidate never reached RESULT`; no docker restart/recovery | Separates terminal FAILED from `PERSONAL_GRAPH_REVIEW_CONTEXT_RECOVERY` (candidate RESULT prerequisite); **design step (4)** | UNKNOWN until next run |
| KB formal vs MiMo | Gserver `F:\G-ACE-KB` JSONL+projection; Contabo `gace-dev-kb` checkout | 720/80 on formal runtime per Gserver readback; MCP E2E **未検証** | Adapter design only after E08/原22; no new platform | 知識活用（Phase A 外）未接続 |

## 10. v1.5.1 の14能力と Phase A 正式合格（2026-12-17）

Master は引継ぎコメント 7739743733 の14項を v1.5.1 正本と確定した。名前付きリストは次のとおり。

要求理解、内部調査、技術判断、設計理解、実装計画、コード生成、Debug、テスト、品質改善、性能改善、自己検証、知識活用、推論効率、継続判断。

Phase A の小型ゲートが測定したのは5能力である。要求理解、Debug、コード生成、テスト、推論効率。測定上の合格は温度 0.4 が目標合格、採用温度 0.4。Master はこの測定をもって Phase A を正式合格とした。正式合格が接続するのは、測定した5能力である。残る9能力（内部調査、技術判断、設計理解、実装計画、品質改善、性能改善、自己検証、知識活用、継続判断）は Phase A の合格対象に入っていない。Phase B は未完了。推論関連ツールの追加実装は 24 run の結果を見てから判断する。

### 10.1 2026-12-18 Lord 原22 isolated subset（Contabo / debug-ai-mimo-import / Current 同期）

| 試験 | マッピング上の接点 | 実用状態（2026-12-18） | 正式受入 |
| --- | --- | --- | --- |
| R6 | C3,C4,E1,E2 / `patch-engineer-work-item-adapter.js` / `sandbox-patch-candidate.js` / M10 | MiMo harness のみ。Reviewer qualified PASS 等 **未達** | 未受入 |
| R7 | C4,E1,E2 / `local-reviewer-work-item-adapter.js` / M11 | `READ_ONLY_INSUFFICIENT_EVIDENCE` 終端。**再実行しない**（維持） | 未受入 |
| E07 | C3,C4 / same-run repair / M05,M09,M10 | s1/s2 Interrupted・600s・候補質オフライン確認。判定 **未達** | 未受入 |
| E08 | A1,C3,F2 / `workflow.js`+orchestrator / M05,M12,M13 | `run_mxsar0sn_c76251f9b0` candidate FAILED。再設計 **(1)(2) 確定** [#7828016025](https://github.com/seigo-gace/debug-ai/issues/41#issuecomment-7828016025)、**(3)(4)→実装** | 未受入 |
| E14 | A1,C3,E1,F2 / API+MCP 契約 / M02 | 契約 **7/7**、stdio MCP **1/1**。実務全体合格は **留保** | 未受入 |

原22全体の合格カウントは **1/22（E02）のまま**。上表は Phase B の **優先 isolated 5** の実行索引であり、新規正式受入ではない。
