'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { navigate } from '@/lib/nav';
import { TIER_LABEL, tierFor, type GlassTier, type Measurement, type TierChoice } from '@/lib/glass/tier';
import { currentTier, onTierChange, readChoice, readMeasure, setChoice } from '@/lib/glass/tierStore';
import { WALLPAPERS, WALLPAPER_LABEL, type Wallpaper } from '@/lib/glass/wallpaper';
import { onWallpaperChange, readWallpaper, setWallpaper } from '@/lib/glass/wallpaperStore';

const CHOICES: { id: TierChoice; label: string }[] = [
  { id: 'auto', label: 'Auto' }, { id: 'full', label: 'Full' }, { id: 'lens', label: 'Lens' }, { id: 'frost', label: 'Frost' }, { id: 'solid', label: 'Solid' },
];

/** Settings → Appearance → Glass, under the Liquid choice: how much glass this machine draws (lib/glass/tier). */
export function GlassLevel({ onOpenLab }: { onOpenLab?: () => void }) {
  const [choice, setC] = useState<TierChoice>('auto');
  const [measured, setM] = useState<Measurement | null>(null);
  const [tier, setT] = useState<GlassTier>('full');
  const [wall, setW] = useState<Wallpaper>('ribbon');
  useEffect(() => {
    const sync = () => { setC(readChoice()); setM(readMeasure()); setT(currentTier()); };
    sync();
    return onTierChange(sync);
  }, []);
  useEffect(() => {
    const sync = () => setW(readWallpaper());
    sync();
    return onWallpaperChange(sync);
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
      <div className="flex flex-wrap items-center gap-3 pt-1" data-wallpaper-setting={wall}>
        <span className="text-[12px] font-medium">Wallpaper</span>
        <div className="flex flex-wrap gap-1 rounded-full p-0.5" role="radiogroup" aria-label="Wallpaper" style={{ background: 'var(--glass-fill)', border: '1px solid var(--glass-stroke)' }}>
          {WALLPAPERS.map((w) => (
            <button key={w} type="button" role="radio" aria-checked={wall === w} onClick={() => setWallpaper(w)} data-wallpaper-choice={w}
              className="rounded-full px-2.5 py-1 text-[11.5px] font-medium"
              style={wall === w ? { background: 'rgb(var(--accent))', color: 'var(--on-accent)' } : { color: 'var(--text-dim)' }}>{WALLPAPER_LABEL[w]}</button>
          ))}
        </div>
      </div>
      <p className="text-[11px] leading-snug" style={{ color: 'var(--text-faint)' }}>
        {wall === 'soft' ? 'Your accent and one neighbouring colour, drifting slowly. The calmest one that still gives the glass something to bend.'
          : wall === 'both' ? 'The two take turns, ten minutes each, with a slow fade between them.'
          : wall === 'ribbon' ? 'A sheet of glass turning slowly on itself, in your theme’s colours.'
          : wall === 'waves' ? 'Broad sheets sliding over each other, in your theme’s colours.'
          : wall === 'silk' ? 'Slow folds of cloth, in your theme’s colours.'
          : wall === 'session' ? 'Light that follows the trading day: Asia, London, the New York morning, lunch and the afternoon.'
          : wall === 'discipline' ? 'A glow that follows your plan: calmer as the prep fills in and the rules hold. It never looks at the P&L.'
          : 'Nothing behind the glass.'}
        {' '}Not behind the whiteboard or your own background; still with Reduce motion.
      </p>
      <Button data-open-glass-lab onClick={() => { onOpenLab?.(); navigate('/lab/glass'); }}>Open the Glass Lab</Button>
    </div>
  );
}
