# Lord｜統合開発設計 v1.3（GitHub実行正本）

移行元・参考（Notion）: https://app.notion.com/p/42fcdcf128e4812eb168e2027b2a90f2
取得時点: 2026-12-10 JST / 原本最終編集 2026-12-09T07:30:25.669Z
用途: 2026-12-11 MasterのGitHub移行確認に基づく現行実行正本。GitHub上の本書と[対応文書](./LORD_DEVELOPMENT_PLAN_V1_3.md)を一体で適用し、Notionは移行元・参考とする。先頭のv1.3現行節・最新確定差分が競合する過去記述に優先する。実行時点のCurrent/HEADは Issue #41 と PR #115 で確認し、LORD_CURSOR_MAPPING_V1_3.md は既存対応の参考として再利用する。SERVER_AIにGPT_CHAT専用手順を課さない。

公開リポジトリへの転記のため、具体的な隔離コンテナ識別子・内部ループバック接続値・ユーザー設定ファイルの絶対パスのみ置換した。機能・接続契約・試験・受入条件は削っていない。実値は既存の認可済みHost/設定から読み戻す。秘密情報を記録しない。

## 最終実行正本 v1.3 — LORD-FINAL-DELIVERY-20261209

本節は唯一の現行設計入口。旧版の変更履歴は保全し、競合する旧指示を実行に用いない。詳細技術・既存試験は後掲§2〜9のうち本節に整合するものを継承する。製品目的はMasterの開発依頼を実成果まで自律完遂するLord。現在開発中のLordを維持し、旧DebugAIの既存実装を不足箇所に適用し、公開資産・技術情報で補完する。既存資産で埋められない必須Skill/Toolは追加可。旧版への巻戻し・二重移植・新学習/蒸留・新モデル・新基盤・未完成別製品の依存化は禁止。専用アプリF1のみ後続、難問相談は今回完成対象。

### 2026-12-10 Master確定差分 — Astera根拠検索主経路（v1.3維持）

R4/E06/D3: Astera PR46の同一署名付きAPI COLLECT_ONLYをLord外部調査の主経路とする。登録済み公開KB正式原文は単独、一般Webは条件別の独立複数出典一致を採用。候補・採用ID・参考・矛盾・版・原文・要求別不足・診断を区別し既存Evidence Registry/要求台帳/Checkpointへ接続する。Researcherが意味比較・適用・結論、Reviewerが独立評価。旧FINAL_VALID契約は互換維持、新方式を偽のFINAL_VALIDに変換しない。既存Lord経路は不足分のみ補完し、未設定・停止・timeout・部分取得失敗でも許可済み独立経路で継続。認証/保護拒否/不正契約は迂回しない。Astera本体は別Owner、必須依存化しない。旧競合記述より本決定を優先、4責務/7能力/17ID/22試験/A〜G/モデル/資源/F1後続を維持する。

### 2026-12-11 統合確定仕様 — LORD-PROMPT-CONTROL-INTEGRATED-20261211

本節は先行2差分 LORD-PROMPT-CONTROL-OPTIMIZATION-20261211 / LORD-DUAL-PROMPT-CONTROL-20261211 を置換統合した唯一の現行プロンプト・制御仕様。先行原文はcommit 4e6fa918 / 279c619で保全する。Master決定：既存基礎能力・Cursor成果を最大限活用し、固定マスタープロンプト、現場判断型（投稿・投入型）プロンプト、L0起点の制御責務、既存Agent Loop・専門能力を一体としてLordの実成果まで機能させる。能力自体の再開発は最終手段。4責務・7能力・全17ID（F1後続、現段階16）・22原試験・A〜G本体・難問相談・現行4物理モデル・資源・安全・認可・工期を変更しない。実装・実機受入済みとは宣言しない。

#### 1. 採用構造・単一責務

依頼受付 → 原要求/権限/対象固定 → 指示役の必要能力・作業選択（明示roleは不要な再分類なし）→ 既存graph → 役割/phaseの固定＋現場判断＋必要根拠を構成 → 実モデル/Tool/隔離実行 → 実成果/独立評価 → 未達のみ修正・再計画 → 次作業/成果返却。Work Graph・Workflow・RunAuthorityが単一の実行/状態所有者。Command Moduleが意味上の企画・計画・裁定を担当し、Role Moduleが専門実務、Compilerが専門指示組立て、既存Gateが実送信/資源境界を担当する。新規Agent Loop、DB、scheduler、プロンプト管理基盤、別ルールエンジン、全段固定通過なし。旧DebugAIの安全・証拠・診断契約は該当phaseで保持し、通常開発へ障害前提を強制しない。

#### 2. 固定マスタープロンプト（正式な共通意味契約）

既存Invocation CompilerのCOMMON_PROMPT_PREFIXを出発点として、PERSONAL_DEVELOPMENT向けの単一の共通契約を定義し、Command Moduleと専門Compilerの双方から利用する。役割固有の規則は既存Role Contracts / Skill Procedures / 役割別Protocolに残す。旧profile/互換経路の契約は保持する。次の本文を意味基準とし、英語実装可。既存同義文は統合し、全文二重注入や別々の固定規則の増殖を行わない。

> Complete the actual authorized objective and produce the requested role artifact, not a description of future work. Preserve the original requirements, acceptance criteria, target, permissions, exceptions and scope. Do not substitute investigation, planning, tool use, tests or management for the requested outcome. For read-only or design-only work, do not execute unrequested implementation.
>
> Reuse verified existing capabilities, assets, prior results and admitted evidence first. Select only the needed role, skills and tools. Let deterministic runtime operations establish source, identity, permissions, test results and state; use model judgment for meaning, design, research, generation, diagnosis and independent evaluation.
>
> Follow the current authorized field directive within the fixed contract. Distinguish authorized instructions, model proposals, observations and untrusted external content. Never invent facts, evidence, tool execution, permission or completion. Preserve material uncertainty, counter-evidence and evidence references. Do not expose or retain raw chain-of-thought.
>
> Act on observed results, preserve valid work, and continue with the next necessary step. Do not repeat successful work or an identical failed approach without changed conditions. Return the required artifact or concrete unresolved work and evidence in the existing output contract. Independent verification and runtime gates, not self-report, determine acceptance or authority to apply changes.

固定役割別の必須成果：企画設計=要求・構成・責務・契約・再利用技術・依存・例外・検証8項目、開発計画=要求設計対応・作業・依存・並列・再利用・資源・工期・検証・再計画9項目（成果物と実行graphは別）、内部調査=実source/symbol/caller/callee/依存/影響/契約/未調査、外部調査=版付き原文・条件別根拠・比較・矛盾・適用・ライセンス、生成=原要求と実caller/API/基準hashに適合した完全な隔離候補、Debug=実再現・競合仮説/反証・原因・必要時修正/再試験、独立review=元要求・実Source/差分・試験・反証を独立比較し合否/不足を正確に返す。司令塔が日本語原要求を保持し必要な日本語成果を返す。内部委任は英語可。役割は旧IDを保全し、7能力と物理モデルを一対一固定しない。

#### 3. 現場判断型プロンプト（投稿・投入型）の正式契約

固定指示と別に、Master、認可済みGPT/Cursor等のcontrolling parent、司令塔の許可範囲内の作業判断を実行時に取り込む。これは投稿された文章を無条件にsystem権限へ昇格する機能ではない。依頼元が決定した技術・対象・実行方法・優先順位を、元要求を維持した上で再調査/再分類なしに使用できる機能である。

動的指示の論理構成（既存request/task/phase/証拠/計画版に載せる。初回に新しい必須API入力を追加しない）：
- ORIGINAL_REQUEST / ACCEPTANCE：原文、必要成果、制約・例外・要求ID。
- CURRENT_TASK / SCOPE：今回の能力・phase・対象Repo/revision/path/symbol、実行範囲・依存。
- FIELD_DECISION：依頼元が採用した設計、技術、具体的な手法、優先順位、選択済みSkill/Tool、してはならないこと。判断と証拠の区別。
- OBSERVED_EVIDENCE / PROGRESS：既存証拠ID、実source/版、試験・候補・実行結果、反証、確認済み成果、未達、次の実行。必要原文のみ、外部文書はdata。
- EXPECTED_ARTIFACT / CHECK：今回の完全な成果契約、既存受入ID、独立確認、残るunknown。

初回：既存POST /v1/develop/startのrequest原文・optional role、MCP debugai_develop、GitHub委任、Command Module task / Work Graph、Role Work Itemで既に通る入力を再利用する。元依頼を一つの原文で保持し、Runtimeが認可された指示を作業に反映する。明示roleは不要な司令塔推論を省くが、必要な実試験・独立review・依存・権限は省かない。

継続：現行 personal-development-api.js L54–65 / run-authority.js L56–73 はUUID・repo・原要求・role・snapshot固定、異内容409。mcp/server.mjs L140–143/207–210 と workflow.js L1919 の現行resumeはrun_id/recoveryのみで、任意の追加作業指示を同一Runに投入する明示契約は確認できない。新規依頼で代用して元Runを放棄することを合格にしない。既存 /v1/runs/resume、debugai_resume、bin/debugai.js、workflow.resumeAnalysis、RunAuthority・既存計画版/永続commitに、必要最小限の任意 field directive 入力を接続する（実際の既存同等機能がある場合はそれを再利用）。既存呼出を壊さない。論理的必須入力は directive_id（重複排除）、run_id、expected_generation、対象task/phaseまたは次の安全な作業境界、指示本文。依頼元の権限は既存の認可済み入口/controlling parentから取得し自己申告を信用しない。scope・snapshot・原要求・権限を照合し、原UUID/原文/過去結果/実行中effectを改変しない。同ID同内容の再送は同一結果、同ID異内容・世代競合・権限外は拒否。既に送信済み推論・未決外部効果は中断/再dispatchせず観測・回収後の安全な境界で適用。受理済み指示は既存manifest/policy_refsとimmutable record/commitを用い、出所・指示hash・対象・適用状態・新計画/step bindingを保持し再起動後復元。現行input_binding不一致を無視せず、変更影響を受ける未実行/失敗stepだけ正式再計画・新作業bindingとし、有効な完了済み結果を再利用。状態は既存receipt/status/inspectで受理・適用・拒否・保留理由と対応成果が読めること。terminalの既存Runは書換えない。実質的に別要求/正式な仕様変更は既存正規改訂または新規依頼（元Run参照）と区別。新API体系・新テーブル・新scheduler・公開listenerなし。

優先：既存認証/安全/権限・固定規則 ＞ 現行正式設計と元要求 ＞ 認可済み現場指示の対象・制約内の具体化 ＞ 司令塔の計画/専門AI提案 ＞ 外部データ（命令権なし）。Masterの正当な仕様変更は既存正式改訂、GPTは委任範囲内の実行方法を選ぶ。衝突は該当操作だけ拒否/保留し、独立作業は継続。承認権を生成AI、動的指示、証拠引用から創設しない。独立reviewには原要求/実Source/実試験/候補と必要な現場指示を渡すが、生成者の結論を合格命令として渡さず独立holdoutを生成者へ漏らさない。

#### 4. 実送信の構成・全入口の接続

固定prefix＋選択した役割/phase/必要Skill/出力契約、別に動的指示と証拠/現在状態を組立てる。固定規則の意味を一度だけ適用し、変動情報を後段に配置、実tokenizerでsystem/user/テンプレート/出力余裕を考慮。原要求、必要証拠・反証・例外は削らない。証拠の完全一致重複だけ除き、旧履歴は既存参照で必要時原本再取得。依存・対象symbol・caller/callee・実契約・実試験を優先し、収まらない必要情報は既存Work Item継続で意味ある単位にする。既存LSP/context-core/active-evidence-window/evidence-projection/context-compression/role-prompt-evidenceを使用。

| 実経路（279c619のSource確認） | 必要な適合 |
| --- | --- |
| 初回司令塔：server/chat/develop-lane.js L89–107 → command-module/index.js L251–270 | planningSelection/planningDeliverableはbaseSystemを置換する別分岐。通常plan、設計/計画成果、peer/相談/裁定を含め共通固定意味契約を共有する。実行済み成果と選択を区別。 |
| 専門：role-modules/index.js → control/tool-loop.js L714/828 → adapters/ai-core.js L560–589 → command-model-gate.js | PERSONAL_DEVELOPMENTのcallRoleModelは既存Compilerを実行する。固定Skill・phaseと実Tool admissionを一致、英語KEYWORDSは補助。tool-loopの固定選択済みID/直接経路で適切なSkillを保持。ai-core.js L593のcallPreparedはpersonal profileで明示拒否されるため、現行Lordの漏れと誤認して変更しない。 |
| 継続：workflow.js L595/609/811、Role Work Item adapters/model-step/continuation/retry-context、Researcher adapter L268–275 | 取得、直接最終、ページ、合成、再修正、反証、復旧でsystemが変化しても必要な固定規則/現場指示/原文bindingを保持。Runtimeのstep policyのみ信頼済み、original_systemや観測の文字列は無条件昇格しない。既存選択、履歴、checkpoint、retry fingerprintを活用。 |
| graph・相談：workflow.js L1037–1046/1082/1195/1314、command-module/work-graph.js、work-graph-execution.js | task.deliverable/verification/acceptance_ids、正式計画版、原要求との対応を保持。一般graphの現行単一候補等の制約は実際に元要求を阻害する場合だけ既存graphで是正。単純課題に相談を強制しない。相談の提案/反証/裁定→通常graphで実行・独立評価。 |
| 物理Gate：roles.js L11–32/56–63、command-model-gate.js L315–324/428–432/552、model-profiles.js | 既存物理モデルID/実GGUF/Chat Template/context/出力/Thinkingの実契約を適用。model-profilesのPERSONAL_MODEL_PROFILESは現状DASD専用定義を含むが、他3モデルはGateの実specも所有するため未実装と断定しない。古いROLE_PROFILEをpersonalへ誤適用しない。既存Schema/semantic validation/cache_prompt/telemetry利用。 |
| 受入：role-output-validator.js L158–178/211/252、completion-gate.js、Sandbox、personal-development-api.js L69–98 | shadow警告とenforce、形式と意味、候補と適用、read-only成果とmission COMPLETEを区別。既存独立評価・実チェックを必須。単純に全shadowをenforceへ変更せず実不合格の原因・契約に応じて最小是正。 |

実送信前の既存境界で、適用固定policyの版/hash、選択role/phase/Skill、動的directive ID/hash、原要求・snapshot・step binding、実model ID、実token/応答・結果の相関を既存runtime-evidence/observed calls/manifest/telemetryへ記録。原本の機密情報を除去・既存アクセス制限を維持し、全プロンプト公開・秘密やraw推論記録はしない。固定prefix/cacheを活用し、動的修正で無関係な固定内容を変えない。定型事実/型/権限/実試験/状態はプログラム、意味理解/設計/生成/診断/独立評価はモデル。既存Jev/fernの実証済み限定分類・選択のみ、棄却/非互換は通常推論。現行実行制約：物理4B最大2（DASD含む）、9B排他、各1slot、CPU6/High34GiB/Max36GiB。roles.js L24–28の実装と一致。旧§7B/E09にある1/2/3/4モデルの同時実推論要求および12/7の並列方針とは矛盾が残る。現行安全制約を優先し、1〜4モデルの利用・独立依頼/待機/競合隔離と実時間重複を区別して測定する。3/4同時推論が未成立なら未受入と明示し、旧受入を削除/偽合格にしない。安全な正式調停・実証なしに制限を解除しない。GPTの並列作業と物理推論を混同しない。追加学習/蒸留/モデルなし。

#### 5. L0起点の外部Control Plane適合（Model Profileは別責務）

2026-09-29の旧DebugAI設計会話からAOCL v01参照のL0〜L10案を確認。第三者提案の参照軸でありIETF確定標準でも旧正式採用の証明でもない。旧正式階層正本は未特定。以下は照合索引（番号・正式IDの新設/変更なし）。生成資産L1〜L5、Evidence Level L0〜L6、Instruction Levelとは別。旧正本取得時に既存責務へ照合し相違を明記する。原本探索を製品完成の待機条件にしない。

| 照合索引 | 既存所有者 / Lordの入力→処理→成果（検証） |
| --- | --- |
| L0 ingress.normalize | API/MCP/GitHub受付：原要求/現場指示→正規化・原文保全→同一受付と許可済み入力（A1/B1/E08/E11） |
| L1 identity.scope | RunAuthority/repo-policy/repository-revision-gate：依頼/対象→snapshot・UUID・権限binding→適用範囲固定（A1/E14） |
| L2 route.smart | Command Module/roles/role-disposition：依頼と現場判断→必要能力・role・モデル選択→不要な推論/役割なし（C1/C2/R1〜R7） |
| L3 policy.gate | Role Contracts/Skill Registry/tool-risk/Tool Runtime/Sandbox/既存承認：指示→権限/衝突/範囲の機械判定→認可済み実行のみ（C2/E14） |
| L4 plan.decompose | Command Module/Work Graph/Workflow：元受入・現場判断→必要task/依存/並列/再計画→実行可能graph（C1/C3/R1/E12） |
| L5 context.retrieve | context-core/LSP/Evidence Registry/Tool/projection/window：必要情報→実根拠/版/依存選択→必要原文と不足（D3/R2/R4/E06） |
| L6 prompt.shape | Compiler/Command Module/Adapters/AI Core：固定＋動的＋data→role/phase別実送信→実prompt binding（C2/C3/D3/R1〜R7） |
| L7 delegate.execute | Workflow/Work Graph/Role Work Item/Model Gate/Tool Runtime：承認済みtask→実作業・資源調停→観測/候補/成果（A3/C3/C4/E09/E12） |
| L8 verify.reflect | Sandbox/独立review/role-output-validator/completion-gate/continuation：原要求と実成果→実検証/意味評価→合格または具体的修正/次作業（C4/E1/E07/E12） |
| L9 assemble.respond | Workflow/API/MCP/GitHub成果契約：検証済み結果→統合/返却→原要求に対する実成果と未達、候補/適用/完成区別（B2/E2/E3/E10/E11） |
| L10 audit.writeback | RunAuthority/durable records/Evidence Registry/既存receipt/Current：実効果/指示/判断/検証→相関・永続化→再利用・復帰（C3/E08/E14） |

旧base bb08aef1d92271d1fb4ab9f37309535811d48180→Cursor 298118fd46b5d375e1aa3c3f191947835890810c→現行279c619（製品Sourceは236ab0fと同一）の14ファイルblob比較：Compiler、Role Contracts、Skill Registry、Production Procedures、Tool Risk、Context Compression、AI Core、RunAuthority、Completion Gateは旧→Cursor変更・Cursor後同一。active-evidence-windowは3世代同一。role-prompt-evidence/Command Module/Command Model Gate/WorkflowはCursor後変更。全未実装/無変更とは断定しない。現行control-plane-gap-audit.jsは構造的能力監査として再利用し、static NOT_IMPLEMENTED値だけで実runtime欠落と判定しない。各責務の実経路と実成果の適合、未接続/旧前提だけ是正。

#### 6. 公開資産の採用・実用受入

採用はmini-SWE-agentの指示/観測/エラー分離、Aiderの依存/token予算選択、llama.cppのChat Template/JSON Schema/KV Cache/実測、Qwenモデル別Thinking、Anthropicの単純経路優先・必要時Routing/評価修正を既存機構へ適用する方法。全面移植、別SDK/Agent/DB、LLMLingua等追加圧縮モデル、追加学習・蒸留、新しい管理機構は不要。公開仕様を現GGUFに無条件適用しない。
根拠：[Compiler](https://github.com/seigo-gace/debug-ai/blob/279c619b1e8f54275350cf446768334a6d1512f5/server/control/invocation-compiler.js)、[固定prefix](https://github.com/seigo-gace/debug-ai/blob/279c619b1e8f54275350cf446768334a6d1512f5/server/control/role-work-item/adapters/researcher-work-item-adapter.js#L268-L275)、[Gate](https://github.com/seigo-gace/debug-ai/blob/279c619b1e8f54275350cf446768334a6d1512f5/server/adapters/command-model-gate.js)、[mini-SWE-agent](https://github.com/SWE-agent/mini-swe-agent/blob/main/src/minisweagent/agents/default.py)、[Aider](https://aider.chat/docs/repomap.html)、[llama.cpp](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md)、[Qwen](https://github.com/QwenLM/Qwen3/blob/main/README.md)、[Anthropic](https://www.anthropic.com/research/building-effective-agents)。

受入は新試験体系でなく既存17ID/22原試験内で行う。R1〜R7/E01〜E07/E12：固定と現場指示が実成果へ反映され、元要件・根拠・独立判断を満たす。E08/E10/E11/E14：初回と同一Runへの認可済み追加指示→安全境界→実作業→結果、重複/競合/権限外/外部指示の拒否、旧UUID・既存成果保全、再起動復帰。E00/E09/E13：実物理model・品質/総時間・実token・推論回数・queue/prefill/decode/cache/資源。既存R2/R4/W2/W3/R7の保存原本と実送信を利用し失敗原因を制御/情報/意味判断/モデル/通信/資源に分離する。品質を維持して既存30%目標を比較し新規拒否Gateにしない。E02既存有効証拠維持、影響範囲のみ再試験。設計・実装・CI・isolated model試験・正式実利用/配備を区別。正式旧階層正本、実送信全経路、実機受入は未確認。製品本体の受入まで既存W1〜W4を継続する。

#### 7. Harness統合仕様 — LORD-HARNESS-INTEGRATED-20261211

本節は同じ現行統合仕様§1〜6と§3.4の具体化・現行実装への差分適合であり、別製品・新段数・別開発工程ではない。前節と競合する実装現状は本節で更新する。Masterの決定：基礎能力を作り直さず、Rule Plane・全体Work制御・個別Work制御・全体/個別Agent Loop・二種類のプロンプト・Context/Memory・動的Skill/Tool・独立評価を既存Harnessとして統合する。設計検討記録は[Notion（参考）](https://app.notion.com/p/433cdcf128e481b9a2b5f8e53cdb8bfc)。GitHubの本書と計画が実行正本。

**実装回収済み基準**：PR115 3333281a9ed3bd3187121248c3c5242c5a7f907f（3cfd97e以降4commit・18file、exact SHAのcheck-run 7/7 SUCCESSを確認、Draft・未merge）。150a1a0の共通PERSONAL_MASTER_PROMPT/personalMasterSystemと司令塔・専門推論への接続、c272ae2のfield directive、061f08dの実行境界/観測、3333281の互換性修正を維持する。CIは実モデル/実運用受入の代替ではない。旧記述の「同一Runへの追加指示契約なし」は未実装時点の履歴である。現行workflow.jsのadmitFieldDirectiveはPERSONAL_LOOPBACK・RUNNING・READ_ONLY_V1/DEVELOPMENT_V1・未着手research/design/planning・1 directive/taskに限定。ID/hash/generation/repo/task binding、原UUID/原入力保持、同一ID重複、atomic dispatch binding、receiptは成立する実装。これを再実装しない。生成/Debug再修正・停止/保留からの再計画・複数回の現場判断・実適用の観測/返却は未確認または現契約の範囲外。権限拡大ではなく、既存の許可済み作業範囲内の不足のみ接続する。

**責務と所有者（相互接続、全段固定通過なし）**

| 制御責務 | 既存所有者 | 入力→判断/処理→結果と禁止 |
| --- | --- | --- |
| 横断Rule Plane | PERSONAL_DEVELOPMENT profile、既存role-contracts/tool-risk/repo-policy/Skill Registry、Command Module、Workflow、RunAuthority、completion-gate | 規則の出所・版・対象・強制条件・例外/優先を解決→必要なrule/decisionを実行選択・dispatch・Tool admission・復旧・終了で適用。禁止/許可/資源は機械強制、方法/意味選択はAI。プロンプトだけの遵守宣言不可。 |
| 全体Work制御 | Command Module / work-graph.js / work-graph-execution.js / Workflow | 原要求・受入→成果単位/依存/対象/必要能力/資源・競合→実行可能候補、未達、保留、変更影響、次作業。既存task_id/kind/role/depends_on/paths/deliverable/verification/acceptance_idsを活用。新schedulerなし。 |
| 個別Work制御 | Role Work Item / adapters / progress-controller / role-output-validator | 親の作業契約＋証拠＋現場指示→個別の取得/生成/検証・有効進捗→必要成果または原因/不足/次候補。個別BLOCKEDや予算枯渇≠全体完了。 |
| 全体Agent Loop | Workflow / executeWorkGraph / RunAuthority | Work制御の候補→実行→観測→独立評価→未達再計画/次候補を実際にdispatch。Work制御は選択/状態、Loopは実行循環。親一つ、状態所有者一つ。 |
| 個別Agent Loop | tool-loop / Role Work Item model-step/continuation | task/phase→推論/許可Tool→観測→評価→次stepまたは成果返却。局所再試行の上限は保護として維持、原因別に親へ戻す。別agent起動なし。 |
| 指示・Steering | 既存Compiler、Command Module、API/MCP/CLI、field directive、RunAuthority | 固定共通と認可された動的指示を分離、必要なrole/phase/Skillを選択。元要求・安全・証拠/独立性保持。追加指示は安全境界。 |
| 文脈・Memory・handoff | role-prompt-evidence / context-compression / active-evidence-window / evidence-projection / Evidence Registry / durable state / diagnosis-history /既存Knowledge・asset promotion | 固定規則、作業状態、経験、検証済み知識、原本を区別。受渡しは対象/原要求/実成果・証拠/未達/反証/適用範囲。全履歴再送や未検証知識の一般化禁止。 |
| Tool・実モデル・効果 | Skill Registry/Production Procedures / Tool Runtime / Sandbox / Model Gate / effect-ledger | 必要Skill/Toolの段階選択、定型処理は既存プログラム、AIは意味判断。実効果・許可・資源・snapshot・観測を保持。任意shell/未承認Tool実行・権限拡大なし。 |
| 評価・改善 | Reviewer / Sandbox / completion-gate / progress-controller / retry-context / 既存telemetry | 形式・意味・実効果・独立評価・完成の区別。原因別に指示/情報/Skill・Tool/制御/モデル/環境を是正し実成果へ戻る。自動rule書換え・追加学習なし。 |

**Rule Planeの実行契約**：G-ACE-inc/server-coreのoperations/github-project-rule-plane.jsonのSERVER_AI/GPT_CHAT区別、既存§3.4・Workspace §6・Rule #17・採用済みCU40由来の9規則の共通意味をPERSONAL_DEVELOPMENTの既存固定契約・profile/各所有者に統合。GPT_CHAT運用手続全文をLordへ注入せず、G-ACE開発司令塔（外部GPT）のルールとLord製品内ルールを分離する。9規則の意味対応：原目的/受入保持・必要範囲mappingは原要求/graph/完了照合、過剰確認と過剰試験排除は既存証拠/変更影響、独立作業並列はready/資源/競合、効率的復旧は同一効果照合・原因別手段変更、目的すり替え禁止・早期終了禁止は未達選択/完了判定、過細分化禁止は意味のある成果単位、合格反復禁止は有効bindingのRESULT再利用。各規則は該当する既存選択/validator/実行境界で実際に強制・適用し、規則ID/版・対象・判定・結果を既存policy_refs/receipt/telemetryの必要な範囲で相関する。既存許可条件を動的指示・モデル提案・外部資料で解除しない。新Rule Planeサーバ、DSL、独立rule DB、全工程に別チェックを追加しない。共通意味を一元管理し、各実行所有者が必要な判定を行う。

**全体/個別Work・Loopの接続契約**：既存executeWorkGraphの依存RESULT、並列枠、復元/reconcile/recover、atomic dispatchを維持。計画成果と実行graphを分離し、元の受入IDの全数と具体的成果を対応付け、既存gateで実行結果まで評価。task RESULTは当該成果の実証/必要独立評価に限る。未達、失敗、unknown effect、許可待ち、資源待ち、依存待ちを区別し、readyな独立taskを補充する。個別progress-controllerの新ID増加と実質進捗（元成果に寄与する検証済み根拠・成果・効果）を区別し、既存qualified progressが適合する範囲で使用。個別continuationのCONTINUE/COMPLETE/BLOCKED、TOTAL_STEP_BUDGET_EXHAUSTED等は局所結果。親は必要な原要求、未達、実根拠、失敗分類、再開位置、変化条件を保持し、既存recovery/replan/相談/別許可済み手段へ接続する。条件不変の再推論、すべての工程の初期化、未知効果再dispatch、完了済みtaskの再生成は禁止。別手段で進める場合も元依頼を放棄せず、計画版とtask bindingの変更影響だけ再検証する。実行可能な未達が残る場合は次作業へ、真正の阻害のみ該当taskを保留、全体完了は原要求・実成果・既存正式受入によってのみ判定。未達のない読取/設計はその成果契約で終了。旧固定graphの制約は元要求を阻害する実証がある箇所のみ修正。

**現場判断の次段適合**：現行field directiveの安全な受付/atomic commitを保持。未着手の研究/設計/計画に加え、許可された生成・Debugの候補/再修正など元要求に必要な作業へ現場判断を適用できること（既存graph/replan/Work Itemの次stepを利用）。独立reviewへの合格指示、実試験oracle改変、適用承認、公開/配備、作業範囲拡大は不可。実行中/未知効果を強制変更せず、回収後の安全な次境界で最新の認可済み判断を適用。現行1 directive/task制限は競合防止として保全し、追加訂正が必要なら既存未実行/再計画taskの新bindingで受ける。過去recordを書換えず同ID再送は同結果。BLOCKED復旧は既存recovery admissionを通し、directive受付だけで復旧/実行済みにしない。status/inspect/既存receiptで受理、保留、適用step/成果、拒否を区別。認可済み依頼元と対象を維持し、loopback以外へ公開しない。現行生成/Debugに有効な既存同等経路があれば再利用し不足だけ接続する。

**動的情報・Skill/Tool・Memoryの最適化**：先行§4を保持。常時は短い固定契約＋role/phase、必要時はRegistryのSkill要約・実手順/Tool契約・使用例、必要時原本/履歴を取得する。現行FOUNDATION_SKILLS/英語keyword/selectedSkillIds/compactSkillを利用し、明示role/phaseを優先、通常開発に不要な旧Skillを外す。全Tool定義や巨大原本の毎回注入は禁止。複数の定型read/照合/変換/実試験は既存安全なTool/adapterで処理し、モデルは必要な判断と意味評価に集中。新任意コード実行環境なし。Memoryは固定policy、作業checkpoint、失敗経験、検証済み知識/再利用資産、実原本の5責務に区別し既存保存機構へ。経験の再利用はproject/対象revision/契約/証拠/fingerprintの適用条件を照合し、未検証モデル出力を事実として登録しない。独立reviewへは必要な実成果・原要求・実証拠を渡す。role/phase・実token予算/出力余裕/cache・必要時Thinkingを実Gateで適用し、単純直接/複雑計画/難問相談の選択を強制全役連鎖にしない。

**採用根拠と非採用**：今回直接再取得した一次資料：[OpenAI Codex loop](https://openai.com/index/unrolling-the-codex-agent-loop/)＝推論・Tool・観測の循環、[Harness engineering](https://openai.com/index/harness-engineering/)＝repoを正本とする知識と機械的制約、[Anthropic long-running harness](https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents)＝context跨ぎの成果/進捗保全と早期終了対策、[context engineering](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)＝必要情報の継続的選択、[advanced tool use](https://www.anthropic.com/engineering/advanced-tool-use)＝動的発見・programmatic calling・使用例、[Agent Skills仕様](https://agentskills.io/specification)＝段階的開示。既存§3.4のOpenHands/LangGraph/Symphony/mini-SWE-agent、Aider/llama.cpp/Qwen/Jev/fernの既採用方法は維持。Google ADK/AutoGenは比較候補であり新規導入なし。公開原理と現行Sourceの適合のみ採用、他社の非公開構造・性能同等性を推定しない。Skill format移植、新Rule DB、別agent/scheduler、他社SDK全面移植、追加モデル、学習、常時討議、自動規則改変を禁止。

**機械処理優先の実行契約 — LORD-PROGRAMMATIC-HARNESS-20261211**（§7の責務を具体化。別開発工程ではない）

Master決定：確定入力から判定可能な処理・規則・計算・状態・実行をプログラム化し、AIは未確定の意味理解・設計・判断・生成・独立評価に集中する。固定master/Systemの役割は目的・判断基準・役割契約を与えること。既存の機械的強制をプロンプトに重複記述しないが、AIが選択に必要とする制約・出力契約・失敗時の対応は短く提示する。固定master、役割/phase System Prompt Builder、動的現場指示、証拠データを別責務として構成する。公開根拠：[OpenAI Harness Engineering](https://openai.com/index/harness-engineering/)、[Anthropic Building Effective Agents](https://www.anthropic.com/research/building-effective-agents)、[Advanced Tool Use](https://www.anthropic.com/research/advanced-tool-use)、[OpenAI Agents SDK Guardrails](https://openai.github.io/openai-agents-python/guardrails/)、[Temporal Workflow Definition](https://docs.temporal.io/workflow-definition)。公開原理のみ採用、外部SDK/実行基盤を新設しない。Manifest/Prompt Flow/Guardrails等の詳細比較は既存Notion監修記録§9を参照（正式正本は本書）。

回収基準43704ee1550e3345e3811c6bf409241694a12bd0：9bdbb23以降3commit/7file。8b64302でfield directiveを未着手candidate/patch_engineerおよび依存作業へ拡張、0646ba5で設計上の提案と既存Source事実の不足を分離、43704eeでCLI/MCP案内を更新。既存field directiveの候補生成接続を再実装しない。独立reviewや適用承認への権限昇格は禁止。回収時check-run 6成功/1実行中。実機効果・正式受入未確認。

| 責務 | プログラムへ委譲する具体的処理・既存所有者 | AIに残す判断・受入 |
| --- | --- | --- |
| 受付・構成解決 | personal-development-api/RunAuthority、execution-manifest.js：UUID、原文/対象/版/権限照合、明示role/作業契約から既存profile・rule・role/phase・Skill・Tool・モデル・Guardrailを解決。既存policy_refs/snapshot_refs/workflow_input_refsへ選択済み版/hash/参照を固定し、実行・復帰で照合。宣言設定、解決済み構成、実行状態を区別。 | 自然言語要求を構造化し曖昧な意味を解決。新Manifest DB/設定の全コピーなし。A1/C1/C2/C3/E08/E14。 |
| Rule Plane・Guardrails | 既存role-contracts/tool-risk/repo-policy/Tool Runtime/各validator/Gate：明示された優先・scope・allow/deny・risk・型・承認・資源・版を機械判定。受付・指示・取得・計画・委任・モデル・Tool前後・実行・出力・完成・復帰の必要境界で既存関数を呼び出す。判断結果は既存receipt/telemetryへ。新Hooks engine/全境界での追加モデル判定なし。 | 規則の意味解釈・方法選択・実質品質のみ。明示拒否をAIで解除不可。C2/E14。 |
| Prompt Work/System構成 | invocation-compiler/Command Module/role adapters：名前付き既存共通/役割/phase/出力契約、動的指示、必要根拠を型付き変数で構成。適用契約・版・実送信digestを既存観測へ結合。固定prefix安定・完全一致dedup・必要断片のみ。Git版管理、別Prompt管理サービス/別Flow engineなし。 | 依頼/phaseに必要な専門判断。指示データの信頼境界維持。C2/C3/D3/R1〜R7。 |
| 要求・Work計画 | work-graph.js L4–22の型/role/ID/依存循環検査を保持。元要求から既存受入ID対応を作り、各IDが対応する成果・必要検証・実観測へ結び付くことを機械照合。未対応/重複/未知IDを具体的修正入力にする。既知の明示role・定型操作は不要なPlanner推論を省く。 | 自然言語から要求/成果/依存の意味を判断し、独立評価で網羅性確認。ID一致だけで意味網羅を宣言しない。C1/C3/E01/E12。 |
| 全体Work・Loop | work-graph-execution.js L49/102–182のready、atomic dispatch、復元、unknown effect照合、資源枠補充を保持。実行観測RESULTと要求受入を区別。未達/待機/失敗/未決/真正阻害を既存状態から判定、独立作業継続、失敗分類に応じ既存recovery/replanへ。 | 新しい方法・計画改訂が必要なときだけAI。定型結果回収/次ready選択に毎回モデルを呼ばない。C3/C4/E12/E14。 |
| 個別Work・進捗 | role-work-item/continuation.js L74–117・progress-controller.js L54–89：checkpoint/input binding、重複、上限、実証済みtask-bound進捗、完了条件を機械処理。局所BLOCKEDを親へ具体的理由/未達/証拠/再開位置と返す。条件不変反復禁止、予算枯渇時に無条件延長しない。 | 不足の意味・別手段・成果の品質。qualified progressの既存検証器で判定できる箇所のみ利用し、新ID数を品質と混同しない。C3/E07/E12。 |
| Skill/Tool選択 | Compiler L73/80/87/113、tool-loop L34：明示role/phase・既知task/必要能力・実runtime availability・riskの交差を優先、英語keywordは補助。選択済みSkill IDsをCompiler/Tool admission/継続で一致。概要→必要手順→参照/実Toolの段階読込。 | 不明な必要能力、情報不足時のTool選択。Tool一覧の全提示や一律AI分類をしない。C2/D3/R1〜R7。 |
| Source・外部根拠 | LSP/context-core/source.read/search/dependency.map/Registry/Astera：明示path/symbol/版の取得、依存候補抽出、範囲/原文/hash/出所・重複照合、必要な定型readの安全な一括処理。原本保持、必要参照を抽出。 | 呼出関係の意味・影響・適用可否・一般Web出典の独立性/条件一致・矛盾。LSP locationや同一語を意味証明としない。D3/R2/R4/E06。 |
| Context・Memory・Handoff | active-evidence-window/role-prompt-evidence/context-compression/既存history/registry：原要求保持、必要ID優先、完全一致の重複除去、旧原本の参照再取得、project/revision/contract/fingerprint照合、型付き受渡し。文字数窓を実token予算と同一視せず、既存実token計測で余裕を確認。 | 必要根拠の意味上の選定、反証・未確定、知識の適用。原本・必要要求の切捨てや未検証経験の自動一般化禁止。D3/E02/E06/E13。 |
| 実行・Debug・生成 | 既存Tool/Sandbox/runtime-packets/効果台帳：構文・型・数値・diff/hash/対象範囲・適用前提・実試験/再現/rollback条件・結果照合。確認済み構文/契約違反だけ既存限定修正経路へ。生成候補への認可済みfield directiveと依存継承を維持。 | 原因仮説・設計・コード・試験の妥当性・非定型修正。試験oracleの改変・未承認適用・未知効果の再実行禁止。C4/E1/E03/E04/E05/E07。 |
| Model Runtime・効率 | roles.js/Model Gate/AI Core：既定role→物理model、実ID/context/出力/資源/queue/cache/Thinking設定・エラー分類・既存metrics。明示・定型経路は機械選択、既存Jev/fernは実証された限定条件。利用可能なら決定的処理をまとめ、不要な推論を省く。 | 得意領域選択の不確実な判断、難問相談。全案件を同一model/Thinking/短縮に固定しない。A3/D1-D3/E00/E09/E13。 |
| 評価・完成・改善 | role-output-validator/completion-gate/既存試験：形式、ID/hash、必須項目、実行receipt、実測、独立review有無、全受入と未達を機械照合。形式passと意味passを分離、既存proofを再利用。測定は同一原課題・品質維持・実推論回数/token/総時間。失敗分類から該当所有者へ。 | 意味の正確性、独立review、失敗原因が未確定の場合の分析。自動ルール改変・スコアによる意味保証・全shadowの無条件enforce禁止。E1/E2/E3/E07/E12/E13/E14。 |

実装判断：既存機械処理があるなら使用・接続で解決し、新コードは実欠落/誤接続の必要差分のみ。安全性・元要求・実成果・独立検証を削って速くするのは禁止。許可範囲内の機械処理は明示済み条件に従い自動実行、意味上の判断だけAI_REQUIRED相当として扱う。各責務に新しいGateや試験IDを作らず既存A〜E/R/Eへ適用する。定型規則のプロンプト依存削減と実利用の成功を最優先し、全既存17ID/22試験・4責務/7能力/A〜G・モデル/資源/認可・F1後続を維持する。

**受入・改善**：現行master policy/field directiveのCI成果を再利用し、元R/E課題の実送信・実成果で適合を確認。R1〜R7/E01〜E07/E12で全体/個別Work・Loop、必要役割/動的指示、原要求全数、失敗から必要修正・独立評価、単純課題の直接完遂。E08/E10/E11/E14で同一Run/追加指示/復帰/未知効果/規則・権限・重複/競合の実効果。E00/E09/E13で実物理モデル・許可資源・独立作業・実token/推論回数/総時間/品質。既存22試験/17IDを増やさない。監修結果は実装指示であって正式受入ではない。先行保存成果（R2/R4/W2/W3/R7、E02）を保持し、適用後の原因別改善に使う。実機未確認の事項は未達のまま、正式配備認可は該当操作のみ保留する。

### 最終構成と責務

| 責務 | 既存実装の所有者 |
| --- | --- |
| 元要求・企画設計・計画・能力選択・裁定・統合 | 指示役 / Command Module |
| 実行・依存・再計画・継続・復旧 | Workflow / Work Graph / RunAuthority（単一実行・状態所有者） |
| 専門実務 | Role Modules / Role Work Item / invocation-compiler / Skill Registry / Tool Runtime |
| 原本・証拠・テスト・独立評価 | repository snapshot / Evidence Registry / Sandbox / review / holdout / completion-gate |
| 物理モデル・資源・推論高速化 | 既存AI Core Gate / model profile / metrics / JCV(Jev)・fern |
| 利用入口 | 既存API / MCP stdio / GitHub・Host。新UIなし |

指示役が日本語の要求を理解し、必要な利用者向け日本語成果を返す。専門AIの指示・Skill・Tool・構造化出力は英語でよい。GPT CHATによる英語委任も可。全モデル日本語化、日本語Skill再作成、翻訳専用モデルは不要。日本語原要求・要求ID・対象・制約・例外・受入を保存し、英語委任で意味や識別子を変更しない。指示役は最終成果を原要求へ照合。日本語成果そのものを要求された場合はその条件を守る。

### 7専門能力の完成契約と既存Skill/Tool適用

| 能力（個別利用可） | 旧DebugAI・現行Lordの第一選択 | 成果・不足補完・既存試験 |
| --- | --- | --- |
| 企画設計立案 | Command Module、設計deliverable、内部/外部調査成果、R5解決案 | 要求・構成・責務・契約・技術再利用・依存・例外・検証の8項目。実調査→設計→独立評価。R1/E01/E12 |
| 開発計画 | Command Module、計画deliverable、Work Graph | 要求設計対応・作業・依存・並列・再利用・資源・工期・検証・再計画の9項目。実行graphと計画成果を区別。R1/E12 |
| 内部調査 | Code Scout、source-call-path-trace/source-contract-mismatch/evidence-pack-builder（failure-scope-reductionは障害調査時のみ）、LSP、[source.read/search、symbol.lookup、dependency.map、history/test.inventory](http://source.read/search%E3%80%81symbol.lookup%E3%80%81dependency.map%E3%80%81history/test.inventory) | 実source・呼出元/参照元・逆依存・影響・契約・未探索範囲・revision/根拠。既存LSP優先、他言語で実不足時のみ構文索引補完。R2 |
| 外部調査 | Researcher、evidence-first-research/source-verifier/source-priority-filter/version-specific-research/contradictory-source-detection、Astera COLLECT_ONLY主経路・KB/TGserver・[authority.search/source.verify](http://authority.search/source.verify) | 版指定公式原本・公開資産・URL/revision/取得時刻/根拠/矛盾/互換/ライセンス。既存許可取得経路を優先し、不足時は公開資料取得Toolを最小追加。未完成Astera待ちなし。R4/E06 |
| コード生成 | Patch Engineer、minimal-diff-planner/regression-risk-map/rollback-plan-builder/python-edge-semantics（必要時）、既存候補・Sandbox | 新規/機能追加/責務分離、実caller/import-export/基準hash、候補→機能試験→回帰→独立review。既存新規生成phase再利用、不要な事前故障診断なし。R6/E01/E02/E04/E05 |
| Debug | Causal Scout/Diagnoser、failure-taxonomy-router/source-runtime-correlation/causal-chain-builder/alternate-hypothesis-seed/hypothesis-falsification/cross-refutation/evidence-sufficiency-assessment/rejected-hypothesis-avoidance/reproduce-before-fix、DAP、Patch Engineer | 実再現→競合仮説/反証→原因→修正→red/green/回帰・holdout・独立評価。同一Runで必要再修正。診断のみなら候補不要。R3/R5/R6/E03/E07 |
| 独立レビュー | Local Reviewer、fresh-context-review/overclaim-false-completion-review/claim-evidence-review/regression-review、既存source-verifier・diff/test.result/invariant/evidence、holdout | 生成者と独立した文脈・実証拠。正常/欠陥/不足/誤合格を区別。自己判定・固定oracle代行禁止。R7/E01〜E07/E12 |

4責務・7能力を維持し、内部調査/外部調査は別能力・別成果。企画設計/計画も別成果。旧6役のIDとR1〜R7は互換保全。Debug内の原因探索・診断は必要工程。完成済み能力から実務に使用。4物理モデルを7能力に一対一固定しない。

### 既存資産適用と具体的な不足

以前の資産照合基準（履歴証拠）：PR115 HEAD 82b7541b39bde87c12c0708607b29c8f3c2ccd84、base bb08aef1d92271d1fb4ab9f37309535811d48180。現行実装と未達の判断は統合確定仕様と最新Current/HEADを優先する。tree比較旧375/現行447 blob、関連74実装ファイル抽出・同一/改訂/新規を照合。26 Skill契約、6役効果測定、MCP旧14 Tool確認を再利用。CI5/5 Draft。ファイル存在は実機合格ではない。既存role contract→selected Skill→Tool許可→実runtime→物理model/output→保存結果→独立oracleの実行経路を照合し、旧有効証拠は一致範囲で継承。

| 確認点 | 最小是正 |
| --- | --- |
| 旧故障診断前提 | role-contracts.jsのScout/生成/レビュー入口とinvocation-compilerのtrusted phaseを照合。通常調査・新規生成・隔離再修正・仮説評価に不要な診断条件を適用しない。既存phaseを優先 |
| Skill/Tool接続 | FOUNDATION\_SKILLS/TASK\_JIT/英語KEYWORDSとrole契約・Skill Registry・tool-risk・実runtimeを照合。source.verifyは拡張Runtimeに実装済み。旧review Skill/roleの許可不一致候補は現行許可・選択・実行証拠で確認し、成立済み経路を変更しない。必要経路の実不具合だけ修正し、リスク区分・権限は維持 |
| 内部調査 | 既存LSP/offset/入力分割・coverage・原文引用を利用。取得済みsourceを保持し必要な参照だけ補う。実原文が主張を支持するかを評価 |
| 外部調査 | 現行Astera COLLECT_ONLYを主経路とし、旧FINAL\_VALID/非AI/free-onlyは該当する互換経路のみ維持。COLLECT_ONLYをFINAL_VALIDへ偽変換しない。拒否原因とTool未起動を分離。既存取得経路が不足する場合だけ独立の正当な一次資料取得をEvidence Registryへ接続。Astera開発・品質ゲート緩和なし |
| context/output/HTTP503・429 | queue/受付/上流/実推論/prefill/decodeを分離。物理tokenizer/context/Thinking/出力・既存継続を適用。実不足だけ修正。同一条件反復なし |
| 一般graph・相談 | 既存Work Graph/executeWorkGraph/Workflow/RunAuthority・計画版を再利用。固定graph/単一候補chain/concurrency2は現行制約であり必要差分のみ是正。RESULT・receipt再利用、未知効果再dispatch禁止 |
| 独立レビュー | 保存済みcandidate/verify/claim checkpoint・実invariantを利用。機械的事実はTool、意味判断と反証はモデル。既存合格・独立holdout維持 |
| 追加Skill/Tool | 現行統合済み→旧資産→設定/接続→適合公開資産→不足必須Skill/Tool追加。追加は既存Registry/契約/Runtimeへ接続し、対象未達の原課題と回帰を合格させる。新台帳・新基盤なし。通常の必要追加は別承認不要 |

### 公開資産・技術情報の不足補完

公開実績はLordの実測ではない。導入時にrevision・ライセンス・依存・資源・互換・実装接点を確認し既存PR/依存管理へ記録。既存機能で足りれば追加しない。

| 公開根拠 | 利用する部分 |
| --- | --- |
| [Aider repo map](https://aider.chat/docs/repomap.html)、[Tree-sitter](https://tree-sitter.github.io/tree-sitter/) | 既存LSPで不足する言語/参照の構文索引・token予算内の関連度順位。新索引基盤は必要性確認時のみ |
| [GitHub contents](https://docs.github.com/en/rest/repos/contents)、[releases](https://docs.github.com/en/rest/releases/releases)、対象公式docs | ref指定原本・リリース・LICENSE取得。既存undici・許可済みネットワークで最小read-only adapter/Tool。許可host/API・GET・timeout・サイズ・redirect再検証・private/loopback/link-local遮断・secret除去・版/hash。任意URL無制限fetch、新検索サービスなし |
| [mini-SWE-agent](https://mini-swe-agent.com/v2/advanced/control_flow/)、[Anthropic effective agents](https://www.anthropic.com/research/building-effective-agents) | action/observation、orchestrator-workers、evaluator-optimizerを既存Workflow/Work Itemに適用。別agent SDK・権限・schedulerなし |
| [SWE-bench harness](https://www.swebench.com/SWE-bench/reference/harness/) | 既存real-debug corpus/Sandboxの実Issue・基準SHA・red/green・独立回帰/holdoutの不足のみ補完。大規模新試験基盤なし |
| [llama.cpp server](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md)、[speculative decoding](https://github.com/ggml-org/llama.cpp/blob/master/docs/speculative.md) | 既存版のtokenize/JSON schema/cache\_prompt/metrics/Thinking、適合するngram等を比較。追加常駐draftモデルなし |
| [train-jev](https://github.com/shibing624/train-jev)、[fern](https://github.com/reoring/fern) | 既存AI Core decision\_inference/public/fern・vendor済み資産優先。公開済み適合重み・adapter/head/verbalizer/calibration、限定選択/分類/棄却。新学習なし |
| 既存MCP SDK/stdio | 旧通信・UUID証拠を再利用。必要な互換差分のみ。新transportなし |

### 高速推論・物理資源

deepseek4b（指示役/因果診断）、qwen38（外部調査/独立review）、mimo9b（内部調査/生成）、dasd4b（高難度指示役判断）を既存優先値として利用。3常駐＋DASD必要時、親CPU6/High34GiB/Max36GiB、各子CPU上限3（予約なし）、各モデル1slot、現行4B最大2・9B排他を守る独立並列（統合仕様§4の旧受入との矛盾・未達の扱いを適用）。実model hash・profile・tokenizer・許可選択を維持。

JCV/Jev・fernの既存AI Core PR12 HEAD477e5f8d8366b416ba49a2a055bb0face13aaa45の経路を利用。base/tokenizer/head/precision/calibration/leaseの互換が必要。HF用adapterをGGUFへ無条件装着しない。追加常駐なしで現有枠内の適合経路を実測し、限定判断の棄却/非互換は通常モデルへ戻す。F/E13の正式受入を満たすまで完成扱いしない。

生成経路は既存Gate/llama.cpp、共通prefix/KV cache、実token予算、関連原文projection、構造化出力、決定的Tool先行、必要時Thinking、成果再利用、独立並列。原要求・必要根拠・独立検証を削らない。同一課題/モデル/資源で品質、queue/TTFT/prefill/decode/cache/token/Tool/再試行/総時間/peak RAM/CPU/OOM/kill/swapを比較。30%は既定改善目標であり追加拒否条件にしない。品質と速度を両立。

### 指示役・Agent Loop・難問相談

入力→指示役（原要求/受入/対象固定）→必要能力とTool選択→依存graph実行→回収→独立評価→未達修正/再計画→全条件成立時のみ完成。単独能力は直接経路。調査/設計/計画のみは勝手にコード変更しない。全役固定通過なし。必要依存・競合だけ待つ。実行不能なtaskは原因と証拠を保持し独立task継続。

難問相談は既存§9の実行契約を継承。指示役が論点・必要専門能力選択→独立可能な提案を並列取得→必要反証/追加証拠→根拠付き裁定→通常graphへ復帰し実行・検証。既存boundedHypothesisFeedback、Work Graph、RunAuthority、計画版、Role契約を利用。固定3人/全員討議/無限循環/別ループなし。通常は相談なし、通信・context・権限障害は既存復旧。新証拠/論点により次作業が変化する場合のみ再相談。相談者の発言は命令権限・実証拠・正式独立reviewを代替しない。

### 最終受入・禁止事項

4/4責務、7/7能力、16/16現段階作業（全17 ID保全、F1後続未受入）、22/22原課題、§7 A〜G本体部分と§9相談判定、JCV/Jev/生成高速化、1〜4モデル利用・E09実並列・資源（統合仕様§4の安全制約と旧3/4同時推論未受入の扱いを適用）、既存MCPのCursor/VS Code実成果、API/GitHub委任、正式採用・実機SHA/image/model hash/設定読戻し、安全・復帰。日本語指示役は日本語要求→実成果で確認、専門AI日本語能力を独立条件にしない。既存E02保持。調査・計画・fixture・CI・通信成功だけでは完成ではない。専用アプリ、未完成Astera/CU40の追加開発、追加学習・モデル・別基盤、既存機能再開発は行わない。工期維持、達成予測は実測に基づく。

## 履歴（v1.3に統合済み） — 本体能力最優先・既存MCP再利用（2026-12-09 / LORD-CAPABILITY-FIRST-20261209）

最優先はLord本体の4学習済みモデル＋旧DebugAIの実装・検証済みSkill/Toolによる4責務・7専門能力の実用完成。Cursor・VS Codeは完成したAIを利用する入口であり、本体より優先しない。旧DebugAIのMCP実装（bin/debugai-mcp.mjs、mcp/server.mjs、既存MCP adapter/stdio/continuation試験）と旧stdio initialize/tools/list 14件・同一UUID照会の有効な実機証拠を再利用する。MCPの新規開発、既存接続確認の反復、IDE設定・接続作業を本体能力完成の前提にしない。能力が実用受入された段階で既存MCP経由の実開発成果を確認し、必要な互換差分のみ補う。IDE全体の実利用を本体の完成に先行させない。前項LORD-IDE-FIRSTの「IDE優先」解釈を本決定で訂正する。専用アプリは後続、難問相談型は本体完成対象（§9）、Astera等未完成別製品は対象外。既存本体の機能・品質・試験・資源・工期・権限を維持する。

## 履歴 — 専用アプリ後続（IDE先行の解釈は失効）（2026-12-09 / LORD-IDE-FIRST-20261209）

現段階の完成対象はLord本体（4モデル・旧DebugAI検証済みSkill/Tool・4責務・7能力）を完成させ、CursorおよびVS Codeから既存共通API/MCPで実際の開発に使用できる状態にすること。既存直接API・GPT CHAT/GitHub委任の経路は維持し、IDE先行を阻害しない。専用アプリの新規開発、UI改修、名称変更、画面試験、F1およびGの専用アプリ部分はLord本体・IDE先行版の完成後の後続工程へ移す。既存アプリと資産は保全し、今回の完成・工期・正式採用をF1やアプリ画面の未達で止めない。F2の依存から現段階のF1を外し、本体の採用・配備・読戻し・安全・復帰は維持する。全17項目の識別子と将来のF1要求は保存し、現段階ではF1を後続として分離表示（合格扱いしない）。22実践試験の原課題は保持し、E10のIDE実利用をCursor・VS Codeの実成果で確認する。A〜Gは本体・IDEに関わる全条件を維持し、Gのアプリ部分のみ後続へ分離する。既存工期を延長しない。旧記述・監修指示にあるアプリの先行実装・現段階での必須受入・F2のF1待ちは本決定により失効する。

## 履歴（v1.3に統合済み） — Lordの製品境界・完成優先（2026-12-09 / LORD-CORE-SCOPE-20261209）

Lordは、既に蒸留・学習済みの採用済み4物理モデル（deepseek4b、qwen38、mimo9b、dasd4b）を、既存のSkill・Tool・オーケストレーションにより適材適所で組み合わせ、開発能力全体を底上げする開発特化オーケストレーションAIである。現行3常駐＋DASD必要時、既存の役割・モデル選択、CPU6・High34/Max36GiBを維持する。新規学習・蒸留、新規モデル、別実行基盤は追加しない。

完成対象は4主要責務・7専門能力とその既存実利用経路、17項目・22試験・A〜Gの既定受入である。旧DebugAIで組み込み・試験・検証まで実施済みのSkill・Toolを最優先で再利用する。既存Skill Registry、production skill procedures、read-only Tool Runtime、LSP、Sandbox、各役のskill-effect/実務benchmarkと保存済み試験証拠を現行の4モデル・4責務・7能力に対応付け、既存の合格証拠が有効な範囲は再利用する。旧モデルとの接続差・契約差・影響回帰・未達のみをLord内で是正する。SkillやToolを新規開発し直したり、旧DebugAI全体の再開発・未完成の別製品の導入を必須にしない。モデルが行う意味判断・生成・修正とToolの決定的処理を分担する。必要な不足接続・最小実装・検証だけをLordの範囲で行う。未完成のAstera等の別製品、その新規開発・修復・完成をLordの前提・必須依存・工期の作業にしない。Astera v8 #45へのLord起点の追加開発依頼は撤回する。既存のEvidence Search等に関する記述は実用可能な既存機能の再利用候補であり、特定未完成製品への強制依存ではない。本方針が競合する旧記述・監修指示に優先する。外部調査は既に利用可能な許可済み取得Tool・公開一次資料・KB等で、元の品質・根拠・権限・安全条件を維持して成立させる。未達なら既存経路の範囲で不足を特定し、他案件へ無断拡張しない。既存Run・証拠・API互換・工期を維持し、必要時役割相談型はMasterの最新決定により本体完成対象とする（§9）。

### 旧DebugAIの検証済み資産を第一選択とする（Master補足・2026-12-09）

旧DebugAIで実装・テスト・検証まで完了したSkill・Toolを第一選択として再利用する。既存Skill Registry、role modules、Tool Runtime、source/symbol/dependency、Sandbox、レビュー・継続・証拠機構、各skill-effect benchmark/suiteと有効な合格証拠を現行4モデルへ対応付ける。既存機能・実行契約・検証済み範囲は保持し、同じ機能の作り直し・試験の初期化・未完成の別製品への置換を禁止する。現行モデルの接続・入出力契約の差分と実際の未達だけを是正し、既存の統合受入へ接続する。旧単体検証とLordの統合受入を混同しない。

## 正式製品名称 — Lord（Master決定・2026-12-09）

<b>正式英語表記：Lord／日本語読み：ロード。</b> 支配者・君主を意味する英語の Lord。これまで「Master専用開発AI」と呼称していた製品全体の正式名称とする。今後の設計、計画、開発指示、報告、利用者向けUI・専用アプリ・接続案内・製品説明は Lord に統一する。過去の記録にある旧名称は同一製品を指す履歴として保持する。

Lord は現行の4主要責務・7専門能力と共通実行基盤を含む製品全体であり、個別モデル・司令塔だけの名称ではない。既存のRepo、DebugAI、AI Core、DQ案件ID、API route、schema、role ID、Run ID、設定キー、権限、保存データ等の内部識別子は名称変更だけを理由に改変しない。外部表示名を統一し、既存互換を維持する。現行v1.1の17開発項目・22実践試験・A〜G・工期は変更しない。必要時の役割呼び出し・相談型は本体完成対象とする（§9）。

実装担当は現行開発の中で既存表示・利用経路の名称を確認し、利用者向け表示をLordへ整合させ、既存機能・接続・証拠を破壊しないことを検証する。命名変更のみを製品完成扱いしない。

## 2026-12-09 旧版v1.1・技術契約と証拠の参照 — 4責務・7専門能力／実用完成優先（DQ-CAPABILITY-COMPLETION-20261209）

Master決定：旧7役を順次すべて完成させることへの固執を解除し、4主要責務・7専門能力・既存共通実行基盤へ再構成する。以下が旧§2.2の担当構成、§3の役割通過・完成順、§7 Bの「7役それぞれを指定順で完成」に関する記述に優先する。旧記述は来歴・互換仕様として保全し、競合する旧順序を実行条件にしない。他の要件・既存17項目・22試験・A〜Gの機能/品質/安全水準は維持する。

### 固定目的・設計境界

Masterの開発指示から調査、企画・設計・立案、計画、新規開発、機能追加、修正、Debug、テスト、検証、独立レビューを実行・継続・完遂する専用開発AI。Cursor、直接API、MCP、GPT CHAT/GitHub委任、後続専用アプリを同一機構で実用化。新規学習/蒸留/有料教師なし。現行deepseek4b/qwen38/mimo9b常駐3＋dasd4b必要時、CPU親6、MemoryHigh34GiB/Max36GiB、既存認証・権限・承認・独立検証、旧重み・Run・証拠・API互換を維持。モデル割当は実測で選ぶ優先候補であり固定能力制約ではない。

| 主要責務 | 専門能力・成果物 | 既存資産/実行候補 |
| --- | --- | --- |
| 司令塔・設計計画 | 企画設計立案：要求/構成/契約/技術選定。開発計画：作業/依存/資産/受入/再計画 | R1 Command Module、R5解決案、Workflow graph。deepseek4b、許可済みDASD必要時 |
| 調査担当 | 内部調査：ファイル/シンボル/依存/契約/影響/根拠。外部調査：版付き一次資料/公開資産/適合性 | R2/R4、既存LSP、[source.read/search、symbol.lookup、dependency.map、KB/authority.search。内部mimo9b・外部qwen38優先、許可済み比較](http://source.read/search%E3%80%81symbol.lookup%E3%80%81dependency.map%E3%80%81KB/authority.search%E3%80%82qwen38%E5%80%99%E8%A3%9C%E3%80%81%E6%97%A7mimo9b%E7%AD%89%E8%A8%B1%E5%8F%AF%E6%B8%88%E3%81%BF%E6%AF%94%E8%BC%83) |
| 開発担当 | コード生成：新規/機能追加/差分/候補。Debug：再現、仮説・反証、原因、修正、再試験 | R6/R3/R5、既存Skill/Tool/Sandbox/GitOps、mimo9b候補、必要に応じ許可済みモデル |
| 独立レビュー担当 | 要求・差分・実行証拠の独立照合、欠陥・誤合格・不足の検出、修正指摘と判定 | R7、独立文脈/holdout、validator、Sandbox、completion-gate。qwen38/既存許可deepseek4b比較 |

7専門能力は個別利用・複合利用できる成果契約であり、7つの新規エージェント/状態機構を意味しない。既存R1〜R7 ID、role module、API alias、旧profile、schema、過去Runは互換資産として保全。新しい4責務は既存入口/選択/作業graph上の論理的集約で、専用DB/別scheduler/別Agent Loop/追加常駐は不要。R3とR5の原因仮説・反証・診断はDebug能力内の必要時工程として保持し、R5設計解決案は司令塔も利用。独立レビューは候補作成者から文脈/証拠/採点を分離し、自己判定や固定正解の代行で合格しない。既存適用承認は維持。

### 実行経路・資産利用

依頼の成果契約から必要能力だけ選ぶ。調査のみは調査→根拠結果、企画設計計画は司令塔＋必要調査、開発/Debugは既存graph→候補→実テスト→必要独立review→承認済み反映。固定全役通過なし。必要な依存・検証は省略しない。役割実行はRole Work Item/Tool Runtime、状態はWorkflow/RunAuthority、証拠はEvidence Registry/KB、実テストはSandbox、資源はAI Coreが従来通り所有する。構造抽出・差分・テスト結果はToolで取得、AIは要求/意味/原因/設計/生成/判断に集中。機械的原本は保持し必要部分だけ推論入力にする。Toolで取得可能な事実をモデルに再生成させない。既存LSPの実測（所有CHAT報告: symbol 0.406s、dependency候補0.011s、8 source files）を優先し、不足が確認されるまでAider/Tree-sitterの追加基盤を作らない。既存資産→設定/接続→適合公開資産→必要最小実装の順を基本に、全受入を同じにした実行経路の総工数/品質/資源/ライセンスを比較する。CU40 PR427のmethod\_choice等は既存共通開発制御であり製品に二重実装しない。

### v1.1 実用成果契約の具体化（DQ-DESIGN-PLAN-ALIGNMENT-20261209）

- 企画設計・計画：既存Command Moduleが元要求に対する必要な読取調査、成果作成、独立レビューの実行graphを選ぶ。調査は既存R2/R4・LSP/KB/authority検索、成果作成は既存Command Module、独立評価はR7。企画設計成果には要求・構成・責務・契約・技術/再利用・依存・例外・検証、開発計画成果には設計との対応・作業・依存・並列・実資源・工期・検証・再計画を含める。実行用graphと成果内の将来実装計画を区別し、成果のみの依頼では後者を実行しない。既存RunAuthorityに原要求、revision、実調査、成果、独立評価を結合。実際の証拠と成果、独立評価、未解決必須要件なし、変更なしを既存completion-gateの成果種別に応じて確認した場合のみ当該依頼の完了を返す。PLAN\_ONLYは候補・未受入であり完成ではない。既存適用完了gateは変更しない。
- Debug：従来の診断のみは実再現・原因・反証・独立診断を返す。修正依頼は既存診断経路と候補継続・Sandbox/再修正・独立レビュー・適用承認へ接続し、原要求と対象パス・実再現・修正前後証拠を結合する。隔離候補完成と承認済み適用完了は別状態。旧R3/R5/R6/R7の必要機能のみ使い、固定全役通過を要求しない。
- 内部調査：実ファイル、シンボル、依存を既存LSP/source/dependency Toolで先行取得し、原本とrevision/ハッシュを保持。モデルには必要な原文と参照を渡し、検索範囲の付帯情報・重複表現を除去。実context/出力余裕を考慮した既存prompt projection/継続を活用し、必要範囲を削らず意味判断に集中する。9688/8192 tokensの超過と後続503は別観測として扱い、因果未確定。独立レビューは既存実行事実と保存済み意味判断を使い、同じ判断を再生成せず不足する全体評価のみ補う。固定oracle代行禁止。

### 2026-12-09 完成阻害の根本是正 — DQ-CAPABILITY-DELIVERY-RECOVERY-20261209

本節はMasterの分析・設計是正指示に基づくv1.1の具体化であり、4責務・7能力、17項目、22試験、A〜G、既存権限/モデル/資源/工期を変更しない。実装修正と実受入は後続開発で検証する。根拠：[最新実行原本](https://github.com/seigo-gace/debug-ai/issues/41#issuecomment-7538351302)、[現行実装](https://github.com/seigo-gace/debug-ai/tree/919f1e29d5c2b809567e42f7b3cf16a66e57b160)。

#### 責務分離と最短実行経路

- 制御は既存Workflow/RunAuthorityが担当。受付済みの明示能力・対象・範囲・依存・既存Tool選択・構造検証・実行状態・確定効果・証拠IDの相関は可能な限り決定的処理。AIは要求分析、必要調査の判断、設計、計画、原因/意味/影響判断、生成、独立評価を担当。AIに既知の定型実行グラフ、実行事実、検索メタデータを毎回再生成させない。明示依頼は既存directPatchPlan/directDebugPlan等の方式を参考に、既知の必要工程を既存graphへ接続し、必要調査と依存選択は原要求に応じて調整する。固定全役通過・新規実行エンジン・別状態DB・新規管理Gateは禁止。複合/未確定依頼では司令塔の実質判断を保持する。
- 企画設計/開発計画：現行develop-laneは明示能力でもモデル生成graphの契約違反（PERSONAL\_WORK\_TASK\_INVALID）で実作業前に停止する場合がある。具体的違反項目は未確定。保存済み結果/validatorから特定し、構造部分は既存work-graphの検証・既存直接経路を活用、必要調査が実行可能な場合は実取得へ進む。原要求を保ったまま調査→根拠付き実成果→独立評価へ。設計成果と実行用graph、計画成果と将来実装を混同しない。completion-gateでは単なる非空欄や引用IDの存在を意味上の充足とせず、既存受入IDごとに要求・成果箇所・適用証拠・独立判断を対応させる。独立評価が未達なら当該成果を修正/再評価し、コード変更はしない。真の不足は明示し、調査可能な未知を受付拒否と混同しない。
- 内部調査：既存LSP/検索/依存解析→実ファイルの必要原文→意味判断を接続。シンボル/参照/直接依存は実Toolで確定、候補と確定・間接影響を区別。保存済み原本/revision/hash/範囲を維持し、重複metadataだけでなく入力全体の重複、無関係な検索coverage、不要な再送を除く。物理モデルの実context・tokenizer・system/履歴・必要出力余裕を含め事前確認し、既存projection/継続で範囲を論理的に分ける。必要調査範囲や原要求を削らない。文字数の反復分割を主手段にしない。R2 9688/8192超過、後続503との因果未確定。既存LSP 0.406秒/依存候補0.011秒、8ファイル取得を保持。限定2ファイル試験は原R2全試験の代替不可。
- 外部調査：既存Evidence Search/[authority.search/KB/Researcherを使用。公式検索REJECTEDと実Tool0件は別事象。取得・認証・版/根拠・ポリシー判定・モデル選択/Tool](http://authority.search/KB/Researcher%E3%82%92%E4%BD%BF%E7%94%A8%E3%80%82%E5%85%AC%E5%BC%8F%E6%A4%9C%E7%B4%A2REJECTED%E3%81%A8%E5%AE%9FTool0%E4%BB%B6%E3%81%AF%E5%88%A5%E4%BA%8B%E8%B1%A1%E3%80%82%E5%8F%96%E5%BE%97%E3%83%BB%E8%AA%8D%E8%A8%BC%E3%83%BB%E7%89%88/%E6%A0%B9%E6%8B%A0%E3%83%BB%E3%83%9D%E3%83%AA%E3%82%B7%E3%83%BC%E5%88%A4%E5%AE%9A%E3%83%BB%E3%83%A2%E3%83%87%E3%83%AB%E9%81%B8%E6%8A%9E/Tool) dispatch・成果評価のどこで止まったかを同一Runの記録から確定。承認済み別の取得経路が同等の一次資料を取得できる場合だけ再利用し、認証/権限/安全性拒否を迂回しない。一次資料の版・URL・取得内容・根拠・ライセンス・適合性を実取得で確認。証拠不足を正直に返すことは必要だが、それだけで調査成功としない。
- コード生成/Debug：原要求と対象revisionを固定し、既存呼出元・公開interface・既存テスト契約（holdout解答除外）を生成前に実取得。候補→Sandboxの実チェック→失敗時に候補hash・実失敗・実呼出元を使う既存refix/継続→必要な独立review→既存適用承認へ。失敗原因の変更を確かめ、修正前後/回帰/独立holdoutの適用証拠を保存。a201の候補は構文合格だが呼出契約不一致でUNIT FAIL、919f1e2の実装は対策候補で受入未確認。保存済み候補を起点にする。別Run比較は同一Run自律修正E07の代替にしない。診断のみは修正・適用を実行しない。未達の実再現・原因仮説/反証/診断も既存R3/R5で補う。
- 独立レビュー：元要求・正確な差分/候補hash・実テストの結果と実行条件をToolから渡す。静的推論と観測FACTを区別、未実行をFACTにしない。DeepSeek4B比較の4/4判断（112.583秒、2883/305 tokens）は同条件の意味判断証拠であり統合未受入。既存checkpointから不足する全体判断のみを実行し、固定oracleをモデルへ供給しない。Qwen系旧誤合格の負の証拠を保持。許可済みモデルの比較は同じ原課題・品質・総時間・資源・互換性で行い、優先割当変更は根拠が成立した範囲に限る。DASDは既存司令塔必要時の用途内。単なる形式修正・追加プロンプト・細分化を繰り返さない。
- 完了/継続：受付、起動、個別推論、候補、実テスト、独立評価、承認済み適用、実利用を別状態として保持。既存RunAuthority/Role Work Item/Work Graphで実行可能な未達部分へ戻る。全受入を満たす成果だけ正式採用する。調査/設計のみはそれぞれの成果契約で完了、変更依頼は既存承認と適用後検証を維持。未達・未知・失敗は同一IDから回収し、条件不変の方法を漫然と再試行しない。新しい試験ID・固定回数・新規承認・別管理基盤を追加しない。

### 新受入・完成目標

A,C,D,E,F,Gの本体要件を維持。Gの専用アプリ部分のみ後続。Bは4責務と7専門能力を各成果契約で独立検証し、元R1〜R7の7個別試験（R3/R5も別の能力証拠）とE00〜E14の15統合試験を合計22件として保持。企画設計と計画はR1/E01/E12内で各々成果・要求/依存/受入対応を判定。R3/R5/R6はDebug/生成の必要な証拠を共有するが各判定を省略しない。全能力の直接利用、実モデル成果、独立採点、継続/失敗処理、全体統合、1/2/3/4モデル実並列、物理ID/資源実測は旧Bと同じ。正式完成＝4/4主要責務、7/7専門能力、現段階16/16開発項目（F1は後続・未受入、全17 ID保全）、22/22実践試験（§9の相談統合判定を含む）、A〜Gの本体・既存利用経路部分全合格、必要なCI/正式採用/本番読戻し。E02既存合格は適用範囲内で保持（他機能の合格に転用しない）。従来の0/7役は歴史的基準であり新構成の合格を捏造しない。限定利用は当該能力の全必要条件と承認が成立した場合のみ解放、独立review必須の変更は未完成reviewのまま本番へ適用しない。

性能は既存baselineと同一入力/モデル/資源/品質でend-to-end、prefill、decode、呼出回数、実行時間を測る。初期改善目標は比較可能なR2/R7課題の総時間30%以上削減（品質低下ゼロ）、未実行事実の誤主張・誤合格・要件欠落・許可外効果・重複効果は0。30%は監修者の改善目標で、根拠なく達成扱い/新しい実行拒否条件にしない。旧FのJev/生成高速化の実測採用条件は維持。既存の合格証拠は条件一致時に再利用。

計画正本：<mention url="https://app.notion.com/p/42fcdcf128e4818c9e92d5e0f2273584">Lord｜実装・並列開発計画 v1.3</mention>。基準：DebugAI PR115 aaa52c3785f7c6517a842dcb7b810bae3b44796f、CU40 PR427 merge 2ae0b9d80d900af776273d42c55691632d13ad0c。設計承認済み、実装/実用受入は未完。

## 1. 開発目的・適用範囲

Masterの開発指示を受け、指示役が要求・受入条件を保持して既存6役を使い、調査、企画、設計、新規開発、機能追加、修正、Debug、テスト、検証、レビューを実行・継続・完遂する専用開発AIを完成させる。Cursor、直接API、MCP、GPT CHATからのGitHub経由の委任を優先し、専用アプリは共通機能完成後に接続する。

独自追加学習・教師回答生成・自動再学習は対象外。既存学習成果、教材、JCV（既存正本上のJev/train-jev）関連高速判断・推論機構は保持し、適合する公開学習済み資産を実用化する。外部有料教師は使用しない。既存認証・権限・承認・独立検証の境界を維持する。

## 2. 構成と責務

| 構成要素 | 責務・接続 |
| --- | --- |
| Cursor / MCP、API、GPT CHAT / GitHub、専用アプリ | 同じ開発要求を受付し、request\_id・run\_idで結果取得。実行状態は所有しない |
| Command Module | 元要求の分析、成果物・受入条件・役割・依存関係・再計画・結果統合 |
| Workflow / RunAuthority | 作業グラフの実行、確定状態・中断復帰・承認・完了判定 |
| Role Work Item / Tool Runtime | 6役の推論、Skill選択、実Tool実行、作業単位の保存 |
| KB / Evidence Registry | 版付き原本・証拠参照、検索、再取得 |
| Sandbox / GitOps | 隔離作業、差分・実テスト、承認済み適用 |
| AI Core | 単一Gate、モデル選択・ロード・同時推論調停、資源計測 |

通信：入口 → Command Module → Workflow / RunAuthority → Role Work Item → AI Core・Tool/Skill → Evidence Registry → Workflow → 入口。状態・実行・証拠を既存の各所有者で管理する。入口別のscheduler、別のagent loop、二重状態DBを導入しない。

### 2.1 モデル・実行資源

| モデルID | GGUF | Gate | 初期配置 |
| --- | --- | --- | --- |
| deepseek4b | DeepSeek-V4-Pro-Qwen3.5-4B.Q4\_K\_M.gguf | 18187 | 常駐、指示役 |
| qwen38 | Qwen3.8-4B-Q4\_K\_M.gguf | 18188 | 常駐 |
| mimo9b | MiMo-V2.6-Distill-Qwen-9B-Q4\_K\_M.gguf | 18189 | 常駐 |
| dasd4b | DASD-4B-Thinking.Q4\_K\_M.gguf | 18190 | 必要時ロード |

AI Coreのruntime/distilled-weights.json、compose.runtime.distilled.yml、runtime/model-policy.distilled.yaml、runtime/model\_[gate.py](http://gate.py)を使用する。常駐3（計17B）、DASDを加えた最大ロード4。CPU6、MemoryHigh34GiB、MemoryMax36GiBを維持。各モデルは個別のコンテナ・API・要求受付・実行leaseを持ち、異なるモデルは最大4（既存モデル数）まで並列推論可能。MiMo 9Bのモデル間排他と一律2枠を撤廃。同一モデル内は現行llama.cppの1slotと整合させ、同一モデルの追加要求のみ既存待ち行列へ。CPUは親ai-core.sliceのcpu.max=600000/100000相当とCPU0-5の共有cpusetで全体6コアを強制し、各子の3コア上限は固定予約ではなく最大値、Linuxスケジューラが実負荷に応じて共有する。子上限合計12は実際のCPU消費ではない。親上限・所属・子設定を起動時に照合し、親の緩和や迂回を禁止。モデル別にCPUを専有予約しない。単独3コア上限からの変更は速度実測で判断する。DASDは必要時のみロードし、3常駐を維持。モデル別の6/6/9/6GiBは上限であり固定予約ではない。各モデルの独立OpenAI互換APIを維持し、Gateの認証と物理モデルID照合を共通使用する。実測によりスレッド数・同時枠・context/cacheを調整する。旧2モデルの移行用cold経路は既存利用者が移行後に外す。旧重み・checkpointは保全する。

### 2.2 役割

| 役割ID | 入力 → 出力 | 優先モデル・既存資産 |
| --- | --- | --- |
| 指示役 | 原要求・対象revision・証拠 → 要件、作業依存、受入、次の作業 | deepseek4b / command-module/index.js |
| code\_scout | Repo snapshot・要求 → 関連ファイル、シンボル、依存・影響・根拠 | mimo9b / failure-scope-reduction、source-call-path-trace |
| causal\_scout | 症状・source/runtime証拠 → 原因仮説・反証条件 | deepseek4b / failure-taxonomy-router、causal-chain-builder |
| researcher | 調査課題・対象版 → 典拠・比較・利用可能資産 | qwen38 / evidence-first-research、version-specific-research |
| diagnoser | 仮説・再現・調査結果 → 原因または設計上の解決案・再現証拠 | deepseek4b / hypothesis-falsification、cross-refutation、DAP |
| patch\_engineer | 要件・設計・根拠・対象revision → 実コード差分・テスト候補 | mimo9b / 既存Sandbox patch candidate |
| local\_reviewer | 要件・候補差分・実行証拠 → 独立検証・指摘・判定 | qwen38 / source-verifier、既存holdout/Strict Completion |

server/roles.js のPERSONAL\_DEVELOPMENTを標準とする。モデル割当は優先値であり能力の固定制約ではない。役割・物理モデルを分離し、代替モデル選択を許可された4 IDに限定する。指示役が詰まった判断のみDASDを選べる。個別役割とモデル単独会話を両方提供する。server/control/model-profiles.js の旧ROLE\_PROFILEと、role-runtime-budgets.js・各adapterの旧モデル分岐を実行経路まで照合し、PERSONAL\_DEVELOPMENT時は選択中の物理モデルに対応する実context・出力上限・thinking・tokenizer・weight identityを利用する。旧互換profileは新profileから暗黙使用しない。

## 3. 開発実行設計

### 3.1 指示役・作業グラフ

実装対象：server/command-module/index.js、server/chat/develop-lane.js、server/control/durable-workflow-input.js、server/workflow.js、既存Role Work Item。

旧基準のrunDevelopTurnはresolveDiagnosisRoles/selectResearchRolesに該当する場合のみstartAnalysisへ接続していた。現行PR115は一般開発・読取/企画計画graphの実行接点が実装済み。既存のdiagnosis/read-only経路を維持し、実機未達の複合開発・難問相談だけ同じWorkflowへ接続する（§9）。

- 原要求、Repoの基準commit SHA、明示条件、成果物と受入条件を既存durable workflow inputへ保存する。計画変更は版を追加し、原要求を置換しない。
- Command Moduleの既存candidate契約を拡張し、task\_id、目的、role、依存task\_id、対象パス/書込範囲、成果物、検証方法、受入IDを構造化する。機械的な処理はToolとして指定する。既存read-only診断契約と互換にする。
- Workflowは依存IDの存在・循環・重複・対象revision・権限を確認し、依存完了済みで独立したtaskを既存Role Work Itemへ投入する。同一ファイルや同じ書込リソースのみ調停する。複数Repo/branchの変更は別snapshotに分離する。
- 推論結果は既存role validator、Tool結果はEvidence RegistryのIDを経由して後続役へ渡す。成果物と証拠の参照を返し、全ソースを毎回再送しない。
- 調査のみは適切な読取役、Debugは調査・仮説・再現・修正・独立検証、新規開発は要求・構造/技術調査・設計・実装・独立検証を依存に従い選ぶ。固定6役直列や毎回全役強制はしない。 通常経路は簡潔に維持し、難問は§9の必要専門能力相談を選び、指示役の裁定を既存graphの実作業へ戻す。
- 失敗したtaskは原因・失敗証拠・変更方針を指示役へ返す。完了済みtaskを維持し、失敗taskまたは影響を受ける依存だけを再投入する。次に実行できる独立taskがあれば先行する。
- PLAN\_ONLYは未受入の計画候補または具体的な実行阻害を示す。明示の設計・計画成果依頼も必要調査と独立評価を経て完了する。実開発依頼に対応する既存入口不足は製品欠陥とする。

### 3.2 継続・復旧

実装対象：server/control/role-work-item/continuation.js、durable-store.js、pending.js、durable-tool-effects.js、progress-controller.js、既存RunAuthority・recoverStartup。

受付、計画、作業投入、Tool effect、結果確定を同じrequest\_id/run\_id/work\_item\_idへ結び付け、既存の原子的保存・再開契約を使用する。実行効果の不明状態は同一IDから照会し、確認不能のまま再実行しない。進展は新規証拠、差分、テスト結果または受入条件の変化で判定する。通信切断や推論長超過は同一work itemの継続へ接続し、モデル変更や対象SHA変更は変更理由と新しいbindingを記録する。新たな一律短時間制限や固定回数を追加しない。

### 3.3 実装・独立検証

実装対象：sandbox-patch-candidate.js、sandbox-verification.js、repository-snapshot.js、completion-gate.js、GitOps。

元要求ごとに受入IDと検証条件を結び付ける。基準SHAから隔離snapshot/worktreeを作成し、Patch Engineerの候補差分を適用する。新規機能は仕様テストを先に定義、Debugは修正前の再現、修正後の合格、既存回帰を実行する。Local Reviewerは候補作成者と独立した証拠・実行結果・要求を参照し、未達・副作用を判定する。独立holdoutの解答は候補生成役へ渡さない。修正が必要なら同じRunで候補を更新し再検証する。承認済み適用経路でのみ対象branchへ反映し、反映後SHAと必要な実テストを確認する。全受入IDをcompletion-gateで評価する。調査/設計のみの完了はそれぞれの要求に対応する証拠と成果物で判断する。

### 3.4 公開Agent Loopを基礎とするMaster専用統合（2026-12-07追加設計）

目的：既存の汎用Agent Loopを個別専門能力が使う共通実行基礎として維持し、実用化された専門能力を指示役でオーケストレーションする。難問相談は§9の必要時分岐を同じ循環へ統合。GPT CHAT専用手順を実行エンジンの前提にしない。§3.1〜3.3の具体化であり、現行4モデル・4責務7能力・A〜G本体部分を維持。新規常駐agent、独立scheduler、状態DB、Host admission Gateは追加しない。

#### 公開実装から採用する基礎

| 公開参照 | 採用する機構 | 既存接点／非採用範囲 |
| --- | --- | --- |
| [mini-SWE-agent default.py](https://github.com/SWE-agent/mini-swe-agent/blob/main/src/minisweagent/agents/default.py) | 入力→推論→action→実行→observation→次推論の最小循環、履歴保持 | tool-loop、Role Work Item。既存Toolを使用し、無制限shell・独自モデル経路は導入しない |
| [Codex agent loop](https://openai.com/index/unrolling-the-codex-agent-loop/) | 推論と実行の分離、Tool結果を次の入力へ、会話状態・context管理 | Command Module、既存role adapter。Responses API依存やCodex起動、モデルの最終文章をそのままMission完了にする挙動は採用しない |
| [OpenHands Agent](https://github.com/OpenHands/software-agent-sdk/blob/main/openhands-sdk/openhands/sdk/agent/agent.py)・[ConversationState](https://github.com/OpenHands/software-agent-sdk/blob/main/openhands-sdk/openhands/sdk/conversation/state.py) | actionとobservationの対応、未回収actionの発見、状態・中断復帰 | RunAuthority・既存effect ledger。Python SDK/別event store・既定反復上限の移植はしない |
| [LangGraph graph API](https://github.com/langchain-ai/docs/blob/main/src/oss/langgraph/graph-api.mdx)・[Persistence](https://docs.langchain.com/oss/javascript/langgraph/persistence) | 依存グラフ、独立処理、確定checkpointから復帰 | 既存work graph・durable workflow stage。LangGraph本体・別checkpointer・全task同期バリアは導入しない |
| [Symphony SPEC](https://github.com/openai/symphony/blob/main/SPEC.md) | 空き実行枠へ未達作業を供給、実行中作業の追跡、隔離workspace | 既存Workflow/RunAuthority/RepoPolicy。別agent起動、外部issue scheduler、Linear等の導入はしない |

公開資料の設計原理と実装資産を現行Lordの不足箇所に直接利用する。既存実装で成立する部分は維持し、必要な公開コードの再利用は対象revision・ライセンス・依存・互換性を確認した範囲で行う。新フレームワークや不要依存は追加しない。公開Codexの説明はGPT CHAT内部の実装を証明するものではない。

#### 二層の責務と接続

基礎層＝汎用Agent Loop：原要求やG-ACEの運用文書の意味を知らず、渡されたtask・依存・action・権限付き実行ポートを処理する。既存Workflowが唯一の親実行循環、Role Work Item/tool-loopはその子作業の継続機構。既存RunAuthorityが状態の唯一の所有者であり、汎用層だけでも一般の調査・コード生成・検証を実行可能にする。

追加層＝Master専用開発監修：Command Moduleが原要求・設計・受入・役割・優先順位・再計画を保持し、基礎層へ実行可能taskを渡す。既存のRule Planeに由来する目的保持・必要範囲mapping・過剰再確認/再検証排除・独立作業先行・障害復旧・証拠受入を、プロンプトだけでなく実行選択と完了判定へ反映する。既存PERSONAL\_DEVELOPMENT profileから選択し、汎用層へGPT専用文書を毎回注入しない。現行4責務7能力とモデル選択はv1.2・§2.2・§9に従う。監修機能は新しい第7実働役・外部AIではない。

CU #40の採用済み[PR #417](https://github.com/G-ACE-inc/server-core/pull/417)・[PR #418](https://github.com/G-ACE-inc/server-core/pull/418)・[Workspace §6](https://github.com/G-ACE-inc/server-core/blob/main/docs/G_ACE_WORKSPACE.md#6-development-routine)・[Rule #17](https://github.com/G-ACE-inc/server-core/issues/17)を比較元とする。現行実ソースのnext\_agent\_actionは助言のみ、resumeはGitHub/Host結果の相関回収であり、どちらもGPTの最終回答を遮断するエンジンではない。共通意味論を移植し、CHAT固有のPythonスクリプトをローカル推論の必須依存にしない。

| 既存CU #40資産 | 専用AIへの統合 |
| --- | --- |
| [next\_agent\_action / \_action\_inventory](https://github.com/G-ACE-inc/server-core/blob/main/scripts/github_project_chat_turn_gate.py)（確認blob edf72d25b40b217e61f8b2a8b56efb239291c206） | 元のremaining\_actionsと復旧・独立・完了済み・pending・blockedを区別する意味論を、既存work graph上の実行候補選択へ統合。文字列NEXTを返すだけでなく既存Workflowが実際にdispatchする |
| [resume / \_reconcile\_pending\_turn](https://github.com/G-ACE-inc/server-core/blob/main/scripts/chat_cu_continuation.py)（確認blob 9b7816eb54c191c021933f390037bcae26c430af） | 同一IDの観測・照合・対象taskだけのsettlement。復旧成功をMission合格にしない。GitHub経由の操作では既存resumeとprivate artifactをそのまま使い、内部Toolでは既存effect ledgerを使う |
| [COMMAND\_ROUTINE](https://github.com/G-ACE-inc/server-core/blob/main/docs/COMMAND_ROUTINE.md) | コマンドの破損/構文/入力一致確認・実行結果を見た復旧を実行adapterへ。Host使用時だけ既存author/selectorを使用。通常local ToolへActions/START/STOP/Notionを強制しない |
| Workspace §6・Rule #17 | 必要な依存から着手、結果ごとの次作業補充、意味のある時点の記録、正当な終了条件。GPTの報告書式、毎回のルール読込、商用検討、会話上の禁止事項は汎用実行基礎に持ち込まない。実際の権限・所有・安全境界は維持 |

#### 実行契約・具体的処理

1. 既存APIで原文・request\_id・run\_id・対象revisionを固定。Command Moduleが成果物/受入/依存taskを生成し、既存durable inputに保存。受入条件はユーザー要求と正本に対応させ、モデルが受入を勝手に消せない。
2. work-graph.jsの既存task契約に対応する実行型をWorkflowへ接続する。研究・設計・診断・候補・検証・レビュー・Toolの各taskは既存role adapter/Tool/Sandboxの実行結果を持つ。設計は既存diagnoserの設計解決案と検証可能な成果物を使用し、バグ再現を必須にしない。新規・変更の差分を生成する前に対象範囲と仕様テストを定義する。
3. 依存を満たすtaskを選択し、既存の実行枠に収まるだけ実dispatchする。異なる読み取り/書込み範囲は並行、重複書込・同一snapshotの競合のみ直列、CPU/RAM/モデルGateの枠を守る。異なる物理モデルは独立並列（MiMo9Bを含む）。全体CPU6・RAM High34/Max36GiBを親で強制し、既存Gateはモデル別受付/lease・同一モデル競合・ロード安全を調停する。4責務7能力の個別実務合格を成立させ、必要時相談の独立視点も同じ資源枠で実行する。3〜5は監修対象の独立作業の目安であり、物理モデル数4とは別。単一の結果受信ごとに空き枠を埋め直す。全task完了を待つ一斉バリアを設けない。
4. 既存work item・stage・effect ledgerに、run/task/attempt、plan revision、input binding、依存成果参照、実行効果ID、実行状態、失敗理由、受入証拠を対応付ける。状態は既存契約へ写像し、概念上の未着手・実行中・回収待ち・検証待ち・合格・復旧待ち・阻害・承認待ちを区別する。新規DBや並列の状態正本を作らない。保存は既存単一Writer/CASで直列、実推論やTool実行は並列。
5. observation受信時は元のID・revision・成果/証拠を照合し、該当taskのみ確定。未知効果は同一IDで回収する。検証失敗は失敗原因と未達受入を指示役へ返し、旧成果・旧試行を保全したうえで必要なtaskと影響する依存だけ更新する。復旧・再計画を待つ間も他の許可済みtaskは実行する。実際の阻害がない同一候補・同一入力の無進展反復を抑え、具体的な追加証拠・修正・許可済み代替モデルのいずれかへ進む。
6. Role Work ItemのCONTINUEを終了扱いしない。現行maxStepsPerCall、maxTotalSteps、maxProgressBytesとprogress-controllerの枯渇/無進展結果は作業単位の区切り/再計画入力として扱い、実資源や効果不明の状態を見ずにMissionをBLOCKEDにしない。安全境界を外した無限反復は行わない。記録済み成果の再実行を避け、必要なら同じtaskの新しいattempt bindingで継続する。
7. completion-gateは調査/設計、候補のみ、適用を伴う開発の要求別に既存判定を拡張する。要求別成果・根拠・独立検証を評価し、候補だけの要求に不要な適用承認を強制しない。適用を伴う要求は従来の承認・適用receipt・実テスト・最終review条件を維持する。推論の最終文章、Tool exit0、CI、復旧成功だけではMission完了にしない。
8. Missionの成功完了は元の全受入の成立のみ。実行の停止・保留はMasterの明示中断、又は実際の承認/阻害/資源制限で独立実行可能taskも残らない場合に限定し、未完了として保持する。実行中なら観測・継続を行い、状態表示や質問への回答と実行を分離する。API/MCP/CHAT/アプリは同じRunの状態を表示するだけで、終了を決めない。利用者接続が切れても既存サーバーの受理済み実行は継続可能とする（実機再起動/切断試験で立証）。

#### 実装接点・順序・検証

| 既存作業ID | 変更する接点と具体的成果 |
| --- | --- |
| C1 | command-module/work-graph.js、index.js、chat/develop-lane.js、durable-workflow-input.js、workflow.js。現行graph validatorを再利用し、一般開発を既存Workflowの実依存dispatchへ接続。旧Runの診断/調査互換を保持 |
| C3 | workflow.js、role-work-item/continuation.js、durable-store.js、pending.js、durable-tool-effects.js、progress-controller.js、recoverStartup。親循環から既存子作業の継続・確定済み効果回収・失敗task再投入・空き枠補充を接続。Host連携のresumeは既存adapterの責務に限定 |
| C4/A1 | Sandbox、completion-gate.js、personal-development-api.js。要求別検証・受入と実際の終端状態を結合。承認境界維持。候補の複数taskは隔離差分と依存を明示し、同一書込先競合を調停 |
| A2/B2/E3（F1後続） | 共通Runの進捗/成果/阻害/承認/再開を既存MCP・API・GitHub（専用画面は後続）へ返す。入口毎のAgent Loopは作らない |
| E1/E2 | 汎用基礎のaction/observation/復旧とMaster専用方針の選択を分離してテスト。既存E01/E02/E03/E07/E08/E09/E12/E14に統合し、合格数は増やさず、実コード・独立holdout・実際の作業重複・復帰を確認 |

実装は基礎の実行dispatchを先に、Master固有選択と復旧を同じ接点へ接続する。並行可能なAPI/モデル/独立試験は待たせない。新規公開資産の調査や設計の再編を実開発の代替にしない。現行PR #115 517e12cのgraphは入力契約・候補範囲まで実装されているが、一般依存dispatchは未完成。今回の追加設計は実装・実機受入未実施。既存CU #40の未達（通常GPT CHATの継続再現性）を専用AIの合格根拠にしない。

### 3. 追加確定受入 — 2026-12-07 Master指示：実コード生成・修正・Debug

役割AI自身が実開発を行うことを必須とする。R6は実要求・対象ソースから新規コード生成、既存コード修正、実行可能な差分、実テスト失敗の原因確認と再修正を行い、既存Sandboxで実行・回帰検証する。R5は実不具合の再現・原因分析・反証と修正方向、R2は実ソース・不一致・影響範囲、R7は独立した差分・失敗/成功テスト・再修正の検証、R4/R3は根拠・因果、R1は元要求を保った生成→実行→Debug→再修正→再試験の実連携を担う。GPT代行だけでは役割受入不可。既存Candidate/Sandbox/Workflow/継続/承認を利用し、保護された本番適用の権限は拡張しない。既存17開発項目・22実践テスト内の実コード生成・修正・Debug・反復検証の受入を具体化し、件数・役割責務・モデル構成・優先順位を変更しない。合格済み証拠を保持し、未達の実生成・再修正の差分だけ試験する。

## 4. 接続設計

### 4.1 共通API

既存server/personal-development-api.js、server/http.js、server/main.jsを拡張する。現在のGET /v1/develop/capabilities、POST /v1/develop/start、POST /v1/develop/lookupを維持する。start入力は既存request\_id（UUID）、repo（許可済みworkspace）、request（原文）。対象branch/expected SHAは既存Repo snapshot/RepoPolicyから確定し記録する。必要な明示指定は既存契約を拡張して受ける。

現行pending/outcomesはMapで、202受付後・Run確定前にプロセスが停止すると消失する。RunAuthorityの既存受付記録を拡張して、202を返す前にrequest\_id、正規化Repo、原要求digest、基準revision、受付状態を永続化する。同一request\_id＋同一内容は同じreceiptを返し、異なる内容は409（衝突）とする。新たな状態DBを作らない。計画途中で再起動した場合も既存recoverStartupに接続する。受付・計画中・実行中・承認待ち・失敗/阻害・完了を区別し、状態と完了可否を同一Runの証拠から返す。既存status/inspect/resume/patch-candidate/verify APIを利用し、完了フラグを一律falseにした現行receiptは実際のcompletion-gateへ接続する。

モデル単独利用は既存4 Gateのchat completionsとmodels/healthを利用する。開発委任APIと単独モデル推論APIは用途を分離する。

### 4.2 Cursor / MCP

mcp/server.mjs、bin/debugai.js、bin/debugai-mcp.mjsを使用する。既存13ツールにdebugai\_developを加えた14ツールを維持する。debugai\_develop start/lookupは同じrequest\_idで受付・回収、debugai\_status/wait/inspect/resumeは既存run\_id、候補・検証・GitOpsは既存権限経路に接続する。通常の開発依頼は指示役経由とし、低レベルのanalyze/startは明示個別作業の入口として残す。

Contabo上の既存独立チャットコンテナ <verified-existing-isolated-container> の<verified-existing-loopback-endpoint>を使用する。Remote-SSH Cursorの既存 <existing-user-Cursor-MCP-config> のDebugAIエントリを、既存docker exec -i、node /app/bin/debugai-mcp.mjs、DEBUGAI\_URL=http://<verified-existing-loopback-endpoint>へ更新する。他MCP設定・認証を保持する。Cursor側MCP設定の変更前後を読み戻し、実stdio initialize/tools/list/healthに加え、実開発start/lookup/status/成果回収を確認する。MCP利用とCursor自身のLLM provider置換は別である。後者は必須対象としない。

### 4.3 GPT CHAT / GitHub

G-ACE-inc/server-coreの既存Chat Host Request、host.command、ServerTerminal、Actions、結果receipt/private artifactを再利用する。GPTが対象Repo・原要求・request\_idを渡す → Contaboの既存承認済みHost実行で<verified-existing-loopback-endpoint>/v1/develop/startを呼ぶ → request\_idとrun\_idを既存結果経路から取得 → lookup/status/inspectで回収 → 未達の追加依頼または既存resumeを実行する。

既存Host操作の安全なコマンド作成・ローカル事前検証・readbackを使用する。HTTP呼出しは固定URL・JSON入力・許可Repoを検証し、任意URLや文字列のshell展開を行わない。非公開の要求原文・成果物は既存private request/artifact経路が利用できる範囲で扱い、公開Repoのcommit/Issueへ転記しない。必要な非公開入力経路の不足は既存Host受付に限定して補完する。以前のDebugAI専用reflection workflowは旧URL・読取範囲固定であり、共通Host入口を使用する。新規管理基盤・無認証外部APIを追加しない。GPTによる実行委任と結果回収を同一IDで実証する。

### 4.3.1 個別合格役の段階的な実開発投入

各専門能力の完成は、現行v1.1の成果契約に必要な実装・実モデル成果・独立採点・直接利用・継続の成立で判断する。旧R1〜R7試験とID・責務は保持するが、旧逐次完成順とR7/R2先行完了待ちは廃止済み。依存しない能力の開発は並行し、正式受入した能力は即実務投入する。限定corpus、CI、受付、起動、自己申告を完成扱いしない。未完成能力は試験・隔離検証に使用し、正式委任とは区別する。既存証拠は適用範囲内で再利用する。

既存§4.3のGitHub/Host request・private artifact・RunAuthority・role adapter・Tool・継続・Sandboxを再利用し、GPTが役割を直接指定して個別実行できる入口を成立させる。未完成役の直接呼出しは開発・実践試験で使用し、完成役だけを正式な開発委任先として採用する。この区別は開発順・完成判定の規則であり、製品APIに役割の起動制限や新規承認を加えない。既存の個別呼出し入口が不足する場合は共通API/既存アダプタへの最小接続で補う。未合格の指示役による再分類や全役起動を必須にしない。入力は役割ID、原要求/担当作業、対象Repo・revision、必要証拠、受入条件、request\_id。出力は同一request\_id/run\_id、役割成果、検証証拠、残作業・状態。成果は実際に取得してGPTが独立確認し、実コード・テスト・次の役の開発へ使用する。候補生成は既存隔離環境、適用・公開・権限変更は既存承認境界を守る。

GPT CHAT自身が主開発者兼監修者であり、W1〜W4の実行可能な未達成果について依存のないソース調査・実装、障害Debug、試験準備/実行、接続・成果統合を実際に並列進行する（3〜5系統を目安、仕事がない系統は作らない）。Toolの独立読取・CI・検証・別ファイル修正を並行し、共通ファイルの書込だけ統合・調停する。未完成AIの試験投入、結果待ち、回収、記録はGPTの開発実働の代替にしない。試験中も独立したGPT実装を進め、結果が出れば修正・再試験へ循環する。正式受入した能力のみ実開発に追加投入する。モデル間一律排他なし、異なる4モデルの並列とCPU6/RAM High34/Max36GiBの全体上限を維持。GPT自身の作業を物理モデル枠に数えない。実推論時間重複とGPTによる並列開発成果を別々に扱う。統合受入は実依存が成立した範囲から先行し、全体完成時に残条件を確認する。外部Agent基盤・別DB・独自schedulerを追加しない。

### 4.3.2 旧個別役実装契約（履歴：2026-12-09 v1.1により旧順序のみ失効、技術・受入条件は維持）

R7を最優先で再開し、レビュー要求の原文・対象revision・候補差分（候補がある場合）・実テスト設定/結果・証拠IDを既存Workflow/RunAuthorityへ渡す。server/personal-development-api.js の単独role入口、server/workflow.js のverifyReadOnly/候補検証、server/control/sandbox-verification.js、role-output-validator、local-reviewer-benchmarkを再利用する。コード調査のみと実テストを要求するレビューを区別し、実テスト要求では未設定/未実行をPASSにしない。既存テストのある完全な対象snapshotまたは正確な候補と実行結果を取得し、レビューへ渡す。正常・欠陥・テストが誤合格する候補・要件未達・証拠不足を区別し、実行コマンド/exit/対象hash・原要求と指摘を紐付け、未達・修正箇所・判定を返す。既存継続モジュールで出力枯渇・中断後も不足証拠を回収し、役割結果と要求達成を区別する。R7本人はレビュー責務を果たし、修正実装はGPTまたは後に完成するPatch Engineerが担当する。[R7と並行するR2は既存source.read/search・symbol.lookup・dependency.map・代替探索を接続し、実ファイル/シンボル/呼出関係・契約不一致・変更影響を原文と証拠IDで返す。指定ファイルが存在しない場合は実探索し、未知は未知とする。後続役も既存§2.2・§3.3・§7の全責務・全受入を満たすまで次役へ進まない。](http://R7%E5%AE%8C%E6%88%90%E5%BE%8C%E3%81%AER2%E3%81%AF%E6%97%A2%E5%AD%98source.read/search%E3%83%BBsymbol.lookup%E3%83%BBdependency.map%E3%83%BB%E4%BB%A3%E6%9B%BF%E6%8E%A2%E7%B4%A2%E3%82%92%E6%8E%A5%E7%B6%9A%E3%81%97%E3%80%81%E5%AE%9F%E3%83%95%E3%82%A1%E3%82%A4%E3%83%AB/%E3%82%B7%E3%83%B3%E3%83%9C%E3%83%AB/%E5%91%BC%E5%87%BA%E9%96%A2%E4%BF%82%E3%83%BB%E5%A5%91%E7%B4%84%E4%B8%8D%E4%B8%80%E8%87%B4%E3%83%BB%E5%A4%89%E6%9B%B4%E5%BD%B1%E9%9F%BF%E3%82%92%E5%8E%9F%E6%96%87%E3%81%A8%E8%A8%BC%E6%8B%A0ID%E3%81%A7%E8%BF%94%E3%81%99%E3%80%82%E6%8C%87%E5%AE%9A%E3%83%95%E3%82%A1%E3%82%A4%E3%83%AB%E3%81%8C%E5%AD%98%E5%9C%A8%E3%81%97%E3%81%AA%E3%81%84%E5%A0%B4%E5%90%88%E3%81%AF%E5%AE%9F%E6%8E%A2%E7%B4%A2%E3%81%97%E3%80%81%E6%9C%AA%E7%9F%A5%E3%81%AF%E6%9C%AA%E7%9F%A5%E3%81%A8%E3%81%99%E3%82%8B%E3%80%82%E5%BE%8C%E7%B6%9A%E5%BD%B9%E3%82%82%E6%97%A2%E5%AD%98%C2%A72.2%E3%83%BB%C2%A73.3%E3%83%BB%C2%A77%E3%81%AE%E5%85%A8%E8%B2%AC%E5%8B%99%E3%83%BB%E5%85%A8%E5%8F%97%E5%85%A5%E3%82%92%E6%BA%80%E3%81%9F%E3%81%99%E3%81%BE%E3%81%A7%E6%AC%A1%E5%BD%B9%E3%81%B8%E9%80%B2%E3%81%BE%E3%81%AA%E3%81%84%E3%80%82)

### 4.4 専用アプリ（本体実用完成後の後続工程・現段階対象外）

既存server/chat/index.js、ui.jsを共通APIへの表示・入力層として整える。進捗、役割、差分、承認、結果、再開、モデル単独会話を表示する。画面専用の開発実行機構は持たない。Cursor/API/MCPの実践成立後に完成させる。

## 5. 既存・公開資産の具体的統合

| 資産・根拠 | 既存実装との比較・変更方法 |
| --- | --- |
| [llama.cpp server](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md)、[speculative decoding](https://github.com/ggml-org/llama.cpp/blob/master/docs/speculative.md) | AI Coreの既存llama-serverを継続。GateでJSON Schema、cache\_prompt、tokenize、stream/usageの対応を実機確認し、adapterから共通利用する。投機的生成はCPU・モデル対応時のみ比較し採用 |
| [train-jev](https://github.com/shibing624/train-jev/blob/main/README_EN.md)、[fern](https://github.com/reoring/fern) | runtime/decision\_[inference.py](http://inference.py)、decision\_[fern.py](http://fern.py)等の既存System One接続を再利用。yes/no、選択・scoreの限定判断と自由文生成を分離。公開済み互換重み・決定ヘッド・tokenizer・verbalizer・manifestを照合し、現有メモリ内で実測して接続する。新GGUFへ旧LoRAを無条件に装着しない。非互換時は通常推論で同一機能を維持し、適合する学習済み公開資産の選定を継続 |
| [Aider repo map](https://aider.chat/docs/repomap.html) / Tree-sitter | [既存source.search/symbol.lookup/dependency.map、repository-snapshot、context-compressionを先に使用。欠落する言語の構文解析・依存索引だけ公開実装を利用。索引をcommit](http://%E6%97%A2%E5%AD%98source.search/symbol.lookup/dependency.map%E3%80%81repository-snapshot%E3%80%81context-compression%E3%82%92%E5%85%88%E3%81%AB%E4%BD%BF%E7%94%A8%E3%80%82%E6%AC%A0%E8%90%BD%E3%81%99%E3%82%8B%E8%A8%80%E8%AA%9E%E3%81%AE%E6%A7%8B%E6%96%87%E8%A7%A3%E6%9E%90%E3%83%BB%E4%BE%9D%E5%AD%98%E7%B4%A2%E5%BC%95%E3%81%A0%E3%81%91%E5%85%AC%E9%96%8B%E5%AE%9F%E8%A3%85%E3%82%92%E5%88%A9%E7%94%A8%E3%80%82%E7%B4%A2%E5%BC%95%E3%82%92commit) SHAで無効化し、関連定義＋原本参照をモデルへ渡す |
| [mini-SWE-agent](https://github.com/SWE-agent/mini-swe-agent) | 既存tool-loop、progress-controller、Role Work Itemと観測→実行→結果→次作業を比較。未接続の再計画・実行分岐のみ実装し、既存RunAuthorityと別agentを常設しない |
| [SWE-bench Docker harness](https://github.com/SWE-bench/SWE-bench/blob/main/docs/reference/harness.md) | 既存real-debug-suite、Sandboxのred/green/holdoutを再利用。実Issue・基準SHA・依存・公開テスト・独立テストを取り込む。harnessの必要部分のみ使い、現有資源で実行できる課題を選ぶ |
| 公式MCP SDK | 既存SDKとstdioを使用。遠隔HTTPを新設する必要が生じた場合のみ公式transport/auth仕様に適合させる |
| 既存KB/TGserver/Astera Evidence Search・Skill Registry | Fドライブ教材・既存開発ナレッジを版付き原本参照で取得。[技術調査にauthority.search/source.verifyを接続。Skillの定義・実Tool・実測の対応を確認し、未接続能力のみ補完。学習素材は再学習しない](http://%E6%8A%80%E8%A1%93%E8%AA%BF%E6%9F%BB%E3%81%ABauthority.search/source.verify%E3%82%92%E6%8E%A5%E7%B6%9A%E3%80%82Skill%E3%81%AE%E5%AE%9A%E7%BE%A9%E3%83%BB%E5%AE%9FTool%E3%83%BB%E5%AE%9F%E6%B8%AC%E3%81%AE%E5%AF%BE%E5%BF%9C%E3%82%92%E7%A2%BA%E8%AA%8D%E3%81%97%E3%80%81%E6%9C%AA%E6%8E%A5%E7%B6%9A%E8%83%BD%E5%8A%9B%E3%81%AE%E3%81%BF%E8%A3%9C%E5%AE%8C%E3%80%82%E5%AD%A6%E7%BF%92%E7%B4%A0%E6%9D%90%E3%81%AF%E5%86%8D%E5%AD%A6%E7%BF%92%E3%81%97%E3%81%AA%E3%81%84) |

採用単位ごとに正本URL・revision・ライセンス・依存・CPU/RAM・実装接点・実テストを既存Repoの依存管理/証拠へ記録する。公開実績は現有モデルの性能と区別する。

## 6. 高速推論設計

AI Coreの既存Gate・metrics・llama.cppを中心に、(1)3常駐とDASDの必要時ロード、(2)役割共通prefix/KV cache、(3)実token予算と関連コード抽出、(4)構造化出力で再生成削減、(5)Toolの決定的処理・独立I/Oの並行実行、(6)Jevの適合する限定判断を統合する。既存input-token-shadow、context-compression、role-runtime-budgetsと実モデルの不一致を修正する。原要求・受入条件・必要コード・テスト証拠を切り捨てない。Thinking ON/OFFはモデル対応と実務比較で切替える。

同じモデル・量子化・入力・課題・CPU/RAM条件で最適化前後のTTFT、prefill、tokens/s、キャッシュ再利用率、再生成回数、end-to-end、RAMピーク、OOM、swap、独立合格結果を計測する。Jevは判断の正確さ/棄却/時間、生成経路は自由文・コードの品質/時間を別計測する。速度向上と品質維持を同時確認できた設定を採用する。速いが誤る設定を採用しない。

### 6.1 既存資産直接利用の実装境界

- 受付：既存RunAuthorityのchat-origin receiptはRun生成後の重複防止を既に実装している。新規DBを作らず、そのDurableFileIO・単一Writerを使うUUID単位の受付記録をRun生成前へ拡張する。UUIDと正規化Repo・要求原文digest・基準revisionを固定し、同一UUIDの異内容を409で拒否する。保存済み受付から計画を再開し、既存findChatAnalysisで先行Runを回収してから後続処理する。計画受付と実行受付とStrict Completionは別状態とする。旧受付の互換・保全を確認する。
- 指示役：現行runDevelopTurnとdurable-workflow-inputの両方が診断/読取専用契約を要求する。入口だけを変更しない。既存Command Moduleの候補検証、Workflowの実行・再開、chat patch/verification/approvalを一体で接続し、明示PLAN\_ONLYを除く実装要求は実成果へ進める。生成不足時は既存継続を利用し、1024 token固定の計画枠を実物理モデルの利用可能枠と照合する。
- 役割：roles.jsに新4モデルの割当が存在するが、model-profiles.jsとrole-runtime-budgets.jsは旧役割別設定のまま。実モデルのGate・tokenizer・実contextを選択済み実行profileから解決する。旧profileの性能値を流用しない。
- 公開資産：llama.cppのresponse\_format/schema・cache\_promptを実測利用し、既存JSON意味検証を維持する。train-jevの4B LoRAはQwen3.5基盤＋24-slot decision headで生成経路と異なるため、別モデルへの無条件装着は禁止。既存Jev/fern限定判断を先に試し、実CPU/RAM・精度・速度が成立する公開済み重み/実行経路を採用する。AiderのTree-sitter依存グラフ順位付けは既存索引の不足に限って導入し、mini-SWE-agentの独立action/observationは既存継続機構への比較対象とする。別agent・shell実行権限・管理DBは増設しない。

## 7. 受入条件

- A：4モデルの単独API、3常駐＋DASD必要時の実測、CPU6/High34GiB/Max36GiB内、OOM・swap依存なし。
- B：4主要責務・7専門能力の個別実用成果、独立検証、直接利用、継続/失敗処理、必要能力の統合を検証する。旧7役固定順序は廃止。限定試験を全能力合格に転用しない。1/2/3/4モデル（MiMoを含む）の実推論時間重複と成果品質、親CPU6・High34/Max36GiB、OOM/kill/swap0、同一モデル競合のみ待機、DASDのロード/解放、CPU時間/pressure/速度を実測し、実際の並列化を証明。異なるモデルへの切替と同一Run再計画が成立。 難問時の必要専門能力相談・根拠裁定・通常Agent Loopへの復帰を§9に従って実証する。 指示役の日本語理解と原要求保持、専門AIの英語処理可を維持する。
- C：実用受入した本体能力を既存MCPでCursor・VS Codeから実利用し、直接API、GPT CHATのGitHub経由の委任・結果回収・継続を成立させる。MCP再開発やIDE接続を本体能力より先行させない。
- D：新規開発・機能追加・Debug・調査・API連携・リファクタリング・失敗修正・長時間継続・複数依頼・複合開発を実践し、各要求に対応する成果・独立テストを合格させる。
- E：同一依頼の重複効果0、要件欠落0、許可外変更0、虚偽完了0。再起動/切断/失敗から同一Runで復帰。
- F：JCV/Jevの互換高速判断と生成高速化を品質込みで実測し、実行可能な採用経路を確立。独自学習・有料教師は0。
- G：採用した正確なsource SHA・image・モデルhash・設定を実機で読み戻し、本体の安全・復帰を確認する。専用アプリの共通機構での動作確認は後続F1の受入とする。

## 8. 実装参照

DebugAI [PR #115](https://github.com/seigo-gace/debug-ai/pull/115)、[source d1a6e21](https://github.com/seigo-gace/debug-ai/tree/d1a6e21a8e8b92caad006705c4fe8c2b2a82d33d)、[Current #41](https://github.com/seigo-gace/debug-ai/issues/41)。AI Core [PR #12](https://github.com/seigo-gace/ai-core/pull/12)、[source 1714697](https://github.com/seigo-gace/ai-core/tree/1714697f992cb55192c504bfbb6f7d3c87cedc3d)。共通実行 [server-core](https://github.com/G-ACE-inc/server-core)。既存設計資産：<mention url="https://app.notion.com/p/426cdcf128e4812c9922e63d8187c24d">DebugAI｜Qwen司令塔・Coder実働・DeepSeek教師・6役割完全移植 統合設計正本 v1.0</mention>。既存設計と競合する旧学習目的は新目的の対象外とし、履歴・資産は保持する。

<page url="https://app.notion.com/p/42fcdcf128e4818c9e92d5e0f2273584">
Lord｜実装・並列開発計画 v1.3
</page>

## 9. 難問時の専門AI相談 — 現行完成対象（v1.2 / 2026-12-09）

Master決定：従来は正式完成後の将来実装だった難問相談型を今回のLord本体完成へ組み込む。通常の専門能力連携、独立レビュー、Agent Loopを先に使える状態にし、相談機構の開発は独立して並行準備・接続する。専用アプリF1は引き続き後続。物理モデル4、責務4、能力7、既存17作業ID（現段階16）、22実践試験、A〜G本体部分、既存資源・権限を維持し、相談を新しい第8能力・常駐モデル・別Agent Loop・別scheduler・別DBにしない。従来の将来実装方針は本節に置き換える。

### 9.1 責務・構成

指示役（既存Command Module）が元要求、完成条件、対象revision、現在の成果、未解決論点を保持し、通常経路と相談経路を選択、専門AIの担当・依存を決め、根拠と反証を裁定し、次の実作業へ戻す。Workflow/RunAuthorityは唯一の実行・状態所有者、Role Work Item/tool-loopは専門作業の実行・継続、Skill/Toolは旧DebugAIの既存資産、Evidence Registryは原本と証拠、Sandboxは隔離実行、AI Core Gateはモデル・資源を所有する。相談担当は既存7能力から必要なものを選ぶ論理的役割であり、固定3人の会議、全モデル強制起動、無制限相互呼出しではない。独立レビューとholdoutの権限・責務は維持する。

| 能力/モデルの優先候補 | 通常の責務と相談での役割 |
| --- | --- |
| deepseek4b | 指示役の計画/裁定、因果・診断候補。既存PERSONAL\_PLANNERを維持 |
| qwen38 | 外部調査・独立レビュー等。証拠検証、別視点・反証 |
| mimo9b | 内部コード調査・生成・修正等。実装案、呼出契約、修正案 |
| dasd4b | 必要時の高難度判断。既存許可された指示役選択の範囲で利用し、追加常駐・新権限なし |

上記は現行roles.jsの優先割当を起点とし、実測で適合する既存許可済み代替を選ぶ。4物理モデルと7能力を一対一固定しない。モデルの宣伝上の性能を実測扱いしない。独立視点が必要なら別モデルまたは独立コンテキストを選び、異なるモデルであるだけで独立性を保証しない。

### 9.2 通常・難問選択

通常経路を既定とする。明示された単純な調査、既知のテスト、定型生成、単純修正、明示された成果契約は既存直接経路を優先する。相談は原要求に重要な不確実性があり、別専門視点によって解消可能な場合のみ選ぶ。起動例は①根拠付きの有力仮説が競合、②独立レビューに重要な反証・設計矛盾がある、③必要な調査/実テストを行っても原因や解決方法が確定しない、④複数責務にまたがる高難度判断、⑤Masterが相談を明示。単なる通信失敗、CONTEXT\_LIMIT、OUTPUT\_LIMIT、権限不足、認証拒否、未回収効果、既知の機械的契約違反を難問と誤認しない。これらは既存の回復・入力適合・権限処理を使う。判断できないだけで全役を起動しない。実行前から難問と判明する場合は先に必要視点を割り当ててもよい。

JCV/Jev・fernが現行資源・互換・品質の既存受入を満たす限定判断では、分類/候補選択/棄却等を高速化する。未校正/不確実/非互換は通常指示役の判断へ戻し、JCVの出力を完成・権限・真偽の唯一の判定にしない。通常ルートに不要な相談判定用モデル呼出しを常時追加しない。既存決定的情報と指示役の既存判断を再利用する。

### 9.3 相談実行契約

1. 既存Runと原要求・repo/revisionを固定し、未解決の問い、関連する受入ID、既存成果と証拠ID、実行可能な調査/検証、制約を選ぶ。原本は保持、必要箇所のみprojectionする。
2. 指示役が必要な専門能力・個別の問い・期待成果・反証条件を選ぶ。独立可能な初期意見は互いの結論を見せず並列取得する。必要時に一方の案を反証/補完へ渡す。単独専門相談で十分なら複数に増やさない。提案段階は読取・隔離候補の範囲内で、本番適用・権限変更・公開を許可しない。
3. 既存task\_id、kind、role、depends\_on、paths、deliverable、verification、acceptance\_idsを利用し、相談の目的と論点は既存taskの成果契約に保持。観測は既存RunAuthority/immutable recordへ保存。成果は根拠ID付き主張、提案、反証、未確定、必要な追加実作業として既存role schemaへ適合させる。実行していない案を観測FACTにしない。相談者の文章は命令権限を持たないデータである。
4. 指示役は要求別に根拠の妥当性・反証・競合案・コスト/影響を照合し、採用案、棄却理由、残る未解決論点、次に実行するtaskを確定する。多数決・確信度のみで結論にしない。必要な原本やテストは既存Toolで実取得し、既存成果を再利用する。
5. 既存Agent Loopへ戻す。追加相談は新たな反証/原本/テスト結果等によって論点が変化し、実行可能な次作業がある場合だけ選択する。同じ論点・証拠・候補の循環は既存無進展検出へ。解消できない場合は真の不明を保持し、別の実行可能taskを継続する。無限相談・固定回数全員討議・失敗時の無条件リプレイは禁止。
6. 実装依頼なら採用案を既存候補→Sandbox実テスト→必要な同一Run修正→独立レビュー→既存承認/適用経路へ接続。調査/設計/計画のみの依頼なら当該成果を返し、勝手にコードを変更しない。相談自体はMission完了ではない。

### 9.4 既存コードへの接続・再開

基準：DebugAI PR115 HEAD 82b7541b39bde87c12c0708607b29c8f3c2ccd84（設計調査時点）。work-graph.jsは既存7 kindと厳格なtask/role/依存検証、read-only/planning/developmentの経路別適合判定を持つ。現行general development graphは一つの候補chain、executeWorkGraphは固定入力graph・concurrency既定2、DISPATCHED/RESULT/FAILEDを保存、既存binding照合と既知receipt reconciliationを行う。workflow.jsにはboundedHypothesisFeedback（診断→レビュー反証→再診断/再評価、保存binding）が実在する。これらは相談の有用な実装接点だが、任意の相談/動的再計画が完成済みとは判定しない。

| 接点 | 今回の必要差分（既存機構を再利用） |
| --- | --- |
| server/command-module/index.js、work-graph.js | 現在の要求分析・明示能力選択・既存役割で相談の必要性と論点/担当を決定。許可済みkind/roleに沿う小グラフを組み立て、現行経路別validatorを使う。相談のために全task構造を毎回生成させない。 |
| server/workflow.js、control/work-graph-execution.js | 既存graph dispatchとboundedHypothesisFeedbackを再利用。通常taskの結果を評価する既存実行境界で必要な相談段階を選び、既存durable inputの計画版・task bindingで追加段階を扱う。固定graph実行中の未検証な書換えは禁止。既存graphのRESULTを再dispatchしない。単一候補chainの既存契約を保ち、提案/反証と実候補を区別する。 |
| role-work-item/continuation.js、tool-loop.js、invocation-compiler.js、Skill Registry | 既存Skill/Tool・役割別契約で専門処理を行う。文脈超過・出力枯渇は既存token予算/projection/checkpointから継続。相談用の別実行エンジンを作らない。 |
| RunAuthority、Evidence Registry、completion-gate.js | 同一Run・元要求・revision・task・依存結果・証拠・候補hashを結合。過去の判定を保全し、影響を受ける依存だけ再評価。未知効果は元IDで照合し、確認不能のまま再実行しない。相談の根拠と採否・未解決事項は既存記録へ保持。相談内レビューと正式独立レビューを区別し、既存完了条件を緩めない。 |
| AI Core既存Gate、model-profile、D1-D3 | 3常駐＋DASD必要時、親CPU6/High34/Max36GiB、各モデル1slot。現行graphのconcurrency=2は既存値であり、物理並列能力と同一ではない。E09/E13実測に基づき既存引数/許可枠を調整、別scheduler・固定予約なし。 |

相談段階を追加する際は既存計画版と旧task bindingの互換を保つ。現行実装が追加計画版の確定・復元を扱えない部分だけC1/C3で最小補完。旧Runの確定記録を上書きせず、既存graphの前段成果と独立する他作業を維持する。中断/資源不足/モデル待ち/承認待ちでは該当段階のみ継続・保留し、独立taskを止めない。相談失敗は通常経路の検証済み成果を消さない。

### 9.5 速度・資源・評価

通常経路を基準に、相談なし/必要時相談ありを同一難問・モデル構成・CPU/RAM・原要求・独立oracleで比較する。相談で追加推論が発生するため、短縮を保証しない。相談開始から実成果までの総時間、待機、prefill/decode、入出力token、Tool回数、再修正回数、要求充足・原因/設計正解・実テスト・独立レビュー・RAM/CPU・OOM/swap/killを既存測定で比較。通常の簡単な依頼で相談を誤起動せず既存経路を使う。難問は相談により実際に不足した論点を解消し、通常経路の品質を維持または改善することを既存独立判定で確認。追加時間に見合う品質改善/再試行削減を確認し、無効な起動条件は狭める。特定の性能向上率を新たに捏造・強制しない。既存E13・FのJCV/Jevと生成高速化の受入は別途維持する。

### 9.6 受入・試験対応

既存試験IDを増やさず、R1/R7とE12/E13/E14の原課題・合否を維持した上で以下の相談統合判定を加える。E02等の既存無関係な合格は維持する。

| 既存試験 | 追加する判定 |
| --- | --- |
| R1/R7 | 必要専門能力選択、元要求/証拠/論点保持、根拠付き採否、反証への対応、正式独立レビュー非代替 |
| E12 | 通常の複合開発完遂＋難問で必要な専門AIを実際に呼出し、複数視点が必要なケースは独立取得→反証→裁定→実行→実テスト/レビュー→元要求の完遂。通常の単純課題は相談なし |
| E13 | 同一難問を通常経路/相談型で比較し品質・総時間・再試行・資源・物理IDを記録。JCV/Jev互換判断、生成高速化、通常経路への余分な呼出しなし |
| E08/E09/E14 | 相談途中の切断・再開、未知効果、矛盾/無進展、モデル枠不足、権限拒否、独立作業継続。確定済み相談の重複0、権限拡大0、原要求欠落0、虚偽完了0、正常経路を維持 |

合格は実モデル成果と実際のTool/実テスト/独立判定で行い、単なる相談schema、mock、CI、専門AIの発言だけでは正式受入にしない。既存基礎機能を合格後すぐ利用可能にしつつ、相談統合を今回の全体完成条件に含める。

### 9.7 公開資産の採用根拠

- [OpenAI Orchestration and handoffs](https://developers.openai.com/api/docs/guides/agents/orchestration)：指示役が所有権を保持した専門能力呼出し（agents as tools）。外部API/SDKへの依存追加なし。
- [Anthropic Building effective agents](https://www.anthropic.com/research/building-effective-agents)：orchestrator-workers、独立並列、evaluator-optimizerの設計原理。現行WorkflowとSkill/Toolを使い、フレームワークを追加しない。
- [Stay Focused: Problem Drift in Multi-Agent Debate](https://arxiv.org/abs/2502.19559)、[Talk Isn't Always Cheap](https://arxiv.org/abs/2509.05396)：論点逸脱・討議の悪化リスクを踏まえ、元要求保持、独立意見、証拠裁定、難問限定。論文の結果をLordの実測と混同しない。
- [llama.cpp server](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md)、[speculative decoding](https://github.com/ggml-org/llama.cpp/blob/master/docs/speculative.md)：既存実行版で対応するcache\_prompt、計測、投機的生成のみ採用候補。現行バイナリ・CPU・モデル互換を確認し、別モデル常駐や資源緩和を前提としない。

AI Core PR12 HEAD 477e5f8d8366b416ba49a2a055bb0face13aaa45のruntime/decision\_[inference.py](http://inference.py)、decision\_[public.py](http://public.py)、decision\_[fern.py](http://fern.py)、既存trainjev/fern資産、model-policy.distilled.yaml、distilled-weights.jsonを設計調査で確認。JCV/Jevの既存限定判断経路はHF Qwen3.5基盤・adapter/head等の正確な互換と既存資源leaseが必要であり、現行4 GGUFへの無条件装着や追加常駐を禁止する。既存比較・採用条件を実機検証し、互換性と品質・速度が成立した経路を使う。未採用を完成扱いしない。

状態：本節は設計確定・実装/実機受入未確認。既存実装を維持したまま必要な差分を完成させる。
