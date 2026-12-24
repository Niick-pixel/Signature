'use client';

import { Segmented } from './Segmented';
import type { Tri } from '@/lib/domain';

const OPTIONS = ['Unset', 'Yes', 'No'] as const;
const VALUE: Record<(typeof OPTIONS)[number], Tri> = { Unset: null, Yes: true, No: false };

interface TriStateProps {
  value: Tri;
  onChange: (v: Tri) => void;
  label: string;
  hint?: string;
  /** One line: the question left, small buttons right, the hint as a tooltip. */
  inline?: boolean;
}

/**
 * Three states, because two of them were a lie.
 *
 * This replaced a checkbox that defaulted to on, which meant every trade ever
 * saved claimed full rule adherence whether or not the question had been
 * looked at. Unanswered is now a state you can see, it is where every trade
 * starts, and it is visibly not the same as "yes" — grey outline unset, green
 * yes, red no.
 */
export function TriState({ value, onChange, label, hint, inline = false }: TriStateProps) {
  const pick = (compact: boolean) => (
    <Segmented compact={compact} value={value === null ? 'Unset' : value ? 'Yes' : 'No'} onChange={(o) => onChange(VALUE[o])} options={OPTIONS}
      accentFor={(o) => (o === 'Yes' ? 'var(--outcome-win)' : o === 'No' ? 'var(--outcome-loss)' : 'var(--accent)')} />
  );
  /*
    Inline: the question on the left, three small buttons on the right, one
    line in all — the hint becomes the label's tooltip. For quick answers on
    a form that has to fit on one screen.
  */
  if (inline) {
    return (
      <div className="flex items-center justify-between gap-3" role="group" aria-label={label}>
        <span className="min-w-0 text-[12.5px] font-medium leading-snug" title={hint}>
          {label}{hint && <span aria-hidden className="ml-1 cursor-help text-[10px] opacity-50">ⓘ</span>}
        </span>
        <div className="w-[11.5rem] shrink-0">{pick(true)}</div>
      </div>
    );
  }
  return (
    <div>
      <div className="mb-2">
        <span className="block text-[13px] font-medium leading-snug">{label}</span>
        {hint && (
          <span className="mt-0.5 block text-[11px] leading-snug" style={{ color: 'var(--text-faint)' }}>
            {hint}
          </span>
        )}
      </div>

      {pick(false)}
    </div>
  );
}
