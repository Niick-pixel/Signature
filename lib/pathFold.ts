/**
 * Which steps are folded to one line: a finished one, once everything beside it is finished too. Steps sit in
 * rows of `columns`; a wide one has its row to itself.
 */
export function foldedSteps(steps: ReadonlyArray<{ status: string }>, wide: readonly boolean[], columns: 1 | 2): boolean[] {
  const rows: number[][] = [];
  steps.forEach((_, i) => {
    const last = rows[rows.length - 1];
    if (columns === 2 && !wide[i] && last?.length === 1 && !wide[last[0]]) last.push(i); else rows.push([i]);
  });
  const out: boolean[] = steps.map(() => false);
  for (const row of rows) if (row.every((i) => steps[i].status === 'done')) for (const i of row) out[i] = true;
  return out;
}

/** What a finished step came to, for its one line: each thing it asked for with its result, then the notes left on it. */
export function stepResults(step: {
  progress: ReadonlyArray<{ met: boolean; display: string; criterion: { id: string; kind: string; label: string } }>;
  manual_state?: Record<string, { note?: string | null } | undefined>; done_note?: string | null;
}): { label: string; value: string | null }[] {
  const out: { label: string; value: string | null }[] = step.progress.map((p) => {
    const note = step.manual_state?.[p.criterion.id]?.note?.trim();
    if (p.criterion.kind === 'manual') return { label: p.criterion.label, value: p.met ? note || null : 'not confirmed' };
    return { label: p.criterion.label, value: p.display };
  });
  if (step.done_note?.trim()) out.push({ label: step.done_note.trim(), value: null });
  return out;
}
