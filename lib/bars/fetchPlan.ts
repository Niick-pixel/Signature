/*
  Getting Replay bars, made easy (Settings → Replay data → Get bars). Pure: which range a preset means,
  what a range would fetch given what is already here, how long it takes, and the command or script that
  runs fetch-bars for it. Signature still downloads nothing itself (rule 10): these are words for the
  trader's own terminal, which runs their own copy of scripts/fetch-bars.mjs.

  The day rules mirror scripts/fetch-bars-lib.mjs (daysToFetch): UTC days, Saturdays skipped (the market
  is shut all day), nothing past yesterday.
*/

/** About what one day costs, measured on real fetches: the download, what is kept, and the time with the default pause. */
export const PER_DAY = { download: 16_000, stored: 75_000, seconds: 3.2 } as const;
/** The first year Dukascopy has this instrument's minutes for, roughly. */
export const FIRST_YEAR = 2012;

const pad = (n: number) => String(n).padStart(2, '0');
export const isoUtc = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const addDays = (day: string, n: number) => { const d = new Date(`${day}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return isoUtc(d); };
const YMD = /^\d{4}-\d{2}-\d{2}$/;
export const validDay = (s: unknown): s is string => typeof s === 'string' && YMD.test(s) && isoUtc(new Date(`${s}T00:00:00Z`)) === s;

export interface RangePreset { id: string; label: string; from: string; to: string }

/** The ranges offered as one click, newest first. `today` is the trader's day (YYYY-MM-DD). */
export function rangePresets(today: string, years = 4): RangePreset[] {
  const y = Number(today.slice(0, 4));
  const back = (months: number) => { const d = new Date(`${today}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - months); return isoUtc(d); };
  const out: RangePreset[] = [
    { id: 'w', label: 'Last week', from: addDays(today, -7), to: today },
    { id: 'm1', label: 'Last 30 days', from: addDays(today, -30), to: today },
    { id: 'm3', label: 'Last 3 months', from: back(3), to: today },
    { id: 'm6', label: 'Last 6 months', from: back(6), to: today },
    { id: 'ytd', label: `This year (${y})`, from: `${y}-01-01`, to: today },
  ];
  for (let k = 1; k <= years; k++) out.push({ id: `y${y - k}`, label: String(y - k), from: `${y - k}-01-01`, to: `${y - k}-12-31` });
  return out;
}

/** The days fetch-bars would ask for in a range: UTC, Saturdays skipped, never past yesterday (UTC). */
export function daysIn(from: string, to: string, now = new Date()): string[] {
  if (!validDay(from) || !validDay(to) || from > to) return [];
  const last = isoUtc(new Date(now.getTime() - 86_400_000));
  const out: string[] = [];
  for (let d = from; d <= to && d <= last; d = addDays(d, 1)) {
    if (new Date(`${d}T00:00:00Z`).getUTCDay() !== 6) out.push(d);
  }
  return out;
}

export interface FetchPlan {
  from: string; to: string;
  /** Days fetch-bars would ask Dukascopy about. */
  asked: number;
  /** Already on disk, or known to be a holiday: skipped by the script. */
  here: number;
  /** Left to fetch. */
  todo: number;
  /** The first and last day left, to narrow the command to what is missing. */
  firstTodo: string | null; lastTodo: string | null;
  download: number; stored: number; seconds: number;
}

/** What a range would do, given the days already here (files and recorded holidays). */
export function planFetch(from: string, to: string, have: ReadonlySet<string>, now = new Date(), pauseMs = 2500): FetchPlan {
  const days = daysIn(from, to, now);
  const todo = days.filter((d) => !have.has(d));
  const perDay = PER_DAY.seconds - 2.5 + pauseMs / 1000;
  return {
    from, to, asked: days.length, here: days.length - todo.length, todo: todo.length,
    firstTodo: todo[0] ?? null, lastTodo: todo.at(-1) ?? null,
    download: todo.length * PER_DAY.download, stored: todo.length * PER_DAY.stored, seconds: Math.round(todo.length * perDay),
  };
}

/** "about 12 min", "under a minute", "about 1 h 05 min". */
export function formatDuration(s: number): string {
  if (s <= 0) return 'nothing to do';
  if (s < 60) return 'under a minute';
  const m = Math.round(s / 60);
  if (m < 60) return `about ${m} min`;
  return `about ${Math.floor(m / 60)} h ${pad(m % 60)} min`;
}

export type ShellKind = 'powershell' | 'cmd' | 'sh';

/** A value inside single quotes for PowerShell (a quote is doubled) or a POSIX shell ('\''). */
export const psQuote = (s: string) => `'${s.replace(/'/g, "''")}'`;
export const shQuote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
const cmdQuote = (s: string) => `"${s.replace(/"/g, '')}"`;

/**
 * The fetch, as one line for a terminal opened in the source folder. It calls node on the script
 * directly rather than `npm run fetch-bars --`: Windows PowerShell drops the `--` when it runs npm's
 * own .ps1 shim, and the options then go to npm instead of the script.
 */
export function fetchCommand(o: { from: string; to: string; dataDir: string; shell: ShellKind }): string {
  const q = o.shell === 'powershell' ? psQuote : o.shell === 'cmd' ? cmdQuote : shQuote;
  return `node scripts/fetch-bars.mjs --from ${o.from} --to ${o.to} --data ${q(o.dataDir)}`;
}

/** A whole script a double-click (or the Open button) runs: into the source folder, the fetch, then a note on what next. */
export function fetchScript(o: { from: string; to: string; dataDir: string; source: string; shell: ShellKind }): string {
  const cmd = fetchCommand(o);
  const after = 'Done. Back in Signature: Settings > Replay data > Refresh.';
  if (o.shell === 'powershell') {
    return [
      "$Host.UI.RawUI.WindowTitle = 'Signature - fetching Replay bars'",
      `Set-Location -LiteralPath ${psQuote(o.source)}`,
      `Write-Host ${psQuote(`Fetching ${o.from} to ${o.to} into the journal. Close this window to stop; running it again picks up where it left off.`)}`,
      "Write-Host ''",
      cmd,
      "Write-Host ''",
      `Write-Host ${psQuote(after)}`,
      '',
    ].join('\r\n');
  }
  if (o.shell === 'cmd') {
    return [
      '@echo off',
      'title Signature - fetching Replay bars',
      `cd /d ${cmdQuote(o.source)}`,
      `echo Fetching ${o.from} to ${o.to} into the journal. Close this window to stop; running it again picks up where it left off.`,
      'echo.',
      cmd,
      'echo.',
      `echo ${after}`,
      'pause',
      '',
    ].join('\r\n');
  }
  return [
    '#!/bin/sh',
    `cd ${shQuote(o.source)} || exit 1`,
    `echo ${shQuote(`Fetching ${o.from} to ${o.to} into the journal. Close this window to stop; running it again picks up where it left off.`)}`,
    'echo',
    cmd,
    'echo',
    `echo ${shQuote(after)}`,
    '',
  ].join('\n');
}

/**
 * The cmd.exe arguments that open a visible PowerShell window running a script (Windows). `start` is what
 * gives the window: spawning powershell.exe straight from the app's server, which has no visible console,
 * starts it with none (Node's detached means DETACHED_PROCESS on Windows), so it ran where no one could
 * see it. Passed verbatim (windowsVerbatimArguments): /s strips only the outer quotes, and the empty
 * first quoted string after start is the window title slot, filled here.
 */
export function windowsOpenArgs(script: string): string {
  const safe = script.replace(/"/g, '');
  return `/d /s /c "start "Signature - fetching Replay bars" powershell.exe -NoExit -NoProfile -ExecutionPolicy Bypass -File "${safe}""`;
}
