'use client';

import { useId } from 'react';
import { LensPill } from '@/components/glass/LensPill';
import { springSnappy } from '@/lib/motion';

interface PickRowProps<T extends string | number> {
  /** Null or undefined: nothing chosen yet. */
  value: T | null | undefined;
  onPick: (option: T) => void;
  options: readonly T[];
  /** Names the group and makes it a set of radios. */
  label?: string;
  labelFor?: (option: T) => React.ReactNode;
  titleFor?: (option: T) => string | undefined;
  /** The colour a choice means something in, as `var(--amber)`. */
  toneFor?: (option: T) => string | undefined;
  /** The attribute each option carries its own value in (`data-setup-option`). */
  mark?: `data-${string}`;
  disabled?: boolean;
  /** No groove of its own: it lies in one already, or stands free. */
  bare?: boolean;
  className?: string;
}

/**
 * One of several, as small chips in a groove: the chosen one is the tabs' own drop of glass, which slides to the next pick
 * and can be held and dragged there (components/glass/HoldDrag). Several at once are plain chips; larger choices are Segmented.
 */
export function PickRow<T extends string | number>({ value, onPick, options, label, labelFor, titleFor, toneFor, mark, disabled, bare, className = '', ...rest }:
  PickRowProps<T> & Omit<React.ComponentProps<'div'>, keyof PickRowProps<T>>) {
  const id = useId();
  return (
    <div {...rest} {...(bare ? {} : { 'data-groove': '' })} {...(label ? { role: 'radiogroup', 'aria-label': label } : {})} className={`flex flex-wrap ${className}`}>
      {options.map((o) => {
        const on = value === o, tone = toneFor?.(o);
        return (
          <button key={String(o)} type="button" disabled={disabled} title={titleFor?.(o)} onClick={() => onPick(o)}
            {...(label ? { role: 'radio', 'aria-checked': on } : { 'aria-pressed': on })} {...(mark ? { [mark]: String(o) } : {})}
            className={`ui-chip relative disabled:cursor-default ${tone ? 'ui-tone' : ''}`}
            // Above its neighbours, so the pill travels over their words both ways.
            style={{ zIndex: on ? 1 : undefined, ...(tone ? { color: on ? `rgb(${tone})` : 'var(--text-dim)' } : {}) }}>
            {on && <LensPill id={id} tone={tone} transition={springSnappy} />}
            <span className="relative">{labelFor ? labelFor(o) : String(o)}</span>
          </button>
        );
      })}
    </div>
  );
}
