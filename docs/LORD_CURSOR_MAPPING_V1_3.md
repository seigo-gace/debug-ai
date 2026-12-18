# Lord v1.3 — 既存実装・試験マッピング / 2026-12-10

この文書は必要なSource・保存成果を探すための参考索引であり、全項目を順に実装・再調査する指示ではない。基準SHA時点の実装・試験対応を保持する。製品仕様・受入は現行の設計と開発計画、実装状態はCurrentに従う。
対象: seigo-gace/debug-ai PR #115（Draft）/ Current #41。基準コード f6780c23ba0568c88ea5e10e2553e89d5676b619。Core PR12 477e5f8d8366b416ba49a2a055bb0face13aaa45（Draft、共有提供元への変更許可ではない）。
設計・計画: [設計全文](LORD_DESIGN_V1_3.md)・[計画全文](LORD_DEVELOPMENT_PLAN_V1_3.md)。両原本のv1.3を優先し、旧順序・旧ターン期限・旧IDE先行は履歴。原試験の詳細は計画§4、設計§9/§5.3を読むこと。資料の再作成・全マッピングの再調査を作業にしない。変更されたHEAD・対象関数・未確定証拠だけ更新する。**統合索引の最新 Current 追補**は [統合完成マッピング §7/§9.38/§10.1](LORD_COMPLETION_MAPPING_V1_3.md) を優先。

## 2026-12-18 Current 差分（Contabo / Lord 原22 subset・E08 再設計）

Current [#7827926935](https://github.com/seigo-gace/debug-ai/issues/41#issuecomment-7827926935)・E08 再設計 (1)(2) [#7828016025](https://github.com/seigo-gace/debug-ai/issues/41#issuecomment-7828016025)。作業 tree HEAD `d12ab52c08f428fa7c547acb5e76d3a7a626ec13`（製品基準 f6780c2/d48b7fed とは別。混同しない）。

| 試験 | 状態（mapping） | 主要 run / 証拠 |
|---|---|---|
| R6 | Harness のみ・正式未達 | `original-r6-intermediate-s1` receipt（MiMo isolated） |
| R7 | 終端維持・**再実行なし** | `READ_ONLY_INSUFFICIENT_EVIDENCE` |
| E07 | 未達 | s1/s2、600s Interrupted；snapshot registry 行 git 未コミット（Master 確認待ち） |
| E08 | isolated **FAILED**・再設計中 | `run_mxsar0sn_c76251f9b0`：`PATCH_CANDIDATE_INSUFFICIENT_EVIDENCE`、orchestrator 02:18:09Z STOP。前回 `run_mxs13cmf_*`：`GRAPH_REVIEW_RECOVERY_EVIDENCE_DENIED` |
| E14 | 契約 7/7 + MCP stdio 1/1・全体合格留保 | モデル推論不要の契約範囲 |

E08 設計：**Phase A**＝候補前 baseline FAIL→`reproduction_summary`/`deterministic_sandbox_check`（diagnosis 同型）。**Phase B**＝acceptance `e08`＝candidate receipt 後の restart+recovery。接続 Source 候補：`workflow.js` L1676–1691、`runtime-packets.js`、`patch-engineer` caller_evidence。実装は Master 承認後。(3) プロンプト分岐、(4) FAILED と recovery 分離が後続。

KB：Gserver 正本 720 KU / 80 Asset（JSONL+投影、SKILL.md 0）。MiMo `skill_search`/`skill_load` は gace-dev-kb 非直結→**アダプタ設計のみ**（E08・原22 後）。容器不操作・候補非マージ・fixture `e21d2af4` 不変・PriorityQueue 未実行。

正式受入は引き続き **1/22（E02）**、A〜G 未達。

## 2026-12-10 GPT_CHAT再開差分（旧Cursor実行許可に優先）

Current #41 / PR115へCursor HEAD 298118fd46b5d375e1aa3c3f191947835890810cを非強制fast-forward統合（旧HEAD 2cea681、ahead20/behind0）。Cursor再委任禁止。Master確定Astera主経路: D3/R4/E06 → server/adapters/evidence-search.js（新旧契約分離・採用ID/原文/版/条件/候補のbinding）、server/main.js（Lord未設定時のみ任意依存）、server/workflow.js（既存Registry/Checkpoint接続・旧FINAL_VALID回復との分離）、server/tests/evidence-search-collection.test.cjs。採用/配備/実モデル/独立評価は別証拠。正式受入は0/4、0/7、0/16、1/22、A〜G未達を維持。W1a R2、W2 R3/R5/R6、W3 R1/R7/DASD、D2/E13、W4は引継ぎ記録の既存保存成果を再利用。Astera本体変更なし。

## 過去のCursor実行入口・所有権（履歴・現在の委任許可ではない）
以下は過去の隔離作業時の記録。現在の実装主体・権限・作業位置は最新Currentに従い、旧Cursor/Composerの許可・指示を再適用しない。
Masterの今回の明示許可: Cursor主担当は利用可能なClaude Opus 5.5（High、既存契約範囲）、Composerをサブエージェントとして必ず実利用する。Composerをどの作業・何人・何回・どのタイミングで使用するかはCursor主担当の判断に全面委任する。固定分担・固定チェーン・別Provider・新規費用・自動PRレビューなし。Lord製品の物理モデル構成は変更しない。
このブランチは監修の参照資料＋PR115の確認済み実コードからの隔離作業用。PR115/他CHATとの同一ファイル・Host/モデル競合を避ける。Cursorはserver-core README→LOAD_SCOPE→Manifest→Rule #16→Currentを適用し、通常のeditor/shell/testを使用する。CHAT専用#17/Notion/CHAT Host経路を必須にしない。既存Repoの中のowned branch/linked worktreeのみ。新規top-level sibling禁止、実path/common-dir/branch確認。PR115への非強制統合は所有者と最新HEADを照合した上で監修側に引き渡す。既存の安全性拒否・保護・Secret・権限・費用・本番承認を迂回しない。既存認証値は出力/commitしない。

## 実装不足の監査候補（f7af06f/d05bf90/30257db。製品Source基準43704ee。実要求・原受入に必要なもののみ是正）
- C1/C2：work-graph.js L14–22/L160–228の型・依存・循環・調査集約を再利用。複合要求の個別受入ID、scope/実tokenを含む集約、Compiler L73–94の明示kind/phaseに基づくSkill選択の差分をR1/R2/R4/E12/E13で確認。
- A1/C2：execution-manifest.js L82–123の既存参照とrun-observation-context.js L78–82のmaster/Skill観測を再利用。実送信の構成bindingをE08/E14で照合。
- C3/C4：work-graph-execution.js L100–182の並列・復元を保持。workflow.js L1439–1464の未達結果/DONE境界と回復可能taskへの接続をE07/E08/E12/E14で是正。結果観測と成果依存の充足を区別。既存独立reviewを維持。
- A2/E3/F2：能力資格→認可済み実入口→配備前受入→正式反映→最終readbackの成果依存。原22試験は変更しない。
- B2/C3/C4/E3：personal-development-api.js L69–125、workflow.js L1457–1461/L1878、completion-gate.js L3–97、MCP server.mjs L209。診断/調査/候補の成果とmission completionが別。一般graphは候補観測・mission_complete=false、既存自動patch継続はHYPOTHESIS_APPROVED経路。適用要求に同一候補が到達する既存承認・適用・再試験・最終gateの経路を確認し不足を修正。固定3task候補deliveryは再計画後の契約との整合を検証。既存互換と認可は保持。
- E03：scripts/real-debug-corpus.json v2026-12-05.1の旧L4/L5実課題、保存候補・原因oracle・独立holdout・旧未達記録をW2/E1/E2へ保持。旧6役全体をLordの7能力と等置しない。

### AI制御層・KBの追加Source照合（必要時の参考。独立必須工程ではない）
- C1/C2/C3：recovered-assets.js L10–37はABR8/KAGRRA/KAGURA/Claude/旧DebugAIの既存再利用分類を持つ。control-plane-gap-audit.js L55–120はTool一覧/Procedure/決定的Core probeから静的不足を検出。実入出力・実dispatch・role/Skill/permission・復帰の実適用までは証明しない。既存監査と実試験を接続し、分類の旧判定を現行契約で再評価。
- C2/D3/D1：tool-loop.js L34/L1000–1025はSkill/role/runtime交差、最大3要求/round・順次実行、fingerprint/永続再利用・result integrity・progress。独立した定型読取の安全な集約/並列余地を既存Runtimeで検証し、実token/時間/品質で採用。command-model-gate.js L428–432/L498の実wire設定、Compiler L80–94/L134–167、run-observation-context.js、context-compression.jsの既存投影・復帰を保持。
- A1/C2/D3：invariant-authority-provider.js L19–36、rejected-history-provider.js L14–35、debug-governance-core.jsの再現/原因/生成テスト資格を再利用。原要求・反証・未達を親子Workに結合、記録の数を進捗としない。
- D3/C2/E2：read-only-tool-runtime-base.js L455–474のknowledge.searchはTGserver.searchへ接続、tgserver.js L191–208は既存project検索/登録。workflow.js L1696–1723は旧診断でINTERNAL_KBと公式原本を別登録。現行Graph/直接役にも既存必要時検索を使い、検索結果の実出所・版/条件/元digest・検証水準を選別する。evidence-registry.js L18–33のID/hashはsource_type/payloadが対象、source_ref自体はhash材料外。既存IDを保持し、元出所をpayload/既存bindingで照合する不足を確認・是正。hash/登録だけで意味的信頼を与えない。
- 旧学習KB：teaching-kb-store.js L109–186/L303–355/L403、runtimeRoot/teaching-kb/candidates・既存TGserver。assertRecordIntegrity/hasBoundTrainingEvidence、登録ACCEPTED_UNVERIFIEDと実読戻しの区別。teaching-distill-adapter.jsは固定合成課題・独立Sandbox証拠と学習実行権限なしを保持。AI Core PR12 training_kb_authority.py/training_kb_transport.pyは学習専用認可付きowner境界、通常知識検索と混同しない。既存holdout/評価解答を生成側へ渡さない。teaching-coordinator.js L681–684はPERSONAL_DEVELOPMENT localOnlyでLOCAL_REPLAN_AVAILABLE。これを維持し学習/teacherを再開しない。実KB件数・現地path・検索品質は現時点UNKNOWN。

## 直近の実行結果（過去基準の監修回収）
- Current #41: https://github.com/seigo-gace/debug-ai/issues/41#issuecomment-7572817716 、 https://github.com/seigo-gace/debug-ai/issues/41#issuecomment-7573070640 、 https://github.com/seigo-gace/debug-ai/issues/41#issuecomment-7573155201 。最新PRのHEAD、6コミット/10変更ファイル（196c078→f6780c2、behind0）をGitHubで確認。
- exact HEAD CI 5/5 success: Verify 48458543249、Core Verify 48458543263、Public Readiness Audit 48458543247、Runtime Volume Gate 48458543244、Targeted TGserver Logging 48458543313。製品受入ではない。
- 6b7c31b: 相談資源制御・全祖先証拠・裁定復旧・独立review維持。90d286a: HTTPまで待機期限と同じRun維持。bc399dc: claim grammar（当該中間CIは失敗あり）。868285b: R4 source-local insufficiencyとCLI期限境界。350e8ac/f6780c2: R4 immutable checkpoint/保存済みprefixの限定再測定。これらを作り直さない。
- R2: 既存E02のみ正式合格。R2原本9 receipts 35,811B、追加6 spans 18,840B（artifact16357374606、https://github.com/G-ACE-inc/server-core/issues/380#issuecomment-7572606084）。不足のbindModel/invokeDirect/command-model-gateの呼出・原文を取得済み。独立測定のoriginal_role_binding_match=false、原R2未合格。固定原文/role/model bindingと意味根拠を成立させる。
- R4: 旧独立測定 qwen38、3追加calls/421.852秒、source再取得0、exit0だがINSUFFICIENT_EVIDENCE/E06未合格、original_role_binding_match=false。https://github.com/G-ACE-inc/server-core/issues/380#issuecomment-7572890254 。最終資料が先行証拠を否定する問題を修正済み、実機意味未証明。最新起動req_ea56abd17cec8642fd8f1f62、観測req_96c7db2067dc1bcef6ecafce、https://github.com/G-ACE-inc/server-core/issues/380#issuecomment-7573107981 、 https://github.com/G-ACE-inc/server-core/issues/380#issuecomment-7573136990 。後者Host PASS/2420B SHA256 a4963c6ec92e5c2db72598e96c3fa5a534f81ff9f13058716b40c299b4bc3922、原本終端未確認。同一既存output/IDのexit/result/hashを回収し、意味判定を確認。重複起動しない。
- W2 run_mxfp4sd7_e3eb4f5eb3 gen28 BLOCKED。保存候補/構文/unit PASS、独立review未達（INFERENCE_EVIDENCE_REQUIRED）。拒否req_af4eb884a1588fbf9643818bは再送・別経路迂回なし。候補/実試験を保全、許可された通常source/testで根因是正、正当な復旧契約以外は保留。
- W3 run_mxgsn63u_3bc8780595 gen62 BLOCKED、13nodes: 11 Scout研究（3 RESULT/1 FAILED/7 DISPATCHED）、設計・review未実行、queue timeout 600003ms反復。既存3結果/10 source checkpoints保全。完全一致重複排除だけでは11件は減らない。必要調査粒度、真の依存、資源競合、receipt reconciliationを是正し実成果へ。未確定7件を無条件再送しない。
- D2 Core PR12は既存候補で未採用。4B最大2/9B排他/同一モデル1、CPU6/High34/Max36GiB、3常駐+DASD必要時を保持。E09の1〜4モデルは原課題と物理排他を両方守り、実同時実行可能な組合せ・待ちと重複時間を実測し、9B排他を破って4同時としない。原受入の解釈衝突が残れば監修へ証拠付き返却、勝手に合格させない。
- 正式: 0/4責務、0/7能力、0/16本体、1/22（E02のみ）、A-G未達。F1だけ後続。W1/W2 12/9 18時未達、W3 12/10 12時目標の達成未確認、W4 18時維持。期限を理由に検証削減なし。

## 17作業ID → 既存実装・試験・残り成果（全数）
各pathは上記基準コードの実在treeを照合した。関数名は下記の取得済み原本で確認した範囲。個別のsource/test存在は全挙動の検証ではない。Wの順番は成果目標であり、独立作業の待機Gateではない。

| ID | 工程 | 責務 | 実装参照 | 既存試験 | 原受入 | 残作業 |
|---|---|---|---|---|---|---|
| A1 | P0/W4 | 共通受付・永続UUID/原要求・revision binding | `server/personal-development-api.js` / `server/run-authority.js` / `server/http.js` | `server/tests/personal-development-api.test.cjs` / `server/tests/run-authority-durable.test.cjs` | E08,E14 | 既存受付/衝突/復帰を維持し実Runの要求→成果を確認 |
| A2 | W4 | 既存MCP/CLI/Cursor・VS Code | `bin/debugai.js` / `bin/debugai-mcp.mjs` / `mcp/server.mjs` | `server/tests/cli-contract.test.cjs` / `mcp/tests/mcp-durable-continuation.test.mjs` / `mcp/tests/mcp-stdio.test.mjs` | E10 | 90d286a/868285b期限修正を保全し実IDEで成果取得 |
| A3 | P0/W4 | 物理4モデル/3常駐+DASD | `server/control/model-profiles.js` / `server/adapters/ai-core.js` / `server/adapters/chat-model-gate.js` | `server/tests/personal-physical-budget.test.cjs` / `server/tests/model-profiles.test.cjs` / `server/tests/ai-core-gate-preflight.test.cjs` | E00,E09,E13 | Core PR12実binding/資源/実推論・切替を検証 |
| B1 | W4 | GitHub/Host受付・回収・委任 | `server/control/server-command-request.js` / `server/control/gitops-request.js` / `server/control/actions-artifact-evidence.js` / `server/run-authority.js` | `server/tests/server-command-request.test.cjs` / `server/tests/actions-artifact-evidence.test.cjs` / `ops/tests/gitops-standing-delegation.test.cjs` | E11,E08 | 既存共通Host経路・同ID・権限の実成果 |
| B2 | W1-W4 | 4責務7能力の直接利用 | `server/personal-development-api.js` / `server/role-modules/index.js` / `server/chat/develop-lane.js` | `server/tests/personal-development-api.test.cjs` / `server/tests/personal-development-profile.test.cjs` | R1-R7,E10,E11 | 能力別結果、診断のみ/修正依頼、設計/計画のみを区別 |
| C1 | W3 | 指示役/graph/相談選択・裁定 | `server/command-module/index.js` / `server/command-module/work-graph.js` / `server/workflow.js` / `server/control/work-graph-execution.js` | `server/tests/command-module.test.cjs` / `server/tests/personal-work-graph.test.cjs` / `server/tests/hypothesis-feedback-recovery.test.cjs` | R1,E01,E04,E05,E12 | 6b7c31bを保全、W3未解決dispatch確定、実設計8項目/計画9項目、設計§5.3相談 |
| C2 | P0/W1 | 役割/物理モデル/Skill/Tool/phase | `server/control/role-contracts.js` / `server/control/invocation-compiler.js` / `server/control/skill-registry.js` / `server/control/tool-risk.js` / `server/control/read-only-tool-runtime.js` / `server/role-modules/index.js` | `server/tests/role-contract-correctness.test.cjs` / `server/tests/skill-procedures.test.cjs` / `server/tests/read-only-tool-loop.test.cjs` | R1-R7,E00,E09 | 元role bindingを維持し不足の契約・実Tool実行のみ是正 |
| C3 | P0/W2-W4 | 継続/復旧/再計画/相談binding | `server/workflow.js` / `server/run-authority.js` / `server/control/work-graph-execution.js` / `server/control/role-work-item/continuation.js` / `server/control/durable-workflow-stage.js` | `server/tests/work-graph-execution.test.cjs` / `server/tests/durable-workflow-recovery-data.test.cjs` / `server/tests/role-work-item-continuation.test.cjs` / `server/tests/g3-blocked-recovery-guard.test.cjs` | E07,E08,E09,E14 | 同一Run・世代・効果/receipt照合、未確定効果の再dispatch禁止 |
| C4 | W2/W3 | 生成/Debug/試験/独立評価/完成判定 | `server/workflow.js` / `server/control/completion-gate.js` / `server/control/sandbox-verification.js` / `server/control/sandbox-patch-candidate.js` / `server/control/role-work-item/adapters/local-reviewer-work-item-adapter.js` | `server/tests/workflow-strict-completion-gate.test.cjs` / `server/tests/sandbox-candidate-verification.test.cjs` / `server/tests/workflow-automatic-refix.test.cjs` / `server/tests/local-reviewer-benchmark.test.cjs` | R6,R7,E01-E05,E07,E12 | W2保存候補/試験を保持、bc399dc根拠契約、独立レビューとholdoutを実成立 |
| D1 | P0/W4 | 物理資源/性能/並列 | `server/control/work-graph-execution.js` / `server/control/model-profiles.js` / `server/adapters/ai-core.js` / `server/control/role-runtime-budgets.js` | `server/tests/personal-physical-budget.test.cjs` / `server/tests/work-graph-execution.test.cjs` / `server/tests/runtime-telemetry-aggregation.test.cjs` | E09,E13 | 4B最大2・9B排他・同一モデル1と実測、queue/TTFT/prefill/decode/CPU/RAM |
| D2 | P0/W4 | 既存JCV/Jev/fern限定判断 | `server/adapters/command-model-gate.js` / `server/adapters/ai-core.js` | `server/tests/command-model-gate.test.cjs` / `server/tests/model-ab-benchmark.test.cjs` | E13 | AI Core既存候補の互換・棄却/通常fallback・品質速度実測、未採用 |
| D3 | P0/W1 | LSP/調査/原文/文脈/cache | `server/adapters/typescript-lsp.js` / `server/control/tool-loop.js` / `server/control/evidence-projection.js` / `server/control/source-verifier.js` / `server/adapters/public-github-source.js` / `server/adapters/evidence-search.js` / `server/control/role-work-item/adapters/code-scout-work-item-adapter.js` / `server/control/role-work-item/adapters/researcher-work-item-adapter.js` | `server/tests/dependency-map-local-candidates.test.cjs` / `server/tests/scout-registered-evidence-integrity.test.cjs` / `server/tests/researcher-registered-evidence-integrity.test.cjs` / `server/tests/researcher-capacity-recovery.test.cjs` / `server/tests/prompt-cache-runtime.test.cjs` | R2,R4,R7,E06,E13 | R2不足6原文/R4保存prefix再利用、出典意味・版・参照を独立評価 |
| E1 | W2/W3 | 独立検証・corpus/holdout | `scripts/real-debug-corpus.json` / `scripts/real-debug-suite.cjs` / `server/control/real-debug-benchmark.js` / `server/control/sandbox-verification.js` / `server/control/completion-gate.js` | `server/tests/real-debug-benchmark.test.cjs` / `server/tests/real-debug-suite.test.cjs` / `server/tests/completion-gate.test.cjs` | R3,R5,R6,R7,E01-E07,E12-E14 | 実再現・red/green・独立holdout、自己採点禁止 |
| E2 | W1-W3 | 7能力/相談の実モデル受入 | `scripts/review-saved-r2.cjs` / `scripts/review-saved-r4.cjs` / `scripts/review-saved-e03.cjs` / `scripts/qualify-command-module.cjs` / `server/control/resumable-skill-effect-suite.js` | `server/tests/resumable-skill-effect-suite.test.cjs` / `server/tests/local-reviewer-benchmark.test.cjs` / `server/tests/hypothesis-feedback-recovery.test.cjs` | R1-R7,E01-E07,E12-E14 | 原課題の全判定、旧限定証拠の適用性、独立意味判定 |
| E3 | W4 | 直接API/IDE/GitHubの実用 | `server/personal-development-api.js` / `server/http.js` / `bin/debugai.js` / `mcp/server.mjs` / `docs/PERSONAL_DEVELOPMENT_API.md` / `docs/MCP_ADAPTER.md` | `server/tests/personal-development-api.test.cjs` / `mcp/tests/mcp-stdio.test.mjs` / `mcp/tests/mcp-adapter.test.mjs` | E10,E11,E12 | 本体能力を実利用、fixtureやinitializeだけでは未受入 |
| F1 | 後続 | 専用アプリ共通API接続 | `server/chat/index.html` / `server/chat/ui.js` / `server/chat/ui.css` | `server/tests/chat.test.cjs` | 後続Gアプリ部分 | 現段階対象外・未受入。既存資産保全 |
| F2 | W4 | 正式採用/配備/安全/復帰/読戻し | `compose.yaml` / `Dockerfile` / `scripts/live-runtime-readback.cjs` / `scripts/host-gitops-runner.sh` / `server/control/gitops-request.js` | `server/tests/live-runtime-readback.test.cjs` / `server/tests/runtime-image-assets.test.cjs` / `server/tests/durable-real-process-restart.test.cjs` | A-G本体 | 既存承認・正確なsource/image/model/settings/health/復帰を実証。F1待ちなし |

### 主要関数・再利用接点（基準SHAでソース実読）
- A1/B2: personal-development-api.js: createPersonalDevelopmentApi/directPatchPlan/directDebugPlan、run-authority.js: bindPersonalDevelopmentRequest/assertPersonalDevelopmentRevision/personalDevelopmentOutcome/commitDurable/claimRecoverableRun。
- C1/C3: command-module/work-graph.js: validateWorkGraph/consultationResearchGraph/buildPlanningSelectionCandidate、work-graph-execution.js: executeWorkGraph/prepareGraphCandidate、chat/develop-lane.js: runDevelopTurn。
- C1/C4/D1: workflow.js: difficultHypothesisConflict/consultationDependencyEvidence/boundedHypothesisFeedback、completion-gate.js: evaluatePlanningCompletion/developmentGraphCandidateObserved。
- W1a: code-scout-work-item-adapter.js: scoutRecoveryInput/beginScoutSourceProofRepair/makeScoutContinuationInvoke/continueCodeScoutWorkItem。
- W1b: researcher-work-item-adapter.js: recoveryScope/makeResearcherContinuationInvoke/beginResearcherSourceCoverageRepair/continueResearcherWorkItem、scripts/review-saved-r4.cjs。
- W2/W3 R7: local-reviewer-work-item-adapter.js: validatedClaims/makeReviewerContinuationInvoke/continueLocalReviewerWorkItem。workflow.js: toolEvidenceRecords/graphCandidateReviewEvidence 等の既存証拠処理を維持。
- AI Core既存候補（別所有Repo、上記Core SHAでtree照合済）: `runtime/model_gate.py` / `runtime/decision_inference.py` / `runtime/decision_fern.py` / `runtime/third_party/fern/UPSTREAM.md` / `runtime/third_party/trainjev/UPSTREAM.md` / `tests/test_model_gate.py` / `tests/test_decision_inference.py` / `tests/test_decision_fern.py` / `router/scripts/resource_ceiling_gate.py`。既存API経由利用・適合性評価を優先。共有提供元の無断変更、新基盤、新規学習禁止。

## 22原試験の全数（仕様は計画§4）
| 試験 | 工程 | 既存ID | 実合格要旨 | 状態 |
|---|---|---|---|---|
| R1 | W3 | C1,C3,C4,E2 | 設計8項目・計画9項目を別成果、元要求・必要調査・独立評価 | 未受入 |
| R2 | W1a | C2,D3,E2 | 実Repo原本・symbol/caller/dependency/契約/影響/未探索範囲と意味判定 | 未受入 |
| R3 | W2 | C2,C4,E1,E2 | 競合原因仮説・反証・実証拠 | 未受入 |
| R4 | W1b | C2,D3,E1,E2 | 版付き公式原本・引用/主張・矛盾/互換/ライセンス | 未受入 |
| R5 | W2 | C4,E1,E2 | 実再現・原因oracle・解決方向 | 未受入 |
| R6 | W2 | C3,C4,E1,E2 | 実コード生成/修正・実機能/回帰・holdout | 未受入 |
| R7 | W3 | C4,D3,E1,E2 | 正常/欠陥/誤合格/不足/実Repo独立review | 未受入 |
| E00 | W4/P0 | A3,C2,D1 | 4物理モデル実binding、常駐/必要時 | 未受入 |
| E01 | W2/W3 | C1,C4,E1,E2 | 原新規CLI実成果 | 未受入 |
| E02 | W2 | C4,E1,E2 | 既存機能追加の正式合格を適用範囲内で保持 | 既存正式合格（適用範囲維持） |
| E03 | W2 | C3,C4,E1,E2 | 旧L4/L5を含む複数ファイルDebug、red/green/原因oracle/holdout/修正差分、独立review | 未受入 |
| E04 | W2/W3 | C1,C4,E1,E2 | 原API連携実装・実試験 | 未受入 |
| E05 | W2/W3 | C1,C4,E1,E2 | 原責務分離・機能互換・実試験 | 未受入 |
| E06 | W1b/W2/W3 | C2,D3,C4,E1,E2 | 公開技術の版/根拠/互換/ライセンス・実採用と実装 | 未受入 |
| E07 | W2 | C3,C4,E1 | 同一Run失敗修正・独立検証 | 未受入 |
| E08 | W4 | A1,B1,C3,F2 | 切断/失敗/再起動から同一Run復帰・重複効果なし | 未受入（2026-12-18 isolated `run_mxsar0sn_*` candidate FAILED；再設計 (1)(2) 確定・(3)(4) 待ち） |
| E09 | W4/P0 | A3,C2,C3,D1 | 複数依頼、1〜4モデルの許可範囲での実並列・資源 | 未受入 |
| E10 | W4 | A2,B2,E3 | 実Cursor/VS Code、既存MCPで原要求→成果 | 未受入 |
| E11 | W4 | B1,B2,E3 | 実GPT/GitHub委任、受付回収・継続 | 未受入 |
| E12 | W3/W4 | C1,C3,C4,E1,E2,E3 | 複合開発・相談選択/独立提案/裁定/復帰 | 未受入 |
| E13 | P0/W4 | A3,D1,D2,D3,E1 | JCV/Jev/fern、生成速度、品質/資源・相談比較 | 未受入 |
| E14 | W4 | A1,C3,E1,F2 | 異常/安全、境界拒否・未確定効果/復帰 | 未受入 |

## A〜G・4責務・7能力の完成照合
A: A3/D1/E00/E09/E13、B: B2/C1-C4/D1/D3/E1/E2とR1-R7・設計§5.3、C: A2/B1/B2/E3/E10/E11、D: C1-C4/E1/E2/E01-E09/E12、E: A1/C3/F2/E07/E08/E14、F: D1-D3/E13、G: F2/E08/E14（F1/Gアプリ部分のみ後続）。原文の全条件は設計§9。4責務は司令塔（企画設計/開発計画）、調査（内部/外部）、開発（生成/Debug）、独立レビュー（独立レビュー）。7能力各々を直接実利用し統合する。難問相談は設計§5.3/ E12/E13/E14・独立レビュー代替不可。公開資産候補は設計v1.3の表の通り。既存→旧DebugAI→設定/接続→適合外部資産（公開およびMaster指定の個人利用ミラー）→不足Skill/Tool、利用権限/版/互換を確認。Claude未公開ミラー、PDF・RAW・コード・設定は必要な責務と照合し、非公開性だけで除外しない。必要な追加以外は再開発しない。

## 過去のCursorへの実行指示（履歴・現行指示ではない）
読込後はマッピングの再作成ではなく実装・Debug・実試験を開始する。優先は本体能力完成、P0/W1/W2/W3の独立工程とW4の独立準備を進め、同一Run/共有資源/書込の実依存のみ調停する。独立可能な作業の選定・並列化・Composerの利用方法はCursor主担当が決める。既存候補・原本・テスト・成果を再利用し、合格済み項目の無意味な全面再試験禁止。コードを直しCIを通すだけで終了しない。原22試験・A-G・相談・高速化・実利用・採用/配備readbackまでの許可済み作業を進める。実機アクセス/承認がない場合は該当操作のみ保留、他の実装・検証を続ける。未完なら正確な差分、試験実行結果、実機証拠、残条件、障害、次の実操作、Composer実利用の事実を返す。架空結果/固定oracle/ダミー/skip/品質低下/テスト弱体化禁止。統合対象PR115、正式採用/本番の真の承認境界を維持。
