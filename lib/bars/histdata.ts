/**
 * Replay data from HistData.com: a zip per year (or month) of Nasdaq 100 (NSX/USD) 1-minute bars, which the
 * trader downloads in their own browser. Signature still downloads nothing (rule 10).
 *
 * Pure: no files, no clock. tests/histdata.test.mts pins it.
 *
 * A row is `20250102 093000;21100.1;21104.2;21098.7;21101.0;0`: bid prices, and a volume that is always 0
 * (so a zero here is not padding, as it is in a Dukascopy export).
 *
 * The clock. HistData's page says "EST without daylight saving". The files don't do that: held against
 * Dukascopy's bars for the same minutes (Dec 2026, 60 days from 2020 to 2026, the weeks around every clock
 * change among them) they are LONDON time minus five hours, and then the closes match to the cent. In winter
 * that is EST; in summer it is New York's own clock; in the weeks when only one side has moved it is neither.
 * Files up to 2018 ran on New York time from another price feed, so they are refused rather than mixed in.
 */
import type { Bar } from './bars';
import type { ExportParse } from './dukascopyCsv';

const MIN = 60_000;
const HOUR = 60 * MIN;
export const HISTDATA_FIRST_YEAR = 2019;

const LONDON = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hourCycle: 'h23', hour: '2-digit' });
const summer = new Map<number, boolean>();
/** Whether London is on summer time at this instant. */
function londonSummer(utcMs: number): boolean {
  const key = Math.floor(utcMs / HOUR);
  let v = summer.get(key);
  if (v == null) {
    v = Number(LONDON.format(new Date(key * HOUR))) !== new Date(key * HOUR).getUTCHours();
    if (summer.size > 20_000) summer.clear();
    summer.set(key, v);
  }
  return v;
}

/** `20250102 093000` on HistData's clock as UTC ms, or null. */
export function parseHistDataTime(s: string): number | null {
  const m = /^(\d{4})(\d{2})(\d{2}) (\d{2})(\d{2})(\d{2})$/.exec(s.trim());
  if (!m) return null;
  const [Y, M, D, h, mi, sec] = m.slice(1).map(Number);
  if (M < 1 || M > 12 || D < 1 || D > 31 || h > 23 || mi > 59 || sec > 59) return null;
  const winter = Date.UTC(Y, M - 1, D, h, mi, sec) + 5 * HOUR;
  if (new Date(winter - 5 * HOUR).getUTCDate() !== D) return null;
  // The clocks move on a Sunday at 01:00 UTC, when the market is shut: no bar falls in the doubled hour.
  return londonSummer(winter - HOUR) ? winter - HOUR : winter;
}

const PLATFORM: Record<string, string> = { MT: 'MetaTrader', NT: 'NinjaTrader', MS: 'MetaStock', XLSX: 'Excel' };

/** What a HistData file name gives away: another market, another version, ticks. Null when it is right or was renamed. */
export function checkHistDataName(name: string): string | null {
  const base = name.replace(/^.*[\\/]/, '');
  const m = /^(?:HISTDATA_COM|DAT)_([A-Z]+)_([A-Z]{6})_(M1|T)/i.exec(base);
  if (!m) return null;
  const [, kind, pair, tf] = m.map((x) => x.toUpperCase());
  if (pair !== 'NSXUSD') return `${base} is ${pair}. The Replay needs NSX/USD, the Nasdaq 100: use the button in step 1.`;
  if (tf === 'T') return `${base} holds ticks. The Replay needs the 1-minute file: use the button in step 1.`;
  if (kind !== 'ASCII') return `${base} is the ${PLATFORM[kind] ?? kind} version. The Replay reads the Generic ASCII one: use the button in step 1.`;
  return null;
}

/** Rows that look like HistData's 1-minute ASCII file. */
export const isHistData = (text: string) => /^\uFEFF?\s*\d{8} \d{6};/.test(text.slice(0, 200));

/** A HistData file as UTC days, in the shape a Dukascopy export gives (lib/bars/dukascopyCsv). */
export function parseHistData(text: string, name = ''): ExportParse {
  const named = checkHistDataName(name);
  if (named) return { ok: false, error: named };
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim() !== '');
  const year = Number(lines[0]?.trim().slice(0, 4));
  if (year < HISTDATA_FIRST_YEAR) return { ok: false, error: `HistData's files before ${HISTDATA_FIRST_YEAR} come from a different price feed on a different clock. Pick ${HISTDATA_FIRST_YEAR} or later.` };
  const byT = new Map<number, Bar>();
  let bad = 0;
  for (const line of lines) {
    const p = line.split(';');
    const t = parseHistDataTime(p[0] ?? '');
    const [o, h, l, c] = p.slice(1, 5).map((x) => (x.trim() === '' ? NaN : Number(x)));
    if (p.length < 5 || t == null || t % MIN !== 0 || ![o, h, l, c].every(Number.isFinite) || h < Math.max(o, c) || l > Math.min(o, c)) { bad++; continue; }
    byT.set(t, { t, o, h, l, c });
  }
  if (!byT.size) return { ok: false, error: 'No bars in this file could be read.' };
  const bars = [...byT.values()].sort((a, b) => a.t - b.t);
  const mid = bars[bars.length >> 1].c;
  if (mid < 3000) return { ok: false, error: `Prices around ${mid} aren't the Nasdaq 100. The Replay needs NSX/USD: use the button in step 1.` };
  const days = new Map<string, Bar[]>();
  for (const b of bars) { const d = new Date(b.t).toISOString().slice(0, 10); const list = days.get(d); if (list) list.push(b); else days.set(d, [b]); }
  const out = [...days].map(([day, list]) => ({ day, bars: list }));
  return { ok: true, days: out, rows: lines.length, bars: bars.length, bad, padding: 0, first: out[0].day, last: out.at(-1)!.day };
}

/** HistData's own page for a year of NSX/USD 1-minute bars; without a year, the list of all of them. */
export const histDataPage = (year?: number) => `https://www.histdata.com/download-free-forex-historical-data/?/ascii/1-minute-bar-quotes/nsxusd${year ? `/${year}` : ''}`;

/** The years offered, newest first: whole ones only (the current year comes by month; last year's zip appears a few weeks into January). */
export function histDataYears(now: Date): number[] {
  const last = now.getMonth() === 0 ? now.getFullYear() - 2 : now.getFullYear() - 1;
  return Array.from({ length: Math.max(0, last - HISTDATA_FIRST_YEAR + 1) }, (_, i) => last - i);
}
