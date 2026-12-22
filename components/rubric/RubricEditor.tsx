'use client';

/**
 * The rubric editor: the steps on the left, the one picked in the middle, and on the right the rubric as New
 * trade will draw it, to try. Nothing is saved until Save; leaving with changes asks, in the footer.
 */

import { useCallback, useMemo, useState } from 'react';
import { Overlay } from '@/components/ui/Overlay';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Field';
import { Labeled } from '@/components/ui/Help';
import { Segmented } from '@/components/ui/Segmented';
import { TogglePill } from '@/components/ui/TogglePill';
import { CustomGradeChip, FactFields, GradedSteps } from '@/components/capture/CustomSteps';
import {
  CUSTOM_PLANNED_RS, DEFAULT_BANDS, MAX_OPTIONS, MAX_STEPS, MIN_R_CHOICES, gradeCustom, maxPoints, newStepId, rubricProblems,
  type Answers, type Cap, type CustomRubric, type FactStep, type GateStep, type RubricDefinition, type RubricStep, type ScoreStep, type StepKind,
} from '@/lib/customRubric';

export interface EditorTarget { id: string | null; name: string; description: string; definition: RubricDefinition; trades?: number }

const faint = { color: 'var(--text-faint)' } as const;
const caps = 'text-[10.5px] font-semibold uppercase tracking-[0.08em]';
const tight = '!px-3.5 !py-1.5 !text-[12px]';
const KIND: Record<StepKind, { name: string; about: string }> = {
  score: { name: 'Score', about: 'Scored 2, 1 or 0, in your words. Points make the grade.' },
  gate: { name: 'Gate', about: 'Pass or fail. A fail is no trade, whatever the rest says.' },
  fact: { name: 'Question', about: 'Pick one option. Recorded, never scored; an option can cap the grade.' },
};
const blank = (kind: StepKind): RubricStep => {
  const base = { id: newStepId(), label: '', help: '' };
  if (kind === 'score') return { ...base, kind, defs: ['', '', ''], weight: 1, zeroKills: false };
  if (kind === 'gate') return { ...base, kind, pass: 'Yes', fail: 'No' };
  return { ...base, kind, required: true, options: [{ label: '', cap: null }, { label: '', cap: null }] };
};

export function RubricEditor({ target, onClose, onSaved }: { target: EditorTarget | null; onClose: () => void; onSaved: (r: CustomRubric) => void }) {
  // Mounted per opening, so a draft never leaks into the next one; the last target stays while the window closes.
  const [shown, setShown] = useState<{ n: number; target: EditorTarget } | null>(null);
  if (target && shown?.target !== target) setShown({ n: (shown?.n ?? 0) + 1, target });
  const [leaving, setLeaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const leave = useCallback(() => { setLeaving(false); setDirty(false); onClose(); }, [onClose]);
  const ask = useCallback(() => { if (dirty) setLeaving(true); else leave(); }, [dirty, leave]);
  return (
    <Overlay open={target != null} onClose={ask} className="flex h-[min(54rem,calc(100dvh-2rem))] w-[min(84rem,calc(100vw-2rem))] flex-col rounded-[calc(26px*var(--rk))] p-5">
      {shown && <Editor key={shown.n} target={shown.target} onDirty={setDirty} leaving={leaving} onStay={() => setLeaving(false)} onAsk={ask} onLeave={leave}
        onSaved={(r) => { setLeaving(false); setDirty(false); onSaved(r); }} />}
    </Overlay>
  );
}

function Editor({ target, onDirty, leaving, onStay, onAsk, onLeave, onSaved }: {
  target: EditorTarget; onDirty: (v: boolean) => void; leaving: boolean; onStay: () => void; onAsk: () => void; onLeave: () => void; onSaved: (r: CustomRubric) => void;
}) {
  const [name, setName] = useState(target.name);
  const [description, setDescription] = useState(target.description);
  const [def, setDef] = useState<RubricDefinition>(() => structuredClone(target.definition));
  const [at, setAt] = useState<string>(target.definition.steps[0]?.id ?? 'grading');
  const [tryAnswers, setTry] = useState<Answers>({});
  const [tryR, setTryR] = useState<string | null>(null);
  const [showProblems, setShowProblems] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const touch = () => { onDirty(true); setError(null); };
  const change = (f: (d: RubricDefinition) => RubricDefinition) => { setDef(f); touch(); };
  const patch = (id: string, p: Partial<ScoreStep> | Partial<GateStep> | Partial<FactStep>) => {
    change((d) => ({ ...d, steps: d.steps.map((s) => (s.id === id ? { ...s, ...p } as RubricStep : s)) }));
    // An answer tried on the old options would point at nothing.
    if ('options' in p) setTry((a) => ({ ...a, [id]: null }));
  };
  const add = (kind: StepKind) => { const s = blank(kind); change((d) => ({ ...d, steps: [...d.steps, s] })); setAt(s.id); };
  const move = (id: string, by: number) => change((d) => {
    const i = d.steps.findIndex((s) => s.id === id); const j = i + by;
    if (i < 0 || j < 0 || j >= d.steps.length) return d;
    const steps = [...d.steps]; [steps[i], steps[j]] = [steps[j], steps[i]];
    return { ...d, steps };
  });
  const remove = (id: string) => {
    const i = def.steps.findIndex((s) => s.id === id);
    const rest = def.steps.filter((s) => s.id !== id);
    change((d) => ({ ...d, steps: d.steps.filter((s) => s.id !== id) }));
    setAt(rest[Math.min(i, rest.length - 1)]?.id ?? 'grading');
  };

  const problems = useMemo(() => rubricProblems(name, def), [name, def]);
  const problemOf = (id: string) => (showProblems ? problems.find((p) => p.step === id)?.text ?? null : null);
  const step = def.steps.find((s) => s.id === at) ?? null;
  const index = step ? def.steps.indexOf(step) : -1;
  const grade = gradeCustom(def, tryAnswers, tryR);

  const save = async () => {
    if (problems.length) { setShowProblems(true); const p = problems.find((x) => x.step); if (p?.step) setAt(p.step); else if (problems[0].text.startsWith('The letters')) setAt('grading'); return; }
    setSaving(true); setError(null);
    const r = await fetch(target.id ? `/api/rubrics/${target.id}` : '/api/rubrics', {
      method: target.id ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, description, definition: def }),
    }).catch(() => null);
    if (!r?.ok) { setSaving(false); setError((await r?.json().catch(() => null))?.error ?? 'Not saved. Try again.'); return; }
    onSaved(await r.json() as CustomRubric);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-rubric-editor data-over-settings>
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-[14rem] flex-1"><Input value={name} maxLength={60} onChange={(e) => { setName(e.target.value); touch(); }} placeholder="Name the rubric: VWAP pullback…" aria-label="Rubric name" data-rubric-name /></div>
        <div className="min-w-[14rem] flex-[2]"><Input value={description} maxLength={300} onChange={(e) => { setDescription(e.target.value); touch(); }} placeholder="What it is for, in one line (optional)" aria-label="Description" /></div>
        <Button onClick={onAsk} aria-label="Close" className={tight}>✕</Button>
      </div>

      <div className="mt-4 grid min-h-0 flex-1 gap-4 overflow-y-auto lg:grid-cols-[16rem_minmax(0,1fr)_minmax(0,1.15fr)] lg:overflow-visible">
        {/* The steps, in the order New trade asks them. */}
        <nav className="space-y-1 rounded-[calc(18px*var(--rk))] border p-2.5 lg:min-h-0 lg:overflow-y-auto" style={{ borderColor: 'var(--glass-stroke)' }} aria-label="Steps">
          <div className={`${caps} px-2 pb-1`} style={faint}>Steps · {maxPoints(def)} points</div>
          {def.steps.map((s, i) => {
            const on = s.id === at; const bad = problemOf(s.id);
            return (
              <div key={s.id} className="group relative">
                <button type="button" onClick={() => setAt(s.id)} aria-current={on ? 'step' : undefined} data-editor-step={i + 1}
                  className="flex w-full items-start gap-2.5 rounded-[calc(12px*var(--rk))] px-2 py-2 pr-14 text-left transition-colors" style={on ? { background: 'rgb(var(--accent) / 0.1)' } : undefined}>
                  <span className="mt-px grid size-5 shrink-0 place-items-center rounded-full text-[10.5px] font-semibold tabular-nums"
                    style={on ? { background: 'rgb(var(--accent))', color: 'var(--on-accent)' } : { background: 'var(--glass-fill-strong)', color: 'var(--text-dim)' }}>{i + 1}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12.5px] font-medium" style={{ color: s.label ? 'var(--text)' : 'var(--text-faint)' }}>{s.label || 'Untitled'}</span>
                    <span className="block truncate text-[10.5px]" style={{ color: bad ? 'rgb(var(--grade-f))' : 'var(--text-faint)' }}>
                      {bad ? 'Not finished' : KIND[s.kind].name}{!bad && s.kind === 'score' && s.weight > 1 ? ` ×${s.weight}` : ''}{!bad && s.kind === 'score' && s.zeroKills ? ' · 0 is no trade' : ''}
                    </span>
                  </span>
                </button>
                <span className="absolute right-1.5 top-2 flex gap-0.5 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
                  <button type="button" aria-label={`Move step ${i + 1} up`} disabled={i === 0} onClick={() => move(s.id, -1)} className="grid size-6 place-items-center rounded-full text-[11px] disabled:opacity-30" style={{ background: 'var(--glass-fill-strong)' }}>↑</button>
                  <button type="button" aria-label={`Move step ${i + 1} down`} disabled={i === def.steps.length - 1} onClick={() => move(s.id, 1)} className="grid size-6 place-items-center rounded-full text-[11px] disabled:opacity-30" style={{ background: 'var(--glass-fill-strong)' }}>↓</button>
                </span>
              </div>
            );
          })}
          {def.steps.length < MAX_STEPS ? (
            <div className="flex gap-1.5 px-1 pt-2">
              {(['score', 'gate', 'fact'] as const).map((k) => (
                <button key={k} type="button" onClick={() => add(k)} title={KIND[k].about} data-add-step={k}
                  className="flex-1 rounded-[calc(12px*var(--rk))] border border-dashed px-1 py-1.5 text-[11.5px] font-medium" style={{ borderColor: 'rgb(var(--accent) / 0.45)', color: 'rgb(var(--accent))' }}>+ {KIND[k].name}</button>
              ))}
            </div>
          ) : <p className="px-2 pt-2 text-[11px]" style={faint}>{MAX_STEPS} steps is the most. A decision has a clock.</p>}
          <button type="button" onClick={() => setAt('grading')} aria-current={at === 'grading' ? 'step' : undefined} data-editor-grading
            className="mt-2 block w-full rounded-[calc(12px*var(--rk))] px-3 py-2 text-left" style={at === 'grading' ? { background: 'rgb(var(--accent) / 0.1)' } : undefined}>
            <span className="block text-[12.5px] font-medium">Letters and planned R</span>
            <span className="block text-[10.5px]" style={faint}>A+ {def.bands.aplus}% · A {def.bands.a}% · B {def.bands.b}%{def.minR ? ` · ${def.minR}R or more` : ''}</span>
          </button>
        </nav>

        {/* The one picked. */}
        <section className="rounded-[calc(18px*var(--rk))] border p-4 lg:min-h-0 lg:overflow-y-auto" style={{ borderColor: 'var(--glass-stroke)' }} data-editor-detail={at}>
          {step ? (
            <div className="space-y-4" key={step.id}>
              <div className="flex items-start justify-between gap-3">
                <div><div className="text-[14px] font-semibold">{KIND[step.kind].name}</div><p className="text-[11.5px] leading-snug" style={faint}>{KIND[step.kind].about}</p></div>
                <Button variant="danger" onClick={() => remove(step.id)} disabled={def.steps.length === 1} className={tight} data-remove-step>Remove</Button>
              </div>
              <Labeled label="Name"><Input value={step.label} maxLength={40} onChange={(e) => patch(step.id, { label: e.target.value })} placeholder={step.kind === 'gate' ? 'Right side of VWAP' : step.kind === 'fact' ? 'Which touch' : 'Pullback'} aria-label="Step name" data-step-name /></Labeled>
              {step.kind === 'score' && <>
                {([2, 1, 0] as const).map((n) => (
                  <Labeled key={n} label={n === 2 ? '2 means' : n === 1 ? '1 means' : '0 means'}>
                    <Input value={step.defs[n]} maxLength={160} onChange={(e) => patch(step.id, { defs: step.defs.map((x, i) => (i === n ? e.target.value : x)) as [string, string, string] })}
                      placeholder={n === 2 ? 'What it looks like at its best' : n === 1 ? 'Good enough, not clean' : 'Not there'} aria-label={`What ${n} means`} data-step-def={n} />
                  </Labeled>
                ))}
                <Labeled label="Counts — a step that counts double gives 4 points at its best instead of 2.">
                  <Segmented value={String(step.weight)} onChange={(v) => patch(step.id, { weight: Number(v) as 1 | 2 | 3 })} options={['1', '2', '3']} labelFor={(v) => ({ 1: 'Once', 2: 'Double', 3: 'Triple' })[v] ?? v} />
                </Labeled>
                <TogglePill checked={step.zeroKills} onChange={(zeroKills) => patch(step.id, { zeroKills })} label="A 0 here is no trade" hint="Whatever the other steps say" accent="var(--accent)" />
              </>}
              {step.kind === 'gate' && <>
                <Labeled label="Pass is called"><Input value={step.pass} maxLength={60} onChange={(e) => patch(step.id, { pass: e.target.value })} placeholder="Price on my side" aria-label="Pass" data-gate-pass /></Labeled>
                <Labeled label="Fail is called"><Input value={step.fail} maxLength={60} onChange={(e) => patch(step.id, { fail: e.target.value })} placeholder="Price on the other side" aria-label="Fail" data-gate-fail /></Labeled>
              </>}
              {step.kind === 'fact' && <>
                <Labeled label="Options — a cap is the best letter the trade can get when that option is picked.">
                  <div className="space-y-2">
                    {step.options.map((o, i) => (
                      <div key={i} className="flex flex-wrap items-center gap-2" data-option-row={i}>
                        <div className="min-w-[9rem] flex-1"><Input value={o.label} maxLength={40} onChange={(e) => patch(step.id, { options: step.options.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })} placeholder={`Option ${i + 1}`} aria-label={`Option ${i + 1}`} /></div>
                        <Segmented compact value={o.cap ?? 'none'} onChange={(v) => patch(step.id, { options: step.options.map((x, j) => (j === i ? { ...x, cap: v === 'none' ? null : v as Cap } : x)) })}
                          options={['none', 'A', 'B'] as const} labelFor={(v) => (v === 'none' ? 'No cap' : `Max ${v}`)} />
                        <button type="button" aria-label={`Remove option ${i + 1}`} disabled={step.options.length <= 2} onClick={() => patch(step.id, { options: step.options.filter((_, j) => j !== i) })} className="px-1 disabled:opacity-30" style={faint}>✕</button>
                      </div>
                    ))}
                    {step.options.length < MAX_OPTIONS && <Button className={tight} onClick={() => patch(step.id, { options: [...step.options, { label: '', cap: null }] })}>+ Option</Button>}
                  </div>
                </Labeled>
                <TogglePill checked={step.required} onChange={(required) => patch(step.id, { required })} label="Must be answered" hint="Off: the trade can be decided without it" accent="var(--accent)" />
              </>}
              <Labeled label="A reminder (optional) — shown when you hover the step in New trade."><Input value={step.help} maxLength={200} onChange={(e) => patch(step.id, { help: e.target.value })} placeholder="What to look at" aria-label="Reminder" /></Labeled>
              {problemOf(step.id) && <p className="text-[12px]" style={{ color: 'rgb(var(--grade-f))' }} role="alert">{problemOf(step.id)}</p>}
              <div className="flex justify-between gap-2 pt-1">
                <Button className={tight} disabled={index === 0} onClick={() => setAt(def.steps[index - 1].id)}>← Previous</Button>
                <Button className={tight} onClick={() => setAt(def.steps[index + 1]?.id ?? 'grading')}>Next →</Button>
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              <div><div className="text-[14px] font-semibold">Letters and planned R</div><p className="text-[11.5px] leading-snug" style={faint}>The share of the {maxPoints(def)} points each letter needs. Under B is no trade.</p></div>
              {([['aplus', 'A+'], ['a', 'A'], ['b', 'B']] as const).map(([k, l]) => (
                <label key={k} className="flex items-center gap-3 text-[12.5px]">
                  <span className="w-7 font-semibold">{l}</span>
                  <input type="range" min={5} max={100} step={5} value={def.bands[k]} onChange={(e) => { const v = Number(e.target.value); change((d) => ({ ...d, bands: { ...d.bands, [k]: v } })); }}
                    aria-label={`${l} from`} className="min-w-0 flex-1" style={{ accentColor: 'rgb(var(--accent))' }} data-band={k} />
                  <span className="w-[8.5rem] text-right tabular-nums" style={faint}>{def.bands[k]}% · {Math.ceil((def.bands[k] * maxPoints(def)) / 100)} of {maxPoints(def)}</span>
                </label>
              ))}
              <Button className={tight} onClick={() => change((d) => ({ ...d, bands: { ...DEFAULT_BANDS } }))}>Back to {DEFAULT_BANDS.aplus} / {DEFAULT_BANDS.a} / {DEFAULT_BANDS.b}</Button>
              <Labeled label="Lowest planned R — under it is no trade, and planned R must be answered. Off: planned R is only recorded.">
                <Segmented value={def.minR == null ? 'off' : String(def.minR)} onChange={(v) => change((d) => ({ ...d, minR: v === 'off' ? null : Number(v) }))}
                  options={['off', ...new Set([...MIN_R_CHOICES, ...(def.minR ? [def.minR] : [])].sort((a, b) => a - b).map(String))]} labelFor={(v) => (v === 'off' ? 'Off' : `${v}R`)} />
              </Labeled>
            </div>
          )}
        </section>

        {/* As New trade draws it, to try. Nothing here is saved. */}
        <section className="space-y-3 rounded-[calc(18px*var(--rk))] border p-4 lg:min-h-0 lg:overflow-y-auto [&_[data-rubric]]:xl:!grid-cols-1 [&_[data-kind=gate]]:xl:!col-span-1" style={{ borderColor: 'var(--glass-stroke)', background: 'var(--glass-fill)' }} data-editor-preview>
          <div className="flex items-start justify-between gap-3">
            <div><div className={caps} style={faint}>Try it</div><p className="mt-0.5 text-[11.5px]" style={faint}>As New trade will ask. Nothing here is saved.</p>
              {Object.values(tryAnswers).some((x) => x != null) && <button type="button" onClick={() => { setTry({}); setTryR(null); }} className="mt-1 text-[11.5px] underline underline-offset-2" style={{ color: 'rgb(var(--accent))' }}>Clear</button>}</div>
            <CustomGradeChip grade={grade} untouched={!Object.values(tryAnswers).some((x) => x != null)} />
          </div>
          <GradedSteps definition={def} answers={tryAnswers} onAnswer={(id, v) => setTry((a) => ({ ...a, [id]: v }))} />
          <FactFields definition={def} answers={tryAnswers} onAnswer={(id, v) => setTry((a) => ({ ...a, [id]: v }))} />
          {def.minR != null && <Labeled label="Planned R"><Segmented value={tryR} onChange={setTryR} options={CUSTOM_PLANNED_RS} labelFor={(v) => `${v}R`} /></Labeled>}
        </section>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3" data-editor-footer={leaving ? 'leaving' : ''}>
        {leaving ? <>
          <p className="text-[12.5px] font-medium">Leave without saving?</p>
          <div className="flex gap-2"><Button variant="danger" className={tight} onClick={onLeave} data-editor-discard>Discard changes</Button><Button variant="primary" className={tight} onClick={onStay}>Keep editing</Button></div>
        </> : <>
          <p className="min-w-0 flex-1 text-[11.5px] leading-snug" style={error || (showProblems && problems.length) ? { color: 'rgb(var(--grade-f))' } : faint} role={error ? 'alert' : undefined} data-editor-status>
            {error ?? (showProblems && problems.length ? problems[0].text : target.trades ? `${target.trades} trade${target.trades === 1 ? ' was' : 's were'} graded on this. They keep their grades; changed steps become a new revision.` : 'You can change it any time. A trade keeps the rubric it was graded on.')}
          </p>
          <div className="flex gap-2"><Button className={tight} onClick={onAsk}>Cancel</Button><Button variant="primary" className={tight} onClick={() => void save()} disabled={saving} data-rubric-save>{saving ? 'Saving…' : 'Save rubric'}</Button></div>
        </>}
      </div>
    </div>
  );
}
