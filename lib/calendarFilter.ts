import type { Preferences } from './preferences';

/**
 * The journal's one filter as the Calendar's address reads it, kept in a cookie too. The Calendar is drawn on the
 * server, which cannot see the saved filter: it used to draw the page on a default account and then draw all of it
 * again once the window said which filter was on — every opening cost two pages.
 */
export const CALENDAR_FILTER_COOKIE = 'signature_calendar_filter';
export const CALENDAR_KEYS = ['account', 'accts', 'label', 'session', 'dir', 'pregraded'] as const;
export type CalendarFilter = Partial<Record<(typeof CALENDAR_KEYS)[number], string>>;

/** `chosen` is the accounts picked one by one ("Backtest", "Demo|eval 2"); none picked is every account, or the real ones. */
export function calendarFilter(chosen: readonly string[], world: Preferences['dashWorld'], f: Preferences['dashFilters']): CalendarFilter {
  const [account, label] = chosen.length === 1 ? chosen[0].split('|') : [];
  const all: CalendarFilter = {
    account: chosen.length > 1 ? undefined : account ?? (world === 'real' ? 'real' : 'All'),
    accts: chosen.length > 1 ? chosen.join(',') : undefined,
    label: label || undefined,
    session: f.sessions.length ? f.sessions.join(',') : undefined,
    dir: f.dirs.length ? f.dirs.join(',') : undefined,
    pregraded: f.pregraded ? '1' : undefined,
  };
  return Object.fromEntries(Object.entries(all).filter(([, v]) => v)) as CalendarFilter;
}

/** What the page draws: the address's filter if it carries one, else the saved one. */
export function drawnFilter(params: Record<string, string | string[] | undefined>, cookie: string | null | undefined): CalendarFilter {
  const from = (get: (k: string) => string | null | undefined) => Object.fromEntries(CALENDAR_KEYS.map((k) => [k, get(k)]).filter(([, v]) => v)) as CalendarFilter;
  const asked = from((k) => (typeof params[k] === 'string' ? params[k] : null));
  if (Object.keys(asked).length || !cookie) return asked;
  const saved = new URLSearchParams(cookie);
  return from((k) => saved.get(k));
}
