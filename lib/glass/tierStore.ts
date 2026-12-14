/**
 * The glass level for this machine, kept in localStorage (lib/glass/tier): what you chose, the last
 * measurement, and the level that follows from both. Per machine on purpose — a laptop and a desktop draw
 * differently — and never in the journal or its export.
 */
import { MEASURE_KEY, TIER_KEY, TIERS, resolveTier, type GlassTier, type Measurement, type TierChoice } from './tier';
import { refractionSupported } from './client';

const EVENT = 'signature:glass-tier';

export function readChoice(): TierChoice {
  try {
    const v = localStorage.getItem(TIER_KEY);
    return v === 'auto' || (TIERS as readonly string[]).includes(v ?? '') ? (v as TierChoice) : 'auto';
  } catch { return 'auto'; }
}

export function readMeasure(): Measurement | null {
  try {
    const v = JSON.parse(localStorage.getItem(MEASURE_KEY) || 'null') as Measurement | null;
    return v && Number.isFinite(v.fps) && Number.isFinite(v.p95) ? v : null;
  } catch { return null; }
}

export function currentTier(): GlassTier {
  return resolveTier(readChoice(), readMeasure(), refractionSupported());
}

export function setChoice(c: TierChoice) {
  try { localStorage.setItem(TIER_KEY, c); } catch {}
  window.dispatchEvent(new Event(EVENT));
}

export function setMeasure(m: Measurement) {
  try { localStorage.setItem(MEASURE_KEY, JSON.stringify(m)); } catch {}
  window.dispatchEvent(new Event(EVENT));
}

export function onTierChange(fn: () => void): () => void {
  const storage = (e: StorageEvent) => { if (e.key === TIER_KEY || e.key === MEASURE_KEY) fn(); };
  window.addEventListener(EVENT, fn);
  window.addEventListener('storage', storage);
  return () => { window.removeEventListener(EVENT, fn); window.removeEventListener('storage', storage); };
}
