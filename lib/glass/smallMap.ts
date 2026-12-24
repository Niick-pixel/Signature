/**
 * The kit bends the page with a picture of the bend as big as the glass, and Chromium copies that picture, uncompressed
 * and once for each of its four readers, with every frame drawn while the glass is on screen: 29 MB a frame for New trade.
 * The bend is smooth, so a smaller picture stretched over the same glass bends it the same way. The kit's own files stay
 * as they are; the picture is exchanged after the kit has drawn it, and again each time it draws a new one.
 */

/** How many times smaller the picture may be. Small glass keeps its own: its rim is a few pixels wide. */
export function shrinkBy(w: number, h: number, bezel: number): number {
  if (w * h < 9000) return 1;
  return bezel >= 30 ? 4 : 2;
}

const KEEP = 60;
const small = new Map<string, string>();
const made = new Set<string>();

async function shrink(href: string, by: number): Promise<string> {
  const had = small.get(href);
  if (had) return had;
  const img = new Image();
  img.src = href;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.width / by)); c.height = Math.max(1, Math.round(img.height / by));
  const g = c.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, 0, 0, c.width, c.height);
  const out = c.toDataURL();
  if (small.size >= KEEP) { const [k, v] = small.entries().next().value!; small.delete(k); made.delete(v); }
  small.set(href, out); made.add(out);
  return out;
}

/** Keeps the map of the lens on `el` small. Returns its end. */
export function keepSmall(el: HTMLElement, bezel: number): () => void {
  const id = el.style.getPropertyValue('--lg-lens').match(/#(lg-\d+)/)?.[1];
  const image = id ? document.getElementById(id)?.querySelector('feImage') : null;
  if (!image) return () => {};
  let over = false;
  const look = () => {
    const href = image.getAttribute('href');
    if (over || !href || made.has(href)) return;
    const by = shrinkBy(el.offsetWidth, el.offsetHeight, bezel);
    if (by === 1) return;
    const had = small.get(href);
    if (had) { image.setAttribute('href', had); return; }
    void shrink(href, by).then((s) => { if (!over && image.getAttribute('href') === href) image.setAttribute('href', s); }).catch(() => {});
  };
  const seen = new MutationObserver(look);
  seen.observe(image, { attributes: true, attributeFilter: ['href'] });
  look();
  return () => { over = true; seen.disconnect(); };
}
