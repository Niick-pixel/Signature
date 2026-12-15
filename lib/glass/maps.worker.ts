/**
 * Builds refraction maps off the main thread (lib/glass/client): the maths in lib/glass/maps, encoded to PNG
 * blobs here, so the window never stalls while a drop changes shape.
 */
import { buildMaps, type MapSpec } from './maps';

// Typed by hand: the webworker lib clashes with the DOM lib the rest of the app compiles against.
const ctx = self as unknown as { onmessage: ((e: MessageEvent<{ id: number; spec: MapSpec }>) => void) | null; postMessage: (m: unknown) => void };

ctx.onmessage = async (e: MessageEvent<{ id: number; spec: MapSpec }>) => {
  const { id, spec } = e.data;
  try {
    const t0 = performance.now();
    const m = buildMaps(spec);
    const canvas = new OffscreenCanvas(m.W, m.H);
    const g = canvas.getContext('2d');
    if (!g) throw new Error('no 2d context');
    const encode = async (buf: Uint8ClampedArray) => {
      g.clearRect(0, 0, m.W, m.H);
      g.putImageData(new ImageData(new Uint8ClampedArray(buf), m.W, m.H), 0, 0);
      return canvas.convertToBlob({ type: 'image/png' });
    };
    const displacement = await encode(m.displacement);
    // A vector surface has only its displacement: the rest is CSS.
    const mask = m.mask.length ? await encode(m.mask) : null;
    const specular = m.specular.length ? await encode(m.specular) : null;
    const shadow = m.shadow.length ? await encode(m.shadow) : null;
    ctx.postMessage({ id, ok: true, W: m.W, H: m.H, displacement, mask, specular, shadow, ms: performance.now() - t0 });
  } catch (err) {
    ctx.postMessage({ id, ok: false, error: String(err) });
  }
};
