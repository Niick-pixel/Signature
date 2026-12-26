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
export interface PerfNote { what: string; how: string; wait: number; frames: number; typical: number; longest: number; more?: PerfMore }
/** What tells a slow opening's cause apart (ms). */
export interface PerfMore {
  /** Since the app's page was loaded. */ since: number;
  /** How long the button was held: part of the wait. */ held: number;
  /** When the slowest frame began, from the first movement. */ slowAt: number;
  /** How much of the slowest frame the page itself was busy; null when it never was for long (the graphics card, then). */ busy: number | null;
  /** What had been made ready before. */ ready: string;
}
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
export function addNote(what: string, how: string, wait: number, frames: number[], more?: PerfMore) {
  notes.push({ what, how, wait: Math.max(0, wait), ...sumUp(frames), ...(more && { more }) });
  if (notes.length > KEEP) notes.shift();
  for (const cb of heard) cb();
}

export function clearNotes() { notes.length = 0; for (const cb of heard) cb(); }

/** Parts of the look that can be switched off to see what they cost. Until the app is closed or they are put back. */
export type PerfPart = 'lens' | 'blur' | 'wallpaper' | 'shadows';
export function partsOff(): PerfPart[] { return (document.documentElement.dataset.perfOff ?? '').split(' ').filter(Boolean) as PerfPart[]; }
export function switchPart(part: PerfPart, off: boolean) {
  const now = new Set(partsOff());
  if (off) now.add(part); else now.delete(part);
  if (now.size) document.documentElement.dataset.perfOff = [...now].join(' '); else delete document.documentElement.dataset.perfOff;
}

/** Whether the hidden Performance page was opened on this machine: only then are presses timed. */
const PAGE_KEY = 'signature:performance-page';
export function perfPage(): boolean { try { return localStorage.getItem(PAGE_KEY) === '1'; } catch { return false; } }
export function setPerfPage(on: boolean) {
  try { if (on) localStorage.setItem(PAGE_KEY, '1'); else localStorage.removeItem(PAGE_KEY); } catch { /* storage blocked */ }
  if (on) watchPresses(); else unwatch?.();
}
/** How many clicks on the version open it. */
export const PERF_CLICKS = 7;

/** What a big window's glass is right now, in a word. */
export function glassNow(el: HTMLElement): string {
  if (el.dataset.pictured !== undefined) return 'picture';
  return document.documentElement.dataset.glass !== 'liquid' ? 'no lens' : windowGlass() === 'old' ? 'old' : 'live';
}
export function bigWindow(el: Element | null): { el: HTMLElement; name: 'New trade' | 'Settings' } | null {
  const w = el?.closest<HTMLElement>('[data-sheet], [data-settings-window]');
  return w ? { el: w, name: w.matches('[data-sheet]') ? 'New trade' : 'Settings' } : null;
}

/** What the app made ready ahead of the first opening (components/shell/Warmup), for the report. */
const readied = new Set<string>();
export const madeReady = (what: 'form' | 'glass') => { readied.add(what); };
const readyNow = () => (['form', 'glass'] as const).map((k) => `${k} ${readied.has(k) ? 'ready' : 'not yet'}`).join(', ');

/** Pure: the slowest gap between frames, from the moments they were drawn at. */
export function slowestGap(at: number[]): { from: number; to: number } {
  let from = at[0] ?? 0, to = from;
  for (let i = 1; i < at.length; i++) if (at[i] - at[i - 1] > to - from) { from = at[i - 1]; to = at[i]; }
  return { from, to };
}
/** Pure: how much of a gap was the page's own work (scripts, then styling and layout). null: no long work in it. */
export function busyIn(gap: { from: number; to: number }, work: { from: number; to: number }[]): number | null {
  let end = gap.from, sum = 0;
  for (const w of [...work].sort((a, b) => a.from - b.from)) {
    const a = Math.max(w.from, end), z = Math.min(w.to, gap.to);
    if (z > a) { sum += z - a; end = z; }
  }
  return sum > 0 ? sum : null;
}
interface LongFrame extends PerformanceEntry { styleAndLayoutStart: number; scripts: PerformanceEntry[] }
/** Follows one flight: the moments its frames were drawn at, and the page's long work meanwhile. The browser tells of a long frame a little after it. */
export function watchFlight(held: number): { drawn: (t: number) => void; done: (tell: (more: PerfMore) => void) => void } {
  const at: number[] = [], work: { from: number; to: number }[] = [], ready = readyNow(), t0 = performance.now();
  let watch: PerformanceObserver | null = null;
  const take = (list: PerformanceEntry[]) => {
    for (const e of list as LongFrame[]) {
      for (const s of e.scripts ?? []) work.push({ from: s.startTime, to: s.startTime + s.duration });
      if (e.styleAndLayoutStart) work.push({ from: e.styleAndLayoutStart, to: e.startTime + e.duration });
    }
  };
  try { watch = new PerformanceObserver((l) => take(l.getEntries())); watch.observe({ type: 'long-animation-frame', buffered: true }); } catch { watch = null; }
  return {
    drawn: (t) => { at.push(t); },
    done: (tell) => window.setTimeout(() => {
      if (watch) { take(watch.takeRecords()); watch.disconnect(); }
      const gap = slowestGap(at);
      tell({ since: t0, held, slowAt: Math.max(0, gap.from - (at[0] ?? 0)), busy: busyIn(gap, work), ready });
    }, 200),
  };
}

/** Collects the time of every frame until told to stop. */
export function frameTimes(drawn?: (t: number) => void): () => number[] {
  const frames: number[] = [];
  let last = 0;
  let raf = requestAnimationFrame(function tick(t) { drawn?.(t); if (last) frames.push(t - last); last = t; raf = requestAnimationFrame(tick); });
  return () => { cancelAnimationFrame(raf); return frames; };
}

/** Times what follows a press inside New trade or Settings: how long to the next frame, and the half second after. */
let unwatch: (() => void) | null = null;
export function watchPresses() {
  if (unwatch || !perfPage()) return;
  let busy = false;
  const on = (e: PointerEvent) => {
    const w = e.target instanceof Element ? bigWindow(e.target) : null;
    if (busy || !w || w.el.dataset.glassDrop) return;
    busy = true;
    const what = (e.target as Element).closest('[data-settings-cat]') ? 'Settings category' : `${w.name}: a click`;
    const how = glassNow(w.el), t0 = performance.now(), stop = frameTimes();
    let wait = 0;
    requestAnimationFrame(() => requestAnimationFrame(() => { wait = performance.now() - t0; }));
    window.setTimeout(() => { busy = false; const frames = stop(); if (frames.length) addNote(what, how, wait, frames); }, 600);
  };
  window.addEventListener('click', on, true);
  unwatch = () => { window.removeEventListener('click', on, true); unwatch = null; };
}

/** Pure: the screen's own pace from a run of frame times: the pace most of its quick frames keep. */
export function screenHz(frames: number[]): number {
  const quick = frames.filter((f) => f > 2).sort((a, b) => a - b);
  return quick.length < 20 ? 0 : Math.round(1000 / quick[Math.floor(quick.length * 0.25)]);
}

/** Pure: the report the Copy button puts on the clipboard. Nothing about trades, folders or names. */
export function perfReport(facts: [string, string][], list: readonly PerfNote[]): string {
  const ms = (n: number) => `${n.toFixed(n < 100 ? 1 : 0)} ms`;
  const openings = list.filter((n) => n.more);
  return ['Signature: performance report', ...facts.map(([k, v]) => `${k}: ${v}`), '',
    'What was timed (glass, wait before it moved, typical frame, slowest frame, frames)',
    ...(list.length ? list.map((n) => `${n.what} | ${n.how} | ${ms(n.wait)} | ${ms(n.typical)} | ${ms(n.longest)} | ${n.frames}`) : ['Nothing yet.']),
    ...(openings.length ? ['', 'Each opening (after the app started, button held, slowest frame began, page busy in it, made ready before)',
      ...openings.map(({ what, more: m }) => `${what} | ${(m!.since / 1000).toFixed(1)} s | ${ms(m!.held)} | ${ms(m!.slowAt)} | ${m!.busy === null ? 'not for long' : ms(m!.busy)} | ${m!.ready}`)] : [])].join('\n');
}
