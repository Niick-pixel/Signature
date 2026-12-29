'use client';

import { useId } from 'react';
import { motion } from 'framer-motion';
import { spring } from '@/lib/motion';
import { ringsFor, type DayRings, type RingId } from '@/lib/consistency';

/** One colour per ring: a palette of their own (globals.css), deeper on light grounds. */
export const RING_COLOR: Record<RingId, string> = {
  prep: 'var(--ring-prep-b)',
  rules: 'var(--ring-rules-b)',
  journal: 'var(--ring-journal-b)',
  review: 'var(--ring-review-b)',
  reads: 'var(--ring-reads-b)',
};

/** The lighter stop each ring's gradient starts from. */
export const RING_LIGHT: Record<RingId, string> = {
  prep: 'var(--ring-prep-a)',
  rules: 'var(--ring-rules-a)',
  journal: 'var(--ring-journal-a)',
  review: 'var(--ring-review-a)',
  reads: 'var(--ring-reads-a)',
};

/**
 * The day's rings, outside in: Prep, Rules, Journal, Review, and Reads when it is on. A closed
 * ring is a full circle; an open one a faint track; one that does not apply
 * (no trades: nothing to journal) a fainter one.
 */
export function Rings({ day, size = 76, stroke }: { day: Pick<DayRings, 'rings'>; size?: number; stroke?: number }) {
  const rings = ringsFor([day]);
  // A fifth ring fits in the same circle: each a little thinner and closer.
  const five = rings.length > 4;
  const w = (stroke ?? Math.max(2, size / 11)) * (five ? 0.74 : 1);
  const gap = w * (five ? 0.28 : 0.35);
  const uid = useId().replace(/:/g, '');
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden className="shrink-0 -rotate-90">
      <defs>
        {rings.map((r) => (
          <linearGradient key={r.id} id={`${uid}-${r.id}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={RING_LIGHT[r.id]} />
            <stop offset="100%" stopColor={RING_COLOR[r.id]} />
          </linearGradient>
        ))}
      </defs>
      {rings.map((r, i) => {
        const rad = size / 2 - w / 2 - i * (w + gap);
        if (rad <= w / 2) return null;
        const c = 2 * Math.PI * rad;
        const state = day.rings[r.id];
        return (
          <g key={r.id}>
            <circle cx={size / 2} cy={size / 2} r={rad} fill="none" stroke={RING_COLOR[r.id]} strokeOpacity={state === 'na' ? 0.07 : 0.18} strokeWidth={w} />
            {state === 'done' && (
              <motion.circle cx={size / 2} cy={size / 2} r={rad} fill="none" stroke={`url(#${uid}-${r.id})`} strokeWidth={w} strokeLinecap="round"
                strokeDasharray={c} initial={{ strokeDashoffset: c }} animate={{ strokeDashoffset: 0 }} transition={{ ...spring, delay: i * 0.06 }} />
            )}
          </g>
        );
      })}
    </svg>
  );
}

/** The legend beside the rings: each ring with done / open / not today. */
export function RingLegend({ day }: { day: Pick<DayRings, 'rings' | 'reads'> }) {
  return (
    <ul className="space-y-0.5 text-[11.5px]">
      {ringsFor([day]).map((r) => {
        const s = day.rings[r.id];
        return (
          <li key={r.id} className="flex items-center gap-1.5" title={r.hint} data-ring={r.id} data-ring-state={s}>
            <span className="size-2 rounded-full" style={{ background: `linear-gradient(135deg, ${RING_LIGHT[r.id]}, ${RING_COLOR[r.id]})`, opacity: s === 'done' ? 1 : 0.3 }} />
            <span style={{ color: s === 'done' ? 'var(--text)' : 'var(--text-dim)' }}>{r.label}</span>
            <span className="ml-auto" style={{ color: 'var(--text-faint)' }}>{s === 'done' ? '✓' : s === 'na' ? 'no trades' : r.id === 'reads' && day.reads?.done ? `${day.reads.done} of ${day.reads.goal}` : 'open'}</span>
          </li>
        );
      })}
    </ul>
  );
}
