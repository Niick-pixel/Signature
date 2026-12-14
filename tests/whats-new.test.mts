/*
  "What's new" (lib/whatsNew.ts): shown once after updating to a new release line, never on a fresh install.
*/
import test from 'node:test';
import assert from 'node:assert/strict';

const { releaseLine, compareLines, currentNote, whatsNewAction, RELEASES } = await import('../lib/whatsNew.ts');

test('release line: major.minor from a build version', () => {
  assert.equal(releaseLine('3.4.261'), '3.4');
  assert.equal(releaseLine('3.10.2'), '3.10');
  assert.equal(releaseLine(''), null);
  assert.equal(releaseLine(null), null);
  assert.equal(releaseLine('beta'), null);
});

test('lines compare as numbers, not text', () => {
  assert.ok(compareLines('3.10', '3.9') > 0);
  assert.ok(compareLines('4.0', '3.12') > 0);
  assert.equal(compareLines('3.4', '3.4'), 0);
});

test('the current note is the newest line this copy carries', () => {
  const n = currentNote([{ line: '3.4', title: 'a', lede: '', points: [] }, { line: '3.10', title: 'b', lede: '', points: [] }]);
  assert.equal(n?.line, '3.10');
  assert.equal(currentNote([]), null);
  assert.equal(currentNote()?.line, '3.4');
  assert.ok(RELEASES.every((r) => r.points.length > 0 && releaseLine(r.line) === r.line));
});

test('launch: shown after an update, silent on a fresh install, once only', () => {
  assert.equal(whatsNewAction('3.4', null, true), 'show', 'used before this sheet existed: an update');
  assert.equal(whatsNewAction('3.4', null, false), 'mark', 'a fresh install has nothing to compare');
  assert.equal(whatsNewAction('3.4', '3.3', false), 'show');
  assert.equal(whatsNewAction('3.4', '3.4', true), 'none', 'already seen');
  assert.equal(whatsNewAction('3.4', '3.5', true), 'none', 'never for going back');
  assert.equal(whatsNewAction(null, null, true), 'none');
});
