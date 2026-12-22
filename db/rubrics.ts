import 'server-only';
import crypto from 'node:crypto';
import { getDb } from './index';
import { readDefinition, rubricProblems, sameDefinition, type CustomRubric, type RubricDefinition } from '../lib/customRubric';

/** Custom rubrics (060): stored here, graded in lib/customRubric. Trades keep their own copy. */

const ACTIVE = 'rubric.active';

type Row = Omit<CustomRubric, 'definition'> & { definition: string };
function hydrate(r: Row): CustomRubric | null {
  let raw: unknown = null;
  try { raw = JSON.parse(r.definition); } catch { return null; }
  const definition = readDefinition(raw);
  return definition ? { ...r, definition } : null;
}
const SELECT = `SELECT r.*, (SELECT COUNT(*) FROM trades t WHERE t.rubric_id = r.id AND t.deleted_at IS NULL) AS trades FROM custom_rubrics r`;

export function listRubrics(o: { archived?: boolean } = {}): CustomRubric[] {
  return (getDb().prepare(`${SELECT} ${o.archived ? '' : 'WHERE r.archived_at IS NULL'} ORDER BY r.created_at, r.id`).all() as unknown as Row[])
    .map(hydrate).filter((r): r is CustomRubric => r != null);
}
export function getRubric(id: string): CustomRubric | null {
  const r = getDb().prepare(`${SELECT} WHERE r.id = ?`).get(id) as unknown as Row | undefined;
  return r ? hydrate(r) : null;
}

export interface RubricInput { name: string; description: string; definition: RubricDefinition }
/** From a request body: the cleaned rubric, or the first thing it still needs. */
export function readRubricInput(raw: unknown): { ok: true; value: RubricInput } | { ok: false; error: string } {
  const r = (raw ?? {}) as Record<string, unknown>;
  const definition = readDefinition(r.definition);
  if (!definition) return { ok: false, error: 'The rubric could not be read.' };
  const line = (v: unknown, n: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');
  const name = line(r.name, 60);
  const bad = rubricProblems(name, definition);
  return bad.length ? { ok: false, error: bad[0].text } : { ok: true, value: { name, description: line(r.description, 300), definition } };
}

export function createRubric(v: RubricInput): CustomRubric {
  const id = crypto.randomUUID();
  getDb().prepare('INSERT INTO custom_rubrics (id, name, description, definition) VALUES (?, ?, ?, ?)').run(id, v.name, v.description, JSON.stringify(v.definition));
  return getRubric(id)!;
}

/**
 * A change to what it asks or how it grades is a new revision once a trade was graded on it (a deleted trade
 * can come back, so it counts): old results stay with the old revision. A new name or description is not.
 */
export function updateRubric(id: string, v: RubricInput): CustomRubric | null {
  const before = getRubric(id);
  if (!before) return null;
  const used = getDb().prepare('SELECT 1 FROM trades WHERE rubric_id = ? AND rubric_rev = ? LIMIT 1').get(id, before.revision) !== undefined;
  const revision = before.revision + (used && !sameDefinition(before.definition, v.definition) ? 1 : 0);
  getDb().prepare(`UPDATE custom_rubrics SET name = ?, description = ?, definition = ?, revision = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`)
    .run(v.name, v.description, JSON.stringify(v.definition), revision, id);
  return getRubric(id);
}

export function archiveRubric(id: string, archived: boolean): CustomRubric | null {
  getDb().prepare(`UPDATE custom_rubrics SET archived_at = ${archived ? "strftime('%Y-%m-%dT%H:%M:%fZ','now')" : 'NULL'} WHERE id = ?`).run(id);
  if (archived && activeRubric() === id) setActiveRubric(null);
  return getRubric(id);
}

/** Only a rubric no trade was graded on can be deleted; one that was is archived instead. */
export function deleteRubric(id: string): { ok: true } | { ok: false; error: string } {
  if (getDb().prepare('SELECT 1 FROM trades WHERE rubric_id = ? LIMIT 1').get(id) !== undefined) return { ok: false, error: 'Trades were graded on this rubric. Archive it instead: it leaves New trade and the trades keep it.' };
  if (activeRubric() === id) setActiveRubric(null);
  return getDb().prepare('DELETE FROM custom_rubrics WHERE id = ?').run(id).changes ? { ok: true } : { ok: false, error: 'No such rubric.' };
}

/** The rubric New trade opens with. Null: Signature Grade. */
export function activeRubric(): string | null {
  const id = (getDb().prepare('SELECT value FROM app_settings WHERE key = ?').get(ACTIVE) as { value: string } | undefined)?.value;
  if (!id) return null;
  return getDb().prepare('SELECT 1 FROM custom_rubrics WHERE id = ? AND archived_at IS NULL').get(id) ? id : null;
}
export function setActiveRubric(id: string | null): string | null {
  if (id && getDb().prepare('SELECT 1 FROM custom_rubrics WHERE id = ? AND archived_at IS NULL').get(id)) {
    getDb().prepare('INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(ACTIVE, id);
  } else getDb().prepare('DELETE FROM app_settings WHERE key = ?').run(ACTIVE);
  return activeRubric();
}

/** What New trade needs: your rubrics and the one it opens with: the one asked for (?rubric=, 'signature' is Signature Grade), else the usual one. */
export function rubricsForForm(asked?: string): { rubrics: CustomRubric[]; active: string | null } {
  const rubrics = listRubrics();
  return { rubrics, active: asked === 'signature' ? null : rubrics.find((r) => r.id === asked)?.id ?? activeRubric() };
}
