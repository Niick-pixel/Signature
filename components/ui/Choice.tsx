'use client';

import { Segmented } from './Segmented';

/**
 * Segmented, where no answer is an answer.
 *
 * Segmented always holds a value, which is right for a trade's outcome and
 * wrong for a morning question: "no bias written" must stay distinct from
 * "Neutral". Clicking the chosen pill again clears it.
 */
export function Choice<T extends string>({ value, onChange, options, accentFor, labelFor, name }: {
  value: T | null;
  onChange: (value: T | null) => void;
  options: readonly T[];
  accentFor?: (option: T) => string;
  labelFor?: (option: T) => string;
  /** Names the group for screen readers and tests. */
  name: string;
}) {
  return <Segmented radio={name} value={value} onChange={(o) => onChange(o === value ? null : o)} options={options} accentFor={accentFor} labelFor={labelFor} />;
}
