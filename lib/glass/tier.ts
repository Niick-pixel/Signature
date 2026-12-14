/**
 * How much glass this machine draws. Liquid glass costs the graphics card in proportion to the area it
 * covers and how often what is behind it changes, so the level is measured, not assumed (the Glass Lab's
 * Measure, Settings → Appearance), and remembered per machine — never in the journal or its export.
 *
 *   full     refraction with dispersion: the rim bends what is behind it and splits it into colour.
 *   lens     refraction only: one channel instead of three, about a third of the work.
 *   frost    no refraction: blur and the rim light (the glass of 3.3).
 *   solid    no blur at all.
 *
 * Nothing ever stutters on purpose: a machine that cannot hold the frame rate steps down a level.
 */
export const TIERS = ['full', 'lens', 'frost', 'solid'] as const;
export type GlassTier = (typeof TIERS)[number];
export type TierChoice = 'auto' | GlassTier;

export interface Measurement { fps: number; p95: number; at: string }

export const TIER_LABEL: Record<GlassTier, string> = {
  full: 'Full: refraction and dispersion',
  lens: 'Lens: refraction only',
  frost: 'Frost: blur, no refraction',
  solid: 'Solid: no blur',
};

/** The level a measured run supports. p95 is the 95th percentile frame time in ms. */
export function tierFor(m: Pick<Measurement, 'fps' | 'p95'>): GlassTier {
  if (!Number.isFinite(m.fps) || m.fps <= 0) return 'frost';
  if (m.fps >= 55 && m.p95 <= 22) return 'full';
  if (m.fps >= 45 && m.p95 <= 30) return 'lens';
  if (m.fps >= 28) return 'frost';
  return 'solid';
}

/** The next level down; solid stays solid. */
export function stepDown(t: GlassTier): GlassTier {
  return TIERS[Math.min(TIERS.length - 1, TIERS.indexOf(t) + 1)];
}

/**
 * The level to draw: the choice, unless it is Auto — then the measurement, or Full before any run (the
 * surfaces of Phase 1 are small and still), and Frost where refraction is not supported at all.
 */
export function resolveTier(choice: TierChoice, measured: Measurement | null, refractionSupported: boolean): GlassTier {
  const want: GlassTier = choice !== 'auto' ? choice : measured ? tierFor(measured) : 'full';
  if (!refractionSupported && (want === 'full' || want === 'lens')) return 'frost';
  return want;
}

/** Summary statistics of a run of frame intervals (ms). */
export function summarize(intervals: number[]): { fps: number; p95: number; p50: number; long: number } {
  const xs = intervals.filter((v) => Number.isFinite(v) && v > 0);
  if (!xs.length) return { fps: 0, p95: 0, p50: 0, long: 0 };
  const sorted = [...xs].sort((a, b) => a - b);
  const at = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
  const total = xs.reduce((a, b) => a + b, 0);
  return { fps: (xs.length * 1000) / total, p95: at(0.95), p50: at(0.5), long: xs.filter((v) => v > 50).length };
}

export const TIER_KEY = 'signature:glass-tier';
export const MEASURE_KEY = 'signature:glass-measure';
