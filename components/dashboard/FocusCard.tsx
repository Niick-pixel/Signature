'use client';

import { useCallback, useEffect, useState } from 'react';
import { navigate } from '@/lib/nav';
import { useLiveTick } from '@/lib/useLive';
import { FOCUS_TRADES, type FocusCard as Data, type FocusRun, type FocusVerdict } from '@/lib/focusRun';
import { Card } from './Card';

const faint = { color: 'var(--text-faint)' } as const;
const dim = { color: 'var(--text-dim)' } as const;

const SAYS: Record<FocusVerdict, string> = {
  less: 'It happens less often than before.',
  more: 'It happens more often than before.',
  close: 'Too close to call: the difference is small enough to be chance.',
  'no-before': 'There were no trades before it to compare with.',
};
const TONE: Record<FocusVerdict, string> = {
  less: 'rgb(var(--outcome-win))', more: 'rgb(var(--outcome-loss))', close: 'var(--text)', 'no-before': 'var(--text)',
};

/**
 * One focus at a time (lib/focusRun): the mistake that costs most, started with one press, followed for 20 trades,
 * then before against after. Information about a habit, never a setup to take.
 */
export function FocusCard() {
  const [d, setD] = useState<Data | null>(null);
  const [busy, setBusy] = useState(false);
  const live = useLiveTick();
  const load = useCallback(() => fetch('/api/focus').then((r) => (r.ok ? r.json() as Promise<Data> : null)).then((x) => { if (x) setD(x); }).catch(() => {}), []);
  useEffect(() => { void load(); }, [live, load]);
  if (!d) return null;

  const start = async (key: string, drill: string) => {
    setBusy(true);
    try {
      await fetch('/api/flaws', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'start', key, drill }) });
      await load();
    } finally { setBusy(false); }
  };
  const title = 'One focus';
  const a = d.active;

  if (a) {
    const { run } = a;
    return (
      <Card title={title} note={run.verdict ? `${FOCUS_TRADES} trades done` : `${run.after.of} of ${FOCUS_TRADES} trades`} onTitle={() => navigate('/stats')}>
        <div data-dash-fix data-focus={run.verdict ?? 'running'}>
          <div className="text-[13.5px] font-semibold leading-snug">{a.title}</div>
          <Squares run={run} />
          {run.verdict ? (
            <>
              <Sides run={run} />
              <p className="mt-1.5 text-[11.5px] font-medium leading-snug" style={{ color: TONE[run.verdict] }}>{SAYS[run.verdict]}</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {d.next && <Go busy={busy} main onClick={() => void start(d.next!.key, d.next!.drill)} title={`Next: ${d.next.title}`} data="next">Next mistake</Go>}
                <Go busy={busy} main={!d.next} onClick={() => void start(a.key, a.drill)} title="The same one again, against the trades you have now" data="again">{FOCUS_TRADES} more on this</Go>
              </div>
            </>
          ) : (
            <p className="mt-1.5 line-clamp-2 text-[11.5px] leading-snug" style={dim} title={a.drill}>{a.drill}</p>
          )}
        </div>
      </Card>
    );
  }

  return (
    <Card title={title} note={d.next && !d.next.sure ? 'not proven yet' : undefined} onTitle={() => navigate('/stats')}>
      {!d.next ? (
        <p className="text-[12px]" style={faint}>{d.settled < 5 ? 'Shows up after a few settled trades.' : 'Nothing costs you clearly more than the rest.'}</p>
      ) : (
        <div data-dash-fix data-focus="pick">
          <div className="text-[13.5px] font-semibold leading-snug">{d.next.title}</div>
          <div className="mt-0.5 text-[11.5px]" style={dim}>
            {d.next.costPer != null && d.next.costPer < 0 && <>about <span style={{ color: 'rgb(var(--outcome-loss))' }}>{Math.abs(d.next.costPer).toFixed(2)}R</span> each time · </>}
            {d.next.recent} of your last 20
          </div>
          <div className="mt-2"><Go busy={busy} main onClick={() => void start(d.next!.key, d.next!.drill)} title={d.next.drill} data="start">Work on it for {FOCUS_TRADES} trades</Go></div>
        </div>
      )}
      {d.last && d.last.before != null && d.last.after != null && (
        <p className="mt-2 truncate text-[11px]" style={faint} data-focus-last>Fixed: {d.last.title}, {d.last.before.toFixed(1)} → {d.last.after.toFixed(1)} in 10 trades</p>
      )}
    </Card>
  );
}

/** Twenty places, one per trade: clean, or the mistake showed. */
function Squares({ run }: { run: FocusRun }) {
  return (
    <div className="mt-2 grid gap-[3px]" style={{ gridTemplateColumns: `repeat(${FOCUS_TRADES}, minmax(0, 1fr))` }} data-focus-squares={run.after.of}
      role="img" aria-label={`${run.after.of} of ${FOCUS_TRADES} trades logged, the mistake showed on ${run.after.hits}`}>
      {Array.from({ length: FOCUS_TRADES }, (_, i) => {
        const hit = run.squares[i];
        return <span key={i} className="h-3 rounded-[3px]" title={hit == null ? undefined : hit ? `Trade ${i + 1}: it showed` : `Trade ${i + 1}: clean`}
          style={{ background: hit == null ? 'var(--glass-fill-strong)' : hit ? 'rgb(var(--outcome-loss) / 0.8)' : 'rgb(var(--outcome-win) / 0.8)' }} />;
      })}
    </div>
  );
}

function Sides({ run }: { run: FocusRun }) {
  const pct = (s: { hits: number; of: number }) => `${Math.round((s.hits / s.of) * 100)}%`;
  return (
    <div className="mt-2 grid grid-cols-2 gap-3" data-focus-sides>
      {([['Before', run.before], ['After', run.after]] as const).map(([label, s]) => (
        <div key={label}>
          <div className="text-[10.5px]" style={faint}>{label}</div>
          <div className="text-[17px] font-semibold tabular-nums leading-tight">{s && s.of ? pct(s) : '—'}</div>
          <div className="text-[10.5px] tabular-nums" style={faint}>{s && s.of ? `${s.hits} of ${s.of} trades` : 'no trades'}</div>
        </div>
      ))}
    </div>
  );
}

function Go({ children, onClick, busy, main = false, title, data }: { children: React.ReactNode; onClick: () => void; busy: boolean; main?: boolean; title?: string; data: string }) {
  return (
    <button type="button" onClick={onClick} disabled={busy} title={title} data-focus-go={data}
      className="rounded-full border px-3 py-1 text-[11.5px] font-semibold disabled:opacity-60"
      style={main ? { background: 'rgb(var(--accent))', color: 'var(--on-accent)', borderColor: 'transparent' } : { borderColor: 'var(--glass-stroke)', color: 'var(--text-dim)' }}>{children}</button>
  );
}
