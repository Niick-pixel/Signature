/*
  Replay plans (048): the day bias, the zones by side, the <1.5R warning,
  lock and amend (the original kept), sittings, closing a day, and a trade
  without a plan (unplanned, capped at B) or on a no-bias day.
*/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.SIGNATURE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'signature-replay-'));
process.env.SIGNATURE_MIGRATIONS_DIR = path.resolve('db/migrations');

const R = await import('../lib/replay');
const DB = await import('../db/replay');
const D = await import('../lib/decision');
const { createTrade, getTrade } = await import('../db/trades');
const { parseTradeInput } = await import('../lib/validate');
const { applyRules } = await import('../db/rules');

const ctx = (x: Partial<import('../lib/replay').ReplayContext> = {}) => ({ ...R.emptyContext(), h4: 'Bull' as const, h1Agrees: true, overnight: 'Lows run' as const, news: ['Data at 8:30 ET'] as R.ReplayContext['news'], open: 'Discount' as const, drawSide: 'Above' as const, drawLevel: 'PDH/PDL' as const, ...x });
const sc = (x: Partial<import('../lib/replay').ReplayScenario> = {}) => ({ ...R.emptyScenario(), zones: ['PDL'], confirm: ['Sweep + iFVG close'], targets: ['PDH/PDL'], rr: '2+' as const, kills: ['Opposing HTF gap forms'] as R.ReplayScenario['kills'], ...x });

test('day bias: the 4H direction when the 1H agrees; otherwise no bias', () => {
  assert.equal(R.dayBias({ h4: 'Bull', h1Agrees: true }), 'Long');
  assert.equal(R.dayBias({ h4: 'Bear', h1Agrees: true }), 'Short');
  assert.equal(R.dayBias({ h4: 'Bull', h1Agrees: false }), null);
  assert.equal(R.dayBias({ h4: 'None', h1Agrees: true }), null);
  assert.equal(R.dayBias({ h4: null, h1Agrees: null }), null);
  // A follows the bias, B is the other way; with no bias A is tapped and both are capped.
  const s = R.withDirections(ctx(), { a: sc(), b: sc() });
  assert.deepEqual([s.a.dir, s.b.dir], ['Long', 'Short']);
  const none = R.withDirections(ctx({ h1Agrees: false }), { a: sc({ dir: 'Short' }), b: sc() });
  assert.deepEqual([none.a.dir, none.b.dir], ['Short', 'Long']);
  assert.equal(R.noBiasCap(ctx({ h1Agrees: false })), true);
  assert.equal(R.noBiasCap(ctx()), false);
});

test('zones: the low side for a long, the high side for a short; the data wick only on a news day', () => {
  assert.ok(R.zoneOptions('Long', 'None').includes('Asia low') && !R.zoneOptions('Long', 'None').includes('Asia high'));
  assert.ok(R.zoneOptions('Short', 'None').includes('PDH') && !R.zoneOptions('Short', 'None').includes('PDL'));
  assert.ok(!R.zoneOptions('Long', 'None').includes('Data wick'));
  assert.ok(R.zoneOptions('Long', 'Data at 10:00 ET').includes('Data wick'));
  assert.ok(R.targetOptions('Data at 8:30 ET').includes('Data wick') && !R.targetOptions('None').includes('Data wick'));
  // At most two zones are kept.
  assert.equal(R.parseScenarios({ a: { zones: ['PDL', 'Asia low', 'London low'] } }, ctx()).a.zones.length, 2);
});

test('a rough R under 1.5 warns that the scenario cannot produce a trade', () => {
  assert.match(R.rrWarning('<1.5') ?? '', /can't produce a trade/);
  assert.equal(R.rrWarning('1.5–2'), null);
  assert.equal(R.rrWarning('2+'), null);
});

test('lock: nothing typed, everything tapped; the plan is read-only after, an amendment is kept beside it and flags the day', () => {
  assert.ok(R.lockMissing(R.emptyContext(), R.emptyScenarios()).length > 5);
  assert.deepEqual(R.lockMissing(ctx(), { a: sc(), b: sc({ zones: ['PDH'] }) }), []);
  const d = DB.lockReplayDay({ replay_date: '2026-03-03', instrument: 'NQ', context: ctx(), scenarios: R.withDirections(ctx(), { a: sc(), b: sc({ zones: ['PDH'] }) }), at: '2026-11-13T10:00:00.000Z' });
  assert.ok(d.locked_at);
  assert.equal(d.weekday, 'Tue');
  assert.equal(d.sequence, 1);
  assert.throws(() => DB.lockReplayDay({ replay_date: '2026-03-04', instrument: 'NQ', context: ctx(), scenarios: R.emptyScenarios(), at: '2026-11-13T10:05:00.000Z' }), /Close the current replay day/);
  const amended = DB.amendReplayDay(d.id, ctx({ open: 'EQ' }), d.scenarios);
  assert.ok(amended.amended_at);
  assert.equal(amended.context.open, 'Discount', 'the locked original is untouched');
  assert.equal(amended.amended_context?.open, 'EQ');
  assert.equal(R.planOf(amended).context.open, 'Discount', 'trades and Stats read the original');
});

test('days number within a sitting; ending the sitting, or a later calendar date, starts Day 1 again', () => {
  const first = DB.activeReplayDay()!;
  DB.closeReplayDay(first.id, { outcome: 'A', took_a: 'yes', took_b: null, ends_sitting: false });
  const second = DB.lockReplayDay({ replay_date: R.nextWeekday('2026-03-03'), instrument: 'NQ', context: ctx(), scenarios: first.scenarios, at: '2026-11-13T10:30:00.000Z' });
  assert.deepEqual([second.sequence, second.sitting_id, second.replay_date], [2, first.sitting_id, '2026-03-04']);
  DB.closeReplayDay(second.id, { outcome: 'C', took_a: null, took_b: null, ends_sitting: true });
  const third = DB.lockReplayDay({ replay_date: '2026-03-05', instrument: 'NQ', context: ctx(), scenarios: first.scenarios, at: '2026-11-13T11:00:00.000Z' });
  assert.equal(third.sequence, 1);
  assert.notEqual(third.sitting_id, first.sitting_id);
  assert.equal(R.nextWeekday('2026-03-06'), '2026-03-09', 'Friday → Monday');
});

test('"Did I take it?" is read off the trades of the day linked to the scenario', () => {
  assert.equal(R.tookFromTrades([{ plan_scenario: 'A', decision: 'pass' }, { plan_scenario: 'A', decision: 'take' }], 'A'), 'yes');
  assert.equal(R.tookFromTrades([{ plan_scenario: 'B', decision: 'missed' }], 'B'), 'missed');
  assert.equal(R.tookFromTrades([{ plan_scenario: 'B', decision: 'take' }], 'A'), null);
  assert.deepEqual(R.playedOf('both'), ['A', 'B']);
});

const step1 = (x: Record<string, unknown> = {}) => ({
  date: '2026-03-05T09:45', instrument: 'NQ', direction: 'Long', session: 'NY AM', reason: 'Backtest replay',
  setup_type: 'iFVG', htf_bias: 'With bias', premium_discount: 'Discount', target_type: 'PDH/PDL',
  outcome: 'Win', r_multiple: null, account: 'Backtest (FX Replay)', status: 'Live', explanation: '', lesson: '',
  row_sweep: 2, row_inversion: 2, row_path: 2, row_target: 2, singular_gap: true, plan_scenario: 'A', leg_location: 'Discount', planned_rr: '2',
  decision: 'take', decided_at: '2026-11-13T11:05:00.000Z', decision_seconds: 12, decision_limit: 40, grade_override: false, ...x,
});
const save = (x: Record<string, unknown>) => { const r = parseTradeInput(step1(x)); if (!r.ok) throw new Error(r.error); return createTrade(applyRules(r.value, null)); };

test('trading without a plan: the scenario is Unplanned and the grade is capped at B; a no-bias day caps A at B too', () => {
  const noPlan = save({ plan_scenario: 'none', replay_day_id: null });
  assert.equal(noPlan.grade_letter, 'B');
  assert.equal(noPlan.replay_day_id, null);
  const day = DB.activeReplayDay()!;
  const planned = save({ replay_day_id: day.id });
  assert.equal(planned.replay_day_id, day.id);
  assert.equal(planned.grade_letter, 'A+', 'a biased day: A stays A+');
  DB.closeReplayDay(day.id, { outcome: 'A', took_a: 'yes', took_b: null, ends_sitting: false });
  const flat = DB.lockReplayDay({ replay_date: '2026-03-06', instrument: 'NQ', context: ctx({ h1Agrees: false }), scenarios: R.withDirections(ctx({ h1Agrees: false }), { a: sc({ dir: 'Long' }), b: sc({ zones: ['PDH'] }) }), at: '2026-11-13T11:30:00.000Z' });
  const capped = save({ replay_day_id: flat.id });
  assert.equal(capped.grade_letter, 'B');
  assert.match(D.gradeV2({ ...step1(), no_bias_day: true } as never).reason, /No-bias replay day/);
});

test('the trades export groups backtests under their replay day, with the plan; an amended day says so', async () => {
  const { tradesExport } = await import('../lib/tradesExport');
  const { listTrades } = await import('../db/trades');
  const days = DB.listReplayDays();
  const trades = listTrades({ pending: true }).filter((t) => t.replay_day_id);
  const doc = tradesExport({ trades: trades.map((t) => ({ ...t, explanation: t.explanation || 'x' })), shots: new Map(), replayDays: days, now: new Date('2026-11-13T12:00:00Z') });
  assert.match(doc.markdown, /### Replay day \d+ · \w{3} 2026-03-0\d/);
  assert.match(doc.markdown, /\*\*Scenario A:\*\* Long/);
  assert.match(doc.markdown, /\*\*Scenario C:\*\* Neither trigger zone/);
  const lines = R.replayDayLines(DB.listReplayDays()[0]);
  assert.match(lines.heading, /AMENDED/);
  assert.ok(lines.lines.some((l) => /Amended after locking/.test(l)));
});

test('weekly levels and major swings: each on its side, as zones and targets; the Sweep row names them', () => {
  assert.ok(R.zoneOptions('Short', 'None').includes('PWH') && R.zoneOptions('Short', 'None').includes('Major swing high'));
  assert.ok(!R.zoneOptions('Short', 'None').includes('PWL') && !R.zoneOptions('Short', 'None').includes('Major swing low'));
  assert.ok(R.zoneOptions('Long', 'None').includes('PWL') && R.zoneOptions('Long', 'None').includes('Major swing low'));
  assert.ok(R.zoneOptions(null, 'None').includes('PWH/PWL') && R.zoneOptions(null, 'None').includes('Major swing H/L'));
  assert.ok(R.targetOptions('None').includes('PWH/PWL') && R.targetOptions('None').includes('Major swing H/L'));
  assert.match(R.MAJOR_SWING_HELP, /1H\+ swing that started a displacement leg/);
  assert.match(D.ROWS[0].defs[2], /PWH\/PWL.*major swing high\/low/);
  assert.ok(D.V2_TARGETS.some((t) => t.label === 'PWH/PWL' && t.value === 'Weekly high/low'));
  assert.ok(D.V2_TARGETS.some((t) => t.value === 'Major swing H/L'));
  // A plan with them parses back as it was.
  const c = ctx({ taken: [] });
  const s = R.parseScenarios({ a: sc({ zones: ['PWL', 'Major swing low'], targets: ['Major swing H/L'] }), b: sc({ zones: ['PWH'], targets: ['PWH/PWL'] }) }, c);
  assert.deepEqual([s.a.zones, s.a.targets, s.b.zones, s.b.targets], [['PWL', 'Major swing low'], ['Major swing H/L'], ['PWH'], ['PWH/PWL']]);
});

test('taken before the open: never a zone, never a target on that side; overnight follows; the plan lets go; copy asks again', () => {
  assert.equal(R.overnightOf([]), 'Neither');
  assert.equal(R.overnightOf(['Asia low', 'PDL']), 'Lows run');
  assert.equal(R.overnightOf(['Asia high', 'London low']), 'Both');
  const taken = ['Asia low', 'PDL', 'PWH'];
  const long = R.zoneOptions('Long', 'None', taken);
  assert.ok(!long.includes('Asia low') && !long.includes('PDL') && long.includes('London low') && long.includes('PWL'));
  assert.ok(!R.zoneOptions('Short', 'None', taken).includes('PWH'));
  // A long aims above: PWH run, so PWH/PWL is gone for a long, still there for a short (PWL untouched).
  assert.ok(!R.targetOptions('None', 'Long', taken).includes('PWH/PWL'));
  assert.ok(R.targetOptions('None', 'Short', taken).includes('PWH/PWL'));
  assert.ok(!R.targetOptions('None', 'Short', taken).includes('PDH/PDL'), 'a short aims at PDL — run');
  assert.ok(R.targetOptions('None', 'Short', ['Asia low']).includes('Session H/L'), 'one session low left is still a target');
  assert.ok(!R.targetOptions('None', 'Short', ['Asia low', 'London low']).includes('Session H/L'));
  // The plan follows: a picked zone or target that is now taken is let go.
  const c = ctx({ taken });
  const tidy = R.tidyScenarios(c, R.withDirections(c, { a: sc({ zones: ['PDL', 'London low'], targets: ['PWH/PWL'] }), b: sc({ zones: ['PDH'] }) }));
  assert.deepEqual(tidy.a.zones, ['London low']);
  assert.deepEqual(tidy.a.targets, []);
  assert.ok(R.lockMissing(c, { a: sc({ zones: ['PDL'] }), b: sc({ zones: ['PDH'] }) }).includes('A: trigger zone'), 'a taken zone does not count');
  // Not answered: owed. Parsed: overnight from the taps.
  assert.ok(R.lockMissing(ctx({ overnight: null, taken: null }), { a: sc(), b: sc({ zones: ['PDH'] }) }).includes('taken before the open'));
  assert.equal(R.parseContext({ ...ctx(), taken: ['PDH', 'nonsense'] }).overnight, 'Highs run');
  assert.deepEqual(R.parseContext({ ...ctx(), taken: ['PDH', 'nonsense'] }).taken, ['PDH']);
  // Copy last day: the plan, never yesterday's taken levels.
  const copy = R.copyPlan({ context: ctx({ taken: ['PDH'] }), scenarios: { a: sc(), b: sc() } });
  assert.equal(copy.context.taken, null);
  assert.equal(copy.context.overnight, null);
});

test('replay plans in Stats count the new zones like any other', async () => {
  const { replayStats } = await import('../lib/replayStats');
  const day = { ...R.emptyScenarios(), id: 'd1', closed_at: 'x', outcome: 'A', amended_at: null, scenarios: { a: sc({ zones: ['Major swing low', 'PWL'] }), b: sc({ zones: ['PWH'] }) } } as never;
  const { BACKTEST } = await import('../lib/domain');
  const trade = { id: 't', account: BACKTEST, decision: 'take', r_multiple: 2, replay_day_id: 'd1', deleted_at: null, plan_scenario: 'A' } as never;
  const z = replayStats([day], [trade]).zones;
  assert.deepEqual(z.map((x) => x.label).sort(), ['Major swing low', 'PWH', 'PWL']);
  assert.ok(z.every((x) => x.win === 1));
});

test('a wrong replay date is put right: the day and its trades move, the plan is not amended', () => {
  const last = DB.lastReplayDay();
  if (last && !last.closed_at) DB.closeReplayDay(last.id, { outcome: 'C', took_a: null, took_b: null, ends_sitting: true });
  const d = DB.lockReplayDay({ replay_date: '2026-11-13', instrument: 'NQ', context: ctx({ taken: [] }), scenarios: { a: sc(), b: sc({ zones: ['PDH'] }) } });
  const t = save({ date: '2026-11-13T09:45', replay_day_id: d.id });
  const moved = DB.redateReplayDay(d.id, '2023-09-12');
  assert.deepEqual([moved.replay_date, moved.weekday, moved.amended_at], ['2023-09-12', 'Tue', null]);
  assert.equal(getTrade(t.id)!.date, '2023-09-12T09:45');
  assert.throws(() => DB.redateReplayDay(d.id, 'soon'), /YYYY-MM-DD/);
});

test('backtests on no replay day move by the day they were logged, in one go: two groups can even swap days', async () => {
  const { BACKTEST } = await import('../lib/domain');
  const mk = (date: string) => { const r = parseTradeInput({ ...step1(), account: BACKTEST, date, replay_day_id: null }); if (!r.ok) throw new Error(r.error); return createTrade(applyRules(r.value, null)); };
  const a = mk('2026-11-02T09:45'); const b = mk('2026-11-03T10:10');
  const before = DB.looseBacktestDays();
  assert.ok(before.some((g) => g.day === '2026-11-02') && before.some((g) => g.day === '2026-11-03'));
  // A swap: the 2nd's trades to the 3rd and the 3rd's to the 2nd — picked before moved, so neither drags the other along.
  DB.redateLooseBacktests([{ from: '2026-11-02', to: '2026-11-03' }, { from: '2026-11-03', to: '2026-11-02' }]);
  assert.equal(getTrade(a.id)!.date.slice(0, 16), '2026-11-03T09:45');
  assert.equal(getTrade(b.id)!.date.slice(0, 16), '2026-11-02T10:10');
  DB.redateLooseBacktests([{ from: '2026-11-03', to: '2023-09-12' }]);
  assert.equal(getTrade(a.id)!.date.slice(0, 16), '2023-09-12T09:45', 'time of day kept');
  assert.throws(() => DB.redateLooseBacktests([{ from: 'x', to: '2023-09-12' }]), /YYYY-MM-DD/);
});

test('a no-bias day with both sides run (4H bear, 1H disagrees; Asia high, Asia low, London low, PDL taken): every taken level is gone, B follows A', () => {
  const c = { ...R.emptyContext(), h4: 'Bear' as const, h1Agrees: false, taken: ['Asia high', 'Asia low', 'London low', 'PDL'], news: 'None' as const, open: 'Discount' as const };
  assert.equal(R.dayBias(c), null);
  assert.equal(R.overnightOf(c.taken), 'Both');
  const s = R.withDirections(c, { ...R.emptyScenarios(), a: { ...R.emptyScenarios().a, dir: 'Long' } });
  assert.equal(s.b.dir, 'Short', 'B is the other way of A');
  // A long triggers off an untaken low; a short off an untaken high.
  const longZones = R.zoneOptions('Long', c.news, c.taken);
  for (const gone of ['Asia low', 'London low', 'PDL']) assert.ok(!longZones.includes(gone), gone);
  assert.ok(longZones.includes('PWL') && longZones.includes('EQL'));
  const shortZones = R.zoneOptions('Short', c.news, c.taken);
  assert.ok(!shortZones.includes('Asia high'));
  assert.ok(shortZones.includes('London high') && shortZones.includes('PDH'));
  // Targets: a long aims above (PDH and London high still there), a short below (PDL, Asia low and London low all run).
  const longT = R.targetOptions(c.news, 'Long', c.taken);
  assert.ok(longT.includes('PDH/PDL') && longT.includes('Session H/L'));
  assert.equal(R.targetLeft('Session H/L', 'Long', c.taken), 'London high', 'the chip names the high still there');
  assert.equal(R.targetLeft('PDH/PDL', 'Long', c.taken), null, 'nothing of it taken: no note');
  const shortT = R.targetOptions(c.news, 'Short', c.taken);
  assert.ok(!shortT.includes('PDH/PDL') && !shortT.includes('Session H/L'));
  assert.ok(shortT.includes('PWH/PWL'));
});

test('the confirmation is the strategy: never required to lock, shown as the fixed rule; a kill switch for a trigger before the open', () => {
  const plan = { a: sc({ confirm: [] }), b: sc({ confirm: [], zones: ['PDH'], target: 'Session H/L' }) };
  assert.ok(!R.lockMissing(ctx(), plan).some((m) => /confirmation/.test(m)), 'no confirmation asked');
  assert.equal(R.confirmText([]), 'Sweep + iFVG close · HTF FVG delivery + iFVG close for extra');
  assert.equal(R.confirmText(['CISD']), 'CISD', 'an older day keeps what it picked');
  assert.ok((R.KILLS as readonly string[]).includes('Triggered before the market open'));
});

test('a scenario tapped on the plan fills Step 1: scenario, direction, target and planned R — never a rubric row', () => {
  const day = { context: ctx(), scenarios: { a: sc({ targets: ['PWH/PWL', 'PDH/PDL'], rr: '1.5–2' }), b: sc({ zones: ['PDH'], targets: ['HTF FVG'], rr: '<1.5' }) } };
  assert.deepEqual(R.planPrefill(day, 'a'), { scenario: 'A', direction: 'Long', target_type: 'Weekly high/low', planned_rr: '1.5' });
  assert.deepEqual(R.planPrefill(day, 'b'), { scenario: 'B', direction: 'Short', target_type: 'HTF FVG (1H/4H)', planned_rr: null }, 'under 1.5R is left to tap');
  // Every plan target maps to a value Step 1 can store.
  const stored = D.V2_TARGETS.map((t) => t.value);
  for (const t of ['PDH/PDL', 'PWH/PWL', 'Session H/L', 'EQH/EQL', 'ITH/ITL', 'Major swing H/L', 'HTF FVG', 'Data wick']) {
    const p = R.planPrefill({ context: ctx(), scenarios: { a: sc({ targets: [t] }), b: sc() } }, 'a');
    assert.ok(p.target_type && stored.includes(p.target_type), `${t} → ${p.target_type}`);
  }
});

test('first targets: an older plan keeps up to three as stored (it cannot be re-locked as is); a day planned with one target (the old shape) still reads', () => {
  const c = ctx();
  const s = R.parseScenarios({ a: { ...sc(), targets: ['PDH/PDL', 'PWH/PWL', 'Session H/L', 'EQH/EQL'] }, b: { ...sc({ zones: ['PDH'] }), targets: undefined, target: 'Session H/L' } }, c);
  assert.deepEqual(s.a.targets, ['PDH/PDL', 'PWH/PWL', 'Session H/L'], 'three at most');
  assert.deepEqual(s.b.targets, ['Session H/L'], 'the old single target, as a list');
  assert.deepEqual(R.withTargets({ dir: 'Long', zones: ['PDL'], target: 'PDH/PDL' }).targets, ['PDH/PDL'], 'read from the database as stored');
  assert.match(R.scenarioLine(s.a), /PDH \/ PWH \/ Session high/, 'read for its direction');
  assert.ok(R.lockMissing(c, { a: s.a, b: s.b }).includes('A: first target'), 'one first target to lock now');
  assert.ok(!R.lockMissing(c, { a: { ...s.a, targets: ['PDH/PDL'] }, b: s.b }).includes('A: first target'));
  assert.ok(R.lockMissing(c, { a: { ...s.a, targets: [] }, b: s.b }).includes('A: first target'));
});

test('the morning plan tapped: its scenario, direction, first target type and planned R — on a real account', () => {
  const a = { 'plans.aDir': 'Long', 'plans.aTarget': ['Weekly high/low', 'PDH/PDL'], 'plans.aRR': '2+', 'plans.bDir': 'Short', 'plans.bTarget': 'LRLR (trendline)', 'plans.bRR': '<1.5' };
  assert.deepEqual(R.prepPrefill(a, 'a'), { scenario: 'A', direction: 'Long', target_type: 'Weekly high/low', planned_rr: '2' });
  assert.deepEqual(R.prepPrefill(a, 'b'), { scenario: 'B', direction: 'Short', target_type: null, planned_rr: null }, 'a target Step 1 cannot store, and under 1.5R, are left to tap');
  assert.deepEqual([...R.PLAN_ACCOUNTS], ['Live', 'Demo', 'Eval', 'Funded'], 'never a backtest');
});

test('kill switches are a list (a day planned with one reads in), no HTF FVG zones offered, rough R no longer asked', () => {
  const ctx = R.parseContext({ h4: 'Bull', h1Agrees: true, taken: [], news: 'None', open: 'Discount', drawSide: 'Unclear' });
  const old = R.parseScenarios({ a: { zones: ['PDL', 'HTF FVG 15m'], targets: ['PDH/PDL'], rr: '2+', kill: 'Never reaches the zone' }, b: {} }, ctx);
  assert.deepEqual(old.a.kills, ['Never reaches the zone'], 'one kill switch, read in as a list');
  assert.deepEqual(old.a.zones, ['PDL', 'HTF FVG 15m'], 'an old HTF zone is kept on the old day');
  assert.equal(old.a.rr, '2+', 'and its rough R');
  assert.ok(!R.zoneOptions('Long', 'None').some((z) => z.startsWith('HTF FVG')), 'no HTF FVG zone offered');
  const s = { a: { ...R.emptyScenario(), zones: ['PDL'], targets: ['PDH/PDL'], kills: ['Never reaches the zone', 'Sweep but no inversion', '1H closes against the bias'] as R.ReplayScenario['kills'] },
    b: { ...R.emptyScenario(), zones: ['PDH'], targets: ['Session H/L'], kills: ['Opposing HTF gap forms'] as R.ReplayScenario['kills'] } };
  assert.deepEqual(R.lockMissing(ctx, s), [], 'locks without a rough R');
  assert.match(R.scenarioLine(R.parseScenarios(s, ctx).a), /kill: Never reaches the zone \/ Sweep but no inversion \/ 1H closes against the bias/);
  assert.deepEqual(R.lockMissing(ctx, { ...s, b: { ...s.b, kills: [] } }), ['B: kill switch (today, or Standing only)']);
});

/* ───────── Plan builder v3 ───────── */
const ctx3 = (x: Partial<import('../lib/replay').ReplayContext> = {}) => ({ ...R.emptyContext(), h4: 'Bull' as const, h1Agrees: true, taken: [] as string[], overnight: 'Neither' as const, news: ['None'] as import('../lib/replay').ReplayContext['news'], open: 'Discount' as const, drawSide: 'Above' as const, drawLevel: 'PDH/PDL' as const, ...x });

test('one first target, an optional runner, never the same level', () => {
  let sc: import('../lib/replay').ReplayScenario = { ...R.emptyScenario(), dir: 'Long' };
  sc = { ...sc, ...R.firstTargetPatch(sc, 'PDH/PDL') };
  assert.deepEqual(sc.targets, ['PDH/PDL']);
  sc = { ...sc, ...R.firstTargetPatch(sc, 'PWH/PWL') };
  assert.deepEqual(sc.targets, ['PWH/PWL'], 'single-select: the new pick replaces the old');
  sc = { ...sc, ...R.runnerPatch(sc, 'Major swing H/L') };
  assert.equal(sc.runner, 'Major swing H/L');
  sc = { ...sc, ...R.runnerPatch(sc, 'PWH/PWL') };
  assert.deepEqual([sc.runner, sc.targets], ['PWH/PWL', []], 'the first target tapped in Runner moves out of First target');
  sc = { ...sc, ...R.firstTargetPatch(sc, 'PWH/PWL') };
  assert.deepEqual([sc.targets, sc.runner], [['PWH/PWL'], null], 'and the other way round');
  const s = { a: { ...sc, zones: ['PDL'], kills: ['Opposing HTF gap forms'] as never }, b: { ...R.emptyScenario(), zones: ['PDH'], targets: ['PDH/PDL', 'Session H/L'], standingOnly: true } };
  assert.ok(R.lockMissing(ctx3(), s).includes('B: first target'), 'two first targets do not lock');
});

test('no R anywhere in a new plan: not asked, not required, not in the summary line', () => {
  const s = { a: { ...R.emptyScenario(), zones: ['PDL'], targets: ['PDH/PDL'], kills: ['Opposing HTF gap forms'] as never }, b: { ...R.emptyScenario(), zones: ['PDH'], targets: ['PDH/PDL'], standingOnly: true } };
  assert.deepEqual(R.lockMissing(ctx3(), s), []);
  assert.ok(!/R\b|rough/i.test(R.summaryLine({ ...s.a, dir: 'Long' }).replace(/runner/, '')));
  assert.equal(R.emptyScenario().rr, null);
});

test('the draw: its side\'s levels only, without any taken before the open', () => {
  assert.deepEqual(R.drawLevelOptions('Above', []), ['PDH/PDL', 'PWH/PWL', 'Session H/L', 'EQH/EQL', 'Major swing H/L', 'HTF FVG']);
  assert.ok(!R.drawLevelOptions('Above', ['PDH']).includes('PDH/PDL'), 'PDH taken: not a draw above');
  assert.ok(R.drawLevelOptions('Below', ['PDH']).includes('PDH/PDL'), 'but PDL is still a draw below');
  assert.ok(!R.drawLevelOptions('Above', ['Asia high', 'London high']).includes('Session H/L'));
  assert.deepEqual(R.drawLevelOptions('Unclear', []), []);
  assert.equal(R.drawLabel('Major swing H/L', 'Below'), 'Major swing low');
  assert.ok(R.lockMissing(ctx3({ drawSide: null, drawLevel: null }), R.emptyScenarios()).includes('draw side'));
  assert.ok(R.lockMissing(ctx3({ drawLevel: null }), R.emptyScenarios()).includes('draw level'));
  assert.ok(!R.lockMissing(ctx3({ drawSide: 'Unclear', drawLevel: null }), R.emptyScenarios()).includes('draw level'), 'Unclear needs no level');
});

test('the Read strip: each flag on its own rule, and nothing on a clean day', () => {
  const f = (x: Partial<import('../lib/replay').ReplayContext>) => R.readFlags(ctx3(x), '2026-11-25');
  assert.deepEqual(f({}), [], 'a clean day: no conflicts');
  assert.ok(f({ open: 'Premium' }).includes('Long from premium: A needs a discount retrace first'));
  assert.ok(f({ h4: 'Bear', open: 'Discount', drawSide: 'Below' }).includes('Short from discount: A needs a premium retrace first'));
  for (const lvl of ['PDH', 'London high', 'Asia high', 'PWH']) assert.ok(f({ taken: [lvl] }).includes('Buyside already run pre-open: is the draw above still there?'), lvl);
  for (const lvl of ['PDL', 'London low', 'Asia low', 'PWL']) assert.ok(f({ h4: 'Bear', open: 'Premium', drawSide: 'Below', taken: [lvl] }).includes('Sellside already run pre-open: is the draw below still there?'), lvl);
  assert.ok(f({ drawSide: 'Below' }).includes('Draw disagrees with bias'));
  assert.ok(f({ drawSide: 'Unclear', drawLevel: null }).includes('No clear draw'));
  assert.ok(f({ overnight: 'Both' }).includes('Both sides run overnight: chop risk, C more likely'));
  assert.ok(f({ news: ['Data at 10:00 ET'] }).includes('Data at 09:00 inside the window'), 'shown on the trader\'s clock (UTC−6 in tests)');
  assert.ok(f({ news: ['Data at 8:30 ET'] }).includes('Data at 07:30 before the open'));
  assert.ok(f({ news: ['Afternoon FOMC or speaker'] }).includes('Afternoon event: flat before it'));
  assert.deepEqual(R.readFlags(ctx3({ news: ['Data at 10:00 ET'] }), '2026-11-25', { news: false }), [], 'a replay day: news is plain context');
  assert.deepEqual(f({ h4: 'Bull', h1Agrees: false, open: 'Premium', taken: ['PDH'] }), [], 'no bias: the bias flags stay quiet');
});

test('news: several releases, None alone, the red folder ticked and held, the blackout window', () => {
  assert.deepEqual(R.nextNews(null, ['Data at 8:30 ET', 'Data at 10:00 ET']), ['Data at 8:30 ET', 'Data at 10:00 ET']);
  assert.deepEqual(R.nextNews(['Data at 8:30 ET'], ['Data at 8:30 ET', 'None']), ['None'], 'None clears the others');
  assert.deepEqual(R.nextNews(['None'], ['None', 'Data at 10:00 ET']), ['Data at 10:00 ET'], 'a release clears None');
  assert.equal(R.nextNews(['None'], []), null);
  assert.deepEqual(R.newsInWindow(['Data at 8:30 ET', 'Data at 10:00 ET']).map((x) => x.item), ['Data at 10:00 ET'], 'only the open to the cutoff');
  assert.deepEqual(R.newsBlackouts(['Data at 10:00 ET']), [{ from: '09:55', to: '10:05' }], 'five minutes before to the close of the release\'s 5m candle');
  assert.deepEqual(R.newsBlackouts(['Data at 8:30 ET', 'Afternoon FOMC or speaker']), []);
  assert.deepEqual(R.blackoutLines(R.newsBlackouts(['Data at 10:00 ET']), '2026-11-25'), ['No entries 08:55–09:05']);
  assert.ok(R.inBlackout([{ from: '09:55', to: '10:05' }], 600) && R.inBlackout([{ from: '09:55', to: '10:05' }], 595), 'an entry inside is warned');
  assert.ok(!R.inBlackout([{ from: '09:55', to: '10:05' }], 605) && !R.inBlackout([{ from: '09:55', to: '10:05' }], 594));
  // The red folder: ticked by the news, and a tap cannot let it go while the release is in the window.
  let sc = R.withNewsKill({ ...R.emptyScenario() }, true);
  assert.deepEqual(sc.kills, [R.AUTO_NEWS_KILL]);
  sc = R.withNewsKill({ ...sc, ...R.killsPatch(sc, [], true) }, true);
  assert.ok(sc.kills.includes(R.AUTO_NEWS_KILL), 'un-ticking does not hold while the news chip is on');
  assert.deepEqual(R.withNewsKill(sc, false).kills, [], 'let go with the news');
});

test('kill switches: the standing rules are never asked; one today chip or Standing only', () => {
  assert.equal(R.STANDING_KILLS.length, 7);
  assert.ok(R.STANDING_KILLS.every((k) => !(R.TODAY_KILLS as readonly string[]).includes(k)));
  const base = { a: { ...R.emptyScenario(), zones: ['PDL'], targets: ['PDH/PDL'] }, b: { ...R.emptyScenario(), zones: ['PDH'], targets: ['PDH/PDL'] } };
  assert.ok(R.lockMissing(ctx3(), base).includes('A: kill switch (today, or Standing only)'));
  let a = { ...base.a, ...R.killsPatch(base.a, [R.STANDING_ONLY]) };
  assert.equal(a.standingOnly, true);
  assert.ok(!R.lockMissing(ctx3(), { ...base, a }).includes('A: kill switch (today, or Standing only)'));
  a = { ...a, ...R.killsPatch(a, [R.STANDING_ONLY, 'Opposing HTF gap forms']) };
  assert.deepEqual([a.standingOnly, a.kills], [false, ['Opposing HTF gap forms']], 'a today chip lets go of Standing only');
  a = { ...a, ...R.killsPatch(a, ['Opposing HTF gap forms', R.STANDING_ONLY]) };
  assert.deepEqual([a.standingOnly, a.kills], [true, []], 'and Standing only lets go of the today chips');
  const old = { ...R.emptyScenario(), kills: ['Never reaches the zone', 'Opposing HTF gap forms'] as never };
  assert.deepEqual({ ...old, ...R.killsPatch(old, []) }.kills, ['Never reaches the zone'], 'an older plan\'s standing kill switch stays as stored');
});

test('chips read for their direction; the stored values do not change', () => {
  assert.equal(R.dirLabel('PWH/PWL', 'Long'), 'PWH');
  assert.equal(R.dirLabel('ITH/ITL', 'Short'), 'ITL');
  assert.equal(R.dirLabel('Major swing H/L', 'Long'), 'Major swing high');
  assert.equal(R.dirLabel('Session H/L', 'Short'), 'Session low');
  assert.equal(R.dirLabel('PDH/PDL', null), 'PDH/PDL', 'no direction yet: the pair');
  assert.ok(R.zoneOptions('Long', null, null).every((z) => !/\//.test(z)), 'a long waits at lows: no combined zone labels');
  assert.equal(R.summaryLine({ dir: 'Long', zones: ['London low', 'ITL'], targets: ['ITH/ITL'], runner: 'Major swing H/L' }), 'Long · London low / ITL → ITH · runner Major swing high');
  assert.deepEqual(R.hiddenTaken('zones', 'Short', ['Asia high', 'London high', 'PDH', 'PDL']), ['Asia high', 'London high', 'PDH']);
  assert.deepEqual(R.hiddenTaken('targets', 'Long', ['PDL', 'PWH']), ['PWH']);
});

test('"Copy yesterday\'s scenarios": never the context; copied groups are not done until tapped', () => {
  const yesterday = { scenarios: { a: { ...R.emptyScenario(), dir: 'Long' as const, zones: ['PDL'], targets: ['PDH/PDL'], runner: 'PWH/PWL', kills: ['Opposing HTF gap forms', R.AUTO_NEWS_KILL] as never },
    b: { ...R.emptyScenario(), dir: 'Short' as const, zones: ['PDH'], targets: ['PDH/PDL'], standingOnly: true } } };
  const s = R.copyScenarios(yesterday);
  assert.deepEqual([s.a.zones, s.a.targets, s.a.runner, s.a.kills, s.b.standingOnly], [['PDL'], ['PDH/PDL'], 'PWH/PWL', ['Opposing HTF gap forms'], true], 'the news red folder is not copied: it follows today\'s news');
  assert.equal(s.a.dir, null, 'the direction comes from today\'s bias');
  // copyScenarios returns scenarios only: there is nothing of the context to copy.
  assert.ok(!('context' in s));
  const ids = R.copiedGroups(s);
  assert.deepEqual(ids, ['a-zones', 'a-target', 'a-runner', 'a-kill', 'b-zones', 'b-target', 'b-kill']);
  assert.deepEqual(R.copiedMissing(['a-target']), ['A: confirm the copied first target']);
  assert.deepEqual(R.copyScenarios({ scenarios: { a: { ...R.emptyScenario(), targets: ['PDH/PDL', 'PWH/PWL'] }, b: R.emptyScenario() } }).a.targets, [], 'an older multi-target plan copies no first target');
});

test('older plans read in untouched: several first targets kept and flagged, one news choice read as a list', () => {
  const ctx = R.parseContext({ h4: 'Bull', h1Agrees: true, taken: [], news: 'Data at 8:30 ET', open: 'Discount' });
  assert.deepEqual(ctx.news, ['Data at 8:30 ET'], 'a stored single choice is a list of one');
  assert.equal(ctx.drawSide, null, 'no draw on an older day');
  const s = R.parseScenarios({ a: { zones: ['PDL'], targets: ['PDH/PDL', 'PWH/PWL', 'Session H/L'], kills: ['Never reaches the zone'] }, b: {} }, ctx);
  assert.deepEqual(s.a.targets, ['PDH/PDL', 'PWH/PWL', 'Session H/L'], 'kept as stored, not guessed into one');
  assert.ok(R.isLegacyMultiTarget(s.a) && !R.isLegacyMultiTarget({ targets: ['PDH/PDL'] }));
  assert.deepEqual(s.a.kills, ['Never reaches the zone']);
  const saved = R.parseContext({ ...ctx, read: ['No clear draw'], blackout: [{ from: '09:55', to: '10:05' }], openRef: 'overnight', drawSide: 'Unclear' });
  assert.deepEqual([saved.read, saved.blackout, saved.openRef, saved.drawSide], [['No clear draw'], [{ from: '09:55', to: '10:05' }], 'overnight', 'Unclear'], 'the Read strip, the blackout and the reference are kept on the plan');
});
