import type { Glass, GlassOptions } from './kit/glass';

/**
 * The glass kit (lib/glass/kit, the author's files) on this app's bars, main button, tab pill and Settings window.
 * LiquidEngine decides when a piece is glass (the setting, the level, the theme) and this puts the kit on it.
 */
type Kit = typeof import('./kit/glass');
let kit: Kit | null = null;
let lit = false;

/** The kit reads the browser as it loads, so it is only ever loaded in one. */
export async function loadKit(): Promise<Kit> {
  kit ??= await import('./kit/glass');
  // Test phase only: the doctor and the stripes, from the console. Goes before release.
  (window as unknown as { glassKit?: Kit }).glassKit = kit;
  return kit;
}
export const kitReady = () => kit != null;

type Role = { options: GlassOptions; classes: string[] };
/** The kit's own numbers for each role; a bar takes its defaults. */
export function kitRole(el: HTMLElement): Role | null {
  if (el.matches('[data-settings-window]')) return { options: { depth: 46, bezel: 38, blur: 18 }, classes: ['lg-sheet'] };
  if (el.matches('[data-new-trade].bar-ctl')) return { options: {}, classes: ['lg-tint'] };
  if (el.matches('[data-tab-capsule] [data-lg-sel]')) return { options: { blur: 0, bezel: 15, depth: 14, zoom: 0.12, fringe: 0.07 }, classes: [] };
  if (el.matches('[data-strip-glass]')) return { options: {}, classes: [] };
  return null;
}

export class KitSurface {
  private piece: Glass | null = null;
  private radius = -1;
  private gone = false;
  constructor(private el: HTMLElement, private role: Role) {}

  /** The kit follows the size itself; the corner is given, because in a window's flight the computed one is the drop's. */
  fit(radius: number, tier: string) {
    if (!kit) return;
    const { el } = this;
    if (!this.piece) {
      if (!lit) { lit = true; kit.light(); }
      el.classList.add(...this.role.classes);
      this.piece = kit.glass(el, { ...this.role.options, radius });
      el.dataset.lgOn = tier;
      // The words on a bar are the theme's, so the glass takes the theme's tone. (adapt() would guess the same one, and
      // leave a scroll listener behind for every toolbar that comes and goes.)
      el.dataset.on = document.documentElement.dataset.mode === 'dark' ? 'dark' : 'light';
      if (el.dataset.glassDrop != null) this.formOnLanding();
    } else if (radius !== this.radius) this.piece.set({ radius });
    this.radius = radius;
  }

  /** A window flies frosted (globals.css) and its glass forms by bending the moment it lands. */
  private formOnLanding() {
    const look = () => {
      if (this.gone) return;
      if (this.el.dataset.glassDrop != null) requestAnimationFrame(look); else this.piece?.appear();
    };
    requestAnimationFrame(look);
  }

  dispose() {
    this.gone = true;
    this.piece?.destroy();
    this.el.classList.remove(...this.role.classes);
    delete this.el.dataset.lgOn; delete this.el.dataset.on;
  }
}
