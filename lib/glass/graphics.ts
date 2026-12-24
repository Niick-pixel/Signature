/** The graphics card this window is drawn with, in the browser's words made short, and whether it is a real one. */
export function graphicsName(raw: string): { name: string; soft: boolean } {
  const soft = /swiftshader|llvmpipe|software|basic render/i.test(raw);
  const inner = raw.match(/^ANGLE \([^,]+, (.+?)(?: \(0x[0-9a-f]+\))?(?: Direct3D.*| vs_.*|, .*)?\)$/i)?.[1] ?? raw;
  return { name: inner.trim(), soft };
}
