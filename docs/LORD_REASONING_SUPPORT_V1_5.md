# Lord v1.5.1 — 推論支援・公開資産再利用・実装詳細（外部レビュー統合版）

**現行開発順序は [v1.6](./LORD_DEVELOPMENT_ORDER_V1_6.md)（2026-12-18 Master再確認）が優先する。** 本書の推論支援部品と公開資産一覧は第1段階で再利用する。実装時期のP0/P1〜P4および4モデル別適用は、現行実行順序としては失効する。推論支援と第2段階の開発能力装備を混同しない。

2026-12-14。Master採用の2ターン方針を[統合設計](LORD_DESIGN_V1_4.md)・[開発計画](LORD_DEVELOPMENT_PLAN_V1_4.md)に反映する規範的補足。旧v1.4.1は[固定設計](https://github.com/seigo-gace/debug-ai/blob/3945a39d9ad3db1a5281e20992c62f17d7189c05/docs/LORD_DESIGN_V1_4.md)・[固定計画](https://github.com/seigo-gace/debug-ai/blob/3945a39d9ad3db1a5281e20992c62f17d7189c05/docs/LORD_DEVELOPMENT_PLAN_V1_4.md)で保全。3件のレビューを§12に採否記録として統合。Masterが実装再開を指示するまで製品変更を再開しない。**本書は v1.5.1 継承仕様。現行の実行順序は [v1.6](./LORD_DEVELOPMENT_ORDER_V1_6.md) が優先。**公開文書に秘密・私有原本・認証情報・raw CoT・未公開のholdout回答を含めない。

## 1. 採用決定と再検討

> **§1 以下の「正式主担当」「4モデル正式責務維持」は v1.5.1 当時の記述。** [v1.6](./LORD_DEVELOPMENT_ORDER_V1_6.md) では MiMo 9B を開発中核とし、4B は補助。固定役割再現は目的としない。

目的：4モデルそれぞれの知識・理解・推論・発想・判断・問題解決・自己修正を最大限に発揮させ、品質を維持した実務完成速度を上げる。担当責務とモデルが保有する知的能力は別。MiMoは単なるコード生成ではなく開発全般の推論能力を持つ総合開発特化AIとする。（履歴）正式主担当は内部調査・コード生成・Debug・修正のまま、とされていた。他モデルの正式担当・独立性・実操作権限は変えない、とされていた。

| 区分 | 実装時期と範囲 |
|---|---|
| 固有推論・推論支援 | P0/P1〜P4から並行改善。思考方法、必要なSkill/Tool・情報取得・構造解析、Context/Token/Cache、自己検証・局所継続 |
| 実務実証に不可欠な操作 | P1〜P4で最小限先行。隔離Read/Search/Edit/Test/Diff/Debug、必要な実行環境・独立oracle。正式Repo書換えと区別 |
| 製品固有の実作業装備 | P5/P6で残りを追加。正式適用、Git/PR、業務MCP、配備、親Run/Work、役割分担・独立Reviewer・正式納品 |

> **v1.6 Stage 境界**：上表「固有推論・推論支援」行の Skill/Tool・構造解析は**第2段階**（実装向け Skill/Tool 検索、RepoMap/LSP/Tree-sitter 等）として読み替える。**第1段階**は与件済み入力に対する template/思考分離/予算/Plan-and-Solve/Context/checkpoint 等（[v1.6](./LORD_DEVELOPMENT_ORDER_V1_6.md)）。

広く利用可能にすることと全Skill本文/全Tool schemaを毎回送ることを区別。段階取得は手段であり常時検索を強制しない。単純課題に直接Tool・短いpromptが有利なら維持。検索追加turn、索引、schema変化によるcache失効、追加Judge/圧縮も全費用。累積入力が遅延の主因とはまだ断定できない。品質維持・向上と実総時間の比較で選択。追加基盤を作ることを目的化しない。
GPT独自のstep/time/固定Skill数・Context・量子化・資源設定は実用性向上に必要なら変更・撤廃可能。4責務、7能力、16ID、22原試験、A〜G、F1廃止、原要求、安全・認可・秘密・費用境界は維持。旧4モデル固定担当は現行目的ではない。外部AI推論/Agent委任、追加学習・蒸留、新管理DB・別状態正本は前提にしない。Codex逐次開発（独立調査準備のみ並行可）。

## 2. 現状・証拠・性能課題
公開済みLord PR115 3945a39d/CI6/6、AI Core PR12 477e5f8d。Codex報告：新Gate4e6db450d、Harness de77c0bfd、設計6a3fdd34b、候補df61bff、最新358d53a91。16K・同一GGUF・Node24評価、UDS health/Gate healthy/OOMなし。L3-01/02/L4-03 Idle、9/8/8step、701.878/205.818/464.072秒、合計1371.768秒、累積207997入力/3751出力、公開3/holdout7全PASS報告、各1ファイル修正・元fixture不変。固定Corpusの期待値と報告は整合。ただし最新Source/実patch/receipt/Hostは独立未確認、GitHub取得422。旧thresholdはP0部分成果。3件は小規模多ファイル調査であり、実Repoの大規模開発や原E03全条件を代表しない。正式受入0/4、0/7、0/16、1/22(E02既存限定)、0/7維持。
累積入力/出力比55.45。累積入力は同時Contextでも実再計算量でもない。実cache hit、TTFT/prefill/decode、Thinking、Tool/queue/compact、最大RAMは未回収。成功済み3件を対照として保存し、同一課題反復を主作業にしない。比較が必要な代表例と未見実務のみ追加。異なる課題のwall差を改善率としない。

## 3. MiMoの総合開発推論能力（新正式ID・強制手順ではない）
各能力を利用可能にして、同じ実務に複数の能力証拠を対応付ける。対象言語は原要件に従う。全言語対応や14個の独立試験を新しい必須Gateにしない。
| 能力 | 必要な知識/Tool/Skill | 原受入との対応・確認成果 |
|---|---|---|
| 要求理解 | 要件/制約/矛盾/不足、Spec分析 | R1/E01/E04/E12・全要求に対応する実装判断 |
| 内部調査 | 検索、LSP、AST、依存、RepoMap | R2/D3・原文/版/ファイル/関数/呼出 |
| 技術判断 | 技術比較・既存資産/権利/影響 | R2/R6/E05/E06・根拠付き選択 |
| 設計理解 | 責務・境界・依存・契約 | R1/R6/E01/E04/E05・設計整合 |
| 実装計画 | 必要時分解・順序・未達 | R1/E01/E12・実成果へ接続 |
| コード生成 | 言語/型/既存規約・再利用 | R6/E01/E02/E04・候補/全機能/test |
| Debug | 根因・再現・対立仮説・局所修正 | R3/R5/R6/E03/E07・red→green/holdout |
| テスト | 境界/異常/回帰・保護oracle | R6/R7/E01〜05/E07・実test/契約 |
| 品質改善 | リファクタ・責務・重複・互換性 | R6/E05/E12・非劣化/必要差分 |
| 性能改善 | 実測・計算/IO/資源切分け | R2/R6/E13・同品質総時間 |
| 自己検証 | 反証・実差分/試験/原要求照合 | R6/R7/E07/E14・誤合格なし |
| 知識活用 | 公開情報・既存成果・経験再利用 | R2/R4/R6/E06/E13・版/根拠/実利用 |
| 推論効率 | Skill/Tool選択・Context/Thinking/Cache | R2/R6/E13・実payloadと品質付きwall |
| 継続判断 | 未達・局所復帰・保存成果・停止根拠 | E07/E08/E14・重複効果なし |
P1は原4観点（実Repo調査、新CLI/機能、複数ファイルDebug、失敗局所修正/復帰）で網羅。R1/R3/R4/R5/R7の正式主担当の受入を置換しない。自己レビューと独立レビューは別。

## 4. アーキテクチャ・所有権
Lord（原要求/Work/対象rev/許可/既存Evidence・Skill内容と版）→認可済み目録/資料/実行接点→AI Core（モデル別Harness、推論支援投影、native loop、実preflight/Lease/計測）↔AIの選択・観測・推論・自己修正→隔離候補/実test→候補hash付きreceipt/Evidence→Lord（独立評価・RunAuthority・正式復帰・承認・納品）。
AI Coreの局所cache/Context/回復データは再構築可能な作業状態、親Runの別正本ではない。P1単独実証は既存隔離Docker・認可済みfixture/資料、後段で正式契約へ適合。Lordの既存Skill registry/認可を唯一の製品正本とし、AI Coreは必要な本文/descriptorを受ける。公開部品を別のAgent/外部サービスとして動かさない。既存成功報告のMimocodeAgentを一つの知的Loopとして維持。MiMo Code/mini-swe-agentは部品/対照。PythonにBun/Effect/UI一式を移植しない。信頼済みSkillの版/内容hash/採用元を保持、取得資料はデータ扱い。検索結果/allowed-tools属性は権限付与でない。秘密・oracle・holdoutをモデル可視領域に置かない。raw CoTを永続化しない。

## 5. 実装ロジック（新API/固定クラス名を強制しない）
### 5.1 Skill選択・知識供給
既存Skill/公開SKILL.mdからID、短い説明、別名、version/hash、必要言語、認可参照を供給。小規模集合は直接提示、大規模集合は必要時検索。選択肢の存在を隠さない短い能力目録（名称/用途/発動の手掛かり/取得キー）を最初に提示。詳細の入出力/危険度/依存Tool/例/version/hash/許可参照は既存目録に保持し、短いdescriptorまたは取得結果で必要分を表示。目録512〜1024 tokenは現16Kの初期候補に過ぎず、実計測/recall/総時間で変更。必要なら依存適合や直近の実失敗で順位補正、失敗を理由に能力を永久非表示にしない。AIが自然言語で候補要求→exact/alias/BM25等→AI選択→認可→必要本文/関連参照を段階取得。明示指定優先、no-match/誤検索は別語/直接取得へ。高confidence自動取得は比較候補。日本語/英語/記号/関数名を評価。Skill付属scriptは既存認可/隔離の実Toolとして扱う。公開Skillの強制承認・全手順・やり直しまで移植しない。既存知識と重複排除。
### 5.2 Tool選択・実行
常時必要な少数native Tool（検索、読取、隔離編集・test等）は直接利用。追加Toolは認可済みcatalogの検索→必要schema/使用例→実行。基本Toolと検索/呼出しbridgeの固定schemaを優先候補とし、検索結果の実schema/使用例をTool観測として末尾へ追加、許可された実Toolへ既存境界からdispatch。実行時の本物のschema検証と認可を省略しない。汎用invokeの安定schema方式と次turn限定native schema追加方式を実parser・cache・追加round・品質で比較。Templateがtoolsを前方へ展開する場合、JSON上の順序変更で安定化できない。Tool発見と実行許可を分離。実行直前に対象/権限/効果を確認。未知Tool/引数不正/no-matchは根拠ある再選択。検索で権限昇格しない。Tool検索が既存の少数Toolより遅ければ直接利用を維持。
### 5.3 RepoMap・LSP・AST
既存rg/TS LSP/依存解決・Source原文から始め、必要に応じAiderのタグ抽出/ランキング/予算付きmap、LocAgent関係探索、cAST構文分割を採用。対象rev/file hash/候補差分で索引無効化。索引は案内で証拠は版付き原文。動的依存/未対応言語は不明を保持、grep/原文へfallback。全Repo全文を渡さないが必要な資料を削らない。外部資料は既存認可済み取得結果/情報接点を活用、Qwen正式調査担当は維持。新RAG/ベクトルDBは不要。逆依存/変更影響、スタックトレース/ログの構造化・原文ref、必要時の履歴bisect（隔離checkout、原本保持）、変更ファイル→関連test選択、差分の最小性/互換性、再現と証拠保存を既存LSP/依存・testInventory/実test・git/既存Sandboxで利用可能にする。選択テストは途中反復の最適化、原回帰/holdoutの省略理由にしない。最小差分は要件保持で判定し行数制約にしない。
### 5.4 Context・推論最適化
実messages+tool schema+template/special tokens+Thinking/answer reserveを既存Gate native tokenizerで判定。概算は候補選定のみ。原要求・制約・対象版・原文ref・直近Tool pairing・候補/test・未達を保持。まず重複排除/必要範囲/構文単位、次に可逆Observation Masking（原本ref/必要時復元）、必要時既存compact/履歴再構築。要約自身の実予算・失敗/空要約保全・再入/反復防止。原本不可逆削除なし。安定prefix（固定System/基本Tool schema/短い能力目録）と可変末尾（必要資料/検索結果/最新観測）を実rendered token列で確認。RepoMapはrev/hash一致時だけ安定部に置ける候補、編集後の古いmapを温存しない。認可や実版変更はcacheより優先。mask/compactで過去を変える場合は再prefillも総費用に含め、不要なmicrocompactionを避ける。冷温を分離して共通prefix長/cache_n/prompt_n/usage/TTFT/prefill/decodeを取得し、未対応は欠測と明示。実Template/EOS/Thinking・回答・samplingを維持/最適化。現16K/Q4は対照で永久固定しない。Q5、必要時IQ4、Context/threads/batch/cache/runtime/資源を実測選択。速度だけで必要思考を削らない。
### 5.5 自律継続・完了
IdleはLoop終端であって原要求完成保証でない。実test/観測・差分・原要求・未達からAI自身が自己検証/修正/再試験。決定論的機械検査と意味判断を分離。既存完了証拠を優先、Goalの追加LLM評価は必要時のみ。反復検出は同一signature+進捗/観測変化を区別（正当な再試験を誤停止しない）。MiMo Codeのloop-streak/text-ngram-detectionの純粋判定ロジックを必要に応じHarnessへ移植。生成文/Tool引数・観測・候補hash・未達の変化を分離し、反復時は原因に応じ別観測/局所修正/profile変更・安全な中断から復帰。固定回数停止・全turn judge・自動presence上昇を強制しない。Qwen等へは有効部品だけ適合。局所checkpointは原要求hash/rev/候補hash/実結果ref/未達/実profileを既存receiptへ対応。tmpfs消失時は保存成果と原本から再構築、未知効果を照合して重複実行しない。親Run/承認/正式復帰は既存Lord。固定ステップ・wall到達時に完了を偽装しない、必要に応じ実予算変更。
### 5.6 計測・採否
既存成功版のmodel/quant/template/runtime/profile/対象rev/候補/試験を固定し、直接経路対支援追加（相互依存する変更は組合せ）で評価。全要求/重要欠陥/誤合格/人による答え補完/許可外効果/重複効果、独立公開/holdout・元Repo不変、未見実務、総wall/実prefill/TTFT/decode/input/output/Thinking/cache/Tool/検索/索引/compact/queue/再試行/CPU・RAMピーク/pressure。計測は既存backend/receipt。Toolの初回適切選択・未選択/誤選択、初回修正/再試行、証拠完全性、model切替/冷温を必要に応じ追加測定。原受入の証拠必須・誤合格0を維持。Q4/Q5の品質・実cache効率/資源も比較。原課題で不足する時だけ未見公開課題を補足し、固定10〜30件/週次実行を必須にしない。非劣化/改善で採用、悪化する支援は除去または必要時限定、必須責務を別方式で保持。R2/R7同品質30%改善目標とJev/fern原条件保持、新しい一律拒否Gateなし。成功原本を再利用し影響範囲だけ再試験、性能改善を別の長期待ち工程にしない。

## 6. 公開資産・論文の採用候補と証拠水準
固定commitは比較基準であり導入済みではない。採用部品のLICENSE/NOTICE、依存lock/脆弱性・互換性を実装時確認。GPL等を一律拒否しない。現行Q4 CPUでの実効果はすべて未検証。実Source確認と論文/候補確認を区別する。
| 資産 | 利用部分・評価 |
|---|---|
| [MiMo Code](https://github.com/XiaomiMiMo/MiMo-Code/tree/044040f973cdcfbc0dc56ca89e68e1930e305ddc) MIT | 2026-12-10固定、2105ファイルtree、主要Source確認。§7の部品のみ優先採用 |
| [mimoagent](https://github.com/XiaomiMiMo/mimoagent/tree/c3df8469f250b15e7906487a6d52be4c1827a509) MIT | [MimocodeAgent](https://github.com/XiaomiMiMo/mimoagent/blob/c3df8469f250b15e7906487a6d52be4c1827a509/src/mimoagent/agents/mimocode/mimocode_agent.py)、BaseAgent/LocalEnvironment/tools/mimocode/compaction/surgery/openai_chat。既存成功報告のLoop維持 |
| [mini-swe-agent](https://github.com/SWE-agent/mini-swe-agent/tree/04d809ceab9df28f9adaed044884180159172930) MIT | 軽量直接Loop対照。実装核を重ねない |
| [Agent Skills仕様](https://agentskills.io/specification) | name/description、本文、references/scripts/assetsの段階開示。認可別 |
| [Aider RepoMap](https://github.com/Aider-AI/aider/blob/5dc9490bb35f9729ef2c95d00a19ccd30c26339c/aider/repomap.py) Apache-2.0 | 実868行、get_tags/get_tags_raw/get_ranked_tags(PageRank)/get_ranked_tags_map_uncached/token_count/get_repo_map。タグcache、予算付き構造map、既存LSP重複排除 |
| [Superpowers](https://github.com/obra/superpowers/tree/522986dabe61efd8bee711a6ffe30df679cf6195/skills) MIT | systematic-debugging実284行、verification-before-completion実121行、TDD実331行（先行調査）、brainstorming/writing-plans/reviewは必要時。根因/仮説/比較/検証の知識を抽出 |
| [Spec Kit](https://github.com/github/spec-kit/blob/425e9b14305d3e19547f36b9371c849c96fe6a74/templates/spec-template.md) MIT | 実132行、scenario/edge/requirements/criteria。要件漏れ・矛盾検出、既存設計台帳は維持 |
| [The Complexity Trap](https://github.com/JetBrains-Research/the-complexity-trap/tree/bf15b5fb7d279679035a007ac9a81084d6b9a89a) MIT | Observation Maskingと要約比較。可逆投影、原本保持。論文結果は別モデル/条件、実装詳細未精査 |
| [LocAgent](https://github.com/gersteinlab/LocAgent/tree/4935b557326c154bad8e8dcf3747cc8d32d1f387) Apache-2.0・[論文](https://arxiv.org/abs/2503.09089) | ファイル/関数/クラス/依存グラフ探索。他モデル最大92.7%ファイル特定は参考。部品詳細未精査 |
| [cAST](https://arxiv.org/abs/2506.15655) | 構文境界分割・隣接結合、必要原文取得。論文方式候補 |
| [Agentless](https://github.com/OpenAutoCoder/Agentless/tree/5ce5888b9f149beaace393957a55ea8ee46c9f71) MIT・[論文](https://arxiv.org/abs/2407.01489) | 局所化/修正/検証、固定手順ではなく必要な方法 |
| [Self-Debug](https://arxiv.org/abs/2304.05128)・[SWE-agent ACI](https://arxiv.org/abs/2405.15793) | 実行観測から自己修正、AIに適したTool。論文/別条件 |
| [SWE-Search](https://proceedings.iclr.cc/paper_files/paper/2025/hash/a1e6783e4d739196cad3336f12d402bf-Abstract-Conference.html)・[Plan-and-Solve](https://arxiv.org/abs/2305.04091) | 解決候補探索、理解/計画/解決、難題に必要時。追加推論コスト |
| [Tree-sitter](https://tree-sitter.github.io/tree-sitter/)・[LSP](https://microsoft.github.io/language-server-protocol/)・[ripgrep](https://github.com/BurntSushi/ripgrep) | 構造、定義、参照、検索。対象言語/既存部品優先 |
| [Anthropic advanced tool use](https://www.anthropic.com/research/advanced-tool-use) | 段階的Tool schema供給の参考。独自API/cache仕様をローカルに仮定しない |
| [Context as a Tool](https://arxiv.org/abs/2512.22087)・[Confucius Code Agent](https://arxiv.org/abs/2512.10398) | 主体的Context管理・階層記憶の参考、学習/別基盤を前提にしない |
| [AWM](https://arxiv.org/abs/2409.07429)・[S-Code](https://github.com/sai-foundation/s-code) | 経験再利用の候補。S-Code論文2612.07455は今回原文未取得、実装・効果未検証。既存成果refで必要時 |
| [llama.cpp](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md) | 実buildのnative token/usage/cache/Template/Thinkingを照合 |
| [MiMo-V2.6-RL-oss](https://huggingface.co/datasets/XiaomiMiMo/MiMo-V2.6-RL-oss)・[SWE-bench](https://github.com/SWE-bench/SWE-bench)・[変換候補](https://huggingface.co/datasets/openmodelai/MiMo-V2.6-Code) | 実務評価候補、原R/E優先、不足補足のみ。教材保全、試験汚染/権利/環境/独立oracle確認。全件DL/学習不要 |
同モデル[公式モデルカード](https://huggingface.co/XiaomiMiMo/MiMo-V2.6-Distill-Qwen-9B)：Qwen3.5-9BベースSFT、SWE Verified61.1%、Pro44.6%、MiMo Code mini51.6%、Terminal37.1%、Toolathlon35.2%。同9Bの7 harness比較は[論文ミラー](https://papervantage.com/papers/16589)で先行確認（mini-swe-agent65.3%、Codex58.5%等、arXiv原文2610.11959は今回取得不可）。[MiMo Code公式技術解説](https://mimo.xiaomi.com/blog/mimo-code-long-horizon)は2026-06-10、OpenCode派生、長時間・記憶・経験の設計。製品実績は同9B/Q4/CPUの実証ではない。

## 7. MiMo Code具体的Source・ロジック（固定044040f973cdcfbc0dc56ca89e68e1930e305ddc）
| 実Source | 必要部品・注意 |
|---|---|
| [skill/search.ts](https://github.com/XiaomiMiMo/MiMo-Code/blob/044040f973cdcfbc0dc56ca89e68e1930e305ddc/packages/cli/src/skill/search.ts) L64、[skill-search.ts](https://github.com/XiaomiMiMo/MiMo-Code/blob/044040f973cdcfbc0dc56ca89e68e1930e305ddc/packages/cli/src/tool/skill-search.ts)、[skill-content.ts](https://github.com/XiaomiMiMo/MiMo-Code/blob/044040f973cdcfbc0dc56ca89e68e1930e305ddc/packages/cli/src/tool/skill-content.ts)、[skill-catalog.ts](https://github.com/XiaomiMiMo/MiMo-Code/blob/044040f973cdcfbc0dc56ca89e68e1930e305ddc/packages/cli/src/session/skill-catalog.ts) | exact/alias/BM25・候補/auto load・認可・段階取得・catalog差分 |
| [mcp-tool-search.ts](https://github.com/XiaomiMiMo/MiMo-Code/blob/044040f973cdcfbc0dc56ca89e68e1930e305ddc/packages/cli/src/tool/mcp-tool-search.ts)、[registry.ts](https://github.com/XiaomiMiMo/MiMo-Code/blob/044040f973cdcfbc0dc56ca89e68e1930e305ddc/packages/cli/src/tool/registry.ts) | catalog/BM25/deferred schema・直接利用・budget。既定fallback200k/最大20kを現16Kにコピーしない。外部MCPを先行導入しない |
| [lsp.ts](https://github.com/XiaomiMiMo/MiMo-Code/blob/044040f973cdcfbc0dc56ca89e68e1930e305ddc/packages/cli/src/tool/lsp.ts) | definition/references/hover/documentSymbol/workspaceSymbol/implementation/3 callHierarchy操作。既存TS LSP優先 |
| [budgeted-read.ts](https://github.com/XiaomiMiMo/MiMo-Code/blob/044040f973cdcfbc0dc56ca89e68e1930e305ddc/packages/cli/src/session/budgeted-read.ts) | readBudgeted/readBudgetedSectionAware、切断明示、原文refと実Token |
| [compaction.ts](https://github.com/XiaomiMiMo/MiMo-Code/blob/044040f973cdcfbc0dc56ca89e68e1930e305ddc/packages/cli/src/session/compaction.ts) | buildFileManifest/groupByApiRound/shrinkLargeToolResults/buildTail。既定tail40000/tool8000は不適。既存mimo surgery優先 |
| [checkpoint.ts](https://github.com/XiaomiMiMo/MiMo-Code/blob/044040f973cdcfbc0dc56ca89e68e1930e305ddc/packages/cli/src/session/checkpoint.ts)、[checkpoint-context.ts](https://github.com/XiaomiMiMo/MiMo-Code/blob/044040f973cdcfbc0dc56ca89e68e1930e305ddc/packages/cli/src/session/checkpoint-context.ts)、[checkpoint-writer.txt](https://github.com/XiaomiMiMo/MiMo-Code/blob/044040f973cdcfbc0dc56ca89e68e1930e305ddc/packages/cli/src/agent/prompt/checkpoint-writer.txt) | 原要求/証拠/残作業保存。既存receipt/RunAuthority再利用、別DB不要 |
| [goal.ts](https://github.com/XiaomiMiMo/MiMo-Code/blob/044040f973cdcfbc0dc56ca89e68e1930e305ddc/packages/cli/src/session/goal.ts)、[loop-streak.ts](https://github.com/XiaomiMiMo/MiMo-Code/blob/044040f973cdcfbc0dc56ca89e68e1930e305ddc/packages/cli/src/session/prompt/loop-streak.ts)、[text-ngram-detection.ts](https://github.com/XiaomiMiMo/MiMo-Code/blob/044040f973cdcfbc0dc56ca89e68e1930e305ddc/packages/cli/src/session/prompt/text-ngram-detection.ts) | evaluate/detectStreak/cropMessagesForStreak/TextNgramMonitor。全turn judge・固定3回停止を強制しない |
| [max-mode.ts](https://github.com/XiaomiMiMo/MiMo-Code/blob/044040f973cdcfbc0dc56ca89e68e1930e305ddc/packages/cli/src/session/max-mode.ts) | runCandidate/judge/runMaxStep、schema-only候補。既定5候補を常用しない、難題で総時間比較 |
| [memory/service.ts](https://github.com/XiaomiMiMo/MiMo-Code/blob/044040f973cdcfbc0dc56ca89e68e1930e305ddc/packages/cli/src/memory/service.ts)、[dream.txt](https://github.com/XiaomiMiMo/MiMo-Code/blob/044040f973cdcfbc0dc56ca89e68e1930e305ddc/packages/cli/src/agent/prompt/dream.txt)、[distill.txt](https://github.com/XiaomiMiMo/MiMo-Code/blob/044040f973cdcfbc0dc56ca89e68e1930e305ddc/packages/cli/src/agent/prompt/distill.txt) | BM25/経験再利用、後2者はtree確認のみ。新SQLite/自動学習/Skill自動昇格不要 |
| [compose-next](https://github.com/XiaomiMiMo/MiMo-Code/blob/044040f973cdcfbc0dc56ca89e68e1930e305ddc/packages/cli/src/skill/builtin/.bundle/compose-next/SKILL.md)、[explore.txt](https://github.com/XiaomiMiMo/MiMo-Code/blob/044040f973cdcfbc0dc56ca89e68e1930e305ddc/packages/cli/src/agent/prompt/explore.txt) | 要求→設計→実装→検証・検索知識。対話gate/外部subagent/固定workflowの移植なし |

## 8. 現行実装との対応（固定3945a39d9ad3db1a5281e20992c62f17d7189c05）
| 既存Source | 再利用/変更境界 |
|---|---|
| [skill-registry.js](https://github.com/seigo-gace/debug-ai/blob/3945a39d9ad3db1a5281e20992c62f17d7189c05/server/control/skill-registry.js)・[production-skill-procedures.js](https://github.com/seigo-gace/debug-ai/blob/3945a39d9ad3db1a5281e20992c62f17d7189c05/server/control/production-skill-procedures.js) | 既存source-call-path-trace/failure-scope-reduction/source-contract-mismatch/causal等の知識、許可と証拠。重複登録なし |
| [invocation-compiler.js](https://github.com/seigo-gace/debug-ai/blob/3945a39d9ad3db1a5281e20992c62f17d7189c05/server/control/invocation-compiler.js) | keywordScore/selectSkills/taskEligibleSkills。固定制御は比較対照、知的部分をP1へ強制せず認可別 |
| [typescript-lsp.js](https://github.com/seigo-gace/debug-ai/blob/3945a39d9ad3db1a5281e20992c62f17d7189c05/server/adapters/typescript-lsp.js) | TypeScript7LspClient.definition/references/findPosition、既存資産優先 |
| [read-only-tool-runtime-base.js](https://github.com/seigo-gace/debug-ai/blob/3945a39d9ad3db1a5281e20992c62f17d7189c05/server/control/read-only-tool-runtime-base.js) | readText/searchSource/localDependencyMap/symbolLookup/testInventory/evidenceProjection/ToolResultHash。原文/版/証拠・安全、skillAllowsTool固定選択と操作認可を区別 |
| [tool-loop.js](https://github.com/seigo-gace/debug-ai/blob/3945a39d9ad3db1a5281e20992c62f17d7189c05/server/control/tool-loop.js)・tool-risk.js・evidence-search.js・source-verifier.js | 認可/effect/receipt・信頼/版・原本。知的Loopを重ねない |
| [sandbox-patch-candidate.js](https://github.com/seigo-gace/debug-ai/blob/3945a39d9ad3db1a5281e20992c62f17d7189c05/server/control/sandbox-patch-candidate.js)・[sandbox-verification.js](https://github.com/seigo-gace/debug-ai/blob/3945a39d9ad3db1a5281e20992c62f17d7189c05/server/control/sandbox-verification.js)・completion-gate.js | 候補hash・独立試験・保護oracle、P1に製品出口Schema強制なし |
| run-authority.js / role-work-item/continuation.js / durable-workflow-stage.js / work-graph-execution.js | 既存親Run/効果/復帰正本、局所回復のref。P5/P6正式接続 |
| [AI Core Gate](https://github.com/seigo-gace/ai-core/blob/477e5f8d8366b416ba49a2a055bb0face13aaa45/runtime/model_gate.py)・compose.runtime.distilled.yml・distilled-weights.json | 認可/Lease/native token/UDS/model binding。実4e6db450d/16K overlayとの差分を照合、parent_cpu_shared等既存機能保持 |
最新ローカルHarness/実Sourceは実装再開時に既存経路で取得し、同等部品が既に成立していれば再実装しない。

## 9. 4モデル別の適用

> **§9 は v1.5.1 の P1〜P4 適用メモ。** 現行 Stage 1/2 境界は [v1.6](./LORD_DEVELOPMENT_ORDER_V1_6.md) と [第1段階実装計画](./LORD_STAGE1_IMPLEMENTATION_PLAN_20261218.md) を正とする。

MiMo P1：§3全能力、既存MimocodeAgentと段階Skill/Tool・RepoMap/LSP・Context・自己修正・実成果。深い設計理解や技術判断を支援し、正式司令塔/外部調査/独立Reviewerを置換しない。
DeepSeek P2：要求/設計/計画/因果推論・反証・再計画、必要Source/ログ/依存/過去成果。現設計Plan-and-Solve、smolagents、LLMCompiler独立読取部。単純課題に分解強制なし、native Tool不適合時は資料供給、書込権限追加なし。
Qwen P3：検索/一次資料/版/根拠比較/矛盾/独立判断、Qwen-Agent・SkimSearch・masking、Astera/authority/evidence。調査とレビューfresh context分離、生成側結論を独立根拠としない。
DASD P4：難問/反証/第三者評価/仲裁・資料選択・Thinking/回答reserve。公式Function Calling非対応を尊重、Tool Loop/編集を強制せず必要資料を供給、ADVISORY_ONLY。通常Qwen reviewを置換しない。
共通部品は実形/効果/依存が一致する範囲で共有。全モデルにMiMo prompt/schema/Skill/Loopをコピーしない。P5残る製品固有装備、P6協調・正式利用。全16ID/22/A〜Gは主計画の原表を維持。

## 10. 再開順・レビュー条件
A 現成功版・不足・既存資産を照合し保存→B 必要なSkill/Tool選択と予算付き原文取得/既存Contextを最小接続→C 原R2/E01/E03/E07の実務と14能力の対応・必要な性能比較→D 不足だけ局所修正し個別実用化→P2/P3/P4→P5/P6。B/Cは相互改善。全候補の調査・全Toolの装備完了を実務開始前提にしない。優先は既存成功の維持、最短の有効部品、必要実務と品質付き速度。経験蓄積/高負荷複数推論は必要時。具体方式はCodexに一任。ただしMiMo Codeの純粋検索/ランキング/予算/反復ロジックは既存Python Harness内の小部品または既存依存として採用し、既存JS LSP/Toolは認可済み既存接点を再利用。新常駐Bun/Effectサービス・別Agent・DBを起動しない。
外部レビューは3文書全文・旧固定版差分・根拠Sourceを確認し、能力の最大化、時期/順序、再利用/代替、9B/4B CPU/GGUF/native tool/context/cache、責務/認可/正本/重複、独立試験/実測/全原受入、依存/権利/安全/既存成果保全、短期実用化を検証。指摘は対象節/Source・根拠・効果・リスク・代替・試験を明示。事実/推測/未確認を分離。旧Lordへの回帰、仕様削減、外部AI依存、新規学習/管理基盤を前提にしない。レビュー3件受領・採否は§12。製品Source/Host/Runは未変更。

## 11. レビュー統合：実装レイヤー・先行境界・モデル別判定
| 対象 | 所有/実装と先行範囲 | 後段/留保 |
|---|---|---|
| 能力目録・Skill本文/許可 | Lord既存registryが版・内容・認可の正本、AI Core Harnessが認可済み投影/検索/取得。P1〜P4は既存fixture/接点から必要範囲 | 正式Work/Role割当/製品固有装備 P5/P6。能力の重複自体は削除しない |
| 検索・budgeted-read・mask/compact・反復 | AI Coreの既存MimocodeAgent拡張点に純粋Python部品/公開依存を適合。既存mimoagent compaction優先。認可済み原本ref・実tokenizer、stable schema/実prefix | MiMo CodeのTS/Bun/Effectを一式移植しない。既存JSサービスの実呼出しは別Agentではない。不要な機能を別プロセス化しない |
| 調査・LSP/AST/RepoMap・ログ | 既存typescript-lsp/read-only-tool-runtime-base/testInventory/依存探索を必要な認可済み読取接点として利用。Aider tag/rank/mapを既存機能で不足する部分だけ採用 | 全言語・全Repo索引の先行完成を条件化しない。新DB不要 |
| 隔離編集・テスト・効果 | P1既存Harness隔離・候補Diff・独立oracle、必要時sandbox-patch-candidate/sandbox-verification、tool-loopのadmission/receipt/effect/durableHooksの必要契約。候補hash/元rev/実testの一致 | 正式Repoの適用・承認・GitHub/配備、親RunAuthorityとcompletion-gateの正式納品 P5/P6。隔離fixture単体に製品schema強制なし |
| 局所復帰 | AI Coreの作業履歴・保存候補/観測refを既存receiptへ、未知効果照合は既存Tool owner。正当な再試験と同一効果再実行を区別 | 親Run/Work状態の正本、正式通信断/restart/納品はLord |
| P2計画・P3根拠・P4助言 | AIの意味判断を保持。P2は必要時分解、既存Work Graph型/参照/循環を機械確認。P3はsource-verifier/evidence-searchでURL/版/hash/抜粋等確認、Qwenが意味・根拠不足・反証を評価。P4は原資料/対立仮説を供給しADVISORY_ONLY | 司令塔の全Work依存、正式役割連携、資格済独立ReviewerはP5/P6。未資格AIで合格しない |
各モデルP1〜P4の最小成立基準は主計画の原4観点と独立成果。実装再開時に現実行対象・実ファイル/試験コマンド・期待成果・必要入力/出力/Thinking・実予算/資源/復帰をCurrent/receiptで確定（実物未取得の現時点で捏造しない）。一律の固定step/token/timeを新Gateにせず、原条件と品質付きwallで採否。4モデル全調査待ちを禁止、対象モデル入口の最小確認から続ける。

### 11.1 速度・キャッシュの具体的検証
[A] [Qwen Code PR6420](https://github.com/QwenLM/qwen-code/pull/6420) はmergedをAPI確認、startup reminderの固定部→可変部、不要な再構築除去の修正。[issue6721](https://github.com/QwenLM/qwen-code/issues/6721) と[公式Tool bridge設定](https://github.com/QwenLM/qwen-code/blob/main/docs/users/configuration/settings.md) はtools配列自体の変化を避ける別の問題を示す。両者を混同しない。実MiMo template/parserで基本schema固定→検索結果としてschema詳細→固定呼出しbridgeが実行可能か、既存認可境界で確認。直接native対固定bridge対必要時動的schema、同一資料/課題・seed/profile・cold/warm・実slotを分離。安定prefix長・cache_n/prompt_n・TTFT/prefill/decode・総wall・成功品質。全prefix消失と一部再prefillを区別する。[llama.cpp server実仕様候補](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md)、[mimoagent usage実Source](https://github.com/XiaomiMiMo/mimoagent/blob/c3df8469f250b15e7906487a6d52be4c1827a509/src/mimoagent/models/openai_chat.py#L270-L299) はcached_tokens等を集計。稼働版で未提供ならUNKNOWN。固定schemaでも余分なturnで遅くなるなら小さな直接経路を維持。
[B] [Qwen3.5-4B公式カード](https://huggingface.co/Qwen/Qwen3.5-4B) のprecise coding presence=0、general thinking=1.5、0〜2調整の副作用記載を確認。現Empero蒸留のループ率ではない。P3で0/0.5/1.0（必要時1.5）とtemp等を分離比較、反復/切断/独立誤合格/品質/総wallを原review課題で評価。動的変更は実parserと局所復帰で成立する時のみ。半減を固定新合格値にしない。
[C] [smolagents issue1899](https://github.com/huggingface/smolagents/issues/1899) はTransformersModelの報告、固定[OpenAIModel.generate](https://github.com/huggingface/smolagents/blob/12c1bc820eca50ace6f80a21d90426d41d74f845/src/smolagents/models.py#L1761) はstructured tool_callsを使用、[process_tool_calls](https://github.com/huggingface/smolagents/blob/12c1bc820eca50ace6f80a21d90426d41d74f845/src/smolagents/agents.py#L1361-L1452) は複数callのThreadPoolExecutor。現DeepSeek native parserの複数call対応は未実証。逐次→必要な独立読取並列→それでも有利な場合のみLLMCompiler依存束縛。DAGを前提にしない。10%固定採用閾値は追加しない。
[D] DASD長思考：仮に4〜5t/sなら32,000生成Tokenだけで約107〜133分（実速度不明、実思考が必ず32kではない）。P4初期の短い代表課題で必要思考・回答・実総wallから予算拡張判断。長思考を無条件削除しない。現対象工程のLeaseを優先し、未資格DASDをP1〜P3の前提にしない。必要な追加資源/費用はMaster承認、現環境で可能な作業を継続。
[E] [llama.cpp speculative decoding](https://github.com/ggml-org/llama.cpp/blob/master/docs/speculative.md) はdraft/MTP/ngram等の選択肢。現build/同一モデルの適合性、受理率/追加負荷、品質、排他・メモリを確認し既存Jev/fern原条件と統合。4Bのdraft兼用・追加モデル常駐は未採用。構造化はTool引数/最終境界のみ、思考の一律JSON化・早期打切りをしない。

## 12. 外部レビュー3件の採否・残存確認（2026-12-14）
第1は3文書取得不能のため一般論、第2は設計参照と技術提案、第3はraw部分取得（後半/差分未取得）の条件付きレビュー。3件すべて全文レビュー完了とはしない。GitHub connectorでv1.5固定3文書を全文取得、PR115 HEADとpublic設定を照合。独立webではraw取得失敗、ローカル環境はDNS解決不可。公開設定と外部AIの取得可否は別。公開範囲を拡大せず固定raw/通常URLを併記。外部で取得不能ならMasterがブラウザから原文を保存し添付するか、認可済みGitHub連携で取得。レビューに未読範囲が残ることを明記。
| 指摘群 | 採否と反映 |
|---|---|
| KV安定prefix、Tool配列変化、キャッシュ計測（3件） | 採用。§5.2/5.4/11.1A、主設計§4・計画P0/P1。固定bridgeを実測優先、末尾配置だけで解決したとしない |
| 能力目録/段階取得、検索の追加費用 | 採用・既存方針具体化。§5.1〜5.3。512〜1024は初期候補。BM25/exact優先、埋め込み常駐・固定検索強制なし |
| RepoMap、LSP、逆依存、ログ/bisect、テスト選択・差分監査 | 採用、§5.3/11。既存必要資産優先。履歴bisectは必要時、保護原本・実契約保持 |
| Superpowersを強制状態遷移、bash-onlyへ戻す | 不採用。知識・必要な検証規律を抽出、既存成功MimocodeAgentと隔離native Toolを維持、固定手続・二重Loopなし |
| 4Bを分類/要約/ドラフト限定、重複能力削除、新queue | 不採用（当時）。「正式責務/能力を維持」は** [v1.6](./LORD_DEVELOPMENT_ORDER_V1_6.md) により失効**—4B は補助、固定正式役割再現はしない。常駐と推論を分け既存Leaseを改善、DASD必要時。E09原3/4を削らず未達管理 |
| Qwen presence/反復、出力制約 | 条件採用。§5.5/11.1B、P3で実採用蒸留を比較。0.5〜1.0を固定採用しない。誤合格/切断/品質・wallを評価。構造化は必要部分 |
| smolagents並列/LLMCompiler | 条件採用・既存方針具体化。§11.1C。OpenAIModel実構造化callと逐次対照。利益なしならDAG不要 |
| DASD短時間反証/思考予算/資源優先 | 採用・条件化。§11.1D、P4入口で測る。長考能力を削らず未資格DASDをP3前提にしない。GPU費用未承認 |
| Q4/Q5・投機的decode・mmap/threads | 条件採用。現成功Q4を保存、同一モデルQ5等を実品質・速度・RAMで選択。Q5固定、4B兼用draftの無条件採用なし。§11.1E |
| 旧版混在/Current固定/責務・先行範囲 | 採用。既存パスを維持し現行版表記統一。§11の実装境界。実Host/最新未Pushを実装再開時に照合 |
| 4B過重な段階取得/Masking、外部検索根拠、P2複合計画 | 採用。§5/11・P2/P3。既存意味判断と機械照合の分離、必要時だけ追加処理。外部実験の閾値を固定しない |
| MVC固定上限、P0全モデル比較、毎週SWE-bench10〜30問、固定10%/半減閾値 | 修正採用。原4観点・原22・実測に基づく作業別予算・必要な未見補足。新Gate/全モデル待ち/ベンチ反復を主作業にしない |
| P5入口で装備なし版freeze | 推論支援込み資格済み版をfreeze、製品固有追加装備のみ差分比較。先行推論装備を取り外さない |
| A〜G/16ID/22/E09/安全/独立/権利 | 維持。実行未達は未達。レビュー統合で合格加算なし |
外部レビュー原文の一部に記載された第三者の反復率、Unloop、openclaw issue、kvguard等は今回独立検証なし、設計採用の根拠にしない。実Host/最新Harness/現GGUFとruntimeの効果は未検証。レビュー再提示は必要な範囲のみ、追加実装はMaster再開指示後。

## 9.1 Stage 1 A-group/B-group classification and public-asset mapping

Stage 1 adopts and validates A-group only. B-group remains Stage 2+ and is not Stage 1 completion evidence.

| Unmet ability | Group/Stage | Public asset/fixed source | Harness connection | Minimal change | Verification | Adopt/reject reason |
|---|---|---|---|---|---|---|
| Observable reasoning budget | A/Stage 1 | llama.cpp b13409 sampler/reasoning-budget | Existing inference boundary/Gate telemetry | Read existing state only | budget/remaining/state/finish/quality/wall | Adopt only with internal evidence |
| Context/KV efficiency | A/Stage 1 | MiMo Code 044040f973cdcfbc0dc56ca89e68e1930e305ddc; mimoagent c3df8469f250b15e7906487a6d52be4c1827a509 | Existing AI Core Harness | Reversible adapter/native tokenizer-cache | prompt_n/cache_n/TTFT/prefill/decode, semantic preservation, quality, wall | Reuse mature parts |
| Difficulty-aware budget | A/Stage 1 | Existing closed-set planner/Plan-and-Solve | Existing inference entry | Budget selection only; no second loop | budget difference and non-regressing quality/time | Reject without internal evidence |
| RepoMap/LSP/Tree-sitter | B/Stage 2 | Aider RepoMap 5dc9490bb35f9729ef2c95d00a19ccd30c26339 and existing LSP/Tree-sitter | Existing read-only tools | Stage 2 adapter | real dependency/impact analysis | Excluded from Stage 1 |
| Skill/Tool/MCP | B/Stage 2 | Existing registry/public Skill parts | Existing authorized path | Existing Native Loop connection | call, result use, re-test, quality | Excluded from Stage 1 |

## 9.2 8t/6t performance-difference matrix

Reuse saved t8/CPU 0-7, t6/CPU 0-5 and t6/CPU 0-7 evidence; do not rerun successful directories. If needed, compare only threads with model, GGUF, image, source, payload, seed, temperature, context and budget fixed; use a separate pair for batch/ubatch.

Read-only preflight:
docker inspect --format='image={{.Config.Image}} cpuset={{.HostConfig.CpusetCpus}} nano={{.HostConfig.NanoCpus}} cmd={{json .Config.Cmd}}' cursor-lord-mimo9b-dev
lscpu -e=CPU,NODE,ONLINE
numactl -H
docker stats --no-stream cursor-lord-mimo9b-dev

Record prompt_n/cache_n, TTFT, prefill/decode, wall, CPU, RSS/pressure and completion quality. Do not assume 6t always wins; adopt only if quality is non-regressing and total problem-solving time improves. Separate NUMA, cpuset, quota, batch and KV effects.

## 9.3 thinking_tokens alternative verification protocol

If thinking_tokens is unavailable, preserve ABSENT and never convert reasoning_chars to tokens. Compare budget A/B with requested budget, claimed_applied, provider thinking_tokens presence, usage completion, finish_reason, reasoning_content presence/length, final answer, accuracy, wall, prefill/decode and CPU/RSS. Set claimed_applied=true only with existing telemetry or internal runtime state. A reflected request is not proof; raw hidden reasoning is not persisted.

## 9.4 Context-compression semantic-preservation checklist

Before experiment, verify user-supplied glue with git rev-parse --verify fffa347d^{commit}; if unresolved, record UNKNOWN and stop, never substitute another SHA. Preserve requirement/source hashes, constraints, evidence refs, recent tool pairings, candidate/test refs, unfinished work, request/run identity, and profile/template/sampling metadata.

Use native apply-template and tokenize; compare prompt_n/cache_n/TTFT/prefill/decode. Check non-enumerable metadata loss, empty-summary success, next-round reset, stale RepoMap, original/projection confusion and reversible failure recovery. Do not claim improvement if any item is unknown.

### 9.4.1 呼出し単位のPrompt/KV比較接続（Stage 1 A群）

`prompt_cache`は推論品質を保証する制御値ではなく、既存Model Gateの`cache_prompt`へ到達するための測定用選択値として扱う。既定値は既存Adapter設定（現在は有効）を維持し、Plannerの`model_selection.role_models[]`に明示された場合だけ、対象Roleの当該呼出しへbooleanを渡す。Workflowが選択値を読み、既存のRole Module→Tool Loopの初回・継続呼出し→AI Core→Model Gateへ同じ値を転送する。新Controller、再実行Loop、DB、常時送信schemaは追加しない。

実装接点：`server/workflow.js`の既存execution binding、`server/role-modules/index.js`、`server/control/tool-loop.js`、`server/adapters/ai-core.js`、`server/adapters/command-model-gate.js`。未指定時は既存挙動と同一で、`true/false`の比較は同一model/GGUF/image/source/payload/seed/temperature/context/reasoning budgetで1軸だけ変更する。

検証：送信bodyの`cache_prompt`、Gateの`prompt_cache_requested`、`cache_n`/`prompt_n`、TTFT/prefill/decode、総wall、品質を同時に記録する。`cache_n`等が欠落する場合は効果をUNKNOWNとし、prefix hashだけでKV再利用を主張しない。false側の品質低下、証拠欠落、Context再計算増加があれば採用せず、既定trueへ戻す。モデル容器を変更・再起動せず、保存済み成功実測を再実行しない。

測定入口は既存Adapterの直接呼出しに限定する。`server/control/personal-prompt-cache-benchmark.js`の`runPersonalPromptCachePair`は同一Role/model/system/user/max_tokens/reasoning budgetを2回送信し、変更軸を`prompt_cache`だけに固定する。これは新しいLoop・Controller・DBではなく、既存の`callRoleModel`→AI Core→Model Gate経路を比較用に呼ぶ薄い測定部品である。品質採点関数を与えない場合は品質をUNKNOWNとし、`cache_n`、`prompt_n`、prefill/decode、wall、完遂・失敗を独立原本から確認するまで採用判断を行わない。focused testは送信契約と1軸不変条件だけを検証し、実モデル効果の証明には使わない。

## 9.5 Minimum public-asset adoption report

| Unmet ability | Public asset/fixed version/license/deps | Existing connection | Minimal change | Expected/measured result | Adopt/reject reason | Rollback | UNKNOWN |
|---|---|---|---|---|---|---|---|
|  |  |  |  |  |  |  |  |

Names, searches or regression passes alone do not establish adoption.

## 9.6 Stage 1 per-call benchmark observation evidence

The model A/B benchmark retains the existing aggregate telemetry and additionally
records an `observation` object on every baseline/candidate case. It contains the
effective `max_tokens`, observed prompt/completion/total tokens, and the existing
provider timing fields (`prompt_eval_ms`, `decode_ms`, `cache_hit_tokens`,
`cache_miss_tokens`). Missing provider fields remain `null`; no value is inferred
from reasoning text or elapsed wall time.

The observation also records the requested thinking flag and, only when the
provider supplies them, `thinking_tokens` and `claimed_applied`; otherwise these
fields remain `null`. It records only `reasoning_content_present` and
`reasoning_chars` per call; the reasoning body is discarded and never persisted.
A requested flag is not evidence that the backend applied it, and reasoning
characters are not converted to tokens.

This is a measurement-only adapter at the existing DebugAI benchmark boundary. It
does not add a controller, loop, database, model-container change, B-group Tool,
or production-profile mutation. The requested variant remains the source of the
requested budget, while the per-case observation is the only evidence for what
the provider returned.

Verification:

```text
docker exec lord-dev-debug-ai-1 sh -lc \
  'cd /workspace/debug-ai && node --test server/tests/model-ab-benchmark.test.cjs'
# expected: 38 tests, 38 pass, 0 fail, 0 skipped
```

Before this delta, the benchmark exposed timing only after aggregation, so a
long or truncated individual case could not be separated from the pair total.
After this delta, each case has independently inspectable budget/token/timing
evidence while aggregate output remains unchanged. This does not prove that a
requested thinking or cache setting was applied; provider absence remains
`UNKNOWN`. Rollback is limited to the benchmark source/test change and has no
runtime effect.
