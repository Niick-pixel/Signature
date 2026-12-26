/*
  The daily welcome (components/shell/DailyWelcome): the figures it counts up to, once a day.
  Real accounts only (never a backtest or a missed setup), taken trades, by the trade's day.
*/
import type { Trade } from './types';
import { isReal, isTaken } from './domain';
import { riskSizing } from './stats';
import { pnlAll } from './tradeCopies';

export interface WelcomeFigures {
  /** Every real account's P&L, all time: the number that counts up. Null when no trade has a $ figure. */
  total: number | null;
  month: number | null;
  week: number | null;
  /** R over the month, whatever the size. */
  monthR: number;
  tradesMonth: number;
  /** Of the last 30 decided (won or lost) real trades. */
  winRate: number | null;
  decided: number;
  /** Green trading days in a row, counting back from the last day traded. */
  greenStreak: number;
  lastDay: { day: string; pnl: number | null; r: number } | null;
  /** All time in R: what shows instead of money with Hide P&L on. */
  totalR: number;
  /** The last 30 traded days, cumulative ($ when every day has it, else R): the line the welcome draws. */
  curve: number[];
  curveUnit: '$' | 'R';
  /** What keeps today's loss small, from your own rules and trades. */
  limits?: WelcomeLimits;
  /** The figures could not be read today: the welcome opens without them. */
  unavailable?: boolean;
}

/** Your limits before the day starts: the rules you set, the size you usually take, the room your prop accounts have left. */
export interface WelcomeLimits {
  stopAfter: number;
  minConfidence: number;
  /** The usual (median) $ at risk of the last 30 real trades that say. Null when none does. */
  usualRisk: number | null;
  /** Stopping where your rule says, at that size: the most the day should cost. */
  dayCost: number | null;
  /** The least drawdown left on an active prop account. Null without one. */
  room: number | null;
}

/** A usable day: a row without one (an odd import, a half-saved trade) is left out, never fatal. */
const DAY = /^\d{4}-\d{2}-\d{2}/;
const real = (all: readonly Trade[]) => all.filter((t) => !t.deleted_at && typeof t.date === 'string' && DAY.test(t.date) && typeof t.account === 'string' && isReal(t.account) && isTaken(t.outcome) && !t.undated).sort((a, b) => a.date.localeCompare(b.date));

export function welcomeLimits(all: readonly Trade[], rules: { stopAfter: number; minConfidence: number }, rooms: readonly number[]): WelcomeLimits {
  const usualRisk = riskSizing(real(all), 30).usual;
  return { ...rules, usualRisk, dayCost: usualRisk != null && rules.stopAfter > 0 ? usualRisk * rules.stopAfter : null, room: rooms.length ? Math.max(0, Math.min(...rooms)) : null };
}

const sum = (ts: Trade[]) => { const v = ts.map(pnlAll).filter((x): x is number => x != null && Number.isFinite(x)); return v.length ? v.reduce((a, b) => a + b, 0) : null; };
const rOf = (t: Trade) => (typeof t.r_multiple === 'number' && Number.isFinite(t.r_multiple) ? t.r_multiple : 0);

/** Nothing to count: what the welcome shows when there are no real trades yet (or the figures could not be read). */
export const EMPTY_FIGURES: WelcomeFigures = { total: null, month: null, week: null, monthR: 0, tradesMonth: 0, winRate: null, decided: 0, greenStreak: 0, lastDay: null, totalR: 0, curve: [], curveUnit: 'R' };

export function welcomeFigures(all: Trade[], today: string): WelcomeFigures {
  const ts = real(all);
  const day = (t: Trade) => t.date.slice(0, 10);
  const d = new Date(`${today}T12:00:00`);
  const monday = new Date(d); monday.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  const weekStart = monday.toLocaleDateString('en-CA');
  const inMonth = ts.filter((t) => day(t).slice(0, 7) === today.slice(0, 7) && day(t) <= today);
  const inWeek = ts.filter((t) => day(t) >= weekStart && day(t) <= today);
  const decided = ts.filter((t) => t.outcome === 'Win' || t.outcome === 'Loss').slice(-30);
  // Days, newest first: R (or $) per day traded.
  const byDay = new Map<string, Trade[]>();
  for (const t of ts) byDay.set(day(t), [...(byDay.get(day(t)) ?? []), t]);
  const days = [...byDay.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  const dayValue = (xs: Trade[]) => sum(xs) ?? xs.reduce((a, t) => a + rOf(t), 0);
  let greenStreak = 0;
  for (const [, xs] of days) { if (dayValue(xs) > 0) greenStreak += 1; else break; }
  const last = days[0];
  const recent = days.slice(0, 30).reverse();
  const money = recent.length > 0 && recent.every(([, xs]) => sum(xs) != null);
  let run = 0;
  const curve = recent.map(([, xs]) => (run += money ? (sum(xs) as number) : xs.reduce((a, t) => a + rOf(t), 0)));
  return {
    totalR: ts.reduce((a, t) => a + rOf(t), 0), curve, curveUnit: money ? '$' : 'R',
    total: sum(ts), month: sum(inMonth), week: sum(inWeek),
    monthR: inMonth.reduce((a, t) => a + rOf(t), 0), tradesMonth: inMonth.length,
    winRate: decided.length ? decided.filter((t) => t.outcome === 'Win').length / decided.length : null, decided: decided.length,
    greenStreak,
    lastDay: last ? { day: last[0], pnl: sum(last[1]), r: last[1].reduce((a, t) => a + rOf(t), 0) } : null,
  };
}
