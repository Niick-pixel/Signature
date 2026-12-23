/**
 * "Log it" on an imported execution: what the platform already knows, handed to the next New trade. Facts only —
 * never the outcome, the grade or anything else that is yours to answer. Kept for that one form (sessionStorage).
 */
export interface FromExecution { date: string; instrument: string; direction: 'Long' | 'Short'; contracts: string; pnl: string | null }

const KEY = 'signature:from-execution';

export function writeExecution(e: FromExecution): void {
  try { window.sessionStorage.setItem(KEY, JSON.stringify(e)); } catch { /* storage unavailable: the form opens empty */ }
}

export function parseExecution(raw: string | null): FromExecution | null {
  try {
    const e = raw ? JSON.parse(raw) as FromExecution : null;
    return e && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(e.date) && (e.direction === 'Long' || e.direction === 'Short') ? e : null;
  } catch { return null; }
}

export function readExecution(): FromExecution | null {
  try { return parseExecution(window.sessionStorage.getItem(KEY)); } catch { return null; }
}

/** For the very next form only: cleared once that form has mounted. */
export function clearExecution(): void {
  try { window.sessionStorage.removeItem(KEY); } catch { /* fine */ }
}
