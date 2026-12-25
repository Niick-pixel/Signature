'use client';

import { useEffect } from 'react';

/* The cards, the true lenses, and every glass control (globals.css, "Liquid glass on every control"). */
const CARD = ':is(button, a, [role="button"], [role="combobox"], [role="radio"], [role="tab"]):is(.border, .ui-btn, .glass), [data-dashboard] section.glass, .glass[data-card], [data-lift], [data-lg-on]';

/**
 * The light under the pointer, for Liquid glass (globals.css): the card under the pointer is told where the
 * pointer is (--mx, --my) and draws its glow there. One listener for the whole app, at most once a frame,
 * and only while the glass is Liquid — Classic and Solid never pay for it.
 */
export function GlassLight() {
  useEffect(() => {
    let frame = 0;
    let last: { x: number; y: number; t: EventTarget | null } | null = null;
    // The element lit last. When the pointer leaves it its light goes back to where it rests (each rule's
    // own default, off the top edge) instead of staying where the pointer was: a light stuck on a button
    // the pointer left read as a smudge.
    let lit: HTMLElement | null = null;
    const unlight = () => {
      if (!lit) return;
      lit.style.removeProperty('--mx');
      lit.style.removeProperty('--my');
      lit = null;
    };
    const paint = () => {
      frame = 0;
      if (!last) return;
      const root = document.documentElement;
      if (root.dataset.glass !== 'liquid' || root.dataset.reduceMotion === 'true') { unlight(); return; }
      const card = (last.t as Element | null)?.closest?.(CARD) as HTMLElement | null;
      if (card !== lit) unlight();
      // A card and a piece of the glass kit draw no such light: told of it, each was styled again with every move.
      if (!card || card.matches('.lg, .lg-card')) return;
      lit = card;
      const r = card.getBoundingClientRect();
      card.style.setProperty('--mx', `${Math.round(last.x - r.left)}px`);
      card.style.setProperty('--my', `${Math.round(last.y - r.top)}px`);
    };
    const move = (e: PointerEvent) => {
      last = { x: e.clientX, y: e.clientY, t: e.target };
      if (!frame) frame = requestAnimationFrame(paint);
    };
    // Out of the window (or onto a frame that eats the events): let it go too.
    const out = (e: PointerEvent) => { if (!e.relatedTarget) { last = null; unlight(); } };
    window.addEventListener('pointermove', move, { passive: true });
    document.addEventListener('pointerout', out, { passive: true });
    return () => {
      window.removeEventListener('pointermove', move);
      document.removeEventListener('pointerout', out);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);
  return null;
}
