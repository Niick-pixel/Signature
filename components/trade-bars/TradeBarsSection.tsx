'use client';
import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Segmented } from '@/components/ui/Segmented';
import { BarsChart, type ChartMark } from '@/components/bars/BarsChart';
import { aggregate, BARS_LABEL, type Bar, type Timeframe } from '@/lib/bars/bars';
import { ENTRY_TYPE_LABEL } from '@/lib/bars/sim';

/*
  New sections at the foot of the trade page, below everything that was there (which is not moved or
  restyled): the trade's MFE/MAE measured on the Replay data, and the trade drawn on those bars.

  The numbers here live in their own columns (bar_mfe_r …). They don't replace the trade's own MFE/MAE, and
  they don't feed the execution checks or the Flaw Deck.
*/

type Measure = {
  sessionId: string | null; entryType: string | null; measure: 'replay' | 'approx' | null;
  mfePoints: number | null; maePoints: number | null; mfeR: number | null; maeR: number | null;
  reached1R: boolean | null; maxR: number | null;
} | null;

type View =
  | { ok: false; why: string; noData?: true }
  | {
    ok: true; day: string; bars: Bar[]; entryAt: number; exitAt: number | null; shift: number; replayed: boolean;
    levels: { entry: number | null; stop: number | null; target: number | null; exit: number | null };
    measure: Measure; canMeasure: boolean;
  };

const faint = { color: 'var(--text-faint)' } as const;
const dim = { color: 'var(--text-dim)' } as const;
const card = 'glass lg-card rounded-[calc(20px*var(--rk))] px-5 py-4';
const fmt = (x: number | null | undefined, d = 2) => (x == null ? '—' : x.toFixed(d).replace(/\.?0+$/, ''));

export function TradeBarsSection({ id }: { id: string }) {
  const [v, setV] = useState<View | null>(null);
  const [open, setOpen] = useState(false);
  const [tf, setTf] = useState<'1m' | '5m'>('1m');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let gone = false;
    void fetch(`/api/trade-bars/${id}`).then((r) => (r.ok ? r.json() : null)).then((j) => { if (!gone) setV(j); });
    return () => { gone = true; };
  }, [id]);

  const measure = async () => {
    setBusy(true); setErr(null);
    const r = await fetch(`/api/trade-bars/${id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'measure' }) });
    const j = await r.json();
    setBusy(false);
    if (!r.ok) { setErr(j.error ?? 'Could not measure.'); return; }
    setV((x) => (x && x.ok ? { ...x, measure: j.measure } : x));
  };

  const shown = useMemo(() => (v && v.ok ? (tf === '1m' ? v.bars : aggregate(v.bars, tf)) : []), [v, tf]);
  const marks = useMemo((): ChartMark[] => {
    if (!v || !v.ok) return [];
    const L = v.levels, at = v.entryAt, m: ChartMark[] = [];
    if (L.entry != null) m.push({ t: at, price: L.entry, label: `Entry ${fmt(L.entry)}`, kind: 'line', tone: 'entry' });
    if (L.stop != null) m.push({ t: at, price: L.stop, label: `Stop ${fmt(L.stop)}`, kind: 'line', tone: 'stop' });
    if (L.target != null) m.push({ t: at, price: L.target, label: `Target ${fmt(L.target)}`, kind: 'line', tone: 'target' });
    if (L.exit != null && v.exitAt != null) m.push({ t: v.exitAt, price: L.exit, label: `Exit ${fmt(L.exit)}`, kind: 'note', tone: 'exit' });
    return m;
  }, [v]);

  if (!v || (!v.ok && v.noData)) return null;
  const m = v.ok ? v.measure : null;
  const has = m?.measure != null;

  return (
    <div className="mx-auto -mt-20 w-full max-w-[var(--page-wide)] space-y-3 px-6 pb-24" data-trade-bars={v.ok ? (has ? m!.measure! : 'none') : 'unavailable'}>
      <section className={card} data-trade-bars-measure>
        <div className="mb-3 flex items-baseline justify-between gap-3">
          <h2 className="text-[11px] font-semibold uppercase tracking-[0.08em]" style={faint}>MFE / MAE on the bars</h2>
          <span className="truncate text-[10.5px]" style={faint}>
            {!v.ok ? '' : has
              ? m!.measure === 'replay' ? 'Exact · filled on these bars in the Replay' : `Approximate · ${BARS_LABEL.split(' · ')[0]} moved ${v.shift >= 0 ? '+' : ''}${fmt(v.shift)} pts onto your prices`
              : 'Not measured'}
          </span>
        </div>
        {!v.ok ? (
          <p className="text-[12px]" style={dim}>{v.why}</p>
        ) : has ? (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
            <Fig label="MFE" value={`${fmt(m!.mfeR)}R`} sub={`${fmt(m!.mfePoints)} pts`} />
            <Fig label="MAE" value={`${fmt(m!.maeR)}R`} sub={`${fmt(m!.maePoints)} pts`} />
            <Fig label="Max R" value={`${fmt(m!.maxR)}R`} />
            <Fig label="Reached 1R" value={m!.reached1R == null ? '—' : m!.reached1R ? 'Yes' : 'No'} />
            <Fig label="Entry" value={m!.entryType ? ENTRY_TYPE_LABEL[m!.entryType as keyof typeof ENTRY_TYPE_LABEL] ?? '—' : '—'} />
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2 text-[12px]" style={dim}>
            {v.canMeasure ? (
              <>
                <Button onClick={() => void measure()} disabled={busy} data-trade-bars-run>{busy ? 'Measuring…' : 'Measure from the bars'}</Button>
                <span>From the entry to the exit, stop first. On the CFD, so approximate.</span>
              </>
            ) : <span>It needs an entry, a stop and an exit time on a day the Replay data covers.</span>}
            {err && <span style={{ color: 'rgb(var(--outcome-loss))' }}>{err}</span>}
          </div>
        )}
        <p className="mt-3 text-[10.5px]" style={faint}>Kept apart from the trade&apos;s own MFE / MAE; the execution checks and the Flaw Deck don&apos;t read it.</p>
      </section>

      {v.ok && (
        <section className={card} data-trade-bars-chart-section>
          <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-baseline justify-between gap-3 text-left" data-trade-bars-toggle>
            <h2 className="text-[11px] font-semibold uppercase tracking-[0.08em]" style={faint}>On the bars {open ? '▾' : '▸'}</h2>
            <span className="truncate text-[10.5px]" style={faint}>{BARS_LABEL}{v.replayed ? '' : ' · moved onto your prices'}</span>
          </button>
          {open && (
            <div className="mt-3">
              <div className="mb-2 flex items-center justify-between gap-2 text-[11px]" style={faint}>
                <span>Three hours before the entry to two after the exit · your clock</span>
                <Segmented value={tf} onChange={setTf} options={['1m', '5m'] as const} compact />
              </div>
              <BarsChart bars={shown} tf={tf as Timeframe} height={340} label="US Tech 100 (CFD)" marks={marks} focus={v.entryAt} />
            </div>
          )}
        </section>
      )}
    </div>
  );
}

function Fig({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div>
      <div className="text-[10px] uppercase tracking-[0.08em]" style={faint}>{label}</div>
      <div className="mt-1 text-[17px] font-semibold tabular-nums leading-tight" style={{ color: 'var(--text)' }}>{value}</div>
      {sub && <div className="mt-0.5 text-[10.5px] tabular-nums" style={faint}>{sub}</div>}
    </div>
  );
}
