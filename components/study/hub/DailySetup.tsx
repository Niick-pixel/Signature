'use client';

import { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Button } from '@/components/ui/Button';
import { ShotWithDrawing } from '@/components/drawing/ShotWithDrawing';
import { openTrade } from '@/components/trade/openTrade';
import { localDay } from '@/lib/day';
import { MAX_QUESTIONS, SPOT_OPTIONS, SPOT_QUESTION } from '@/lib/dailySetup';
import { spring } from '@/lib/motion';
import type { SetupToday } from '@/db/dailySetup';
import { Card, Faint, Head, rTone, signedR } from './shared';

/*
  Study → A+ setup: one of your own best charts a day. The chart and a few questions about it, then what you
  wrote, how it ended and what you remembered. The grade and the rules pick it, never the result.
*/

export function useDailySetup() {
  const [data, setData] = useState<SetupToday | null>(null);
  const load = useCallback(() => { void fetch(`/api/study/setup?today=${localDay()}`).then((r) => (r.ok ? r.json() : null)).then((d) => d && setData(d)).catch(() => {}); }, []);
  useEffect(() => { load(); }, [load]);
  return { data, setData };
}

const faint = { color: 'var(--text-faint)' } as const;
const dim = { color: 'var(--text-dim)' } as const;
const WIN = 'var(--outcome-win)';
const LOSS = 'var(--outcome-loss)';
const nice = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

export function DailySetup() {
  const { data, setData } = useDailySetup();
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [side, setSide] = useState<'entry' | 'result'>('entry');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const post = async (body: Record<string, unknown>) => {
    setBusy(true); setError(null);
    const r = await fetch('/api/study/setup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ today: localDay(), ...body }) }).catch(() => null);
    const j = r ? await r.json().catch(() => null) : null;
    setBusy(false);
    if (!r?.ok) { setError(j?.error ?? 'Could not save the answer.'); return; }
    setData(j as SetupToday);
  };

  if (!data) return <Card><div className="h-64" /></Card>;
  const { trade: t, questions, done, after, stats } = data;
  if (!t) return (
    <Card data-daily-setup="none">
      <Head title="Daily A+ setup" />
      <Faint>{done ? 'Today’s trade was deleted. A new setup tomorrow.' : 'No A+ setup yet. A trade can come up here once it is graded A+ or A, kept every rule the record can check, and has an entry chart.'}</Faint>
    </Card>
  );
  const given = done?.answers ?? picked;
  const left = questions.filter((q) => !given[q.id]).length;
  const shot = side === 'result' && after?.resultShot ? after.resultShot : t.shot;

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.7fr)_minmax(21rem,1fr)]" data-daily-setup={done ? 'done' : 'open'}>
      <Card data-setup-trade={t.id}>
        <Head title={`Today’s setup · ${t.title}`} right={<><b style={{ color: 'var(--text)' }}>{t.grade}</b> · {t.account} · {nice(t.date)}</>} />
        <ShotWithDrawing key={shot} shot={shot} drawing={shot === t.shot ? t.drawing : null} w={1600} className="rounded-[calc(12px*var(--rk))]" />
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          {after?.resultShot ? (
            <div className="flex gap-1.5" role="group" aria-label="Which chart">
              <Button aria-pressed={side === 'entry'} variant={side === 'entry' ? 'primary' : undefined} onClick={() => setSide('entry')}>Entry</Button>
              <Button aria-pressed={side === 'result'} variant={side === 'result' ? 'primary' : undefined} onClick={() => setSide('result')} data-setup-result-shot>Result</Button>
            </div>
          ) : <span className="text-[11.5px]" style={faint}>{done ? 'No result chart was pasted on this trade.' : 'Picked by its grade and its rules, never by its result.'}</span>}
          {done && <Button onClick={() => openTrade(t.id, 'page')}>Open the trade</Button>}
        </div>
      </Card>

      <div className="space-y-4">
        <Card data-setup-panel>
          {after && done ? (
            <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={spring}>
              <Head title="How it ended" right={after.outcome} />
              <p className="flex items-baseline gap-2.5" data-setup-result>
                <span className="text-[26px] font-semibold tabular-nums tracking-tight" style={{ color: rTone(after.r) }}>{signedR(after.r)}</span>
                {after.exitReason && <span className="text-[12px]" style={dim}>Exit: {after.exitReason}</span>}
              </p>
              <Words label="Your explanation" text={after.explanation} none="Nothing was written on this one." data="explanation" />
              <Words label="The lesson" text={after.lesson} none="No lesson was written." data="lesson" />
              {questions.length > 0 && (
                <div className="mt-4 border-t pt-3" style={{ borderColor: 'var(--glass-stroke)' }} data-setup-answers>
                  <p className="mb-2 text-[12px] font-semibold">You remembered {done.right} of {done.asked}</p>
                  <ul className="space-y-1.5 text-[12px]">
                    {questions.map((q) => {
                      const mine = done.answers[q.id];
                      const ok = mine === q.answer;
                      return (
                        <li key={q.id} className="flex items-baseline justify-between gap-3">
                          <span style={dim}>{q.q}</span>
                          <span className="shrink-0 text-right"><b style={{ color: ok ? `rgb(${WIN})` : 'var(--text)' }}>{ok ? '✓ ' : ''}{q.answer}</b>
                            {!ok && <span style={{ color: mine ? `rgb(${LOSS})` : 'var(--text-faint)' }}> · {mine ? `you said ${mine}` : 'left blank'}</span>}</span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
              <Ask q={SPOT_QUESTION} options={SPOT_OPTIONS} value={done.spot ?? undefined} onPick={(spot) => void post({ spot })} id="spot" className="mt-4 border-t pt-3" />
            </motion.div>
          ) : (
            <>
              <Head title="Look at the chart first" right={questions.length ? `${questions.length - left}/${questions.length}` : undefined} />
              {questions.length === 0
                ? <Faint>This trade was logged without the details a question needs. Look at the chart, say to yourself why it was an {t.grade}, then read what you wrote.</Faint>
                : questions.slice(0, MAX_QUESTIONS).map((q, i) => (
                  <Ask key={q.id} id={q.id} q={q.q} options={q.options} value={picked[q.id]} onPick={(v) => setPicked((x) => ({ ...x, [q.id]: v }))} className={i ? 'mt-3.5' : ''} />
                ))}
              <div className="mt-4 flex items-center justify-between gap-3">
                <span className="text-[11.5px]" style={faint}>{left ? 'Blank answers count as not remembered.' : 'Then your explanation and the result.'}</span>
                <Button variant="primary" disabled={busy} onClick={() => void post({ trade_id: t.id, answers: picked })} data-setup-reveal>Show what I wrote</Button>
              </div>
            </>
          )}
          {error && <p className="mt-2 text-[12px]" style={{ color: `rgb(${LOSS})` }} role="alert">{error}</p>}
        </Card>
        <Card data-setup-stats>
          <div className="grid grid-cols-3 gap-2 text-center">
            {[[String(stats.streak), 'days in a row'], [String(stats.days), 'setups studied'], [stats.asked ? `${Math.round((stats.right / stats.asked) * 100)}%` : '—', 'remembered']].map(([v, l]) => (
              <div key={l}><div className="text-[20px] font-semibold tabular-nums tracking-tight">{v}</div><div className="text-[10.5px] leading-tight" style={faint}>{l}</div></div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}

function Words({ label, text, none, data }: { label: string; text: string | null; none: string; data: string }) {
  return (
    <div className="lg-inset mt-3 rounded-[calc(12px*var(--rk))] px-3 py-2.5" data-side="accent" data-setup-words={data}>
      <p className="text-[11px] font-semibold" style={faint}>{label}</p>
      <p className="mt-0.5 max-h-40 overflow-y-auto whitespace-pre-line text-[12.5px] leading-relaxed" style={text ? undefined : dim}>{text ?? none}</p>
    </div>
  );
}

function Ask({ id, q, options, value, onPick, className = '' }: { id: string; q: string; options: readonly string[]; value?: string; onPick: (v: string) => void; className?: string }) {
  return (
    <div className={className} style={{ borderColor: 'var(--glass-stroke)' }} data-setup-q={id}>
      <p className="mb-1.5 text-[12.5px] font-medium leading-snug">{q}</p>
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={q}>
        {options.map((o) => {
          const on = value === o;
          return (
            <button key={o} type="button" role="radio" aria-checked={on} onClick={() => onPick(o)} data-setup-option={o}
              className="rounded-full border px-2.5 py-1 text-[12px] font-medium transition-colors"
              style={on ? { borderColor: 'rgb(var(--accent) / 0.7)', background: 'rgb(var(--accent) / 0.18)', color: 'var(--text)' } : { borderColor: 'var(--glass-stroke)', background: 'var(--glass-fill)', color: 'var(--text-dim)' }}>
              {o}
            </button>
          );
        })}
      </div>
    </div>
  );
}
