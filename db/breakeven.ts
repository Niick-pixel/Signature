import 'server-only';
import { getDb, loadBreakevenBand } from './index';
import { breakevenUpTo, setBreakevenUpTo } from '../lib/edge/metrics';

/**
 * The top of the breakeven band (Settings → Analytics), kept in app_settings so the whole app,
 * and an export, carries it. Changing it moves the data version, so every cached number is redrawn.
 */
const KEY = 'breakeven_up_to_r'; // read in db/index loadBreakevenBand

export function breakevenBand(): number {
  loadBreakevenBand(getDb());
  return breakevenUpTo();
}

export function saveBreakevenBand(v: number): number {
  const ok = setBreakevenUpTo(v);
  getDb().prepare('INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(KEY, String(ok));
  return ok;
}
