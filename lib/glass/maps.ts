import { normal, sd, translate, type Shape } from './sdf';

/**
 * The four images a liquid glass surface is drawn from, built from its shape alone (docs/liquid-glass.md).
 *
 *   displacement  R = x shift, G = y shift, 128 = none. Inside the bezel the shift points along the outward
 *                 normal, strongest at the edge: looking through the rim you see what lies just beyond it,
 *                 the way the thick edge of a lens folds the room into itself. The interior is exactly
 *                 neutral — the middle of the glass never moves what is behind it.
 *   mask          the shape, antialiased.
 *   specular      a thin rim lit from the light direction, and a fainter one opposite (light passing through).
 *   shadow        the shape dropped and softened — only OUTSIDE the shape. Glass over its own shadow refracts
 *                 it and turns grey.
 *
 * All four cover the shape's box plus a margin on every side. The margin is what lets the rim sample what
 * sits next to the glass: an orange button bleeds into the edge of the lens beside it.
 *
 * Pure: plain arrays in, plain arrays out, so it runs in the worker and in the tests alike.
 */
export interface MapSpec {
  shape: Shape;          // in the shape box's coordinates (0..w, 0..h), without the margin
  w: number;             // the shape box, CSS px
  h: number;
  margin: number;        // px added on every side
  q: number;             // map pixels per CSS px
  bezel: number;         // px over which the rim bends
  light?: [number, number]; // the direction light comes FROM, unit vector; default from the top left
  shadow?: { dy: number; spread: number; alpha: number } | null;
}

export interface Maps {
  W: number;
  H: number;
  displacement: Uint8ClampedArray;
  mask: Uint8ClampedArray;
  specular: Uint8ClampedArray;
  shadow: Uint8ClampedArray;
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** How strongly the rim bends at depth t (0 at the edge, 1 at the end of the bezel): a squircle dome's slope. */
export function bend(t: number): number {
  const u = clamp(t, 0, 1);
  return u >= 1 ? 0 : Math.pow(1 - u, 2.4);
}

/** The margin a surface needs so the rim's furthest sample stays inside the box. */
export function marginFor(bezel: number, refraction: number): number {
  return Math.ceil(scaleFor(bezel, refraction) / 2) + 2;
}

/** feDisplacementMap's scale: the largest shift, in px, is scale / 2. */
export function scaleFor(bezel: number, refraction: number): number {
  return Math.max(0, bezel * 1.6 * refraction);
}

export function buildMaps(spec: MapSpec): Maps {
  const { w, h, margin: m, q, bezel } = spec;
  const [lx, ly] = spec.light ?? [-0.6, -0.8];
  const shape = translate(spec.shape, m, m);
  const W = Math.max(2, Math.ceil((w + 2 * m) * q));
  const H = Math.max(2, Math.ceil((h + 2 * m) * q));
  const displacement = new Uint8ClampedArray(W * H * 4);
  const mask = new Uint8ClampedArray(W * H * 4);
  const specular = new Uint8ClampedArray(W * H * 4);
  const shadow = new Uint8ClampedArray(W * H * 4);
  const sh = spec.shadow === undefined ? { dy: 3, spread: 5, alpha: 0.14 } : spec.shadow;
  const boxW = w + 2 * m, boxH = h + 2 * m;
  const px = 1 / q; // CSS px per map pixel

  for (let j = 0; j < H; j++) {
    const y = (j + 0.5) * px;
    for (let i = 0; i < W; i++) {
      const x = (i + 0.5) * px;
      const k = (j * W + i) * 4;
      const d = sd(shape, x, y);
      const inside = -d;
      // Coverage of this map pixel, for a soft edge exactly one map pixel wide.
      const alpha = clamp(0.5 - d * q, 0, 1);

      let r = 128, g = 128;
      if (inside > 0 && inside < bezel) {
        const a = bend(inside / bezel);
        const [nx, ny] = normal(shape, x, y);
        r = Math.round(128 + nx * a * 127);
        g = Math.round(128 + ny * a * 127);
      }
      displacement[k] = r; displacement[k + 1] = g; displacement[k + 2] = 128; displacement[k + 3] = 255;

      mask[k] = mask[k + 1] = mask[k + 2] = 0; mask[k + 3] = Math.round(alpha * 255);

      // Rim light: within ~2px of the edge, brightest where the edge faces the light.
      if (alpha > 0) {
        const [nx, ny] = normal(shape, x, y);
        const facing = -(nx * lx + ny * ly); // the edge faces the light when its normal points back at it
        const rim = Math.exp(-Math.max(0, inside) / 1.6) * alpha;
        const s = rim * (Math.pow(Math.max(0, facing), 1.5) * 0.95 + Math.pow(Math.max(0, -facing), 2) * 0.4)
          + Math.pow(1 - clamp(inside / Math.max(1, bezel), 0, 1), 6) * alpha * 0.06;
        specular[k] = specular[k + 1] = specular[k + 2] = 255; specular[k + 3] = Math.round(clamp(s, 0, 1) * 255);
      }

      if (sh && alpha < 1) {
        const ds = Math.max(0, sd(shape, x, y - sh.dy));
        // Fades to nothing before the box ends: an exponential never reaches zero, and where the box cut it
        // off it drew a faint rectangle around every control.
        const edge = Math.min(x, y, boxW - x, boxH - y);
        const fade = clamp(edge / Math.max(1, m * 0.75), 0, 1);
        shadow[k + 3] = Math.round((1 - alpha) * sh.alpha * 255 * Math.exp(-ds / Math.max(1, sh.spread)) * fade * fade);
      }
    }
  }
  return { W, H, displacement, mask, specular, shadow };
}

/** The cache key of a map: everything that changes a pixel of it. */
export function mapKey(spec: MapSpec, shapeKey: string): string {
  const l = spec.light ?? [-0.6, -0.8];
  const s = spec.shadow === undefined ? 'd' : spec.shadow ? `${spec.shadow.dy},${spec.shadow.spread},${spec.shadow.alpha}` : 'n';
  return `${shapeKey}|${spec.w.toFixed(1)}x${spec.h.toFixed(1)}|m${spec.margin}|q${spec.q}|b${spec.bezel}|l${l[0].toFixed(2)},${l[1].toFixed(2)}|${s}`;
}
