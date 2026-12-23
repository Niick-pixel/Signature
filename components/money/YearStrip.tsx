import Link from 'next/link';
import { signed } from '@/lib/signed';
import type { YearMonth } from '@/lib/calendar';

/*
  The year under the month: twelve small months, every traded day in its colour, each with its own total.
  A tap opens that month above. Server-drawn; the strength of a square is measured inside its own month
  and its own unit, as on the big month, so a quiet month still reads.
*/
const NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const usd = (v: number) => `${v < 0 ? '−' : '+'}$${Math.abs(v).toLocaleString(undefined, { maximumFractionDigits: 0 })}`;
const tone = (v: number) => (v > 0 ? 'rgb(var(--outcome-win))' : v < 0 ? 'rgb(var(--outcome-loss))' : 'var(--text-dim)');

export function YearStrip({ year, months, open, today, hrefs, prev, next }: {
  year: number; months: YearMonth[]; /** The month shown above, YYYY-MM. */ open: string; today: string;
  /** One address per month, with the calendar's filter kept. */ hrefs: string[]; prev: string; next: string;
}) {
  const taken = months.reduce((a, m) => a + m.taken, 0);
  const r = months.reduce((a, m) => a + m.r, 0);
  const traded = months.filter((m) => m.taken);
  const pnl = traded.length && traded.every((m) => m.pnl != null) ? traded.reduce((a, m) => a + (m.pnl ?? 0), 0) : null;
  const year4 = 'grid size-6 place-items-center rounded-full text-[13px] leading-none transition-colors hover:bg-[var(--glass-fill-strong)]';
  return (
    <section className="glass lg-card rounded-[calc(22px*var(--rk))] px-5 py-3.5" data-year-strip={year}>
      <div className="mb-2 flex items-center justify-between gap-3">
        <div className="flex items-center gap-1">
          <Link href={prev} prefetch={false} scroll={false} aria-label={`The same month in ${year - 1}`} title={String(year - 1)} className={year4} style={{ color: 'var(--text-dim)' }}>‹</Link>
          <h2 className="text-[14px] font-semibold tabular-nums tracking-tight">{year}</h2>
          <Link href={next} prefetch={false} scroll={false} aria-label={`The same month in ${year + 1}`} title={String(year + 1)} className={year4} style={{ color: 'var(--text-dim)' }}>›</Link>
        </div>
        <p className="text-[12px] tabular-nums" style={{ color: 'var(--text-faint)' }} data-year-total>
          {taken ? <>{taken} trade{taken === 1 ? '' : 's'} · <b className="font-semibold" style={{ color: tone(pnl ?? r) }} data-money={pnl != null ? '' : undefined}>{pnl != null ? usd(pnl) : `${signed(r, 1)}R`}</b></> : 'Nothing traded this year'}
        </p>
      </div>
      <div className="grid grid-cols-3 gap-x-3 gap-y-2 sm:grid-cols-4 lg:grid-cols-6 xl:grid-cols-12">
        {months.map((m, i) => {
          const on = m.month === open;
          const max = Math.max(0.0001, ...m.days.map((d) => Math.abs(d?.value ?? 0)));
          const v = m.pnl ?? m.r;
          return (
            <Link key={m.month} href={hrefs[i]} prefetch={false} scroll={false} data-year-month={m.month} aria-current={on ? 'date' : undefined}
              title={m.taken ? `${NAMES[i]} ${year}: ${m.taken} trade${m.taken === 1 ? '' : 's'} on ${m.tradedDays} day${m.tradedDays === 1 ? '' : 's'}` : `${NAMES[i]} ${year}: nothing traded`}
              className="min-w-0 rounded-[calc(12px*var(--rk))] px-2 py-1.5 transition-colors hover:bg-[var(--glass-fill-strong)]"
              style={on ? { background: 'rgb(var(--accent) / 0.12)', boxShadow: 'inset 0 0 0 1px rgb(var(--accent) / 0.35)' } : undefined}>
              <span className="mb-1 flex items-baseline justify-between gap-1 text-[11px]">
                <span className="font-semibold" style={{ color: on ? 'var(--text)' : 'var(--text-dim)' }}>{NAMES[i]}</span>
                <span className="truncate font-semibold tabular-nums" style={{ color: m.taken ? tone(v) : 'var(--text-faint)' }} data-money={m.pnl != null ? '' : undefined}>
                  {m.taken ? (m.pnl != null ? usd(m.pnl) : `${signed(m.r, 1)}R`) : '—'}
                </span>
              </span>
              <span className="grid grid-cols-7 gap-[2px]" aria-hidden>
                {m.days.map((d, k) => (
                  <span key={d?.day ?? `x${k}`} className="h-[clamp(6px,1.05vh,11px)] rounded-[2.5px]"
                    style={{
                      background: !d ? 'transparent' : d.value == null ? 'var(--card-track, var(--glass-stroke))'
                        : d.value === 0 ? 'rgb(var(--outcome-neutral) / 0.5)'
                          : `rgb(var(${d.value > 0 ? '--outcome-win' : '--outcome-loss'}) / ${(0.35 + 0.6 * (Math.abs(d.value) / max)).toFixed(2)})`,
                      outline: d?.day === today ? '1.5px solid rgb(var(--accent))' : undefined,
                    }} />
                ))}
              </span>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
