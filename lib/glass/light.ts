/**
 * Where the light on a piece of glass comes from (docs/liquid-glass.md, Phase 2): the pointer, when it
 * is near enough, as if it carried a small lamp, so the rim catches the light on the side you approach
 * from. Quantized to eight directions, so the rims re-light (a map rebuild) only when the pointer crosses
 * into another eighth, never on every move, and the map cache serves each direction once built.
 */

/** The default light: from the top left, like the room's. */
export const ROOM_LIGHT: [number, number] = [-0.6, -0.8];

/**
 * The light on glass centred at (cx, cy) from a pointer at (px, py), as the unit direction it comes
 * from; null when the pointer is absent, farther than `reach`, or right over the centre (no side).
 */
export function lightFrom(cx: number, cy: number, px: number | null, py: number | null, reach = 320): [number, number] | null {
  if (px == null || py == null) return null;
  const dx = px - cx; const dy = py - cy;
  const d = Math.hypot(dx, dy);
  if (d > reach || d < 4) return null;
  const step = Math.PI / 4;
  const a = Math.round(Math.atan2(dy, dx) / step) * step;
  const r = (v: number) => Math.round(v * 1000) / 1000 || 0;
  return [r(Math.cos(a)), r(Math.sin(a))];
}

export const lightKey = (l: [number, number] | null) => (l ? `${l[0]},${l[1]}` : 'room');
