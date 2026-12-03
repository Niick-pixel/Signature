import type React from 'react';
/** A row at the side menu's foot (Theme, Settings): the same shape as its tabs, the name shown with the labels. */
export const RAIL_ROW = 'flex h-10 w-full items-center gap-3 overflow-hidden whitespace-nowrap rounded-[calc(12px*var(--rk))] px-[14px] outline-none transition-colors hover:bg-[var(--glass-fill-strong)] hover:text-[color:var(--text)]';
export const railRowStyle = (on: boolean): React.CSSProperties => (on
  ? { background: 'var(--glass-fill-strong)', boxShadow: 'inset 0 0 0 1px var(--glass-stroke)', color: 'var(--text)' }
  : { color: 'var(--text-faint)' });
