'use client';

import { useEffect } from 'react';

/* The cards, the true lenses, and every glass control (globals.css, "Liquid glass on every control"). */
const CARD = ':is(button, a, [role="button"], [role="combobox"]):is(.border, .ui-btn), [data-dashboard] section.glass, .glass[data-card], [data-lift], [data-lg-on]';

/**
 * The light under the pointer, for Liquid glass (globals.css): the card under the pointer is told where the
 * pointer is (--mx, --my) and draws its glow there. One listener for the whole app, at most once a frame,
 * and only while the glass is Liquid — Classic and Solid never pay for it.
 */
export function GlassLight() {
  useEffect(() => {
    let frame = 0;
    let last: { x: number; y: number; t: EventTarget | null } | null = null;
    const paint = () => {
      frame = 0;
      if (!last) return;
      const root = document.documentElement;
      if (root.dataset.glass !== 'liquid' || root.dataset.reduceMotion === 'true') return;
      const card = (last.t as Element | null)?.closest?.(CARD) as HTMLElement | null;
      if (!card) return;
      const r = card.getBoundingClientRect();
      card.style.setProperty('--mx', `${Math.round(last.x - r.left)}px`);
      card.style.setProperty('--my', `${Math.round(last.y - r.top)}px`);
    };
    const move = (e: PointerEvent) => {
      last = { x: e.clientX, y: e.clientY, t: e.target };
      if (!frame) frame = requestAnimationFrame(paint);
    };
    window.addEventListener('pointermove', move, { passive: true });
    return () => { window.removeEventListener('pointermove', move); if (frame) cancelAnimationFrame(frame); };
  }, []);
  return null;
}
