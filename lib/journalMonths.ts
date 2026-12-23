import type { JournalPage } from './types';

/** A page as the list shows it. No `body`: a row can never be mistaken for a page and saved. */
export interface JournalRow { id: string; day: string; title: string; snippet: string; pinned: boolean; created_at: string }
/** How many pages a month holds, pinned ones left out (they have their own group). */
export interface JournalMonth { month: string; count: number }

export const SNIPPET = 60;
export const monthOf = (day: string) => day.slice(0, 7);
export const rowOf = (p: JournalPage): JournalRow =>
  ({ id: p.id, day: p.day, title: p.title, snippet: p.plain.slice(0, SNIPPET), pinned: p.pinned, created_at: p.created_at });

/** Newest first, as the book has always been. */
export const byNewest = (a: JournalRow, b: JournalRow) => b.day.localeCompare(a.day) || b.created_at.localeCompare(a.created_at);

/** Rows from the server joined to the ones here. What is here wins: it may hold an edit the server has not seen. */
export function mergeRows(here: JournalRow[], fetched: JournalRow[]): JournalRow[] {
  const known = new Set(here.map((r) => r.id));
  return [...here, ...fetched.filter((r) => !known.has(r.id))].sort(byNewest);
}

/** Moves a page between month counts: pinned pages count nowhere, empty months disappear. */
export function recount(months: JournalMonth[], from: JournalRow | null, to: JournalRow | null): JournalMonth[] {
  const m = new Map(months.map((x) => [x.month, x.count]));
  if (from && !from.pinned) m.set(monthOf(from.day), (m.get(monthOf(from.day)) ?? 0) - 1);
  if (to && !to.pinned) m.set(monthOf(to.day), (m.get(monthOf(to.day)) ?? 0) + 1);
  return [...m].filter(([, c]) => c > 0).map(([month, count]) => ({ month, count })).sort((a, b) => b.month.localeCompare(a.month));
}
