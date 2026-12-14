/**
 * A signed number as text: "+1.5", "−0.25", "0.0".
 *
 * What rounds to zero carries no sign, so a −0.02R trade reads "0.0", never
 * "−0.0": a minus on a zero says "a loss" about something that is not one.
 * The minus is the typographic one (U+2212), as everywhere in the app.
 * Used by every R and percentage that shows its sign (there were 48 copies
 * of the old inline version, each with the same flaw).
 */
export function signed(v: number, dp: number): string {
  const s = Math.abs(v).toFixed(dp);
  if (!(v < 0) && !(v > 0)) return s; // zero, and NaN, unsigned
  return Number(s) === 0 ? s : `${v < 0 ? '−' : '+'}${s}`;
}

/**
 * One trade's R as text: "+1.5R", "−0.5R". When one decimal would round a
 * real result to zero, two are shown instead ("−0.04R"): a single trade that
 * lost money reads as a small loss, not "0.0R" beside a red outcome dot.
 */
export function tradeR(r: number): string {
  return `${signed(r, r !== 0 && Math.abs(r) < 0.05 ? 2 : 1)}R`;
}
