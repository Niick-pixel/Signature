'use client';

/** "Its rubric" on a strategy's page: make one or pick one, try it here, and log trades graded on it. */

import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import { CustomGradeChip, FactFields, GradedSteps } from '@/components/capture/CustomSteps';
import type { EditorTarget } from '@/components/rubric/RubricEditor';
import { DEFAULT_BANDS, gradeCustom, maxPoints, newStepId, type Answers } from '@/lib/customRubric';
import { ALL_STARTERS } from '@/lib/rubricStarters';
import { SIGNATURE } from '@/lib/strategy';
import type { StrategyPage } from '@/db/strategies';

const faint = { color: 'var(--text-faint)' } as const;
const dim = { color: 'var(--text-dim)' } as const;
const small = '!px-3 !py-1 !text-[11.5px]';
const box = { borderColor: 'var(--glass-stroke)', background: 'var(--glass-fill)' } as const;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

export function StrategyRubricPart({ page, edit, name, fromSteps, stepCount, onDraft, onPick, onLog }: {
  page: StrategyPage; edit: boolean; name: string; fromSteps: () => EditorTarget; stepCount: number;
  onDraft: (t: EditorTarget) => void; onPick: (id: string | null) => void; onLog: (backtest: boolean) => void;
}) {
  const [trying, setTrying] = useState(false);
  const [answers, setAnswers] = useState<Answers>({});
  const r = page.rubric;
  const own = r && r.id !== SIGNATURE && r.definition ? r.definition : null;

  if (!r) {
    const ways: Array<{ id: string; title: string; about: string; control: React.ReactNode }> = [
      { id: 'steps', title: 'From the steps on this page', about: stepCount ? 'Each step becomes a question. You write what 2, 1 and 0 mean.' : 'Write the steps first, and they become its questions.',
        control: <Button variant="primary" className={small} disabled={!stepCount} onClick={() => onDraft(fromSteps())} data-make-rubric>Make it</Button> },
      { id: 'blank', title: 'From scratch', about: 'Scores, gates and questions, one by one.',
        control: <Button className={small} data-blank-rubric onClick={() => onDraft({ id: null, name: name.slice(0, 60), description: '', definition: { steps: [{ id: newStepId(), kind: 'score', label: '', help: '', defs: ['', '', ''], weight: 1, zeroKills: false }], bands: { ...DEFAULT_BANDS }, minR: null } })}>Start</Button> },
      { id: 'outline', title: 'From an outline', about: 'A common setup, to rewrite in your words.',
        control: <Select compact value={null} placeholder="Pick an outline" options={ALL_STARTERS.map((s) => s.id)} labelFor={(v) => ALL_STARTERS.find((s) => s.id === v)?.name ?? v}
          onChange={(v) => { const s = ALL_STARTERS.find((x) => x.id === v); if (s) onDraft({ id: null, name: name.slice(0, 60) || s.name, description: '', definition: structuredClone(s.definition) }); }} /> },
      { id: 'have', title: 'One you already have', about: 'Trades already graded on it join this page.',
        control: page.rubrics.length ? <Select compact value={null} placeholder="Pick a rubric" options={page.rubrics.map((x) => x.id)} labelFor={(v) => page.rubrics.find((x) => x.id === v)?.name ?? v} onChange={onPick} /> : <span className="text-[11.5px]" style={faint}>None free</span> },
    ];
    return (
      <div className="grid gap-3 sm:grid-cols-2" data-strategy-rubric="">
        {ways.map((w) => (
          <div key={w.id} className="flex flex-col rounded-[calc(16px*var(--rk))] border px-4 py-3.5" style={box} data-rubric-way={w.id}>
            <div className="text-[13px] font-semibold">{w.title}</div>
            <p className="mb-3 mt-0.5 text-[11.5px] leading-snug" style={faint}>{w.about}</p>
            <div className="mt-auto">{w.control}</div>
          </div>
        ))}
      </div>
    );
  }

  const grade = own ? gradeCustom(own, answers, null) : null;
  return (
    <div className="space-y-4" data-strategy-rubric={r.id}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-[calc(16px*var(--rk))] border px-4 py-3.5" style={box}>
        <div className="min-w-0 flex-1 basis-[14rem]">
          <div className="text-[14px] font-semibold">{r.name}</div>
          <p className="text-[11.5px] leading-snug" style={faint}>
            {own ? [plural(own.steps.length, 'step'), `${maxPoints(own)} points`, r.trades ? plural(r.trades, 'trade') : 'no trades yet', (r.revision ?? 1) > 1 ? `revision ${r.revision}` : ''].filter(Boolean).join(' · ') : 'Built in, for the iFVG model.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {r.archived ? <span className="text-[11.5px]" style={dim}>Archived. Bring it back in Settings → Rubric to log with it.</span> : <>
            <Button variant="primary" className={small} onClick={() => onLog(true)} title="New trade opens on this rubric, on the backtest account" data-log-backtest>Log a backtest</Button>
            <Button className={small} onClick={() => onLog(false)} title="New trade opens on this rubric, on your last account" data-log-trade>Log a trade</Button>
          </>}
          {own && <Button className={small} aria-expanded={trying} onClick={() => { setTrying((v) => !v); setAnswers({}); }} data-try-rubric>{trying ? 'Close' : 'Try it here'}</Button>}
        </div>
      </div>
      {edit && (
        <div className="flex flex-wrap items-center gap-2">
          {own && <Button className={small} onClick={() => onDraft({ id: r.id, name: r.name, description: r.description, definition: own, trades: r.trades })} data-edit-rubric>Edit rubric</Button>}
          <Select compact value={r.id} options={['none', ...page.rubrics.map((x) => x.id)]} labelFor={(v) => (v === 'none' ? 'No rubric' : page.rubrics.find((x) => x.id === v)?.name ?? r.name)} onChange={(v) => onPick(v === 'none' ? null : v)} />
          <span className="text-[11.5px]" style={faint}>Taking it off keeps the rubric and its trades in the journal.</span>
        </div>
      )}
      {trying && own && grade && (
        <div className="space-y-3 rounded-[calc(18px*var(--rk))] border p-4" style={{ borderColor: 'rgb(var(--accent) / 0.35)' }} data-rubric-try>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <p className="max-w-[26rem] text-[12px] leading-snug" style={faint}>Read a chart and answer, to see the grade it would get. Nothing here is saved.</p>
            <CustomGradeChip grade={grade} untouched={!Object.values(answers).some((v) => v != null)} />
          </div>
          <GradedSteps definition={own} answers={answers} onAnswer={(id, v) => setAnswers((a) => ({ ...a, [id]: v }))} />
          <FactFields definition={own} answers={answers} onAnswer={(id, v) => setAnswers((a) => ({ ...a, [id]: v }))} />
        </div>
      )}
    </div>
  );
}
