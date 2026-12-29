import 'server-only';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from '../lib/paths';
import {
  aggregate, BARS_INSTRUMENT, BARS_LABEL, dayOfFile, dropPadding, filesForTradingDay, nyWallToUtc, parseDayCsv,
  tradingDayRange, tradingDaysFrom, within, type Bar, type Timeframe,
} from '../lib/bars/bars';
import { checkBars, type BarsCheck } from '../lib/bars/check';
import { dayFileCsv, parseDukascopyExport, type ExportParse } from '../lib/bars/dukascopyCsv';
import { checkHistDataName, isHistData, parseHistData } from '../lib/bars/histdata';
import { readZip } from '../lib/unzip';

/*
  Replay data on disk: data/bars/usatechidxusd/m1/YYYY/YYYY-MM-DD.csv, one UTC day per file, as an import
  or `npm run fetch-bars` wrote them — a bar in them is never changed (an import only adds minutes a day
  lacks), so a better padding filter only means reading them again. They are market data, not the journal: not in journal.db, the daily backups or the
  export, and they can always be downloaded again.

  Signature itself downloads nothing (rule 10). Settings → Replay data shows what is here and copies in a
  folder the script wrote somewhere else.
*/

const ROOT = () => path.join(/* turbopackIgnore: true */ DATA_DIR, 'bars', BARS_INSTRUMENT);
const M1 = () => path.join(ROOT(), 'm1');
const MANIFEST = () => path.join(ROOT(), 'manifest.json');
/** What each file holds, keyed by size and time, so the summary doesn't read every file every time. */
const INDEX = () => path.join(ROOT(), 'index.json');

interface FileInfo { day: string; file: string; size: number; mtime: number }
interface IndexEntry { size: number; mtime: number; bars: number; padding: number; bad: number }
interface Manifest { instrument?: string; label?: string; fetchedWith?: string; days?: Record<string, unknown>; empty?: string[]; [k: string]: unknown }

export interface BarsSummary {
  label: string;
  /** The journal folder: give it to fetch-bars as --data and the bars land here directly. */
  dataDir: string;
  folder: string;
  /** UTC day files on disk. */
  files: number;
  /** Weekdays with a full 18:00-to-17:00 New York window: what the Replay can play. */
  tradingDays: number;
  first: string | null;
  last: string | null;
  years: { year: string; files: number }[];
  bytes: number;
  bars: number;
  /** Closed-market padding left out when the bars are read. */
  padding: number;
  /** Lines that weren't a bar, skipped. */
  bad: number;
  /** Days the fetch found empty (holidays). */
  holidays: number;
  fetchedWith: string | null;
}

function readJson<T>(file: string): T | null {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) as T; } catch { return null; }
}
function writeAtomic(file: string, data: string | Buffer) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, file);
}

/** The day files under an m1 folder (YYYY/YYYY-MM-DD.csv). */
function listFiles(m1: string): FileInfo[] {
  if (!fs.existsSync(m1)) return [];
  const out: FileInfo[] = [];
  for (const y of fs.readdirSync(m1, { withFileTypes: true })) {
    if (!y.isDirectory() || !/^\d{4}$/.test(y.name)) continue;
    const dir = path.join(m1, y.name);
    for (const name of fs.readdirSync(dir)) {
      const day = dayOfFile(name);
      if (!day || !day.startsWith(y.name)) continue;
      const file = path.join(dir, name);
      const st = fs.statSync(file);
      if (st.isFile()) out.push({ day, file, size: st.size, mtime: Math.round(st.mtimeMs) });
    }
  }
  return out.sort((a, b) => a.day.localeCompare(b.day));
}

/** The day files with what each holds, counted once and remembered until a file changes. */
function countedFiles(): { files: FileInfo[]; counts: Record<string, IndexEntry> } {
  const files = listFiles(M1());
  const index = readJson<{ v: number; files: Record<string, IndexEntry> }>(INDEX());
  const known = index?.v === 1 ? index.files : {};
  const next: Record<string, IndexEntry> = {};
  let changed = false;
  for (const f of files) {
    const k = known[f.day];
    if (k && k.size === f.size && k.mtime === f.mtime) { next[f.day] = k; continue; }
    const parsed = parseDayCsv(fs.readFileSync(f.file, 'utf8'));
    const kept = dropPadding(parsed.bars);
    next[f.day] = { size: f.size, mtime: f.mtime, bars: kept.bars.length, padding: kept.dropped, bad: parsed.bad };
    changed = true;
  }
  if (changed || Object.keys(known).length !== files.length) {
    try { writeAtomic(INDEX(), JSON.stringify({ v: 1, files: next })); } catch { /* a summary still works without its cache */ }
  }
  return { files, counts: next };
}

/** What is in the Replay data folder. */
export function barsSummary(): BarsSummary {
  const { files, counts: next } = countedFiles();
  const manifest = readJson<Manifest>(MANIFEST());
  const years = new Map<string, number>();
  for (const f of files) years.set(f.day.slice(0, 4), (years.get(f.day.slice(0, 4)) ?? 0) + 1);
  const sum = (k: 'bars' | 'padding' | 'bad') => Object.values(next).reduce((s, e) => s + e[k], 0);
  return {
    label: BARS_LABEL,
    dataDir: DATA_DIR,
    folder: ROOT(),
    files: files.length,
    tradingDays: tradingDaysFrom(files.map((f) => f.day)).length,
    first: files[0]?.day ?? null,
    last: files.at(-1)?.day ?? null,
    years: [...years].map(([year, n]) => ({ year, files: n })),
    bytes: files.reduce((s, f) => s + f.size, 0),
    bars: sum('bars'),
    padding: sum('padding'),
    bad: sum('bad'),
    holidays: Array.isArray(manifest?.empty) ? manifest.empty.length : 0,
    fetchedWith: typeof manifest?.fetchedWith === 'string' ? manifest.fetchedWith : null,
  };
}

/** Is it all there: market days missing between the first and the last, and days that stop short (lib/bars/check). */
export function barsCheck(): BarsCheck {
  const { files, counts } = countedFiles();
  return checkBars(files.map((f) => ({ day: f.day, bars: counts[f.day].bars })));
}

/** Trading days the Replay data can play, oldest first. */
export function barsTradingDays(): string[] {
  return tradingDaysFrom(listFiles(M1()).map((f) => f.day));
}

/** Where a folder the user chose keeps its day files: the --data folder, its bars folder, the instrument folder or m1 itself. */
function findSource(folder: string): { m1: string; manifest: string | null } | null {
  const tries = [
    path.join(folder, 'bars', BARS_INSTRUMENT), path.join(folder, BARS_INSTRUMENT), folder,
  ];
  for (const inst of tries) {
    const m1 = path.join(inst, 'm1');
    if (fs.existsSync(m1) && fs.statSync(m1).isDirectory()) {
      return { m1, manifest: fs.existsSync(path.join(inst, 'manifest.json')) ? path.join(inst, 'manifest.json') : null };
    }
  }
  const base = path.basename(folder);
  if (base === 'm1') return { m1: folder, manifest: fs.existsSync(path.join(folder, '..', 'manifest.json')) ? path.join(folder, '..', 'manifest.json') : null };
  return null;
}

export type ImportResult =
  | { ok: true; copied: number; replaced: number; same: number; invalid: string[]; holidays: number }
  | { ok: false; error: string };

/**
 * Copies the day files a fetch wrote into another folder into the Replay data folder. A file already here
 * with the same size is left; a different one is replaced (a later fetch of that day). A file that isn't
 * bars is listed and skipped. The holidays the fetch found come along in the manifest.
 */
export function importBars(folder: string): ImportResult {
  if (typeof folder !== 'string' || !folder.trim()) return { ok: false, error: 'Choose a folder.' };
  const abs = path.resolve(/* turbopackIgnore: true */ folder.trim());
  if (!fs.existsSync(abs) || !fs.statSync(abs).isDirectory()) return { ok: false, error: 'That folder does not exist.' };
  const src = findSource(abs);
  if (!src) return { ok: false, error: `No bars there. Choose the folder you gave fetch-bars as --data (it holds bars/${BARS_INSTRUMENT}/m1).` };
  const same = (a: string, b: string) => { try { return fs.realpathSync(a) === fs.realpathSync(b); } catch { return false; } };
  if (fs.existsSync(M1()) && same(src.m1, M1())) return { ok: false, error: 'That is the Replay data folder itself: these bars are already here.' };

  let copied = 0, replaced = 0, unchanged = 0;
  const invalid: string[] = [];
  const days: Record<string, unknown> = {};
  for (const f of listFiles(src.m1)) {
    const dest = path.join(M1(), f.day.slice(0, 4), `${f.day}.csv`);
    const exists = fs.existsSync(dest);
    if (exists && fs.statSync(dest).size === f.size) { unchanged++; days[f.day] = { bars: null, bytes: f.size }; continue; }
    const buf = fs.readFileSync(f.file);
    const parsed = parseDayCsv(buf.toString('utf8'));
    if (!parsed.ok || parsed.bars.length === 0) { invalid.push(f.day); continue; }
    writeAtomic(dest, buf);
    days[f.day] = { bars: parsed.bars.length, bytes: f.size };
    if (exists) replaced++; else copied++;
  }

  const theirs = src.manifest ? readJson<Manifest>(src.manifest) : null;
  const ours = readJson<Manifest>(MANIFEST()) ?? {
    instrument: BARS_INSTRUMENT, label: BARS_LABEL, priceType: 'bid', spread: 'none', timeframe: 'm1', timezone: 'UTC', days: {}, empty: [],
  };
  const holidays = (Array.isArray(theirs?.empty) ? theirs.empty : []).filter((d): d is string => typeof d === 'string');
  const merged: Manifest = {
    ...ours,
    fetchedWith: ours.fetchedWith ?? theirs?.fetchedWith,
    days: { ...days, ...(ours.days ?? {}), ...(theirs?.days ?? {}) },
    empty: [...new Set([...(Array.isArray(ours.empty) ? ours.empty : []), ...holidays])].sort(),
  };
  if (copied + replaced + unchanged + holidays.length > 0) writeAtomic(MANIFEST(), JSON.stringify(merged, null, 2));
  return { ok: true, copied, replaced, same: unchanged, invalid, holidays: holidays.length };
}

/** A trading day's bars on a timeframe, padding left out: 18:00 New York the evening before to 17:00. */
export function readTradingDay(day: string, tf: Timeframe): { bars: Bar[]; padding: number; missing: string[]; open: Bar | null } {
  const { from, to } = tradingDayRange(day);
  const all: Bar[] = [];
  const missing: string[] = [];
  for (const d of filesForTradingDay(day)) {
    const file = path.join(M1(), d.slice(0, 4), `${d}.csv`);
    if (!fs.existsSync(file)) { missing.push(d); continue; }
    all.push(...parseDayCsv(fs.readFileSync(file, 'utf8')).bars);
  }
  const inDay = within(all.sort((a, b) => a.t - b.t), from, to);
  const kept = dropPadding(inDay);
  // The 09:30 New York 5-minute candle, to hold against the same candle on another chart.
  const bell = nyWallToUtc(day, 9.5);
  const open = aggregate(within(kept.bars, bell, bell + 5 * 60_000), '5m')[0] ?? null;
  return { bars: aggregate(kept.bars, tf), padding: kept.dropped, missing, open };
}

const rolled = ((globalThis as { __rolledDays?: Map<string, { key: string; bars: Bar[] }> }).__rolledDays ??= new Map<string, { key: string; bars: Bar[] }>());
/** A trading day in 5-minute bars, kept in memory until one of its files changes. */
export function rolledDay(day: string): Bar[] {
  const key = filesForTradingDay(day).map((d) => { try { const s = fs.statSync(path.join(M1(), d.slice(0, 4), `${d}.csv`)); return `${s.size}:${s.mtimeMs}`; } catch { return '-'; } }).join();
  const had = rolled.get(day);
  if (had?.key === key) return had.bars;
  const { bars } = readTradingDay(day, '5m');
  rolled.set(day, { key, bars });
  return bars;
}

export type CsvImportResult =
  | { ok: true; copied: number; replaced: number; same: number; days: number; bars: number; bad: number; padding: number; first: string | null; last: string | null }
  | { ok: false; error: string };

/**
 * A CSV the trader downloaded from Dukascopy's Historical Data Export, split into the same UTC day files
 * fetch-bars writes (lib/bars/dukascopyCsv). A day already here keeps every bar it has and gains the minutes
 * only the export holds: two exports that meet part-way through a day make one whole day. Nothing is deleted.
 */
export function importExportCsv(text: string, name = ''): CsvImportResult {
  return storeDays(parseDukascopyExport(text, name), 'Dukascopy Historical Data Export', 'Dukascopy Historical Data Export (CSV)');
}

/**
 * Any file the trader downloaded: a zip as it came (HistData's; nothing to unpack), or a CSV from either
 * source. Which source it is comes from the rows, not the name.
 */
export function importBarsFile(buf: Buffer, name = ''): CsvImportResult {
  if (buf.length > 3 && buf[0] === 0x50 && buf[1] === 0x4b) {
    const wrong = checkHistDataName(name);
    if (wrong) return { ok: false, error: wrong };
    let files: Map<string, Buffer>;
    try { files = readZip(buf); } catch { return { ok: false, error: `${name || 'That zip'} is damaged or didn't finish downloading. Download it again.` }; }
    const csvs = [...files].filter(([n]) => /\.csv$/i.test(n));
    if (!csvs.length) return { ok: false, error: `${name || 'That zip'} has no CSV inside.` };
    let sum: Extract<CsvImportResult, { ok: true }> | null = null;
    for (const [n, body] of csvs) {
      const r = importBarsFile(body, n);
      if (!r.ok) return r;
      sum = !sum ? r : {
        ok: true, copied: sum.copied + r.copied, replaced: sum.replaced + r.replaced, same: sum.same + r.same, days: sum.days + r.days, bars: sum.bars + r.bars,
        bad: sum.bad + r.bad, padding: sum.padding + r.padding, first: [sum.first, r.first].sort()[0], last: [sum.last, r.last].sort()[1],
      };
    }
    return sum!;
  }
  const text = buf.toString('utf8');
  const wrong = checkHistDataName(name);
  if (wrong) return { ok: false, error: wrong };
  return isHistData(text) ? storeDays(parseHistData(text, name), 'HistData NSX/USD', 'HistData (NSX/USD, 1-minute)') : importExportCsv(text, name);
}

function storeDays(parsed: ExportParse, source: string, fetchedWith: string): CsvImportResult {
  if (!parsed.ok) return parsed;
  let copied = 0, replaced = 0, same = 0;
  const days: Record<string, unknown> = {};
  for (const { day, bars: theirs } of parsed.days) {
    const dest = path.join(M1(), day.slice(0, 4), `${day}.csv`);
    const exists = fs.existsSync(dest);
    const here = exists ? parseDayCsv(fs.readFileSync(dest, 'utf8')).bars : [];
    const bars = [...new Map([...theirs, ...here].map((b) => [b.t, b])).values()].sort((a, b) => a.t - b.t);
    if (exists && bars.length === here.length) { same++; continue; }
    const csv = dayFileCsv(bars);
    writeAtomic(dest, csv);
    days[day] = { bars: bars.length, bytes: Buffer.byteLength(csv), source };
    if (exists) replaced++; else copied++;
  }
  if (copied + replaced > 0) {
    const ours = readJson<Manifest>(MANIFEST()) ?? {
      instrument: BARS_INSTRUMENT, label: BARS_LABEL, priceType: 'bid', spread: 'none', timeframe: 'm1', timezone: 'UTC', days: {}, empty: [],
    };
    writeAtomic(MANIFEST(), JSON.stringify({
      ...ours,
      fetchedWith: ours.fetchedWith ?? fetchedWith,
      days: { ...(ours.days ?? {}), ...days },
    }, null, 2));
  }
  const { bars, bad, padding, first, last } = parsed;
  return { ok: true, copied, replaced, same, days: parsed.days.length, bars, bad, padding, first, last };
}
