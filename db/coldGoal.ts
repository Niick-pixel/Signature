import 'server-only';
import { getDb } from './index';
import { localDay } from '../lib/day';
import { goalOn, parseGoals, withGoal, READ_GOALS, type GoalStep } from '../lib/coldDay';

/* The Cold Reads finished each day, of both kinds, and the daily goal: what the Reads ring is made of. Kept with the settings, so it is in every backup and export. */

const KEY = 'cold_read_goals';

export function readGoals(): GoalStep[] {
  const row = getDb().prepare('SELECT value FROM app_settings WHERE key = ?').get(KEY) as { value: string } | undefined;
  try { return parseGoals(row ? JSON.parse(row.value) : []); } catch { return []; }
}

/** From today on; the days before keep the goal they had. */
export function setReadGoal(goal: number, today = localDay()): boolean {
  if (!(READ_GOALS as readonly number[]).includes(goal)) return false;
  getDb().prepare('INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(KEY, JSON.stringify(withGoal(readGoals(), today, goal)));
  return true;
}

/** Reads finished per day (one left to the clock is not one), and the first day with any. */
export function readsByDay(): { counts: Map<string, number>; goals: GoalStep[]; first: string | null } {
  const rows = getDb().prepare(`SELECT answered_at FROM cold_reads WHERE answered_at IS NOT NULL AND choice IN ('take', 'pass')
    UNION ALL SELECT answered_at FROM cold_day_reads WHERE choice IN ('take', 'pass')`).all() as Array<{ answered_at: string }>;
  const counts = new Map<string, number>();
  let first: string | null = null;
  for (const r of rows) {
    const day = localDay(new Date(String(r.answered_at)));
    counts.set(day, (counts.get(day) ?? 0) + 1);
    if (!first || day < first) first = day;
  }
  return { counts, goals: readGoals(), first };
}

export function readsToday(today = localDay()): { done: number; goal: number } {
  const { counts, goals } = readsByDay();
  return { done: counts.get(today) ?? 0, goal: goalOn(goals, today) };
}
