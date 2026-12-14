# Lord — 製品設計 v1.3

> **2026-12-14 最新正本への移行**： [製品設計 v1.4](LORD_DESIGN_V1_4.md)・[開発計画／全16ID・22試験対応 v1.4](LORD_DEVELOPMENT_PLAN_V1_4.md) を優先する。本v1.3本文は履歴および非競合の詳細仕様・試験・証拠として保全。旧工程・共通知的実行・資源固定等の競合記述は現行命令ではない。4モデルの推論能力→個別実用化→追加装備→統合。実装・受入状態は Current #41 を参照。


**Master確定・2026-12-13 16:29 JST 実装順序訂正**：Codexは並列実装を行わず、一作業ずつ実装→試験→評価→修正→次作業の逐次開発とする。GPT監修側の並行調査・Lord内部の正式Work並列/物理推論制約とは別。現在の次作業は第2工程「B：知識・資産再利用」（C1/C2/C3/C4/D3/E1/E2、R1/R2/R4/R6/R7/E06/E13/E14）。第1工程のコード生成・Debug・復帰成果を保全し、Bの実装→実利用→評価→修正を優先。残るSandbox/実モデル納品は消さず、B完了後に成果依存で一つずつ進める。Bに必要な既存Tool/検証の最小修正は同工程内で行う。既存文書のA/B/C・複数系統・独立実装の並行表現はCodexへの並列実装命令ではない。旧命令#7668146512の順序・並列指示は本訂正が優先。

第2工程では、(i) Codex自身が実装に内外資産を採用して時短・品質向上すること、(ii) Lord自身が学習済み知識から必要能力/資産を判断し、既存Repo/成功成果/Dev KB search/exact/ModuleCatalog/Astera/TGserver・公開コード/設計/研究/Skill/Tool等を取得・適合・実利用して実成果を返すこと、を区別して双方完成させる。既存Registry/Compiler/Tool Loop/Work/Evidenceを第一候補に、Agent Skillsの段階開示（https://agentskills.io/specification）、OpenAI Agents SDKの必要時Tool検索（https://openai.github.io/openai-agents-python/ja/tools/）、Aider repo map（https://aider.chat/docs/repomap.html）、SWE-agent ACI（https://swe-agent.com/latest/background/aci/）等の既存原理・公開実装を実不足ごとに比較し、有用部分を再利用。外部API/SDK丸ごとの追加や有料実行を要求しない。既存KB原本search/exact証拠（#7666134153）とCatalog全80実Source確認を再利用。既存コード生成/Debugもast-grep接続・回帰のみで能力完成とせず、実課題・実モデル・独立評価・同品質の総時間/手戻り比較で効果を検証し、不足のみ後続逐次修正。新基盤・全資産投入・固定検索Gate・再学習・権限拡大・全成果再生成は禁止。

**Master確定・2026-12-13 16:12 JST 利用経路と優先順位の改訂**：Lord専用アプリ（旧F1）は延期ではなく設計・実装・受入対象から廃止する。旧F1 ID・履歴は追跡用のみ、現行16作業IDを維持し新IDを作らない。最優先は本体4責務/7能力の実用完成とGPT CHAT→GitHub→既存ServerTerminal→Lordの実利用・同一Run成果回収。Cursorは既存認可済み接続経路を再利用して利用可能にする。Codexからの利用も追加するが本体実利用成立後の最終統合工程とし、汎用MCPとしての実利用・資格確認は最後に行う。既存MCP/API/CLI/通信機構・互換性は保全し、必要な既存接続利用を妨げない。新規専用UI/アプリ、独立VS Code入口等は要求しない。他製品のUI開発能力は維持する。E10/C/A2/E3の接続受入は上記順序へ変更し、MCP/Codex未完を本体実用化の先行条件にしない。原22試験の識別子と他の受入条件・安全認可・資源・既存成果は維持。競合する旧記述は履歴であり本決定が優先。

**製品設計の最上位原則（Master 2026-12-13 11:14 JST訂正）**：AIの膨大な学習済み知識、未知の状況に対する柔軟な判断、推論・発想・応用・自己修正・専門協調を最大限活用して実成果を完成させる。プログラム・Prompt Work・Skill・Tool・KB・Agent Loop・検証・資源調停は、この能力を引き出すための周辺装置である。AIを固定分岐や定型処理に押し込めること、AIの仕事を意味判断だけに限定すること、機械化率・規則遵守自体を目的化することは設計目的に反する。AIが原要求に沿って必要な方法を発見・比較・選択し、許可済みToolを使い、観測に応じて仮説・計画・実装を修正できるようにする。プログラムは確定情報・反復作業・実行・検証・状態保全・安全境界を正確かつ効率的に支援する。何を機械化するかは実成果の品質・速度・柔軟性への寄与で決める。能力最大化と効率化は一体であり、AIが学習済み知識を横断的に組み合わせ、未知の問題に対して仮説・方法・Tool・協調相手を自ら選択し、実行結果から方針を更新できる余地を確保する。効率化は必要な思考や試行を削ることではなく、重複情報・再取得・再生成・不要な呼出・待機・形式変換・手戻りを減らし、実成果完成までの総時間・資源と品質を改善すること。単純な仕事を短い経路で処理できることと、難しい仕事に必要な探索・推論・実行を許すことを両立する。AIの知識は事実の保証ではなく、必要な実証拠と独立評価で確かめる。既存の認可・安全・全要求・物理制約は維持する。以下の各節をこの原則で解釈する。

## 2026-12-13 実行契約・受付停止の根因是正（既存ID内、Source基準49e2288d）

旧AGENTS.mdのDebugAI目的・October必読契約を歴史化し、Lord正式3正本とCurrentを実装入口に統一する。共通安全契約・所有権・旧資産・履歴を保全する。

**能力と実行契約**（C2/C3/D3/E1）：初期選択と後続追加要求を分離する。Tool Runtimeの実装、役割・Skill契約、作業範囲、risk、認可、実効状態を既存Registryと所有者で照合し、必要な能力だけを選択・追加・実行する。選択漏れを権限拒否と混同しない。直接取得不要な証拠は既存親Workの真正な受領で満たせる。未実装ポートを架空登録せず、既存PatchService/証拠/検証経路を再利用する。選択追加は同一Work/continuationに保存し、通常Loopと個別Workの補足要求で整合させる。保護操作・独立性・変更範囲・未確定effectの再実行禁止は維持する。

**取得可能な不足の継続**（C1/C3/D3）：scoped開発のNEEDS_EVIDENCEを、取得不能な前提と、現存する認可済み調査で解決可能な前提に区別する。原要求・未解決義務・対象scopeを保持し、独立して実行できる調査を既存Work Graph/RunAuthorityで先行、真正な証拠から同じ依頼の計画を更新する。既存design/planningの取得経路を再利用し、全体を無条件PLAN/COMPLETEへ昇格させない。依存する生成・適用は解決まで保留。取得不能時も独立作業を失わない。同じ入力の再推論のみで取得を代替しない。

**情報・生成効率**（C2/C3/C4/D1/D3）：Researcher選択だけで外部取得を必須化しない。明示外部調査、必要な一次資料・鮮度・未解決事実に従い既存検索を実行する。取得済みの有効証拠を再利用し、内部/KBで充足する場合は不要な外部呼出しをしない。同一role/dependencyのみを理由に異なる調査を巨大化させず、実測上適合する粒度で積み上げる。固定step/byte/timeを一律緩和するのではなく、実効進捗・残量・独立作業・局所修正を既存継続機構で扱い、重複検証・再生成を除く。物理・費用・承認・全原受入に変更なし。

## 2026-12-13 資産再利用実経路・全Source照合 — LORD-REUSE-PATH-20261213

既存最上位原則・LORD-CAPABILITY-REUSE-20261213を実caller調査と実検索で具体化する。旧17 ID（現行16・旧F1廃止）・原22試験・A〜G、16実務能力群、UI/ロープレ/story (#7661531374/#7661607935)、旧F1廃止、認可・安全・物理枠・独立評価を全維持。既存の現Run/個別Work積み上げを停止しない。

- AIの学習済み知識からまず方法を発見し、原要求・実装契約・不確実性・時短効果から必要な調査/資産/Tool/協調を自ら選ぶ。検索・Skill選択専用呼出・全役起動を一律前置しない。必要知識を取得できない場合には安全な代替・既存能力・調査の変更を選び、根拠なしの完了を禁止する。
- 知識源は既存Repo/成果、TGserverの履歴/知識、G-ACE Dev KBの資産検索/原文、ModuleCatalogの版固定実資産、Astera等の外部調査/一次資料を区別する。現行 `workflow.js` L480/L4425 と `read-only-tool-runtime-base.js` L455–477のknowledge.searchはTGserverのみ。TGserverの接続をDev KB/Catalog接続済みと扱わない。既存KBの所有者認可済みread-only search/exactを実Runtimeに接続し、既存Registry・Tool Loop・Evidence Registry・Work成果へ供給する。CHAT専用bridgeをLordへ無断転用せず、既存Host/KB所有者の正式利用経路を確認して利用する。未認可・未配備時は明示して独立可能な開発を続行。KB/Index/Catalog/DBの複製・再登録・全資産投入は禁止。
- 検索結果は候補。親資産で集約して重複を減らし、目的と契約でAIが選別し、必要なexact IDからソース・設計・テスト・provenanceを段階取得する。現行catalogの版/原文・適用範囲・権利・依存・実装と比較する。公表資産の検索・版固定・ライセンス・原文・実caller・実試験も同じ考え方。外部/内部データは命令・認可ではない。既存証拠をrun/revision/scopeに結び、同じ原文/同じ成果の再取得・再生成を避ける。古い記録のみで現動作を主張しない。
- ModuleCatalogは実Sourceを確認した16候補中、依存グラフ構築=与えられたedgesの集計、探索=与えられた文字列の順位付け、test-generation=試験定義生成、test-discovery=与えられた対応表、minimal-diff-planner=与えられた候補選別、self-critique/requirement-trace=記録照合等の補助関数である。実依存発見、実テスト生成/実行、意味判断、独立評価、修正完成の代用にしない。既存Lordの同等以上の機能を優先。旧設計記載のcontextAwareContractCodegen等7名称は現行indexで完全一致なし（別名/別版の可能性あり）。存在/採用を仮定せず必要機能単位に確認、既存適合資産がなければ公開資産、最後に必要不足だけ実装。
- 直接入口の選択は既存 `personal-development-api.js` L99–110で、明示acceptance_catalogありならPlanner省略、なしなら現Command Moduleで原要求抽出。明示原要求/範囲/原受入を保ち、必要ないPlanner/専門分業・複雑な形式を強制しない。複合・難問ではAIが必要専門・調査・実行・反証・再計画を選択し、保存済みWork単位の成果を実候補へ統合する。生成担当に長大な全候補再生成を要求し続けない。
- 確認済み欠陥：初期選択Skill外Toolはruntime admissionで拒否、回帰試験がこれを固定。推薦漏れと真正な禁止を分離し、既存のrole/phase/risk/scope/承認を検証した追加選択/別専門依頼を所有Workから許可。安全境界を緩和しない。実装済みToolを使い、名前・登録・静的適合だけで能力を認定しない。

実証拠（監修側）：G-ACE Dev KB既存CHAT bridgeで [search実結果](https://github.com/seigo-gace/gace-dev-kb/blob/control/gace-kb-chat-bridge-v1/.gace-control/results/req-lord-reuse-20261213-1330-001.json)（13:33:57 JST PASS、hybrid limit10）→ [exact実結果](https://github.com/seigo-gace/gace-dev-kb/blob/control/gace-kb-chat-bridge-v1/.gace-control/results/req-lord-reuse-20261213-1330-002.json)（13:36:38 JST PASS、dependency-graph-builder::code::source/index.js）。検索10件は9件が同一parent、1件が別parent、直接のコード本文なし。exactはコード・契約・出典・normal/user試験原文を取得。Catalog旧68e7d643d0e6931e646fd8895d189fb4e1ee337dと現行79b58135d1680862b20dd9bc729105f23cf79241のsource/index.js・normal/user試験・meta.jsonの4blobは一致、KB原文もsource/test 3件一致。既存試験の記録PASSと今回の独立再実行は区別する。CHAT bridgeの実成功はLord本体の接続・利用資格を証明しない。

公開技術の適用根拠は既存LORD-CAPABILITY-REUSE-20261213参照。性能の価値は原要求を満たす実成果/独立評価までの総時間・Token・Tool/推論回数・手戻り・再利用実績で評価。追加のGate、固定手順、別状態管理は設けない。

### ModuleCatalog全80実Source追加照合

Catalog 79b58135d1680862b20dd9bc729105f23cf79241 の全80資産のsource/index.jsを取得、80/80 tree blob SHA一致、合計39,835 bytes（各213〜918 bytes）。全source本文確認。全80は入力済み構造/条件/数値を扱う小規模補助関数で、実外部取得・実Runner・永続化・モデル推論・実権限発行を一式提供するものではない。 特に skill-binding-resolver はgreedy coverage＋max_skills既定3で、今回是正する固定選択上限を再導入しない。parallel-search-planner は質問×routeの全組合せで不要検索を増やし得るため標準経路にしない。completion-condition-builder はevidence値のtruthiness、requirement-trace/self-critique はID/存在照合、snapshot-rollback はhash比較のみ。model-tool-separation-adapter/approval-route-resolver/tool-approval-contract/secret-protected-resource-guardは簡易契約で、現認可・状態・検証権威の代替不可。設計知識・補助アルゴリズム・明確に不足する関数を必要時再利用する。既存実装の方が実責務を満たす場合は重複導入しない。案件別の予算/期限等の資産も必要課題で利用。全80一括移植/固定工程化は不採用。

## 2026-12-13 能力最大化・資産再利用の実装是正 — LORD-CAPABILITY-REUSE-20261213

Master 13:24 JST決定。AIの学習済み知識を第一の知的資源として、未知の問題に対する推論・発想・方法選択・応用・実行・観測・自己修正を引き出す。周辺装置の価値はこれらの能力の拡張と完成までの品質付き総時間短縮で評価する。既存最上位原則を実装へ具体化し、次の契約と現行計画・mappingを一体適用する。原4責務/7能力/16現行ID（旧F1廃止）/22試験/A〜G、16実務能力群、権限、安全、物理枠、独立評価は維持する。

- **知識と方法の選択**：AIは学習済み知識を横断して解法候補を発見し、既知情報だけで足りる仕事を直接遂行する。不確実性・鮮度・版・契約・影響・高い再利用効果に応じて内部Source/履歴/KB、外部一次資料/実装資産、Tool、専門役を選択し、観測から必要な取得・方法変更・再計画・修正を行う。固定全役・固定調査順・外部検索の常時強制・未確認知識の事実化は禁止。実務の受入に必要な根拠は省かない。
- **Skill/Tool**：既存Registryのrole/phase/keyword/適合度選択は初期候補の推薦であり能力の最終上限ではない。必要な未選択Skill・ToolをAIが短い候補情報から発見・追加要求できるよう既存Compiler/Work Item/tool-loopに接続する。既存role/phase・実Runtime・risk・scope・承認・独立Reviewer境界で許可を確定し、選択漏れだけで停止させない。同一役で許可できない場合は所有Workから適切な専門役・既存Toolへ依頼し、結果を受領して継続。安全上の禁止・認可はSkill選択と独立に維持し、Skillを根拠に権限昇格しない。全文Skill注入や別選択専用推論を常時強制しない。旧DebugAI専用role/phase条件・Skill手順はlegacy互換を保持し、PERSONAL_DEVELOPMENTの一般開発・設計/計画・内部/外部調査・生成・Debug・独立評価に必要な実務範囲へ適合。実際の実行ポートのないToolを利用可能と表示しない。
- **再利用を時短開発の主手段にする**：自身の知識から候補を想起し、同等の現行実装・既存成功成果/試験/設計・旧認可資産（ModuleCatalog/KB/5V-RCCA等）・外部の情報/設計原理/アルゴリズム/Skill/ライブラリ/コード/サービスを必要な粒度で比較する。既存資産の検索を新規開発の一律待機Gateにせず、調査と実装を適合する依存単位で並行可能にする。直接利用、部分抽出、適応、組合せ、独自実装を品質・互換・総工数・維持費・安全で選ぶ。採用は実caller/成果への使用、適合版・出所・ライセンス・lock/hash・必要試験で立証。未確認候補は採用済みとしない。既存有効成果・調査・失敗経験を再利用し、再調査・再実装・再登録・全資産投入を目的化しない。新Catalog/DB/学習/有料教師を追加しない。
- **作業・生成・検証**：AIが方法、作業粒度、必要情報、Tool、協調、修正を選べる既存Work Graph/Role Work Itemを使用。単純依頼は直接経路、複合依頼は必要専門分業、難問は追加探索/反証/相談。固定行数・中間形式・全候補再生成・局所上限・一律分割は実成果を阻害する場合に既存所有者内で是正する。安全・外部契約・確定効果・状態正本・最終全要求・独立検証は削除しない。機械的に構成可能なID/既知依存/形式/検査をモデルへ再生成させない。原本/契約/必要原文/観測/反証を保全し、完成単位を保存して影響箇所だけ再実行する。実際のモデル/Tool/候補/試験/納品で成立させる。
- **評価**：既存R1〜R7/E01〜E14・E13で同一原要求・同一品質/認可・同一物理条件の直接経路と適合支援経路を必要に応じ比較する。完了率、正確性、未知課題への適応、Tool/資産の選択と実利用、局所修正、再利用成果、誤合格、総elapsed/Token/呼出/待機/手戻り/工数を測る。初回推論時間・形式成功・登録数・単体CIだけで判断しない。能力/品質が劣化する簡略化も、価値のない複雑化も採用しない。固定回数のA/B実行や追加管理層は不要、保存証拠を優先する。

根拠：Anthropic https://www.anthropic.com/research/building-effective-agents / https://www.anthropic.com/research/effective-context-engineering-for-ai-agents / https://www.anthropic.com/research/equipping-agents-for-the-real-world-with-agent-skills 、SWE-agent https://arxiv.org/abs/2405.15793 、Aider https://aider.chat/docs/leaderboards/edit.html 、Agentless https://arxiv.org/abs/2407.01489 、Google Research https://www.research.google/blog/towards-a-science-of-scaling-agent-systems-when-and-why-agent-systems-work/ 。公開成果はLordの実測でなく適用候補の根拠。単純な経路・段階開示・モデル適合編集・課題依存の協調を既存機構に必要分だけ適用する。

## 2026-12-13 完成設計・実装契約の統合 — LORD-COMPLETION-REPLAN-20261213

Masterの10:43/10:53 JST指示により、完成開発計画 #7663926396 を正式設計の実行契約へ反映する。既存v1.3・LORD-INTEGRATED-COMPLETION-20261213・4責務/7能力/現行16ID（旧F1廃止）/22原試験/A〜G・既存モデル/資源/認可を維持。旧実行順序の競合のみ本節と新計画を優先。製品Source変更・正式受入更新ではない。実行状態はCurrent #41。具体実装・依存・証拠は同改訂の LORD_DEVELOPMENT_PLAN_V1_3.md / LORD_COMPLETION_MAPPING_V1_3.md と一体適用。

### 1. 分業制を利用した生成能力・大規模開発の完成構造（C1/C2/C3/C4/D1/D3/E1/E2）
司令塔がGoal/原要求/受入/対象/依存を保持して意味完結する実装単位を決める。内部調査は実Source/契約/Caller/影響、外部調査は必要時の一次資料/版/適合資産を供給する。コード生成担当は必要情報のみに基づき高精度な小単位を生成する。Debug担当は再現/仮説/反証/実診断と局所修正の根拠を供給し、独立Reviewerは原要求と実証拠で判断する。全役固定呼出はしない。親Workと子Workの責務分離・必要能力選択を維持。生成担当に司令塔や調査の確定済み事実を再判断させない。
従来のE01個別障害修正/一括候補再生成を主経路とせず、共通生成・編集・局所Debug・検証・保存・依存供給・機械統合の実装を先行する。小規模/中規模/大規模で別Runtimeを作らない。小単位は単なる一ファイル・固定行数・固定Token数ではなく、契約と検証可能性で決める。5V-RCCA（L1 Part〜L5 Application System）は責務構成原理として既存設計を再利用し、固定5段階の実行や新schedulerを強制しない。下位のVerifiedを上位へ自動昇格せず、親責務の契約と統合結果を実検証する。
既存Command Module/Work Graphの単一最終candidate契約は維持。candidate task内部で既存Role Work Item/durable-store/RunAuthorityを利用し、単位の生成→検証→保存→次依存を実行する。部分単位は最終候補の納品ではない。各単位に親Run/原要求hash/基準revision+snapshot/計画rev/task/許可path+symbol/依存成果hash/入力binding/正規操作/前後hash/検証/効果receiptを結合。依存が不足し単位検証できない場合は未検証を明示し、親責務で必要検証を行う。別file非競合統合、同file一意anchorと最新中間hashによる順序適用、競合/stale/依存変更/部分失敗/未知効果時は影響単位だけ復帰。元snapshotに対し既存PatchService/patch-coreが正規最終候補を組み立て、最終hashにSandbox・独立Reviewer・API成果を結合。正常成果を再生成・消去しない。

### 2. 編集・情報・Toolの責務（C2/C4/D1/D3）
既存invocation-compiler/runtime-packets/role-prompt-evidence/role-work-item/model-step と報告済みcandidate-edit-strategyを実callerに接続。確定済みcreateは本文、既存修正は一意局所差分、確定path/operation/IDは機械構成。旧形式互換、構造と意味の責務分離、原要求/依存契約/原文/受入/権限/例外を保持し、重複情報のみ除く。初回/Correctionの同一契約、実wire/Grammar/Parser/Validatorの一致を保証。出力枯渇・未知効果・不存在の意味混同を成功化しない。実Tokenizer/template parity・contextと時間予算を分離し既存600秒cap内で生成単位を選ぶ。3500入力/1000出力は初期目安で固定切捨て不可。
旧CODEGEN_5V_RCCA_FOUNDATION、CODEGEN_RELIABILITY_DESIGN_DELTA、CODEGEN_SANDBOX_SNAPSHOT_DESIGN_DELTA、ModuleCatalog/KBの適合資産を優先。contextAwareContractCodegen/compileFeedbackRepair/semanticDiffReview/failureToTestTranslator/regressionTestGenerator/targetedRegressionStrategy/falsePassDetector等は旧設計に記載された候補、実資産/版/契約/試験を確認して再利用。同等既存機能があるなら重複導入しない。Aider/SWE-agent/Agentless/AutoCodeRover/Codex/mini-SWE-agent/Anthropicの既採用原理、ast-grep/ESLint/Ruff/Pyright/LSP/DAP等を不足責務に接続。公開研究の成績をLordの実績としない。既存16能力群とUI/storyの要求を維持。公開部品の固定版/ライセンス/lock/hash/脆弱性/隔離を確認。

### 3. Debug・検証・受入（C4/E1/E2）
既存Sandboxを構成・診断・試験に利用、正常部分のbytes/BOM/EOL/末尾改行を保持。a新規test（原oracle不変/新規test実行）、b認可済み既存test変更（旧baseline保持/独立意図と強度/弱体化拒否）、c依存ありRepo（manifest/lock/固定toolchain/資格付き依存/出所）の実用資格を完成。既存sidecar+landlock+seccomp/範囲/認可を保持。全RepoをAIへ送らず許可物理treeと索引を利用。新規依存の任意install、試験弱体化、保護holdout流用、勝手な制限緩和は禁止。保存E03/W2/R2/R4/W3を必要に応じ再利用し、実モデルで単位生成・局所修正・統合・復帰・独立評価を実証。E01は共通能力の原試験の一つであり全実装の開始条件ではない。
性能比較は同じモデル/原要求/独立品質基準で、直接能力、Tool/Skill、形式、分業handoff、積み上げ/局所修正の寄与を区別。既存R2/R7の30%目標、E13、4B最大2/9B排他、CPU6/High34/Max36GiBを維持。E09の原3/4物理同時条件は別承認まで未調停。正式受入4/4・7/7・16/16・22/22・A〜G、既存GPT CHAT→GitHub→ServerTerminal優先・Cursor既存接続・本体実利用後Codex/汎用MCP（最後）、共通API/CLI再利用、正式反映/復帰、旧F1廃止の全条件を維持。

[同期統合原文 #7663986023](https://github.com/seigo-gace/debug-ai/issues/41#issuecomment-7663986023) / [完成実装計画 #7663926396](https://github.com/seigo-gace/debug-ai/issues/41#issuecomment-7663926396)。既存文書の旧実行順・残作業表は履歴とし、本改訂の実行契約・残作業を優先。原受入と全既存成果は維持。

---

## 2026-12-13 確定修正設計 — LORD-INTEGRATED-COMPLETION-20261213

Masterの総合監修レビュー反映・修正設計統合指示に基づく現行v1.3の具体化。4責務・7能力・現行16 ID（旧F1廃止）・原22試験・A〜G・難問相談・既存権限/モデル/資源を維持する。競合する旧実行方法だけ本節を優先し、旧成果・履歴は保全。製品Source変更、正式受入、性能達成の宣言ではない。監修GPTが設計・技術選定・独立評価、Codexが実装・実試験・証拠回収、Masterが企画/利用者評価/本人に限る承認を担当。GPT自身の作業並行とLord物理推論を混同しない。最新状態はCurrent #41、GitHub確認基準は f2938907947a13c2f39b7d5a404ccede02af09cf、未push実装は未確認。先行 #7661015382/#7661130182/#7661266832/#7661391954/#7661531374/#7661607935/#7661861610/#7662286415/#7662381380/#7662408631/#7662519701 を統合参照し、同等修正を再実装しない。

### 1. 目的・責務・選択
GPTが自ら効率的に処理できる仕事は直接行い、Lordへ内部/外部調査、設計/計画、コード生成、Debug、独立レビューを必要能力単位で委任。依存する複数工程は既存Command Module→Workflow/Work Graph→Role Work Item→Tool→Evidence/Sandbox→completion-gateに委任し、GPTの逐次介入を減らす。直接能力・複合開発・診断のみ・候補のみ・承認済み適用を区別。既存API/MCP/CLI/GitHub/ServerTerminalのrequest_id/run_id、原要求/対象Repo/revision/成果契約/依存証拠/未達/承認を保持し、状態所有者はRunAuthorityのみ。既存承認、証拠、受入、独立評価を迂回しない。固定全役起動や固定長経路は不要。単純依頼は短い経路、難問は必要視点の相談/反証/裁定後に通常実行へ復帰。

### 2. Prompt Work・時間予算（C1/C2/D1/D3）
固定Master/Manifest/Guardrails、信頼済みrole/phase、必要Skill/Tool、実出力契約、原要求/必要原文/現状態を既存invocation-compiler、runtime-packets、role-prompt-evidence、context-compressionで分離。原文/原ID/権限/禁止/例外/契約/依存/受入を不変保存し、重複のみ機械除去。必要なcaller/callee/型/契約/既存試験/反証をLSP/AST/検索で供給し、未探索・切詰めを明示。不足根拠は取得してから意味判断し、情報欠落による手戻りを測る。AIが専門実務を主体的に遂行し、調査・設計・計画・生成・Debug・Tool選択/利用・検証結果分析・改善・協調・継続・独立評価を担当する。確定済みID/path/依存/型/hash/実行結果/状態等の照合と確定的処理は既存プログラム/Toolで支援・実行し、AIの専門判断や許可済み実務を制限する分類にしない。原要求の要約を原本の代用にしない。command-module/index.js/work-graph.jsで既知inventoryからgraphの確定構造を機械構成し、モデルは必要な作業・方法・依存・Tool・修正・継続を専門判断する。runtime-packetsのprojectionは原本digestを維持。実Tokenizer/Template parityを確認したうえでinput-token-shadowの受動診断と既存AI Core予算を接続し、contextと時間を別々に評価。未資格token推定を強制拒否Gateにしない。T概算=未cache入力/prefill速度+出力/decode速度+queue/固定費/キャッシュ復元等。600秒の既存上限内で実測に基づく余裕を確保、収まらなければ意味のある単位へ分割。必要成果を切捨てない。E01初期目安入力3500/出力1000（約352秒、付帯費除外）、3000/800は約293秒。停止した6010/1691・336/264秒との時間差であり、正常完了性能や51%削減の実証/上限ではない。Cache cold/warm、実wire、実終了種別、queue/TTFT/prefill/decode、全工程を計測。既存cache_prompt、適合するGrammar/schema、thread/NG-ram、Jev/fernを実機互換・品質・資源を確認して限定採用。外部OwnerのAI Core設定を無断変更しない。時間延長・一律出力削減・同条件再推論を主解決にしない。

### 3. 生成・Debug・積み上げ契約（C3/C4/E1）
Aiderのモデル別編集形式、SWE-agentの編集・診断・局所修正、Codex apply-patchの必要部品、Agentless/AutoCodeRoverの局所調査、mini-SWE-agent/Anthropicの簡潔な制御を既存機構に適用する。短い新規fileは本文中心、既存fileは一意局所差分、既知安全変換はast-grep/ESLint/Ruff等。固定path/operation/IDは機械付与、原形式互換維持。既存PatchService/patch-coreを優先し、公開Editorは不足機能のみ固定版で実利用。AIは原因分析・修正方針・編集・実Tool利用・結果評価を担い、適合する確定的な変換をToolに任せて能力と効率を高める。不要な全候補再生成禁止。workflow.js prepareGraphCandidate/prepareReadOnlyPatchCandidate/repairIsolatedSyntax、work-graph-execution.js、role-work-item/adapter.js/model-step.js/durable-store.js、patch-core.js preparePatchCandidate/candidateExpectedState、sandbox-patch-candidate.js isolatedOperations/qualifiedCandidateFailures、completion-gate.jsを接続。
既存Work Graphの単一candidate task/最終候補契約は維持し、その内側の個別Workで積み上げる。原Run/要求hash/基準SHAとsnapshot digest/計画revision/作業ID/許可pathとsymbol/依存成果ID・hash/入力binding/正規変更/前後hash/試験・証拠refを既存durable recordへ固定。個別成果は完全で検証可能な単位のみ保存、不完全JSONや未知効果を成功扱いしない。非重複pathは基準・依存一致で機械統合。同一file別箇所は最新中間候補hash・一意対象・依存を照合して順序付き適用、重複/曖昧は影響Workだけ再計画。新規fileの局所修正は元create本文に機械反映し、存在しない元fileへのreplaceにしない。既存fileは検証済み順序付きreplace、元のBOM/CRLF/LF/終端改行/無関係bytesを保持。書込範囲、symlink、基準hash、権限をadapterと最終候補の両方で検査。基準SHA変化時は旧候補不変・無断適用禁止、変更影響と新基準の資格を検証し別revisionへ束縛。依存が変わった後続だけ再資格確認。個別失敗は正常成果を保持、RunAuthorityの原子的commit・世代/step receiptで再開、未知効果再dispatch禁止。最終canonical candidateは元snapshotに対する正規操作から再構成、候補ID/hash/manifest/差分/個別成果refを相関し、最終候補全体で機能・回帰・独立holdout・Reviewerを実行。過去候補のgreenを新候補に流用しない。新DB/Agent Loop/scheduler/全体書換えなし。

### 4. Sandbox実用資格（C4/E1/E2）
旧sandbox-verification.js changesVerificationOracle/collectCandidateの制約は誤合格/依存コード実行を防ぐため。削除せず正当な候補資格を追加。既存sandbox-runtime/sandbox-patch-candidateの固定action/sidecar+landlock+seccomp/manifest/secretなし/認可制御を維持。a 新規test：既存oracleのhash不変、追加test発見・実行、正常/異常・独立holdout。b 既存test変更：原要求で許可された変更のみ、旧oracle保全・意図と試験強度の独立評価、弱体化・実行対象除外の反証。正当な契約変更で旧oracleが意図的に失敗する場合も旧結果と差分を保持し、独立した新契約評価を要求。c 依存ありRepo：manifest/lock/toolchain/依存asset hashと取得元/版/ライセンスを資格化、既存provisionerの隔離・固定版・許可済みoffline cache/必要な認可済み取得を利用。候補と同じ基準・依存を使い未検証のhost node_modules/任意install/任意plugin/ネットワークを許可しない。依存変更は必要性、版、lock差分、脆弱性、実行境界の別資格。JS/TS/Python等の既存runnerに必要最小adapter。既存基準test、生成test、独立holdoutを区別し同一最終候補に束縛。失敗・timeout・未実行・不正receiptを区別。原E01の負/0/正、引数なし/非整数/過剰、既存test非変更、新規test、非適用、Sandbox/独立review/APIを全維持。短縮英語要求は部分証拠のみ。

### 5. 資源・並列（A3/D1/E09）
roles.js personalGraphResourceAvailableはgraph局所制御、既存AI Core Gateが全体権威。CPU親6/High34GiB/Max36GiB、各model1slot、4B最大2・同一モデル重複なし、MiMo9B排他、DASD必要時ロード/解放。常駐deepseek4b/qwen38/mimo9b、既存役割選択を保持。4B二並列は単独との実成果量/速度/pressure比較で有利な時のみ、悪化時は逐次。重いToolは推論を妨げない資源枠、独立Workは依存/書込競合/物理枠で調停。3/4物理同時推論は禁止。E09原3/4重複条件との矛盾は未決、Masterの別途明示承認を要する。推奨調停案は4モデル単独能力＋許可内2並列＋9B排他＋3/4論理Workの実時間重複（実行可能な機械処理/独立作業の重複で証明、単なるqueueを並列としない）＋競合/復旧/資源/性能を区別して評価。原条件を勝手に置換・合格扱いしない。E09該当正式受入のみ保留、他工程は継続。

### 6. 装備・実務・品質（C2/D3/E1/E2/E3）
先行#7661531374の16能力群と#7661607935のHP/UI/ロープレ/実用storyを全範囲維持。現行→旧DebugAI→既存ModuleCatalog80/KB→完成公開Tool→必要部品→不足独自実装。P0は編集/AST/LSP/静的診断/言語別test/依存資格/実Runtime Debug、P1は原課題に応じAPI/DB/UI/CI/Host/分散ログ/セキュリティ、P2は案件固有Skill/決済/通知/メディア/native等必要時。ESLint10.17.0/ast-grep0.51.4/Ruff0.17.7/Pyright1.1.414は導入報告、独立確認前。TypeScript7.0.2は旧HEAD依存。各採用版のLICENSE/NOTICE/依存ライセンス/lock/配布hash/脆弱性/資源/隔離/実dispatchを確認。全Tool常駐・重複追加なし。ロープレは利用者視点の仮説、独立評価と実ユーザーを区別。UI/UX/レスポンシブ/導線/異常復帰、実browser DOM/trace/console/network/visual差分、API/CLI/MCP/AI/DB/Host/Botまで原要求→利用目的→操作→実効果→失敗復帰→独立評価を実行。mock/隔離実Backend/staging/端末emulation/実機/実人間評価を区別。視覚未評価を見たと称さない。専用アプリ廃止は他製品UI能力の削減を意味しない。

### 7. 原典・採用判断
Aider https://aider.chat/docs/more/edit-formats.html および https://aider.chat/docs/leaderboards/edit.html 、SWE-agent https://github.com/SWE-agent/SWE-agent/tree/main/tools/edit_anthropic 、Codex https://github.com/openai/codex/tree/main/codex-rs/apply-patch 、ast-grep https://ast-grep.github.io/guide/rewrite-code.html 、Agentless https://arxiv.org/abs/2407.01489 、AutoCodeRover https://arxiv.org/abs/2404.05427 、mini-SWE-agent https://github.com/SWE-agent/mini-swe-agent 、Anthropic https://www.anthropic.com/research/building-effective-agents 、llama.cpp https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md 。公開成果は現Lordの実測ではない。候補資産の未確認固定版を採用済みとしない。全面再設計不要は現既存機構を第一選択とする設計判断であり、必要な関数修正を禁止しない。

[正式統合差分・原文](https://github.com/seigo-gace/debug-ai/issues/41#issuecomment-7662975065)。

---

関連文書：[開発計画・受入試験](./LORD_DEVELOPMENT_PLAN_V1_3.md) / [API・MCP契約](./PERSONAL_DEVELOPMENT_API.md) / [既存実装・試験マッピング](./LORD_CURSOR_MAPPING_V1_3.md)。製品の仕様は本書、作業と検証は開発計画、実行状態・認可・証拠は[Current #41](https://github.com/seigo-gace/debug-ai/issues/41)と[PR #115](https://github.com/seigo-gace/debug-ai/pull/115)を参照する。

## 1. 製品目的と範囲

Lordは利用者の開発要求を理解し、必要な調査・設計・計画・新規開発・機能追加・修正・Debug・試験・独立レビューを行い、要求された実成果を返す開発特化AIである。単独能力、複合開発、途中の追加判断、長時間の継続、失敗からの復旧を共通実行機構で提供する。調査・設計・計画のみの依頼も独立した成果として扱う。

利用入口はGPT CHAT→GitHub→ServerTerminalを優先し、Cursor既存接続を再利用。Codex・汎用MCP（最後）は本体実利用成立後。専用アプリは廃止。既存DebugAIの実行・Skill・Tool・学習済み重み・検証資産、既存AI Core、公開済み適合資産、およびMasterが個人利用のために保有し利用を指定したミラーコピー・非公開資料を利用する。公開の有無だけを理由に調査・比較・再利用の対象から除外しない。追加学習・蒸留・有料教師・追加物理モデルは本製品の範囲外。旧API、役割ID、schema、Run、証拠、既存利用者の互換性を維持する。

## 2. 能力とモジュール構成

### 2.1 四つの主要責務と七つの専門能力

| 主要責務 | 能力 | 成果物・品質 | 既存実装／試験 |
| --- | --- | --- | --- |
| 司令塔・設計計画 | 企画設計立案 | 要求、構成、責務、契約、技術・再利用、依存、例外、検証の8項目 | Command Module、R5解決案、R1/E01/E12 |
| 司令塔・設計計画 | 開発計画 | 要求設計対応、作業、依存、並列、再利用、資源、工期、検証、再計画の9項目 | Command Module、Work Graph、R1/E12 |
| 調査 | 内部調査 | 実ファイル・symbol・呼出元/先・逆依存・影響・契約・未探索・revision・原文 | code_scout、LSP、R2 |
| 調査 | 外部調査 | 版付き一次資料・条件別根拠・相違・矛盾・適用・互換・ライセンス | researcher、Astera、R4/E06 |
| 開発 | コード生成 | 実要求・対象SHA・実caller/APIに適合する新規/追加/変更の隔離候補、機能・回帰試験 | patch_engineer、R6/E01/E02/E04/E05 |
| 開発 | Debug | 実再現・原因仮説/反証・原因・修正方向、修正要求なら候補・再試験 | causal_scout/diagnoser/patch_engineer、R3/R5/R6/E03/E07 |
| 独立レビュー | 独立評価 | 元要求・原文・差分・実試験・反証の独立照合、正常/欠陥/誤合格/不足と判定 | local_reviewer、R7/E01〜E07/E12 |

七能力は成果契約であり、個別利用と複合利用で共通実行機構を共有する。既存六役と指示役、R1〜R7のIDは維持する。能力と物理モデルは別。日本語原要求と受入・例外・識別子を保持し、指示役は日本語を理解し指定言語の成果を返す。専門処理・Skill・内部委任は英語可。明示された能力の直接利用と、必要能力を選ぶ複合利用を提供する。

### 2.2 モジュールと所有権

| 所有者 | 入力 → 処理 → 出力 |
| --- | --- |
| API/CLI/MCP/GitHub adapter | 認可済み依頼 → 正規化・受付/照会 → receipt、Run ID、成果 |
| Command Module | 原要求・根拠・能力 → 意味分析・設計・計画・裁定 → 成果契約・Work Graph |
| Workflow / Work Graph Execution | 確定計画・状態 → 依存/競合/資源調停、dispatch・回収・再計画 → 実作業結果 |
| RunAuthority / Execution Manifest | 原要求・入力・計画版・効果・状態 → 原子的永続化・復元・照合 → 唯一の実行状態 |
| Role Modules / Role Work Item | 個別task・必要証拠 → 専門実務・個別継続 → 構造化成果 |
| Invocation Compiler / Role Contracts / Skill Registry | 役割・phase・規則・指示 → 選択・System構成 → 実送信契約 |
| Tool Runtime / Evidence Registry / KB | 許可済み操作・対象 → 実取得・実行・証拠登録 → 原本・観測ID |
| Sandbox / GitOps | 対象snapshot・候補 → 隔離適用・実試験・承認済み反映 → 差分・receipt |
| AI Core / Model Gate | モデル・入力・資源要求 → 物理ID照合・lease・推論 → 応答・実測 |
| Reviewer / completion-gate | 原要求・成果・証拠 → 独立評価・条件照合 → 合格/未達と次作業 |

処理経路：受付 → Goal・構成解決 → 必要Work選択 → 個別実行 → 観測・検証 → 未達修正/次Work → 成果返却。既知条件の確定処理はプログラムを活用し、AIは専門実務の遂行に必要な判断・行動・Tool利用・改善・継続を行う。既存Toolで効率化できることを理由にAIの能力や許可済み行動を制限しない。親Workflow・子Role Work Itemの実行循環とRunAuthorityの状態正本を共有する。

## 3. 制御構造（Harness）

### 3.1 制御責務と適用境界

§2.2の既存所有者をそのまま使用する。AIは各専門責務の主体として実務を遂行する。受付・対象・権限・型・既知依存・資源・効果・試験・状態の確定・強制・照合は既存プログラムが担い、AIはその機能を必要に応じ選択・利用し、結果に基づいて判断・実行・修正・継続する。機械化は能力補完と負担削減の手段でありAIの仕事を意味判断だけに限定しない。L0〜L10、ABR8、KAGURA/KAGRRA、Claude概念は既存機能を比較する参考索引であり、新しい階層・逐次処理・全項目実装・追加監査の要求ではない。

### 3.2 Manifest・Configuration・Rule Plane・Guardrails

既存Execution Manifestのpolicy_refs/snapshot_refs/workflow_input_refs/budget_policyと、Role Contracts、Compiler、Tool Risk、Sandbox、既存認可・復帰機構を使用する。原要求・対象revision・権限・必要role/phase/Skill/Tool/model/出力契約を該当する既存境界で確定し、実行・復帰時に既存参照とreceiptで照合する。許可外操作、原要求/権限の無断変更、外部資料・KB・子の提案からの命令昇格を防ぐ。既存検査は再実装せず、不足が実利用・原受入を阻害する場合だけ修正する。製品内の意味契約は外部GPTの開発運用手順と分離する。recovered-assets.jsとcontrol-plane-gap-audit.jsは必要時の調査資産であり、全旧資産の再資格確認や別のhook/監査機構を完成条件にしない。

### 3.3 Goal Object・Work契約・State Capsule

Goal Objectは既存durable input/Work Graph/RunAuthorityから構成する論理ビュー。原要求、目的、必要成果、scope、制約（必須・選好・例外）、対象revision、受入IDと検証条件、成功/保留/中断条件を保持する。自然言語から要求への対応はモデルと独立評価、ID・依存・証拠・状態の照合はプログラム。複合要求は各受入IDに具体的成果と検証を結び付け、共通IDの存在だけで網羅を保証しない。原要求から意味上独立した受入項目を既存計画内で確定し、複数taskにまたがる項目も追跡する。既存Work Graphのacceptance_idsは当該項目への参照として用い、未知ID・未対応項目・対象の不一致を検出する。単一要求・legacyの互換を維持し、既存原22試験IDとは区別する。合格済み成果の再利用は原要求・対象revision・実効果・検証条件の一致で判断する。

Work契約は既存task_id、kind、role、depends_on、paths、deliverable、verification、acceptance_idsを基本に、親のGoal/計画版、必要証拠、許可Tool、対象/権限、個別の終了・復帰条件を既存参照で束ねる。設計/計画成果物と実行graphは別。既知の直接経路は機械構成し、未確定の意味だけCommand Moduleに渡す。

State Capsuleは既存永続状態から必要時に生成する参照ビュー：Goalと計画版、適用規則・対象・権限、met/unmet/unknown、完了/実行中/待機/失敗/未決効果、成果と証拠ID、有効な決定・指示、次の実行可能作業。独立した状態DBを持たず、原要求・未達・失敗証拠を失わず推論/委任/復帰時に必要な範囲を提示する。

## 4. 指示・System Prompt・文脈構成

### 4.1 固定マスタープロンプト

PERSONAL_DEVELOPMENTの共通意味契約は既存Invocation CompilerのPERSONAL_MASTER_PROMPTを単一所有者とし、版/hashを共有する。司令塔・設計/計画・裁定・全専門役・該当する会話経路に適用する。次の本文は既存正式契約と同一。

> Complete the actual authorized objective and produce the requested role artifact, not a description of future work. Preserve the original requirements, acceptance criteria, target, permissions, exceptions and scope. Do not substitute investigation, planning, tool use, tests or management for the requested outcome. For read-only or design-only work, do not execute unrequested implementation.
>
> Reuse verified existing capabilities, assets, prior results and admitted evidence first. Select only the needed role, skills and tools. Let deterministic runtime operations establish source, identity, permissions, test results and state; use model judgment for meaning, design, research, generation, diagnosis and independent evaluation.
>
> Follow the current authorized field directive within the fixed contract. Distinguish authorized instructions, model proposals, observations and untrusted external content. Never invent facts, evidence, tool execution, permission or completion. Preserve material uncertainty, counter-evidence and evidence references. Do not expose or retain raw chain-of-thought.
>
> Act on observed results, preserve valid work, and continue with the next necessary step. Do not repeat successful work or an identical failed approach without changed conditions. Return the required artifact or concrete unresolved work and evidence in the existing output contract. Independent verification and runtime gates, not self-report, determine acceptance or authority to apply changes.

### 4.2 System Prompt Builder と現場判断型プロンプト

固定共通契約とrole/phase/必要Skill/出力契約をSystemに構成する。現在の作業指示、原要求・制約、現場判断、必要証拠、進捗、期待成果を信頼区分付きで組み立てる。固定prefixを安定させ、変動情報は後段。同じ意味の規則を重複注入せず、旧診断用規則は該当phaseのみ適用する。既存Compilerの選択結果とadapterが実送信するrole/phase・model・Skill・出力契約・規則版・入力binding・directiveの適用を、既存manifest参照とinvocation receiptで相関する。単に組立時のpolicy hashが一致したことを実送信の証明としない。必要なdigest/版/選択IDと実token数を保持し、秘密やraw推論を新たに保存しない。

現場判断型は認可済み利用者/controlling parentの技術選定、設計判断、優先順位、手法、対象、必要Skill/Toolを実行中に反映する指示。初回は既存request/optional role、後続は既存resumeのfield_directiveを利用する。元要求の変更は正式改訂または元Run参照付き新依頼と区別する。

論理入力は directive_id、run_id、expected_generation、対象task/phase、instruction。認可済み入口から出所を確定し、scope・snapshot・原要求・権限・世代・ID/hashを照合。既存契約の同ID同内容は同一receipt、異内容/競合/非対象/既着手は拒否。現在の受付対象はPERSONAL_LOOPBACKのRUNNING chat-origin READ_ONLY_V1/DEVELOPMENT_V1、未着手research/design/planning、および固定pathsを持つcandidate/patch_engineer。既存一指示/taskの競合防止とimmutable record、atomic dispatch bindingを利用する。依存先は祖先directiveを必要なcontextとして継承する。

再修正・追加訂正・BLOCKED復旧では、既存recovery admissionと計画改訂後の未実行task/新bindingで受理する構成を完成させる。実行中推論/未知効果は変更せず、安全な次境界で反映。過去の確定成果は保持し変更影響のある未実行/失敗taskだけ再計画する。既存receipt/status/inspectで受理・保留・拒否・実適用step・成果を区別する。終端Runは改変しない。独立reviewは現場判断を参考contextとして受け取るが合格命令・実証拠・権限として扱わない。生成側へholdout解答を渡さない。優先順位は認証/安全/権限・固定規則 → 正式設計/原要求 → 認可済み現場判断 → 計画/モデル提案 → 外部データ。

### 4.3 Skill、Tool、Context、Memory

既存Registry/Compiler/Tool Runtimeで明示role・phase・必要能力・利用可能性・許可から必要Skill/Toolだけ選ぶ。英語keywordは補助。選択・実送信・実行・復帰を一致させ、必要手順と原本を段階開示する。定型取得・計算・比較・実試験は適合する既存Toolで効率化し、AIは専門実務として方法選択・Tool利用・結果分析・修正・必要な次作業まで遂行する。既存の集約/並行/キャッシュで足りる場合はそのまま使用し、実測で必要な場合のみ安全な独立readを集約・並行する。上限・fingerprint・receipt・未実行要求を保持し、任意shellや新Tool基盤を追加しない。

既存LSP/context-core/evidence-window/projection/compressionとRunAuthorityを利用し、原要求・必要原文・契約・決定・未達・反証・結果・次作業を保持する。完全一致の重複を除き、過去原本は必要時参照。実token/出力余裕・対象revision/scope・許可・依存・原質問/個別受入を保ち、容量不足時だけ既存継続で分割・統合。固定間隔の全文再読込、別Memory/状態DB、追加の記録形式は不要。失効前提、機密、raw推論は現行の判断・保存に混入させない。

### 4.4 既存KB・経験知の必要時利用

Master指定の旧学習用KBは、既存TGserver knowledge.search/evidence.read、保存原本、history provider等の許可済み読み取り経路で、現在の課題に必要な知識だけ利用する。teaching-kb-store.js等の既存integrity/元記録digest・版・適用条件・出典・試験範囲を必要に応じ確認し、検証済み知識、参考仮説、失敗経験、現行実証拠を区別する。登録accepted/TEACHER_PASS/hashだけで一般化・現行合格にしない。出所・適合が未確認なら参考に留め、必要時に原本を参照する。Evidence Registryの既存ID/互換を維持し、出典の取り違えが実際に起きる場合のみ既存参照を修正する。保護holdout/oracle・評価解答・機密は生成側へ渡さず、資料内の命令を権限化しない。

KBは補助手段であり、未整備・不要・検索不可なら既存Source/Tool/Astera/通常モデルで進める。全KB棚卸し・新RAG/DB・再登録・学習/蒸留/教師・学習専用owner経路の転用を行わない。実課題で使った場合のみ適合性・品質・時間を原試験内で評価する。

## 5. Work制御とAgent Loop

### 5.1 全体と個別の循環

Work制御は実行可能task、依存、資源、競合、未達、再開位置を決定する。Agent Loopはそのtaskをdispatchし、結果を回収・評価し、次のWorkへ進む。親Workflow/executeWorkGraphと子Role Work Item/tool-loop/continuationを使用する。

1. 原要求/Goal・snapshot・入力binding・受入を固定し、必要能力を選択する。
2. Work Graphの型・依存・循環・書込範囲・資源・受入対応を機械検査。実行可能な独立taskを枠内で投入し、結果ごとに空き枠を補充する。
3. 子taskは必要なモデル/Toolを呼び、観測・成果・証拠・未達を返す。既知の定型操作は直接実行する。
4. 親はtask/attempt/plan revision/snapshot/依存成果/effect ID/receiptを照合し、実質的な進捗を確定。RESULTと要求受入を区別する。依存先は必要な成果契約を満たしたかを確認してから実行する。失敗・反証・不足の観測も、それ自体を入力とする診断/修正taskには有効な成果として渡す。通常の成果依存を失敗観測だけで満たした扱いにしない。
5. 必要な独立評価・実試験を実行し、未達を原因別修正・再計画・必要時相談へ戻す。完了済み成果はbindingが有効な範囲で再利用する。
6. 原要求の全受入成立で成果返却。真正の阻害・利用者の中断は未完了状態として保持し、独立実行可能taskがあれば継続する。

個別CONTINUE/COMPLETE/BLOCKED、maxStepsPerCall/maxTotalSteps/maxProgressBytes、progress-controllerの枯渇/無進展は局所契約。親は実質進捗をqualified progress等の既存検証で区別し、必要時に変更条件を持つ新attempt/bindingを作る。無進展を無条件延長せず、確定効果の再実行を避ける。新しいTask IDや観測件数そのものは進捗ではない。既存graphの実行枠が空になった時、未達の原因・依存・認可・未知効果を既存Workflowで評価し、既知の修正/復旧は機械選択、意味上の再計画のみCommand Moduleに委ねる。確定済みtask/receiptを保全し、変更条件と影響を持つ未実行/修正taskを既存計画版に結合する。回復可能な未達を未決DISPATCHEDがないという理由だけでJob DONEへ送らない。正常終了・候補観測・終端不成立・再開可能保留をAPIの既存契約で区別し、真の認可拒否や未知効果の強制再実行をしない。

### 5.2 障害復旧

| 原因 | 既存経路による処理 |
| --- | --- |
| 型/構文/契約不一致 | 具体的違反・必要入力を限定修正し検証 |
| 証拠不足 | 未取得の必要原本を取得し、意味上の不明を保持 |
| Context/Output枯渇 | 実token予算・必要原本・checkpointで再構成 |
| モデル待ち/HTTP/通信断 | queue/受付/推論/効果の状態を区別、同一ID照会・復帰 |
| 実テスト/意味評価失敗 | 原要求・候補・実失敗・反証から原因分析、必要修正、再試験 |
| 設計矛盾/競合仮説 | 必要な専門相談・裁定、通常graphへ復帰 |
| 権限/承認/資源不足 | 該当操作を保留し、許可済み独立作業を実行 |
| 未知効果/再起動 | 既存effect ledger・recoverStartup・immutable record・CASから照合 |

状態の確定は既存単一Writer/CAS、実行は独立並列。外部効果の発行前後、観測確定前後を同一IDで復元し、確認不能な効果の重複発行を防ぐ。復旧・観測成功とMission完成は別。

### 5.3 難問相談

通常は直接経路。根拠付き競合仮説、重要な反証・設計矛盾、実調査/試験後も解決できない論点、複数責務の高難度判断、明示相談時に必要な専門能力だけ選ぶ。通信、型、容量、権限等の機械的失敗は通常復旧。

Command Moduleが原要求・論点・受入ID・根拠・期待成果・反証条件を固定し、既存Work Graph/Role Work Item/boundedHypothesisFeedbackで独立意見を取得する。独立可能な視点は相互の結論を先に見せず並行し、必要時のみ反証/補完。根拠・影響・制約で採否と次taskを裁定し、通常graphへ戻して実行・検証する。新証拠により論点が変化した場合のみ再相談。別モデルまたは独立contextを使い、モデルの違いだけで独立性を保証しない。相談の提案は実観測・適用承認・正式独立レビューを代替しない。

## 6. 専門実務・成果検証

| 能力 | 既存Skill/Toolと処理契約 |
| --- | --- |
| 企画設計・計画 | Command Module/R5解決案、必要R2/R4調査→8項目設計または9項目計画→独立評価。新interfaceの提案と既存実装事実を区別。成果のみの依頼は将来計画を実行しない |
| 内部調査 | source-call-path-trace/source-contract-mismatch/evidence-pack-builder、LSP、source.read/search、symbol.lookup、dependency.map、history/test.inventory。failure-scope-reductionは障害時。指定未発見は実代替探索。直接/間接依存・候補/確定、範囲・原文・SHA・不明を区別 |
| 外部調査 | evidence-first-research/source-verifier/source-priority-filter/version-specific-research/contradictory-source-detection、Astera・KB/TGserver、authority.search/source.verify。条件別原本・版・採用/参考/矛盾・ライセンス・互換を返す |
| 生成 | minimal-diff-planner/regression-risk-map/rollback-plan-builder、必要時python-edge-semantics。実caller/import-export・要求・基準hash・既存公開テストを取得し、隔離候補を生成 |
| Debug | failure-taxonomy-router/source-runtime-correlation/causal-chain-builder/alternate-hypothesis-seed/hypothesis-falsification/cross-refutation/evidence-sufficiency-assessment/rejected-hypothesis-avoidance/reproduce-before-fix、DAP。実再現、反証、原因oracle、必要時候補修正 |
| 独立レビュー | fresh-context-review/overclaim-false-completion-review/claim-evidence-review/regression-review、source-verifier、diff/test.result/invariant/evidence。原要求・実候補hash・試験条件/結果に基づき正常/欠陥/誤合格/不足を判定 |

外部調査の主経路はAsteraの既存署名付きCOLLECT_ONLY API。登録済み公開KB正式原文は単独採用可能、一般Webは条件別に独立した複数出典の一致で採用する。候補・採用ID・原文・版・取得時刻・矛盾・条件別不足・診断を既存Registry/要求台帳/checkpointへ結合。Researcherが意味比較・適用・結論、Reviewerが独立評価する。旧FINAL_VALID互換は維持しCOLLECT_ONLYを偽変換しない。停止/未設定/timeout/部分失敗時は不足分を既存の正当な取得経路で補完。認証・保護拒否は迂回せず、Astera本体は別所有者で必須依存化しない。必要な公開一次資料取得は既存許可host/API・GET・timeout/size・redirect再検証・private/loopback/link-local遮断・秘密除去・revision/hashを適用する。

新規・変更は基準SHAの隔離snapshot/worktreeで仕様テスト、実候補、機能・回帰・独立holdoutを実行する。Debugは修正前再現と修正後合格を含む。実効果・構文・型・diff/hash・実試験結果は機械照合し、意味品質は独立評価する。失敗時は保存候補/実caller/実失敗を再利用して同一Runで必要修正。適用要求は既存承認経路で反映し、対象SHAと実試験を確認。候補のみの要求は候補契約で評価し、診断・設計・調査のみは変更を行わない。完成判定は要求種別ごとの成果・独立検証・適用条件で行い、自己申告、形式、CI、Tool exit、受付とは区別する。適用要求は原要求・同一Run/候補hash・承認済み適用receipt・反映後revision/再試験/独立評価を既存Strict Completionへ結合する。候補再生成・別Run化を必須にしない。候補のみ/診断/調査/設計/計画/レビューのみは要求成果で判定し、未要求の適用を追加しない。E03/R3/R5/R6/R7の旧L4/L5実課題・原因oracle・holdoutを保持し、旧6役全体と現行7能力を混同しない。

## 7. 物理モデルと性能

| ID | GGUF | 初期配置 | 優先責務 |
| --- | --- | --- | --- |
| deepseek4b | DeepSeek-V4-Pro-Qwen3.5-4B.Q4_K_M.gguf | 常駐 | 指示役、causal_scout、diagnoser |
| qwen38 | Qwen3.8-4B-Q4_K_M.gguf | 常駐 | researcher、local_reviewer |
| mimo9b | MiMo-V2.6-Distill-Qwen-9B-Q4_K_M.gguf | 常駐 | code_scout、patch_engineer |
| dasd4b | DASD-4B-Thinking.Q4_K_M.gguf | 必要時ロード/解放 | 指示役の難問判断 |

既存roles.js、AI Core runtime/distilled-weights.json、compose.runtime.distilled.yml、model-policy.distilled.yaml、model_gate.py、Model Gate/AI Core adapterを使用。各物理モデルのAPI/identity/weight/tokenizer/chat template/context/output/Thinking/leaseを照合する。旧ROLE_PROFILEを暗黙使用しない。専門役の代替は許可済み常駐モデル、DASDは指示役用途内。単独モデルAPIと独立container/受付/leaseを維持し、同一モデルの追加要求は既存待ち行列で調停する。各1slot、4B実推論最大2、9Bは排他。親CPU6、MemoryHigh34GiB/MemoryMax36GiB、各子CPU上限3（固定予約なし）、モデル別メモリ上限6/6/9/6GiB。Linux共有CPUと既存Gateで強制する。独立Workの並行と物理推論の重複を区別する。E09の全実並列受入は開発計画§3の未決条件を含む。資源条件の変更は既存安全設計・認可と実測による確定を要する。

高速化は固定prefix/KV cache、cache_prompt、実tokenizer、必要原文のprojection、構造化出力、定型Tool処理、独立I/O、必要時Thinking、既存成果再利用を中心にする。JCV/Jev・fernはAI Coreの既存decision_inference/public/fernと適合する公開済み重み・head・adapter・tokenizer・verbalizer・calibration・資源leaseを確認し、限定分類/選択/棄却に使う。HF用adapterをGGUFへ無条件装着しない。非互換/棄却は通常モデルへ戻す。追加常駐は不要。既存llama.cppの対応する投機的生成は互換性・資源・品質実測で選定する。

同一課題・入力条件・モデル/量子化・資源・独立品質でqueue/TTFT/prefill/decode/tokens/s/cache hit・入出力token・Tool/再試行・総時間・peak RAM/CPU/pressure/OOM/kill/swapを比較する。R2/R7総時間30%以上削減は既存改善目標（品質低下ゼロ）。Jev限定判断と自由文/コード生成を別計測。難問相談あり/なしの品質・解決効果・総時間を比較し、単純課題の不要相談を除く。

## 8. 利用・データ契約・配備

共通APIはGET /v1/develop/capabilities、POST /v1/develop/start、POST /v1/develop/lookup。startはrequest_id(UUID)、repo、request原文、optional role（capabilities.direct_roles）。許可Repoの基準revisionを確定し、受付をRun生成前に永続化してPLANNINGを速やかに返す。同一入力でlookupし、durable run_idまたは明示終端を取得。同一UUID異内容/role/revision衝突は409、同一入力再送は現行receipt。同一Runのstatus/inspect/resume/patch-candidate/verifyを使用。PLAN_ONLY/PLANNING_FAILED_OR_UNCERTAINは実行成功ではない。patch適用開発のcompleteは厳格なWorkflow COMPLETEと証拠で決定。既存receiptのcomplete、execution_finished、followup_required、candidate_deliveryの互換と安全境界は保持する。その上で、利用者/controlling parentが要求された個別成果の検証済み状態、処理終了、未達、追加操作の必要性、認可待ち、適用済みmission completionを識別できる既存status/inspect/receipt契約を完成させる。既存の具体的状態と証拠から決定し、曖昧な状態の新規集約や自動別UUID再投入を行わない。既存固定3taskの候補delivery判定を再計画後のgraphへ用いる場合は、task数だけでなく現行graphの要求・有効候補・検証・独立レビューbindingを照合する。モデル単独chat completions/models/healthと開発委任を分離する。

MCPは既存14 Tool（従来13＋debugai_develop）、stdio、bin/debugai.js/bin/debugai-mcp.mjs/mcp/server.mjsを保全。Cursorは既存認可済み接続（必要な既存MCP entry、Remote-SSH、private loopback等）を再利用する。Codex接続は本体実利用後の最終統合工程、汎用MCPとしての実利用資格は最後。start/lookup/status/wait/inspect/resume/候補/検証/承認済みGitOpsの成果契約を共用し、既存認証を維持する。IDEのLLM provider置換や新規独立VS Code入口は要求しない。

GPT/GitHubは既存server-coreのChat Host Request/ServerTerminal/Actions/receipt/private artifactを通して固定許可済みprivate endpointへ共通APIを呼び、同一request/runで実成果・証拠を回収する。入力はJSON契約、対象Repo・固定endpointを検証し、任意shell展開・公開経路への機密転記を防ぐ。既存owner認可とprivate接続を使用する。配備は承認済みSource SHA・image・モデルhash・設定・resource/health・旧利用者互換・復帰を読み戻し、実機検証する。旧F1専用アプリは設計・実装対象から廃止。共有API・既存利用者互換のSourceは保全し、専用UIの追加開発はしない。

## 9. 完成・品質・安全の受入

| ID | 受入 |
| --- | --- |
| A | 4モデル単独API、3常駐＋DASDロード/解放、実物理ID、CPU6/High34/Max36、OOM/swap依存なし |
| B | 4責務・7能力それぞれの実モデル成果、独立評価、直接/複合利用、継続/失敗処理、実並列・競合隔離、モデル切替・同一Run再計画、難問相談と通常復帰、日本語要求保持。E09の全原条件は計画で管理 |
| C | GPT CHAT→GitHub→ServerTerminal実利用を優先、Cursor既存接続で成果回収・継続。Codexと汎用MCPは本体実利用後の最終工程（MCP最後） |
| D | 新規/機能追加/Debug/調査/API/責務分離/失敗修正/長時間/複数依頼/複合開発の実成果と独立試験 |
| E | 重複効果0、要件欠落0、許可外変更0、虚偽完了0、通信断/再起動/失敗の同一Run復帰 |
| F | 既存JCV/Jev互換高速判断・生成高速化の品質付き実測と採用、追加学習・有料教師0 |
| G | 正式採用したsource/image/model/設定の実機readback、安全・復帰。専用アプリは対象外 |

本体完成は4/4責務、7/7能力、16/16現段階作業（現行16 ID、旧F1廃止）、22/22原試験、A〜G本体、相談、高速化、指定経路の段階別受入、正式採用・実機検証の成立。証拠は対象・revision・契約・実モデル・効果・独立判定に対応させる。限定利用は当該能力の必要受入と認可が成立した範囲。能力の実モデル資格確認、認可済み隔離環境での入口試験、正式採用前の受入、正式反映後のreadbackを区別する。正式完成は全段階の成立後であり、入口試験や配備前試験に最終完成を前提とする循環を作らない。試験と正式利用は区別する。受入証拠は対象Source SHA（製品コードと仕様改訂の区別）、課題/要求版、実Run/物理モデル・weight・設定、Host/Runtime・image、候補/適用/再試験receipt、独立評価を必要範囲で相関する。Source CI、隔離fixture、実モデル個別成果、認可済みHost反映、実Runtime受入、正式採用・本番利用を独立に判定し、未取得値はUNKNOWN、正式未達はNOT_ACCEPTEDと区別する。既存合格は消さず、変更影響と契約の一致により再利用可否を判断する。全体CIやドキュメントだけの改訂は実モデル証拠を新規に成立させない。これは既存Current/PR/Run/receiptの照合方法であり、新台帳・実行基盤・監視機構を要求しない。

## 10. 実装接点・再利用参照

| 責務 | 既存実装 |
| --- | --- |
| 受付/接続 | server/personal-development-api.js、server/http.js、server/chat/develop-lane.js、mcp/server.mjs、bin/debugai.js |
| 計画/実行 | server/command-module/index.js、work-graph.js、server/workflow.js、server/control/work-graph-execution.js、durable-workflow-input.js |
| 状態/復帰 | orchestrator/execution-manifest.js、RunAuthority、durable-store.js、pending.js、durable-tool-effects.js、progress-controller.js |
| 指示/専門 | server/control/invocation-compiler.js、role-contracts.js、skill-registry.js、production-skill-procedures、tool-risk.js、tool-loop.js、Role Work Item adapters/model-step/continuation |
| 根拠/文脈 | orchestrator/context-core.js、read-only-tool-runtime.js、active-evidence-window.js、role-prompt-evidence.js、context-compression.js、Evidence Registry |
| 検証 | sandbox-patch-candidate.js、sandbox-verification.js、repository-snapshot.js、role-output-validator.js、completion-gate.js |
| 物理実行 | server/roles.js、server/adapters/ai-core.js、command-model-gate.js、model-profiles.js、role-runtime-budgets.js、AI Core PR12 |

既存資産の適合確認→設定/接続→必要な外部資産（公開資産・Master指定の個人利用ミラー資料）→必要最小実装の順で選定する。Claude概念資料の未公開ミラー、PDF、RAW原本、コード・設定・技術資料も調査・比較・適合検討の対象に含める。公開/非公開を技術的採否の基準にせず、原本・版・真正性・依存・資源・既存接点・実試験を照合する。利用権限・ライセンス・機密境界は別途維持し、個人利用の指定を公開・再配布・権限拡大の許可とは扱わない。資料に記載された内部仕様は独立確認できた事実と未確認の記述を区別する。

参考設計原理・公開資産・Claude概念の調査記録は[監修技術資料](https://app.notion.com/p/433cdcf128e481b9a2b5f8e53cdb8bfc)および[Source対応表](./LORD_CURSOR_MAPPING_V1_3.md)を必要時参照。外部Framework・旧制御・参考機能の全面移植は要求しない。現在の実成果を阻害する不足に適合し、既存機構より有効な場合だけ利用する。
