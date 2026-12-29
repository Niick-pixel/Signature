/**
 * Replay data: 1-minute bars the trader fetched themselves (`npm run fetch-bars`).
 *
 * Everything here is pure — no files, no clock — so the importer, the Settings preview and the
 * Replay later all read bars the same way, and the tests pin it.
 *
 * The bars are Dukascopy's US Tech 100 CFD (bid side, no volume), not NQ futures: close to NQ, not
 * the same contract. Every screen that draws them says so (BARS_LABEL).
 */

/** One bar: start of the minute (UTC ms), open, high, low, close. No volume — the source has none we keep. */
export interface Bar { t: number; o: number; h: number; l: number; c: number }

/** Must match scripts/fetch-bars-lib.mjs (tests/bars.test.mts checks). */
export const BARS_INSTRUMENT = 'usatechidxusd';
export const BARS_LABEL = 'CFD · Dukascopy US Tech 100 (not NQ futures) · bid · 1-minute';

export const TIMEFRAMES = ['1m', '5m', '15m', '1h', '4h'] as const;
export type Timeframe = (typeof TIMEFRAMES)[number];
export const TIMEFRAME_LABEL: Record<Timeframe, string> = { '1m': '1m', '5m': '5m', '15m': '15m', '1h': '1H', '4h': '4H' };

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** A day file's name, 'YYYY-MM-DD.csv', back to its date — or null. */
export function dayOfFile(name: string): string | null {
  const m = /^(\d{4}-\d{2}-\d{2})\.csv$/.exec(name);
  return m && !Number.isNaN(Date.parse(`${m[1]}T00:00:00Z`)) ? m[1] : null;
}

/**
 * One day file (header `t,o,h,l,c`) as bars, sorted, one per minute. A line that isn't five finite
 * numbers, or whose high/low don't hold the open and close, is counted in `bad`, never guessed at.
 * A file without the header is not a bars file at all: `ok: false`.
 */
export function parseDayCsv(text: string): { ok: boolean; bars: Bar[]; bad: number } {
  const lines = text.replace(/\r/g, '').split('\n').filter((l) => l.trim() !== '');
  if (lines[0]?.trim() !== 't,o,h,l,c') return { ok: false, bars: [], bad: 0 };
  const byT = new Map<number, Bar>();
  let bad = 0;
  for (const line of lines.slice(1)) {
    const p = line.split(',');
    const [t, o, h, l, c] = p.map(Number);
    const fine = p.length === 5 && [t, o, h, l, c].every(Number.isFinite) && t % MIN === 0
      && h >= Math.max(o, c) && l <= Math.min(o, c);
    if (!fine) { bad++; continue; }
    byT.set(t, { t, o, h, l, c });
  }
  return { ok: true, bars: [...byT.values()].sort((a, b) => a.t - b.t), bad };
}

const flat = (b: Bar) => b.o === b.h && b.h === b.l && b.l === b.c;

/**
 * Leaves out the padding Dukascopy puts in hours the market is shut (after the Friday close, the daily
 * pause, the weekend): runs of at least `minRun` flat bars (open = high = low = close) in a row, all at
 * one price that carries the close before them forward. A run at the very start has nothing before it
 * and is judged on itself.
 *
 * No clock rules: the close moves an hour with daylight saving, holidays shut early — the bars say when
 * nothing traded. A single quiet minute (rare on the Nasdaq, but real) is shorter than a run and stays.
 */
export function dropPadding(bars: Bar[], minRun = 5): { bars: Bar[]; dropped: number } {
  const out: Bar[] = [];
  let dropped = 0;
  for (let i = 0; i < bars.length;) {
    if (!flat(bars[i])) { out.push(bars[i]); i++; continue; }
    let j = i;
    while (j + 1 < bars.length && flat(bars[j + 1]) && bars[j + 1].c === bars[i].c && bars[j + 1].t - bars[j].t === MIN) j++;
    const run = j - i + 1;
    const carried = i === 0 || bars[i - 1].c === bars[i].c;
    if (run >= minRun && carried) dropped += run;
    else for (let k = i; k <= j; k++) out.push(bars[k]);
    i = j + 1;
  }
  return { bars: out, dropped };
}

/* ---------- New York clock ---------- */

const NY = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
});
const nyCache = new Map<number, number>();

/** Minutes New York is ahead of UTC at this instant (−300 in winter, −240 in summer). */
export function nyOffsetMinutes(utcMs: number): number {
  const key = Math.floor(utcMs / HOUR);
  const hit = nyCache.get(key);
  if (hit != null) return hit;
  const at = key * HOUR;
  const p = Object.fromEntries(NY.formatToParts(new Date(at)).map((x) => [x.type, x.value]));
  const wall = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
  const off = Math.round((wall - at) / MIN);
  if (nyCache.size > 20_000) nyCache.clear();
  nyCache.set(key, off);
  return off;
}

/** A New York wall time on a date ('YYYY-MM-DD', hour) as a UTC instant. */
export function nyWallToUtc(day: string, hour: number): number {
  const asUtc = Date.parse(`${day}T00:00:00Z`) + hour * HOUR;
  let utc = asUtc - nyOffsetMinutes(asUtc) * MIN;
  utc = asUtc - nyOffsetMinutes(utc) * MIN;
  return utc;
}

/**
 * The trading day a date names, as futures count it: from 18:00 New York the evening before to 17:00
 * New York on the date. [from, to) in UTC ms.
 */
export function tradingDayRange(day: string): { from: number; to: number } {
  if (!DAY_RE.test(day)) throw new Error(`Not a date: ${day}`);
  const prev = new Date(Date.parse(`${day}T00:00:00Z`) - 24 * HOUR).toISOString().slice(0, 10);
  return { from: nyWallToUtc(prev, 18), to: nyWallToUtc(day, 17) };
}

/** The UTC days whose files hold a trading day's bars. */
export function filesForTradingDay(day: string): string[] {
  const { from, to } = tradingDayRange(day);
  const a = new Date(from).toISOString().slice(0, 10);
  const b = new Date(to - 1).toISOString().slice(0, 10);
  return a === b ? [a] : [a, b];
}

/* ---------- Timeframes ---------- */

/**
 * Where a bar's candle starts on a timeframe. Minutes and hours fall on New York's clock (the same
 * boundaries as UTC: New York is a whole number of hours away). 4H candles are anchored to the 18:00
 * New York open — 18, 22, 02, 06, 10, 14 — so they line up with the futures day, whatever the season.
 */
export function bucketStart(t: number, tf: Timeframe): number {
  switch (tf) {
    case '1m': return t - (t % MIN);
    case '5m': return t - (t % (5 * MIN));
    case '15m': return t - (t % (15 * MIN));
    case '1h': return t - (t % HOUR);
    case '4h': {
      const off = nyOffsetMinutes(t) * MIN;
      const wall = t + off;
      const hourStart = wall - (((wall % HOUR) + HOUR) % HOUR);
      const nyHour = new Date(hourStart).getUTCHours();
      const back = (((nyHour - 18) % 4) + 4) % 4;
      return hourStart - back * HOUR - off;
    }
  }
}

/**
 * 1-minute bars rolled up to a timeframe: open of the first, highest high, lowest low, close of the
 * last, stamped at the candle's start. A candle the market shut part-way through (the 14:00 4H on a
 * day that closes at 17:00) is kept as it is: shorter, not filled.
 */
export function aggregate(bars: Bar[], tf: Timeframe): Bar[] {
  if (tf === '1m') return bars.slice();
  const out: Bar[] = [];
  let cur: Bar | null = null;
  for (const b of bars) {
    const s = bucketStart(b.t, tf);
    if (cur && cur.t === s) {
      if (b.h > cur.h) cur.h = b.h;
      if (b.l < cur.l) cur.l = b.l;
      cur.c = b.c;
    } else {
      cur = { t: s, o: b.o, h: b.h, l: b.l, c: b.c };
      out.push(cur);
    }
  }
  return out;
}

/** Bars as one flat list of numbers (t, o, h, l, c, t, …), a third of the size on the way to the page. */
export const packBars = (bars: readonly Bar[]): number[] => bars.flatMap((b) => [b.t, b.o, b.h, b.l, b.c]);
export function unpackBars(v: readonly number[]): Bar[] {
  const out: Bar[] = [];
  for (let i = 0; i + 4 < v.length; i += 5) out.push({ t: v[i], o: v[i + 1], h: v[i + 2], l: v[i + 3], c: v[i + 4] });
  return out;
}

/** Bars inside [from, to). */
export const within = (bars: Bar[], from: number, to: number) => bars.filter((b) => b.t >= from && b.t < to);

/** Trading days (YYYY-MM-DD) that have bars, from the UTC day files on disk: a weekday whose 18:00-to-17:00 window has a file. */
export function tradingDaysFrom(fileDays: string[]): string[] {
  const have = new Set(fileDays);
  const out = new Set<string>();
  for (const d of fileDays) {
    for (const cand of [d, new Date(Date.parse(`${d}T00:00:00Z`) + 24 * HOUR).toISOString().slice(0, 10)]) {
      const wd = new Date(`${cand}T00:00:00Z`).getUTCDay();
      if (wd === 0 || wd === 6) continue;
      if (filesForTradingDay(cand).every((f) => have.has(f))) out.add(cand);
    }
  }
  return [...out].sort();
}

/** "1.2 MB" — for the Settings summary. */
export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}
