import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const { setupUpdates } = createRequire(import.meta.url)('../electron/updater.js');

type Fake = EventEmitter & { run: () => void; checkForUpdates: () => Promise<void>; quitAndInstall: () => void };
function start(t: { mock: { timers: { enable: (o: { apis: ('setTimeout' | 'setInterval')[] }) => void } } }) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sig-upd-'));
  const handlers: Record<string, (...a: unknown[]) => unknown> = {};
  const up = new EventEmitter() as Fake;
  up.run = () => {};
  up.checkForUpdates = async () => { up.emit('checking-for-update'); up.run(); };
  const seen: { state: string; next?: string; rechecking?: boolean; error?: string | null }[] = [];
  setupUpdates({ ipcMain: { handle: (n: string, f: () => unknown) => { handlers[n] = f; } }, settingsDir: dir, logDir: dir, enabled: true, version: '1.0.0', testUpdater: up,
    getWindow: () => ({ isDestroyed: () => false, webContents: { send: (_: string, s: never) => seen.push(s) } }) });
  const offer = (version: string) => () => { up.emit('update-available', { version }); up.emit('update-downloaded', { version }); };
  return { up, seen, offer, check: () => handlers['signature:update-check'](), last: () => seen.at(-1)! };
}

test('a second check with an update waiting finds a newer version', async (t) => {
  const u = start(t);
  u.up.run = u.offer('1.0.1'); await u.check();
  assert.equal(u.last().state, 'ready'); assert.equal(u.last().next, '1.0.1');
  u.up.run = u.offer('1.0.2'); await u.check();
  assert.ok(u.seen.some((s) => s.state === 'downloading' && s.next === '1.0.2'));
  assert.equal(u.last().state, 'ready'); assert.equal(u.last().next, '1.0.2');
});

test('the waiting version stays ready through a second check: same version, none, or offline', async (t) => {
  const u = start(t);
  u.up.run = u.offer('1.0.1'); await u.check();
  const from = u.seen.length;
  await (u.up.run = u.offer('1.0.1'), u.check());
  await (u.up.run = () => { u.up.emit('update-not-available', {}); }, u.check());
  await (u.up.run = () => { throw new Error('offline'); }, u.check());
  assert.ok(u.seen.slice(from).every((s) => s.state === 'ready' && s.next === '1.0.1'), JSON.stringify(u.seen.slice(from)));
  assert.equal(u.last().error, 'offline'); assert.equal(u.last().rechecking, false);
});

test('a newer download that fails is an error, not the old version (its file is gone)', async (t) => {
  const u = start(t);
  u.up.run = u.offer('1.0.1'); await u.check();
  u.up.run = () => { u.up.emit('update-available', { version: '1.0.2' }); u.up.emit('error', new Error('cut off')); };
  await u.check();
  assert.equal(u.last().state, 'error');
});

test('the automatic check keeps looking with an update waiting', async (t) => {
  const u = start(t);
  u.up.run = u.offer('1.0.1'); await u.check();
  u.up.run = u.offer('1.0.3');
  t.mock.timers.tick(4 * 60 * 60 * 1000 + 10);
  await Promise.resolve();
  assert.equal(u.last().next, '1.0.3');
});
