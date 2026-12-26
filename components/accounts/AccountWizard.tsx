'use client';

import { Choice } from '@/components/ui/Select';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Overlay } from '@/components/ui/Overlay';
import { CloseX } from '@/components/review/CloseX';
import { PillButton, INPUT, INPUT_STYLE, usd } from '@/components/prop/shared';
import { RulesForm, toDraft, type RulesDraft } from '@/components/prop/RulesForm';
import { DRAWDOWN_LABEL, PRESETS, sizeLabel, type Preset } from '@/lib/prop';
import { BACKTEST, type Account } from '@/lib/domain';
import { localDay } from '@/lib/day';
import { navigate } from '@/lib/nav';
import { press, spring, springSnappy } from '@/lib/motion';

/*
  Add an account, one question at a time: what kind of account, then — for a
  prop account — the firm and the size, with its rules filled in and every one
  editable; for your own money, a demo or backtesting, the balance it starts
  from. Nothing new is stored: a prop account is the prop hub's (/api/prop),
  a starting balance is a deposit (/api/cash).
*/

export const ACCOUNT_WIZARD_OPEN = 'signature:account-wizard';
/** Sent after an account is added, so whatever lists accounts can read them again. */
export const ACCOUNTS_CHANGED = 'signature:accounts-changed';

export type WizardKind = 'prop-eval' | 'prop-funded' | 'live' | 'demo' | 'backtest';
export const openAccountWizard = (kind?: WizardKind) => window.dispatchEvent(new CustomEvent(ACCOUNT_WIZARD_OPEN, { detail: { kind } }));

const LAST_ACCOUNT_KEY = 'signature.lastAccount';

const KINDS: Array<{ id: WizardKind; title: string; body: string; glyph: string }> = [
  { id: 'prop-eval', title: 'Prop evaluation', body: "A firm's challenge. The target, the drawdown and every rule, tracked trade by trade.", glyph: '◎' },
  { id: 'prop-funded', title: 'Funded prop account', body: 'Passed. The floor, the payout rules and what the firm has paid you.', glyph: '◆' },
  { id: 'live', title: 'My own money', body: 'A broker account. Its balance: what you put in, plus what the trades paid.', glyph: '$' },
  { id: 'demo', title: 'Demo or paper', body: 'Practice with a simulated balance — counted, but never as real money.', glyph: '◇' },
  { id: 'backtest', title: 'Backtesting', body: 'Replayed trades, kept apart from every real total, streak and limit.', glyph: '↺' },
];

const JOURNAL_OF: Record<Exclude<WizardKind, 'prop-eval' | 'prop-funded'>, Account> = { live: 'Live', demo: 'Demo', backtest: BACKTEST };

type Step = 'kind' | 'firm' | 'plan' | 'details' | 'balance' | 'done';

/** The plan's name without its size: "50K EOD evaluation" → "EOD evaluation". */
const planFamily = (p: Preset) => p.plan.replace(/^\d+K\s+/, '');
const checked = (p: Preset) => !(p.note ?? '').startsWith('Typical starting values') && !(p.note ?? '').startsWith('No rules built in');
const initials = (firm: string) => firm.split(/\s+/).filter((w) => /^[A-Z0-9]/i.test(w)).slice(0, 2).map((w) => w[0].toUpperCase()).join('');

function Progress({ steps, at }: { steps: string[]; at: number }) {
  return (
    <div className="flex items-center gap-1.5" aria-label={`Step ${at + 1} of ${steps.length}`} data-wizard-progress={at}>
      {steps.map((s, i) => (
        <div key={s} className="flex items-center gap-1.5">
          <motion.span animate={{ width: i === at ? 22 : 7, opacity: i <= at ? 1 : 0.35 }} transition={spring}
            className="block h-[7px] rounded-full" style={{ background: i <= at ? 'rgb(var(--accent))' : 'var(--text-faint)' }} title={s} />
        </div>
      ))}
    </div>
  );
}

function Tile({ on, onClick, children, data }: { on?: boolean; onClick: () => void; children: React.ReactNode; data?: Record<string, string> }) {
  return (
    <motion.button type="button" whileHover={{ y: -2 }} whileTap={press} transition={springSnappy} onClick={onClick} {...data}
      className="glass relative w-full rounded-[calc(18px*var(--rk))] p-4 text-left" data-lift
      style={on ? { outline: '1.5px solid rgb(var(--accent) / 0.7)', outlineOffset: -1 } : undefined}>
      {children}
    </motion.button>
  );
}

export function AccountWizard() {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<Step>('kind');
  const [dir, setDir] = useState(1);
  const [kind, setKind] = useState<WizardKind | null>(null);
  const [firm, setFirm] = useState<string | null>(null);
  const [pick, setPick] = useState<number | null>(null);
  const [rules, setRules] = useState<RulesDraft | null>(null);
  const [allRules, setAllRules] = useState(false);
  const [label, setLabel] = useState('');
  const [start, setStart] = useState(localDay());
  const [journal, setJournal] = useState<'Eval' | 'Funded' | 'Live' | 'Demo'>('Eval');
  const [balance, setBalance] = useState('');
  const [makeDefault, setMakeDefault] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [made, setMade] = useState<{ title: string; open: string; account: string } | null>(null);
  const [held, setHeld] = useState<{ account: string; total: number } | null>(null);

  const reset = useCallback((k?: WizardKind) => {
    setKind(k ?? null); setFirm(null); setPick(null); setRules(null); setAllRules(false); setLabel(''); setStart(localDay());
    setBalance(''); setMakeDefault(true); setError(null); setMade(null); setDir(1);
    setStep(k ? (k.startsWith('prop') ? 'firm' : 'balance') : 'kind');
  }, []);

  useEffect(() => {
    const on = (e: Event) => { reset((e as CustomEvent<{ kind?: WizardKind }>).detail?.kind); setOpen(true); };
    window.addEventListener(ACCOUNT_WIZARD_OPEN, on);
    return () => window.removeEventListener(ACCOUNT_WIZARD_OPEN, on);
  }, [reset]);

  const prop = kind === 'prop-eval' || kind === 'prop-funded';
  const phase = kind === 'prop-funded' ? 'funded' : 'eval';
  const journalAccount: Account | null = kind && !prop ? JOURNAL_OF[kind as keyof typeof JOURNAL_OF] : null;

  // What a personal account already holds, so a second starting balance is not added by mistake.
  useEffect(() => {
    if (!open || !journalAccount) return;
    let live = true;
    void fetch('/api/cash').then((r) => r.json()).then((rows: Array<{ account: string; kind: string; amount: number }>) => {
      if (!live) return;
      const mine = rows.filter((r) => r.account === journalAccount);
      setHeld(mine.length ? { account: journalAccount, total: mine.reduce((s, r) => s + (r.kind === 'withdrawal' ? -r.amount : r.kind === 'deposit' ? r.amount : 0), 0) } : null);
    }).catch(() => {});
    return () => { live = false; };
  }, [open, journalAccount]);

  const existing = held && held.account === journalAccount ? held.total : null;

  const firms = useMemo(() => {
    const m = new Map<string, Preset[]>();
    PRESETS.forEach((p) => { if (p.phase === phase && p.firm !== 'Custom') m.set(p.firm, [...(m.get(p.firm) ?? []), p]); });
    return [...m.entries()];
  }, [phase]);
  const plans = useMemo(() => {
    if (!firm) return [];
    const m = new Map<string, Array<{ p: Preset; i: number }>>();
    PRESETS.forEach((p, i) => { if (p.firm === firm && p.phase === phase) m.set(planFamily(p), [...(m.get(planFamily(p)) ?? []), { p, i }]); });
    return [...m.entries()];
  }, [firm, phase]);
  const preset = pick == null ? null : PRESETS[pick];

  const flow: Step[] = prop ? ['kind', 'firm', 'plan', 'details', 'done'] : ['kind', 'balance', 'done'];
  const at = Math.max(0, flow.indexOf(step));
  const go = (s: Step) => { setDir(flow.indexOf(s) >= at ? 1 : -1); setError(null); setStep(s); };
  const back = () => {
    if (step === 'details' && firm === 'Custom') return go('firm');
    const prev = flow[at - 1]; if (prev) go(prev);
  };

  const choosePreset = (i: number) => {
    const p = PRESETS[i];
    setPick(i); setRules(toDraft(p.rules)); setJournal(p.phase === 'funded' ? 'Funded' : 'Eval');
    go('details');
  };
  const chooseCustom = () => {
    const i = PRESETS.findIndex((p) => p.firm === 'Custom');
    setFirm('Custom'); setPick(i); setRules(toDraft(PRESETS[i].rules)); setJournal(phase === 'funded' ? 'Funded' : 'Eval');
    go('details');
  };

  const finishProp = async () => {
    if (pick == null || !rules || !preset) return;
    setBusy(true); setError(null);
    try {
      const r = await fetch('/api/prop', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ preset: pick, phase, label, started_on: start, journal_account: journal, ...rules,
          ...(firm === 'Custom' ? { firm: label.trim() || 'My firm', plan: `${sizeLabel(Number(rules.start_balance) || 0)} ${phase === 'funded' ? 'funded' : 'evaluation'}` } : {}) }) });
      const j = await r.json();
      if (!r.ok) { setError(j.error ?? 'Could not add it.'); setBusy(false); return; }
      window.dispatchEvent(new Event(ACCOUNTS_CHANGED));
      setMade({ title: firm === 'Custom' ? (label.trim() || 'Your account') : `${preset.firm} · ${preset.plan}`, open: `/prop/${j.account.id}`, account: journal });
      go('done');
    } catch { setError('Could not add it.'); }
    setBusy(false);
  };
  const finishOwn = async () => {
    if (!journalAccount) return;
    const amount = Number(balance.replace(/[$,\s]/g, ''));
    if (balance.trim() && (!Number.isFinite(amount) || amount < 0)) { setError('That is not an amount.'); return; }
    setBusy(true); setError(null);
    try {
      if (amount > 0) {
        const r = await fetch('/api/cash', { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ account: journalAccount, kind: 'deposit', amount, date: start, note: 'Starting balance' }) });
        if (!r.ok) { const j = await r.json().catch(() => ({})); setError(j.error ?? 'Could not save the balance.'); setBusy(false); return; }
      }
      if (makeDefault) { try { localStorage.setItem(LAST_ACCOUNT_KEY, journalAccount); } catch { /* private window */ } }
      window.dispatchEvent(new Event(ACCOUNTS_CHANGED));
      const name = KINDS.find((k) => k.id === kind)!.title;
      setMade({ title: amount > 0 ? `${name}, starting at ${usd(amount)}` : name, open: `/calendar?account=${encodeURIComponent(journalAccount)}`, account: journalAccount });
      go('done');
    } catch { setError('Could not save the balance.'); }
    setBusy(false);
  };

  const close = () => setOpen(false);
  const title = step === 'kind' ? 'Add an account'
    : step === 'firm' ? (phase === 'funded' ? 'Which firm funded you?' : 'Which firm?')
    : step === 'plan' ? `${firm} — which plan and size?`
    : step === 'details' ? (firm === 'Custom' ? 'Your own rules' : 'Check the rules')
    : step === 'balance' ? (kind === 'backtest' ? 'Backtesting' : 'Where it starts')
    : 'Ready';

  const label11 = 'mb-1 block text-[11px]';
  const faint = { color: 'var(--text-faint)' };

  const body = (() => {
    switch (step) {
      case 'kind': return (
        <div className="grid gap-2.5 sm:grid-cols-2" data-wizard-kinds>
          {KINDS.map((k) => (
            <Tile key={k.id} on={kind === k.id} onClick={() => { setKind(k.id); setDir(1); setError(null); setStep(k.id.startsWith('prop') ? 'firm' : 'balance'); }} data={{ 'data-wizard-kind': k.id }}>
              <div className="flex items-start gap-3">
                <span className="grid size-9 shrink-0 place-items-center rounded-full text-[15px] font-semibold"
                  style={{ background: 'rgb(var(--accent) / 0.12)', color: 'rgb(var(--accent))' }}>{k.glyph}</span>
                <span>
                  <span className="block text-[13.5px] font-semibold">{k.title}</span>
                  <span className="mt-0.5 block text-[11.5px] leading-snug" style={faint}>{k.body}</span>
                </span>
              </div>
            </Tile>
          ))}
        </div>
      );
      case 'firm': return (
        <div>
          <div className="grid gap-2.5 sm:grid-cols-3" data-wizard-firms>
            {firms.map(([f, ps]) => {
              const sizes = [...new Set(ps.map((p) => p.rules.start_balance))].sort((a, b) => a - b);
              return (
                <Tile key={f} on={firm === f} onClick={() => { setFirm(f); go('plan'); }} data={{ 'data-wizard-firm': f }}>
                  <div className="flex items-center gap-2.5">
                    <span className="grid size-9 shrink-0 place-items-center rounded-[calc(10px*var(--rk))] text-[12px] font-bold tracking-tight"
                      style={{ background: 'var(--glass-fill-strong, var(--glass-fill))', border: '1px solid var(--glass-stroke)' }}>{initials(f)}</span>
                    <span className="min-w-0">
                      <span className="block truncate text-[13px] font-semibold">{f}</span>
                      <span className="block text-[11px] leading-snug tabular-nums" style={faint}>{sizes.map(sizeLabel).join(' · ')}</span>
                    </span>
                  </div>
                  <span className="mt-2 inline-block rounded-full px-2 py-0.5 text-[10px] font-medium"
                    style={checked(ps[0]) ? { background: 'rgb(var(--outcome-win) / 0.12)', color: 'rgb(var(--outcome-win))' } : { background: 'var(--glass-fill)', color: 'var(--text-faint)' }}>
                    {checked(ps[0]) ? 'Rules checked Nov 2026' : 'Typical values — check them'}
                  </span>
                </Tile>
              );
            })}
            <Tile on={firm === 'Custom'} onClick={chooseCustom} data={{ 'data-wizard-firm': 'Custom' }}>
              <span className="block text-[13px] font-semibold">Another firm</span>
              <span className="mt-0.5 block text-[11.5px]" style={faint}>Type its rules in yourself.</span>
            </Tile>
          </div>
        </div>
      );
      case 'plan': return (
        <div className="space-y-4" data-wizard-plans>
          {plans.map(([family, list]) => (
            <div key={family}>
              <div className="mb-1.5 text-[11px] font-medium uppercase tracking-[0.08em]" style={faint}>{family}</div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {list.map(({ p, i }) => (
                  <Tile key={i} on={pick === i} onClick={() => choosePreset(i)} data={{ 'data-wizard-plan': String(i) }}>
                    <div className="text-[20px] font-semibold tabular-nums tracking-tight">{sizeLabel(p.rules.start_balance)}</div>
                    <div className="mt-1 space-y-0.5 text-[11px] tabular-nums" style={{ color: 'var(--text-dim)' }}>
                      {p.rules.profit_target != null && <div>Target {usd(p.rules.profit_target)}</div>}
                      <div>Drawdown {usd(p.rules.max_drawdown)}</div>
                      {p.rules.daily_loss != null && <div>Daily {usd(p.rules.daily_loss)}</div>}
                      {p.rules.price != null && <div style={faint}>{usd(p.rules.price)}</div>}
                    </div>
                  </Tile>
                ))}
              </div>
            </div>
          ))}
        </div>
      );
      case 'details': return preset && rules ? (
        <div className="space-y-4" data-wizard-details>
          {preset.note && firm !== 'Custom' && <p className="text-[11.5px] leading-snug" style={{ color: 'rgb(var(--accent))' }}>{preset.note}</p>}
          {!allRules && (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {([
                ['Balance', usd(Number(rules.start_balance) || 0)],
                ...(phase === 'eval' ? [['Target', rules.profit_target ? usd(Number(rules.profit_target)) : '—']] : [['Split', rules.payout_split ? `${rules.payout_split}%` : '—']]),
                ['Drawdown', usd(Number(rules.max_drawdown) || 0), DRAWDOWN_LABEL[rules.drawdown_type as keyof typeof DRAWDOWN_LABEL] ?? ''],
                ['Daily loss', rules.daily_loss ? usd(Number(rules.daily_loss)) : 'None'],
              ] as Array<[string, string, string?]>).map(([k, v, sub]) => (
                <div key={k} className="rounded-[calc(14px*var(--rk))] border px-3 py-2" style={{ borderColor: 'var(--glass-stroke)', background: 'var(--glass-fill)' }}>
                  <div className="text-[10.5px] uppercase tracking-[0.08em]" style={faint}>{k}</div>
                  <div className="truncate text-[13px] font-semibold tabular-nums">{v}</div>
                  {sub && <div className="truncate text-[10.5px]" style={faint}>{sub}</div>}
                </div>
              ))}
            </div>
          )}
          {allRules && <RulesForm value={rules} onChange={setRules} phase={phase} />}
          <button type="button" onClick={() => setAllRules((a) => !a)} className="text-[11.5px] underline-offset-2 hover:underline" style={{ color: 'rgb(var(--accent))' }} data-wizard-all-rules>
            {allRules ? 'Back to the summary' : firm === 'Custom' ? 'Type in the rules' : 'Edit every rule'}
          </button>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block"><span className={label11} style={faint}>{firm === 'Custom' ? 'Firm and name' : 'Name (as typed on trades)'}</span>
              <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder={firm === 'Custom' ? 'e.g. My firm 50K' : `e.g. ${initials(preset.firm)}-1`} className={INPUT} style={INPUT_STYLE} aria-label="Account name" data-wizard-label /></label>
            <label className="block"><span className={label11} style={faint}>Trades go in</span>
              <Choice value={journal} onChange={(e) => setJournal(e.target.value as typeof journal)} className={INPUT} style={INPUT_STYLE} aria-label="Journal account">
                {(['Eval', 'Funded', 'Live', 'Demo'] as const).map((j) => <option key={j}>{j}</option>)}
              </Choice></label>
            <label className="block"><span className={label11} style={faint}>Started on</span>
              <input type="date" value={start} onChange={(e) => setStart(e.target.value)} className={INPUT} style={INPUT_STYLE} aria-label="Started on" /></label>
          </div>
          <p className="text-[11px]" style={faint}>
            Trades logged on <b>{journal}</b>{label.trim() ? <> named <b>{label.trim()}</b></> : ' (with no name another account claims)'} from {start} count against it.
          </p>
        </div>
      ) : null;
      case 'balance': return (
        <div className="space-y-4" data-wizard-balance>
          <p className="text-[12px] leading-snug" style={{ color: 'var(--text-dim)' }}>
            {kind === 'backtest'
              ? 'Backtested trades stay in their own account: never in a real total, a streak or a risk limit. A starting balance is optional — it lets the backtest show what the R would have been in dollars.'
              : kind === 'demo' ? 'Demo trades count in your stats as demo, never as real money. Give it the balance the platform started you with.'
              : 'The balance is what you put in, plus what the trades paid, minus what you took out. Start it with what is in the account today, or what you first deposited.'}
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block"><span className={label11} style={faint}>Starting balance{kind === 'backtest' ? ' (optional)' : ''}</span>
              <div className="flex items-center gap-1.5"><span className="text-[13px]" style={faint}>$</span>
                <input inputMode="decimal" value={balance} onChange={(e) => setBalance(e.target.value)} placeholder={kind === 'backtest' ? '—' : '25,000'} autoFocus
                  className={`${INPUT} text-[15px]`} style={INPUT_STYLE} aria-label="Starting balance" data-wizard-amount /></div></label>
            <label className="block"><span className={label11} style={faint}>As of</span>
              <input type="date" value={start} onChange={(e) => setStart(e.target.value)} className={INPUT} style={INPUT_STYLE} aria-label="As of" /></label>
          </div>
          {existing != null && (
            <p className="text-[11.5px]" style={{ color: 'rgb(var(--accent))' }} data-wizard-existing>
              This account already has {usd(existing)} in deposits and withdrawals. A balance here is added as another deposit — leave it empty to keep what is there.
            </p>
          )}
          <label className="flex items-center gap-2 text-[12px]" style={{ color: 'var(--text-dim)' }}>
            <input type="checkbox" checked={makeDefault} onChange={(e) => setMakeDefault(e.target.checked)} data-wizard-default />
            New trades start on this account
          </label>
        </div>
      );
      case 'done': return made ? (
        <div className="flex flex-col items-center py-6 text-center" data-wizard-done>
          <motion.svg width="64" height="64" viewBox="0 0 64 64" initial="a" animate="b">
            <motion.circle cx="32" cy="32" r="29" fill="none" stroke="rgb(var(--accent))" strokeWidth="3"
              variants={{ a: { pathLength: 0 }, b: { pathLength: 1 } }} transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }} />
            <motion.path d="M20 33 l8 8 l16 -18" fill="none" stroke="rgb(var(--accent))" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"
              variants={{ a: { pathLength: 0 }, b: { pathLength: 1 } }} transition={{ duration: 0.45, delay: 0.45, ease: [0.16, 1, 0.3, 1] }} />
          </motion.svg>
          <div className="mt-4 text-[16px] font-semibold">{made.title}</div>
          <p className="mt-1 max-w-sm text-[12px]" style={faint}>Set up. Everything here can be changed later{prop ? ' on the account\'s Rules tab' : ' from the calendar\'s balance card'}.</p>
          <div className="mt-5 flex gap-2">
            <PillButton onClick={() => { close(); navigate(made.open); }}>Open it</PillButton>
            <PillButton accent onClick={() => { close(); navigate(`/new?account=${encodeURIComponent(made.account)}`); }}>Log a trade on it</PillButton>
          </div>
        </div>
      ) : null;
    }
  })();

  const steps = prop ? ['Kind', 'Firm', 'Plan', 'Rules', 'Done'] : ['Kind', 'Balance', 'Done'];

  return (
    <Overlay open={open} onClose={close} className="flex max-h-[90vh] w-[min(46rem,94vw)] flex-col rounded-[calc(24px*var(--rk))] p-6" scrim={{ opacity: 0.5 }}>
      <div className="flex min-h-0 flex-col gap-4" data-account-wizard={step}>
        <div className="flex items-center justify-between gap-3">
          <div>
            <Progress steps={steps} at={step === 'done' ? steps.length - 1 : at} />
            <h2 className="mt-2.5 text-[18px] font-semibold tracking-tight">{title}</h2>
          </div>
          <CloseX onClick={close} label="Close" />
        </div>
        <div className="relative min-h-0 overflow-y-auto overflow-x-hidden px-0.5 pb-1">
          <AnimatePresence mode="wait" initial={false} custom={dir}>
            <motion.div key={step + (firm ?? '')} custom={dir}
              variants={{ in: (d: number) => ({ opacity: 0, x: 28 * d }), at: { opacity: 1, x: 0 }, out: (d: number) => ({ opacity: 0, x: -20 * d }) }}
              initial="in" animate="at" exit="out" transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}>
              {body}
            </motion.div>
          </AnimatePresence>
        </div>
        {step !== 'done' && (
          <div className="flex items-center justify-between gap-2">
            {step !== 'kind' ? <PillButton onClick={back}>← Back</PillButton> : <span />}
            <div className="flex items-center gap-2">
              {error && <span className="text-[12px]" style={{ color: 'rgb(var(--outcome-loss))' }} data-wizard-error>{error}</span>}
              {step === 'details' && <PillButton accent disabled={busy} onClick={() => void finishProp()}>{busy ? 'Adding…' : 'Add account'}</PillButton>}
              {step === 'balance' && <PillButton accent disabled={busy} onClick={() => void finishOwn()}>{busy ? 'Saving…' : 'Set it up'}</PillButton>}
            </div>
          </div>
        )}
      </div>
    </Overlay>
  );
}
