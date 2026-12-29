'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/Button';
import { Segmented } from '@/components/ui/Segmented';
import { usePreferences } from '@/components/shell/PreferencesProvider';
import { fetchOlder, ReplayChart, type Drawing, type DrawingState, type ReplayChartHandle, type PriceMark } from './ReplayChart';
import { DecisionPanel, type Step1 } from './DecisionPanel';
import { ReplayHome, type Overview } from './ReplayHome';
import { BARS_LABEL, TIMEFRAMES, TIMEFRAME_LABEL, bucketStart, type Bar, type Timeframe } from '@/lib/bars/bars';
import {
  checkOrder, closePosition, ENTRY_TYPE_LABEL, freshPosition, nextIndex, positionAt, resultOf, stepPosition,
  type EntryType, type Order, type PositionState,
} from '@/lib/bars/sim';
import { BACKTEST, BACKTEST_REASON } from '@/lib/domain';
import { noBiasCap, type ReplayContext, type ReplayDay, type ReplayScenarios } from '@/lib/replay';
import { BlindPlanBuilder, CloseDayDialog, replayCards } from '@/components/replay/ReplayPlan';
import { DECISION_LABEL, gradeV2, lockDecision, sessionAtNy, type Decision } from '@/lib/decision';
import { utcOffsetLabel, utcToWall } from '@/lib/traderZone';
import { shortcutAllowed } from '@/lib/keys';
import { JOURNAL_CHANGED } from '@/lib/freshness';
import { nyOffsetMinutes } from '@/lib/bars/bars';

/*
  The Replay: a trading day you haven't seen, played forward from 07:00 New York with ten days of history
  behind it. No date on screen until it ends — it's "Session #37". Plan first, then Play. There is no
  going back. D stops the clock and asks Step 1; Take places the order by clicks; the bars fill it (stop
  first, gaps at the open, no spread); the trade is logged as a backtest like any other, and its Step 2
  waits until the session is over (Step 2 shows the date).
*/

const MIN = 60_000;
const SPEEDS = ['1', '2', '5', '10', '30'] as const;
type Speed = (typeof SPEEDS)[number];
const TF_NAME: Record<Timeframe, string> = { '1m': '1 min', '5m': '5 min', '15m': '15 min', '1h': '1 hour', '4h': '4 hour' };

/** The session's plan as a replay day (048), without its date until the session ends. */
interface BlindDay { id: string; sequence: number; context: ReplayContext; scenarios: ReplayScenarios; closed: boolean }
interface SessionView { id: string; number: number; replayDay: BlindDay | null; cursor: number; tf: Timeframe; drawings: Drawing[]; ended: boolean; day: string | null; held: { tradeId: string; order: Order } | null; open: number; end: number }
interface SessionTrade { id: string; decision: string | null; direction: string; r: number | null; exitReason: string | null; outcomeWritten: boolean; date: string; plan_scenario: string | null }
interface Placing { step1: Step1; at: number; override: boolean; type: EntryType | null; entry: number | null; stop: number | null; target: number | null }
interface Held { tradeId: string; order: Order; state: PositionState }

const faint = { color: 'var(--text-faint)' } as const;
const dim = { color: 'var(--text-dim)' } as const;
const card = { borderColor: 'var(--glass-stroke)', background: 'var(--panel)' } as const;
/** Over candles a card needs a near-solid ground, or the chart reads through the text. */
const solid = 'color-mix(in srgb, var(--bg-raised, var(--bg)) 94%, transparent)';
const pad = (n: number) => String(n).padStart(2, '0');
const wallClock = (t: number) => { const d = utcToWall(t); return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`; };
const wallStamp = (t: number) => utcToWall(t).toISOString().slice(0, 16);
const nyMinutes = (t: number) => { const d = new Date(t + nyOffsetMinutes(t) * MIN); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
/** The New York calendar day of the session (for the builder's NY-time labels only; never shown). */
const nyDay = (open: number) => new Date(open + nyOffsetMinutes(open) * MIN).toISOString().slice(0, 10);
const signedR = (r: number) => `${r > 0 ? '+' : ''}${r.toFixed(2)}R`;

export function ReplayScreen() {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [days, setDays] = useState(0);
  const [session, setSession] = useState<SessionView | null>(null);
  const [bars, setBars] = useState<Bar[] | null>(null);
  const [trades, setTrades] = useState<SessionTrade[]>([]);
  const [fullDay, setFullDay] = useState<ReplayDay | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(() => {
    void fetch('/api/replay-session').then((r) => r.json()).then(setOverview).catch(() => setError('Could not read the Replay.'));
    void fetch('/api/market-bars').then((r) => r.json()).then((j) => setDays(j.tradingDays ?? 0)).catch(() => {});
  }, []);
  useEffect(() => { refresh(); }, [refresh]);

  const load = useCallback(async (id: string) => {
    setError(null);
    const r = await fetch(`/api/replay-session/${id}`).catch(() => null);
    const j = await r?.json().catch(() => null);
    if (!r?.ok || !j) { setError(j?.error ?? 'Could not open the session.'); return; }
    setBars(j.bars); setTrades(j.trades); setFullDay(j.replayDay ?? null); setSession(j.session);
  }, []);

  const start = useCallback(async () => {
    setError(null);
    const r = await fetch('/api/replay-session', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'start' }) }).catch(() => null);
    const j = await r?.json().catch(() => null);
    if (!r?.ok || !j) { setError(j?.error ?? 'Could not start a session.'); return; }
    await load(j.id);
  }, [load]);

  const home = () => { setSession(null); setBars(null); setOverview(null); refresh(); };
  if (session && bars) return <Session key={session.id} initial={session} bars={bars} initialTrades={trades} initialDay={fullDay} onHome={home} onNew={() => { setSession(null); setBars(null); void start(); }} />;
  return <div className="h-full overflow-y-auto"><ReplayHome overview={overview} days={days} error={error} onStart={start} onOpen={load} onChanged={refresh} /></div>;
}

function Session({ initial, bars, initialTrades, initialDay, onHome, onNew }: { initial: SessionView; bars: Bar[]; initialTrades: SessionTrade[]; initialDay: ReplayDay | null; onHome: () => void; onNew: () => void }) {
  const { prefs } = usePreferences();
  const limit = prefs.decisionSeconds ?? 40;
  const [s, setS] = useState(initial);
  const [trades, setTrades] = useState(initialTrades);
  const cursorRef = useRef(initial.cursor);
  const [cursor, setCursor] = useState(initial.cursor);
  const [tf, setTf] = useState<Timeframe>(initial.tf);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<Speed>('2');
  const [deciding, setDeciding] = useState<number | null>(null);
  const [placing, setPlacing] = useState<Placing | null>(null);
  const [held, setHeld] = useState<Held | null>(null);
  const heldRef = useRef<Held | null>(null);
  const blindDay = s.replayDay;
  const planned = blindDay != null;
  const [ending, setEnding] = useState(false);
  const [ended, setEnded] = useState<{ day: string; trades: SessionTrade[]; replayDay: ReplayDay | null } | null>(
    initial.ended && initial.day ? { day: initial.day, trades: initialTrades, replayDay: initialDay } : null);
  const [msg, setMsg] = useState<string | null>(null);
  const [marks, setMarks] = useState<DrawingState>({ count: 0, picked: false, drawing: false });
  const chart = useRef<ReplayChartHandle>(null);
  const loadOlder = useCallback(() => fetchOlder(`/api/replay-session/${initial.id}?older=1`), [initial.id]);
  const sinceSave = useRef(0);

  const patch = useCallback((body: Record<string, unknown>) => {
    void fetch(`/api/replay-session/${s.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), keepalive: true });
  }, [s.id]);
  const post = useCallback(async (body: Record<string, unknown>) => {
    const r = await fetch(`/api/replay-session/${s.id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { ok: r.ok, j: await r.json() };
  }, [s.id]);

  /* ---------- the plan: the existing builder, locked as this session's replay day ---------- */

  const [showPlan, setShowPlan] = useState(true);
  const lockPlan = useCallback(async (plan: { context: ReplayContext; scenarios: ReplayScenarios }): Promise<string | null> => {
    const { ok, j } = await post({ action: 'plan', ...plan }).catch(() => ({ ok: false, j: { error: 'Could not lock the plan.' } }));
    if (!ok) return j.error ?? 'Could not lock the plan.';
    setS(j as SessionView);
    setPlaying(true);
    return null;
  }, [post]);

  /* ---------- the position on the bars ---------- */

  const recordFill = useCallback(async (h: Held) => {
    const res = resultOf(h.order, h.state);
    if (!res) return;
    const { ok, j } = await post({ action: 'fill', tradeId: h.tradeId, fill: {
      entry: res.entry, stop: h.order.stop, target: h.order.target, entryTime: wallClock(res.entryAt), exitTime: wallClock(res.exitAt),
      exit: res.exit, r: res.r, exitReason: res.reason === 'Manual' ? null : res.reason,
      mfePoints: res.mfePoints, maePoints: res.maePoints, mfeR: res.mfeR, maeR: res.maeR, reached1R: res.reached1R, maxR: res.maxR,
    } });
    if (ok) setTrades(j.trades);
    setMsg(`${h.order.side} closed: ${res.reason === 'TP' ? 'target' : res.reason === 'SL' ? 'stop' : res.reason === 'Time' ? 'the session ended' : 'by hand'} · ${signedR(res.r)} · MFE ${res.mfeR}R · MAE ${res.maeR}R`);
  }, [post]);

  const setHeldBoth = (h: Held | null) => { heldRef.current = h; setHeld(h); };
  const marksOf = (o: Order): PriceMark[] => [{ key: 'entry', value: o.entry }, { key: 'stop', value: o.stop }, { key: 'target', value: o.target }];

  // Picking a session up with a trade on: where it stands follows from the bars seen, so nothing is lost by leaving.
  const resumed = useRef(false);
  useEffect(() => {
    if (resumed.current) return;
    resumed.current = true;
    const kept = initial.held;
    const t = kept ? initialTrades.find((x) => x.id === kept.tradeId) : null;
    if (!kept || !t || initial.ended) return;
    if (t.r != null) { patch({ held: null }); return; }
    const h = { ...kept, state: positionAt(kept.order, bars, cursorRef.current) };
    if (h.state.status === 'closed') { patch({ held: null }); void recordFill(h); }
    else if (h.state.status === 'cancelled') { patch({ held: null }); setMsg(h.state.cancelled); }
    else setHeldBoth(h);
  }, [initial, initialTrades, bars, patch, recordFill]);
  // Its lines, once the chart is up.
  const onReady = () => { const h = heldRef.current; if (h) chart.current?.setMarks(marksOf(h.order)); };

  // Leaving the page or closing the app keeps the minute.
  useEffect(() => {
    const keep = () => { if (planned) patch({ cursor: cursorRef.current }); };
    window.addEventListener('pagehide', keep);
    return () => { window.removeEventListener('pagehide', keep); keep(); };
  }, [patch, planned]);

  /* ---------- stepping ---------- */

  const endSession = useCallback(async () => {
    setPlaying(false);
    const h = heldRef.current;
    if (h && (h.state.status === 'open' || h.state.status === 'pending')) {
      const i = nextIndex(bars, cursorRef.current) - 1;
      const last = bars[Math.max(0, i)];
      const next = { ...h, state: closePosition(h.order, h.state, last.t, last.c, 'Time') };
      setHeldBoth(null);
      if (next.state.status === 'closed') await recordFill(next);
    }
    patch({ cursor: cursorRef.current, held: null });
    const { ok, j } = await post({ action: 'end' });
    if (ok) { setEnded({ day: j.session.day, trades: j.trades, replayDay: j.replayDay ?? null }); setS(j.session); }
  }, [bars, patch, post, recordFill]);

  /** One minute forward. False when the session is over. */
  const step = useCallback((): boolean => {
    const i = nextIndex(bars, cursorRef.current);
    if (i >= bars.length || bars[i].t >= s.end) return false;
    const b = bars[i];
    cursorRef.current = b.t + MIN;
    const h = heldRef.current;
    if (h && (h.state.status === 'open' || h.state.status === 'pending') && b.t >= h.order.placedAt) {
      const state = stepPosition(h.order, h.state, b);
      const next = { ...h, state };
      if (state.status === 'closed') { setHeldBoth(null); patch({ cursor: cursorRef.current, held: null }); void recordFill(next); chart.current?.setMarks([]); }
      else if (state.status === 'cancelled') { setHeldBoth(null); patch({ cursor: cursorRef.current, held: null }); chart.current?.setMarks([]); setMsg(state.cancelled); }
      else setHeldBoth(next);
    }
    return true;
  }, [bars, s.end, recordFill, patch]);

  const advance = useCallback((n: number) => {
    let moved = false;
    for (let k = 0; k < n; k++) { if (!step()) { void endSession(); break; } moved = true; }
    if (!moved) return;
    setCursor(cursorRef.current);
    chart.current?.advance();
    sinceSave.current += n;
    // Playing, every fifteen minutes is enough; a step by hand is kept at once.
    if (sinceSave.current >= 15 || !playing) { sinceSave.current = 0; patch({ cursor: cursorRef.current }); }
  }, [step, endSession, patch, playing]);

  /** To the close of the candle forming on the timeframe shown. */
  const nextCandle = () => {
    const startOf = bucketStart(cursorRef.current - MIN, tf);
    let n = 0;
    for (let i = nextIndex(bars, cursorRef.current); i < bars.length && bucketStart(bars[i].t, tf) === startOf; i++) n++;
    advance(Math.max(1, n));
  };

  /** Straight to the bell: the minutes in between are played, just not watched. */
  const bell = s.open + 150 * MIN;
  const skipToBell = () => advance(Math.max(1, nextIndex(bars, bell) - nextIndex(bars, cursorRef.current)));

  useEffect(() => {
    if (!playing || deciding != null || placing) return;
    const id = window.setInterval(() => advance(1), 1000 / Number(speed));
    return () => window.clearInterval(id);
  }, [playing, speed, deciding, placing, advance]);

  const pause = () => { setPlaying(false); patch({ cursor: cursorRef.current }); };
  const decide = () => { if (ended || placing || deciding != null || !planned) return; pause(); setMsg(null); setDeciding(Date.now()); };

  // Ctrl+Z on the chart, not while typing (shortcutAllowed turns every Ctrl key down, so it is asked here).
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.key.toLowerCase() !== 'z' || el?.closest?.('input, textarea, [contenteditable]') || document.querySelector('[role="dialog"]') || !marks.count) return;
      e.preventDefault(); chart.current?.undoDrawing();
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [marks.count]);

  // Keys: Space plays and pauses, → steps a minute, D decides.
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (!shortcutAllowed(e)) return;
      // The drawings: Delete takes away the one picked, Esc drops the one being drawn, Ctrl+Z the last one made.
      if ((e.key === 'Delete' || e.key === 'Backspace') && (marks.picked || marks.drawing)) { e.preventDefault(); chart.current?.removePicked(); return; }
      if (e.key === 'Escape' && marks.drawing) { e.preventDefault(); e.stopPropagation(); chart.current?.removePicked(); return; }
      if (!planned && !ended && (e.key === 'c' || e.key === 'C')) { e.preventDefault(); setShowPlan((v) => !v); return; }
      if (e.key === 'd' || e.key === 'D') { e.preventDefault(); decide(); }
      else if (e.key === ' ' && planned && !ended && deciding == null && !placing) { e.preventDefault(); if (playing) pause(); else setPlaying(true); }
      else if (e.key === 'ArrowRight' && planned && !ended && deciding == null && !placing) { e.preventDefault(); advance(1); }
    };
    // Capture, so D decides here before the app-wide D (go to Day) sees it: that one stands down on defaultPrevented.
    window.addEventListener('keydown', on, true);
    return () => window.removeEventListener('keydown', on, true);
  });

  /* ---------- logging decisions ---------- */

  const saveDecision = async (choice: Decision, s1: Step1 | null, at: number, extra: Record<string, unknown>, override = false) => {
    const grade = s1?.grade ?? gradeV2({});
    const rec = lockDecision({ choice, startedAt: deciding!, at, limit, grade, override, scoredAt: s1?.scoredAt });
    const lastSeen = cursorRef.current - MIN;
    const payload = {
      // Stored like any backtest: dated with the replayed day and time (rule 3) — shown only after the session.
      date: wallStamp(lastSeen), undated: false, replay_day_id: blindDay?.id ?? null, instrument: 'NAS100', direction: s1?.direction ?? 'Long',
      session: sessionAtNy(nyMinutes(lastSeen)),
      macro_time: false, macro_time_auto: true, reason: BACKTEST_REASON, setup_type: 'iFVG',
      htf_bias: s1?.scenario === 'A' ? 'With bias' : s1?.scenario === 'B' ? 'Against bias' : 'No bias defined',
      premium_discount: s1?.leg === 'EQ' || !s1?.leg ? 'Equilibrium' : s1.leg,
      target_type: s1?.target ?? 'Other',
      ...(s1?.rows ?? {}), singular_gap: s1?.gap ?? null, htf_origin: s1?.htfOrigin ?? null, plan_scenario: s1?.scenario ?? null,
      leg_location: s1?.leg ?? null, planned_rr: s1?.plannedR ?? null,
      ...rec,
      account: BACKTEST, account_label: null,
      status: rec.decision === 'take' ? 'Live' : 'Settled',
      outcome: 'Not taken', r_multiple: null,
      explanation: '', lesson: null, mistake_tags: [], worked_tags: [], market_tags: [],
      ...extra,
    };
    const body = new FormData();
    body.append('trade', JSON.stringify(payload));
    const r = await fetch('/api/trades', { method: 'POST', body });
    const text = await r.text();
    if (!r.ok) { let m = text.slice(0, 300); try { m = JSON.parse(text).error ?? m; } catch { /* raw */ } throw new Error(m); }
    const trade = JSON.parse(text) as { id: string };
    await post({ action: 'link', tradeId: trade.id, entryType: extra.entry_type ?? null });
    const g = await fetch(`/api/replay-session/${s.id}`).then((x) => x.json()).catch(() => null);
    if (g?.trades) setTrades(g.trades);
    return trade.id;
  };

  const onPass = async (s1: Step1 | null, reasons: string[], at: number) => {
    try { await saveDecision('pass', s1, at, { pass_reasons: reasons }); setMsg('Passed — logged.'); }
    catch (e) { setMsg(e instanceof Error ? e.message : 'Could not log the pass.'); }
    setDeciding(null);
  };
  const onMissed = async (s1: Step1 | null, at: number) => {
    try { await saveDecision('missed', s1, at, {}); setMsg('Time ran out — logged as missed.'); }
    catch (e) { setMsg(e instanceof Error ? e.message : 'Could not log it.'); }
    setDeciding(null);
  };
  const onTake = (s1: Step1, at: number, override: boolean) => {
    setPlacing({ step1: s1, at, override, type: null, entry: null, stop: null, target: null });
    setMsg(null);
  };

  /* ---------- placing the order by clicks ---------- */

  const lastClose = () => { const i = nextIndex(bars, cursor) - 1; return bars[Math.max(0, i)].c; };
  const place = placing ? (() => {
    const entry = placing.type === 'market_close' ? lastClose() : placing.entry;
    const next = placing.type == null ? null : placing.type === 'limit_click' && placing.entry == null ? 'entry' : placing.stop == null ? 'stop' : placing.target == null ? 'target' : null;
    return { entry, next };
  })() : null;
  useEffect(() => {
    if (!placing) return;
    const marks: PriceMark[] = [];
    if (place?.entry != null) marks.push({ key: 'entry', value: place.entry });
    if (placing.stop != null) marks.push({ key: 'stop', value: placing.stop });
    if (placing.target != null) marks.push({ key: 'target', value: placing.target });
    chart.current?.setMarks(marks);
  }, [placing, place?.entry]);

  const onPick = place?.next ? (price: number) => {
    setPlacing((p) => (!p ? p : place.next === 'entry' ? { ...p, entry: price } : place.next === 'stop' ? { ...p, stop: price } : { ...p, target: price }));
  } : null;

  const orderProblem = placing && place?.entry != null && placing.stop != null && placing.target != null
    ? checkOrder({ side: placing.step1.direction, entry: place.entry, stop: placing.stop, target: placing.target }) : null;

  const confirm = async () => {
    if (!placing || !placing.type || place?.entry == null || placing.stop == null || placing.target == null || orderProblem) return;
    const order: Order = { side: placing.step1.direction, type: placing.type, entry: place.entry, stop: placing.stop, target: placing.target, placedAt: cursorRef.current };
    try {
      const id = await saveDecision('take', placing.step1, placing.at, {
        entry_price: order.entry, stop_loss: order.stop, take_profit: order.target, entry_type: order.type,
        entry_time: order.type === 'market_close' ? wallClock(cursorRef.current) : null,
      }, placing.override);
      setHeldBoth({ tradeId: id, order, state: freshPosition(order) });
      patch({ cursor: cursorRef.current, held: { tradeId: id, order } });
      setMsg(order.type === 'market_close' ? `${order.side} at ${order.entry.toFixed(2)} — on.` : `Limit ${order.side.toLowerCase()} at ${order.entry.toFixed(2)} — waiting for a fill.`);
    } catch (e) { setMsg(e instanceof Error ? e.message : 'Could not log the trade.'); chart.current?.setMarks([]); }
    setPlacing(null);
    setDeciding(null);
  };

  const closeByHand = () => {
    const h = heldRef.current;
    if (!h) return;
    const i = nextIndex(bars, cursorRef.current) - 1;
    const last = bars[Math.max(0, i)];
    const state = closePosition(h.order, h.state, last.t, last.c, 'Manual');
    setHeldBoth(null);
    patch({ cursor: cursorRef.current, held: null });
    chart.current?.setMarks([]);
    if (state.status === 'closed') void recordFill({ ...h, state });
    else setMsg(state.cancelled);
  };

  /* ---------- screen ---------- */

  // The time now: the last minute has just closed.
  const nyNow = nyMinutes(cursor);
  const clockText = (() => { const d = utcToWall(cursor); return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`; })();
  const sessionPct = Math.min(100, Math.max(0, ((cursor - s.open) / (s.end - s.open)) * 100));

  const still = deciding != null || Boolean(placing);
  /** The one thing to do now, always said under the buttons. */
  const hint = marks.drawing ? 'Click the chart to place it. Esc cancels.'
    : marks.picked ? 'Drawing picked. Drag it to move it, or press Delete to remove it.'
    : !planned ? (showPlan ? 'Tap your plan. Press C to look at the chart; your taps are kept.' : 'Change the timeframe above to read the days before.')
    : placing ? 'Click the chart for each price, then Place it.'
    : deciding != null ? 'The chart is stopped. Answer, then Take or Pass.'
    : held ? (held.state.status === 'pending' ? 'Your limit is waiting. It fills by itself if price comes to it.' : 'Your trade is on. It closes by itself at the stop or the target.') + (playing ? '' : ' Press Play.')
    : cursor >= s.end - 60 * MIN ? 'The last hour. End the session whenever you’re done.'
    : playing ? 'Press D the moment you see a setup. Space pauses.' : 'Press Space to play.';

  if (ended) return <Ended number={s.number} day={ended.day} trades={ended.trades} replayDay={ended.replayDay} sessionId={s.id} onHome={onHome} onNew={onNew} />;

  return (
    <div className="flex h-full min-h-0 flex-col gap-2" data-replay-session={s.number}>
      <div className="flex flex-wrap items-center gap-2 text-[12px]">
        <span className="text-[15px] font-semibold" data-replay-title>Session #{s.number}</span>
        <span className="tabular-nums" style={dim} data-replay-time>{clockText} your time · {pad(Math.floor(nyNow / 60))}:{pad(nyNow % 60)} New York</span>
        <span className="rounded-full border px-2 py-0.5 text-[10.5px]" style={{ ...faint, borderColor: 'var(--glass-stroke)' }} title="The chart’s times are on this computer’s clock. New York is beside it, and in the plan." data-replay-zone>Chart in your time, {utcOffsetLabel(cursor)}</span>
        <div className="h-1 w-24 overflow-hidden rounded-full" style={{ background: 'var(--glass-stroke)' }} title="Through the session, 07:00 to 17:00 New York">
          <div className="h-full" style={{ width: `${sessionPct}%`, background: 'rgb(var(--accent))' }} />
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          <span style={faint}>Candles</span>
          <div className="w-[17rem]" data-replay-tf={tf}>
            <Segmented value={tf} onChange={(v) => { setTf(v); patch({ tf: v }); }} options={TIMEFRAMES} labelFor={(v) => TF_NAME[v]} titleFor={(v) => `${TF_NAME[v]} candles`} compact />
          </div>
          <span className="mx-1 h-4 w-px" style={{ background: 'var(--glass-stroke)' }} />
          {ending
            ? <><span style={dim}>{planned ? 'End the session now?' : 'Leave this day? It won’t be dealt again soon.'}</span><Button onClick={() => void endSession()} data-replay-end-yes>End it</Button><Button onClick={() => setEnding(false)}>Keep going</Button></>
            : <><Button onClick={() => { pause(); onHome(); }} disabled={still} title="Everything is kept: pick it up on this minute" data-replay-leave>Leave for now</Button><Button onClick={() => { setPlaying(false); setEnding(true); }} disabled={still} data-replay-end>End session</Button></>}
        </div>
      </div>

      <div className="relative min-h-0 flex-1 overflow-hidden rounded-[calc(14px*var(--rk))] border" style={{ ...card, background: solid }}>
        <ReplayChart ref={chart} bars={bars} cursorRef={cursorRef} tf={tf} sessionOpen={s.open} drawings={initial.drawings}
          onDrawingsChange={(d) => patch({ drawings: d })} onDrawingState={setMarks} onPick={onPick} onReady={onReady} loadOlder={loadOlder} />
        {!planned && (
          <>
            {/* The existing replay plan builder (Scenario A/B), blind: no date field, locked as this session's replay day.
                Looking at the chart only hides it: every tap is still there on the way back. */}
            <div className={showPlan ? 'absolute inset-0 z-20 flex items-start justify-center overflow-y-auto p-3' : 'hidden'} style={{ background: 'color-mix(in srgb, var(--bg, #000) 25%, transparent)' }}>
              <div className="w-[min(86rem,100%)] rounded-[calc(18px*var(--rk))] border p-5 shadow-xl" style={{ ...card, background: solid }} data-replay-plan>
                <BlindPlanBuilder open={showPlan} blind={{ label: `Session #${s.number}`, timesDay: nyDay(s.open), onSave: lockPlan }} onClose={() => setShowPlan(false)} />
              </div>
            </div>
            {!showPlan && (
              <div className="absolute inset-x-0 bottom-9 z-20 flex justify-center px-3" data-replay-reading>
                <div className="flex items-center gap-3 rounded-[calc(18px*var(--rk))] border py-2 pl-4 pr-2 text-[12px] shadow-xl" style={{ ...card, background: solid }}>
                  <span style={dim}>Look as long as you like. Your taps are kept.</span>
                  <Button variant="primary" onClick={() => setShowPlan(true)} data-replay-plan-open>Back to the plan · C</Button>
                </div>
              </div>
            )}
          </>
        )}
        {deciding != null && !placing && (
          <div className="absolute inset-y-0 left-0 z-20 flex items-start p-3">
            <DecisionPanel startedAt={deciding} limit={limit} cards={blindDay ? replayCards(blindDay as unknown as ReplayDay) : null}
              planTitle={`Session #${s.number}`} noBiasDay={blindDay ? noBiasCap(blindDay.context) : false} onTake={onTake} onPass={(a, b, c) => void onPass(a, b, c)} onMissed={(a, b) => void onMissed(a, b)} onCancel={() => setDeciding(null)} />
          </div>
        )}
        {placing && (
          <div className="absolute left-3 top-10 z-20 w-[300px] rounded-[calc(14px*var(--rk))] border p-3 text-[11.5px] shadow-xl backdrop-blur-xl" style={{ ...card, background: solid }} data-replay-placing>
            <p className="font-semibold">{placing.step1.direction} · place the order</p>
            <p className="mt-1" style={faint}>How you enter</p>
            <Segmented value={placing.type} onChange={(v) => setPlacing((p) => (p ? { ...p, type: v, entry: null } : p))}
              options={['market_close', 'limit_click'] as const} labelFor={(v) => ENTRY_TYPE_LABEL[v]} compact />
            {place?.next && <p className="mt-2 rounded-[calc(10px*var(--rk))] px-2 py-1.5 text-[12.5px] font-semibold" style={{ background: 'rgb(var(--accent) / 0.12)', color: 'rgb(var(--accent))' }} data-replay-ask>Click the chart where your {place.next} goes</p>}
            <ul className="mt-2 space-y-1 tabular-nums" style={dim}>
              {(['entry', 'stop', 'target'] as const).map((k) => {
                const v = k === 'entry' ? place?.entry : placing[k];
                const movable = v != null && !(k === 'entry' && placing.type === 'market_close');
                return (
                  <li key={k} className="flex items-center justify-between gap-2">
                    <span className="capitalize">{k}: {v != null ? v.toFixed(2) : '—'}</span>
                    {movable && <button type="button" className="underline" style={faint} onClick={() => setPlacing((p) => (p ? { ...p, [k]: null } : p))} data-replay-move={k}>move</button>}
                  </li>
                );
              })}
              {place?.entry != null && placing.stop != null && placing.target != null && !orderProblem && (
                <li style={{ color: 'var(--text)' }}>{(Math.abs(placing.target - place.entry) / Math.abs(place.entry - placing.stop)).toFixed(2)}R to the target</li>
              )}
            </ul>
            {orderProblem && <p className="mt-1" style={{ color: 'rgb(var(--outcome-loss))' }}>{orderProblem}</p>}
            <div className="mt-2 flex flex-wrap gap-1.5">
              <Button onClick={() => void confirm()} disabled={!placing.type || place?.next != null || Boolean(orderProblem)} data-replay-confirm>Place it</Button>
              <Button onClick={() => setPlacing((p) => (p ? { ...p, entry: null, stop: null, target: null } : p))}>Clear</Button>
            </div>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5 text-[11.5px]" data-replay-controls data-corner-clear>
        <Button variant={planned && !playing && !still ? 'primary' : 'ghost'} onClick={() => (playing ? pause() : setPlaying(true))} disabled={!planned || still} title="Space" data-replay-play>{playing ? 'Pause' : 'Play'}</Button>
        <span className="ml-1" style={faint}>Per second</span>
        <div className="w-[17.5rem]" data-replay-speed={speed}>
          <Segmented value={speed} onChange={setSpeed} options={SPEEDS} labelFor={(v) => `${v} min`} titleFor={(v) => `Playback speed: ${v} minute${v === '1' ? '' : 's'} of the market every second`} compact />
        </div>
        <Button onClick={() => advance(1)} disabled={!planned || still} title="One minute (→)" data-replay-step>+1m</Button>
        <Button onClick={nextCandle} disabled={!planned || still} title={`To the close of this ${TIMEFRAME_LABEL[tf]} candle`}>Next candle</Button>
        {planned && cursor < bell && !held && <Button onClick={skipToBell} disabled={still} title="Straight to the New York open" data-replay-skip>Skip to 09:30</Button>}
        <span className="mx-1 h-4 w-px" style={{ background: 'var(--glass-stroke)' }} />
        <Button onClick={() => chart.current?.draw('line')} title="A horizontal line: click a price" data-replay-draw="line">Line</Button>
        <Button onClick={() => chart.current?.draw('box')} title="A box: click two corners" data-replay-draw="box">Box</Button>
        <Button onClick={() => chart.current?.draw('fvg')} title="A box you mark as an FVG — the only colour on the chart">FVG box</Button>
        {/* Its name never changes: a wider one wrapped the row, and the chart moved under a drawing half made. */}
        <Button onClick={() => chart.current?.removePicked()} disabled={!marks.picked && !marks.drawing} title="Click a drawing on the chart, then this (or the Delete key). Right-clicking a drawing removes it too." data-replay-draw-delete>Delete</Button>
        <Button onClick={() => chart.current?.undoDrawing()} disabled={!marks.count} title="Take away the last drawing (Ctrl+Z)" data-replay-draw-undo>Undo</Button>
        <Button onClick={() => chart.current?.clearDrawings()} disabled={!marks.count} title="Remove every drawing" data-replay-draw-clear>Clear all</Button>
        <span className="ml-auto" />
        {held
          ? <Button onClick={closeByHand} data-replay-close>{held.state.status === 'pending' ? 'Cancel the limit' : 'Close at market'}</Button>
          : <Button variant={playing ? 'primary' : 'ghost'} onClick={decide} disabled={!planned || still} title="Stop the clock and decide (D)" data-replay-decide>Decide · D</Button>}
      </div>

      <div className="flex flex-wrap items-start justify-between gap-2 text-[11.5px]" data-corner-clear>
        <div className="min-w-0" data-replay-log>
          {msg && <p style={{ color: 'var(--text)' }} data-replay-msg>{msg}</p>}
          <p style={dim} data-replay-hint>{hint}</p>
          {held && (
            <p className="tabular-nums" style={dim}>
              {held.order.side} {held.state.status === 'pending' ? `limit at ${held.order.entry.toFixed(2)}` : `from ${held.state.fill!.toFixed(2)}`} · stop {held.order.stop.toFixed(2)} · target {held.order.target.toFixed(2)}
            </p>
          )}
          {trades.length > 0 && (
            <p className="mt-0.5" style={faint}>
              This session: {trades.map((t) => `${t.date.slice(11, 16)} ${t.direction} ${t.decision ? DECISION_LABEL[t.decision as Decision].toLowerCase() : ''}${t.r != null ? ` ${signedR(t.r)}` : ''}`).join(' · ')}
            </p>
          )}
        </div>
        <p className="text-[11px]" style={faint} data-replay-footer>{BARS_LABEL} · no spread · stop first; a gap past the stop fills at the open</p>
      </div>
    </div>
  );
}

/** One thing left to do after a session. */
function Todo({ done, title, children }: { done: boolean; title: string; children?: React.ReactNode }) {
  return (
    <li className="rounded-[calc(14px*var(--rk))] border px-3.5 py-2.5" style={{ borderColor: 'var(--glass-stroke)' }} data-replay-todo={done ? 'done' : 'open'}>
      <p className="text-[12.5px] font-semibold" style={done ? faint : { color: 'var(--text)' }}><span aria-hidden>{done ? '✓' : '○'}</span> {title}</p>
      {children}
    </li>
  );
}

function Ended({ number, day, trades: first, replayDay, sessionId, onHome, onNew }: { number: number; day: string; trades: SessionTrade[]; replayDay: ReplayDay | null; sessionId: string; onHome: () => void; onNew: () => void }) {
  // The session's replay day is closed with the existing step (which plan played out, which you took), as any replay day is.
  const [closing, setClosing] = useState(false);
  const [closed, setClosed] = useState(replayDay?.closed_at != null);
  const [trades, setTrades] = useState(first);
  // Step 2 is written in a window over this page: what it wrote shows here when it closes.
  useEffect(() => {
    const again = () => void fetch(`/api/replay-session/${sessionId}`).then((r) => (r.ok ? r.json() : null)).then((j) => { if (j) { setTrades(j.trades); setClosed(!j.replayDay || j.replayDay.closed_at != null); } }).catch(() => {});
    window.addEventListener(JOURNAL_CHANGED, again);
    return () => window.removeEventListener(JOURNAL_CHANGED, again);
  }, [sessionId]);
  const taken = trades.filter((t) => t.decision === 'take');
  const total = taken.reduce((x, t) => x + (t.r ?? 0), 0);
  const owed = trades.filter((t) => !t.outcomeWritten).length;
  const long = new Date(`${day}T12:00:00Z`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const blocked = Boolean(replayDay && !closed);
  return (
    <div className="h-full overflow-y-auto">
    <div className="glass lg-card mx-auto mt-6 max-w-[620px] rounded-[calc(18px*var(--rk))] p-6" data-replay-ended>
      <p className="text-[12px]" style={faint}>Session #{number} was</p>
      <p className="text-[24px] font-semibold tracking-tight" data-replay-day>{long}</p>
      <p className="mt-1 text-[12.5px] tabular-nums" style={dim}>
        {trades.length} decision{trades.length === 1 ? '' : 's'} · {taken.length} taken{taken.length ? ` · ${signedR(total)} on the bars` : ''}
      </p>
      <ul className="mt-4 space-y-2">
        {replayDay && (
          <Todo done={closed} title={closed ? 'You said which plan played out' : 'Which plan played out?'}>
            {!closed && <div className="mt-2 flex flex-wrap items-center gap-2.5"><Button variant="primary" onClick={() => setClosing(true)} data-replay-close-day>Close the plan&apos;s day</Button><span className="text-[11.5px]" style={faint}>One tap. The next session needs it.</span></div>}
          </Todo>
        )}
        {trades.length > 0 && (
          <Todo done={owed === 0} title={owed ? 'Write what happened · it can wait' : 'Every trade is written'}>
            <ul className="mt-2 space-y-1.5">
              {trades.map((t) => (
                <li key={t.id} className="flex items-center justify-between gap-2 text-[12px]">
                  <span className="tabular-nums">{t.date.slice(11, 16)} · {t.direction} · {t.decision ? DECISION_LABEL[t.decision as Decision] : '—'}{t.r != null ? ` · ${signedR(t.r)}` : ''}</span>
                  {t.outcomeWritten
                    ? <Link href={`/trade/${t.id}`} className="text-[11.5px] underline" style={dim}>Open</Link>
                    : <Link href={`/new?edit=${t.id}`} className="text-[11.5px] font-medium" style={{ color: 'rgb(var(--accent))' }} data-replay-step2>Write Step 2</Link>}
                </li>
              ))}
            </ul>
          </Todo>
        )}
      </ul>
      <p className="mt-3 text-[11px]" style={faint}>{trades.length ? 'Logged as backtests on that date. The R and the exit are filled in from the bars; the outcome and the lesson are yours to write.' : 'Nothing was logged: no decision was made in it.'}</p>
      <div className="mt-4 flex gap-2">
        <Button variant={blocked ? 'ghost' : 'primary'} onClick={onNew} disabled={blocked} title={blocked ? 'Close the day first: the next plan needs it closed' : undefined} data-replay-new>Next session</Button>
        <Button onClick={onHome} data-replay-home-back>Back to Replay</Button>
      </div>
      <CloseDayDialog open={closing} onClose={() => setClosing(false)} day={replayDay}
        trades={trades.map((t) => ({ id: t.id, plan_scenario: t.plan_scenario, decision: t.decision, r: t.r }))}
        onClosed={() => { setClosing(false); setClosed(true); }} />
    </div>
    </div>
  );
}
