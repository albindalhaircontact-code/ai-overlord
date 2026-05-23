import { useEffect, useMemo, useRef, useState } from 'react';
import { apiJSON } from '../api';
import { useStore } from '../store';

type GraphNode = {
  id: string;
  label: string;
  type: string;
  degree?: number;
  url?: string;
  snippet?: string;
  source?: string;
  updated_at?: number;
};

type GraphEdge = {
  source: string;
  target: string;
  relation: string;
};

type GraphView = {
  nodes: GraphNode[];
  edges: GraphEdge[];
  total_nodes?: number;
  total_edges?: number;
};

const TYPE_COLORS: Record<string, string> = {
  query: '#7cd1ff',
  webhit: '#b58cff',
  host: '#86efac',
  person: '#fb7185',
  org: '#fbbf24',
  concept: '#a5b4fc',
  place: '#fda4af',
  event: '#34d399',
  default: '#94a3b8',
};

type SimNode = GraphNode & { x: number; y: number; vx: number; vy: number };

/**
 * Phase 3.3 — hand-rolled SVG force-directed knowledge graph.
 *
 * Kept dependency-free (no reactflow, no d3) so the bundle stays small.
 * We run ~120 iterations of a Fruchterman–Reingold-ish layout once on each
 * data refresh, then render with plain SVG and let React handle re-renders.
 */
export function KnowledgeGraphView() {
  const events = useStore((s) => s.events);
  const [data, setData] = useState<GraphView | null>(null);
  const [selected, setSelected] = useState<GraphNode | null>(null);
  const [loading, setLoading] = useState(true);
  const lastIngestTs = useRef(0);

  async function refresh() {
    try {
      const d = await apiJSON<GraphView>('/knowledge/graph/full?limit=200');
      setData(d);
    } catch (e) {
      console.error('graph load failed', e);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void refresh(); }, []);

  // Auto-refresh when web search ingestion / capture events land.
  useEffect(() => {
    const latest = events.find((e) => e.kind === 'knowledge.ingest');
    const ts = latest?.ts ?? 0;
    if (latest && ts > lastIngestTs.current) {
      lastIngestTs.current = ts;
      void refresh();
    }
  }, [events]);

  const layout = useMemo(() => layoutGraph(data), [data]);

  return (
    <div className="flex flex-col h-full">
      <div className="px-6 py-3 flex items-center gap-3 border-b border-glass-ring">
        <div className="text-[10px] uppercase tracking-widest text-ink-300 font-mono">
          knowledge graph
        </div>
        {data && (
          <div className="text-[10px] text-ink-300 font-mono">
            {data.nodes.length} / {data.total_nodes ?? data.nodes.length} nodes ·{' '}
            {data.edges.length} edges
          </div>
        )}
        <div className="flex-1" />
        <button onClick={refresh} className="px-2 py-1 text-[11px] glass rounded-lg hover:bg-white/10">
          refresh
        </button>
      </div>
      <div className="flex-1 flex min-h-0">
        <div className="flex-1 relative min-w-0 overflow-hidden">
          {loading && !data && (
            <div className="absolute inset-0 grid place-items-center text-ink-300 text-sm">
              Loading graph…
            </div>
          )}
          {!loading && data && data.nodes.length === 0 && (
            <div className="absolute inset-0 grid place-items-center text-ink-300 text-sm italic">
              Run a web search or capture a page to seed the graph.
            </div>
          )}
          {layout && (
            <GraphSVG
              nodes={layout.nodes}
              edges={layout.edges}
              onSelect={setSelected}
              selectedId={selected?.id ?? null}
            />
          )}
        </div>
        {selected && (
          <aside className="w-[280px] border-l border-glass-ring overflow-y-auto scrollbar-thin p-4 text-[12px]">
            <NodeDetails node={selected} data={data} onClose={() => setSelected(null)} />
          </aside>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// SVG layer
// ---------------------------------------------------------------------------

function GraphSVG({
  nodes, edges, onSelect, selectedId,
}: {
  nodes: SimNode[];
  edges: GraphEdge[];
  onSelect: (n: GraphNode) => void;
  selectedId: string | null;
}) {
  const positions = useMemo(() => {
    const map = new Map<string, SimNode>();
    nodes.forEach((n) => map.set(n.id, n));
    return map;
  }, [nodes]);

  // Compute viewBox from current positions.
  const bbox = useMemo(() => {
    if (nodes.length === 0) return { minX: 0, minY: 0, maxX: 100, maxY: 100 };
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const n of nodes) {
      if (n.x < minX) minX = n.x;
      if (n.y < minY) minY = n.y;
      if (n.x > maxX) maxX = n.x;
      if (n.y > maxY) maxY = n.y;
    }
    const pad = 50;
    return { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad };
  }, [nodes]);

  const viewBox = `${bbox.minX} ${bbox.minY} ${bbox.maxX - bbox.minX} ${bbox.maxY - bbox.minY}`;

  return (
    <svg viewBox={viewBox} preserveAspectRatio="xMidYMid meet" className="w-full h-full">
      <g>
        {edges.map((e, i) => {
          const a = positions.get(e.source);
          const b = positions.get(e.target);
          if (!a || !b) return null;
          return (
            <line
              key={i}
              x1={a.x} y1={a.y} x2={b.x} y2={b.y}
              stroke="rgba(255,255,255,0.18)"
              strokeWidth={1}
            />
          );
        })}
      </g>
      <g>
        {nodes.map((n) => {
          const color = TYPE_COLORS[n.type] || TYPE_COLORS.default;
          const r = Math.max(5, Math.min(16, 5 + (n.degree ?? 0) * 1.2));
          const isSelected = n.id === selectedId;
          return (
            <g
              key={n.id}
              transform={`translate(${n.x},${n.y})`}
              style={{ cursor: 'pointer' }}
              onClick={() => onSelect(n)}
            >
              <circle
                r={r}
                fill={color}
                fillOpacity={isSelected ? 1 : 0.85}
                stroke={isSelected ? '#fff' : 'rgba(0,0,0,0.4)'}
                strokeWidth={isSelected ? 2 : 1}
              />
              <text
                x={r + 4}
                y={3}
                fontSize={10}
                fill="rgba(231,236,243,0.95)"
                style={{ pointerEvents: 'none' }}
              >
                {(n.label || n.id).slice(0, 28)}
              </text>
            </g>
          );
        })}
      </g>
    </svg>
  );
}

function NodeDetails({
  node, data, onClose,
}: { node: GraphNode; data: GraphView | null; onClose: () => void }) {
  const neighbors = useMemo(() => {
    if (!data) return [] as { peer: GraphNode; relation: string; direction: 'out' | 'in' }[];
    const byId = new Map<string, GraphNode>(data.nodes.map((n) => [n.id, n]));
    const result: { peer: GraphNode; relation: string; direction: 'out' | 'in' }[] = [];
    for (const e of data.edges) {
      if (e.source === node.id) {
        const peer = byId.get(e.target);
        if (peer) result.push({ peer, relation: e.relation, direction: 'out' });
      } else if (e.target === node.id) {
        const peer = byId.get(e.source);
        if (peer) result.push({ peer, relation: e.relation, direction: 'in' });
      }
    }
    return result;
  }, [data, node.id]);

  return (
    <div>
      <div className="flex items-center justify-between mb-2">
        <div className="text-[10px] uppercase tracking-widest text-ink-300 font-mono">
          {node.type}
        </div>
        <button onClick={onClose} className="text-ink-300 hover:text-white text-[11px]">×</button>
      </div>
      <div className="text-ink-50 font-medium mb-2">{node.label || node.id}</div>
      {node.url && (
        <a href={node.url} target="_blank" rel="noreferrer" className="block text-[11px] text-[#7cd1ff] underline break-all mb-2">
          {node.url}
        </a>
      )}
      {node.snippet && (
        <div className="text-ink-200 whitespace-pre-wrap leading-snug mb-3 text-[11px]">
          {node.snippet.slice(0, 600)}
        </div>
      )}
      <div className="text-[10px] uppercase tracking-widest text-ink-300 font-mono mb-1">
        neighbors ({neighbors.length})
      </div>
      <div className="space-y-1">
        {neighbors.slice(0, 30).map((n, i) => (
          <div key={i} className="text-[11px] text-ink-100">
            <span className="text-ink-300">{n.direction === 'out' ? '→' : '←'} {n.relation}:</span>{' '}
            {n.peer.label || n.peer.id}
          </div>
        ))}
        {neighbors.length === 0 && <div className="text-ink-300 italic text-[11px]">No neighbors.</div>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Force-directed layout (Fruchterman-Reingold lite)
// ---------------------------------------------------------------------------

function layoutGraph(data: GraphView | null): { nodes: SimNode[]; edges: GraphEdge[] } | null {
  if (!data) return null;
  const W = 1000, H = 700;
  const nodes: SimNode[] = data.nodes.map((n, i) => ({
    ...n,
    x: W / 2 + Math.cos(i) * (40 + i * 4),
    y: H / 2 + Math.sin(i) * (40 + i * 4),
    vx: 0,
    vy: 0,
  }));
  const idx = new Map<string, SimNode>();
  nodes.forEach((n) => idx.set(n.id, n));

  const edges = data.edges.filter((e) => idx.has(e.source) && idx.has(e.target));
  if (nodes.length === 0) return { nodes, edges };

  const k = Math.sqrt((W * H) / nodes.length);
  const iterations = 120;
  let temp = W / 10;

  for (let iter = 0; iter < iterations; iter++) {
    // Repulsion
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i];
      a.vx = 0; a.vy = 0;
      for (let j = 0; j < nodes.length; j++) {
        if (i === j) continue;
        const b = nodes[j];
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        const dist = Math.sqrt(dx * dx + dy * dy) || 0.01;
        const force = (k * k) / dist;
        a.vx += (dx / dist) * force;
        a.vy += (dy / dist) * force;
      }
    }
    // Attraction along edges
    for (const e of edges) {
      const a = idx.get(e.source)!;
      const b = idx.get(e.target)!;
      const dx = a.x - b.x;
      const dy = a.y - b.y;
      const dist = Math.sqrt(dx * dx + dy * dy) || 0.01;
      const force = (dist * dist) / k;
      const fx = (dx / dist) * force;
      const fy = (dy / dist) * force;
      a.vx -= fx; a.vy -= fy;
      b.vx += fx; b.vy += fy;
    }
    // Apply with cooling.
    for (const n of nodes) {
      const v = Math.sqrt(n.vx * n.vx + n.vy * n.vy) || 0.01;
      n.x += (n.vx / v) * Math.min(v, temp);
      n.y += (n.vy / v) * Math.min(v, temp);
    }
    temp *= 0.95;
  }
  return { nodes, edges };
}
