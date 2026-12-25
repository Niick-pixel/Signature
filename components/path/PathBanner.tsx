'use client';

import { answer, lastAnswer } from '@/lib/lastAnswer';
import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { navigate } from '@/lib/nav';
import { press, spring } from '@/lib/motion';
import { BOARD_SHOWN } from '@/lib/keys';
import { JOURNAL_CHANGED } from '@/lib/freshness';
import { TRADE_SAVED } from '@/components/review/SavedNotice';
import type { PathSummary } from '@/lib/pathSummary';

/** Fetch the Path summary, and keep it current as trades are logged. */
export function usePathSummary(initial: PathSummary | null = null): PathSummary | null {
  const [summary, setSummary] = useState<PathSummary | null>(() => initial ?? lastAnswer('/api/path?summary=1'));
  useEffect(() => {
    let alive = true;
    const load = () => answer<PathSummary>('/api/path?summary=1').then((s) => { if (alive && s) setSummary(s); });
    void load();
    // A trade saved (Step 1 or Step 2) moves the counts: read them again at once.
    const events = [BOARD_SHOWN, JOURNAL_CHANGED, TRADE_SAVED, 'focus'];
    for (const e of events) window.addEventListener(e, load);
    return () => { alive = false; for (const e of events) window.removeEventListener(e, load); };
  }, []);
  return summary;
}

/**
 * The step I am on, always in sight: "Step 1 of 6 · Backtest sample ·
 * 14 / 50 graded before outcome". Clicking it opens the Path.
 */
export function PathBanner({ summary: given, compact = false }: { summary?: PathSummary | null; compact?: boolean }) {
  const fetched = usePathSummary();
  const summary = given ?? fetched;
  if (!summary?.banner) return null;
  return (
    <motion.button
      type="button"
      data-path-banner
      initial={false}
      whileTap={press}
      transition={spring}
      onClick={() => navigate('/path')}
      title={summary.step ? `Next: ${summary.step.nextAction}` : 'Every step is done'}
      className={`glass pointer-events-auto flex max-w-full items-center gap-2 rounded-full ${compact ? 'px-3 py-1 text-[11px]' : 'px-3.5 py-1.5 text-[11.5px]'}`}
      style={{ borderColor: 'rgb(var(--accent) / 0.4)', boxShadow: 'var(--shadow-card), 0 0 18px -8px rgb(var(--accent) / 0.55)' }}
    >
      <span aria-hidden className="size-1.5 shrink-0 rounded-full" style={{ background: 'rgb(var(--accent))', boxShadow: '0 0 8px rgb(var(--accent) / 0.8)' }} />
      <span className="truncate tabular-nums" style={{ color: 'var(--text-dim)' }}>{summary.name ? <b className="font-medium" style={{ color: 'var(--text)' }}>{summary.name} · </b> : null}{summary.banner}</span>
      {summary.v2 && (
        <span className="shrink-0 whitespace-nowrap border-l pl-2 tabular-nums" style={{ borderColor: 'var(--glass-stroke)', color: 'var(--text-dim)' }} data-v2-sample
          title={`Signature Grade trades decided before the outcome, with Step 2 written. An honest re-grade still counts: the grade locked at the decision is the one read. ${summary.v2.target} of them make the sample the Path and Analytics read.${summary.v2.pending ? ` ${summary.v2.pending} more wait on Step 2 — write the outcome to count them.` : ''}${summary.v2.edited ? ` ${summary.v2.edited} left out: Step 1 was edited after the outcome, so its grade was given knowing the result.` : ''}`}>
          Graded sample · {summary.v2.n} / {summary.v2.target}
          {summary.v2.pending ? <span className="ml-1.5" style={{ color: 'rgb(var(--amber))' }} data-v2-pending>· {summary.v2.pending} waiting on Step 2</span> : null}
        </span>
      )}
    </motion.button>
  );
}
