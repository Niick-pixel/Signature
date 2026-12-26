'use client';

import { useState } from 'react';
import { CloseX } from '@/components/review/CloseX';
import { isTaken } from '@/lib/domain';
import { accountId, accountName, copyMoney, offered, pnlAll, pnlOf, unnamed, type TradeCopy } from '@/lib/tradeCopies';
import type { Trade } from '@/lib/types';
import { useAccountOptions } from './AlsoOn';

const usd = (v: number | null) => (v == null ? '—' : `${v < 0 ? '−' : '+'}$${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const num = (v: string) => (v.trim() === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const COLS = 'grid grid-cols-[minmax(0,1fr)_3.25rem_5.5rem_1.5rem] items-center gap-1.5';
// Plain inputs: the shared Input keeps onBlur for its glow, and these save on it.
const FIELD = 'glass w-full rounded-[calc(10px*var(--rk))] bg-transparent px-2 py-1.5 text-right text-[12.5px] tabular-nums outline-none placeholder:text-[color:var(--text-faint)] focus-visible:ring-1 focus-visible:ring-[rgb(var(--accent)/0.5)]';

/**
 * The accounts one trade was on, each with its size and money (on the trade's page). A copy follows the trade: the
 * same size and the same P&L, until a figure of its own is written. Not there with one account.
 */
export function TradeAccounts({ trade, frame }: { trade: Trade; frame: (body: React.ReactNode) => React.ReactNode }) {
  const options = useAccountOptions();
  const [copies, setCopies] = useState<TradeCopy[]>(trade.copies ?? []);
  const [error, setError] = useState<string | null>(null);
  const has = new Set([accountId(trade), ...copies.map(accountId)]);
  const more = offered(trade, options).filter((o) => !has.has(accountId(o)));
  if (!isTaken(trade.outcome) || (!copies.length && !more.length)) return null;

  const save = async (next: TradeCopy[]) => {
    const before = copies;
    setCopies(next); setError(null);
    const r = await fetch('/api/trade-accounts', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: trade.id, accounts: next }) }).catch(() => null);
    const j = r?.ok ? await r.json() as Trade : null;
    if (j) setCopies(j.copies ?? []); else { setCopies(before); setError('Not saved. Try again.'); }
  };
  const patch = (c: TradeCopy, p: Partial<TradeCopy>) => void save(copies.map((x) => (x === c ? { ...x, ...p } : x)));
  const faint = { color: 'var(--text-faint)' };
  return frame(
    <div className="text-[12.5px]" data-trade-accounts={copies.length + 1}>
      {copies.length > 0 && (
        <div className="space-y-1.5">
          <div className={`${COLS} text-[10px] uppercase tracking-[0.08em]`} style={faint}><span>Account</span><span className="pr-2 text-right">Size</span><span className="pr-2 text-right">P&amp;L</span><span /></div>
          <div className={COLS}>
            <span className="truncate font-medium">{accountName(trade)}</span>
            <span className="pr-2 text-right tabular-nums">{trade.contracts ?? '—'}</span>
            <span className="pr-2 text-right tabular-nums" data-money="">{usd(pnlOf(trade))}</span><span />
          </div>
          {copies.map((c) => {
            const id = accountId(c); const follows = copyMoney(trade, { ...c, pnl_dollars: null });
            return (
              <div key={`${id}:${c.contracts}:${c.pnl_dollars}`} className={COLS} data-trade-account={id}>
                <span className="truncate font-medium" title={accountName(c)}>{accountName(c)}</span>
                <input inputMode="decimal" className={FIELD} defaultValue={c.contracts ?? ''} placeholder={trade.contracts == null ? 'same' : String(trade.contracts)} aria-label={`Size on ${accountName(c)}`}
                  onBlur={(e) => { const v = num(e.target.value); if (v !== c.contracts) patch(c, { contracts: v }); }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
                <span data-money=""><input inputMode="decimal" className={FIELD} defaultValue={c.pnl_dollars ?? ''} placeholder={follows == null ? '—' : String(follows)} aria-label={`P&L on ${accountName(c)}`}
                  onBlur={(e) => { const v = num(e.target.value); if (v !== c.pnl_dollars) patch(c, { pnl_dollars: v }); }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} /></span>
                <CloseX onClick={() => void save(copies.filter((x) => x !== c))} label={`Take ${accountName(c)} off this trade`} />
              </div>
            );
          })}
          <div className={`${COLS} border-t pt-2 font-semibold`} style={{ borderColor: 'var(--glass-stroke)' }}>
            <span>All {copies.length + 1} accounts</span><span /><span className="pr-2 text-right tabular-nums" data-money="" data-trade-accounts-total>{usd(pnlAll({ ...trade, copies }))}</span><span />
          </div>
          <p className="text-[11px] leading-snug" style={faint}>Empty means the same as the trade. It is one trade in every count; only the money adds up.</p>
        </div>
      )}
      {more.length > 0 && (
        <div className={`flex flex-wrap items-center gap-1.5 ${copies.length ? 'mt-3' : ''}`}>
          <span className="text-[11.5px]" style={faint}>{copies.length ? 'Add' : unnamed(trade, options) ? 'Taken on' : 'Also taken on'}</span>
          {more.map((o) => (
            <button key={accountId(o)} type="button" data-trade-account-add={accountId(o)} onClick={() => void save([...copies, { account: o.account, account_label: o.account_label, contracts: null, pnl_dollars: null }])}
              className="ui-btn ui-raw" data-variant="ghost" data-size="small" style={{ borderColor: 'var(--glass-stroke)', background: 'var(--glass-fill)', color: 'var(--text-dim)' }}>{o.name}</button>
          ))}
        </div>
      )}
      {error && <p className="mt-2" style={{ color: 'rgb(var(--outcome-loss))' }}>{error}</p>}
    </div>,
  );
}
