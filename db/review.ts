import 'server-only';
import { getPrep } from './prep';
import { getDailyReview } from './reviews';
import { getRuleSettings } from './rules';
import { listTrades } from './trades';
import { getDb } from './index';
import { getNewsSettings, listNews, newsRedDays } from './news';
import { countsInStats } from '../lib/domain';
import { stopAfterFor } from '../lib/rules';
import { DEFAULT_RULE_CONFIG, isFirstFriday, type DayContext, type RuleConfig } from '../lib/ruleBook';
import type { Trade } from '../lib/types';

/**
 * What the review engine needs from the database: the trades that count
 * (Hindsight stays out, as everywhere), each day's context — a red-folder
 * day from the morning check-in or the news calendar, the "stop after" from the prep — and the
 * rule settings.
 */
export function reviewInputs(): { trades: Trade[]; ctxFor: (day: string) => DayContext; cfg: RuleConfig } {
  const settings = getRuleSettings();
  const cache = new Map<string, DayContext>();
  // A high-impact event in a counted currency (the News tab) marks the day too.
  const newsRed = newsRedDays();
  const news = getNewsSettings();
  const want = new Set(news.currencies.map((c) => c.toUpperCase()));
  const ctxFor = (day: string): DayContext => {
    if (!cache.has(day)) {
      const prep = getPrep(day)?.data ?? null;
      // With the calendar on and releases stored for the day, the calendar
      // decides (FOMC only), so a morning answer of "High" for PPI or CPI
      // does not make it a no-trade day. Without one, the morning answer does.
      const calendar = news.marksRed && listNews(day, day).some((e) => want.has(e.currency.toUpperCase()));
      cache.set(day, {
        redFolder: calendar ? newsRed.has(day) : getDailyReview(day)?.news === 'High',
        calendar,
        maxLosses: stopAfterFor(prep, settings),
        // No calendar for a first Friday: NFP, nearly always.
        nfpGuess: isFirstFriday(day) && listNews(day, day).length === 0,
      });
    }
    return cache.get(day)!;
  };
  return {
    trades: listTrades().filter(countsInStats),
    ctxFor,
    cfg: { ...DEFAULT_RULE_CONFIG, maxLosses: settings.fallbackStopAfter || DEFAULT_RULE_CONFIG.maxLosses },
  };
}

/** This week's chosen focus rule (app_settings 'focus:<monday>'), or null when none was chosen. */
export function getFocus(monday: string): string | null {
  const row = getDb().prepare('SELECT value FROM app_settings WHERE key = ?').get(`focus:${monday}`) as { value: string } | undefined;
  return row?.value ?? null;
}

export function setFocus(monday: string, ruleId: string): void {
  getDb().prepare('INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(`focus:${monday}`, ruleId);
}
