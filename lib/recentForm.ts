/**
 * Recent form: the last trades as squares, coloured by whether your rules were kept — not by what they made. A
 * losing trade by the rules is good form; a winning one that broke them is not. Pure: the caller says what each
 * trade broke (lib/review brokenFor, or the stats engine's own breaks).
 */
export const FORM_LENGTH = 20;

export interface FormSquare { id: string; day: string | null; setup: string; r: number | null; broke: string[] }
export interface RecentFormData { squares: FormSquare[]; kept: number }

export interface FormTrade { id: string; date: string; created_at: string; undated?: unknown; setup_type: string; r_multiple: number | null }

/** The newest `length` trades, oldest first, each with the rules it broke. */
export function recentForm<T extends FormTrade>(trades: readonly T[], brokeOf: (t: T) => string[], length = FORM_LENGTH): RecentFormData {
  const squares = [...trades]
    .sort((a, b) => a.date.localeCompare(b.date) || a.created_at.localeCompare(b.created_at))
    .slice(-length)
    .map((t) => ({ id: t.id, day: t.undated ? null : t.date.slice(0, 10), setup: t.setup_type, r: t.r_multiple, broke: brokeOf(t) }));
  return { squares, kept: squares.filter((s) => !s.broke.length).length };
}
