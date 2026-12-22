/**
 * Replay data from Dukascopy's own Historical Data Export (dukascopy.com → Historical data export), which
 * the trader downloads themselves as CSV. Signature still downloads nothing (rule 10): this only reads a
 * file the trader chose, and splits it into the same UTC day files `npm run fetch-bars` writes.
 *
 * Pure: no files, no clock. tests/dukascopyCsv.test.mts pins it.
 *
 * The export looks like
 *   Gmt time,Open,High,Low,Close,Volume
 *   01.01.2024 00:00:00.000,16825.5,16826.1,16824.9,16825.3,0.0049
 * or, exported on local time, `Local time,…` with `01.01.2024 01:00:00.000 GMT+0100`. Their newer page
 * (2026, one day per file for 1-minute candles) names the first column after the time zone and writes ISO
 * times with an offset:
 *   UTC,Open,High,Low,Close,Volume
 *   2024-01-02T14:30:00+00:00,16825.5,16826.1,16824.9,16825.3,0.0049
 * All are read; a time with no zone at all is never guessed at. Rows with zero volume are the export's padding for hours
 * nothing traded (the weekend, the daily pause): fetch-bars leaves those out too (ignoreFlats).
 */
import type { Bar } from './bars';

const MIN = 60_000;
const DAY = 86_400_000;
const pad = (n: number) => String(n).padStart(2, '0');
const isoDay = (t: number) => { const d = new Date(t); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; };

/**
 * What an export's file name says, when it is the name Dukascopy gave it: "USATECHIDXUSD_Candlestick_1_M_BID_…",
 * or "USATECH.IDX-USD_1Minute_BID_2024-01-02_…" from their newer page.
 */
export function checkExportName(name: string): string | null {
  const base = name.replace(/^.*[\\/]/, '');
  const newer = /^(.+?)_(\d+)(tick|second|minute|hour)_(bid|ask)_/i.exec(base);
  if (newer) {
    const [, inst, count, unit, side] = newer;
    if (!/usa?tech/i.test(inst)) return `${base} is ${inst}, not US Tech 100. The Replay reads USA 100 Technical Index (USATECH.IDX/USD) only.`;
    if (count !== '1' || !/minute/i.test(unit)) return `${base} holds ${count} ${unit.toLowerCase()} candles. The Replay needs 1-minute candles: export with the 1 minute timeframe.`;
    if (/ask/i.test(side)) return `${base} holds Ask prices. The Replay data is Bid: export with Bid so every day matches.`;
    return null;
  }
  if (!/candlestick/i.test(base)) return null; // renamed: the rows are checked instead
  const head = base.split(/_candlestick/i)[0];
  if (!/usa?tech/i.test(head)) return `${base} is ${head}, not US Tech 100. The Replay reads USA 100 Technical Index (USATECH.IDX/USD) only.`;
  const tf = /_candlestick_(\d+)_([a-z]+)_/i.exec(base);
  if (tf && !(tf[1] === '1' && /^m/i.test(tf[2]))) return `${base} holds ${tf[1]} ${tf[2]} candles. The Replay needs 1-minute candles: export with the 1 minute timeframe.`;
  if (/_ask_/i.test(base)) return `${base} holds Ask prices. The Replay data is Bid: export with Bid so every day matches.`;
  return null;
}

/**
 * One time from the export as UTC ms, or null. `dd.mm.yyyy hh:mm[:ss[.fff]]` or `yyyy-mm-dd` / `yyyy.mm.dd`
 * with the same clock, optionally followed by `GMT+0100` / `UTC-05:00` / `+01:00` / `Z`. Without a zone in the value,
 * `utc` says whether the column is already UTC (a "Gmt time" header); if not, null. Hour 24 is how some
 * browsers write the hour after midnight for the newer page: 00 on the date it stands beside.
 */
export function parseExportTime(s: string, utc: boolean): number | null {
  const m = /^\s*(?:(\d{1,2})[./-](\d{1,2})[./-](\d{4})|(\d{4})[./-](\d{1,2})[./-](\d{1,2}))[ T](\d{1,2}):(\d{2})(?::(\d{2})(?:[.,](\d{1,3}))?)?\s*(?:(Z)|(GMT|UTC)?\s*(?:([+-])(\d{2}):?(\d{2}))?)?\s*$/i.exec(s);
  if (!m) return null;
  const [y, mo, d] = m[3] ? [m[3], m[2], m[1]] : [m[4], m[5], m[6]];
  const Y = +y, M = +mo, D = +d, h = +m[7] === 24 ? 0 : +m[7], mi = +m[8], sec = +(m[9] ?? 0), ms = +((m[10] ?? '0').padEnd(3, '0'));
  if (M < 1 || M > 12 || D < 1 || D > 31 || h > 23 || mi > 59 || sec > 59) return null;
  const wall = Date.UTC(Y, M - 1, D, h, mi, sec, ms);
  if (new Date(wall).getUTCDate() !== D) return null; // 31.02 and the like
  const zoned = m[11] != null || m[12] != null || m[13] != null;
  if (!zoned && !utc) return null;
  const off = m[13] ? (m[13] === '-' ? -1 : 1) * (+m[14] * 60 + +m[15]) : 0;
  return wall - off * MIN;
}

export type ExportParse =
  | { ok: true; days: { day: string; bars: Bar[] }[]; rows: number; bars: number; bad: number; padding: number; first: string | null; last: string | null }
  | { ok: false; error: string };

/**
 * A whole export as UTC day files' bars. A line that isn't a bar (bad time, not numbers, a high or low that
 * doesn't hold the open and close) is counted in `bad`, never guessed at. Days whose every row is padding
 * are left out, as fetch-bars leaves out the weekend.
 */
export function parseDukascopyExport(text: string, name = ''): ExportParse {
  const named = checkExportName(name);
  if (named) return { ok: false, error: named };
  const lines = text.replace(/^\uFEFF/, '').replace(/\r/g, '').split('\n').filter((l) => l.trim() !== '');
  if (lines.length < 2) return { ok: false, error: 'That file has no rows.' };
  const head = lines[0];
  const sep = [';', '\t', ','].find((s) => head.includes(s));
  if (!sep) return { ok: false, error: 'That is not a CSV export: the first line has no columns.' };
  const cols = head.split(sep).map((c) => c.trim().replace(/^"|"$/g, '').toLowerCase());
  const at = (re: RegExp) => cols.findIndex((c) => re.test(c));
  const oi = at(/^open/), hi = at(/^high/), li = at(/^low/), ci = at(/^close/), vi = at(/^vol/);
  // The newer page names the time column after its zone ("UTC", "America/New_York"): the first one, right before Open.
  const named1 = at(/time|date/), ti = named1 < 0 && oi === 1 ? 0 : named1;
  if ([ti, oi, hi, li, ci].some((i) => i < 0)) {
    return { ok: false, error: 'This doesn\'t look like a Dukascopy export: it needs Time, Open, High, Low and Close columns.' };
  }
  const utc = /gmt|utc/.test(cols[ti]);
  const num = (s: string | undefined) => {
    const v = (s ?? '').trim().replace(/^"|"$/g, '').replace(sep === ',' ? /$^/ : ',', '.');
    return v === '' ? NaN : Number(v); // an empty cell is no number, not a zero
  };

  const byT = new Map<number, Bar>();
  let bad = 0, padding = 0, noZone = 0;
  for (const line of lines.slice(1)) {
    const p = line.split(sep);
    const t = parseExportTime((p[ti] ?? '').replace(/^"|"$/g, ''), utc);
    if (t == null && !utc && /\d/.test(p[ti] ?? '') && !/gmt|utc|z\s*$/i.test(p[ti] ?? '')) noZone++;
    const o = num(p[oi]), h = num(p[hi]), l = num(p[li]), c = num(p[ci]);
    const fine = t != null && t % MIN === 0 && [o, h, l, c].every(Number.isFinite) && h >= Math.max(o, c) && l <= Math.min(o, c);
    if (!fine) { bad++; continue; }
    if (vi >= 0) {
      const v = num(p[vi]);
      if (Number.isFinite(v) && v === 0) { padding++; continue; }
    }
    byT.set(t, { t, o, h, l, c });
  }
  if (!byT.size) {
    if (noZone) return { ok: false, error: 'The times in this file carry no time zone, so they can\'t be placed. Export again with the time zone set to GMT.' };
    return { ok: false, error: padding ? 'Every row in this file is padding (no volume): no market hours in it.' : 'No bars in this file could be read.' };
  }
  const bars = [...byT.values()].sort((a, b) => a.t - b.t);

  // 1-minute candles only: the usual step between two bars must be one minute.
  const steps = new Map<number, number>();
  for (let i = 1; i < bars.length; i++) { const s = bars[i].t - bars[i - 1].t; if (s < DAY) steps.set(s, (steps.get(s) ?? 0) + 1); }
  const usual = [...steps].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (usual != null && usual !== MIN) return { ok: false, error: `These are ${usual / MIN}-minute candles. The Replay needs 1-minute candles: export with the 1 minute timeframe.` };
  const mid = bars[bars.length >> 1].c;
  if (mid < 1000) return { ok: false, error: `Prices around ${mid} aren't US Tech 100. The Replay reads USA 100 Technical Index (USATECH.IDX/USD) only.` };

  const days = new Map<string, Bar[]>();
  for (const b of bars) { const d = isoDay(b.t); if (!days.has(d)) days.set(d, []); days.get(d)!.push(b); }
  const out = [...days].map(([day, list]) => ({ day, bars: list }));
  return { ok: true, days: out, rows: lines.length - 1, bars: bars.length, bad, padding, first: out[0]?.day ?? null, last: out.at(-1)?.day ?? null };
}

/** A day's bars in the day-file format fetch-bars writes (header `t,o,h,l,c`). */
export function dayFileCsv(bars: readonly Bar[]): string {
  return ['t,o,h,l,c', ...bars.map((b) => `${b.t},${b.o},${b.h},${b.l},${b.c}`)].join('\n') + '\n';
}
