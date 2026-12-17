/*
  Path horizons (059) on the database: a payout logged in Prop is split into funds once, a plan edit applies
  to later payouts only, unlocks latch, Next waits for the main path unless Supporting, Promote, the archive,
  the export round trip and the rollback. Nothing that existed before is changed.
*/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

process.env.SIGNATURE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'signature-horizons-'));
process.env.SIGNATURE_MIGRATIONS_DIR = path.resolve('db/migrations');

const { getDb } = await import('../db/index');
const H = await import('../db/horizons');
const P = await import('../db/path');
const { PRESETS } = await import('../lib/prop');
const hub = await import('../app/api/prop/route');
const payouts = await import('../app/api/prop/[id]/payouts/route');
const onePayout = await import('../app/api/prop/payouts/[pid]/route');
const route = await import('../app/api/horizons/route');

const json = (body: unknown) => new Request('http://x/api', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const act = async (body: Record<string, unknown>) => {
  const r = await route.POST(json(body));
  return { status: r.status, body: await r.json() };
};
const sum = (ls: { amount: number }[]) => Math.round(ls.reduce((s, l) => s + l.amount, 0) * 100) / 100;

let accountId = '';
async function funded(label: string) {
  const preset = PRESETS.findIndex((p) => p.phase === 'funded');
  const r = await hub.POST(json({ preset, label, started_on: '2026-01-05' }));
  assert.equal(r.status, 201);
  return (await r.json()).account.id as string;
}
async function payout(date: string, amount: number, extra: Record<string, unknown> = {}) {
  const r = await payouts.POST(json({ date, amount, ...extra }), ctx(accountId));
  assert.equal(r.status, 201);
  return (await r.json()).payout as { id: string; received: number | null };
}

test('the seeds: six funds, the plan, three items with the stages and the linked skill', () => {
  const s = H.horizonsSummary('2026-12-17');
  assert.deepEqual(s.funds.map((f) => f.id), ['buffer', 'parents', 'account_budget', 'real_estate', 'car', 'fun']);
  assert.equal(s.settings.living, 900);
  assert.equal(s.bufferTarget, 5400);
  assert.equal(s.phase, 'A');
  assert.deepEqual(s.items.map((i) => i.id), ['sd-parents', 'sd-parents-retire', 'sd-cr-property', 'sd-real-estate', 'sd-car']);
  assert.ok(s.items.every((i) => i.status === 'locked'));
  const retire = s.items.find((i) => i.id === 'sd-parents-retire')!;
  assert.equal(retire.view.conditions[0].text, 'Needs a number: their monthly expenses');
  const parents = s.items.find((i) => i.id === 'sd-parents')!;
  assert.equal(parents.view.conditions[0].text, 'No payout yet');
  const car = s.items.find((i) => i.id === 'sd-car')!;
  assert.equal(car.will_not, 'No car on installments.');
  assert.equal(car.view.conditions.length, 3);
  const re = s.items.find((i) => i.id === 'sd-real-estate')!;
  assert.match(re.view.conditions[3].text, /Needs a number/);
  assert.equal(s.payoutCount, 0);
  assert.equal(s.average, null);
});

test('a payout logged in Prop splits into funds once, and unlocks Support my parents', async () => {
  accountId = await funded('Funded-1');
  const p = await payout('2026-11-10', 1000, { received: 1000, note: 'First one. Breathe.' });
  const s = H.horizonsSummary('2026-12-17');
  const view = s.payouts.find((x) => x.id === p.id)!;
  assert.equal(sum(view.lines), 1000);
  assert.equal(view.lines.find((l) => l.fund_id === 'buffer')!.amount, 600);
  assert.ok(view.lines.every((l) => l.phase === 'A'));
  assert.deepEqual(view.unlocked, ['Support my parents']);
  assert.equal(s.funds.find((f) => f.id === 'buffer')!.balance, 600);
  // Syncing again does not split it twice.
  H.syncHorizons('2026-12-17');
  assert.equal(getDb().prepare('SELECT COUNT(*) AS n FROM fund_moves WHERE payout_id = ?').get(p.id)!.n, 4);
  const item = H.horizonsSummary('2026-12-17').items.find((i) => i.id === 'sd-parents')!;
  assert.equal(item.status, 'unlocked');
  assert.equal(item.unlocked_by, p.id);
});

test('requested payouts wait; a payout no longer paid takes its split back, unlocks stay', async () => {
  const p = await payout('2026-12-02', 500, { status: 'requested' });
  assert.equal(H.horizonsSummary('2026-12-17').payouts.some((x) => x.id === p.id), false);
  await onePayout.PATCH(new Request('http://x', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'paid', received: 500 }) }), { params: Promise.resolve({ pid: p.id }) });
  assert.equal(sum(H.horizonsSummary('2026-12-17').payouts.find((x) => x.id === p.id)!.lines), 500);
  await onePayout.DELETE(new Request('http://x', { method: 'DELETE' }), { params: Promise.resolve({ pid: p.id }) });
  const s = H.horizonsSummary('2026-12-17');
  assert.equal(s.funds.find((f) => f.id === 'buffer')!.balance, 600);
  assert.equal(s.items.find((i) => i.id === 'sd-parents')!.status, 'unlocked');
});

test('the Buffer fills, the phase switches by itself, and a crossing payout is cut at the target', async () => {
  // 4,800 more is needed at 60% → 8,000 under phase A; 2,000 more goes by phase B.
  const p = await payout('2026-12-05', 10000, { received: 10000 });
  const s = H.horizonsSummary('2026-12-17');
  const v = s.payouts.find((x) => x.id === p.id)!;
  assert.equal(sum(v.lines.filter((l) => l.phase === 'A')), 8000);
  assert.equal(sum(v.lines.filter((l) => l.phase === 'B')), 2000);
  assert.equal(s.funds.find((f) => f.id === 'buffer')!.balance, 5400);
  assert.equal(s.funds.find((f) => f.id === 'car')!.balance, 500);
  assert.equal(s.phase, 'B');
});

test('a plan edit applies to future payouts only', async () => {
  const before = H.horizonsSummary('2026-12-17').funds.map((f) => [f.id, f.balance]);
  assert.equal((await act({ action: 'plan', phase_a: { buffer: 50, fun: 40 }, phase_b: { car: 100 } })).status, 400);
  const r = await act({ action: 'plan', phase_a: { buffer: 60, parents: 10, account_budget: 20, fun: 10 }, phase_b: { car: 50, real_estate: 50 } });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.funds.map((f: { id: string; balance: number }) => [f.id, f.balance]), before);
  const p = await payout('2026-12-12', 1000, { received: 1000 });
  const v = H.horizonsSummary('2026-12-17').payouts.find((x) => x.id === p.id)!;
  assert.deepEqual(v.lines.map((l) => [l.fund_id, l.amount]).sort(), [['car', 500], ['real_estate', 500]]);
});

test('spent money leaves a fund, virtually', async () => {
  const r = await act({ action: 'spend', fund: 'fun', amount: 50, date: '2026-12-13', note: 'Dinner' });
  assert.equal(r.status, 200);
  assert.equal(r.body.moves[0].amount, -50);
  const fun = r.body.funds.find((f: { id: string }) => f.id === 'fun');
  assert.equal(fun.balance, 100 + 800 + 200 - 50); // 10% of each payout's phase A and B parts
  assert.equal((await act({ action: 'unspend', id: r.body.moves[0].id })).body.funds.find((f: { id: string }) => f.id === 'fun').balance, 1100);
});

test('parents\' expenses unblock Stage 2; the streak and the average are calendar months', async () => {
  const r = await act({ action: 'settings', parents: 600 });
  const retire = r.body.items.find((i: { id: string }) => i.id === 'sd-parents-retire');
  assert.equal(retire.view.conditions[0].target, 3000);
  assert.equal(retire.view.conditions[1].text, '2 of 6 months');
  assert.equal(r.body.streak, 2);
  assert.equal(r.body.average, Math.round((1000 + 11000) / 6 * 100) / 100);
});

test('manual conditions confirm with a note; the linked skill unlocks', async () => {
  const s = H.horizonsSummary('2026-12-17');
  const c = s.items.find((i) => i.id === 'sd-cr-property')!.view.conditions[0];
  const r = await act({ action: 'manual', condition: c.id, done: true, note: 'Read the registry guide, spoke to a notary.' });
  assert.equal(r.status, 200);
  const item = r.body.items.find((i: { id: string }) => i.id === 'sd-cr-property');
  assert.equal(item.status, 'unlocked');
  const re = r.body.items.find((i: { id: string }) => i.id === 'sd-real-estate');
  assert.equal(re.view.conditions[0].met, true);
  assert.ok(r.body.trophies.some((t: { kind: string; title: string; quote: string }) => t.kind === 'item' && t.quote === 'Read the registry guide, spoke to a notary.'));
});

test('items: create with conditions, keep, drop to the archive, restore', async () => {
  const r = await act({ action: 'item', title: 'Second monitor', type: 'gear', why: 'Charts side by side.', cost: 300,
    conditions: [{ kind: 'fund_at_least', ref: 'fun', value_ref: 'cost' }, { kind: 'bogus' }] });
  assert.equal(r.status, 200);
  const item = r.body.items.find((i: { title: string }) => i.title === 'Second monitor');
  assert.equal(item.view.conditions.length, 1);
  assert.equal(item.status, 'unlocked'); // the Fun fund already holds $1,100
  assert.equal((await act({ action: 'item', title: '  ', type: 'gear' })).status, 400);
  const dropped = await act({ action: 'drop', id: 'sd-car' });
  assert.equal(dropped.body.items.find((i: { id: string }) => i.id === 'sd-car').status, 'dropped');
  const back = await act({ action: 'restore', id: 'sd-car' });
  assert.equal(back.body.items.find((i: { id: string }) => i.id === 'sd-car').status, 'locked');
});

test('promote makes a Next path; it waits for the main path unless Supporting; Now keeps every other path', async () => {
  const r = await act({ action: 'promote', id: 'sd-car' });
  const next = r.body.next;
  assert.equal(next.length, 1);
  assert.equal(next[0].name, 'Car, paid in cash');
  const pathId = next[0].path_id;
  assert.ok(H.nextPathIds().has(pathId));
  assert.equal(r.body.mainDone, false);
  const blocked = await act({ action: 'start', path: pathId });
  assert.equal(blocked.status, 400);
  await act({ action: 'supporting', path: pathId, on: true });
  const started = await act({ action: 'start', path: pathId });
  assert.equal(started.status, 200);
  assert.equal(started.body.next.length, 0);
  assert.equal(H.nextPathIds().has(pathId), false);
  // The main path is never queued.
  H.queueNext(P.primaryPath().id);
  assert.equal(H.nextPathIds().has(P.primaryPath().id), false);
});

test('the monthly prune is due once a month', async () => {
  assert.equal(H.pruneIsDue('2026-12-17'), true);
  H.markPruned('2026-12-17');
  assert.equal(H.pruneIsDue('2026-12-30'), false);
  assert.equal(H.pruneIsDue('2027-01-01'), true);
});

test('export and restore round trip, splits not doubled', () => {
  const out = H.exportHorizons() as Record<string, unknown[]>;
  for (const t of ['path_horizon', 'someday_items', 'someday_conditions', 'funds', 'fund_moves', 'payout_plans']) assert.ok(Array.isArray(out[t]), t);
  const moves = out.fund_moves.length;
  H.restoreHorizons({ ...out, fund_moves: out.fund_moves.map((m) => ({ ...(m as object), id: `copy-${(m as { id: string }).id}` })) });
  assert.equal(H.listMoves().length, moves);
});

test('the rollback removes every table and setting it added', () => {
  const file = path.join(process.env.SIGNATURE_DATA_DIR!, 'rollback.db');
  const db = new DatabaseSync(file);
  db.exec('CREATE TABLE app_settings (key TEXT PRIMARY KEY, value TEXT); CREATE TABLE data_version (id INTEGER PRIMARY KEY, v INTEGER); INSERT INTO data_version VALUES (1, 0);');
  db.exec(fs.readFileSync('db/migrations/059_path_horizons.sql', 'utf8'));
  db.exec(fs.readFileSync('db/rollback/059_path_horizons.sql', 'utf8'));
  const left = db.prepare('SELECT name FROM sqlite_master WHERE name LIKE \'%horizon%\' OR name LIKE \'%someday%\' OR name LIKE \'%fund%\' OR name LIKE \'%payout_plan%\'').all();
  assert.deepEqual(left, []);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM app_settings').get()!.n, 0);
  db.close();
});
