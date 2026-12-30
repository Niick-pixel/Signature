/*
  Market read (066): the higher time frames, looked at every two weeks or once a month. Investigation only.
  It never fills the day's bias, never touches a grade, a rule, the discipline score or a statistic, and it
  never says what to trade. Pure: the server, the window and the page share it.
*/

export const TRENDS = ['Up', 'Down', 'Sideways'] as const;
export const PLACES = ['Near the highs', 'Middle', 'Near the lows'] as const;
export const CANDLES = ['Strong', 'Weak', 'Indecisive'] as const;
export const PHASES = ['Accumulating', 'Trending', 'Distributing', 'Pulling back', 'Unclear'] as const;
export const SIGNS = ['Tight range', 'Equal highs', 'Equal lows', 'Higher lows', 'Lower highs', 'Big candles', 'Failed breakout'] as const;
export const SPANS = ['Days', '1–2 weeks', '3–4 weeks', 'A month+'] as const;
export const SWEPT = ['Highs', 'Lows', 'Both', 'Neither'] as const;
export const LEVELS = ['PMH', 'PML', 'PWH', 'PWL', 'ATH', 'Daily gap', 'Weekly gap'] as const;
export const LEVEL_NAME: Record<(typeof LEVELS)[number], string> = {
  PMH: 'Previous month high', PML: 'Previous month low', PWH: 'Previous week high', PWL: 'Previous week low',
  ATH: 'All-time high', 'Daily gap': 'An open daily gap', 'Weekly gap': 'An open weekly gap',
};
export const LEVEL_STATES = ['fresh', 'tapped'] as const;
export const WRONG_IF = ['Daily close above the zone', 'Daily close below the zone', 'Weekly close back inside', 'New all-time high'] as const;
/** The same, short enough for one row under "I'm wrong if". */
export const WRONG_SHORT: Record<(typeof WRONG_IF)[number], string> = {
  'Daily close above the zone': 'Daily close above', 'Daily close below the zone': 'Daily close below', 'Weekly close back inside': 'Weekly close inside', 'New all-time high': 'New ATH',
};
export const OUTCOMES = ['played', 'partly', 'not', 'open'] as const;
export const OUTCOME_LABEL: Record<MarketOutcome, string> = { played: 'Played out', partly: 'Partly', not: 'Did not', open: 'Still open' };

export type Phase = (typeof PHASES)[number];
export type Level = (typeof LEVELS)[number];
export type LevelState = (typeof LEVEL_STATES)[number];
export type MarketOutcome = (typeof OUTCOMES)[number];
/** The two places for a chart. Any chart fits either; the names are only the columns they are stored in (066). */
export type MarketChart = 'weekly' | 'daily';

/** One read's answers. Everything can be skipped: null or empty is "not answered", never a default. */
export interface MarketAnswers {
  trend: (typeof TRENDS)[number] | null;
  place: (typeof PLACES)[number] | null;
  candle: (typeof CANDLES)[number] | null;
  phase: Phase | null;
  signs: Array<(typeof SIGNS)[number]>;
  span: (typeof SPANS)[number] | null;
  zoneTop: number | null;
  zoneBottom: number | null;
  swept: (typeof SWEPT)[number] | null;
  levels: Partial<Record<Level, LevelState>>;
  wrongIf: (typeof WRONG_IF)[number] | null;
  wrongNote: string;
  /** What is going on and why, in your own words: read again, and carried on from, at the next one. */
  explain: string;
  watch: string;
}
export interface MarketRead extends MarketAnswers {
  id: string;
  /** The local day it was made. */
  read_on: string;
  /** How it turned out, said later by you. */
  outcome: MarketOutcome | null;
  weekly_shot: string | null;
  daily_shot: string | null;
}

export const emptyAnswers = (): MarketAnswers => ({
  trend: null, place: null, candle: null, phase: null, signs: [], span: null, zoneTop: null, zoneBottom: null,
  swept: null, levels: {}, wrongIf: null, wrongNote: '', explain: '', watch: '',
});

const one = <T extends string>(v: unknown, from: readonly T[]): T | null => (from.includes(v as T) ? (v as T) : null);
const line = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** A price as typed: "24,850.25" too. Null when it is not one. */
export function readPrice(v: unknown): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v.replace(/[,\s]/g, '')) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Anything in, valid answers out. A zone typed upside down is turned over. */
export function parseAnswers(raw: unknown): MarketAnswers {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const lv = (r.levels && typeof r.levels === 'object' ? r.levels : {}) as Record<string, unknown>;
  let top = readPrice(r.zoneTop); let bottom = readPrice(r.zoneBottom);
  if (top != null && bottom != null && top < bottom) [top, bottom] = [bottom, top];
  return {
    trend: one(r.trend, TRENDS), place: one(r.place, PLACES), candle: one(r.candle, CANDLES), phase: one(r.phase, PHASES),
    signs: Array.isArray(r.signs) ? SIGNS.filter((s) => (r.signs as unknown[]).includes(s)) : [],
    span: one(r.span, SPANS), zoneTop: top, zoneBottom: bottom, swept: one(r.swept, SWEPT),
    levels: Object.fromEntries(LEVELS.flatMap((l) => { const s = one(lv[l], LEVEL_STATES); return s ? [[l, s]] : []; })),
    wrongIf: one(r.wrongIf, WRONG_IF), wrongNote: line(r.wrongNote, 300), explain: line(r.explain, 8000), watch: line(r.watch, 4000),
  };
}
export const readOutcome = (v: unknown): MarketOutcome | null => one(v, OUTCOMES);

/** Nothing answered at all (charts are counted by the caller). */
export const isEmpty = (a: MarketAnswers): boolean => JSON.stringify(parseAnswers(a)) === JSON.stringify(emptyAnswers());

/** The taps on a level: not marked, fresh, tapped, not marked. */
export function nextLevel(levels: MarketAnswers['levels'], l: Level): MarketAnswers['levels'] {
  const { [l]: now, ...rest } = levels;
  return now === 'tapped' ? rest : { ...rest, [l]: now === 'fresh' ? 'tapped' : 'fresh' };
}

const DAY = 86_400_000;
const utc = (day: string) => Date.parse(`${day}T00:00:00Z`);
const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export const CADENCES = ['two-weeks', 'monthly'] as const;
export type Cadence = (typeof CADENCES)[number];
export const CADENCE_LABEL: Record<Cadence, string> = { 'two-weeks': 'Every two weeks', monthly: 'Monthly' };

/** The day the next read is due: two weeks on, or the same date next month (its last day when there is none). */
export function nextDue(last: string, every: Cadence): string {
  if (every === 'two-weeks') return dayOf(utc(last) + 14 * DAY);
  const [y, m, d] = last.split('-').map(Number);
  return dayOf(Date.UTC(y, m, Math.min(d, new Date(Date.UTC(y, m + 1, 0)).getUTCDate())));
}

/** Newest day first; two reads of one day keep the order given (the server's: the later one first). */
const newestFirst = (reads: readonly MarketRead[]): MarketRead[] => [...reads].sort((a, b) => b.read_on.localeCompare(a.read_on));

/** The current phase and how many days it has been called that, reads in a row, the first day counted as 1. Null when the newest read names none. */
export function phaseRun(reads: readonly MarketRead[], today: string): { phase: Phase; day: number } | null {
  const list = newestFirst(reads);
  const phase = list[0]?.phase;
  if (!phase) return null;
  let since = list[0].read_on;
  for (const r of list) { if (r.phase !== phase) break; since = r.read_on; }
  return { phase, day: Math.max(1, Math.round((utc(today) - utc(since)) / DAY) + 1) };
}

/** The optional line in the morning check-in. */
export function biggerPicture(reads: readonly MarketRead[], today: string): string | null {
  const run = phaseRun(reads, today);
  return run ? `Bigger picture: ${run.phase === 'Unclear' ? 'unclear' : run.phase.toLowerCase()}, day ${run.day}` : null;
}

/** What was written before `id` (before now, for a new read), newest first: reads with words of their own only. */
export function pastWords(reads: readonly MarketRead[], id: string | null = null): Array<{ id: string; read_on: string; text: string }> {
  const list = newestFirst(reads);
  return list.slice(id ? list.findIndex((r) => r.id === id) + 1 : 0)
    .map((r) => ({ id: r.id, read_on: r.read_on, text: r.explain || r.watch })).filter((r) => r.text);
}
/** Past words brought into the ones being written: after them, and never twice. */
export function carryOn(now: string, past: string): string {
  if (now.includes(past)) return now;
  return now.trim() ? `${now.trimEnd()}\n\n${past}\n\n` : `${past}\n\n`;
}

const price = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });
export function zoneLine(a: Pick<MarketAnswers, 'zoneTop' | 'zoneBottom'>): string | null {
  if (a.zoneTop != null && a.zoneBottom != null) return `${price(a.zoneBottom)} – ${price(a.zoneTop)}`;
  if (a.zoneTop != null) return `Top ${price(a.zoneTop)}`;
  return a.zoneBottom != null ? `Bottom ${price(a.zoneBottom)}` : null;
}
/** "I'm wrong if…", the tap and the line together. */
export const wrongLine = (a: Pick<MarketAnswers, 'wrongIf' | 'wrongNote'>): string | null => [a.wrongIf, a.wrongNote].filter(Boolean).join(' · ') || null;
