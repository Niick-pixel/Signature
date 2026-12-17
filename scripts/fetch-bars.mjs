#!/usr/bin/env node
/*
  npm run fetch-bars -- --year 2023

  Fetches Dukascopy's US Tech 100 CFD one-minute bars into the journal's data folder, for Replay. Run by
  hand, on your own machine: the app itself never downloads anything, it only reads what this wrote
  (Settings → Replay data).

  Each day is its own file, written as soon as it arrives, so a stopped run picks up where it left off.
  Dukascopy refuses clients that ask too fast (HTTP 429): the run goes slowly, waits longer after each
  refusal, and stops cleanly after the last wait rather than hammering. A refusal is never written down as
  an empty day: only a 404 is.

  dukascopy-node 1.46.4 (MIT) does the decoding. It is pinned: later versions fetch from a
  different, undocumented address while posing as a browser, which this script does not do.
*/
import { mkdirSync, writeFileSync, renameSync, existsSync, readFileSync, copyFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import {
  BACKOFF_MS, HELP, INSTRUMENT, LABEL, LIB_VERSION, classify, dayPath, daysToFetch, formatBytes, keepDay, manifestPath, parseArgs, toCsv,
} from './fetch-bars-lib.mjs';

const require = createRequire(import.meta.url);
let duka;
try { duka = require('dukascopy-node'); } catch { console.error('dukascopy-node is not installed: run npm install first.'); process.exit(1); }

let args;
try { args = parseArgs(process.argv.slice(2), process.env); } catch (e) { console.error(`${e.message}\n\n${HELP}`); process.exit(2); }
if (args.help) { console.log(HELP); process.exit(0); }

const root = resolve(args.data);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const write = (rel, text) => { const p = join(root, rel); mkdirSync(dirname(p), { recursive: true }); writeFileSync(`${p}.tmp`, text); renameSync(`${p}.tmp`, p); };

const mPath = join(root, manifestPath());
const manifest = existsSync(mPath) ? JSON.parse(readFileSync(mPath, 'utf8')) : { instrument: INSTRUMENT, label: LABEL, priceType: 'bid', spread: 'none', timeframe: 'm1', timezone: 'UTC', fetchedWith: `dukascopy-node ${LIB_VERSION}`, days: {}, empty: [] };
const saveManifest = () => write(manifestPath(), JSON.stringify(manifest, null, 1));

/** One day: its file from Dukascopy, read by status. Retries refusals with growing waits; null means stop. */
async function fetchDay(day) {
  const start = new Date(`${day}T00:00:00Z`), end = new Date(start.getTime() + 86_400_000);
  const [s, e] = duka.normaliseDates({ instrument: INSTRUMENT, startDate: start, endDate: end, timeframe: 'm1', utcOffset: 0 });
  const urls = duka.generateUrls({ instrument: INSTRUMENT, timeframe: 'm1', priceType: 'bid', startDate: s, endDate: e });
  const buffers = []; let bytes = 0;
  for (const url of urls) {
    for (let attempt = 0; ; attempt++) {
      let status = 0, buf = null;
      try {
        const res = await fetch(url);
        status = res.status;
        if (status === 200) buf = Buffer.from(await res.arrayBuffer());
        else await res.arrayBuffer().catch(() => {});
      } catch { status = 0; }
      const kind = classify(status);
      if (kind === 'data') { buffers.push({ url, buffer: buf }); bytes += buf.length; break; }
      if (kind === 'empty') break;
      if (kind === 'fail') throw new Error(`HTTP ${status} for ${day}`);
      if (attempt >= BACKOFF_MS.length) return null;
      const ms = BACKOFF_MS[attempt];
      console.log(`\n  ${day}: ${status === 0 ? 'no connection' : `refused (HTTP ${status})`}, waiting ${ms / 1000}s before trying again…`);
      await wait(ms);
    }
  }
  if (!buffers.length) return { rows: [], bytes };
  const rows = duka.processData({ instrument: INSTRUMENT, requestedTimeframe: 'm1', bufferObjects: buffers, priceType: 'bid', volumes: false, volumeUnits: 'millions', ignoreFlats: true });
  return { rows: keepDay(rows, day), bytes };
}

const days = daysToFetch(args);
const todo = days.filter((d) => !manifest.days[d] && !manifest.empty.includes(d));
console.log(`${LABEL}\nInto ${root}\n${days.length} days asked, ${days.length - todo.length} already here, ${todo.length} to fetch (${args.pause / 1000}s apart).\n`);

const t0 = performance.now();
let downloaded = 0, bars = 0, got = 0, empty = 0, stopped = null;
for (const [i, day] of todo.entries()) {
  const r = await fetchDay(day);
  if (r == null) { stopped = day; break; }
  downloaded += r.bytes;
  if (r.rows.length) {
    write(dayPath(day), toCsv(r.rows));
    manifest.days[day] = { bars: r.rows.length, bytes: r.bytes };
    bars += r.rows.length; got++;
  } else { manifest.empty.push(day); empty++; }
  saveManifest();
  process.stdout.write(`\r  ${i + 1}/${todo.length}  ${day}  ${r.rows.length ? `${r.rows.length} bars` : 'no data (holiday)'}      `);
  if (i < todo.length - 1) await wait(args.pause);
}
const secs = (performance.now() - t0) / 1000;
const stored = Object.keys(manifest.days).reduce((s, d) => { try { return s + statSync(join(root, dayPath(d))).size; } catch { return s; } }, 0);

console.log(`\n\nDays fetched: ${got} · holidays (no data): ${empty} · bars: ${bars.toLocaleString('en-US')}`);
console.log(`Downloaded: ${formatBytes(downloaded)} in ${secs.toFixed(0)}s · stored for this instrument: ${formatBytes(stored)} (${Object.keys(manifest.days).length} days)`);
if (stopped) {
  console.log(`\nDukascopy kept refusing at ${stopped}, so the run stopped there. Everything before it is saved.`);
  console.log('Run the same command again later (or with a longer --pause) and it continues from that day.');
  console.log('If it refuses every time, download the bars from Dukascopy\'s Historical Data Export page instead');
  console.log('(USA 100 Technical Index, 1 minute, Bid, GMT, CSV) and use Settings → Replay data → Import Dukascopy CSV….');
}

if (args.preview) {
  const have = Object.keys(manifest.days).filter((d) => days.includes(d)).sort();
  if (!have.length) console.log('\nNo bars to preview yet.');
  else {
    const session = have.at(-1), history = have.slice(-11, -1);
    const read = (d) => readFileSync(join(root, dayPath(d)), 'utf8').trim().split('\n').slice(1).map((l) => l.split(',').map(Number));
    const rows = [...history, session].flatMap(read);
    // klinecharts only exports its package.json and main entry, so find the browser build from the package folder.
    copyFileSync(join(dirname(require.resolve('klinecharts/package.json')), 'dist', 'umd', 'klinecharts.min.js'), join(root, 'bars', 'klinecharts.min.js'));
    write('bars/preview.html', `<!doctype html><meta charset="utf-8"><title>Replay data preview</title>
<body style="margin:0;font:13px system-ui;background:#f6f1e6"><div style="padding:8px 12px" id="info">Drawing…</div><div id="c" style="height:calc(100vh - 36px)"></div>
<script src="klinecharts.min.js"></script><script>
const rows = ${JSON.stringify(rows)};
const bars = rows.map(([t,o,h,l,c]) => ({ timestamp: t, open: o, high: h, low: l, close: c }));
const t0 = performance.now();
const chart = klinecharts.init('c');
chart.setTimezone('UTC');
chart.setSymbol({ ticker: ${JSON.stringify(LABEL)}, pricePrecision: 2 }); chart.setPeriod({ span: 1, type: 'minute' });
chart.setDataLoader({ getBars: ({ callback }) => callback(bars, false) });
requestAnimationFrame(() => requestAnimationFrame(() => { document.getElementById('info').textContent =
  bars.length.toLocaleString() + ' bars (${session} and the ${history.length} days before it) drawn in ' + (performance.now() - t0).toFixed(0) + ' ms · times in UTC'; }));
</script>`);
    console.log(`\nPreview: open ${join(root, 'bars', 'preview.html')} in a browser.`);
  }
}
process.exit(stopped ? 3 : 0);
