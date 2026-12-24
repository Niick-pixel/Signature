/**
 * The page's cards while a window is open over them. Each card blurs the wallpaper behind it, and a window's glass
 * makes the browser do all of those blurs again on every frame it moves or scrolls. Nothing behind a window moves,
 * so for that time the cards show one small picture of the wallpaper, blurred the same way, each its own part of it.
 */
/** Asks the wallpaper to draw now, so its picture can be taken (components/glass/Wallpaper). */
export const WALLPAPER_DRAW = 'signature:wallpaper-draw';
/** The picture is this much smaller than the screen: under a wide blur no detail is lost. */
const SHRINK = 8;

let turn = 0;
let held: HTMLElement[] = [];

function picture(filter: string): string | null {
  const w = Math.ceil(window.innerWidth / SHRINK), h = Math.ceil(window.innerHeight / SHRINK);
  const c = Object.assign(document.createElement('canvas'), { width: w, height: h });
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  // With a photo or a loop of your own the veil over it counts too: those pages keep their blur.
  if (document.querySelector('[data-backdrop], .lg-backdrop')) return null;
  const small = filter.replace(/blur\(([\d.]+)px\)/, (_, px) => `blur(${Number(px) / SHRINK}px)`);
  const wall = document.querySelector<HTMLCanvasElement>('canvas[data-wallpaper]');
  if (wall) {
    window.dispatchEvent(new Event(WALLPAPER_DRAW));
    // First past the edges, then in place: a blur thins out along them.
    ctx.filter = small;
    ctx.drawImage(wall, -w * 0.1, -h * 0.1, w * 1.2, h * 1.2);
    ctx.drawImage(wall, 0, 0, w, h);
  } else {
    ctx.filter = small.replace(/blur\([^)]*\)/, '');
    ctx.fillStyle = getComputedStyle(document.body).backgroundColor;
    ctx.fillRect(0, 0, w, h);
  }
  return c.toDataURL('image/jpeg', 0.92);
}

const onPage = () => Array.from(document.querySelectorAll<HTMLElement>('.lg-card:not([data-held])')).filter((el) => el.offsetWidth && !el.closest('.lg-sheet, [role="dialog"]') && getComputedStyle(el).backdropFilter !== 'none');
let late: MutationObserver | null = null;

function hold(cards: HTMLElement[]) {
  const at = cards.map((el) => el.getBoundingClientRect());
  held.push(...cards);
  cards.forEach((el, i) => {
    el.style.setProperty('--still-at', `${-at[i].left}px ${-at[i].top}px / ${window.innerWidth}px ${window.innerHeight}px`);
    el.dataset.held = '';
  });
}

export function holdPage() {
  const mine = ++turn;
  const first = onPage()[0];
  // Opened before the page has its cards: the ones that come are held as they do.
  if (!first) { watch(() => { if (onPage().length) holdPage(); }); return; }
  const url = picture(getComputedStyle(first).backdropFilter);
  if (!url) return;
  const img = new Image();
  img.src = url;
  // Decoded first, so no card is ever bare for a frame.
  void img.decode().then(() => {
    if (mine !== turn) return;
    document.documentElement.style.setProperty('--page-still', `url(${url})`);
    hold(onPage());
    watch(() => hold(onPage()));
  }).catch(() => {});
}

/** Cards that arrive while the window is open, once a frame at most. */
function watch(then: () => void) {
  late?.disconnect();
  let raf = 0;
  const mine = turn;
  late = new MutationObserver((list) => {
    if (raf || !list.some((m) => m.addedNodes.length)) return;
    raf = requestAnimationFrame(() => { raf = 0; if (mine === turn) then(); });
  });
  late.observe(document.body, { childList: true, subtree: true });
}

export function releasePage() {
  turn++;
  late?.disconnect(); late = null;
  for (const el of held) { delete el.dataset.held; el.style.removeProperty('--still-at'); }
  held = [];
  document.documentElement.style.removeProperty('--page-still');
}
