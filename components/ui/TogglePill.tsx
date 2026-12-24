'use client';

import { motion } from 'framer-motion';
import { press, spring } from '@/lib/motion';
import { BarGlyph } from './BarButton';

interface TogglePillProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  hint?: string;
}

/** On or off: a capsule carrying a small switch, as the title bar's toggles do (globals.css, .ui-switch). */
export function TogglePill({ checked, onChange, label, hint }: TogglePillProps) {
  return (
    <motion.button initial={false} type="button" role="switch" aria-checked={checked} title={hint}
      onClick={() => onChange(!checked)} whileTap={press} transition={spring} className="ui-switch" data-liquid="">
      <BarGlyph kind="toggle" on={checked} />
      <span className="text-left leading-tight">{label}</span>
    </motion.button>
  );
}
