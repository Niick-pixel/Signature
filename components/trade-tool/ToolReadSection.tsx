'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/Button';
import { TOOL_FIELD_LABEL, type ToolChip, type ToolField, type TradeNow } from '@/lib/ocr/toolChips';
import type { PositionRead } from '@/lib/ocr/tvPosition';

/*
  New, at the foot of the trade page: read TradingView's Long/Short Position tool
  off the trade's snapshot, on this machine. Each value is a chip; nothing is
  written until a chip (or "Use all") is tapped. Below everything that was there.
*/

type View = { available: boolean; why: string | null; shots: string[]; now: TradeNow | null };
type Result = { shot: string; read: PositionRead & { ms: number }; chips: ToolChip[]; warnings: string[] };

const faint = { color: 'var(--text-faint)' } as const;
const dim = { color: 'var(--text-dim)' } as const;
const card = 'glass lg-card rounded-[calc(20px*var(--rk))] px-5 py-4';
const fmt = (f: ToolField, v: number | null) => (v == null ? '—' : f === 'contracts' ? String(v) : v.toLocaleString('en-US', { minimumFractionDigits: f === 'pnl_dollars' ? 2 : 1, maximumFractionDigits: 5 }));

export function ToolReadSection({ id }: { id: string }) {
  const router = useRouter();
  const [v, setV] = useState<View | null>(null);
  const [shot, setShot] = useState<string | null>(null);
  const [res, setRes] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [applied, setApplied] = useState<ToolField[]>([]);

  useEffect(() => {
    let live = true;
    void fetch(`/api/trades/${id}/tool-read`).then((r) => (r.ok ? r.json() : null)).then((x: View | null) => { if (live) setV(x); });
    return () => { live = false; };
  }, [id]);

  if (!v || !v.available) return null;

  const read = async () => {
    setBusy(true); setErr(null); setRes(null); setApplied([]);
    const r = await fetch(`/api/trades/${id}/tool-read`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'read', shot: shot ?? v.shots[0] }) });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setErr(j.error ?? 'Could not read the snapshot.'); return; }
    setRes(j as Result);
  };

  const apply = async (chips: ToolChip[]) => {
    const fields = Object.fromEntries(chips.map((c) => [c.field, c.value]));
    const r = await fetch(`/api/trades/${id}/tool-read`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'apply', fields }) });
    if (!r.ok) { setErr((await r.json().catch(() => ({}))).error ?? 'Not saved.'); return; }
    setApplied((a) => [...new Set([...a, ...chips.map((c) => c.field)])]);
    router.refresh();
  };

  // "Use all" is the prices and the size: a P&L is money, and is only ever its own tap.
  const open = res?.chips.filter((c) => c.state !== 'same' && !applied.includes(c.field) && c.field !== 'pnl_dollars') ?? [];

  return (
    <section className="mx-auto -mt-20 w-full max-w-[var(--page-wide)] px-6 pb-24" data-tool-read>
      <div className={card}>
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <div>
            <p className="text-[13px] font-semibold">Read the position tool</p>
            <p className="mt-0.5 text-[11.5px] leading-snug" style={dim}>
              Entry, stop and target from the TradingView Long/Short Position tool on this trade’s snapshot — read on this machine, offered as chips, saved only when tapped.
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            {v.shots.length > 1 && v.shots.map((s, i) => (
              <button key={s} type="button" onClick={() => setShot(s)} aria-pressed={(shot ?? v.shots[0]) === s} data-tool-shot={i}
                className="rounded-full border px-2 py-0.5 text-[11px]"
                style={{ borderColor: (shot ?? v.shots[0]) === s ? 'rgb(var(--accent))' : 'var(--glass-stroke)', color: (shot ?? v.shots[0]) === s ? 'rgb(var(--accent))' : 'var(--text-dim)' }}>
                Shot {i + 1}
              </button>
            ))}
            <Button onClick={() => void read()} disabled={busy} data-tool-read-run>{busy ? 'Reading…' : res ? 'Read again' : 'Read'}</Button>
          </div>
        </div>

        {err && <p className="mt-3 text-[12px]" style={{ color: 'rgb(var(--outcome-loss))' }} data-tool-read-error>{err}</p>}

        {res && (
          <div className="mt-4 space-y-3" data-tool-read-result>
            <p className="text-[11.5px] tabular-nums" style={faint} data-tool-read-summary>
              {res.read.direction ?? 'Direction unclear'}
              {res.read.rr != null && ` · ${res.read.rr.toFixed(2)}R planned`}
              {res.read.rrChecks === true && ' · matches the tool’s own ratio'}
              {` · ${res.read.panes} pane${res.read.panes === 1 ? '' : 's'}`}
              {` · ${(res.read.ms / 1000).toFixed(1)} s`}
            </p>
            {res.chips.length === 0 ? (
              <p className="text-[12.5px]" style={dim}>Nothing could be read for sure.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {res.chips.map((c) => {
                  const done = c.state === 'same' || applied.includes(c.field);
                  return (
                    <button key={c.field} type="button" disabled={done} onClick={() => void apply([c])} title={c.note}
                      data-tool-chip={c.field} data-state={applied.includes(c.field) ? 'applied' : c.state}
                      className="flex flex-col items-start rounded-[calc(12px*var(--rk))] border px-3 py-2 text-left tabular-nums transition-colors"
                      style={{ borderColor: done ? 'var(--glass-stroke)' : 'rgb(var(--accent))', opacity: done ? 0.75 : 1 }}>
                      <span className="text-[10.5px] font-semibold uppercase tracking-wide" style={faint}>{TOOL_FIELD_LABEL[c.field]}</span>
                      <span className="text-[15px] font-semibold">{fmt(c.field, c.value)}</span>
                      <span className="text-[10.5px]" style={dim}>
                        {applied.includes(c.field) ? 'Saved' : c.state === 'same' ? 'Already on the trade'
                          : c.state === 'empty' ? 'Tap to use' : `Tap to replace ${fmt(c.field, c.current)}`}
                      </span>
                      {c.field === 'pnl_dollars' && !done && <span className="mt-0.5 max-w-[180px] text-[10px] leading-snug" style={faint} data-tool-pnl-note>The tool’s figure, from its own risk settings — only if it is what the account made.</span>}
                    </button>
                  );
                })}
              </div>
            )}
            {open.length > 1 && <Button variant="primary" onClick={() => void apply(open)} data-tool-use-all>Use all {open.length}</Button>}
            {res.warnings.length > 0 && (
              <ul className="space-y-1 text-[11.5px] leading-snug" style={dim} data-tool-read-notes>
                {res.warnings.map((w) => <li key={w}>· {w}</li>)}
              </ul>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
