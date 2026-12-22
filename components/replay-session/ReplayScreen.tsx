'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/Button';
import { Segmented } from '@/components/ui/Segmented';
import { usePreferences } from '@/components/shell/PreferencesProvider';
import { ReplayChart, type Drawing, type ReplayChartHandle, type PriceMark } from './ReplayChart';
import { DecisionPanel, type Step1 } from './DecisionPanel';
import { BARS_LABEL, TIMEFRAMES, TIMEFRAME_LABEL, bucketStart, type Bar, type Timeframe } from '@/lib/bars/bars';
import {
  checkOrder, closePosition, ENTRY_TYPE_LABEL, freshPosition, nextIndex, resultOf, stepPosition,
  type EntryType, type Order, type PositionState,
} from '@/lib/bars/sim';
import { BACKTEST, BACKTEST_REASON } from '@/lib/domain';
import { noBiasCap, type ReplayContext, type ReplayDay, type ReplayScenarios } from '@/lib/replay';
import { BlindPlanBuilder, CloseDayDialog, replayCards } from '@/components/replay/ReplayPlan';
import { DECISION_LABEL, gradeV2, lockDecision, sessionAtNy, type Decision } from '@/lib/decision';
import { utcToWall } from '@/lib/traderZone';
import { shortcutAllowed } from '@/lib/keys';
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

/** The session's plan as a replay day (048), without its date until the session ends. */
interface BlindDay { id: string; sequence: number; context: ReplayContext; scenarios: ReplayScenarios; closed: boolean }
interface SessionView { id: string; number: number; replayDay: BlindDay | null; cursor: number; tf: Timeframe; drawings: Drawing[]; ended: boolean; day: string | null; open: number; end: number }
interface SessionTrade { id: string; decision: string | null; direction: string; r: number | null; exitReason: string | null; outcomeWritten: boolean; date: string; plan_scenario: string | null }
interface Overview { open: SessionView | null; played: number; playable: number }
interface Placing { step1: Step1; at: number; override: boolean; type: EntryType | null; entry: number | null; stop: number | null; target: number | null }
interface Held { tradeId: string; order: Order; state: PositionState }

const faint = { color: 'var(--text-faint)' } as const;
const dim = { color: 'var(--text-dim)' } as const;
const card = { borderColor: 'var(--glass-stroke)', background: 'var(--glass-fill)' } as const;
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
  const [session, setSession] = useState<SessionView | null>(null);
  const [bars, setBars] = useState<Bar[] | null>(null);
  const [trades, setTrades] = useState<SessionTrade[]>([]);
  const [fullDay, setFullDay] = useState<ReplayDay | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { void fetch('/api/replay-session').then((r) => r.json()).then(setOverview).catch(() => setError('Could not read the Replay.')); }, []);

  const load = useCallback(async (id: string) => {
    const r = await fetch(`/api/replay-session/${id}`);
    const j = await r.json();
    if (!r.ok) { setError(j.error ?? 'Could not open the session.'); return; }
    setBars(j.bars); setTrades(j.trades); setFullDay(j.replayDay ?? null); setSession(j.session);
  }, []);

  const start = async () => {
    setError(null);
    const r = await fetch('/api/replay-session', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'start' }) });
    const j = await r.json();
    if (!r.ok) { setError(j.error); return; }
    await load(j.id);
  };

  if (session && bars) return <Session key={session.id} initial={session} bars={bars} initialTrades={trades} initialDay={fullDay} onNew={() => { setSession(null); setBars(null); void start(); }} />;

  return (
    <div className="mx-auto mt-10 max-w-[560px] rounded-[calc(16px*var(--rk))] border p-6 text-center" style={card} data-replay-home>
      <p className="text-[17px] font-semibold">Replay</p>
      <p className="mt-1 text-[12.5px] leading-relaxed" style={dim}>
        A trading day you haven&apos;t seen, played forward from 07:00 New York with ten days behind it. No date until it ends.
        Plan first, press D to decide, place the order with clicks. It&apos;s logged as a backtest.
      </p>
      {overview && (
        <p className="mt-3 text-[11.5px] tabular-nums" style={faint}>
          {overview.played} session{overview.played === 1 ? '' : 's'} played · {overview.playable} day{overview.playable === 1 ? '' : 's'} in your Replay data can be played
        </p>
      )}
      <div className="mt-4 flex justify-center gap-2">
        {overview?.open
          ? <Button onClick={() => void load(overview.open!.id)} data-replay-resume>Resume Session #{overview.open.number}</Button>
          : <Button onClick={() => void start()} disabled={!overview || overview.playable === 0} data-replay-start>Start Session #{(overview?.played ?? 0) + 1}</Button>}
      </div>
      {overview && overview.playable === 0 && (
        <p className="mt-3 text-[11.5px]" style={dim}>No Replay data yet, or under eleven trading days of it. Settings → Replay data takes you through getting it.</p>
      )}
      {error && <p className="mt-3 text-[11.5px]" style={{ color: 'rgb(var(--outcome-loss))' }}>{error}</p>}
      <p className="mt-5 text-[10.5px]" style={faint}>{BARS_LABEL} · no spread</p>
    </div>
  );
}

function Session({ initial, bars, initialTrades, initialDay, onNew }: { initial: SessionView; bars: Bar[]; initialTrades: SessionTrade[]; initialDay: ReplayDay | null; onNew: () => void }) {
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
  const chart = useRef<ReplayChartHandle>(null);
  const sinceSave = useRef(0);

  const patch = useCallback((body: Record<string, unknown>) => {
    void fetch(`/api/replay-session/${s.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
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
    patch({ cursor: cursorRef.current });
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
      if (state.status === 'closed') { setHeldBoth(null); void recordFill(next); chart.current?.setMarks([]); }
      else if (state.status === 'cancelled') { setHeldBoth(null); chart.current?.setMarks([]); setMsg(state.cancelled); }
      else setHeldBoth(next);
    }
    return true;
  }, [bars, s.end, recordFill]);

  const advance = useCallback((n: number) => {
    let moved = false;
    for (let k = 0; k < n; k++) { if (!step()) { void endSession(); break; } moved = true; }
    if (!moved) return;
    setCursor(cursorRef.current);
    chart.current?.advance();
    sinceSave.current += n;
    if (sinceSave.current >= 15) { sinceSave.current = 0; patch({ cursor: cursorRef.current }); }
  }, [step, endSession, patch]);

  /** To the close of the candle forming on the timeframe shown. */
  const nextCandle = () => {
    const startOf = bucketStart(cursorRef.current - MIN, tf);
    let n = 0;
    for (let i = nextIndex(bars, cursorRef.current); i < bars.length && bucketStart(bars[i].t, tf) === startOf; i++) n++;
    advance(Math.max(1, n));
  };

  useEffect(() => {
    if (!playing || deciding != null || placing) return;
    const id = window.setInterval(() => advance(1), 1000 / Number(speed));
    return () => window.clearInterval(id);
  }, [playing, speed, deciding, placing, advance]);

  const pause = () => { setPlaying(false); patch({ cursor: cursorRef.current }); };
  const decide = () => { if (ended || placing || deciding != null || !planned) return; pause(); setMsg(null); setDeciding(Date.now()); };

  // Keys: Space plays and pauses, → steps a minute, D decides.
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (!shortcutAllowed(e)) return;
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
    chart.current?.setMarks([]);
    if (state.status === 'closed') void recordFill({ ...h, state });
    else setMsg(state.cancelled);
  };

  /* ---------- screen ---------- */

  const nyNow = nyMinutes(cursor - MIN);
  const clockText = (() => { const d = utcToWall(cursor - MIN); return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`; })();
  const sessionPct = Math.min(100, Math.max(0, ((cursor - s.open) / (s.end - s.open)) * 100));

  if (ended) return <Ended number={s.number} day={ended.day} trades={ended.trades} replayDay={ended.replayDay} onNew={onNew} />;

  return (
    <div className="flex h-full min-h-0 flex-col gap-2" data-replay-session={s.number}>
      <div className="flex flex-wrap items-center gap-2 text-[12px]">
        <span className="text-[15px] font-semibold" data-replay-title>Session #{s.number}</span>
        <span className="tabular-nums" style={dim} data-replay-time>{clockText} your time · {Math.floor(nyNow / 60)}:{pad(nyNow % 60)} New York</span>
        <div className="h-1 w-24 overflow-hidden rounded-full" style={{ background: 'var(--glass-stroke)' }} title="Through the session, 07:00 to 17:00 New York">
          <div className="h-full" style={{ width: `${sessionPct}%`, background: 'rgb(var(--accent))' }} />
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          <Segmented value={tf} onChange={(v) => { setTf(v); patch({ tf: v }); }} options={TIMEFRAMES} labelFor={(v) => TIMEFRAME_LABEL[v]} compact />
        </div>
      </div>

      <div className="relative min-h-0 flex-1 overflow-hidden rounded-[calc(14px*var(--rk))] border" style={card}>
        <ReplayChart ref={chart} bars={bars} cursorRef={cursorRef} tf={tf} sessionOpen={s.open} drawings={initial.drawings}
          onDrawingsChange={(d) => patch({ drawings: d })} onPick={onPick} />
        {!planned && (
          <div className="absolute inset-0 z-20 flex items-start justify-center overflow-y-auto p-3" style={{ background: 'color-mix(in srgb, var(--bg, #000) 25%, transparent)' }}>
            {/* The existing replay plan builder (Scenario A/B), blind: no date field, locked as this session's replay day. */}
            {showPlan ? (
              <div className="w-[min(86rem,100%)] rounded-[calc(20px*var(--rk))] border p-5 shadow-xl" style={{ ...card, background: solid }} data-replay-plan>
                <BlindPlanBuilder blind={{ label: `Session #${s.number}`, timesDay: nyDay(s.open), onSave: lockPlan }} onClose={() => setShowPlan(false)} />
              </div>
            ) : (
              <div className="mt-10 rounded-[calc(16px*var(--rk))] border p-4 text-[12px] shadow-xl" style={{ ...card, background: solid }}>
                <p style={dim}>Read the ten days behind it first if you like — the plan comes before Play.</p>
                <div className="mt-2"><Button onClick={() => setShowPlan(true)} data-replay-plan-open>Plan the session</Button></div>
              </div>
            )}
          </div>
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
            <ul className="mt-2 space-y-0.5 tabular-nums" style={dim}>
              <li>Entry: {place?.entry != null ? place.entry.toFixed(2) : placing.type === 'limit_click' ? 'click the chart' : '—'}</li>
              <li>Stop: {placing.stop != null ? placing.stop.toFixed(2) : place?.next === 'stop' ? 'click the chart' : '—'}</li>
              <li>Target: {placing.target != null ? placing.target.toFixed(2) : place?.next === 'target' ? 'click the chart' : '—'}</li>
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

      <div className="flex flex-wrap items-center gap-1.5 text-[11.5px]" data-replay-controls>
        <Button onClick={() => (playing ? pause() : setPlaying(true))} disabled={!planned || deciding != null || Boolean(placing)} data-replay-play>{playing ? 'Pause' : 'Play'}</Button>
        <Segmented value={speed} onChange={setSpeed} options={SPEEDS} labelFor={(v) => `${v}×`} titleFor={(v) => `${v} minute${v === '1' ? '' : 's'} a second`} compact />
        <Button onClick={() => advance(1)} disabled={!planned || deciding != null || Boolean(placing)} title="One minute (→)" data-replay-step>+1m</Button>
        <Button onClick={nextCandle} disabled={!planned || deciding != null || Boolean(placing)} title={`To the close of this ${TIMEFRAME_LABEL[tf]} candle`}>Next candle</Button>
        <span className="mx-1 h-4 w-px" style={{ background: 'var(--glass-stroke)' }} />
        <Button onClick={() => chart.current?.draw('line')} title="A horizontal line: click a price. Right-click a drawing to remove it." data-replay-draw="line">Line</Button>
        <Button onClick={() => chart.current?.draw('box')} title="A box: click two corners" data-replay-draw="box">Box</Button>
        <Button onClick={() => chart.current?.draw('fvg')} title="A box you mark as an FVG — the only colour on the chart">FVG box</Button>
        <Button onClick={() => chart.current?.clearDrawings()}>Clear</Button>
        <span className="mx-1 h-4 w-px" style={{ background: 'var(--glass-stroke)' }} />
        <Button onClick={decide} disabled={!planned || deciding != null || Boolean(placing) || Boolean(held)} title="Stop the clock and decide (D)" data-replay-decide>Decide · D</Button>
        {held && <Button onClick={closeByHand} data-replay-close>{held.state.status === 'pending' ? 'Cancel the limit' : 'Close at market'}</Button>}
        <span className="ml-auto" />
        {ending
          ? <><span style={dim}>End the session now?</span><Button onClick={() => void endSession()} data-replay-end-yes>End it</Button><Button onClick={() => setEnding(false)}>Keep going</Button></>
          : <Button onClick={() => setEnding(true)} disabled={!planned} data-replay-end>End session</Button>}
      </div>

      <div className="flex flex-wrap items-start justify-between gap-2 text-[11px]">
        <div className="min-w-0" data-replay-log>
          {msg && <p style={{ color: 'var(--text)' }} data-replay-msg>{msg}</p>}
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
        <p style={faint} data-replay-footer>{BARS_LABEL} · no spread · stop first; a gap past the stop fills at the open</p>
      </div>
    </div>
  );
}

function Ended({ number, day, trades, replayDay, onNew }: { number: number; day: string; trades: SessionTrade[]; replayDay: ReplayDay | null; onNew: () => void }) {
  // The session's replay day is closed with the existing step (which plan played out, which you took), as any replay day is.
  const [closing, setClosing] = useState(false);
  const [closed, setClosed] = useState(replayDay?.closed_at != null);
  const taken = trades.filter((t) => t.decision === 'take');
  const total = taken.reduce((x, t) => x + (t.r ?? 0), 0);
  const long = new Date(`${day}T12:00:00Z`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  return (
    <div className="mx-auto mt-8 max-w-[620px] rounded-[calc(16px*var(--rk))] border p-6" style={card} data-replay-ended>
      <p className="text-[12px]" style={faint}>Session #{number} was</p>
      <p className="text-[20px] font-semibold" data-replay-day>{long}</p>
      <p className="mt-2 text-[12px] tabular-nums" style={dim}>
        {trades.length} decision{trades.length === 1 ? '' : 's'} · {taken.length} taken{taken.length ? ` · ${signedR(total)} on the bars` : ''}
      </p>
      {trades.length > 0 && (
        <ul className="mt-3 space-y-1.5">
          {trades.map((t) => (
            <li key={t.id} className="flex items-center justify-between gap-2 rounded-[calc(10px*var(--rk))] border px-3 py-1.5 text-[12px]" style={{ borderColor: 'var(--glass-stroke)' }}>
              <span className="tabular-nums">{t.date.slice(11, 16)} · {t.direction} · {t.decision ? DECISION_LABEL[t.decision as Decision] : '—'}{t.r != null ? ` · ${signedR(t.r)}` : ''}</span>
              {t.outcomeWritten
                ? <Link href={`/trade/${t.id}`} className="text-[11.5px] underline" style={dim}>Open</Link>
                : <Link href={`/new?edit=${t.id}`} className="text-[11.5px] font-medium" style={{ color: 'rgb(var(--accent))' }} data-replay-step2>Write Step 2</Link>}
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-[11px]" style={faint}>Logged as backtests on that date, like any other. Step 2 has the R and the exit the bars gave; the outcome and the lesson are yours to write.</p>
      <div className="mt-4 flex gap-2">
        {replayDay && !closed && <Button onClick={() => setClosing(true)} data-replay-close-day>Close the plan&apos;s day</Button>}
        <Button onClick={onNew} disabled={Boolean(replayDay && !closed)} title={replayDay && !closed ? 'Close the day first: the next plan needs it closed' : undefined} data-replay-new>Next session</Button>
      </div>
      <CloseDayDialog open={closing} onClose={() => setClosing(false)} day={replayDay}
        trades={trades.map((t) => ({ id: t.id, plan_scenario: t.plan_scenario, decision: t.decision, r: t.r }))}
        onClosed={() => { setClosing(false); setClosed(true); }} />
    </div>
  );
}
