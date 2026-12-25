import { RUBRIC_V2_LABEL, isRubricV2 } from '@/lib/decision';

/**
 * A small "SG" beside a grade decided under Signature Grade (4 rows), so an old
 * checklist A (often a 92 that filtered nothing) and a new A never look the same.
 */
export function V2Mark({ t }: { t: { rubric_version?: number | null } }) {
  if (!isRubricV2(t)) return null;
  return <sup className="ml-[1px] align-super text-[0.7em] font-semibold" title={RUBRIC_V2_LABEL} data-v2-mark>SG</sup>;
}
