/*
  db/barsFetch (Get bars): finding the source folder that can run fetch-bars, remembering it, and the
  days a fetch would skip. Never opens a terminal here.
*/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sig-barsfetch-'));
process.env.SIGNATURE_DATA_DIR = path.join(tmp, 'journal');
const B = await import('../db/barsFetch.ts');

test('a source folder needs the script and its installed tools', () => {
  const src = path.join(tmp, 'src');
  assert.match(B.checkSource(src).problem!, /fetch-bars\.mjs/);
  fs.mkdirSync(path.join(src, 'scripts'), { recursive: true });
  fs.writeFileSync(path.join(src, 'scripts', 'fetch-bars.mjs'), '');
  assert.match(B.checkSource(src).problem!, /npm install/);
  fs.mkdirSync(path.join(src, 'node_modules', 'dukascopy-node'), { recursive: true });
  fs.writeFileSync(path.join(src, 'node_modules', 'dukascopy-node', 'package.json'), '{}');
  assert.equal(B.checkSource(src).ok, true);
  assert.equal(B.saveSource(src).ok, true);
  assert.equal(B.fetchSource()!.folder, path.resolve(src), 'remembered');
  assert.equal(B.saveSource(path.join(tmp, 'nowhere')).ok, false);
  assert.equal(B.fetchSource()!.folder, path.resolve(src), 'a bad folder is not remembered');
});

test('days here: files on disk, plus fetched and empty days from the manifest', () => {
  const inst = path.join(tmp, 'journal', 'bars', 'usatechidxusd');
  fs.mkdirSync(path.join(inst, 'm1', '2025'), { recursive: true });
  fs.writeFileSync(path.join(inst, 'm1', '2025', '2025-01-02.csv'), 't,o,h,l,c\n');
  fs.writeFileSync(path.join(inst, 'manifest.json'), JSON.stringify({ days: { '2025-01-03': {} }, empty: ['2025-01-01'] }));
  assert.deepEqual([...B.daysHere()].sort(), ['2025-01-01', '2025-01-02', '2025-01-03']);
});

test('only Windows and Mac open a terminal', () => {
  assert.equal(B.canOpenTerminal('win32'), true);
  assert.equal(B.canOpenTerminal('darwin'), true);
  assert.equal(B.canOpenTerminal('linux'), false);
  assert.equal(B.shellFor('win32'), 'powershell');
});
