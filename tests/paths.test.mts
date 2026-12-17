/*
  Paths (056): several paths beside the trading one, steps tracked by hand (a number, a checklist), free order,
  due dates, a step marked done by hand, promises held from any path, the export round trip, and the rollback.
*/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { inflateRawSync } from 'node:zlib';

/** Enough of a ZIP reader to pull one file out of the export. */
function unzip(buf: Buffer, want: string): Buffer {
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  let at = buf.readUInt32LE(eocd + 16);
  const count = buf.readUInt16LE(eocd + 10);
  for (let i = 0; i < count; i++) {
    const method = buf.readUInt16LE(at + 10);
    const size = buf.readUInt32LE(at + 20);
    const nameLen = buf.readUInt16LE(at + 28);
    const local = buf.readUInt32LE(at + 42);
    if (buf.subarray(at + 46, at + 46 + nameLen).toString('utf8') === want) {
      const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
      const body = buf.subarray(start, start + size);
      return method === 8 ? inflateRawSync(body) : body;
    }
    at += 46 + nameLen + buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32);
  }
  throw new Error(`${want} not in the zip`);
}

process.env.SIGNATURE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'signature-paths-'));
process.env.SIGNATURE_MIGRATIONS_DIR = path.resolve('db/migrations');

const { getDb } = await import('../db/index');
const db = await import('../db/path');
const lib = await import('../lib/path');
const { PATH_TEMPLATES, duplicateSteps } = await import('../lib/pathTemplates');
const { cleanSteps, cleanCriterion } = await import('../lib/pathInput');
const pathsRoute = await import('../app/api/path/paths/route');
const progressRoute = await import('../app/api/path/progress/route');
const stepRoute = await import('../app/api/path/step/route');
const pathRoute = await import('../app/api/path/route');

getDb();

const post = (route: { POST: (r: Request) => Promise<Response> }, body: unknown) =>
  route.POST(new Request('http://x', { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }));

test('the pure parts: every op, progress either way, units, due dates', () => {
  assert.ok(lib.compare(5, '<=', 5) && !lib.compare(5, '<', 5) && lib.compare(4, '<', 5) && lib.compare(6, '>', 5));
  assert.equal(lib.towards(500, 0, 1000), 0.5);
  assert.equal(lib.towards(6000, 10000, 2000), 0.5, 'a number that goes down: debt from 10k to 2k');
  assert.equal(lib.towards(-5, 0, 10), 0);
  assert.equal(lib.withUnit(18000, '$'), '$18,000');
  assert.equal(lib.withUnit(3, 'months'), '3 months');
  assert.equal(lib.withUnit(42, '%'), '42%');
  assert.equal(lib.dueText('2026-12-20', '2026-12-16'), 'due in 4 days');
  assert.equal(lib.dueText('2026-12-15', '2026-12-16'), 'was due yesterday');
  assert.equal(lib.dueText('2026-12-16', '2026-12-16'), 'due today');
});

test('a fresh journal: one path, the trading one, main and primary, its six steps on it', () => {
  const paths = db.listPaths();
  assert.equal(paths.length, 1);
  assert.equal(paths[0].id, 'main');
  assert.ok(paths[0].is_primary);
  assert.equal(db.syncPath().length, 6);
  assert.ok(db.listSteps().every((s) => s.path_id === 'main'));
});

test('templates: five, each with steps; a new path from one leaves the trading path as it was', async () => {
  assert.ok(PATH_TEMPLATES.length >= 5);
  for (const t of PATH_TEMPLATES) assert.ok(t.steps().length >= 1, t.id);
  const res = await post(pathsRoute, { action: 'create', template: 'life_goal', name: 'Full-time', target_date: '2027-12-31' });
  assert.equal(res.status, 201);
  const { path: p } = await res.json();
  assert.equal(p.name, 'Full-time');
  assert.equal(p.target_date, '2027-12-31');
  assert.ok(!p.is_primary);
  assert.equal(db.listSteps(p.id).length, 4);
  assert.equal(db.syncPath('main').length, 6);
  assert.equal(db.syncPath().length, 6, 'the banner still follows the trading path');
});

test('a number tracked by hand: counted up, logged, and the step finishes itself when it reaches the target', async () => {
  const p = db.listPaths().find((x) => x.name === 'Full-time')!;
  const [first, second] = db.syncPath(p.id);
  assert.equal(first.status, 'active');
  assert.equal(second.status, 'locked');
  const c = first.criteria[0];
  assert.equal(c.kind, 'number');
  let res = await post(progressRoute, { step_id: first.id, criterion_id: c.id, delta: 9000, note: 'bonus' });
  assert.equal(res.status, 200);
  let v = db.syncPath(p.id)[0];
  assert.equal(v.progress[0].value, 9000);
  assert.equal(v.progress[0].fraction, 0.5);
  assert.equal(v.progress[0].display, '$9,000 / $18,000');
  assert.equal(v.manual_state[c.id].log?.[0].note, 'bonus');
  res = await post(progressRoute, { step_id: first.id, criterion_id: c.id, value: 18000 });
  const after = db.syncPath(p.id);
  assert.equal(after[0].status, 'done');
  assert.equal(after[1].status, 'active');
  assert.ok(after[1].started_at);
  v = after[0];
  assert.equal(v.manual_state[c.id].log?.length, 2);
  assert.equal((await post(progressRoute, { step_id: first.id, criterion_id: c.id, value: 'lots' })).status, 400);
});

test('a checklist: ticked one by one, met when every item is', async () => {
  const p = db.listPaths().find((x) => x.name === 'Full-time')!;
  const step = db.listSteps(p.id).find((s) => s.title === 'Paperwork')!;
  const c = step.criteria[0];
  assert.equal(c.kind, 'checklist');
  // Locked steps take a tick too (planning ahead), but do not finish out of order.
  for (const item of c.items!) await post(progressRoute, { step_id: step.id, criterion_id: c.id, item: item.id });
  const v = db.syncPath(p.id).find((s) => s.id === step.id)!;
  assert.equal(v.progress[0].display, '4 / 4');
  assert.ok(v.progress[0].met);
  assert.equal(v.status, 'locked', 'ordered: it waits for the step before it');
  await post(progressRoute, { step_id: step.id, criterion_id: c.id, item: c.items![0].id });
  assert.equal(db.syncPath(p.id).find((s) => s.id === step.id)!.progress[0].display, '3 / 4');
});

test('marked done by hand, with a note — never on a locked step; reopening an ordered step reopens those after it', async () => {
  const p = db.listPaths().find((x) => x.name === 'Full-time')!;
  const steps = db.syncPath(p.id);
  const active = steps.find((s) => s.status === 'active')!;
  const locked = steps.find((s) => s.status === 'locked')!;
  assert.equal((await post(stepRoute, { id: locked.id, done: true })).status, 400);
  assert.equal((await post(stepRoute, { id: active.id, done: true, note: 'Good enough: two of three, and the third is green so far.' })).status, 200);
  const after = db.syncPath(p.id);
  const was = after.find((s) => s.id === active.id)!;
  assert.equal(was.status, 'done');
  assert.match(was.done_note ?? '', /Good enough/);
  assert.ok(db.listEvents().some((e) => e.kind === 'step_done' && e.step_id === active.id));
  await post(stepRoute, { id: steps[0].id, done: false });
  const reopened = db.syncPath(p.id);
  assert.equal(reopened[0].status, 'done', 'its number still meets the target, so it settles again on read');
  assert.equal(reopened.find((s) => s.id === active.id)!.status, 'active', 'reopened with it, and active again');
  assert.equal(reopened.find((s) => s.id === active.id)!.done_note, null);
});

test('a free path: every open step active at once, done in any order; reopening one leaves the rest', async () => {
  const { path: p } = await (await post(pathsRoute, { action: 'create', template: 'habit' })).json();
  assert.equal(p.mode, 'free');
  let views = db.syncPath(p.id);
  assert.ok(views.every((v) => v.status === 'active' && v.started_at));
  const last = views[views.length - 1];
  await post(progressRoute, { step_id: last.id, criterion_id: last.criteria[0].id, value: last.criteria[0].target });
  views = db.syncPath(p.id);
  assert.equal(views[views.length - 1].status, 'done');
  assert.ok(views.slice(0, -1).every((v) => v.status === 'active'));
  assert.match(lib.bannerText(views, 'free'), /^1 of 4 done/);
  await post(stepRoute, { id: views[0].id, done: true });
  await post(stepRoute, { id: views[0].id, done: false });
  assert.equal(db.syncPath(p.id).filter((v) => v.status === 'done').length, 1);
  assert.ok(lib.pathProgress(db.syncPath(p.id)) >= 0.25);
});

test('editing a path: its steps only, with due dates and new criterion kinds; the main one untouched', async () => {
  const p = db.listPaths().find((x) => x.mode === 'free')!;
  const steps = db.listSteps(p.id);
  const edited = [...steps.map((s) => ({ ...s })), {
    title: 'Pay off the card', why: '', next_action: null, commitments: [], budget: null, due_on: '2027-03-01',
    criteria: [{ id: 'debt', kind: 'number', label: 'Card balance', target: 0, start: 4000, op: '<=', unit: '$', step: 250 }],
  }];
  // A step id that belongs to the main path is not this path's to move.
  edited.push({ ...edited[edited.length - 1], id: 'backtest-sample', title: 'Sneaky', due_on: null } as never);
  const res = await pathRoute.PUT(new Request('http://x', { method: 'PUT', body: JSON.stringify({ path_id: p.id, path: { name: 'Routine', mode: 'free' }, steps: edited }) }));
  assert.equal(res.status, 200);
  assert.equal(db.getPath(p.id)!.name, 'Routine');
  const now = db.syncPath(p.id);
  assert.equal(now.length, 6);
  const card = now.find((s) => s.title === 'Pay off the card')!;
  assert.equal(card.due_on, '2027-03-01');
  assert.equal(card.progress[0].display, '$4,000 / $0');
  assert.equal(card.progress[0].fraction, 0);
  assert.equal(db.listSteps('main').find((s) => s.id === 'backtest-sample')!.title, 'Backtest sample');
  assert.notEqual(now.find((s) => s.title === 'Sneaky')!.id, 'backtest-sample');
  await post(progressRoute, { step_id: card.id, criterion_id: 'debt', delta: -1000 });
  assert.equal(db.syncPath(p.id).find((s) => s.id === card.id)!.progress[0].fraction, 0.25);
});

test('a promise made on any path holds: the trade form and purchases see it', async () => {
  const p = db.listPaths().find((x) => x.name === 'Routine')!;
  const steps = db.listSteps(p.id).map((s, i) => (i === 0 ? { ...s, commitments: [{ id: 'no-live', text: 'No live trades until the routine holds', guard: { accounts: ['Live'] } }] } : s));
  db.saveSteps(steps, p.id);
  const held = db.pathSummaryNow().held;
  assert.equal(held.find((h) => h.commitment.id === 'no-live')?.step.path_name, 'Routine', 'it says which path holds it');
  assert.ok(lib.brokenBy({ account: 'Live' }, db.allStepViews()).some((b) => b.commitment.id === 'no-live'));
});

test('the main path: any path can be it; the banner follows; the main one cannot be deleted', async () => {
  const p = db.listPaths().find((x) => x.name === 'Routine')!;
  assert.equal((await post(pathsRoute, { action: 'delete', id: 'main' })).status, 400);
  await post(pathsRoute, { action: 'primary', id: p.id });
  assert.equal(db.listPaths().filter((x) => x.is_primary).length, 1);
  const s = db.pathSummaryNow();
  assert.match(s.banner, /done/);
  assert.equal(s.name, 'Routine');
  await post(pathsRoute, { action: 'primary', id: 'main' });
  const dupe = await (await post(pathsRoute, { action: 'create', from: p.id })).json();
  assert.equal(dupe.path.name, 'Routine (copy)');
  const copy = db.syncPath(dupe.path.id);
  assert.equal(copy.length, 6);
  assert.ok(copy.every((v) => v.status === 'active' && !v.completed_at), 'a copy of the plan, none of its progress');
  assert.equal((await post(pathsRoute, { action: 'delete', id: dupe.path.id })).status, 200);
  assert.equal(db.listSteps(dupe.path.id).length, 0);
});

test('editor input is cleaned: unknown kinds, ops and metrics fall back; empty checklist items go', () => {
  const c = cleanCriterion({ id: 'x', kind: 'weird', label: 'L', op: '!=', target: 'abc' })!;
  assert.equal(c.kind, 'manual');
  assert.equal(c.op, '>=');
  assert.equal(c.target, 0);
  const l = cleanCriterion({ id: 'y', kind: 'checklist', label: 'L', items: [{ id: 'a', text: 'One' }, { id: 'a', text: 'Two' }, { text: '  ' }] })!;
  assert.deepEqual(l.items!.map((i) => i.text), ['One', 'Two']);
  assert.equal(new Set(l.items!.map((i) => i.id)).size, 2);
  const [s] = cleanSteps([{ title: 'T', due_on: 'tomorrow', criteria: [{ kind: 'auto', metric: 'nope' }] }]);
  assert.equal(s.due_on, null);
  assert.equal(s.criteria[0].metric, 'count');
  assert.equal(duplicateSteps([{ title: 'a', why: '', next_action: null, criteria: [], commitments: [], budget: null, due_on: null }]).length, 1);
});

test('export and import carry every path, its steps and their progress', async () => {
  const exportRoute = await import('../app/api/export/route');
  const importRoute = await import('../app/api/import/route');
  const res = await exportRoute.GET();
  const json = JSON.parse(unzip(Buffer.from(await res.arrayBuffer()), 'trades.json').toString('utf8')) as Record<string, unknown>;
  assert.equal(json.version, 39);
  const paths = json.paths as { id: string }[];
  assert.equal(paths.length, db.listPaths().length);
  const before = db.listSteps().map((s) => [s.id, s.path_id, JSON.stringify(s.manual_state), s.due_on]).sort();
  getDb().exec("DELETE FROM path_steps; DELETE FROM paths WHERE id <> 'main';");
  const imp = await importRoute.POST(new Request('http://x/api/import', { method: 'POST', body: JSON.stringify(json) }));
  assert.equal(imp.status, 200, await imp.clone().text());
  assert.equal(db.listPaths().length, paths.length);
  assert.deepEqual(db.listSteps().map((s) => [s.id, s.path_id, JSON.stringify(s.manual_state), s.due_on]).sort(), before);
  assert.equal(db.listPaths().filter((p) => p.is_primary).length, 1);
});

test('an older backup (no paths) replaces only the trading path, and leaves paths of my own', async () => {
  const importRoute = await import('../app/api/import/route');
  const mine = db.listPaths().filter((p) => p.id !== 'main');
  assert.ok(mine.length > 0);
  const counts = mine.map((p) => db.listSteps(p.id).length);
  const main = db.listSteps('main').map(({ path_id: _p, due_on: _d, done_note: _n, ...s }) => ({ ...s, title: `${s.title} (old)` }));
  const res = await importRoute.POST(new Request('http://x/api/import', { method: 'POST', body: JSON.stringify({ version: 35, trades: [], path_steps: main }) }));
  assert.equal(res.status, 200, await res.clone().text());
  assert.ok(db.listSteps('main').every((s) => s.title.endsWith('(old)')));
  assert.deepEqual(mine.map((p) => db.listSteps(p.id).length), counts);
});

test('rollback 056: back to one path, the trading one intact', async () => {
  const { rollback } = await import('../db/cli-rollback');
  rollback('056', getDb());
  const names = (getDb().prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{ name: string }>).map((r) => r.name);
  assert.ok(!names.includes('paths'));
  const cols = (getDb().prepare('PRAGMA table_info(path_steps)').all() as Array<{ name: string }>).map((r) => r.name);
  assert.ok(!cols.includes('path_id') && !cols.includes('due_on'));
  assert.equal((getDb().prepare('SELECT count(*) n FROM path_steps').get() as { n: number }).n, 6);
});
