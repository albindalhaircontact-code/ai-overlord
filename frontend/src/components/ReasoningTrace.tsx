import { useMemo } from 'react';
import { useStore } from '../store';
import type { AgentEvent } from '../api';

/**
 * Phase 3.2 — side-rail view of the live reasoning trace.
 *
 * Subscribes to the global event stream and renders the latest `reasoning.*`
 * events in a way appropriate to the active strategy:
 *  - Tree of Thoughts → indented tree with per-node scores
 *  - Reflexion → numbered timeline of attempt/eval/reflect
 *  - Debate → grouped per debater + judge verdict
 *  - Constitutional → critique rounds with PASS/FAIL chips
 */
export function ReasoningTrace({ mode }: { mode: string }) {
  const events = useStore((s) => s.events);
  const reasoning = useMemo(
    () => events.filter((e) => e.kind.startsWith('reasoning.')),
    [events],
  );

  // Trim to the current "run": everything from the last reasoning.start onward.
  const current = useMemo(() => {
    const lastStart = [...reasoning].reverse().findIndex((e) => e.kind === 'reasoning.start');
    if (lastStart < 0) return reasoning;
    return reasoning.slice(reasoning.length - 1 - lastStart);
  }, [reasoning]);

  if (current.length === 0) {
    return (
      <div className="p-5 text-[11px] text-ink-300 italic">
        Reasoning trace will appear here as the {mode} engine runs.
      </div>
    );
  }

  return (
    <div className="p-4 space-y-3">
      <div className="text-[10px] uppercase tracking-widest text-ink-300 font-mono">
        Reasoning trace · {mode}
      </div>
      {mode === 'tot' && <ToTTrace events={current} />}
      {mode === 'reflexion' && <ReflexionTrace events={current} />}
      {mode === 'debate' && <DebateTrace events={current} />}
      {mode === 'constitutional' && <ConstitutionalTrace events={current} />}
      {(mode === 'full_pipeline') && <RawTrace events={current} />}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Strategy-specific renderers
// ---------------------------------------------------------------------------

type ToTNode = {
  id: string;
  parent: string | null;
  depth: number;
  score: number;
  thought: string;
  isBest?: boolean;
};

function ToTTrace({ events }: { events: AgentEvent[] }) {
  const nodes = useMemo(() => {
    const acc: ToTNode[] = [];
    for (const ev of events) {
      if (ev.kind !== 'reasoning.tot.expand') continue;
      const meta = (ev.meta ?? {}) as Record<string, unknown>;
      acc.push({
        id: String(meta.node_id ?? ev.id ?? ''),
        parent: typeof meta.parent_id === 'string' ? meta.parent_id : null,
        depth: typeof meta.depth === 'number' ? meta.depth : 1,
        score: typeof meta.score === 'number' ? meta.score : 0,
        thought: ev.content || '',
      });
    }
    return acc;
  }, [events]);

  const solution = events.find((e) => e.kind === 'reasoning.tot.solution');
  const bestChain: string[] = solution?.meta && Array.isArray((solution.meta as Record<string, unknown>).chain)
    ? ((solution.meta as Record<string, unknown>).chain as string[])
    : [];
  const bestSet = new Set(bestChain);

  return (
    <div className="space-y-2">
      {nodes.map((n) => {
        const onBest = bestSet.has(n.thought);
        return (
          <div
            key={n.id}
            className={`glass rounded-lg px-3 py-2 text-[11px] ${onBest ? 'border border-emerald-400/40' : ''}`}
            style={{ marginLeft: `${Math.min(n.depth - 1, 4) * 12}px` }}
          >
            <div className="flex items-center gap-2 mb-1">
              <span className="font-mono text-ink-300 text-[10px]">d{n.depth}</span>
              <span className={`text-[10px] ${n.score >= 0.7 ? 'text-emerald-300' : n.score >= 0.4 ? 'text-amber-300' : 'text-rose-300'}`}>
                {n.score.toFixed(2)}
              </span>
              {onBest && <span className="text-[9px] text-emerald-300">★ best path</span>}
            </div>
            <div className="text-ink-50 leading-snug">{n.thought}</div>
          </div>
        );
      })}
      {solution && (
        <div className="glass-strong rounded-lg px-3 py-2 text-[11px] mt-3 border border-emerald-400/40">
          <div className="font-mono text-[10px] text-emerald-300 mb-1">SOLUTION</div>
          <div className="text-ink-50 leading-snug whitespace-pre-wrap">{solution.content}</div>
        </div>
      )}
    </div>
  );
}

function ReflexionTrace({ events }: { events: AgentEvent[] }) {
  return (
    <div className="space-y-2">
      {events
        .filter((e) => e.kind.startsWith('reasoning.reflexion.'))
        .map((ev) => {
          const meta = (ev.meta ?? {}) as Record<string, unknown>;
          const trial = typeof meta.trial === 'number' ? meta.trial : '?';
          const score = typeof meta.score === 'number' ? meta.score : null;
          const label = ev.kind.split('.').slice(-1)[0];
          return (
            <div key={ev.id || ev.ts} className="glass rounded-lg px-3 py-2 text-[11px]">
              <div className="flex items-center gap-2 mb-1 text-[10px] font-mono uppercase">
                <span className="text-ink-300">trial {trial}</span>
                <span className="text-[#7cd1ff]">{label}</span>
                {score !== null && (
                  <span className={score >= 0.7 ? 'text-emerald-300' : 'text-amber-300'}>
                    {score.toFixed(2)}
                  </span>
                )}
              </div>
              <div className="text-ink-50 leading-snug whitespace-pre-wrap">{ev.content}</div>
            </div>
          );
        })}
    </div>
  );
}

function DebateTrace({ events }: { events: AgentEvent[] }) {
  const judge = events.find((e) => e.kind === 'reasoning.debate.judge');
  const turns = events.filter((e) => e.kind === 'reasoning.debate.position' || e.kind === 'reasoning.debate.round');
  return (
    <div className="space-y-2">
      {turns.map((ev) => {
        const meta = (ev.meta ?? {}) as Record<string, unknown>;
        const debater = typeof meta.debater_id === 'number' ? meta.debater_id : 0;
        const round = typeof meta.round === 'number' ? meta.round : 0;
        const hue = [200, 280, 340, 30, 90][debater % 5];
        return (
          <div key={ev.id || ev.ts} className="glass rounded-lg px-3 py-2 text-[11px]" style={{ borderLeft: `3px solid hsl(${hue}, 70%, 60%)` }}>
            <div className="flex items-center gap-2 mb-1 text-[10px] font-mono uppercase text-ink-300">
              <span>Debater {debater + 1}</span>
              <span>· round {round}</span>
            </div>
            <div className="text-ink-50 leading-snug whitespace-pre-wrap">{ev.content}</div>
          </div>
        );
      })}
      {judge && (
        <div className="glass-strong rounded-lg px-3 py-2 text-[11px] mt-3 border border-[#b58cff]/40">
          <div className="font-mono text-[10px] text-[#b58cff] mb-1">JUDGE VERDICT</div>
          <div className="text-ink-50 leading-snug whitespace-pre-wrap">{judge.content}</div>
        </div>
      )}
    </div>
  );
}

type Violation = { principle: string; violated: boolean; explanation: string };

function ConstitutionalTrace({ events }: { events: AgentEvent[] }) {
  return (
    <div className="space-y-2">
      {events
        .filter((e) => e.kind.startsWith('reasoning.constitutional.'))
        .map((ev) => {
          const meta = (ev.meta ?? {}) as Record<string, unknown>;
          const round = typeof meta.round === 'number' ? meta.round : 0;
          const isCritique = ev.kind === 'reasoning.constitutional.critique';
          const violations: Violation[] = Array.isArray(meta.violations)
            ? (meta.violations as Violation[])
            : [];
          return (
            <div key={ev.id || ev.ts} className="glass rounded-lg px-3 py-2 text-[11px]">
              <div className="flex items-center gap-2 mb-1 text-[10px] font-mono uppercase text-ink-300">
                <span>round {round}</span>
                <span className={isCritique ? 'text-amber-300' : 'text-emerald-300'}>
                  {isCritique ? 'critique' : 'revise'}
                </span>
              </div>
              {isCritique && violations.length > 0 ? (
                <div className="space-y-1">
                  {violations.map((v, idx) => (
                    <div key={idx} className="flex gap-2 items-start text-[10px]">
                      <span className={v.violated ? 'text-rose-300' : 'text-emerald-300'}>
                        {v.violated ? 'FAIL' : 'PASS'}
                      </span>
                      <span className="text-ink-200 line-clamp-2">{v.principle}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-ink-50 leading-snug whitespace-pre-wrap">{ev.content}</div>
              )}
            </div>
          );
        })}
    </div>
  );
}

function RawTrace({ events }: { events: AgentEvent[] }) {
  return (
    <div className="space-y-2">
      {events.map((ev) => (
        <div key={ev.id || ev.ts} className="glass rounded-lg px-3 py-2 text-[11px]">
          <div className="font-mono text-[10px] text-ink-300 mb-1">{ev.kind}</div>
          <div className="text-ink-50 leading-snug whitespace-pre-wrap">{ev.content}</div>
        </div>
      ))}
    </div>
  );
}
