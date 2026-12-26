/**
 * The glass of the big windows (New trade, Settings, and what a toolbar's window button opens), drawn once as a picture.
 *
 * A live lens that size is drawn again with every frame while its window is open: a press, a key, the mouse. But what is
 * behind them stands still. So the desktop app takes one picture of the page as the window opens (in memory only,
 * never written or sent), the graphics card bends and frosts it once with the kit's own curve, and from then on only
 * that picture moves. Everything else that is glass stays live, the pills in these windows too: they bend the picture.
 *
 * In flight a small frosted copy of the page is moved against the window, so it stays in line with the page, and the bent
 * rim comes up over it as the window nears its size.
 *
 * With no picture in time (a browser, a slow moment), or once the page behind changes (theme, wallpaper, window size), the
 * window has the live lens instead (lib/glass/kitSurface).
 */
import { madeReady, windowGlass } from './perf';

/** The page as the desktop app hands it over: 4 bytes a pixel, blue first, and an eighth-size copy. */
export interface PagePicture { width: number; height: number; data: Uint8Array; small: { width: number; height: number; data: Uint8Array } }

/** The windows drawn this way whatever opened them. Any other big one is too, when what was pressed asked for a picture. */
export const PICTURED = '[data-sheet], [data-settings-window]';
/** From this width on a window has the big lens (kitSurface, kitRole): a smaller one keeps its own, live. */
const BIG = 460;
/**
 * How long a window that is ready to open waits for its picture (ms), when there is no earlier one to use. Rarely all of
 * it, and then once: a late start is over at once, a live lens is slow for as long as the window is open.
 */
const WAIT = 500;
/** The same, when the last picture taken would do too (ms). */
const BRIEFLY = 60;
/** A picture older than this shows another moment (ms). */
const FRESH = 1500;
/** The kit's numbers for a window (kitSurface, kitRole). */
export const WINDOW_LENS = { depth: 46, bezel: 38, blur: 18 } as const;
/** Under this (px, its shorter side) a shape has a rim in proportion: a button on its way to being a window. */
const SMALL = 240;
const IOR = 1.5, FRINGE = 0.06, SATURATE = 1.4;

const bridge = () => (typeof window === 'undefined' ? undefined : window.signature?.pagePicture);
const wanted = () => !!bridge() && windowGlass() === 'picture' && document.documentElement.dataset.glass === 'liquid'
  && !window.matchMedia('(prefers-reduced-transparency: reduce)').matches && !/lens|blur/.test(document.documentElement.dataset.perfOff ?? '');

let asked: { at: number; key: string; picture: Promise<PagePicture | null> } | null = null;
/** The last picture taken: for an opening whose own does not come in time, if the page still looks the same. */
let last: { key: string; page: PagePicture } | null = null;
let held = 0, under = '';

/** What a picture of the page depends on. Under New trade it is still the page below: `under` is as of the press. */
function pageKey(): string {
  if (location.pathname === '/new' && under) return under;
  const r = document.documentElement;
  return [location.pathname, window.scrollY, window.innerWidth, window.innerHeight, window.devicePixelRatio, ...LOOK.map((a) => r.getAttribute(a))].join('|');
}
const LOOK = ['data-theme', 'data-mode', 'data-wallpaper', 'data-glass', 'data-text-scale', 'style'];

/**
 * Takes the page's picture now: on the press that will open a window, or `ahead` of it, as the pointer reaches the
 * button, so it is there by the time the window is.
 */
export function askPicture(ahead = false): Promise<PagePicture | null> | null {
  if (!wanted()) return null;
  const key = under = pageKey();
  if (!ahead) {
    // The wallpaper stands still from here until the window holds it, so the picture and the page beside it agree.
    document.documentElement.dataset.holding = '';
    clearTimeout(held);
    held = window.setTimeout(() => { delete document.documentElement.dataset.holding; }, FRESH);
  }
  if (asked && asked.key === key && performance.now() - asked.at < FRESH) return asked.picture;
  // With another window still up, the picture would show that one: the last one taken has to do.
  if (document.querySelector('[data-scrim], [data-sheet]')) return null;
  return take(key);
}
function take(key: string): Promise<PagePicture | null> {
  const picture = bridge()!().then((page) => { if (page) last = { key, page }; return page; }, () => null);
  asked = { at: performance.now(), key, picture };
  return picture;
}

const VERTEX = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
/* The kit's bend (lib/glass/kit/glass.js, bendMap), worked out per pixel instead of read from a map. */
const FRAGMENT = `precision highp float;
uniform sampler2D sharp,soft;uniform vec2 wh,view,px,at;uniform vec4 wash,skin;uniform float rad;
float edge(vec2 p){vec2 q=abs(p-wh/2.)-wh/2.+rad;return length(max(q,0.))+min(max(q.x,q.y),0.)-rad;}
float ht(float u){return pow(1.-pow(1.-u,4.),.25);}
vec2 on(vec2 p){return (at+p)/view;}
vec3 near(vec2 p){return .25*(texture2D(sharp,on(p+vec2(-.4,-.4))).bgr+texture2D(sharp,on(p+vec2(.4,-.4))).bgr+texture2D(sharp,on(p+vec2(-.4,.4))).bgr+texture2D(sharp,on(p+vec2(.4,.4))).bgr);}
void main(){
vec2 p=vec2(gl_FragCoord.x,px.y-gl_FragCoord.y)*wh/px;float d=-edge(p),k=min(1.,min(wh.x,wh.y)/${SMALL}.);vec3 c=texture2D(soft,on(p)).rgb;
if(d<${WINDOW_LENS.bezel}.*k){
float u=max(.004,d/(${WINDOW_LENS.bezel}.*k)),t=clamp((u-.5)/.5,0.,1.),rim=1.-t*t*(3.-2.*t);
float s=(ht(min(1.,u+.004))-ht(u-.004))/.008*(${WINDOW_LENS.depth}./${WINDOW_LENS.bezel}.),a=atan(s),b=asin(sin(a)/${IOR}),push=(ht(u)+.35)*${WINDOW_LENS.depth}.*k*tan(a-b);
vec2 n=vec2(edge(p+vec2(1.,0.))-edge(p-vec2(1.,0.)),edge(p+vec2(0.,1.))-edge(p-vec2(0.,1.)));n/=max(length(n),1e-4);
c=mix(c,vec3(near(p-n*push*${1 - FRINGE}).r,near(p-n*push).g,near(p-n*push*${1 + FRINGE}).b),rim);}
c=mix(c,wash.rgb,wash.a);
float l=dot(c,vec3(.213,.715,.072));gl_FragColor=vec4(mix(clamp(mix(vec3(l),c,${SATURATE}),0.,1.),skin.rgb,skin.a),1.);}`;

export type Wash = [number, number, number, number];

/** One WebGL canvas and what it needs. Kept between openings: building it is the slow part. */
class Painter {
  readonly canvas = document.createElement('canvas');
  private gl: WebGLRenderingContext;
  private at: Record<string, WebGLUniformLocation | null> = {};
  private textures: WebGLTexture[] = [];
  lost = false;
  constructor() {
    const gl = this.canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false });
    if (!gl) throw new Error('no WebGL');
    this.gl = gl;
    this.canvas.addEventListener('webglcontextlost', () => { this.lost = true; });
    const program = gl.createProgram()!;
    for (const [kind, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
      const s = gl.createShader(kind)!;
      gl.shaderSource(s, source); gl.compileShader(s); gl.attachShader(program, s);
    }
    gl.bindAttribLocation(program, 0, 'p');
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) || 'the window glass did not compile');
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    for (const n of ['sharp', 'soft', 'wh', 'view', 'px', 'at', 'wash', 'skin', 'rad']) this.at[n] = gl.getUniformLocation(program, n);
    gl.uniform1i(this.at.sharp, 0); gl.uniform1i(this.at.soft, 1);
  }
  private texture(unit: number) {
    const { gl } = this;
    const t = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
    for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    this.textures.push(t);
  }
  /** Takes the page. False when it is bigger than this card holds. */
  load(page: PagePicture, soft: HTMLCanvasElement): boolean {
    const { gl } = this;
    this.empty();
    if (Math.max(page.width, page.height) > gl.getParameter(gl.MAX_TEXTURE_SIZE)) return false;
    this.texture(0);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, page.width, page.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, page.data);
    this.texture(1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, soft);
    return gl.getError() === gl.NO_ERROR;
  }
  /** `size` is the canvas's own, when the window is drawn at another one on its way (it is then scaled to it). */
  draw(w: number, h: number, left: number, top: number, view: { w: number; h: number }, radius: number, wash: Wash, size = { w, h }, skin: Wash = [0, 0, 0, 0]) {
    const { gl, canvas, at } = this;
    const dpr = window.devicePixelRatio || 1;
    const pw = Math.round(size.w * dpr), ph = Math.round(size.h * dpr);
    if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph; }
    gl.viewport(0, 0, pw, ph);
    gl.uniform2f(at.wh, w, h); gl.uniform2f(at.px, pw, ph); gl.uniform2f(at.view, view.w, view.h); gl.uniform2f(at.at, left, top);
    gl.uniform4f(at.wash, ...wash); gl.uniform4f(at.skin, ...skin); gl.uniform1f(at.rad, Math.min(radius, w / 2, h / 2));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  /** Draws once with nothing in it: the graphics card finishes building the shader only at its first drawing, which would land on the first window opened. */
  prime() {
    const dot = document.createElement('canvas'); dot.width = dot.height = 1;
    if (!this.load({ width: 1, height: 1, data: new Uint8Array(4), small: { width: 1, height: 1, data: new Uint8Array(4) } }, dot)) return;
    // As big as a window will be: the card sets that much aside now, not on the press.
    const w = window.innerWidth, h = window.innerHeight;
    this.draw(w, h, 0, 0, { w, h }, 2, [0, 0, 0, 0]);
    this.gl.readPixels(0, 0, 1, 1, this.gl.RGBA, this.gl.UNSIGNED_BYTE, new Uint8Array(4));
    this.empty();
  }
  /** Lets go of the page: a picture that size is memory nobody uses while the window is closed. */
  empty() { for (const t of this.textures) this.gl.deleteTexture(t); this.textures = []; }
}

let spare: Painter | null = null;
/** Builds the painter ahead of the first opening (Warmup): a tenth of a second or so that would land on the press. */
export function warmPainter(): boolean {
  if (!wanted()) return false;
  if (!spare) { try { spare = new Painter(); spare.prime(); } catch { return false; /* the live lens, then */ } }
  return true;
}
/** That, and a first picture of the page to have one at hand, put through the painter once: the first real one took three times the next. */
export function warmPicture(idle: (cb: () => void) => void) {
  if (warmPainter()) void askPicture(true)?.then((page) => { if (page) idle(() => tryOut(page)); });
}
function tryOut(page: PagePicture) {
  if (!spare || spare.lost) return;
  const view = { w: window.innerWidth, h: window.innerHeight };
  if (spare.load(page, frosted(page, view))) { spare.draw(view.w, view.h, 0, 0, view, 22, [0, 0, 0, 0]); madeReady('glass'); }
  spare.empty();
}

interface Pictured {
  painter: Painter; box: HTMLElement; page: HTMLCanvasElement;
  view: { w: number; h: number }; wash: Wash; radius: number; end: () => void; stale?: () => void;
}
const shown = new Map<HTMLElement, Pictured>();
const waiting = new WeakSet<HTMLElement>();

export const pictured = (el: HTMLElement) => shown.has(el);
/** Its picture is still on its way: its glass is not decided yet. */
export const pictureWaiting = (el: HTMLElement) => waiting.has(el);

/** Pure: a colour laid over another, both as [r, g, b, a] of 0 to 1. */
export function layOver(under: Wash, over: Wash): Wash {
  const a = over[3] + under[3] * (1 - over[3]);
  if (!a) return [0, 0, 0, 0];
  const mix = (i: 0 | 1 | 2) => (over[i] * over[3] + under[i] * under[3] * (1 - over[3])) / a;
  return [mix(0), mix(1), mix(2), a];
}
export function colourOf(css: string): Wash {
  const c = document.createElement('canvas'); c.width = c.height = 1;
  const g = c.getContext('2d')!; g.fillStyle = 'transparent'; g.fillStyle = css; g.fillRect(0, 0, 1, 1);
  const d = g.getImageData(0, 0, 1, 1).data;
  return [d[0] / 255, d[1] / 255, d[2] / 255, d[3] / 255];
}
/** What the window lays over the page it opens on, which the picture was taken without. */
function washOf(el: HTMLElement): Wash {
  // A dialog's tint lies beside the box that centres it (components/ui/Overlay).
  const veil = el.closest<HTMLElement>('[data-capture-root]') ?? ((el.previousElementSibling ?? el.parentElement?.previousElementSibling) as HTMLElement | null);
  if (!veil?.matches('[data-capture-root], [data-scrim]')) return [0, 0, 0, 0];
  const s = getComputedStyle(veil);
  const over = s.backgroundImage.match(/(?:rgba?|color)\([^)]*\)/)?.[0];
  const ground = colourOf(s.backgroundColor);
  return over ? layOver(ground, colourOf(over)) : ground;
}

/** The eighth-size copy, frosted as the kit frosts a window's middle. */
function frosted(page: PagePicture, view: { w: number }, more = ''): HTMLCanvasElement {
  const { width, height, data } = page.small;
  const raw = document.createElement('canvas'); raw.width = width; raw.height = height;
  const rgb = new Uint8ClampedArray(data.length);
  for (let i = 0; i < data.length; i += 4) { rgb[i] = data[i + 2]; rgb[i + 1] = data[i + 1]; rgb[i + 2] = data[i]; rgb[i + 3] = 255; }
  raw.getContext('2d')!.putImageData(new ImageData(rgb, width, height), 0, 0);
  const out = document.createElement('canvas'); out.width = width; out.height = height;
  // Said to be solid: what lies under the window is then not drawn at all while it flies.
  const g = out.getContext('2d', { alpha: false })!;
  g.filter = `blur(${(WINDOW_LENS.blur * width / view.w).toFixed(2)}px)${more}`;
  // Its edge carried on past the edge, or the blur fades it out there.
  g.drawImage(raw, -6, -6, width + 12, height + 12); g.drawImage(raw, 0, 0);
  return out;
}

/** The window's place at rest, whatever is moving it. */
function placeOf(el: HTMLElement) {
  const was = el.style.transform, aside = el.style.translate;
  el.style.transform = 'none'; el.style.translate = 'none';
  const moving = el.getAnimations().filter((a) => a.id === 'lg-drop');
  let r: { left: number; top: number } = el.getBoundingClientRect();
  if (moving.length) {
    const p = el.offsetParent?.getBoundingClientRect();
    r = { left: el.offsetLeft + (p ? p.left + el.offsetParent!.clientLeft - el.offsetParent!.scrollLeft : 0), top: el.offsetTop + (p ? p.top + el.offsetParent!.clientTop - el.offsetParent!.scrollTop : 0) };
  }
  el.style.transform = was; el.style.translate = aside;
  return r;
}

function aim(el: HTMLElement, p: Pictured, left: number, top: number) {
  p.page.style.cssText = `left:${-left}px;top:${-top}px;width:${p.view.w}px;height:${p.view.h}px`;
  p.painter.draw(el.offsetWidth, el.offsetHeight, left, top, p.view, p.radius, p.wash);
}

function dress(el: HTMLElement, page: PagePicture, radius: number): boolean {
  let painter = spare; spare = null;
  if (painter?.lost) painter = null;
  try { painter ??= new Painter(); } catch { return false; }
  const view = { w: window.innerWidth, h: window.innerHeight };
  if (!painter.load(page, frosted(page, view))) { painter.empty(); return false; }
  const wash = washOf(el);
  const small = frosted(page, view, ` saturate(${SATURATE})`);
  if (wash[3]) { const g = small.getContext('2d')!; g.filter = 'none'; g.fillStyle = `rgb(${wash[0] * 255} ${wash[1] * 255} ${wash[2] * 255} / ${wash[3]})`; g.fillRect(0, 0, small.width, small.height); }
  const box = document.createElement('div');
  box.dataset.windowPicture = ''; box.setAttribute('aria-hidden', 'true');
  box.style.inset = `${-el.clientTop}px ${-el.clientLeft}px`;
  painter.canvas.style.cssText = 'inset:0;width:100%;height:100%';
  for (const layer of [small, painter.canvas]) { const clip = document.createElement('span'); clip.append(layer); box.append(clip); }
  const p: Pictured = { painter, box, page: small, view, wash, radius, end: () => {} };
  const r = placeOf(el);
  aim(el, p, r.left, r.top);
  el.prepend(box);
  el.dataset.pictured = '';
  shown.set(el, p);

  // The page behind it is another one now: the live lens from here on.
  const gone = () => { const then = p.stale; releasePicture(el); then?.(); };
  const root = document.documentElement;
  const was = root.getAttribute('style');
  const changed = new MutationObserver((all) => { if (all.some((m) => m.attributeName !== 'style') || root.getAttribute('style') !== was) gone(); });
  changed.observe(root, { attributes: true, attributeFilter: LOOK });
  let frame = 0;
  const scrolled = (e: Event) => {
    if (frame || !(e.target instanceof Node) || !e.target.contains(el) || e.target === el) return;
    frame = requestAnimationFrame(() => { frame = 0; const at = placeOf(el); if (shown.get(el) === p) aim(el, p, at.left, at.top); });
  };
  window.addEventListener('resize', gone);
  document.addEventListener('scroll', scrolled, true);
  painter.canvas.addEventListener('webglcontextlost', gone);
  p.end = () => {
    changed.disconnect(); cancelAnimationFrame(frame);
    window.removeEventListener('resize', gone); document.removeEventListener('scroll', scrolled, true);
    painter.canvas.removeEventListener('webglcontextlost', gone);
  };
  return true;
}

/**
 * The window is ready to open: gives it its picture, if one can be had soon enough. Null when there is none to wait for.
 * It is measured and dressed before it is shown.
 */
export function givePicture(el: HTMLElement, radius: number): Promise<boolean> | null {
  if (shown.has(el) || !wanted()) return null;
  if (!el.matches(PICTURED) && !(asked && performance.now() - asked.at < FRESH && el.matches("[role='dialog']") && el.offsetWidth >= BIG)) return null;
  const key = pageKey();
  const kept = last?.key === key ? last.page : null;
  const picture = asked && performance.now() - asked.at < FRESH ? asked.picture : kept ? Promise.resolve(kept) : take(key);
  asked = null;
  waiting.add(el);
  return Promise.race([picture, new Promise<null>((r) => { window.setTimeout(() => r(null), kept ? BRIEFLY : WAIT); })]).then((got) => {
    waiting.delete(el);
    const page = got ?? kept;
    return !!page && el.isConnected && wanted() && dress(el, page, radius);
  }).catch(() => { waiting.delete(el); return false; });
}

/** Its size or corner changed (the engine follows both). */
export function fitPicture(el: HTMLElement, radius: number) {
  const p = shown.get(el);
  if (!p) return;
  const at = placeOf(el);
  p.radius = radius;
  aim(el, p, at.left, at.top);
}

/** On its way, at this size and place: its rim is bent for that size, not for the one it will have. `skin` is the colour laid over it. */
export function bendAt(el: HTMLElement, at: { x: number; y: number; w: number; h: number; r: number }, skin: Wash) {
  const p = shown.get(el);
  if (p) p.painter.draw(at.w, at.h, at.x - at.w / 2, at.y - at.h / 2, p.view, at.r, p.wash, { w: el.offsetWidth, h: el.offsetHeight }, skin);
}

/** It has landed: its place is exact now. */
export function settlePicture(el: HTMLElement) { const p = shown.get(el); if (p) fitPicture(el, p.radius); }

/** What to do when the page behind it changes and the picture has to go. */
export function onStale(el: HTMLElement, then: () => void) { const p = shown.get(el); if (p) p.stale = then; }

export function releasePicture(el: HTMLElement) {
  const p = shown.get(el);
  if (!p) return;
  shown.delete(el);
  p.end(); p.box.remove(); p.painter.empty();
  delete el.dataset.pictured;
  if (!p.painter.lost) spare = p.painter;
}

/** The two layers a flight moves: the page, against the window; the bent rim, up as the window nears its size. */
export function pictureLayers(el: HTMLElement): { page: HTMLElement; rim: HTMLElement } | null {
  const p = shown.get(el);
  return p ? { page: p.page, rim: p.painter.canvas } : null;
}
/** Pure: how much of the bent rim shows at a scale of the flight. Its curve is drawn for the full size. */
export const rimAt = (scale: number) => Math.max(0, Math.min(1, (scale - 0.55) / 0.4));
