/**
 * The liquid glass engine in the window (docs/liquid-glass.md, Phase 1).
 *
 * A glass element gets two pseudo-elements (globals.css, [data-lg-on]): ::before is the glass — an SVG filter
 * as its backdrop-filter, clipped to the shape by a mask — and ::after the rim light and the shadow. Both
 * reach past the element by a margin, so the rim can see what sits next to it. This file builds what they
 * point at, through CSS variables on the element:
 *
 *   --lg-m       the margin
 *   --lg-filter  url(#…) of a shared SVG filter (one per map + level, reused by every chip of the same size)
 *   --lg-mask    the shape
 *   --lg-spec    the rim light
 *   --lg-shadow  the shadow, outside the shape only
 *
 * Maps are built in a worker (maps.worker.ts) and cached by shape and size; a surface that only moves never
 * rebuilds. A new map is decoded before it is swapped in — a filter pointing at an image that has not loaded
 * reads it as "shift everything", and the whole surface jumps for a frame.
 */
import { boxShape, shapeKey, type Shape } from './sdf';
import { buildMaps, mapKey, marginFor, scaleFor, type MapSpec } from './maps';
import type { GlassTier } from './tier';

export interface GlassParams {
  bezel: number;       // px over which the rim bends
  refraction: number;  // 0..2, how far it bends
  dispersion: number;  // 0..0.25, how far the colours split at the rim
  frost: number;       // px of blur behind the glass
  clearRim?: boolean;  // the frost stops short of the rim, which bends the page sharp (maps.ts, rimShare)
  saturate: number;    // colour lift of what is seen through it
  light?: [number, number];
  shadow?: MapSpec['shadow'];
  q?: number;          // map resolution; chosen by size when omitted
}

/* Clear, not frosted: a control is a lens you see through (Apple's "Regular" glass is clear over plain ground),
   bending the rim strongly enough that text passing under it visibly warps. */
export const DEFAULT_PARAMS: GlassParams = { bezel: 14, refraction: 1.7, dispersion: 0.035, frost: 0, saturate: 1.5 };

/**
 * A pane given as depth (feDisplacementMap's scale, px: the rim moves what is behind it by half of it), bezel and
 * blur, as data-liquid takes it ("bezel,refraction,frost,clear rim").
 */
export const pane = (depth: number, bezel: number, blur: number) => `${bezel},${((2 * depth) / bezel).toFixed(3)},${blur},1`;
/** The bar's capsules, a page's toolbar and its single controls. */
export const BAR_PANE = pane(14, 16, 6);
/** The Settings window: a thick frame of glass round a solid panel. */
export const SETTINGS_PANE = pane(34, 38, 14);

interface Built { W: number; H: number; displacement: string; mask: string; specular: string; shadow: string }

/** Build counters, for the Glass Lab's meter. */
export const glassStats = { builds: 0, buildMs: 0, cacheHits: 0, worker: 'unknown' as 'unknown' | 'worker' | 'main' };

// ---------------------------------------------------------------- maps: worker, cache, refcount

let worker: Worker | null | undefined;
let nextId = 1;
const waiting = new Map<number, { resolve: (b: Built) => void; reject: (e: unknown) => void; spec: MapSpec }>();

function getWorker(): Worker | null {
  if (worker !== undefined) return worker;
  try {
    // Compiled by scripts/build-glass-worker.mjs (a bundler-made worker URL ships as raw TypeScript).
    worker = new Worker('/glass-maps.worker.js');
    worker.onmessage = (e: MessageEvent) => {
      const d = e.data as { id: number; ok: boolean; W: number; H: number; displacement: Blob; mask: Blob | null; specular: Blob | null; shadow: Blob | null; ms: number; error?: string };
      const w = waiting.get(d.id);
      if (!w) return;
      waiting.delete(d.id);
      if (!d.ok) { w.resolve(buildOnMain(w.spec)); return; }
      glassStats.builds++; glassStats.buildMs += d.ms; glassStats.worker = 'worker';
      const url = (b: Blob | null) => (b ? URL.createObjectURL(b) : '');
      w.resolve({ W: d.W, H: d.H, displacement: url(d.displacement), mask: url(d.mask), specular: url(d.specular), shadow: url(d.shadow) });
    };
    worker.onerror = () => {
      // The worker could not start (or died): finish what it held here, and build here from now on.
      worker?.terminate(); worker = null;
      for (const [id, w] of waiting) { waiting.delete(id); w.resolve(buildOnMain(w.spec)); }
    };
  } catch {
    worker = null;
  }
  return worker;
}

let scratch: HTMLCanvasElement | null = null;
function buildOnMain(spec: MapSpec): Built {
  const t0 = performance.now();
  const m = buildMaps(spec);
  scratch ??= document.createElement('canvas');
  scratch.width = m.W; scratch.height = m.H;
  const g = scratch.getContext('2d')!;
  const url = (buf: Uint8ClampedArray) => { if (!buf.length) return ''; g.putImageData(new ImageData(new Uint8ClampedArray(buf), m.W, m.H), 0, 0); return scratch!.toDataURL('image/png'); };
  const out = { W: m.W, H: m.H, displacement: url(m.displacement), mask: url(m.mask), specular: url(m.specular), shadow: url(m.shadow) };
  glassStats.builds++; glassStats.buildMs += performance.now() - t0; glassStats.worker = 'main';
  return out;
}

function request(spec: MapSpec): Promise<Built> {
  const w = getWorker();
  if (!w) return Promise.resolve(buildOnMain(spec));
  return new Promise((resolve, reject) => {
    const id = nextId++;
    waiting.set(id, { resolve, reject, spec });
    w.postMessage({ id, spec });
  });
}

interface Entry { built: Promise<Built>; refs: number; idle: number }
const cache = new Map<string, Entry>();
const CACHE_IDLE = 64; // maps nobody uses, kept for a while (a drop springing back reuses its sizes)

function acquire(key: string, spec: MapSpec): Promise<Built> {
  let e = cache.get(key);
  if (e) glassStats.cacheHits++;
  else { e = { built: request(spec), refs: 0, idle: 0 }; cache.set(key, e); }
  e.refs++;
  return e.built;
}

let idleTick = 0;
function release(key: string) {
  const e = cache.get(key);
  if (!e) return;
  e.refs = Math.max(0, e.refs - 1);
  if (e.refs === 0) e.idle = ++idleTick;
  const idle = [...cache.entries()].filter(([, v]) => v.refs === 0).sort((a, b) => a[1].idle - b[1].idle);
  for (const [k, v] of idle.slice(0, Math.max(0, idle.length - CACHE_IDLE))) {
    cache.delete(k);
    void v.built.then((b) => { for (const u of [b.displacement, b.mask, b.specular, b.shadow]) if (u && u.startsWith('blob:')) URL.revokeObjectURL(u); });
    dropFilters(k);
  }
}

// ---------------------------------------------------------------- filters: one per map + level + optics

const SVG = 'http://www.w3.org/2000/svg';
let defs: SVGDefsElement | null = null;
const filters = new Map<string, { id: string; map: string; el: SVGFilterElement }>();
let filterSeq = 0;

function getDefs(): SVGDefsElement {
  if (defs?.isConnected) return defs;
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('width', '0'); svg.setAttribute('height', '0');
  svg.setAttribute('data-liquid-defs', '');
  svg.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none';
  defs = document.createElementNS(SVG, 'defs') as SVGDefsElement;
  svg.appendChild(defs);
  document.body.appendChild(svg);
  return defs;
}

function filterFor(map: string, built: Built, boxW: number, boxH: number, p: GlassParams, tier: GlassTier): string {
  const scale = scaleFor(p.bezel, p.refraction);
  // Colour fringes on big glass only (windows, the Lab's lenses, a tall pane). On a 30 px control the
  // split is under half a pixel — never seen — and it triples the filter's cost (three displacements, three
  // matrices, two composites instead of one displacement), for every button on screen.
  const disp = tier === 'full' && Math.min(boxW, boxH) >= 72 ? p.dispersion : 0;
  const key = `${map}|${tier}|${scale.toFixed(2)}|${disp.toFixed(3)}|${p.frost}|${p.clearRim ? 'r' : ''}|${p.saturate}`;
  const have = filters.get(key);
  if (have?.el.isConnected) return have.id;
  const id = `lg${++filterSeq}`;
  const f = document.createElementNS(SVG, 'filter') as SVGFilterElement;
  f.setAttribute('id', id);
  f.setAttribute('x', '0'); f.setAttribute('y', '0'); f.setAttribute('width', '100%'); f.setAttribute('height', '100%');
  f.setAttribute('color-interpolation-filters', 'sRGB');
  // Pixels, not "100%": percentages here are of the hidden 0×0 <svg>, and a map with no size reads as
  // "shift everything by −scale/2" (docs/liquid-glass.md, lessons).
  const img = `<feImage href="${built.displacement}" x="0" y="0" width="${boxW}" height="${boxH}" preserveAspectRatio="none" result="map"/>`;
  // No frost, no blur pass: the displacement reads the page directly.
  const blur = p.frost > 0 ? `<feGaussianBlur in="SourceGraphic" stdDeviation="${p.frost}" result="src"/>` : '';
  const rim = p.frost > 0 && !!p.clearRim;
  // With a clear rim the lens bends the sharp page, and the frosted body (bent the same) lies over all but the rim.
  const src = p.frost > 0 && !rim ? 'src' : 'SourceGraphic';
  const body = rim ? `<feDisplacementMap in="src" in2="map" scale="${scale}" xChannelSelector="R" yChannelSelector="G" result="soft"/>` +
    '<feColorMatrix in="map" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 -2.008 0 2.008" result="inner"/>' +
    '<feComposite in="soft" in2="inner" operator="in" result="body"/>' : '';
  const over = rim ? '<feComposite in="body" in2="bent" operator="over"/>' : '';
  const lift = `<feColorMatrix type="saturate" values="${p.saturate}"/>`;
  if (disp > 0) {
    const ch = (sel: string, s: number, name: string) =>
      `<feDisplacementMap in="${src}" in2="map" scale="${s}" xChannelSelector="R" yChannelSelector="G" result="d${name}"/>` +
      `<feColorMatrix in="d${name}" type="matrix" values="${sel}" result="${name}"/>`;
    f.innerHTML = blur + img + body +
      ch('1 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0', scale, 'r') +
      ch('0 0 0 0 0 0 1 0 0 0 0 0 0 0 0 0 0 0 1 0', scale * (1 - disp), 'g') +
      ch('0 0 0 0 0 0 0 0 0 0 0 0 1 0 0 0 0 0 1 0', scale * (1 - 2 * disp), 'b') +
      `<feComposite in="r" in2="g" operator="arithmetic" k2="1" k3="1" result="rg"/>` +
      `<feComposite in="rg" in2="b" operator="arithmetic" k2="1" k3="1" result="bent"/>` + over + lift;
  } else {
    f.innerHTML = blur + img + body + `<feDisplacementMap in="${src}" in2="map" scale="${scale}" xChannelSelector="R" yChannelSelector="G" result="bent"/>` + over + lift;
  }
  getDefs().appendChild(f);
  filters.set(key, { id, map, el: f });
  return id;
}

function dropFilters(map: string) {
  for (const [k, v] of filters) if (v.map === map) { v.el.remove(); filters.delete(k); }
}

/** Decoded before use: see the header. */
function decoded(url: string): Promise<void> {
  if (!url) return Promise.resolve();
  const im = new Image();
  im.src = url;
  return im.decode().catch(() => undefined);
}

/**
 * Map pixels per CSS px. Only the displacement is a bitmap now, and the lens profile is smooth (zero at the
 * edge, a gentle bump inside it), so a big pane's map can be coarser than the screen without a visible step:
 * the edge itself is CSS. Small controls stay at device resolution; nothing drops below half.
 */
export function resolutionFor(w: number, h: number): number {
  const area = w * h;
  const dpr = typeof window === 'undefined' ? 1 : Math.min(2, window.devicePixelRatio || 1);
  if (area <= 60_000) return dpr;
  if (area <= 250_000) return Math.max(0.75, dpr * 0.6);
  return 0.5;
}

// ---------------------------------------------------------------- a surface

export class GlassSurface {
  private key: string | null = null;
  private wanted: string | null = null;
  private pending: (() => Promise<void>) | null = null;
  private busy = false;
  private alive = true;
  /** The size of the maps on screen now — a frame or two behind set() while a shape is changing. */
  applied: { w: number; h: number } | null = null;
  /** Called when new maps go on screen: an animated surface sizes itself from these, so the shape is never stretched. */
  onApply?: (w: number, h: number) => void;

  constructor(readonly el: HTMLElement) {}

  /**
   * Shape the glass to a w×h box. Without a shape, a rounded rect of `radius`. Calls while a build is in
   * flight coalesce: only the latest is built, so an animation never queues up work.
   */
  set(w: number, h: number, tier: GlassTier, p: GlassParams = DEFAULT_PARAMS, shape?: Shape, radius = 0): void {
    if (!this.alive || w < 2 || h < 2) return;
    // A rounded rect (every control, every window) is a vector surface: border-radius clips it and CSS draws
    // its rim, so only the displacement is built. A free shape (the Lab's lens and melting drops) keeps its
    // bitmap edge.
    const vector = !shape;
    const s = shape ?? boxShape(w, h, radius);
    const q = p.q ?? resolutionFor(w, h);
    const margin = marginFor(p.bezel, p.refraction, vector);
    const spec: MapSpec = { shape: s, w, h, margin, q, bezel: p.bezel, light: p.light, shadow: p.shadow, vector };
    const map = mapKey(spec, shapeKey(s));
    const want = `${map}|${tier}|${p.refraction}|${p.dispersion}|${p.frost}|${p.clearRim ? 'r' : ''}|${p.saturate}`;
    if (want === this.wanted) return;
    this.wanted = want;
    this.pending = async () => {
      const built = await acquire(map, spec);
      // All four, not just the map: a mask still loading hides the whole surface for that frame, and a
      // shape changing every few frames would flicker in and out (the merging drops did).
      await Promise.all([built.displacement, built.mask, built.specular, built.shadow].map(decoded));
      // A newer shape may already be wanted. These maps still go on screen: they are the latest that
      // exist, and a surface that changes every frame (a drop opening) would otherwise never show at all.
      // The pump builds the newer one next.
      if (!this.alive) { release(map); return; }
      const boxW = w + 2 * margin, boxH = h + 2 * margin;
      const id = filterFor(map, built, boxW, boxH, p, tier);
      const st = this.el.style;
      st.setProperty('--lg-m', `${margin}px`);
      st.setProperty('--lg-filter', `url(#${id})`);
      if (vector) {
        // The edge is the element's own border-radius: give it one if it has none (a Lab scene, a drop).
        if (radius > 0 && !parseFloat(getComputedStyle(this.el).borderTopLeftRadius)) st.borderRadius = `${radius}px`;
        for (const v of ['--lg-mask', '--lg-spec', '--lg-shadow']) st.removeProperty(v);
        delete this.el.dataset.lgShape;
      } else {
        st.setProperty('--lg-mask', `url("${built.mask}")`);
        st.setProperty('--lg-spec', `url("${built.specular}")`);
        st.setProperty('--lg-shadow', `url("${built.shadow}")`);
        this.el.dataset.lgShape = 'free';
      }
      this.el.dataset.lgOn = tier;
      this.applied = { w, h };
      this.onApply?.(w, h);
      const old = this.key;
      this.key = map;
      if (old) release(old);
    };
    void this.pump();
  }

  private async pump() {
    if (this.busy) return;
    this.busy = true;
    try {
      while (this.pending) {
        const job = this.pending;
        this.pending = null;
        await job();
      }
    } finally {
      this.busy = false;
    }
  }

  /** Back to how the element was: no glass, nothing held. */
  dispose(): void {
    this.alive = false;
    this.wanted = null;
    for (const v of ['--lg-m', '--lg-filter', '--lg-mask', '--lg-spec', '--lg-shadow']) this.el.style.removeProperty(v);
    delete this.el.dataset.lgOn;
    delete this.el.dataset.lgShape;
    if (this.key) release(this.key);
    this.key = null;
  }
}

/** Whether this engine can refract at all: an SVG filter as a backdrop filter (Chromium, so the desktop app). */
export function refractionSupported(): boolean {
  if (typeof CSS === 'undefined' || typeof CSS.supports !== 'function') return false;
  return CSS.supports('backdrop-filter', 'url(#a)');
}
