import test from 'node:test';
import assert from 'node:assert/strict';
import { answer, lastAnswer } from '../lib/lastAnswer.ts';
import { markStale } from '../lib/freshness.ts';

test('last answer: kept until the journal changes, the same object while it says the same, one question for two askers', async () => {
  let asked = 0, body = '{"n":1}', ok = true;
  globalThis.fetch = (async () => { asked += 1; return new Response(body, { status: ok ? 200 : 500 }); }) as typeof fetch;
  assert.equal(lastAnswer('/a'), null);
  const [x, y] = await Promise.all([answer<{ n: number }>('/a'), answer('/a')]);
  assert.equal(asked, 1); assert.equal(x, y); assert.equal(x!.n, 1);
  assert.equal(await answer('/a'), x); assert.equal(asked, 2);
  assert.equal(lastAnswer('/a'), x);
  markStale();
  assert.equal(lastAnswer('/a'), null, 'nothing old is shown after a change');
  body = '{"n":2}';
  assert.equal((await answer<{ n: number }>('/a'))!.n, 2);
  ok = false;
  assert.equal(await answer('/a'), null);
  assert.deepEqual(lastAnswer('/a'), { n: 2 });
});

test('last answer: one asked before a change is not kept as current after it', async () => {
  let give!: (r: Response) => void;
  globalThis.fetch = (() => new Promise<Response>((r) => { give = r; })) as typeof fetch;
  const before = answer('/b');
  markStale();
  give(new Response('{"old":true}'));
  await before;
  assert.equal(lastAnswer('/b'), null);
});
