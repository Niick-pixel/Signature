/* One family of corners: every rounding in the app is one of six steps, times the theme's --rk, and every choice is one shape. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []));

test('every corner of 6px or more is one of the six steps, scaled by the theme (a track of pills has its own 20px)', () => {
  const steps = new Set([6, 10, 14, 18, 24, 28]);
  const odd: string[] = [];
  for (const f of [...files('components'), ...files('app')]) {
    for (const m of readFileSync(f, 'utf8').matchAll(/rounded-(?:[a-z]{1,2}-)?\[(?:calc\(([\d.]+)px\*var\(--rk\)\)|([\d.]+)px)\]/g)) {
      const px = Number(m[1] ?? m[2]);
      if (px < 6 || (m[1] && steps.has(px)) || m[2] === '20') continue;
      odd.push(`${f}: ${m[0]}`);
    }
  }
  assert.deepEqual(odd, []);
});

test('the tabs, the strips and the choices share one shape: 36px, a 28px pill, 4px all round', () => {
  const css = readFileSync('app/globals.css', 'utf8');
  assert.match(css, /\.bar-seg \{[^}]*height: 36px; padding: 3px;[^}]*border: 1px/);
  assert.match(css, /\.bar-seg-opt \{[^}]*height: 28px;/);
  assert.match(css, /\[data-strip-glass\] \{ position: absolute; inset: -4px; border-radius: 18px;/);
  assert.match(readFileSync('components/shell/TitleBar.tsx', 'utf8'), /border p-\[3px\][\s\S]*flex h-\[28px\]/);
});
