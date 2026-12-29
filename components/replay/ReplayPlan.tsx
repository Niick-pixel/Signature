'use client';
import { BarButton } from '@/components/ui/BarButton';
import { localizeNy } from '@/lib/localTime';

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Overlay } from '@/components/ui/Overlay';
import { Field, Input } from '@/components/ui/Field';
import { Segmented } from '@/components/ui/Segmented';
import { MultiSegmented } from '@/components/ui/MultiSegmented';
import { Button } from '@/components/ui/Button';
import { InfoBox } from '@/components/ui/InfoBox';
import { localDay } from '@/lib/day';
import { navigate } from '@/lib/nav';
import { usePreferences } from '@/components/shell/PreferencesProvider';
import {
  AUTO_NEWS_KILL, STANDING_ONLY, DAY_OUTCOMES, DAY_OUTCOME_LABEL, DRAW_SIDES, H4, MAJOR_SWING_HELP, MAX_ZONES, NEWS, NOTHING_TAKEN, OPEN_LOCATIONS, OPEN_REF_LABEL, SCENARIO_C,
  STANDING_KILLS, TAKEN_LEVELS, TODAY_KILLS, TOOK, TOOK_LABEL,
  CONFIRM_RULE, PLAN_PREFILL, blackoutLines, copiedGroups, copiedMissing, firstTargetPatch, killChips, killsPatch, nextNews, runnerPatch, withNewsKill, confirmText, copyPlan, copyScenarios, dayBias, dirLabel, drawLabel, drawLevelOptions, emptyContext, emptyScenarios,
  hiddenTaken, isLegacyMultiTarget, lockMissing, newsBlackouts, newsInWindow, newsList, noBiasCap, playedOf, readFlags, summaryLine, targetLeft, targetOptions,
  overnightOf, tidyScenarios, tookFromTrades, weekdayOf, withDirections, zoneOptions,
  type DayOutcome, type ReplayContext, type ReplayDay, type ReplayScenario, type ReplayScenarios, type Took,
} from '@/lib/replay';

/*
  Replay plans (048), the backtest twin of the morning check-in: a plan for
  each replay day built from taps only, locked before the first trade.
*/

export const REPLAY_CHANGED = 'signature:replay-changed';
export interface ReplayState { active: ReplayDay | null; last: ReplayDay | null; trades: Array<{ id: string; plan_scenario: string | null; decision: string | null; r: number | null }> }

/** The replay day being traded, the last one, and the active day's trades; refreshed on every change. */
export function useReplay(enabled = true): { state: ReplayState | null; reload: () => void } {
  const [state, setState] = useState<ReplayState | null>(null);
  const reload = useCallback(() => {
    void fetch('/api/replay').then((r) => (r.ok ? r.json() : null)).then(setState).catch(() => {});
  }, []);
  useEffect(() => {
    if (!enabled) return;
    reload();
    window.addEventListener(REPLAY_CHANGED, reload);
    return () => window.removeEventListener(REPLAY_CHANGED, reload);
  }, [enabled, reload]);
  return { state, reload };
}
const changed = () => window.dispatchEvent(new CustomEvent(REPLAY_CHANGED));
const faint = { color: 'var(--text-faint)' } as const;
const dim = { color: 'var(--text-dim)' } as const;
const fmtDate = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

/* ───────────────────────── a group of choices ───────────────────────── */

/**
 * One question, in the app's own controls: a Field label (lit with
 * "· required" until answered, as on New trade) over a Segmented row, or its
 * multi-select twin. The lit group — the one the number keys pick in — gets
 * a soft accent ring and shows its 1–n key range.
 */
export function Chips<T extends string>({ id, label, options, value, onChange, multi = false, max, focused, onFocus, labelFor, tone, hint, required, className = '', titleFor, copied = false, note, locked, aside }: {
  id: string; label: string; options: readonly T[]; value: T | T[] | null; onChange: (v: T | T[] | null) => void;
  multi?: boolean; max?: number; focused: boolean; onFocus: () => void; labelFor?: (v: T) => string;
  tone?: (v: T) => string | undefined; hint?: string; required?: boolean; className?: string; titleFor?: (v: T) => string | undefined;
  /** Copied from yesterday and not yet confirmed: dimmed, tagged, and counted as not done until the group is tapped. */
  copied?: boolean;
  /** A small grey line under the chips ("Hidden: taken pre-open — PDH"). */
  note?: ReactNode;
  /** Options picked by the plan itself (the red folder on a news morning): shown on, tagged, never let go by a tap. */
  locked?: { options: readonly T[]; tag: string };
  /** Small grey text beside the title ("vs PD range"). */
  aside?: ReactNode;
}) {
  const picked = multi ? (value as T[] | null) ?? [] : value != null ? [value as T] : [];
  // The key badge only on the group in focus: the keys act there and nowhere else.
  const n = Math.min(9, options.length);
  const keys = <span className={`rounded-[5px] border px-1 py-px text-[9.5px] font-medium tabular-nums ${focused ? '' : 'invisible'}`} title={`Keys 1–${n} select chips`} style={{ borderColor: 'var(--glass-stroke)', color: 'var(--text-faint)' }}>1–{n}</span>;
  const lockedSet = new Set<string>(locked?.options ?? []);
  const badge = <span className="flex items-center gap-1.5">
    {note && <span className="max-w-[16rem] truncate text-[10px] font-normal normal-case tracking-normal" style={{ color: 'var(--text-faint)' }} title={typeof note === 'string' ? note : undefined} data-hidden-note>{note}</span>}
    {aside && <span className="text-[10px] normal-case tracking-normal" style={{ color: 'var(--text-faint)' }} data-aside>{aside}</span>}
    {copied && <span className="rounded-full px-1.5 text-[9.5px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'rgb(var(--accent))', background: 'rgb(var(--accent) / 0.12)' }} data-copied-tag>copied</span>}
    {locked && locked.options.length > 0 && <span className="rounded-full px-1.5 text-[9.5px] font-semibold" style={{ color: 'rgb(var(--amber))', background: 'rgb(var(--amber) / 0.14)' }} data-auto-tag>{locked.tag}</span>}
    {keys}
  </span>;
  const label2 = (o: T) => labelFor?.(o) ?? o;
  return (
    // The group in focus lights its options, not a frame around the question (globals.css, [data-replay-group][data-focused]).
    <div data-replay-group={id} data-focused={focused ? '' : undefined} data-copied={copied || undefined} onMouseDown={onFocus} className={`rounded-[calc(18px*var(--rk))] p-1 ${className}`}
      style={copied ? { opacity: 0.55 } : undefined}>
      <Field quiet group label={multi ? `${label}${max ? ` · up to ${max}` : ' · any'}` : label} hint={hint} required={(required && !picked.length) || copied} badge={badge}>
        {multi ? (
          <MultiSegmented strong value={picked} onChange={(v) => onChange([...new Set([...v, ...picked.filter((x) => lockedSet.has(x))])] as T[])} options={options} max={max} labelFor={label2} accentFor={tone} titleFor={titleFor} />
        ) : (
          <Segmented strong value={(value as T | null) ?? ('' as T)} onChange={(v) => onChange(value === v ? null : v)} options={options} labelFor={label2} titleFor={titleFor ? (v) => titleFor(v) ?? '' : undefined} accentFor={tone ? (v) => tone(v) ?? 'var(--accent)' : undefined} />
        )}
      </Field>
    </div>
  );
}

const WIN = 'var(--outcome-win)';
const LOSS = 'var(--outcome-loss)';
const dirTone = (d: string) => (d === 'Long' ? WIN : LOSS);

/* ───────────────────────── the builder ───────────────────────── */

/**
 * "Plan replay day": one screen of chips. Number keys pick inside the
 * focused group, Tab and the arrows move between groups, Enter locks.
 * With `amend`, the same screen edits a locked day — saved beside the
 * original, and the day is flagged amended.
 */
type PlanShape = { context: ReplayContext; scenarios: ReplayScenarios };
/** The live session's plan, in the same builder (the morning check-in's Plan tab): today's date, saved to the day's prep. */
export type SessionMode = { day: string; start: PlanShape | null; last: PlanShape | null; onSave: (plan: PlanShape) => Promise<string | null> };
/**
 * A blind Replay session's plan (components/replay-session): the same builder, with no date on it. `timesDay` only
 * puts New York times on the trader's clock and is never shown; the session's own route locks the replay day.
 */
export type BlindMode = { label: string; timesDay: string; onSave: (plan: PlanShape) => Promise<string | null> };
type BuilderProps = { open: boolean; onClose: () => void; last: ReplayDay | null; amend?: ReplayDay | null; instrument?: string | null; onLocked?: (d: ReplayDay) => void; session?: SessionMode; blind?: BlindMode };

/** The two kinds of plan, told apart everywhere they show: a backtest's replay day, or today's live session. */
export const PLAN_KIND = {
  backtest: { label: 'Backtest plan', tone: 'var(--series-a)' },
  session: { label: 'Session plan · live', tone: 'var(--outcome-win)' },
} as const;
export function PlanKindBadge({ kind }: { kind: keyof typeof PLAN_KIND }) {
  const k = PLAN_KIND[kind];
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-[0.06em]" data-plan-kind={kind}
      style={{ color: `rgb(${k.tone})`, background: `rgb(${k.tone} / 0.12)`, border: `1px solid rgb(${k.tone} / 0.4)` }}>
      <span className="size-1.5 rounded-full" style={{ background: `rgb(${k.tone})` }} />{k.label}
    </span>
  );
}

/** The builder inside another window (the check-in's Plan tab), for the live session. */
export function SessionPlanBuilder({ session, onClose }: { session: SessionMode; onClose: () => void }) {
  return <BuilderBody open onClose={onClose} last={null} session={session} />;
}
/** The builder inside a blind Replay session: no date anywhere, locked through the session. */
/** `open` false: kept as it is but out of sight (the trader is reading the chart), and its keys let go. */
export function BlindPlanBuilder({ blind, onClose, open = true }: { blind: BlindMode; onClose: () => void; open?: boolean }) {
  return <BuilderBody open={open} onClose={onClose} last={null} blind={blind} />;
}
export function ReplayBuilder(props: BuilderProps) {
  return (
    <Overlay open={props.open} onClose={props.onClose} className="max-h-[calc(100dvh-2rem)] w-[min(86rem,calc(100vw-2rem))] max-w-full overflow-y-auto rounded-[calc(24px*var(--rk))] p-5" surface="color-mix(in srgb, var(--bg-raised) 96%, transparent)">
      {/* Mounted fresh on every opening: it starts from the next date and an empty (or the amended) plan. */}
      {props.open && <BuilderBody {...props} />}
    </Overlay>
  );
}

function BuilderBody({ open, onClose, last, amend, instrument, onLocked, session, blind }: BuilderProps) {
  const { prefs } = usePreferences();
  const sessionStart = session?.start ?? null;
  const start = useMemo(() => (sessionStart ? { context: sessionStart.context, scenarios: sessionStart.scenarios }
    : amend ? copyPlan({ context: amend.amended_context ?? amend.context, scenarios: amend.amended_scenarios ?? amend.scenarios }) : null), [sessionStart, amend]);
  // Today's calendar date by default (the day you sat the replay); the chart's own day can still be typed. A live session is today.
  const [date, setDate] = useState(() => (session ? session.day : blind ? blind.timesDay : amend ? amend.replay_date : localDay()));
  const [context, setContext] = useState<ReplayContext>(() => start?.context ?? emptyContext());
  const [raw, setRaw] = useState<ReplayScenarios>(() => start?.scenarios ?? emptyScenarios());
  const [focus, setFocus] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // Groups copied from yesterday and not yet confirmed by a tap: dimmed, and not done.
  const [copied, setCopied] = useState<Set<string>>(() => new Set());
  const [standingOpen, setStandingOpen] = useState<{ a: boolean; b: boolean }>({ a: false, b: false });
  const confirm = (id: string) => setCopied((c) => { if (!c.has(id)) return c; const n = new Set(c); n.delete(id); return n; });

  // A morning with a release inside the trade window ticks the red folder by itself, in both scenarios (never on a replay day).
  const autoNews = Boolean(session) && newsInWindow(context.news).length > 0;
  const withAuto = (sc: ReplayScenario): ReplayScenario => (!session ? sc : withNewsKill(sc, autoNews));
  // Kept in step with the context: what was taken, the direction and the news decide what can be picked.
  const s0 = tidyScenarios(context, withDirections(context, raw));
  const s: ReplayScenarios = { a: withAuto(s0.a), b: withAuto(s0.b) };
  const taken = context.taken;
  const takenValue = taken == null ? [] : taken.length ? taken : [NOTHING_TAKEN];
  const setTaken = (v: string[]) => {
    const fresh = v.filter((x) => !takenValue.includes(x));
    const next = fresh.includes(NOTHING_TAKEN) ? [] : v.filter((x) => x !== NOTHING_TAKEN);
    setContext((c) => ({ ...c, taken: v.length ? next : null, overnight: v.length ? overnightOf(next) : null }));
  };
  // News: several releases; "None" stands alone and clears the others.
  const newsValue = context.news ?? [];
  const setNews = (v: string[]) => setContext((c) => ({ ...c, news: nextNews(c.news, v) }));
  const drawLevels = drawLevelOptions(context.drawSide ?? null, taken);
  const drawLevel = context.drawLevel && drawLevels.includes(context.drawLevel) ? context.drawLevel : null;
  const swingTitle = (o: string) => (/Major swing/.test(o) ? MAJOR_SWING_HELP : undefined);
  const bias = dayBias(context);
  const openRef = prefs.openRef;
  const flags = readFlags(context, date, { news: Boolean(session) });
  const blackout = session ? newsBlackouts(context.news) : [];
  const missing = useMemo(() => [
    ...(/^\d{4}-\d{2}-\d{2}$/.test(date) ? [] : ['the replay date']), ...lockMissing({ ...context, drawLevel }, s),
    ...copiedMissing(copied),
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [date, context, raw, copied, drawLevel, autoNews]);
  const setA = (p: Partial<ReplayScenario>) => setRaw((r) => ({ ...r, a: { ...r.a, ...p } }));
  const setB = (p: Partial<ReplayScenario>) => setRaw((r) => ({ ...r, b: { ...r.b, ...p } }));
  const setC = (p: Partial<ReplayContext>) => setContext((c) => ({ ...c, ...p }));

  // A scenario's answers, as its chips set them: one first target, a runner that is never the first target, and
  // kill switches split into today's taps and "Standing only".
  const pickFirst = (sc: ReplayScenario, set: (p: Partial<ReplayScenario>) => void, v: string | null) => set(firstTargetPatch(sc, v));
  const pickRunner = (sc: ReplayScenario, set: (p: Partial<ReplayScenario>) => void, v: string | null) => set(runnerPatch(sc, v));
  const killValue = killChips;
  const pickKills = (sc: ReplayScenario, set: (p: Partial<ReplayScenario>) => void, v: string[]) => set(killsPatch(sc, v, autoNews));

  // The groups in order, for the keyboard: each one's options and how to pick by index.
  type G = { id: string; options: readonly string[]; pick: (o: string) => void };
  const groups: G[] = useMemo(() => {
    const scen = (k: 'a' | 'b', sc: ReplayScenario, set: (p: Partial<ReplayScenario>) => void): G[] => [
      ...(k === 'a' && !bias ? [{ id: 'a-dir', options: ['Long', 'Short'], pick: (o: string) => set({ dir: sc.dir === o ? null : o as 'Long' }) }] : []),
      { id: `${k}-zones`, options: zoneOptions(sc.dir, context.news, context.taken), pick: (o) => { confirm(`${k}-zones`); set({ zones: sc.zones.includes(o) ? sc.zones.filter((z) => z !== o) : [...sc.zones, o].slice(-MAX_ZONES) }); } },
      { id: `${k}-target`, options: targetOptions(context.news, sc.dir, context.taken), pick: (o) => { confirm(`${k}-target`); pickFirst(sc, set, sc.targets[0] === o ? null : o); } },
      { id: `${k}-runner`, options: targetOptions(context.news, sc.dir, context.taken), pick: (o) => { confirm(`${k}-runner`); pickRunner(sc, set, sc.runner === o ? null : o); } },
      { id: `${k}-kill`, options: [...TODAY_KILLS, STANDING_ONLY], pick: (o) => { confirm(`${k}-kill`); const v = killValue(sc); pickKills(sc, set, v.includes(o) ? v.filter((x) => x !== o) : [...v, o]); } },
    ];
    return [
      { id: 'h4', options: H4, pick: (o) => setC({ h4: context.h4 === o ? null : o as ReplayContext['h4'], ...(o === 'None' ? { h1Agrees: null } : {}) }) },
      ...(context.h4 && context.h4 !== 'None' ? [{ id: 'h1', options: ['Yes', 'No'], pick: (o: string) => setC({ h1Agrees: o === 'Yes' }) }] : []),
      { id: 'taken', options: [...TAKEN_LEVELS, NOTHING_TAKEN], pick: (o) => setTaken(takenValue.includes(o) ? takenValue.filter((x) => x !== o) : [...takenValue, o]) },
      { id: 'news', options: NEWS, pick: (o) => setNews(newsValue.includes(o as never) ? newsValue.filter((x) => x !== o) : [...newsValue, o]) },
      { id: 'open', options: OPEN_LOCATIONS, pick: (o) => setC({ open: context.open === o ? null : o as ReplayContext['open'] }) },
      { id: 'draw-side', options: DRAW_SIDES, pick: (o) => setC({ drawSide: context.drawSide === o ? null : o as ReplayContext['drawSide'] }) },
      ...(drawLevels.length ? [{ id: 'draw-level', options: drawLevels, pick: (o: string) => setC({ drawLevel: drawLevel === o ? null : o as ReplayContext['drawLevel'] }) }] : []),
      ...scen('a', s.a, setA), ...scen('b', s.b, setB),
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [context, raw, bias, autoNews, copied]);
  const fid = groups[Math.min(focus, groups.length - 1)]?.id;
  const focusOn = (id: string) => { confirm(id); setFocus(Math.max(0, groups.findIndex((g) => g.id === id))); };

  /** What is saved: the plan, the reference the open location was read against, the Read strip and the blackout as shown. */
  const toSave = (): { context: ReplayContext; scenarios: ReplayScenarios } => ({
    context: { ...context, drawLevel, openRef, read: flags, blackout },
    scenarios: s,
  });

  const lock = useCallback(async () => {
    if (missing.length) { setError(`Still to tap: ${missing.join(', ')}.`); return; }
    setSaving(true); setError(null);
    const plan = toSave();
    if (session || blind) {
      const err = await (session ?? blind)!.onSave(plan);
      setSaving(false);
      if (err) setError(err);
      return;
    }
    // Amend: a corrected date moves the day (and its trades) without touching the plan;
    // the plan itself is saved as an amendment only if it changed.
    if (amend && date !== amend.replay_date) {
      const r = await fetch('/api/replay', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'redate', id: amend.id, replay_date: date }) }).catch(() => null);
      if (!r || !r.ok) { setSaving(false); setError((await r?.json().catch(() => null))?.error ?? 'Could not change the date.'); return; }
      const before = JSON.stringify([start?.context, start?.scenarios ? tidyScenarios(start.context, withDirections(start.context, start.scenarios)) : null]);
      if (before === JSON.stringify([context, s])) { setSaving(false); changed(); onLocked?.(await r.json() as ReplayDay); onClose(); return; }
    }
    const res = await fetch('/api/replay', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(amend ? { action: 'amend', id: amend.id, ...plan } : { action: 'lock', replay_date: date, instrument: instrument ?? last?.instrument ?? 'NQ', ...plan }),
    }).catch(() => null);
    const body = res ? await res.json().catch(() => null) : null;
    setSaving(false);
    if (!res || !res.ok) { setError(body?.error ?? 'Could not save the plan.'); return; }
    changed();
    onLocked?.(body as ReplayDay);
    onClose();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [missing, amend, context, raw, date, instrument, last, onLocked, onClose, start, session, blind, openRef, autoNews]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && /^(INPUT|TEXTAREA)$/.test(el.tagName)) return;
      if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); void lock(); return; }
      if (e.key === 'Tab' || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault(); e.stopPropagation();
        const back = e.key === 'ArrowUp' || (e.key === 'Tab' && e.shiftKey);
        setFocus((f) => (f + (back ? -1 : 1) + groups.length) % groups.length);
        return;
      }
      if (/^[1-9]$/.test(e.key)) {
        const g = groups[Math.min(focus, groups.length - 1)];
        const o = g?.options[Number(e.key) - 1];
        if (o) { e.preventDefault(); e.stopPropagation(); g.pick(o); }
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, groups, focus, lock]);

  /** "Copy yesterday's scenarios": the scenarios only, each copied group dimmed until it is tapped once. */
  const copyFrom = (d: Pick<ReplayDay, 'scenarios'> | null) => {
    const next = copyScenarios(d);
    setRaw((r) => ({ a: { ...next.a, dir: r.a.dir }, b: { ...next.b, dir: r.b.dir } }));
    setCopied(new Set(copiedGroups(next)));
  };

  const scenarioCol = (k: 'a' | 'b', sc: ReplayScenario, set: (p: Partial<ReplayScenario>) => void) => {
    const targetOpts = targetOptions(context.news, sc.dir, context.taken);
    const targetLabel = (o: string) => { const l = dirLabel(o, sc.dir); const left = targetLeft(o, sc.dir, context.taken); return left ? `${l} · ${left}` : l; };
    const hiddenZ = hiddenTaken('zones', sc.dir, context.taken);
    const hiddenT = hiddenTaken('targets', sc.dir, context.taken);
    const hidden = (xs: string[]) => (xs.length ? `Hidden: taken pre-open · ${xs.join(', ')}` : undefined);
    const legacy = isLegacyMultiTarget(sc);
    return (
      // Rows on a subgrid shared by A and B: each question sits beside its twin.
      <div className="row-span-5 grid grid-rows-subgrid gap-y-1 rounded-[calc(18px*var(--rk))] border px-3 py-2" style={{ borderColor: 'var(--glass-stroke)', background: 'var(--glass-fill)' }} data-replay-scenario={k}>
        <div>
        <div className="flex items-baseline justify-between gap-3 px-1">
          <span className="shrink-0 text-[14px] font-semibold">Scenario {k.toUpperCase()}{!bias && <span className="ml-1.5 text-[11px] font-normal" style={faint}>max B</span>}</span>
          {/* The scenario at a glance, live: the same line as the New trade plan strip and the dashboard. */}
          <span className="min-w-0 truncate text-[11.5px] font-medium" style={{ color: sc.dir ? `rgb(${dirTone(sc.dir)})` : 'var(--text-faint)' }} data-summary-line={k} title={summaryLine(sc)}>{summaryLine(sc)}</span>
        </div>
        {/* The direction row is always there, so the window never grows when the 1H disagrees. */}
        {k === 'a' && !bias ? (
          <Chips id="a-dir" label="Direction" options={['Long', 'Short'] as const} value={sc.dir} onChange={(v) => set({ dir: v as 'Long' | null })}
            focused={fid === 'a-dir'} onFocus={() => focusOn('a-dir')} tone={dirTone} required />
        ) : (
          <div className="p-1" data-b-direction={k === 'b' ? sc.dir ?? 'none' : undefined} data-a-direction={k === 'a' ? sc.dir ?? 'none' : undefined} data-placeholder-row>
            <Field quiet label={k === 'a' ? 'Direction · with the bias' : 'Direction · the other way of A'}>
              {/* The same control as every pick (one material), shown, not tapped: set by the bias, or the other way of A. */}
              <div className="pointer-events-none" title={k === 'a' ? 'Set by the day bias: 4H and 1H agree.' : 'Always the other way of A.'} aria-readonly>
                {sc.dir ? (
                  <Segmented strong value={sc.dir} onChange={() => {}} options={['Long', 'Short'] as const} accentFor={dirTone} />
                ) : (
                  <div className="glass flex rounded-[20px] p-[3px]" data-track><span className="flex-1 px-3 py-2 text-center text-[12px]" style={dim}>Pick A&rsquo;s direction first</span></div>
                )}
              </div>
            </Field>
          </div>
        )}
        </div>
        <Chips id={`${k}-zones`} label="Trigger zone" options={zoneOptions(sc.dir, context.news, context.taken)} value={sc.zones} multi max={MAX_ZONES}
          onChange={(v) => { confirm(`${k}-zones`); set({ zones: v as string[] }); }} focused={fid === `${k}-zones`} onFocus={() => focusOn(`${k}-zones`)} required titleFor={swingTitle}
          copied={copied.has(`${k}-zones`)} note={hidden(hiddenZ)}
          hint={`A long waits at a low, a short at a high; a level taken before the open is not offered. The data wick appears on a news day. Major swing: ${MAJOR_SWING_HELP}`} />
        <div>
          <Chips id={`${k}-target`} label={legacy ? 'First target · older plan held several' : 'First target'} options={targetOpts} value={sc.targets.length === 1 ? sc.targets[0] : null}
            onChange={(v) => { confirm(`${k}-target`); pickFirst(sc, set, v as string | null); }} labelFor={targetLabel}
            focused={fid === `${k}-target`} onFocus={() => focusOn(`${k}-target`)} required titleFor={swingTitle} copied={copied.has(`${k}-target`)} note={hidden(hiddenT)}
            hint="One level: the one that says the plan worked. A far draw goes in Runner. A target run before the open is not offered." />
        </div>
        <Chips id={`${k}-runner`} label="Runner · optional" options={targetOpts} value={sc.runner ?? null}
          onChange={(v) => { confirm(`${k}-runner`); pickRunner(sc, set, v as string | null); }} labelFor={targetLabel}
          focused={fid === `${k}-runner`} onFocus={() => focusOn(`${k}-runner`)} titleFor={swingTitle} copied={copied.has(`${k}-runner`)}
          hint="Where a far draw goes (a major swing 500+ points away). Never the first target: tapping it here takes it out of First target." />
        <div>
          {/* The standing rules hold every day and are never tapped: one collapsed line. Today's are tapped, or "Standing only". */}
          <Chips id={`${k}-kill`} label="Kill switch · today" options={[...TODAY_KILLS, STANDING_ONLY] as string[]} value={killValue(sc)} multi
            onChange={(v) => { confirm(`${k}-kill`); pickKills(sc, set, v as string[]); }}
            focused={fid === `${k}-kill`} onFocus={() => focusOn(`${k}-kill`)} required={!sc.standingOnly} copied={copied.has(`${k}-kill`)}
            locked={autoNews ? { options: [AUTO_NEWS_KILL], tag: 'auto · news' } : undefined}
            aside={<span className="relative">
              <button type="button" onMouseDown={(e) => e.stopPropagation()} onClick={(e) => { e.preventDefault(); setStandingOpen((o) => ({ ...o, [k]: !o[k] })); }}
                className="inline-flex items-center gap-1 rounded-full px-1.5 py-px text-[10px] font-medium hover:bg-[var(--glass-fill-strong)]" style={dim} data-standing={k} aria-expanded={standingOpen[k]}
                title={STANDING_KILLS.map((x) => localizeNy(x, date)).join('\n')}>
                Always on: {STANDING_KILLS.length} rules <span aria-hidden>{standingOpen[k] ? '▴' : '▾'}</span>
              </button>
              {standingOpen[k] && (
                <span className="absolute right-0 top-full z-30 mt-1 block w-[19rem] rounded-[calc(14px*var(--rk))] border p-2 text-left shadow-xl" style={{ borderColor: 'var(--glass-stroke)', background: 'var(--bg-raised)' }} data-standing-list={k}>
                  <span className="mb-1 block text-[9.5px] font-semibold uppercase tracking-[0.08em]" style={faint}>Standing · every day, never tapped</span>
                  {STANDING_KILLS.map((x) => <span key={x} className="block py-px text-[11.5px] leading-snug" style={{ color: 'var(--text)' }}>· {localizeNy(x, date)}</span>)}
                </span>
              )}
            </span>}
            hint="What can call this scenario off today. None beyond the standing rules? Tap Standing only." />
        </div>
      </div>
    );
  };

  return (
      <div data-replay-builder={session ? 'session' : blind ? 'blind' : amend ? 'amend' : 'plan'}>
        <div className="mb-2 flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-[20px] font-semibold">{session ? 'Plan today’s session' : blind ? `Plan ${blind.label}` : amend ? `Amend Day ${amend.sequence}` : 'Plan replay day'}</h1>
              <PlanKindBadge kind={session ? 'session' : 'backtest'} />
            </div>
            <p className="mt-0.5 text-[12.5px]" style={dim} data-builder-sub>
              {session ? `${new Date(`${session.day}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })} · the same builder as the backtest. Taps only · Enter saves; change it any time today.`
                : blind ? 'Blind: no date until the session ends. Taps only. Keys: 1–9 pick in the lit group · Tab / ↑ ↓ move · Enter locks and plays.'
                : amend ? 'The locked plan stays as it was; this is kept beside it, and the day shows as amended everywhere.'
                : 'Taps only. Keys: 1–9 pick in the lit group · Tab / ↑ ↓ move · Enter locks.'}
            </p>
          </div>
          {session ? (
            <div className="flex items-end gap-2">
              {session.last && <Button onClick={() => copyFrom(session.last)} data-copy-last title="The scenarios only: the context is read fresh every day.">Copy yesterday’s scenarios</Button>}
            </div>
          ) : blind ? null : (
          <div className="flex items-end gap-2">
            <div className="w-[12.5rem]">
              <Field quiet label={`FX Replay date${date ? ` · ${weekdayOf(date) ?? 'weekend'}` : ''}`}>
                <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} data-replay-date
                  title={amend ? 'A wrong date can be put right: the day and its trades move, the plan is not amended.' : 'Today by default. Every trade on this replay day takes it; each trade can still be re-dated on Step 2.'} />
              </Field>
              {!amend && (
                <p className="mt-0.5 px-1 text-[10.5px] leading-tight" style={faint} data-replay-date-note>
                  {date === localDay() ? 'Today’s date — change it for the chart’s day.' : 'The day you set.'}
                </p>
              )}
            </div>
            {!amend && last && (
              <Button onClick={() => copyFrom(last)} data-copy-last title="The scenarios only: the context is read fresh every day.">Copy last day’s scenarios</Button>
            )}
          </div>
          )}
        </div>

        {/* Context. */}
        <div className="grid gap-x-4 gap-y-1 rounded-[calc(18px*var(--rk))] border px-3 py-2.5 md:grid-cols-3" style={{ borderColor: 'var(--glass-stroke)', background: 'var(--glass-fill)' }}>
          <Chips id="h4" label="4H direction" options={H4} value={context.h4} onChange={(v) => setC({ h4: v as ReplayContext['h4'], ...(v === 'None' ? { h1Agrees: null } : {}) })}
            focused={fid === 'h4'} onFocus={() => focusOn('h4')} tone={(o) => (o === 'Bull' ? WIN : o === 'Bear' ? LOSS : undefined)} required />
          {context.h4 && context.h4 !== 'None' ? (
            <Chips id="h1" label="1H agrees with 4H" options={['Yes', 'No'] as const} value={context.h1Agrees == null ? null : context.h1Agrees ? 'Yes' : 'No'}
              onChange={(v) => setC({ h1Agrees: v == null ? null : v === 'Yes' })} focused={fid === 'h1'} onFocus={() => focusOn('h1')} required />
          ) : (
            <div className="p-1" data-placeholder-row>
              <Field quiet label="1H agrees with 4H">
                <div className="glass flex rounded-[calc(18px*var(--rk))] p-1">
                  <span className="flex-1 px-3 py-2 text-center text-[12px]" style={dim}>{context.h4 === 'None' ? 'No 4H direction — nothing to agree with' : 'Pick the 4H direction first'}</span>
                </div>
              </Field>
            </div>
          )}
          <InfoBox label="Day bias · overnight · derived" hint="Bias: the 4H direction when the 1H agrees; otherwise no bias, and both scenarios are capped at B. Overnight: from the levels taken — highs, lows, both or neither."
            tone={bias ? dirTone(bias) : undefined} data-day-bias={bias ?? 'none'}>
            <span className="flex flex-wrap items-baseline gap-x-2 text-[12.5px] font-semibold">
              <span style={{ color: bias ? `rgb(${dirTone(bias)})` : 'var(--text-dim)' }}>{bias ?? 'No bias — max B'}</span>
              <span className="text-[12px] font-medium" style={{ color: context.overnight ? 'rgb(var(--accent))' : 'var(--text-faint)' }} data-overnight={context.overnight ?? ''}>
                · {context.overnight ?? 'overnight follows what was taken'}
              </span>
            </span>
          </InfoBox>
          <Chips id="taken" label="Taken before the open" options={[...TAKEN_LEVELS, NOTHING_TAKEN]} value={takenValue} multi onChange={(v) => setTaken(v as string[])}
            focused={fid === 'taken'} onFocus={() => focusOn('taken')} required={taken == null} className="md:col-span-2"
            hint="Each level run before the open leaves the trigger zones, the targets and the draw. Overnight follows from it." />
          {/* The Read: what the context says against itself. Warnings only — never a grade, never a cap. */}
          <div className="p-1" data-read-strip={flags.length + blackout.length}>
            <Field quiet label="Read" hint="Where today's context disagrees with itself. Warnings only: nothing is graded or capped by it. Kept with the plan when it is saved.">
              <div className="flex min-h-[2.5rem] flex-wrap content-center items-center gap-1 rounded-[calc(10px*var(--rk))] border px-2 py-1" style={{ borderColor: flags.length + blackout.length ? 'rgb(var(--amber) / 0.4)' : 'var(--glass-stroke)' }}>
                {flags.length + blackout.length === 0 ? <span className="px-1 text-[11.5px]" style={faint} data-read-none>No conflicts</span> : null}
                {flags.map((f) => <span key={f} className="rounded-full border px-1.5 text-[10.5px] leading-[1.5]" style={{ borderColor: 'rgb(var(--amber) / 0.5)', background: 'rgb(var(--amber) / 0.1)', color: 'rgb(var(--amber))' }} title={f} data-read-flag>{f.split(': ')[0]}</span>)}
                {blackoutLines(blackout, date).map((l) => <span key={l} className="rounded-full border px-1.5 text-[10.5px] font-semibold leading-[1.5]" style={{ borderColor: `rgb(${LOSS} / 0.5)`, background: `rgb(${LOSS} / 0.08)`, color: `rgb(${LOSS})` }} data-blackout>{l}</span>)}
              </div>
            </Field>
          </div>
          <Chips id="news" label="News" options={NEWS} value={newsValue} multi onChange={(v) => setNews(v as string[])} labelFor={(o) => localizeNy(o, date)}
            focused={fid === 'news'} onFocus={() => focusOn('news')} required className="md:col-span-2"
            hint={session ? 'Every release today. One inside the trade window (the open to the cutoff) ticks the red folder and blacks out entries around it. None stands alone.' : 'Every release that day. None stands alone. The data wick becomes a trigger zone and a target.'} />
          <Chips id="open" label="Open location" options={OPEN_LOCATIONS} value={context.open} onChange={(v) => setC({ open: v as ReplayContext['open'] })}
            focused={fid === 'open'} onFocus={() => focusOn('open')} required aside={OPEN_REF_LABEL[openRef].short}
            hint={`Premium, EQ or Discount against ${OPEN_REF_LABEL[openRef].long} (Settings → Session plan).`} />
          <Chips id="draw-side" label="Draw on liquidity" options={DRAW_SIDES} value={context.drawSide ?? null} onChange={(v) => setC({ drawSide: v as ReplayContext['drawSide'], drawLevel: null })}
            focused={fid === 'draw-side'} onFocus={() => focusOn('draw-side')} required hint="Where price is drawn today: above, below, or unclear." />
          {context.drawSide === 'Above' || context.drawSide === 'Below' ? (
            <Chips id="draw-level" label={`The draw · ${context.drawSide === 'Above' ? 'highs' : 'lows'}`} options={drawLevels} value={drawLevel}
              onChange={(v) => setC({ drawLevel: v as ReplayContext['drawLevel'] })} labelFor={(o) => drawLabel(o, context.drawSide ?? null)} titleFor={swingTitle}
              focused={fid === 'draw-level'} onFocus={() => focusOn('draw-level')} required className="md:col-span-2"
              note={(() => { const h = hiddenTaken('targets', context.drawSide === 'Above' ? 'Long' : 'Short', taken); return h.length ? `Hidden: taken pre-open · ${h.join(', ')}` : undefined; })()} />
          ) : (
            <div className="p-1 md:col-span-2" data-placeholder-row>
              <Field quiet label="The draw">
                <div className="glass flex rounded-[calc(18px*var(--rk))] p-1">
                  <span className="flex-1 px-3 py-2 text-center text-[12px]" style={dim}>{context.drawSide === 'Unclear' ? 'No clear draw today' : 'Pick a side first'}</span>
                </div>
              </Field>
            </div>
          )}
        </div>

        {/* A, B and C. */}
        <div className="mt-2 grid gap-x-3 gap-y-2 md:grid-cols-2">
          {scenarioCol('a', s.a, setA)}
          {scenarioCol('b', s.b, setB)}
        </div>
        {/* The confirmation is the strategy, the same for A and B every day: read here once, never picked. Then C. */}
        <div className="mt-1.5 grid items-stretch gap-x-3 md:grid-cols-2">
          <InfoBox label="Confirmation · the strategy, A and B" hint="Not picked: the model confirms the same way every day." mark="rule" data-confirm-info="ab">
            <span className="flex flex-wrap items-baseline gap-x-2 text-[12px]">
              <span className="text-[10px] font-semibold uppercase tracking-[0.06em]" style={faint}>Trigger</span>
              <span className="font-semibold" style={{ color: 'var(--text)' }}>{CONFIRM_RULE.trigger}</span>
              <span className="text-[10px] font-semibold uppercase tracking-[0.06em]" style={faint}>· Extra</span>
              <span style={dim}>{CONFIRM_RULE.extra}</span>
            </span>
          </InfoBox>
          <InfoBox label="Scenario C · no trade" mark="rule" data-scenario-c>
            <span className="text-[12px]" style={dim}>{localizeNy(SCENARIO_C, date)}</span>
          </InfoBox>
        </div>

        {/* The footer stays in view while the plan scrolls on a short window. */}
        <div className="sticky -bottom-5 -mx-5 -mb-5 mt-2 flex flex-wrap items-center justify-between gap-3 border-t px-5 py-2.5"
          style={{ borderColor: 'var(--glass-stroke)', background: 'color-mix(in srgb, var(--bg-raised) 96%, transparent)' }} data-builder-footer>
          <p className="min-w-0 text-[11.5px]" style={error ? { color: `rgb(${LOSS})` } : faint} role={error ? 'alert' : undefined}>
            {error ?? (missing.length ? `Still to tap: ${missing.slice(0, 6).join(', ')}${missing.length > 6 ? `, +${missing.length - 6}` : ''}.` : 'Ready to lock.')}
          </p>
          <div className="flex gap-2">
            <Button onClick={onClose} data-builder-back>{blind ? 'Look at the chart · C' : 'Cancel'}</Button>
            <Button variant="primary" onClick={() => void lock()} disabled={saving} data-lock-play>
              {session ? (session.start ? 'Save the plan' : 'Save today’s plan') : amend ? 'Save amendment' : 'Lock & play'} <span className="opacity-70">↵</span>
            </Button>
          </div>
        </div>
      </div>
  );
}

/* ───────────────────────── closing a day ───────────────────────── */

/** "Next replay day" or ending the sitting: what played out, and — for A or B — whether it was taken. */
type CloseProps = { open: boolean; onClose: () => void; day: ReplayDay | null; trades: ReplayState['trades']; onClosed: (planNext: boolean) => void };
export function CloseDayDialog(props: CloseProps) {
  return (
    <Overlay open={props.open} onClose={props.onClose} className="w-full max-w-[34rem] rounded-[calc(24px*var(--rk))] p-5" surface="color-mix(in srgb, var(--bg-raised) 96%, transparent)">
      {props.open && props.day && <CloseDayBody {...props} day={props.day} />}
    </Overlay>
  );
}
function CloseDayBody({ day, trades, onClosed }: CloseProps & { day: ReplayDay }) {
  const [outcome, setOutcome] = useState<DayOutcome | null>(null);
  // "Did I take it?" starts from the day's trades linked to each scenario.
  const [took, setTook] = useState<{ A: Took | null; B: Took | null }>(() => ({ A: tookFromTrades(trades, 'A'), B: tookFromTrades(trades, 'B') }));
  const [error, setError] = useState<string | null>(null);
  const played = playedOf(outcome);
  const save = async (planNext: boolean) => {
    if (!outcome) { setError('What played out today?'); return; }
    const res = await fetch('/api/replay', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'close', id: day.id, outcome, took_a: played.includes('A') ? took.A : null, took_b: played.includes('B') ? took.B : null, ends_sitting: !planNext }) }).catch(() => null);
    if (!res || !res.ok) { setError('Could not close the day.'); return; }
    changed();
    onClosed(planNext);
  };
  return (
      <div data-close-day>
        <h2 className="text-[16px] font-semibold">Day {day.sequence} · {day.weekday ?? ''} {fmtDate(day.replay_date)}: what played out?</h2>
        <div className="mt-3" data-day-outcomes>
          <Field quiet group label="What played out today?" required={!outcome}>
            <Segmented value={outcome ?? ('' as DayOutcome)} onChange={setOutcome} options={DAY_OUTCOMES} labelFor={(o) => DAY_OUTCOME_LABEL[o]} />
          </Field>
        </div>
        {played.map((k) => (
          <div key={k} className="mt-3" data-took-for={k}>
            <Field quiet group label={`Scenario ${k} played — did I take it?${tookFromTrades(trades, k) ? ' · from the day’s trades' : ''}`}>
              <Segmented value={took[k] ?? ('' as Took)} onChange={(t) => setTook((x) => ({ ...x, [k]: t }))} options={TOOK} labelFor={(t) => TOOK_LABEL[t]}
                accentFor={(t) => (t === 'yes' ? WIN : t === 'missed' ? LOSS : 'var(--grade-b)')} />
            </Field>
          </div>
        ))}
        {error && <p className="mt-2 text-[12px]" style={{ color: `rgb(${LOSS})` }} role="alert">{error}</p>}
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <Button onClick={() => void save(false)} data-end-sitting>Close & end the sitting</Button>
          <Button variant="primary" onClick={() => void save(true)} data-next-day>Close & plan the next day</Button>
        </div>
      </div>
  );
}

/* ───────────────────────── the control ───────────────────────── */

/**
 * "Plan replay day" when none is active; "Day 3 · Tue Mar 4 · locked" (and
 * amended, when it is) with "Next replay day" and "Amend" when one is.
 */
export function ReplayDayControl({ instrument, onPlanned }: { instrument?: string | null; onPlanned?: (d: ReplayDay) => void }) {
  const { state } = useReplay();
  const [building, setBuilding] = useState(false);
  const [amending, setAmending] = useState(false);
  const [closing, setClosing] = useState(false);
  const [viewing, setViewing] = useState(false);
  // While one of these is open over Step 1, its keys are the dialog's (DecisionFlow reads this).
  const anyOpen = building || amending || closing || viewing;
  useEffect(() => {
    if (!anyOpen) return;
    document.documentElement.dataset.replayDialog = '1';
    return () => { delete document.documentElement.dataset.replayDialog; };
  }, [anyOpen]);
  if (!state) return null;
  const d = state.active;
  return (
    <div className="flex flex-wrap items-center gap-1.5" data-replay-control={d ? 'active' : 'none'}>
      {d ? (
        <>
          <BarButton kind="window" on onClick={() => setViewing(true)} title="View the locked plan" data-replay-day={d.sequence}>
            Day {d.sequence} · {d.weekday ?? ''} {fmtDate(d.replay_date)}{d.amended_at ? ' · amended' : ''}
          </BarButton>
          <BarButton kind="window" onClick={() => setAmending(true)} title="Amend the plan (the original stays what counts)" data-amend>Amend</BarButton>
          <BarButton kind="window" onClick={() => setClosing(true)} title="Close this day, then plan the next" data-next-replay-day>Next replay day</BarButton>
        </>
      ) : (
        <BarButton kind="window" on onClick={() => setBuilding(true)} data-plan-replay-day>Plan replay day</BarButton>
      )}
      <PlanView open={viewing} day={d} trades={state.trades} onClose={() => setViewing(false)} onAmend={() => { setViewing(false); setAmending(true); }}
        onNext={() => { setViewing(false); setClosing(true); }} />
      <ReplayBuilder open={building} onClose={() => setBuilding(false)} last={state.last} instrument={instrument} onLocked={onPlanned} />
      <ReplayBuilder open={amending} onClose={() => setAmending(false)} last={state.last} amend={d} instrument={instrument} />
      <CloseDayDialog open={closing} onClose={() => setClosing(false)} day={d} trades={state.trades}
        onClosed={(next) => { setClosing(false); if (next) setBuilding(true); }} />
    </div>
  );
}

/* ───────────────────────── the plan, read back ───────────────────────── */

/**
 * The locked day's plan, read-only: a reminder before a trade and a review
 * after one. The context, A and B in full, C, and what was taken so far. An
 * amendment shows under the original, which is what counts.
 */
function PlanView({ open, day, trades, onClose, onAmend, onNext }: {
  open: boolean; day: ReplayDay | null; trades: ReplayState['trades']; onClose: () => void; onAmend: () => void;
  /** Close this replay day and plan the next — straight from here. */
  onNext?: () => void;
}) {
  return (
    <Overlay open={open && day != null} onClose={onClose} className="max-h-[calc(100dvh-2rem)] w-full max-w-[60rem] overflow-y-auto rounded-[calc(24px*var(--rk))] p-5" surface="color-mix(in srgb, var(--bg-raised) 96%, transparent)">
      {day && (
        <div data-plan-view>
          <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-[20px] font-semibold">Day {day.sequence} · {day.weekday ?? ''} {fmtDate(day.replay_date)} <span className="text-[13px] font-medium" style={faint}>· locked{day.amended_at ? ' · amended' : ''}</span></h1>
                <PlanKindBadge kind="backtest" />
              </div>
              <p className="mt-0.5 text-[12.5px]" style={dim}>The plan as it was locked — a reminder, not a form. {day.instrument ?? ''}</p>
            </div>
            {/* The next steps, from here: amend it, or close the day and plan the next one. */}
            <div className="flex flex-wrap gap-2">
              <BarButton kind="window" onClick={onAmend} data-plan-view-amend>Amend</BarButton>
              {onNext && !day.closed_at && <BarButton kind="window" onClick={onNext} data-plan-view-next>Close day &amp; plan the next</BarButton>}
              <BarButton kind="primary" onClick={onClose}>Close</BarButton>
            </div>
          </div>
          <PlanBody day={day.replay_date} context={day.context} scenarios={day.scenarios} onPick={day.closed_at ? undefined : (k) => { onClose(); pickScenario(k); }} />
          {day.amended_at && day.amended_context && day.amended_scenarios && (
            <div className="mt-4" data-plan-view-amended>
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.08em]" style={{ color: 'rgb(var(--amber))' }}>Amended after locking — the original above is what counts</p>
              <PlanBody day={day.replay_date} context={day.amended_context} scenarios={day.amended_scenarios} />
            </div>
          )}
          <div className="mt-3 rounded-[calc(14px*var(--rk))] border px-3 py-2 text-[12px]" style={{ borderColor: 'var(--glass-stroke)', background: 'var(--glass-fill)' }} data-plan-view-trades>
            <b>Today so far: </b>
            {trades.length ? trades.map((t) => `${t.plan_scenario === 'none' ? 'Unplanned' : t.plan_scenario ?? '—'} ${t.decision === 'take' ? 'taken' : t.decision === 'pass' ? 'passed' : 'missed'}${t.r != null ? ` (${t.r > 0 ? '+' : ''}${t.r}R)` : ''}`).join(' · ')
              : <span style={dim}>no trades on this day yet.</span>}
          </div>
        </div>
      )}
    </Overlay>
  );
}

/**
 * A scenario tapped on the plan: an open Step 1 fills it in (the scenario, direction, target, planned R);
 * with none open, New trade opens with it filled. Rows of the rubric are never filled: they are read off the chart.
 */
function pickScenario(k: 'a' | 'b') {
  const ev = new CustomEvent(PLAN_PREFILL, { detail: { k, taken: false } });
  window.dispatchEvent(ev);
  if (!ev.detail.taken) navigate(`/new?plan=${k}`);
}

export function PlanBody({ context: c, scenarios: s, onPick, day }: { context: ReplayContext; scenarios: ReplayScenarios; onPick?: (k: 'a' | 'b') => void; day?: string }) {
  const bias = dayBias(c);
  const row = (label: string, value: ReactNode) => (
    <div className="flex items-baseline justify-between gap-3 py-0.5 text-[12px]"><span style={faint}>{label}</span><span className="text-right">{value ?? '—'}</span></div>
  );
  const card = (k: 'a' | 'b') => {
    const sc = s[k];
    return (
      wrap(k, sc.dir ? dirTone(sc.dir) : null, <>
        <div className="mb-1 flex items-baseline justify-between">
          <span className="text-[13px] font-semibold">Scenario {k.toUpperCase()}{onPick && <span className="ml-2 text-[11px] font-medium" style={{ color: 'rgb(var(--accent))' }} data-plan-pick-hint>Tap to trade it ▸</span>}</span>
          <span className="text-[11.5px] font-medium" style={{ color: sc.dir ? `rgb(${dirTone(sc.dir)})` : 'var(--text-faint)' }}>
            {sc.dir ?? '—'}{k === 'a' ? (bias ? ' · with the bias' : '') : ' · the other way'}{!bias && ' · max B'}
          </span>
        </div>
        {/* The scenario at a glance: the same line as the builder, the plan strip and the dashboard. */}
        <p className="mb-1 text-[12px] font-medium" style={{ color: sc.dir ? `rgb(${dirTone(sc.dir)})` : 'var(--text-dim)' }} data-plan-summary={k}>{summaryLine(sc)}</p>
        {row('Trigger zone', sc.zones.map((z) => dirLabel(z, sc.dir === 'Long' ? 'Short' : sc.dir === 'Short' ? 'Long' : null)).join(' + ') || null)}
        {row('Confirmation', confirmText(sc.confirm))}
        {row(isLegacyMultiTarget(sc) ? 'First targets · older plan' : 'First target', sc.targets.map((t) => dirLabel(t, sc.dir)).join(' / ') || null)}
        {sc.runner && row('Runner', dirLabel(sc.runner, sc.dir))}
        {/* Rough R is no longer asked; a day planned with one still shows it. */}
        {sc.rr && row('Rough R', <span style={sc.rr === '<1.5' ? { color: `rgb(${LOSS})` } : undefined}>{sc.rr}R</span>)}
        {row(sc.kills.length > 1 ? 'Kill switches' : 'Kill switch', sc.kills.map((k) => localizeNy(k, day)).join(' · ') || (sc.standingOnly ? 'Standing rules only' : null))}
      </>)
    );
  };
  // A render function, not a component: a component defined in here would be a new type on every render,
  // so React would remount the scenario cards each tick of the decision timer and a click could miss.
  const wrap = (k: 'a' | 'b', tone: string | null, children: ReactNode) => onPick ? (
    <button type="button" onClick={() => onPick(k)} data-plan-view-scenario={k} data-plan-pick={k}
      title={`New trade on Scenario ${k.toUpperCase()}: its direction, target and planned R filled in — the rows are yours to score.`}
      className="group block w-full rounded-[calc(14px*var(--rk))] border p-3 text-left transition-[transform,box-shadow,border-color] duration-150 hover:-translate-y-0.5 active:scale-[0.985]"
      style={{ borderColor: 'var(--glass-stroke)', background: 'var(--glass-fill)', ['--pick' as string]: tone ?? 'var(--accent)' }}
      onMouseEnter={(e) => { e.currentTarget.style.borderColor = `rgb(${tone ?? 'var(--accent)'} / 0.55)`; e.currentTarget.style.boxShadow = `0 8px 22px -12px rgb(${tone ?? 'var(--accent)'} / 0.55)`; }}
      onMouseLeave={(e) => { e.currentTarget.style.borderColor = 'var(--glass-stroke)'; e.currentTarget.style.boxShadow = 'none'; }}>
      {children}
    </button>
  ) : (
    <div className="rounded-[calc(14px*var(--rk))] border p-3" style={{ borderColor: 'var(--glass-stroke)', background: 'var(--glass-fill)' }} data-plan-view-scenario={k}>{children}</div>
  );
  return (
    <div className="space-y-3">
      <div className="grid gap-x-6 rounded-[calc(14px*var(--rk))] border px-3 py-2 sm:grid-cols-2" style={{ borderColor: 'var(--glass-stroke)', background: 'var(--glass-fill)' }} data-plan-view-context>
        <div>
          {row('4H direction', c.h4)}
          {row('1H agrees', c.h4 && c.h4 !== 'None' ? (c.h1Agrees ? 'Yes' : 'No') : null)}
          {row('Day bias', bias ? <span style={{ color: `rgb(${dirTone(bias)})` }}>{bias}</span> : 'No bias — both max B')}
        </div>
        <div>
          {row('Taken before the open', c.taken ? (c.taken.join(', ') || 'Nothing') : null)}
          {row('Overnight', c.overnight)}
          {row('News · open in', `${c.news ? (newsList(c.news).map((n) => localizeNy(n, day)).join(', ') || 'None') : '—'} · ${c.open ?? '—'}${c.openRef ? ` (${OPEN_REF_LABEL[c.openRef].short})` : ''}`)}
          {c.drawSide && row('Draw', `${c.drawSide}${c.drawLevel ? ` · ${drawLabel(c.drawLevel, c.drawSide)}` : ''}`)}
        </div>
      </div>
      {/* What the Read strip said when the plan was saved, and the blackout: older plans had neither. */}
      {(c.read?.length || c.blackout?.length) ? (
        <div className="flex flex-wrap gap-1.5" data-plan-view-read>
          {(c.read ?? []).map((f) => <span key={f} className="rounded-full border px-2 py-0.5 text-[11px]" style={{ borderColor: 'rgb(var(--amber) / 0.5)', background: 'rgb(var(--amber) / 0.1)', color: 'rgb(var(--amber))' }}>{f}</span>)}
          {blackoutLines(c.blackout, day).map((l) => <span key={l} className="rounded-full border px-2 py-0.5 text-[11px] font-semibold" style={{ borderColor: `rgb(${LOSS} / 0.5)`, color: `rgb(${LOSS})` }} data-plan-view-blackout>{l}</span>)}
        </div>
      ) : c.read ? <p className="text-[11px]" style={faint}>Read: no conflicts</p> : null}
      <div className="grid gap-3 sm:grid-cols-2">{card('a')}{card('b')}</div>
      <p className="rounded-[calc(14px*var(--rk))] border px-3 py-2 text-[12px]" style={{ borderColor: 'var(--glass-stroke)', background: 'var(--glass-fill)', ...dim }}>
        <b style={{ color: 'var(--text)' }}>Scenario C</b> — {localizeNy(SCENARIO_C, day)}
      </p>
    </div>
  );
}

/* ───────────────────────── Step 1's plan strip ───────────────────────── */

/** The day's two plans, one line each, above the chart. The card matching the trade's direction is outlined — a hint, never a pick. */
export type PlanCard = { k: 'a' | 'b'; dir: string | null; line: string | null; capped?: boolean };

/**
 * The plan section on Step 1: always there, always one height, so the chart
 * under it never moves. A and B side by side when there is a plan; when there
 * is none, a warning in the same space saying so — and what that means.
 */
export function PlanStrip({ cards, direction, title, empty, action, warning }: {
  cards: PlanCard[] | null; direction: 'Long' | 'Short' | null;
  /** A warning said in the strip itself (no extra height): "Entry inside the news blackout". */
  warning?: string | null;
  /** What the plan is: "Day 2 · Wed Mar 4", "This morning's prep". */
  title: string;
  /** No plan: what that means for this trade. */
  empty: ReactNode;
  action?: ReactNode;
}) {
  if (!cards) {
    return (
      <div className="flex h-[3.25rem] items-center justify-between gap-3 rounded-[calc(14px*var(--rk))] border px-3 text-[11.5px]" data-plan-strip="none"
        style={{ borderColor: 'rgb(var(--amber) / 0.5)', background: 'rgb(var(--amber) / 0.08)' }}>
        <p className="min-w-0 leading-snug" data-no-plan>
          <b style={{ color: 'rgb(var(--amber))' }}>No plan · </b><span style={dim}>{empty}</span>
        </p>
        {action}
      </div>
    );
  }
  return (
    <div className="grid h-[3.25rem] gap-2 md:grid-cols-2" data-plan-strip="plan" title={title}>
      {cards.map((c) => {
        const match = direction != null && c.dir === direction;
        return (
          <div key={c.k} className="flex min-w-0 flex-col justify-center rounded-[calc(14px*var(--rk))] border px-3 text-[11.5px]" data-plan-card={c.k} data-match={match || undefined}
            style={{ borderColor: match ? 'rgb(var(--accent))' : 'var(--glass-stroke)', background: 'var(--glass-fill)', boxShadow: match ? '0 0 0 1px rgb(var(--accent) / 0.3)' : undefined }}>
            <span className="truncate text-[10.5px]" style={faint}>
              <b className="text-[11.5px]" style={{ color: c.dir ? `rgb(${dirTone(c.dir)})` : 'var(--text)' }}>{c.k.toUpperCase()}</b>
              {c.dir && <span style={{ color: `rgb(${dirTone(c.dir)})` }}> · {c.dir}</span>}
              {c.capped && ' · max B'} · {title}
              {warning && c.k === 'a' && <b className="ml-1" style={{ color: `rgb(${LOSS})` }} data-blackout-warning> · {warning}</b>}
            </span>
            <span className="block truncate" style={dim} title={c.line ?? undefined}>{c.line ?? 'Not written.'}</span>
          </div>
        );
      })}
    </div>
  );
}

/** The summary line without its leading direction (the card already says it). */
export const stripDir = (line: string) => line.replace(/^(Long|Short|direction —) · /, '');

/** A replay day's A and B, as plan cards. */
export const replayCards = (day: ReplayDay): PlanCard[] => {
  // The locked original, as everywhere else (planOf); an amendment only flags the day.
  const s = day.scenarios;
  const capped = noBiasCap(day.context);
  // The card already says the direction; the line starts at the zones.
  return (['a', 'b'] as const).map((k) => ({ k, dir: s[k].dir, line: stripDir(summaryLine(s[k])), capped }));
};
