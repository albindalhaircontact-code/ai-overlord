"""Phase 3.3 — knowledge graph ingestion + graph view tests."""

from __future__ import annotations

from pathlib import Path

from backend.app.memory.knowledge_graph import KnowledgeGraph


def test_ingest_search_results_creates_query_and_hits(tmp_path: Path) -> None:
    kg = KnowledgeGraph(path=tmp_path / "kg.json")
    hits = [
        {"title": "Lisbon - Wikipedia", "url": "https://en.wikipedia.org/wiki/Lisbon", "snippet": "Capital of Portugal"},
        {"title": "Top 10 things to do in Lisbon", "url": "https://example.com/lisbon", "snippet": "guide"},
        {"title": "Lisbon weather", "url": "https://weather.example.com/lisbon", "snippet": "forecast"},
    ]

    res = kg.ingest_search_results("lisbon trip", hits)
    # 1 query + 3 webhits + 3 host nodes (one per unique domain)
    assert res["new_nodes"] >= 7
    assert res["new_edges"] >= 6
    stats = kg.stats()
    assert stats["total_nodes"] >= 7
    assert stats["total_edges"] >= 6


def test_ingest_search_results_deduplicates_on_re_search(tmp_path: Path) -> None:
    kg = KnowledgeGraph(path=tmp_path / "kg.json")
    hits = [
        {"title": "Lisbon", "url": "https://en.wikipedia.org/wiki/Lisbon", "snippet": "Capital"},
    ]
    first = kg.ingest_search_results("lisbon", hits)
    second = kg.ingest_search_results("lisbon", hits)
    assert first["new_nodes"] >= 2
    # Same URL + same query → nothing new on second pass.
    assert second["new_nodes"] == 0
    assert second["new_edges"] == 0


def test_ingest_web_capture_idempotent(tmp_path: Path) -> None:
    kg = KnowledgeGraph(path=tmp_path / "kg.json")
    a = kg.ingest_web_capture(
        url="https://en.wikipedia.org/wiki/Lisbon",
        title="Lisbon - Wikipedia",
        selection="Capital of Portugal",
    )
    b = kg.ingest_web_capture(
        url="https://en.wikipedia.org/wiki/Lisbon",
        title="Lisbon - Wikipedia (refresh)",
        selection="updated selection",
    )
    assert a["id"] == b["id"]
    entity = kg.get_entity(a["id"])
    assert entity is not None
    # The most recent capture overwrites the snippet/title.
    assert entity["snippet"] == "updated selection"


def test_as_graph_view_returns_consistent_slice(tmp_path: Path) -> None:
    kg = KnowledgeGraph(path=tmp_path / "kg.json")
    kg.ingest_search_results(
        "lisbon",
        [
            {"title": "A", "url": "https://a.example/1", "snippet": ""},
            {"title": "B", "url": "https://b.example/2", "snippet": ""},
        ],
    )
    view = kg.as_graph_view(limit=200)
    assert "nodes" in view and "edges" in view
    ids = {n["id"] for n in view["nodes"]}
    for e in view["edges"]:
        assert e["source"] in ids
        assert e["target"] in ids
    # Every node has a degree field for force-layout sizing.
    assert all("degree" in n for n in view["nodes"])
