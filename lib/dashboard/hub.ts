/**
 * Analytics: one place, seven tabs. Each tab is a fixed board of widgets from
 * the Stats catalog (lib/dashboard/catalog), drawn by the same engine with the
 * same honesty (n, intervals, "too early"), so a number on a tab always agrees
 * with the same widget on Stats. The tabs are not editable: Stats is the board
 * you shape; these are the reading rooms, laid out once so each fits a window
 * (7 rows at most, like Stats).
 *
 * Pure: no database, no React. db/statsBoard computes the states.
 */
import { LAYOUT_SCHEMA } from './schema';
import type { BoardLayout, SizeKey, Tile } from './types';

export const HUB_TABS = ['overview', 'performance', 'time', 'habits', 'psychology', 'insights', 'risk'] as const;
export type HubTab = (typeof HUB_TABS)[number];

export const HUB_TAB_LABEL: Record<HubTab, string> = {
  overview: 'Overview', performance: 'Performance', time: 'Time', habits: 'Habits',
  psychology: 'Psychology', insights: 'Insights', risk: 'Risk',
};

/** One line under the tab names: what the tab answers. */
export const HUB_TAB_BLURB: Record<HubTab, string> = {
  overview: 'Is there an edge, and how is it going?',
  performance: 'Where the results come from: by setup, confluence and exit.',
  time: 'When you make and lose: hours, weekdays and the news.',
  habits: 'Did you do the process — prep, rules, journal — day after day?',
  psychology: 'Your state of mind, your mistakes and what they cost.',
  insights: 'Ask your journal, replay your rules, and the flaws worth fixing.',
  risk: 'Drawdown, losing runs, how evenly you size, and your eval odds.',
};

export const HUB_MAX_ROWS = 7;

const FLAWS = ['flaw-1', 'flaw-2', 'flaw-3', 'flaw-4', 'flaw-5'];
/** A tile; its uids are stable (`hub-<tab>-<n>.<i>`), so a stack keeps its place between visits. */
const tile = (id: string, x: number, y: number, size: SizeKey, ...widgets: string[]): Tile => ({
  id, x, y, size, active: 0, smartRotate: false,
  items: widgets.map((w, i) => ({ uid: `${id}.${i}`, widget: w, cfg: {} })),
});
const board = (...tiles: Tile[]): BoardLayout => ({ schema: LAYOUT_SCHEMA, tiles });

export const HUB_LAYOUTS: Record<HubTab, BoardLayout> = {
  overview: board(
    tile('hub-ov-1', 0, 0, 'W', 'verdict'),
    tile('hub-ov-2', 0, 1, 'S', 'expectancy', 'p-edge'),
    tile('hub-ov-3', 3, 1, 'S', 'win-rate', 'avg-win-loss'),
    tile('hub-ov-4', 6, 1, 'S', 'net', 'profit-factor'),
    tile('hub-ov-5', 9, 1, 'S', 'rules-followed', 'tier'),
    tile('hub-ov-6', 0, 3, 'L', 'equity'),
    tile('hub-ov-7', 6, 3, 'M', 'rolling', 'r-dist'),
    tile('hub-ov-8', 6, 5, 'M', 'point-keep', 'point-fix', 'focus'),
  ),
  performance: board(
    tile('hub-pf-1', 0, 0, 'L', 'report-breakdowns'),
    tile('hub-pf-2', 6, 0, 'L', 'analytics-confluences'),
    tile('hub-pf-3', 0, 4, 'S', 'avg-win-loss', 'profit-factor'),
    tile('hub-pf-4', 3, 4, 'S', 'be-cost', 'by-source'),
    tile('hub-pf-5', 6, 4, 'M', 'exit-reasons', 'planned-rr', 'mfe-losers'),
  ),
  time: board(
    tile('hub-tm-1', 0, 0, 'L', 'analytics-time'),
    tile('hub-tm-2', 6, 0, 'L', 'analytics-news'),
    tile('hub-tm-3', 0, 4, 'M', 'when'),
    tile('hub-tm-4', 6, 4, 'M', 'v2-time', 'hesitation'),
  ),
  habits: board(
    tile('hub-hb-1', 0, 0, 'M', 'routine'),
    tile('hub-hb-2', 6, 0, 'M', 'rule-breaks', 'plan-kills-held', 'plan-matched'),
    // The heatmap draws in the top half of its tile: the two lists beside it fill the rows.
    tile('hub-hb-3', 0, 2, 'L', 'report-heatmap'),
    tile('hub-hb-4', 6, 2, 'T', 'day-audit'),
    tile('hub-hb-5', 9, 2, 'T', 'lessons'),
  ),
  psychology: board(
    tile('hub-ps-1', 0, 0, 'L', 'analytics-psychology'),
    tile('hub-ps-2', 6, 0, 'L', 'analytics-mistakes'),
    tile('hub-ps-3', 0, 4, 'M', 'tilt'),
    tile('hub-ps-4', 6, 4, 'M', 'theme-costs', 'v2-fear-rule'),
  ),
  insights: board(
    tile('hub-in-1', 0, 0, 'L', 'analytics-ask'),
    tile('hub-in-2', 6, 0, 'L', 'analytics-whatif'),
    tile('hub-in-3', 0, 4, 'M', ...FLAWS),
    tile('hub-in-4', 6, 4, 'M', 'active-drill', 'point-fix', 'point-keep', 'focus'),
  ),
  risk: board(
    tile('hub-rk-1', 0, 0, 'S', 'max-dd'),
    tile('hub-rk-2', 3, 0, 'S', 'losing-run'),
    tile('hub-rk-3', 6, 0, 'M', 'risk-size'),
    tile('hub-rk-4', 0, 2, 'M', 'eval-odds'),
    tile('hub-rk-5', 6, 2, 'M', 'underwater'),
    tile('hub-rk-6', 0, 4, 'M', 'point-risk'),
    tile('hub-rk-7', 6, 4, 'M', 'r-dist'),
  ),
};

/**
 * The tab a link asks for. The old Analytics tabs (time, news, psychology…) and
 * Tilt still land somewhere sensible, so every link written before keeps working.
 */
export function hubTabFor(asked: string | null | undefined): HubTab {
  if (asked && (HUB_TABS as readonly string[]).includes(asked)) return asked as HubTab;
  const old: Record<string, HubTab> = {
    news: 'time', confluences: 'performance', mistakes: 'psychology', tilt: 'psychology',
    whatif: 'insights', ask: 'insights',
  };
  return (asked && old[asked]) || 'overview';
}

/** Every widget id the hub uses: the unit test checks each exists in the catalog. */
export const hubWidgets = (): string[] => [...new Set(Object.values(HUB_LAYOUTS).flatMap((b) => b.tiles.flatMap((t) => t.items.map((i) => i.widget))))];
