'use client';

import { usePreferences } from '@/components/shell/PreferencesProvider';
import { openTrade } from '@/components/trade/openTrade';
import { signed } from '@/lib/signed';
import { FORM_LENGTH, type RecentFormData } from '@/lib/recentForm';

/**
 * The last trades as squares (lib/recentForm), oldest to newest: filled when every rule was kept, an open amber
 * square when one was broken. Tap one to open the trade; the result is in its name on hover, never in its colour.
 */
export function RecentForm({ form, size = 11 }: { form: RecentFormData; size?: number }) {
  const { prefs } = usePreferences();
  const empty = Math.max(0, FORM_LENGTH - form.squares.length);
  return (
    <div className="grid gap-[3px]" style={{ gridTemplateColumns: `repeat(${FORM_LENGTH}, minmax(0, ${size}px))` }} data-recent-form={form.squares.length}>
      {form.squares.map((s) => {
        const when = s.day ? new Date(`${s.day}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : 'Undated';
        const what = s.broke.length ? `broke ${s.broke.join(', ')}` : 'every rule kept';
        const label = `${when} · ${s.setup} · ${what}${s.r == null ? '' : ` · ${signed(s.r, 2)}R`}`;
        return (
          <button key={s.id} type="button" onClick={() => openTrade(s.id, prefs.openTradeIn)} title={label} aria-label={label}
            data-form={s.broke.length ? 'broke' : 'kept'} className="aspect-square rounded-[3.5px] transition-transform hover:scale-125"
            style={s.broke.length
              ? { border: '1.5px solid rgb(var(--amber))' }
              : { background: 'rgb(var(--accent) / 0.85)' }} />
        );
      })}
      {Array.from({ length: empty }, (_, i) => <span key={i} aria-hidden className="aspect-square rounded-[3.5px]" style={{ background: 'var(--glass-fill-strong)' }} />)}
    </div>
  );
}
