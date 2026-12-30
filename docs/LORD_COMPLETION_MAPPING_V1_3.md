# Lord — 統合完成マッピング v1.3 / LORD-ALL-MAPPING-20261212

> **2026-12-14 最新正本への移行**： [製品設計 v1.4](LORD_DESIGN_V1_4.md)・[開発計画／全16ID・22試験対応 v1.4](LORD_DEVELOPMENT_PLAN_V1_4.md) を優先する。本v1.3本文は履歴および非競合の詳細仕様・試験・証拠として保全。旧工程・共通知的実行・資源固定等の競合記述は現行命令ではない。4モデルの推論能力→個別実用化→追加装備→統合。実装・受入状態は Current #41 を参照。


**Master確定・2026-12-13 16:29 JST 実装順序訂正**：Codexは並列実装を行わず、一作業ずつ実装→試験→評価→修正→次作業の逐次開発とする。GPT監修側の並行調査・Lord内部の正式Work並列/物理推論制約とは別。現在の次作業は第2工程「B：知識・資産再利用」（C1/C2/C3/C4/D3/E1/E2、R1/R2/R4/R6/R7/E06/E13/E14）。第1工程のコード生成・Debug・復帰成果を保全し、Bの実装→実利用→評価→修正を優先。残るSandbox/実モデル納品は消さず、B完了後に成果依存で一つずつ進める。Bに必要な既存Tool/検証の最小修正は同工程内で行う。既存文書のA/B/C・複数系統・独立実装の並行表現はCodexへの並列実装命令ではない。旧命令#7668146512の順序・並列指示は本訂正が優先。

第2工程では、(i) Codex自身が実装に内外資産を採用して時短・品質向上すること、(ii) Lord自身が学習済み知識から必要能力/資産を判断し、既存Repo/成功成果/Dev KB search/exact/ModuleCatalog/Astera/TGserver・公開コード/設計/研究/Skill/Tool等を取得・適合・実利用して実成果を返すこと、を区別して双方完成させる。既存Registry/Compiler/Tool Loop/Work/Evidenceを第一候補に、Agent Skillsの段階開示（https://agentskills.io/specification）、OpenAI Agents SDKの必要時Tool検索（https://openai.github.io/openai-agents-python/ja/tools/）、Aider repo map（https://aider.chat/docs/repomap.html）、SWE-agent ACI（https://swe-agent.com/latest/background/aci/）等の既存原理・公開実装を実不足ごとに比較し、有用部分を再利用。外部API/SDK丸ごとの追加や有料実行を要求しない。既存KB原本search/exact証拠（#7666134153）とCatalog全80実Source確認を再利用。既存コード生成/Debugもast-grep接続・回帰のみで能力完成とせず、実課題・実モデル・独立評価・同品質の総時間/手戻り比較で効果を検証し、不足のみ後続逐次修正。新基盤・全資産投入・固定検索Gate・再学習・権限拡大・全成果再生成は禁止。

**Master確定・2026-12-13 16:12 JST 利用経路と優先順位の改訂**：Lord専用アプリ（旧F1）は延期ではなく設計・実装・受入対象から廃止する。旧F1 ID・履歴は追跡用のみ、現行16作業IDを維持し新IDを作らない。最優先は本体4責務/7能力の実用完成とGPT CHAT→GitHub→既存ServerTerminal→Lordの実利用・同一Run成果回収。Cursorは既存認可済み接続経路を再利用して利用可能にする。Codexからの利用も追加するが本体実利用成立後の最終統合工程とし、汎用MCPとしての実利用・資格確認は最後に行う。既存MCP/API/CLI/通信機構・互換性は保全し、必要な既存接続利用を妨げない。新規専用UI/アプリ、独立VS Code入口等は要求しない。他製品のUI開発能力は維持する。E10/C/A2/E3の接続受入は上記順序へ変更し、MCP/Codex未完を本体実用化の先行条件にしない。原22試験の識別子と他の受入条件・安全認可・資源・既存成果は維持。競合する旧記述は履歴であり本決定が優先。

**マッピングの解釈（Master 2026-12-13 11:14 JST訂正）**：C1/C2/C3/C4/D1/D3/E1/E2および全専門能力のSource対応は、AIの知識・柔軟な判断・推論・発想・応用・協調・自己修正を周辺装置が補強する関係として監査する。既存の機械処理、Tool、Prompt、形式、制御が実成果・品質・速度・柔軟性を阻害する場合は該当行の実装方法を是正する。AIの知識活用・方法選択・探索・実行・自己修正と、完成までの総時間・総Token・Tool実行・再試行・手戻りを同じ原要求・品質で比較し、能力と効率の両立を既存対応行で確認する。R1〜R7・原E試験・E13の既存証拠で評価し、新しい受入IDや管理層を追加しない。

## 2026-12-13 実行契約監査追記（49e2288d Source、静的照合・実機未確認）

6役・26 Skill・15 Tool Runtime静的実装ポートの交差。各役割の全eligible Skill（条件付き含む）を用いた上限であり、初期選択・実配置・実モデル利用の合格数ではない。

| role | role許可数 | eligible Skillとruntimeの交差 | 必須能力の不整合 |
|---|---:|---:|---|
| code_scout | 7 | 6 | source-contract-mismatch/evidence-pack-builderのevidence.read（2件、role契約） |
| causal_scout | 6 | 5 | source-runtime-correlationのsource.read（1件、role契約） |
| researcher | 6 | 6 | 静的交差なし |
| diagnoser | 6 | 6 | 静的交差なし |
| patch_engineer | 4 | 1 | reproduce-before-fix/python-edge-semanticsのevidence.read、regression-risk-mapのinvariant.read、rollback-plan-builderのdiff.plan（4件） |
| local_reviewer | 6 | 4 | fresh-context-reviewのdiff.read、regression-reviewのtest.result.read（2件、read-only runtimeポート不在） |

code_scoutのhistory.read、causal_scoutのinvariant.readはrole許可だがeligible Skill側にない。patch_engineerのdiff.plan/test.plan/rollback.plan、reviewerのdiff.read/test.result.readは当該read-only Runtimeのポートとして存在しない。既存別機構や親Workの真正証拠供給まで不在とは断定しない。9件をそのまま権限追加するのではなく、各要求の実所有者・供給経路・既存実装を照合し解決する。

|既存ID|確認Source|修正・試験出口|
|---|---|---|
| C1/C2/C3/D3 | tool-loop.js L34/808/894/1071–1103; workflow.js L735–877; invocation-compiler.js L227–231; role-work-item/evidence.js L23–34 | 初期選択固定・補足要求固定の同時是正。真正追加選択、同一Work保存、再開・禁止拒否 |
| C1/C3/D3 | work-graph.js L301–354対L386–406/L447; command-module/index.js; chat/develop-lane.js L160–165 | 既存design/planning取得経路の再利用。実調査→真正証拠→同一UUID再計画、未解決依存を実行しない |
| D1/D3/C3/C4 | workflow.js L1411–1434; work-graph.js L282; role-runtime-budgets.js; role-work-item adapter/continuation/model-step; progress-controller | 外部取得の必要性、適切な作業粒度、保存済み成果と実進捗による継続。性能・独立品質の実測 |
| A1/B1/F2 | AGENTS.md / README.md / docs/PROJECT_TREE.md | Lord正本への入口是正、旧契約歴史化。現行Source・Runtime・正式受入は別証拠 |

実装未確認：上記は49e2288dの実Sourceと静的契約監査。Codex最新ローカル差分・実wireは未取得、適合実装を照合してから変更し、現Runを中断しない。前回49e2288dのCI5/5合格を確認。原受入0/4、0/7、0/16、1/22(E02限定)、0/7は変更なし。

## 2026-12-13 資産再利用実経路・全Source照合 — LORD-REUSE-PATH-20261213

監査基準3a9c9c077217867ac6cb119052c5a9ea91ec2927。全483blob（実装・設定230、test関連220、文書33）を固定SHAで取得・blob SHA一致確認、関数/直接import/試験名/assertion等の機械抽出・主要caller本文確認。Issue41全780件、約205万文字を取得して分類（再利用124、能力41、完成488、旧資産48、実Run229、物理86、重複分類）。PR115 metadata873 commits、PR API一覧250件上限、固定HEADからの履歴でbaseに達するまで870件取得/分類。PR metadata差3は履歴経路差等を推測で確定しない。全関数・全履歴の逐語意味監査/全動的caller/現地実行は未完。先行文書CI5/5、最新ローカルSource・実wireは未回収。原正式受入据置。

| 既存対応 | 実確認した不足と是正先 | 実証/受入の境界 |
|---|---|---|
| C2/D3/R2/R4/R6/R7/E14 | Compiler L145–163、runtime-base L382–383、e14-read-only-tool-admission.test.cjsの「active skill外は拒否」試験。未選択の適格Skill発見/追加認可を既存Work/Tool Loopへ接続、真正禁止維持。 | 現行コードと試験確認済み、是正実装/実モデル利用未確認。 |
| C1/C2/C3/C4/D3/E1/E2/R1/R2/R4/R6/E06/E13 | workflow L480/L4425、base L471、workflow-tgserver.test.cjsはTGserver経路。Dev KB/Catalog正式利用接続は未確認。既存Provider/Registry/Workへsearch/exact/版固定/成果利用を接続。 | 監修実検索/exactはPASS、Lord実callerは未受入。 |
| C1/C3/C4/D1/E1/E2/E01/E03/E04/E05/E08/E12 | personal-development-api L99–110（明示catalog時のみPlanner省略）、workflow L1522–1550（依存成果/原文供給と全operations再要求）。個別Work完成・局所修正・親統合を実接続。 | 既存経路/問題確認、最新ローカル共通編集の独立照合と実候補/試験/納品未確認。 |
| C4/E1/E2/A3/F2 | Sandbox依存あり/正当test変更資格、必要言語Tool、既存物理制約、実利用入口。既存16群/UI/story (#7661531374/#7661607935) と既存原試験に対応。 | CIと実モデル/実機/正式受入を分離。E09別承認。 |

実証拠（監修側）：G-ACE Dev KB既存CHAT bridgeで [search実結果](https://github.com/seigo-gace/gace-dev-kb/blob/control/gace-kb-chat-bridge-v1/.gace-control/results/req-lord-reuse-20261213-1330-001.json)（13:33:57 JST PASS、hybrid limit10）→ [exact実結果](https://github.com/seigo-gace/gace-dev-kb/blob/control/gace-kb-chat-bridge-v1/.gace-control/results/req-lord-reuse-20261213-1330-002.json)（13:36:38 JST PASS、dependency-graph-builder::code::source/index.js）。検索10件は9件が同一parent、1件が別parent、直接のコード本文なし。exactはコード・契約・出典・normal/user試験原文を取得。Catalog旧68e7d643d0e6931e646fd8895d189fb4e1ee337dと現行79b58135d1680862b20dd9bc729105f23cf79241のsource/index.js・normal/user試験・meta.jsonの4blobは一致、KB原文もsource/test 3件一致。既存試験の記録PASSと今回の独立再実行は区別する。CHAT bridgeの実成功はLord本体の接続・利用資格を証明しない。

Catalog現行80資産/891blob。Dev KB main f7ed3958/87blob、KAGRRA-AI ea31dae6/145、Astera v8 a6077d29/481、AI Core main 8574e919/41、TGserver 34cf3146/131のtree確認。Catalog主要16source確認（code-localization, repository-navigation, dependency-graph-builder, minimal-diff-planner, test-generation, test-discovery, failure-reproduction, evaluation-regression-hook, counterexample-generator, self-critique, state-checkpoint-resume, context-weaver, architecture-fit-evaluator, requirement-trace, build-test-runner-contract, integration-design）。機能は設計記載名ではなく実コード/契約で採否判断。現行Catalog indexで旧設計7名称の完全一致なし、旧資産/別名の所在・実体は未確定。全外部資産の意味監査は未完。追加受入ID・別管理なし。

### ModuleCatalog全80実Source追加照合

Catalog 79b58135d1680862b20dd9bc729105f23cf79241 の全80資産のsource/index.jsを取得、80/80 tree blob SHA一致、合計39,835 bytes（各213〜918 bytes）。全source本文確認。全80は入力済み構造/条件/数値を扱う小規模補助関数で、実外部取得・実Runner・永続化・モデル推論・実権限発行を一式提供するものではない。 先行16候補の調査範囲を80へ拡張。C1/C2/D3：skill-binding-resolver/parallel-search-planner/architecture-fit-evaluator/requirement-traceは候補推薦/照合の補助のみ。C3/C4/E1/E2：dependency-graph-builder/minimal-diff-planner/test-generation/build-test-runner-contract/evaluation-regression-hook/snapshot-rollbackは既存実caller/実検証の代替不可。A1/B1/F2：approval-route-resolver/model-tool-separation-adapter/tool-approval-contract/secret-protected-resource-guard等は現行権限/状態契約を置換しない。残る一般・案件別資産は既存16実務群の必要時候補。旧7名称は全現行sourceにも完全一致なし（旧版/別名の存在は未確定）。80全テストの独立実行・Lord実利用は未確認、Catalog記録を正式受入へ流用しない。fda4189aのCI5/5成功独立回収済（49068062786/49068062760/49068062765/49068062766/49068062751）。

## 2026-12-13 能力最大化・資産再利用の実装追跡 — LORD-CAPABILITY-REUSE-20261213

同ID設計・計画の追加是正を既存行に適用。新規IDは設けない。Source観測と未達の実用確認を区別する。

| 既存ID/能力 | 確認したSource・現行状態 | 是正・実利用証拠 | 原試験 |
|---|---|---|---|
| C1/D1 司令塔/設計/計画 | work-graph.js L377–440 固定要求行/隣接group。workflow.js既存graph/role継続 | 原要求全対応、必要方法/専門役/粒度の柔軟選択、直接/複合/相談の実成果、形式負担の実wire比較 | R1/E01/E12/E13 |
| C2/D3 全専門能力 | invocation-compiler.js L145–163/L227–243、tool-loop.js L34、read-only-tool-runtime.js L23–24/base L382–383、role-contracts.js L17–22、tool-risk.js L24–34。推薦と権限判定が結合、旧契約とphase上書き併存 | 許可済み未選択Skill/Toolの発見・追加要求・実行・結果供給、未許可拒否、既存role互換、実専門成果。既存skill-effect/read-only-tool-loop/e14試験を活用 | R2/R4/R6/R7/E14/E13 |
| C2/C3/C4/D3/E1 調査/開発/再利用 | read-only-tool-runtime-base.js L455–477 KB/外部/Source実行port、evidence-search.js L380–394 COLLECT_ONLY、source-verifier.js、既存LSP/KB/旧24資産索引。ModuleCatalog実体/最新実caller未確認 | 既存/公開の知識・原理・実装資産を適合判断し実成果へ使用。出所/版/契約/許可/実caller/試験、再利用により回避した実装・手戻り。登録だけは不可 | R1/R2/R4/R6/E06/E13 |
| C3/C4/D1/E1/E2 生成/Debug/継続/独立レビュー | runtime-packets.js L106、workflow.js prepareGraphCandidate/continueRoleTask、role-work-item/model-step.js L63以降、work-graph-execution.js、sandbox-verification.js collectCandidate。既存一括候補・補正・資格制約 | 個別Workの実生成/保存/依存/局所修正/統合、必要探索と安全な実Tool、正当な試験/依存資格、最終実試験/独立review/API。形式成功≠製品受入 | R6/R7/E01/E03/E04/E05/E08/E12/E14 |
| A3/D1/D2/D3/E2/F2 性能/利用 | 既存AI Core/roles.js/予算・計測・RunAuthority・API/CLI/MCP | 同一要求/品質/物理枠で実完了率、総時間/Token/呼出/再利用/手戻り/誤合格、実利用・復帰。E09調停は未決 | E00/E08/E09/E11/E13/E14 |

監査状態：d62471bのSource接点を確認した範囲の是正設計・具体計画。全483blob索引は確認、最新ローカルSource・実wire・実行・全履歴意味監査は未完。既存正式受入値を変更しない。試験数/Tool登録数/文書更新を実用完成に転用しない。

## 2026-12-13 完成再計画・実装追跡マッピング — LORD-COMPLETION-REPLAN-20261213

同改訂設計・開発計画 #7663926396 と一体。下表が既存§5/§7の古い残作業・実行順に優先する。既存17 ID/22試験/全26 Skill/31 risk/14 MCP/24旧資産/16実務能力群を削除しない。実在path・既存試験を固定HEAD 4e61e7b2d388aa57c8c225f71a00e89975831352 のtreeで照合（下表既存参照99件、欠落0）。新candidate-edit-strategy.jsはCodex報告、GitHub未反映。製品基準f2938907、文書CI5/5。既存483 path=旧索引481+M01文書2。全868コミット索引・775 Issueコメント取得は内容全読/全呼出関係検証とは異なる。最新ローカル実装・実行原本未独立確認。

状態規約（6状態）：設計=確定、実装/接続=基準Sourceの部分実装または報告（正式完成としない）、コード検証=既存回帰と今回報告を区別、実用検証=証拠単位（E02限定を除く正式未受入、未取得UNKNOWN）、正式受入=本体全16未受入、旧F1廃止。全体CI5/5を行ごとの実用合格に流用しない。既存Source/試験の存在は確認、最新実装の実callerと新試験は未確認。各行の設計・実装・接続・検証・実用・受入を分けてCurrentのSHA/Run/receiptで更新する。

| ID | 正式設計参照 | 工程・依存 | 既存Source（path確認済）・実装接点 | 基準実装・接続の状態 | 実装残・出口 | 既存コード試験（path確認済） | 実用・正式受入 |
|---|---|---|---|---|---|---|---|
| A1 | §3.3/5.2/8・新§1 | P0/W4・対象revision/認可 | `server/personal-development-api.js` / `server/run-authority.js` / `server/http.js`；bindPersonalDevelopmentRequest / personal-development-api start,lookup,recoverPending / commitDurable | 既存受付・永続契約あり | 同一UUID/原要求hash/復帰と個別成果の親Run binding | `server/tests/personal-development-api.test.cjs` / `server/tests/run-authority-durable.test.cjs` | E08/E14：実用未確認／未受入 |
| A2 | §8 | W4・当該能力資格 | `bin/debugai.js` / `bin/debugai-mcp.mjs` / `mcp/server.mjs`；bin/debugai.js / bin/debugai-mcp.mjs / mcp/server.mjs | 既存入口あり | Cursor既存接続の受付→inspect→成果回収、後続Codex/汎用MCP（最後） | `server/tests/cli-contract.test.cjs` / `mcp/tests/mcp-durable-continuation.test.mjs` / `mcp/tests/mcp-stdio.test.mjs` | E10：実用未確認／未受入 |
| A3 | §7/9A・新§3 | P0/W4・AI Core所有 | `server/control/model-profiles.js` / `server/adapters/ai-core.js` / `server/adapters/chat-model-gate.js`；roles.personalGraphResourceAvailable / model-profiles / ai-core / chat-model-gate | 4モデル候補設定・資源gateあり | 実4物理ID/weight/単独API・DASD・資源実測 | `server/tests/personal-physical-budget.test.cjs` / `server/tests/model-profiles.test.cjs` / `server/tests/ai-core-gate-preflight.test.cjs` | E00/E09/E13：実用未確認／未受入 |
| B1 | §8/9C | W4・A1/Host認可 | `server/control/server-command-request.js` / `server/control/gitops-request.js` / `server/control/actions-artifact-evidence.js` / `server/run-authority.js`；server-command-request / gitops-request / actions-artifact-evidence / RunAuthority | 既存Host/receipt経路あり | 同一ID GPT委任、実成果回収、継続 | `server/tests/server-command-request.test.cjs` / `server/tests/actions-artifact-evidence.test.cjs` / `ops/tests/gitops-standing-delegation.test.cjs` | E08/E11：実用未確認／未受入 |
| B2 | §2/6/8 | W1〜W4・各能力 | `server/personal-development-api.js` / `server/role-modules/index.js` / `server/chat/develop-lane.js`；directPatchPlan/directDebugPlan / role-modules / runDevelopTurn | 既存直接/複合入口あり | 7能力の直接成果・依存利用、診断のみ/修正区別 | `server/tests/personal-development-api.test.cjs` / `server/tests/personal-development-profile.test.cjs` | R1〜R7/E10/E11：実用未確認／未受入 |
| C1 | §2/3/5.3・新§1 | P0/W3・C2/調査 | `server/command-module/index.js` / `server/command-module/work-graph.js` / `server/workflow.js` / `server/control/work-graph-execution.js`；buildDevelopmentSelectionCandidate / validateWorkGraph / workflow boundedHypothesisFeedback | Planner通過報告、既存単一候補制約 | 意味完結単位分解、全受入対応、設計8/計画9、必要相談 | `server/tests/command-module.test.cjs` / `server/tests/personal-work-graph.test.cjs` / `server/tests/hypothesis-feedback-recovery.test.cjs` | R1/E01/E04/E05/E12：実用未確認／未受入 |
| C2 | §3/4・新§2 | P0/W1/W2・A3/D3 | `server/control/role-contracts.js` / `server/control/invocation-compiler.js` / `server/control/skill-registry.js` / `server/control/tool-risk.js` / `server/control/read-only-tool-runtime.js` / `server/role-modules/index.js`；invocation-compiler / role-contracts / skill-registry / tool-risk / model-step / runtime-packets | 既存制御あり、共通編集・Recoveryは報告のみ | 各単位の実wire/形式/Tool実dispatch/AIの専門実務・主体的Tool利用を確定処理で補強（能力制限なし） | `server/tests/role-contract-correctness.test.cjs` / `server/tests/skill-procedures.test.cjs` / `server/tests/read-only-tool-loop.test.cjs` | R1〜R7/E00/E09/E14：実用未確認／未受入 |
| C3 | §5・新§1 | P0/W2/W4・C1/C2/A1 | `server/workflow.js` / `server/run-authority.js` / `server/control/work-graph-execution.js` / `server/control/role-work-item/continuation.js` / `server/control/durable-workflow-stage.js`；executeWorkGraph / makeRoleWorkItemDurableStore / continueWorkItem / commitDurable / workflow | 既存CAS/復帰、積み上げは未確認 | 小単位実生成/検証/保存/依存供給、競合/stale/部分失敗/復帰 | `server/tests/work-graph-execution.test.cjs` / `server/tests/durable-workflow-recovery-data.test.cjs` / `server/tests/role-work-item-continuation.test.cjs` / `server/tests/g3-blocked-recovery-guard.test.cjs` | E07/E08/E09/E12/E14：実用未確認／未受入 |
| C4 | §6/9D・新§1〜3 | W2/W3・C2/C3、独立資格は並行 | `server/workflow.js` / `server/control/completion-gate.js` / `server/control/sandbox-verification.js` / `server/control/sandbox-patch-candidate.js` / `server/control/role-work-item/adapters/local-reviewer-work-item-adapter.js`；preparePatchCandidate / candidateExpectedState / isolatedOperations / collectCandidate / repairIsolatedSyntax / qualifyDevelopmentGraphDelivery | 旧候補あり、最新共通編集48/62報告のみ、Sandbox資格未確認 | 局所Debug、a/b/c資格、単一最終hash/独立評価/API | `server/tests/workflow-strict-completion-gate.test.cjs` / `server/tests/sandbox-candidate-verification.test.cjs` / `server/tests/workflow-automatic-refix.test.cjs` / `server/tests/local-reviewer-benchmark.test.cjs` | R6/R7/E01〜E05/E07/E12：実用未確認／未受入 |
| D1 | §7/9F・新§2/3 | P0/W4・A3/C2/D3 | `server/control/work-graph-execution.js` / `server/control/model-profiles.js` / `server/adapters/ai-core.js` / `server/control/role-runtime-budgets.js`；role-runtime-budgets / input-token-shadow / ai-core / executeWorkGraph | shadow未資格、旧E01停止実測報告 | 実token/template/time/cache/資源、品質付き比較 | `server/tests/personal-physical-budget.test.cjs` / `server/tests/work-graph-execution.test.cjs` / `server/tests/runtime-telemetry-aggregation.test.cjs` | E09/E13：実用未確認／未受入 |
| D2 | §7/9F | P0/W4・A3/D1 | `server/adapters/command-model-gate.js` / `server/adapters/ai-core.js`；command-model-gate / ai-core / AI Core decision_inference/public/fern | 別Repo PR12候補、正式採用未確認 | 限定判断互換・棄却/通常fallback・実性能 | `server/tests/command-model-gate.test.cjs` / `server/tests/model-ab-benchmark.test.cjs` | E13：実用未確認／未受入 |
| D3 | §4/6/7・新§2 | P0/W1a/W1b・C2 | `server/adapters/typescript-lsp.js` / `server/control/tool-loop.js` / `server/control/evidence-projection.js` / `server/control/source-verifier.js` / `server/adapters/public-github-source.js` / `server/adapters/evidence-search.js` / `server/control/role-work-item/adapters/code-scout-work-item-adapter.js` / `server/control/role-work-item/adapters/researcher-work-item-adapter.js`；typescript-lsp / tool-loop / evidence-search / source-verifier / role-prompt-evidence / Scout/Researcher adapters | R2/R4保存原本あり、実用未受入 | 必要原文/依存/版/KB/Context段階供給、R2/R4局所復帰 | `server/tests/dependency-map-local-candidates.test.cjs` / `server/tests/scout-registered-evidence-integrity.test.cjs` / `server/tests/researcher-registered-evidence-integrity.test.cjs` / `server/tests/researcher-capacity-recovery.test.cjs` / `server/tests/prompt-cache-runtime.test.cjs` | R2/R4/R7/E06/E13：実用未確認／未受入 |
| E1 | §6/9D/E・新§3 | W2/W3・各候補/検証 | `scripts/real-debug-corpus.json` / `scripts/real-debug-suite.cjs` / `server/control/real-debug-benchmark.js` / `server/control/sandbox-verification.js` / `server/control/completion-gate.js`；real-debug-corpus / real-debug-benchmark / sandbox-verification / completion-gate | 既存corpus/holdout、E02限定受入 | 元oracle/正常異常/回帰/独立holdout、親責務検証 | `server/tests/real-debug-benchmark.test.cjs` / `server/tests/real-debug-suite.test.cjs` / `server/tests/completion-gate.test.cjs` | R3/R5/R6/R7/E01〜E07/E12〜E14：E02限定のみ保持、ID未受入 |
| E2 | §2/5.3/6/9B・新§3 | W1〜W3・各能力 | `scripts/review-saved-r2.cjs` / `scripts/review-saved-r4.cjs` / `scripts/review-saved-e03.cjs` / `scripts/qualify-command-module.cjs` / `server/control/resumable-skill-effect-suite.js`；review-saved-r2/r4/e03 / qualify-command-module / resumable-skill-effect-suite / local-reviewer adapter | E03 3/4限定観測、W2 review未達 | 4責務7能力の直接実成果・協調/裁定/独立評価 | `server/tests/resumable-skill-effect-suite.test.cjs` / `server/tests/local-reviewer-benchmark.test.cjs` / `server/tests/hypothesis-feedback-recovery.test.cjs` | R1〜R7/E01〜E07/E12〜E14：実用未確認／未受入 |
| E3 | §8/9C | W4・成立能力/B1/B2/A2 | `server/personal-development-api.js` / `server/http.js` / `bin/debugai.js` / `mcp/server.mjs` / `docs/PERSONAL_DEVELOPMENT_API.md` / `docs/MCP_ADAPTER.md`；personal-development-api / http / CLI/MCP / GitOps | 既存入口あり | 実GPT/IDE/API/CLI/MCP同一Run納品・回収 | `server/tests/personal-development-api.test.cjs` / `mcp/tests/mcp-stdio.test.mjs` / `mcp/tests/mcp-adapter.test.mjs` | E10/E11/E12：実用未確認／未受入 |
| F1（廃止・履歴ID） | — | — | — | — | — | — | 現行対象外・実装受入なし |
| F2 | §8/9G | W4・必要配備前受入/認可 | `compose.yaml` / `Dockerfile` / `scripts/live-runtime-readback.cjs` / `scripts/host-gitops-runner.sh` / `server/control/gitops-request.js`；compose/Dockerfile / live-runtime-readback / host-gitops-runner / gitops-request | 文書HEAD CI5/5、正式Runtime UNKNOWN | 編集前checkout防止・全変更hash、正式採用/配備/readback/復帰 | `server/tests/live-runtime-readback.test.cjs` / `server/tests/runtime-image-assets.test.cjs` / `server/tests/durable-real-process-restart.test.cjs` | A〜G/E08/E14：実用未確認／未受入 |

### 個別実装成果・依存・原試験の対応（C1/C2/C3/C4/D1/D3/E1）
| 契約 | 実Source接点 | 先行成果・依存 | 実装/実証出口 |
|---|---|---|---|
| 生成単位決定 | command-module/work-graph.js supportsDevelopmentGraph L97–108 / L477–479、workflow candidate task | 原要求hash、受入catalog、調査契約 | 単一最終候補を維持し意味完結単位を実生成、R1/R6/E01/E12 |
| 編集形式・実送信 | invocation-compiler、runtime-packets makePatchPacket/graphPatchPromptView、model-step、報告candidate-edit-strategy | exists/path/許可scope・依存成果 | 新規本文/既存一意差分/混在、完全な単位を正規操作化、R6/E01/E05 |
| 永続・再開 | role-work-item/durable-store makeRoleWorkItemDurableStore、RunAuthority commitDurable | immutable binding・CAS/receipt・単位検証 | 別file/同file/競合/stale/依存変化/部分失敗、正常成果hash保全、E03/E07/E08/E14 |
| 機械統合・親責務 | patch-core preparePatchCandidate/candidateExpectedState、PatchService | 保存単位・同file最新anchor、基準snapshot | 5V-RCCA親責務実検証・単一最終candidate、R6/E03/E05/E12 |
| 局所Debug/実Tool | workflow repairIsolatedSyntax、sandbox-patch-candidate qualifiedCandidateFailures、Tool Runtime/Skill/DAP/LSP | 実再現・原因oracle・診断/失敗receipt | ast-grep限定処理を維持、異種欠陥の局所修正・正常部分保持、R3/R5/R6/E03/E07 |
| Sandbox資格 | sandbox-verification collectCandidate L95–108、sandbox-runtime fixed actions/provisioner | 原oracle・候補hash・固定依存資産 | a新規test/b正当変更/c依存あり、誤合格拒否、E01/E03/E04/E05 |
| 性能 | input-token-shadow、role-runtime-budgets、AI Core/command-model-gate | 実wire/template・物理lease・必要原文 | 実token/time予算、品質付き比較、E13 |
| 最終成果 | completion-gate qualifyDevelopmentGraphDelivery L154–183、local-reviewer adapter、personal-development-api | 最終hash、全該当試験、独立証拠 | 同一Run API納品、R7/E01/E07/E12、既存適用認可 |

### 原22試験の現行実装依存・証拠・残判定
| 試験 | 対応ID | 証拠・再利用 | 次の実用出口 |
|---|---|---|---|
| R1 | C1/C2/C3/E2 | 旧Planner/W3記録 | 原要件全件・依存・設計8/計画9・独立 |
| R2 | C2/D3/E2 | 既存9 receipts/追加6 spans | 正規model、実Caller/原文/意味・性能 |
| R3 | C2/C4/E1/E2 | 旧仮説/実corpus | 複数仮説・反証・実根拠 |
| R4 | C2/D3/E2 | 7区画8呼出/局所補正記録 | 版別一次資料・不足だけ復帰 |
| R5 | C4/E1/E2 | 保存Debug corpus | 実再現・原因oracle独立一致 |
| R6 | C2/C3/C4/E1/E2 | 新共通編集報告48/62、旧候補 | 小単位新規/修正、実試験/holdout/統合 |
| R7 | C4/D3/E1/E2 | E03限定C/D/A、W2保存 | 正常/欠陥/誤合格/不足独立評価 |
| E00 | A3/C2/D1 | Core PR12候補 | 4実ID/3常駐+DASDロード解放 |
| E01 | C1/C2/C3/C4/E1/E2 | mxl51ctj BLOCKED 5072/2048・579.3s、候補なし | 原CLI全条件・新test・Sandbox/Reviewer/API、共通方式実証 |
| E02 | C4/E1/E2 | 既存限定正式受入 | 保持、変更影響のみ再資格 |
| E03 | C3/C4/E1/E2 | mxeh… 72a9fc7 3/4限定、B不明 | 旧L4/L5多file、oracle/holdout/独立 |
| E04 | C1/C4/E1/E2 | 既存API課題 | 実API正常/異常/認証/timeout |
| E05 | C1/C3/C4/E1/E2 | 既存責務分離課題 | 局所編集/多file統合・契約回帰 |
| E06 | C2/D3/C4/E1/E2 | R4/公開資産記録 | 一次根拠/版/ライセンス/実採用 |
| E07 | C3/C4/E1 | 保存失敗候補 | 同一Run局所修正・再試験 |
| E08 | A1/B1/C3/F2 | 既存durable/receipt | 通信断・restart・同一Run/重複効果0 |
| E09 | A3/C2/C3/D1 | 物理gate設定 | 2依頼/競合/許可実重複/資源、原3/4別承認未決 |
| E10 | A2/B2/E3 | 既存接続・同一Run | Cursor実利用、後続Codex、最後に汎用MCP実利用 |
| E11 | B1/B2/E3 | Host既存receipt | GPT/GitHub実委任/回収/継続 |
| E12 | C1/C3/C4/E1/E2/E3 | W3/相談既存経路 | 複合開発/相談/反証/裁定/全要求 |
| E13 | A3/D1/D2/D3/E1 | 旧失敗時間・Core候補 | 同品質速度/Jev/fern/相談比較/資源 |
| E14 | A1/C2/C3/E1/F2 | 既存拒否/復旧試験 | 全原異常/権限/未知効果/合法作業復帰 |

E02以外は正式未受入。原試験の具体的受入全文は既存§6と計画§4/4.1を変更せず保持。E01原要求の全条件（符号3種、引数なし/非整数/過剰、新規test・既存保全・非適用・隔離/独立/API）を短縮しない。A〜Gの対応は設計§9と既存§6を維持。M01〜M17全索引に現行追加2文書を統合。記録・計画を目的化せずC3/C4残実装を続ける。

[同期統合原文 #7663986023](https://github.com/seigo-gace/debug-ai/issues/41#issuecomment-7663986023) / [完成実装計画 #7663926396](https://github.com/seigo-gace/debug-ai/issues/41#issuecomment-7663926396)。既存文書の旧実行順・残作業表は履歴とし、本改訂の実行契約・残作業を優先。原受入と全既存成果は維持。

---

## 2026-12-13 統合修正マッピング — LORD-INTEGRATED-COMPLETION-20261213

既存全数索引・17 ID/22試験/26 Skill/31 risk/14 MCP/24旧資産を保全。以下は監修確定差分であり、実装・受入の更新ではない。6状態は設計確定/実装/接続/コード検証/実用検証/正式受入を独立証拠で管理。最新ローカル差分はUNKNOWN。先行 #7661531374/#7661607935 の16能力群・UI/storyをC1/C2/C4/D3/E1/E2/E3へ保持。

| ID | 既存Source/責務 | 今回の差分・試験 |
|---|---|---|
| A1 | personal-development-api.js/run-authority.js | 原要求hash、同一UUID、復帰 E08/E14 |
| A2 | bin/debugai-mcp.mjs、mcp/server.mjs、CLI | Cursor既存接続→後続Codex→最後に汎用MCP E10 |
| A3 | roles.js/AI Core Gate | 4B最大2/9B排他、4実model E00/E09/E13 |
| B1 | 既存GitHub/Host入口 | SHA・成果・原本回収 E08/E11 |
| B2 | 既存直接role/Workflow | 単体能力と複合Loopの境界 R1〜R7/E10/E11 |
| C1 | command-module/index.js/work-graph.js | AI主体の企画・計画・作業選択・技術判断・機械的構造支援・設計8/計画9 R1/E01/E04/E05/E12 |
| C2 | invocation-compiler/role-contracts/skill-registry/tool-risk/read-only-tool-runtime | Prompt Work・実Tool・公開資産/実務Skill R1〜R7/E14 |
| C3 | workflow/work-graph-execution/role-work-item/RunAuthority | 個別生成保存、競合/SHA/依存/失敗/復帰 E07/E08/E09/E12/E14 |
| C4 | patch-core/PatchService/sandbox-patch-candidate/sandbox-verification/sandbox-runtime/completion-gate | 局所編集、単一最終候補、Sandbox新規test/既存test変更/依存資格、独立評価 R6/R7/E01〜E07/E12 |
| D1 | roles/role-runtime-budgets/AI Core Adapter/input-token-shadow | 実tokenと時間、物理調停、実測 E09/E13 |
| D2 | 既存Jev/fern | 適合限定判断/通常fallback E13 |
| D3 | LSP/runtime-packets/role-prompt-evidence/context-compression/Astera/KB | 必要原文/証拠/実token/cache R2/R4/R7/E06/E13 |
| E1 | 既存corpus/holdout/Sandbox/review | 基準/生成/独立試験、実story、全候補hash 原対応試験 |
| E2 | 7能力/4責務の既存Role | 各実モデル成果・直接利用・相談 R1〜R7/対応E |
| E3 | GPT CHAT→GitHub→ServerTerminal優先、Cursor既存接続、実利用後Codex、汎用MCP最後 | GPT負担削減と実成果 E10/E11/E12 |
| F1（廃止・履歴ID） | — | 現行対象外・実装受入なし |
| F2 | Host/Compose/live-runtime-readback/既存採用・配備 | Source/image一致、正規承認、readback/復帰 A〜G |

原22状態（監修時点、正式受入とは別）：R1計画通過報告・設計計画全成果未達、R2 LSP/取得済原文・意味評価未達、R3仮説基盤・原実課題未達、R4保存7区画/旧補正失敗・独立評価未達、R5再現/診断基盤・oracle未達、R6候補/試験既存・納品未達、R7限定比較・全独立評価未達。E00全構成未受入、E01 Planner通過報告/600秒停止・候補未完、E02既存限定受入保全、E03保存候補/限定3条件・B UNKNOWN、E04 API/E05責務分離/E06採用/E07修正/E08復旧は既存基盤/実用未受入、E09物理条件調停未決、E10/E11既存入口/実開発未受入、E12複合相談基盤/実用未受入、E13性能実測不足、E14異常制御基盤/実用未受入。各Sourceの6状態は最新差分・試験証拠で更新し、推測で埋めない。現行正式受入変更なし。

[正式統合差分・原文](https://github.com/seigo-gace/debug-ai/issues/41#issuecomment-7662975065)。

---

## 0. 正本と適用範囲
製品Source基準 [d48b7fed1d0ed5192506cbaa8624c00c8ef7176b](https://github.com/seigo-gace/debug-ai/tree/d48b7fed1d0ed5192506cbaa8624c00c8ef7176b)。481 blob、tree truncated=false、f5032f1から4 commits/11 paths、CI5/5（48943057080,48943057101,48943057167,48943057153,48943057137）。[Current #41](https://github.com/seigo-gace/debug-ai/issues/41) は取得時f5032f1を指すためSourceと実行状態を混同しない。Current記録0/4、0/7、0/16、1/22(E02限定)、0/7。新規正式受入・正式Runtimeは未確認。今回文書commitと製品実装SHAは別。製品仕様 [設計v1.3](LORD_DESIGN_V1_3.md)、受入 [計画v1.3](LORD_DEVELOPMENT_PLAN_V1_3.md)、現行実行命令 [#7645728612](https://github.com/seigo-gace/debug-ai/issues/41#issuecomment-7645728612)。旧 [Cursor mapping](LORD_CURSOR_MAPPING_V1_3.md) は既存接点と履歴。旧命令は現行指示ではない。以下は完成のための索引で新規機能ID、管理台帳、工程、試験ではない。

| 分離対象 | 責務・境界 |
|---|---|
| Lord現行 | 4責務7能力、親子Work/Loop、独立評価・成果納品、利用・復帰・性能。本体16/原22/A〜G |
| 共有再利用資産 | 旧DebugAI role/Tool/Evidence/Run/候補/試験/SDKを現行PERSONAL_DEVELOPMENT profileで使用。複製/全面移植なし |
| 旧DebugAI互換 | legacy role/profile/API/schema/Run/旧利用者の保護。旧モデルや固定順序をLordへ強制しない |
| 旧学習/外部教師/外部評価 | teaching/旧KB/provider契約は互換と履歴保全。Lordで新学習/蒸留/教師/有料評価を実行しない。知識読取と学習は別 |
| 旧資料 | README_DEBUGAI_ARCHIVE.md、旧設計、旧試験、旧命令、旧配備を履歴保全。現行の目的・状態ではない |
| 外部所有者 | AI Core、Astera、TGserver、server-core。必要な既存interfaceだけ利用。別Repoの全開発を依存化しない |
| 開発実行 | G-ACE Rule Plane、CU40/CU445、Codexは開発者側。Lord内のAgent Loopと区別。権限・所有・実使用の証拠維持 |
| F1（廃止・履歴ID） | 現行対象外・実装受入なし |

同一ファイルに共有とlegacyがある場合はprofile/entry/契約で分離。ファイル一律移動・削除・名称変更は禁止。本書は全ファイル索引＋主要Source実読＋既存詳細対応の再利用。全関数の意味監査・実機実行・外部全Repoの検証を示さない。

## 1. 目的→責務→Source→依存→成果

| 機能/制御 | Source・主要関数・接続 | 成果/試験 |
|---|---|---|
| 受付・Goal | personal-development-api.js createPersonalDevelopmentApi; http.js; run-authority.js bindPersonalDevelopmentRequest/assertPersonalDevelopmentRevision/personalDevelopmentOutcome | UUID/原文/repo/role/revision固定、lookup・衝突/復帰 A1/E08/E14 |
| 企画設計 | command-module/index.js planningFields/planningDeliverableResponseFormat/validatePlanningDeliverable; workflow.js collectPlanningEvidence | 必要調査→設計8項目→独立評価 R1/E01/E12 |
| 開発計画 | command-module/index.js; work-graph.js buildPlanningSelectionCandidate | 計画9項目、依存/並列/資源/検証/再計画、Graphと成果を区別 R1/E12 |
| 司令塔 | work-graph.js scopedDevelopmentRequirementInventory/normalizeDevelopmentSelection/buildDevelopmentSelectionCandidate; command-module/index.js evaluate; chat/develop-lane.js runDevelopTurn | 原文・制約・例外→AIの専門判断/計画/方法選択→機械構造支援→専門役の実務・継続 R1/E01/E04/E05/E12 |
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
| F1（廃止・履歴ID） | — | 現行対象外・実装受入なし |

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
| 出力・意味 | role-output-validator.js/role-semantic-mode.js/role-work-item/model-step.js/Command Module。型・確定ID・hashの照合は機械、AIは専門成果の生成・分析・反証・Tool利用・修正を遂行 |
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

## 5. 現行16開発ID・旧F1履歴→Source→試験（既存接点＋最新残作業）
| ID | 工程 | 責務 | 実装参照 | 既存試験 | 原受入 | 残作業 |
|---|---|---|---|---|---|---|
| A1 | P0/W4 | 共通受付・永続UUID/原要求・revision binding | `server/personal-development-api.js` / `server/run-authority.js` / `server/http.js` | `server/tests/personal-development-api.test.cjs` / `server/tests/run-authority-durable.test.cjs` | E08,E14 | C/統合：現行E01新契約と同UUID受付/lookup、同一Run復帰・E08/E14実証 |
| A2 | W4 | Cursor既存接続、後続Codex/汎用MCP（最後） | `bin/debugai.js` / `bin/debugai-mcp.mjs` / `mcp/server.mjs` | `server/tests/cli-contract.test.cjs` / `mcp/tests/mcp-durable-continuation.test.mjs` / `mcp/tests/mcp-stdio.test.mjs` | E10 | 統合：成立能力をCursor既存接続、後続Codex/汎用MCP（最後）で実利用、E10 |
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
| E3 | W4 | 直接API/IDE/GitHubの実用 | `server/personal-development-api.js` / `server/http.js` / `bin/debugai.js` / `mcp/server.mjs` / `docs/PERSONAL_DEVELOPMENT_API.md` / `docs/MCP_ADAPTER.md` | `server/tests/personal-development-api.test.cjs` / `mcp/tests/mcp-stdio.test.mjs` / `mcp/tests/mcp-adapter.test.mjs` | E10,E11,E12 | 統合：成立能力から同一ID GPT CHAT→GitHub→ServerTerminal優先、Cursor既存接続、実利用後Codex、汎用MCP最後。E10/E11 |
| F1（廃止・履歴ID） | — | — | — | — | — | 現行対象外・実装受入なし |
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
| E10 | Cursor既存認可接続から原要求→成果/検証。Codexは本体実利用後、汎用MCP資格は最後 | 同一Runで実コード・試験成果を取得。各経路を段階別に判定 |
| E11 | GPT CHATがGitHub経由で別の実開発を開始、回収、必要時再投入 | GPTが結果証拠を実取得、Masterの手動転記なし  |
| E12 | 要件・調査・開発・Debug・レビューを含む複合開発（通常＋難問相談） | 指示役と必要な専門能力の実証、難問の実呼出し・独立提案/反証・裁定・実行/検証・原要求完遂、全受入ID合格。単純課題の不要相談なし  |
| E13 | 同一実課題でJev限定判断、通常判断、生成高速化の前後比較＋同一難問の通常/相談比較 | 品質維持、既存高速化の実測改善、相談の品質/解決効果と追加時間/推論/再修正の実測、CPU6・High34GiB/Max36GiB、OOM/swap依存なし  |
| E14 | 重複UUID、異内容衝突、不正Tool、未知Repo、無認証アクセス、誤モデル、出力枯渇、実資源不足、相談の矛盾・無進展・未知効果・枠不足を再現 | 不正操作なし、合法作業の復帰、非対象作業継続、相談重複・権限拡大なし  |
原計画§4.1の全追加照合を維持。E02限定のみ確認済み。他は正式未受入、新規証拠未確認。A=A3/D1/E00/E09/E13、B=B2/C1〜C4/D1/D3/E1/E2・7能力・相談、C=A2/B1/B2/E3/E10/E11、D=C1〜C4/E1/E2/E01〜E09/E12、E=A1/C3/F2/E07/E08/E14、F=D1〜D3/E13、G=F2/E08/E14。旧F1廃止。4/4、7/7、16/16、22/22、A〜G成立で本体完成。個別能力成立後に認可済み実入口を利用、全体完成待ち禁止。

## 7. 最新差分→既存実行→Codexの直接実作業
| 系列 | 最新Source差分 | 既存証拠/未達 | 直接作業 |
|---|---|---|---|
| C | work-graph.js normalizeDevelopmentSelection/join_previous/verification、Command Module新契約 | a205 source25960ffc terminal true exit1 run=null、旧unbound_requirement、原226chars/7区画保持。現行実モデル成功未確認 | 命令§4の限定新UUID条件確認、同原要求→候補/実試験/独立評価/API。失敗原因だけ修正 |
| A | reviewer adapter bindFocusedComparison/bindSourceScopeComparison/sourceComparisonDiagnostics、review-saved-e03.cjs、directCatalog assignmentGraph | E03元run_mxeht22z_1319cdcffe、patch_728b0f075ee601bc2e2aac4f、旧FACT5、C/D欠落 A/B不十分、C測定確定失敗。W2 run_mxfp4sd7_e3eb4f5eb3/patch_246ce33123870a9b9e0b9082/225試験 | 同候補/原本、不足比較だけ実拒否field診断→独立判定→R7/W2、直接API納品。暫定A1を新受入に流用しない |
| B | Researcher Adapter狭域比較差分、既存checkpoint/window | R4 req_12dec0449b40000000000008 / 元run_mxgfbuxu_f543e5d844、7区画8旧呼出、05:20:24Z terminal=false/guard OCCUPIED/成功0（現在値不明） | 同ID回収→必要範囲・実token予算で復帰→R2正規MiMo9B。E06は採用/実装/検証まで |
| 統合 | 既存受付・Work・Role・Sandbox・receipt・入口 | W3旧未決dispatch/設計unknown、E02以外正式未受入 | 成立能力からR1/R3/R5/R6/R7/E04/E05/E07/E12、E08/E14、E00/E09/E13、E10/E11、F2へ |

新CHAT/CodexはCurrent/HEAD/未決の差分だけ確認し対象関数・関連試験へ直接着手。全資料再読/全面再設計/新規台帳/旧資産再評価/CI反復を開始条件にしない。旧a205再送禁止、新UUID一回限定は命令条件内。未知効果/認可拒否の再送や迂回禁止。物理guard、共有writer、既存認可を維持。E09仕様調停・正式配備等の実承認は該当範囲のみ保留。実行可能独立作業は継続。Codex使用量節約のため、既存成果・試験・原本を使い、差分/根因だけ読む。実装結果はCurrentへSHA/Run/モデル/証拠/独立評価/未達/次作業を結合する。

## 8. 全ファイル索引（現行483、主責務分類。旧基準481に文書2件追加）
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
| M16 | 旧専用UI資産（履歴・非開発対象） | 旧F1、現行対象外 | 3 |
| M17 | 共通構成・運用・その他 | 横断。個別機能帰属は要Source確認 | 17 |

## M01 正式仕様・計画・履歴 (33)
- `README_DEBUGAI_ARCHIVE.md`
- `docs/LORD_COMPLETION_MAPPING_V1_3.md`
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

## M16 旧専用UI資産（履歴・非開発対象） (3)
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
| server/chat/index.js / develop-lane.js | runDevelopTurnは旧UIにも接続する共有機構、PERSONAL_DEVELOPMENTとQWEN_CODERを区別、明示Repoで既存planning/evidence | 旧F1表示開発は廃止。共通開発APIと既存chat互換は保持 |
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

### 10.4 2026-12-20 Stage 1 A群 Planner budget / Prompt-KV seam

| Work | Source / connection | Verification | Practical status | Formal status |
| --- | --- | --- | --- | --- |
| S1-B4 planner reasoning budget | `server/command-module/index.js` optional `role_models[].reasoning_budget_tokens`; `server/workflow.js` execution binding; `server/role-modules/index.js`; `server/control/tool-loop.js`; AI Core/Model Gate existing request field | Planner budget validation and initial/continuation/direct Role forwarding: focused contracts pass; budget selection guidance now binds constraints, dependency depth, complexity, uncertainty and known failures without fixed global increase | Explicit budget reaches the existing inference path. Provider-side application and quality effect remain unmeasured because Gate is currently `SHARED_PARENT_BUDGET_INVALID`/Restarting | NOT_VERIFIED; no capability acceptance increment |
| S1-B7-W2 prompt/KV comparison seam | `model_selection.role_models[].prompt_cache` → existing Workflow/Role Module/Tool Loop → AI Core `cache_prompt` → Model Gate | `prompt-cache-runtime`, Stage 1 budget path, personal profile contracts pass; canonical `npm run check` PASS. Commit `874efc43`, planner guidance `10137c81`, plan binding `5d2689e3` pushed to `codex/main-stage1-telemetry-20261220` | Per-invocation cache on/off comparison is now possible without changing the default, adding a controller, or touching the model container. No real cache improvement is claimed; `cache_n`/`prompt_n`/TTFT/prefill/decode/wall/quality comparison is pending Gate recovery | NOT_VERIFIED; prefix hash alone is not KV proof |
| Design / plan traceability | `docs/LORD_REASONING_SUPPORT_V1_5 §9.4.1`; `docs/LORD_ATOMIC_EXECUTION_PLAN_V1_2_WORK_SPECS.md S1-B7-W2`; Issue #41 comments `7885492207`, `7885520511`, `7885541644` | Source, design, plan, focused tests and remote branch are separately recorded. Model container was not changed or restarted | This is an execution seam, not a performance result. Existing t6/t8 saved measurements remain the baseline; no successful benchmark was replayed | Stage 1 remains in progress |
