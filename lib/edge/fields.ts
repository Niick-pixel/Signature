/**
 * The field registry: every trade field the Edge Engine can read, with when
 * it was knowable and whether it is a fact or a judgement. The engine
 * iterates this list — adding a field here makes it analyzable everywhere.
 *
 * timing
 *  - pre      known before the entry (the setup). The only fields a
 *             predictive module may read (the leakage firewall).
 *  - in       during the trade (times, size).
 *  - outcome  how it ended (R, exit, excursion).
 *  - post     reflection written afterwards (tags, lesson, regrade).
 *  - meta     who and where (source, account, rubric, session) — for
 *             stratifying and filtering, never a predictor.
 * objective   a fact read off the chart, rather than a judgement that
 *             hindsight can colour (grade, confidence, calm).
 */
import { CHECKLIST_PHASES, HTF_BIASES, PREMIUM_DISCOUNTS, SESSIONS, SETUP_TYPES, TARGET_TYPES, isBacktest, isHypothetical } from '../domain';
import {
  BIAS_TIMEFRAMES, EMOTIONS_AFTER, ENTRY_METHODS, EXIT_REASONS, FVG_QUALITIES, LIQUIDITY_EVENTS, MAE_BUCKETS, MFE_BUCKETS,
  MOVED_TO_BE, PLANNED_RR_VALUES, SMT_STATES, STOP_METHODS, TIMEFRAMES, TRI_ANSWERS, closureLetter, closureScore,
} from '../anatomy';
import type { Trade } from '../types';
import { HTF_ORIGINS, LEG_LOCATIONS, ROWS, gradeV2, rubricFamily } from '../decision';
import type { TradeState } from './state';

export type Timing = 'pre' | 'in' | 'outcome' | 'post' | 'meta';
export type FieldValue = string | number | boolean | null;

export interface FieldDef {
  key: string;
  label: string;
  kind: 'cat' | 'num' | 'bool';
  options?: readonly string[];
  /** Numeric fields: the scale, for distances. */
  range?: readonly [number, number];
  timing: Timing;
  objective: boolean;
  source: 'trade' | 'derived';
  /** A pre field the predictive modules use. Off for pre fields that only restate another (the checklist score). */
  predictor: boolean;
  /** Checklist items: the rubric's points, the prior for the learned setup score. */
  points?: number;
  get: (t: Trade) => FieldValue;
}

/** The state the engine attached (lib/edge/state withState); absent outside the engine. */
const st = (t: Trade) => (t as Trade & { __state?: TradeState }).__state;
const col = (key: keyof Trade) => (t: Trade) => (t[key] ?? null) as FieldValue;
const tri = (key: keyof Trade) => (t: Trade) => (t[key] == null ? null : Boolean(t[key]));

/** Where the trade came from: live, demo, eval (Eval and Funded), backtest, missed. */
export function sourceOf(account: string): 'live' | 'demo' | 'eval' | 'backtest' | 'missed' {
  if (isBacktest(account)) return 'backtest';
  if (isHypothetical(account)) return 'missed';
  return account === 'Live' ? 'live' : account === 'Demo' ? 'demo' : 'eval';
}

/** The session, as a killzone: outside when the checklist says the entry was outside one. */
function killzone(t: Trade): FieldValue {
  if (t.chk_killzone === false) return 'Outside';
  return t.session === 'NY Lunch' ? 'Outside' : t.session ?? null;
}

type Item = { kind: string; key: string; points: number; label: string };
const CHECK_ITEMS = (CHECKLIST_PHASES as readonly { items: readonly Item[] }[]).flatMap((p) => [...p.items]).filter((i) => i.kind === 'box' && i.key.startsWith('chk_'));

export const FIELDS: FieldDef[] = [
  // ── meta: stratify, never predict
  { key: 'source', label: 'Source', kind: 'cat', options: ['live', 'demo', 'eval', 'backtest', 'missed'], timing: 'meta', objective: true, source: 'derived', predictor: false, get: (t) => sourceOf(t.account) },
  { key: 'account', label: 'Account', kind: 'cat', timing: 'meta', objective: true, source: 'trade', predictor: false, get: col('account') },
  { key: 'rubric_version', label: 'Rubric', kind: 'num', timing: 'meta', objective: true, source: 'trade', predictor: false, get: col('rubric_version') },
  { key: 'rubric_family', label: 'Rubric family', kind: 'cat', options: ['v2', 'legacy', 'custom'], timing: 'meta', objective: true, source: 'derived', predictor: false, get: (t) => rubricFamily(t) },
  { key: 'session_index', label: 'Replay session', kind: 'num', timing: 'meta', objective: true, source: 'trade', predictor: false, get: col('session_index') },

  // ── pre: the setup
  { key: 'direction', label: 'Direction', kind: 'cat', options: ['Long', 'Short'], timing: 'pre', objective: true, source: 'trade', predictor: true, get: col('direction') },
  { key: 'setup_type', label: 'Setup', kind: 'cat', options: SETUP_TYPES, timing: 'pre', objective: true, source: 'trade', predictor: true, get: col('setup_type') },
  { key: 'killzone', label: 'Killzone', kind: 'cat', options: [...SESSIONS.filter((s) => s !== 'NY Lunch'), 'Outside'], timing: 'pre', objective: true, source: 'derived', predictor: true, get: killzone },
  { key: 'htf_bias', label: 'HTF bias', kind: 'cat', options: HTF_BIASES, timing: 'pre', objective: false, source: 'trade', predictor: false, get: col('htf_bias') },
  { key: 'with_bias', label: 'With the HTF bias', kind: 'bool', timing: 'pre', objective: false, source: 'derived', predictor: true,
    get: (t) => (t.htf_bias === 'With bias' ? true : t.htf_bias === 'Against bias' ? false : null) },
  { key: 'htf_bias_tf', label: 'Bias timeframe', kind: 'cat', options: BIAS_TIMEFRAMES, timing: 'pre', objective: true, source: 'trade', predictor: true, get: col('htf_bias_tf') },
  { key: 'range_location', label: 'Range location', kind: 'cat', options: PREMIUM_DISCOUNTS, timing: 'pre', objective: true, source: 'trade', predictor: false, get: col('premium_discount') },
  { key: 'location_aligned', label: 'Right side of the range', kind: 'bool', timing: 'pre', objective: true, source: 'derived', predictor: true,
    get: (t) => (!t.premium_discount ? null : t.premium_discount === 'Equilibrium' ? null
      : t.direction === 'Long' ? t.premium_discount === 'Discount' : t.premium_discount === 'Premium') },
  { key: 'liquidity_event', label: 'Liquidity event', kind: 'cat', options: LIQUIDITY_EVENTS, timing: 'pre', objective: true, source: 'trade', predictor: true, get: col('liquidity_event') },
  { key: 'sweep_tier', label: 'Sweep', kind: 'cat', options: ['major', 'minor', 'none'], timing: 'pre', objective: false, source: 'trade', predictor: true, get: col('sweep_tier') },
  { key: 'sweep_tf', label: 'Sweep timeframe', kind: 'cat', options: TIMEFRAMES, timing: 'pre', objective: true, source: 'trade', predictor: true, get: col('sweep_tf') },
  { key: 'fvg_tf', label: 'FVG timeframe', kind: 'cat', options: TIMEFRAMES, timing: 'pre', objective: true, source: 'trade', predictor: true, get: col('fvg_tf') },
  { key: 'entry_tf', label: 'Entry timeframe', kind: 'cat', options: TIMEFRAMES, timing: 'pre', objective: true, source: 'trade', predictor: true, get: col('entry_tf') },
  { key: 'fvg_quality', label: 'FVG quality', kind: 'cat', options: FVG_QUALITIES, timing: 'pre', objective: false, source: 'trade', predictor: true, get: col('fvg_quality') },
  // Signature Grade's singular-gap gate (047) is this column: one clean gap, or more than one.
  { key: 'fvg_overlap', label: 'FVG', kind: 'cat', options: ['Clean', 'Overlapping gaps'], timing: 'pre', objective: true, source: 'derived', predictor: true,
    get: (t) => (t.singular_gap == null ? null : t.singular_gap ? 'Clean' : 'Overlapping gaps') },
  { key: 'candle_strength', label: 'Candle strength', kind: 'num', range: [0, 4], timing: 'pre', objective: false, source: 'trade', predictor: false, get: col('candle_strength') },
  { key: 'inversion_speed', label: 'Inversion speed', kind: 'num', range: [0, 3], timing: 'pre', objective: false, source: 'trade', predictor: false, get: col('inversion_speed') },
  { key: 'rr_score', label: 'R:R score', kind: 'num', range: [0, 3], timing: 'pre', objective: false, source: 'trade', predictor: false, get: col('rr_score') },
  { key: 'closure_score', label: 'Closure score', kind: 'num', range: [0, 10], timing: 'pre', objective: false, source: 'derived', predictor: true, get: (t) => closureScore(t) },
  { key: 'closure_letter', label: 'Closure grade', kind: 'cat', options: ['A+', 'A', 'A-', 'B+', 'B', 'B-', 'C', 'F'], timing: 'pre', objective: false, source: 'derived', predictor: false, get: (t) => closureLetter(closureScore(t)) },
  { key: 'cisd', label: 'CISD', kind: 'bool', timing: 'pre', objective: true, source: 'trade', predictor: true, get: tri('cisd') },
  { key: 'smt_state', label: 'SMT (NQ vs ES)', kind: 'cat', options: SMT_STATES, timing: 'pre', objective: true, source: 'trade', predictor: true, get: col('smt_state') },
  // One target per trade, from the current, mutually exclusive list. A retired value ("Horizontal liquidity
  // pool" overlaps EQH/EQL, PDH/PDL and session levels) can't be placed in it, so it reads as unanswered
  // here — and the integrity banner lists those trades to re-tag.
  { key: 'target_type', label: 'Target', kind: 'cat', options: TARGET_TYPES, timing: 'pre', objective: true, source: 'trade', predictor: true,
    get: (t) => {
      // A Signature Grade miss (the clock ran out) may be saved before a target was picked: the column can't be empty, so it
      // reads "Other". That is a default, not an answer — unset at the decision, so null here, never imputed.
      if (rubricFamily(t) === 'v2' && t.decision === 'missed' && t.target_type === 'Other') return null;
      return (TARGET_TYPES as readonly string[]).includes(t.target_type ?? '') ? t.target_type : null;
    } },
  { key: 'into_eq_pool', label: 'Into an EQ pool', kind: 'bool', timing: 'pre', objective: true, source: 'trade', predictor: true, get: tri('into_eq_pool') },
  { key: 'planned_rr', label: 'Planned R:R', kind: 'cat', options: PLANNED_RR_VALUES, timing: 'pre', objective: true, source: 'trade', predictor: true, get: col('planned_rr') },
  { key: 'entry_method', label: 'Entry', kind: 'cat', options: ENTRY_METHODS, timing: 'pre', objective: true, source: 'trade', predictor: true, get: col('entry_method') },
  { key: 'stop_method', label: 'Stop', kind: 'cat', options: STOP_METHODS, timing: 'pre', objective: true, source: 'trade', predictor: true, get: col('stop_method') },
  ...CHECK_ITEMS.map((i): FieldDef => ({
    key: i.key, label: i.label, kind: 'bool', timing: 'pre', objective: i.key !== 'chk_htf_bias' && i.key !== 'chk_displacement_fvg',
    source: 'trade', predictor: true, points: i.points, get: tri(i.key as keyof Trade),
  })),
  // ── pre, Signature Grade (046–048): set at the decision, before the outcome. Null on every legacy trade, and null on a v2
  // trade where it was left unset at the decision — never imputed (Data checks counts them as "unset at decision").
  // The rows are judgements scored under a clock; the scenario, the leg and the origin are read off the chart.
  ...ROWS.map((r): FieldDef => ({
    key: r.key, label: `v2 ${r.label}`, kind: 'cat', options: ['0', '1', '2'], timing: 'pre', objective: false, source: 'trade', predictor: true,
    get: (t) => (t[r.key] == null ? null : String(t[r.key])),
  })),
  { key: 'plan_scenario', label: 'Scenario', kind: 'cat', options: ['A', 'B', 'none'], timing: 'pre', objective: true, source: 'trade', predictor: true, get: col('plan_scenario') },
  { key: 'v2_cap', label: 'Capped at B by', kind: 'cat', options: ['No cap', 'Scenario B', 'Unplanned', 'Leg side'], timing: 'pre', objective: true, source: 'derived', predictor: true,
    get: (t) => {
      if (rubricFamily(t) !== 'v2' || t.plan_scenario == null || t.leg_location == null) return null;
      const c = gradeV2(t).caps[0]?.id;
      return c == null ? 'No cap' : c === 'scenario-b' ? 'Scenario B' : c === 'unplanned' ? 'Unplanned' : c === 'leg' ? 'Leg side' : null;
    } },
  { key: 'leg_location', label: 'Leg location', kind: 'cat', options: LEG_LOCATIONS, timing: 'pre', objective: true, source: 'trade', predictor: true, get: col('leg_location') },
  { key: 'htf_origin', label: 'HTF origin', kind: 'cat', options: HTF_ORIGINS, timing: 'pre', objective: true, source: 'trade', predictor: true, get: col('htf_origin') },
  { key: 'checklist_score', label: 'Checklist score', kind: 'num', range: [0, 100], timing: 'pre', objective: false, source: 'trade', predictor: false, get: col('checklist_score') },
  { key: 'grade', label: 'Grade', kind: 'cat', options: ['A+', 'A', 'B', 'C', 'D', 'F'], timing: 'pre', objective: false, source: 'trade', predictor: false, get: col('grade_letter') },
  { key: 'pre_state', label: 'Calm before entry', kind: 'num', range: [1, 5], timing: 'pre', objective: false, source: 'trade', predictor: true, get: col('pre_state') },
  { key: 'confidence_at_entry', label: 'Confidence', kind: 'num', range: [1, 5], timing: 'pre', objective: false, source: 'trade', predictor: false, get: col('confidence_at_entry') },
  // ── pre, derived from the journal: the state the trade was taken in (lib/edge/state)
  { key: 'trade_no', label: 'Trade of the day', kind: 'cat', options: ['1st', '2nd', '3rd+'], timing: 'pre', objective: true, source: 'derived', predictor: true,
    get: (t) => { const n = st(t)?.tradeNo; return n == null ? null : n >= 3 ? '3rd+' : n === 2 ? '2nd' : '1st'; } },
  { key: 'after_result', label: 'Came after', kind: 'cat', options: ['First of the day', 'A win', 'A loss', 'A breakeven'], timing: 'pre', objective: true, source: 'derived', predictor: true,
    get: (t) => { const a = st(t)?.after; return a == null ? null : ({ first: 'First of the day', win: 'A win', loss: 'A loss', be: 'A breakeven' } as const)[a]; } },
  { key: 'losses_in_row_before', label: 'Losses in a row before', kind: 'cat', options: ['0', '1', '2+'], timing: 'pre', objective: true, source: 'derived', predictor: true,
    get: (t) => { const n = st(t)?.lossesInRowBefore; return n == null ? null : n >= 2 ? '2+' : String(n); } },
  { key: 'day_r_before', label: 'Day so far', kind: 'cat', options: ['Up', 'Flat', 'Down'], timing: 'pre', objective: true, source: 'derived', predictor: true,
    get: (t) => { const s = st(t); if (!s || s.tradeNo == null || s.tradeNo === 1) return null; return s.rBefore! > 0.1 ? 'Up' : s.rBefore! < -0.1 ? 'Down' : 'Flat'; } },
  { key: 'news_conflict', label: 'Red-folder day', kind: 'bool', timing: 'pre', objective: true, source: 'derived', predictor: true, get: (t) => st(t)?.newsConflict ?? null },
  { key: 'graded_first', label: 'Graded before the outcome', kind: 'bool', timing: 'meta', objective: true, source: 'derived', predictor: false, get: (t) => !t.graded_post_hoc },

  // ── in: during the trade
  { key: 'entry_time', label: 'Entry time', kind: 'cat', timing: 'in', objective: true, source: 'trade', predictor: false, get: col('entry_time') },
  { key: 'contracts', label: 'Contracts', kind: 'num', timing: 'in', objective: true, source: 'trade', predictor: false, get: col('contracts') },

  // ── outcome
  { key: 'r_multiple', label: 'R', kind: 'num', timing: 'outcome', objective: true, source: 'trade', predictor: false, get: col('r_multiple') },
  { key: 'outcome', label: 'Outcome', kind: 'cat', timing: 'outcome', objective: true, source: 'trade', predictor: false, get: col('outcome') },
  { key: 'exit_reason', label: 'Exit', kind: 'cat', options: EXIT_REASONS, timing: 'outcome', objective: true, source: 'trade', predictor: false, get: col('exit_reason') },
  { key: 'mfe_bucket', label: 'Max in favour', kind: 'cat', options: MFE_BUCKETS, timing: 'outcome', objective: true, source: 'trade', predictor: false, get: col('mfe_bucket') },
  { key: 'mae_bucket', label: 'Max heat', kind: 'cat', options: MAE_BUCKETS, timing: 'outcome', objective: true, source: 'trade', predictor: false, get: col('mae_bucket') },
  { key: 'target_hit_later', label: 'Target hit later', kind: 'cat', options: TRI_ANSWERS, timing: 'outcome', objective: true, source: 'trade', predictor: false, get: col('target_hit_later') },
  { key: 'moved_to_be', label: 'Moved to BE', kind: 'cat', options: MOVED_TO_BE, timing: 'outcome', objective: true, source: 'trade', predictor: false, get: col('moved_to_be') },
  { key: 'mfe_r', label: 'Max R reached', kind: 'num', timing: 'outcome', objective: true, source: 'trade', predictor: false, get: col('mfe_r') },
  { key: 'pnl_dollars', label: 'P&L', kind: 'num', timing: 'outcome', objective: true, source: 'trade', predictor: false, get: col('pnl_dollars') },

  // ── post: reflection
  { key: 'mistake_tags', label: 'Mistake tags', kind: 'cat', timing: 'post', objective: false, source: 'trade', predictor: false, get: (t) => (t.mistake_tags ?? []).join('|') || null },
  { key: 'rule_breaks_manual', label: 'Rules you broke', kind: 'cat', timing: 'post', objective: false, source: 'trade', predictor: false, get: (t) => (t.rule_breaks_manual ?? []).join('|') || null },
  { key: 'regrade', label: 'Honest re-grade', kind: 'cat', timing: 'post', objective: false, source: 'trade', predictor: false, get: col('regrade') },
  { key: 'blind_grade', label: 'Blind grade', kind: 'cat', timing: 'post', objective: false, source: 'trade', predictor: false, get: col('blind_grade') },
  { key: 'emotion_after', label: 'Emotion after', kind: 'cat', options: EMOTIONS_AFTER, timing: 'post', objective: false, source: 'trade', predictor: false, get: col('emotion_after') },
  { key: 'lesson', label: 'Lesson', kind: 'cat', timing: 'post', objective: false, source: 'trade', predictor: false, get: col('lesson') },
  { key: 'explanation', label: 'Explanation', kind: 'cat', timing: 'post', objective: false, source: 'trade', predictor: false, get: col('explanation') },
];

/**
 * The fields Signature Grade asks at the decision (Step 1): left unset there, they stay null and are counted as
 * "unset at decision" (lib/edge/integrity), never filled in. Confidence is asked too; it is registered above
 * (confidence_at_entry), a judgement and not a predictor until its own calibration pass.
 */
export const V2_DECISION_FIELDS = ['row_sweep', 'row_inversion', 'row_path', 'row_target', 'fvg_overlap', 'planned_rr', 'plan_scenario', 'leg_location', 'htf_origin', 'target_type', 'entry_method', 'confidence_at_entry'] as const;

/** The leakage firewall: the only fields a predictive module may read. */
export const PREDICTORS: readonly FieldDef[] = FIELDS.filter((f) => f.timing === 'pre' && f.predictor);

export function field(key: string): FieldDef | undefined {
  return FIELDS.find((f) => f.key === key);
}

/** Share of trades with each field recorded — the engine reports it, and works with what is there. */
export function completeness(trades: readonly Trade[], fields: readonly FieldDef[] = FIELDS): Array<{ key: string; label: string; timing: Timing; filled: number; n: number }> {
  return fields.map((f) => ({ key: f.key, label: f.label, timing: f.timing, filled: trades.filter((t) => f.get(t) != null).length, n: trades.length }));
}

/* ── tier 3 (200+ trades): two-way interactions and a regime split ── */

/** Two pre fields crossed: "PDH/PDL × NY AM". Pre, so the firewall lets it through; shrunk twice as hard. */
export function interaction(a: string, b: string): FieldDef | null {
  const fa = field(a); const fb = field(b); if (!fa || !fb) return null;
  const lv = (f: FieldDef, v: FieldValue) => (v == null ? null : f.kind === 'num' ? ((v as number) >= ((f.range?.[0] ?? 0) + (f.range?.[1] ?? 1)) / 2 ? `${f.label} high` : `${f.label} low`) : f.kind === 'bool' ? `${f.label}: ${v ? 'yes' : 'no'}` : String(v));
  return { key: `${a}×${b}`, label: `${fa.label} × ${fb.label}`, kind: 'cat', timing: 'pre', objective: fa.objective && fb.objective, source: 'derived', predictor: true,
    get: (t) => { const x = lv(fa, fa.get(t)); const y = lv(fb, fb.get(t)); return x == null || y == null ? null : `${x} × ${y}`; } };
}
export const INTERACTIONS: Array<[string, string]> = [['liquidity_event', 'killzone'], ['closure_score', 'target_type'], ['entry_method', 'killzone']];

/** A volatility regime from the stop size in points: wider than the median of the trades in view, or not. */
export function regimeField(trades: readonly Trade[]): FieldDef | null {
  const pts = trades.map((t) => t.stop_points).filter((v): v is number => v != null && v > 0).sort((a, b) => a - b);
  if (pts.length < 20) return null;
  const med = pts[Math.floor(pts.length / 2)];
  return { key: 'regime', label: 'Volatility regime (stop size)', kind: 'cat', options: ['Wide stops', 'Tight stops'], timing: 'pre', objective: true, source: 'derived', predictor: true,
    get: (t) => (t.stop_points == null || t.stop_points <= 0 ? null : t.stop_points > med ? 'Wide stops' : 'Tight stops') };
}
