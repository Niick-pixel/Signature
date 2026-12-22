import { pnlAll, accountsText } from './tradeCopies';
import { countsInStats, isBacktest, isHypothetical, isTaken } from './domain';
import { aggregate, edge, money } from './stats';
import { signed } from './signed';
import type { Trade } from './types';

/**
 * Copy for discussion: a week, or a set of trades, as a short piece of
 * markdown on the clipboard, to paste into a conversation with Claude.
 *
 * Nothing here talks to anything. The journal stays local; you choose what to
 * paste and where. The monthly review and the trades export are files for a
 * long read with charts attached; this is the quick version, short enough to
 * paste into a message: the numbers, the rules kept and broken, one line per
 * trade with what you wrote, your notes, and what you would like to talk about.
 *
 * It describes. A trade that broke a rule is listed as broken whatever it made.
 */

export interface DiscussionInput {
  kind: 'week' | 'trades';
  /** "Week of Monday 7 December 2026", "12 trades from the Library". */
  title: string;
  /** One line on what is in it: the dates, the view, the filter. */
  scope: string;
  trades: readonly Trade[];
  /** The rules each trade broke, by short name (lib/weeklyReport rulesBrokenByTrade). */
  brokenOf: ReadonlyMap<string, readonly string[]>;
  /** Your own paragraph on the week. */
  note?: string | null;
  /** What you wrote each day (the daily review), oldest first. */
  days?: ReadonlyArray<{ day: string; text: string }>;
  /** The week's suggested focus, if there is one. */
  focus?: string | null;
  now?: Date;
}

export interface Discussion { text: string; trades: number; shown: number }

/** Past this many trades the table keeps the latest and says how many it left out: a paste, not a dump. */
export const DISCUSSION_MAX_TRADES = 40;
const NOTE_MAX = 600;
const LINE_MAX = 160;

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "Mon 7 Dec" — spelled out so no machine's locale changes the text. */
export const shortDay = (day: string) => {
  const [y, m, d] = day.split('-').map(Number);
  return `${WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${d} ${MONTHS[m - 1]}`;
};
/** Signed R; what rounds to zero carries no sign ("0.0R", never "−0.0R"). */
const signedR = (v: number, digits: number) => `${signed(v, digits)}R`;
const r1 = (v: number) => signedR(v, 1);
const r2 = (v: number | null) => (v == null ? '—' : signedR(v, 2));
const usd = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}$${Math.abs(Math.round(v)).toLocaleString('en-US')}`;
const pct = (v: number | null) => (v == null ? '—' : `${Math.round(v * 100)}%`);
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
/** One line, no pipes, cut at a word where it can be. */
export const oneLine = (s: string | null | undefined, max = LINE_MAX) => {
  const t = (s ?? '').replace(/\s+/g, ' ').replace(/\|/g, '/').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${space > max * 0.6 ? cut.slice(0, space) : cut}…`;
};
const clip = (s: string, max = NOTE_MAX) => oneLine(s, max);

/** A world's numbers in one line: "8 trades · 5W 3L · 63% · +4.2R · expectancy +0.53R · PF 2.10 · +$1,240". */
function numbersLine(ts: Trade[], withMoney: boolean): string {
  const a = aggregate(ts);
  const e = edge(ts);
  const parts = [plural(a.taken, 'trade'), `${a.wins}W ${a.losses}L${a.breakeven ? ` ${a.breakeven}BE` : ''}`, `win rate ${pct(a.winRate)}`, r1(a.totalR),
    `expectancy ${r2(e.expectancy)}`];
  if (e.profitFactor != null && Number.isFinite(e.profitFactor)) parts.push(`profit factor ${e.profitFactor.toFixed(2)}`);
  if (withMoney) { const m = money(ts); if (m.priced) parts.push(`net ${usd(m.net)}`); }
  return parts.join(' · ');
}

export function discussionText(input: DiscussionInput): Discussion {
  const all = [...input.trades].filter((t) => !t.deleted_at).sort((a, b) => a.date.localeCompare(b.date));
  const taken = all.filter((t) => isTaken(t.outcome) && t.status !== 'Planned');
  const real = taken.filter((t) => !isHypothetical(t.account) && !isBacktest(t.account));
  const backtest = taken.filter((t) => isBacktest(t.account));
  // Missed: written before, counted as what it would have made; Hindsight ones are not counted anywhere.
  const missed = all.filter((t) => isHypothetical(t.account) && countsInStats(t));
  const passed = all.filter((t) => t.outcome === 'Not taken' && !isHypothetical(t.account));
  const broke = (t: Trade) => input.brokenOf.get(t.id) ?? [];

  const out: string[] = [];
  const p = (s = '') => out.push(s);
  const h = (s: string) => { p(); p(s); p(); };

  p(`# ${input.title}`);
  p();
  p(`_${input.scope}. Copied from Signature, my local trading journal. I trade NQ/MNQ futures intraday with an ICT-style model built on the inversion fair value gap (iFVG). R is the result in units of the risk taken: +2R made twice the risk, −1R lost all of it._`);

  /* —— numbers —— */
  h('## Numbers');
  if (!real.length && !backtest.length && !missed.length) p('_No trades taken in this set._');
  if (real.length) p(`- **Real money:** ${numbersLine(real, true)}`);
  if (backtest.length) p(`- **Backtest:** ${numbersLine(backtest, false)} _(replayed charts: kept apart from real money)_`);
  if (missed.length) p(`- **Missed** (logged as if taken, never counted above): ${plural(missed.length, 'setup')}, would have made ${r1(missed.reduce((s, t) => s + (t.r_multiple ?? 0), 0))}`);
  if (passed.length) p(`- **Passed on purpose:** ${plural(passed.length, 'setup')}`);

  /* —— rules —— */
  // Per world, never pooled: a replayed chart's R and real money's R are not the same R.
  const worlds = ([['Real money', real], ['Backtest', backtest]] as const).filter(([, ts]) => ts.length);
  if (worlds.length) {
    h('## Rules');
    const sumR = (ts: readonly Trade[]) => (ts.length ? r1(ts.reduce((s, t) => s + (t.r_multiple ?? 0), 0)) : '—');
    for (const [name, ts] of worlds) {
      const kept = ts.filter((t) => !broke(t).length);
      const broken = ts.filter((t) => broke(t).length);
      p(`${worlds.length > 1 ? `- **${name}:** e` : 'E'}very rule kept on ${kept.length} of ${plural(ts.length, 'trade')} (${sumR(kept)}); at least one broken on ${broken.length} (${sumR(broken)}).`);
    }
    const byRule = new Map<string, Trade[]>();
    for (const [, ts] of worlds) for (const t of ts) for (const r of broke(t)) byRule.set(r, [...(byRule.get(r) ?? []), t]);
    const rows = [...byRule].sort((a, b) => b[1].length - a[1].length);
    if (rows.length) {
      p(); p('Broken, most often first:');
      for (const [rule, ts] of rows) {
        const parts = worlds.map(([name, w]) => {
          const mine = ts.filter((t) => w.includes(t));
          return mine.length ? `${worlds.length > 1 ? `${name.toLowerCase()} ` : ''}${plural(mine.length, 'trade')}, ${sumR(mine)}` : null;
        }).filter(Boolean);
        p(`- ${rule}: ${parts.join('; ')}`);
      }
    }
    if (input.focus) { p(); p(`My focus: ${oneLine(input.focus, 240)}`); }
  }

  /* —— trades —— */
  const listed = [...taken, ...missed.filter((t) => !taken.includes(t)), ...passed].sort((a, b) => a.date.localeCompare(b.date));
  // The latest ones when there are too many: the recent trades are what a conversation is about.
  const shown = listed.slice(-DISCUSSION_MAX_TRADES);
  if (shown.length) {
    h('## Trades');
    p('| When | Account | Trade | Grade | Result | Rules | What I wrote |');
    p('| --- | --- | --- | --- | --- | --- | --- |');
    for (const t of shown) {
      const pnl = pnlAll(t);
      const result = t.outcome === 'Not taken' && !isHypothetical(t.account) ? 'passed'
        : `${t.r_multiple == null ? t.outcome : r1(t.r_multiple)}${pnl != null && !isHypothetical(t.account) && !isBacktest(t.account) ? ` (${usd(pnl)})` : ''}${isHypothetical(t.account) ? ' would have' : ''}`;
      const rules = !isTaken(t.outcome) || isHypothetical(t.account) ? '—' : broke(t).length ? `broke: ${broke(t).join(', ')}` : 'kept';
      const wrote = oneLine(t.lesson?.trim() ? `Lesson: ${t.lesson}` : t.explanation) || '—';
      p(`| ${shortDay(t.date.slice(0, 10))} ${t.date.slice(11, 16)} | ${t.copies?.length ? accountsText(t) : t.account} | ${t.instrument} ${t.direction} · ${oneLine(t.setup_type, 40)} | ${t.grade_letter ?? '—'} | ${result} | ${rules} | ${wrote} |`);
    }
    if (listed.length > shown.length) { p(); p(`_The latest ${shown.length}; ${listed.length - shown.length} older ${listed.length - shown.length === 1 ? 'one' : 'ones'} left out to keep this short (the numbers above count them all)._`); }
  }

  /* —— writing —— */
  const days = (input.days ?? []).filter((d) => d.text.trim());
  if (input.note?.trim() || days.length) {
    h('## What I wrote');
    if (input.note?.trim()) p(`- **My week:** ${clip(input.note)}`);
    for (const d of days) p(`- **${shortDay(d.day)}:** ${clip(d.text)}`);
  }

  /* —— the ask —— */
  h('## What I would like to talk about');
  if (input.kind === 'week') {
    p('1. What went well, with the trades that show it, so I can repeat it.');
    p('2. The rules I broke: is there a pattern in when or why?');
    p('3. What my losses have in common, if anything.');
    p('4. One change for next week that I can check on a single trade.');
  } else {
    p('1. What these trades have in common, and what separates the winners from the losers.');
    p('2. Where I broke my rules, and whether it cost me.');
    p('3. What my own notes say that I keep missing.');
  }
  p();
  p(`Be direct and quote my words where they matter. ${taken.length < 20 ? `This is ${plural(taken.length, 'trade')}: say so where that is too few to conclude anything.` : 'Say where a sample is too small to conclude anything.'}`);

  const text = out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
  return { text, trades: listed.length, shown: shown.length };
}
