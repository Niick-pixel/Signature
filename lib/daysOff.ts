/**
 * Days off: breaks you mark yourself (a holiday, the last days of December). The streaks skip them, as they skip a
 * market holiday: they add nothing and break nothing. A day you trade is never a day off, marked or not, and a day
 * whose rings you close anyway still counts for you.
 */
export interface Break { from: string; to: string; name: string }

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const real = (d: unknown): d is string => typeof d === 'string' && DAY.test(d) && !Number.isNaN(Date.parse(`${d}T12:00:00Z`)) && new Date(`${d}T12:00:00Z`).toISOString().slice(0, 10) === d;
const shift = (d: string, n: number) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

/** What was stored or sent, made safe: real dates, first to last, in order. Anything else is left out. */
export function parseBreaks(raw: unknown): Break[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((b): Break[] => {
    if (!b || !real(b.from) || !real(b.to) || b.to < b.from) return [];
    return [{ from: b.from, to: b.to, name: (typeof b.name === 'string' ? b.name.trim().slice(0, 60) : '') || 'Day off' }];
  }).sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
}

/** The name of the break a day lies in, or null. */
export function breakOn(breaks: readonly Break[], day: string): string | null {
  return breaks.find((b) => day >= b.from && day <= b.to)?.name ?? null;
}

/** One tap for the usual ones, from today. */
export function quickBreaks(today: string): Break[] {
  const wd = (new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7;
  const y = today.slice(0, 4);
  const out: Break[] = [{ from: today, to: today, name: 'Day off' }];
  if (wd < 4) out.push({ from: today, to: shift(today, 4 - wd), name: 'Rest of the week' });
  if (today.slice(5, 7) === '12' && today.slice(8) < '31') out.push({ from: today, to: `${y}-12-31`, name: 'End of December' });
  else if (today.slice(5) < '12-01') out.push({ from: `${y}-12-20`, to: `${y}-12-31`, name: 'End of December' });
  return out;
}
