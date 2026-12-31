'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import { press, spring } from '@/lib/motion';
import { useRise } from '@/components/ui/useRise';
import { TEMPLATES } from '@/lib/journalTemplates';
import type { JournalPage } from '@/lib/types';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Field';
import { BarButton } from '@/components/ui/BarButton';
import { GlassStrip } from '@/components/glass/GlassStrip';
import { Overlay } from '@/components/ui/Overlay';
import { RichText } from './RichText';
import { DayStrip, type DayTradeSummary } from './DayStrip';
import { useConfirm } from '@/components/ui/Confirm';
import { WeekReviewButton } from './WeekReviewButton';
import { localDay } from '@/lib/day';
import { Reveal } from '@/components/ui/Motion';
import { mergeRows, monthOf, recount, rowOf, type JournalMonth, type JournalRow } from '@/lib/journalMonths';
import { journalSaver, type SaveState } from '@/lib/journalSave';
import { LensPill } from '@/components/glass/LensPill';
import { springSnappy } from '@/lib/motion';

// The local calendar day — the UTC date opened tomorrow's page after 6 pm in Costa Rica.
const today = () => localDay();
const longDate = (day: string) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString(undefined, {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  });

const monthName = (month: string) =>
  new Date(`${month}-15T12:00:00Z`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

type DayInfo = { trades: DayTradeSummary[]; noTrade: string | null };

/**
 * The journal, as a book.
 *
 * A spine of dated pages on the left, one open page on the right. Deliberately
 * not the whiteboard: the board is for seeing patterns across trades, and this
 * is for the kind of thinking that does not fit on a card. Saving is automatic
 * and quiet — a journal with a Save button is a journal with unsaved work in
 * it.
 *
 * The spine is grouped by month and loads a month when it is opened; a page's text loads when the page is.
 */
export function JournalBook({ months: firstMonths, rows: firstRows, loaded: firstLoaded, first, firstDay, discuss }: {
  /** The export menu, drawn on the strip. */
  discuss?: React.ReactNode;
  /** Every month with pages, and how many. */
  months: JournalMonth[];
  /** The rows of the months in `loaded`, and every pinned page. Rows carry no text. */
  rows: JournalRow[];
  loaded: string[];
  /** The page that starts open, whole, with its day. */
  first: JournalPage | null;
  firstDay: DayInfo | null;
}) {
  const rise = useRise('translateY(8px) scale(0.98)', spring);
  const confirm = useConfirm();
  const [rows, setRows] = useState(firstRows);
  const [months, setMonths] = useState(firstMonths);
  const [loaded, setLoaded] = useState<ReadonlySet<string>>(() => new Set(firstLoaded));
  const [shown, setShown] = useState<ReadonlySet<string>>(() => new Set(firstLoaded));
  /*
    Whole pages, text included. Only a page in here can be open, and only an open page can change: a row has no
    text, so nothing can save one over what was written.
  */
  const [full, setFull] = useState<ReadonlyMap<string, JournalPage>>(() => {
    const page = first && journalSaver.newest(first);
    return new Map(page ? [[page.id, page]] : []);
  });
  const fullRef = useRef(full);
  const [openId, setOpenId] = useState<string | null>(first?.id ?? null);
  const [days, setDays] = useState<Record<string, DayInfo>>(() => (first && firstDay ? { [first.day]: firstDay } : {}));
  /** What did not load, said where it was asked for. */
  const [trouble, setTrouble] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [query, setQuery] = useState('');
  /** Where the writing tools are drawn: on the glass strip above the book (RichText puts them there). */
  const [tools, setTools] = useState<HTMLDivElement | null>(null);
  const [found, setFound] = useState<JournalRow[] | null>(null);
  const [save, setSave] = useState<SaveState>(() => journalSaver.state());
  const fileRef = useRef<HTMLInputElement>(null);

  const open = (openId && full.get(openId)) || null;
  const day = open?.day ?? null;
  const onThisDay = (day && days[day]?.trades) || [];

  const keep = useCallback((page: JournalPage) => {
    const next = new Map(fullRef.current).set(page.id, page);
    fullRef.current = next;
    setFull(next);
  }, []);

  /* ───────── saving (lib/journalSave) ───────── */
  useEffect(() => {
    const off = journalSaver.subscribe((s, saved) => {
      setSave(s);
      if (!saved) return;
      // Only the plain text the server derived: the page itself may have moved on since.
      const cur = fullRef.current.get(saved.id);
      if (cur) keep({ ...cur, plain: saved.plain });
      const row = rowOf({ ...(cur ?? saved), plain: saved.plain });
      setRows((prev) => prev.map((r) => (r.id === saved.id ? row : r)));
    });
    // Leaving inside the debounce — another tab, closing the app — still writes what was typed.
    const onHide = () => { if (document.visibilityState === 'hidden') void journalSaver.flush(true); };
    document.addEventListener('visibilitychange', onHide);
    return () => { off(); document.removeEventListener('visibilitychange', onHide); void journalSaver.flush(true); };
  }, [keep]);

  /* ───────── the day beside the page ───────── */
  const daysRef = useRef(days);
  useEffect(() => { daysRef.current = days; }, [days]);
  useEffect(() => {
    if (!day || daysRef.current[day]) return;
    let live = true;
    void fetch(`/api/journal/day?day=${day}`).then((r) => (r.ok ? r.json() : null))
      .then((d: DayInfo | null) => { if (live && d) setDays((prev) => ({ ...prev, [day]: d })); }).catch(() => {});
    return () => { live = false; };
  }, [day]);

  /* ───────── months ───────── */
  const loadMonth = useCallback(async (month: string) => {
    try {
      const res = await fetch(`/api/journal?month=${month}`);
      if (!res.ok) throw new Error();
      const got = await res.json() as JournalRow[];
      setRows((prev) => mergeRows(prev, got));
      setLoaded((prev) => new Set(prev).add(month));
      setTrouble(null);
    } catch { setTrouble(`${monthName(month)} did not load. Tap it to try again.`); setShown((prev) => { const n = new Set(prev); n.delete(month); return n; }); }
  }, []);
  const show = useCallback((month: string) => {
    setShown((prev) => new Set(prev).add(month));
    if (!loaded.has(month)) void loadMonth(month);
  }, [loaded, loadMonth]);
  const toggle = (month: string) => {
    if (shown.has(month)) setShown((prev) => { const n = new Set(prev); n.delete(month); return n; });
    else show(month);
  };

  /* ───────── opening a page: its text first, then the page ───────── */
  const wanted = useRef(openId);
  const openPage = useCallback(async (id: string) => {
    wanted.current = id;
    if (!fullRef.current.has(id)) {
      try {
        const res = await fetch(`/api/journal/${id}`);
        if (!res.ok) throw new Error();
        const page = await res.json() as JournalPage;
        if (typeof page.body !== 'string') throw new Error();
        if (!fullRef.current.has(id)) keep(journalSaver.newest(page));
      } catch {
        if (wanted.current === id) setTrouble('That page did not load. Nothing on it was changed; tap it to try again.');
        return;
      }
    }
    // The last one tapped wins.
    if (wanted.current !== id) return;
    setTrouble(null);
    setOpenId(id);
  }, [keep]);

  /* ───────── searching: every month, on the server ───────── */
  useEffect(() => {
    const q = query.trim();
    if (!q) return;
    let live = true;
    const id = window.setTimeout(() => {
      // What was just typed counts too.
      void journalSaver.flush().then(() => fetch(`/api/journal?q=${encodeURIComponent(q)}`))
        .then((r) => { if (!r.ok) throw new Error(); return r.json(); })
        .then((r: JournalRow[]) => { if (live) { setFound(r); setTrouble(null); } })
        .catch(() => { if (live) setTrouble('The search did not finish. Try again.'); });
    }, 180);
    return () => { live = false; window.clearTimeout(id); };
  }, [query]);
  const searching = query.trim() !== '';

  const patch = useCallback((id: string, change: Partial<JournalPage>) => {
    const cur = fullRef.current.get(id);
    // Not loaded: there is nothing to change yet, and nothing may be saved.
    if (!cur) return;
    if ((Object.keys(change) as (keyof JournalPage)[]).every((k) => cur[k] === change[k])) return;
    const next = { ...cur, ...change };
    keep(next);
    journalSaver.queue(next);
    if ('body' in change && Object.keys(change).length === 1) return;
    const [was, now] = [rowOf(cur), rowOf(next)];
    // Added when missing: a page found by searching may be from a month that is not here yet.
    setRows((prev) => mergeRows([now, ...prev.filter((r) => r.id !== id)], []));
    setFound((prev) => prev && prev.map((r) => (r.id === id ? { ...now, snippet: r.snippet } : r)));
    if (was.pinned !== now.pinned || monthOf(was.day) !== monthOf(now.day)) {
      setMonths((prev) => recount(prev, was, now));
      if (!now.pinned) show(monthOf(now.day));
    }
  }, [keep, show]);

  const startPage = useCallback(async (templateKey: string) => {
    const template = TEMPLATES.find((t) => t.key === templateKey) ?? TEMPLATES[0];
    const on = today();
    const res = await fetch('/api/journal', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ day: on, title: template.title(on), body: template.body, pinned: false }),
    }).catch(() => null);
    setPicking(false);
    if (!res?.ok) { setTrouble('The page could not be created. Try again.'); return; }
    const page: JournalPage = await res.json();
    keep(page);
    setRows((prev) => mergeRows([rowOf(page), ...prev], []));
    setMonths((prev) => recount(prev, null, rowOf(page)));
    show(monthOf(page.day));
    wanted.current = page.id;
    setOpenId(page.id);
    setQuery('');
  }, [keep, show]);

  const pinned = rows.filter((r) => r.pinned);
  const inMonth = (month: string) => rows.filter((r) => !r.pinned && monthOf(r.day) === month);
  const total = pinned.length + months.reduce((n, m) => n + m.count, 0);

  const remove = async (id: string) => {
    const page = fullRef.current.get(id);
    if (!page) return;
    const title = page.title.trim();
    if (!(await confirm({
      title: `Delete ${title ? `“${title}”` : 'this page'}?`,
      body: 'The page and everything written on it are deleted for good — there is no Trash for journal pages.',
      action: 'Delete page',
    }))) return;
    const res = await fetch(`/api/journal/${id}`, { method: 'DELETE' }).catch(() => null);
    if (!res || (!res.ok && res.status !== 404)) { setTrouble('The page was not deleted. Try again.'); return; }
    journalSaver.drop(id);
    const left = rows.filter((r) => r.id !== id);
    setRows(left);
    setFound((prev) => prev && prev.filter((r) => r.id !== id));
    setMonths((prev) => recount(prev, rowOf(page), null));
    const next = left.find((r) => r.pinned) ?? left[0];
    setOpenId(null);
    if (next) void openPage(next.id);
  };

  /** Screenshots go through the app's own store, never as a data: URL. */
  const addImage = async (file: File) => {
    if (!open) return;
    const id = open.id;
    const form = new FormData();
    form.append('image', file);
    const res = await fetch('/api/journal/image', { method: 'POST', body: form }).catch(() => null);
    if (!res?.ok) { setTrouble('The image was not added. Try again.'); return; }
    const { path } = await res.json() as { path: string };
    // The page as it is now: writing went on while the image was on its way.
    const cur = fullRef.current.get(id);
    if (cur) patch(id, { body: `${cur.body}<p><img src="/api/screenshots/${path}" alt="" /></p>` });
  };

  const rowButton = (p: JournalRow) => (
    <button
      key={p.id}
      type="button"
      onClick={() => void openPage(p.id)}
      data-tint
      data-journal-row={p.id}
      className="block w-full rounded-[calc(14px*var(--rk))] border px-3 py-2.5 text-left"
      style={{
        borderColor: p.id === openId ? 'rgb(var(--accent) / 0.5)' : 'transparent',
        // Unset when not chosen, so the hover tint can show.
        background: p.id === openId ? 'rgb(var(--accent) / 0.10)' : undefined,
      }}
    >
      <span className="flex items-baseline justify-between gap-2">
        <span className="truncate text-[12px] font-medium"
          style={{ color: p.id === openId ? 'rgb(var(--accent))' : 'var(--text)' }}>
          {p.title || 'Untitled'}
        </span>
        {p.pinned && <span className="shrink-0 text-[10px]" title="Pinned">★</span>}
      </span>
      <span className="mt-0.5 block truncate text-[11px]" style={{ color: 'var(--text-faint)' }}>
        {dayWords(p.day)}{p.snippet ? ` · ${p.snippet.slice(0, 44)}` : ''}
      </span>
    </button>
  );
  const heading = 'text-[10.5px] font-semibold uppercase tracking-[0.08em]';

  return (
    <div className="flex flex-col gap-3 lg:h-[calc(100dvh-var(--journal-chrome))]">
    {/* Every control of the book on one piece of glass: start a page, write, and what is done to the open page. */}
    <GlassStrip className="z-20 flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1.5" data-journal-strip="">
      <BarButton kind="primary" onClick={() => setPicking(true)}>New page</BarButton>
      <WeekReviewButton />
      {discuss}
      {/* As wide as the writing tools are: where they do not fit beside the buttons they go to the next row, not over them. */}
      <div ref={setTools} className="order-last flex max-w-full grow min-[1600px]:order-none min-[1600px]:justify-center" />
      {open && (
        <div className="flex items-center gap-1.5">
          <BarButton kind="icon" on={open.pinned} onClick={() => patch(open.id, { pinned: !open.pinned })}
            title={open.pinned ? 'Unpin from the top of the spine' : 'Pin to the top of the spine'}
            aria-label={open.pinned ? 'Unpin this page' : 'Pin this page'}>{open.pinned ? '★' : '☆'}</BarButton>
          <BarButton kind="action" title="Delete this page for good" onClick={() => void remove(open.id)}
            style={{ color: 'rgb(var(--outcome-loss))' }}>Delete</BarButton>
        </div>
      )}
    </GlassStrip>
    <div className="grid min-h-0 gap-5 lg:flex-1 lg:grid-cols-[17rem_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)]">
      {/* ------------------------------------------------------------ spine */}
      {/*
        Both columns are the window's height from the first page, not grown
        page by page until they hit a ceiling: the list and the writing scroll
        inside them instead. (Narrow windows stack the two and keep scrolling
        the page.)
      */}
      <aside className="glass lg-card flex max-h-[calc(100dvh-8rem)] flex-col rounded-[calc(24px*var(--rk))] p-4 lg:h-full lg:max-h-none">
        <div>
          <Input
            placeholder="Search your pages…"
            value={query}
            onChange={(e) => { setQuery(e.target.value); if (!e.target.value.trim()) setFound(null); }}
          />
        </div>

        <div className="mt-3 min-h-0 flex-1 overflow-y-auto">
          {trouble && <p role="status" className="mb-2 px-1 text-[11.5px]" style={{ color: 'rgb(var(--outcome-loss))' }} data-journal-trouble>{trouble}</p>}
          {searching ? (
            found === null ? null : found.length === 0
              ? <p className="px-1 py-6 text-center text-[12px]" style={{ color: 'var(--text-faint)' }}>No page says that.</p>
              : <div className="space-y-1" data-journal-found>{found.map(rowButton)}</div>
          ) : total === 0 ? (
            <p className="px-1 py-6 text-center text-[12px]" style={{ color: 'var(--text-faint)' }}>
              Nothing written yet. That is what the button is for.
            </p>
          ) : (
            <div className="space-y-2">
              {pinned.length > 0 && (
                <section data-journal-pinned>
                  <h2 className={`${heading} px-1 pb-1`} style={{ color: 'var(--text-faint)' }}>Pinned</h2>
                  <div data-stagger className="space-y-1">{pinned.map(rowButton)}</div>
                </section>
              )}
              {months.map((m) => (
                <section key={m.month} data-journal-month={m.month}>
                  <button type="button" onClick={() => toggle(m.month)} aria-expanded={shown.has(m.month)} data-tint
                    className={`${heading} flex w-full items-center justify-between rounded-[calc(10px*var(--rk))] px-1 py-1 text-left`} style={{ color: 'var(--text-faint)' }}>
                    <span>{monthName(m.month)}</span>
                    <span className="flex items-center gap-1.5 tabular-nums">
                      {m.count}
                      <motion.svg width="9" height="9" viewBox="0 0 10 10" aria-hidden animate={{ rotate: shown.has(m.month) ? 90 : 0 }} transition={spring}>
                        <path d="M3 1.5 7 5 3 8.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                      </motion.svg>
                    </span>
                  </button>
                  <Reveal open={shown.has(m.month) && loaded.has(m.month)}>
                    <div className="space-y-1 pt-0.5">{inMonth(m.month).map(rowButton)}</div>
                  </Reveal>
                </section>
              ))}
            </div>
          )}
        </div>

        <p className="mt-3 border-t pt-3 text-[11px]" style={{ borderColor: 'var(--glass-stroke)', color: 'var(--text-faint)' }}>
          <span data-journal-total>{total} page{total === 1 ? '' : 's'}</span>
          <span data-journal-save={save.failed ? 'failed' : save.saving ? 'saving' : save.waiting ? 'waiting' : save.savedAt ? 'saved' : 'idle'}>
            {save.failed ? ' · not saved yet, trying again…' : save.saving ? ' · saving…' : save.waiting ? ' · unsaved'
              : save.savedAt ? ` · saved ${new Date(save.savedAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}` : ''}
          </span>
          <Link href="/review/week" className="mt-1 block hover:underline" style={{ color: 'var(--text-dim)' }} data-week-report-link>
            The week on one page (report, PDF)
          </Link>
        </p>
      </aside>

      {/* ------------------------------------------------------------- page */}
      {open === null ? (
        <div className="glass lg-card grid place-items-center rounded-[calc(24px*var(--rk))] p-10 text-center lg:h-full">
          <div>
            <p className="text-[15px] font-medium">Nothing open</p>
            <p className="mt-1.5 max-w-sm text-[13px]" style={{ color: 'var(--text-dim)' }}>
              This is the part of the journal that is not about a single trade — an idea
              half-formed, a summary of a bad week, something noticed on Tuesday that has no
              trade attached to it yet.
            </p>
          </div>
        </div>
      ) : (
        <motion.article ref={rise} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={spring} key={open.id}
          className="glass lg-card flex flex-col rounded-[calc(24px*var(--rk))] p-7 lg:h-full">
          {/*
            Explicit keys on the direct children.

            Framer forwards children straight through, so React sees them as a
            keyed list rather than as static JSX and warns about every one of
            them. Naming them is cheaper than fighting about whose job it is.
          */}
          <div key="head" className="mb-5 flex shrink-0 flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 flex-1">
              <input
                value={open.title}
                onChange={(e) => patch(open.id, { title: e.target.value })}
                placeholder="Give the page a name…"
                className="w-full bg-transparent text-[24px] font-semibold tracking-tight outline-none
                  placeholder:text-[color:var(--text-faint)]"
                style={{ color: 'var(--text)' }}
              />
              <p className="mt-1 flex flex-wrap items-center gap-x-3 text-[12px]"
                style={{ color: 'var(--text-faint)' }}>
                <span>{longDate(open.day)}</span>
                <input
                  type="date" required
                  value={open.day}
                  onChange={(e) => e.target.value && patch(open.id, { day: e.target.value })}
                  title="Change the date this page is about" aria-label="The date this page is about"
                  className="rounded-full bg-[var(--glass-fill)] px-2.5 py-0.5 text-[11.5px] tabular-nums outline-none" style={{ color: 'var(--text-dim)' }}
                />
                {/*
                  The link across to the day. The daily review keeps its
                  structured questions because those get plotted against
                  adherence; this is the free-form half. Neither absorbs the
                  other, they just know about each other.
                */}
                <Link href={`/day?day=${open.day}`} className="underline underline-offset-2">
                  {onThisDay.length > 0 ? 'Open that day’s review' : 'Open that day'}
                </Link>
                <RingNote day={open.day} />
              </p>
            </div>
          </div>

          <DayStrip key="strip" trades={onThisDay} noTrade={days[open.day]?.noTrade ?? undefined} />

          {/* The writing takes the page; beside it, what to write about and the page in numbers. */}
          <div key="body" className="flex min-h-0 flex-col gap-5 lg:flex-1 lg:flex-row">
            <div className="flex min-h-0 min-w-0 flex-col lg:flex-1">
              <RichText
                value={open.body}
                onChange={(body) => patch(open.id, { body })}
                onAddImage={() => fileRef.current?.click()}
                toolbarIn={tools}
                placeholder="Write."
              />
            </div>
            <PageSide page={open} trades={onThisDay.length}
              onInsert={(html) => patch(open.id, { body: `${open.body}${html}` })} />
          </div>

          <input
            key="file"
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void addImage(f);
              e.target.value = '';
            }}
          />
        </motion.article>
      )}

      </div>
      {/* -------------------------------------------------------- templates */}
      <Overlay
        open={picking}
        onClose={() => setPicking(false)}
        surface="color-mix(in srgb, var(--bg-raised) 97%, transparent)"
        className="w-[min(56rem,calc(100vw-2rem))] max-h-[calc(100vh-2rem)]
          overflow-y-auto rounded-[calc(24px*var(--rk))] p-6"
      >
        <h2 className="text-[17px] font-semibold">Start a page</h2>
        <p className="mt-1 text-[12px]" style={{ color: 'var(--text-dim)' }}>
          A shape to write into, or nothing at all. Every one of these is editable down
          to a blank page.
        </p>
        <div className="mt-4 space-y-4" data-template-groups>
          {[...new Set(TEMPLATES.map((t) => t.group))].map((g) => (
            <section key={g}>
              <h3 className="mb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.08em]" style={{ color: 'var(--text-faint)' }}>{g}</h3>
              <div className="grid gap-2 sm:grid-cols-2">
                {TEMPLATES.filter((t) => t.group === g).map((t) => (
                  <motion.button
                    key={t.key}
                    type="button"
                    onClick={() => void startPage(t.key)}
                    whileTap={press}
                    transition={spring}
                    data-template={t.key}
                    className="block w-full rounded-[calc(14px*var(--rk))] border px-3.5 py-2.5 text-left transition-colors hover:border-[rgb(var(--accent)/0.5)]"
                    style={{ borderColor: 'var(--glass-stroke)', background: 'var(--glass-fill)' }}
                  >
                    <span className="block text-[13px] font-medium">{t.label}</span>
                    <span className="mt-0.5 block text-[11px] leading-snug" style={{ color: 'var(--text-faint)' }}>
                      {t.hint}
                    </span>
                  </motion.button>
                ))}
              </div>
            </section>
          ))}
        </div>
        <div className="mt-5 flex justify-end">
          <Button onClick={() => setPicking(false)}>Cancel</Button>
        </div>
      </Overlay>
    </div>
  );
}

/* ─────────────── beside the page: what to write about, and the page in numbers ─────────────── */

const PROMPTS: Record<string, string[]> = {
  'The market': [
    'What was the higher-timeframe story?', 'Where was the liquidity, and was it taken?', 'Did the news change anything?',
    'Was the open in premium or discount?',
  ],
  'My trading': [
    'Did I follow my plan to the letter?', 'Which rule was hardest to keep today?', 'What did I hesitate on, and why?',
    'Where did I enter early or late?', 'Would I take this trade again, exactly the same?',
  ],
  'The mind': [
    'How did I feel before the first trade?', 'What did I tell myself after a loss?', 'When did I want to do something I should not?',
    'What am I proud of today, money aside?',
  ],
  'Going forward': [
    'One thing to keep doing', 'One thing to stop doing', 'What I will practise next session', 'A question to answer with data',
  ],
};
const esc = (t: string) => t.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c] as string));

function PageSide({ page, trades, onInsert }: { page: JournalPage; trades: number; onInsert: (html: string) => void }) {
  const [group, setGroup] = useState<string>(Object.keys(PROMPTS)[0]);
  const words = page.plain.trim() ? page.plain.trim().split(/\s+/).length : 0;
  const used = new Set([...page.body.matchAll(/<h3>(.*?)<\/h3>/g)].map((m) => m[1]));
  const stamp = new Date().toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  const label = 'text-[10px] font-semibold uppercase tracking-[0.08em]';
  return (
    <aside className="flex shrink-0 flex-col gap-4 lg:w-[17rem] lg:overflow-y-auto lg:border-l lg:pl-5" style={{ borderColor: 'var(--glass-stroke)' }} data-page-side>
      <div>
        <div className={label} style={{ color: 'var(--text-faint)' }}>Write about</div>
        <div data-groove className="mt-2 grid grid-cols-2 gap-1" role="tablist">
          {Object.keys(PROMPTS).map((g) => (
            <button key={g} type="button" role="tab" aria-selected={group === g} onClick={() => setGroup(g)}
              className="ui-chip relative" style={{ zIndex: group === g ? 1 : undefined }}>
              {group === g && <LensPill id="page-prompts" transition={springSnappy} />}
              <span className="relative">{g}</span>
            </button>
          ))}
        </div>
        <ul className="mt-2 space-y-1" data-page-prompts>
          {PROMPTS[group].map((q) => (
            <li key={q}>
              <button type="button" disabled={used.has(esc(q))} onClick={() => onInsert(`<h3>${esc(q)}</h3><p><br></p>`)}
                title="Add it to the page as a heading" data-page-prompt
                className="group flex w-full items-start gap-2 rounded-[calc(10px*var(--rk))] px-2 py-1.5 text-left text-[12.5px] leading-snug transition-colors hover:bg-[var(--glass-fill-strong)] disabled:opacity-45">
                <span className="mt-px text-[11px]" style={{ color: 'rgb(var(--accent))' }}>{used.has(esc(q)) ? '✓' : '+'}</span>
                <span>{q}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>

      <div>
        <div className={label} style={{ color: 'var(--text-faint)' }}>Add</div>
        <div className="mt-2 grid grid-cols-2 gap-1.5">
          {[
            ['Time stamp', `<p><b>${stamp}</b> — </p>`],
            ['Checklist', '<p>☐ </p><p>☐ </p><p>☐ </p>'],
            ['Lesson', '<blockquote>Lesson: </blockquote><p><br></p>'],
            ['Divider', '<hr><p><br></p>'],
          ].map(([l, html]) => (
            <button key={l} type="button" onClick={() => onInsert(html)}
              className="ui-btn ui-raw hover:border-[rgb(var(--accent)/0.5)]" data-variant="ghost" data-size="small"
              style={{ borderColor: 'var(--glass-stroke)', background: 'var(--glass-fill)', color: 'var(--text-dim)' }}>{l}</button>
          ))}
        </div>
      </div>

      <div className="mt-auto grid grid-cols-3 gap-1.5 text-center" data-page-numbers>
        {[[words, 'words'], [Math.max(words ? 1 : 0, Math.round(words / 200)), 'min read'], [trades, trades === 1 ? 'trade' : 'trades']].map(([n, l]) => (
          <div key={String(l)} className="rounded-[calc(10px*var(--rk))] py-1.5" style={{ background: 'var(--glass-fill)' }}>
            <div className="text-[15px] font-semibold tabular-nums">{n}</div>
            <div className="text-[10px]" style={{ color: 'var(--text-faint)' }}>{l}</div>
          </div>
        ))}
      </div>
    </aside>
  );
}

/*
  Whether this page closes its day's Journal ring (Process and Consistency): every trading day needs a page
  or the day's review. Said on the page itself, so a page dated on a weekend or a holiday — outside the
  rings — is never a silent mystery.
*/
function RingNote({ day }: { day: string }) {
  const [r, setR] = useState<{ tradingDay: boolean; holiday: string | null; rings: Record<string, string> } | null>(null);
  useEffect(() => {
    let live = true;
    // A moment after the page is created or re-dated, once it is saved.
    const id = window.setTimeout(() => {
      void fetch(`/api/consistency?today=${day}&from=${day}`).then((x) => (x.ok ? x.json() : null))
        .then((j) => { if (live && j?.today) setR(j.today); }).catch(() => {});
    }, 900);
    return () => { live = false; window.clearTimeout(id); };
  }, [day]);
  if (!r) return null;
  const off = !r.tradingDay;
  return (
    <span className="rounded-full border px-2 py-0.5 text-[11px] font-medium no-underline" data-ring-note={off ? 'off' : r.rings.review}
      style={off ? { borderColor: 'var(--glass-stroke)', color: 'var(--text-faint)' }
        : { borderColor: 'rgb(var(--outcome-win) / 0.5)', color: 'rgb(var(--outcome-win))', background: 'rgb(var(--outcome-win) / 0.08)' }}
      title={off ? 'The rings count trading days only. A page on this date is kept, but no ring is waiting for it.' : 'Process and Consistency: a page (or the day review) closes the Journal ring for its date.'}>
      {off ? (r.holiday ? `${r.holiday}: outside the rings` : 'Weekend: outside the rings') : r.rings.review === 'done' ? '✓ Closes this day’s Journal ring' : 'Counts once saved'}
    </span>
  );
}

/** A page's day in the list: "Dec 21", with its year once that is not this one. */
function dayWords(day: string): string {
  return new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: day.slice(0, 4) === localDay().slice(0, 4) ? undefined : 'numeric' });
}
