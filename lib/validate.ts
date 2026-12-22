import {
  ACCOUNT_VALUES, BACKTEST, CHECKLIST_ITEMS, signForOutcome, CONTEXT_FLAGS, DIRECTIONS, HTF_BIASES, INSTRUMENTS, MISTAKE_TAG_VALUES,
  OUTCOMES, PREMIUM_DISCOUNTS, REASONS, REGRADES, RENAMED_TARGET_TYPES, SESSIONS, SETUP_TYPES, SKIP_REASONS,
  SWEEP_TIERS, TARGET_TYPE_VALUES, TRADE_STATUSES, BE_TRIGGERS, SWING_COUNTS, R_BUCKETS, MANAGEMENTS, HTF_GAPS, STOP_PLACEMENTS, WORKED_TAG_VALUES, MARKET_TAG_VALUES, MGMT_PLANS, PARTIAL_LEVELS,
  type ChecklistKey, type Regrade, type TradeStatus, type WorkedTag, type MarketTag, type ContextFlag, type MistakeTag, type Tri,
} from './domain';
import { localStamp } from './day';
import { REGRADE_HINT, regradeAllowed, type GradeLetter } from './grade';
import { CURRENT_RUBRIC, HTF_DELIVERIES, SWEEP_LEVELS, gradeUnder } from './rubric';
import { MIN_EXPLANATION, MIN_LESSON, MIN_PASS_EXPLANATION, type TradeInput } from './types';
import { sanitizeOverrides } from './overrides';
import {
  BIAS_TIMEFRAMES, EMOTIONS_AFTER, ENTRY_METHODS, EXIT_REASONS, FVG_QUALITIES, LIQUIDITY_EVENTS, MAE_BUCKETS, MFE_BUCKETS,
  MOVED_TO_BE, PLANNED_RR_VALUES, SMT_STATES, STOP_METHODS, TIMEFRAMES, TRI_ANSWERS,
} from './anatomy';
import { TRADE_RULES } from './ruleBook';
import { HTF_ORIGINS, PASS_REASONS } from './decision';
import { gradeCustom, readRecord } from './customRubric';

/**
 * Whose standard a piece of writing is held to.
 *
 * The minimums went up. Applied naively that makes every trade written under
 * the old rule impossible to save again — open one to correct its P&L and the
 * app refuses until you have written seventy more characters about a trade
 * from three weeks ago. That is the app becoming a gatekeeper over its own
 * history, which is the one thing it must never be.
 *
 * So the floor applies to what you write, not to what is already on record.
 * Pass `previous` on an edit: text that is byte-identical to what is stored
 * passes at any length, and the moment you change it the current floor
 * applies. Pass `restoring` for an import — those rows were authored once
 * already, under whatever rule was in force then, and a backup that will not
 * restore is not a backup.
 */
export interface WritingFloor {
  previous?: {
    explanation: string; lesson: string | null; quick_log?: boolean;
    /** The stored trade's stage, frozen letter and re-grade, for the grade-lock rules. */
    status?: TradeStatus; letter?: GradeLetter; regrade?: Regrade | null;
    /** Its stored date, kept when an undated backtest is edited without one. */
    date?: string;
    /**
     * The stored trade. An Edge Engine field (036) missing from the payload
     * keeps its stored value, so a client that does not know a field yet can
     * never wipe it — the pre-filled backtest session, a blind grade.
     */
    stored?: Record<string, unknown>;
  };
  restoring?: boolean;
}

/**
 * Validates a trade payload before it reaches SQLite. The CHECK constraints in
 * the schema are the real backstop — this exists so the UI gets a sentence it
 * can show instead of a constraint name.
 */
export function parseTradeInput(
  raw: unknown,
  floor: WritingFloor = {},
): { ok: true; value: TradeInput } | { ok: false; error: string } {
  if (typeof raw !== 'object' || raw === null) return { ok: false, error: 'Malformed trade payload.' };
  const t = raw as Record<string, unknown>;

  const oneOf = <T extends string>(field: string, allowed: readonly T[]): T | null => {
    const v = t[field];
    return typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : null;
  };
  const bool = (field: string) => t[field] === true;
  /**
   * Tri-state. Anything that is not an explicit true or false is unanswered —
   * which is the honest reading of a payload from an older client that never
   * had the question, and of a form the user did not touch.
   */
  const tri = (field: string): Tri => {
    const v = t[field];
    return v === true || v === false ? v : null;
  };
  const numOrNull = (field: string): number | null => {
    const v = t[field];
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };
  const keep = <T,>(field: string, v: T): T =>
    (t[field] === undefined && floor.previous?.stored && field in floor.previous.stored ? floor.previous.stored[field] as T : v);
  /** A whole number in [lo, hi], or null — an out-of-range tap is a bug, not a reason to refuse the save. */
  const intIn = (field: string, lo: number, hi: number): number | null => {
    const n = numOrNull(field);
    return n == null ? null : Math.min(hi, Math.max(lo, Math.round(n)));
  };
  const clamp = (n: number | null, lo: number, hi: number): number | null =>
    n == null ? null : Math.min(hi, Math.max(lo, Math.round(n)));

  /** Risk is a magnitude. A negative one silently turns every loss into a win. */
  const positiveOrNull = (field: string): number | null => {
    const n = numOrNull(field);
    return n == null || n < 0 ? null : n;
  };

  const reason = oneOf('reason', REASONS);
  if (!reason) return { ok: false, error: 'A reason is required — name why you took the trade.' };

  /** Text already on record, unchanged, is not being written now. */
  const asWritten = (value: string, before: string | null | undefined) =>
    floor.restoring === true || (before != null && value === before.trim());

  const explanation = typeof t.explanation === 'string' ? t.explanation.trim() : '';
  const lesson = typeof t.lesson === 'string' ? t.lesson.trim() : '';
  const planned = t.status === 'Planned';
  const lessonBefore = floor.previous ? (floor.previous.lesson ?? '') : undefined;
  const explanationShort = explanation.length < MIN_EXPLANATION
    && !asWritten(explanation, floor.previous?.explanation);
  const lessonShort = !planned && lesson.length < MIN_LESSON && !asWritten(lesson, lessonBefore);

  /*
    "Log it fast": whatever is written, saved as it is.

    The minimums are the form's standard for a full entry, and the full form
    keeps them. But a trade that never gets logged because the day was bad and
    the form asked for 160 characters is the worst outcome a journal has, so
    this path records anything — no minimum, no screenshot — and marks the
    record quick_log so stats can leave it out. An edit that brings a quick log
    up to the standard clears the mark; one that does not keeps it.
  */
  const screenshot_path = typeof t.screenshot_path === 'string' ? t.screenshot_path : '';
  const quick = t.quick_log === true
    || (floor.previous?.quick_log === true
      && (explanation.length < MIN_EXPLANATION || lesson.length < MIN_LESSON || !screenshot_path));

  /*
    Signature Grade (046): Step 1 saves the decision before anything is written
    about it. Until Step 2 (outcome_at), the record is "outcome pending":
    like a Planned trade, it owes no explanation, lesson or chart yet.
  */
  const decision = (['take', 'pass', 'missed'] as const).find((d) => d === t.decision)
    ?? (floor.previous?.stored?.decision as 'take' | 'pass' | 'missed' | undefined) ?? null;
  const outcomeAt = typeof t.outcome_at === 'string' && t.outcome_at ? t.outcome_at : null;
  const pendingOutcome = decision != null && !outcomeAt;
  // A custom rubric (060) asks its own steps: they are what must be answered, not Signature Grade's rows.
  const record = decision ? readRecord(floor.previous?.stored?.rubric_record ?? t.rubric_record) : null;
  if (record && decision !== 'missed' && !floor.previous && !floor.restoring) {
    const g = gradeCustom(record.definition, record.answers, typeof t.planned_rr === 'string' ? t.planned_rr : null);
    if (g.missing.length) {
      return { ok: false, error: `Still to answer before deciding: ${g.missing.map((id) => record.definition.steps.find((s) => s.id === id)?.label).join(', ')}.` };
    }
    if (record.definition.minR != null && !t.planned_rr) return { ok: false, error: 'Set the planned R before deciding. This rubric has a lowest one.' };
  }
  if (decision && !record && !floor.previous && !floor.restoring) {
    const rows = ['row_sweep', 'row_inversion', 'row_path', 'row_target'] as const;
    if (decision !== 'missed' && rows.some((k) => ![0, 1, 2].includes(t[k] as number))) {
      return { ok: false, error: 'Score all four rows before deciding.' };
    }
    if (decision !== 'missed' && !['A', 'B', 'none'].includes(t.plan_scenario as string)) {
      return { ok: false, error: 'Pick the scenario — A, B or Unplanned — before deciding.' };
    }
    // 047: the singular-gap gate is answered, and the planned R is set (the Target row's thresholds read it).
    if (decision !== 'missed' && typeof t.singular_gap !== 'boolean') {
      return { ok: false, error: 'Answer the singular-gap gate — one gap, or more than one — before deciding.' };
    }
    if (decision !== 'missed' && (typeof t.planned_rr !== 'string' || !t.planned_rr)) {
      return { ok: false, error: 'Set the planned R before deciding.' };
    }
  }
  // A pass or a miss is priced too: what it would have done is required once the outcome is written.
  if (decision && decision !== 'take' && outcomeAt && typeof t.would_be_r !== 'number') {
    return { ok: false, error: 'What would it have done? A pass or a miss needs its hypothetical R.' };
  }

  /*
    A pass or a miss (047 follow-up) owes less: the hypothetical R above and
    one line of explanation. The lesson is optional; the 160-character
    minimums are for trades that were taken.
  */
  const notTaken = decision === 'pass' || decision === 'missed';
  const firstOutcome = outcomeAt && !floor.previous?.stored?.outcome_at;
  if (notTaken && firstOutcome && !(Array.isArray(t.pass_reasons) && t.pass_reasons.some((x) => (PASS_REASONS as readonly string[]).includes(x as string)))) {
    return { ok: false, error: `Why was it ${decision === 'pass' ? 'passed' : 'missed'}? Pick at least one reason.` };
  }
  if (notTaken && outcomeAt && explanation.length < MIN_PASS_EXPLANATION && !asWritten(explanation, floor.previous?.explanation)) {
    return { ok: false, error: `One line of explanation — at least ${MIN_PASS_EXPLANATION} characters — on why it was ${decision === 'pass' ? 'passed' : 'missed'}.` };
  }

  if (!quick && !pendingOutcome && !notTaken) {
    if (!explanation) return { ok: false, error: 'An explanation is required.' };
    if (explanationShort) {
      return { ok: false, error: `The explanation needs at least ${MIN_EXPLANATION} characters.` };
    }
    /*
      A lesson is required once the trade has a result to learn from. Planned
      entries are exempt: there is nothing to conclude yet, and a forced
      conclusion about a trade that has not happened is worse than none.
    */
    if (lessonShort) {
      return {
        ok: false,
        error: `The lesson needs at least ${MIN_LESSON} characters — what would you do differently?`,
      };
    }
  }

  // A new full entry needs its chart. An edit never does: refusing to save a
  // correction because a chart is missing would make the record unfixable.
  if (!screenshot_path && !quick && !pendingOutcome && !floor.previous && !floor.restoring) {
    return { ok: false, error: 'A screenshot is required.' };
  }

  const instrument = oneOf('instrument', INSTRUMENTS);
  const direction = oneOf('direction', DIRECTIONS);
  const session = oneOf('session', SESSIONS);
  const setup_type = oneOf('setup_type', SETUP_TYPES);
  const htf_bias = oneOf('htf_bias', HTF_BIASES);
  const premium_discount = oneOf('premium_discount', PREMIUM_DISCOUNTS);
  // An older client or an older export may still use a name that was since
  // changed; it means the same target.
  if (typeof t.target_type === 'string' && RENAMED_TARGET_TYPES[t.target_type]) {
    t.target_type = RENAMED_TARGET_TYPES[t.target_type];
  }
  const target_type = oneOf('target_type', TARGET_TYPE_VALUES);
  const outcome = oneOf('outcome', OUTCOMES);

  const missing = Object.entries({
    instrument, direction, session, setup_type, htf_bias, premium_discount, target_type, outcome,
  }).filter(([, v]) => v === null).map(([k]) => k);
  if (missing.length) return { ok: false, error: `Invalid or missing: ${missing.join(', ')}.` };

  /*
    A backtest can be undated: replayed from a chart months back, its day is
    not worth typing and a made-up one would be worse than none. `date` then
    holds when it was logged, and a missing one is filled with now rather
    than refused — no trade is ever turned away for want of a date. Any other
    account always has a real date, so `undated` is simply dropped there.
  */
  const account = oneOf('account', ACCOUNT_VALUES) ?? 'Live';
  const undated = account === BACKTEST && t.undated === true;
  const given = typeof t.date === 'string' && !Number.isNaN(new Date(t.date).getTime()) ? t.date : null;
  // An undated backtest still sorts somewhere: by when it was logged, in local time like every other trade.
  const date = given ?? (undated ? (floor.previous?.date ?? localStamp()) : null);
  if (!date) return { ok: false, error: 'Invalid date.' };

  /*
    The sweep tier and the single gap, rubric 2's gates.

    A restore of an export written before they existed carries rubric 1's
    MAJOR box and the old singular-gap pill instead, and reads them the way
    migration 015 read the rows already here: a ticked MAJOR box is a major
    sweep, anything else unknown; a ticked pill is a yes, an unticked one
    unknown — because that pill defaulted to off.
  */
  const beforeTiers = floor.restoring === true && !(typeof t.rubric_version === 'number' && t.rubric_version >= 2)
    && t.sweep_tier === undefined;
  const sweep_tier = oneOf('sweep_tier', SWEEP_TIERS) ?? (beforeTiers && t.chk_sweep === true ? 'major' : null);
  const singular_gap: Tri = beforeTiers ? (t.singular_gap === true ? true : null) : tri('singular_gap');
  // Rubric 1's box follows the tier, so a rubric-1 trade can still be graded under rubric 1.
  const chk_sweep: Tri = sweep_tier ? sweep_tier === 'major' : tri('chk_sweep');

  /*
    Rubric 4 (trial): the liquidity event, named — picked from fixed lists,
    so the trial's tables group cleanly. Anything else reads as not named
    (dropped, never refused), which is also what an older client means.
  */
  const sweep_level = oneOf('sweep_level', SWEEP_LEVELS);
  const htf_delivery = oneOf('htf_delivery', HTF_DELIVERIES);
  const sweep_futures_confirmed = tri('sweep_futures_confirmed');

  /*
    Targets and management (021). All optional. A partial level only means
    something under plan B, so it is dropped under any other plan.
  */
  const target_hit = tri('target_hit');
  const target_fresh = tri('target_fresh');
  const opposite_taken = tri('opposite_taken');
  const mgmt_plan = oneOf('mgmt_plan', MGMT_PLANS);
  const partial_at = mgmt_plan === 'B' ? oneOf('partial_at', PARTIAL_LEVELS) : null;

  const status = oneOf('status', TRADE_STATUSES) ?? 'Settled';
  const regrade = oneOf('regrade', REGRADES);
  const previous = floor.previous;
  if (!floor.restoring && previous?.status && previous.status !== 'Planned' && status === 'Planned') {
    return {
      ok: false,
      error: 'This trade has already left Planned, so its grade at entry is locked — it cannot go back to Planned.',
    };
  }

  const value: TradeInput = {
      date,
      instrument: instrument!, direction: direction!, session: session!,
      macro_time: bool('macro_time'), macro_time_auto: t.macro_time_auto !== false,
      reason, setup_type: setup_type!, htf_bias: htf_bias!,
      // Every context flag, read the same way. Anything absent is simply false,
      // which is what an older client or an older row means by omitting it.
      ...(Object.fromEntries(CONTEXT_FLAGS.map((f) => [f, bool(f)])) as Record<ContextFlag, boolean>),
      premium_discount: premium_discount!, target_type: target_type!,
      // Every checklist answer, read the same way; absent means false, which is
      // what an older client or an unanswered box means.
      /*
        Phase 1 and Phase 2 are tri-state; Phase 3 is not.

        `tri` keeps an explicit null as "did not apply". An older client that
        never had the third state sends true/false and is unaffected, and a
        payload missing the key entirely reads as null there — which for a box
        nobody answered is the honest reading, and is exactly what the form
        already sends for a fresh trade.
      */
      ...(Object.fromEntries(CHECKLIST_ITEMS.map(
        // A gate reads unanswered as unanswered — see singular_gap above.
        (item) => [item.key, item.canBeNA || item.gate ? tri(item.key) : bool(item.key)],
      )) as Pick<TradeInput, ChecklistKey>),
      singular_gap,
      sweep_tier,
      chk_sweep,
      sweep_level,
      sweep_futures_confirmed,
      htf_delivery,
      target_hit,
      target_fresh,
      opposite_taken,
      mgmt_plan,
      partial_at,
      followed_rules: tri('followed_rules'),
      regrade,
      // Legacy single tag. Nothing writes it any more; it is preserved so the
      // values saved under the old taxonomy are not silently erased on edit.
      mistake_tag: typeof t.mistake_tag === 'string' ? t.mistake_tag : null,
      mistake_tags: Array.isArray(t.mistake_tags)
        ? (t.mistake_tags.filter(
            (v): v is MistakeTag => typeof v === 'string' && (MISTAKE_TAG_VALUES as readonly string[]).includes(v),
          ))
        : [],
      account,
      undated,
      account_label: typeof t.account_label === 'string' && t.account_label.trim()
        ? t.account_label.trim() : null,
      status,
      grade_at_entry: numOrNull('grade_at_entry'),
      // Absent means it was written in one shot, after the fact — which is what
      // every trade logged from the plain form is.
      graded_post_hoc: t.graded_post_hoc !== false,
      entry_price: numOrNull('entry_price'),
      exit_price: numOrNull('exit_price'),
      fees_dollars: positiveOrNull('fees_dollars'),
      take_profit: numOrNull('take_profit'),
      stop_loss: numOrNull('stop_loss'),
      would_have_hit_tp: t.would_have_hit_tp == null ? null : t.would_have_hit_tp === true,
      r_left_on_table: numOrNull('r_left_on_table'),
      skip_reason: oneOf('skip_reason', SKIP_REASONS),
      entry_time: typeof t.entry_time === 'string' && t.entry_time ? t.entry_time : null,
      exit_time: typeof t.exit_time === 'string' && t.exit_time ? t.exit_time : null,
      mae_r: numOrNull('mae_r'),
      mfe_r: numOrNull('mfe_r'),
      mae_points: numOrNull('mae_points'),
      mfe_points: numOrNull('mfe_points'),
      reached_1r: t.reached_1r == null ? null : t.reached_1r === true,
      // Only meaningful before the outcome was known, so it is clamped rather
      // than rejected — an out-of-range value is a bug, not a reason to refuse
      // to save the trade it belongs to.
      confidence_at_entry: clamp(numOrNull('confidence_at_entry'), 1, 5),
      would_be_r: numOrNull('would_be_r'),
      playbook_id: typeof t.playbook_id === 'string' && t.playbook_id ? t.playbook_id : null,
      contracts: numOrNull('contracts'),
      // Clamped, not rejected — nothing here is allowed to refuse a save. A
      // negative risk is a typo for a percentage, and keeping it would invert
      // the P&L, so it is dropped rather than stored.
      risk_dollars: positiveOrNull('risk_dollars'),
      risk_percent: positiveOrNull('risk_percent'),
      // Signed, unlike risk: a loss is a negative number here — made so if it
      // was typed positive (domain.ts signForOutcome).
      pnl_dollars: signForOutcome(numOrNull('pnl_dollars'), outcome!),
      stop_points: numOrNull('stop_points'),
      outcome: outcome!,
      r_multiple: signForOutcome(numOrNull('r_multiple'), outcome!),
      explanation,
      lesson: lesson || null,
      screenshot_path,
      quick_log: quick,
      worked_tags: Array.isArray(t.worked_tags)
        ? t.worked_tags.filter(
            (v): v is WorkedTag => typeof v === 'string' && (WORKED_TAG_VALUES as readonly string[]).includes(v),
          )
        : [],
      market_tags: Array.isArray(t.market_tags)
        ? t.market_tags.filter(
            (v): v is MarketTag => typeof v === 'string' && (MARKET_TAG_VALUES as readonly string[]).includes(v),
          )
        : [],
      overrides: sanitizeOverrides(t.overrides),
      // Guardrails (026). The server settles the lock time, the R and the
      // verdict itself (db/rules.ts); what arrives here is only kept as given.
      grade_locked_at: typeof t.grade_locked_at === 'string' ? t.grade_locked_at : null,
      chart_date: typeof t.chart_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(t.chart_date) ? t.chart_date : null,
      nearest_liquidity_type: typeof t.nearest_liquidity_type === 'string' && t.nearest_liquidity_type.trim()
        ? t.nearest_liquidity_type.trim().slice(0, 60) : null,
      nearest_liquidity_price: numOrNull('nearest_liquidity_price'),
      opposing_swings_between: oneOf('opposing_swings_between', SWING_COUNTS),
      r_to_nearest: numOrNull('r_to_nearest'),
      target_check_passed: tri('target_check_passed'),
      eqhl_checks: t.eqhl_checks && typeof t.eqhl_checks === 'object'
        ? (() => { const e = t.eqhl_checks as Record<string, unknown>; return { touches: e.touches === true, untested: e.untested === true, in_range: e.in_range === true }; })()
        : null,
      be_trigger: oneOf('be_trigger', BE_TRIGGERS),
      below_min_confidence: tri('below_min_confidence'),
      written_before_outcome: tri('written_before_outcome'),
      r_to_nearest_bucket: oneOf('r_to_nearest_bucket', R_BUCKETS),
      management: oneOf('management', MANAGEMENTS),
      // The Edge Engine's structured fields (036). Anything unknown reads as "not recorded". A key the payload leaves out keeps the stored value.
      session_index: keep('session_index', (() => { const n = numOrNull('session_index'); return n != null && n >= 1 ? Math.round(n) : null; })()),
      htf_bias_tf: keep('htf_bias_tf', oneOf('htf_bias_tf', BIAS_TIMEFRAMES)),
      liquidity_event: keep('liquidity_event', oneOf('liquidity_event', LIQUIDITY_EVENTS)),
      sweep_tf: keep('sweep_tf', oneOf('sweep_tf', TIMEFRAMES)),
      fvg_tf: keep('fvg_tf', oneOf('fvg_tf', TIMEFRAMES)),
      entry_tf: keep('entry_tf', oneOf('entry_tf', TIMEFRAMES)),
      fvg_quality: keep('fvg_quality', oneOf('fvg_quality', FVG_QUALITIES)),
      candle_strength: keep('candle_strength', intIn('candle_strength', 0, 4)),
      inversion_speed: keep('inversion_speed', intIn('inversion_speed', 0, 3)),
      rr_score: keep('rr_score', intIn('rr_score', 0, 3)),
      cisd: keep('cisd', tri('cisd')),
      smt_state: keep('smt_state', oneOf('smt_state', SMT_STATES)),
      into_eq_pool: keep('into_eq_pool', tri('into_eq_pool')),
      planned_rr: keep('planned_rr', oneOf('planned_rr', PLANNED_RR_VALUES)),
      entry_method: keep('entry_method', oneOf('entry_method', ENTRY_METHODS)),
      stop_method: keep('stop_method', oneOf('stop_method', STOP_METHODS)),
      pre_state: keep('pre_state', intIn('pre_state', 1, 5)),
      exit_reason: keep('exit_reason', oneOf('exit_reason', EXIT_REASONS)),
      mfe_bucket: keep('mfe_bucket', oneOf('mfe_bucket', MFE_BUCKETS)),
      mae_bucket: keep('mae_bucket', oneOf('mae_bucket', MAE_BUCKETS)),
      target_hit_later: keep('target_hit_later', oneOf('target_hit_later', TRI_ANSWERS)),
      moved_to_be: keep('moved_to_be', oneOf('moved_to_be', MOVED_TO_BE)),
      blind_grade: keep('blind_grade', typeof t.blind_grade === 'string' && ['A+', 'A', 'B', 'C', 'D', 'F'].includes(t.blind_grade) ? t.blind_grade : null),
      entry_line_x: keep('entry_line_x', (() => { const n = numOrNull('entry_line_x'); return n == null ? null : Math.min(1, Math.max(0, n)); })()),
      rule_breaks_manual: keep('rule_breaks_manual', Array.isArray(t.rule_breaks_manual)
        ? [...new Set(t.rule_breaks_manual.filter((v): v is string => typeof v === 'string' && TRADE_RULES.some((r) => r.id === v)))] : []),
      emotion_after: keep('emotion_after', oneOf('emotion_after', EMOTIONS_AFTER)),
      // The gap in the way and the stop's place (040). Unknown reads as "not recorded"; a key left out keeps the stored value.
      opposing_htf_gap: keep('opposing_htf_gap', oneOf('opposing_htf_gap', HTF_GAPS)),
      stop_placement: keep('stop_placement', oneOf('stop_placement', STOP_PLACEMENTS)),
      // The Flaw Deck (042): the active drill, and whether it was kept. A key left out keeps the stored value.
      drill_key: keep('drill_key', typeof t.drill_key === 'string' && t.drill_key.trim() ? t.drill_key.trim().slice(0, 80) : null),
      drill_kept: keep('drill_kept', oneOf('drill_kept', ['kept', 'broken', 'n/a'] as const)),
      // Which of the morning's plans it was (045). Asked, never pre-filled; a key left out keeps the stored value.
      plan_scenario: keep('plan_scenario', oneOf('plan_scenario', ['A', 'B', 'none'] as const)),
      // Signature Grade (046). Step 1's fields are locked once decided (see below and the trigger).
      ...v2Fields(t, decision, outcomeAt, floor),
      // A partial win (044) is a kind of win: on any other outcome it is cleared.
      partial_win: outcome === 'Win' ? keep('partial_win', t.partial_win === true ? true : t.partial_win === false ? false : null) : null,
  };

  /*
    Reviews can only be harsher. The re-grade is checked against the grade
    at entry: the locked one if the trade has left Planned, otherwise the one
    these answers get now. A re-grade already on record passes unchanged, so
    a trade re-graded before this rule existed stays saveable.
  */
  if (regrade && !floor.restoring && regrade !== previous?.regrade) {
    const entry = previous?.status && previous.status !== 'Planned' && previous.letter
      ? previous.letter
      : gradeUnder(CURRENT_RUBRIC, value).letter;
    if (!regradeAllowed(entry, regrade)) {
      return {
        ok: false,
        error: `The grade at entry is ${entry}, so the re-grade can be ${entry} or lower — never higher. ${REGRADE_HINT}`,
      };
    }
  }

  return { ok: true, value };
}

const ROW_KEYS = ['row_sweep', 'row_inversion', 'row_path', 'row_target'] as const;
const LOCKED_V2 = [...ROW_KEYS, 'singular_gap', 'htf_origin', 'row_times', 'leg_location', 'decision', 'decided_at', 'decision_seconds', 'decision_limit', 'grade_override', 'late_rows', 'plan_scenario', 'direction', 'planned_rr', 'rubric_id', 'rubric_rev', 'rubric_record'] as const;

/** The rubric v2 fields. On a decided trade, Step 1's come from the record, whatever the payload says. */
type V2Fields = Pick<TradeInput, 'row_sweep' | 'row_inversion' | 'row_path' | 'row_target' | 'leg_location' | 'decision' | 'decided_at'
  | 'decision_seconds' | 'decision_limit' | 'grade_override' | 'late_rows' | 'outcome_at' | 'would_be_mfe_r' | 'htf_origin' | 'row_times' | 'pass_reasons' | 'pass_main_reason' | 'replay_day_id' | 'rubric_id' | 'rubric_rev' | 'rubric_record'>;
function v2Fields(t: Record<string, unknown>, decision: 'take' | 'pass' | 'missed' | null, outcomeAt: string | null, floor: WritingFloor): V2Fields {
  const row = (k: string) => (t[k] === 0 || t[k] === 1 || t[k] === 2 ? t[k] as number : null);
  const num = (k: string, lo = 0) => (typeof t[k] === 'number' && Number.isFinite(t[k]) && (t[k] as number) >= lo ? t[k] as number : null);
  const record = decision ? readRecord(t.rubric_record) : null;
  const out: Record<string, unknown> = {
    rubric_record: record,
    rubric_id: record && typeof t.rubric_id === 'string' && t.rubric_id ? t.rubric_id : null,
    rubric_rev: record && num('rubric_rev', 1) != null ? Math.round(num('rubric_rev', 1)!) : null,
    row_sweep: row('row_sweep'), row_inversion: row('row_inversion'), row_path: row('row_path'), row_target: row('row_target'),
    leg_location: ['Discount', 'EQ', 'Premium'].includes(t.leg_location as string) ? t.leg_location : null,
    htf_origin: (HTF_ORIGINS as readonly string[]).includes(t.htf_origin as string) ? t.htf_origin : null,
    decision,
    decided_at: decision && typeof t.decided_at === 'string' ? t.decided_at : null,
    decision_seconds: decision ? num('decision_seconds') : null,
    decision_limit: decision && num('decision_limit', 1) != null ? Math.round(num('decision_limit', 1)!) : null,
    grade_override: decision === 'take' ? t.grade_override === true : decision ? false : null,
    late_rows: Array.isArray(t.late_rows) ? t.late_rows.filter((k): k is string => (ROW_KEYS as readonly string[]).includes(k as string)) : null,
    outcome_at: outcomeAt,
    would_be_mfe_r: typeof t.would_be_mfe_r === 'number' && Number.isFinite(t.would_be_mfe_r) ? t.would_be_mfe_r : null,
    row_times: t.row_times && typeof t.row_times === 'object'
      ? Object.fromEntries(Object.entries(t.row_times as Record<string, unknown>)
        .filter(([k, v]) => (k === 'singular_gap' || (ROW_KEYS as readonly string[]).includes(k)) && typeof v === 'number' && Number.isFinite(v) && v >= 0))
      : null,
    pass_reasons: decision && decision !== 'take' && Array.isArray(t.pass_reasons)
      ? [...new Set(t.pass_reasons.filter((x): x is string => typeof x === 'string' && (PASS_REASONS as readonly string[]).includes(x)))] : null,
    pass_main_reason: null,
    replay_day_id: typeof t.replay_day_id === 'string' && t.replay_day_id ? t.replay_day_id : null,
  };
  // The main reason is one of the reasons; with none marked, the first picked is the main one.
  const reasons = out.pass_reasons as string[] | null;
  if (reasons?.length) out.pass_main_reason = reasons.includes(t.pass_main_reason as string) ? t.pass_main_reason : reasons[0];
  const stored = floor.previous?.stored;
  if (stored?.decided_at && !floor.restoring) {
    for (const k of LOCKED_V2) if (k in stored) out[k] = stored[k];
    // Step 2 can be saved more than once; the first time it was written stays.
    if (stored.outcome_at) out.outcome_at = stored.outcome_at;
  }
  return out as V2Fields;
}
