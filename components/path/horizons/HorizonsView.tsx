'use client';

import { celebratePayout } from '@/components/prop/PayoutMoment';
import { useState } from 'react';
import { motion } from 'framer-motion';
import { InTitleBar, MergedHeader } from '@/components/shell/TitleSlot';
import { Button } from '@/components/ui/Button';
import { Field, Input } from '@/components/ui/Field';
import { Overlay } from '@/components/ui/Overlay';
import { Segmented } from '@/components/ui/Segmented';
import { Select } from '@/components/ui/Select';
import { useConfirm } from '@/components/ui/Confirm';
import { navigate } from '@/lib/nav';
import { springSoft } from '@/lib/motion';
import { localDay } from '@/lib/day';
import { CONDITION_KINDS, CONDITION_LABEL, ITEM_TYPES, ITEM_TYPE_LABEL, type ConditionKind, type Horizon, type ItemType, type ValueRef } from '@/lib/horizons';
import type { HorizonsSummary, ItemCard } from '@/db/horizons';

/*
  Next, Someday and Trophies (Now is the Path page itself, untouched). Signature never moves money: funds are
  virtual earmarks, and a payout is logged where it always was, on its Prop account — here it shows split.
*/

const usd = (v: number) => `${v < 0 ? '−' : ''}$${Math.abs(Math.round(v)).toLocaleString('en-US')}`;
const fmtDay = (iso: string) => new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const dim = { color: 'var(--text-dim)' } as const;
const faint = { color: 'var(--text-faint)' } as const;
const CARD = 'glass lg-card rounded-[calc(20px*var(--rk))] px-5 py-4';
const SHEET = 'max-h-[calc(100vh-4rem)] w-[min(40rem,calc(100vw-2rem))] overflow-y-auto rounded-[calc(26px*var(--rk))] p-6';

async function post(body: Record<string, unknown> | FormData): Promise<HorizonsSummary | { error: string }> {
  const r = await fetch('/api/horizons', body instanceof FormData ? { method: 'POST', body } : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return r.json();
}

const ABOUT = { next: 'Paths queued to start once the main one is done.', someday: 'Earned, not bought: what unlocks with payouts and steps.', trophies: 'Everything done, unlocked and paid, with what you wrote at the time.' } as const;

export function HorizonsView({ initial, tab, pages }: { initial: HorizonsSummary; tab: Exclude<Horizon, 'now'>; pages: React.ReactNode }) {
  const [s, setS] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const run = async (body: Record<string, unknown> | FormData) => {
    const r = await post(body);
    if ('error' in r) { setError(r.error); return false; }
    setError(null); setS(r); return true;
  };
  const refresh = async () => setS(await (await fetch('/api/horizons')).json());
  return (
    <div className="space-y-6" data-horizons={tab}>
      <InTitleBar merged={<MergedHeader title="Path" data="path" sub={ABOUT[tab]}>{null}</MergedHeader>}
        inline={<header><h1 className="text-[22px] font-semibold tracking-tight">Path</h1><p className="mt-1 text-[13px]" style={dim}>{ABOUT[tab]}</p></header>} />
      {pages}
      {error && <p role="alert" className="text-[12.5px]" style={{ color: 'rgb(var(--warn, 251 191 36))' }}>{error}</p>}
      {tab === 'next' && <NextTab s={s} run={run} />}
      {tab === 'someday' && <SomedayTab s={s} run={run} refresh={refresh} />}
      {tab === 'trophies' && <TrophiesTab s={s} />}
    </div>
  );
}

type Run = (body: Record<string, unknown> | FormData) => Promise<boolean>;

/* ------------------------------------------------------------------ Next */

function NextTab({ s, run }: { s: HorizonsSummary; run: Run }) {
  const [pick, setPick] = useState<string | null>(null);
  const move = (i: number, d: -1 | 1) => {
    const ids = s.next.map((n) => n.path_id);
    const j = i + d;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    run({ action: 'next_order', ids });
  };
  return (
    <section className="space-y-3" data-next>
      <Header title="Next" sub={s.mainDone ? 'The main path is done: any of these can start.' : 'Queued in order. They start once the main path is done — unless tagged Supporting.'} />
      {!s.next.length && <Empty>Nothing queued. Promote a Someday item, or queue one of your paths below.</Empty>}
      {s.next.map((n, i) => {
        const can = s.mainDone || !!n.supporting;
        return (
          <div key={n.path_id} className={CARD} data-next-path={n.path_id}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="text-[11px] tabular-nums" style={faint}>{i + 1}</span>
                  <span className="text-[14px] font-medium">{n.name}</span>
                  {!!n.supporting && <Chip>Supporting</Chip>}
                </div>
                {n.why && <p className="mt-1 text-[12px]" style={dim}>{n.why}</p>}
                <p className="mt-1 text-[11px]" style={faint}>{n.steps ? `${n.steps} step${n.steps === 1 ? '' : 's'}` : 'No steps yet'}</p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <Button onClick={() => move(i, -1)} disabled={i === 0} title="Earlier" aria-label="Earlier">↑</Button>
                <Button onClick={() => move(i, 1)} disabled={i === s.next.length - 1} title="Later" aria-label="Later">↓</Button>
                <Button onClick={() => run({ action: 'supporting', path: n.path_id, on: !n.supporting })} data-supporting
                  title="Supporting: runs alongside the main path (study, health, a skill)">{n.supporting ? 'Not supporting' : 'Supporting'}</Button>
                <Button onClick={() => navigate(`/path?p=${encodeURIComponent(n.path_id)}&edit=1`)}>Steps</Button>
                <Button variant={can ? 'primary' : 'ghost'} onClick={() => run({ action: 'start', path: n.path_id })} data-start
                  title={can ? 'Start it: it moves to Now' : 'The main path comes first'}>{can ? 'Start' : 'Waits for main'}</Button>
              </div>
            </div>
          </div>
        );
      })}
      {s.queueable.length > 0 && (
        <div className="flex flex-wrap items-end gap-2 pt-2" data-queue>
          <div className="min-w-[14rem]">
            <Field label="Queue a path" quiet hint="It leaves Now and waits here. Nothing on it changes.">
              <Select<string> value={pick} onChange={setPick} options={s.queueable.map((q) => q.id)} labelFor={(id) => s.queueable.find((q) => q.id === id)?.name ?? id} placeholder="Pick a path…" />
            </Field>
          </div>
          <Button onClick={() => pick && run({ action: 'queue', path: pick }).then(() => setPick(null))} disabled={!pick}>Queue</Button>
        </div>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ Someday */

function SomedayTab({ s, run, refresh }: { s: HorizonsSummary; run: Run; refresh: () => Promise<void> }) {
  const [editing, setEditing] = useState<ItemCard | 'new' | null>(null);
  const [planOpen, setPlanOpen] = useState(false);
  const [payoutOpen, setPayoutOpen] = useState(false);
  const [spendOpen, setSpendOpen] = useState(false);
  const [archive, setArchive] = useState(false);
  const locked = s.items.filter((i) => i.status === 'locked');
  const unlocked = s.items.filter((i) => i.status === 'unlocked');
  const dropped = s.items.filter((i) => i.status === 'dropped');
  return (
    <>
      {s.pruneDue && <Prune s={s} run={run} />}

      <section className="space-y-3" data-funds>
        <Header title="Funds" sub={`Virtual: Signature never moves money. Phase ${s.phase} — ${s.phase === 'A' ? 'filling the Buffer first' : 'the Buffer is full'}.`}>
          <Button opens="window" variant="primary" onClick={() => setPayoutOpen(true)} data-log-payout>Log a payout</Button>
          <Button opens="window" onClick={() => setPlanOpen(true)} data-plan-open>Payout plan</Button>
          <Button opens="window" onClick={() => setSpendOpen(true)}>Spent</Button>
        </Header>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {s.funds.map((f) => (
            <div key={f.id} className={CARD} data-fund={f.id}>
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-[13px] font-medium">{f.name}</span>
                <span className="text-[11px] tabular-nums" style={faint}>{f.share}% now</span>
              </div>
              <div className="mt-1 text-[20px] font-semibold tabular-nums">{usd(f.balance)}</div>
              {f.target_now != null ? <Bar fraction={f.target_now > 0 ? f.balance / f.target_now : 1} /> : null}
              <p className="mt-1.5 text-[11px]" style={faint}>
                {f.target_now != null ? `of ${usd(f.target_now)}${f.target_ref ? ' (6 × living costs)' : ''}` : f.note || 'No target'}
              </p>
              {f.monthsToGo != null && f.balance < (f.target_now ?? 0) && (
                <p className="mt-1 text-[11px]" style={dim} data-projection>At your 6-month average, about {f.monthsToGo} month{f.monthsToGo === 1 ? '' : 's'} to go.</p>
              )}
            </div>
          ))}
        </div>
        <Settings s={s} run={run} />
      </section>

      <Payouts s={s} />

      <section className="space-y-3" data-someday>
        <Header title="Someday" sub="Earned, not bought. Each unlocks when all its conditions are true, and stays unlocked.">
          <Button opens="window" onClick={() => setEditing('new')} data-new-item>New item</Button>
        </Header>
        {locked.map((i) => <Item key={i.id} item={i} s={s} run={run} onEdit={() => setEditing(i)} />)}
        {unlocked.length > 0 && <h3 className="pt-2 text-[11px] font-semibold uppercase tracking-[0.08em]" style={faint}>Unlocked</h3>}
        {unlocked.map((i) => <Item key={i.id} item={i} s={s} run={run} onEdit={() => setEditing(i)} />)}
        {dropped.length > 0 && (
          <div>
            <button type="button" className="text-[11.5px] underline-offset-2 hover:underline" style={faint} onClick={() => setArchive((v) => !v)} data-archive-toggle>
              {archive ? 'Hide' : 'Show'} the archive ({dropped.length})
            </button>
            {archive && <div className="mt-2 space-y-2">{dropped.map((i) => (
              <div key={i.id} className="flex items-center justify-between gap-3 rounded-[calc(14px*var(--rk))] border px-4 py-2 text-[12.5px]" style={{ borderColor: 'var(--border)' }}>
                <span style={dim}>{i.title}</span>
                <Button onClick={() => run({ action: 'restore', id: i.id })}>Bring back</Button>
              </div>
            ))}</div>}
          </div>
        )}
      </section>

      <ItemSheet open={editing !== null} item={editing === 'new' ? null : editing} s={s} run={run} onClose={() => setEditing(null)} />
      <PlanSheet open={planOpen} s={s} run={run} onClose={() => setPlanOpen(false)} />
      <PayoutSheet open={payoutOpen} s={s} onClose={() => setPayoutOpen(false)} onSaved={refresh} />
      <SpendSheet open={spendOpen} s={s} run={run} onClose={() => setSpendOpen(false)} />
    </>
  );
}

function Settings({ s, run }: { s: HorizonsSummary; run: Run }) {
  const [living, setLiving] = useState(String(s.settings.living || ''));
  const [parents, setParents] = useState(s.settings.parents == null ? '' : String(s.settings.parents));
  const save = (key: 'living' | 'parents', v: string) => run({ action: 'settings', [key]: v.trim() === '' ? null : Number(v) });
  return (
    <div className="flex flex-wrap gap-3" data-horizon-settings>
      <div className="w-[13rem]"><Field label="Monthly living costs" quiet hint="Sets the Buffer (6 months of it) and the real-estate bar.">
        <Input inputMode="decimal" value={living} onChange={(e) => setLiving(e.target.value)} onBlur={() => save('living', living)} data-living />
      </Field></div>
      <div className="w-[13rem]"><Field label="Parents' monthly expenses" quiet hint="Needed for Retire my parents (2 × your living + theirs).">
        <Input inputMode="decimal" value={parents} placeholder="Not set" onChange={(e) => setParents(e.target.value)} onBlur={() => save('parents', parents)} data-parents />
      </Field></div>
    </div>
  );
}

function Payouts({ s }: { s: HorizonsSummary }) {
  const name = (id: string) => s.funds.find((f) => f.id === id)?.name ?? id;
  return (
    <section className="space-y-3" data-payouts>
      <Header title="Payouts" sub={s.payoutCount
        ? `${s.payoutCount} received · 6-month average ${usd(s.average ?? 0)} · ${s.streak} month${s.streak === 1 ? '' : 's'} in a row`
        : 'No payout yet. Logged on its Prop account; paid ones are split here.'} />
      {s.payouts.slice(0, 12).map((p) => (
        <div key={p.id} className={CARD} data-payout={p.id}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <span className="text-[14px] font-medium tabular-nums">{usd(p.amount)}</span>
            <span className="text-[11.5px]" style={faint}>{fmtDay(p.date)}{p.account ? ` · ${p.account}` : ''}</span>
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5" data-split>
            {p.lines.map((l, i) => (
              <span key={i} className="rounded-full border px-2.5 py-0.5 text-[11.5px] tabular-nums" style={{ borderColor: 'var(--border)', ...dim }}>
                {name(l.fund_id)} {usd(l.amount)}{l.phase ? <span style={faint}> · {l.phase}</span> : null}
              </span>
            ))}
          </div>
          {p.unlocked.length > 0 && <p className="mt-2 text-[12px]" style={{ color: 'rgb(var(--accent))' }} data-unlocked>Unlocked: {p.unlocked.join(', ')}</p>}
          {p.note && <p className="mt-1.5 text-[12px] italic" style={dim}>“{p.note}”</p>}
        </div>
      ))}
    </section>
  );
}

function Item({ item, s, run, onEdit }: { item: ItemCard; s: HorizonsSummary; run: Run; onEdit: () => void }) {
  const open = item.status === 'unlocked';
  const parent = item.parent_id ? s.items.find((i) => i.id === item.parent_id) : null;
  return (
    <motion.article layout="position" initial={false}
      animate={open ? { scale: [0.985, 1.012, 1] } : { scale: 1 }} transition={springSoft}
      className={CARD} data-item={item.id} data-state={item.status}
      style={open ? { boxShadow: '0 0 0 1px rgb(var(--accent) / 0.45), 0 0 24px rgb(var(--accent) / 0.12)' } : undefined}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <Chip>{ITEM_TYPE_LABEL[item.type]}</Chip>
            <span className="text-[14.5px] font-medium">{item.title}</span>
            {item.cost != null && <span className="text-[12px] tabular-nums" style={faint}>{usd(item.cost)}</span>}
            {open && <Chip tone="accent">Unlocked {item.unlocked_at ? fmtDay(item.unlocked_at) : ''}</Chip>}
            {item.stale && <Chip>stale</Chip>}
            {item.promoted_name && <Chip>On Next</Chip>}
          </div>
          {parent && <p className="mt-0.5 text-[11px]" style={faint}>Stage 2 of {parent.title}</p>}
          {item.why && <p className="mt-1 text-[12.5px]" style={dim}>{item.why}</p>}
          {item.will_not && <p className="mt-1 text-[12px]" style={dim}><span style={faint}>I will not: </span>{item.will_not}</p>}
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Button onClick={onEdit}>Edit</Button>
          {!item.promoted_path_id && <Button onClick={() => run({ action: 'promote', id: item.id })} data-promote title="Make it a Next path">Promote</Button>}
          <Button onClick={() => run({ action: 'drop', id: item.id })} title="To the archive">Drop</Button>
        </div>
      </div>
      <ul className="mt-3 space-y-2.5">
        {item.view.conditions.map((c) => (
          <li key={c.id} data-condition={c.kind} data-met={c.met ? 'yes' : 'no'}>
            <div className="flex flex-wrap items-baseline justify-between gap-2 text-[12px]">
              <span style={{ color: c.met ? 'var(--text)' : 'var(--text-dim)' }}>{c.met ? '✓ ' : ''}{c.label}</span>
              <span className="tabular-nums" style={c.missing === 'needs_number' ? { color: 'rgb(var(--accent))' } : faint}>{c.text}</span>
            </div>
            {c.fraction != null && c.kind !== 'manual' && c.kind !== 'item_unlocked' && c.kind !== 'step_done' && <Bar fraction={c.fraction} />}
            {c.kind === 'manual' && !c.met && !open && <ManualConfirm id={c.id} run={run} />}
          </li>
        ))}
        {!item.view.conditions.length && <li className="text-[12px]" style={faint}>No conditions yet: Edit to add one.</li>}
      </ul>
      {!open && item.view.monthsToGo != null && <p className="mt-2 text-[11.5px]" style={dim}>At your 6-month average, about {item.view.monthsToGo} month{item.view.monthsToGo === 1 ? '' : 's'} to go.</p>}
    </motion.article>
  );
}

function ManualConfirm({ id, run }: { id: string; run: Run }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [file, setFile] = useState<File | null>(null);
  if (!open) return <button type="button" className="mt-1 text-[11.5px] underline-offset-2 hover:underline" style={{ color: 'rgb(var(--accent))' }} onClick={() => setOpen(true)} data-manual-open>Confirm it…</button>;
  const save = () => {
    const f = new FormData();
    f.set('action', 'manual'); f.set('condition', id); f.set('done', 'true'); f.set('note', note);
    if (file) f.set('proof', file);
    run(f).then((ok) => ok && setOpen(false));
  };
  return (
    <div className="mt-2 flex flex-wrap items-end gap-2" data-manual>
      <div className="min-w-[14rem] flex-1"><Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="What shows it is done" /></div>
      <label className="cursor-pointer text-[11.5px]" style={dim}>
        <input type="file" accept="image/*" className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        {file ? file.name : 'Add a screenshot'}
      </label>
      <Button variant="primary" onClick={save} disabled={!note.trim() && !file}>Confirm</Button>
    </div>
  );
}

function Prune({ s, run }: { s: HorizonsSummary; run: Run }) {
  const open = s.items.filter((i) => i.status === 'locked');
  return (
    <section className={`${CARD} space-y-3`} data-prune>
      <Header title="This month's prune" sub="Still wanted? Keep it, drop it to the archive, or promote it to Next." />
      {open.map((i) => (
        <div key={i.id} className="flex flex-wrap items-center justify-between gap-2 text-[12.5px]">
          <span>{i.title}{i.stale && <span style={faint}> · stale</span>}</span>
          <span className="flex gap-1.5">
            <Button onClick={() => run({ action: 'keep', id: i.id })}>Keep</Button>
            <Button onClick={() => run({ action: 'drop', id: i.id })}>Drop</Button>
            {!i.promoted_path_id && <Button onClick={() => run({ action: 'promote', id: i.id })}>Promote</Button>}
          </span>
        </div>
      ))}
      <Button variant="primary" onClick={() => run({ action: 'pruned' })} data-prune-done>Done for this month</Button>
    </section>
  );
}

/* ------------------------------------------------------------------ sheets */

interface CondDraft { kind: ConditionKind; ref: string | null; value: string; value_ref: ValueRef | null }
const NEEDS_REF: Partial<Record<ConditionKind, 'fund' | 'step' | 'item'>> = { fund_at_least: 'fund', step_done: 'step', item_unlocked: 'item' };
const NEEDS_VALUE: ConditionKind[] = ['fund_at_least', 'payout_streak', 'payout_avg', 'funded_active'];
const REF_LABEL: Record<ValueRef, string> = { cost: 'The item\'s cost', target: 'The fund\'s target (full)', living: 'My living costs', twice_living_and_parents: '2 × (living + parents)' };

function ItemSheet({ open, item, s, run, onClose }: { open: boolean; item: ItemCard | null; s: HorizonsSummary; run: Run; onClose: () => void }) {
  const key = `${open}-${item?.id ?? 'new'}`;
  return (
    <Overlay open={open} onClose={onClose} className={SHEET}>
      {open && <ItemForm key={key} item={item} s={s} run={run} onClose={onClose} />}
    </Overlay>
  );
}

function ItemForm({ item, s, run, onClose }: { item: ItemCard | null; s: HorizonsSummary; run: Run; onClose: () => void }) {
  const [title, setTitle] = useState(item?.title ?? '');
  const [type, setType] = useState<ItemType | null>(item?.type ?? null);
  const [why, setWhy] = useState(item?.why ?? '');
  const [cost, setCost] = useState(item?.cost == null ? '' : String(item.cost));
  const [willNot, setWillNot] = useState(item?.will_not ?? '');
  const [conds, setConds] = useState<CondDraft[]>(() => (item?.raw ?? []).map((c) => ({
    kind: c.kind, ref: c.ref, value: c.value == null ? '' : String(c.value), value_ref: c.value_ref,
  })));
  const set = (i: number, patch: Partial<CondDraft>) => setConds((cs) => cs.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  const save = () => run({
    action: 'item', id: item?.id, title, type: type ?? 'life', why, cost: cost.trim() === '' ? null : Number(cost), will_not: willNot,
    conditions: conds.map((c) => ({ kind: c.kind, ref: c.ref, value: c.value.trim() === '' ? null : Number(c.value), value_ref: c.value_ref })),
  }).then((ok) => ok && onClose());
  const refOptions = (k: ConditionKind) => NEEDS_REF[k] === 'fund' ? s.funds.map((f) => f.id) : NEEDS_REF[k] === 'step' ? s.steps.map((x) => x.id) : s.items.filter((x) => x.id !== item?.id).map((x) => x.id);
  const refLabel = (k: ConditionKind, id: string) => NEEDS_REF[k] === 'fund' ? s.funds.find((f) => f.id === id)?.name ?? id
    : NEEDS_REF[k] === 'step' ? s.steps.find((x) => x.id === id)?.title ?? id : s.items.find((x) => x.id === id)?.title ?? id;
  const valueRefs = (k: ConditionKind): ValueRef[] => k === 'fund_at_least' ? ['cost', 'target'] : k === 'payout_avg' ? ['living', 'twice_living_and_parents'] : [];
  return (
    <div className="space-y-4" data-item-form>
      <h2 className="text-[17px] font-semibold">{item ? 'Edit item' : 'New Someday item'}</h2>
      <Field label="Title"><Input value={title} onChange={(e) => setTitle(e.target.value)} data-item-title /></Field>
      <Field label="Type" group><Segmented<ItemType> value={type} onChange={setType} options={ITEM_TYPES} labelFor={(t) => ITEM_TYPE_LABEL[t]} compact /></Field>
      <Field label="Why, in one line"><Input value={why} maxLength={200} onChange={(e) => setWhy(e.target.value)} /></Field>
      <div className="flex flex-wrap gap-3">
        <div className="w-[11rem]"><Field label="Cost" quiet hint="Optional"><Input inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} /></Field></div>
        <div className="min-w-[16rem] flex-1"><Field label="I will not…" quiet hint="Optional: the rule that keeps this honest"><Input value={willNot} onChange={(e) => setWillNot(e.target.value)} /></Field></div>
      </div>
      <div className="space-y-2">
        <div className="flex items-baseline justify-between">
          <span className="text-[12.5px] font-medium">Unlocks when all of these are true</span>
          <Button onClick={() => setConds((cs) => [...cs, { kind: 'payout_streak', ref: null, value: '1', value_ref: null }])} data-add-condition>Add condition</Button>
        </div>
        {conds.map((c, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2 rounded-[calc(14px*var(--rk))] border p-2.5" style={{ borderColor: 'var(--border)' }}>
            <div className="w-[15rem]"><Select<ConditionKind> value={c.kind} onChange={(k) => set(i, { kind: k, ref: null, value_ref: null })} options={CONDITION_KINDS} labelFor={(k) => CONDITION_LABEL[k]} compact /></div>
            {NEEDS_REF[c.kind] && <div className="w-[14rem]"><Select<string> value={c.ref} onChange={(r) => set(i, { ref: r })} options={refOptions(c.kind)} labelFor={(id) => refLabel(c.kind, id)} placeholder="Which…" compact /></div>}
            {NEEDS_VALUE.includes(c.kind) && (
              <>
                {valueRefs(c.kind).length > 0 && <div className="w-[13rem]"><Select<string> value={c.value_ref ?? 'number'} onChange={(v) => set(i, { value_ref: v === 'number' ? null : v as ValueRef })}
                  options={['number', ...valueRefs(c.kind)]} labelFor={(v) => (v === 'number' ? 'A number' : REF_LABEL[v as ValueRef])} compact /></div>}
                {!c.value_ref && <div className="w-[7rem]"><Input inputMode="decimal" value={c.value} onChange={(e) => set(i, { value: e.target.value })} placeholder={c.kind === 'payout_streak' ? 'months' : c.kind === 'funded_active' ? 'accounts' : '$'} /></div>}
              </>
            )}
            <button type="button" className="ml-auto text-[11.5px]" style={faint} onClick={() => setConds((cs) => cs.filter((_, j) => j !== i))}>Remove</button>
          </div>
        ))}
        {!conds.length && <p className="text-[12px]" style={faint}>None yet. An item with no conditions never unlocks by itself.</p>}
      </div>
      <div className="flex justify-end gap-2">
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" onClick={save} disabled={!title.trim()} data-item-save>Save</Button>
      </div>
    </div>
  );
}

function PlanSheet({ open, s, run, onClose }: { open: boolean; s: HorizonsSummary; run: Run; onClose: () => void }) {
  return (
    <Overlay open={open} onClose={onClose} className={SHEET}>
      {open && <PlanForm s={s} run={run} onClose={onClose} />}
    </Overlay>
  );
}

function PlanForm({ s, run, onClose }: { s: HorizonsSummary; run: Run; onClose: () => void }) {
  const confirm = useConfirm();
  const [a, setA] = useState(() => Object.fromEntries(s.funds.map((f) => [f.id, String(s.plan.phase_a[f.id] ?? 0)])));
  const [b, setB] = useState(() => Object.fromEntries(s.funds.map((f) => [f.id, String(s.plan.phase_b[f.id] ?? 0)])));
  const total = (x: Record<string, string>) => Object.values(x).reduce((t, v) => t + (Number(v) || 0), 0);
  const ok = Math.abs(total(a) - 100) < 0.01 && Math.abs(total(b) - 100) < 0.01;
  const save = async () => {
    if (!(await confirm({ title: 'Change your plan?', body: 'It applies to payouts from now on. Every payout already split keeps the split it had.', action: 'Change plan' }))) return;
    const num = (x: Record<string, string>) => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, Number(v) || 0]));
    if (await run({ action: 'plan', phase_a: num(a), phase_b: num(b) })) onClose();
  };
  return (
    <div className="space-y-4" data-plan-form>
      <div>
        <h2 className="text-[17px] font-semibold">Payout plan</h2>
        <p className="mt-1 text-[12px]" style={dim}>Phase A until the Buffer holds 6 months of living costs ({s.bufferTarget != null ? usd(s.bufferTarget) : 'set your living costs'}), then phase B, by itself. A payout that fills the Buffer is split at the line.</p>
      </div>
      <table className="w-full text-[12.5px]">
        <thead><tr style={faint}><th className="pb-2 text-left font-medium">Fund</th><th className="pb-2 text-right font-medium">Phase A %</th><th className="pb-2 text-right font-medium">Phase B %</th></tr></thead>
        <tbody>
          {s.funds.map((f) => (
            <tr key={f.id}>
              <td className="py-1">{f.name}</td>
              <td className="py-1"><div className="ml-auto w-[6rem]"><Input inputMode="decimal" value={a[f.id]} onChange={(e) => setA({ ...a, [f.id]: e.target.value })} data-plan-a={f.id} /></div></td>
              <td className="py-1"><div className="ml-auto w-[6rem]"><Input inputMode="decimal" value={b[f.id]} onChange={(e) => setB({ ...b, [f.id]: e.target.value })} data-plan-b={f.id} /></div></td>
            </tr>
          ))}
          <tr className="tabular-nums" style={faint}>
            <td className="pt-2">Total</td>
            <td className="pt-2 text-right" style={Math.abs(total(a) - 100) < 0.01 ? undefined : { color: 'var(--text)' }}>{total(a)}%</td>
            <td className="pt-2 text-right" style={Math.abs(total(b) - 100) < 0.01 ? undefined : { color: 'var(--text)' }}>{total(b)}%</td>
          </tr>
        </tbody>
      </table>
      {!ok && <p className="text-[12px]" style={dim}>Each phase has to add up to 100%.</p>}
      <div className="flex justify-end gap-2">
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" onClick={save} disabled={!ok} data-plan-save>Save plan</Button>
      </div>
    </div>
  );
}

function PayoutSheet({ open, s, onClose, onSaved }: { open: boolean; s: HorizonsSummary; onClose: () => void; onSaved: () => Promise<void> }) {
  return (
    <Overlay open={open} onClose={onClose} className={SHEET}>
      {open && <PayoutForm s={s} onClose={onClose} onSaved={onSaved} />}
    </Overlay>
  );
}

function PayoutForm({ s, onClose, onSaved }: { s: HorizonsSummary; onClose: () => void; onSaved: () => Promise<void> }) {
  const [account, setAccount] = useState<string | null>(s.accounts.find((a) => a.funded)?.id ?? s.accounts[0]?.id ?? null);
  const [date, setDate] = useState(localDay());
  const [amount, setAmount] = useState('');
  const [received, setReceived] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const acc = s.accounts.find((a) => a.id === account);
  const save = async () => {
    if (!account) return;
    const r = await fetch(`/api/prop/${encodeURIComponent(account)}/payouts`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ date, amount: Number(amount), received: received.trim() === '' ? null : Number(received), status: 'paid', note }) });
    const j = await r.json() as { error?: string; payout?: { id: string; date: string } };
    if (!r.ok) { setError(j.error ?? 'Could not log it.'); return; }
    await onSaved(); onClose();
    if (j.payout) void celebratePayout(j.payout.id, j.payout.date);
  };
  if (!s.accounts.length) return (
    <div className="space-y-3"><h2 className="text-[17px] font-semibold">Log a payout</h2>
      <p className="text-[12.5px]" style={dim}>Payouts are logged on a Prop account, and there is none yet.</p>
      <div className="flex justify-end gap-2"><Button onClick={onClose}>Close</Button><Button variant="primary" onClick={() => navigate('/prop')}>Prop accounts</Button></div></div>
  );
  return (
    <div className="space-y-4" data-payout-form>
      <div>
        <h2 className="text-[17px] font-semibold">Log a payout</h2>
        <p className="mt-1 text-[12px]" style={dim}>Saved on the account in Prop, as paid. Here it is split into your funds by the plan.</p>
      </div>
      <Field label="Account"><Select<string> value={account} onChange={setAccount} options={s.accounts.map((a) => a.id)} labelFor={(id) => s.accounts.find((a) => a.id === id)?.name ?? id} /></Field>
      <div className="flex flex-wrap gap-3">
        <div className="w-[10rem]"><Field label="Day"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field></div>
        <div className="w-[10rem]"><Field label="Payout amount"><Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} data-payout-amount /></Field></div>
        <div className="w-[12rem]"><Field label="Received" quiet hint="What reached you. Empty: the amount × the account's split.">
          <Input inputMode="decimal" value={received} onChange={(e) => setReceived(e.target.value)}
            placeholder={acc?.split && Number(amount) > 0 ? String(Math.round(Number(amount) * acc.split * 100) / 100) : ''} /></Field></div>
      </div>
      <Field label="Note" quiet hint="Written now, shown in Trophies"><Input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      {error && <p className="text-[12px]" style={dim}>{error}</p>}
      <div className="flex justify-end gap-2">
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" onClick={save} disabled={!account || !(Number(amount) > 0)} data-payout-save>Log payout</Button>
      </div>
    </div>
  );
}

function SpendSheet({ open, s, run, onClose }: { open: boolean; s: HorizonsSummary; run: Run; onClose: () => void }) {
  const [fund, setFund] = useState<string | null>('fun');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(localDay());
  const [note, setNote] = useState('');
  return (
    <Overlay open={open} onClose={onClose} className={SHEET}>
      <div className="space-y-4">
        <h2 className="text-[17px] font-semibold">Spent from a fund</h2>
        <p className="text-[12px]" style={dim}>A note that the money left. Nothing moves anywhere.</p>
        <div className="flex flex-wrap gap-3">
          <div className="w-[12rem]"><Field label="Fund"><Select<string> value={fund} onChange={setFund} options={s.funds.map((f) => f.id)} labelFor={(id) => s.funds.find((f) => f.id === id)?.name ?? id} /></Field></div>
          <div className="w-[9rem]"><Field label="Amount"><Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field></div>
          <div className="w-[10rem]"><Field label="Day"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field></div>
        </div>
        <Field label="On what"><Input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        {s.moves.length > 0 && <ul className="space-y-1 text-[12px]" style={dim}>{s.moves.slice(0, 6).map((m) => (
          <li key={m.id} className="flex justify-between gap-2"><span>{fmtDay(m.date)} · {s.funds.find((f) => f.id === m.fund_id)?.name} {m.note ? `· ${m.note}` : ''}</span>
            <span className="flex gap-2 tabular-nums">{usd(m.amount)}<button type="button" style={faint} onClick={() => run({ action: 'unspend', id: m.id })}>undo</button></span></li>
        ))}</ul>}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Close</Button>
          <Button variant="primary" disabled={!fund || !(Number(amount) > 0)} onClick={() => run({ action: 'spend', fund, amount: Number(amount), date, note }).then((ok) => { if (ok) { setAmount(''); setNote(''); } })}>Save</Button>
        </div>
      </div>
    </Overlay>
  );
}

/* ------------------------------------------------------------------ Trophies */

function TrophiesTab({ s }: { s: HorizonsSummary }) {
  const KIND = { step: 'Step done', item: 'Unlocked', payout: 'Payout' } as const;
  return (
    <section className="space-y-3" data-trophies>
      <Header title="Trophies" sub="Everything done, unlocked and paid — with what you wrote at the time. Read-only." />
      {!s.trophies.length && <Empty>Nothing yet. The first finished step, unlock or payout lands here.</Empty>}
      <ol className="relative space-y-3 border-l pl-5" style={{ borderColor: 'var(--border)' }}>
        {s.trophies.map((t, i) => (
          <li key={i} className="relative" data-trophy={t.kind}>
            <span className="absolute -left-[26px] top-2 h-2.5 w-2.5 rounded-full" style={{ background: t.kind === 'payout' ? 'var(--text-faint)' : 'rgb(var(--accent))' }} />
            <div className={CARD}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-[13.5px] font-medium">{t.title}</span>
                <span className="text-[11px]" style={faint}>{KIND[t.kind]} · {fmtDay(t.at)}</span>
              </div>
              {t.detail && <p className="mt-0.5 text-[11.5px]" style={faint}>{t.detail}</p>}
              {t.quote && <p className="mt-1.5 text-[12.5px] italic" style={dim}>“{t.quote}”</p>}
              {t.proof && <a href={`/api/screenshots/${t.proof}`} target="_blank" rel="noreferrer" className="mt-1 inline-block text-[11.5px] underline" style={dim}>Evidence</a>}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

/* ------------------------------------------------------------------ bits */

function Header({ title, sub, children }: { title: string; sub?: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 className="text-[16px] font-semibold tracking-tight">{title}</h2>
        {sub && <p className="mt-0.5 text-[12px]" style={dim}>{sub}</p>}
      </div>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </div>
  );
}
function Chip({ children, tone }: { children: React.ReactNode; tone?: 'accent' }) {
  return (
    <span className="rounded-full border px-2 py-[1px] text-[10.5px] font-medium uppercase tracking-[0.05em]"
      style={tone === 'accent' ? { borderColor: 'rgb(var(--accent) / 0.5)', color: 'rgb(var(--accent))' } : { borderColor: 'var(--border)', color: 'var(--text-faint)' }}>{children}</span>
  );
}
function Bar({ fraction }: { fraction: number }) {
  const f = Math.max(0, Math.min(1, fraction));
  return (
    <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full" style={{ background: 'var(--glass-fill-strong)' }} data-bar={Math.round(f * 100)}>
      <span className="block h-full rounded-full" style={{ width: `${f * 100}%`, background: 'rgb(var(--accent))', transition: 'width 600ms var(--ease-out-soft)' }} />
    </span>
  );
}
function Empty({ children }: { children: React.ReactNode }) {
  return <p className="rounded-[calc(16px*var(--rk))] border border-dashed px-4 py-4 text-[12.5px]" style={{ borderColor: 'var(--border)', ...faint }}>{children}</p>;
}
