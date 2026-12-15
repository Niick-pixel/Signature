import type { FontChoice, Look, Preferences } from './preferences';
import { THEMES, type ThemeInfo } from './themes';

/**
 * Looks: the theme studio's arithmetic (components/shell/ThemeStudio).
 *
 * A look is everything that decides how the journal appears: the theme, an
 * accent over it, the glass, the type, the size and a background. The
 * preferences hold each piece on its own; this file turns them into a whole
 * that can be saved, compared, put back and described.
 */

/** Everything a look holds, without its name. */
export type LookParts = Omit<Look, 'id' | 'name'>;

/** The parts the studio can change, read from the preferences and the theme now on screen. */
export function currentParts(prefs: Preferences, themeId: string): Required<LookParts> {
  return {
    theme: themeId, accent: prefs.accent, font: prefs.font, glass: prefs.glassStyle,
    background: prefs.background, bgDim: prefs.bgDim, textScale: prefs.textScale,
  };
}

/** A saved look of what is on screen now. A blank name becomes the next free "Look N". */
export function captureLook(prefs: Preferences, themeId: string, name: string, id: string): Look {
  return { id, name: name.trim().slice(0, 40) || nextLookName(prefs.looks), ...currentParts(prefs, themeId) };
}

/** "Look 1", "Look 2"… skipping any number already taken, so two never share a name. */
export function nextLookName(looks: readonly Pick<Look, 'name'>[]): string {
  const taken = new Set(looks.map((l) => l.name.trim().toLowerCase()));
  for (let n = 1; ; n++) if (!taken.has(`look ${n}`)) return `Look ${n}`;
}

/**
 * The preferences a look sets. The theme is not one of them: it is stored on
 * its own and changed with applyTheme, so it can open out from the click.
 * Looks saved before the studio carry no glass; theirs is left as it is.
 */
export function lookPatch(l: LookParts): Partial<Preferences> {
  return {
    accent: l.accent, font: l.font, background: l.background, bgDim: l.bgDim, textScale: l.textScale,
    ...(l.glass ? { glassStyle: l.glass } : {}),
  };
}

/** Whether the screen shows this look now: every part the look holds matches. */
export function lookMatches(l: LookParts, now: Required<LookParts>): boolean {
  return l.theme === now.theme
    && (l.accent ?? null)?.toLowerCase() === (now.accent ?? null)?.toLowerCase()
    && l.font === now.font
    && (l.glass === undefined || l.glass === now.glass)
    && (l.background?.name ?? null) === (now.background?.name ?? null)
    && (!l.background || l.bgDim === now.bgDim)
    && Math.abs(l.textScale - now.textScale) < 0.001;
}

/** What changed between two looks, in words, in the order the studio shows them. */
export function lookChanges(from: Required<LookParts>, to: Required<LookParts>): string[] {
  const out: string[] = [];
  if (from.theme !== to.theme) out.push('theme');
  if ((from.accent ?? '').toLowerCase() !== (to.accent ?? '').toLowerCase()) out.push('accent');
  if (from.glass !== to.glass) out.push('glass');
  if (from.font !== to.font) out.push('type');
  if (Math.abs(from.textScale - to.textScale) >= 0.001) out.push('size');
  if ((from.background?.name ?? null) !== (to.background?.name ?? null) || (to.background && from.bgDim !== to.bgDim)) out.push('background');
  return out;
}

/** A starting point: a theme with the glass, type and accent that suit it. It leaves the size and the background alone. */
export interface Preset { id: string; name: string; line: string; theme: string; accent: string | null; font: FontChoice; glass: Preferences['glassStyle'] }

export const STUDIO_PRESETS: readonly Preset[] = [
  { id: 'original', name: 'The original', line: 'Cream and liquid glass', theme: 'cream', accent: null, font: 'theme', glass: 'liquid' },
  { id: 'book', name: 'The ledger book', line: 'Ruled paper and serif', theme: 'ledger', accent: null, font: 'serif', glass: 'classic' },
  { id: 'focus', name: 'Quiet focus', line: 'Soft gray, drawn solid', theme: 'mist', accent: null, font: 'humanist', glass: 'solid' },
  { id: 'clean', name: 'Clean desk', line: 'White, the system face', theme: 'paper', accent: null, font: 'system', glass: 'classic' },
  { id: 'night', name: 'After hours', line: 'Ink-blue and brass', theme: 'nightfall', accent: null, font: 'theme', glass: 'liquid' },
  { id: 'smoke', name: 'Long session', line: 'Light-mid gray, easy on eyes', theme: 'smoke', accent: null, font: 'theme', glass: 'solid' },
];

/** The preferences a starting point sets (the theme, again, goes through applyTheme). */
export function presetPatch(p: Preset): Partial<Preferences> {
  return { accent: p.accent, font: p.font, glassStyle: p.glass };
}

/** Whether a starting point is what the screen shows now (its parts only; size and background are not its business). */
export function presetMatches(p: Preset, now: Required<LookParts>): boolean {
  return p.theme === now.theme && (p.accent ?? null) === (now.accent ?? null) && p.font === now.font && p.glass === now.glass;
}

// —— Contrast: an accent of your own has to stay readable on the theme's ground. ——

function channel(c: number): number {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

/** WCAG relative luminance of "#rrggbb"; null for anything else. */
export function luminance(hex: string): number | null {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) return null;
  const [r, g, b] = [m[1], m[2], m[3]].map((x) => channel(parseInt(x, 16)));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two "#rrggbb" colours, 1 to 21; null if either is not one. */
export function contrastRatio(a: string, b: string): number | null {
  const la = luminance(a), lb = luminance(b);
  if (la === null || lb === null) return null;
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * Below 3:1 an accent is hard to tell from the ground it sits on: links,
 * focus rings and the active tab blur into it (WCAG's floor for graphics and
 * large text). The studio says so; it never refuses the colour.
 */
export const MIN_ACCENT_CONTRAST = 3;

export function accentWarning(accent: string | null, theme: ThemeInfo | undefined): string | null {
  if (!accent || !theme) return null;
  const r = contrastRatio(accent, theme.preview.raised);
  if (r === null || r >= MIN_ACCENT_CONTRAST) return null;
  return `Hard to see on ${theme.name}: ${r.toFixed(1)}:1 against its cards, and links and the active tab want 3:1.`;
}

export function themeById(id: string): ThemeInfo | undefined {
  return THEMES.find((t) => t.id === id);
}
