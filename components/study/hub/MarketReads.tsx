'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/Button';
import { useConfirm } from '@/components/ui/Confirm';
import { Overlay } from '@/components/ui/Overlay';
import { MARKET_CHANGED, loadMarket, niceDay, openMarketRead, type MarketState } from '@/components/market/marketEvents';
import { CADENCE_LABEL, LEVELS, OUTCOME_LABEL, phaseRun, wrongLine, zoneLine, type MarketRead } from '@/lib/marketRead';
import { Card, Faint, Head } from './shared';

/*
  Study → Market: the current read of the higher time frames, and the ones before it with how each turned out.
  Investigation only; nothing here counts anywhere else.
*/

const dim = { color: 'var(--text-dim)' } as const;
const faint = { color: 'var(--text-faint)' } as const;

export function MarketReads() {
  const confirm = useConfirm();
  const [s, setS] = useState<MarketState | null>(null);
  const [full, setFull] = useState<{ shot: string; name: string } | null>(null);
  const load = useCallback(() => { void loadMarket().then((x) => x && setS(x)); }, []);
  useEffect(() => { load(); window.addEventListener(MARKET_CHANGED, load); return () => window.removeEventListener(MARKET_CHANGED, load); }, [load]);

  const remove = async (r: MarketRead) => {
    if (!(await confirm({ title: 'Delete this read?', body: `${niceDay(r.read_on)}, with its charts. This cannot be undone.`, action: 'Delete' }))) return;
    await fetch(`/api/market-reads?id=${r.id}`, { method: 'DELETE' });
    load();
  };

  if (!s) return <Card><div className="h-64" /></Card>;
  const [now, ...past] = s.reads;
  if (!now) return (
    <Card data-market-page="empty">
      <Head title="Market read" />
      <h2 className="text-[18px] font-semibold tracking-tight">What is the market doing on the higher time frames?</h2>
      <p className="mt-1.5 max-w-[38rem] text-[13px] leading-relaxed" style={dim}>
        Every two weeks or once a month, look at the monthly, weekly and daily charts: is price trending, or stuck in a zone? Write down what you see and what would prove you wrong. Next time, you check how it turned out.
        It is only for following the market: it stays out of your plan, your grades and your statistics.
      </p>
      <div className="mt-4"><Button variant="primary" onClick={() => openMarketRead()} data-market-new>Make the first read</Button></div>
    </Card>
  );
  const run = phaseRun(s.reads, s.today);
  const late = s.due != null && s.today >= s.due;
  const judged = past.filter((r) => r.outcome && r.outcome !== 'open');
  const tally = (['played', 'partly', 'not'] as const).map((o) => [o, judged.filter((r) => r.outcome === o).length] as const).filter(([, n]) => n);
  return (
    <div className="space-y-4" data-market-page={s.reads.length}>
      <Card data-market-now={now.id}>
        <Head title={`Current read · ${niceDay(now.read_on)}`} right={`${CADENCE_LABEL[s.every]} · ${late ? 'the next one is due' : `next on ${niceDay(s.due!)}`}`} />
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
          <div className="min-w-0">
            <div className="text-[26px] font-semibold leading-tight tracking-tight" data-market-phase>{now.phase ?? 'No phase named'}{run && <span className="ml-2 text-[14px] font-medium" style={dim}>day {run.day}</span>}</div>
            {now.explain && <p className="mt-2.5 whitespace-pre-line break-words text-[14px] leading-relaxed" data-market-said>{now.explain}</p>}
            <dl className="mt-3 grid grid-cols-[8.5rem_1fr] gap-x-3 gap-y-1.5 text-[13px]"><Facts r={now} /></dl>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button variant="primary" onClick={() => openMarketRead()} data-market-new>New read</Button>
              <Button onClick={() => openMarketRead(now)} data-market-edit>Edit</Button>
              <Button onClick={() => void remove(now)}>Delete</Button>
            </div>
          </div>
          <Shots r={now} w={900} onOpen={setFull} />
        </div>
      </Card>
      <Card data-market-past={past.length}>
        <Head title="Before that" right={judged.length ? tally.map(([o, n]) => `${n} ${OUTCOME_LABEL[o].toLowerCase()}`).join(' · ') : undefined} />
        {!past.length ? <Faint>Your next read starts by asking how this one turned out. Past reads line up here.</Faint> : (
          <ol className="relative space-y-5 border-l pl-5" style={{ borderColor: 'var(--glass-stroke)' }}>
            {past.map((r) => (
              <li key={r.id} className="relative" data-market-item={r.id}>
                <span aria-hidden className="absolute -left-[25px] top-1.5 size-2.5 rounded-full" style={{ background: r.outcome && r.outcome !== 'open' ? 'rgb(var(--accent))' : 'var(--text-faint)' }} />
                <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-baseline gap-x-2.5">
                      <span className="text-[15px] font-semibold">{r.phase ?? 'No phase named'}</span>
                      <span className="text-[12px]" style={faint}>{niceDay(r.read_on)}</span>
                      <span className="rounded-full border px-2 text-[11px] font-medium leading-[1.6]" style={{ borderColor: 'var(--glass-stroke)', color: 'var(--text-dim)' }} data-market-outcome={r.outcome ?? ''}>{r.outcome ? OUTCOME_LABEL[r.outcome] : 'Not looked back at'}</span>
                    </div>
                    {r.explain && <p className="mt-1.5 whitespace-pre-line break-words text-[13px] leading-relaxed" data-market-said>{r.explain}</p>}
                    <dl className="mt-1.5 grid grid-cols-[8.5rem_1fr] gap-x-3 gap-y-1 text-[12.5px]"><Facts r={r} /></dl>
                    <div className="mt-2 flex gap-2"><Button size="small" onClick={() => openMarketRead(r)}>Edit</Button><Button size="small" onClick={() => void remove(r)}>Delete</Button></div>
                  </div>
                  <Shots r={r} w={480} onOpen={setFull} />
                </div>
              </li>
            ))}
          </ol>
        )}
      </Card>
      <Overlay open={full != null} onClose={() => setFull(null)} className="w-[min(100rem,calc(100vw-3rem))] rounded-[calc(24px*var(--rk))] p-3" surface="var(--bg-raised)">
        {full && <img src={`/api/screenshots/${full.shot}`} alt={full.name} className="block max-h-[calc(100dvh-5rem)] w-full rounded-[calc(14px*var(--rk))] object-contain" data-market-full />}
      </Overlay>
    </div>
  );
}

function Facts({ r }: { r: MarketRead }) {
  const levels = LEVELS.filter((l) => r.levels[l]).map((l) => `${l} ${r.levels[l]}`).join(', ');
  const rows: Array<[string, ReactNode]> = [
    ['Monthly, weekly', [r.trend && `Trend ${r.trend.toLowerCase()}`, r.place?.toLowerCase(), r.candle && `last weekly candle ${r.candle.toLowerCase()}`].filter(Boolean).join(', ')],
    ['Why', [...r.signs, r.span && `for ${r.span.toLowerCase()}`].filter(Boolean).join(', ')],
    ['The zone', [zoneLine(r), r.swept && (r.swept === 'Neither' ? 'neither side swept' : r.swept === 'Both' ? 'both sides swept' : `${r.swept.toLowerCase()} swept`)].filter(Boolean).join(', ')],
    ['Levels', levels], ['I’m wrong if', wrongLine(r)], ['Watching', r.watch],
  ];
  return <>{rows.filter(([, v]) => v).map(([k, v]) => [k, typeof v === 'string' ? v.charAt(0).toUpperCase() + v.slice(1) : v] as const).map(([k, v]) => (
    <div key={k} className="contents"><dt style={faint}>{k}</dt><dd className="min-w-0 whitespace-pre-line break-words">{v}</dd></div>
  ))}</>;
}

function Shots({ r, w, onOpen }: { r: MarketRead; w: number; onOpen: (x: { shot: string; name: string }) => void }) {
  const list = ([['weekly', r.weekly_shot], ['daily', r.daily_shot]] as const).filter((x): x is readonly ['weekly' | 'daily', string] => x[1] != null);
  if (!list.length) return w > 500 ? <div className="grid min-h-40 place-items-center rounded-[calc(14px*var(--rk))] text-[12.5px]" style={{ ...faint, background: 'var(--glass-fill)' }}>No charts on this read. Edit it to add them.</div> : null;
  return (
    <div className={`grid content-start gap-2 ${list.length > 1 ? 'grid-cols-2' : w > 500 ? 'ml-auto w-full max-w-[36rem]' : ''}`}>
      {list.map(([place, shot], i) => (
        <button key={place} type="button" onClick={() => onOpen({ shot, name: `Screenshot ${i + 1}` })} className="relative block self-start overflow-hidden rounded-[calc(14px*var(--rk))]" title="Open the screenshot" data-market-shot={place}>
          <img src={`/api/screenshots/${shot}?w=${w}`} alt={`Screenshot ${i + 1}, ${niceDay(r.read_on)}`} className="block aspect-[16/10] w-full object-cover" />
        </button>
      ))}
    </div>
  );
}
