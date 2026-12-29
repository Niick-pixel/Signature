'use client';
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import type { Chart, KLineData } from 'klinecharts';
import { visible } from '@/lib/bars/sim';
import { aggregate, unpackBars, type Bar, type Timeframe } from '@/lib/bars/bars';
import { offsetMinutesAt } from '@/lib/traderZone';

/** How wide a candle starts out: narrower on the slow ones, so an hourly chart opens on weeks and not on days. */
const BAR_SPACE: Record<Timeframe, number> = { '1m': 4, '5m': 8, '15m': 6, '1h': 4, '4h': 5 };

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
export interface DrawingState { count: number; picked: boolean; drawing: boolean }
export interface PriceMark { key: 'entry' | 'stop' | 'target'; value: number }

export interface ReplayChartHandle {
  /** Re-reads the bars up to the cursor (after a step): the forming candle grows, new candles append. */
  advance: () => void;
  draw: (tool: DrawTool) => void;
  /** Takes away the drawing picked, or the one being drawn. False when there is none. */
  removePicked: () => boolean;
  /** Takes away the last drawing made. */
  undoDrawing: () => void;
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

/** The days before a chart's own bars, as the server packs them. */
export const fetchOlder = async (url: string): Promise<Bar[]> => unpackBars((await fetch(url).then((r) => (r.ok ? r.json() : null)))?.older ?? []);

let registered = false;

export const ReplayChart = forwardRef<ReplayChartHandle, {
  bars: Bar[]; cursorRef: React.RefObject<number>; tf: Timeframe; sessionOpen: number;
  drawings: Drawing[]; onDrawingsChange: (d: Drawing[]) => void;
  /** What the drawing buttons need to know: how many there are, whether one is picked, and whether one is being drawn. */
  onDrawingState?: (s: DrawingState) => void;
  /** A click on the chart, as a price — for placing the entry, stop and target. Null: clicks do nothing. */
  onPick: ((price: number) => void) | null;
  /** Once the chart is built: lines can be drawn on it. */
  onReady?: () => void;
  /** The days before `bars`, as 5-minute bars: asked for the first time the chart runs out of candles to its left. */
  loadOlder?: () => Promise<Bar[]>;
  height?: number | string;
}>(function ReplayChart({ bars, cursorRef, tf, sessionOpen, drawings, onDrawingsChange, onDrawingState, onPick, onReady, loadOlder, height = '100%' }, ref) {
  const el = useRef<HTMLDivElement>(null);
  const chart = useRef<Chart | null>(null);
  const lib = useRef<typeof import('klinecharts') | null>(null);
  const tfRef = useRef(tf);
  const push = useRef<((d: KLineData) => void) | null>(null);
  const shown = useRef<number>(0);
  const pick = useRef(onPick);
  const changed = useRef(onDrawingsChange);
  const tell = useRef(onDrawingState);
  const picked = useRef<string | null>(null);
  const pending = useRef<string | null>(null);
  /** Whether the click now under way finished a drawing. */
  const justDrawn = useRef(false);
  const ready = useRef(onReady);
  const older = useRef<Promise<Bar[]> | null>(null);
  const ink = useRef('#111');
  useEffect(() => { pick.current = onPick; changed.current = onDrawingsChange; tell.current = onDrawingState; ready.current = onReady; });

  // Day labels relative to the session: the bars' wall-clock days, oldest first.
  const dayKeys = useRef<string[]>([]);
  const sessionKey = useRef('');
  const nameDays = (bars: readonly Bar[]) => {
    const keys = new Set<string>(dayKeys.current);
    // A date is written once a day, not once a bar.
    let day = NaN;
    for (const b of bars) { const at = b.t + shiftOf(b.t), d = Math.floor(at / 86_400_000); if (d !== day) { day = d; keys.add(new Date(at).toISOString().slice(0, 10)); } }
    dayKeys.current = [...keys].sort();
  };
  useEffect(() => {
    dayKeys.current = [];
    nameDays(bars);
    sessionKey.current = new Date(sessionOpen + shiftOf(sessionOpen)).toISOString().slice(0, 10);
  }, [bars, sessionOpen]);

  const toChart = (list: Bar[]): KLineData[] => list.map((b) => ({ timestamp: b.t + shiftOf(b.t), open: b.o, high: b.h, low: b.l, close: b.c }));

  /** The finished drawings, oldest first (one still being drawn is not one yet). */
  const drawn = () => (chart.current?.getOverlays() ?? []).filter((o) => o.groupId === 'drawings' && o.id !== pending.current);
  const report = () => tell.current?.({ count: drawn().length, picked: picked.current != null, drawing: pending.current != null });
  const remove = (id: string) => {
    chart.current?.removeOverlay({ id });
    if (picked.current === id) picked.current = null;
    if (pending.current === id) pending.current = null;
    save();
  };

  const save = () => {
    const c = chart.current;
    if (!c) return;
    const list = drawn().map((o) => ({
      name: o.name, points: o.points.map((p) => ({ timestamp: p.timestamp, value: p.value })), fvg: (o.extendData as { fvg?: boolean } | undefined)?.fvg ?? false,
    }));
    changed.current(list);
    report();
  };

  const styleFor = (fvg: boolean) => fvg
    ? { polygon: { style: 'stroke_fill', color: 'rgba(59, 130, 246, 0.16)', borderColor: 'rgba(59, 130, 246, 0.7)', borderSize: 1 } }
    : { polygon: { style: 'stroke', color: 'transparent', borderColor: ink.current, borderSize: 1 }, line: { color: ink.current, size: 1 } };

  const addDrawing = (d: Drawing | { name: string; fvg?: boolean; points?: undefined }) => {
    const c = chart.current;
    if (!c) return;
    // Choosing another tool half-way through a drawing starts over with the new one.
    if (!d.points && pending.current) { c.removeOverlay({ id: pending.current }); pending.current = null; }
    const id = c.createOverlay({
      name: d.name, groupId: 'drawings', points: d.points, extendData: { fvg: Boolean(d.fvg) },
      styles: d.name === 'sigBox' ? styleFor(Boolean(d.fvg)) : { line: { color: ink.current, size: 1 } },
      // A finished drawing is the one picked, so Delete right after takes it back.
      onDrawEnd: (e: { overlay: { id: string } }) => { pending.current = null; justDrawn.current = true; picked.current = e.overlay.id; save(); return false; },
      onPressedMoveEnd: () => { save(); return false; },
      // Picking (a click) and removing (right-click, Delete) are done below: see `under`. True: no menu of the chart's own.
      onRightClick: () => true,
    } as never);
    if (!d.points) { pending.current = typeof id === 'string' ? id : null; report(); }
  };

  useEffect(() => {
    const node = el.current;
    if (!node) return;
    let gone = false;
    let past: Bar[] | null = null;
    older.current = null;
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
          const at = dayKeys.current.indexOf(key);
          // A day not in the data (the empty space on the right) has no name.
          const back = dayKeys.current.indexOf(sessionKey.current) - at;
          const day = at < 0 ? '' : back <= 0 ? 'Session' : `D−${back}`;
          if (type === 'xAxis') return /HH/.test(template) ? clockText : day;
          return `${day} ${clockText}`;
        },
      });
      c.setSymbol({ ticker: 'Replay', pricePrecision: 2 });
      c.setPeriod(PERIOD[tfRef.current]);
      c.setDataLoader({
        getBars: ({ type, callback }) => {
          if (type === 'forward') {
            // Scrolled past the first candle: the days before, on this timeframe. They stay for the next one.
            const tf = tfRef.current;
            older.current ??= (loadOlder?.() ?? Promise.resolve([])).catch(() => []);
            void older.current.then((o) => { if (gone) return; if (!past) nameDays(o); past = o; if (tf === tfRef.current) callback(toChart(aggregate(o, tf)), false); });
            return;
          }
          if (type !== 'init') { callback([], false); return; }
          // No finer than 5 minutes is kept of those days: the 1-minute chart holds the ten.
          const more = tfRef.current !== '1m' && Boolean(loadOlder);
          const list = visible(bars, cursorRef.current ?? 0, tfRef.current);
          shown.current = list.length;
          callback(toChart(more && past ? [...aggregate(past, tfRef.current), ...list] : list), { forward: more && !past });
        },
        subscribeBar: ({ callback }) => { push.current = callback; },
        unsubscribeBar: () => { push.current = null; },
      });
      c.setOffsetRightDistance(80);
      c.setBarSpace(BAR_SPACE[tfRef.current]);
      for (const d of drawings) addDrawing(d);
      report();
      ready.current?.();
    });
    /*
      The drawing under a point, the newest first: on a line, or anywhere in a box. The chart has its own answer,
      but it drops a click that comes within half a second of another and misses one right after the pointer moves.
    */
    const under = (ev: MouseEvent): string | null => {
      const c = chart.current;
      if (!c) return null;
      const r = node.getBoundingClientRect(), x = ev.clientX - r.left, y = ev.clientY - r.top;
      return drawn().reverse().find((o) => {
        const at = c.convertToPixel(o.points.map((p) => ({ timestamp: p.timestamp, dataIndex: p.dataIndex, value: p.value })), { paneId: 'candle_pane' }) as Array<{ x?: number; y?: number }>;
        if (o.name !== 'sigBox') return at[0]?.y != null && Math.abs(at[0].y - y) <= 6;
        const [a, b] = at;
        if (a?.x == null || a.y == null || b?.x == null || b.y == null) return false;
        return x >= Math.min(a.x, b.x) - 5 && x <= Math.max(a.x, b.x) + 5 && y >= Math.min(a.y, b.y) - 5 && y <= Math.max(a.y, b.y) + 5;
      })?.id ?? null;
    };
    const onMenu = (ev: MouseEvent) => {
      ev.preventDefault();
      const id = pending.current ?? under(ev);
      if (id) remove(id);
    };
    // Dragging the chart to see further is not a pick: only a press and release in one place is.
    let down: { x: number; y: number } | null = null;
    const onDown = (ev: PointerEvent) => { down = { x: ev.clientX, y: ev.clientY }; justDrawn.current = false; };
    const onClick = (ev: MouseEvent) => {
      const c = chart.current;
      if (!c) return;
      if (!pick.current) {
        if (pending.current || justDrawn.current || (down && Math.hypot(ev.clientX - down.x, ev.clientY - down.y) > 5)) return;
        const id = under(ev);
        if (id !== picked.current) { picked.current = id; report(); }
        return;
      }
      if (down && Math.hypot(ev.clientX - down.x, ev.clientY - down.y) > 5) return;
      const r = node.getBoundingClientRect();
      const p = c.convertFromPixel([{ x: ev.clientX - r.left, y: ev.clientY - r.top }], { paneId: 'candle_pane' }) as Array<{ value?: number }>;
      const v = p[0]?.value;
      if (typeof v === 'number' && Number.isFinite(v)) pick.current(Math.round(v * 4) / 4);
    };
    node.addEventListener('pointerdown', onDown, true);
    node.addEventListener('click', onClick);
    node.addEventListener('contextmenu', onMenu);
    return () => { gone = true; node.removeEventListener('pointerdown', onDown, true); node.removeEventListener('click', onClick); node.removeEventListener('contextmenu', onMenu); if (lib.current) lib.current.dispose(node); chart.current = null; };
    // The chart is built once per session; the bars, drawings and opening are that session's.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bars]);

  // A timeframe change re-reads the bars on the new period; the drawings stay.
  useEffect(() => {
    tfRef.current = tf;
    const c = chart.current;
    if (!c) return;
    c.setBarSpace(BAR_SPACE[tf]);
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
    removePicked: () => { const id = pending.current ?? picked.current; if (!id) return false; remove(id); return true; },
    undoDrawing: () => { const id = pending.current ?? drawn().at(-1)?.id; if (id) remove(id); },
    clearDrawings: () => { chart.current?.removeOverlay({ groupId: 'drawings' }); picked.current = null; pending.current = null; save(); },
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
