'use client';
import { GlassStrip } from '@/components/glass/GlassStrip';
import { BarButton } from '@/components/ui/BarButton';

import { InTitleBar, MergedHeader, useMergedHeader } from '@/components/shell/TitleSlot';
import { Reveal } from '@/components/ui/Motion';
import { openGoals } from '@/components/goals/GoalsSheet';
import { foldedSteps, stepResults } from '@/lib/pathFold';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/Button';
import { navigate } from '@/lib/nav';
import { Input } from '@/components/ui/Field';
import { CommitmentSheet } from './CommitmentSheet';
import { PathEditor } from './PathEditor';
import { HorizonTabs } from './horizons/HorizonTabs';
import { ABOUT, HorizonsView } from './horizons/HorizonsView';
import { Swap } from './Swap';
import type { Horizon } from '@/lib/horizons';
import type { HorizonsSummary } from '@/db/horizons';
import { DemoEvalTracker } from './DemoEvalTracker';
import { brokenBy, budgetUse, MAIN_PATH, pathProgress, type EvalPurchase, type HeldCommitment, type PathEvent, type PathMeta, type StepView } from '@/lib/path';
import { ChecklistRow, DueChip, NewPathSheet, NumberRow, PathInfo, PathTabs, StepDone, type PathTab } from './PathParts';
import { localDay } from '@/lib/day';

export interface EventTrade { date: string; account: string; outcome: string; setup_type: string }

const fmtDay = (iso: string) => new Date(iso.length === 10 ? `${iso}T12:00:00` : iso)
  .toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const usd = (v: number) => `$${Math.round(v).toLocaleString()}`;

/**
 * The Path: where I am, what is next, and what I promised.
 *
 * One step is active and glows; done steps are quiet and ticked; locked ones
 * are dimmed but readable, so the whole way is always in view. Everything I
 * confirmed by hand needs its note or proof, and every promise broken is in
 * the record at the bottom with the reason I gave at the time.
 */
export function PathView({ steps, events, purchases, eventTrades, startEditing, redDays, path, tabs, horizon, summary }: {
  /** Now is the path itself; Next, Someday and Trophies (059) take its place under the same title and strip, with `summary`. */
  horizon: Horizon;
  summary: HorizonsSummary | null;
  /** The path on screen (056), and every path as a tab. */
  path: PathMeta;
  tabs: PathTab[];
  /** Red days with a page written, and without (Phase 4). */
  redDays?: { withPage: number; without: number; skipped: number; since: string | null };
  steps: StepView[];
  events: PathEvent[];
  purchases: EvalPurchase[];
  eventTrades: Record<string, EventTrade>;
  startEditing: boolean;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(startEditing);
  const [creating, setCreating] = useState(false);
  const merged = useMergedHeader();
  /*
    This stays on screen from one path to the next: rebuilt for each, its title, its strip and its buttons went and came
    back in one frame. A pill leaves as it is pressed; what it was pressed for comes from the server a moment later.
  */
  const at = `${horizon}:${path.id}`;
  const [seen, setSeen] = useState(at);
  const [going, setGoing] = useState<{ h: Horizon; p: string } | null>(null);
  if (seen !== at) { setSeen(at); setGoing(null); setEditing(startEditing); setCreating(false); }
  const onH = going?.h ?? horizon, onP = going?.p ?? path.id;
  const go = (h: Horizon, p: string) => {
    if (h === onH && p === onP) return;
    setGoing({ h, p });
    const q = new URLSearchParams();
    if (h !== 'now') q.set('h', h);
    if (tabs.length > 1) q.set('p', p);
    const href = `/path${q.size ? `?${q}` : ''}`;
    if (p === path.id) router.replace(href, { scroll: false }); else router.push(href, { scroll: false });
  };
  const free = path.mode === 'free';
  const active = steps.find((s) => s.status === 'active') ?? null;
  const done = steps.filter((s) => s.status === 'done').length;
  // A free path has every open step active: none of them takes a whole row on its own.
  const wide = free ? steps.map(() => false) : wideSteps(steps);
  // Two columns from 1280px, as the grid below. On the first paint it is taken for two.
  const [columns, setColumns] = useState<1 | 2>(2);
  useEffect(() => {
    const m = window.matchMedia('(min-width: 1280px)');
    const sync = () => setColumns(m.matches ? 2 : 1);
    sync();
    m.addEventListener('change', sync);
    return () => m.removeEventListener('change', sync);
  }, []);
  const folded = foldedSteps(steps, wide, columns);
  const breaks = events.filter((e) => e.kind !== 'step_done');
  const trading = path.id === MAIN_PATH;
  const now = horizon === 'now', title = now && tabs.length > 1 ? path.name : 'Path';
  const where = active ? (free ? <>{done} of {steps.length} done</> : <>Step {steps.indexOf(active) + 1} of {steps.length}: {active.title}</>) : 'Every step is done';

  if (editing) {
    // Back to the path itself: a ?edit=1 left in the address would open the editor again on the next visit.
    return <><HorizonTabs value={onH} onPick={(h) => go(h, path.id)} /><PathEditor steps={steps} path={path} onDone={() => { setEditing(false); router.replace(`/path?p=${encodeURIComponent(path.id)}`); router.refresh(); }} /></>;
  }

  return (
    <div className="space-y-6">
      <InTitleBar
        merged={<MergedHeader title={title} data="path" sub={now ? where : ABOUT}>
        <GlassStrip className="mr-[3px] flex gap-2">
          <BarButton kind="window" onClick={openGoals} data-path-goals title="Goals (G)">Goals</BarButton>
          {/* The prop hub's home now the tab is off by default: evals are a step of the path. */}
          <BarButton kind="action" onClick={() => navigate('/prop')} data-path-prop title="Your prop and eval accounts (6)">Prop accounts</BarButton>
          <BarButton kind="action" onClick={() => setEditing(true)} data-path-edit>Edit path</BarButton>
          <BarButton kind="window" onClick={() => setCreating(true)} data-path-new-bar title="Start another path">New path</BarButton>
        </GlassStrip>
        </MergedHeader>}
        inline={
      <header>
        {/* The actions sit beside the title, clear of the cards below (they used to sit on the subtitle's line, on the first card). */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <Swap k={at} className="min-w-0 flex-1">
            <h1 className="text-[22px] font-semibold leading-[34px] tracking-tight">{title}</h1>
            <p className="mt-1 max-w-[46rem] text-[13px]" style={{ color: 'var(--text-dim)' }}>
              {!now ? ABOUT : active
                ? free ? <>{done} of {steps.length} done. Next: {active.nextAction}</>
                  : <>Step {steps.indexOf(active) + 1} of {steps.length}: <b style={{ color: 'var(--text)' }}>{active.title}</b>. Next: {active.nextAction}</>
                : trading ? 'Every step is done. Trade it the way you got here.' : 'Every step is done.'}
            </p>
          </Swap>
          <GlassStrip className="mr-[3px] flex gap-2" data-path-actions="">
            <BarButton kind="window" onClick={openGoals} data-path-goals title="Goals (G)">Goals</BarButton>
            {/* The prop hub's home now the tab is off by default: evals are a step of the path. */}
            <BarButton kind="action" onClick={() => navigate('/prop')} data-path-prop title="Your prop and eval accounts (6)">Prop accounts</BarButton>
            <BarButton kind="action" onClick={() => setEditing(true)} data-path-edit>Edit path</BarButton>
          </GlassStrip>
        </div>
      </header>
        } />
      <HorizonTabs value={onH} onPick={(h) => go(h, path.id)}><PathTabs tabs={tabs} current={onP} onPick={(p) => go('now', p)} onNew={() => setCreating(true)} /></HorizonTabs>
      <NewPathSheet open={creating} onClose={() => setCreating(false)} current={path} />
      <Swap k={at} className="space-y-6">
      {!now ? <HorizonsView tab={horizon} initial={summary!} /> : <>
      {/* What to do next, under the title bar when the title moved up into it. */}
      {merged && active && <p className="max-w-[46rem] text-[13px]" style={{ color: 'var(--text-dim)' }} data-path-next>Next: {active.nextAction}</p>}

      <PathInfo meta={path} progress={pathProgress(steps)} onEdit={() => setEditing(true)} />

      {/* Wide windows: two columns, each row as tall as its taller card. The active step takes the whole row (its
          tracker beside it), and a step that would be left alone in a row takes it too — no holes in the grid. */}
      <ol className="grid items-stretch gap-3 xl:grid-cols-2">
        {steps.map((s, i) => (
          <StepCard key={s.id} step={s} index={i + 1} total={steps.length} purchases={purchases} steps={steps} wide={wide[i]} folded={folded[i]} mode={path.mode}
            onChanged={() => router.refresh()} />
        ))}
      </ol>

      {redDays && trading && (
        <section className="glass lg-card flex flex-wrap items-center justify-between gap-4 rounded-[calc(24px*var(--rk))] px-6 py-4" data-path-red-days>
          <div>
            <h2 className="text-[15px] font-semibold">Red days</h2>
            <p className="mt-0.5 text-[12px]" style={{ color: 'var(--text-faint)' }}>
              Every losing day gets a page: what I saw, what I did, the rule, one if-then.
              Real accounts only{redDays.since ? `, counted from ${new Date(`${redDays.since}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}` : ''}.
            </p>
          </div>
          <div className="flex gap-6 tabular-nums">
            <div className="text-right"><div className="text-[20px] font-semibold" style={{ color: 'rgb(var(--outcome-win))' }}>{redDays.withPage}</div><div className="text-[11px]" style={{ color: 'var(--text-faint)' }}>with a page</div></div>
            <div className="text-right"><div className="text-[20px] font-semibold" style={{ color: redDays.without ? 'rgb(var(--accent))' : 'var(--text-faint)' }}>{redDays.without}</div><div className="text-[11px]" style={{ color: 'var(--text-faint)' }}>without</div></div>
            {redDays.skipped > 0 && <div className="text-right"><div className="text-[20px] font-semibold" style={{ color: 'var(--text-faint)' }}>{redDays.skipped}</div><div className="text-[11px]" style={{ color: 'var(--text-faint)' }}>skipped</div></div>}
          </div>
        </section>
      )}

      {(trading || breaks.length > 0) && <section className="glass lg-card rounded-[calc(24px*var(--rk))] p-6" data-path-breaks>
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-[15px] font-semibold">Broke a commitment</h2>
          <span className="text-[11px] tabular-nums" style={{ color: 'var(--text-faint)' }}>{breaks.length} on record</span>
        </div>
        {breaks.length === 0 ? (
          <p className="mt-2 text-[12.5px]" style={{ color: 'var(--text-faint)' }}>None. Every promise on the Path has been kept.</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {breaks.map((e) => {
              const t = e.trade_id ? eventTrades[e.trade_id] : null;
              return (
                <li key={e.id} data-path-break className="rounded-[calc(14px*var(--rk))] border px-4 py-3"
                  style={{ borderColor: 'var(--glass-stroke)' }}>
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="text-[13px] font-medium">
                      {e.kind === 'daily_limit' ? 'Daily loss limit' : `“${e.commitment_text ?? 'A commitment'}”`}
                    </span>
                    <span className="text-[11px] tabular-nums" style={{ color: 'var(--text-faint)' }}>{fmtDay(e.at)}</span>
                  </div>
                  <div className="mt-1 text-[11px]" style={{ color: 'var(--text-faint)' }}>
                    {e.step_title ? `Held by ${e.step_title}` : ''}
                    {t ? ` · trade ${fmtDay(t.date)}, ${t.account === 'Backtest (FX Replay)' ? 'Backtest' : t.account}, ${t.setup_type}, ${t.outcome}` : ''}
                    {e.eval_purchase_id ? ' · eval purchase' : ''}
                  </div>
                  <p className="mt-1.5 text-[12.5px] leading-snug"
                    style={{ color: e.reason ? 'var(--text-dim)' : 'rgb(var(--accent))' }}>
                    {e.reason ?? 'No reason given — logged without the commitment sheet.'}
                  </p>
                </li>
              );
            })}
          </ul>
        )}
      </section>}
      </>}
      </Swap>
    </div>
  );
}

function StatusChip({ status, at }: { status: StepView['status']; at: string | null }) {
  const label = status === 'done' ? `Done${at ? ` · ${fmtDay(at)}` : ''}` : status === 'active' ? 'Active' : 'Locked';
  return (
    <span className="rounded-full border px-2 py-0.5 text-[10.5px] font-medium tabular-nums"
      style={status === 'active'
        ? { borderColor: 'rgb(var(--accent) / 0.55)', color: 'rgb(var(--accent))', background: 'rgb(var(--accent) / 0.1)' }
        : status === 'done'
          ? { borderColor: 'rgb(var(--outcome-win) / 0.45)', color: 'rgb(var(--outcome-win))' }
          : { borderColor: 'var(--glass-stroke)', color: 'var(--text-faint)' }}>
      {status === 'done' ? '✓ ' : ''}{label}
    </span>
  );
}

/** The step that is the demo evaluation: the built-in one, or any step named for a demo eval. */
const isDemoEvalStep = (s: StepView) => s.id === 'demo-eval' || (/demo/i.test(s.title) && /eval/i.test(s.title));

/** Which steps take a whole row on wide windows: the active one, and one that would otherwise sit alone. */
export function wideSteps(steps: ReadonlyArray<Pick<StepView, 'status'>>): boolean[] {
  const out: boolean[] = [];
  let col = 0;
  steps.forEach((s, i) => {
    const next = steps[i + 1];
    const wide = s.status === 'active' || (col === 0 && (!next || next.status === 'active'));
    out.push(wide);
    col = wide ? 0 : (col + 1) % 2;
  });
  return out;
}

function StepCard({ step, index, total, purchases, steps, onChanged, wide = false, folded = false, mode = 'ordered' }: {
  step: StepView; index: number; total: number; purchases: EvalPurchase[]; steps: StepView[]; onChanged: () => void; wide?: boolean; folded?: boolean; mode?: PathMeta['mode'];
}) {
  const [open, setOpen] = useState(false);
  const isActive = step.status === 'active';
  const locked = step.status === 'locked';
  const tracker = isDemoEvalStep(step) && step.status !== 'locked';
  // From one line to the whole step and back, it grows and shrinks.
  const card = useRef<HTMLLIElement>(null);
  const tall = useRef(0);
  const toggle = (to: boolean) => { tall.current = card.current?.offsetHeight ?? 0; setOpen(to); };
  useLayoutEffect(() => {
    const el = card.current, from = tall.current;
    tall.current = 0;
    if (!el || !from || document.documentElement.dataset.reduceMotion === 'true') return;
    el.animate([{ height: `${from}px`, overflow: 'hidden', alignSelf: 'start' }, { height: `${el.offsetHeight}px`, overflow: 'hidden', alignSelf: 'start' }], { duration: 340, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
  }, [open]);
  // Finished, and so is what sits beside it: one line, and a tap brings the whole step back.
  if (folded && !open) {
    const results = stepResults(step);
    return (
      <li ref={card} data-path-step={step.status} data-path-folded data-wide={wide || undefined} className={`glass lg-card rounded-[calc(18px*var(--rk))] ${wide ? 'xl:col-span-2' : ''}`}>
        <button type="button" onClick={() => toggle(true)} aria-expanded={false} title="Show the whole step" className="flex w-full items-start gap-3 px-5 py-3 text-left" data-path-unfold>
          <span className="grid size-6 shrink-0 place-items-center rounded-full text-[11px] font-semibold tabular-nums" style={{ background: 'var(--glass-fill-strong)', color: 'var(--text-dim)' }}>{index}</span>
          <span className="min-w-0 flex-1">
            <span className="block text-[13.5px] font-semibold leading-6">{step.title}</span>
            {results.length > 0 && (
              <span className="mt-0.5 flex flex-wrap gap-x-4 gap-y-0.5 text-[12px] leading-snug" style={{ color: 'var(--text-dim)' }} data-path-results>
                {results.map((r, i) => <span key={i} className="max-w-full truncate" title={r.value ? `${r.label}: ${r.value}` : r.label}>{r.label}{r.value && <b className="ml-1.5 font-semibold tabular-nums" style={{ color: 'var(--text)' }}>{r.value}</b>}</span>)}
              </span>
            )}
          </span>
          <StatusChip status={step.status} at={step.completed_at} />
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden className="mt-[7px] shrink-0" style={{ color: 'var(--text-dim)' }}><path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
      </li>
    );
  }
  return (
    <li ref={card} data-path-step={step.status} data-quiet={locked || undefined} data-wide={wide || undefined}
      className={`glass lg-card rounded-[calc(24px*var(--rk))] p-5 ${wide ? 'xl:col-span-2' : ''} ${isActive ? 'signature-path-active' : ''}`}
      style={{ borderColor: isActive ? 'rgb(var(--accent) / 0.5)' : undefined }}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <span className="grid size-7 shrink-0 place-items-center rounded-full text-[12px] font-semibold tabular-nums"
            style={{ background: isActive ? 'rgb(var(--accent))' : 'var(--glass-fill-strong)', color: isActive ? 'var(--bg)' : 'var(--text-dim)' }}>
            {index}
          </span>
          <div className="min-w-0">
            <h3 className="text-[15px] font-semibold leading-tight">{step.title}</h3>
            {step.why && <p className="mt-1 max-w-[52rem] text-[12.5px] leading-snug" style={{ color: 'var(--text-dim)' }}>{step.why}</p>}
          </div>
        </div>
        <span className="flex shrink-0 items-center gap-1.5"><DueChip step={step} /><StatusChip status={step.status} at={step.completed_at} />
          {/* The same arrow as on its one line, turned up. */}
          {folded && (
            <button type="button" onClick={() => toggle(false)} aria-expanded title="Back to one line" className="-m-1.5 grid size-[22px] place-items-center rounded-full" style={{ color: 'var(--text-dim)' }} data-path-fold>
              <span className="sr-only">Minimize</span>
              <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden><path d="M2 6.5 5 3.5 8 6.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </button>
          )}</span>
      </div>

      {/* A wide step with the demo tracker: the checklist on the left, the evaluation beside it. */}
      <div className={`mt-4 pl-10 ${wide && tracker ? 'xl:grid xl:grid-cols-2 xl:items-start xl:gap-6' : ''}`}>
      <div className="space-y-2.5">
        {step.progress.map((p) => (
          p.criterion.kind === 'manual'
            ? <ManualRow key={p.criterion.id} step={step} p={p} onChanged={onChanged} />
            : p.criterion.kind === 'number' ? <NumberRow key={p.criterion.id} step={step} p={p} onChanged={onChanged} />
            : p.criterion.kind === 'checklist' ? <ChecklistRow key={p.criterion.id} step={step} p={p} onChanged={onChanged} />
            : <AutoRow key={p.criterion.id} p={p} />
        ))}

        {step.commitments.length > 0 && (
          <div className="pt-1">
            <div className="text-[10px] font-medium uppercase tracking-[0.08em]" style={{ color: 'var(--text-faint)' }}>I will not…</div>
            <ul className="mt-1.5 flex flex-wrap gap-2">
              {step.commitments.map((c) => (
                <li key={c.id} data-path-commitment className="rounded-full border px-3 py-1 text-[11.5px]"
                  style={step.status === 'done'
                    ? { borderColor: 'var(--glass-stroke)', color: 'var(--text-faint)', textDecoration: 'line-through' }
                    : { borderColor: 'rgb(var(--accent) / 0.45)', color: 'var(--text)', background: 'rgb(var(--accent) / 0.07)' }}
                  title={step.status === 'done' ? 'Released: this step is done.' : 'Held until this step is done.'}>
                  {c.text}
                </li>
              ))}
            </ul>
          </div>
        )}

        {step.budget && <BudgetBlock step={step} steps={steps} purchases={purchases} onChanged={onChanged} />}
        <StepDone step={step} mode={mode} onChanged={onChanged} />
      </div>

        {/* The demo evaluation, run on a firm's real rules from the Demo trades (the step that is about it). */}
        {tracker && <div className={wide ? 'mt-3 xl:mt-0' : 'mt-3'}><DemoEvalTracker active={isActive} /></div>}
      </div>
      <span className="sr-only">Step {index} of {total}</span>
    </li>
  );
}

function AutoRow({ p }: { p: StepView['progress'][number] }) {
  const c = p.criterion;
  const pct = p.fraction ?? null;
  return (
    <div data-path-criterion={p.met ? 'met' : 'open'}>
      <div className="flex items-baseline justify-between gap-3 text-[12.5px]">
        <span style={{ color: p.met ? 'var(--text)' : 'var(--text-dim)' }}>{p.met ? '✓ ' : ''}{c.label}</span>
        <span className="shrink-0 tabular-nums font-medium" style={{ color: p.met ? 'rgb(var(--outcome-win))' : 'var(--text)' }}>{p.display}</span>
      </div>
      {pct != null && (
        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full" style={{ background: 'var(--glass-fill-strong)' }}>
          <div className="h-full rounded-full" style={{ width: `${Math.round(pct * 100)}%`, background: p.met ? 'rgb(var(--outcome-win))' : 'rgb(var(--accent))', transition: 'width 600ms var(--ease-out-soft)' }} />
        </div>
      )}
    </div>
  );
}

function ManualRow({ step, p, onChanged }: { step: StepView; p: StepView['progress'][number]; onChanged: () => void }) {
  const c = p.criterion;
  const state = step.manual_state[c.id];
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState(state?.note ?? '');
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const canAct = step.status === 'active';

  async function send(done: boolean) {
    setBusy(true); setError(null);
    const fd = new FormData();
    fd.append('step_id', step.id); fd.append('criterion_id', c.id); fd.append('done', String(done)); fd.append('note', note);
    if (file) fd.append('proof', file);
    if (state?.proof_path && !file) fd.append('proof_path', state.proof_path);
    const res = await fetch('/api/path/manual', { method: 'POST', body: fd });
    setBusy(false);
    if (!res.ok) { setError((await res.json().catch(() => ({}))).error ?? 'Could not save.'); return; }
    setOpen(false); onChanged();
  }

  return (
    <div data-path-criterion={p.met ? 'met' : 'open'} className="text-[12.5px]">
      <div className="flex items-baseline justify-between gap-3">
        <span style={{ color: p.met ? 'var(--text)' : 'var(--text-dim)' }}>{p.met ? '✓ ' : ''}{c.label}</span>
        {p.met ? (
          <Button size="small" className="shrink-0" onClick={() => void send(false)} disabled={busy}>Undo</Button>
        ) : canAct ? (
          <Button size="small" data-path-confirm className="shrink-0" onClick={() => setOpen((o) => !o)}>{open ? 'Cancel' : 'Confirm'}</Button>
        ) : <span className="shrink-0 text-[11px]" style={{ color: 'var(--text-faint)' }}>Not yet</span>}
      </div>
      {p.met && (state?.note || state?.proof_path) && (
        <div className="mt-1 flex flex-wrap items-center gap-2 text-[11.5px]" style={{ color: 'var(--text-faint)' }}>
          {state.note && <span>“{state.note}”</span>}
          {state.proof_path && <a href={`/api/screenshots/${state.proof_path}`} target="_blank" rel="noreferrer" className="underline">proof</a>}
        </div>
      )}
      <Reveal open={open}>
        <div className="mt-2 space-y-2">
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} data-path-note
            placeholder={c.proof === 'screenshot_or_note' ? 'A note — or attach the screenshot below' : 'A note'}
            className="glass w-full resize-none rounded-[calc(14px*var(--rk))] px-3 py-2 text-[12.5px] outline-none" />
          {c.proof === 'screenshot_or_note' && (
            <input type="file" accept="image/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="text-[11.5px]" />
          )}
          {error && <p className="text-[11.5px]" style={{ color: 'rgb(var(--outcome-loss))' }}>{error}</p>}
          <Button variant="primary" onClick={() => void send(true)} disabled={busy} data-path-confirm-save>Confirm</Button>
        </div>
      </Reveal>
    </div>
  );
}

function BudgetBlock({ step, steps, purchases, onChanged }: {
  step: StepView; steps: StepView[]; purchases: EvalPurchase[]; onChanged: () => void;
}) {
  const used = budgetUse(purchases);
  const b = step.budget!;
  const [adding, setAdding] = useState(false);
  const [date, setDate] = useState(localDay());
  const [provider, setProvider] = useState('LucidPro');
  const [size, setSize] = useState('25K');
  const [cost, setCost] = useState('');
  const [note, setNote] = useState('');
  const [sheet, setSheet] = useState<HeldCommitment[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const active = steps.find((s) => s.status === 'active');

  async function post(reason: string | null) {
    const res = await fetch('/api/path/purchases', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ date, provider, size, cost: Number(cost) || 0, note, reason }),
    });
    if (res.status === 409) { setSheet((await res.json()).broken); return; }
    if (!res.ok) { setError((await res.json().catch(() => ({}))).error ?? 'Could not save.'); return; }
    setAdding(false); setCost(''); setNote(''); onChanged();
  }
  function tryAdd() {
    setError(null);
    const broken = brokenBy({ purchase: { cost: Number(cost) || 0 } }, steps, purchases);
    if (broken.length) setSheet(broken); else void post(null);
  }

  const bar = (v: number, max: number) => (
    <div className="mt-1 h-1.5 overflow-hidden rounded-full" style={{ background: 'var(--glass-fill-strong)' }}>
      <div className="h-full rounded-full" style={{ width: `${Math.min(100, max ? (v / max) * 100 : 0)}%`, background: v > max ? 'rgb(var(--outcome-loss))' : 'rgb(var(--accent))' }} />
    </div>
  );

  return (
    <div className="space-y-2 pt-1" data-path-budget>
      <div className="text-[10px] font-medium uppercase tracking-[0.08em]" style={{ color: 'var(--text-faint)' }}>Budget, set in advance</div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="text-[12px]"><div className="flex justify-between"><span>Evals</span><span className="tabular-nums">{used.evals} / {b.max_evals}</span></div>{bar(used.evals, b.max_evals)}</div>
        <div className="text-[12px]"><div className="flex justify-between"><span>Dollars</span><span className="tabular-nums">{usd(used.dollars)} / {usd(b.max_dollars)}</span></div>{bar(used.dollars, b.max_dollars)}</div>
      </div>
      {purchases.length > 0 && (
        <ul className="space-y-1 text-[11.5px]" style={{ color: 'var(--text-dim)' }}>
          {purchases.map((p) => <li key={p.id} className="tabular-nums">{fmtDay(p.date)} · {p.provider} {p.size} · {usd(p.cost)}{p.note ? ` · ${p.note}` : ''}</li>)}
        </ul>
      )}
      {adding ? (
        <div className="grid gap-2 sm:grid-cols-5">
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          <Input placeholder="Provider" value={provider} onChange={(e) => setProvider(e.target.value)} />
          <Input placeholder="Size" value={size} onChange={(e) => setSize(e.target.value)} />
          <Input placeholder="Cost $" inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value.replace(/[^\d.]/g, ''))} data-purchase-cost />
          <Input placeholder="Note" value={note} onChange={(e) => setNote(e.target.value)} />
          <div className="flex gap-2 sm:col-span-5">
            <Button variant="primary" onClick={tryAdd} data-purchase-save>Log purchase</Button>
            <Button onClick={() => setAdding(false)}>Cancel</Button>
          </div>
          {error && <p className="text-[11.5px] sm:col-span-5" style={{ color: 'rgb(var(--outcome-loss))' }}>{error}</p>}
        </div>
      ) : (
        <Button size="small" onClick={() => setAdding(true)} data-purchase-add>+ Log an eval purchase</Button>
      )}
      <CommitmentSheet
        open={sheet != null}
        items={(sheet ?? []).map((h) => ({ text: h.commitment.text, where: `Step ${h.step.position} · ${h.step.title}` }))}
        current={active ? `Step ${steps.indexOf(active) + 1} of ${steps.length} · ${active.title}` : null}
        confirmLabel="Log the purchase anyway"
        onCancel={() => setSheet(null)}
        onConfirm={(why) => { setSheet(null); void post(why); }}
      />
    </div>
  );
}
