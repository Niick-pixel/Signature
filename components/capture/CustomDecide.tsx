'use client';

/**
 * Step 1 on a rubric of your own (lib/customRubric): the same decision against the same clock as
 * Signature Grade's DecideStep (DecisionFlow), asking your steps instead of its four rows. The replay-day
 * plan, the scenario and the leg belong to that model and are not asked here.
 */

import { AlsoOn, alsoOnPayload } from '@/components/accounts/AlsoOn';
import type { AccountOption } from '@/lib/tradeCopies';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import { usePreferences } from '@/components/shell/PreferencesProvider';
import { Segmented } from '@/components/ui/Segmented';
import { Field } from '@/components/ui/Field';
import { Button } from '@/components/ui/Button';
import { TRADE_SAVED } from '@/components/review/SavedNotice';
import { useReplay } from '@/components/replay/ReplayPlan';
import { replayTradeDate } from '@/lib/replay';
import { closeCapture } from '@/lib/nav';
import { clearCarry, readCarry } from '@/lib/backtestSession';
import type { FromExecution } from '@/lib/fromExecution';
import { press, spring } from '@/lib/motion';
import { BACKTEST, BACKTEST_REASON, INSTRUMENTS, SHOT_SLOTS, type Account } from '@/lib/domain';
import { playChime } from '@/lib/chime';
import type { Trade } from '@/lib/types';
import { DECISION_LABEL, OVERRIDE_PROMPT, V2_LETTER_OF, clock, step1EditedAfterOutcome, type Decision } from '@/lib/decision';
import { CUSTOM_PLANNED_RS, answerText, gradeCustom, plannedR, storedCustom, type Answer, type Answers, type CustomRubric } from '@/lib/customRubric';
import { CAPTURE_OUTSIDE } from './CaptureSheet';
import { ShotSlots, type SlotFiles } from './ShotSlots';
import { TradeNotes } from './TradeNotes';
import { CustomGradeChip, FactFields, GradedSteps, gradedSteps } from './CustomSteps';
import { executionAccount,
  ACCOUNTS, CAUTION, CONFIDENCES, CloseButton, CloseDialog, DecideButton, FreshButton, HeaderStrip, Key, LAST_ACCOUNT_KEY, LAST_INSTRUMENT_KEY, LOSS,
  SetupContext, Timer, TradeCharts, WIN, confidenceTone, dim, directionTone, faint, localNow, noop, read, write, type Keep,
} from './DecideParts';

export function CustomDecideStep({ rubric, onSaved, onFresh, keep, switcher, imported }: {
  imported: FromExecution | null;
  rubric: CustomRubric; onSaved: (t: Trade) => void; onFresh: (keep: Keep) => void; keep: Keep | null;
  /** The rubric picker; picking calls back, and the step asks first when something is answered. */
  switcher: (go: (then: () => void) => void, keep: Keep) => React.ReactNode;
}) {
  const { prefs } = usePreferences();
  const def = rubric.definition;
  const graded = gradedSteps(def);
  const [startedAt] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  const [carry] = useState(() => (typeof window === 'undefined' ? null : readCarry()));
  useEffect(() => { clearCarry(); }, []);
  // ?test=1: opened from a strategy's page to log a backtest of it.
  const testing = useSearchParams().get('test') === '1';
  const [account, setAccount] = useState<Account>(() => {
    if (imported) return executionAccount(read(LAST_ACCOUNT_KEY));
    const last = keep?.account ?? (testing ? BACKTEST : null) ?? carry?.account ?? read(LAST_ACCOUNT_KEY);
    return (ACCOUNTS as readonly string[]).includes(last ?? '') ? last as Account : BACKTEST;
  });
  const backtest = account === BACKTEST;
  const [instrument, setInstrument] = useState<string>(() => {
    const last = keep?.instrument ?? imported?.instrument ?? carry?.instrument ?? read(LAST_INSTRUMENT_KEY);
    return (INSTRUMENTS as readonly string[]).includes(last ?? '') ? last! : 'NQ';
  });
  const [session, setSession] = useState<string>(() => keep?.session ?? carry?.session ?? 'NY AM');
  const [direction, setDirection] = useState<'Long' | 'Short' | null>(imported?.direction ?? null);
  const [planned, setPlanned] = useState<string | null>(null);
  const [confidence, setConfidence] = useState<number | null>(null);
  const [answers, setAnswers] = useState<Answers>({});
  const [at, setAt] = useState<Record<string, number>>({});
  const [focus, setFocusState] = useState(0);
  // Kept in refs too: two keys pressed faster than a render must each land on the next step (DecideStep).
  const focusRef = useRef(0);
  const answersRef = useRef<Answers>({});
  const setFocus = useCallback((i: number) => { focusRef.current = i; setFocusState(i); }, []);
  /** The other accounts it is taken on: picked each time, never remembered. */
  const [alsoOn, setAlsoOn] = useState<AccountOption[]>([]);
  const [slots, setSlots] = useState<SlotFiles>({});
  const [asking, setAsking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [closing, setClosing] = useState(false);
  const [flashing, setFlashing] = useState(false);
  /** Clearing the answers waits for a yes: a fresh start, or another rubric. */
  const [clearing, setClearing] = useState<{ switching: boolean; go: () => void } | null>(null);
  const done = useRef(false);

  const { state: replay } = useReplay(backtest);
  const day = backtest ? replay?.active ?? null : null;
  const timed = prefs.timedDecision[account] ?? false;
  const limit = prefs.decisionSeconds;
  const c = clock(startedAt, now, limit);
  const expired = timed && c.expired;
  useEffect(() => { const id = window.setInterval(() => setNow(Date.now()), 100); return () => window.clearInterval(id); }, []);

  const grade = gradeCustom(def, answers, planned);
  const needR = def.minR != null;
  const nameOf = (id: string) => def.steps.find((s) => s.id === id)?.label ?? id;
  const owed = [...grade.missing.map(nameOf), ...(direction ? [] : ['direction']), ...(needR && !planned ? ['planned R'] : [])];
  const optional = [
    ...def.steps.filter((s) => s.kind === 'fact' && !s.required && answers[s.id] == null).map((s) => s.label),
    ...(!needR && !planned ? ['planned R'] : []), ...(confidence ? [] : ['confidence']),
  ];
  const ready = owed.length === 0;

  const answer = useCallback((id: string, v: Answer) => {
    const next = { ...answersRef.current, [id]: v };
    answersRef.current = next;
    setAnswers(next);
    setAt((x) => ({ ...x, [id]: Date.now() }));
    const i = graded.findIndex((s) => s.id === id);
    if (i < 0) return;
    const open = [...graded.slice(i + 1), ...graded.slice(0, i)].find((s) => next[s.id] == null);
    setFocus(open ? graded.indexOf(open) : i);
  }, [graded, setFocus]);

  async function save(choice: Decision, override = false, thenClose = false) {
    if (done.current) return;
    done.current = true;
    setSaving(true); setError(null);
    const end = Date.now();
    const reason = backtest ? BACKTEST_REASON : grade.letter === 'A+' || grade.letter === 'A' ? 'Rules-based (A+ setup)' : 'Rules-based (B setup)';
    const payload = {
      date: day ? replayTradeDate(day.replay_date, session) : imported?.date ?? localNow(), undated: false, replay_day_id: day?.id ?? null,
      instrument, direction: direction ?? 'Long', session, macro_time: false, macro_time_auto: true, reason,
      setup_type: 'Other', htf_bias: 'No bias defined', premium_discount: 'Equilibrium', target_type: 'Other',
      planned_rr: planned, confidence_at_entry: confidence,
      decision: choice, decided_at: new Date(end).toISOString(), decision_seconds: Math.round((end - startedAt) / 100) / 10, decision_limit: timed ? limit : null,
      grade_override: choice === 'take' && grade.letter === 'No trade' && override,
      rubric_id: rubric.id, rubric_rev: rubric.revision,
      rubric_record: { name: rubric.name, definition: def, answers, times: Object.fromEntries(Object.entries(at).map(([k, ms]) => [k, Math.round((ms - startedAt) / 100) / 10])) },
      account, account_label: carry?.accountLabel || null,
      status: choice === 'take' ? 'Live' : 'Settled', outcome: 'Not taken', r_multiple: null,
      explanation: '', lesson: null, mistake_tags: [], worked_tags: [], market_tags: [],
    };
    const body = new FormData();
    const first = SHOT_SLOTS.find((s) => slots[s]) ?? null;
    if (first) { body.append('screenshot', slots[first]!); body.append('screenshot_slot', first); }
    body.append('trade', JSON.stringify(payload));
    if (choice === 'take' && alsoOn.length) body.append('also_on', alsoOnPayload(alsoOn, payload));
    try {
      const res = await fetch('/api/trades', { method: 'POST', body });
      const json = await res.json().catch(() => null) as (Trade & { error?: string }) | null;
      if (!res.ok || !json) throw new Error(json?.error ?? 'Could not save the decision.');
      write(LAST_ACCOUNT_KEY, account);
      write(LAST_INSTRUMENT_KEY, instrument);
      if (thenClose) { window.dispatchEvent(new CustomEvent(TRADE_SAVED, { detail: json.id })); closeCapture(); return; }
      onSaved(json);
    } catch (e) {
      done.current = false; setSaving(false);
      setError(e instanceof Error ? e.message : 'Could not save the decision.');
    }
  }
  const complain = (text: string) => { setError(text); setFlashing(false); requestAnimationFrame(() => setFlashing(true)); };
  function decide(choice: 'take' | 'pass') {
    if (saving || done.current) return;
    if (!ready) { complain(`Still to answer: ${owed.join(', ')}.`); return; }
    if (choice === 'take' && grade.letter === 'No trade') { setAsking(true); return; }
    void save(choice);
  }
  function logMissed() {
    if (saving || done.current) return;
    if (!direction && !expired) { complain('A missed trade still has a side: pick Long or Short (L / S), then M.'); return; }
    void save('missed');
  }

  const chimed = useRef(false);
  useEffect(() => {
    if (!expired || chimed.current || done.current) return;
    chimed.current = true;
    if (prefs.decisionChime) playChime();
  }, [expired, prefs.decisionChime]);

  const touched = Object.keys(answers).length > 0 || direction != null || planned != null || confidence != null || Object.values(slots).some(Boolean);
  const requestClose = useCallback(() => { if (touched) setClosing(true); else closeCapture(); }, [touched]);
  const kept: Keep = { account, instrument, session };
  const clearThen = (switching: boolean, go: () => void) => { if (touched) setClearing({ switching, go }); else go(); };
  useEffect(() => {
    const on = () => { if (!done.current) requestClose(); };
    window.addEventListener(CAPTURE_OUTSIDE, on);
    return () => window.removeEventListener(CAPTURE_OUTSIDE, on);
  }, [requestClose]);

  // The same keys as Signature Grade's Step 1: 0 1 2 answer the step in focus (a gate: 1 pass, 0 fail) and move on.
  // Capture phase and a layout effect, for the reasons given there. Re-bound every render: it reads the latest answers.
  useLayoutEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA)$/.test(el.tagName))) return;
      if (document.documentElement.dataset.menuOpen || closing || clearing) return;
      const k = e.key.toLowerCase();
      const ours = asking ? ['enter', 't', 'escape'] : ['0', '1', '2', 'arrowdown', 'arrowup', 'l', 's', 't', 'p', 'm', 'escape'];
      if (ours.includes(k)) e.preventDefault();
      if (ours.includes(k) || e.key.length === 1) e.stopPropagation();
      if (!ours.includes(k)) return;
      if (asking) { setAsking(false); if (k !== 'escape') void save('take', true); return; }
      const step = graded[focusRef.current];
      if (k === '0' || k === '1' || k === '2') {
        if (step?.kind === 'score') answer(step.id, Number(k) as 0 | 1 | 2);
        else if (step && k !== '2') answer(step.id, k === '1');
      } else if (k === 'arrowdown') setFocus(Math.min(graded.length - 1, focusRef.current + 1));
      else if (k === 'arrowup') setFocus(Math.max(0, focusRef.current - 1));
      else if (k === 'l') setDirection('Long');
      else if (k === 's') setDirection('Short');
      else if (k === 't') decide('take');
      else if (k === 'p') decide('pass');
      else if (k === 'm') logMissed();
      else requestClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  return (
    <div data-decide-step data-custom-rubric={rubric.id} className="relative flex flex-1 flex-col">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-[20px] font-semibold">New trade <span className="text-[13px] font-medium" style={faint}>· Step 1 of 2 — Decide</span></h1>
          <p className="mt-0.5 text-[12.5px]" style={dim}>
            Answer {rubric.name}, then Take or Pass. <span className="hidden sm:inline" style={faint}>Keys: 0 1 2 (gate: 1 pass, 0 fail) · ↑ ↓ · L S · T P M</span>
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Timer timed={timed} left={c.left} elapsed={c.elapsed} limit={limit} tone={c.tone} expired={expired} over={c.over} />
          <CustomGradeChip grade={grade} untouched={!Object.keys(answers).length} />
          <FreshButton onClick={() => clearThen(false, () => onFresh(kept))} />
          <CloseButton onClick={requestClose} title="Close (Esc, or click outside). Asks first if anything is entered." />
        </div>
      </div>
      <HeaderStrip backtest={backtest} replay={switcher((go) => clearThen(true, go), kept)}
        context={<><SetupContext account={account} instrument={instrument} session={session} onAccount={setAccount} onInstrument={setInstrument} onSession={setSession} /><AlsoOn own={{ account, account_label: carry?.accountLabel }} picked={alsoOn} onChange={setAlsoOn} /></>} />

      <div className="grid flex-1 items-stretch gap-x-6 gap-y-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,2.2fr)]">
        <div className="flex flex-col gap-4" data-facts>
          <Field quiet label="Direction" badge={<Key k="L / S" />} required={!direction} group className={flashing && !direction ? 'need-flash' : ''}>
            <Segmented value={direction} onChange={setDirection} options={['Long', 'Short'] as const} accentFor={directionTone} />
          </Field>
          <FactFields definition={def} answers={answers} onAnswer={answer} flash={flashing} />
          <Field quiet label="Planned R" hint={needR ? `Required: under ${def.minR}R is no trade on this rubric.` : 'Recorded, not graded on this rubric.'} required={needR && !planned} group className={flashing && needR && !planned ? 'need-flash' : ''}>
            <Segmented value={planned} onChange={setPlanned} options={CUSTOM_PLANNED_RS} labelFor={(v) => `${v}R`} accentFor={(v) => (needR ? ((plannedR(v) ?? 0) < def.minR! ? LOSS : WIN) : 'var(--accent)')} />
          </Field>
          <Field quiet label="Confidence" hint="Before the outcome.">
            <Segmented value={confidence ? String(confidence) : null} onChange={(v) => setConfidence(Number(v))} options={CONFIDENCES} accentFor={confidenceTone} />
          </Field>
          <div className="mt-auto"><TradeNotes world={backtest ? 'backtest' : 'real'} compact title="Before you decide" /></div>
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <GradedSteps definition={def} answers={answers} onAnswer={answer} focus={focus} onFocus={setFocus} flash={flashing}
            late={(id) => timed && at[id] != null && at[id] > startedAt + limit * 1000} />
          <div className="flex min-h-0 flex-1 flex-col gap-3" data-decide>
            <div className="relative flex min-h-[10rem] flex-1 flex-col"><ShotSlots files={slots} onChange={setSlots} grow box="min-h-0 flex-1" only="Entry" /></div>
            <div className="grid items-start gap-x-6 gap-y-2 md:grid-cols-2">
              <div className="space-y-1.5 md:order-2">
                <AnimatePresence mode="wait" initial={false}>
                  {asking ? (
                    <motion.div key="ask" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={spring}
                      className="flex items-stretch gap-2 rounded-[calc(16px*var(--rk))] border p-1 pl-3" data-override role="alertdialog" aria-label={OVERRIDE_PROMPT}
                      style={{ background: 'color-mix(in srgb, rgb(var(--grade-f)) 6%, var(--bg-raised))', borderColor: 'rgb(var(--grade-f) / 0.7)' }}>
                      <p className="flex min-w-0 flex-1 items-center text-[12.5px] font-semibold leading-tight" style={{ color: 'rgb(var(--grade-f))' }}>{OVERRIDE_PROMPT}</p>
                      <button type="button" onClick={() => { setAsking(false); void save('take', true); }} data-override-take
                        className="shrink-0 rounded-[calc(13px*var(--rk))] px-4 py-2.5 text-[14px] font-semibold" style={{ background: 'rgb(var(--grade-f))', color: 'var(--on-accent)' }}>Take anyway</button>
                      <button type="button" onClick={() => setAsking(false)} data-override-back
                        className="shrink-0 rounded-[calc(13px*var(--rk))] border px-4 py-2.5 text-[14px] font-medium" style={{ borderColor: 'var(--glass-stroke)', background: 'var(--glass-fill-strong)' }}>Back</button>
                    </motion.div>
                  ) : (
                    <motion.div key="decide" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={spring} className="grid grid-cols-2 gap-2">
                      <DecideButton label="Take" k="T" tone="win" disabled={saving || !ready} onClick={() => decide('take')} data="take" />
                      <DecideButton label="Pass" k="P" tone="dim" disabled={saving || !ready} onClick={() => decide('pass')} data="pass" />
                    </motion.div>
                  )}
                </AnimatePresence>
                {error && <p className="text-[12px]" style={{ color: 'rgb(var(--grade-f))' }} role="alert">{error}</p>}
              </div>
              <div className="space-y-1.5 md:order-1">
                {expired && <p className="text-[12px]" data-missed><b style={{ color: 'rgb(var(--grade-f))' }}>Time&rsquo;s up.</b> <span style={dim}>Still your call. The real time it took is stored.</span></p>}
                <p className="text-[11.5px] leading-snug" style={faint} data-owed>
                  {owed.length ? <>To decide: <b style={dim}>{owed.join(', ')}</b>.</> : 'Ready to decide.'}
                  {optional.length > 0 && <> Not set: {optional.join(', ')}.</>}{' '}
                  <button type="button" onClick={logMissed} disabled={saving} data-log-missed className="font-medium underline underline-offset-2" style={{ color: 'rgb(var(--accent))' }}>Missed it? Log as missed (M)</button>
                </p>
                <p className="text-[10.5px]" style={faint}>{rubric.name}{rubric.revision > 1 ? ` · revision ${rubric.revision}` : ''} · locks at the decision{day ? ` · dated on the replay day, ${day.replay_date}` : ''}</p>
              </div>
            </div>
          </div>
        </div>
      </div>
      <CloseDialog open={clearing != null} onCancel={() => setClearing(null)}
        title={clearing?.switching ? 'Switch rubric?' : 'Start fresh?'}
        body={clearing?.switching ? 'The other rubric asks other steps: what you answered here is cleared and the clock starts again.' : 'Clears every answer and the charts, and starts the clock from zero. Account, instrument and session stay.'}
        actions={[
          { label: clearing?.switching ? 'Switch' : 'Start fresh', primary: true, data: 'fresh', onClick: () => { const go = clearing?.go; setClearing(null); go?.(); } },
          { label: 'Keep deciding', data: 'keep', onClick: () => setClearing(null) },
        ]} />
      <CloseDialog open={closing} onCancel={() => setClosing(false)} title="Close without deciding?"
        body={ready ? 'A decision is saved by Take or Pass. Save it as a pass, or discard it: a discarded setup leaves no record.' : 'Nothing is saved until you Take or Pass. Discard what you have entered?'}
        actions={[
          ...(ready ? [{ label: 'Save as Passed', primary: true, data: 'pass', onClick: () => { setClosing(false); void save('pass', false, true); } }] : []),
          { label: 'Discard', danger: true, data: 'discard', onClick: () => closeCapture() },
          { label: 'Keep deciding', data: 'keep', onClick: () => setClosing(false) },
        ]} />
    </div>
  );
}

/** Step 1 on a custom rubric, as it was locked; its answers can be corrected once (DecisionFlow LockedStep1). */
export function LockedCustomStep1({ trade, onForward, onEdited }: { trade: Trade; onForward: () => void; onEdited: (t: Trade) => void }) {
  const record = trade.rubric_record!;
  const def = record.definition;
  const fresh = () => ({ answers: record.answers, direction: trade.direction as 'Long' | 'Short', planned: trade.planned_rr ?? null, confidence: trade.confidence_at_entry ?? null });
  const [asking, setAsking] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(fresh);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const shown = editing ? draft : fresh();
  const g = gradeCustom(def, shown.answers, shown.planned);
  // Locked: the letter the trade keeps. Editing: the one the new answers give.
  const letter = V2_LETTER_OF(editing ? storedCustom(g)?.letter ?? null : trade.grade_letter);
  const decision = (trade.decision ?? 'take') as Decision;
  const changed = JSON.stringify(draft) !== JSON.stringify(fresh());
  const original = trade.step1_original;
  const saveEdit = async () => {
    setSaving(true); setError(null);
    const res = await fetch(`/api/trades/${trade.id}/step1`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ answers: draft.answers, direction: draft.direction, planned_rr: draft.planned, confidence_at_entry: draft.confidence }) }).catch(() => null);
    const body = await res?.json().catch(() => null);
    setSaving(false);
    if (!res?.ok) { setError(body?.error ?? 'Could not save the edit.'); return; }
    setEditing(false); onEdited(body as Trade);
  };
  const set = editing ? (p: Partial<ReturnType<typeof fresh>>) => setDraft((d) => ({ ...d, ...p })) : noop;
  return (
    <div data-locked-step1={editing ? 'editing' : trade.step1_edited_at ? 'edited' : 'locked'} className="flex flex-1 flex-col">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-[20px] font-semibold">New trade <span className="text-[13px] font-medium" style={faint}>· Step 1 of 2 — Decide · {editing ? 'editing (once)' : trade.step1_edited_at ? 'edited once' : 'locked'}</span></h1>
          <p className="mt-0.5 text-[12.5px]" style={dim}>
            {record.name}{trade.rubric_rev && trade.rubric_rev > 1 ? ` · revision ${trade.rubric_rev}` : ''} · {DECISION_LABEL[decision]} in {trade.decision_seconds ?? '—'}s{trade.decision_limit ? ` of ${trade.decision_limit}s` : ' (untimed)'}
            {' '}· {editing ? 'the decision and its time stay; the answers and the grade change.' : trade.step1_edited_at ? 'its one edit is used.' : 'it can be edited once.'}
          </p>
          {original && !editing && (
            <p className="mt-1 text-[11.5px]" style={faint} data-step1-original>
              Was <b style={dim}>{V2_LETTER_OF(original.letter) ?? 'unfinished'}</b>
              {def.steps.filter((s) => (original.answers[s.id] ?? null) !== (record.answers[s.id] ?? null)).map((s) => ` · ${s.label}: ${answerText(s, original.answers[s.id] as Answer)}`).join('')}
              {step1EditedAfterOutcome(trade) && <> · <span style={{ color: 'rgb(var(--amber))' }}>edited after the outcome</span></>}
            </p>
          )}
        </div>
        <div className="flex items-center gap-3">
          <div data-locked-grade={letter ?? ''}><CustomGradeChip grade={letter ? { ...g, letter } : g} /></div>
          {editing ? <>
            <Button onClick={() => { setEditing(false); setDraft(fresh()); setError(null); }}>Cancel</Button>
            <Button variant="primary" onClick={() => void saveEdit()} disabled={saving || !changed} data-save-step1>Save the edit</Button>
          </> : <>
            {!trade.step1_edited_at && <Button onClick={() => setAsking(true)} data-edit-step1>Edit Step 1 · once</Button>}
            <motion.button type="button" onClick={onForward} whileTap={press} transition={spring} data-forward className="rounded-full px-4 py-1.5 text-[12.5px] font-semibold"
              style={{ background: 'rgb(var(--accent))', color: 'var(--on-accent)' }}>Step 2 →</motion.button>
          </>}
        </div>
      </div>
      {error && <p className="-mt-2 mb-3 text-[12px]" style={{ color: 'rgb(var(--grade-f))' }} role="alert">{error}</p>}
      <div className="grid flex-1 items-stretch gap-x-6 gap-y-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,2.2fr)]">
        <div className={`${editing ? '' : 'pointer-events-none'} flex flex-col gap-4`} aria-readonly={!editing}>
          <div className="pointer-events-none flex flex-wrap gap-2"><SetupContext account={trade.account} instrument={trade.instrument} session={trade.session} readOnly /></div>
          <Field quiet label="Direction" group><Segmented value={shown.direction} onChange={(direction) => set({ direction })} options={['Long', 'Short'] as const} accentFor={directionTone} /></Field>
          <FactFields definition={def} answers={shown.answers} readOnly={!editing} onAnswer={(id, v) => set({ answers: { ...draft.answers, [id]: v } })} />
          <Field quiet label="Planned R" group><Segmented value={shown.planned} onChange={(planned) => set({ planned })} options={CUSTOM_PLANNED_RS} labelFor={(v) => `${v}R`} accentFor={() => CAUTION} /></Field>
          <Field quiet label="Confidence" group><Segmented value={shown.confidence ? String(shown.confidence) : null} onChange={(v) => set({ confidence: Number(v) })} options={CONFIDENCES} accentFor={confidenceTone} /></Field>
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          <div className={editing ? '' : 'pointer-events-none'} aria-readonly={!editing}>
            <GradedSteps definition={def} answers={shown.answers} readOnly={!editing} onAnswer={(id, v) => set({ answers: { ...draft.answers, [id]: v } })}
              late={(id) => trade.decision_limit != null && (record.times[id] ?? 0) > trade.decision_limit} />
          </div>
          <TradeCharts tradeId={trade.id} />
        </div>
      </div>
      <CloseDialog open={asking} onCancel={() => setAsking(false)} title="Edit Step 1 — once?"
        body={`The answers can be changed one time, and the grade is given again from them. The decision (${DECISION_LABEL[decision].toLowerCase()}) and its time stay. What it said before is kept beside the edit.`}
        actions={[
          { label: 'Edit it', primary: true, data: 'edit', onClick: () => { setAsking(false); setDraft(fresh()); setEditing(true); } },
          { label: 'Keep it locked', data: 'keep', onClick: () => setAsking(false) },
        ]} />
    </div>
  );
}
