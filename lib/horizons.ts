/**
 * The Path's horizons (docs/path-horizons.md): Next paths, Someday items earned rather than bought, and the
 * payout plan that splits each payout into funds. Pure: everything here is given the rows and the date and
 * returns numbers, so it is tested without a database.
 *
 * Signature never moves money. A fund is a virtual earmark: the app only remembers which part of each
 * payout the trader meant for what. Only money withdrawn counts — a payout marked paid, at what reached the
 * trader (`received`, after the firm's share). An account's balance never does.
 */

/** The Path's tabs: Now is today's page as it always was. */
export const HORIZONS = ['now', 'next', 'someday', 'trophies'] as const;
export type Horizon = (typeof HORIZONS)[number];

export const ITEM_TYPES = ['trading', 'gear', 'money', 'skill', 'life', 'family'] as const;
export type ItemType = (typeof ITEM_TYPES)[number];
export const ITEM_TYPE_LABEL: Record<ItemType, string> = { trading: 'Trading', gear: 'Gear', money: 'Money', skill: 'Skill', life: 'Life', family: 'Family' };

export const CONDITION_KINDS = ['step_done', 'fund_at_least', 'payout_streak', 'payout_avg', 'funded_active', 'item_unlocked', 'manual'] as const;
export type ConditionKind = (typeof CONDITION_KINDS)[number];
export const CONDITION_LABEL: Record<ConditionKind, string> = {
  step_done: 'Path step done',
  fund_at_least: 'Fund balance',
  payout_streak: 'Months in a row with a payout',
  payout_avg: '6-month average payout',
  funded_active: 'Funded accounts at once',
  item_unlocked: 'Another item unlocked',
  manual: 'Confirmed by hand',
};
export type ValueRef = 'cost' | 'target' | 'living' | 'twice_living_and_parents';

export interface Fund { id: string; name: string; note: string; position: number; target: number | null; target_ref: 'six_months_living' | null }
export type Split = Record<string, number>;
export interface PayoutPlan { id: string; phase_a: Split; phase_b: Split; created_at: string }
export interface FundMove { id: string; fund_id: string; date: string; amount: number; kind: 'split' | 'spent' | 'adjust'; payout_id: string | null; phase: 'A' | 'B' | null; plan_id: string | null; note: string | null; created_at: string }
/** A payout that reached the trader: date and the money received. */
export interface Withdrawal { id: string; date: string; amount: number; account_id: string }

export interface SomedayItem {
  id: string; title: string; type: ItemType; why: string; cost: number | null; will_not: string | null; parent_id: string | null;
  status: 'locked' | 'unlocked' | 'dropped'; unlocked_at: string | null; unlocked_by: string | null; promoted_path_id: string | null;
  position: number; touched_at: string; created_at: string;
}
export interface Condition {
  id: string; item_id: string; position: number; kind: ConditionKind; ref: string | null; value: number | null; value_ref: ValueRef | null;
  manual_done: number; manual_note: string | null; manual_proof: string | null; manual_at: string | null;
}
export interface HorizonSettings { living: number; parents: number | null }

export const BUFFER = 'buffer';
export const STALE_DAYS = 90;
/** Projections need this many payouts before they say anything. */
export const PROJECTION_MIN_PAYOUTS = 3;

const cents = (v: number) => Math.round(v * 100) / 100;
export const monthOf = (day: string) => day.slice(0, 7);
/** The month before 'YYYY-MM'. */
export function prevMonth(m: string): string {
  const [y, mo] = m.split('-').map(Number);
  return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, '0')}`;
}

/** A fund's target in dollars, or null when it has none (or needs a number it does not have). */
export function fundTarget(f: Pick<Fund, 'target' | 'target_ref'>, s: HorizonSettings): number | null {
  if (f.target_ref === 'six_months_living') return s.living > 0 ? cents(6 * s.living) : null;
  return f.target;
}

/** Every fund's balance: what was split into it, less what was spent from it. */
export function balances(moves: readonly Pick<FundMove, 'fund_id' | 'amount'>[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const m of moves) out[m.fund_id] = cents((out[m.fund_id] ?? 0) + m.amount);
  return out;
}

/** A plan's percentages add up to 100 (each 0..100). */
export function planValid(split: Split): boolean {
  const vals = Object.values(split);
  return vals.every((v) => Number.isFinite(v) && v >= 0 && v <= 100) && Math.abs(vals.reduce((a, b) => a + b, 0) - 100) < 0.001;
}

/** Shares of an amount by percent, in cents, adding up exactly (the odd cent goes to the biggest share). */
function share(amount: number, split: Split): Record<string, number> {
  const total = Object.values(split).reduce((a, b) => a + b, 0);
  const out: Record<string, number> = {};
  if (amount <= 0 || total <= 0) return out;
  let given = 0, big = '', bigPct = -1;
  for (const [id, pct] of Object.entries(split)) {
    if (pct <= 0) continue;
    out[id] = Math.floor((amount * pct / total) * 100) / 100;
    given += out[id];
    if (pct > bigPct) { bigPct = pct; big = id; }
  }
  if (big) out[big] = cents(out[big] + (amount - given));
  return out;
}

export interface SplitLine { fund_id: string; amount: number; phase: 'A' | 'B' }

/**
 * How one payout splits. Phase A until the Buffer reaches its target, phase B after. A payout that fills the
 * Buffer is cut where it does: the part that fills it goes by phase A, the rest by phase B.
 */
export function splitPayout(amount: number, plan: Pick<PayoutPlan, 'phase_a' | 'phase_b'>, bufferBalance: number, bufferTarget: number | null): SplitLine[] {
  const amt = cents(amount);
  if (amt <= 0) return [];
  let underA = amt;
  if (bufferTarget != null) {
    const need = Math.max(0, bufferTarget - bufferBalance);
    const pa = plan.phase_a[BUFFER] ?? 0;
    const total = Object.values(plan.phase_a).reduce((a, b) => a + b, 0) || 100;
    underA = need <= 0 ? 0 : pa > 0 ? Math.min(amt, cents(need / (pa / total))) : amt;
  }
  const lines: SplitLine[] = [];
  const add = (part: Record<string, number>, phase: 'A' | 'B') => {
    for (const [fund_id, v] of Object.entries(part)) if (v > 0) {
      const same = lines.find((l) => l.fund_id === fund_id && l.phase === phase);
      if (same) same.amount = cents(same.amount + v); else lines.push({ fund_id, amount: v, phase });
    }
  };
  add(share(underA, plan.phase_a), 'A');
  add(share(cents(amt - underA), plan.phase_b), 'B');
  return lines;
}

/** Whether the plan is in phase B: the Buffer has reached its target. */
export const inPhaseB = (bufferBalance: number, bufferTarget: number | null) => bufferTarget != null && bufferBalance >= bufferTarget;

/**
 * Splits every withdrawal that has none yet, oldest first, each with the plan current when it is split and the
 * Buffer as earlier splits left it. Splits already made are never touched.
 */
export function pendingSplits(withdrawals: readonly Withdrawal[], moves: readonly FundMove[], plan: PayoutPlan, bufferTarget: number | null): { payout: Withdrawal; lines: SplitLine[] }[] {
  const done = new Set(moves.filter((m) => m.kind === 'split' && m.payout_id).map((m) => m.payout_id));
  let buffer = balances(moves)[BUFFER] ?? 0;
  const out: { payout: Withdrawal; lines: SplitLine[] }[] = [];
  for (const w of [...withdrawals].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))) {
    if (done.has(w.id)) continue;
    const lines = splitPayout(w.amount, plan, buffer, bufferTarget);
    buffer = cents(buffer + lines.filter((l) => l.fund_id === BUFFER).reduce((s, l) => s + l.amount, 0));
    out.push({ payout: w, lines });
  }
  return out;
}

/** Money withdrawn per calendar month. */
export function byMonth(ws: readonly Pick<Withdrawal, 'date' | 'amount'>[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const w of ws) m.set(monthOf(w.date), cents((m.get(monthOf(w.date)) ?? 0) + w.amount));
  return m;
}

/**
 * The last month that counts: this month once it has a payout, else last month. A month still running never
 * counts against you — it only counts once it has one, or once it is over.
 */
export function lastCountedMonth(ws: readonly Pick<Withdrawal, 'date'>[], today: string): string {
  const now = monthOf(today);
  return ws.some((w) => monthOf(w.date) === now) ? now : prevMonth(now);
}

/** Consecutive calendar months with at least one payout, up to the last month that counts. */
export function payoutStreak(ws: readonly Pick<Withdrawal, 'date' | 'amount'>[], today: string): number {
  const months = byMonth(ws);
  let m = lastCountedMonth(ws, today), n = 0;
  while ((months.get(m) ?? 0) > 0) { n++; m = prevMonth(m); }
  return n;
}

/**
 * The 6-month average payout: the money withdrawn over the last six calendar months that count, divided by
 * six — a month with no payout counts as $0, so one big month cannot carry it. Null before the first payout.
 */
export function sixMonthAverage(ws: readonly Pick<Withdrawal, 'date' | 'amount'>[], today: string): number | null {
  if (!ws.length) return null;
  const months = byMonth(ws);
  let m = lastCountedMonth(ws, today), sum = 0;
  for (let i = 0; i < 6; i++) { sum += months.get(m) ?? 0; m = prevMonth(m); }
  return cents(sum / 6);
}

export interface Context {
  today: string;
  settings: HorizonSettings;
  withdrawals: readonly Withdrawal[];
  balances: Record<string, number>;
  funds: readonly Fund[];
  /** Funded prop accounts active right now (read from Prop). */
  fundedActive: number;
  steps: ReadonlyMap<string, { title: string; done: boolean }>;
  items: ReadonlyMap<string, Pick<SomedayItem, 'title' | 'status' | 'cost'>>;
  plan: Pick<PayoutPlan, 'phase_a' | 'phase_b'>;
}

export interface ConditionView {
  id: string; kind: ConditionKind; label: string;
  met: boolean;
  /** What it stands at, and what it needs; null when there is nothing yet to show. */
  current: number | null; target: number | null;
  /** 0..1 for the bar, or null when there is no data yet (never shown as 0%). */
  fraction: number | null;
  /** In words: "$1,240 of $5,400", "No payout yet", "Needs a number: …". */
  text: string;
  unit: 'usd' | 'months' | 'accounts' | 'none';
  /** At the 6-month average, about this many months to go (fund conditions, 3+ payouts). */
  monthsToGo: number | null;
  missing: 'no_payout' | 'needs_number' | null;
}

const usd = (v: number) => `$${Math.round(v).toLocaleString('en-US')}`;

/** A value that is a number or a reference to one (the item's cost, the fund's target, living costs…). */
function resolve(c: Condition, ctx: Context, itemCost: number | null, fundT: number | null): { v: number | null; needs: string | null } {
  if (c.value_ref === 'cost') return itemCost != null && itemCost > 0 ? { v: itemCost, needs: null } : { v: null, needs: 'the cost (down payment)' };
  if (c.value_ref === 'target') return fundT != null ? { v: fundT, needs: null } : { v: null, needs: 'the fund\'s target' };
  if (c.value_ref === 'living') return ctx.settings.living > 0 ? { v: ctx.settings.living, needs: null } : { v: null, needs: 'your monthly living costs' };
  if (c.value_ref === 'twice_living_and_parents') {
    if (ctx.settings.parents == null) return { v: null, needs: 'their monthly expenses' };
    return { v: cents(2 * (ctx.settings.living + ctx.settings.parents)), needs: null };
  }
  return c.value != null ? { v: c.value, needs: null } : { v: null, needs: 'a value' };
}

/** The share of each payout a fund gets now (percent), by the phase the Buffer is in. */
export function shareNow(fundId: string, ctx: Pick<Context, 'plan' | 'balances' | 'funds' | 'settings'>): number {
  const buffer = ctx.funds.find((f) => f.id === BUFFER);
  const b = inPhaseB(ctx.balances[BUFFER] ?? 0, buffer ? fundTarget(buffer, ctx.settings) : null);
  return (b ? ctx.plan.phase_b : ctx.plan.phase_a)[fundId] ?? 0;
}

/** Months to fill `left` dollars in a fund, at the 6-month average and the fund's share — only after 3 payouts. */
export function projectMonths(left: number, fundId: string, ctx: Context): number | null {
  if (left <= 0 || ctx.withdrawals.length < PROJECTION_MIN_PAYOUTS) return null;
  const avg = sixMonthAverage(ctx.withdrawals, ctx.today);
  const pct = shareNow(fundId, ctx);
  if (!avg || pct <= 0) return null;
  return Math.ceil(left / (avg * pct / 100));
}

export function evaluateCondition(c: Condition, ctx: Context, itemCost: number | null): ConditionView {
  const base = { id: c.id, kind: c.kind, monthsToGo: null, missing: null } as const;
  const noPayout = !ctx.withdrawals.length;
  const frac = (cur: number, tgt: number) => (tgt <= 0 ? 1 : Math.max(0, Math.min(1, cur / tgt)));
  switch (c.kind) {
    case 'step_done': {
      const s = c.ref ? ctx.steps.get(c.ref) : undefined;
      const met = !!s?.done;
      return { ...base, label: `Path step: ${s?.title ?? 'a step that is gone'}`, met, current: null, target: null, fraction: met ? 1 : 0, text: met ? 'Done' : s ? 'Not done yet' : 'That step no longer exists', unit: 'none' };
    }
    case 'item_unlocked': {
      const it = c.ref ? ctx.items.get(c.ref) : undefined;
      const met = it?.status === 'unlocked';
      return { ...base, label: `First: ${it?.title ?? 'an item that is gone'}`, met, current: null, target: null, fraction: met ? 1 : 0, text: met ? 'Unlocked' : 'Still locked', unit: 'none' };
    }
    case 'manual': {
      const met = !!c.manual_done;
      return { ...base, label: 'Confirmed by hand', met, current: null, target: null, fraction: met ? 1 : 0, text: met ? (c.manual_note || 'Confirmed') : 'Not confirmed yet', unit: 'none' };
    }
    case 'funded_active': {
      const need = c.value ?? 1;
      return { ...base, label: `${need} funded account${need === 1 ? '' : 's'} active at once`, met: ctx.fundedActive >= need, current: ctx.fundedActive, target: need, fraction: frac(ctx.fundedActive, need), text: `${ctx.fundedActive} of ${need} active`, unit: 'accounts' };
    }
    case 'fund_at_least': {
      const fund = ctx.funds.find((f) => f.id === c.ref);
      const name = fund?.name ?? 'a fund that is gone';
      const { v, needs } = resolve(c, ctx, itemCost, fund ? fundTarget(fund, ctx.settings) : null);
      const bal = ctx.balances[c.ref ?? ''] ?? 0;
      const label = c.value_ref === 'target' ? `${name} full` : `${name} fund`;
      if (v == null) return { ...base, label, met: false, current: null, target: null, fraction: null, text: `Needs a number: ${needs}`, unit: 'usd', missing: 'needs_number' };
      if (noPayout && bal <= 0) return { ...base, label, met: false, current: null, target: v, fraction: null, text: `No payout yet · needs ${usd(v)}`, unit: 'usd', missing: 'no_payout' };
      return { ...base, label, met: bal >= v, current: bal, target: v, fraction: frac(bal, v), text: `${usd(bal)} of ${usd(v)}`, unit: 'usd', monthsToGo: c.ref ? projectMonths(v - bal, c.ref, ctx) : null };
    }
    case 'payout_streak': {
      const need = c.value ?? 1;
      const label = need === 1 ? 'A first payout' : `${need} months in a row with a payout`;
      if (noPayout) return { ...base, label, met: false, current: null, target: need, fraction: null, text: 'No payout yet', unit: 'months', missing: 'no_payout' };
      const n = payoutStreak(ctx.withdrawals, ctx.today);
      return { ...base, label, met: n >= need, current: n, target: need, fraction: frac(n, need), text: `${n} of ${need} month${need === 1 ? '' : 's'}`, unit: 'months' };
    }
    case 'payout_avg': {
      const label = c.value_ref === 'twice_living_and_parents' ? '6-month average ≥ 2 × (your living costs + their expenses)'
        : c.value_ref === 'living' ? '6-month average ≥ your living costs' : '6-month average payout';
      const { v, needs } = resolve(c, ctx, itemCost, null);
      if (v == null) return { ...base, label, met: false, current: null, target: null, fraction: null, text: `Needs a number: ${needs}`, unit: 'usd', missing: 'needs_number' };
      const avg = sixMonthAverage(ctx.withdrawals, ctx.today);
      if (avg == null) return { ...base, label, met: false, current: null, target: v, fraction: null, text: `No payout yet · needs ${usd(v)}/month`, unit: 'usd', missing: 'no_payout' };
      return { ...base, label, met: avg >= v, current: avg, target: v, fraction: frac(avg, v), text: `${usd(avg)} of ${usd(v)} a month`, unit: 'usd' };
    }
  }
}

export interface ItemView { conditions: ConditionView[]; allMet: boolean; monthsToGo: number | null }

/** An item's conditions, and whether all of them are true now (an item with none never unlocks by itself). */
export function evaluateItem(item: Pick<SomedayItem, 'cost'>, conds: readonly Condition[], ctx: Context): ItemView {
  const conditions = [...conds].sort((a, b) => a.position - b.position).map((c) => evaluateCondition(c, ctx, item.cost));
  const waits = conditions.filter((c) => !c.met);
  const months = waits.map((c) => c.monthsToGo);
  return {
    conditions,
    allMet: conditions.length > 0 && !waits.length,
    // Only when every condition still open is a fund with a projection: the furthest of them.
    monthsToGo: waits.length && months.every((m) => m != null) ? Math.max(...(months as number[])) : null,
  };
}

/**
 * Unlocks, in order, every locked item whose conditions are all true — one at a time, so an item that needs
 * another unlocked first can follow it in the same pass. Unlocked items stay unlocked.
 */
export function unlocksDue(items: readonly SomedayItem[], conds: readonly Condition[], ctx: Context): string[] {
  const status = new Map([...ctx.items].map(([id, it]) => [id, { ...it }]));
  const out: string[] = [];
  for (let again = true; again;) {
    again = false;
    for (const it of items) {
      if (status.get(it.id)?.status !== 'locked') continue;
      const v = evaluateItem(it, conds.filter((c) => c.item_id === it.id), { ...ctx, items: status });
      if (v.allMet) { status.set(it.id, { ...status.get(it.id)!, status: 'unlocked' }); out.push(it.id); again = true; }
    }
  }
  return out;
}

/** A locked item no one has touched for 90 days. */
export function isStale(item: Pick<SomedayItem, 'status' | 'touched_at'>, today: string): boolean {
  if (item.status !== 'locked') return false;
  const t = Date.parse(`${item.touched_at.slice(0, 10)}T12:00:00Z`), n = Date.parse(`${today}T12:00:00Z`);
  return Number.isFinite(t) && (n - t) / 86_400_000 >= STALE_DAYS;
}

/** The monthly prune is due on the first open of a month it has not been done in. */
export const pruneDue = (lastDone: string | null, today: string) => lastDone !== monthOf(today);

/** A Next path may start when the main path is finished, or when it is tagged Supporting. */
export const canStart = (supporting: boolean, mainDone: boolean) => supporting || mainDone;
