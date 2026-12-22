import { drawCardGround, fit, rText, rr, usdText, type CardFrame, type ShareOptions } from './shareCard';
import { headAt, liveR, pathUntil, type ShareTradeFigures } from './shareTrade';
import { priceDecimals } from './chart';

/*
  A trade's share card: what was traded on the left, what it made on the right, and the price under both with
  the entry and the exit on it. `u` is how far through its replay the card is: 1 is the finished picture, the
  one Save PNG keeps. The background and the glass are drawn once (tradeCardGround) and laid under every frame.
*/

export interface TradeGround { canvas: HTMLCanvasElement; frame: CardFrame }

export function tradeCardGround(f: ShareTradeFigures, o: ShareOptions): TradeGround {
  const canvas = document.createElement('canvas');
  return { canvas, frame: drawCardGround(canvas, f.label, { ...o, account: f.account }) };
}

const clamp = (v: number) => Math.min(1, Math.max(0, v));
const ease = (v: number) => 1 - (1 - clamp(v)) ** 3;
/** A mark arriving: a little past its size, then back. */
const pop = (v: number) => { const x = clamp(v); return x <= 0 ? 0 : 1 + 2.2 * (x - 1) ** 3 + 1.2 * (x - 1) ** 2; };
const heldText = (m: number) => (m < 1 ? 'under a minute' : m < 60 ? `${m} min` : `${Math.floor(m / 60)}h ${m % 60}m`);

interface Box { x: number; y: number; w: number; h: number }
const over = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

export function drawTradeCard(canvas: HTMLCanvasElement, f: ShareTradeFigures, o: ShareOptions, g: TradeGround, u = 1) {
  const { w, h, L, T, Rgt, B, font, p } = g.frame;
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(g.canvas, 0, 0);
  ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left'; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  const wide = o.format === 'wide';
  const tone = (v: number | null) => (v == null || v === 0 ? p.flat : v > 0 ? p.win : p.loss);

  // Where the replay is: the line's head, whether the trade is on, and how far it is.
  const path = f.path;
  const head = path ? headAt(path, u) : 0;
  const drawn = path ? pathUntil(path.points, head) : [];
  const now = drawn[drawn.length - 1] ?? null;
  const span = path ? path.points[path.points.length - 1].t - path.points[0].t : 1;
  const started = !path || head >= path.entry.t;
  // No exit time on the trade: when it ended is not known, so the result only comes in at the end of the line.
  const ended = u >= 1 || (path ? (path.exit ? head >= path.exit.t : u >= 0.9) : false);
  const sinceExit = u >= 1 ? 1 : path && ended ? clamp(path.exit ? (u - 0.84) / 0.07 : (u - 0.9) / 0.08) : 0;

  /*
    The figure. While the trade is on it is what the price says; from the exit on it is what the journal says,
    which partials and fees can put somewhere else — so it counts across rather than jumping.
  */
  const finalV = o.money && f.pnl != null ? f.pnl : f.r;
  const money = o.money && f.pnl != null;
  const perR = money ? (f.r != null && f.r !== 0 && Math.sign(f.r) === Math.sign(f.pnl!) ? Math.abs(f.pnl! / f.r) : null) : 1;
  const live = (price: number) => { const r = liveR(f, price); return r == null || perR == null ? null : r * perR; };
  let value: number | null;
  if (u >= 1 || !path) value = finalV == null ? null : finalV * (path ? 1 : ease(u / 0.8));
  else if (!started) value = 0;
  else if (!ended) value = now && path.exit ? live(now.p) ?? 0 : 0;
  else { const from = path.exit ? live(path.exit.p) ?? 0 : 0; value = finalV == null ? null : from + (finalV - from) * ease(sinceExit); }
  const text = value == null ? f.outcome : money ? usdText(value) : rText(value, 2);

  // What was traded.
  ctx.fillStyle = p.text; ctx.font = `700 ${wide ? 76 : 70}px ${font}`;
  ctx.fillText(f.instrument, L, T + 142);
  const iw = ctx.measureText(f.instrument).width;
  ctx.font = `600 26px ${font}`;
  const side = `${f.direction} ${f.direction === 'Long' ? '↗' : '↘'}`; const sw = ctx.measureText(side).width + 36;
  rr(ctx, L + iw + 22, T + 96, sw, 48, 24); ctx.fillStyle = p.light ? 'rgba(255,255,255,0.55)' : 'rgba(255,255,255,0.10)'; ctx.fill();
  ctx.strokeStyle = p.stroke; ctx.lineWidth = 1; ctx.stroke();
  ctx.fillStyle = p.text; ctx.fillText(side, L + iw + 40, T + 129);
  const times = f.entryTime ? (f.exitTime ? `${f.entryTime} → ${f.exitTime}` : f.entryTime) : null;
  const sub = [f.setup, times, f.heldMinutes != null && f.exitTime ? heldText(f.heldMinutes) : null, f.plannedR != null ? `planned ${f.plannedR.toFixed(1)}R` : null].filter(Boolean).join('  ·  ');
  const half = wide ? (Rgt - L) * 0.56 : Rgt - L;
  { let s = 25; do { ctx.font = `500 ${s}px ${font}`; s -= 1; } while (ctx.measureText(sub).width > half && s > 15); }
  ctx.fillStyle = p.dim; ctx.fillText(sub, L, T + 188);

  // What it made: on the right (wide), under the name (square). Fitted to its final size, so it never changes size as it counts.
  const finalText = finalV == null ? f.outcome : money ? usdText(finalV) : rText(finalV, 2);
  const rx = wide ? Rgt : L; const ry = wide ? T + 152 : T + 326;
  ctx.textAlign = wide ? 'right' : 'left';
  fit(ctx, finalText, wide ? (Rgt - L) * 0.42 : Rgt - L, 124, 700, font);
  ctx.fillStyle = !started && path ? p.faint : finalV == null ? p.text : tone(value == null ? null : Math.abs(value) < 0.005 ? 0 : value);
  ctx.fillText(text, rx, ry);
  const under = [ended || !path ? f.outcome : !started ? 'Before the entry' : path.exit ? 'In the trade' : 'After the entry', money && f.r != null && (ended || !path) ? rText(f.r, 2) : null].filter(Boolean).join('  ·  ');
  if (finalV != null) { ctx.fillStyle = p.dim; ctx.font = `500 25px ${font}`; ctx.fillText(under, rx, ry + 40); }
  ctx.textAlign = 'left';

  // The price, or without one the result against its risk.
  const top = wide ? T + 232 : T + 412; const bottom = B - 74;
  if (path) drawPrice(); else drawLadder();

  // Footer.
  ctx.font = `500 18px ${font}`; ctx.fillStyle = p.faint; ctx.textAlign = 'left';
  ctx.fillText('Journaled in Signature', L, B + 8);
  if (path) {
    ctx.textAlign = 'right';
    ctx.fillText(path.source === 'cfd' ? 'Price: US Tech 100 CFD, 1-minute, set to the entry' : path.source === 'replay' ? 'Price: US Tech 100 CFD, 1-minute' : 'Price: 1-minute bars', Rgt, B + 8);
    ctx.textAlign = 'left';
  }

  function drawPrice() {
    const P = path!; const { stop, target } = f.prices;
    const ps = P.points.map((x) => x.p);
    let lo = Math.min(...ps); let hi = Math.max(...ps); const own = hi - lo || 1;
    // The stop and the target are on the picture when they are near enough not to flatten the price.
    const near = (v: number | null): v is number => v != null && v > lo - own * 1.2 && v < hi + own * 1.2;
    const bare = [near(target) ? { v: target, label: 'Target', c: p.win } : null, near(stop) ? { v: stop, label: 'Stop', c: p.loss } : null].filter((x) => x != null);
    for (const l of bare) { lo = Math.min(lo, l.v); hi = Math.max(hi, l.v); }
    const x0 = L; const x1 = Rgt; const pad = 46;
    const X = (t: number) => x0 + 10 + ((t - P.points[0].t) / span) * (x1 - x0 - 20);
    const Y = (v: number) => bottom - pad - ((v - lo) / (hi - lo || 1)) * (bottom - top - pad * 2);
    const dec = priceDecimals([f.prices.entry, f.prices.exit, stop, target].filter((v): v is number => v != null));
    const px = (v: number) => v.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec });
    // The line as points a few pixels apart: what a label can hide.
    const ink = P.points.flatMap((q, i) => {
      const n = P.points[i + 1]; if (!n) return [[X(q.t), Y(q.p)]];
      const ax = X(q.t); const ay = Y(q.p); const bx = X(n.t); const by = Y(n.p); const k = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 6));
      return Array.from({ length: k }, (_, j) => [ax + ((bx - ax) * j) / k, ay + ((by - ay) * j) / k]);
    });
    const hides = (b: Box) => ink.filter(([ix, iy]) => ix > b.x && ix < b.x + b.w && iy > b.y && iy < b.y + b.h).length;
    // A level's name sits outside the trade, unless the line runs through it there and not on the other side.
    ctx.font = `600 18px ${font}`;
    const levels = bare.map((l) => {
      const label = `${l.label} ${px(l.v)}`; const lw = ctx.measureText(label).width + 6;
      const box = (up: boolean): Box => ({ x: x1 - lw, y: Y(l.v) + (up ? -28 : 6), w: lw, h: 24 });
      const out = l.v >= P.entry.p; const up = hides(box(out)) > hides(box(!out)) ? !out : out;
      return { ...l, label, up, box: box(up) };
    });
    const line = (pts: typeof drawn, color: string, width: number) => {
      if (pts.length < 2) return;
      ctx.beginPath(); pts.forEach((q, i) => (i ? ctx.lineTo(X(q.t), Y(q.p)) : ctx.moveTo(X(q.t), Y(q.p))));
      ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke();
    };
    const inAt = P.entry.t; const outAt = P.exit?.t ?? Infinity;
    const c = u >= 1 || ended ? tone(finalV) : tone(now ? (now.p - P.entry.p) * (f.direction === 'Short' ? -1 : 1) : 0);

    // Levels, from the entry on.
    if (started) {
      const a = ease((head - inAt) / (span * 0.06));
      ctx.save(); ctx.globalAlpha = a;
      ctx.setLineDash([5, 9]); ctx.lineWidth = 1.5;
      for (const l of [...levels, { v: P.entry.p, label: '', c: p.dim, up: true }]) {
        ctx.strokeStyle = l.c; ctx.globalAlpha = a * 0.55;
        ctx.beginPath(); ctx.moveTo(X(inAt), Y(l.v)); ctx.lineTo(x1, Y(l.v)); ctx.stroke();
        if (l.label) {
          ctx.globalAlpha = a; ctx.font = `600 18px ${font}`; ctx.fillStyle = l.c; ctx.textAlign = 'right';
          ctx.fillText(l.label, x1, Y(l.v) + (l.up ? -10 : 24)); ctx.textAlign = 'left';
        }
      }
      ctx.restore();
    }

    // The line: faint outside the trade, the result's colour inside it, with the gap to the entry shaded.
    line(drawn.filter((q) => q.t <= inAt), p.faint, 3.5);
    const mid = drawn.filter((q) => q.t >= inAt && q.t <= outAt);
    if (!P.exit) line(mid, p.dim, 4);
    else if (mid.length > 1) {
      ctx.beginPath(); mid.forEach((q, i) => (i ? ctx.lineTo(X(q.t), Y(q.p)) : ctx.moveTo(X(q.t), Y(q.p))));
      ctx.lineTo(X(mid[mid.length - 1].t), Y(P.entry.p)); ctx.lineTo(X(inAt), Y(P.entry.p)); ctx.closePath();
      ctx.fillStyle = `${c}26`; ctx.fill();
      line(mid, c, 5);
    }
    line(drawn.filter((q) => q.t >= outAt), p.faint, 3.5);

    // The head, while it moves.
    if (now && u < 1) {
      ctx.beginPath(); ctx.arc(X(now.t), Y(now.p), 16, 0, Math.PI * 2); ctx.fillStyle = `${started && !ended && P.exit ? c : p.flat}33`; ctx.fill();
      ctx.beginPath(); ctx.arc(X(now.t), Y(now.p), 7, 0, Math.PI * 2); ctx.fillStyle = started && !ended && P.exit ? c : p.flat; ctx.fill();
    }

    /*
      The marks. Each label goes where it hides least of the finished line, the levels' names and the other label,
      worked out on the whole trade so it never moves while the replay runs. Ties keep the first choice: the
      entry's away from the trade, the exit's beyond it.
    */
    const taken: Box[] = levels.map((l) => l.box);
    const dots: Box[] = [P.entry, P.exit].filter((m) => m != null).map((m) => ({ x: X(m.t) - 13, y: Y(m.p) - 13, w: 26, h: 26 }));
    const spot = (m: { t: number; p: number }, bw: number, down: boolean): Box => {
      const bh = 40; const cx = X(m.t); const cy = Y(m.p); let best: Box | null = null; let least = Infinity;
      for (const d of [down, !down]) for (const gap of [20, 44]) for (const k of [0.5, 0.85, 0.15]) {
        const b = { x: Math.min(x1 - bw, Math.max(x0, cx - bw * k)), y: d ? cy + gap : cy - gap - bh, w: bw, h: bh };
        const roomy = { x: b.x - 4, y: b.y - 4, w: b.w + 8, h: b.h + 8 };
        const cost = hides(roomy)
          + (gap > 20 ? 4 : 0) + (k === 0.5 ? 0 : 1) + (d === down ? 0 : 1)
          + [...taken, ...dots].filter((q) => over(q, roomy)).length * 60 + (b.y < top - 20 || b.y + bh > bottom + 2 ? 200 : 0);
        if (cost < least) { least = cost; best = b; }
      }
      return best!;
    };
    const place = (m: { t: number; p: number }, name: string, price: number | null, down: boolean) => {
      const label = price == null ? name : `${name} ${px(price)}`;
      ctx.font = `600 21px ${font}`; const b = spot(m, ctx.measureText(label).width + 32, down); taken.push(b);
      return { label, b };
    };
    const long = f.direction === 'Long';
    const inMark = place(P.entry, 'Entry', f.prices.entry, long);
    const outMark = P.exit ? place(P.exit, 'Exit', f.prices.exit, P.exit.p < P.entry.p) : null;
    const mark = (m: { t: number; p: number }, { label, b }: { label: string; b: Box }, color: string, size: number) => {
      if (size <= 0) return;
      const cx = X(m.t); const cy = Y(m.p);
      ctx.font = `600 21px ${font}`;
      ctx.save(); ctx.translate(cx, cy); ctx.scale(size, size); ctx.translate(-cx, -cy);
      ctx.beginPath(); ctx.arc(cx, cy, 11, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill();
      ctx.lineWidth = 4; ctx.strokeStyle = p.light ? '#fff' : 'rgba(12,12,16,0.9)'; ctx.stroke();
      rr(ctx, b.x, b.y, b.w, b.h, 20); ctx.fillStyle = p.light ? 'rgba(255,255,255,0.92)' : 'rgba(18,19,24,0.86)'; ctx.fill();
      ctx.lineWidth = 1.5; ctx.strokeStyle = color; ctx.stroke();
      ctx.fillStyle = p.text; ctx.textAlign = 'center'; ctx.fillText(label, b.x + b.w / 2, b.y + 27); ctx.textAlign = 'left';
      ctx.restore();
    };
    if (started) mark(P.entry, inMark, p.text, u >= 1 ? 1 : pop((u - 0.2) / 0.05));
    if (P.exit && outMark && ended) mark(P.exit, outMark, tone(finalV), u >= 1 ? 1 : pop(sinceExit));

    // When: the entry's and the exit's minute under the line.
    ctx.font = `500 19px ${font}`; ctx.fillStyle = p.faint; ctx.textAlign = 'center';
    const tx = X(inAt); const ox = P.exit ? X(P.exit.t) : 0;
    if (f.entryTime && started) ctx.fillText(f.entryTime, Math.max(x0 + 26, tx), bottom + 22);
    if (f.exitTime && P.exit && ended && ox - tx > 80) ctx.fillText(f.exitTime, Math.min(x1 - 26, ox), bottom + 22);
    ctx.textAlign = 'left';
  }

  /** No price on this computer: the result on a line of R, between the stop (−1R) and the plan. */
  function drawLadder() {
    if (f.r == null) return;
    const y = (top + bottom) / 2 + 10;
    const lo = Math.min(-1, f.r) - 0.35; const hi = Math.max(1, f.plannedR ?? 0, f.r) + 0.35;
    const X = (v: number) => L + ((v - lo) / (hi - lo)) * (Rgt - L);
    const at = f.r * ease(u / 0.8); const c = tone(f.r);
    ctx.lineWidth = 14; ctx.strokeStyle = p.light ? 'rgba(80,60,30,0.12)' : 'rgba(255,255,255,0.10)';
    ctx.beginPath(); ctx.moveTo(L + 7, y); ctx.lineTo(Rgt - 7, y); ctx.stroke();
    if (Math.abs(at) > 0.001) { ctx.strokeStyle = c; ctx.beginPath(); ctx.moveTo(X(0), y); ctx.lineTo(X(at), y); ctx.stroke(); }
    const tick = (v: number, label: string, color: string) => {
      ctx.lineWidth = 3; ctx.strokeStyle = color; ctx.beginPath(); ctx.moveTo(X(v), y - 26); ctx.lineTo(X(v), y + 26); ctx.stroke();
      ctx.font = `600 21px ${font}`; ctx.fillStyle = p.dim; ctx.textAlign = 'center'; ctx.fillText(label, X(v), y + 62); ctx.textAlign = 'left';
    };
    tick(-1, 'Stop −1R', p.loss); tick(0, 'Entry', p.text);
    if (f.plannedR != null && f.plannedR > 0.4) tick(f.plannedR, `Planned +${f.plannedR.toFixed(1)}R`, p.win);
    ctx.beginPath(); ctx.arc(X(at), y, 18, 0, Math.PI * 2); ctx.fillStyle = c; ctx.fill();
    ctx.lineWidth = 5; ctx.strokeStyle = p.light ? '#fff' : 'rgba(12,12,16,0.9)'; ctx.stroke();
    ctx.font = `700 28px ${font}`; ctx.fillStyle = c; ctx.textAlign = 'center'; ctx.fillText(rText(at, 2), X(at), y - 44); ctx.textAlign = 'left';
  }
}
