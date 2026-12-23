'use client';

import { useState } from 'react';
import { type CustomRubric } from '@/lib/customRubric';
import { formFor } from '@/lib/decision';
import type { PastLesson } from '@/lib/lessons';
import type { Trade } from '@/lib/types';
import { DecisionFlow } from './DecisionFlow';
import { OldTradeForm } from './OldTradeForm';

/**
 * New trade, and a trade opened to edit. One form logs trades: DecisionFlow (Signature Grade, or a rubric of
 * your own). A trade from before it keeps the fields it was logged with, on OldTradeForm — edit only.
 * Keyed so "Save & next" starts a fresh one in place, without a navigation (lib/backtestSession).
 */
export function NewTradeForm({ trade, pastLessons, backtestLessons, rubrics, activeRubric }: {
  trade?: Trade;
  pastLessons?: Record<string, PastLesson[]>;
  backtestLessons?: Record<string, PastLesson[]>;
  /** Rubrics of your own, and the one New trade opens on (db/rubrics). */
  rubrics?: CustomRubric[]; activeRubric?: string | null;
}) {
  const [n, setN] = useState(0);
  if (trade && formFor(trade) === 'legacy-edit') return <OldTradeForm trade={trade} pastLessons={pastLessons} backtestLessons={backtestLessons} />;
  return <DecisionFlow key={n} trade={trade} rubrics={rubrics} activeRubric={activeRubric} onNext={() => setN((x) => x + 1)} />;
}
