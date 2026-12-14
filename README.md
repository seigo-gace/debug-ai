# Lord

**Master確定・2026-12-13 16:12 JST 利用経路と優先順位の改訂**：Lord専用アプリ（旧F1）は延期ではなく設計・実装・受入対象から廃止する。旧F1 ID・履歴は追跡用のみ、現行16作業IDを維持し新IDを作らない。最優先は本体4責務/7能力の実用完成とGPT CHAT→GitHub→既存ServerTerminal→Lordの実利用・同一Run成果回収。Cursorは既存認可済み接続経路を再利用して利用可能にする。Codexからの利用も追加するが本体実利用成立後の最終統合工程とし、汎用MCPとしての実利用・資格確認は最後に行う。既存MCP/API/CLI/通信機構・互換性は保全し、必要な既存接続利用を妨げない。新規専用UI/アプリ、独立VS Code入口等は要求しない。他製品のUI開発能力は維持する。E10/C/A2/E3の接続受入は上記順序へ変更し、MCP/Codex未完を本体実用化の先行条件にしない。原22試験の識別子と他の受入条件・安全認可・資源・既存成果は維持。競合する旧記述は履歴であり本決定が優先。

**Master専用・開発特化AIオーケストレーター**

Lordは、開発要求を理解し、必要な専門能力を選択して、調査・企画設計・開発計画・コード生成・Debug・独立レビューを実行し、要求された実成果を返すAIシステムです。個別能力の直接利用と複合開発の双方を既存の共通実行機構で提供することを目的とします。

> 開発中 / Production acceptance pending. このREADMEは製品の目的と利用契約を説明するものであり、全機能の実用完成や正式配備を宣言するものではありません。

## 現行の正本

| 文書 | 責務 |
|---|---|
| [製品設計 v1.3](docs/LORD_DESIGN_V1_3.md) | 正式目的・機能・AI構造・安全・完成条件 |
| [開発計画 v1.3](docs/LORD_DEVELOPMENT_PLAN_V1_3.md) | 現行16開発ID（旧F1廃止）・原22試験・A〜G |
| [統合完成マッピング](docs/LORD_COMPLETION_MAPPING_V1_3.md) | 全機能・制御・Skill・Tool・Source・依存・試験・残作業の対応 |
| [Current #41](https://github.com/seigo-gace/debug-ai/issues/41) | 唯一の最新実装状態・実行原本・正式受入・現行命令 |
| [PR #115](https://github.com/seigo-gace/debug-ai/pull/115) | 現行開発ブランチ・Source・CI |
| [開発API契約](docs/PERSONAL_DEVELOPMENT_API.md) | 共通API・CLI・MCP接続 |
| [旧DebugAI README（原文アーカイブ）](README_DEBUGAI_ARCHIVE.md) | 歴史資料・既存資産の参照。現行仕様ではない |

Notion正本：[統合設計 v1.3](https://app.notion.com/p/42fcdcf128e4812eb168e2027b2a90f2) / [並列開発計画 v1.3](https://app.notion.com/p/42fcdcf128e4818c9e92d5e0f2273584)。

## 4主要責務・7専門能力

| 主要責務 | 専門能力 | 成果 |
|---|---|---|
| 司令塔・設計計画 | 企画設計 | 要求・構成・責務・契約・再利用・依存・例外・検証 |
| 司令塔・設計計画 | 開発計画 | 要求対応・作業・依存・並列・資源・工期・検証・再計画 |
| 調査 | 内部調査 | 実Source・symbol・caller/callee・依存・影響・原文根拠 |
| 調査 | 外部調査 | 一次資料・版・条件・比較・適合・互換・ライセンス |
| 開発 | コード生成 | 新規・追加・変更の実候補、機能・回帰・独立検証 |
| 開発 | Debug・修正 | 実再現・仮説・反証・原因・必要修正・red/green・holdout |
| 独立レビュー | 独立意味評価 | 原要求・実差分・試験・真正根拠に基づく判定 |

調査・設計・計画・診断・レビューのみの依頼は、それぞれの成果を返します。不要な変更や全専門役の固定通過は行いません。変更候補と適用済み成果は別です。

## アーキテクチャ

```text
API / CLI / MCP / GPT・GitHub Host
             |
  原要求 / UUID / Repo / revision / 認可
             |
  Command Module: 意味理解・専門能力・計画・裁定
             |
  Work Graph: ID / 依存 / 型 / 実行範囲
             |
  Workflow / 親Agent Loop / RunAuthority
             |
  Role Work Item / 子Agent Loop
  Prompt Work / Skill / Tool / Context / Evidence
             |
  実成果 / Sandbox / 独立レビュー
             |
  要求別受入 / 納品 / 必要承認・適用・再試験
             |
  未達なら既存Runの修正・継続・再計画
```

AIの知識・柔軟な判断・発見・推論・設計・計画・生成・実行選択・診断・反証・評価・自己修正を最大限活用します。既存プログラムは原文・識別子・hash・実観測・型・権限・決定的検証・実行・永続化を支え、AIの能力を意味判断だけに制限しません。難問相談は必要時のみ行い、裁定後は通常のWork Graphに復帰します。全体と個別のWork、Agent Loop、物理推論資源、外部開発実行基盤は別責務です。

## 物理モデル（正式設計上の構成）

| ID | モデル | 優先責務 |
|---|---|---|
| deepseek4b | DeepSeek-V4-Pro-Qwen3.5-4B | 指示役・因果探索・診断 |
| qwen38 | Qwen3.8-4B-Distill | 外部調査・独立レビュー |
| mimo9b | MiMo-V2.6-Distill-Qwen-9B | 内部調査・コード生成 |
| dasd4b | DASD-4B | 高難度指示役判断（必要時） |

3常駐＋DASD必要時。親CPU6コア、MemoryHigh 34GiB、MemoryMax 36GiB、各モデル1slot、4B最大2並列、9B排他。実モデルidentity・weight・Runtimeの一致は実機readbackで確認します。新規学習・蒸留・有料教師・追加モデルは本体対象外です。既存Jev/fern・cache・Thinking・生成高速化は互換性と独立品質を維持した実測で採用します。

## 利用入口

現行の内部互換名は `debugai`、`debugai-mcp`、`debugai_*`、既存role ID、API route、schema、Run IDのままです。リポジトリ名も互換性のため `seigo-gace/debug-ai` を保持します。

| 入口 | 契約 |
|---|---|
| API | GET `/v1/develop/capabilities`、POST `/v1/develop/start`、POST `/v1/develop/lookup` |
| CLI | `bin/debugai.js`、既存status/inspect/resume/verify |
| MCP | 既存adapter/14 Toolを保全。汎用MCP実利用の最終資格確認は本体実利用成立後の最後 |
| Cursor | 既存認可済み接続経路を再利用。新規独立入口は不要 |
| Codex | 本体実利用成立後の最終統合工程で既存接続を利用 |
| GPT CHAT/GitHub | 最優先：既存ServerTerminal/Host Request・private Artifact・同一ID回収 |


startはUUID、対象Repo、原要求、任意roleを受け付け、同じ入力でlookupします。PLANNING、PLAN_ONLY、PLANNING_FAILED_OR_UNCERTAIN、候補観測、正式完成を混同しません。未知応答を別UUIDで再送しません。既存適用承認、Repo/scope・revision制約、非公開接続を保持します。PERSONAL_DEVELOPMENTの有効化・Runtime反映・実入口は既存認可と実機証拠が必要です。具体的なAPI/MCP設定は[既存契約](docs/PERSONAL_DEVELOPMENT_API.md)を参照してください。

## 開発・検証

既存Node環境と依存を使用します（package.jsonのNode 24.20.0）。Source/CI検証は既存 `npm run verify` / `npm run verify:core` を使用し、実モデル、実候補、独立holdout、実Runtime、実入口の検証を別に扱います。承認前に本番や保護設定を変更しません。

正式完成は4/4主要責務、7/7専門能力、本体16/16、原22/22、A〜G本体、難問相談、既存高速化、指定経路の段階別受入、正式採用・Runtime反映・readback・安全復帰が成立した時点です。旧F1は廃止です。E09の原3/4モデル同時条件と固定排他制約の競合は正式計画の未決として保持します。

最新状態は常に[Current #41](https://github.com/seigo-gace/debug-ai/issues/41)に従います。過去のSource/CI・E02限定受入はCurrentおよび統合マッピングに証拠付きで保全し、最新状態と混同しません。最新実装・Runtime・実モデル成果は別証拠で判定し、この文書の変更を製品機能の完成とみなしません。

## 旧DebugAIとの関係

Lordは既存DebugAIの安全な開発・調査・実行・継続・検証機構を再利用して拡張する現行製品です。旧DebugAIの説明は[原文アーカイブ](README_DEBUGAI_ARCHIVE.md)へ分離しました。旧コード、役割、スキーマ、API、Run、証拠、既存利用者は維持し、旧モデル構成・旧学習/外部教師・旧工程をLordの必須条件へ戻しません。旧資料は該当する再利用・互換・履歴の参照に限定し、現在の開発命令・状態はCurrentと正式設計/計画に従います。
