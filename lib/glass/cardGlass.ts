import { drawnSoft } from './graphics';
import { carries } from './power';

/**
 * The glass of the page's cards, drawn instead of blurred.
 *
 * Every card used to blur the wallpaper behind it itself (backdrop-filter). A screen of cards was about six
 * screenfuls of a 38px blur, done again on every frame anything moved: a scroll, a tab switch, a chart, and the
 * wallpaper itself thirty times a second. It was most of what the graphics card did. It was also why cards went
 * clear and then solid on a tab switch: while the screen they sit in fades, the browser gives them nothing to blur.
 *
 * Now the wallpaper is blurred once, very small, into one shared picture, and each card shows its own piece of it on
 * a tiny canvas under its contents. It looks the same, follows the scroll and the wallpaper, and costs next to nothing.
 */
/** The picture is this much smaller than the screen: under a 38px blur no detail is lost. */
export const SHRINK = 16;
/** Room round the picture, so a card half off the screen still finds something (small pixels). */
const PAD = 8;
/** How often a moving wallpaper is looked at again (ms). It moves slowly, and the cards show only its colours. */
const EVERY = 250;
/** On a real graphics card (lib/glass/power), whose wallpaper moves at the screen's own pace. */
const EVERY_STRONG = 90;
/** A card is drawn again while it scrolls only once it has moved this far (px): less cannot be seen under that blur. */
const MOVED = 14;

export interface Rect { left: number; top: number; width: number; height: number }

/** A card's piece of the shared picture, and the size of the canvas that shows it. Pure: tests/card-glass. */
export function pieceOf(r: Rect): { sx: number; sy: number; sw: number; sh: number; w: number; h: number } {
  return {
    sx: r.left / SHRINK + PAD, sy: r.top / SHRINK + PAD, sw: r.width / SHRINK, sh: r.height / SHRINK,
    w: Math.max(2, Math.ceil(r.width / SHRINK)), h: Math.max(2, Math.ceil(r.height / SHRINK)),
  };
}

/** The card's own filter (globals.css, --card-light), for a picture that much smaller. */
export function smallFilter(light: string): string {
  return light.replace(/blur\(\s*([\d.]+)px\s*\)/, (_, px) => `blur(${Number(px) / SHRINK}px)`).trim();
}

export interface Pool { rx: number; ry: number; x: number; y: number; color: string; end: number }
/** The wide soft pools of a theme's ground (globals.css, body::before), read from the browser's own words for them. */
export function poolsOf(image: string): Pool[] {
  const out: Pool[] = [];
  const re = /radial-gradient\(([\d.]+)px ([\d.]+)px at ([\d.]+)% ([\d.]+)%, (rgba?\([^)]*\))(?: 0%)?, (?:transparent|rgba\([^)]*\)) ([\d.]+)%\)/g;
  for (const m of image.matchAll(re)) out.push({ rx: +m[1], ry: +m[2], x: +m[3] / 100, y: +m[4] / 100, color: m[5], end: +m[6] / 100 });
  return out;
}
const clear = (color: string) => { const n = color.match(/[\d.]+/g) ?? ['0', '0', '0']; return `rgba(${n[0]}, ${n[1]}, ${n[2]}, 0)`; };

const CARDS = '.lg-card, [data-titlebar-space] + * [data-track]';
/** In a card or a window it is a dip in that glass, never glass of its own. */
const INSIDE = '.lg-card, .lg-sheet, [role="dialog"], [data-sheet], [data-settings-window], [data-strip], header, .glass:not([data-track])';

/** The whiteboard while another screen is up: kept, not drawn. Asking where its cards are would lay all of it out. */
const PUT_AWAY = '[data-board-layer][data-hidden]';

interface Card { box: HTMLElement; ctx: CanvasRenderingContext2D; x: number; y: number; shown: boolean; sharp: CanvasRenderingContext2D | null; edges: string }
/** The rim (glass-cards.css, .lg-card::before): this wide (px), and its edges for the stylesheet. */
const RIM = 1.5;
const EDGES = ['--ol', '--ot', '--or', '--ob', '--wl', '--wt', '--wr', '--wb', '--cw', '--ch', '--k1', '--k2', '--k3', '--k4'];
/** The kit's light, going round from the top left: how far, and how strong there (glass-cards.css, .lg-card::before). */
const LIGHT = [[0, 1], [0.16, 0.35], [0.34, 0.12], [0.5, 0.85], [0.66, 0.12], [0.84, 0.35], [1, 1]];

/**
 * The rim of a card at `r` as the kit's mask draws it, at `k` screen pixels to one of ours: its outer and its inner edge from the card's own on
 * each side (left, top, right, bottom), then how much tighter the inner corner is than the card's on each. Measured against the mask, pixel
 * by pixel, at 100 to 200%: where 1.5 is not near a whole pixel a side is one wide or two, and the corner between stays thin. Pure: tests/card-glass.
 */
export function rimOf(r: { left: number; top: number; right: number; bottom: number }, k: number): number[] {
  const snap = (v: number) => Math.round(v * k) / k, whole = (RIM * k) % 1 > 0.5, w = whole ? Math.ceil(RIM * k) / k : RIM;
  const outer = [snap(r.left) - r.left, snap(r.top) - r.top, r.right - snap(r.right), r.bottom - snap(r.bottom)];
  const inner = [snap(r.left + w) - r.left, snap(r.top + w) - r.top, r.right - snap(r.right - w), r.bottom - snap(r.bottom - w)];
  return [...outer, ...inner, ...inner.map((v, i) => { const wide = v - outer[i]; return whole ? RIM : wide > RIM ? RIM + 5 * (wide - RIM) : wide; })];
}

/** How strong that light is at each corner of a card this size (top left, top right, bottom right, bottom left): a corner is drawn in one shade. Pure: tests/card-glass. */
export function cornerLight(w: number, h: number, r: number): number[] {
  // The middle of each corner's curve, from the middle of the card.
  const x = w / 2 - r * (1 - Math.SQRT1_2), y = h / 2 - r * (1 - Math.SQRT1_2);
  return [[-x, -y], [x, -y], [x, y], [-x, y]].map(([dx, dy]) => {
    const at = (((Math.atan2(dx, -dy) / (2 * Math.PI) + 0.125) % 1) + 1) % 1;
    const i = Math.max(1, LIGHT.findIndex(([t]) => t >= at)), [a, b] = [LIGHT[i - 1], LIGHT[i]];
    return a[1] + ((b[1] - a[1]) * (at - a[0])) / (b[0] - a[0]);
  });
}

class CardGlass {
  private cards = new Map<HTMLElement, Card>();
  private seen = new Set<HTMLElement>();
  /** Painted on the processor on purpose: they are tiny, and a copy off the graphics card would be waited for. */
  private shared = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
  private ready = false;
  private taken = -Infinity;
  private taking = false;
  private source = '';
  private frame = 0;
  private settle = 0;
  private timer = 0;
  private gone = false;
  private dom = new MutationObserver((list) => { if (list.some((m) => m.addedNodes.length || m.removedNodes.length)) this.scan(); });
  private theme = new MutationObserver(() => this.resized());
  private sizes = new ResizeObserver((entries) => { this.corners(entries.map((e) => e.target as HTMLElement)); this.later(); });
  private view = new IntersectionObserver((entries) => {
    const come: HTMLElement[] = [];
    for (const e of entries) { const el = e.target as HTMLElement; if (e.isIntersecting) { this.seen.add(el); come.push(el); } else this.seen.delete(el); }
    this.showAll(come);
  }, { rootMargin: '300px' });

  constructor() {
    const root = document.documentElement;
    this.dom.observe(document.body, { childList: true, subtree: true });
    this.theme.observe(root, { attributes: true, attributeFilter: ['data-theme', 'data-mode', 'data-text-scale', 'style'] });
    document.addEventListener('scroll', this.scrolled, { capture: true, passive: true });
    window.addEventListener('resize', this.resized);
    document.addEventListener('load', this.onLoad, true);
    this.refresh();
    this.scan();
  }

  /** The wallpaper has just been drawn (in this same task, or its canvas reads empty). */
  drawn(el: HTMLCanvasElement) {
    const now = performance.now();
    if (this.gone || this.taking || (now < restUntil && this.taken > -Infinity) || now - this.taken < (carries('wallpaper') && !drawnSoft() ? EVERY_STRONG : EVERY)) return;
    this.taking = true; this.taken = now;
    const { w, h } = this.size();
    createImageBitmap(el, { resizeWidth: w, resizeHeight: h, resizeQuality: 'medium' }).then((b) => {
      this.taking = false;
      if (!this.gone) this.paint((c) => { c.drawImage(b, 0, 0, w, h); });
      b.close();
    }).catch(() => { this.taking = false; });
  }

  private size() { return { w: Math.max(2, Math.ceil(window.innerWidth / SHRINK)), h: Math.max(2, Math.ceil(window.innerHeight / SHRINK)) }; }

  private onLoad = (e: Event) => { if ((e.target as Element | null)?.closest?.('[data-backdrop]')) this.refresh(); };

  private resized = () => { this.refresh(); this.corners(this.cards.keys()); };

  /** What is behind the page now, painted again: the theme, the window's size or the background changed. */
  private refresh = () => {
    if (this.gone) return;
    this.taken = -Infinity;
    window.clearInterval(this.timer);
    const photo = document.querySelector<HTMLElement>('[data-backdrop]');
    const soft = document.querySelector<HTMLElement>('.lg-backdrop');
    const wall = document.querySelector<HTMLCanvasElement>('canvas[data-wallpaper]');
    this.source = `${!!photo}|${!!soft}|${!!wall}`;
    if (photo) { this.photo(photo); if (photo.dataset.backdrop === 'video') this.timer = window.setInterval(() => { if (!document.hidden) this.photo(photo); }, 250); return; }
    if (soft) { const go = () => this.soft(soft); go(); this.timer = window.setInterval(() => { if (!document.hidden) go(); }, 500); return; }
    // The wallpaper paints itself through drawn(); this asks for one now, also when it is standing still.
    if (wall && !wall.style.background) { window.dispatchEvent(new Event(WALLPAPER_DRAW)); return; }
    this.paint((c, w, h) => this.pools(c, w, h));
  };

  /** The theme's ground and its pools: what a page without a wallpaper has behind it. */
  private pools(c: CanvasRenderingContext2D, w: number, h: number) {
    // The box they are drawn in reaches 20% past the window on every side.
    for (const p of poolsOf(getComputedStyle(document.body, '::before').backgroundImage).reverse()) {
      c.save();
      c.translate(w * (-0.2 + 1.4 * p.x), h * (-0.2 + 1.4 * p.y));
      c.scale(p.rx / SHRINK, p.ry / SHRINK);
      const g = c.createRadialGradient(0, 0, 0, 0, 0, 1);
      g.addColorStop(0, p.color); g.addColorStop(p.end, clear(p.color));
      c.fillStyle = g; c.fillRect(-1, -1, 2, 2);
      c.restore();
    }
  }
  private photo(el: HTMLElement) {
    const m = el.querySelector<HTMLImageElement | HTMLVideoElement>('img, video');
    const iw = m instanceof HTMLVideoElement ? m.videoWidth : m?.naturalWidth ?? 0, ih = m instanceof HTMLVideoElement ? m.videoHeight : m?.naturalHeight ?? 0;
    if (!m || !iw || !ih) return;
    const veil = el.lastElementChild && getComputedStyle(el.lastElementChild);
    this.paint((c, w, h) => {
      const k = Math.max(w / iw, h / ih);
      c.drawImage(m, (w - iw * k) / 2, (h - ih * k) / 2, iw * k, ih * k);
      if (veil) { c.globalAlpha = Number(veil.opacity); c.fillStyle = veil.backgroundColor; c.fillRect(0, 0, w, h); c.globalAlpha = 1; }
    });
  }
  private soft(el: HTMLElement) {
    this.paint((c, w, h) => {
      this.pools(c, w, h);
      const all = Number(getComputedStyle(el).opacity);
      for (const i of Array.from(el.children) as HTMLElement[]) {
        const r = i.getBoundingClientRect(), s = getComputedStyle(i), R = r.width / 2 / SHRINK, x = (r.left + r.width / 2) / SHRINK, y = (r.top + r.height / 2) / SHRINK;
        const color = s.getPropertyValue('--c').trim();
        if (!(R > 0) || !color) continue;
        const g = c.createRadialGradient(x, y, 0, x, y, R);
        g.addColorStop(0, color); g.addColorStop(1, clear(color));
        c.globalAlpha = all * Number(s.opacity); c.fillStyle = g; c.fillRect(x - R, y - R, 2 * R, 2 * R); c.globalAlpha = 1;
      }
    });
  }

  private paint(draw: (c: CanvasRenderingContext2D, w: number, h: number) => void) {
    const { w, h } = this.size();
    const raw = document.createElement('canvas');
    raw.width = w; raw.height = h;
    const c = raw.getContext('2d', { willReadFrequently: true });
    if (!c) return;
    c.fillStyle = getComputedStyle(document.body).backgroundColor;
    c.fillRect(0, 0, w, h);
    draw(c, w, h);
    const out = this.shared.canvas, W = w + PAD * 2, H = h + PAD * 2;
    if (out.width !== W || out.height !== H) { out.width = W; out.height = H; }
    this.shared.filter = smallFilter(getComputedStyle(document.documentElement).getPropertyValue('--card-light')) || 'none';
    // First past the edges, then in place: a blur thins out along them.
    this.shared.drawImage(raw, -PAD, -PAD, W + PAD * 2, H + PAD * 2);
    this.shared.drawImage(raw, PAD, PAD, w, h);
    this.shared.filter = 'none';
    if (!this.ready) { this.ready = true; this.scan(); }
    this.showAll(this.seen);
  }

  /** All the places first, then all the drawing: in turns, each card had the browser lay the page out again. */
  private showAll(els: Iterable<HTMLElement>, least = 0) {
    const at = Array.from(els).filter((el) => !(this.cards.get(el)?.shown && el.closest(PUT_AWAY))).map((el) => [el, el.getBoundingClientRect()] as const);
    for (const [el, r] of at) this.show(el, r, least);
  }

  private show(el: HTMLElement, r: DOMRect, least: number) {
    const card = this.cards.get(el);
    if (!card || !this.ready) return;
    if (!r.width || !r.height || (least && Math.abs(r.left - card.x) + Math.abs(r.top - card.y) < least)) return;
    card.x = r.left; card.y = r.top; card.shown = true;
    // Not while a screen comes in: its cards move, so all of them would be styled again in every frame. Its rims are set to the pixel once it stands.
    if (!least && el.dataset.rim != null) { if (card.edges && performance.now() < restUntil) this.atRest(); else this.edges(el, card, r); }
    const p = pieceOf(r), { canvas } = card.ctx;
    if (canvas.width !== p.w || canvas.height !== p.h) { canvas.width = p.w; canvas.height = p.h; }
    // Past the picture there is nothing: the whole of it, stretched, stands in until that part scrolls into view.
    card.ctx.drawImage(this.shared.canvas, 0, 0, p.w, p.h);
    card.ctx.drawImage(this.shared.canvas, p.sx, p.sy, p.sw, p.sh, 0, 0, p.w, p.h);
    if (!card.sharp) return;
    // A list taller than the screen is redrawn too often as it scrolls: it keeps the tiny one.
    const big = card.sharp.canvas, tall = r.width * r.height > window.innerWidth * window.innerHeight * 0.6, on = tall ? canvas : big;
    if (!on.isConnected) card.box.replaceChildren(on);
    if (tall) return;
    const W = Math.round(r.width * window.devicePixelRatio), H = Math.round(r.height * window.devicePixelRatio);
    if (big.width !== W || big.height !== H) { big.width = W; big.height = H; }
    card.sharp.drawImage(canvas, 0, 0, W, H);
  }

  /** Where the rim's outer and inner edges fall on the screen's own pixels: a card seldom starts on a whole one, and its rim would blur. */
  private edges(el: HTMLElement, card: Card, r: DOMRect) {
    const e = rimOf(r, window.devicePixelRatio), w = r.width - e[0] - e[2], h = r.height - e[1] - e[3];
    const all = [...e.slice(0, 4), ...e.slice(4, 8).map((v, i) => v - e[i]), w, h].map((v) => `${v.toFixed(2)}px`)
      .concat(cornerLight(w, h, parseFloat(el.style.getPropertyValue('--cr')) || 0).map((v) => v.toFixed(3)));
    if (all.join() === card.edges) return;
    card.edges = all.join();
    EDGES.forEach((name, i) => el.style.setProperty(name, all[i]));
  }

  /**
   * Each card's corner, for its rim (globals.css, [data-rim]). Four alike, in pixels, or the rim keeps its mask; some have no rim.
   * All asked first, then all written: in turns, each had the browser style the page again.
   */
  private corners(els: Iterable<HTMLElement>) {
    const found = Array.from(els).map((el) => {
      const s = getComputedStyle(el), all = [s.borderTopLeftRadius, s.borderTopRightRadius, s.borderBottomRightRadius, s.borderBottomLeftRadius];
      const r = Math.min(parseFloat(all[0]), el.offsetWidth / 2, el.offsetHeight / 2);
      const plain = el.matches('.lg-card') && /^[\d.]+px$/.test(all[0]) && all.every((x) => x === all[0]) && r > RIM && getComputedStyle(el, '::before').display !== 'none';
      return { el, r: plain ? r : 0, at: el.getBoundingClientRect() };
    });
    for (const { el, r, at } of found) {
      if (!r) { delete el.dataset.rim; continue; }
      el.style.setProperty('--cr', `${r}px`);
      const card = this.cards.get(el);
      if (card) this.edges(el, card, at);
      el.dataset.rim = '';
    }
  }

  private later = () => {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => { this.frame = 0; this.showAll(this.seen); });
  };

  private resting = 0;
  private atRest() { this.resting ||= window.setTimeout(() => { this.resting = 0; this.later(); }, Math.max(0, restUntil - performance.now()) + 20); }

  /** While it scrolls: only what has moved far enough to show. Where it comes to rest: exactly. */
  private rest = 0;
  private rolling = 0;
  private scrolled = () => {
    window.clearTimeout(this.rest);
    this.rest = window.setTimeout(this.later, 120);
    if (this.rolling) return;
    this.rolling = requestAnimationFrame(() => { this.rolling = 0; this.showAll(this.seen, MOVED); });
  };

  /** Straight after React has put a screen in, before it is painted: a card is never on screen without its glass. */
  private scan() {
    if (this.gone) return;
    const now = `${!!document.querySelector('[data-backdrop]')}|${!!document.querySelector('.lg-backdrop')}|${!!document.querySelector('canvas[data-wallpaper]')}`;
    if (now !== this.source) this.refresh();
    if (!this.ready) return;
    for (const [el, card] of this.cards) {
      if (!el.isConnected || el.parentElement?.closest(INSIDE)) this.drop(el, card);
      else if (card.box.parentNode !== el) el.prepend(card.box);
    }
    const added: HTMLElement[] = [];
    for (const el of Array.from(document.querySelectorAll<HTMLElement>(CARDS))) {
      if (this.cards.has(el) || el.parentElement?.closest(INSIDE) || el.classList.contains('lg')) continue;
      // Still the server's own markup: React has yet to take it over, and would find a stranger in it.
      if (!Object.keys(el).some((k) => k.startsWith('__reactFiber'))) { window.clearTimeout(this.settle); this.settle = window.setTimeout(() => this.scan(), 120); continue; }
      const box = document.createElement('i'), canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;
      box.dataset.cardGlass = ''; box.setAttribute('aria-hidden', 'true');
      // Without a graphics card a tiny canvas was stretched again in every frame drawn: there it is stretched once, as the wallpaper is.
      const sharp = drawnSoft() ? document.createElement('canvas').getContext('2d', { willReadFrequently: true }) : null;
      box.append(sharp?.canvas ?? canvas); el.prepend(box);
      el.dataset.drawn = '';
      this.cards.set(el, { box, ctx, x: 0, y: 0, shown: false, sharp, edges: '' }); this.seen.add(el);
      added.push(el);
    }
    this.corners(added); this.showAll(added);
    for (const el of added) { this.view.observe(el); this.sizes.observe(el); }
    // Measured while its screen slid in: once more where it came to rest.
    if (added.length) window.setTimeout(this.later, 500);
  }

  private drop(el: HTMLElement, card: Card) {
    card.box.remove(); delete el.dataset.drawn; delete el.dataset.rim; for (const n of ['--cr', ...EDGES]) el.style.removeProperty(n);
    this.cards.delete(el); this.seen.delete(el); this.view.unobserve(el); this.sizes.unobserve(el);
  }

  stop() {
    this.gone = true;
    this.dom.disconnect(); this.theme.disconnect(); this.view.disconnect(); this.sizes.disconnect();
    document.removeEventListener('scroll', this.scrolled, true); window.clearTimeout(this.rest); window.clearTimeout(this.resting);
    window.removeEventListener('resize', this.resized);
    document.removeEventListener('load', this.onLoad, true);
    window.clearInterval(this.timer); window.clearTimeout(this.settle); cancelAnimationFrame(this.frame);
    for (const [el, card] of [...this.cards]) this.drop(el, card);
  }
}

/** Asks the wallpaper to draw now (components/glass/Wallpaper). */
export const WALLPAPER_DRAW = 'signature:wallpaper-draw';

let restUntil = 0;
/**
 * A screen is changing: no new picture of the wallpaper for that long. Taking one waits for the graphics card and draws
 * every card again, in the middle of the move; the wallpaper moves too slowly for that to show. One asked for (a new theme) is still taken at once.
 */
export function restCardGlass(ms: number) { restUntil = performance.now() + ms; }

let on: CardGlass | null = null;
export function startCardGlass() { on ??= new CardGlass(); }
export function stopCardGlass() { on?.stop(); on = null; }
/** From the wallpaper, right after it has drawn a frame. */
export function wallpaperDrawn(el: HTMLCanvasElement) { on?.drawn(el); }
