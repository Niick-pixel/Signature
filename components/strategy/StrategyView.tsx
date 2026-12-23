'use client';

/**
 * One strategy: its sections in order, an outline beside them. Two ways to see it: Read (only what is written) and
 * Edit (every question). It saves as you type; a chart pasted anywhere goes to the part you are in.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import { Button } from '@/components/ui/Button';
import { Segmented } from '@/components/ui/Segmented';
import { Overlay } from '@/components/ui/Overlay';
import { useConfirm } from '@/components/ui/Confirm';
import { InTitleBar, MergedHeader } from '@/components/shell/TitleSlot';
import { RubricEditor, type EditorTarget } from '@/components/rubric/RubricEditor';
import { navigate } from '@/lib/nav';
import { localDay } from '@/lib/day';
import { hexToRgb } from '@/lib/preferences';
import { press, spring } from '@/lib/motion';
import {
  SAMPLES, STATUSES, STATUS_LABEL, STATUS_MEANS, filled, newItemId, placedSections, rubricFromSteps, strategyText,
  type ExampleKind, type SectionKey, type StrategyDoc, type StrategyShot, type StrategyStatus,
} from '@/lib/strategy';
import type { StrategyPage } from '@/db/strategies';
import { StrategyResults } from './StrategyResults';
import { StrategyCustomize } from './StrategyCustomize';
import { StrategyRubricPart } from './StrategyRubricPart';

const faint = { color: 'var(--text-faint)' } as const;
const dim = { color: 'var(--text-dim)' } as const;
const tight = '!px-3.5 !py-1.5 !text-[12px]';
const IMAGES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif'];
type Save = 'saved' | 'saving' | 'failed';
type Words = Partial<{ name: string; summary: string; doc: StrategyDoc }>;

/** Words saved as they are typed: one request at a time, the newest words last, and the rest on the way out. */
function useAutosave(id: string): { state: Save; queue: (w: Words) => void; flush: () => Promise<boolean> } {
  const [state, setState] = useState<Save>('saved');
  const waiting = useRef<Words | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const running = useRef<Promise<boolean> | null>(null);
  /** Sends what is waiting, and what is typed meanwhile, until nothing is left or a save fails. */
  const flush = useCallback((): Promise<boolean> => {
    window.clearTimeout(timer.current);
    if (running.current) return running.current;
    if (!waiting.current) return Promise.resolve(true);
    const send = async () => {
      while (waiting.current) {
        const body: Words = waiting.current;
        waiting.current = null;
        const ok = await fetch(`/api/strategies/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.ok).catch(() => false);
        // Not saved: kept, under anything typed since.
        if (!ok) { waiting.current = { ...body, ...waiting.current ?? {} }; setState('failed'); return false; }
      }
      setState('saved');
      return true;
    };
    running.current = send().finally(() => { running.current = null; });
    return running.current;
  }, [id]);
  const queue = useCallback((w: Words) => {
    waiting.current = { ...waiting.current ?? {}, ...w };
    setState('saving');
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void flush(), 600);
  }, [flush]);
  useEffect(() => {
    const hide = () => { if (document.visibilityState === 'hidden') void flush(); };
    const leave = (e: BeforeUnloadEvent) => { if (waiting.current || running.current) { void flush(); e.preventDefault(); } };
    document.addEventListener('visibilitychange', hide); window.addEventListener('beforeunload', leave);
    return () => { document.removeEventListener('visibilitychange', hide); window.removeEventListener('beforeunload', leave); void flush(); };
  }, [flush]);
  return { state, queue, flush };
}

/* ───────────────────────── small parts ───────────────────────── */

const BOX = 'w-full resize-none rounded-[calc(14px*var(--rk))] border bg-transparent px-3.5 py-2.5 text-[13px] leading-relaxed outline-none transition-[border-color] [field-sizing:content] placeholder:text-[color:var(--text-faint)] focus:border-[rgb(var(--accent)/0.6)]';
const boxStyle = { borderColor: 'var(--glass-stroke)', background: 'var(--panel)' } as const;

/** A question and its answer. Read: the answer alone, or nothing. */
function Text({ label, value, onChange, edit, ask, rows = 2, line = false, max = 8000 }: {
  label?: string; value: string; onChange: (v: string) => void; edit: boolean; ask?: string; rows?: number; line?: boolean; max?: number;
}) {
  if (!edit) {
    if (!value.trim()) return null;
    return (
      <div>{label && <div className="mb-1 text-[11px] font-medium" style={faint}>{label}</div>}
        <p className="whitespace-pre-wrap text-[13.5px] leading-relaxed [overflow-wrap:anywhere]">{value.trim()}</p></div>
    );
  }
  return (
    <label className="block">{label && <span className="mb-1.5 block text-[11px] font-medium" style={faint}>{label}</span>}
      {line ? <input value={value} maxLength={max} onChange={(e) => onChange(e.target.value)} placeholder={ask} aria-label={label ?? ask} className={BOX} style={boxStyle} />
        : <textarea value={value} maxLength={max} rows={rows} onChange={(e) => onChange(e.target.value)} placeholder={ask} aria-label={label ?? ask} className={BOX} style={boxStyle} />}
    </label>
  );
}

function RowTools({ i, count, onMove, onRemove, what }: { i: number; count: number; onMove?: (by: number) => void; onRemove: () => void; what: string }) {
  const b = 'grid size-7 place-items-center rounded-full text-[11px] disabled:opacity-30';
  return (
    <span className="flex shrink-0 gap-1" style={dim}>
      {onMove && <><button type="button" className={b} style={{ background: 'var(--glass-fill-strong)' }} disabled={i === 0} onClick={() => onMove(-1)} aria-label={`Move ${what} ${i + 1} up`}>↑</button>
        <button type="button" className={b} style={{ background: 'var(--glass-fill-strong)' }} disabled={i === count - 1} onClick={() => onMove(1)} aria-label={`Move ${what} ${i + 1} down`}>↓</button></>}
      <button type="button" className={b} style={{ background: 'var(--glass-fill-strong)' }} onClick={onRemove} aria-label={`Remove ${what} ${i + 1}`}>✕</button>
    </span>
  );
}
function Add({ onClick, children, data }: { onClick: () => void; children: React.ReactNode; data: string }) {
  return <button type="button" onClick={onClick} data-add={data} className="w-full rounded-[calc(14px*var(--rk))] border border-dashed px-3.5 py-2.5 text-left text-[12.5px] font-medium" style={{ borderColor: 'rgb(var(--accent) / 0.45)', color: 'rgb(var(--accent))' }}>+ {children}</button>;
}

interface ShotActions { add: (place: string, files: File[], kind?: ExampleKind) => void; patch: (id: string, p: { caption?: string; kind?: ExampleKind | null }) => void; remove: (s: StrategyShot) => void; open: (s: StrategyShot) => void; busy: string | null }
/** The charts of one part of the page, and where the next one goes. */
function Shots({ place, shots, edit, a, examples = false }: { place: string; shots: StrategyShot[]; edit: boolean; a: ShotActions; examples?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const mine = shots.filter((s) => s.place === place);
  if (!edit && !mine.length) return null;
  return (
    <div data-shots={place} className={`grid gap-3 ${examples ? 'sm:grid-cols-2 xl:grid-cols-3' : 'sm:grid-cols-2'}`}>
      {mine.map((s) => (
        <figure key={s.id} className="group overflow-hidden rounded-[calc(16px*var(--rk))] border" style={{ borderColor: s.kind === 'failed' ? 'rgb(var(--outcome-loss) / 0.4)' : 'var(--glass-stroke)', background: 'var(--glass-fill)' }} data-shot={s.id}>
          <div className="relative">
            <button type="button" onClick={() => a.open(s)} className="block w-full" aria-label="Open the chart full size"><img src={`/api/screenshots/${s.path}?w=720`} alt={s.caption || 'Chart'} loading="lazy" className="aspect-[16/9] w-full object-cover" /></button>
            {s.kind && !edit && <span className="absolute left-2 top-2 rounded-full px-2.5 py-0.5 text-[11px] font-medium" style={{ background: 'var(--bg-raised)', color: s.kind === 'failed' ? 'rgb(var(--outcome-loss))' : 'var(--text)' }}>{s.kind === 'failed' ? 'Failed' : 'Textbook'}</span>}
            {edit && <button type="button" onClick={() => a.remove(s)} aria-label="Remove the chart" className="absolute right-2 top-2 grid size-6 place-items-center rounded-full text-[12px]" style={{ background: 'var(--bg-raised)', border: '1px solid var(--glass-stroke)', ...dim }}>×</button>}
          </div>
          {edit ? (
            <div className="space-y-2 p-2.5">
              {examples && <Segmented<string> compact value={s.kind} onChange={(kind) => a.patch(s.id, { kind: kind as ExampleKind })} options={['textbook', 'failed']} labelFor={(k) => (k === 'failed' ? 'Failed' : 'Textbook')} />}
              <input defaultValue={s.caption} maxLength={300} placeholder="What it shows" aria-label="Caption" onBlur={(e) => { if (e.target.value !== s.caption) a.patch(s.id, { caption: e.target.value }); }} className="w-full bg-transparent px-1 text-[12px] outline-none placeholder:text-[color:var(--text-faint)]" />
            </div>
          ) : s.caption && <figcaption className="px-3 py-2 text-[12px] leading-snug" style={dim}>{s.caption}</figcaption>}
        </figure>
      ))}
      {edit && (
        <button type="button" onClick={() => input.current?.click()} data-drop={place} disabled={a.busy === place}
          onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); a.add(place, Array.from(e.dataTransfer.files)); }}
          className={`grid place-items-center rounded-[calc(16px*var(--rk))] border border-dashed px-4 text-center text-[12px] transition-colors ${mine.length ? 'min-h-[8rem]' : 'min-h-[4.5rem] sm:col-span-full'}`}
          style={{ borderColor: over ? 'rgb(var(--accent))' : 'var(--glass-stroke)', background: over ? 'rgb(var(--accent) / 0.06)' : 'var(--glass-fill)', ...faint }}>
          <span>{a.busy === place ? 'Adding…' : <><b className="font-medium" style={dim}>Add a chart</b><br />Paste it while you are here, drop it, or click.</>}</span>
        </button>
      )}
      <input ref={input} type="file" accept={IMAGES.join(',')} multiple className="hidden" onChange={(e) => { const f = Array.from(e.target.files ?? []); e.target.value = ''; a.add(place, f); }} />
    </div>
  );
}

/* ───────────────────────── the page ───────────────────────── */

export function StrategyView({ initial, startEditing }: { initial: StrategyPage; startEditing: boolean }) {
  const router = useRouter();
  const confirm = useConfirm();
  const id = initial.strategy.id;
  const [page, setPage] = useState(initial);
  const [name, setName] = useState(initial.strategy.name);
  const [summary, setSummary] = useState(initial.strategy.summary);
  const [doc, setDoc] = useState<StrategyDoc>(initial.strategy.doc);
  const [edit, setEdit] = useState(startEditing);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [big, setBig] = useState<StrategyShot | null>(null);
  const [bigShown, setBigShown] = useState<StrategyShot | null>(null);
  const [rubricDraft, setRubricDraft] = useState<EditorTarget | null>(null);
  const [current, setCurrent] = useState<string>('idea');
  const [customizing, setCustomizing] = useState(false);
  const { state, queue, flush } = useAutosave(id);
  const { strategy: s, shots, rubric } = page;
  const base = `/api/strategies/${id}`;

  // Reading `doc` from the last render is enough: every change is one event, one render.
  const change = (p: Partial<StrategyDoc>) => { const next = { ...doc, ...p }; setDoc(next); queue({ doc: next }); };
  type ListKey = 'indicators' | 'steps' | 'mistakes' | 'notes';
  const setItem = <K extends ListKey>(k: K, i: number, p: Partial<StrategyDoc[K][number]>) => change({ [k]: doc[k].map((x, j) => (j === i ? { ...x, ...p } : x)) } as Partial<StrategyDoc>);
  const moveItem = (k: ListKey, i: number, by: number) => { const l = [...doc[k]] as unknown[]; [l[i], l[i + by]] = [l[i + by], l[i]]; change({ [k]: l } as Partial<StrategyDoc>); };
  const removeItem = async (k: ListKey, i: number, what: string, words: string[]) => {
    const item = doc[k][i]; const charts = shots.filter((x) => x.place.endsWith(`:${item.id}`));
    if ((words.some((w) => w.trim()) || charts.length) && !await confirm({ title: `Remove this ${what}?`, body: charts.length ? `Its ${charts.length === 1 ? 'chart goes' : `${charts.length} charts go`} with it.` : 'What you wrote in it goes.', action: 'Remove' })) return;
    change({ [k]: doc[k].filter((x) => x.id !== item.id) } as Partial<StrategyDoc>);
    for (const c of charts) await fetch(`${base}/shots?shot=${c.id}`, { method: 'DELETE' }).catch(() => null);
    if (charts.length) setPage((p) => ({ ...p, shots: p.shots.filter((x) => !charts.some((c) => c.id === x.id)) }));
  };

  const call = useCallback(async <T,>(url: string, method: string, body?: unknown): Promise<T | null> => {
    setError(null);
    const r = await fetch(url, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) }).catch(() => null);
    const j = await r?.json().catch(() => null);
    if (!r?.ok) { setError(j?.error ?? 'Not saved. Try again.'); return null; }
    return j as T;
  }, []);
  const reload = useCallback(async () => { const p = await call<StrategyPage>(base, 'GET'); if (p) setPage(p); }, [base, call]);
  // Back from New trade (it opens over this page): what was logged there is here.
  const here = usePathname() === `/strategy/${id}`;
  const wasHere = useRef(true);
  useEffect(() => { if (here && !wasHere.current) void reload(); wasHere.current = here; }, [here, reload]);
  const setStatus = async (status: StrategyStatus) => { if (await call(base, 'PATCH', { status })) setPage((p) => ({ ...p, strategy: { ...p.strategy, status } })); };
  const setRubric = async (rubric_id: string | null) => { if (await call(base, 'PATCH', { rubric_id })) await reload(); };

  /* Charts. */
  const addShots = useCallback(async (place: string, files: File[]) => {
    const good = files.filter((f) => IMAGES.includes(f.type));
    if (files.length && !good.length) { setError('That file is not an image Signature can read.'); return; }
    if (!good.length) return;
    setError(null); setBusy(place);
    for (const f of good) {
      const form = new FormData(); form.append('screenshot', f); form.append('place', place);
      const r = await fetch(`${base}/shots`, { method: 'POST', body: form }).catch(() => null);
      const j = await r?.json().catch(() => null) as (StrategyShot & { error?: string }) | null;
      if (!r?.ok || !j) { setError(j?.error ?? 'Could not add the chart.'); break; }
      setPage((p) => ({ ...p, shots: [...p.shots, j] }));
    }
    setBusy(null);
  }, [base]);
  const actions: ShotActions = {
    busy, add: (p, f) => void addShots(p, f), open: (x) => { setBigShown(x); setBig(x); },
    patch: async (shot, p) => { const x = await call<StrategyShot>(`${base}/shots`, 'PATCH', { id: shot, ...p }); if (x) setPage((q) => ({ ...q, shots: q.shots.map((y) => (y.id === shot ? x : y)) })); },
    remove: async (x) => {
      if (!await confirm({ title: 'Remove this chart?', body: 'It leaves this page. If a trade also uses it, the trade keeps it.', action: 'Remove' })) return;
      if (await call(`${base}/shots?shot=${x.id}`, 'DELETE')) setPage((p) => ({ ...p, shots: p.shots.filter((y) => y.id !== x.id) }));
    },
  };
  // A pasted image goes where you are: the part under the pointer, else the one you are typing in, else Examples.
  useEffect(() => {
    if (!edit) return;
    let hovered: string | null = null;
    const placeOf = (el: Element | null) => el?.closest<HTMLElement>('[data-place]')?.dataset.place ?? null;
    const move = (e: PointerEvent) => { hovered = placeOf(e.target as Element | null); };
    const paste = (e: ClipboardEvent) => {
      const files = Array.from(e.clipboardData?.items ?? []).filter((i) => i.kind === 'file' && IMAGES.includes(i.type)).map((i) => i.getAsFile()).filter((f): f is File => f != null);
      if (!files.length || document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      e.preventDefault();
      void addShots(placeOf(document.activeElement) ?? hovered ?? 'example', files);
    };
    document.addEventListener('pointermove', move, { passive: true }); document.addEventListener('paste', paste);
    return () => { document.removeEventListener('pointermove', move); document.removeEventListener('paste', paste); };
  }, [edit, addShots]);

  const isFilled = filled(doc, shots, rubric != null);
  const sections = placedSections(doc).filter((x) => !x.hidden);
  const visible = sections.filter((x) => edit || isFilled[x.key] || (x.key === 'test' && (page.trades.length > 0 || !!(doc.test.how + doc.test.expect).trim())));
  const empty = sections.filter((x) => !isFilled[x.key] && !x.optional);
  // The outline follows the scroll.
  const seen = visible.map((x) => x.key).join();
  useEffect(() => {
    const root = document.querySelector('[data-strategy-scroll]');
    if (!root) return;
    const on = () => {
      const top = root.getBoundingClientRect().top + 140;
      const els = [...root.querySelectorAll<HTMLElement>('[data-section]')];
      const atEnd = root.scrollTop + root.clientHeight >= root.scrollHeight - 4 && root.scrollTop > 0;
      const at = atEnd ? els[els.length - 1] : els.filter((el) => el.getBoundingClientRect().top <= top).pop() ?? els[0];
      if (at) setCurrent(at.dataset.section!);
    };
    on();
    root.addEventListener('scroll', on, { passive: true });
    return () => root.removeEventListener('scroll', on);
  }, [seen]);
  const go = (k: string) => document.querySelector(`[data-section="${k}"]`)?.scrollIntoView({ block: 'start', behavior: document.documentElement.dataset.reduceMotion === 'true' ? 'auto' : 'smooth' });

  const copy = async () => {
    try { await navigator.clipboard.writeText(strategyText({ name, summary, status: s.status, doc }, rubric?.name ?? null)); setCopied(true); window.setTimeout(() => setCopied(false), 1600); }
    catch { setError('The clipboard is not available here.'); }
  };
  const remove = async () => {
    if (!await confirm({ title: `Delete ${name || 'this strategy'}?`, body: 'The page and its charts are deleted for good. Its trades and its rubric stay in the journal.', action: 'Delete strategy' })) return;
    await flush();
    if (await call(base, 'DELETE')) { router.refresh(); navigate('/strategy'); }
  };
  const back = async () => { if (await flush()) { router.refresh(); navigate('/strategy'); } };
  const duplicate = async () => {
    if (!await flush()) return;
    const made = await call<{ id: string }>('/api/strategies', 'POST', { from: id });
    if (made) { router.refresh(); navigate(`/strategy/${made.id}?edit=1`); }
  };
  const removeOwn = (own: string) => {
    const charts = shots.filter((x) => x.place === `own:${own}`);
    change({ own: doc.own.filter((x) => x.id !== own), look: { ...doc.look, order: doc.look.order.filter((k) => k !== `own:${own}`), hidden: doc.look.hidden.filter((k) => k !== `own:${own}`) } });
    void Promise.all(charts.map((c) => fetch(`${base}/shots?shot=${c.id}`, { method: 'DELETE' }).catch(() => null)));
    if (charts.length) setPage((p) => ({ ...p, shots: p.shots.filter((x) => x.place !== `own:${own}`) }));
  };
  const log = async (backtest: boolean) => { if (rubric && await flush()) navigate(`/new?rubric=${encodeURIComponent(rubric.id)}${backtest ? '&test=1' : ''}`); };

  const buttons = <>
    <Segmented<string> compact value={edit ? 'edit' : 'read'} onChange={(v) => { setEdit(v === 'edit'); void flush(); }} options={['read', 'edit']} labelFor={(v) => (v === 'edit' ? 'Edit' : 'Read')} />
    <Button className={tight} onClick={() => setCustomizing(true)} title="Sections, names, colour, duplicate, delete" data-customize>Customize</Button>
    <Button className={`${tight} max-[1100px]:!hidden`} onClick={() => void copy()} title="The page as text, without the charts" data-copy-strategy>{copied ? 'Copied' : 'Copy text'}</Button>
  </>;
  const saving = <span data-save-state={state} role="status" style={state === 'failed' ? { color: 'rgb(var(--grade-f))' } : undefined}>
    {state === 'failed' ? <>Not saved. <button type="button" className="underline" onClick={() => void flush()}>Try again</button></> : state === 'saving' ? 'Saving…' : 'Saved'}</span>;

  const body: Record<SectionKey, React.ReactNode> = {
    idea: <>
      <Text label="What it is" value={doc.what} onChange={(what) => change({ what })} edit={edit} rows={3} ask="Explain it to a friend who has never seen it." />
      <Text label="Why it should work" value={doc.why} onChange={(why) => change({ why })} edit={edit} rows={3} ask="Who is on the other side, and why do they lose here?" />
      <Shots place="idea" shots={shots} edit={edit} a={actions} />
    </>,
    where: <>
      <div className="grid gap-4 sm:grid-cols-3">
        <Text line max={120} label="Markets" value={doc.markets} onChange={(markets) => change({ markets })} edit={edit} ask="NQ, ES…" />
        <Text line max={120} label="Hours" value={doc.sessions} onChange={(sessions) => change({ sessions })} edit={edit} ask="NY AM, 9:30 to 11:00…" />
        <Text line max={120} label="Timeframes" value={doc.timeframes} onChange={(timeframes) => change({ timeframes })} edit={edit} ask="15m for the trend, 1m to enter…" />
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <Text label="It suits" value={doc.works} onChange={(works) => change({ works })} edit={edit} ask="The kind of day where it works." />
        <Text label="Stay out when" value={doc.avoid} onChange={(avoid) => change({ avoid })} edit={edit} ask="The kind of day where it does not." />
      </div>
    </>,
    indicators: <>
      {doc.indicators.map((x, i) => (
        <div key={x.id} data-place={`indicator:${x.id}`} data-indicator={i} className={edit ? 'space-y-3 rounded-[calc(18px*var(--rk))] border p-3.5' : 'space-y-2'} style={{ borderColor: 'var(--glass-stroke)' }}>
          {edit ? <>
            <div className="flex items-start gap-2">
              <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-[1fr_1.6fr]">
                <Text line max={80} value={x.name} onChange={(v) => setItem('indicators', i, { name: v })} edit ask="Name: VWAP, EMA 20, footprint…" />
                <Text line max={200} value={x.settings} onChange={(v) => setItem('indicators', i, { settings: v })} edit ask="Settings: length, source, anchor…" />
              </div>
              <RowTools i={i} count={doc.indicators.length} what="indicator" onMove={(by) => moveItem('indicators', i, by)} onRemove={() => void removeItem('indicators', i, 'indicator', [x.name, x.settings, x.use])} />
            </div>
            <Text max={2000} value={x.use} onChange={(v) => setItem('indicators', i, { use: v })} edit ask="What you read from it, and what you do not use it for." />
          </> : <div><div className="text-[13.5px] font-semibold">{x.name || 'Unnamed'} {x.settings && <span className="text-[12px] font-normal" style={faint}>· {x.settings}</span>}</div>
            {x.use.trim() && <p className="mt-0.5 whitespace-pre-wrap text-[13.5px] leading-relaxed">{x.use.trim()}</p>}</div>}
          <Shots place={`indicator:${x.id}`} shots={shots} edit={edit} a={actions} />
        </div>
      ))}
      {edit && <Add data="indicator" onClick={() => change({ indicators: [...doc.indicators, { id: newItemId(), name: '', settings: '', use: '' }] })}>Add an indicator or tool</Add>}
    </>,
    steps: <>
      <ol className="space-y-5">
        {doc.steps.map((x, i) => (
          <li key={x.id} data-place={`step:${x.id}`} data-step={i} className="flex gap-3.5">
            <span className="mt-1.5 grid size-6 shrink-0 place-items-center rounded-full text-[12px] font-semibold tabular-nums" style={{ background: 'rgb(var(--accent) / 0.14)', color: 'rgb(var(--accent))' }}>{i + 1}</span>
            <div className="min-w-0 flex-1 space-y-2.5">
              {edit ? <>
                <div className="flex items-start gap-2"><div className="min-w-0 flex-1"><Text line max={100} value={x.title} onChange={(v) => setItem('steps', i, { title: v })} edit ask="What has to be true" /></div>
                  <RowTools i={i} count={doc.steps.length} what="step" onMove={(by) => moveItem('steps', i, by)} onRemove={() => void removeItem('steps', i, 'step', [x.title, x.body])} /></div>
                <Text max={4000} value={x.body} onChange={(v) => setItem('steps', i, { body: v })} edit ask="How you recognise it, so another person would mark the same candle." />
              </> : <div className="pt-1"><div className="text-[14.5px] font-semibold">{x.title || 'Untitled'}</div>{x.body.trim() && <p className="mt-1 whitespace-pre-wrap text-[13.5px] leading-relaxed" style={dim}>{x.body.trim()}</p>}</div>}
              <Shots place={`step:${x.id}`} shots={shots} edit={edit} a={actions} />
            </div>
          </li>
        ))}
      </ol>
      {edit && <Add data="step" onClick={() => change({ steps: [...doc.steps, { id: newItemId(), title: '', body: '' }] })}>Add a step</Add>}
    </>,
    trade: <div className="grid gap-4 md:grid-cols-2">
      <Text label="Entry" value={doc.entry} onChange={(entry) => change({ entry })} edit={edit} ask="Exactly when you click." />
      <Text label="Stop" value={doc.stop} onChange={(stop) => change({ stop })} edit={edit} ask="Where the idea is wrong." />
      <Text label="Target" value={doc.target} onChange={(target) => change({ target })} edit={edit} ask="Where you get out, and why there." />
      <Text label="Management" value={doc.manage} onChange={(manage) => change({ manage })} edit={edit} ask="Breakeven, partials, or hands off." />
    </div>,
    examples: <Shots place="example" shots={shots} edit={edit} a={actions} examples />,
    mistakes: <>
      <Text label="What cancels the setup" value={doc.invalid} onChange={(invalid) => change({ invalid })} edit={edit} ask="If this happens, there is no trade." />
      {doc.mistakes.map((x, i) => (edit ? (
        <div key={x.id} className="flex items-start gap-2" data-mistake={i}>
          <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-2"><Text rows={1} max={1000} value={x.what} onChange={(v) => setItem('mistakes', i, { what: v })} edit ask="A mistake I make with it" /><Text rows={1} max={1000} value={x.instead} onChange={(v) => setItem('mistakes', i, { instead: v })} edit ask="What I do instead" /></div>
          <RowTools i={i} count={doc.mistakes.length} what="mistake" onRemove={() => void removeItem('mistakes', i, 'mistake', [x.what, x.instead])} />
        </div>
      ) : (x.what.trim() || x.instead.trim()) && <p key={x.id} className="text-[13.5px] leading-relaxed">{x.what.trim()} {x.instead.trim() && <span style={dim}>→ {x.instead.trim()}</span>}</p>))}
      {edit && <Add data="mistake" onClick={() => change({ mistakes: [...doc.mistakes, { id: newItemId(), what: '', instead: '' }] })}>Add a mistake</Add>}
    </>,
    rubric: <StrategyRubricPart page={page} edit={edit} name={name} stepCount={doc.steps.filter((x) => x.title.trim()).length} fromSteps={() => ({ id: null, ...rubricFromSteps({ name, summary, doc }) })}
      onDraft={setRubricDraft} onPick={(v) => void setRubric(v)} onLog={(b) => void log(b)} />,
    test: <>
      <div className="grid gap-4 md:grid-cols-2">
        <Text label="What I expect" value={doc.test.expect} onChange={(expect) => change({ test: { ...doc.test, expect } })} edit={edit} ask="Win rate, average R, how many a week." />
        <Text label="How I test it" value={doc.test.how} onChange={(how) => change({ test: { ...doc.test, how } })} edit={edit} ask="Which dates, which data, and what I log." />
      </div>
      {edit ? <div><span className="mb-1.5 block text-[11px] font-medium" style={faint}>Trades before I judge it</span>
        <Segmented<string> value={doc.test.sample == null ? null : String(doc.test.sample)} onChange={(v) => change({ test: { ...doc.test, sample: Number(v) } })}
          options={[...new Set([...SAMPLES, ...(doc.test.sample ? [doc.test.sample] : [])])].sort((x, y) => x - y).map(String)} /></div>
        : doc.test.sample != null && <p className="text-[13.5px]"><span style={faint}>Trades before I judge it: </span>{doc.test.sample}</p>}
      <div className="grid gap-4 md:grid-cols-2">
        <Text label="I keep it if" value={doc.test.keepIf} onChange={(keepIf) => change({ test: { ...doc.test, keepIf } })} edit={edit} ask="A number you would accept before seeing the result." />
        <Text label="I drop it if" value={doc.test.dropIf} onChange={(dropIf) => change({ test: { ...doc.test, dropIf } })} edit={edit} ask="The number that ends it." />
      </div>
      <div className="border-t pt-4" style={{ borderColor: 'var(--glass-stroke)' }}>
        <StrategyResults page={page} sample={doc.test.sample}
          onLink={async (trade_id, on) => { const p = await call<StrategyPage>(`${base}/trades`, 'POST', { trade_id, on }); if (p) setPage(p); }}
          onUseChart={async (trade_id) => { const x = await call<StrategyShot>(`${base}/shots`, 'POST', { trade_id }); if (x) setPage((p) => ({ ...p, shots: [...p.shots, x] })); }} />
      </div>
    </>,
    notes: <>
      {edit && <Add data="note" onClick={() => change({ notes: [{ id: newItemId(), at: localDay(), body: '' }, ...doc.notes] })}>Add a note</Add>}
      {doc.notes.map((x, i) => (edit ? (
        <div key={x.id} className="flex items-start gap-2" data-note={i}><div className="min-w-0 flex-1"><Text label={x.at || undefined} value={x.body} onChange={(v) => setItem('notes', i, { body: v })} edit ask="What I understood, and what I still do not." /></div>
          <div className="pt-6"><RowTools i={i} count={doc.notes.length} what="note" onRemove={() => void removeItem('notes', i, 'note', [x.body])} /></div></div>
      ) : x.body.trim() && <Text key={x.id} label={x.at || undefined} value={x.body} onChange={() => {}} edit={false} />))}
    </>,
  };

  const ownBody = (x: { id: string; body: string }) => <>
    <Text value={x.body} rows={4} onChange={(v) => change({ own: doc.own.map((o) => (o.id === x.id ? { ...o, body: v } : o)) })} edit={edit} ask="Anything this strategy needs." />
    <Shots place={`own:${x.id}`} shots={shots} edit={edit} a={actions} />
  </>;
  // The page's own colour, over the theme's: everything below draws from the same variable.
  const tone = hexToRgb(doc.look.color);

  return (
    <div data-strategy={id} data-mode={edit ? 'edit' : 'read'} style={tone ? { ['--accent' as string]: tone } : undefined}>
      <InTitleBar
        merged={<MergedHeader data="strategy" title={<><button type="button" onClick={() => void back()} style={faint} data-back>Strategies</button> <span style={faint}>/</span> {name || 'Untitled'}</>} sub={saving}>{buttons}</MergedHeader>}
        inline={<div className="mb-3 flex items-center justify-between gap-4"><div className="flex items-center gap-3 text-[12px]" style={faint}><button type="button" onClick={() => void back()} className="font-medium" style={{ color: 'rgb(var(--accent))' }} data-back>← Strategies</button>{saving}</div><div className="flex items-center gap-2">{buttons}</div></div>} />

      <header className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3" data-place="idea">
        <div className="min-w-[18rem] flex-1">
          {edit ? <>
            <input value={name} maxLength={80} onChange={(e) => { setName(e.target.value); queue({ name: e.target.value }); }} placeholder="Name the strategy" aria-label="Strategy name" className="w-full bg-transparent text-[28px] font-semibold tracking-tight outline-none placeholder:text-[color:var(--text-faint)]" data-strategy-name />
            <input value={summary} maxLength={300} onChange={(e) => { setSummary(e.target.value); queue({ summary: e.target.value }); }} placeholder="In one sentence" aria-label="Summary" className="mt-1 w-full bg-transparent text-[14px] outline-none placeholder:text-[color:var(--text-faint)]" style={dim} />
          </> : <><h1 className="text-[28px] font-semibold tracking-tight">{name || 'Untitled'}</h1>{summary && <p className="mt-1 text-[14px]" style={dim}>{summary}</p>}</>}
        </div>
        <div data-strategy-status={s.status}><Segmented<StrategyStatus> value={s.status} onChange={(v) => void setStatus(v)} options={STATUSES} labelFor={(v) => STATUS_LABEL[v]} titleFor={(v) => STATUS_MEANS[v]} /></div>
      </header>
      {error && <p role="alert" className="mb-4 text-[12.5px]" style={{ color: 'rgb(var(--grade-f))' }}>{error}</p>}

      <div className="grid items-start gap-6 lg:grid-cols-[13rem_minmax(0,1fr)]">
        <nav className="hidden lg:sticky lg:top-2 lg:block" aria-label="Sections" data-strategy-outline>
          {sections.map((x, i) => {
            const shown = visible.includes(x); const on = current === x.key && shown;
            return (
              <motion.button key={x.key} type="button" whileTap={press} transition={spring} onClick={() => { if (shown) go(x.key); else { setEdit(true); window.setTimeout(() => go(x.key), 60); } }} aria-current={on ? 'true' : undefined} data-outline={x.key} data-filled={isFilled[x.key] || undefined}
                title={x.ask} className="flex w-full items-center gap-2.5 rounded-[calc(12px*var(--rk))] px-2.5 py-1.5 text-left text-[12.5px] transition-colors" style={{ background: on ? 'rgb(var(--accent) / 0.1)' : undefined, color: isFilled[x.key] ? 'var(--text)' : 'var(--text-faint)', fontWeight: on ? 600 : 450 }}>
                <span aria-hidden className="grid size-4 shrink-0 place-items-center rounded-full border text-[9px]" style={isFilled[x.key] ? { background: 'rgb(var(--accent))', borderColor: 'rgb(var(--accent))', color: 'var(--on-accent)' } : { borderColor: 'var(--glass-stroke)' }}>{isFilled[x.key] ? '✓' : i + 1}</span>
                {x.title}
              </motion.button>
            );
          })}
          <button type="button" onClick={() => setCustomizing(true)} className="mt-4 px-2.5 text-[11.5px]" style={faint}>Customize this page</button>
        </nav>

        <div className="min-w-0 space-y-5">
          {visible.map((x) => (
            <section key={x.key} data-section={x.key} data-place={x.own ? x.key : x.key === 'idea' ? 'idea' : x.key === 'examples' ? 'example' : undefined} className="glass lg-card scroll-mt-3 rounded-[calc(24px*var(--rk))] p-6">
              <h2 className="text-[17px] font-semibold tracking-tight">{x.title}</h2>
              {edit && !x.own && <p className="mt-0.5 text-[12px]" style={faint}>{x.ask}{x.optional ? ' Optional.' : ''}</p>}
              <div className="mt-4 space-y-4">{x.own ? ownBody(x.own) : body[x.key as SectionKey]}</div>
            </section>
          ))}
          {!edit && empty.length > 0 && (
            <p className="px-1 text-[12.5px]" style={faint} data-still-empty>Not written yet: {empty.map((x) => x.title.toLowerCase()).join(', ')}. <button type="button" className="font-medium underline underline-offset-2" style={{ color: 'rgb(var(--accent))' }} onClick={() => { setEdit(true); window.setTimeout(() => go(empty[0].key), 60); }}>Write them</button></p>
          )}
        </div>
      </div>

      <Overlay open={big != null} onClose={() => setBig(null)} className="max-h-[calc(100dvh-2rem)] w-[min(96vw,110rem)] overflow-hidden rounded-[calc(22px*var(--rk))] p-3" scrim={{ opacity: 0.6 }}>
        {bigShown && <button type="button" onClick={() => setBig(null)} className="block w-full" aria-label="Close the chart"><img src={`/api/screenshots/${bigShown.path}`} alt={bigShown.caption || 'Chart'} className="mx-auto max-h-[calc(100dvh-6rem)] rounded-[calc(14px*var(--rk))] object-contain" />{bigShown.caption && <span className="mt-2 block text-[12.5px]" style={dim}>{bigShown.caption}</span>}</button>}
      </Overlay>
      <StrategyCustomize open={customizing} onClose={() => setCustomizing(false)} doc={doc} shots={shots} change={change} onRemoveOwn={removeOwn}
        onDuplicate={() => { setCustomizing(false); void duplicate(); }} onDelete={() => { setCustomizing(false); void remove(); }} />
      <RubricEditor target={rubricDraft} onClose={() => setRubricDraft(null)} onSaved={(r) => { const fresh = !rubricDraft?.id; setRubricDraft(null); if (fresh) void setRubric(r.id).then(() => router.refresh()); else { void reload(); router.refresh(); } }} />
    </div>
  );
}
