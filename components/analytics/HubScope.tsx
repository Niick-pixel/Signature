'use client';

import { createContext, useContext } from 'react';
import { usePreferences } from '@/components/shell/PreferencesProvider';

export type World = 'real' | 'backtest' | 'all';

/**
 * The Analytics hub's scope, handed to the deep dives drawn inside it (the old
 * Analytics and Reports tabs). There they read the hub's Real / Backtest / Both
 * instead of their own switch, so one tab never mixes two scopes. `note` says
 * what of the hub's filter they cannot apply (accounts, a period…), out loud.
 * Outside the hub (a Stats widget) there is no scope and they keep their own.
 */
export interface HubScopeValue { world: World; note: string | null }
export const HubScope = createContext<HubScopeValue | null>(null);

/** The world a deep dive reads: the hub's when inside it, else the Analytics setting. `fixed`: no switch of its own. */
export function useAnalyticsWorld(): { world: World; fixed: HubScopeValue | null } {
  const hub = useContext(HubScope);
  const { prefs } = usePreferences();
  return { world: hub?.world ?? prefs.analyticsWorld, fixed: hub };
}

/** In place of the switch, inside the hub: the scope it reads, and what of the filter does not reach it. */
export function HubScopeNote({ scope }: { scope: HubScopeValue }) {
  const label = { real: 'Real accounts', backtest: 'Backtests', all: 'Real and backtests' }[scope.world];
  return (
    <span className="max-w-[22rem] truncate text-[11px]" style={{ color: 'var(--text-faint)' }} title={scope.note ?? undefined} data-hub-scope-note>
      {label}{scope.note ? ` · ${scope.note}` : ''}
    </span>
  );
}
