import { test } from 'node:test';
import assert from 'node:assert/strict';
import { busyIn, perfReport, slowestGap } from '@/lib/glass/perf';

test('the slowest frame of a flight is found with when it began', () => {
  assert.deepEqual(slowestGap([10, 14, 18, 150, 154]), { from: 18, to: 150 });
  assert.deepEqual(slowestGap([]), { from: 0, to: 0 });
});

test('the page work in a frame is counted once, only inside it; none is told apart from a little', () => {
  const gap = { from: 100, to: 200 };
  assert.equal(busyIn(gap, [{ from: 90, to: 120 }, { from: 110, to: 130 }, { from: 190, to: 260 }]), 40);
  assert.equal(busyIn(gap, [{ from: 0, to: 90 }]), null);
  assert.equal(busyIn(gap, []), null);
});

test('an opening that was followed gets a line of its own, after the timings', () => {
  const note = { what: 'New trade opens', how: 'picture', wait: 212, frames: 90, typical: 6.9, longest: 133 };
  const text = perfReport([], [{ ...note, more: { since: 23400, held: 80, slowAt: 4, busy: null, ready: 'form ready, glass not yet' } }]);
  assert.match(text, /New trade opens \| picture \| 212 ms \| 6\.9 ms \| 133 ms \| 90\n/);
  assert.match(text, /New trade opens \| 23\.4 s \| 80\.0 ms \| 4\.0 ms \| not for long \| form ready, glass not yet$/);
  assert.doesNotMatch(perfReport([], [note]), /Each opening/);
});
