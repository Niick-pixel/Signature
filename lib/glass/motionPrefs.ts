/**
 * How windows, popovers and menus open and close in the real app (lib/glass/dropPlayer).
 *
 * APP_DEFAULTS is the built-in set (chosen in the Motion Lab and sent in, 3.4.272). A pick made in the lab
 * replaces the default for its kind, live: the next window or menu opened uses it. "Back to the default" in the
 * lab removes the pick. Picks are stored in this browser (localStorage); read fresh on each open, parsed once
 * per change.
 */
import { BASE_PARAMS, closeSeconds, motionById, parseLabState, type MotionChoice, type MotionDef, type MotionKind, type MotionLabState, type MotionParams } from './motions';

export const LAB_STORE = 'signature.motionLab.v1';

let lastRaw: string | null | undefined;
let lastState: MotionLabState = { picks: {}, presets: [], tuned: {} };

function state(): MotionLabState {
  let raw: string | null = null;
  try { raw = localStorage.getItem(LAB_STORE); } catch { /* private window */ }
  if (raw !== lastRaw) {
    lastRaw = raw;
    try { lastState = raw ? parseLabState(JSON.parse(raw)) : { picks: {}, presets: [], tuned: {} }; } catch { lastState = { picks: {}, presets: [], tuned: {} }; }
  }
  return lastState;
}

export interface AppliedMotion { def: MotionDef; params: MotionParams }

const glass = { refraction: 2, bezel: 20, frost: 3 };
const common = { speed: 1.5, distance: 0.5, stagger: 22, fade: 1, ...glass, tint: 30, close: 'mirror' as const, origin: 'button' as const };
/** The app's own motion, per kind. */
export const APP_DEFAULTS: Record<MotionKind, MotionChoice> = {
  window: { motion: 'window-drop', params: { ...common, bounce: 0.45, blur: 7 } },
  popover: { motion: 'popover-bubble', params: { ...common, bounce: 0.35, blur: 0 } },
  menu: { motion: 'menu-drop', params: { ...common, bounce: 0.45, blur: 7 } },
  toast: { motion: 'toast-lift', params: { ...common, bounce: 0.1, blur: 7, tint: 22 } },
};

const applied = (kind: MotionKind, c: MotionChoice | undefined): AppliedMotion | null => {
  const def = c ? motionById(c.motion) : undefined;
  return c && def && def.kind === kind ? { def, params: c.params } : null;
};

/** The lab pick for a kind, if there is one (and the animation it names still exists). */
export function ownPick(kind: MotionKind): AppliedMotion | null {
  if (typeof window === 'undefined') return null;
  return applied(kind, state().picks[kind]);
}

/** What a kind opens with in the app: the lab pick, else the built-in default. */
export function motionPick(kind: MotionKind): AppliedMotion | null {
  if (typeof window === 'undefined') return null;
  return ownPick(kind) ?? applied(kind, APP_DEFAULTS[kind]);
}

/** How long a pick takes to close (ms), at its speed: what a closing panel must stay mounted for. */
export function pickCloseMs(kind: MotionKind): number {
  const p = motionPick(kind);
  return p ? Math.ceil((closeSeconds() / Math.max(0.05, p.params.speed)) * 1000) + 30 : 0;
}

/** The glass a pick asks for, as data-liquid reads it (bezel, refraction, frost). */
export const pickLiquid = (m: MotionParams) => `${m.bezel},${m.refraction},${m.frost}`;

/** The tint, only when it was moved off the lab's starting point (the app's own window tint stays otherwise). */
export const pickTint = (m: MotionParams): string | null =>
  m.tint === BASE_PARAMS.tint ? null : `color-mix(in srgb, var(--glass-fill-strong, var(--glass-fill)) ${m.tint}%, transparent)`;
