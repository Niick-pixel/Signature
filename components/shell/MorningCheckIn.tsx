'use client';
import { MARKET_CHANGED, type MarketState } from '@/components/market/marketEvents';
import { biggerPicture } from '@/lib/marketRead';
import { askPicture } from '@/lib/glass/windowPicture';
import { dropReshape } from '@/lib/glass/dropPlayer';
import { BarGlyph } from '@/components/ui/BarButton';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { PathSummary } from '@/lib/pathSummary';
import { usePathname } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import { Collapse } from '@/components/ui/Collapse';
import { LensPill } from '@/components/glass/LensPill';
import { press, spring, springSnappy, exitQuick } from '@/lib/motion';
import { localDay } from '@/lib/day';
import { BIAS_DIRECTIONS, NEWS_LEVELS, type BiasDirection, type NewsLevel } from '@/lib/domain';
import type { DailyReview } from '@/lib/types';
import { Overlay } from '@/components/ui/Overlay';
import { Button } from '@/components/ui/Button';
import { Field, Input } from '@/components/ui/Field';
import { Choice } from '@/components/ui/Choice';
import { Scale } from '@/components/ui/Scale';
import { usePreferences } from './PreferencesProvider';
import { usePrepProgress } from '@/components/prep/ChartPrep';
import { SessionPlanTab, readPlan } from '@/components/prep/SessionPlanTab';
import { DayPlanWindow, openDayPlan } from '@/components/prep/DayPlanWindow';
import { clock12, figuresLine, isRedFolder } from '@/lib/news';
import type { Readiness } from '@/lib/readiness';
import { ReadinessPicker } from './ReadinessShape';
import { INTENTIONS, hasIntention, toggleIntention } from '@/lib/intentions';

/*
  The morning check-in.

  Four questions before the session — how you slept, how you feel, which way
  you lean and what is on the news calendar — plus the most trades you will
  take. They land in the same row as that day's review, so the Mornings panel
  reads them against the trading without anything new to learn.

  It is a prompt, never a gate: "Skip today" is always one click, nothing
  waits on it, and the board works exactly the same without it. What it does
  record is WHEN it was answered, because a morning written after the session
  is written knowing how the session went.
*/

const OPEN = 'signature:checkin-open';
const SAVED = 'signature:checkin';
const ASKED_KEY = 'signature.checkin.asked';

export type CheckInTab = 'morning' | 'chart';

/** Opens the check-in from anywhere — the title bar chip, a shortcut — optionally on the chart half. */
export function openCheckIn(tab?: CheckInTab) {
  void askPicture();
  window.dispatchEvent(new CustomEvent(OPEN, { detail: tab }));
}

const DIRECTION_ACCENT: Record<BiasDirection, string> = {
  Bullish: 'var(--outcome-win)',
  Bearish: 'var(--outcome-loss)',
  Neutral: 'var(--accent)',
};
const NEWS_ACCENT: Record<NewsLevel, string> = {
  None: 'var(--outcome-win)',
  Medium: 'var(--amber)',
  High: 'var(--outcome-loss)',
};
const NEWS_LABEL: Record<NewsLevel, string> = { None: 'Nothing major', Medium: 'Medium', High: 'High impact' };

/** Where the window's top edge lies: as high as the plan's does when it is centred, about 53rem tall. */
const TOP = 'var(--checkin-top)';

/** The plan in one line, for the chip and the confirmation. */
export function planLine(r: Pick<DailyReview, 'bias_direction' | 'trades_planned' | 'news' | 'news_note'>): string {
  const parts: string[] = [];
  if (r.bias_direction) parts.push(r.bias_direction);
  if (r.trades_planned != null) parts.push(`${r.trades_planned} max`);
  if (r.news === 'High' || r.news === 'Medium') parts.push(r.news_note || `${r.news === 'High' ? 'High-impact' : 'Medium'} news`);
  else if (r.news === 'None') parts.push('No news');
  return parts.join(' · ');
}

const readAsked = () => { try { return window.localStorage.getItem(ASKED_KEY); } catch { return null; } };
const writeAsked = (day: string) => { try { window.localStorage.setItem(ASKED_KEY, day); } catch { /* fine */ } };

/**
 * Owns the dialog. Mounted once, in the layout, so it survives tab switches
 * and asks at most once per day however many pages are visited.
 */
export function MorningCheckIn() {
  const { prefs } = usePreferences();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [day, setDay] = useState<string | null>(null);
  const [existing, setExisting] = useState<DailyReview | null>(null);
  const [tab, setTab] = useState<CheckInTab>('morning');
  // Which half is in the window, and the one going, held where it was while it fades. The tab is lit as it is pressed; its half follows once it is read.
  const [shown, setShown] = useState<CheckInTab>('morning');
  const [going, setGoing] = useState<{ tab: CheckInTab; style: React.CSSProperties } | null>(null);
  const halves = useRef<Partial<Record<CheckInTab, HTMLDivElement | null>>>({}), from = useRef<DOMRect | null>(null), asked = useRef<CheckInTab>('morning');
  const start = (t: CheckInTab) => { asked.current = t; from.current = null; setTab(t); setShown(t); setGoing(null); };
  const turn = async (t: CheckInTab) => {
    if (t === asked.current) return;
    asked.current = t; setTab(t);
    if (t === 'chart' && day) await readPlan(day);
    const half = halves.current[t === 'chart' ? 'morning' : 'chart'];
    if (asked.current !== t || !half) return;
    from.current = half.closest('[role="dialog"]')?.getBoundingClientRect() ?? null;
    setGoing({ tab: t === 'chart' ? 'morning' : 'chart', style: { position: 'absolute', top: half.offsetTop, left: `calc(50% - ${half.offsetWidth / 2}px)`, width: half.offsetWidth, height: half.offsetHeight, pointerEvents: 'none' } });
    setShown(t);
  };
  useLayoutEffect(() => {
    const was = from.current, half = halves.current[shown], left = halves.current[shown === 'chart' ? 'morning' : 'chart'];
    from.current = null;
    if (!was || !half) return;
    const panel = half.closest<HTMLElement>('[role="dialog"]');
    const still = document.documentElement.dataset.reduceMotion === 'true';
    // Turned back while it was still going: it comes back from as faded as it was.
    const mid = half.getAnimations().filter((a) => a.id === 'half'), at = mid.length ? getComputedStyle(half).opacity : 0;
    for (const a of mid) a.cancel();
    if (panel && !still) dropReshape(panel, was);
    half.animate([{ opacity: at }, { opacity: 1 }], { duration: still ? 0 : 200, delay: still || mid.length ? 0 : 80, easing: 'ease-out', fill: 'backwards', id: 'half' });
    left?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: still ? 0 : 110, easing: 'ease-out', fill: 'forwards', id: 'half' });
    const id = window.setTimeout(() => setGoing(null), still ? 0 : 110);
    return () => window.clearTimeout(id);
  }, [shown]);
  const prep = usePrepProgress();

  const [extras, setExtras] = useState<Extras>({ path: null, news: null, bigger: null });

  /*
    Kept warm. Everything the window shows — the answers so far, the Path step, today's news — is read before
    it opens, so it opens at its full size in one go. It used to open first and then grow as each arrived,
    mid-flight: the glass was built for one size, rebuilt for the next, and the drop stuttered. Read again on
    focus, after a save, and when the pointer heads for the chip, so a tap opens it at once.
  */
  useEffect(() => {
    const warm = () => { void loadBundle(localDay()); };
    const t = window.setTimeout(warm, 1200);
    const onSaved = () => { bundles.clear(); warm(); };
    window.addEventListener('focus', warm);
    window.addEventListener(SAVED, onSaved);
    window.addEventListener(MARKET_CHANGED, onSaved);
    return () => { window.clearTimeout(t); window.removeEventListener('focus', warm); window.removeEventListener(SAVED, onSaved); window.removeEventListener(MARKET_CHANGED, onSaved); };
  }, []);

  // Opened on request: always today's. A copy read in the last minute opens it at once; otherwise it is read first.
  useEffect(() => {
    const onOpen = async (e: Event) => {
      const d = localDay();
      const res = freshBundle(d) ?? await loadBundle(d, true);
      setDay(d);
      setExisting(res?.review ?? null);
      setExtras({ path: res?.path ?? null, news: res?.news ?? null, bigger: res?.bigger ?? null });
      // Asked for by name, or wherever there is still something to do.
      const asked = (e as CustomEvent<CheckInTab | undefined>).detail;
      const t = asked ?? (res?.review?.checked_in_at ? 'chart' : 'morning');
      if (t === 'chart') await readPlan(d);
      start(t);
      setOpen(true);
    };
    window.addEventListener(OPEN, onOpen);
    return () => window.removeEventListener(OPEN, onOpen);
  }, []);

  /*
    Asked once, on the first screen of a trading day — not on Saturday, not
    while a trade is being written, not once the session has already started
    (a trade logged today means the morning has passed), and never again the
    same day once answered or skipped.
  */
  useEffect(() => {
    if (!prefs.checkInPopup) return;
    if (pathname?.startsWith('/new')) return;
    const d = localDay();
    if (new Date().getDay() === 6 || readAsked() === d) return;
    let cancelled = false;
    const t = window.setTimeout(async () => {
      const res = await loadBundle(d, true);
      if (cancelled || !res) return;
      writeAsked(d);
      if (res.review?.checked_in_at || res.tradesToday > 0) return;
      setDay(d);
      setExisting(res.review);
      setExtras({ path: res.path, news: res.news, bigger: res.bigger });
      start('morning');
      setOpen(true);
    }, 900);
    return () => { cancelled = true; window.clearTimeout(t); };
  }, [prefs.checkInPopup, pathname]);

  const close = useCallback(() => {
    if (day) writeAsked(day);
    setOpen(false);
  }, [day]);
  return (<>
    {/* Today's plan, tappable: what the title bar chip opens once the morning is answered. */}
    <DayPlanWindow onEdit={(t) => openCheckIn(t)} />
    {/* The chart prep is one fixed window, as the backtest plan builder: the same size on every page, never scrolled. Its top edge is the
        morning's too, where the plan's lies when centred, so from one to the other the window only grows to its sides and down. */}
    <Overlay open={open} onClose={close} top={TOP} className={`flex max-h-[calc(100dvh-1rem-var(--checkin-top))] flex-col overflow-hidden rounded-[calc(24px*var(--rk))] pt-4 ${shown === 'chart' ? 'w-[min(86rem,calc(100vw-2rem))]' : 'w-[min(66rem,calc(100vw-2rem))]'}`}
      // Something to work through, not glance at: solid enough that the board behind stays behind.
      surface="color-mix(in srgb, var(--bg-raised) 94%, transparent)">
      {/* The two halves of the morning, in one window. */}
      {/* The width is never animated: it laid the whole plan builder out again on every frame, and every lens in it. The window has its
          new size in one step, and the glass goes there from where it was (lib/glass/dropPlayer, dropReshape). */}
      <div role="tablist" aria-label="Check-in" data-track className="mx-auto mb-3 flex w-[calc(100%-2rem)] max-w-[34rem] shrink-0 gap-1 rounded-full p-1" style={{ background: 'var(--glass-fill-strong)' }}>
        {(['morning', 'chart'] as const).map((t) => {
          const on = tab === t;
          const label = t === 'morning'
            ? `Morning${existing?.checked_in_at ? ' ✓' : ''}`
            : `Plan${prep?.planned ? ' ✓' : ''}`;
          return (
            <button key={t} type="button" role="tab" aria-selected={on} data-checkin-tab={t} onClick={() => void turn(t)}
              className="relative flex-1 rounded-full px-3 py-1.5 text-[12px] font-medium" style={{ zIndex: on ? 1 : undefined }}>
              {on && <LensPill id="checkin-tab" transition={springSnappy} />}
              <span className="relative" style={{ color: on ? 'var(--text)' : 'var(--text-dim)' }}>{label}</span>
            </button>
          );
        })}
      </div>
      {(['morning', 'chart'] as const).map((t) => (shown === t || going?.tab === t) && (
        // Its own scroll, so the tabs above stay. The plan scrolls inside itself, above its foot.
        <div key={t} ref={(el) => { halves.current[t] = el; }} data-checkin-half={t} aria-hidden={shown !== t || undefined} inert={shown !== t}
          className={t === 'chart' ? 'flex min-h-0 flex-1 flex-col' : 'min-h-0 flex-1 overflow-y-auto px-7 pb-6 pt-1'} {...(t === 'morning' && { 'data-window-scroll': '' })} style={shown === t ? undefined : going?.style}>
          {day && t === 'morning' && (
            // Keyed on the day only: saving hands the new review back up, and a
            // key that changed with it would remount the form and lose the
            // "done — now the chart" screen the save just showed.
            <CheckInForm key={day} day={day} existing={existing} path={extras.path} newsRead={extras.news} bigger={prefs.biggerPicture ? extras.bigger : null} onDone={close}
              onSaved={setExisting} onChart={() => void turn('chart')} />
          )}
          {/* The plan: the backtest's plan builder, for the live session (components/prep/SessionPlanTab). */}
          {day && t === 'chart' && <SessionPlanTab day={day} onClose={close} />}
        </div>
      ))}
    </Overlay>
  </>);
}

/** Today's news as the check-in reads it: a level, the note, and where it came from. */
interface NewsRead { level: NewsLevel | null; note: string; from: string | null; /** The day's red releases outside your session, one line each. */ outside: string[] }
interface Extras { path: PathSummary | null; news: NewsRead | null; bigger: string | null }
interface Bundle { review: DailyReview | null; tradesToday: number; path: PathSummary | null; news: NewsRead | null; bigger: string | null; at: number }

interface Release { impact: string; title: string; at: string; currency: string; forecast?: string | null; previous?: string | null }
type NewsJson = { events?: Release[]; outside?: Array<Release & { ny: number; before: boolean }>; syncedAt?: string | null; auto?: boolean; error?: string } | null;
/*
  News from the calendar, as chart prep does: the red and orange releases in your session (ForexFactory) set
  the answer and the note — still yours to change. A red one before or after it is said on its own line, and the
  day is then never answered "Nothing major".
*/
function newsOf(j: NewsJson): NewsRead | null {
  if (!j) return null;
  // The pull failed and nothing is stored for today: say so rather than guess.
  const ev = j.events ?? [], out = j.outside ?? [];
  if (!ev.length && !out.length && (j.error || !j.syncedAt)) return j.auto ? { level: null, note: '', from: 'Couldn’t reach ForexFactory just now — pick it by hand.', outside: [] } : null;
  // "High" only for an FOMC meeting — the one no-trade day (lib/news FOMC_MEETING); CPI, PPI and the rest are "Medium".
  const level: NewsLevel = [...ev, ...out].some((e) => isRedFolder(e as never)) ? 'High' : ev.length || out.length ? 'Medium' : 'None';
  return {
    level,
    note: [...ev, ...out].sort((a, b) => a.at.localeCompare(b.at)).map((e) => `${e.currency} ${e.title} ${e.at.slice(11, 16)}${figuresLine(e, true) ? ` (${figuresLine(e, true)})` : ''}`).join(', '),
    from: ev.length ? `From ForexFactory: ${ev.length} release${ev.length === 1 ? '' : 's'} in your session.` : 'From ForexFactory: nothing red or orange in your session.',
    outside: out.map((e) => `${e.before ? 'Before' : 'After'} your session: ${e.currency} ${e.title}, ${clock12(e.ny)} New York (${e.at.slice(11, 16)} your time)`),
  };
}

const bundles = new Map<string, Promise<Bundle | null>>();
const settled = new Map<string, Bundle>();
/** A copy read in the last minute, if there is one: enough to open on, read again in the background. */
function freshBundle(day: string): Bundle | null {
  const b = settled.get(day);
  if (!b || Date.now() - b.at > 60_000) return null;
  void loadBundle(day, true);
  return b;
}
/** Everything the window shows, read together (one in flight per day; `again` reads it anew). */
function loadBundle(day: string, again = false): Promise<Bundle | null> {
  const going = bundles.get(day);
  if (going && !again) return going;
  const json = (u: string) => fetch(u).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const p = (async () => {
    const [daily, path, market] = await Promise.all([json(`/api/daily?day=${day}&context=1`), json('/api/path?summary=1'), json('/api/market-reads')]);
    if (!daily) return null;
    const review = (daily as { review: DailyReview | null }).review ?? null;
    // A day already answered keeps its answer; what is red outside the session is said either way. A slow pull (ForexFactory unreachable) never
    // holds the window: it opens without it, and the next opening has it.
    const pull = json(`/api/news/session?day=${day}`).then((j) => newsOf(j as NewsJson));
    const news = await Promise.race([pull, new Promise<undefined>((r) => setTimeout(() => r(undefined), 900))]);
    const b: Bundle = { review, tradesToday: (daily as { tradesToday: number }).tradesToday ?? 0, path: path as PathSummary | null, news: news ?? null, bigger: market ? biggerPicture((market as MarketState).reads, day) : null, at: Date.now() };
    if (news === undefined) void pull.then((n) => { if (settled.get(day) === b) b.news = n; });
    settled.set(day, b);
    return b;
  })();
  bundles.set(day, p);
  return p;
}

function CheckInForm({ day, existing, path, newsRead, bigger, onDone, onSaved, onChart }: {
  day: string; existing: DailyReview | null; path: PathSummary | null; newsRead: NewsRead | null; bigger: string | null; onDone: () => void;
  onSaved: (r: DailyReview) => void; onChart: () => void;
}) {
  const [sleep, setSleep] = useState(existing?.sleep_hours?.toString() ?? '');
  const [mind, setMind] = useState<number | null>(existing?.state_of_mind ?? null);
  const [direction, setDirection] = useState<BiasDirection | null>(existing?.bias_direction ?? null);
  const [why, setWhy] = useState(existing?.bias ?? '');
  // News from the calendar, read before the window opened (loadBundle): a day already answered is left as it was.
  const fromCal = existing?.news == null ? newsRead : null;
  const [news, setNews] = useState<NewsLevel | null>(existing?.news ?? fromCal?.level ?? null);
  const [newsNote, setNewsNote] = useState(existing?.news_note || fromCal?.note || '');
  const newsFrom = fromCal?.from ?? null;
  const [max, setMax] = useState(existing?.trades_planned?.toString() ?? '');
  const [workingOn, setWorkingOn] = useState(existing?.working_on ?? '');
  const [ready, setReady] = useState<Readiness>(existing?.readiness ?? {});
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState<DailyReview | null>(null);

  const num = (v: string) => (v.trim() === '' ? null : Number(v));

  async function save() {
    setSaving(true);
    const res = await fetch('/api/daily', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        day, check_in: true,
        sleep_hours: num(sleep), state_of_mind: mind, bias_direction: direction, bias: why,
        news, news_note: news === 'None' ? '' : newsNote, trades_planned: num(max),
        working_on: workingOn.trim(), readiness: ready,
      }),
    });
    setSaving(false);
    if (!res.ok) return;
    const saved = await res.json() as DailyReview;
    window.dispatchEvent(new CustomEvent(SAVED, { detail: saved }));
    setDone(saved);
    onSaved(saved);
  }

  const when = new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';

  return (
    <AnimatePresence mode="wait" initial={false}>
      {done ? (
        <motion.div key="done" data-checkin-done
          initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} transition={spring}
          className="py-6 text-center">
          <motion.div
            initial={{ scale: 0.4, rotate: -30 }} animate={{ scale: 1, rotate: 0 }}
            transition={{ type: 'spring', stiffness: 420, damping: 16 }}
            className="mx-auto mb-4 grid size-12 place-items-center rounded-full"
            style={{ background: 'rgb(var(--outcome-win) / 0.14)', color: 'rgb(var(--outcome-win))' }}
          >
            <svg width="22" height="22" viewBox="0 0 20 20" fill="none" aria-hidden>
              <path d="M5 10.5l3.2 3.2L15 7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </motion.div>
          <h2 className="text-[18px] font-semibold tracking-tight">Checked in</h2>
          <p className="mt-1.5 text-[13px]" style={{ color: 'var(--text-dim)' }}>
            {planLine(done) || 'Written before the session.'}
          </p>
          {/* The four questions are the quick half; the chart is the rest. */}
          <p className="mx-auto mt-5 max-w-[24rem] text-[12px] leading-relaxed" style={{ color: 'var(--text-faint)' }}>
            Next, the chart: six short steps, ticks and taps — mark each thing on your chart and move on.
          </p>
          <div className="mt-4 flex justify-center gap-2">
            <Button variant="primary" onClick={onChart} data-checkin-to-prep>Prep the chart</Button>
            <Button onClick={onDone}>Later</Button>
          </div>
        </motion.div>
      ) : (
        <motion.div key="form" exit={{ opacity: 0, scale: 0.98, transition: exitQuick }} transition={spring}>
          <div className="mb-4 flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
            <h2 className="text-[20px] font-semibold tracking-tight">{greeting}</h2>
            <p className="text-[12.5px]" style={{ color: 'var(--text-dim)' }}>
              {when} · before the session. Written now these mean something; written tonight they don&rsquo;t.
            </p>
            {/* The last market read, only shown: it never fills the bias below. */}
            {bigger && <p className="basis-full text-[12.5px]" style={{ color: 'var(--text-faint)' }} data-bigger-picture>{bigger}</p>}
          </div>

          {/* Two columns: the whole morning on one screen, nothing to scroll for. */}
          <div className="grid gap-x-8 gap-y-4 lg:grid-cols-2" data-checkin-columns>
            <div className="min-w-0 space-y-4">
              {/* The Path first: the step I am on and the one thing to do next. */}
              {path?.step && (
                <div data-checkin-path className="signature-path-active glass rounded-[calc(18px*var(--rk))] px-4 py-3"
                  style={{ borderColor: 'rgb(var(--accent) / 0.45)' }}>
                  <div className="text-[10px] font-medium uppercase tracking-[0.08em]" style={{ color: 'rgb(var(--accent))' }}>
                    Step {path.step.index} of {path.total} · {path.step.title}
                  </div>
                  <p className="mt-1 text-[13px] leading-snug">{path.step.nextAction}</p>
                  <div className="mt-2.5">
                    <Input placeholder="Today I’m working on…" aria-label="Today I'm working on" data-checkin-working-on
                      value={workingOn} onChange={(e) => setWorkingOn(e.target.value)} />
                  </div>
                </div>
              )}
              <Field label={path?.step ? 'Or tap an intention' : 'Today I’m working on'} group>
                <div data-groove className="flex flex-wrap gap-1.5" data-checkin-intentions>
                  {INTENTIONS.map((x) => {
                    const on = hasIntention(workingOn, x);
                    return (
                      <button key={x} type="button" aria-pressed={on} onClick={() => setWorkingOn((w) => toggleIntention(w, x))}
                        className="ui-chip"
                        style={{ borderColor: on ? 'rgb(var(--accent) / 0.7)' : 'var(--glass-stroke)', background: on ? 'rgb(var(--accent) / 0.16)' : 'var(--glass-fill)', color: on ? 'rgb(var(--accent))' : 'var(--text-dim)' }}>
                        {x}
                      </button>
                    );
                  })}
                </div>
              </Field>
              <Field label="Bias" group>
                <Choice name="Bias direction" value={direction} onChange={setDirection}
                  options={BIAS_DIRECTIONS} accentFor={(d) => DIRECTION_ACCENT[d]} />
                <div className="mt-2">
                  <Input placeholder="Why, in a line — daily into the weekly FVG, expecting a London sweep…"
                    aria-label="Why" value={why} onChange={(e) => setWhy(e.target.value)} />
                </div>
              </Field>
            </div>
            <div className="min-w-0 space-y-4">
              <div className="grid grid-cols-[6rem_6rem_1fr] gap-3">
                <Field label="Slept">
                  <Input type="number" step="0.5" min="0" max="24" placeholder="hours" aria-label="Hours slept"
                    value={sleep} onChange={(e) => setSleep(e.target.value)} />
                </Field>
                <Field label="Most trades">
                  <Input type="number" step="1" min="0" placeholder="—" aria-label="Most trades today"
                    value={max} onChange={(e) => setMax(e.target.value)} />
                </Field>
                <Scale value={mind} onChange={setMind} label="State of mind" hint="1 rattled, 5 clear." />
              </div>
              <Field label="Ready to trade?" hint="Tap what fits, skip what doesn’t. It stops nothing." group>
                <ReadinessPicker value={ready} onChange={setReady} />
              </Field>
              <Field label="News today" group>
                <Choice name="News today" value={news} onChange={setNews} options={NEWS_LEVELS}
                  accentFor={(n) => NEWS_ACCENT[n]} labelFor={(n) => NEWS_LABEL[n]} />
                {newsFrom && <p className="mt-1.5 text-[11px]" style={{ color: 'var(--text-faint)' }} data-news-auto>{newsFrom}</p>}
                {newsRead?.outside.map((line) => (
                  <p key={line} className="mt-1.5 flex items-center gap-1.5 text-[12px] font-medium" data-news-outside>
                    <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: 'rgb(var(--outcome-loss))' }} />{line}
                  </p>
                ))}
                <AnimatePresence initial={false}>
                  {(news === 'Medium' || news === 'High') && (
                    <Collapse key="news-note">
                      <div className="pt-2">
                        <Input placeholder="What and when — CPI 8:30, FOMC 14:00" aria-label="Which news"
                          value={newsNote} onChange={(e) => setNewsNote(e.target.value)} />
                      </div>
                    </Collapse>
                  )}
                </AnimatePresence>
              </Field>
            </div>
          </div>

          <div className="mt-5 flex items-center gap-3">
            <Button variant="primary" onClick={save} disabled={saving}>
              {saving ? 'Saving…' : existing?.checked_in_at ? 'Update the morning' : 'Start the session'}
            </Button>
            <Button onClick={onDone}>{existing?.checked_in_at ? 'Close' : 'Skip today'}</Button>
            {existing?.checked_in_at && (
              <span className="ml-auto text-[11px]" style={{ color: 'var(--text-faint)' }}>
                Checked in at {new Date(existing.checked_in_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </span>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/**
 * The title bar's view of this morning: an invitation until answered, then
 * the plan in a few words — the thing worth glancing at before an entry.
 */
export function CheckInChip() {
  const [review, setReview] = useState<DailyReview | null | undefined>(undefined);

  useEffect(() => {
    let alive = true;
    fetch(`/api/daily?day=${localDay()}`).then((r) => r.json()).then((r) => { if (alive) setReview(r); })
      .catch(() => { if (alive) setReview(null); });
    const onSaved = (e: Event) => setReview((e as CustomEvent<DailyReview>).detail);
    window.addEventListener(SAVED, onSaved);
    return () => { alive = false; window.removeEventListener(SAVED, onSaved); };
  }, []);

  const prep = usePrepProgress();
  if (review === undefined) return null;
  const done = !!review?.checked_in_at;
  const chart = prep?.planned ? 'plan ✓' : null;
  // Short enough to read at a glance; the releases themselves are in the plan it opens.
  const line = done ? [planLine({ ...review!, news_note: '' }), chart].filter(Boolean).join(' · ') : '';

  return (
    <motion.button
      type="button"
      data-checkin-chip={done ? 'done' : 'todo'}
      // Answered: today's plan, its scenarios a tap from a trade. Not yet: the check-in.
      onClick={() => (done ? openDayPlan() : openCheckIn())}
      onPointerEnter={() => { if (!done) void loadBundle(localDay()); }}
      whileTap={press}
      initial={{ opacity: 0, y: -4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={spring}
      title={done ? `${planLine(review!) || 'Checked in'}. Today’s plan — tap a scenario to trade it (M for the morning, P for the chart)` : 'Four questions, then the chart, before the session (M)'}
      className="bar-ctl min-w-0 max-w-[24rem] justify-center" style={{ flexShrink: 1 }} data-bar="window" data-on={done ? undefined : ''}
    >
      <BarGlyph kind="window" />
      {done ? (
        <svg width="12" height="12" viewBox="0 0 20 20" fill="none" aria-hidden style={{ color: 'rgb(var(--outcome-win))' }}>
          <path d="M5 10.5l3.2 3.2L15 7" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      ) : (
        <span className="relative flex size-2">
          <span className="checkin-ping absolute inset-0 rounded-full" style={{ background: 'rgb(var(--accent))' }} />
          <span className="relative size-2 rounded-full" style={{ background: 'rgb(var(--accent))' }} />
        </span>
      )}
      <span className="min-w-0 truncate py-0.5 leading-[1.4]">{done ? (line || 'Checked in') : 'Morning check-in'}</span>
    </motion.button>
  );
}
