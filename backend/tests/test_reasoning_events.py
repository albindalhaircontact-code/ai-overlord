"""Phase 3.2 — verify each reasoning strategy publishes intermediate events.

The strategies are exercised against a tiny in-memory stub router so the tests
run in deterministic milliseconds without touching any real provider.
"""

from __future__ import annotations

import asyncio
from collections.abc import Iterable

import pytest

from backend.app.agents.bus import Event, MessageBus
from backend.app.providers.base import ChatResponse
from backend.app.reasoning.constitutional import ConstitutionalCritic
from backend.app.reasoning.debate import MultiAgentDebate
from backend.app.reasoning.deliberate import DeliberateReasoner, Strategy
from backend.app.reasoning.reflexion import ReflexionLoop
from backend.app.reasoning.tree_of_thoughts import TreeOfThoughts


class _StubRouter:
    """Minimal router returning canned ChatResponses. Each call yields the
    next response from ``replies`` (looping forever once exhausted)."""

    def __init__(self, replies: Iterable[str]) -> None:
        self._replies = list(replies)
        self.calls = 0

    async def chat(self, messages, profile=None, **kwargs) -> ChatResponse:  # noqa: ANN001
        text = self._replies[self.calls % len(self._replies)]
        self.calls += 1
        return ChatResponse(text=text, model="stub", provider="stub")


def _drain(q: asyncio.Queue[Event]) -> list[Event]:
    out: list[Event] = []
    while not q.empty():
        out.append(q.get_nowait())
    return out


@pytest.mark.asyncio
async def test_tot_publishes_expand_and_solution_events() -> None:
    bus = MessageBus()
    q = await bus.subscribe()

    router = _StubRouter([
        "1. First idea\n2. Second idea\n3. Third idea",  # expand
        "LIKELY",  # evaluate
        "Final answer.",  # synthesize
    ])
    tot = TreeOfThoughts(router, max_depth=1, branching_factor=2, beam_width=2, bus=bus)
    await tot.solve("Plan a tiny trip")

    kinds = {ev.kind for ev in _drain(q)}
    assert "reasoning.tot.expand" in kinds
    assert "reasoning.tot.solution" in kinds


@pytest.mark.asyncio
async def test_reflexion_publishes_iterate_events() -> None:
    bus = MessageBus()
    q = await bus.subscribe()

    router = _StubRouter([
        "Attempt content",
        "evaluation rationale SCORE: 0.2",
        "reflection text",
    ])
    loop = ReflexionLoop(router, max_trials=2, pass_threshold=0.99, bus=bus)
    await loop.solve("Calculate something")

    kinds = {ev.kind for ev in _drain(q)}
    assert "reasoning.reflexion.attempt" in kinds
    assert "reasoning.reflexion.evaluate" in kinds
    assert "reasoning.reflexion.iterate" in kinds


@pytest.mark.asyncio
async def test_debate_publishes_position_and_judge_events() -> None:
    bus = MessageBus()
    q = await bus.subscribe()

    router = _StubRouter([
        "Initial argument",
        "Initial argument",
        "NO",  # consensus check -> proceed
        "Revised argument",
        "Revised argument",
        "Judge synthesis",
    ])
    debate = MultiAgentDebate(router, num_debaters=2, max_rounds=1, bus=bus)
    await debate.solve("Should X vs Y?")

    kinds = {ev.kind for ev in _drain(q)}
    assert "reasoning.debate.position" in kinds
    assert "reasoning.debate.judge" in kinds


@pytest.mark.asyncio
async def test_constitutional_publishes_critique_events() -> None:
    bus = MessageBus()
    q = await bus.subscribe()

    router = _StubRouter([
        "1. FAIL: incomplete\n2. PASS: ok\n3. PASS: ok\n4. PASS: ok\n5. PASS: ok",
        "Revised response text",
        "1. PASS: ok\n2. PASS: ok\n3. PASS: ok\n4. PASS: ok\n5. PASS: ok",
    ])
    critic = ConstitutionalCritic(router, max_revisions=2, bus=bus)
    await critic.critique_and_revise("Task", "Initial response")

    kinds = {ev.kind for ev in _drain(q)}
    assert "reasoning.constitutional.critique" in kinds
    assert "reasoning.constitutional.revise" in kinds


@pytest.mark.asyncio
async def test_deliberate_emits_start_and_finish() -> None:
    bus = MessageBus()
    q = await bus.subscribe()

    router = _StubRouter(["Direct response."])
    reasoner = DeliberateReasoner(router, bus=bus)
    await reasoner.solve("Quick question?", strategy_override=Strategy.DIRECT)

    kinds = [ev.kind for ev in _drain(q)]
    assert "reasoning.start" in kinds
    assert "reasoning.finish" in kinds
