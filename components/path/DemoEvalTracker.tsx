'use client';

import { useMemo, useState } from 'react';
import { PRESETS, demoEvalOf, sizeLabel } from '@/lib/prop';
import { localDay } from '@/lib/day';
import { navigate } from '@/lib/nav';
import { Bar, Chip, PillButton, STATE_COLOR, usd, tone, usePropFetch, type HubRow } from '@/components/prop/shared';

/** The Path's demo evaluation: run like the real thing — a firm's rules, read from every Demo trade. */
export const DEMO_NOTE = 'The Path’s demo evaluation: every Demo trade from its start counts.';

/**
 * Inside the Demo eval step: pick a firm and a plan once, and every trade logged on Demo from that day is
 * read against its rules — balance, target, drawdown floor, daily limit, consistency, days, size. A breach
 * is shown and dated, never a block; a fresh start is one tap.
 */
export function DemoEvalTracker({ active }: { active: boolean }) {
  const { data, reload } = usePropFetch<{ accounts: HubRow[] }>('/api/prop');
  const [choosing, setChoosing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const row = data ? demoEvalOf(data.accounts) : null;

  const start = async (presetIndex: number) => {
    setBusy(true); setError(null);
    // A running demo eval is set aside first (archived, dated): one demo evaluation at a time.
    if (row && row.account.status === 'active') {
      await fetch(`/api/prop/${row.account.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'archived' }) }).catch(() => null);
    }
    const res = await fetch('/api/prop', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ preset: presetIndex, journal_account: 'Demo', label: '', started_on: localDay(), notes: DEMO_NOTE }) }).catch(() => null);
    setBusy(false);
    if (!res || !res.ok) { setError('Could not start the demo evaluation.'); return; }
    setChoosing(false); reload();
  };
  const restart = () => {
    if (!row) return;
    const i = PRESETS.findIndex((p) => p.firm === row.account.firm && p.plan === row.account.plan);
    if (i < 0) { setChoosing(true); return; }
    void (async () => {
      await fetch(`/api/prop/${row.account.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'failed' }) }).catch(() => null);
      await start(i);
    })();
  };

  if (!data) return null;
  if (!row || choosing) return <PresetPicker onPick={start} busy={busy} error={error} onCancel={row ? () => setChoosing(false) : undefined} active={active} />;

  const { account: a, standing: s } = row;
  const failed = Boolean(s.breachedOn) || a.status === 'failed';
  const passed = s.targetReached || a.status === 'passed';
  const status = failed ? { label: `Failed · ${s.breachedOn ?? a.ended_on ?? ''}`, color: 'rgb(var(--outcome-loss))' }
    : passed ? { label: 'Passed on its rules', color: 'rgb(var(--outcome-win))' }
    : { label: 'Running', color: 'rgb(var(--accent))' };
  const rules = s.rules.filter((r) => r.key !== 'payout');
  return (
    <div className="rounded-[calc(14px*var(--rk))] border p-3" style={{ borderColor: 'var(--glass-stroke)', background: 'var(--glass-fill)' }} data-demo-eval={a.id}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="min-w-0">
          <div className="text-[10px] font-medium uppercase tracking-[0.08em]" style={{ color: 'var(--text-faint)' }}>Demo evaluation · every Demo trade since {a.started_on}</div>
          <div className="mt-0.5 text-[13.5px] font-semibold">{a.firm} · {a.plan}</div>
        </div>
        <Chip color={status.color}>{status.label}</Chip>
      </div>

      <div className="mt-2.5 grid grid-cols-3 gap-2 text-[11px]">
        <Figure label="Balance" value={usd(s.balance)} />
        <Figure label="Profit" value={usd(s.profit, true)} color={tone(s.profit)} />
        <Figure label="Room to the floor" value={usd(s.room)} color={s.room <= a.max_drawdown * 0.25 ? 'rgb(var(--outcome-loss))' : undefined} />
      </div>

      <ul className="mt-2.5 space-y-2" data-demo-rules>
        {rules.map((r) => (
          <li key={r.key} data-demo-rule={r.key} data-state={r.state}>
            <div className="flex items-baseline justify-between gap-3 text-[11.5px]">
              <span style={{ color: 'var(--text-dim)' }}>{r.label}</span>
              <span className="text-right tabular-nums" style={{ color: STATE_COLOR[r.state] }}>{r.text}</span>
            </div>
            {r.progress != null && <div className="mt-1"><Bar value={r.progress} color={STATE_COLOR[r.state]} height={4} /></div>}
          </li>
        ))}
      </ul>

      {s.unpriced > 0 && (
        <p className="mt-2 text-[11px]" style={{ color: 'rgb(var(--grade-b))' }} data-demo-unpriced>
          {s.unpriced} Demo trade{s.unpriced === 1 ? ' has' : 's have'} no $ P&amp;L yet — the balance counts them as $0 until it is written.
        </p>
      )}
      {passed && !failed && active && (
        <p className="mt-2 text-[11.5px]" style={{ color: 'rgb(var(--outcome-win))' }}>The target is reached inside every rule — confirm the step above with a screenshot or a note.</p>
      )}
      {failed && (
        <p className="mt-2 text-[11.5px]" style={{ color: 'rgb(var(--outcome-loss))' }}>
          The floor was touched{s.breachedOn ? ` on ${s.breachedOn}` : ''}. As at the firm, that evaluation is over: start a new one from today.
        </p>
      )}
      {error && <p className="mt-2 text-[11.5px]" style={{ color: 'rgb(var(--outcome-loss))' }} role="alert">{error}</p>}

      <div className="mt-3 flex flex-wrap gap-2">
        <PillButton kind="window" onClick={() => navigate(`/prop/${a.id}`)}>Open the account</PillButton>
        {failed && <PillButton accent onClick={restart} disabled={busy}>Start again from today</PillButton>}
        <PillButton onClick={() => setChoosing(true)} disabled={busy} title="Pick another firm or plan; this one is set aside">Change firm or plan</PillButton>
      </div>
    </div>
  );
}

function Figure({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div className="rounded-[calc(10px*var(--rk))] px-2 py-1.5" style={{ background: 'var(--glass-fill-strong)' }}>
      <div className="text-[9.5px] uppercase tracking-[0.06em]" style={{ color: 'var(--text-faint)' }}>{label}</div>
      <div className="text-[13px] font-semibold tabular-nums" style={{ color: color ?? 'var(--text)' }}>{value}</div>
    </div>
  );
}

/** Firm, then plan: the evaluation presets only, each with its rules in one line. */
function PresetPicker({ onPick, busy, error, onCancel, active }: { onPick: (i: number) => void; busy: boolean; error: string | null; onCancel?: () => void; active: boolean }) {
  const evals = useMemo(() => PRESETS.map((p, i) => ({ p, i })).filter((x) => x.p.phase === 'eval' && x.p.firm !== 'Custom'), []);
  const firms = useMemo(() => [...new Set(evals.map((x) => x.p.firm))], [evals]);
  const [firm, setFirm] = useState<string | null>(null);
  const plans = evals.filter((x) => x.p.firm === firm);
  const note = plans.find((x) => x.p.note)?.p.note;
  return (
    <div className={`rounded-[calc(14px*var(--rk))] border p-3 ${active && !onCancel ? 'need-glow' : ''}`} style={{ borderColor: 'var(--glass-stroke)', background: 'var(--glass-fill)' }} data-demo-picker>
      <div className="text-[10px] font-medium uppercase tracking-[0.08em]" style={{ color: 'var(--text-faint)' }}>Run the demo like the real evaluation</div>
      <p className="mt-1 text-[11.5px] leading-snug" style={{ color: 'var(--text-dim)' }}>
        Pick the firm and the plan you mean to buy. From today every trade logged on Demo counts against its rules — target, drawdown, daily limit, consistency, size.
      </p>
      <div className="mt-2.5 flex flex-wrap gap-1.5" role="radiogroup" aria-label="Firm">
        {firms.map((f) => (
          <button key={f} type="button" role="radio" aria-checked={firm === f} onClick={() => setFirm(f)} data-demo-firm={f}
            className="rounded-full border px-2.5 py-1 text-[11.5px] font-medium transition-colors"
            style={firm === f ? { borderColor: 'rgb(var(--accent))', color: 'rgb(var(--accent))', background: 'rgb(var(--accent) / 0.1)' } : { borderColor: 'var(--glass-stroke)', color: 'var(--text-dim)' }}>
            {f}
          </button>
        ))}
      </div>
      {firm && (
        <>
          <div className="mt-2.5 grid gap-1.5 sm:grid-cols-2" data-demo-plans>
            {plans.map(({ p, i }) => {
              const r = p.rules;
              return (
                <button key={i} type="button" disabled={busy} onClick={() => onPick(i)} data-demo-plan={p.plan}
                  className="rounded-[calc(10px*var(--rk))] border px-2.5 py-2 text-left transition-colors hover:border-[rgb(var(--accent))] disabled:opacity-50"
                  style={{ borderColor: 'var(--glass-stroke)', background: 'var(--glass-fill-strong)' }}>
                  <div className="text-[12px] font-semibold">{p.plan}</div>
                  <div className="mt-0.5 text-[10.5px] leading-snug tabular-nums" style={{ color: 'var(--text-faint)' }}>
                    {sizeLabel(r.start_balance)} · target {usd(r.profit_target)} · max loss {usd(r.max_drawdown)} {r.drawdown_type === 'static' ? 'static' : r.drawdown_type === 'eod_trailing' ? 'EOD' : 'intraday'}
                    {r.daily_loss ? ` · daily ${usd(r.daily_loss)}` : ''}{r.consistency ? ` · best day ≤ ${Math.round(r.consistency * 100)}%` : ''}{r.max_contracts ? ` · ${r.max_contracts} minis` : ''}
                  </div>
                </button>
              );
            })}
          </div>
          {note && <p className="mt-2 text-[11px] leading-snug" style={{ color: 'rgb(var(--accent))' }}>{note}</p>}
        </>
      )}
      {error && <p className="mt-2 text-[11.5px]" style={{ color: 'rgb(var(--outcome-loss))' }} role="alert">{error}</p>}
      {onCancel && <div className="mt-2.5"><PillButton onClick={onCancel}>Keep the current one</PillButton></div>}
    </div>
  );
}
