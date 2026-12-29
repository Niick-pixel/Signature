import 'server-only';
import crypto from 'node:crypto';
import { getDb } from './index';
import { deleteScreenshot } from './screenshots';
import { screenshotStillUsed } from './trades';
import { parseAnswers, readOutcome, type MarketChart, type MarketOutcome, type MarketRead } from '../lib/marketRead';

/* Market reads (066). Nothing else in the journal reads them. */

type Row = { id: string; read_on: string; answers: string; outcome: string | null; weekly_shot: string | null; daily_shot: string | null };
const hydrate = (r: Row): MarketRead => {
  let answers: unknown = null;
  try { answers = JSON.parse(r.answers); } catch { /* an unreadable row still shows its charts */ }
  return { ...parseAnswers(answers), id: r.id, read_on: r.read_on, outcome: readOutcome(r.outcome), weekly_shot: r.weekly_shot, daily_shot: r.daily_shot };
};

/** Newest first. */
export function listMarketReads(): MarketRead[] {
  return (getDb().prepare('SELECT * FROM market_reads ORDER BY read_on DESC, rowid DESC').all() as Row[]).map(hydrate);
}
export function getMarketRead(id: string): MarketRead | null {
  const r = getDb().prepare('SELECT * FROM market_reads WHERE id = ?').get(id) as Row | undefined;
  return r ? hydrate(r) : null;
}
export function lastMarketReadDay(): string | null {
  return (getDb().prepare('SELECT max(read_on) AS d FROM market_reads').get() as { d: string | null }).d;
}

/** A shot: a new path, null to take it off, undefined to leave it as it is. */
export type ShotChange = Partial<Record<MarketChart, string | null>>;

/** A new read, or `id`'s answers changed (its day stays). Null when there is no such read. */
export function saveMarketRead(input: { id?: string | null; read_on: string; answers: unknown; shots?: ShotChange }): MarketRead | null {
  const db = getDb();
  const answers = JSON.stringify(parseAnswers(input.answers));
  const shots = input.shots ?? {};
  if (!input.id) {
    const id = crypto.randomUUID();
    db.prepare('INSERT INTO market_reads (id, read_on, answers, weekly_shot, daily_shot) VALUES (?, ?, ?, ?, ?)').run(id, input.read_on, answers, shots.weekly ?? null, shots.daily ?? null);
    return getMarketRead(id);
  }
  const was = getMarketRead(input.id);
  if (!was) return null;
  const weekly = shots.weekly === undefined ? was.weekly_shot : shots.weekly;
  const daily = shots.daily === undefined ? was.daily_shot : shots.daily;
  db.prepare('UPDATE market_reads SET answers = ?, weekly_shot = ?, daily_shot = ? WHERE id = ?').run(answers, weekly, daily, was.id);
  dropFiles([was.weekly_shot, was.daily_shot]);
  return getMarketRead(was.id);
}
export function setMarketOutcome(id: string, outcome: MarketOutcome | null): boolean {
  return getDb().prepare('UPDATE market_reads SET outcome = ? WHERE id = ?').run(outcome, id).changes > 0;
}
export function deleteMarketRead(id: string): boolean {
  const was = getMarketRead(id);
  if (!was) return false;
  getDb().prepare('DELETE FROM market_reads WHERE id = ?').run(id);
  dropFiles([was.weekly_shot, was.daily_shot]);
  return true;
}
/** Only the files nothing shows any more. */
function dropFiles(files: Array<string | null>): void {
  for (const f of files) if (f && !screenshotStillUsed(f)) deleteScreenshot(f);
}
