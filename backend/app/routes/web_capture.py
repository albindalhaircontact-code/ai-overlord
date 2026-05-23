"""Phase 3.4 — endpoint backing the Chrome companion extension.

The extension posts the current page (or selected text) to ``/web/capture``;
we ingest it into the knowledge graph and emit a ``knowledge.ingest`` event so
the desktop UI can react in real time.
"""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from ..agents.bus import Event, get_bus
from ..log import get_logger
from ..memory.knowledge_graph import get_kg
from ..user_settings import get_settings_manager

router = APIRouter(prefix="/web", tags=["web-capture"])
log = get_logger(__name__)


class WebCaptureRequest(BaseModel):
    url: str
    title: str = ""
    selection: str = ""
    screenshot: str = ""
    meta: dict[str, Any] = Field(default_factory=dict)


@router.post("/capture")
async def capture(req: WebCaptureRequest) -> dict:
    if not req.url.strip():
        raise HTTPException(status_code=400, detail="url is required")

    settings = get_settings_manager().get()
    if not settings.experimental.accept_web_capture:
        raise HTTPException(status_code=403, detail="web capture disabled in settings")

    kg = get_kg()
    captured = kg.ingest_web_capture(
        url=req.url,
        title=req.title,
        selection=req.selection,
        screenshot_url=req.screenshot,
    )
    if not captured.get("id"):
        raise HTTPException(status_code=400, detail="failed to ingest capture")

    bus = get_bus()
    try:
        await bus.publish(Event(
            kind="knowledge.ingest",
            actor="chrome_extension",
            content=f"Captured: {captured['label']}",
            meta={"source": "chrome_extension", "node_id": captured["id"], "url": req.url},
        ))
    except Exception as e:  # noqa: BLE001
        log.warning("web_capture.bus_publish_fail", error=str(e)[:200])

    log.info("web_capture.ingested", url=req.url[:120], node_id=captured["id"])
    return {"ok": True, "node": captured}


@router.get("/capture/status")
def status() -> dict:
    settings = get_settings_manager().get()
    return {
        "enabled": settings.experimental.accept_web_capture,
    }
