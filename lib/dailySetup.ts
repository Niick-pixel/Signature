/*
  The daily A+ setup (Study): one of your own best charts a day, instead of a wall of them.

  Chosen by the grade and the rules, never the result (lib/playbookGallery galleryTrades): a clean A+ that
  lost comes up like any other. A few questions about the chart first, each answered by what you wrote on
  the trade at the time; then your explanation, the result and the lesson. A question whose answer was never
  written is not asked. The trade itself is never changed.

  Pure: the database side is db/dailySetup.ts.
*/
import { HTF_ORIGINS, LEG_LOCATIONS, V2_ENTRIES, V2_TARGETS } from './decision';
import { SWEEP_LEVELS } from './rubric';
import type { Trade } from './types';

export interface SetupQuestion { id: string; q: string; options: string[]; answer: string }
export interface SetupDay { day: string; trade_id: string; answers: Record<string, string>; right: number; asked: number; spot: string | null }

/** The last question, asked with everything on the table. It has no right answer. */
export const SPOT_QUESTION = 'Would you see this one live?';
export const SPOT_OPTIONS = ['At once', 'With some time', 'Not yet'] as const;
export const MAX_QUESTIONS = 4;

/** A small stable hash: the same day always gives the same setup and the same questions. */
const hash = (s: string) => { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return Math.abs(h); };

/** The day's setup: one not shown before, else the one shown longest ago. A+ before A. */
export function pickSetup<T extends Pick<Trade, 'id'>>(day: string, pool: readonly T[], isAPlus: (t: T) => boolean, log: readonly SetupDay[]): T | null {
  if (!pool.length) return null;
  const seen = new Map<string, string>();
  for (const r of log) if ((seen.get(r.trade_id) ?? '') < r.day) seen.set(r.trade_id, r.day);
  const fresh = pool.filter((t) => !seen.has(t.id));
  if (fresh.length) {
    const best = fresh.filter(isAPlus);
    const from = [...(best.length ? best : fresh)].sort((a, b) => a.id.localeCompare(b.id));
    return from[hash(day) % from.length];
  }
  return [...pool].sort((a, b) => (seen.get(a.id) as string).localeCompare(seen.get(b.id) as string) || a.id.localeCompare(b.id))[0];
}

/** The right option and three others from the same list, kept in the list's own order. */
function among(list: readonly string[], answer: string, seed: string): string[] {
  const others = list.filter((x) => x !== answer && x !== 'Other').sort((a, b) => hash(seed + a) - hash(seed + b)).slice(0, 3);
  const keep = new Set([...others, answer]);
  const out = list.filter((x) => keep.has(x));
  return out.includes(answer) ? out : [...out, answer];
}

/** The day's questions about one trade, from what was written on it. */
export function setupQuestions(t: Trade): SetupQuestion[] {
  const out: SetupQuestion[] = [];
  const add = (id: string, q: string, list: readonly string[], answer: string | null | undefined) => {
    if (answer && answer !== 'Other') out.push({ id, q, options: among(list, answer, t.id + id), answer });
  };
  add('sweep', 'Which level was swept first?', SWEEP_LEVELS as readonly string[], t.sweep_level);
  add('leg', 'Where in the leg did you enter?', LEG_LOCATIONS, t.leg_location ?? (t.premium_discount === 'Equilibrium' ? 'EQ' : t.premium_discount));
  const target = V2_TARGETS.find((x) => x.value === t.target_type)?.label ?? t.target_type;
  add('target', 'What was the target?', V2_TARGETS.map((x) => x.label), target);
  const entry = V2_ENTRIES.find((x) => x.value === t.entry_method)?.label ?? t.entry_method;
  add('entry', 'How did you enter?', V2_ENTRIES.map((x) => x.label), entry);
  add('htf', 'Which higher timeframe gap did it come from?', HTF_ORIGINS, t.htf_origin);
  return out.slice(0, MAX_QUESTIONS);
}

export const scoreSetup = (qs: readonly SetupQuestion[], answers: Readonly<Record<string, string>>): number =>
  qs.filter((q) => answers[q.id] === q.answer).length;

/** Days kept, the run of days ending today or yesterday, and how much of the charts was remembered. */
export function setupStats(log: readonly SetupDay[], today: string): { days: number; streak: number; right: number; asked: number } {
  const days = new Set(log.map((r) => r.day));
  const d = new Date(`${today}T12:00:00Z`);
  if (!days.has(today)) d.setUTCDate(d.getUTCDate() - 1);
  let streak = 0;
  while (days.has(d.toISOString().slice(0, 10))) { streak++; d.setUTCDate(d.getUTCDate() - 1); }
  return { days: days.size, streak, right: log.reduce((a, r) => a + r.right, 0), asked: log.reduce((a, r) => a + r.asked, 0) };
}

/** The stored log, read back: anything that is not a day's entry is dropped. */
export function readSetupLog(raw: string | null | undefined): SetupDay[] {
  let v: unknown;
  try { v = JSON.parse(raw ?? '[]'); } catch { return []; }
  if (!Array.isArray(v)) return [];
  return v.flatMap((r: Partial<SetupDay> | null) => (r && typeof r.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.day) && typeof r.trade_id === 'string'
    ? [{ day: r.day, trade_id: r.trade_id, answers: r.answers && typeof r.answers === 'object' ? r.answers : {}, right: Number(r.right) || 0, asked: Number(r.asked) || 0, spot: typeof r.spot === 'string' ? r.spot : null }] : []));
}
