'use client';

import { recordedAll } from '@/lib/tradeCopies';
import { answerText, gradeCustom } from '@/lib/customRubric';
import { signed } from '@/lib/signed';
import { Fragment, useEffect, useState } from 'react';
import {
  AUTO_MARKET_TAGS, DECISION_LABEL, ROWS, SCENARIO_LABEL, SINGULAR_GAP_LABEL, V2_ENTRIES, V2_LETTER_OF, V2_MEASURE, V2_TARGETS,
  gapOf, gradeV2, overTime, rulesFollowedV2, step1EditedAfterOutcome, v2ToFill,
  type Decision, type RowScore, type Scenario,
} from '@/lib/decision';
import { BACKTEST } from '@/lib/domain';
import { MIN_EXPLANATION, MIN_LESSON, MIN_PASS_EXPLANATION, type Trade } from '@/lib/types';
import { scenarioLine, type ReplayDay } from '@/lib/replay';
import { PLAN_LABEL, type PlanMatch } from '@/lib/planMatch';
import { DecisionReplay } from '@/components/capture/DecisionFlow';
import { Help } from '@/components/ui/Help';
import { useRouter } from 'next/navigation';
import { tradeWhen } from '@/lib/when';

/*
  The trade summary for a Signature Grade trade (046–049): the grade as v2 gives it
  (the four rows, the gate, the caps — and how that is measured), the decision
  and its clock, the facts, the outcome step, the three tag groups, and what
  is still to fill. An older trade keeps the checklist view (DetailPanel).
*/

const faint = { color: 'var(--text-faint)' } as const;
const dim = { color: 'var(--text-dim)' } as const;
const WIN = 'var(--outcome-win)';
const LOSS = 'var(--outcome-loss)';
export const V2_TONE: Record<string, string> = { 'A+': 'rgb(var(--grade-aplus))', A: 'rgb(var(--grade-a))', B: 'rgb(var(--grade-b))', 'No trade': 'rgb(var(--grade-f))' };
const SCORE_TONE: Record<RowScore, string> = { 2: 'rgb(var(--grade-aplus))', 1: 'rgb(var(--grade-b))', 0: 'rgb(var(--grade-f))' };

function Section({ title, right, children, data }: { title: string; right?: React.ReactNode; children: React.ReactNode; data?: string }) {
  return (
    <section className="lg-inset rounded-[calc(18px*var(--rk))] px-4 py-2.5" style={{ background: 'var(--glass-fill)' }} data-v2-section={data}>
      <div className="mb-1.5 flex items-baseline justify-between gap-3">
        <span className="text-[12.5px] font-semibold">{title}</span>
        {right}
      </div>
      {children}
    </section>
  );
}

function Row({ label, value, tone }: { label: string; value: React.ReactNode; tone?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-[3px]">
      <span className="text-[11px]" style={faint}>{label}</span>
      <span className="text-right text-[12px]" style={tone ? { color: tone } : undefined}>{value ?? '—'}</span>
    </div>
  );
}

function Chips({ items, tone, auto = [] }: { items: readonly string[]; tone: string; auto?: readonly string[] }) {
  if (!items.length) return <span className="text-[11.5px]" style={faint}>—</span>;
  return (
    <div className="flex flex-wrap gap-1.5">
      {items.map((x) => (
        <span key={x} className="rounded-full border px-2.5 py-0.5 text-[11.5px] font-medium"
          style={{ color: `rgb(${tone})`, borderColor: `rgb(${tone} / 0.4)`, background: `rgb(${tone} / 0.08)` }}>
          {x}{auto.includes(x) && <span className="ml-1 text-[9.5px] font-normal opacity-70">auto</span>}
        </span>
      ))}
    </div>
  );
}

const label = (list: ReadonlyArray<{ value: string; label: string }>, v: string | null | undefined) => (v ? list.find((x) => x.value === v)?.label ?? v : null);
const signedR = (r: number | null | undefined) => (r == null ? null : `${signed(r, 2)}R`);

/** The grade block for the panel's header: letter, total, rubric. */
export function V2GradeBlock({ trade }: { trade: Trade }) {
  const custom = trade.rubric_record ? gradeCustom(trade.rubric_record.definition, trade.rubric_record.answers, trade.planned_rr) : null;
  const g = custom ?? { total: gradeV2(trade).total, max: 8 };
  // A miss on a custom rubric may be left half answered: it has no letter, and is not called a no trade.
  const stored = V2_LETTER_OF(trade.grade_letter);
  const letter = stored ?? (custom ? '—' : 'No trade');
  const tone = V2_TONE[letter] ?? 'var(--text-faint)';
  return (
    <div className="rounded-[calc(18px*var(--rk))] border px-3.5 py-2 text-right" data-v2-grade={letter}
      style={{ borderColor: `color-mix(in srgb, ${tone} 45%, transparent)`, background: `color-mix(in srgb, ${tone} 9%, transparent)` }}>
      <span className="text-[26px] font-semibold leading-none" style={{ color: tone }}>{letter}</span>
      <span className="ml-2 text-[12px] tabular-nums" style={faint}>{g.total}/{g.max}</span>
      <p className="mt-0.5 text-[10px] uppercase tracking-[0.08em]" style={faint}>{custom ? trade.rubric_record!.name : 'Signature Grade · 4 rows'}</p>
    </div>
  );
}

/** The grade on a rubric of your own: every step as it was asked, and how this rubric measures. */
function CustomGradeSection({ trade }: { trade: Trade }) {
  const record = trade.rubric_record!;
  const { definition: d, answers, name } = record;
  const g = gradeCustom(d, answers, trade.planned_rr);
  return (
    <Section title={`${name} · how it was graded`} data="grade" right={<span className="text-[11px] tabular-nums" style={dim}>{g.missing.length ? `${g.missing.length} not answered` : g.reason}</span>}>
      <div className="grid gap-2 sm:grid-cols-2" data-custom-grade>
        {d.steps.map((s) => {
          const a = answers[s.id];
          const tone = a == null ? 'var(--text-faint)' : s.kind === 'score' ? SCORE_TONE[a as RowScore] : s.kind === 'gate' ? (a ? 'rgb(var(--grade-aplus))' : 'rgb(var(--grade-f))') : 'var(--text)';
          return (
            <div key={s.id} className="rounded-[calc(14px*var(--rk))] border px-3 py-2" data-v2-row={s.id} data-score={a == null ? '' : String(a)}
              style={{ borderColor: a != null && s.kind !== 'fact' ? `color-mix(in srgb, ${tone} 40%, transparent)` : 'var(--glass-stroke)' }}>
              <div className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 text-[11.5px] font-semibold">{s.label}</span>
                {s.kind === 'score' && <span className="shrink-0 text-[13px] font-semibold tabular-nums" style={{ color: tone }}>{(a as number | null) ?? '—'}<span className="text-[10.5px] font-normal" style={faint}>/2{s.weight > 1 ? ` ×${s.weight}` : ''}</span></span>}
                {s.kind === 'gate' && <span className="shrink-0 text-[11px] font-semibold" style={{ color: tone }}>{a == null ? '—' : a ? 'Pass' : 'Fail'}</span>}
              </div>
              <p className="mt-0.5 text-[11px] leading-snug" style={dim}>{a == null ? 'Not answered.' : s.kind === 'score' ? s.defs[a as RowScore] || 'No words for this score.' : answerText(s, a)}</p>
            </div>
          );
        })}
      </div>
      {(g.caps.length > 0 || g.stops.length > 0) && <p className="mt-2 text-[11.5px]" style={{ color: 'rgb(var(--amber))' }} data-v2-caps>{g.reason}</p>}
      <p className="mt-2.5 border-t pt-2 text-[10.5px] leading-snug" style={{ borderColor: 'var(--glass-stroke)', ...faint }} data-v2-measure>
        {`A+ from ${d.bands.aplus}% of the points, A from ${d.bands.a}%, B from ${d.bands.b}%.`}{d.minR != null ? ` Planned R under ${d.minR} is no trade.` : ''}
        {' '}The rubric as it was at the decision{trade.rubric_rev ? `, revision ${trade.rubric_rev}` : ''}; changing it later changes nothing here.
      </p>
    </Section>
  );
}

/** The words of Step 2: what happened, and the lesson. The trade window keeps them under the chart. */
export function TradeWords({ trade }: { trade: Trade }) {
  const text = trade.explanation?.trim(); const lesson = trade.lesson?.trim();
  if (!text && !lesson) return null;
  return (
    <div className="space-y-3" data-trade-words>
      {text && <p className="whitespace-pre-wrap text-[13px] leading-relaxed [overflow-wrap:anywhere]" data-v2-explanation>{trade.explanation}</p>}
      {lesson && (
        <div className="lg-inset rounded-[calc(14px*var(--rk))] px-4 py-3" data-side="accent" style={{ background: 'var(--glass-fill)' }}>
          <div className="mb-1 text-[11.5px] font-semibold" style={faint}>Lesson</div>
          <p className="whitespace-pre-wrap text-[13px] leading-relaxed [overflow-wrap:anywhere]">{trade.lesson}</p>
        </div>
      )}
    </div>
  );
}

/** `words={false}`: the place it is shown in has the explanation and the lesson already. */
/** `split`: the grade side by side with the decision and its outcome, for a wide window (`extra` goes under the review). */
export function V2Summary({ trade, plan, onChanged, words = true, split = false, extra }: { trade: Trade; plan: PlanMatch | null; onChanged?: () => void; words?: boolean; split?: boolean; extra?: React.ReactNode }) {
  const decision = (trade.decision ?? 'take') as Decision;
  const taken = decision === 'take';
  /** Graded on a rubric of your own: the scenario, leg, origin, target and entry were never asked. */
  const own = trade.rubric_record != null;
  const g = gradeV2(trade);
  const gap = gapOf(trade.singular_gap);
  const over = overTime(trade);
  const fill = v2ToFill(trade, { explanation: MIN_EXPLANATION, lesson: MIN_LESSON, pass: MIN_PASS_EXPLANATION });
  const verdict = rulesFollowedV2(trade, { maxRiskPct: 1, backtest: trade.account === BACKTEST });

  // The replay day it was traded on: the plan's A and B, read back.
  const [found, setDay] = useState<ReplayDay | null>(null);
  const day = found && found.id === trade.replay_day_id ? found : null;
  useEffect(() => {
    if (!trade.replay_day_id) return;
    let live = true;
    void fetch('/api/replay').then((r) => (r.ok ? r.json() : null)).then((j: { days?: ReplayDay[] } | null) => {
      if (live) setDay(j?.days?.find((d) => d.id === trade.replay_day_id) ?? null);
    }).catch(() => {});
    return () => { live = false; };
  }, [trade.replay_day_id]);
  const scen = trade.plan_scenario as Scenario | null;
  const planned = day && (scen === 'A' || scen === 'B') ? day.scenarios[scen === 'A' ? 'a' : 'b'] : null;

  const tagged = trade.mistake_tags.length + (trade.market_tags ?? []).length + trade.worked_tags.length > 0;

  // 2 and 3. The decision and the facts it was made on, then the outcome.
  const decided = (
      <div className={`grid gap-3 sm:grid-cols-2 ${split ? 'xl:grid-cols-1' : ''}`}>
        <Section title="The decision" data="decision">
          <WhenRow trade={trade} onChanged={onChanged} />
          <Row label="Decision" value={DECISION_LABEL[decision]} tone={taken ? undefined : 'var(--text-dim)'} />
          <Row label="Time" value={<>{trade.decision_seconds ?? '—'}s{trade.decision_limit ? ` of ${trade.decision_limit}s` : ' · untimed'}{over ? ' · over the limit' : ''}</>}
            tone={over ? 'rgb(var(--amber))' : undefined} />
          <Row label="Direction" value={trade.direction} />
          {!own && <Row label="Scenario" value={scen ? SCENARIO_LABEL[scen] : null} />}
          {day && <Row label="Replay day" value={`Day ${day.sequence} · ${day.replay_date}${day.amended_at ? ' · amended' : ''}`} />}
          {planned && <p className="pb-1 text-right text-[11px]" style={faint} data-v2-planned>Planned: {scenarioLine(planned)}</p>}
          {!own && <>
          <Row label="Leg location" value={trade.leg_location} />
          <Row label="HTF origin" value={trade.htf_origin} />
          <Row label="Target type" value={label(V2_TARGETS, trade.target_type)} />
          <Row label="Entry type" value={label(V2_ENTRIES, trade.entry_method)} />
          </>}
          <Row label="Planned R" value={trade.planned_rr ? `${trade.planned_rr}R` : null} />
          <Row label="Confidence" value={trade.confidence_at_entry ? `${trade.confidence_at_entry}/5` : null} />
        </Section>

        {/* 3. The outcome step. */}
        <Section title={taken ? 'The outcome' : decision === 'missed' ? 'What the miss cost' : 'What the pass cost'} data="outcome">
          {taken ? <>
            <Row label="Result" value={trade.outcome_at ? `${trade.outcome}${trade.partial_win ? ' · partial' : ''}` : 'Not written yet'}
              tone={!trade.outcome_at ? 'rgb(var(--amber))' : trade.outcome === 'Win' ? `rgb(${WIN})` : trade.outcome === 'Loss' ? `rgb(${LOSS})` : undefined} />
            <Row label="R" value={signedR(trade.r_multiple)} />
            <Row label="Exit" value={trade.exit_reason} />
            <Row label="Max R reached" value={trade.mfe_r != null ? `${trade.mfe_r}R` : null} />
            <Row label="Reached 1R" value={trade.reached_1r == null ? null : trade.reached_1r ? 'Yes' : 'No'} />
            <Row label="Management" value={trade.management} />
            <Row label="Contracts · P&L" value={`${trade.contracts ?? '—'} · ${recordedAll(trade) == null ? '—' : `${recordedAll(trade)! < 0 ? '−' : ''}$${Math.abs(recordedAll(trade)!).toFixed(2)}`}`} />
          </> : <>
            <Row label="R it would have made" value={signedR(trade.would_be_r)} />
            <Row label="Max R it would have reached" value={trade.would_be_mfe_r != null ? `${trade.would_be_mfe_r}R` : null} />
            <div className="py-1">
              <span className="text-[11px]" style={faint}>{decision === 'missed' ? 'Why I missed' : 'Why I passed'}</span>
              <div className="mt-1 flex flex-wrap justify-end gap-1.5" data-v2-reasons>
                {(trade.pass_reasons ?? []).length ? trade.pass_reasons!.map((x) => (
                  <span key={x} className="rounded-full border px-2.5 py-0.5 text-[11.5px]" style={{ borderColor: 'var(--glass-stroke)', fontWeight: x === trade.pass_main_reason ? 600 : 400 }}>
                    {x}{x === trade.pass_main_reason && <span className="ml-1 text-[9.5px] opacity-70">main</span>}
                  </span>
                )) : <span className="text-[11.5px]" style={faint}>—</span>}
              </div>
            </div>
          </>}
          <div className="mt-1.5 border-t pt-2" style={{ borderColor: 'var(--glass-stroke)' }}>
            <DecisionReplay trade={trade} compact plain />
          </div>
        </Section>
      </div>
  );

  return (
    <div className={split ? 'grid items-start gap-3 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]' : 'space-y-2.5'} data-v2-summary>
      <div className={split ? 'min-w-0 space-y-2.5' : 'contents'}>
      {/* What it still owes, before anything else. */}
      {fill.owed.length > 0 && (
        <p className="rounded-[calc(14px*var(--rk))] border px-4 py-2.5 text-[12px] leading-snug" data-v2-owed
          style={{ borderColor: 'rgb(var(--amber) / 0.5)', background: 'rgb(var(--amber) / 0.08)' }}>
          <b style={{ color: 'rgb(var(--amber))' }}>Still to fill: </b>{fill.owed.join(', ')}.{' '}
          <a href={`/new?edit=${trade.id}`} className="font-medium underline underline-offset-2" style={{ color: 'rgb(var(--accent))' }}>Open Step 2</a>
        </p>
      )}
      {trade.grade_override && (
        <p className="rounded-[calc(14px*var(--rk))] px-4 py-2.5 text-[12px] font-semibold" style={{ color: `rgb(${LOSS})`, background: `rgb(${LOSS} / 0.10)` }} data-v2-override>
          Taken although the grade said no trade.
        </p>
      )}
      {trade.step1_edited_at && trade.step1_original && (
        <p className="rounded-[calc(14px*var(--rk))] border px-4 py-2 text-[11.5px]" style={{ borderColor: 'var(--glass-stroke)', ...dim }} data-v2-edited>
          Step 1 edited once · was <b>{V2_LETTER_OF(trade.step1_original.letter) ?? 'No trade'}</b>
          {step1EditedAfterOutcome(trade) && <> · after the outcome, so out of the graded sample</>}.
        </p>
      )}

      {/* The words, as written in Step 2. */}
      {words && <TradeWords trade={trade} />}

      {/* 1. The grade, row by row, and how it is measured. */}
      {trade.rubric_record ? <CustomGradeSection trade={trade} /> : <Section title="Signature Grade · how it was graded" data="grade"
        right={<span className="text-[11px] tabular-nums" style={dim}>{g.total}/8 · {g.reason}</span>}>
        <div className="mb-2 flex items-center justify-between gap-3 rounded-[calc(10px*var(--rk))] px-2.5 py-1.5 text-[11.5px]" data-v2-gate={gap ?? ''}
          style={{ background: gap === 'many' ? `rgb(${LOSS} / 0.10)` : 'var(--glass-fill-strong)' }}>
          <span><span style={faint}>Gate · </span>singular gap</span>
          <b style={{ color: gap === 'one' ? 'rgb(var(--grade-aplus))' : gap === 'many' ? `rgb(${LOSS})` : 'var(--text-faint)' }}>
            {gap ? SINGULAR_GAP_LABEL[gap] : 'not answered'}{gap === 'many' && ' — no trade'}
          </b>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          {ROWS.map((r) => {
            const v = trade[r.key] as RowScore | null;
            return (
              <div key={r.key} className="rounded-[calc(14px*var(--rk))] border px-3 py-2" data-v2-row={r.key} data-score={v ?? ''}
                style={{ borderColor: v != null ? `color-mix(in srgb, ${SCORE_TONE[v]} 40%, transparent)` : 'var(--glass-stroke)' }}>
                <div className="flex items-baseline justify-between">
                  <span className="text-[11.5px] font-semibold">{r.label}</span>
                  <span className="text-[13px] font-semibold tabular-nums" style={{ color: v != null ? SCORE_TONE[v] : 'var(--text-faint)' }}>{v ?? '—'}<span className="text-[10.5px] font-normal" style={faint}>/2</span></span>
                </div>
                <p className="mt-0.5 text-[11px] leading-snug" style={dim}>{v != null ? r.defs[v] : 'Not scored.'}</p>
              </div>
            );
          })}
        </div>
        {g.caps.length > 0 && <p className="mt-2 text-[11.5px]" style={{ color: 'rgb(var(--amber))' }} data-v2-caps>{g.caps.map((c) => c.message).join(' ')}</p>}
        <div className="mt-2 flex items-center justify-between gap-3 text-[10.5px] leading-snug" style={faint} data-v2-measure>
          <p>{V2_MEASURE.rows}</p>
          <Help side="left">{V2_MEASURE.gates} {V2_MEASURE.caps}</Help>
        </div>
      </Section>}

      {!split && decided}

      {/* 4. The tags, as Step 2 asks them. */}
      {taken && tagged && (
        <Section title="Tags" data="tags">
          {/* A row each, its tags beside its name: three narrow columns broke every tag over several lines. */}
          <div className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-4 gap-y-2">
            {([['ME', 'what I did wrong', trade.mistake_tags, LOSS, []], ['MARKET', '', trade.market_tags ?? [], 'var(--amber)', AUTO_MARKET_TAGS], ['WORKED', '', trade.worked_tags, WIN, []]] as const).map(([name, about, items, tone, auto]) => (
              <Fragment key={name}>
                <p className="text-[10.5px] font-semibold" style={faint}>{name}{about && <span className="font-normal"> · {about}</span>}</p>
                <Chips items={items} tone={tone} auto={auto} />
              </Fragment>
            ))}
          </div>
        </Section>
      )}

      {/* 5. The review: rules, the plan, the drill, the honest re-grade. */}
      <Section title="Review" data="review"
        right={<Help side="left">Rules kept is computed, never asked: broken by taking a no-trade grade, by any ME tag, or by risk over 1% (and, live, the day&rsquo;s rule breaks).</Help>}>
        <Row label="Rules" value={verdict.followed ? 'Kept' : `Broken — ${verdict.reasons.join(', ')}`} tone={verdict.followed ? undefined : `rgb(${LOSS})`} />
        <Row label="Morning plan" value={plan == null ? null : (
          <span data-plan={plan.status} style={{ color: plan.status === 'off' ? 'rgb(var(--amber))' : plan.status === 'none' ? 'var(--text-faint)' : undefined }}>
            {PLAN_LABEL[plan.status]}{plan.status === 'off' && ` — ${plan.diffs.join('; ')}`}{plan.status === 'in' && ` — ${plan.agreed.join(', ')}`}
          </span>
        )} />
        {trade.drill_key && <Row label="Drill on this trade" value={trade.drill_kept ?? 'unanswered'} tone={trade.drill_kept === 'broken' ? `rgb(${LOSS})` : undefined} />}
        {taken && !tagged && <Row label="Tags" value="None picked" tone="var(--text-faint)" />}
        <Row label="Honest re-grade" value={trade.regrade ? `${V2_LETTER_OF(trade.grade_letter) ?? '—'} → ${trade.regrade}` : null} />
        {fill.optional.length > 0 && <p className="pt-1 text-[10.5px]" style={faint} data-v2-optional>Not set: {fill.optional.join(', ')}.</p>}
      </Section>
      {extra}
      </div>
      {split && decided}
    </div>
  );
}

/**
 * When it happened, with Change: a date is never locked. A backtest's date is
 * the replayed day; one on a replay day moves alone here (Fix replay dates
 * moves the whole day with its trades).
 */
function WhenRow({ trade, onChanged }: { trade: Trade; onChanged?: () => void }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(trade.date.slice(0, 16));
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setError(null);
    const r = await fetch(`/api/trades/${trade.id}/date`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ date: value }) }).catch(() => null);
    if (!r || !r.ok) { setError((await r?.json().catch(() => null))?.error ?? 'Could not change the date.'); return; }
    setEditing(false);
    onChanged?.();
    router.refresh();
  };
  if (!editing) {
    return (
      <Row label="When" value={<span data-v2-when>
        {trade.undated ? <span style={{ color: 'rgb(var(--amber))' }}>Undated</span> : tradeWhen(trade)}
        <button type="button" onClick={() => { setValue(trade.date.slice(0, 16)); setEditing(true); }} className="ml-2 text-[11px] underline underline-offset-2" style={{ color: 'rgb(var(--accent))' }} data-change-date>Change</button>
      </span>} />
    );
  }
  return (
    <div className="py-1" data-v2-when-edit>
      <div className="flex items-center justify-end gap-2">
        <input type="datetime-local" value={value} onChange={(e) => setValue(e.target.value)} aria-label="When the trade happened"
          className="rounded-[calc(10px*var(--rk))] border bg-transparent px-2 py-1 text-[12px]" style={{ borderColor: 'var(--glass-stroke)', background: 'var(--glass-fill)' }} />
        <button type="button" onClick={() => void save()} className="ui-btn ui-raw" data-variant="primary" data-size="small" style={{ background: 'rgb(var(--accent))', color: 'var(--on-accent)' }} data-save-date>Save</button>
        <button type="button" onClick={() => setEditing(false)} className="text-[11.5px]" style={dim}>Cancel</button>
      </div>
      {trade.replay_day_id && <p className="mt-1 text-right text-[10.5px]" style={faint}>Moves this trade only. To move its whole replay day: Fix replay dates (Calendar → Backtest).</p>}
      {error && <p className="mt-1 text-right text-[11px]" style={{ color: `rgb(${LOSS})` }} role="alert">{error}</p>}
    </div>
  );
}
