'use client';

import { motion } from 'framer-motion';
import { press, springSnappy } from '@/lib/motion';
import type { Preferences } from '@/lib/preferences';

type Glass = Preferences['glassStyle'];

const CHOICES: { id: Glass; label: string; line: string }[] = [
  { id: 'liquid', label: 'Liquid', line: 'Bends what is behind' },
  { id: 'classic', label: 'Classic', line: 'Each theme as drawn' },
  { id: 'solid', label: 'Solid', line: 'Flat and opaque' },
];

/** A small picture of each look: two panels over a bright pool, drawn the way that choice draws them. */
function Sample({ id }: { id: Glass }) {
  const panel: React.CSSProperties = id === 'liquid'
    ? { background: 'linear-gradient(180deg, color-mix(in srgb, var(--glass-specular) 30%, transparent), transparent 55%), color-mix(in srgb, var(--bg-raised) 45%, transparent)', backdropFilter: 'blur(8px) saturate(170%)', border: '1px solid var(--glass-stroke)', boxShadow: 'inset 0 1px 0 var(--glass-specular), 0 8px 16px -10px rgb(0 0 0 / 0.4)' }
    : id === 'classic'
      ? { background: 'color-mix(in srgb, var(--bg-raised) 70%, transparent)', border: '1px solid var(--glass-stroke)', boxShadow: 'inset 0 1px 0 color-mix(in srgb, var(--glass-specular) 60%, transparent)' }
      : { background: 'var(--bg-raised)', border: '1px solid var(--glass-stroke)' };
  return (
    <div className="relative h-[58px] overflow-hidden rounded-[calc(10px*var(--rk))]" style={{ background: 'var(--bg)' }} aria-hidden>
      <div className="absolute -left-3 top-1 size-12 rounded-full" style={{ background: 'rgb(var(--accent) / 0.55)', filter: 'blur(6px)' }} />
      <div className="absolute right-2 top-5 size-10 rounded-full" style={{ background: 'rgb(var(--outcome-win) / 0.45)', filter: 'blur(6px)' }} />
      <div className="absolute left-2.5 right-8 top-2.5 h-[22px] rounded-[calc(6px*var(--rk))]" style={panel} />
      <div className="absolute bottom-2 left-6 right-2.5 h-[18px] rounded-[calc(6px*var(--rk))]" style={panel} />
    </div>
  );
}

export function GlassChoice({ value, onChange }: { value: Glass; onChange: (v: Glass) => void }) {
  return (
    <div className="grid max-w-[30rem] grid-cols-3 gap-2" role="radiogroup" aria-label="Glass" data-glass-setting>
      {CHOICES.map((c) => {
        const on = value === c.id;
        return (
          <motion.button key={c.id} type="button" role="radio" aria-checked={on} onClick={() => onChange(c.id)}
            whileTap={press} transition={springSnappy} data-glass-choice={c.id}
            className="relative flex flex-col justify-start rounded-[calc(14px*var(--rk))] p-1.5 text-left"
            style={{ border: `1px solid ${on ? 'rgb(var(--accent) / 0.7)' : 'var(--glass-stroke)'}`, background: 'var(--glass-fill)', zIndex: on ? 1 : undefined }}>
            {on && <motion.span layoutId="glass-choice" data-liquid="" data-lg-sel transition={springSnappy} className="absolute inset-0 rounded-[calc(14px*var(--rk))]"
              style={{ boxShadow: '0 0 0 3px rgb(var(--accent) / 0.18)' }} />}
            <Sample id={c.id} />
            <span className="mt-1.5 block px-1 text-[12.5px] font-semibold">{c.label}</span>
            <span className="block px-1 pb-0.5 text-[10.5px]" style={{ color: 'var(--text-faint)' }}>{c.line}</span>
          </motion.button>
        );
      })}
    </div>
  );
}
