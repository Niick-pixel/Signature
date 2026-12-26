'use client';

import { useLayoutEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import { press, spring } from '@/lib/motion';
import { type Rect } from '@/lib/glass/slide';
import { movePill } from '@/lib/glass/pill';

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
  /** Names the group and makes it a set of radios (Choice). */
  radio?: string;
}

/**
 * A row of choices, all visible at once. Used where the answer is already known
 * and a dropdown would just hide it behind a click — the trade's outcome, most
 * of all, which you know before you start writing anything down.
 */
export function Segmented<T extends string>({
  value, onChange, options, accentFor, labelFor, titleFor, compact = false, strong = false, radio,
}: SegmentedProps<T>) {
  /*
    One highlight per control, moving to whichever option is picked rather than one fading out while
    another fades in, with the move every pill makes (lib/glass/pill): clear while it travels, frosted once it
    lands. Keyframes on the compositor, so it never stutters while the page reacts to the pick.
  */
  const box = useRef<HTMLDivElement>(null);
  const pill = useRef<HTMLSpanElement>(null);
  const last = useRef<Rect | null>(null);
  const index = value === null ? -1 : options.indexOf(value);
  // A colour only where the choice means something (a win, a loss, a grade); any other choice is the plain pill.
  const toneOf = (o: T) => { const c = accentFor?.(o); return c === 'var(--accent)' ? undefined : c; };
  const tone = index >= 0 ? toneOf(options[index]) : undefined;
  useLayoutEffect(() => {
    const host = box.current; const el = pill.current;
    if (!host || !el) { last.current = null; return; }
    const place = (move: boolean) => {
      const btn = host.querySelector<HTMLElement>(`[data-option-index="${index}"]`);
      if (!btn) return;
      const to = { left: btn.offsetLeft, top: btn.offsetTop, width: btn.offsetWidth, height: btn.offsetHeight };
      const from = last.current;
      last.current = to;
      Object.assign(el.style, { left: `${to.left}px`, top: `${to.top}px`, width: `${to.width}px`, height: `${to.height}px` });
      if (move && from) movePill(el, from, to);
    };
    place(true);
    const ro = new ResizeObserver(() => place(false));
    ro.observe(host);
    return () => ro.disconnect();
  }, [index]);
  return (
    <div ref={box} data-track {...(radio ? { role: 'radiogroup', 'aria-label': radio } : {})} className={`glass relative flex rounded-[20px] p-[3px] ${compact ? 'gap-0.5' : 'flex-wrap gap-1'}`}>
      {index >= 0 && (
        <span
          ref={pill}
          aria-hidden
          data-segmented-pill
          data-pill="window" data-liquid="" data-lg-sel="" data-lg-rest="" data-tone={tone ? '' : undefined}
          className="pointer-events-none absolute rounded-full border"
          style={{
            transformOrigin: '0 0',
            ['--pill-tone' as string]: tone,
            background: tone ? `rgb(${tone} / ${strong ? 0.3 : 0.16})` : 'var(--glass-fill-strong)',
            borderColor: tone ? `rgb(${tone} / ${strong ? 0.85 : 0.5})` : 'var(--glass-stroke)',
          }}
        />
      )}
      {options.map((option, i) => {
        const active = i === index;
        const mine = toneOf(option);
        return (
          <motion.button
            initial={false}
            key={option}
            type="button"
            title={titleFor?.(option)}
            {...(radio ? { role: 'radio', 'aria-checked': active } : { 'aria-pressed': active })}
            data-option={option}
            data-option-index={i}
            onClick={() => onChange(option)}
            whileTap={press}
            animate={{ color: active ? (mine ? `rgb(${mine})` : 'var(--text)') : 'var(--text-dim)' }}
            transition={spring}
            // Never narrower than its label: when the row is full, options wrap to a second row instead of overlapping.
            className={`relative rounded-full font-medium whitespace-nowrap ${compact ? 'min-w-0 flex-1 px-1 py-[7px] text-[11.5px]' : 'flex-[1_0_auto] px-3 py-2 text-[12px]'}`}
          >
            <span className={`relative ${active ? 'font-semibold' : ''}`}>{labelFor?.(option) ?? option}</span>
          </motion.button>
        );
      })}
    </div>
  );
}
