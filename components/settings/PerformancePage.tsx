'use client';

import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Segmented } from '@/components/ui/Segmented';
import { TogglePill } from '@/components/ui/TogglePill';
import { copyText } from '@/components/review/CopyForDiscussion';
import { graphicsName, readGraphics } from '@/lib/glass/graphics';
import { currentTier } from '@/lib/glass/tierStore';
import {
  clearNotes, onPerfNote, partsOff, perfNotes, perfReport, screenHz, setWindowGlass, sumUp, switchPart, windowGlass,
  type PerfNote, type PerfPart, type WindowGlass,
} from '@/lib/glass/perf';

type SectionC = React.ComponentType<{ title: string; hint?: string; children: React.ReactNode }>;
/** Frames the meter looks back on. */
const SPAN = 180;
const ms = (n: number) => `${n.toFixed(n < 100 ? 1 : 0)} ms`;

/**
 * Settings → Performance, hidden until the version is clicked seven times: how smoothly this computer draws the app, what
 * New trade and Settings cost, and switches to find out why. Read from this window, shown here, sent nowhere.
 */
export function PerformancePage({ Section, version, onHide }: { Section: SectionC; version: string; onHide: () => void }) {
  const meter = useRef<HTMLCanvasElement>(null);
  const [now, setNow] = useState({ typical: 0, longest: 0, hz: 0 });
  const [gpu, setGpu] = useState<{ name: string; soft: boolean } | null>(null);
  const [glass, setGlass] = useState<WindowGlass>('picture');
  const [off, setOff] = useState<PerfPart[]>([]);
  const [notes, setNotes] = useState<PerfNote[]>([]);
  const [copied, setCopied] = useState<'' | 'yes' | 'no'>('');
  useEffect(() => { const raw = readGraphics(); if (raw) setGpu(graphicsName(raw)); setGlass(windowGlass()); setOff(partsOff()); }, []);
  useEffect(() => { const read = () => setNotes([...perfNotes()]); read(); return onPerfNote(read); }, []);

  // Every frame is timed, but drawn only four times a second: a meter that works hard measures itself.
  useEffect(() => {
    const frames: number[] = [];
    let last = 0, raf = 0;
    const tick = (t: number) => { if (last) { frames.push(t - last); if (frames.length > SPAN) frames.shift(); } last = t; raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    const draw = () => {
      const { typical, longest } = sumUp(frames);
      setNow({ typical, longest, hz: screenHz(frames) });
      const c = meter.current, g = c?.getContext('2d');
      if (!c || !g) return;
      const dpr = window.devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight;
      c.width = w * dpr; c.height = h * dpr; g.scale(dpr, dpr);
      const s = getComputedStyle(c), step = w / SPAN;
      g.fillStyle = s.color;
      // A frame twice as long as the usual one was seen as a stutter: those stand out, the rest are quiet.
      frames.forEach((f, i) => {
        const slow = f > typical * 1.8;
        g.globalAlpha = slow ? 1 : 0.35;
        const b = Math.max(2, Math.min(h, (f / 50) * h));
        g.fillRect((SPAN - frames.length + i) * step, h - b, Math.max(1, step - 1), b);
      });
    };
    const id = window.setInterval(draw, 250);
    return () => { cancelAnimationFrame(raf); window.clearInterval(id); };
  }, []);

  const facts = (): [string, string][] => {
    const root = document.documentElement.dataset;
    return [
      ['Version', version || 'unknown'],
      ['Engine', /Electron\/[\d.]+/.exec(navigator.userAgent)?.[0].replace('/', ' ') ?? 'a browser'],
      ['Graphics card', gpu ? `${gpu.name}${gpu.soft ? ' (drawn by the processor)' : ''}` : 'unknown'],
      ['Window', `${window.innerWidth} × ${window.innerHeight} at ${Math.round((window.devicePixelRatio || 1) * 100)}%`],
      ['Screen', now.hz ? `about ${now.hz} Hz` : 'not measured'],
      ['Processor threads', String(navigator.hardwareConcurrency ?? 'unknown')],
      ['Glass', `${root.glass ?? 'unknown'}, ${currentTier()}, windows: ${glass}`],
      ['Look', `${root.theme ?? 'default'}, wallpaper ${root.wallpaper ?? 'none'}`],
      ['Switched off', off.join(', ') || 'nothing'],
      ['Here, now', `typical frame ${ms(now.typical)}, slowest ${ms(now.longest)}`],
    ];
  };
  const copy = async () => { setCopied(await copyText(perfReport(facts(), notes)) ? 'yes' : 'no'); window.setTimeout(() => setCopied(''), 2500); };
  const flip = (part: PerfPart, on: boolean) => { switchPart(part, !on); setOff(partsOff()); };

  return (
    <div data-performance-page>
      <Section title="Right now" hint="Each bar is one drawn frame; shorter is better. A strong bar took about twice as long as usual: that is a stutter.">
        <canvas ref={meter} className="block h-14 w-full" style={{ color: 'rgb(var(--accent))' }} aria-hidden />
        <dl className="mt-3 grid grid-cols-4 gap-3 text-[11.5px]" data-perf-now>
          {([['Typical frame', now.typical ? ms(now.typical) : '…'], ['Slowest frame', now.longest ? ms(now.longest) : '…'], ['Screen', now.hz ? `${now.hz} Hz` : '…'],
            ['Graphics card', gpu ? gpu.name : '…']] as const).map(([k, v]) => (
            <div key={k} className="min-w-0">
              <dt style={{ color: 'var(--text-dim)' }}>{k}</dt>
              <dd className="mt-0.5 truncate text-[14px] font-semibold tabular-nums" title={v}>{v}</dd>
            </div>
          ))}
        </dl>
        {gpu?.soft && <p className="mt-2 text-[11.5px]" style={{ color: 'rgb(var(--amber))' }}>Windows is drawing the app with the processor, not the graphics card.</p>}
      </Section>

      <Section title="New trade and Settings" hint="Timed by themselves from now on: open and close the two windows and click inside them, then come back here.">
        {notes.length ? (
          <table className="w-full text-left text-[11.5px] tabular-nums" data-perf-notes>
            <thead style={{ color: 'var(--text-dim)' }}><tr>{['What', 'Glass', 'Wait', 'Typical', 'Slowest'].map((h) => <th key={h} className="pb-1 font-medium">{h}</th>)}</tr></thead>
            <tbody>
              {notes.slice(-7).reverse().map((n, i) => (
                <tr key={notes.length - i}><td className="py-0.5">{n.what}</td><td>{n.how}</td><td>{ms(n.wait)}</td><td>{ms(n.typical)}</td><td>{ms(n.longest)}</td></tr>
              ))}
            </tbody>
          </table>
        ) : <p className="text-[11.5px]" style={{ color: 'var(--text-dim)' }}>Nothing timed yet. Open New trade, click around, close it, and come back.</p>}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button onClick={() => void copy()} data-perf-copy title="Version, graphics card, screen and these timings. Nothing about your trades.">{copied === 'yes' ? 'Copied' : copied === 'no' ? 'Could not copy' : 'Copy report'}</Button>
          {!!notes.length && <Button onClick={clearNotes} title="Forget these timings and start again">Clear</Button>}
          <Button onClick={onHide} data-perf-hide title="Seven clicks on the version bring it back">Hide this page</Button>
        </div>
      </Section>

      <Section title="Their glass" hint="Picture: the page behind is drawn once, then only moved. Live: the lens is drawn again with every frame. Before: as it was up to 3.4.326. From the next time a window opens.">
        <div data-perf-glass>
          <Segmented value={glass} options={['picture', 'live', 'old'] as const} onChange={(v) => { setWindowGlass(v); setGlass(v); }}
            labelFor={(v) => ({ picture: 'Picture', live: 'Live', old: 'Before' })[v]} />
        </div>
      </Section>

      <Section title="Switch parts off" hint="To find what is slow here: switch one off, use the app, compare. They come back by themselves when Signature is opened again.">
        <div className="flex flex-wrap gap-2" data-perf-parts>
          {([['lens', 'Bending'], ['blur', 'Blur'], ['wallpaper', 'Moving wallpaper'], ['shadows', 'Shadows']] as const).map(([id, label]) => (
            <TogglePill key={id} checked={!off.includes(id)} label={label} onChange={(on) => flip(id, on)} />
          ))}
        </div>
      </Section>
    </div>
  );
}
