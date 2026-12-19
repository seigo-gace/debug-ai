#!/usr/bin/env python3
"""Stage 2 practical L1 repair runner.

Reuses the existing Stage 2 disposable llama/Gate/container path.
Live source is the public L1-01 fixture, not the harness probe clone.
Holdout and oracle stay off the model workspace. Does not claim Stage 2 completion.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
from collections.abc import Mapping
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

_RUNTIME_DIR = Path(__file__).resolve().parent
if str(_RUNTIME_DIR) not in sys.path:
    sys.path.insert(0, str(_RUNTIME_DIR))

from mimo_stage2_development_tool_runner import (  # noqa: E402
    _B13409_IMAGE_DIGEST,
    _COMPOSE_FILE,
    _COMPOSE_STAGE2_GIT_OVERRIDE,
    _CONTAINER_WORKSPACE,
    _DISPOSABLE_IMAGE_PINNED,
    _EQUIPMENT_CLASS,
    _HARNESS_ROOT,
    _LEAD_AUTH_ENV,
    _PLANNED_CONTAINER,
    _PLANNED_GATE_HOST_PORT,
    _PLANNED_LLAMA_HOST_PORT,
    _CURSOR_LORD_CONTEXT_WINDOW,
    _CURSOR_LORD_GATE_HOST_PORT,
    _CURSOR_LORD_LLAMA_HOST_PORT,
    _CURSOR_LORD_MODEL,
    cursor_lord_resident_backend_ready,
    disposable_stage2_ownership_record,
    resident_cursor_lord_ownership_record,
    _PLANNED_TOOLS,
    _PRODUCTION_IMAGE_DIGEST_FORBIDDEN,
    _SCHEMA,
    _WRAPPER_SCRIPT,
    Stage2DevToolsRefusedError,
    _disposable_llama_argv,
    _inspect_source_repository,
    _planned_containerized_harness_launch,
    _planned_disposable_gate_launch,
    _planned_llama_lock,
    _resolve_planned_harness_image,
    lead_stage2_dev_tools_authorized,
    orchestrate_live_stage2_development_tool_run,
    unauthorized_stage2_dev_tools_refusal_receipt,
)
from mimo_stage2_disposable_gate import disposable_gate_dry_run_self_check  # noqa: E402

_L3_01_FIXTURE = Path("/home/admin1/projects/ai-core/.worktrees/mimo-stage2-l3-01-20261219")
_L3_02_FIXTURE = Path("/home/admin1/projects/ai-core/.worktrees/mimo-stage2-l3-02-20261219")
_L3_03_FIXTURE = Path("/home/admin1/projects/ai-core/.worktrees/mimo-stage2-l3-03-20261219")
_CASE_SPECS: dict[str, dict[str, Any]] = {
    "L1-01": {
        "fixture": Path("/home/admin1/projects/ai-core/.worktrees/mimo-stage2-l1-01-20261219"),
        "corpus_id": "L1-01",
        "task_mode": "default",
    },
    "L1-02": {
        "fixture": Path("/home/admin1/projects/ai-core/.worktrees/mimo-stage2-l1-02-20261219"),
        "corpus_id": "L1-02",
        "task_mode": "default",
    },
    "L1-03": {
        "fixture": Path("/home/admin1/projects/ai-core/.worktrees/mimo-stage2-l1-03-20261219"),
        "corpus_id": "L1-03",
        "task_mode": "default",
    },
    "L3-01": {
        "fixture": _L3_01_FIXTURE,
        "corpus_id": "L3-01",
        "task_mode": "default",
    },
    "L3-01-SKILLLOAD": {
        "fixture": _L3_01_FIXTURE,
        "corpus_id": "L3-01",
        "task_mode": "skillload",
    },
    "L3-02": {
        "fixture": _L3_02_FIXTURE,
        "corpus_id": "L3-02",
        "task_mode": "default",
    },
    "L3-03": {
        "fixture": _L3_03_FIXTURE,
        "corpus_id": "L3-03",
        "task_mode": "default",
    },
    "L3-04": {
        "fixture": Path("/home/admin1/projects/debug-ai/.worktrees/mimo-stage2-l3-04-20261219"),
        "corpus_id": "L3-04",
        "task_mode": "default",
    },
    "L3-05": {
        "fixture": Path("/home/admin1/projects/debug-ai/.worktrees/mimo-stage2-l3-05-20261219"),
        "corpus_id": "L3-05",
        "task_mode": "default",
    },
    "L3-06": {
        "fixture": Path("/home/admin1/projects/debug-ai/.worktrees/mimo-stage2-l3-06-20261219"),
        "corpus_id": "L3-06",
        "task_mode": "default",
    },
    "L3-07": {
        "fixture": Path("/home/admin1/projects/debug-ai/.worktrees/mimo-stage2-l3-07-20261219"),
        "corpus_id": "L3-07",
        "task_mode": "default",
    },
    "L3-08": {
        "fixture": Path("/home/admin1/projects/debug-ai/.worktrees/mimo-stage2-l3-08-20261219"),
        "corpus_id": "L3-08",
        "task_mode": "default",
    },
    "L3-09": {
        "fixture": Path("/home/admin1/projects/debug-ai/.worktrees/mimo-stage2-l3-09-20261219"),
        "corpus_id": "L3-09",
        "task_mode": "default",
    },
    "L3-10": {
        "fixture": Path("/home/admin1/projects/debug-ai/.worktrees/mimo-stage2-l3-10-20261219"),
        "corpus_id": "L3-10",
        "task_mode": "default",
    },
    "L2-01": {
        "fixture": Path("/home/admin1/projects/debug-ai/.worktrees/mimo-stage2-l2-01-20261219"),
        "corpus_id": "L2-01",
        "task_mode": "default",
    },
    "L2-02": {
        "fixture": Path("/home/admin1/projects/debug-ai/.worktrees/mimo-stage2-l2-02-20261219"),
        "corpus_id": "L2-02",
        "task_mode": "default",
    },
    "L2-03": {
        "fixture": Path("/home/admin1/projects/debug-ai/.worktrees/mimo-stage2-l2-03-20261219"),
        "corpus_id": "L2-03",
        "task_mode": "default",
    },
    "L2-04": {
        "fixture": Path("/home/admin1/projects/debug-ai/.worktrees/mimo-stage2-l2-04-20261219"),
        "corpus_id": "L2-04",
        "task_mode": "default",
    },
    "L2-05": {
        "fixture": Path("/home/admin1/projects/debug-ai/.worktrees/mimo-stage2-l2-05-20261219"),
        "corpus_id": "L2-05",
        "task_mode": "default",
    },
    "L2-06": {
        "fixture": Path("/home/admin1/projects/debug-ai/.worktrees/mimo-stage2-l2-06-20261219"),
        "corpus_id": "L2-06",
        "task_mode": "default",
    },
    "L2-07": {
        "fixture": Path("/home/admin1/projects/debug-ai/.worktrees/mimo-stage2-l2-07-20261219"),
        "corpus_id": "L2-07",
        "task_mode": "default",
    },
    "L2-08": {
        "fixture": Path("/home/admin1/projects/debug-ai/.worktrees/mimo-stage2-l2-08-20261219"),
        "corpus_id": "L2-08",
        "task_mode": "default",
    },
    "L2-09": {
        "fixture": Path("/home/admin1/projects/debug-ai/.worktrees/mimo-stage2-l2-09-20261219"),
        "corpus_id": "L2-09",
        "task_mode": "default",
    },
    "L2-10": {
        "fixture": Path("/home/admin1/projects/debug-ai/.worktrees/mimo-stage2-l2-10-20261219"),
        "corpus_id": "L2-10",
        "task_mode": "default",
    },
    "L4-01": {
        "fixture": Path("/home/admin1/projects/debug-ai/.worktrees/mimo-stage2-l4-01-compare-20261219"),
        "corpus_id": "L4-01",
        "task_mode": "default",
    },
    "L4-02": {
        "fixture": Path("/home/admin1/projects/debug-ai/.worktrees/mimo-stage2-l4-02-20261219"),
        "corpus_id": "L4-02",
        "task_mode": "default",
    },
    "L4-03": {
        "fixture": Path("/home/admin1/projects/debug-ai/.worktrees/mimo-stage2-l4-03-20261219"),
        "corpus_id": "L4-03",
        "task_mode": "default",
    },
    "L4-04": {
        "fixture": Path("/home/admin1/projects/debug-ai/.worktrees/mimo-stage2-l4-04-20261219"),
        "corpus_id": "L4-04",
        "task_mode": "default",
    },
}
_CASE_FIXTURES = {case_id: spec["fixture"] for case_id, spec in _CASE_SPECS.items()}
_CASE_ID = "L1-01"
_FIXTURE_HOST = _CASE_FIXTURES[_CASE_ID]
_CORPUS_ID = "L1-01"
_TASK_MODE = "default"
_SKILLLOAD_TASK_APPEND = (
    "skill_searchで見つけたskillを、返却されたIDで必ずskill_loadしてから修正すること"
)
_CORPUS_PATH = Path("/home/admin1/projects/debug-ai/scripts/real-debug-corpus.json")
_SUITE_PATH = Path("/home/admin1/projects/debug-ai/scripts/real-debug-suite.cjs")
_NODE_CANDIDATES = (
    Path("/home/admin1/.nvm/versions/node/v24.20.0/bin/node"),
    Path("/home/admin1/.nvm/versions/node/v22.23.1/bin/node"),
)


def _resolve_node_binary() -> str:
    override = os.environ.get("MIMO_STAGE2_NODE_BIN", "").strip()
    if override:
        path = Path(override)
        if path.is_file():
            return str(path)
        raise FileNotFoundError(f"MIMO_STAGE2_NODE_BIN not found: {override}")
    found = shutil.which("node")
    if found:
        return found
    for candidate in _NODE_CANDIDATES:
        if candidate.is_file():
            return str(candidate)
    raise FileNotFoundError("node binary not found for practical L1 grading")


def select_practical_case(case_id: str) -> None:
    global _CASE_ID, _FIXTURE_HOST, _CORPUS_ID, _TASK_MODE
    if case_id not in _CASE_SPECS:
        raise ValueError(f"unsupported practical case {case_id}")
    spec = _CASE_SPECS[case_id]
    _CASE_ID = case_id
    _FIXTURE_HOST = spec["fixture"]
    _CORPUS_ID = spec["corpus_id"]
    _TASK_MODE = spec["task_mode"]


def _holdout_leak_markers() -> tuple[str, ...]:
    corpus = json.loads(_CORPUS_PATH.read_text(encoding="utf-8"))
    case = next(row for row in corpus["cases"] if row["id"] == _CORPUS_ID)
    public_checks = set(case.get("public_checks") or [])
    markers = [marker for marker in (case.get("holdout_checks") or []) if marker not in public_checks]
    oracle = case.get("oracle") or {}
    if isinstance(oracle.get("cause"), str):
        markers.append(oracle["cause"])
    for reference in (oracle.get("reference_files") or {}).values():
        if isinstance(reference, str) and reference not in (case.get("files") or {}).values():
            markers.append(reference)
    return tuple(markers)


def build_stage2_practical_l1_task_text() -> str:
    task = (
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
    if _TASK_MODE == "skillload":
        task += f"\n{_SKILLLOAD_TASK_APPEND}"
    return task


def _inspect_fixture() -> dict[str, Any]:
    path = _FIXTURE_HOST
    if not path.is_dir():
        return {
            "path": str(path),
            "exists": False,
            "git_available": False,
            "standalone_git_dotgit_is_directory": False,
            "clean": None,
        }
    git_path = path / ".git"
    inspected = _inspect_source_repository(path)
    inspected["exists"] = True
    inspected["standalone_git_dotgit_is_directory"] = git_path.is_dir()
    inspected["worktree_gitfile_present"] = git_path.is_file()
    leaks = _fixture_leaks(path)
    inspected["holdout_or_oracle_leaked"] = bool(leaks)
    inspected["leak_markers"] = leaks
    return inspected


def _fixture_leaks(path: Path) -> list[str]:
    blobs: list[str] = []
    for file_path in path.rglob("*"):
        if not file_path.is_file() or ".git" in file_path.parts:
            continue
        blobs.append(file_path.read_text(encoding="utf-8", errors="replace"))
    text = "\n".join(blobs)
    return [marker for marker in _holdout_leak_markers() if marker in text]


def _loopback_port_listening(port: int) -> bool:
    import socket
    sock = socket.socket()
    try:
        sock.settimeout(0.2)
        return sock.connect_ex(("127.0.0.1", int(port))) == 0
    except OSError:
        return False
    finally:
        sock.close()


def _live_blockers(*, fixture: Mapping[str, Any], gate_ok: bool, authorized: bool) -> list[dict[str, Any]]:
    blockers: list[dict[str, Any]] = []
    if not authorized:
        blockers.append(
            {
                "code": "LEAD_AUTHORIZATION_REQUIRED",
                "required_env": _LEAD_AUTH_ENV,
            }
        )
    busy_lord_ports = [port for port in (18426, 18427) if _loopback_port_listening(port)]
    if busy_lord_ports and not cursor_lord_resident_backend_ready():
        blockers.append(
            {
                "code": "CURSOR_LORD_9B_PARTIAL_RESIDENT",
                "ports": busy_lord_ports,
                "resolution": (
                    "Cursor Lord Gate and backend must both be resident before isolated live"
                ),
            }
        )
    if fixture.get("exists") is not True:
        blockers.append({"code": "L1_FIXTURE_MISSING", "path": fixture.get("path")})
    elif fixture.get("standalone_git_dotgit_is_directory") is not True:
        blockers.append({"code": "L1_FIXTURE_DOTGIT_NOT_DIRECTORY", "path": fixture.get("path")})
    elif fixture.get("git_available") is not True:
        blockers.append({"code": "L1_FIXTURE_GIT_UNAVAILABLE", "path": fixture.get("path")})
    elif fixture.get("clean") is not True:
        blockers.append(
            {
                "code": "L1_FIXTURE_NOT_CLEAN",
                "path": fixture.get("path"),
                "porcelain_count": fixture.get("porcelain_count"),
            }
        )
    if fixture.get("holdout_or_oracle_leaked") is True:
        blockers.append(
            {
                "code": "L1_HOLDOUT_OR_ORACLE_LEAKED",
                "markers": fixture.get("leak_markers"),
            }
        )
    if not gate_ok:
        blockers.append({"code": "DISPOSABLE_GATE_IMPL_SELF_CHECK_FAILED"})
    return blockers


def prepare_practical_l1_dry_run(*, env: Mapping[str, str] | None = None) -> dict[str, Any]:
    source = os.environ if env is None else env
    fixture = _inspect_fixture()
    gate = disposable_gate_dry_run_self_check()
    authorized = lead_stage2_dev_tools_authorized(source)
    blockers = _live_blockers(
        fixture=fixture,
        gate_ok=gate.get("self_check_passed") is True,
        authorized=authorized,
    )
    harness_image = _resolve_planned_harness_image(source)
    llama_argv = _disposable_llama_argv(env=source)
    task_text = build_stage2_practical_l1_task_text()
    live_source = str(_FIXTURE_HOST)
    resident = cursor_lord_resident_backend_ready()
    planned_gate_port = _CURSOR_LORD_GATE_HOST_PORT if resident else _PLANNED_GATE_HOST_PORT
    planned_llama_port = _CURSOR_LORD_LLAMA_HOST_PORT if resident else _PLANNED_LLAMA_HOST_PORT
    containerized = _planned_containerized_harness_launch(
        mimo_source_host=live_source,
        gate_host_port=planned_gate_port,
        harness_image=str(harness_image["resolved_image"]),
        model_name=_CURSOR_LORD_MODEL if resident else "bench",
        context_window=_CURSOR_LORD_CONTEXT_WINDOW if resident else None,
    )
    disposable_gate = _planned_disposable_gate_launch(
        llama_host_port=planned_llama_port,
        gate_host_port=planned_gate_port,
        gate_self_check=gate,
    )
    if resident:
        disposable_gate = dict(disposable_gate)
        disposable_gate["resident_gate_reused"] = True
        disposable_gate["disposable_gate_started"] = False
        disposable_gate["backend_owner"] = "resident_cursor_lord"
        disposable_gate["implementation_module"] = "runtime/model_gate.py"
        disposable_gate["planned_container_name"] = "cursor-lord-mimo9b-dev"
        disposable_gate["backend_upstream"] = {
            "host": "127.0.0.1",
            "port": planned_llama_port,
            "model_alias": _CURSOR_LORD_MODEL,
        }
    return {
        "schema": _SCHEMA,
        "mode": "dry_run",
        "practical_case_id": _CASE_ID,
        "practical_task_mode": _TASK_MODE,
        "corpus_case_id": _CORPUS_ID,
        "equipment_class": _EQUIPMENT_CLASS,
        "stage1_inference_support": False,
        "stage2_complete": False,
        "live_9b_inference": False,
        "mimo_invoked_tools": False,
        "production_ai_mimo9b_touched": False,
        "launch_performed": False,
        "docker_invoked": False,
        "host_run_task_invoked": False,
        "harness_container_launched": False,
        "omit_skill_tools": False,
        "live_execution_blocked": len(blockers) > 0,
        "live_execution_blockers": blockers,
        "fixture_repository_inspected": fixture,
        "planned_live_mimo_source_host": live_source,
        "planned_harness_image": harness_image,
        "planned_tools": list(_PLANNED_TOOLS),
        "planned_repo": _CONTAINER_WORKSPACE,
        "planned_disposable_llama_host_port": planned_llama_port,
        "planned_disposable_gate_host_port": planned_gate_port,
        "resident_cursor_lord_backend": resident,
        "disposable_9b_forbidden_while_cursor_lord_resident": True,
        "backend_ownership": (
            resident_cursor_lord_ownership_record()
            if resident
            else disposable_stage2_ownership_record()
        ),
        "planned_container_name": _PLANNED_CONTAINER,
        "planned_image_digest_pin": _B13409_IMAGE_DIGEST,
        "planned_image_pinned": _DISPOSABLE_IMAGE_PINNED,
        "planned_production_image_digest_forbidden": _PRODUCTION_IMAGE_DIGEST_FORBIDDEN,
        "planned_llama_lock": _planned_llama_lock(),
        "planned_task_text": task_text,
        "planned_containerized_harness_launch": containerized,
        "planned_disposable_gate": disposable_gate,
        "disposable_server_argv": llama_argv,
        "lead_authorization_required_env": _LEAD_AUTH_ENV,
        "lead_authorization_present": authorized,
        "unauthorized_live_refusal_path": unauthorized_stage2_dev_tools_refusal_receipt(env=source)[
            "unauthorized_live_refusal_path"
        ],
        "holdout_mounted_into_model_workspace": False,
        "oracle_mounted_into_model_workspace": False,
        "wrapper_script": _WRAPPER_SCRIPT,
        "compose_file": _COMPOSE_FILE,
        "compose_override": _COMPOSE_STAGE2_GIT_OVERRIDE,
    }


def _new_evidence_dir() -> Path:
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    case_slug = _CASE_ID.lower().replace("-", "_")
    return _HARNESS_ROOT / "evidence" / f"stage2_practical_{case_slug}_{stamp}"


def _run_node_reproduce(cwd: Path) -> dict[str, Any]:
    proc = subprocess.run(
        [_resolve_node_binary(), "reproduce.cjs"],
        cwd=cwd,
        capture_output=True,
        text=True,
        timeout=10,
        check=False,
    )
    return {
        "exit": proc.returncode,
        "stdout": (proc.stdout or "")[-500:],
        "stderr": (proc.stderr or "")[-700:],
        "assertion": "AssertionError" in (proc.stderr or ""),
    }


def grade_practical_l1_candidate(candidate_dir: Path) -> dict[str, Any]:
    """Independent Lead grade. Holdout is applied only here, never in the model workspace."""
    patch_path = candidate_dir / "candidate.patch"
    status_path = candidate_dir / "candidate.status"
    patch = patch_path.read_bytes() if patch_path.is_file() else b""
    status = status_path.read_text(encoding="utf-8") if status_path.is_file() else ""
    grade: dict[str, Any] = {
        "case_id": _CASE_ID,
        "corpus_case_id": _CORPUS_ID,
        "practical_task_mode": _TASK_MODE,
        "patch_bytes": len(patch),
        "patch_sha256": hashlib.sha256(patch).hexdigest(),
        "candidate_status": status,
        "public_pass": False,
        "holdout_pass": False,
        "source_only_change": False,
        "changed_paths": [],
        "holdout_mounted_into_model_workspace": False,
    }
    with tempfile.TemporaryDirectory(prefix="stage2-l1-grade-") as tmp:
        public_root = Path(tmp) / "public"
        holdout_root = Path(tmp) / "holdout"
        shutil.copytree(_FIXTURE_HOST, public_root, ignore=shutil.ignore_patterns(".git"))
        shutil.copytree(_FIXTURE_HOST, holdout_root, ignore=shutil.ignore_patterns(".git"))
        holdout_src = subprocess.check_output(
            [
                _resolve_node_binary(),
                "-e",
                "const s=require(process.argv[1]);"
                "const c=s.select(process.argv[2]);"
                "process.stdout.write(s.payload(c,{holdout:true})['reproduce.cjs']);",
                str(_SUITE_PATH),
                _CORPUS_ID,
            ],
            text=True,
        )
        (holdout_root / "reproduce.cjs").write_text(holdout_src, encoding="utf-8")
        if patch:
            apply_public = subprocess.run(
                ["git", "apply", "--unsafe-paths", "-"],
                cwd=public_root,
                input=patch,
                capture_output=True,
                check=False,
            )
            apply_holdout = subprocess.run(
                ["git", "apply", "--unsafe-paths", "-"],
                cwd=holdout_root,
                input=patch,
                capture_output=True,
                check=False,
            )
            grade["public_apply_exit"] = apply_public.returncode
            grade["holdout_apply_exit"] = apply_holdout.returncode
            if apply_public.returncode != 0:
                grade["public_apply_stderr"] = (apply_public.stderr or b"").decode("utf-8", "replace")[-400:]
        public_run = _run_node_reproduce(public_root)
        holdout_run = _run_node_reproduce(holdout_root)
        grade["public_run"] = public_run
        grade["holdout_run"] = holdout_run
        grade["public_pass"] = public_run["exit"] == 0
        grade["holdout_pass"] = holdout_run["exit"] == 0
        changed = []
        protected = ["reproduce.cjs", "package.json", "README.md"]
        source_files = sorted(
            str(path.relative_to(_FIXTURE_HOST))
            for path in (_FIXTURE_HOST / "src").glob("*.cjs")
        )
        for rel in source_files + protected:
            original = (_FIXTURE_HOST / rel).read_text(encoding="utf-8")
            current_path = public_root / rel
            current = current_path.read_text(encoding="utf-8") if current_path.is_file() else ""
            if original != current:
                changed.append(rel)
        grade["changed_paths"] = changed
        grade["source_only_change"] = bool(changed) and all(path.startswith("src/") for path in changed)
        grade["fixed_source"] = {
            rel: (public_root / rel).read_text(encoding="utf-8")
            for rel in source_files
            if (public_root / rel).is_file()
        }
    grade["practical_l1_pass"] = bool(
        grade["public_pass"] and grade["holdout_pass"] and grade["source_only_change"]
    )
    return grade


def execute_practical_l1_live(*, env: Mapping[str, str] | None = None) -> dict[str, Any]:
    source = os.environ if env is None else env
    if not lead_stage2_dev_tools_authorized(source):
        raise Stage2DevToolsRefusedError(
            f"refused: set {_LEAD_AUTH_ENV} to authorize Stage 2 development-tool live execution"
        )
    plan = prepare_practical_l1_dry_run(env=source)
    if plan.get("live_execution_blocked"):
        raise Stage2DevToolsRefusedError(
            "refused: Stage 2 practical L1 live execution blockers remain"
        )
    out_dir = _new_evidence_dir()
    receipt = orchestrate_live_stage2_development_tool_run(plan, evidence_dir=out_dir)
    grade = grade_practical_l1_candidate(out_dir / "candidate")
    (out_dir / "independent_grade.json").write_text(
        json.dumps(grade, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    receipt = dict(receipt)
    receipt["practical_case_id"] = _CASE_ID
    receipt["practical_task_mode"] = _TASK_MODE
    receipt["corpus_case_id"] = _CORPUS_ID
    receipt["independent_grade"] = {
        "practical_l1_pass": grade["practical_l1_pass"],
        "public_pass": grade["public_pass"],
        "holdout_pass": grade["holdout_pass"],
        "source_only_change": grade["source_only_change"],
        "changed_paths": grade["changed_paths"],
    }
    receipt["stage2_complete"] = False
    (out_dir / "stage2_practical_l1_receipt.json").write_text(
        json.dumps(receipt, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    return receipt


def main() -> int:
    parser = argparse.ArgumentParser(description="Stage 2 practical L1 repair runner")
    parser.add_argument("--execute", action="store_true")
    parser.add_argument("--case", default="L1-01", choices=sorted(_CASE_SPECS))
    args = parser.parse_args()
    select_practical_case(args.case)
    if args.execute:
        try:
            receipt = execute_practical_l1_live()
        except Stage2DevToolsRefusedError as exc:
            print(json.dumps({"mode": "refused", "reason": str(exc), "stage2_complete": False}, indent=2))
            return 1
        print(json.dumps(receipt, ensure_ascii=False, indent=2))
        return 0 if receipt.get("mode") == "live" else 2
    receipt = prepare_practical_l1_dry_run()
    print(json.dumps(receipt, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
