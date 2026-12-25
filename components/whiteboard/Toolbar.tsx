'use client';

import { wasOn } from '@/lib/tradeCopies';
import { type Outcome, type Session } from '@/lib/domain';
import { type Account } from '@/lib/domain';
import { hasOpenFlags } from '@/lib/flags';
import type { Trade } from '@/lib/types';

export interface Filters {
  from: string;
  to: string;
  outcomes: Outcome[];
  sessions: Session[];
  minGrade: number;
  /** Only trades whose record contradicts itself — the weekly review list. */
  onlyFlagged: boolean;
  /**
   * One account at a time. The cluster headers carry R totals, so mixing
   * backtest and live here would be the same lie as mixing them in Stats.
   */
  account: Account | 'All';
}

export const EMPTY_FILTERS: Filters = {
  from: '', to: '', outcomes: [], sessions: [], minGrade: 0, onlyFlagged: false, account: 'All',
};

export function filtersActive(f: Filters): boolean {
  return Boolean(
    f.from || f.to || f.outcomes.length || f.sessions.length
    || f.minGrade > 0 || f.onlyFlagged || f.account !== 'All',
  );
}

/** Filtering never removes a node — it re-runs the layout so positions animate. */
export function applyFilters(filters: Filters) {
  return (t: Trade) => {
    // A date range asks when trades happened, which an undated backtest cannot answer.
    if ((filters.from || filters.to) && t.undated) return false;
    if (filters.from && t.date < filters.from) return false;
    if (filters.to && t.date > `${filters.to}T23:59`) return false;
    if (filters.outcomes.length && !filters.outcomes.includes(t.outcome)) return false;
    if (filters.sessions.length && !filters.sessions.includes(t.session)) return false;
    if (t.checklist_score < filters.minGrade) return false;
    // The starting list for a weekly review: every record that argues with
    // itself and has not been explained away.
    if (filters.onlyFlagged && !hasOpenFlags(t)) return false;
    // 'All' is every account, Missed included. Backtest and Missed each sit in
    // a group of their own (lib/layout.ts withBacktestsApart), so neither a
    // replay nor a setup that never happened lands in a real cluster's total.
    if (filters.account !== 'All' && !wasOn(t, filters.account)) return false;
    return true;
  };
}

