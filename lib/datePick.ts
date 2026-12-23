/**
 * What the app's own date picker (components/ui/DatePicker) reads and writes: the value of a date, a date with a
 * time, or a time field, exactly as the browser keeps it. Pure.
 */
export type PickKind = 'date' | 'datetime-local' | 'time';
export interface Picked { day: string | null; hour: number | null; minute: number | null }

const pad = (n: number) => String(n).padStart(2, '0');
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function readPick(kind: PickKind, value: string): Picked {
  const [day, time] = kind === 'time' ? [null, value] : kind === 'date' ? [value, ''] : value.split('T');
  const t = /^(\d{2}):(\d{2})/.exec(time ?? '');
  return { day: day && DAY.test(day) ? day : null, hour: t ? Number(t[1]) : null, minute: t ? Number(t[2]) : null };
}

/** The field's value for a pick; empty while a part it needs is missing. */
export function writePick(kind: PickKind, p: Picked): string {
  const time = p.hour == null ? null : `${pad(p.hour)}:${pad(p.minute ?? 0)}`;
  if (kind === 'time') return time ?? '';
  if (!p.day) return '';
  return kind === 'date' ? p.day : `${p.day}T${time ?? '09:30'}`;
}

/** Six whole weeks, Monday first, with the days of the months either side, so the picker never changes height. */
export function pickWeeks(year: number, month: number): Array<{ day: string; inMonth: boolean }> {
  const first = new Date(Date.UTC(year, month, 1));
  const lead = (first.getUTCDay() + 6) % 7;
  return Array.from({ length: 42 }, (_, i) => {
    const d = new Date(Date.UTC(year, month, 1 - lead + i));
    return { day: d.toISOString().slice(0, 10), inMonth: d.getUTCMonth() === month };
  });
}

/** Whether a field with these limits takes the day (its min and max may carry a time). */
export const dayAllowed = (day: string, min: string, max: string) => (!min || day >= min.slice(0, 10)) && (!max || day <= max.slice(0, 10));

export function shiftMonth(at: { year: number; month: number }, by: number): { year: number; month: number } {
  const n = at.year * 12 + at.month + by;
  return { year: Math.floor(n / 12), month: ((n % 12) + 12) % 12 };
}
