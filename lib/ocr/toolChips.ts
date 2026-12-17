/*
  What a reading of the position tool offers the trade: one chip a field, each
  saying whether the trade already has that value, has none, or has a different
  one. Nothing here writes; a chip is applied only when tapped (rule: never save
  silently). Direction is never changed from a picture — a mismatch is shown.
*/
import type { PositionRead } from './tvPosition';

export type ToolField = 'entry_price' | 'stop_loss' | 'take_profit' | 'contracts' | 'pnl_dollars';
export const TOOL_FIELDS: readonly ToolField[] = ['entry_price', 'stop_loss', 'take_profit', 'contracts', 'pnl_dollars'];
export const TOOL_FIELD_LABEL: Record<ToolField, string> = {
  entry_price: 'Entry', stop_loss: 'Stop', take_profit: 'Target', contracts: 'Size', pnl_dollars: 'P&L',
};

export interface TradeNow {
  direction: string | null;
  entry_price: number | null; stop_loss: number | null; take_profit: number | null;
  contracts: number | null; pnl_dollars: number | null;
}

export interface ToolChip {
  field: ToolField;
  value: number;
  /** same: already on the trade; empty: the trade has none; differs: the trade says `current` */
  state: 'same' | 'empty' | 'differs';
  current: number | null;
  note?: string;
}

const same = (a: number, b: number) => Math.abs(a - b) < 1e-9;

export function toolChips(read: PositionRead, now: TradeNow): { chips: ToolChip[]; warnings: string[] } {
  const warnings = [...read.notes];
  const offer: Array<[ToolField, number | null, string?]> = [
    ['entry_price', read.entry], ['stop_loss', read.stop], ['take_profit', read.target],
    ['contracts', read.label?.qty ?? null, 'the tool’s quantity'],
  ];
  // P&L only once the tool says the position closed: an open P&L is not a result (rule 1).
  if (read.label?.state === 'closed' && read.label.pnl != null) offer.push(['pnl_dollars', read.label.pnl, 'the tool’s closed P&L, from its own risk settings — use it only if it is what the account made']);
  else if (read.label?.state === 'open' && read.label.pnl != null) warnings.push(`The tool shows an open P&L (${read.label.pnl}) — not a result, so it is not offered.`);
  const chips: ToolChip[] = [];
  for (const [field, value, note] of offer) {
    if (value == null) continue;
    const current = now[field];
    chips.push({ field, value, current, state: current == null ? 'empty' : same(current, value) ? 'same' : 'differs', ...(note ? { note } : {}) });
  }
  if (read.direction && now.direction && read.direction !== now.direction) warnings.push(`The tool is drawn ${read.direction}; the trade says ${now.direction}. Direction is not changed from a picture.`);
  return { chips, warnings };
}

/** The values to write from the chips tapped: numbers only, fields this module knows only. */
export function parseApply(body: unknown): Partial<Record<ToolField, number>> | null {
  if (!body || typeof body !== 'object') return null;
  const out: Partial<Record<ToolField, number>> = {};
  for (const [k, v] of Object.entries(body as Record<string, unknown>)) {
    if (!(TOOL_FIELDS as readonly string[]).includes(k)) return null;
    if (typeof v !== 'number' || !Number.isFinite(v)) return null;
    if (k === 'contracts' && !(v > 0)) return null;
    out[k as ToolField] = v;
  }
  return Object.keys(out).length ? out : null;
}
