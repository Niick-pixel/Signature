'use client';
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import type { Chart, KLineData } from 'klinecharts';
import { visible } from '@/lib/bars/sim';
import type { Bar, Timeframe } from '@/lib/bars/bars';
import { offsetMinutesAt } from '@/lib/traderZone';

/*
  The Replay's chart: one KLineChart for the whole session, so drawings survive a timeframe change and a
  step adds a minute to the forming candle instead of redrawing everything.

  Blind: no date anywhere. The axis shows the clock only; the crosshair and the legend say which day it is
  relative to the session ("D−3 09:41", "Session 09:41"). Times are on the trader's clock.

  Drawings are the two the Replay allows: horizontal lines and boxes, in black (the chart's ink). The only
  colour is a box marked as an FVG. No detection of anything — what's drawn is what the trader drew.
*/

const PERIOD: Record<Timeframe, { span: number; type: 'minute' | 'hour' }> = {
  '1m': { span: 1, type: 'minute' }, '5m': { span: 5, type: 'minute' }, '15m': { span: 15, type: 'minute' },
  '1h': { span: 1, type: 'hour' }, '4h': { span: 4, type: 'hour' },
};
const pad = (n: number) => String(n).padStart(2, '0');
const shiftOf = (t: number) => offsetMinutesAt(t) * 60_000;

export type DrawTool = 'line' | 'box' | 'fvg';
export interface Drawing { name: string; points: Array<{ timestamp?: number; value?: number }>; fvg?: boolean }
export interface PriceMark { key: 'entry' | 'stop' | 'target'; value: number }

export interface ReplayChartHandle {
  /** Re-reads the bars up to the cursor (after a step): the forming candle grows, new candles append. */
  advance: () => void;
  draw: (tool: DrawTool) => void;
  clearDrawings: () => void;
  /** The entry, stop and target lines of the order being placed or held. */
  setMarks: (marks: PriceMark[]) => void;
}

function token(name: string, fallback: string): string {
  if (typeof document === 'undefined') return fallback;
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  if (!v) return fallback;
  return /^\d+\s+\d+\s+\d+$/.test(v) ? `rgb(${v.replace(/\s+/g, ', ')})` : v;
}

let registered = false;

export const ReplayChart = forwardRef<ReplayChartHandle, {
  bars: Bar[]; cursorRef: React.RefObject<number>; tf: Timeframe; sessionOpen: number;
  drawings: Drawing[]; onDrawingsChange: (d: Drawing[]) => void;
  /** A click on the chart, as a price — for placing the entry, stop and target. Null: clicks do nothing. */
  onPick: ((price: number) => void) | null;
  /** Once the chart is built: lines can be drawn on it. */
  onReady?: () => void;
  height?: number | string;
}>(function ReplayChart({ bars, cursorRef, tf, sessionOpen, drawings, onDrawingsChange, onPick, onReady, height = '100%' }, ref) {
  const el = useRef<HTMLDivElement>(null);
  const chart = useRef<Chart | null>(null);
  const lib = useRef<typeof import('klinecharts') | null>(null);
  const tfRef = useRef(tf);
  const push = useRef<((d: KLineData) => void) | null>(null);
  const shown = useRef<number>(0);
  const pick = useRef(onPick);
  const changed = useRef(onDrawingsChange);
  const ready = useRef(onReady);
  const ink = useRef('#111');
  useEffect(() => { pick.current = onPick; changed.current = onDrawingsChange; ready.current = onReady; });

  // Day labels relative to the session: the bars' wall-clock days, oldest first.
  const dayKeys = useRef<string[]>([]);
  const sessionKey = useRef('');
  useEffect(() => {
    const keys = new Set<string>();
    for (const b of bars) keys.add(new Date(b.t + shiftOf(b.t)).toISOString().slice(0, 10));
    dayKeys.current = [...keys].sort();
    sessionKey.current = new Date(sessionOpen + shiftOf(sessionOpen)).toISOString().slice(0, 10);
  }, [bars, sessionOpen]);

  const toChart = (list: Bar[]): KLineData[] => list.map((b) => ({ timestamp: b.t + shiftOf(b.t), open: b.o, high: b.h, low: b.l, close: b.c }));

  const save = () => {
    const c = chart.current;
    if (!c) return;
    const list = c.getOverlays().filter((o) => o.groupId === 'drawings').map((o) => ({
      name: o.name, points: o.points.map((p) => ({ timestamp: p.timestamp, value: p.value })), fvg: (o.extendData as { fvg?: boolean } | undefined)?.fvg ?? false,
    }));
    changed.current(list);
  };

  const styleFor = (fvg: boolean) => fvg
    ? { polygon: { style: 'stroke_fill', color: 'rgba(59, 130, 246, 0.16)', borderColor: 'rgba(59, 130, 246, 0.7)', borderSize: 1 } }
    : { polygon: { style: 'stroke', color: 'transparent', borderColor: ink.current, borderSize: 1 }, line: { color: ink.current, size: 1 } };

  const addDrawing = (d: Drawing | { name: string; fvg?: boolean; points?: undefined }) => {
    const c = chart.current;
    if (!c) return;
    c.createOverlay({
      name: d.name, groupId: 'drawings', points: d.points, extendData: { fvg: Boolean(d.fvg) },
      styles: d.name === 'sigBox' ? styleFor(Boolean(d.fvg)) : { line: { color: ink.current, size: 1 } },
      onDrawEnd: () => { save(); return false; },
      onPressedMoveEnd: () => { save(); return false; },
      // Right-click removes a drawing.
      onRightClick: (e: { overlay: { id: string } }) => { c.removeOverlay({ id: e.overlay.id }); save(); return true; },
    } as never);
  };

  useEffect(() => {
    const node = el.current;
    if (!node) return;
    let gone = false;
    void import('klinecharts').then((k) => {
      if (gone) return;
      lib.current = k;
      if (!registered) {
        registered = true;
        // A box: two clicks, opposite corners.
        k.registerOverlay({
          name: 'sigBox', totalStep: 3, needDefaultPointFigure: true, needDefaultXAxisFigure: true, needDefaultYAxisFigure: true,
          createPointFigures: ({ coordinates }) => {
            if (coordinates.length < 2) return [];
            const [a, b] = coordinates;
            return [{ type: 'polygon', attrs: { coordinates: [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }] } }];
          },
        });
        // The order's lines: across the whole chart, named at the right, the price on the axis.
        type Level = { label: string; solid: boolean; ink: string; ground: string };
        k.registerOverlay({
          name: 'sigLevel', totalStep: 2,
          createPointFigures: ({ coordinates, bounding, overlay }) => {
            const e = overlay.extendData as Level, y = coordinates[0]?.y;
            if (y == null) return [];
            return [
              { type: 'line', ignoreEvent: true, attrs: { coordinates: [{ x: 0, y }, { x: bounding.width, y }] }, styles: { style: e.solid ? 'solid' : 'dashed', dashedValue: [5, 4], size: 1, color: e.ink } },
              { type: 'text', ignoreEvent: true, attrs: { x: bounding.width - 6, y: y - 3, text: e.label, align: 'right', baseline: 'bottom' }, styles: { color: e.ink, size: 11, backgroundColor: 'transparent', paddingLeft: 0, paddingRight: 0, paddingTop: 0, paddingBottom: 0 } },
            ];
          },
          createYAxisFigures: ({ coordinates, bounding, overlay }) => {
            const e = overlay.extendData as Level, y = coordinates[0]?.y, v = overlay.points[0]?.value;
            if (y == null || v == null) return [];
            return { type: 'text', ignoreEvent: true, attrs: { x: 0, y, width: bounding.width, text: v.toFixed(2), align: 'left', baseline: 'middle' }, styles: { color: e.ground, backgroundColor: e.ink, size: 11, paddingLeft: 4, paddingRight: 4, paddingTop: 2, paddingBottom: 2, borderRadius: 2 } };
          },
        });
      }
      const c = k.init(node);
      if (!c) return;
      chart.current = c;
      ink.current = token('--text', '#111');
      const faint = token('--text-faint', '#8a8a8a');
      const line = token('--glass-stroke', 'rgba(128,128,128,0.25)');
      const up = token('--outcome-win', '#16a34a');
      const down = token('--outcome-loss', '#dc2626');
      c.setTimezone('UTC');
      c.setStyles({
        grid: { horizontal: { color: line }, vertical: { show: false } },
        candle: {
          bar: { upColor: up, downColor: down, noChangeColor: faint, upBorderColor: up, downBorderColor: down, noChangeBorderColor: faint, upWickColor: up, downWickColor: down, noChangeWickColor: faint },
          priceMark: { high: { show: false }, low: { show: false } },
          tooltip: { title: { show: false }, legend: { color: faint, template: [
            { title: '', value: '{time}' }, { title: 'O ', value: '{open}' }, { title: 'H ', value: '{high}' }, { title: 'L ', value: '{low}' }, { title: 'C ', value: '{close}' },
          ] } },
        },
        xAxis: { axisLine: { color: line }, tickLine: { color: line }, tickText: { color: faint } },
        yAxis: { axisLine: { color: line }, tickLine: { color: line }, tickText: { color: faint } },
        separator: { color: line },
      });
      c.setFormatter({
        formatDate: ({ timestamp, template, type }) => {
          const d = new Date(timestamp);
          const clockText = `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
          const key = d.toISOString().slice(0, 10);
          const back = dayKeys.current.indexOf(sessionKey.current) - dayKeys.current.indexOf(key);
          const day = back <= 0 ? 'Session' : `D−${back}`;
          if (type === 'xAxis') return /HH/.test(template) ? clockText : day;
          return `${day} ${clockText}`;
        },
      });
      c.setSymbol({ ticker: 'Replay', pricePrecision: 2 });
      c.setPeriod(PERIOD[tfRef.current]);
      c.setDataLoader({
        getBars: ({ callback }) => {
          const list = visible(bars, cursorRef.current ?? 0, tfRef.current);
          shown.current = list.length;
          callback(toChart(list), false);
        },
        subscribeBar: ({ callback }) => { push.current = callback; },
        unsubscribeBar: () => { push.current = null; },
      });
      c.setOffsetRightDistance(80);
      c.setBarSpace(tfRef.current === '1m' ? 4 : 8);
      for (const d of drawings) addDrawing(d);
      ready.current?.();
    });
    // Dragging the chart to see further is not a pick: only a press and release in one place is.
    let down: { x: number; y: number } | null = null;
    const onDown = (ev: PointerEvent) => { down = { x: ev.clientX, y: ev.clientY }; };
    const onClick = (ev: MouseEvent) => {
      const c = chart.current;
      if (!c || !pick.current) return;
      if (down && Math.hypot(ev.clientX - down.x, ev.clientY - down.y) > 5) return;
      const r = node.getBoundingClientRect();
      const p = c.convertFromPixel([{ x: ev.clientX - r.left, y: ev.clientY - r.top }], { paneId: 'candle_pane' }) as Array<{ value?: number }>;
      const v = p[0]?.value;
      if (typeof v === 'number' && Number.isFinite(v)) pick.current(Math.round(v * 4) / 4);
    };
    node.addEventListener('pointerdown', onDown, true);
    node.addEventListener('click', onClick);
    return () => { gone = true; node.removeEventListener('pointerdown', onDown, true); node.removeEventListener('click', onClick); if (lib.current) lib.current.dispose(node); chart.current = null; };
    // The chart is built once per session; the bars, drawings and opening are that session's.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bars]);

  // A timeframe change re-reads the bars on the new period; the drawings stay.
  useEffect(() => {
    tfRef.current = tf;
    const c = chart.current;
    if (!c) return;
    c.setBarSpace(tf === '1m' ? 4 : 8);
    c.setPeriod(PERIOD[tf]);
  }, [tf]);

  useImperativeHandle(ref, () => ({
    advance: () => {
      const list = visible(bars, cursorRef.current ?? 0, tfRef.current);
      const cb = push.current;
      if (!cb) return;
      // The candle that was forming, then any new ones.
      for (const b of toChart(list.slice(Math.max(0, shown.current - 1)))) cb(b);
      shown.current = list.length;
    },
    draw: (tool) => addDrawing(tool === 'line' ? { name: 'horizontalStraightLine' } : { name: 'sigBox', fvg: tool === 'fvg' }),
    clearDrawings: () => { chart.current?.removeOverlay({ groupId: 'drawings' }); save(); },
    setMarks: (marks) => {
      const c = chart.current;
      if (!c) return;
      c.removeOverlay({ groupId: 'marks' });
      const last = c.getDataList().at(-1)?.timestamp;
      for (const m of marks) {
        c.createOverlay({
          name: 'sigLevel', groupId: 'marks', lock: true, points: [{ timestamp: last, value: m.value }],
          extendData: { label: { entry: 'Entry', stop: 'Stop', target: 'Target' }[m.key], solid: m.key === 'entry', ink: ink.current, ground: token('--bg-raised', '#fff') },
        } as never);
      }
    },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [bars]);

  return <div ref={el} style={{ height, cursor: onPick ? 'crosshair' : undefined }} data-replay-chart data-picking={onPick ? 'on' : undefined} />;
});
