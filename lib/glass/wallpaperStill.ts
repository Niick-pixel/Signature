import { disciplineTone, formAt, hslToUnit, ownPalette, sessionLight, themePalette, type Hsl, type Wallpaper } from './wallpaper';
import { FRAGMENT, VERTEX } from './wallpaperShaders';

/** The form's program, linked and with the one big triangle that covers the screen; null when this machine cannot. */
export function linkForm(gl: WebGLRenderingContext, fragment: string): WebGLProgram | null {
  const program = gl.createProgram();
  if (!program) return null;
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    if (!gl.isContextLost()) console.warn('Wallpaper:', gl.getProgramInfoLog(program));
    return null;
  }
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const p = gl.getAttribLocation(program, 'p');
  gl.enableVertexAttribArray(p);
  gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
  return program;
}

/*
  Building one costs a program for the graphics card, so the pictures are kept for the theme they were drawn in:
  Settings → Personalization had to build every wallpaper each time it opened.
*/
const KEPT = 'signature:wallpaper-stills-2';
let kept: { look: string; urls: Partial<Record<Wallpaper, string>> } | null = null;
function look(): string {
  const root = document.documentElement;
  return [root.dataset.theme, root.dataset.mode, getComputedStyle(root).getPropertyValue('--accent').trim()].join('|');
}
export function keptStill(kind: Wallpaper): string | null {
  if (!kept) { try { kept = JSON.parse(localStorage.getItem(KEPT) ?? 'null'); } catch { kept = null; } }
  return kept?.look === look() ? kept.urls[kind] ?? null : null;
}
export function wallpaperStill(kind: Wallpaper): string | null {
  const have = keptStill(kind);
  if (have) return have;
  const url = drawStill(kind);
  if (!url) return null;
  const now = look();
  kept = { look: now, urls: { ...(kept?.look === now ? kept.urls : {}), [kind]: url } };
  try { localStorage.removeItem('signature:wallpaper-stills-1'); localStorage.setItem(KEPT, JSON.stringify(kept)); } catch { /* storage full: drawn again next time */ }
  return url;
}

/** One still picture of a wallpaper in the theme on screen, drawn small on this machine: what Settings shows to choose from. */
let board: { el: HTMLCanvasElement; gl: WebGLRenderingContext } | null = null;
function drawStill(kind: Wallpaper, w = 480, h = 288): string | null {
  if (kind === 'plain' || kind === 'soft') return null;
  const root = document.documentElement; const dark = root.dataset.mode === 'dark';
  if (!board || board.gl.isContextLost()) {
    const el = document.createElement('canvas');
    const gl = el.getContext('webgl', { alpha: false, antialias: false, preserveDrawingBuffer: true });
    if (!gl) return null;
    board = { el, gl };
  }
  const { el, gl } = board;
  el.width = w; el.height = h; gl.viewport(0, 0, w, h);
  const program = linkForm(gl, FRAGMENT[formAt(kind, 0)]);
  if (!program) return null;
  const nums = (v: string) => (v.match(/[\d.]+/g) ?? ['120', '120', '120']).map(Number);
  const accent = nums(getComputedStyle(root).getPropertyValue('--accent'));
  const c: [Hsl, Hsl, Hsl] = ownPalette(kind, dark) ?? (kind === 'session' ? sessionLight(10 * 60).colours : kind === 'discipline' ? disciplineTone({ prepDone: 1, prepTotal: 1, trades: 0, kept: 0 }).colours
    : themePalette([accent[0], accent[1], accent[2]], dark));
  const ground = dark ? [0.09, 0.09, 0.1] : [0.95, 0.94, 0.92];
  const at = (n: string) => gl.getUniformLocation(program, n);
  gl.uniform2f(at('u_res'), w, h); gl.uniform1f(at('u_t'), 40); gl.uniform1f(at('u_dark'), dark ? 1 : 0); gl.uniform3fv(at('u_g'), ground);
  gl.uniform3fv(at('u_a'), hslToUnit(c[0])); gl.uniform3fv(at('u_b'), hslToUnit(c[1])); gl.uniform3fv(at('u_c'), hslToUnit(c[2]));
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  const url = el.toDataURL('image/jpeg', 0.9);
  gl.deleteProgram(program);
  return url;
}
