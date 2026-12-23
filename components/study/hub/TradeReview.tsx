'use client';

import { setupName } from '@/lib/decision';
import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { localDay } from '@/lib/day';
import { press, spring } from '@/lib/motion';
import { openTrade } from '@/components/trade/openTrade';
import type { Trade } from '@/lib/types';
import type { ReviewQuestion, ReviewRow } from '@/lib/tradeReview';
import { Card, Faint, Head, rTone, shotSrc, signedR } from './shared';

/*
  The daily trade review: one past trade a day, with everything written on it, looked at again.
  The result stays hidden until the three "before" questions are answered — the second look is graded on
  the chart and the notes, not on how it ended. Then the result, and two questions about it. One per day,
  final once saved, the same as the daily question.
*/

interface Stats { n: number; streak: number; regraded: number; graded: number; passNow: number; decided: Record<string, number> }
interface Data { trade: Trade | null; done: ReviewRow | null; questions: ReviewQuestion[]; resultShot?: string | null; stats: Stats; recent: Array<ReviewRow & { title: string; r: number | null }> }

export function useTradeReview() {
  const [data, setData] = useState<Data | null>(null);
  const load = useCallback(() => {
    void fetch(`/api/study/review?today=${localDay()}`).then((r) => (r.ok ? r.json() : null)).then((d) => d && setData(d)).catch(() => {});
  }, []);
  useEffect(() => { load(); }, [load]);
  return { data, setData, reload: load };
}

const faint = { color: 'var(--text-faint)' };
const dim = { color: 'var(--text-dim)' };
const ROWS = [['row_sweep', 'Sweep'], ['row_inversion', 'Inversion'], ['row_path', 'Path'], ['row_target', 'Target']] as const;

export function TradeReview() {
  const { data, setData } = useTradeReview();
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [revealed, setRevealed] = useState(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  if (!data) return <div className="h-64" />;
  const { trade: t, done, questions, stats } = data;
  if (!t) {
    return <Card data-trade-review="none"><Head title="Trade review" /><Faint>No settled trade yet to look at again. Once a trade has its outcome written (Step 2), one comes up here each day.</Faint></Card>;
  }
  const given = done?.answers ?? answers;
  const before = questions.filter((q) => q.when === 'before');
  const after = questions.filter((q) => q.when === 'after');
  const beforeDone = before.every((q) => given[q.id]);
  const showResult = Boolean(done) || revealed;
  const allDone = questions.every((q) => given[q.id]);
  const notTaken = t.decision === 'pass' || t.decision === 'missed';
  const r = notTaken ? t.would_be_r : t.r_multiple;

  const save = async () => {
    if (!allDone) { setError('Answer each question first.'); return; }
    setSaving(true); setError(null);
    const res = await fetch('/api/study/review', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ today: localDay(), trade_id: t.id, answers, note }) }).catch(() => null);
    setSaving(false);
    const j = res ? await res.json().catch(() => null) : null;
    if (!res?.ok) { setError(j?.error ?? 'Could not save the review.'); return; }
    setData(j);
  };

  const fact = (label: string, value: React.ReactNode) => (
    <div className="min-w-0"><div className="text-[9.5px] font-semibold uppercase tracking-[0.07em]" style={faint}>{label}</div><div className="truncate text-[12.5px]">{value ?? '—'}</div></div>
  );
  const tags = [...(t.mistake_tags ?? []), ...(t.worked_tags ?? []), ...(t.market_tags ?? [])];

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]" data-trade-review={done ? 'done' : 'open'}>
      {/* The trade, as written: the chart, the facts, the grade, the words. The result waits. */}
      <Card data-review-trade={t.id}>
        <Head title={`${setupName(t)} ${t.direction} · ${new Date(`${t.date.slice(0, 10)}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}`}
          right={<button type="button" onClick={() => openTrade(t.id, 'page')} className="text-[11.5px] underline underline-offset-2" style={{ color: 'rgb(var(--accent))' }}>Open the trade</button>} />
        {/* The entry chart; once the result is out, the Result screenshot beside it — side by side, the page stays put. */}
        <div className={`grid gap-2 ${showResult && data.resultShot ? 'grid-cols-2' : 'grid-cols-1'}`} data-review-charts>
          {t.screenshot_path
            ? <figure className="min-w-0">
                {showResult && data.resultShot && <figcaption className="mb-1 text-[10px] font-semibold uppercase tracking-[0.08em]" style={faint}>The entry</figcaption>}
                <img decoding="async" src={shotSrc(t.screenshot_path, 1400)} alt="The entry chart" className="block max-h-[22rem] w-full rounded-[calc(12px*var(--rk))] border object-contain" style={{ borderColor: 'var(--glass-stroke)', background: 'var(--glass-fill)' }} />
              </figure>
            : <div className="grid h-40 place-items-center rounded-[calc(12px*var(--rk))] border text-[12px]" style={{ borderColor: 'var(--glass-stroke)', ...faint }}>No chart was pasted on this trade.</div>}
          {showResult && data.resultShot && (
            <motion.figure className="min-w-0" initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} transition={spring} data-review-result-shot>
              <figcaption className="mb-1 text-[10px] font-semibold uppercase tracking-[0.08em]" style={faint}>The result</figcaption>
              <img decoding="async" src={shotSrc(data.resultShot, 1400)} alt="The result chart" className="block max-h-[22rem] w-full rounded-[calc(12px*var(--rk))] border object-contain" style={{ borderColor: 'var(--glass-stroke)', background: 'var(--glass-fill)' }} />
            </motion.figure>
          )}
        </div>
        <div className="mt-3 grid grid-cols-3 gap-x-4 gap-y-2 sm:grid-cols-6">
          {fact('Account', t.account)}{fact('Session', t.session)}{fact('Instrument', t.instrument)}
          {fact('Scenario', t.plan_scenario === 'none' ? 'Unplanned' : t.plan_scenario)}{fact('Leg', t.leg_location ?? t.premium_discount)}{fact('HTF origin', t.htf_origin)}
          {fact('Target', t.target_type)}{fact('Entry', t.entry_method)}{fact('Planned R', t.planned_rr)}
          {fact('Confidence', t.confidence_at_entry != null ? `${t.confidence_at_entry}/5` : null)}{fact('Decision', t.decision ? `${t.decision === 'take' ? 'Taken' : t.decision === 'pass' ? 'Passed' : 'Missed'}${t.decision_seconds != null ? ` · ${Math.round(t.decision_seconds)} s` : ''}` : 'Taken')}
          {fact('Grade then', <b>{t.grade_letter ?? '—'}</b>)}
        </div>
        {ROWS.some(([k]) => typeof t[k] === 'number') && (
          <div className="mt-3 flex flex-wrap gap-1.5" data-review-rows>
            {t.singular_gap != null && <span className="rounded-full border px-2 py-0.5 text-[11px]" style={{ borderColor: 'var(--glass-stroke)', ...dim }}>Gate: {t.singular_gap ? 'one gap' : 'more than one'}</span>}
            {ROWS.map(([k, l]) => typeof t[k] === 'number' && (
              <span key={k} className="rounded-full border px-2 py-0.5 text-[11px] tabular-nums" style={{ borderColor: 'var(--glass-stroke)', color: (t[k] as number) === 2 ? 'rgb(var(--outcome-win))' : (t[k] as number) === 0 ? 'rgb(var(--outcome-loss))' : 'var(--text)' }}>{l} {t[k]}</span>
            ))}
          </div>
        )}
        {tags.length > 0 && <div className="mt-2 flex flex-wrap gap-1">{tags.map((g) => <span key={g} className="rounded-full px-2 py-0.5 text-[10.5px]" style={{ background: 'var(--glass-fill-strong)', ...dim }}>{g}</span>)}</div>}
        {/* No explanation or lesson here: written after the fact, they often carry the outcome. They come with the result. */}

        {/* The result, once the chart has been judged without it. */}
        <AnimatePresence initial={false}>
          {showResult ? (
            <motion.div key="r" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={spring}
              className="mt-4 flex flex-wrap items-baseline gap-x-5 gap-y-1 rounded-[calc(12px*var(--rk))] border px-3 py-2.5" style={{ borderColor: 'var(--glass-stroke)', background: 'var(--glass-fill)' }} data-review-result>
              <span className="text-[10px] font-semibold uppercase tracking-[0.08em]" style={faint}>The result</span>
              <span className="text-[20px] font-semibold tabular-nums" style={{ color: rTone(r) }}>{signedR(r)}</span>
              <span className="text-[12.5px]" style={dim}>{notTaken ? `${t.decision === 'missed' ? 'Missed' : 'Passed'} · what it would have done` : t.outcome}{t.pnl_dollars != null && !notTaken ? ` · $${t.pnl_dollars.toFixed(2)}` : ''}</span>
              {t.exit_reason && <span className="text-[12px]" style={faint}>Exit: {t.exit_reason}</span>}
            </motion.div>
          ) : null}
        </AnimatePresence>
        <AnimatePresence initial={false}>
          {showResult ? (
            <motion.div key="after" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ ...spring, delay: 0.08 }} data-review-after>
              {t.explanation?.trim() && <p className="mt-3 whitespace-pre-line text-[12.5px] leading-relaxed" style={dim} data-review-words><span className="mr-1 text-[10px] font-semibold uppercase tracking-[0.07em]" style={faint}>What you wrote</span>{t.explanation}</p>}
              {t.lesson?.trim() && <p className="mt-2 text-[12.5px] leading-relaxed" data-review-lesson><span className="mr-1 text-[10px] font-semibold uppercase tracking-[0.07em]" style={faint}>Lesson then</span>{t.lesson}</p>}
            </motion.div>
          ) : (
            <motion.div key="h" exit={{ opacity: 0 }} className="mt-4 rounded-[calc(12px*var(--rk))] border border-dashed px-3 py-2.5 text-[12px]" style={{ borderColor: 'var(--glass-stroke)', ...faint }} data-review-hidden>
              The result is hidden until the first three questions are answered.
            </motion.div>
          )}
        </AnimatePresence>
      </Card>

      {/* The questions: three on the chart, then the result, then two on how it ended. */}
      <div className="space-y-4">
        <Card data-review-questions>
          <Head title="Today’s trade review" right={<span style={faint}>{stats.streak ? `${stats.streak} day${stats.streak === 1 ? '' : 's'} in a row` : 'one a day'}</span>} />
          <div className="space-y-3">
            {before.map((q) => <Ask key={q.id} q={q} value={given[q.id]} locked={Boolean(done)} onPick={(v) => setAnswers((a) => ({ ...a, [q.id]: v }))} then={q.id === 'grade' ? t.grade_letter : null} />)}
            {!showResult && (
              <motion.button type="button" whileTap={press} transition={spring} disabled={!beforeDone} onClick={() => setRevealed(true)} data-review-reveal
                className="w-full rounded-full px-4 py-2 text-[13px] font-semibold disabled:opacity-40" style={{ background: 'rgb(var(--accent))', color: 'var(--on-accent)' }}>
                Show the result
              </motion.button>
            )}
            {showResult && after.map((q) => <Ask key={q.id} q={q} value={given[q.id]} locked={Boolean(done)} onPick={(v) => setAnswers((a) => ({ ...a, [q.id]: v }))} />)}
            {showResult && !done && (
              <>
                <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="One line, if there is something to keep (optional)" data-review-note
                  className="w-full rounded-[10px] border px-2.5 py-1.5 text-[12.5px] outline-none" style={{ borderColor: 'var(--glass-stroke)', background: 'var(--bg-raised)', color: 'var(--text)' }} />
                {error && <p className="text-[12px]" style={{ color: 'rgb(var(--outcome-loss))' }} role="alert">{error}</p>}
                <motion.button type="button" whileTap={press} transition={spring} disabled={saving || !allDone} onClick={() => void save()} data-review-save
                  className="w-full rounded-full px-4 py-2 text-[13px] font-semibold disabled:opacity-40" style={{ background: 'rgb(var(--accent))', color: 'var(--on-accent)' }}>
                  Save today’s review
                </motion.button>
              </>
            )}
            {done && (
              <p className="text-[12px]" style={dim} data-review-saved>
                Saved. {done.grade_then && done.grade_now ? (done.grade_then === done.grade_now ? `You graded it ${done.grade_now} again — the same as then.` : `Then ${done.grade_then}, now ${done.grade_now}.`) : ''}
                {done.note ? <> Note: “{done.note}”.</> : null} A new trade tomorrow.
              </p>
            )}
          </div>
        </Card>

        <Card data-review-stats>
          <Head title="Your reviews" />
          <div className="grid grid-cols-3 gap-2 text-center">
            {[[stats.n, 'reviewed'], [stats.graded ? `${Math.round((stats.regraded / stats.graded) * 100)}%` : '—', 'graded differently'], [stats.passNow, 'you would pass now']].map(([v, l]) => (
              <div key={String(l)} className="rounded-[calc(10px*var(--rk))] py-2" style={{ background: 'var(--glass-fill)' }}>
                <div className="text-[17px] font-semibold tabular-nums">{v}</div><div className="text-[10.5px]" style={faint}>{l}</div>
              </div>
            ))}
          </div>
          {Object.keys(stats.decided).length > 0 && (
            <p className="mt-2 text-[11.5px]" style={dim}>What decided the results: {Object.entries(stats.decided).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(' · ')}</p>
          )}
          {data.recent.length > 0 && (
            <ul className="mt-2 space-y-1">
              {data.recent.map((x) => (
                <li key={x.day}><button type="button" onClick={() => openTrade(x.trade_id, 'page')} className="flex w-full items-baseline justify-between gap-2 rounded-[8px] px-1.5 py-1 text-left text-[11.5px] hover:bg-[var(--glass-fill)]">
                  <span className="truncate"><span style={faint}>{x.day.slice(5)}</span> {x.title}</span>
                  <span className="shrink-0 tabular-nums" style={{ color: rTone(x.r) }}>{signedR(x.r)}</span>
                </button></li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}

function Ask({ q, value, onPick, locked, then }: { q: ReviewQuestion; value?: string; onPick: (v: string) => void; locked: boolean; then?: string | null }) {
  return (
    <div data-review-q={q.id}>
      <div className="mb-1.5 text-[12.5px] font-medium leading-snug">{q.q}{q.hint && <span className="ml-1 text-[11px] font-normal" style={faint}>{q.hint}</span>}</div>
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={q.q}>
        {q.options.map((o) => (
          <button key={o} type="button" role="radio" aria-checked={value === o} disabled={locked} onClick={() => onPick(o)} data-review-option={o}
            className="rounded-full border px-2.5 py-1 text-[12px] font-medium transition-colors disabled:cursor-default"
            style={value === o ? { borderColor: 'rgb(var(--accent) / 0.7)', background: 'rgb(var(--accent) / 0.16)', color: 'rgb(var(--accent))' } : { borderColor: 'var(--glass-stroke)', color: 'var(--text-dim)', opacity: locked ? 0.5 : 1 }}>
            {o}{then === o && <span className="ml-1 text-[10px]" style={faint}>· then</span>}
          </button>
        ))}
      </div>
    </div>
  );
}
