'use client';

/** Customize one strategy's page: its sections (order, names, which show, your own), its colour, the chart on its card. */

import { useState } from 'react';
import { Reorder, motion, useDragControls } from 'framer-motion';
import { Overlay } from '@/components/ui/Overlay';
import { Button } from '@/components/ui/Button';
import { ACCENT_NAMES, ACCENT_PRESETS } from '@/lib/preferences';
import { press, spring } from '@/lib/motion';
import { MAX_ITEMS, SECTIONS, emptyDoc, newItemId, placedSections, type PlacedSection, type SectionKey, type StrategyDoc, type StrategyShot } from '@/lib/strategy';

const faint = { color: 'var(--text-faint)' } as const;
const dim = { color: 'var(--text-dim)' } as const;
const small = '!px-3 !py-1 !text-[11.5px]';
const caps = 'text-[10.5px] font-semibold uppercase tracking-[0.08em]';
const round = 'grid size-7 shrink-0 place-items-center rounded-full text-[11px] disabled:opacity-30';

export function StrategyCustomize({ open, onClose, doc, shots, change, onRemoveOwn, onDuplicate, onDelete }: {
  open: boolean; onClose: () => void; doc: StrategyDoc; shots: StrategyShot[]; change: (p: Partial<StrategyDoc>) => void;
  onRemoveOwn: (id: string) => void; onDuplicate: () => void; onDelete: () => void;
}) {
  const { look } = doc;
  const placed = placedSections(doc);
  const keys = placed.map((s) => s.key);
  const set = (p: Partial<StrategyDoc['look']>) => change({ look: { ...look, ...p } });
  const move = (i: number, by: number) => { const l = [...keys]; [l[i], l[i + by]] = [l[i + by], l[i]]; set({ order: l }); };
  const rename = (s: PlacedSection, v: string) => {
    if (s.own) { change({ own: doc.own.map((o) => (o.id === s.own!.id ? { ...o, title: v } : o)) }); return; }
    const names = { ...look.names }; const k = s.key as SectionKey;
    if (v.trim()) names[k] = v; else delete names[k];
    set({ names });
  };
  const addOwn = () => {
    const id = newItemId();
    change({ own: [...doc.own, { id, title: '', body: '' }], look: { ...look, order: [...keys, `own:${id}`] } });
    window.setTimeout(() => document.querySelector<HTMLInputElement>(`[data-layout-row="own:${id}"] input`)?.focus(), 60);
  };
  const changed = look.order.length > 0 || look.hidden.length > 0 || Object.keys(look.names).length > 0;
  const swatch = (c: string | null, label: string) => {
    const on = look.color === c;
    return (
      <motion.button key={c ?? 'theme'} type="button" whileTap={press} transition={spring} onClick={() => set({ color: c })} aria-label={label} title={label} aria-pressed={on} data-page-color={c ?? 'theme'}
        className="grid size-7 place-items-center rounded-full border" style={{ background: c ?? 'var(--glass-fill-strong)', borderColor: on ? 'var(--text)' : 'var(--glass-stroke)', boxShadow: on ? '0 0 0 2px var(--bg-raised), 0 0 0 3.5px var(--text)' : undefined }}>
        {!c && <span className="text-[10px]" style={dim}>A</span>}
      </motion.button>
    );
  };
  return (
    <Overlay open={open} onClose={onClose} className="flex max-h-[calc(100dvh-2rem)] w-[min(38rem,calc(100vw-2rem))] flex-col rounded-[calc(26px*var(--rk))] p-6">
      <div className="flex min-h-0 flex-1 flex-col" data-strategy-customize>
        <div className="flex items-start justify-between gap-4">
          <div><h2 className="text-[17px] font-semibold tracking-tight">Customize this page</h2>
            <p className="mt-0.5 text-[12px]" style={faint}>Only this strategy changes. It saves as you go.</p></div>
          <Button onClick={onClose} className={small} data-customize-done>Done</Button>
        </div>
        <div className="-mx-2 mt-4 min-h-0 flex-1 space-y-6 overflow-y-auto px-2 pb-1">
          <section>
            <div className="mb-2 flex items-center justify-between"><h3 className={caps} style={faint}>Sections</h3>
              {changed && <button type="button" onClick={() => change({ look: { ...look, ...{ order: [], hidden: [], names: {} } } })} className="text-[11.5px] underline underline-offset-2" style={faint} data-layout-reset>Back to the usual order and names</button>}</div>
            <Reorder.Group axis="y" values={keys} onReorder={(order: string[]) => set({ order })} className="space-y-1.5">
              {placed.map((s, i) => (
                <Row key={s.key} s={s} i={i} count={placed.length} name={s.own ? s.own.title : look.names[s.key as SectionKey] ?? ''} usual={SECTIONS.find((x) => x.key === s.key)?.title ?? 'Name it: Statistics, Psychology…'}
                  written={!!s.own && (!!s.own.body.trim() || shots.some((x) => x.place === s.key))}
                  onMove={(by) => move(i, by)} onName={(v) => rename(s, v)} onRemove={s.own ? () => onRemoveOwn(s.own!.id) : undefined}
                  onShow={() => set({ hidden: s.hidden ? look.hidden.filter((k) => k !== s.key) : [...look.hidden, s.key] })} />
              ))}
            </Reorder.Group>
            {doc.own.length < MAX_ITEMS && <button type="button" onClick={addOwn} data-add-section className="mt-2 w-full rounded-[calc(14px*var(--rk))] border border-dashed px-3.5 py-2.5 text-left text-[12.5px] font-medium" style={{ borderColor: 'rgb(var(--accent) / 0.45)', color: 'rgb(var(--accent))' }}>+ Add a section of your own</button>}
            <p className="mt-2 text-[11.5px]" style={faint}>A hidden section leaves the page and keeps what you wrote in it.</p>
          </section>
          <section>
            <h3 className={`${caps} mb-2`} style={faint}>Colour</h3>
            <div className="flex flex-wrap gap-2 p-1">{swatch(emptyDoc().look.color, 'The theme’s')}{ACCENT_PRESETS.map((c) => swatch(c, ACCENT_NAMES[c] ?? c))}</div>
          </section>
          {shots.length > 0 && (
            <section>
              <h3 className={`${caps} mb-2`} style={faint}>Chart on its card</h3>
              <div className="grid grid-cols-3 gap-2 p-1 sm:grid-cols-4">
                {shots.map((x) => (
                  <button key={x.id} type="button" onClick={() => set({ cover: look.cover === x.id ? null : x.id })} aria-pressed={look.cover === x.id} data-cover={x.id} aria-label={x.caption || 'Chart'}
                    className="overflow-hidden rounded-[calc(12px*var(--rk))] border" style={{ borderColor: look.cover === x.id ? 'rgb(var(--accent))' : 'var(--glass-stroke)', boxShadow: look.cover === x.id ? '0 0 0 2px rgb(var(--accent) / 0.4)' : undefined }}>
                    <img src={`/api/screenshots/${x.path}?w=360`} alt="" loading="lazy" className="aspect-[16/9] w-full object-cover" /></button>
                ))}
              </div>
            </section>
          )}
        </div>
        <div className="mt-4 flex items-center justify-between gap-3 border-t pt-4" style={{ borderColor: 'var(--glass-stroke)' }}>
          <Button onClick={onDuplicate} className={small} title="A copy of the page and its charts, without its trades or rubric" data-duplicate-strategy>Duplicate strategy</Button>
          <Button variant="danger" onClick={onDelete} className={small} data-delete-strategy>Delete strategy</Button>
        </div>
      </div>
    </Overlay>
  );
}

function Row({ s, i, count, name, usual, written, onMove, onName, onShow, onRemove }: {
  s: PlacedSection; i: number; count: number; name: string; usual: string; written: boolean;
  onMove: (by: number) => void; onName: (v: string) => void; onShow: () => void; onRemove?: () => void;
}) {
  const drag = useDragControls();
  // Something is written in it: the second press removes it.
  const [sure, setSure] = useState(false);
  const fill = { background: 'var(--glass-fill-strong)', ...dim } as const;
  return (
    <Reorder.Item value={s.key} dragListener={false} dragControls={drag} transition={spring} whileDrag={{ zIndex: 2, backgroundColor: 'var(--bg-raised)', boxShadow: 'var(--shadow-card)' }} data-layout-row={s.key} data-hidden={s.hidden || undefined}
      className="flex items-center gap-2 rounded-[calc(14px*var(--rk))] border px-2.5 py-1.5" style={{ borderColor: 'var(--glass-stroke)', backgroundColor: 'var(--glass-fill)', position: 'relative' }}>
      <span aria-hidden onPointerDown={(e) => { e.preventDefault(); drag.start(e); }} className="cursor-grab touch-none select-none px-1 text-[13px] active:cursor-grabbing" style={faint}>⠿</span>
      <input value={name} maxLength={60} placeholder={usual} aria-label={`Name of ${s.title}`} onChange={(e) => onName(e.target.value)}
        className={`min-w-0 flex-1 bg-transparent py-1 text-[13px] font-medium outline-none ${s.own ? 'placeholder:text-[color:var(--text-faint)]' : 'placeholder:text-[color:var(--text)]'}`} style={{ opacity: s.hidden ? 0.45 : 1 }} />
      {sure ? <><Button variant="danger" className={small} onClick={onRemove} data-section-remove-yes>Remove it</Button><Button className={small} onClick={() => setSure(false)}>Keep</Button></> : <>
        <button type="button" role="switch" aria-checked={!s.hidden} onClick={onShow} data-section-show className="rounded-full px-2.5 py-1 text-[11.5px] font-medium" style={s.hidden ? fill : { background: 'rgb(var(--accent) / 0.14)', color: 'rgb(var(--accent))' }}>{s.hidden ? 'Hidden' : 'Shown'}</button>
        <button type="button" className={round} style={fill} disabled={i === 0} onClick={() => onMove(-1)} aria-label={`Move ${s.title} up`}>↑</button>
        <button type="button" className={round} style={fill} disabled={i === count - 1} onClick={() => onMove(1)} aria-label={`Move ${s.title} down`}>↓</button>
        {onRemove && <button type="button" className={round} style={fill} onClick={() => (written ? setSure(true) : onRemove())} aria-label={`Remove ${s.title}`}>✕</button>}
      </>}
    </Reorder.Item>
  );
}
