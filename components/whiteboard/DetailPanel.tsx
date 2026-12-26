'use client';

import { FitScale } from './FitScale';
import { accountsText, recordedAll } from '@/lib/tradeCopies';
import { V2Mark } from '@/components/ui/V2Mark';
import { TradeWords, V2GradeBlock, V2Summary } from './V2Summary';
import { setupName, onDecisionForm } from '@/lib/decision';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  CHECKLIST_PHASES, CONTEXT_FLAG_LIST, GATE_KEYS, OUTCOMES, SWEEP_TIER_SPEC,
  type ChecklistAnswer, type Outcome,
} from '@/lib/domain';
import { DeleteTradeDialog } from './DeleteTradeDialog';
import { dialogIsOpen } from '@/components/ui/Overlay';
import { boardShown, captureOpen } from '@/lib/keys';
import { GATES_SINCE, MODEL_GATE_MESSAGE, TRIAL_RUBRIC, gradeUnder, trialEventOf } from '@/lib/rubric';
import { spring, scrimExit, exitQuick } from '@/lib/motion';
import { mayUnroll, stretchCloseMs, unroll } from '@/lib/glass/dropPlayer';
import { derivedAdherence } from '@/lib/adherence';
import type { Trade } from '@/lib/types';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Field';
import { GradeBadge } from '@/components/ui/GradeBadge';
import { Select } from '@/components/ui/Select';
import { OUTCOME_COLOR } from '@/lib/outcomeColor';
import { FlagList } from './FlagList';
import { TradeRules } from '@/components/review/TradeRules';
import { History } from './History';
import { TradeGallery, type GalleryShot } from './TradeGallery';
import { ShotGallery } from './ShotGallery';
import { tradeWhen } from '@/lib/when';
import { outcomeLabel } from '@/lib/domain';
import { PLAN_LABEL, planDay, planMatch, type PlanMatch } from '@/lib/planMatch';
import { signed, tradeR } from '@/lib/signed';

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-[3px]">
      <span className="text-[11px]" style={{ color: 'var(--text-faint)' }}>{label}</span>
      <span className="text-right text-[12px]">{value}</span>
    </div>
  );
}

/**
 * A grouped surface for a run of rows. Two columns of label/value pairs sitting
 * on bare background read as one long run-on list — the left column's values
 * end up hard against the right column's labels. Grouping each column onto its
 * own surface separates them by elevation instead of by a rule.
 */
function Group({ children }: { children: React.ReactNode }) {
  return (
    <div
      className="lg-inset rounded-[calc(18px*var(--rk))] px-4 py-2"
      style={{ background: 'var(--glass-fill)' }}
    >
      {children}
    </div>
  );
}

/**
 * One checklist answer. `null` is not a miss — it is a condition that did not
 * apply, shown struck through so it reads as removed from the mark rather than
 * failed against it.
 */
function Check({ on, label, unknown = false, ...rest }: {
  on: ChecklistAnswer; label: string; 'data-sweep'?: string;
  /** A gate never answered (a trade from before it was asked): not N/A — unknown. */
  unknown?: boolean;
}) {
  if (unknown && on === null) {
    return (
      <span {...rest} className="flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--text-faint)' }}
        title="Logged before this was asked">
        <span className="grid size-[14px] place-items-center rounded-full text-[8px]" style={{ background: 'var(--glass-fill)' }}>?</span>
        <span>{label}</span>
      </span>
    );
  }
  const na = on === null;
  return (
    <span {...rest} className="flex items-center gap-1.5 text-[11px]"
      style={{ color: on === true ? 'rgb(var(--grade-aplus))' : 'var(--text-faint)' }}>
      <span className="grid size-[14px] place-items-center rounded-full text-[8px]"
        style={{ background: on === true ? 'rgb(var(--grade-aplus) / 0.18)' : 'var(--glass-fill)' }}>
        {on === true ? '✓' : na ? '–' : '·'}
      </span>
      <span style={na ? { textDecoration: 'line-through', opacity: 0.65 } : undefined}>{label}</span>
      {na && <span className="text-[9px] uppercase tracking-[0.08em]">n/a</span>}
    </span>
  );
}

interface DetailPanelProps {
  trade: Trade | null;
  onClose: () => void;
  onChanged: () => void;
  /** Step to the previous / next trade on the board (the gallery's side arrows). */
  onStep?: (dir: -1 | 1) => void;
  prevLabel?: string | null;
  nextLabel?: string | null;
}

/**
 * Unrolls out of the row it was opened from (lib/glass/dropPlayer), so the row
 * you clicked visibly becomes the panel. Escape or a click on the scrim rolls
 * it back into the row of the trade it shows by then; stepping (← →) is instant.
 */
export function DetailPanel({ trade, onClose, onChanged, onStep, prevLabel, nextLabel }: DetailPanelProps) {
  const [settling, setSettling] = useState(false);
  const [outcome, setOutcome] = useState<Outcome>('Win');
  const [rMultiple, setRMultiple] = useState('');
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  // The full-screen gallery: which chart is open (null: closed). It stays open while the
  // side arrows step to other trades — the panel follows underneath.
  const [galleryAt, setGalleryAt] = useState<number | null>(null);
  const [shots, setShots] = useState<GalleryShot[]>([]);
  const shown = trade != null;
  const sheet = useRef<HTMLDivElement>(null);
  const [unrolls, setUnrolls] = useState(false);
  const [wasShown, setWasShown] = useState(false);
  if (shown !== wasShown) { setWasShown(shown); if (shown) setUnrolls(mayUnroll()); }
  const last = useRef<string | null>(null);
  useLayoutEffect(() => {
    const row = (id: string | null) => (id ? Array.from(document.querySelectorAll(`[data-library-row="${CSS.escape(id)}"]`)).find((el) => el.getClientRects().length > 0) ?? null : null);
    if (!unrolls || !sheet.current) return;
    if (shown) void unroll(sheet.current, row(trade?.id ?? null), true);
    else if (last.current) void unroll(sheet.current, row(last.current), false);
  }, [shown]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => { if (trade) last.current = trade.id; }, [trade]);
  useEffect(() => {
    if (!shown) return;
    document.documentElement.dataset.tradeOpen = '';
    return () => { delete document.documentElement.dataset.tradeOpen; };
  }, [shown]);
  useEffect(() => {
    if (!trade) { setShots([]); return; }
    let live = true;
    const fallback = trade.screenshot_path ? [{ path: trade.screenshot_path, label: 'Chart' }] : [];
    setShots(fallback);
    void fetch(`/api/trades/${trade.id}/shots`).then((r) => (r.ok ? r.json() : [])).then((list: Array<{ path: string; slot: string }>) => {
      if (live && Array.isArray(list) && list.length) setShots(list.map((x) => ({ path: x.path, label: x.slot })));
    }).catch(() => {});
    return () => { live = false; };
  }, [trade?.id, trade?.screenshot_path]); // eslint-disable-line react-hooks/exhaustive-deps
  // That morning's plan, set against this trade (lib/planMatch).
  const [plan, setPlan] = useState<PlanMatch | null>(null);
  useEffect(() => {
    if (!trade) { setPlan(null); return; }
    let live = true;
    void fetch(`/api/prep?day=${planDay(trade)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (live) setPlan(planMatch(trade, j?.prep?.data ?? null)); })
      .catch(() => { if (live) setPlan(null); });
    return () => { live = false; };
  }, [trade]);

  useEffect(() => {
    if (!trade) return;
    setOutcome(trade.outcome);
    setRMultiple(trade.r_multiple == null ? '' : String(trade.r_multiple));
    setSettling(false);
    setDeleting(false);
    if (!trade) setGalleryAt(null);
  }, [trade]);

  useEffect(() => {
    // A dialog over the panel (the delete steps) owns Escape first.
    const onKey = (e: KeyboardEvent) => {
      if (dialogIsOpen() || captureOpen() || !boardShown()) return;
      if (e.key === 'Escape') { onClose(); return; }
      // ← / →: the trade before or after, while reading — not while typing, and not over the charts (they page those).
      if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && onStep && galleryAt == null && !e.altKey && !e.ctrlKey && !e.metaKey) {
        const el = e.target as HTMLElement | null;
        if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
        const dir = e.key === 'ArrowLeft' ? -1 : 1;
        if (dir < 0 ? prevLabel == null : nextLabel == null) return;
        e.preventDefault();
        onStep(dir);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose, onStep, galleryAt, prevLabel, nextLabel]);

  async function settle() {
    if (!trade) return;
    setBusy(true);
    await fetch(`/api/trades/${trade.id}/settle`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ outcome, r_multiple: rMultiple.trim() === '' ? null : Number(rMultiple) }),
    });
    setBusy(false);
    onChanged();
    onClose();
  }

  /**
   * Soft, and slow on purpose — see DeleteTradeDialog. The row and its
   * screenshot stay; the Trash can put it back.
   */
  function deleted() {
    setDeleting(false);
    onChanged();
    onClose();
  }

  /** Same setup, second entry. The outcome is deliberately not copied. */
  async function duplicate() {
    if (!trade) return;
    setBusy(true);
    await fetch(`/api/trades/${trade.id}/duplicate`, { method: 'POST' });
    setBusy(false);
    onChanged();
    onClose();
  }

  const v2 = trade ? onDecisionForm(trade) : false;
  /** The written rules it broke and what the record questions, under the review. */
  const checks = trade ? (
    <div className={`grid gap-3 empty:hidden [&>*]:!mt-0 ${v2 ? '' : 'xl:grid-cols-2 xl:items-start [&>*:only-child]:xl:col-span-2'}`} data-trade-checks>
      <TradeRules tradeId={trade.id} version={trade.updated_at} />
      <FlagList trade={trade} onChanged={onChanged} />
    </div>
  ) : null;
  return (
    <AnimatePresence>
      {trade && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, pointerEvents: 'none', transition: scrimExit }}
            transition={spring}
            onClick={(e) => {
              onClose();
              // The title bar is darkened with the page (globals.css, data-trade-open); a tap on one of its buttons still counts.
              document.elementsFromPoint(e.clientX, e.clientY).map((el) => el.closest<HTMLElement>('header.titlebar-drag :is(button, a)')).find(Boolean)?.click();
            }}
            className="fixed inset-0 z-40"
            // A modal scrim darkens in both themes — that is what makes the
            // panel read as lifted off the board.
            style={{ background: 'rgba(0,0,0,0.72)' /* no backdrop blur: see Overlay */ }}
          />

          <div className="pointer-events-none fixed inset-0 z-50 grid grid-rows-[minmax(0,1fr)] place-items-center p-4 pt-14 sm:px-20 min-[106.25rem]:px-[9.25rem]">
            {/* The trade before and after (← →): the same order as the charts' own arrows. */}
            {onStep && prevLabel != null && (
              <button type="button" aria-label="Previous trade" title="Previous trade (←)" onClick={() => onStep(-1)} data-detail-prev
                className="glass pointer-events-auto fixed left-3 top-1/2 z-[51] flex -translate-y-1/2 flex-col items-center gap-0.5 rounded-[calc(18px*var(--rk))] px-2.5 py-3 text-[22px] leading-none transition-transform hover:-translate-x-0.5 sm:left-6"
                style={{ color: 'var(--text)', background: 'color-mix(in srgb, var(--bg-raised) 88%, transparent)' }}>
                ‹<span className="hidden max-w-[5.5rem] text-[10px] leading-tight min-[1700px]:block" style={{ color: 'var(--text-faint)' }}>{prevLabel}</span>
              </button>
            )}
            {onStep && nextLabel != null && (
              <button type="button" aria-label="Next trade" title="Next trade (→)" onClick={() => onStep(1)} data-detail-next
                className="glass pointer-events-auto fixed right-3 top-1/2 z-[51] flex -translate-y-1/2 flex-col items-center gap-0.5 rounded-[calc(18px*var(--rk))] px-2.5 py-3 text-[22px] leading-none transition-transform hover:translate-x-0.5 sm:right-6"
                style={{ color: 'var(--text)', background: 'color-mix(in srgb, var(--bg-raised) 88%, transparent)' }}>
                ›<span className="hidden max-w-[5.5rem] text-[10px] leading-tight min-[1700px]:block" style={{ color: 'var(--text-faint)' }}>{nextLabel}</span>
              </button>
            )}
            <motion.div
              ref={sheet}
              // Mounted for as long as it takes to roll back.
              exit={{ opacity: 1, transition: { duration: unrolls ? stretchCloseMs() / 1000 : 0 } }}
              data-trade-window="" className="glass pointer-events-auto flex max-h-full w-full max-w-[122rem] flex-col lg:h-full rounded-[calc(28px*var(--rk))]"
              style={{
                borderColor: `rgb(${OUTCOME_COLOR[trade.outcome]} / 0.45)`,
                boxShadow: `var(--shadow-panel), 0 0 60px -16px rgb(${OUTCOME_COLOR[trade.outcome]} / 0.5)`,
                // A reading surface, not a window: the board behind this panel
                // was bleeding through the explanation text.
                background: 'color-mix(in srgb, var(--bg-raised) 97%, transparent)',
                // At 97% solid a blur of the board behind it cannot be seen, and it was done again for the whole window with every
                // frame the wallpaper moved, or this scrolled.
                backdropFilter: 'none',
              }}
            >
              {/* What it is and how it ended: fixed above, while the rest scrolls inside the window. */}
              <header className="flex flex-wrap items-center gap-x-5 gap-y-2 border-b py-3.5 pl-6 pr-4" style={{ borderColor: 'var(--glass-stroke)' }} data-trade-header>
                <div className="min-w-0 flex-1">
                  <h2 className="flex flex-wrap items-center gap-2 text-[18px] font-semibold tracking-tight">
                    {setupName(trade)}
                    <span className="text-[13px] font-medium" style={{ color: 'var(--text-dim)' }}>{trade.direction === 'Long' ? '↗ Long' : '↘ Short'} · {trade.instrument}</span>
                    {trade.quick_log && (
                      <span data-quick-badge className="rounded-full border px-2.5 py-0.5 text-[11px] font-medium"
                        style={{ borderColor: 'rgb(var(--amber) / 0.5)', color: 'rgb(var(--amber))' }}
                        title="Saved through Log it fast, past the form's minimums. Edit to finish it — the mark clears once it meets them.">
                        Quick log
                      </span>
                    )}
                  </h2>
                  <p className="mt-0.5 text-[12px]" style={{ color: 'var(--text-dim)' }}>
                    {[tradeWhen(trade), trade.session + (trade.macro_time ? ' · macro' : ''), accountsText(trade), trade.reason !== setupName(trade) ? trade.reason : null].filter(Boolean).join(' · ')}
                  </p>
                </div>
                <div className="text-right" data-trade-result>
                  {trade.r_multiple != null && <div className="text-[26px] font-semibold leading-none tracking-tight tabular-nums" style={{ color: `rgb(${OUTCOME_COLOR[trade.outcome]})` }}>{tradeR(trade.r_multiple)}</div>}
                  <div className="mt-1 text-[12px] font-medium" style={{ color: `rgb(${OUTCOME_COLOR[trade.outcome]})` }}>{outcomeLabel(trade)}</div>
                </div>
                {v2 ? <V2GradeBlock trade={trade} /> : <><GradeBadge
                  // The frozen grade, as a percentage: what this trade was
                  // given under its own rubric, not today's re-computation.
                  total={trade.checklist_score}
                  max={100}
                  letter={trade.grade_letter}
                  size="md"
                  triggerFired={trade.trigger_fired}
                />
                <V2Mark t={trade} /></>}
                <motion.button
                  type="button"
                  aria-label="Close"
                  title="Close (Esc)"
                  data-panel-close
                  onClick={onClose}
                  whileHover={{ scale: 1.06 }}
                  whileTap={{ scale: 0.94 }}
                  transition={spring}
                  className="grid size-9 shrink-0 place-items-center rounded-full border"
                  style={{ color: 'var(--text-dim)', borderColor: 'var(--glass-stroke)', background: 'var(--glass-fill)' }}
                >
                  <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden>
                    <path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                  </svg>
                </motion.button>
              </header>

              {/* The panel holds still and its words scroll inside it: scrolling itself, it left its glass behind. */}
              <FitScale className="min-h-0 flex-1 overflow-y-auto" data-window-scroll="">
              <motion.div
                initial={unrolls ? false : { opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}
                transition={{ ...spring, delay: 0.06 }}
                className="grid items-start gap-5 px-6 py-4 lg:min-h-full lg:grid-cols-2 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1.75fr)]"
              >
                {/* Left: what you saw and what you wrote. */}
                <div className="@container flex min-w-0 flex-col gap-4 self-stretch" data-trade-left>
                  {/* Entry, stop and target live on the chart rather than in the
                      form, so the chart has to be openable. */}
                  {trade.screenshot_path ? (
                    <ChartImage key={trade.screenshot_path} path={trade.screenshot_path}
                      onZoom={() => setGalleryAt(0)} />
                  ) : (
                    <div data-no-chart className="grid h-40 place-items-center rounded-[calc(14px*var(--rk))] text-[12.5px]"
                      style={{ background: 'var(--letterbox)', color: 'var(--text-faint)' }}>
                      No chart — logged fast. Edit the trade to add one.
                    </div>
                  )}
                  <TradeWords trade={trade} />
                  <div>
                    <div className="mb-2 text-[12.5px] font-semibold">Charts</div>
                    <ShotGallery tradeId={trade.id} onOpen={(i) => setGalleryAt(i)} />
                  </div>
                  <div className="[&>*]:!mt-0"><History tradeId={trade.id} /></div>
                </div>

                {/* Right: how it was graded, decided and ended. */}
                <div className="min-w-0" data-trade-right>
                {v2 ? <V2Summary trade={trade} plan={plan} onChanged={onChanged} words={false} split extra={checks} /> : <>
                {/* An older trade: graded on the checklist, kept as it was. */}
                <p data-legacy-banner className="mb-4 rounded-[calc(14px*var(--rk))] border px-4 py-2.5 text-[12px] leading-snug"
                  style={{ borderColor: 'var(--glass-stroke)', background: 'var(--glass-fill)', color: 'var(--text-dim)' }}>
                  <b style={{ color: 'var(--text)' }}>Legacy · checklist rubric {trade.rubric_version}</b> — logged before Signature Grade, graded on the
                  {' '}100-point checklist below. Kept as it was; its grade is never mixed with the Signature Grade&rsquo;s in the stats.
                </p>

                {/* Rubric 2's gates, stated where they failed. A trade graded
                    before they existed was never held to them. */}
                {trade.rubric_version >= GATES_SINCE && gradeUnder(trade.rubric_version, trade).caps.some((c) => c.id === 'model') && (
                  <p data-gate-failed
                    className="mb-3 rounded-[calc(14px*var(--rk))] px-4 py-2.5 text-[12px] font-semibold leading-snug"
                    style={{ color: 'rgb(var(--outcome-loss))', background: 'rgb(var(--outcome-loss) / 0.10)' }}>
                    {MODEL_GATE_MESSAGE}
                  </p>
                )}

                {/* The plan's hardest rule, stated where it was broken. The
                    0/20 on Phase 3 below says the same thing, but only if you
                    already know what Phase 3 is for. */}
                {trade.outcome !== 'Not taken' && !trade.trigger_fired && (
                  <p
                    className="mb-5 rounded-[calc(14px*var(--rk))] px-4 py-2.5 text-[12px] leading-snug"
                    style={{
                      color: 'rgb(var(--outcome-loss))',
                      background: 'rgb(var(--outcome-loss) / 0.10)',
                      border: '1px solid rgb(var(--outcome-loss) / 0.30)',
                    }}
                  >
                    Phase 3 never fired on this one. By the plan, this entry does not exist.
                  </p>
                )}

                {/* What went wrong, at reading size, where the trade is read
                    (it used to be a 9px chip on the board card). */}
                {trade.mistake_tags.length > 0 && (
                  <div data-detail-mistakes className="mb-5 rounded-[calc(14px*var(--rk))] px-4 py-3"
                    style={{ background: 'rgb(var(--outcome-loss) / 0.08)', border: '1px solid rgb(var(--outcome-loss) / 0.30)' }}>
                    <div className="mb-2 text-[10.5px] font-semibold uppercase tracking-[0.08em]" style={{ color: 'rgb(var(--outcome-loss))' }}>
                      What went wrong
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {trade.mistake_tags.map((m) => (
                        <span key={m} className="rounded-full px-3 py-1 text-[12.5px] font-medium"
                          style={{ color: 'rgb(var(--outcome-loss))', background: 'rgb(var(--outcome-loss) / 0.10)', border: '1px solid rgb(var(--outcome-loss) / 0.35)' }}>
                          {m}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {/* Only what was actually true. A wall of eleven greyed-out
                    rows tells you nothing; the ones you ticked do. */}
                {CONTEXT_FLAG_LIST.some((flag) => trade[flag.key]) && (
                <div className="mb-3 flex flex-wrap gap-x-4 gap-y-2">
                  {CONTEXT_FLAG_LIST.filter((flag) => trade[flag.key]).map((flag) => (
                    <Check key={flag.key} on label={flag.label} />
                  ))}
                </div>
                )}

                {/*
                  The whole checklist, ticked and unticked alike.
                  Context flags above show only what was true because absence
                  there means nothing — here the missing points ARE the
                  diagnosis, so a blank row has to be visible.
                */}
                <div className="mb-3 grid gap-3 sm:grid-cols-3">
                  {CHECKLIST_PHASES.map((phase) => {
                    const tier = SWEEP_TIER_SPEC[trade.sweep_tier ?? 'none'];
                    const earned = phase.items.reduce((n, i) => n + (i.kind === 'tier'
                      ? tier.points : trade[i.key] === true ? i.points : 0), 0);
                    // Points that were on the table on this trade, not in the plan.
                    // Only a box that can be N/A ever leaves the denominator.
                    const possible = phase.items.reduce((n, i) => n + (
                      i.kind === 'box' && trade[i.key] === null && !GATE_KEYS.includes(i.key) ? 0 : i.points), 0);
                    return (
                      <Group key={phase.phase}>
                        <div className="flex items-baseline justify-between gap-3 pb-1 pt-1.5">
                          <span className="text-[10px] uppercase tracking-[0.08em]" style={{ color: 'var(--text-faint)' }}>
                            {phase.phase}
                          </span>
                          <span className="tabular-nums text-[10px]" style={{ color: 'var(--text-dim)' }}>
                            {earned}/{possible}
                          </span>
                        </div>
                        <div className="flex flex-col gap-1.5 pb-2 pt-1">
                          {phase.items.map((item) => (item.kind === 'tier' ? (
                            <Check key={item.key} data-sweep={trade.sweep_tier ?? 'unanswered'} unknown
                              on={trade.sweep_tier === 'major' || trade.sweep_tier === 'minor' ? true
                                : trade.sweep_tier === 'none' ? false : null}
                              label={trade.sweep_tier
                                ? `Sweep: ${SWEEP_TIER_SPEC[trade.sweep_tier].label} (${SWEEP_TIER_SPEC[trade.sweep_tier].points})`
                                : 'Sweep: not recorded'} />
                          ) : (
                            <Check key={item.key} on={trade[item.key]} label={item.label}
                              unknown={GATE_KEYS.includes(item.key)} />
                          )))}
                        </div>
                      </Group>
                    );
                  })}
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <Group>
                    <Row
                      label="Account"
                      value={accountsText(trade)}
                    />
                    <Row
                      label="Stage"
                      value={trade.status + (trade.graded_post_hoc ? ' · graded after the fact' : ' · graded at entry')}
                    />
                    <Row label="Setup" value={setupName(trade)} />
                    <Row label="HTF bias" value={trade.htf_bias} />
                    <Row label="Premium / discount" value={trade.premium_discount} />
                    <Row label="Target" value={trade.target_type} />
                    {/* Targets and management (021): only what was answered. */}
                    {trade.target_hit != null && <Row label="Target hit" value={trade.target_hit ? 'Yes' : 'No'} />}
                    {trade.target_fresh != null && <Row label="Target untouched" value={trade.target_fresh ? 'Yes' : 'No'} />}
                    {trade.opposite_taken != null && <Row label="Other side taken" value={trade.opposite_taken ? 'Yes' : 'No'} />}
                    {trade.mgmt_plan && (
                      <Row label="Plan" value={`Plan ${trade.mgmt_plan}${trade.partial_at ? ` · partial at ${trade.partial_at}` : ''}`} />
                    )}
                    {trade.mfe_r != null && <Row label="Max R reached" value={`${trade.mfe_r}R`} />}
                    {/* Rubric 4 (trial): only on trades that answered it. */}
                    {TRIAL_RUBRIC != null && trialEventOf(trade) !== 'unrecorded' && (
                      <>
                        {trade.sweep_level && (
                          <Row label="Swept level" value={trade.sweep_level
                            + (trade.sweep_futures_confirmed === true ? ' · futures ✓'
                              : trade.sweep_futures_confirmed === false ? ' · not on futures' : '')} />
                        )}
                        {trade.htf_delivery && <Row label="HTF delivery" value={trade.htf_delivery} />}
                        <Row label={`Rubric ${TRIAL_RUBRIC} (trial)`} value={(() => {
                          const g = gradeUnder(TRIAL_RUBRIC, trade);
                          return <span data-trial-grade={g.letter}>{g.letter} · {g.score}%</span>;
                        })()} />
                      </>
                    )}
                    <Row label="Entry / TP / SL"
                      value={`${trade.entry_price ?? '—'} · ${trade.take_profit ?? '—'} · ${trade.stop_loss ?? '—'}`} />
                  </Group>
                  <Group>
                    {/*
                      Tri-state, rendered as three states. Collapsing null to
                      "No" here would put a claim on the record that was never
                      made — the same bug as the form defaulting it to "Yes",
                      just pointing the other way.
                    */}
                    <Row
                      label="Said rules followed"
                      value={
                        <span
                          style={{
                            color: trade.followed_rules === null ? 'var(--text-faint)'
                              : trade.followed_rules ? 'rgb(var(--outcome-win))'
                              : 'rgb(var(--outcome-loss))',
                          }}
                        >
                          {trade.followed_rules === null ? 'Unanswered' : trade.followed_rules ? 'Yes' : 'No'}
                        </span>
                      }
                    />
                    {/* What the checklist says, which is what the stats use. */}
                    <Row
                      label="Checklist says"
                      value={
                        <span style={{
                          color: derivedAdherence(trade) ? 'rgb(var(--outcome-win))' : 'rgb(var(--outcome-loss))',
                        }}>
                          {derivedAdherence(trade) ? 'Rules followed' : 'Rule broken'}
                        </span>
                      }
                    />
                    {/* The grade you gave it before vs. after. Disagreement is
                        the point — see the grade-honesty panel in Stats. */}
                    <Row
                      label="Re-grade, honestly"
                      value={trade.regrade ? `${trade.grade_letter} → ${trade.regrade}` : '—'}
                    />
                    <Row
                      label="Mistakes"
                      value={trade.mistake_tags.length ? trade.mistake_tags.join(', ') : (trade.mistake_tag ?? '—')}
                    />
                    <Row
                      label="What worked"
                      value={trade.worked_tags.length ? trade.worked_tags.join(', ') : '—'}
                    />
                    <Row
                      label="Plan"
                      value={plan == null ? '—' : (
                        <span data-plan={plan.status} style={{
                          color: plan.status === 'in' ? 'rgb(var(--outcome-win))' : plan.status === 'off' ? 'rgb(var(--amber))' : 'var(--text-faint)',
                        }}>
                          {PLAN_LABEL[plan.status]}
                          {plan.status === 'off' && ` — ${plan.diffs.join('; ')}`}
                          {plan.status === 'in' && ` — ${plan.agreed.join(', ')}`}
                          {plan.status === 'none' && ' — no chart prep that morning, or nothing in it to compare'}
                        </span>
                      )}
                    />
                    <Row
                      label="What the market did"
                      value={(trade.market_tags ?? []).length ? trade.market_tags.join(', ') : '—'}
                    />
                    <Row label="Contracts / P&L / stop"
                      value={`${trade.contracts ?? '—'} · ${
                        recordedAll(trade) == null
                          ? '—'
                          : `${recordedAll(trade)! < 0 ? '−' : ''}$${Math.abs(recordedAll(trade)!).toFixed(2)}`
                      } · ${trade.stop_points ?? '—'}pt`} />
                  </Group>
                </div>

                {/* A setup you passed on still costs something. The plan calls
                    this its most important sheet. */}
                {trade.outcome === 'Not taken' && (
                  <div className="mt-3">
                    <Group>
                      <Row label="Why it was skipped" value={trade.skip_reason ?? '—'} />
                      <Row
                        label="Would have hit TP"
                        value={trade.would_have_hit_tp == null ? 'Unchecked' : trade.would_have_hit_tp ? 'Yes' : 'No'}
                      />
                      <Row
                        label="R left on the table"
                        value={
                          trade.r_left_on_table == null ? '—' : (
                            <span
                              className="tabular-nums"
                              style={{ color: trade.r_left_on_table > 0 ? 'rgb(var(--outcome-loss))' : undefined }}
                            >
                              {signed(trade.r_left_on_table, 1)}R
                            </span>
                          )
                        }
                      />
                    </Group>
                  </div>
                )}

                <div className="mt-3">{checks}</div>
                </>}

                </div>
              </motion.div>
              </FitScale>

              {/* What you can do with it, always in reach. */}
              <footer className="flex flex-wrap items-center gap-3 border-t px-6 py-3" style={{ borderColor: 'var(--glass-stroke)' }} data-trade-actions>
                  <AnimatePresence mode="wait">
                    {settling ? (
                      <motion.div key="settle" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, transition: exitQuick }} transition={spring} className="flex flex-1 flex-wrap items-center gap-3">
                        <div className="w-44"><Select value={outcome} onChange={setOutcome} options={OUTCOMES} /></div>
                        <Input
                          type="number" step="0.1" placeholder="R multiple" value={rMultiple}
                          onChange={(e) => setRMultiple(e.target.value)}
                          accent="var(--outcome-win)"
                          className="w-32"
                        />
                        <Button variant="primary" accent="var(--outcome-win)" onClick={settle} disabled={busy}>
                          {busy ? 'Saving…' : 'Save'}
                        </Button>
                        <Button onClick={() => setSettling(false)}>Cancel</Button>
                      </motion.div>
                    ) : (
                      <motion.div key="actions" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, transition: exitQuick }} transition={spring} className="flex flex-1 flex-wrap items-center gap-3">
                        {v2 ? (
                          <a href={`/new?edit=${trade.id}`} className="outline-none" data-open-step2><Button tabIndex={-1}>Open Step 2</Button></a>
                        ) : <Button onClick={() => setSettling(true)}>Settle outcome</Button>}
                        <a href={`/new?edit=${trade.id}`} className="outline-none">
                          <Button tabIndex={-1}>Edit</Button>
                        </a>
                        <a href={`/trade/${trade.id}`} className="outline-none" data-full-page>
                          <Button tabIndex={-1}>Full page</Button>
                        </a>
                        <Button onClick={duplicate} disabled={busy}>Duplicate</Button>
                        <div className="ml-auto">
                          <Button variant="danger" data-delete-trade onClick={() => setDeleting(true)}>Delete…</Button>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
              </footer>
            </motion.div>
          </div>

          <TradeGallery trade={galleryAt != null ? { id: trade.id, title: `${trade.date.slice(0, 10)} · ${setupName(trade)} ${trade.direction === 'Long' ? '↗' : '↘'}${trade.r_multiple != null ? ` · ${tradeR(trade.r_multiple)}` : ''}`, shots } : null}
            index={galleryAt ?? 0} onIndex={setGalleryAt} onClose={() => setGalleryAt(null)} onTrade={onStep} prevLabel={prevLabel} nextLabel={nextLabel} />
          <DeleteTradeDialog trade={trade} open={deleting} onClose={() => setDeleting(false)} onDone={deleted} />
        </>
      )}
    </AnimatePresence>
  );
}

/**
 * The chart in the panel: the card's small copy at once, a panel-sized copy
 * over it as soon as it is decoded.
 *
 * Cards show a card-sized copy (db/thumbs.ts), so the full image is not
 * already in memory when a trade opens. Loading and decoding it in the
 * middle of the panel's opening animation dropped frames; the small copy is
 * already there, and the full one replaces it once it is decoded AND the
 * panel has finished opening — swapped, not faded: an animated layer holding
 * a full-size capture had to be re-rastered on every frame of the opening.
 * At panel size the two look nearly the same; the swap reads as a sharpen.
 * (The card starts fetching the full image on hover.)
 */
function ChartImage({ path, onZoom }: { path: string; onZoom: () => void }) {
  // Panel-sized, not the original: a 1600px copy is sharp at this size even
  // on a high-DPI screen and decodes in a fraction of the time. The original
  // is what the zoom (lightbox) opens.
  const full = `/api/screenshots/${path}?w=1600`;
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let alive = true;
    const img = new Image();
    img.src = full;
    const decoded = img.decode().catch(() => {});
    const opened = new Promise((r) => setTimeout(r, 760));
    void Promise.all([decoded, opened]).then(() => { if (alive) setReady(true); });
    return () => { alive = false; };
  }, [full]);
  return (
    <div className="relative cursor-zoom-in overflow-hidden lg:min-h-[11rem] lg:max-h-[56.25cqw] lg:flex-1 rounded-[calc(14px*var(--rk))]" onClick={onZoom} style={{ background: 'var(--letterbox)' }}>
      <img src={`/api/screenshots/${path}?w=720`} alt="Chart — click to zoom" className="max-h-[52vh] w-full object-contain lg:absolute lg:inset-0 lg:h-full lg:max-h-none" />
      {ready && (
        <img src={full} alt="" aria-hidden className="absolute inset-0 size-full object-contain" />
      )}
    </div>
  );
}
