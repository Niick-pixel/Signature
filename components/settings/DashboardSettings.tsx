'use client';

import { Labeled } from '@/components/ui/Help';
import { Segmented } from '@/components/ui/Segmented';
import { SwitchGrid, TogglePill } from '@/components/ui/TogglePill';
import { usePreferences } from '@/components/shell/PreferencesProvider';
import {
  DASH_FIXED_BLOCKS, DASH_BLOCK_LABEL, SIDEBAR_SECTIONS, SIDEBAR_SECTION_LABEL, type Preferences,
} from '@/lib/preferences';
import { SCORE_AXES } from '@/lib/dashboard';
import { DashRowEditor } from '@/components/dashboard/DashRow';

/** Settings → Dashboard and Today panel (Phase 1): everything on those two screens, customizable. */
export function DashboardSettings({ Section }: { Section: (p: { title: string; hint?: string; children: React.ReactNode }) => React.ReactElement }) {
  const { prefs, update } = usePreferences();
  return (
    <>
      <Section title="Home" hint="What Home counts, how it leads, and which blocks it shows. Press 0 to open it.">
        <div className="set-fields" data-settings="dashboard">
          <Labeled label="Open the app on">
            <Segmented<Preferences['startScreen']> value={prefs.startScreen} onChange={(startScreen) => update({ startScreen })}
              options={['board', 'dashboard']} labelFor={(v) => (v === 'board' ? 'Trades' : 'Home')} />
          </Labeled>
          <Labeled label="Counts">
            <Segmented<Preferences['dashWorld']> value={prefs.dashWorld} onChange={(dashWorld) => update({ dashWorld })}
              options={['real', 'backtest', 'all']} labelFor={(v) => ({ real: 'Real accounts', backtest: 'Backtests', all: 'Both' }[v])} />
          </Labeled>
          <Labeled label="Lead with">
            <Segmented<Preferences['dashUnit']> value={prefs.dashUnit} onChange={(dashUnit) => update({ dashUnit })}
              options={['money', 'r']} labelFor={(v) => (v === 'money' ? 'Dollars' : 'R')} />
          </Labeled>
          <SwitchGrid cols={1} className="min-h-[41px] items-center">
            <TogglePill checked={prefs.hidePnl} onChange={(hidePnl) => update({ hidePnl })} label="Hide P&L"
              hint="Blurs every money figure on Home, the Today panel and Analytics. Hover one to peek." />
          </SwitchGrid>
          <SwitchGrid cols={2} data-wide>
            {DASH_FIXED_BLOCKS.map((b) => (
              <TogglePill key={b} checked={prefs.dashBlocks[b]} label={DASH_BLOCK_LABEL[b]}
                onChange={(on) => update({ dashBlocks: { ...prefs.dashBlocks, [b]: on } })} />
            ))}
          </SwitchGrid>
          <div data-wide><DashRowEditor /></div>
          <div data-wide><Labeled label="Discipline score axes — the parts the score is built from; hover each for what it measures">
            <SwitchGrid cols={3}>
              {SCORE_AXES.map((a) => (
                <TogglePill key={a.key} checked={prefs.scoreAxes[a.key]} label={a.label} hint={a.hint}
                  onChange={(on) => update({ scoreAxes: { ...prefs.scoreAxes, [a.key]: on } })} />
              ))}
            </SwitchGrid>
          </Labeled></div>
        </div>
      </Section>

      <Section title="Today panel" hint="The panel on the right: the process rings, your notifications (each clears itself once done), goals, rules kept today, recent trades. It folds to a thin tab at any time.">
        <div className="set-fields" data-settings="today">
          <Labeled label="Show it">
            <Segmented<Preferences['sidebar']> value={prefs.sidebar} onChange={(sidebar) => update({ sidebar })}
              options={['off', 'dashboard', 'everywhere']} labelFor={(v) => ({ off: 'Off', dashboard: 'On the Dashboard', everywhere: 'On every screen' }[v])} />
          </Labeled>
          <SwitchGrid cols={3} data-wide>
            {SIDEBAR_SECTIONS.map((k) => (
              <TogglePill key={k} checked={prefs.sidebarSections[k]} label={SIDEBAR_SECTION_LABEL[k]}
                onChange={(on) => update({ sidebarSections: { ...prefs.sidebarSections, [k]: on } })} />
            ))}
          </SwitchGrid>
        </div>
      </Section>
    </>
  );
}

