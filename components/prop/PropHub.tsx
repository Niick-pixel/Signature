'use client';

import { GlassStrip } from '@/components/glass/GlassStrip';
import { InTitleBar, MergedHeader } from '@/components/shell/TitleSlot';
import { useEffect } from 'react';
import Link from 'next/link';
import { usePreferences } from '@/components/shell/PreferencesProvider';
import { SETTINGS_TOGGLE } from '@/components/shell/Shortcuts';
import { openAccountWizard, ACCOUNTS_CHANGED } from '@/components/accounts/AccountWizard';
import { phaseLabel, phaseTone } from '@/lib/prop';
import { Bar, Card, Chip, PillButton, STATE_COLOR, STATUS_LABEL, headline, tone, usd, usePropFetch, type HubRow } from './shared';

interface HubData { accounts: HubRow[]; ledger: { spent: number; received: number; net: number } }

/**
 * The prop firm hub: every account at a glance — how far from the floor,
 * how close to the target or the next payout — and what the firms have cost
 * against what they have paid.
 */
export function PropHub() {
  const { prefs, update } = usePreferences();
  const { data, reload } = usePropFetch<HubData>('/api/prop');
  // An account added in the wizard (components/accounts) shows here at once.
  useEffect(() => { window.addEventListener(ACCOUNTS_CHANGED, reload); return () => window.removeEventListener(ACCOUNTS_CHANGED, reload); }, [reload]);
  const rows = (data?.accounts ?? []).filter((r) => prefs.propShowEnded || r.account.status === 'active');
  const ended = (data?.accounts ?? []).length - (data?.accounts ?? []).filter((r) => r.account.status === 'active').length;

  return (
    <div className="mx-auto w-full max-w-[var(--page-wide)] px-6 pb-24 pt-4" data-prop-hub>
      <InTitleBar
        merged={<MergedHeader title="Prop firms" data="prop" sub="Each account against its rules, from the trades you log on it.">
        <div className="flex gap-2">
          <PillButton kind="window" onClick={() => window.dispatchEvent(new CustomEvent(SETTINGS_TOGGLE, { detail: { cat: 'prop' } }))}>Customize</PillButton>
          <PillButton accent onClick={() => openAccountWizard('prop-eval')}>Add account</PillButton>
        </div>
        </MergedHeader>}
        inline={
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[24px] font-semibold tracking-tight">Prop firms</h1>
          <p className="mt-1 text-[12.5px]" style={{ color: 'var(--text-dim)' }}>Where each account stands against its rules, worked out from the trades you log on it. A reading, never a gate.</p>
        </div>
        <GlassStrip className="flex gap-2">
          <PillButton kind="window" onClick={() => window.dispatchEvent(new CustomEvent(SETTINGS_TOGGLE, { detail: { cat: 'prop' } }))}>Customize</PillButton>
          <PillButton accent onClick={() => openAccountWizard('prop-eval')}>Add account</PillButton>
        </GlassStrip>
      </div>
        } />

      {data && (
        <div className="mt-5 grid grid-cols-3 gap-3" data-prop-ledger>
          <Ledger label="Spent on firms" value={usd(data.ledger.spent)} hint="Every eval, reset, activation and fee logged (Costs, or the Path)." />
          <Ledger label="Paid to you" value={usd(data.ledger.received)} hint="Payouts marked paid, after the split." color={data.ledger.received > 0 ? 'rgb(var(--outcome-win))' : undefined} />
          <Ledger label="Net" value={usd(data.ledger.net, true)} color={tone(data.ledger.net)} hint="Paid to you minus spent." />
        </div>
      )}

      <div className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-3" data-prop-cards={rows.length}>
        {rows.map((r) => <AccountCard key={r.account.id} row={r} />)}
        {data && rows.length === 0 && (
          <Card className="md:col-span-2 xl:col-span-3">
            <p className="text-[12.5px]" style={{ color: 'var(--text-dim)' }}>
              No {ended ? 'active ' : ''}accounts yet. Add one from a firm&apos;s preset — its rules come in ready, and every number stays editable.
              Trades you log on its journal account (Eval or Funded) with its account label are counted against it.
            </p>
          </Card>
        )}
      </div>
      {ended > 0 && (
        <button type="button" onClick={() => update({ propShowEnded: !prefs.propShowEnded })} className="mt-3 text-[11.5px] underline-offset-2 hover:underline" style={{ color: 'var(--text-faint)' }}>
          {prefs.propShowEnded ? 'Hide' : 'Show'} {ended} passed, failed or archived
        </button>
      )}

    </div>
  );
}

function Ledger({ label, value, hint, color }: { label: string; value: string; hint: string; color?: string }) {
  return (
    <div className="glass lg-card rounded-[calc(18px*var(--rk))] px-4 py-3" title={hint} data-card>
      <div className="text-[10px] uppercase tracking-[0.08em]" style={{ color: 'var(--text-faint)' }}>{label}</div>
      <div className="mt-1 text-[20px] font-semibold tabular-nums" style={{ color: color ?? 'var(--text)' }} data-money="">{value}</div>
    </div>
  );
}

export function AccountCard({ row: { account: a, standing: s } }: { row: HubRow }) {
  const head = headline(s);
  const target = s.rules.find((r) => r.key === 'target');
  const payout = s.rules.find((r) => r.key === 'payout');
  const dd = s.rules.find((r) => r.key === 'drawdown')!;
  return (
    <Link href={`/prop/${a.id}`} className="glass lg-card block rounded-[calc(20px*var(--rk))] px-5 py-4 transition-transform hover:-translate-y-0.5" data-card data-prop-card={a.id}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate text-[13.5px] font-semibold">{a.firm}</div>
          <div className="truncate text-[11px]" style={{ color: 'var(--text-faint)' }}>{a.plan}{a.label ? ` · ${a.label}` : ''}</div>
        </div>
        <div className="flex shrink-0 gap-1">
          <Chip color={phaseTone(a)}>{phaseLabel(a)}</Chip>
          {a.status !== 'active' && <Chip color={a.status === 'failed' ? 'rgb(var(--outcome-loss))' : undefined}>{STATUS_LABEL[a.status]}</Chip>}
        </div>
      </div>
      <div className="mt-3 flex items-baseline justify-between">
        <span className="text-[22px] font-semibold tabular-nums" data-money="">{usd(s.balance)}</span>
        <span className="text-[12px] font-medium tabular-nums" style={{ color: tone(s.profit) }} data-money="">{usd(s.profit, true)}</span>
      </div>
      <div className="mt-3 space-y-2.5 text-[11px]">
        <div>
          <div className="mb-1 flex justify-between"><span style={{ color: 'var(--text-faint)' }}>Room to the floor</span><span className="tabular-nums" style={{ color: STATE_COLOR[dd.state] }} data-money="">{s.breachedOn ? 'Breached' : usd(s.room)}</span></div>
          <Bar value={dd.progress ?? 0} color={STATE_COLOR[dd.state]} />
        </div>
        {target && (
          <div>
            <div className="mb-1 flex justify-between"><span style={{ color: 'var(--text-faint)' }}>Target</span><span className="tabular-nums">{Math.round((target.progress ?? 0) * 100)}%</span></div>
            <Bar value={target.progress ?? 0} color="rgb(var(--accent))" />
          </div>
        )}
        {payout && <div style={{ color: STATE_COLOR[payout.state] }}>{payout.text}</div>}
        {head && head.state !== 'ok' && head.key !== 'payout' && head.key !== 'target' && (
          <div style={{ color: STATE_COLOR[head.state] }}>● {head.label}: {head.text}</div>
        )}
        {s.targetReached && <div style={{ color: 'rgb(var(--outcome-win))' }}>● Every pass condition met</div>}
        {s.unpriced > 0 && <div style={{ color: 'var(--text-faint)' }}>{s.unpriced} trade{s.unpriced === 1 ? '' : 's'} with no dollar figure — not counted</div>}
      </div>
    </Link>
  );
}

/** Pick a firm's preset, set the label and start date, adjust any rule, add. */
