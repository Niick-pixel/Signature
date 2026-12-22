/**
 * Readiness: a few 1 to 5 ratings in the morning check-in, drawn as one shape. Optional, each on its own; a rating
 * not given is missing, not zero. It is a mirror, not a gate: no score, no verdict, nothing waits on it.
 */
export const READINESS = [
  { key: 'focus', label: 'Focus', low: 'scattered', high: 'locked in' },
  { key: 'calm', label: 'Calm', low: 'on edge', high: 'settled' },
  { key: 'patience', label: 'Patience', low: 'itching to trade', high: 'happy to wait' },
  { key: 'energy', label: 'Energy', low: 'drained', high: 'fresh' },
  { key: 'trust', label: 'Trust in the plan', low: 'doubting it', high: 'behind it' },
] as const;
export type ReadinessKey = (typeof READINESS)[number]['key'];
export type Readiness = Partial<Record<ReadinessKey, number>>;

/** What was sent or stored, with only the known ratings from 1 to 5; null when none is left. */
export function parseReadiness(raw: unknown): Readiness | null {
  let v = raw;
  if (typeof v === 'string') { try { v = JSON.parse(v); } catch { return null; } }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const out: Readiness = {};
  for (const { key } of READINESS) {
    const n = (v as Record<string, unknown>)[key];
    if (typeof n === 'number' && Number.isFinite(n) && n >= 1 && n <= 5) out[key] = Math.round(n);
  }
  return Object.keys(out).length ? out : null;
}

/** "focus 4/5, calm 3/5" — for the exports read as text. */
export const readinessLine = (r: Readiness | null | undefined): string | null =>
  (r ? READINESS.filter((a) => r[a.key] != null).map((a) => `${a.label.toLowerCase()} ${r[a.key]}/5`).join(', ') : '') || null;

const CORE = 0.34;
/** The shape's corners on a circle of radius `size`, first at the top. A rating not given rests at the core, so skipping one never reads as a low one. */
export function readinessPoints(r: Readiness, size: number): Array<[number, number]> {
  return READINESS.map(({ key }, i) => {
    const a = -Math.PI / 2 + (i / READINESS.length) * Math.PI * 2;
    const d = size * (r[key] == null ? CORE : CORE + (1 - CORE) * (r[key]! / 5));
    return [Math.cos(a) * d, Math.sin(a) * d];
  });
}

/** A closed, rounded outline through the corners (Catmull-Rom as cubic curves): always the same commands, so it can morph. */
export function readinessPath(points: ReadonlyArray<readonly [number, number]>): string {
  const n = points.length; const at = (i: number) => points[(i + n) % n]; const f = (v: number) => v.toFixed(2);
  let d = `M${f(points[0][0])} ${f(points[0][1])}`;
  for (let i = 0; i < n; i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    d += ` C${f(p1[0] + (p2[0] - p0[0]) / 7)} ${f(p1[1] + (p2[1] - p0[1]) / 7)} ${f(p2[0] - (p3[0] - p1[0]) / 7)} ${f(p2[1] - (p3[1] - p1[1]) / 7)} ${f(p2[0])} ${f(p2[1])}`;
  }
  return `${d}Z`;
}
