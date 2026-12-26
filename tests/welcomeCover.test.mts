/* The first start of the day opens under a cover, so Home never shows before the welcome; and it never covers for nothing. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { WELCOME_BOOTSTRAP, WELCOME_KEY } from '../lib/welcomeCover.ts';
import { localDay } from '../lib/day.ts';
import { welcomeLimits } from '../lib/welcome.ts';
import type { Trade } from '../lib/types.ts';

const run = (store: Record<string, string>, pathname = '/dashboard') => {
  const dataset: Record<string, string> = {}; let later: (() => void) | null = null;
  runInNewContext(WELCOME_BOOTSTRAP, { location: { pathname }, localStorage: { getItem: (k: string) => store[k] ?? null }, document: { documentElement: { dataset } }, setTimeout: (f: () => void) => { later = f; }, Date, JSON });
  return { on: 'welcomeDue' in dataset, dataset, expire: () => later?.() };
};

test('covered when today has had no welcome; not again the same day, not when it is off, never in the cockpit', () => {
  assert.equal(run({}).on, true);
  assert.equal(run({ [WELCOME_KEY]: '2000-01-01' }).on, true);
  assert.equal(run({ [WELCOME_KEY]: localDay() }).on, false);
  assert.equal(run({ 'signature:preferences': '{"dailyWelcome":false}' }).on, false);
  assert.equal(run({}, '/cockpit').on, false);
  assert.equal(run({ 'signature:preferences': '{broken' }).on, false);
});

test('the cover goes by itself, whatever happens to the welcome', () => {
  const c = run({}); c.expire();
  assert.equal('welcomeDue' in c.dataset, false);
});

const T = (id: string, risk: number | null, account = 'Live') => ({ id, date: '2026-12-01T10:00:00', pnl_dollars: null, risk_dollars: risk, r_multiple: 1, account, outcome: 'Win', deleted_at: null, undated: false } as unknown as Trade);

test('the limits: the usual size times the losses you allow, the tightest account; nothing made up', () => {
  const l = welcomeLimits([T('a', 100), T('b', 100), T('c', 300), T('d', 5000, 'Backtest (FX Replay)')], { stopAfter: 2, minConfidence: 3 }, [1500, 900]);
  assert.equal(l.usualRisk, 100); assert.equal(l.dayCost, 200); assert.equal(l.room, 900);
  const none = welcomeLimits([T('a', null)], { stopAfter: 2, minConfidence: 3 }, []);
  assert.equal(none.usualRisk, null); assert.equal(none.dayCost, null); assert.equal(none.room, null);
});
