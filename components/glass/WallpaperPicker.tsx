'use client';

import { useEffect, useState } from 'react';
import { usePreferences } from '@/components/shell/PreferencesProvider';
import { WALLPAPERS, WALLPAPER_ABOUT, WALLPAPER_LABEL, type Wallpaper } from '@/lib/glass/wallpaper';
import { keptStill, wallpaperStill } from '@/lib/glass/wallpaperStill';
import { onWallpaperChange, readWallpaper, setWallpaper } from '@/lib/glass/wallpaperStore';

/**
 * The living wallpapers as pictures to choose from, each drawn small in the theme on screen. Choosing one shows it:
 * a photo of your own set as the background would cover it, so it steps aside (it stays in the list to pick again).
 */
export function WallpaperPicker() {
  const { prefs, update } = usePreferences();
  const [wall, setW] = useState<Wallpaper>('both');
  const [stills, setStills] = useState<Partial<Record<Wallpaper, string>>>({});
  useEffect(() => { const sync = () => setW(readWallpaper()); sync(); return onWallpaperChange(sync); }, []);
  // The ones kept from last time at once; any other after the page has slid in, one at a time. Again when the theme changes.
  useEffect(() => {
    let timer = 0;
    const run = () => {
      window.clearTimeout(timer);
      const have = Object.fromEntries(WALLPAPERS.flatMap((w) => { const url = keptStill(w); return url ? [[w, url]] : []; }));
      setStills(have);
      const todo = WALLPAPERS.filter((w) => !have[w] && w !== 'plain' && w !== 'soft');
      const next = () => {
        const w = todo.shift();
        if (!w) return;
        const url = wallpaperStill(w);
        if (url) setStills((s) => ({ ...s, [w]: url }));
        timer = window.setTimeout(next, 60);
      };
      timer = window.setTimeout(next, 450);
    };
    run();
    const theme = new MutationObserver(run);
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-mode'] });
    return () => { window.clearTimeout(timer); theme.disconnect(); };
  }, []);
  const shown = !prefs.background && prefs.glassStyle === 'liquid';
  return (
    <div data-wallpaper-setting={wall}>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(104px,1fr))] gap-2" role="radiogroup" aria-label="Wallpaper">
        {WALLPAPERS.map((w) => {
          const on = wall === w && shown;
          return (
            <button key={w} type="button" role="radio" aria-checked={on} title={WALLPAPER_ABOUT[w]} data-wallpaper-choice={w}
              onClick={() => { setWallpaper(w); if (prefs.background && w !== 'plain') update({ background: null }); }} className="min-w-0 text-left">
              <span className="block h-16 rounded-[calc(14px*var(--rk))] bg-cover bg-center transition-shadow" style={{
                backgroundColor: 'var(--glass-fill-strong)',
                backgroundImage: stills[w] ? `url(${stills[w]})` : w === 'soft' ? 'radial-gradient(circle at 25% 30%, rgb(var(--accent) / .55), transparent 60%), radial-gradient(circle at 80% 75%, rgb(var(--accent) / .3), transparent 60%)' : undefined,
                boxShadow: on ? '0 0 0 2px var(--bg-raised), 0 0 0 4px rgb(var(--accent))' : 'inset 0 0 0 1px var(--glass-stroke)' }} />
              <span className="mt-1 block truncate px-0.5 text-[11.5px]" style={{ color: on ? 'var(--text)' : 'var(--text-dim)', fontWeight: on ? 600 : 400 }}>{WALLPAPER_LABEL[w]}</span>
            </button>
          );
        })}
      </div>
      <p className="mt-1.5 text-[11.5px] leading-snug" style={{ color: 'var(--text-faint)' }}>
        {prefs.background ? 'Your own picture is behind the app now. Choosing one of these shows it instead.' : WALLPAPER_ABOUT[wall]}
        {prefs.glassStyle !== 'liquid' && ' Drawn with Liquid glass only.'} Still with Reduce motion.
      </p>
    </div>
  );
}
