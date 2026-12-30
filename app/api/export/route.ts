import fs from 'node:fs';
import { exportExecutions } from '@/db/executions';
import { exportProp } from '@/db/prop';
import { exportNews } from '@/db/news';
import { exportStudy } from '@/db/study';
import { exportGoals } from '@/db/goals';
import { exportDrawings } from '@/db/drawings';
import { exportTags } from '@/db/tags';
import { exportPredictions } from '@/db/predictions';
import { exportEdge } from '@/db/edge';
import path from 'node:path';
import { localDay } from '@/lib/day';
import { NextResponse } from 'next/server';
import { listTrades } from '@/db/trades';
import { listCashEvents } from '@/db/cash';
import { exportRawTables } from '@/db/rawTables';
import { exportBarReplay } from '@/db/barSessions';
import { exportColdReads } from '@/db/coldRead';
import { exportHorizons } from '@/db/horizons';
import { listJournalPages } from '@/db/journal';
import { listDailyReviews, listWeeklyReviews } from '@/db/reviews';
import { listPreps } from '@/db/prep';
import { SCREENSHOTS_DIR } from '@/lib/paths';
import { makeZip } from '@/lib/zip';
import type { JournalPage, Trade, TradeOverride } from '@/lib/types';
import { listEvents, listPaths, listPurchases, listSteps } from '@/db/path';
import { getDb } from '@/db/index';

/** Columns in a stable, readable order. Same order every export, so diffs work. */
const CSV_COLUMNS: Array<keyof Trade> = [
  'id', 'date', 'undated', 'account', 'account_label', 'status', 'instrument', 'direction', 'session',
  'reason', 'setup_type', 'htf_bias', 'premium_discount', 'target_type',
  // The two gates, structured: major|minor|none and true/false (blank = never recorded).
  'sweep_tier', 'singular_gap',
  // Rubric 4 (trial): the liquidity event, named.
  'sweep_level', 'sweep_futures_confirmed', 'htf_delivery',
  'target_hit', 'target_fresh', 'opposite_taken', 'mgmt_plan', 'partial_at',
  'checklist_score', 'grade_letter', 'trigger_fired', 'grade_at_entry', 'rubric_version', 'graded_post_hoc',
  'followed_rules', 'regrade', 'mistake_tags',
  'outcome', 'r_multiple', 'contracts', 'risk_dollars', 'risk_percent', 'stop_points',
  'entry_price', 'take_profit', 'stop_loss',
  'would_have_hit_tp', 'r_left_on_table', 'skip_reason',
  'explanation', 'lesson', 'screenshot_path', 'deleted_at', 'created_at', 'updated_at',
  // Added in export version 6, after everything that was already here so a
  // diff against an older CSV shows only new columns: fields the CSV had been
  // missing, then the Path's overrides.
  'quick_log', 'confidence_at_entry', 'worked_tags', 'market_tags', 'pnl_dollars',
  'mfe_r', 'mae_r', 'reached_1r', 'entry_time', 'exit_time', 'would_be_r', 'macro_time',
  'overrides',
  // The guardrails (026).
  'grade_locked_at', 'chart_date', 'nearest_liquidity_type', 'nearest_liquidity_price', 'opposing_swings_between',
  'r_to_nearest', 'target_check_passed', 'eqhl_checks', 'be_trigger', 'below_min_confidence',
  // The honest Missed log (027).
  'written_before_outcome',
  // Form fixes (029).
  'r_to_nearest_bucket', 'management',
  // Executions (030).
  'exit_price', 'fees_dollars',
  // The Edge Engine's structured fields (036).
  'session_index', 'htf_bias_tf', 'liquidity_event', 'sweep_tf', 'fvg_tf', 'entry_tf', 'fvg_quality', 'candle_strength', 'inversion_speed', 'rr_score', 'cisd', 'smt_state', 'into_eq_pool', 'planned_rr', 'entry_method', 'stop_method', 'pre_state', 'exit_reason', 'mfe_bucket', 'mae_bucket', 'target_hit_later', 'moved_to_be', 'blind_grade', 'entry_line_x', 'rule_breaks_manual', 'emotion_after',
  // The gap in the way and the stop's place (040).
  'opposing_htf_gap', 'stop_placement',
  // The Flaw Deck (042).
  'drill_key', 'drill_kept',
  // A partial win (044).
  'partial_win', 'plan_scenario',
  // Signature Grade, the timed decision (046).
  'row_sweep', 'row_inversion', 'row_path', 'row_target', 'leg_location', 'decision', 'decided_at',
  'decision_seconds', 'decision_limit', 'grade_override', 'late_rows', 'outcome_at', 'would_be_mfe_r',
  // The HTF origin (047); the singular-gap gate is the checklist's singular_gap, already exported.
  'htf_origin',
  // Step 1 timings, the pass/miss reasons, the replay day (048).
  'row_times', 'pass_reasons', 'pass_main_reason', 'replay_day_id',
  // Step 1's one edit (049).
  'step1_edited_at', 'step1_original',
];

function csvCell(v: unknown): string {
  if (v === null || v === undefined) return '';
  // Overrides read as sentences: "commitment_break: No paid eval… — <reason>".
  const item = (x: unknown) => (x && typeof x === 'object'
    ? (() => { const o = x as TradeOverride; return `${o.kind}: ${o.commitment_text ?? ''} — ${o.reason ?? 'no reason given'}`; })()
    : String(x));
  const s = Array.isArray(v) ? v.map(item).join('; ')
    // eqhl_checks: "touches yes; untested no; in_range yes".
    : typeof v === 'object' ? Object.entries(v as Record<string, unknown>).map(([k, x]) => `${k} ${x ? 'yes' : 'no'}`).join('; ')
    : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function toCsv(trades: Trade[]): string {
  const head = CSV_COLUMNS.join(',');
  const rows = trades.map((t) => CSV_COLUMNS.map((c) => csvCell(t[c])).join(','));
  return [head, ...rows].join('\n');
}

/** Every screenshot referenced by a trade, by its stored relative path. */
function screenshotEntries(trades: Trade[]): Array<{ name: string; data: Buffer }> {
  const out: Array<{ name: string; data: Buffer }> = [];
  const seen = new Set<string>();
  // The main chart of each trade, and every chart in its gallery (Result, HTF, Other).
  const gallery = (getDb().prepare('SELECT path FROM trade_screenshots').all() as Array<{ path: string }>).map((r) => r.path);
  // And the charts on your strategies' pages (061).
  const strategies = (getDb().prepare('SELECT path FROM strategy_shots').all() as Array<{ path: string }>).map((r) => r.path);
  // And the weekly and daily charts of your market reads (066).
  const market = (getDb().prepare('SELECT weekly_shot, daily_shot FROM market_reads').all() as Array<{ weekly_shot: string | null; daily_shot: string | null }>).flatMap((r) => [r.weekly_shot, r.daily_shot]);
  for (const rel of [...trades.map((t) => t.screenshot_path), ...gallery, ...strategies, ...market]) {
    // A quick log may have no chart at all; '' would name the folder itself.
    if (!rel || seen.has(rel)) continue;
    seen.add(rel);
    const abs = path.join(SCREENSHOTS_DIR, rel);
    // A missing file must not fail the whole export — the point of an export is
    // to get everything that still exists out.
    if (!abs.startsWith(SCREENSHOTS_DIR) || !fs.existsSync(abs)) continue;
    out.push({ name: `screenshots/${rel}`, data: fs.readFileSync(abs) });
  }
  return out;
}

/** Every page, in date order, as one document that stands on its own. */
function journalDocument(pages: JournalPage[], now: Date): string {
  const ordered = [...pages].sort((a, b) => a.day.localeCompare(b.day));
  const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const body = ordered.map((p) => `
  <article>
    <h2>${esc(p.title || 'Untitled')}</h2>
    <p class="day">${esc(p.day)}</p>
    ${p.body || '<p><em>Empty page.</em></p>'}
  </article>`).join('\n');

  return `<!doctype html>
<meta charset="utf-8">
<title>Signature — journal</title>
<style>
  body { max-width: 42rem; margin: 3rem auto; padding: 0 1.25rem;
         font: 17px/1.7 -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif;
         color: #241b12; background: #f6f1e6; }
  h1 { font-size: 1.6rem; letter-spacing: -0.01em; }
  article { margin: 3.5rem 0; }
  article + article { border-top: 1px solid #d9cfba; padding-top: 3rem; }
  h2 { font-size: 1.3rem; margin-bottom: 0.2rem; }
  .day { margin: 0 0 1.5rem; color: #8a7a63; font-size: 0.8rem; }
  blockquote { margin: 1.2em 0; padding-left: 1em; border-left: 2px solid #b8860b; font-style: italic; }
  img { max-width: 100%; border-radius: 10px; }
  @media print { body { background: #fff; } article { page-break-inside: avoid; } }
</style>
<h1>Journal</h1>
<p class="day">${ordered.length} page${ordered.length === 1 ? '' : 's'} · exported ${now.toISOString().slice(0, 10)}</p>
${body}
`;
}

/**
 * Everything, in one file: the trades as JSON, the same trades as CSV for a
 * spreadsheet, every screenshot, and the money movements. Soft-deleted rows are
 * included — an export that quietly drops the trades I binned is not a backup,
 * and neither is one that restores the trades but forgets where the account was.
 */
export async function GET(request?: Request) {
  // ?format=csv: the trades alone, as a spreadsheet (Excel, Sheets) — the binned ones left out.
  if (request && new URL(request.url).searchParams.get('format') === 'csv') {
    const rows = listTrades({ pending: true });
    // A byte-order mark first: Excel reads the file as UTF-8 (accents, the minus sign) only with it.
    return new Response(`\uFEFF${toCsv(rows)}`, {
      headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="signature-trades-${localDay()}.csv"` },
    });
  }
  const trades = listTrades({ bin: 'all', pending: true });
  const cash = listCashEvents();
  const journal = listJournalPages();
  /*
    The reviews were never in the export at all — sleep, state of mind, whether
    the bias held, every weekly summary. A backup restored from this file lost
    them, and a month's export handed to someone (or something) to read had the
    trades with none of the mornings they were taken on.
  */
  const dailyReviews = listDailyReviews();
  const weeklyReviews = listWeeklyReviews();
  const sessionPrep = listPreps();
  const now = new Date();

  const payload = {
    format: 'signature-journal',
    // Bumped as the payload grew: 2 added cash, 3 added the journal, 4 added the
    // daily and weekly reviews, 5 the chart prep, 6 the Path (its steps, the
    // record of promises broken, eval purchases) and each trade's overrides,
    // 7 the red-day pages (which journal page answers which losing day).
    // An older file simply has no key for the newer things, which the
    // importer reads as "none" rather than as an error.
    // 17: the tables the export used to miss (db/rawTables) and every gallery chart's file.
    // 18: flashcard progress and the watch-later list (raw tables).
    // 19: each trade's opposing HTF gap and stop placement (040).
    // 20: each news event's forecast and previous figures (041).
    // 21: the Flaw Deck — drills worked on (flaw_work, flaw_drills) and each trade's drill (042).
    // 22: the Stats dashboard's boards (043, a raw table).
    // 23: whether a win was partial (044).
    // 24: which of the morning's plans a trade was (045).
    // 25: rubric v2 — the four rows, the decision and its time, the override, the outcome step (046).
    // 26: the singular-gap gate and the HTF origin (047).
    // 27: Step 1 timings, pass/miss reasons, replay days (048).
    // 28: Step 1's one edit — when, and what it said before (049).
    // 29: the daily question's answers and the time in the app (051, raw tables).
    // 33: replay plans keep a list of kill switches (scenario.kills; one-kill days read in), no rough R asked.
    // 34: plan v3 — one first target + an optional runner, the draw (side, level), news as a list, the open reference, the stored Read badges and the news blackout; "Standing only".
    // 35: the daily trade review (055, raw table trade_reviews).
    // 36: several paths (056): `paths`, and each step's path_id, due_on and done_note.
    // 37: the Replay (057): `bar_sessions`, and `bar_fills` — each replayed trade's entry type and MFE/MAE on the bars.
    // 38: Cold Read (058): `cold_reads` — each read, its rows, call and time.
    // 39: Path horizons (059): `path_horizon`, `someday_items`, `someday_conditions`, `funds`, `fund_moves`, `payout_plans`.
    // 40: rubrics of your own (060, raw table custom_rubrics; rubric_id, rubric_rev and rubric_record on a trade) and strategies (061, raw tables).
    // 41: no-trade days (062, raw table no_trade_days), and the other accounts a trade was taken on (063, raw table trade_accounts).
    // 42: the morning's readiness ratings (064, daily_reviews.readiness).
    // 43: Cold Read on loaded days (065): cold_day_reads.
    // 44: market reads, the higher time frames (066, raw table market_reads; the answers are JSON), and their charts.
    version: 44,
    exported_at: now.toISOString(),
    count: trades.length,
    trades,
    cash,
    journal,
    daily_reviews: dailyReviews,
    weekly_reviews: weeklyReviews,
    session_prep: sessionPrep,
    paths: listPaths(),
    path_steps: listSteps(),
    path_events: listEvents(),
    eval_purchases: listPurchases(),
    red_day_pages: (getDb().prepare('SELECT * FROM red_day_pages ORDER BY day').all() as Record<string, unknown>[]).map((r) => ({ ...r })),
    // Version 8: red days skipped on purpose.
    red_day_skips: (getDb().prepare('SELECT * FROM red_day_skips ORDER BY day').all() as Record<string, unknown>[]).map((r) => ({ ...r })),
    // Version 9: platform executions, hand unlinks and chart bars.
    ...exportExecutions(),
    // Version 10: prop accounts and payouts (costs ride in eval_purchases).
    ...exportProp(),
    // Version 11: the news calendar.
    ...exportNews(),
    // Version 12: the study room (notes, example trades, video marks, study time).
    ...exportStudy(),
    // Version 13: goals and their check-ins, drawings on screenshots.
    ...exportGoals(),
    ...exportDrawings(),
    ...exportTags(),
    ...exportPredictions(),
    ...exportEdge(),
    ...exportRawTables(),
    ...exportBarReplay(),
    ...exportColdReads(),
    ...exportHorizons(),
  };

  const zip = makeZip([
    { name: 'trades.json', data: Buffer.from(JSON.stringify(payload, null, 2), 'utf8') },
    { name: 'trades.csv', data: Buffer.from(toCsv(trades), 'utf8') },
    /*
      The journal twice over: once as data that can be restored, and once as
      one readable document in date order. The second one is the point of
      writing any of it — a backup you can only restore into this app is not
      something you can sit and read.
    */
    { name: 'journal.html', data: Buffer.from(journalDocument(journal, now), 'utf8') },
    ...screenshotEntries(trades),
  ], now);

  const stamp = now.toISOString().slice(0, 10);
  return new NextResponse(new Uint8Array(zip), {
    headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="signature-${stamp}.zip"`,
      'Content-Length': String(zip.length),
    },
  });
}
