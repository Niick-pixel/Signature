'use client';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Segmented } from '@/components/ui/Segmented';
import { histDataPage, histDataYears } from '@/lib/bars/histdata';

/*
  Getting the Replay its prices, on the Replay's own page. Two things to do: download a year from HistData
  (one click on their page), then drop the file anywhere here. It is unpacked, read and checked by itself.
  Signature downloads nothing (rule 10): the button opens their page in the trader's browser.
*/

export interface BarsNow { tradingDays: number; first: string | null; last: string | null }
export interface FilesState { busy: string | null; done: string | null; errors: string[] }

const n = (x: number) => x.toLocaleString();
const card = { borderColor: 'var(--glass-stroke)', background: 'var(--glass-fill)' } as const;
const dim = { color: 'var(--text-dim)' } as const;
const faint = { color: 'var(--text-faint)' } as const;
const strong = { color: 'var(--text)', fontWeight: 600 } as const;
const LOSS = 'rgb(var(--outcome-loss))';

/** Reads price files one at a time and says in plain words what came of each. */
export function useBarsFiles(onChange: (now: BarsNow) => void) {
  const [state, setState] = useState<FilesState>({ busy: null, done: null, errors: [] });
  const running = useRef(false);
  const add = async (files: File[]) => {
    if (!files.length || running.current) return;
    running.current = true;
    let days = 0, same = 0;
    const errors: string[] = [];
    for (const [i, f] of files.entries()) {
      setState({ busy: `Reading ${f.name}${files.length > 1 ? ` (${i + 1} of ${files.length})` : ''}. A year takes a few seconds.`, done: null, errors: [] });
      try {
        const body = new FormData(); body.append('file', f);
        const r = await fetch('/api/market-bars/csv', { method: 'POST', body });
        const j = await r.json().catch(() => null);
        if (!r.ok || !j) { errors.push(j?.error ?? `${f.name} could not be read.`); continue; }
        for (const x of j.results) { if (x.ok) { days += x.copied + x.replaced; same += x.same; } else errors.push(x.error); }
        onChange(j);
      } catch { errors.push(`${f.name} could not be read.`); }
    }
    running.current = false;
    setState({ busy: null, done: days ? `${n(days)} day${days === 1 ? '' : 's'} added.` : same ? 'You already have every day in that file.' : null, errors });
  };
  return { state, add };
}

/** Files dropped anywhere on the page while this is mounted; true while something is being dragged over it. */
export function usePageDrop(onFiles: (files: File[]) => void): boolean {
  const [over, setOver] = useState(false);
  const cb = useRef(onFiles);
  useEffect(() => { cb.current = onFiles; });
  useEffect(() => {
    let depth = 0;
    const files = (e: DragEvent) => Boolean(e.dataTransfer?.types.includes('Files'));
    const enter = (e: DragEvent) => { if (!files(e)) return; depth++; setOver(true); };
    const leave = (e: DragEvent) => { if (!files(e)) return; depth = Math.max(0, depth - 1); if (!depth) setOver(false); };
    const move = (e: DragEvent) => { if (files(e)) e.preventDefault(); };
    const drop = (e: DragEvent) => { if (!files(e)) return; e.preventDefault(); depth = 0; setOver(false); cb.current([...(e.dataTransfer?.files ?? [])]); };
    window.addEventListener('dragenter', enter); window.addEventListener('dragleave', leave);
    window.addEventListener('dragover', move); window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragenter', enter); window.removeEventListener('dragleave', leave);
      window.removeEventListener('dragover', move); window.removeEventListener('drop', drop);
    };
  }, []);
  return over;
}

export function ReplaySetup({ files, over, more = false, days }: { files: ReturnType<typeof useBarsFiles>; over: boolean; more?: boolean; days: number }) {
  const [years] = useState(() => histDataYears(new Date()));
  const [year, setYear] = useState(years[0]);
  const [opened, setOpened] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const { state, add } = files;
  const lit = opened || over || state.busy != null;
  const file = `HISTDATA_COM_ASCII_NSXUSD_M1_${year}.zip`;
  return (
    <div data-replay-setup={state.busy ? 'reading' : opened ? 'opened' : 'start'}>
      <div className="grid gap-3 md:grid-cols-2">
        <Panel n={1} title={more ? 'Download another year' : 'Download a year of prices'} on={!lit}>
          <p>Free, no account. One year gives you around 240 sessions.</p>
          <div className="mt-2.5"><Segmented value={String(year)} onChange={(v) => setYear(Number(v))} options={years.slice(0, 5).map(String)} compact /></div>
          <a href={histDataPage(year)} target="_blank" rel="noreferrer" onClick={() => setOpened(true)} className="mt-3 inline-block" data-setup-page>
            <Button variant={lit ? 'ghost' : 'primary'} tabIndex={-1}>Open the {year} page</Button>
          </a>
          <p className="mt-3">On that page, click the file name:</p>
          {/* What to look for there, as it looks there. */}
          <div className="mt-1.5 rounded-[calc(10px*var(--rk))] border px-3 py-2 text-[11px] leading-relaxed" style={{ borderColor: 'var(--glass-stroke)' }} data-setup-picture>
            <span style={faint}>Download Historical Data Here:</span><br />
            <span className="break-all font-medium underline" style={{ color: 'rgb(var(--accent))' }}>{file}</span>
          </div>
        </Panel>
        <Panel n={2} title="Drop it here" on={lit}>
          <button type="button" onClick={() => input.current?.click()} disabled={state.busy != null} data-setup-drop={over ? 'over' : undefined}
            className="flex min-h-[9.5rem] w-full flex-col items-center justify-center gap-1 rounded-[calc(14px*var(--rk))] border border-dashed px-4 text-center transition-colors"
            style={{ borderColor: over ? 'rgb(var(--accent))' : 'var(--glass-stroke)', background: over ? 'rgb(var(--accent) / 0.1)' : 'transparent' }}>
            {state.busy
              ? <><span className="text-[13px] font-semibold" style={strong}>Reading…</span><span className="break-all">{state.busy}</span></>
              : <><span className="text-[13px] font-semibold" style={strong}>{over ? 'Let go anywhere' : 'Drag the file onto this page'}</span><span>or click to choose it. It&apos;s in your Downloads folder.</span></>}
          </button>
          <input ref={input} type="file" accept=".zip,.csv" multiple hidden data-setup-input onChange={(e) => { void add([...(e.target.files ?? [])]); e.target.value = ''; }} />
          <p className="mt-2">Leave it as a zip: it&apos;s opened, read and checked for you.</p>
        </Panel>
      </div>
      <div role="status" className="mt-3 text-center text-[12.5px]" data-setup-result>
        {state.done && <p style={{ color: 'var(--text)' }}>{state.done}</p>}
        {state.errors.map((e) => <p key={e} style={{ color: LOSS }}>{e}</p>)}
        {!state.busy && days > 0 && days < 11 && <p style={dim}>You have {days} trading day{days === 1 ? '' : 's'}. A session needs ten days behind it, so 11 at least: a whole year is one click.</p>}
      </div>
    </div>
  );
}

function Panel({ n: num, title, on, children }: { n: number; title: string; on: boolean; children: React.ReactNode }) {
  return (
    <section className="rounded-[calc(16px*var(--rk))] border p-4 text-left text-[12px] leading-relaxed transition-colors" data-setup-step={num} data-on={on || undefined}
      style={{ ...card, ...dim, borderColor: on ? 'rgb(var(--accent) / 0.55)' : 'var(--glass-stroke)' }}>
      <p className="mb-1.5 flex items-center gap-2 text-[14px] font-semibold" style={{ color: 'var(--text)' }}>
        <span className="grid size-5 place-items-center rounded-full border text-[11px]" style={{ borderColor: on ? 'rgb(var(--accent))' : 'var(--glass-stroke)', color: on ? 'rgb(var(--accent))' : 'var(--text-dim)' }}>{num}</span>
        {title}
      </p>
      {children}
    </section>
  );
}
