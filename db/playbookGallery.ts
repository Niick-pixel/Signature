import { drawingsFor } from './drawings';
import { reviewInputs } from './review';
import { onDecisionForm } from '../lib/decision';
import { compareAPlus, galleryTrades } from '../lib/playbookGallery';
import { brokenFor, dayBreaksByTrade, fieldEras, oldExecutionBreaks } from '../lib/review';
import type { Trade } from '../lib/types';

/** The journal's trades, and which of them kept every rule the record can check (lib/review). */
function inputs() {
  const { trades, ctxFor, cfg } = reviewInputs();
  const breaks = dayBreaksByTrade(trades, ctxFor, cfg); const eras = fieldEras(trades);
  const clean = (t: Trade) => brokenFor(t, breaks, cfg, eras).length === 0 && (onDecisionForm(t) || oldExecutionBreaks(t).length === 0);
  return { trades, clean };
}

/** The A+ and A trades that kept every rule and have a chart, newest first: the daily setup picks from these. */
export function cleanAPlus(): Trade[] {
  const { trades, clean } = inputs();
  return galleryTrades(trades, clean);
}

export function playbookCompare(draft: Trade) {
  const { trades, clean } = inputs();
  const near = compareAPlus(draft, trades, clean);
  const drawings = drawingsFor(near.map((n) => n.shot));
  return near.map((n) => ({ ...n, drawing: drawings[n.shot]?.items ?? null }));
}
