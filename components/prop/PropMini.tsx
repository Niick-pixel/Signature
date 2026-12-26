'use client';

import Link from 'next/link';
import { Bar, STATE_COLOR, usd, usePropFetch, type HubRow } from './shared';
import { phaseLabel, phaseTone } from '@/lib/prop';

/**
 * Active prop accounts, one line each: room to the floor, and what is left
 * of today's limit — for the Today panel and the Dashboard.
 */
export function PropMini({ empty, frame = (l) => l, detail = false }: { empty?: React.ReactNode; frame?: (list: React.ReactNode) => React.ReactNode; detail?: boolean }) {
  const { data } = usePropFetch<{ accounts: HubRow[]; ledger?: { spent: number; received: number; net: number } }>('/api/prop');
  const rows = (data?.accounts ?? []).filter((r) => r.account.status === 'active');
  if (!data) return null;
  if (!rows.length) return <>{empty ?? null}</>;
  // The Dashboard's card has the room: each account in full — balance, every rule with its bar — and the money ledger.
  if (detail) return frame(
    <div className="flex h-full flex-col" data-prop-mini={rows.length} data-prop-detail>
      <ul className="space-y-3">
        {rows.map(({ account: a, standing: s }) => (
          <li key={a.id}>
            <Link href={`/prop/${a.id}`} className="block hover:opacity-85">
              {/* Name and tag on one line (the name gives way), the plan under it: nothing runs into anything in a narrow card. */}
              <div className="flex flex-wrap items-baseline justify-between gap-x-2 text-[12px]">
                <span className="whitespace-nowrap font-medium">{a.label || a.firm}</span>
                <span className="shrink-0 rounded-full px-1.5 text-[10px]" style={{ color: phaseTone(a) ?? 'var(--text-faint)', background: 'var(--glass-fill-strong)' }}>{phaseLabel(a)}</span>
              </div>
              <div className="text-[10.5px] leading-snug" style={{ color: 'var(--text-faint)' }}>{a.plan}</div>
              <div className="mt-1 flex flex-wrap items-baseline justify-between gap-x-2">
                <span className="text-[18px] font-semibold tabular-nums" data-money="">{usd(s.balance)}</span>
                <span className="text-[12px] font-medium tabular-nums" style={{ color: s.profit > 0 ? 'rgb(var(--outcome-win))' : s.profit < 0 ? 'rgb(var(--outcome-loss))' : 'var(--text-faint)' }} data-money="">{s.profit > 0 ? '+' : ''}{usd(s.profit)}</span>
              </div>
              <ul className="mt-1.5 space-y-1.5">
                {s.rules.filter((r) => r.key !== 'payout' || a.phase === 'funded').map((r) => (
                  <li key={r.key} data-prop-rule={r.key} title={r.label}>
                    <div className="flex flex-wrap items-baseline justify-between gap-x-2 text-[10.5px]">
                      <span style={{ color: 'var(--text-dim)' }}>{r.key === 'drawdown' ? 'Drawdown' : r.key === 'contracts' ? `Max ${a.max_contracts} contracts` : r.label}</span>
                      <span className="shrink-0 tabular-nums" style={{ color: r.state === 'ok' ? 'var(--text)' : STATE_COLOR[r.state] }} data-money="">{r.key === 'drawdown' ? (s.breachedOn ? 'breached' : `${usd(s.room)} room`) : r.key === 'target' && r.progress != null ? `${Math.round(r.progress * 100)}%` : r.key === 'days' ? r.text : r.state === 'ok' ? 'ok' : r.state === 'pending' ? 'not yet' : r.state === 'warn' ? 'close' : 'broken'}</span>
                    </div>
                    {r.progress != null && <div className="mt-0.5"><Bar value={r.progress} color={STATE_COLOR[r.state]} height={3} /></div>}
                  </li>
                ))}
              </ul>
            </Link>
          </li>
        ))}
      </ul>
      {data.ledger && (
        <div className="mt-auto grid grid-cols-3 gap-2 border-t pt-2 text-[10.5px]" style={{ borderColor: 'var(--glass-stroke)' }} data-prop-ledger>
          {([['Spent', -data.ledger.spent], ['Paid', data.ledger.received], ['Net', data.ledger.net]] as const).map(([k, v]) => (
            <div key={k}><div style={{ color: 'var(--text-faint)' }}>{k}</div><div className="font-semibold tabular-nums" style={{ color: v > 0 ? 'rgb(var(--outcome-win))' : v < 0 ? 'rgb(var(--outcome-loss))' : 'var(--text)' }} data-money="">{usd(Math.abs(v))}</div></div>
          ))}
        </div>
      )}
    </div>,
  );
  return frame(
    <ul className="space-y-2.5" data-prop-mini={rows.length}>
      {rows.map(({ account: a, standing: s }) => {
        const dd = s.rules.find((r) => r.key === 'drawdown')!;
        const daily = s.rules.find((r) => r.key === 'daily');
        return (
          <li key={a.id}>
            <Link href={`/prop/${a.id}`} className="block hover:opacity-80">
              <div className="flex items-baseline justify-between gap-2 text-[12px]">
                {/* The name gives way, never what it is: "demo eval" stays readable in a narrow card. */}
                <span className="flex min-w-0 items-baseline gap-1 font-medium"><span className="truncate">{a.label || a.firm}</span><span className="shrink-0 font-normal" style={{ color: phaseTone(a) ?? 'var(--text-faint)' }}>· {phaseLabel(a).toLowerCase()}</span></span>
                <span className="shrink-0 tabular-nums" style={{ color: STATE_COLOR[dd.state] }} data-money="">{s.breachedOn ? 'breached' : `${usd(s.room)} room`}</span>
              </div>
              <div className="mt-1"><Bar value={dd.progress ?? 0} color={STATE_COLOR[dd.state]} height={4} /></div>
              {daily && daily.state !== 'ok' && <div className="mt-0.5 text-[10.5px]" style={{ color: STATE_COLOR[daily.state] }}>{daily.text}</div>}
              {s.targetReached && <div className="mt-0.5 text-[10.5px]" style={{ color: 'rgb(var(--outcome-win))' }}>Target reached</div>}
              {s.payout?.eligible && <div className="mt-0.5 text-[10.5px]" style={{ color: 'rgb(var(--outcome-win))' }}>Payout eligible</div>}
            </Link>
          </li>
        );
      })}
    </ul>,
  );
}
