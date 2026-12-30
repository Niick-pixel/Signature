'use client';

import { useLayoutEffect, useRef } from 'react';
import { moveKnob, pressKnob } from '@/lib/glass/pill';

interface TogglePillProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  hint?: string;
}

/** How far the knob travels: the track, less the knob and the room round it (globals.css, .ui-track). */
const TRAVEL = 14;

/**
 * On or off: a capsule carrying a switch (globals.css, .ui-switch). The knob is a drop of the tabs' own glass: held, it swells and
 * turns clear; let go, it crosses over, bending the track's colour, and frosts as it lands (lib/glass/pill).
 */
export function TogglePill({ checked, onChange, label, hint }: TogglePillProps) {
  const knob = useRef<HTMLSpanElement>(null);
  const was = useRef(checked);
  const held = useRef(false);
  useLayoutEffect(() => {
    if (was.current === checked) return;
    was.current = checked;
    if (knob.current) moveKnob(knob.current, checked ? -TRAVEL : TRAVEL);
  }, [checked]);
  const press = (down: boolean) => {
    if (held.current === down || !knob.current) return;
    held.current = down;
    pressKnob(knob.current, down);
  };
  return (
    <button type="button" role="switch" aria-checked={checked} title={hint} className="ui-switch" data-no-press=""
      onPointerDown={(e) => { if (e.button === 0) press(true); }} onPointerLeave={() => press(false)} onPointerCancel={() => press(false)}
      onPointerUp={() => press(false)} onClick={() => { held.current = false; onChange(!checked); }}>
      <span className="ui-track" data-on={checked ? '' : undefined} aria-hidden>
        <span ref={knob} data-liquid="" data-lg-sel="" data-lg-rest="" data-pill="switch" />
      </span>
      <span className="min-w-0 text-left leading-tight">{label}</span>
    </button>
  );
}

/** Switches in columns, so each starts under the one above it. `cols`: as many as the longest name leaves room for. */
export function SwitchGrid({ cols = 2, className = '', children, ...rest }: { cols?: 1 | 2 | 3 | 5; children: React.ReactNode } & React.ComponentProps<'div'>) {
  return <div {...rest} className={`ui-switches ${className}`} style={{ ['--cols' as string]: cols }}>{children}</div>;
}
