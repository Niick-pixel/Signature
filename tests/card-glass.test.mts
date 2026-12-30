import test from 'node:test';
import assert from 'node:assert/strict';
import { SHRINK, pieceOf, poolsOf, smallFilter } from '../lib/glass/cardGlass.ts';
import { graphicsName } from '../lib/glass/graphics.ts';
import { stepResults } from '../lib/pathFold.ts';

test('a card shows the piece of the shared picture that lies behind it', () => {
  const a = pieceOf({ left: 0, top: 0, width: 320, height: 160 });
  const b = pieceOf({ left: 160, top: 32, width: 320, height: 160 });
  assert.equal(b.sx - a.sx, 160 / SHRINK);
  assert.equal(b.sy - a.sy, 32 / SHRINK);
  assert.equal(a.sw, 320 / SHRINK);
  assert.equal(a.w, 20);
  const tiny = pieceOf({ left: 0, top: 0, width: 3, height: 3 });
  assert.ok(tiny.w >= 2 && tiny.h >= 2, 'never an empty canvas');
});

test('the blur is the card\'s own, made as small as the picture', () => {
  assert.equal(smallFilter('blur(32px) saturate(1.3)'), `blur(${32 / SHRINK}px) saturate(1.3)`);
  assert.equal(smallFilter('saturate(1.3)'), 'saturate(1.3)');
});

test('a theme\'s soft pools are read from the browser\'s words', () => {
  const [p] = poolsOf('radial-gradient(900px 600px at 10% 20%, rgba(1, 2, 3, 0.4) 0%, rgba(0, 0, 0, 0) 60%)');
  assert.equal(p.rx, 900); assert.equal(p.ry, 600); assert.equal(p.color, 'rgba(1, 2, 3, 0.4)');
  assert.deepEqual(poolsOf('none'), []);
});

test('the graphics card is named plainly, and drawing without one is told apart', () => {
  assert.deepEqual(graphicsName('ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 (0x00002504) Direct3D11 vs_5_0 ps_5_0, D3D11)'), { name: 'NVIDIA GeForce RTX 3060', soft: false });
  assert.equal(graphicsName('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)').soft, true);
  assert.equal(graphicsName('ANGLE (Microsoft, Microsoft Basic Render Driver (0x0000008C) Direct3D11 vs_5_0 ps_5_0, D3D11)').soft, true);
});

test('a finished step on one line says what it came to', () => {
  const out = stepResults({
    progress: [
      { met: true, display: '80 / 50', criterion: { id: 'a', kind: 'graded', label: 'Trades graded' } },
      { met: true, display: 'Confirmed', criterion: { id: 'b', kind: 'manual', label: 'Review page written' } },
      { met: false, display: 'Not yet', criterion: { id: 'c', kind: 'manual', label: 'Plan signed' } },
    ],
    manual_state: { b: { note: 'Three pages' } }, done_note: ' Took two months ',
  });
  assert.deepEqual(out, [
    { label: 'Trades graded', value: '80 / 50' }, { label: 'Review page written', value: 'Three pages' },
    { label: 'Plan signed', value: 'not confirmed' }, { label: 'Took two months', value: null },
  ]);
});

test('a corner of the rim has the light the kit gives it there: even on both sides of a square, less on a wide card', async () => {
  const { cornerLight } = await import('../lib/glass/cardGlass.ts');
  const sq = cornerLight(200, 200, 24).map((v) => Math.round(v * 100) / 100);
  assert.deepEqual(sq, [1, 0.24, 0.85, 0.24]);
  const wide = cornerLight(1100, 590, 32);
  assert.ok(wide[0] < 1 && wide[0] > 0.6 && wide[2] < 0.85 && wide[2] > 0.5, String(wide));
});
