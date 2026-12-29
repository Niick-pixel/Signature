import { aggregate, byReason } from './stats';
import { BACKTEST_REASON, REASONS, countsInStats, isBacktest, isHypothetical, type Reason } from './domain';
import type { Trade } from './types';
import type { Aggregate } from './stats';


/**
 * What the board groups by.
 *
 * Reason is the default and the reason this screen exists, but the same
 * clustering answers different questions: grouped by mistake tag it shows
 * which error repeats, by month it shows whether any of this is improving.
 */
export const GROUP_MODES = [
  'reason', 'mistake', 'grade', 'setup', 'target', 'month', 'timeline',
] as const;
export type GroupMode = (typeof GROUP_MODES)[number];


/** One group of trades: worst first, so the reason costing the most R is read first. */
export interface BoardGroup { key: string; reason: Reason; accent: string; stats: Aggregate; trades: Trade[] }

/**
 * Buckets the trades for whichever mode the board is in.
 *
 * A trade with three mistake tags appears in three clusters under 'mistake' —
 * that is correct and deliberate: the point of grouping by mistake is to see
 * every trade each error touched, not to force one label per trade.
 */
/** The group missed setups get when they share the board with taken trades. */
export const MISSED_GROUP = 'Missed setups';

/**
 * Backtests and missed setups share a board with real trades only as groups
 * of their own.
 *
 * On All accounts, every backtest goes in one group and every missed setup
 * in another, whatever the grouping — so a replayed win or a setup that never
 * happened never sits in, or moves the total of, a real cluster. Shown on
 * their own (one account), they are grouped like any other trades.
 */
/** The board's groups for a grouping, backtests and missed setups apart — what the library lists. */
export function boardGroups(trades: Trade[], mode: GroupMode): BoardGroup[] { return withBacktestsApart(trades, mode); }

function withBacktestsApart(trades: Trade[], mode: GroupMode): BoardGroup[] {
  const backtests = trades.filter((t) => isBacktest(t.account));
  const missed = trades.filter((t) => isHypothetical(t.account));
  const rest = trades.filter((t) => !isBacktest(t.account) && !isHypothetical(t.account));
  // Shown on their own, backtests or missed setups group like any trades.
  if (rest.length === 0 && (backtests.length === 0 || missed.length === 0)) return groupsFor(trades, mode);
  const apart = (key: string, list: Trade[]): BoardGroup[] => (list.length === 0 ? [] : [{
    key, reason: key as Reason, accent: key === MISSED_GROUP ? 'var(--amber)' : reasonAccent(key as Reason),
    stats: aggregate(list.filter(countsInStats)), trades: list,
  }]);
  return [
    ...groupsFor(rest, mode),
    // Last, so they sit after the real groups rather than among them.
    ...apart(BACKTEST_REASON, backtests),
    ...apart(MISSED_GROUP, missed),
  ];
}

function groupsFor(trades: Trade[], mode: GroupMode): BoardGroup[] {
  if (mode === 'reason') {
    return byReason(trades)
      .sort((a, b) => a.stats.totalR - b.stats.totalR)
      .map((g) => ({
        key: g.key, reason: g.key, accent: reasonAccent(g.key), stats: g.stats, trades: g.trades,
      }));
  }

  const buckets = new Map<string, Trade[]>();
  const put = (key: string, t: Trade) => {
    const list = buckets.get(key) ?? [];
    list.push(t);
    buckets.set(key, list);
  };

  for (const t of trades) {
    if (mode === 'mistake') {
      if (t.mistake_tags.length === 0) put('No mistake tagged', t);
      else for (const tag of t.mistake_tags) put(tag, t);
    } else if (mode === 'grade') {
      put(t.grade_letter, t);
    } else if (mode === 'setup') {
      put(t.setup_type, t);
    } else if (mode === 'target') {
      put(t.target_type, t);
    } else {
      // An undated backtest has no month; it gets a group of its own, last.
      put(t.undated ? 'Undated' : t.date.slice(0, 7), t);
    }
  }

  return [...buckets]
    .map(([key, list], i) => ({
      key,
      // The nodes keep their own reason hue; the cluster takes a cycled one so
      // adjacent regions stay distinguishable.
      reason: list[0].reason,
      accent: `var(--reason-${i % 12})`,
      stats: aggregate(list.filter(countsInStats)),
      trades: list,
    }))
    .sort((a, b) => (mode === 'month' ? a.key.localeCompare(b.key) : a.stats.totalR - b.stats.totalR));
}


/**
 * The colour for a reason cluster, as a CSS variable reference.
 *
 * Indexed off REASONS rather than computed from the hue angle, because the same
 * hue needs a different lightness per theme and a server component has no way to
 * know which theme is active. app/globals.css defines --reason-0..11 twice.
 */
export function reasonAccent(reason: Reason): string {
  const index = REASONS.indexOf(reason);
  return `var(--reason-${index < 0 ? 0 : index})`;
}
