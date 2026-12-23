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

export function holdPage() {
  const mine = ++turn;
  const cards = Array.from(document.querySelectorAll<HTMLElement>('.lg-card')).filter((el) => el.offsetWidth && !el.closest('.lg-sheet, [role="dialog"]') && getComputedStyle(el).backdropFilter !== 'none');
  if (!cards.length) return;
  const url = picture(getComputedStyle(cards[0]).backdropFilter);
  if (!url) return;
  const img = new Image();
  img.src = url;
  // Decoded first, so no card is ever bare for a frame.
  void img.decode().then(() => {
    if (mine !== turn) return;
    const root = document.documentElement;
    root.style.setProperty('--page-still', `url(${url})`);
    const at = cards.map((el) => el.getBoundingClientRect());
    held = cards;
    cards.forEach((el, i) => {
      el.style.setProperty('--still-at', `${-at[i].left}px ${-at[i].top}px / ${window.innerWidth}px ${window.innerHeight}px`);
      el.dataset.held = '';
    });
  }).catch(() => {});
}

export function releasePage() {
  turn++;
  for (const el of held) { delete el.dataset.held; el.style.removeProperty('--still-at'); }
  held = [];
  document.documentElement.style.removeProperty('--page-still');
}
