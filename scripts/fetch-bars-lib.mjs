/*
  The pure parts of scripts/fetch-bars.mjs: arguments, which days to fetch, where each day is kept, how a
  response is read, and how a day is written. No network and no files here, so they can be tested
  (tests/fetchBars.test.mts).

  The bars are Dukascopy's US Tech 100 CFD (instrument usatechidxusd), bid side, one-minute: not NQ futures.
*/

export const INSTRUMENT = 'usatechidxusd';
export const LABEL = 'CFD · Dukascopy US Tech 100 (not NQ futures) · bid · 1-minute';
export const LIB_VERSION = '1.46.4';

/** Waits after a refusal (429, 5xx, a dropped connection) before trying the same day again (ms). */
export const BACKOFF_MS = [60_000, 120_000, 300_000];
/** The pause between two days, by default (ms). Slow on purpose: Dukascopy refuses fast clients. */
export const DEFAULT_PAUSE_MS = 2500;

const pad = (n) => String(n).padStart(2, '0');
export const isoDay = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;

/**
 * --year 2023 · --week 2025-11-03 (that Monday and the four days after) · --from 2025-01-01 --to 2025-01-31
 * --data <dir> (default SIGNATURE_DATA_DIR, else ./data) · --pause <ms> · --preview
 */
export function parseArgs(argv, env = {}) {
  const a = { year: null, week: null, from: null, to: null, data: env.SIGNATURE_DATA_DIR || './data', pause: DEFAULT_PAUSE_MS, preview: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i], v = argv[i + 1];
    if (k === '--year') { a.year = Number(v); i++; }
    else if (k === '--week') { a.week = v; i++; }
    else if (k === '--from') { a.from = v; i++; }
    else if (k === '--to') { a.to = v; i++; }
    else if (k === '--data') { a.data = v; i++; }
    else if (k === '--pause') { a.pause = Number(v); i++; }
    else if (k === '--preview') a.preview = true;
    else if (k === '--help' || k === '-h') a.help = true;
    else throw new Error(`Unknown option: ${k}`);
  }
  const ymd = /^\d{4}-\d{2}-\d{2}$/;
  if (a.help) return a;
  const modes = [a.year != null, a.week != null, a.from != null || a.to != null].filter(Boolean).length;
  if (modes !== 1) throw new Error('Give one of --year YYYY, --week YYYY-MM-DD, or --from YYYY-MM-DD --to YYYY-MM-DD.');
  if (a.year != null && !(Number.isInteger(a.year) && a.year >= 2010 && a.year <= 2100)) throw new Error('--year must be a year like 2023.');
  if (a.week != null && !ymd.test(a.week)) throw new Error('--week must be a date like 2025-11-03.');
  if ((a.from != null || a.to != null) && !(ymd.test(a.from ?? '') && ymd.test(a.to ?? '') && a.from <= a.to)) throw new Error('--from and --to must both be dates, from before to.');
  if (!(Number.isFinite(a.pause) && a.pause >= 500)) throw new Error('--pause must be at least 500 ms.');
  return a;
}

/** The UTC days to fetch, oldest first, never past `today`. Saturdays are skipped: the market is shut all day. */
export function daysToFetch(a, today = new Date()) {
  let from, to;
  if (a.year != null) { from = `${a.year}-01-01`; to = `${a.year}-12-31`; }
  else if (a.week != null) { from = a.week; const d = new Date(`${a.week}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 4); to = isoDay(d); }
  else { from = a.from; to = a.to; }
  const last = isoDay(new Date(today.getTime() - 86_400_000));
  const out = [];
  for (const d = new Date(`${from}T00:00:00Z`); isoDay(d) <= to && isoDay(d) <= last; d.setUTCDate(d.getUTCDate() + 1)) {
    if (d.getUTCDay() !== 6) out.push(isoDay(d));
  }
  return out;
}

/** Where one day is kept, relative to the data folder: bars/usatechidxusd/m1/2025/2025-11-03.csv */
export const dayPath = (day) => `bars/${INSTRUMENT}/m1/${day.slice(0, 4)}/${day}.csv`;
export const manifestPath = () => `bars/${INSTRUMENT}/manifest.json`;

/**
 * What a response means. Only a 404 is "no data that day" (a holiday). Anything else that is not a 200 is a
 * refusal or a fault, never an empty day: the run waits and tries again, then stops so it can be resumed.
 */
export function classify(status) {
  if (status === 200) return 'data';
  if (status === 404) return 'empty';
  if (status === 429 || status >= 500 || status === 0) return 'retry';
  return 'fail';
}

/** A day's bars as CSV: t (UTC ms), open, high, low, close. Tick volume is left out on purpose. */
export function toCsv(rows) {
  const lines = ['t,o,h,l,c'];
  for (const r of rows) {
    const [t, o, h, l, c] = Array.isArray(r) ? r : [r.timestamp, r.open, r.high, r.low, r.close];
    if (![t, o, h, l, c].every(Number.isFinite)) continue;
    lines.push(`${t},${o},${h},${l},${c}`);
  }
  return lines.join('\n') + '\n';
}

/** Rows kept for a day: inside its UTC day, sorted, one per minute. */
export function keepDay(rows, day) {
  const start = Date.parse(`${day}T00:00:00Z`), end = start + 86_400_000;
  const seen = new Set();
  return rows
    .map((r) => (Array.isArray(r) ? r : [r.timestamp, r.open, r.high, r.low, r.close]))
    .filter(([t]) => t >= start && t < end && !seen.has(t) && seen.add(t))
    .sort((x, y) => x[0] - y[0]);
}

export const formatBytes = (n) => (n < 1024 ? `${n} B` : n < 1024 ** 2 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 ** 2).toFixed(2)} MB`);

export const HELP = `Fetch Dukascopy US Tech 100 one-minute bars into the journal's data folder, for Replay.

  npm run fetch-bars -- --year 2023
  npm run fetch-bars -- --week 2025-11-03 --preview
  npm run fetch-bars -- --from 2025-01-01 --to 2025-03-31

Options
  --data <dir>   The journal's data folder (default: SIGNATURE_DATA_DIR, else ./data)
  --pause <ms>   Wait between days (default ${DEFAULT_PAUSE_MS}). Dukascopy refuses fast clients.
  --preview      Also write bars/preview.html: one session drawn, with its draw time.

The data is a CFD (${LABEL}), bid prices, no spread. Days already fetched are skipped, so a stopped run
picks up where it left off. The app never downloads anything: it only reads what this script wrote.`;
