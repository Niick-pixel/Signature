'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/Button';
import { Segmented } from '@/components/ui/Segmented';
import { Choice } from '@/components/ui/Select';
import { BarsChart } from '@/components/bars/BarsChart';
import { formatBytes, TIMEFRAMES, TIMEFRAME_LABEL, type Bar, type Timeframe } from '@/lib/bars/bars';
import { SETTINGS_TOGGLE } from '@/components/shell/Shortcuts';
import { GetBars } from '@/components/settings/GetBars';

/*
  Settings → Replay data. Signature downloads nothing (rule 10): the trader runs `npm run fetch-bars`,
  and this shows what is in the journal's Replay data folder, copies in a folder the script wrote
  somewhere else, and draws any trading day on any timeframe to check the bars look right.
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
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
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
      ? await window.signature.pickFolder('The folder you gave fetch-bars as --data')
      : window.prompt('Full path of the folder you gave fetch-bars as --data:', '');
    if (!picked) return;
    setBusy(true); setMsg(null);
    try {
      const r = await fetch('/api/market-bars', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'import', folder: picked }) });
      const j = await r.json();
      if (!r.ok) { setMsg({ text: j.error ?? 'That did not work.', bad: true }); return; }
      const { result, ...rest } = j;
      setS(rest);
      const parts = [`${n(result.copied)} day${result.copied === 1 ? '' : 's'} copied in`];
      if (result.replaced) parts.push(`${n(result.replaced)} replaced by a newer fetch`);
      if (result.same) parts.push(`${n(result.same)} already here`);
      if (result.invalid.length) parts.push(`${result.invalid.length} skipped, not bars (${result.invalid.slice(0, 3).join(', ')}${result.invalid.length > 3 ? '…' : ''})`);
      setMsg({ text: result.copied + result.replaced === 0 && !result.invalid.length ? `Nothing new: ${n(result.same)} day${result.same === 1 ? ' is' : 's are'} already here.` : parts.join(' · ') + '.' });
    } catch { setMsg({ text: 'That did not work.', bad: true }); }
    finally { setBusy(false); }
  };

  return (
    <>
      <Section title="Replay data" hint="1-minute bars for the Replay, fetched by you with npm run fetch-bars from the source folder. Signature itself never downloads anything. They are kept beside the journal but aren't part of it: not in the backups or the export, and they can always be fetched again.">
        <div className="rounded-[calc(12px*var(--rk))] border px-3 py-2.5" style={card} data-replay-data={s ? (s.files ? 'some' : 'none') : 'loading'}>
          <p className="text-[11.5px] font-medium" style={{ color: 'var(--text)' }}>{s?.label ?? 'Loading…'}</p>
          <p className="mt-0.5 text-[11px]" style={{ color: 'var(--text-faint)' }}>No volume · no spread · close to NQ, not the same contract</p>
          {s && s.files > 0 && (
            <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-[11.5px] tabular-nums" style={{ color: 'var(--text-dim)' }} data-replay-summary>
              <span><b style={{ color: 'var(--text)' }}>{n(s.tradingDays)}</b> trading day{s.tradingDays === 1 ? '' : 's'} to replay</span>
              <span>{s.first} → {s.last}</span>
              <span>{n(s.bars)} bars</span>
              <span data-replay-padding>{n(s.padding)} bars of padding left out</span>
              <span>{n(s.files)} day file{s.files === 1 ? '' : 's'} · {formatBytes(s.bytes)}</span>
              <span>{s.holidays ? `${n(s.holidays)} holiday${s.holidays === 1 ? '' : 's'} (no data)` : 'No holidays recorded'}</span>
              {s.bad > 0 && <span style={{ color: 'rgb(var(--outcome-loss))' }}>{n(s.bad)} lines that weren&apos;t bars, skipped</span>}
            </div>
          )}
          {s && s.years.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {s.years.map((y) => (
                <span key={y.year} className="rounded-full border px-2 py-0.5 text-[10.5px] tabular-nums" style={{ borderColor: 'var(--glass-stroke)', color: 'var(--text-dim)' }}>{y.year} · {n(y.files)} days</span>
              ))}
            </div>
          )}
          {s && s.files === 0 && (
            <p className="mt-2 text-[11.5px] leading-relaxed" style={{ color: 'var(--text-dim)' }}>
              No bars yet. Pick a range under Get bars below and fetch it straight into this journal, or import a folder an earlier fetch wrote somewhere else.
            </p>
          )}
          <div className="mt-2 flex flex-wrap gap-1.5">
            <Button onClick={() => void importFolder()} disabled={busy} data-replay-import title="Copies in the bars fetch-bars wrote to another folder. Days already here are left as they are.">{busy ? 'Importing…' : 'Import a folder…'}</Button>
            <Button onClick={() => csvInput.current?.click()} disabled={busy} data-replay-csv title="CSVs you downloaded from Dukascopy's Historical Data Export: split into day files. Days already here are kept.">Import Dukascopy CSV…</Button>
            <input ref={csvInput} type="file" accept=".csv,text/csv" multiple hidden data-replay-csv-input onChange={(e) => void importCsv([...(e.target.files ?? [])])} />
            <Button onClick={() => void load()} title="Read the folder again, after a fetch straight into it">Refresh</Button>
            {s && s.tradingDays > 10 && <Link href="/replay" onClick={() => window.dispatchEvent(new Event(SETTINGS_TOGGLE))} data-replay-open><Button tabIndex={-1} title="Blind sessions on these bars">Open the Replay</Button></Link>}
          </div>
          {msg && <p className="mt-1.5 text-[11px]" style={{ color: msg.bad ? 'rgb(var(--outcome-loss))' : 'var(--text-faint)' }} data-replay-msg>{msg.text}</p>}
          <ExportHowTo />
          {s && <p className="mt-1.5 break-all text-[10.5px]" style={{ color: 'var(--text-faint)' }}>Kept in {s.folder}{s.fetchedWith ? ` · fetched with ${s.fetchedWith}` : ''}</p>}
        </div>
      </Section>
      {s && <GetBars dataDir={s.dataDir} onRefresh={load} Section={Section} />}
      {s && s.days.length > 0 && <LookAtADay days={s.days} label={s.label} Section={Section} />}
    </>
  );
}

/** How to get the CSV from Dukascopy's own page, when their download address refuses fetch-bars. */
function ExportHowTo() {
  return (
    <details className="mt-2 text-[11.5px] leading-relaxed" style={{ color: 'var(--text-dim)' }} data-replay-howto>
      <summary className="cursor-pointer" style={{ color: 'var(--text)' }}>Getting the CSV from Dukascopy</summary>
      <ol className="mt-1 list-decimal space-y-0.5 pl-5">
        <li>In your browser, open Dukascopy&apos;s Historical Data Export page (dukascopy.com, under Trading tools). Downloading asks for a free Dukascopy account.</li>
        <li>Instrument: <b>USA 100 Technical Index</b> (USATECH.IDX/USD), under CFD → Indices.</li>
        <li>Timeframe <b>1 minute</b>, price <b>Bid</b>, time zone <b>GMT</b> (local time works too if it carries its offset).</li>
        <li>Pick a date range (a month to a year per file), then download as <b>CSV</b>.</li>
        <li>Here, Import Dukascopy CSV… and choose one or more files. Weekends and closed hours are left out; days already here are kept.</li>
      </ol>
    </details>
  );
}

/** One trading day on any timeframe: to check the bars, the padding and the 4H candles look right. */
function LookAtADay({ days, label, Section }: { days: string[]; label: string; Section: SectionT }) {
  const years = useMemo(() => [...new Set(days.map((d) => d.slice(0, 4)))], [days]);
  const [year, setYear] = useState(years.at(-1)!);
  const inYear = useMemo(() => days.filter((d) => d.startsWith(year)), [days, year]);
  const [day, setDay] = useState(days.at(-1)!);
  const [tf, setTf] = useState<Timeframe>('5m');
  const [data, setData] = useState<{ tf: Timeframe; day: string; bars: Bar[]; padding: number; missing: string[] } | null>(null);

  useEffect(() => {
    let gone = false;
    void fetch(`/api/market-bars?day=${day}&tf=${tf}`).then((r) => r.json()).then((j) => { if (!gone) setData(j); }).catch(() => {});
    return () => { gone = true; };
  }, [day, tf]);

  return (
    <Section title="Look at a day" hint="A trading day as the futures count it — 18:00 New York the evening before to 17:00 — on any timeframe. 4H candles start at 18:00 New York. Times are on your clock.">
      <div className="flex flex-wrap items-center gap-2" data-replay-look>
        {years.length > 1 && (
          <Choice value={year} onChange={(e) => { const y = e.target.value; setYear(y); setDay(days.filter((d) => d.startsWith(y)).at(-1)!); }} aria-label="Year" data-replay-year>
            {years.map((y) => <option key={y} value={y}>{y}</option>)}
          </Choice>
        )}
        <Choice value={day} onChange={(e) => setDay(e.target.value)} aria-label="Trading day" data-replay-day>
          {inYear.slice().reverse().map((d) => <option key={d} value={d}>{longDay(d)}</option>)}
        </Choice>
        <Segmented value={tf} onChange={setTf} options={TIMEFRAMES} labelFor={(v) => TIMEFRAME_LABEL[v]} compact />
      </div>
      <div className="mt-2 rounded-[calc(12px*var(--rk))] border p-1.5" style={card}>
        {data && data.bars.length > 0
          ? <BarsChart bars={data.bars} tf={data.tf} label={label} />
          : <p className="p-6 text-center text-[11.5px]" style={{ color: 'var(--text-faint)' }}>{data ? 'No bars in this trading day.' : 'Loading…'}</p>}
      </div>
      {data && (
        <p className="mt-1.5 text-[11px] tabular-nums" style={{ color: 'var(--text-faint)' }} data-replay-day-info>
          {n(data.bars.length)} {TIMEFRAME_LABEL[data.tf]} candle{data.bars.length === 1 ? '' : 's'} · {n(data.padding)} padding bars left out · times on your clock · no spread
          {data.missing.length > 0 && ` · missing ${data.missing.join(', ')}`}
        </p>
      )}
    </Section>
  );
}
