'use client';

import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { MotionConfig } from 'framer-motion';
import {
  DEFAULT_PREFERENCES, applyPreferences, readPreferences, stepTextScale, writePreferences,
  type Preferences,
} from '@/lib/preferences';
import { CALENDAR_FILTER_COOKIE, calendarFilter } from '@/lib/calendarFilter';
import { restoreTheme } from '@/lib/themes';

interface Ctx {
  prefs: Preferences;
  update: (patch: Partial<Preferences>) => void;
  reset: () => void;
}

const PreferencesContext = createContext<Ctx>({
  prefs: DEFAULT_PREFERENCES,
  update: () => {},
  reset: () => {},
});

export function usePreferences() {
  return useContext(PreferencesContext);
}

export function PreferencesProvider({ children }: { children: React.ReactNode }) {
  const [prefs, setPrefs] = useState<Preferences>(DEFAULT_PREFERENCES);
  const loaded = useRef(false);
  // The latest preferences, for an update called through a closure from an earlier render (an effect's []):
  // it must merge into what is current, never into the defaults it was created with.
  const latest = useRef(prefs);
  useEffect(() => { latest.current = prefs; }, [prefs]);

  // Before paint, so a page React had to rebuild never shows the default theme.
  useLayoutEffect(() => { if (restoreTheme()) applyPreferences(readPreferences()); }, []);

  // Everything rendered after this point arrived by navigation, not with the
  // page — see CountUp, which only counts figures that arrive.
  useEffect(() => { window.__signatureHydrated = true; }, []);

  useEffect(() => {
    const stored = readPreferences();
    loaded.current = true;
    latest.current = stored;
    setPrefs(stored);
    applyPreferences(stored);

    // Preferences change from a panel that may be on a different screen; the
    // event keeps every mounted view in step without prop-drilling.
    const onExternal = (e: Event) => setPrefs((e as CustomEvent<Preferences>).detail);
    window.addEventListener('signature:preferences', onExternal);
    // View → Larger / Smaller / Normal Text Size (Ctrl = / - / 0) step the
    // Text size here, where it is stored.
    const offTextSize = window.signature?.display?.onTextSize((step) => {
      const current = readPreferences();
      const next = { ...current, textScale: stepTextScale(current.textScale, step) };
      setPrefs(next);
      writePreferences(next);
    });
    return () => {
      window.removeEventListener('signature:preferences', onExternal);
      offTextSize?.();
    };
  }, []);

  // The journal's filter, where the server can read it: the Calendar is drawn with it the first time (lib/calendarFilter).
  useEffect(() => {
    const p = readPreferences();
    document.cookie = `${CALENDAR_FILTER_COOKIE}=${encodeURIComponent(new URLSearchParams(calendarFilter(p.dashAccounts, p.dashWorld, p.dashFilters)).toString())}; path=/; max-age=31536000; samesite=lax`;
  }, [prefs.dashAccounts, prefs.dashWorld, prefs.dashFilters]);

  const update = (patch: Partial<Preferences>) => {
    // Before the stored preferences are read (a child's first effect runs before this provider's), start from what
    // is stored, not from the defaults — else an early update would write the defaults over every saved choice.
    const base = loaded.current ? latest.current : readPreferences();
    const next = { ...base, ...patch };
    latest.current = next;
    setPrefs(next);
    writePreferences(next);
  };

  const reset = () => {
    setPrefs(DEFAULT_PREFERENCES);
    writePreferences(DEFAULT_PREFERENCES);
  };

  return (
    <PreferencesContext.Provider value={{ prefs, update, reset }}>
      {/* One switch for every Framer animation: the Reduce motion setting, or
          the operating system's own reduce-motion setting when it is off. */}
      {/* Settings → Reduce motion decides — not the OS, which says "reduce" whenever Windows' animation effects are off. */}
      <MotionConfig reducedMotion={prefs.reduceMotion ? 'always' : 'never'}>
        {children}
      </MotionConfig>
    </PreferencesContext.Provider>
  );
}
