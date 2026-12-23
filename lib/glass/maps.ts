import { normal, sd, translate, type Shape } from './sdf';

/**
 * The images a liquid glass surface is drawn from, built from its shape alone (docs/liquid-glass.md).
 *
 *   displacement  R = x shift, G = y shift, 128 = none; B = the rim's clear glass, 128 none to 255 all (rimShare). The glass is a convex lens (a squircle dome, the
 *                 profile Apple's glass appears to use): looking through the rim you see what lies a little
 *                 further IN, bent outward the way the thick edge of a lens does. The shift is computed by
 *                 Snell's law through the dome; it is zero at the very edge, peaks just inside it and fades
 *                 to nothing where the bezel ends. The interior is exactly neutral. Nothing outside the shape
 *                 is ever sampled — a rim that reached outward dragged anything moving past a button round
 *                 its edge (the "spinning border").
 *   mask          the shape, antialiased.          ┐ only for free shapes (two drops melting, a lens):
 *   specular      a thin rim lit from the light.   │ a rounded rect clips with border-radius and draws its
 *   shadow        the shape dropped, outside only. ┘ rim in CSS — vector, so sharp at any size and DPI.
 *
 * Pure: plain arrays in, plain arrays out, so it runs in the worker and in the tests alike.
 */
export interface MapSpec {
  shape: Shape;          // in the shape box's coordinates (0..w, 0..h), without the margin
  w: number;             // the shape box, CSS px
  h: number;
  margin: number;        // px added on every side (0 for a rounded rect: nothing outside is sampled)
  q: number;             // map pixels per CSS px
  bezel: number;         // px over which the rim bends
  light?: [number, number]; // the direction light comes FROM, unit vector; default from the top left
  shadow?: { dy: number; spread: number; alpha: number } | null;
  /** Displacement only: the edge, rim and shadow are drawn in CSS (a rounded rect). */
  vector?: boolean;
}

export interface Maps {
  W: number;
  H: number;
  displacement: Uint8ClampedArray;
  /** Empty for a vector surface. */
  mask: Uint8ClampedArray;
  specular: Uint8ClampedArray;
  shadow: Uint8ClampedArray;
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** The glass's height across the bezel, t = 0 at the edge to 1 where it turns flat: a convex squircle. */
export function dome(t: number): number {
  const u = clamp(t, 0, 1);
  return Math.pow(1 - Math.pow(1 - u, 4), 0.25);
}

const SAMPLES = 128;

/**
 * The shift profile across the bezel (t = 0 at the edge, 1 where the glass turns flat), peak 1. The first
 * version followed Snell's law through the dome and then eased the onset so much that the bend was a thin
 * band a few pixels in: calm, but it read as plain frosted glass, and a solid passing under the rim showed
 * twice (unshifted at the edge, shifted just inside). Now it is what a thick drop looks like:
 *   - a short lip (the first tenth): what is behind is squeezed hard into the rim, the bright, compressed
 *     edge Apple's glass has;
 *   - then the shift eases off all the way to the flat middle: content there is magnified, the lens look,
 *     strongest halfway across the bezel.
 * It falls everywhere slower than 1 px per px at any allowed strength (scaleFor caps it), so the mapping
 * never folds: nothing behind the glass is ever shown twice or torn.
 */
const LIP = 13 / SAMPLES; // on a sample, so the peak is exactly 1
const PROFILE = (() => {
  const ss = (u: number) => { const v = clamp(u, 0, 1); return v * v * (3 - 2 * v); };
  return Array.from({ length: SAMPLES + 1 }, (_, i) => {
    const t = i / SAMPLES;
    return t < LIP ? ss(t / LIP) : 1 - ss((t - LIP) / (1 - LIP));
  });
})();

/** How far the rim shifts what is behind it at depth t (0 edge, 1 end of the bezel), from 0 to 1 at its peak. */
export function bend(t: number): number {
  if (t <= 0 || t >= 1) return 0;
  const x = t * SAMPLES; const i = Math.floor(x); const f = x - i;
  return PROFILE[i] * (1 - f) + PROFILE[Math.min(SAMPLES, i + 1)] * f;
}

/**
 * A frosted pane is frosted in its body and clear at its rim: frost over the rim smeared what was there before it
 * could be seen to bend, and the glass read as plastic. 1 over the outer third of the bezel, 0 by three quarters of it.
 */
export function rimShare(t: number): number {
  const u = clamp((t - 0.3) / 0.45, 0, 1);
  return 1 - u * u * (3 - 2 * u);
}

/** Where the shift peaks, as a share of the bezel. */
export const BEND_PEAK_AT = LIP;

/** The peak shift as a share of the bezel, at refraction 1. */
export const PEAK_SHIFT = 0.25;
/** The most the shift may be, as a share of the bezel: beyond it the lens would fold (show things twice). */
// The profile falls at most (3/2) / (1 − LIP) per unit of t; the shift times that stays under 0.85 px per px.
export const MAX_SHIFT = /* @__PURE__ */ (() => (0.85 * (1 - LIP)) / 1.5)();

/** A free shape's margin: room for its shadow. Nothing outside the shape is sampled any more. */
export function marginFor(bezel: number, refraction: number, vector = false): number {
  return vector ? 0 : Math.ceil(Math.max(6, scaleFor(bezel, refraction) / 2)) + 2;
}

/** feDisplacementMap's scale: the largest shift, in px, is scale / 2. */
export function scaleFor(bezel: number, refraction: number): number {
  return Math.max(0, 2 * bezel * Math.min(MAX_SHIFT, PEAK_SHIFT * refraction));
}

export function buildMaps(spec: MapSpec): Maps {
  const { w, h, margin: m, q, bezel } = spec;
  const [lx, ly] = spec.light ?? [-0.6, -0.8];
  const shape = translate(spec.shape, m, m);
  const W = Math.max(2, Math.ceil((w + 2 * m) * q));
  const H = Math.max(2, Math.ceil((h + 2 * m) * q));
  const vector = !!spec.vector;
  const displacement = new Uint8ClampedArray(W * H * 4);
  const extra = vector ? 0 : W * H * 4;
  const mask = new Uint8ClampedArray(extra);
  const specular = new Uint8ClampedArray(extra);
  const shadow = new Uint8ClampedArray(extra);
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

      let r = 128, g = 128, b = 128;
      if (inside > -1 && inside < bezel) b = 128 + Math.round(127 * rimShare(Math.max(0, inside) / bezel));
      if (inside > 0 && inside < bezel) {
        const a = bend(inside / bezel);
        if (a > 0) {
          // Inward: the lens shows what lies further in, never what is outside it.
          const [nx, ny] = normal(shape, x, y);
          r = Math.round(128 - nx * a * 127);
          g = Math.round(128 - ny * a * 127);
        }
      }
      displacement[k] = r; displacement[k + 1] = g; displacement[k + 2] = b; displacement[k + 3] = 255;
      if (vector) continue;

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
  // A vector surface's map is displacement alone: the light and shadow live in CSS, not in it.
  if (spec.vector) return `${shapeKey}|${spec.w.toFixed(1)}x${spec.h.toFixed(1)}|q${spec.q}|b${spec.bezel}|v`;
  const l = spec.light ?? [-0.6, -0.8];
  const s = spec.shadow === undefined ? 'd' : spec.shadow ? `${spec.shadow.dy},${spec.shadow.spread},${spec.shadow.alpha}` : 'n';
  return `${shapeKey}|${spec.w.toFixed(1)}x${spec.h.toFixed(1)}|m${spec.margin}|q${spec.q}|b${spec.bezel}|l${l[0].toFixed(2)},${l[1].toFixed(2)}|${s}`;
}
