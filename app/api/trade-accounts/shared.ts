import { ACCOUNT_VALUES, isReal, signForOutcome, type Account, type Outcome } from '@/lib/domain';
import { listPropAccounts } from '@/db/prop';
import { listTrades } from '@/db/trades';
import { localDay } from '@/lib/day';
import { accountOptions, type TradeCopy } from '@/lib/tradeCopies';

export const optionsNow = (today = localDay()) => accountOptions(listTrades(), listPropAccounts(), today);

/** The other accounts as they were sent: real accounts only, a size above nothing, and P&L on the outcome's side. */
export function readCopies(v: unknown, outcome: Outcome | null): TradeCopy[] {
  const num = (x: unknown) => (x === '' || x == null || !Number.isFinite(Number(x)) ? null : Number(x));
  return (Array.isArray(v) ? v : []).slice(0, 30).flatMap((x: Record<string, unknown> | null) => {
    const account = x?.account;
    if (!x || typeof account !== 'string' || !(ACCOUNT_VALUES as readonly string[]).includes(account) || !isReal(account)) return [];
    const contracts = num(x.contracts); const pnl = num(x.pnl_dollars);
    return [{ account: account as Account, account_label: typeof x.account_label === 'string' ? x.account_label.trim().slice(0, 80) : '',
      contracts: contracts != null && contracts > 0 ? contracts : null, pnl_dollars: outcome ? signForOutcome(pnl, outcome) : pnl }];
  });
}
