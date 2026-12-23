import test from 'node:test';
import assert from 'node:assert/strict';
import { calendarFilter, drawnFilter } from '../lib/calendarFilter';
import { offeredWidth } from '../db/thumbs';
import { utcOffsetLabel } from '../lib/traderZone';

const none = { period: 'all' as const, sessions: [], dirs: [], pregraded: false };

test('the Calendar draws the saved filter the first time, and an address wins over it', () => {
  assert.deepEqual(calendarFilter([], 'all', none), { account: 'All' });
  assert.deepEqual(calendarFilter([], 'real', none), { account: 'real' });
  assert.deepEqual(calendarFilter(['Demo|eval 2'], 'all', { ...none, dirs: ['Long'], pregraded: true }), { account: 'Demo', label: 'eval 2', dir: 'Long', pregraded: '1' });
  assert.deepEqual(calendarFilter(['Demo', 'Live'], 'all', none), { accts: 'Demo,Live' });
  const cookie = new URLSearchParams(calendarFilter(['Demo|eval 2'], 'all', none)).toString();
  assert.deepEqual(drawnFilter({ month: '2026-03' }, cookie), { account: 'Demo', label: 'eval 2' });
  assert.deepEqual(drawnFilter({ account: 'Live' }, cookie), { account: 'Live' });
  assert.deepEqual(drawnFilter({}, null), {});
});

test('a picture asked for in a width in between gets the next copy up, never the original', () => {
  assert.equal(offeredWidth(1400), 1600);
  assert.equal(offeredWidth(360), 480);
  assert.equal(offeredWidth(240), 320);
  assert.equal(offeredWidth(720), 720);
  assert.equal(offeredWidth(4000), null);
  assert.equal(offeredWidth(NaN), null);
});

test('the clock is named by its distance from UTC', () => {
  const was = process.env.SIGNATURE_TRADER_UTC_OFFSET;
  try {
    for (const [h, s] of [['-6', 'UTC−6'], ['5.5', 'UTC+5:30'], ['0', 'UTC']] as const) {
      process.env.SIGNATURE_TRADER_UTC_OFFSET = h;
      assert.equal(utcOffsetLabel(0), s);
    }
  } finally { if (was === undefined) delete process.env.SIGNATURE_TRADER_UTC_OFFSET; else process.env.SIGNATURE_TRADER_UTC_OFFSET = was; }
});
