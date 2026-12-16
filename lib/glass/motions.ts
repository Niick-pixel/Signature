/**
 * The Motion Lab's animations (Glass Lab → Motion): how a big window, a small window, a drop-down menu and a
 * notification can arrive and leave. Pure: each animation says where the panel is at time t (seconds, already
 * scaled by the speed), relative to where it rests. lib/glass/motionPlayer draws them on the compositor with
 * transforms and opacity only — never on the panel's own opacity, filter or clip, which would cut its glass
 * off from what it bends (the backdrop root). The glass fades through its own layers instead (::before, ::after).
 *
 * Nothing here is used by the app yet: the presets chosen in the lab are what the app will be built from.
 */
import { spring } from './spring';
import { MENU, OPEN, droplet, poseAt, type Box, type DropMotion } from './drop';

export type MotionKind = 'window' | 'popover' | 'menu' | 'toast';
export const MOTION_KINDS: readonly MotionKind[] = ['window', 'popover', 'menu', 'toast'];
export const KIND_LABEL: Record<MotionKind, string> = { window: 'Big window', popover: 'Small window', menu: 'Drop-down menu', toast: 'Notification' };
export const KIND_EXAMPLE: Record<MotionKind, string> = {
  window: 'New trade, Settings, the day plan',
  popover: 'A card, a confirm, the theme grid',
  menu: 'Filters, Cards, account and grade pickers',
  toast: 'Saved, an update ready, a reminder',
};

export type CloseStyle = 'back' | 'mirror' | 'fade';
export const CLOSE_LABEL: Record<CloseStyle, string> = { back: 'Back into the button', mirror: 'Its own way, reversed', fade: 'Fade where it is' };

export interface MotionParams {
  /** Time scale: 2 is twice as fast. */
  speed: number;
  /** 0 settles without overshoot; 1 wobbles like jelly. */
  bounce: number;
  /** How far it travels, or how small it starts (0..1). */
  distance: number;
  /** A menu's rows, one after another (ms). */
  stagger: number;
  /** How much the contents fade in (0 = there from the first frame). */
  fade: number;
  /** Motion blur on the contents at the start (px). */
  blur: number;
  /** The glass: how hard the rim bends, how wide it is, how frosted, how tinted. */
  refraction: number;
  bezel: number;
  frost: number;
  tint: number;
  close: CloseStyle;
  origin: 'button' | 'center';
}

export type ParamKey = Exclude<keyof MotionParams, 'close' | 'origin'>;
export const PARAM_SPEC: Record<ParamKey, { label: string; min: number; max: number; step: number; fmt: (v: number) => string; group: 'motion' | 'glass' }> = {
  speed: { label: 'Speed', min: 0.25, max: 3, step: 0.05, fmt: (v) => `×${v.toFixed(2)}`, group: 'motion' },
  bounce: { label: 'Bounce', min: 0, max: 1, step: 0.01, fmt: (v) => `${Math.round(v * 100)}%`, group: 'motion' },
  distance: { label: 'Distance', min: 0, max: 1, step: 0.01, fmt: (v) => `${Math.round(v * 100)}%`, group: 'motion' },
  stagger: { label: 'Row stagger', min: 0, max: 80, step: 1, fmt: (v) => `${v} ms`, group: 'motion' },
  fade: { label: 'Contents fade', min: 0, max: 1, step: 0.01, fmt: (v) => `${Math.round(v * 100)}%`, group: 'motion' },
  blur: { label: 'Motion blur', min: 0, max: 16, step: 0.5, fmt: (v) => `${v.toFixed(1)} px`, group: 'motion' },
  refraction: { label: 'Refraction', min: 0, max: 2.5, step: 0.05, fmt: (v) => v.toFixed(2), group: 'glass' },
  bezel: { label: 'Rim width', min: 6, max: 40, step: 1, fmt: (v) => `${v} px`, group: 'glass' },
  frost: { label: 'Frost', min: 0, max: 12, step: 0.5, fmt: (v) => `${v.toFixed(1)} px`, group: 'glass' },
  tint: { label: 'Tint', min: 0, max: 90, step: 1, fmt: (v) => `${v}%`, group: 'glass' },
};

export const BASE_PARAMS: MotionParams = {
  speed: 1, bounce: 0.35, distance: 0.5, stagger: 22, fade: 1, blur: 0,
  refraction: 1.4, bezel: 24, frost: 3.5, tint: 40, close: 'back', origin: 'button',
};

/** One moment: the panel relative to its resting box, its glass (0..1), its contents. */
export interface Frame {
  x: number; y: number; sx: number; sy: number;
  /** Corner radius on screen; null keeps the panel's own. */
  radius: number | null;
  /** Tilt toward the eye (deg). */
  rotX: number;
  glass: number; content: number; blur: number;
  /** A circle revealing the contents, in the panel's own coordinates. */
  clip: { x: number; y: number; r: number } | null;
  /** A menu's rows, when the animation moves them one by one. */
  rows: RowFrame[] | null;
  /** Rows drawn at their own height while the panel is squashed (unroll, pour). */
  rowsUnsquash: boolean;
}
export interface RowFrame { x: number; y: number; opacity: number; scale: number; rot: number }

export interface Ctx {
  /** Seconds since it started, already multiplied by the speed. */
  t: number;
  from: Box; to: Box; m: MotionParams;
  /** The animation's spring, started `delay` seconds late, stiffer by kMul, with its own damping if given. */
  at: (delay?: number, kMul?: number, z?: number) => number;
  /** Damping from the bounce. */
  z: number;
  /** Where the origin is, from the panel's centre. */
  dx: number; dy: number;
  rows: number;
  /** Closing the "mirror" way: every spring reads p, running from 1 to 0. */
  closing: boolean;
}

export interface MotionDef {
  id: string;
  kind: MotionKind;
  name: string;
  blurb: string;
  /** The spring's stiffness (angular frequency). */
  stiffness: number;
  /** The sliders this one reads, beyond speed and bounce. */
  uses: ParamKey[];
  defaults?: Partial<MotionParams>;
  open: (c: Ctx) => Frame;
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const smooth = (a: number, b: number, v: number) => { const u = clamp((v - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); };
const rest = (): Frame => ({ x: 0, y: 0, sx: 1, sy: 1, radius: null, rotX: 0, glass: 1, content: 1, blur: 0, clip: null, rows: null, rowsUnsquash: false });
/** The contents as the fade slider wants them. */
const shown = (c: Ctx, v: number) => 1 - c.m.fade * (1 - clamp(v, 0, 1));
/** A quick rise over `over` seconds, `delay` late. In mirror closing it reads the shared p. */
const rise = (c: Ctx, over: number, delay = 0) => (c.closing ? c.at() : smooth(0, 1, (c.t - delay) / over));
const blurOf = (c: Ctx, p: number) => c.m.blur * (1 - clamp(p, 0, 1));

/** Damping ratio from the bounce slider: 0 → critically damped, 1 → a jelly. */
export const dampingOf = (bounce: number) => clamp(1 - bounce * 0.85, 0.12, 0.999);

/** The drop of lib/drop, as a frame (the app's own New trade flight, with this lab's bounce). */
function dropFrame(c: Ctx, base: DropMotion): Frame {
  if (c.closing) return backFrame(c, c.at());
  // The drop's travel and growth share the bounce, kept above a jelly that would never settle in time.
  const motion: DropMotion = { ...base, damping: Math.max(0.38, c.z), travelDamping: Math.min(0.98, Math.max(0.38, c.z) + 0.18) };
  const src = c.m.origin === 'button' ? droplet(c.from) : { x: c.to.x, y: c.to.y, hw: 22, hh: 22, r: 22 };
  const pose = poseAt(src, c.to, c.t, motion, true);
  return { ...rest(), x: pose.x - c.to.x, y: pose.y - c.to.y, sx: pose.w / (2 * c.to.hw), sy: pose.h / (2 * c.to.hh), radius: pose.r, content: shown(c, pose.content), blur: blurOf(c, pose.content) };
}

/** Shrinking back into the origin as p runs from 1 to 0 (the "back" close, and a drop's mirror). */
export function backFrame(c: Ctx, p: number): Frame {
  const k = clamp(p, 0, 1.2);
  const small = clamp(Math.min(c.from.hw / c.to.hw, c.from.hh / c.to.hh) * 0.62, 0.03, 1);
  const s = lerp(small, 1, k);
  return {
    ...rest(), x: c.dx * (1 - k), y: c.dy * (1 - k), sx: s, sy: s,
    radius: lerp(Math.min(c.from.hw, c.from.hh), c.to.r, clamp(k, 0, 1)),
    glass: smooth(0, 0.22, k), content: smooth(0.55, 1, k),
  };
}

/** Fading where it is as p runs from 1 to 0. */
export function fadeFrame(p: number): Frame {
  const k = clamp(p, 0, 1);
  return { ...rest(), y: 6 * (1 - k), sx: 1 - 0.035 * (1 - k), sy: 1 - 0.035 * (1 - k), glass: k, content: smooth(0.3, 1, k) };
}

/** A row that falls into place `i` rows late. */
const rowIn = (c: Ctx, i: number, f: (r: number) => Partial<RowFrame>): RowFrame => {
  const r = c.at((i * c.m.stagger) / 1000);
  return { x: 0, y: 0, opacity: clamp(r * 1.35, 0, 1), scale: 1, rot: 0, ...f(r) };
};
const rowsOf = (c: Ctx, f: (r: number, i: number) => Partial<RowFrame>): RowFrame[] => Array.from({ length: c.rows }, (_, i) => rowIn(c, i, (r) => f(r, i)));

/* ───────────────────────── big windows ───────────────────────── */

const WINDOW: MotionDef[] = [
  {
    id: 'window-drop', kind: 'window', name: 'Liquid drop', stiffness: 8.16, uses: ['fade', 'blur'],
    blurb: 'Buds out of the button, travels small, swells into the window with one soft overshoot. What New trade does today.',
    open: (c) => dropFrame(c, OPEN),
  },
  {
    id: 'window-morph', kind: 'window', name: 'Jelly morph', stiffness: 9, uses: ['fade', 'blur'],
    blurb: 'The button itself stretches into the window: the width leads, the height follows a beat later, the corner relaxes.',
    open: (c) => {
      const px = c.at(0), py = c.at(0.06, 0.9);
      const src = c.m.origin === 'button' ? c.from : { ...c.to, hw: 40, hh: 18, r: 18 };
      const g = clamp(Math.min(px, py), 0, 1);
      return {
        ...rest(), sx: lerp(src.hw / c.to.hw, 1, px), sy: lerp(src.hh / c.to.hh, 1, py), x: c.dx * (1 - px), y: c.dy * (1 - py),
        radius: lerp(src.r, c.to.r, g), content: shown(c, smooth(0.45, 1, g)), blur: blurOf(c, g),
      };
    },
  },
  {
    id: 'window-bloom', kind: 'window', name: 'Bloom', stiffness: 11, uses: ['distance', 'fade', 'blur'],
    blurb: 'Fades up from a little smaller, leaning out of the button, and springs to size.',
    open: (c) => {
      const p = c.at();
      const s = 1 - 0.18 * c.m.distance * (1 - p);
      return { ...rest(), sx: s, sy: s, x: c.dx * 0.12 * c.m.distance * (1 - p), y: c.dy * 0.12 * c.m.distance * (1 - p), glass: rise(c, 0.18), content: shown(c, rise(c, 0.22, 0.05)), blur: blurOf(c, p) };
    },
  },
  {
    id: 'window-rise', kind: 'window', name: 'Rise', stiffness: 10, uses: ['distance', 'fade', 'blur'],
    blurb: 'Comes up from below, as a sheet does, and settles in place.',
    defaults: { bounce: 0.2 },
    open: (c) => {
      const p = c.at();
      const s = 1 - 0.035 * (1 - p);
      return { ...rest(), y: 80 * c.m.distance * (1 - p), sx: s, sy: s, glass: rise(c, 0.2), content: shown(c, rise(c, 0.25, 0.04)), blur: blurOf(c, p) };
    },
  },
  {
    id: 'window-focus', kind: 'window', name: 'Lens focus', stiffness: 12, uses: ['distance', 'fade', 'blur'],
    blurb: 'Starts a touch too big and out of focus, then pulls sharp — a lens finding its distance.',
    defaults: { blur: 10, bounce: 0.15 },
    open: (c) => {
      const p = c.at();
      const s = 1 + 0.09 * c.m.distance * (1 - p);
      return { ...rest(), sx: s, sy: s, glass: rise(c, 0.16), content: shown(c, rise(c, 0.22)), blur: blurOf(c, p) };
    },
  },
  {
    id: 'window-iris', kind: 'window', name: 'Iris', stiffness: 9, uses: ['fade'],
    blurb: 'The glass comes up in place and the contents open out of the button in a circle.',
    defaults: { bounce: 0.1, fade: 0.4 },
    open: (c) => {
      const p = c.at();
      const diag = Math.hypot(2 * c.to.hw, 2 * c.to.hh);
      const ox = clamp(c.dx + c.to.hw, 0, 2 * c.to.hw), oy = clamp(c.dy + c.to.hh, 0, 2 * c.to.hh);
      const s = 1 - 0.04 * (1 - p);
      return { ...rest(), sx: s, sy: s, glass: rise(c, 0.14), content: shown(c, rise(c, 0.2)), clip: { x: ox, y: oy, r: Math.max(0, p) * diag * 1.05 } };
    },
  },
  {
    id: 'window-tilt', kind: 'window', name: 'Tilt in', stiffness: 9.5, uses: ['distance', 'fade', 'blur'],
    blurb: 'Leans back and swings upright toward you, like a card stood up on the desk.',
    defaults: { bounce: 0.25 },
    open: (c) => {
      const p = c.at();
      return { ...rest(), rotX: 18 * c.m.distance * (1 - p), y: 34 * c.m.distance * (1 - p), glass: rise(c, 0.2), content: shown(c, rise(c, 0.26, 0.04)), blur: blurOf(c, p) };
    },
  },
];

/* ───────────────────────── small windows ───────────────────────── */

const POPOVER: MotionDef[] = [
  {
    id: 'popover-bubble', kind: 'popover', name: 'Bubble pop', stiffness: 24, uses: ['fade', 'blur'],
    blurb: 'The quick drop: a bubble pops out of the button right where you pressed. What the menus do today.',
    open: (c) => dropFrame(c, MENU),
  },
  {
    id: 'popover-zoom', kind: 'popover', name: 'Spring zoom', stiffness: 18, uses: ['distance', 'fade', 'blur'],
    blurb: 'Grows out of the button\'s own point, as if hinged on it, with a springy finish.',
    open: (c) => {
      const p = c.at();
      const s0 = 1 - 0.75 * c.m.distance, s = s0 + (1 - s0) * p;
      return { ...rest(), sx: s, sy: s, x: c.dx * (1 - s), y: c.dy * (1 - s), glass: rise(c, 0.1), content: shown(c, rise(c, 0.14, 0.03)), blur: blurOf(c, p) };
    },
  },
  {
    id: 'popover-slide', kind: 'popover', name: 'Slide', stiffness: 20, uses: ['distance', 'fade', 'blur'],
    blurb: 'Slides off the button\'s side a short way and fades up. Calm and quick.',
    defaults: { bounce: 0.15 },
    open: (c) => {
      const p = c.at();
      const ax = Math.abs(c.dx) > Math.abs(c.dy);
      const d = 22 * c.m.distance * (1 - p);
      return { ...rest(), x: ax ? Math.sign(c.dx) * d : 0, y: ax ? 0 : (Math.sign(c.dy) || 1) * d, glass: rise(c, 0.12), content: shown(c, rise(c, 0.16, 0.02)), blur: blurOf(c, p) };
    },
  },
  {
    id: 'popover-squash', kind: 'popover', name: 'Squash', stiffness: 17, uses: ['distance', 'fade'],
    blurb: 'Lands flat and wide, then stands up — the height catching up with the width.',
    defaults: { bounce: 0.5 },
    open: (c) => {
      const px = c.at(0), py = c.at(0.045, 0.85);
      const sy = lerp(0.2, 1, py), sx = 1 + 0.28 * c.m.distance * (1 - px) * (1 - clamp(py, 0, 1));
      const side = c.dy > 0 ? 1 : -1;
      return { ...rest(), sx, sy, y: side * c.to.hh * (1 - sy), glass: rise(c, 0.08), content: shown(c, smooth(0.55, 1, py)) };
    },
  },
  {
    id: 'popover-iris', kind: 'popover', name: 'Iris', stiffness: 18, uses: ['fade'],
    blurb: 'Glass in place; the contents open out of the button in a circle.',
    defaults: { bounce: 0.1, fade: 0.3 },
    open: (c) => {
      const p = c.at();
      const diag = Math.hypot(2 * c.to.hw, 2 * c.to.hh);
      const ox = clamp(c.dx + c.to.hw, 0, 2 * c.to.hw), oy = clamp(c.dy + c.to.hh, 0, 2 * c.to.hh);
      return { ...rest(), glass: rise(c, 0.1), content: shown(c, rise(c, 0.14)), clip: { x: ox, y: oy, r: Math.max(0, p) * diag * 1.05 } };
    },
  },
  {
    id: 'popover-flip', kind: 'popover', name: 'Flip down', stiffness: 15, uses: ['distance', 'fade', 'blur'],
    blurb: 'Swings down toward you from its top edge, like a page turned over.',
    defaults: { bounce: 0.3 },
    open: (c) => {
      const p = c.at();
      const a = -70 * c.m.distance * (1 - p);
      return { ...rest(), rotX: a, y: -c.to.hh * (1 - Math.cos((a * Math.PI) / 180)), glass: rise(c, 0.14), content: shown(c, rise(c, 0.18, 0.05)), blur: blurOf(c, p) };
    },
  },
];

/* ───────────────────────── drop-down menus ───────────────────────── */

const MENUS: MotionDef[] = [
  {
    id: 'menu-drop', kind: 'menu', name: 'Liquid drop', stiffness: 24, uses: ['fade', 'blur'],
    blurb: 'The bubble out of the button, the same as the small window. What Filters and Cards do today.',
    open: (c) => dropFrame(c, MENU),
  },
  {
    id: 'menu-unroll', kind: 'menu', name: 'Unroll', stiffness: 18, uses: ['stagger'],
    blurb: 'Rolls down from the button like a blind; each row arrives as the glass passes it.',
    defaults: { bounce: 0.2 },
    open: (c) => {
      const py = c.at();
      const sy = clamp(lerp(0.06, 1, py), 0.04, 1.2);
      return {
        ...rest(), sy, y: -c.to.hh * (1 - sy), rowsUnsquash: true,
        rows: rowsOf(c, (_r, i) => ({ opacity: smooth((i + 0.3) / (c.rows + 0.6), (i + 0.9) / (c.rows + 0.6), sy), y: -4 * (1 - clamp(sy, 0, 1)) })),
      };
    },
  },
  {
    id: 'menu-cascade', kind: 'menu', name: 'Cascade', stiffness: 22, uses: ['distance', 'stagger'],
    blurb: 'The glass appears, and the rows drop in one after another.',
    defaults: { stagger: 28 },
    open: (c) => {
      const p = c.at();
      const s = 1 - 0.06 * (1 - p);
      return { ...rest(), sx: s, sy: s, y: -6 * (1 - p), glass: rise(c, 0.1), rows: rowsOf(c, (r) => ({ y: -12 * c.m.distance * (1 - r) })) };
    },
  },
  {
    id: 'menu-pour', kind: 'menu', name: 'Pour', stiffness: 13, uses: ['stagger'],
    blurb: 'Poured from the button: it runs down, overshoots and sloshes, narrowing as it stretches (the volume stays).',
    defaults: { bounce: 0.6 },
    open: (c) => {
      const py = c.at();
      const sy = Math.max(0.03, py);
      const sx = clamp(1 - 0.45 * (sy - 1), 0.85, 1.12);
      return {
        ...rest(), sx, sy, y: -c.to.hh * (1 - sy), rowsUnsquash: true,
        rows: rowsOf(c, (_r, i) => ({ opacity: smooth((i + 0.5) / (c.rows + 0.8), (i + 1.1) / (c.rows + 0.8), sy) })),
      };
    },
  },
  {
    id: 'menu-ink', kind: 'menu', name: 'Ink', stiffness: 16, uses: ['fade'],
    blurb: 'Spreads out of the button like ink in water: the glass, then the rows inside the circle.',
    defaults: { bounce: 0.05 },
    open: (c) => {
      const p = c.at();
      const diag = Math.hypot(2 * c.to.hw, 2 * c.to.hh);
      const ox = clamp(c.dx + c.to.hw, 0, 2 * c.to.hw), oy = clamp(c.dy + c.to.hh, 0, 2 * c.to.hh);
      const s = 1 - 0.03 * (1 - p);
      return { ...rest(), sx: s, sy: s, glass: rise(c, 0.09), content: shown(c, rise(c, 0.12)), clip: { x: ox, y: oy, r: Math.max(0, p) * diag * 1.05 } };
    },
  },
  {
    id: 'menu-fan', kind: 'menu', name: 'Fan', stiffness: 20, uses: ['distance', 'stagger'],
    blurb: 'Rows swing in from the side, slightly turned, and straighten as they land — a hand of cards.',
    defaults: { stagger: 30, bounce: 0.4 },
    open: (c) => {
      const p = c.at();
      const s = 1 - 0.05 * (1 - p);
      return { ...rest(), sx: s, sy: s, glass: rise(c, 0.1), rows: rowsOf(c, (r) => ({ x: -26 * c.m.distance * (1 - r), rot: -7 * c.m.distance * (1 - r) })) };
    },
  },
];

/* ───────────────────────── notifications ───────────────────────── */

const TOASTS: MotionDef[] = [
  {
    id: 'toast-island', kind: 'toast', name: 'Island', stiffness: 14, uses: ['distance', 'fade'],
    blurb: 'A small pill at the top edge stretches wide, then tall, and the message comes up inside it.',
    defaults: { bounce: 0.45 },
    open: (c) => {
      const px = c.at(0), py = c.at(0.09, 0.9);
      const sx = lerp(0.18, 1, px), sy = lerp(0.42, 1, py);
      const h = 2 * c.to.hh * sy;
      return { ...rest(), sx, sy, y: -c.to.hh * 0.7 * c.m.distance * (1 - clamp(py, 0, 1)), radius: lerp(h / 2, c.to.r, smooth(0.2, 1, py)), content: shown(c, smooth(0.6, 1, Math.min(px, py))) };
    },
  },
  {
    id: 'toast-slide', kind: 'toast', name: 'Slide in', stiffness: 13, uses: ['distance', 'fade', 'blur'],
    blurb: 'Comes in from the right edge and settles with a small give.',
    defaults: { bounce: 0.25 },
    open: (c) => {
      const p = c.at();
      return { ...rest(), x: (2 * c.to.hw + 32) * c.m.distance * (1 - p), content: shown(c, rise(c, 0.2, 0.06)), blur: blurOf(c, p) };
    },
  },
  {
    id: 'toast-gravity', kind: 'toast', name: 'Gravity', stiffness: 14, uses: ['distance', 'fade'],
    blurb: 'Dropped from above the window: it falls into place and bounces once or twice.',
    defaults: { bounce: 0.6 },
    open: (c) => {
      const p = c.at();
      return { ...rest(), y: -(c.to.y + c.to.hh + 24) * c.m.distance * (1 - p), content: shown(c, rise(c, 0.2, 0.1)) };
    },
  },
  {
    id: 'toast-bubble', kind: 'toast', name: 'Corner bubble', stiffness: 16, uses: ['fade'],
    blurb: 'Swells out of the corner it lives in, overshoots a hair, and sits.',
    defaults: { bounce: 0.4 },
    open: (c) => {
      const p = c.at();
      const s = clamp(p, 0.02, 1.2);
      return { ...rest(), sx: s, sy: s, x: c.to.hw * (1 - s), y: -c.to.hh * (1 - s), content: shown(c, smooth(0.6, 1, p)) };
    },
  },
  {
    id: 'toast-lift', kind: 'toast', name: 'Lift', stiffness: 12, uses: ['distance', 'fade', 'blur'],
    blurb: 'Fades up from a little lower. The quietest of them.',
    defaults: { bounce: 0.1 },
    open: (c) => {
      const p = c.at();
      return { ...rest(), y: 24 * c.m.distance * (1 - p), glass: rise(c, 0.18), content: shown(c, rise(c, 0.24, 0.04)), blur: blurOf(c, p) };
    },
  },
  {
    id: 'toast-stretch', kind: 'toast', name: 'Stretch', stiffness: 15, uses: ['fade'],
    blurb: 'Stretches out sideways from the right edge, then the words fade in.',
    defaults: { bounce: 0.3 },
    open: (c) => {
      const p = c.at();
      const sx = clamp(lerp(0.14, 1, p), 0.05, 1.2);
      return { ...rest(), sx, x: c.to.hw * (1 - sx), glass: rise(c, 0.08), content: shown(c, smooth(0.7, 1, p)) };
    },
  },
];

export const MOTIONS: readonly MotionDef[] = [...WINDOW, ...POPOVER, ...MENUS, ...TOASTS];
export const motionsOf = (kind: MotionKind) => MOTIONS.filter((d) => d.kind === kind);
export const motionById = (id: string) => MOTIONS.find((d) => d.id === id) ?? null;
/** The animation each kind has in the app today (the starting point). */
export const CURRENT_IN_APP: Record<MotionKind, string> = { window: 'window-drop', popover: 'popover-bubble', menu: 'menu-drop', toast: 'toast-lift' };

/** A def's starting parameters. */
export const paramsFor = (d: MotionDef): MotionParams => ({ ...BASE_PARAMS, ...(d.kind === 'toast' ? { close: 'fade' as const } : {}), ...d.defaults });

/** The context at time t (scaled), for an opening, or a mirror-closing at progress p. */
export function ctxAt(d: MotionDef, m: MotionParams, from: Box, to: Box, rows: number, t: number, closingP: number | null = null): Ctx {
  const z = dampingOf(m.bounce);
  const origin = m.origin === 'button' || d.kind === 'toast';
  const at = closingP != null ? () => closingP : (delay = 0, kMul = 1, zz?: number) => spring(t - delay, d.stiffness * kMul, zz ?? z);
  return { t, from, to, m, at, z, dx: origin ? from.x - to.x : 0, dy: origin ? from.y - to.y : 0, rows, closing: closingP != null };
}

/** The frame of an opening at scaled time t. */
export const openFrame = (d: MotionDef, m: MotionParams, from: Box, to: Box, rows: number, t: number): Frame => d.open(ctxAt(d, m, from, to, rows, t));

/** The frame of a closing at progress p (1 = open, 0 = gone). */
export function closeFrame(d: MotionDef, m: MotionParams, from: Box, to: Box, rows: number, p: number): Frame {
  const c = ctxAt(d, m, from, to, rows, 0, p);
  if (m.close === 'fade') return fadeFrame(p);
  if (m.close === 'back') return backFrame(c, p);
  const f = d.open(c);
  // Mirrored, the glass and contents leave with the shape (a rise() reads p too).
  return { ...f, glass: Math.min(f.glass, smooth(0, 0.3, p)), content: Math.min(f.content, smooth(0.4, 1, p)) };
}

/** How the close progress runs: quick and critically damped, never bouncing back out. */
export const CLOSE_STIFFNESS = 16;
export const closeProgress = (t: number) => 1 - spring(t, CLOSE_STIFFNESS, 0.999);

const LONGEST = 3.2;
/** Whether a frame is at rest (within a hair of where it stays). */
export function atRest(f: Frame, eps = 0.003): boolean {
  if (Math.abs(f.x) > 0.6 || Math.abs(f.y) > 0.6 || Math.abs(f.sx - 1) > eps || Math.abs(f.sy - 1) > eps || Math.abs(f.rotX) > 0.15) return false;
  if (f.glass < 0.995 || f.content < 0.995 || f.blur > 0.1) return false;
  if (f.rows) for (const r of f.rows) if (Math.abs(r.x) > 0.6 || Math.abs(r.y) > 0.6 || r.opacity < 0.995 || Math.abs(r.rot) > 0.15) return false;
  return true;
}

/**
 * How long an opening takes, in scaled seconds: `open` when it first looks open (full size, contents up),
 * `rest` when every part has stopped moving (stays at rest for 80 ms).
 */
export function openTiming(d: MotionDef, m: MotionParams, from: Box, to: Box, rows: number): { open: number; rest: number } {
  let open: number | null = null, still = 0;
  for (let t = 0; t < LONGEST; t += 1 / 120) {
    const f = openFrame(d, m, from, to, rows, t);
    if (open == null && f.sx >= 0.98 && f.sy >= 0.98 && f.content >= 0.95 && f.glass >= 0.95 && (!f.rows || f.rows.every((r) => r.opacity >= 0.95))) open = t;
    if (atRest(f)) { still += 1 / 120; if (still >= 0.08) return { open: open ?? t, rest: t - 0.08 }; } else still = 0;
  }
  return { open: open ?? LONGEST, rest: LONGEST };
}
/** A closing's length, scaled: until it is gone. */
export function closeSeconds(): number {
  for (let t = 0; t < LONGEST; t += 1 / 120) if (closeProgress(t) < 0.004) return t;
  return LONGEST;
}

/* ───────────────────────── presets ───────────────────────── */

export interface MotionChoice { motion: string; params: MotionParams }
export interface SavedPreset extends MotionChoice { name: string; kind: MotionKind; savedAt: string }
export interface MotionLabState {
  /** The one chosen for each kind: what the app should be built from. */
  picks: Partial<Record<MotionKind, MotionChoice>>;
  presets: SavedPreset[];
  /** Each animation's sliders, as last left. */
  tuned: Record<string, MotionParams>;
}
export const EXPORT_FORMAT = 'signature-motion-presets';

/** A params object from anything (a paste, storage): every number clamped to its slider, the rest defaulted. */
export function cleanParams(raw: unknown, base: MotionParams = BASE_PARAMS): MotionParams {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const out = { ...base };
  for (const k of Object.keys(PARAM_SPEC) as ParamKey[]) {
    const v = o[k];
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = clamp(v, PARAM_SPEC[k].min, PARAM_SPEC[k].max);
  }
  if (o.close === 'back' || o.close === 'mirror' || o.close === 'fade') out.close = o.close;
  if (o.origin === 'button' || o.origin === 'center') out.origin = o.origin;
  return out;
}
const cleanChoice = (raw: unknown): MotionChoice | null => {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const d = typeof o.motion === 'string' ? motionById(o.motion) : null;
  return d ? { motion: d.id, params: cleanParams(o.params, paramsFor(d)) } : null;
};

/** The lab's state from a paste or from storage; anything unknown is dropped, never trusted. */
export function parseLabState(raw: unknown): MotionLabState {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const picks: MotionLabState['picks'] = {};
  const rp = (o.picks && typeof o.picks === 'object' ? o.picks : {}) as Record<string, unknown>;
  for (const k of MOTION_KINDS) { const c = cleanChoice(rp[k]); if (c && motionById(c.motion)!.kind === k) picks[k] = c; }
  const presets: SavedPreset[] = [];
  for (const p of Array.isArray(o.presets) ? o.presets.slice(0, 200) : []) {
    const c = cleanChoice(p);
    const name = typeof (p as Record<string, unknown>)?.name === 'string' ? String((p as Record<string, unknown>).name).slice(0, 60).trim() : '';
    if (c && name) presets.push({ ...c, name, kind: motionById(c.motion)!.kind, savedAt: typeof (p as Record<string, unknown>).savedAt === 'string' ? String((p as Record<string, unknown>).savedAt) : '' });
  }
  const tuned: Record<string, MotionParams> = {};
  const rt = (o.tuned && typeof o.tuned === 'object' ? o.tuned : {}) as Record<string, unknown>;
  for (const [id, v] of Object.entries(rt)) { const d = motionById(id); if (d) tuned[id] = cleanParams(v, paramsFor(d)); }
  return { picks, presets, tuned };
}

/** What "Copy for Claude" hands over: the picks and the saved presets, readable. */
export function exportLabState(s: MotionLabState): string {
  const name = (id: string) => motionById(id)?.name ?? id;
  return JSON.stringify({
    format: EXPORT_FORMAT, version: 1,
    picks: Object.fromEntries(Object.entries(s.picks).map(([k, c]) => [k, { ...c, name: name(c!.motion) }])),
    presets: s.presets.map((p) => ({ ...p, motionName: name(p.motion) })),
  }, null, 2);
}
