import { NextResponse } from 'next/server';
import { createJournalPage, journalMonthRows, listJournalPages, parseJournalInput, searchJournal } from '@/db/journal';

/** GET — every page; ?month=2026-12 — that month's rows, without their text; ?q= — the rows of every page that says it. */
export async function GET(request: Request) {
  const q = new URL(request.url).searchParams;
  const month = q.get('month');
  if (month !== null) {
    return /^\d{4}-\d{2}$/.test(month) ? NextResponse.json(journalMonthRows(month)) : NextResponse.json({ error: 'Which month?' }, { status: 400 });
  }
  if (q.has('q')) return NextResponse.json(searchJournal(q.get('q') ?? ''));
  return NextResponse.json(listJournalPages());
}

export async function POST(request: Request) {
  const check = parseJournalInput(await request.json().catch(() => null));
  if (!check.ok) return NextResponse.json({ error: check.error }, { status: 400 });
  return NextResponse.json(createJournalPage(check.value));
}
