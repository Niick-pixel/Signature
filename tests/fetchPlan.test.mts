/*
  lib/bars/fetchPlan (Settings → Replay data → Get bars): the range presets, what a range would fetch,
  and the command and scripts that run fetch-bars for it.
*/
import test from 'node:test';
import assert from 'node:assert/strict';
const F = await import('../lib/bars/fetchPlan.ts');
const L = await import('../scripts/fetch-bars-lib.mjs');

const NOW = new Date('2026-12-17T15:00:00Z');

test('presets: recent windows, this year, then past whole years', () => {
  const p = F.rangePresets('2026-12-17', 3);
  assert.deepEqual(p.map((x) => x.id), ['w', 'm1', 'm3', 'm6', 'ytd', 'y2025', 'y2024', 'y2023']);
  assert.deepEqual(p.find((x) => x.id === 'y2025'), { id: 'y2025', label: '2025', from: '2025-01-01', to: '2025-12-31' });
  assert.equal(p.find((x) => x.id === 'm3')!.from, '2026-09-17');
  assert.equal(p.find((x) => x.id === 'ytd')!.from, '2026-01-01');
});

test('the days match the script: Saturdays skipped, nothing past yesterday', () => {
  const ours = F.daysIn('2026-11-30', '2026-12-31', NOW);
  const theirs = L.daysToFetch(L.parseArgs(['--from', '2026-11-30', '--to', '2026-12-31']), NOW);
  assert.deepEqual(ours, theirs);
  assert.equal(ours.at(-1), '2026-12-16');
  assert.ok(!ours.includes('2026-12-05'), 'a Saturday');
  assert.deepEqual(F.daysIn('2026-12-10', '2026-12-01', NOW), [], 'from after to');
  assert.deepEqual(F.daysIn('2026-02-30', '2026-03-01', NOW), [], 'not a real day');
});

test('a plan skips the days already here and estimates the rest', () => {
  const have = new Set(['2025-01-01', '2025-01-02']);
  const p = F.planFetch('2025-01-01', '2025-01-07', have, NOW);
  // Jan 1-7 2025: Wed..Tue, Saturday the 4th skipped = 6 days
  assert.equal(p.asked, 6);
  assert.equal(p.here, 2);
  assert.equal(p.todo, 4);
  assert.equal(p.firstTodo, '2025-01-03');
  assert.equal(p.lastTodo, '2025-01-07');
  assert.equal(p.download, 4 * F.PER_DAY.download);
  assert.ok(p.seconds > 0);
  assert.equal(F.planFetch('2025-01-01', '2025-01-02', have, NOW).todo, 0);
});

test('durations read like a person would say them', () => {
  assert.equal(F.formatDuration(0), 'nothing to do');
  assert.equal(F.formatDuration(30), 'under a minute');
  assert.equal(F.formatDuration(600), 'about 10 min');
  assert.equal(F.formatDuration(3900), 'about 1 h 05 min');
});

test('the command calls the script directly and quotes the folder for each shell', () => {
  const dataDir = "C:\\Users\\Ana's PC\\Signature\\data";
  const ps = F.fetchCommand({ from: '2025-01-01', to: '2025-12-31', dataDir, shell: 'powershell' });
  assert.equal(ps, "node scripts/fetch-bars.mjs --from 2025-01-01 --to 2025-12-31 --data 'C:\\Users\\Ana''s PC\\Signature\\data'");
  assert.ok(!ps.includes(' -- '), 'no npm `--`, which Windows PowerShell drops');
  assert.match(F.fetchCommand({ from: '2025-01-01', to: '2025-01-02', dataDir: '/home/a b', shell: 'sh' }), /--data '\/home\/a b'$/);
  assert.match(F.fetchCommand({ from: '2025-01-01', to: '2025-01-02', dataDir: 'C:\\x y', shell: 'cmd' }), /--data "C:\\x y"$/);
  // the arguments the command gives are ones the script takes
  const a = L.parseArgs(['--from', '2025-01-01', '--to', '2025-12-31', '--data', 'x']);
  assert.equal(a.from, '2025-01-01');
});

test('scripts go to the source folder, fetch, and say what next', () => {
  const o = { from: '2025-01-01', to: '2025-01-31', dataDir: 'D:\\j', source: "C:\\src\\sig'n" };
  const ps = F.fetchScript({ ...o, shell: 'powershell' });
  assert.match(ps, /Set-Location -LiteralPath 'C:\\src\\sig''n'/);
  assert.match(ps, /node scripts\/fetch-bars\.mjs --from 2025-01-01 --to 2025-01-31 --data 'D:\\j'/);
  assert.match(ps, /Refresh/);
  const cmd = F.fetchScript({ ...o, shell: 'cmd' });
  assert.match(cmd, /^@echo off\r\n/);
  assert.match(cmd, /cd \/d "C:\\src\\sig'n"/);
  assert.match(cmd, /\r\npause\r\n$/);
  const sh = F.fetchScript({ ...o, source: '/Users/a/sig', shell: 'sh' });
  assert.match(sh, /^#!\/bin\/sh\ncd '\/Users\/a\/sig' \|\| exit 1/);
});

test('Windows opens a visible window through cmd start, the script path quoted once', () => {
  const a = F.windowsOpenArgs('C:\\Users\\Ana B\\Signature\\data\\bars\\fetch-bars.ps1');
  assert.equal(a, '/d /s /c "start "Signature - fetching Replay bars" powershell.exe -NoExit -NoProfile -ExecutionPolicy Bypass -File "C:\\Users\\Ana B\\Signature\\data\\bars\\fetch-bars.ps1""');
  // /s strips only the outer pair: what cmd runs is a plain start line.
  const inner = a.slice(a.indexOf('"') + 1, -1);
  assert.match(inner, /^start "Signature - fetching Replay bars" powershell\.exe .* -File "C:\\Users\\Ana B\\.*\.ps1"$/);
});
