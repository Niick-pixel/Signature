/*
  "What's new": a short sheet, once, the first time Signature opens after updating to a new
  release line (3.4, 3.5 …). Never on a fresh install — someone who has never used the app has
  nothing to compare against — and never again once closed. Settings → Updates reopens it.

  The notes ship with the code, so the release line this copy is on is simply the newest entry
  below; nothing is fetched.
*/

export const WHATS_NEW_KEY = 'signature:whats-new-seen';
export const WHATS_NEW_OPEN = 'signature:whats-new-open';

export interface ReleaseNote {
  /** The release line, "major.minor" — every 3.4.N build shares these notes. */
  line: string;
  title: string;
  /** One sentence under the title. */
  lede: string;
  points: { head: string; body: string }[];
  /** What is honestly not there yet, so nobody goes looking for it. */
  notYet?: string[];
}

export const RELEASES: ReleaseNote[] = [
  {
    line: '3.4',
    title: 'Liquid glass, finished',
    lede: 'The glass now behaves like a material instead of a blur: it bends what is behind it, and it moves like a drop.',
    points: [
      { head: 'Real refraction', body: 'Buttons, tabs and pills bend the screen behind their edges, the way a lens does. Your machine picks the level it can draw smoothly — Settings → Appearance → Glass shows it, and the Glass Lab measures it.' },
      { head: 'Windows that open as drops', body: 'New trade, dialogs and menus grow out of what you pressed and sink back into it when they close. Menus are quicker and more opaque than windows, so they stay readable.' },
      { head: 'A living wallpaper', body: 'Behind the glass: a turning glass ribbon, waves or silk in your theme’s colours, the light of the trading session (London, New York, Asia), or your plan for the day. The plan one never turns green for breaking a rule.' },
      { head: 'Content under the bar', body: 'Screens scroll beneath a frosted title bar instead of stopping at it.' },
      { head: 'It steps aside when it should', body: 'High contrast, forced colours and reduced motion turn the effects off or still them, and printing leaves the glass out.' },
    ],
    notYet: [
      'Analytics still stops at the title bar instead of sliding under it.',
      'The glass tint is per theme, not measured from each pixel behind it.',
    ],
  },
];

/** "3.4.261" → "3.4"; anything unreadable → null. */
export function releaseLine(version: string | null | undefined): string | null {
  const m = /^(\d+)\.(\d+)/.exec(version ?? '');
  return m ? `${Number(m[1])}.${Number(m[2])}` : null;
}

/** Orders "3.10" after "3.9". */
export function compareLines(a: string, b: string): number {
  const [am, an] = a.split('.').map(Number);
  const [bm, bn] = b.split('.').map(Number);
  return am - bm || an - bn;
}

/** The notes this copy carries for its own line. */
export function currentNote(releases: ReleaseNote[] = RELEASES): ReleaseNote | null {
  return [...releases].sort((x, y) => compareLines(y.line, x.line))[0] ?? null;
}

/**
 * What to do on launch.
 *  - `show`: an earlier line was seen (or the app was used before this sheet existed) — show it.
 *  - `mark`: a fresh install, or nothing to show — remember this line silently.
 *  - `none`: already seen.
 */
export function whatsNewAction(current: string | null, seen: string | null, usedBefore: boolean): 'show' | 'mark' | 'none' {
  if (!current) return 'none';
  if (seen) return compareLines(current, seen) > 0 ? 'show' : 'none';
  return usedBefore ? 'show' : 'mark';
}
