/**
 * What the hidden Performance page (Settings, seven clicks on the version) reads and switches. Kept in this window's
 * memory and this machine's storage; nothing here is ever sent anywhere or written to the journal.
 */

/** How the two big windows (New trade, Settings) get their glass: a picture, live with small maps, or as before 3.4.327. */
export type WindowGlass = 'picture' | 'live' | 'old';
export const WINDOW_GLASS_KEY = 'signature:window-glass';
export function windowGlass(): WindowGlass {
  try { const v = localStorage.getItem(WINDOW_GLASS_KEY); return v === 'live' || v === 'old' ? v : 'picture'; } catch { return 'picture'; }
}
export function setWindowGlass(v: WindowGlass) {
  try { if (v === 'picture') localStorage.removeItem(WINDOW_GLASS_KEY); else localStorage.setItem(WINDOW_GLASS_KEY, v); } catch { /* storage blocked */ }
}

/** One thing that was timed: a window's flight, a press inside it. */
export interface PerfNote { what: string; how: string; wait: number; frames: number; typical: number; longest: number }
const KEEP = 40;
const notes: PerfNote[] = [];
const heard = new Set<() => void>();
export const perfNotes = (): readonly PerfNote[] => notes;
export const onPerfNote = (cb: () => void) => { heard.add(cb); return () => { heard.delete(cb); }; };

/** Pure: a run of frame times in three figures. */
export function sumUp(frames: number[]): { frames: number; typical: number; longest: number } {
  const s = [...frames].sort((a, b) => a - b);
  return { frames: s.length, typical: s.length ? s[Math.floor(s.length / 2)] : 0, longest: s.length ? s[s.length - 1] : 0 };
}
export function addNote(what: string, how: string, wait: number, frames: number[]) {
  notes.push({ what, how, wait: Math.max(0, wait), ...sumUp(frames) });
  if (notes.length > KEEP) notes.shift();
  for (const cb of heard) cb();
}

/** Parts of the look that can be switched off to see what they cost. Until the app is closed or they are put back. */
export type PerfPart = 'lens' | 'blur' | 'wallpaper' | 'shadows';
export function partsOff(): PerfPart[] { return (document.documentElement.dataset.perfOff ?? '').split(' ').filter(Boolean) as PerfPart[]; }
export function switchPart(part: PerfPart, off: boolean) {
  const now = new Set(partsOff());
  if (off) now.add(part); else now.delete(part);
  if (now.size) document.documentElement.dataset.perfOff = [...now].join(' '); else delete document.documentElement.dataset.perfOff;
}
