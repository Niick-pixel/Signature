import 'server-only';
import { listTrades } from './trades';
import { listNoTradeDays } from './noTrade';
import { recordedAll } from '../lib/tradeCopies';
import { setupName } from '../lib/decision';
import { isBacktest } from '../lib/domain';
import { noTradeLine, standing } from '../lib/noTrade';
import type { DayTradeSummary } from '../components/journal/DayStrip';

/**
 * What the day of a journal page holds, slimmed to what the strip draws: whole trades would ship every
 * explanation and lesson to draw a row of chips.
 */
export function journalDay(day: string): { trades: DayTradeSummary[]; noTrade: string | null } {
  const all = listTrades();
  const mark = standing(listNoTradeDays(), all).find((e) => e.day === day);
  return {
    // The journal's days are days lived; a backtest's date is a replayed chart's.
    trades: all.filter((t) => t.date.slice(0, 10) === day && !isBacktest(t.account)).map((t) => ({
      id: t.id,
      time: new Date(t.date).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }),
      reason: t.reason,
      instrument: t.instrument,
      direction: t.direction,
      setup_type: setupName(t),
      outcome: t.outcome,
      r_multiple: t.r_multiple,
      pnl_dollars: recordedAll(t),
      grade_letter: t.grade_letter,
      rubric_version: t.rubric_version,
      mistake_tags: t.mistake_tags,
    })).sort((a, b) => a.time.localeCompare(b.time)),
    noTrade: mark ? noTradeLine(mark) : null,
  };
}
