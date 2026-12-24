'use client';

import { useState } from 'react';
import { motion } from 'framer-motion';
import { press, spring } from '@/lib/motion';
import { BarInner } from './BarButton';

type Variant = 'primary' | 'ghost' | 'danger';

const VARIANTS: Record<Variant, string> = {
  primary: '',
  ghost: 'text-[color:var(--text)]',
  danger: 'text-[rgb(var(--outcome-loss))]',
};

export function Button({
  variant = 'ghost',
  accent = 'var(--accent)',
  className = '',
  opens,
  size,
  children,
  ...rest
}: React.ComponentProps<typeof motion.button> & { variant?: Variant; accent?: string;
  /** What a tap opens, said by its glyph as on the title bar: a window (glyph in front) or a list under it (chevron behind). */
  opens?: 'window' | 'menu';
  /** Small inside a row or a card's corner, large for the one decision a window is about. */
  size?: 'small' | 'large' }) {
  const isPrimary = variant === 'primary';
  const isDanger = variant === 'danger';
  const [lit, setLit] = useState(false);

  // Ghost and danger buttons take the same colour their text does, so the glow
  // reads as the button's own identity rather than a generic highlight.
  const glowColor = isDanger ? 'var(--outcome-loss)' : accent;

  return (
    <motion.button
      initial={false}
      type="button"
      whileTap={press}
      whileHover={{ y: -1 }}
      onHoverStart={() => setLit(true)}
      onHoverEnd={() => setLit(false)}
      onFocus={() => setLit(true)}
      onBlur={() => setLit(false)}
      animate={{
        borderColor: isPrimary
          ? 'rgba(0,0,0,0)'
          : lit ? `rgb(${glowColor} / 0.5)` : 'var(--glass-stroke)',
        // --ctl-rim: the lit top edge of a glass control, defined only with Liquid glass (globals.css).
        boxShadow: isPrimary
          ? `var(--ctl-rim), 0 8px 24px -8px rgb(${accent} / ${lit ? 0.85 : 0.6}), 0 0 ${lit ? 26 : 0}px rgb(${accent} / 0.4)`
          : lit
            ? `var(--ctl-rim), var(--shadow-card), 0 0 20px rgb(${glowColor} / 0.3)`
            : 'var(--ctl-rim), var(--shadow-card), 0 0 0px rgb(0 0 0 / 0)',
      }}
      transition={spring}
      className={`ui-btn relative select-none outline-none disabled:pointer-events-none disabled:opacity-40 ${VARIANTS[variant]} ${className}`}
      // With Liquid glass a button above the page is the kit's glass (components/glass/LiquidEngine); in a window or
      // a card it is drawn.
      data-liquid="" data-variant={variant} data-size={size}
      style={{
        background: isPrimary ? `rgb(${accent})` : 'var(--glass-fill)',
        backdropFilter: isPrimary ? undefined : 'var(--glass-blur)',
      }}
      {...rest}
    >
      {opens ? <BarInner kind={opens}>{children as React.ReactNode}</BarInner> : children}
    </motion.button>
  );
}
