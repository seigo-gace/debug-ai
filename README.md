# Lord

**Master専用・開発特化AIオーケストレーター**

Lordは、開発要求を理解し、必要な専門能力を選択して、調査・企画設計・開発計画・コード生成・Debug・独立レビューを実行し、要求された実成果を返すAIシステムです。個別能力の直接利用と複合開発の双方を既存の共通実行機構で提供することを目的とします。

> 開発中 / Production acceptance pending. このREADMEは製品の目的と利用契約を説明するものであり、全機能の実用完成や正式配備を宣言するものではありません。

## 現行の正本

現行の開発目的と開発順序は [v1.6](docs/LORD_DEVELOPMENT_ORDER_V1_6.md) である。公開資産を最大限再利用し、第1段階でMiMoの精度・速度・思考効率・資源効率を最大化し、第2段階で開発能力を装備し、第3段階でCursor等からの実用完成を証明し、第4段階で自律開発特化Lordを完成させる。旧役割分担の再現、速度測定、障害対応、基盤開発を現行目的にしない。

| 文書 | 責務 |
|---|---|
| [開発目的・開発順序 v1.6](docs/LORD_DEVELOPMENT_ORDER_V1_6.md) | 現行の開発目的・4段階順序・完成条件 |
| [実行役割固定 2026-12-18](docs/LORD_ROLE_LOCK_20261218.md) | Lead / Composer / Opus の実行分担固定 |
| [第1段階実装計画](docs/LORD_STAGE1_IMPLEMENTATION_PLAN_20261218.md) | MiMo最大性能化の作業順・完成条件 |
| [製品設計 v1.5.1](docs/LORD_DESIGN_V1_4.md) | 推論支援・安全・原受入の継承仕様。実行順序はv1.6が優先 |
| [開発計画 v1.5.1](docs/LORD_DEVELOPMENT_PLAN_V1_4.md) | 原16ID・原22試験・A〜Gの追跡。実行順序はv1.6が優先 |
| [推論支援 v1.5.1](docs/LORD_REASONING_SUPPORT_V1_5.md) | 継承仕様・部品索引。Stage 1/2 境界は v1.6 |
| [製品設計 v1.3](docs/LORD_DESIGN_V1_3.md) | 履歴と非競合仕様 |
| [開発計画 v1.3](docs/LORD_DEVELOPMENT_PLAN_V1_3.md) | 履歴と原受入詳細 |
| [統合完成マッピング](docs/LORD_COMPLETION_MAPPING_V1_3.md) | 全機能・制御・Skill・Tool・Source・依存・試験・残作業の対応 |
| [Current #41](https://github.com/seigo-gace/debug-ai/issues/41) | 唯一の最新実装状態・実行原本・正式受入・現行命令 |
| [PR #115](https://github.com/seigo-gace/debug-ai/pull/115) | 現行開発ブランチ・Source・CI |
| [開発API契約](docs/PERSONAL_DEVELOPMENT_API.md) | 共通API・CLI・MCP接続 |
| [旧DebugAI README（原文アーカイブ）](README_DEBUGAI_ARCHIVE.md) | 歴史資料・既存資産の参照。現行仕様ではない |

Notion正本：[統合設計 v1.3](https://app.notion.com/p/42fcdcf128e4812eb168e2027b2a90f2) / [並列開発計画 v1.3](https://app.notion.com/p/42fcdcf128e4818c9e92d5e0f2273584)。

## 4主要責務・7専門能力（継承する原受入契約）

> 下表は**継承する原受入・能力契約**の索引であり、**現行の実行順序（v1.6 の4段階）ではない**。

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

> **注記**：下図は継承した構造・第4段階（自律 Loop）の目標像である。**現行の実行順序は [v1.6](docs/LORD_DEVELOPMENT_ORDER_V1_6.md) の4段階**であり、本図が現在の作業順を表すものではない。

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

AIには意味理解・設計・生成・診断・反証・評価を担当させ、原文・識別子・hash・実観測・型・権限・決定的検証は既存プログラムで扱います。難問相談は必要時のみ行い、裁定後は通常のWork Graphに復帰します。全体と個別のWork、Agent Loop、物理推論資源、外部開発実行基盤は別責務です。

## 物理モデル（参照）

| 方針 | 内容 |
|---|---|
| 開発中核 | **MiMo 9B** が開発の中心 |
| 補助 | qwen38 / deepseek4b / dasd4b 等の 4B は必要に応じて補助 |
| 独立レビュー | **MiMo 以外**のモデル |

旧設計の固定役割表（DeepSeek=設計、Qwen=調査など）の再現は現行目的ではない。AI 使用 CPU は **0-7**。親 quota の実値はホストで read-only 確認し、**承認なしに変更しない**。実モデル identity・weight・Runtime は実機 readback で確認する。

## 利用入口

現行の内部互換名は `debugai`、`debugai-mcp`、`debugai_*`、既存role ID、API route、schema、Run IDのままです。リポジトリ名も互換性のため `seigo-gace/debug-ai` を保持します。

| 入口 | 契約 |
|---|---|
| API | GET `/v1/develop/capabilities`、POST `/v1/develop/start`、POST `/v1/develop/lookup` |
| CLI | `bin/debugai.js`、既存status/inspect/resume/verify |
| MCP | `bin/debugai-mcp.mjs`、`debugai_develop` と既存13 Tool |
| IDE | Cursor / VS Codeの認可済みRemote-SSH・stdio接続 |
| GPT/GitHub | 既存server-core Host Request・private Artifact・同一ID回収 |
| 専用アプリ | F1 専用アプリは**廃止済み**（再作成・「本体完成後接続」は現行方針ではない） |

startはUUID、対象Repo、原要求、任意roleを受け付け、同じ入力でlookupします。PLANNING、PLAN_ONLY、PLANNING_FAILED_OR_UNCERTAIN、候補観測、正式完成を混同しません。未知応答を別UUIDで再送しません。既存適用承認、Repo/scope・revision制約、非公開接続を保持します。PERSONAL_DEVELOPMENTの有効化・Runtime反映・実入口は既存認可と実機証拠が必要です。具体的なAPI/MCP設定は[既存契約](docs/PERSONAL_DEVELOPMENT_API.md)を参照してください。

## 開発・検証

既存Node環境と依存を使用します（package.jsonのNode 24.20.0）。Source/CI検証は既存 `npm run verify` / `npm run verify:core` を使用し、実モデル、実候補、独立holdout、実Runtime、実入口の検証を別に扱います。承認前に本番や保護設定を変更しません。

正式完成は **[v1.6](docs/LORD_DEVELOPMENT_ORDER_V1_6.md) の4段階**の各実用完成に加え、継承する原受入（原16ID・原22試験・A〜G 等）を満たした時点で判定する。旧「4/4 主要責務・7/7 専門能力を直列の開発順序とする」表現は現行の開発順序ではない。E09 の原3/4 同時条件は未決として保持する。

最新状態は常に[Current #41](https://github.com/seigo-gace/debug-ai/issues/41)に従います。統合マッピングの製品Source基準 d48b7fed はCI5/5ですが、取得時の正式受入記録はE02限定1/22です。最新実装・Runtime・実モデル成果は別証拠で判定し、この文書の変更を製品機能の完成とみなしません。

## 旧DebugAIとの関係

Lordは既存DebugAIの安全な開発・調査・実行・継続・検証機構を再利用して拡張する現行製品です。旧DebugAIの説明は[原文アーカイブ](README_DEBUGAI_ARCHIVE.md)へ分離しました。旧コード、役割、スキーマ、API、Run、証拠、既存利用者は維持し、旧モデル構成・旧学習/外部教師・旧工程をLordの必須条件へ戻しません。旧資料は該当する再利用・互換・履歴の参照に限定し、現在の開発命令・状態はCurrentと正式設計/計画に従います。
