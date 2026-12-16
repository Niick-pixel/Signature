/** Shapes a path or its steps sent by the editor into what db/path stores. Pure: nothing trusted as sent. */
import { CRITERION_KINDS, METRICS, OPS, type Commitment, type Criterion } from './path';
import type { TemplateStep } from './pathTemplates';

const str = (v: unknown, max = 2000) => (typeof v === 'string' ? v.slice(0, max) : '');
const numOr = (v: unknown, fallback?: number) => { const n = Number(v); return v === '' || v == null || !Number.isFinite(n) ? fallback : n; };
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function cleanCriterion(raw: unknown): Criterion | null {
  if (!raw || typeof raw !== 'object') return null;
  const c = raw as Record<string, unknown>;
  const kind = (CRITERION_KINDS as readonly string[]).includes(String(c.kind)) ? c.kind as Criterion['kind'] : 'manual';
  const out: Criterion = { ...(c as unknown as Criterion), id: str(c.id, 64) || Math.random().toString(36).slice(2, 10), kind, label: str(c.label, 200) };
  if (c.op != null) out.op = (OPS as readonly string[]).includes(String(c.op)) ? c.op as Criterion['op'] : '>=';
  if (kind === 'auto') out.metric = (METRICS as readonly string[]).includes(String(c.metric)) ? c.metric as Criterion['metric'] : 'count';
  if (c.target != null) out.target = numOr(c.target, 0);
  if (kind === 'number') {
    out.start = numOr(c.start, 0);
    out.step = Math.abs(numOr(c.step, 1) ?? 1) || 1;
    out.unit = str(c.unit, 16) || undefined;
  }
  if (kind === 'checklist') {
    const seen = new Set<string>();
    out.items = (Array.isArray(c.items) ? c.items : []).flatMap((it, i) => {
      const o = (it ?? {}) as Record<string, unknown>;
      let id = str(o.id, 32) || `i${i + 1}`;
      while (seen.has(id)) id = `${id}x`;
      seen.add(id);
      const text = str(o.text, 200).trim();
      return text ? [{ id, text }] : [];
    });
  }
  return out;
}

export function cleanSteps(raw: unknown): TemplateStep[] {
  return (Array.isArray(raw) ? raw : []).map((r) => {
    const s = (r ?? {}) as Record<string, unknown>;
    const budget = s.budget as { max_evals?: unknown; max_dollars?: unknown } | null;
    return {
      id: typeof s.id === 'string' ? s.id : undefined,
      title: str(s.title, 120), why: str(s.why), next_action: str(s.next_action, 300) || null,
      criteria: (Array.isArray(s.criteria) ? s.criteria : []).map(cleanCriterion).filter((c): c is Criterion => c != null),
      commitments: (Array.isArray(s.commitments) ? s.commitments : []).filter((c) => c && typeof c === 'object') as Commitment[],
      budget: budget && (Number(budget.max_evals) > 0 || Number(budget.max_dollars) > 0)
        ? { max_evals: Math.max(0, Number(budget.max_evals) || 0), max_dollars: Math.max(0, Number(budget.max_dollars) || 0) }
        : null,
      due_on: typeof s.due_on === 'string' && DATE.test(s.due_on) ? s.due_on : null,
    };
  });
}

export function cleanPathMeta(raw: unknown): { name?: string; why?: string; mode?: 'ordered' | 'free'; target_date?: string | null } {
  const p = (raw ?? {}) as Record<string, unknown>;
  return {
    ...(typeof p.name === 'string' ? { name: p.name.slice(0, 80) } : {}),
    ...(typeof p.why === 'string' ? { why: p.why.slice(0, 2000) } : {}),
    ...(p.mode === 'free' || p.mode === 'ordered' ? { mode: p.mode } : {}),
    ...('target_date' in p ? { target_date: typeof p.target_date === 'string' && DATE.test(p.target_date) ? p.target_date : null } : {}),
  };
}
