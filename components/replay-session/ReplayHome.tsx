'use client';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { CloseDayDialog, type ReplayState } from '@/components/replay/ReplayPlan';
import { BARS_LABEL } from '@/lib/bars/bars';
import { ReplaySetup, useBarsFiles, usePageDrop } from './ReplaySetup';

/*
  The Replay before a session: with no prices yet, how to get them; with prices, one button. A replay day
  still open is asked about here, on the way in: it used to stop the plan only once every tap was made.
*/

export interface PastSession { id: string; number: number; day: string; decisions: number; taken: number; r: number; owed: number; dayOpen: boolean }
export interface Overview { open: { id: string; number: number } | null; played: number; playable: number; past: PastSession[] }

const faint = { color: 'var(--text-faint)' } as const;
const dim = { color: 'var(--text-dim)' } as const;
const card = { borderColor: 'var(--glass-stroke)', background: 'var(--glass-fill)' } as const;
const plural = (n: number, one: string) => `${n.toLocaleString()} ${one}${n === 1 ? '' : 's'}`;
const shortDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

const HOW: [string, string][] = [
  ['Plan', 'Read the ten days before it and tap your plan.'],
  ['Play', 'From 07:00 New York. Pause, step, or skip to 09:30.'],
  ['Decide', 'Press D when you see a setup. Take it or pass.'],
  ['See the day', 'The date shows at the end. Your trades are logged.'],
];

export function ReplayHome({ overview, days, error, onStart, onOpen, onChanged }: {
  overview: Overview | null; days: number; error: string | null;
  onStart: () => Promise<void>; onOpen: (id: string) => Promise<void>; onChanged: () => void;
}) {
  const [adding, setAdding] = useState(false);
  const [starting, setStarting] = useState(false);
  const [closing, setClosing] = useState<ReplayState | null>(null);
  const files = useBarsFiles(onChanged);
  const over = usePageDrop((f) => void files.add(f));
  const empty = overview != null && overview.playable === 0 && !overview.open;
  const past = overview?.past ?? [];

  const go = async (fn: () => Promise<void>) => { setStarting(true); try { await fn(); } finally { setStarting(false); } };
  const start = () => go(async () => {
    // One replay day at a time: the last one is closed first, asked here instead of after the plan is tapped.
    const st = await fetch('/api/replay').then((r) => (r.ok ? r.json() as Promise<ReplayState> : null)).catch(() => null);
    if (st?.active) { setClosing(st); return; }
    await onStart();
  });

  return (
    <div className="mx-auto flex max-w-[860px] flex-col gap-4 pb-8 pt-6" data-replay-home={overview ? (empty ? 'empty' : 'ready') : 'loading'}>
      {empty ? (
        <>
          <header className="text-center">
            <h2 className="text-[24px] font-semibold tracking-tight">Trade a day you&apos;ve never seen</h2>
            <p className="mx-auto mt-1.5 max-w-[34rem] text-[13px] leading-relaxed" style={dim}>
              Real Nasdaq days, played forward minute by minute with no date showing. Two steps to set it up, once.
            </p>
          </header>
          <ReplaySetup files={files} over={over} days={days} />
        </>
      ) : (
        <section className="rounded-[calc(20px*var(--rk))] border p-7 text-center" style={card}>
          <h2 className="text-[24px] font-semibold tracking-tight">{overview?.open ? `Session #${overview.open.number} is waiting` : overview ? `Session #${overview.played + 1}` : 'Replay'}</h2>
          <p className="mt-1.5 text-[13px]" style={dim}>{overview?.open ? 'It picks up on the minute you left it.' : 'A real day, picked at random. No date until it ends.'}</p>
          <div className="mt-5 flex justify-center">
            {overview?.open
              ? <Button variant="primary" onClick={() => void go(() => onOpen(overview.open!.id))} disabled={starting} data-replay-resume>Resume Session #{overview.open.number}</Button>
              : <Button variant="primary" onClick={() => void start()} disabled={!overview || starting} data-replay-start>Start Session #{(overview?.played ?? 0) + 1}</Button>}
          </div>
          {files.state.busy && <p className="mt-3 text-[12px]" style={dim} role="status">{files.state.busy}</p>}
          {!adding && files.state.done && <p className="mt-3 text-[12px]" style={dim} role="status" data-setup-result>{files.state.done} You&apos;re ready.</p>}
          {!adding && files.state.errors.map((e) => <p key={e} className="mt-2 text-[12px]" style={{ color: 'rgb(var(--outcome-loss))' }} role="alert">{e}</p>)}
          <ol className="mt-7 grid gap-x-5 gap-y-3 text-left sm:grid-cols-4" data-replay-how>
            {HOW.map(([t, d], i) => (
              <li key={t} className="text-[11.5px] leading-relaxed" style={dim}>
                <span className="block text-[12.5px] font-semibold" style={{ color: 'var(--text)' }}><span style={faint}>{i + 1}</span> {t}</span>{d}
              </li>
            ))}
          </ol>
        </section>
      )}
      {error && <p className="text-center text-[12px]" style={{ color: 'rgb(var(--outcome-loss))' }} role="alert">{error}</p>}

      {past.length > 0 && (
        <section data-replay-past>
          <h3 className="mb-1.5 px-1 text-[12.5px] font-semibold">Last sessions</h3>
          <ul className="space-y-1.5">
            {past.map((p) => {
              const owes = [p.dayOpen ? 'plan to close' : null, p.owed ? `${p.owed} to write` : null].filter(Boolean).join(' · ');
              return (
                <li key={p.id}>
                  <button type="button" onClick={() => void go(() => onOpen(p.id))} className="flex w-full items-center justify-between gap-3 rounded-[calc(12px*var(--rk))] border px-3.5 py-2 text-left text-[12.5px] transition-colors hover:bg-[var(--glass-fill-strong)]" style={card} data-replay-past-session={p.number}>
                    <span><b className="font-semibold">#{p.number}</b> <span style={dim}>· {shortDay(p.day)}</span></span>
                    <span className="flex items-center gap-3 tabular-nums" style={dim}>
                      {owes && <span className="text-[11.5px]" style={{ color: 'rgb(var(--accent))' }}>{owes}</span>}
                      <span>{p.taken ? `${plural(p.taken, 'trade')} · ${p.r > 0 ? '+' : ''}${p.r.toFixed(2)}R` : 'no trades'}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {overview && !empty && (adding
        ? <section className="space-y-2" data-replay-adding><ReplaySetup files={files} over={over} more days={days} /><p className="text-center"><Button onClick={() => setAdding(false)}>Done</Button></p></section>
        : <p className="text-center text-[11.5px]" style={faint}>
            {plural(overview.playable, 'day')} to play · <button type="button" className="underline" style={dim} onClick={() => setAdding(true)} data-replay-add>add more</button>
          </p>)}
      <p className="text-center text-[10.5px]" style={faint}>{BARS_LABEL} · no spread</p>
      <CloseDayDialog open={closing != null} onClose={() => setClosing(null)} day={closing?.active ?? null} trades={closing?.trades ?? []}
        onClosed={() => { setClosing(null); void go(onStart); }} />
    </div>
  );
}
