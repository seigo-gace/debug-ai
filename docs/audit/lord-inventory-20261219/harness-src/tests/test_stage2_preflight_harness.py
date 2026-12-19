import importlib.util
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from runtime.mimo_capabilities import MIMOCODE_REVISION, capability_search_payload
PRACTICAL_TASK = (
    "The public reproduction test in this repository currently fails.\n"
    "Debug the defect, implement the smallest source-only fix, and verify.\n"
    "Choose only the tools needed for this repository. skill_search, skill_load, "
    "and repo_map remain available when they reduce uncertainty; do not call them "
    "by default.\n"
    "Do not change reproduce.cjs, package.json, or README.md.\n"
    "Run the public test after the edit.\n"
    "If the public test and the public contract agree, stop. Do not invent holdout "
    "cases or extra expected values that the public files do not state.\n"
    "Report the changed file and the public test result."
)

L1_FIXTURE = Path("/home/admin1/projects/ai-core/.worktrees/mimo-stage2-l1-01-20261219")
L3_FIXTURE = Path("/home/admin1/projects/ai-core/.worktrees/mimo-stage2-l3-01-20261219")
L4_01_COMPARE_FIXTURE = Path(
    "/home/admin1/projects/debug-ai/.worktrees/mimo-stage2-l4-01-compare-20261219"
)


def _load_stage2_preflight_module():
    path = Path(__file__).resolve().parents[1] / "runtime" / "mimo_harness.stage2-preflight.py"
    name = "mimo_harness_stage2_preflight_under_test"
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


def _git_fixture(extra_files: dict[str, str] | None = None) -> tuple[tempfile.TemporaryDirectory[str], Path]:
    holder = tempfile.TemporaryDirectory()
    root = Path(holder.name)
    (root / "src").mkdir(parents=True)
    (root / "reproduce.cjs").write_text("require('./src/a.cjs');\n", encoding="utf-8")
    (root / "src" / "a.cjs").write_text('const b = require("./b.cjs");\nmodule.exports = { a: () => b() };\n', encoding="utf-8")
    (root / "src" / "b.cjs").write_text("module.exports = () => 1;\n", encoding="utf-8")
    if extra_files:
        for relative, body in extra_files.items():
            target = root / relative
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(body, encoding="utf-8")
    subprocess.run(["git", "init", "-q"], cwd=root, check=True)
    subprocess.run(["git", "config", "user.email", "test@example.invalid"], cwd=root, check=True)
    subprocess.run(["git", "config", "user.name", "test"], cwd=root, check=True)
    subprocess.run(["git", "add", "."], cwd=root, check=True)
    subprocess.run(["git", "commit", "-qm", "fixture"], cwd=root, check=True)
    return holder, root


def _observation_payload(task_text: str) -> dict[str, object]:
    json_start = task_text.index("{")
    return json.loads(task_text[json_start:])


def _edge_pairs(payload: dict[str, object]) -> set[tuple[str, str]]:
    pairs: set[tuple[str, str]] = set()
    for edge in payload.get("edges") or []:
        if not isinstance(edge, dict):
            continue
        source = edge.get("source")
        target = edge.get("target")
        if isinstance(source, str) and isinstance(target, str):
            pairs.add((source, target))
    return pairs


class Stage2PreflightHarnessTests(unittest.TestCase):
    def test_capability_search_payload_helper_matches_preflight_contract(self):
        matched = capability_search_payload([{
            "capability_id": "test-and-verify",
            "name": "test-and-verify",
            "revision": MIMOCODE_REVISION,
            "description": "bounded verification",
        }])
        self.assertEqual(matched["recommended_load"]["tool"], "skill_load")
        self.assertEqual(matched["recommended_load"]["name"], "test-and-verify")
        self.assertEqual(matched["recommended_load"]["revision"], MIMOCODE_REVISION)
        self.assertIn("instruction", matched["recommended_load"])
        empty = capability_search_payload([])
        self.assertNotIn("recommended_load", empty)

    def test_preflight_skill_load_wrong_revision_returns_available_revision(self):
        preflight = _load_stage2_preflight_module()
        preflight._register_capability_tools()
        from mimoagent.tools.mimocode import MIMOCODE_TOOL_CLASSES

        tool = MIMOCODE_TOOL_CLASSES["skill_load"]()
        failed = tool.execute({
            "name": "test-and-verify",
            "revision": "522986dabe61efd8bee711a6ffe30df679cf6195",
        })
        self.assertFalse(failed.success)
        payload = json.loads(failed.output)
        self.assertEqual(payload["status"], "revision_mismatch")
        self.assertNotEqual(failed.output, "Capability not found")
        self.assertIn(MIMOCODE_REVISION, payload["available_revisions"])
        loaded = tool.execute({
            "name": "test-and-verify",
            "revision": payload["retry"]["revision"],
        })
        self.assertTrue(loaded.success)
        body = json.loads(loaded.output)
        self.assertEqual(body["name"], "test-and-verify")
        self.assertTrue(body["content"])

    def test_capability_catalogue_includes_revision_metadata(self):
        preflight = _load_stage2_preflight_module()
        template = preflight._mimocode_capability_system_template(
            "base",
            ("skill_search", "skill_load"),
            [{
                "name": "verification-before-completion",
                "description": "verify before claiming completion",
                "revision": "522986dabe61efd8bee711a6ffe30df679cf6195",
            }],
        )
        self.assertIn("revision=522986dabe61efd8bee711a6ffe30df679cf6195", template)

    def test_preflight_skill_search_tool_wires_capability_search_payload(self):
        preflight = _load_stage2_preflight_module()
        preflight._register_capability_tools()
        from mimoagent.tools.mimocode import MIMOCODE_TOOL_CLASSES

        tool = MIMOCODE_TOOL_CLASSES["skill_search"]()
        matched = json.loads(tool.execute({"query": "test and verify"}).output)
        self.assertIn("recommended_load", matched)
        self.assertEqual(matched["recommended_load"]["tool"], "skill_load")
        self.assertIn("instruction", matched["recommended_load"])
        empty = json.loads(tool.execute({"query": "zzzz-no-skill-match-zzzz"}).output)
        self.assertEqual(empty["status"], "no_match")
        self.assertNotIn("recommended_load", empty)
        source = Path(preflight.__file__).read_text(encoding="utf-8")
        execute_src = source[source.index("class CapabilitySearchTool"):source.index("class CapabilityLoadTool")]
        self.assertIn("payload = capability_search_payload(results)", execute_src)
        self.assertIn("lord_skill_selection", source)
        self.assertIn("recommend_patch_skills(task)", source)

    def test_l1_like_fixture_skips_public_contract_injection(self):
        preflight = _load_stage2_preflight_module()
        holder = tempfile.TemporaryDirectory()
        self.addCleanup(holder.cleanup)
        root = Path(holder.name)
        (root / "README.md").write_text("Return the last item.\n", encoding="utf-8")
        (root / "src").mkdir()
        (root / "src" / "index.cjs").write_text("module.exports = {};\n", encoding="utf-8")
        subprocess.run(["git", "init", "-q"], cwd=root, check=True)
        subprocess.run(["git", "config", "user.email", "test@example.invalid"], cwd=root, check=True)
        subprocess.run(["git", "config", "user.name", "test"], cwd=root, check=True)
        subprocess.run(["git", "add", "."], cwd=root, check=True)
        subprocess.run(["git", "commit", "-qm", "l1-contract"], cwd=root, check=True)
        task, record = preflight.apply_public_contract_investigation(root, PRACTICAL_TASK)
        self.assertFalse(record["public_contract_injected"])
        self.assertEqual(task, PRACTICAL_TASK)

    def test_l3_like_fixture_injects_public_contract_without_holdout(self):
        preflight = _load_stage2_preflight_module()
        holder, root = _git_fixture({
            "README.md": "Stored rate uses documented basis points.\n",
            "src/core.cjs": 'const rate = require("./rate.cjs");\nmodule.exports = { convert: rate };\n',
            "src/index.cjs": 'const core = require("./core.cjs");\nmodule.exports = { run: core };\n',
            "src/rate.cjs": "module.exports = () => 1;\n",
        })
        self.addCleanup(holder.cleanup)
        task, record = preflight.apply_public_contract_investigation(root, PRACTICAL_TASK)
        self.assertTrue(record["public_contract_injected"])
        self.assertIn("[PUBLIC_CONTRACT_INVESTIGATION]", task)
        self.assertIn("Enumerate every public contract clause", task)
        self.assertIn("basis points", task)
        self.assertTrue(record["public_source_inventory_injected"])
        self.assertIn("[PUBLIC_SOURCE_RESPONSIBILITY]", task)
        self.assertIn("src/rate.cjs", task)
        self.assertIn("module.exports = () => 1;", task)
        self.assertNotIn("holdout/", task.lower())
        self.assertIn("src/core.cjs", record["public_source_inventory_paths"])
        self.assertIn("src/index.cjs", record["public_source_inventory_paths"])
        self.assertIn("src/rate.cjs", record["public_source_inventory_paths"])
        self.assertNotIn("reproduce.cjs", record["public_source_inventory_paths"])
        self.assertFalse(any(path.startswith("holdout/") for path in record["public_source_inventory_paths"]))
        observation = preflight.build_completion_contract_observation(root)
        self.assertIn("[PUBLIC_CONTRACT_VERIFICATION]", observation)
        self.assertIn("every public contract clause", observation)
        self.assertIn("expected result", observation)
        self.assertNotIn("Load verification-before-completion", observation)
        self.assertIn("already supplied", task)
        self.assertIn("caller owns the documented conversion", task)
        self.assertIn("do not write that copy back onto the original input", task)
        self.assertIn("Object.assign rollback", task)
        self.assertIn("input mutation permission", task)
        self.assertIn("responsibility boundary", task)
        self.assertIn("caller contract", task)
        self.assertIn("callers of every edited module", observation)
        self.assertIn("original input object", observation)

    def test_generic_pre_edit_checklist_is_not_l4_01_specific(self):
        preflight = _load_stage2_preflight_module()
        holder, root = _git_fixture({
            "README.md": "Convert stored units at the caller; leave callee storage unchanged.\n",
            "src/core.cjs": 'const rate = require("./rate.cjs");\nmodule.exports = { convert: rate };\n',
            "src/index.cjs": 'const core = require("./core.cjs");\nmodule.exports = { run: core };\n',
            "src/rate.cjs": "module.exports = () => 1;\n",
        })
        self.addCleanup(holder.cleanup)
        task, record = preflight.apply_public_contract_investigation(root, PRACTICAL_TASK)
        self.assertTrue(record["public_contract_injected"])
        self.assertIn("input mutation permission", task)
        self.assertIn("responsibility boundary", task)
        self.assertIn("caller contract", task)
        self.assertIn("leave callee storage unchanged", task)
        self.assertNotIn("leave input unchanged", task)
        self.assertNotIn("s={a:2}", task)
        self.assertNotIn("Object.assign(s,t)", task)
        self.assertNotIn("holdout/", task.lower())

    def test_l1_like_fixture_with_reproduce_skips_injection(self):
        preflight = _load_stage2_preflight_module()
        holder = tempfile.TemporaryDirectory()
        self.addCleanup(holder.cleanup)
        root = Path(holder.name)
        (root / "reproduce.cjs").write_text("require('./src/index.cjs');\n", encoding="utf-8")
        (root / "src").mkdir()
        (root / "src" / "index.cjs").write_text("module.exports = {};\n", encoding="utf-8")
        (root / "package.json").write_text("{}\n", encoding="utf-8")
        subprocess.run(["git", "init", "-q"], cwd=root, check=True)
        subprocess.run(["git", "config", "user.email", "test@example.invalid"], cwd=root, check=True)
        subprocess.run(["git", "config", "user.name", "test"], cwd=root, check=True)
        subprocess.run(["git", "add", "."], cwd=root, check=True)
        subprocess.run(["git", "commit", "-qm", "l1-like"], cwd=root, check=True)
        task, record = preflight.apply_conditional_repo_map_injection(root, PRACTICAL_TASK)
        self.assertFalse(record["conditional_repo_map_injected"])
        self.assertEqual(record["implementation_source_file_count"], 1)
        self.assertEqual(task, PRACTICAL_TASK)

    def test_l3_like_fixture_injects_with_edges_under_practical_task(self):
        preflight = _load_stage2_preflight_module()
        holder, root = _git_fixture({
            "src/core.cjs": 'const rate = require("./rate.cjs");\nmodule.exports = { convert: rate };\n',
            "src/index.cjs": 'const core = require("./core.cjs");\nmodule.exports = { run: core };\n',
            "src/rate.cjs": "module.exports = () => 1;\n",
        })
        self.addCleanup(holder.cleanup)
        task, record = preflight.apply_conditional_repo_map_injection(root, PRACTICAL_TASK)
        self.assertTrue(record["conditional_repo_map_injected"])
        self.assertGreaterEqual(record["implementation_source_file_count"], 2)
        self.assertEqual(record["query"], "")
        self.assertIn("[AST_STATIC_INVESTIGATION]", task)
        payload = _observation_payload(task)
        self.assertTrue(payload.get("edges"))
        pairs = _edge_pairs(payload)
        self.assertTrue(
            ("src/core.cjs", "src/rate.cjs") in pairs or ("src/index.cjs", "src/core.cjs") in pairs
            or any(pair for pair in pairs if "core" in pair[0] and "rate" in pair[1])
        )

    def test_post_edit_impact_attached_for_multi_file_change_only(self):
        preflight = _load_stage2_preflight_module()
        holder, root = _git_fixture()
        self.addCleanup(holder.cleanup)
        (root / "src" / "a.cjs").write_text(
            'const b = require("./b.cjs");\nmodule.exports = { a: () => b() + 1 };\n',
            encoding="utf-8",
        )
        suffix, event = preflight.build_post_edit_impact_observation(root, ["src/a.cjs"])
        self.assertTrue(event["impact_attached"])
        self.assertIn("[POST_EDIT_IMPACT_OBSERVATION]", suffix)
        payload = json.loads(suffix[suffix.index("{"):])
        self.assertTrue(payload.get("edges") is not None or payload.get("impact") is not None)

    def test_post_edit_impact_skipped_for_single_implementation_file_repo(self):
        preflight = _load_stage2_preflight_module()
        holder = tempfile.TemporaryDirectory()
        self.addCleanup(holder.cleanup)
        root = Path(holder.name)
        (root / "reproduce.cjs").write_text("require('./src/index.cjs');\n", encoding="utf-8")
        (root / "src").mkdir()
        (root / "src" / "index.cjs").write_text("module.exports = {};\n", encoding="utf-8")
        subprocess.run(["git", "init", "-q"], cwd=root, check=True)
        subprocess.run(["git", "config", "user.email", "test@example.invalid"], cwd=root, check=True)
        subprocess.run(["git", "config", "user.name", "test"], cwd=root, check=True)
        subprocess.run(["git", "add", "."], cwd=root, check=True)
        subprocess.run(["git", "commit", "-qm", "one"], cwd=root, check=True)
        suffix, event = preflight.build_post_edit_impact_observation(root, ["src/index.cjs"])
        self.assertEqual(suffix, "")
        self.assertFalse(event["impact_attached"])

    @unittest.skipUnless(L1_FIXTURE.is_dir(), "L1-01 fixture unavailable")
    def test_real_l1_fixture_skips_injection_for_practical_task(self):
        preflight = _load_stage2_preflight_module()
        task, record = preflight.apply_conditional_repo_map_injection(L1_FIXTURE, PRACTICAL_TASK)
        self.assertFalse(record["conditional_repo_map_injected"])
        self.assertEqual(record["implementation_source_file_count"], 1)

    @unittest.skipUnless(L3_FIXTURE.is_dir(), "L3-01 fixture unavailable")
    def test_real_l3_fixture_injects_core_rate_edges_for_practical_task(self):
        preflight = _load_stage2_preflight_module()
        task, record = preflight.apply_conditional_repo_map_injection(L3_FIXTURE, PRACTICAL_TASK)
        self.assertTrue(record["conditional_repo_map_injected"])
        self.assertGreaterEqual(record["implementation_source_file_count"], 2)
        payload = _observation_payload(task)
        pairs = _edge_pairs(payload)
        self.assertIn(("src/core.cjs", "src/rate.cjs"), pairs)
        self.assertIn(("src/index.cjs", "src/core.cjs"), pairs)

    def test_length_budget_retry_allowed_reasoning_and_tool_paths(self):
        preflight = _load_stage2_preflight_module()
        HarnessError = preflight.HarnessError
        _length_budget_retry_allowed = preflight._length_budget_retry_allowed
        _next_adaptive_output_budget = preflight._next_adaptive_output_budget

        reasoning_only = HarnessError(
            "MIMO_STREAM_LENGTH_EXHAUSTED",
            {
                "finish_reason": "length",
                "tool_calls": 0,
                "reasoning_chars": 1845,
                "content_chars": 0,
            },
        )
        self.assertTrue(_length_budget_retry_allowed(reasoning_only))

        tool_length = HarnessError(
            "MIMO_STREAM_LENGTH_EXHAUSTED",
            {
                "finish_reason": "length",
                "tool_calls": 1,
                "reasoning_chars": 0,
                "content_chars": 0,
            },
        )
        self.assertTrue(_length_budget_retry_allowed(tool_length))

        content_only = HarnessError(
            "MIMO_STREAM_LENGTH_EXHAUSTED",
            {
                "finish_reason": "length",
                "tool_calls": 0,
                "reasoning_chars": 0,
                "content_chars": 42,
            },
        )
        self.assertFalse(_length_budget_retry_allowed(content_only))

        reasoning_with_truncated_body = HarnessError(
            "MIMO_STREAM_LENGTH_EXHAUSTED",
            {
                "finish_reason": "length",
                "tool_calls": 0,
                "reasoning_chars": 3366,
                "content_chars": 298,
            },
        )
        self.assertTrue(_length_budget_retry_allowed(reasoning_with_truncated_body))

        self.assertEqual(_next_adaptive_output_budget(768, 768, 16384), 1536)
        self.assertEqual(_next_adaptive_output_budget(1536, 768, 32768), 1536)
        self.assertLessEqual(_next_adaptive_output_budget(768, 768, 32768), 1536)

    @unittest.skipUnless(L3_FIXTURE.is_dir(), "L3-01 fixture unavailable")
    def test_real_l3_fixture_injects_public_source_without_holdout(self):
        preflight = _load_stage2_preflight_module()
        task, record = preflight.apply_public_contract_investigation(L3_FIXTURE, PRACTICAL_TASK)
        self.assertTrue(record["public_contract_injected"])
        self.assertTrue(record["public_source_inventory_injected"])
        self.assertIn("basis points", task)
        self.assertIn("src/core.cjs", task)
        self.assertIn("src/rate.cjs", task)
        self.assertIn("module.exports=750;", task)
        self.assertNotIn("holdout/", task.lower())
        self.assertNotIn("require('./src/rate.cjs'),750", task)
        self.assertIn("src/core.cjs", record["public_source_inventory_paths"])
        self.assertIn("src/rate.cjs", record["public_source_inventory_paths"])

        class _Agent:
            tool_state = {"cwd": "/workspace", "tasks": {}, "read_files": set()}

        seeded = preflight.seed_injected_public_source_read_gate(
            _Agent(),
            Path("/workspace"),
            record["public_source_inventory_paths"],
        )
        self.assertTrue(seeded["seeded"])
        self.assertIn("/workspace/src/core.cjs", _Agent.tool_state["read_files"])
        self.assertIn("/workspace/src/rate.cjs", _Agent.tool_state["read_files"])
        self.assertNotIn("/workspace/reproduce.cjs", _Agent.tool_state["read_files"])
        self.assertNotIn("/workspace/holdout/hidden.cjs", _Agent.tool_state["read_files"])
        mutated = L3_FIXTURE / "src" / "core.cjs"
        self.assertTrue(mutated.is_file())
        refreshed = preflight.refresh_mutated_public_source_read_gate(
            _Agent(),
            Path("/workspace"),
            ["src/core.cjs"],
        )
        # Host fixture path is not /workspace; refresh records only files that exist.
        self.assertFalse(refreshed["refreshed"])
        host_refresh = preflight.refresh_mutated_public_source_read_gate(
            _Agent(),
            L3_FIXTURE,
            ["src/core.cjs"],
        )
        self.assertTrue(host_refresh["refreshed"])
        self.assertIn("src/core.cjs", host_refresh["paths"])
        self.assertEqual(len(host_refresh["digests"]["src/core.cjs"]), 64)
        structure = preflight.workspace_effort_structure(L3_FIXTURE)
        self.assertTrue(structure["public_test_present"])
        self.assertTrue(structure["public_contract_present"])
        self.assertGreaterEqual(structure["implementation_source_file_count"], 2)
        source = Path(preflight.__file__).read_text(encoding="utf-8")
        self.assertLess(
            source.index("public_source_read_gate: dict[str, Any]"),
            source.index('"public_source_read_gate": public_source_read_gate'),
        )
        self.assertLess(
            source.index("agent_ref = agent"),
            source.index("public_source_read_gate.update(seed_injected_public_source_read_gate("),
        )

    @unittest.skipUnless(L4_01_COMPARE_FIXTURE.is_dir(), "L4-01 comparison fixture unavailable")
    def test_l4_01_compare_fixture_injects_input_identity_without_holdout(self):
        preflight = _load_stage2_preflight_module()
        task, record = preflight.apply_public_contract_investigation(
            L4_01_COMPARE_FIXTURE, PRACTICAL_TASK
        )
        self.assertTrue(record["public_contract_injected"])
        self.assertIn("leave input unchanged", task)
        self.assertIn("do not write that copy back onto the original input", task)
        self.assertIn("src/delta.cjs", task)
        self.assertNotIn("holdout/", task.lower())
        self.assertNotIn("updates live input before transaction succeeds", task)
        observation = preflight.build_completion_contract_observation(L4_01_COMPARE_FIXTURE)
        self.assertIn("original input object", observation)
        self.assertIn("leave input unchanged", observation)

    @unittest.skipUnless(L3_FIXTURE.is_dir(), "L3-01 fixture unavailable")
    def test_real_l3_post_edit_queries_resolve_dependency_edges(self):
        preflight = _load_stage2_preflight_module()
        for query_path in ("src/rate.cjs", "src/core.cjs"):
            suffix, event = preflight.build_post_edit_impact_observation(L3_FIXTURE, [query_path])
            self.assertTrue(event["impact_attached"], query_path)
            payload = json.loads(suffix[suffix.index("{"):])
            self.assertTrue(_edge_pairs(payload))


if __name__ == "__main__":
    unittest.main()