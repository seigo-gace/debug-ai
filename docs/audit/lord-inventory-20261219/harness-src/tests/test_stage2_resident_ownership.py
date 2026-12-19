#!/usr/bin/env python3
"""Resident Cursor Lord vs disposable Stage 2 ownership contract. No live 9B."""
from __future__ import annotations

import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "runtime"))

from runtime.mimo_stage2_development_tool_runner import (  # noqa: E402
    Stage2DevToolsRefusedError,
    _assert_container_stop_delete_allowed,
    _cleanup_leftover_harness_compose,
    cursor_lord_resident_backend_ready,
    disposable_stage2_ownership_record,
    prepare_stage2_development_tool_runner_dry_run,
    resident_cursor_lord_ownership_record,
)
from runtime.mimo_public_inference import select_effort_profile  # noqa: E402
from runtime.mimo_stage2_practical_l1_runner import (  # noqa: E402
    build_stage2_practical_l1_task_text,
    prepare_practical_l1_dry_run,
    select_practical_case,
)


class _FakeProc:
    returncode = 0
    stdout = ""
    stderr = ""


class ResidentOwnershipTests(unittest.TestCase):
    def test_resident_ownership_forbids_start_stop_delete(self) -> None:
        record = resident_cursor_lord_ownership_record()
        self.assertEqual(record["backend_owner"], "resident_cursor_lord")
        self.assertFalse(record["owned_by_stage2_runner"])
        self.assertFalse(record["start_allowed"])
        self.assertFalse(record["stop_allowed"])
        self.assertFalse(record["delete_allowed"])
        self.assertEqual(record["container_name"], "cursor-lord-mimo9b-dev")
        self.assertEqual(record["harness_cleanup_scope"], "mimo-harness compose service only")

    def test_disposable_ownership_owns_start_stop_delete(self) -> None:
        record = disposable_stage2_ownership_record()
        self.assertEqual(record["backend_owner"], "disposable_stage2")
        self.assertTrue(record["owned_by_stage2_runner"])
        self.assertTrue(record["start_allowed"])
        self.assertTrue(record["stop_allowed"])
        self.assertTrue(record["delete_allowed"])
        self.assertTrue(record["forbidden_while_cursor_lord_resident"])

    def test_stop_delete_refuses_cursor_lord_and_production(self) -> None:
        for name in (
            "cursor-lord-mimo9b-dev",
            "ai-mimo9b",
            "ai-core-model-gate",
        ):
            with self.assertRaises(Stage2DevToolsRefusedError):
                _assert_container_stop_delete_allowed(name)
        _assert_container_stop_delete_allowed("mimo-bench-stage2-dev-tools")

    def test_harness_cleanup_refuses_cursor_lord_compose(self) -> None:
        plan = {
            "planned_containerized_harness_launch": {
                "mimo_compose_override": "/tmp/compose.cursor-lord.yml",
            }
        }
        with self.assertRaises(Stage2DevToolsRefusedError):
            _cleanup_leftover_harness_compose(
                plan=plan,
                docker_cmd_runner=lambda *args, **kwargs: _FakeProc(),
            )

    def test_harness_cleanup_targets_mimo_harness_only(self) -> None:
        captured: list[list[str]] = []

        def fake_runner(argv, **_kwargs):
            captured.append(list(argv))
            return _FakeProc()

        result = _cleanup_leftover_harness_compose(
            plan={
                "planned_containerized_harness_launch": {
                    "mimo_compose_override": str(ROOT / "compose.mimo-harness.stage2-git.yml"),
                }
            },
            docker_cmd_runner=fake_runner,
        )
        self.assertEqual(result["cleanup_scope"], "mimo-harness compose service only")
        self.assertTrue(result["resident_cursor_lord_preserved"])
        self.assertFalse(result["cursor_lord_compose_targeted"])
        argv = captured[0]
        self.assertEqual(argv[-6:], ["--profile", "mimo-harness", "rm", "-f", "-s", "mimo-harness"])
        self.assertNotIn("--remove-orphans", argv)
        joined = " ".join(argv)
        self.assertNotIn("compose.cursor-lord.yml", joined)
        self.assertNotIn("cursor-lord-mimo9b-dev", joined)

    def test_dry_run_ownership_matches_resident_state(self) -> None:
        receipt = prepare_stage2_development_tool_runner_dry_run()
        resident = cursor_lord_resident_backend_ready()
        ownership = receipt["backend_ownership"]
        self.assertEqual(receipt["resident_cursor_lord_backend"], resident)
        if resident:
            self.assertEqual(ownership["backend_owner"], "resident_cursor_lord")
            self.assertFalse(ownership["stop_allowed"])
            self.assertFalse(ownership["delete_allowed"])
            self.assertEqual(receipt["docker_run_argv_preview"], [])
            self.assertEqual(
                receipt["planned_disposable_gate"]["backend_owner"],
                "resident_cursor_lord",
            )
            self.assertTrue(receipt["planned_disposable_gate"]["resident_gate_reused"])
            launch = receipt["planned_containerized_harness_launch"]["compose_env_overrides"]
            self.assertIn(":18426/", launch["AI_CORE_BASE_URL"])
            self.assertEqual(launch["MIMO_MODEL"], "lord")
            self.assertEqual(launch["MIMO_CONTEXT_WINDOW"], "32768")
        else:
            self.assertEqual(ownership["backend_owner"], "disposable_stage2")

    def test_practical_l3_04_dry_run_uses_debug_ai_fixture_and_resident_owner(self) -> None:
        select_practical_case("L3-04")
        receipt = prepare_practical_l1_dry_run()
        self.assertEqual(
            receipt["planned_live_mimo_source_host"],
            "/home/admin1/projects/debug-ai/.worktrees/mimo-stage2-l3-04-20261219",
        )
        fixture = receipt["fixture_repository_inspected"]
        self.assertTrue(fixture["exists"])
        self.assertTrue(fixture["standalone_git_dotgit_is_directory"])
        self.assertFalse(fixture["holdout_or_oracle_leaked"])
        self.assertFalse(receipt["holdout_mounted_into_model_workspace"])
        self.assertFalse(receipt["oracle_mounted_into_model_workspace"])
        if receipt["resident_cursor_lord_backend"]:
            self.assertEqual(
                receipt["backend_ownership"]["backend_owner"],
                "resident_cursor_lord",
            )
            self.assertFalse(receipt["backend_ownership"]["delete_allowed"])
            self.assertIn(":18426/", receipt["planned_containerized_harness_launch"]["compose_env_overrides"]["AI_CORE_BASE_URL"])

    def test_practical_l3_10_public_fixture_is_not_holdout_leak(self) -> None:
        select_practical_case("L3-10")
        receipt = prepare_practical_l1_dry_run()
        fixture = receipt["fixture_repository_inspected"]
        self.assertTrue(fixture["exists"])
        self.assertFalse(fixture["holdout_or_oracle_leaked"])
        self.assertFalse(receipt["holdout_mounted_into_model_workspace"])
        self.assertFalse(receipt["oracle_mounted_into_model_workspace"])

    def test_practical_default_task_keeps_debug_effort_without_forcing_skills(self) -> None:
        select_practical_case("L2-09")
        task = build_stage2_practical_l1_task_text()
        self.assertNotIn("Use skill_search", task)
        self.assertNotIn("Use repo_map before", task)
        self.assertIn("do not call them by default", task)
        plan = select_effort_profile(task, 32, 32, 512, 32768)
        self.assertTrue(plan["signals"]["debug_scope"])
        self.assertEqual(plan["tier"], 2)
        self.assertEqual(plan["initial_max_tokens"], 768)
        without_debug_word = task.replace("Debug the defect, ", "")
        word_only = select_effort_profile(without_debug_word, 32, 32, 512, 32768)
        self.assertEqual(word_only["initial_max_tokens"], 640)
        structured = select_effort_profile(
            without_debug_word,
            32,
            32,
            512,
            32768,
            structure={
                "implementation_source_file_count": 3,
                "public_test_present": True,
                "public_contract_present": True,
            },
        )
        self.assertTrue(structured["signals"]["debug_scope"])
        self.assertEqual(structured["tier"], 2)
        self.assertEqual(structured["initial_max_tokens"], 768)


if __name__ == "__main__":
    unittest.main()
