'use client';

import { useLayoutEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import { press, spring } from '@/lib/motion';
import { slideKeyframes, type Rect } from '@/lib/glass/slide';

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
  /*
    One highlight per control, moving to whichever option is picked rather than one fading out while
    another fades in — as a drop of liquid (lib/glass/slide): its front leaves first, it stretches and thins
    across the gap and lands as its back catches up. Keyframes on the compositor, so it never stutters while
    the page reacts to the pick; and its size before transforms is the option's, so its glass is built once.
  */
  const box = useRef<HTMLDivElement>(null);
  const pill = useRef<HTMLSpanElement>(null);
  const last = useRef<Rect | null>(null);
  const index = value === null ? -1 : options.indexOf(value);
  const accent = index >= 0 ? (accentFor?.(options[index]) ?? 'var(--accent)') : 'var(--accent)';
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
      if (!move || !from || document.documentElement.dataset.reduceMotion === 'true') return;
      if (Math.abs(from.left - to.left) < 0.5 && Math.abs(from.top - to.top) < 0.5 && Math.abs(from.width - to.width) < 0.5) return;
      const { keyframes, duration } = slideKeyframes(from, to);
      el.animate(keyframes, { duration, easing: 'linear' });
    };
    place(true);
    const ro = new ResizeObserver(() => place(false));
    ro.observe(host);
    return () => ro.disconnect();
  }, [index]);
  return (
    <div ref={box} data-track className={`glass relative flex rounded-[calc(16px*var(--rk))] p-1 ${compact ? 'gap-0.5' : 'flex-wrap gap-1'}`}>
      {index >= 0 && (
        <span
          ref={pill}
          aria-hidden
          data-segmented-pill
          // Liquid glass (components/glass/LiquidEngine): the pill is a lens tinted with its colour.
          data-liquid="8"
          className="pointer-events-none absolute rounded-[calc(12px*var(--rk))] border"
          style={{
            transformOrigin: '0 0',
            ['--lg-tint' as string]: `rgb(${accent} / ${strong ? 0.26 : 0.14})`,
            background: `rgb(${accent} / ${strong ? 0.3 : 0.16})`,
            borderColor: `rgb(${accent} / ${strong ? 0.85 : 0.5})`,
            boxShadow: `0 0 18px rgb(${accent} / 0.22)`,
            transition: 'background-color 240ms ease, border-color 240ms ease, box-shadow 240ms ease',
          }}
        />
      )}
      {options.map((option, i) => {
        const active = i === index;
        const tone = accentFor?.(option) ?? 'var(--accent)';
        return (
          <motion.button
            initial={false}
            key={option}
            type="button"
            title={titleFor?.(option)}
            aria-pressed={active}
            data-option={option}
            data-option-index={i}
            onClick={() => onChange(option)}
            whileTap={press}
            animate={{ color: active ? `rgb(${tone})` : 'var(--text-dim)' }}
            transition={spring}
            // Never narrower than its label: when the row is full, options wrap to a second row instead of overlapping.
            className={`relative rounded-[calc(12px*var(--rk))] font-medium whitespace-nowrap ${compact ? 'min-w-0 flex-1 px-1 py-[7px] text-[11.5px]' : 'flex-[1_0_auto] px-3 py-2 text-[12px]'}`}
          >
            <span className={`relative ${strong && active ? 'font-semibold' : ''}`}>{labelFor?.(option) ?? option}</span>
          </motion.button>
        );
      })}
    </div>
  );
}
