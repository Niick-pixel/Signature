import 'server-only';
import { shotsFor } from './shots';
import { getDb } from './index';
import { getTrade, listTrades } from './trades';
import { gradeThen, pickTrade, questionsFor, reviewStats, GRADES_NOW, type ReviewRow } from '../lib/tradeReview';
import type { Trade } from '../lib/types';

/*
  The daily trade review (055): one row per day — the trade it put up and what was answered about it.
  Final once saved: the first look is the honest one, the same as the daily question.
*/

const read = (r: Record<string, unknown>): ReviewRow => ({
  day: r.day as string, trade_id: r.trade_id as string,
  answers: (() => { try { return JSON.parse((r.answers as string) || '{}') as Record<string, string>; } catch { return {}; } })(),
  grade_then: (r.grade_then as string | null) ?? null, grade_now: (r.grade_now as string | null) ?? null,
  note: (r.note as string | null) ?? null, reviewed_at: r.reviewed_at as string,
});

export function listReviews(): ReviewRow[] {
  return (getDb().prepare('SELECT * FROM trade_reviews ORDER BY day DESC').all() as Record<string, unknown>[]).map(read);
}

/** Today's trade (the one already reviewed today, or the day's pick), its questions, and the result once answered. */
export function todaysReview(day: string): {
  trade: Trade | null; done: ReviewRow | null; questions: ReturnType<typeof questionsFor>;
  /** The trade's Result screenshot (what the market did), when one was pasted — shown with the result. */
  resultShot: string | null;
  stats: ReturnType<typeof reviewStats>; recent: Array<ReviewRow & { title: string; r: number | null }>;
} {
  const reviews = listReviews();
  const done = reviews.find((r) => r.day === day) ?? null;
  // Every account, real and backtest: the trades waiting on Step 2 are left out by reviewable().
  const trade = done ? getTrade(done.trade_id) : pickTrade(day, listTrades({ pending: true }), reviews);
  return {
    trade, done, questions: trade ? questionsFor(trade) : [],
    resultShot: trade ? (shotsFor(trade.id).find((x) => x.slot === 'Result' && x.path !== trade.screenshot_path)?.path ?? null) : null,
    stats: reviewStats(reviews, day),
    recent: reviews.filter((r) => r.day !== day).slice(0, 7).map((r) => {
      const t = getTrade(r.trade_id);
      return { ...r, title: t ? `${t.setup_type} ${t.direction} · ${t.date.slice(0, 10)} · ${t.account}` : 'A trade since deleted', r: t ? (t.decision === 'pass' || t.decision === 'missed' ? t.would_be_r : t.r_multiple) : null };
    }),
  };
}

/** The day's review, once: every question answered from its own options, the note optional (one line). */
export function saveReview(day: string, tradeId: string, answers: Record<string, unknown>, note: unknown): ReviewRow {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error('The day is YYYY-MM-DD.');
  if (getDb().prepare('SELECT 1 FROM trade_reviews WHERE day = ?').get(day)) throw new Error('Today’s trade is already reviewed — a new one tomorrow.');
  const t = getTrade(tradeId);
  if (!t) throw new Error('That trade is gone.');
  const qs = questionsFor(t);
  const clean: Record<string, string> = {};
  for (const q of qs) {
    const a = answers?.[q.id];
    if (typeof a !== 'string' || !q.options.includes(a)) throw new Error(`Answer “${q.q}” first.`);
    clean[q.id] = a;
  }
  const line = typeof note === 'string' ? note.trim().slice(0, 500) : '';
  const now = clean.grade && (GRADES_NOW as readonly string[]).includes(clean.grade) ? clean.grade : null;
  getDb().prepare('INSERT INTO trade_reviews (day, trade_id, answers, grade_then, grade_now, note) VALUES (?, ?, ?, ?, ?, ?)')
    .run(day, tradeId, JSON.stringify(clean), gradeThen(t), now, line || null);
  return listReviews().find((r) => r.day === day)!;
}
