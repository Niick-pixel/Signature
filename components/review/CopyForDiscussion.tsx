'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { BarButton } from '@/components/ui/BarButton';

/**
 * Copy for discussion (lib/discussion, /api/discussion): the text goes on the
 * clipboard and nowhere else. You choose where to paste it.
 */
export type CopyState = { at: 'idle' } | { at: 'copying' } | { at: 'copied'; trades: number; chars: number } | { at: 'failed'; why: string };

/** Puts text on the clipboard; where the browser refuses (no focus, no permission), the old way through a hidden text box. */
export async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* fall back below */ }
  try {
    const box = document.createElement('textarea');
    box.value = text; box.setAttribute('readonly', ''); box.style.position = 'fixed'; box.style.opacity = '0';
    document.body.appendChild(box); box.select();
    const ok = document.execCommand('copy');
    box.remove();
    return ok;
  } catch { return false; }
}

/** Fetches the text, copies it, and says so for a few seconds. */
export function useCopyDiscussion(body: () => object) {
  const [state, setState] = useState<CopyState>({ at: 'idle' });
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const settle = (s: CopyState) => {
    setState(s);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setState({ at: 'idle' }), s.at === 'failed' ? 5000 : 3200);
  };
  const copy = useCallback(async () => {
    setState({ at: 'copying' });
    try {
      const res = await fetch('/api/discussion', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body()) });
      const j = await res.json() as { text?: string; trades?: number; error?: string };
      if (!res.ok || !j.text) return settle({ at: 'failed', why: j.error ?? 'Nothing came back to copy.' });
      if (!(await copyText(j.text))) return settle({ at: 'failed', why: 'The clipboard said no. Try again with the window in front.' });
      settle({ at: 'copied', trades: j.trades ?? 0, chars: j.text.length });
    } catch {
      settle({ at: 'failed', why: 'Could not build the text.' });
    }
  }, [body]);
  return { state, copy };
}

/** The label a copy button wears while it works and just after. */
export function copyLabel(s: CopyState, idle: string): string {
  if (s.at === 'copying') return 'Copying…';
  if (s.at === 'copied') return `Copied · ${s.trades} trade${s.trades === 1 ? '' : 's'}`;
  if (s.at === 'failed') return 'Could not copy';
  return idle;
}

/** The weekly report's button: the week as it reads on screen, your paragraph included even before it has saved. */
export function CopyWeekForDiscussion({ week, note }: { week: string; note: string }) {
  const latest = useRef(note);
  useEffect(() => { latest.current = note; }, [note]);
  const body = useCallback(() => ({ week, note: latest.current }), [week]);
  const { state, copy } = useCopyDiscussion(body);
  return (
    <BarButton kind="action" onClick={() => void copy()} data-copy-discussion={state.at}
      title={state.at === 'failed' ? state.why
        : 'The week as a short message: numbers, rules, every trade in a line with what you wrote, your notes, and what to talk about. On the clipboard only: paste it into a Claude chat yourself.'}>
      {copyLabel(state, 'Copy for discussion')}
    </BarButton>
  );
}
