/* Copy for discussion (lib/discussion): a week or a set of trades as a short message for the clipboard. */
import test from 'node:test';
import assert from 'node:assert/strict';
const { discussionText, oneLine, shortDay, DISCUSSION_MAX_TRADES } = await import('../lib/discussion');
const { rulesBrokenByTrade } = await import('../lib/weeklyReport');
const { BACKTEST } = await import('../lib/domain');

let n = 0;
const t = (d: string, x: Record<string, unknown> = {}) => {
  n += 1;
  return {
    id: `d${n}`, date: `${d}T09:45`, created_at: `${d}T15:00:00.000Z`, account: 'Demo', status: 'Settled', outcome: 'Win', instrument: 'MNQ',
    r_multiple: 2, direction: 'Long', premium_discount: 'Discount', sweep_tier: 'major', trigger_fired: true, target_type: 'PDH/PDL',
    r_to_nearest_bucket: '2+', chk_killzone: true, chk_no_news: true, management: 'BE at 1R', mfe_r: 2, undated: false,
    setup_type: 'iFVG', grade_letter: 'A', checklist_score: 85, mistake_tags: [], worked_tags: [], explanation: '', lesson: '', screenshot_path: null,
    pnl_dollars: null, risk_dollars: null, fees_dollars: null, regrade: null, drill_key: null, drill_kept: null, grade_override: null, deleted_at: null, ...x,
  } as never;
};
const doc = (trades: never[], extra: Record<string, unknown> = {}) => discussionText({
  kind: 'week', title: 'My trading week', scope: 'Mon 19 Oct to Sun 25 Oct', trades, brokenOf: rulesBrokenByTrade(trades, trades), ...extra,
});

test('a week: numbers per world, rules with their cost, a line per trade, the notes and the ask', () => {
  const trades = [
    t('2026-10-19', { r_multiple: 1.5, pnl_dollars: 148, explanation: 'Clean sweep of the Asia low, waited for the close.' }),
    t('2026-10-20', { outcome: 'Loss', r_multiple: -1, trigger_fired: false, pnl_dollars: -102, lesson: 'Wait | for the close.' }),
    t('2026-10-21', { account: BACKTEST, r_multiple: 3 }),
    t('2026-10-22', { account: 'Missed', written_before_outcome: true, r_multiple: 2 }),
    t('2026-10-22', { outcome: 'Not taken', r_multiple: null }),
  ];
  const d = doc(trades, { note: 'Felt rushed on Tuesday.', days: [{ day: '2026-10-20', text: 'Took it before the close.' }, { day: '2026-10-21', text: '  ' }], focus: 'Wait for the close' });
  const x = d.text;
  assert.match(x, /^# My trading week\n/);
  assert.match(x, /\*\*Real money:\*\* 2 trades · 1W 1L · win rate 50% · \+0\.5R · expectancy \+0\.25R · profit factor 1\.50 · net \+\$46/);
  assert.match(x, /\*\*Backtest:\*\* 1 trade · 1W 0L/, 'backtests on their own line');
  assert.ok(!/Backtest:.*net \$/.test(x), 'no money on backtests');
  assert.match(x, /\*\*Missed\*\*.*1 setup, would have made \+2\.0R/);
  assert.match(x, /\*\*Passed on purpose:\*\* 1 setup/);
  // Rules per world, never pooled.
  assert.match(x, /- \*\*Real money:\*\* every rule kept on 1 of 2 trades \(\+1\.5R\); at least one broken on 1 \(−1\.0R\)\./);
  assert.match(x, /- \*\*Backtest:\*\* every rule kept on 1 of 1 trade \(\+3\.0R\); at least one broken on 0 \(—\)\./);
  assert.match(x, /- Inversion close: real money 1 trade, −1\.0R\n/);
  assert.match(x, /My focus: Wait for the close/);
  // The table: five rows, oldest first, no stray pipes from what I wrote.
  const rows = x.split('\n').filter((l) => /^\| (Mon|Tue|Wed|Thu|Fri|Sat|Sun) /.test(l));
  assert.equal(rows.length, 5);
  assert.ok(rows.every((r) => r.split('|').length === 9), 'every row has seven cells');
  assert.match(rows[0], /\| Mon 19 Oct 09:45 \| Demo \| MNQ Long · iFVG \| A \| \+1\.5R \(\+\$148\) \| kept \| Clean sweep/);
  assert.match(rows[1], /\| −1\.0R \(−\$102\) \| broke: Inversion close \| Lesson: Wait \/ for the close\. \|/);
  assert.match(rows[3], /\+2\.0R would have \| — \|/, 'a miss is never scored on the rules');
  assert.match(rows[4], /\| passed \|/);
  assert.match(x, /\*\*My week:\*\* Felt rushed on Tuesday\./);
  assert.match(x, /\*\*Tue 20 Oct:\*\* Took it before the close\./);
  assert.ok(!/Wed 21 Oct:\*\*/.test(x), 'a blank day is left out');
  assert.match(x, /One change for next week/);
  assert.match(x, /This is 4 trades: say so where that is too few/);
  assert.deepEqual([d.trades, d.shown], [5, 5]);
  assert.ok(!/\n{3,}/.test(x), 'no runs of blank lines');
});

test('one world reads as a plain sentence; R that rounds to zero carries no sign', () => {
  const d = doc([t('2026-10-19', { r_multiple: -0.02 }), t('2026-10-20', { r_multiple: 0.01 })]);
  assert.match(d.text, /\nEvery rule kept on 2 of 2 trades \(0\.0R\); at least one broken on 0 \(—\)\./);
  assert.ok(!/−0\.0+R/.test(d.text), 'no negative zero anywhere');
});

test('an empty set says so plainly, and a trades set asks its own questions', () => {
  const e = doc([]);
  assert.match(e.text, /_No trades taken in this set\._/);
  assert.ok(!/## Rules|## Trades/.test(e.text));
  const s = discussionText({ kind: 'trades', title: '1 trade', scope: 'The list', trades: [t('2026-10-19')], brokenOf: new Map() });
  assert.match(s.text, /what separates the winners from the losers/);
  assert.ok(!/One change for next week/.test(s.text));
});

test('a long set keeps the latest and says how many older ones it left out; deleted trades never appear', () => {
  const many = Array.from({ length: DISCUSSION_MAX_TRADES + 7 }, (_, i) => t(`2026-10-${String(1 + (i % 28)).padStart(2, '0')}`));
  const gone = t('2026-10-02', { deleted_at: '2026-10-03' });
  const d = doc([...many, gone]);
  assert.deepEqual([d.trades, d.shown], [DISCUSSION_MAX_TRADES + 7, DISCUSSION_MAX_TRADES]);
  assert.match(d.text, /The latest 40; 7 older ones left out to keep this short/);
  const rows = d.text.split('\n').filter((l) => /^\| (Mon|Tue|Wed|Thu|Fri|Sat|Sun) /.test(l));
  assert.ok(!rows.some((r) => / 1 Oct /.test(r)) && rows.some((r) => / 28 Oct /.test(r)), 'the oldest are the ones left out');
  assert.match(d.text, new RegExp(`${DISCUSSION_MAX_TRADES + 7} trades · `), 'the numbers still count every trade');
});

test('one line: whitespace collapsed, pipes made safe, cut at a word', () => {
  assert.equal(oneLine('  a\n\nb |  c '), 'a b / c');
  assert.equal(oneLine('alpha beta gamma delta', 12), 'alpha beta…');
  assert.equal(oneLine(null), '');
  assert.equal(shortDay('2026-12-14'), 'Mon 14 Dec');
});
