'use client';

import { forwardRef, useState } from 'react';

type InputProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type' | 'value'> & { value: number; min?: number; max?: number };

/**
 * A slider. The native range input still does the work (keyboard, drag, screen readers, the tests); it sits
 * invisible on top, and what you see is drawn beside it: a groove, a fill up to the value, and a thumb.
 *
 * With Liquid glass the thumb is a real lens (data-liquid): you see the groove and the fill bend through it,
 * and while you hold it, it swells and clears (WWDC25: a control that "lifts into glass" when touched).
 */
export const Slider = forwardRef<HTMLInputElement, InputProps>(function Slider(
  { value, min = 0, max = 100, className = '', style, onPointerDown, onPointerUp, onPointerCancel, ...rest }, ref,
) {
  const [held, setHeld] = useState(false);
  const pct = max > min ? Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100)) : 0;
  const accent = (style as Record<string, string> | undefined)?.accentColor;
  return (
    <span data-slider data-held={held || undefined} className={`lq-slider ${className}`}
      style={{ ['--p' as string]: `${pct}`, ...(accent ? { ['--slider-fill' as string]: accent } : {}) }}>
      <span className="lq-slider-track" aria-hidden><span className="lq-slider-fill" /></span>
      <span className="lq-slider-thumb" data-liquid="9,1.6" aria-hidden />
      <input
        ref={ref} type="range" min={min} max={max} value={value} {...rest}
        onPointerDown={(e) => { setHeld(true); onPointerDown?.(e); }}
        onPointerUp={(e) => { setHeld(false); onPointerUp?.(e); }}
        onPointerCancel={(e) => { setHeld(false); onPointerCancel?.(e); }}
        onBlur={(e) => { setHeld(false); rest.onBlur?.(e); }}
      />
    </span>
  );
});
