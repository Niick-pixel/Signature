'use client';
import { nyToLocal } from '@/lib/localTime';

import Link from 'next/link';
import { Segmented } from '@/components/ui/Segmented';
import { playSample } from '@/components/prop/PayoutMoment';
import { SwitchGrid, TogglePill } from '@/components/ui/TogglePill';
import { Button } from '@/components/ui/Button';
import { usePreferences } from '@/components/shell/PreferencesProvider';
import type { Preferences } from '@/lib/preferences';

type SectionComp = (p: { title: string; hint?: string; children: React.ReactNode }) => React.ReactElement;

/** Settings → Prop firms (Phase 3). */
export function PropSettings({ Section }: { Section: SectionComp }) {
  const { prefs, update } = usePreferences();
  return (
    <Section title="Prop firms" hint="The hub reads each account's rules against the trades logged on it. Every rule, per account, is edited on the account's Rules tab.">
      <div className="set-fields" data-settings="prop">
        <div>
          <span className="mb-1.5 block text-[11px]" style={{ color: 'var(--text-faint)' }}>A trading day is</span>
          <Segmented<Preferences['propDayBoundary']> value={prefs.propDayBoundary} onChange={(propDayBoundary) => update({ propDayBoundary })}
            options={['cme', 'calendar']} labelFor={(v) => (v === 'cme' ? `The futures session (from ${nyToLocal(1080)})` : 'The calendar date')}
            titleFor={(v) => (v === 'cme' ? `How the firms count daily loss and qualifying days: a trade after ${nyToLocal(1080)} counts on the next day.` : 'The date the trade was logged on.')} />
        </div>
        <div>
          <span className="mb-1.5 block text-[11px]" style={{ color: 'var(--text-faint)' }}>Warn when only this much of the drawdown or daily limit is left</span>
          <Segmented<string> value={String(prefs.propWarnPct)} onChange={(v) => update({ propWarnPct: Number(v) })}
            options={['10', '20', '25', '33', '50']} labelFor={(v) => `${v}%`} />
        </div>
        <SwitchGrid cols={2} data-wide>
          <TogglePill checked={prefs.propTab} onChange={(propTab) => update({ propTab })} label="Prop tab in the title bar" hint="Off (the default): the hub opens from the Path page (Prop accounts), with key 6, and from here." />
          <TogglePill checked={prefs.propShowEnded} onChange={(propShowEnded) => update({ propShowEnded })} label="Show passed, failed and archived accounts" />
          <TogglePill checked={prefs.sidebarSections.prop} onChange={(on) => update({ sidebarSections: { ...prefs.sidebarSections, prop: on } })} label="Room left in the Today panel" />
          <TogglePill checked={prefs.dashBlocks.prop} onChange={(on) => update({ dashBlocks: { ...prefs.dashBlocks, prop: on } })} label="Prop accounts on the Dashboard" />
          <TogglePill checked={prefs.payoutMoment} onChange={(payoutMoment) => update({ payoutMoment })} label="Celebrate a payout" hint="When a payout is marked paid: the amount counts up on a screen of its own. Reduce motion keeps it still." />
        </SwitchGrid>
        <div className="flex flex-wrap gap-2" data-wide>
          <Button onClick={playSample} data-payout-sample>See the payout animation</Button>
          <Link href="/prop" className="ui-btn ui-raw" data-variant="ghost">Open the hub →</Link>
        </div>
      </div>
    </Section>
  );
}
