import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as P from '../lib/ocr/tvPosition.ts';
import * as C from '../lib/ocr/toolChips.ts';

/* ---------- pixels ---------- */

const TEAL = [50, 175, 186] as const, ORANGE = [237, 126, 58] as const, GREY = [130, 128, 126] as const;
const CYAN = [131, 218, 229] as const, BEIGE = [250, 245, 235] as const, WHITE = [255, 255, 255] as const;

test('tag colours: teal target, orange stop, grey entry; the live-price cyan and the chart are none of them', () => {
  assert.equal(P.classifyPixel(TEAL), 'target');
  assert.equal(P.classifyPixel(ORANGE), 'stop');
  assert.equal(P.classifyPixel(GREY), 'entry');
  assert.equal(P.classifyPixel(CYAN), 'cyan');
  assert.equal(P.classifyPixel(BEIGE), null);
  assert.equal(P.classifyPixel(WHITE), null);
});

/** A 40×60 axis strip: beige, with a teal tag on rows 10–21 and a grey one on 40–51, each with white "digits" in the middle. */
function strip(): P.Raster {
  const width = 40, height = 60, data = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    let c: readonly number[] = BEIGE;
    if (y >= 10 && y <= 21) c = TEAL;
    if (y >= 40 && y <= 51) c = x < 4 ? BEIGE : GREY; // the grey tag is narrower than the strip
    if ((y >= 13 && y <= 18 || y >= 43 && y <= 48) && x % 4 === 1 && x > 6 && x < 34) c = WHITE;
    data.set(c, (y * width + x) * 3);
  }
  return { width, height, data };
}

test('tag runs: one per tag, the white digits not breaking them', () => {
  assert.deepEqual(P.findTagRuns(strip(), 0, 39, 6), [{ kind: 'target', y0: 10, y1: 21 }, { kind: 'entry', y0: 40, y1: 51 }]);
});

test('unmixing: the digits come out as ink, the fill and the chart beside a narrow tag stay white', () => {
  const img = strip();
  const rows = 12, w = 40;
  const c: P.Raster = { width: w, height: rows, data: img.data.slice(40 * w * 3, (40 + rows) * w * 3) };
  const ink = P.unmixTag(c, 'entry');
  assert.equal(ink[3 * w + 9], 0, 'a white digit pixel is full ink');
  assert.equal(ink[3 * w + 10], 255, 'the grey fill is paper');
  assert.equal(ink[3 * w + 1], 255, 'the beige outside the tag is paper, not ink');
});

/* ---------- the axis and the digits ---------- */

const label = (text: string, y: number, x1 = 1180, confidence = 92): P.Word => ({ text, x0: x1 - 45, y0: y - 5, x1, y1: y + 5, confidence });

test('the axis: a robust line through the labels — a stray "00" and a misread label cannot tilt it', () => {
  const words = [label('26,280.0', 82), label('26,260.0', 116), label('26,240.0', 150), label('26,220.0', 184), label('26,200.0', 218),
    label('00', 300), label('26,900.0', 252), label('5,800.0', 400, 1180, 61)];
  const [ax] = P.findAxes(words);
  assert.ok(ax, 'found');
  assert.equal(ax.decimals, 1);
  assert.ok(Math.abs(ax.a + ax.b * 99 - 26270) < 0.5, `26,270 halfway between two labels: ${ax.a + ax.b * 99}`);
  assert.equal(ax.labels, 5);
});

test('two panes: two axes, each its own scale; words that do not line up make none', () => {
  const left = [82, 116, 150, 184].map((y, i) => label(`${26280 - i * 20}.0`.replace(/^(\d\d)/, '$1,'), y));
  const right = [52, 89, 127, 165].map((y, i) => label(`${27400 - i * 100}.0`.replace(/^(\d\d)/, '$1,'), y, 1985));
  const scattered = [label('25,000.0', 10, 300), label('25,100.0', 30, 500), label('25,200.0', 50, 700)];
  assert.equal(P.findAxes([...left, ...right, ...scattered]).length, 2);
});

test('a tag\'s digits: commas and points ignored, the axis\'s decimals put back', () => {
  assert.equal(P.tagValue('26,091.7', 1), 26091.7);
  assert.equal(P.tagValue('26.0917', 1), 26091.7, 'a comma read as a point');
  assert.equal(P.tagValue('1.08451', 5), 1.08451);
  assert.equal(P.tagValue('7', 1), null);
});

test('agreement: readings must sit where the tag sits on the axis; a tie is no answer', () => {
  assert.equal(P.agree([26091.7, 26091.7, 5882.8], 26091.9, 3), 26091.7);
  assert.equal(P.agree([75958.1, 75958.1, 75958.1], 25960, 8), null, 'agreeing with each other is not enough');
  assert.equal(P.agree([25958.3, 25958.1], 25958.5, 3), null, 'two different values, once each');
  assert.equal(P.agree([null, null], 1, 1), null);
});

/* ---------- the label ---------- */

test('the box label: open or closed P&L, quantity and ratio, as OCR tends to spell them', () => {
  assert.deepEqual(P.parseToolLabel('Closed Pnl: 175.8, Qty: 4\nRisk/ reward ratio: 3.31'), { pnl: 175.8, state: 'closed', qty: 4, rr: 3.31 });
  assert.deepEqual(P.parseToolLabel('_—\nOpen Pnl: 124.5, Qty: 3\nRick frosusrd eatin. 7'), { pnl: 124.5, state: 'open', qty: 3, rr: null });
  assert.deepEqual(P.parseToolLabel('Closed PnL: -52.5, Qty: 2'), { pnl: -52.5, state: 'closed', qty: 2, rr: null });
  assert.deepEqual(P.parseToolLabel('[ek ERY'), { pnl: null, state: null, qty: null, rr: null });
});

test('labels vote field by field; a tie leaves the field out', () => {
  const v = P.voteLabels([
    { pnl: 174.5, state: 'open', qty: null, rr: 2 },
    { pnl: 124.5, state: 'open', qty: 3, rr: null },
    { pnl: 124.5, state: 'open', qty: 3, rr: 2 },
  ]);
  assert.deepEqual(v, { pnl: 124.5, state: 'open', qty: 3, rr: 2 });
  assert.equal(P.voteLabels([{ pnl: 1, state: 'open', qty: 2, rr: null }, { pnl: 3, state: 'open', qty: 2, rr: null }])?.pnl, null);
});

/* ---------- the reading ---------- */

const axis: P.Axis = { xa: 0, xb: 1, a: 0, b: -1, decimals: 1, labels: 10 };

test('assembled: direction from where the target sits, the R from the three prices, checked against the tool', () => {
  const r = P.assemble([{ axis, tags: { target: 26091.7, entry: 25952.4, stop: 25882.8 } }, { axis, tags: { target: 26091.7, entry: 25952.4, stop: 25882.8 } }],
    [{ pnl: 124.5, state: 'open', qty: 3, rr: 2 }]);
  assert.equal(r.direction, 'Long');
  assert.equal(r.rr!.toFixed(2), '2.00');
  assert.equal(r.rrChecks, true);
  assert.equal(r.panes, 2);
  assert.deepEqual(r.notes, []);
  const s = P.assemble([{ axis, tags: { stop: 26245, entry: 26166.2, target: 25910.1 } }], []);
  assert.equal(s.direction, 'Short');
  assert.equal(s.rrChecks, null, 'no label, no check — not a failure');
});

test('assembled: panes that disagree give nothing for that price, and say so; a misread ratio is flagged', () => {
  const r = P.assemble([{ axis, tags: { entry: 25952.4, stop: 25882.8, target: 26091.7 } }, { axis, tags: { entry: 25952.4, stop: 25888.8, target: 26091.7 } }],
    [{ pnl: null, state: null, qty: null, rr: 2.5 }]);
  assert.equal(r.stop, null);
  assert.equal(r.panesAgree, false);
  assert.ok(r.notes.some((n) => /disagree on the stop/.test(n)));
  const m = P.assemble([{ axis, tags: { entry: 100, stop: 90, target: 130 } }], [{ pnl: null, state: null, qty: null, rr: 2 }]);
  assert.equal(m.rrChecks, false);
  assert.ok(m.notes.some((n) => /misread/.test(n)));
  assert.ok(P.assemble([], []).notes.some((n) => /No position tool/.test(n)));
});

/* ---------- the chips ---------- */

const now = (x: Partial<C.TradeNow> = {}): C.TradeNow => ({ direction: 'Long', entry_price: null, stop_loss: null, take_profit: null, contracts: null, pnl_dollars: null, ...x });
const read = (x: Partial<P.PositionRead> = {}): P.PositionRead => ({ entry: 25952.4, stop: 25882.8, target: 26091.7, direction: 'Long', rr: 2, label: null, rrChecks: null, panes: 2, panesAgree: true, notes: [], ...x });

test('chips: empty, already there, or different — never written by themselves', () => {
  const { chips } = C.toolChips(read(), now({ entry_price: 25952.4, stop_loss: 25880 }));
  assert.deepEqual(chips.map((c) => [c.field, c.state]), [['entry_price', 'same'], ['stop_loss', 'differs'], ['take_profit', 'empty']]);
  assert.equal(chips[1].current, 25880);
});

test('chips: an open P&L is not a result and is not offered; a closed one is, with its caveat; a direction mismatch is only shown', () => {
  const open = C.toolChips(read({ label: { pnl: 124.5, state: 'open', qty: 3, rr: 2 } }), now({ direction: 'Short' }));
  assert.ok(!open.chips.some((c) => c.field === 'pnl_dollars'));
  assert.ok(open.chips.some((c) => c.field === 'contracts' && c.value === 3));
  assert.ok(open.warnings.some((w) => /open P&L/.test(w)) && open.warnings.some((w) => /drawn Long; the trade says Short/.test(w)));
  const closed = C.toolChips(read({ label: { pnl: 175.8, state: 'closed', qty: 4, rr: 3.31 } }), now());
  const pnl = closed.chips.find((c) => c.field === 'pnl_dollars')!;
  assert.equal(pnl.value, 175.8);
  assert.match(pnl.note!, /only if it is what the account made/);
});

test('apply: known fields and finite numbers only', () => {
  assert.deepEqual(C.parseApply({ entry_price: 1.5, contracts: 2 }), { entry_price: 1.5, contracts: 2 });
  assert.equal(C.parseApply({ direction: 1 }), null);
  assert.equal(C.parseApply({ entry_price: '1' }), null);
  assert.equal(C.parseApply({ contracts: 0 }), null);
  assert.equal(C.parseApply({}), null);
});

/* ---------- the database ---------- */

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sig-tool-'));
process.env.SIGNATURE_DATA_DIR = tmp;
process.env.SIGNATURE_MIGRATIONS_DIR = path.resolve('db/migrations');
const { getDb } = await import('../db/index.ts');
const T = await import('../db/toolRead.ts');

const add = (id: string, account: string, shot: string, entry: number | null = null) => getDb().prepare(`INSERT INTO trades
  (id, date, instrument, direction, session, reason, setup_type, htf_bias, premium_discount, target_type, outcome, explanation, account, screenshot_path, entry_price)
  VALUES (?, '2026-12-16T09:30', 'NQ', 'Long', 'NY AM', 'Rules-based (A+ setup)', 'iFVG', 'With bias', 'Discount', 'Other', 'Win', '', ?, ?, ?)`).run(id, account, shot, entry);

test('the section is for live and demo snapshots: backtests and trades without a snapshot are left out', () => {
  add('live', 'Live', 'a.png'); add('bt', 'Backtest (FX Replay)', 'b.png'); add('none', 'Demo', '');
  assert.equal(T.toolReadView('live')!.available, true);
  assert.deepEqual(T.toolReadView('live')!.shots, ['a.png']);
  assert.equal(T.toolReadView('bt')!.available, false);
  assert.equal(T.toolReadView('none')!.why, 'No screenshot on this trade.');
  assert.equal(T.toolReadView('nope'), null);
});

test('applying: only the tapped fields, each one in the trade\'s history as read from the snapshot', () => {
  add('t1', 'Demo', 'c.png', 25950);
  const after = T.applyToolFields('t1', { entry_price: 25952.4, stop_loss: 25882.8 });
  assert.equal(after.entry_price, 25952.4);
  assert.equal(after.stop_loss, 25882.8);
  assert.equal(after.take_profit, null, 'nothing that was not tapped');
  const edits = getDb().prepare("SELECT field, old_value, new_value FROM trade_edits WHERE trade_id = 't1' ORDER BY field").all().map((r) => ({ ...r }));
  assert.deepEqual(edits, [
    { field: 'entry_price', old_value: '25950', new_value: '25952.4 (read from the snapshot)' },
    { field: 'stop_loss', old_value: null, new_value: '25882.8 (read from the snapshot)' },
  ]);
  T.applyToolFields('t1', { entry_price: 25952.4 });
  assert.equal(Number((getDb().prepare("SELECT COUNT(*) n FROM trade_edits WHERE trade_id = 't1'").get() as { n: number }).n), 2, 'the same value again writes nothing');
});

/* ---------- real snapshots (your own, kept outside the repo) ---------- */

const SAMPLES = process.env.SIGNATURE_OCR_SAMPLES;
test('real TradingView snapshots: every price read right, or left blank — never wrong', { skip: !SAMPLES && 'set SIGNATURE_OCR_SAMPLES to a folder of snapshots with a truth.json' }, async () => {
  const { readPositionTool } = await import('../lib/ocr/run.ts');
  const truth = JSON.parse(fs.readFileSync(path.join(SAMPLES!, 'truth.json'), 'utf8')) as Record<string, { entry: number; stop: number; target: number }>;
  let right = 0;
  for (const [file, t] of Object.entries(truth)) {
    const r = await readPositionTool(path.join(SAMPLES!, file));
    for (const k of ['entry', 'stop', 'target'] as const) {
      assert.ok(r[k] == null || r[k] === t[k], `${file} ${k}: read ${r[k]}, is ${t[k]}`);
      if (r[k] === t[k]) right++;
    }
  }
  assert.ok(right >= Object.keys(truth).length * 3 * 0.8, `at least 80% read: ${right}`);
});
