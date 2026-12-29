import type { Glass, GlassOptions } from './kit/glass';
import { WINDOW_LIQUID } from './dropPlayer';
import { carries } from './power';
import { windowGlass } from './perf';
import { keepSmall } from './smallMap';
import { fitPicture, onStale, pictureWaiting, pictured, releasePicture } from './windowPicture';

/**
 * The glass kit (lib/glass/kit, the author's files) on everything in the app that is glass.
 * LiquidEngine decides when a piece is glass (the setting, the level, the theme) and this puts the kit on it.
 */
type Kit = typeof import('./kit/glass');
let kit: Kit | null = null;
let lit = false;

/** The kit reads the browser as it loads, so it is only ever loaded in one. */
export async function loadKit(): Promise<Kit> {
  kit ??= await import('./kit/glass');
  return kit;
}
export const kitReady = () => kit != null;

/** A rim's light turns once it has this far to go (degrees): less cannot be seen on a hairline that fades all the way round. */
const TURN = 1.5;
/** How often the light may turn (ms). */
const LIGHT_EVERY = 30;
/** The press light fades this long after the finger is up (glass.css, .lg::after), and follows it until then (ms). */
const PRESS_FADE = 500;

/**
 * One piece as the kit's light sees it. The kit tells every piece on the screen of every move, and each was then drawn again
 * with the page it bends. A piece the pointer is far from turns its light by a hair, so it is told only of what shows.
 */
class Lit {
  private angle = NaN;
  private at = ['', ''];
  private until = 0;
  constructor(private el: HTMLElement) {}
  getBoundingClientRect() { return this.el.getBoundingClientRect(); }
  readonly style = { setProperty: (name: string, value: string) => this.tell(name, value) };
  private tell(name: string, value: string) {
    if (name === '--lg-angle') {
      const next = parseFloat(value), off = Math.abs(next - this.angle) % 360;
      if (Math.min(off, 360 - off) < TURN) return;
      this.angle = next;
    } else {
      // Where the press light starts: nothing is drawn there until the piece is pressed.
      this.at[name === '--lg-x' ? 0 : 1] = value;
      if (performance.now() > this.until && !this.el.matches(':active')) return;
    }
    this.el.style.setProperty(name, value);
  }
  press(on: boolean) {
    this.until = on ? Infinity : performance.now() + PRESS_FADE;
    if (on && this.at[0]) { this.el.style.setProperty('--lg-x', this.at[0]); this.el.style.setProperty('--lg-y', this.at[1]); }
  }
}
const lits = new WeakMap<Element, Lit>();
const litOf = (el: HTMLElement) => { let l = lits.get(el); if (!l) lits.set(el, l = new Lit(el)); return l; };

/**
 * What catches the light of the pointer: every piece but the windows, whose light stays put (globals.css). Told of each
 * move anyway, a window was styled again with every one, for a light that never showed.
 */
const POINTED = {
  addEventListener: (type: string, on: EventListener, how?: AddEventListenerOptions) => {
    let held: Lit | null = null, told = 0, late = 0;
    // Each time the light turns, the page behind every bar is bent again: thirty times a second is as smooth on a hairline, on any screen.
    const tell = (e: Event) => {
      window.clearTimeout(late);
      const wait = held || windowGlass() === 'old' ? 0 : told + LIGHT_EVERY - performance.now();
      if (wait > 0) { late = window.setTimeout(() => tell(e), wait); return; }
      told = performance.now();
      on(e);
    };
    document.addEventListener(type, tell, how);
    const press = (e: Event) => { const el = (e.target as Element | null)?.closest?.<HTMLElement>('.lg:not(.lg-sheet)'); held = el ? litOf(el) : null; held?.press(true); };
    const up = () => { held?.press(false); held = null; };
    document.addEventListener('pointerdown', press, { capture: true, passive: true });
    for (const t of ['pointerup', 'pointercancel']) document.addEventListener(t, up, { capture: true, passive: true });
  },
  querySelectorAll: (q: string) => windowGlass() === 'old' ? document.querySelectorAll(q) : Array.from(document.querySelectorAll<HTMLElement>(`${q}:not(.lg-sheet)`), litOf),
} as unknown as Document;

type Role = { options: GlassOptions; classes: string[] };
/** The two labs tune the app's own lens, on purpose. */
export const inLab = (el: Element) => !!el.closest('[data-glass-lab], [data-motion-lab]');
/** A window or a menu: what the drop player flies (it marks them; the Motion Lab's picks rewrite data-liquid), and Settings. */
export const isWindow = (el: HTMLElement) => el.dataset.motionKind != null || el.dataset.liquid === WINDOW_LIQUID || el.matches('[data-settings-window]');
/** A menu's rows run close to its edge, and it is small: the curve is narrower than a window's. */
const SMALL = 460;
/** Still a menu, wide enough for each of its rows to stay on one line. */
const WIDE_MENU = '[data-filter-panel]';

/** The kit's own numbers for each role; bars and buttons take its defaults. */
export function kitRole(el: HTMLElement): Role | null {
  if (inLab(el)) return null;
  if (el.matches('[data-settings-window]')) return { options: { depth: 46, bezel: 38, blur: 18 }, classes: ['lg-sheet'] };
  if (isWindow(el)) return el.offsetWidth < SMALL || el.matches(WIDE_MENU)
    ? { options: { depth: 22, bezel: 14, blur: 14 }, classes: ['lg-sheet', 'lg-read', 'lg-menu'] }
    : { options: { depth: 46, bezel: 38, blur: 18 }, classes: ['lg-sheet', 'lg-read'] };
  if (el.matches('[data-welcome-pane], [data-payout-pane]')) return { options: { depth: 46, bezel: 38, blur: 18 }, classes: ['lg-sheet', 'lg-pane'] };
  // The welcome's moving lens: clear, so the letters under it are read through it, bent only at its edge.
  if (el.matches('[data-welcome-lens]')) { const edge = Math.min(30, Math.round(el.offsetHeight * 0.105)); return { options: { blur: 0, bezel: edge, depth: edge, zoom: 0.05, fringe: 0.025 }, classes: ['lg-pane'] }; }
  // The one tinted piece on its screen.
  if (el.matches('[data-new-trade].bar-ctl, [data-welcome-trade], [data-payout-close]')) return { options: {}, classes: ['lg-tint'] };
  if (el.matches('[data-lg-sel]')) return { options: { blur: 0, bezel: 15, depth: 14, zoom: 0.12, fringe: 0.07 }, classes: [] };
  return { options: {}, classes: [] };
}

/*
  A window's lens is drawn once for its size, and a big one takes the page a tenth of a second or two: right as New
  trade landed. The sizes your windows had are kept, and drawn again while nothing is going on after the app opens.
*/
interface Size { w: number; h: number; options: GlassOptions }
const SIZES = 'signature:glass-sizes';
const KEEP = 8;
/** The wide bars and panels of each screen, whose lens took part of the first switch to it. Below this area (px) one is drawn in a moment. */
const BARS = 'signature:glass-bars', KEEP_BARS = 24, WIDE = 9000;
const sizes = (of = SIZES): Size[] => { try { const v = JSON.parse(localStorage.getItem(of) ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
/**
 * Up to this area (px) a lens is drawn as its window opens, in 5 to 25 ms the flight does not wait for (it runs on the graphics card).
 * Put on once the window had landed, its edge was seen to turn from frost to glass: every menu and most windows are this small.
 */
const QUICK = 500_000;
/** The windows' lenses drawn since the app opened: one of these is ready at once. */
const drawn = new Set<string>();
function remember(size: Size, of = SIZES, keep = KEEP) {
  const key = JSON.stringify(size);
  if (of === BARS && drawn.has(key)) return;
  drawn.add(key);
  const next = [size, ...sizes(of).filter((x) => JSON.stringify(x) !== key)].slice(0, keep);
  try { localStorage.setItem(of, JSON.stringify(next)); } catch { /* storage full: drawn as they open, as before */ }
}
/** Draws the remembered lenses, the windows' first, one per quiet moment (Warmup). */
export async function drawAhead(idle: (cb: () => void) => void) {
  const k = await loadKit();
  const todo = [...sizes(), ...sizes(BARS)];
  const next = () => {
    const s = todo.shift();
    if (!s) return;
    const el = document.createElement('div');
    el.style.cssText = `position:fixed!important;left:-99999px;top:0;visibility:hidden;width:${s.w}px;height:${s.h}px`;
    document.body.append(el);
    try { k.glass(el, s.options).destroy(); drawn.add(JSON.stringify(s)); } finally { el.remove(); }
    idle(next);
  };
  idle(next);
}

/** The kit ends every lens with a slight blur, which hides the steps of a strong bend. Under the welcome's lens are letters to read: hardly any. */
function sharpen(el: HTMLElement) {
  const id = el.style.getPropertyValue('--lg-lens').match(/#(lg-\d+)/)?.[1];
  document.getElementById(id ?? '')?.querySelector('feGaussianBlur[result="bent"]')?.setAttribute('stdDeviation', '0.25');
}

export class KitSurface {
  private piece: Glass | null = null;
  private radius = -1;
  private small: (() => void) | null = null;
  private gone = false;
  private waiting = false;
  private position = '';
  private names: MutationObserver | null = null;
  constructor(private el: HTMLElement, private role: Role) {}

  /** The kit follows the size itself; the corner is given, because in a window's flight the computed one is the drop's. */
  fit(radius: number, tier: string) {
    if (!kit) return;
    const { el } = this;
    const first = this.radius < 0;
    this.radius = radius;
    if (first) {
      if (!lit) { lit = true; kit.light(POINTED); }
      this.dress(tier);
      // A real graphics card flies it as the glass it is, when that is drawn already; nothing changes as it lands.
      if (el.dataset.glassDrop != null && (pictureWaiting(el) || !(pictured(el) || this.ready()))) this.buildOnLanding(); else this.build();
    } else if (pictured(el)) fitPicture(el, radius);
    else if (this.piece && radius !== this.given) { this.given = radius; this.piece.set({ radius }); }
  }
  private given = -1;

  /** Everything but the lens: the classes the stylesheet reads. A window wears these in flight, as frost (globals.css). */
  private dress(tier: string) {
    const { el } = this;
    // The kit's own position gives way to an app's, but this app's utility classes sit in a layer, which gives way first.
    const pos = getComputedStyle(el).position;
    if (!el.style.position && (pos === 'absolute' || pos === 'fixed')) { this.position = pos; el.style.position = pos; }
    const names = ['lg', ...this.role.classes];
    el.classList.add(...names);
    el.dataset.lgOn = tier;
    // The words are the theme's, so the glass takes the theme's tone. (adapt() would guess the same one, and leave a
    // scroll listener behind for every toolbar that comes and goes.)
    el.dataset.on = document.documentElement.dataset.mode === 'dark' ? 'dark' : 'light';
    // React writes the whole class list when it changes one of its own: put ours back.
    this.names = new MutationObserver(() => { if (!this.gone && !names.every((n) => el.classList.contains(n))) el.classList.add(...names); });
    this.names.observe(el, { attributes: true, attributeFilter: ['class'] });
  }

  private size(): Size { return { w: this.el.offsetWidth, h: this.el.offsetHeight, options: { ...this.role.options, radius: this.radius } }; }

  /** Whether this window may fly as the glass it is: a real graphics card, and a lens of its size drawn already or drawn quickly. */
  private ready() { return carries('flight') && (this.el.offsetWidth * this.el.offsetHeight <= QUICK || drawn.has(JSON.stringify(this.size()))); }

  private build() {
    if (this.gone || !kit) return;
    this.given = this.radius;
    // Drawn from a picture of the page: no lens, until that page changes.
    if (pictured(this.el)) { fitPicture(this.el, this.radius); onStale(this.el, () => this.build()); return; }
    this.piece = kit.glass(this.el, { ...this.role.options, radius: this.radius });
    if (this.el.matches('[data-welcome-lens]')) sharpen(this.el);
    if (windowGlass() !== 'old') this.small = keepSmall(this.el, this.role.options.bezel ?? 20);
    if (this.role.classes.includes('lg-sheet')) remember(this.size());
    else if (this.el.offsetWidth * this.el.offsetHeight >= WIDE) remember(this.size(), BARS, KEEP_BARS);
  }

  /**
   * Drawing a very big window's lens takes the page 30 to 100 ms, so none of it happens while the window opens: it flies as
   * frost and its glass forms, by bending, once it has landed. A size seen before is drawn already, and most are quick (QUICK).
   */
  private buildOnLanding() {
    if (this.waiting) return;
    this.waiting = true;
    const look = () => {
      if (this.gone) return;
      if (this.el.dataset.glassDrop != null) {
        // It can grow a little as its contents arrive, into the size it had last time.
        if (!pictureWaiting(this.el) && (pictured(this.el) || this.ready())) this.build(); else requestAnimationFrame(look);
        return;
      }
      this.build();
      this.piece?.appear();
    };
    requestAnimationFrame(look);
  }

  dispose() {
    this.gone = true;
    this.names?.disconnect();
    this.small?.();
    this.piece?.destroy();
    releasePicture(this.el);
    this.el.classList.remove('lg', ...this.role.classes);
    if (this.position) this.el.style.position = '';
    delete this.el.dataset.lgOn; delete this.el.dataset.on;
  }
}
