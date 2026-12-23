'use client';
import { GlassStrip } from '@/components/glass/GlassStrip';
import { TradeAccounts } from '@/components/accounts/TradeAccounts';
import { accountsText, pnlAll } from '@/lib/tradeCopies';
import { gradeCustom } from '@/lib/customRubric';
import { signed } from '@/lib/signed';
import { BarButton, type BarKind } from '@/components/ui/BarButton';

import { V2Summary } from '@/components/whiteboard/V2Summary';
import { setupName, onDecisionForm, V2_LETTER_OF, gradeV2, isRubricV2 } from '@/lib/decision';
import { InTitleBar, MergedHeader, useMergedHeader } from '@/components/shell/TitleSlot';
import { useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import { usePreferences } from '@/components/shell/PreferencesProvider';
import { SETTINGS_TOGGLE } from '@/components/shell/Shortcuts';
import { OPEN_TRADE_KEY } from '@/components/stats/OpenOnBoard';
import { ShotGallery } from '@/components/whiteboard/ShotGallery';
import { EntryLine } from './EntryLine';
import { OUTCOME_COLOR } from '@/components/whiteboard/TradeNode';
import { outcomeLabel, CONTEXT_FLAG_LIST, SWEEP_TIER_SPEC } from '@/lib/domain';
import { PLAN_LABEL, type PlanMatch } from '@/lib/planMatch';
import { tradeWhen } from '@/lib/when';
import { navigate } from '@/lib/nav';
import { springSoft } from '@/lib/motion';
import type { Bar, ExecutionRow, TradeMetrics } from '@/lib/executions';
import type { Trade } from '@/lib/types';
import { TradeChart } from './TradeChart';
import { ExecutionsCard } from './ExecutionsCard';
import { ShareTradeButton } from '@/components/share/ShareButton';
import { TradeTags } from './TradeTags';

const usd = (v: number | null, sign = true) => (v == null ? '—'
  : `${sign ? (v < 0 ? '−' : v > 0 ? '+' : '') : ''}$${Math.abs(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const rr = (v: number | null, dp = 2) => (v == null ? '—' : `${signed(v, dp)}R`);
const held = (m: number | null) => (m == null ? '—' : m < 1 ? `${Math.round(m * 60)}s` : m < 60 ? `${Math.round(m)} min` : `${Math.floor(m / 60)}h ${Math.round(m % 60)}m`);
const tone = (v: number | null | undefined) => (v == null || v === 0 ? 'var(--text)' : v > 0 ? 'rgb(var(--outcome-win))' : 'rgb(var(--outcome-loss))');

export interface TradeViewProps {
  trade: Trade;
  exec: ExecutionRow | null;
  bars: { bars: Bar[]; source_name: string | null } | null;
  plan: PlanMatch;
  /** Rules broken: checked by the computer (auto) or said by you (self). */
  broken: Array<{ short: string; text: string; source: 'auto' | 'self' }>;
  prev: string | null;
  next: string | null;
  metrics: TradeMetrics;
  excursion: { mfePoints: number; maePoints: number } | null;
  entryAt: string | null;
  /** Study notes this trade is an example in. */
  studyNotes: Array<{ id: string; title: string; kind: string; role: string }>;
  /** R from entry/stop/target lines drawn on a screenshot, when there is one. */
  drawnR?: number | null;
  /** Tilt flags on this trade (Analytics → Tilt): fast, sized up, after two losses. */
  tilt?: string[];
}

/** "A · 6/8 · Signature Grade", or the same on a rubric of your own. */
function decisionGradeText(t: Trade): string {
  const letter = V2_LETTER_OF(t.grade_letter);
  if (!t.rubric_record) return `${letter ?? 'No trade'} · ${gradeV2(t).total}/8 · Signature Grade`;
  const g = gradeCustom(t.rubric_record.definition, t.rubric_record.answers, t.planned_rr);
  return `${letter ?? 'Unfinished'} · ${g.total}/${g.max} · ${t.rubric_record.name}`;
}

/** The trade page (app/trade/[id]). Which sections show is in Settings → Trade page. */
export function TradeView(p: TradeViewProps) {
  const { trade: t, metrics: m } = p;
  const router = useRouter();
  const { prefs } = usePreferences();
  const merged = useMergedHeader();
  const on = prefs.tradeSections;
  const v2 = onDecisionForm(t);

  // ← and → walk through trades in the order they were taken; E edits.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.metaKey || e.ctrlKey || e.altKey || (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)))) return;
      if (e.key === 'ArrowLeft' && p.prev) navigate(`/trade/${p.prev}`);
      else if (e.key === 'ArrowRight' && p.next) navigate(`/trade/${p.next}`);
      else if (e.key.toLowerCase() === 'e') navigate(`/new?edit=${t.id}`);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [p.prev, p.next, t.id]);

  // A trade logged from an execution finds it on its own (Settings → Executions import).
  useEffect(() => {
    if (!prefs.importAutoLink || p.exec || t.undated) return;
    void fetch('/api/executions/autolink', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ window: prefs.importWindow, overwrite: prefs.importOverwrite, pnlAfterFees: prefs.importPnlAfterFees }),
    }).then((r) => r.json()).then((j: { linked?: number }) => { if (j.linked) router.refresh(); }).catch(() => {});
  }, [prefs.importAutoLink, prefs.importWindow, prefs.importOverwrite, prefs.importPnlAfterFees, p.exec, t.undated, router]);

  // On several accounts: the money of all of them, as Home counts it.
  const money = t.copies?.length ? pnlAll(t) : m.net;
  const outcomeColor = `rgb(${OUTCOME_COLOR[t.outcome]})`;
  const flags = CONTEXT_FLAG_LIST.filter((f) => (t as unknown as Record<string, unknown>)[f.key] === true);
  const mfeR = t.mfe_r ?? (p.excursion && t.stop_points ? p.excursion.mfePoints / t.stop_points : null);
  const maeR = t.mae_r ?? (p.excursion && t.stop_points ? -p.excursion.maePoints / t.stop_points : null);
  const openOnBoard = () => { try { window.sessionStorage.setItem(OPEN_TRADE_KEY, t.id); } catch { /* fine */ } navigate('/'); };

  return (
    <div className="mx-auto w-full max-w-[var(--page-wide)] px-6 pb-24 pt-4" data-trade-page={t.id}>
      {/* Header: its own row with top tabs; in the title bar with the side rail (the chips and the result stay here). */}
      <InTitleBar
        merged={<MergedHeader data="trade" title={<>{setupName(t)} {t.direction === 'Long' ? '↗' : '↘'} <span style={{ color: 'var(--text-faint)' }}>· {t.instrument}</span></>}
          sub={tradeWhen(t, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}>
          <GlassStrip className="mr-[3px] flex gap-2">
          <NavArrow href={p.prev} label="Previous trade (←)">←</NavArrow>
          <NavArrow href={p.next} label="Next trade (→)">→</NavArrow>
          

            <HeadButton onClick={() => navigate(`/new?edit=${t.id}`)} title="Edit (E)">Edit</HeadButton>
            <HeadButton onClick={openOnBoard}>On the board</HeadButton>
            <ShareTradeButton id={t.id} />
            <HeadButton kind="window" onClick={() => window.dispatchEvent(new CustomEvent(SETTINGS_TOGGLE, { detail: { cat: 'trades' } }))}>Customize</HeadButton>
          </GlassStrip>
        </MergedHeader>}
        inline={<>
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="mb-1 flex items-center gap-2 text-[11px]" style={{ color: 'var(--text-faint)' }}>
            <GlassStrip className="ml-[3px] mr-[3px] flex items-center gap-2">
              <NavArrow href={p.prev} label="Previous trade (←)">←</NavArrow>
              <NavArrow href={p.next} label="Next trade (→)">→</NavArrow>
            </GlassStrip>
            <span>{tradeWhen(t, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
          </div>
          <h1 className="truncate text-[24px] font-semibold tracking-tight">
            {setupName(t)} {t.direction === 'Long' ? '↗' : '↘'} <span style={{ color: 'var(--text-faint)' }}>· {t.instrument}</span>
          </h1>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <Chip>{accountsText(t)}</Chip>
            <Chip color={outcomeColor}>{outcomeLabel(t)}</Chip>
            <Chip>{v2 ? decisionGradeText(t) : <>Grade {t.grade_letter ?? '—'}{t.graded_post_hoc ? ' · after the fact' : ''} · legacy checklist</>}</Chip>
            <Chip>{t.session}</Chip>
            {t.status !== 'Settled' && <Chip>{t.status}</Chip>}
          </div>
        </div>
        <div className="text-right">
          <div className="text-[40px] font-semibold leading-none tracking-tight tabular-nums" style={{ color: tone(t.r_multiple) }}>{rr(t.r_multiple)}</div>
          <div className="mt-1 text-[14px] font-medium tabular-nums" style={{ color: tone(money) }} data-money="">{usd(money)}</div>
          <div className="mt-3 flex justify-end"><GlassStrip className="mr-[3px] flex gap-2">
            <HeadButton onClick={() => navigate(`/new?edit=${t.id}`)} title="Edit (E)">Edit</HeadButton>
            <HeadButton onClick={openOnBoard}>On the board</HeadButton>
            <ShareTradeButton id={t.id} />
            <HeadButton kind="window" onClick={() => window.dispatchEvent(new CustomEvent(SETTINGS_TOGGLE, { detail: { cat: 'trades' } }))}>Customize</HeadButton>
          </GlassStrip></div>
        </div>
      </div>

        </>} />
      {merged && (
        <div className="flex flex-wrap items-start justify-between gap-4" data-trade-head>
          <div className="min-w-0">
          <div className="flex flex-wrap gap-1.5">
            <Chip>{accountsText(t)}</Chip>
            <Chip color={outcomeColor}>{outcomeLabel(t)}</Chip>
            <Chip>{v2 ? decisionGradeText(t) : <>Grade {t.grade_letter ?? '—'}{t.graded_post_hoc ? ' · after the fact' : ''} · legacy checklist</>}</Chip>
            <Chip>{t.session}</Chip>
            {t.status !== 'Settled' && <Chip>{t.status}</Chip>}
          </div>
          </div>
          <div className="text-right">
          <div className="text-[40px] font-semibold leading-none tracking-tight tabular-nums" style={{ color: tone(t.r_multiple) }}>{rr(t.r_multiple)}</div>
          <div className="mt-1 text-[14px] font-medium tabular-nums" style={{ color: tone(money) }} data-money="">{usd(money)}</div>
          </div>
        </div>
      )}

      <div className="mt-6 grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          {on.metrics && (
            <Card title="The numbers">
              <div className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4" data-trade-metrics>
                <Metric label="Planned" value={m.plannedR != null ? `${m.plannedR.toFixed(2)}R` : p.drawnR != null ? `${p.drawnR.toFixed(2)}R` : '—'}
                  sub={m.plannedR == null && p.drawnR != null ? 'from your drawing' : undefined}
                  hint="Target distance over stop distance, from the prices on the trade — or from the lines drawn on its chart." />
                <Metric label="Actual" value={rr(m.actualR)} color={tone(m.actualR)} />
                <Metric label="Max run-up" value={rr(mfeR)} sub={p.excursion ? `${p.excursion.mfePoints} pts` : undefined} />
                <Metric label="Max drawdown" value={maeR == null ? '—' : rr(maeR)} sub={p.excursion ? `${p.excursion.maePoints} pts` : undefined} />
                <Metric label="Held" value={held(m.heldMinutes)} sub={t.entry_time && t.exit_time ? `${t.entry_time.slice(0, 5)} → ${t.exit_time.slice(0, 5)}` : undefined} />
                <Metric label="Size" value={t.contracts == null ? '—' : `${t.contracts} ${t.contracts === 1 ? 'contract' : 'contracts'}`}
                  sub={t.entry_price != null ? `${t.entry_price}${t.exit_price != null ? ` → ${t.exit_price}` : ''}` : undefined} />
                <Metric label="Fees" value={usd(m.fees, false)} money sub={m.feeShare != null ? `${(m.feeShare * 100).toFixed(1)}% of the gross` : undefined} />
                <Metric label="Return on risk" value={m.returnOnRisk == null ? '—' : `${(m.returnOnRisk * 100).toFixed(0)}%`}
                  sub={t.risk_dollars ? `on ${usd(t.risk_dollars, false)} risked` : undefined} color={tone(m.returnOnRisk)} />
              </div>
            </Card>
          )}

          {/* Signature Grade: the grade row by row and how it is measured, the decision, the outcome step, the tags. */}
          {v2 && <Card title={t.rubric_record?.name ?? 'Signature Grade'}><V2Summary trade={t} plan={p.plan} /></Card>}

          {on.chart && (
            <Card title="Chart" note={p.bars?.source_name ?? 'From a local price file'}>
              <TradeChart tradeId={t.id} bars={p.bars?.bars ?? null} trade={t} exec={p.exec} pad={prefs.chartPad} zone={prefs.importZone} />
            </Card>
          )}

          {on.executions && (
            <Card title="Executions" note={p.exec ? [p.exec.platform, p.exec.account_name].filter(Boolean).join(' · ') : undefined}>
              <ExecutionsCard trade={t} exec={p.exec} />
            </Card>
          )}

          {on.shots && (
            <Card title="Screenshots"><ShotGallery tradeId={t.id} title={`${t.date.slice(0, 10)} · ${setupName(t)} ${t.direction === 'Long' ? '↗' : '↘'}`} /></Card>
          )}

          {t.screenshot_path && (
            <Card title="Entry candle" note="for Blind Re-grade"><EntryLine tradeId={t.id} shot={t.screenshot_path} initial={t.entry_line_x ?? null} /></Card>
          )}
        </div>

        <div className="space-y-4">
          <TradeAccounts key={t.id} trade={t} frame={(body) => <Card title="Accounts">{body}</Card>} />
          {on.chips && !v2 && (
            <Card title="Plan and confluences">
              <div className="space-y-3" data-trade-chips>
                <div>
                  <Chip color={p.plan.status === 'in' ? 'rgb(var(--outcome-win))' : p.plan.status === 'off' ? 'rgb(var(--outcome-loss))' : undefined}>
                    {PLAN_LABEL[p.plan.status]}
                  </Chip>
                  {p.plan.diffs.length > 0 && <ul className="mt-1.5 space-y-0.5 text-[11.5px]" style={{ color: 'var(--text-dim)' }}>{p.plan.diffs.map((d) => <li key={d}>· {d}</li>)}</ul>}
                </div>
                <ChipRow label="Confluences" items={[
                  ...(t.sweep_tier ? [`Sweep: ${SWEEP_TIER_SPEC[t.sweep_tier].label.toLowerCase()}`] : []),
                  ...flags.map((f) => f.label),
                  ...(t.trigger_fired ? ['Inversion closed'] : []),
                ]} />
                <ChipRow label="Target" items={[t.target_type, ...(t.r_to_nearest_bucket ? [`${t.r_to_nearest_bucket}R to nearest`] : []), ...(t.opposing_htf_gap ? [t.opposing_htf_gap === 'None' ? 'No opposing gap' : `${t.opposing_htf_gap} gap in the way`] : []), ...(t.management ? [t.management] : []), ...(t.stop_placement ? [`Stop: ${t.stop_placement.toLowerCase()}`] : [])]} />
                <ChipRow label="Context" items={[t.htf_bias, t.premium_discount, t.reason].filter(Boolean) as string[]} />
                <ChipRow label="Worked" items={t.worked_tags} color="rgb(var(--outcome-win))" />
                <ChipRow label="Mistakes" items={t.mistake_tags} color="rgb(var(--outcome-loss))" />
                <ChipRow label="Market" items={t.market_tags} />
              </div>
            </Card>
          )}

          {on.rules && (
            <Card title="Your rules">
              {p.broken.length === 0
                ? <p className="text-[12px]" style={{ color: 'rgb(var(--outcome-win))' }}>Every rule the record can check was kept.</p>
                : <div className="flex flex-wrap gap-1.5" data-trade-broken>{p.broken.map((b) => (
                    <span key={b.short} title={b.text} className="inline-flex items-center gap-1.5 rounded-full border py-0.5 pl-2.5 pr-1 text-[11.5px]"
                      style={{ borderColor: 'rgb(var(--outcome-loss) / 0.35)', color: 'rgb(var(--outcome-loss))', background: 'rgb(var(--outcome-loss) / 0.06)' }}>
                      {b.short}
                      <span className="rounded-full px-1.5 text-[9px] font-semibold uppercase tracking-[0.06em]" data-break-source={b.source}
                        style={{ background: b.source === 'auto' ? 'rgb(var(--outcome-loss) / 0.14)' : 'var(--glass-fill-strong)', color: b.source === 'auto' ? 'rgb(var(--outcome-loss))' : 'var(--text-dim)' }}>
                        {b.source}
                      </span>
                    </span>
                  ))}</div>}
              {(p.tilt?.length ?? 0) > 0 && (
                <div className="mt-3" data-trade-tilt>
                  <div className="mb-1 text-[10px] uppercase tracking-[0.08em]" style={{ color: 'var(--text-faint)' }}>Tilt</div>
                  <div className="flex flex-wrap gap-1.5">{p.tilt!.map((b) => <Chip key={b} color="rgb(var(--outcome-loss))">{b}</Chip>)}</div>
                </div>
              )}
            </Card>
          )}

          <Card title="Your tags"><TradeTags tradeId={t.id} /></Card>

          {on.notes && (
            <Card title="Notes">
              <p className="whitespace-pre-wrap text-[12.5px] leading-relaxed">{t.explanation || <Faint>No explanation written.</Faint>}</p>
              {t.lesson && (
                <blockquote className="mt-3 border-l-2 pl-3 text-[12.5px] italic" style={{ borderColor: 'rgb(var(--accent) / 0.6)', color: 'var(--text-dim)' }}>{t.lesson}</blockquote>
              )}
              {p.studyNotes.length > 0 && (
                <div className="mt-3 flex flex-wrap items-center gap-1.5" data-trade-study>
                  <span className="text-[10.5px]" style={{ color: 'var(--text-faint)' }}>In the study room:</span>
                  {p.studyNotes.map((n) => (
                    <Link key={n.id} href="/study" title={n.role === 'counter' ? 'Where it failed' : 'An example'}>
                      <Chip color={n.role === 'counter' ? 'rgb(var(--outcome-loss))' : 'rgb(var(--accent))'}>{n.title || 'Untitled'}</Chip>
                    </Link>
                  ))}
                </div>
              )}
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}

function Card({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <motion.section initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={springSoft}
      className="glass rounded-[calc(20px*var(--rk))] px-5 py-4" data-card>
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h2 className="text-[11px] font-semibold uppercase tracking-[0.08em]" style={{ color: 'var(--text-faint)' }}>{title}</h2>
        {note && <span className="truncate text-[10.5px]" style={{ color: 'var(--text-faint)' }}>{note}</span>}
      </div>
      {children}
    </motion.section>
  );
}

function Metric({ label, value, sub, color, hint, money }: { label: string; value: string; sub?: string; color?: string; hint?: string; money?: boolean }) {
  return (
    <div title={hint}>
      <div className="text-[10px] uppercase tracking-[0.08em]" style={{ color: 'var(--text-faint)' }}>{label}</div>
      <div className="mt-1 text-[17px] font-semibold tabular-nums leading-tight" style={{ color: color ?? 'var(--text)' }} data-money={money ? '' : undefined}>{value}</div>
      {sub && <div className="mt-0.5 text-[10.5px] tabular-nums" style={{ color: 'var(--text-faint)' }}>{sub}</div>}
    </div>
  );
}

function Chip({ children, color }: { children: React.ReactNode; color?: string }) {
  return (
    <span className="inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium"
      style={{ borderColor: color ? `color-mix(in srgb, ${color} 35%, transparent)` : 'var(--glass-stroke)', color: color ?? 'var(--text-dim)', background: 'var(--glass-fill)' }}>
      {children}
    </span>
  );
}

function ChipRow({ label, items, color }: { label: string; items: readonly string[]; color?: string }) {
  if (!items.length) return null;
  return (
    <div>
      <div className="mb-1 text-[10px] uppercase tracking-[0.08em]" style={{ color: 'var(--text-faint)' }}>{label}</div>
      <div className="flex flex-wrap gap-1">{items.map((x) => <Chip key={x} color={color}>{x}</Chip>)}</div>
    </div>
  );
}

function NavArrow({ href, label, children }: { href: string | null; label: string; children: React.ReactNode }) {
  if (!href) return <span className="bar-ctl opacity-30" data-bar="icon">{children}</span>;
  return (
    <Link href={`/trade/${href}`} title={label} aria-label={label}
      className="bar-ctl" data-bar="icon">{children}</Link>
  );
}

function HeadButton({ children, onClick, title, kind = 'action' }: { children: React.ReactNode; onClick: () => void; title?: string; kind?: BarKind }) {
  return <BarButton kind={kind} onClick={onClick} title={title}>{children}</BarButton>;
}

const Faint = ({ children }: { children: React.ReactNode }) => <span style={{ color: 'var(--text-faint)' }}>{children}</span>;
