import type { Glass, GlassOptions } from './kit/glass';
import { WINDOW_LIQUID } from './dropPlayer';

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

type Role = { options: GlassOptions; classes: string[] };
/** The two labs tune the app's own lens, on purpose. */
export const inLab = (el: Element) => !!el.closest('[data-glass-lab], [data-motion-lab]');
/** A window or a menu: what the drop player flies (it marks them; the Motion Lab's picks rewrite data-liquid), and Settings. */
export const isWindow = (el: HTMLElement) => el.dataset.motionKind != null || el.dataset.liquid === WINDOW_LIQUID || el.matches('[data-settings-window]');
/** A menu's rows run close to its edge, and it is small: the curve is narrower than a window's. */
const SMALL = 460;

/** The kit's own numbers for each role; bars and buttons take its defaults. */
export function kitRole(el: HTMLElement): Role | null {
  if (inLab(el)) return null;
  if (el.matches('[data-settings-window]')) return { options: { depth: 46, bezel: 38, blur: 18 }, classes: ['lg-sheet'] };
  if (isWindow(el)) return el.offsetWidth < SMALL
    ? { options: { depth: 22, bezel: 14, blur: 14 }, classes: ['lg-sheet', 'lg-read', 'lg-menu'] }
    : { options: { depth: 46, bezel: 38, blur: 18 }, classes: ['lg-sheet', 'lg-read'] };
  if (el.matches('[data-welcome-pane], [data-payout-pane]')) return { options: { depth: 46, bezel: 38, blur: 18 }, classes: ['lg-sheet', 'lg-pane'] };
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
const sizes = (): Size[] => { try { const v = JSON.parse(localStorage.getItem(SIZES) ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
function remember(size: Size) {
  const key = JSON.stringify(size);
  const next = [size, ...sizes().filter((x) => JSON.stringify(x) !== key)].slice(0, KEEP);
  try { localStorage.setItem(SIZES, JSON.stringify(next)); } catch { /* storage full: drawn as they open, as before */ }
}
/** Draws the remembered windows' lenses, one per quiet moment (Warmup). */
export async function drawAhead(idle: (cb: () => void) => void) {
  const k = await loadKit();
  const todo = sizes();
  const next = () => {
    const s = todo.shift();
    if (!s) return;
    const el = document.createElement('div');
    el.style.cssText = `position:fixed!important;left:-99999px;top:0;visibility:hidden;width:${s.w}px;height:${s.h}px`;
    document.body.append(el);
    try { k.glass(el, s.options).destroy(); } finally { el.remove(); }
    idle(next);
  };
  idle(next);
}

export class KitSurface {
  private piece: Glass | null = null;
  private radius = -1;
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
      if (!lit) { lit = true; kit.light(); }
      this.dress(tier);
      if (el.dataset.glassDrop != null) this.buildOnLanding(); else this.build();
    } else if (this.piece && radius !== this.given) { this.given = radius; this.piece.set({ radius }); }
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

  private build() {
    if (this.gone || !kit) return;
    this.given = this.radius;
    this.piece = kit.glass(this.el, { ...this.role.options, radius: this.radius });
    if (this.role.classes.includes('lg-sheet')) remember({ w: this.el.offsetWidth, h: this.el.offsetHeight, options: { ...this.role.options, radius: this.radius } });
  }

  /**
   * Drawing a window's lens takes the page 30 to 100 ms, so none of it happens while the window opens: it flies as
   * frost and its glass forms, by bending, once it has landed. A size seen before is drawn already.
   */
  private buildOnLanding() {
    if (this.waiting) return;
    this.waiting = true;
    const look = () => {
      if (this.gone) return;
      if (this.el.dataset.glassDrop != null) { requestAnimationFrame(look); return; }
      this.build();
      this.piece?.appear();
    };
    requestAnimationFrame(look);
  }

  dispose() {
    this.gone = true;
    this.names?.disconnect();
    this.piece?.destroy();
    this.el.classList.remove('lg', ...this.role.classes);
    if (this.position) this.el.style.position = '';
    delete this.el.dataset.lgOn; delete this.el.dataset.on;
  }
}
