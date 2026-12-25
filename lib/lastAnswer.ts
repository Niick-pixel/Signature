import { journalVersion } from './freshness';

/**
 * The last answer to what a screen asks as it opens, so its cards are there with it on the next visit.
 *
 * Home's cards each ask for their own figures after the page is up, and came in one by one: every arrival laid the
 * page out again in the middle of its entrance. The question is still asked every time; an answer that says the same
 * is the same object, so nothing is drawn again for it. After any change to the journal nothing old is shown.
 */
interface Kept { version: number; text: string; value: unknown }
const kept = new Map<string, Kept>();
const asking = new Map<string, { version: number; answer: Promise<unknown> }>();
const MOST = 40;

/** What `url` answered last, if nothing has changed since. */
export function lastAnswer<T>(url: string): T | null {
  const k = kept.get(url);
  return k && k.version === journalVersion() ? k.value as T : null;
}

/** Asks `url`; null when it fails. Two that ask the same at once share one answer. */
export function answer<T>(url: string): Promise<T | null> {
  const version = journalVersion();
  const now = asking.get(url);
  if (now?.version === version) return now.answer as Promise<T | null>;
  const mine = fetch(url).then((r) => (r.ok ? r.text() : null)).then((text) => {
    if (text == null) return null;
    const had = kept.get(url);
    const value = had?.text === text ? had.value : JSON.parse(text) as unknown;
    kept.delete(url); kept.set(url, { version, text, value });
    if (kept.size > MOST) kept.delete(kept.keys().next().value!);
    return value;
  }).catch(() => null).finally(() => { if (asking.get(url)?.answer === mine) asking.delete(url); });
  asking.set(url, { version, answer: mine });
  return mine as Promise<T | null>;
}
