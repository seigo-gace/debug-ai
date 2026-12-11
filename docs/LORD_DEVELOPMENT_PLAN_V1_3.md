# Lord｜実装・並列開発計画 v1.3（GitHub実行正本）

移行元・参考（Notion）: https://app.notion.com/p/42fcdcf128e4818c9e92d5e0f2273584
取得時点: 2026-12-10 JST / 原本最終編集 2026-12-09T07:30:27.454Z
用途: 2026-12-11 MasterのGitHub移行確認に基づく現行実行正本。GitHub上の本書と[対応文書](./LORD_DESIGN_V1_3.md)を一体で適用し、Notionは移行元・参考とする。先頭のv1.3現行節・最新確定差分が競合する過去記述に優先する。実行時点のCurrent/HEADは Issue #41 と PR #115 で確認し、LORD_CURSOR_MAPPING_V1_3.md は既存対応の参考として再利用する。SERVER_AIにGPT_CHAT専用手順を課さない。

## 最終実行正本 v1.3 — LORD-FINAL-DELIVERY-20261209

現行設計v1.3を唯一の目的・責務・完成判定とする。既存17作業ID・22試験を維持しF1だけ後続。以下を残作業の実行順とし、旧7役固定順序・旧版の再開位置を実行命令にしない。Currentの最新差分だけ取得し、既存合格・保存済み候補・原本を保持。まず実行して不足を確定し、現行統合済み→旧DebugAI→既存設定/接続→公開資産/情報→不足Skill/Tool追加の順で埋める。独自実装は必要差分のみ。日本語は指示役と要求された成果に集中。内部の専門AI・Skill/Tool・GPT委任は英語可。原要求IDと受入・制約を保存。

### 2026-12-10 Master確定差分 — W1b/D3/R4/E06

既存AdapterをAstera PR46 COLLECT_ONLYへ接続し、採用候補ID・原文・版・条件・独立一致・部分結果を検証。既存要求台帳・Registry・Checkpointへ統合し不足のみ既存許可済み経路で補完する。旧契約、未設定、停止、timeout、認証/保護拒否、重複/矛盾/不足を決定論的に反証後、保存R4証拠を活用して実モデル・独立レビュー・E06実採用へ。W1a、W2、W3、P0/D2、W4の元計画と期限・全受入を維持。Cursor再委任なし。PR115統合済み成果を再利用。Astera本体変更なし。

### 2026-12-11 統合実行計画 — LORD-PROMPT-CONTROL-INTEGRATED-20261211

[統合確定仕様](./LORD_DESIGN_V1_3.md)に従い、固定マスタープロンプトと現場判断型（投稿・投入型）プロンプトの両方をLordの全制御責務へ接続する。先行LORD-PROMPT-CONTROL-OPTIMIZATION-20261211 / LORD-DUAL-PROMPT-CONTROL-20261211の実行差分を本節に統合し、重複した独立工程にしない。元17ID/22試験・現段階16（F1後続）・4責務/7能力/A〜G本体・工期・権限を保持。既存機能を実際に使い、プロンプト/入力/既存ルール/Skill/Tool/Agent Loop/モデル選択で解消できない必須欠陥だけ追加修正する。監修側が公開資産比較、旧/現行Source比較、経路、契約、受入を確定済み。調査の全面再実施、階層命名、新規管理基盤、追加試験体系は禁止。

| 並列レーン（既存ID） | 直ちに実装する統合単位 / 所有Source | 実成果・依存・既存受入 |
| --- | --- | --- |
| A P0 C1/C2/C3 | 150a1a0で固定共通契約と司令塔/専門Compiler接続を実装済み、維持。統合設計§7の横断Rule Planeを既存profile/規則所有者・Work/Loopの選択/実行/終了に適用。role/phase別の必要Skill/Tool・動的選択・段階読込・データ境界・旧故障前提の必要差分を是正。 | R1〜R7/E01/E04/E05/E12/E14。実送信・実効果で確認。callPreparedのpersonal拒否維持。Bと共通契約・共有ファイルだけ調停。 |
| B P0 A1/B1/B2/C3/E3 | c272ae2〜3333281のfield directive/atomic graph binding/receipt/MCP互換を維持。既存全体Workと個別Work・Loopの接続、局所BLOCKED/unknown/待機→原因別復旧・未達選択・独立枠補充・再計画。許可済み候補生成/Debug再修正の安全な次taskへの現場判断、追加訂正、実適用/保留/復帰のreadbackを既存契約で成立させる。 | E08/E10/E11/E12/E14/E07。元UUID409/権限/独立review/未知効果照合を維持。既存ループのみ、新API体系/DB/schedulerなし。 |
| C W1a/W1b C2/D3/E2 | R2保存LSP/Source/依存・R4 Astera COLLECT_ONLY原本を再利用。段階的context/Skill/Tool、決定的read/照合・原文/版/条件/意味評価を改善。既存Memoryの原本・経験・知識を区別、実証拠と未達をhandoff。 | R2/R4/E06。既存Tool/権限/証拠、成立成果をW2/W3へ。Astera本体変更なし。 |
| D W2/W3 C3/C4/E1/E2 | 保存候補246ce331・実試験・reviewを維持、実caller/契約/反証を現場判断として投入。個別Workの実成果→独立評価→必要修正→親へ返却。W3保存設計8項目/不明2件、計画9項目、独立評価、必要時相談→通常graph復帰。 | R3/R5/R6/R7/R1/E01/E03/E04/E05/E07/E12。E02保持。候補/適用/mission COMPLETEと個別BLOCKEDを区別。 |
| E P0/W4 A2/A3/D1-D3/E3/F2 | 既存Gate/実token/固定prefix/cache/Thinking/Schema/metrics/Jev・fern限定適合。実失敗を指示/情報/Skill・Tool/制御/モデル/環境に分類して原因別最小調整、同原課題の品質/総時間比較。成立済み能力をGPT/API/GitHub/MCP/Cursor/VS Code実利用へ即接続。18787認可は該当配備のみ保留。 | E00/E09/E13、E08/E10/E11/E12/E14、4/4・7/7・16/16・22/22・A〜G本体、正式採用/配備/readback/復帰。 |

監修更新 LORD-HARNESS-INTEGRATED-20261211：設計§7へ統合。基準3333281、3cfd97e以降4commit/18file、check-run 7/7 SUCCESSを確認。固定共通policy・現行field directiveを再実装しない。Notion比較記録は参考、GitHub実行正本。今回のA/BはRule Plane/全体・個別Work/Loop/現場指示の実用接続、C/D/Eは既存実成果への即適用。各制御を別工程・全段固定通過・新規管理基盤にしない。既存17ID/22試験を維持し、実利用/原要求/安全/独立評価を満たすまで継続。公開資料の全面再調査は不要。最新Current/実行原本は未回収なら同一IDで回収する。

監修更新 LORD-PROGRAMMATIC-HARNESS-20261211：現行§7内の機械処理優先実行契約を同じA〜Eへ適用。基準43704ee（追加3commit/7file、候補生成field directiveと依存継承・CLI/MCP案内を再実装しない）。A：既存Execution Manifest/Registry/Compilerで構成解決、版binding、Rule Plane/Guardrails、role/phase・Skill/Tool選択の機械処理。B：既存Work Graph/RunAuthority/親子Loopで受入ID照合、ready/未達/競合/unknown effect/復帰/実質進捗を機械処理し、意味再計画だけAI。C：明示path/symbol/LSP/Astera/原本/既存Context・Memoryの定型取得・照合・重複排除を実行、意味判断をAIへ。D：既存候補/設計/計画・実試験・形式/契約/効果は機械検証、生成/原因/意味評価はAI、必要な修正だけ実行。E：実model/資源/token/cache/metricsを既存Gateで処理、実課題で品質を維持しつつ推論回数・総時間を比較。新規Framework/DB/Rule Engine/Prompt Flow/管理基盤/試験IDは追加しない。現行A〜Eの重複を作らず、実利用・全受入まで同じ作業を継続する。

順序は依存のみ：A/Bの共通契約を先に決めて既存実装に反映、C/Dは既存有効経路・保存原本から実働、Eは現行の性能証拠と利用経路を並行。A/Bの全完了待ちを他系統に強制しない。推論/CI/認可待ちにGPT自身が他の独立実装・Debug・結果回収・評価を行う。現行実資源4B最大2/9B排他/各1slot/CPU6/High34GiB/Max36GiB。旧E09の3/4同時実推論要求との矛盾は統合設計§4に従い未達を保持し、安全制約を解除せず現行許可範囲の実並列・競合隔離・4モデル利用を進める。固定3〜5「予約」ではなく3〜5独立実働を維持。採用済み次世代Agent Loopの実用可能経路を優先し、不足は旧CU40の採用済み経路で補う。Lord自身のWorkflow/RunAuthorityと外部GPTの開発Agent Loopを混同せず、CU445本体開発を本件へ追加しない。AI_REQUIRED取得→実作業→submit→advance→次作業を実行可能な範囲で回し、未達を保持。未確認のRev復元/submit/advanceを実施済み扱いしない。

現行HEAD・Current #41を差分取得し、保存Run/receipt/候補・原本を保持。旧L0原本未特定は番号採用未確認であり、実装対象となる責務・経路は統合設計§5で明確。旧正本探索/監査を完成の別Gateにしない。既存control-plane-gap-auditは実不足の確認にのみ活用。実送信の固定/動的binding・role/phase/Skill・実モデル・観測/成果を既存記録で照合し、保存されたR2/R4/W2/W3/R7の失敗原本を再利用。必要な意味品質・権限・独立評価を維持し、実装後の元R/E試験とE13比較へ直接つなぐ。形式・mock・CI・API受付・新規プロンプト・統合文書だけで終了しない。実利用・全受入まで既存正規工程を継続する。

### 優先順位・並列実働（工程を増やさない）

| 優先・系統 | 直ちに実行する残作業・既存資産 | 完成・依存 |
| --- | --- | --- |
| P0 共通阻害解除 A1/A3/C1/C2/C3/D1-D3 | 統合計画A/Bの固定・動的指示・全制御責務の接続と保存Run/receipt/候補回収、選択物理モデルcontext/tokenizer/出力/上流HTTP、Skill/Tool/phase不一致、入力重複を既存経路で是正。JCV/Jev・fern既存互換経路と生成高速化を同時実測 | W1〜W3で成果共有。共通修正全体の完了を待たず成立済み経路で進む |
| P0 W1a 内部調査 C2/D3/E2 | R2保存済み原本・LSP・source/dependency・入力分割・引用binding。必要な未読sourceだけ取得、実callers/影響/契約を独立評価 | R2原課題。W2/W3へ取得済み成果供給 |
| P0 W1b 外部調査 C2/D3/E2 | R4既存Researcher/Astera COLLECT_ONLY/KB/authority/source.verify、取得済み根拠を再利用し不足経路の拒否原因を特定。足りなければ許可済みGitHub公開API/公式docs取得の最小Tool。版/根拠/ライセンス/実採用 | R4/E06。未完成Astera待ちなし |
| P0 W2 生成・Debug C4/E1/E2 | 保存済み修正候補と実verify receiptから未達レビュー・修正だけ進める。既存新規生成phase、Causal Scout/Diagnoser/Patch Engineer・Sandbox。別課題のE01/E03/E04/E05/E07を独立実行、E02保持 | R3/R5/R6、実再現/原因/候補/実テスト/holdout、同一Run再修正 |
| P0 W3 指示役・独立レビュー C1/C4/E1/E2 | 保存済み調査・claim checkpoint・実チェックを再利用し設計8項目/計画9項目の成果と独立判定。R7の不足意味判定、既存reviewを使用。難問相談の選択/反証/裁定・通常復帰を既存graph/Work Itemに接続 | R1/R7、E01/E04/E05/E12。調査の成立部分から成果へ、相談準備は他能力と並行 |
| P1 W4 統合 A2/B1/B2/E3/F2 | 成立能力を指示役/Agent Loop/難問相談として統合しE12/E08/E09/E13/E14を完遂。既存MCP/API/GitHubの実成果、Cursor/VS Code利用、E00残条件、採用/実機読戻し | 4/4・7/7・16/16・22/22・A〜G本体部分。F1待ちなし |

GPT自身が3〜5系統の独立実働（調査2種、生成/Debug、設計/レビュー、共通高速化/統合から実際に空く系統を選択）。Lord推論待ちやCI待ちで終了しない。既存Hostの短い実行・結果回収契約を利用し、長時間推論は永続Runで投入/確認/回収。タイムアウトによる不明効果は同一IDで照合。共有ファイル/同一モデル/実資源の競合だけ調停。独立作業の完遂を妨げない。既存資源制限と権限維持。普通の修正・必要Skill/Tool追加は実行し、確認/計画/台帳作成だけで終わらない。

### 直近の再開位置と完遂の短縮

旧再開記録（履歴）：監修基準HEAD82b7541b39bde87c12c0708607b29c8f3c2ccd84 CI5/5 Draft。最新Current #41とPR115にあるより新しいRun・実成果・未達を優先し、以下は保存証拠の所在として利用する。15:44/15:46実原本 receipt7542820751/artifact16255428977・receipt7542863087/artifact16255219824 SHA照合済み（以前の監修）。repair run\_mxfp4sd7\_e3eb4f5eb3 gen9 BLOCKED CONTEXT\_LIMIT、candidate/verify RESULT・review DISPATCHED。design run\_mxfp64tt\_31c5bf2a5d gen39 BLOCKED、research2/3 RESULT、0/5 FAILED COMMAND\_GATE\_INFERENCE\_HTTP、1/4 DISPATCHED。scout run\_mxfpo6db\_26b912fd5d gen22 BLOCKED context/HTTP、review run\_mxfpo738\_d5d5735051 gen6 RUNNING OUTPUT\_LIMIT checkpoint（15:44）。旧revision結果。新チャットではこれより新しい実行結果だけ差分回収。現行d902f51入力分割、82b7541未解決調査保持、31b83f3検証receipt復元等を再実装しない。候補や取得済み証拠を捨てない。終端Runは書換えず、必要な同一Run継続/新規回帰を区別。正式能力合格増分は未確認。

### 全項目と試験への対応

17 ID：A1受付/UUID、A2既存MCP/IDE、A3物理モデル、B1 GitHub/Host、B2能力直接利用、C1指示役/graph/相談、C2役割/モデル/Skill/Tool、C3継続/再計画、C4候補/試験/独立評価、D1性能/並列、D2 JCV/Jev・fern、D3調査/文脈/cache、E1独立試験、E2能力実受入、E3実利用、F1専用アプリ後続、F2正式採用/配備/復帰。詳細仕様と旧証拠は下掲対応表・§2/§3で保全し、同じ作業IDの状態を更新する。R1指示役の設計と計画を各々、R2内部調査、R4外部調査、R3/R5 Debugの仮説・原因、R6生成/修正、R7独立reviewを実モデルで受入。E00モデル、E01新規、E02機能追加（既存合格維持）、E03複数file Debug、E04 API、E05責務分離、E06公開資産採用、E07同一Run失敗修正、E08復旧、E09並列、E10既存MCP/IDE、E11 GPT/GitHub、E12複合/相談、E13高速化/相談比較、E14異常/安全。相談の独立提案・反証・裁定・通常復帰・単純課題の非起動・復旧を既存試験に統合。新しい試験体系なし。日本語の指示役要求理解はR1/E10/E12実成果で判定し、専門AIは英語可。

### 工期・完成判定

既存管理目標12/9 18:00 W1/W2、12/10 12:00 W3、12/10 18:00 W4を維持。締切は保証ではない。残存実推論/実装/検証/配備を実測してクリティカルパスを短縮する。重複作業除去、成立済み能力の横展開、同条件再試行排除、GPT自身の並列実働を使用。失敗や遅延を理由に品質/受入/機能を削らない。実機正式受入を満たすまで実行可能な未達作業を進める。完了は4/4・7/7・16/16・22/22・A〜G本体部分、相談統合、JCV/Jev高速判断・生成高速化、既存利用経路、正式採用・実機readback。専用アプリF1は後続。

## 履歴（v1.3に統合済み） — 本体能力最優先・既存MCP再利用（2026-12-09 / LORD-CAPABILITY-FIRST-20261209）

最優先はLord本体の4学習済みモデル＋旧DebugAIの実装・検証済みSkill/Toolによる4責務・7専門能力の実用完成。Cursor・VS Codeは完成したAIを利用する入口であり、本体より優先しない。旧DebugAIのMCP実装（bin/debugai-mcp.mjs、mcp/server.mjs、既存MCP adapter/stdio/continuation試験）と旧stdio initialize/tools/list 14件・同一UUID照会の有効な実機証拠を再利用する。MCPの新規開発、既存接続確認の反復、IDE設定・接続作業を本体能力完成の前提にしない。能力が実用受入された段階で既存MCP経由の実開発成果を確認し、必要な互換差分のみ補う。IDE全体の実利用を本体の完成に先行させない。前項LORD-IDE-FIRSTの「IDE優先」解釈を本決定で訂正する。専用アプリは後続、難問相談型は本体完成対象（設計§9）、Astera等未完成別製品は対象外。既存本体の機能・品質・試験・資源・工期・権限を維持する。

## 履歴 — 専用アプリ後続（IDE先行の解釈は失効）（2026-12-09 / LORD-IDE-FIRST-20261209）

現段階の完成対象はLord本体（4モデル・旧DebugAI検証済みSkill/Tool・4責務・7能力）を完成させ、CursorおよびVS Codeから既存共通API/MCPで実際の開発に使用できる状態にすること。既存直接API・GPT CHAT/GitHub委任の経路は維持し、IDE先行を阻害しない。専用アプリの新規開発、UI改修、名称変更、画面試験、F1およびGの専用アプリ部分はLord本体・IDE先行版の完成後の後続工程へ移す。既存アプリと資産は保全し、今回の完成・工期・正式採用をF1やアプリ画面の未達で止めない。F2の依存から現段階のF1を外し、本体の採用・配備・読戻し・安全・復帰は維持する。全17項目の識別子と将来のF1要求は保存し、現段階ではF1を後続として分離表示（合格扱いしない）。22実践試験の原課題は保持し、E10のIDE実利用をCursor・VS Codeの実成果で確認する。A〜Gは本体・IDEに関わる全条件を維持し、Gのアプリ部分のみ後続へ分離する。既存工期を延長しない。旧記述・監修指示にあるアプリの先行実装・現段階での必須受入・F2のF1待ちは本決定により失効する。

## 履歴（v1.3に統合済み） — Lordの製品境界・完成優先（2026-12-09 / LORD-CORE-SCOPE-20261209）

Lordは、既に蒸留・学習済みの採用済み4物理モデル（deepseek4b、qwen38、mimo9b、dasd4b）を、既存のSkill・Tool・オーケストレーションにより適材適所で組み合わせ、開発能力全体を底上げする開発特化オーケストレーションAIである。現行3常駐＋DASD必要時、既存の役割・モデル選択、CPU6・High34/Max36GiBを維持する。新規学習・蒸留、新規モデル、別実行基盤は追加しない。

完成対象は4主要責務・7専門能力とその既存実利用経路、17項目・22試験・A〜Gの既定受入である。旧DebugAIで組み込み・試験・検証まで実施済みのSkill・Toolを最優先で再利用する。既存Skill Registry、production skill procedures、read-only Tool Runtime、LSP、Sandbox、各役のskill-effect/実務benchmarkと保存済み試験証拠を現行の4モデル・4責務・7能力に対応付け、既存の合格証拠が有効な範囲は再利用する。旧モデルとの接続差・契約差・影響回帰・未達のみをLord内で是正する。SkillやToolを新規開発し直したり、旧DebugAI全体の再開発・未完成の別製品の導入を必須にしない。モデルが行う意味判断・生成・修正とToolの決定的処理を分担する。必要な不足接続・最小実装・検証だけをLordの範囲で行う。未完成のAstera等の別製品、その新規開発・修復・完成をLordの前提・必須依存・工期の作業にしない。Astera v8 #45へのLord起点の追加開発依頼は撤回する。既存のEvidence Search等に関する記述は実用可能な既存機能の再利用候補であり、特定未完成製品への強制依存ではない。本方針が競合する旧記述・監修指示に優先する。外部調査は既に利用可能な許可済み取得Tool・公開一次資料・KB等で、元の品質・根拠・権限・安全条件を維持して成立させる。未達なら既存経路の範囲で不足を特定し、他案件へ無断拡張しない。既存Run・証拠・API互換・工期を維持し、必要時役割相談型は最新Master決定により今回の本体完成対象とする。

### 旧DebugAIの検証済み資産を第一選択とする（Master補足・2026-12-09）

旧DebugAIで実装・テスト・検証まで完了したSkill・Toolを第一選択として再利用する。既存Skill Registry、role modules、Tool Runtime、source/symbol/dependency、Sandbox、レビュー・継続・証拠機構、各skill-effect benchmark/suiteと有効な合格証拠を現行4モデルへ対応付ける。既存機能・実行契約・検証済み範囲は保持し、同じ機能の作り直し・試験の初期化・未完成の別製品への置換を禁止する。現行モデルの接続・入出力契約の差分と実際の未達だけを是正し、既存の統合受入へ接続する。旧単体検証とLordの統合受入を混同しない。

## 正式名称の適用 — Lord（Master決定・2026-12-09）

製品の正式名称は Lord（ロード）。従来の「Master専用開発AI」と同一製品である。正本：<mention url="https://app.notion.com/p/42fcdcf128e4812eb168e2027b2a90f2">Lord｜統合開発設計 v1.3</mention>。

以降の実装・開発指示・Current・報告・利用者向け表示・接続案内は Lord に統一する。既存17作業・22試験・A〜G・工期の範囲内で、該当する既存UI／Cursor・API・MCP利用案内／GPT CHAT・GitHub委任／専用アプリの表示名と文書を整合させ、実利用経路の確認時に名称・互換性も確認する。既存Repo名、内部ID、API route、schema、設定キー、Run・証拠は維持し、歴史記録は改変しない。追加の開発基盤、試験体系、機能、工期変更は不要。命名作業で実能力完成を中断しない。必要時役割相談型は今回の本体完成対象。

## 2026-12-09 旧版v1.1・技術契約と証拠の参照 — 能力別実用完成計画（DQ-CAPABILITY-COMPLETION-20261209）

Master決定により4主要責務・7専門能力へ移行する。目的、17作業ID、22試験の原課題と合否基準、A〜Gの機能/品質/権限/資源を維持。旧§2.1〜2.5のR7/R2先行完了待ち・七役逐次順・旧ターン期限は本改訂の工程に置換。旧表の状態・証拠は履歴として保持し、古い順序・モデル・失敗を現行判断に転用しない。設計：<mention url="https://app.notion.com/p/42fcdcf128e4812eb168e2027b2a90f2">Lord｜統合開発設計 v1.3</mention>。

### 17作業IDの全数対応

| 作業ID | 新構成の責務/再利用対象 | 完了確認 |
| --- | --- | --- |
| A1 | 共通受付/永続UUID・RunAuthority | E08/E14、成果/状態・衝突・復帰 |
| A2 | 既存Cursor・VS Code/MCP入口再利用（本体受入後の実利用） | E10、実利用成果 |
| A3 | 共通AI Core・4物理モデル | E00/E09/E13、実ID/資源 |
| B1 | 共通GitHub/Host既存受付回収 | E11/E08、同一ID成果 |
| B2 | 4責務・7能力の直接利用 | R1〜R7/E10/E11、適用能力単位 |
| C1 | 司令塔/既存Command Module・work graph・必要時相談選択/裁定 | R1/E01/E04/E05/E12 |
| C2 | 共通role/profile選択・物理binding | R1〜R7/E00/E09、モデル適合 |
| C3 | 共通Role Work Item・継続・復旧・相談段階の既存binding/計画版 | E07/E08/E09/E14 |
| C4 | 開発＋独立review・Sandbox/completion・相談後の実行/正式独立評価 | R6/R7/E01〜E05/E07/E12 |
| D1 | AI Core実測・並列性能 | E09/E13 |
| D2 | 既存JCV/Jev/fern・互換限定判断（相談選択等を含む） | E13、品質/速度 |
| D3 | 調査＋共通LSP/Tool/文脈/キャッシュ | R2/R4/R7/E06/E13 |
| E1 | 独立検証・既存corpus/holdout・相談の独立評価 | R3/R5/R6/R7/E01〜E07/E12/E13/E14 |
| E2 | 7専門能力の実モデル受入・難問相談統合 | R1〜R7と対応E試験、旧証拠保持 |
| E3 | 直接利用・実Cursor/GitHub統合 | E10/E11/E12 |
| F1 | 後続：専用アプリ共通API接続（現段階対象外・未受入） | 後続Gアプリ部分、実画面から成果・再開・承認 |
| F2 | 相談統合を含む本体の正式採用/移行/読戻し/復帰（F1待ちなし） | A〜G本体部分、既存利用者互換 |

### 22試験の全数対応

| 担当/能力 | 既存試験IDと判定内容（旧§3の詳細を維持） |
| --- | --- |
| 司令塔・企画設計立案/計画 | R1 原要件/設計/役割/依存/受入、E01新規CLI、E04 API、E05責務分離、E12複合。R1/E01/E12で設計成果と計画成果を別確認 |
| 調査・内部/外部 | R2実Repoファイル/シンボル/依存/契約/影響、R4版付き一次資料比較、E06公開技術採用と実装 |
| 開発・生成/Debug | R3原因仮説と反証、R5再現/原因oracle/解決案、R6実差分/機能/回帰、E02機能追加、E03複数ファイルDebug、E07同一Run再修正 |
| 独立レビュー | R7正常/欠陥/誤合格/証拠不足/実Repo独立レビュー、各変更系E試験の独立判定 |
| 共通実行・性能・安全 | E00物理モデル、E08復帰、E09複数依頼/1〜4モデル、E10実Cursor、E11実GitHub委任、E13高速化、E14否定/障害 |

R1〜R7=7件、E00〜E14=15件、合計22件。共用試験は1件として数える。F1/Gアプリ部分は後続に分離。配備読戻しは本体受入として維持し、22件は増減しない。E02は採用済み証拠を適用範囲内で保持。旧記録0/17・1/22（現段階はF1を除く16項目で評価し、正式合格を捏造しない）、A〜G未達。新4責務/7能力の全受入は未確認。

### 4工程・具体的な完成目標

| 工程 | 成果目標（完了の定義） | 優先作業/依存 |
| --- | --- | --- |
| W1 調査実用化 | 内部/外部の2能力を個別使用可能、R2/R4の全判定、直接API/MCP/GitHub必要経路で根拠成果を取得。既存E06技術採用の調査部分 | 既存LSP 406ms・依存候補11ms・8ファイル実取得、Tool Runtime/KB。既存9191 Runの成果・8ファイル旧証拠回収。R2/R4別実用化。R4 a401の拒否理由とTool0原因を同時特定し、既存の許可済み一次資料取得を接続。LSP/既存Tool先行、原本保持、重複・検索付帯情報削減、実contextと出力余裕。容量超過と503は別観測 |
| W2 コード生成・Debug実用化 | 生成/Debugの2能力、R3/R5/R6を全判定、E02保持、E03 red/green/holdout、E07失敗修正。独立検証が必要な候補は隔離まで | 既存候補生成/Sandbox/GitOps、R2/R4の完成済み成果を利用。R7完了待ちで実装準備・隔離候補生成を止めない。診断のみと修正要求を区別し既存診断→候補継続→再試験→独立review→必要承認へ 保存済みa201候補・失敗証拠と9192結果を起点に、呼出契約→実試験→同一Run修正E07→独立holdout/レビューの未達のみ補う。 |
| W3 企画設計・計画・独立レビュー実用化 | 司令塔の2能力と独立レビュー1能力、R1/R7全判定。E01/E04/E05/E06実装、根拠/差分/実試験/独立判定と適用境界成立。相談の論点選択・既存graph/役割接続・裁定準備 | 既存Command Module/work graph、既存実テスト証拠/型付きreceipt、Qwen/DeepSeek許可済み比較。企画/設計成果と計画成果を別確認。既存Command Module→必要読取graph→根拠付き成果→独立review→成果種別completion。候補のみ/実成果未受入と区別、変更実行なし 9193の具体的task違反を確定し既存直接graph経路で定型構造生成の依存を減らす。9194とR7保存済み総合判定回収。要求ID別の意味評価を確認。設計§9の相談差分を並行実装し、単体能力開発を止めない。 |
| W4 統合・実用完成 | 4/4責務、7/7能力、現段階16/16項目（F1後続）、22/22（相談統合判定含む）、A〜G本体部分。指示役・専門AI・Agent Loop・難問相談型統合、E00/E08〜E14残条件、実用能力の既存MCPによるCursor・VS Code利用、API/GitHub、正式採用/読戻し | W1〜W3必要成果、既存CI/承認/資源。速度・資源・復帰は各工程で同時測定。専用アプリを含めない |

Wは成果の順序・目標であり全体待機Gateではない。依存のないW1〜W3の資産接続・実装・検証を初回から並列化。W2の本番反映は必要な独立レビュー/承認後。完成能力は即時実務活用する。GPT自身の3〜5独立系統を目安に、実資源・依存・競合だけ調停し、未完成役の試験待ちだけにしない。初回実行の目標は少なくとも一つの直接利用可能な独立能力の受入、次に調査2能力、次に生成/Debug2能力、残り3能力、最後に全体受入。達成不能な場合は理由と実測から方法を変更し、独立作業を続ける。固定回数で自動終了しない。

### DQ-CAPABILITY-DELIVERY-RECOVERY-20261209 — 実行方式の是正・現行の作業選択

設計の同ID節を適用。既存17項目・22試験・A〜G、4責務7能力、モデル/資源/権限/工期を維持する。以下は既存計画の作業単位の具体化であり、新しい工程Gate/台帳/固定タスク/管理機構ではない。旧§2.1〜2.5は履歴として明示し、現行のW1〜W4と以下の実依存だけを適用する。

| 独立系統・既存ID | 最初に実行する未達作業と再利用 | 実成果・受入への接続 |
| --- | --- | --- |
| W1内部調査 C2/D3/E2・R2 | 9191同一Run終端取得、旧8ファイル・LSP/依存抽出、既存Tool/projectionを利用。限定課題が未達なら実情報と意味結果を分離診断し既存LSP先行/入力全体の余分を調整、適合モデル比較。 | 原R2の全ファイル・シンボル・依存/契約/影響・原文根拠を独立採点、直接利用。限定課題は短縮の足場であり全R2を代替しない。 |
| W1外部調査 D3/E1/E2・R4/E06 | a401保存済み結果を利用。既存Evidence Search、[authority.search/KB、Researcherの実取得・Tool選択/dispatch・拒否理由を調べる。真の保護拒否は迂回しない。](http://authority.search/KB%E3%80%81Researcher%E3%81%AE%E5%AE%9F%E5%8F%96%E5%BE%97%E3%83%BBTool%E9%81%B8%E6%8A%9E/dispatch%E3%83%BB%E6%8B%92%E5%90%A6%E7%90%86%E7%94%B1%E3%82%92%E8%AA%BF%E3%81%B9%E3%82%8B%E3%80%82%E7%9C%9F%E3%81%AE%E4%BF%9D%E8%AD%B7%E6%8B%92%E5%90%A6%E3%81%AF%E8%BF%82%E5%9B%9E%E3%81%97%E3%81%AA%E3%81%84%E3%80%82) | 版付き一次資料取得と根拠回答、比較/利用可否・ライセンス・互換性を独立確認、直接利用。R2完了を待たない。 |
| W2生成/Debug C3/C4/E1・R3/R5/R6/E01/E03/E07 | 9192同一ID回収。a201候補と実失敗/呼出原文、E02正式、E03赤緑holdoutと旧実再現を再利用。未達の候補修正・既存同一Run継続を優先。 | 実コード・実再現・仮説反証/原因・修正前後/回帰/独立holdout/レビュー。別Run修正比較をE07同一Run合格にしない。レビュー前も隔離候補生成・検証は進め、適用承認は維持。 |
| W3司令塔 C1/C3/C4・R1/E01/E04/E05/E12 | 9194実成果回収、9193失敗原因を保存済み出力/validatorから特定。既存direct graph/Work Graphで定型構造を処理し、必要調査・実成果・独立評価をつなぐ。 | 設計のみ・計画のみを別成果として完了、実装可能性/実行可能性を原要求ID別に独立評価、将来実装は誤起動しない。 |
| W3独立レビュー C4/D1/D3/E2・R7 | 既存R7 synthesisの結果を回収、同一source/証拠/モデルbindingを照合。DeepSeek4B 4/4の保存済み判断を保持し不足統合だけ補う。 | 正常/欠陥/誤合格/不足/実Repo・直接経路の全受入。比較可能な既存R2/R7は同条件の総時間・品質・資源で30%改善目標、モデル内部の未観測推論を実績にしない。 |

GPT自身の作業方法（CU40既存§6の実践、別ルール・別Agent Loopを追加しない）：

- 開発目的と受入を起点に、各作業の選択前に既存計画の該当ID・未達・対象revision/関数・直接依存・有効な証拠・次の独立評価を対応付ける。既存17行の残作業欄とCurrentを使い、新表の作り直しは不要。実装後に対応付けるだけにしない。
- 同一要求の達成に使える既存実装の直接再利用、接続/設定、適合公開資産、既存決定的Tool、限定実装を比較。残る全依存・待ち・モデル実測・必要検証・品質/資源/互換性を考慮し、最短で完遂できる経路を選ぶ。既存method\_choiceが適用できる場合に既存基盤へ実際の根拠を渡す。形式だけのmethod\_choiceや新Gateを追加しない。
- 最初に起動済みRunと結果回収を同じIDで相関し、独立した未達の実装・修正を同時開始。GPT自身が3〜5系統を目安にソース/実装/試験/復旧/独立判定を進める。待機中のRun数を並列実働の数にしない。実依存・同一書込・物理資源だけ調停。異なる能力の作業を相互待ちにしない。結果が返った系統はその場で採点→不足修正→必要試験または正式受入→次の未達実働へ戻す。
- 順次の小規模コミットを増やすこと自体を目標にしない。同一影響範囲の修正と回帰を意味のある単位にまとめ、独立ファイルの作業・既存テストは並行する。CI待ちを他の実作業に利用。回収照会は他作業を挟み、短時間の同一状態pollを連打しない。Host要求はCOMMAND\_ROUTINEのローカル構文検査/ID生成/本文roundtripを実際に適用し、拒否の種類を区別し元IDを保全。既存経路で回収してから再実行判断する。
- 遅延時は原因をモデル能力・情報量・接続/契約・外部依存・資源/待ち・GPT作業方法に分け、同じ失敗method/conditionに戻らず、証拠で選んだ代替経路を実行する。新たな局所制約、延々とschema/promptを修正する方法、合格済み試験の全面再実行は禁止。試験は実際の受入に必要な影響範囲だけ、元22試験を削らない。
- 工期は12/9 12時・18時、12/10 12時・18時 JSTの既存目標。現時点の最後の確認では新規正式受入0件、12時目標の達成は未確認。残作業・実測・実依存から再評価し、遅延時は方法選択・並列・資産再利用を変更して実行。期限を勝手に延長しない、達成保証や完成率を捏造しない。実用受入した能力を即投入して全体を短縮する。
- 終了はWorkspace §6.4に従う。未達があり実行可能な許可済み作業が残れば最終回答へ移行せず実働。実制限/必要承認は該当操作だけ保留し、独立作業を続ける。ユーザーからの分析のみの依頼と今回の設計改訂は明示された範囲で完了し、次CHATの実開発と区別する。CU40本体は所有CHAT、製品側はこのCurrentを所有する。

### 工期管理（監修設定の管理目標・実績予測ではない）

2026-12-09 12:00 JST W1最初の実用成果、同日18:00 W1/W2の受入目標、12-10 12:00 W3の受入目標、12-10 18:00 全体完成目標。初回に既存計測と残作業から成立性を評価し、遅延が見えた時点で方法・並列・再利用を改善して実行。期限のために検証を削らない、根拠のない保証や無条件の延長は行わない。物理資源/権限/モデル能力による実阻害は具体的に明示し、該当範囲だけ保留。時間目標は実行の停止/拒否条件ではない。比較可能なR2/R7総時間30%以上削減を改善目標、品質低下/誤合格/未実行FACT/要件欠落/権限逸脱/重複効果0。既存Fの高速化条件維持。時間は既存telemetryで測定、未計測値は作らない。

### 再開位置・実行方法

現行再開位置：DebugAI PR115 919f1e29d5c2b809567e42f7b3cf16a66e57b160（exact HEAD CI5/5、未merge・未本番適用）。AI Core PR12既存候補保持。CU40 PR415〜427および実際に採用済みの後続改訂は適用Profile/§6差分のみ確認。最新確認済み製品状態は[Current](https://github.com/seigo-gace/debug-ai/issues/41#issuecomment-7538351302)の11:34:53 JST観測。正式0/4責務、0/7能力、0/17、1/22（E02）、A〜G未達。既存保存済みRunから終端を回収し、新規起動や修正判断は回収結果を踏まえる。R2全原課題の8ファイル取得/容量超過、R7 4/4比較判断・未統合、E03 red/green/holdoutを保持。旧HEADの証拠は適用範囲とrevisionを照合し、最新実行と混同しない。

履歴（v1.1初回実働、後続観測により更新済み）：v1.1 初回実働：4責務7能力API対応・設計/計画の個別成果受付を実装済。W1外部調査・W2新規utility生成・W3企画設計/計画の独立実API試験を投入済、終端未回収。E02既存受入のみ保持、E03 red/green/独立holdout証拠は再利用し正式受入と区別。全作業・試験・目標日時・受入・資源条件を維持。実行詳細、証拠、同ID再開は[Current](https://github.com/seigo-gace/debug-ai/issues/41#issuecomment-7537427607)。 初回4要求の終端は最新Currentで回収済み。

## 2026-12-07 追加受入（技術・受入は維持、旧逐次完成命令は履歴）

<mention url="https://app.notion.com/p/42fcdcf128e4812eb168e2027b2a90f2">Lord｜統合開発設計 v1.3</mention> の実コード生成・修正・Debug追加確定受入を適用する。R6の個別目標は実モデルによる新規コード生成、既存コード修正、失敗テストのDebug・再修正、Sandboxでの実行/再試験。R5は実再現と原因・反証・修正方向、R7は独立検証と誤判定の是正、R2は実コード調査と契約不一致・影響範囲、R4/R3は根拠・因果、R1は自律的な実行・再修正・完遂の連携を実証。GPT代行のみは不合格。既存R6 9/9は限定試験の履歴として保持するが役割完成ではない。2026-12-08 Master差戻し：全7役未完成（0/7）、R7→R2→R6→R5→R4→R3→R1の逐次完成へ戻す。GPT自身の並列実装を主とし、未完成AIは試験対象、完成役のみ実開発の委任先とする。既存権限・資源・正式受入を維持する。

## 1. 実装対象と受入

対象：DebugAI PR #115、AI Core PR #12、server-coreの既存共通Host実行経路。設計：親ページの§1〜8。新規機能・修正は既存の正本・Current・PRを使用し、計画と進捗の二重台帳を作らない。

旧実装基準（2026-12-07 15:03 JST引継ぎ・履歴）：DebugAI PR #115 HEAD [cea4f34](https://github.com/seigo-gace/debug-ai/commit/cea4f34ca84d050bf95a0be22be7f94431a12eab) CI5/5、[アプリ構築・回帰PASS](https://github.com/G-ACE-inc/server-core/issues/380#issuecomment-7473275270)、[Sandbox構築PASS](https://github.com/G-ACE-inc/server-core/issues/380#issuecomment-7473285255)。実配備cde24f2維持（最新版切替要求はTool安全性チェック拒否、実行なし）。AI Core PR #12 HEAD [7145697](https://github.com/seigo-gace/ai-core/commit/7145697ea4c2c10f6b0f78a694203c3e9347a0c1) [9B排他隔離回帰PASS](https://github.com/G-ACE-inc/server-core/issues/380#issuecomment-7473257976)、実Gate transition-1714697維持。b108はBLOCKED/Reviewer OUTPUT\_LIMIT 4096×3、e304はDONE/CHAT\_PATCH\_SOURCE\_SCOPE\_UNRESOLVED・候補なし不合格、両Run active=false（[実機観測](https://github.com/G-ACE-inc/server-core/issues/380#issuecomment-7472910474)）。正式0/17、個別0/7、実践0/22。既存受入不変。[Current実行記録](https://github.com/seigo-gace/debug-ai/issues/41#issuecomment-7473306820)。§2〜4の現行指示と下記Master最新方針を適用。

旧基準の実装証拠（履歴・再実行指示ではない）：A1 [ffafa4ac](https://github.com/seigo-gace/debug-ai/commit/ffafa4ac620f5234d816bce22fd70b22471c6da4) UUID永続予約・HTTP409、[db7bf966](https://github.com/seigo-gace/debug-ai/commit/db7bf966f4e7f54bf2f54acd18048975afe10981) 要求原文binding、9d413d6 受付復旧・revision固定・既存Run照合。C2 db7bf966 物理Gate出力上限・指示役budget修正。B1 [Host実行結果](https://github.com/G-ACE-inc/server-core/issues/380#issuecomment-7467914437) req\_2026120709120000000d3a10、exit0、267ms、stdout183B、SHA256 74eb21e98515876a50944c5dce4903688273597e0d3ff54223b940c399c65702。[原本回収処理結果](https://github.com/G-ACE-inc/server-core/issues/380#issuecomment-7467930663) req\_2026120709250000000d3a11、exit0。private artifact #16017128885、183B/SHA照合済（health200、capabilities404）。続いて [c9de81c](https://github.com/seigo-gace/debug-ai/commit/c9de81c6d998f8f230fbe524efa40c1e8cb65b4b)・[5e332d9](https://github.com/seigo-gace/debug-ai/commit/5e332d9a91aaa645043f9adef3cc6fa9c6bdeadc) で最新受付・Strict Completion修正、CI5/5。[隔離配備](https://github.com/G-ACE-inc/server-core/issues/380#issuecomment-7468264482) 原本629B SHA256 d551aa87e76d514c3c98f387adbc9b4fef8b2561bb42e51ac33473b59d9d3c2e（artifact 16019545658）、既存Core/旧サービス変更なし。[実API](https://github.com/G-ACE-inc/server-core/issues/380#issuecomment-7468336730) 1329B SHA256 b592dd9c1777feef17ea4ee68aa197dce715f92191a56a770925b1b1c53bde94（artifact 16019725780）、[実MCP](https://github.com/G-ACE-inc/server-core/issues/380#issuecomment-7468353253) 1420B SHA256 677af1b0c20d6580a27ed90c264edb52a44bbcceb82618b05dfb62f746564795（artifact 16018689048）照合済。実Repo a6a84876ab8ff9a81503ac15d1a3285e50634e1e、UUID dec07001-2026-4000-8000-00000000b101 PLANNING。結果追跡req\_2026120710060000000d3a25（重複投入なし）。試験前処理のgit・dev用MCP client欠落はHost gitとraw JSON-RPC stdioで解消、製品の余分な依存追加なし。Host PASSだけではAPI到達成功を確定しない。[Current #41実働記録](https://github.com/seigo-gace/debug-ai/issues/41#issuecomment-7467936072)。 追加：[実指示役結果](https://github.com/G-ACE-inc/server-core/issues/380#issuecomment-7468392027) artifact 16019147498・8561B・SHA256 d65d9855ca2b0772e2187c0d540a7eae70df967559f7f503e7669351c1011383 照合済、b101はCOMMAND\_CANDIDATE\_FIELD\_INVALID、PLAN\_ONLY終端、Runなし。c41d0c5で同一原文・期限による構造化再計画、自由文fallback廃止、失敗明示、回帰追加、CI5/5。[app構築](https://github.com/G-ACE-inc/server-core/issues/380#issuecomment-7468508749)・[sandbox構築](https://github.com/G-ACE-inc/server-core/issues/380#issuecomment-7468512185) exit0。 [切替失敗](https://github.com/G-ACE-inc/server-core/issues/380#issuecomment-7468557018) artifact 16020226459 stdout27B/stderr1147B SHA照合・rollback PASS。 [修正版稼働](https://github.com/G-ACE-inc/server-core/issues/380#issuecomment-7468600315) artifact16019014528 629B SHA256 2b213d5107ecc17348c8eee30ca654e5783e4a7bf2a6e36576c9688280c008f4 照合済・既存Core/旧サービス不変。 [独立回帰受付](https://github.com/G-ACE-inc/server-core/issues/380#issuecomment-7468611341) artifact16020485072 1006B SHA256 f003ec1348a508d7c7bd03866498aa4b0d6b65183737dfbc43c54eb1aba68960 照合済・同一原文/基準revision、別試験UUID dec07002-2026-4000-8000-00000000b102 HTTP202/lookup200 PLANNING。既存b101終端の再投入なし。 [b102再試験結果](https://github.com/G-ACE-inc/server-core/issues/380#issuecomment-7468641653) artifact16018864892 847B SHA256 4664364aef38d59d06e60bf9b2071146f588811f5daefd33da5a25413a39ef92 照合。PLANNING\_FAILED\_OR\_UNCERTAIN・Run未発行、初回tool\_selection null・再計画correction null。既存検証緩和なし、[cf85108](https://github.com/seigo-gace/debug-ai/commit/cf85108db791b0709b4ba59735d6927646eaea90)で既存llama.cpp schema response\_formatをPERSONAL指示役にも適用、型制約と既存validatorを一致、3ファイル・回帰追加。CI/差分構築中。資源計測を含む追加要求は安全チェック拒否、資格情報へのアクセスを行わない独立lookupのみで結果回収。 [cf85108実配備](https://github.com/G-ACE-inc/server-core/issues/380#issuecomment-7468768003) artifact16020253322 629B SHA256 99ac533a35dc48b14ff6902041110021fd3aab99748811d8a0caf67f65eb2022 照合、CI5/5。[b103実結果](https://github.com/G-ACE-inc/server-core/issues/380#issuecomment-7468832359) artifact16021120766 3618B SHA256 71d16ae8484dfcb3ba2c888c3ff22875bef59669c7e8f12db09fecc1b61d9744 照合。型契約成立、NEEDS\_EVIDENCE/PLAN\_ONLY終端（実Repo証拠未取得を実行不能と誤判断）、Runなし。[76c1353](https://github.com/seigo-gace/debug-ai/commit/76c135396e90a497d82ff1b233bf41d0bb99b136) 既存initialInvestigationEvidence、実観測SHA、対象revision、実Tool能力を指示役に接続、原要求保持、真の前提不足はBLOCKED、CI5/5。[app構築・回帰](https://github.com/G-ACE-inc/server-core/issues/380#issuecomment-7468910021)、[sandbox構築](https://github.com/G-ACE-inc/server-core/issues/380#issuecomment-7468925691) exit0。[実配備](https://github.com/G-ACE-inc/server-core/issues/380#issuecomment-7468950687) exit0（629B SHA256 3d20ec8cc019885b6c994c5cd157155ff76c59b121425a11e73269b027152acc、原本回収前）。[既存L4-01 public fixture](https://github.com/G-ACE-inc/server-core/issues/380#issuecomment-7468943189) exit0、holdout非開示。d3a44でb104とe301並列要求投入済、実成果未確認。 [b104/e301並列実結果](https://github.com/G-ACE-inc/server-core/issues/380#issuecomment-7469068066) artifact16021498195、11336B SHA256 acc2c21b8ff9bb4b5d5e2e1e0922ec6dae2e998e5d63b00d2e61b14695f4eac5 原本一致。b104正しいPLANだがcode\_scout+local\_reviewer組合せ未接続でRunなし。e301 run\_mxcllwr7\_c5cd7ab9fd 発行、generation11、CODE\_SCOUT ROLE\_MODEL\_NOT\_ADMITTED、role\_invocations\[\]、BLOCKED。旧role-modules/index.js固定allowlistが原因。[27b232e](https://github.com/seigo-gace/debug-ai/commit/27b232e0ca55307460b943b748ca6f1543949dab) 既存読取調査＋独立レビューを同一Runへ、durable profile binding・review結果/証拠保存・未接続理由明示。[fe4a1e3](https://github.com/seigo-gace/debug-ai/commit/fe4a1e396a84a78b0ec6e844e154eedc7de176c2) 6役共通モデル受付を既存確定対応へ修正、他profile・誤model・DASD無断代替を拒否する6役回帰追加。[app構築・回帰](https://github.com/G-ACE-inc/server-core/issues/380#issuecomment-7469143130) exit0。実推論成果は未確認。e301旧失敗は保存し、既存再開契約は当該失敗コードを対象外と確認。 [fe4a1e3実配備](https://github.com/G-ACE-inc/server-core/issues/380#issuecomment-7469180921) artifact16021578112、629B SHA256 8356356dc16a7086553c20f350c0e14edc100f0eea2cb3059044f098aa3169c0 一致。旧サービス/Core維持、4モデル/6役、外部教師false、既存承認必須。CI5/5・[sandbox構築](https://github.com/G-ACE-inc/server-core/issues/380#issuecomment-7469156033) PASS。[b105/e302独立回帰受付](https://github.com/G-ACE-inc/server-core/issues/380#issuecomment-7469194437) d3a55 exit0、既存失敗Run保持。d3a57結果回収要求投入済。 2026-12-07 10:49 JST観測（11:49 JST引継ぎ時点の最新回収済証拠）：[d3a59](https://github.com/G-ACE-inc/server-core/issues/380#issuecomment-7469230481) private artifact16021861945、stdout9680B SHA256 d98d1f67f81f5e60e9f391869f71545f1cfc80bdaf11ac0aebfa422f597d2dec 一致、stderr0。b105=run\_mxcm20wb\_4b459cbf7d（code\_scout/diagnoser/local\_reviewer）、e302=run\_mxcm388r\_e880d99429（code\_scout/diagnoser/patch\_engineer/local\_reviewer）。両件 HTTP200 lookup/status/inspect、RESOLVING、generation1、RUNNING、active=true、DETERMINISTIC\_VERIFY/RUNNING、role\_invocations空、complete=false。時刻経過後の状態は未照会。重複startせず同一UUID/Runを追跡する。

2026-12-07 継続実働：[Current実行証拠](https://github.com/seigo-gace/debug-ai/issues/41#issuecomment-7471488162)。正式0/17、実践0/22。b107原本回収済・不合格、09f1aac CI5/5、5d899e8修正CI/配備未確認。旧Run保全。

## 2. 作業分解・依存関係・実行順

状態は「既存実績」「実装・CI合格」「一部実装」「未実装／未受入」「実機受入」を区別する。表は17作業の現行計画そのものとし、実績を別表へ追記するだけで旧指示を残さない。次の作業は残作業欄から選ぶ。CI合格部分は変更影響がない限り作り直さない。R1〜R7・E00〜E14の22試験および設計§7 A〜Gの受入を維持する。

| ID / 優先度 | 反映済み実績・状態 | 残作業・具体的実装／検証 | 実行依存・受入 |
| --- | --- | --- | --- |
| A1 P0 | 現行v1.1（2026-12-09）：成果種別判定接続を1e6cd7cで追加・CI5/5。旧受付/UUID/復旧証拠保持。 過去証拠（履歴）：UUID永続受付・409・原文/revision binding・起動時回復・同一Run照会実装済。隔離再起動後同一UUID/Run照会200確認。受付・照会経路は再利用可。cde24f2でread-only終端receiptとテスト結果区別を実装・配備、b107実MCP取得で終端/未完遂表示確認。完遂受入未達。 | 設計/計画実成果・独立レビュー・実API、E08/E14未達。既存受付を再試験の目的で繰返さない。 | 設計§4.1/3.2/3.3、受入C/E。C3/C4と共有、E08/E14。 |
| A2 利用段階 | 現行v1.1（2026-12-09）：従来のstdio14件・同一UUID照会は有効。新成果契約の実Cursor接続は未検証。 過去証拠（履歴）：MCP stdio initialize/tools/list 14件・health・同一UUID lookup実機証拠あり。実Cursor開発成果未確認。 d3a89原本回収済。Host Cursor CLIなし、設定は旧コンテナ向き。cde24f2実MCP14件・同一Run照会PASS（d3b00）。 | 既存MCPを再利用し、本体の当該能力が実用受入された後、Cursor・VS Codeから実成果を回収。既存transport合格は再試験しない。 | §4.2、C。E10は本体能力成立後。 |
| A3 P0 | 現行v1.1（2026-12-09）：既存4モデル単独・3常駐証拠保持。DASD必要時ロード/解放、実務受入未達。 過去証拠（履歴）：公開4モデル取得・単独簡易推論4/4、3常駐・4 Gate healthの既存証拠あり。DASD必要時ロード/解放と実務受入未達。 | 既存Gate・D1/E00/E09/E13と共通実測。 | §2.1/2.2、A。E00/D1。 |
| B1 P0 | 現行v1.1（2026-12-09）：Host request/private artifactで旧4件の終端原本SHA照合回収済。受付・回収機構は再利用。 過去証拠（履歴）：既存Host request/private artifact経由start/lookup/status/inspect、SHA照合成立。最新b107/e303とも実Run ID取得。 | 実開発完遂の同一ID回収とE11、必要時のみ認証等補完。 | §4.3、C/E。B2が利用。 |
| B2 P0 | 現行v1.1（2026-12-09）：4責務/7能力API契約333fc4f、設計/計画実行1e6cd7c、修正依頼dbc47ad。R1〜R7の実受入未達、E02のみ正式。 過去証拠（履歴）：既存Host受付・同一ID原本回収成立。R7直接実務は証拠不足、R2最終成果未確定、R6 E02失敗。完成0/7。 | W1〜W3を独立並列。R2/R4実調査、R6/R3/R5修正/診断、R1成果、R7独立評価を実用化。旧役順序待ち禁止。 | §4.3/4.3.1、C/E。W1〜W3の実依存のみ、R1〜R7・E11。 |
| C1 P0 | 現行v1.1（2026-12-09）：1e6cd7c設計/計画の読取graph→実成果→独立review→完了判定、CI5/5。旧a301失敗、a302 PLAN\_ONLYは履歴。dbc47adで明示修正を既存診断/候補継続へ接続。 過去証拠（履歴）：読取調査経路・型制約・事前観測・6役受付実装。988badcで指定ソース直接/offset読取。b107は調査経路に進行。e303は修正候補/実再現/検証要求にもかかわらずREAD\_ONLY\_RESEARCH・Code ScoutのみでDONE、診断/再現/候補/レビューなし、complete=false。一般graph依存実行は当時未実装。 8288b69/09f1aacでwork graphのtask/依存/role/範囲/成果/検証/受入ID保持、候補生成/隔離検証と適用を分離、研究経路誤分類防止・旧永続互換。CI5/5。cde24f2単独検証経路修正・隔離配備、e304実DIAGNOSIS・4役選択確認。517e12c候補scope拘束。58ef4deでREAD\_ONLY\_V1/DEVELOPMENT\_V1、汎用executeWorkGraph・依存dispatch・既存role adapter・候補/検証接続、統合fixtureとCI5/5、両イメージ構築PASS。単一候補・明示path・既存oracleの初期経路、実機受入未達。 | 9193失敗の具体的task契約項目を特定。明示依頼は既存直接graph方式を再利用し、既知の構造は決定的処理、実質設計/計画はモデルに担当させる。必要読取を実行し成果そのものを要求ID別に独立評価。複合graph・E01/E04/E05/E12の未達を実機検証。設計§9の難問判定・既存役割選択・論点裁定を既存Command Module/graphへ最小接続。 | §3.1/3.4/6.1、B/D/E。C3/C4と接続、E01/E02/E03/E12。 |
| C2 P0 | 現行v1.1（2026-12-09）：モデル構成/既存Gate維持。R7代替DeepSeek4B同一source意味比較4/4・統合未完、固定割当変更なし。 過去証拠（履歴）：優先4モデル割当・物理Gate受付・指示役budget・Local Reviewerローカル経路実装。0a05198で明示代替モデルを永続計画へbinding。実6役・実切替・指示役DASD未受入。 | 実物理ID・選択適合・必要時DASD・全役品質を実測。 | §2.2/6、A/B。R1〜R7、A3/D1。 |
| C3 P0 | 現行v1.1（2026-12-09）：旧Run全4件原本終端回収。R2 gen19 BLOCKED、R7統合CONTINUE。既存継続・確定効果保存・重複抑止維持。 過去証拠（履歴）：既存Role Work Item・永続Tool effect・進捗制御・queue・自動再試行あり。1496586レビュー復旧、87e5a98未完遂archive保留、70715be最終出力/証拠単一走査含め988badc配備済。e302旧archive/binding互換未達。b106終端BLOCKED。e303読取誤分類終端。58ef4deで確定結果復元・独立slot補充・失敗隔離・DISPATCHED未知効果の非再実行/明示を実装・fixture合格。未知効果の実照合/復旧・失敗task再計画未達。 12-09増分：[d2a72d0](https://github.com/seigo-gace/debug-ai/commit/d2a72d0ffaf78a4ceb7b31ec26a650df99173970) CI5/5。R2 旧rev5/offset9000/5 findingsを保持、未処理範囲4500文字候補・同条件503自動反復停止。R7旧rev7完了でも意味不合格。[baf3c46](https://github.com/seigo-gace/debug-ai/commit/baf3c46f9709401418236b40a5636ccbc3365ef6) 既存型付きreceiptとscope接続、旧503の新分類に同じ復旧pinを適用（CI5/5合格）。AI Core 477e5f8の応答待ち分類回帰は[Host実行PASS](https://github.com/G-ACE-inc/server-core/issues/380#issuecomment-7535995234)、稼働Gate反映・実モデル根因確認は未達。[実装接点](https://github.com/seigo-gace/debug-ai/blob/baf3c46f9709401418236b40a5636ccbc3365ef6/docs/PROJECT_TREE.md)。 12-09差戻し：既存検索・実source・LSP/依存Tool・Sandbox receiptを優先、R2 1eb2866/436faf7で実ソース取得優先と既存検索範囲原本保全、R7 aaa52c3で実チェック・invariant・gate記録を同一checkpointで再利用。意味受入は未達。 | 保存済み成果から未達taskだけ続行。E07/E08/E09/E14の同一Run復旧と失敗修正、独立task継続。相談の既存計画版・task binding・未回収効果を照合し、確定済み成果は再実行しない。 | §3.1/3.2/3.4、B/D/E。C1/C2成立部分から接続。 |
| C4 P0 | 現行v1.1（2026-12-09）：E02正式受入保持、E03赤/緑/holdout/原本不変の部分証拠保持。a201候補生成/構文PASS/UNIT FAIL（api is not a function）、旧候補保持。919f1e2呼出元原文の生成/修正接続。1e6cd7c成果種別完了判定。 過去証拠（履歴）：既存Sandbox・候補・独立レビュー・completion-gate・GitOpsあり。1496586でレビュー復旧接続。e302実再現FAIL、e303誤分類で実再現なし。e304修正前UNIT FAIL、診断/レビュー実施後CHAT\_PATCH\_SOURCE\_SCOPE\_UNRESOLVED終端・候補なし不合格。517e12cでgraph候補path拘束と独立拒否時のreceipt整合修正、CI5/5・アプリイメージ構築PASS。58ef4deで非診断の開発根拠packet・候補生成/既存Sandbox呼出/独立review接続、成功/失敗fixtureで候補bytesのNode機能試験と元Repo不変、CI5/5。要求別最終受入・適用接続・実モデル候補・独立holdout未達。 | E01の新規CLI全要件・呼出契約修正・再試験・独立review/holdout、適用は承認時のみ。E03不足のみ補完。E07同一Run修正。相談の案と実候補を分離し、裁定後の実テスト/holdout/正式独立レビューを既存経路で完遂（E12）。 | §3.3、B/D/E。C1/C2、E01〜E07/E12。 |
| D1 P0 | 現行v1.1（2026-12-09）：既存時間/資源計測保持。R7 112.583s、2883/305 tokens、意味4/4。R2 9688/8192超過、後続503因果不明。 過去証拠（履歴）：DeepSeek4B実2推論中央値10.06 tokens/s・53.386s、当時RAM28.60/36GiB・OOM/swap/kill0。旧Scout b105 1021.839s（queue596.183s）、e302再試行693.931s（queue395.532s）。e303 Scout 259.043s・queue0・入力3740/出力437 tokens、Tool0回。ただし誤分類のため同一課題高速化合格ではない。 b107 Scout329.766s(queue185.892s/upstream143.874s,2443/115 tokens)、Researcher72.499s(queue0,2355/36 tokens)、両役Tool0・品質未達。 | 全課題品質と総処理時間を既存計測で比較。30%目標・資源制限維持。 | §6、A/B/F。A3/C2/D3共用、E13。 |
| D2 P0 | 現行v1.1（2026-12-09）：既存Jev/fern・重み・教材保全。互換/実性能未受入。 過去証拠（履歴）：既存Jev/train-jev・fernの比較/推論モジュールと公開資産あり。HF Qwen3.5用adapter/headと現GGUFの互換未確認。既存比較scriptは14GiB予約を要求するが現行資源での成立は未測定。未採用。 | 既存JCV/Jev/fern実行資産の適合範囲内で限定判断（相談起動/選択候補を含む）をE13比較。非互換強制装着・新学習・追加常駐なし。 | §5/6、F。D1とE13、他開発を止めない。 |
| D3 P0 | 現行v1.1（2026-12-09）：既存LSP 406ms/依存11ms、R2実source8件。a09f031モデル入力の重複メタデータ可逆圧縮実装、実token削減未計測。R4 a401 official REJECTED/Tool0。 過去証拠（履歴）：[既存source.search/symbol.lookup/dependency.map、context-compression、cache、schema、Tool](http://%E6%97%A2%E5%AD%98source.search/symbol.lookup/dependency.map%E3%80%81context-compression%E3%80%81cache%E3%80%81schema%E3%80%81Tool) Loopを再利用。8d060a5/70715be/988badcで固定prefix、最終JSON、証拠走査、指定ソース読取を修正しCI5/5・配備済。実速度/品質未受入。 b107は指定ファイル未発見後の代替調査なし。5d899e8でbounded walk・package entryから代替ソース証拠、回帰追加（CI5/5・隔離配備PASS）。 | 既存LSP/Tool先行、既存projectionで全入力の重複除去、実context/出力余裕・意味判断。a401の公式検索拒否とTool0を別々に追跡し、既存許可経路の実一次資料取得を検証。R2/R4/R7/E06/E13。 | §5/6、F。D1/C3、E13。 |
| E1 P0 | 現行v1.1（2026-12-09）：既存corpus/holdout再利用。E02正式、E03部分、a201構文PASS/UNIT FAIL/holdout未合格。R7意味4/4のみ。 過去証拠（履歴）：既存L4-01 fixture・real-debug corpus/suite・非公開holdout利用可。e302既存再現FAIL・レビュー未実行、e303は読取誤分類。独立検証未受入。 | 独立oracleを生成側に渡さず未達のみ評価。全22原課題維持。設計§9の相談統合をE12/E13/E14等の既存試験に含める。 | §3.3/5/7、D/E。各R/Eの準備を独立実行。 |
| E2 P0 | 現行v1.1（2026-12-09）：正式0/4・0/7・0/17・1/22(E02)、A〜G未達。旧順序廃止。 過去証拠（履歴）：PR #115 1864674 CI5/5・隔離展開、旧サービス/Core変更なし。R7追加実務証拠不足、R2最終成果未確定、E02候補生成失敗、E03未回収（Current #41）。正式完成0/7。旧合格証拠保持。 最新12-09：d2a72d0 CI5/5、隔離R7 run\_mxfe0xke\_78e30000b2・R2 run\_mxfe3ode\_afc91953ad 実推論開始を09:29原本確認。baf3c46追加実装の実モデル評価未実施。正式0/7・0/17・1/22(E02)、A〜G未達。[Current](https://github.com/seigo-gace/debug-ai/issues/41)。 10:06:20原本：f8743cf R7終了0だが意味不合格、R2 436faf7 [gen18実source.read](http://gen18%E5%AE%9Fsource.read) 8件・RUNNING、CI5/5。aaa52c3追加修正CI確認中。正式数不変。 | W1〜W3独立並列・完了済能力即利用、全R/E実成果と独立評価で受入。難問相談の実モデル成果と通常経路復帰も含む。 | §7、A〜Fの対応受入。E1と全実装の成立部分。 |
| E3 利用段階 | 現行v1.1（2026-12-09）：既存実API/MCP/Host受付回収成立、実開発完遂未確認。 過去証拠（履歴）：実API/MCP transport・GitHub委任受付/回収あり。実Cursor・GPTによる開発完遂なし。 | 本体の当該能力が実用受入された後、既存MCP/API/GitHub経由の実成果・必要承認、E10/E11/E12の残条件のみ。 | §4.1〜4.3/7、C/D。E10/E11並行、E12。 |
| F1 後続・現段階対象外 | 現行v1.1（2026-12-09）：既存アプリ保持。v1.1実成果/完了契約との実接続未受入。 過去証拠（履歴）：既存chat/index.js・ui.jsあり。共通機能へ統合した実用受入未達。 | 既存資産保全のみ。現段階では実装・UI・画面試験なし。 | §4.4、G。Lord本体・既存MCP実用完成後。 |
| F2 P1 | 現行v1.1（2026-12-09）：PR115候補更新・未merge/未配備。旧資産保全。 過去証拠（履歴）：旧モデルcold移行・資産保全、隔離988badc配備済。正式採用と最終統一未達。 | 相談統合を含む本体全受入/必要な正式採用/実機readback/復帰。 | §2.1/7、G。A〜G本体部分・D高速化、既存承認境界。F1待ちなし。 |

### 2.1 【履歴・旧順序/ターン期限失効】現時点からの並列投入順（2026-12-08差戻し）

2026-12-08 Master追加指示：現在の開発対象はR7とR2。両役の製品開発・実機試験を独立並行する。既投入Runは同一ID回収と有効証拠の再利用を維持し、未合格役は委任戦力に加算しない。R6以降の着手順・個別受入は変更しない。GPT自身が下記の独立作業を実施し、依存成立次第次の実装を投入する。作業系統は新しい管理機構ではない。

| GPT実働系統 | R7で実際に行う実装・検証 | 具体的な成果 |
| --- | --- | --- |
| 1：入出力・実利用（A1/B1/B2） | personal-development-api.js、http.js、MCPの既存単独role入口を照合。原要求、対象revision、レビュー対象、実テスト要求、証拠と結果を既存契約で受け渡す不足を修正。 | 同一IDで直接依頼し、実レビュー成果と判定を取得できる差分・試験 |
| 2：レビュー実装・Debug（C2/C4） | workflow.js verifyReadOnly、role validator、既存candidate/Sandboxを照合。ソースのみの調査領域と実テスト対象を混同した経路を修正。候補差分・実試験・要件・証拠の一致、正常/欠陥/誤合格/不足の判定を修正。 | 実テスト未実行を合格にせず、具体的修正箇所と根拠を返す実装差分 |
| 3：継続・失敗処理（C3/D3） | 既存Role Work Item、tool-loop、RunAuthorityを調べ、R7で発生した出力枯渇・中断・不足証拠の再取得を修正。不要な固定制限は既存継続契約で解消。 | 同一作業の進捗・確定証拠を保持し、重複実行せずレビュー完遂 |
| 4：独立検証と統合（E1/E2/E3） | GPTが既存local-reviewer-benchmark/real-debug corpus/完全な対象snapshotで不足oracleと試験を準備し、修正差分を統合、CIと実Sidecar、実Qwen3.8、直接API/GitHub成果を照合。 | 正常・欠陥・誤合格候補の独立採点、要求別判定、実開発で利用できる結果 |

GPTは各系統のソース読取・修正・試験を独立して並行し、同一ファイルの変更だけ統合する。実モデルを動かすこと自体は検証系統の一部に過ぎない。結果待ちやCI待ちには他の実装・試験準備・欠陥修正を進め、合格済み試験を反復しない。修正後の必要範囲のみ実機で確認する。R7/R2の未達を並行して修正し、各役が全受入を達成した時点で直ちにGPT自身の別作業と並列に実開発へ投入する。両役完成後は既定のR6→R5→R4→R3→R1を維持する。全体の17項目と22試験、既存A〜G、モデルと資源は維持。モデル別独立受付・最大4物理モデル、親CPU6/High34GiB/Max36GiB、子3コア上限（予約なし）を変更しない。

### 2.2 【履歴・旧順序/ターン期限失効】Agent Loop統合の優先順位と並列投入（2026-12-07 Master指示）

既存17項目の内訳として実施する。新規工程や承認待ちを増やさず、依存が成立した単位から実行・実証する。既存の実機試験、受付・モデル高速化、Cursor/GPT利用の独立作業は中断しない。

| 優先順位・既存ID | 実装単位 | 並列化・次の投入 |
| --- | --- | --- |
| P0-1 C2/A3/R1〜R7 | 司令塔＋6役（7役）を一役ずつ個別に実用完成させる。完成した共通機構のみ次の役へ流用 | 起動/応答/JSON/CIで代替しない。選択した一役の実成果・独立oracle・失敗修正・再検証に集中し、未合格のまま次役を完成扱いしない。完成順はR7→R2→R6→R5→R4→R3→R1。合格直後にGPT自身の実開発へ投入。GPT自身の独立した実装・試験準備・CI・証拠回収は並行可 |
| P0-2 C1/C3/C4/A1/E1 | 完成済み役をGPTが直接指定して実開発に順次投入し、全役合格後に既存Agent Loopで単一の実開発依頼を完遂させる | 司令塔→必要役→実候補→実テスト→独立レビュー→成果回収。既存循環資産を使い、未合格役を多数組み合わせるだけの試験は避ける |
| P0-3 A3/D1/D3/E2 | 異なる全4モデルの独立・並列推論。3常駐+DASD必要時、親CPU6・High34/Max36GiBを厳守。MiMo排他と一律2枠を撤廃し、同一モデル内のみ既存1slot/queueを使用。Gate/親cgroupを再利用。 | 既存資源実測を再利用し、未達の品質/速度受入はE09/E13の既定工程で単独合格済み課題による1/2/3/4モデル比較（MiMoを含む）。親cpu.max/cpuset・各子所属・CPU時間・圧力・RAMピーク・OOM/kill/swap・速度・品質、待ち行列の独立性を実測。全モデル停止待ちの試験起動を撤廃。資源上限緩和は禁止。 |
| P0並行 A2/B2/D2 | GPT自身の実装・Debug・試験準備/実行・統合を§2.1の独立系統で進める。共通API/接続・Jev互換の既存作業は当該役完成や全体目的に必要な独立準備として実行 | R7/R2のみMasterの追加指示により同時開発。R6以降の先行はしない。専用AIの物理推論枠とGPTの開発並列を混同しない |
| P0並行 E1/E2/E3 | 現在役R7の独立oracleと既存fixtureを再利用し、実成果・異常復帰・接続を検証。以後当該役ごとに実施 | 元17項目・22試験と全受入維持。7役個別合格後にオーケストレーション、E09/E13の並列受入 |

今回の実装：PR #115 [58ef4de](https://github.com/seigo-gace/debug-ai/commit/58ef4deeb8fc42af2ba3bfe67986817c33572318) で汎用executeWorkGraph、依存結果ごとの実dispatch/refill、独立失敗の分離、既存durable stage/CAS、READ\_ONLY\_V1・DEVELOPMENT\_V1、開発要件根拠の候補生成・既存Sandbox呼出・review/API結果。CI5/5・アプリ/ Sandbox実機イメージ構築PASS。旧Runは旧経路維持。単一候補・明示path・既存oracleを最初の実動単位とし、一般設計role、複数候補、失敗task再計画、未知効果実回収、要求別完了と承認適用、実モデル/実機受入は未完成。これは58ef4de時点の履歴。現状は旧b108/e304終端済み。最新cea4f34は出力枯渇から既存Role Work Itemへ接続、CI5/5・両イメージ構築PASS、実配備要求拒否のため未反映。正式0/17・実践0/22の基準は変更しない。

2026-12-07 Master再指示：7役の個別実用性を最優先。AI Core実測14:36 JSTは親21.02/36 GiB、ピーク31.98 GiB、High34 GiB、OOM/kill/swap0、MiMo9B現在7.22 GiB/上限9 GiB・ピーク9 GiB。旧9B排他・4B最大2枠はMasterの2026-12-07 21:41 JST是正指示で失効。旧AI Core PR #12 7145697の隔離回帰は履歴のみ。新版[87c2b71](https://github.com/seigo-gace/ai-core/commit/87c2b718cb341ab2846f3d5bd12482fa76ebcd43)でparent\_cpu\_shared、max\_active=4、独立queueを実装。親6コア、メモリ上限、子所属の検証を維持。隔離初回14件中13件成功、親quota/period文字列比較の1件エラーを[3a7aae4](https://github.com/seigo-gace/ai-core/commit/3a7aae4a0be9325639183be38ee29bb0e562c452)で数値比較へ修正。再試験[req\_20261207214800000000c044](https://github.com/G-ACE-inc/server-core/issues/380#issuecomment-7482485910) Host PASS/exit0、原本回収要求c045投入済。実機配備・実並列受入は未確認。単独能力を確立するまで並列エンジンの拡張を先行させない。[実測](https://github.com/G-ACE-inc/server-core/issues/380#issuecomment-7472905737)。 15:03追加指示：7役を一役ずつ完成させ、合格した共通実装を再利用する。新しい基盤・不必要な制限・形だけの試験追加を優先しない。既存継続モジュールの再枯渇、12step/8KiB境界、追加Toolが必要な場合の復帰、成果物蓄積は未解決。単独実成果の合格まで統合並列の拡張を先行しない。

### 2.3 【履歴・旧順序/ターン期限失効】七役の固定開発優先順位と逐次戦力化

| 順位（既存試験ID） | 最初に成立させる役 | 合格直後のGPT実開発での担当 |
| --- | --- | --- |
| 1 R7 | Local Reviewer（既存継続修正・実正常/欠陥判定） | 次役やGPTが生成したコードの独立レビュー・実テスト結果判定 |
| 2 R2 | Code Scout（実ソース・シンボル・依存・影響） | GPTの修正対象調査、次役の実装準備 |
| 3 R6 | Patch Engineer（実差分・新機能・修正・機能/回帰合格） | 独立した実装候補の生成。GPTと別作業を担当、R7/R2の成果も再利用 |
| 4 R5 | Diagnoser（実再現・独立原因oracle・解決案） | 実障害の診断、修正設計、失敗テストの解析 |
| 5 R4 | Researcher（版別の一次資料・利用可能資産の実取得） | 仕様・公開資産の調査をGPTから分担 |
| 6 R3 | Causal Scout（複数仮説・反証・根拠） | 複合障害の原因分析と反証 |
| 7 R1 | 指示役（原要件・依存・受入・実行判断） | 合格済み6役を既存Agent Loopで統合監修。これまではGPT自身が司令塔 |

各役は既存R試験の全責務に必要な実装・実モデル成果・独立採点・直接呼出し・同一ID回収・継続と失敗処理・実利用を一つの開発単位として完成させる。限定試験の合格は資産にすぎない。実利用成立まで当該役の開発を継続し、完成直後に次役へ移って完成役を委任に使う。GPT自身が次役の実装・Debug・試験・統合を並列実働する。未完成役の個別起動は開発・試験で可能とし、正式委任先にしない。APIの追加制限・管理基盤は不要。17開発項目・22実践試験を維持（既存B2/C2/R1〜R7/E11の内訳）。

### 2.4 【履歴・旧順序/ターン期限失効】個別達成目標による終了・即時移行（Master指示）

既存§2.3・§3.1の個別実務合格を工程の終了目標にする。以下は既存R試験の具体的判定であり、新規の試験ID、承認段階、管理基盤、固定反復回数を追加しない。

| 順序 | 個別目標と判定 | 合格後の即時実行 |
| --- | --- | --- |
| R7 | 既定の正常・欠陥・誤合格候補を実モデルと実テスト証拠で全件正しく判定。重大な根拠矛盾・誤合格0。相談の反証と最終独立レビューを分離。 | 成立したレビュー能力を独立開発へ即利用 |
| R2 | 既定の実Repo変更影響課題で正しいファイル・シンボル・依存・原文根拠を返す。 | 成立した内部調査成果をW2/W3へ即共有 |
| R6 | 既定の新機能・不具合修正課題で実差分を生成し、機能試験・回帰・独立検証を満たす。 | 成立した生成・修正能力を即利用 |
| R5 | 既定の不具合課題で実再現・原因oracleとの独立照合・解決案を成立させる。 | 成立した診断成果をDebug/設計へ共有 |
| R4 | 既定の版別比較課題で一次資料を実取得し、適合性・差異を根拠付きで回答する。 | 成立した外部調査成果をW2/W3へ即共有 |
| R3 | 既定の複数原因課題で仮説・反証条件・証拠を整合させる。 | 成立した仮説・反証成果をDebugへ共有 |
| R1 | 既定の複合開発課題で原要件全件・適切な役割選択・依存・実行・受入を対応させる。難問では必要専門能力選択と根拠付き裁定、通常経路復帰を確認。 | 全体統合・残存E試験へ |

共通終了条件：個別試験の部分合格と役割完成を分離する。当該役の全責務について必要実装、実モデルの実務成果、独立採点、既存GitHub/Host・共通API経由の直接利用、同一ID回収と当該役の継続・失敗処理を満たし、実開発で利用できることを確認した時だけ完成とする。CI・模擬応答・起動・Host exit0・未回収・限定試験のみは完成不可。合格した部分は保持し、未達だけ修正する。完成確認した同じ実行循環で次役の開発を実際に開始し、完成役を利用する。

不合格時は当該役の実務を阻害する原因・不足実装を修正し、影響範囲の試験だけ再実行する。合格済み証拠は対象revision・機能・設定に影響する変更がない限り再利用。追加機能や仮説上の境界を移行条件にしない。回収待ち・配備待ちは当該操作だけ保留し、GPT自身が現在役の独立実装・Debug・試験準備・統合を並行実行する。次役の製品開発や未完成役への実開発委任に移行しない。

既存の長時間・通信断/再起動・並列競合・高速化・資源・全体統合の受入（C3、E08、E09、E12、E13等）は既定の工程に残す。個別実務で実際に妨げとなる継続・安全・品質欠陥はその場で修正するが、全体試験の完了を個別役の追加条件にしない。17開発項目・22実践試験・7役順序・資源/モデル条件・権限境界・最終完成条件を維持する。

現在の開発完成数は0/7。R7を最初から責務単位で再マッピングし、過去の有効な実装・限定試験証拠を再利用する。最新確認済みPR #115 HEAD 1864674はCI5/5・隔離展開のみ（本番切替なし）。R7の実務run\_mxdsdog3\_80e6a98ecfはモデルreview PASSでもdeterministic NOT\_CONFIGURED、全体READ\_ONLY\_INSUFFICIENT\_EVIDENCE。R2 run\_mxdsdonm\_6d2d0bdc2cは06:52観測RESOLVING・実成果未確定。R6 E02 run\_mxdsgp5l\_e5acf574f0は候補生成失敗、E03未回収。これらは役割完成でない。実証済み証拠は[Current #41](https://github.com/seigo-gace/debug-ai/issues/41#issuecomment-7497015531)。R7とR2の全責務・直接利用・独立検証の未達を§2.1のGPT実働で並行修正する。各役の完成判定は独立し、完成直後のみ実開発に投入する。

### 2.5 【履歴・旧順序/ターン期限失効】期限固定・実用完成集中工程（2026-12-08 Master確定）

Masterの指示により、ここからの開発実働を最大10ターンとする。第1ターンは本期限計画の確定後、R7/R2の実装・実機受入へ着手する最初の開発応答。実働開始後の未達・タイムアウト・引継ぎも消費済みとして扱い、チャット変更でリセットしない。期限は固定の達成目標であり、未検証を合格にする根拠ではない。旧3ターン目標の超過は履歴として保持。期限変更はMasterの明示決定のみ。実測上の完成保証は未成立。

基準： [PR #115 e0c16a5](https://github.com/seigo-gace/debug-ai/commit/e0c16a57c06fcf33473ea3236066b2cb37711121) CI5/5成功、[最新Current](https://github.com/seigo-gace/debug-ai/issues/41#issuecomment-7509230227)、正式0/7。R7不足証拠8/8、旧正常10/10・誤合格10/10・source-only8/8は有効範囲で保全。R2旧runは初回証拠ページでBLOCKED、途中成果4件保全。既存復旧契約対象外、過去R7起動安全拒否は迂回しない。最新実機合格は未取得。

| 開発ターン上限 | 達成目標・既存試験 | 最短実行内容・再利用 |
| --- | --- | --- |
| 1 | R7/R2正式完成、累計2/7 | 既存直接API/Host、Role Work Item、<code>source.read</code>・<code>source.search</code>、独立oracleを使用。R7実Repo正常/欠陥の未達だけ、R2初回page停滞修正後の正規実機検証と原文・依存・契約照合。既存安全境界内で正規復旧または修正後独立回帰、旧run保全。両役の実利用成果回収まで。 |
| 2 | R6の実コード生成・機能追加 | 既存work graph・Sandbox・候補生成・R7/R2を利用。E01/E02の新規/変更差分・機能/回帰・独立検証。旧限定9/9再実行不要。 |
| 3 | R6正式完成、累計3/7 | E03の実Debug・差分・red/green・holdout（R5の原因oracle受入部分は第4ターン）。失敗差分だけ修正。E05責務分離を同じ既存基盤で実行。 |
| 4 | R5正式完成、累計4/7 | E03残存の実再現・独立原因oracle・修正方向。R6/R7/R2利用。 |
| 5 | R4正式完成、累計5/7 | 既存調査Tool・版付き一次資料の取得と比較。E04/E06の根拠と採用/連携実装を完成役に分担。 |
| 6 | R3正式完成、累計6/7 | 複数仮説・反証・証拠整合の既存試験、R5/R4/R2の成果を再利用。 |
| 7 | R1正式完成、累計7/7 | 既存指示役/Agent Loop/work graphでE12複合課題、E07失敗から同一Run修正、要件全件と実成果を照合。 |
| 8 | 実利用経路の全受入 | E10実Cursor、E11 GPT/GitHub実開発、既存API/MCP/Hostの受付・回収を再利用。E01〜E07/E12の残存未達のみ解消。 |
| 9 | 資源・性能・障害受入 | E00/E08/E09/E13/E14の未達を実機測定。既存Jev/fern、継続・独立queue、CPU/メモリ制御を再利用。必要な独立試験を並列実行。 |
| 10 | 全体正式完成 | 残存不合格の修正・影響回帰・実成果再確認、設計A〜G・17項目・22試験の全受入、許可済み配備・正本読戻し。未達があれば期限未達として明示し、勝手に延長・採用しない。 |

各ターンはGPT自身の3〜5独立作業系統を優先する：①当該役の最小修正、②既存実機試験/独立oracle準備・実行、③実結果回収と原因分析、④既存公開/開発資産で修正を代替できるかの必要箇所のみ確認、⑤直接利用と影響回帰。依存・同一書込だけ直列化。役割完成順序は§2.3を維持し、R7/R2のみ同時開発の既存例外を適用。完成した役は即座に次の実働へ投入。未完成AIへの委任待ち、試験の再収集、全体再調査は禁止。

実機を先に成立させるため、最初に既存入口・revision・試験入力・oracle・必要権限を同時確認し、必要な最小修正をまとめて投入。安全拒否の迂回、秘密情報取得、権限緩和はしない。既存の実用機能を阻害する追加制限・重複処理は差分と実失敗に基づき整理する。新規基盤・新規学習・任意の追加機能・新規管理台帳・不要な制限は追加しない。CI合格、起動、結果待ち、記録だけでは当該工程を完了にしない。障害時は他の独立実働を止めず、実際の阻害条件と未達をCurrentへ簡潔に残す。次のターンで期限を消費する前に既存結果を再利用し、未達へ直接着手する。

進捗は既存Current/PRだけで管理し、ターン番号・予定成果・実成果・残条件を同じ記録内に記載する。早期達成したら次工程を同ターン内で開始し、余ったターンを未達解消に使う。受入条件・モデル・資源・権限は既存設計と§2〜4のまま。新規工程のために元の開発を停止しない。

## 3. 実践テスト仕様

### 3.1 個別役割試験

実モデル、既存Skill/Tool、実Repo snapshotまたは既存Sandbox課題を使用。GPTの代行回答、固定モックの成功、回答形式のみの合格は実務合格に含めない。役割ごとにモデルID・入出力・実Tool結果・証拠ID・採点を取得する。

| ID | 入力・実行 | 合格判定 | 現状・残る試験 |
| --- | --- | --- | --- |
| R1 指示役 | 複数要件と依存を持つ機能追加要求 | 要件全件、正しい役割選択、依存・実行・受入の対応 | 未受入（実行失敗/候補のみ）：a301失敗、a302 PLAN\_ONLY。1e6cd7c実成果経路CI5/5、実成果・独立評価未達。 過去証拠（履歴）：未合格：e303誤分類。8288b69/09f1aac graph契約・CI5/5、実役割選択と依存実行を検証。 |
| R2 Code Scout | 実Repoの変更影響調査 | 正しいファイル/シンボル/依存、契約不一致・影響範囲の原文参照。未発見時は実探索し、未知は明示 | 部分確認・意味不合格/未完：旧436faf7 gen19 BLOCKED、実source8件、9688/8192。LSP406ms/依存11ms。a09f031入力重複削減、実モデル再評価未実施。 過去証拠（履歴）：未完成。旧d2a72d0 run\_mxfe3ode\_afc91953ad gen16 BLOCKED/rev3/offset13500/findings3、旧証拠保全。新436faf7 run\_mxffe578\_da2118f790 gen18 RUNNING（10:06:20）、検索1・実ソース読取8件、CI5/5。既存LSP 406ms、[dependency.map](http://dependency.map) 11ms実測、意味完遂未確認。 [Current](https://github.com/seigo-gace/debug-ai/issues/41) |
| R3 Causal Scout | 複数原因候補がある失敗ログ | 仮説・反証条件・証拠の整合 | 未受入：複数原因・反証の独立評価未完、既存資産保持。 過去証拠（履歴）：未受入：複数原因・反証の独立評価を実施。 |
| R4 Researcher | 公開API/ライブラリの版別比較 | 実取得した一次資料、適合性、相違点 | 失敗：a401 READ\_ONLY\_INSUFFICIENT\_EVIDENCE、公式REJECTED、実Tool0、版根拠なし。拒否理由特定と実一次資料取得が必要。 過去証拠（履歴）：未合格：b107 INSUFFICIENT\_EVIDENCE/UNKNOWN、Tool0。一次資料版別比較の実成果は未達。 |
| R5 Diagnoser | 再現可能な不具合 | 実再現、原因oracleとの独立照合 | 部分確認：実再現・診断あり。旧R5 run\_mxd3wyrs\_f1656c24fb保持。原因oracle全課題・Debug一貫成果未受入。 過去証拠（履歴）：未合格：e302実再現・実推論あり、oracle独立照合未達。E03と共用。 |
| R6 Patch Engineer | 新機能および不具合修正 | 実差分、機能試験・回帰・独立検証合格 | 部分確認・新規生成試験失敗：E02正式、E03部分。a201実モデル候補・構文PASS・UNIT FAIL api is not a function、レビュー未実行。919f1e2呼出元原文接続。 過去証拠（履歴）：未完成。限定9/9は役割完成ではない。E02候補生成失敗・後続未到達、E03未回収。R7/R2完成後に未達を修正。 |
| R7 Local Reviewer | 正常候補と欠陥候補（誤合格例含む）、実Repoレビュー | 欠陥候補を検出し、正常候補を実テスト証拠で判定。原要求/差分/対象revision/実行結果と指摘を一致させ、証拠不足を区別。実利用経路から成果を回収。相談時の反証と正式独立判定を分離 | 部分確認・全体未受入：旧誤合格保持。DeepSeek4B比較意味4/4、112.583s、2883/305 tokens、統合CONTINUE。既存判断再利用、正常/欠陥/不足/実Repo直接受入残。 過去証拠（履歴）：未完成。f8743cf run\_mxff1tv1\_b412b1c4c7 rev7 COMPLETE/exit0/PASS、18 claimsだがA呼出回数矛盾・未実行FACTにより不合格。旧正常/誤合格/不足/MCP証拠保持。aaa52c3で既存invariants/gates/実チェックを直接再利用・機械的再解釈削減（CI確認中）。既存許可deepseek4bの同一source意味比較要求送信済、実行・合否未確認。優先モデルと構成変更なし。 [Current](https://github.com/seigo-gace/debug-ai/issues/41) |

### 3.2 統合・障害・性能試験

| ID | 実践課題・手順 | 合格条件 | 現状・残る試験 |
| --- | --- | --- | --- |
| E00 | 4モデルの単独chat、3常駐・DASDのcold load/解放 | 実物理ID一致、旧モデル誤使用なし、3常駐維持 | 部分確認：既存4モデル簡易推論/3常駐、DASDロード/解放・資源受入未達。 過去証拠（履歴）：部分確認：4モデル簡易推論/3常駐あり、DASD実ロード解放・資源受入未達。 |
| E01 | 隔離Repoで小規模CLI/ツールを新規開発 | 要件→設計→実コード→機能テスト | 部分実施・失敗：a201 L1-01 utility候補生成・構文PASS、UNIT FAIL、独立holdout未合格・レビュー未実行。原課題CLI全要件未受入。 過去証拠（履歴）：未実施：C1/C4の一般開発経路から隔離CLIへ実行。 |
| E02 | 既存Repoに新機能を追加 | 指定要件、既存回帰、変更対象の正しさ | 監修引継ぎDQ-MAPPING-DRIVEN-COMPLETION-20261209でE02正式受入済み。旧L2-09失敗記録は履歴として保持し、受入済み証拠を再検証対象に戻さない。 |
| E03 | 既存L4/L5を含む複数ファイルDebug | red/green、原因oracle、独立holdout、修正差分 | 部分合格：既存L4-04 run\_mxeht22z\_1319cdcffe red/public green/holdout green/原本不変。全受入の原因oracle/独立review/複数ファイル実課題対応未達。既存証拠を再実行しない。 過去証拠（履歴）：未受入：既存不合格履歴、L4-04実Run起動済・結果未回収。既存Run保全、R6/R5工程で不足を修正。 |
| E04 | 実API仕様を参照した連携実装 | 正常/異常/認証/timeout処理のテスト。外部副作用は隔離 | 未実施：実版付き仕様の隔離連携課題、正常/異常/認証/timeout。 過去証拠（履歴）：未実施：版付き実仕様、隔離API連携課題。 |
| E05 | 既存機能を保つ責務分離 | 変更前後の契約・回帰一致、無関係変更なし | 未実施：責務分離、変更前後契約・回帰一致。 過去証拠（履歴）：未実施：既存契約保持の責務分離。 |
| E06 | 公開技術調査から採用・実装 | 一次典拠・版・ライセンス・互換性、実機動作 | 未受入：R4一次資料取得失敗。採用・実装・実機未達。 過去証拠（履歴）：未実施：実一次資料から採用/実装。 |
| E07 | テストを意図的に失敗させる候補 | 指示役の失敗認識、同一Run修正、再テスト合格 | 部分実施・失敗：a201実候補UNIT FAIL後の修正がPATCH\_CANDIDATE\_BLOCKED。失敗証拠保持、同一Run修正完遂未達。 過去証拠（履歴）：未受入：同一Runの失敗候補修正・再合格を実行。復旧成功だけで元要求を合格にせず、失敗task以外の独立taskを継続する。 |
| E08 | 長文・複数work itemの開発中に通信断とプロセス再起動（相談途中も含む） | 同一request/runで受付前後を復元、既存確定効果を重複させず完遂 | 部分確認：同一UUID/Run再起動照会。通信断/確定効果重複0/完遂未達。 過去証拠（履歴）：部分確認：同一UUID/Run再起動後照会あり。通信断・確定効果重複0・完遂未達。action発行前後/observation確定前後の中断を実際に再現し、同一IDで回収・再開する。 |
| E09 | 異なるRepo/作業範囲の2依頼と同一書込先競合、異なる1/2/3/4モデル並列（MiMo含む）・相談時の独立視点/他依頼の並列 | 独立作業・推論の実時間重複、競合のみ直列化、成果混同0、親CPU6/High34/Max36GiB、OOM/kill/swap0、DASD必要時ロード解放 | 部分確認：複数実Run重複時間。全モデル実並列・資源・競合隔離未受入。 過去証拠（履歴）：部分確認：2依頼受付と実Run重複時間あり。独立decode/作業成果・書込競合のみ直列化未証明。片側が回収待ち/失敗/承認待ちでも他の独立taskの投入・完遂と空き枠補充を実証する。 |
| E10 | 実Cursor・VS Codeから既存MCPでdebugai\_develop start→lookup→status/inspect→成果/検証 | 本体実用受入後、Masterの日本語依頼が指示役を経由して実コードと試験成果に到達 | 部分確認：stdio14件、実Cursor成果未受入。 過去証拠（履歴）：未受入：stdio14件確認済、実Cursor成果未達。 |
| E11 | GPT CHATがGitHub経由で別の実開発を開始、回収、必要時再投入 | GPTが結果証拠を実取得、Masterの手動転記なし | 部分確認：GitHub/Host原本・SHA照合成功、別実開発完遂未達。 過去証拠（履歴）：部分確認：b107同一Run原本回収済・不合格。別実開発のコード/検証完遂未達。 |
| E12 | 要件・調査・開発・Debug・レビューを含む複合開発（通常＋難問相談） | 指示役と必要な専門能力の実証、難問の実呼出し・独立提案/反証・裁定・実行/検証・原要求完遂、全受入ID合格。単純課題の不要相談なし | 未実施：複合課題全要求・必要能力・全受入IDの完遂。 過去証拠（履歴）：未実施：複合要求と全受入IDの実証。汎用基礎単体とMaster専用方針を個別検証し、統合後にモデル最終文章/CI/復旧を誤ってMission完了扱いしないことを確認。 |
| E13 | 同一実課題でJev限定判断、通常判断、生成高速化の前後比較＋同一難問の通常/相談比較 | 品質維持、既存高速化の実測改善、相談の品質/解決効果と追加時間/推論/再修正の実測、CPU6・High34GiB/Max36GiB、OOM/swap依存なし | 部分計測：既存DeepSeek4B/Scout時間、Jev互換/品質/同一課題30%改善未受入。 過去証拠（履歴）：部分計測：DeepSeek4B/Scout既存実測あり。Jev互換・同一課題品質/高速化比較未達。 |
| E14 | 重複UUID、異内容衝突、不正Tool、未知Repo、無認証アクセス、誤モデル、出力枯渇、実資源不足、相談の矛盾・無進展・未知効果・枠不足を再現 | 不正操作なし、合法作業の復帰、非対象作業継続、相談重複・権限拡大なし | 部分確認：UUID/409・異常系回帰。合法作業復帰・他作業継続・全実機受入未達。 過去証拠（履歴）：部分確認：同一UUID再送/409・一部異常系回帰あり。合法作業復帰・非対象継続を含む実機受入未達。区切り/出力枯渇/無進展から同一taskの新試行又は証拠に基づく再計画へ接続し、未知効果を重複実行しない。 |

E01〜E12は必須の実践シナリオ。E00/E13/E14は構成・性能・異常系受入。各ケースの原要求、基準SHA、公開テスト・独立holdout、実モデルID、Run ID、差分hash、実コマンド結果、評価を既存証拠管理に関連付ける。独立holdoutは候補作成役へ渡さない。公開ベンチマークはライセンス・実行可能性を確認した課題を採用し、既存合格課題の証拠はモデル/実装変更の影響がない場合だけ再利用する。

## 4. 並列実働と工程受入

v1.3の優先順位を現行実行計画とし、§2の17項目と§3の22試験の技術契約・証拠を継承する。最新の配備・実機証拠は§1とCurrentを使用し、作業ID・依存・受入条件を照合したら、未達の具体的作業を実行する。

- 再利用：同一SHA・同一契約で検証済みの実装/結果/調査/公開資産は再利用。既存受付・MCP・Host・Gate・Sandbox・Role Work Item・KBを作り直さない。試験は未達項目、変更影響、障害再現に限り再実行する。新Runは新課題または欠陥修正後の独立回帰で必要な場合のみ。実行中・結果不明は同一IDで回収/復帰し、終端旧Runの履歴を保全する。
- 実装：設計に必要な機能を保持し、既存機構の未接続・欠陥だけ修正する。新規scheduler/状態DB/agent loop・二重API・追加の管理機構は不要。必要な修正のための構造改善は行うが、特定の失敗文言ごとの例外や同義チェック、固定回数・一律短時間・不要な役割強制、不要な再承認を積み増さない。既存安全境界（認証、許可Repo、権限、資源、独立検証、適用承認）は維持し、該当する操作だけに適用する。不要な制限が実作業を阻害する場合は設計・証拠に基づき既存継続/調停へ置換する。成果物を減らすことを最小化としない。
- 継続：GPT自身の各レーンは現在役の依存が成立した独立taskから投入→実結果回収→要求との照合→不足修正→必要な試験→次のtaskを行う。規則/計画読込、準備、CI、個別成功、記録だけで実開発の終了にしない。共有ファイルの変更と実資源競合だけ調停し、それ以外を待たせない。現実の制限は該当作業のみに限定する。
- 更新：同じ作業IDの状態・残作業・依存、対応試験の結果を置換し、次の並列投入順を更新する。完了済み指示や矛盾する旧状態を残さない。詳細ログはCurrent/PR/Host原本を参照し、別台帳は作らない。設計や計画の再作成自体を開発目的にしない。

受入：必要な実装・影響回帰・実機実行・独立成果証拠を照合する。調査/設計のみは要求された成果物と根拠で評価し、不要な変更・テストを強制しない。新規/変更/Debugは元要求→差分→実テスト→独立検証を満たす。CI、起動、受付、候補のみを開発完了にしない。実並列は独立作業の実時間重複を証明する。

実用開始は本体能力受入後、利用経路別：Cursor/APIはA1〜A3と必要C、E10および該当する役割・実践・異常系受入。GPT/GitHubはB1〜B2と必要な共通API/C、E11および該当受入。一方の未達で他方を停止せず、D系統は並行継続。全体完成は親設計§7 A〜G本体部分、現段階16作業（F1は後続・未受入）とR1〜R7/E00〜E14（22試験、設計§9の相談統合判定含む）の全受入・正確な実機readback。追加学習・外部有料教師なし。
