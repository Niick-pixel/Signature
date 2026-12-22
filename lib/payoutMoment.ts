import type { PropAccount, PropPayout } from './prop';

/*
  The figures behind the payout animation (components/prop/PayoutMoment): what reached you, which payout it is,
  and where every payout together stands against what the accounts cost. The same sums as the hub's ledger
  (lib/prop propLedger): only payouts marked paid, what was received where that is written down.
*/

export interface PayoutMoment {
  /** What reached you. */
  received: number;
  /** What left the account, when it is not the same. */
  gross: number | null;
  account: string;
  date: string;
  /** 1 for the first payout ever marked paid, by its date. */
  nth: number;
  total: number;
  /** Every payout less every account's cost; null while no cost is written down. */
  net: number | null;
  /** From Settings: an example, not one of yours. */
  sample?: boolean;
}

type Acc = Pick<PropAccount, 'id' | 'firm' | 'plan' | 'label' | 'payout_split'>;
const round = (v: number) => Math.round(v * 100) / 100;

export function payoutMoment(id: string, accounts: readonly Acc[], payouts: readonly PropPayout[], costs: ReadonlyArray<{ cost: number }>): PayoutMoment | null {
  const splits = new Map(accounts.map((a) => [a.id, a.payout_split ?? 1]));
  const got = (p: PropPayout) => p.received ?? p.amount * (splits.get(p.account_id) ?? 1);
  const paid = payouts.filter((p) => p.status === 'paid').sort((a, b) => a.date.localeCompare(b.date) || a.created_at.localeCompare(b.created_at));
  const i = paid.findIndex((p) => p.id === id);
  if (i < 0) return null;
  const p = paid[i]; const a = accounts.find((x) => x.id === p.account_id);
  const total = round(paid.reduce((s, x) => s + got(x), 0));
  const spent = costs.reduce((s, c) => s + c.cost, 0);
  const received = round(got(p));
  return {
    received, gross: Math.abs(p.amount - received) >= 0.01 ? round(p.amount) : null,
    account: a ? a.label.trim() || `${a.firm} ${a.plan}`.trim() : 'Prop account',
    date: p.date, nth: i + 1, total, net: spent > 0 ? round(total - spent) : null,
  };
}

export const ordinal = (n: number) => { const t = n % 100; return `${n}${t >= 11 && t <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`; };

/** Paid within the last two weeks: old payouts typed in to catch up do not each set it off. */
export function isRecentPayout(date: string, today: string, days = 14): boolean {
  const gap = (Date.parse(`${today}T12:00:00Z`) - Date.parse(`${date}T12:00:00Z`)) / 86_400_000;
  return gap <= days;
}
