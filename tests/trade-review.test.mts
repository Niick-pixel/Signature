/* 055: the daily trade review — the day's trade, its questions, what the reviews add up to. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { gradeThen, pickTrade, questionsFor, reviewStats, reviewable } from '../lib/tradeReview.ts';
import type { Trade } from '../lib/types.ts';

const T = (x: Partial<Trade> & { id: string }): Trade => ({
  deleted_at: null, decision: 'take', status: 'Settled', outcome: 'Win', r_multiple: 2, outcome_at: '2026-11-01T15:00:00Z', would_be_r: null,
  screenshot_path: 'a.webp', direction: 'Long', leg_location: 'Discount', premium_discount: 'Discount', plan_scenario: 'A', confidence_at_entry: 4,
  row_sweep: 2, row_inversion: 2, row_path: 2, row_target: 2, lesson: 'Wait for the close.', grade_letter: 'A+', rubric_version: 5, regrade: null,
  ...x,
} as unknown as Trade);

test('reviewable: a result must be known — a taken trade settled, a pass or miss priced; never deleted', () => {
  assert.ok(reviewable(T({ id: 'a' })));
  assert.ok(!reviewable(T({ id: 'b', status: 'Live', r_multiple: null })), 'still open');
  assert.ok(!reviewable(T({ id: 'c', deleted_at: '2026-11-02' })));
  assert.ok(reviewable(T({ id: 'd', decision: 'pass', would_be_r: -1, r_multiple: null, outcome: 'Not taken' })));
  assert.ok(!reviewable(T({ id: 'e', decision: 'missed', would_be_r: null, outcome_at: null, outcome: 'Not taken' })), 'a miss not priced yet');
});

test('the day\'s trade: the same all day, never one already reviewed while fresh ones remain, a chart first; then the oldest look comes back', () => {
  const trades = ['a', 'b', 'c', 'd'].map((id) => T({ id, screenshot_path: id === 'd' ? '' : `${id}.webp` }));
  const day = '2026-12-03';
  assert.equal(pickTrade(day, trades, [])?.id, pickTrade(day, trades, [])?.id, 'stable within the day');
  assert.notEqual(pickTrade(day, trades, [])?.id, 'd', 'a trade with a chart first');
  const seen = [{ trade_id: 'a', day: '2026-12-01' }, { trade_id: 'b', day: '2026-11-20' }, { trade_id: 'c', day: '2026-11-25' }];
  assert.equal(pickTrade(day, trades, seen)?.id, 'd', 'the only one never reviewed');
  assert.equal(pickTrade(day, trades, [...seen, { trade_id: 'd', day: '2026-12-02' }])?.id, 'b', 'all seen: the one looked at longest ago');
  assert.equal(pickTrade(day, [T({ id: 'x', status: 'Live', r_multiple: null })], []), null, 'nothing with a result: none');
});

test('questions: three before the result, two after; the focus is the weakest point written on the trade', () => {
  const q = questionsFor(T({ id: 'a', row_path: 1 }));
  assert.deepEqual(q.map((x) => x.when), ['before', 'before', 'before', 'after', 'after']);
  assert.match(q[2].q, /path was scored 1 of 2/);
  assert.match(questionsFor(T({ id: 'b', direction: 'Long', leg_location: 'Premium' }))[2].q, /long from premium/);
  assert.match(questionsFor(T({ id: 'c', plan_scenario: 'none' }))[2].q, /not in the morning plan/);
  assert.match(questionsFor(T({ id: 'd' }))[2].q, /4\/5 confident/);
  assert.match(questionsFor(T({ id: 'e', decision: 'missed', would_be_r: 1 }))[3].q, /Missing it was/);
  assert.match(questionsFor(T({ id: 'f', lesson: null }))[4].q, /No lesson was written/);
  assert.equal(gradeThen(T({ id: 'g', grade_letter: 'B' } as Partial<Trade> & { id: string })), 'B');
});

test('stats: the run of days (today or ending yesterday), how often the grade changed, would pass now, what decided it', () => {
  const row = (day: string, then: string, now: string, again = 'Yes, the same', decided = 'The setup') => ({ day, trade_id: day, answers: { again, decided }, grade_then: then, grade_now: now, note: null, reviewed_at: day });
  const rows = [row('2026-12-03', 'A', 'B', 'No — pass', 'Luck'), row('2026-12-02', 'A+', 'A+'), row('2026-12-01', 'B', 'B'), row('2026-11-28', 'A', 'A')];
  const s = reviewStats(rows, '2026-12-03');
  assert.equal(s.streak, 3);
  assert.equal(reviewStats(rows.slice(1), '2026-12-03').streak, 2, 'not reviewed yet today: the run up to yesterday still counts');
  assert.equal(s.regraded, 1); assert.equal(s.graded, 4); assert.equal(s.passNow, 1);
  assert.deepEqual(s.decided, { Luck: 1, 'The setup': 3 });
});
