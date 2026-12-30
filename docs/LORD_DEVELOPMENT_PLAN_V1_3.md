# Lord — 開発計画・受入試験 v1.3

> **2026-12-14 最新正本への移行**： [製品設計 v1.4](LORD_DESIGN_V1_4.md)・[開発計画／全16ID・22試験対応 v1.4](LORD_DEVELOPMENT_PLAN_V1_4.md) を優先する。本v1.3本文は履歴および非競合の詳細仕様・試験・証拠として保全。旧工程・共通知的実行・資源固定等の競合記述は現行命令ではない。4モデルの推論能力→個別実用化→追加装備→統合。実装・受入状態は Current #41 を参照。


**Master確定・2026-12-13 16:29 JST 実装順序訂正**：Codexは並列実装を行わず、一作業ずつ実装→試験→評価→修正→次作業の逐次開発とする。GPT監修側の並行調査・Lord内部の正式Work並列/物理推論制約とは別。現在の次作業は第2工程「B：知識・資産再利用」（C1/C2/C3/C4/D3/E1/E2、R1/R2/R4/R6/R7/E06/E13/E14）。第1工程のコード生成・Debug・復帰成果を保全し、Bの実装→実利用→評価→修正を優先。残るSandbox/実モデル納品は消さず、B完了後に成果依存で一つずつ進める。Bに必要な既存Tool/検証の最小修正は同工程内で行う。既存文書のA/B/C・複数系統・独立実装の並行表現はCodexへの並列実装命令ではない。旧命令#7668146512の順序・並列指示は本訂正が優先。

第2工程では、(i) Codex自身が実装に内外資産を採用して時短・品質向上すること、(ii) Lord自身が学習済み知識から必要能力/資産を判断し、既存Repo/成功成果/Dev KB search/exact/ModuleCatalog/Astera/TGserver・公開コード/設計/研究/Skill/Tool等を取得・適合・実利用して実成果を返すこと、を区別して双方完成させる。既存Registry/Compiler/Tool Loop/Work/Evidenceを第一候補に、Agent Skillsの段階開示（https://agentskills.io/specification）、OpenAI Agents SDKの必要時Tool検索（https://openai.github.io/openai-agents-python/ja/tools/）、Aider repo map（https://aider.chat/docs/repomap.html）、SWE-agent ACI（https://swe-agent.com/latest/background/aci/）等の既存原理・公開実装を実不足ごとに比較し、有用部分を再利用。外部API/SDK丸ごとの追加や有料実行を要求しない。既存KB原本search/exact証拠（#7666134153）とCatalog全80実Source確認を再利用。既存コード生成/Debugもast-grep接続・回帰のみで能力完成とせず、実課題・実モデル・独立評価・同品質の総時間/手戻り比較で効果を検証し、不足のみ後続逐次修正。新基盤・全資産投入・固定検索Gate・再学習・権限拡大・全成果再生成は禁止。

**Master確定・2026-12-13 16:12 JST 利用経路と優先順位の改訂**：Lord専用アプリ（旧F1）は延期ではなく設計・実装・受入対象から廃止する。旧F1 ID・履歴は追跡用のみ、現行16作業IDを維持し新IDを作らない。最優先は本体4責務/7能力の実用完成とGPT CHAT→GitHub→既存ServerTerminal→Lordの実利用・同一Run成果回収。Cursorは既存認可済み接続経路を再利用して利用可能にする。Codexからの利用も追加するが本体実利用成立後の最終統合工程とし、汎用MCPとしての実利用・資格確認は最後に行う。既存MCP/API/CLI/通信機構・互換性は保全し、必要な既存接続利用を妨げない。新規専用UI/アプリ、独立VS Code入口等は要求しない。他製品のUI開発能力は維持する。E10/C/A2/E3の接続受入は上記順序へ変更し、MCP/Codex未完を本体実用化の先行条件にしない。原22試験の識別子と他の受入条件・安全認可・資源・既存成果は維持。競合する旧記述は履歴であり本決定が優先。

**開発方法の判断原則（Master 2026-12-13 11:14 JST訂正）**：設計の最上位原則に従い、AIの知識・柔軟な判断・推論・発想・応用・協調・自己修正を発揮できるかから各実装方式を評価する。既存制御・固定分岐・強制形式・Tool/Skill・プログラム処理は成果を高める場合に用いる。過剰制御による能力の抑制は原要求を保持したまま是正する。AIが選択できる方法・Tool・探索・自己修正の幅を確保し、直接実行と支援機構利用を同じ原要求・品質基準で比較する。単一呼出の短縮ではなく、完成までの総時間・総Token・Tool実行・再試行・手戻りと成果品質を既存試験で評価し、必要な思考や探索を削らず無駄のみ削減する。比較は既存R1〜R7/E01〜E14の該当課題とE13の品質付き性能測定に統合し、新規Gateや受入IDを増やさない。既存作業順・全受入・実行中Runを保持する。

## 2026-12-13 実行契約の具体修正（#7666134153 A/B/Cの詳細化、追加IDなし）

A（C2/C3/D3/E1、R2/R4/R6/R7）：role-contracts.js / skill-registry.js / read-only-tool-runtime.js と base の静的交差9件を下記統合マッピングと照合。tool-loop.js L34/808/894/1071–1103、workflow.js L735–877、invocation-compiler.js L227–231、role-work-item/evidence.js L23–34を一貫修正する。既存所有者が許容された追加選択を検証・保存し、直接取得と既存親Work供給を区別。新Tool名が真に必要なら既存effect-ledger.js / durable-tool-effects.js の操作契約・鮮度・再実行条件まで整合する。初期未選択→追加→実Tool→真正receipt→次Work、再開時の保持、禁止操作拒否、独立reviewer非mutationを既存read-only-tool-loop/e14/continuation/role-contractテストに追加・実行。従来の固定選択試験は正当な追加選択に限って更新し、旧互換・真正拒否を維持。

B（C1/C3/D3、R1/R2/R4/E01/E12）：work-graph.js L301–354の既存design/planning取得経路を利用し、L386–406/L447のscoped開発NEEDS_EVIDENCEで取得可能な調査を表現・実行可能にする。command-module/index.jsの同入力再推論、chat/develop-lane.js L160–165の受付停止を既存Run/Work継続と真正証拠からの再計画へ接続。取得不能前提・ABSTAIN・独立調査と未解決依存を明示する。personal-work-graph/command-module/開発入口の回帰に同一UUID・未解決生成抑止・正常調査実行・新証拠後の継続を含める。全体受入の偽装禁止。

B/C（D1/D3/C3/C4、R4/R6/E12/E13）：workflow.js L1411–1434のResearcher事前取得を、既存証拠と明示外部要求・必要鮮度に基づく実取得へ整理。内部充足で不要呼出しゼロ、外部必須で実検索/原文、取得失敗時の状態保持を検証する。work-graph.js L282の同役割調査統合は実際の粒度/依存に合わせる。role-runtime-budgets.js / role-work-item adapter/continuation/model-step / progress-controllerの固定制限と重複判定は実測・保存済み成果・局所差分で是正する。上限無効化、一括再生成、独立評価省略は不可。既存A/B/C、16現行ID（旧F1廃止）/22試験、物理制約を維持。実装担当の現在のローカル差分を照合して重複実装しない。

## 2026-12-13 資産再利用実経路・全Source照合 — LORD-REUSE-PATH-20261213

実装担当Codexは既存ローカル成果・現Runを保全し、次の安全な変更境界で既存P0/W1a/W1b/W2/W3/W4へ以下の具体実装を組み込む。別タスク群/新工程ID/新基盤を追加せず、実装済みは原本を回収、競合する古い順序だけ本節を優先する。

| 既存系統・ID | 実装対象・方式・依存 | 完成証拠（原試験を使用） |
|---|---|---|
| A C1/C2/D1/D3 | invocation-compiler.js selectSkills/resolveSkills/compileInvocation、tool-loop.js、read-only-tool-runtime(-base).js admission、role-contracts.js/tool-risk.js/skill-registry.js、既存Role Work Item。初期推薦と許可を分離、AIの追加要求を役割/phase/実ポート/範囲/承認で再選択し継続。許可外は拒否、必要なら適格専門役へ。既存E14/read-only-tool-loop試験で「未選択=禁止」の固定前提のみ是正し、不正役割/未実装/危険/権限外拒否は維持。 | R2/R4/R6/R7/E14/E13：初期未選択の適格Toolを実モデルが発見→認可→実呼出→結果利用、真正な禁止は拒否、不要呼出なし。 |
| B C1/C2/C3/C4/D3/E1/E2 | main.js/compose.yamlの既存adapter構成、workflow.js makeReadOnlyToolRuntime/searchKnowledge、read-only-tool-runtime-base.js knowledge.search、evidence-search.js/source-verifier.js/Evidence Registry。既存TGserverを維持、認可済みG-ACE Dev KBの実search/exactへの接続を追加、source identity/版/parent/id/原文digest/結果statusを保持。現Tool契約で表現できれば拡張し、不可の場合のみ最小追加。既存KB search/exactとCatalog原本を使用、親重複集約・段階取得・AI適合判断・実生成/設計/Debug利用。CHAT bridgeは監修証拠に限定、Lord正式接続のowner確認なしに転用しない。 | R1/R2/R4/R6/E06/E13：Lordの実callerから実KB→exact→必要実資産/設計→候補/成果→試験/独立評価。検索0件/接続不可/旧版/不一致/認可外/重複/既存同等能力の場合を区別し、実再利用量・削減工数/総時間を証拠化。mockのみでは受入不可。 |
| C C1/C3/C4/D1/E1/E2 | personal-development-api.js admitDirectPlan、command-module/work-graph.js、workflow.js collectPlanningEvidence/prepareGraphCandidate/continueRoleTask、runtime-packets.js graphPatchPromptView、role-work-item/model-step.js/continuation.js、work-graph-execution.js。既存直通経路と必要分業を使い、完成単位の生成/局所修正/試験/永続化/依存供給/親統合を完成。現L1535–1541の全canonical operations再要求は既存共通編集/積み上げ成果に整合させ、保存済み正常単位を再生成しない。形式違反のみを直す場合は意味再推論を不要にする。 | E01/E03/E04/E05/E08/E12/E13/E14/R6/R7：原要求の実候補、実wire/原文/Grammar/Parser/Validator一致、部分成功保全/局所Debug/復帰、親試験、独立review、実API成果。失敗Runの同条件再送・試験縮小禁止。 |
| C C4/E1/E2/A3/F2 | sandbox-verification.js collectCandidate/changesVerificationOracle、sandbox-artifact-provision.js、既存patch-core/Sandbox・実Tool。依存あり実Repo・正当な新test/変更・既存oracle保全を隔離環境で資格化し、必要実Tool/runnerを利用。既存E01と全実務能力を既存原試験に接続。 | E01–E07/E09/E13/E14/F2：対象言語の実候補・正常/異常・依存/lock・安全・独立holdout・実納品。4B最大2、9B排他等維持。E09原3/4物理同時条件の調停だけ別承認。 |

監修側の今回の資産試験は既存read-only CHAT bridgeの2 request/resultとCatalog原文照合であり、製品Run/Source/Runtime変更ではない。新開発開始・別学習・資産一括導入をせず、本体未達を上記3系統で実装・検証し、先に成立する依存部分を進める。既存16群/UI/storyを削除・延期しない（旧F1廃止）。合格済みの証拠と最新未push差分は区別。過去文書commit 3a9c9c0 のCI 5/5成功確認。正式受入値は維持。

### ModuleCatalog全80実Source追加照合

Catalog 79b58135d1680862b20dd9bc729105f23cf79241 の全80資産のsource/index.jsを取得、80/80 tree blob SHA一致、合計39,835 bytes（各213〜918 bytes）。全source本文確認。全80は入力済み構造/条件/数値を扱う小規模補助関数で、実外部取得・実Runner・永続化・モデル推論・実権限発行を一式提供するものではない。 Aはskill-binding-resolver/parallel-search-plannerの固定選択・一律検索方式を採用せず、既存Registry/WorkのAI追加要求を完成。Bは必要候補をexact取得し既存同等能力と比較、Code Scout/LSP/実Runner等を補助関数で置換しない。Cはcompletion-condition-builder、snapshot-rollback、model-tool-separation-adapter等の簡易契約を既存completion-gate/RunAuthority/patch-service/認可の代替にしない。残りの適合部品は原課題で選択・実試験し、既存IDの証拠へ反映。既存正当資産の直接利用は妨げない。

## 2026-12-13 能力最大化・資産再利用の具体実装是正 — LORD-CAPABILITY-REUSE-20261213

設計の同ID節を既存P0/W1a/W1b/W2/W3/W4と現行16ID（旧F1履歴）/原22試験へ適用。現行Codexの積み上げ実装・固定Run・ローカル差分を保全し、次の安全な作業境界で未実装の適合部分を統合する。実装済みであれば重複開発せず証拠を回収。新工程ID・別Loop・別状態・固定追加Gateは作らない。

| 既存工程/ID | 具体実装・依存・出口 |
|---|---|
| W2/P0 C2/D1/D3（全能力共通） | invocation-compiler.js selectSkills/resolveSkills/compileInvocation、tool-loop.js availableForSelection、read-only-tool-runtime(-base).js skillAllowsTool/admit、role-contracts.js、tool-risk.js、skill-registry.js、production-skill-procedures.js。現行keyword選択と実許可の結合を分離して推薦漏れを補う。既存Work Itemの追加要求/証拠/継続を利用し、role/phase/risk/scope/実Runtime/承認で再選択・認可・実行。旧role互換を維持、Lordの非障害開発でも適合Tool/Skillを利用。R2/R4/R6/R7/E14で初期未選択だが許可済みの能力取得、未許可拒否、不要呼出なし、実成果まで検証。 |
| W1a/W1b/W2/W3 C1/C2/C3/C4/D3/E1 | read-only-tool-runtime-base.js knowledge.search/authority.search/authority.github.read、evidence-search.js COLLECT_ONLY、source-verifier.js、既存LSP/KB/旧資産索引・ModuleCatalog接点（外部実体/契約は要確認）を必要情報供給に使う。既存Source/履歴/成果の同等機能と公開資産の適合をAIが判断し、採用した部品/方法を実生成・設計・Debugに接続。根拠/版/契約/実caller/試験を既存artifact/evidenceに残す。新検索Gateなし。R1/R2/R4/R6/E06/E13で再利用が成果に寄与し、独自再実装や調査反復を削減したことを確認。 |
| W2/W3 C1/C3/C4/D1/E1/E2 | command-module/index.js/work-graph.js scopedDevelopmentRequirementInventory/normalizeDevelopmentSelection/buildDevelopmentSelectionCandidate、workflow.js prepareGraphCandidate/continueRoleTask、runtime-packets.js graphPatchPromptView、role-work-item/model-step.js/continuation.js、work-graph-execution.js、completion-gate.js。既存単位積み上げを完成。原要求と外部契約を維持し、固定row/一括schema/重複prompt/全再生成/局所上限が実際に阻害する場合だけ当該契約を簡潔化・既存継続へ接続。機械検査と専門判断を混同しない。実wireで必要原文・出力・Grammar/Parser/Validator一致、保存成果・局所修正・依存供給・統合・親試験・独立review/API。R1/R6/E01/E03/E04/E05/E08/E12/E13/E14。 |
| W2/W4 C4/E1/E2/A3/F2 | sandbox-verification.js collectCandidate/changesVerificationOracle、既存patch-core/Sandbox/provisioner/AI Core。正当な試験追加・変更・依存あり実Repoの資格を完成し、Tool実行能力を広げる。既存安全・隔離・認可は維持。原受入の実候補・実試験・独立評価・納品・総時間を測る。4B最大2・9B排他等維持、E09原物理条件の調停のみ別承認。 |

監査基準 d62471ba577af1e677270ef5a29da0935b7236ee、全483blob索引確認。現行Sourceで確定：Compiler L145–163 は固定phase/foundationとkeyword/fitによる選択、L227–231/L243は選択SkillとTool admissionを結合。tool-loop.js L34も同選択を利用。read-only-tool-runtime.js L23–24/base L382–383は未選択Skillで拒否。base L455–477にKB/外部検索等の実行portあり（全caller/実配備は未確認）。旧role-contracts.js L17–22には障害修正中心の契約、Compiler L242等にphase上書きあり（一律障害必須とは断定しない）。work-graph.js L377–440に固定要求行・隣接group、model-step.js L63以降に補正、runtime-packets.js L106にprojection。実害の強さは実wire・Run/原試験で特定。旧Skill/Tool数を削らず実務効果を測る。新candidate-edit-strategy.jsは現HEAD treeに未存在、ローカル実装は未回収。全483本文・全履歴・全外部資産・現地実行の網羅監査は未完。監修側の変更は文書のみ。

## Lord — 全体再監査に基づく完成開発計画・具体実装計画 / LORD-COMPLETION-REPLAN-20261213

Master 2026-12-13 10:43 JSTの全設計・Source・記録網羅、開発計画/実装計画再構成の指示。製品目的・正式v1.3・#7662975065統合修正設計・4責務/7能力/現行16 ID（旧F1廃止）/22原試験/A〜G・既存認可/物理資源を保持。競合する旧実行順序/単発監修の解釈だけ本計画を優先。新基盤/別状態台帳/新しい受入IDは作らない。開発主体Codex、設計・独立監修GPT、Masterは利用者・必要承認。分業制Lordの生成担当が小規模コードを正確に生成、局所Debug、検証・保存、依存成果を次Workへ供給、統合できる共通能力を完成のクリティカルパスとする。E01反復による局所補修を主工程にしない。全能力の完成を捨てない。

## 1. 監査基準・事実/未確認
- GitHub PR115 HEAD 4e61e7b2d388aa57c8c225f71a00e89975831352（文書のみ、CI5/5成功、49046896306/49046896251/49046896262/49046896275/49046896249）。製品確認基準 f2938907947a13c2f39b7d5a404ccede02af09cf。PR base bb08aef1…、868 commitsの全9頁・868 SHA unique取得、251 changed paths取得。Issue41の全8頁775件unique・約202万文字取得。全記録/全diffの逐語・意味監査完了とは言わない。
- 全tree511 entries/483 blobs（非truncated）。既存LORD_COMPLETION_MAPPING_V1_3のM01〜M17索引481件一致、追加2件README_DEBUGAI_ARCHIVE.md・docs/LORD_COMPLETION_MAPPING_V1_3.mdはM01文書。全483 path分類。220 test paths、200非test実装系ファイル（拡張子分類）。主要49ファイルの本文を今回取得し接点/境界を抽出、workflow等の先行実読、旧設計資料と全索引を併用。全483本文の一括取得はTool上限で不成立。全動的caller/テスト意味/全外部Repo/現地実装の網羅監査は未完。最新未push差分が不可視であるため全Source監査済みを宣言しない。
- Notion設計/計画/技術監修記録（42fcdcf128e4812eb168e2027b2a90f2、42fcdcf128e4818c9e92d5e0f2273584、433cdcf128e481b9a2b5f8e53cdb8bfc）、GitHub設計/計画/完成mapping/Cursor mapping/API、旧CODEGEN_5V_RCCA_FOUNDATION/CODEGEN_RELIABILITY_DESIGN_DELTA/CODEGEN_SANDBOX_SNAPSHOT_DESIGN_DELTA/DURABLE-CONTINUATION等を照合。旧5V-RCCA/ModuleCatalog資産は再利用設計原本であり最新実装済みとしない。AI Core別所有PR12 477e5f8…候補の物理設定・model_gate・decision_inference/public/fernを確認、正式配備は未確認。
- 10:32 JST最新Codex報告：run_mxl51ctj_06c57064e6 BLOCKED/FINAL_ANALYSIS、OUTPUT_LIMIT 5072/2048 tokens、579.3s、候補なし。candidate-edit-strategy.js、Compiler/Workflow/Model Step/PatchService/Sandbox接続、48/48・62/62、Source/image/Health200は報告でありPRに新fileなし。以前の74/36/52/213、ast-grep限定rewrite、4装備、Recovery/Envelopeも同様。最新未pushコード/全回帰/実wire/実運用成果はUNKNOWN。E01各失敗・R2/R4/E03/W2/W3既存証拠を保持。E03 72a9fc7 C/D/A3成立、B終端UNKNOWN、W2 patch_246ce331…225試験保存・独立review未達、R4旧7区画8呼出/限定補正、R2旧原本を保持。正式0/4・0/7・0/16・1/22（E02限定）・0/7、旧F1廃止。最新報告の実装を否定も合格扱いもしない。

## 2. 完成開発計画（既存P0/W1a/W1b/W2/W3/W4の成果依存）
最優先はW2＋P0の共通生成/Debug/個別成果積み上げを垂直に完成。小規模コードを作れるかという単発試験から、分業・調査・既存資産を利用して正確な実装単位を継続完成する製品経路へ移行。次の順は対象作業の依存であって全体直列Gateでない。
1. 実装基準の同期（A1/B1/F2）：未push成果を通常PR115へ反映、固定Run/imageを保全。実Source/差分/実caller/試験/原本を独立確認。管理のみで終了しない。同期後に既存実装を再実装せず未達へ。
2. W2/C1〜C4/D1/D3/E1：今回の共通編集方式を個別Work生成に実接続し、機械統合・局所復旧を実装。旧5V-RCCAとModuleCatalogの適合資産を接続し、調査成果・依存・契約供給を必要単位化。並行可能なSandbox資格、実Tool・Debug、実予算を進める。E01完了をこれらの開始条件にしない。
3. W2/E2：共通経路で小単位の新規/既存編集/混在/複数file、保存E03/W2のDebug、正常成果保持/再開/統合を実証。小単位の完成→親責務の独立検証→最終候補のSandbox/Reviewer/APIへ。元E01条件も同一の共通経路で満たす。試験課題専用処理禁止。
4. W1a/W1b：R2/R4の既存原本・成果を再利用、必要不足だけ解消。調査能力の精度/性能と生成へのhandoffを実証。W3の設計8/計画9・独立review/相談は必要根拠が成立した部分から進める。W2全体完了待ちで止めない。
5. P0性能/W4：A3/D1/D2/D3、実物理4モデル/限定高速判断/実token/cache/資源を品質と同時評価。成立能力からGPT CHAT→GitHub→ServerTerminal優先・Cursor既存接続、後続Codex/汎用MCP（最後）へ、E08/E09/E12/E14異常・複合・相談/復帰→必要受入→認可済み正式配備/readback。旧F1は廃止。固定3/4物理同時E09の調停だけMaster承認。他工程停止禁止。
工期：現在の未push差分・共通生成実時間・残り原試験の実測がないため確定時間は捏造しない。Codexは小単位完了ごとに実elapsed/残依存/実測処理時間で次の見積を更新。長時間推論の待ちを追加再送で消費しない。Codexの逐次作業をGPT並列指示やLord物理並列に置換しない。

## 3. 具体実装計画（対象Source・契約・検証・出口）
### A1/B1/F2 基準・原本と実行所有
既存repo-policy、repository-snapshot、run-authority、scripts/live-runtime-readback.cjs、Host workspace/command/Artifact経路。編集前canonical git root/realpath/HEAD・許可path・build context/mount sourceを事前検査し/app overlayのみ編集拒否。既存live-readback固定8fileに加えて実変更path全hashとimage/CI/receiptを相関。保存Runの実送信/出力/拒否/候補/試験を取得、同一UUID再送なし。文書4e61e7b2を保全して通常merge/ff、強制pushなし。既存試験を必要影響だけ再実行。E08/E11/E14/F2。出力は再現可能な確定SHAと証拠参照。管理の全完了を他独立実装の待機条件にしない。

### C1/C2/D1/D3 小単位の高精度生成・情報供給
既存Command Module buildDevelopmentSelectionCandidate/validateWorkGraph/acceptance catalog、workflow patchPacketSource/graph candidate/prepareReadOnlyPatchCandidate/continueRoleTask、runtime-packets makePatchPacket/graphPatchPromptView、invocation-compiler、role-output-validator、role-work-item/model-step、報告新candidate-edit-strategyを接続。司令塔が原要求・受入・責務・必要依存を意味分解、確定済みscope/path/exists/operation/IDsの照合・組立は機械。AIは未確定部分の調査・作業方法・Tool選択/利用・生成・分析・修正・継続を主体的に遂行し、確定処理の機械化をAIの能力制限にしない。1file固定でも無意味な細分化でもなく、実装・検証できる責務/関数/依存単位。新規確定pathは本文、既存は一意局所差分、既知安全変換は構造Tool、全体再生成を既定にしない。必要Source/実caller/API/例外/受入/反証をLSP/AST/Scout/Researcher/KBから段階供給、確定原文/正規契約を保持、重複だけ除く。旧出力形式互換、生成形式/Grammar/Parser/Validator/実送信を一致。前回の不存在判定は旧patchPacketSourceにも存在、再実装しない。初回/Correction双方を同じ事実へ束縛。実tokenizer/chat template parity、contextとwalltime別、role-runtime-budgets/input-token-shadow/ai-core/command-model-gate。600s cap維持、3500入力/1000出力は代表目安で固定切捨て不可、実速度により単位調整。完全な出力単位だけ保存。出力枯渇/未知効果を成功化しない。試験は新規本文/既存差分/混在・不正path/存在衝突/不正応答・必要原文保持、旧契約互換、実wireと保存失敗再生。R1/R6/E01/E04/E05/E13/E14。

### C3/C4 個別成果の積み上げ（次の主実装）
既存work-graph.js supportsDevelopmentGraph L97–108/477–479、completion-gate qualifyDevelopmentGraphDelivery L154–183は単一最終candidate契約。維持し、候補task内部に既存Role Work Item/durable-store/RunAuthority/executeWorkGraphの必要既存機能を再利用。patch-engineer-work-item-adapterの汎用委譲を実生成単位へ接続。親Run/原要求hash/基準SHA+snapshot/plan rev/task/許可path+symbol/依存成果hash/入力binding/正規操作/前後hash/検証結果/receiptを既存immutable recordに束縛。個別Workを実モデル呼出→候補構成→静的/該当単位検証→保存→次Workに必要依存だけ供給。依存が揃わず単位試験不能なら保留、親責務で実検証する。単純な操作配列mergeだけでは未達。5V-RCCA L1 Part/L2 Feature/L3 Component/L4 System/L5 Application Systemは責務粒度の考え方、5段固定実行/新Runtimeを強制しない。Verified(A)+Verified(B)≠Verified(A+B)、親責務の試験を必須にする。
非重複fileは基準/依存一致で統合、同file非競合は最新中間hash・一意anchorで順序適用、重複/曖昧は影響単位だけ再計画、stale基準は旧候補不変・影響再資格、依存変化は該当後続だけ再資格。新規file修正は元create本文、既存fileは順序付きreplace。BOM/CRLF/LF/末尾改行/無関係bytes保持、scope/symlink/hash/権限を各単位と最終で検査。CAS/step receipt/unknown effect reconciliation。最終候補は元snapshotへの正規操作を既存PatchService/patch-coreで構成、hash/manifest/lineageを対応、同一hashで全必要試験・独立Reviewer・API delivery。新DB/Loop/scheduler/複数最終candidate禁止。実経路試験は別file/同file/競合/stale/依存変更/部分失敗復帰/重複なし/正常成果保持/最終hash一致。E03/E05/E07/E08/E12/E14。

### C2/C4/E1 実Tool・局所Debug・Sandbox
旧CODEGEN_RELIABILITYのCatalog候補 contextAwareContractCodegen/compileFeedbackRepair/semanticDiffReview/failureToTestTranslator/regressionTestGenerator/targetedRegressionStrategy/falsePassDetector、repository pattern/依存/同期patchset/test-impactを既存ModuleCatalog・KBから必要時取得し版/API/実試験/権限/適合を確認。実物未確認なら候補に留め同等既存機能優先。Aiderモデル別edit/Architect、SWE-agent編集/診断/局所修正、Agentless/AutoCodeRover局所調査、Codex apply-patch必要部品、mini-SWE-agent/Anthropic簡潔な制御・長期継続の既採用原理を実不足に適用。固定版/ライセンス/lock/hash/脆弱性/隔離、公開研究の成功率をLord実績としない。
既存patch-core preparePatchCandidate/candidateExpectedState/contractOperationsFromCandidate、sandbox-patch-candidate isolatedOperations/qualifiedCandidateFailures、workflow repairIsolatedSyntax、Tool Risk/Registry/read-only runtime/role-skill-runtime。既存Toolの実callerを接続し、ast-grep/ESLint/Ruff/Pyright/TS LSP/DAP等の適合診断を実候補で使用。限定Node rewriteを一般Debug完成としない。再現→原因仮説/反証→局所修正→正常部分hash保全→再試験→独立判定。AIは再現・診断・修正方針・Tool利用・実編集・検証結果分析を担当し、既知の安全変換は適合Toolで効率化する。許可・隔離・独立評価は保持する。非0終了/timeout/環境障害を分ける。保存E03/W2候補の正常結果を再利用し、不足のみ回収。
現sandbox-verification.js L25–38/95–108はoracle変更/依存ありを一律NOT_CONFIGURED、旧Runnerは固定5action。新規test(a)：旧oracle保全・追加test発見/実行・正常/異常と独立holdout。既存test変更(b)：原要求で認可、旧baseline/旧結果保持、独立意図/強度確認、弱体化拒否。依存あり(c)：固定manifest/lock/言語toolchain/資格付き依存asset/provenance/license、既存provisioner、任意install/plugin/network/host依存流用なし。Sandbox/sidecar/landlock/seccomp/receipt維持。JS/TS/Python等は必要実課題で対応Tool/Runnerを追加接続、実行資格のない言語を成功扱いしない。大Repoは許可treeを物理保持し必要symbolだけAI供給。8000files/256MiB等既存制限超過は明示、許可済み資源範囲で必要分割/別資格、勝手に緩和しない。実証：a/b/c正当候補と不正拒否、局所修正前red/後green/holdout、E01/R3/R5/R6/R7/E03/E04/E05/E07。成功候補の正規納品と承認付き適用を区別。

### W1a/W1b D3/E2 調査精度・協調
内部：read-only-tool-runtime-base initialInvestigationEvidence/dependency map、typescript-lsp、Scout adapter scoutRecoveryInput/ProofAcquire/continueCodeScoutWorkItem、evidence-registry。R2保存原本・不足span/実caller・依存契約を再利用、元role/model/revision binding、未探索明示、構造解析による必要原文・範囲選択、生成/計画へ実handoff。外部：evidence-search/Astera COLLECT_ONLY、source-verifier/TGserver KB、researcher adapter recoveryScope/requirement ledger/source-local 比較、scripts/review-saved-r4。R4既存7区画8呼出・旧応答を保持、f293890の単一active req wireを使用し不足条件だけ比較。一次資料・版/互換/ライセンス・矛盾・独立review、外部根拠の命令化禁止。調査だけの依頼はコード変更しない。R2/R4/E06、R2/R7品質維持30%総時間改善目標。
### W3 C1/C4/E2 司令塔・設計計画・独立評価・相談
Command Moduleの設計8/計画9別成果、work-graph/acceptance catalog、workflow boundedHypothesisFeedback/既存裁定、local-reviewer adapter source comparison/verificationScopes、completion-gate。W3既存3RESULT/未決DISPATCHED照合、R1要求分解・既存と提案区別、依存成果から設計/計画、R7正常/欠陥/誤合格/不足・元要求/原文/実試験hashで独立。E03のBとW2独立評価を保存証拠から必要不足だけ実行。難問のみ独立意見/反証→司令塔裁定→通常Work復帰、単純課題に全役強制なし。R1/R7/E12/E13/E14。
### A3/D1/D2 性能・物理と分業
roles.js/model-profiles/ai-core/command-model-gate/runtime budgets、Core PR12 existing model_gate/weights/compose/resource gate/decision_inference/public/fern。DeepSeek4B司令塔/causal/diagnoser、Qwen4B researcher/reviewer、MiMo9B scout/patch、DASD4B必要時司令塔。各1slot、4B最大2/9B排他、CPU6/High34/Max36、子3CPU/6,6,9,6GiB。E09の原3/4物理同時は矛盾未調停、許可範囲のみ実測・別承認。品質/速度は同一課題/同一モデル/原要求/独立採点で直接能力・適合Tool/Skill・新生成形式・分業handoff・局所修正/積み上げの寄与を区別。旧失敗停止時間は正常baselineとしない。実token/queue/TTFT/prefill/decode/総時間/再推論/再利用/cache cold/warm/CPU/RAM/OOM/swap/誤合格/GPT overhead。Jev/fern限定判断・棄却通常fallback、GGUF非互換装着や新規学習なし。E00/E09/E13。
### B2/A2/B1/E3/F2 実利用・配備
既存personal-development-api/http/chat develop lane/bin/debugai.js/bin/debugai-mcp.mjs/mcp/server.mjs、Host private receipt/artifact、GitOps。直接7能力と複合、診断のみ/候補のみ/適用認可、start/lookup/status/inspect/resume/成果/検証を同じRunで。既存能力の資格成立時に実GPT CHAT→GitHub→ServerTerminal・Cursor既存接続、後続Codex/汎用MCP（最後）を試験、受付/fixtureだけで受入しない。E10/E11/E12。E08/E14 restart/UUID/権限/異常/未知効果、正確なruntime/image/model/hash・既存互換・復帰。正式採用/配備は既存承認内、専用UIは対象外。共通APIは維持。

## 4. 全IDの実装・出口マッピング（原ID維持）
A1=受付/immutable request/復帰 E08/E14；A2=Cursor実成果・実利用後Codex・最後に汎用MCP E10；A3=4物理モデル E00/E09/E13；B1=GPT/GitHub/Host E11/E08；B2=直接7能力 R1〜R7/E10/E11；C1=司令塔/設計計画/相談 R1/E01/E04/E05/E12；C2=Prompt/role/Skill/Tool/実送信 R1〜R7/E00/E09/E14；C3=個別/全体Loop/積み上げ/復帰 E07/E08/E09/E12/E14；C4=生成/Debug/Sandbox/独立評価 R6/R7/E01〜05/E07/E12；D1=物理/性能 E09/E13；D2=Jev/fern E13；D3=内外調査/Context/cache R2/R4/R7/E06/E13；E1=corpus/holdout/実検証 R3/R5/R6/R7/E01〜07/E12〜14；E2=7能力/相談 R1〜R7/E01〜07/E12〜14；E3=利用入口 E10/E11/E12；旧F1=廃止（履歴ID）；F2=正式反映/復帰 A〜G。各IDの既存Source/test名は統合mapping§5・Cursor mappingに保持し、今回の具体関数/接続を追加。新IDを作らない。

## 5. 全22原試験・総合完成（実行の重複なし）
R1司令塔全要件/依存、R2実Source/契約/影響、R3仮説/反証、R4版別一次資料、R5原因oracle、R6新規/修正実差分/機能回帰holdout、R7正常/欠陥/誤合格/不足独立review。E00四モデル、E01原CLI全条件（負/0/正・なし/非整数/過剰・新規test/既存保全・非適用・Sandbox/Reviewer/API）、E02既存限定合格保持・変更影響だけ再資格、E03旧L4/L5複数file Debug・red/green・oracle/holdout、E04実API正常/異常/認証/timeout、E05責務分離/互換、E06公開技術採用、E07同一Run修正、E08通信/再起動復帰、E09独立依頼/競合/物理資源（原条件調停未決）、E10 Cursor・後続Codex/MCP段階別実利用、E11実GPT GitHub、E12複合/相談、E13品質付き高速化、E14異常/拒否/復帰。原文/原oracle/受入条件を縮減しない。A物理、B全能力・協調、C指定経路の段階別受入、D実開発、E安全継続、F性能、G正式配備。正式本体4/4・7/7・16/16・22/22・A〜G全成立、旧F1廃止。
旧16装備群 #7661531374 と #7661607935 HP/UI/storyを維持（日本語要求/内部調査/全対象言語/テスト/性質試験/API/UI/DB/Host/CI/分散ログ/DAP/AI性能/セキュリティ/案件専門/再利用）。既存資産→旧資産→公開適合資産→不足実装の順、Tool/Skill数でなく原課題の能力効果。UI/Storyはmock/隔離実Backend/staging/emulation/実機/実人間を区別、未確認視覚の捏造なし。全装備を常駐/一括導入しない。

## 6. 実装担当と独立監修の出口
各実装単位は原設計§/17 ID→Source関数・最新SHA→実caller→実試験→実モデル/実成果→残条件を既存Current/mappingへ結合。設計確定/実装/接続/コード検証/実用検証/正式受入の6状態、UNKNOWNとNOT_ACCEPTEDを区別。実試験の品質は元要求欠落0・許可外変更0・重複効果0・誤合格0・正常成果保持・実独立評価。生成単位の初回成功/局所修正後成功/呼出/時間/生成Token/統合失敗/復旧再利用、親責務・最終成果の成功を区別。同一障害反復/実予算不足/精度悪化なら保存証拠から方式を変える。テスト弱体化/固定解答/過去green流用/新規起動の反復禁止。最新Sourceと証拠を同期できなければ該当監査だけUNKNOWN、独立可能な実装は継続。E09仕様調停・正式配備等の真の承認だけMaster。Codex報告の次作業を採用しC3/C4積み上げを実装、共通編集方式をその各単位に実利用。次に実Tool/Sandbox/Debug/精度実証、成立部分のW1/W3/W4へ進む。監修側製品Source/Runtime変更なし。最新ローカル差分取得後に初めて全差分独立監査を完結できる。

[同期統合原文 #7663986023](https://github.com/seigo-gace/debug-ai/issues/41#issuecomment-7663986023) / [完成実装計画 #7663926396](https://github.com/seigo-gace/debug-ai/issues/41#issuecomment-7663926396)。既存文書の旧実行順・残作業表は履歴とし、本改訂の実行契約・残作業を優先。原受入と全既存成果は維持。

---

## 2026-12-13 統合実行差分 — LORD-INTEGRATED-COMPLETION-20261213

同IDの正式修正設計を既存P0/W1a/W1b/W2/W3/W4・17 ID・原22に適用。新工程ID・試験ID・管理基盤を作らない。次表のStepは実行優先と出口であり全体直列Gateではない。現在の実行中Run/固定imageを保全し同一Run終端、既存有効成果を再利用。Masterの技術操作不要。Codexが実装実行、GPTが最新差分・原本・独立監査、仕様調停だけMaster。

| 段階/既存ID | 実作業・Source接点 | 出口/原試験 |
|---|---|---|
| Step0 A1/B1/F2 | Host canonical checkout/compose build context、最新ローカル差分を既存PR115へ通常push（docs差分を保全）、実Source/image/Run/実試験原本のhash/receiptを照合。/appのみ編集を禁止。213/213・4装備・glob/検証文修正は報告として回収、確認済み再実装なし | 対象作業の基準一致。E08/E11/E14/F2。進行Run中断なし |
| Step1 C1/C2/C3/C4/D1/D3/E1 | Command Module/Compiler/packet/実token budget、局所生成/編集、既存Tool実dispatch、Sandbox 3資格を実際に必要な課題へ接続 | 原要求欠落0、実token/time余裕、短い新規本文＋既存差分の実モデル成功、正常部分hash保持、Sandbox a/b/c実通過と不正拒否、同品質性能改善。R1/R6/R7/E01/E03/E07/E13/E14。重複推論不要 |
| Step2 W2 C4/E1/E2 | 現E01終端回収、失敗なら保存原本から局所原因→非推論/限定検証→変更後必要な新UUID。同一原要求、既存候補活用。保存E03/W2候補でDebugを完成 | E01全原条件/実Sandbox/独立Reviewer/API、R3/R5/R6/R7/E07実成果。先行成功を再実行しない |
| Step3 C3/C4/D3/E1/E2 W1/W2 | 個別Work積み上げ、同file競合/基準SHA/部分失敗/再開/最終hashの設計契約を実装。必要Skill/Toolを実課題に適用 | E02保全、E03/E04/E05/E06/R2/R4、複数fileの統合・独立holdout・依存資格・失敗単位のみ再実行 |
| Step4 C1/C2/C3/D1/D2/D3/E2 W3/W4 | 設計8/計画9項目、難問相談、全能力・継続・異常・性能。E09は許可範囲のみ、原物理条件の調停は別承認 | R1〜R7/E08/E09/E12/E13/E14。E09該当正式受入までに調停、それ以外を止めない。R2/R7既存30%目標は維持 |
| Step5 A2/A3/B1/B2/E3/F2 | 成立能力から実GPT CHAT→GitHub→ServerTerminal・Cursor既存接続、後続Codex/汎用MCP（最後）へ接続。正式採用/配備/readback/復帰 | E00/E10/E11・全4/7/16/22/A〜G本体、旧F1廃止。既存認可/配備境界維持 |

直近はStep0を対象差分だけ実施し、Step1/2の実行可能部分へ直結。E01の無条件反復禁止、既存R4/E03の保存成果とR2/W3を独立して進める。P0全完了・管理/記録を開始条件にしない。共通修正の実証を原試験で兼ねる。Codexの逐次実装を3物理推論に置換しない。

### 性能・進捗・リスク
現baseline（Codex報告）E01 UUID 8e0f1a2b-3c4d-4e5f-9a6b-7c8d9e0f1a2b / run_mxl1bkwe_f83dae0a1f、MiMo9B、6010入力/1691途中出力、336/264秒、600241ms 503キャンセル、未完成、実Source/原受付原文未独立確認。E03 run_mxeht22z_1319cdcffe、限定評価72a9fc7、C/D/A3条件成立・B終端UNKNOWN、全性能UNKNOWN。保存原本からまず回収し、不足のみ測定。各測定にdate/SHA/model/量子化/資源/原要求/hash/Run、成功率、形式成功率、実token、cache cold/warm、queue/TTFT/prefill/decode/総時間、呼出/再修正、成果再利用、誤合格、CPU/RAM/OOM/swap、GPT Tool/Context/時間を記録。失敗停止値を正常完了の性能ベースラインとしない。既存E13・原品質を使う。
既存mappingの各機能に設計確定/実装/接続/コード検証/実用検証/正式受入の6状態を証拠と別々に付与、未確認UNKNOWN。最新Source未反映なら新しい実装・実用を合格扱いしない。原22の既存状態とE02限定受入を保持。別台帳や割合の推測なし。

| リスク | Owner・判定時点・対処/代替 |
|---|---|
| SHA/image不一致 | Codex、対象編集/実試験前。canonical checkoutと全変更hashのreadback。GPT独立照合 |
| Sandbox未資格/試験弱体化 | Codex、該当候補受入前。a/b/c資格、原oracle/独立holdout保持。未資格は正当な隔離経路の不足として扱う |
| 情報欠落/予算超過 | Codex＋GPT、推論前/結果時。原要求/契約/実token、必要原文の再取得・分割、同条件反復禁止 |
| 編集破損/統合競合/部分失敗 | Codex、個別保存/統合時。hash/一意/依存検査、旧候補不変。既存Patch Coreへ局所fallback、競合Workのみ直列 |
| 公開資産不適合 | GPT選定/Codex実資格、導入前。固定版/license/lock/hash/security。既存同等能力で足りれば追加なし |
| 物理競合/E09 | GPT設計・Codex計測、実dispatch前。4B並列悪化なら単独、9B排他、3/4物理禁止。E09調停のみMaster |
| 高速化不成立 | Codex/GPT、E13比較時。cache/grammar/Jev/fernは適合しなければ通常経路。単純課題には全文、小さい差分成功時は差分 |
| 誤合格/長期化 | GPT独立監査、各実成果・次投入前。実質進捗なし/同障害再発/品質悪化で原因別方式変更。固定期間で全面巻戻しなし |

装備P0/P1/P2は同ID設計§6と先行16群の優先に従う。工数は最新差分と実測から見積、未測定はUNKNOWN。未完成の別製品待ちを作らない。

[正式統合差分・原文](https://github.com/seigo-gace/debug-ai/issues/41#issuecomment-7662975065)。

---

設計：[LORD_DESIGN_V1_3.md](./LORD_DESIGN_V1_3.md)。本計画は現行16作業ID（旧F1廃止）、22原試験、A〜G本体を対象とする。実行状態・証拠・認可は[Current #41](https://github.com/seigo-gace/debug-ai/issues/41)と[PR #115](https://github.com/seigo-gace/debug-ai/pull/115)で管理する。

## 1. 実装単位・依存・成果

| ID | 優先/関連接点（工程完了待ちではない） | 実装・接続対象 | 完成・試験 |
| --- | --- | --- | --- |
| A1 | P0、C3 | 既存UUID受付/lookup、RunAuthority、Goal原文/対象/受入/状態、衝突・復帰、同一Run指示receipt | E08/E14、C/E |
| A2 | Cursorは既存経路で当該能力の資格成立後、Codex/MCPは本体実利用後 | Cursor既存認可済み接続、後続Codex/汎用MCP（最後）、実成果回収 | E10、C |
| A3 | P0 | 4物理モデル・単独API、実ID・profile・資源・DASDロード/解放 | E00/E09/E13、A |
| B1 | P0、A1 | 既存GitHub/Host private request・receipt/artifact、同一ID実委任と回収 | E11/E08、C/E |
| B2 | W1〜W3の成立部分 | 7能力の明示直接入口・実成果・依存成果利用、4責務統合 | R1〜R7/E10/E11、B/C |
| C1 | P0、C2/C3/C4 | Command Module、Goal/Work契約、原受入対応、既知graphの機械構成、意味設計・計画、難問相談/裁定 | R1/E01/E04/E05/E12、B/D/E |
| C2 | P0、A3 | 固定master/System/動的指示、Manifest/Rule Plane/Guardrails、role/phase/Skill/Tool/物理profile選択、実送信binding | R1〜R7/E00/E09/E14、A/B |
| C3 | P0、A1/C1/C2の成立部分 | 全体/個別Work・Loop、State Capsule、field directive/再計画/再修正、qualified progress、未知効果・復帰 | E07/E08/E09/E12/E14、B/D/E |
| C4 | W2/W3、C1/C2 | 実候補/隔離試験/独立レビュー、失敗修正、相談後実作業、適用承認・完成 | R6/R7/E01〜E05/E07/E12、B/D/E |
| D1 | P0、A3/C2/D3 | 実推論・独立作業・競合隔離、性能/資源計測・30%改善目標 | E09/E13、A/B/F |
| D2 | P0、D1と並行 | 既存JCV/Jev/fern互換限定判断・棄却/通常推論、適合実測 | E13、F |
| D3 | P0/W1、C2/C3 | LSP/Source/Astera COLLECT_ONLY/KB、証拠/Context/Memory/handoff、必要原本・実token/cache・定型Tool処理 | R2/R4/R7/E06/E13、B/F |
| E1 | 各能力と並行 | 実Repo/既存corpus、原22課題、公開/独立holdout、実証拠と意味評価 | R3/R5/R6/R7/E01〜E07/E12/E13/E14、D/E |
| E2 | W1〜W3 | 7能力・4責務の実モデル成果/独立採点/直接利用/継続、相談統合 | R1〜R7と対応E、B/D |
| E3 | GPT優先・Cursor既存経路、Codex/MCPは実利用後 | GPT CHAT→GitHub→ServerTerminal優先・Cursor既存接続・本体実利用後Codex/汎用MCP（最後）の実成果・回収・継続 | E10/E11/E12、C/D |
| F1（廃止・履歴ID） | 現行対象外 | 専用アプリの実装なし | 受入対象外 |
| F2 | 配備前受入・正式反映認可後（最終受入はreadback後） | 正式採用/移行/配備/実機SHA・image・model hash・設定readback・安全復帰、既存利用者互換 | A〜G本体、16/16・22/22 |

## 2. 並列工程と成果

Codex実装は一作業ずつ逐次。Lord内部の独立可能なWorkは正式設計の並列契約に従い、共有ファイル・実依存・資源・対象書込競合を調停する。成立済み能力・証拠を後続へ供給し、全工程一斉完了待ちを設けない。§1の関連接点は相互統合先であり、ID同士の循環した完了前提ではない。実行順序は次の成果依存で決定する。

- 受付・既存永続状態・物理実行・固定契約の成立部分を起点に、必要なWork契約と実行/復帰を接続する。調査、候補生成、独立検証、性能計測は成立済み入口から並行できる。
- 内外調査の相互依存はない。必要根拠が取得できた時点で設計/計画・生成/Debugへ渡す。独立レビューは検証対象が揃った単位から実施する。レビュー未受入でも隔離候補と試験準備は進められるが、正式適用には必要独立評価を要する。
- 複合実行・難問相談は必要な個別成果から接続し、当該能力を受入した利用入口から実利用を開始する。正式採用・配備は配備前に必要な受入と認可に依存する。E10/E11の入口実証は当該能力の実モデル資格と隔離実行の認可成立後に行い、E10原文の「本体実用受入後」はその前提を指す。正式反映後のreadback・復帰は最終完成条件であり、配備前の開始条件にはしない。旧F1は廃止。

| 工程 | 実装・実利用の順序 | 成果と終了判定 |
| --- | --- | --- |
| P0 共通制御（A/B） | 既存Manifest/Rule Plane/Compilerの実適用、Goal/Work契約、親子Loop、現場判断・再計画・State Capsule・実質進捗と復帰 | A1/C1/C2/C3、E08/E12/E14。構造検証と実効果・実送信の対応 |
| W1a 内部調査（C） | 既存LSP/Source/依存取得→必要原文投影→実モデル意味評価→独立確認 | C2/D3/E2、R2。実caller/依存/影響/契約の根拠 |
| W1b 外部調査（C） | Astera/KB原本・条件別独立一致→不足取得→実モデル比較・採用・独立確認 | C2/D3/E2、R4/E06。版・根拠・実採用 |
| W2 生成/Debug（D） | 実caller/仕様→既存候補または必要生成→実再現/機能・回帰・holdout→独立評価→必要再修正/承認済み適用 | C4/E1/E2、R3/R5/R6/E01/E02/E03/E04/E05/E07 |
| W3 設計/計画/レビュー（D） | 必要調査→設計8項目/計画9項目の実成果→独立評価→必要修正、難問相談・裁定・通常復帰 | C1/C4/E1/E2、R1/R7/E01/E04/E05/E12 |
| P0 性能（E） | 物理profile、実token/出力余裕、固定prefix/cache/Thinking/Schema、Jev/fern限定判断、同課題実測 | A3/D1/D2/D3、E00/E09/E13 |
| W4 統合・配備（E） | 成立能力のGPT CHAT→GitHub→ServerTerminal・Cursor既存接続、後続Codex/汎用MCP（最後）利用→複合/相談→安全・復帰・性能受入→正式採用/配備/readback | A2/B1/B2/E3/F2、E08/E09/E10/E11/E12/E13/E14、全本体受入 |

## 3. 実装基準と残作業

製品基準：[43704ee](https://github.com/seigo-gace/debug-ai/commit/43704ee1550e3345e3811c6bf409241694a12bd0)。固定master、既存Graph/永続状態・field directive・候補/試験・CLI/MCP互換を再利用。基準CI 7チェック成功、Verify 1874+125=1999/1999（[実行](https://github.com/seigo-gace/debug-ai/actions/runs/48685024647)）。fixtureは実モデル受入ではない。実行の詳細・保存証拠は[対応表](./LORD_CURSOR_MAPPING_V1_3.md)・[実装Current](https://github.com/seigo-gace/debug-ai/issues/41#issuecomment-7605828535)。

| 既存系統 | 完成のための最小残作業 |
| --- | --- |
| P0 共通/C3/C4/B2 | 既存API・Graph・候補・継続を実利用し、回復可能な未達→次作業、要求別成果/依存/個別受入、同一候補→既存承認・適用・再試験・独立最終判定の不足のみ接続。固定3task deliveryの再計画互換、field directiveと実送信の適用、必要Skill選択は実要求で問題が出る箇所を修正。E07/E08/E12/E14 |
| W1a/W1b | R2の既存LSP/source/caller/依存・R4のAstera原本とNode試験を再利用し、必要根拠の意味評価・原文・版/条件の不足だけ補う。必要時既存KB、実tokenに応じた取得/文脈/集約改善。R2/R4/E06 |
| W2 | 保存候補246ce331…と実caller/function export・機能/holdoutを使って意味誤判定を是正。旧L4/L5を含むE03既存課題・原因oracle、R3/R5/R6、E01〜E07の実成果を成立させる。候補/適用/完成を区別、既存E02限定合格保持 |
| W3 | 保存設計8項目のunknown2点を解決、既存事実と新提案を区別し、計画9項目・独立評価へ。R1/R7/E12、必要時のみ難問相談→裁定→通常実行 |
| P0 性能/W4 | GPT CHAT→GitHub→ServerTerminal優先、Cursor既存接続、実利用後Codex、汎用MCP最後を段階別に実利用、既存Jev/fern・cache・生成高速化を品質/資源付き実測で選定。認可済み正式採用・配備・readbackへ。E00/E09/E10/E11/E13/E14、A〜G |

上記は§1の既存ID/§2の工程を進める実作業であり、新しい工程・試験ID・管理機構ではない。5系統は開発対象の分類でありCodexの並列作業指示ではない。一作業ずつ実装・試験・評価・修正し、確認済み成果を引き渡す。P0全完了、資料/制御/KB棚卸し、全旧資産の再評価を開始条件にしない。既存制御層・Claude概念（個人利用ミラーを含む）・公開資産・旧KBは、実際に不足を補う場合だけ使用する。新学習・教師・新DB・新scheduler・無関係な最適化なし。保護評価、認可、原受入を維持する。正式受入の現状はCurrentで管理（既存E02以外未受入）。

**E09未決**：原1/2/3/4モデル実推論時間重複と4B最大2/9B排他が競合する。許可範囲の実測・他工程は継続し、3/4同時の正式受入だけ未決とする。原条件を変更せず、安全設計・正式仕様調停に従う。

## 4. 実践試験（原22件）

実モデル、既存Skill/Tool、実Repo snapshotまたは既存Sandbox課題を使用。各試験は原要求、基準SHA、実物理ID、Run ID、実差分hash、実コマンド/結果、原本・証拠ID、独立評価に対応付ける。必要な場合に実weight/config、Host SHA・Runtime/image、候補/適用receipt、反映後revisionを区別して既存記録へ対応付ける。旧E02の正式隔離受入は保持し、今回の未取得モデル/Artifact原本はUNKNOWNとする。新たな適用性の証明なしに最新版全体の実機合格に転用しない。旧L4/L5の未達をE03から除かない。Source CIは対象SHA・Run/Job・結論・取得時刻と結び付ける。試験用fixture・候補検証・適用後実証を別に評価する。原課題・判定を保持し、既存有効証拠は変更影響に応じて再利用する。各R試験の実モデル成果を対応能力の直接利用で確認し、成立した調査・診断・生成・独立評価の成果を依存先へ供給する。

| ID | 入力・実行 | 合格判定 |
| --- | --- | --- |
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

### 4.1 共通の統合判定（既存ID内）

| 対応ID | 具体的な追加照合（試験件数は同じ） |
| --- | --- |
| R1/E01/E12 | 設計8項目と計画9項目を別成果で判定、原要求と個別受入・成果・検証の対応。固定共通/役割/現場指示の実適用。単純依頼の不要な再分類/相談なし |
| R2/R4/E06 | 既存LSP/実Source/条件別Astera原本・版・独立出典、必要範囲・意味品質、選択Skill/Toolと実観測一致。必要時の既存KBは元記録・適用条件・原本・出所・検証水準の照合、古い/不適合/未検証知識の区別、既存Toolの実取得・限定投影 |
| R3/R5/R6/R7/E01〜E07 | 原要求・実caller/候補hash・修正前再現/修正後機能・回帰/独立holdout、原因oracle・解決案・仮説反証、既定の正常/欠陥/誤合格候補全件の正しい独立判定、重大な根拠矛盾・誤合格0。必要な再修正taskへの認可済み現場判断、独立review非介入。E02の既存合格保持。E03の旧L4/L5課題/原因oracle/独立holdoutを現行能力へ対応。個別候補のみ/診断のみ/調査のみ/独立評価のみの成果完了と適用要求の厳格完成を区別し、必要な全経路を既存receipt/inspectで確認。候補提出を適用済みとせず、適用依頼を候補で終了しない |
| R1/R7/E12 | 必要専門視点を実呼出し、独立提案/反証/裁定→通常graph→実行・実試験・独立review→全要求完遂。相談と正式独立評価を区別。汎用基礎と専用制御の両方を確認 |
| E08/E14 | 既存制御層の受付・委任・材料・Tool前後・再開・完成境界の実適用、KB/外部データの命令/権限昇格拒否、保護評価漏出なし。action発行前後・observation確定前後の通信断/再起動、同一UUID/Run・原要求・対象・計画版・状態・証拠復元、指示ID重複/異内容/世代/権限/着手競合、復旧後の追加指示/実適用receipt、未知効果重複0、局所停止・出力枯渇・失敗から未達選択 |
| E00/E09 | 実identity/weight/モデル切替、DASDロード/解放、独立Work実時間重複・空き枠補充、失敗/回収待ち/承認待ち時の独立完遂、競合のみ直列化、CPU/RAM/pressure/速度/OOM/kill/swap、物理推論重複は別測定。3/4同時条件の未決は§3 |
| E10/E11 | GPT CHAT→GitHub→ServerTerminal優先、Cursor既存接続、実利用後Codex、汎用MCP最後、共通APIで実依頼→成果/検証→必要継続を同一IDで確認 |
| E13 | 同原課題・モデル・量子化・資源・独立品質の比較。実送信token、推論回数、queue/TTFT/prefill/decode/cache/総時間/資源、Jev限定判断/通常判断・生成高速化、通常/難問相談の解決効果。R2/R7の30%目標は改善目標 |

E01〜E12は必須実践、E00/E13/E14は構成・性能・異常系。正式受入は実成果と独立判定で行い、fixture・形式・CI・受付のみは実機受入証拠にしない。

## 5. 完成と工期

4責務・7能力の個別成果契約、現行16作業ID（旧F1廃止）、原22試験、設計A〜Gの本体部分、難問相談、既存高速化、GPT CHAT→GitHub→ServerTerminal優先・Cursor既存接続・本体実利用後Codex/汎用MCP（最後）の実利用、正式採用・配備・実機readback・復帰の成立を完成条件とする。個別能力の限定利用は必要受入と認可の成立範囲とする。旧F1は廃止し、実装・受入を行わない。

工期は残存推論・実装・実試験・認可・配備の実測と依存関係によりCurrentで管理する。既定の管理目標と実績はCurrentで管理する。実装担当は既存完成条件に直接つながる成果単位を進め、監修は実Source・CI・実Runtime・実モデル・実成果の区別と不足の原因から次作業を指示する。認可待ち等で独立作業を止めず、正式受入の照合だけを独立開発工程にしない。
