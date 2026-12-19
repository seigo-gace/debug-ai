# Lord 最終統合設計 v1.5.1 — 推論支援一体型の4モデル個別実用化（外部レビュー統合版）

**現行開発順序は [v1.6](./LORD_DEVELOPMENT_ORDER_V1_6.md)（2026-12-18 Master再確認）が優先する。** 本書の4モデル固定担当、MiMo→DeepSeek→Qwen→DASDの個別実用化順、P1完成後にP2〜P4へ進む順序は、現行実行順序としては失効する。原受入、安全、認可、推論支援の非競合仕様は継承する。旧設計の役割分担や構造の再現を目的にしない。

2026-12-14。Master採用方針および外部レビュー3件の独立再検討を統合した設計（既存参照パス維持）。v1.5レビュー対象は固定c6017f1d4f8151f37f511cf2570ab3db5aaeedc3。基準v1.4.1は固定3945a39d9ad3db1a5281e20992c62f17d7189c05で保全。レビュー統合済み。実装再開はMasterの指示後。[推論支援詳細 v1.5.1](LORD_REASONING_SUPPORT_V1_5.md)は本設計の一部。**本書・計画・詳細 v1.5.1 は継承仕様・履歴本文。現行の実行順序・役割分担は [v1.6](./LORD_DEVELOPMENT_ORDER_V1_6.md) が優先。**旧[v1.4](https://github.com/seigo-gace/debug-ai/blob/ae1e3c387bcf9175e16796302f3cbc8a878f35c2/docs/LORD_DESIGN_V1_4.md)・v1.3の非競合仕様と原試験を継承。製品の実装・実機合格はCurrentの実証記録で個別確認し、本書単独では合格としない。

## 1. 目的・設計原則

個人用の高性能な開発AI。各モデルの知識・理解・推論・発想・判断・応用・自己修正能力を最大化し、公開実績のある技術・実装によって実務を完遂する。モデル固有推論と、理解・判断・情報取得・自己検証・速度を高める推論支援Tool/Skillを一体改善して個別実用AIを完成させる。実作業・製品固有装備は能力実証に必要な最小部分を先行し、残りを後段で追加して統合する。推論能力不足を管理機構増設で隠さない。担当責務・操作権限と能力の保有は別。

構造：モデル固有推論 ↔ 推論支援Tool/Skill・知識/Context最適化 ↔ モデル別実務実行核（観測・隔離実行・自己修正） → 個別実用成果 → 製品固有実作業装備 → Lord分業・納品。直接実行を基準に必要時だけ段階取得・複雑化。能力の利用可能化と全定義/本文送信を分離。公開実行核の知的Loopは一つ。既存AI Core/認可/隔離/資源/状態/Evidence/receiptを基礎から利用し、製品のWork Graph・専門制御への適合は後段。

### 責務境界（AI CoreとDebugAI/Lord）

AI Coreは4モデルの実行基盤を所有する。対象はモデル読込、Tokenizer/Chat Template、Thinking、Sampling、Context、Native Tool protocol、モデル別Harness、推論計測、資源Lease、Docker componentである。公開実装の推論部品はAI Core側で再利用する。Skill/Tool検索・段階取得、予算付きContext投影、モデル固有の局所継続を所有する。

DebugAIリポジトリのLordはオーケストレーションと成果完成を所有する。対象は原要求、Work/依存、Role選択、Role別Tool/Skill/Ruleの内容・認可・割当、Evidence、Candidate、Patch、Sandbox、独立評価、正式復帰、承認、納品、API/CLI/MCP入口である。既存資産の意味・権限・版はLordに保持し、AI Coreは認可済み目録/本文/実行接点を利用する。別権限台帳・別Skill正本・別親Run状態を作らない。

両者は既存AI Core API・Run/Work Item・Evidence・receiptで接続する。DebugAIにモデル固有の推論Loopを複製せず、AI CoreにLordの状態・成果・承認・納品制御を複製しない。

現行の担当は MiMo 9B を開発中核とし、4B は補助とする。旧「4モデル構成・担当責務」の固定再現は現行目的ではない。継承する固定：4主要責務・7専門能力、現16ID、R1〜R7/E00〜E14の22原試験、A〜G、安全、原要求と必要機能。開発・推論環境、公開資産、量子化、Context、資源配分、ハードウェアは開発期間短縮・性能向上に有利なら採用。費用・本番等の承認境界を守る。GPL等を一律除外しない。外部AI推論への依存、公開Agentの独立運用・外部委任は行わない。必要な公開実装はローカルDocker内で必要部分だけ再利用する。追加学習・蒸留は本工程の前提にせず、ローカル実測で明確な効果が確認できる場合だけ別途判断する。新規管理基盤・二重Loop不要。

F1専用アプリは製品対象外として完全凍結・削除済みであり、再作成しない。Dev KB/ModuleCatalogは現工程の依存対象にしない。Cursor/Codex/MCP、GPT/GitHub/ServerTerminalはLord本体とは分離した利用入口であり、利用可能になった時点で既存契約へ接続し、実接続が確認できた入口だけを正式採用する。

## 2. 4モデル正本と推論環境

現在のAI Core PR12固定477e5f8d8366b416ba49a2a055bb0face13aaa45 [distilled-weights.json](https://github.com/seigo-gace/ai-core/blob/477e5f8d8366b416ba49a2a055bb0face13aaa45/runtime/distilled-weights.json) の登録値（実Hostの一致は未確認）。

| ID/port | 元モデル → GGUF配布 | 現Q4\_K\_Mファイル / SHA256 |
| --- | --- | --- |
| deepseek4b /18187 | Jackrong/DeepSeek-V4-Pro-Qwen3.5-4B → mradermacher/DeepSeek-V4-Pro-Qwen3.5-4B-GGUF | DeepSeek-V4-Pro-Qwen3.5-4B.Q4\_K\_M.gguf / 533c6a3c834ee4ba1779871f4f991b4eb1e6e48cf26db304ce8646675b8916a2 |
| qwen38 /18188 | empero-ai/Qwen3.8-4B-Distill → empero-ai/Qwen3.8-4B-Distill-GGUF | Qwen3.8-4B-Q4\_K\_M.gguf / dec96e8cf2e11b613bb46513dec485377f9ca5a351e71712ee0e244f287c6790 |
| mimo9b /18189 | XiaomiMiMo/MiMo-V2.6-Distill-Qwen-9B → bartowski/MiMo-V2.6-Distill-Qwen-9B-GGUF | MiMo-V2.6-Distill-Qwen-9B-Q4\_K\_M.gguf / 4bca6f18c73f72270c7a20c2ea2bea581de8246e318714277120369d34048c81 |
| dasd4b /18190 | Alibaba-Apsara/DASD-4B-Thinking → mradermacher/DASD-4B-Thinking-GGUF | DASD-4B-Thinking.Q4\_K\_M.gguf / 11e95b9455d84dff393e43d161c238ab65ded003bc85c3f29b628e2461c8879d |

現環境の記録値：設計当時のCPU親6、High34GiB/Max36GiB、3常駐＋DASD必要時、各1slot、4B最大2、9B排他。現行のAI用CPU上限は0-7。親quotaの実値は実機で確認し、承認なしに変えない。これを最初の安全な実測条件とする。常駐（重みロード）と同時推論は別。4モデル全常駐を要求せず、現3常駐＋DASD必要時の実RAM/PSI/swap・cold/warm・切替・総wallを比較し、採用構成を既存Lease内で決定する。DASD長思考は現対象工程の推論を妨げず、非推論準備を並行、実推論は資源許可と前工程優先。既存Leaseの順序・waiters/handoffを利用し別queue/schedulerを追加しない。AI Core candidate policy max\_active=4と現排他条件の矛盾を既存validator/leaseで修正し、採用環境の実資源に一致させる。E09原3/4物理同時条件は未解決。環境改善で達成できるか検討し、未達の場合だけ別途調停。論理並列を物理並列として合格にしない。他工程停止なし。

P0で実HF revision/GGUF SHA/量子化、tokenizer/Template hash、EOS/stop、Thinking形式、native Tool parser、runtime build/image digest、CPU ISA/OS/依存版/threads/batch/slot/cache/実Context、sampling/seed/出力余裕を記録。重み・設定の実読戻しを優先し、不要な再DLや再起動をしない。公式推奨値は初期候補であり実モデルで適合を確認。未確認を固定値にしない。

推論基礎は全4モデル共通の目的だが方式は別々。通常依頼の理解、知識利用、複数条件の整合、反証、解答、誤り認識・修正を、Toolなしで成立する課題と資料供給課題で先に切り分ける。失敗時はTemplate/EOS/Thinking/出力切断/Context/量子化/runtime/Prompt/推論方式の原因を実応答と測定から判定し、公開実績のある改善技術を適用する。推論品質が不足したままToolや装備を増やして覆い隠さない。直接推論だけで実務合格にもならない。

### 初期推論プロファイル（実測で選定）

各モデル/用途ごとに既存model-profiles.js・AI Coreの設定へ保持する。表は比較開始値であり、最終値は該当実務の品質・完遂率・総時間で選ぶ。Thinking/回答分離・実効Context・EOS/stop・seed・max_tokens・思考予算・回答reserve・実際にサポートされたsamplingを実リクエストで検証する。

| モデル/用途 | Temperature | Top-p | Top-k | Presence penalty | 位置づけ |
| --- | ---: | ---: | ---: | ---: | --- |
| MiMo 開発/Debug | 1.0 | 0.95 | 20 | runtime既定 | DeepSeekレビューの比較候補。公開SWE評価の同条件とは未確認 |
| DeepSeek 設計/計画/診断 | 0.4〜0.6 | 0.9 | 40 | 0 | レビュー提案の初期比較値、元モデル実証ではない |
| Qwen 調査 Thinking | 1.0 | 0.95 | 20 | 1.5 | Qwen3.5系推奨の対照、採用蒸留の実測必要 |
| Qwen 独立レビュー Thinking | 0.6 | 0.95 | 20 | 0 / 0.5 / 1.0（必要時1.5） | P3で同一課題・品質・反復・切断・総wallを比較。0を固定defaultにせず、採用蒸留で選定 |
| Qwen 非Thinking一般 | 0.7 | 0.8 | 20 | 1.5 | 元系統の対照 |
| Qwen 非Thinking推論 | 1.0 | 0.95 | 20 | 1.5 | 元系統のAPI節。Best Practices節は1.0/1.0/40/2.0と異なるため必要時のみ比較 |
| DASD 高度推論 | 1.0 | 1.0 | runtime既定 | runtime既定 | 公式推奨 |

出典：[Empero採用元カード](https://huggingface.co/empero-ai/Qwen3.8-4B-Distill) は0.6/0.95/20を推奨するためQwenの第一基準とする。[Qwen3.5-4B元系統](https://huggingface.co/Qwen/Qwen3.5-4B) の用途別設定は対照候補（min_p=0、repetition_penalty=1、非Thinking推論の記載差あり）。[MiMo公式モデル](https://huggingface.co/XiaomiMiMo/MiMo-V2.6-Distill-Qwen-9B)・[DeepSeek元カード](https://huggingface.co/Jackrong/DeepSeek-V4-Pro-Qwen3.5-4B)・[DASD公式カード](https://huggingface.co/Alibaba-Apsara/DASD-4B-Thinking)。共通temperature0/0.2固定を外し、推論を抑制しない実設定を採用する。Qwen3.5元カードは精密codingでpresence=0、一般Thinkingで1.5、0〜2の調整による反復抑制と性能/言語混在の副作用を記載。独立レビューへの転用は未実証。必要時temp等も分離比較し、他モデルの反復率を現採用Qwenへ外挿しない。

## 3. モデル別の実行・推論基盤

> **§3 本文は v1.5.1 継承仕様。** 現行の実行順序・Stage 1/2 境界・役割は [v1.6](./LORD_DEVELOPMENT_ORDER_V1_6.md) を正とする。

### MiMo 9B：総合開発特化能力（正式主担当：内部調査・生成・Debug・修正）

公式[モデル](https://huggingface.co/XiaomiMiMo/MiMo-V2.6-Distill-Qwen-9B)・[Template](https://huggingface.co/XiaomiMiMo/MiMo-V2.6-Distill-Qwen-9B/blob/main/chat_template.jinja)を実GGUFと照合。要求/設計/計画理解、技術比較・依存/影響調査、実装、Debug、テスト、品質/性能、資産再利用、反証/自己検証、継続まで同時に能力開発する。実行核は既存成功報告の[mimoagent MimocodeAgent 固定c3df8469](https://github.com/XiaomiMiMo/mimoagent/blob/c3df8469f250b15e7906487a6d52be4c1827a509/src/mimoagent/agents/mimocode/mimocode_agent.py) と [openai_chat.py](https://github.com/XiaomiMiMo/mimoagent/blob/c3df8469f250b15e7906487a6d52be4c1827a509/src/mimoagent/models/openai_chat.py) を維持。最新実採用Source/依存lockは未独立確認。[mini-swe-agent固定04d809ce](https://github.com/SWE-agent/mini-swe-agent/blob/04d809ceab9df28f9adaed044884180159172930/src/minisweagent/agents/default.py) は軽量直接経路の対照・必要部品。[MiMo Code固定044040f9](https://github.com/XiaomiMiMo/MiMo-Code/tree/044040f973cdcfbc0dc56ca89e68e1930e305ddc) のSkill/Tool検索・段階取得、budgeted-read、圧縮・checkpoint・goal・反復検出、LSPを優先比較・部分再利用。Loopを重ねず、製品版CLI/UI/外部Agent/別状態DBは移植しない。mimoagent/mini-swe-agent/MiMo CodeはMIT、mini Python>=3.10、mimo==3.12.*。採用範囲の依存・権利を確認。[推論支援詳細 v1.5.1](LORD_REASONING_SUPPORT_V1_5.md)の能力群/原試験対応・実装契約に従う。

最小Tool：一覧/検索/原文/シンボル/依存/差分、隔離内候補編集、ビルド/テスト/結果。AI自ら判断し、実行→観測→推論→修正→成果。任意host shellへの直結なし。既存sidecar/landlock/seccomp、元Repo不変、保護oracle、a新test/b認可済既存test変更/c依存資格を維持。timeout/cancel/step予算は実測で設定し、到達時は成果保存・不足から復帰し成功扱いしない。必要時Aider RepoMap/LocAgent/cAST/CPU最適buildを比較。

外部参考：SWE Verified61.1%、[同モデル報告](https://arxiv.org/abs/2610.11959) mini-swe-agent65.3%は別評価条件・固定commit一致未確認。Lord性能ではない。

### DeepSeek 4B：企画・設計・計画・因果・診断

[元モデル](https://huggingface.co/Jackrong/DeepSeek-V4-Pro-Qwen3.5-4B) の固有推論条件と実GGUFを照合。MTP-Q8公開推論値は現Q4実績ではない。MTPや推論runtime改善を同一モデルで比較。まず要求理解・設計判断・依存計画・因果仮説・反証の意味品質を成立させる。[Plan-and-Solve](https://arxiv.org/abs/2305.04091) の理解/分解/解決/検証/再計画を推論手法として採用（実行基盤ではない）。

必要な基本実行核の第一比較候補は [smolagents v1.26.0 固定12c1bc82](https://github.com/huggingface/smolagents/blob/12c1bc820eca50ace6f80a21d90426d41d74f845/src/smolagents/agents.py) `MultiStepAgent.run/_run_stream、ToolCallingAgent._step_stream/process_tool_calls/execute_tool_call` と [models.py](https://github.com/huggingface/smolagents/blob/12c1bc820eca50ace6f80a21d90426d41d74f845/src/smolagents/models.py) OpenAIModel。実Source・Apache2.0・Python>=3.10を確認。同一4Bの実用成功未確認。推論能力を補強する場合のみ採用。Tool非対応/不安定なら同じ推論手法と認可済み資料供給・単純逐次観測で成立させる。逐次read-onlyを初期対照とし、既存OpenAIModelの構造化tool_calls→ToolCallingAgentの複数call実行を現Gate/Templateで確認してから独立読取を並列化。TransformersModelの単一call制限報告をOpenAIModelへ一般化しない。CodeAgent/外部Agent委任なし。

実用性のある逐次/単純並列で足りるならDAG parserを導入しない。[LLMCompiler固定a00c9d35](https://github.com/SqueezeAILab/LLMCompiler/blob/a00c9d35507507da70e8c637ee64efc8c1857ae/src/llm_compiler/planner.py) planner/parserとtask\_fetching\_unitの依存束縛は独立read-only Toolの並列化だけ。構文/依存違反/過剰分解/総時間で不利なら逐次へ戻す。Work Graph/RunAuthority/schedulerを置換しない。MIT、旧LangChain全導入なし。論文[最大3.7倍](https://arxiv.org/abs/2312.04511)は別条件。DeepSeek Harness bb6cdc38はPreview・Cordis/session依存のため全体導入せず比較候補。OptiLLM等はGGUF互換・効果で選定。

最小Tool：認可済み要求・Source・依存・ログ・状態・履歴・Evidence読取と決定論的契約照合。AIが代替案・必要情報・計画・仮説・反証・再計画を判断。書込/外部検索/自己承認はさせない。

### Qwen 4B：外部調査・通常独立レビュー

[Empero元カード](https://huggingface.co/empero-ai/Qwen3.8-4B-Distill) 推奨初期値temperature0.6/top\_p0.95/top\_k20、max\_new\_tokens16384は実Contextに合わせる。Greedy固定廃止、Thinking/通常推論は用途別比較。まず資料の理解、論理推論、矛盾発見、根拠の評価、正確な結論と不明の区別を確認。Qwen3.5系蒸留であり大型公式モデルの値を流用しない。

実行核は [Qwen-Agent固定31a4d36d](https://github.com/QwenLM/Qwen-Agent/blob/31a4d36d123688581a9e9744427272b33ce940e0/qwen_agent/agents/fncall_agent.py) FnCallAgent.\_run/\_call\_tool、[oai.py](https://github.com/QwenLM/Qwen-Agent/blob/31a4d36d123688581a9e9744427272b33ce940e0/qwen_agent/llm/oai.py) TextChatAtOAI。native parserの二重適用なし。[SkimSearch固定4794575e](https://github.com/ielab/skim-search-agent/tree/4794575e5de52251e97b3dd6bb1482f3b142a960) の候補絞込み、短縮確認、必要原文、Evidence結合・引用矛盾確認だけ利用。両Apache2.0。SkimSearch core Python>=3.10/PyYAML==6.0.3、不要な外部Judge/別retriever/Corpus/RAGなし。Observation Maskingは必要原本・版・URL・矛盾・不足を保全し、マスク処理自身の総時間を含め有利な場合のみ採用。同系統の48.1→58.9%はLord実績でない。

最小Tool：Astera COLLECT\_ONLY、`authority.search`、`authority.github.read`、source.verify、認可済み原文/差分/テスト原本読取。調査とレビューは別fresh context。Reviewerは原要求と原本を独立照合し、生成側の結論を真実扱いしない。必要資料は権限内で取得、書込・deployなし。

### DASD 4B：高難度推論・第三者評価・仲裁

[公式カード](https://huggingface.co/Alibaba-Apsara/DASD-4B-Thinking)、[公式実装固定f9518296](https://github.com/D2I-ai/dasd-thinking/blob/f9518296f844f0f85243fe673376225d13ace9b2/README.md) の学習時短System、temperature1/top\_p1、公式Templateを初期比較。長思考81,920〜102,400出力枠は公開条件でありCPUに無条件適用しない。既存llama.cpp実buildのreasoning budgetと回答reserveを確認し、十分な推論を確保。既存bounded-reasoning二段階方式は対照、能力を劣化させる場合に強制しない。公式Function Calling非対応。汎用Agent化、Tool/コード編集は不要。必要原文・候補・反証資料を与え、難問を実際に解決し判断・根拠・不明を出す。単なる他AI採点器に限定せず本来の高度推論力を成立させる。通常Qwen独立Reviewerを置換しない。公開AIME等は実環境資格ではない。DASD repo LICENSE原文未確認のため必要な場合のみコード権利確認。モデルカード/論文の方式は利用する。

### モデル別の比較・切替条件

| モデル | 比較と採用条件 |
| --- | --- |
| MiMo | 現Q4_K_M対同一モデルQ5_K_Mを優先、メモリ/速度不足時IQ4_XSも比較（[公開GGUF一覧](https://huggingface.co/bartowski/MiMo-V2.6-Distill-Qwen-9B-GGUF)）。コード理解・修正・実testの品質/完遂率/総時間/資源で選定。 |
| DeepSeek | 単一推論・簡潔なPlan-and-Solve・必要時の多段推論を比較。単純課題に分解・再計画を強制しない。意味上の依存と仮説・設計はAIが判断、ID/型/循環/順序制約の確定検証は機械が支援。LLMCompilerは独立読取並列で有利な場合のみ。 |
| Qwen | 検索recall（必要根拠取得率）、根拠選択精度、引用/矛盾/UNKNOWN保持、マスク追加時間を分離評価。[Observation Masking](https://github.com/i-DeepSearch/observation-masking) の外部実験閾値をLordに固定しない。原文保持の可逆Projection対無加工。取得不足は検索、選択不足はProjectionを改善。 |
| DASD | 短い予算（4k〜8k候補）から回答reserveを確保し必要時拡張。8k/16k/32k/64kは候補で全水準必須ではない。P4初期に実decode/残思考量から見積もり、難度/品質/総wallで最小有効予算を選択。短時間反証は入口であり高度難問能力を削らない。DASD未資格の段階でP3を待たせず、資格済み助言のみ後段接続。品質飽和・総時間を評価し、必要なら環境/資料/推論を改善。通常レビューはQwen、DASDは未解消の対立・重大判断の反証・難問・未解消矛盾に投入。不足資料は取得担当へ戻す。 |

## 4. 推論改善・速度・実用性

現在の重みでモデル別に公式設定→実測→改善候補→同じ課題/品質で比較。Template/tokenizer/EOS/Thinkingと回答の分離、入力/出力/思考budget、必要資料、cache、CPU ISA/threads/batch、実runtime最適化を優先。既存Q4の比較可能証拠を利用し、Q5/IQ4等の同一モデル量子化・高速化実装・開発環境/ハードウェアの改善案を、実用性・総開発時間・品質・費用・互換性・安全で評価。変更が未承認なら現構成で可能な作業を継続。追加機能がモデルを阻害する場合は除去ではなく必要責務を別方式で達成。

測定：冷温別load/TTFT/prefill/decode t/s/全tokens/queue/Tool/修正/総wall/CPU・RAMピーク/pressure/swap/OOM、成果品質・人的介入・復帰。外部数値は根拠の強さ（同モデル/同系/別モデル/原理）だけ。公開値はLord KPIでない。レビュー例示4B 8〜10t/s、9B 4〜5t/sは診断参考で固定合格値ではない。P0実測と課題の必要処理量から実務ごとの許容時間を確定、既存R2/R7同品質30%以上総時間削減目標、Jev/fern互換高速化の原条件を維持。30%を新しい拒否Gateにしない。思考を削って品質を落とす改善は不採用。

### KVキャッシュ・推論反復・高速化の実装原則
対象モデルのP0/P1〜P4入口で実Templateが生成するToken列を確認。固定System/Tool schema/Skill短い目録等の安定prefix、可変情報・最新観測の末尾追加を基本とし、認可/資料改訂・Context圧縮で必要な変更は行う。Tool配列自体を増やすとTemplateが先頭へ挿入する場合があるため、順序変更だけを解決としない。既存直接native Toolと安定schemaの検索/呼出しbridgeを第一比較、動的native schemaは利益がある場合のみ。cache_n/prompt_n、TTFT・prefill・decode・総wallを実build対応範囲で測定、欠測を0としない。反復は進捗/観測変化で区別し、検出だけで失敗確定しない。必要時同一効果を重複させず局所復帰・profile比較。公開Sourceと検証は[推論支援詳細 v1.5.1](LORD_REASONING_SUPPORT_V1_5.md)参照。
投機的decodeは既存Jev/fern・同一モデルMTPや追加モデル不要方式も含む候補。実build/Token互換/分布・受理率/速度/品質/RAM・既存9B排他を満たす場合だけ採用。4Bを無条件にdraftへ転用したり新常駐モデルを増やしたりしない。出力文法はTool引数/最終契約など必要部分のみ、自由なThinking/分析を一律制約しない。

## 5. 最小アダプタ契約・責務境界

次の論理項目を既存Run/Work Item/AI Core/Evidence型へ対応付ける。新API/共通知的Loop/状態台帳を作らない。既存型と名称が違う場合は境界アダプタで変換する。

| 境界 | 必要な情報と挙動 |
| --- | --- |
| 入力 | run/work ID、原依頼とhash、対象Repo/revision、割当能力、必要資料/依存成果ref、認可Tool・操作範囲、model/weight/runtime/profile binding、期限/cancel |
| 実行核 | 各モデル固有のmessage/Thinking/Tool/履歴・推論・観測・自己修正。途中成果の形式自由、認可された実行だけ。局所メモリは状態正本でない |
| 実行・状態の所有 | AI Coreが資源Lease、既存Tool runtime/Sandboxが認可操作・候補編集/実試験、RunAuthorityが親Run/効果ID・永続結果・復帰の唯一の正本 |
| 出力 | 既存status、結論・成果/候補diff/引用・test・evidence ref、実行receipt、未解決/失敗分類・再開点、実計測 |
| 失敗/中断 | timeout/cancel/予算到達/未知効果/不足を区別し、実観測・未完成果を保存。未知効果を照合し同じ効果を再実行せず、必要部分から復帰 |
| 評価/納品 | 決定論的oracle/実test・独立レビュー・既存承認・completion-gate/納品契約。モデル出力のみで合格にしない |

P1〜P4は推論支援Tool/Skill・認可・隔離・成果保存・局所回復に必要な既存接点を先行利用し、製品固有Work Graph/role compiler/最終製品Schema・正式適用/納品への結合はP5/P6。モデル固有推論支援を後段の役割制御で上書きしない。raw CoTを永続化せず、結論と根拠・実観測を保存する。DASDは既存workflow.js consultExistingHypothesis/commandModule.evaluateのADVISORY_ONLY契約を境界で利用：原要求・候補hash・対象revision・実根拠・反証課題→支持/反証/矛盾/不足/保留/推奨判断・根拠ref。権限は助言のみ。P1〜P3は原Source/oracle/実test・独立監修で判定し、未資格Qwen/DASDで合格させない。P3/P4成立後、原要求に必要な独立AI評価を適用する。

## 6. 製品固有実作業装備追加と最終完成

> **§6 本文は v1.5.1 継承仕様。** 現行の4段階順序と本番反映条件は [v1.6](./LORD_DEVELOPMENT_ORDER_V1_6.md) を正とする。

各AIの推論支援込み個別実用合格時点を既存commit/weight/profile/成果refで固定。現行・旧DebugAI資産を責務/Source/依存/効果で照合し、同等公開機能との重複を排除する。推論支援込み個別実用版→不足する製品固有Tool/Skill・Rule/Prompt→既存検証/成果/継続連携の順で、依存単位ごとに装備する。P1〜P4で採用済みの有効機能を再実装しない。役割・タスクに応じた段階開示を基本とし、巨大固定prefix/全Skill注入は比較対象。装備なし/現行方式/必要な代替方式を成功率・要求充足・誤合格・品質・総時間/Token・復帰・安定性で比較し、改善/非劣化の実装を採用する。悪化した場合は資格済版へ退避し必要責務を別方式で実現。安全・必須機能は保持。P6では影響に応じ単独成果の再現性を確認し統合劣化を切り分ける。

P6統合ではDeepSeekの司令塔が原要求・Work依存・必要専門AI選択、MiMo実開発、Qwen調査/独立review、必要時DASD反証/仲裁。既存Work Graph/RunAuthority/receiptを接続し、部分成果を保存、失敗局所修正、親成果・独立試験・納品まで。単独実用を通過していないAIを統合で隠さない。全4責務/7能力/16ID/22/A〜Gを原条件で判定。現在の受入0/4、0/7、0/16、1/22(E02)、0/7。実Host・最新未Push・各公開実行核の現条件実績・全依存は未確認。

実装順・試験・全ID mappingは [Lord｜実装・開発計画 v1.5.1](LORD_DEVELOPMENT_PLAN_V1_4.md)。比較根拠・v0.3以前全文は [Lord｜4モデル専用ローカル基盤 仮設計v0.2・公開資産比較／再検討資料 2026-12-14](https://app.notion.com/p/436cdcf128e481b4a5daead51c6a7635)。旧設計は [v1.3履歴・非競合継承仕様](LORD_DESIGN_V1_3.md) に保全。

