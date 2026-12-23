/* An imported execution handed to New trade: only the facts, and nothing from a broken note. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseExecution } from '../lib/fromExecution';

const good = { date: '2026-10-05T09:42', instrument: 'NQ', direction: 'Short', contracts: '2', pnl: '-180' };

test('a whole execution comes through as it was', () => {
  assert.deepEqual(parseExecution(JSON.stringify(good)), good);
});
test('nothing, rubbish, or a wrong date or direction opens the form empty', () => {
  for (const raw of [null, '', '{', 'null', JSON.stringify({ ...good, date: '2026-10-05' }), JSON.stringify({ ...good, direction: 'Up' })]) {
    assert.equal(parseExecution(raw), null, String(raw));
  }
});
