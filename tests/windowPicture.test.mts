import test from 'node:test';
import assert from 'node:assert/strict';
import { perfReport, screenHz, sumUp } from '@/lib/glass/perf';
import { shrinkBy } from '@/lib/glass/smallMap';
import { layOver, rimAt } from '@/lib/glass/windowPicture';

test('a window’s bend map is a quarter the size, a small control’s stays as it is', () => {
  assert.equal(shrinkBy(1872, 964, 38), 4);
  assert.equal(shrinkBy(1056, 768, 38), 4);
  assert.equal(shrinkBy(360, 34, 14), 2);
  assert.equal(shrinkBy(110, 28, 12), 1);
});

test('frame times are summed up without being reordered', () => {
  const frames = [16, 90, 17, 16, 15];
  assert.deepEqual(sumUp(frames), { frames: 5, typical: 16, longest: 90 });
  assert.deepEqual(frames, [16, 90, 17, 16, 15]);
  assert.deepEqual(sumUp([]), { frames: 0, typical: 0, longest: 0 });
});

test('the screen’s pace is read from its quick frames, stutters or not, and not from too few', () => {
  assert.equal(screenHz(Array.from({ length: 100 }, (_, i) => (i % 5 ? 6.94 : 40))), 144);
  assert.equal(screenHz(Array.from({ length: 60 }, () => 16.67)), 60);
  assert.equal(screenHz([16, 16]), 0);
});

test('a veil over a ground mixes as the browser mixes them', () => {
  assert.deepEqual(layOver([0, 0, 0, 0], [0, 0, 0, 0]), [0, 0, 0, 0]);
  assert.deepEqual(layOver([1, 1, 1, 1], [0, 0, 0, 0.5]), [0.5, 0.5, 0.5, 1]);
  assert.deepEqual(layOver([0, 0, 0, 0], [0.2, 0.4, 0.6, 0.3]).map((v) => +v.toFixed(6)), [0.2, 0.4, 0.6, 0.3]);
});

test('the bent rim is away while the window is small and whole at its size', () => {
  assert.equal(rimAt(0.3), 0);
  assert.equal(rimAt(1), 1);
  assert.ok(rimAt(0.7) > 0 && rimAt(0.7) < rimAt(0.8));
});

test('the report holds the facts it was given and the timings, one a line', () => {
  const text = perfReport([['Screen', 'about 144 Hz']], [{ what: 'New trade opens', how: 'picture', wait: 212, frames: 90, typical: 6.9, longest: 14 }]);
  assert.match(text, /Screen: about 144 Hz/);
  assert.match(text, /New trade opens \| picture \| 212 ms \| 6\.9 ms \| 14\.0 ms \| 90/);
  assert.match(perfReport([], []), /Nothing yet/);
});
