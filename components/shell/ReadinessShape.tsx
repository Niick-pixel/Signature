'use client';

import { useId } from 'react';
import { motion } from 'framer-motion';
import { press, spring, springSoft } from '@/lib/motion';
import { READINESS, readinessLine, readinessPath, readinessPoints, type Readiness } from '@/lib/readiness';

/** The morning's ratings as one soft shape (lib/readiness), in the theme's colour: it grows toward what is high. */
export function ReadinessShape({ value, size = 128 }: { value: Readiness; size?: number }) {
  const id = useId();
  const r = 44;
  const d = readinessPath(readinessPoints(value, r));
  return (
    <svg width={size} height={size} viewBox="-50 -50 100 100" role="img" aria-label={readinessLine(value) ?? 'Not rated yet'} data-readiness-shape className="shrink-0">
      <defs>
        <radialGradient id={id} gradientUnits="userSpaceOnUse" cx="-10" cy="-14" r="56">
          <stop offset="0" stopColor="rgb(var(--accent))" stopOpacity="0.75" />
          <stop offset="1" stopColor="rgb(var(--accent))" stopOpacity="0.22" />
        </radialGradient>
      </defs>
      {[0.4, 0.7, 1].map((k) => <circle key={k} r={r * k} fill="none" stroke="var(--glass-stroke)" strokeWidth="0.7" />)}
      <motion.path initial={false} animate={{ d }} transition={springSoft} fill={`url(#${id})`} stroke="rgb(var(--accent))" strokeWidth="1.4" strokeLinejoin="round" />
    </svg>
  );
}

/** Rate each 1 to 5 by tapping; tap the same one again to clear it. The shape grows as you go. */
export function ReadinessPicker({ value, onChange }: { value: Readiness; onChange: (v: Readiness) => void }) {
  const set = (key: keyof Readiness, n: number) => {
    const next = { ...value };
    if (next[key] === n) delete next[key]; else next[key] = n;
    onChange(next);
  };
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-3" data-readiness>
      <ReadinessShape value={value} />
      <div className="min-w-[15rem] flex-1 space-y-1">
        {READINESS.map((a) => (
          <div key={a.key} className="flex items-center justify-between gap-3" role="group" aria-label={a.label}>
            <span className="text-[12px]" style={{ color: value[a.key] == null ? 'var(--text-dim)' : 'var(--text)' }}>{a.label}</span>
            <span className="flex">
              {[1, 2, 3, 4, 5].map((n) => {
                const lit = (value[a.key] ?? 0) >= n;
                return (
                  <motion.button key={n} type="button" whileTap={press} transition={spring} onClick={() => set(a.key, n)} aria-pressed={value[a.key] === n}
                    aria-label={`${a.label} ${n} of 5`} title={n === 1 ? a.low : n === 5 ? a.high : undefined} data-readiness-set={`${a.key}-${n}`} className="grid size-7 place-items-center rounded-full">
                    <span className="size-[13px] rounded-full border" style={{ borderColor: lit ? 'rgb(var(--accent))' : 'var(--text-faint)', background: lit ? 'rgb(var(--accent) / 0.85)' : 'transparent', transition: 'background-color 160ms ease, border-color 160ms ease' }} />
                  </motion.button>
                );
              })}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
