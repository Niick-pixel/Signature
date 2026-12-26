'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { exitQuick, press, spring, springSnappy, springSoft } from '@/lib/motion';
import { Segmented } from '@/components/ui/Segmented';
import { Button } from '@/components/ui/Button';
import { ThemeGrid } from './ThemeGrid';
import { useGlassDrop } from '@/components/glass/useGlassDrop';
import { usePreferences } from './PreferencesProvider';
import { applyTheme, currentTheme, THEMES } from '@/lib/themes';
import {
  ACCENT_PRESETS, ACCENT_NAMES, FONT_CHOICES, FONT_LABEL, FONT_STACK, TEXT_SCALE, TEXT_SIZES, textSizeOf, type Look, type Preferences,
} from '@/lib/preferences';
import { askPicture } from '@/lib/glass/windowPicture';
import { Slider } from '@/components/ui/Slider';
import {
  STUDIO_PRESETS, accentWarning, captureLook, currentParts, lookChanges, lookMatches, lookPatch, presetMatches, presetPatch,
  themeById, type LookParts, type Preset,
} from '@/lib/looks';

/** Opens the studio from anywhere: the theme button's panel, Settings, the L key. */
export const STUDIO_OPEN = 'signature:studio-open';
// The page's picture for its glass is asked for here, whichever button or key opened it (lib/glass/windowPicture).
export const openThemeStudio = () => { void askPicture(); window.dispatchEvent(new Event(STUDIO_OPEN)); };

interface BgFile { name: string; kind: 'image' | 'video' }
const GLASS_LABEL: Record<Preferences['glassStyle'], string> = { liquid: 'Liquid', classic: 'Classic', solid: 'Solid' };

/**
 * The theme studio: every part of how the journal looks, in one window.
 *
 * Each change shows at once, across the whole app behind the window as well
 * as in the sample, because a theme is judged on your own screens rather than
 * on a swatch. What was on screen when the studio opened is kept, so "Put it
 * back" undoes the lot in one click; a starting point or a saved look sets
 * several parts at once. The pieces still live where they always did
 * (Settings → Appearance and Personalization); this gathers them.
 */
export function ThemeStudio() {
  const [open, setOpen] = useState(false);
  // The portal is made the first time the studio is asked for: by then there is a document.
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    const on = () => { setMounted(true); setOpen(true); };
    window.addEventListener(STUDIO_OPEN, on);
    return () => window.removeEventListener(STUDIO_OPEN, on);
  }, []);
  // With Liquid glass it opens as a drop out of what was pressed (the rail's theme button, the T grid's
  // Theme studio row) and closes back into it, as every window does (components/glass/useGlassDrop).
  const drop = useGlassDrop(open, {});
  if (!mounted) return null;
  return createPortal(<AnimatePresence>{open && <Studio onClose={() => setOpen(false)} drop={drop} />}</AnimatePresence>, document.body);
}

function Studio({ onClose, drop }: { onClose: () => void; drop: ReturnType<typeof useGlassDrop> }) {
  const { prefs, update } = usePreferences();
  const [themeId, setThemeId] = useState(() => currentTheme().id);
  useEffect(() => {
    const on = (e: Event) => setThemeId((e as CustomEvent<string>).detail);
    window.addEventListener('signature:theme', on);
    return () => window.removeEventListener('signature:theme', on);
  }, []);

  // The look can change while it is open: only Liquid glass is its own surface, Classic and Solid need one under the words.
  const clear = drop.liquid && prefs.glassStyle === 'liquid';
  const now = currentParts(prefs, themeId);
  // What was on screen when the studio opened: "Put it back" returns to it.
  const [start] = useState(() => now);
  const changed = lookChanges(start, now);
  const setLook = useCallback((l: LookParts, origin?: { x: number; y: number }) => {
    applyTheme(l.theme, origin);
    update(lookPatch(l));
  }, [update]);
  const setPreset = (p: Preset, origin?: { x: number; y: number }) => { applyTheme(p.theme, origin); update(presetPatch(p)); };

  // Escape closes, keeping what is on screen, as Settings does: every change is already saved.
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      e.preventDefault(); onClose();
    };
    window.addEventListener('keydown', key);
    const id = window.setTimeout(() => box.current?.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]')?.focus(), 80);
    return () => { window.removeEventListener('keydown', key); window.clearTimeout(id); };
  }, [onClose]);

  const [files, setFiles] = useState<BgFile[]>([]);
  useEffect(() => { fetch('/api/backgrounds').then((r) => r.json()).then((j) => setFiles(j.files ?? [])).catch(() => {}); }, []);

  const theme = themeById(themeId) ?? THEMES[0];
  const warning = accentWarning(prefs.accent, theme);
  const at = (e: React.MouseEvent) => ({ x: e.clientX, y: e.clientY });

  return (
    <>
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: exitQuick }} transition={spring}
        onClick={onClose} className="fixed inset-0 z-[69]" data-scrim={drop.liquid ? 'glass' : ''}
        style={{ background: drop.liquid ? 'var(--lg-scrim)' : 'rgba(0,0,0,0.28)' }} />
      <motion.div ref={(n: HTMLDivElement | null) => { box.current = n; drop.attach(n); }} {...drop.liquidProps}
        initial={drop.liquid ? false : { opacity: 0, y: 14, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={drop.liquid ? drop.exit : { opacity: 0, y: 8, scale: 0.98, transition: exitQuick }} transition={springSoft}
        role="dialog" aria-modal="true" aria-label="Theme studio" data-theme-studio
        className={`fixed inset-0 z-[70] m-auto flex h-[min(45rem,92vh)] w-[min(72rem,95vw)] flex-col overflow-hidden rounded-[calc(24px*var(--rk))] ${clear ? '' : 'border'}`}
        style={clear ? undefined : { background: 'var(--bg-raised)', borderColor: 'var(--glass-stroke)', boxShadow: 'var(--shadow-panel)' }}>

        <header className="flex items-center gap-4 border-b px-6 py-3" style={{ borderColor: 'var(--glass-stroke)' }}>
          <div className="min-w-0 flex-1">
            <h2 className="text-[16px] font-semibold tracking-tight">Theme studio</h2>
            <p className="truncate text-[11.5px]" style={{ color: 'var(--text-faint)' }} data-studio-changed={changed.join(',')}>
              {changed.length
                ? <>Changed since you opened it: {changed.join(', ')}. Everything shows at once, behind this window too.</>
                : 'Every change shows at once, across the app behind this window too, and is kept the moment you make it.'}
            </p>
          </div>
          <AnimatePresence>
            {changed.length > 0 && (
              <motion.span initial={{ opacity: 0, x: 6 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 6, transition: exitQuick }} transition={springSnappy}>
                <Button onClick={() => setLook(start)} data-studio-undo title="Back to how it looked when you opened the studio">Put it back</Button>
              </motion.span>
            )}
          </AnimatePresence>
          <Button variant="primary" onClick={onClose} title="Keep it (Esc)">Done</Button>
        </header>

        <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
          {/* —— The parts, one under the other. —— */}
          <div className="min-h-0 space-y-4 overflow-y-auto border-r px-6 py-4" style={{ borderColor: 'var(--glass-stroke)' }} data-studio-controls>
            <Part label="Starting points" hint="A theme with the glass, type and accent that suit it. Your size and background stay.">
              <div className="grid grid-cols-3 gap-2" data-studio-presets>
                {STUDIO_PRESETS.map((p) => {
                  const on = presetMatches(p, now);
                  const t = themeById(p.theme)!.preview;
                  return (
                    <motion.button key={p.id} type="button" whileTap={press} transition={springSnappy} onClick={(e) => setPreset(p, at(e))}
                      aria-pressed={on} data-studio-preset={p.id}
                      className="flex items-center gap-2.5 rounded-[calc(14px*var(--rk))] border p-2 text-left"
                      style={{ borderColor: on ? 'rgb(var(--accent) / 0.7)' : 'var(--glass-stroke)', background: on ? 'rgb(var(--accent) / 0.08)' : 'transparent' }}>
                      <span aria-hidden className="relative size-8 shrink-0 overflow-hidden" style={{ background: t.bg, borderRadius: Math.max(4, t.radius * 0.7), border: `1px solid ${t.stroke}` }}>
                        <span className="absolute inset-x-1.5 top-1.5 h-2.5" style={{ background: t.raised, borderRadius: 2 }} />
                        <span className="absolute bottom-1.5 left-1.5 h-1.5 w-3 rounded-full" style={{ background: t.accent }} />
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-[12px] font-semibold" style={{ fontFamily: p.font === 'theme' ? undefined : FONT_STACK[p.font] }}>{p.name}</span>
                        <span className="block truncate text-[10.5px]" style={{ color: 'var(--text-faint)' }}>{p.line}</span>
                      </span>
                    </motion.button>
                  );
                })}
              </div>
            </Part>

            <Part label="Theme" hint={theme.blurb}>
              <ThemeGrid compact cols={5} />
            </Part>

            <Part label="Accent" hint="Links, the active tab, focus rings. Never the colour of a win or a loss.">
              <div className="flex items-center gap-3" data-studio-accents>
                <button type="button" onClick={() => update({ accent: null })} className="ui-chip shrink-0"
                  aria-pressed={!prefs.accent} style={{ borderColor: !prefs.accent ? 'rgb(var(--accent))' : 'var(--glass-stroke)' }}>The theme&apos;s</button>
                <div className="grid gap-1" style={{ gridTemplateColumns: 'repeat(16, 20px)' }}>
                  {ACCENT_PRESETS.map((c) => (
                    <button key={c} type="button" onClick={() => update({ accent: c })} aria-label={`Accent ${ACCENT_NAMES[c] ?? c}`} title={ACCENT_NAMES[c]} aria-pressed={prefs.accent === c}
                      className="size-5 rounded-full border-2" style={{ background: c, borderColor: prefs.accent?.toLowerCase() === c ? 'var(--text)' : 'transparent' }} />
                  ))}
                  <label className="col-span-8 flex items-center gap-1.5 pl-1 text-[11px]" style={{ color: 'var(--text-faint)' }}>Any
                    <input type="color" value={prefs.accent ?? theme.preview.accent} onChange={(e) => update({ accent: e.target.value })} aria-label="Custom accent"
                      className="h-5 w-8 cursor-pointer rounded border-0 bg-transparent" /></label>
                </div>
              </div>
              {warning && <p className="mt-1.5 text-[11px] leading-snug" style={{ color: 'rgb(var(--grade-c))' }} data-studio-accent-warning>{warning}</p>}
            </Part>

            <div className="grid grid-cols-2 gap-4">
              <Part label="Glass" hint={{ liquid: 'Frosted, catching the light', classic: 'Each theme as drawn', solid: 'Flat and opaque, the calmest' }[prefs.glassStyle]}>
                <Segmented<Preferences['glassStyle']> value={prefs.glassStyle} onChange={(glassStyle) => update({ glassStyle })}
                  options={['liquid', 'classic', 'solid']} labelFor={(v) => GLASS_LABEL[v]} compact />
              </Part>
              <Part label="Size" hint="Every bit of text, everywhere">
                <Segmented value={textSizeOf(prefs.textScale)} onChange={(s) => update({ textScale: TEXT_SCALE[s] })} options={TEXT_SIZES} compact />
              </Part>
            </div>

            <Part label="Type" hint="Faces already on this computer, so nothing is downloaded">
              <div className="flex gap-1" data-studio-fonts>
                {FONT_CHOICES.map((f) => (
                  <button key={f} type="button" onClick={() => update({ font: f })} aria-pressed={prefs.font === f} data-studio-font={f}
                    className="min-w-0 truncate whitespace-nowrap rounded-[calc(10px*var(--rk))] border px-2 py-1 text-[11.5px]"
                    style={{ borderColor: prefs.font === f ? 'rgb(var(--accent))' : 'var(--glass-stroke)', fontFamily: f === 'theme' ? undefined : FONT_STACK[f] }}>
                    {FONT_LABEL[f]} <span style={{ color: 'var(--text-faint)' }}>1.5R</span>
                  </button>
                ))}
              </div>
            </Part>

          </div>

          {/* —— The sample, and the looks you keep. —— */}
          <div className="flex min-h-0 flex-col gap-4 px-6 py-4">
            <Sample themeName={theme.name} background={prefs.background} veil={prefs.bgDim} />
            <Part label="Background" hint="Photos and loops from Settings → Personalization.">
              <div className="flex flex-wrap items-center gap-2" data-studio-backgrounds={files.length}>
                <button type="button" onClick={() => update({ background: null })} aria-pressed={!prefs.background}
                  className="grid h-10 w-16 place-items-center rounded-[calc(10px*var(--rk))] border text-[10.5px]"
                  style={{ borderColor: !prefs.background ? 'rgb(var(--accent))' : 'var(--glass-stroke)', color: 'var(--text-faint)' }}>None</button>
                {files.map((f) => (
                  <button key={f.name} type="button" onClick={() => update({ background: { name: f.name, kind: f.kind } })} aria-label="Use this background"
                    aria-pressed={prefs.background?.name === f.name} className="block h-10 w-16 overflow-hidden rounded-[calc(10px*var(--rk))] border-2"
                    style={{ borderColor: prefs.background?.name === f.name ? 'rgb(var(--accent))' : 'transparent' }}>
                    {f.kind === 'video'
                      ? <video src={`/api/backgrounds/${f.name}`} muted preload="metadata" className="size-full object-cover" />
                      : <img src={`/api/backgrounds/${f.name}`} alt="" className="size-full object-cover" />}
                  </button>
                ))}
                {prefs.background && (
                  <label className="flex min-w-[12rem] flex-1 items-center gap-2 text-[11px]" style={{ color: 'var(--text-faint)' }}>
                    Veil <Slider min={0} max={90} step={5} value={prefs.bgDim} onChange={(e) => update({ bgDim: Number(e.target.value) })} aria-label="Veil" className="flex-1" />
                    <span className="w-8 tabular-nums">{prefs.bgDim}%</span>
                  </label>
                )}
              </div>
            </Part>
            <Looks now={now} onApply={setLook} />
          </div>
        </div>
      </motion.div>
    </>
  );
}

function Part({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <section>
      <div className="mb-1.5 flex items-baseline gap-2">
        <h3 className="shrink-0 text-[10.5px] font-semibold uppercase tracking-[0.08em]" style={{ color: 'var(--text-faint)' }}>{label}</h3>
        {hint && <p className="min-w-0 truncate text-[11px]" style={{ color: 'var(--text-faint)', opacity: 0.85 }} title={hint}>{hint}</p>}
      </div>
      {children}
    </section>
  );
}

/**
 * A corner of the journal, drawn with whatever is on screen now: the ground,
 * a glass card over light, a heading, money in the win and loss colours, a
 * line in the accent, a grade. Every colour is the live variable, so it can
 * never disagree with the app behind it.
 */
function Sample({ themeName, background, veil }: { themeName: string; background: Preferences['background']; veil: number }) {
  const line = 'M0 34 L14 30 L28 32 L42 22 L56 25 L70 16 L84 19 L98 9 L112 12 L126 4';
  return (
    <div className="relative shrink-0 overflow-hidden rounded-[calc(18px*var(--rk))] border p-4" style={{ background: 'var(--bg)', borderColor: 'var(--glass-stroke)' }}
      aria-label={`A sample of the ${themeName} look`} role="img" data-studio-sample>
      {background?.kind === 'image' && (
        <>
          <img src={`/api/backgrounds/${background.name}`} alt="" className="absolute inset-0 size-full object-cover" />
          <div className="absolute inset-0" style={{ background: 'var(--bg)', opacity: veil / 100 }} />
        </>
      )}
      {/* Light for the glass to catch. */}
      <div className="absolute -left-6 top-2 size-28 rounded-full" style={{ background: 'rgb(var(--accent) / 0.35)', filter: 'blur(18px)' }} aria-hidden />
      <div className="absolute -right-4 bottom-0 size-24 rounded-full" style={{ background: 'rgb(var(--outcome-win) / 0.28)', filter: 'blur(18px)' }} aria-hidden />

      <div className="relative grid grid-cols-[1.4fr_1fr] gap-3">
        <div className="glass rounded-[calc(14px*var(--rk))] p-3.5">
          <div className="text-[10px] font-semibold uppercase tracking-[0.08em]" style={{ color: 'var(--text-faint)' }}>This week</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-[22px] font-semibold tabular-nums" style={{ fontFamily: 'var(--font-display)', color: 'rgb(var(--outcome-win))' }}>+$1,240</span>
            <span className="text-[11.5px] tabular-nums" style={{ color: 'var(--text-dim)' }}>+3.1R</span>
          </div>
          <svg viewBox="0 0 126 38" className="mt-2 h-10 w-full" preserveAspectRatio="none" aria-hidden>
            <path d={`${line} L126 38 L0 38 Z`} fill="rgb(var(--accent) / 0.14)" />
            <path d={line} fill="none" stroke="rgb(var(--accent))" strokeWidth="1.6" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          </svg>
          <div className="mt-2 flex items-center gap-1.5 text-[10.5px] font-medium">
            <span className="rounded-full px-2 py-0.5" style={{ background: 'rgb(var(--outcome-win) / 0.14)', color: 'rgb(var(--outcome-win))' }}>3 wins</span>
            <span className="rounded-full px-2 py-0.5" style={{ background: 'rgb(var(--outcome-loss) / 0.14)', color: 'rgb(var(--outcome-loss))' }}>1 loss</span>
            <span className="ml-auto underline underline-offset-2" style={{ color: 'rgb(var(--accent))' }}>Open the week</span>
          </div>
        </div>
        <div className="flex flex-col gap-3">
          <div className="glass rounded-[calc(14px*var(--rk))] p-3">
            <div className="text-[10px] font-semibold uppercase tracking-[0.08em]" style={{ color: 'var(--text-faint)' }}>Last trade</div>
            <div className="mt-1 flex items-center justify-between">
              <span className="text-[14px] font-semibold" style={{ fontFamily: 'var(--font-display)' }}>NQ long</span>
              <span className="grid size-6 place-items-center rounded-full text-[10.5px] font-bold" style={{ background: 'rgb(var(--grade-a) / 0.16)', color: 'rgb(var(--grade-a))' }}>A</span>
            </div>
            <div className="mt-0.5 text-[11px] tabular-nums" style={{ color: 'rgb(var(--outcome-loss))' }}>−$310 · −1R</div>
          </div>
          <div className="glass flex items-center gap-2 rounded-[calc(14px*var(--rk))] px-3 py-2">
            <span className="size-2 rounded-full" style={{ background: 'rgb(var(--accent))' }} />
            <span className="text-[11.5px]">Rules kept <b className="tabular-nums">9 / 10</b></span>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Your saved looks: one click puts a whole look back; the current one is marked. */
function Looks({ now, onApply }: { now: Required<LookParts>; onApply: (l: LookParts, origin?: { x: number; y: number }) => void }) {
  const { prefs, update } = usePreferences();
  const [name, setName] = useState('');
  const looks = prefs.looks;
  const matching = useMemo(() => looks.find((l) => lookMatches(l, now))?.id ?? null, [looks, now]);
  const save = () => {
    const look: Look = captureLook(prefs, now.theme, name, crypto.randomUUID());
    update({ looks: [...looks, look] }); setName('');
  };
  return (
    <section className="flex min-h-0 flex-1 flex-col">
      <div className="mb-1.5 flex items-baseline gap-2">
        <h3 className="text-[10.5px] font-semibold uppercase tracking-[0.08em]" style={{ color: 'var(--text-faint)' }}>Your looks</h3>
        <p className="truncate text-[11px]" style={{ color: 'var(--text-faint)', opacity: 0.85 }}>Theme, accent, glass, type, size and background, together</p>
      </div>
      <ul className="min-h-0 flex-1 space-y-1 overflow-y-auto" data-studio-looks={looks.length}>
        {!looks.length && (
          <li className="rounded-[calc(10px*var(--rk))] border border-dashed px-3 py-2.5 text-[11.5px] leading-snug" style={{ borderColor: 'var(--glass-stroke)', color: 'var(--text-faint)' }}>
            None saved yet. Get the screen how you like it, name it below, and it is one click away from then on — a light one for the morning, a dark one for the evening review.
          </li>
        )}
        <AnimatePresence initial={false}>
          {looks.map((l) => {
            const t = themeById(l.theme);
            const on = matching === l.id;
            return (
              <motion.li key={l.id} layout initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, transition: exitQuick }} transition={springSnappy}
                className="group flex items-center gap-2 rounded-[calc(10px*var(--rk))] border px-2 py-1.5 text-[12px]" data-studio-look={l.name}
                style={{ borderColor: on ? 'rgb(var(--accent) / 0.6)' : 'var(--glass-stroke)', background: on ? 'rgb(var(--accent) / 0.07)' : 'transparent' }}>
                <span aria-hidden className="size-4 shrink-0 rounded-full border" style={{ background: t?.preview.bg ?? 'gray', borderColor: t?.preview.stroke,
                  boxShadow: `inset -5px 0 0 ${l.accent ?? t?.preview.accent ?? 'gray'}` }} />
                <button type="button" className="min-w-0 flex-1 truncate text-left" onClick={(e) => onApply(l, { x: e.clientX, y: e.clientY })} title="Put this look on">
                  <span className="font-medium">{l.name}</span>{' '}
                  <span style={{ color: 'var(--text-faint)' }}>· {t?.name ?? l.theme}{l.font !== 'theme' ? ` · ${FONT_LABEL[l.font]}` : ''}{l.glass ? ` · ${GLASS_LABEL[l.glass]}` : ''}{l.background ? ' · background' : ''}</span>
                </button>
                {on
                  ? <span className="text-[10.5px] font-medium" style={{ color: 'rgb(var(--accent))' }}>On now</span>
                  : <button type="button" onClick={(e) => onApply(l, { x: e.clientX, y: e.clientY })} className="text-[11px] font-medium" style={{ color: 'rgb(var(--accent))' }}>Put on</button>}
                <button type="button" aria-label={`Delete ${l.name}`} onClick={() => update({ looks: looks.filter((x) => x.id !== l.id) })}
                  className="opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100" style={{ color: 'var(--text-faint)' }}>✕</button>
              </motion.li>
            );
          })}
        </AnimatePresence>
      </ul>
      <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder={matching ? 'This look is saved already' : 'Name this look'} aria-label="Look name" maxLength={40}
          className="min-w-0 flex-1 rounded-[calc(10px*var(--rk))] border px-2.5 py-1.5 text-[12px] outline-none" style={{ borderColor: 'var(--glass-stroke)', background: 'var(--glass-fill)', color: 'var(--text)' }} />
        <Button type="submit" data-studio-save disabled={!!matching} title={matching ? 'What is on screen is one of your looks already' : 'Keep what is on screen as a look'}>Save this look</Button>
      </form>
    </section>
  );
}
