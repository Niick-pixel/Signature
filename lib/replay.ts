import { localizeNy, nyToLocal } from './localTime';
/*
  Replay plans (048): two plans per replay day, built from taps only, before
  replaying a session in FX Replay. The morning check-in does the same for
  Demo, Live, Eval and Funded; a replay day is its backtest twin. Pure — the
  storage is db/replay.ts.
*/

export const H4 = ['Bull', 'Bear', 'None'] as const;
export const OVERNIGHT = ['Highs run', 'Lows run', 'Both', 'Neither'] as const;
/** The levels a session can have run before the open: tapped once, they leave the zones and the targets. */
export const TAKEN_LEVELS = ['Asia high', 'Asia low', 'London high', 'London low', 'PDH', 'PDL', 'PWH', 'PWL'] as const;
export const NOTHING_TAKEN = 'Nothing taken';
const HIGH_LEVELS = new Set(['Asia high', 'London high', 'PDH', 'PWH']);
/** Overnight, derived from the taken levels (never tapped): which side was run. */
export function overnightOf(taken: readonly string[]): (typeof OVERNIGHT)[number] {
  const hi = taken.some((t) => HIGH_LEVELS.has(t)); const lo = taken.some((t) => !HIGH_LEVELS.has(t));
  return hi && lo ? 'Both' : hi ? 'Highs run' : lo ? 'Lows run' : 'Neither';
}
/** A 1H+ swing that started a displacement leg and is still untaken after several sessions. */
export const MAJOR_SWING_HELP = 'A 1H+ swing that started a displacement leg and is still untaken after several sessions.';
export const NEWS = ['None', 'Data at 8:30 ET', 'Data at 10:00 ET', 'Afternoon FOMC or speaker'] as const;
export const OPEN_LOCATIONS = ['Premium', 'EQ', 'Discount'] as const;
export const CONFIRMS = ['Sweep + iFVG close', 'HTF FVG delivery + iFVG close', 'SMT with ES', 'CISD'] as const;
/**
 * The confirmation is the strategy itself, the same every day: shown in the plan, never picked. Older days
 * that picked one keep what they picked (ReplayScenario.confirm); a new day stores none.
 */
export const CONFIRM_RULE = { trigger: 'Sweep + iFVG close', extra: 'HTF FVG delivery + iFVG close' } as const;
export const confirmText = (picked: readonly string[]) => (picked.length ? picked.join(', ') : `${CONFIRM_RULE.trigger} · ${CONFIRM_RULE.extra} for extra`);
export const RR_BANDS = ['<1.5', '1.5–2', '2+'] as const;
/**
 * What cancels a scenario — as many as apply (a list since the kill switch became multiple choice; a day
 * planned before held one, read in by parseScenario). The first six are the originals, kept for old days.
 */
export const KILLS = [
  'Never reaches the zone', '5m closes through the zone', 'Opposing HTF gap forms', 'Not triggered by 10:30', "Takes the other side's liquidity first",
  'Triggered before the market open',
  'Target hit before the trigger', 'Sweep but no inversion', '1H closes against the bias', 'Red folder inside the killzone', 'Other scenario triggers first',
] as const;
/**
 * Kill switches, split. STANDING: true every day, never tapped — shown collapsed as "Always on". TODAY: tapped for
 * the day (at least one, or "Standing only"). The red folder is ticked by itself on a morning with a release in the
 * window (AUTO_NEWS_KILL). Older plans keep whatever they stored.
 */
export const STANDING_KILLS = ['Never reaches the zone', 'Not triggered by 10:30', 'Triggered before the market open', 'Target hit before the trigger',
  'Sweep but no inversion', '5m closes through the zone', 'Other scenario triggers first'] as const;
export const TODAY_KILLS = ["Takes the other side's liquidity first", 'Opposing HTF gap forms', '1H closes against the bias', 'Red folder inside the killzone'] as const;
export const AUTO_NEWS_KILL = 'Red folder inside the killzone';
/** The chip that says no kill switch today beyond the standing rules (stored as standingOnly, never as a kill switch). */
export const STANDING_ONLY = 'Standing only';
/** Today's draw on liquidity: the side, then the level on it (pair values, read for the side). */
export const DRAW_SIDES = ['Above', 'Below', 'Unclear'] as const;
export const DRAW_LEVELS = ['PDH/PDL', 'PWH/PWL', 'Session H/L', 'EQH/EQL', 'Major swing H/L', 'HTF FVG'] as const;
/** What Premium / EQ / Discount is measured against (Settings → Trades). */
export const OPEN_REFS = ['pd', 'overnight', '4h'] as const;
export const OPEN_REF_LABEL: Record<(typeof OPEN_REFS)[number], { short: string; long: string }> = {
  pd: { short: 'vs PD range', long: "the previous day's range" },
  overnight: { short: 'vs overnight range', long: 'the overnight range' },
  '4h': { short: 'vs 4H dealing range', long: 'the 4H dealing range' },
};
export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'] as const;
export const DAY_OUTCOMES = ['A', 'B', 'C', 'unplanned', 'both'] as const;
export const DAY_OUTCOME_LABEL: Record<DayOutcome, string> = {
  A: 'A played', B: 'B played', C: 'Neither (C)', unplanned: 'Something unplanned happened', both: 'Both',
};
export const TOOK = ['yes', 'passed', 'missed'] as const;
export const TOOK_LABEL: Record<Took, string> = { yes: 'Yes', passed: 'Passed', missed: 'Missed' };
export const SCENARIO_C = 'Neither trigger zone reached by 10:30, or price chops through both: no trade.';
export const MAX_ZONES = 2;
/** First targets per scenario: up to three (the first, and where it may run next). */
export const MAX_TARGETS = 3;

export type Dir = 'Long' | 'Short';
export type DayOutcome = (typeof DAY_OUTCOMES)[number];
export type Took = (typeof TOOK)[number];

export interface ReplayContext {
  h4: (typeof H4)[number] | null;
  h1Agrees: boolean | null;
  overnight: (typeof OVERNIGHT)[number] | null;
  /** The levels run before the open; [] = nothing taken; null = not answered (a day planned before it was asked). */
  taken: string[] | null;
  /**
   * The day's news, any number of releases (["None"] = none; null = not answered). A day planned when news
   * was one choice reads in as a list of one.
   */
  news: Array<(typeof NEWS)[number]> | null;
  open: (typeof OPEN_LOCATIONS)[number] | null;
  /** Today's draw on liquidity: the side, then the level on it (a pair value, read for the side). Absent on older days. */
  drawSide?: (typeof DRAW_SIDES)[number] | null;
  drawLevel?: (typeof DRAW_LEVELS)[number] | null;
  /** What Premium / EQ / Discount was measured against when the plan was saved (Settings). */
  openRef?: (typeof OPEN_REFS)[number] | null;
  /** The Read strip's badges as shown when the plan was saved — warnings only, for Stats, never for a grade. */
  read?: string[];
  /** No-entry windows from the news, New York "HH:MM" (morning plans only). */
  blackout?: Array<{ from: string; to: string }>;
}
export interface ReplayScenario {
  dir: Dir | null;
  zones: string[];
  confirm: string[];
  /** First targets, up to MAX_TARGETS (a day planned before held one: `target`, read in by withTargets). */
  targets: string[];
  /** Rough R: no longer asked (the rules already require 1.5R or more); a day planned before keeps its answer. */
  rr: (typeof RR_BANDS)[number] | null;
  /** Kill switches, any number (a day planned before held one, `kill`, read in by parseScenario). New plans tap only today's (TODAY_KILLS). */
  kills: (typeof KILLS)[number][];
  /** The runner: a far draw past the first target, optional, never the first target itself. */
  runner?: string | null;
  /** No kill switch for today beyond the standing rules (STANDING_KILLS) — tapped on purpose. */
  standingOnly?: boolean;
}
export interface ReplayScenarios { a: ReplayScenario; b: ReplayScenario }

export interface ReplayDay {
  id: string; sitting_id: string; sequence: number; replay_date: string; weekday: string | null; instrument: string | null;
  context: ReplayContext; scenarios: ReplayScenarios;
  locked_at: string | null; amended_at: string | null; amended_context: ReplayContext | null; amended_scenarios: ReplayScenarios | null;
  outcome: DayOutcome | null; took_a: Took | null; took_b: Took | null; closed_at: string | null; ends_sitting: boolean; created_at: string;
}

export const emptyContext = (): ReplayContext => ({ h4: null, h1Agrees: null, overnight: null, taken: null, news: null, open: null, drawSide: null, drawLevel: null });
export const emptyScenario = (): ReplayScenario => ({ dir: null, zones: [], confirm: [], targets: [], rr: null, kills: [], runner: null, standingOnly: false });
/** A stored scenario of either age: one planned before targets were a list held `target` (a string). */
export function withTargets(sc: unknown): ReplayScenario {
  const raw = (sc && typeof sc === 'object' ? sc : {}) as Partial<ReplayScenario> & { target?: unknown };
  const o = { ...emptyScenario(), ...raw } as ReplayScenario & { target?: unknown };
  // Read what was stored, not the empty default: an old day has no `targets`, only `target`.
  const targets = Array.isArray(raw.targets) ? raw.targets.filter((t): t is string => typeof t === 'string') : typeof raw.target === 'string' ? [raw.target] : [];
  const { target: _old, ...rest } = o; void _old;
  return { ...rest, targets: targets.slice(0, MAX_TARGETS) };
}
export const withTargetsAll = (s: unknown): ReplayScenarios => {
  const o = (s && typeof s === 'object' ? s : {}) as Record<string, unknown>;
  return { a: withTargets(o.a), b: withTargets(o.b) };
};
export const emptyScenarios = (): ReplayScenarios => ({ a: emptyScenario(), b: emptyScenario() });

/** The day bias, derived, never tapped: the 4H direction when the 1H agrees, otherwise no bias. */
export function dayBias(c: Pick<ReplayContext, 'h4' | 'h1Agrees'>): Dir | null {
  if (c.h1Agrees !== true) return null;
  return c.h4 === 'Bull' ? 'Long' : c.h4 === 'Bear' ? 'Short' : null;
}
const opposite = (d: Dir): Dir => (d === 'Long' ? 'Short' : 'Long');

/**
 * The scenarios' directions: A is with the bias (filled from it); with no
 * bias, A's is tapped. B is always the other way.
 */
export function withDirections(c: ReplayContext, s: ReplayScenarios): ReplayScenarios {
  const bias = dayBias(c);
  const aDir = bias ?? s.a.dir;
  return { a: { ...s.a, dir: aDir }, b: { ...s.b, dir: aDir ? opposite(aDir) : null } };
}

/** No bias: both scenarios are capped at B, as the grade caps an unplanned trade. */
export const noBiasCap = (c: Pick<ReplayContext, 'h4' | 'h1Agrees'>): boolean => dayBias(c) == null;

/** [either side, high (for a short), low (for a long)]. */
const SIDED: ReadonlyArray<readonly [string, string, string]> = [
  ['Asia H/L', 'Asia high', 'Asia low'], ['London H/L', 'London high', 'London low'], ['PDH/PDL', 'PDH', 'PDL'], ['PWH/PWL', 'PWH', 'PWL'],
  ['EQH/EQL', 'EQH', 'EQL'], ['ITH/ITL', 'ITH', 'ITL'], ['Major swing H/L', 'Major swing high', 'Major swing low'],
];
const HTF_FVGS = ['HTF FVG 5m', 'HTF FVG 15m', 'HTF FVG 1H', 'HTF FVG 4H'] as const;
/**
 * The trigger zones a scenario can use: the high side for a short, the low
 * side for a long (both while the direction is unknown); the data wick only
 * on a news day.
 */
export function zoneOptions(dir: Dir | null, news: ReplayContext['news'] | string | null, taken: readonly string[] | null = null): string[] {
  const t = new Set(taken ?? []);
  const sided = SIDED.flatMap(([both, hi, lo]) => {
    if (dir === 'Short') return t.has(hi) ? [] : [hi];
    if (dir === 'Long') return t.has(lo) ? [] : [lo];
    return t.has(hi) && t.has(lo) ? [] : [both];
  });
  // No HTF FVG zones any more: whether price delivered from a higher-timeframe gap is the trade form's
  // "HTF origin", read at the decision — a plan does not need it to say where to wait. Old days keep theirs.
  return [...sided, ...(hasNews(news) ? ['Data wick'] : [])];
}
/** The releases a day's news holds ("None" and an unanswered day hold none). Takes a stored single value too. */
export function newsList(news: ReplayContext['news'] | string | null | undefined): Array<(typeof NEWS)[number]> {
  const xs = Array.isArray(news) ? news : typeof news === 'string' ? [news] : [];
  return xs.filter((x): x is (typeof NEWS)[number] => (NEWS as readonly string[]).includes(x) && x !== 'None');
}
export const hasNews = (news: ReplayContext['news'] | string | null | undefined): boolean => newsList(news).length > 0;
/** The levels each pair target stands for, [high side, low side]: what "taken" can rule out. */
const TARGET_LEVELS: Record<string, [string[], string[]]> = {
  'PDH/PDL': [['PDH'], ['PDL']], 'PWH/PWL': [['PWH'], ['PWL']], 'Session H/L': [['Asia high', 'London high'], ['Asia low', 'London low']],
};
/**
 * First targets: the data wick only on a news day. A target already run
 * before the open is gone — a long aims above, a short below, so it is the
 * side the scenario aims at that has to be untaken (every level of it).
 */
export function targetOptions(news: ReplayContext['news'] | string | null, dir: Dir | null = null, taken: readonly string[] | null = null): string[] {
  const t = new Set(taken ?? []);
  const gone = (o: string) => {
    const sides = TARGET_LEVELS[o];
    if (!sides) return false;
    const all = (xs: string[]) => xs.every((x) => t.has(x));
    return dir === 'Long' ? all(sides[0]) : dir === 'Short' ? all(sides[1]) : all(sides[0]) && all(sides[1]);
  };
  return [...(hasNews(news) ? ['Data wick'] : []), 'PDH/PDL', 'PWH/PWL', 'Session H/L', 'EQH/EQL', 'ITH/ITL', 'Major swing H/L', 'HTF FVG'].filter((o) => !gone(o));
}

/**
 * A pair target with part of its side run before the open: which levels are
 * still there to aim at, so the chip says it ("Session H/L · London high")
 * rather than read as a level already taken. Null when the whole side is
 * untaken, or the direction is not known yet.
 */
export function targetLeft(o: string, dir: Dir | null, taken: readonly string[] | null): string | null {
  const sides = TARGET_LEVELS[o];
  if (!sides || !dir || !taken?.length) return null;
  const side = dir === 'Long' ? sides[0] : sides[1];
  const left = side.filter((x) => !taken.includes(x));
  return left.length && left.length < side.length ? left.join(', ') : null;
}

/**
 * The plan kept in step with the context, as everything else is: a zone or a
 * target that is no longer offered (run before the open, the wrong side after
 * a change of direction, a data wick with no news) is let go.
 */
export function tidyScenarios(c: ReplayContext, s: ReplayScenarios): ReplayScenarios {
  const one = (sc: ReplayScenario): ReplayScenario => {
    const zones = zoneOptions(sc.dir, c.news, c.taken);
    const targets = targetOptions(c.news, sc.dir, c.taken);
    return { ...sc, zones: sc.zones.filter((z) => zones.includes(z) || (HTF_FVGS as readonly string[]).includes(z)), targets: sc.targets.filter((t) => targets.includes(t)) };
  };
  return { a: one(s.a), b: one(s.b) };
}

/** A rough R under 1.5 cannot produce a trade (the grade says No trade under 1.5R). */
export const rrWarning = (rr: ReplayScenario['rr']): string | null => (rr === '<1.5' ? "This scenario can't produce a trade." : null);

/** What is still owed before "Lock & play". Confirmation is part of the plan; nothing is typed. */
export function lockMissing(c: ReplayContext, raw: ReplayScenarios): string[] {
  const s = tidyScenarios(c, withDirections(c, raw));
  const out: string[] = [];
  if (!c.h4) out.push('4H direction');
  if (c.h4 && c.h4 !== 'None' && c.h1Agrees == null) out.push('1H agrees');
  if (c.taken == null && !c.overnight) out.push('taken before the open');
  if (!c.news?.length) out.push('news');
  if (!c.open) out.push('open location');
  if (!c.drawSide) out.push('draw side');
  else if (c.drawSide !== 'Unclear' && !c.drawLevel && drawLevelOptions(c.drawSide, c.taken).length) out.push('draw level');
  for (const [k, sc] of [['A', s.a], ['B', s.b]] as const) {
    if (!sc.dir) out.push(`${k}: direction`);
    if (!sc.zones.length) out.push(`${k}: trigger zone`);
    if (sc.targets.length !== 1) out.push(`${k}: first target`);
    if (!sc.standingOnly && !sc.kills.some((x) => (TODAY_KILLS as readonly string[]).includes(x))) out.push(`${k}: kill switch (today, or Standing only)`);
  }
  return out;
}

/** One line per scenario, for the plan strip and the exports. */
export function scenarioLine(s: ReplayScenario): string {
  const route = `${s.zones.join(' + ') || 'no zone'}${s.targets.length ? ` → ${s.targets.map((t) => dirLabel(t, s.dir)).join(' / ')}` : ''}${s.runner ? ` · runner ${dirLabel(s.runner, s.dir)}` : ''}`;
  return [s.dir ?? '—', route, s.rr ? `${s.rr}R` : null, s.kills.length ? `kill: ${s.kills.map((k) => localizeNy(k)).join(' / ')}` : s.standingOnly ? 'standing rules only' : null].filter(Boolean).join(' · ');
}

/**
 * The scenario at a glance, read for its direction — the line on top of each scenario card, in the New trade
 * plan strip and on the dashboard: "Long · London low / ITL → ITH · runner Major swing high".
 */
export function summaryLine(s: Pick<ReplayScenario, 'dir' | 'zones' | 'targets' | 'runner'>): string {
  const zones = s.zones.map((z) => dirLabel(z, s.dir === 'Long' ? 'Short' : s.dir === 'Short' ? 'Long' : null)).join(' / ') || '—';
  const first = s.targets.length > 1 ? s.targets.map((t) => dirLabel(t, s.dir)).join(' / ') : s.targets[0] ? dirLabel(s.targets[0], s.dir) : '—';
  return [s.dir ?? 'direction —', `${zones} → ${first}`, s.runner ? `runner ${dirLabel(s.runner, s.dir)}` : null].filter(Boolean).join(' · ');
}

/** The plan a day is read by: always the locked original — an amendment is shown beside it, never instead. */
export const planOf = (d: Pick<ReplayDay, 'context' | 'scenarios'>) => ({ context: d.context, scenarios: d.scenarios });

/**
 * "Copy yesterday's scenarios": the two scenarios only. The context — 4H, 1H, taken before the open, news, open
 * location, the draw — is read fresh every day and never copied.
 */
export function copyScenarios(d: Pick<ReplayDay, 'scenarios'> | null): ReplayScenarios {
  if (!d) return emptyScenarios();
  const one = (sc: ReplayScenario): ReplayScenario => ({ ...emptyScenario(), zones: [...sc.zones], confirm: [...sc.confirm],
    targets: sc.targets.length === 1 ? [...sc.targets] : [], runner: sc.runner ?? null,
    kills: sc.kills.filter((k) => (TODAY_KILLS as readonly string[]).includes(k) && k !== AUTO_NEWS_KILL), standingOnly: Boolean(sc.standingOnly) });
  return { a: one(d.scenarios.a), b: one(d.scenarios.b) };
}

/** "Copy last day": the plan without its date, lock, amendment, outcome or taken levels. */
export function copyPlan(d: Pick<ReplayDay, 'context' | 'scenarios'> | null): { context: ReplayContext; scenarios: ReplayScenarios } {
  if (!d) return { context: emptyContext(), scenarios: emptyScenarios() };
  // What was run before the open is the new day's own answer, never yesterday's.
  return { context: { ...emptyContext(), ...d.context, taken: null, overnight: null }, scenarios: { a: { ...d.scenarios.a, zones: [...d.scenarios.a.zones], confirm: [...d.scenarios.a.confirm], targets: [...d.scenarios.a.targets] }, b: { ...d.scenarios.b, zones: [...d.scenarios.b.zones], confirm: [...d.scenarios.b.confirm], targets: [...d.scenarios.b.targets] } } };
}

/** The weekday of a YYYY-MM-DD date, or null on a weekend. */
export function weekdayOf(date: string): (typeof WEEKDAYS)[number] | null {
  const d = new Date(`${date}T12:00:00Z`).getUTCDay();
  return d >= 1 && d <= 5 ? WEEKDAYS[d - 1] : null;
}
/** The next weekday after a date (Friday → Monday): the default for the next replay day. */
export function nextWeekday(date: string): string {
  const d = new Date(`${date}T12:00:00Z`);
  do d.setUTCDate(d.getUTCDate() + 1); while (d.getUTCDay() === 0 || d.getUTCDay() === 6);
  return d.toISOString().slice(0, 10);
}
/** A backtest's date on its replay day: the replayed date, at the session's usual time (New York). */
export const SESSION_TIME: Record<string, string> = { Asia: '20:00', London: '03:00', 'NY AM': '09:45', 'NY Lunch': '12:00', 'NY PM': '13:30' };
/** Stored on the trader's clock, like every other trade: the session's New York time read locally on that date. */
export const replayTradeDate = (replayDate: string, session: string) => `${replayDate}T${nyToLocal(SESSION_TIME[session] ?? '09:45', replayDate)}`;

/** "Did I take it?", read off the trades that day linked to that scenario: a take wins over a pass, a pass over a miss. */
export function tookFromTrades(trades: ReadonlyArray<{ plan_scenario?: string | null; decision?: string | null }>, scenario: 'A' | 'B'): Took | null {
  const on = trades.filter((t) => t.plan_scenario === scenario);
  if (on.some((t) => t.decision === 'take')) return 'yes';
  if (on.some((t) => t.decision === 'pass')) return 'passed';
  if (on.some((t) => t.decision === 'missed')) return 'missed';
  return null;
}
/** Which scenarios a day's outcome says played. */
export const playedOf = (o: DayOutcome | null): Array<'A' | 'B'> => (o === 'A' ? ['A'] : o === 'B' ? ['B'] : o === 'both' ? ['A', 'B'] : []);

/* ───────────────────────── reading a plan for its direction ───────────────────────── */

/** A pair value's label for a direction's target (a long aims at highs, a short at lows); a zone is read with the other side. */
const PAIR_LABEL: Record<string, [string, string]> = {
  'PDH/PDL': ['PDH', 'PDL'], 'PWH/PWL': ['PWH', 'PWL'], 'Session H/L': ['Session high', 'Session low'], 'EQH/EQL': ['EQH', 'EQL'],
  'ITH/ITL': ['ITH', 'ITL'], 'Major swing H/L': ['Major swing high', 'Major swing low'], 'HTF FVG': ['HTF FVG above', 'HTF FVG below'],
  'Asia H/L': ['Asia high', 'Asia low'], 'London H/L': ['London high', 'London low'],
};
/** The label a target chip shows for its scenario's direction ("PWH/PWL" → "PWH" for a long). The stored value is unchanged. */
export function dirLabel(value: string, dir: Dir | null | undefined): string {
  const p = PAIR_LABEL[value];
  return p && dir ? (dir === 'Long' ? p[0] : p[1]) : value;
}
/** A draw level read for its side: Above → the high, Below → the low. */
export const drawLabel = (level: string, side: ReplayContext['drawSide']) => dirLabel(level, side === 'Above' ? 'Long' : side === 'Below' ? 'Short' : null);
/** The draw's levels on a side, without any already run before the open (as the trigger zones and targets). */
export function drawLevelOptions(side: ReplayContext['drawSide'], taken: readonly string[] | null): string[] {
  if (side !== 'Above' && side !== 'Below') return [];
  const t = new Set(taken ?? []);
  return DRAW_LEVELS.filter((o) => { const sides = TARGET_LEVELS[o]; return !sides || !(side === 'Above' ? sides[0] : sides[1]).every((x) => t.has(x)); });
}
/** The levels a group hides because they were run before the open — said under the group, so they are gone on purpose. */
export function hiddenTaken(kind: 'zones' | 'targets', dir: Dir | null, taken: readonly string[] | null): string[] {
  const t = taken ?? [];
  const HIGH = ['Asia high', 'London high', 'PDH', 'PWH']; const LOW = ['Asia low', 'London low', 'PDL', 'PWL'];
  // A long waits below (lows) and aims above (highs); a short the reverse. Unknown direction: both.
  const side = kind === 'zones' ? (dir === 'Long' ? LOW : dir === 'Short' ? HIGH : [...HIGH, ...LOW]) : (dir === 'Long' ? HIGH : dir === 'Short' ? LOW : [...HIGH, ...LOW]);
  return side.filter((x) => t.includes(x));
}
/** A plan saved when a scenario could hold up to three first targets, and held more than one: read apart, never guessed. */
export const isLegacyMultiTarget = (sc: Pick<ReplayScenario, 'targets'>) => sc.targets.length > 1;

/* ───────────────────────── what a tap does (the builders' chips, kept here so they are tested) ───────────────────────── */

/** First target: one level. Picking the runner's level takes it out of Runner. */
export const firstTargetPatch = (sc: Pick<ReplayScenario, 'runner'>, v: string | null): Partial<ReplayScenario> =>
  ({ targets: v ? [v] : [], runner: v && sc.runner === v ? null : sc.runner ?? null });
/** Runner: optional, one level, never the first target — picking the first target's level here moves it out of First target. */
export const runnerPatch = (sc: Pick<ReplayScenario, 'targets'>, v: string | null): Partial<ReplayScenario> =>
  ({ runner: v, targets: v && sc.targets.length === 1 && sc.targets[0] === v ? [] : [...sc.targets] });
/** The kill-switch chips' value: today's taps, and "Standing only". */
export const killChips = (sc: Pick<ReplayScenario, 'kills' | 'standingOnly'>): string[] =>
  [...sc.kills.filter((k) => (TODAY_KILLS as readonly string[]).includes(k)), ...(sc.standingOnly ? [STANDING_ONLY] : [])];
/**
 * A tap on the kill switches. "Standing only" and today's chips exclude each other (the red folder ticked by the
 * news stays). An older plan's other kill switches stay as stored.
 */
export function killsPatch(sc: Pick<ReplayScenario, 'kills' | 'standingOnly'>, v: string[], autoNews = false): Partial<ReplayScenario> {
  const before = killChips(sc);
  const fresh = v.filter((x) => !before.includes(x));
  const standingOnly = fresh.includes(STANDING_ONLY) ? true : fresh.length ? false : v.includes(STANDING_ONLY);
  const today = standingOnly ? v.filter((x) => x === AUTO_NEWS_KILL && autoNews) : v.filter((x) => x !== STANDING_ONLY);
  return { kills: [...sc.kills.filter((k) => !(TODAY_KILLS as readonly string[]).includes(k)), ...today] as ReplayScenario['kills'], standingOnly };
}
/** The red folder, ticked and locked while a release is in the window (morning plans); let go when none is. */
export const withNewsKill = (sc: ReplayScenario, autoNews: boolean): ReplayScenario => ({
  ...sc, kills: autoNews ? (sc.kills.includes(AUTO_NEWS_KILL) ? sc.kills : [...sc.kills, AUTO_NEWS_KILL]) : sc.kills.filter((k) => k !== AUTO_NEWS_KILL),
  standingOnly: autoNews ? false : sc.standingOnly,
});
/** News chips: several releases; "None" stands alone and clears the others, and a release clears "None". */
export function nextNews(prev: ReplayContext['news'], v: string[]): ReplayContext['news'] {
  const fresh = v.filter((x) => !(prev ?? []).includes(x as never));
  const next = fresh.includes('None') ? ['None'] : v.filter((x) => x !== 'None');
  return next.length ? next as ReplayContext['news'] : null;
}
/** After "Copy yesterday's scenarios": the groups copied, each dimmed and not done until tapped once. */
export const copiedGroups = (s: ReplayScenarios): string[] => (['a', 'b'] as const).flatMap((k) => [
  ...(s[k].zones.length ? [`${k}-zones`] : []), ...(s[k].targets.length ? [`${k}-target`] : []),
  ...(s[k].runner ? [`${k}-runner`] : []), ...(s[k].kills.length || s[k].standingOnly ? [`${k}-kill`] : []),
]);
const COPIED_NAME: Record<string, string> = { zones: 'trigger zone', target: 'first target', runner: 'runner', kill: 'kill switch' };
/** What "Still to tap" adds for copied groups not yet confirmed. */
export const copiedMissing = (ids: Iterable<string>): string[] => [...ids].map((id) => `${id[0].toUpperCase()}: confirm the copied ${COPIED_NAME[id.slice(2)] ?? id.slice(2)}`);

/* ───────────────────────── news: the window, the blackout, the Read strip ───────────────────────── */

/** The releases' New York times, in minutes past midnight. FOMC or a speaker is the afternoon: outside the window. */
const NEWS_AT: Partial<Record<(typeof NEWS)[number], number>> = { 'Data at 8:30 ET': 510, 'Data at 10:00 ET': 600 };
/** The trade window, New York minutes: the cash open to the "Not triggered by" cutoff (10:30 New York). */
export const TRADE_WINDOW = { from: 570, to: 630 } as const;
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
/** The releases inside the trade window, with their New York minute. */
export function newsInWindow(news: ReplayContext['news']): Array<{ item: (typeof NEWS)[number]; at: number }> {
  return newsList(news).flatMap((item) => { const at = NEWS_AT[item]; return at != null && at >= TRADE_WINDOW.from && at <= TRADE_WINDOW.to ? [{ item, at }] : []; });
}
/** No entries from five minutes before each release in the window until its 5m candle closes. New York "HH:MM". */
export function newsBlackouts(news: ReplayContext['news']): Array<{ from: string; to: string }> {
  return newsInWindow(news).map(({ at }) => ({ from: hhmm(at - 5), to: hhmm(Math.floor(at / 5) * 5 + 5) }));
}
/** Is a New York minute inside one of the plan's blackouts? (the trade form's warning). */
export function inBlackout(blackout: ReadonlyArray<{ from: string; to: string }> | undefined, nyMinute: number): boolean {
  const m = (x: string) => { const [h, mm] = x.split(':').map(Number); return h * 60 + mm; };
  return (blackout ?? []).some((b) => nyMinute >= m(b.from) && nyMinute < m(b.to));
}

/**
 * The Read strip: what the context says against itself — amber warnings, derived, never tapped, never part of a
 * grade or a cap. `news` off (the backtest builder): the news is plain context there, no badge.
 */
export function readFlags(c: ReplayContext, day?: string, opts: { news?: boolean } = {}): string[] {
  const bias = dayBias(c);
  const taken = c.taken ?? [];
  const out: string[] = [];
  if (bias === 'Long' && c.open === 'Premium') out.push('Long from premium: A needs a discount retrace first');
  if (bias === 'Short' && c.open === 'Discount') out.push('Short from discount: A needs a premium retrace first');
  if (bias === 'Long' && ['PDH', 'London high', 'Asia high', 'PWH'].some((x) => taken.includes(x))) out.push('Buyside already run pre-open: is the draw above still there?');
  if (bias === 'Short' && ['PDL', 'London low', 'Asia low', 'PWL'].some((x) => taken.includes(x))) out.push('Sellside already run pre-open: is the draw below still there?');
  if (bias && ((c.drawSide === 'Above' && bias === 'Short') || (c.drawSide === 'Below' && bias === 'Long'))) out.push('Draw disagrees with bias');
  if (c.drawSide === 'Unclear') out.push('No clear draw');
  if (c.overnight === 'Both') out.push('Both sides run overnight: chop risk, C more likely');
  if (opts.news !== false) {
    for (const { at } of newsInWindow(c.news)) out.push(`Data at ${nyToLocal(at, day)} inside the window`);
    for (const item of newsList(c.news)) {
      const at = NEWS_AT[item];
      if (at != null && at < TRADE_WINDOW.from) out.push(`Data at ${nyToLocal(at, day)} before the open`);
    }
    if (newsList(c.news).includes('Afternoon FOMC or speaker')) out.push('Afternoon event: flat before it');
  }
  return out;
}
/** The blackout as the Read strip says it, on the trader's clock: "No entries 08:55–09:05". */
export const blackoutLines = (b: ReadonlyArray<{ from: string; to: string }> | undefined, day?: string) =>
  (b ?? []).map((x) => `No entries ${nyToLocal(x.from, day)}–${nyToLocal(x.to, day)}`);

/* ───────────────────────── parsing (the API's input) ───────────────────────── */

const pick = <T extends string>(v: unknown, list: readonly T[]): T | null => (typeof v === 'string' && (list as readonly string[]).includes(v) ? v as T : null);
const ALL_ZONES = [...new Set([...zoneOptions(null, 'Data at 8:30 ET'), ...zoneOptions('Long', 'Data at 8:30 ET'), ...zoneOptions('Short', 'Data at 8:30 ET'), ...HTF_FVGS])];
const ALL_TARGETS = targetOptions('Data at 8:30 ET', null, null);

export function parseContext(v: unknown): ReplayContext {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const taken = Array.isArray(o.taken) ? [...new Set(o.taken.filter((x): x is string => typeof x === 'string' && (TAKEN_LEVELS as readonly string[]).includes(x)))] : null;
  return {
    h4: pick(o.h4, H4), h1Agrees: typeof o.h1Agrees === 'boolean' ? o.h1Agrees : null,
    // Answered with the taken levels: overnight follows them. An older day keeps the overnight it was given.
    overnight: taken ? overnightOf(taken) : pick(o.overnight, OVERNIGHT), taken,
    // News: a list now; a day planned when it was one choice reads in as a list of one. "None" stands alone.
    news: (() => {
      const xs = Array.isArray(o.news) ? o.news : typeof o.news === 'string' ? [o.news] : null;
      if (!xs) return null;
      const ok = [...new Set(xs.filter((x): x is (typeof NEWS)[number] => typeof x === 'string' && (NEWS as readonly string[]).includes(x)))];
      return ok.includes('None') && ok.length > 1 ? ok.filter((x) => x !== 'None') : ok.length ? ok : null;
    })(),
    open: pick(o.open, OPEN_LOCATIONS),
    drawSide: pick(o.drawSide, DRAW_SIDES), drawLevel: pick(o.drawLevel, DRAW_LEVELS), openRef: pick(o.openRef, OPEN_REFS),
    ...(Array.isArray(o.read) ? { read: o.read.filter((x): x is string => typeof x === 'string').slice(0, 20) } : {}),
    ...(Array.isArray(o.blackout) ? { blackout: (o.blackout as Array<Record<string, unknown>>).filter((b) => b && typeof b.from === 'string' && typeof b.to === 'string').map((b) => ({ from: b.from as string, to: b.to as string })).slice(0, 6) } : {}),
  };
}
function parseScenario(v: unknown): ReplayScenario {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const list = (x: unknown, allowed: readonly string[], max = 99) => (Array.isArray(x) ? [...new Set(x.filter((y): y is string => typeof y === 'string' && allowed.includes(y)))].slice(0, max) : []);
  return {
    dir: pick(o.dir, ['Long', 'Short'] as const), zones: list(o.zones, ALL_ZONES, MAX_ZONES), confirm: list(o.confirm, CONFIRMS),
    targets: list(Array.isArray(o.targets) ? o.targets : typeof o.target === 'string' ? [o.target] : [], ALL_TARGETS, MAX_TARGETS),
    rr: pick(o.rr, RR_BANDS),
    kills: list(Array.isArray(o.kills) ? o.kills : typeof o.kill === 'string' ? [o.kill] : [], KILLS) as ReplayScenario['kills'],
    runner: (() => { const r = typeof o.runner === 'string' && ALL_TARGETS.includes(o.runner) ? o.runner : null; return r; })(),
    standingOnly: o.standingOnly === true,
  };
}
export function parseScenarios(v: unknown, context: ReplayContext): ReplayScenarios {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  return tidyScenarios(context, withDirections(context, { a: parseScenario(o.a), b: parseScenario(o.b) }));
}

/** A replay day for the Markdown exports: its heading, then the locked plan (and the amendment, flagged). */
export function replayDayLines(d: ReplayDay): { heading: string; lines: string[] } {
  const bias = dayBias(d.context);
  const plan = (c: ReplayContext, s: ReplayScenarios) => [
    `- **Context:** 4H ${c.h4 ?? '—'}${c.h4 && c.h4 !== 'None' ? `, 1H ${c.h1Agrees ? 'agrees' : 'does not agree'}` : ''} → bias ${dayBias(c) ?? 'none (both scenarios max B)'} · overnight ${c.overnight ?? '—'}${c.taken ? ` (taken: ${c.taken.join(', ') || 'nothing'})` : ''} · news ${c.news ? (newsList(c.news).join(', ') || 'none') : '—'} · open in ${c.open ?? '—'}${c.drawSide ? ` · draw ${c.drawSide}${c.drawLevel ? ` ${drawLabel(c.drawLevel, c.drawSide)}` : ''}` : ''}`,
    `- **Scenario A:** ${scenarioLine(s.a)} · confirm: ${confirmText(s.a.confirm)}`,
    `- **Scenario B:** ${scenarioLine(s.b)} · confirm: ${confirmText(s.b.confirm)}`,
    `- **Scenario C:** ${SCENARIO_C}`,
  ];
  const took = [d.took_a && `A ${TOOK_LABEL[d.took_a].toLowerCase()}`, d.took_b && `B ${TOOK_LABEL[d.took_b].toLowerCase()}`].filter(Boolean).join(', ');
  return {
    heading: `Replay day ${d.sequence} · ${d.weekday ?? ''} ${d.replay_date}${d.amended_at ? ' · AMENDED' : ''}${bias ? ` · bias ${bias}` : ' · no bias'}`,
    lines: [
      ...plan(d.context, d.scenarios),
      ...(d.amended_at && d.amended_context && d.amended_scenarios ? ['- **Amended after locking** (the original above is what counts):', ...plan(d.amended_context, d.amended_scenarios).map((l) => `  ${l}`)] : []),
      `- **What played out:** ${d.outcome ? DAY_OUTCOME_LABEL[d.outcome] : 'not closed yet'}${took ? ` · ${took}` : ''}`,
    ],
  };
}

/* ───────────── a scenario tapped in the plan: Step 1, part filled ───────────── */

/** The plan's target labels → Step 1's stored target_type values (lib/decision V2_TARGETS). */
const PLAN_TARGET_TYPE: Record<string, string> = {
  'PDH/PDL': 'PDH/PDL', 'PWH/PWL': 'Weekly high/low', 'Session H/L': 'Session high/low', 'EQH/EQL': 'EQH/EQL',
  'ITH/ITL': 'ITH/ITL', 'Major swing H/L': 'Major swing H/L', 'HTF FVG': 'HTF FVG (1H/4H)', 'Data wick': 'Data wick',
};
/** The rough R band → Step 1's planned R, at the band's low end (the honest one); under 1.5 is left to tap. */
const PLAN_RR: Record<string, string> = { '1.5–2': '1.5', '2+': '2' };

export interface PlanPrefill { scenario: 'A' | 'B'; direction: Dir | null; target_type: string | null; planned_rr: string | null }

/**
 * What a scenario tapped on the plan fills in on Step 1: the scenario, its direction, its first target and
 * its rough R. Facts the plan already holds — never a row of the rubric, which is read off the chart each time.
 * The locked original is used, never the amendment (planOf).
 */
export function planPrefill(day: Pick<ReplayDay, 'context' | 'scenarios'>, k: 'a' | 'b'): PlanPrefill {
  const s = tidyScenarios(day.context, withDirections(day.context, day.scenarios))[k];
  return {
    scenario: k === 'a' ? 'A' : 'B',
    direction: s.dir,
    // The first of its targets: Step 1 stores one target type.
    target_type: s.targets[0] ? PLAN_TARGET_TYPE[s.targets[0]] ?? null : null,
    planned_rr: s.rr ? PLAN_RR[s.rr] ?? null : null,
  };
}

/**
 * The same from the morning's chart prep (a real account): its scenario, direction, first target type (when
 * Step 1 can store it) and rough R. The prep's answers are read as saved, a single target or a list.
 */
export function prepPrefill(answers: Record<string, unknown>, k: 'a' | 'b'): PlanPrefill {
  const dir = answers[`plans.${k}Dir`];
  const t = answers[`plans.${k}Target`];
  const first = Array.isArray(t) ? (t.find((x) => typeof x === 'string') as string | undefined) ?? null : typeof t === 'string' ? t : null;
  const rr = answers[`plans.${k}RR`];
  return {
    scenario: k === 'a' ? 'A' : 'B',
    direction: dir === 'Long' || dir === 'Short' ? dir : null,
    target_type: first && STEP1_TARGETS.has(first) ? first : null,
    planned_rr: typeof rr === 'string' ? PLAN_RR[rr] ?? null : null,
  };
}
/** Step 1's target types (lib/decision V2_TARGETS values), kept here so this file imports nothing. */
const STEP1_TARGETS = new Set(['Data wick', 'PDH/PDL', 'Weekly high/low', 'Session high/low', 'EQH/EQL', 'ITH/ITL', 'Major swing H/L', 'HTF FVG (1H/4H)', 'Other']);

/**
 * Fired by a tapped scenario: an open Step 1 takes it (and sets `taken`); otherwise New trade opens with
 * ?plan=a|b (and &from=prep&account=… for the morning's plan on a real account).
 */
export const PLAN_PREFILL = 'signature:plan-prefill';
/** The accounts the morning's plan can be traded on: real ones (a backtest has its replay day's plan). */
export const PLAN_ACCOUNTS = ['Live', 'Demo', 'Eval', 'Funded'] as const;
export type PlanSource = 'replay' | 'prep';
export type PlanPrefillEvent = CustomEvent<{ k: 'a' | 'b'; taken: boolean; source?: PlanSource; account?: string }>;
