# Lord Stage 2 実務試験一覧 2026-12-19

対象版: Stage 2 live Harness `/tmp/ai-core-mimo-harness` HEAD `a53a4dee56a805ba79490a307630e8d86296371e`。常駐 Cursor Lord Gate `127.0.0.1:18426` / backend `18427` / model `lord`。thinking_tokens は全件 ABSENT。異なる課題の wall を高速化率にしない。

原本: `docs/audit/lord-inventory-20261219/evidence/` および `receipts_index.json`。

## 全実行原本

| evidence dir | case | 分類 | status | public | holdout | source-only | wall s | steps | tools | input | cache_read | output | thinking_tokens | changed |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| `stage2_practical_l1_02_20261219T003938Z` | L1-02 | 独立採点 PASS | Idle | True | True | True | 369.4 | 8 | bash,skill_search,read,edit | 63113 | 54977 | 872 | ABSENT | src/index.cjs |
| `stage2_practical_l1_03_20261219T005804Z` | L1-03 | 独立採点 PASS | Idle | True | True | True | 369.3 | 8 | bash,skill_search,read,edit | 61146 | 53525 | 870 | ABSENT | src/index.cjs |
| `stage2_practical_l1_20261219T003118Z` | L1-01 | 独立採点 PASS | Idle | True | True | True | 425.1 | 9 | bash,skill_search,read,edit | 70560 | 62671 | 1156 | ABSENT | src/index.cjs |
| `stage2_practical_l2_01_20261219T080333Z` | L2-01 | 独立採点 PASS | Idle | True | True | True | 418.8 | 8 | bash,skill_search,skill_load,repo_map,read,edit | 73049 | 69532 | 1481 | ABSENT | src/index.cjs |
| `stage2_practical_l2_02_20261219T081114Z` | L2-02 | 独立採点 PASS | Idle | True | True | True | 325.1 | 8 | bash,skill_search,skill_load,read,edit | 72877 | 69410 | 1126 | ABSENT | src/index.cjs |
| `stage2_practical_l2_03_20261219T081710Z` | L2-03 | 独立採点 PASS | Idle | True | True | True | 605.9 | 10 | bash,skill_search,skill_load,repo_map,read,edit | 99319 | 94482 | 2146 | ABSENT | src/index.cjs |
| `stage2_practical_l2_04_20261219T082742Z` | L2-04 | 独立採点 PASS | Idle | True | True | True | 923.3 | 14 | bash,skill_search,skill_load,repo_map,read,edit,write | 156508 | 151717 | 3343 | ABSENT | src/index.cjs |
| `stage2_practical_l2_05_20261219T084421Z` | L2-05 | 独立採点 PASS | Idle | True | True | True | 941.2 | 12 | bash,skill_search,skill_load,repo_map,read,edit | 128690 | 122608 | 3270 | ABSENT | src/index.cjs |
| `stage2_practical_l2_06_20261219T090023Z` | L2-06 | 独立採点 PASS | Idle | True | True | True | 323.7 | 8 | bash,skill_search,skill_load,repo_map,read,edit | 70969 | 68570 | 1181 | ABSENT | src/index.cjs |
| `stage2_practical_l2_07_20261219T090602Z` | L2-07 | 独立採点 PASS | Idle | True | True | True | 1017.8 | 15 | bash,skill_search,skill_load,repo_map,read,edit,write | 164544 | 159334 | 3392 | ABSENT | src/index.cjs |
| `stage2_practical_l2_08_20261219T092712Z` | L2-08 | 起動前エラー（実務不合格ではない） | - | False | False | False | 1.4 | - | - | - | - | - | ABSENT | - |
| `stage2_practical_l2_08_20261219T092809Z` | L2-08 | 独立採点 PASS | Idle | True | True | True | 311.2 | 7 | bash,glob,read,edit,skill_load | 60076 | 56906 | 1191 | ABSENT | src/index.cjs |
| `stage2_practical_l2_09_20261219T093414Z` | L2-09 | 独立採点 PASS | Idle | True | True | True | 725.0 | 9 | bash,glob,read,edit | 81846 | 79997 | 2764 | ABSENT | src/index.cjs |
| `stage2_practical_l2_10_20261219T094646Z` | L2-10 | 独立採点 PASS | Idle | True | True | True | 197.9 | 7 | bash,glob,read,edit | 54832 | 53699 | 928 | ABSENT | src/index.cjs |
| `stage2_practical_l3_01_20261219T010952Z` | L3-01 | public PASS / holdout FAIL | Idle | True | False | True | 375.6 | 8 | bash,skill_search,read,grep,edit | 62145 | 54296 | 1002 | ABSENT | src/rate.cjs |
| `stage2_practical_l3_01_20261219T110604Z` | L3-01 | 独立採点 PASS | Idle | True | True | True | 350.8 | 8 | read,grep,edit,bash | 73526 | 71029 | 1567 | ABSENT | src/core.cjs |
| `stage2_practical_l3_01_skillload_20261219T012126Z` | - | 評価対象外/未完了原本 | - | None | None | None | - | - | - | - | - | - | ABSENT | - |
| `stage2_practical_l3_02_20261219T014012Z` | L3-02 | 独立採点 PASS | Idle | True | True | True | 529.9 | 6 | skill_search,read,skill_load,bash,edit | 54581 | 45344 | 1590 | ABSENT | src/core.cjs |
| `stage2_practical_l3_03_20261219T015135Z` | L3-03 | 推論エラー終端 | ModelQueryError | False | False | False | 395.4 | 2 | skill_search,read,skill_load | 14855 | 7090 | 198 | ABSENT | - |
| `stage2_practical_l3_03_20261219T020245Z` | L3-03 | public PASS / holdout FAIL | Idle | True | False | True | 639.6 | 8 | skill_search,read,skill_load,bash,edit | 78747 | 67660 | 1662 | ABSENT | src/core.cjs |
| `stage2_practical_l3_03_20261219T111220Z` | L3-03 | 独立採点 PASS | Idle | True | True | True | 1513.5 | 13 | read,bash,glob,edit,skill_search,skill_load | 170173 | 165283 | 6107 | ABSENT | src/core.cjs |
| `stage2_practical_l3_04_20261219T064245Z` | - | 評価対象外/未完了原本 | - | None | None | None | - | - | - | - | - | - | ABSENT | - |
| `stage2_practical_l3_04_20261219T064803Z` | L3-04 | 独立採点 PASS | Idle | True | True | True | 871.7 | 12 | skill_search,repo_map,skill_load,read,bash,edit | 131633 | 124380 | 2861 | ABSENT | src/core.cjs |
| `stage2_practical_l3_04_prefix_20261219T0650Z` | - | 評価対象外/未完了原本 | - | None | None | None | - | - | - | - | - | - | ABSENT | - |
| `stage2_practical_l3_05_20261219T070348Z` | L3-05 | 独立採点 PASS | Idle | True | True | True | 289.8 | 6 | read,bash,edit | 54307 | 52006 | 1166 | ABSENT | src/project.cjs |
| `stage2_practical_l3_05_prefix_20261219T0703Z` | - | 評価対象外/未完了原本 | - | None | None | None | - | - | - | - | - | - | ABSENT | - |
| `stage2_practical_l3_06_20261219T070908Z` | L3-06 | 独立採点 PASS | Idle | True | True | True | 444.8 | 10 | skill_search,repo_map,read,bash,edit,skill_load | 102285 | 97612 | 1461 | ABSENT | src/core.cjs |
| `stage2_practical_l3_06_prefix_20261219T0709Z` | - | 評価対象外/未完了原本 | - | None | None | None | - | - | - | - | - | - | ABSENT | - |
| `stage2_practical_l3_07_20261219T071657Z` | L3-07 | 独立採点 PASS | Idle | True | True | True | 539.8 | 11 | read,bash,skill_search,skill_load,edit | 111603 | 108204 | 2123 | ABSENT | src/repo.cjs |
| `stage2_practical_l3_08_20261219T074113Z` | L3-08 | 独立採点 PASS | Idle | True | True | True | 343.9 | 7 | skill_search,repo_map,skill_load,read,bash,edit | 70007 | 66202 | 1142 | ABSENT | src/core.cjs |
| `stage2_practical_l3_09_20261219T075117Z` | L3-09 | 独立採点 PASS | Idle | True | True | True | 175.7 | 6 | bash,read,edit | 50143 | 48226 | 573 | ABSENT | src/core.cjs |
| `stage2_practical_l3_10_20261219T075513Z` | L3-10 | 独立採点 PASS | Idle | True | True | True | 432.6 | 9 | skill_search,skill_load,read,bash,edit | 91040 | 87466 | 1603 | ABSENT | src/core.cjs |
| `stage2_practical_l4_01_20261219T095046Z` | L4-01 | public PASS / holdout FAIL | Idle | True | False | True | 1035.3 | 10 | bash,read,edit | 119784 | 115090 | 3600 | ABSENT | src/core.cjs,src/delta.cjs |
| `stage2_practical_l4_01_20261219T113909Z` | L4-01 | 推論エラー終端 | ModelQueryError | False | False | True | 569.6 | 7 | bash,read,edit | 68700 | 65004 | 1778 | ABSENT | src/delta.cjs |
| `stage2_practical_l4_01_20261219T115634Z` | L4-01 | 独立採点 PASS | Idle | True | True | True | 1168.6 | 9 | bash,read,grep,edit,skill_search,skill_load | 102852 | 97015 | 4209 | ABSENT | src/core.cjs |
| `stage2_practical_l4_02_20261219T101124Z` | L4-02 | 独立採点 PASS | Idle | True | True | True | 351.4 | 7 | read,bash,edit | 63706 | 61032 | 1452 | ABSENT | src/core.cjs |
| `stage2_practical_l4_03_20261219T102155Z` | L4-03 | 起動前エラー（実務不合格ではない） | - | False | False | False | 5.0 | - | - | - | - | - | ABSENT | - |
| `stage2_practical_l4_03_20261219T102255Z` | L4-03 | 独立採点 PASS | Idle | True | True | True | 576.9 | 11 | read,bash,edit,skill_search,skill_load | 111492 | 106490 | 2184 | ABSENT | src/core.cjs |
| `stage2_practical_l4_04_20261219T103625Z` | L4-04 | 独立採点 PASS | Idle | True | True | True | 716.1 | 6 | read,bash,edit | 63479 | 61015 | 2516 | ABSENT | src/core.cjs |

## corpus 50件の最新有効判定

| case | CASE_SPEC | 最新有効原本 | 最新有効判定 | 再測定禁止 | 残検証 |
|---|---|---|---|---|---|
| L1-01 | あり | `stage2_practical_l1_20261219T003118Z` | PASS public=True holdout=True | 当 dir 再測定禁止 | 正式受入未実施。Stage 2 完成ではない |
| L1-02 | あり | `stage2_practical_l1_02_20261219T003938Z` | PASS public=True holdout=True | 当 dir 再測定禁止 | 正式受入未実施。Stage 2 完成ではない |
| L1-03 | あり | `stage2_practical_l1_03_20261219T005804Z` | PASS public=True holdout=True | 当 dir 再測定禁止 | 正式受入未実施。Stage 2 完成ではない |
| L1-04 | なし | 未実行 | 未実施 | 該当なし | fixture/CASE_SPEC 未作成。live 開始不可 |
| L1-05 | なし | 未実行 | 未実施 | 該当なし | fixture/CASE_SPEC 未作成。live 開始不可 |
| L1-06 | なし | 未実行 | 未実施 | 該当なし | fixture/CASE_SPEC 未作成。live 開始不可 |
| L1-07 | なし | 未実行 | 未実施 | 該当なし | fixture/CASE_SPEC 未作成。live 開始不可 |
| L1-08 | なし | 未実行 | 未実施 | 該当なし | fixture/CASE_SPEC 未作成。live 開始不可 |
| L1-09 | なし | 未実行 | 未実施 | 該当なし | fixture/CASE_SPEC 未作成。live 開始不可 |
| L1-10 | なし | 未実行 | 未実施 | 該当なし | fixture/CASE_SPEC 未作成。live 開始不可 |
| L2-01 | あり | `stage2_practical_l2_01_20261219T080333Z` | PASS public=True holdout=True | 当 dir 再測定禁止 | 正式受入未実施。Stage 2 完成ではない |
| L2-02 | あり | `stage2_practical_l2_02_20261219T081114Z` | PASS public=True holdout=True | 当 dir 再測定禁止 | 正式受入未実施。Stage 2 完成ではない |
| L2-03 | あり | `stage2_practical_l2_03_20261219T081710Z` | PASS public=True holdout=True | 当 dir 再測定禁止 | 正式受入未実施。Stage 2 完成ではない |
| L2-04 | あり | `stage2_practical_l2_04_20261219T082742Z` | PASS public=True holdout=True | 当 dir 再測定禁止 | 正式受入未実施。Stage 2 完成ではない |
| L2-05 | あり | `stage2_practical_l2_05_20261219T084421Z` | PASS public=True holdout=True | 当 dir 再測定禁止 | 正式受入未実施。Stage 2 完成ではない |
| L2-06 | あり | `stage2_practical_l2_06_20261219T090023Z` | PASS public=True holdout=True | 当 dir 再測定禁止 | 正式受入未実施。Stage 2 完成ではない |
| L2-07 | あり | `stage2_practical_l2_07_20261219T090602Z` | PASS public=True holdout=True | 当 dir 再測定禁止 | 正式受入未実施。Stage 2 完成ではない |
| L2-08 | あり | `stage2_practical_l2_08_20261219T092809Z` | PASS public=True holdout=True | 当 dir 再測定禁止 | 正式受入未実施。Stage 2 完成ではない |
| L2-09 | あり | `stage2_practical_l2_09_20261219T093414Z` | PASS public=True holdout=True | 当 dir 再測定禁止 | 正式受入未実施。Stage 2 完成ではない |
| L2-10 | あり | `stage2_practical_l2_10_20261219T094646Z` | PASS public=True holdout=True | 当 dir 再測定禁止 | 正式受入未実施。Stage 2 完成ではない |
| L3-01 | あり | `stage2_practical_l3_01_20261219T110604Z` | PASS public=True holdout=True | 当 dir 再測定禁止 | 正式受入未実施。Stage 2 完成ではない |
| L3-02 | あり | `stage2_practical_l3_02_20261219T014012Z` | PASS public=True holdout=True | 当 dir 再測定禁止 | 正式受入未実施。Stage 2 完成ではない |
| L3-03 | あり | `stage2_practical_l3_03_20261219T111220Z` | PASS public=True holdout=True | 当 dir 再測定禁止 | 正式受入未実施。Stage 2 完成ではない |
| L3-04 | あり | `stage2_practical_l3_04_20261219T064803Z` | PASS public=True holdout=True | 当 dir 再測定禁止 | 正式受入未実施。Stage 2 完成ではない |
| L3-05 | あり | `stage2_practical_l3_05_20261219T070348Z` | PASS public=True holdout=True | 当 dir 再測定禁止 | 正式受入未実施。Stage 2 完成ではない |
| L3-06 | あり | `stage2_practical_l3_06_20261219T070908Z` | PASS public=True holdout=True | 当 dir 再測定禁止 | 正式受入未実施。Stage 2 完成ではない |
| L3-07 | あり | `stage2_practical_l3_07_20261219T071657Z` | PASS public=True holdout=True | 当 dir 再測定禁止 | 正式受入未実施。Stage 2 完成ではない |
| L3-08 | あり | `stage2_practical_l3_08_20261219T074113Z` | PASS public=True holdout=True | 当 dir 再測定禁止 | 正式受入未実施。Stage 2 完成ではない |
| L3-09 | あり | `stage2_practical_l3_09_20261219T075117Z` | PASS public=True holdout=True | 当 dir 再測定禁止 | 正式受入未実施。Stage 2 完成ではない |
| L3-10 | あり | `stage2_practical_l3_10_20261219T075513Z` | PASS public=True holdout=True | 当 dir 再測定禁止 | 正式受入未実施。Stage 2 完成ではない |
| L4-01 | あり | `stage2_practical_l4_01_20261219T115634Z` | PASS public=True holdout=True | 当 dir 再測定禁止 | 正式受入未実施。Stage 2 完成ではない |
| L4-02 | あり | `stage2_practical_l4_02_20261219T101124Z` | PASS public=True holdout=True | 当 dir 再測定禁止 | 正式受入未実施。Stage 2 完成ではない |
| L4-03 | あり | `stage2_practical_l4_03_20261219T102255Z` | PASS public=True holdout=True | 当 dir 再測定禁止 | 正式受入未実施。Stage 2 完成ではない |
| L4-04 | あり | `stage2_practical_l4_04_20261219T103625Z` | PASS public=True holdout=True | 当 dir 再測定禁止 | 正式受入未実施。Stage 2 完成ではない |
| L4-05 | なし | 未実行 | 未実施 | 該当なし | fixture/CASE_SPEC 未作成。live 開始不可 |
| L4-06 | なし | 未実行 | 未実施 | 該当なし | fixture/CASE_SPEC 未作成。live 開始不可 |
| L4-07 | なし | 未実行 | 未実施 | 該当なし | fixture/CASE_SPEC 未作成。live 開始不可 |
| L4-08 | なし | 未実行 | 未実施 | 該当なし | fixture/CASE_SPEC 未作成。live 開始不可 |
| L4-09 | なし | 未実行 | 未実施 | 該当なし | fixture/CASE_SPEC 未作成。live 開始不可 |
| L4-10 | なし | 未実行 | 未実施 | 該当なし | fixture/CASE_SPEC 未作成。live 開始不可 |
| L5-01 | なし | 未実行 | 未実施 | 該当なし | fixture/CASE_SPEC 未作成。live 開始不可 |
| L5-02 | なし | 未実行 | 未実施 | 該当なし | fixture/CASE_SPEC 未作成。live 開始不可 |
| L5-03 | なし | 未実行 | 未実施 | 該当なし | fixture/CASE_SPEC 未作成。live 開始不可 |
| L5-04 | なし | 未実行 | 未実施 | 該当なし | fixture/CASE_SPEC 未作成。live 開始不可 |
| L5-05 | なし | 未実行 | 未実施 | 該当なし | fixture/CASE_SPEC 未作成。live 開始不可 |
| L5-06 | なし | 未実行 | 未実施 | 該当なし | fixture/CASE_SPEC 未作成。live 開始不可 |
| L5-07 | なし | 未実行 | 未実施 | 該当なし | fixture/CASE_SPEC 未作成。live 開始不可 |
| L5-08 | なし | 未実行 | 未実施 | 該当なし | fixture/CASE_SPEC 未作成。live 開始不可 |
| L5-09 | なし | 未実行 | 未実施 | 該当なし | fixture/CASE_SPEC 未作成。live 開始不可 |
| L5-10 | なし | 未実行 | 未実施 | 該当なし | fixture/CASE_SPEC 未作成。live 開始不可 |

## 混同してはならない原本

- L2-08 `092712Z`: wrapper rc=1 / wall 1.4s。起動障害。後続 `092809Z` が有効 PASS。
- L4-03 `102155Z`: UnboundLocalError。起動障害。後続 `102255Z` が有効 PASS。
- L3-03 `015135Z`: ModelQueryError。`020245Z` は public PASS / holdout FAIL。`111220Z` が是正後 PASS。
- L3-01 `010952Z`: public PASS / holdout FAIL。`110604Z` が是正後 PASS。skillload `012126Z` は grade なし。
- L4-01 `095046Z`: public PASS / holdout FAIL。`113909Z`: public FAIL / holdout FAIL。`115634Z` が是正後 PASS。
- L3-04 `064245Z` と prefix dirs は評価対象外。
- 個別 PASS 件数は正式 22 試験受入ではない。正式受入は 1/22（E02 限定）。

