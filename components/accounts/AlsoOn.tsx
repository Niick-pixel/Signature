'use client';

import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { localDay } from '@/lib/day';
import { isReal } from '@/lib/domain';
import { press, spring } from '@/lib/motion';
import { accountId, offered, unnamed, type AccountOption } from '@/lib/tradeCopies';

/** The accounts a trade can also be put on; empty with one account, so nothing about it shows. */
export function useAccountOptions(): AccountOption[] {
  const [options, setOptions] = useState<AccountOption[]>([]);
  useEffect(() => {
    let gone = false;
    fetch(`/api/trade-accounts?today=${localDay()}`).then((r) => (r.ok ? r.json() : null)).then((j) => { if (!gone) setOptions(j?.options ?? []); }).catch(() => {});
    return () => { gone = true; };
  }, []);
  return options;
}

/** What New trade sends: the picked accounts, less the trade's own. */
export const alsoOnPayload = (picked: readonly AccountOption[], own: { account: string; account_label?: string | null }) =>
  JSON.stringify(isReal(own.account) ? picked.filter((o) => accountId(o) !== accountId(own)).map(({ account, account_label }) => ({ account, account_label })) : []);

/**
 * "Also on": the other accounts the same trade was taken on, beside the account it is logged on. Nothing is picked
 * for you, and with no other account (or on a backtest or a missed setup) it is not there at all.
 */
export function AlsoOn({ own, picked, onChange }: { own: { account: string; account_label?: string | null }; picked: readonly AccountOption[]; onChange: (next: AccountOption[]) => void }) {
  const options = useAccountOptions();
  const others = offered(own, options);
  if (!others.length) return null;
  const on = new Set(picked.map(accountId));
  return (
    <div role="group" aria-label="Also taken on" data-also-on title="The same trade on more than one account: it counts once, and each account gets its own money."
      className="glass flex flex-wrap items-center gap-0.5 rounded-[18px] p-0.5 text-[11.5px]">
      <span className="pl-2.5 pr-1" style={{ color: 'var(--text-faint)' }}>{unnamed(own, options) ? 'Taken on' : 'Also on'}</span>
      {others.map((o) => {
        const id = accountId(o); const active = on.has(id);
        return (
          <motion.button key={id} type="button" aria-pressed={active} data-also={id} whileTap={press} transition={spring}
            onClick={() => onChange(active ? picked.filter((x) => accountId(x) !== id) : [...picked, o])}
            className="whitespace-nowrap rounded-full px-2.5 py-1 font-medium"
            style={active ? { background: 'rgb(var(--accent) / 0.14)', color: 'rgb(var(--accent))', boxShadow: 'inset 0 0 0 1px rgb(var(--accent) / 0.35)' } : { color: 'var(--text-dim)' }}>
            {o.name}
          </motion.button>
        );
      })}
    </div>
  );
}
