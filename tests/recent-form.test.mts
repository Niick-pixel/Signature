import test from 'node:test';
import assert from 'node:assert/strict';
import { recentForm } from '../lib/recentForm.ts';
import { hasIntention, toggleIntention } from '../lib/intentions.ts';
import { showsMoney } from '../lib/money-text.ts';

const t = (i: number, r: number, broke: string[] = []) => ({ id: `t${i}`, date: `2026-03-${String(i).padStart(2, '0')}T14:00`, created_at: `2026-04-01T00:00:${String(60 - i).padStart(2, '0')}`, setup_type: 'iFVG', r_multiple: r, broke });

test('recent form is the last 20 by the day they happened, coloured by rules and never by result', () => {
  const form = recentForm(Array.from({ length: 25 }, (_, i) => t(i + 1, i % 2 ? 2 : -1, i === 24 ? ['Early'] : [])).reverse(), (x) => x.broke);
  assert.deepEqual([form.squares[0].id, form.squares.at(-1)!.id, form.squares.length], ['t6', 't25', 20]);
  assert.equal(form.kept, 19, 'losing trades by the rules are kept ones');
  assert.deepEqual(form.squares.at(-1)!.broke, ['Early']);
  assert.deepEqual(recentForm([], () => []), { squares: [], kept: 0 });
});

test('an intention chip joins the morning line beside what was typed, and comes out again', () => {
  let line = 'Patience at the open';
  line = toggleIntention(line, 'Stop after two losses');
  assert.equal(line, 'Patience at the open · Stop after two losses');
  assert.ok(hasIntention(line, 'Stop after two losses') && !hasIntention(line, 'Stop after'));
  assert.equal(toggleIntention(line, 'Stop after two losses'), 'Patience at the open');
  assert.equal(toggleIntention('', 'Log it right after'), 'Log it right after');
});

test('hide money knows an amount from a unit', () => {
  for (const x of ['$1,025', '−$250.00', '+$775.00', 'Won $40 today', '$ 12', '$.50']) assert.ok(showsMoney(x), x);
  for (const x of ['R / $', '$', '2.5R', '64W']) assert.ok(!showsMoney(x), x);
});
