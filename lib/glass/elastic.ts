/**
 * A bar's lens that follows its width. The kit draws the bend for one size, and a bar that grew or folded had to be drawn
 * again: it was frost until then. But a bar bends the same way whatever its length: two ends, and between them one column
 * repeated. So its picture is laid in three pieces, and a new width only moves the right end and stretches the middle, in
 * the frame the bar has that width. The kit's files and its filter stay as they are; only where the filter reads its picture is changed.
 */
type Draw = (el: HTMLElement, options: Record<string, number | undefined>) => { destroy(): void };
interface Pieces { cap: number; h: number; left: string; middle: string; right: string }

const NS = 'http://www.w3.org/2000/svg';
/** Straight columns kept on each end, over the middle: no seam at any screen scale. */
const LAP = 2;
const cut = new Map<string, Promise<Pieces>>();

const lensOf = (el: HTMLElement) => document.getElementById(el.style.getPropertyValue('--lg-lens').match(/#(lg-\d+)/)?.[1] ?? '');

function pieces(h: number, options: Record<string, number | undefined>, draw: Draw): Promise<Pieces> {
  const key = JSON.stringify([h, options]), had = cut.get(key);
  if (had) return had;
  const made = (async () => {
    const cap = Math.ceil(Math.max(Math.min(options.radius ?? h / 2, h / 2), Math.min(options.bezel ?? 20, h / 2)));
    const w = 2 * cap + 40;
    const el = document.createElement('div');
    el.style.cssText = `position:fixed!important;left:-99999px;top:0;visibility:hidden;width:${w}px;height:${h}px`;
    document.body.append(el);
    let href = '';
    try { const one = draw(el, options); href = lensOf(el)?.querySelector('feImage')?.getAttribute('href') ?? ''; one.destroy(); } finally { el.remove(); }
    const img = new Image(); img.src = href; await img.decode();
    const part = (x: number, width: number) => { const c = document.createElement('canvas'); c.width = width; c.height = h; c.getContext('2d')!.drawImage(img, -x, 0); return c.toDataURL(); };
    return { cap, h, left: part(0, cap + LAP), middle: part(cap + 10, 4), right: part(w - cap - LAP, cap + LAP) };
  })();
  cut.set(key, made);
  made.catch(() => cut.delete(key));
  return made;
}

/** Makes the kit's lens on `el` follow its width. Returns its end. */
export function elastic(el: HTMLElement, options: Record<string, number | undefined>, draw: Draw): () => void {
  const filter = lensOf(el), whole = filter?.querySelector('feImage');
  if (!filter || !whole) return () => {};
  const add = (name: string, attrs: Record<string, string | number>, to: Element, before: Element | null = null) => {
    const n = document.createElementNS(NS, name);
    for (const k in attrs) n.setAttribute(k, String(attrs[k]));
    to.insertBefore(n, before);
    return n;
  };
  let over = false, on: Pieces | null = null, parts: Element[] = [], h = 0;
  const lay = () => {
    if (!on) return;
    const w = Math.round(el.offsetWidth), tall = Math.round(el.offsetHeight);
    if (!w || !tall) return;
    const [middle, left, right] = parts, end = on.cap + LAP;
    filter.setAttribute('width', String(w)); filter.setAttribute('height', String(tall));
    for (const n of parts.slice(0, 3)) n.setAttribute('height', String(tall));
    middle.setAttribute('x', String(on.cap)); middle.setAttribute('width', String(Math.max(1, w - 2 * on.cap)));
    left.setAttribute('width', String(end));
    right.setAttribute('x', String(w - end)); right.setAttribute('width', String(end));
  };
  const take = async (tall: number) => {
    h = tall;
    const p = await pieces(tall, options, draw).catch(() => null);
    if (over || !p || h !== tall) return;
    if (on) { on = p; [p.middle, p.left, p.right].forEach((u, i) => parts[i].setAttribute('href', u)); lay(); return; }
    // Laid beside the whole picture first and read from two frames later: a picture just named is not there to be read yet.
    const image = (href: string, result: string) => add('feImage', { x: 0, y: 0, width: 1, height: tall, href, result, preserveAspectRatio: 'none' }, filter, whole.nextSibling as Element | null);
    const right = image(p.right, 'map-r'), left = image(p.left, 'map-l'), middle = image(p.middle, 'map-m');
    const merge = add('feMerge', { result: 'map-all' }, filter, right.nextSibling as Element | null);
    for (const n of ['map-m', 'map-l', 'map-r']) add('feMergeNode', { in: n }, merge);
    on = p; parts = [middle, left, right, merge];
    lay();
    requestAnimationFrame(() => requestAnimationFrame(() => { if (over) return; merge.setAttribute('result', 'map'); whole.remove(); el.dataset.lgElastic = ''; }));
  };
  const seen = new ResizeObserver(() => { const tall = Math.round(el.offsetHeight); if (tall && tall !== h) void take(tall); lay(); });
  seen.observe(el);
  return () => { over = true; seen.disconnect(); delete el.dataset.lgElastic; };
}
