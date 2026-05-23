"""Phase 3.5 — self-improvement sandbox API.

The agent proposes code changes on a dedicated git branch, the test suite
runs in the sandbox, and the user explicitly accepts (HITL-gated merge) or
rejects (branch deletion) the resulting diff. Disabled by default; only
mounted when ``settings.experimental.autoimprove_enabled`` is true.
"""

from __future__ import annotations

import json
import time
from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from ..agents.bus import Event, get_bus
from ..autonomy.self_improve import ImprovementAttempt, SelfImprover
from ..hitl import get_hitl
from ..log import get_logger
from ..providers import get_registry
from ..providers.base import ChatMessage
from ..providers.router import ModelRouter, TaskProfile
from ..user_settings import get_settings_manager

router = APIRouter(prefix="/self-improve", tags=["self-improve"])
log = get_logger(__name__)

_improver = SelfImprover()
_proposals: dict[str, ImprovementAttempt] = {}


class ProposeRequest(BaseModel):
    goal: str
    max_files: int = 5
    extra_context: str = ""


class AcceptRequest(BaseModel):
    branch: str


class RejectRequest(BaseModel):
    branch: str
    reason: str = ""


class ProposalView(BaseModel):
    branch: str
    description: str
    files_changed: list[str] = Field(default_factory=list)
    tests_passed: bool = False
    test_output: str = ""
    merged: bool = False
    rolled_back: bool = False
    created_at: float = Field(default_factory=time.time)


def _to_view(attempt: ImprovementAttempt) -> ProposalView:
    return ProposalView(
        branch=attempt.branch_name,
        description=attempt.description,
        files_changed=attempt.files_changed,
        tests_passed=attempt.test_passed,
        test_output=attempt.test_output[-2000:],
        merged=attempt.merged,
        rolled_back=attempt.rolled_back,
        created_at=attempt.created_at,
    )


def _require_enabled() -> None:
    if not get_settings_manager().get().experimental.autoimprove_enabled:
        raise HTTPException(status_code=403, detail="auto-improvement disabled in settings")


async def _generate_changes(goal: str, extra_context: str, max_files: int) -> dict[str, str]:
    """Ask the LLM for a JSON map of file_path -> new_content."""
    reg = get_registry()
    if not reg.has_any():
        raise HTTPException(status_code=412, detail="no providers configured")
    router_obj = ModelRouter(reg)
    prompt = (
        "You are a senior engineer modifying the AI Overlord repository.\n"
        f"GOAL: {goal}\n\n"
        f"CONTEXT (optional): {extra_context[:2000]}\n\n"
        "Respond with ONLY a JSON object of the form\n"
        '{"changes": {"path/to/file.py": "<full new file content>", ...}}\n'
        f"At most {max_files} files. The content MUST be the COMPLETE new file body. "
        "Keep changes minimal and focused on the goal."
    )
    resp = await router_obj.chat(
        [ChatMessage(role="user", content=prompt)],
        profile=TaskProfile(capability="code"),
        temperature=0.1,
        max_tokens=4096,
    )
    raw = resp.text.strip()
    if "```" in raw:
        chunk = raw.split("```")[1]
        if chunk.startswith("json"):
            chunk = chunk[4:]
        raw = chunk
    try:
        data = json.loads(raw)
    except json.JSONDecodeError as e:
        raise HTTPException(status_code=502, detail=f"LLM returned non-JSON: {e}") from e

    changes = data.get("changes", {}) if isinstance(data, dict) else {}
    if not isinstance(changes, dict) or not changes:
        raise HTTPException(status_code=502, detail="no file changes returned")
    return {str(k): str(v) for k, v in list(changes.items())[:max_files]}


@router.post("/propose")
async def propose(req: ProposeRequest) -> dict[str, Any]:
    _require_enabled()
    if not req.goal.strip():
        raise HTTPException(status_code=400, detail="goal is required")

    changes = await _generate_changes(req.goal, req.extra_context, max_files=max(1, min(req.max_files, 10)))
    attempt = await _improver.attempt_improvement(req.goal, changes)
    _proposals[attempt.branch_name] = attempt

    bus = get_bus()
    try:
        await bus.publish(Event(
            kind="self_improve.propose",
            actor="self_improver",
            content=req.goal,
            meta={
                "branch": attempt.branch_name,
                "files": attempt.files_changed,
                "tests_passed": attempt.test_passed,
            },
        ))
    except Exception as e:  # noqa: BLE001
        log.warning("self_improve.bus_publish_fail", error=str(e)[:200])

    return {
        "ok": attempt.test_passed and not attempt.rolled_back,
        "proposal": _to_view(attempt).model_dump(),
    }


@router.post("/accept")
async def accept(req: AcceptRequest) -> dict[str, Any]:
    _require_enabled()
    attempt = _proposals.get(req.branch)
    if attempt is None:
        raise HTTPException(status_code=404, detail="proposal not found")
    if attempt.rolled_back:
        raise HTTPException(status_code=409, detail="proposal was rolled back")
    if not attempt.test_passed:
        raise HTTPException(status_code=409, detail="proposal did not pass tests")

    # HITL gate — defaults ON for this category.
    approved = await get_hitl().request_approval(
        action_type="self_improve_accept",
        description=f"Merge self-improvement branch {req.branch}",
        details={"branch": req.branch, "files": attempt.files_changed},
        risk_level="high",
        timeout=600.0,
    )
    if not approved:
        raise HTTPException(status_code=403, detail="rejected by HITL")

    rc, out = _improver._run_git("checkout", "main")
    if rc != 0:
        raise HTTPException(status_code=500, detail=f"git checkout main failed: {out}")
    rc, out = _improver._run_git("merge", "--no-ff", req.branch, "-m", f"merge {req.branch}")
    if rc != 0:
        raise HTTPException(status_code=500, detail=f"merge failed: {out}")
    attempt.merged = True

    bus = get_bus()
    try:
        await bus.publish(Event(
            kind="self_improve.accept",
            actor="user",
            content=f"Merged {req.branch}",
            meta={"branch": req.branch},
        ))
    except Exception as e:  # noqa: BLE001
        log.warning("self_improve.bus_publish_fail", error=str(e)[:200])

    return {"ok": True, "branch": req.branch, "proposal": _to_view(attempt).model_dump()}


@router.post("/reject")
async def reject(req: RejectRequest) -> dict[str, Any]:
    _require_enabled()
    attempt = _proposals.get(req.branch)
    if attempt is None:
        raise HTTPException(status_code=404, detail="proposal not found")
    _improver.rollback(attempt)

    bus = get_bus()
    try:
        await bus.publish(Event(
            kind="self_improve.reject",
            actor="user",
            content=req.reason or f"Rejected {req.branch}",
            meta={"branch": req.branch, "reason": req.reason},
        ))
    except Exception as e:  # noqa: BLE001
        log.warning("self_improve.bus_publish_fail", error=str(e)[:200])

    return {"ok": True, "branch": req.branch, "proposal": _to_view(attempt).model_dump()}


@router.get("/history")
def history() -> dict[str, Any]:
    _require_enabled()
    items = [_to_view(a).model_dump() for a in _improver.get_history()]
    return {"items": items}


@router.get("/status")
def status() -> dict[str, Any]:
    return {"enabled": get_settings_manager().get().experimental.autoimprove_enabled}
