/**
 * The living wallpaper (components/glass/Wallpaper): something moving behind
 * the glass so it has a world to bend. Liquid glass on a still, flat page is
 * just a pale pane; over moving colour, the rims catch it and the lenses
 * carry it. Everything here is pure and deterministic, so the drawing is a
 * function of the clock and nothing else.
 *
 *   shapes      solid colours drifting: the test card, hard edges the glass visibly bends
 *   session     soft light that follows the trading day, Asia → London → NY AM → Lunch → PM
 *   discipline  a glow that follows the plan (prep done, rules kept); never the P&L
 *   plain       nothing
 */

export const WALLPAPERS = ['shapes', 'session', 'discipline', 'plain'] as const;
export type Wallpaper = (typeof WALLPAPERS)[number];
export const WALLPAPER_KEY = 'signature:wallpaper';
export const WALLPAPER_EVENT = 'signature:wallpaper';
export const WALLPAPER_LABEL: Record<Wallpaper, string> = {
  shapes: 'Shapes', session: 'Session light', discipline: 'Discipline glow', plain: 'Plain',
};

export function isWallpaper(v: unknown): v is Wallpaper {
  return typeof v === 'string' && (WALLPAPERS as readonly string[]).includes(v);
}

/** A colour as hue (degrees), saturation and lightness (0–100). */
export type Hsl = readonly [number, number, number];

const wrap = (h: number) => ((h % 360) + 360) % 360;

/** Mixes two colours, hue the short way round. */
export function mixHsl(a: Hsl, b: Hsl, t: number): Hsl {
  const k = Math.max(0, Math.min(1, t));
  let dh = wrap(b[0]) - wrap(a[0]);
  if (dh > 180) dh -= 360;
  if (dh < -180) dh += 360;
  return [wrap(a[0] + dh * k), a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

export const hslCss = (c: Hsl, alpha = 1) => `hsl(${c[0].toFixed(1)} ${c[1].toFixed(1)}% ${c[2].toFixed(1)}% / ${alpha})`;

/*
  The day's light, New York time, in three colours each. The sessions are
  lib/decision sessionAtNy's: Asia 18:00–02:00, London 02:00–08:30, NY AM
  08:30–12:00, Lunch 12:00–13:30, PM 13:30–18:00. Each session's colours
  hold through its middle and blend into the next over the last 40 minutes,
  so the light never jumps at a boundary.
*/
const DAY: { from: number; name: string; colours: [Hsl, Hsl, Hsl] }[] = [
  { from: 2 * 60, name: 'London', colours: [[192, 70, 58], [24, 85, 68], [214, 60, 62]] },
  { from: 8 * 60 + 30, name: 'NY AM', colours: [[30, 95, 56], [204, 85, 58], [46, 95, 60]] },
  { from: 12 * 60, name: 'NY Lunch', colours: [[210, 22, 62], [36, 30, 64], [190, 18, 60]] },
  { from: 13 * 60 + 30, name: 'NY PM', colours: [[330, 70, 62], [18, 85, 62], [262, 60, 64]] },
  { from: 18 * 60, name: 'Asia', colours: [[248, 60, 52], [282, 55, 56], [222, 65, 50]] },
];
const BLEND = 40;

/** The session's light at this minute of the New York day (0–1439). */
export function sessionLight(nyMinutes: number): { name: string; colours: [Hsl, Hsl, Hsl] } {
  const m = ((nyMinutes % 1440) + 1440) % 1440;
  // The session we are in: the last start at or before m (Asia wraps past midnight).
  let i = DAY.length - 1;
  for (let j = 0; j < DAY.length; j++) if (DAY[j].from <= m) i = j;
  const cur = DAY[i];
  const next = DAY[(i + 1) % DAY.length];
  const end = next.from > cur.from ? next.from : next.from + 1440;
  const at = m >= cur.from ? m : m + 1440;
  const left = end - at;
  if (left >= BLEND) return { name: cur.name, colours: cur.colours };
  const t = 1 - left / BLEND;
  return {
    name: t < 0.5 ? cur.name : next.name,
    colours: [0, 1, 2].map((k) => mixHsl(cur.colours[k], next.colours[k], t * t * (3 - 2 * t))) as [Hsl, Hsl, Hsl],
  };
}

/** What the discipline glow listens to. There is deliberately no P&L here. */
export interface PlanState { prepDone: number; prepTotal: number; trades: number; kept: number }

/*
  The plan's glow. Calm and cool when the plan is done and kept, warmer and
  quieter when a rule went; never green (the plan kept is not a reward to
  chase) and never red (a journal, not a gatekeeper). Energy is how much the
  light moves and how strong it is.
*/
export function disciplineTone(p: PlanState | null): { colours: [Hsl, Hsl, Hsl]; energy: number; label: string } {
  const calm: [Hsl, Hsl, Hsl] = [[232, 70, 62], [268, 60, 66], [200, 65, 60]];
  const unset: [Hsl, Hsl, Hsl] = [[220, 18, 64], [240, 14, 68], [205, 16, 62]];
  const warm: [Hsl, Hsl, Hsl] = [[34, 80, 62], [16, 60, 64], [48, 70, 62]];
  if (!p) return { colours: unset, energy: 0.35, label: 'No plan yet today' };
  const prep = p.prepTotal > 0 ? Math.max(0, Math.min(1, p.prepDone / p.prepTotal)) : 0;
  const broken = Math.max(0, p.trades - p.kept);
  const kept = p.trades > 0 ? p.kept / p.trades : 1;
  // From unset to calm as the plan fills in.
  const base = [0, 1, 2].map((k) => mixHsl(unset[k], calm[k], prep)) as [Hsl, Hsl, Hsl];
  if (broken === 0) return { colours: base, energy: 0.35 + prep * 0.5, label: prep >= 1 ? 'Plan done, rules kept' : 'Plan in progress' };
  // Each broken trade warms it a little more; the light also slows down.
  const w = Math.min(1, 0.35 + (1 - kept) * 0.65);
  return { colours: [0, 1, 2].map((k) => mixHsl(base[k], warm[k], w)) as [Hsl, Hsl, Hsl], energy: 0.25 + 0.3 * kept, label: `${broken} broken today` };
}

/** One shape on the wallpaper, in a unit square (the screen's shorter side is 1). */
export interface Blob { x: number; y: number; r: number; colour: number; round: number }

/* The test card's colours: plain, saturated, like the calculator's orange. */
export const SHAPE_COLOURS: Hsl[] = [[28, 98, 56], [212, 92, 58], [338, 82, 62], [48, 98, 58], [176, 70, 46], [262, 70, 64]];

/* Deterministic per-blob numbers from a seed (mulberry32). */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Where each shape is at `seconds`: a slow Lissajous drift, every blob on
 * its own two periods (40–90 s) so the pattern never visibly repeats. The
 * positions stay within the screen, from 0 to `aspect` across and 0 to 1 down.
 */
export function blobsAt(seconds: number, count: number, aspect: number, seed = 7, speed = 1): Blob[] {
  const r = rng(seed);
  const out: Blob[] = [];
  for (let i = 0; i < count; i++) {
    const px = 40 + r() * 50; const py = 40 + r() * 50;
    const ox = r() * Math.PI * 2; const oy = r() * Math.PI * 2;
    const rad = 0.12 + r() * 0.14;
    const round = r() < 0.6 ? 1 : 0.28;
    const cx = (0.15 + r() * 0.7) * aspect; const cy = 0.2 + r() * 0.6;
    const ax = 0.25 * aspect; const ay = 0.28;
    const t = seconds * speed;
    out.push({
      x: Math.max(0, Math.min(aspect, cx + Math.sin((t / px) * Math.PI * 2 + ox) * ax)),
      y: Math.max(0, Math.min(1, cy + Math.sin((t / py) * Math.PI * 2 + oy) * ay)),
      r: rad, colour: i % SHAPE_COLOURS.length, round,
    });
  }
  return out;
}

/** Frames a second the wallpaper may take at each glass level; 0 draws one still frame. */
export function wallpaperFps(tier: 'full' | 'lens' | 'frost' | 'solid', still: boolean): number {
  if (still) return 0;
  return tier === 'full' ? 30 : tier === 'lens' ? 24 : tier === 'frost' ? 12 : 0;
}
