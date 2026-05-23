"""FastAPI app smoke tests."""

from __future__ import annotations

import asyncio

import pytest


@pytest.mark.asyncio
async def test_app_constructs():
    from backend.app.main import create_app

    app = create_app()
    routes = [getattr(r, "path", None) for r in app.routes]
    for expected in (
        "/health",
        "/onboarding/providers",
        "/onboarding/keys",
        "/chat/ask",
        "/chat/run",
        "/agents/roles",
        "/agents/models",
        "/agents/events",
        "/memory/episodic",
        "/tools",
        "/settings",
        "/autonomy/goals",
        "/autonomy/loop/start",
        "/reasoning/solve",
        "/reasoning/strategies",
        "/knowledge/graph",
        "/knowledge/graph/full",
        "/knowledge/entity",
        # Phase 3.4
        "/web/capture",
        # Phase 3.5 — stub status is mounted even when feature is off
        "/self-improve/status",
    ):
        assert expected in routes, f"missing route {expected}"


@pytest.mark.asyncio
async def test_self_improve_disabled_by_default():
    """Phase 3.5 — when autoimprove is off, the stub returns 403-style status."""
    from backend.app.main import create_app

    app = create_app()
    routes = [getattr(r, "path", None) for r in app.routes]
    # The real endpoints should NOT be present when disabled.
    assert "/self-improve/propose" not in routes
    assert "/self-improve/accept" not in routes


@pytest.mark.asyncio
async def test_self_improve_enabled_mounts_routes(monkeypatch):
    """Toggling experimental.autoimprove_enabled mounts the real router."""
    from backend.app.main import create_app
    from backend.app.user_settings import get_settings_manager

    sm = get_settings_manager()
    base = sm.get().model_copy()
    sm._settings = base.model_copy(update={
        "experimental": base.experimental.model_copy(update={"autoimprove_enabled": True}),
    })
    try:
        app = create_app()
        routes = [getattr(r, "path", None) for r in app.routes]
        assert "/self-improve/propose" in routes
        assert "/self-improve/accept" in routes
        assert "/self-improve/history" in routes
    finally:
        sm._settings = base


@pytest.mark.asyncio
async def test_provider_info():
    from backend.app.routes.onboarding import providers_info

    info = providers_info()
    assert {"mistral", "nvidia", "google", "groq"}.issubset(set(info.keys()))
    assert "openrouter" in info
    assert "cerebras" in info
    assert "together" in info
    for k, v in info.items():
        assert v["label"]
        assert v["console"].startswith("https://")
        assert v["steps"], k


@pytest.mark.asyncio
async def test_council_init():
    from backend.app.agents.council import Council

    c = Council()
    assert c.tools is not None
    assert c.router is not None


@pytest.mark.asyncio
async def test_bus_pubsub():
    from backend.app.agents.bus import Event, MessageBus

    bus = MessageBus()
    q = await bus.subscribe()
    await bus.publish(Event(kind="system.log", content="hello"))
    ev = await asyncio.wait_for(q.get(), timeout=1.0)
    assert ev.kind == "system.log"
    assert ev.content == "hello"
    await bus.unsubscribe(q)
