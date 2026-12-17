/**
 * The Path editor's words (components/path/PathEditor). Pure.
 *
 * Each step is set up in the order you would think it through: what it is, how you will know it is done,
 * and what you promise while you are on it. These say each criterion back as a sentence, suggest a name
 * for one left unnamed, and point out what a step still lacks — as hints, never a block.
 */
import { CRITERION_KIND_LABEL, METRIC_LABEL, OP_LABEL, withUnit, type Criterion, type CriterionKind } from './path';

/** The four ways a step can be measured, in the order the editor offers them, each said plainly. */
export const KIND_ORDER: readonly CriterionKind[] = ['auto', 'number', 'checklist', 'manual'];
export const KIND_HELP: Record<CriterionKind, { title: string; blurb: string; example: string }> = {
  auto: { title: CRITERION_KIND_LABEL.auto, blurb: 'Counted from the trades you log — nothing to update by hand.', example: '50 backtest trades graded before the outcome' },
  number: { title: CRITERION_KIND_LABEL.number, blurb: 'A number you update yourself, with + and −. Every change is kept.', example: '$18,000 saved · 100 hours studied' },
  checklist: { title: CRITERION_KIND_LABEL.checklist, blurb: 'A few things, each ticked off on its own.', example: 'Read the rules · Set up the platform · Pass the quiz' },
  manual: { title: CRITERION_KIND_LABEL.manual, blurb: 'One thing you confirm yourself — with a note or a screenshot if you like.', example: 'Passed the demo evaluation' },
};

const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const num = (v: number | undefined) => (v == null || !Number.isFinite(v) ? 0 : v);

/** What the trades are narrowed to, in a few words ("Backtest · A+, A · graded before outcome"). */
export function filterWords(c: Criterion, accountLabel: (v: string) => string = (v) => v): string {
  const f = c.filter ?? {};
  const parts: string[] = [];
  if (f.accounts?.length) parts.push(f.accounts.map(accountLabel).join(', '));
  if (f.grades?.length) parts.push(`grade ${f.grades.join(', ')}`);
  if (f.rubric === 'current') parts.push('current rubric');
  if (f.preGraded) parts.push('graded before outcome');
  if (f.followed) parts.push('rules followed');
  if (f.since === 'step_start') parts.push('since this step began');
  return parts.join(' · ');
}

/** The criterion said back as one sentence: what has to be true for it to be met. */
export function criterionSentence(c: Criterion, accountLabel?: (v: string) => string): string {
  switch (c.kind) {
    case 'auto': {
      const metric = METRIC_LABEL[c.metric ?? 'count'];
      const from = filterWords(c, accountLabel);
      return `${metric} ${OP_LABEL[c.op ?? '>=']} ${num(c.target)}${from ? `, counting ${from}` : ', counting every trade'}`;
    }
    case 'number':
      return `From ${withUnit(num(c.start), c.unit)} to ${OP_LABEL[c.op ?? '>=']} ${withUnit(num(c.target), c.unit)}, ${withUnit(c.step ?? 1, c.unit)} a tap`;
    case 'checklist': {
      const n = (c.items ?? []).filter((i) => i.text.trim()).length;
      return n ? `All ${n} item${n === 1 ? '' : 's'} ticked` : 'No items yet';
    }
    default:
      return c.proof === 'screenshot_or_note' ? 'You tick it, with a screenshot or a note'
        : c.proof === 'note' ? 'You tick it, with a note' : 'You tick it';
  }
}

/** A name for a criterion left unnamed, from what it measures. */
export function suggestLabel(c: Criterion): string {
  switch (c.kind) {
    case 'auto': {
      const t = num(c.target);
      const f = c.filter ?? {};
      const what = c.metric === 'count' || !c.metric
        ? `${t} ${f.accounts?.length === 1 ? `${f.accounts[0]} ` : ''}trade${t === 1 ? '' : 's'}${f.preGraded ? ' graded before the outcome' : ''}`
        : `${lower(METRIC_LABEL[c.metric])} ${OP_LABEL[c.op ?? '>=']} ${t}`;
      return what.charAt(0).toUpperCase() + what.slice(1);
    }
    case 'number': return c.unit ? `${withUnit(num(c.target), c.unit)}` : `Reach ${num(c.target)}`;
    case 'checklist': return 'Checklist';
    default: return 'Done';
  }
}

export interface StepDraftLike { title: string; criteria: Criterion[] }

/** What a step still lacks, in a few words each. Hints only: the path saves either way. */
export function stepHints(s: StepDraftLike): string[] {
  const out: string[] = [];
  if (!s.title.trim()) out.push('No name yet');
  if (!s.criteria.length) out.push('Nothing measures it: only “Mark done” finishes it');
  for (const c of s.criteria) {
    if (c.kind === 'checklist' && !(c.items ?? []).some((i) => i.text.trim())) out.push('A checklist with no items');
    if (c.kind === 'number' && num(c.start) === num(c.target)) out.push('A number that starts at its target');
  }
  return out;
}

/** A step in the outline: its measures in a few words ("50 trades · a checklist"). */
export function stepSummary(s: StepDraftLike): string {
  if (!s.criteria.length) return 'Marked done by hand';
  return s.criteria.map((c) => (c.label.trim() || suggestLabel(c))).join(' · ');
}
