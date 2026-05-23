"""Web search tool.

Uses DuckDuckGo by default (no API key needed). Optional Tavily API key
(``TAVILY_API_KEY``) gives higher-quality results when configured.

Phase 3.3: every successful search auto-ingests the hits into the knowledge
graph as :code:`Query` + :code:`WebHit` + :code:`Host` nodes so the user can
visualize the agent's research footprint.
"""

from __future__ import annotations

import os
from typing import Any

from ..log import get_logger
from .registry import Tool, ToolResult

log = get_logger(__name__)


class WebSearchTool(Tool):
    name = "web_search"
    description = (
        "Search the public web for a query. Returns top results with title, URL, and a snippet."
    )
    parameters = {
        "type": "object",
        "properties": {
            "query": {"type": "string", "description": "Search query"},
            "max_results": {
                "type": "integer",
                "description": "How many results to return (1-10)",
                "default": 5,
            },
        },
        "required": ["query"],
    }

    async def run(self, args: dict[str, Any]) -> ToolResult:
        query = args["query"]
        n = int(args.get("max_results", 5))
        tavily_key = os.environ.get("TAVILY_API_KEY")
        if tavily_key:
            result = await self._tavily(query, n, tavily_key)
        else:
            result = await self._ddg(query, n)

        if result.ok:
            self._ingest(query, result.meta.get("hits", []))
        return result

    @staticmethod
    def _format_hits(hits: list[dict[str, Any]]) -> str:
        lines = []
        for h in hits:
            title = h.get("title") or h.get("url") or ""
            url = h.get("url") or h.get("href") or ""
            snippet = (h.get("snippet") or h.get("body") or h.get("content") or "")[:300]
            lines.append(f"- {title} ({url})\n  {snippet}")
        return "\n".join(lines)

    def _ingest(self, query: str, hits: list[dict[str, Any]]) -> None:
        if not hits:
            return
        try:
            from ..memory.knowledge_graph import get_kg

            get_kg().ingest_search_results(query, hits, source="web_search")
        except Exception as e:  # noqa: BLE001
            log.warning("web_search.kg_ingest_fail", error=str(e)[:200])

    async def _ddg(self, query: str, n: int) -> ToolResult:
        try:
            from duckduckgo_search import DDGS  # type: ignore

            hits: list[dict[str, Any]] = []
            with DDGS() as ddgs:
                for r in ddgs.text(query, max_results=n):
                    hits.append({
                        "title": r.get("title", ""),
                        "url": r.get("href", ""),
                        "snippet": r.get("body", ""),
                    })
            if not hits:
                return ToolResult(ok=False, output="no results")
            return ToolResult(
                ok=True,
                output=self._format_hits(hits),
                meta={"engine": "ddg", "hits": hits},
            )
        except Exception as e:  # noqa: BLE001
            return ToolResult(ok=False, output=f"web_search error: {e}")

    async def _tavily(self, query: str, n: int, key: str) -> ToolResult:
        try:
            import httpx

            async with httpx.AsyncClient(timeout=30.0) as c:
                r = await c.post(
                    "https://api.tavily.com/search",
                    json={"api_key": key, "query": query, "max_results": n},
                )
                r.raise_for_status()
                data = r.json()
                hits = [
                    {
                        "title": item.get("title", ""),
                        "url": item.get("url", ""),
                        "snippet": item.get("content", ""),
                    }
                    for item in data.get("results", [])
                ]
                return ToolResult(
                    ok=bool(hits),
                    output=self._format_hits(hits) or "no results",
                    meta={"engine": "tavily", "hits": hits},
                )
        except Exception as e:  # noqa: BLE001
            return ToolResult(ok=False, output=f"tavily error: {e}")
