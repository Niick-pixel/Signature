import 'server-only';
import { getDb } from './index';
import { drawingsFor } from './drawings';
import { cleanAPlus } from './playbookGallery';
import { shotsFor } from './shots';
import { getTrade } from './trades';
import { effectiveGrade } from '../lib/path';
import { setupName } from '../lib/decision';
import { pickSetup, readSetupLog, scoreSetup, setupQuestions, setupStats, SPOT_OPTIONS, type SetupDay, type SetupQuestion } from '../lib/dailySetup';
import type { DrawItem } from '../lib/drawing';
import type { Trade } from '../lib/types';

/*
  The daily A+ setup's log: one entry a day, final once saved. Kept as one app_settings row, so it is in
  every export and backup already (raw table app_settings).
*/
const KEY = 'daily_setup_log';

const readLog = (): SetupDay[] =>
  readSetupLog((getDb().prepare('SELECT value FROM app_settings WHERE key = ?').get(KEY) as { value: string } | undefined)?.value);

export interface SetupToday {
  /** Null while no trade is graded A+ or A with every rule kept and a chart. */
  trade: { id: string; title: string; date: string; account: string; grade: string; shot: string; drawing: DrawItem[] | null } | null;
  /** The answers stay on the server until the day is answered. */
  questions: Array<Omit<SetupQuestion, 'answer'> & { answer?: string }>;
  done: SetupDay | null;
  /** What was written and how it ended: only once answered. */
  after: { explanation: string | null; lesson: string | null; r: number | null; outcome: string; exitReason: string | null; resultShot: string | null } | null;
  stats: ReturnType<typeof setupStats>;
}

const choose = (day: string, log: SetupDay[]): Trade | null => pickSetup(day, cleanAPlus(), (t) => effectiveGrade(t) === 'A+', log);

export function todaysSetup(day: string): SetupToday {
  const log = readLog();
  const saved = log.find((r) => r.day === day) ?? null;
  // A day answered about a trade deleted since puts up another chart to look at, but stays answered.
  const kept = saved ? getTrade(saved.trade_id) : null;
  const t = saved ? (kept && !kept.deleted_at ? kept : null) : choose(day, log);
  const stats = setupStats(log, day);
  if (!t?.screenshot_path) return { trade: null, questions: [], done: saved, after: null, stats };
  const qs = setupQuestions(t);
  return {
    trade: { id: t.id, title: setupName(t), date: t.date.slice(0, 10), account: t.account, grade: effectiveGrade(t), shot: t.screenshot_path, drawing: (drawingsFor([t.screenshot_path])[t.screenshot_path]?.items as DrawItem[] | undefined) ?? null },
    questions: saved ? qs : qs.map(({ id, q, options }) => ({ id, q, options })),
    done: saved,
    after: saved ? {
      explanation: t.explanation?.trim() || null, lesson: t.lesson?.trim() || null, r: t.r_multiple, outcome: t.outcome, exitReason: t.exit_reason ?? null,
      resultShot: shotsFor(t.id).find((x) => x.slot === 'Result' && x.path !== t.screenshot_path)?.path ?? null,
    } : null,
    stats,
  };
}

/** The day's answers, once. A question left blank counts as not remembered; it is never refused. */
export function answerSetup(day: string, tradeId: unknown, answers: unknown): void {
  const log = readLog();
  if (log.some((r) => r.day === day)) throw new Error('Today’s setup is already answered. A new one tomorrow.');
  const t = choose(day, log);
  if (!t || t.id !== tradeId) throw new Error('Today’s setup changed. Reload the page.');
  const qs = setupQuestions(t);
  const given = (answers && typeof answers === 'object' ? answers : {}) as Record<string, unknown>;
  const clean: Record<string, string> = {};
  for (const q of qs) { const a = given[q.id]; if (typeof a === 'string' && q.options.includes(a)) clean[q.id] = a; }
  save([...log, { day, trade_id: t.id, answers: clean, right: scoreSetup(qs, clean), asked: qs.length, spot: null }]);
}

/** The last question, answered after the explanation. */
export function spotSetup(day: string, spot: unknown): void {
  const log = readLog();
  if (!log.some((r) => r.day === day)) throw new Error('Answer today’s questions first.');
  if (!(SPOT_OPTIONS as readonly unknown[]).includes(spot)) throw new Error('Pick one of the answers.');
  save(log.map((r) => (r.day === day ? { ...r, spot: spot as string } : r)));
}

function save(log: SetupDay[]) {
  getDb().prepare('INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(KEY, JSON.stringify(log));
}
