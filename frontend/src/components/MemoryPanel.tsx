import { useEffect, useState } from 'react';
import clsx from 'clsx';
import { apiJSON } from '../api';
import { KnowledgeGraphView } from './KnowledgeGraphView';

type Episode = {
  id: number;
  ts: number;
  kind: string;
  actor: string;
  content: string;
};

type Tab = 'episodic' | 'graph';

export function MemoryPanel() {
  const [tab, setTab] = useState<Tab>('episodic');

  return (
    <div className="flex flex-col h-full">
      <div className="px-8 pt-4 pb-2 flex items-center gap-2 border-b border-glass-ring">
        <TabButton active={tab === 'episodic'} onClick={() => setTab('episodic')}>
          Episodic
        </TabButton>
        <TabButton active={tab === 'graph'} onClick={() => setTab('graph')}>
          Graph
        </TabButton>
      </div>
      <div className="flex-1 min-h-0">
        {tab === 'episodic' ? <EpisodicView /> : <KnowledgeGraphView />}
      </div>
    </div>
  );
}

function TabButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={clsx(
        'px-3 py-1.5 text-[11px] rounded-lg uppercase tracking-widest font-mono transition',
        active ? 'bg-white/10 text-white' : 'text-ink-300 hover:text-white',
      )}
    >
      {children}
    </button>
  );
}

function EpisodicView() {
  const [items, setItems] = useState<Episode[]>([]);
  const [q, setQ] = useState('');
  useEffect(() => {
    apiJSON<{ items: Episode[] }>('/memory/episodic?limit=200').then((d) => setItems(d.items));
  }, []);
  async function doSearch() {
    if (!q.trim()) {
      const d = await apiJSON<{ items: Episode[] }>('/memory/episodic?limit=200');
      setItems(d.items);
      return;
    }
    const d = await apiJSON<{ items: Episode[] }>(`/memory/episodic/search?q=${encodeURIComponent(q)}`);
    setItems(d.items);
  }
  return (
    <div className="flex flex-col h-full">
      <div className="px-8 py-4 flex gap-2">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && doSearch()}
          placeholder="Search the agent's memory…"
          className="glass-inset rounded-lg px-3 py-2 text-sm flex-1 outline-none"
        />
        <button onClick={doSearch} className="px-3 py-2 text-xs glass-strong rounded-lg hover:bg-white/10">
          Search
        </button>
      </div>
      <div className="flex-1 overflow-y-auto scrollbar-thin px-8 pb-8 space-y-2">
        {items.map((it) => (
          <div key={it.id} className="glass rounded-xl px-4 py-3 text-[12px]">
            <div className="flex items-center gap-2 mb-1 text-ink-300 font-mono text-[10px] uppercase">
              <span>{new Date(it.ts * 1000).toLocaleString()}</span>
              <span>· {it.kind}</span>
              <span>· {it.actor}</span>
            </div>
            <div className="whitespace-pre-wrap leading-relaxed text-ink-50 line-clamp-4">{it.content}</div>
          </div>
        ))}
        {items.length === 0 && <div className="text-ink-300 italic text-sm">Empty.</div>}
      </div>
    </div>
  );
}
