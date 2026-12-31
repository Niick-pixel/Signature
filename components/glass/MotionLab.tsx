'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Slider } from '@/components/ui/Slider';
import { copyText } from '@/components/review/CopyForDiscussion';
import { boxOfElement } from '@/lib/glass/dropPlayer';
import { homeOf, playMotion, stopMotion, type Played } from '@/lib/glass/motionPlayer';
import {
  CLOSE_LABEL, KIND_EXAMPLE, KIND_LABEL, MOTION_KINDS, PARAM_SPEC, closeSeconds, exportLabState, motionById, motionsOf,
  openTiming, paramsFor, parseLabState, type CloseStyle, type MotionDef, type MotionKind, type MotionLabState, type MotionParams, type ParamKey,
} from '@/lib/glass/motions';
import { APP_DEFAULTS, LAB_STORE } from '@/lib/glass/motionPrefs';
import { LensPill } from '@/components/glass/LensPill';
import { springSnappy } from '@/lib/motion';

/**
 * Glass Lab → Motion: every way a big window, a small window, a drop-down menu and a notification could
 * arrive and leave (lib/glass/motions), each on real glass over a busy backdrop, with its speed, bounce and
 * glass on sliders. A pick per kind is used by the app at once, everywhere that kind opens (lib/glass/motionPrefs);
 * "Back to the default" returns that kind to the built-in set. It all stays in this browser (localStorage).
 */

const STORE = LAB_STORE;
const EMPTY: MotionLabState = { picks: {}, presets: [], tuned: {} };

function load(): MotionLabState {
  try { const raw = localStorage.getItem(STORE); return raw ? parseLabState(JSON.parse(raw)) : EMPTY; } catch { return EMPTY; }
}
function save(s: MotionLabState) { try { localStorage.setItem(STORE, JSON.stringify(s)); } catch { /* private window: it lives for this visit */ } }

/* Where each kind sits on the stage, and what opens it. */
const LAYOUT: Record<MotionKind, { panel: React.CSSProperties; trigger: React.CSSProperties; label: string; radius: number }> = {
  window: { panel: { left: '12%', right: '12%', top: '9%', bottom: '17%' }, trigger: { right: 22, bottom: 22 }, label: '+ New trade', radius: 24 },
  popover: { panel: { left: 'calc(8% + 150px)', top: '30%', width: 300, height: 196 }, trigger: { left: '8%', top: 'calc(30% + 20px)' }, label: 'Details', radius: 18 },
  menu: { panel: { left: 28, top: 78, width: 236 }, trigger: { left: 28, top: 28 }, label: 'Account ▾', radius: 16 },
  toast: { panel: { right: 22, top: 22, width: 340, height: 78 }, trigger: { left: 'calc(50% - 58px)', top: 'calc(50% - 18px)' }, label: 'Notify me', radius: 22 },
};

const MENU_ROWS = ['All accounts', 'Demo · 25K', 'Live · Main', 'Eval · LucidPro', 'Funded', 'Backtest (FX Replay)'];

export function MotionLab() {
  const [state, setState] = useState<MotionLabState>(EMPTY);
  const [kind, setKind] = useState<MotionKind>('window');
  const [selected, setSelected] = useState<Record<MotionKind, string>>(() => ({ window: APP_DEFAULTS.window.motion, popover: APP_DEFAULTS.popover.motion, menu: APP_DEFAULTS.menu.motion, toast: APP_DEFAULTS.toast.motion }));
  const [open, setOpen] = useState(false);
  const [loop, setLoop] = useState(false);
  const [slow, setSlow] = useState(false);
  const [liquid, setLiquid] = useState(true);
  const [timing, setTiming] = useState<{ open: number; rest: number; close: number } | null>(null);
  const [name, setName] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [paste, setPaste] = useState('');

  useEffect(() => {
    const s = load();
    setState(s);
    // Open on what the app uses: a pick where there is one.
    setSelected((sel) => { const next = { ...sel }; for (const k of MOTION_KINDS) { const c = s.picks[k]; if (c && motionById(c.motion)) next[k] = c.motion; } return next; });
  }, []);
  useEffect(() => {
    const read = () => setLiquid(document.documentElement.dataset.glass === 'liquid');
    read();
    const mo = new MutationObserver(read);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-glass'] });
    return () => mo.disconnect();
  }, []);

  const def = motionById(selected[kind]) as MotionDef;
  const params = state.tuned[def.id] ?? (APP_DEFAULTS[def.kind].motion === def.id ? APP_DEFAULTS[def.kind].params : paramsFor(def));
  const update = useCallback((next: MotionLabState) => { setState(next); save(next); }, []);
  const setParams = (p: Partial<MotionParams>) => update({ ...state, tuned: { ...state.tuned, [def.id]: { ...params, ...p } } });

  const panel = useRef<HTMLDivElement | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const played = useRef<Played | null>(null);
  const openRef = useRef(false);
  const run = useRef(0);
  const live = useRef({ def, params, slow });
  live.current = { def, params, slow };

  const play = useCallback((next: boolean) => {
    const el = panel.current;
    if (!el) return Promise.resolve();
    played.current?.stop();
    openRef.current = next;
    setOpen(next);
    const { def: d, params: m, slow: s } = live.current;
    played.current = playMotion(el, d, m, boxOfElement(trigger.current), next, s ? 0.25 : 1);
    return played.current.done;
  }, []);

  // A new kind or animation starts closed (before it paints), then plays once so you see it.
  useLayoutEffect(() => {
    run.current++;
    const el = panel.current;
    if (el) { stopMotion(el); el.style.visibility = 'hidden'; }
    openRef.current = false; setOpen(false);
    const id = window.setTimeout(() => { void play(true); }, 120);
    return () => window.clearTimeout(id);
  }, [kind, def.id, play]);

  // Replay on a loop: open, hold, close, rest, again.
  useEffect(() => {
    if (!loop) return;
    const mine = ++run.current;
    let timer = 0;
    const step = async (next: boolean) => {
      if (run.current !== mine) return;
      await play(next);
      if (run.current !== mine) return;
      timer = window.setTimeout(() => void step(!next), next ? 1100 : 550);
    };
    void step(!openRef.current);
    // A counter, not a node: bumping it on cleanup is what stops the loop above.
    const counter = run;
    return () => { counter.current++; window.clearTimeout(timer); };
  }, [loop, play]);

  // What it takes, as the eye sees it.
  useEffect(() => {
    const el = panel.current;
    if (!el) return;
    const id = window.setTimeout(() => {
      const to = homeOf(el), from = boxOfElement(trigger.current) ?? { x: to.x, y: to.y, hw: 20, hh: 20, r: 20 };
      const rows = el.querySelectorAll(':scope > [data-mrow]').length;
      const s = params.speed * (slow ? 0.25 : 1);
      const t = openTiming(def, params, from, to, rows);
      setTiming({ open: t.open / s, rest: t.rest / s, close: closeSeconds() / s });
    }, 60);
    return () => window.clearTimeout(id);
  }, [def, params, slow, kind]);

  const layout = LAYOUT[kind];
  const glassKey = `${kind}-${params.bezel}-${params.refraction}-${params.frost}`;
  const attachPanel = useCallback((el: HTMLDivElement | null) => {
    panel.current = el;
    if (el && !openRef.current) el.style.visibility = 'hidden';
  }, []);

  const pick = state.picks[kind];
  const presets = state.presets.filter((p) => p.kind === kind);
  const say = (s: string) => { setNote(s); window.setTimeout(() => setNote((n) => (n === s ? null : n)), 2600); };

  const sliders = (group: 'motion' | 'glass') => (Object.keys(PARAM_SPEC) as ParamKey[])
    .filter((k) => PARAM_SPEC[k].group === group && (group === 'glass' || k === 'speed' || k === 'bounce' || def.uses.includes(k)))
    .map((k) => {
      const s = PARAM_SPEC[k];
      return (
        <label key={k} className="block" data-motion-slider={k}>
          <span className="flex justify-between text-[11.5px]" style={{ color: 'var(--text-dim)' }}><span>{s.label}</span><span className="tabular-nums">{s.fmt(params[k])}</span></span>
          <Slider min={s.min} max={s.max} step={s.step} value={params[k]} aria-label={s.label} className="w-full" onChange={(e) => setParams({ [k]: Number(e.target.value) })} />
        </label>
      );
    });

  const seg = <T extends string>(value: T, options: readonly { id: T; label: string }[], on: (v: T) => void, label: string, data?: string) => (
    <div className="flex flex-wrap gap-1 rounded-full p-0.5" role="radiogroup" aria-label={label} data-motion-seg={data}
      style={{ background: 'var(--glass-fill)', border: '1px solid var(--glass-stroke)' }}>
      {options.map((o) => (
        <button key={o.id} type="button" role="radio" aria-checked={value === o.id} onClick={() => on(o.id)} data-option={o.id}
          className="relative flex-1 whitespace-nowrap rounded-full px-2 py-1 text-[11.5px] font-medium" style={{ color: value === o.id ? 'var(--text)' : 'var(--text-dim)', zIndex: value === o.id ? 1 : undefined }}>
          {value === o.id && <LensPill id={`motion-${label}`} transition={springSnappy} />}<span className="relative">{o.label}</span></button>
      ))}
    </div>
  );

  const tint = `color-mix(in srgb, var(--glass-fill-strong, var(--glass-fill)) ${params.tint}%, transparent)`;
  const ms = (s: number) => `${Math.round(s * 1000)} ms`;

  return (
    <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 p-3 lg:grid-cols-[250px_minmax(0,1fr)_300px] lg:grid-rows-[minmax(0,1fr)]" data-motion-lab>
      {/* The kinds, and each animation of the kind as its own section to pick. */}
      <aside className="glass flex min-h-0 flex-col gap-2 overflow-y-auto rounded-[calc(18px*var(--rk))] p-3" data-motion-list>
        <div className="grid grid-cols-2 gap-1" role="tablist" aria-label="What opens">
          {MOTION_KINDS.map((k) => (
            <button key={k} type="button" role="tab" aria-selected={kind === k} data-motion-kind={k} onClick={() => setKind(k)}
              className="relative rounded-[calc(10px*var(--rk))] px-2 py-1.5 text-[11.5px] font-semibold" style={{ color: kind === k ? 'var(--text)' : 'var(--text-dim)', zIndex: kind === k ? 1 : undefined }}>
              {kind === k && <LensPill id="motion-kind" className="rounded-[calc(10px*var(--rk))]" transition={springSnappy} />}<span className="relative">{KIND_LABEL[k]}</span></button>
          ))}
        </div>
        <p className="px-1 text-[11px] leading-snug" style={{ color: 'var(--text-faint)' }}>{KIND_EXAMPLE[kind]}</p>
        {motionsOf(kind).map((d) => {
          const on = d.id === def.id;
          return (
            <button key={d.id} type="button" data-motion-def={d.id} aria-pressed={on}
              onClick={() => { if (on) void play(!openRef.current); else setSelected((s) => ({ ...s, [kind]: d.id })); }}
              className="rounded-[calc(14px*var(--rk))] border p-2.5 text-left"
              style={{ borderColor: on ? 'rgb(var(--accent) / 0.7)' : 'var(--glass-stroke)', background: on ? 'rgb(var(--accent) / 0.08)' : 'var(--glass-fill)' }}>
              <span className="flex items-center gap-1.5 text-[12.5px] font-semibold">
                {d.name}
                {APP_DEFAULTS[kind].motion === d.id && <span className="rounded-full px-1.5 text-[9.5px] font-semibold uppercase tracking-[0.06em]" style={{ background: 'var(--glass-fill-strong)', color: 'var(--text-dim)' }} data-motion-default>{pick ? 'Default' : 'Default · in the app'}</span>}
                {pick?.motion === d.id && <span className="rounded-full px-1.5 text-[9.5px] font-semibold uppercase tracking-[0.06em]" style={{ background: 'rgb(var(--accent))', color: 'var(--on-accent)' }} data-motion-picked>Your pick · in the app</span>}
              </span>
              <span className="mt-0.5 block text-[11px] leading-snug" style={{ color: 'var(--text-dim)' }}>{d.blurb}</span>
            </button>
          );
        })}
      </aside>

      {/* The stage: a busy backdrop for the glass to bend, the button, and the panel itself. */}
      <div className="relative min-h-[520px] overflow-hidden rounded-[calc(18px*var(--rk))] lg:min-h-0" data-motion-stage
        style={{ background: 'linear-gradient(135deg,#efe9e1,#e3e6ee 55%,#ecdfe4)' }}>
        <div aria-hidden className="motion-lab-blobs pointer-events-none absolute inset-0">
          <span style={{ background: '#f39a2c', left: '8%', top: '14%', width: 190, height: 190 }} />
          <span style={{ background: '#2f9d6b', left: '58%', top: '52%', width: 240, height: 240, animationDelay: '-4s' }} />
          <span style={{ background: '#3a6ff0', left: '36%', top: '8%', width: 150, height: 150, animationDelay: '-8s' }} />
          <span style={{ background: '#e2445c', left: '74%', top: '10%', width: 120, height: 120, animationDelay: '-2s' }} />
        </div>
        <div aria-hidden className="pointer-events-none absolute inset-0 flex items-center justify-center text-center font-black leading-[0.88] tracking-[-0.04em]"
          style={{ color: '#151515', fontSize: 'clamp(48px, 12vh, 150px)', opacity: 0.86 }}>Liquid<br />Motion</div>
        <div aria-hidden className="pointer-events-none absolute inset-x-6 bottom-6 grid grid-cols-3 gap-3 opacity-90">
          {['+$1,284.50', '62% win rate', '2.1R avg'].map((t, i) => (
            <div key={t} className="rounded-[calc(14px*var(--rk))] p-3 text-[13px] font-bold" style={{ background: '#fffc', color: i === 0 ? '#1f8a5a' : '#222' }}>{t}</div>
          ))}
        </div>

        <button ref={trigger} type="button" data-motion-trigger onClick={() => { setLoop(false); void play(!openRef.current); }}
          className="absolute z-10 rounded-full px-4 py-2 text-[12.5px] font-semibold shadow-md"
          style={{ ...layout.trigger, background: 'rgb(var(--accent))', color: 'var(--on-accent)' }}>{open ? 'Close' : layout.label}</button>

        <div key={glassKey} ref={attachPanel} data-motion-panel={kind} data-liquid={`${params.bezel},${params.refraction},${params.frost}`}
          role={kind === 'menu' ? 'listbox' : kind === 'toast' ? 'status' : 'dialog'} aria-label={KIND_LABEL[kind]}
          className={`absolute z-20 flex flex-col overflow-visible ${liquid ? '' : 'glass'} ${kind === 'menu' ? 'gap-0.5 p-1.5' : kind === 'toast' ? 'justify-center px-4' : 'gap-3 p-5'}`}
          style={{ ...layout.panel, borderRadius: layout.radius, ['--lg-tint' as string]: tint, color: 'var(--text)' }}>
          {kind === 'window' && <>
            <div className="flex items-center justify-between"><span className="text-[17px] font-semibold">New trade <span className="text-[12px] font-medium" style={{ color: 'var(--text-faint)' }}>· Step 1 of 2</span></span><span className="text-[12px]" style={{ color: 'var(--text-dim)' }}>Close ✕</span></div>
            <div className="grid flex-1 grid-cols-3 gap-2.5">
              {['Sweep', 'Inversion', 'Path', 'Target', 'Direction', 'Planned R'].map((l, i) => (
                <div key={l} className="rounded-[calc(14px*var(--rk))] p-2.5" style={{ background: 'color-mix(in srgb, var(--bg-raised) 55%, transparent)' }}>
                  <div className="text-[10.5px] font-semibold uppercase tracking-[0.08em]" style={{ color: 'var(--text-faint)' }}>{l}</div>
                  <div className="mt-1 text-[18px] font-semibold">{['2', '2', '1', '2', 'Long', '2R'][i]}</div>
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-2"><span className="rounded-full px-4 py-1.5 text-[12.5px] font-semibold" style={{ background: 'rgb(var(--accent))', color: 'var(--on-accent)' }}>Take</span></div>
          </>}
          {kind === 'popover' && <>
            <div className="text-[14px] font-semibold">NQ · Long · A</div>
            <div className="text-[12px] leading-snug" style={{ color: 'var(--text-dim)' }}>Swept the London low, inverted the 5m gap, ran to the session high. +2.1R, held to plan.</div>
            <div className="mt-auto flex gap-2"><span className="rounded-full px-3 py-1 text-[12px] font-semibold" style={{ background: 'rgb(var(--accent))', color: 'var(--on-accent)' }}>Open trade</span><span className="rounded-full border px-3 py-1 text-[12px]" style={{ borderColor: 'var(--glass-stroke)' }}>Share</span></div>
          </>}
          {kind === 'menu' && MENU_ROWS.map((r, i) => (
            <div key={r} data-mrow className="rounded-[calc(10px*var(--rk))] px-3 py-2 text-[12.5px]" style={i === 1 ? { background: 'rgb(var(--accent) / 0.14)', fontWeight: 600 } : undefined}>{r}</div>
          ))}
          {kind === 'toast' && (
            <div className="flex items-center gap-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-full text-[16px]" style={{ background: 'rgb(var(--accent))', color: 'var(--on-accent)' }}>✓</span>
              <span className="min-w-0"><span className="block text-[13px] font-semibold">Trade saved</span><span className="block truncate text-[11.5px]" style={{ color: 'var(--text-dim)' }}>NQ · Long · A — counts in the graded sample</span></span>
            </div>
          )}
        </div>

        {!liquid && (
          <div className="absolute left-3 top-3 z-30 max-w-[60%] rounded-[calc(10px*var(--rk))] px-2.5 py-1.5 text-[11px]" style={{ background: '#fffd', color: '#333' }} data-motion-no-liquid>
            Glass is not set to Liquid, so the panels are frosted instead of bending. Settings → Appearance → Glass → Liquid shows the refraction.
          </div>
        )}
      </div>

      {/* The controls: play, time, motion, glass, close, and the picks. */}
      <aside className="glass flex min-h-0 flex-col gap-3 overflow-y-auto rounded-[calc(18px*var(--rk))] p-4" data-motion-controls>
        <div>
          <h2 className="text-[15px] font-semibold">{def.name} <span className="text-[11.5px] font-medium" style={{ color: 'var(--text-faint)' }}>· {KIND_LABEL[kind]}</span></h2>
          <p className="mt-1 text-[11.5px] tabular-nums" style={{ color: 'var(--text-dim)' }} data-motion-timing>
            {timing ? <>Looks open at {ms(timing.open)} · at rest by {ms(timing.rest)} · closes in {ms(timing.close)}</> : '…'}
          </p>
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          <button type="button" data-motion-play onClick={() => { setLoop(false); void play(!openRef.current); }} className="rounded-full px-2 py-1.5 text-[12px] font-semibold" style={{ background: 'rgb(var(--accent))', color: 'var(--on-accent)' }}>{open ? 'Close' : 'Open'}</button>
          <button type="button" data-motion-loop aria-pressed={loop} onClick={() => setLoop((l) => !l)} className="rounded-full border px-2 py-1.5 text-[12px]" style={{ borderColor: loop ? 'rgb(var(--accent))' : 'var(--glass-stroke)', color: loop ? 'rgb(var(--accent))' : 'var(--text-dim)' }}>{loop ? 'Looping' : 'Loop'}</button>
          <button type="button" data-motion-slow aria-pressed={slow} onClick={() => setSlow((s) => !s)} className="rounded-full border px-2 py-1.5 text-[12px]" style={{ borderColor: slow ? 'rgb(var(--accent))' : 'var(--glass-stroke)', color: slow ? 'rgb(var(--accent))' : 'var(--text-dim)' }}>{slow ? 'Slow ×¼' : 'Slow-mo'}</button>
        </div>

        <section className="space-y-2">
          <h3 className="text-[11px] font-semibold uppercase tracking-[0.08em]" style={{ color: 'var(--text-faint)' }}>Motion</h3>
          {sliders('motion')}
          {kind !== 'toast' && (
            <div className="flex items-center gap-2"><span className="w-14 text-[11.5px]" style={{ color: 'var(--text-dim)' }}>From</span>
              <div className="flex-1">{seg(params.origin, [{ id: 'button', label: 'The button' }, { id: 'center', label: 'Its middle' }] as const, (v) => setParams({ origin: v }), 'Where it opens from', 'origin')}</div></div>
          )}
          <div>
            <span className="text-[11.5px]" style={{ color: 'var(--text-dim)' }}>Closing</span>
            <div className="mt-1">{seg<CloseStyle>(params.close, (['back', 'mirror', 'fade'] as const).map((c) => ({ id: c, label: CLOSE_LABEL[c] })), (v) => setParams({ close: v }), 'How it closes', 'close')}</div>
          </div>
        </section>
        <section className="space-y-2">
          <h3 className="text-[11px] font-semibold uppercase tracking-[0.08em]" style={{ color: 'var(--text-faint)' }}>Glass</h3>
          {sliders('glass')}
        </section>
        <button type="button" className="self-start text-[11.5px] underline-offset-2 hover:underline" style={{ color: 'var(--text-faint)' }} data-motion-reset
          onClick={() => { const { [def.id]: _gone, ...tuned } = state.tuned; void _gone; update({ ...state, tuned }); }}>Reset {def.name} to its defaults</button>

        <section className="space-y-2 border-t pt-3" style={{ borderColor: 'var(--glass-stroke)' }}>
          <button type="button" data-motion-pick onClick={() => { update({ ...state, picks: { ...state.picks, [kind]: { motion: def.id, params } } }); say(kind === 'toast' ? `${def.name} is kept for notifications.` : kind === 'window' ? `Its glass, speed and bounce now go on every window and menu in the app.` : `${def.name} is kept here. The app opens everything with one drop, set by your big-window pick.`); }}
            className="w-full rounded-full px-3 py-2 text-[12.5px] font-semibold" style={{ background: 'rgb(var(--accent))', color: 'var(--on-accent)' }}>
            {pick?.motion === def.id ? 'Update my pick with these settings' : `Pick this for ${KIND_LABEL[kind].toLowerCase()}s`}
          </button>
          <p className="text-[11px] leading-snug" style={{ color: 'var(--text-faint)' }}>
            {pick
              ? <>The app uses your pick: <b style={{ color: 'var(--text)' }}>{motionById(pick.motion)?.name}</b>.</>
              : <>The app uses the default: <b style={{ color: 'var(--text)' }}>{motionById(APP_DEFAULTS[kind].motion)?.name}</b>. A pick replaces it at once, everywhere.</>}
            {kind === 'toast' && ' No notification in the app is glass yet: this one is kept for when one is.'}
          </p>
          {kind !== 'toast' && (
            <p className="text-[11px] leading-snug" style={{ color: 'var(--text-faint)' }} data-motion-one-drop>
              In the app, every window, small window and menu opens with <b style={{ color: 'var(--text)' }}>one drop</b>: it travels from what you pressed to where the panel sits and swells open there, full size at 150 ms. The big window&apos;s pick sets its glass, speed and bounce for all of them; the other shapes here are for trying out.
            </p>
          )}
          {pick && (
            <button type="button" data-motion-unpick className="text-[11.5px] underline-offset-2 hover:underline" style={{ color: 'var(--text-dim)' }}
              onClick={() => { const { [kind]: _gone, ...picks } = state.picks; void _gone; update({ ...state, picks }); setSelected((s) => ({ ...s, [kind]: APP_DEFAULTS[kind].motion })); say(`${KIND_LABEL[kind]}s are back to the default.`); }}>
              Back to the default ({motionById(APP_DEFAULTS[kind].motion)?.name})
            </button>
          )}
          <div className="flex gap-1.5">
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Preset name" data-motion-preset-name
              className="min-w-0 flex-1 rounded-full border bg-transparent px-3 py-1.5 text-[12px] outline-none" style={{ borderColor: 'var(--glass-stroke)' }} />
            <button type="button" data-motion-save disabled={!name.trim()} className="rounded-full border px-3 py-1.5 text-[12px] font-medium disabled:opacity-50" style={{ borderColor: 'var(--glass-stroke)' }}
              onClick={() => { update({ ...state, presets: [...state.presets, { name: name.trim().slice(0, 60), kind, motion: def.id, params, savedAt: new Date().toISOString() }] }); setName(''); say('Saved.'); }}>Save</button>
          </div>
          {presets.length > 0 && (
            <ul className="space-y-1" data-motion-presets>
              {presets.map((p) => (
                <li key={`${p.name}-${p.savedAt}`} className="flex items-center gap-2 rounded-[calc(10px*var(--rk))] px-2 py-1 text-[11.5px]" style={{ background: 'var(--glass-fill)' }}>
                  <button type="button" className="min-w-0 flex-1 truncate text-left" title="Load this preset"
                    onClick={() => { setSelected((s) => ({ ...s, [kind]: p.motion })); update({ ...state, tuned: { ...state.tuned, [p.motion]: p.params } }); }}>
                    <b>{p.name}</b> <span style={{ color: 'var(--text-faint)' }}>· {motionById(p.motion)?.name}</span>
                  </button>
                  <button type="button" aria-label={`Delete ${p.name}`} style={{ color: 'var(--text-faint)' }} onClick={() => update({ ...state, presets: state.presets.filter((x) => x !== p) })}>✕</button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="mt-auto space-y-1.5 border-t pt-3" style={{ borderColor: 'var(--glass-stroke)' }}>
          <div className="text-[12px] font-semibold">Hand them over</div>
          <p className="text-[11px] leading-snug" style={{ color: 'var(--text-faint)' }} data-motion-summary>
            {MOTION_KINDS.map((k) => `${KIND_LABEL[k]}: ${state.picks[k] ? motionById(state.picks[k]!.motion)?.name : `${motionById(APP_DEFAULTS[k].motion)?.name} (default)`}`).join(' · ')}
          </p>
          <div className="grid grid-cols-2 gap-1.5">
            <button type="button" data-motion-copy className="rounded-full border px-2 py-1.5 text-[12px] font-medium" style={{ borderColor: 'var(--glass-stroke)' }}
              onClick={async () => say((await copyText(exportLabState(state))) ? 'Copied: paste it to me in the chat.' : 'Could not copy — use Download.')}>Copy my picks</button>
            <button type="button" data-motion-download className="rounded-full border px-2 py-1.5 text-[12px] font-medium" style={{ borderColor: 'var(--glass-stroke)' }}
              onClick={() => {
                const a = document.createElement('a');
                a.href = URL.createObjectURL(new Blob([exportLabState(state)], { type: 'application/json' }));
                a.download = 'signature-motion-presets.json'; a.click();
                window.setTimeout(() => URL.revokeObjectURL(a.href), 1000);
              }}>Download</button>
          </div>
          <button type="button" data-motion-import-open className="text-[11.5px] underline-offset-2 hover:underline" style={{ color: 'var(--text-faint)' }} onClick={() => setImporting((v) => !v)}>
            {importing ? 'Never mind' : 'Paste presets in'}
          </button>
          {importing && (
            <div className="space-y-1.5">
              <textarea value={paste} onChange={(e) => setPaste(e.target.value)} rows={4} data-motion-import placeholder="Paste a copied set here"
                className="w-full rounded-[calc(10px*var(--rk))] border bg-transparent p-2 font-mono text-[11px] outline-none" style={{ borderColor: 'var(--glass-stroke)' }} />
              <button type="button" data-motion-import-apply className="rounded-full px-3 py-1.5 text-[12px] font-semibold" style={{ background: 'rgb(var(--accent))', color: 'var(--on-accent)' }}
                onClick={() => {
                  try {
                    const got = parseLabState(JSON.parse(paste));
                    update({ picks: { ...state.picks, ...got.picks }, presets: [...state.presets, ...got.presets], tuned: { ...state.tuned, ...got.tuned } });
                    setImporting(false); setPaste('');
                    say(`Added ${Object.keys(got.picks).length} picks and ${got.presets.length} presets.`);
                  } catch { say('That is not a copied set.'); }
                }}>Add them</button>
            </div>
          )}
          {note && <p className="text-[11.5px] font-medium" style={{ color: 'rgb(var(--accent))' }} role="status" data-motion-note>{note}</p>}
        </section>
      </aside>
    </div>
  );
}

/** The two halves of the Glass Lab: the optics (lens, rim, frost) and the motion. */
export function useLabTab(): ['optics' | 'motion' | null, (t: 'optics' | 'motion') => void] {
  // Unknown until the address is read: neither half mounts for nothing (the Optics scenes run a frame loop).
  const [tab, setTab] = useState<'optics' | 'motion' | null>(null);
  // The address says which (?tab=motion), else the half you were last on: the router can rewrite the address.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get('tab');
    let last: string | null = null;
    try { last = localStorage.getItem('signature.glassLab.tab'); } catch { /* none */ }
    // Read once on mount: the server cannot know it, so the first render shows neither half.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTab((q ?? last) === 'motion' ? 'motion' : 'optics');
  }, []);
  const set = useMemo(() => (t: 'optics' | 'motion') => {
    setTab(t);
    try { localStorage.setItem('signature.glassLab.tab', t); } catch { /* private window */ }
    const u = new URL(window.location.href);
    if (t === 'motion') u.searchParams.set('tab', 'motion'); else u.searchParams.delete('tab');
    window.history.replaceState(window.history.state, '', u);
  }, []);
  return [tab, set];
}
