# Lord 最終統合設計 v1.4 — 推論能力を基礎とする4モデル個別AI実用化

**GitHub現行正本・再レビュー対象**。Master指示および3レビュー統合版。2026-12-14。Notion正本（https://app.notion.com/p/42fcdcf128e4812eb168e2027b2a90f2）のv1.4本文を収録。v1.3の競合記述は失効し、非競合仕様・既存試験・証拠を継承。製品実装・実機受入を宣言するものではない。

2026-12-14：仮設計v0.3、3件のレビュー、Masterの追加訂正を統合した現行設計。従来v1.3の競合する構築順・共通知的実行方式に優先し、旧本文は履歴兼非競合継承仕様として保全する。設計決定と実装・受入は区別する。

## 1. 目的・設計原則

AIの本質は、知識を活用して要求を理解し、推論・発想・判断・応用・自己修正できることにある。Toolを呼べる、Agentが動く、JSONが通るというだけでは実用AIではない。これまでこの基礎能力を十分に成立させず、Lordの制御や装備を先行開発した方式を終了する。最初に各モデルが本来の推論能力を発揮できる実行条件を確立し、実績のある公開技術で実務を完遂できる個別AIを構築する。その上に現行Lordの必要機能・Skill・Rule・Toolを追加し、能力をさらに向上させ、最後に統合する。

構造：4モデルの推論能力（固有Template/設定/Thinking/Context/推論改善）→モデル別の公開実績ある実務実行核（推論・観測・判断・必要な実行・自己修正）→個別の実用成果→現行装備の選択的追加→Lord連携・納品。段階は成果依存を示し、別管理機構を作る意味ではない。各AIの推論・実務実行が一体で向上するよう反復改善する。既存安全/認可/隔離/状態/Evidence/資源は最初から利用する。知的処理は共通化しない。

Master確定：維持するのは現在の4モデル構成。開発環境、公開資産、推論runtime、量子化、Context、資源配分、ハードウェアは開発期間短縮と性能向上につながれば積極採用する。現在のCPU/Q4は比較基準であり永久制約ではない。必要機能や最終受入は削らず、課題分割・探索効率化・逐次/並列化は自由に最適化する。費用・調達・本番変更等の実際の承認境界を保持。個人利用のためGPL等を排除しない。追加学習・蒸留・有料教師や別モデルによる推論/外部Agent委任は行わず、公開資産の実装を直接再利用する。不要な新規管理層・二重Loop・DB/schedulerを追加しない。

継承：4責務、7専門能力、現16ID、R1〜R7/E00〜E14の22原試験、A〜G、原要求・独立評価・安全・必要機能。F1専用アプリ廃止、Dev KB/ModuleCatalogは現工程外。本体→GPT CHAT/GitHub/ServerTerminal→既存Cursor→Codex利用→汎用MCPの順。監修方法は製品機能に混入させない。

## 2. 4モデル正本と推論環境

現在のAI Core PR12固定477e5f8d8366b416ba49a2a055bb0face13aaa45 [distilled-weights.json](https://github.com/seigo-gace/ai-core/blob/477e5f8d8366b416ba49a2a055bb0face13aaa45/runtime/distilled-weights.json) の登録値（実Hostの一致は未確認）。

| ID/port | 元モデル → GGUF配布 | 現Q4\_K\_Mファイル / SHA256 |
| --- | --- | --- |
| deepseek4b /18187 | Jackrong/DeepSeek-V4-Pro-Qwen3.5-4B → mradermacher/DeepSeek-V4-Pro-Qwen3.5-4B-GGUF | DeepSeek-V4-Pro-Qwen3.5-4B.Q4\_K\_M.gguf / 533c6a3c834ee4ba1779871f4f991b4eb1e6e48cf26db304ce8646675b8916a2 |
| qwen38 /18188 | empero-ai/Qwen3.8-4B-Distill → empero-ai/Qwen3.8-4B-Distill-GGUF | Qwen3.8-4B-Q4\_K\_M.gguf / dec96e8cf2e11b613bb46513dec485377f9ca5a351e71712ee0e244f287c6790 |
| mimo9b /18189 | XiaomiMiMo/MiMo-V2.6-Distill-Qwen-9B → bartowski/MiMo-V2.6-Distill-Qwen-9B-GGUF | MiMo-V2.6-Distill-Qwen-9B-Q4\_K\_M.gguf / 4bca6f18c73f72270c7a20c2ea2bea581de8246e318714277120369d34048c81 |
| dasd4b /18190 | Alibaba-Apsara/DASD-4B-Thinking → mradermacher/DASD-4B-Thinking-GGUF | DASD-4B-Thinking.Q4\_K\_M.gguf / 11e95b9455d84dff393e43d161c238ab65ded003bc85c3f29b628e2461c8879d |
| 現環境：CPU親6、High34GiB/Max36GiB、3常駐＋DASD必要時、各1slot、4B最大2、9B排他。これを最初の安全な実測条件とする。AI Core candidate policy max\_active=4と現排他条件の矛盾を既存validator/leaseで修正し、採用環境の実資源に一致させる。E09原3/4物理同時条件は未解決。環境改善で達成できるか検討し、未達の場合だけ別途調停。論理並列を物理並列として合格にしない。他工程停止なし。 |  |  |
| P0で実HF revision/GGUF SHA/量子化、tokenizer/Template hash、EOS/stop、Thinking形式、native Tool parser、runtime build/image digest、CPU ISA/OS/依存版/threads/batch/slot/cache/実Context、sampling/seed/出力余裕を記録。重み・設定の実読戻しを優先し、不要な再DLや再起動をしない。公式推奨値は初期候補であり実モデルで適合を確認。未確認を固定値にしない。 |  |  |
| 推論基礎は全4モデル共通の目的だが方式は別々。通常依頼の理解、知識利用、複数条件の整合、反証、解答、誤り認識・修正を、Toolなしで成立する課題と資料供給課題で先に切り分ける。失敗時はTemplate/EOS/Thinking/出力切断/Context/量子化/runtime/Prompt/推論方式の原因を実応答と測定から判定し、公開実績のある改善技術を適用する。推論品質が不足したままToolや装備を増やして覆い隠さない。直接推論だけで実務合格にもならない。 |  |  |

## 3. モデル別の実行・推論基盤

### MiMo 9B：内部調査・生成・Debug・修正

公式[モデル](https://huggingface.co/XiaomiMiMo/MiMo-V2.6-Distill-Qwen-9B)・[Template](https://huggingface.co/XiaomiMiMo/MiMo-V2.6-Distill-Qwen-9B/blob/main/chat_template.jinja)を実GGUFと照合。要求理解、コード意味/依存理解、原因推論、正しいコード生成・自己修正を先に確認。実行核は [mini-swe-agent固定04d809ce](https://github.com/SWE-agent/mini-swe-agent/blob/04d809ceab9df28f9adaed044884180159172930/src/minisweagent/agents/default.py) DefaultAgentのrun/step/query/execute\_actions/add\_messages。Model/Environment接点を既存AI Coreと認可Sandboxへ結線。[mimoagent固定c3df8469](https://github.com/XiaomiMiMo/mimoagent/blob/c3df8469f250b15e7906487a6d52be4c1827a509/src/mimoagent/agents/default.py) と [openai\_chat.py](https://github.com/XiaomiMiMo/mimoagent/blob/c3df8469f250b15e7906487a6d52be4c1827a509/src/mimoagent/models/openai_chat.py) の固有応答・Tool部品（\_query/\_query\_streaming/\_build\_assistant\_payload等）を必要に応じ再利用。両Loopを重ねない。両MIT、mini Python>=3.10、mimo==3.12.\*を原文確認。外部SDK/Kubernetes/未使用依存は導入しない。

最小Tool：一覧/検索/原文/シンボル/依存/差分、隔離内候補編集、ビルド/テスト/結果。AI自ら判断し、実行→観測→推論→修正→成果。任意host shellへの直結なし。既存sidecar/landlock/seccomp、元Repo不変、保護oracle、a新test/b認可済既存test変更/c依存資格を維持。timeout/cancel/step予算は実測で設定し、到達時は成果保存・不足から復帰し成功扱いしない。必要時Aider RepoMap/LocAgent/cAST/CPU最適buildを比較。

外部参考：SWE Verified61.1%、[同モデル報告](https://arxiv.org/abs/2610.11959) mini-swe-agent65.3%は別評価条件・固定commit一致未確認。Lord性能ではない。

### DeepSeek 4B：企画・設計・計画・因果・診断

[元モデル](https://huggingface.co/Jackrong/DeepSeek-V4-Pro-Qwen3.5-4B) の固有推論条件と実GGUFを照合。MTP-Q8公開推論値は現Q4実績ではない。MTPや推論runtime改善を同一モデルで比較。まず要求理解・設計判断・依存計画・因果仮説・反証の意味品質を成立させる。[Plan-and-Solve](https://arxiv.org/abs/2305.04091) の理解/分解/解決/検証/再計画を推論手法として採用（実行基盤ではない）。

必要な基本実行核の第一比較候補は [smolagents v1.26.0 固定12c1bc82](https://github.com/huggingface/smolagents/blob/12c1bc820eca50ace6f80a21d90426d41d74f845/src/smolagents/agents.py) `MultiStepAgent.run/_run_stream、ToolCallingAgent._step_stream/process_tool_calls/execute_tool_call` と [models.py](https://github.com/huggingface/smolagents/blob/12c1bc820eca50ace6f80a21d90426d41d74f845/src/smolagents/models.py) OpenAIModel。実Source・Apache2.0・Python>=3.10を確認。同一4Bの実用成功未確認。推論能力を補強する場合のみ採用。Tool非対応/不安定なら同じ推論手法と認可済み資料供給・単純逐次観測で成立させる。CodeAgent/外部Agent委任なし。

[LLMCompiler固定a00c9d35](https://github.com/SqueezeAILab/LLMCompiler/blob/a00c9d35507507da70e8c637ee64efc8c1857ae/src/llm_compiler/planner.py) planner/parserとtask\_fetching\_unitの依存束縛は独立read-only Toolの並列化だけ。構文/依存違反/過剰分解/総時間で不利なら逐次へ戻す。Work Graph/RunAuthority/schedulerを置換しない。MIT、旧LangChain全導入なし。論文[最大3.7倍](https://arxiv.org/abs/2312.04511)は別条件。DeepSeek Harness bb6cdc38はPreview・Cordis/session依存のため全体導入せず比較候補。OptiLLM等はGGUF互換・効果で選定。

最小Tool：認可済み要求・Source・依存・ログ・状態・履歴・Evidence読取と決定論的契約照合。AIが代替案・必要情報・計画・仮説・反証・再計画を判断。書込/外部検索/自己承認はさせない。

### Qwen 4B：外部調査・通常独立レビュー

[Empero元カード](https://huggingface.co/empero-ai/Qwen3.8-4B-Distill) 推奨初期値temperature0.6/top\_p0.95/top\_k20、max\_new\_tokens16384は実Contextに合わせる。Greedy固定廃止、Thinking/通常推論は用途別比較。まず資料の理解、論理推論、矛盾発見、根拠の評価、正確な結論と不明の区別を確認。Qwen3.5系蒸留であり大型公式モデルの値を流用しない。

実行核は [Qwen-Agent固定31a4d36d](https://github.com/QwenLM/Qwen-Agent/blob/31a4d36d123688581a9e9744427272b33ce940e0/qwen_agent/agents/fncall_agent.py) FnCallAgent.\_run/\_call\_tool、[oai.py](https://github.com/QwenLM/Qwen-Agent/blob/31a4d36d123688581a9e9744427272b33ce940e0/qwen_agent/llm/oai.py) TextChatAtOAI。native parserの二重適用なし。[SkimSearch固定4794575e](https://github.com/ielab/skim-search-agent/tree/4794575e5de52251e97b3dd6bb1482f3b142a960) の候補絞込み、短縮確認、必要原文、Evidence結合・引用矛盾確認だけ利用。両Apache2.0。SkimSearch core Python>=3.10/PyYAML==6.0.3、不要な外部Judge/別retriever/Corpus/RAGなし。Observation Maskingは必要原本・版・URL・矛盾・不足を保全し、マスク処理自身の総時間を含め有利な場合のみ採用。同系統の48.1→58.9%はLord実績でない。

最小Tool：Astera COLLECT\_ONLY、`authority.search`、`authority.github.read`、source.verify、認可済み原文/差分/テスト原本読取。調査とレビューは別fresh context。Reviewerは原要求と原本を独立照合し、生成側の結論を真実扱いしない。必要資料は権限内で取得、書込・deployなし。

### DASD 4B：高難度推論・第三者評価・仲裁

[公式カード](https://huggingface.co/Alibaba-Apsara/DASD-4B-Thinking)、[公式実装固定f9518296](https://github.com/D2I-ai/dasd-thinking/blob/f9518296f844f0f85243fe673376225d13ace9b2/README.md) の学習時短System、temperature1/top\_p1、公式Templateを初期比較。長思考81,920〜102,400出力枠は公開条件でありCPUに無条件適用しない。既存llama.cpp実buildのreasoning budgetと回答reserveを確認し、十分な推論を確保。既存bounded-reasoning二段階方式は対照、能力を劣化させる場合に強制しない。公式Function Calling非対応。汎用Agent化、Tool/コード編集は不要。必要原文・候補・反証資料を与え、難問を実際に解決し判断・根拠・不明を出す。単なる他AI採点器に限定せず本来の高度推論力を成立させる。通常Qwen独立Reviewerを置換しない。公開AIME等は実環境資格ではない。DASD repo LICENSE原文未確認のため必要な場合のみコード権利確認。モデルカード/論文の方式は利用する。

## 4. 推論改善・速度・実用性

現在の重みでモデル別に公式設定→実測→改善候補→同じ課題/品質で比較。Template/tokenizer/EOS/Thinkingと回答の分離、入力/出力/思考budget、必要資料、cache、CPU ISA/threads/batch、実runtime最適化を優先。既存Q4の比較可能証拠を利用し、Q5/IQ4等の同一モデル量子化・高速化実装・開発環境/ハードウェアの改善案を、実用性・総開発時間・品質・費用・互換性・安全で評価。変更が未承認なら現構成で可能な作業を継続。追加機能がモデルを阻害する場合は除去ではなく必要責務を別方式で達成。

測定：冷温別load/TTFT/prefill/decode t/s/全tokens/queue/Tool/修正/総wall/CPU・RAMピーク/pressure/swap/OOM、成果品質・人的介入・復帰。外部数値は根拠の強さ（同モデル/同系/別モデル/原理）だけ。公開値はLord KPIでない。レビュー例示4B 8〜10t/s、9B 4〜5t/sは診断参考で固定合格値ではない。P0実測と課題の必要処理量から実務ごとの許容時間を確定、既存R2/R7同品質30%以上総時間削減目標、Jev/fern互換高速化の原条件を維持。30%を新しい拒否Gateにしない。思考を削って品質を落とす改善は不採用。

## 5. 最小統合契約と独立性

新API/状態台帳は作らず既存personal-development-api/RunAuthority/Work Item/Evidence/receipt/AI Core接続を境界とする。基礎実行核は固有message形式を持ち、旧最終Schemaは出口で適合。入力は既存run/work ID、原要求hash・対象revision、割当能力、必要資料/依存成果ref、認可範囲、実model/設定binding、deadline/cancel。出力は既存成果契約・source/diff/test/evidence参照・実行receipt・不足/失敗理由・再開点・実計測。途中の推論/Toolに最終JSONを強制しない。raw CoTを保存せず、結論と根拠・実観測を保存。status/効果IDは既存型、未確認・切断・未知効果を成功にしない。親Runのみ状態正本、同一効果再実行なし、資格済成果を再利用。

DASDは独立資料入力→判断結果のadvisory呼出。既存workflow.js consultExistingHypothesis/commandModule.evaluateと保存bindingを再利用し、原要求/対象revision/候補hash/実根拠/判断課題を入力、支持/反証/矛盾/不足/結論・根拠refを既存助言契約へ変換。現selected\_candidateの既存work契約は境界で整合。新Judge APIなし、裁定は助言、承認・変更権限なし。通常Qwenレビューは別context。P1〜P3は独立oracle/原Source/実test/監修者照合で評価し、未資格DASD/Qwenの採点だけで合格にしない。P3/P4成立後に独立AI評価を全必要箇所に適用、誤判定は根拠に戻し必要な場合Master判断。E02既存合格は影響がない限り保全。

## 6. 装備追加と最終完成

基礎推論・実務成立後、現行/旧DebugAIの機能・Prompt/Rule/Skill/Tool・知識・成果・復帰を責務/Source/依存/効果で照合。既存機械安全は初めから維持、他は個別に追加。同等公開機能は重複排除、阻害方式を再設計、必要機能の削減なし。公開基盤のみ→必要Tool/Skill追加→必要Rule/Prompt追加→既存検証・成果/継続連携を差分比較。順序は機能依存に従う。一括投入しない。比較は成功・誤合格・要求充足・品質・全時間/Token・復帰・安定性。改善/非劣化で採用、悪化は旧実用版へ退避して該当装備を修正。法的/安全/必須機能は外さない。原16IDと22試験に対応、別受入制度は増やさない。

P6統合ではDeepSeekの司令塔が原要求・Work依存・必要専門AI選択、MiMo実開発、Qwen調査/独立review、必要時DASD反証/仲裁。既存Work Graph/RunAuthority/receiptを接続し、部分成果を保存、失敗局所修正、親成果・独立試験・納品まで。単独実用を通過していないAIを統合で隠さない。全4責務/7能力/16ID/22/A〜Gを原条件で判定。現在の受入0/4、0/7、0/16、1/22(E02)、0/7。実Host・最新未Push・各公開実行核の現条件実績・全依存は未確認。

実装順・試験・全ID mappingは [Lord｜実装・開発計画 v1.4](LORD_DEVELOPMENT_PLAN_V1_4.md) v1.4。比較根拠・v0.3以前全文は [Lord｜4モデル専用ローカル基盤 仮設計v0.2・公開資産比較／再検討資料 2026-12-14](https://app.notion.com/p/436cdcf128e481b4a5daead51c6a7635)。旧設計は [v1.3履歴・非競合継承仕様](LORD_DESIGN_V1_3.md) に保全。

