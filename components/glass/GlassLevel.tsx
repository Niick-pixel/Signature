'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { navigate } from '@/lib/nav';
import { TIER_LABEL, tierFor, type GlassTier, type Measurement, type TierChoice } from '@/lib/glass/tier';
import { currentTier, onTierChange, readChoice, readMeasure, setChoice } from '@/lib/glass/tierStore';
import { graphicsName } from '@/lib/glass/graphics';
import { WallpaperPicker } from './WallpaperPicker';

const CHOICES: { id: TierChoice; label: string }[] = [
  { id: 'auto', label: 'Auto' }, { id: 'full', label: 'Full' }, { id: 'lens', label: 'Lens' }, { id: 'frost', label: 'Frost' }, { id: 'solid', label: 'Solid' },
];

/** Asks this window which card draws it. */
function readGraphics(): string | null {
  const gl = document.createElement('canvas').getContext('webgl');
  const info = gl?.getExtension('WEBGL_debug_renderer_info');
  const raw = gl && info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : null;
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  return raw;
}

/** Settings → Appearance → Glass, under the Liquid choice: how much glass this machine draws (lib/glass/tier). */
export function GlassLevel({ onOpenLab }: { onOpenLab?: () => void }) {
  const [choice, setC] = useState<TierChoice>('auto');
  const [measured, setM] = useState<Measurement | null>(null);
  const [tier, setT] = useState<GlassTier>('full');
  const [gpu, setGpu] = useState<{ name: string; soft: boolean } | null>(null);
  useEffect(() => { const raw = readGraphics(); if (raw) setGpu(graphicsName(raw)); }, []);
  useEffect(() => {
    const sync = () => { setC(readChoice()); setM(readMeasure()); setT(currentTier()); };
    sync();
    return onTierChange(sync);
  }, []);
  return (
    <div className="mt-3 max-w-[30rem] space-y-2" data-glass-level={tier}>
      <div className="flex items-center gap-3">
        <span className="text-[12px] font-medium">Refraction</span>
        <div className="flex gap-1 rounded-full p-0.5" role="radiogroup" aria-label="Glass level" style={{ background: 'var(--glass-fill)', border: '1px solid var(--glass-stroke)' }}>
          {CHOICES.map((c) => (
            <button key={c.id} type="button" role="radio" aria-checked={choice === c.id} onClick={() => setChoice(c.id)} data-glass-level-choice={c.id}
              className="rounded-full px-2.5 py-1 text-[11.5px] font-medium"
              style={choice === c.id ? { background: 'rgb(var(--accent))', color: 'var(--on-accent)' } : { color: 'var(--text-dim)' }}>{c.label}</button>
          ))}
        </div>
      </div>
      <p className="text-[11px] leading-snug" style={{ color: 'var(--text-faint)' }}>
        Drawing now: {TIER_LABEL[tier]}.{' '}
        {measured
          ? <>Measured {measured.fps.toFixed(0)} fps on this machine, enough for {TIER_LABEL[tierFor(measured)].split(':')[0]}.</>
          : <>Not measured on this machine yet: the Glass Lab measures it in five seconds.</>}
        {' '}Set per machine, never in your journal.
      </p>
      {gpu && (
        <p className="text-[11px] leading-snug" style={{ color: gpu.soft ? 'rgb(var(--amber))' : 'var(--text-faint)' }} data-graphics={gpu.soft ? 'soft' : 'card'}>
          {gpu.soft ? <>Drawn by the processor, not a graphics card ({gpu.name}): that is slow at any level but Solid.</> : <>Drawn by: {gpu.name}.</>}
        </p>
      )}
      <div className="space-y-1.5 pt-1">
        <span className="text-[12px] font-medium">Wallpaper</span>
        <WallpaperPicker />
      </div>
      <Button data-open-glass-lab onClick={() => { onOpenLab?.(); navigate('/lab/glass'); }}>Open the Glass Lab</Button>
    </div>
  );
}
