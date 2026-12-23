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
