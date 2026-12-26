'use client';

import { signed } from '@/lib/signed';
/**
 * The Stats board's chart kit: one set of charts every widget draws with, so
 * axes, colours, labels and dark mode match everywhere. Colours come from a
 * tone (good / bad / watch / neutral / accent / muted), mapped to the board's
 * semantic palette by CSS variables (--sem-good …) set on the board.
 *
 * Labels sit on the lines, not in legends. Charts fill their box; text never
 * stretches (the SVG stretches, the labels are HTML on top).
 */
import { useId, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { BarItem, Series, Tone } from '@/lib/dashboard/vm';

/*
  Every chart answers the mouse: a crosshair on lines, the bar or cell under the pointer lit and the rest
  dimmed, and a card beside the cursor with the exact figures. A click pins the point (a second click, or
  clicking elsewhere on the chart, lets it go). The card lives on the page (a portal), so a tile's clipped
  edge never cuts it off.
*/
type Pt = { x: number; y: number };
const pointer = (e: React.MouseEvent): Pt => ({ x: e.clientX, y: e.clientY });

/** The card beside the cursor: flips left or up near the window's edge. */
export function FloatTip({ at, children }: { at: Pt | null; children: ReactNode }) {
  if (!at || typeof document === 'undefined') return null;
  const left = at.x > window.innerWidth - 260;
  const up = at.y > window.innerHeight - 150;
  return createPortal(
    <div className="pointer-events-none fixed z-[200] max-w-[15rem] rounded-[calc(10px*var(--rk))] border px-2.5 py-1.5 text-[11.5px] leading-snug shadow-xl"
      style={{ left: left ? undefined : at.x + 14, right: left ? window.innerWidth - at.x + 14 : undefined, top: up ? undefined : at.y + 12, bottom: up ? window.innerHeight - at.y + 12 : undefined,
        borderColor: 'var(--glass-stroke)', background: 'color-mix(in srgb, var(--bg-raised) 96%, transparent)', color: 'var(--text)', backdropFilter: 'blur(8px)' }}
      data-chart-tip>
      {children}
    </div>,
    document.body,
  );
}
const TipHead = ({ children, pinned }: { children: ReactNode; pinned?: boolean }) => (
  <div className="mb-0.5 flex items-baseline justify-between gap-3 text-[10px] font-semibold uppercase tracking-[0.08em]" style={{ color: 'var(--text-faint)' }}>
    <span className="truncate">{children}</span>{pinned && <span style={{ color: 'rgb(var(--accent))' }}>pinned</span>}
  </div>
);
const TipRow = ({ label, value, color }: { label: ReactNode; value: ReactNode; color?: string }) => (
  <div className="flex items-baseline justify-between gap-3"><span className="truncate" style={{ color: 'var(--text-dim)' }}>{label}</span><span className="shrink-0 font-semibold tabular-nums" style={{ color }}>{value}</span></div>
);
const num = (v: number, unit = 'R', dp = 2) => `${v < 0 ? '−' : v > 0 && unit !== '%' ? '+' : ''}${Math.abs(v).toFixed(dp)}${unit}`;

export type Hue = Tone | 'accent' | 'muted';
export const hue = (t: Hue, alpha = 1): string => {
  const v = t === 'good' ? '--sem-good' : t === 'bad' ? '--sem-bad' : t === 'watch' ? '--sem-watch' : t === 'accent' ? '--accent' : null;
  if (v) return alpha === 1 ? `rgb(var(${v}))` : `rgb(var(${v}) / ${alpha})`;
  return t === 'muted' ? 'var(--text-faint)' : 'var(--text-dim)';
};
const W = 1000;

function domain(xs: number[], zero: boolean): [number, number] {
  let lo = Math.min(...xs); let hi = Math.max(...xs);
  if (zero) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return [0, 1];
  if (lo === hi) { lo -= 1; hi += 1; }
  const pad = (hi - lo) * 0.06;
  return [lo - pad, hi + pad];
}

/** Line / area / dots, any number of series, optional bands, labels at the line ends. */
export function LineChart({ series, band, band2, zero, style = 'line', unit = 'R', labels = true, height = 300, xName = 'Trade', interactive = true }: {
  series: Series[]; band?: { lo: number[]; hi: number[] }; band2?: { lo: number[]; hi: number[] };
  zero?: boolean; style?: 'line' | 'area' | 'dots' | 'bars'; unit?: string; labels?: boolean; height?: number;
  /** What one step along the line is ("Trade 34 of 120"). */
  xName?: string; interactive?: boolean;
}) {
  const [hov, setHov] = useState<{ i: number; at: Pt } | null>(null);
  const [pin, setPin] = useState<number | null>(null);
  const fade = useId();
  const H = height;
  const all = [...series.flatMap((s) => s.values), ...(band ? [...band.lo, ...band.hi] : []), ...(band2 ? [...band2.lo, ...band2.hi] : [])];
  if (!all.length) return null;
  const [lo, hi] = domain(all, !!zero);
  const len = Math.max(2, ...series.map((s) => s.values.length), band?.lo.length ?? 0);
  const x = (i: number) => (i / (len - 1)) * W;
  const y = (v: number) => (1 - (v - lo) / (hi - lo)) * H;
  const path = (vs: number[]) => vs.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
  const area = (a: number[], b: number[]) => `${path(a)}${b.map((v, i) => `L${x(b.length - 1 - i).toFixed(1)},${y(b[b.length - 1 - i]).toFixed(1)}`).join('')}Z`;
  const ends = series.filter((s) => s.values.length).map((s) => ({ s, top: (y(s.values[s.values.length - 1]) / H) * 100, left: (x(s.values.length - 1) / W) * 100 }));
  // Labels that would overlap are pushed apart.
  ends.sort((a, b) => a.top - b.top);
  for (let i = 1; i < ends.length; i++) if (ends[i].top - ends[i - 1].top < 9) ends[i].top = ends[i - 1].top + 9;
  const fmt = (v: number) => `${signed(v, 1)}${unit}`;
  const focus = pin ?? hov?.i ?? null;
  const pickAt = (e: React.MouseEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return Math.round(Math.max(0, Math.min(1, (e.clientX - r.left) / Math.max(1, r.width))) * (len - 1));
  };
  return (
    <div className={`relative h-full w-full ${interactive ? 'cursor-crosshair' : ''}`} data-chart="line"
      onMouseMove={interactive ? (e) => setHov({ i: pickAt(e), at: pointer(e) }) : undefined}
      onMouseLeave={interactive ? () => setHov(null) : undefined}
      onClick={interactive ? (e) => { const i = pickAt(e); setPin((p) => (p === i ? null : i)); } : undefined}>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible">
        {style === 'area' && series[0] && (
          <defs>
            {/* The colour under the line, strong at the line and gone at the bottom. */}
            <linearGradient id={fade} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor={hue(series[0].tone)} stopOpacity="0.38" />
              <stop offset="1" stopColor={hue(series[0].tone)} stopOpacity="0" />
            </linearGradient>
          </defs>
        )}
        {[0.25, 0.5, 0.75].map((f) => <line key={f} x1={0} x2={W} y1={H * f} y2={H * f} stroke="var(--glass-stroke)" strokeWidth={1} vectorEffect="non-scaling-stroke" opacity={0.6} />)}
        {band2 && <path d={area(band2.hi, band2.lo)} fill={hue('accent', 0.06)} />}
        {band && <path d={area(band.hi, band.lo)} fill={hue('accent', 0.13)} />}
        {(zero || (lo < 0 && hi > 0)) && <line x1={0} x2={W} y1={y(0)} y2={y(0)} stroke="var(--text-faint)" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />}
        {series.map((s, k) => s.values.length > 0 && (
          style === 'dots' ? s.values.map((v, i) => <circle key={`${k}-${i}`} cx={x(i)} cy={y(v)} r={3} fill={hue(s.tone)} vectorEffect="non-scaling-stroke" />)
            : style === 'bars' ? s.values.map((v, i) => <rect key={`${k}-${i}`} x={x(i) - W / len / 2.6} width={W / len / 1.3} y={Math.min(y(v), y(0))} height={Math.abs(y(v) - y(0))} fill={hue(s.tone, 0.75)} />)
              : (
                <g key={k}>
                  {style === 'area' && k === 0 && <path d={`${path(s.values)}L${x(s.values.length - 1)},${y(Math.max(lo, Math.min(0, hi)))}L0,${y(Math.max(lo, Math.min(0, hi)))}Z`} fill={`url(#${fade})`} />}
                  <path d={path(s.values)} fill="none" stroke={hue(s.tone)} strokeWidth={k === 0 ? 2.25 : 1.75} strokeDasharray={s.dashed ? '5 5' : undefined} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
                </g>
              )
        ))}
      </svg>
      {labels && ends.map(({ s, top, left }) => (
        <span key={s.label} className="pointer-events-none absolute whitespace-nowrap rounded-full px-1.5 text-[10.5px] font-semibold tabular-nums"
          style={{ right: `${Math.max(0, 100 - left)}%`, top: `${Math.min(92, Math.max(0, top))}%`, transform: 'translateY(-110%)', color: hue(s.tone), background: 'color-mix(in srgb, var(--bg-raised) 85%, transparent)' }}>
          {s.label} {fmt(s.values[s.values.length - 1])}
        </span>
      ))}
      {interactive && focus != null && (
        <>
          <div className="pointer-events-none absolute inset-y-0 w-px" style={{ left: `${(x(focus) / W) * 100}%`, background: pin != null ? 'rgb(var(--accent) / 0.8)' : 'var(--text-faint)' }} data-crosshair />
          {series.map((s) => s.values[focus] != null && (
            <span key={`d-${s.label}`} className="pointer-events-none absolute size-[9px] -translate-x-1/2 -translate-y-1/2 rounded-full"
              style={{ left: `${(x(focus) / W) * 100}%`, top: `${(y(s.values[focus]) / H) * 100}%`, background: hue(s.tone), boxShadow: '0 0 0 2px var(--bg-raised)' }} />
          ))}
        </>
      )}
      {interactive && focus != null && hov && (
        <FloatTip at={hov.at}>
          <TipHead pinned={pin != null}>{xName} {focus + 1} of {len}</TipHead>
          {series.filter((s) => s.values[focus] != null).map((s) => <TipRow key={s.label || 'v'} label={s.label || 'Value'} value={num(s.values[focus], unit)} color={hue(s.tone)} />)}
          {band && band.lo[focus] != null && <TipRow label="Likely range" value={`${num(band.lo[focus], unit, 1)} to ${num(band.hi[focus], unit, 1)}`} />}
          {focus > 0 && series[0]?.values[focus - 1] != null && <TipRow label="Step" value={num(series[0].values[focus] - series[0].values[focus - 1], unit)} color={series[0].values[focus] >= series[0].values[focus - 1] ? hue('good') : hue('bad')} />}
        </FloatTip>
      )}
    </div>
  );
}

export function Sparkline({ values, tone = 'accent', zero = true }: { values: number[]; tone?: Hue; zero?: boolean }) {
  if (values.length < 2) return null;
  return <LineChart series={[{ label: '', values, tone: tone as Series['tone'] }]} zero={zero} labels={false} height={80} style="area" />;
}

/** Bars, vertical or horizontal, with negative values around a zero line and optional intervals. */
/** `flow`: rows at their natural height from the top (inside a scroll box), not spread to fill. */
/**
 * `fit`: in a short fixed box, a row that does not fit whole wraps into a hidden second column instead of being cut through its text.
 * `bare`: columns without their numbers and labels, for a small tile; the tooltip still names each one.
 */
export function BarChart({ items, horizontal, marker, max, flow, fit, bare }: { items: BarItem[]; horizontal?: boolean; marker?: { value: number; label: string }; max?: number; flow?: boolean; fit?: boolean; bare?: boolean }) {
  const [hov, setHov] = useState<{ i: number; at: Pt } | null>(null);
  const [pin, setPin] = useState<number | null>(null);
  if (!items.length) return null;
  const focus = pin ?? hov?.i ?? null;
  const dim = (i: number) => (focus != null && focus !== i ? 0.4 : 1);
  const best = items.reduce((m, it) => Math.max(m, it.value), -Infinity);
  const hand = (i: number) => ({
    onMouseMove: (e: React.MouseEvent) => setHov({ i, at: pointer(e) }),
    onMouseLeave: () => setHov(null),
    onClick: () => setPin((p) => (p === i ? null : i)),
    'data-bar-focus': focus === i ? '' : undefined,
  });
  const tip = focus != null && hov && items[focus] && (
    <FloatTip at={hov.at}>
      <TipHead pinned={pin != null}>{items[focus].label}</TipHead>
      <div className="text-[15px] font-semibold tabular-nums" style={{ color: hue(items[focus].tone) }}>{items[focus].display}</div>
      {items[focus].sub && <div style={{ color: 'var(--text-dim)' }}>{items[focus].sub}</div>}
      {items[focus].lo != null && items[focus].hi != null && <TipRow label="Likely between" value={`${items[focus].lo!.toFixed(2)} and ${items[focus].hi!.toFixed(2)}`} />}
      {marker && <TipRow label={`vs ${marker.label}`} value={max === 1 ? `${signed((items[focus].value - marker.value) * 100, 0)} pts` : signed(items[focus].value - marker.value, 2)} color={items[focus].value >= marker.value ? hue('good') : hue('bad')} />}
      {items.length > 1 && <TipRow label="Rank" value={`${[...items].sort((a, b) => b.value - a.value).findIndex((x) => x === items[focus]) + 1} of ${items.length}${items[focus].value === best ? ' · top' : ''}`} />}
    </FloatTip>
  );
  const vals = items.flatMap((i) => [i.value, i.lo ?? i.value, i.hi ?? i.value, ...(marker ? [marker.value] : [])]);
  let lo = Math.min(0, ...vals); let hi = max ?? Math.max(0, ...vals);
  if (lo === hi) hi = lo + 1;
  if (max == null) { const pad = (hi - lo) * 0.05; lo = lo < 0 ? lo - pad : lo; hi += pad; }
  const pos = (v: number) => ((v - lo) / (hi - lo)) * 100;
  if (horizontal) {
    return (
      <div className={`flex flex-col ${flow ? 'gap-2 py-0.5' : `h-full justify-center ${fit ? 'flex-wrap content-start gap-x-8 overflow-hidden' : ''} gap-y-[clamp(4px,1.6vh,12px)]`}`} data-chart="bars-h">
        {tip}
        {items.map((it, i) => (
          <div key={it.label} className={`grid ${fit ? 'w-full' : ''} cursor-pointer items-center gap-3 rounded-[calc(6px*var(--rk))] transition-[opacity,background-color] duration-150`} {...hand(i)}
            style={{ gridTemplateColumns: 'minmax(5rem, 34%) 1fr auto', opacity: dim(i), background: focus === i ? 'var(--glass-fill)' : undefined }}>
            <span className="truncate text-[12px]" style={{ color: focus === i ? 'var(--text)' : 'var(--text-dim)', fontWeight: focus === i ? 600 : undefined }}>{it.label}{it.sub ? <span style={{ color: 'var(--text-faint)' }}> · {it.sub}</span> : null}</span>
            <div className={`relative ${flow ? 'h-2.5' : 'h-[clamp(8px,1.6vh,14px)]'} rounded-full`} style={{ background: 'var(--glass-fill-strong)' }}>
              <div className="absolute inset-y-0 rounded-full transition-[box-shadow] duration-150" style={{ left: `${Math.min(pos(0), pos(it.value))}%`, width: `${Math.max(0.8, Math.abs(pos(it.value) - pos(0)))}%`, background: hue(it.tone, focus === i ? 1 : 0.8), boxShadow: focus === i ? `0 0 10px ${hue(it.tone, 0.5)}` : undefined }} />
              {it.lo != null && it.hi != null && <div className="absolute top-1/2 h-px" style={{ left: `${pos(it.lo)}%`, width: `${pos(it.hi) - pos(it.lo)}%`, background: 'var(--text)', opacity: 0.55 }} />}
              {marker && <div className="absolute -inset-y-1 w-px" style={{ left: `${pos(marker.value)}%`, background: 'var(--text-faint)' }} title={marker.label} />}
            </div>
            <span className="text-right text-[11.5px] font-semibold tabular-nums">{it.display}</span>
          </div>
        ))}
      </div>
    );
  }
  const z = pos(0);
  return (
    <div className="flex h-full items-stretch gap-[3%]" data-chart="bars">
      {tip}
      {items.map((it, i) => {
        const top = Math.max(pos(it.value), z); const bottom = Math.min(pos(it.value), z);
        return (
          <div key={it.label} className="flex min-w-0 flex-1 cursor-pointer flex-col items-center transition-opacity duration-150" {...hand(i)} style={{ opacity: dim(i) }}>
            <div className="relative w-full flex-1">
              <div className="absolute rounded-[calc(6px*var(--rk))] transition-all duration-150" style={{ left: focus === i ? '6%' : '12%', right: focus === i ? '6%' : '12%', bottom: `${bottom}%`, height: `${Math.max(1, top - bottom)}%`, background: it.value >= 0 ? `linear-gradient(180deg, ${hue(it.tone, focus === i ? 1 : 0.9)}, ${hue(it.tone, focus === i ? 0.7 : 0.45)})` : `linear-gradient(0deg, ${hue(it.tone, focus === i ? 1 : 0.9)}, ${hue(it.tone, focus === i ? 0.7 : 0.45)})`, boxShadow: focus === i ? `0 0 14px ${hue(it.tone, 0.45)}` : undefined }} />
              {!bare && <span className="absolute inset-x-0 text-center text-[10.5px] font-semibold tabular-nums" style={{ bottom: `calc(${top}% + 2px)` }}>{it.display}</span>}
              {marker && <div className="absolute inset-x-0 h-px" style={{ bottom: `${pos(marker.value)}%`, background: 'var(--text-faint)' }} />}
            </div>
            {!bare && <span className="mt-1 w-full truncate text-center text-[10.5px]" style={{ color: 'var(--text-faint)' }}>{it.label}</span>}
          </div>
        );
      })}
    </div>
  );
}

/** A ring: share 0–1. Nothing drawn at 0 (no stray round cap). */
export function Ring({ share, tone, size = 92, label }: { share: number; tone: Hue; size?: number; label?: string }) {
  const r = 40; const c = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} aria-label={label} className="transition-transform duration-200 hover:scale-[1.06]">
      {label && <title>{`${label}: ${Math.round(share * 100)}%`}</title>}
      <circle cx="50" cy="50" r={r} fill="none" stroke="var(--glass-stroke)" strokeWidth="9" />
      {share > 0 && <circle cx="50" cy="50" r={r} fill="none" stroke={hue(tone)} strokeWidth="9" strokeLinecap="round" strokeDasharray={`${c * Math.min(1, share)} ${c}`} transform="rotate(-90 50 50)" />}
      <text x="50" y="56" textAnchor="middle" fontSize="19" fontWeight="600" fill="var(--text)">{Math.round(share * 100)}%</text>
    </svg>
  );
}

/** A heatmap: one hue for above zero (the accent), the loss colour below; faded where the sample is thin. */
export function Heatmap({ rows, cols, cells, minN = 5 }: { rows: string[]; cols: string[]; cells: Array<{ r: number; c: number; value: number; n: number; display: string }>; minN?: number }) {
  const [hov, setHov] = useState<{ r: number; c: number; at: Pt } | null>(null);
  const [pin, setPin] = useState<{ r: number; c: number } | null>(null);
  const f = pin ?? hov;
  const max = Math.max(0.25, ...cells.map((c) => Math.abs(c.value)));
  const at = new Map(cells.map((c) => [`${c.r}:${c.c}`, c]));
  return (
    <div className="grid h-full gap-1" style={{ gridTemplateColumns: `auto repeat(${cols.length}, minmax(0, 1fr))`, gridTemplateRows: `auto repeat(${rows.length}, minmax(0, 1fr))` }} data-chart="heat">
      <span />
      {cols.map((c, ci) => <span key={c} className="truncate text-center text-[10px] transition-colors" style={{ color: f?.c === ci ? 'var(--text)' : 'var(--text-faint)', fontWeight: f?.c === ci ? 700 : undefined }}>{c}</span>)}
      {rows.map((r, ri) => [
        <span key={r} className="self-center pr-2 text-[10.5px] transition-colors" style={{ color: f?.r === ri ? 'var(--text)' : 'var(--text-dim)', fontWeight: f?.r === ri ? 700 : undefined }}>{r}</span>,
        ...cols.map((c, ci) => {
          const cell = at.get(`${ri}:${ci}`);
          if (!cell) return <div key={`${r}${c}`} className="rounded-[calc(6px*var(--rk))]" style={{ background: 'var(--glass-fill)' }} />;
          // Capped at about half strength: the label sits on every cell in the theme's own ink, and above ~0.55
          // neither ink clears 4:1 on the mid-strength fills of every theme (contrast sweep, Dec 15).
          const a = 0.12 + 0.4 * Math.min(1, Math.abs(cell.value) / max);
          const on = f?.r === ri && f?.c === ci;
          const line = f && (f.r === ri || f.c === ci);
          return (
            <div key={`${r}${c}`} className="grid min-h-0 cursor-pointer place-items-center rounded-[calc(6px*var(--rk))] text-[10.5px] font-semibold tabular-nums transition-[transform,opacity,box-shadow] duration-150"
              onMouseMove={(e) => setHov({ r: ri, c: ci, at: pointer(e) })} onMouseLeave={() => setHov(null)}
              onClick={() => setPin((p) => (p && p.r === ri && p.c === ci ? null : { r: ri, c: ci }))} data-heat-focus={on ? '' : undefined}
              // --heat-k: a theme whose outcome colours are light pastels on a mid ground (Smoke) scales the fill
              // down, or its own light type would sit on a light cell.
              style={{ background: `rgb(var(${cell.value >= 0 ? '--accent' : '--sem-bad'}) / calc(${a.toFixed(3)} * var(--heat-k, 1)))`, opacity: (cell.n < minN ? 0.35 : 1) * (f && !line ? 0.55 : 1),
                color: 'var(--text)',
                transform: on ? 'scale(1.08)' : undefined, boxShadow: on ? '0 0 0 2px var(--text), 0 6px 16px -6px rgb(0 0 0 / 0.4)' : undefined, zIndex: on ? 2 : undefined }}>
              {cell.display}
            </div>
          );
        }),
      ])}
      {f && hov && (() => {
        const cell = at.get(`${f.r}:${f.c}`);
        return (
          <FloatTip at={hov.at}>
            <TipHead pinned={pin != null}>{rows[f.r]} · {cols[f.c]}</TipHead>
            {cell ? (
              <>
                <div className="text-[15px] font-semibold tabular-nums" style={{ color: cell.value >= 0 ? hue('accent') : hue('bad') }}>{cell.display}</div>
                <TipRow label="Trades" value={cell.n} />
                {cell.n < minN && <div className="text-[10.5px]" style={{ color: 'rgb(var(--amber))' }}>Thin: under {minN} trades, read it as an anecdote.</div>}
              </>
            ) : <div style={{ color: 'var(--text-faint)' }}>No trades here.</div>}
          </FloatTip>
        );
      })()}
    </div>
  );
}

/** A row of dots, filled where something happened (the last 30 trades). */
export function Strip({ cells, tone = 'watch' }: { cells: Array<{ id: string; hit: boolean; title?: string }>; tone?: Hue }) {
  return (
    <div className="flex items-center gap-[3px]" data-chart="strip">
      {cells.map((c) => (
        <a key={c.id} href={`/trade/${c.id}`} title={c.title} className="block aspect-square min-w-0 flex-1 rounded-full transition-transform duration-150 hover:scale-[1.6]" style={{ maxWidth: 11,
          ...(c.hit ? { background: hue(tone), boxShadow: `0 0 5px ${hue(tone, 0.55)}` } : { border: '1.5px solid var(--glass-stroke)' }) }} />
      ))}
    </div>
  );
}
