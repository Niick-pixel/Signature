/**
 * Shapes for liquid glass, as signed distance fields: sd(shape, x, y) is how far (CSS px) the point is from
 * the shape's edge — negative inside, positive outside. One description serves every surface: a chip is a
 * rounded rect, a lens a circle, two drops melting together a smooth union. The refraction maps
 * (lib/glass/maps) are built from this alone, so a drop growing into a window is one code path.
 *
 * Plain data, so a shape can be posted to the map worker and used as a cache key.
 */
export type Shape =
  | { kind: 'circle'; cx: number; cy: number; r: number }
  | { kind: 'rrect'; cx: number; cy: number; hw: number; hh: number; r: number }
  | { kind: 'union'; a: Shape; b: Shape; k: number };

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** Polynomial smooth minimum (Inigo Quilez): the union of two fields with a liquid neck of width k. */
export function smin(a: number, b: number, k: number): number {
  if (k <= 0) return Math.min(a, b);
  const h = clamp(0.5 + (0.5 * (b - a)) / k, 0, 1);
  return b + (a - b) * h - k * h * (1 - h);
}

export function sd(s: Shape, x: number, y: number): number {
  switch (s.kind) {
    case 'circle':
      return Math.hypot(x - s.cx, y - s.cy) - s.r;
    case 'rrect': {
      const r = Math.max(0, Math.min(s.r, s.hw, s.hh));
      const qx = Math.abs(x - s.cx) - s.hw + r;
      const qy = Math.abs(y - s.cy) - s.hh + r;
      return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
    }
    case 'union':
      return smin(sd(s.a, x, y), sd(s.b, x, y), s.k);
  }
}

/** The outward unit normal at (x, y): the direction the field grows fastest. */
export function normal(s: Shape, x: number, y: number, eps = 0.5): [number, number] {
  const gx = sd(s, x + eps, y) - sd(s, x - eps, y);
  const gy = sd(s, x, y + eps) - sd(s, x, y - eps);
  const l = Math.hypot(gx, gy);
  return l < 1e-9 ? [0, 0] : [gx / l, gy / l];
}

/** Moves a shape by (dx, dy). */
export function translate(s: Shape, dx: number, dy: number): Shape {
  switch (s.kind) {
    case 'circle': return { ...s, cx: s.cx + dx, cy: s.cy + dy };
    case 'rrect': return { ...s, cx: s.cx + dx, cy: s.cy + dy };
    case 'union': return { ...s, a: translate(s.a, dx, dy), b: translate(s.b, dx, dy) };
  }
}

/** A rounded rect filling a w×h box — the shape of almost every control. */
export function boxShape(w: number, h: number, r: number): Shape {
  return { kind: 'rrect', cx: w / 2, cy: h / 2, hw: w / 2, hh: h / 2, r };
}

/** A stable cache key, rounded to the half pixel: the same chip size is built once. */
export function shapeKey(s: Shape): string {
  const n = (v: number) => Math.round(v * 2) / 2;
  switch (s.kind) {
    case 'circle': return `c${n(s.cx)},${n(s.cy)},${n(s.r)}`;
    case 'rrect': return `r${n(s.cx)},${n(s.cy)},${n(s.hw)},${n(s.hh)},${n(s.r)}`;
    case 'union': return `u(${shapeKey(s.a)}|${shapeKey(s.b)}|${n(s.k)})`;
  }
}
