import 'server-only';
import { getTrade } from './trades';
import { getBars } from './executions';
import { tradeBarsView } from './tradeBars';
import { tradeEntryAt } from '../lib/executions';
import { tradeInstants } from '../lib/bars/tradeBars';
import { shareTrade, tradePath, type ShareTradeFigures, type TradePath } from '../lib/shareTrade';

/** The price a trade moved through, from what is already on this computer: its own price file first, then the Replay data. */
function pathOf(id: string): TradePath | null {
  const t = getTrade(id)!;
  if (t.undated) return null;
  const px = { entry: t.entry_price ?? null, exit: t.exit_price ?? null };
  const wall = (s: string) => Date.parse(`${s.length === 16 ? `${s}:00` : s}Z`);
  const file = getBars(id);
  if (file) {
    // A price file is already on the journal's clock, so its times are read as they stand.
    const at = tradeInstants({ date: tradeEntryAt(t), entry_time: t.entry_time, exit_time: t.exit_time }, wall);
    const p = at && tradePath(file.bars.map((b) => ({ t: wall(b.t), c: b.c })), at, px, 'file');
    if (p) return p;
  }
  const v = tradeBarsView(id);
  return v?.ok ? tradePath(v.bars, v, px, v.replayed ? 'replay' : 'cfd') : null;
}

export function shareTradeFigures(id: string): ShareTradeFigures | null {
  const t = getTrade(id);
  return t && !t.deleted_at ? shareTrade(t, pathOf(id)) : null;
}
