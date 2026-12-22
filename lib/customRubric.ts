/**
 * A rubric of your own: an ordered list of steps, graded like Signature Grade
 * (letters A+, A, B, or no trade), for a trader whose strategy is not the iFVG model.
 *
 * Three kinds of step: a SCORE (0 / 1 / 2 in your own words), a GATE (pass or
 * fail; a fail is no trade) and a FACT (one of your options; recorded, never
 * scored, though an option can cap the grade). Stored as rubric_version 100, its
 * own family (lib/decision rubricFamily): never pooled with Signature Grade,
 * the legacy checklist, or another custom rubric.
 *
 * A trade keeps a copy of the rubric it was graded on (RubricRecord), so
 * editing or deleting a rubric never changes an old grade. Pure: no React, no DB.
 */

import { PLANNED_RR_VALUES } from './anatomy';

export type StepKind = 'score' | 'gate' | 'fact';
export type Cap = 'A' | 'B';
export type CustomLetter = 'A+' | 'A' | 'B' | 'No trade';

interface StepBase {
  id: string;
  label: string;
  /** What to look at, in one line. Optional. */
  help: string;
}
export interface ScoreStep extends StepBase {
  kind: 'score';
  /** What 0, 1 and 2 mean, in that order. */
  defs: [string, string, string];
  weight: 1 | 2 | 3;
  /** 0 on this step is no trade, whatever the total. */
  zeroKills: boolean;
}
export interface GateStep extends StepBase { kind: 'gate'; pass: string; fail: string }
export interface FactOption { label: string; cap: Cap | null }
export interface FactStep extends StepBase { kind: 'fact'; options: FactOption[]; required: boolean }
export type RubricStep = ScoreStep | GateStep | FactStep;

/** The lowest share of the points (0–100) for each letter. Below B is no trade. */
export interface Bands { aplus: number; a: number; b: number }

export interface RubricDefinition {
  steps: RubricStep[];
  bands: Bands;
  /** Under this planned R is no trade. Null: planned R is recorded and never graded. */
  minR: number | null;
}

export type Answer = 0 | 1 | 2 | boolean | string | null;
export type Answers = Record<string, Answer>;

/** What a trade keeps: the rubric as it was, and what was answered. */
export interface RubricRecord {
  name: string;
  definition: RubricDefinition;
  answers: Answers;
  /** Seconds from opening the form to each answer. */
  times: Record<string, number>;
}

export interface CustomRubric {
  id: string;
  name: string;
  description: string;
  definition: RubricDefinition;
  /** Grows when a rubric that already graded a trade is changed. */
  revision: number;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
  /** Trades graded on it, any revision (deleted ones left out). */
  trades?: number;
}

export const DEFAULT_BANDS: Bands = { aplus: 100, a: 75, b: 60 };
export const MAX_STEPS = 12;
export const MAX_OPTIONS = 8;
/** The planned R a trade can carry, as the form offers it. */
export const MIN_R_CHOICES = [1, 1.5, 2, 3] as const;
export const CUSTOM_PLANNED_RS = PLANNED_RR_VALUES;
export const plannedR = (s: string | null | undefined): number | null => {
  const n = s == null || s === '' ? NaN : Number.parseFloat(s);
  return Number.isFinite(n) ? n : null;
};

/* ───────────────────────── grading ───────────────────────── */

export interface CustomGrade {
  total: number;
  max: number;
  /** Share of the points, 0–100, rounded down so a band is never reached by rounding. */
  pct: number;
  letter: CustomLetter;
  /** One line: why this letter. */
  reason: string;
  /** Steps still to answer before a decision (scores, gates, required facts). */
  missing: string[];
  /** Why it is no trade although the points may say otherwise. */
  stops: string[];
  caps: string[];
}

export const maxPoints = (d: RubricDefinition): number => d.steps.reduce((s, x) => s + (x.kind === 'score' ? 2 * x.weight : 0), 0);
const RANK: Record<CustomLetter, number> = { 'A+': 3, A: 2, B: 1, 'No trade': 0 };

export function answered(step: RubricStep, a: Answer | undefined): boolean {
  if (a == null) return false;
  if (step.kind === 'score') return a === 0 || a === 1 || a === 2;
  if (step.kind === 'gate') return typeof a === 'boolean';
  return typeof a === 'string' && step.options.some((o) => o.label === a);
}

export function gradeCustom(d: RubricDefinition, answers: Answers, rr?: string | null): CustomGrade {
  const max = maxPoints(d);
  let total = 0;
  const missing: string[] = []; const stops: string[] = []; const caps: string[] = [];
  let cap: Cap | null = null;
  for (const s of d.steps) {
    const a = answers[s.id];
    if (!answered(s, a)) { if (s.kind !== 'fact' || s.required) missing.push(s.id); continue; }
    if (s.kind === 'score') {
      total += (a as number) * s.weight;
      if (a === 0 && s.zeroKills) stops.push(`${s.label} is 0`);
    } else if (s.kind === 'gate') {
      if (a === false) stops.push(`${s.label}: ${s.fail || 'failed'}`);
    } else {
      const o = s.options.find((x) => x.label === a);
      if (o?.cap) { caps.push(`${s.label}: ${o.label} caps at ${o.cap}`); cap = cap === 'B' || o.cap === 'B' ? 'B' : 'A'; }
    }
  }
  const r = plannedR(rr);
  if (d.minR != null && r != null && r < d.minR) stops.push(`planned R under ${d.minR}`);
  const pct = max ? Math.floor((total * 100) / max) : 0;
  const { bands } = d;
  let letter: CustomLetter = pct >= bands.aplus ? 'A+' : pct >= bands.a ? 'A' : pct >= bands.b ? 'B' : 'No trade';
  if (stops.length) letter = 'No trade';
  else if (cap && RANK[letter] > RANK[cap]) letter = cap;
  const reason = stops.length ? `No trade: ${stops.join('; ')}.`
    : cap && caps.length ? `${caps.join('; ')}.`
      : letter === 'No trade' ? `${total}/${max} is under the B line.` : `${total}/${max}.`;
  return { total, max, pct, letter, reason, missing, stops, caps };
}

/** As a trade stores it: 'No trade' is F, like Signature Grade; the score is the share of the points. Unfinished: nothing. */
export const storedCustom = (g: CustomGrade): { score: number; letter: 'A+' | 'A' | 'B' | 'F' } | null =>
  (g.missing.length ? null : { score: g.pct, letter: g.letter === 'No trade' ? 'F' : g.letter });

/* ───────────────────────── reading and checking ───────────────────────── */

const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
export const newStepId = (): string => `s${Math.random().toString(36).slice(2, 9)}`;
const ID = /^[a-z0-9_-]{1,24}$/i;

/** A definition from anywhere (a file, the editor, the database), cleaned to its shape. Null when it is not one. */
export function readDefinition(raw: unknown): RubricDefinition | null {
  const r = raw as { steps?: unknown; bands?: unknown; minR?: unknown } | null;
  if (!r || typeof r !== 'object' || !Array.isArray(r.steps)) return null;
  const seen = new Set<string>();
  const steps: RubricStep[] = [];
  for (const x of r.steps.slice(0, MAX_STEPS) as Array<Record<string, unknown>>) {
    if (!x || typeof x !== 'object') continue;
    let id = typeof x.id === 'string' && ID.test(x.id) ? x.id : newStepId();
    while (seen.has(id) || id === '__proto__') id = newStepId();
    seen.add(id);
    const base = { id, label: text(x.label, 40), help: text(x.help, 200) };
    if (x.kind === 'score') {
      const d = Array.isArray(x.defs) ? x.defs : [];
      steps.push({ ...base, kind: 'score', defs: [text(d[0], 160), text(d[1], 160), text(d[2], 160)],
        weight: x.weight === 2 || x.weight === 3 ? x.weight : 1, zeroKills: x.zeroKills === true });
    } else if (x.kind === 'gate') {
      steps.push({ ...base, kind: 'gate', pass: text(x.pass, 60), fail: text(x.fail, 60) });
    } else if (x.kind === 'fact') {
      const options: FactOption[] = [];
      for (const o of (Array.isArray(x.options) ? x.options : []) as Array<Record<string, unknown>>) {
        const label = text(o?.label, 40);
        if (options.length < MAX_OPTIONS && (label === '' || !options.some((p) => p.label === label))) options.push({ label, cap: o?.cap === 'A' || o?.cap === 'B' ? o.cap : null });
      }
      steps.push({ ...base, kind: 'fact', options, required: x.required === true });
    }
  }
  const b = (r.bands ?? {}) as Record<string, unknown>;
  const pct = (v: unknown, or: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(100, Math.max(1, Math.round(v))) : or);
  return {
    steps,
    bands: { aplus: pct(b.aplus, DEFAULT_BANDS.aplus), a: pct(b.a, DEFAULT_BANDS.a), b: pct(b.b, DEFAULT_BANDS.b) },
    minR: typeof r.minR === 'number' && r.minR > 0 && r.minR <= 10 ? r.minR : null,
  };
}

/** What a rubric still needs before it can grade, in plain words, each with the step it is about. Empty: it can be saved. */
export function rubricProblems(name: string, d: RubricDefinition): Array<{ step: string | null; text: string }> {
  const out: Array<{ step: string | null; text: string }> = [];
  if (!name.trim()) out.push({ step: null, text: 'Give the rubric a name.' });
  if (!d.steps.some((s) => s.kind === 'score')) out.push({ step: null, text: 'Add at least one score step. The grade is made of points.' });
  const labels = new Map<string, number>();
  for (const s of d.steps) labels.set(s.label.toLowerCase(), (labels.get(s.label.toLowerCase()) ?? 0) + 1);
  d.steps.forEach((s, i) => {
    const at = s.label || `Step ${i + 1}`;
    if (!s.label) out.push({ step: s.id, text: `Step ${i + 1} needs a name.` });
    else if ((labels.get(s.label.toLowerCase()) ?? 0) > 1) out.push({ step: s.id, text: `Two steps are called "${s.label}".` });
    if (s.kind === 'score' && s.defs.some((x) => !x)) out.push({ step: s.id, text: `${at}: say what 2, 1 and 0 mean.` });
    if (s.kind === 'gate' && (!s.pass || !s.fail)) out.push({ step: s.id, text: `${at}: name the pass and the fail.` });
    if (s.kind === 'fact' && (s.options.length < 2 || s.options.some((o) => !o.label))) out.push({ step: s.id, text: `${at}: give at least two options, none empty.` });
  });
  if (!(d.bands.aplus > d.bands.a && d.bands.a > d.bands.b)) out.push({ step: null, text: 'The letters must go down: A+ above A, A above B.' });
  return out;
}

/** The answers a rubric knows, everything else dropped. */
export function cleanAnswers(d: RubricDefinition, raw: unknown): Answers {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const out: Answers = {};
  for (const s of d.steps) { const v = r[s.id] as Answer | undefined; if (answered(s, v)) out[s.id] = v!; }
  return out;
}

/** A trade's record, read back or built: the definition, its answers and their times. Null when it is not one. */
export function readRecord(raw: unknown): RubricRecord | null {
  let v = raw;
  if (typeof v === 'string') { try { v = JSON.parse(v); } catch { return null; } }
  const r = v as { name?: unknown; definition?: unknown; answers?: unknown; times?: unknown } | null;
  const definition = r && typeof r === 'object' ? readDefinition(r.definition) : null;
  if (!r || !definition) return null;
  const times: Record<string, number> = {};
  for (const [k, x] of Object.entries((r.times && typeof r.times === 'object' ? r.times : {}) as Record<string, unknown>)) {
    if (definition.steps.some((s) => s.id === k) && typeof x === 'number' && Number.isFinite(x) && x >= 0) times[k] = x;
  }
  return { name: text(r.name, 60) || 'Custom rubric', definition, answers: cleanAnswers(definition, r.answers), times };
}

/** What a step's answer reads as: "2 · Clean retest", "Pass · Above VWAP", "With the trend". */
export function answerText(s: RubricStep, a: Answer | undefined): string {
  if (!answered(s, a)) return 'Not answered';
  if (s.kind === 'score') return `${a} · ${s.defs[a as 0 | 1 | 2]}`;
  if (s.kind === 'gate') return a ? s.pass : s.fail;
  return String(a);
}

/** Two definitions that ask and grade the same: the wording counts, the ids do too (an answer is kept by id). */
export const sameDefinition = (a: RubricDefinition, b: RubricDefinition): boolean => JSON.stringify(readDefinition(a)) === JSON.stringify(readDefinition(b));

/** The lines a trade on a custom rubric carries in the written exports. */
export function customLines(t: { rubric_record?: RubricRecord | null; rubric_rev?: number | null; grade_letter?: string | null; planned_rr?: string | null; confidence_at_entry?: number | null; regrade?: string | null }): string[] {
  const r = t.rubric_record;
  if (!r) return ['- **Rubric:** a custom rubric, its answers not kept'];
  const g = gradeCustom(r.definition, r.answers, t.planned_rr);
  const letter = g.missing.length ? 'unfinished' : t.grade_letter === 'F' ? 'No trade' : t.grade_letter ?? g.letter;
  return [
    `- **Rubric:** ${r.name}${t.rubric_rev && t.rubric_rev > 1 ? ` (revision ${t.rubric_rev})` : ''} · ${g.total}/${g.max} → **${letter}**${g.stops.length || g.caps.length ? ` (${g.reason})` : ''}${t.regrade ? ` · re-graded ${t.regrade} (never counted)` : ''}`,
    ...r.definition.steps.map((s) => `  - ${s.label}: ${answerText(s, r.answers[s.id])}`),
    `- **Facts:** planned ${t.planned_rr ? `${t.planned_rr}R` : '—'} · confidence ${t.confidence_at_entry ?? '—'}/5`,
  ];
}

/* ───────────────────────── sharing ───────────────────────── */

export const RUBRIC_FILE = 'signature-rubric';
export interface RubricFile { type: typeof RUBRIC_FILE; version: 1; name: string; description: string; definition: RubricDefinition }
export const toFile = (r: Pick<CustomRubric, 'name' | 'description' | 'definition'>): RubricFile =>
  ({ type: RUBRIC_FILE, version: 1, name: r.name, description: r.description, definition: r.definition });
export function fromFile(raw: unknown): { ok: true; value: { name: string; description: string; definition: RubricDefinition } } | { ok: false; error: string } {
  const r = raw as Partial<RubricFile> | null;
  if (!r || typeof r !== 'object' || r.type !== RUBRIC_FILE) return { ok: false, error: 'That file is not a Signature rubric.' };
  const definition = readDefinition(r.definition);
  if (!definition) return { ok: false, error: 'The rubric in that file could not be read.' };
  const name = text(r.name, 60);
  const bad = rubricProblems(name, definition);
  if (bad.length) return { ok: false, error: `The rubric in that file is not finished: ${bad[0].text}` };
  return { ok: true, value: { name, description: text(r.description, 300), definition } };
}

/* ───────────────────────── starters ───────────────────────── */

const score = (id: string, label: string, d2: string, d1: string, d0: string, o: Partial<ScoreStep> = {}): ScoreStep =>
  ({ id, kind: 'score', label, help: '', defs: [d0, d1, d2], weight: 1, zeroKills: false, ...o });
const gate = (id: string, label: string, pass: string, fail: string, help = ''): GateStep => ({ id, kind: 'gate', label, help, pass, fail });
const fact = (id: string, label: string, options: Array<string | [string, Cap]>, required = true): FactStep =>
  ({ id, kind: 'fact', label, help: '', required, options: options.map((o) => (typeof o === 'string' ? { label: o, cap: null } : { label: o[0], cap: o[1] })) });

export interface Starter { id: string; name: string; about: string; definition: RubricDefinition }

/** Outlines to rewrite, not recommendations: common questions for each kind of setup. */
export const STARTERS: readonly Starter[] = [
  { id: 'blank', name: 'Blank', about: 'One empty score step.', definition: { steps: [{ id: 's1', kind: 'score', label: '', help: '', defs: ['', '', ''], weight: 1, zeroKills: false }], bands: { ...DEFAULT_BANDS }, minR: null } },
  {
    id: 'vwap', name: 'VWAP pullback', about: 'A trend, a return to VWAP, a reaction there.',
    definition: {
      steps: [
        gate('vwapside', 'Right side of VWAP', 'Price on my side', 'Price on the other side', 'Longs above VWAP, shorts below.'),
        score('trend', 'Trend', 'VWAP slopes my way, price held one side of it', 'Slight slope, or one cross', 'Flat VWAP, price crossing it', { zeroKills: true }),
        score('pullback', 'Pullback', 'Slow, small candles, on less volume', 'Mixed', 'Fast and heavy against me'),
        score('reaction', 'Reaction at VWAP', 'Clear rejection candle, closed my way', 'Touched, close undecided', 'Closed through VWAP', { zeroKills: true }),
        score('room', 'Room to the target', 'Nothing in the way', 'One level in the way', 'A level right in front'),
        fact('touch', 'Which touch', ['First', 'Second', ['Third or later', 'B']]),
      ], bands: { ...DEFAULT_BANDS }, minR: 1.5,
    },
  },
  {
    id: 'orb', name: 'Opening range breakout', about: 'A range from the open, a break, a hold.',
    definition: {
      steps: [
        gate('range', 'Range is complete', 'Closed', 'Still forming', 'The opening range you use has finished.'),
        score('size', 'Range size', 'Normal for this market', 'A little wide or tight', 'Far too wide or too tight'),
        score('break', 'Break', 'Strong close outside the range', 'Weak close outside', 'Only a wick outside', { zeroKills: true }),
        score('volume', 'Volume on the break', 'Clearly above the bars before', 'About the same', 'Lower'),
        score('context', 'Higher timeframe', 'Agrees', 'Neutral', 'Against'),
        fact('entry', 'Entry', ['On the break', 'On the retest']),
      ], bands: { ...DEFAULT_BANDS }, minR: 1.5,
    },
  },
  {
    id: 'trend', name: 'Trend pullback', about: 'A trend, a pullback to a level, a turn.',
    definition: {
      steps: [
        score('structure', 'Structure', 'Clean higher highs and lows, or the reverse', 'Trend, but choppy', 'No clear trend', { weight: 2, zeroKills: true }),
        score('level', 'Level', 'A level I marked before', 'A level I see now', 'No level', { zeroKills: true }),
        score('turn', 'Turn', 'Lower timeframe broke back my way', 'First sign only', 'No sign yet'),
        score('target', 'Target', 'Obvious and not reached yet', 'Partly reached', 'Not clear'),
        fact('age', 'Age of the trend', ['Early', 'Middle', ['Late', 'B']]),
      ], bands: { ...DEFAULT_BANDS }, minR: 2,
    },
  },
];
