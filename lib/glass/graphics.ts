/** The graphics card this window is drawn with, in the browser's words made short, and whether it is a real one. */
export function graphicsName(raw: string): { name: string; soft: boolean } {
  const soft = /swiftshader|llvmpipe|software|basic render/i.test(raw);
  const inner = raw.match(/^ANGLE \([^,]+, (.+?)(?: \(0x[0-9a-f]+\))?(?: Direct3D.*| vs_.*|, .*)?\)$/i)?.[1] ?? raw;
  return { name: inner.trim(), soft };
}

/** Asks this window which card draws it. */
export function readGraphics(): string | null {
  const gl = document.createElement('canvas').getContext('webgl');
  const info = gl?.getExtension('WEBGL_debug_renderer_info');
  const raw = gl && info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : null;
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  return raw;
}

let soft: boolean | null = null;
/** Whether the processor draws this window (no graphics card, a remote desktop). Asked once. */
export function drawnSoft(): boolean {
  if (soft == null) { const raw = readGraphics(); soft = !!raw && graphicsName(raw).soft; }
  return soft;
}
