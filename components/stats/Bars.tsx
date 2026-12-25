'use client';

import { CountUp } from '@/components/ui/CountUp';
import { MIN_SAMPLE } from '@/lib/domain';

/**
 * How many trades a figure stands on, and whether that is enough.
 *
 * Every card says its n. Under MIN_SAMPLE the card greys out and says so in
 * words — a number from eight trades looks exactly like a number from eighty
 * until it is marked, and it is the one most likely to change your trading.
 */
function Sample({ n }: { n: number }) {
  const thin = n < MIN_SAMPLE;
  return (
    <span data-sample={n}
      title={thin ? `Fewer than ${MIN_SAMPLE} trades: read it as a hint, not a verdict.` : undefined}
      className={`shrink-0 whitespace-nowrap tabular-nums leading-tight ${thin ? 'rounded-full border px-2 py-0.5 text-[10px] font-medium' : 'text-right text-[10.5px]'}`}
      style={thin
        ? { color: 'rgb(var(--amber))', borderColor: 'rgb(var(--amber) / 0.35)', background: 'rgb(var(--amber) / 0.08)' }
        : { color: 'var(--text-faint)' }}>
      n = {n}{thin && <span data-thin> · small sample</span>}
    </span>
  );
}


/** A single headline number. The row of these is the first thing you read. */
export function Stat({
  label, value, sub, tone, n, range, read, money,
}: {
  label: string; value: string; sub?: string; tone?: 'win' | 'loss' | null; n?: number;
  /** A money figure: blurred when Hide P&L is on. */
  money?: boolean;
  /** The 95% range around `value`, already formatted ("likely 33–79%"). */
  range?: string | null;
  /** What the range says, in a word or three, and how to colour it. */
  read?: { text: string; tone: 'win' | 'loss' | null } | null;
}) {
  const color = tone === 'win' ? 'rgb(var(--outcome-win))'
    : tone === 'loss' ? 'rgb(var(--outcome-loss))'
    : 'var(--text)';
  return (
    <div className="glass lg-card rounded-[calc(18px*var(--rk))] px-4 py-3.5" data-card>
      <div className="flex items-start justify-between gap-2">
        <div className="text-[10px] uppercase tracking-[0.08em]" style={{ color: 'var(--text-faint)' }}>
          {label}
        </div>
        {n != null && <Sample n={n} />}
      </div>
      <div className="mt-1.5 tabular-nums text-[19px] font-semibold leading-none" style={{ color }} data-money={money ? '' : undefined}>
        <CountUp text={value} />
      </div>
      {sub && (
        <div className="mt-1.5 text-[11px] leading-snug" style={{ color: 'var(--text-faint)' }} data-money={money ? '' : undefined}>{sub}</div>
      )}
      {range && (
        <div
          className="mt-1 flex flex-wrap items-baseline gap-x-1.5 text-[10.5px] leading-snug tabular-nums"
          style={{ color: 'var(--text-faint)' }}
          title="95% range: where the true number most likely sits, given how few or many trades this is"
          data-range
        >
          <span>{range}</span>
          {read && (
            <span
              className="font-medium"
              style={{ color: read.tone === 'win' ? 'rgb(var(--outcome-win))' : read.tone === 'loss' ? 'rgb(var(--outcome-loss))' : 'var(--text-dim)' }}
              data-range-read
            >
              · {read.text}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

export function Panel({ title, note, n, children, tight = false, fill = false }: {
  /** As tall as its place, its content taking the height left under the title. */
  fill?: boolean;
  title: string; note?: string; children: React.ReactNode;
  /** A page that must fit the window: less padding, the note on one line (all of it on hover). */
  tight?: boolean;
  /** The sample under this card. Shown, and greyed under MIN_SAMPLE. */
  n?: number;
}) {
  return (
    /*
      Always drawn at full strength. A card on too few trades used to be
      dimmed to 62% and turned grey — and with a young journal that was every
      card, so the whole page looked fogged. The sample badge in the corner
      says "small sample" instead; the numbers stay readable.
    */
    <section className={`glass lg-card rounded-[calc(24px*var(--rk))] ${tight ? 'px-5 py-4' : 'p-6'} ${fill ? 'flex h-full flex-col' : ''}`} data-card>
      <div className="flex items-start justify-between gap-3">
        <h2 className="text-[14px] font-semibold tracking-tight">{title}</h2>
        {n != null && <Sample n={n} />}
      </div>
      {note && <p className={`${tight ? 'mb-2.5 line-clamp-2' : 'mb-4'} mt-1 text-[11px] leading-snug`} title={tight ? note : undefined} style={{ color: 'var(--text-faint)' }}>{note}</p>}
      <div className={`${note ? '' : tight ? 'mt-2.5' : 'mt-4'} ${fill ? 'flex min-h-0 flex-1 flex-col' : ''}`}>{children}</div>
    </section>
  );
}
