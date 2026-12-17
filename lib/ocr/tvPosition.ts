/*
  Reading TradingView's Long/Short Position tool off a chart snapshot — the
  pure half (no image library, no OCR engine: pixels and text in, values out).

  The tool marks three prices on the price axis as solid tags: the target in
  teal, the stop in orange, the entry in grey. Each tag's colour says which
  price it is, its height on the axis says roughly what price it must be, and
  the axis labels (read first) give that scale. A reading is only offered when
  the digits and the position agree — and never saved without a tap.
*/

export type Rgb = readonly [number, number, number];
export type TagKind = 'target' | 'stop' | 'entry';
type PixelClass = TagKind | 'cyan';

/** The tag fills, by colour family. The live-price countdown tag is a lighter cyan, kept apart from the target's teal. */
export function classifyPixel([r, g, b]: Rgb): PixelClass | null {
  if (r > 180 && b < 120 && r - b > 100 && g < 175) return 'stop';
  if (g - r > 60 && b > 120 && g > 120) return r < 75 && g < 190 ? 'target' : 'cyan';
  if (Math.abs(r - g) < 14 && Math.abs(g - b) < 14 && r >= 100 && r <= 165) return 'entry';
  return null;
}

export interface Raster { width: number; height: number; /** RGB, 3 bytes a pixel */ data: Uint8Array }
const at = (img: Raster, x: number, y: number): Rgb => {
  const i = (y * img.width + x) * 3;
  return [img.data[i], img.data[i + 1], img.data[i + 2]];
};

export interface TagRun { kind: TagKind; y0: number; y1: number }

/**
 * The tags in one axis column [xa, xb]: rows where one tag colour holds at least
 * 30% of the width (the white digits take the rest), joined across small gaps.
 */
export function findTagRuns(img: Raster, xa: number, xb: number, minHeight: number): TagRun[] {
  const span = xb - xa + 1;
  const runs: Array<{ k: PixelClass; y0: number; y1: number }> = [];
  let cur: { k: PixelClass; y0: number; y1: number } | null = null;
  for (let y = 0; y < img.height; y++) {
    const n = new Map<PixelClass, number>();
    for (let x = xa; x <= xb; x++) { const k = classifyPixel(at(img, x, y)); if (k) n.set(k, (n.get(k) ?? 0) + 1); }
    let best: PixelClass | null = null, bestN = 0;
    for (const [k, c] of n) if (c > bestN) { best = k; bestN = c; }
    const k = best && bestN >= span * 0.3 ? best : null;
    if (k && cur && cur.k === k && y - cur.y1 <= 4) { cur.y1 = y; continue; }
    if (k) { if (cur) runs.push(cur); cur = { k, y0: y, y1: y }; }
  }
  if (cur) runs.push(cur);
  return runs.flatMap((r) => (r.k !== 'cyan' && r.y1 - r.y0 + 1 >= minHeight ? [{ kind: r.k, y0: r.y0, y1: r.y1 }] : []));
}

/**
 * The white digits of one tag as dark ink on white, whatever the fill: each
 * pixel's distance from the fill toward white, on the channels where the fill is
 * dark. Outside the tag's own columns stays white (the chart beside a narrow tag
 * would otherwise read as ink).
 */
export function unmixTag(crop: Raster, kind: TagKind): Uint8Array {
  const { width: w, height: h } = crop;
  const fills: Rgb[] = []; const colHits = new Array<number>(w).fill(0);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const c = at(crop, x, y); if (classifyPixel(c) === kind) { fills.push(c); colHits[x]++; } }
  const out = new Uint8Array(w * h).fill(255);
  if (!fills.length) return out;
  const med = (j: 0 | 1 | 2) => fills.map((c) => c[j]).sort((a, b) => a - b)[fills.length >> 1];
  const F = [med(0), med(1), med(2)];
  const cols = colHits.flatMap((n, x) => (n >= h * 0.25 ? [x] : []));
  const xa = cols[0], xb = cols[cols.length - 1];
  for (let y = 0; y < h; y++) for (let x = xa; x <= xb; x++) {
    const c = at(crop, x, y);
    let t = 1;
    for (let j = 0; j < 3; j++) if (255 - F[j] > 40) t = Math.min(t, (c[j] - F[j]) / (255 - F[j]));
    out[y * w + x] = Math.round(255 * (1 - Math.max(0, Math.min(1, t))));
  }
  return out;
}

/* ---------- the axis ---------- */

export interface Word { text: string; x0: number; y0: number; x1: number; y1: number; confidence: number }
/** An axis label: "26,280.0", "25,000.0", "1.0845" — digits, thousands commas, one decimal point. */
const PRICE = /^\d{1,3}(?:,\d{3})*(?:\.\d+)?$|^\d+\.\d+$/;
export const priceOf = (s: string): number | null => (PRICE.test(s) ? Number(s.replace(/,/g, '')) : null);

export interface Axis {
  /** Columns the axis labels span (the tags sit in the same column). */
  xa: number; xb: number;
  /** price = a + b·y, from the labels */
  a: number; b: number;
  /** Decimals the axis prints (a tag prints as many). */
  decimals: number;
  labels: number;
}

/**
 * Price axes from OCR words: columns of price-shaped words whose right edges
 * line up, at least four, spread evenly — then a least-squares line through
 * (centre y, price). A fit whose labels stray from it is not an axis.
 */
export function findAxes(words: Word[], tolerancePx = 6): Axis[] {
  const priced = words.filter((w) => w.confidence >= 60 && priceOf(w.text) != null);
  const groups: Word[][] = [];
  for (const w of [...priced].sort((p, q) => p.x1 - q.x1)) {
    const g = groups.find((gr) => Math.abs(gr[0].x1 - w.x1) <= tolerancePx);
    if (g) g.push(w); else groups.push([w]);
  }
  const axes: Axis[] = [];
  for (const g of groups) {
    if (g.length < 4) continue;
    const pts = g.map((w) => ({ y: (w.y0 + w.y1) / 2, p: priceOf(w.text)! }));
    // Theil–Sen: the median of every pairwise slope, so a misread label or two cannot tilt the line.
    const slopes: number[] = [];
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) if (Math.abs(pts[j].y - pts[i].y) > 2) slopes.push((pts[j].p - pts[i].p) / (pts[j].y - pts[i].y));
    if (!slopes.length) continue;
    const b0 = med(slopes);
    if (!(b0 < 0)) continue; // prices rise up the axis
    const a0 = med(pts.map((q) => q.p - b0 * q.y));
    // Keep the labels on that line (within 3 px), and refit them by least squares.
    const kept = pts.filter((q) => Math.abs(a0 + b0 * q.y - q.p) <= Math.abs(b0) * 3);
    if (kept.length < 4) continue;
    const my = kept.reduce((s, q) => s + q.y, 0) / kept.length, mp = kept.reduce((s, q) => s + q.p, 0) / kept.length;
    const sxx = kept.reduce((s, q) => s + (q.y - my) ** 2, 0);
    const b2 = kept.reduce((s, q) => s + (q.y - my) * (q.p - mp), 0) / sxx, a2 = mp - b2 * my;
    const decimals = med(g.map((w) => (w.text.split('.')[1] ?? '').length));
    axes.push({ xa: Math.min(...g.map((w) => w.x0)) - 4, xb: Math.max(...g.map((w) => w.x1)) + 4, a: a2, b: b2, decimals, labels: kept.length });
  }
  return axes;
}

const med = (xs: number[]): number => { const s = [...xs].sort((p, q) => p - q); const n = s.length; return n % 2 ? s[n >> 1] : (s[n / 2 - 1] + s[n / 2]) / 2; };

/* ---------- a tag's digits ---------- */

/**
 * The OCR text of a tag as a price, using what the axis says a price looks like:
 * the digits only (OCR confuses "," and "."), the axis's decimals put back.
 */
export function tagValue(text: string, decimals: number): number | null {
  const d = text.replace(/[^0-9]/g, '');
  if (d.length <= decimals || d.length > 12) return null;
  return decimals ? Number(`${d.slice(0, -decimals)}.${d.slice(-decimals)}`) : Number(d);
}

/**
 * The one value several readings of a tag agree on, among those that sit where
 * the tag sits on the axis (within `tol` price units). Ties and nothing in range
 * give null: the chip then asks rather than guesses.
 */
export function agree(values: Array<number | null>, estimate: number, tol: number): number | null {
  const near = values.filter((v): v is number => v != null && Math.abs(v - estimate) <= tol);
  if (!near.length) return null;
  const count = new Map<number, number>();
  for (const v of near) count.set(v, (count.get(v) ?? 0) + 1);
  const ranked = [...count].sort((p, q) => q[1] - p[1]);
  return ranked.length > 1 && ranked[0][1] === ranked[1][1] ? null : ranked[0][0];
}

/* ---------- the label in the box ---------- */

export interface ToolLabel { pnl: number | null; state: 'open' | 'closed' | null; qty: number | null; rr: number | null }

/** "Open PnL: 124.5, Qty: 3 / Risk/reward ratio: 2" — whatever of it survives OCR. */
export function parseToolLabel(text: string): ToolLabel {
  const t = text.replace(/\s+/g, ' ');
  const pnl = /(Open|Closed)\s*P\s*[&n]?\s*[lL]\s*[:;.]?\s*(-?[\d,]*\.\d+|-?\d+)/i.exec(t);
  const qty = /Q[a-z]{1,2}\s*[:;]\s*(\d+(?:\.\d+)?)/i.exec(t);
  const rr = /ratio\s*[:;]\s*([\d.]+)/i.exec(t);
  return {
    pnl: pnl ? Number(pnl[2].replace(/,/g, '')) : null,
    state: pnl ? (pnl[1].toLowerCase() === 'open' ? 'open' : 'closed') : null,
    qty: qty ? Number(qty[1]) : null,
    rr: rr ? Number(rr[1]) : null,
  };
}

/**
 * One label from several readings (each label read a few ways, on each pane):
 * each field is the value most readings agree on; a tie between two values is
 * left out rather than picked.
 */
export function voteLabels(labels: ToolLabel[]): ToolLabel | null {
  const vote = <T,>(xs: Array<T | null>): T | null => {
    const n = new Map<T, number>();
    for (const x of xs) if (x != null) n.set(x, (n.get(x) ?? 0) + 1);
    const r = [...n].sort((p, q) => q[1] - p[1]);
    return !r.length || (r.length > 1 && r[0][1] === r[1][1]) ? null : r[0][0];
  };
  const out: ToolLabel = { pnl: vote(labels.map((l) => l.pnl)), state: vote(labels.map((l) => l.state)), qty: vote(labels.map((l) => l.qty)), rr: vote(labels.map((l) => l.rr)) };
  return out.pnl == null && out.qty == null && out.rr == null ? null : out;
}

/* ---------- the reading ---------- */

export interface PaneRead { axis: Axis; tags: Partial<Record<TagKind, number | null>> }

export interface PositionRead {
  entry: number | null; stop: number | null; target: number | null;
  direction: 'Long' | 'Short' | null;
  /** target distance over stop distance, from the three prices */
  rr: number | null;
  label: ToolLabel | null;
  /** The tool's own ratio matches the prices' (to its two decimals). */
  rrChecks: boolean | null;
  /** Panes that showed the tool, and whether they agreed on every price both read. */
  panes: number; panesAgree: boolean;
  /** Plain notes for the chips: what could not be read, what disagreed. */
  notes: string[];
}

/** One answer from every pane's tags and the box label(s). */
export function assemble(panes: PaneRead[], labels: ToolLabel[]): PositionRead {
  const notes: string[] = [];
  const seen = panes.filter((p) => Object.keys(p.tags).length);
  let panesAgree = true;
  const pick = (k: TagKind): number | null => {
    const vals = seen.map((p) => p.tags[k]).filter((v): v is number => v != null);
    if (!vals.length) { if (seen.some((p) => k in p.tags)) notes.push(`The ${k} tag was found but its digits were not clear.`); return null; }
    if (vals.some((v) => v !== vals[0])) { panesAgree = false; notes.push(`The panes disagree on the ${k}: ${[...new Set(vals)].join(' vs ')}.`); return null; }
    return vals[0];
  };
  const entry = pick('entry'), stop = pick('stop'), target = pick('target');
  let direction: PositionRead['direction'] = null;
  if (entry != null && (target != null || stop != null)) {
    direction = target != null ? (target > entry ? 'Long' : 'Short') : stop! < entry ? 'Long' : 'Short';
    if (target != null && stop != null && (target > entry) === (stop > entry)) { notes.push('The target and stop are on the same side of the entry.'); direction = null; }
  }
  const rr = entry != null && stop != null && target != null && entry !== stop ? Math.abs(target - entry) / Math.abs(entry - stop) : null;
  const label = voteLabels(labels);
  const rrChecks = rr != null && label?.rr != null ? Math.abs(Math.round(rr * 100) / 100 - label.rr) <= 0.011 : null;
  if (rrChecks === false) notes.push(`The prices give ${rr!.toFixed(2)}R but the tool says ${label!.rr} — one of them was misread.`);
  if (!seen.length) notes.push('No position tool on the price axis — draw a Long or Short Position before the snapshot.');
  return { entry, stop, target, direction, rr, label, rrChecks, panes: seen.length, panesAgree, notes };
}
