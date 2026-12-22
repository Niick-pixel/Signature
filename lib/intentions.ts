/**
 * The morning's intentions as chips: tapped, they are written into the day's one line ("Today I'm working on…"),
 * joined with a dot, beside anything typed there. Nothing new is stored, and nothing is ever enforced.
 */
export const INTENTIONS = ['Stop after two losses', 'One trade, then done', 'Wait for confirmation', 'Let it reach the target', 'No trade to win it back', 'Log it right after'] as const;

const parts = (line: string) => line.split(' · ').map((x) => x.trim()).filter(Boolean);
export const hasIntention = (line: string, chip: string): boolean => parts(line).includes(chip);
/** The line with the chip added at the end, or taken out. */
export const toggleIntention = (line: string, chip: string): string =>
  (hasIntention(line, chip) ? parts(line).filter((x) => x !== chip) : [...parts(line), chip]).join(' · ');
