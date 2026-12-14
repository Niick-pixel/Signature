import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_PREFERENCES, type Look, type Preferences } from '../lib/preferences.ts';
import { THEMES } from '../lib/themes.ts';
import {
  STUDIO_PRESETS, accentWarning, captureLook, contrastRatio, currentParts, lookChanges, lookMatches, lookPatch,
  nextLookName, presetMatches, presetPatch, themeById,
} from '../lib/looks.ts';

const prefs = (p: Partial<Preferences> = {}): Preferences => ({ ...DEFAULT_PREFERENCES, ...p });

test('a saved look holds every part, the glass included, and puts them all back', () => {
  const p = prefs({ accent: '#2f5d7c', font: 'serif', glassStyle: 'solid', textScale: 1.15, background: { name: 'a.jpg', kind: 'image' }, bgDim: 40 });
  const look = captureLook(p, 'ledger', '  Morning  ', 'x');
  assert.deepEqual(look, { id: 'x', name: 'Morning', theme: 'ledger', accent: '#2f5d7c', font: 'serif', glass: 'solid', background: { name: 'a.jpg', kind: 'image' }, bgDim: 40, textScale: 1.15 });
  assert.deepEqual(lookPatch(look), { accent: '#2f5d7c', font: 'serif', glassStyle: 'solid', background: { name: 'a.jpg', kind: 'image' }, bgDim: 40, textScale: 1.15 });
  // Put back over different preferences, it is what the screen shows again.
  const after = { ...prefs({ glassStyle: 'liquid' }), ...lookPatch(look) };
  assert.ok(lookMatches(look, currentParts(after, 'ledger')));
  assert.ok(!lookMatches(look, currentParts(after, 'cream')), 'another theme is another look');
});

test('a look saved before the studio has no glass, and leaves the glass alone', () => {
  const old: Look = { id: 'o', name: 'Old', theme: 'cream', accent: null, font: 'theme', background: null, bgDim: 70, textScale: 1 };
  assert.ok(!('glassStyle' in lookPatch(old)));
  assert.ok(lookMatches(old, currentParts(prefs({ glassStyle: 'solid' }), 'cream')), 'any glass matches a look that holds none');
});

test('matching: accent case and an unused veil do not count; size within rounding does', () => {
  const look = captureLook(prefs({ accent: '#2F5D7C', bgDim: 10 }), 'paper', 'A', 'a');
  assert.ok(lookMatches(look, currentParts(prefs({ accent: '#2f5d7c', bgDim: 80 }), 'paper')), 'no background: its veil is not part of the look');
  assert.ok(lookMatches(look, currentParts(prefs({ accent: '#2f5d7c', textScale: 1.0000001 }), 'paper')));
  assert.ok(!lookMatches(look, currentParts(prefs({ accent: '#2f5d7c', textScale: 1.15 }), 'paper')));
});

test('names: blank becomes the next free "Look N", never a duplicate', () => {
  assert.equal(nextLookName([]), 'Look 1');
  assert.equal(nextLookName([{ name: 'Look 1' }, { name: 'look 3' }]), 'Look 2');
  assert.equal(nextLookName([{ name: 'Look 1' }, { name: 'Look 2' }]), 'Look 3');
  assert.equal(captureLook(prefs({ looks: [{ id: '1', name: 'Look 1', theme: 'cream', accent: null, font: 'theme', background: null, bgDim: 70, textScale: 1 }] }), 'cream', '   ', 'n').name, 'Look 2');
  assert.equal(captureLook(prefs(), 'cream', 'x'.repeat(80), 'n').name.length, 40);
});

test('what changed since the studio opened, in words', () => {
  const a = currentParts(prefs(), 'cream');
  assert.deepEqual(lookChanges(a, a), []);
  const b = currentParts(prefs({ accent: '#802222', glassStyle: 'solid', font: 'mono', textScale: 1.3, background: { name: 'b.png', kind: 'image' } }), 'espresso');
  assert.deepEqual(lookChanges(a, b), ['theme', 'accent', 'glass', 'type', 'size', 'background']);
  // The veil alone counts only while there is a background to veil.
  assert.deepEqual(lookChanges(a, currentParts(prefs({ bgDim: 20 }), 'cream')), []);
  const withBg = currentParts(prefs({ background: { name: 'b.png', kind: 'image' }, bgDim: 70 }), 'cream');
  assert.deepEqual(lookChanges(withBg, { ...withBg, bgDim: 30 }), ['background']);
});

test('starting points: each names a real theme, sets only its own parts, and is recognised once on', () => {
  const ids = new Set(THEMES.map((t) => t.id));
  assert.equal(new Set(STUDIO_PRESETS.map((p) => p.id)).size, STUDIO_PRESETS.length);
  for (const p of STUDIO_PRESETS) {
    assert.ok(ids.has(p.theme), `${p.id}: ${p.theme} is a theme`);
    const patch = presetPatch(p);
    assert.deepEqual(Object.keys(patch).sort(), ['accent', 'font', 'glassStyle'], 'size and background are left alone');
    const on = currentParts(prefs({ ...patch, textScale: 1.3, background: { name: 'z.jpg', kind: 'image' } }), p.theme);
    assert.ok(presetMatches(p, on));
    for (const q of STUDIO_PRESETS) if (q.id !== p.id) assert.ok(!presetMatches(q, on), `${q.id} is not ${p.id}`);
  }
});

test('contrast: WCAG ratios, and a warning only for an accent that fades into the theme', () => {
  assert.equal(contrastRatio('#000000', '#ffffff')?.toFixed(1), '21.0');
  assert.equal(contrastRatio('#ffffff', '#ffffff'), 1);
  assert.equal(contrastRatio('#777777', '#ffffff')?.toFixed(2), '4.48');
  assert.equal(contrastRatio('nope', '#ffffff'), null);
  // Every theme's own accent reads on its own cards.
  for (const t of THEMES) assert.ok((contrastRatio(t.preview.accent, t.preview.raised) ?? 0) >= 3, `${t.id}'s accent`);
  assert.equal(accentWarning(null, themeById('espresso')), null, "the theme's own accent never warns");
  assert.match(accentWarning('#3b3b3b', themeById('espresso')) ?? '', /Hard to see on Espresso: 1\.\d:1/);
  assert.equal(accentWarning('#3b3b3b', themeById('cream')), null);
  assert.equal(accentWarning('#2f5d7c', themeById('paper')), null);
});
