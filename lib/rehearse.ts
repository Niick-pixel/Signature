/**
 * A dry run of New trade's form, once, while the app sits idle: the first time its letters are measured and its shapes
 * drawn takes the machine two or three times as long as every time after, and that used to land on the first press.
 * The page Warmup has fetched anyway is laid out in its place and drawn too faintly to be seen for a few frames, then
 * thrown away. It is only a likeness: no code of the form runs, nothing in it can be pressed, found or saved.
 */
const FRAMES = 4;

export function rehearse(html: string): void {
  if (document.hidden || document.querySelector('[data-sheet], [data-scrim]')) return;
  const sheet = new DOMParser().parseFromString(html, 'text/html').querySelector('[data-sheet]');
  if (!sheet) return;
  for (const el of sheet.querySelectorAll('script, style, link, img, video, iframe, template')) el.remove();
  // Nothing the app looks for by name, and no link between it and a real field.
  for (const el of [sheet, ...sheet.querySelectorAll('*')]) {
    for (const { name } of [...el.attributes]) if (/^(data-|on|id$|name$|for$|autofocus$|href$|aria-)/.test(name)) el.removeAttribute(name);
  }
  sheet.classList.remove('glass', 'lg');
  const host = document.createElement('div');
  host.dataset.rehearsal = ''; host.inert = true; host.setAttribute('aria-hidden', 'true');
  host.style.cssText = 'position:fixed;inset:44px 0 0;z-index:54;overflow:hidden;pointer-events:none;opacity:.004;will-change:opacity;contain:strict';
  host.append(document.importNode(sheet, true));
  const gone = () => { host.remove(); window.removeEventListener('pointerdown', gone, true); window.removeEventListener('keydown', gone, true); };
  // You are back: out of the way at once.
  window.addEventListener('pointerdown', gone, true); window.addEventListener('keydown', gone, true);
  document.body.append(host);
  let left = FRAMES;
  (function next() { if (left-- > 0) requestAnimationFrame(next); else gone(); })();
}
