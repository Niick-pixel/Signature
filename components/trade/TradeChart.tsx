'use client';

import { Choice } from '@/components/ui/Select';
import { signed } from '@/lib/signed';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useConfirm } from '@/components/ui/Confirm';
import { SOURCE_ZONES, SOURCE_ZONE_LABEL, barsAround, tradeEntryAt, type Bar, type ExecutionRow, type SourceZone } from '@/lib/executions';
import { TIMEFRAMES, niceTicks, panView, position, priceDecimals, resample, zoomView, type Position, type Timeframe } from '@/lib/chart';
import type { Trade } from '@/lib/types';

const H = 340; const PAD_L = 8; const PAD_R = 74; const PAD_T = 14; const PAD_B = 26;
const WIN = 'rgb(var(--outcome-win))'; const LOSS = 'rgb(var(--outcome-loss))'; const ACCENT = 'rgb(var(--accent))';

type View = { from: number; to: number };
type Tag = { y: number; text: string; color: string; solid?: boolean };

const fmtR = (v: number | null) => (v == null ? '—' : `${signed(v, 2)}R`);
const hhmm = (t: string) => t.slice(11, 16);

/** Price pills on the right-hand axis, nudged apart so none sits on another. */
function AxisTags({ tags, x }: { tags: Tag[]; x: number }) {
  const sorted = [...tags].sort((a, b) => a.y - b.y);
  for (let i = 1; i < sorted.length; i++) if (sorted[i].y - sorted[i - 1].y < 17) sorted[i] = { ...sorted[i], y: sorted[i - 1].y + 17 };
  return (
    <g>
      {sorted.map((t) => (
        <g key={`${t.text}-${t.color}`}>
          <rect x={x + 2} y={t.y - 8} width={PAD_R - 6} height={16} rx={8} fill={t.solid ? t.color : 'var(--bg-raised)'} stroke={t.color} strokeWidth={1} />
          <text x={x + 2 + (PAD_R - 6) / 2} y={t.y + 3.5} fontSize={10} fontWeight={600} textAnchor="middle" fill={t.solid ? 'var(--bg-raised)' : t.color} className="tabular-nums">{t.text}</text>
        </g>
      ))}
    </g>
  );
}

/**
 * The position as TradingView's long/short tool draws it: a green box from the entry to the target, a red one to
 * the stop, each with its R, between the entry and the exit.
 */
function PositionBox({ pos, x0, x1, y, dec }: { pos: Position; x0: number; x1: number; y: (v: number) => number; dec: number }) {
  if (x1 <= x0) return null;
  const w = x1 - x0;
  const box = (to: number, color: string, label: string, isTarget: boolean) => {
    const a = y(pos.entry); const b = y(to);
    const top = Math.min(a, b); const hgt = Math.max(1, Math.abs(a - b));
    // The label sits at the far edge of its box, away from the entry line.
    const ly = b < a ? top + 12 : top + hgt - 5;
    return (
      <g data-chart-box={isTarget ? 'target' : 'stop'}>
        <rect x={x0} y={top} width={w} height={hgt} fill={color} fillOpacity={0.13} stroke={color} strokeOpacity={0.35} strokeWidth={1} />
        {w > 70 && hgt > 15 && <text x={x0 + 6} y={ly} fontSize={10} fontWeight={600} fill={color}>{label}</text>}
      </g>
    );
  };
  const pts = (v: number) => Math.abs(v - pos.entry).toFixed(dec);
  return (
    <g data-chart-position>
      {pos.target != null && box(pos.target, WIN, `Target ${pos.targetR != null ? `${pos.targetR.toFixed(2)}R · ` : ''}${pts(pos.target)}`, true)}
      {pos.stop != null && box(pos.stop, LOSS, `Stop 1R · ${pts(pos.stop)}`, false)}
      <line x1={x0} x2={x1} y1={y(pos.entry)} y2={y(pos.entry)} stroke={ACCENT} strokeWidth={1.5} />
    </g>
  );
}

/**
 * Candles around the trade, drawn from a price file kept on this computer
 * (TradingView, NinjaTrader or Sierra export — no feeds). Scroll to zoom, drag
 * to pan, double-click to fit; 1, 5 or 15 minutes. The position is drawn as a
 * box — target green, stop red — between the entry and the exit. Replay steps
 * through it bar by bar, showing only what was known at each bar. With no
 * price file, the position alone, from the prices logged on the trade.
 */
export function TradeChart({ tradeId, bars, trade, exec, pad, zone: defaultZone }: {
  tradeId: string; bars: Bar[] | null; trade: Trade; exec: ExecutionRow | null; pad: number; zone: SourceZone;
}) {
  const router = useRouter();
  const confirm = useConfirm();
  const file = useRef<HTMLInputElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(760);
  const [zone, setZone] = useState<SourceZone>(defaultZone);
  const [others, setOthers] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; bad: boolean } | null>(null);
  const [hover, setHover] = useState<{ i: number; price: number; px: number; py: number } | null>(null);
  const [tf, setTf] = useState<Timeframe>(1);
  const [view, setView] = useState<View | null>(null);
  const [dragging, setDragging] = useState(false);
  const [intro, setIntro] = useState(true);
  // Replay: the last bar shown, or null for the whole chart.
  const [cursor, setCursor] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const drag = useRef<{ x: number; view: View } | null>(null);

  useEffect(() => {
    const el = box.current; if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(320, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => { const t = window.setTimeout(() => setIntro(false), 1400); return () => window.clearTimeout(t); }, []);

  const entryAt = exec?.entry_at ?? tradeEntryAt(trade);
  const exitAt = exec?.exit_at ?? (trade.exit_time ? `${trade.date.slice(0, 10)}T${trade.exit_time.slice(0, 5)}:00` : null);
  const shown = useMemo(() => (bars ? barsAround(bars, entryAt, exitAt, pad, pad) : []), [bars, entryAt, exitAt, pad]);
  const data = useMemo(() => resample(shown, tf), [shown, tf]);
  const n = data.length;
  const v: View = view ?? { from: 0, to: Math.max(0, n - 1) };

  const replaying = cursor != null;
  // Playing stops by itself at the last bar: nothing to set, it simply is not running there.
  const running = playing && cursor != null && cursor < n - 1;
  useEffect(() => {
    if (!running) return;
    const id = window.setTimeout(() => setCursor((c) => (c == null ? c : Math.min(n - 1, c + 1))), 450 / speed);
    return () => window.clearTimeout(id);
  }, [running, cursor, speed, n]);
  useEffect(() => {
    if (!replaying) return;
    // While replaying, the arrows step bars instead of moving to the next trade.
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA')) return;
      const k = e.key;
      if (k === ' ' || k === 'ArrowLeft' || k === 'ArrowRight' || k === 'Escape') { e.preventDefault(); e.stopPropagation(); }
      if (k === ' ') { if (!running && cursor != null && cursor >= n - 1) { setCursor(0); setPlaying(true); } else setPlaying(!running); }
      else if (k === 'ArrowLeft') { setPlaying(false); setCursor((c) => Math.max(0, (c ?? 0) - 1)); }
      else if (k === 'ArrowRight') { setPlaying(false); setCursor((c) => Math.min(n - 1, (c ?? 0) + 1)); }
      else if (k === 'Escape') { setPlaying(false); setCursor(null); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [replaying, n, running, cursor]);

  const plotW = W - PAD_L - PAD_R;
  const step = plotW / Math.max(1, v.to - v.from + 1);

  // The wheel zooms about the pointer. Not passive, so the page does not scroll under it.
  const onWheel = useCallback((e: WheelEvent) => {
    if (!n || !svg.current) return;
    e.preventDefault();
    const r = svg.current.getBoundingClientRect();
    const at = Math.min(1, Math.max(0, (((e.clientX - r.left) / r.width) * W - PAD_L) / plotW));
    setView((cur) => zoomView(cur ?? { from: 0, to: n - 1 }, n, e.deltaY > 0 ? 1.18 : 1 / 1.18, at));
  }, [n, W, plotW]);
  useEffect(() => {
    const el = svg.current; if (!el) return;
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [onWheel]);

  const upload = async (f: File) => {
    setBusy(true); setMsg(null);
    try {
      const r = await fetch(`/api/trades/${tradeId}/bars`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: await f.text(), zone, name: f.name, others }),
      });
      const j = await r.json() as { kept?: number; others?: number; error?: string };
      if (!r.ok) setMsg({ text: j.error ?? 'Could not read that file.', bad: true });
      else {
        setMsg(j.others ? { text: `Also charted ${j.others} other ${trade.instrument} trade${j.others === 1 ? '' : 's'} this file covers.`, bad: false } : null);
        setView(null); setCursor(null); router.refresh();
      }
    } catch { setMsg({ text: 'Could not read that file.', bad: true }); }
    setBusy(false);
  };
  const remove = async () => {
    if (!(await confirm({ title: 'Remove the chart?', body: 'The price bars for this trade are deleted. The trade is not touched.', action: 'Remove chart' }))) return;
    await fetch(`/api/trades/${tradeId}/bars`, { method: 'DELETE' });
    router.refresh();
  };

  const ctl = 'rounded-full border px-2.5 py-0.5 text-[11.5px] font-medium';
  const ctlStyle = { borderColor: 'var(--glass-stroke)', background: 'var(--glass-fill)' };
  const ctlOn = { ...ctlStyle, color: ACCENT, borderColor: 'rgb(var(--accent) / 0.5)' };

  const picker = (
    <div className="flex flex-wrap items-center gap-2 text-[11.5px]">
      <input ref={file} type="file" accept=".csv,.txt,text/csv" className="hidden" data-chart-file onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); e.target.value = ''; }} />
      <button type="button" disabled={busy} onClick={() => file.current?.click()} className="ui-btn ui-raw" data-variant="ghost" data-size="small" style={ctlStyle} data-chart-add>
        {busy ? 'Reading…' : bars ? 'Replace price file' : 'Add a price file'}
      </button>
      <label className="flex items-center gap-1.5" style={{ color: 'var(--text-faint)' }}>
        Its clock
        <Choice value={zone} onChange={(e) => setZone(e.target.value as SourceZone)} className="rounded-md border bg-transparent px-1.5 py-0.5"
          style={{ borderColor: 'var(--glass-stroke)', color: 'var(--text)' }}>
          {SOURCE_ZONES.map((z) => <option key={z} value={z}>{SOURCE_ZONE_LABEL[z]}</option>)}
        </Choice>
      </label>
      <label className="flex items-center gap-1.5" style={{ color: 'var(--text-faint)' }} title="Every other trade on this instrument that the file covers, and has no chart yet, gets one too.">
        <input type="checkbox" checked={others} onChange={(e) => setOthers(e.target.checked)} data-chart-others />
        Also chart my other {trade.instrument} trades in it
      </label>
      {bars && <button type="button" onClick={remove} className="underline-offset-2 hover:underline" style={{ color: 'var(--text-faint)' }}>Remove</button>}
      {msg && <span style={{ color: msg.bad ? LOSS : 'var(--text-dim)' }} data-chart-msg>{msg.text}</span>}
    </div>
  );

  const pos = position({ direction: trade.direction, entry_price: exec?.entry_price ?? trade.entry_price, stop_loss: trade.stop_loss, take_profit: trade.take_profit, exit_price: exec?.exit_price ?? trade.exit_price });

  /* ── no candles: the position alone ── */
  if (!n) {
    if (!pos || (pos.stop == null && pos.target == null)) {
      return (
        <div ref={box} data-trade-chart="empty">
          <p className="mb-3 text-[12px]" style={{ color: 'var(--text-faint)' }}>
            {bars ? 'The bars saved for this trade fall outside the window around it.'
              : 'No chart yet. Export 1-minute bars around this trade from TradingView, NinjaTrader or Sierra (time, open, high, low, close) and add the file — only the two hours either side are kept.'}
          </p>
          {picker}
        </div>
      );
    }
    const levels = [pos.entry, pos.stop, pos.target, pos.exit].filter((p): p is number => p != null);
    const lo0 = Math.min(...levels); const hi0 = Math.max(...levels); const sp = (hi0 - lo0) || Math.abs(pos.entry) * 0.001 || 1;
    const lo = lo0 - sp * 0.18; const hi = hi0 + sp * 0.18;
    const SH = 220;
    const y = (p: number) => PAD_T + (1 - (p - lo) / (hi - lo)) * (SH - PAD_T - PAD_B);
    const dec = priceDecimals(levels);
    const x0 = PAD_L + plotW * 0.12; const x1 = PAD_L + plotW * 0.82;
    const tags: Tag[] = [
      { y: y(pos.entry), text: pos.entry.toFixed(dec), color: ACCENT, solid: true },
      ...(pos.target != null ? [{ y: y(pos.target), text: pos.target.toFixed(dec), color: WIN }] : []),
      ...(pos.stop != null ? [{ y: y(pos.stop), text: pos.stop.toFixed(dec), color: LOSS }] : []),
      ...(pos.exit != null ? [{ y: y(pos.exit), text: pos.exit.toFixed(dec), color: 'var(--text-dim)' }] : []),
    ];
    return (
      <div ref={box} data-trade-chart="position">
        <svg viewBox={`0 0 ${W} ${SH}`} className="w-full select-none" role="img" aria-label="The position: entry, stop, target and exit">
          <PositionBox pos={pos} x0={x0} x1={x1} y={y} dec={dec} />
          <path d={pos.direction > 0 ? `M${x0} ${y(pos.entry) + 6} l-6 10 h12 z` : `M${x0} ${y(pos.entry) - 6} l-6 -10 h12 z`} fill={ACCENT} />
          {pos.exit != null && (
            <g>
              <line x1={x0} x2={x1} y1={y(pos.entry)} y2={y(pos.exit)} stroke="var(--text-faint)" strokeDasharray="3 4" />
              <circle cx={x1} cy={y(pos.exit)} r={5} fill={(pos.exitR ?? 0) >= 0 ? WIN : LOSS} stroke="var(--bg-raised)" strokeWidth={1.5} />
              {pos.exitR != null && <text x={x1 - 8} y={y(pos.exit) - 9} fontSize={11} fontWeight={700} textAnchor="end" fill={pos.exitR >= 0 ? WIN : LOSS}>Out {fmtR(pos.exitR)}</text>}
            </g>
          )}
          <AxisTags tags={tags} x={W - PAD_R} />
        </svg>
        <p className="mb-2 mt-1 text-[11px]" style={{ color: 'var(--text-faint)' }}>
          The position, from the prices on the trade. Add a price file to see the candles around it.
        </p>
        {picker}
      </div>
    );
  }

  /* ── candles ── */
  const last = cursor ?? n - 1;
  const lastShown = Math.min(v.to, last);
  const visible = data.slice(v.from, lastShown + 1);
  const levels = pos ? [pos.entry, pos.stop, pos.target, pos.exit].filter((p): p is number => p != null) : [];
  const prices = [...visible.flatMap((b) => [b.h, b.l]), ...(visible.length ? levels : [])];
  const lo0 = prices.length ? Math.min(...prices) : 0; const hi0 = prices.length ? Math.max(...prices) : 1; const sp = hi0 - lo0 || 1;
  const lo = lo0 - sp * 0.06; const hi = hi0 + sp * 0.06;
  const y = (p: number) => PAD_T + (1 - (p - lo) / (hi - lo)) * (H - PAD_T - PAD_B);
  const priceAt = (py: number) => lo + (1 - (py - PAD_T) / (H - PAD_T - PAD_B)) * (hi - lo);
  const x = (i: number) => PAD_L + (i - v.from + 0.5) * step;
  const dec = priceDecimals([...data.slice(0, 50).flatMap((b) => [b.o, b.c]), ...levels]);
  const idxAt = (at: string) => {
    const key = at.slice(0, 16);
    let best = 0;
    data.forEach((b, i) => { if (b.t.slice(0, 16) <= key) best = i; });
    return best;
  };
  const entryIdx = idxAt(entryAt);
  const exitIdx = exitAt ? idxAt(exitAt) : null;
  const dir = pos?.direction ?? (trade.direction === 'Short' ? -1 : 1);
  const toR = (px: number) => (pos?.risk ? (dir * (px - pos.entry)) / pos.risk : null);

  // What the replay knows at the cursor, and nothing after it.
  const status = (() => {
    if (!replaying) return null;
    const b = data[last];
    if (last < entryIdx) return { text: `${hhmm(b.t)} · waiting — the entry comes in ${entryIdx - last} bar${entryIdx - last === 1 ? '' : 's'}`, r: null as number | null };
    if (exitIdx != null && last >= exitIdx) return { text: `${hhmm(b.t)} · closed at ${hhmm(data[exitIdx].t)}`, r: (pos?.exit != null ? toR(pos.exit) : null) ?? trade.r_multiple };
    const seen = data.slice(entryIdx, last + 1);
    const best = seen.length ? Math.max(...seen.map((s) => toR(dir > 0 ? s.h : s.l) ?? -Infinity)) : null;
    const worst = seen.length ? Math.min(...seen.map((s) => toR(dir > 0 ? s.l : s.h) ?? Infinity)) : null;
    const open = toR(b.c);
    const pts = open == null && pos ? Math.round(dir * (b.c - pos.entry) * 100) / 100 : null;
    return { text: `${hhmm(b.t)} · in the trade${open != null ? ` · open ${fmtR(open)}` : pts != null ? ` · open ${pts > 0 ? '+' : ''}${pts} pts` : ''}${best != null && Number.isFinite(best) ? ` · best ${fmtR(best)}` : ''}${worst != null && Number.isFinite(worst) ? ` · worst ${fmtR(worst)}` : ''}`, r: open };
  })();
  const startReplay = () => { setView(null); setCursor(Math.max(0, entryIdx - Math.round(20 / tf))); setPlaying(true); setHover(null); };

  const ticks = niceTicks(lo, hi, 6);
  const timeTicks = (() => {
    const count = Math.max(2, Math.floor(plotW / 110));
    const span = v.to - v.from;
    return [...new Set(Array.from({ length: count + 1 }, (_, k) => v.from + Math.round((span * k) / count)))];
  })();

  const inTrade = pos != null && last >= entryIdx;
  const boxX0 = x(entryIdx) - step / 2;
  const boxX1 = x(exitIdx != null ? Math.min(exitIdx, last) : Math.min(n - 1, last)) + step / 2;
  const hb = hover && hover.i <= last ? data[hover.i] : null;

  const tags: Tag[] = [];
  if (pos) {
    if (inTrade) tags.push({ y: y(pos.entry), text: pos.entry.toFixed(dec), color: ACCENT, solid: true });
    if (pos.target != null) tags.push({ y: y(pos.target), text: pos.target.toFixed(dec), color: WIN });
    if (pos.stop != null) tags.push({ y: y(pos.stop), text: pos.stop.toFixed(dec), color: LOSS });
    if (pos.exit != null && (exitIdx == null ? !replaying : last >= exitIdx)) tags.push({ y: y(pos.exit), text: pos.exit.toFixed(dec), color: 'var(--text-dim)' });
  }
  if (hover && !dragging) tags.push({ y: hover.py, text: hover.price.toFixed(dec), color: 'var(--text)', solid: true });

  const pointer = (e: React.PointerEvent) => {
    const r = svg.current!.getBoundingClientRect();
    return { px: ((e.clientX - r.left) / r.width) * W, py: ((e.clientY - r.top) / r.height) * H };
  };

  return (
    <div ref={box} data-trade-chart={n} data-chart-tf={tf}>
      <svg ref={svg} viewBox={`0 0 ${W} ${H}`} className="w-full touch-none select-none" role="img" aria-label="Price chart around the trade"
        style={{ cursor: dragging ? 'grabbing' : 'crosshair' }}
        data-chart-view={`${v.from}-${v.to}`}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          drag.current = { x: pointer(e).px, view: v };
          (e.currentTarget as Element).setPointerCapture(e.pointerId);
        }}
        onPointerUp={() => { drag.current = null; setDragging(false); }}
        onPointerLeave={() => { if (!drag.current) setHover(null); }}
        onDoubleClick={() => setView(null)}
        onPointerMove={(e) => {
          const { px, py } = pointer(e);
          if (drag.current) {
            const moved = Math.round((drag.current.x - px) / step);
            if (moved) { setDragging(true); setHover(null); setView(panView(drag.current.view, n, moved)); }
            return;
          }
          const i = v.from + Math.floor((px - PAD_L) / step);
          if (px < PAD_L || px > W - PAD_R || py < PAD_T || py > H - PAD_B || i > Math.min(v.to, last)) { setHover(null); return; }
          setHover({ i, price: priceAt(py), px: x(i), py });
        }}>
        <defs><clipPath id={`plot-${tradeId}`}><rect x={PAD_L} y={PAD_T} width={plotW} height={H - PAD_T - PAD_B} /></clipPath></defs>
        {ticks.map((p) => (
          <g key={p}>
            <line x1={PAD_L} x2={W - PAD_R} y1={y(p)} y2={y(p)} stroke="var(--glass-stroke)" strokeWidth={0.75} />
            {/* A round price under one of the pills is left unlabelled rather than half covered. */}
            {!tags.some((t) => Math.abs(t.y - y(p)) < 12) && <text x={W - PAD_R + 8} y={y(p) + 3.5} fontSize={10} fill="var(--text-faint)" className="tabular-nums">{p.toFixed(dec)}</text>}
          </g>
        ))}
        <g clipPath={`url(#plot-${tradeId})`}>
          {pos && inTrade && <PositionBox pos={pos} x0={Math.max(PAD_L, boxX0)} x1={Math.min(W - PAD_R, boxX1)} y={y} dec={dec} />}
          {visible.map((b, k) => {
            const i = v.from + k;
            const up = b.c >= b.o; const color = up ? WIN : LOSS;
            const bw = Math.max(1.5, step * 0.64);
            return (
              <g key={b.t} className={intro ? 'chart-candle-in' : undefined} style={intro ? { animationDelay: `${Math.min(k, 150) * 4}ms` } : undefined} data-candle>
                <line x1={x(i)} x2={x(i)} y1={y(b.h)} y2={y(b.l)} stroke={color} strokeWidth={1} />
                <rect x={x(i) - bw / 2} width={bw} y={y(Math.max(b.o, b.c))} height={Math.max(1, Math.abs(y(b.o) - y(b.c)))}
                  fill={up ? 'var(--bg-raised)' : color} stroke={color} strokeWidth={1} rx={Math.min(1.5, bw / 4)} />
              </g>
            );
          })}
          {pos && inTrade && entryIdx >= v.from && entryIdx <= v.to && (() => {
            const b = data[entryIdx]; const cx = x(entryIdx);
            return <path data-chart-entry d={dir > 0 ? `M${cx} ${y(b.l) + 5} l-6 10 h12 z` : `M${cx} ${y(b.h) - 5} l-6 -10 h12 z`} fill={ACCENT} />;
          })()}
          {pos?.exit != null && exitIdx != null && last >= exitIdx && exitIdx >= v.from && exitIdx <= v.to && (
            <circle data-chart-exit cx={x(exitIdx)} cy={y(pos.exit)} r={4.5} fill={(pos.exitR ?? trade.r_multiple ?? 0) >= 0 ? WIN : LOSS} stroke="var(--bg-raised)" strokeWidth={1.5} />
          )}
          {step > 3 && exec?.fills.map((f, k) => {
            const i = idxAt(f.at);
            if (i > last || i < v.from || i > v.to) return null;
            const cx = x(i); const cy = y(f.price); const buy = f.side === 'Buy';
            return <path key={k} d={buy ? `M${cx} ${cy + 3} l-4 7 h8 z` : `M${cx} ${cy - 3} l-4 -7 h8 z`} fill={buy ? WIN : LOSS} stroke="var(--bg-raised)" strokeWidth={1}>
              <title>{`${f.side} ${f.qty} @ ${f.price} · ${f.at.slice(11, 19)}`}</title>
            </path>;
          })}
          {replaying && last < n - 1 && <line x1={x(last) + step / 2} x2={x(last) + step / 2} y1={PAD_T} y2={H - PAD_B} stroke={ACCENT} strokeWidth={1} strokeDasharray="2 3" />}
          {hover && !dragging && (
            <g pointerEvents="none" data-chart-crosshair>
              <line x1={hover.px} x2={hover.px} y1={PAD_T} y2={H - PAD_B} stroke="var(--text-faint)" strokeWidth={0.75} strokeDasharray="3 3" />
              <line x1={PAD_L} x2={W - PAD_R} y1={hover.py} y2={hover.py} stroke="var(--text-faint)" strokeWidth={0.75} strokeDasharray="3 3" />
            </g>
          )}
        </g>
        {timeTicks.map((i) => data[i] && (
          <text key={i} x={x(i)} y={H - 8} fontSize={10} fill="var(--text-faint)" className="tabular-nums"
            textAnchor={x(i) < PAD_L + 18 ? 'start' : x(i) > W - PAD_R - 18 ? 'end' : 'middle'}>{hhmm(data[i].t)}</text>
        ))}
        {hb && hover && !dragging && (
          <g pointerEvents="none">
            <rect x={hover.px - 22} y={H - PAD_B + 4} width={44} height={16} rx={8} fill="var(--text)" />
            <text x={hover.px} y={H - PAD_B + 15.5} fontSize={10} fontWeight={600} textAnchor="middle" fill="var(--bg-raised)">{hhmm(hb.t)}</text>
          </g>
        )}
        <AxisTags tags={tags} x={W - PAD_R} />
      </svg>

      <div className="mt-1 flex min-h-[22px] flex-wrap items-center justify-between gap-2 text-[11px] tabular-nums" style={{ color: 'var(--text-faint)' }}>
        <span data-replay-status={status ? (status.r ?? '') : undefined}>
          {hb ? `${hhmm(hb.t)}  O ${hb.o}  H ${hb.h}  L ${hb.l}  C ${hb.c}` : status ? status.text
            : `${n} bars of ${tf}m · scroll to zoom, drag to pan, double-click to fit`}
        </span>
        <span className="flex flex-wrap items-center gap-1.5" data-replay-controls>
          {!replaying && (
            <span className="mr-1 flex items-center gap-1" data-chart-timeframes>
              {TIMEFRAMES.map((m) => (
                <button key={m} type="button" onClick={() => { setTf(m); setView(null); setCursor(null); }} className={ctl} style={tf === m ? ctlOn : { ...ctlStyle, color: 'var(--text-faint)' }}
                  data-chart-tf-option={m} aria-pressed={tf === m}>{m}m</button>
              ))}
              {view && <button type="button" onClick={() => setView(null)} className={ctl} style={ctlStyle} data-chart-fit title="Show every bar (double-click)">Fit</button>}
            </span>
          )}
          {!replaying ? (
            <button type="button" onClick={startReplay} className={ctl} style={ctlStyle} title="Replay the trade bar by bar" data-replay-start>▶ Replay</button>
          ) : (
            <>
              <button type="button" onClick={() => { setPlaying(false); setCursor((c) => Math.max(0, (c ?? 0) - 1)); }} className={ctl} style={ctlStyle} title="Back a bar (←)">‹</button>
              <button type="button" onClick={() => { if (last >= n - 1) { setCursor(0); setPlaying(true); } else setPlaying(!running); }} className={ctl} style={ctlStyle} title="Play / pause (Space)" data-replay-play>{running ? '❚❚' : '▶'}</button>
              <button type="button" onClick={() => { setPlaying(false); setCursor((c) => Math.min(n - 1, (c ?? 0) + 1)); }} className={ctl} style={ctlStyle} title="Forward a bar (→)" data-replay-step>›</button>
              {[1, 2, 5].map((s) => (
                <button key={s} type="button" onClick={() => setSpeed(s)} className={ctl} style={speed === s ? ctlOn : { ...ctlStyle, color: 'var(--text-faint)' }}>{s}×</button>
              ))}
              <button type="button" onClick={() => { setPlaying(false); setCursor(entryIdx); }} className={ctl} style={ctlStyle}>Entry</button>
              {exitIdx != null && <button type="button" onClick={() => { setPlaying(false); setCursor(exitIdx); }} className={ctl} style={ctlStyle}>Exit</button>}
              <button type="button" onClick={() => { setPlaying(false); setCursor(null); }} className={ctl} style={ctlStyle} title="Show the whole chart (Esc)" data-replay-stop>Done</button>
            </>
          )}
        </span>
      </div>
      {replaying && status?.r != null && (
        <div className="mt-1 text-[12px] font-semibold tabular-nums" style={{ color: status.r > 0 ? WIN : status.r < 0 ? LOSS : 'var(--text-dim)' }}>
          {fmtR(status.r)}
        </div>
      )}
      <div className="mt-2">{picker}</div>
    </div>
  );
}
