/**
 * A dry run of New trade's form, once, while the app sits idle: the first time its letters are measured and its shapes
 * drawn takes the machine two or three times as long as every time after, and that used to land on the first press.
 * The page Warmup has fetched anyway is laid out in its place and drawn too faintly to be seen for a few frames, then
 * thrown away. It is only a likeness: no code of the form runs, nothing in it can be pressed, found, loaded or saved.
 */
const FRAMES = 4;
/** And at least this long (ms): on a fast screen four frames are over before the graphics card has drawn it. */
const LEAST = 120;
/** What could fetch or run something. */
const LOADS = 'script, style, link, img, picture, source, video, audio, iframe, object, embed, template, image, use';
/** What the app, a screen reader or a form knows an element by. */
const KNOWN = /^(data-|aria-|on|xlink|(id|name|for|form|role|href|src|srcset|autofocus|tabindex|title)$)/;

/** False when it could not run (a window open, nothing to run). `over` hears whether it was drawn to its end or put away by a press. In a window nobody sees it is only measured: nothing is drawn there. */
/** An open window: no dry run under it. */
export const inTheWay = () => !!document.querySelector('[data-sheet], [data-scrim], [data-welcome-intro]');
export function rehearse(html: string, over?: (drawn: boolean) => void): boolean {
  if (inTheWay()) return false;
  const sheet = new DOMParser().parseFromString(html, 'text/html').querySelector<HTMLElement>('[data-sheet]');
  if (!sheet) return false;
  for (const el of sheet.querySelectorAll(LOADS)) el.remove();
  for (const el of [sheet, ...sheet.querySelectorAll('*')]) {
    for (const { name, value } of [...el.attributes]) if (KNOWN.test(name) || (name === 'style' && value.includes('url('))) el.removeAttribute(name);
    // The glass engines go by these.
    el.classList.remove('glass', 'lg', 'lg-card', 'bar-ctl');
  }
  // Drawn by the server as it starts to come in: not there yet. Here it is there.
  sheet.style.opacity = ''; sheet.style.transform = '';
  const host = document.createElement('div');
  host.dataset.rehearsal = ''; host.inert = true; host.setAttribute('aria-hidden', 'true');
  host.style.cssText = 'position:fixed;inset:44px 0 0;z-index:54;overflow:hidden;pointer-events:none;opacity:.004;will-change:opacity;contain:strict';
  // The column it stands in (components/capture/CaptureSheet).
  const column = document.createElement('div');
  column.className = 'mx-auto w-full max-w-[var(--page-form)] px-4 pt-4 sm:px-6';
  column.append(document.importNode(sheet, true)); host.append(column);
  const gone = () => host.remove();
  if (document.hidden) { document.body.append(host); void host.scrollHeight; void column.offsetHeight; gone(); return true; }
  // You are back: out of the way at once.
  let cut = false;
  const away = () => { cut = true; gone(); window.removeEventListener('pointerdown', away, true); window.removeEventListener('keydown', away, true); over?.(false); };
  window.addEventListener('pointerdown', away, true); window.addEventListener('keydown', away, true);
  document.body.append(host);
  let left = FRAMES;
  const until = performance.now() + LEAST;
  (function next() {
    if (cut) return;
    if (left-- > 0 || performance.now() < until) { requestAnimationFrame(next); return; }
    gone(); window.removeEventListener('pointerdown', away, true); window.removeEventListener('keydown', away, true); over?.(true);
  })();
  return true;
}
