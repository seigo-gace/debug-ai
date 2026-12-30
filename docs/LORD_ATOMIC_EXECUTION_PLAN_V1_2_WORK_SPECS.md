# Lord 単発実行計画 v1.2 下位仕様 — 全単発作業

本ファイルは [LORD_ATOMIC_EXECUTION_PLAN_V1_2.md](./LORD_ATOMIC_EXECUTION_PLAN_V1_2.md) の下位仕様である。別正本ではない。正式受入条件は変更しない。

共通保全: Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
共通状態: 初期状態 PLANNED。再開承認と先行ACCEPTED後に READY。
一回の実装命令には原則一つの単発作業だけを投入する。

## S1-B1-W1

- 所属ブロック: S1-B1
- 技術課題: 既存量子化原本の固定
- 達成目標: S1-2 16/16 と Q4_0 14/16 を再測定せず基準として固定する
- 入力資料・固定SHA: audit pack stage1、150628Z、153516Z、gold lock。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: 設計 worktree docs/audit/lord-inventory-20261219/stage1/
- 再利用: 既存測定原本
- 実装処理の流れ: 原本の SHA と採点を再読し、再測定禁止リストへ固定する
- 変更許可範囲・保全条件: 文書と索引のみ。GGUF 変更なし。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: なし
- 実行入口: 原本再読。推論なし
- 試験条件・期待結果: 原本存在、16/16 と 14/16 の記録一致
- 成功判定・非退化判定: 原本一致。欠落時は GitHub 固定 SHA から再取得
- 失敗分岐: 原本欠落なら BLOCKED。再測定で埋めない
- 保存成果物・独立監査資料: 原本索引

## S1-B1-W2

- 所属ブロック: S1-B1
- 技術課題: 採用量子化の確定
- 達成目標: Q4_K_M を Stage 1 採用量子化として判定する
- 入力資料・固定SHA: W1 成果、Q5 ABSENT、IQ4 未使用記録。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: モデルファイルは既存 GGUF。新規取得しない
- 再利用: Q4_K_M / Q4_0 原本
- 実装処理の流れ: Q4_0 が 14/16 で劣後することを確認し Q4_K_M を維持する。Q5/IQ4 は比較しない
- 変更許可範囲・保全条件: 量子化変更なし。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S1-B1-W1
- 実行入口: 判定記録
- 試験条件・期待結果: Q4_K_M 維持、精度非退化
- 成功判定・非退化判定: 採用判定が証拠付き
- 失敗分岐: 具体的改善根拠が出た場合だけ比較候補復帰を Master/監修へ出す
- 保存成果物・独立監査資料: S1-B8 供給記録

## S1-B2-W1

- 所属ブロック: S1-B2
- 技術課題: 既存 CPU 測定の再利用と残課題特定
- 達成目標: t6 を暫定基準とし、説明できない要因だけを残課題にする
- 入力資料・固定SHA: 101403Z、104356Z、105835Z、POLICY-LOCK、7613-token completions。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: bench/results と compose.cursor-lord.yml
- 再利用: 保存 timings.predicted_per_second
- 実装処理の流れ: t8/0-7=1.050、t6/0-5=6.318、t6/0-7=6.749 を再読。quota cpus:6 と cpuset 0-7 を分離記録
- 変更許可範囲・保全条件: 測定再実行なし。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S1-B1-W2
- 実行入口: 原本再読
- 試験条件・期待結果: 3 条件の数値が原本と一致
- 成功判定・非退化判定: 残課題が列挙される
- 失敗分岐: 数値が取れなければ BLOCKED
- 保存成果物・独立監査資料: CPU 基準表

## S1-B2-W2

- 所属ブロック: S1-B2
- 技術課題: 追加比較候補の確定
- 達成目標: 既存測定で説明できない要因だけを候補にする
- 入力資料・固定SHA: W1 基準表、compose quota/cpuset。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: compose.cursor-lord.yml、親 cpu.max
- 再利用: 既存 llama.cpp threads/cpuset
- 実装処理の流れ: 候補は quota、実CPU使用率、thread配置、context switch、pressure、帯域、swap、RSS、prefill、decode。t8 無条件採用なし
- 変更許可範囲・保全条件: 設定変更なし。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S1-B2-W1
- 実行入口: 候補表作成
- 試験条件・期待結果: 候補が既存説明済み要因と分離されている
- 成功判定・非退化判定: 候補と比較条件・採否基準が固定
- 失敗分岐: 説明済みなら追加測定しない
- 保存成果物・独立監査資料: 候補表

## S1-B2-W3

- 所属ブロック: S1-B2
- 技術課題: 必要な追加測定
- 達成目標: 候補がある場合だけ影響範囲を測る
- 入力資料・固定SHA: W2 候補表、7613-token 長文。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: 使い捨て llama.cpp。本番 9B は触らない
- 再利用: 既存長文 payload
- 実装処理の流れ: 9B 排他で候補構成のみ測定。CPU 8-11 不使用。原本再測定はしない
- 変更許可範囲・保全条件: 使い捨て容器のみ。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S1-B2-W2。候補ゼロなら skip して W4
- 実行入口: 使い捨て server。本番変更なし
- 試験条件・期待結果: 同品質、decode、資源
- 成功判定・非退化判定: 候補測定が条件付きで保存される
- 失敗分岐: 品質低下や資源超過なら候補棄却
- 保存成果物・独立監査資料: 測定 dir

## S1-B2-W4

- 所属ブロック: S1-B2
- 技術課題: CPU 構成の採否
- 達成目標: 基準維持または候補採用を判定し S1-B8 へ供給する
- 入力資料・固定SHA: W1-W3 成果。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: 判定記録
- 再利用: 既存基準
- 実装処理の流れ: 同品質・decode・資源で比較。満たさなければ t6/0-7 維持
- 変更許可範囲・保全条件: 本番反映は Master 承認後。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S1-B2-W2 または W3
- 実行入口: 判定
- 試験条件・期待結果: 採用構成が説明できる
- 成功判定・非退化判定: 速度だけで完成としない
- 失敗分岐: 不合格候補は REWORK せず棄却
- 保存成果物・独立監査資料: S1-B8 供給

## S1-B3-W1

- 所属ブロック: S1-B3
- 技術課題: Gate から sampler までの未確認箇所確定
- 達成目標: W2 が観測方式を選べる事実表を作る
- 入力資料・固定SHA: v1.2 §7、Gate Source、b13409 公開 Source、稼働容器。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: standalone model_gate.py、compose.cursor-lord.yml、18426/18427
- 再利用: 既存 Gate/Backend。新規制御機構なし
- 実装処理の流れ: v1.2 §7 の read-only 手順 1-9
- 変更許可範囲・保全条件: 読取のみ。推論・本番変更なし。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: なし。最初の作業
- 実行入口: docker inspect、llama --version、GET /health /props /slots、Source 再読
- 試験条件・期待結果: 同一性、経路、取得可否が記録される
- 成功判定・非退化判定: §7.5
- 失敗分岐: §7.6
- 保存成果物・独立監査資料: W2 供給表

## S1-B3-W2

- 所属ブロック: S1-B3
- 技術課題: 真正適用の観測方式確定
- 達成目標: 内部状態の主証拠経路を確定する
- 入力資料・固定SHA: W1 供給表。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: b13409 get_state、Gate、隔離 Backend
- 再利用: 既存 sampler。独自制御は作らない
- 実装処理の流れ: W1 で内部状態が取れれば既存観測を主経路にする。取れなければ隔離 Backend に request id と budget/remaining/state/force_pos を出す最小観測を設計する。COM_TRC は補助
- 変更許可範囲・保全条件: 設計のみ。本番 Backend 変更なし。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S1-B3-W1
- 実行入口: 方式決定記録
- 試験条件・期待結果: 主証拠・補助証拠・非退化が分離されている
- 成功判定・非退化判定: 観測入口と実装要否が確定
- 失敗分岐: W1 不一致なら BLOCKED
- 保存成果物・独立監査資料: W3 実装指示または実装不要判定

## S1-B3-W3

- 所属ブロック: S1-B3
- 技術課題: 不足観測の最小実装
- 達成目標: W2 が追加を選んだ場合だけ隔離側へ観測を入れる
- 入力資料・固定SHA: W2 方式。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: 隔離 Backend または Gate receipt。本番 Backend 非対象
- 再利用: 既存 get_state。HTTP 拡張は最小
- 実装処理の流れ: request id と sampler 状態を対応付ける。raw CoT は保存しない
- 変更許可範囲・保全条件: 隔離版のみ。W2 が不要としたら実装しない。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S1-B3-W2
- 実行入口: 隔離観測の単体確認。生成試験は W4
- 試験条件・期待結果: request id と状態が対応する
- 成功判定・非退化判定: 不足観測が取れる
- 失敗分岐: 実装不要なら W3 を skip して ACCEPTED
- 保存成果物・独立監査資料: 観測パッチと試験

## S1-B3-W4

- 所属ブロック: S1-B3
- 技術課題: 実制御効果の検証
- 達成目標: 異なる予算で計数・自然終了・予算到達終了・最終回答保持を示す
- 入力資料・固定SHA: W2/W3 観測、S1-2 の一部与件。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: 隔離 Backend。9B 排他
- 再利用: 既存 reasoning budget sampler
- 実装処理の流れ: 予算 A/B、自然終了、強制終了、回答保持を観測する。HTTP 200 だけでは合格にしない
- 変更許可範囲・保全条件: 隔離測定のみ。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S1-B3-W3
- 実行入口: 再開承認後の限定推論
- 試験条件・期待結果: 主証拠で制御差が出る
- 成功判定・非退化判定: thinking_tokens ABSENT でも、真正なtelemetryまたは内部状態が観測できる場合に限り証明できる。観測不能は未達
- 失敗分岐: 観測不能なら REWORK。W2 へ戻す
- 保存成果物・独立監査資料: 検証原本

## S1-B3-W5

- 所属ブロック: S1-B3
- 技術課題: 影響範囲の非退化
- 達成目標: 正答率・総時間・資源が非退化であること
- 入力資料・固定SHA: W4 原本、S1-2 16/16。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: 既存 gold lock
- 再利用: 16/16 原本再利用
- 実装処理の流れ: 変更影響がある場合だけ回帰。16/16 再測定はしない
- 変更許可範囲・保全条件: 回帰のみ。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S1-B3-W4
- 実行入口: gold 照合
- 試験条件・期待結果: 16/16 非退化、資源制約内
- 成功判定・非退化判定: 非退化
- 失敗分岐: 退化したら REWORK
- 保存成果物・独立監査資料: 非退化記録

## S1-B3-W6

- 所属ブロック: S1-B3
- 技術課題: S1-B3 達成判定
- 達成目標: 真正適用が証明され観測方法を後続へ供給できる
- 入力資料・固定SHA: W1-W5。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: 判定記録
- 再利用: 既存成果
- 実装処理の流れ: 主証拠、非退化、供給情報を確認
- 変更許可範囲・保全条件: なし。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S1-B3-W5
- 実行入口: 判定
- 試験条件・期待結果: 真正適用証明
- 成功判定・非退化判定: S1-B3 ACCEPTED
- 失敗分岐: 不足なら該当作業へ REWORK
- 保存成果物・独立監査資料: S1-B4/S1-B8 供給

## S1-B4-W1

- 所属ブロック: S1-B4
- 技術課題: planner 原本の再利用と残課題
- 達成目標: 動的思考量の残課題を特定する
- 入力資料・固定SHA: mimo_given_input_difficulty.py、CONNECTED_NOT_MEASURED 記録。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: Harness/standalone runtime
- 再利用: extract_given_input_difficulty_features、plan_given_input_thinking_budget
- 実装処理の流れ: 構造信号と 128/320/512 候補を再読。キーワード専用ではないことを確認
- 変更許可範囲・保全条件: なし。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: なし。B3 完了前でも可
- 実行入口: Source 再読
- 試験条件・期待結果: 残課題が列挙される
- 成功判定・非退化判定: 方式確定の入力が揃う
- 失敗分岐: Source 欠落なら BLOCKED
- 保存成果物・独立監査資料: 残課題表

## S1-B4-W2

- 所属ブロック: S1-B4
- 技術課題: 動的思考量方式の確定
- 達成目標: 構造特徴による初期予算選択方式を固定する
- 入力資料・固定SHA: W1、S1-B3 観測方法。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: planner と Gate 短文分岐
- 再利用: 既存 planner
- 実装処理の流れ: 制約数、依存、複雑性、不確実性、既知失敗条件で初期予算を選ぶ。128/320/512 は無条件採用しない。max_tokens と分離
- 変更許可範囲・保全条件: 方式記録。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S1-B4-W1。真正適用入口は S1-B3-W6
- 実行入口: 方式表
- 試験条件・期待結果: 選択条件と分岐が定義される
- 成功判定・非退化判定: 方式固定
- 失敗分岐: 構造信号不足なら planner 拡張を W3 対象にする
- 保存成果物・独立監査資料: 方式仕様

## S1-B4-W3

- 所属ブロック: S1-B4
- 技術課題: 動的思考量の実装
- 達成目標: 初期予算を S1-B3 制御入口へ渡す
- 入力資料・固定SHA: W2 方式。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: Gate apply_lord_reasoning_budget、planner
- 再利用: 既存 planner と reasoning_budget_tokens
- 実装処理の流れ: 回答 reserve 確保、必要時だけ拡張、全再生成回避
- 変更許可範囲・保全条件: 隔離 Gate/Harness。本番無断変更なし。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S1-B4-W2 かつ S1-B3-W6
- 実行入口: 契約試験
- 試験条件・期待結果: 要求ごとに予算が付き、max_tokens と区別される
- 成功判定・非退化判定: 実装が方式どおり
- 失敗分岐: claimed_applied を観測なしに true にしない
- 保存成果物・独立監査資料: 実装と試験

## S1-B4-W4

- 所属ブロック: S1-B4
- 技術課題: 固定対動的の同品質比較
- 達成目標: 同一課題で精度・速度・資源を比較する
- 入力資料・固定SHA: W3、S1-2 16 問。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: 隔離 Backend
- 再利用: 16 問 gold。direct 16/16 は再測定せず対照原本を使う
- 実装処理の流れ: 固定予算と動的予算を同条件比較。異課題 wall 比較禁止
- 変更許可範囲・保全条件: 限定推論。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S1-B4-W3
- 実行入口: 比較測定
- 試験条件・期待結果: 精度非退化、不要追加推論なし、総時間非悪化
- 成功判定・非退化判定: 実用効果
- 失敗分岐: 精度低下や時間悪化なら固定予算へ戻す分岐
- 保存成果物・独立監査資料: 比較原本

## S1-B4-W5

- 所属ブロック: S1-B4
- 技術課題: 動的思考量の達成判定
- 達成目標: 実用効果が証拠付きで残る
- 入力資料・固定SHA: W4。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: 判定
- 再利用: 比較原本
- 実装処理の流れ: 採否を記録し S1-B8 へ供給
- 変更許可範囲・保全条件: なし。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S1-B4-W4
- 実行入口: 判定
- 試験条件・期待結果: 採否が証拠付き
- 成功判定・非退化判定: 未測定採用なし
- 失敗分岐: 効果なしなら REWORK または固定予算維持
- 保存成果物・独立監査資料: S1-B8 供給

## S1-B5-W1

- 所属ブロック: S1-B5
- 技術課題: 公開評価セットの棚卸し
- 達成目標: 複数条件と反証・自己修正に使える公開セットを確定する
- 入力資料・固定SHA: gold lock 16、T26 記録、Plan-and-Solve appendix。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: audit pack gold lock
- 再利用: 既存 16 問。新規評価基盤なし
- 実装処理の流れ: 原典、固定版、利用条件、対象能力、正解独立性、MiMo 適合を確認。反証専用 closed set の有無を判定
- 変更許可範囲・保全条件: 調査のみ。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: なし
- 実行入口: 原本再読
- 試験条件・期待結果: 利用可能なセットと不足が分離される
- 成功判定・非退化判定: W2/W3 の入力が揃う
- 失敗分岐: 適切な反証セットが無ければ Master 決裁事項として分離。新規 gold は作らない
- 保存成果物・独立監査資料: セット表

## S1-B5-W2

- 所属ブロック: S1-B5
- 技術課題: 複数条件整合の改善
- 達成目標: PARTIAL を解消する
- 入力資料・固定SHA: W1、16/16 原本、T26。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: 既存制約抽出と決定論検証
- 再利用: Plan-and-Solve は必要時のみ。強制二段階禁止
- 実装処理の流れ: 条件抽出、矛盾検出、候補回答、最終確認を既存部品で構成
- 変更許可範囲・保全条件: 隔離推論支援。16/16 再測定なし。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S1-B5-W1
- 実行入口: 限定検証
- 試験条件・期待結果: 複数条件が PARTIAL でない
- 成功判定・非退化判定: 16/16 保全
- 失敗分岐: 改善不足なら REWORK
- 保存成果物・独立監査資料: 改善原本

## S1-B5-W3

- 所属ブロック: S1-B5
- 技術課題: 反証・自己修正の改善
- 達成目標: NOT_EVIDENCED を解消する
- 入力資料・固定SHA: W1 セット表。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: Self-Debug 方針、既存観測修正
- 再利用: Self-Debug、決定論検証
- 実装処理の流れ: 必要時の反証と局所修正。CoT/PS/PS+ 再導入禁止
- 変更許可範囲・保全条件: 公開セットがある場合のみ実装検証。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S1-B5-W1。セット不足なら BLOCKED で Master 決裁待ち
- 実行入口: 限定検証
- 試験条件・期待結果: 反証・自己修正が独立 gold で示せる
- 成功判定・非退化判定: NOT_EVIDENCED 解消
- 失敗分岐: セット不足のまま完成扱いしない
- 保存成果物・独立監査資料: 改善原本

## S1-B5-W4

- 所属ブロック: S1-B5
- 技術課題: 独立 gold 検証
- 達成目標: MiMo 自己採点なしで改善を確認する
- 入力資料・固定SHA: W2/W3 原本、gold lock。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: 独立 gold
- 再利用: 既存 gold 計算方針
- 実装処理の流れ: 独立採点。自己採点禁止
- 変更許可範囲・保全条件: 採点のみ。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S1-B5-W2 と W3
- 実行入口: gold 照合
- 試験条件・期待結果: 独立合格
- 成功判定・非退化判定: 自己採点を使わない
- 失敗分岐: 不合格なら REWORK
- 保存成果物・独立監査資料: 採点記録

## S1-B5-W5

- 所属ブロック: S1-B5
- 技術課題: S1-B5 達成判定
- 達成目標: PARTIAL と NOT_EVIDENCED が残っていない
- 入力資料・固定SHA: W4、16/16。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: 判定
- 再利用: 既存成果
- 実装処理の流れ: 非退化と達成を確認し S1-B8 へ供給
- 変更許可範囲・保全条件: なし。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S1-B5-W4
- 実行入口: 判定
- 試験条件・期待結果: Stage 1 精度軸が説明できる
- 成功判定・非退化判定: 完成扱い条件を満たす
- 失敗分岐: 不足なら REWORK
- 保存成果物・独立監査資料: S1-B8 供給

## S1-B6-W1

- 所属ブロック: S1-B6
- 技術課題: 長時間思考原本の再利用
- 達成目標: Stage 1 残ギャップを特定する
- 入力資料・固定SHA: 011800Z、013700Z、165737Z、continuation/checkpoint modules。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: Harness runtime
- 再利用: 無圧縮 6/6、compaction 原本
- 実装処理の流れ: 既存比較を再読。再測定しない
- 変更許可範囲・保全条件: なし。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: なし
- 実行入口: 原本再読
- 試験条件・期待結果: 残ギャップが列挙される
- 成功判定・非退化判定: 実用接続の入力が揃う
- 失敗分岐: 原本欠落なら BLOCKED
- 保存成果物・独立監査資料: 残ギャップ表

## S1-B6-W2

- 所属ブロック: S1-B6
- 技術課題: 実用接続方式の確定
- 達成目標: 保持情報と復帰規則を固定する
- 入力資料・固定SHA: W1、mimoagent c3df8469。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: mimo_stage1_given_input_continuation.py、checkpoint_policy.py
- 再利用: prepare_given_input_continuation、apply_stage1_given_input_checkpoint_policy、native compact
- 実装処理の流れ: 保持情報 6 種、原本復元、空要約保全、再圧縮防止を方式化する
- 変更許可範囲・保全条件: 方式記録。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S1-B6-W1
- 実行入口: 方式表
- 試験条件・期待結果: Stage 2/4 と分離されている
- 成功判定・非退化判定: 方式固定
- 失敗分岐: 部品不足なら最小適合を W3 対象にする
- 保存成果物・独立監査資料: 方式仕様

## S1-B6-W3

- 所属ブロック: S1-B6
- 技術課題: 実用接続の実装
- 達成目標: 与件済み推論の継続を接続する
- 入力資料・固定SHA: W2。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: 既存 continuation/checkpoint
- 再利用: 既存部品優先
- 実装処理の流れ: 欠落時復帰と失敗要約保全を実装。新規 DB なし
- 変更許可範囲・保全条件: 隔離 Harness。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S1-B6-W2
- 実行入口: 契約試験
- 試験条件・期待結果: 継続が状態を保持する
- 成功判定・非退化判定: 実装完了
- 失敗分岐: 失敗要約で正答を落とすなら REWORK
- 保存成果物・独立監査資料: 実装

## S1-B6-W4

- 所属ブロック: S1-B6
- 技術課題: 情報保持と継続の証明
- 達成目標: 無圧縮 6/6 を落とさず継続できる
- 入力資料・固定SHA: W3、6/6 原本。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: 既存 6 問
- 再利用: 無圧縮 6/6 を品質基準
- 実装処理の流れ: 継続前後の gold を比較。圧縮率だけで採用しない
- 変更許可範囲・保全条件: 限定推論。正常比較の反復禁止。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S1-B6-W3
- 実行入口: 継続検証
- 試験条件・期待結果: 6/6 非退化かつ継続成功
- 成功判定・非退化判定: 情報保持証明
- 失敗分岐: 品質低下なら非圧縮へ戻す
- 保存成果物・独立監査資料: 検証原本

## S1-B6-W5

- 所属ブロック: S1-B6
- 技術課題: S1-B6 達成判定
- 達成目標: Stage 1 長時間思考が実用接続済み
- 入力資料・固定SHA: W4。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: 判定
- 再利用: 既存成果
- 実装処理の流れ: S1-B8 へ供給。S2/S4 と混ぜない
- 変更許可範囲・保全条件: なし。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S1-B6-W4
- 実行入口: 判定
- 試験条件・期待結果: 実用接続と保持が証明済み
- 成功判定・非退化判定: 達成
- 失敗分岐: 不足なら REWORK
- 保存成果物・独立監査資料: S1-B8 供給

## S1-B7-W1

- 所属ブロック: S1-B7
- 技術課題: 既存 cache 観測の再利用
- 達成目標: 不足比較を特定する
- 入力資料・固定SHA: S1-2 timings、Stage 2 cache_read、gap inventory。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: 原本
- 再利用: 既存 timings.cache_n
- 実装処理の流れ: cached_tokens 0 と cache_read の差を記録。累積入力を再計算量にしない
- 変更許可範囲・保全条件: なし。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: なし
- 実行入口: 原本再読
- 試験条件・期待結果: 不足比較が列挙される
- 成功判定・非退化判定: W2 入力が揃う
- 失敗分岐: 原本欠落なら BLOCKED
- 保存成果物・独立監査資料: 観測表

## S1-B7-W2

- 所属ブロック: S1-B7
- 技術課題: 不足比較の確定
- 達成目標: 必要な比較だけを固定する
- 入力資料・固定SHA: W1。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: 比較計画
- 再利用: Gate native tokenizer
- 実装処理の流れ: 比較は無圧縮/圧縮、cold/warm、安定 prefix 維持/変更、現行 KV と必要な代替。総当たり禁止。既存の Planner の任意 `prompt_cache` 選択を Workflow execution binding → Role Module → Tool Loop 初回/継続 → AI Core → Model Gate の `cache_prompt` へ転送し、未指定時は既定値を維持する。
- 具体的接続・検証: `node --test server/tests/prompt-cache-runtime.test.cjs server/tests/stage1-reasoning-budget-path.test.cjs server/tests/personal-development-profile.test.cjs` と `npm run check` をcontainer内で実行する。期待値は、明示 `prompt_cache:false` が送信body/telemetryへ反映され、未指定時は既存値のまま、Tool継続でも値が変わらないこと。実モデル比較は同一model/GGUF/image/source/payload/seed/temperature/context/reasoning budgetでtrue/falseだけを変え、`cache_n`/`prompt_n`/TTFT/prefill/decode/wall/品質を記録する。欠測時はUNKNOWNとし、prefix hashだけでKV再利用を証明しない。
- 変更許可範囲・保全条件: 既存経路の接続と契約テストのみ。新Controller/Loop/DB、モデル容器変更、Q4_K_M変更は不可。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S1-B7-W1
- 実行入口: 比較条件表
- 試験条件・期待結果: 比較が限定されている
- 成功判定・非退化判定: 条件固定
- 失敗分岐: 既存で足りれば追加比較しない
- 保存成果物・独立監査資料: 比較条件

## S1-B7-W3

- 所属ブロック: S1-B7
- 技術課題: 不足比較の実施
- 達成目標: 限定比較だけを測る
- 入力資料・固定SHA: W2。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: 隔離 Backend。 /apply-template と /tokenize
- 再利用: native tokenizer と cache_n
- 実装処理の流れ: 実 rendered token 列で測る。9B 排他
- 変更許可範囲・保全条件: 隔離測定。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S1-B7-W2
- 実行入口: 限定測定
- 試験条件・期待結果: cache_n prompt_n prefill decode TTFT wall RAM 正答が残る
- 成功判定・非退化判定: 比較原本
- 失敗分岐: 品質低下なら候補棄却
- 保存成果物・独立監査資料: 測定原本

## S1-B7-W4

- 所属ブロック: S1-B7
- 技術課題: Context/KV 実効性判定
- 達成目標: Stage 1 完成判断に使える実効性を示す
- 入力資料・固定SHA: W3 または既存で十分な場合は W1。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: 判定
- 再利用: 既存成果
- 実装処理の流れ: 実効性と非退化を判定し S1-B6/S1-B8 へ供給
- 変更許可範囲・保全条件: なし。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S1-B7-W2 または W3
- 実行入口: 判定
- 試験条件・期待結果: 実効性が説明できる
- 成功判定・非退化判定: 必須確認完了
- 失敗分岐: 観測不足なら REWORK
- 保存成果物・独立監査資料: 供給記録

## S1-B8-W1

- 所属ブロック: S1-B8
- 技術課題: 4 点の関連評価
- 達成目標: 精度・速度・思考効率・資源効率を関連付けて評価する
- 入力資料・固定SHA: S1-B1〜B7 の ACCEPTED 成果。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: 判定資料
- 再利用: 既存原本
- 実装処理の流れ: 局所改善だけで採用しない。速度のみ不可
- 変更許可範囲・保全条件: なし。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S1-B1〜B7
- 実行入口: 評価表
- 試験条件・期待結果: 4 点が揃う
- 成功判定・非退化判定: 評価完了
- 失敗分岐: 不足ブロックへ戻す
- 保存成果物・独立監査資料: 評価表

## S1-B8-W2

- 所属ブロック: S1-B8
- 技術課題: Stage 1 実用完成判定
- 達成目標: v1.6 Stage 1 完成を判定する
- 入力資料・固定SHA: W1。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: 判定
- 再利用: 真正代替観測
- 実装処理の流れ: thinking_tokens ABSENT でも真正観測があれば判定可。観測不能なら不可
- 変更許可範囲・保全条件: なし。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S1-B8-W1
- 実行入口: 判定
- 試験条件・期待結果: 4 点最大化
- 成功判定・非退化判定: Stage 2 主作業開始条件を供給
- 失敗分岐: 未達なら該当ブロック REWORK
- 保存成果物・独立監査資料: Stage 1 判定

## S2-B1-W1

- 所属ブロック: S2-B1
- 技術課題: RepoMap/LSP 調査の再利用
- 達成目標: 内部調査の残ギャップを特定する
- 入力資料・固定SHA: mimo_repository.py、typescript-lsp.js、LSP_ADAPTER_UNAVAILABLE 記録。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: Harness と製品
- 再利用: build_repo_map、製品 LSP
- 実装処理の流れ: 両者は別実装であることを確認
- 変更許可範囲・保全条件: なし。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S1-B8-W2
- 実行入口: Source 再読
- 試験条件・期待結果: 残ギャップ列挙
- 成功判定・非退化判定: W2 入力
- 失敗分岐: Source 欠落 BLOCKED
- 保存成果物・独立監査資料: ギャップ表

## S2-B1-W2

- 所属ブロック: S2-B1
- 技術課題: 内部調査接続方式の確定
- 達成目標: Harness RepoMap と製品 LSP の受け渡しを固定する
- 入力資料・固定SHA: W1、所有境界。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: 製品 D3 と AI Core Harness
- 再利用: Aider 5dc9490bb、Tree-sitter
- 実装処理の流れ: 索引を証拠本文の代わりにしない
- 変更許可範囲・保全条件: 方式記録。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S2-B1-W1
- 実行入口: 方式表
- 試験条件・期待結果: 重複なく接続できる
- 成功判定・非退化判定: 方式固定
- 失敗分岐: JS LSP unavailable は分岐として残す
- 保存成果物・独立監査資料: 方式

## S2-B1-W3

- 所属ブロック: S2-B1
- 技術課題: 不足接続の実装
- 達成目標: 実 Source/symbol/依存を取れるようにする
- 入力資料・固定SHA: W2。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: mimo_repository.py、typescript-lsp.js、code-scout adapter
- 再利用: 既存 RepoMap/LSP
- 実装処理の流れ: 最小接続。無断製品一括統合なし
- 変更許可範囲・保全条件: 所有境界内。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S2-B1-W2
- 実行入口: 契約試験
- 試験条件・期待結果: 原文付き調査が返る
- 成功判定・非退化判定: 実装完了
- 失敗分岐: 索引のみなら REWORK
- 保存成果物・独立監査資料: 実装

## S2-B1-W4

- 所属ブロック: S2-B1
- 技術課題: 実 Repo での実効性検証
- 達成目標: 内部調査が実務で使える
- 入力資料・固定SHA: W3、対照 L3-01。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: 実 fixture
- 再利用: 既存 L3-01 は再試験せず、変更影響時のみ
- 実装処理の流れ: 原文・依存・影響を確認。corpus 修理だけで R2 受入にしない
- 変更許可範囲・保全条件: 影響範囲。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S2-B1-W3
- 実行入口: 実 Repo 検証
- 試験条件・期待結果: 原文付き成果
- 成功判定・非退化判定: 実効性
- 失敗分岐: 失敗なら REWORK
- 保存成果物・独立監査資料: 検証原本

## S2-B1-W5

- 所属ブロック: S2-B1
- 技術課題: 内部調査の達成判定
- 達成目標: Stage 2 内部調査が実用できる
- 入力資料・固定SHA: W4。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: 判定
- 再利用: 既存成果
- 実装処理の流れ: 正式 R2 は S4-B5
- 変更許可範囲・保全条件: なし。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S2-B1-W4
- 実行入口: 判定
- 試験条件・期待結果: 実用可能
- 成功判定・非退化判定: B3/B5 へ供給
- 失敗分岐: 不足 REWORK
- 保存成果物・独立監査資料: 供給

## S2-B2-W1

- 所属ブロック: S2-B2
- 技術課題: Skill/Tool 調査の再利用
- 達成目標: 選択品質の残ギャップを特定する
- 入力資料・固定SHA: bridge、CapabilitySearchTool、製品 selectSkills。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: Harness と製品
- 再利用: advisory bridge、forced_load false
- 実装処理の流れ: 回数を品質にしない
- 変更許可範囲・保全条件: なし。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S1-B8-W2
- 実行入口: Source 再読
- 試験条件・期待結果: 残ギャップ列挙
- 成功判定・非退化判定: W2 入力
- 失敗分岐: 欠落 BLOCKED
- 保存成果物・独立監査資料: ギャップ表

## S2-B2-W2

- 所属ブロック: S2-B2
- 技術課題: 選択品質評価と pin 方針の確定
- 達成目標: 評価方法と製品正本方針を固定する
- 入力資料・固定SHA: W1、blob 差分。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: 製品 compiler/registry、vendor pin
- 再利用: 製品を Skill 正本、vendor は Harness pin
- 実装処理の流れ: 一括上書き禁止
- 変更許可範囲・保全条件: 方式記録。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S2-B2-W1
- 実行入口: 方式表
- 試験条件・期待結果: 評価指標が回数でない
- 成功判定・非退化判定: 方式固定
- 失敗分岐: 差分未読なら REWORK
- 保存成果物・独立監査資料: 方式

## S2-B2-W3

- 所属ブロック: S2-B2
- 技術課題: 選択・知識利用の改善
- 達成目標: 必要な Skill/Tool を選べるようにする
- 入力資料・固定SHA: W2。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: selectSkills、resolveSkills、compileInvocation、CapabilitySearchTool.execute
- 再利用: 既存選択関数
- 実装処理の流れ: 強制 load しない
- 変更許可範囲・保全条件: 所有境界内。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S2-B2-W2
- 実行入口: 契約試験
- 試験条件・期待結果: 選択が妥当
- 成功判定・非退化判定: 改善実装
- 失敗分岐: 合格済み経路破壊なら REWORK
- 保存成果物・独立監査資料: 実装

## S2-B2-W4

- 所属ブロック: S2-B2
- 技術課題: 実用効果の証明
- 達成目標: 選択妥当性・再読・初回修正で効果を示す
- 入力資料・固定SHA: W3、対照 L3-01/L4-04。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: 実務原本
- 再利用: 既存 PASS は再測定せず対照利用
- 実装処理の流れ: 呼出回数を品質にしない
- 変更許可範囲・保全条件: 影響範囲。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S2-B2-W3
- 実行入口: 実用検証
- 試験条件・期待結果: 実用効果
- 成功判定・非退化判定: 27 PASS 非退化
- 失敗分岐: 効果なし REWORK
- 保存成果物・独立監査資料: 検証原本

## S2-B2-W5

- 所属ブロック: S2-B2
- 技術課題: Skill/Tool 達成判定
- 達成目標: 知識活用が実務で使える
- 入力資料・固定SHA: W4。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: 判定
- 再利用: 既存成果
- 実装処理の流れ: B3/B5/B6 へ供給
- 変更許可範囲・保全条件: なし。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S2-B2-W4
- 実行入口: 判定
- 試験条件・期待結果: 実用可能
- 成功判定・非退化判定: 達成
- 失敗分岐: 不足 REWORK
- 保存成果物・独立監査資料: 供給

## S2-B3-W1

- 所属ブロック: S2-B3
- 技術課題: 27 PASS 保全と能力ギャップ特定
- 達成目標: 技術判断・設計・実装計画の残課題を特定する
- 入力資料・固定SHA: 実務試験一覧、27 PASS 原本。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: audit evidence
- 再利用: 既存 PASS
- 実装処理の流れ: 再測定しない
- 変更許可範囲・保全条件: なし。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S1-B8-W2
- 実行入口: 原本再読
- 試験条件・期待結果: 残課題列挙
- 成功判定・非退化判定: W2 入力
- 失敗分岐: 原本欠落 BLOCKED
- 保存成果物・独立監査資料: ギャップ表

## S2-B3-W2

- 所属ブロック: S2-B3
- 技術課題: 能力改善方式の確定
- 達成目標: 契約全体を見る改善方式を固定する
- 入力資料・固定SHA: W1、L4-01 初回 FAIL 原本。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: preflight 調査文、patch-engineer
- 再利用: copy-not-writeback 等
- 実装処理の流れ: 過適合禁止
- 変更許可範囲・保全条件: 方式記録。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S2-B3-W1
- 実行入口: 方式表
- 試験条件・期待結果: 方式が能力改善になっている
- 成功判定・非退化判定: 方式固定
- 失敗分岐: 手順固定だけなら REWORK
- 保存成果物・独立監査資料: 方式

## S2-B3-W3

- 所属ブロック: S2-B3
- 技術課題: 技術判断・設計・実装計画の改善
- 達成目標: 能力そのものを改善する
- 入力資料・固定SHA: W2。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: Harness preflight、製品 patch 経路
- 再利用: 既存調査文
- 実装処理の流れ: 最小差分
- 変更許可範囲・保全条件: 所有境界内。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S2-B3-W2
- 実行入口: 契約試験
- 試験条件・期待結果: 計画と実装が契約に合う
- 成功判定・非退化判定: 改善実装
- 失敗分岐: 公開試験だけで停止するなら REWORK
- 保存成果物・独立監査資料: 実装

## S2-B3-W4

- 所属ブロック: S2-B3
- 技術課題: 実務での改善効果
- 達成目標: 過適合なく改善を示す
- 入力資料・固定SHA: W3、対照 L4-01。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: fixture
- 再利用: 既存 L4-01 PASS は再測定せず、変更影響時のみ
- 実装処理の流れ: public+holdout
- 変更許可範囲・保全条件: 影響範囲。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S2-B3-W3
- 実行入口: 実務検証
- 試験条件・期待結果: 改善効果
- 成功判定・非退化判定: 非退化
- 失敗分岐: 過適合なら REWORK
- 保存成果物・独立監査資料: 検証原本

## S2-B3-W5

- 所属ブロック: S2-B3
- 技術課題: 実装能力の達成判定
- 達成目標: Stage 2 の実装・Debug が実用できる
- 入力資料・固定SHA: W4。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: 判定
- 再利用: 既存成果
- 実装処理の流れ: 正式 R6 は S4-B5
- 変更許可範囲・保全条件: なし。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S2-B3-W4
- 実行入口: 判定
- 試験条件・期待結果: 実用可能
- 成功判定・非退化判定: B4/B5 へ供給
- 失敗分岐: 不足 REWORK
- 保存成果物・独立監査資料: 供給

## S2-B4-W1

- 所属ブロック: S2-B4
- 技術課題: 自己検証と独立レビューの分離確認
- 達成目標: 残ギャップを特定する
- 入力資料・固定SHA: Lead 採点原本、local-reviewer、completion-gate。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: 製品と evidence
- 再利用: holdout 非搭載
- 実装処理の流れ: 自己と独立を混ぜない
- 変更許可範囲・保全条件: なし。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S2-B3-W5
- 実行入口: 原本再読
- 試験条件・期待結果: 分離が維持される
- 成功判定・非退化判定: W2/W3 入力
- 失敗分岐: 混同があれば REWORK
- 保存成果物・独立監査資料: 分離表

## S2-B4-W2

- 所属ブロック: S2-B4
- 技術課題: 自己検証の成立
- 達成目標: 誤合格を減らす
- 入力資料・固定SHA: W1。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: completion-gate、sandbox-verification
- 再利用: 既存完了証拠優先
- 実装処理の流れ: 公開 PASS 後の自己確認
- 変更許可範囲・保全条件: 所有境界内。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S2-B4-W1
- 実行入口: 契約試験
- 試験条件・期待結果: 誤合格が減る
- 成功判定・非退化判定: 自己検証成立
- 失敗分岐: 公開 PASS だけで止めない
- 保存成果物・独立監査資料: 実装

## S2-B4-W3

- 所属ブロック: S2-B4
- 技術課題: 独立レビューの成立
- 達成目標: MiMo 以外で独立評価する
- 入力資料・固定SHA: W1。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: local-reviewer adapter
- 再利用: 既存 Reviewer
- 実装処理の流れ: MiMo 自己評価を独立合格にしない
- 変更許可範囲・保全条件: 所有境界内。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S2-B4-W1
- 実行入口: 独立評価実行
- 試験条件・期待結果: 独立判定が出る
- 成功判定・非退化判定: 独立レビュー成立
- 失敗分岐: MiMo 採点なら REWORK
- 保存成果物・独立監査資料: 評価原本

## S2-B4-W4

- 所属ブロック: S2-B4
- 技術課題: 誤合格 0 の検証
- 達成目標: 公開 PASS だけで独立合格としない
- 入力資料・固定SHA: W2/W3。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: holdout
- 再利用: 既存 holdout
- 実装処理の流れ: holdout を model workspace に載せない
- 変更許可範囲・保全条件: 影響範囲。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S2-B4-W2 と W3
- 実行入口: 検証
- 試験条件・期待結果: 誤合格 0
- 成功判定・非退化判定: 分離検証
- 失敗分岐: holdout 漏れなら REWORK
- 保存成果物・独立監査資料: 検証原本

## S2-B4-W5

- 所属ブロック: S2-B4
- 技術課題: 自己検証・独立検証の達成判定
- 達成目標: 両方成立
- 入力資料・固定SHA: W4。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: 判定
- 再利用: 既存成果
- 実装処理の流れ: 正式 R7 は S4-B5
- 変更許可範囲・保全条件: なし。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S2-B4-W4
- 実行入口: 判定
- 試験条件・期待結果: 両方成立
- 成功判定・非退化判定: B5/S4-B3 へ供給
- 失敗分岐: 不足 REWORK
- 保存成果物・独立監査資料: 供給

## S2-B5-W1

- 所属ブロック: S2-B5
- 技術課題: 27 PASS と除外原本の保全
- 達成目標: 合格 dir を再測定しない
- 入力資料・固定SHA: 実務試験一覧。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: evidence
- 再利用: 既存 PASS
- 実装処理の流れ: 起動失敗と holdout FAIL を混ぜない
- 変更許可範囲・保全条件: なし。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S1-B8-W2
- 実行入口: 原本再読
- 試験条件・期待結果: 27 PASS 保全
- 成功判定・非退化判定: 残 23 の前提
- 失敗分岐: 原本欠落 BLOCKED
- 保存成果物・独立監査資料: 保全表

## S2-B5-L1-04

- 所属ブロック: S2-B5
- 技術課題: L1-04 の実務検証
- 達成目標: L1-04 の fixture/CASE_SPEC、live、public+holdout、独立採点を揃える
- 入力資料・固定SHA: real-debug-corpus.json の L1-04、runner CASE_SPECS。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: scripts/real-debug-corpus.json、mimo_stage2_practical_l1_runner.py
- 再利用: 既存 corpus と runner。合格済み他 case は再実行しない
- 実装処理の流れ: L1-04 の公開 fixture を作り .git directory を用意し、CASE_SPEC を追加し、dry-run 後に live し、Lead が独立採点する。holdout は model workspace に載せない
- 変更許可範囲・保全条件: 当該 fixture と CASE_SPEC のみ。合格済み fixture は変えない。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S2-B5-W1 および Stage 1 完成。9B 排他
- 実行入口: python3 runtime/mimo_stage2_practical_l1_runner.py --case CASE。未登録 case は先に CASE_SPEC 追加
- 試験条件・期待結果: public PASS かつ holdout PASS かつ source-only
- 成功判定・非退化判定: 有効原本
- 失敗分岐: 起動失敗は評価対象外。FAIL は REWORK。合格 dir 再測定禁止
- 保存成果物・独立監査資料: L1-04 evidence dir と independent_grade

## S2-B5-L1-05

- 所属ブロック: S2-B5
- 技術課題: L1-05 の実務検証
- 達成目標: L1-05 の fixture/CASE_SPEC、live、public+holdout、独立採点を揃える
- 入力資料・固定SHA: real-debug-corpus.json の L1-05、runner CASE_SPECS。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: scripts/real-debug-corpus.json、mimo_stage2_practical_l1_runner.py
- 再利用: 既存 corpus と runner。合格済み他 case は再実行しない
- 実装処理の流れ: L1-05 の公開 fixture を作り .git directory を用意し、CASE_SPEC を追加し、dry-run 後に live し、Lead が独立採点する。holdout は model workspace に載せない
- 変更許可範囲・保全条件: 当該 fixture と CASE_SPEC のみ。合格済み fixture は変えない。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S2-B5-W1 および Stage 1 完成。9B 排他
- 実行入口: python3 runtime/mimo_stage2_practical_l1_runner.py --case CASE。未登録 case は先に CASE_SPEC 追加
- 試験条件・期待結果: public PASS かつ holdout PASS かつ source-only
- 成功判定・非退化判定: 有効原本
- 失敗分岐: 起動失敗は評価対象外。FAIL は REWORK。合格 dir 再測定禁止
- 保存成果物・独立監査資料: L1-05 evidence dir と independent_grade

## S2-B5-L1-06

- 所属ブロック: S2-B5
- 技術課題: L1-06 の実務検証
- 達成目標: L1-06 の fixture/CASE_SPEC、live、public+holdout、独立採点を揃える
- 入力資料・固定SHA: real-debug-corpus.json の L1-06、runner CASE_SPECS。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: scripts/real-debug-corpus.json、mimo_stage2_practical_l1_runner.py
- 再利用: 既存 corpus と runner。合格済み他 case は再実行しない
- 実装処理の流れ: L1-06 の公開 fixture を作り .git directory を用意し、CASE_SPEC を追加し、dry-run 後に live し、Lead が独立採点する。holdout は model workspace に載せない
- 変更許可範囲・保全条件: 当該 fixture と CASE_SPEC のみ。合格済み fixture は変えない。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S2-B5-W1 および Stage 1 完成。9B 排他
- 実行入口: python3 runtime/mimo_stage2_practical_l1_runner.py --case CASE。未登録 case は先に CASE_SPEC 追加
- 試験条件・期待結果: public PASS かつ holdout PASS かつ source-only
- 成功判定・非退化判定: 有効原本
- 失敗分岐: 起動失敗は評価対象外。FAIL は REWORK。合格 dir 再測定禁止
- 保存成果物・独立監査資料: L1-06 evidence dir と independent_grade

## S2-B5-L1-07

- 所属ブロック: S2-B5
- 技術課題: L1-07 の実務検証
- 達成目標: L1-07 の fixture/CASE_SPEC、live、public+holdout、独立採点を揃える
- 入力資料・固定SHA: real-debug-corpus.json の L1-07、runner CASE_SPECS。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: scripts/real-debug-corpus.json、mimo_stage2_practical_l1_runner.py
- 再利用: 既存 corpus と runner。合格済み他 case は再実行しない
- 実装処理の流れ: L1-07 の公開 fixture を作り .git directory を用意し、CASE_SPEC を追加し、dry-run 後に live し、Lead が独立採点する。holdout は model workspace に載せない
- 変更許可範囲・保全条件: 当該 fixture と CASE_SPEC のみ。合格済み fixture は変えない。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S2-B5-W1 および Stage 1 完成。9B 排他
- 実行入口: python3 runtime/mimo_stage2_practical_l1_runner.py --case CASE。未登録 case は先に CASE_SPEC 追加
- 試験条件・期待結果: public PASS かつ holdout PASS かつ source-only
- 成功判定・非退化判定: 有効原本
- 失敗分岐: 起動失敗は評価対象外。FAIL は REWORK。合格 dir 再測定禁止
- 保存成果物・独立監査資料: L1-07 evidence dir と independent_grade

## S2-B5-L1-08

- 所属ブロック: S2-B5
- 技術課題: L1-08 の実務検証
- 達成目標: L1-08 の fixture/CASE_SPEC、live、public+holdout、独立採点を揃える
- 入力資料・固定SHA: real-debug-corpus.json の L1-08、runner CASE_SPECS。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: scripts/real-debug-corpus.json、mimo_stage2_practical_l1_runner.py
- 再利用: 既存 corpus と runner。合格済み他 case は再実行しない
- 実装処理の流れ: L1-08 の公開 fixture を作り .git directory を用意し、CASE_SPEC を追加し、dry-run 後に live し、Lead が独立採点する。holdout は model workspace に載せない
- 変更許可範囲・保全条件: 当該 fixture と CASE_SPEC のみ。合格済み fixture は変えない。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S2-B5-W1 および Stage 1 完成。9B 排他
- 実行入口: python3 runtime/mimo_stage2_practical_l1_runner.py --case CASE。未登録 case は先に CASE_SPEC 追加
- 試験条件・期待結果: public PASS かつ holdout PASS かつ source-only
- 成功判定・非退化判定: 有効原本
- 失敗分岐: 起動失敗は評価対象外。FAIL は REWORK。合格 dir 再測定禁止
- 保存成果物・独立監査資料: L1-08 evidence dir と independent_grade

## S2-B5-L1-09

- 所属ブロック: S2-B5
- 技術課題: L1-09 の実務検証
- 達成目標: L1-09 の fixture/CASE_SPEC、live、public+holdout、独立採点を揃える
- 入力資料・固定SHA: real-debug-corpus.json の L1-09、runner CASE_SPECS。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: scripts/real-debug-corpus.json、mimo_stage2_practical_l1_runner.py
- 再利用: 既存 corpus と runner。合格済み他 case は再実行しない
- 実装処理の流れ: L1-09 の公開 fixture を作り .git directory を用意し、CASE_SPEC を追加し、dry-run 後に live し、Lead が独立採点する。holdout は model workspace に載せない
- 変更許可範囲・保全条件: 当該 fixture と CASE_SPEC のみ。合格済み fixture は変えない。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S2-B5-W1 および Stage 1 完成。9B 排他
- 実行入口: python3 runtime/mimo_stage2_practical_l1_runner.py --case CASE。未登録 case は先に CASE_SPEC 追加
- 試験条件・期待結果: public PASS かつ holdout PASS かつ source-only
- 成功判定・非退化判定: 有効原本
- 失敗分岐: 起動失敗は評価対象外。FAIL は REWORK。合格 dir 再測定禁止
- 保存成果物・独立監査資料: L1-09 evidence dir と independent_grade

## S2-B5-L1-10

- 所属ブロック: S2-B5
- 技術課題: L1-10 の実務検証
- 達成目標: L1-10 の fixture/CASE_SPEC、live、public+holdout、独立採点を揃える
- 入力資料・固定SHA: real-debug-corpus.json の L1-10、runner CASE_SPECS。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: scripts/real-debug-corpus.json、mimo_stage2_practical_l1_runner.py
- 再利用: 既存 corpus と runner。合格済み他 case は再実行しない
- 実装処理の流れ: L1-10 の公開 fixture を作り .git directory を用意し、CASE_SPEC を追加し、dry-run 後に live し、Lead が独立採点する。holdout は model workspace に載せない
- 変更許可範囲・保全条件: 当該 fixture と CASE_SPEC のみ。合格済み fixture は変えない。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S2-B5-W1 および Stage 1 完成。9B 排他
- 実行入口: python3 runtime/mimo_stage2_practical_l1_runner.py --case CASE。未登録 case は先に CASE_SPEC 追加
- 試験条件・期待結果: public PASS かつ holdout PASS かつ source-only
- 成功判定・非退化判定: 有効原本
- 失敗分岐: 起動失敗は評価対象外。FAIL は REWORK。合格 dir 再測定禁止
- 保存成果物・独立監査資料: L1-10 evidence dir と independent_grade

## S2-B5-L4-05

- 所属ブロック: S2-B5
- 技術課題: L4-05 の実務検証
- 達成目標: L4-05 の fixture/CASE_SPEC、live、public+holdout、独立採点を揃える
- 入力資料・固定SHA: real-debug-corpus.json の L4-05、runner CASE_SPECS。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: scripts/real-debug-corpus.json、mimo_stage2_practical_l1_runner.py
- 再利用: 既存 corpus と runner。合格済み他 case は再実行しない
- 実装処理の流れ: L4-05 の公開 fixture を作り .git directory を用意し、CASE_SPEC を追加し、dry-run 後に live し、Lead が独立採点する。holdout は model workspace に載せない
- 変更許可範囲・保全条件: 当該 fixture と CASE_SPEC のみ。合格済み fixture は変えない。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S2-B5-W1 および Stage 1 完成。9B 排他
- 実行入口: python3 runtime/mimo_stage2_practical_l1_runner.py --case CASE。未登録 case は先に CASE_SPEC 追加
- 試験条件・期待結果: public PASS かつ holdout PASS かつ source-only
- 成功判定・非退化判定: 有効原本
- 失敗分岐: 起動失敗は評価対象外。FAIL は REWORK。合格 dir 再測定禁止
- 保存成果物・独立監査資料: L4-05 evidence dir と independent_grade

## S2-B5-L4-06

- 所属ブロック: S2-B5
- 技術課題: L4-06 の実務検証
- 達成目標: L4-06 の fixture/CASE_SPEC、live、public+holdout、独立採点を揃える
- 入力資料・固定SHA: real-debug-corpus.json の L4-06、runner CASE_SPECS。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: scripts/real-debug-corpus.json、mimo_stage2_practical_l1_runner.py
- 再利用: 既存 corpus と runner。合格済み他 case は再実行しない
- 実装処理の流れ: L4-06 の公開 fixture を作り .git directory を用意し、CASE_SPEC を追加し、dry-run 後に live し、Lead が独立採点する。holdout は model workspace に載せない
- 変更許可範囲・保全条件: 当該 fixture と CASE_SPEC のみ。合格済み fixture は変えない。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S2-B5-W1 および Stage 1 完成。9B 排他
- 実行入口: python3 runtime/mimo_stage2_practical_l1_runner.py --case CASE。未登録 case は先に CASE_SPEC 追加
- 試験条件・期待結果: public PASS かつ holdout PASS かつ source-only
- 成功判定・非退化判定: 有効原本
- 失敗分岐: 起動失敗は評価対象外。FAIL は REWORK。合格 dir 再測定禁止
- 保存成果物・独立監査資料: L4-06 evidence dir と independent_grade

## S2-B5-L4-07

- 所属ブロック: S2-B5
- 技術課題: L4-07 の実務検証
- 達成目標: L4-07 の fixture/CASE_SPEC、live、public+holdout、独立採点を揃える
- 入力資料・固定SHA: real-debug-corpus.json の L4-07、runner CASE_SPECS。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: scripts/real-debug-corpus.json、mimo_stage2_practical_l1_runner.py
- 再利用: 既存 corpus と runner。合格済み他 case は再実行しない
- 実装処理の流れ: L4-07 の公開 fixture を作り .git directory を用意し、CASE_SPEC を追加し、dry-run 後に live し、Lead が独立採点する。holdout は model workspace に載せない
- 変更許可範囲・保全条件: 当該 fixture と CASE_SPEC のみ。合格済み fixture は変えない。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S2-B5-W1 および Stage 1 完成。9B 排他
- 実行入口: python3 runtime/mimo_stage2_practical_l1_runner.py --case CASE。未登録 case は先に CASE_SPEC 追加
- 試験条件・期待結果: public PASS かつ holdout PASS かつ source-only
- 成功判定・非退化判定: 有効原本
- 失敗分岐: 起動失敗は評価対象外。FAIL は REWORK。合格 dir 再測定禁止
- 保存成果物・独立監査資料: L4-07 evidence dir と independent_grade

## S2-B5-L4-08

- 所属ブロック: S2-B5
- 技術課題: L4-08 の実務検証
- 達成目標: L4-08 の fixture/CASE_SPEC、live、public+holdout、独立採点を揃える
- 入力資料・固定SHA: real-debug-corpus.json の L4-08、runner CASE_SPECS。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: scripts/real-debug-corpus.json、mimo_stage2_practical_l1_runner.py
- 再利用: 既存 corpus と runner。合格済み他 case は再実行しない
- 実装処理の流れ: L4-08 の公開 fixture を作り .git directory を用意し、CASE_SPEC を追加し、dry-run 後に live し、Lead が独立採点する。holdout は model workspace に載せない
- 変更許可範囲・保全条件: 当該 fixture と CASE_SPEC のみ。合格済み fixture は変えない。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S2-B5-W1 および Stage 1 完成。9B 排他
- 実行入口: python3 runtime/mimo_stage2_practical_l1_runner.py --case CASE。未登録 case は先に CASE_SPEC 追加
- 試験条件・期待結果: public PASS かつ holdout PASS かつ source-only
- 成功判定・非退化判定: 有効原本
- 失敗分岐: 起動失敗は評価対象外。FAIL は REWORK。合格 dir 再測定禁止
- 保存成果物・独立監査資料: L4-08 evidence dir と independent_grade

## S2-B5-L4-09

- 所属ブロック: S2-B5
- 技術課題: L4-09 の実務検証
- 達成目標: L4-09 の fixture/CASE_SPEC、live、public+holdout、独立採点を揃える
- 入力資料・固定SHA: real-debug-corpus.json の L4-09、runner CASE_SPECS。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: scripts/real-debug-corpus.json、mimo_stage2_practical_l1_runner.py
- 再利用: 既存 corpus と runner。合格済み他 case は再実行しない
- 実装処理の流れ: L4-09 の公開 fixture を作り .git directory を用意し、CASE_SPEC を追加し、dry-run 後に live し、Lead が独立採点する。holdout は model workspace に載せない
- 変更許可範囲・保全条件: 当該 fixture と CASE_SPEC のみ。合格済み fixture は変えない。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S2-B5-W1 および Stage 1 完成。9B 排他
- 実行入口: python3 runtime/mimo_stage2_practical_l1_runner.py --case CASE。未登録 case は先に CASE_SPEC 追加
- 試験条件・期待結果: public PASS かつ holdout PASS かつ source-only
- 成功判定・非退化判定: 有効原本
- 失敗分岐: 起動失敗は評価対象外。FAIL は REWORK。合格 dir 再測定禁止
- 保存成果物・独立監査資料: L4-09 evidence dir と independent_grade

## S2-B5-L4-10

- 所属ブロック: S2-B5
- 技術課題: L4-10 の実務検証
- 達成目標: L4-10 の fixture/CASE_SPEC、live、public+holdout、独立採点を揃える
- 入力資料・固定SHA: real-debug-corpus.json の L4-10、runner CASE_SPECS。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: scripts/real-debug-corpus.json、mimo_stage2_practical_l1_runner.py
- 再利用: 既存 corpus と runner。合格済み他 case は再実行しない
- 実装処理の流れ: L4-10 の公開 fixture を作り .git directory を用意し、CASE_SPEC を追加し、dry-run 後に live し、Lead が独立採点する。holdout は model workspace に載せない
- 変更許可範囲・保全条件: 当該 fixture と CASE_SPEC のみ。合格済み fixture は変えない。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S2-B5-W1 および Stage 1 完成。9B 排他
- 実行入口: python3 runtime/mimo_stage2_practical_l1_runner.py --case CASE。未登録 case は先に CASE_SPEC 追加
- 試験条件・期待結果: public PASS かつ holdout PASS かつ source-only
- 成功判定・非退化判定: 有効原本
- 失敗分岐: 起動失敗は評価対象外。FAIL は REWORK。合格 dir 再測定禁止
- 保存成果物・独立監査資料: L4-10 evidence dir と independent_grade

## S2-B5-L5-01

- 所属ブロック: S2-B5
- 技術課題: L5-01 の実務検証
- 達成目標: L5-01 の fixture/CASE_SPEC、live、public+holdout、独立採点を揃える
- 入力資料・固定SHA: real-debug-corpus.json の L5-01、runner CASE_SPECS。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: scripts/real-debug-corpus.json、mimo_stage2_practical_l1_runner.py
- 再利用: 既存 corpus と runner。合格済み他 case は再実行しない
- 実装処理の流れ: L5-01 の公開 fixture を作り .git directory を用意し、CASE_SPEC を追加し、dry-run 後に live し、Lead が独立採点する。holdout は model workspace に載せない
- 変更許可範囲・保全条件: 当該 fixture と CASE_SPEC のみ。合格済み fixture は変えない。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S2-B5-W1 および Stage 1 完成。9B 排他
- 実行入口: python3 runtime/mimo_stage2_practical_l1_runner.py --case CASE。未登録 case は先に CASE_SPEC 追加
- 試験条件・期待結果: public PASS かつ holdout PASS かつ source-only
- 成功判定・非退化判定: 有効原本
- 失敗分岐: 起動失敗は評価対象外。FAIL は REWORK。合格 dir 再測定禁止
- 保存成果物・独立監査資料: L5-01 evidence dir と independent_grade

## S2-B5-L5-02

- 所属ブロック: S2-B5
- 技術課題: L5-02 の実務検証
- 達成目標: L5-02 の fixture/CASE_SPEC、live、public+holdout、独立採点を揃える
- 入力資料・固定SHA: real-debug-corpus.json の L5-02、runner CASE_SPECS。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: scripts/real-debug-corpus.json、mimo_stage2_practical_l1_runner.py
- 再利用: 既存 corpus と runner。合格済み他 case は再実行しない
- 実装処理の流れ: L5-02 の公開 fixture を作り .git directory を用意し、CASE_SPEC を追加し、dry-run 後に live し、Lead が独立採点する。holdout は model workspace に載せない
- 変更許可範囲・保全条件: 当該 fixture と CASE_SPEC のみ。合格済み fixture は変えない。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S2-B5-W1 および Stage 1 完成。9B 排他
- 実行入口: python3 runtime/mimo_stage2_practical_l1_runner.py --case CASE。未登録 case は先に CASE_SPEC 追加
- 試験条件・期待結果: public PASS かつ holdout PASS かつ source-only
- 成功判定・非退化判定: 有効原本
- 失敗分岐: 起動失敗は評価対象外。FAIL は REWORK。合格 dir 再測定禁止
- 保存成果物・独立監査資料: L5-02 evidence dir と independent_grade

## S2-B5-L5-03

- 所属ブロック: S2-B5
- 技術課題: L5-03 の実務検証
- 達成目標: L5-03 の fixture/CASE_SPEC、live、public+holdout、独立採点を揃える
- 入力資料・固定SHA: real-debug-corpus.json の L5-03、runner CASE_SPECS。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: scripts/real-debug-corpus.json、mimo_stage2_practical_l1_runner.py
- 再利用: 既存 corpus と runner。合格済み他 case は再実行しない
- 実装処理の流れ: L5-03 の公開 fixture を作り .git directory を用意し、CASE_SPEC を追加し、dry-run 後に live し、Lead が独立採点する。holdout は model workspace に載せない
- 変更許可範囲・保全条件: 当該 fixture と CASE_SPEC のみ。合格済み fixture は変えない。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S2-B5-W1 および Stage 1 完成。9B 排他
- 実行入口: python3 runtime/mimo_stage2_practical_l1_runner.py --case CASE。未登録 case は先に CASE_SPEC 追加
- 試験条件・期待結果: public PASS かつ holdout PASS かつ source-only
- 成功判定・非退化判定: 有効原本
- 失敗分岐: 起動失敗は評価対象外。FAIL は REWORK。合格 dir 再測定禁止
- 保存成果物・独立監査資料: L5-03 evidence dir と independent_grade

## S2-B5-L5-04

- 所属ブロック: S2-B5
- 技術課題: L5-04 の実務検証
- 達成目標: L5-04 の fixture/CASE_SPEC、live、public+holdout、独立採点を揃える
- 入力資料・固定SHA: real-debug-corpus.json の L5-04、runner CASE_SPECS。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: scripts/real-debug-corpus.json、mimo_stage2_practical_l1_runner.py
- 再利用: 既存 corpus と runner。合格済み他 case は再実行しない
- 実装処理の流れ: L5-04 の公開 fixture を作り .git directory を用意し、CASE_SPEC を追加し、dry-run 後に live し、Lead が独立採点する。holdout は model workspace に載せない
- 変更許可範囲・保全条件: 当該 fixture と CASE_SPEC のみ。合格済み fixture は変えない。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S2-B5-W1 および Stage 1 完成。9B 排他
- 実行入口: python3 runtime/mimo_stage2_practical_l1_runner.py --case CASE。未登録 case は先に CASE_SPEC 追加
- 試験条件・期待結果: public PASS かつ holdout PASS かつ source-only
- 成功判定・非退化判定: 有効原本
- 失敗分岐: 起動失敗は評価対象外。FAIL は REWORK。合格 dir 再測定禁止
- 保存成果物・独立監査資料: L5-04 evidence dir と independent_grade

## S2-B5-L5-05

- 所属ブロック: S2-B5
- 技術課題: L5-05 の実務検証
- 達成目標: L5-05 の fixture/CASE_SPEC、live、public+holdout、独立採点を揃える
- 入力資料・固定SHA: real-debug-corpus.json の L5-05、runner CASE_SPECS。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: scripts/real-debug-corpus.json、mimo_stage2_practical_l1_runner.py
- 再利用: 既存 corpus と runner。合格済み他 case は再実行しない
- 実装処理の流れ: L5-05 の公開 fixture を作り .git directory を用意し、CASE_SPEC を追加し、dry-run 後に live し、Lead が独立採点する。holdout は model workspace に載せない
- 変更許可範囲・保全条件: 当該 fixture と CASE_SPEC のみ。合格済み fixture は変えない。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S2-B5-W1 および Stage 1 完成。9B 排他
- 実行入口: python3 runtime/mimo_stage2_practical_l1_runner.py --case CASE。未登録 case は先に CASE_SPEC 追加
- 試験条件・期待結果: public PASS かつ holdout PASS かつ source-only
- 成功判定・非退化判定: 有効原本
- 失敗分岐: 起動失敗は評価対象外。FAIL は REWORK。合格 dir 再測定禁止
- 保存成果物・独立監査資料: L5-05 evidence dir と independent_grade

## S2-B5-L5-06

- 所属ブロック: S2-B5
- 技術課題: L5-06 の実務検証
- 達成目標: L5-06 の fixture/CASE_SPEC、live、public+holdout、独立採点を揃える
- 入力資料・固定SHA: real-debug-corpus.json の L5-06、runner CASE_SPECS。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: scripts/real-debug-corpus.json、mimo_stage2_practical_l1_runner.py
- 再利用: 既存 corpus と runner。合格済み他 case は再実行しない
- 実装処理の流れ: L5-06 の公開 fixture を作り .git directory を用意し、CASE_SPEC を追加し、dry-run 後に live し、Lead が独立採点する。holdout は model workspace に載せない
- 変更許可範囲・保全条件: 当該 fixture と CASE_SPEC のみ。合格済み fixture は変えない。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S2-B5-W1 および Stage 1 完成。9B 排他
- 実行入口: python3 runtime/mimo_stage2_practical_l1_runner.py --case CASE。未登録 case は先に CASE_SPEC 追加
- 試験条件・期待結果: public PASS かつ holdout PASS かつ source-only
- 成功判定・非退化判定: 有効原本
- 失敗分岐: 起動失敗は評価対象外。FAIL は REWORK。合格 dir 再測定禁止
- 保存成果物・独立監査資料: L5-06 evidence dir と independent_grade

## S2-B5-L5-07

- 所属ブロック: S2-B5
- 技術課題: L5-07 の実務検証
- 達成目標: L5-07 の fixture/CASE_SPEC、live、public+holdout、独立採点を揃える
- 入力資料・固定SHA: real-debug-corpus.json の L5-07、runner CASE_SPECS。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: scripts/real-debug-corpus.json、mimo_stage2_practical_l1_runner.py
- 再利用: 既存 corpus と runner。合格済み他 case は再実行しない
- 実装処理の流れ: L5-07 の公開 fixture を作り .git directory を用意し、CASE_SPEC を追加し、dry-run 後に live し、Lead が独立採点する。holdout は model workspace に載せない
- 変更許可範囲・保全条件: 当該 fixture と CASE_SPEC のみ。合格済み fixture は変えない。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S2-B5-W1 および Stage 1 完成。9B 排他
- 実行入口: python3 runtime/mimo_stage2_practical_l1_runner.py --case CASE。未登録 case は先に CASE_SPEC 追加
- 試験条件・期待結果: public PASS かつ holdout PASS かつ source-only
- 成功判定・非退化判定: 有効原本
- 失敗分岐: 起動失敗は評価対象外。FAIL は REWORK。合格 dir 再測定禁止
- 保存成果物・独立監査資料: L5-07 evidence dir と independent_grade

## S2-B5-L5-08

- 所属ブロック: S2-B5
- 技術課題: L5-08 の実務検証
- 達成目標: L5-08 の fixture/CASE_SPEC、live、public+holdout、独立採点を揃える
- 入力資料・固定SHA: real-debug-corpus.json の L5-08、runner CASE_SPECS。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: scripts/real-debug-corpus.json、mimo_stage2_practical_l1_runner.py
- 再利用: 既存 corpus と runner。合格済み他 case は再実行しない
- 実装処理の流れ: L5-08 の公開 fixture を作り .git directory を用意し、CASE_SPEC を追加し、dry-run 後に live し、Lead が独立採点する。holdout は model workspace に載せない
- 変更許可範囲・保全条件: 当該 fixture と CASE_SPEC のみ。合格済み fixture は変えない。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S2-B5-W1 および Stage 1 完成。9B 排他
- 実行入口: python3 runtime/mimo_stage2_practical_l1_runner.py --case CASE。未登録 case は先に CASE_SPEC 追加
- 試験条件・期待結果: public PASS かつ holdout PASS かつ source-only
- 成功判定・非退化判定: 有効原本
- 失敗分岐: 起動失敗は評価対象外。FAIL は REWORK。合格 dir 再測定禁止
- 保存成果物・独立監査資料: L5-08 evidence dir と independent_grade

## S2-B5-L5-09

- 所属ブロック: S2-B5
- 技術課題: L5-09 の実務検証
- 達成目標: L5-09 の fixture/CASE_SPEC、live、public+holdout、独立採点を揃える
- 入力資料・固定SHA: real-debug-corpus.json の L5-09、runner CASE_SPECS。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: scripts/real-debug-corpus.json、mimo_stage2_practical_l1_runner.py
- 再利用: 既存 corpus と runner。合格済み他 case は再実行しない
- 実装処理の流れ: L5-09 の公開 fixture を作り .git directory を用意し、CASE_SPEC を追加し、dry-run 後に live し、Lead が独立採点する。holdout は model workspace に載せない
- 変更許可範囲・保全条件: 当該 fixture と CASE_SPEC のみ。合格済み fixture は変えない。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S2-B5-W1 および Stage 1 完成。9B 排他
- 実行入口: python3 runtime/mimo_stage2_practical_l1_runner.py --case CASE。未登録 case は先に CASE_SPEC 追加
- 試験条件・期待結果: public PASS かつ holdout PASS かつ source-only
- 成功判定・非退化判定: 有効原本
- 失敗分岐: 起動失敗は評価対象外。FAIL は REWORK。合格 dir 再測定禁止
- 保存成果物・独立監査資料: L5-09 evidence dir と independent_grade

## S2-B5-L5-10

- 所属ブロック: S2-B5
- 技術課題: L5-10 の実務検証
- 達成目標: L5-10 の fixture/CASE_SPEC、live、public+holdout、独立採点を揃える
- 入力資料・固定SHA: real-debug-corpus.json の L5-10、runner CASE_SPECS。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: scripts/real-debug-corpus.json、mimo_stage2_practical_l1_runner.py
- 再利用: 既存 corpus と runner。合格済み他 case は再実行しない
- 実装処理の流れ: L5-10 の公開 fixture を作り .git directory を用意し、CASE_SPEC を追加し、dry-run 後に live し、Lead が独立採点する。holdout は model workspace に載せない
- 変更許可範囲・保全条件: 当該 fixture と CASE_SPEC のみ。合格済み fixture は変えない。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S2-B5-W1 および Stage 1 完成。9B 排他
- 実行入口: python3 runtime/mimo_stage2_practical_l1_runner.py --case CASE。未登録 case は先に CASE_SPEC 追加
- 試験条件・期待結果: public PASS かつ holdout PASS かつ source-only
- 成功判定・非退化判定: 有効原本
- 失敗分岐: 起動失敗は評価対象外。FAIL は REWORK。合格 dir 再測定禁止
- 保存成果物・独立監査資料: L5-10 evidence dir と independent_grade

## S2-B6-W1

- 所属ブロック: S2-B6
- 技術課題: 関数単位差分表の固定
- 達成目標: 製品再利用・vendor 再利用・最小適合・重複除去を判定する
- 入力資料・固定SHA: 製品と vendor の compiler/registry/budgets、preflight、bridge、compose、LSP、tool runtime。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: 列挙 13 資産
- 再利用: role-runtime-budgets は一致済み。compiler/registry は不一致
- 実装処理の流れ: 関数単位で採否を書く。一括上書き禁止。dirty 分類
- 変更許可範囲・保全条件: 計画のみ。今回統合しない。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S2-B1〜B5
- 実行入口: 差分読取
- 試験条件・期待結果: 13 資産の採否が埋まる
- 成功判定・非退化判定: 差分表固定
- 失敗分岐: 未読ファイルがあれば REWORK
- 保存成果物・独立監査資料: 差分表

## S2-B6-W2

- 所属ブロック: S2-B6
- 技術課題: 所有境界に沿った最小統合
- 達成目標: 実証済み機能を受け渡す
- 入力資料・固定SHA: W1 差分表。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: 製品と AI Core
- 再利用: 既存責務
- 実装処理の流れ: 統合順序どおり最小反映。dirty 一括 commit なし
- 変更許可範囲・保全条件: 必要変更のみ。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S2-B6-W1
- 実行入口: 統合
- 試験条件・期待結果: 境界どおり動く
- 成功判定・非退化判定: 統合完了
- 失敗分岐: 境界違反なら REWORK
- 保存成果物・独立監査資料: 統合差分

## S2-B6-W3

- 所属ブロック: S2-B6
- 技術課題: 統合後の実効性検証
- 達成目標: 統合後も効果が残る
- 入力資料・固定SHA: W2。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: 契約試験
- 再利用: 既存契約試験
- 実装処理の流れ: 合格済み live は再実行しない
- 変更許可範囲・保全条件: 影響範囲。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S2-B6-W2
- 実行入口: focused tests
- 試験条件・期待結果: 実効性維持
- 成功判定・非退化判定: 検証完了
- 失敗分岐: 退化なら REWORK
- 保存成果物・独立監査資料: 試験結果

## S2-B6-W4

- 所属ブロック: S2-B6
- 技術課題: 統合の達成判定
- 達成目標: 所有境界に沿った反映と実効性
- 入力資料・固定SHA: W3。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: 判定
- 再利用: 既存成果
- 実装処理の流れ: S3 へ供給
- 変更許可範囲・保全条件: なし。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S2-B6-W3
- 実行入口: 判定
- 試験条件・期待結果: 統合完成
- 成功判定・非退化判定: 達成
- 失敗分岐: 不足 REWORK
- 保存成果物・独立監査資料: 供給

## S2-B7-W1

- 所属ブロック: S2-B7
- 技術課題: 外部調査資産の再利用
- 達成目標: 残ギャップを特定する
- 入力資料・固定SHA: researcher adapter、evidence-search、COLLECT_ONLY。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: 製品 D3
- 再利用: 既存 COLLECT_ONLY。新 RAG なし
- 実装処理の流れ: 未実施を確認
- 変更許可範囲・保全条件: なし。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S1-B8-W2
- 実行入口: Source 再読
- 試験条件・期待結果: 残ギャップ列挙
- 成功判定・非退化判定: W2 入力
- 失敗分岐: 欠落 BLOCKED
- 保存成果物・独立監査資料: ギャップ表

## S2-B7-W2

- 所属ブロック: S2-B7
- 技術課題: 外部調査の実利用接続
- 達成目標: 一次資料を実利用できる
- 入力資料・固定SHA: W1。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: researcher-work-item-adapter、evidence-search.js、source-verifier.js
- 再利用: 既存経路
- 実装処理の流れ: 版・原文・条件を保持
- 変更許可範囲・保全条件: 所有境界内。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S2-B7-W1
- 実行入口: 契約試験
- 試験条件・期待結果: 一次資料が取れる
- 成功判定・非退化判定: 接続完了
- 失敗分岐: 新基盤なら REWORK
- 保存成果物・独立監査資料: 実装

## S2-B7-W3

- 所属ブロック: S2-B7
- 技術課題: 外部調査の実利用検証
- 達成目標: 版・ライセンス・一次根拠を確認する
- 入力資料・固定SHA: W2。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: 実調査課題
- 再利用: 既存 R4 原条件の前段
- 実装処理の流れ: 正式 R4 は S4-B5
- 変更許可範囲・保全条件: 影響範囲。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S2-B7-W2
- 実行入口: 実利用検証
- 試験条件・期待結果: 根拠付き成果
- 成功判定・非退化判定: 実利用成立
- 失敗分岐: 根拠欠落 REWORK
- 保存成果物・独立監査資料: 検証原本

## S2-B7-W4

- 所属ブロック: S2-B7
- 技術課題: 4B 補助の実利用
- 達成目標: 正式担当を崩さず補助できる
- 入力資料・固定SHA: model-profiles、4B 状態。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: AI Core
- 再利用: 4B は補助
- 実装処理の流れ: 4B 完成を MiMo 前提にしない
- 変更許可範囲・保全条件: 資源制約内。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S2-B7-W1
- 実行入口: 補助実行
- 試験条件・期待結果: 補助結果が回収できる
- 成功判定・非退化判定: 補助成立
- 失敗分岐: 4B unhealthy なら解除条件を記録して BLOCKED 可
- 保存成果物・独立監査資料: 補助記録

## S2-B7-W5

- 所属ブロック: S2-B7
- 技術課題: 外部調査の達成判定
- 達成目標: 外部調査と補助が実務で使える
- 入力資料・固定SHA: W3/W4。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: 判定
- 再利用: 既存成果
- 実装処理の流れ: B4/S4-B3 へ供給
- 変更許可範囲・保全条件: なし。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S2-B7-W3
- 実行入口: 判定
- 試験条件・期待結果: 実用可能
- 成功判定・非退化判定: 達成
- 失敗分岐: 不足 REWORK
- 保存成果物・独立監査資料: 供給

## S2-B8-W1

- 所属ブロック: S2-B8
- 技術課題: 比較課題の固定
- 達成目標: 保存原本から比較課題を選ぶ
- 入力資料・固定SHA: L3-01、L3-03、L4-01、L4-04 原本。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: 実務試験一覧
- 再利用: 既存対照候補。全件再試験しない
- 実装処理の流れ: 実行構成・fixture・oracle・設定・変更影響を照合
- 変更許可範囲・保全条件: なし。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S2-B5 原本
- 実行入口: 原本照合
- 試験条件・期待結果: 比較課題が固定
- 成功判定・非退化判定: W2 入力
- 失敗分岐: 条件不一致なら課題を差し替え
- 保存成果物・独立監査資料: 比較課題表

## S2-B8-W2

- 所属ブロック: S2-B8
- 技術課題: 開発効率の改善
- 達成目標: 品質を落とさず総時間を改善する
- 入力資料・固定SHA: W1。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: Harness receipts、role-runtime-budgets
- 再利用: 既存計測
- 実装処理の流れ: 異課題 wall 比較禁止
- 変更許可範囲・保全条件: 影響範囲。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S2-B8-W1
- 実行入口: 改善実装
- 試験条件・期待結果: 品質維持
- 成功判定・非退化判定: 改善実装
- 失敗分岐: 品質低下なら REWORK
- 保存成果物・独立監査資料: 実装

## S2-B8-W3

- 所属ブロック: S2-B8
- 技術課題: 同品質効率の検証
- 達成目標: 同一課題・同一品質で比較する
- 入力資料・固定SHA: W2、W1 課題。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: 対照原本
- 再利用: 既存原本
- 実装処理の流れ: 不合格版との単純比較禁止
- 変更許可範囲・保全条件: 必要時のみ再測定。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S2-B8-W2
- 実行入口: 同品質比較
- 試験条件・期待結果: 同品質で効率説明
- 成功判定・非退化判定: 実効性
- 失敗分岐: 比較条件不一致なら REWORK
- 保存成果物・独立監査資料: 比較原本

## S2-B8-W4

- 所属ブロック: S2-B8
- 技術課題: 継続判断の改善
- 達成目標: 未達時の停止/継続を改善する
- 入力資料・固定SHA: W1。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: progress-controller、receipt
- 再利用: 既存継続機構
- 実装処理の流れ: Stage 4 Loop と分離
- 変更許可範囲・保全条件: 所有境界内。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S2-B8-W1
- 実行入口: 検証
- 試験条件・期待結果: 継続判断が説明できる
- 成功判定・非退化判定: 改善
- 失敗分岐: Loop と混同なら REWORK
- 保存成果物・独立監査資料: 実装

## S2-B8-W5

- 所属ブロック: S2-B8
- 技術課題: 効率・継続の達成判定
- 達成目標: 改善証拠がある
- 入力資料・固定SHA: W3/W4。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: 判定
- 再利用: 既存成果
- 実装処理の流れ: S3-B3/S4-B2 へ供給
- 変更許可範囲・保全条件: なし。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S2-B8-W3 と W4
- 実行入口: 判定
- 試験条件・期待結果: 証拠あり
- 成功判定・非退化判定: 達成
- 失敗分岐: 不足 REWORK
- 保存成果物・独立監査資料: 供給

## S3-B1-W1

- 所属ブロック: S3-B1
- 技術課題: 隔離接続と製品入口の分離
- 達成目標: 開発接続を E10 と混同しない
- 入力資料・固定SHA: Cursor Lord 18426、製品 MCP。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: bin/debugai.js、mcp/server.mjs
- 再利用: 既存入口
- 実装処理の流れ: 分離を記録
- 変更許可範囲・保全条件: なし。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: Stage 2 実用完成
- 実行入口: 読取
- 試験条件・期待結果: 分離維持
- 成功判定・非退化判定: W2 入力
- 失敗分岐: 混同なら REWORK
- 保存成果物・独立監査資料: 分離記録

## S3-B1-W2

- 所属ブロック: S3-B1
- 技術課題: 既存 Cursor/MCP 入口の接続
- 達成目標: 製品入口から Lord を呼べる
- 入力資料・固定SHA: W1。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: 既存 MCP/CLI
- 再利用: 新アプリなし
- 実装処理の流れ: 入口接続
- 変更許可範囲・保全条件: 認可範囲内。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S3-B1-W1
- 実行入口: 入口試験
- 試験条件・期待結果: 接続できる
- 成功判定・非退化判定: 接続完了
- 失敗分岐: 新アプリ作成なら REWORK
- 保存成果物・独立監査資料: 接続記録

## S3-B1-W3

- 所属ブロック: S3-B1
- 技術課題: 実依頼の投入と成果回収
- 達成目標: 接続だけでなく実回収を示す
- 入力資料・固定SHA: W2。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: 実依頼
- 再利用: 既存入口
- 実装処理の流れ: 成果回収。接続成功だけでは完成にしない
- 変更許可範囲・保全条件: 実利用。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S3-B1-W2
- 実行入口: 実利用
- 試験条件・期待結果: 成果回収
- 成功判定・非退化判定: 実利用成立
- 失敗分岐: 回収不能 REWORK
- 保存成果物・独立監査資料: 回収原本

## S3-B2-W1

- 所属ブロック: S3-B2
- 技術課題: 実依頼と受入条件の固定
- 達成目標: 原条件どおり依頼を確定する
- 入力資料・固定SHA: Master 依頼条件。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: 製品 develop 経路
- 再利用: 既存 API
- 実装処理の流れ: 課題選定
- 変更許可範囲・保全条件: なし。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S3-B1-W3
- 実行入口: 条件固定
- 試験条件・期待結果: 依頼と受入が固定
- 成功判定・非退化判定: W2 入力
- 失敗分岐: 条件不足なら BLOCKED
- 保存成果物・独立監査資料: 依頼票

## S3-B2-W2

- 所属ブロック: S3-B2
- 技術課題: 実依頼の完遂
- 達成目標: 実コードと試験で完遂する
- 入力資料・固定SHA: W1。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: 製品 develop
- 再利用: 既存経路
- 実装処理の流れ: fixture 合格を完遂としない
- 変更許可範囲・保全条件: 実開発。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S3-B2-W1
- 実行入口: 実依頼実行
- 試験条件・期待結果: 実成果
- 成功判定・非退化判定: 完遂
- 失敗分岐: 未完なら REWORK
- 保存成果物・独立監査資料: 成果

## S3-B2-W3

- 所属ブロック: S3-B2
- 技術課題: 完遂の独立検証
- 達成目標: 独立試験で完遂を確認する
- 入力資料・固定SHA: W2。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: 独立試験
- 再利用: 既存検証
- 実装処理の流れ: 自己申告不可
- 変更許可範囲・保全条件: 検証。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S3-B2-W2
- 実行入口: 独立試験
- 試験条件・期待結果: 独立合格
- 成功判定・非退化判定: Stage 3 完遂証拠
- 失敗分岐: 不合格 REWORK
- 保存成果物・独立監査資料: 検証原本

## S3-B3-W1

- 所属ブロック: S3-B3
- 技術課題: 同品質比較課題の固定
- 達成目標: 実用性能の比較条件を固定する
- 入力資料・固定SHA: S3-B2 成果。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: 比較計画
- 再利用: 既存原本優先
- 実装処理の流れ: 異課題比較禁止
- 変更許可範囲・保全条件: なし。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S3-B2-W3
- 実行入口: 条件固定
- 試験条件・期待結果: 条件固定
- 成功判定・非退化判定: W2 入力
- 失敗分岐: 条件不足 REWORK
- 保存成果物・独立監査資料: 条件表

## S3-B3-W2

- 所属ブロック: S3-B3
- 技術課題: 実用性能測定
- 達成目標: 同一依頼・同一品質で測る
- 入力資料・固定SHA: W1。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: 製品計測
- 再利用: 既存計測
- 実装処理の流れ: 品質を落とさない
- 変更許可範囲・保全条件: 測定。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S3-B3-W1
- 実行入口: 測定
- 試験条件・期待結果: 同品質時間
- 成功判定・非退化判定: 測定完了
- 失敗分岐: 品質低下なら不採用
- 保存成果物・独立監査資料: 測定原本

## S3-B3-W3

- 所属ブロック: S3-B3
- 技術課題: Stage 3 実用完成判定
- 達成目標: v1.6 Stage 3 を判定する
- 入力資料・固定SHA: W2、S3-B2。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: 判定
- 再利用: 既存成果
- 実装処理の流れ: D2 の Jev/fern は command-model-gate と decision_inference/fern を品質付きで確認
- 変更許可範囲・保全条件: なし。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S3-B3-W2
- 実行入口: 判定
- 試験条件・期待結果: 実用完成
- 成功判定・非退化判定: Stage 4 開始条件
- 失敗分岐: 未達 REWORK
- 保存成果物・独立監査資料: 判定

## S4-B1-W1

- 所属ブロック: S4-B1
- 技術課題: 既存 Loop の実接続
- 達成目標: Work Graph と Agent Loop を実接続する
- 入力資料・固定SHA: workflow.js、work-graph-execution.js。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: 製品
- 再利用: 既存 Loop。二重 Loop 禁止
- 実装処理の流れ: 別状態正本なし
- 変更許可範囲・保全条件: 製品。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: Stage 3 完成
- 実行入口: 接続
- 試験条件・期待結果: 実接続
- 成功判定・非退化判定: 接続完了
- 失敗分岐: 新基盤なら REWORK
- 保存成果物・独立監査資料: 接続記録

## S4-B1-W2

- 所属ブロック: S4-B1
- 技術課題: Loop 実効性の検証
- 達成目標: 実依存と成果供給を示す
- 入力資料・固定SHA: W1。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: 実 Work
- 再利用: 既存 Graph
- 実装処理の流れ: 成果が積める
- 変更許可範囲・保全条件: 実作業。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S4-B1-W1
- 実行入口: 実効検証
- 試験条件・期待結果: 成果供給
- 成功判定・非退化判定: 実用
- 失敗分岐: 列挙だけでは不可
- 保存成果物・独立監査資料: 検証原本

## S4-B2-W1

- 所属ブロック: S4-B2
- 技術課題: 復帰機構の接続
- 達成目標: 同一 Run 復帰を接続する
- 入力資料・固定SHA: RunAuthority、durable-store、receipt。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: 製品
- 再利用: 既存復帰
- 実装処理の流れ: 未知効果再送禁止
- 変更許可範囲・保全条件: 製品。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S4-B1-W2
- 実行入口: 接続
- 試験条件・期待結果: 復帰経路
- 成功判定・非退化判定: 接続完了
- 失敗分岐: 新正本なら REWORK
- 保存成果物・独立監査資料: 接続

## S4-B2-W2

- 所属ブロック: S4-B2
- 技術課題: 復帰と重複効果 0 の検証
- 達成目標: 原条件で復帰できる
- 入力資料・固定SHA: W1。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: E07/E08/E14 前段
- 再利用: 既存試験
- 実装処理の流れ: 正式受入は S4-B5
- 変更許可範囲・保全条件: 検証。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S4-B2-W1
- 実行入口: 復帰試験
- 試験条件・期待結果: 重複効果 0
- 成功判定・非退化判定: 実用復帰
- 失敗分岐: 失敗 REWORK
- 保存成果物・独立監査資料: 試験原本

## S4-B3-W1

- 所属ブロック: S4-B3
- 技術課題: 独立評価の完成判断接続
- 達成目標: 独立評価を完成判断へつなぐ
- 入力資料・固定SHA: local-reviewer、completion-gate。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: 製品
- 再利用: 既存 gate
- 実装処理の流れ: 自己評価を正式合格にしない
- 変更許可範囲・保全条件: 製品。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S4-B2-W2
- 実行入口: 接続
- 試験条件・期待結果: 独立結果が gate に入る
- 成功判定・非退化判定: 接続完了
- 失敗分岐: 自己評価なら REWORK
- 保存成果物・独立監査資料: 接続

## S4-B3-W2

- 所属ブロック: S4-B3
- 技術課題: 次作業判断の成立
- 達成目標: 独立評価で次作業を選べる
- 入力資料・固定SHA: W1。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: 実 Work
- 再利用: 既存 Loop
- 実装処理の流れ: 次作業判断
- 変更許可範囲・保全条件: 実作業。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S4-B3-W1
- 実行入口: 判断検証
- 試験条件・期待結果: 次作業が独立結果に基づく
- 成功判定・非退化判定: 成立
- 失敗分岐: 人手都度指示依存なら REWORK
- 保存成果物・独立監査資料: 判断記録

## S4-B4-W1

- 所属ブロック: S4-B4
- 技術課題: 正式利用入口
- 達成目標: 正式入口を成立させる
- 入力資料・固定SHA: E10/E11 入口。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: 製品
- 再利用: 既存入口
- 実装処理の流れ: 配備と分離
- 変更許可範囲・保全条件: 認可範囲。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S4-B3-W2
- 実行入口: 入口
- 試験条件・期待結果: 正式入口
- 成功判定・非退化判定: 入口成立
- 失敗分岐: 配備と混同なら REWORK
- 保存成果物・独立監査資料: 入口記録

## S4-B4-W2

- 所属ブロック: S4-B4
- 技術課題: 認可境界の確認
- 達成目標: 認可なしに配備しない
- 入力資料・固定SHA: W1。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: 認可
- 再利用: 既存認可
- 実装処理の流れ: 境界確認
- 変更許可範囲・保全条件: なし。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S4-B4-W1
- 実行入口: 認可確認
- 試験条件・期待結果: 境界明確
- 成功判定・非退化判定: 確認完了
- 失敗分岐: 越権なら BLOCKED
- 保存成果物・独立監査資料: 認可記録

## S4-B4-W3

- 所属ブロック: S4-B4
- 技術課題: 正式配備
- 達成目標: Master 承認後に配備する
- 入力資料・固定SHA: W2、Master 承認。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: compose、Dockerfile
- 再利用: 既存配備
- 実装処理の流れ: 承認なし実施禁止
- 変更許可範囲・保全条件: 本番は承認後。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S4-B4-W2 と Master 承認
- 実行入口: 配備
- 試験条件・期待結果: 配備完了
- 成功判定・非退化判定: 配備
- 失敗分岐: 未承認なら BLOCKED
- 保存成果物・独立監査資料: 配備記録

## S4-B4-W4

- 所属ブロック: S4-B4
- 技術課題: 正式読戻し
- 達成目標: 実 SHA/image/model/設定を読戻す
- 入力資料・固定SHA: W3。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: live-runtime-readback
- 再利用: 既存読戻し
- 実装処理の流れ: G の前段
- 変更許可範囲・保全条件: 読取。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S4-B4-W3
- 実行入口: readback
- 試験条件・期待結果: 読戻し一致
- 成功判定・非退化判定: G 供給
- 失敗分岐: 不一致 REWORK
- 保存成果物・独立監査資料: 読戻し

## S4-B5-W1

- 所属ブロック: S4-B5
- 技術課題: 4 責務と 7 能力の正式受入
- 達成目標: 原条件で正式受入する
- 入力資料・固定SHA: 各能力成果。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: 原試験
- 再利用: 既存成果
- 実装処理の流れ: 途中合格を繰り上げない
- 変更許可範囲・保全条件: 受入。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S4-B4
- 実行入口: 正式受入
- 試験条件・期待結果: 4/4 と 7/7
- 成功判定・非退化判定: 受入
- 失敗分岐: 未達なら該当ブロックへ戻す
- 保存成果物・独立監査資料: 受入記録

## S4-B5-W2

- 所属ブロック: S4-B5
- 技術課題: 16 開発 ID の正式受入
- 達成目標: 16/16 を正式受入する
- 入力資料・固定SHA: 各 ID 成果。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: 原条件
- 再利用: 既存成果
- 実装処理の流れ: F1 は分母外
- 変更許可範囲・保全条件: 受入。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S4-B5-W1
- 実行入口: 正式受入
- 試験条件・期待結果: 16/16
- 成功判定・非退化判定: 受入
- 失敗分岐: 未達 REWORK
- 保存成果物・独立監査資料: 受入記録

## S4-B5-W3

- 所属ブロック: S4-B5
- 技術課題: 原 22 試験の残条件
- 達成目標: E02 保持のまま残試験を実施する
- 入力資料・固定SHA: 原 22。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: 原条件
- 再利用: E02 限定受入保持
- 実装処理の流れ: E09 は原条件維持。競合残なら Master 決裁
- 変更許可範囲・保全条件: 受入。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S4-B5-W2
- 実行入口: 原試験
- 試験条件・期待結果: 22/22
- 成功判定・非退化判定: 受入
- 失敗分岐: 条件緩和禁止
- 保存成果物・独立監査資料: 受入記録

## S4-B5-W4

- 所属ブロック: S4-B5
- 技術課題: A〜G と Lord 正式完成判定
- 達成目標: 原条件を削減せず完成判定する
- 入力資料・固定SHA: W1-W3。計画正本は v1.2。棚卸し基準 `17983807`。
- 対象Repository・ファイル・関数: A〜G
- 再利用: 既存成果
- 実装処理の流れ: 照合記録だけでは完成にしない
- 変更許可範囲・保全条件: 受入。Q4_K_M維持。16/16と27 PASS再測定禁止。CPU 8-11禁止。9B排他。raw CoT永続保存禁止。本番無断変更禁止。dirty 81/83一括commit禁止。
- 先行依存・後続接続: S4-B5-W3
- 実行入口: 正式判定
- 試験条件・期待結果: Lord 正式完成
- 成功判定・非退化判定: 完成
- 失敗分岐: 未達なら完成宣言しない
- 保存成果物・独立監査資料: 完成記録

単発作業件数: 114

## Appendix A — Stage 1 concrete verification supplement (normative)

### A.0 Boundary

S1-B1 through S1-B8 cover A-group reasoning infrastructure only. skill_search/skill_load, repo_map, LSP, Tree-sitter, bash/read/edit/test, MCP, GitHub/PR, Sandbox, PatchService and Reviewer are B-group and deferred to Stage 2+. Tool calls and candidate generation are not Stage 1 reasoning evidence.

### A.1 8t/6t

Reuse saved evidence. If needed, hold model, image, source, payload, seed, temperature, context and budget fixed and change only threads. Compare -t 6 -tb 6 and -t 8 -tb 8; record prompt/cache tokens, TTFT, prefill/decode tok/s, wall, CPU/RSS and completion quality. Accept only same-quality improvement in total problem-solving time.

### A.2 Thinking budget

If thinking_tokens is absent, keep ABSENT. Compare requested budget, claimed_applied, finish_reason, reasoning_content presence/length, final answer, accuracy, wall, prefill/decode and resources; confirm application from telemetry or internal state. Reasoning character count is not token count.

### A.3 Context/KV

Verify fffa347d using git rev-parse --verify fffa347d^{commit}; unresolved means UNKNOWN and stop. Compare native tokenizer/template/cache prompt_n, cache_n, TTFT and prefill/decode. Preserve requirement/source hashes, constraints, evidence/candidate/test refs, unfinished work, identity and profile/template/sampling metadata. Check non-enumerable metadata, empty-summary success, next-round reset and stale RepoMap.

### A.4 Public asset mapping

| Unmet ability | Group/Stage | Public asset/fixed version | License/deps | Harness connection | Minimal change | Verification command/expected value | Measured result | Adopt/reject reason | Rollback/UNKNOWN |
|---|---|---|---|---|---|---|---|---|---|
|  |  |  |  |  |  |  |  |  |  |

### A.5 First three Stage 1 tasks

1. S1-B3-W2: Check existing Gate telemetry for budget/remaining/state; otherwise specify AI Core-owned isolated observation, not a second DebugAI controller.
2. S1-B2-W2: Register quota/cpuset/NUMA/batch/KV/prefill/decode hypotheses against saved t6/t8 evidence; rerun only a necessary one-axis pair.
3. S1-B7-W2: Verify native rendered-token/cache measurements and glue revision before an isolated real-model Context comparison.
