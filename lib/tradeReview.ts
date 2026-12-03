/*
  The daily trade review (Study, 055): one past trade a day, looked at again with everything written on it.

  The questions come in two halves. Before the result is shown — would you take it again, the grade you
  would give it now, and one question on its weakest point (a row scored low, the wrong side of the leg, an
  unplanned trade, the confidence). After — what decided the result, and whether the lesson still holds.
  Answers are taps; a one-line note is optional. Nothing is scored right or wrong, and the trade itself is
  never changed: this is the second look, kept beside it.
*/
import type { Trade } from './types';
import { effectiveGrade } from './path';

export interface ReviewQuestion { id: string; when: 'before' | 'after'; q: string; options: readonly string[]; hint?: string }
export interface ReviewRow { day: string; trade_id: string; answers: Record<string, string>; grade_then: string | null; grade_now: string | null; note: string | null; reviewed_at: string }

export const GRADES_NOW = ['A+', 'A', 'B', 'No trade'] as const;
const ROW_NAME: Record<string, string> = { row_sweep: 'sweep', row_inversion: 'inversion', row_path: 'path', row_target: 'target' };

/** A trade worth a second look: not deleted, and its result known (a taken trade settled, or a pass or miss priced). */
export function reviewable(t: Trade): boolean {
  if (t.deleted_at) return false;
  const notTaken = t.decision === 'pass' || t.decision === 'missed';
  if (notTaken) return Boolean(t.outcome_at) && t.would_be_r != null;
  return t.status === 'Settled' && t.r_multiple != null && t.outcome !== 'Not taken';
}

/** A small stable hash of the day: the same day always puts up the same trade. */
const hash = (s: string) => { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return Math.abs(h); };

/**
 * The day's trade: one never reviewed before, a chart first, picked by the day (so it does not change on a
 * reload). Once every trade has been seen, the one looked at longest ago comes back.
 */
export function pickTrade(day: string, trades: Trade[], reviews: ReadonlyArray<Pick<ReviewRow, 'trade_id' | 'day'>>): Trade | null {
  const pool = trades.filter(reviewable);
  if (!pool.length) return null;
  const seen = new Map<string, string>();
  for (const r of reviews) if (!seen.has(r.trade_id) || (seen.get(r.trade_id) as string) < r.day) seen.set(r.trade_id, r.day);
  const fresh = pool.filter((t) => !seen.has(t.id));
  if (fresh.length) {
    const withChart = fresh.filter((t) => t.screenshot_path);
    const from = (withChart.length ? withChart : fresh).sort((a, b) => a.id.localeCompare(b.id));
    return from[hash(day) % from.length];
  }
  return [...pool].sort((a, b) => (seen.get(a.id) as string).localeCompare(seen.get(b.id) as string) || a.id.localeCompare(b.id))[0];
}

/** The grade the trade was given then: the letter (Signature Grade), or the regrade on the old checklist scale. */
export const gradeThen = (t: Trade): string | null => effectiveGrade(t) || null;

/** The one question on the trade's weakest point, from what was written on it. */
function focusQuestion(t: Trade): ReviewQuestion {
  const rows = (['row_sweep', 'row_inversion', 'row_path', 'row_target'] as const).filter((k) => typeof t[k] === 'number');
  const low = rows.filter((k) => (t[k] as number) < 2).sort((a, b) => (t[a] as number) - (t[b] as number))[0];
  if (low) return { id: 'focus', when: 'before', q: `The ${ROW_NAME[low]} was scored ${t[low]} of 2. Looking at the chart again, that score was…`, options: ['Too generous', 'Right', 'Too harsh'] };
  const leg = t.leg_location ?? (t.premium_discount === 'Equilibrium' ? 'EQ' : t.premium_discount);
  if ((t.direction === 'Long' && leg === 'Premium') || (t.direction === 'Short' && leg === 'Discount')) {
    return { id: 'focus', when: 'before', q: `A ${t.direction.toLowerCase()} from ${String(leg).toLowerCase()}: was the retrace worth waiting for?`, options: ['Yes — wait next time', 'No — fine as taken', 'Cannot tell'] };
  }
  if (t.plan_scenario === 'none') return { id: 'focus', when: 'before', q: 'It was not in the morning plan. Should it have been?', options: ['Yes — prep missed it', 'No — not a planned setup', 'Cannot tell'] };
  if (typeof t.confidence_at_entry === 'number') return { id: 'focus', when: 'before', q: `You were ${t.confidence_at_entry}/5 confident. Seeing it now, that was…`, options: ['Too confident', 'About right', 'Not confident enough'] };
  return { id: 'focus', when: 'before', q: 'The entry itself: was it at the place your rules say?', options: ['Yes', 'Early', 'Late'] };
}

/** The day's questions, in order: three before the result, two after. */
export function questionsFor(t: Trade): ReviewQuestion[] {
  const notTaken = t.decision === 'pass' || t.decision === 'missed';
  return [
    { id: 'again', when: 'before', q: 'Seeing it again, would you take it?', options: ['Yes, the same', 'Yes, smaller', 'Only with more confirmation', 'No — pass'] },
    { id: 'grade', when: 'before', q: 'The grade you would give it now', options: GRADES_NOW, hint: 'Before the result: graded on the chart alone.' },
    focusQuestion(t),
    notTaken
      ? { id: 'decided', when: 'after', q: t.decision === 'missed' ? 'Missing it was…' : 'Passing on it was…', options: ['Right', 'A mistake', 'Cannot tell'] }
      : { id: 'decided', when: 'after', q: 'What decided the result?', options: ['The setup', 'The entry', 'The management', 'The market', 'Luck'] },
    t.lesson?.trim()
      ? { id: 'lesson', when: 'after', q: 'The lesson you wrote then — does it still hold?', options: ['Yes', 'Partly', 'No'] }
      : { id: 'lesson', when: 'after', q: 'No lesson was written. Is there one now?', options: ['Yes — in the note below', 'Nothing new'] },
  ];
}

/** What the reviews add up to: days kept, the streak, how often the grade changed and the trade would be passed now. */
export function reviewStats(rows: ReadonlyArray<ReviewRow>, today: string) {
  const days = new Set(rows.map((r) => r.day));
  let streak = 0;
  const d = new Date(`${today}T12:00:00`);
  if (!days.has(today)) d.setDate(d.getDate() - 1);
  while (days.has(d.toLocaleDateString('en-CA'))) { streak += 1; d.setDate(d.getDate() - 1); }
  const graded = rows.filter((r) => r.grade_then && r.grade_now);
  const regraded = graded.filter((r) => r.grade_then !== r.grade_now).length;
  const passNow = rows.filter((r) => r.answers.again === 'No — pass').length;
  const decided: Record<string, number> = {};
  for (const r of rows) if (r.answers.decided) decided[r.answers.decided] = (decided[r.answers.decided] ?? 0) + 1;
  return { n: rows.length, streak, regraded, graded: graded.length, passNow, decided };
}
