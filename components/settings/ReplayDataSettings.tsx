'use client';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/Button';
import { Segmented } from '@/components/ui/Segmented';
import { Choice } from '@/components/ui/Select';
import { Help } from '@/components/ui/Help';
import { BarsChart } from '@/components/bars/BarsChart';
import { formatBytes, TIMEFRAMES, TIMEFRAME_LABEL, type Bar, type Timeframe } from '@/lib/bars/bars';
import { HISTDATA_FIRST_YEAR } from '@/lib/bars/histdata';
import { SETTINGS_TOGGLE } from '@/components/shell/Shortcuts';
import type { BarsCheck } from '@/lib/bars/check';
import { nyWallToUtc } from '@/lib/bars/bars';
import { utcToWall } from '@/lib/traderZone';

/*
  Settings → Replay data. Signature downloads nothing (rule 10): the trader downloads 1-minute bars from
  Dukascopy's own page as CSV, picks the files here, and checks them. Three numbered steps: download, bring
  them in, check. No folder to find: a file is read from wherever it was saved and split into day files in
  the journal's Replay data folder.
*/

interface Summary {
  label: string; dataDir: string; folder: string; files: number; tradingDays: number;
  first: string | null; last: string | null; years: { year: string; files: number }[];
  bytes: number; bars: number; padding: number; bad: number; holidays: number; fetchedWith: string | null;
  days: string[];
}
type SectionT = React.ComponentType<{ title: string; hint?: string; children: React.ReactNode }>;

const n = (x: number) => x.toLocaleString();
const card = { borderColor: 'var(--glass-stroke)', background: 'var(--glass-fill)' } as const;
const longDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

export function ReplayDataSettings({ Section }: { Section: SectionT }) {
  const [s, setS] = useState<Summary | null>(null);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean; folder?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  /** A day picked in the check, drawn below. */
  const [look, setLook] = useState<string | null>(null);
  const csvInput = useRef<HTMLInputElement>(null);

  /** CSVs from Dukascopy's Historical Data Export, one at a time so a year-long file doesn't wait on the next. */
  const importCsv = async (files: File[]) => {
    if (!files.length) return;
    setBusy(true); setMsg(null);
    let copied = 0, replaced = 0, same = 0, bad = 0;
    const refused: string[] = [];
    try {
      for (const [i, f] of files.entries()) {
        setMsg({ text: `Reading ${f.name}${files.length > 1 ? ` (${i + 1} of ${files.length})` : ''}…` });
        const body = new FormData(); body.append('file', f);
        const r = await fetch('/api/market-bars/csv', { method: 'POST', body });
        const j = await r.json().catch(() => null);
        if (!r.ok || !j) { refused.push(j?.error ?? `${f.name}: that did not work.`); continue; }
        const { results, ...rest } = j;
        setS(rest);
        for (const x of results) {
          if (!x.ok) { refused.push(x.error); continue; }
          copied += x.copied; replaced += x.replaced; same += x.same; bad += x.bad;
        }
      }
      const parts: string[] = [];
      if (copied) parts.push(`${n(copied)} day${copied === 1 ? '' : 's'} added`);
      if (replaced) parts.push(`${n(replaced)} partial day${replaced === 1 ? '' : 's'} completed`);
      if (same) parts.push(`${n(same)} already here`);
      if (bad) parts.push(`${n(bad)} line${bad === 1 ? '' : 's'} that weren't bars skipped`);
      const done = parts.length ? parts.join(' · ') + '.' : '';
      setMsg(refused.length ? { text: [done, ...refused].filter(Boolean).join(' '), bad: !parts.length } : { text: done || 'Nothing new in that file.' });
    } catch { setMsg({ text: 'That did not work.', bad: true }); }
    finally { setBusy(false); if (csvInput.current) csvInput.current.value = ''; }
  };

  const load = useCallback(async () => {
    const r = await fetch('/api/market-bars').catch(() => null);
    if (r?.ok) setS(await r.json());
  }, []);
  useEffect(() => { void fetch('/api/market-bars').then((r) => r.json()).then(setS).catch(() => {}); }, []);

  const importFolder = async () => {
    const picked = window.signature?.pickFolder
      ? await window.signature.pickFolder('The folder that holds the bars (another copy of this Replay data)')
      : window.prompt('Full path of the folder that holds the bars:', '');
    if (!picked) return;
    setBusy(true); setMsg(null);
    try {
      const r = await fetch('/api/market-bars', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'import', folder: picked }) });
      const j = await r.json();
      if (!r.ok) { setMsg({ folder: true, text: j.error ?? 'That did not work.', bad: true }); return; }
      const { result, ...rest } = j;
      setS(rest);
      const parts = [`${n(result.copied)} day${result.copied === 1 ? '' : 's'} copied in`];
      if (result.replaced) parts.push(`${n(result.replaced)} replaced by a newer fetch`);
      if (result.same) parts.push(`${n(result.same)} already here`);
      if (result.invalid.length) parts.push(`${result.invalid.length} skipped, not bars (${result.invalid.slice(0, 3).join(', ')}${result.invalid.length > 3 ? '…' : ''})`);
      setMsg({ folder: true, text: result.copied + result.replaced === 0 && !result.invalid.length ? `Nothing new: ${n(result.same)} day${result.same === 1 ? ' is' : 's are'} already here.` : parts.join(' · ') + '.' });
    } catch { setMsg({ folder: true, text: 'That did not work.', bad: true }); }
    finally { setBusy(false); }
  };

  return (
    <>
      <Section title="Replay data" hint="1-minute bars for the Replay, downloaded by you from Dukascopy. Signature itself never downloads anything. They are kept beside the journal but aren't part of it: not in the backups or the export, and they can always be downloaded again.">
        <div className="grid grid-cols-[1.35fr_1fr] gap-2">
        <div className="min-w-0 rounded-[calc(14px*var(--rk))] border px-3 py-2.5" style={card} data-replay-data={s ? (s.files ? 'some' : 'none') : 'loading'}>
          <p className="text-[11.5px] font-medium" style={{ color: 'var(--text)' }}>{s?.label ?? 'Loading…'}</p>
          <p className="mt-0.5 text-[11px]" style={{ color: 'var(--text-faint)' }}>No volume · no spread · close to NQ, not the same contract</p>
          {s && s.files > 0 && (
            // Two lines, however many years are in: the days in each year are on hover.
            <div className="mt-2 space-y-1 text-[11.5px] tabular-nums" style={{ color: 'var(--text-dim)' }} data-replay-summary>
              <p className="truncate" title={s.years.map((y) => `${y.year}: ${n(y.files)} days`).join('\n')}>
                <b style={{ color: 'var(--text)' }}>{n(s.tradingDays)}</b> trading day{s.tradingDays === 1 ? '' : 's'} to replay · {s.first} → {s.last} · {n(s.bars)} bars
              </p>
              <p className="truncate" title={[`${n(s.padding)} bars of padding left out`, `${n(s.files)} day files, ${formatBytes(s.bytes)}`, `${n(s.holidays)} holidays with no data`, `${n(s.bad)} lines that weren't bars, skipped`].join('\n')}>
                {s.bad > 0 && <span style={{ color: 'rgb(var(--outcome-loss))' }}>{n(s.bad)} lines that weren&apos;t bars · </span>}
                <span data-replay-padding>{n(s.padding)} bars of padding left out</span> · {n(s.files)} day file{s.files === 1 ? '' : 's'}, {formatBytes(s.bytes)}
                {s.holidays > 0 && ` · ${n(s.holidays)} holiday${s.holidays === 1 ? '' : 's'}`}
              </p>
            </div>
          )}
          {s && s.files === 0 && (
            <p className="mt-2 text-[11.5px] leading-relaxed" style={{ color: 'var(--text-dim)' }}>
              No bars yet. Follow the three steps below. One month is enough to open the Replay.
            </p>
          )}
          <div className="mt-2 flex flex-wrap gap-1.5">
            <Button onClick={() => void importFolder()} disabled={busy} data-replay-import title="Copies in day files from another copy of this folder (from another computer, say). For Dukascopy CSVs use step 2 below.">{busy ? 'Importing…' : 'Import a folder…'}</Button>
            <Button onClick={() => void load()} title="Read the folder again">Refresh</Button>
            {s && s.tradingDays > 10 && <Link href="/replay" onClick={() => window.dispatchEvent(new Event(SETTINGS_TOGGLE))} data-replay-open><Button tabIndex={-1} title="Blind sessions on these bars">Open the Replay</Button></Link>}
          </div>
          {msg?.folder && <p className="mt-1.5 text-[11px]" role="status" style={{ color: msg.bad ? 'rgb(var(--outcome-loss))' : 'var(--text)' }} data-replay-msg>{msg.text}</p>}
          {s && <p className="mt-1.5 truncate text-[10.5px]" title={s.folder} style={{ color: 'var(--text-faint)' }}>Kept in {s.folder}{s.fetchedWith ? ` · fetched with ${s.fetchedWith}` : ''}</p>}
        </div>
          <div className="rounded-[calc(14px*var(--rk))] border px-3 py-2.5 text-[11.5px] leading-relaxed" style={{ ...card, color: 'var(--text-dim)', borderColor: 'rgb(var(--accent) / 0.45)' }} data-replay-quick>
            <p className="text-[12.5px] font-semibold" style={{ color: 'var(--text)' }}>The quick way: a whole year in one file</p>
            <p className="mt-0.5">The Replay tab walks you through it: one click on HistData.com, then drop the zip on the page. Same prices as below, from {HISTDATA_FIRST_YEAR} on.</p>
            <p className="mt-2"><Link href="/replay" onClick={() => window.dispatchEvent(new Event(SETTINGS_TOGGLE))}><Button variant="primary" tabIndex={-1}>Go to the Replay tab</Button></Link></p>
          </div>
        </div>
      </Section>
      <Section title="File by file, from Dukascopy" hint="For years before the quick way starts, or a day it is missing. Download from Dukascopy in your browser, choose the files here, then check them. There is no folder to copy anything into: choose the files wherever they were saved.">
        <div className={`grid gap-2 ${s?.files ? 'grid-cols-3' : 'grid-cols-[1.35fr_1fr] [&>:first-child]:row-span-2'}`} data-replay-howto>
          <Step n={1} title="Download the CSV from Dukascopy">
            <p>{s?.last ? 'One year per file is comfortable;' : 'Start with one month to try it. After that, one year per file is comfortable;'} their limit is three.{s?.last ? <> Yours end on <b style={strong}>{longDay(s.last)}</b>: start the next file there.</> : null}</p>
            <p className="mt-2"><a href={EXPORT_PAGE} target="_blank" rel="noreferrer" data-replay-page><Button variant="primary" tabIndex={-1}>Open the download page</Button></a></p>
            <details open={!s?.files} className="mt-2" data-replay-pick-list>
            <summary className="cursor-pointer" style={{ color: 'var(--text)' }}>What to pick on that page</summary>
            <dl className="mt-1.5 grid grid-cols-[minmax(6.5rem,auto)_1fr] gap-x-3 gap-y-1" data-replay-picks>
              {PICKS.map(([k, v, why]) => (
                <Fragment key={k}>
                  <dt style={{ color: 'var(--text-faint)' }}>{k}</dt>
                  <dd><b style={strong}>{v}</b>{why ? <span style={{ color: 'var(--text-faint)' }}> · {why}</span> : null}</dd>
                </Fragment>
              ))}
            </dl>
            <p className="mt-2">Press <b style={strong}>Download</b>, wait for the bar to fill, then <b style={strong}>Save as .csv</b>.</p>
            </details>
            <details className="mt-1.5">
              <summary className="cursor-pointer" style={{ color: 'var(--text)' }}>If that page won&apos;t load or gives an error</summary>
              <p className="mt-1">Wait a few minutes and ask for a shorter range: Dukascopy slows down anyone who asks for a lot at once. Or use <a href={EXPORT_PAGE_NEW} target="_blank" rel="noreferrer" className="underline" style={{ color: 'var(--text)' }}>their newer page</a>: search USATECH, press Export, then 1 Minute, BID, timezone UTC. It gives one day per file, so download the days you need and choose them all together in step 2.</p>
            </details>
          </Step>
          <Step n={2} title="Bring the files in">
            <p>They are usually in your Downloads folder. Choose one or several (hold Ctrl or Shift). Nothing here is overwritten, so choosing a file twice does no harm.</p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Button variant="primary" onClick={() => csvInput.current?.click()} disabled={busy} data-replay-csv title="Reads the CSVs and splits them into day files. Days already here are kept.">{busy ? 'Importing…' : 'Choose the CSV files…'}</Button>
              <input ref={csvInput} type="file" accept=".zip,.csv,text/csv" multiple hidden data-replay-csv-input onChange={(e) => void importCsv([...(e.target.files ?? [])])} />
            </div>
            {msg && !msg.folder && <p className="mt-1.5" role="status" style={{ color: msg.bad ? 'rgb(var(--outcome-loss))' : 'var(--text)' }} data-replay-msg>{msg.text}</p>}
          </Step>
          <Step n={3} title="Check them">
            {s && s.files > 0
              ? <CheckBars key={`${s.files}-${s.bytes}`} days={s.days} onLook={setLook} />
              : <p>Once files are in, this says which market days are missing or stop short, and gives you one candle to compare with TradingView.</p>}
          </Step>
        </div>
      </Section>
      {s && s.days.length > 0 && <LookAtADay key={look ?? 'latest'} days={s.days} start={look} label={s.label} Section={Section} />}
    </>
  );
}

const strong = { color: 'var(--text)', fontWeight: 600 } as const;
/** Dukascopy's export page that gives years per file, and the newer one that gives a day (both read in Dec 2026). */
const EXPORT_PAGE = 'https://freeserv.dukascopy.com/2.0/?path=historical_data_feed/index&width=100%25&height=600';
const EXPORT_PAGE_NEW = 'https://www.dukascopy.com/swiss/english/fx-market-tools/historical-data/';
/** What to pick there, in the order the page shows it. */
const PICKS: [string, string, string?][] = [
  ['Instrument', 'USATECH.IDX/USD', 'under Indices (CFD) → America, or type USATECH'],
  ['Candlestick', '1 Minute', 'it opens on Tick: change it'],
  ['Offer side', 'BID'],
  ['Date · To date', 'your range', 'up to yesterday, from late 2013'],
  ['Filter flats', 'leave it', 'closed hours are left out here anyway'],
  ['Day start time', 'UTC', 'so the first and last day are whole'],
  ['Local / GMT', 'GMT'],
];

function Step({ n: num, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-[calc(14px*var(--rk))] border px-3 py-2.5 text-[11.5px] leading-relaxed" style={{ ...card, color: 'var(--text-dim)' }} data-replay-step={num}>
      <p className="mb-1 text-[12.5px] font-semibold" style={{ color: 'var(--text)' }}>{num} · {title}</p>
      {children}
    </div>
  );
}

const shortDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const runs = (list: BarsCheck['missing']) => list.map((m) => (m.from === m.to ? shortDay(m.from) : `${shortDay(m.from)} to ${shortDay(m.to)} (${n(m.days)} days)`));

/** Step 3: is every market day here and whole. It reports; it never holds the Replay back. */
function CheckBars({ days, onLook }: { days: string[]; onLook: (day: string) => void }) {
  const [c, setC] = useState<BarsCheck | null>(null);
  useEffect(() => {
    let gone = false;
    void fetch('/api/market-bars?check=1').then((r) => (r.ok ? r.json() : null)).then((j) => { if (j && !gone) setC(j); }).catch(() => {});
    return () => { gone = true; };
  }, []);
  if (!c) return <p>Checking…</p>;
  const playable = new Set(days);
  const gaps = c.missing.reduce((a, m) => a + m.days, 0);
  const clean = gaps === 0 && c.short.length === 0;
  const lines = runs(c.missing);
  return (
    <div data-replay-check={clean ? 'whole' : 'gaps'}>
      <p>
        <b style={strong}>{clean ? 'Nothing missing.' : `${n(gaps + c.short.length)} day${gaps + c.short.length === 1 ? '' : 's'} to look at.`}</b>{' '}
        {n(c.whole)} of {n(c.expected)} market days are here and whole{c.holidays.length ? `; ${n(c.holidays.length)} holiday${c.holidays.length === 1 ? '' : 's'} not counted` : ''}.
      </p>
      {lines.length > 0 && <p className="mt-1" title={lines.join('\n')} data-replay-missing>Missing: {lines.slice(0, lines.length > 2 ? 1 : 2).join(', ')}{lines.length > 2 ? `, and ${n(lines.length - 1)} more gaps` : ''}. Download those, then step 2.</p>}
      {c.short.length > 0 && (
        <div className="mt-1 flex flex-wrap items-center gap-1.5" data-replay-short>
          <span title="Usually the first or last day of a file. A file that covers the whole day fills it in.">Short:</span>
          {c.short.slice(0, 1).map((d) => (
            <button key={d.day} type="button" data-liquid="" disabled={!playable.has(d.day)} onClick={() => onLook(d.day)} title={`${n(d.bars)} bars, usually about ${n(d.usual)}`}
              className="ui-btn ui-raw tabular-nums disabled:opacity-60" data-variant="tone" data-size="small" style={{ borderColor: 'var(--glass-stroke)', color: 'var(--text)' }}>{longDay(d.day)}</button>
          ))}
          {c.short.length > 1 && <span title={c.short.slice(1).map((d) => longDay(d.day)).join('\n')}>and {n(c.short.length - 1)} more</span>}
        </div>
      )}
    </div>
  );
}

/** One trading day on any timeframe: to check the bars, the padding and the 4H candles look right. */
function LookAtADay({ days, start, label, Section }: { days: string[]; start: string | null; label: string; Section: SectionT }) {
  const first = start && days.includes(start) ? start : days.at(-1)!;
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (start) box.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [start]);
  const years = useMemo(() => [...new Set(days.map((d) => d.slice(0, 4)))], [days]);
  const [year, setYear] = useState(first.slice(0, 4));
  const inYear = useMemo(() => days.filter((d) => d.startsWith(year)), [days, year]);
  const [day, setDay] = useState(first);
  const [tf, setTf] = useState<Timeframe>('5m');
  const [data, setData] = useState<{ tf: Timeframe; day: string; bars: Bar[]; padding: number; missing: string[]; open: Bar | null } | null>(null);

  useEffect(() => {
    let gone = false;
    void fetch(`/api/market-bars?day=${day}&tf=${tf}`).then((r) => r.json()).then((j) => { if (!gone) setData(j); }).catch(() => {});
    return () => { gone = true; };
  }, [day, tf]);

  return (
    <Section title="Look at a day" hint="A trading day as the futures count it — 18:00 New York the evening before to 17:00 — on any timeframe. 4H candles start at 18:00 New York. Times are on your clock.">
      <div ref={box} className="flex flex-wrap items-center gap-2" data-replay-look>
        {years.length > 1 && (
          <Choice value={year} onChange={(e) => { const y = e.target.value; setYear(y); setDay(days.filter((d) => d.startsWith(y)).at(-1)!); }} aria-label="Year" data-replay-year>
            {years.map((y) => <option key={y} value={y}>{y}</option>)}
          </Choice>
        )}
        <Choice value={day} onChange={(e) => setDay(e.target.value)} aria-label="Trading day" data-replay-day>
          {inYear.slice().reverse().map((d) => <option key={d} value={d}>{longDay(d)}</option>)}
        </Choice>
        <Segmented value={tf} onChange={setTf} options={TIMEFRAMES} labelFor={(v) => TIMEFRAME_LABEL[v]} />
      {data && (
          <p className="min-w-0 flex-1 text-right text-[11px] tabular-nums" style={{ color: 'var(--text-faint)' }} data-replay-day-info>
            {n(data.bars.length)} {TIMEFRAME_LABEL[data.tf]} candle{data.bars.length === 1 ? '' : 's'} · {n(data.padding)} padding bars left out · times on your clock · no spread
            {data.missing.length > 0 && ` · missing ${data.missing.join(', ')}`}
          </p>
        )}
      </div>
      <div className="mt-2 grid grid-cols-[2.1fr_1fr] gap-2">
      <div className="rounded-[calc(14px*var(--rk))] border p-1.5" style={card}>
        {data && data.bars.length > 0
          ? <BarsChart bars={data.bars} tf={data.tf} label={label} height={186} />
          : <p className="p-6 text-center text-[11.5px]" style={{ color: 'var(--text-faint)' }}>{data ? 'No bars in this trading day.' : 'Loading…'}</p>}
      </div>
      <div>
      {data?.open && <CompareCandle day={data.day} bar={data.open} />}
      {data && data.bars.length > 0 && !data.open && <p className="mt-1.5 text-[11px]" style={{ color: 'var(--text-faint)' }} data-replay-nobell>No candle at 09:30 New York on this day: pick another one to compare with TradingView.</p>}
      </div>
      </div>
    </Section>
  );
}

/** The 09:30 New York 5-minute candle, to hold against the same one on TradingView: the clock and the prices in one look. */
function CompareCandle({ day, bar }: { day: string; bar: Bar }) {
  const here = utcToWall(nyWallToUtc(day, 9.5)).toISOString().slice(11, 16);
  const cells: [string, number][] = [['Open', bar.o], ['High', bar.h], ['Low', bar.l], ['Close', bar.c]];
  return (
    <div className="rounded-[calc(14px*var(--rk))] border px-3 py-2.5 text-[11.5px] leading-relaxed" style={{ ...card, color: 'var(--text-dim)' }} data-replay-compare>
      <p className="flex items-center gap-1.5"><b style={strong}>Compare with TradingView</b>
        <Help side="left">Open a NAS100 CFD there (OANDA:NAS100USD, say), 5 minutes, and go to this date and time. The candle should have the same shape, within a few points: another broker, so not to the tick. NQ futures can sit much further away and still be right. A different shape means the clock is off: download again with GMT.</Help></p>
      <p>{longDay(day)}, 09:30 New York{here !== '09:30' ? ` (${here} on your clock)` : ''}, on 5 minutes:</p>
      <div className="mt-1.5 grid grid-cols-2 gap-x-2 gap-y-1 tabular-nums">
        {cells.map(([k, v]) => <span key={k}><span className="block text-[10.5px]" style={{ color: 'var(--text-faint)' }}>{k}</span><b style={strong}>{v.toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 2 })}</b></span>)}
      </div>
      <p className="mt-1.5">The same shape within a few points: your bars are right.</p>
    </div>
  );
}
