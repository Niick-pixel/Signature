import type { JournalPage } from './types';

/**
 * Saving the journal, quietly and without losing a word.
 *
 * Everything typed waits here until the server has confirmed it. It lives outside the screen, so an edit whose
 * save failed is still held (and tried again) after moving to another tab.
 *
 * - Keyed by page: editing page A then B inside the debounce saves both.
 * - One save at a time: an older save can never land after a newer one.
 * - A failed save goes back in the queue unless something newer was typed meanwhile, and is tried again.
 */
export type SaveState = { waiting: boolean; saving: boolean; failed: boolean; savedAt: number | null };
/** Resolves with what the server stored, or null when the page no longer exists. Throws when it did not save. */
export type SendPage = (page: JournalPage, leaving: boolean) => Promise<JournalPage | null>;

export const DEBOUNCE_MS = 700;
export const RETRY_MS = 4000;
/** Browsers refuse a `keepalive` request over 64 KB, so a long page must go without it. */
export const KEEPALIVE_MAX = 60_000;

export class JournalSaver {
  private waiting = new Map<string, JournalPage>();
  /** What is on its way right now: also not safe yet. */
  private sending = new Map<string, JournalPage>();
  /** The last version of each page the server stored for us. */
  private confirmed = new Map<string, JournalPage>();
  private dropped = new Set<string>();
  private running: Promise<void> | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private listeners = new Set<(s: SaveState, saved?: JournalPage) => void>();
  private failed = false;
  private savedAt: number | null = null;

  constructor(private send: SendPage) {}

  state(): SaveState {
    return { waiting: this.waiting.size > 0, saving: this.sending.size > 0, failed: this.failed, savedAt: this.savedAt };
  }
  subscribe(f: (s: SaveState, saved?: JournalPage) => void): () => void {
    this.listeners.add(f);
    return () => { this.listeners.delete(f); };
  }
  private tell(saved?: JournalPage) { const s = this.state(); this.listeners.forEach((f) => f(s, saved)); }

  /** The newest version of a page that the server does not have yet. */
  unsaved(id: string): JournalPage | null { return this.waiting.get(id) ?? this.sending.get(id) ?? null; }
  /** `page` as read, or something newer: an edit still on its way, or a save a cached screen has not seen. */
  newest(page: JournalPage): JournalPage {
    const saved = this.confirmed.get(page.id);
    return this.unsaved(page.id) ?? (saved && saved.updated_at > page.updated_at ? saved : page);
  }

  queue(page: JournalPage): void {
    // A page whose text never loaded must not reach the server as an empty one.
    if (typeof page.body !== 'string') throw new Error('A page cannot be saved before its text has loaded.');
    this.waiting.set(page.id, page);
    this.later(DEBOUNCE_MS);
    this.tell();
  }
  /** Deleted on purpose: nothing of it is left to save. */
  drop(id: string): void { this.dropped.add(id); this.waiting.delete(id); this.confirmed.delete(id); this.tell(); }

  private later(ms: number) {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => { this.timer = null; void this.flush(); }, ms);
  }

  /**
   * Saves everything waiting. Resolves when it has been tried, saved or not. `leaving` does not queue behind a
   * save already on its way: there may be no later.
   */
  async flush(leaving = false): Promise<void> {
    while (this.running && !leaving) await this.running;
    if (this.waiting.size === 0) return;
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    const run = this.run(leaving);
    this.running = run;
    try { await run; } finally { if (this.running === run) this.running = null; }
  }

  private async run(leaving: boolean): Promise<void> {
    const batch = [...this.waiting.values()];
    this.waiting = new Map();
    for (const page of batch) this.sending.set(page.id, page);
    this.tell();
    let failed = false;
    await Promise.all(batch.map(async (page) => {
      const latest = () => this.sending.get(page.id) === page;
      try {
        const saved = await this.send(page, leaving);
        if (!latest()) return;
        this.sending.delete(page.id);
        if (saved) this.confirmed.set(page.id, saved);
        this.savedAt = Date.now();
        this.tell(saved ?? undefined);
      } catch {
        // Something newer is waiting or on its way: this one no longer matters.
        if (!latest()) return;
        failed = true;
        this.sending.delete(page.id);
        if (!this.waiting.has(page.id) && !this.dropped.has(page.id)) this.waiting.set(page.id, page);
      }
    }));
    this.failed = failed;
    if (failed) this.later(RETRY_MS);
    this.tell();
  }
}

export async function sendPage(page: JournalPage, leaving: boolean): Promise<JournalPage | null> {
  const body = JSON.stringify({ day: page.day, title: page.title, body: page.body, pinned: page.pinned });
  const res = await fetch(`/api/journal/${page.id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    // So the write still goes out on the way off the screen.
    keepalive: leaving && new TextEncoder().encode(body).length < KEEPALIVE_MAX,
    body,
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Not saved (${res.status})`);
  return await res.json() as JournalPage;
}

/** The app's one saver. */
export const journalSaver = new JournalSaver(sendPage);
