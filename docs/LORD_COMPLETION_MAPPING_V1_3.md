# Lord — 統合完成マッピング v1.3 / LORD-ALL-MAPPING-20261212

**現行開発順序は [v1.6](./LORD_DEVELOPMENT_ORDER_V1_6.md)（2026-12-18 Master再確認）が優先する。** 本書は完成索引であり、旧役割分担の再現や速度測定を現行目的にしない。

## 0. 正本と適用範囲
製品Source基準 [d48b7fed1d0ed5192506cbaa8624c00c8ef7176b](https://github.com/seigo-gace/debug-ai/tree/d48b7fed1d0ed5192506cbaa8624c00c8ef7176b)。481 blob、tree truncated=false、f5032f1から4 commits/11 paths、CI5/5（48943057080,48943057101,48943057167,48943057153,48943057137）。[Current #41](https://github.com/seigo-gace/debug-ai/issues/41) は取得時f5032f1を指すためSourceと実行状態を混同しない。正式受入カウントは E02 限定のまま（0/4、0/7、0/16、1/22、0/7）。**2026-12-18 実行状態（Contabo / isolated harness）**は [#7827926935](https://github.com/seigo-gace/debug-ai/issues/41#issuecomment-7827926935)（原22 R6/E07/E08/E14・KB・orchestrator 終端）、**E08 再設計 (1)(2) 確定**は [#7828016025](https://github.com/seigo-gace/debug-ai/issues/41#issuecomment-7828016025)（実装前）。本 mapping 更新時の作業 tree HEAD は `d12ab52c08f428fa7c547acb5e76d3a7a626ec13`（製品基準 SHA とは別）。新規正式受入・正式 Runtime は未確認。製品仕様 [設計v1.3](LORD_DESIGN_V1_3.md)、受入 [計画v1.3](LORD_DEVELOPMENT_PLAN_V1_3.md)。**現行の開発順序・命令は [v1.6](./LORD_DEVELOPMENT_ORDER_V1_6.md)。** [#7645728612](https://github.com/seigo-gace/debug-ai/issues/41#issuecomment-7645728612) は**履歴命令**（現行ではない）。**E08 再設計・recovery は第1段階（MiMo 最大性能化）の作業ではない。**旧 [Cursor mapping](LORD_CURSOR_MAPPING_V1_3.md) は既存接点と履歴。以下は完成のための索引で新規機能ID、管理台帳、工程、試験ではない。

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

**Phase A 5/14 正式合格は第1段階完了証拠ではない**（[v1.6](./LORD_DEVELOPMENT_ORDER_V1_6.md)）。**混合エビデンス**：原本 `PHASE_A_36_DONE`（36 run・Q4_K_M・last-item/slug/percentage）は既存基礎測定で**再測定禁止**。**要求理解・推論効率**は第1段階でも再利用する証拠；**Debug・コード生成・テスト**は第2段階；**残り9能力**（内部調査・技術判断・設計理解・実装計画・品質改善・性能改善・自己検証・知識活用・継続判断）は**第2段階以降**の対象であり、第1段階完了のチェックリスト項目ではない（Phase A 正式合格外）。第1段階は未完了。残ギャップ正本：**`/home/admin1/mimo-phase-b-20261217/bench/stage1_remaining_gap_inventory.json`**（§10.2.5）。**`thinking_tokens` usage に ABSENT**（usage/timings は **PRESENT**；件数推定禁止）・**反証/与件済み自己修正 NOT_EVIDENCED**（closed set なし）・**複数条件の整合 PARTIAL 上限**（T26 は **no-flip 両件**）・**公開接続 UNMEASURED**（template / sampling / cache 等）；**`--reasoning-format deepseek`** は dir **`154746Z`** で **confounded**（§10.2.6）。clean verbatim Q 比較 **`155330Z` 16/16** は記録済み・**NOT ADOPTED**。CLI **`--reasoning-budget 32`** は **15/16 NOT ADOPTED**。**checkpoint/compaction/continuation** は **`013700Z` 比較済み**（§10.2.7）だが実用接続は未完成。履歴 speed **`042253Z` PSI/swap/RSS UNKNOWN**（**速度再測定禁止**）。**S1-2/S1-5/Q4_0 採点済み**；**Q4_K_M 採用維持**；S1-5 CoT/PS/PS+ **全 NOT ADOPTED**。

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

## 10.2 Stage 1 current mapping（2026-12-19 03:20 JST Lead 更新）

**段階状態**：Master 03:00 の最小証明により、第1段階は**区切り**。完成条件は「3系列が実 live で1件ずつ動いたこと」。精度・速度・思考効率・資源効率の本格測定は第2段階へ回す。4点最大化の旧完了条件は本区切りでは使わない。第3〜第4段階は未着手。**E08 / R6 / R7 / 原22 isolated subset は第1段階の目的ではない**（§10.1・§7 の Lord 製品受入・復帰証拠。MiMo 最大性能化の4点完了条件に含めない）。

第1段階の目的は [v1.6](./LORD_DEVELOPMENT_ORDER_V1_6.md) のとおり **MiMo の精度・速度・思考効率・資源効率**の4点最大化（速度のみでは完了しない）。以下は **目的 → 証拠 → 残ギャップ** の Master 確認用索引。採点は決定論 oracle / 既存 public ツールに限定し、MiMo 自己採点は使わない。

| 第1段階目的 | 再利用証拠（再測定禁止 unless 候補設定変更） | 残ギャップ |
| --- | --- | --- |
| **精度（MiMo Q4_K_M）** | Phase A 36 — §10 混合エビデンスのとおり再測定禁止。Appendix **16 items**（gold lock baseline `20261218T150628Z`）。**S1-2 direct** **16/16**・**S1-5**（CoT/PS/PS+）・**Q4_0 appendix direct** **14/16**（`bench/results/20261218T153516Z/`）— いずれも **VERIFIED**・**再測定禁止**（§10.2.2–10.2.4）。**採用**：**Q4_K_M 維持**（Q4_0 は **16→14** 精度低下；速度のみは採用根拠にしない）。prereg **`stage1_s1_2_s1_5_preregistration.json`** | **複数条件の整合**：**PARTIAL 上限**。**反証**・**与件済み自己修正**：**NOT_EVIDENCED**。推論支援 **全 NOT ADOPTED**。**Q5_K_M ABSENT**。**IQ4_XS** は present だが本 Stage 1 では未使用 |
| **速度** | Phase B `bench/results/` の **success**  dir（実装計画索引）：`20261218T042253Z`、`20261218T060459Z`、`20261218T101403Z`、`20261218T104356Z`、`20261218T105835Z`、`20261218T111126Z`（親 quota・共存 cpuset・quant/image は各 dir 記録が正本） | 条件付き観測の恒久最適主張はしない。S1-5 **elapsed は新規速度証拠にしない**。候補設定変更時のみ再測定可 |
| **思考効率** | Gap 索引＋**`154746Z`** confounded（§10.2.6）。clean **`155330Z`** 16/16 **NOT ADOPTED**。CLI budget 32 **15/16 NOT ADOPTED**。budget 32 の不採用は動的思考予算全体の不採用根拠にしない。local compaction **`011800Z`** 7715→763 保全。**`013700Z`** 無圧縮継続 **6/6**。修正後 native 再確認 **`165737Z`**：意味保持 PASS、独立 gold **6/6**、制約 PASS。ただし tokens 3128→3223、要約 2048 切断、総時間は compact 費用込み。**thinking_tokens ABSENT**。A skip-when-fits は無圧縮 6/6 と同一メッセージ。B planner は locked 16 で low1/medium9/high6、予算 128/320/512。C 監査修正後、保存 S1-2 正解 16 件は未フラグ | 実用 Checkpoint/Compaction/Continuation は未完成。無圧縮 6/6 が現行の正答基準。B disposable 接続は **CONNECTED_NOT_MEASURED**。mixed-set 既定は 16 問を CLI 512 に潰す。argv は Stage 1 固定条件未充足。C は T17e1/T18e2/T22e1 制約未抽出。反証・自己修正は **NOT_EVIDENCED** |
| **資源効率** | 使い捨て run：**`150628Z`**・**`151836Z`**・**`153516Z`** で RAM/PSI/swap/RSS（＋docker inspect 等）**記録済み**（§10.2.5）。Phase B speed success dir と `ledger.tsv` の threads/cpuset/Context/KV 索引 | **`151836Z`** に **`resources_after_teardown.txt` なし**（`after_completions` のみ）。履歴 **`20261218T042253Z`** の当時 PSI/swap/RSS **UNKNOWN** — **速度 suite 再測定禁止** |

### 10.2.1 名称付き第1段階軸（精度まわり）

| 軸 | 採点根拠 | 状態（Lead 再読確認） |
| --- | --- | --- |
| 複数条件の整合 | gold lock 16 件＋S1-2/Q4_0 採点；`stage1_remaining_gap_inventory.json` | **PARTIAL 上限**（S1-2 **16/16** でも）。**T26 e1/e2 は no-flip 両件**（flip 追跡は未 exercize） |
| 反証 | 本 appendix closed set に反証プロトコル項目なし | **NOT_EVIDENCED** |
| 与件済み自己修正 | 単回推論のみ；修正-on-error 与件なし | **NOT_EVIDENCED** |
| 回答切断（success-side cutoff） | S1-2 dir **`bench/results/20261218T150628Z/`** の 16 応答 | **当 Run では切断系失敗なし**（`finish_reason` 全 **stop**；length cutoff **0**；empty content **0**；`</think>` leak **0**）。`reasoning_content` **11/16**（欠落：T17 e2・T18 e1・T20 e2・T22 e1・T26 e2）— thinking token 効率軸は S1-3/S1-5 側の残ギャップと併記 |

### 10.2.2 S1-2 計測状態

| 項目 | 値 |
| --- | --- |
| Gold lock | `/home/admin1/mimo-phase-b-20261217/bench/stage1_published_appendix_gold_lock.json`（16 items；`measurement_performed=true`；`s1_2_direct_baseline_results_dir`=`…/20261218T150628Z`） |
| Preregistration | `/home/admin1/mimo-phase-b-20261217/bench/stage1_s1_2_s1_5_preregistration.json`（S1-2/S1-5 手法・抽出・正規化ロック） |
| Phase A / Phase B / S1-2 / S1-5 / Q4_0 dir 再測定 | **禁止**（**`150628Z`**・**`151836Z`**・**`153516Z`** 確定証拠）。**`20261218T154746Z`**（confounded deepseek 試行）も **当 dir 再測定禁止** — clean 比較は**別 run 設計** |
| S1-2 結果 dir | `/home/admin1/mimo-phase-b-20261217/bench/results/20261218T150628Z/` |
| S1-2 検証（Lead 再読） | 独立 gold **16/16**；`finish_reason` 全 **stop**；length cutoff **0**；empty content **0**；`</think>` leak **0**；`reasoning_content` **11/16**（欠落 5 件は上表） |
| 実行条件 | prereg に加え **`-fa` on `-ub 512`**；使い捨て容器 **撤去済み**；**本番未変更**；**request payload ファイルは当 dir に未保存** |
| プロンプト形式（証拠） | **verbatim Q 送信** — Q4_0 `153516Z` と **prompt_tokens 16/16 一致**（`154746Z` の `Q:\\nA:` は **+5/+4** で非一致） |
| S1-2 全体 | **VERIFIED_COMPLETE**（direct Q・16 件；再測定禁止） |
| 推論支援接続準備 | `/home/admin1/mimo-phase-b-20261217/bench/stage1_inference_support_connection_prep.json`（公開技法×既存実装×使い捨て b13409 可否；S1-5 テンプレは `bench/s1_5_payload_templates/`） |
| 独立レビュー（本時点以降） | Master：**Opus quota 枯渇**のため追加 Opus レビューなし。外部統合レビュー以降の独立確認は **Lead による原本再読**に限定 |

### 10.2.3 S1-5 計測状態（Lead 再読検証済み）

| 項目 | 値 |
| --- | --- |
| S1-5 全体 | **VERIFIED_COMPLETE**（計測として完了；**当 dir 再測定禁止**） |
| 結果 dir | `/home/admin1/mimo-phase-b-20261217/bench/results/20261218T151836Z/` |
| 画像 | `ghcr.io/ggml-org/llama.cpp:server-b13409` digest **`sha256:bb30a85b…`** |
| モデル・実行 | **Q4_K_M**；cpuset **0-7**；**t6**；ctx **16384**；KV **q8_0**；**`-fa` on**；**`-ub 512`**；bind **`127.0.0.1:18421`** |
| サンプリング（保存 step1 payload） | **temperature 0.4** / **seed 1** / **max_tokens 1024**（全保存 step1 で一致） |
| プロンプト | **`Q: {verbatim_q}. A: {trigger}`**；**payload ファイル保存済み** |
| Direct | S1-2 **`20261218T150628Z`** **16/16** を **再利用**（再実行なし） |
| 容器・本番 | 使い捨て容器 **撤去済み**；本番 **`ai-mimo9b` 未変更**（cpuset **0-4** のまま） |
| 独立 gold（Lead） | **zero_shot_cot** **16/16** — vs direct **効果未確認** — **NOT ADOPTED** |
| | **zero_shot_ps** **15/16** — FAIL **`arxiv2305.04091v3:A1.T18:e1`** 抽出 **180**（gold **540**）— **accuracy_regression** — **NOT ADOPTED** |
| | **zero_shot_ps_plus** **15/16** — FAIL **`arxiv2305.04091v3:A1.T25:e2`** 最終 **yok**（gold **yoka**）— **accuracy_regression** — **NOT ADOPTED** |
| 応答品質（3 手法共通） | `finish_reason` **length 0**；empty content **0**；`</think>` leak **0** |
| `reasoning_content`（step1） | CoT **7/16**；PS **2/16**；PS+ **0/16**（S1-2 direct **11/16**） |
| `thinking_tokens` | usage に **依然 absent** |
| PS+ step2 | **number/percentage 10 件のみ**実行；T20 トリガーは論文 typo **「make and device a complete plan」** を維持 |
| 速度 | **elapsed は新規 Stage 1 速度証拠にしない** |

### 10.2.4 Q4_0 appendix direct 精度（Lead 再読検証済み）

| 項目 | 値 |
| --- | --- |
| 全体 | **VERIFIED_COMPLETE**（appendix 16 件・verbatim Q only direct；**当 dir 再測定禁止**） |
| 結果 dir | `/home/admin1/mimo-phase-b-20261217/bench/results/20261218T153516Z/` |
| 画像 | **b13409** digest **`sha256:bb30a85b…`** |
| モデル | **`/models/quants/MiMo-V2.6-Distill-Qwen-9B-Q4_0.gguf`** |
| 実行 | cpuset **0-7**；**t6**；ctx **16384**；KV **q8_0**；**`-fa` on**；**`-ub 512`**；bind **`127.0.0.1:18422`** |
| サンプリング（保存 payload 16 件） | **temperature 0.4** / **seed 1** / **max_tokens 1024** / **verbatim Q only**；**payload 保存済み** |
| Baseline | S1-2 **Q4_K_M** **`20261218T150628Z`** **16/16** **再利用**（再実行なし） |
| 容器・本番 | 使い捨て容器 **撤去済み**；**`ai-mimo9b` 未変更**（cpuset **0-4**） |
| Lead 独立 gold | **14/16** — FAIL **`A1.T25:e1`** content **`L M A E`**（first letters；gold **olah**）— FAIL **`A1.T25:e2`** content `J + S + M + W = JSMW`（first letters；gold **yoka**）— 他 **14 PASS** |
| 応答品質 | `finish_reason` **length 0**；empty **0**；`</think>` leak **0** |
| `reasoning_content` | **9/16**（S1-2 Q4_K_M direct **11/16**） |
| `thinking_tokens` | usage に **依然 absent** |
| 他量子化 | **Q5_K_M ABSENT**（未測定・未ダウンロード）。**IQ4_XS present** だが **未使用** |
| 採用判定 | **Q4_K_M 維持**（Q4_0 accuracy **16→14**）。**速度のみは採用理由にしない** |

### 10.2.5 Stage 1 残ギャップ索引（Lead 検証）

正本：**`/home/admin1/mimo-phase-b-20261217/bench/stage1_remaining_gap_inventory.json`**（`utc_written=20261218T154500Z`）。**`stage1_complete=false`**。

| 領域 | 状態（FACT） |
| --- | --- |
| `thinking_tokens` | S1-2/S1-5/Q4_0 の **usage に ABSENT**；usage・timings は **PRESENT**。**件数推定禁止** |
| `reasoning_content` | S1-2 **11/16**；Q4_0 **9/16**；S1-5 step1 CoT **7/16**・PS **2/16**・PS+ **0/16**（全体 **9/58** は per-method 比率と**非比較**） |
| 切断系 | 上記 run 群で length/empty/`</think>` leak **0** |
| 反証 | **NOT_EVIDENCED** — 閉じた given-input＋独立 gold **なし**（与件 invent 禁止） |
| 与件済み自己修正 | **NOT_EVIDENCED** — revise-on-error 与件 **なし** |
| 複数条件の整合 | **PARTIAL 上限**；**T26 e1/e2 とも no-flip**（flip 追跡軸は未 exercize） |
| 資源 | S1-2/S1-5/Q4_0 run で RAM/PSI/swap/RSS **取得済み**；S1-5 **teardown 後ファイルなし**；**`042253Z` speed** の PSI/swap/RSS **UNKNOWN**（**再測定禁止**） |
| 動的予算 | per-request `reasoning_budget` は HTTP 200 でも **未適用**。CLI **`--reasoning-budget 32`** は適用確認済みだが **15/16 NOT ADOPTED** |
| 未測定接続 | chat template / sampling / cache sweep の一部 **UNMEASURED**。**reasoning-format**：**`154746Z`** confounded **NOT ADOPTED**。clean **`155330Z`** 16/16 **NOT ADOPTED** |
| 長思考支援 | **checkpoint / compaction / continuation** — **`013700Z` 比較済み**、修正後 native **`165737Z`** は 6/6 だが効率未達。実用接続は未完成（§10.2.7）。開発装備のみに降格しない |
| 採用 | **Q4_K_M 維持**；S1-5 全手法 **NOT ADOPTED** |

### 10.2.6 Q4_K_M reasoning-format 試行（Lead 再読・confounded）

| 項目 | 値 |
| --- | --- |
| 結果 dir | `/home/admin1/mimo-phase-b-20261217/bench/results/20261218T154746Z/` |
| 状態 | **記録済み・confounded** — **当 dir 再測定禁止**；**NOT ADOPTED**（S1-2 置換不可） |
| 容器 | 使い捨て **Q4_K_M server 起動済み**（dir 内 `measurement_note` の **`second_9b_started=false` は誤り**）；撤去済み・**`ai-mimo9b` 未変更** |
| CLI | inspect に **`--reasoning-format deepseek`**。help 値：**none / deepseek / deepseek-legacy / default（auto）** |
| サンプリング | payload **16 件保存**；**0.4 / seed 1 / max_tokens 1024** |
| プロンプト（FACT） | **verbatim Q only ではない** — 全 16 件 **`Q: {verbatim_q}\nA:`**（S1-2 との **二重差分**） |
| prompt_tokens 差分 | vs S1-2：**15/16 で +5**、**T20 e2 +4**。S1-2 と Q4_0 **`153516Z`** は **16/16 一致** → S1-2 送信形式は **verbatim Q** が強い証拠 |
| Lead gold | **14/16** — FAIL **T25 e1** 末尾 **`ohlа`≠`olah`**（文字列誤結合）— FAIL **T25 e2** **`Jckyocrrkwd`≠`yoka`** — 他 **14 PASS**（例：T22 e2 **`6` PASS**） |
| 応答品質 | length/empty/leak **0**；**reasoning_content 12/16**（S1-2 **11/16**） |
| 解釈 | **`--reasoning-format deepseek` と wrapper 変更が同時** — **16→14 を clean reasoning-format accuracy regression と扱わない**。**verbatim Q ＋ deepseek only** の比較は **Stage 1 で未了** |
| 採用 | **Q4_K_M 維持** |

**Master 向け一行**：S1-2 16/16 は上限であり完了証拠ではない。修正後 native **`165737Z`** は 6/6 だが効率で無圧縮に劣り、**Stage 1 complete と宣言しない**。budget 32 不採用は動的予算全体の否定ではない。

### 10.2.7 Stage 1 長思考支援（2026-12-19 Lead 原本再読）

| 項目 | 状態 |
| --- | --- |
| 段階 | **第1段階未完成**。第2段階未開始。本番 `ai-mimo9b` healthy / cpuset 0-4 未変更 |
| 保全 | `011800Z` local compaction **7715→763**、継続文重複修正、元 5 試験。glue sha `fffa347d…`。usable=false / `tool_call_only`。原因は compaction 単独と断定しない |
| 5 試験 hash | 旧 lock は 7 試験時点。現行 5 試験ファイルへ戻したため不一致。旧 lock は上書きせず調査ファイルを分離 |
| 意味保持 | 保存済み S1-2 回答を再利用。gold は採点側のみ。構造 handoff `013400Z` で未解決逐語 Q 6/6・確定回答 10/10 |
| 比較 `013700Z` | 無圧縮 **6/6**。local 4096 **3/6**・tokens 3094→3260。native 旧接続 **0/6**（先頭 user が vault、metadata 残存、要約 2048 切断）。local 1170 **4/6 非採用** |
| native 構造修正 | 先頭 user を保護対象へ変更し metadata 除去。Lead fake compact 受理後、限定再確認 `165737Z` を実施 |
| native 再確認 `165737Z` | Lead 原本再採点：**6/6**、意味保持 PASS、制約 PASS。要約は 2048 で切断し「14 件解決」と誤記。正答は original issue anchor が未解決 Q を保持したため。tokens 増加、chars 7538→7742。総時間 519.95s（compact 402.93s）。無圧縮 `013700Z` 6/6・3125 tokens・248s より効率は劣る。**完成扱いしない**。当 dir 再測定禁止 |
| 再測定禁止 | `013700Z` A/B/D、失敗した旧 native C、`165737Z`、repair prompt、budget 32、clean reasoning-format、B live `172628Z`/`172726Z` |
| A 実用経路 | skip-when-fits 既定。checkpoint 常時保存。無圧縮 6/6 基準を再利用。compact 経路の効率は未達。完成扱いしない |
| llama.cpp 版 | Stage 1 disposable は **b13409 / e2dd959de**。本番 `ai-mimo9b` は **b11151 / bd4f514db**。本番未変更 |
| B 予算制御 | Lead 再確認: 循環 import 解消。遅延 Composer 申告の 49 試験を Lead 再実行し **49/49 PASS**。dry-run は CLI `--reasoning-budget` 省略、`reasoning_budget_tokens` 1024/128、digest pin、cpuset 0-7、`127.0.0.1:18710:8080`、`-a bench --host 0.0.0.0 --port 8080`。未認可 execute は拒否。fake 実行は 1024/128 を POST。`claimed_applied=false`。**CONNECTED_NOT_MEASURED**。ライブ未実施 |
| C HTTP adapter | Lead 再確認: 試験 36/36。既定 `127.0.0.1:18420`、timeout 7200s。8080 拒否。fake 改稿は `(B)$97`→`(D)$97`。ライブ POST なし。**CONNECTED_NOT_MEASURED**。反証・自己修正 **NOT_EVIDENCED** |
| C skip | Lead 再確認: 試験 42/42。`(D) $97` は generate 1 回で self-check 省略。`(B) $97` は generate 3 回で改稿。省略条件は決定論 issue 0 のみ。NO_CONTRADICTION は省略時に評価されない。S1-2 保存回答は 16/16 省略対象。誤答 `The answer is (B) 27/AB` と T25e2 `yo ka` は決定論 0 のまま省略されうる。決定論 0 のみでは不足。単純回答限定でも T25e2 誤答は残る。自信だけを終了根拠にしない。反証・自己修正 **NOT_EVIDENCED** |
| C ライセンス | Superpowers MIT、Self-Refine Apache-2.0、CoVe 論文実在を採用根拠として維持。LangChain CoVe は license なしで枠組み不採用 |
| B+C live `174213Z` | Lead 原本再採点: T17e1 gold D PASS。決定論 0。`self_check_skipped=true`、generate 1。POST は `reasoning_budget_tokens=1024`、CLI 省略。`finish_reason=stop`、`completion_tokens=107`。原本 `message` キーは `role`/`content` のみ。`reasoning_content` は **フィールド不在**であり空文字ではない。Source 定義でも両キー欠落時だけ present=False。S1-2 同問はキーあり・514 chars / 430 tokens。S1-2 16問は present 11 / absent 5 / empty 0。514→0 は強いシグナル。原因は **UNKNOWN**。予算適用は **未証明**。当 dir 再測定禁止 |
| 予算意味 b13409 | 使用中 e2dd959de Source: `--reasoning-budget` / `reasoning_budget_tokens` は **-1 無制限、0 即終了、N>0 は思考トークン最大予算**。予算枯渇時に終了タグを強制する。1024 は思考 0 への抑制設定ではない。T17e1 の thinking フィールド不在は **想定外**。予算値を 1024 から下げる根拠にはしない。Issue 41 に記録 |
| C skip 再設計 | Master 03:00: 省略は決定論 0 かつ thinking 実施。thinking 不在は fail-closed で省略しない。完璧な条件設計は第2段階 |
| B+C live `174213Z` | T17e1 を「1024 送信と省略分岐が実 live で動いた1例」として受理。thinking は ABSENT。予算挙動確認は後続 |
| B+C live `180437Z` | T19e1 gold 40 PASS。thinking ABSENT。skip せず generate 2。当 dir 再測定禁止 |
| B+C live `180823Z` | Lead 原本再採点: T17e2。初回は選択肢なしの不十分回答。決定論 `multiple_choice_letter_missing`。skip せず generate **3**。改稿後 `(A) AB/2700`、gold A PASS。3 POST とも 1024 送信、reasoning_content フィールド不在。当 dir 再測定禁止 |
| Track A | 既存の情報保持改善は構造として維持。実推論測定は第2段階 |
| 3系列 | 共通制御点は `reasoning_budget_tokens=1024`。A `165737Z`、B `174213Z`、C `180823Z` が各1件 live |
| 現行作業 | 第1段階は最小証明で区切り。第2段階 live `000242Z` は Tool 使用と関数名回答まで到達。`read_budgeted` は登録箇所を特定していない。実装・Debug・検証の完遂証拠は無い。完成宣言はしない。本番未反映 |
| GitHub | Stage 1 区切りと Stage 2 現行を Issue 41 に記録する |
| 第2段階へ回す | 予算適用の本確認。thinking 実施時の省略 live。`(B) 27/AB` / `yo ka` の完全な省略条件。4点の本格測定。最適構成の本番反映 |
| Stage 2 装備在庫 | Lead 再実行: 既存 Tool 5/5 と vendored Skill 6/6 は PRESENT。在庫のみ。`stage2_complete false` |
| Stage 2 ローカル接続 | Lead 再実行 `python3 -m runtime.mimo_stage2_local_connection`: `connection_ok true`。`systematic-debugging` 検索/読込 9512 chars、page 8000。`repo_map` file_count 449 / edge_count 452。`read_budgeted` は harness 本文を truncated で返す。`lsp_lookup` は host で `LSP_ADAPTER_UNAVAILABLE`。`mimo_invoked_tools false`。live 9B なし。これはローカル接続であり Stage 2 完成ではない |
| Stage 2 tool runner dry-run | Lead 再実行: dirty 44 / HEAD `87e0bb52`。計画 snapshot `/tmp/ai-core-mimo-harness-stage2-clean` は未作成。harness URL は disposable Gate 18425、llama 18424。native 応答は `input_tokens` のみ。live_execution_blocked true。未認可 execute 拒否。Stage 2 未完了 |
| Stage 2 snapshot/proxy | Composer 実装後、Lead 再確認: disposable Gate offline self-check PASS。proxy 未起動。`/tmp/ai-core-mimo-harness-stage2-clean` は存在するが `.git` なし。`git init` は hook 拒否 `PERSISTENT_CHECKOUT_OUTSIDE_PARENT`。dry-run は `SNAPSHOT_GIT_REPO_NOT_INITIALIZED`。live 9B なし |
| 無断 HEAD 移動 | Composer の snapshot 試行が元 worktree の `.git` を共有し、`/tmp/ai-core-mimo-harness` HEAD が `87e0bb52` から `a53a4dee` へ移動。commit 296 files。reset は未実施。承認なしに戻さない |
| Stage 2 nested clean source | Lead 再確認: nested `/home/admin1/projects/ai-core/.worktrees/mimo-stage2-clean-20261219` branch `stage2-clean-20261219` HEAD `19d188941` porcelain 0。host dry-run の planned live source は nested。CREATED_NEW_TOP_LEVEL_SIBLING=NO。host 上の clean は受理。live 未許可 |
| Stage 2 container git | Lead 再確認: source のみ mount は exit 128。git common dir 同一 path mount で nested HEAD `76975745` と porcelain 0。compose override 結合後も同一 mount と safe.directory を確認。host/container git は受理 |
| Stage 2 disposable Gate | Lead 再確認: offline self-check PASS。llama なしで `--serve` し `/health` 200 を確認後停止。18425 解放。live orchestrator は 18424 健全性後に Gate 起動、teardown で停止する計画。live 9B は未実施 |
| Stage 2 live 経路 | Lead 再確認: nested HEAD `9385fe786` porcelain 0。未認可 dry-run は blocked、未認可 execute は exit 1 で実理由を返す。認可 dry-run は blockers 空、`live_execution_blocked false`、docker/gate/9B なし。Stage 2 未完了 |
| Stage 2 live `183637Z` | Lead 原本再読: llama 18424 / Gate 18425 は起動後 teardown。wrapper returncode 2。`mimo_invoked_tools false`。candidate `receipt.json` なし。runner は wrapper stdout を保存していない。当 dir 再測定禁止。Stage 2 未完了 |
| Stage 2 live 失敗原因 | Lead 再現: 9B なしの同一 harness で `MIMO_CANDIDATE_COLLECTION_FAILED`。`/workspace` へ copy した gitfile は RO の worktree gitdir を指す。`safe.directory=/workspace` でも `git add --intent-to-add` は `index.lock` が Read-only で失敗。live source は実 `.git` ディレクトリを持つ独立 clone が必要 |
| Stage 2 standalone source | Lead 再確認: `/home/admin1/projects/ai-core/.worktrees/mimo-stage2-standalone-20261219` は `.git` 実ディレクトリ、HEAD `609cce9d`、porcelain 0。container 内 copytree 後の `git add --intent-to-add` は成功。dry-run の live source は standalone。無断 harness HEAD は `a53a4dee` のまま |
| Stage 2 no-9B collection | Lead 再現: standalone source で harness を起動し、`receipt.json` と `candidate.patch` が生成された。`MIMO_CANDIDATE_COLLECTION_FAILED` は再発していない。失敗は Gate 未起動による preflight `URLError`。9B なし |
| Stage 2 receipt 権限 | Lead 確認: container は root で動き、`receipt.json` は `0600 root`。host の runner は読めない。このまま live すると Tool 使用を原本から判定できない |
| Stage 2 receipt 読取 | Lead 再確認: standalone HEAD `fce4ce79` porcelain 0 のあと、9B なし harness が新 dir `stage2_receipt_recheck_20261218T185100Z` に `receipt.json` を再書き込み。mode `0644 root`。admin1 が JSON を読め、runner collection も成功。失敗は Gate 未起動の `ModelQueryError` / `MIMO_PREFLIGHT_UNAVAILABLE`。`183637Z` は再測定していない |
| Stage 2 standalone clean | Lead 確認: standalone `.git` 実ディレクトリ、HEAD `fce4ce79974d1783aab5bbeb8d17826564208080`、porcelain 0。commit は Stage 2 の 2 files のみ。dry-run の live source は standalone、clean true。blockers は未認可と Lead 受理待ちのみ。元 harness HEAD は無断 `a53a4dee` のまま |
| Stage 2 live `185138Z` | Lead 原本再判定: llama 18424 / Gate 18425 起動後 teardown。receipt は `0644 root` で読めた。wrapper returncode 1。status `ModelQueryError`。steps 0、model_calls 0。HTTP 422 `MIMO_HARNESS_PREFLIGHT_INVALID`。messages に assistant tool_calls なし。`mimo_invoked_tools false`。当 dir 再測定禁止。Stage 2 未完了 |
| Stage 2 preflight 422 | Lead Source 確認: 実行 image の `preflight_budget` は `setdefault(\"stream\", False)`。既定 stream true を上書きしない。disposable Gate と本番 Gate は preflight の stream が False でないと 422。生成 stream 既定は維持し、preflight だけ False を強制する |
| Stage 2 preflight 修正 | Lead 再確認: host/standalone harness は `payload[\"stream\"] = False`。compose は `/tmp/.../runtime/mimo_harness.py` を `/app/runtime/mimo_harness.py` へ ro mount。container 内実ファイルも force false。standalone HEAD `2784d518` porcelain 0。Gate は stream true で 422。診断 Gate の残留は Lead が停止。live 未実施 |
| Stage 2 live `185511Z` | Lead 原本再判定: llama/Gate 起動後 teardown。wrapper returncode 1。stdout 空。candidate `receipt.json` なし。mounted harness が import で即死。`mimo_invoked_tools false`。当 dir 再測定禁止。Stage 2 未完了 |
| Stage 2 harness mount 不整合 | Lead 再現: dirty host `mimo_harness.py` を pinned image に mount すると、image 側 `mimo_public_inference.py` に無い `build_stage1_inference_support_wire` を import して `--help` が失敗。unmounted image `--help` は成功。mount 対象は image 由来の preflight 修正ファイルに限る |
| Stage 2 image 互換 mount | Lead 再確認: `mimo_harness.stage2-preflight.py` は pinned image harness との差分が preflight 1 行のみ。compose はそのファイルを `/app/runtime/mimo_harness.py` へ mount。Stage 2 entrypoint `--help` は exit 0。container 内は force false、Stage 1 import なし。standalone HEAD `4a79317c5` porcelain 0。live 未実施 |
| Stage 2 live `185908Z` | Lead 原本再判定: llama 18424 / Gate 18425 起動後 teardown。wrapper returncode 1。stdout 空。candidate `receipt.json` なし。`/app/runtime/mimo_harness.py` 32/39 行で `runtime` 次いで `mimo_supervision` の ModuleNotFoundError。`mimo_invoked_tools false`。当 dir 再測定禁止。Stage 2 未完了 |
| Stage 2 import 再現 | Lead 再現: 現行 image 互換 mount の exact wrapper は import に成功し、Gate 未起動の `MIMO_PREFLIGHT_UNAVAILABLE` まで進む。container `PYTHONSAFEPATH=1` は `185908Z` と同一 traceback を再現する。host `PYTHONSAFEPATH` は container に入らない。live container の `PYTHONSAFEPATH` は UNKNOWN。`PYTHONPATH=/app/runtime` を足すと `PYTHONSAFEPATH=1` でも `--help` は exit 0 |
| Stage 2 同一失敗 | `185511Z` と `185908Z` はどちらも sibling import 失敗。同一 live 再試行はしない。次工程は Stage 2 の import path を固定し、Lead が 9B なしで再確認する。完成宣言はしない |
| Stage 2 import path 固定 | Lead 再確認: compose `PYTHONPATH=/app/runtime`、entrypoint も同値を export。default `--help` と `PYTHONSAFEPATH=1` `--help` はともに exit 0。mount は image 互換 preflight のまま。exact wrapper は import 成功し Gate 未起動の `MIMO_PREFLIGHT_UNAVAILABLE`。receipt `0644 root`、source `e0fc7ac31`。standalone porcelain 0。live 9B なし。この固定は受理 |
| Stage 2 live `190624Z` | Lead 原本再判定: llama 18424 / Gate 18425 起動後 teardown。wrapper returncode 1。stdout 空。candidate `receipt.json` なし。`/app/runtime/mimo_harness.py` 32/39 行で `runtime` 次いで `mimo_supervision` の ModuleNotFoundError。`mimo_invoked_tools false`。当 dir 再測定禁止。Stage 2 未完了 |
| Stage 2 live 後再現 | Lead 再現: `190624Z` 後の同一 wrapper は 9B なし、Gate のみ、llama のみ、llama+Gate のいずれでも import に成功する。llama+Gate 診断は import 後に推論へ進んだため Lead が停止。現行 Lead 経路では `190624Z` の import 失敗を再現できない。live 当時の container env は UNKNOWN |
| Stage 2 同一失敗停止 | `185511Z` `185908Z` `190624Z` はいずれも sibling import 失敗。追加 live はしない。完成宣言はしない |
| Stage 2 Composer env | Composer 診断: `PYTHONPATH`/`PYTHONSAFEPATH`/`PYTHONHOME` と `MIMO_*` は UNSET。Lead 再確認: Compose v5.1.4、現行 container `PYTHONPATH=/app/runtime`、`--help` exit 0。これだけでは `190624Z` の import 失敗原因は閉じない。live 当時の Composer env は UNKNOWN |
| Stage 2 Composer no-9B wrapper | Lead 原本再確認: receipt task は `composer no-9B import diagnostic`。status `ModelQueryError`、`MIMO_PREFLIGHT_UNAVAILABLE`。`No module named` なし。source `e0fc7ac31`。この診断は `MIMO_HARNESS_IMAGE=phase-b` を明示していた |
| Stage 2 import 失敗原因 | Lead 再現: `:local` image には `/app/runtime/mimo_supervision.py` が無い。Stage 2 は phase-b 由来 harness を mount するため、image が `:local` だと line 32/39 の同一 traceback になる。runner `_harness_launch_env` は計画上の `MIMO_HARNESS_IMAGE=phase-b` を launch env に載せていない。env 未設定の dry-run は `ai-core-mimo-harness:local` を返す。env 未設定の runner-like wrapper は `190624Z` と同一 import 失敗を再現した。Lead/Composer の成功診断は phase-b を明示していた |
| Stage 2 次工程 | runner と Stage 2 compose で harness image を `phase-b-20261217` に固定する。Lead が 9B なしで受理するまで live しない。完成宣言はしない |
| Stage 2 image 固定の差戻し | Composer は standalone 側だけを更新した。live 起動正本は `/tmp/ai-core-mimo-harness`。Lead 再確認: `/tmp` runner dry-run はなお `resolved_image=ai-core-mimo-harness:local`、launch env に `MIMO_HARNESS_IMAGE` なし、`/tmp` compose override に image 固定なし。standalone HEAD `611aca456` の変更は live 経路に未反映。この固定は不受理。live しない |
| Stage 2 image 固定 | Lead 再確認: `/tmp` runner と compose override は standalone と同一 hash。`MIMO_HARNESS_IMAGE` 未設定でも dry-run は phase-b、launch env も phase-b。compose 実コンテナ image は `phase-b-20261217`、id `sha256:3ce13203...`。`mimo_supervision.py` あり。runner 相当 wrapper は import 成功し `MIMO_PREFLIGHT_UNAVAILABLE`。receipt の harness image/digest も phase-b。standalone HEAD `611aca456` porcelain 0。この固定は受理。live 9B なし |
| Stage 2 次工程 | image 固定後の経路で 1 回の認可 live。原本から Tool 使用を判定する。完成宣言はしない |
| Stage 2 live `192011Z` | Lead 原本再判定: llama 18424 / Gate 18425 起動後 teardown。ports 空き。本番 `ai-mimo9b` healthy 未変更。wrapper returncode 1。status `ModelQueryError`。steps 3、model_calls 3。receipt harness image は `phase-b-20261217`。messages から抽出した tool は `skill_search` `repo_map` `skill_load` `glob` `read_budgeted`。`lsp_lookup` 未使用。最終関数名の回答なし。成功 preflight は 6605 / 8519 / 10897。4 回目は `token_preflight` HTTP 422 `MIMO_CONTEXT_INSUFFICIENT`。`read_budgeted` は budget 16000 指定で text 166931 chars / total_tokens 41697 / truncated true。当 dir 再測定禁止。Stage 2 未完了 |
| Stage 2 context 不足原因 | Lead 再現: `runtime/mimo_harness.py` に `## ` 見出しは 0。`section_aware=true` の `read_budgeted` は budget 16000 でも 2000 でも約 41748 tokens を返す。`section_aware=false` budget 16000 は約 15262 tokens。原因は markdown 節が無い Python ファイルで `_section_projection` が全文を返すこと。image 内 module hash は host と同じ `0ff756ff…`。live 反映には Stage 2 mount が必要 |
| Stage 2 次工程 | `read_budgeted` が指定予算を守るよう修正し、Stage 2 compose でその module を mount する。Lead が 9B なしで受理するまで live しない。完成宣言はしない |
| Stage 2 budget 修正 | Lead 再確認: `/tmp` と standalone の `mimo_public_context.py` hash `55eca042…`、preflight harness `848c9c08…`、compose `71dd1f6f…` は一致。standalone HEAD `11bc9c6f` porcelain 0。節なし Python は `_plain_projection` へ落ち、budget 2000 で host 約 1967 / container 約 1934 tokens。budget 16000 は上限 2048 で拒否。compose は修正 module を `/app/runtime/mimo_public_context.py` へ mount。image 内未 mount は旧 hash `0ff756ff…`。`--help` exit 0。認可 dry-run の blockers は空。小さい budget では hint 分だけ返却が予算を超える残差あり。live 9B なし。この修正は受理 |
| Stage 2 次工程 | 受理後の経路で 1 回の認可 live。原本から課題完了と Tool 使用を判定する。`192011Z` は再測定しない。完成宣言はしない |
| Stage 2 live `193125Z` | Lead 原本再判定: llama 18424 / Gate 18425 起動後 teardown。ports 空き。本番 `ai-mimo9b` healthy。wrapper returncode 1。status `ModelQueryError`。steps 11、model_calls 11。source `11bc9c6f`。messages から抽出した tool は `skill_search` `repo_map` `skill_load` `grep`。`read_budgeted` は最終 messages に無い。最終関数名の回答なし。auto compact 2 回。compact 後入力は 6739。要約文は「summary request was not admitted or the upstream inference transport failed」。2 回目 compact 後、`skill_load` 8754 chars と workspace 全体 `grep` 15049 chars のあと 4 回目相当の preflight が HTTP 422 `MIMO_CONTEXT_INSUFFICIENT`。当 dir 再測定禁止。Stage 2 未完了 |
| Stage 2 同一失敗停止 | `192011Z` と `193125Z` はどちらも `token_preflight` の `MIMO_CONTEXT_INSUFFICIENT`。追加 live はしない。完成宣言はしない |
| Stage 2 `193125Z` 原因 | Lead Source/原本: disposable Gate は超過時 `MIMO_CONTEXT_INSUFFICIENT` を返す。mounted harness の compact retry 対象は `MIMO_CONTEXT_BUDGET_EXCEEDED` と `LOCAL_CHAT_CONTEXT_INSUFFICIENT` のみ。最終失敗の `admission` は空、`recovery` なし。request_metrics に `phase=compaction` は無い。auto compact 2 回は閾値到達時の非生成 local rebuild。要約欠落文はその fallback。最終成功入力 10049 のあと `skill_load`+`grep` で超過し、retry されず終了。compact 前の tool 履歴は messages から落ちており UNKNOWN |
| Stage 2 次工程 | Stage 2 harness で `MIMO_CONTEXT_INSUFFICIENT` を compact retry 対象にし、`skill_load`/`grep` の観測を有界化する。Lead が 9B なしで受理するまで live しない。完成宣言はしない |
| Stage 2 overflow 修正 | Lead 再確認: `/tmp` と standalone の preflight harness `aeed5721…`、capabilities `8ce7ad7b…`、compose `69471c13…` は一致。standalone HEAD `6814642b` porcelain 0。container 内も同 hash。`COMPACTION_RETRY_CODES` に `MIMO_CONTEXT_INSUFFICIENT` あり。`systematic-debugging` 初回 page は content 3200 / JSON 3766 B / next_offset 3200。22817 B の grep 相当出力は 4536 B に縮小し archive 1 件。standalone 試験 4/4。`--help` exit 0。認可 dry-run blockers 空。live 9B なし。残差: `repo_map` 既定 `max_chars` は 12000。この修正は受理 |
| Stage 2 次工程 | 受理後の経路で 1 回の認可 live。原本から課題完了と Tool 使用を判定する。`193125Z` は再測定しない。完成宣言はしない |
| Stage 2 live `000242Z` | Lead 原本再判定: llama 18424 / Gate 18425 起動後 teardown。ports 空き。本番 `ai-mimo9b` healthy。wrapper returncode 0。status `Idle`。steps 7、model_calls 7、compactions 0。source `6814642b`。messages から抽出した tool は `skill_search` `repo_map` `skill_load` `glob` `read_budgeted` `grep` `read`。`lsp_lookup` 未使用。`skill_load` は content 3200 / next 3200 / 3967 B。`grep` は 2599 B。`read_budgeted` は budget_tokens 5 で text 174 chars、登録関数を含まない。登録箇所の確認は native `read` offset 1858 で `_register_capability_tools` を観測。最終回答は正しい関数名を含むが「関数名のみ」ではない。`MIMO_CONTEXT_INSUFFICIENT` なし。当 dir 再測定禁止。Stage 2 未完了 |
| Stage 2 次工程 | 調査から実装・Debug・検証までの開発作業完遂を、既存 Tool/Skill で確認する。完成宣言はしない。Stage 3/4 は開始しない |
| Stage 2 `stage2_complete false` | runner live receipt は `stage2_complete` を常に `False` で書く。最終回答形式、`lsp_lookup`、compact、Lead 受理待ちは receipt 判定に使っていない。候補 (a)(b)(c) は receipt が false の理由ではない。Lead 再採点: `000242Z` は Stage 2 live 1 件として受理。v1.6 実用完成は調査から実装・Debug・検証の完遂であり、この 1 件では未達 |
| Stage 2 skill 呼び出し理由 | `000242Z` の task 文が `skill_search`/`skill_load` を明示。system prompt に Additional development capabilities と catalogue がある。tool catalogue に両 tool があり `omit_skill_tools false`。Phase B `20261218T101403Z` 通常 payload は tools 配列なし、system は `You are a careful software repair agent`。user は skill_search を指示したが completion は bash。提示方法・system・tool 一覧の差はある。どれが単独原因かは同一条件 2 件目なしでは UNKNOWN。2 件目は未実施 |
| Stage 2 lsp_lookup | `000242Z` 未使用。Lead 9B なし probe: standalone に `server/adapters/typescript-lsp.js` と `tsc` がなく `LSP_ADAPTER_UNAVAILABLE`。この live 課題の完了条件に `lsp_lookup` 呼び出しは含まれない。未使用は記録のみ。v1.6 装備には LSP 調査があるが、この 1 件の完成判定条件ではない |
| Stage 2 compact | v1.6 実用完成条件に compact 観測は含まれない。`000242Z` の最大 preflight は 14497、threshold 15360、compactions 0。コンテキスト不足が起きなかったため retry 未観測。長い会話の別件は Stage 2 完成条件としては不要 |
| Stage 2 `000242Z` 保全 | 本番 `ai-mimo9b` healthy。18424/18425 空き。teardown 正常。live は 1 回のみ。`000242Z` 再測定なし。Stage 2 完成宣言なし |
| Stage 2 practical L1-01 `003118Z` | Lead 原本再判定: 公開 fixture のみ。holdout/oracle は model workspace に未搭載。status `Idle`。steps 9。tools `bash` `skill_search` `read` `edit`。`skill_load` と `repo_map` は課題文で要求したが未使用。patch は `src/index.cjs` のみ `v>n` → `v>=n`。Lead 独立採点: public PASS、holdout PASS、source-only。fixture HEAD `41d01b3e` porcelain 0 のまま。最大 preflight 8860、compactions 0。本番 healthy。ports 空き。teardown 正常。当 dir 再測定禁止。L1-01 修理は受理。Stage 2 完成宣言なし |
| Stage 2 次工程 | L1-01 は 1 件の実用修理証拠。`skill_load`/`repo_map` 未使用と、調査から実装・Debug・検証の実用完遂全体は未達。完成宣言はしない。Stage 3/4 は開始しない |
| Stage 2 practical L1-02 `003938Z` | Lead 原本再判定: 公開 fixture のみ。holdout/oracle 未搭載。status `Idle`。steps 8。tools `bash` `skill_search` `read` `edit`。`skill_load` と `repo_map` は未使用。patch は `src/index.cjs` のみ `a[a.length]` → `a[a.length-1]`。Lead 独立採点: public PASS、holdout PASS、source-only。fixture HEAD `711f4f3b` porcelain 0。最大 preflight 8826、compactions 0。本番 healthy。ports 空き。teardown 正常。当 dir 再測定禁止。L1-02 修理は受理。Stage 2 完成宣言なし |
| Stage 2 次工程 | L1-01 と L1-02 は実用修理証拠。`skill_load`/`repo_map` 未使用は継続。完成宣言はしない。Stage 3/4 は開始しない |
| Stage 2 practical L1-03 `005804Z` | Composer 実装・測定。Lead 原本再判定: 公開 fixture のみ。holdout/oracle 未搭載。status `Idle`。steps 8。tools `bash` `skill_search` `read` `edit`。`skill_load` と `repo_map` は未使用。patch は `src/index.cjs` のみ `v\|\|d` → `v==null?d:v`。Lead 独立採点: public PASS、holdout PASS、source-only。oracle の `v??d` とは表記が違うが holdout は通過。fixture HEAD `b8bb3f81` porcelain 0。最大 preflight 8356、compactions 0。runner CLI は live 後の host `node` 不在で一度 exit 1。再 live なし。事後採点で grade を保存。本番 healthy。ports 空き。teardown 正常。当 dir 再測定禁止。L1-03 修理は受理。Stage 2 完成宣言なし |
| Stage 2 次工程 | L1-01〜L1-03 は実用修理証拠。`skill_load`/`repo_map` 未使用は継続。完成宣言はしない。Stage 3/4 は開始しない。実装は Composer |
| Stage 2 L1-03 受理確認 | patch は `src/index.cjs` のみ。`v\|\|d` → `v==null?d:v`。public PASS、独立 holdout PASS。steps 8、compactions 0。Stage 2 実用完成ではない。Stage 3/4 は開始しない。`005804Z` 再測定禁止 |
| Stage 2 skill_load/repo_map 未使用 | L1-03 課題文は両 tool を要求し、system prompt も提示した。`skill_search` は `systematic-debugging` を loadable として返したが、次は `read` で `skill_load` 未呼び出し。`repo_map` も未呼び出し。修理は bash/read/edit で完遂。`000242Z` は同系 prompt で skill_load/repo_map を使用。差は prompt 欠落より課題依存。L1-03 では完遂に両 tool は不要だった。指示だけでは呼ばれない。提示方法の単独原因は UNKNOWN |
| Stage 2 次工程 | 複数 source の L3-01 実用修理を 1 件。`repo_map` が有用になる課題。L1-03 再測定なし。実装は Composer。完成宣言はしない |
| Stage 2 practical L3-01 `010952Z` | Composer 実装・測定。Lead 原本再判定: 公開 fixture のみ。holdout/oracle 未搭載。status `Idle`。steps 8。tools `bash` `skill_search` `read` `grep` `edit`。`skill_load` と `repo_map` は未使用。patch は `src/rate.cjs` のみ `750` → `750/10000`。Lead 独立採点: public PASS、独立 holdout FAIL（`rate.cjs` が 750 のままであることを要求）。正しくは `src/core.cjs` 側の basis points 換算。fixture HEAD `8fc6f7bc` porcelain 0。最大 preflight 8653、compactions 0。本番 healthy。ports 空き。teardown 正常。当 dir 再測定禁止。L3-01 は不受理。Stage 2 完成宣言なし |
| Stage 2 現在地 | L1-01〜L1-03 は実用修理受理。L3-01 は public のみ通過し holdout 不合格。`skill_load`/`repo_map` は L3-01 でも未使用。実用修理の完遂は未達。完成宣言はしない。Stage 3/4 は開始しない |
| Stage 2 L3-01 失敗維持 | 不受理維持。patch は `src/rate.cjs` のみ。public PASS、holdout FAIL（`rate.cjs===750`、actual 0.075）。正しい位置は `src/core.cjs`。`skill_load`/`repo_map` 未使用。`skill_search` 戻り値に `recommended_load` なし。live harness は `capability_search_payload()` 未使用。症状側修正。課題追加で同じになりやすい（INFERENCE）。Phase B 閉集合証明は未再測定で UNKNOWN。`005804Z`/`010952Z` 再測定禁止 |
| Stage 2 次工程 | 複数 source 課題は増やさない。L3-01 同一 fixture で skill_search→skill_load 接続断を 1 件切り分ける。repo_map 明示条件は別件設計のみ。同時に混ぜない。完成宣言はしない |
| Stage 2 Master 統合監修 10:31 | 実用完成 REJECT。構造改善 APPROVE WITH CHANGES。目的は L3-01 通過や Tool 使用率ではない。RepoMap は条件付き接続。Skill は配線修復が先。全課題強制注入と全 Skill 自動ロードは不採用。退行は原本監査前に断定しない。Stage 3/4 開始しない。Issue [#7858481730](https://github.com/seigo-gace/debug-ai/issues/41#issuecomment-7858481730) |
| Stage 2 原本確認 | `capability_search_payload()` は未削除。live mount の preflight `CapabilitySearchTool.execute` が未呼び出し。L3-01 `010952Z` skill_search に `recommended_load` なし。R2/E07 可視化 UI は debug-ai 内 NOT_FOUND。過去 RepoMap 必須は課題文 `Use repo_map first` の `/tmp/mimo-repomap-candidate-20261214/receipt.json`。後続実証は force していない |
| Stage 2 中断 live `012126Z` | L3-01-SKILLLOAD 切り分けは開始後に Gate/harness 消失。証拠保全。再測定禁止。Composer が disposable llama のみ teardown。本番 healthy。ports 空き |
| Stage 2 次工程 | Composer が B 配線修復、A 複数 source 限定調査接続、C post-edit impact 観測を実装。Lead が非推論検証後に接続確認 live を判断。完成宣言はしない |
| Stage 2 配線・条件付き調査 Lead 受理 | preflight SHA256 `76e7e716f4c817bc2f3f5b854dd4482c76da651206585256cd40d88e074d0730`。`skill_search` は `capability_search_payload()` 経由で `recommended_load` を返す。`skill_load` で原文取得可。L1-01〜L1-03 は RepoMap 非注入。L3-01 は query 空で `core→rate` / `index→core` を注入。試験 21/21。live 9B 未実施。完成宣言はしない |
| Stage 2 次工程 | 未実施コーパス L3-02 を 1 件。公開 fixture のみ。holdout/oracle は model に渡さない。L3-01 再測定なし。完成宣言はしない |
| Stage 2 practical L3-02 `014012Z` | Composer 実装・測定。Lead 原本再判定: 公開 fixture のみ。holdout/oracle 未搭載。status `Idle`。steps 6。tools `skill_search` `read` `skill_load` `bash` `edit`。`skill_search` 戻り値に `recommended_load` あり。`skill_load` は `test-and-verify`。条件付き RepoMap 注入あり。`repo_map` tool 自体は未呼び出し。patch は `src/core.cjs` のみ。Lead 独立採点: public PASS、独立 holdout PASS、source-only。fixture HEAD `d93630a1` porcelain 0。最大 preflight 10567、compactions 0。本番 healthy。ports 空き。teardown 正常。当 dir 再測定禁止。L3-02 修理は受理。Stage 2 完成宣言なし |
| Stage 2 次工程 | L3-02 は複数 source 実用修理の 1 件。LSP 未接続、独立 4B レビュー未使用、未実施コーパス残。完成宣言はしない。Stage 3/4 開始しない |
| Stage 2 practical L3-03 `015135Z` | Composer 実装・測定。Lead 原本再判定: 公開 fixture のみ。status `ModelQueryError` / `MIMO_STREAM_LENGTH_EXHAUSTED`。steps 2。tools `skill_search` `read` `skill_load`。`recommended_load` は `repository-debug`。条件付き RepoMap 注入あり。patch 0 byte。Lead 採点: public FAIL、holdout FAIL。第3生成は finish_reason `length`、output 768、reasoning_chars 1845、content_chars 0、tool_calls 0。既存 length retry は tool_calls>0 のみ。context は 8452/16384。fixture HEAD `861c261` porcelain 0。本番 healthy。ports 空き。teardown 正常。当条件の再測定禁止。不受理。Stage 2 完成宣言なし |
| Stage 2 次工程 | 思考だけで 768 を使い切る length を、既存 adaptive output budget の 1 回再試行に接続する。非推論試験後に Lead が判断するまで L3-03 は再 live しない |
| Stage 2 length retry Lead 受理 | preflight SHA256 `6918d22c0f3f88d03f59cdea08917ea8c1b668d9cbee360b2975a35f4ff12fb9`。両 copy 一致。`_length_budget_retry_allowed` は tool_calls>0 の length、および tool_calls==0 かつ reasoning_chars>0 かつ content_chars==0 の length を許可。本文のみ length は拒否。L3-03 `015135Z` 保存 account に対し retry_allowed True、next_budget 1536。試験 22/22。live 9B 未実施。完成宣言はしない |
| Stage 2 次工程 | L3-03 を変更済み製品の接続確認として 1 回だけ live。`015135Z` 同一条件の再測定ではない。holdout/oracle は model に渡さない。完成宣言はしない |
| 緊急 Cursor 直接利用 開始 | Master 11:04。Stage 2 成果は保全。Lord を Cursor カスタムモデルとして直接使う。MCP 代替は不可。FACT: `cursor-ai.asterav8.jp` DNS はあるが HTTPS 404。`ai-chat.asterav8.jp` は Access ログインへ 302。本番 Gate `ai-core-model-gate` は `SHARED_PARENT_BUDGET_INVALID` で Restarting。18189 非 listen。Chat Gate `readStream` は tool_calls 拒否。Personal Development API は Cursor モデル API ではない。L3-03 接続確認 live `020245Z` 実行中のため 9B 追加起動禁止。Cloudflare Tunnel/DNS 変更は未実施 |
| Stage 2 practical L3-03 `020245Z` | 変更済み製品の接続確認。Composer 測定。Lead 原本再判定: Idle、steps 8、wall 639.6s。tools `skill_search` `read` `skill_load` `bash` `edit`。`recommended_load=repository-debug`。条件付き RepoMap 注入あり。patch は `src/core.cjs` の `p*s`→`p-1`。Lead 独立採点: public PASS、holdout FAIL（page2 size2 で actual `[2,3]` expected `[3,4]`）。正しいファイルだが offset 契約 `(p-1)*s` を満たさない。length_budget 再試行はこの live では未発生。fixture HEAD `861c261` porcelain 0。本番 healthy。teardown 正常。当 dir 再測定禁止。不受理。Stage 2 完成宣言なし |
| Stage 2 次工程 | L3-03 は public PASS だけでは不合格。同一課題の再測定はしない。緊急 Cursor 直接利用を優先。Stage 3/4 開始しない |
| Cursor Lord 隔離 Gate 非推論 | Composer 実装。Lead 再検証: 指定 worktree は未作成。実装は standalone `6814642` 上。契約試験 6/6 を Lead 再実行 PASS。未認証 `/v1/models` は 401。alias `lord` 受理。tools/stream 転送。isolated parent budget PASS。9B live 未実施。loopback 18426/18427 未 listen。HTTPS 未変更。Cursor 登録未達 |
| Cursor Lord 次工程 | 本番 `ai-mimo9b` 稼働は隔離 9B 起動の拒否理由にしない。digest pin と Stage 2 llama 引数を揃え、loopback で stream/tools を実測する。公開 HTTPS は承認待ち |
| Cursor Lord loopback Lead 再実測 | 隔離 backend `cursor-lord-mimo9b-dev` healthy、cpuset 0-7、digest pin 済み。Gate PID 504893 が `127.0.0.1:18426`。Lead 再probe: 未認証 models 401、auth models に `lord`、stream 200 SSE `[DONE]`、tools は `finish_reason=tool_calls` で `probe`。`input` のみは live 400 `'messages' is required`。本番 `ai-mimo9b` / `debug-ai-debug-ai-1` healthy。`cursor-ai.asterav8.jp` は HTTPS 404。Cursor チャット登録・実作業は未達 |
| Cursor Lord 次工程 | loopback は受理。Cursor 公式は BYOK を製品サーバー経由で送るため、公開 HTTPS が必要。既存 hostname `cursor-ai.asterav8.jp` の origin 復旧は Cloudflare Tunnel 変更であり、Master 承認待ち |
| Cursor Lord HTTPS 承認 | Master 11:21。`cursor-ai.asterav8.jp` の origin を `http://127.0.0.1:18426` へ。Bearer 維持。FACT: DNS は tunnel `cursor-ai-local` を指すが、その connector はこの Contabo Host ではない。ingress は `gserver-terminal` → `8790` と 404。`gserver-terminal` は変更しない。Lord Gate へ届けるには Contabo 常駐 `astera-v8-prod` へ hostname 規則を追加し、DNS CNAME だけを切り替える必要がある。Composer 実装中 |
| Cursor Lord HTTPS Lead 再実測 | Composer 実装。Lead 再検証: DNS CNAME は `astera-v8-prod`。prod ingress v17 で `cursor-ai.asterav8.jp` → `http://127.0.0.1:18426`。既存 hostname 規則は追加以外不変。`cursor-ai-local` / `gserver-terminal` 不変。HTTPS GET 未認証 401、auth models に `lord`、stream 200 SSE `[DONE]`、tools `finish_reason=tool_calls` / `probe`。応答 `model` は GGUF id。backend が当該要求を処理。Python urllib 既定 UA は Cloudflare 1010/403、`Cursor/1.0` と curl は 401。`ai-chat` は Access 302 のまま。Composer の ai-chat 200 は不採用。永続化: backend `unless-stopped`、user systemd `cursor-lord-gate.service` active、Linger=yes。本番 healthy。Cursor クライアント登録・実チャットは未達。この Host に Cursor `settings.json` は無い |
| Cursor Lord 次工程 | HTTPS API は受理。Master が Cursor で Base URL `https://cursor-ai.asterav8.jp/v1` と model `lord` を登録し、実チャット・Agent を確認する。登録前に Cursor 実利用完了とはしない |
| Cursor Lord 12:38 修復後 | 隔離 backend `-c 32768`。Cursor 実チャット・Agent の初回成功は既存 evidence。未認証 401、認証 alias `lord`。本番 Gate `SHARED_PARENT_BUDGET_INVALID` は未変更。Issue 41 Current は 03:19Z の 401 診断のまま stale |
| Stage 2 常駐 Harness 再利用 | resident 時は 18426/18427 を再利用。Stage 2 runner は Cursor Gate / `cursor-lord-mimo9b-dev` を start/stop/delete しない。cleanup は `mimo-harness` compose service のみ。使い捨て 18424/18425 は Cursor 常駐中起動禁止。契約試験 resident ownership PASS |
| Stage 2 practical L3-04 修正前 | 公開 fixture `/home/admin1/projects/debug-ai/.worktrees/mimo-stage2-l3-04-20261219` HEAD `c2011ef` porcelain 0。公開再現 EXIT:1、`undefined !== 9`。holdout/oracle 未搭載。中断 dir `064245Z` は receipt/grade なしの未完了原本。再測定対象ではない |
| Stage 2 practical L3-04 `064803Z` | 常駐 Cursor Lord 再利用。Idle、steps 12、wall 871.7s。tools `skill_search` `repo_map` `skill_load` `read` `bash` `edit`。`recommended_load=repository-debug`。patch は `src/core.cjs` の `toLowerCase`→`trim().toLowerCase`。Lead 独立再採点: public PASS、holdout PASS、source-only。fixture は EXIT:1 のまま。teardown は resident 保全、cleanup は mimo-harness のみ。本番 healthy。当 dir 再測定禁止。L3-04 修理は受理。Stage 2 完成宣言なし |
| Stage 2 次工程 | L3-04 個別合格だけでは Stage 2 完成ではない。未実施 L3-05 公開 fixture HEAD `5e21251` を次の実務とする。holdout/oracle は model に渡さない。完成宣言はしない |
| Stage 2 practical L3-05 `070348Z` | 常駐 Cursor Lord 再利用。Idle、steps 6、wall 289.8s。tools `read` `bash` `edit`。課題文は skill_search/skill_load/repo_map を要求したが tool 呼び出しはなし。条件付き RepoMap 注入あり。patch は `src/project.cjs` の `r.qty\|\|null`→`r.qty==null?null:r.qty`。Lead 独立再採点: public PASS、holdout PASS、source-only。fixture HEAD `5e21251` は EXIT:1 のまま。resident 保全。当 dir 再測定禁止。L3-05 修理は受理。skill/repo_map tool 未使用は残課題。Stage 2 完成宣言なし |
| Stage 2 次工程 | 未実施 L3-06 公開 fixture を次の実務とする。個別合格の連続だけでは Stage 2 完成ではない |
| Stage 2 practical L3-06 `070908Z` | 常駐 Cursor Lord 再利用。Idle、steps 10、wall 444.8s。tools `skill_search` `repo_map` `read` `bash` `edit` `skill_load`。patch は `src/core.cjs` で `MISSING` のみ 404、他 error は再送出。Lead 独立再採点: public PASS、holdout PASS、source-only。fixture HEAD `db3197f` は EXIT:1 のまま。resident 保全。当 dir 再測定禁止。L3-06 修理は受理。Stage 2 完成宣言なし |
| Stage 2 次工程 | 未実施 L3-07 公開 fixture を次の実務とする。個別合格の連続だけでは Stage 2 完成ではない |
| Stage 2 L3-06/07 ブロッカー照合 | 指示の `/home/admin1/projects/ai-core/runtime/` と `cursor-lord-policy.yaml` 本番相当パスは不在。実体は live harness `/tmp/ai-core-mimo-harness/runtime/mimo_stage2_practical_l1_runner.py` SHA `12b58581` と standalone Gate `model_gate.py` SHA `3470eca6`。`LEAD_AUTHORIZATION_REQUIRED` は dry-run の Lead env 未設定であり、`MIMO_STAGE2_DEV_TOOLS_LEAD_AUTHORIZED=1` で L3-06 dry-run は blocked False。fixture の公開 EXIT:1 は修理前保全であり live 失敗ではない。L3-06 `070908Z` は既に public/holdout PASS かつ `skill_search`/`repo_map`/`skill_load` 使用。当 dir 再測定なし。Gate `/v1/models` は認証後 `lord` 登録。`/v1/models/lord/tools` は 404。tool 登録は harness preflight。AUTO_APPROVE フラグ不在。yaml への allowed_tools 追加は未適用 |
| Stage 2 practical L3-07 `071657Z` | 常駐 Cursor Lord 再利用。Idle、steps 11、wall 539.8s。tools `read` `bash` `skill_search` `skill_load` `edit`。`repo_map` tool 呼び出しなし、条件付き RepoMap 注入あり。patch は `src/repo.cjs` で `Math.floor(t/1000)`。Lead 独立再採点: public PASS、holdout PASS、source-only。fixture HEAD `1690dcd` は EXIT:1 のまま。resident 保全。当 dir 再測定禁止。L3-07 修理は受理。Stage 2 完成宣言なし |
| Stage 2 次工程 | 未実施 L3-08 公開 fixture。git 初期化は hook で未完了なら live しない。個別合格の連続だけでは Stage 2 完成ではない |
| Stage 2 L3-08..10 公開 fixture | 公開 source と公開 reproduce は作成済み。公開試験はいずれも EXIT:1。holdout/oracle は未搭載。L3-08/09/10 の `.git` 初期化は hook `WORKSPACE_MUTATION_WITHOUT_RESOLVED_PATH` で未完了。dry-run は `L1_FIXTURE_DOTGIT_NOT_DIRECTORY`。live 未実施 |
| Stage 2 L3-10 leak 検出 | 公開 check と holdout check が1件重複するため、旧 detector は公開 reproduce を leak と誤判定した。detector は public_checks と重複する holdout marker を除外。修正後 L3-10 dry-run leak False。所有権契約試験 8/8 OK。live は git 未完了のため未実施 |
| Stage 2 次工程 | L3-08 fixture の独立 `.git` が揃い次第 live。LSP は L3-07 fixture で `LSP_ADAPTER_UNAVAILABLE`。Stage 2 完成宣言なし |
| Stage 2 L3-08 `.git` 診断 | L3-08 は debug-ai worktree 未登録。公開ファイルのみで `.git` 欠落。受理済み L3-07 の `.git` は directory。runner は `.git` directory を要求し gitfile を拒否する。`git worktree add` は live 契約違反になるため未適用。L3-08 での `git init` は hook `WORKSPACE_MUTATION_WITHOUT_RESOLVED_PATH`。認可 dry-run は `blocked True` / `L1_FIXTURE_DOTGIT_NOT_DIRECTORY`。live 未実施 |
| Stage 1 `thinking_tokens` 経路 | 常駐 llama.cpp b13409 は `--reasoning-budget` 対応、compose は 1024。Gate は lord 要求へ `reasoning_budget_tokens` を付与。保存 S1-2 usage と Cursor Lord probe に `thinking_tokens` なし。harness は `completion_tokens_details.reasoning_tokens/thinking_tokens` だけを読む。L3-07 receipt に `thinking_tokens` なし。ABSENT 理由は仕様上未取得。件数推定禁止。代替は usage キー有無と `reasoning_content` 有無。claimed_applied は false のまま |
| Stage 2 次工程 | L3-08 独立 `.git` directory が hook 許可されるまで live しない。Stage 2 完成宣言なし |
| Stage 2 L3-08 fixture 初期化 | guard は command 内の絶対 path を解決する。`RESOLVED_PATH` env は未参照。選択肢Aの `export RESOLVED_PATH` + path なし `git init` は `WORKSPACE_MUTATION_WITHOUT_RESOLVED_PATH`。絶対 path 付き `git init` で `.git` directory を作成。fixture HEAD `7c2f4e9` porcelain 0。認可 dry-run は blocked False。B の `.git` 複製と C の hook 無効化は未実施 |
| Stage 2 practical L3-08 `074113Z` | 常駐 Cursor Lord 再利用。Idle、steps 7、wall 343.9s。tools `skill_search` `repo_map` `skill_load` `read` `bash` `edit`。patch は `src/core.cjs` で filter 後に cap。Lead 独立再採点: public PASS、holdout PASS、source-only。fixture HEAD `7c2f4e9` は EXIT:1 のまま。resident 保全。当 dir 再測定禁止。L3-08 修理は受理。Stage 2 完成宣言なし |
| Stage 1 thinking_tokens 代替 | Master 採用判断は未取得。候補 A reasoning_content / B claimed_applied / C S1-2 正答率 / D deepseek 再検証。現行 FACT は usage ABSENT、probe の reasoning_content なし、claimed_applied false。件数推定禁止 |
| Stage 2 次工程 | 未実施 L3-09。個別合格の連続だけでは Stage 2 完成ではない |
| Stage 2 practical L3-09 `075117Z` | 常駐 Cursor Lord 再利用。Idle、steps 6、wall 171.9s。tools `bash` `read` `edit`。条件付き RepoMap 注入あり。patch は `src/core.cjs` で合計後に割引1回。Lead 独立再採点: public PASS、holdout PASS、source-only。fixture HEAD `5f3f2b0` は EXIT:1 のまま。holdout/oracle 非搭載。resident 保全。当 dir 再測定禁止。L3-09 修理は受理。Stage 2 完成宣言なし |
| Stage 2 practical L3-10 `075513Z` | 常駐 Cursor Lord 再利用。Idle、steps 9、wall 428.3s。tools `skill_search` `skill_load` `read` `bash` `edit`。`repo_map` tool 呼び出しなし、条件付き RepoMap 注入あり。patch は `src/core.cjs` で `??10`。Lead 独立再採点: public PASS、holdout PASS、source-only。fixture HEAD `877ab20` は EXIT:1 のまま。resident 保全。当 dir 再測定禁止。L3-10 修理は受理。L3-10 までの合格だけでは Stage 2 完成ではない |
| Stage 2 L3-06..10 能力対応 | L3-06/07/08/09/10 は Debug・コード生成・テストの個別実務証拠を追加した。内部調査は条件付き RepoMap 注入と一部 `repo_map` 使用。知識活用は Skill 使用が case 依存。自己検証は公開試験後の追加確認が一部 case で観測。設計理解・実装計画・品質改善・性能改善・継続判断は未完成。残9能力・14能力・4責務・7能力・17項目・22試験・A〜G は削減しない |
| Stage 1 b13409 予算経路 | 固定ソース `e2dd959de`。CLI `--reasoning-budget` は `sampling.reasoning_budget_tokens`。HTTP は `reasoning_budget_tokens` 別名 `thinking_budget_tokens`。`thinking_end_tags` が空でないときだけ sampling へ転送。sampler は start/end tag があり budget>=0 のとき作成。usage に `thinking_tokens`/`reasoning_tokens` なし。live `/slots` params に budget 欄なし。HTTP200 と CLI だけでは claimed_applied を true にしない。thinking_tokens は ABSENT のまま |
| Stage 2 次工程 | 未実施 L2-01。個別合格の連続だけでは Stage 2 完成ではない |
| Stage 2 practical L2-01 `080333Z` | 常駐 Cursor Lord 再利用。Idle、steps 8、wall 415.3s。tools `bash` `skill_search` `skill_load` `repo_map` `read` `edit`。patch は `src/index.cjs` で `n===0?[]:a.slice(-n)`。Lead 独立再採点: public PASS、holdout PASS、source-only。fixture HEAD `4640c0f` は EXIT:1 のまま。resident 保全。当 dir 再測定禁止。L2-01 修理は受理。Stage 2 完成宣言なし |
| Stage 2 practical L2-02 `081114Z` | 常駐 Cursor Lord 再利用。Idle、steps 8、wall 321.2s。tools `bash` `skill_search` `skill_load` `read` `edit`。単一 source のため条件付き RepoMap 注入なし。patch は key ごとの新規配列。Lead 独立再採点: public PASS、holdout PASS、source-only。fixture HEAD `38fe20c` は EXIT:1 のまま。当 dir 再測定禁止。L2-02 修理は受理。Stage 2 完成宣言なし |
| Stage 1 設定差の照合 | harness 既定 `requested_max_tokens=512` は effort tier 2 で `initial_max_tokens=768`（512×1.5）。これは意図された変換。compose の `--temp 0.4` `--seed 1` は server 既定。harness 要求は temperature 1.0、seed 未送信のため slot は seed 1 を維持。live slot の `reasoning_format=deepseek` は観測保全。これは予算適用成功ではない。thinking_tokens ABSENT を 0 としない。reasoning_content の有無だけで思考量を判定しない |
| Stage 2 次工程 | 未実施 L2-03。個別合格の連続だけでは Stage 2 完成ではない |
| Stage 2 practical L2-03 `081710Z` | 常駐 Cursor Lord 再利用。Idle、steps 10、wall 600.4s。tools `bash` `skill_search` `skill_load` `repo_map` `read` `edit`。step 7 の失敗観測後に max_tokens 768→1536 は意図された適応。patch は `[...s].reverse().join('')`。Lead 独立再採点: public PASS、holdout PASS、source-only。fixture HEAD `a6f09b5` は EXIT:1 のまま。当 dir 再測定禁止。L2-03 修理は受理。Stage 2 完成宣言なし |
| Stage 1 reasoning_format 既定 | `/props` idle は task_params 既定 `none`。live request は schema が `params_base.reasoning_format` を複写し、common_params 既定は `deepseek`。harness/Gate は `reasoning_format` を送らない。slot の deepseek は server 既定の要求単位観測であり、予算適用成功ではない。交絡した format 変更は採用しない |
| Stage 2 次工程 | 未実施 L2-04。個別合格の連続だけでは Stage 2 完成ではない |
| Stage 2 practical L2-04 `082742Z` | 常駐 Cursor Lord 再利用。Idle、steps 14、wall 919.8s。tools `bash` `skill_search` `skill_load` `repo_map` `read` `edit` `write`。単一 source のため条件付き RepoMap 注入なし。`write` は sandbox 内 `/tmp/holdout.cjs` の自己検証用で、候補変更は `src/index.cjs` のみ。patch は先頭 id を残す filter。Lead 独立再採点: public PASS、holdout PASS、source-only。fixture HEAD `7dbc398` は EXIT:1 のまま。当 run の max_tokens は 768 のまま。当 dir 再測定禁止。L2-04 修理は受理。Stage 2 完成宣言なし |
| Stage 2 出力予算責務 | `requested_max_tokens=512` から `768` は Harness の effort tier 2。L2-03 `081710Z` の 768→1536 は MiMo が予算値を指定したのではなく、Harness が step 7 の失敗 tool 観測（failed_tools 1、new_observations 2）で `_adaptive_failure_output_budget` を適用した制御。L2-04 では同適応イベントなし |
| Stage 1 thinking_end_tags | 生成元は chat template の autoparser。抽出条件は `supports_thinking` かつ end tag 非空。現行 MiMo template は `<think>` `</think>` を含む。`/tokenize` で各 tag は 1 token。`enable_thinking=true` の `/apply-template` 生成 prompt は think tag を前置しない。`false` のときは空の `<think></think>` を前置する。session の実行時 tag 値そのものは HTTP に出ない。sampler は start/end tag token 列が揃い budget>=0 または grammar_lazy または reasoning_control のとき作成。claimed_applied は false |
| Stage 1 reasoning_control / force | b13409 の `POST /v1/chat/completions/control` action `reasoning_end` は、当該 completion で `reasoning_control` が真のときだけ `common_sampler_reasoning_budget_force` を呼ぶ。force 本体は sampler が COUNTING のときだけ FORCING へ移す。要求単位 budget とは別経路。隔離 Gate と Harness はこの入口も `reasoning_control` も未接続。Backend 直叩きは loopback 上の既存公開実装。独自再実装はしない。claimed_applied は false |
| Stage 2 残存正式条件 | L2-03/L2-04 と L3 系列は Debug・コード生成・テストの個別実務証拠。14能力のうち残9（内部調査・技術判断・設計理解・実装計画・品質改善・性能改善・自己検証・知識活用・継続判断）は未完成。4責務 0/4、7能力 0/7、17項目 0/16 系、22試験 1/22(E02)、A〜G 0/7 を維持。L4/L5 と原 R2/E01/E03/E07 は未接続。個別合格数で正式受入を増やさない |
| Stage 2 次工程 | 未実施 L2-05。個別合格の連続だけでは Stage 2 完成ではない |
| Stage 2 practical L2-05 `084421Z` | 常駐 Cursor Lord 再利用。Idle、steps 12、wall 935.2s。tools `bash` `skill_search` `skill_load` `repo_map` `read` `edit`。単一 source のため条件付き RepoMap 注入なし。patch は入力を変更せず連結後 sort。Lead 独立再採点: public PASS、holdout PASS、source-only。fixture HEAD `a051cce` は EXIT:1 のまま。当 dir 再測定禁止。L2-05 修理は受理。Stage 2 完成宣言なし |
| Stage 2 L2-05 出力予算適応 | Harness が失敗 tool 観測後に 768→1536→3072→6144 へ上げた。MiMo は max_tokens を指定していない。これは出力長制御であり思考予算適用ではない |
| Stage 1 live sampler 観測 | L2-06 live 中の slot は `backend_sampling=false`、`generation_prompt` は think tag なし、`samplers` 表示に reasoning-budget 名なし。表示欠落だけでは sampler 未作成の証明にしない。claimed_applied は false |
| Stage 2 次工程 | 未実施 L2-06。個別合格の連続だけでは Stage 2 完成ではない |
| Stage 2 practical L2-06 `090023Z` | 常駐 Cursor Lord 再利用。Idle、steps 8、wall 319.2s。tools `bash` `skill_search` `skill_load` `repo_map` `read` `edit`。単一 source のため条件付き RepoMap 注入なし。patch は quote 時に埋め込み quote を二重化。Lead 独立再採点: public PASS、holdout PASS、source-only。fixture HEAD `28a936a` は EXIT:1 のまま。max_tokens 768 のまま。当 dir 再測定禁止。L2-06 修理は受理。Stage 2 完成宣言なし |
| Stage 1 `/slots` samplers 表示 | 表示は `sampling.samplers` の設定名だけ。reasoning-budget sampler は別 chain で適用されるため、表示欠落を未作成証明にしない。claimed_applied は false |
| Stage 2 次工程 | 未実施 L2-07。個別合格の連続だけでは Stage 2 完成ではない |
| Stage 2 practical L2-07 `090602Z` | 常駐 Cursor Lord 再利用。Idle、steps 15、wall 1017.8s。tools `bash` `skill_search` `skill_load` `repo_map` `read` `edit` `write`。単一 source のため条件付き RepoMap 注入なし。patch は `t>now-w`。Lead 独立再採点: public PASS、holdout PASS、source-only。fixture HEAD `2410ee2` は EXIT:1 のまま。holdout/oracle 非搭載。長さ枯渇で max_tokens 768→1536 は Harness の length recovery。入力 341636 / cache_read 318668 / 出力 7552。当 dir 再測定禁止。L2-07 修理は受理。Stage 2 完成宣言なし |
| Stage 2 保存原本の総合性能 | 合格済み L3-09 `075117Z` は wall 171.9s、tools `bash` `read` `edit` のみ。L2-01..07 は Skill/RepoMap 強制 task と公開失敗観測後の追加検証が残り、単純課題でも 319–1018s。L2-05 は公開試験 PASS 後の自己検証失敗で出力予算が 768→6144。L2-07 は公開 PASS 後の追加 check と length recovery。最終合格だけでは速度・精度・能力・効率・資源効率の相乗効果を証明しない。合格済み live の再測定はしない |
| Stage 2 Harness 是正 | 失敗 tool 観測では max_tokens を上げない。長さ枯渇時だけ出力予算を拡張する。default 実務 task は Skill/RepoMap を強制せず、必要時のみ利用可能と明示。公開契約と公開試験が一致したら停止し、公開ファイルに無い holdout 期待値の捏造を禁止。契約試験 25/25。効果は未実施 L2-08 で比較する。Stage 2 完成宣言なし |
| Stage 2 次工程 | 未実施 L2-08 を是正後比較 live とする。個別合格の連続だけでは Stage 2 完成ではない |
| Stage 2 L2-08 起動失敗 `092712Z` | Harness 是正後の初回起動は推論前に失敗。host `mimo_public_inference.py` を mount したが image に `mimo_given_input_difficulty` が無く import 失敗。wall 1.4s、tool 0、patch 0。Cursor Lord は保全。これは実務不合格ではなく起動障害。compose に difficulty module を追加して import を確認した。当 dir を合格再測定とは扱わない |
| Stage 2 practical L2-08 `092809Z` | 常駐 Cursor Lord 再利用。Idle、steps 7、wall 311.2s。tools `bash` `glob` `read` `edit` `skill_load`。`skill_search` と `repo_map` は未使用。patch は再帰 deep copy。Lead 独立再採点: public PASS、holdout PASS、source-only。fixture HEAD `10d85bf` は EXIT:1 のまま。holdout/oracle 非搭載。出力予算イベントなし。入力 120152 / cache_read 113812 / 出力 2382。task 文言変更で effort score が 4→3、max_tokens が 768→640 になった交絡あり。当 dir 再測定禁止。L2-08 修理は受理。Stage 2 完成宣言なし |
| Stage 2 L2-08 効率比較 | 保存原本 L2-07 wall 1017.8s / steps 15 / tools 20 に対し、L2-08 は wall 311.2s / steps 7 / tools 10。初回 edit で公開試験 PASS。その後 `skill_load` と再試験が残る。max_tokens 交絡があるため、失敗削減と調査削減の効果は方向性の証拠に留め、同条件比較とはしない。debug 語を task に戻し effort 768 を回復する |
| Stage 2 次工程 | debug_scope 回復後の未実施 L2-09。個別合格の連続だけでは Stage 2 完成ではない |
| Stage 2 practical L2-09 `093414Z` | 常駐 Cursor Lord 再利用。Idle、steps 9、wall 725.0s。tools `bash` `glob` `read` `edit` のみ。effort tier 2 / max_tokens 768。step 4 で長さ枯渇により 768→1536。失敗観測による予算拡張はなし。初回 patch は id 比較を逆順化し、その後 `||0` で入力順を保持。Lead 独立再採点: public PASS、holdout PASS、source-only。fixture HEAD `e5b9c0d` は EXIT:1 のまま。holdout/oracle 非搭載。入力 172572 / cache_read 159994 / 出力 6296。当 dir 再測定禁止。L2-09 修理は受理。Stage 2 完成宣言なし |
| Stage 2 L2-09 効率観測 | Skill/RepoMap 強制を外した後も wall 725s。主因は初回修正候補の誤り、公開失敗の再実行、長さ枯渇、契約確認後の再編集。調査 tool 削減だけでは完成時間の相乗効果を証明しない。thinking_tokens は ABSENT。claimed_applied は false |
| Stage 2 次工程 | 未実施 L2-10。個別合格の連続だけでは Stage 2 完成ではない |
| Stage 2 practical L2-10 `094646Z` | 常駐 Cursor Lord 再利用。Idle、steps 7、wall 197.9s。tools `bash` `glob` `read` `edit` のみ。effort tier 2 / max_tokens 768。出力予算イベントなし。初回 patch で trim・符号・ASCII 数字のみ受理。Lead 独立再採点: public PASS、holdout PASS、source-only。fixture HEAD `c2e5221` は EXIT:1 のまま。holdout/oracle 非搭載。入力 109664 / cache_read 107398 / 出力 1856。当 dir 再測定禁止。L2-10 修理は受理。L2 系列の個別合格だけでは Stage 2 完成ではない |
| Stage 2 L2-09 長さ枯渇内訳 | step 4 の rejected stream は output_tokens 768、content_chars 256、reasoning_chars 2453。reasoning_chars は思考 token 数ではない。thinking_tokens は ABSENT。出力予算拡張は長さ枯渇への Harness 回復であり、思考予算適用証明ではない。claimed_applied は false |
| Stage 2 次工程 | L4 公開 fixture 未作成。L3-01/L3-03 holdout FAIL は再測定禁止のまま残る。残9能力・L4/L5・Stage 1 残受入。Stage 2 完成宣言なし |
| Stage 2 practical L4-01 `095046Z` | 常駐 Cursor Lord 再利用。Idle、steps 10、wall 1035.3s。tools `bash` `read` `edit`。公開契約と source inventory は注入済み。初回は `src/delta.cjs` を編集し、最終候補は失敗時だけ入力を戻し成功時は入力を変更したまま返す。Lead 独立再採点: public PASS、holdout FAIL、source-only。fixture HEAD `bf3b8f1` は EXIT:1 のまま。holdout/oracle 非搭載。公開試験は失敗経路の入力不変だけを見る。当 dir 再測定は製品是正後の比較以外では行わない。Stage 2 完成宣言なし |
| Stage 2 L4-01 能力不足 | 公開 README は「copy へ適用し input を変更しない」と全 clause を述べているが、MiMo は公開試験 PASS で停止した。これは Debug・設計理解・自己検証の不足。次は公開契約の全 clause 列挙を Harness が要求し、未実施 L4-02 で比較する |
| Stage 2 次工程 | 公開契約全 clause 是正後の未実施 L4-02。個別合格の連続だけでは Stage 2 完成ではない |
| Stage 2 practical L4-02 `101124Z` | 常駐 Cursor Lord 再利用。Idle、steps 7、wall 351.4s。tools `read` `bash` `edit` のみ。公開契約と source inventory は注入済み。初回 edit は MiMoCode の read gate で失敗し、その後 `src/core.cjs` を読んでから同一修正を適用。patch は id ごとの最新 ts を残し、同点は後着を優先。Lead 独立再採点: public PASS、holdout PASS、source-only。fixture HEAD `69e596a` は EXIT:1 のまま。holdout/oracle 非搭載。max_tokens 768、出力予算イベントなし。入力 63706 / cache_read 61032 / 出力 1452。thinking_tokens は ABSENT。当 dir 再測定禁止。L4-02 修理は受理。Stage 2 完成宣言なし |
| Stage 2 L4-02 効率観測 | 公開 source を task に注入しても、edit は当該 path の native `read` を要求する。注入観測は read gate を満たさない。初回失敗で systematic-debugging 案内が入り、同一 edit の再実行に read が追加された。これは失敗後復旧であり、失敗予防ではない。L4-01 `095046Z` は別課題の public PASS / holdout FAIL 原本であり、L4-02 合格だけでは clause 列挙是正の効果を同条件比較できない。次は注入済み公開 source を既存 read gate へ接続し、未実施 L4-03 で比較する |
| Stage 2 次工程 | 注入済み公開 source の read gate 接続後の未実施 L4-03。個別合格の連続だけでは Stage 2 完成ではない |
| Stage 2 L4-03 起動失敗 `102155Z` | 初回起動は推論前に失敗。`capability_profile` が `public_source_read_gate` 代入前に参照し UnboundLocalError。wall 5.0s、tool 0、patch 0。Cursor Lord は保全。これは実務不合格ではなく起動障害。代入順を修理した。当 dir を合格再測定とは扱わない |
| Stage 2 practical L4-03 `102255Z` | 常駐 Cursor Lord 再利用。Idle、steps 11、wall 576.9s。tools `read` `bash` `edit` `skill_search` `skill_load`。公開契約と source inventory は注入済み。read gate は `src/core.cjs` `src/graph.cjs` `src/index.cjs` を seed。初回 edit は read gate 失敗なし。公開 source 注入後も README/package/reproduce と 3 source を再読した。patch は enqueue 前に out と queue の両方を見る。Lead 独立再採点: public PASS、holdout PASS、source-only。fixture HEAD `f6e0e84` は EXIT:1 のまま。holdout/oracle 非搭載。max_tokens 768、出力予算イベントなし。入力 111492 / cache_read 106490 / 出力 2184。thinking_tokens は ABSENT。公開 PASS 後に git diff と `verification-before-completion` の search/load が残った。当 dir 再測定禁止。L4-03 修理は受理。Stage 2 完成宣言なし |
| Stage 2 L4-03 効率観測 | read gate seed は初回 unread-edit 失敗を除いた。ただし注入済み source の再読と、完成観測文の Skill load 誘導は残った。公開試験合格は候補確認であり、独立 holdout 合格とは別。L4-03 個別合格だけでは Stage 2 完成ではない |
| 19:27 A 予算対応 | 物理上限は resident n_ctx 32768。Role 上限は固定 `8f20d33f` の `workItemStepMaxTokens(patch_engineer)=1536`。課題配分は Harness effort の初期 max_tokens。実消費は usage の input/output/cache。思考予算は Gate/llama `reasoning_budget_tokens` で、出力予算とは別所有者。Harness の長さ回復は Role 上限 1536 で止め、effort と独立に予算を拡張しない。`claimed_applied` は false。thinking_tokens は ABSENT |
| 19:27 A 単語依存 | 現行実務 task から `Debug` 語だけを除くと effort は tier 2/768 から tier 1/640 へ落ちる。修理後は公開試験・公開契約・実装 source 数を構造信号として使い、同じ task でも 768 を維持する。Lord `keywordScore` も単語一致 +20 のまま残る |
| 19:27 B 供給 | 固定 `selectSkills`/`resolveSkills`/`compileInvocation`/`getRoleSkills` は Stage 2 Harness wire には未接続。Harness は小規模課題で公開 source を直接供給し、read gate を seed する。大規模は関連性に基づく段階取得。Skill 評価は呼び出し回数ではなく判断精度・初回修正・失敗削減・完成時間 |
| 19:27 C 統合 | `work-graph-execution` `continuation` `durable-workflow-stage` `resumable-skill-effect-suite` `personal-development-api` は Stage 3/4 接続対象。Stage 1/2 正式受入前に Stage 3/4 は開始しない。L2-07 と L2-08 の wall 差は正式高速化率にしない。E09/E13/E10/E07/E08/E14 は未接続。正式受入 0/4・0/7・0/16・1/22(E02)・0/7 を維持 |
| Stage 2 次工程 | 構造 effort・供給済み source 案内・完成時 Skill 非誘導・Role 上限後の未実施 L4-04。個別合格の連続だけでは Stage 2 完成ではない |
| Stage 2 practical L4-04 `103625Z` | 常駐 Cursor Lord 再利用。Idle、steps 6、wall 716.1s。tools `read` `bash` `edit` のみ。Skill 呼出 0。read 5 回。effort は構造信号込み tier 2 / 初期 768。step 0 の長さ枯渇で 768→1536、Role 上限 1536 で停止。patch は retry 境界 `i<=r`。Lead 独立再採点: public PASS、holdout PASS、source-only。fixture HEAD `bdc3d8e` は EXIT:1 のまま。holdout/oracle 非搭載。入力 63479 / cache_read 61015 / 出力 2516。thinking_tokens は ABSENT。当 dir 再測定禁止。L4-04 修理は受理。Stage 2 完成宣言なし |
| 再開命令 公開資産流用 | Aider RepoMap / Tree-sitter は既存 `mimo_repository.py` を継続利用。LSP は既存 adapter、JS fixture では `LSP_ADAPTER_UNAVAILABLE`。Skill 検索は `CapabilitySearchTool.execute` → `capability_search_payload()`。固定 `8f20d33f` の `getRoleSkills` `keywordScore` `selectSkills` `resolveSkills` `compileInvocation` を `mimo_lord_skill_bridge` で接続し、強制 load はしない。調査文に caller/callee と stored unit / offset / copy / input identity の責務確認を追加。製品 debug-ai 本体への反映は未実施。Stage 2 live 正本は `/tmp/ai-core-mimo-harness` |
| Stage 1 思考予算 | b13409 の per-request `reasoning_budget_tokens` 経路は既存監査のまま。thinking_tokens は ABSENT。claimed_applied は false。0埋めしない |
| production Gate | `ai-core-model-gate` は Restarting。ログは `MODEL_GATE=FAIL|SHARED_PARENT_BUDGET_INVALID`。切り分けのみ。変更しない |
| Stage 2 次工程 | L3-01 契約破壊原本の製品是正後比較。L3-03 / L4-01 も同条件比較対象。L2-08 `092712Z` と L4-03 `102155Z` は評価対象外。個別合格の連続だけでは Stage 2 完成ではない |
| Stage 2 practical L3-01 比較 `110604Z` | 旧 `010952Z` は public PASS / holdout FAIL、変更は `src/rate.cjs`。今回は caller/変換責務確認後の比較。Idle、steps 8、wall 350.8s。tools `read` `grep` `edit` `bash`。変更は `src/core.cjs` の basis points 変換。Lead 独立再採点: public PASS、holdout PASS、source-only。fixture HEAD `8fc6f7b` は EXIT:1 のまま。Lord skill bridge は advisory のみ、Skill 呼出 0。thinking_tokens は ABSENT。当 dir 再測定禁止。Stage 2 完成宣言なし |
| Stage 2 次工程 | L3-03 製品是正後比較。続けて L4-01。個別合格の連続だけでは Stage 2 完成ではない |
| Stage 2 practical L3-03 比較 `111220Z` | 常駐 Cursor Lord 再利用。Idle、steps 13、wall 1513.5s / receipt 1508.829s。tools `read` `bash` `glob` `edit` `skill_search` `skill_load`。read 7、skill_calls 2。変更は `src/core.cjs` の `(p-1)*s`。Lead 独立再採点: public PASS、holdout PASS、source-only。fixture HEAD `861c261` porcelain 0。holdout/oracle 非搭載。入力 170173 / cache_read 165283 / 出力 6107。thinking_tokens は ABSENT。length は content_chars 0 から 768→1536 回収。旧 `020245Z` は public PASS / holdout FAIL、変更は `p-1`。当 dir 再測定禁止。Stage 2 完成宣言なし |
| Stage 2 practical L4-01 比較 `113909Z` | 旧 `095046Z` は public PASS / holdout FAIL。今回は caller/copy/input identity 確認後の比較。ModelQueryError / `MIMO_STREAM_LENGTH_EXHAUSTED`。steps 7、wall 569.6s / receipt 564.113s。tools `bash` `read` `edit`。read 4、skill_calls 0。変更は `src/delta.cjs` のみ。候補は copy 後に `Object.assign(s,t)` で入力へ戻す。Lead 独立再採点: public FAIL、holdout FAIL、source-only。公開失敗経路は actual `{a:3}` / expected `{a:2}`。最終 length は content_chars 298 / reasoning_chars 3366 / tool_calls 0 で、当時の preflight は content_chars==0 以外を回収しなかった。fixture HEAD `bf3b8f1` porcelain 0。thinking_tokens は ABSENT。当 dir 再測定禁止。不受理。Stage 2 完成宣言なし |
| 製品反映棚卸し | 製品 debug-ai 本体は dirty 81 path、HEAD `d12ab52c`。`mimo_lord_skill_bridge` は製品 tree に未反映。Stage 2 live 正本は `/tmp/ai-core-mimo-harness`。mapping は lord-4stage-design worktree で未コミット。Stage 2 完成宣言なし |
| Stage 2 L4-01 是正 | preflight length 回復を `tool_calls>0` に加え `tool_calls==0 かつ reasoning_chars>0` へ拡張。Role 上限 1536。content のみ・reasoning 0 は回収しない。focused preflight 17/17 OK。thinking_tokens は ABSENT。claimed_applied は false |
| Stage 2 practical L4-01 比較 `115634Z` | 新規隔離 fixture HEAD `599d975`。dry-run 後 live 1 回。Idle、steps 9、wall 1168.635s / receipt 1163.242s。tools `bash` `read` `grep` `edit` `skill_search` `skill_load`。read 4、skill_calls 2。変更は `src/core.cjs` の copy 適用。`src/delta.cjs` 不変。Object.assign なし。失敗経路 `s={a:2}`、成功経路入力不変。Lead 独立再採点: public PASS、holdout PASS、source-only。length は tool_calls 2 / content_chars 266 / reasoning_chars 3053 から 768→1536 回収。入力 102852 / cache_read 97015 / 出力 4209。thinking_tokens は ABSENT。fixture porcelain 0。holdout/oracle 非搭載。旧 `113909Z` 再測定なし。当 dir 再測定禁止。Stage 2 完成宣言なし |
| 21:02 A 時間 | L3-03 `111220Z` 最長 metric i=6 wall 204.563s、predicted_ms 195449 支配。L4-04 `103625Z` 最長 i=1 wall 205.527s、predicted_ms 205036 支配。L4-01 `115634Z` 最長 i=8 wall 305.875s、predicted_ms 263954 支配。tool 実行時間の独立計測は UNKNOWN。thinking_tokens は ABSENT |
| 21:02 B Skill | 回数ではなく選択妥当性・再読・初回修正で比較。L3-03/L4-01 は編集後 `verification-before-completion`。L4-04 は Skill 0 で初回修正合格。注入済み source の再読は 3 件とも残る |
| 21:02 C 未反映 | 反映順: 1 mapping、2 `/tmp` preflight/length/調査文、3 `mimo_lord_skill_bridge` と vendor `8f20d33f`、4 compose 配線、5 製品 debug-ai 本体。製品 HEAD `d12ab52c` に bridge なし。L4-05 fixture/CASE_SPEC 未作成。正式受入 0/4・0/7・0/16・1/22(E02)・0/7 を維持。Stage 2 完成宣言なし |
| Stage 2 次工程 | L4-05 は corpus 定義のみ。fixture と CASE_SPEC 未作成のため live 開始不可。個別合格の連続だけでは Stage 2 完成ではない |

## 11. 2026-12-19 21:30 全体棚卸し（一時中断）

Master 命令により開発を一時中断し、正式設計・実装・試験原本を照合した。個別合格数と Lord 全体の正式完成率を混同しない。正式受入は **0/4・0/7・0/16・1/22（E02 限定）・0/7**。独立監査完成は宣言しない。

詳細:

- [全体棚卸し](./LORD_INVENTORY_20261219.md)
- [監査索引](./LORD_AUDIT_INDEX_20261219.md)
- [実務試験一覧](./LORD_PRACTICAL_TEST_TABLE_20261219.md)
- [性能実測](./LORD_PERFORMANCE_MEASUREMENTS_20261219.md)
- [製品と Harness 対応](./LORD_PRODUCT_HARNESS_DIFF_20261219.md)
- [未コミット棚卸し](./LORD_UNCOMMITTED_INVENTORY_20261219.md)
- [残存計画](./LORD_REMAINING_PLAN_20261219.md)
- 原本パック `docs/audit/lord-inventory-20261219/`

### 11.1 双方向追跡

| 正式要求 | 開発項目 | 実装 | 公開資産 | 試験 | 原本 | 独立評価 | 正式受入 | 残作業 |
|---|---|---|---|---|---|---|---|---|
| 4 責務 / 7 能力 | B2 E2 | 製品 role-modules / adapters。dirty | 既存 Lord | R1〜R7 | 旧原本は Issue #41 履歴。現行正式未実施 | 未実施 | 0/4 0/7 | 直接成果と独立評価 |
| 14 能力 | Stage 1/2 | Harness preflight / capabilities | mimoagent `c3df8469` | Phase A 5/14、Stage 2 corpus | audit pack `stage1/` `evidence/` | Lead 再採点 | 未完成 | 残 9 能力 |
| Debug 装備 | C4 E1 | Harness CASE_SPEC 27。製品 completion-gate dirty | real-debug corpus | L1-01..03 L2 全 L3 全 L4-01..04 最新有効 PASS | `evidence/stage2_practical_*` | `independent_grade.json` | 22 試験には未算入 | 残 23 corpus |
| Skill/Tool | C2 | Harness bridge + vendor `8f20d33f`。製品 compiler/registry は別 blob | Lord `8f20d33f` | 契約試験。選択品質は未完成 | `harness-src/` | 未の正式採点 | 未受入 | 製品統合 |
| RepoMap | D3 | `mimo_repository.py` | Aider `5dc9490bb` | 一部 case で使用 | receipts | 未の正式 R2 | 未受入 | 正式調査試験 |
| 思考予算 | D1 Stage 1 | Gate/Harness。claimed_applied false | llama.cpp b13409 | S1-2 等 | gap inventory | thinking_tokens ABSENT | 未受入 | 真正適用証明 |
| Cursor 実用 | A2 E3 | 隔離 Cursor Lord 18426 | 既存 MCP は製品 | E10 未実施 | standalone dirty | 未実施 | 未受入 | Stage 3 |
| Agent Loop | C3 A1 | 製品 workflow / work-graph-execution | 既存 | E07/E08/E14 未受入 | 旧失敗原本 | 未実施 | 未受入 | Stage 4 |
| 原 22 / A〜G | E1 E2 F2 | 製品 + 旧証拠 | 既存 | E02 限定のみ正式 | Current #41 | 既存 E02 | 1/22 0/7 | 原条件維持 |

不明点: Project #1 Current は NOT_VERIFIED。製品 mapping `d12ab52c` は本節を含まない。Harness SHA `a53a4dee` は棚卸し開始時 GitHub 404。

再開地点: Master 再開命令待ち。保全対象は棚卸し §12。L4-05 は未着手のまま。合格済み dir は再測定しない。
