import { signed } from '@/lib/signed';
import type { Bucket, MonthApart as Apart } from '@/lib/calendar';

/*
  The month, taken apart: under the mornings, four small cards that answer "where did this month's R
  come from" — by weekday, by session, by grade — and how the days ran (streaks). Each bar is scaled within
  its own card; a hover gives the count and the win rate. Server-drawn: no clicks needed to read it.
*/
const WIN = 'rgb(var(--outcome-win))';
const LOSS = 'rgb(var(--outcome-loss))';
const sR = (v: number) => `${signed(v, 1)}R`;

function Bars({ title, rows, empty }: { title: string; rows: Bucket[]; empty: string }) {
  const max = Math.max(0.0001, ...rows.map((b) => Math.abs(b.r)));
  return (
    <div className="glass lg-card flex min-w-0 flex-col rounded-[calc(18px*var(--rk))] px-4 py-3" data-apart={title}>
      <h3 className="mb-1 text-[12.5px] font-semibold">{title}</h3>
      {rows.some((b) => b.n) ? (
        <div className="space-y-0.5">
          {rows.map((b) => (
            <div key={b.label} title={`${b.label}: ${b.n} trade${b.n === 1 ? '' : 's'}${b.n ? `, ${Math.round((b.wins / b.n) * 100)}% won, ${sR(b.r)}` : ''}`} style={{ opacity: b.n ? 1 : 0.45 }}>
              <div className="flex items-baseline justify-between gap-2 text-[11.5px]">
                <span className="truncate">{b.label}</span>
                <span className="shrink-0 font-semibold tabular-nums" style={{ color: b.r > 0 ? WIN : b.r < 0 ? LOSS : 'var(--text-faint)' }}>
                  {b.n ? sR(b.r) : '—'}<span className="ml-1 text-[10px] font-normal" style={{ color: 'var(--text-faint)' }}>{b.n}</span>
                </span>
              </div>
              <div className="mt-0.5 h-[3px] overflow-hidden rounded-full" style={{ background: 'var(--glass-stroke)' }}>
                <div className="h-full rounded-full" style={{ width: `${(Math.abs(b.r) / max) * 100}%`, background: b.r >= 0 ? WIN : LOSS }} />
              </div>
            </div>
          ))}
        </div>
      ) : <p className="text-[11.5px]" style={{ color: 'var(--text-faint)' }}>{empty}</p>}
    </div>
  );
}

export function MonthApart({ data, month }: { data: Apart; month: string }) {
  const { streak } = data;
  const fig = (label: string, value: string, color?: string, sub?: string) => (
    <div className="rounded-[calc(10px*var(--rk))] px-2 py-1" style={{ background: 'var(--glass-fill-strong)' }}>
      <div className="text-[9.5px] uppercase tracking-[0.06em]" style={{ color: 'var(--text-faint)' }}>{label}</div>
      <div className="text-[15px] font-semibold tabular-nums" style={{ color: color ?? 'var(--text)' }}>{value}</div>
      {sub && <div className="text-[10px]" style={{ color: 'var(--text-faint)' }}>{sub}</div>}
    </div>
  );
  return (
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4" data-month-apart aria-label={`${month}, taken apart`}>
      <Bars title={`${month} by weekday`} rows={data.weekday} empty="Nothing traded this month." />
      <Bars title="By session" rows={data.session} empty="Nothing traded this month." />
      <Bars title="By grade" rows={data.grade} empty="No graded trades this month." />
      <div className="glass lg-card flex min-w-0 flex-col rounded-[calc(18px*var(--rk))] px-4 py-3" data-apart="streaks">
        <h3 className="mb-1.5 text-[12.5px] font-semibold">How the days ran</h3>
        <div className="grid grid-cols-2 gap-1">
          {fig('Now', streak.current.kind ? `${streak.current.days} ${streak.current.kind}` : '—', streak.current.kind === 'green' ? WIN : streak.current.kind === 'red' ? LOSS : undefined, 'days in a row')}
          {fig('Per day', data.avgPerDay == null ? '—' : sR(data.avgPerDay), data.avgPerDay == null ? undefined : data.avgPerDay >= 0 ? WIN : LOSS, 'R a traded day')}
          {fig('Longest green', String(streak.longestGreen), streak.longestGreen ? WIN : undefined, 'days')}
          {fig('Longest red', String(streak.longestRed), streak.longestRed ? LOSS : undefined, 'days')}
        </div>
        <p className="mt-auto pt-1.5 text-[10.5px]" style={{ color: data.ruleBreaks ? 'rgb(var(--amber))' : 'var(--text-faint)' }}>
          {data.ruleBreaks ? `${data.ruleBreaks} rule break${data.ruleBreaks === 1 ? '' : 's'} this month` : data.avgPerDay == null ? 'Nothing traded this month' : 'No rule broken this month'}
        </p>
      </div>
    </div>
  );
}
