/**
 * Strategies: one page per strategy that says what it is, how it is traded and whether it works (docs/
 * rubrics-and-strategies.md). The words are one document (StrategyDoc); the charts and the trades have tables of
 * their own (061). Pure: no React, no DB.
 */

import { edgeMetrics, type EdgeMetrics } from './edge/metrics';
import { adherenceOf } from './adherence';
import { BACKTEST, countsInStats, isReal, isTaken } from './domain';
import { DEFAULT_BANDS, MAX_STEPS, type RubricDefinition } from './customRubric';
import { RUBRIC_CUSTOM, isRubricV2 } from './decision';
import type { Trade } from './types';

export type StrategyStatus = 'idea' | 'testing' | 'live' | 'retired';
export const STATUSES: readonly StrategyStatus[] = ['idea', 'testing', 'live', 'retired'];
export const STATUS_LABEL: Record<StrategyStatus, string> = { idea: 'Idea', testing: 'Testing', live: 'Trading', retired: 'Retired' };
export const STATUS_MEANS: Record<StrategyStatus, string> = {
  idea: 'Being written. Not tested yet.', testing: 'Collecting the sample the test asks for.',
  live: 'Traded with real accounts.', retired: 'Not traded any more. Kept for what it taught.',
};

export interface Indicator { id: string; name: string; settings: string; use: string }
export interface StrategyStep { id: string; title: string; body: string }
export interface Mistake { id: string; what: string; instead: string }
export interface StrategyNote { id: string; at: string; body: string }
export interface StrategyTest { expect: string; how: string; sample: number | null; keepIf: string; dropIf: string }
/** A section of your own: a title, words, and charts at `own:<id>`. */
export interface OwnSection { id: string; title: string; body: string }
/** How this page is laid out. Everything empty: the page as it comes. */
export interface StrategyLook {
  /** Section keys, own ones as `own:<id>`; one that is missing sits where it comes by default. */
  order: string[];
  /** Left out of the page. What was written in them is kept. */
  hidden: string[];
  /** Built-in sections under another title. */
  names: Partial<Record<SectionKey, string>>;
  /** The page's colour (hex), over the theme's. */
  color: string | null;
  /** The chart on its card: a shot's id. Null: the first one. */
  cover: string | null;
}
export interface StrategyDoc {
  what: string; why: string;
  markets: string; sessions: string; timeframes: string; works: string; avoid: string;
  indicators: Indicator[];
  steps: StrategyStep[];
  entry: string; stop: string; target: string; manage: string;
  invalid: string; mistakes: Mistake[];
  test: StrategyTest;
  notes: StrategyNote[];
  own: OwnSection[];
  look: StrategyLook;
}
export type ExampleKind = 'textbook' | 'failed';
export interface StrategyShot { id: string; strategy_id: string; place: string; path: string; caption: string; kind: ExampleKind | null; created_at: string }
export interface Strategy {
  id: string; name: string; summary: string; status: StrategyStatus; doc: StrategyDoc;
  /** A custom rubric's id, 'signature', or null: none yet. */
  rubric_id: string | null;
  created_at: string; updated_at: string;
}
export const SIGNATURE = 'signature';

export const MAX_ITEMS = 40;
export const SAMPLES = [20, 30, 50, 100] as const;
/** Under this, a result is called early whatever the strategy's own target says. */
export const EARLY = 20;

export const emptyDoc = (): StrategyDoc => ({
  what: '', why: '', markets: '', sessions: '', timeframes: '', works: '', avoid: '', indicators: [], steps: [],
  entry: '', stop: '', target: '', manage: '', invalid: '', mistakes: [],
  test: { expect: '', how: '', sample: null, keepIf: '', dropIf: '' }, notes: [], own: [], look: { order: [], hidden: [], names: {}, color: null, cover: null },
});
export const newItemId = (): string => `i${Math.random().toString(36).slice(2, 10)}`;

/* ───────────────────────── reading what came in ───────────────────────── */

const LONG = 8000;
const long = (v: unknown, n = LONG): string => (typeof v === 'string' ? v.slice(0, n) : '');
const line = (v: unknown, n: number): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').slice(0, n) : '');
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {});
function items<T extends { id: string }>(v: unknown, read: (r: Record<string, unknown>) => Omit<T, 'id'>): T[] {
  const seen = new Set<string>();
  return (Array.isArray(v) ? v : []).slice(0, MAX_ITEMS).map((x) => {
    const r = obj(x);
    let id = typeof r.id === 'string' && /^[a-z0-9]{1,24}$/i.test(r.id) ? r.id : newItemId();
    while (seen.has(id)) id = newItemId();
    seen.add(id);
    return { id, ...read(r) } as T;
  });
}

/** Any stored or imported page as a whole one: unknown fields dropped, missing ones empty. Never refuses: half-written is normal. */
export function readDoc(raw: unknown): StrategyDoc {
  const r = obj(raw); const t = obj(r.test);
  const sample = Number(t.sample);
  return {
    what: long(r.what), why: long(r.why),
    markets: line(r.markets, 120), sessions: line(r.sessions, 120), timeframes: line(r.timeframes, 120), works: long(r.works), avoid: long(r.avoid),
    indicators: items<Indicator>(r.indicators, (x) => ({ name: line(x.name, 80), settings: line(x.settings, 200), use: long(x.use, 2000) })),
    steps: items<StrategyStep>(r.steps, (x) => ({ title: line(x.title, 100), body: long(x.body, 4000) })),
    entry: long(r.entry), stop: long(r.stop), target: long(r.target), manage: long(r.manage), invalid: long(r.invalid),
    mistakes: items<Mistake>(r.mistakes, (x) => ({ what: long(x.what, 1000), instead: long(x.instead, 1000) })),
    test: { expect: long(t.expect), how: long(t.how), sample: Number.isInteger(sample) && sample > 0 && sample <= 1000 ? sample : null, keepIf: long(t.keepIf), dropIf: long(t.dropIf) },
    notes: items<StrategyNote>(r.notes, (x) => ({ at: typeof x.at === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x.at) ? x.at : '', body: long(x.body) })),
    own: items<OwnSection>(r.own, (x) => ({ title: line(x.title, 60), body: long(x.body) })),
    look: readLook(r.look),
  };
}
const isPlace = (v: unknown): v is string => typeof v === 'string' && (SECTIONS.some((s) => s.key === v) || /^own:[a-z0-9]{1,24}$/i.test(v));
function readLook(raw: unknown): StrategyLook {
  const r = obj(raw); const names = obj(r.names);
  const keys = (v: unknown) => [...new Set((Array.isArray(v) ? v : []).filter(isPlace))].slice(0, SECTIONS.length + MAX_ITEMS);
  return {
    order: keys(r.order), hidden: keys(r.hidden),
    names: Object.fromEntries(SECTIONS.flatMap((s) => { const n = line(names[s.key], 60).trim(); return n && n !== s.title ? [[s.key, n]] : []; })),
    color: typeof r.color === 'string' && /^#[0-9a-f]{6}$/i.test(r.color) ? r.color : null,
    cover: typeof r.cover === 'string' && /^[a-z0-9-]{1,40}$/i.test(r.cover) ? r.cover : null,
  };
}
export const readStatus = (v: unknown): StrategyStatus => (STATUSES.includes(v as StrategyStatus) ? v as StrategyStatus : 'idea');
/** A place a chart can sit on the page. */
export const readPlace = (v: unknown): string | null => (typeof v === 'string' && /^(idea|example|(step|indicator|own):[a-z0-9]{1,24})$/i.test(v) ? v : null);

/* ───────────────────────── the page's sections ───────────────────────── */

export type SectionKey = 'idea' | 'where' | 'indicators' | 'steps' | 'trade' | 'examples' | 'mistakes' | 'rubric' | 'test' | 'notes';
export const SECTIONS: ReadonlyArray<{ key: SectionKey; title: string; ask: string; optional?: boolean }> = [
  { key: 'idea', title: 'The idea', ask: 'What it is, and why it should work.' },
  { key: 'where', title: 'Where it works', ask: 'The market, the hours, and the conditions that suit it.' },
  { key: 'indicators', title: 'Indicators and tools', ask: 'Each one, its settings, and what you read from it.', optional: true },
  { key: 'steps', title: 'The steps', ask: 'What has to happen, in order, before you trade.' },
  { key: 'trade', title: 'The trade', ask: 'Entry, stop, target, and what you do in between.' },
  { key: 'examples', title: 'Examples', ask: 'Charts: the textbook ones, and the ones that failed.' },
  { key: 'mistakes', title: 'When it is wrong', ask: 'What cancels the setup, and the mistakes you make with it.' },
  { key: 'rubric', title: 'Its rubric', ask: 'The questions New trade asks before you take it. Every trade graded on it joins this page.', optional: true },
  { key: 'test', title: 'The test', ask: 'How many trades, and what result keeps it or drops it. Write it before the results.' },
  { key: 'notes', title: 'Notes', ask: 'What you understand so far, and what you do not yet.', optional: true },
];
/** One section as this page shows it. */
export interface PlacedSection { key: string; title: string; ask: string; optional: boolean; hidden: boolean; own: OwnSection | null }
/** Every section in this page's order, the hidden ones marked. */
export function placedSections(d: Pick<StrategyDoc, 'own' | 'look'>): PlacedSection[] {
  const all: PlacedSection[] = [
    ...SECTIONS.map((s) => ({ key: s.key as string, title: d.look.names[s.key] ?? s.title, ask: s.ask, optional: !!s.optional, own: null })),
    ...d.own.map((o) => ({ key: `own:${o.id}`, title: o.title.trim() || 'Untitled', ask: 'A section of your own.', optional: true, own: o })),
  ].map((s) => ({ ...s, hidden: d.look.hidden.includes(s.key) }));
  const by = new Map(all.map((s) => [s.key, s]));
  const order = d.look.order.filter((k) => by.has(k));
  // One the saved order has never seen goes after the one it follows by default.
  all.forEach((s, i) => {
    if (order.includes(s.key)) return;
    const before = all.slice(0, i).reverse().find((x) => order.includes(x.key));
    order.splice(before ? order.indexOf(before.key) + 1 : 0, 0, s.key);
  });
  return order.map((k) => by.get(k)!);
}
const has = (...v: string[]) => v.some((x) => x.trim() !== '');
/** Which sections have something in them. */
export function filled(d: StrategyDoc, shots: ReadonlyArray<Pick<StrategyShot, 'place'>>, rubric = false): Record<string, boolean> {
  return {
    idea: has(d.what, d.why) || shots.some((s) => s.place === 'idea'),
    where: has(d.markets, d.sessions, d.timeframes, d.works, d.avoid),
    indicators: d.indicators.some((x) => has(x.name, x.settings, x.use)),
    steps: d.steps.some((x) => has(x.title, x.body)),
    trade: has(d.entry, d.stop, d.target, d.manage),
    examples: shots.some((s) => s.place === 'example'),
    mistakes: has(d.invalid) || d.mistakes.some((x) => has(x.what, x.instead)),
    // How it will be tested is not yet a test: that takes a number of trades, or a line that keeps or drops it.
    test: d.test.sample != null || has(d.test.keepIf, d.test.dropIf),
    notes: d.notes.some((x) => has(x.body)), rubric,
    ...Object.fromEntries(d.own.map((o) => [`own:${o.id}`, has(o.body) || shots.some((s) => s.place === `own:${o.id}`)])),
  };
}
/** How much of it is written: the sections every strategy needs, less the ones this page leaves out. */
export function progress(d: StrategyDoc, shots: ReadonlyArray<Pick<StrategyShot, 'place'>>): { done: number; of: number } {
  const f = filled(d, shots); const need = SECTIONS.filter((s) => !s.optional && !d.look.hidden.includes(s.key));
  return { done: need.filter((s) => f[s.key]).length, of: need.length };
}

/* ───────────────────────── its trades ───────────────────────── */

/**
 * The trades of a strategy: graded on its rubric, or put on it by hand. A rubric that was changed is read at its
 * latest revision only; trades on an earlier one are counted apart (`older`), since they answered other questions.
 */
export function strategyTrades(trades: readonly Trade[], s: Pick<Strategy, 'id' | 'rubric_id'>, links: ReadonlyMap<string, string>, revision: number | null): { trades: Trade[]; older: number } {
  const out: Trade[] = []; let older = 0;
  for (const t of trades) {
    if (t.deleted_at) continue;
    const hand = links.get(t.id);
    if (hand) { if (hand === s.id) out.push(t); continue; }
    if (!s.rubric_id) continue;
    if (s.rubric_id === SIGNATURE) { if (isRubricV2(t)) out.push(t); continue; }
    if (t.rubric_version !== RUBRIC_CUSTOM || t.rubric_id !== s.rubric_id) continue;
    if (revision != null && t.rubric_rev != null && t.rubric_rev !== revision) older += 1; else out.push(t);
  }
  return { trades: out, older };
}

export interface WorldResult { m: EdgeMetrics; kept: number; open: number; passed: number }
/** Closed trades with an R, oldest first; backtests and real accounts apart, never added together. Missed setups did not happen: in neither. */
export function strategyResults(trades: readonly Trade[]): { backtest: WorldResult; real: WorldResult } {
  const read = (list: Trade[]): WorldResult => {
    const taken = list.filter((t) => isTaken(t.outcome) || (t.decision === 'take' && t.status === 'Live'));
    const closed = taken.filter((t) => t.status === 'Settled' && isTaken(t.outcome) && t.r_multiple != null).sort((a, b) => a.date.localeCompare(b.date));
    return {
      m: edgeMetrics(closed.map((t) => ({ r: t.r_multiple as number })), { resamples: 500 }),
      kept: closed.filter((t) => adherenceOf(t) === 'followed').length,
      open: taken.length - closed.length, passed: list.filter((t) => t.decision === 'pass' || t.decision === 'missed').length,
    };
  };
  const counted = trades.filter((t) => countsInStats(t));
  return { backtest: read(counted.filter((t) => t.account === BACKTEST)), real: read(counted.filter((t) => isReal(t.account))) };
}
/** What a result can be called. Never a verdict: the keep and drop lines are the trader's own. */
export function sampleState(n: number, target: number | null): { label: string; early: boolean } {
  const need = target ?? EARLY;
  if (n === 0) return { label: 'No closed trades yet', early: true };
  if (n < Math.min(need, EARLY)) return { label: `Too early: ${n} of ${need}`, early: true };
  if (n < need) return { label: `${n} of ${need}`, early: true };
  return { label: target ? 'Sample complete' : `${n} trades`, early: false };
}

/* ───────────────────────── out of the page ───────────────────────── */

/** Each step as a score step: its name kept, what 2, 1 and 0 mean left for you to write. */
export function rubricFromSteps(s: Pick<Strategy, 'name' | 'summary' | 'doc'>): { name: string; description: string; definition: RubricDefinition } {
  const steps = s.doc.steps.filter((x) => x.title.trim()).slice(0, MAX_STEPS);
  return {
    name: s.name.slice(0, 60), description: s.summary.slice(0, 300),
    definition: {
      steps: (steps.length ? steps : [{ id: 's1', title: '', body: '' }]).map((x) => ({
        id: x.id, kind: 'score' as const, label: x.title.trim().slice(0, 40), help: x.body.replace(/\s+/g, ' ').trim().slice(0, 200), defs: ['', '', ''] as [string, string, string], weight: 1 as const, zeroKills: false,
      })),
      bands: { ...DEFAULT_BANDS }, minR: null,
    },
  };
}

/** The page as text (Markdown), to paste in a note or a chat. Empty parts are left out. */
export function strategyText(s: Pick<Strategy, 'name' | 'summary' | 'status' | 'doc'>, rubric: string | null): string {
  const d = s.doc; const out: string[] = [`# ${s.name}`, ''];
  if (s.summary.trim()) out.push(s.summary.trim(), '');
  out.push(`Status: ${STATUS_LABEL[s.status]}${rubric ? `. Graded on ${rubric}` : ''}.`, '');
  const section = (title: string, parts: Array<string | null>) => { const p = parts.filter((x): x is string => !!x); if (p.length) out.push(`## ${title}`, '', ...p.flatMap((x) => [x, ''])); };
  const part = (label: string, v: string) => (v.trim() ? `**${label}:** ${v.trim()}` : null);
  const parts: Partial<Record<string, Array<string | null>>> = {
    idea: [d.what.trim(), part('Why it should work', d.why)],
    where: [part('Markets', d.markets), part('Hours', d.sessions), part('Timeframes', d.timeframes), part('Suits it', d.works), part('Stay out when', d.avoid)],
    indicators: d.indicators.map((x) => (has(x.name, x.settings, x.use) ? `- **${x.name.trim() || 'Unnamed'}**${x.settings.trim() ? ` (${x.settings.trim()})` : ''}${x.use.trim() ? `: ${x.use.trim()}` : ''}` : null)),
    steps: d.steps.filter((x) => has(x.title, x.body)).map((x, i) => `${i + 1}. **${x.title.trim() || 'Untitled'}**${x.body.trim() ? `\n   ${x.body.trim().replace(/\n/g, '\n   ')}` : ''}`),
    trade: [part('Entry', d.entry), part('Stop', d.stop), part('Target', d.target), part('Management', d.manage)],
    mistakes: [part('Cancels it', d.invalid), ...d.mistakes.map((x) => (has(x.what, x.instead) ? `- ${x.what.trim()}${x.instead.trim() ? ` Instead: ${x.instead.trim()}` : ''}` : null))],
    test: [part('What I expect', d.test.expect), part('How', d.test.how), d.test.sample ? `**Sample:** ${d.test.sample} trades` : null, part('Keep it if', d.test.keepIf), part('Drop it if', d.test.dropIf)],
    notes: d.notes.map((x) => (x.body.trim() ? `${x.at ? `**${x.at}** ` : ''}${x.body.trim()}` : null)),
  };
  for (const x of placedSections(d)) if (!x.hidden) section(x.title, x.own ? [x.own.body.trim()] : parts[x.key] ?? []);
  return `${out.join('\n').trim()}\n`;
}

/* ───────────────────────── starters ───────────────────────── */

export interface StrategyStarter { id: string; name: string; about: string; summary: string; doc: StrategyDoc; rubric_id: string | null }
const st = (id: string, title: string, body = ''): StrategyStep => ({ id, title, body });
const blankTest = emptyDoc().test;

/** Outlines to rewrite: common definitions and questions. No results, no promises. */
export const STRATEGY_STARTERS: readonly StrategyStarter[] = [
  { id: 'blank', name: 'Blank', about: 'The sections, empty.', summary: '', rubric_id: null, doc: emptyDoc() },
  {
    id: 'vwap', name: 'VWAP pullback', about: 'Join a trend when price comes back to VWAP.', summary: 'Join an intraday trend when price comes back to VWAP and is rejected there.', rubric_id: null,
    doc: {
      ...emptyDoc(),
      what: 'VWAP is the average price of the session, weighted by volume: every trade’s price times its size, added up, divided by the total size. It starts again each session.\nThe setup: price trends on one side of VWAP, comes back to it, and turns.',
      why: 'Many large orders are measured against VWAP, so it is a price a lot of traders watch. In a trend, a return to it can be where the side in control adds.\nWhat I still have to check: does it hold on my market, at my hours?',
      timeframes: '15m for the trend, 1–5m for the entry',
      works: 'A trending day: VWAP slopes, and price stays on one side of it.',
      avoid: 'A flat VWAP with price crossing it back and forth. The minutes around big news.',
      indicators: [
        { id: 'vwap', name: 'VWAP', settings: 'Anchored to the session. Source: hlc3. Bands: ±1 and ±2 standard deviations, optional.', use: 'Which side price is on, whether it slopes, and where the pullback should react.' },
        { id: 'volume', name: 'Volume', settings: 'Default', use: 'Lighter on the pullback than on the move before it.' },
      ],
      steps: [
        st('trend', 'The trend is clear', 'VWAP slopes one way and price has held that side of it.'),
        st('pullback', 'Price comes back to VWAP', 'Slowly, with smaller candles and less volume.'),
        st('reaction', 'It reacts at VWAP', 'A candle rejects VWAP and closes back on the trend’s side.'),
        st('room', 'There is room to the target', 'No level in the way before the distance I need.'),
      ],
      entry: 'On the close of the rejection candle.', stop: 'Beyond the pullback’s extreme, on the other side of VWAP.', target: 'The last high or low of the trend, or a fixed R.', manage: '',
      invalid: 'A candle closes through VWAP and the next one holds there.', test: { ...blankTest, how: 'Replay full sessions from the open, not only the days where it worked. Log every setup, taken or passed.' },
    },
  },
  {
    id: 'orb', name: 'Opening range breakout', about: 'Trade the break of the first minutes’ range.', summary: 'Trade the break of the range the market makes in its first minutes.', rubric_id: null,
    doc: {
      ...emptyDoc(),
      what: 'The opening range is the high and low of the first minutes of the session (5, 15 or 30 are common). The setup is a close outside that range, traded in its direction.',
      why: 'The open concentrates orders built up overnight. When one side wins, the first range can mark where the other side is wrong.\nWhat I still have to check: how often does the first break fail on my market?',
      sessions: 'The first hours after the open', timeframes: 'The range’s own length, then 1–5m',
      works: 'Days with a clear reason to move.', avoid: 'A range already as big as a normal day. A break straight into a higher timeframe level.',
      steps: [
        st('range', 'The range is complete', 'I choose its length once and never change it during the test.'),
        st('size', 'Its size is normal', 'Not far wider or tighter than usual.'),
        st('break', 'A candle closes outside', 'A close, not a wick.'),
        st('context', 'The higher timeframe does not disagree'),
      ],
      entry: 'On the close outside, or on the retest. One of them, for the whole test.', stop: 'The other side of the range, or its middle.', target: 'A multiple of the range, or the next level.', manage: '',
      invalid: 'Price closes back inside the range.', test: { ...blankTest, how: 'Every session in the period, including those with no trade.' },
    },
  },
  {
    id: 'trend', name: 'Trend pullback', about: 'A trend, a level, a turn.', summary: 'Enter a trend on a pullback to a level marked before.', rubric_id: null,
    doc: {
      ...emptyDoc(),
      what: 'In a trend, wait for price to come back to a level I marked before, and enter when the lower timeframe turns my way again.',
      timeframes: '1H or 4H for the trend, 5–15m for the turn', works: 'Clean higher highs and lows, or the reverse.', avoid: 'Overlapping swings. A trend already on its last leg.',
      steps: [st('structure', 'The structure trends'), st('level', 'Price reaches a marked level', 'Marked before price got there.'), st('turn', 'The lower timeframe turns'), st('target', 'The target is obvious and untouched')],
      invalid: 'The last swing that made the trend breaks.', test: { ...blankTest },
    },
  },
];
