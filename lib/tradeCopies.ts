import { accountLabel, isReal, isTaken, type Account } from './domain';
import type { Trade } from './types';

/*
  One trade on several accounts (063). A trade has its own account, as always; `copies` are the other accounts it was
  taken on. Three ways to read one, and each reader picks the one it means:

    pnlOf(t)          one account's money: the trade's own. Risk, sizing and every rule read this.
    pnlAll(t)         the money of every account it was on, added up. Totals read this.
    onAccounts(ts, …) the trades as chosen accounts saw them: each once, holding those accounts' money only.

  R, the grade and the win or loss belong to the trade, so it counts once whatever it was copied to. Only real
  accounts are copied: a replay or a missed setup never adds to real money.
*/

export interface TradeCopy {
  account: Account;
  account_label: string;
  /** Its size there; null: the same size. */
  contracts: number | null;
  /** What it made there; null: the trade's own P&L, scaled by the size. */
  pnl_dollars: number | null;
}

const round = (v: number) => Math.round(v * 100) / 100;
type Money = Pick<Trade, 'pnl_dollars' | 'risk_dollars' | 'r_multiple' | 'contracts'> & { copies?: readonly TradeCopy[] };

/**
 * What one trade did to its own account, in money.
 *
 * A recorded figure always wins. Falling back to risk x R is an estimate
 * multiplied by an estimate, and it is not bounded by the risk — losing 2R on
 * $2.50 really is a $5 loss, which reads like the app inflating the number
 * when it is actually saying "you lost twice what you meant to". True, useful,
 * and still not a substitute for the number on the statement.
 */
export function pnlOf(t: Pick<Trade, 'pnl_dollars' | 'risk_dollars' | 'r_multiple'>): number | null {
  if (t.pnl_dollars != null) return t.pnl_dollars;
  if (t.risk_dollars == null || t.r_multiple == null) return null;
  return t.risk_dollars * t.r_multiple;
}

/** The copy's size against the trade's; null when a size of its own has nothing to be measured against. */
const ratio = (t: Pick<Trade, 'contracts'>, c: TradeCopy) => (c.contracts == null ? 1 : t.contracts ? c.contracts / t.contracts : null);
const scaled = (v: number | null, k: number | null) => (v == null || k == null ? null : round(v * k));

/** A copy's money: what was written, or the trade's own scaled by the size. */
export const copyMoney = (t: Money, c: TradeCopy): number | null => c.pnl_dollars ?? scaled(pnlOf(t), ratio(t, c));

const add = (xs: Array<number | null>) => { const v = xs.filter((x): x is number => x != null); return v.length ? v.reduce((a, b) => a + b, 0) : null; };
/** Every account's money together. Without copies, exactly pnlOf. */
export const pnlAll = (t: Money): number | null => (t.copies?.length ? add([pnlOf(t), ...t.copies.map((c) => copyMoney(t, c))]) : pnlOf(t));
/** The same from written P&L only, never worked out from risk and R (the calendar, balances). */
export const recordedAll = (t: Money): number | null => (t.copies?.length
  ? add([t.pnl_dollars, ...t.copies.map((c) => c.pnl_dollars ?? scaled(t.pnl_dollars, ratio(t, c)))]) : t.pnl_dollars);

/** The trade once per account it was on, each with that account's size and money. */
export function legsOf(t: Trade): Trade[] {
  if (!t.copies?.length) return [t];
  const { copies, ...own } = t;
  return [own as Trade, ...copies.map((c) => {
    const k = ratio(t, c);
    return { ...own, account: c.account, account_label: c.account_label || null, contracts: c.contracts ?? t.contracts,
      pnl_dollars: c.pnl_dollars ?? scaled(t.pnl_dollars, k), risk_dollars: scaled(t.risk_dollars, k), risk_percent: null, fees_dollars: null } as Trade;
  })];
}

/** The trades that were on the accounts `keep` picks: each once, on the first of them, with the money of those alone. */
export function onAccounts(trades: readonly Trade[], keep: (leg: Trade) => boolean): Trade[] {
  const out: Trade[] = [];
  for (const t of trades) {
    if (!t.copies?.length) { if (keep(t)) out.push(t); continue; }
    const legs = legsOf(t); const mine = legs.filter(keep);
    if (mine.length === legs.length) out.push(t);
    else if (mine.length) {
      const [first, ...rest] = mine;
      out.push(rest.length ? { ...first, copies: rest.map((l) => ({ account: l.account, account_label: l.account_label ?? '', contracts: l.contracts, pnl_dollars: pnlOf(l) })) } : first);
    }
  }
  return out;
}
export const wasOn = (t: Trade, account: string) => t.account === account || Boolean(t.copies?.some((c) => c.account === account));

const norm = (v: string | null | undefined) => (v ?? '').trim().toLowerCase();
export const accountId = (a: { account: string; account_label?: string | null }) => `${a.account}|${norm(a.account_label)}`;
export const accountName = (a: { account: string; account_label?: string | null }) => `${accountLabel(a.account)}${a.account_label?.trim() ? ` · ${a.account_label.trim()}` : ''}`;
/** "Funded · Apex-1", or "Funded · Apex-1 + 2 more". */
export const accountsText = (t: Pick<Trade, 'account' | 'account_label' | 'copies'>) => `${accountName(t)}${t.copies?.length ? ` + ${t.copies.length} more` : ''}`;

/** The copies that stand beside the trade's own account: real, each once, and none when the trade is not on a real one. */
export function standingCopies(own: { account: string; account_label?: string | null }, copies: readonly TradeCopy[]): TradeCopy[] {
  if (!isReal(own.account)) return [];
  const seen = new Set([accountId(own)]);
  return copies.filter((c) => { const id = accountId(c); if (!isReal(c.account) || seen.has(id)) return false; seen.add(id); return true; });
}

export interface AccountOption { account: Account; account_label: string; name: string }
/** The accounts a trade can also be put on: active prop accounts, and any traded in the last `days` days. */
export function accountOptions(trades: readonly Trade[], props: ReadonlyArray<{ firm: string; plan: string; label: string; journal_account: Account; status: string }>, today: string, days = 60): AccountOption[] {
  const from = new Date(Date.parse(`${today}T12:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);
  const out = new Map<string, AccountOption>();
  const put = (account: Account, label: string, name?: string) => {
    const o = { account, account_label: label.trim(), name: name ?? accountName({ account, account_label: label }) };
    if (isReal(account) && !out.has(accountId(o))) out.set(accountId(o), o);
  };
  for (const p of props) if (p.status === 'active') put(p.journal_account, p.label, p.label.trim() || `${p.firm} ${p.plan}`.trim());
  for (const t of trades) {
    if (t.deleted_at || t.undated || t.status === 'Planned' || !isTaken(t.outcome) || t.date.slice(0, 10) < from) continue;
    for (const l of legsOf(t)) put(l.account, l.account_label ?? '');
  }
  // "Funded" beside "Funded · Apex-1" is a trade nobody labelled, not a third account (an unlabelled prop account is one).
  const bare = new Set(props.filter((p) => p.status === 'active' && !p.label.trim()).map((p) => p.journal_account));
  const all = [...out.values()];
  return all.filter((o) => o.account_label || bare.has(o.account) || !all.some((x) => x.account === o.account && x.account_label));
}

type Own = { account: string; account_label?: string | null };
/** The trade is on "Funded" while the Funded accounts have names: which of them is still to be said. */
export const unnamed = (own: Own, options: readonly AccountOption[]) => !norm(own.account_label)
  && options.some((o) => o.account === own.account && o.account_label) && !options.some((o) => o.account === own.account && !o.account_label);

/** The accounts to offer beside this one; none when it is the only account there is. */
export function offered(own: Own, options: readonly AccountOption[]): AccountOption[] {
  if (!isReal(own.account)) return [];
  const others = options.filter((o) => accountId(o) !== accountId(own));
  return others.length > (unnamed(own, options) ? 1 : 0) ? others : [];
}

/** Where a trade ends up: on "Funded", picking Apex-1 and Apex-2 puts it on Apex-1 with a copy on Apex-2, not on three. */
export function placeTrade(own: Own, picked: readonly TradeCopy[], options: readonly AccountOption[]): { account_label: string | null; copies: TradeCopy[] } {
  const first = unnamed(own, options) ? picked.find((c) => c.account === own.account && norm(c.account_label)) : undefined;
  const label = first ? first.account_label.trim() : own.account_label ?? null;
  return { account_label: label, copies: standingCopies({ account: own.account, account_label: label }, picked.filter((c) => c !== first)) };
}
