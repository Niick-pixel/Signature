/**
 * The living wallpaper (components/glass/Wallpaper): something moving behind
 * the glass so it has a world to bend. Liquid glass on a still, flat page is
 * just a pale pane; over moving colour, the rims catch it and the lenses
 * carry it. Everything here is pure and deterministic, so the drawing is a
 * function of the clock and nothing else.
 *
 *   both        ribbon and waves, taking turns
 *   ribbon      a sheet of glass turning on itself, in the theme's colours
 *   waves       broad sheets sliding over each other, in the theme's colours
 *   silk        folds of cloth, in the theme's colours
 *   slate       folded sheets with a bright line along each edge, in warm greys
 *   lines       fine lines flowing over grey
 *   sand, midnight, ocean   sheets and waves in colours of their own, whatever the theme
 *   session     waves whose light follows the trading day, Asia → London → NY AM → Lunch → PM
 *   discipline  silk whose glow follows the plan (prep done, rules kept); never the P&L
 *   soft        the glass kit's own backdrop, in the theme's colours: the calmest
 *   plain       nothing
 */

import type { Form } from './wallpaperShaders';

export const WALLPAPERS = ['both', 'ribbon', 'waves', 'silk', 'slate', 'lines', 'sand', 'midnight', 'ocean', 'soft', 'session', 'discipline', 'plain'] as const;
export type Wallpaper = (typeof WALLPAPERS)[number];
export const WALLPAPER_KEY = 'signature:wallpaper';
export const WALLPAPER_EVENT = 'signature:wallpaper';
export const WALLPAPER_LABEL: Record<Wallpaper, string> = {
  both: 'Ribbon & Waves', ribbon: 'Ribbon', waves: 'Waves', silk: 'Silk', slate: 'Grey folds', lines: 'Moving lines', sand: 'Sand', midnight: 'Midnight', ocean: 'Ocean', soft: 'Soft colour', session: 'Session light', discipline: 'Discipline glow', plain: 'Plain',
};

/** What draws each one: a form (lib/glass/wallpaperShaders), or the glass kit's backdrop. */
export const WALLPAPER_FORM: Record<Exclude<Wallpaper, 'plain' | 'soft'>, Form> & { soft: 'backdrop' } = {
  soft: 'backdrop',
  both: 'ribbon', ribbon: 'ribbon', waves: 'waves', silk: 'silk', slate: 'sheets', lines: 'lines', sand: 'sheets', midnight: 'sheets', ocean: 'waves', session: 'waves', discipline: 'silk',
};

/** One line on each, for Settings. */
export const WALLPAPER_ABOUT: Record<Wallpaper, string> = {
  both: 'The two take turns, ten minutes each, with a slow fade between them.',
  ribbon: 'A sheet of glass turning slowly on itself, in your theme’s colours.',
  waves: 'Broad sheets sliding over each other, in your theme’s colours.',
  silk: 'Slow folds of cloth, in your theme’s colours.',
  slate: 'Folded sheets in warm greys, a thin bright line moving along every edge.',
  lines: 'Fine lines flowing slowly over grey.',
  sand: 'The folded sheets in sand, clay and stone.',
  midnight: 'The folded sheets in deep blue and steel.',
  ocean: 'Waves in sea blue and teal.',
  soft: 'Your accent and one neighbouring colour, drifting slowly. The calmest one that still gives the glass something to show.',
  session: 'Light that follows the trading day: Asia, London, the New York morning, lunch and the afternoon.',
  discipline: 'A glow that follows your plan: calmer as the prep fills in and the rules hold. It never looks at the P&L.',
  plain: 'Nothing behind the glass.',
};

/** The wallpapers with colours of their own, for a light theme; a dark one takes them deeper. */
const OWN: Partial<Record<Wallpaper, [Hsl, Hsl, Hsl]>> = {
  slate: [[34, 10, 62], [36, 14, 80], [30, 6, 40]],
  lines: [[36, 9, 66], [38, 16, 84], [28, 7, 48]],
  sand: [[33, 38, 68], [22, 42, 76], [28, 18, 46]],
  midnight: [[218, 38, 58], [206, 40, 74], [232, 36, 38]],
  ocean: [[198, 52, 60], [176, 42, 70], [214, 52, 46]],
};
export function ownPalette(kind: Wallpaper, dark: boolean): [Hsl, Hsl, Hsl] | null {
  const c = OWN[kind];
  return !c ? null : dark ? (c.map(([h, s, l]) => [h, s, l * 0.72] as const) as unknown as [Hsl, Hsl, Hsl]) : c;
}

/** Ribbon and Waves take turns: how long each stays. */
export const TURN_MS = 10 * 60_000;
/** The form to draw at this moment (ms since 1970). */
export function formAt(kind: Exclude<Wallpaper, 'plain' | 'soft'>, now: number): Form {
  return kind === 'both' ? (Math.floor(now / TURN_MS) % 2 ? 'waves' : 'ribbon') : WALLPAPER_FORM[kind];
}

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

/**
 * The theme's three colours for the forms: the accent, and two neighbours far enough round the wheel to shimmer
 * against it. A grey accent has no hue to turn, so it takes the cool set: teal, rose, indigo.
 */
export function themePalette(accent: readonly [number, number, number], dark: boolean): [Hsl, Hsl, Hsl] {
  const [h, s] = rgbToHsl(accent);
  const l = dark ? 52 : 66;
  if (s < 12) return [[178, 32, l], [346, 62, l + 10], [232, 62, l - 14]];
  const k = Math.max(42, Math.min(72, s));
  // From a warm accent, 64 degrees on is a muddy green: it turns to rose and dusk instead.
  const third = h < 100 || h > 330 ? 262 : wrap(h + 64);
  return [[h, k, l], [wrap(h - 48), k * 0.95, l + 8], [third, k * 0.75, l - 14]];
}

/** 0–255 red, green, blue as a hue, saturation and lightness. */
export function rgbToHsl([r, g, b]: readonly [number, number, number]): Hsl {
  const R = r / 255, G = g / 255, B = b / 255;
  const hi = Math.max(R, G, B), lo = Math.min(R, G, B), d = hi - lo, l = (hi + lo) / 2;
  if (!d) return [0, 0, l * 100];
  const h = hi === R ? ((G - B) / d) % 6 : hi === G ? (B - R) / d + 2 : (R - G) / d + 4;
  return [wrap(h * 60), (d / (1 - Math.abs(2 * l - 1))) * 100, l * 100];
}

/** A colour as the 0–1 red, green, blue a shader takes. */
export function hslToUnit([h, s, l]: Hsl): [number, number, number] {
  const S = s / 100, L = Math.max(0, Math.min(1, l / 100)), a = S * Math.min(L, 1 - L);
  const f = (n: number) => { const k = (n + h / 30) % 12; return L - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
  return [f(0), f(8), f(4)];
}

/**
 * How finely to draw without a graphics card, from what the last frames cost: a machine drawing on its processor gets
 * fewer pixels, never a stutter. A real card always draws every pixel (components/glass/Wallpaper). `ms` is one frame's cost, `scale` the share of the screen's pixels.
 */
export function nextScale(scale: number, ms: number): number {
  if (ms > 12) return Math.max(0.12, scale * 0.7);
  return scale;
}

/** Frames a second the wallpaper may take at each glass level; 0 draws one still frame. */
export function wallpaperFps(tier: 'full' | 'lens' | 'frost' | 'solid', still: boolean): number {
  if (still) return 0;
  return tier === 'full' ? 30 : tier === 'lens' ? 24 : tier === 'frost' ? 12 : 0;
}
