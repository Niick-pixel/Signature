'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Segmented } from '@/components/ui/Segmented';
import { usePreferences } from '@/components/shell/PreferencesProvider';
import { ReplayChart, type ReplayChartHandle } from '@/components/replay-session/ReplayChart';
import { clock, ROWS, V2_TARGETS, type RowKey } from '@/lib/decision';
import { coldLimit, rowsComplete, rowsLetter, type Rows } from '@/lib/coldRead';
import { TIMEFRAMES, TIMEFRAME_LABEL, type Bar, type Timeframe } from '@/lib/bars/bars';

/*
  Study → Cold Read. A past decision seen cold: a Replay decision frozen at its decision candle, or a
  screenshot masked right of its entry line. Or a random moment of a day loaded in the Replay: practice, with
  nothing logged to compare and nothing kept. No date, no account, no result until you answer. The four
  Rubric v2 rows on the clock, then Take or Pass and a target. The reveal: what happened, and the grade
  you logged at the time beside the one you just gave. Stats below, with n on each.
*/

type Item =
  | { readId: string; kind: 'replay' | 'day'; bars: Bar[]; cursor: number; open: number; end: number }
  | { readId: string; kind: 'screenshot'; shot: string; x: number };
interface Stats {
  n: number;
  medianSeconds: { n: number; value: number | null };
  agreement: { n: number; same: number };
  skippedWinners: { n: number; count: number };
  takenLosers: { n: number; count: number };
}
interface Overview { stats: Stats; pool: { replay: number; screenshot: number; available: number }; needLine: number; days: number }
interface Reveal {
  date: string; account: string | null; direction: string | null;
  decision: string | null; outcome: string | null; r: number | null; exitReason: string | null;
  levels: { entry: number | null; stop: number | null; target: number | null };
  family: 'v2' | 'legacy';
  cold: { rows: Rows; letter: string | null; choice: 'take' | 'pass' | 'timeout'; target: string | null; seconds: number };
  logged: { rows: Rows | null; rowsLetter: string | null; letter: string | null };
  moved?: { up: number; down: number; close: number } | null;
  revealTo: number | null;
}

const faint = { color: 'var(--text-faint)' } as const;
const dim = { color: 'var(--text-dim)' } as const;
const card = { borderColor: 'var(--glass-stroke)', background: 'var(--panel)' } as const;
const signed = (r: number) => `${r > 0 ? '+' : ''}${r.toFixed(2)}R`;
const targetLabel = (v: string | null) => (v ? V2_TARGETS.find((t) => t.value === v)?.label.replace(/\s*\(.*\)$/, '') ?? v : '—');
const pct = (a: number, n: number) => (n ? `${Math.round((a / n) * 100)}%` : '—');

/** `onReading`: a moment is on screen, so the page around it can step aside and leave it the whole height. */
export function ColdRead({ onReading, onExit }: { onReading?: (on: boolean) => void; onExit?: () => void }) {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [item, setItem] = useState<Item | null>(null);
  const [reveal, setReveal] = useState<Reveal | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => { void fetch('/api/cold-read').then((r) => r.json()).then(setOverview).catch(() => setError('Could not read Cold Read.')); }, []);
  useEffect(load, [load]);
  const reading = item != null;
  useEffect(() => { onReading?.(reading); return () => onReading?.(false); }, [reading, onReading]);

  const next = async (action: 'next' | 'day' = 'next') => {
    setBusy(true); setError(null); setReveal(null);
    const r = await fetch('/api/cold-read', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }) });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setItem(null); setError(j.error ?? 'Nothing to read.'); load(); return; }
    setItem(j as Item);
  };
  const done = () => { setItem(null); setReveal(null); load(); };

  if (item) return <ItemView key={item.readId} item={item} reveal={reveal} onReveal={setReveal} onNext={() => void next(item.kind === 'day' ? 'day' : 'next')} onDone={done} onExit={() => { done(); onExit?.(); }} />;

  const s = overview?.stats;
  return (
    <div className="space-y-4" data-cold-home>
      <div className="rounded-[calc(18px*var(--rk))] border p-5" style={card}>
        <p className="text-[16px] font-semibold">Cold Read</p>
        <p className="mt-1 max-w-[640px] text-[12.5px] leading-relaxed" style={dim}>
          Practice for the moment of deciding. You see one chart stopped in time and decide as if it were live, with nothing to lean on.
        </p>
        <ol className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4" data-cold-how>
          {HOW.map((h, i) => (
            <li key={h.t} className="flex gap-2.5">
              <StepDot n={i + 1} />
              <span className="min-w-0"><b className="block text-[12.5px]">{h.t}</b><span className="text-[11.5px] leading-snug" style={dim}>{h.d}</span></span>
            </li>
          ))}
        </ol>
        {overview && (
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            <Source title="Your decisions"
              note={overview.pool.replay + overview.pool.screenshot === 0
                ? 'Trades you took or passed in a Replay session you ended, and screenshots with their entry marked. None yet.'
                : `Beside the grade you logged at the time. ${overview.pool.available} ready; one shown is left out for 30 days.`}>
              <Button variant={overview.pool.available > 0 ? 'primary' : undefined} onClick={() => void next()} disabled={busy || overview.pool.available === 0} data-cold-start>Read one</Button>
              <span className="text-[11.5px] tabular-nums" style={faint} data-cold-pool>{overview.pool.replay} from the Replay · {overview.pool.screenshot} screenshots</span>
            </Source>
            <Source title="Loaded days"
              note={overview.days > 0
                ? 'A random moment between 08:30 and 11:30 New York, from the price data in your Replay. Practice only: nothing is saved.'
                : 'A random moment from the price data in your Replay. None is loaded yet: add it on the Replay page.'}>
              <Button variant={overview.pool.available === 0 && overview.days > 0 ? 'primary' : undefined} onClick={() => void next('day')} disabled={busy || overview.days === 0} data-cold-day>Read a moment</Button>
              <span className="text-[11.5px] tabular-nums" style={faint} data-cold-days={overview.days}>{overview.days} days</span>
            </Source>
          </div>
        )}
        {error && <p className="mt-3 text-[11.5px]" style={dim} data-cold-error>{error}</p>}
        {!!overview?.needLine && <MarkEntries n={overview.needLine} onMarked={load} />}
      </div>
      {s && <StatsCards s={s} />}
    </div>
  );
}

const HOW = [
  { t: 'Read the chart', d: 'It stops at one candle. The date, the account and everything after it are hidden.' },
  { t: 'Grade the four rows', d: 'Sweep, inversion, path and target, from 0 to 2, the way New trade asks them.' },
  { t: 'Take it or pass', d: 'You have at least two minutes. Taking it also needs a target.' },
  { t: 'See what happened', d: 'The chart plays on, beside what you decided and what you logged at the time.' },
] as const;

function StepDot({ n, state = 'todo' }: { n: number; state?: 'todo' | 'now' | 'done' }) {
  return (
    <span className="grid size-6 shrink-0 place-items-center rounded-full text-[11.5px] font-semibold tabular-nums"
      style={state === 'now' ? { background: 'rgb(var(--accent))', color: 'var(--on-accent)' } : { background: 'rgb(var(--accent) / 0.14)', color: state === 'done' ? 'rgb(var(--accent))' : 'var(--text)' }}>
      {state === 'done' ? '✓' : n}
    </span>
  );
}

/** What is on the screen, in one line: the answer to "what am I looking at?". */
const WHAT: Record<Item['kind'], string> = {
  replay: 'A decision you made in a Replay session, stopped at the candle where you decided.',
  day: 'A random moment between 08:30 and 11:30 New York, from the days loaded in your Replay. The last candle is now.',
  screenshot: 'One of your entry charts. Everything right of the line came after the entry and is covered.',
};

function Source({ title, note, children }: { title: string; note: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col rounded-[calc(14px*var(--rk))] border p-4" style={{ borderColor: 'var(--glass-stroke)' }}>
      <p className="text-[13px] font-semibold">{title}</p>
      <p className="mb-3 mt-0.5 text-[12px] leading-snug" style={dim}>{note}</p>
      <div className="mt-auto flex flex-wrap items-center gap-2.5">{children}</div>
    </div>
  );
}

/** The screenshots that have no entry line yet, one after another: a click on the entry candle and the next one comes. */
function MarkEntries({ n, onMarked }: { n: number; onMarked: () => void }) {
  const [list, setList] = useState<Array<{ id: string; shot: string }> | null>(null);
  const [busy, setBusy] = useState(false);
  const start = async () => setList(await fetch('/api/cold-read?unmarked=1').then((r) => (r.ok ? r.json() : [])).catch(() => []));
  const cur = list?.[0];
  const next = () => setList((l) => l?.slice(1) ?? null);
  const mark = async (x: number) => {
    if (!cur || busy) return;
    setBusy(true);
    const r = await fetch(`/api/trades/${cur.id}/entry-line`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ x }) }).catch(() => null);
    setBusy(false);
    if (r?.ok) { next(); onMarked(); }
  };
  return (
    <div className="mt-3 text-[12px]" style={dim} data-cold-mark>
      {cur ? (
        <>
          <div className="mb-2 flex items-center gap-2.5">
            <span>Click the entry candle. Everything to its right is hidden when you read it.</span>
            <Button onClick={next} disabled={busy}>Skip</Button>
            <Button onClick={() => setList(null)}>Done</Button>
          </div>
          <img key={cur.id} decoding="async" src={`/api/screenshots/${cur.shot}?w=1400`} alt="A past setup: click its entry candle" draggable={false} onError={next} data-cold-mark-shot={cur.id}
            className="max-h-[52vh] max-w-full cursor-crosshair rounded-[calc(12px*var(--rk))] border" style={{ borderColor: 'var(--glass-stroke)' }}
            onClick={(e) => { const b = e.currentTarget.getBoundingClientRect(); void mark(Math.round(((e.clientX - b.left) / b.width) * 1000) / 1000); }} />
        </>
      ) : (
        <div className="flex flex-wrap items-center gap-2.5">
          <span>{n} screenshot{n === 1 ? '' : 's'} can join your decisions once the entry is marked.</span>
          <Button onClick={() => void start()} data-cold-mark-start>Mark entries</Button>
        </div>
      )}
    </div>
  );
}

function StatsCards({ s }: { s: Stats }) {
  const tiles = [
    { k: 'time', label: 'Median decision time', value: s.medianSeconds.value != null ? `${s.medianSeconds.value.toFixed(1)}s` : '—', n: s.medianSeconds.n, sub: 'answered before the clock ran out' },
    { k: 'agree', label: 'Cold vs logged grade', value: pct(s.agreement.same, s.agreement.n), n: s.agreement.n, sub: `${s.agreement.same} of ${s.agreement.n} the same letter from the four rows · Signature Grade trades only` },
    { k: 'skipped', label: 'Skipped winners', value: `${s.skippedWinners.count}`, n: s.skippedWinners.n, sub: `of ${s.skippedWinners.n} winner${s.skippedWinners.n === 1 ? '' : 's'} shown, passed or left to the clock` },
    { k: 'losers', label: 'Taken losers', value: `${s.takenLosers.count}`, n: s.takenLosers.n, sub: `of ${s.takenLosers.n} loser${s.takenLosers.n === 1 ? '' : 's'} shown, taken` },
  ];
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-cold-stats data-cold-n={s.n}>
      {tiles.map((t) => (
        <div key={t.k} className="rounded-[calc(16px*var(--rk))] border p-4" style={card} data-cold-stat={t.k}>
          <p className="text-[11px] font-semibold uppercase tracking-wide" style={faint}>{t.label}</p>
          <p className="mt-1 text-[24px] font-semibold tabular-nums">{t.value}</p>
          <p className="mt-1 text-[11px] leading-snug" style={dim}>{t.sub}</p>
          <p className="mt-1 text-[11px] tabular-nums" style={faint}>n {t.n}</p>
        </div>
      ))}
    </div>
  );
}

function ItemView({ item, reveal, onReveal, onNext, onDone, onExit }: { onExit: () => void; item: Item; reveal: Reveal | null; onReveal: (r: Reveal) => void; onNext: () => void; onDone: () => void }) {
  const { prefs } = usePreferences();
  const limit = coldLimit(prefs.decisionSeconds);
  const [startedAt] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  const [rows, setRows] = useState<Rows>({});
  const [target, setTarget] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [tf, setTf] = useState<Timeframe>('5m');
  const sent = useRef(false);
  const cursorRef = useRef(item.kind !== 'screenshot' ? item.cursor : 0);
  const chart = useRef<ReplayChartHandle>(null);
  const onZero = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (reveal) return;
    // At zero the clock ran out: logged as such, whatever was graded.
    const id = window.setInterval(() => { const t = Date.now(); setNow(t); if (t - startedAt >= limit * 1000) onZero.current?.(); }, 200);
    return () => window.clearInterval(id);
  }, [reveal, startedAt, limit]);
  const c = clock(startedAt, now, limit);

  const send = useCallback(async (choice: 'take' | 'pass' | 'timeout') => {
    if (sent.current) return;
    if (choice !== 'timeout' && !rowsComplete(rows)) { setMsg('Grade the four rows first.'); return; }
    if (choice === 'take' && !target) { setMsg('Pick a target to take it.'); return; }
    sent.current = true;
    const r = await fetch('/api/cold-read', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'answer', readId: item.readId, rows, choice, target, limit }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setMsg(j.error ?? 'Could not save the answer.'); if (r.status !== 400 || !/Already/.test(j.error ?? '')) sent.current = false; return; }
    onReveal(j as Reveal);
  }, [rows, target, item.readId, limit, onReveal]);

  useEffect(() => { onZero.current = () => void send('timeout'); }, [send]);

  // The reveal plays the chart on past the decision and draws the trade's own lines.
  useEffect(() => {
    if (!reveal || item.kind === 'screenshot' || reveal.revealTo == null) return;
    cursorRef.current = reveal.revealTo;
    chart.current?.advance();
    const L = reveal.levels;
    if (reveal.decision === 'take' && L.entry != null) {
      chart.current?.setMarks([
        { key: 'entry', value: L.entry },
        ...(L.stop != null ? [{ key: 'stop' as const, value: L.stop }] : []),
        ...(L.target != null ? [{ key: 'target' as const, value: L.target }] : []),
      ]);
    }
  }, [reveal, item.kind]);

  const tone = c.tone === 'red' ? 'rgb(var(--outcome-loss))' : c.tone === 'amber' ? 'rgb(var(--grade-b))' : 'var(--text)';
  const letter = rowsLetter(rows);
  const step = reveal ? 3 : rowsComplete(rows) ? 2 : ROWS.some((r) => rows[r.key] != null) ? 1 : 0;
  const left = Math.ceil(c.left);
  return (
    <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_440px]" data-cold-item={item.kind} data-cold-state={reveal ? 'revealed' : 'reading'}>
      <div className="min-w-0 space-y-2">
        <div className="flex items-center justify-between gap-2 text-[11.5px]" style={faint}>
          <span className="flex min-w-0 items-center gap-2.5">
            <Button className="!px-3 !py-1 shrink-0 !text-[12px]" onClick={onExit} title={reveal ? 'Back to Study' : 'Back to Study. Nothing is saved, and this one is left out for 30 days.'} data-cold-exit>← Exit to Study</Button>
            <span className="min-w-0" style={dim} data-cold-when>{reveal ? <b style={{ color: 'var(--text)' }}>{longDate(reveal.date)}</b> : WHAT[item.kind]}</span>
          </span>
          {item.kind !== 'screenshot' && <Segmented value={tf} onChange={setTf} options={TIMEFRAMES} labelFor={(v) => TIMEFRAME_LABEL[v]} compact />}
        </div>
        <div className="relative overflow-hidden rounded-[calc(14px*var(--rk))] border" style={card}>
          {item.kind !== 'screenshot' ? (
            <div className="h-[calc(100dvh-10.5rem)] min-h-[22rem]">
              <ReplayChart ref={chart} bars={item.bars} cursorRef={cursorRef} tf={tf} sessionOpen={item.open} drawings={[]} onDrawingsChange={() => {}} onPick={null} />
            </div>
          ) : (
            <>
              <img decoding="async" src={`/api/screenshots/${item.shot}?w=1400`} alt="A past setup, up to its entry" className="block w-full select-none" draggable={false} />
              {!reveal && <div className="absolute inset-y-0 right-0" style={{ left: `${item.x * 100}%`, background: 'var(--bg-raised)', backdropFilter: 'blur(30px)' }} data-cold-mask />}
              <div className="pointer-events-none absolute inset-y-0 w-[2px]" style={{ left: `${item.x * 100}%`, background: 'rgb(var(--accent))' }} />
            </>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-2 rounded-[calc(16px*var(--rk))] border p-3.5 text-[11.5px]" style={card}>
        <ol className="grid grid-cols-4 gap-1.5" aria-label="The four steps" data-cold-step={step + 1}>
          {['Read', 'Grade', 'Decide', 'See'].map((t, i) => (
            <li key={t} className="flex items-center gap-1.5" aria-current={i === step ? 'step' : undefined} style={{ color: i === step ? 'var(--text)' : 'var(--text-dim)' }}>
              <StepDot n={i + 1} state={i < step ? 'done' : i === step ? 'now' : 'todo'} /><span className={i === step ? 'font-semibold' : ''}>{t}</span>
            </li>
          ))}
        </ol>
        {reveal ? <RevealPanel r={reveal} /> : (
          <>
            <div className="flex items-center justify-between">
              <p className="min-w-0 pr-3 text-[12px] leading-snug" style={dim} data-cold-hint>{HINT[step]}</p>
              <span className="shrink-0 text-[22px] font-semibold tabular-nums" style={{ color: tone }} aria-label={`${left} seconds left`} data-cold-clock={left}>{Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</span>
            </div>
            {ROWS.map((r) => (
              <div key={r.key} data-cold-row={r.key}>
                <p className="mb-1" style={faint}>{r.label}</p>
                <div className="grid grid-cols-3 gap-1">
                  {([2, 1, 0] as const).map((v) => {
                    const on = rows[r.key] === v;
                    const t = `rgb(var(--grade-${v === 2 ? 'a' : v === 1 ? 'b' : 'f'}))`;
                    return (
                      <button key={v} type="button" onClick={() => setRows((x) => ({ ...x, [r.key as RowKey]: v }))} aria-pressed={on} data-option={String(v)} title={r.defs[v]}
                        className="flex flex-col justify-start rounded-[calc(10px*var(--rk))] border px-2 py-1.5 text-left transition-colors"
                        style={{ borderColor: on ? t : 'var(--glass-stroke)', background: on ? `color-mix(in srgb, ${t} 14%, transparent)` : 'transparent' }}>
                        <span className="text-[13px] font-semibold tabular-nums" style={{ color: on ? t : 'var(--text-dim)' }}>{v}</span>
                        <span className="mt-0.5 text-[10.5px] leading-snug" style={{ color: on ? 'var(--text)' : 'var(--text-faint)' }}>{r.defs[v]}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
            <div>
              <p className="mb-1" style={faint}>Target (to take it)</p>
              <div className="flex flex-wrap gap-1">
                {V2_TARGETS.map((t) => (
                  <button key={t.value} type="button" onClick={() => setTarget(t.value)} title={t.label} data-cold-target={t.value} aria-pressed={target === t.value}
                    className="rounded-full border px-2 py-0.5 text-[11px]"
                    style={{ borderColor: target === t.value ? 'rgb(var(--accent))' : 'var(--glass-stroke)', color: target === t.value ? 'rgb(var(--accent))' : 'var(--text-dim)' }}>
                    {targetLabel(t.value)}
                  </button>
                ))}
              </div>
            </div>
            <p className="tabular-nums" style={dim} data-cold-letter>{letter ? `The rows say ${letter}` : 'The rows give a letter once all four are graded.'}</p>
            {msg && <p style={{ color: 'rgb(var(--outcome-loss))' }} data-cold-msg>{msg}</p>}
            <div className="flex gap-1.5">
              <Button onClick={() => void send('take')} data-cold-take>Take</Button>
              <Button onClick={() => void send('pass')} data-cold-pass>Pass</Button>
            </div>
          </>
        )}
        {reveal && (
          <div className="mt-auto flex gap-1.5 pt-1">
            <Button variant="primary" onClick={onNext} data-cold-next>Next one</Button>
            <Button onClick={onDone} data-cold-done>See my figures</Button>
          </div>
        )}
      </div>
    </div>
  );
}

const HINT = [
  'Read the chart as if it were live, then grade each row.',
  'Finish the four rows. Hover a number to read its full meaning.',
  'Would you take it here? Pick a target and take it, or pass.',
  '',
] as const;

const DECIDED: Record<string, string> = { take: 'Taken', pass: 'Passed', missed: 'Missed — too slow' };
const CHOSE: Record<string, string> = { take: 'Take', pass: 'Pass', timeout: 'Time ran out' };

function RevealPanel({ r }: { r: Reveal }) {
  if (r.moved !== undefined) return (
    <div className="space-y-2.5" data-cold-reveal>
      <div>
        <p className="text-[13px] font-semibold">What happened next</p>
        {r.moved ? (
          <p className="mt-0.5 text-[12.5px] tabular-nums" data-cold-moved>
            In the next three hours: {r.moved.up} points up at most, {r.moved.down} down at most, {r.moved.close === 0 ? 'and back where it was' : `${Math.abs(r.moved.close)} ${r.moved.close > 0 ? 'higher' : 'lower'} at the end`}.
          </p>
        ) : <p className="mt-0.5 text-[12.5px]">The data ends here.</p>}
      </div>
      <div>
        <p className="mb-1" style={faint}>Your call</p>
        <p data-cold-call>{CHOSE[r.cold.choice]}{r.cold.target ? ` · ${targetLabel(r.cold.target)}` : ''} · {r.cold.seconds.toFixed(1)}s{r.cold.letter ? ` · the rows say ${r.cold.letter}` : ''}</p>
      </div>
      <p className="text-[11.5px] leading-snug" style={dim}>The chart now shows the three hours after your decision. Compare them with your four rows: was the path as clean, and the target as reachable, as you graded them?</p>
      <p className="text-[11px] leading-snug" style={dim}>A loaded day has no trade of yours in it, so there is nothing to compare: practice only, not in the figures and not saved.</p>
    </div>
  );
  const happened = r.r != null ? `${DECIDED[r.decision ?? 'take'] ?? 'Taken'} · ${signed(r.r)}${r.exitReason ? ` · ${r.exitReason}` : ''}`
    : r.decision === 'pass' || r.decision === 'missed' ? `${DECIDED[r.decision]} — no result to compare`
      : 'No result yet — Step 2 not written';
  const same = r.cold.letter != null && r.logged.rowsLetter != null && r.cold.letter === r.logged.rowsLetter;
  return (
    <div className="space-y-2.5" data-cold-reveal>
      <div>
        <p className="text-[13px] font-semibold">What happened</p>
        <p className="mt-0.5 text-[12.5px]" data-cold-happened>{happened}</p>
        <p className="mt-0.5" style={faint}>{[r.account, r.direction].filter(Boolean).join(' · ')}</p>
      </div>
      <div>
        <p className="mb-1" style={faint}>Your call</p>
        <p data-cold-call>{CHOSE[r.cold.choice]}{r.cold.target ? ` · ${targetLabel(r.cold.target)}` : ''} · {r.cold.seconds.toFixed(1)}s</p>
      </div>
      <table className="w-full text-left tabular-nums" data-cold-compare>
        <thead><tr style={faint}><th className="py-0.5 font-normal">Row</th><th className="py-0.5 font-normal">Cold</th><th className="py-0.5 font-normal">Logged</th></tr></thead>
        <tbody>
          {ROWS.map((x) => (
            <tr key={x.key} className="border-t" style={{ borderColor: 'var(--glass-stroke)' }}>
              <td className="py-1 pr-2" style={dim}>{x.label}</td>
              <td className="py-1">{r.cold.rows[x.key] ?? '—'}</td>
              <td className="py-1">{r.logged.rows ? r.logged.rows[x.key] ?? '—' : '—'}</td>
            </tr>
          ))}
          <tr className="border-t font-semibold" style={{ borderColor: 'var(--glass-stroke)' }}>
            <td className="py-1 pr-2">From the rows</td>
            <td className="py-1" data-cold-letter-cold>{r.cold.letter ?? '—'}</td>
            <td className="py-1" data-cold-letter-logged>{r.logged.rowsLetter ?? '—'}</td>
          </tr>
        </tbody>
      </table>
      <p className="text-[11px] leading-snug" style={dim} data-cold-agree>
        {r.family === 'legacy'
          ? `Logged under the Legacy rubric (${r.logged.letter ?? '—'}): shown, never compared — the two rubrics are not mixed.`
          : r.cold.letter == null || r.logged.rowsLetter == null ? 'Not compared: a side has rows left ungraded.'
            : `${same ? 'The same letter' : 'A different letter'} from the four rows. Logged grade with its caps: ${r.logged.letter === 'F' ? 'No trade' : r.logged.letter ?? '—'}.`}
      </p>
    </div>
  );
}

function longDate(d: string): string {
  const day = d.slice(0, 10);
  const when = new Date(`${day}T12:00:00Z`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  return /T\d\d:\d\d/.test(d) ? `${when} · ${d.slice(11, 16)}` : when;
}
