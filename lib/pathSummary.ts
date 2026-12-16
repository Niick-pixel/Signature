import { activeStep, bannerText, heldCommitments, type HeldCommitment, type PathMode, type StepView } from './path';

/** What the banner, the check-in and the trade form need — small enough to fetch anywhere. */
export interface PathSummary {
  banner: string;
  total: number;
  step: { id: string; title: string; index: number; headline: string; nextAction: string } | null;
  held: HeldCommitment[];
  /** The main path's name, when it is not the trading one's default (056). */
  name?: string;
  /** Signature Grade's own sample, beside the step's counter (lib/decision v2SampleCount). */
  v2?: { n: number; target: number; pending?: number; edited?: number };
}

/**
 * `views` is the main path (the banner follows it). `heldFrom`, when given, is every step on every path:
 * a promise made on any path holds, so the trade form warns about all of them.
 */
export function summarise(views: StepView[], v2?: { n: number; target: number; pending?: number; edited?: number },
  opts: { heldFrom?: StepView[]; mode?: PathMode; name?: string } = {}): PathSummary {
  const a = activeStep(views);
  return {
    ...(v2 ? { v2 } : {}),
    ...(opts.name ? { name: opts.name } : {}),
    banner: bannerText(views, opts.mode),
    total: views.length,
    step: a ? { id: a.id, title: a.title, index: views.indexOf(a) + 1, headline: a.headline, nextAction: a.nextAction } : null,
    held: heldCommitments(opts.heldFrom ?? views),
  };
}
