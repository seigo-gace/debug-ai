# Lord 残存開発計画 2026-12-19

現行順序は v1.6。Master 再開命令まで本計画を実行しない。所要時間は書かない。合格済み試験の再測定、既存成果の再開発はしない。最大 3 系列と 9B 排他を維持する。

## 工程 0. 監査原本の独立取得
- 目的: ChatGPT/Gemini が Cursor 報告文だけに依存せず照合する
- 実装対象: なし。本記録の GitHub 公開と Issue #41 索引
- 再利用: 既存 private repo と Issue comment
- 依存: なし
- 優先: 最優先（中断中に実施済みにする対象）
- 検証: Master 指示後に ChatGPT が blob/SHA を取得
- 完成条件: 独立取得と照合。Cursor の読み戻しだけでは完成にしない

## 工程 1. Stage 1 残ギャップ
- 目的: MiMo の精度・速度・思考効率・資源効率を揃える
- 実装対象: 思考予算の真正適用証明、thinking_tokens 取得可否、反証/自己修正の閉じたセット、複数条件 PARTIAL の扱い。既存成功 dir は再測定しない
- 再利用: Phase A/B、S1-2/S1-5/Q4_0 原本、llama.cpp b13409
- 依存: 9B 排他。本番 Gate 修復を必須にしない
- 優先: v1.6 上は Stage 2 より前。ただし Stage 2 実務証拠は保全し、再開時に Master が順序を再確認できるよう残す
- 検証: 独立 gold。thinking_tokens は ABSENT のまま記録
- 完成条件: v1.6 の 4 点最大化。速度のみ不可

## 工程 2. Stage 2 Harness の製品境界への統合準備
- 目的: 一時 Harness 実証を正式製品へつなぐ
- 実装対象: preflight、bridge、vendor pin、compose。製品 dirty 81 とは分離して扱う
- 再利用: 既存 Lord compiler/registry、mimoagent、Aider RepoMap
- 依存: 工程 0 の原本保全
- 優先: 再開後の実装先頭候補
- 検証: 非推論契約試験。合格済み live は再実行しない
- 完成条件: 製品または AI Core の所有境界に沿った反映。無断 merge なし

## 工程 3. Stage 2 残 corpus
- 目的: 未実施 23 件（L1-04..10、L4-05..10、L5-01..10）
- 実装対象: fixture と CASE_SPEC。L4-05 は現状 live 開始不可
- 再利用: real-debug-corpus.json、既存 runner
- 依存: 9B 排他、Cursor Lord 保全
- 優先: 工程 2 と並行可否は 3 系列制約内
- 検証: public + holdout + Lead 独立採点。holdout 非搭載
- 完成条件: 残件の有効原本。27 件の再測定はしない。これだけでは Stage 2 完成ではない

## 工程 4. Stage 2 実用完成判定
- 目的: 調査〜実装・Debug・検証の実用完遂
- 実装対象: 残 9 能力のうち開発装備に属するもの
- 再利用: 既存 27 PASS 原本
- 依存: 工程 1〜3
- 検証: 原条件。個別 PASS 数で完成宣言しない
- 完成条件: v1.6 Stage 2 実用完成

## 工程 5. Stage 3 Cursor 実用
- 目的: Cursor 等から実開発完遂。E10
- 実装対象: 既存 MCP/CLI。新アプリなし
- 再利用: 既存入口、Cursor Lord 隔離接続
- 依存: Stage 2 実用完成
- 検証: 実依頼→実コード→試験
- 完成条件: E10 および C

## 工程 6. Stage 4 Agent Loop
- 目的: 長時間継続、復帰、独立評価後の次作業
- 実装対象: 既存 RunAuthority / Work Graph / receipt。別正本なし
- 再利用: 製品 C3
- 依存: Stage 3
- 検証: E07/E08/E14
- 完成条件: v1.6 Stage 4

## 工程 7. 原 16 ID・22 試験・A〜G
- 目的: 正式受入。現在 0/4、0/7、0/16、1/22、0/7
- 実装対象: 各 ID の残作業（棚卸し §7）
- 再利用: E02 限定受入は保持
- 依存: 該当段階
- 検証: 原条件を削減しない
- 完成条件: 4/4、7/7、16/16、22/22、A〜G

## 維持する禁止
- 合格済み dir の再測定
- 異課題 wall の高速化断定
- 本番 Gate/9B/Cursor Lord の無断変更
- 製品 dirty の一括 commit
- F1 専用アプリの再作成
