import test from 'node:test';
import assert from 'node:assert/strict';
import { JournalSaver, RETRY_MS, KEEPALIVE_MAX, sendPage } from '../lib/journalSave';
import { mergeRows, recount, rowOf } from '../lib/journalMonths';
import type { JournalPage } from '../lib/types';

const page = (id: string, body: string, over: Partial<JournalPage> = {}): JournalPage =>
  ({ id, day: '2026-12-07', title: id, body, plain: body, pinned: false, created_at: '2026-12-07T10:00:00Z', updated_at: '2026-12-07T10:00:00Z', ...over });
const later = <T,>() => { let ok!: (v: T) => void, no!: (e: Error) => void; const p = new Promise<T>((a, b) => { ok = a; no = b; }); return { p, ok, no }; };

test('a failed save is kept, tried again, and only then called saved', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let down = true; const got: string[] = [];
  const s = new JournalSaver(async (p) => { if (down) throw new Error('down'); got.push(p.body); return p; });
  s.queue(page('a', 'three paragraphs'));
  await s.flush();
  assert.equal(s.state().failed, true); assert.equal(s.state().savedAt, null);
  assert.equal(s.unsaved('a')?.body, 'three paragraphs');
  down = false;
  t.mock.timers.tick(RETRY_MS);
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(got, ['three paragraphs']);
  assert.equal(s.unsaved('a'), null); assert.equal(s.state().failed, false);
});

test('two pages edited inside the debounce are both saved', async () => {
  const got: string[] = [];
  const s = new JournalSaver(async (p) => { got.push(p.id); return p; });
  s.queue(page('a', '1')); s.queue(page('b', '2')); await s.flush();
  assert.deepEqual(got.sort(), ['a', 'b']);
});

test('a save on its way that fails never replaces what was typed since', async () => {
  const first = later<JournalPage>(); const got: string[] = []; let n = 0;
  const s = new JournalSaver(async (p) => { got.push(p.body); if (n++ === 0) return first.p; return p; });
  s.queue(page('a', 'old')); const run = s.flush();
  s.queue(page('a', 'old and new'));
  first.no(new Error('cut off')); await run;
  assert.equal(s.unsaved('a')?.body, 'old and new');
  await s.flush();
  assert.deepEqual(got, ['old', 'old and new']);
});

test('saves of a page go one after another; leaving does not wait', async () => {
  const first = later<JournalPage>(); const got: string[] = [];
  const s = new JournalSaver(async (p) => { got.push(p.body); return got.length === 1 ? first.p : p; });
  s.queue(page('a', '1')); const one = s.flush();
  s.queue(page('a', '2')); const two = s.flush();
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(got, ['1'], 'the second waits');
  void s.flush(true);
  assert.deepEqual(got, ['1', '2'], 'closing the app sends it now');
  first.ok(page('a', '1')); await one; await two;
  assert.equal(s.unsaved('a'), null);
});

test('a page without its text can never be queued; clearing a page can', () => {
  const s = new JournalSaver(async (p) => p);
  assert.throws(() => s.queue({ ...page('a', ''), body: undefined as unknown as string }));
  s.queue(page('a', ''));
  assert.equal(s.unsaved('a')?.body, ''); s.drop('a');
});

test('a screen from the cache never brings back an older version than the one saved', async () => {
  const s = new JournalSaver(async (p) => ({ ...p, updated_at: '2026-12-07T11:00:00Z' }));
  s.queue(page('a', 'new')); await s.flush();
  assert.equal(s.newest(page('a', 'old')).body, 'new');
  assert.equal(s.newest(page('a', 'newer still', { updated_at: '2026-12-07T12:00:00Z' })).body, 'newer still');
});

test('a long page is sent without keepalive, which browsers refuse over 64 KB', async (t) => {
  const seen: (boolean | undefined)[] = [];
  t.mock.method(globalThis, 'fetch', async (_u: string, o: RequestInit) => { seen.push(o.keepalive); return new Response(JSON.stringify(page('a', '')), { status: 200 }); });
  await sendPage(page('a', 'short'), true); await sendPage(page('a', 'x'.repeat(KEEPALIVE_MAX)), true); await sendPage(page('a', 'short'), false);
  assert.deepEqual(seen, [true, false, false]);
});

test('rows carry no text, what is here wins a merge, and month counts follow a page', () => {
  const r = rowOf(page('a', 'x'.repeat(500)));
  assert.equal('body' in r, false); assert.equal(r.snippet.length, 60);
  assert.equal(mergeRows([{ ...r, title: 'renamed' }], [r])[0].title, 'renamed');
  assert.deepEqual(recount([{ month: '2026-12', count: 1 }], r, { ...r, day: '2026-11-30' }), [{ month: '2026-11', count: 1 }]);
  assert.deepEqual(recount([{ month: '2026-12', count: 2 }], r, { ...r, pinned: true }), [{ month: '2026-12', count: 1 }]);
});
