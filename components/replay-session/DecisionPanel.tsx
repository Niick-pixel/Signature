'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Segmented } from '@/components/ui/Segmented';
import { Button } from '@/components/ui/Button';
import { PlanStrip, type PlanCard } from '@/components/replay/ReplayPlan';
import {
  clock, gradeV2, HTF_ORIGINS, LEG_LOCATIONS, needsOverride, OVERRIDE_PROMPT, PASS_REASONS, ROWS, SCENARIO_LABEL,
  V2_PLANNED_RS, V2_TARGETS, type HtfOrigin, type LegLocation, type RowKey, type Scenario, type TimedKey, type V2Grade,
} from '@/lib/decision';

/*
  Step 1 in the Replay, over the paused chart. The same questions, the same grade and the same clock as the
  New trade form (lib/decision) — nothing new is decided here, only where it sits. Nothing starts picked.

  The clock: at zero the setup has gone and the decision is logged as missed (the Replay's own rule — the
  chart doesn't move while you decide, so the clock is the market). Take moves on to placing the order with
  clicks; Pass asks why, with the reason chips.
*/

export interface Step1 {
  direction: 'Long' | 'Short';
  rows: Record<RowKey, 0 | 1 | 2>;
  gap: boolean;
  scenario: Scenario;
  leg: LegLocation | null;
  htfOrigin: HtfOrigin | null;
  target: string;
  plannedR: string;
  grade: V2Grade;
  scoredAt: Partial<Record<TimedKey, number>>;
  noBiasDay: boolean;
}

const WIN = 'var(--outcome-win)', LOSS = 'var(--outcome-loss)';
const faint = { color: 'var(--text-faint)' } as const;
const LETTER_TONE: Record<string, string> = { 'A+': 'rgb(var(--grade-aplus))', A: 'rgb(var(--grade-a))', B: 'rgb(var(--grade-b))', 'No trade': 'rgb(var(--grade-f))' };

export function DecisionPanel({ startedAt, limit, cards, planTitle, noBiasDay, onTake, onPass, onMissed, onCancel }: {
  startedAt: number; limit: number;
  /** The session's locked plan (Scenario A/B), as Step 1 of the New trade form shows a replay day's. */
  cards: PlanCard[] | null; planTitle: string;
  /** The plan has no bias: both scenarios cap at B (lib/replay noBiasCap). */
  noBiasDay: boolean;
  onTake: (s: Step1, at: number, override: boolean) => void;
  onPass: (s: Step1 | null, reasons: string[], at: number) => void;
  onMissed: (s: Step1 | null, at: number) => void;
  /** Only while nothing is answered: closes without logging anything. */
  onCancel: () => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  const [direction, setDirection] = useState<'Long' | 'Short' | null>(null);
  const [rows, setRows] = useState<Partial<Record<RowKey, 0 | 1 | 2>>>({});
  const [gap, setGap] = useState<boolean | null>(null);
  const [scenario, setScenario] = useState<Scenario | null>(null);
  const [leg, setLeg] = useState<LegLocation | null>(null);
  const [htfOrigin, setHtfOrigin] = useState<HtfOrigin | null>(null);
  const [target, setTarget] = useState<string | null>(null);
  const [plannedR, setPlannedR] = useState<string | null>(null);
  const [scoredAt, setScoredAt] = useState<Partial<Record<TimedKey, number>>>({});
  const [passing, setPassing] = useState(false);
  const [reasons, setReasons] = useState<string[]>([]);
  const [asking, setAsking] = useState(false);
  const [owedMsg, setOwedMsg] = useState<string | null>(null);
  const done = useRef(false);

  useEffect(() => { const id = window.setInterval(() => setNow(Date.now()), 200); return () => window.clearInterval(id); }, []);
  const c = clock(startedAt, now, limit);

  const grade = useMemo(() => gradeV2({ ...rows, singular_gap: gap, direction, plan_scenario: scenario, leg_location: leg, planned_rr: plannedR, no_bias_day: noBiasDay }),
    [rows, gap, direction, scenario, leg, plannedR, noBiasDay]);
  const owed = [
    ...(direction ? [] : ['direction']), ...grade.missing.map((k) => ROWS.find((r) => r.key === k)!.label.toLowerCase()),
    ...(gap == null ? ['singular gap'] : []), ...(scenario ? [] : ['scenario']), ...(plannedR ? [] : ['planned R']), ...(target ? [] : ['target']),
  ];
  const ready = owed.length === 0;
  const answered = direction != null || Object.keys(rows).length > 0 || gap != null;
  const step1 = (): Step1 | null => ready ? {
    direction: direction!, rows: rows as Record<RowKey, 0 | 1 | 2>, gap: gap!, scenario: scenario!, leg, htfOrigin,
    target: target!, plannedR: plannedR!, grade, scoredAt, noBiasDay,
  } : null;

  // At zero: missed.
  const expired = c.expired;
  useEffect(() => {
    if (!expired || done.current) return;
    done.current = true;
    onMissed(step1(), startedAt + limit * 1000);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expired]);

  const score = (k: RowKey, v: 0 | 1 | 2) => { setRows((r) => ({ ...r, [k]: v })); setScoredAt((s) => ({ ...s, [k]: Date.now() })); };
  const take = (override = false) => {
    if (done.current) return;
    if (!ready) { setOwedMsg(`Still to answer: ${owed.join(', ')}.`); return; }
    if (!override && needsOverride(grade)) { setAsking(true); return; }
    done.current = true;
    onTake(step1()!, Date.now(), override);
  };
  const pass = () => {
    if (done.current || !reasons.length) return;
    done.current = true;
    onPass(step1(), reasons, Date.now());
  };

  const tone = c.tone === 'red' ? 'rgb(var(--outcome-loss))' : c.tone === 'amber' ? 'rgb(var(--grade-b))' : 'var(--text)';
  return (
    <div className="flex max-h-full w-[min(440px,100%)] flex-col rounded-[calc(16px*var(--rk))] border p-3.5 shadow-xl backdrop-blur-xl"
      style={{ borderColor: 'var(--glass-stroke)', background: 'color-mix(in srgb, var(--bg-raised, var(--bg)) 94%, transparent)' }} data-replay-decision>
      <div className="flex items-center justify-between gap-2">
        <p className="text-[13px] font-semibold">Step 1 · decide</p>
        <span className="text-[22px] font-semibold tabular-nums" style={{ color: tone }} data-replay-clock>{Math.ceil(c.left)}s</span>
      </div>
      <div className="-mx-1 mt-2.5 min-h-0 flex-1 space-y-2.5 overflow-y-auto px-1 text-[11.5px]">
        <PlanStrip cards={cards} direction={direction} title={planTitle} empty={<>no plan locked — this trade is <b>Unplanned</b> (max B).</>} />
        <Segmented value={direction} onChange={setDirection} options={['Long', 'Short'] as const} accentFor={(v) => (v === 'Long' ? WIN : LOSS)} compact />
        {ROWS.map((r) => (
          <div key={r.key}>
            <p className="mb-1" style={faint}>{r.label}</p>
            <div className="grid grid-cols-3 gap-1">
              {([2, 1, 0] as const).map((v) => {
                const on = rows[r.key] === v;
                const t = `rgb(var(--grade-${v === 2 ? 'a' : v === 1 ? 'b' : 'f'}))`;
                return (
                  <button key={v} type="button" onClick={() => score(r.key, v)} aria-pressed={on} data-option={String(v)} title={r.defs[v]}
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
          <p className="mb-1" style={faint}>Singular gap</p>
          <Segmented value={gap == null ? null : gap ? 'one' : 'many'} onChange={(v) => { setGap(v === 'one'); setScoredAt((s) => ({ ...s, singular_gap: Date.now() })); }}
            options={['one', 'many'] as const} labelFor={(v) => (v === 'one' ? 'One gap' : 'More than one')} accentFor={(v) => (v === 'one' ? WIN : LOSS)} compact />
        </div>
        <div>
          <p className="mb-1" style={faint}>Scenario · chosen every time</p>
          <Segmented value={scenario} onChange={setScenario} options={['A', 'B', 'none'] as const} labelFor={(v) => (v === 'none' ? 'Unplanned' : v)}
            titleFor={(v) => SCENARIO_LABEL[v]} accentFor={(v) => (v === 'A' ? WIN : 'var(--grade-b)')} compact />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div><p className="mb-1" style={faint}>Leg location</p><Segmented value={leg} onChange={setLeg} options={LEG_LOCATIONS} compact /></div>
          <div><p className="mb-1" style={faint}>HTF origin</p><Segmented value={htfOrigin} onChange={setHtfOrigin} options={HTF_ORIGINS} compact /></div>
        </div>
        <div>
          <p className="mb-1" style={faint}>Target</p>
          <div data-groove className="flex flex-wrap gap-1">
            {V2_TARGETS.map((t) => (
              <button key={t.value} type="button" onClick={() => setTarget(t.value)} title={t.label} data-replay-target={t.value}
                className="ui-chip" data-on={(target === t.value) || undefined}
                style={{ borderColor: target === t.value ? 'rgb(var(--accent))' : 'var(--glass-stroke)', color: target === t.value ? 'rgb(var(--accent))' : 'var(--text-dim)' }}>
                {t.label.replace(/\s*\(.*\)$/, '')}
              </button>
            ))}
          </div>
        </div>
        <div><p className="mb-1" style={faint}>Planned R</p><Segmented value={plannedR as typeof V2_PLANNED_RS[number] | null} onChange={setPlannedR} options={V2_PLANNED_RS} compact /></div>
      </div>

      <div className="mt-3 shrink-0 rounded-[calc(10px*var(--rk))] border px-2.5 py-1.5 text-[11.5px]" style={{ borderColor: 'var(--glass-stroke)' }} data-replay-grade={grade.letter}>
        <span className="font-semibold" style={{ color: LETTER_TONE[grade.letter] }}>{grade.complete ? grade.letter : '…'}</span>
        <span className="ml-2" style={faint}>{grade.complete ? grade.reason : `${grade.total}/8 so far`}</span>
      </div>

      {passing ? (
        <div className="mt-3 shrink-0" data-replay-pass>
          <p className="mb-1 text-[11.5px]" style={faint}>Why pass?</p>
          <div data-groove className="flex flex-wrap gap-1">
            {PASS_REASONS.map((r) => {
              const on = reasons.includes(r);
              return (
                <button key={r} type="button" onClick={() => setReasons((x) => (on ? x.filter((y) => y !== r) : [...x, r]))}
                  className="ui-chip" data-on={(on) || undefined} style={{ borderColor: on ? 'rgb(var(--accent))' : 'var(--glass-stroke)', color: on ? 'rgb(var(--accent))' : 'var(--text-dim)' }}>{r}</button>
              );
            })}
          </div>
          <div className="mt-2 flex gap-1.5">
            <Button onClick={pass} disabled={!reasons.length} data-replay-log-pass>Log the pass</Button>
            <Button onClick={() => setPassing(false)}>Back</Button>
          </div>
        </div>
      ) : asking ? (
        <div className="mt-3 shrink-0 text-[11.5px]">
          <p>{OVERRIDE_PROMPT}</p>
          <div className="mt-2 flex gap-1.5"><Button onClick={() => take(true)}>Take anyway</Button><Button onClick={() => setAsking(false)}>Back</Button></div>
        </div>
      ) : (
        <div className="mt-3 flex shrink-0 flex-wrap gap-1.5">
          <Button onClick={() => take()} data-replay-take>Take</Button>
          <Button onClick={() => setPassing(true)} data-replay-pass-open>Pass</Button>
          {!answered && <Button onClick={onCancel} title="Nothing answered yet: close without logging anything">Not a setup</Button>}
        </div>
      )}
      {owedMsg && !ready && <p className="mt-1.5 text-[11px]" style={{ color: 'rgb(var(--outcome-loss))' }}>{owedMsg}</p>}
    </div>
  );
}
