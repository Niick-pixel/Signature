'use client';

import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { press, spring, springSoft } from '@/lib/motion';
import { currentTheme } from '@/lib/themes';
import { ThemeGrid } from './ThemeGrid';
import { THEME_TOGGLE } from './Shortcuts';
import { usePreferences } from './PreferencesProvider';
import { RAIL_ROW, railRowStyle } from './railRow';
import { openThemeStudio } from './ThemeStudio';
import { useGlassDrop } from '@/components/glass/useGlassDrop';
import { useCloseOnMove } from './useCloseOnMove';

/**
 * The theme button: opens the Theme studio. T still opens the quick grid of six, right where it sits.
 *
 * It used to flip between light and dark. With six themes a flip no longer
 * describes the choice, so it opens a panel of previews instead. The
 * window-button strip is painted by the shell, not by CSS, so it is told the
 * current theme's colours on load as well as on every change.
 */
export function ThemeToggle() {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<'light' | 'dark'>('light');
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  // The quick grid (T) drops out of the theme button, as every menu.
  const { attach: dropAttach, liquid: dropLiquid, liquidProps: dropProps, exit: dropExit } = useGlassDrop(open, { kind: 'menu', from: button });

  useEffect(() => {
    const t = currentTheme();
    setMode(t.mode);
    window.signature?.setTitleBarTheme(t.chrome);
    const on = () => setMode(currentTheme().mode);
    window.addEventListener('signature:theme', on);
    return () => window.removeEventListener('signature:theme', on);
  }, []);

  // T opens it from the keyboard, with focus on the current theme so the
  // arrow keys and Enter can pick another without the mouse.
  useEffect(() => {
    const toggle = () => setOpen((o) => !o);
    window.addEventListener(THEME_TOGGLE, toggle);
    return () => window.removeEventListener(THEME_TOGGLE, toggle);
  }, []);
  useEffect(() => {
    if (!open) return;
    const id = window.setTimeout(() => {
      wrap.current?.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]')?.focus();
    }, 60);
    return () => window.clearTimeout(id);
  }, [open]);

  // Outside click and Escape close it.
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); setOpen(false); } };
    document.addEventListener('mousedown', away);
    window.addEventListener('keydown', key);
    return () => { document.removeEventListener('mousedown', away); window.removeEventListener('keydown', key); };
  }, [open]);

  useCloseOnMove(open, () => setOpen(false));

  const dark = mode === 'dark';
  // With the side menu: a row shaped like the tabs above it, the name beside the icon.
  const { prefs } = usePreferences();
  const rail = prefs.nav === 'side';

  return (
    <div ref={wrap} className={rail ? "relative w-full" : "relative"}>
      <AnimatePresence>
        {open && (
          <motion.div
            ref={dropAttach} {...dropProps}
            // Marked as a dialog so screen-level Escape handlers leave it be.
            role="dialog"
            aria-modal="true"
            aria-label="Theme"
            initial={dropLiquid ? false : { opacity: 0, y: 10, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={dropLiquid ? dropExit : { opacity: 0, y: 6, scale: 0.97, transition: { duration: 0.12 } }}
            transition={springSoft}
            style={dropLiquid ? { ['--lg-tint' as string]: 'var(--lg-menu-tint)' } : { transformOrigin: 'bottom left' }}
            className={`${dropLiquid ? '' : 'glass '}absolute bottom-full left-0 z-50 mb-3 w-[21rem] rounded-[calc(18px*var(--rk))] p-3.5`}
          >
            <p className="mb-2.5 h-[17px] px-0.5 text-[11px] font-medium uppercase tracking-[0.07em]" style={{ color: 'var(--text-faint)' }}>
              Theme
            </p>
            <ThemeGrid compact />
            <button type="button" onClick={() => { setOpen(false); openThemeStudio(); }} data-open-studio
              className="mt-3 flex w-full items-center justify-between rounded-[calc(14px*var(--rk))] border px-3 py-2 text-left text-[12px] font-medium"
              style={{ borderColor: 'var(--glass-stroke)', color: 'rgb(var(--accent))' }}
              title="Theme, accent, glass, type, size and background in one window, with looks you can save (L)">
              <span>Theme studio <span className="font-normal" style={{ color: 'var(--text-faint)' }}>· accent, glass, type, saved looks</span></span>
              <span aria-hidden>→</span>
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <motion.button
        ref={button}
        type="button"
        // A click opens the Theme studio itself (theme, accent, glass, type, saved looks); the quick
        // grid of six stays on T for switching from the keyboard.
        onClick={() => { setOpen(false); openThemeStudio(); }}
        whileTap={press}
        whileHover={{ y: -1 }}
        transition={spring}
        aria-label="Open the theme studio"
        aria-haspopup="dialog"
        title="Theme studio — theme, accent, glass, type and saved looks (T for the quick picker)"
        className={rail ? RAIL_ROW : 'glass lg-card grid size-[34px] place-items-center rounded-full'}
        style={rail ? railRowStyle(open) : { color: 'var(--text-dim)' }}
        data-rail-bottom={rail ? 'theme' : undefined}
      >
        <motion.svg
          key={mode}
          width={rail ? 20 : 16} height={rail ? 20 : 16} viewBox="0 0 16 16" fill="none" aria-hidden className="shrink-0"
          initial={{ scale: 0.5, rotate: -60, opacity: 0 }}
          animate={{ scale: 1, rotate: 0, opacity: 1 }}
          transition={spring}
        >
          {dark ? (
            <path d="M13.2 9.6A5.6 5.6 0 016.4 2.8a5.6 5.6 0 106.8 6.8z"
              stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
          ) : (
            <>
              <circle cx="8" cy="8" r="3.1" stroke="currentColor" strokeWidth="1.3" />
              <path d="M8 1v1.6M8 13.4V15M15 8h-1.6M2.6 8H1M12.9 3.1l-1.1 1.1M4.2 11.8l-1.1 1.1M12.9 12.9l-1.1-1.1M4.2 4.2L3.1 3.1"
                stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
            </>
          )}
        </motion.svg>
        {rail && <span className="truncate text-[13px] font-medium" data-rail-label aria-hidden={!prefs.railLabels}>Theme</span>}
      </motion.button>
    </div>
  );
}
