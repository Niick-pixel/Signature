'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { press, spring, springSnappy } from '@/lib/motion';

/**
 * Segmented, for more than one answer: the same glass track and the same
 * lit pill, on every option picked. `max` keeps the newest picks.
 */
export function MultiSegmented<T extends string>({
  value, onChange, options, max, accentFor, labelFor, titleFor, strong = false,
}: {
  value: readonly T[];
  onChange: (value: T[]) => void;
  options: readonly T[];
  max?: number;
  accentFor?: (option: T) => string | undefined;
  labelFor?: (option: T) => string;
  titleFor?: (option: T) => string | undefined;
  /** A stronger fill on the picked options (the plan builders). */
  strong?: boolean;
}) {
  const tap = (o: T) => {
    if (value.includes(o)) { onChange(value.filter((x) => x !== o)); return; }
    const next = [...value, o];
    onChange(max && next.length > max ? next.slice(next.length - max) : next);
  };
  return (
    <div data-track className="glass flex flex-wrap gap-1 rounded-[20px] p-[3px]" role="group">
      {options.map((option) => {
        const active = value.includes(option);
        const own = accentFor?.(option);
        const tone = own === 'var(--accent)' ? undefined : own;
        return (
          <motion.button
            initial={false}
            key={option}
            type="button"
            title={titleFor?.(option)}
            aria-pressed={active}
            data-option={option}
            onClick={() => tap(option)}
            whileTap={press}
            animate={{ color: active ? (tone ? `rgb(${tone})` : 'var(--text)') : 'var(--text-dim)' }}
            transition={spring}
            className="relative flex-[1_0_auto] whitespace-nowrap rounded-full px-3 py-2 text-[12px] font-medium"
          >
            {/* Several can be on, so none slides: each grows in place into the same pill (globals.css, "The chosen pill"), and shrinks away the same way. */}
            <AnimatePresence>{active && (
              <motion.span key="pill" aria-hidden data-pill="window" data-tone={tone ? '' : undefined} className="absolute inset-0 rounded-full border"
                style={{ ['--pill-tone' as string]: tone, background: tone ? `rgb(${tone} / ${strong ? 0.3 : 0.16})` : 'var(--glass-fill-strong)', borderColor: tone ? `rgb(${tone} / ${strong ? 0.85 : 0.5})` : 'var(--glass-stroke)' }}
                initial={{ opacity: 0, scale: 0.7 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.7 }} transition={springSnappy} />
            )}</AnimatePresence>
            <span className={`relative ${active ? 'font-semibold' : ''}`}>{labelFor?.(option) ?? option}</span>
          </motion.button>
        );
      })}
    </div>
  );
}
