/** Where a new rubric can begin: the outlines in lib/customRubric, and an editable copy of Signature Grade. */
import { ROWS } from './decision';
import { DEFAULT_BANDS, STARTERS, type RubricDefinition, type Starter } from './customRubric';

/**
 * Signature Grade as steps of your own: the same gap gate, four rows, bands and lowest planned R. Its caps that
 * read the replay-day plan or the direction become plain questions here.
 */
const signatureCopy: RubricDefinition = {
  steps: [
    { id: 'gap', kind: 'gate', label: 'Singular gap', help: 'One gap in the leg.', pass: 'One gap', fail: 'More than one' },
    ...ROWS.map((r) => ({ id: r.key, kind: 'score' as const, label: r.label, help: '', defs: [r.defs[0], r.defs[1], r.defs[2]] as [string, string, string], weight: 1 as const, zeroKills: true })),
    { id: 'scenario', kind: 'fact', label: 'Scenario', help: '', required: true, options: [{ label: 'With the bias', cap: null }, { label: 'Against the bias', cap: 'B' }, { label: 'Unplanned', cap: 'B' }] },
    { id: 'leg', kind: 'fact', label: 'Leg location', help: 'Buying in discount or selling in premium is the good side.', required: true, options: [{ label: 'Good side', cap: null }, { label: 'EQ', cap: null }, { label: 'Wrong side', cap: 'B' }] },
  ],
  bands: { ...DEFAULT_BANDS }, minR: 1.5,
};

export const ALL_STARTERS: readonly Starter[] = [...STARTERS, { id: 'signature', name: 'Copy of Signature Grade', about: 'The iFVG model as steps you can change.', definition: signatureCopy }];
