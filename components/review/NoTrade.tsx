'use client';

import { useCallback, useEffect, useState } from 'react';
import { Choice } from '@/components/ui/Choice';
import { Input } from '@/components/ui/Field';
import { JOURNAL_CHANGED } from '@/lib/freshness';
import { NO_TRADE_REASONS, type NoTradeDay, type NoTradeReason } from '@/lib/noTrade';

interface State { entry: NoTradeDay | null; traded: boolean; planned: boolean }

/**
 * A day with no trade, logged on purpose: tap why, and it is saved; a line of your own is optional. On the day's
 * page, and small in the Today panel (`compact`: closed until you open it). A traded day shows nothing, unless it
 * was marked first and traded after: then it says so.
 */
export function NoTrade({ day, compact = false }: { day: string; compact?: boolean }) {
  const [s, setS] = useState<State | null>(null);
  const [note, setNote] = useState('');
  const [asking, setAsking] = useState(!compact);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    fetch(`/api/no-trade?day=${day}`).then((r) => (r.ok ? r.json() : null)).then((d: State | null) => {
      if (!d) return;
      setS(d);
      // Not while it is being typed in.
      if (!(document.activeElement as HTMLElement | null)?.closest('[data-no-trade-note]')) setNote(d.entry?.note ?? '');
    }).catch(() => {});
  }, [day]);
  useEffect(() => {
    load();
    window.addEventListener(JOURNAL_CHANGED, load);
    return () => window.removeEventListener(JOURNAL_CHANGED, load);
  }, [load]);

  if (!s || (s.traded && !s.entry)) return null;
  const save = async (reason: string) => {
    setError(null);
    const r = await fetch('/api/no-trade', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ day, reason, note }) });
    const j = await r.json().catch(() => ({})) as { entry?: NoTradeDay; error?: string };
    if (!r.ok || !j.entry) { setError(j.error ?? 'Not saved.'); return; }
    setS({ ...s, entry: j.entry });
  };
  const remove = async () => { await fetch(`/api/no-trade?day=${day}`, { method: 'DELETE' }); setS({ ...s, entry: null }); setNote(''); setAsking(!compact); };
  const faint = { color: 'var(--text-faint)' };
  const undo = <button type="button" onClick={() => void remove()} className="text-[11.5px] underline underline-offset-2" style={faint} data-no-trade-remove>Remove</button>;

  if (s.entry && s.traded) return (
    <p className="text-[12px] leading-snug" style={{ color: 'var(--text-dim)' }} data-no-trade="traded">
      Marked as a no-trade day ({s.entry.reason.toLowerCase()}), and then traded. The day counts as traded. {undo}
    </p>
  );
  if (compact && s.entry) return (
    <p className="leading-snug" style={{ color: 'var(--text-dim)' }} data-no-trade="saved">No trade today: {s.entry.reason.toLowerCase()}{s.planned ? ', as planned' : ''}. {undo}</p>
  );
  if (compact && !asking) return (
    <button type="button" onClick={() => setAsking(true)} className="bar-ctl" data-bar="action" data-no-trade="open">Log a no-trade day</button>
  );
  return (
    <div data-no-trade={s.entry ? 'saved' : 'ask'}>
      <div className={compact ? 'mb-1.5' : 'mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1'}>
        <h3 className={compact ? 'text-[12px] font-medium' : 'text-[14px] font-medium'}>{s.entry ? 'No trade on this day' : 'Took nothing? Tap why'}</h3>
        {!compact && <span className="text-[12px]" style={faint}>{s.planned ? 'Your plan that morning said no trade.' : s.entry ? 'Saved. It is in no statistic.' : 'Saved as soon as you tap.'}</span>}
      </div>
      <Choice<NoTradeReason> name="Why no trade" value={(s.entry?.reason ?? null) as NoTradeReason | null} options={NO_TRADE_REASONS}
        onChange={(r) => { if (r) void save(r); else void remove(); }} />
      {s.entry && (
        <div className="mt-3 flex items-center gap-3" data-no-trade-note>
          <div className="min-w-0 flex-1">
            <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="A line about it, if there is one" aria-label="A line about the no-trade day"
              onBlur={() => { if (s.entry && note.trim() !== (s.entry.note ?? '')) void save(s.entry.reason); }}
              onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
          </div>
          {undo}
        </div>
      )}
      {error && <p className="mt-2 text-[12px]" style={{ color: 'rgb(var(--outcome-loss))' }}>{error}</p>}
    </div>
  );
}
