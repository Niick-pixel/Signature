import type { ShareFigures } from './share';

/*
  Draws a share card onto a canvas — nothing leaves the machine. The picture is
  the period's figures on a frosted panel over a background: one of the built-in
  artworks, the theme, or your own wallpaper.

  Drawn with Canvas 2D rather than captured from the page, so it is the same
  picture at any window size, theme or zoom, and fonts and colours are chosen
  for the card, not inherited from whatever screen it was opened on.
*/

export type ShareBackground = 'aurora' | 'ember' | 'graphite' | 'paper' | 'theme' | 'wallpaper' | 'picture';
export type ShareFormat = 'wide' | 'square';

export const SHARE_BACKGROUNDS: Array<{ id: ShareBackground; label: string }> = [
  { id: 'aurora', label: 'Aurora' },
  { id: 'ember', label: 'Ember' },
  { id: 'graphite', label: 'Graphite' },
  { id: 'paper', label: 'Paper' },
  { id: 'theme', label: 'Your theme' },
  { id: 'wallpaper', label: 'Your wallpaper' },
  { id: 'picture', label: 'Your pictures' },
];

export const SHARE_SIZE: Record<ShareFormat, { w: number; h: number }> = {
  wide: { w: 1600, h: 900 },
  square: { w: 1080, h: 1080 },
};

export interface ShareOptions {
  background: ShareBackground;
  format: ShareFormat;
  /** Dollars where the journal has them; off, every figure is R. */
  money: boolean;
  account: string;
  /** The wallpaper or the picture chosen, already loaded (an image, or a video paused on a frame). */
  wallpaper?: CanvasImageSource | null;
  /** The theme's ground and accent, read from the page ("#rrggbb", "r g b"). */
  theme?: { bg: string; accent: string; dark: boolean };
  font?: string;
}

export interface Palette { light: boolean; text: string; dim: string; faint: string; win: string; loss: string; flat: string; panel: string; stroke: string; spec: string }
const DARK: Omit<Palette, 'light'> = { text: '#f6f3ee', dim: 'rgba(246,243,238,0.72)', faint: 'rgba(246,243,238,0.48)', win: '#7fe0a6', loss: '#ff8f80', flat: '#c9c3b8', panel: 'rgba(255,255,255,0.07)', stroke: 'rgba(255,255,255,0.18)', spec: 'rgba(255,255,255,0.55)' };
const LIGHT: Omit<Palette, 'light'> = { text: '#241c12', dim: 'rgba(36,28,18,0.72)', faint: 'rgba(36,28,18,0.5)', win: '#1d7a3e', loss: '#b42a1f', flat: '#7a6c58', panel: 'rgba(255,255,255,0.42)', stroke: 'rgba(80,60,30,0.16)', spec: 'rgba(255,255,255,0.95)' };

export function paletteFor(o: ShareOptions): Palette {
  const light = o.background === 'paper' || (o.background === 'theme' && !o.theme?.dark);
  return { light, ...(light ? LIGHT : DARK) };
}

/* ── money and R ──────────────────────────────────────────────── */

const sign = (v: number) => (v > 0 ? '+' : v < 0 ? '−' : '');
export function usdText(v: number): string {
  const a = Math.abs(v);
  return `${sign(v)}$${a.toLocaleString('en-US', { minimumFractionDigits: a >= 1000 ? 0 : 2, maximumFractionDigits: a >= 1000 ? 0 : 2 })}`;
}
export function usdShort(v: number): string {
  const a = Math.abs(v);
  if (a >= 10000) return `${sign(v)}$${(a / 1000).toFixed(a >= 100000 ? 0 : 1)}k`;
  return `${sign(v)}$${Math.round(a).toLocaleString('en-US')}`;
}
export const rText = (v: number, d = 1) => `${sign(v)}${Math.abs(v).toFixed(d)}R`;

/** The headline: dollars when asked for and the period has them, else R. */
export function headline(f: ShareFigures, money: boolean): { text: string; value: number } {
  return money && f.net != null ? { text: usdText(f.net), value: f.net } : { text: rText(f.netR), value: f.netR };
}

/* ── backgrounds ──────────────────────────────────────────────── */

function blob(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color); g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
}

function cover(ctx: CanvasRenderingContext2D, src: CanvasImageSource, w: number, h: number) {
  const sw = (src as HTMLVideoElement).videoWidth || (src as HTMLImageElement).naturalWidth || (src as { width: number }).width;
  const sh = (src as HTMLVideoElement).videoHeight || (src as HTMLImageElement).naturalHeight || (src as { height: number }).height;
  if (!sw || !sh) return false;
  const k = Math.max(w / sw, h / sh);
  ctx.drawImage(src, (w - sw * k) / 2, (h - sh * k) / 2, sw * k, sh * k);
  return true;
}

export function drawBackground(ctx: CanvasRenderingContext2D, o: ShareOptions, w: number, h: number) {
  const m = Math.max(w, h);
  switch (o.background) {
    case 'aurora':
      ctx.fillStyle = '#0b1020'; ctx.fillRect(0, 0, w, h);
      blob(ctx, w * 0.12, h * 0.1, m * 0.55, 'rgba(40,200,150,0.55)');
      blob(ctx, w * 0.85, h * 0.25, m * 0.5, 'rgba(110,90,255,0.55)');
      blob(ctx, w * 0.6, h * 1.05, m * 0.6, 'rgba(30,140,255,0.45)');
      break;
    case 'ember':
      ctx.fillStyle = '#160b07'; ctx.fillRect(0, 0, w, h);
      blob(ctx, w * 0.15, h * 0.15, m * 0.55, 'rgba(255,140,40,0.55)');
      blob(ctx, w * 0.9, h * 0.75, m * 0.55, 'rgba(220,50,60,0.5)');
      blob(ctx, w * 0.55, h * -0.1, m * 0.4, 'rgba(255,200,90,0.35)');
      break;
    case 'graphite': {
      const g = ctx.createLinearGradient(0, 0, w, h);
      g.addColorStop(0, '#24262b'); g.addColorStop(1, '#0d0e10');
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
      blob(ctx, w * 0.8, h * 0.1, m * 0.45, 'rgba(255,255,255,0.10)');
      break;
    }
    case 'paper':
      ctx.fillStyle = '#efe6d4'; ctx.fillRect(0, 0, w, h);
      blob(ctx, w * 0.1, h * 0.1, m * 0.5, 'rgba(230,160,60,0.38)');
      blob(ctx, w * 0.9, h * 0.9, m * 0.55, 'rgba(200,120,70,0.3)');
      break;
    case 'theme': {
      const t = o.theme ?? { bg: '#e9e2d4', accent: '138 82 5', dark: false };
      ctx.fillStyle = t.bg; ctx.fillRect(0, 0, w, h);
      const a = t.accent.trim().split(/\s+/).join(',');
      blob(ctx, w * 0.15, h * 0.15, m * 0.55, `rgba(${a},0.45)`);
      blob(ctx, w * 0.9, h * 0.85, m * 0.5, `rgba(${a},0.3)`);
      break;
    }
    case 'wallpaper':
    case 'picture':
      ctx.fillStyle = '#111'; ctx.fillRect(0, 0, w, h);
      if (!o.wallpaper || !cover(ctx, o.wallpaper, w, h)) { o = { ...o, background: 'graphite' }; drawBackground(ctx, o, w, h); return; }
      // A veil, so light text reads on any picture.
      ctx.fillStyle = 'rgba(8,8,10,0.38)'; ctx.fillRect(0, 0, w, h);
      break;
  }
}

/* ── the card ─────────────────────────────────────────────────── */

export function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath(); ctx.roundRect(x, y, w, h, r);
}

export function fit(ctx: CanvasRenderingContext2D, text: string, max: number, size: number, weight: number, font: string) {
  let s = size;
  do { ctx.font = `${weight} ${s}px ${font}`; s -= 4; } while (ctx.measureText(text).width > max && s > 24);
}

const WEEK = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

/** Where a card's contents go: its panel's inside edges. */
export interface CardFrame { w: number; h: number; L: number; T: number; Rgt: number; B: number; font: string; p: Palette }

/** What every card stands on: the background, the frosted panel, the mark and its label, the account. */
export function drawCardGround(canvas: HTMLCanvasElement, label: string, o: ShareOptions): CardFrame {
  const { w, h } = SHARE_SIZE[o.format];
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const font = o.font ?? "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
  const p = paletteFor(o);

  drawBackground(ctx, o, w, h);

  // The glass: the background again, blurred and brightened, inside a rounded panel with a lit top edge.
  const P = o.format === 'wide' ? 56 : 48; const R = 44;
  const px = P; const py = P; const pw = w - 2 * P; const ph = h - 2 * P;
  ctx.save();
  rr(ctx, px, py, pw, ph, R); ctx.clip();
  // Blurred at a quarter of the size and stretched: under a blur that wide nothing is lost, and a sixteenth of the pixels are blurred.
  const Q = 4, small = document.createElement('canvas'), blurred = document.createElement('canvas');
  small.width = blurred.width = w / Q; small.height = blurred.height = h / Q;
  const g = small.getContext('2d')!, b = blurred.getContext('2d')!;
  g.scale(1 / Q, 1 / Q); g.translate(w / 2, h / 2); g.scale(1.08, 1.08); g.translate(-w / 2, -h / 2);
  drawBackground(g, o, w, h);
  b.filter = `blur(${36 / Q}px) saturate(165%)`;
  b.drawImage(small, 0, 0);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(blurred, 0, 0, w, h);
  ctx.fillStyle = p.panel; ctx.fillRect(px, py, pw, ph);
  const sheen = ctx.createLinearGradient(0, py, 0, py + ph * 0.45);
  sheen.addColorStop(0, p.light ? 'rgba(255,255,255,0.35)' : 'rgba(255,255,255,0.10)'); sheen.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = sheen; ctx.fillRect(px, py, pw, ph);
  ctx.restore();
  ctx.lineWidth = 1.5; ctx.strokeStyle = p.stroke; rr(ctx, px + 0.75, py + 0.75, pw - 1.5, ph - 1.5, R); ctx.stroke();
  const spec = ctx.createLinearGradient(px, 0, px + pw, 0);
  spec.addColorStop(0, 'rgba(255,255,255,0)'); spec.addColorStop(0.5, p.spec); spec.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.strokeStyle = spec; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(px + R, py + 1); ctx.lineTo(px + pw - R, py + 1); ctx.stroke();

  const I = o.format === 'wide' ? 56 : 52;
  const L = px + I; const T = py + I; const Rgt = px + pw - I; const B = py + ph - I;
  ctx.textBaseline = 'alphabetic';

  // Header: the mark and the period on the left, the account on the right.
  ctx.fillStyle = p.text; ctx.font = `700 30px ${font}`; ctx.textAlign = 'left';
  ctx.fillText('Signature', L, T + 26);
  const markW = ctx.measureText('Signature').width;
  ctx.fillStyle = p.dim; ctx.font = `500 24px ${font}`;
  ctx.fillText(`· ${label}`, L + markW + 14, T + 26);
  ctx.font = `600 20px ${font}`;
  const acc = o.account; const aw = ctx.measureText(acc).width + 32;
  rr(ctx, Rgt - aw, T - 2, aw, 38, 19); ctx.fillStyle = p.light ? 'rgba(255,255,255,0.55)' : 'rgba(255,255,255,0.10)'; ctx.fill();
  ctx.strokeStyle = p.stroke; ctx.lineWidth = 1; ctx.stroke();
  ctx.fillStyle = p.dim; ctx.textAlign = 'center'; ctx.fillText(acc, Rgt - aw / 2, T + 24); ctx.textAlign = 'left';
  return { w, h, L, T, Rgt, B, font, p };
}

export function drawShareCard(canvas: HTMLCanvasElement, f: ShareFigures, o: ShareOptions) {
  const { L, T, Rgt, B, font, p } = drawCardGround(canvas, f.label, o);
  const ctx = canvas.getContext('2d')!;
  const tone = (v: number | null) => (v == null || v === 0 ? p.flat : v > 0 ? p.win : p.loss);

  // The headline.
  const wide = o.format === 'wide';
  const colW = wide ? (Rgt - L) * 0.46 : Rgt - L;
  const head = headline(f, o.money);
  const kind = f.period === 'day' ? 'The day' : f.period === 'week' ? 'The week' : 'The month';
  ctx.fillStyle = p.faint; ctx.font = `600 20px ${font}`;
  ctx.fillText(`${kind.toUpperCase()} · NET ${o.money && f.net != null ? 'P&L' : 'R'}`.split('').join(String.fromCharCode(8202)), L, T + 112);
  fit(ctx, head.text, colW, wide ? 150 : 140, 700, font);
  ctx.fillStyle = f.taken ? tone(head.value) : p.faint;
  ctx.fillText(f.taken ? head.text : 'No trades', L, T + (wide ? 250 : 240));

  // The line under it.
  const bits = [
    o.money && f.net != null ? rText(f.netR) : null,
    `${f.taken} trade${f.taken === 1 ? '' : 's'}`,
    f.winRate != null ? `${Math.round(f.winRate * 100)}% win rate` : null,
    f.period !== 'day' && f.greenDays + f.redDays ? `${f.greenDays} green · ${f.redDays} red day${f.redDays === 1 ? '' : 's'}` : null,
  ].filter(Boolean) as string[];
  ctx.fillStyle = p.dim;
  { let s = 26; do { ctx.font = `500 ${s}px ${font}`; s -= 1; } while (ctx.measureText(bits.join('  ·  ')).width > colW && s > 16); }
  ctx.fillText(bits.join('  ·  '), L, T + (wide ? 300 : 290));

  // The running total under the headline: day by day (week, month), trade by trade (a day).
  // Dollars only when asked for and every step has them, else R — the same rule as the headline.
  const steps = f.period === 'day'
    ? f.trades.map((t) => ({ pnl: t.pnl, r: t.r ?? 0 }))
    : f.days.filter((d) => d.taken > 0);
  const stepMoney = o.money && steps.length > 0 && steps.every((s) => s.pnl != null);
  let run = 0;
  const pts = [0, ...steps.map((s) => (run += stepMoney ? s.pnl! : s.r))];
  const curveTop = T + (wide ? 350 : 330); const curveH = wide ? B - curveTop - 60 : 150;
  const hasCurve = pts.length >= 2;
  if (hasCurve) {
    const lo = Math.min(0, ...pts); const hi = Math.max(0, ...pts); const span = hi - lo || 1;
    const X = (i: number) => L + (i / (pts.length - 1)) * colW;
    const Y = (v: number) => curveTop + (1 - (v - lo) / span) * curveH;
    const up = pts[pts.length - 1] >= 0; const c = up ? p.win : p.loss;
    ctx.beginPath(); pts.forEach((v, i) => (i ? ctx.lineTo(X(i), Y(v)) : ctx.moveTo(X(i), Y(v))));
    ctx.lineTo(X(pts.length - 1), Y(0)); ctx.lineTo(X(0), Y(0)); ctx.closePath();
    const g = ctx.createLinearGradient(0, curveTop, 0, curveTop + curveH);
    g.addColorStop(0, `${c}55`); g.addColorStop(1, `${c}00`);
    ctx.fillStyle = g; ctx.fill();
    ctx.setLineDash([6, 8]); ctx.strokeStyle = p.faint; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(L, Y(0)); ctx.lineTo(L + colW, Y(0)); ctx.stroke(); ctx.setLineDash([]);
    ctx.beginPath(); pts.forEach((v, i) => (i ? ctx.lineTo(X(i), Y(v)) : ctx.moveTo(X(i), Y(v))));
    ctx.strokeStyle = c; ctx.lineWidth = 4; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.stroke();
    ctx.beginPath(); ctx.arc(X(pts.length - 1), Y(pts[pts.length - 1]), 8, 0, Math.PI * 2); ctx.fillStyle = c; ctx.fill();
  }

  // The right-hand side (wide) or the lower part (square): the month as pills, the week as bars, the day's trades.
  const bx = wide ? L + colW + 64 : L; const bw = wide ? Rgt - bx : Rgt - L;
  const by = wide ? T + 96 : curveTop + (hasCurve ? curveH + 40 : 0);
  const bh = B - by - 40;
  const cellVal = (d: { pnl: number | null; r: number }) => (o.money && d.pnl != null ? d.pnl : d.r);
  const cellText = (d: { pnl: number | null; r: number }) => (o.money && d.pnl != null ? usdShort(d.pnl) : rText(d.r));

  if (f.period === 'month') {
    const lead = (new Date(`${f.from}T12:00:00Z`).getUTCDay() + 6) % 7;
    const rows = Math.ceil((lead + f.days.length) / 7);
    const gap = 10; const headH = 30;
    const cw = (bw - gap * 6) / 7; const ch = Math.min((bh - headH - gap * (rows - 1)) / rows, cw * 0.78);
    const scale = Math.max(1e-9, ...f.days.filter((d) => d.taken).map((d) => Math.abs(cellVal(d))));
    ctx.font = `600 17px ${font}`; ctx.fillStyle = p.faint; ctx.textAlign = 'center';
    WEEK.forEach((k, i) => ctx.fillText(k, bx + i * (cw + gap) + cw / 2, by + 20));
    f.days.forEach((d, i) => {
      const k = lead + i; const cx = bx + (k % 7) * (cw + gap); const cy = by + headH + Math.floor(k / 7) * (ch + gap);
      const v = cellVal(d); const strong = d.taken ? 0.25 + 0.6 * Math.min(1, Math.abs(v) / scale) : 0;
      rr(ctx, cx, cy, cw, ch, Math.min(16, ch / 3));
      if (d.taken) {
        const c = v > 0 ? p.win : v < 0 ? p.loss : p.flat;
        ctx.fillStyle = `${c}${Math.round(strong * 255).toString(16).padStart(2, '0')}`; ctx.fill();
      } else { ctx.fillStyle = p.light ? 'rgba(255,255,255,0.35)' : 'rgba(255,255,255,0.05)'; ctx.fill(); }
      ctx.strokeStyle = p.stroke; ctx.lineWidth = 1; ctx.stroke();
      ctx.textAlign = 'left'; ctx.font = `500 14px ${font}`; ctx.fillStyle = d.taken ? (p.light ? p.text : '#fff') : p.faint;
      ctx.fillText(String(Number(d.day.slice(8))), cx + 9, cy + 20);
      if (d.taken && ch > 44) {
        ctx.textAlign = 'center'; fit(ctx, cellText(d), cw - 10, 18, 700, font);
        ctx.fillStyle = p.light ? p.text : '#fff'; ctx.fillText(cellText(d), cx + cw / 2, cy + ch - 12);
      }
    });
    ctx.textAlign = 'left';
  } else if (f.period === 'week') {
    const gap = 18; const cw = (bw - gap * 6) / 7; const base = by + bh - 84; const top = by + 70;
    const scale = Math.max(1e-9, ...f.days.map((d) => Math.abs(cellVal(d))));
    const pos = f.days.some((d) => cellVal(d) < 0) ? (top + base) / 2 : base;
    ctx.strokeStyle = p.stroke; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(bx, pos); ctx.lineTo(bx + bw, pos); ctx.stroke();
    f.days.forEach((d, i) => {
      const x = bx + i * (cw + gap); const v = cellVal(d);
      const full = pos === base ? base - top : (base - top) / 2;
      const hgt = d.taken ? Math.max(6, (Math.abs(v) / scale) * full) : 0;
      if (d.taken) {
        rr(ctx, x, v >= 0 ? pos - hgt : pos, cw, hgt, 12); ctx.fillStyle = v > 0 ? p.win : v < 0 ? p.loss : p.flat; ctx.fill();
        ctx.textAlign = 'center'; fit(ctx, cellText(d), cw + gap - 4, 20, 700, font); ctx.fillStyle = p.text;
        ctx.fillText(cellText(d), x + cw / 2, v >= 0 ? pos - hgt - 12 : pos + hgt + 26);
      }
      ctx.textAlign = 'center'; ctx.font = `600 18px ${font}`; ctx.fillStyle = p.faint;
      ctx.fillText(WEEK[i], x + cw / 2, by + bh - 14);
    });
    ctx.textAlign = 'left';
  } else {
    const list = f.trades.slice(0, wide ? 7 : 6); const rowH = Math.min(78, bh / Math.max(1, list.length));
    if (!list.length) { ctx.fillStyle = p.faint; ctx.font = `500 26px ${font}`; ctx.fillText('No trades on this day.', bx, by + 40); }
    list.forEach((t, i) => {
      const y = by + i * rowH;
      rr(ctx, bx, y, bw, rowH - 12, 18); ctx.fillStyle = p.light ? 'rgba(255,255,255,0.5)' : 'rgba(255,255,255,0.06)'; ctx.fill();
      ctx.strokeStyle = p.stroke; ctx.lineWidth = 1; ctx.stroke();
      const mid = y + (rowH - 12) / 2 + 8;
      ctx.textAlign = 'left'; ctx.font = `500 20px ${font}`; ctx.fillStyle = p.faint; ctx.fillText(t.time || '—', bx + 20, mid);
      ctx.font = `600 22px ${font}`; ctx.fillStyle = p.text; ctx.fillText(`${t.instrument} ${t.direction}`, bx + 100, mid);
      ctx.font = `500 20px ${font}`; ctx.fillStyle = p.dim; ctx.fillText(t.setup, bx + 100 + ctx.measureText(`${t.instrument} ${t.direction}`).width + 70, mid);
      const val = o.money && t.pnl != null ? usdShort(t.pnl) : t.r != null ? rText(t.r, 2) : t.outcome;
      const tv = o.money && t.pnl != null ? t.pnl : t.r;
      ctx.textAlign = 'right'; ctx.font = `700 24px ${font}`; ctx.fillStyle = tone(tv); ctx.fillText(val, bx + bw - 20, mid);
    });
    if (f.trades.length > list.length) { ctx.textAlign = 'left'; ctx.font = `500 18px ${font}`; ctx.fillStyle = p.faint; ctx.fillText(`and ${f.trades.length - list.length} more`, bx, by + list.length * rowH + 14); }
    ctx.textAlign = 'left';
  }

  // Footer.
  ctx.font = `500 18px ${font}`; ctx.fillStyle = p.faint; ctx.textAlign = 'left';
  ctx.fillText('Journaled in Signature', L, B + 8);
  if (f.best && f.period !== 'day') {
    ctx.textAlign = 'right';
    const bd = new Date(`${f.best.day}T12:00:00Z`);
    const day = f.days.find((d) => d.day === f.best!.day);
    if (day) ctx.fillText(`Best day ${bd.getUTCDate()} ${bd.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' })}: ${cellText(day)}`, Rgt, B + 8);
  }
  ctx.textAlign = 'left';
}

/** "Signature-2026-03.png", "Signature-week-2026-03-16.png", "Signature-2026-03-20.png". */
export function shareFileName(f: ShareFigures): string {
  return f.period === 'month' ? `Signature-${f.from.slice(0, 7)}.png` : f.period === 'week' ? `Signature-week-${f.from}.png` : `Signature-${f.from}.png`;
}
