'use client';

/** What the strategy's trades did: backtests and real accounts side by side, never added; early is said, never judged. */

import { useState } from 'react';
import { motion } from 'framer-motion';
import { Overlay } from '@/components/ui/Overlay';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Field';
import { Help } from '@/components/ui/Help';
import { navigate } from '@/lib/nav';
import { spring } from '@/lib/motion';
import { signed } from '@/lib/signed';
import { sampleState, type WorldResult } from '@/lib/strategy';
import type { StrategyPage, StrategyTradeRow } from '@/db/strategies';

const faint = { color: 'var(--text-faint)' } as const;
const dim = { color: 'var(--text-dim)' } as const;
export const rText = (v: number | null | undefined) => (v == null ? '—' : `${signed(v, 2)}R`);
const pct = (v: number | null | undefined) => (v == null ? '—' : `${Math.round(v * 100)}%`);
const small = '!px-3 !py-1 !text-[11.5px]';

function World({ title, w, sample }: { title: string; w: WorldResult; sample: number | null }) {
  const { m } = w; const state = sampleState(m.n, sample);
  const cell = (label: string, value: string, sub?: string) => (
    <div><div className="text-[10.5px]" style={faint}>{label}</div><div className="mt-0.5 text-[17px] font-semibold tabular-nums tracking-tight" style={state.early ? dim : undefined}>{value}</div>{sub && <div className="text-[10.5px] tabular-nums" style={faint}>{sub}</div>}</div>
  );
  return (
    <div className="rounded-[calc(18px*var(--rk))] border p-4" style={{ borderColor: 'var(--glass-stroke)', background: 'var(--glass-fill)' }} data-world={title.toLowerCase()} data-n={m.n}>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-[13px] font-semibold">{title}</span>
        <span className="text-[11.5px] tabular-nums" style={{ color: m.n && state.early ? 'rgb(var(--amber))' : 'var(--text-faint)' }} data-sample-state>{state.label}</span>
      </div>
      {sample != null && (
        <div className="mt-2 h-1 overflow-hidden rounded-full" style={{ background: 'var(--glass-stroke)' }}>
          <motion.div className="h-full rounded-full" initial={false} animate={{ width: `${Math.min(100, (m.n / sample) * 100)}%` }} transition={spring} style={{ background: 'rgb(var(--accent))' }} />
        </div>
      )}
      {m.n > 0 && (
        <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
          {cell('Average', rText(m.expectancy), m.expectancyCI && m.n > 4 ? `${rText(m.expectancyCI.lo95)} to ${rText(m.expectancyCI.hi95)}` : undefined)}
          {cell('Win rate', pct(m.winRate), m.winRateCI ? `${pct(m.winRateCI.lo)} to ${pct(m.winRateCI.hi)}` : undefined)}
          {cell('Total', rText(m.netR), `${m.wins} won, ${m.losses} lost, ${m.be} even`)}
          {cell('Average win', rText(m.avgWin))}
          {cell('Average loss', rText(m.avgLoss))}
          {cell('Worst drawdown', rText(m.maxDrawdownR), `rules kept on ${w.kept} of ${m.n}`)}
        </div>
      )}
      {(w.open > 0 || w.passed > 0) && <p className="mt-2.5 text-[11px]" style={faint}>{[w.open ? `${w.open} not closed or without R` : '', w.passed ? `${w.passed} passed or missed` : ''].filter(Boolean).join(' · ')}</p>}
    </div>
  );
}

function TradeLine({ t, children }: { t: StrategyTradeRow; children?: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 border-b py-2 text-[12px]" style={{ borderColor: 'var(--glass-stroke)' }} data-strategy-trade={t.id}>
      <button type="button" onClick={() => navigate(`/trade/${t.id}`)} className="flex min-w-0 flex-1 items-baseline gap-3 text-left hover:underline">
        <span className="w-[5.5rem] shrink-0 tabular-nums" style={faint}>{t.date.slice(0, 10)}</span>
        <span className="min-w-0 flex-1 truncate">{t.label} <span style={faint}>· {t.account.replace(' (FX Replay)', '')}</span></span>
        <span className="shrink-0" style={dim}>{t.outcome}</span>
        <span className="w-14 shrink-0 text-right tabular-nums">{t.r == null ? '—' : rText(t.r)}</span>
      </button>
      {children}
    </div>
  );
}

export function StrategyResults({ page, sample, onLink, onUseChart }: {
  page: StrategyPage; sample: number | null; onLink: (tradeId: string, on: boolean) => Promise<void>; onUseChart: (tradeId: string) => Promise<void>;
}) {
  const [all, setAll] = useState(false);
  const [adding, setAdding] = useState(false);
  const [q, setQ] = useState('');
  const { trades, loose, results, rubric, older } = page;
  const shown = all ? trades : trades.slice(0, 6);
  const used = new Set(page.shots.map((s) => s.path));
  const found = loose.filter((t) => `${t.date} ${t.label} ${t.account} ${t.outcome}`.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div data-strategy-results>
      <div className="mb-2.5 flex items-center justify-between gap-3">
        <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.08em]" style={faint}>Results
          <Help>Closed trades with an R. The small print under a number is the range it could really be with this few trades. Backtests and real accounts are never added together.</Help></span>
        <Button className={small} onClick={() => setAdding(true)} data-link-trades>Add trades</Button>
      </div>
      <div className="grid gap-3 md:grid-cols-2"><World title="Backtest" w={results.backtest} sample={sample} /><World title="Real accounts" w={results.real} sample={sample} /></div>
      <p className="mt-2.5 text-[11.5px]" style={faint}>
        {rubric ? `Trades graded on ${rubric.name} join by themselves.` : 'Pick a rubric for this strategy (in The steps) and its trades join by themselves.'}
        {older > 0 && ` ${older} graded on an earlier revision ${older === 1 ? 'is' : 'are'} not counted: the steps were different.`}
      </p>
      {trades.length > 0 && (
        <div className="mt-2">
          {shown.map((t) => (
            <TradeLine key={t.id} t={t}>
              {t.shot && !used.has(t.shot) && <button type="button" onClick={() => void onUseChart(t.id)} className="shrink-0 text-[11px] underline underline-offset-2" style={{ color: 'rgb(var(--accent))' }} data-use-chart>Use as example</button>}
              {t.byHand && <button type="button" onClick={() => void onLink(t.id, false)} aria-label="Take off this strategy" title="Take off this strategy" className="shrink-0 px-1" style={faint}>✕</button>}
            </TradeLine>
          ))}
          {trades.length > 6 && <button type="button" onClick={() => setAll((v) => !v)} className="pt-2 text-[11.5px] font-medium" style={{ color: 'rgb(var(--accent))' }}>{all ? 'Show fewer' : `Show all ${trades.length}`}</button>}
        </div>
      )}
      <Overlay open={adding} onClose={() => setAdding(false)} className="flex max-h-[min(40rem,calc(100dvh-3rem))] w-[min(42rem,calc(100vw-2rem))] flex-col rounded-[calc(24px*var(--rk))] p-6">
        <div className="mb-3 flex items-start justify-between gap-4">
          <div><h2 className="text-[16px] font-semibold">Add trades to this strategy</h2><p className="text-[12px]" style={faint}>Your latest taken trades that are on no strategy. A trade belongs to one.</p></div>
          <Button className={small} onClick={() => setAdding(false)}>Done</Button>
        </div>
        <div className="shrink-0"><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by date, setup, account…" aria-label="Search trades" /></div>
        <div className="mt-3 min-h-0 flex-1 overflow-y-auto" data-loose-trades={found.length}>
          {found.map((t) => <TradeLine key={t.id} t={t}><Button className={small} onClick={() => void onLink(t.id, true)} data-add-trade={t.id}>Add</Button></TradeLine>)}
          {!found.length && <p className="py-6 text-center text-[12px]" style={faint}>{loose.length ? 'None match.' : 'Every trade is on a strategy already.'}</p>}
        </div>
      </Overlay>
    </div>
  );
}
