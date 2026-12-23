'use client';

import { createContext, useLayoutEffect, useRef, type ReactNode } from 'react';
import { EASE_BOUNCE, EASE_SOFT } from '@/lib/motion';
import { WINDOW_LIQUID, dropsAllowed, openNewTrade } from '@/lib/glass/dropPlayer';

/**
 * The New trade window, opened over the screen you were on.
 *
 * It used to be a page of its own that drew a second, read-only copy of the
 * whole whiteboard behind the form and blurred it 18px — so opening it built
 * the board twice, and closing it rebuilt the real one from scratch. Now the
 * real screen stays mounted underneath (an intercepted route, app/@modal),
 * seen through a tint of the page's own ground: opening builds only the form,
 * and closing is instant because nothing underneath ever left.
 *
 * Opening and closing animate opacity and transform only, on the compositor.
 * Closing is played by lib/nav.ts before it navigates away.
 *
 * With Liquid glass at the Full or Lens level the window is glass itself
 * (data-liquid, components/glass/LiquidEngine), and it opens as a drop
 * (lib/glass/dropPlayer): the window itself swells out of the New trade
 * button as a round droplet, leaves it and grows into its place with its
 * contents in it, rising as it grows; transforms only. Nothing on the
 * way may fade the window itself (opacity on glass or above it cuts it off
 * from what it refracts), so it is shown and hidden with visibility.
 */
/** True inside the sheet: it plays the entrance, so the form must not play its own. */
export const InCaptureSheet = createContext(false);

/**
 * A click on the tint around the form. The form open in the sheet decides
 * what that means (the two-step form asks before closing, like its Close
 * button); with no listener, nothing happens.
 */
export const CAPTURE_OUTSIDE = 'signature:capture-outside';

/** The drop (lib/glass/dropPlayer), from the New trade button; the tint comes up with it, by its colour. */
function openAsDrop(root: HTMLElement, sheet: HTMLElement): () => void {
  // The tint waits for the window: it comes up as the window starts to grow, never as fog over a screen with
  // nothing opening yet (the window can wait a moment for its glass).
  const tint = getComputedStyle(root).backgroundColor;
  // The whole shorthand, kept and put back: a var() in it reads as empty longhands.
  const inline = root.style.background;
  root.style.background = 'transparent';
  return openNewTrade(sheet, () => {
    root.style.background = inline;
    root.animate([{ backgroundColor: 'transparent' }, { backgroundColor: tint }], { duration: 150, easing: EASE_SOFT });
  });
}

export function CaptureSheet({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const html = document.documentElement;
    html.dataset.capture = '';
    const el = root.current;
    const still = html.dataset.reduceMotion === 'true';
    const sheet = el?.querySelector<HTMLElement>('[data-sheet]') ?? null;
    let stop = () => {};
    if (el && sheet && dropsAllowed()) {
      sheet.dataset.liquid = WINDOW_LIQUID;
      stop = openAsDrop(el, sheet);
    } else if (el && !still) {
      el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: EASE_SOFT });
      sheet?.animate([
        { opacity: 0, transform: 'translateY(22px) scale(0.965)' },
        { opacity: 1, transform: 'none' },
      ], { duration: 420, easing: EASE_BOUNCE });
    }
    return () => { stop(); delete html.dataset.capture; };
  }, []);

  return (
    <div
      ref={root}
      data-capture-root
      onMouseDown={(e) => {
        // Only the tint itself or the empty column around the card — never a click inside it.
        const el = e.target as HTMLElement;
        if (el === e.currentTarget || el.dataset.captureColumn != null) window.dispatchEvent(new CustomEvent(CAPTURE_OUTSIDE));
      }}
      className="fixed inset-x-0 bottom-0 top-11 z-[55] overflow-y-auto"
      // A tint of the ground, not a backdrop blur: the board stays visibly
      // there behind the form, and nothing has to be re-blurred per frame.
      // With Liquid glass it is lighter: the window's frame needs a page to bend (globals.css).
      style={{ background: 'var(--capture-wash, color-mix(in srgb, var(--bg) 74%, transparent))' }}
    >
      {/* Same column as the full page (app/new/page.tsx) — see the note there. */}
      <div className="mx-auto w-full max-w-[var(--page-form)] px-4 pb-20 pt-4 sm:px-6 lg:pb-4" data-capture-column>
        <InCaptureSheet.Provider value>{children}</InCaptureSheet.Provider>
      </div>
    </div>
  );
}
