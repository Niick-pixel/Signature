'use client';
import { useEffect, useRef, useState } from 'react';
import type { Bar, Timeframe } from '@/lib/bars/bars';
import { offsetMinutesAt } from '@/lib/traderZone';

/*
  A candlestick chart of Replay data, drawn with KLineChart. Used only by the new Replay screens and the
  Settings preview — the trade page's own chart (components/chart/TradeChart) is a different thing and
  stays as it is.

  Times read on the trader's clock (lib/traderZone): the bars are shifted onto it and the chart is told
  UTC, so it shows exactly that wall clock and nothing else. No volume pane: the source has none we keep.
*/

const PERIOD: Record<Timeframe, { span: number; type: 'minute' | 'hour' }> = {
  '1m': { span: 1, type: 'minute' }, '5m': { span: 5, type: 'minute' }, '15m': { span: 15, type: 'minute' },
  '1h': { span: 1, type: 'hour' }, '4h': { span: 4, type: 'hour' },
};

/** A design token as a CSS colour: '--outcome-win' holds "r g b", '--text-faint' a whole colour. */
function token(name: string, fallback: string): string {
  if (typeof document === 'undefined') return fallback;
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  if (!v) return fallback;
  return /^\d+\s+\d+\s+\d+$/.test(v) ? `rgb(${v.replace(/\s+/g, ', ')})` : v;
}

/** A level drawn from a moment rightwards (entry, stop, target), or a note at a moment (the exit). */
export type ChartMark = { t: number; price: number; label: string; kind: 'line' | 'note'; tone: 'entry' | 'stop' | 'target' | 'exit' };

export function BarsChart({ bars, tf, height = 280, label, marks, focus }: {
  bars: Bar[]; tf: Timeframe; height?: number; label?: string;
  /** Optional: the trade's levels and its exit (trade page only). */
  marks?: ChartMark[];
  /** Optional: a UTC instant to bring into view (the entry). */
  focus?: number | null;
}) {
  const el = useRef<HTMLDivElement>(null);
  const [drawMs, setDrawMs] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const node = el.current;
    if (!node) return;
    let gone = false;
    let kc: typeof import('klinecharts') | null = null;
    void import('klinecharts').then((lib) => {
      if (gone) return;
      kc = lib;
      const t0 = performance.now();
      const chart = lib.init(node);
      if (!chart) { setFailed(true); return; }
      const up = token('--outcome-win', '#16a34a');
      const down = token('--outcome-loss', '#dc2626');
      const faint = token('--text-faint', '#8a8a8a');
      const line = token('--glass-stroke', 'rgba(128,128,128,0.25)');
      chart.setTimezone('UTC');
      chart.setStyles({
        grid: { horizontal: { color: line }, vertical: { show: false } },
        candle: {
          // A small chart has no room for the day's high and low beside the line that reads a candle out.
          priceMark: { high: { show: height >= 240 }, low: { show: height >= 240 } },
          bar: { upColor: up, downColor: down, noChangeColor: faint, upBorderColor: up, downBorderColor: down, noChangeBorderColor: faint, upWickColor: up, downWickColor: down, noChangeWickColor: faint },
          tooltip: {
            title: { show: false },
            legend: {
              color: faint,
              template: [
                { title: 'Time ', value: '{time}' }, { title: 'O ', value: '{open}' }, { title: 'H ', value: '{high}' },
                { title: 'L ', value: '{low}' }, { title: 'C ', value: '{close}' },
              ],
            },
          },
        },
        xAxis: { axisLine: { color: line }, tickLine: { color: line }, tickText: { color: faint } },
        yAxis: { axisLine: { color: line }, tickLine: { color: line }, tickText: { color: faint } },
        separator: { color: line },
      });
      chart.setSymbol({ ticker: label ?? 'Replay data', pricePrecision: 2 });
      chart.setPeriod(PERIOD[tf]);
      const shifted = bars.map((b) => ({ timestamp: b.t + offsetMinutesAt(b.t) * 60_000, open: b.o, high: b.h, low: b.l, close: b.c }));
      // Marks and the scroll wait for the data: the loader answers after this effect has run.
      const afterData = () => window.setTimeout(() => { if (!gone) decorate(); }, 0);
      chart.setDataLoader({ getBars: ({ callback }) => { callback(shifted, false); afterData(); } });
      // A day's candles fill the width (a 4H day is six wide candles, not six slivers at the right edge);
      // a day of 1-minute bars is too many to fit and starts at its end, ready to scroll back.
      const room = node.clientWidth - 90;
      chart.setOffsetRightDistance(12);
      const space = room / (shifted.length + 1);
      chart.setBarSpace(Math.max(1.6, Math.min(28, space)));
      const decorate = () => {
      if (marks?.length) {
        const ink: Record<ChartMark['tone'], string> = {
          entry: token('--text', '#222'), stop: down, target: up, exit: token('--text-dim', '#555'),
        };
        const at = (t: number) => t + offsetMinutesAt(t) * 60_000;
        for (const m of marks) {
          chart.createOverlay({
            name: m.kind === 'line' ? 'priceLine' : 'simpleAnnotation', lock: true,
            points: [{ timestamp: at(m.t), value: m.price }], extendData: m.label,
            styles: { line: { color: ink[m.tone], style: m.kind === 'line' ? 'dashed' : 'solid' }, text: { color: ink[m.tone] } },
          });
        }
      }
      // Only when the bars don't all fit: otherwise the whole window is already in view.
      if (focus != null && space < 1.6) chart.scrollToTimestamp(focus + offsetMinutesAt(focus) * 60_000);
      };
      requestAnimationFrame(() => { if (!gone) setDrawMs(Math.round(performance.now() - t0)); });
    }).catch(() => setFailed(true));
    return () => { gone = true; if (kc) kc.dispose(node); };
  }, [bars, tf, label, marks, focus, height]);

  return (
    <div data-bars-chart data-draw-ms={drawMs ?? undefined}>
      <div ref={el} style={{ height }} />
      {failed && <p className="mt-1 text-[11px]" style={{ color: 'rgb(var(--outcome-loss))' }}>The chart could not be drawn.</p>}
    </div>
  );
}
