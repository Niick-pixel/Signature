'use client';

/**
 * A centred dialog, rendered into <body>.
 *
 * Two things went wrong here before, and both are the reason this exists as one
 * shared component rather than as a pattern copied into every dialog:
 *
 *  1. The panel used to centre itself with `left-1/2 top-1/2 -translate-x-1/2
 *     -translate-y-1/2`. Framer animates `y` and `scale` by writing `transform`
 *     inline, which REPLACES those translate utilities — so the centring quietly
 *     vanished the moment the spring ran. Here the wrapper does the centring and
 *     the panel only animates, so the two never fight.
 *
 *  2. The overlay was declared wherever the button that opens it happened to
 *     live. Inside a parent with `space-y-5`, the fixed overlay picked up
 *     `margin-top: 1.25rem` like any other child — and a fixed box with both
 *     `top: 0` and `bottom: 0` subtracts its margins from its height, so the
 *     overlay came out 20px short and everything in it sat 10px high. A portal
 *     to <body> puts the dialog out of reach of any parent's spacing, overflow
 *     or stacking context.
 */

import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useState, type ReactNode } from 'react';
import { useGlassDrop } from '@/components/glass/useGlassDrop';
import { createPortal } from 'react-dom';
import { scrimExit, springSoft } from '@/lib/motion';

/**
 * Whether a dialog is on screen.
 *
 * Screen-level Escape handlers listen on `document`, which the event reaches
 * BEFORE it reaches the dialog's own listener on `window` — so without asking
 * this first, one Escape in a dialog on the trade form also ran the form's
 * "leave without saving" and threw the half-written trade away. Anything that
 * treats Escape as "leave this screen" should defer while this is true.
 */
export function dialogIsOpen(): boolean {
  return document.querySelector('[role="dialog"][aria-modal="true"]') !== null;
}

/** What goes with the contents when a window scrolls: its padding, its layout and the scroll itself. The size and corners stay with the glass. */
const INNER = /^(p|px|py|pt|pb|pl|pr)-|^(overflow-y-auto|flex|flex-col)$|^gap-/;

export function Overlay({
  open,
  onClose,
  children,
  className = '',
  lift = 14,
  scrim = { opacity: 0.5 },
  surface,
  top,
}: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  /** Sizing for the panel itself — width, max height, radius, padding. */
  className?: string;
  /** How far the panel rises as it opens. */
  lift?: number;
  /** A bigger panel wants a heavier backdrop behind it. */
  scrim?: { opacity: number };
  /** A background for the panel with Classic or Solid glass. With Liquid glass every window is the same glass. */
  surface?: string;
  /** Where its top edge stays, for a window that changes size while it is open: centred, every change moves all of it. */
  top?: string;
}) {
  // <body> only exists once we are in the browser; render nothing on the server.
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      // Something inside the dialog — an open dropdown — already used this
      // Escape to close itself. One keypress, one layer.
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      e.preventDefault();
      onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  /*
    With Liquid glass (Full or Lens, motion on) every panel is the same window of glass — the replay planner,
    the day plan, Goals, confirmations alike (some asked for a near-solid surface, and read as a different
    material) — and opens as a drop from what was pressed, closing back into it (lib/glass/dropPlayer).
    Otherwise it rises and fades as it always has, on its surface.
  */
  const { attach: attachGlass, liquid: liquidGlass, liquidProps: glassProps, exit: glassExit } = useGlassDrop(open, {});

  if (!ready) return null;

  /*
    A window taller than its room scrolls inside its glass. The glass is a layer of the panel: with the panel
    itself scrolling, that layer went up with the words and left the foot of the window clear.
  */
  const words = className.split(/\s+/);
  const scrolls = words.includes('overflow-y-auto');
  const panel = scrolls ? `flex flex-col ${words.filter((w) => !INNER.test(w)).join(' ')}` : className;

  return createPortal(
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, pointerEvents: 'none', transition: scrimExit }}
            onClick={onClose}
            className="fixed inset-0 z-[70]"
            data-scrim={liquidGlass ? 'glass' : ''}
            style={{
              // Tint only, never a backdrop blur: a full-window blur that fades
              // in re-blurs everything behind it on every frame of the fade,
              // and under a dark tint it was barely visible anyway.
              // A glass window washes the page in its own ground instead (globals.css, --lg-scrim): clear glass
              // over a calm page reads; over a page only darkened, it turned grey and the board showed through.
              background: liquidGlass ? 'var(--lg-scrim)' : `rgb(0 0 0 / ${scrim.opacity})`,
            }}
          />

          {/* The wrapper centres; the panel animates. Clicks fall through the
              wrapper's empty space to the scrim, so outside-click still closes. */}
          <div className={`pointer-events-none fixed inset-0 z-[71] flex justify-center p-4 ${top ? 'items-start' : 'items-center'}`} style={top ? { paddingTop: top } : undefined}>
            <motion.div
              ref={attachGlass}
              role="dialog"
              aria-modal="true"
              {...glassProps}
              initial={liquidGlass ? false : { opacity: 0, y: lift, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              // As glass, the drop closes it: the panel only has to stay mounted while its contents fade.
              exit={liquidGlass ? glassExit : { opacity: 0, y: lift * 0.6, scale: 0.98, transition: scrimExit }}
              transition={springSoft}
              className={`glass pointer-events-auto ${panel}`}
              style={surface && !liquidGlass ? { background: surface } : undefined}
            >
              {scrolls ? <div data-window-scroll className={`min-h-0 flex-1 rounded-[inherit] ${words.filter((w) => INNER.test(w)).join(' ')}`}>{children}</div> : children}
            </motion.div>
          </div>
        </>
      )}
    </AnimatePresence>,
    document.body,
  );
}
