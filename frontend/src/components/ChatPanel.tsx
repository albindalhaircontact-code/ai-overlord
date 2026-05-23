import { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Send } from 'lucide-react';
import clsx from 'clsx';
import { apiJSON } from '../api';
import { useStore } from '../store';
import { ReasoningTrace } from './ReasoningTrace';

/**
 * Available chat modes (phase 3.2).
 *
 * - `ask` / `council`: pre-3.2 behaviour (single conductor / full pipeline)
 * - the others force a specific deliberate-reasoning strategy and surface
 *   its live trace in the side rail.
 */
const MODES = [
  { id: 'ask', label: 'Ask', hint: 'Fast — single conductor' },
  { id: 'council', label: 'Council', hint: 'Plan + research + critique' },
  { id: 'tot', label: 'Tree of Thoughts', hint: 'Explore reasoning branches' },
  { id: 'reflexion', label: 'Reflexion', hint: 'Iterative self-critique' },
  { id: 'debate', label: 'Debate', hint: 'Multi-agent argument + judge' },
  { id: 'constitutional', label: 'Constitutional', hint: 'Critique against principles' },
] as const;

type ModeId = (typeof MODES)[number]['id'];

export function ChatPanel() {
  const turns = useStore((s) => s.turns);
  const pending = useStore((s) => s.pending);
  const ask = useStore((s) => s.ask);
  const runObjective = useStore((s) => s.runObjective);
  const hasKeys = useStore((s) => s.health?.has_keys);
  const setShowOnboarding = useStore((s) => s.setShowOnboarding);

  const [input, setInput] = useState('');
  const [mode, setMode] = useState<ModeId>('ask');
  const [modeOpen, setModeOpen] = useState(false);
  const [traceEnabled, setTraceEnabled] = useState(true);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [turns, pending]);

  // Honor the "Show reasoning trace" UI setting.
  useEffect(() => {
    apiJSON<{ ui: { show_reasoning_trace: boolean } }>('/settings')
      .then((s) => setTraceEnabled(s.ui.show_reasoning_trace !== false))
      .catch(() => setTraceEnabled(true));
  }, []);

  async function submit() {
    const text = input.trim();
    if (!text || pending) return;
    setInput('');
    if (mode === 'council') await runObjective(text, 'auto');
    else if (mode === 'ask') await ask(text, 'ask');
    else await ask(text, mode);
  }

  const showReasoningTrace = traceEnabled && mode !== 'ask' && mode !== 'council';
  const currentMode = MODES.find((m) => m.id === mode) ?? MODES[0];

  return (
    <div className="flex h-full">
      <div className="flex flex-col h-full flex-1 min-w-0">
        <div ref={scrollRef} className="flex-1 overflow-y-auto scrollbar-thin px-8 py-6 space-y-4">
          {turns.length === 0 && (
            <div className="h-full flex items-center justify-center">
              <div className="text-center max-w-md">
                <h2 className="text-3xl font-display shimmer-text mb-4">Hello.</h2>
                <p className="text-ink-200 text-sm leading-relaxed">
                  Ask a quick question, or hand the council a goal. The team will plan, critique, and synthesize.
                </p>
                {!hasKeys && (
                  <button
                    onClick={() => setShowOnboarding(true)}
                    className="mt-6 px-4 py-2 rounded-xl glass-strong text-sm hover:bg-white/10 transition"
                  >
                    Set up your providers →
                  </button>
                )}
              </div>
            </div>
          )}
          <AnimatePresence initial={false}>
            {turns.map((t) => (
              <motion.div
                key={t.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                className={clsx('flex', t.role === 'user' ? 'justify-end' : 'justify-start')}
              >
                <div
                  className={clsx(
                    'max-w-[78%] rounded-2xl px-4 py-3 text-sm whitespace-pre-wrap leading-relaxed',
                    t.role === 'user'
                      ? 'glass-strong text-ink-50'
                      : 'glass text-ink-50',
                  )}
                >
                  {t.content}
                  {t.meta?.verdict ? (
                    <div className="mt-3 pt-3 border-t border-glass-ring text-[10px] uppercase tracking-widest text-ink-300">
                      council verdict: {String(t.meta.verdict)}
                    </div>
                  ) : null}
                  {typeof t.meta?.strategy === 'string' && t.meta.strategy ? (
                    <div className="mt-2 text-[10px] uppercase tracking-widest text-ink-300">
                      strategy: {String(t.meta.strategy)}
                    </div>
                  ) : null}
                </div>
              </motion.div>
            ))}
          </AnimatePresence>
          {pending && (
            <div className="flex justify-start">
              <div className="glass rounded-2xl px-4 py-3 text-sm flex items-center gap-2 text-ink-200">
                <span className="inline-block w-1.5 h-1.5 rounded-full bg-white/70 animate-pulse" />
                <span className="inline-block w-1.5 h-1.5 rounded-full bg-white/50 animate-pulse [animation-delay:120ms]" />
                <span className="inline-block w-1.5 h-1.5 rounded-full bg-white/30 animate-pulse [animation-delay:240ms]" />
                <span className="ml-2 text-xs">
                  {mode === 'council' ? 'council deliberating' : mode === 'ask' ? 'thinking' : `${currentMode.label}…`}
                </span>
              </div>
            </div>
          )}
        </div>
        <div className="border-t border-glass-ring px-6 py-4">
          <div className="glass-strong rounded-2xl px-3 py-2 flex items-center gap-2 relative">
            <button
              onClick={() => setModeOpen((v) => !v)}
              className="flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] rounded-xl bg-white/5 hover:bg-white/10 transition text-ink-100 whitespace-nowrap"
              title={currentMode.hint}
            >
              <span className="font-mono">{currentMode.label}</span>
              <span className="text-ink-300">▾</span>
            </button>
            {modeOpen && (
              <div className="absolute left-3 bottom-12 z-10 glass-strong rounded-xl py-1 min-w-[240px] shadow-2xl">
                {MODES.map((m) => (
                  <button
                    key={m.id}
                    onClick={() => { setMode(m.id); setModeOpen(false); }}
                    className={clsx(
                      'w-full text-left px-3 py-2 text-[11px] hover:bg-white/10 transition flex flex-col',
                      mode === m.id ? 'text-white' : 'text-ink-100',
                    )}
                  >
                    <span className="font-mono">{m.label}</span>
                    <span className="text-ink-300 text-[10px]">{m.hint}</span>
                  </button>
                ))}
              </div>
            )}
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  submit();
                }
              }}
              placeholder={
                mode === 'ask'
                  ? 'Ask the overlord…'
                  : mode === 'council'
                    ? 'Give the council an objective…'
                    : `Run ${currentMode.label}…`
              }
              className="flex-1 bg-transparent outline-none placeholder:text-ink-300 text-sm px-2"
            />
            <button
              onClick={submit}
              disabled={pending || !input.trim()}
              className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#7cd1ff] to-[#b58cff] text-ink-900 grid place-items-center disabled:opacity-40 transition"
            >
              <Send size={16} strokeWidth={2.2} />
            </button>
          </div>
        </div>
      </div>
      {showReasoningTrace && (
        <aside className="w-[340px] border-l border-glass-ring overflow-y-auto scrollbar-thin h-full">
          <ReasoningTrace mode={mode} />
        </aside>
      )}
    </div>
  );
}
