'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { Button } from '@/components/ui/Button';
import { Field, Input } from '@/components/ui/Field';
import { Overlay } from '@/components/ui/Overlay';
import { Chips } from '@/components/replay/ReplayPlan';
import { localDay } from '@/lib/day';
import { PASTE_KEY } from '@/lib/keys';
import {
  CANDLES, LEVELS, LEVEL_NAME, OUTCOMES, OUTCOME_LABEL, PHASES, PLACES, SIGNS, SPANS, SWEPT, TRENDS, WRONG_IF, WRONG_SHORT,
  carryOn, emptyAnswers, isEmpty, nextLevel, parseAnswers, pastWords, wrongLine, zoneLine,
  type Level, type MarketAnswers, type MarketChart, type MarketOutcome, type MarketRead,
} from '@/lib/marketRead';
import { MARKET_CHANGED, MARKET_OPEN, loadMarket, niceDay } from './marketEvents';

/*
  Market read: the higher time frames, in the daily prep's own window and controls. It looks and never plans:
  no scenarios, no entries, no trade button. Every question can be skipped and none starts picked.
*/

const WIN = 'var(--outcome-win)';
const LOSS = 'var(--outcome-loss)';
const faint = { color: 'var(--text-faint)' } as const;
const dim = { color: 'var(--text-dim)' } as const;
const BOX = 'rounded-[calc(18px*var(--rk))] border px-3 py-2.5';
const BOX_ST = { borderColor: 'var(--glass-stroke)', background: 'var(--glass-fill)' } as const;
const IMAGES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif'];

/** Mounted once, in the layout: it opens from Study → Market and from the reminder, on any screen. */
export function MarketReadWindow() {
  const [open, setOpen] = useState(false);
  const [edit, setEdit] = useState<MarketRead | null>(null);
  const [reads, setReads] = useState<MarketRead[]>([]);
  useEffect(() => {
    // The reads are fetched before the window opens, so it opens at its full size.
    const onOpen = async (e: Event) => {
      const read = (e as CustomEvent<MarketRead | null>).detail ?? null;
      const state = await loadMarket();
      setEdit(read); setReads(state?.reads ?? []); setOpen(true);
    };
    window.addEventListener(MARKET_OPEN, onOpen);
    return () => window.removeEventListener(MARKET_OPEN, onOpen);
  }, []);
  const close = useCallback(() => setOpen(false), []);
  return (
    <Overlay open={open} onClose={close} className="max-h-[calc(100dvh-2rem)] w-[min(86rem,calc(100vw-2rem))] max-w-full overflow-y-auto rounded-[calc(24px*var(--rk))] p-5" surface="color-mix(in srgb, var(--bg-raised) 94%, transparent)">
      {open && <Body edit={edit} reads={reads} onClose={close} />}
    </Overlay>
  );
}

type Charts = Partial<Record<MarketChart, File>>;

function Body({ edit, reads, onClose }: { edit: MarketRead | null; reads: MarketRead[]; onClose: () => void }) {
  const [a, setA] = useState<MarketAnswers>(() => (edit ? parseAnswers(edit) : emptyAnswers()));
  // Typed as text, so "24,850." can be on its way to a number.
  const [zone, setZone] = useState(() => ({ top: edit?.zoneTop?.toString() ?? '', bottom: edit?.zoneBottom?.toString() ?? '' }));
  /** How a read turned out: the last one's, or this one's own when it is being changed. */
  const judged = edit ?? reads[0] ?? null;
  const past = useMemo(() => pastWords(reads, edit?.id ?? null), [reads, edit]);
  const words = useRef<HTMLTextAreaElement>(null);
  const [outcome, setOutcome] = useState<MarketOutcome | null>(judged?.outcome ?? null);
  const [files, setFiles] = useState<Charts>({});
  const [removed, setRemoved] = useState<MarketChart[]>([]);
  const [focus, setFocus] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (p: Partial<MarketAnswers>) => setA((x) => ({ ...x, ...p }));
  const marked = LEVELS.filter((l) => a.levels[l]);

  type G = { id: string; options: readonly string[]; pick: (o: string) => void };
  const groups: G[] = useMemo(() => {
    const single = (id: keyof MarketAnswers, options: readonly string[]): G => ({ id, options, pick: (o) => setA((x) => ({ ...x, [id]: x[id] === o ? null : o })) });
    return [
      ...(judged ? [{ id: 'outcome', options: OUTCOMES, pick: (o: string) => setOutcome((x) => (x === o ? null : o as MarketOutcome)) }] : []),
      single('trend', TRENDS), single('place', PLACES), single('candle', CANDLES), single('phase', PHASES),
      { id: 'signs', options: SIGNS, pick: (o) => setA((x) => ({ ...x, signs: SIGNS.filter((s) => (s === o) !== x.signs.includes(s)) })) },
      single('span', SPANS), single('swept', SWEPT),
      { id: 'levels', options: LEVELS, pick: (o) => setA((x) => ({ ...x, levels: nextLevel(x.levels, o as Level) })) },
      single('wrongIf', WRONG_IF),
    ];
  }, [judged]);
  const fid = groups[Math.min(focus, groups.length - 1)].id;
  const on = (id: string) => ({ id, focused: fid === id, onFocus: () => setFocus(Math.max(0, groups.findIndex((g) => g.id === id))) });

  const shown = (k: MarketChart) => (files[k] ? null : removed.includes(k) ? null : edit?.[`${k}_shot`] ?? null);
  const put = useCallback((k: MarketChart, f: File | null | undefined) => {
    if (!f) return;
    if (!IMAGES.includes(f.type)) { setError('That file is not an image Signature can read.'); return; }
    setError(null); setFiles((x) => ({ ...x, [k]: f }));
  }, []);
  const take = (k: MarketChart) => { setFiles((x) => { const n = { ...x }; delete n[k]; return n; }); setRemoved((r) => (r.includes(k) ? r : [...r, k])); };

  const save = useCallback(async () => {
    const answers = parseAnswers({ ...a, zoneTop: zone.top, zoneBottom: zone.bottom });
    if (!edit && isEmpty(answers) && !files.weekly && !files.daily) { setError('Nothing to save yet: answer one thing, or paste a chart.'); return; }
    setSaving(true); setError(null);
    const form = new FormData();
    form.set('data', JSON.stringify({ id: edit?.id, answers, remove: removed, last: judged ? { id: judged.id, outcome } : undefined }));
    for (const k of ['weekly', 'daily'] as const) if (files[k]) form.set(k, files[k]);
    const r = await fetch('/api/market-reads', { method: 'POST', body: form }).catch(() => null);
    setSaving(false);
    if (!r?.ok) { setError((await r?.json().catch(() => null))?.error ?? 'Could not save the read.'); return; }
    window.dispatchEvent(new Event(MARKET_CHANGED));
    onClose();
  }, [a, zone, edit, files, removed, judged, outcome, onClose]);

  // The same keys as the daily prep: 1–9 pick in the lit group, Tab and the arrows move, Enter saves.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && /^(INPUT|TEXTAREA)$/.test(el.tagName)) return;
      if (e.key === 'Enter') { if (el?.closest('button') && !el.closest('[data-replay-group]')) return; e.preventDefault(); e.stopPropagation(); void save(); return; }
      if (e.key === 'Tab' || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault(); e.stopPropagation();
        const back = e.key === 'ArrowUp' || (e.key === 'Tab' && e.shiftKey);
        setFocus((f) => (f + (back ? -1 : 1) + groups.length) % groups.length);
        return;
      }
      if (/^[1-9]$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const g = groups[Math.min(focus, groups.length - 1)]; const o = g.options[Number(e.key) - 1];
        e.preventDefault(); e.stopPropagation();
        if (o) g.pick(o);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [groups, focus, save]);

  /** Last time's words go into the box, with the cursor after them: all within the tap, so not even the first letter typed next is lost. */
  const carry = (text: string) => {
    flushSync(() => set({ explain: carryOn(a.explain, text) }));
    const el = words.current;
    if (!el) return;
    el.focus(); el.setSelectionRange(el.value.length, el.value.length); el.scrollTop = el.scrollHeight;
  };

  // A pasted chart is this window's, whatever is open under it: the first space, then the second.
  const next = useRef<MarketChart>('weekly');
  next.current = files.weekly || shown('weekly') ? 'daily' : 'weekly';
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const f = Array.from(e.clipboardData?.items ?? []).find((i) => i.kind === 'file' && IMAGES.includes(i.type))?.getAsFile();
      if (!f) return;
      e.preventDefault(); e.stopImmediatePropagation();
      put(next.current, f);
    };
    window.addEventListener('paste', onPaste, true);
    return () => window.removeEventListener('paste', onPaste, true);
  }, [put]);

  const day = edit?.read_on ?? localDay();
  return (
    <div data-replay-builder="market" data-market-read={edit ? 'edit' : 'new'}>
      <div className="mb-2 min-w-0">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="text-[20px] font-semibold">{edit ? 'Change the read' : 'Market read'}</h1>
          <span className="inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-[0.06em]"
            style={{ color: 'rgb(var(--accent))', background: 'rgb(var(--accent) / 0.12)', border: '1px solid rgb(var(--accent) / 0.4)' }}>Only looking</span>
        </div>
        <p className="mt-0.5 text-[12.5px]" style={dim}>
          {new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })} · monthly, weekly and daily. Not a plan: it stays out of your bias, grades and statistics. Skip anything.
        </p>
      </div>

      {judged && (
        <div className={`${BOX} mb-2 grid items-start gap-x-4 gap-y-1 md:grid-cols-3`} style={BOX_ST} data-market-last={judged.id}>
          <div className="md:col-span-2"><div className="p-1"><Field quiet group label={edit ? 'What it said' : `Last read · ${niceDay(judged.read_on)}`}>
            <p className="line-clamp-2 text-[13px] leading-snug" title={readLine(judged)}>{readLine(judged)}</p>
          </Field></div></div>
          <Chips {...on('outcome')} label={edit ? 'How did it turn out?' : 'What happened since?'} options={OUTCOMES} value={outcome} onChange={(v) => setOutcome(v as MarketOutcome | null)} labelFor={(o) => OUTCOME_LABEL[o]} />
        </div>
      )}

      <div className="grid gap-x-3 gap-y-2 lg:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-2">
          <Part title="Monthly and weekly" cols="md:grid-cols-[1fr_1.15fr_1fr]">
            <Chips {...on('trend')} label="Trend" options={TRENDS} value={a.trend} onChange={(v) => set({ trend: v as MarketAnswers['trend'] })} tone={(o) => (o === 'Up' ? WIN : o === 'Down' ? LOSS : undefined)} />
            <Chips {...on('place')} label="Where price sits" options={PLACES} value={a.place} onChange={(v) => set({ place: v as MarketAnswers['place'] })} labelFor={(o) => o.replace('the ', '')} />
            <Chips {...on('candle')} label="Last weekly candle" options={CANDLES} value={a.candle} onChange={(v) => set({ candle: v as MarketAnswers['candle'] })} />
          </Part>
          <Part title="Daily: what is it doing?" cols="md:grid-cols-[1.3fr_1fr]">
            <Chips {...on('phase')} label="Phase" options={PHASES} value={a.phase} onChange={(v) => set({ phase: v as MarketAnswers['phase'] })}
              hint="Accumulating: sideways after a fall, buyers taking what is sold. Distributing: sideways after a rise, the other way round. In both, price is stuck in a zone; which one it was is only sure once it leaves." />
            <Chips {...on('span')} label="For how long" options={SPANS} value={a.span} onChange={(v) => set({ span: v as MarketAnswers['span'] })} />
            <Chips {...on('signs')} label="What makes you say so" options={SIGNS} value={a.signs} multi onChange={(v) => set({ signs: v as MarketAnswers['signs'] })} className="md:col-span-2" />
          </Part>
          <Part title="The zone and the levels" cols="md:grid-cols-[1fr_1fr_1.5fr]">
            {(['top', 'bottom'] as const).map((k) => (
              <div className="p-1" key={k}>
                <Field quiet label={k === 'top' ? 'Top of the range' : 'Bottom of the range'}>
                  <Input inputMode="decimal" placeholder="Price" value={zone[k]} onChange={(e) => setZone((z) => ({ ...z, [k]: e.target.value }))} data-market-zone={k} />
                </Field>
              </div>
            ))}
            <Chips {...on('swept')} label="Side already swept" options={SWEPT} value={a.swept} onChange={(v) => set({ swept: v as MarketAnswers['swept'] })} />
            <Chips {...on('levels')} label="Levels that matter" options={LEVELS} value={marked} multi className="md:col-span-3"
              onChange={(v) => { const now = v as Level[]; const hit = LEVELS.find((l) => now.includes(l) !== marked.includes(l)); if (hit) set({ levels: nextLevel(a.levels, hit) }); }}
              labelFor={(l) => (a.levels[l] ? `${l} · ${a.levels[l]}` : l)} titleFor={(l) => LEVEL_NAME[l]} aside="tap: fresh, tapped, off" />
          </Part>
          <Part title="What would change my mind" cols="md:grid-cols-[1.9fr_1fr]">
            <Chips {...on('wrongIf')} label="I’m wrong if" options={WRONG_IF} value={a.wrongIf} onChange={(v) => set({ wrongIf: v as MarketAnswers['wrongIf'] })} labelFor={(o) => WRONG_SHORT[o]} titleFor={(o) => o} />
            <div className="p-1"><Field quiet label="Or in your words">
              <Input placeholder="One line" maxLength={300} value={a.wrongNote} onChange={(e) => set({ wrongNote: e.target.value })} data-market-wrong />
            </Field></div>
          </Part>
        </div>
        <div className={`${BOX} flex min-h-0 min-w-0 flex-col gap-2`} style={BOX_ST}>
          <div className="grid shrink-0 grid-cols-2 gap-2">
            {(['weekly', 'daily'] as const).map((k, i) => (
              <ChartBox key={k} kind={k} n={i + 1} file={files[k] ?? null} saved={shown(k)} onFile={(f) => put(k, f)} onRemove={() => take(k)} next={next.current === k} />
            ))}
          </div>
          <div className="flex min-h-[8.5rem] flex-[1.3] flex-col">
            <label htmlFor="market-explain" className="mb-1.5 block text-[13.5px] font-semibold">What is going on?</label>
            <textarea id="market-explain" ref={words} value={a.explain} onChange={(e) => set({ explain: e.target.value })} maxLength={8000} data-market-explain
              placeholder="Where is it accumulating? Why is the market going this way? What did it do since last time?"
              className="block min-h-0 w-full flex-1 resize-none rounded-[calc(14px*var(--rk))] border px-3 py-2 text-[13px] leading-snug outline-none" style={{ borderColor: 'var(--glass-stroke)', background: 'var(--glass-fill)', color: 'var(--text)' }} />
          </div>
          {past.length > 0 && <PastWords list={past} onCarry={carry} />}
          <Field quiet label="What to watch" className="shrink-0">
            <textarea value={a.watch} onChange={(e) => set({ watch: e.target.value })} maxLength={4000} rows={2} placeholder="What to follow until the next read" data-market-watch
              className="block w-full resize-none rounded-[calc(14px*var(--rk))] border px-3 py-2 text-[13px] leading-snug outline-none" style={{ borderColor: 'var(--glass-stroke)', background: 'var(--glass-fill)', color: 'var(--text)' }} />
          </Field>
        </div>
      </div>

      <div className="sticky -bottom-5 -mx-5 -mb-5 mt-2 flex flex-wrap items-center justify-between gap-3 border-t px-5 py-2.5"
        style={{ borderColor: 'var(--glass-stroke)', background: 'color-mix(in srgb, var(--bg-raised) 96%, transparent)' }}>
        <p className="min-w-0 text-[11.5px]" style={error ? { color: `rgb(${LOSS})` } : faint} role={error ? 'alert' : undefined}>
          {error ?? 'Keys: 1–9 pick in the lit group · Tab / ↑ ↓ move · Enter saves.'}
        </p>
        <div className="flex gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={() => void save()} disabled={saving} data-market-save>{saving ? 'Saving…' : edit ? 'Save changes' : 'Save the read'} <span className="opacity-70">↵</span></Button>
        </div>
      </div>
    </div>
  );
}

function Part({ title, cols, children }: { title: string; cols: string; children: ReactNode }) {
  return (
    <section className={BOX} style={BOX_ST}>
      <h2 className="mb-1 px-1 text-[13.5px] font-semibold">{title}</h2>
      <div className={`grid gap-x-3 gap-y-1 ${cols}`}>{children}</div>
    </section>
  );
}

/** A read in one line, for the reminder of what the last one said. */
export function readLine(r: MarketRead): string {
  return [
    r.phase && `${r.phase}${r.span ? ` (${r.span.toLowerCase()})` : ''}`, r.trend && `weekly ${r.trend.toLowerCase()}`, r.place?.toLowerCase(),
    zoneLine(r) && `zone ${zoneLine(r)}`, r.swept && `swept: ${r.swept.toLowerCase()}`, wrongLine(r) && `wrong if: ${wrongLine(r)}`, r.watch && `watch: ${r.watch}`,
  ].filter(Boolean).join(' · ') || 'Charts only.';
}

/** What you wrote before, one read at a time, the newest first: to read again, or to carry on from. */
function PastWords({ list, onCarry }: { list: ReturnType<typeof pastWords>; onCarry: (text: string) => void }) {
  const [i, setI] = useState(0);
  const p = list[Math.min(i, list.length - 1)];
  return (
    <div className="flex min-h-[6.5rem] flex-1 flex-col" data-market-words={p.id}>
      <div className="mb-1 flex items-center gap-1.5">
        <span className="min-w-0 truncate text-[11px] font-medium uppercase tracking-[0.07em]" style={faint}>{i === 0 ? 'Last time' : 'Before'} · {niceDay(p.read_on)}</span>
        <span className="ml-auto flex shrink-0 items-center gap-1.5">
          {list.length > 1 && <>
            <Button size="small" aria-label="Older" disabled={i >= list.length - 1} onClick={() => setI(i + 1)} data-market-older>‹</Button>
            <Button size="small" aria-label="Newer" disabled={i === 0} onClick={() => setI(i - 1)}>›</Button>
          </>}
          <Button size="small" onClick={() => onCarry(p.text)} title="Puts these words in the box above, to carry on from" data-market-carry>Continue from it</Button>
        </span>
      </div>
      <p className="min-h-0 flex-1 basis-0 overflow-y-auto whitespace-pre-line break-words text-[12.5px] leading-snug" style={dim} data-market-words-text>{p.text}</p>
    </div>
  );
}

function ChartBox({ kind, n, file, saved, onFile, onRemove, next }: { kind: MarketChart; n: number; file: File | null; saved: string | null; onFile: (f: File | null | undefined) => void; onRemove: () => void; next: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  useEffect(() => {
    if (!file) { setUrl(null); return; }
    const u = URL.createObjectURL(file); setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);
  const src = url ?? (saved ? `/api/screenshots/${saved}?w=720` : null);
  const name = `Screenshot ${n}`;
  return (
    <div className="relative aspect-video" data-market-chart={kind} data-filled={src ? '' : undefined}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); onFile(e.dataTransfer.files[0]); }}>
      <button type="button" onClick={() => input.current?.click()} aria-label={name} className="absolute inset-0 grid place-items-center overflow-hidden rounded-[calc(14px*var(--rk))] border border-dashed"
        style={{ borderColor: over ? 'rgb(var(--accent) / 0.7)' : 'var(--glass-stroke)', background: 'var(--glass-fill)' }}>
        {src ? <img src={src} alt={name} className="absolute inset-0 size-full object-contain" />
          : <span className="px-3 text-center text-[12px] leading-snug" style={dim}><b style={{ color: 'var(--text)' }}>{name}</b><br />{next ? `${PASTE_KEY}, or tap` : 'Any chart'}</span>}
      </button>
      {src && (
        <button type="button" aria-label={`Remove ${name.toLowerCase()}`} onClick={onRemove} className="absolute right-2 top-2 grid size-6 place-items-center rounded-full text-[12px]"
          style={{ background: 'var(--bg-raised)', border: '1px solid var(--glass-stroke)', color: 'var(--text-dim)' }}>×</button>
      )}
      <input ref={input} type="file" accept={IMAGES.join(',')} className="hidden" data-market-file={kind} onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ''; }} />
    </div>
  );
}
