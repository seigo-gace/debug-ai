"""Thin adapter over pinned Lord skill selection.

Reuses getRoleSkills, keywordScore, selectSkills, resolveSkills, and
compileInvocation from debug-ai 8f20d33f. This module does not invent a
second skill policy and does not force Skill loads.
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
from pathlib import Path
from typing import Any


PINNED_LORD_SHA = "8f20d33f0b0c03757631235191b9ac871e723c7b"
_BRIDGE_JS = Path(__file__).resolve().with_name("mimo_lord_skill_bridge.js")
_DEFAULT_ROOT = Path(__file__).resolve().parent / "vendor" / "lord-8f20d33f"
_HOST_NODE_MODULES = Path("/home/admin1/projects/debug-ai/node_modules")
_CONTAINER_NODE_MODULES = Path("/opt/lord-node_modules")


def _lord_root() -> Path:
    override = os.environ.get("MIMO_LORD_ROOT", "").strip()
    return Path(override) if override else _DEFAULT_ROOT


def _node_bin() -> str:
    found = shutil.which("node")
    if not found:
        raise FileNotFoundError("node is required for the Lord skill bridge")
    return found


def _node_env() -> dict[str, str]:
    env = dict(os.environ)
    env["MIMO_LORD_ROOT"] = str(_lord_root())
    node_modules = env.get("NODE_PATH", "").strip()
    if not node_modules:
        if _CONTAINER_NODE_MODULES.is_dir():
            node_modules = str(_CONTAINER_NODE_MODULES)
        elif _HOST_NODE_MODULES.is_dir():
            node_modules = str(_HOST_NODE_MODULES)
    if node_modules:
        env["NODE_PATH"] = node_modules
    return env


def _call(op: str, payload: dict[str, Any]) -> Any:
    completed = subprocess.run(
        [_node_bin(), str(_BRIDGE_JS), op, json.dumps(payload, ensure_ascii=False)],
        check=False,
        capture_output=True,
        text=True,
        env=_node_env(),
        timeout=15,
    )
    if completed.returncode != 0:
        raise RuntimeError((completed.stderr or completed.stdout or "LORD_SKILL_BRIDGE_FAILED")[-400:])
    body = json.loads(completed.stdout)
    return body["result"]


def get_role_skills(role: str) -> list[str]:
    return list(_call("getRoleSkills", {"role": role}))


def keyword_score(skill_id: str, task: str) -> int:
    return int(_call("keywordScore", {"skillId": skill_id, "task": task}))


def select_skills(role: str, task: str, max_skills: int | None = None) -> list[str]:
    return list(_call("selectSkills", {"role": role, "task": task, "maxSkills": max_skills}))


def resolve_skills(
    role: str,
    task: str,
    max_skills: int | None = None,
    selected_skill_ids: list[str] | None = None,
) -> dict[str, Any]:
    return dict(_call("resolveSkills", {
        "role": role,
        "task": task,
        "maxSkills": max_skills,
        "selectedSkillIds": selected_skill_ids,
    }))


def compile_invocation(role: str, task: str, max_skills: int | None = None) -> dict[str, Any]:
    return dict(_call("compileInvocation", {"role": role, "task": task, "maxSkills": max_skills}))


def recommend_patch_skills(task: str) -> dict[str, Any]:
    """Advisory Lord selection for Stage 2 patch work. Does not load Skills."""
    record: dict[str, Any] = {
        "schema": "ai-core.mimo-lord-skill-selection/v1",
        "pinned": PINNED_LORD_SHA,
        "role": "patch_engineer",
        "forced_load": False,
        "available": False,
    }
    try:
        role_skills = get_role_skills("patch_engineer")
        selected = select_skills("patch_engineer", task, max_skills=3)
        resolved = resolve_skills("patch_engineer", task, max_skills=3)
        compiled = compile_invocation("patch_engineer", task, max_skills=3)
        scores = {
            skill_id: keyword_score(skill_id, task)
            for skill_id in selected
        }
    except (OSError, RuntimeError, ValueError, json.JSONDecodeError) as error:
        record["reason"] = str(error)[:240]
        return record
    record.update({
        "available": True,
        "role_skill_ids": role_skills,
        "selected_skill_ids": selected,
        "resolved": resolved,
        "compiled_skill_ids": compiled.get("selected_skill_ids"),
        "compiled_mode": compiled.get("skill_selection_mode"),
        "keyword_scores": scores,
        "public_asset": {
            "name": "Lord",
            "component": "invocation-compiler.selectSkills",
            "revision": PINNED_LORD_SHA,
        },
    })
    return record
