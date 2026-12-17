'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { localDay } from '@/lib/day';
import { formatBytes } from '@/lib/bars/bars';
import { fetchCommand, fetchScript, formatDuration, rangePresets, validDay, type FetchPlan, type ShellKind } from '@/lib/bars/fetchPlan';

/*
  Settings → Replay data → Get bars. Pick a range in one click, see what it would fetch (what is already
  here is skipped), then open your own terminal on it. Signature downloads nothing itself (rule 10): the
  button opens a visible PowerShell (Terminal on a Mac) running your copy of scripts/fetch-bars.mjs, which
  you watch and can close. Copy command and Save as script do the same by hand.
*/

interface Source { folder: string; ok: boolean; problem: string | null }
interface State { plan: FetchPlan | null; source: Source | null; dataDir: string; platform: string; shell: ShellKind; canOpen: boolean }
type SectionT = React.ComponentType<{ title: string; hint?: string; children: React.ReactNode }>;

const n = (x: number) => x.toLocaleString();
const card = { borderColor: 'var(--glass-stroke)', background: 'var(--glass-fill)' } as const;
const PICK_KEY = 'signature.getBars.range';

export function GetBars({ dataDir, onRefresh, Section }: { dataDir: string; onRefresh: () => Promise<void> | void; Section: SectionT }) {
  const today = localDay();
  const presets = useMemo(() => rangePresets(today), [today]);
  const [preset, setPreset] = useState<string>(() => {
    let saved: string | null = null;
    try { saved = window.localStorage.getItem(PICK_KEY); } catch { /* a convenience */ }
    return presets.some((p) => p.id === saved) ? saved! : `y${Number(today.slice(0, 4)) - 1}`;
  });
  const chosen = presets.find((p) => p.id === preset) ?? null;
  const [from, setFrom] = useState(chosen?.from ?? presets[1].from);
  const [to, setTo] = useState(chosen?.to ?? presets[1].to);
  const [st, setSt] = useState<State | null>(null);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [copied, setCopied] = useState(false);
  const [running, setRunning] = useState(false);

  const pick = (id: string) => {
    const p = presets.find((x) => x.id === id);
    setPreset(id);
    if (p) { setFrom(p.from); setTo(p.to); }
    try { window.localStorage.setItem(PICK_KEY, id); } catch { /* a convenience */ }
  };

  const read = useCallback(() => fetch(`/api/market-bars/fetch?from=${from}&to=${to}`)
    .then((r) => (r.ok ? r.json() as Promise<State> : null)).catch(() => null), [from, to]);
  useEffect(() => { let gone = false; void read().then((j) => { if (j && !gone) setSt(j); }); return () => { gone = true; }; }, [read]);

  // After the terminal opens, look again every 20 s so the counts move while it runs, until nothing is left.
  useEffect(() => {
    if (!running) return;
    const t = window.setInterval(() => {
      void onRefresh();
      void read().then((j) => {
        if (!j) return;
        setSt(j);
        if (j.plan && j.plan.todo === 0) { setRunning(false); setMsg({ text: 'Every day in this range is here now.' }); }
      });
    }, 20_000);
    const stop = window.setTimeout(() => setRunning(false), 3 * 3600_000);
    return () => { window.clearInterval(t); window.clearTimeout(stop); };
  }, [running, read, onRefresh]);

  const shell: ShellKind = st?.shell ?? 'powershell';
  const win = st ? st.platform === 'win32' : true;
  const mac = st?.platform === 'darwin';
  const src = st?.source;
  const plan = st?.plan;
  const ok = validDay(from) && validDay(to) && from <= to;
  const line = fetchCommand({ from, to, dataDir: st?.dataDir ?? dataDir, shell });
  const full = src?.ok ? (shell === 'powershell' ? `Set-Location '${src.folder.replace(/'/g, "''")}'; ${line}` : `cd '${src.folder.replace(/'/g, `'\\''`)}' && ${line}`) : line;

  const chooseSource = async () => {
    const picked = window.signature?.pickFolder
      ? await window.signature.pickFolder('The Signature source folder (with package.json and scripts)')
      : window.prompt('Full path of the Signature source folder (the one with package.json):', src?.folder ?? '');
    if (!picked) return;
    const r = await fetch('/api/market-bars/fetch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'source', folder: picked }) }).catch(() => null);
    const j = await r?.json().catch(() => null);
    if (j?.source) setSt((s) => (s ? { ...s, source: j.source } : s));
    setMsg(j?.source?.ok ? { text: 'Source folder remembered.' } : { text: j?.source?.problem ?? j?.error ?? 'That did not work.', bad: true });
  };

  const open = async () => {
    setMsg(null);
    const r = await fetch('/api/market-bars/fetch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'open', from, to }) }).catch(() => null);
    const j = await r?.json().catch(() => null);
    if (!r?.ok) { setMsg({ text: j?.error ?? 'That did not work.', bad: true }); return; }
    setRunning(true);
    setMsg({ text: `${mac ? 'Terminal' : 'PowerShell'} is open and fetching. Keep it open; the counts here update as days land. Closing it stops the fetch, and running it again picks up where it left off.` });
  };

  const copy = async () => {
    try { await navigator.clipboard.writeText(full); setCopied(true); window.setTimeout(() => setCopied(false), 1600); } catch { /* it is on screen */ }
  };

  const save = () => {
    if (!src?.ok) return;
    const kind: ShellKind = win ? 'cmd' : 'sh';
    const text = fetchScript({ from, to, dataDir: st?.dataDir ?? dataDir, source: src.folder, shell: kind });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    a.download = `fetch-bars-${from}-to-${to}.${win ? 'cmd' : mac ? 'command' : 'sh'}`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  const term = mac ? 'Terminal' : 'PowerShell';
  const canOpen = !!st?.canOpen && !!src?.ok && ok && (plan?.todo ?? 0) > 0;

  return (
    <Section title="Get bars" hint={`Pick what to fetch, then let ${term} run it: your own copy of fetch-bars, in a window you can watch and close. Signature itself never downloads anything. Days already here are skipped, so any range can be run again.`}>
      <div className="rounded-[calc(12px*var(--rk))] border px-3 py-2.5" style={card} data-get-bars>
        <p className="text-[11px] font-semibold uppercase tracking-[0.08em]" style={{ color: 'var(--text-faint)' }}>1 · What to fetch</p>
        <div className="mt-1.5 flex flex-wrap gap-1.5" role="radiogroup" aria-label="Range">
          {presets.map((p) => {
            const on = preset === p.id;
            return (
              <button key={p.id} type="button" role="radio" aria-checked={on} data-liquid="" data-lg-sel={on ? '' : undefined} data-bars-preset={p.id}
                onClick={() => pick(p.id)}
                className="rounded-full border px-2.5 py-1 text-[11.5px] font-medium transition-colors"
                style={{ borderColor: on ? 'var(--accent)' : 'var(--glass-stroke)', color: on ? 'var(--text)' : 'var(--text-dim)', background: on ? 'color-mix(in srgb, var(--accent) 16%, transparent)' : 'transparent' }}>
                {p.label}
              </button>
            );
          })}
          <button type="button" role="radio" aria-checked={preset === 'custom'} data-liquid="" data-lg-sel={preset === 'custom' ? '' : undefined} data-bars-preset="custom"
            onClick={() => setPreset('custom')}
            className="rounded-full border px-2.5 py-1 text-[11.5px] font-medium"
            style={{ borderColor: preset === 'custom' ? 'var(--accent)' : 'var(--glass-stroke)', color: preset === 'custom' ? 'var(--text)' : 'var(--text-dim)', background: preset === 'custom' ? 'color-mix(in srgb, var(--accent) 16%, transparent)' : 'transparent' }}>
            Custom…
          </button>
        </div>
        {preset === 'custom' && (
          <div className="mt-2 flex flex-wrap items-center gap-2 text-[11.5px]" style={{ color: 'var(--text-dim)' }}>
            <label className="flex items-center gap-1.5">From <input type="date" value={from} max={today} min="2012-01-01" onChange={(e) => { const v = e.target.value; setFrom(v); if (validDay(v) && v > to) setTo(today); }} data-bars-from className="rounded-[calc(8px*var(--rk))] border bg-transparent px-2 py-1 tabular-nums" style={{ borderColor: 'var(--glass-stroke)', color: 'var(--text)' }} /></label>
            <label className="flex items-center gap-1.5">to <input type="date" value={to} max={today} onChange={(e) => { const v = e.target.value; setTo(v); if (validDay(v) && v < from) setFrom(v); }} data-bars-to className="rounded-[calc(8px*var(--rk))] border bg-transparent px-2 py-1 tabular-nums" style={{ borderColor: 'var(--glass-stroke)', color: 'var(--text)' }} /></label>
          </div>
        )}

        <div className="mt-2 rounded-[calc(10px*var(--rk))] px-2.5 py-2 text-[11.5px] tabular-nums" style={{ background: 'color-mix(in srgb, var(--bg) 35%, transparent)', color: 'var(--text-dim)' }} data-bars-plan={plan ? (plan.todo ? 'todo' : 'done') : 'none'}>
          {!ok ? 'Pick a range: from before to.' : !plan ? 'Working it out…' : plan.asked === 0 ? 'No market days in this range yet.' : (
            <>
              <span><b style={{ color: 'var(--text)' }}>{from} → {to}</b> · {n(plan.asked)} market day{plan.asked === 1 ? '' : 's'}</span>
              <span className="block">
                {plan.here > 0 && <>{n(plan.here)} already here · </>}
                {plan.todo === 0
                  ? <b style={{ color: 'var(--text)' }}>all here already, nothing to fetch</b>
                  : <><b style={{ color: 'var(--text)' }}>{n(plan.todo)} to fetch</b> · about {formatBytes(plan.download)} down, {formatBytes(plan.stored)} kept · {formatDuration(plan.seconds)}</>}
              </span>
            </>
          )}
        </div>

        <p className="mt-3 text-[11px] font-semibold uppercase tracking-[0.08em]" style={{ color: 'var(--text-faint)' }}>2 · Where fetch-bars lives</p>
        <div className="mt-1 flex flex-wrap items-center gap-2 text-[11.5px]" data-bars-source={src ? (src.ok ? 'ok' : 'bad') : 'none'}>
          <span className="min-w-0 flex-1 break-all" style={{ color: src?.ok ? 'var(--text-dim)' : src ? 'rgb(var(--outcome-loss))' : 'var(--text-dim)' }}>
            {src?.ok ? <>✓ {src.folder}</> : src ? src.problem : 'The Signature source folder: the copy with package.json, where you ran npm install. The installed app cannot run the fetch on its own.'}
          </span>
          <Button onClick={() => void chooseSource()} data-bars-choose-source>{src ? 'Change…' : 'Choose the folder…'}</Button>
        </div>

        <p className="mt-3 text-[11px] font-semibold uppercase tracking-[0.08em]" style={{ color: 'var(--text-faint)' }}>3 · Run it</p>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {st?.canOpen !== false && (
            <Button variant="primary" onClick={() => void open()} disabled={!canOpen} data-bars-open
              title={!src?.ok ? 'Choose the source folder first' : plan?.todo === 0 ? 'Every day in this range is here already' : `Opens ${term} in the source folder, running the fetch for this range`}>
              {running ? `Open ${term} again` : `Open ${term} and fetch`}
            </Button>
          )}
          <Button onClick={() => void copy()} disabled={!ok} title={`Copies the command, ready to paste into ${term}`} data-bars-copy>{copied ? 'Copied' : 'Copy command'}</Button>
          <Button onClick={save} disabled={!ok || !src?.ok} title={win ? 'A .cmd file: double-click it to run the fetch' : 'A script file: double-click it to run the fetch'} data-bars-save>Save as {win ? '.cmd' : 'script'}</Button>
          {running && <Button onClick={() => { void read().then((j) => { if (j) setSt(j); }); void onRefresh(); }} data-bars-refresh>Refresh now</Button>}
        </div>
        <p className="mt-2 break-all rounded-[calc(10px*var(--rk))] p-2 font-mono text-[10.5px]" style={{ background: 'var(--glass-fill)', border: '1px solid var(--glass-stroke)', color: 'var(--text-dim)' }} data-replay-command>{full}</p>
        {msg && <p className="mt-1.5 text-[11px]" style={{ color: msg.bad ? 'rgb(var(--outcome-loss))' : 'var(--text-faint)' }} data-bars-msg>{msg.text}</p>}
        <p className="mt-1.5 text-[10.5px] leading-relaxed" style={{ color: 'var(--text-faint)' }}>
          Dukascopy turns away clients that ask too fast, so the script goes one day every few seconds and waits out any refusal. A stopped run loses nothing: each day is saved as it lands.
        </p>
      </div>
    </Section>
  );
}
