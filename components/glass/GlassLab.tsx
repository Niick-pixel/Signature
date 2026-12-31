'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { DEFAULT_PARAMS, GlassSurface, glassStats, refractionSupported, type GlassParams } from '@/lib/glass/client';
import type { Shape } from '@/lib/glass/sdf';
import { quantize } from '@/lib/glass/spring';
import { OPEN, droplet, poseAt } from '@/lib/glass/drop';
import { TIER_LABEL, summarize, tierFor, type GlassTier, type TierChoice } from '@/lib/glass/tier';
import { currentTier, onTierChange, readChoice, readMeasure, setChoice, setMeasure } from '@/lib/glass/tierStore';
import { Slider } from '@/components/ui/Slider';
import { LensPill } from '@/components/glass/LensPill';
import { springSnappy } from '@/lib/motion';

/**
 * The Glass Lab (Settings → Appearance → Glass): the four scenes the engine was proven on, live, with the
 * optics on sliders and a meter of what this machine actually draws. Measure runs the scenes for five
 * seconds and sets the level the app uses here (lib/glass/tier) — on this machine only.
 */

type Optics = { refraction: number; bezel: number; dispersion: number; frost: number; tint: number };
const DEFAULT_OPTICS: Optics = { refraction: 1, bezel: 1, dispersion: 0.035, frost: 0.6, tint: 8 };
const MEASURE_MS = 5000;

const SOLIDS_A = [['#f39a2c', 0.2], ['#2f9d6b', 0.16], ['#3a6ff0', 0.13], ['#e2445c', 0.11]] as const;
const KEYS = [['C', 'fn'], ['±', 'fn'], ['%', 'fn'], ['÷', 'op'], ['7', ''], ['8', ''], ['9', ''], ['×', 'op'], ['4', ''], ['5', ''], ['6', ''], ['−', 'op'], ['1', ''], ['2', ''], ['3', ''], ['+', 'op']] as const;

function paramsFrom(o: Optics, bezel: number, extra: Partial<GlassParams> = {}): GlassParams {
  return { ...DEFAULT_PARAMS, refraction: o.refraction, bezel: Math.max(4, bezel * o.bezel), dispersion: o.dispersion, frost: o.frost, ...extra };
}

export function GlassLab() {
  const [optics, setOptics] = useState<Optics>(DEFAULT_OPTICS);
  const [preview, setPreview] = useState<'full' | 'lens'>('full');
  const [motion, setMotion] = useState(true);
  const [meter, setMeter] = useState({ fps: 0, p95: 0, long: 0, builds: 0, avgBuild: 0, hits: 0, where: 'unknown' });
  const [measuring, setMeasuring] = useState<number | null>(null);
  const [choice, setChoiceState] = useState<TierChoice>('auto');
  const [measured, setMeasured] = useState<ReturnType<typeof readMeasure>>(null);
  const [tier, setTier] = useState<GlassTier>('full');
  const [supported, setSupported] = useState(true);

  // What the animation loop reads each frame, kept current without restarting it.
  const live = useRef({ optics, preview, motion });
  useEffect(() => { live.current = { optics, preview, motion }; }, [optics, preview, motion]);

  const sceneA = useRef<HTMLDivElement>(null), lensA = useRef<HTMLDivElement>(null), solidsA = useRef<(HTMLDivElement | null)[]>([]);
  const sceneB = useRef<HTMLDivElement>(null), dropB = useRef<HTMLDivElement>(null), ballB = useRef<HTMLDivElement>(null);
  const sceneC = useRef<HTMLDivElement>(null), bubbleC = useRef<HTMLDivElement>(null), keysC = useRef<(HTMLDivElement | null)[]>([]);
  const sceneD = useRef<HTMLDivElement>(null), winD = useRef<HTMLDivElement>(null), plusD = useRef<HTMLDivElement>(null), blobsD = useRef<(HTMLDivElement | null)[]>([]);
  const intervals = useRef<number[]>([]);
  const measureRun = useRef<{ until: number; xs: number[] } | null>(null);

  useEffect(() => {
    const sync = () => { setChoiceState(readChoice()); setMeasured(readMeasure()); setTier(currentTier()); setSupported(refractionSupported()); };
    sync();
    return onTierChange(sync);
  }, []);

  useEffect(() => {
    const els = [lensA.current, dropB.current, bubbleC.current, winD.current];
    if (els.some((e) => !e)) return;
    const [sA, sB, sC, sD] = els.map((e) => new GlassSurface(e!));
    let raf = 0, last = performance.now(), paused = 0, t = 0, lastMeter = 0;
    const builds0 = { n: glassStats.builds, ms: glassStats.buildMs, hits: glassStats.cacheHits };

    // A surface is drawn at the size of the maps it has (s.applied), centred where the shape wants to be:
    // while new maps build, the shape moves on but is never stretched to a size it was not made for.
    const place = (s: GlassSurface, el: HTMLElement, x: number, y: number, w: number, h: number) => {
      const a = s.applied ?? { w, h };
      el.style.width = `${a.w}px`; el.style.height = `${a.h}px`;
      el.style.transform = `translate(${x + (w - a.w) / 2}px, ${y + (h - a.h) / 2}px)`;
    };

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = now - last; last = now;
      // Unmounting (switching to Motion): the scenes are gone before the loop is cancelled.
      if (document.hidden || !sceneA.current || !sceneB.current || !sceneC.current || !sceneD.current) return;
      intervals.current.push(dt);
      if (intervals.current.length > 240) intervals.current.shift();
      if (measureRun.current) {
        measureRun.current.xs.push(dt);
        if (now >= measureRun.current.until) {
          const s = summarize(measureRun.current.xs.slice(5));
          measureRun.current = null;
          setMeasure({ fps: Math.round(s.fps * 10) / 10, p95: Math.round(s.p95 * 10) / 10, at: new Date().toISOString() });
          setMeasuring(null);
        } else setMeasuring(Math.ceil((measureRun.current.until - now) / 1000));
      }
      const { optics: o, preview: tierNow, motion: moving } = live.current;
      if (moving || measureRun.current) t += Math.min(dt, 50) / 1000; else paused++;

      // A: a lens over type and moving solids. Its shape never changes: it only moves (no rebuilds).
      {
        const sc = sceneA.current!, W = sc.clientWidth, H = sc.clientHeight;
        const R = quantize(H * 0.27, 2);
        sA.set(2 * R, 2 * R, tierNow, paramsFrom(o, R * 0.36, { saturate: 1.5 }), { kind: 'circle', cx: R, cy: R, r: R });
        place(sA, lensA.current!, W / 2 + Math.sin(t * 0.6) * W * 0.24 - R, H / 2 + Math.sin(t * 1.1) * H * 0.06 - R, 2 * R, 2 * R);
        solidsA.current.forEach((b, n) => {
          if (!b) return;
          const r = H * SOLIDS_A[n][1];
          b.style.width = b.style.height = `${2 * r}px`;
          b.style.transform = `translate(${W / 2 + Math.cos(t * (0.35 + n * 0.12) + n * 1.7) * W * (0.36 - n * 0.04) - r}px, ${H / 2 + Math.sin(t * (0.5 + n * 0.1) + n) * H * (0.3 - n * 0.03) - r}px)`;
        });
      }
      // B: two drops melting together — one surface, a new shape every few frames.
      {
        const sc = sceneB.current!, W = sc.clientWidth, H = sc.clientHeight;
        const r = quantize(H * 0.24, 2), hw = quantize(W * 0.2, 2), capCx = W * 0.62, cy = H / 2;
        const sep = quantize(r * 0.25 + (Math.sin(t * 0.8) + 1) * r * 0.55, 2);
        const cx = capCx - hw - sep;
        const x0 = cx - r - 2, x1 = capCx + hw + 2, y0 = cy - r - 2;
        const w = x1 - x0, h = 2 * r + 4;
        const shape: Shape = { kind: 'union', a: { kind: 'circle', cx: cx - x0, cy: cy - y0, r }, b: { kind: 'rrect', cx: capCx - x0, cy: cy - y0, hw, hh: r, r }, k: r * 0.6 };
        sB.set(w, h, tierNow, paramsFrom(o, r * 0.32, { frost: Math.max(o.frost, 0.8) }), shape);
        place(sB, dropB.current!, x0, y0, w, h);
        const br = H * 0.15;
        ballB.current!.style.width = ballB.current!.style.height = `${2 * br}px`;
        ballB.current!.style.transform = `translate(${W / 2 + Math.sin(t * 0.7) * W * 0.4 - br}px, ${H / 2 + Math.cos(t * 0.9) * H * 0.3 - br}px)`;
      }
      // C: a press swells into a lens and rides from "6" to "−", catching the orange beside it.
      {
        const six = keysC.current[10], minus = keysC.current[11];
        if (six && minus) {
          const p = (Math.sin(t * 0.9) + 1) / 2;
          const cx = six.offsetLeft + (minus.offsetLeft - six.offsetLeft) * p + six.offsetWidth / 2, cy = six.offsetTop + six.offsetHeight / 2;
          const grow = 1.14 + 0.3 * Math.sin(p * Math.PI);
          const w = quantize(six.offsetWidth * grow, 2), h = quantize(six.offsetHeight * grow, 2);
          sC.set(w, h, tierNow, paramsFrom(o, h * 0.38, { frost: Math.min(o.frost, 0.4), light: [-0.5, -0.86] }), undefined, h / 2);
          place(sC, bubbleC.current!, cx - w / 2, cy - h / 2, w, h);
        }
      }
      // D: New trade opening as a drop from its button, springing into the window, resting, and again.
      {
        const sc = sceneD.current!, W = sc.clientWidth, H = sc.clientHeight, plus = plusD.current!;
        // The same flight as the real window (lib/glass/drop): bud, leave small, grow — every 4.4 s.
        const lt = (t % 4.4) - 0.3;
        const from = droplet({ x: plus.offsetLeft + plus.offsetWidth / 2, y: plus.offsetTop + plus.offsetHeight / 2, hw: plus.offsetWidth / 2, hh: plus.offsetHeight / 2, r: plus.offsetWidth / 2 });
        const pose = poseAt(from, { x: W / 2, y: H / 2, hw: W * 0.4, hh: H * 0.36, r: 22 }, Math.max(0, lt), OPEN);
        const hw = quantize(pose.w / 2, 2), hh = quantize(pose.h / 2, 2);
        const radius = Math.min(hw, hh, pose.r);
        // A window: lightly frosted (you type into it), bending clearly at its thick rim.
        sD.set(2 * hw, 2 * hh, tierNow, paramsFrom(o, 24, { frost: o.frost * 4 }), undefined, radius);
        place(sD, winD.current!, pose.x - hw, pose.y - hh, 2 * hw, 2 * hh);
        // visibility, not opacity: opacity < 1 would cut the glass off from what is behind it (the backdrop root).
        winD.current!.style.visibility = lt < 0 ? 'hidden' : 'visible';
        blobsD.current.forEach((b, n) => {
          if (!b) return;
          const r = H * (0.16 - n * 0.025);
          b.style.width = b.style.height = `${2 * r}px`;
          b.style.transform = `translate(${W / 2 + Math.cos(t * (0.4 + n * 0.15) + n * 2) * W * 0.4 - r}px, ${H / 2 + Math.sin(t * (0.55 + n * 0.1) + n) * H * 0.38 - r}px)`;
        });
      }

      if (now - lastMeter > 500) {
        lastMeter = now;
        const s = summarize(intervals.current);
        const n = glassStats.builds - builds0.n;
        setMeter({ fps: s.fps, p95: s.p95, long: s.long, builds: n, avgBuild: n ? (glassStats.buildMs - builds0.ms) / n : 0, hits: glassStats.cacheHits - builds0.hits, where: glassStats.worker });
      }
    };
    raf = requestAnimationFrame(frame);
    return () => { cancelAnimationFrame(raf); for (const s of [sA, sB, sC, sD]) s.dispose(); void paused; };
  }, []);

  const tint = (base: string) => `rgb(${base} / ${optics.tint / 100})`;
  const slider = (key: keyof Optics, label: string, min: number, max: number, step: number, fmt: (v: number) => string) => (
    <label className="block" data-lab-slider={key}>
      <span className="flex justify-between text-[11.5px]" style={{ color: 'var(--text-dim)' }}>
        <span>{label}</span><span className="tabular-nums">{fmt(optics[key])}</span>
      </span>
      <Slider min={min} max={max} step={step} value={optics[key]} aria-label={label} className="w-full"
        onChange={(e) => setOptics((o) => ({ ...o, [key]: Number(e.target.value) }))} />
    </label>
  );
  const seg = <T extends string>(value: T, options: readonly { id: T; label: string }[], on: (v: T) => void, name: string) => (
    <div className="flex gap-1 rounded-full p-0.5" role="radiogroup" aria-label={name} style={{ background: 'var(--glass-fill)', border: '1px solid var(--glass-stroke)' }}>
      {options.map((o) => (
        <button key={o.id} type="button" role="radio" aria-checked={value === o.id} onClick={() => on(o.id)}
          className="relative flex-1 rounded-full px-2 py-1 text-[11.5px] font-medium" style={{ color: value === o.id ? 'var(--text)' : 'var(--text-dim)', zIndex: value === o.id ? 1 : undefined }}>
          {value === o.id && <LensPill id={`lab-${name}`} transition={springSnappy} />}<span className="relative">{o.label}</span></button>
      ))}
    </div>
  );

  const verdict = measured ? tierFor(measured) : null;

  return (
    <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 p-3 lg:grid-cols-[minmax(0,1fr)_292px] lg:grid-rows-[minmax(0,1fr)]" data-glass-lab>
      <div className="grid min-h-[560px] grid-cols-2 grid-rows-2 gap-3 lg:min-h-0">
        {/* A */}
        <div ref={sceneA} className="relative overflow-hidden rounded-[calc(18px*var(--rk))]" data-lab-scene="lens"
          style={{ background: 'linear-gradient(135deg,#efe9e1,#e6e6ec 60%,#ecdfe4)' }}>
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center font-black leading-[0.9] tracking-[-0.04em]"
            style={{ color: '#151515', fontSize: 'clamp(40px, 11vh, 140px)' }}>
            <span style={{ fontSize: 'inherit' }}>Liquid</span><span style={{ fontSize: 'inherit' }}>Glass</span>
          </div>
          {SOLIDS_A.map(([c], n) => <div key={c} ref={(el) => { solidsA.current[n] = el; }} className="absolute left-0 top-0 rounded-full" style={{ background: c }} />)}
          <div ref={lensA} className="absolute left-0 top-0" style={{ ['--lg-tint' as string]: tint('255 255 255') }} />
          <Tag>Lens over moving solids</Tag>
        </div>
        {/* B */}
        <div ref={sceneB} className="relative overflow-hidden rounded-[calc(18px*var(--rk))]" data-lab-scene="merge"
          style={{ background: 'linear-gradient(#0000 calc(100% - 1px), #0002 0) 0 0/110px 110px, linear-gradient(90deg,#0000 calc(100% - 1px), #0002 0) 0 0/110px 110px, linear-gradient(110deg,#f2f2f4,#c9ccd3 70%,#8d929c)' }}>
          <div ref={ballB} className="absolute left-0 top-0 rounded-full" style={{ background: '#f39a2c' }} />
          <div ref={dropB} className="absolute left-0 top-0" style={{ ['--lg-tint' as string]: tint('255 255 255') }} />
          <Tag>Two drops, one surface</Tag>
        </div>
        {/* C */}
        <div ref={sceneC} className="relative flex items-center justify-center overflow-hidden rounded-[calc(18px*var(--rk))]" data-lab-scene="press" style={{ background: '#000' }}>
          <div className="grid grid-cols-4 gap-[10px]">
            {KEYS.map(([label, kind], n) => (
              <div key={label} ref={(el) => { keysC.current[n] = el; }} className="grid h-[48px] w-[84px] place-items-center rounded-full text-[22px] text-white"
                style={{ background: kind === 'op' ? '#f39a2c' : kind === 'fn' ? '#5a5a5a' : '#333' }}>{label}</div>
            ))}
          </div>
          <div ref={bubbleC} className="absolute left-0 top-0" style={{ ['--lg-tint' as string]: tint('255 255 255'), ['--lg-glow' as string]: 'transparent' }} />
          <Tag dark>A press catches the orange beside it</Tag>
        </div>
        {/* D */}
        <div ref={sceneD} className="relative overflow-hidden rounded-[calc(18px*var(--rk))]" data-lab-scene="drop" style={{ background: 'var(--bg)' }}>
          {(['#f39a2c', '#2f9d6b', '#7a6cc4'] as const).map((c, n) => <div key={c} ref={(el) => { blobsD.current[n] = el; }} className="absolute left-0 top-0 rounded-full opacity-90" style={{ background: c }} />)}
          <div className="absolute inset-4 grid grid-cols-[1fr_2fr] grid-rows-[auto_1fr] gap-3">
            <div className="rounded-[calc(14px*var(--rk))] p-3 text-[12.5px] font-semibold" style={{ background: 'var(--bg-raised)' }}>Today<div className="mt-1 text-[24px] font-extrabold" style={{ color: 'rgb(var(--outcome-win))' }}>+$1,284.50</div></div>
            <div className="rounded-[calc(14px*var(--rk))] p-3 text-[12.5px] font-semibold" style={{ background: 'var(--bg-raised)' }}>NQ · Long · A <span className="float-right" style={{ color: 'rgb(var(--outcome-win))' }}>+2.1R</span><br /><br />NQ · Short · B <span className="float-right" style={{ color: 'rgb(var(--outcome-loss))' }}>−1.0R</span></div>
            <div className="col-span-2 rounded-[calc(14px*var(--rk))] p-3 text-[12.5px]" style={{ background: 'var(--bg-raised)' }}>Swept PDL, inverted the 5m gap, targeted the session high. Session: NY AM. Planned 2R.</div>
          </div>
          <div ref={plusD} className="absolute bottom-5 right-5 grid size-11 place-items-center rounded-full text-[20px] font-semibold" style={{ background: 'rgb(var(--accent))', color: 'var(--on-accent)' }}>+</div>
          <div ref={winD} className="absolute left-0 top-0" style={{ ['--lg-tint' as string]: `color-mix(in srgb, var(--glass-fill) ${Math.min(90, 30 + optics.tint * 3)}%, transparent)` }} />
          <Tag>New trade opens as a drop</Tag>
        </div>
      </div>

      <aside className="glass flex min-h-0 flex-col gap-3 overflow-y-auto rounded-[calc(18px*var(--rk))] p-4" data-lab-panel>
        <div>
          <h1 className="text-[15px] font-semibold">Glass Lab</h1>
          <p className="mt-0.5 text-[11.5px] leading-snug" style={{ color: 'var(--text-faint)' }}>
            Real refraction: the rim bends what is behind it. Tune it here; nothing you move changes the app.
          </p>
        </div>

        <div className="rounded-[calc(14px*var(--rk))] p-2.5" style={{ background: 'var(--glass-fill)', border: '1px solid var(--glass-stroke)' }} data-lab-meter>
          <div className="flex items-baseline justify-between">
            <span className="text-[26px] font-semibold tabular-nums" data-lab-fps>{meter.fps ? meter.fps.toFixed(0) : '—'}</span>
            <span className="text-[11px]" style={{ color: 'var(--text-faint)' }}>frames a second</span>
          </div>
          <div className="mt-1 grid grid-cols-2 gap-x-2 text-[11px] tabular-nums" style={{ color: 'var(--text-dim)' }}>
            <span>Slowest 5%: {meter.p95 ? `${meter.p95.toFixed(1)} ms` : '—'}</span>
            <span>Stalls: {meter.long}</span>
            <span>Maps built: {meter.builds}</span>
            <span>Reused: {meter.hits}</span>
            <span>Build: {meter.avgBuild ? `${meter.avgBuild.toFixed(1)} ms` : '—'}</span>
            <span>{meter.where === 'worker' ? 'Off the main thread' : meter.where === 'main' ? 'On the main thread' : ''}</span>
          </div>
        </div>

        <div className="space-y-2">
          {slider('refraction', 'Refraction', 0, 2, 0.05, (v) => v.toFixed(2))}
          {slider('bezel', 'Rim width', 0.4, 2, 0.05, (v) => `×${v.toFixed(2)}`)}
          {slider('dispersion', 'Dispersion', 0, 0.25, 0.01, (v) => v.toFixed(2))}
          {slider('frost', 'Frost', 0, 4, 0.1, (v) => `${v.toFixed(1)} px`)}
          {slider('tint', 'Tint', 0, 40, 1, (v) => `${v}%`)}
          <div className="flex items-center gap-2 pt-1">
            <span className="w-16 text-[11.5px]" style={{ color: 'var(--text-dim)' }}>Preview</span>
            <div className="flex-1">{seg(preview, [{ id: 'full', label: 'Full' }, { id: 'lens', label: 'Lens only' }] as const, setPreview, 'Preview level')}</div>
          </div>
          <div className="flex items-center gap-2">
            <span className="w-16 text-[11.5px]" style={{ color: 'var(--text-dim)' }}>Motion</span>
            <div className="flex-1">{seg(motion ? 'on' : 'off', [{ id: 'on', label: 'Moving' }, { id: 'off', label: 'Still' }] as const, (v) => setMotion(v === 'on'), 'Motion')}</div>
          </div>
          <button type="button" className="text-[11.5px] underline-offset-2 hover:underline" style={{ color: 'var(--text-faint)' }} onClick={() => setOptics(DEFAULT_OPTICS)}>Reset the optics</button>
        </div>

        <div className="mt-auto space-y-2 border-t pt-3" style={{ borderColor: 'var(--glass-stroke)' }}>
          <div className="text-[12px] font-semibold">This machine</div>
          {!supported && <p className="text-[11.5px]" style={{ color: 'var(--text-faint)' }}>This window cannot refract (it needs the desktop app). The glass stays frosted.</p>}
          <button type="button" disabled={measuring != null} data-lab-measure
            onClick={() => { measureRun.current = { until: performance.now() + MEASURE_MS, xs: [] }; setMeasuring(Math.ceil(MEASURE_MS / 1000)); }}
            className="w-full rounded-full px-3 py-2 text-[12.5px] font-semibold disabled:opacity-70"
            style={{ background: 'rgb(var(--accent))', color: 'var(--on-accent)' }}>
            {measuring != null ? `Measuring… ${measuring}` : 'Measure for 5 seconds'}
          </button>
          <p className="text-[11.5px] leading-snug" style={{ color: 'var(--text-dim)' }} data-lab-measured>
            {measured
              ? <>Last run: {measured.fps.toFixed(0)} fps, slowest 5% at {measured.p95.toFixed(1)} ms → <b>{TIER_LABEL[verdict!]}</b>.</>
              : <>Not measured yet. Until then Auto draws Full on the controls, which are small and still.</>}
          </p>
          {seg(choice, [{ id: 'auto', label: 'Auto' }, { id: 'full', label: 'Full' }, { id: 'lens', label: 'Lens' }, { id: 'frost', label: 'Frost' }, { id: 'solid', label: 'Solid' }] as const, (v) => setChoice(v), 'Glass level')}
          <p className="text-[11px]" style={{ color: 'var(--text-faint)' }} data-lab-tier={tier}>The app draws: {TIER_LABEL[tier]}.</p>
          <Link href="/dashboard" className="block text-[11.5px] underline-offset-2 hover:underline" style={{ color: 'var(--text-faint)' }}>Back to Home</Link>
        </div>
      </aside>
    </div>
  );
}

function Tag({ children, dark }: { children: React.ReactNode; dark?: boolean }) {
  return (
    <div className="pointer-events-none absolute left-2 top-2 z-20 rounded-[calc(6px*var(--rk))] px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em]"
      style={dark ? { background: '#fff2', color: '#fff' } : { background: '#fffc', color: '#222' }}>{children}</div>
  );
}
