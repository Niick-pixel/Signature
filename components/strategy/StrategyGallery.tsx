'use client';

/** The Strategies tab: every strategy as a card, and where a new one starts. */

import { useState } from 'react';
import { motion } from 'framer-motion';
import { Button } from '@/components/ui/Button';
import { InTitleBar, MergedHeader } from '@/components/shell/TitleSlot';
import { navigate } from '@/lib/nav';
import { press, spring } from '@/lib/motion';
import { STATUS_LABEL, STATUS_MEANS, STRATEGY_STARTERS, sampleState, type StrategyStarter, type StrategyStatus } from '@/lib/strategy';
import type { StrategyCard } from '@/db/strategies';
import { rText } from './StrategyResults';

const faint = { color: 'var(--text-faint)' } as const;
const dim = { color: 'var(--text-dim)' } as const;
/** What you trade first; what you retired last. */
const SHELF: readonly StrategyStatus[] = ['live', 'testing', 'idea', 'retired'];
const STATUS_TONE: Record<StrategyStatus, string> = { idea: 'var(--text-faint)', testing: 'rgb(var(--amber))', live: 'rgb(var(--accent))', retired: 'var(--text-faint)' };

export function StrategyGallery({ cards }: { cards: StrategyCard[] }) {
  const [choosing, setChoosing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = choosing || cards.length === 0;
  const start = async (s: StrategyStarter) => {
    if (busy) return;
    setBusy(true); setError(null);
    const r = await fetch('/api/strategies', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: s.id === 'blank' ? 'New strategy' : s.name, summary: s.summary, doc: s.doc }) }).catch(() => null);
    const made = await r?.json().catch(() => null) as { id?: string } | null;
    if (!r?.ok || !made?.id) { setBusy(false); setError('Could not make the strategy. Try again.'); return; }
    navigate(`/strategy/${made.id}?edit=1`);
  };
  const add = cards.length > 0 && <Button variant={choosing ? 'ghost' : 'primary'} onClick={() => setChoosing((v) => !v)} className="!px-4 !py-1.5 !text-[12.5px]" data-new-strategy>{choosing ? 'Cancel' : '+ New strategy'}</Button>;
  const sub = 'What it is, how you trade it, and whether it works.';
  return (
    <div data-strategies={cards.length}>
      <InTitleBar merged={<MergedHeader data="strategies" title="Strategies" sub={sub}>{add}</MergedHeader>}
        inline={<div className="mb-5 flex items-end justify-between gap-4"><div><h1 className="text-[24px] font-semibold tracking-tight">Strategies</h1><p className="mt-0.5 text-[12.5px]" style={faint}>{sub}</p></div>{add}</div>} />

      {open && (
        <section className="mb-6" data-strategy-starters>
          <h2 className="text-[14px] font-semibold">{cards.length ? 'Start from' : 'Write your first strategy'}</h2>
          <p className="mt-0.5 max-w-[44rem] text-[12px] leading-snug" style={faint}>One page: the idea, where it works, the steps with your charts, the trade, and the test that decides if you keep it. The outlines are common definitions to rewrite in your own words, not advice.</p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {STRATEGY_STARTERS.map((s) => (
              <motion.button key={s.id} type="button" disabled={busy} onClick={() => void start(s)} whileTap={press} whileHover={{ y: -2 }} transition={spring} data-strategy-starter={s.id}
                className="glass rounded-[calc(20px*var(--rk))] px-5 py-4 text-left">
                <span className="block text-[13.5px] font-semibold">{s.name}</span>
                <span className="mt-1 block text-[11.5px] leading-snug" style={faint}>{s.about}</span>
              </motion.button>
            ))}
          </div>
          {error && <p role="alert" className="mt-2 text-[12px]" style={{ color: 'rgb(var(--grade-f))' }}>{error}</p>}
        </section>
      )}

      {SHELF.map((status) => {
        const list = cards.filter((c) => c.status === status);
        if (!list.length) return null;
        return (
          <section key={status} className="mb-7" data-status-group={status}>
            <h2 className="mb-2.5 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.08em]" style={faint} title={STATUS_MEANS[status]}>
              <span aria-hidden className="size-1.5 rounded-full" style={{ background: STATUS_TONE[status] }} />{STATUS_LABEL[status]} <span className="font-normal tabular-nums">{list.length}</span>
            </h2>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {list.map((c) => <Card key={c.id} c={c} />)}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function Card({ c }: { c: StrategyCard }) {
  const line = (label: string, n: number, avg: number | null) => (n ? (
    <span key={label} className="tabular-nums"><span style={faint}>{label} </span>{n} trade{n === 1 ? '' : 's'}{sampleState(n, c.sample).early ? <span style={faint}> · early</span> : <> · {rText(avg)} avg</>}</span>
  ) : null);
  const { backtest, real } = c.results;
  return (
    <motion.button type="button" onClick={() => navigate(`/strategy/${c.id}`)} whileTap={press} whileHover={{ y: -2 }} transition={spring} data-strategy-card={c.id}
      className="glass flex flex-col overflow-hidden rounded-[calc(22px*var(--rk))] text-left" style={{ opacity: c.status === 'retired' ? 0.75 : 1 }}>
      {c.cover && <img src={`/api/screenshots/${c.cover}?w=720`} alt="" className="aspect-[16/8] w-full object-cover" loading="lazy" />}
      <span className="flex flex-1 flex-col px-5 py-4">
        <span className="block truncate text-[15px] font-semibold tracking-tight">{c.name}</span>
        <span className="mt-1 line-clamp-2 block text-[12px] leading-snug" style={dim}>{c.summary || 'No summary yet.'}</span>
        <span className="mt-auto block pt-3.5">
          <span className="flex items-center gap-2.5 text-[11px]" style={faint}>
            <span className="flex flex-1 gap-1" aria-hidden>{Array.from({ length: c.progress.of }, (_, i) => <span key={i} className="h-1 flex-1 rounded-full" style={{ background: i < c.progress.done ? 'rgb(var(--accent))' : 'var(--glass-stroke)' }} />)}</span>
            {c.progress.done} of {c.progress.of} written
          </span>
          <span className="mt-2 flex flex-wrap gap-x-4 gap-y-0.5 text-[11.5px]" data-card-results>
            {line('Backtest', backtest.m.n, backtest.m.expectancy)}{line('Real', real.m.n, real.m.expectancy)}
            {!backtest.m.n && !real.m.n && <span style={faint}>No trades yet</span>}
          </span>
        </span>
      </span>
    </motion.button>
  );
}
