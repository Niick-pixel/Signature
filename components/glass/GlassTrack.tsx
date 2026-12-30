/**
 * The glass of a row of choices that stands on the page itself: the tabs' own capsule (globals.css, "The tabs' capsule"), the
 * same bar, the same pill on it (data-pill="bar"). First inside a .bar-seg or a [data-track]. In a card or a window
 * the row stays a groove: there the card or the window is the glass.
 */
export function GlassTrack() {
  return <span aria-hidden data-liquid="" data-strip-glass />;
}
