import { useEffect, useState } from 'react';
import clsx from 'clsx';
import { apiJSON } from '../api';

type Proposal = {
  branch: string;
  description: string;
  files_changed: string[];
  tests_passed: boolean;
  test_output: string;
  merged: boolean;
  rolled_back: boolean;
  created_at: number;
};

type Status = { enabled: boolean };

export function SelfImprovePanel() {
  const [status, setStatus] = useState<Status | null>(null);
  const [items, setItems] = useState<Proposal[]>([]);
  const [goal, setGoal] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function loadStatus() {
    try {
      const s = await apiJSON<Status>('/self-improve/status');
      setStatus(s);
    } catch {
      setStatus({ enabled: false });
    }
  }
  async function loadHistory() {
    try {
      const h = await apiJSON<{ items: Proposal[] }>('/self-improve/history');
      setItems(h.items);
    } catch {
      // 403 when disabled — ignored.
    }
  }

  useEffect(() => { void loadStatus(); }, []);
  useEffect(() => { if (status?.enabled) void loadHistory(); }, [status?.enabled]);

  async function propose() {
    if (!goal.trim()) return;
    setBusy(true); setError(null);
    try {
      const res = await apiJSON<{ ok: boolean; proposal: Proposal }>(
        '/self-improve/propose',
        { method: 'POST', body: JSON.stringify({ goal, max_files: 5 }) },
      );
      setItems((prev) => [res.proposal, ...prev.filter((p) => p.branch !== res.proposal.branch)]);
      setGoal('');
    } catch (e) {
      setError(String((e as Error).message || e));
    } finally {
      setBusy(false);
    }
  }

  async function accept(branch: string) {
    setBusy(true); setError(null);
    try {
      const res = await apiJSON<{ proposal: Proposal }>(
        '/self-improve/accept',
        { method: 'POST', body: JSON.stringify({ branch }) },
      );
      setItems((prev) => prev.map((p) => (p.branch === branch ? res.proposal : p)));
    } catch (e) {
      setError(String((e as Error).message || e));
    } finally {
      setBusy(false);
    }
  }

  async function reject(branch: string) {
    setBusy(true); setError(null);
    try {
      const res = await apiJSON<{ proposal: Proposal }>(
        '/self-improve/reject',
        { method: 'POST', body: JSON.stringify({ branch, reason: 'rejected from UI' }) },
      );
      setItems((prev) => prev.map((p) => (p.branch === branch ? res.proposal : p)));
    } catch (e) {
      setError(String((e as Error).message || e));
    } finally {
      setBusy(false);
    }
  }

  if (status && !status.enabled) {
    return (
      <div className="p-8 max-w-2xl mx-auto space-y-4 text-[13px]">
        <h2 className="text-lg font-display">Self-improvement sandbox</h2>
        <p className="text-ink-200">
          Auto-improvement is currently <strong className="text-rose-300">disabled</strong>. Enable it in
          <em> Settings → Experimental → Enable auto-improvement</em>, then restart the backend.
        </p>
        <p className="text-ink-300 text-[11px]">
          Once enabled, the agent can propose patches on a sandbox git branch. Every accept is gated by HITL.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full">
      <div className="px-8 py-4 border-b border-glass-ring">
        <h2 className="text-sm font-display mb-1">Self-improvement sandbox</h2>
        <p className="text-[11px] text-ink-300">
          Describe a small, focused improvement. The agent writes a diff on a sandbox git branch, runs the test suite, and reports back.
        </p>
        <div className="flex gap-2 mt-3">
          <input
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && propose()}
            placeholder='e.g. "Rename get_keys to fetch_keys in keystore.py"'
            disabled={busy}
            className="glass-inset rounded-lg px-3 py-2 text-sm flex-1 outline-none"
          />
          <button
            onClick={propose}
            disabled={busy || !goal.trim()}
            className="px-4 py-2 text-xs glass-strong rounded-lg hover:bg-white/10 disabled:opacity-50"
          >
            {busy ? 'Working…' : 'Propose'}
          </button>
        </div>
        {error && <div className="text-rose-300 text-[11px] mt-2">{error}</div>}
      </div>
      <div className="flex-1 overflow-y-auto scrollbar-thin p-6 space-y-3">
        {items.length === 0 && (
          <div className="text-ink-300 italic text-sm">No proposals yet.</div>
        )}
        {items.map((p) => (
          <ProposalCard
            key={p.branch}
            p={p}
            onAccept={() => accept(p.branch)}
            onReject={() => reject(p.branch)}
            busy={busy}
          />
        ))}
      </div>
    </div>
  );
}

function ProposalCard({ p, onAccept, onReject, busy }: {
  p: Proposal;
  onAccept: () => void;
  onReject: () => void;
  busy: boolean;
}) {
  const canAccept = p.tests_passed && !p.merged && !p.rolled_back;
  return (
    <div className="glass rounded-2xl p-4">
      <div className="flex items-center justify-between mb-2">
        <div className="font-mono text-[11px] text-ink-300">{p.branch}</div>
        <StatusChip p={p} />
      </div>
      <div className="text-[13px] mb-2 text-ink-50">{p.description}</div>
      {p.files_changed.length > 0 && (
        <div className="text-[11px] text-ink-200 mb-2">
          <span className="text-ink-300 uppercase tracking-widest text-[10px] font-mono">files: </span>
          {p.files_changed.join(', ')}
        </div>
      )}
      {p.test_output && (
        <details className="mb-2">
          <summary className="cursor-pointer text-[11px] text-ink-300 hover:text-white">test output</summary>
          <pre className="mt-2 text-[10px] whitespace-pre-wrap leading-snug font-mono text-ink-200 max-h-[240px] overflow-auto scrollbar-thin">
            {p.test_output.slice(-2000)}
          </pre>
        </details>
      )}
      <div className="flex gap-2 mt-2">
        <button
          onClick={onAccept}
          disabled={busy || !canAccept}
          className={clsx(
            'px-3 py-1.5 text-[11px] rounded-lg',
            canAccept
              ? 'bg-emerald-500/30 hover:bg-emerald-500/50 text-white'
              : 'bg-white/5 text-ink-300 cursor-not-allowed',
          )}
        >
          Accept &amp; merge
        </button>
        <button
          onClick={onReject}
          disabled={busy || p.merged || p.rolled_back}
          className="px-3 py-1.5 text-[11px] rounded-lg bg-rose-500/20 hover:bg-rose-500/40 disabled:opacity-50"
        >
          Reject
        </button>
      </div>
    </div>
  );
}

function StatusChip({ p }: { p: Proposal }) {
  let label = 'pending';
  let color = 'bg-white/10 text-ink-200';
  if (p.merged) { label = 'merged'; color = 'bg-emerald-500/20 text-emerald-200'; }
  else if (p.rolled_back) { label = 'rolled back'; color = 'bg-rose-500/20 text-rose-200'; }
  else if (p.tests_passed) { label = 'tests passed'; color = 'bg-sky-500/20 text-sky-200'; }
  else { label = 'tests failed'; color = 'bg-amber-500/20 text-amber-200'; }
  return (
    <span className={`text-[10px] font-mono uppercase tracking-widest px-2 py-0.5 rounded-full ${color}`}>
      {label}
    </span>
  );
}
