'use client';

import { useId } from 'react';
import { motion } from 'framer-motion';
import { press, spring, springSoft } from '@/lib/motion';

/** The pill's slide: livelier than springSoft (ζ ≈ 0.54), one visible overshoot. */
const LIQUID_SLIDE = { type: 'spring', stiffness: 420, damping: 22, mass: 1 } as const;

interface SegmentedProps<T extends string> {
  /** Null: nothing chosen yet — no option is highlighted. */
  value: T | null;
  onChange: (value: T) => void;
  options: readonly T[];
  /** Per-option colour, e.g. outcome hues. */
  accentFor?: (option: T) => string;
  labelFor?: (option: T) => string;
  /** Hover text per option, for the places where the label alone is cryptic. */
  titleFor?: (option: T) => string;
  /** One row whatever the width, smaller type — for a narrow column of short answers. */
  compact?: boolean;
  /** A stronger fill on the picked option (the plan builders), so a pick reads at a glance. */
  strong?: boolean;
}

/**
 * A row of choices, all visible at once. Used where the answer is already known
 * and a dropdown would just hide it behind a click — the trade's outcome, most
 * of all, which you know before you start writing anything down.
 */
export function Segmented<T extends string>({
  value, onChange, options, accentFor, labelFor, titleFor, compact = false, strong = false,
}: SegmentedProps<T>) {
  // One highlight per control, gliding to whichever option is picked rather
  // than one fading out while another fades in.
  const pill = useId();
  return (
    <div className={`glass flex rounded-[calc(16px*var(--rk))] p-1 ${compact ? 'gap-0.5' : 'flex-wrap gap-1'}`}>
      {options.map((option) => {
        const active = option === value;
        const accent = accentFor?.(option) ?? 'var(--accent)';
        return (
          <motion.button
      initial={false}
            key={option}
            type="button"
            title={titleFor?.(option)}
            aria-pressed={active}
            data-option={option}
            onClick={() => onChange(option)}
            whileTap={press}
            animate={{ color: active ? `rgb(${accent})` : 'var(--text-dim)' }}
            transition={spring}
            // Never narrower than its label: when the row is full, options wrap to a second row instead of overlapping.
            className={`relative rounded-[calc(12px*var(--rk))] font-medium whitespace-nowrap ${compact ? 'min-w-0 flex-1 px-1 py-[7px] text-[11.5px]' : 'flex-[1_0_auto] px-3 py-2 text-[12px]'}`}
          >
            {active && (
              <motion.span
                layoutId={pill}
                aria-hidden
                // Liquid glass (components/glass/LiquidEngine): the pill is a lens tinted with its colour, and it
                // travels on an underdamped spring, so it stretches across and wobbles as it lands — a drop
                // moving, not a highlight jumping. Its size before transforms never changes mid-move: no rebuilds.
                data-liquid="8"
                style={{ ['--lg-tint' as string]: `rgb(${accent} / ${strong ? 0.26 : 0.14})` }}
                className="absolute inset-0 rounded-[calc(12px*var(--rk))] border"
                initial={false}
                animate={{
                  background: `rgb(${accent} / ${strong ? 0.3 : 0.16})`,
                  borderColor: `rgb(${accent} / ${strong ? 0.85 : 0.5})`,
                  boxShadow: `0 0 18px rgb(${accent} / 0.22)`,
                }}
                transition={{ ...springSoft, layout: LIQUID_SLIDE }}
              />
            )}
            <span className={`relative ${strong && active ? 'font-semibold' : ''}`}>{labelFor?.(option) ?? option}</span>
          </motion.button>
        );
      })}
    </div>
  );
}
