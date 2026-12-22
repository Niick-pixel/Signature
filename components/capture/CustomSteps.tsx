'use client';

/** A custom rubric's steps as the form draws them: used by New trade, the locked Step 1, and the editor's preview. */

import { Field } from '@/components/ui/Field';
import { Segmented } from '@/components/ui/Segmented';
import { Select } from '@/components/ui/Select';
import { answerText, type Answer, type Answers, type CustomGrade, type FactStep, type GateStep, type RubricDefinition, type RubricStep, type ScoreStep } from '@/lib/customRubric';
import { CAUTION, LETTER_TONE, LOSS, RubricRow, WIN, dim, faint } from './DecideParts';

export type OnAnswer = (id: string, v: Answer) => void;
/** What the keyboard moves through: the scores and gates, in the rubric's order. */
export const gradedSteps = (d: RubricDefinition): Array<ScoreStep | GateStep> => d.steps.filter((s): s is ScoreStep | GateStep => s.kind !== 'fact');
export const factSteps = (d: RubricDefinition): FactStep[] => d.steps.filter((s): s is FactStep => s.kind === 'fact');

const scoreNote = (s: ScoreStep): string => [s.weight > 1 ? `counts ${s.weight === 2 ? 'double' : 'triple'}` : '', s.zeroKills ? '0 is no trade' : ''].filter(Boolean).join(' · ');

function Gate({ step, value, onPick, focused, onFocus, flash, readOnly }: {
  step: GateStep; value: Answer; onPick: (v: boolean) => void; focused: boolean; onFocus: () => void; flash: boolean; readOnly: boolean;
}) {
  const v = typeof value === 'boolean' ? (value ? 'pass' : 'fail') : null;
  const required = v == null && !readOnly;
  return (
    <div data-row={step.id} data-kind="gate" data-focused={focused || undefined} data-score={v ?? ''} title={step.help || undefined}
      className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-[calc(16px*var(--rk))] border px-3 py-2 xl:col-span-2 ${flash ? 'need-flash' : ''}`}
      style={{
        borderColor: v === 'fail' ? 'rgb(var(--outcome-loss) / 0.55)' : focused ? 'rgb(var(--accent) / 0.6)' : 'var(--glass-stroke)',
        background: v === 'fail' ? 'rgb(var(--outcome-loss) / 0.05)' : 'var(--glass-fill)', boxShadow: focused ? '0 0 0 1px rgb(var(--accent) / 0.25)' : undefined,
      }}>
      <button type="button" onClick={onFocus} disabled={readOnly} className="flex min-w-0 items-center gap-1.5 text-left text-[11px] font-semibold uppercase tracking-[0.08em]" style={{ color: required || focused ? 'rgb(var(--accent))' : 'var(--text-faint)' }}>
        {required && <span aria-hidden className="size-1.5 shrink-0 rounded-full" style={{ background: 'rgb(var(--accent))' }} />}
        <span className="min-w-0">Gate · {step.label || 'Untitled'}</span>
        {required && <span className="font-medium normal-case tracking-normal opacity-75">· required</span>}
      </button>
      <div className={`min-w-[min(22rem,100%)] max-w-full rounded-[calc(14px*var(--rk))] ${required ? 'need-glow' : ''}`}>
        <Segmented value={v} onChange={(x) => { if (!readOnly) onPick(x === 'pass'); }} options={['pass', 'fail'] as const}
          labelFor={(x) => (x === 'pass' ? step.pass || 'Pass' : step.fail || 'Fail')} accentFor={(x) => (x === 'pass' ? WIN : LOSS)}
          titleFor={(x) => (x === 'pass' ? 'Pass' : 'Fail: no trade, whatever the rest says')} />
      </div>
    </div>
  );
}

export function GradedSteps({ definition, answers, onAnswer, focus = -1, onFocus, late, flash = false, readOnly = false }: {
  definition: RubricDefinition; answers: Answers; onAnswer: OnAnswer;
  /** Index into gradedSteps; −1: no keyboard focus. */
  focus?: number; onFocus?: (i: number) => void; late?: (id: string) => boolean; flash?: boolean; readOnly?: boolean;
}) {
  return (
    <div className="grid gap-3 xl:grid-cols-2" data-rubric="custom">
      {gradedSteps(definition).map((s, i) => (s.kind === 'gate' ? (
        <Gate key={s.id} step={s} value={answers[s.id] ?? null} focused={focus === i} flash={flash && answers[s.id] == null} readOnly={readOnly}
          onFocus={() => onFocus?.(i)} onPick={(v) => onAnswer(s.id, v)} />
      ) : (
        <div key={s.id} title={s.help || undefined} className="grid">
          <RubricRow row={{ key: s.id, label: s.label || 'Untitled', defs: s.defs }} value={(answers[s.id] ?? null) as 0 | 1 | 2 | null} focused={focus === i}
            note={scoreNote(s)} late={late?.(s.id) ?? false} flash={flash && answers[s.id] == null} readOnly={readOnly}
            onFocus={() => onFocus?.(i)} onPick={(v) => onAnswer(s.id, v)} />
        </div>
      )))}
    </div>
  );
}

export function FactFields({ definition, answers, onAnswer, flash = false, readOnly = false }: { definition: RubricDefinition; answers: Answers; onAnswer: OnAnswer; flash?: boolean; readOnly?: boolean }) {
  return (
    <>
      {factSteps(definition).map((s) => {
        const need = s.required && answers[s.id] == null && !readOnly;
        const options = s.options.map((o) => o.label).filter(Boolean);
        const cap = (o: string) => s.options.find((x) => x.label === o)?.cap ?? null;
        return (
          <div key={s.id} data-fact={s.id}>
            <Field quiet label={s.label || 'Untitled'} hint={s.help || undefined} required={need} group className={flash && need ? 'need-flash' : ''}>
              <Segmented value={(answers[s.id] ?? null) as string | null} onChange={(v) => { if (!readOnly) onAnswer(s.id, v); }} options={options}
                titleFor={(o) => (cap(o) ? `Caps the grade at ${cap(o)}` : o)} accentFor={(o) => (cap(o) ? CAUTION : 'var(--accent)')} />
            </Field>
          </div>
        );
      })}
    </>
  );
}

export function CustomGradeChip({ grade, untouched = false }: { grade: CustomGrade; untouched?: boolean }) {
  const tone = LETTER_TONE[grade.letter];
  return (
    <div className="min-w-[9.5rem] max-w-[17rem] rounded-[calc(16px*var(--rk))] border px-3 py-2" data-grade={grade.letter}
      style={{ borderColor: `color-mix(in srgb, ${tone} 45%, transparent)`, background: `color-mix(in srgb, ${tone} 9%, transparent)` }}>
      <div className="flex items-baseline gap-2">
        <span className="text-[24px] font-semibold leading-none" style={{ color: tone }}>{grade.letter}</span>
        <span className="text-[12px] tabular-nums" style={faint}>{grade.total}/{grade.max}{grade.missing.length ? ` · ${grade.missing.length} to answer` : ''}</span>
      </div>
      <p className="mt-0.5 text-[10.5px] leading-snug" style={dim} data-grade-reason>
        {untouched ? 'Answer the steps.' : grade.stops.length || grade.caps.length ? grade.reason : grade.missing.length ? 'Partial. Finish the steps.' : grade.reason}
      </p>
    </div>
  );
}

/** The answers, one line each: for a small summary. */
export function AnswerLines({ steps, answers }: { steps: readonly RubricStep[]; answers: Answers }) {
  return (
    <ul className="space-y-1" data-answer-lines>
      {steps.map((s) => {
        const a = answers[s.id];
        const tone = s.kind === 'score' && a != null ? [LETTER_TONE['No trade'], LETTER_TONE.B, LETTER_TONE.A][a as number]
          : s.kind === 'gate' && a != null ? (a ? LETTER_TONE.A : LETTER_TONE['No trade']) : 'var(--text-dim)';
        return (
          <li key={s.id} className="flex items-baseline justify-between gap-3 text-[11.5px]" title={answerText(s, a)}>
            <span className="shrink-0" style={faint}>{s.label}</span>
            <span className="min-w-0 truncate text-right" style={{ color: tone }}>{answerText(s, a)}</span>
          </li>
        );
      })}
    </ul>
  );
}

const SIGNATURE = 'signature';
/** Which rubric this trade is graded on. Only drawn once you have one of your own. */
export function RubricSwitch({ rubrics, value, onPick }: { rubrics: ReadonlyArray<{ id: string; name: string }>; value: string | null; onPick: (id: string | null) => void }) {
  if (!rubrics.length) return null;
  return (
    <div className="flex items-center gap-1.5" data-rubric-switch={value ?? SIGNATURE}>
      <span className="text-[11px]" style={faint}>Rubric</span>
      <Select compact value={value ?? SIGNATURE} options={[SIGNATURE, ...rubrics.map((r) => r.id)]}
        labelFor={(id) => (id === SIGNATURE ? 'Signature Grade' : rubrics.find((r) => r.id === id)?.name ?? id)}
        onChange={(id) => { const next = id === SIGNATURE ? null : id; if (next !== value) onPick(next); }} />
    </div>
  );
}
