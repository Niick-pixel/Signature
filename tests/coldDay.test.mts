/*
  Cold Read on a loaded day: the bars decide (win, loss, still open at the end), a pass is judged both ways and
  never called wrong, the figures stay apart from the trades', the goal of a day is the one it was read under,
  and the Reads ring begins with the first read. And the Replay's older days: all of them, before the ten.
*/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const D = await import('../lib/coldDay.ts');
const { earlierThan, historyFor } = await import('../lib/bars/sim.ts');
const { packBars, unpackBars, tradingDayRange, nyWallToUtc } = await import('../lib/bars/bars.ts');
const { dayRings, ringsFor, routineSummary, weekReport } = await import('../lib/consistency.ts');

const M = 60_000, T = Date.parse('2025-11-05T15:00:00Z'), END = T + 300 * M;
/** An hour of quiet 4-point minutes round 100, then `path` as closes, one a minute. */
const bars = (path: number[]) => {
  const out = Array.from({ length: 60 }, (_, i) => ({ t: T - (60 - i) * M, o: 100, h: 102, l: 98, c: 100 }));
  let o = 100;
  path.forEach((c, i) => { out.push({ t: T + i * M, o, h: Math.max(o, c), l: Math.min(o, c), c }); o = c; });
  return out;
};

test('a taken read: from the last close seen, to its target, its stop or the end of the day', () => {
  const up = bars([104, 109, 121, 90]);
  const won = D.judgeTake({ side: 'Long', stop: 90, target: 120 }, up, T, END);
  assert.ok(won.ok && won.result.r === 2 && won.result.reason === 'TP' && won.result.entry === 100);
  const lost = D.judgeTake({ side: 'Short', stop: 105, target: 80 }, up, T, END);
  assert.ok(lost.ok && lost.result.r === -1 && lost.result.reason === 'SL');
  // The very first minute after the moment counts: it was not on the chart yet.
  const first = D.judgeTake({ side: 'Short', stop: 103, target: 80 }, up, T, END);
  assert.ok(first.ok && first.result.exitAt === T);
  const open = D.judgeTake({ side: 'Long', stop: 80, target: 200 }, bars([104, 105]), T, END);
  assert.ok(open.ok && open.result.reason === 'Time' && open.result.r === 0.25);
  assert.equal(D.judgeTake({ side: 'Long', stop: 110, target: 120 }, up, T, END).ok, false, 'a stop on the wrong side');
});

test('a pass is judged both ways with the usual range as its stop, and only from what came before', () => {
  const p = D.judgePass(bars([104, 109, 121]), T, END)!;
  assert.deepEqual(p, { stop: 8, long: true, short: false });
  assert.deepEqual(D.judgePass(bars([101, 99, 100]), T, END), { stop: 8, long: false, short: false });
  assert.equal(D.judgePass(bars([]), T, END), null, 'nothing after: not judged');
});

test('figures: wins and losses, passes that cost nothing, and by the letter of the rows', () => {
  const a = { row_sweep: 2, row_inversion: 2, row_path: 2, row_target: 2 }, b = { row_sweep: 2, row_inversion: 1, row_path: 1, row_target: 1 };
  const x = { passLong: null, passShort: null };
  const s = D.dayStats([
    { choice: 'take', rows: a, r: 2, ...x }, { choice: 'take', rows: a, r: -1, ...x }, { choice: 'take', rows: b, r: -1, ...x },
    { choice: 'pass', rows: b, r: null, passLong: false, passShort: false }, { choice: 'pass', rows: b, r: null, passLong: true, passShort: false },
    { choice: 'timeout', rows: {}, r: null, ...x },
  ]);
  assert.equal(s.n, 5, 'one left to the clock is not a read');
  assert.deepEqual([s.taken.W, s.taken.L, s.taken.r], [1, 2, 0]);
  assert.deepEqual(s.passes, { n: 2, free: 1 });
  assert.deepEqual(s.byLetter.map((l) => [l.letter, l.W, l.n]), [['A+', 1, 2], ['B', 0, 1]]);
});

test('the goal: a day keeps the one it was read under', () => {
  let g = D.withGoal([], '2026-12-29', 5);
  assert.deepEqual([D.goalOn(g, '2026-12-28'), D.goalOn(g, '2026-12-29')], [3, 5]);
  g = D.withGoal(g, '2026-12-30', 0);
  assert.deepEqual([D.goalOn(g, '2026-12-29'), D.goalOn(g, '2027-01-04')], [5, 0]);
  assert.deepEqual(D.parseGoals([{ from: 'x', goal: 3 }, { from: '2026-12-29', goal: 9 }, ...g]), g);
});

test('the Reads ring: absent until it begins, open until the goal is met, and then part of the day', () => {
  const day = (d: string, reads?: { done: number; goal: number }) => ({ day: d, checkedIn: true, prepSteps: 5, trades: 0, broke: 0, unfinished: 0, reviewed: true, ...(reads ? { reads } : {}) });
  assert.equal('reads' in dayRings(day('2026-12-08')).rings, false);
  assert.equal(dayRings(day('2026-12-08')).closed, true, 'a day from before it stays closed');
  assert.equal(dayRings(day('2026-12-09', { done: 2, goal: 3 })).closed, false);
  assert.equal(dayRings(day('2026-12-09', { done: 3, goal: 3 })).rings.reads, 'done');
  const w = weekReport('2026-12-07', [day('2026-12-08'), day('2026-12-09', { done: 3, goal: 3 }), day('2026-12-10', { done: 0, goal: 3 })]);
  assert.deepEqual(w.ringRates.reads, { done: 1, of: 2 }, 'only the days that asked');
  assert.equal(w.weakest, 'reads');
  assert.equal(ringsFor(w.days).length, 5);
  assert.equal(routineSummary(w.days, '2026-12-11', '2026-12-07').rings.at(-1)!.of, 2);
});

test('the Replay\'s older days: every loaded one before the ten, whole again after the trip', () => {
  const days = Array.from({ length: 30 }, (_, i) => `d${String(i).padStart(2, '0')}`);
  assert.deepEqual([...earlierThan(days, 'd25'), ...historyFor(days, 'd25')], days.slice(0, 25));
  assert.deepEqual(earlierThan(days, 'd07'), []);
  assert.deepEqual(earlierThan(days, 'nope'), []);
  const b = bars([101]);
  assert.deepEqual(unpackBars(packBars(b)), b);
});

/* ---------- the database ---------- */
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sig-coldday-'));
process.env.SIGNATURE_DATA_DIR = tmp;
process.env.SIGNATURE_MIGRATIONS_DIR = path.resolve('db/migrations');
const { getDb } = await import('../db/index.ts');
const C = await import('../db/coldRead.ts');
const G = await import('../db/coldGoal.ts');
const { dayInputs } = await import('../db/consistency.ts');
const { olderBars } = await import('../db/barSessions.ts');

test('kept, judged and counted: apart from the trades, in the ring, and in the backup', () => {
  // Fifteen weekdays of a price that climbs a point a minute.
  const list: string[] = [];
  for (let d = Date.parse('2025-11-03T12:00:00Z'); list.length < 16; d += 86_400_000) { const x = new Date(d); if (![0, 6].includes(x.getUTCDay())) list.push(x.toISOString().slice(0, 10)); }
  const files = new Map<string, string[]>();
  for (const day of list) { const { from, to } = tradingDayRange(day); let p = 20000; for (let t = from; t < to; t += M) { const k = new Date(t).toISOString().slice(0, 10); (files.get(k) ?? files.set(k, []).get(k)!).push(`${t},${p},${p + 2},${p - 1},${p + 1}`); p += 1; } }
  for (const [day, rows] of files) { const dir = path.join(tmp, 'bars/usatechidxusd/m1', day.slice(0, 4)); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, `${day}.csv`), `t,o,h,l,c\n${rows.join('\n')}\n`); }
  const now = Date.now(), rows = { row_sweep: 1, row_inversion: 1, row_path: 1, row_target: 1 };
  assert.equal(dayInputs('2999-01-01').inputs.size, 0, 'no ring before the first read');

  const a = C.nextColdDay(now, () => 0.4)!;
  assert.ok(a && a.kind === 'day');
  const price = a.bars.filter((b) => b.t < a.cursor).at(-1)!.c;
  assert.equal(C.answerColdRead(a.readId, { rows, choice: 'take', limit: 120 }, now + 9000).ok, false, 'a take needs its stop and target');
  const r = C.answerColdRead(a.readId, { rows, choice: 'take', side: 'Long', stopAt: price - 10, targetAt: price + 20, limit: 120 }, now + 9000);
  assert.ok(r.ok && r.reveal.day?.result?.r === 2 && r.reveal.today.done === 1);
  assert.equal(C.answerColdRead(a.readId, { rows, choice: 'pass' }, now).ok, false, 'once');

  const b = C.nextColdDay(now, () => 0.4)!;
  const p = C.answerColdRead(b.readId, { rows, choice: 'pass', limit: 120 }, now + 5000);
  assert.ok(p.ok && p.reveal.day?.pass?.long === true && p.reveal.day.pass.short === false);
  assert.equal(new Set((getDb().prepare('SELECT day FROM cold_day_reads').all() as Array<{ day: string }>).map((x) => x.day)).size, 2, 'the same day is not dealt twice in a month');

  const o = C.coldOverview(now);
  assert.equal(o.stats.n, 0, 'nothing in the trades\' figures');
  assert.deepEqual([o.dayStats.n, o.dayStats.taken.W, o.today.done, o.today.goal], [2, 1, 2, 3]);
  assert.deepEqual([...dayInputs('2999-01-01').inputs.values()][0].reads, { done: 2, goal: 3 });
  assert.equal(G.setReadGoal(2), false);
  assert.ok(G.setReadGoal(0) && dayInputs('2999-01-01').inputs.size === 0, 'switched off, the ring asks nothing');

  const backup = C.exportColdReads();
  assert.equal(backup.cold_day_reads.length, 2);
  getDb().exec('DELETE FROM cold_day_reads');
  assert.equal(C.restoreColdReads(backup), 2);
  assert.equal(C.restoreColdReads(backup), 0, 'twice changes nothing');

  // A session on the last day: the ten before it by the minute, and the ones before those in 5-minute bars.
  const last = list.at(-1)!;
  getDb().prepare('INSERT INTO bar_sessions (id, number, day, cursor) VALUES (?, 1, ?, ?)').run('s1', last, nyWallToUtc(last, 7));
  const older = unpackBars(olderBars('s1')!);
  assert.equal(older[0].t, tradingDayRange(list[0]).from);
  assert.ok(older.at(-1)!.t < tradingDayRange(list[5]).from && older[1].t - older[0].t === 5 * M);
});
