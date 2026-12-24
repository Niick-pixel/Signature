'use client';

/**
 * What the two Step 1 forms share: Signature Grade's (DecisionFlow) and a custom rubric's (CustomDecide).
 * The header strip, the clock, a scored row, the buttons, the closing dialog and the charts.
 */

import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ShotSlots, type SlotFiles } from './ShotSlots';
import { SessionTally } from './SessionTally';
import { PathBanner } from '@/components/path/PathBanner';
import { TRADE_SAVED } from '@/components/review/SavedNotice';
import { press, spring } from '@/lib/motion';
import { INSTRUMENTS, SESSIONS, SHOT_SLOTS, accountLabel, type Account } from '@/lib/domain';

export const LAST_ACCOUNT_KEY = 'signature.lastAccount';
export const LAST_INSTRUMENT_KEY = 'signature.lastInstrument';
export const ACCOUNTS: readonly Account[] = ['Backtest (FX Replay)', 'Demo', 'Live', 'Eval', 'Funded'];
/** The account a trade from an imported execution opens on: the last one used, but never the backtests — it was really traded. */
export const executionAccount = (last: string | null | undefined): Account =>
  (last !== ACCOUNTS[0] && (ACCOUNTS as readonly string[]).includes(last ?? '') ? last as Account : 'Live');
export const faint = { color: 'var(--text-faint)' } as const;
export const dim = { color: 'var(--text-dim)' } as const;
export const read = (k: string) => { try { return window.localStorage.getItem(k); } catch { return null; } };
export const write = (k: string, v: string) => { try { window.localStorage.setItem(k, v); } catch { /* fine */ } };
export const pad = (n: number) => String(n).padStart(2, '0');
export const localNow = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
export const CONFIDENCES = ['1', '2', '3', '4', '5'] as const;
/* Answers carry their meaning in colour, as the old form did: 'r g b' triples for Segmented's accentFor. */
export const WIN = 'var(--outcome-win)';
export const LOSS = 'var(--outcome-loss)';
export const NEUTRAL = 'var(--outcome-neutral)';
export const CAUTION = 'var(--grade-b)';
export const directionTone = (d: string) => (d === 'Long' ? WIN : LOSS);
export const confidenceTone = (c: string) => (Number(c) <= 2 ? LOSS : c === '3' ? CAUTION : WIN);

export const LETTER_TONE: Record<string, string> = { 'A+': 'rgb(var(--grade-aplus))', A: 'rgb(var(--grade-a))', B: 'rgb(var(--grade-b))', 'No trade': 'rgb(var(--grade-f))' };


export type Keep = { account: Account; instrument: string; session: string };
export const noop = () => {};

export function HeaderStrip({ backtest, replay, context }: { backtest: boolean; replay?: React.ReactNode; context?: React.ReactNode }) {
  return (
    <div className="mb-3 mt-1.5 flex min-h-[1.75rem] flex-wrap items-center gap-2" data-header-strip>
      {replay}
      {backtest && <SessionTally inline />}
      <PathBanner compact />
      {context && <div className="ml-auto flex flex-wrap items-center justify-end gap-2" data-setup-context>{context}</div>}
    </div>
  );
}

/**
 * Account, instrument and session: one tap each, in a row beside the strip under the title — they are carried
 * from the last trade and rarely change, so they take one line instead of three fields. `readOnly`: Step 1 locked.
 */
export function SetupContext({ account, instrument, session, onAccount, onInstrument, onSession, readOnly = false, accountOnly = false }: {
  account: string; instrument: string; session: string;
  onAccount?: (v: Account) => void; onInstrument?: (v: string) => void; onSession?: (v: string) => void; readOnly?: boolean;
  /** Step 2: the account alone (a trade saved on the wrong account is put right there). */
  accountOnly?: boolean;
}) {
  const group = (label: string, title: string, options: readonly string[], value: string, on: ((v: string) => void) | undefined, labelFor?: (v: string) => string, data?: string) => (
    <div role="radiogroup" aria-label={label} title={title} data-context={data}
      className="glass flex items-center gap-0.5 rounded-full p-0.5 text-[11.5px]">
      {options.map((o) => {
        const on2 = o === value;
        return (
          <motion.button key={o} type="button" role="radio" aria-checked={on2} data-option={o} disabled={readOnly && !on2}
            onClick={() => !readOnly && on?.(o)} whileTap={readOnly ? undefined : press} transition={spring}
            className="whitespace-nowrap rounded-full px-2.5 py-1 font-medium disabled:cursor-default"
            style={on2 ? { background: 'rgb(var(--accent) / 0.14)', color: 'rgb(var(--accent))', boxShadow: 'inset 0 0 0 1px rgb(var(--accent) / 0.35)' } : { color: readOnly ? 'var(--text-faint)' : 'var(--text-dim)', opacity: readOnly ? 0.55 : 1 }}>
            {labelFor ? labelFor(o) : o}
          </motion.button>
        );
      })}
    </div>
  );
  return (
    <>
      {group('Account', 'Account — remembered from the last trade. The clock runs on accounts set to Timed decision (Settings → Trades).', ACCOUNTS, account, onAccount as ((v: string) => void) | undefined, accountLabel, 'account')}
      {!accountOnly && group('Instrument', 'Instrument', INSTRUMENTS, instrument, onInstrument, undefined, 'instrument')}
      {!accountOnly && group('Session', 'Session — NY AM by default; Save & next carries the replay’s session over.', SESSIONS, session, onSession, undefined, 'session')}
    </>
  );
}

export function Key({ k }: { k: string }) {
  return <span className="rounded-[5px] border px-1 py-px text-[9.5px] font-medium tabular-nums" style={{ borderColor: 'var(--glass-stroke)', color: 'var(--text-faint)' }}>{k}</span>;
}

/**
 * The time, once a second, on the seconds of a clock that began at `from`. The form read it ten times a second, and drew
 * the whole window again each time; the ring also began its own movement again each time, and so stood still.
 */
export function useSeconds(from: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    let id = 0;
    const tick = () => { const n = Date.now(); setNow(n); id = window.setTimeout(tick, 1004 - ((((n - from) % 1000) + 1000) % 1000)); };
    tick();
    return () => window.clearTimeout(id);
  }, [from]);
  return now;
}

export function Timer({ timed, left, elapsed, limit, tone, expired, over }: {
  timed: boolean; left: number; elapsed: number; limit: number; tone: 'calm' | 'amber' | 'red'; expired: boolean; over: number;
}) {
  const color = !timed ? 'var(--text-dim)' : expired || tone === 'red' ? 'rgb(var(--grade-f))' : tone === 'amber' ? 'rgb(var(--grade-b))' : 'var(--text)';
  // Where it will be a second from now: the ring takes that second to get there, in small steps.
  const share = timed ? Math.max(0, Math.ceil(left) - 1) / limit : 1;
  const R = 26; const C = 2 * Math.PI * R;
  return (
    <div className="flex items-center gap-2.5" data-timer={timed ? (expired ? 'expired' : tone) : 'untimed'}>
      <div className="relative size-[64px]">
        <svg viewBox="0 0 64 64" className="size-full -rotate-90" aria-hidden>
          <circle cx="32" cy="32" r={R} fill="none" stroke={expired ? 'rgb(var(--grade-f) / 0.35)' : 'var(--glass-stroke)'} strokeWidth="5" />
          {timed && !expired && <circle cx="32" cy="32" r={R} fill="none" stroke={color} strokeWidth="5" strokeLinecap="round" strokeDasharray={`${share * C} ${C}`} style={{ transition: 'stroke-dasharray 1s steps(4, end), stroke 200ms' }} />}
        </svg>
        <span className={`absolute inset-0 grid place-items-center font-semibold tabular-nums ${expired ? 'text-[18px]' : 'text-[24px]'}`} style={{ color }} data-seconds>
          {timed ? (expired ? `+${Math.floor(over)}` : Math.ceil(left)) : Math.floor(elapsed)}
        </span>
      </div>
      <span className="text-[10.5px] leading-tight" style={{ color: expired ? 'rgb(var(--grade-f))' : 'var(--text-faint)' }}>
        {timed ? (expired ? <>over<br />time</> : <>seconds<br />to decide</>) : <>untimed<br />elapsed</>}
      </span>
    </div>
  );
}

export function RubricRow({ row, value, focused, late, onFocus, onPick, flash = false, readOnly = false, note }: {
  row: { key: string; label: string; defs: Record<0 | 1 | 2, string> }; value: 0 | 1 | 2 | null; focused: boolean; late: boolean; onFocus: () => void; onPick: (v: 0 | 1 | 2) => void;
  flash?: boolean; readOnly?: boolean;
  /** A word at the end of the title: "counts double". Custom rubrics only. */
  note?: string;
}) {
  const required = value == null && !readOnly;
  const tone = (v: 0 | 1 | 2) => (v === 2 ? 'rgb(var(--grade-a))' : v === 1 ? 'rgb(var(--grade-b))' : 'rgb(var(--grade-f))');
  return (
    <div data-row={row.key} data-focused={focused || undefined} data-score={value ?? ''}
      className={`rounded-[calc(16px*var(--rk))] border p-2.5 transition-colors ${flash ? 'need-flash' : ''}`}
      style={{ borderColor: focused ? 'rgb(var(--accent) / 0.6)' : 'var(--glass-stroke)', background: 'var(--glass-fill)', boxShadow: focused ? '0 0 0 1px rgb(var(--accent) / 0.25)' : undefined }}>
      <div className="mb-1.5 flex cursor-pointer items-center justify-between px-1" onClick={onFocus} title="Focus this row for the 0 / 1 / 2 keys">
        <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.08em]" style={{ color: focused || required ? 'rgb(var(--accent))' : 'var(--text-faint)' }}>
          {required && <span aria-hidden className="size-1.5 rounded-full" style={{ background: 'rgb(var(--accent))' }} />}
          {row.label}
          {required && <span className="normal-case tracking-normal font-medium opacity-75">· required</span>}
        </span>
        <span className="text-[10px]" style={faint}>{late ? 'scored after the clock' : focused ? 'press 2 · 1 · 0' : note ?? ''}</span>
      </div>
      <div className={`grid grid-cols-3 gap-2 rounded-[calc(12px*var(--rk))] ${required ? 'need-glow' : ''}`}>
        {([2, 1, 0] as const).map((v) => {
          const on = value === v;
          return (
            <button key={v} type="button" onClick={() => onPick(v)} aria-pressed={on} data-pick={v} disabled={readOnly && !on}
              className="flex h-full min-h-[4.25rem] flex-col justify-start rounded-[calc(12px*var(--rk))] border px-3 py-2 text-left transition-colors"
              style={{ borderColor: on ? tone(v) : 'var(--glass-stroke)', background: on ? `color-mix(in srgb, ${tone(v)} 14%, transparent)` : 'transparent' }}>
              <span className="block text-[15px] font-semibold tabular-nums" style={{ color: on ? tone(v) : 'var(--text-dim)' }}>{v}</span>
              <span className="block mt-0.5 text-[11.5px] leading-snug" style={{ color: on ? 'var(--text)' : 'var(--text-faint)' }}>{row.defs[v]}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function DecideButton({ label, k, tone, disabled, onClick, data }: { label: string; k: string; tone: 'win' | 'dim'; disabled: boolean; onClick: () => void; data: string }) {
  return (
    <motion.button type="button" onClick={onClick} disabled={disabled} whileTap={press} transition={spring} data-decide-button={data}
      className="flex items-center justify-center gap-2 rounded-[calc(16px*var(--rk))] px-4 py-3 text-[15px] font-semibold disabled:opacity-40"
      style={tone === 'win'
        ? { background: 'rgb(var(--accent))', color: 'var(--on-accent)', boxShadow: '0 8px 22px -10px rgb(var(--accent) / 0.8)' }
        : { background: 'var(--glass-fill-strong)', color: 'var(--text)', border: '1px solid var(--glass-stroke)' }}>
      {label}<span className="rounded-[5px] border px-1 text-[10px] font-medium opacity-70" style={{ borderColor: 'currentColor' }}>{k}</span>
    </motion.button>
  );
}

export function FreshButton({ onClick }: { onClick: () => void }) {
  return (
    <motion.button type="button" onClick={onClick} whileTap={press} transition={spring} data-start-fresh title="Start fresh — clear the answers and restart the clock" aria-label="Start fresh"
      className="flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12px]"
      style={{ borderColor: 'var(--glass-stroke)', background: 'var(--glass-fill)', color: 'var(--text-dim)' }}>
      <svg width="11" height="11" viewBox="0 0 12 12" fill="none" aria-hidden><path d="M2 6a4 4 0 1 0 1.2-2.85M2 1.8v2.4h2.4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
      Start fresh
    </motion.button>
  );
}

export function CloseButton({ onClick, title }: { onClick: () => void; title: string }) {
  return (
    <motion.button type="button" onClick={onClick} whileTap={press} transition={spring} data-close title={title} aria-label="Close"
      className="flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12px]"
      style={{ borderColor: 'var(--glass-stroke)', background: 'var(--glass-fill)', color: 'var(--text-dim)' }}>
      Close
      <svg width="9" height="9" viewBox="0 0 10 10" aria-hidden><path d="M1.5 1.5l7 7M8.5 1.5l-7 7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
    </motion.button>
  );
}

interface CloseAction { label: string; onClick: () => void; data: string; primary?: boolean; danger?: boolean }

/**
 * "Save it?" before the window closes. Enter takes the first action, Esc
 * goes back to the form. Drawn over the whole window, so it is never
 * clipped by the card.
 */
export function CloseDialog({ open, title, body, actions, onCancel }: {
  open: boolean; title: string; body: string; actions: CloseAction[]; onCancel: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onCancel(); }
      else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); actions[0]?.onClick(); }
      else if (e.key.length === 1) e.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, actions, onCancel]);
  return (
    <AnimatePresence>
      {open && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}
          className="fixed inset-0 z-[90] grid place-items-center p-4" style={{ background: 'rgb(0 0 0 / 0.28)' }}
          onMouseDown={(e) => { if (e.target === e.currentTarget) onCancel(); }} data-no-drag>
          <motion.div role="alertdialog" aria-label={title} data-close-dialog initial={{ opacity: 0, y: 10, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={spring}
            className="w-full max-w-[26rem] rounded-[calc(22px*var(--rk))] border p-5"
            style={{ background: 'var(--bg-raised)', borderColor: 'var(--glass-stroke)', boxShadow: 'var(--shadow-panel)' }}>
            <h2 className="text-[16px] font-semibold">{title}</h2>
            <p className="mt-1.5 text-[12.5px] leading-relaxed" style={{ color: 'var(--text-dim)' }}>{body}</p>
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              {actions.map((a, i) => (
                <button key={a.data} type="button" onClick={a.onClick} data-close-action={a.data} autoFocus={i === 0}
                  className="rounded-full border px-4 py-2 text-[12.5px] font-semibold"
                  style={a.primary
                    ? { background: 'rgb(var(--accent))', borderColor: 'rgb(var(--accent))', color: 'var(--on-accent)' }
                    : a.danger
                      ? { borderColor: 'rgb(var(--outcome-loss) / 0.55)', color: 'rgb(var(--outcome-loss))' }
                      : { borderColor: 'var(--glass-stroke)', color: 'var(--text-dim)' }}>
                  {a.label}{i === 0 && <span className="ml-1.5 opacity-60">↵</span>}
                </button>
              ))}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function TradeCharts({ tradeId }: { tradeId: string }) {
  const [saved, setSaved] = useState<Array<{ id: string; path: string; slot: string }>>([]);
  const [files, setFiles] = useState<SlotFiles>({});
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    void fetch(`/api/trades/${tradeId}/shots`).then((r) => (r.ok ? r.json() : [])).then(setSaved).catch(() => {});
  }, [tradeId]);
  useEffect(() => { load(); }, [load]);
  const add = async (next: SlotFiles) => {
    setFiles(next);
    const fresh = SHOT_SLOTS.filter((s) => next[s] && next[s] !== files[s]);
    if (!fresh.length) return;
    setBusy(true);
    for (const s of fresh) {
      const f = new FormData(); f.append('screenshot', next[s]!); f.append('slot', s);
      await fetch(`/api/trades/${tradeId}/shots`, { method: 'POST', body: f }).catch(() => {});
    }
    setBusy(false);
    setFiles({});
    load();
    window.dispatchEvent(new CustomEvent(TRADE_SAVED, { detail: tradeId }));
  };
  return (
    <div className="flex min-h-[14rem] flex-1 flex-col gap-2" data-trade-charts={saved.length}>
      {saved.length > 0 && (
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
          {saved.map((s) => (
            <a key={s.id} href={`/api/screenshots/${s.path}`} target="_blank" rel="noreferrer" className="relative block overflow-hidden rounded-[calc(12px*var(--rk))] border"
              style={{ borderColor: 'var(--glass-stroke)' }} title={`${s.slot} — open full size`}>
              <img src={`/api/screenshots/${s.path}?w=480`} alt={`${s.slot} chart`} className="aspect-[16/10] w-full object-cover" />
              <span className="absolute left-1.5 top-1.5 rounded-full px-2 py-0.5 text-[10.5px]" style={{ background: 'var(--glass-fill-strong)', color: 'var(--text-dim)' }}>{s.slot}</span>
            </a>
          ))}
        </div>
      )}
      <div className="min-h-0 flex-1"><ShotSlots files={files} onChange={(n) => void add(n)} grow /></div>
      {busy && <p className="text-[11px]" style={faint}>Adding…</p>}
    </div>
  );
}

