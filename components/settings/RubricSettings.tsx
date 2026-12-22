'use client';

/** Settings → Rubric: which rubric New trade opens with, and your own ones (editor: components/rubric/RubricEditor). */

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import { Button } from '@/components/ui/Button';
import { RubricEditor, type EditorTarget } from '@/components/rubric/RubricEditor';
import { fromFile, maxPoints, toFile, type CustomRubric } from '@/lib/customRubric';
import { ALL_STARTERS } from '@/lib/rubricStarters';
import { press, spring } from '@/lib/motion';

type SectionComp = (p: { title: string; hint?: string; children: React.ReactNode }) => React.ReactElement;
const faint = { color: 'var(--text-faint)' } as const;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
const small = '!px-3 !py-1 !text-[11.5px]';

export function RubricSettings({ Section }: { Section: SectionComp }) {
  const router = useRouter();
  const [data, setData] = useState<{ rubrics: CustomRubric[]; active: string | null } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [editing, setEditing] = useState<EditorTarget | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const load = useCallback(async () => {
    const r = await fetch('/api/rubrics').catch(() => null);
    if (r?.ok) setData(await r.json()); else setMessage('Your rubrics could not be read.');
  }, []);
  useEffect(() => { void load(); }, [load]);

  /** One change on the server, then the list and every prefetched screen (New trade) read it again. */
  const send = async (url: string, method: string, body?: unknown): Promise<boolean> => {
    setMessage(null);
    const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }).catch(() => null);
    if (!r?.ok) { setMessage((await r?.json().catch(() => null))?.error ?? 'Not saved. Try again.'); return false; }
    await load();
    router.refresh();
    return true;
  };
  const share = (r: CustomRubric) => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(toFile(r), null, 2)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url; a.download = `${r.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'rubric'}.rubric.json`;
    a.click();
    URL.revokeObjectURL(url);
  };
  const open = async (f: File) => {
    setMessage(null);
    let raw: unknown = null;
    try { raw = JSON.parse(await f.text()); } catch { /* fromFile says so */ }
    const r = fromFile(raw);
    // Opened in the editor first: you see what it asks before it is yours.
    if (r.ok) setEditing({ id: null, ...r.value }); else setMessage(r.error);
  };

  const live = data?.rubrics.filter((r) => !r.archived_at) ?? [];
  const archived = data?.rubrics.filter((r) => r.archived_at) ?? [];
  const card = (id: string | null, name: string, about: string, buttons?: React.ReactNode) => {
    const on = data?.active === id;
    return (
      <div key={id ?? 'signature'} className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-[calc(16px*var(--rk))] border px-3.5 py-3" data-rubric-card={id ?? 'signature'} data-active={on || undefined}
        style={{ borderColor: on ? 'rgb(var(--accent) / 0.55)' : 'var(--glass-stroke)', background: on ? 'rgb(var(--accent) / 0.06)' : 'var(--glass-fill)' }}>
        <motion.button type="button" role="radio" aria-checked={on} whileTap={press} transition={spring} onClick={() => { if (!on) void send('/api/rubrics', 'PUT', { active: id }); }}
          className="flex min-w-0 flex-1 basis-[15rem] items-center gap-3 text-left" title="New trade opens with this one">
          <span aria-hidden className="grid size-[18px] shrink-0 place-items-center rounded-full border" style={{ borderColor: on ? 'rgb(var(--accent))' : 'var(--glass-stroke)' }}>
            {on && <span className="size-2.5 rounded-full" style={{ background: 'rgb(var(--accent))' }} />}
          </span>
          <span className="min-w-0">
            <span className="block truncate text-[13px] font-semibold">{name}</span>
            <span className="block text-[11.5px] leading-snug" style={faint}>{about}</span>
          </span>
        </motion.button>
        {buttons && <div className="flex flex-wrap gap-1.5">{buttons}</div>}
      </div>
    );
  };

  return (
    <div data-settings="rubric">
      <Section title="New trade opens with" hint="With a rubric of your own here, New trade also shows a small picker, so any trade can use another one. Each rubric's results are counted apart.">
        <div className="space-y-2" role="radiogroup" aria-label="New trade opens with">
          {card(null, 'Signature Grade', 'Built in, for the iFVG model: one gate and four rows.')}
          {live.map((r) => card(r.id, r.name,
            [r.description, plural(r.definition.steps.length, 'step'), `${maxPoints(r.definition)} points`, r.trades ? plural(r.trades, 'trade') : '', r.revision > 1 ? `revision ${r.revision}` : ''].filter(Boolean).join(' · '),
            removing === r.id ? <>
              <Button variant="danger" className={small} onClick={() => { setRemoving(null); void send(`/api/rubrics/${r.id}`, 'DELETE'); }} data-rubric-delete-yes>Delete it</Button>
              <Button className={small} onClick={() => setRemoving(null)}>Keep</Button>
            </> : <>
              <Button className={small} onClick={() => setEditing(r)} data-rubric-edit>Edit</Button>
              <Button className={small} onClick={() => setEditing({ id: null, name: `${r.name} copy`.slice(0, 60), description: r.description, definition: r.definition })}>Duplicate</Button>
              <Button className={small} onClick={() => share(r)} title="Save it as a file another trader can open here">Share</Button>
              {r.trades ? <Button className={small} onClick={() => void send(`/api/rubrics/${r.id}`, 'PATCH', { archived: true })} title="Out of New trade. Its trades keep their grades.">Archive</Button>
                : <Button variant="danger" className={small} onClick={() => setRemoving(r.id)} data-rubric-delete>Delete</Button>}
            </>))}
        </div>
      </Section>

      <Section title="Build your own" hint="An outline to rewrite in your own words, not a recommendation. Nothing is saved until you press Save.">
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {ALL_STARTERS.map((s) => (
            <motion.button key={s.id} type="button" whileTap={press} transition={spring} data-starter={s.id}
              onClick={() => setEditing({ id: null, name: s.id === 'blank' ? '' : s.name, description: '', definition: s.definition })}
              className="rounded-[calc(16px*var(--rk))] border px-3.5 py-3 text-left" style={{ borderColor: 'var(--glass-stroke)', background: 'var(--glass-fill)' }}>
              <span className="block text-[12.5px] font-semibold">{s.name}</span>
              <span className="mt-0.5 block text-[11px] leading-snug" style={faint}>{s.about}</span>
            </motion.button>
          ))}
          <motion.button type="button" whileTap={press} transition={spring} onClick={() => file.current?.click()} data-rubric-open-file
            className="rounded-[calc(16px*var(--rk))] border border-dashed px-3.5 py-3 text-left" style={{ borderColor: 'rgb(var(--accent) / 0.45)' }}>
            <span className="block text-[12.5px] font-semibold" style={{ color: 'rgb(var(--accent))' }}>Open a rubric file</span>
            <span className="mt-0.5 block text-[11px] leading-snug" style={faint}>One another trader shared with you.</span>
          </motion.button>
        </div>
        <input ref={file} type="file" accept=".json,application/json" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void open(f); }} />
        {message && <p className="mt-2 text-[12px]" role="alert" style={{ color: 'rgb(var(--grade-f))' }}>{message}</p>}
      </Section>

      {archived.length > 0 && (
        <Section title="Archived" hint="Not offered in New trade. Trades graded on them keep their grades.">
          <div className="space-y-1.5">
            {archived.map((r) => (
              <div key={r.id} className="flex items-center justify-between gap-3 text-[12.5px]" data-rubric-archived={r.id}>
                <span className="min-w-0 truncate" style={{ color: 'var(--text-dim)' }}>{r.name} <span style={faint}>· {plural(r.trades ?? 0, 'trade')}</span></span>
                <Button className={small} onClick={() => void send(`/api/rubrics/${r.id}`, 'PATCH', { archived: false })}>Bring back</Button>
              </div>
            ))}
          </div>
        </Section>
      )}
      <RubricEditor target={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void load(); router.refresh(); }} />
    </div>
  );
}
